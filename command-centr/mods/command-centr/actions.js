// The write flows on a Register, over injected read, write and today, so node can test them.
// Every write is guarded: write(path, text, snapshot) must refuse when the file is no longer the
// snapshot the list was built from (Herdr's writeTextFile does). A refusal is reported, never retried.
import { parse, registerPlace, setStatus, append, nextCode } from "./register.js";

const REGISTER = "decisions.md";

// The local date as YYYY-MM-DD.
export function localDate(d = new Date()) {
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

// Only a decisions.md in a ticket folder is written (CODING_STANDARDS 17).
const writable = (path) => /[\\/]decisions\.md$/.test(path) && registerPlace(path) != null;

// Herdr's writeTextFile refuses a write whose expected text is no longer on disk with this error.
const STALE = /changed outside Herdr/i;

// After a write was refused: read the file again. A refusal for a stale snapshot is a conflict, with
// the key to press again. It is told by the refusal itself: Herdr's stale error, or the file now
// differing from the snapshot the write used. Anything else failed for another reason.
async function refused(e, { path, snapshot, code, key, read }) {
  let now;
  try { now = await read(path); } catch { now = snapshot; }
  const ticket = registerPlace(path)?.ticket ?? REGISTER;
  if (STALE.test(String(e?.message ?? e)) || now !== snapshot) {
    return { kind: "conflict", code, key, text: now, message: `${ticket} changed on disk. Your change was not saved. Press ${key} again.` };
  }
  return { kind: "failed", code, text: now, message: `Could not save ${code}: ${e?.message ?? e}` };
}

// What s does to an Item: { ok: true, label: "Settle" | "Reopen" } | { ok: false, label, why }.
export function toggleable(item) {
  if (!item.ok) return { ok: false, label: "Settle", why: `${item.code} can't be read, so it can't be settled.` };
  if (item.status === "superseded") return { ok: false, label: "Settle", why: `${item.code} is superseded by ${item.by}. Nothing to settle.` };
  return { ok: true, label: item.status === "open" ? "Settle" : "Reopen" };
}

// s: settle an open Item, reopen a settled one.
// -> { kind: "saved", code, text }                   text: the file as written
//  | { kind: "conflict", code, key, text, message }   text: the file as read again (null if gone)
//  | { kind: "failed", code, text, message }
//  | { kind: "skip", code, message }                  nothing to do: superseded or unreadable
export async function toggle({ path, snapshot, code, read, write, today }) {
  const items = parse(snapshot, path).items;
  const item = items.find((i) => i.code === code && i.ok) ?? items.find((i) => i.code === code);
  if (!item) return { kind: "skip", code, message: `${code} is not in the Register.` };
  const can = toggleable(item);
  if (!can.ok) return { kind: "skip", code, message: can.why };
  if (!writable(path)) return { kind: "failed", code, text: snapshot, message: `Could not save ${code}: ${path} is not a Register in a ticket folder.` };
  const text = setStatus(snapshot, code, item.status === "open" ? "settled" : "open", today());
  try {
    await write(path, text, snapshot);
  } catch (e) {
    return refused(e, { path, snapshot, code, key: "s", read });
  }
  return { kind: "saved", code, text };
}

// A new Item's Status: open for a question, risk or option, settled for a decision or finding.
export const newStatus = (letter) => (letter === "D" || letter === "F" ? "settled" : "open");

const blank = (s) => !String(s ?? "").trim();

// n: append a new Item of `letter` with the next free Code, in one guarded write.
// -> { kind: "saved", code, text } | conflict (key "n") | failed | { kind: "skip", message }
export async function addItem({ path, snapshot, letter, text, evidence, read, write, today }) {
  if (blank(text)) return { kind: "skip", message: "Write a sentence first." };
  const code = nextCode(parse(snapshot, path).items, letter);
  if (!writable(path)) return { kind: "failed", code, text: snapshot, message: `Could not save ${code}: ${path} is not a Register in a ticket folder.` };
  const next = append(snapshot, { code, status: newStatus(letter), date: today(), text, evidence });
  try {
    await write(path, next, snapshot);
  } catch (e) {
    return refused(e, { path, snapshot, code, key: "n", read });
  }
  return { kind: "saved", code, text: next };
}

// What x does to an Item: { ok: true } | { ok: false, why }.
export function supersedable(item) {
  if (!item.ok) return { ok: false, why: `${item.code} can't be read, so it can't be superseded.` };
  if (item.status === "superseded") return { ok: false, why: `${item.code} is already superseded by ${item.by}.` };
  return { ok: true };
}

// What can supersede `code`: a new Item first ({ code, fresh: true }), then every other readable,
// not superseded Item of the same letter ({ code, text }), in file order.
export function supersedeChoices(items, code) {
  const old = items.find((i) => i.ok && i.code === code);
  if (!old) return [];
  return [
    { code: nextCode(items, old.letter), fresh: true },
    ...items.filter((i) => i.ok && i.letter === old.letter && i.code !== code && i.status !== "superseded").map((i) => ({ code: i.code, text: i.text })),
  ];
}

// x: supersede `code` by the existing Item `by`, or by a new Item (by null) made from text and evidence.
// An existing Code is one write. A new Item is two: append it with the old Item's Status, then mark
// the old row, the second write expecting the first's text.
// -> { kind: "saved", code, text }        code: the Item that supersedes
//  | conflict (key "x") | failed | skip
//  | { kind: "half", code, text, message } the new Item was added, the old row was not marked
export async function supersede({ path, snapshot, code, by, text, evidence, read, write, today }) {
  const items = parse(snapshot, path).items;
  const old = items.find((i) => i.ok && i.code === code) ?? items.find((i) => i.code === code);
  if (!old) return { kind: "skip", code, message: `${code} is not in the Register.` };
  const can = supersedable(old);
  if (!can.ok) return { kind: "skip", code, message: can.why };
  if (by != null && !supersedeChoices(items, code).some((c) => !c.fresh && c.code === by)) {
    return { kind: "skip", code, message: `${by} can't supersede ${code}.` };
  }
  if (by == null && blank(text)) return { kind: "skip", code, message: "Write a sentence first." };
  if (!writable(path)) return { kind: "failed", code, text: snapshot, message: `Could not save ${code}: ${path} is not a Register in a ticket folder.` };
  let base = snapshot, fresh = by;
  if (by == null) {
    fresh = nextCode(items, old.letter);
    base = append(snapshot, { code: fresh, status: old.status, date: today(), text, evidence });
    try {
      await write(path, base, snapshot);
    } catch (e) {
      return refused(e, { path, snapshot, code, key: "x", read });
    }
  }
  const next = setStatus(base, code, `superseded by ${fresh}`, today());
  try {
    await write(path, next, base);
  } catch (e) {
    if (by != null) return refused(e, { path, snapshot, code, key: "x", read });
    let now;
    try { now = await read(path); } catch { now = base; }
    return { kind: "half", code: fresh, text: now, message: `${fresh} was added. ${code} was not marked superseded: press x and pick ${fresh}.` };
  }
  return { kind: "saved", code: fresh, text: next };
}
