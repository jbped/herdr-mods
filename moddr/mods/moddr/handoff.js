// Who runs an update or a restore, and what the row, the badge and the toast say about it. No
// herdr import, so the tests can run it. main.js reads and writes the shared values and calls
// these with the record, a copy id and the time.
//
// Herdr cancels a copy's pending calls when it closes, so work that must outlive the list runs in
// the badge's copy, which stays alive while the list opens and closes:
//
//   moddr.badge  { id, at, beat } a badge copy is in the layout, beaten every BEAT. A hint: the
//                              list asks it first.
//   moddr.open   { id, beat }  a list copy is open, beaten every 3 s. The badge toasts only
//                              while no list is open.
//   moddr.work   the one job:  { id, by, runner, kind, name, backup, state, step, error, why,
//                files, asked, started, beat, ended, heard } and Update all's { names, at, failed }.
//                Moddr's own staging (kind "self", self.js) adds action and, done with nothing
//                to do, note.
//                id: the copy holding it (the list while queued, the runner after). by: the list
//                that asked. runner: "list" or "badge". state: queued, running, done, failed,
//                stopped. why (stopped): "list" (the list closed), "restart" (the badge closed or
//                went stale), "not started". heard: the badge that is waiting for a check.
//
// Every copy runs in one JS runtime (probed for #128), so a read of moddr.work and a write in the
// same synchronous block cannot interleave with another copy: the first accept or takeBack wins.
import { STALE, beatDue, stoppedBatch, stoppedText } from "./guard.js";

export const ACCEPT = 5e3; // a queued job no badge took by then goes back to the list
export const ANSWER = 3e3; // a live badge takes or hears a queued job within its 1 s tick; by then none is live
const OPEN_STALE = 10e3; // a list that has not beaten for this long is closed
export const WAIT_BADGE = "Waiting for the badge";
export const WAIT_CHECK = "Waiting for the check to finish";
const ENDED = new Set(["done", "failed", "stopped"]);
const OPEN = { name: "mod.open", args: { name: "moddr" } };

/** The record's state, reading a record from before states: { stopped: true } is stopped by the
 *  list, any other is running in the list. */
function stateOf(r) {
  if (r?.state) return r.state;
  return r?.stopped ? "stopped" : "running";
}

const stop = (r, why, now) => ({ ...r, state: "stopped", why, ended: now, stopped: undefined });

/** The record the list writes on confirm: queued for the badge when one is in the layout, else
 *  running in the list. */
export function ask(kind, fields, listId, badgeHint, now) {
  const base = { ...fields, kind, id: listId, by: listId, asked: now, files: false };
  if (badgeHint) return { ...base, state: "queued", step: WAIT_BADGE };
  return { ...base, state: "running", runner: "list", step: "Starting", started: now, beat: now };
}

/** The record once the badge `badgeId` takes it, or null: it is not queued, or a check is running
 *  (`refreshing`), which the job waits for. */
export function accept(record, badgeId, refreshing, now) {
  if (record?.state !== "queued" || refreshing) return null;
  return { ...record, id: badgeId, runner: "badge", state: "running", step: "Starting", started: now, beat: now };
}

/** The record a badge writes when it leaves a queued job for a running check, and every BEAT
 *  while it waits, or null when there is nothing to write. A heard job is not taken back by the
 *  list. */
export function defer(record, badgeId, now) {
  if (record?.state !== "queued") return null;
  if (record.step === WAIT_CHECK && record.heard === badgeId && !beatDue(Number(record.beat) || 0, now)) return null;
  return { ...record, step: WAIT_CHECK, heard: badgeId, beat: now };
}

/** The record once the list that asked runs it itself, because no badge answered within ACCEPT.
 *  Null otherwise. */
export function takeBack(record, listId, now) {
  if (record?.state !== "queued" || record.by !== listId || record.id !== listId || record.heard) return null;
  if (now - (Number(record.asked) || 0) < ACCEPT) return null;
  return { ...record, runner: "list", state: "running", step: "Starting", started: now, beat: now };
}

/** The stopped record to write when the copy running the job went away (it stopped beating), a
 *  queued job was never taken, or the record is from before states and says stopped. Null when
 *  there is nothing to write: no job, this copy's own, still live, or already ended. */
