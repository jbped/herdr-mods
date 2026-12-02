import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "../mods/command-centr/register.js";
import { compare, makeSeen, seenKey, BASELINE } from "../mods/command-centr/seen.js";

const fixture = readFileSync(new URL("./fixture/vault/sample-repo/51234-sample-duplicate-check/decisions.md", import.meta.url), "utf8");
const PATH_A = "C:/vault/sample-repo/51234-sample-duplicate-check/decisions.md";
const PATH_B = "C:/vault/other/60001-newer/decisions.md";
const HEAD = "| Code | Status | Date | Decision and why | Evidence |\n|---|---|---|---|---|\n";
const A = parse(fixture, PATH_A);
const B = parse(`${HEAD}| D1 | settled | 2026-11-01 | done | |\n| Q1 | open | 2026-11-02 | newer ticket question | |\n`, PATH_B);
const item = (reg, code) => reg.items.find((i) => i.code === code);

// localStorage as Herdr gives it: strings in, strings or null out.
function memory() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } };
}

test("compare: absent is new, the same fields are seen", () => {
  const q2 = item(A, "Q2");
  assert.deepEqual(compare(q2, undefined), { kind: "new" });
  assert.deepEqual(compare(q2, [q2.status, q2.date, q2.text]), { kind: "seen" });
});

test("compare: each changed field gives its old value", () => {
  const q2 = item(A, "Q2");
  assert.deepEqual(compare(q2, ["settled", q2.date, q2.text]), { kind: "changed", was: { status: "settled" } });
  assert.deepEqual(compare(q2, [q2.status, "2026-11-01", q2.text]), { kind: "changed", was: { date: "2026-11-01" } });
  assert.deepEqual(compare(q2, [q2.status, q2.date, "An older sentence."]), { kind: "changed", was: { text: "An older sentence." } });
  assert.deepEqual(compare(q2, ["settled", "2026-11-01", "Old."]), { kind: "changed", was: { status: "settled", date: "2026-11-01", text: "Old." } });
});

test("compare: an unreadable row is never marked", () => {
  assert.deepEqual(compare({ ok: false, code: "Q9", raw: "| Q9 |" }, undefined), { kind: "seen" });
});

test("the first read of a Register is a silent baseline", () => {
  const store = memory();
  const seen = makeSeen(store);
  seen.baseline([A]);
  assert.ok(store.m.has(seenKey(PATH_A)));
  for (const i of A.items.filter((x) => x.ok)) assert.equal(seen.state(PATH_A, i).kind, "seen", i.code);
});

test("after the baseline, a changed and an added Item show, and the old fields are kept", () => {
  const store = memory();
  const seen = makeSeen(store);
  seen.baseline([A]);
  const next = parse(fixture.replace("Do archived accounts count as duplicates?", "Do archived and locked accounts count?")
    .replace(/(\| Q4 \|[^\n]*\n)/, "$1| Q5 | open | 2026-12-02 | A new question. | |\n"), PATH_A);
  seen.baseline([next]); // a re-read keeps the store
  const q2 = seen.state(PATH_A, item(next, "Q2"));
  assert.equal(q2.kind, "changed");
  assert.deepEqual(q2.was, { text: "Do archived accounts count as duplicates?" });
  assert.equal(seen.state(PATH_A, item(next, "Q5")).kind, "new");
  assert.equal(seen.state(PATH_A, item(next, "Q1")).kind, "seen");
});

test("TF2: the first run is silent and records the baseline", () => {
  const store = memory();
  const seen = makeSeen(store);
  assert.equal(store.m.has(BASELINE), false);
  seen.baseline([A, B]);
  assert.equal(store.m.has(BASELINE), true);
  for (const [reg, path] of [[A, PATH_A], [B, PATH_B]]) {
    for (const i of reg.items.filter((x) => x.ok)) assert.equal(seen.state(path, i).kind, "seen", i.code);
  }
});

test("TF2: after the baseline, a Register that appears shows all its Items as new", () => {
  const store = memory();
  makeSeen(store).baseline([A]);
  // A later run, in a new copy over the same storage, finds B for the first time.
  const later = makeSeen(store);
  later.baseline([A, B]);
  for (const i of B.items) assert.equal(later.state(PATH_B, i).kind, "new", i.code);
  for (const i of A.items.filter((x) => x.ok)) assert.equal(later.state(PATH_A, i).kind, "seen", i.code);
  // The same copy, too: a Register that appears after its first run is new.
  const one = makeSeen(memory());
  one.baseline([A]);
  one.baseline([A, B]);
  assert.equal(one.state(PATH_B, item(B, "Q1")).kind, "new");
  // A new Item's store keeps what was then marked.
  later.mark(PATH_B, [item(B, "Q1")]);
  assert.equal(later.state(PATH_B, item(B, "Q1")).kind, "seen");
  assert.equal(later.state(PATH_B, item(B, "D1")).kind, "new");
});

