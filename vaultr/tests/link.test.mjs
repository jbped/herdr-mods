import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, ran, overlays, notices } from "./herdr-shim.mjs";
import { openNote } from "../mods/vaultr/link.js";

// A link click goes where Open As says (spec E1, Place), from the clicked terminal `source`.
const note = { vault: "C:/v", note: "a.md", temporary: false, obsidian: false, line: null };
const source = { space: "s1", tab: "t1", pane: "p1" };
const vaultr = (pane, tab) => ({ pane, tab, focused: false, mod: "vaultr" });

beforeEach(() => {
  state.shared = {}; state.props = null; state.panes = [{ pane: "p1", tab: "t1", focused: true }]; state.spaces = [];
  state.focused = { space: "s1", tab: "t1", pane: "p1" };
  ran.length = 0; overlays.length = 0; notices.length = 0;
});

test("link: dialog chosen (the default) opens the dialog with the note", () => {
  openNote(note, source);
  assert.equal(overlays.length, 1);
  assert.deepEqual(overlays[0].props, { dialog: true, slot: "dialog", open: note });
});

test("link: an open dialog is sent the note", () => {
  state.shared["vaultr.dialog"] = { overlay: "o1", seen: 3 };
  state.shared["vaultr.goto"] = { slot: "dialog", n: 3 };
  openNote(note, source);
  assert.equal(overlays.length, 0);
  assert.deepEqual(state.shared["vaultr.goto"], { slot: "dialog", ...note, n: 4 });
});

test("link: pane chosen splits the clicked pane, then reuses that tab's Vaultr Pane", () => {
  state.shared["vaultr.open-as"] = "pane";
  openNote(note, source);
  assert.deepEqual(ran, [{ name: "pane.split", args: { pane: "p1", direction: "right", mod: "vaultr", props: { pane: true, slot: "pane:t1", open: note } } }]);
  ran.length = 0;
  state.panes.push(vaultr("v2", "t1"));
  state.shared["vaultr.slots"] = { "pane:t1": { pane: "v2", tab: "t1" } };
  openNote({ ...note, note: "b.md" }, source);
  assert.deepEqual(ran.map((r) => r.name), ["pane.focus", "vaultr.focus"]);
  assert.equal(state.shared["vaultr.goto"].note, "b.md");
  assert.equal(state.shared["vaultr.goto"].slot, "pane:t1");
});

test("link: tab chosen opens the Vaultr Tab in the clicked space, not the focused one", () => {
  state.shared["vaultr.open-as"] = "tab";
  state.focused = { space: "s2", tab: "t5", pane: "p5" };
  state.shared["vaultr.slots"] = { "tab:s2": { pane: "v5", tab: "t6" } };
  state.panes.push(vaultr("v5", "t6"));
  openNote(note, source);
  assert.deepEqual(ran, [{ name: "tab.new", args: { name: "Vault", mod: "vaultr", space: "s1", props: { tab: true, slot: "tab:s1", open: note } } }]);
});

test("link: a pane that cannot be split says so", () => {
  state.shared["vaultr.open-as"] = "pane";
  ran.push = () => { throw new Error("no split"); }; // the shim's run records into ran: make it fail
  try { openNote(note, source); } finally { delete ran.push; }
  assert.deepEqual(notices.map((n) => [n.title, n.body]), [["Vaultr could not open a pane here", "no split"]], "titled by the event, the detail in the body");
});
