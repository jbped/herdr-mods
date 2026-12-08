// handoff.js: who runs a job, and what each element shows. node --test moddr/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { BEAT, STALE } from "../mods/moddr/guard.js";
import {
  ACCEPT, WAIT_BADGE, WAIT_CHECK, accept, active, ask, badgeTip, defer, listOpen, orphaned, rowView, stepText, sweep, takeBack, toast,
} from "../mods/moddr/handoff.js";

const now = 1_000_000_000;
const OPEN = { name: "mod.open", args: { name: "moddr" } };

test("ask: queued with a badge hint, running in the list without one", () => {
  const q = ask("update", { name: "dockr" }, "L", { id: "B", at: now - 1e3 }, now);
  assert.equal(q.state, "queued");
  assert.equal(q.id, "L");
  assert.equal(q.by, "L");
  assert.equal(q.kind, "update");
  assert.equal(q.name, "dockr");
  assert.equal(q.asked, now);
  assert.equal(q.step, WAIT_BADGE);
  assert.equal(q.runner, undefined);

  const r = ask("restore", { name: "dockr", backup: "/b/1" }, "L", null, now);
  assert.equal(r.state, "running");
  assert.equal(r.runner, "list");
  assert.equal(r.id, "L");
  assert.equal(r.backup, "/b/1");
  assert.equal(r.started, now);
  assert.equal(r.beat, now);
  assert.equal(r.files, false);
});

test("accept: takes a queued record, never during a refresh, never one running or ended", () => {
  const q = ask("update", { name: "dockr" }, "L", { id: "B" }, now);
  const a = accept(q, "B", false, now + 1e3);
  assert.equal(a.state, "running");
  assert.equal(a.runner, "badge");
  assert.equal(a.id, "B");
  assert.equal(a.by, "L");
  assert.equal(a.started, now + 1e3);
  assert.equal(a.beat, now + 1e3);
  assert.equal(accept(q, "B", true, now + 1e3), null);
  assert.equal(accept(a, "B2", false, now + 2e3), null);
  for (const state of ["done", "failed", "stopped"]) assert.equal(accept({ ...q, state }, "B", false, now), null);
  assert.equal(accept(null, "B", false, now), null);
});

test("defer: a badge waiting for a check says so once, and the list then leaves it", () => {
  const q = ask("update", { name: "dockr" }, "L", { id: "B" }, now);
  const d = defer(q, "B", now + 1e3);
  assert.equal(d.state, "queued");
  assert.equal(d.step, WAIT_CHECK);
  assert.equal(d.heard, "B");
  assert.equal(defer(d, "B", now + 2e3), null, "already says so: nothing to write");
  // A long check: the badge beats the waiting record, so it is not taken for one never started.
  const d2 = defer(d, "B", now + 1e3 + BEAT);
  assert.equal(d2.beat, now + 1e3 + BEAT);
  assert.equal(orphaned(d2, "L", now + STALE + 5e3), null);
  assert.equal(orphaned(d2, "L", now + 1e3 + BEAT + STALE).why, "not started");
  assert.equal(defer({ ...q, state: "running" }, "B", now), null);
  assert.equal(takeBack(d, "L", now + 10 * ACCEPT), null);
  assert.equal(accept(d, "B", false, now + 9e3).state, "running");
});

test("takeBack: after ACCEPT the asking list runs it, not before, not once accepted", () => {
  const q = ask("update", { name: "dockr" }, "L", { id: "B" }, now);
  assert.equal(takeBack(q, "L", now + ACCEPT - 1), null);
  const t = takeBack(q, "L", now + ACCEPT);
  assert.equal(t.state, "running");
  assert.equal(t.runner, "list");
  assert.equal(t.id, "L");
  assert.equal(t.started, now + ACCEPT);
  assert.equal(takeBack(q, "other", now + ACCEPT), null, "only the list that asked");
  assert.equal(takeBack(accept(q, "B", false, now + 1e3), "L", now + ACCEPT), null);
  assert.equal(takeBack(null, "L", now), null);
});

test("accept and takeBack on one queued record: the first wins, the other gets null", () => {
  // Every copy runs in one JS runtime, so each reads the record the other wrote.
  let shared = ask("update", { name: "dockr" }, "L", { id: "B" }, now);
  const later = now + ACCEPT;
  const a = accept(shared, "B", false, later);
  shared = a;
  assert.equal(takeBack(shared, "L", later), null);

  shared = ask("update", { name: "dockr" }, "L", { id: "B" }, now);
  shared = takeBack(shared, "L", later);
  assert.equal(accept(shared, "B", false, later), null);
});

test("two badges: after one accepts, the second gets null", () => {
  let shared = ask("update", { name: "dockr" }, "L", { id: "B2" }, now);
  shared = accept(shared, "B1", false, now + 500);
  assert.equal(accept(shared, "B2", false, now + 600), null);
  assert.equal(shared.id, "B1");
});