export function orphaned(record, id, now) {
  if (!record?.kind) return null;
  const state = stateOf(record);
  if (!record.state && state === "stopped") return stop(record, "list", now);
  if (ENDED.has(state)) return null;
  if (state === "queued") return now - (Number(record.beat) || Number(record.asked) || 0) >= STALE ? stop(record, "not started", now) : null;
  if (id && record.id === id) return null;
  if (now - (Number(record.beat) || Number(record.started) || 0) < STALE) return null;
  return stop(record, record.runner === "badge" ? "restart" : "list", now);
}

/** The stopped record a badge writes as it starts, or null. Work is never resumed after a restart:
 *  a queued job did not start, a badge's job stopped with its copy. A list running the job
 *  itself is left to it while it beats. */
export function sweep(record, badgeId, now) {
  if (!record?.kind) return null;
  const state = stateOf(record);
  if (state === "queued") return stop(record, "not started", now);
  if (state !== "running" || record.id === badgeId) return orphaned(record, badgeId, now);
  if (record.runner === "badge") return stop(record, "restart", now);
  return orphaned(record, badgeId, now);
}

/** True while the job is queued or running and its copy is live: other work waits. */
export function active(record, now) {
  if (!record?.kind) return false;
  const state = stateOf(record);
  return (state === "queued" || state === "running") && !orphaned(record, null, now);
}

/** True when the badge hint was beaten within STALE. A hint from before beats counts from `at`. */
export const badgeLive = (hint, now) => Boolean(hint?.id) && now - (Number(hint.beat) || Number(hint.at) || 0) < STALE;

/** The badge hint a badge's tick writes, or null to write nothing. A badge takes the hint when
 *  there is none or no badge beats it (its holder went away without closing), and beats its own
 *  every BEAT, so the hint stays live while any badge is. */
export function hintBeat(hint, id, now) {
  if (!badgeLive(hint, now)) return { id, at: now, beat: now };
  if (hint.id === id && beatDue(Number(hint.beat) || Number(hint.at) || 0, now)) return { ...hint, beat: now };
  return null;
}

/** The stopped record a list writes as it closes on its own request that no badge took or heard,
 *  when no badge is live: the hint stopped beating, or nothing answered within ANSWER. Null
 *  otherwise: the request is left for the badge. Reads as stopped because the list closed. */
export function leftQueued(record, listId, hint, now) {
  if (record?.state !== "queued" || record.id !== listId || record.by !== listId || record.heard) return null;
  if (badgeLive(hint, now) && now - (Number(record.asked) || 0) < ANSWER) return null;
  return stop(record, "list", now);
}

/** True when a list copy beat within OPEN_STALE. */
export const listOpen = (open, now) => Boolean(open?.id) && now - (Number(open.beat) || 0) < OPEN_STALE;

const VERB = { update: "Updating", restore: "Restoring", drift: "Preparing the drift space", self: "Updating" };

/** "Updating · Writing main.js (3 of 6)". Moddr's own staging (kind self) reads its action. */
export const stepText = (r) => `${r.kind === "self" && r.action === "restore" ? "Restoring" : VERB[r.kind] ?? "Updating"} · ${r.step || "Starting"}`;

/** What the selected row shows about work on mod `name`: { spin, text, tone, close } or null.
 *  tone is a theme color name. close: the line adds "you can close this list". Update all shows
 *  on the row of the mod in hand while it runs; its banner says the rest. */
export function rowView(record, name) {
  if (!record?.kind || record.name !== name || !name) return null;
  const state = stateOf(record);
  if (record.kind === "all") {
    if (state !== "running") return null;
    return { spin: true, text: stepText(record), tone: "accent", close: record.runner === "badge" };
  }
  if (!VERB[record.kind]) return null;
  if (state === "queued" || state === "running") {
    return { spin: true, text: stepText(record), tone: "accent", close: state === "running" && record.runner === "badge" };
  }
  if (state === "failed") return { spin: false, text: String(record.error ?? "It failed"), tone: "blocked", close: false };
  if (state === "stopped") return { spin: false, text: stoppedText({ ...record, why: record.why ?? "list" }), tone: "blocked", close: false };
  // Moddr's own staging that found nothing to do says so.
  if (state === "done" && record.note) return { spin: false, text: String(record.note), tone: "muted", close: false };
  return null;
}

