// Vaultr opens as a dialog, a tab or a pane, as each person chooses on one settings row,
// "Open as: Dialog · Tab · Pane". Copied from Brunr's kit/open-as.js and changed: one value,
// shared "<mod>.open-as", in place of Brunr's two switches; the tab is per space and found by its
// slot; the launcher takes the pane case; a change moves the shown copy for all six pairs.
// Unlike the rest of kit/, this file is Vaultr's own: it imports Vaultr's place.js, openpane.js
// and state.js, so it cannot be copied into another mod as it is. Every function takes the mod's
// name and passes it on, down to place.js's liveSlot.
// Settings live in Herdr's shared state, not localStorage: every dialog, tab and pane is a new
// copy of the mod with its own localStorage.
//
// The mod's key (mod.open:<mod>) opens a tiny overlay copy that only does this and closes:
//   init:  if (isLauncher()) { launch(MOD, HOW, cx); return; }
// Dialog: the key opens it, and again closes it.
// Tab: the key goes to the space's Vaultr Tab (making it the first time), and again goes back to
// the tab you came from. Pane: openpane.js's togglePane. q closes the tab (closeTab) or pane.
//
// The settings panel's row:
//   new Shortcuts({ ..., storage: sharedStorage(MOD), options: [openAsOption(MOD)], onChange: (id, v) => onOpenAsChange(MOD, id, v, HOW) })
// onOpenAsChange gives false when the move failed: the row then goes back to openAs(MOD).
//
// HOW: { name: the tab's name, dialog: (open) => the dialog's OverlaySpec, open: () => the
// note this copy shows ({ vault, note, ... }) or null, say: (title, body) => tells the person,
// titled by what went wrong }
import { shared, setShared, focused, spaces, panes, run, props, openOverlay, closeOverlay } from "herdr";
import { liveSlot, slotOf } from "../place.js";
import { splitPane, togglePane, closePane, paneIn, paneBack, setPaneBack } from "../openpane.js";
import { stateKeys, FAIL_TITLES } from "../state.js";

/** The settings row's id. */
export const OPEN_AS = "open-as";
/** The row's choices, in the order space moves through them. */
const CHOICES = [{ value: "dialog", label: "Dialog" }, { value: "tab", label: "Tab" }, { value: "pane", label: "Pane" }];

/** @param {string} mod */
const openAsKey = (mod) => stateKeys(mod).openAs;
/** The tab to go back to: `{ space, tab, pane }`. @param {string} mod */
const backKey = (mod) => stateKeys(mod).back;
/** The open dialog: `{ overlay, seen }`, written by the dialog itself. @param {string} mod */
const dialogKey = (mod) => stateKeys(mod).dialog;
/** Each slotted tab or pane copy: `{ [slot]: { pane, tab } }`. @param {string} mod */
const slotsKey = (mod) => stateKeys(mod).slots;
/** The note a reused copy shows next (main.js takes it in render). @param {string} mod */
const gotoKey = (mod) => stateKeys(mod).goto;

/**
 * localStorage's getItem and setItem, kept in Herdr's shared state under `<mod>.saved.<key>`,
 * so every copy of the mod (dialogs, tabs, panes) reads and writes the same values.
 * @param {string} mod
 */
export function sharedStorage(mod) {
  return {
    /** @param {string} key */
    getItem: (key) => {
      const v = shared(`${mod}.saved.${key}`);
      return typeof v === "string" ? v : null;
    },
    /** @param {string} key @param {string} value */
    setItem: (key, value) => { setShared(`${mod}.saved.${key}`, String(value)); },
    /** @param {string} key */
    removeItem: (key) => { setShared(`${mod}.saved.${key}`, null); },
  };
}

/** Where the mod opens: "dialog", "tab" or "pane". Missing or anything else is the dialog. @param {string} mod */
export function openAs(mod) {
  const v = shared(openAsKey(mod));
  return CHOICES.some((c) => c.value === v) ? /** @type {string} */ (v) : "dialog";
}

/** Saves the choice. Anything but the three is the dialog. @param {string} mod @param {string} choice */
export function setOpenAs(mod, choice) {
  setShared(openAsKey(mod), CHOICES.some((c) => c.value === choice) ? choice : "dialog");
}

