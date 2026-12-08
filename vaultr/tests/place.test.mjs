import { test } from "node:test";
import assert from "node:assert/strict";
import { placeFor, liveSlot, slotOf } from "../mods/vaultr/place.js";

const term = (pane, tab) => ({ pane, tab, mod: undefined, focused: false });
const vaultr = (pane, tab) => ({ pane, tab, mod: "vaultr", focused: false });
const source = { space: "s1", tab: "t1", pane: "p1" };
const focused = { space: "s2", tab: "t2", pane: "p2" };

test("place: dialog reuses the open dialog, else opens one", () => {
  assert.deepEqual(placeFor("dialog", { mod: "vaultr", dialog: { overlay: "o1" }, slots: {}, panes: [], source, focused }), { do: "reuse", slot: "dialog" });
  assert.deepEqual(placeFor("dialog", { mod: "vaultr", dialog: null, slots: {}, panes: [], source, focused }), { do: "new", kind: "dialog", slot: "dialog" });
});

test("place: tab reuses the Vaultr Tab of the source's space, else opens one there", () => {
  const slots = { "tab:s1": { pane: "v1", tab: "t9" } };
  const panes = [term("p1", "t1"), vaultr("v1", "t9")];
  assert.deepEqual(placeFor("tab", { mod: "vaultr", dialog: null, slots, panes, source, focused }), { do: "reuse", slot: "tab:s1", pane: "v1", tab: "t9" });
  assert.deepEqual(placeFor("tab", { mod: "vaultr", dialog: null, slots: {}, panes, source, focused }), { do: "new", kind: "tab", slot: "tab:s1", space: "s1" });
});

test("place: a Vaultr Tab in another space is not reused", () => {
  const slots = { "tab:s2": { pane: "v1", tab: "t9" } };
  assert.deepEqual(placeFor("tab", { mod: "vaultr", dialog: null, slots, panes: [vaultr("v1", "t9")], source, focused }), { do: "new", kind: "tab", slot: "tab:s1", space: "s1" });
});

test("place: pane reuses the Vaultr Pane of the source's tab, else splits the source pane", () => {
  const slots = { "pane:t1": { pane: "v2", tab: "t1" } };
  const panes = [term("p1", "t1"), vaultr("v2", "t1")];
  assert.deepEqual(placeFor("pane", { mod: "vaultr", dialog: null, slots, panes, source, focused }), { do: "reuse", slot: "pane:t1", pane: "v2", tab: "t1" });
  assert.deepEqual(placeFor("pane", { mod: "vaultr", dialog: null, slots: {}, panes, source, focused }), { do: "new", kind: "pane", slot: "pane:t1", pane: "p1" });
});

test("place: a stale slot is ignored", () => {
  // The pane is gone, moved to another tab, or is no longer Vaultr's.
  for (const panes of [[term("p1", "t1")], [vaultr("v2", "t5")], [term("v2", "t1")]]) {
    assert.equal(placeFor("pane", { mod: "vaultr", dialog: null, slots: { "pane:t1": { pane: "v2", tab: "t1" } }, panes, source, focused }).do, "new");
  }
  assert.equal(liveSlot({ "pane:t1": { pane: "v2", tab: "t1" } }, "pane:t1", [], "vaultr"), null);
  assert.equal(liveSlot(null, "pane:t1", [], "vaultr"), null);
  assert.equal(liveSlot({ "pane:t1": "junk" }, "pane:t1", [vaultr("v2", "t1")], "vaultr"), null);
  // The mod is passed through: another mod's pane under the slot is not this mod's.
  assert.deepEqual(liveSlot({ "pane:t1": { pane: "v2", tab: "t1" } }, "pane:t1", [vaultr("v2", "t1")], "vaultr"), { pane: "v2", tab: "t1" });
  assert.equal(liveSlot({ "pane:t1": { pane: "v2", tab: "t1" } }, "pane:t1", [vaultr("v2", "t1")], "brunr"), null);
});

test("place: missing source parts fall back to focused", () => {
  assert.deepEqual(placeFor("tab", { mod: "vaultr", dialog: null, slots: {}, panes: [], source: null, focused }), { do: "new", kind: "tab", slot: "tab:s2", space: "s2" });
  assert.deepEqual(placeFor("pane", { mod: "vaultr", dialog: null, slots: {}, panes: [], source: { space: "s1", tab: null, pane: null }, focused }), { do: "new", kind: "pane", slot: "pane:t2", pane: "p2" });
  // A terminal in a window: no pane anywhere. The split then acts on the focused pane under the window.
  assert.deepEqual(placeFor("pane", { mod: "vaultr", dialog: null, slots: {}, panes: [], source: null, focused: { space: "s2", tab: "t2", pane: null } }), { do: "new", kind: "pane", slot: "pane:t2", pane: null });
});

test("place: any other choice is the dialog", () => {
  assert.deepEqual(placeFor("side", { mod: "vaultr", dialog: null, slots: {}, panes: [], source, focused }), { do: "new", kind: "dialog", slot: "dialog" });
});

test("place: slotOf names a slot's place", () => {
  assert.equal(slotOf("dialog"), "dialog");
  assert.equal(slotOf("tab:s1"), "tab");
  assert.equal(slotOf("pane:t1"), "pane");
  assert.equal(slotOf(undefined), null);
  assert.equal(slotOf("side"), null);
});
