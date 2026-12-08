// handoff.js: who runs a job, and what each element shows. node --test moddr/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { BEAT, STALE } from "../mods/moddr/guard.js";
import {
  ACCEPT, ANSWER, WAIT_BADGE, WAIT_CHECK, accept, active, ask, badgeLive, badgeTip, bannerView, defer, hintBeat, leftQueued, listOpen, orphaned, rowView, stepText, sweep, takeBack, toast,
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

// Update all (#129)
const NAMES = ["dockr", "gitr", "vaultr"];
const allQ = () => ask("all", { names: NAMES, at: 0, name: null, failed: [] }, "L", { id: "B" }, now);
const allR = (fields = {}) => ({ ...accept(allQ(), "B", false, now), at: 1, name: "gitr", step: "Writing main.js (3 of 6)", ...fields });

test("ask: Update all, queued with a badge hint, running in the list without one", () => {
  const q = allQ();
  assert.equal(q.state, "queued");
  assert.equal(q.kind, "all");
  assert.deepEqual(q.names, NAMES);
  assert.equal(q.at, 0);
  assert.equal(q.name, null);
  assert.deepEqual(q.failed, []);
  const l = ask("all", { names: NAMES, at: 0, name: null, failed: [] }, "L", null, now);
  assert.equal(l.state, "running");
  assert.equal(l.runner, "list");
});

test("rowView: Update all shows on the row of the mod in hand only, while it runs", () => {
  const r = allR();
  assert.deepEqual(rowView(r, "gitr"), { spin: true, text: "Updating · Writing main.js (3 of 6)", tone: "accent", close: true });
  assert.equal(rowView(r, "dockr"), null);
  assert.equal(rowView(r, "vaultr"), null);
  const l = { ...ask("all", { names: NAMES, at: 0, name: null, failed: [] }, "L", null, now), at: 0, name: "dockr", step: "Downloading the source" };
  assert.deepEqual(rowView(l, "dockr"), { spin: true, text: "Updating · Downloading the source", tone: "accent", close: false });
  // Queued, between mods, and ended: the banner says it, not a row.
  assert.equal(rowView(allQ(), "dockr"), null);
  assert.equal(rowView({ ...r, name: null }, "gitr"), null);
  for (const state of ["done", "failed", "stopped"]) assert.equal(rowView({ ...r, state }, "gitr"), null);
});

test("bannerView: Update all queued, running in the list and in the badge", () => {
  assert.deepEqual(bannerView(allQ()), { spin: true, text: "Update all · waiting for the badge", close: false });
  assert.deepEqual(bannerView(defer(allQ(), "B", now)), { spin: true, text: "Update all · waiting for the check to finish", close: false });
  assert.deepEqual(bannerView(allR()), { spin: true, text: "Updating 2 of 3 · gitr · Writing main.js (3 of 6)", close: true });
  const l = { ...ask("all", { names: NAMES, at: 0, name: null, failed: [] }, "L", null, now), name: "dockr", step: "Starting" };
  assert.deepEqual(bannerView(l), { spin: true, text: "Updating 1 of 3 · dockr · Starting", close: false });
  // Between mods: the next one, no step.
  assert.deepEqual(bannerView({ ...allR(), at: 2, name: null }), { spin: true, text: "Updating 3 of 3 · vaultr", close: true });
  // Past the last mod, before the end is written.
  assert.equal(bannerView({ ...allR(), at: 3, name: null }).text, "Updating 3 of 3 · vaultr");
  // Just accepted, before the first mod.
  assert.equal(bannerView({ ...accept(allQ(), "B", false, now) }).text, "Updating 1 of 3 · dockr");
});

test("bannerView: Update all ended, done or with failures, and stopped", () => {
  assert.deepEqual(bannerView({ ...allR(), state: "done", at: 3, name: null, failed: [] }),
    { spin: false, done: true, text: "Updated 3 mods. A backup of each is kept.", tone: "done" });
  assert.deepEqual(bannerView({ ...allR(), state: "done", at: 3, name: null, failed: [["gitr", "Copying x failed: y"]] }),
    { spin: false, done: true, text: "Updated 2 of 3. gitr: Copying x failed: y", tone: "blocked" });
  const stopped = (why, files) => bannerView({ ...allR(), state: "stopped", why, files, failed: [["dockr", "e"]] }).text;
  assert.equal(stopped("restart", true), "Updated 0 of 3. dockr: e · gitr: Moddr restarted before it finished. Some files were already replaced · vaultr: not started");
  assert.equal(stopped("list", false), "Updated 0 of 3. dockr: e · gitr: Moddr was closed before it finished · vaultr: not started");
  assert.equal(bannerView({ ...allQ(), state: "stopped", why: "not started" }).text,
    "Updated 0 of 3. dockr: not started · gitr: not started · vaultr: not started");
  assert.equal(bannerView({ ...allR(), state: "stopped", why: "restart" }).tone, "blocked");
  // An old record from before states
  assert.equal(bannerView({ id: "c", kind: "all", names: NAMES, at: 0, name: "dockr", failed: [], stopped: true }).text,
    "Updated 0 of 3. dockr: Moddr was closed before it finished · gitr: not started · vaultr: not started");
  // Not Update all
  assert.equal(bannerView(ask("update", { name: "dockr" }, "L", null, now)), null);
  assert.equal(bannerView(null), null);
});

test("badgeTip: Update all queued and running", () => {
  assert.equal(badgeTip(allQ()), "Moddr is updating 3 mods · Waiting for the badge");
  assert.equal(badgeTip(defer(allQ(), "B", now)), "Moddr will update 3 mods after the check");
  assert.equal(badgeTip(allR()), "Moddr is updating 2 of 3 mods · gitr · Writing main.js (3 of 6)");
  assert.equal(badgeTip({ ...allR(), at: 2, name: null }), "Moddr is updating 3 of 3 mods · vaultr");
  for (const state of ["done", "failed", "stopped"]) assert.equal(badgeTip({ ...allR(), state }), null);
});

test("toast: Update all, none failed, some failed, a stop", () => {
  const end = { ...allR(), state: "done", at: 3, name: null };
  assert.deepEqual(toast({ ...end, failed: [] }), { title: "3 mods updated", body: "dockr, gitr, vaultr", level: "info", action: OPEN });
  assert.deepEqual(toast({ ...end, failed: [["gitr", "a"], ["vaultr", "b"]] }),
    { title: "Updated 1 of 3 mods", body: "gitr: a · vaultr: b", level: "warning", action: OPEN });
  assert.deepEqual(toast({ ...end, names: ["dockr"], failed: [] }), { title: "1 mod updated", body: "dockr", level: "info", action: OPEN });
  assert.equal(toast({ ...allR(), state: "stopped", why: "restart" }), null);
  assert.equal(toast(allR()), null);
});

test("rowView, stepText, badgeTip and toast for Moddr's own staging (kind self)", () => {
  const r = ask("self", { name: "moddr", action: "update" }, "L", null, now);
  assert.equal(r.runner, "list");
  assert.equal(stepText({ ...r, step: "Finding an agent" }), "Updating · Finding an agent");
  assert.equal(stepText({ ...r, action: "restore", step: "Writing the brief" }), "Restoring · Writing the brief");
  assert.deepEqual(rowView({ ...r, step: "Downloading the source" }, "moddr"), { spin: true, text: "Updating · Downloading the source", tone: "accent", close: false });
  assert.equal(rowView(r, "dockr"), null);
  assert.deepEqual(rowView({ ...r, state: "failed", error: "No agent is installed on this computer." }, "moddr"),
    { spin: false, text: "No agent is installed on this computer.", tone: "blocked", close: false });
  assert.equal(rowView({ ...r, state: "stopped", why: "list" }, "moddr").text, "Moddr was closed before the update space was ready. u starts again.");
  // Nothing to do: the row says so once.
  assert.deepEqual(rowView({ ...r, state: "done", note: "Your files already match 0bbc8bc." }, "moddr"),
    { spin: false, text: "Your files already match 0bbc8bc.", tone: "muted", close: false });
  assert.equal(rowView({ ...r, state: "done" }, "moddr"), null);
  assert.equal(badgeTip(r), null);
  assert.equal(toast({ ...r, state: "done" }), null);
});

test("badgeLive: a hint beaten within STALE; an old hint without beats counts from its start", () => {
  assert.equal(badgeLive({ id: "B", at: now - 60e3, beat: now - 5e3 }, now), true);
  assert.equal(badgeLive({ id: "B", at: now - 60e3, beat: now - STALE }, now), false);
  assert.equal(badgeLive({ id: "B", at: now - 1e3 }, now), true);
  assert.equal(badgeLive({ id: "B", at: now - STALE }, now), false);
  assert.equal(badgeLive(null, now), false);
});

test("hintBeat: a badge takes an empty or dead hint, beats its own when due, and leaves another live badge's", () => {
  const taken = hintBeat(null, "B", now);
  assert.deepEqual(taken, { id: "B", at: now, beat: now });
  assert.equal(badgeLive(taken, now), true);
  // Its own: beaten every BEAT, nothing written in between.
  const mine = { id: "B", at: now - 60e3, beat: now - 2e3 };
  assert.equal(hintBeat(mine, "B", now), null);
  assert.deepEqual(hintBeat(mine, "B", now - 2e3 + BEAT), { id: "B", at: now - 60e3, beat: now - 2e3 + BEAT });
  // Another badge's live hint is left alone.
  assert.equal(hintBeat({ id: "A", at: now - 60e3, beat: now - 2e3 }, "B", now), null);
  assert.equal(hintBeat({ id: "A", at: now - 2e3 }, "B", now), null);
});

test("RF16: a second badge takes over the hint of one gone without closing, so the hint stays live", () => {
  // A held the hint and went away at t0 without closing. B ticks every second.
  const t0 = now;
  let hint = { id: "A", at: t0 - 60e3, beat: t0 };
  for (let t = t0 + 1e3; t <= t0 + 2 * STALE; t += 1e3) {
    const next = hintBeat(hint, "B", t);
    if (next) hint = next;
    assert.equal(badgeLive(hint, t), true, `live at +${t - t0} ms`);
  }
  assert.equal(hint.id, "B");
  // A list that asks and closes at once, with B live, leaves its request for B.
  const q = ask("update", { name: "dockr" }, "L", hint, t0 + 2 * STALE);
  assert.equal(leftQueued(q, "L", hint, t0 + 2 * STALE + 500), null);
});

test("leftQueued: a list closing on its own unanswered request stops it when no live badge took it", () => {
  const hint = { id: "B", at: now - 60e3, beat: now - 2e3 };
  const q = ask("update", { name: "dockr" }, "L", hint, now - 1e3);
  // A live badge has a second or two to answer: the request is left for it.
  assert.equal(leftQueued(q, "L", hint, now), null);
  // No answer by ANSWER: no live badge.
  const late = leftQueued(q, "L", hint, now - 1e3 + ANSWER);
  assert.equal(late.state, "stopped");
  assert.equal(late.why, "list");
  assert.equal(late.ended, now - 1e3 + ANSWER);
  // The hint stopped beating (a crash): stopped at once.
  const dead = { id: "B", at: now - 60e3, beat: now - STALE };
  assert.equal(leftQueued(q, "L", dead, now).state, "stopped");
  assert.equal(leftQueued(q, "L", null, now).state, "stopped");
  // The row then says the list closed, and nothing waits.
  assert.equal(rowView(leftQueued(q, "L", null, now), "dockr").text, "The update stopped: Moddr was closed before it finished. Your files were not changed.");
  assert.equal(active(leftQueued(q, "L", null, now), now), false);
  // Update all reads as stopped too, every mod not started.
  const all = ask("all", { names: ["a", "b"], at: 0, name: null, failed: [] }, "L", hint, now - 1e3);
  assert.equal(bannerView(leftQueued(all, "L", null, now)).text, "Updated 0 of 2. a: not started · b: not started");
});

test("leftQueued: leaves a request a badge heard, took or that another list asked", () => {
  const q = ask("update", { name: "dockr" }, "L", { id: "B", at: now }, now - 10e3);
  assert.equal(leftQueued(defer(q, "B", now - 9e3), "L", null, now), null);
  assert.equal(leftQueued(accept(q, "B", false, now - 9e3), "L", null, now), null);
  assert.equal(leftQueued(q, "L2", null, now), null);
  assert.equal(leftQueued(null, "L", null, now), null);
  assert.equal(leftQueued({ ...q, state: "done" }, "L", null, now), null);
});

// U1 (test report): Update all in the badge, the list reopened about 1 s before the batch ends.
// The shared values as the copies write them, in order.
test("U1: a list reopened just before Update all ends shows the finished banner, and only its close clears it", () => {
  const hint = { id: "B", at: now - 60e3, beat: now - 2e3 };
  const asked = ask("all", { names: ["dockr", "gitr"], at: 0, name: null, failed: [] }, "L1", hint, now - 30e3);
  let work = accept(asked, "B", false, now - 29e3);
  work = { ...work, at: 1, name: "gitr", step: "Downloading the source", beat: now - 2e3 };
  // L1 closed long ago (its close cleared moddr.open). L2 opens at now - 1 s: its init.
  let open = { id: "L2", beat: now - 1e3 };
  assert.equal(orphaned(work, "L2", now - 1e3), null); // takeLeft writes nothing: the badge beats
  // The badge settles gitr and ends the batch at now.
  work = { ...work, ...{ at: 2, name: null, files: false, failed: [] }, state: "done", step: null, ended: now, beat: now };
  assert.equal(listOpen(open, now), true); // no toast: a list is open
  // L2's next watch and render: nothing taken, the finished banner.
  assert.equal(takeBack(work, "L2", now + 2e3), null);
  assert.equal(orphaned(work, "L2", now + 2e3), null);
  assert.deepEqual(bannerView(work), { spin: false, done: true, text: "Updated 2 mods. A backup of each is kept.", tone: "done" });
  // Only L2's close (an ended record) or its ✕ clears it. A list that opens after that sees none.
  // A list that closed before the end and was not open at it gets the toast.
  open = null;
  assert.equal(listOpen(open, now), false);
  assert.equal(toast(work).title, "2 mods updated");
});