/** Update all's mods, the index of the one in hand or next (clamped to the last), and its name. */
function batchAt(r) {
  const names = Array.isArray(r.names) ? r.names : [];
  const at = Math.max(0, Math.min(Number(r.at) || 0, names.length - 1));
  return { names, at, next: names[at] ?? "" };
}

/** The finished line of Update all: { text, tone }. */
function finished(names, failed) {
  if (!failed.length) return { text: `Updated ${names.length} mods. A backup of each is kept.`, tone: "done" };
  return { text: `Updated ${names.length - failed.length} of ${names.length}. ${failed.map(([n, err]) => `${n}: ${err}`).join(" · ")}`, tone: "blocked" };
}

/** What the Update all banner shows, or null when the record is not Update all. Queued or
 *  running: { spin: true, text, close }. Ended: { spin: false, done: true, text, tone }, the
 *  finished banner, a stop naming the mod in hand and the ones not started. */
export function bannerView(record) {
  if (record?.kind !== "all") return null;
  const state = stateOf(record);
  const { names, at, next } = batchAt(record);
  if (state === "queued") {
    const step = String(record.step || WAIT_BADGE);
    return { spin: true, text: `Update all · ${step[0].toLowerCase()}${step.slice(1)}`, close: false };
  }
  if (state === "running") {
    const step = record.name && record.step ? ` · ${record.step}` : "";
    return { spin: true, text: `Updating ${at + 1} of ${names.length} · ${next}${step}`, close: record.runner === "badge" };
  }
  const failed = state === "stopped"
    ? stoppedBatch({ ...record, why: record.why ?? "list" }).failed
    : (Array.isArray(record.failed) ? record.failed : []);
  return { spin: false, done: true, ...finished(names, failed) };
}

/** The badge's tooltip while an update, a restore or Update all is queued or running, without the
 *  click hint. Null otherwise. */
export function badgeTip(record) {
  if (!record?.kind || !["update", "restore", "all"].includes(record.kind)) return null;
  const state = stateOf(record);
  if (state !== "queued" && state !== "running") return null;
  if (record.kind === "all") {
    const { names, at, next } = batchAt(record);
    if (state === "queued" && record.step === WAIT_CHECK) return `Moddr will update ${names.length} mods after the check`;
    if (state === "queued") return `Moddr is updating ${names.length} mods · ${record.step || WAIT_BADGE}`;
    return `Moddr is updating ${at + 1} of ${names.length} mods · ${next}${record.name && record.step ? ` · ${record.step}` : ""}`;
  }
  const verb = record.kind === "restore" ? "restore" : "update";
  if (state === "queued" && record.step === WAIT_CHECK) return `Moddr will ${verb} ${record.name} after the check`;
  return `Moddr is ${verb === "restore" ? "restoring" : "updating"} ${record.name} · ${record.step || "Starting"}`;
}

/** The notification for work that ended, or null (a stop, or work still going). */
export function toast(record) {
  if (record?.kind === "all") {
    if (record.state !== "done") return null;
    const names = Array.isArray(record.names) ? record.names : [];
    const failed = Array.isArray(record.failed) ? record.failed : [];
    if (!failed.length) return { title: `${names.length} ${names.length === 1 ? "mod" : "mods"} updated`, body: names.join(", "), level: "info", action: OPEN };
    return { title: `Updated ${names.length - failed.length} of ${names.length} mods`, body: failed.map(([n, err]) => `${n}: ${err}`).join(" · "), level: "warning", action: OPEN };
  }
  if (!record?.kind || (record.kind !== "update" && record.kind !== "restore")) return null;
  const restore = record.kind === "restore";
  if (record.state === "done") {
    return { title: `${record.name} ${restore ? "restored" : "updated"}`, body: restore ? "A backup of the replaced files is kept." : "A backup is kept.", level: "info", action: OPEN };
  }
  if (record.state === "failed") {
    return { title: `${record.name} was not ${restore ? "restored" : "updated"}`, body: String(record.error ?? ""), level: "error", action: OPEN };
  }
  return null;
}
