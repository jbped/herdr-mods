import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { toggle, localDate, addItem, supersede, supersedable, supersedeChoices, newStatus } from "../mods/command-centr/actions.js";
import { parse } from "../mods/command-centr/register.js";

const PATH = "C:/vault/sample-repo/51234-sample-duplicate-check/decisions.md";
const fixture = readFileSync(new URL("./fixture/vault/sample-repo/51234-sample-duplicate-check/decisions.md", import.meta.url), "utf8");
const today = () => "2026-12-02";

// A fake file: write succeeds only when expected matches what is on disk, like writeTextFile.
function disk(text) {
  const d = { text, writes: [], reads: 0 };
  d.read = async () => { d.reads++; return d.text; };
  d.write = async (path, next, expected) => {
    d.writes.push({ path, next, expected });
    if (expected !== d.text) throw new Error("the file changed since it was read");
    d.text = next;
    return null;
  };
  return d;
}

const statusOf = (text, code) => parse(text, PATH).items.find((i) => i.code === code).status;

test("settling Q4 writes once, with the snapshot as expected and the one-line change", async () => {
  const d = disk(fixture);
  const r = await toggle({ path: PATH, snapshot: fixture, code: "Q4", read: d.read, write: d.write, today });
  assert.equal(r.kind, "saved");
  assert.equal(r.code, "Q4");
  assert.equal(d.writes.length, 1);
  assert.equal(d.writes[0].path, PATH);
  assert.equal(d.writes[0].expected, fixture);
  assert.equal(statusOf(d.text, "Q4"), "settled");
  assert.equal(r.text, d.text);
  assert.equal(d.reads, 0);
});

test("s again reopens it", async () => {
  const d = disk(fixture);
  const first = await toggle({ path: PATH, snapshot: fixture, code: "Q4", read: d.read, write: d.write, today });
  const second = await toggle({ path: PATH, snapshot: first.text, code: "Q4", read: d.read, write: d.write, today });
  assert.equal(second.kind, "saved");
  assert.equal(statusOf(d.text, "Q4"), "open");
});

test("a stale write gives a conflict with the key to press, keeps the Code, writes once and keeps the other change", async () => {
  const other = fixture + "| R2 | open | 2026-12-02 | Added by an agent. | |\n";
  const d = disk(other);
  const r = await toggle({ path: PATH, snapshot: fixture, code: "Q3", read: d.read, write: d.write, today });
  assert.equal(r.kind, "conflict");
  assert.equal(r.code, "Q3");
  assert.equal(r.key, "s");
  assert.equal(r.text, other);
  assert.equal(d.writes.length, 1);
  assert.equal(d.text, other);
  assert.equal(statusOf(d.text, "Q3"), "open");
  assert.equal(r.message, "51234 changed on disk. Your change was not saved. Press s again.");
});

test("a write that fails with the file unchanged is not a conflict", async () => {
  const d = disk(fixture);
  d.write = async () => { d.writes.push(1); throw new Error("Access is denied."); };
  const r = await toggle({ path: PATH, snapshot: fixture, code: "Q4", read: d.read, write: d.write, today });
  assert.equal(r.kind, "failed");
  assert.equal(r.message, "Could not save Q4: Access is denied.");
  assert.equal(r.text, fixture);
  assert.equal(d.writes.length, 1);
});

// Herdr's refusal of a stale write. TF6: the view's own re-read may already hold the file, so a read
// after the refusal returns the snapshot. The refusal alone makes it a conflict.
const STALE = "herdr.writeTextFile: The file changed outside Herdr. Reload before saving; your draft is still here.";

test("a write refused as stale is a conflict even when a read after it returns the snapshot", async () => {
  const d = disk(fixture);
  d.write = async (path, next, expected) => { d.writes.push({ path, next, expected }); throw new Error(STALE); };
  for (const [run, key] of [
    [() => toggle({ path: PATH, snapshot: fixture, code: "Q3", read: d.read, write: d.write, today }), "s"],
    [() => addItem({ path: PATH, snapshot: fixture, letter: "Q", text: "New one", evidence: "", read: d.read, write: d.write, today }), "n"],
    [() => supersede({ path: PATH, snapshot: fixture, code: "Q3", by: null, text: "Instead", evidence: "", read: d.read, write: d.write, today }), "x"],
  ]) {
    const r = await run();
    assert.equal(r.kind, "conflict");
    assert.equal(r.key, key);
    assert.equal(r.message, `51234 changed on disk. Your change was not saved. Press ${key} again.`);
    assert.equal(r.text, fixture);
  }
  assert.equal(d.text, fixture);
});