test("TF2: an upgrade with seen state but no baseline flag keeps existing and found Registers silent once", () => {
  const store = memory();
  // TK5's state: a store for A, no flag.
  store.setItem(seenKey(PATH_A), JSON.stringify(Object.fromEntries(A.items.filter((i) => i.ok).map((i) => [i.code, [i.status, i.date, i.text]]))));
  const seen = makeSeen(store);
  seen.baseline([A, B]);
  assert.equal(store.m.has(BASELINE), true);
  for (const i of A.items.filter((x) => x.ok)) assert.equal(seen.state(PATH_A, i).kind, "seen", i.code);
  for (const i of B.items) assert.equal(seen.state(PATH_B, i).kind, "seen", i.code);
  // A Register after that is new.
  const C = parse(`${HEAD}| Q1 | open | 2026-11-03 | third | |\n`, "C:/vault/other/60002-third/decisions.md");
  seen.baseline([A, B, C]);
  assert.equal(seen.state(C.path, item(C, "Q1")).kind, "new");
});

test("mark stores the Items as they are now", () => {
  const store = memory();
  const seen = makeSeen(store);
  seen.baseline([A]);
  const next = parse(fixture.replace("| Q4 | open | 2026-11-23 |", "| Q4 | settled | 2026-12-02 |"), PATH_A);
  assert.equal(seen.state(PATH_A, item(next, "Q4")).kind, "changed");
  seen.mark(PATH_A, [item(next, "Q4")]);
  assert.equal(seen.state(PATH_A, item(next, "Q4")).kind, "seen");
  assert.equal(JSON.parse(store.m.get(seenKey(PATH_A))).Q4[0], "settled");
});

test("another copy's marks are read from the shared storage", () => {
  const store = memory();
  const one = makeSeen(store), two = makeSeen(store);
  one.baseline([A]);
  const next = parse(fixture.replace("| Q4 | open | 2026-11-23 |", "| Q4 | settled | 2026-12-02 |"), PATH_A);
  two.baseline([next]);
  assert.equal(two.state(PATH_A, item(next, "Q4")).kind, "changed");
  one.mark(PATH_A, [item(next, "Q4")]);
  two.sync(); // the next render
  assert.equal(two.state(PATH_A, item(next, "Q4")).kind, "seen");
});

test("RF19: a mark keeps another copy's mark written since this copy's last render", () => {
  const store = memory();
  const one = makeSeen(store), two = makeSeen(store);
  one.baseline([A]);
  const next = parse(fixture
    .replace("| Q2 | open | 2026-11-21 |", "| Q2 | settled | 2026-12-02 |")
    .replace("| Q4 | open | 2026-11-23 |", "| Q4 | settled | 2026-12-02 |"), PATH_A);
  // Copy one renders: it reads the store.
  one.sync();
  for (const i of next.items) one.state(PATH_A, i);
  // Copy two marks Q4 before copy one renders again.
  two.mark(PATH_A, [item(next, "Q4")]);
  // A key press in copy one marks Q2, still before its next render.
  one.mark(PATH_A, [item(next, "Q2")]);
  const stored = JSON.parse(store.m.get(seenKey(PATH_A)));
  assert.equal(stored.Q2[0], "settled");
  assert.equal(stored.Q4[0], "settled");
  assert.equal(one.state(PATH_A, item(next, "Q4")).kind, "seen");
});

test("TF5: the storage is read once per Register between two syncs, however many Items are asked about", () => {
  const store = memory();
  let reads = 0;
  const counted = { getItem: (k) => { reads++; return store.getItem(k); }, setItem: store.setItem };
  const seen = makeSeen(counted);
  seen.baseline([A]);
  seen.sync();
  reads = 0;
  for (let n = 0; n < 50; n++) for (const i of A.items) seen.state(PATH_A, i);
  assert.equal(reads, 1);
  seen.sync();
  seen.state(PATH_A, item(A, "Q2"));
  assert.equal(reads, 2);
});

test("a failing storage loses seen state only", () => {
  const broken = { getItem: () => { throw new Error("no storage"); }, setItem: () => { throw new Error("no storage"); } };
  const seen = makeSeen(broken);
  assert.doesNotThrow(() => seen.baseline([A]));
  assert.equal(seen.state(PATH_A, item(A, "Q2")).kind, "seen");
  assert.doesNotThrow(() => seen.mark(PATH_A, [item(A, "Q2")]));
  const garbage = memory();
  garbage.setItem(seenKey(PATH_A), "{not json");
  const g = makeSeen(garbage);
  assert.doesNotThrow(() => g.baseline([A]));
  assert.equal(g.state(PATH_A, item(A, "Q2")).kind, "seen");
});
