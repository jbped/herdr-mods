// Deadlines, and the shared marks a copy leaves while it works. No herdr import, so the tests can
// run it.
//
// Herdr cancels a copy's pending calls when the copy closes (the dialog shut mid-update) or
// reloads. The awaited call then never settles, and nothing after it runs, a finally included.
// So a working copy beats: a timer of its own refreshes its mark's `beat`, and a mark whose beat
// is old belongs to a copy that is gone.
//
//   moddr.running  { id, at, beat } while a copy refreshes.
//   moddr.work     { id, kind, name, started, beat, files, stopped } while the dialog updates
//                  ("update"), restores ("restore"), prepares a drift space ("drift") or
//                  stages Moddr's own update or restore ("self", with action), and for
//                  Update all ("all") also { names, at, failed }: the mods in order, the index of the
//                  one in hand, [[name, error]] so far. Between mods name is null: none is in hand. files: the live mod's files were being
//                  written. stopped: the copy closed before the work ended.

export const BEAT = 10e3; // how often a working copy refreshes its mark
export const STALE = 35e3; // a mark not refreshed for this long is from a copy that went away
const EARLY = 1e3; // a timer may fire this much early and still beat

/** True when a mark last beaten at `last` is due a beat. A tick of the BEAT timer that fires a
 *  little early still beats, so beats stay about BEAT apart, well under STALE. */
export const beatDue = (last, now = Date.now()) => now - last >= BEAT - EARLY;

/** An id for one copy, so a copy knows its own mark. */
export const copyId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** True when the mark is another copy's and that copy beat within STALE. A mark from before
 *  beats (no beat, no id) counts from its start. */
export function othersMark(mark, id, now = Date.now()) {
  if (!mark?.at || (id && mark.id === id)) return false;
  return now - (Number(mark.beat) || Number(mark.at)) < STALE;
}

/**
 * Settles as the promise does, or rejects with "<what> did not answer in <n> s" after `ms`.
 * `wait(ms)` is the calling copy's timer (cx.timer). Without one the promise is returned as is.
 */
export function within(promise, ms, wait, what) {
  if (!wait) return promise;
  const late = wait(ms).then(() => { throw new Error(`${what} did not answer in ${Math.round(ms / 1000)} s`); });
  return Promise.race([promise, late]);
}

/**
 * fetch(url, opts) with one deadline over the request and its body: a server that sends the
 * headers and then stalls the body fails too. Answers { ok, status, text } with the body read.
 */
export function fetchWithin(fetch, url, opts, ms, wait, what) {
  const whole = Promise.resolve().then(() => fetch(url, opts)).then(async (r) => {
    const body = await r.text();
    return { ok: r.ok, status: r.status, text: async () => body };
  });
  return within(whole, ms, wait, what);
}

/** The change to an Update all record once the mod at `at` has settled: the next one is not in
 *  hand yet, and `failed` (copied) holds the settled mod's error if it had one. A close now
 *  reports the settled mod as it ended, not as stopped. */
export const batchSettled = (at, failed) => ({ at: at + 1, name: null, files: false, failed: failed.map((f) => [...f]) });

/** The work record left by a copy that went away before its work ended, or null: this copy's own,
 *  and one still beating, are not left. */
export function leftWork(work, id, now = Date.now()) {
  if (!work?.kind || (id && work.id === id)) return null;
  if (work.stopped || now - (Number(work.beat) || Number(work.started) || 0) >= STALE) return work;
  return null;
}

const CLOSED = "Moddr was closed before it finished";

/** What the mod's row says about single work that stopped with its copy. work.why (handoff.js):
 *  "list" or none, the list closed; "restart", the badge's copy went away; "not started". */
export function stoppedText(work) {
  if (work.kind === "drift") return "Moddr was closed before the drift space was ready. a starts again.";
  if (work.kind === "self") {
    const restore = work.action === "restore";
    return `Moddr was closed before the ${restore ? "restore" : "update"} space was ready. ${restore ? "z" : "u"} starts again.`;
  }
  const what = work.kind === "restore" ? "restore" : "update";
  if (work.why === "not started") return `The ${what} did not start: Moddr restarted first.`;
  const cause = work.why === "restart" ? "Moddr restarted before it finished" : CLOSED;
  return `The ${what} stopped: ${cause}. ${work.files ? "Some files were already replaced." : "Your files were not changed."}`;
}

/** Update all, stopped with its copy, as the dialog's finished batch: the mod in hand and every
 *  later one fail with why. work.why "restart": the badge's copy went away (handoff.js). */
export function stoppedBatch(work) {
  const names = Array.isArray(work.names) ? work.names : [];
  const at = Math.max(0, Math.min(Number(work.at) || 0, names.length));
  const failed = (Array.isArray(work.failed) ? work.failed : []).filter((f) => names.indexOf(f[0]) < at);
  // The mod at `at` is in hand only while the record names it: batchSettled clears the name.
  const inHand = at < names.length && work.name === names[at];
  const cause = work.why === "restart" ? "Moddr restarted before it finished" : CLOSED;
  if (inHand) failed.push([names[at], `${cause}${work.files ? ". Some files were already replaced" : ""}`]);
  for (const n of names.slice(inHand ? at + 1 : at)) failed.push([n, "not started"]);
  return { names, at, failed, done: true };
}