/** The settings panel's choice row. Pass to Shortcuts' `options`. @param {string} mod */
export function openAsOption(mod) {
  return { id: OPEN_AS, label: "Open as", choices: CHOICES, value: openAs(mod) };
}

/** True for the copy the key opens, which only launches the mod and closes. */
export function isLauncher() {
  const p = props() ?? {};
  return p.overlay !== undefined && !p.dialog;
}

/** @param {string} mod */
const slots = (mod) => shared(slotsKey(mod)) ?? {};

/**
 * Called by a tab or pane copy in init: writes the focused pane under its slot, when that pane is
 * the mod's and in the slot's place. Slots whose pane is gone are dropped. False when the focused
 * pane is not this copy's (Herdr had not focused it yet).
 * @param {string} mod @param {string} slot
 */
export function claimSlot(mod, slot) {
  const here = focused(), all = panes();
  const pane = all.find((p) => p.pane === here?.pane);
  if (!pane || pane.mod !== mod) return false;
  const kind = slotOf(slot);
  if (kind === "pane" && slot !== `pane:${pane.tab}`) return false;
  if (kind === "tab" && slot !== `tab:${here?.space}`) return false;
  if (kind !== "tab" && kind !== "pane") return false;
  // A tab Vaultr opens holds only its pane.
  if (kind === "tab" && all.some((p) => p.tab === pane.tab && p.pane !== pane.pane)) return false;
  /** @type {Record<string, { pane: string, tab: string }>} */
  const kept = {};
  const before = slots(mod);
  for (const s of Object.keys(before)) {
    const live = liveSlot(before, s, all, mod);
    if (!live) continue;
    // In a move the old copy can still be focused as the new one starts: its pane is not this one.
    if (live.pane === pane.pane && s !== slot) return false;
    if (live.pane !== pane.pane) kept[s] = live;
  }
  kept[slot] = { pane: pane.pane, tab: pane.tab };
  setShared(slotsKey(mod), kept);
  return true;
}

/** Called by a tab or pane copy as it closes: its slot is free. @param {string} mod @param {string} slot @param {string | null} pane */
export function releaseSlot(mod, slot, pane) {
  const now = slots(mod);
  if (pane && now[slot]?.pane === pane) { const next = { ...now }; delete next[slot]; setShared(slotsKey(mod), next); }
}

/** The Vaultr Tab of the focused space, when there is one: `{ space, tab, pane }`. @param {string} mod @param {string | null} [space] */
function modTab(mod, space = focused()?.space) {
  if (!space) return null;
  const live = liveSlot(slots(mod), `tab:${space}`, panes(), mod);
  return live ? { space, tab: live.tab, pane: live.pane } : null;
}

/** True when that tab is still open. @param {any} spot */
function stillOpen(spot) {
  return Boolean(spot && typeof spot.tab === "string" && spaces().some((s) => s.tabs.some((t) => t.id === spot.tab)));
}

/** Shows a tab, in its space. @param {{ space: string, tab: string }} spot */
function show(spot) {
  if (focused()?.space !== spot.space) run("space.select", { id: spot.space });
  run("tab.select", { id: spot.tab });
}

/** Sends a reused copy the note: it shows it and takes the keyboard. @param {string} mod @param {string} slot @param {any} open */
export function sendTo(mod, slot, open) {
  if (!open) return;
  setShared(gotoKey(mod), { slot, ...open, n: (Number(shared(gotoKey(mod))?.n) || 0) + 1 });
}

/** The tab you came from: `{ space, tab, pane }`. @param {{ space: string, tab: string, pane?: string | null } | null} here @param {string} mod */
function rememberBack(mod, here) {
  if (here) setShared(backKey(mod), { space: here.space, tab: here.tab, pane: here.pane ?? null });
}

/**
 * Opens the Vaultr Tab of `space` on `open`, or shows the one there and sends it the note.
 * @param {string} mod @param {string} name @param {string} space @param {any} open
 */
function openTab(mod, name, space, open) {
  const own = modTab(mod, space);
  if (own) { show(own); run(`${mod}.focus`); sendTo(mod, `tab:${space}`, open); return; }
  run("tab.new", { name, mod, space, props: { tab: true, slot: `tab:${space}`, ...(open ? { open } : {}) } });
}