test("a superseded or unreadable Item is not written, and says why", async () => {
  const text = fixture.replace("| Q1 | open |", "| Q1 | superseded by D11 |") + "| Z9 | open | 2026-12-02 | x | |\n";
  const d = disk(text);
  const sup = await toggle({ path: PATH, snapshot: text, code: "Q1", read: d.read, write: d.write, today });
  assert.equal(sup.kind, "skip");
  assert.match(sup.message, /Q1 is superseded/);
  const bad = await toggle({ path: PATH, snapshot: text, code: "Z9", read: d.read, write: d.write, today });
  assert.equal(bad.kind, "skip");
  assert.match(bad.message, /Z9 can't be read/);
  assert.equal(d.writes.length, 0);
});

test("only a Register in a ticket folder is written", async () => {
  const d = disk(fixture);
  const r = await toggle({ path: "C:/vault/notes/decisions.md", snapshot: fixture, code: "Q4", read: d.read, write: d.write, today });
  assert.equal(r.kind, "failed");
  assert.equal(d.writes.length, 0);
});

test("localDate is the local ISO date", () => {
  assert.equal(localDate(new Date(2026, 0, 5, 23, 30)), "2026-01-05");
});

const itemOf = (text, code) => parse(text, PATH).items.find((i) => i.code === code);
// The lines of b that a does not have.
const lineDiff = (a, b) => b.split("\n").filter((l) => !a.split("\n").includes(l));

test("a new Item is open for Q, R and O and settled for D and F", () => {
  assert.deepEqual(["Q", "R", "O", "D", "F"].map(newStatus), ["open", "open", "open", "settled", "settled"]);
});

test("n adds the next Code as the last row, in one guarded write", async () => {
  const d = disk(fixture);
  const r = await addItem({ path: PATH, snapshot: fixture, letter: "Q", text: "Can a name be blank?", evidence: "[[sample-spec#Further Notes]]", read: d.read, write: d.write, today });
  assert.equal(r.kind, "saved");
  assert.equal(r.code, "Q5");
  assert.equal(d.writes.length, 1);
  assert.equal(d.writes[0].expected, fixture);
  assert.equal(r.text, d.text);
  assert.deepEqual(lineDiff(fixture, d.text), ["| Q5 | open | 2026-12-02 | Can a name be blank? | [[sample-spec#Further Notes]] |"]);
  const o = await addItem({ path: PATH, snapshot: d.text, letter: "O", text: "Fold on the client.", evidence: "", read: d.read, write: d.write, today });
  assert.equal(o.code, "O1");
  assert.equal(itemOf(d.text, "O1").status, "open");
  const f = await addItem({ path: PATH, snapshot: d.text, letter: "F", text: "Seen in staging.", evidence: "", read: d.read, write: d.write, today });
  assert.equal(itemOf(d.text, f.code).status, "settled");
});

test("n with an empty sentence writes nothing, and a stale write is a conflict on n", async () => {
  const d = disk(fixture);
  const blank = await addItem({ path: PATH, snapshot: fixture, letter: "Q", text: "  ", evidence: "", read: d.read, write: d.write, today });
  assert.equal(blank.kind, "skip");
  assert.equal(blank.message, "Write a sentence first.");
  assert.equal(d.writes.length, 0);
  const other = fixture + "| Q5 | open | 2026-12-02 | Added by an agent. | |\n";
  const e = disk(other);
  const r = await addItem({ path: PATH, snapshot: fixture, letter: "Q", text: "Mine", evidence: "", read: e.read, write: e.write, today });
  assert.equal(r.kind, "conflict");
  assert.equal(r.key, "n");
  assert.equal(r.message, "51234 changed on disk. Your change was not saved. Press n again.");
  assert.equal(e.text, other);
});

test("x can act only on a readable Item that is not superseded", () => {
  const text = fixture.replace("| Q1 | open |", "| Q1 | superseded by Q4 |") + "| Z9 | open | 2026-12-02 | x | |\n";
  const items = parse(text, PATH).items;
  assert.equal(supersedable(items.find((i) => i.code === "D3")).ok, true);
  assert.match(supersedable(items.find((i) => i.code === "Q1")).why, /Q1 is already superseded by Q4/);
  assert.match(supersedable(items.find((i) => i.code === "Z9")).why, /Z9 can't be read/);
});

test("x offers a new Item first, then the other readable, not superseded Items of the same letter", () => {
  const text = fixture.replace("| Q1 | open |", "| Q1 | superseded by Q4 |");
  const items = parse(text, PATH).items;
  assert.deepEqual(supersedeChoices(items, "Q2").map((c) => c.code), ["Q5", "Q3", "Q4"]);
  assert.equal(supersedeChoices(items, "Q2")[0].fresh, true);
  assert.equal(supersedeChoices(items, "D3").length, 10);
});

test("x with an existing Code marks the old row superseded in one write", async () => {
  const d = disk(fixture);
  const r = await supersede({ path: PATH, snapshot: fixture, code: "D3", by: "D5", read: d.read, write: d.write, today });
  assert.equal(r.kind, "saved");
  assert.equal(d.writes.length, 1);
  assert.equal(d.writes[0].expected, fixture);
  assert.equal(itemOf(d.text, "D3").status, "superseded");
  assert.equal(itemOf(d.text, "D3").by, "D5");
  const bad = await supersede({ path: PATH, snapshot: d.text, code: "D5", by: "Q1", read: d.read, write: d.write, today });
  assert.equal(bad.kind, "skip");
  assert.equal(d.writes.length, 1);
});

test("x with a new Item appends it with the old Status, then marks the old row, the second write expecting the first's text", async () => {
  const d = disk(fixture);
  const r = await supersede({ path: PATH, snapshot: fixture, code: "D3", by: null, text: "The check runs on both sides.", evidence: "[[sample-spec#Implementation Decisions]]", read: d.read, write: d.write, today });
  assert.equal(r.kind, "saved");
  assert.equal(r.code, "D11");
  assert.equal(d.writes.length, 2);
  assert.equal(d.writes[0].expected, fixture);
  assert.equal(d.writes[1].expected, d.writes[0].next);
  assert.equal(r.text, d.text);
  const d11 = itemOf(d.text, "D11");
  assert.equal(d11.status, "settled");
  assert.equal(d11.text, "The check runs on both sides.");
  assert.equal(itemOf(d.text, "D3").by, "D11");
  const q = await supersede({ path: PATH, snapshot: d.text, code: "Q2", by: null, text: "Archived count.", evidence: "", read: d.read, write: d.write, today });
  assert.equal(itemOf(d.text, q.code).status, "open");
});

test("a refused second write leaves the new Item and gives the half-done message", async () => {
  const d = disk(fixture);
  const write = d.write;
  let n = 0;
  d.write = async (path, next, expected) => {
    if (++n === 2) d.text += "| R2 | open | 2026-12-02 | Added by an agent. | |\n";
    return write(path, next, expected);
  };
  const r = await supersede({ path: PATH, snapshot: fixture, code: "D3", by: null, text: "New rule.", evidence: "", read: d.read, write: d.write, today });
  assert.equal(r.kind, "half");
  assert.equal(r.code, "D11");
  assert.equal(r.message, "D11 was added. D3 was not marked superseded: press x and pick D11.");
  assert.equal(d.writes.length, 2);
  assert.equal(r.text, d.text);
  assert.equal(itemOf(d.text, "D11").ok, true);
  assert.equal(itemOf(d.text, "D3").status, "settled");
});

test("a refused first write of a new-Item supersede is a conflict on x and writes once", async () => {
  const other = fixture + "| R2 | open | 2026-12-02 | Added by an agent. | |\n";
  const d = disk(other);
  const r = await supersede({ path: PATH, snapshot: fixture, code: "D3", by: null, text: "New rule.", evidence: "", read: d.read, write: d.write, today });
  assert.equal(r.kind, "conflict");
  assert.equal(r.key, "x");
  assert.equal(d.writes.length, 1);
  assert.equal(d.text, other);
});
