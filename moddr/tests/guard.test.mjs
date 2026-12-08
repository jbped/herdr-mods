// guard.js: deadlines and the marks of copies that went away. node --test moddr/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { BEAT, STALE, copyId, leftWork, othersMark, stoppedBatch, stoppedText, within } from "../mods/moddr/guard.js";

// A stand-in for cx.timer: wait(ms) settles when fire() is called, like a timer that ran out.
function timer() {
  const pending = [];
  return {
    wait: (ms) => new Promise((done) => pending.push({ ms, done })),
    fire: () => { for (const p of pending.splice(0)) p.done(); },
    asked: () => pending.map((p) => p.ms),
  };
}
const never = () => new Promise(() => {});

test("within: a call that never settles rejects when the deadline passes", async () => {
  const t = timer();
  const p = within(never(), 190e3, t.wait, "git");
  assert.deepEqual(t.asked(), [190e3]);
  t.fire();
  await assert.rejects(p, { message: "git did not answer in 190 s" });
});

test("within: an answer before the deadline passes through, and the late timer does nothing", async () => {
  const t = timer();
  const p = within(Promise.resolve({ code: 0, stdout: "x" }), 30e3, t.wait, "GitHub");
  assert.deepEqual(await p, { code: 0, stdout: "x" });
  t.fire();
  assert.deepEqual(await p, { code: 0, stdout: "x" });
});

test("within: a rejection before the deadline passes through as it is", async () => {
  const t = timer();
  await assert.rejects(within(Promise.reject(new Error("took longer than 180 s and was stopped")), 190e3, t.wait, "git"),
    { message: "took longer than 180 s and was stopped" });
});

test("within: without a timer the promise is returned unchanged", () => {
  const p = Promise.resolve(1);
  assert.equal(within(p, 10, null, "x"), p);
});

test("othersMark: another copy's mark counts while it beats", () => {
  const now = 1_000_000_000;
  assert.equal(othersMark({ id: "b", at: now - 600e3, beat: now - BEAT }, "a", now), true);
  assert.equal(othersMark({ id: "b", at: now - 600e3, beat: now - STALE }, "a", now), false);
  assert.equal(othersMark({ id: "b", at: now - 600e3, beat: now - STALE + 1 }, "a", now), true);
});

test("othersMark: this copy's own mark, no mark and a cleared mark never count", () => {
  const now = 1_000_000_000;
  assert.equal(othersMark({ id: "a", at: now, beat: now }, "a", now), false);
  assert.equal(othersMark(null, "a", now), false);
  assert.equal(othersMark(undefined, "a", now), false);
  assert.equal(othersMark({}, "a", now), false);
});

test("othersMark: an old mark from before beats (only at) counts from its start", () => {
  const now = 1_000_000_000;
  // The live record: { at } left 45 minutes ago by a refresh whose copy closed.
  assert.equal(othersMark({ at: now - 45 * 60e3 }, "a", now), false);
  assert.equal(othersMark({ at: now - 5e3 }, "a", now), true);
});

test("copyId: two copies get different ids", () => {
  const ids = new Set(Array.from({ length: 1000 }, copyId));
  assert.equal(ids.size, 1000);
});

test("leftWork: a stopped record, or one that stopped beating, is left work", () => {
  const now = 1_000_000_000;
  const w = { id: "b", kind: "update", name: "dockr", started: now - 60e3 };
  assert.equal(leftWork({ ...w, stopped: true, beat: now }, "a", now)?.name, "dockr");
  assert.equal(leftWork({ ...w, beat: now - STALE }, "a", now)?.name, "dockr");
  assert.equal(leftWork({ ...w, beat: now - BEAT }, "a", now), null);
  assert.equal(leftWork({ ...w, stopped: true }, "b", now), null);
  assert.equal(leftWork(null, "a", now), null);
  assert.equal(leftWork({}, "a", now), null);
});

test("stoppedText: says whether files were already replaced", () => {
  assert.equal(stoppedText({ kind: "update", name: "dockr" }),
    "The update stopped: Moddr was closed before it finished. Your files were not changed.");
  assert.equal(stoppedText({ kind: "update", name: "dockr", files: true }),
    "The update stopped: Moddr was closed before it finished. Some files were already replaced.");
  assert.equal(stoppedText({ kind: "restore", name: "dockr", files: true }),
    "The restore stopped: Moddr was closed before it finished. Some files were already replaced.");
  assert.match(stoppedText({ kind: "drift", name: "dockr" }), /drift space/);
});

test("stoppedBatch: the mod in hand and every later one fail, earlier failures stay", () => {
  const b = stoppedBatch({ kind: "all", names: ["dockr", "gitr", "moddr2", "vaultr"], at: 2, failed: [["dockr", "Downloading the source failed: x"]] });
  assert.equal(b.done, true);
  assert.deepEqual(b.failed, [
    ["dockr", "Downloading the source failed: x"],
    ["moddr2", "Moddr was closed before it finished"],
    ["vaultr", "not started"],
  ]);
  // The banner counts updated as names - failed: gitr only.
  assert.equal(b.names.length - b.failed.length, 1);
});

test("stoppedBatch: stopped on the first mod while writing its files", () => {
  const b = stoppedBatch({ kind: "all", names: ["dockr", "gitr"], at: 0, failed: [], files: true });
  assert.deepEqual(b.failed, [["dockr", "Moddr was closed before it finished. Some files were already replaced"], ["gitr", "not started"]]);
});

test("stoppedBatch: a record past its last mod, or with bad fields, still makes a batch", () => {
  assert.deepEqual(stoppedBatch({ kind: "all", names: ["a"], at: 1, failed: [] }).failed, []);
  assert.deepEqual(stoppedBatch({ kind: "all" }), { names: [], at: 0, failed: [], done: true });
});