/**
 * Opens the Vaultr Pane of a tab beside `at.pane`, or goes to the one there and sends it the note.
 * @param {string} mod @param {{ tab: string, pane: string | null }} at @param {any} open
 */
function openPane(mod, at, open) {
  const own = paneIn(panes(), mod, at.tab, slots(mod));
  if (own) { run("pane.focus", { pane: own.pane }); run(`${mod}.focus`); sendTo(mod, `pane:${at.tab}`, open); return; }
  splitPane(mod, at, open ? { open } : {});
}

/**
 * A link click with the tab or pane chosen: opens the note where Place (place.js) said. A Vaultr
 * Tab or Pane that is there is shown, given the keyboard and sent the note, else a new one opens
 * on it: the tab in the clicked space, the pane beside the clicked pane. The key then goes back to
 * the clicked tab or pane. The dialog is link.js's own.
 * @param {string} mod @param {string} name the new tab's name
 * @param {{ do: string, slot: string, pane?: string | null, tab?: string, space?: string | null }} place
 * @param {{ space?: string | null, tab?: string | null, pane?: string | null }} from the clicked terminal
 * @param {any} open the note
 */
export function openFor(mod, name, place, from, open) {
  const kind = slotOf(place.slot);
  if (kind === "tab") {
    const space = place.slot.slice("tab:".length);
    if (from?.tab) rememberBack(mod, { space: from.space ?? space, tab: from.tab, pane: from.pane });
    if (place.do === "reuse" && place.tab) { show({ space, tab: place.tab }); run(`${mod}.focus`); sendTo(mod, place.slot, open); }
    else run("tab.new", { name, mod, space, props: { tab: true, slot: place.slot, open } });
    return;
  }
  if (kind !== "pane") return;
  const tab = place.slot.slice("pane:".length);
  if (place.do === "reuse" && place.pane) {
    if (from?.pane) setPaneBack(mod, from.pane);
    run("pane.focus", { pane: place.pane }); run(`${mod}.focus`); sendTo(mod, place.slot, open);
  } else splitPane(mod, { tab, pane: place.pane ?? null }, { open });
}

/**
 * Goes to the space's Vaultr Tab, making it the first time, or from it back to the tab you came from.
 * @param {string} mod @param {string} name the new tab's name
 */
export function toggleTab(mod, name) {
  const here = focused();
  const own = modTab(mod);
  if (own && here?.tab === own.tab) {
    const back = shared(backKey(mod));
    if (stillOpen(back) && back.tab !== own.tab) show(back);
    return;
  }
  rememberBack(mod, here);
  if (own) { show(own); run(`${mod}.focus`); }
  else run("tab.new", { name, mod, ...(here?.space ? { space: here.space } : {}), props: { tab: true, slot: `tab:${here?.space}` } });
}

/** Closes the focused space's Vaultr Tab and goes back to the tab you came from. @param {string} mod */
export function closeTab(mod) {
  const own = modTab(mod);
  if (!own) return;
  const back = shared(backKey(mod));
  if (stillOpen(back) && back.tab !== own.tab) show(back);
  run("tab.close", { id: own.tab, confirmed: true });
}

/**
 * The open dialog's `{ overlay, seen }`, or null. A dialog that never took the last goto meant for
 * it is gone (the app stopped without closing it, so the key outlived it): it counts as closed.
 * @param {string} mod
 */
export function liveDialog(mod) {
  const dialog = shared(dialogKey(mod)), goto = shared(gotoKey(mod));
  const last = Number(goto?.n) || 0;
  return dialog?.overlay != null && !(goto?.slot === "dialog" && last > (Number(dialog.seen) || 0)) ? dialog : null;
}

/**
 * Opens this copy's new place, `to`, on the note it shows, and gives back what closes the old one
 * (null for a copy without a slot: palette, side panel). Throws when the new place cannot open.
 * @param {string} mod @param {string} to
 * @param {{ name: string, dialog: (open: any) => import("herdr").OverlaySpec, open: () => any }} how
 * @returns {(() => void) | null}
 */
