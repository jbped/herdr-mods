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
//                  ("update"), restores ("restore") or prepares a drift space ("drift"), and for
//                  Update all ("all") also { names, at, failed }: the mods in order, the index of the
//                  one in hand, [[name, error]] so far. files: the live mod's files were being
//                  written. stopped: the copy closed before the work ended.

export const BEAT = 10e3; // how often a working copy refreshes its mark
export const STALE = 35e3; // a mark not refreshed for this long is from a copy that went away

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

/** The work record left by a copy that went away before its work ended, or null: this copy's own,
 *  and one still beating, are not left. */
export function leftWork(work, id, now = Date.now()) {
  if (!work?.kind || (id && work.id === id)) return null;
  if (work.stopped || now - (Number(work.beat) || Number(work.started) || 0) >= STALE) return work;
  return null;
}

const CLOSED = "Moddr was closed before it finished";

/** What the mod's row says about single work that stopped with its copy. */
export function stoppedText(work) {
  if (work.kind === "drift") return "Moddr was closed before the drift space was ready. a starts again.";
  const what = work.kind === "restore" ? "restore" : "update";
  return `The ${what} stopped: ${CLOSED}. ${work.files ? "Some files were already replaced." : "Your files were not changed."}`;
}

/** Update all, stopped with its copy, as the dialog's finished batch: the mod in hand and every
 *  later one fail with why. */
export function stoppedBatch(work) {
  const names = Array.isArray(work.names) ? work.names : [];
  const at = Math.max(0, Math.min(Number(work.at) || 0, names.length));
  const failed = (Array.isArray(work.failed) ? work.failed : []).filter((f) => names.indexOf(f[0]) < at);
  if (at < names.length) failed.push([names[at], `${CLOSED}${work.files ? ". Some files were already replaced" : ""}`]);
  for (const n of names.slice(at + 1)) failed.push([n, "not started"]);
  return { names, at, failed, done: true };
}