test("orphaned: a runner that closed, went stale, a queued record past STALE, a live one, an old record", () => {
  const run = accept(ask("update", { name: "dockr" }, "L", { id: "B" }, now), "B", false, now);
  // live
  assert.equal(orphaned({ ...run, beat: now + STALE - 1e3 }, "L", now + STALE), null);
  // badge runner stale
  const s = orphaned({ ...run, files: true }, "L", now + STALE);
  assert.equal(s.state, "stopped");
  assert.equal(s.why, "restart");
  assert.equal(s.files, true);
  assert.equal(s.ended, now + STALE);
  // list runner stale
  const l = ask("update", { name: "dockr" }, "L", null, now);
  assert.equal(orphaned(l, "L2", now + STALE).why, "list");
  // this copy's own running record is never orphaned
  assert.equal(orphaned(l, "L", now + 10 * STALE), null);
  // queued past STALE
  const q = ask("update", { name: "dockr" }, "L", { id: "B" }, now);
  assert.equal(orphaned(q, "L", now + STALE - 1), null);
  assert.equal(orphaned(q, "L", now + STALE).why, "not started");
  // already stopped (closed): nothing to write
  assert.equal(orphaned({ ...run, state: "stopped", why: "restart" }, "L", now), null);
  for (const state of ["done", "failed"]) assert.equal(orphaned({ ...run, state }, "L", now + 10 * STALE), null);
  // from this branch's earlier build: { stopped: true }, no state
  const old = orphaned({ id: "c", kind: "update", name: "dockr", started: now, beat: now, files: true, stopped: true }, "L", now);
  assert.equal(old.state, "stopped");
  assert.equal(old.why, "list");
  assert.equal(old.files, true);
  // an old record that stopped beating
  assert.equal(orphaned({ id: "c", kind: "update", name: "dockr", started: now, beat: now }, "L", now + STALE).why, "list");
  assert.equal(orphaned({ id: "c", kind: "update", name: "dockr", started: now, beat: now }, "L", now + 1e3), null);
  assert.equal(orphaned(null, "L", now), null);
  assert.equal(orphaned({}, "L", now), null);
});

test("sweep: a starting badge stops what no live copy runs, and leaves a live list's work", () => {
  const q = ask("update", { name: "dockr" }, "L", { id: "B0" }, now);
  const sq = sweep(q, "B", now + 1e3);
  assert.equal(sq.state, "stopped");
  assert.equal(sq.why, "not started");
  const r = accept(q, "B0", false, now);
  const sr = sweep({ ...r, files: true }, "B", now + 1e3);
  assert.equal(sr.why, "restart");
  assert.equal(sr.files, true);
  assert.equal(sweep(r, "B0", now + 1e3), null, "its own");
  // A list running the work itself (no badge then) is still beating: left to it.
  const l = ask("update", { name: "dockr" }, "L", null, now);
  assert.equal(sweep(l, "B", now + 1e3), null);
  assert.equal(sweep(l, "B", now + STALE).why, "list");
  assert.equal(sweep({ ...r, state: "done" }, "B", now), null);
  assert.equal(sweep(null, "B", now), null);
});

test("active: queued and running records that are live block other work", () => {
  const q = ask("update", { name: "dockr" }, "L", { id: "B" }, now);
  assert.equal(active(q, now), true);
  assert.equal(active(q, now + STALE), false);
  const r = accept(q, "B", false, now);
  assert.equal(active(r, now + 1e3), true);
  assert.equal(active(r, now + STALE), false);
  for (const state of ["done", "failed", "stopped"]) assert.equal(active({ ...r, state }, now), false);
  assert.equal(active({ id: "c", kind: "update", name: "x", started: now, beat: now }, now), true, "an old record still beating");
  assert.equal(active({ id: "c", kind: "update", name: "x", started: now, beat: now, stopped: true }, now), false);
  assert.equal(active(null, now), false);
});

test("listOpen: a list beating in the last 10 s is open", () => {
  assert.equal(listOpen({ id: "L", beat: now - 9e3 }, now), true);
  assert.equal(listOpen({ id: "L", beat: now - 10e3 }, now), false);
  assert.equal(listOpen(null, now), false);
});

test("stepText: the verb and the step", () => {
  assert.equal(stepText({ kind: "update", step: "Writing main.js (3 of 6)" }), "Updating · Writing main.js (3 of 6)");
  assert.equal(stepText({ kind: "restore", step: "Backing up your files" }), "Restoring · Backing up your files");
  assert.equal(stepText({ kind: "drift", step: "Finding an agent" }), "Preparing the drift space · Finding an agent");
  assert.equal(stepText({ kind: "update" }), "Updating · Starting");
});

