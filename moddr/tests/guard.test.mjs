// guard.js: deadlines and the marks of copies that went away. node --test moddr/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { BEAT, STALE, batchSettled, beatDue, copyId, fetchWithin, leftWork, othersMark, stoppedBatch, stoppedText, within } from "../mods/moddr/guard.js";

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
  assert.equal(stoppedText({ kind: "self", action: "update", name: "moddr" }),
    "Moddr was closed before the update space was ready. u starts again.");
  assert.equal(stoppedText({ kind: "self", action: "restore", name: "moddr", why: "restart" }),
    "Moddr was closed before the restore space was ready. z starts again.");
});

test("stoppedBatch: the mod in hand and every later one fail, earlier failures stay", () => {
  const b = stoppedBatch({ kind: "all", names: ["dockr", "gitr", "moddr2", "vaultr"], at: 2, name: "moddr2", failed: [["dockr", "Downloading the source failed: x"]] });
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
  const b = stoppedBatch({ kind: "all", names: ["dockr", "gitr"], at: 0, name: "dockr", failed: [], files: true });
  assert.deepEqual(b.failed, [["dockr", "Moddr was closed before it finished. Some files were already replaced"], ["gitr", "not started"]]);
});

test("stoppedBatch: why says whether the list closed or Moddr restarted", () => {
  const w = { kind: "all", names: ["dockr", "gitr"], at: 0, name: "dockr", failed: [], files: true };
  assert.deepEqual(stoppedBatch({ ...w, why: "restart" }).failed,
    [["dockr", "Moddr restarted before it finished. Some files were already replaced"], ["gitr", "not started"]]);
  assert.deepEqual(stoppedBatch({ ...w, why: "list", files: false }).failed, [["dockr", "Moddr was closed before it finished"], ["gitr", "not started"]]);
  assert.deepEqual(stoppedBatch({ ...w, at: 0, name: null, why: "not started" }).failed, [["dockr", "not started"], ["gitr", "not started"]]);
});

test("stoppedBatch: a record past its last mod, or with bad fields, still makes a batch", () => {
  assert.deepEqual(stoppedBatch({ kind: "all", names: ["a"], at: 1, failed: [] }).failed, []);
  assert.deepEqual(stoppedBatch({ kind: "all" }), { names: [], at: 0, failed: [], done: true });
});

test("fetchWithin: a body that never arrives fails on the deadline", async () => {
  const t = timer();
  const fetch = async () => ({ ok: true, status: 200, text: never });
  const p = fetchWithin(fetch, "https://api.github.com/x", {}, 30e3, t.wait, "GitHub");
  await new Promise((r) => setImmediate(r));
  t.fire();
  await assert.rejects(p, { message: "GitHub did not answer in 30 s" });
});

test("fetchWithin: a whole answer passes through with its body", async () => {
  const t = timer();
  const fetch = async () => ({ ok: false, status: 404, text: async () => "{\"message\":\"Not Found\"}" });
  const r = await fetchWithin(fetch, "u", {}, 30e3, t.wait, "GitHub");
  assert.equal(r.ok, false);
  assert.equal(r.status, 404);
  assert.equal(await r.text(), "{\"message\":\"Not Found\"}");
});

test("batchSettled: a close right after a mod settles reports it as done or with its own error", () => {
  const names = ["dockr", "gitr", "vaultr"];
  const start = { id: "c1", kind: "all", names, at: 1, name: "gitr", failed: [["dockr", "x"]], files: true };
  // gitr failed with its own error, then the list closed before the next mod started.
  const failed = [["dockr", "x"], ["gitr", "Checking out the source failed: y"]];
  const left = { ...start, ...batchSettled(1, failed), stopped: true };
  assert.deepEqual(stoppedBatch(left).failed, [["dockr", "x"], ["gitr", "Checking out the source failed: y"], ["vaultr", "not started"]]);
  // gitr updated, then the list closed: gitr is not reported as closed.
  const ok = { ...start, ...batchSettled(1, [["dockr", "x"]]), stopped: true };
  assert.deepEqual(stoppedBatch(ok).failed, [["dockr", "x"], ["vaultr", "not started"]]);
  // The last mod settled: nothing is reported as closed.
  const last = { ...start, ...batchSettled(2, [["dockr", "x"]]), stopped: true };
  assert.deepEqual(stoppedBatch(last).failed, [["dockr", "x"]]);
});

test("batchSettled: the record holds a copy of the failures, not the live list", () => {
  const failed = [["a", "x"]];
  const r = batchSettled(0, failed);
  failed.push(["b", "y"]);
  assert.deepEqual(r.failed, [["a", "x"]]);
});

test("beatDue: a timer that fires a little early still beats, so beats stay well under STALE", () => {
  assert.equal(beatDue(0, BEAT), true);
  assert.equal(beatDue(0, BEAT - 500), true);
  assert.equal(beatDue(0, 3e3), false);
  // The badge's timer every BEAT, each tick 500 ms early: every tick beats.
  let last = 0, gap = 0;
  for (let k = 1, prev = 0; k <= 20; k++) {
    const now = k * (BEAT - 500);
    if (beatDue(last, now)) { gap = Math.max(gap, now - prev); prev = now; last = now; }
  }
  assert.ok(gap <= BEAT, `beats ${gap} ms apart`);
  assert.ok(STALE - gap >= 2 * BEAT);
});
