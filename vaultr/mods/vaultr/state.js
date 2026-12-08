// Vaultr's shared state key names and its dialog, in one place for main.js, link.js, openpane.js
// and kit/open-as.js. Pure: no herdr imports.

export const MOD = "vaultr";
export const TAB_NAME = "Vault";

/**
 * The shared state keys of a mod, `<mod>.<name>`.
 * @param {string} mod
 */
export const keys = (mod) => ({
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

export const KEYS = keys(MOD);

/** The dialog's OverlaySpec, on `open` ({ vault, note, ... }) when given. @param {any} [open] */
export const dialogSpec = (open) => ({ mod: MOD, kind: "dialog", width: 1100, height: 0.85, props: { dialog: true, slot: "dialog", ...(open ? { open } : {}) } });
