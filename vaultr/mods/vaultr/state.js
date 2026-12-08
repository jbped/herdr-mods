// Vaultr's shared state key names, its dialog and the toast titles of its failed moves, in one place for
// main.js, link.js, openpane.js and kit/open-as.js. Pure: no herdr imports.

export const MOD = "vaultr";
export const TAB_NAME = "Vault";

/**
 * The shared state keys of a mod, `<mod>.<name>`.
 * @param {string} mod
 */
export const stateKeys = (mod) => ({
  vault: `${mod}.vault`,       // every copy reads the same vault
  vaults: `${mod}.vaults`,     // the saved vaults to switch between
  closed: `${mod}.closed`,     // goes up each time a dialog closes
  dialog: `${mod}.dialog`,     // { overlay, seen } of the open dialog, written by the dialog itself
  goto: `${mod}.goto`,         // { slot, vault, note, temporary, obsidian, line, n }: the note a reused copy shows next
  slots: `${mod}.slots`,       // { [slot]: { pane, tab } } of each slotted tab and pane copy
  openAs: `${mod}.open-as`,    // "dialog" | "tab" | "pane"
  back: `${mod}.back`,         // { space, tab, pane }: the tab the key goes back to
  paneBack: `${mod}.pane-back`, // the pane the key goes back to from the Vaultr Pane
});

/** Vaultr's shared state keys. */
export const STATE = stateKeys(MOD);

/** The toast titles of a failed move: a place that could not open, or an old copy that could not close. */
export const FAIL_TITLES = {
  pane: "Vaultr could not open a pane here",
  tab: "Vaultr could not open a tab here",
  dialog: "Vaultr could not open the dialog",
  close: "Vaultr could not close the old copy",
};

/** The dialog's OverlaySpec, on `open` ({ vault, note, ... }) when given. @param {any} [open] */
export const dialogSpec = (open) => ({ mod: MOD, kind: "dialog", width: 1100, height: 0.85, props: { dialog: true, slot: "dialog", ...(open ? { open } : {}) } });
