// How a copy of Wayfindr was opened, and which copy does the model work (#60). No Herdr calls here.
//
// Roles, from props() once at init: "launcher" (the tiny overlay ctrl-shift-j opens, which only opens
// Wayfindr and closes), "dialog", "tab" and "pane" (the copies a person uses), "review" (a PR Review
// pane), "diff" (a Task's diff pane), else "keeper" (the hidden layout block).
//
// The lease (shared key wayfindr.lease, { copy, at }): the model work (Tasks, the CLI inbox, alignment,
// handoff rewrites, notifications, polling) runs in exactly one copy. A dialog, tab or pane copy takes
// the lease at init and renews it every 2 s; the keeper works only while the lease is stale or absent.

export const MOD = "wayfindr";
/** Shared keys: the lease, and whether the dialog opens filling the window. */
export const LEASE = "wayfindr.lease", FULL = "wayfindr.full";
/** The lease is fresh this long after its last renewal, in milliseconds. */
export const LEASE_MS = 6_000;
/** The dialog's overlay always covers the window; Wayfindr is drawn in a box this size unless full. */
export const DIALOG = { width: "96%", maxWidth: 1800, height: "92%" };
/** The dialog's overlay, as kit/open-as.js toggleDialog takes it. */
export const DIALOG_SPEC = { mod: MOD, props: { dialog: true }, kind: "dialog", width: 1, height: 1, frame: "none" };

/** The roles a person uses: they show Wayfindr and hold the lease. */
export const UI_ROLES = ["dialog", "tab", "pane"];

/**
 * The copy's role from its props.
 * @param {any} p
 * @returns {"launcher" | "dialog" | "tab" | "pane" | "review" | "diff" | "keeper"}
 */
export function roleOf(p) {
  const x = p && typeof p === "object" ? p : {};
  if (x.dialog === true) return "dialog";
  if (x.overlay != null) return "launcher";
  if (x.tab === true) return "tab";
  if (x.pane === true) return "pane";
  if (x.pr != null) return "review";
  if (typeof x.task === "string" && x.task && x.diff != null) return "diff";
  return "keeper";
}

/** True while the lease was renewed within LEASE_MS. @param {any} lease @param {number} now */
export function leaseFresh(lease, now) {
  return Boolean(lease && typeof lease === "object" && typeof lease.copy === "string" && typeof lease.at === "number" && now - lease.at < LEASE_MS && lease.at <= now + LEASE_MS);
}

/**
 * One 2 s step of the lease for a copy: whether it does the model work now, and the lease to write
 * (undefined: leave it). A UI copy renews its own lease and takes a stale one; the keeper works only
 * while no fresh lease exists; review and diff panes never work.
 * @param {{ role: string, lease: any, copy: string, now: number }} a
 * @returns {{ holds: boolean, write?: { copy: string, at: number } }}
 */
export function leaseStep({ role, lease, copy, now }) {
  if (UI_ROLES.includes(role)) {
    if (lease?.copy === copy || !leaseFresh(lease, now)) return { holds: true, write: { copy, at: now } };
    return { holds: false };
  }
  if (role === "keeper") return { holds: !leaseFresh(lease, now) };
  return { holds: false };
}

/** The lease a closing copy leaves: null when it held it, else undefined (leave it). @param {any} lease @param {string} copy */
export function leaseOnClose(lease, copy) {
  return lease?.copy === copy ? null : undefined;
}

/**
 * How Wayfindr opens, as kit/open-as.js launch takes it.
 * @param {(mod: string, spec: any) => unknown} toggleDialog kit/open-as.js's
 */
export function howOf(toggleDialog) {
  return { name: "Wayfindr", tab: { tab: true }, dialog: () => toggleDialog(MOD, DIALOG_SPEC) };
}

/** What the close key, `q` at the top and the header's close button do in each role. */
export function closeAction(role, { esc = false } = {}) {
  if (role === "dialog") return "dismiss";
  if (role === "tab") return esc ? null : "closeTab";
  if (role === "pane") return esc ? null : "closePane";
  return null;
}
