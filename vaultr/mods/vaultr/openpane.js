// Vaultr as a pane in the current tab, beside the terminals: the Vaultr Pane. Copied from Brunr's
// openpane.js and changed: the choice lives in kit/open-as.js ("Open as: Pane"), and the pane the
// key acts on is the one Vaultr opened itself, found by its slot ("pane:<tab>" in shared
// "vaultr.slots"), so a pane opened from the palette is not taken for it. The key splits the
// focused pane the first time, then moves the keyboard to the Vaultr Pane, and from it back to the
// pane you came from. q closes it.
import { shared, setShared, focused, panes, run } from "herdr";

/** The pane to go back to. @param {string} mod */
const backKey = (mod) => `${mod}.pane-back`;
/** @param {string} mod */
const slotsOf = (mod) => shared(`${mod}.slots`) ?? {};

/** True while the mod's dialog is open (the dialog keeps { overlay, seen } here). @param {string} mod */
export const dialogOpen = (mod) => shared(`${mod}.dialog`)?.overlay != null;

/**
 * The Vaultr Pane in this tab, or null: the pane its slot names, while it is the mod's and in that tab.
 * @param {{ pane: string, mod?: string, tab: string, focused: boolean }[]} all @param {string} mod
 * @param {string | null | undefined} tab @param {any} slots shared "<mod>.slots"
 */
export function paneIn(all, mod, tab, slots) {
  if (!tab) return null;
  const at = slots && typeof slots === "object" ? slots[`pane:${tab}`] : null;
  return at ? all.find((p) => p.pane === at.pane && p.mod === mod && p.tab === tab) ?? null : null;
}

/**
 * What the key does, from the panes and the focus: "split" (no Vaultr Pane in this tab),
 * "focus" (go to it) or "back" (it has the keyboard: go back to `to`, or stay when that pane is gone).
 * @param {{ pane: string, mod?: string, tab: string, focused: boolean }[]} all @param {string} mod
 * @param {{ tab: string, pane: string | null } | null} here @param {unknown} back @param {any} slots
 * @returns {{ do: "split" } | { do: "focus", pane: string } | { do: "back", to: string | null }}
 */
export function keyAction(all, mod, here, back, slots) {
  const own = paneIn(all, mod, here?.tab, slots);
  if (!own) return { do: "split" };
  if (!own.focused) return { do: "focus", pane: own.pane };
  return { do: "back", to: typeof back === "string" && back !== own.pane && all.some((p) => p.pane === back) ? back : null };
}

/** The pane the key goes back to from the Vaultr Pane. @param {string} mod @param {string} pane */
export function setPaneBack(mod, pane) { setShared(backKey(mod), pane); }

/**
 * Splits `pane` (the focused one when null) to the right with a new Vaultr Pane for `tab`.
 * @param {string} mod @param {{ tab: string, pane: string | null }} at @param {Record<string, unknown>} [extra] more props, such as `open`
 */
export function splitPane(mod, at, extra = {}) {
  if (at.pane) setShared(backKey(mod), at.pane);
  run("pane.split", { ...(at.pane ? { pane: at.pane } : {}), direction: "right", mod, props: { pane: true, slot: `pane:${at.tab}`, ...extra } });
}

/** The key: opens the pane, goes to it, or goes back from it. Throws when there is no pane to split. @param {string} mod */
export function togglePane(mod) {
  const here = focused();
  const a = keyAction(panes(), mod, here, shared(backKey(mod)), slotsOf(mod));
  if (a.do === "back") { if (a.to) run("pane.focus", { pane: a.to }); return; }
  // Herdr focuses the pane. The mod's own command then gives its copy the keyboard.
  if (a.do === "focus") { if (here?.pane) setShared(backKey(mod), here.pane); run("pane.focus", { pane: a.pane }); run(`${mod}.focus`); }
  else if (here?.tab) splitPane(mod, { tab: here.tab, pane: here.pane });
  else throw new Error("no tab to split a pane in");
}

/**
 * Closes the Vaultr Pane in the focused tab. With `giveBack`, the keyboard goes to the pane it came from.
 * @param {string} mod @param {boolean} [giveBack]
 */
export function closePane(mod, giveBack = true) {
  const all = panes();
  const own = paneIn(all, mod, focused()?.tab, slotsOf(mod));
  if (!own) return;
  const back = shared(backKey(mod));
  run("pane.close", { pane: own.pane });
  if (giveBack && typeof back === "string" && back !== own.pane && all.some((p) => p.pane === back)) run("pane.focus", { pane: back });
}

/** The pane the Vaultr Pane came from, while it is open. @param {string} mod */
export function paneBack(mod) {
  const back = shared(backKey(mod));
  return typeof back === "string" && panes().some((p) => p.pane === back) ? back : null;
}
