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
  // match: the kit finds Wayfindr's tab by its name, never a PR Review or diff pane's tab.
  return { name: "Wayfindr", tab: { tab: true }, match: "Wayfindr", dialog: () => toggleDialog(MOD, DIALOG_SPEC) };
}

// Every copy without props (the keeper, or a Review pane that lost its props) registers in this shared map,
// { [copy id]: when }, and the keeper renews its entry; an entry older than COPY_WINDOW_MS is gone.
export const COPIES = "wayfindr.copies", COPY_WINDOW_MS = 30_000;

/** The first layout node whose content runs Wayfindr, or null. @param {any} node */
export function keeperBlock(node) {
  if (!node || typeof node !== "object") return null;
  if (node.content?.mod === MOD) return node;
  for (const c of node.children ?? []) { const hit = keeperBlock(c); if (hit) return hit; }
  return null;
}

/**
 * The keeper block's id to wake, or null. Herdr loads a hidden block only once it has been shown, so a hidden
 * Wayfindr block with no fresh entry in the copies map has no running keeper yet.
 * @param {any} tree layout() @param {any} copies shared(COPIES) @param {number} now
 */
export function keeperToWake(tree, copies, now) {
  const block = keeperBlock(tree);
  if (!block || typeof block.id !== "string" || !block.hidden) return null;
  const fresh = Object.values(copies && typeof copies === "object" ? copies : {}).some((at) => typeof at === "number" && now - at < COPY_WINDOW_MS);
  return fresh ? null : block.id;
}

/**
 * Loads the keeper (#60 Q1): shows the hidden block and hides it again, once, when keeperToWake says so.
 * Takes Herdr's calls, so this file stays free of the herdr module. Returns the woken block's id, or null.
 * @param {{ layout: () => any, shared: (k: string) => unknown, run: (c: string, a?: any) => unknown }} h
 */
export function wakeKeeper(h) {
  const id = keeperToWake(h.layout(), h.shared(COPIES), Date.now());
  if (!id) return null;
  h.run("layout.show", { id });
  h.run("layout.hide", { id });
  return id;
}

/** What the close key, `q` at the top and the header's close button do in each role. */
export function closeAction(role, { esc = false } = {}) {
  if (role === "dialog") return "dismiss";
  if (role === "tab") return esc ? null : "closeTab";
  if (role === "pane") return esc ? null : "closePane";
  return null;
}
