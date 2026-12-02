// Seen marks: the copy of each Item the user last looked at, so Command Centr can mark what is new or
// changed since. Kept in localStorage under "seen:<register path>" as { <code>: [status, date, text] }.
// Every copy of Command Centr opens without props, so they share it. Pure apart from the storage
// passed in, so node can test it.

export const seenKey = (path) => `seen:${path}`;
// Set once the first run has stored every Register as seen. Register paths are absolute, so no
// seenKey can be this.
export const BASELINE = "seen:baseline";

const stamp = (item) => [item.status, item.date, item.text];

// An Item against its stored copy -> { kind: "new" } | { kind: "changed", was } | { kind: "seen" }.
// was holds the old value of each changed field: status, date, text. Unreadable rows are never marked.
export function compare(item, stored) {
  if (!item?.ok) return { kind: "seen" };
  if (!Array.isArray(stored)) return { kind: "new" };
  const was = {};
  if (stored[0] !== item.status) was.status = stored[0];
  if (stored[1] !== item.date) was.date = stored[1];
  if (stored[2] !== item.text) was.text = stored[2];
  return Object.keys(was).length ? { kind: "changed", was } : { kind: "seen" };
}

// storage: { getItem, setItem }, as localStorage. Every read and write is guarded: a failure loses
// seen state and never throws. What this copy stored is kept in memory too, so a storage that fails
// still marks for as long as the copy is open.
export function makeSeen(storage) {
  const mem = new Map();   // path -> { <code>: stamp }
  const raws = new Map();  // path -> the stored text mem was parsed from
  // Registers whose store was read since the last sync. A render asks about every Item, and reading
  // the store for each one made a render of a long Register too slow for Herdr (TF5).
  const fresh = new Set();

  // The stored copies of a Register, or null when it has none yet. The storage is read once per
  // Register between two syncs.
  function get(path) {
    if (fresh.has(path)) return mem.get(path) ?? null;
    fresh.add(path);
    let raw;
    try { raw = storage.getItem(seenKey(path)); } catch { return mem.get(path) ?? null; }
    if (typeof raw !== "string") return mem.get(path) ?? null;
    if (raws.get(path) !== raw) {
      // Another copy marked something, or this is the first look.
      let parsed;
      try { parsed = JSON.parse(raw); } catch { parsed = null; }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return mem.get(path) ?? null;
      mem.set(path, parsed);
      raws.set(path, raw);
    }
    return mem.get(path);
  }

  // The baseline is done once this copy or another recorded it.
  let based = false;
  function baselineDone() {
    if (!based) { try { based = storage.getItem(BASELINE) != null; } catch {} }
    return based;
  }

  // A Register just read with no store yet: before the baseline is done its Items are stored as
  // seen, after it the store starts empty so every Item shows as new.
  function open(reg) {
    if (!reg || reg.error || !Array.isArray(reg.items)) return;
    if (get(reg.path)) return;
    const map = {};
    if (!baselineDone()) for (const i of reg.items) if (i.ok) map[i.code] = stamp(i);
    put(reg.path, map);
  }

  function put(path, map) {
    mem.set(path, map);
    let raw;
    try { raw = JSON.stringify(map); storage.setItem(seenKey(path), raw); raws.set(path, raw); } catch {}
  }

  return {
    // Read the storage again on the next ask: another copy may have marked something. Once a render.
    sync() { fresh.clear(); },
    // Every Register just read. The first run (no baseline recorded, as on the very first run or
    // after an upgrade from a store without the flag) stores every Register with no store silently,
    // then records the baseline. After that, a Register that appears shows all its Items as new.
    baseline(regs) {
      for (const reg of regs) open(reg);
      if (baselineDone()) return;
      based = true;
      try { storage.setItem(BASELINE, "1"); } catch {}
    },
    // An Item of the Register at path, against its stored copy. No store yet: seen.
    state(path, item) {
      const map = get(path);
      return map ? compare(item, map[item.code]) : { kind: "seen" };
    },
    // Stores the Items as they are now. Unreadable rows are skipped. The store is read fresh first:
    // marks run between renders, and merging into the store read at the last render would erase what
    // another copy marked since (RF19).
    mark(path, items) {
      fresh.delete(path);
      const map = { ...(get(path) ?? {}) };
      let changed = false;
      for (const i of items) {
        if (!i?.ok || compare(i, map[i.code]).kind === "seen") continue;
        map[i.code] = stamp(i);
        changed = true;
      }
      if (changed) put(path, map);
    },
  };
}