function openNew(mod, to, how) {
  const from = slotOf(props()?.slot);
  if (!from || from === to) return null;
  const open = how.open();
  const here = focused();
  if (from === "dialog") {
    const overlay = props()?.overlay;
    if (to === "tab") {
      openTab(mod, how.name, /** @type {string} */ (here?.space), open);
      rememberBack(mod, here);
    } else {
      if (!here?.tab) throw new Error("No tab has the focus.");
      openPane(mod, { tab: here.tab, pane: here.pane }, open);
    }
    // Closing the dialog ends this copy, so it goes last.
    return () => {
      if (shared(dialogKey(mod))?.overlay === overlay) setShared(dialogKey(mod), null);
      closeOverlay(overlay);
    };
  }
  if (to === "dialog") {
    openOverlay(how.dialog(open));
    return from === "tab" ? () => closeTab(mod) : () => closePane(mod);
  }
  if (from === "tab") {
    // The pane goes beside the pane you came from, in the tab you came from.
    const own = modTab(mod);
    const back = shared(backKey(mod));
    if (!own || !stillOpen(back) || back.tab === own.tab) throw new Error("There is no tab to go back to, to open it beside.");
    const pane = typeof back.pane === "string" && panes().some((p) => p.pane === back.pane && p.tab === back.tab) ? back.pane
      : panes().find((p) => p.tab === back.tab && p.mod !== mod)?.pane ?? null;
    try {
      show(back);
      openPane(mod, { tab: back.tab, pane }, open);
    } catch (e) {
      try { show(own); } catch { /* the failed move's toast still says what went wrong */ }
      throw e;
    }
    return () => run("tab.close", { id: own.tab, confirmed: true });
  }
  // From the Vaultr Pane to a tab.
  openTab(mod, how.name, /** @type {string} */ (here?.space), open);
  if (here) rememberBack(mod, { space: here.space, tab: here.tab, pane: paneBack(mod) });
  return () => closePane(mod, false);
}

/**
 * Saves the choice when its row changes, and moves this copy at once when Vaultr opened it (it
 * has a slot): the new place opens first on the same note, the choice is saved, then the old one
 * closes. A copy without a slot (palette, side panel) only saves. Any throw before the choice is
 * saved leaves it as it was, says so, and gives false: the panel puts its row back, so the row and
 * the choice agree. A throw while the old copy closes keeps the saved choice and says so.
 * @param {string} mod @param {string} id @param {string | boolean} value
 * @param {{ name: string, dialog: (open: any) => import("herdr").OverlaySpec, open: () => any, say: (title: string, body: string) => void }} how
 * @returns {boolean} false when the move failed and nothing was saved
 */
export function onOpenAsChange(mod, id, value, how) {
  if (id !== OPEN_AS) return true;
  const to = CHOICES.some((c) => c.value === value) ? String(value) : "dialog";
  /** @param {string} title @param {unknown} why */
  const say = (title, why) => {
    try { how.say(title, String(/** @type {any} */ (why)?.message ?? why)); } catch { /* nothing else can tell the person */ }
  };
  /** @type {(() => void) | null} */
  let closeOld;
  try {
    closeOld = openNew(mod, to, how);
    setOpenAs(mod, to);
  } catch (e) {
    say(FAIL_TITLES[/** @type {"dialog" | "tab" | "pane"} */ (to)], e);
    return false;
  }
  try { closeOld?.(); } catch (e) { say(FAIL_TITLES.close, e); }
  return true;
}

/**
 * What the launcher copy does: the dialog, the tab or the pane, as the person chose. Then it closes.
 * @param {string} mod
 * @param {{ name: string, dialog: (open: any) => import("herdr").OverlaySpec, say: (title: string, body: string) => void }} how
 * @param {import("gpui-kit").Context} cx
 */
export function launch(mod, how, cx) {
  const overlay = props()?.overlay;
  cx.spawn(async () => {
    try {
      // An open dialog closes first, even when the setting changed while it was open. A stale
      // one (liveDialog) is dropped, and the key opens as if none were.
      const open = liveDialog(mod);
      const choice = openAs(mod);
      if (shared(dialogKey(mod)) != null) setShared(dialogKey(mod), null);
      if (open) closeOverlay(open.overlay);
      else if (choice === "tab") toggleTab(mod, how.name);
      else if (choice === "pane") { try { togglePane(mod); } catch (e) { how.say(FAIL_TITLES.pane, String(e?.message ?? e)); } }
      else openOverlay(how.dialog(null));
    } catch {
      // Nothing to show: the launcher closes either way.
    } finally {
      closeOverlay(overlay);
    }
  });
}