test("rowView: every state of single work, on its own row only", () => {
  const q = ask("update", { name: "dockr" }, "L", { id: "B" }, now);
  assert.equal(rowView(q, "gitr"), null);
  assert.deepEqual(rowView(q, "dockr"), { spin: true, text: "Updating · Waiting for the badge", tone: "accent", close: false });
  assert.deepEqual(rowView(defer(q, "B", now), "dockr"), { spin: true, text: "Updating · Waiting for the check to finish", tone: "accent", close: false });
  const rq = ask("restore", { name: "dockr", backup: "/b" }, "L", { id: "B" }, now);
  assert.equal(rowView(rq, "dockr").text, "Restoring · Waiting for the badge");

  const r = { ...accept(q, "B", false, now), step: "Writing main.js (3 of 6)" };
  assert.deepEqual(rowView(r, "dockr"), { spin: true, text: "Updating · Writing main.js (3 of 6)", tone: "accent", close: true });
  const l = { ...ask("update", { name: "dockr" }, "L", null, now), step: "Downloading the source" };
  assert.equal(rowView(l, "dockr").close, false, "a list-run update cannot outlive the list");

  assert.equal(rowView({ ...r, state: "done" }, "dockr"), null);
  assert.deepEqual(rowView({ ...r, state: "failed", error: "Copying x failed: y" }, "dockr"), { spin: false, text: "Copying x failed: y", tone: "blocked", close: false });

  const stop = (why, files, kind = "update") => rowView({ ...r, kind, state: "stopped", why, files }, "dockr").text;
  assert.equal(stop("list", false), "The update stopped: Moddr was closed before it finished. Your files were not changed.");
  assert.equal(stop("restart", false), "The update stopped: Moddr restarted before it finished. Your files were not changed.");
  assert.equal(stop("restart", true), "The update stopped: Moddr restarted before it finished. Some files were already replaced.");
  assert.equal(stop("restart", true, "restore"), "The restore stopped: Moddr restarted before it finished. Some files were already replaced.");
  assert.equal(stop("not started", false), "The update did not start: Moddr restarted first.");
  assert.equal(stop("not started", false, "restore"), "The restore did not start: Moddr restarted first.");
  assert.equal(rowView({ ...r, state: "stopped", why: "list" }, "dockr").tone, "blocked");
  // Old record with stopped: true
  assert.equal(rowView({ id: "c", kind: "update", name: "dockr", files: true, stopped: true }, "dockr").text,
    "The update stopped: Moddr was closed before it finished. Some files were already replaced.");
  // Drift, Update all and unknown kinds
  assert.equal(rowView({ ...l, kind: "drift", step: "Finding an agent" }, "dockr").text, "Preparing the drift space · Finding an agent");
  assert.match(rowView({ ...l, kind: "drift", state: "stopped", why: "list" }, "dockr").text, /drift space/);
  assert.equal(rowView({ ...l, kind: "all", names: ["dockr"] }, "dockr"), null);
  assert.equal(rowView(null, "dockr"), null);
});

test("badgeTip: what the badge says while work is queued or running", () => {
  const q = ask("update", { name: "dockr" }, "L", { id: "B" }, now);
  assert.equal(badgeTip(q), "Moddr is updating dockr · Waiting for the badge");
  assert.equal(badgeTip(defer(q, "B", now)), "Moddr will update dockr after the check");
  assert.equal(badgeTip(defer(ask("restore", { name: "dockr" }, "L", { id: "B" }, now), "B", now)), "Moddr will restore dockr after the check");
  const r = { ...accept(q, "B", false, now), step: "Writing main.js (3 of 6)" };
  assert.equal(badgeTip(r), "Moddr is updating dockr · Writing main.js (3 of 6)");
  assert.equal(badgeTip({ ...r, kind: "restore", step: "Backing up your files" }), "Moddr is restoring dockr · Backing up your files");
  assert.equal(badgeTip({ ...ask("update", { name: "dockr" }, "L", null, now), step: "Downloading the source" }), "Moddr is updating dockr · Downloading the source");
  for (const state of ["done", "failed", "stopped"]) assert.equal(badgeTip({ ...r, state }), null);
  assert.equal(badgeTip({ ...r, kind: "drift" }), null);
  assert.equal(badgeTip(null), null);
});

test("toast: one for single work that ended, none for a stop", () => {
  const r = accept(ask("update", { name: "dockr" }, "L", { id: "B" }, now), "B", false, now);
  assert.deepEqual(toast({ ...r, state: "done" }), { title: "dockr updated", body: "A backup is kept.", level: "info", action: OPEN });
  assert.deepEqual(toast({ ...r, kind: "restore", state: "done" }), { title: "dockr restored", body: "A backup of the replaced files is kept.", level: "info", action: OPEN });
  assert.deepEqual(toast({ ...r, state: "failed", error: "Downloading the source failed: x" }),
    { title: "dockr was not updated", body: "Downloading the source failed: x", level: "error", action: OPEN });
  assert.deepEqual(toast({ ...r, kind: "restore", state: "failed", error: "e" }), { title: "dockr was not restored", body: "e", level: "error", action: OPEN });
  assert.equal(toast({ ...r, state: "stopped", why: "restart" }), null);
  assert.equal(toast(r), null);
  assert.equal(toast(null), null);
});
