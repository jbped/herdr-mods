import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, ran, overlays, closed } from "./herdr-shim.mjs";
import { openAs, setOpenAs, openAsOption, OPEN_AS, onOpenAsChange, claimSlot, isLauncher, openFor, launch, liveDialog, sharedStorage } from "../mods/vaultr/kit/open-as.js";
import { Shortcuts } from "../mods/vaultr/kit/shortcuts.js";
import { paneIn, keyAction } from "../mods/vaultr/openpane.js";

const vaultr = (pane, tab, focused = false) => ({ pane, tab, focused, mod: "vaultr" });
const term = (pane, tab, focused = false) => ({ pane, tab, focused });
const how = (open = null) => ({ name: "Vault", dialog: (o) => ({ mod: "vaultr", kind: "dialog", props: { dialog: true, slot: "dialog", ...(o ? { open: o } : {}) } }), open: () => open, say: () => {} });

beforeEach(() => {
  state.shared = {}; state.props = null; state.panes = []; state.focused = null; state.spaces = [];
  ran.length = 0; overlays.length = 0; closed.length = 0;
});

test("open as: missing or unknown is the dialog", () => {
  assert.equal(openAs("vaultr"), "dialog");
  for (const v of ["side", true, 3, null]) { state.shared["vaultr.open-as"] = v; assert.equal(openAs("vaultr"), "dialog"); }
});

test("open as: setOpenAs then openAs reads it back", () => {
  for (const c of ["tab", "pane", "dialog"]) { setOpenAs("vaultr", c); assert.equal(openAs("vaultr"), c); }
  setOpenAs("vaultr", "nonsense");
  assert.equal(openAs("vaultr"), "dialog");
});

test("open as: the option row carries the current value and the three choices", () => {
  setOpenAs("vaultr", "pane");
  const o = openAsOption("vaultr");
  assert.equal(o.id, OPEN_AS);
  assert.equal(o.label, "Open as");
  assert.equal(o.value, "pane");
  assert.deepEqual(o.choices.map((c) => c.value), ["dialog", "tab", "pane"]);
  assert.deepEqual(o.choices.map((c) => c.label), ["Dialog", "Tab", "Pane"]);
});

test("openpane: paneIn skips an unslotted Vaultr pane in the same tab", () => {
  const all = [term("p1", "a"), vaultr("p2", "a"), vaultr("p3", "a")];
  assert.equal(paneIn(all, "vaultr", "a", {}), null);
  assert.equal(paneIn(all, "vaultr", "a", { "pane:a": { pane: "p3", tab: "a" } })?.pane, "p3");
  assert.equal(paneIn(all, "vaultr", "b", { "pane:a": { pane: "p3", tab: "a" } }), null);
});

test("openpane: the key splits, goes to the slotted pane, or goes back", () => {
  const slots = { "pane:a": { pane: "p2", tab: "a" } };
  assert.deepEqual(keyAction([term("p1", "a", true), vaultr("p9", "a")], "vaultr", { tab: "a", pane: "p1" }, null, slots), { do: "split" });
  assert.deepEqual(keyAction([term("p1", "a", true), vaultr("p2", "a")], "vaultr", { tab: "a", pane: "p1" }, null, slots), { do: "focus", pane: "p2" });
  assert.deepEqual(keyAction([term("p1", "a"), vaultr("p2", "a", true)], "vaultr", { tab: "a", pane: "p2" }, "p1", slots), { do: "back", to: "p1" });
});

test("open as: a change in an unslotted copy is saved and moves nothing", () => {
  state.props = { tab: true };
  onOpenAsChange("vaultr", OPEN_AS, "pane", how());
  assert.equal(openAs("vaultr"), "pane");
  assert.deepEqual(ran, []);
  assert.deepEqual(overlays, []);
});

test("open as: dialog to tab opens the tab in this space with the note, then closes the dialog", () => {
  state.props = { overlay: "o1", dialog: true, slot: "dialog" };
  state.shared["vaultr.dialog"] = { overlay: "o1", seen: 0 };
  state.focused = { space: "s1", tab: "t1", pane: "p1" };
  const open = { vault: "C:/v", note: "a.md" };
  onOpenAsChange("vaultr", OPEN_AS, "tab", how(open));
  assert.deepEqual(ran, [{ name: "tab.new", args: { name: "Vault", mod: "vaultr", space: "s1", props: { tab: true, slot: "tab:s1", open } } }]);
  assert.deepEqual(closed, ["o1"]);
  assert.equal(state.shared["vaultr.dialog"], null);
  assert.deepEqual(state.shared["vaultr.back"], { space: "s1", tab: "t1", pane: "p1" });
});

test("open as: dialog to pane splits the pane under the dialog, then closes the dialog", () => {
  state.props = { overlay: "o1", dialog: true, slot: "dialog" };
  state.focused = { space: "s1", tab: "t1", pane: "p1" };
  state.panes = [term("p1", "t1", true)];
  onOpenAsChange("vaultr", OPEN_AS, "pane", how(null));
  assert.deepEqual(ran, [{ name: "pane.split", args: { pane: "p1", direction: "right", mod: "vaultr", props: { pane: true, slot: "pane:t1" } } }]);
  assert.deepEqual(closed, ["o1"]);
});

test("open as: dialog to a tab that exists shows it and sends it the note", () => {
  state.props = { overlay: "o1", dialog: true, slot: "dialog" };
  state.focused = { space: "s1", tab: "t1", pane: "p1" };
  state.panes = [term("p1", "t1", true), vaultr("v1", "t9")];
  state.shared["vaultr.slots"] = { "tab:s1": { pane: "v1", tab: "t9" } };
  state.spaces = [{ id: "s1", tabs: [{ id: "t1" }, { id: "t9" }] }];
  state.shared["vaultr.goto"] = { n: 4 };
  const open = { vault: "C:/v", note: "a.md" };
  onOpenAsChange("vaultr", OPEN_AS, "tab", how(open));
  assert.deepEqual(ran.map((r) => r.name), ["tab.select", "vaultr.focus"]);
  assert.deepEqual(state.shared["vaultr.goto"], { slot: "tab:s1", ...open, n: 5 });
  assert.deepEqual(closed, ["o1"]);
});

test("open as: tab to dialog opens the dialog, then goes back and closes the tab", () => {
  state.props = { tab: true, slot: "tab:s1" };
  state.focused = { space: "s1", tab: "t9", pane: "v1" };
  state.panes = [term("p1", "t1"), vaultr("v1", "t9", true)];
  state.spaces = [{ id: "s1", tabs: [{ id: "t1" }, { id: "t9" }] }];
  state.shared["vaultr.slots"] = { "tab:s1": { pane: "v1", tab: "t9" } };
  state.shared["vaultr.back"] = { space: "s1", tab: "t1", pane: "p1" };
  const open = { vault: "C:/v", note: "a.md" };
  onOpenAsChange("vaultr", OPEN_AS, "dialog", how(open));
  assert.equal(overlays.length, 1);
  assert.deepEqual(overlays[0].props, { dialog: true, slot: "dialog", open });
  assert.deepEqual(ran, [{ name: "tab.select", args: { id: "t1" } }, { name: "tab.close", args: { id: "t9", confirmed: true } }]);
});

test("open as: tab to pane goes back, splits the pane you came from, and closes the tab", () => {
  state.props = { tab: true, slot: "tab:s1" };
  state.focused = { space: "s1", tab: "t9", pane: "v1" };
  state.panes = [term("p1", "t1"), vaultr("v1", "t9", true)];
  state.spaces = [{ id: "s1", tabs: [{ id: "t1" }, { id: "t9" }] }];
  state.shared["vaultr.slots"] = { "tab:s1": { pane: "v1", tab: "t9" } };
  state.shared["vaultr.back"] = { space: "s1", tab: "t1", pane: "p1" };
  onOpenAsChange("vaultr", OPEN_AS, "pane", how(null));
  assert.deepEqual(ran, [
    { name: "tab.select", args: { id: "t1" } },
    { name: "pane.split", args: { pane: "p1", direction: "right", mod: "vaultr", props: { pane: true, slot: "pane:t1" } } },
    { name: "tab.close", args: { id: "t9", confirmed: true } },
  ]);
});

test("open as: tab to pane with no tab to go back to stays and says so", () => {
  state.props = { tab: true, slot: "tab:s1" };
  state.focused = { space: "s1", tab: "t9", pane: "v1" };
  state.panes = [vaultr("v1", "t9", true)];
  state.spaces = [{ id: "s1", tabs: [{ id: "t9" }] }];
  state.shared["vaultr.slots"] = { "tab:s1": { pane: "v1", tab: "t9" } };
  state.shared["vaultr.open-as"] = "tab";
  const said = [];
  assert.equal(onOpenAsChange("vaultr", OPEN_AS, "pane", { ...how(), say: (t, b) => said.push([t, b]) }), false);
  assert.deepEqual(ran, []);
  assert.deepEqual(said, [["Vaultr could not open a pane here", "There is no tab to go back to, to open it beside."]]);
  assert.equal(openAs("vaultr"), "tab", "a failed move saves nothing (E5)");
});

// The shim's run records into ran: make the next pane.split throw, as Herdr does when it fails.
const failSplit = () => { ran.push = function (r) { if (r.name === "pane.split") throw new Error("no split"); return Array.prototype.push.call(this, r); }; };

test("open as: a failed move from the dialog to a pane saves nothing and keeps the dialog", () => {
  state.props = { overlay: "o1", dialog: true, slot: "dialog" };
  state.shared["vaultr.dialog"] = { overlay: "o1", seen: 0 };
  state.focused = { space: "s1", tab: "t1", pane: "p1" };
  state.panes = [term("p1", "t1", true)];
  const said = [];
  failSplit();
  try { assert.equal(onOpenAsChange("vaultr", OPEN_AS, "pane", { ...how(), say: (t, b) => said.push([t, b]) }), false); } finally { delete ran.push; }
  assert.equal(state.shared["vaultr.open-as"], undefined, "the choice stays as it was");
  assert.deepEqual(closed, [], "the dialog stays");
  assert.deepEqual(state.shared["vaultr.dialog"], { overlay: "o1", seen: 0 });
  assert.deepEqual(said, [["Vaultr could not open a pane here", "no split"]]);
});

test("open as: a failed move from the tab to a pane goes back to the tab and saves nothing", () => {
  state.props = { tab: true, slot: "tab:s1" };
  state.shared["vaultr.open-as"] = "tab";
  state.focused = { space: "s1", tab: "t9", pane: "v1" };
  state.panes = [term("p1", "t1"), vaultr("v1", "t9", true)];
  state.spaces = [{ id: "s1", tabs: [{ id: "t1" }, { id: "t9" }] }];
  state.shared["vaultr.slots"] = { "tab:s1": { pane: "v1", tab: "t9" } };
  state.shared["vaultr.back"] = { space: "s1", tab: "t1", pane: "p1" };
  failSplit();
  try { assert.equal(onOpenAsChange("vaultr", OPEN_AS, "pane", how()), false); } finally { delete ran.push; }
  assert.equal(openAs("vaultr"), "tab");
  assert.deepEqual(ran, [{ name: "tab.select", args: { id: "t1" } }, { name: "tab.select", args: { id: "t9" } }], "back on the Vaultr Tab, not closed");
});

// The shim's openOverlay records into overlays: make the next one throw.
const failOverlay = () => { overlays.push = () => { throw new Error("no overlay"); }; };
// The settings row as main.js wires it: a move that returns false puts the row back.
const row = (said) => {
  let s, reverting = false;
  s = new Shortcuts({
    mod: "vaultr", keys: [], storage: sharedStorage("vaultr"), options: [openAsOption("vaultr")],
    onChange: (id, value) => {
      if (reverting || onOpenAsChange("vaultr", id, value, { ...how(), say: (t, b) => said.push([t, b]) }) !== false) return;
      reverting = true;
      try { s.setOption(OPEN_AS, openAs("vaultr")); } finally { reverting = false; }
    },
  });
  return s;
};
const savedRow = () => JSON.parse(state.shared["vaultr.saved.settings"])[OPEN_AS];

test("open as: a move from the tab to a dialog that cannot open saves nothing, and the row matches", () => {
  state.props = { tab: true, slot: "tab:s1" };
  state.shared["vaultr.open-as"] = "tab";
  state.focused = { space: "s1", tab: "t9", pane: "v1" };
  state.panes = [term("p1", "t1"), vaultr("v1", "t9", true)];
  state.spaces = [{ id: "s1", tabs: [{ id: "t1" }, { id: "t9" }] }];
  state.shared["vaultr.slots"] = { "tab:s1": { pane: "v1", tab: "t9" } };
  state.shared["vaultr.back"] = { space: "s1", tab: "t1", pane: "p1" };
  const said = [];
  const s = row(said);
  failOverlay();
  try { s.setOption(OPEN_AS, "dialog"); } finally { delete overlays.push; }
  assert.equal(openAs("vaultr"), "tab");
  assert.equal(savedRow(), "tab", "the row's saved copy equals vaultr.open-as");
  assert.equal(s.choice(OPEN_AS), "tab");
  assert.deepEqual(ran, [], "the tab stays");
  assert.deepEqual(said, [["Vaultr could not open the dialog", "no overlay"]]);
});

test("open as: a move from the pane to a dialog that cannot open saves nothing, and the row matches", () => {
  state.props = { pane: true, slot: "pane:t1" };
  state.shared["vaultr.open-as"] = "pane";
  state.focused = { space: "s1", tab: "t1", pane: "v1" };
  state.panes = [term("p1", "t1"), vaultr("v1", "t1", true)];
  state.shared["vaultr.slots"] = { "pane:t1": { pane: "v1", tab: "t1" } };
  const said = [];
  const s = row(said);
  failOverlay();
  try { s.setOption(OPEN_AS, "dialog"); } finally { delete overlays.push; }
  assert.equal(openAs("vaultr"), "pane");
  assert.equal(savedRow(), "pane", "the row's saved copy equals vaultr.open-as");
  assert.deepEqual(ran, [], "the pane stays");
  assert.deepEqual(said, [["Vaultr could not open the dialog", "no overlay"]]);
});

// RF22, RF23: whatever throws during a move, vaultr.open-as and the row's saved copy agree, and a
// toast names what failed. Each case starts in one place, makes one Herdr call throw, and moves.
const inDialog = () => {
  state.props = { overlay: "o1", dialog: true, slot: "dialog" };
  state.shared["vaultr.dialog"] = { overlay: "o1", seen: 0 };
  state.shared["vaultr.open-as"] = "dialog";
  state.focused = { space: "s1", tab: "t1", pane: "p1" };
  state.panes = [term("p1", "t1", true)];
  state.spaces = [{ id: "s1", tabs: [{ id: "t1" }] }];
};
const inTab = () => {
  state.props = { tab: true, slot: "tab:s1" };
  state.shared["vaultr.open-as"] = "tab";
  state.focused = { space: "s1", tab: "t9", pane: "v1" };
  state.panes = [term("p1", "t1"), vaultr("v1", "t9", true)];
  state.spaces = [{ id: "s1", tabs: [{ id: "t1" }, { id: "t9" }] }];
  state.shared["vaultr.slots"] = { "tab:s1": { pane: "v1", tab: "t9" } };
  state.shared["vaultr.back"] = { space: "s1", tab: "t1", pane: "p1" };
};
const inPane = () => {
  state.props = { pane: true, slot: "pane:t1" };
  state.shared["vaultr.open-as"] = "pane";
  state.focused = { space: "s1", tab: "t1", pane: "v2" };
  state.panes = [term("p1", "t1"), vaultr("v2", "t1", true)];
  state.shared["vaultr.slots"] = { "pane:t1": { pane: "v2", tab: "t1" } };
  state.shared["vaultr.pane-back"] = "p1";
};
// Makes run throw for the named commands, closeOverlay throw, or openOverlay throw.
const breakRun = (...names) => () => { ran.push = function (r) { if (names.includes(r.name)) throw new Error(`no ${r.name}`); return Array.prototype.push.call(this, r); }; };
const breakCloseOverlay = () => { closed.push = () => { throw new Error("no closeOverlay"); }; };
const breakOpenOverlay = () => { overlays.push = () => { throw new Error("no openOverlay"); }; };
const mend = () => { delete ran.push; delete closed.push; delete overlays.push; };
const OPEN = { tab: "Vaultr could not open a tab here", pane: "Vaultr could not open a pane here", dialog: "Vaultr could not open the dialog" };
const CLOSE = "Vaultr could not close the old copy";

for (const [where, start, to, what, broken, failsAt] of [
  ["dialog", inDialog, "tab", "tab.new", breakRun("tab.new"), "open"],
  ["dialog", inDialog, "tab", "closeOverlay", breakCloseOverlay, "close"],
  ["dialog", inDialog, "pane", "pane.split", breakRun("pane.split"), "open"],
  ["dialog", inDialog, "pane", "closeOverlay", breakCloseOverlay, "close"],
  ["tab", inTab, "dialog", "openOverlay", breakOpenOverlay, "open"],
  ["tab", inTab, "dialog", "closeTab's tab.select", breakRun("tab.select"), "close"],
  ["tab", inTab, "dialog", "closeTab's tab.close", breakRun("tab.close"), "close"],
  ["tab", inTab, "pane", "show(back)'s tab.select (RF22)", breakRun("tab.select"), "open"],
  ["tab", inTab, "pane", "pane.split, then show(own)'s tab.select", breakRun("pane.split", "tab.select"), "open"],
  ["tab", inTab, "pane", "tab.close", breakRun("tab.close"), "close"],
  ["pane", inPane, "dialog", "openOverlay", breakOpenOverlay, "open"],
  ["pane", inPane, "dialog", "closePane's pane.close", breakRun("pane.close"), "close"],
  ["pane", inPane, "dialog", "closePane's pane.focus", breakRun("pane.focus"), "close"],
  ["pane", inPane, "tab", "tab.new", breakRun("tab.new"), "open"],
  ["pane", inPane, "tab", "closePane's pane.close", breakRun("pane.close"), "close"],
]) {
  test(`open as: ${where} to ${to} with ${what} throwing: the row and the choice agree, and a toast says what failed`, () => {
    start();
    const said = [];
    const s = row(said);
    broken();
    assert.doesNotThrow(() => { try { s.setOption(OPEN_AS, to); } finally { mend(); } });
    const kept = failsAt === "open" ? where : to;
    assert.equal(openAs("vaultr"), kept);
    assert.equal(savedRow(), kept, "the row's saved copy equals vaultr.open-as");
    assert.equal(s.choice(OPEN_AS), kept);
    assert.equal(said.length, 1);
    assert.equal(said[0][0], failsAt === "open" ? OPEN[to] : CLOSE);
    assert.match(said[0][1], /^no /);
  });
}

test("open as: a say that throws still gives false, so the row goes back", () => {
  inDialog();
  breakRun("pane.split")();
  try { assert.equal(onOpenAsChange("vaultr", OPEN_AS, "pane", { ...how(), say: () => { throw new Error("no toast"); } }), false); } finally { mend(); }
  assert.equal(openAs("vaultr"), "dialog");
});

test("open as: a move that works saves the choice", () => {
  state.props = { overlay: "o1", dialog: true, slot: "dialog" };
  state.focused = { space: "s1", tab: "t1", pane: "p1" };
  state.panes = [term("p1", "t1", true)];
  assert.equal(onOpenAsChange("vaultr", OPEN_AS, "pane", how()), true);
  assert.equal(openAs("vaultr"), "pane");
});

// launch runs its work in cx.spawn: this cx runs it at once.
const cx = { spawn: (f) => f() };

test("launcher: a stale dialog (it never took its last goto) does not eat the key: a new dialog opens", async () => {
  state.props = { overlay: "L" };
  state.shared["vaultr.dialog"] = { overlay: "old", seen: 3 };
  state.shared["vaultr.goto"] = { slot: "dialog", n: 4 };
  assert.equal(liveDialog("vaultr"), null);
  await launch("vaultr", how(), cx);
  assert.equal(overlays.length, 1, "a new dialog");
  assert.equal(state.shared["vaultr.dialog"], null, "the stale record is dropped");
  assert.deepEqual(closed, ["L"], "only the launcher closes");
});

test("launcher: a live dialog closes", async () => {
  state.props = { overlay: "L" };
  state.shared["vaultr.dialog"] = { overlay: "d1", seen: 4 };
  state.shared["vaultr.goto"] = { slot: "dialog", n: 4 };
  await launch("vaultr", how(), cx);
  assert.equal(overlays.length, 0);
  assert.deepEqual(closed, ["d1", "L"]);
  assert.equal(state.shared["vaultr.dialog"], null);
});

test("open as: pane to dialog opens the dialog, then closes the pane and gives the keyboard back", () => {
  state.props = { pane: true, slot: "pane:t1" };
  state.focused = { space: "s1", tab: "t1", pane: "v2" };
  state.panes = [term("p1", "t1"), vaultr("v2", "t1", true)];
  state.shared["vaultr.slots"] = { "pane:t1": { pane: "v2", tab: "t1" } };
  state.shared["vaultr.pane-back"] = "p1";
  onOpenAsChange("vaultr", OPEN_AS, "dialog", how(null));
  assert.equal(overlays.length, 1);
  assert.deepEqual(ran, [{ name: "pane.close", args: { pane: "v2" } }, { name: "pane.focus", args: { pane: "p1" } }]);
});

test("open as: pane to tab opens the tab, then closes the pane without moving back", () => {
  state.props = { pane: true, slot: "pane:t1" };
  state.focused = { space: "s1", tab: "t1", pane: "v2" };
  state.panes = [term("p1", "t1"), vaultr("v2", "t1", true)];
  state.shared["vaultr.slots"] = { "pane:t1": { pane: "v2", tab: "t1" } };
  state.shared["vaultr.pane-back"] = "p1";
  onOpenAsChange("vaultr", OPEN_AS, "tab", how(null));
  assert.deepEqual(ran, [
    { name: "tab.new", args: { name: "Vault", mod: "vaultr", space: "s1", props: { tab: true, slot: "tab:s1" } } },
    { name: "pane.close", args: { pane: "v2" } },
  ]);
  assert.deepEqual(state.shared["vaultr.back"], { space: "s1", tab: "t1", pane: "p1" });
});

test("open as: a copy claims its slot from the focused pane and drops stale ones", () => {
  state.focused = { space: "s1", tab: "t1", pane: "v2" };
  state.panes = [term("p1", "t1"), vaultr("v2", "t1", true)];
  state.shared["vaultr.slots"] = { "tab:s9": { pane: "gone", tab: "t8" } };
  assert.equal(claimSlot("vaultr", "pane:t1"), true);
  assert.deepEqual(state.shared["vaultr.slots"], { "pane:t1": { pane: "v2", tab: "t1" } });
});

test("open as: a slot is not claimed when the focused pane is not Vaultr's in that place", () => {
  state.focused = { space: "s1", tab: "t1", pane: "p1" };
  state.panes = [term("p1", "t1", true), vaultr("v2", "t1")];
  assert.equal(claimSlot("vaultr", "pane:t1"), false);
  state.focused = { space: "s1", tab: "t2", pane: "v2" };
  state.panes = [vaultr("v2", "t2", true)];
  assert.equal(claimSlot("vaultr", "pane:t1"), false);
});

test("open as: a pane another slot holds is not claimed (the old copy of a move is still focused)", () => {
  state.focused = { space: "s1", tab: "t1", pane: "v2" };
  state.panes = [term("p1", "t1"), vaultr("v2", "t1", true)];
  state.shared["vaultr.slots"] = { "pane:t1": { pane: "v2", tab: "t1" } };
  assert.equal(claimSlot("vaultr", "tab:s1"), false);
  assert.deepEqual(state.shared["vaultr.slots"], { "pane:t1": { pane: "v2", tab: "t1" } });
});

test("open as: a tab slot takes only a pane alone in its tab", () => {
  state.focused = { space: "s1", tab: "t1", pane: "v2" };
  state.panes = [term("p1", "t1"), vaultr("v2", "t1", true)];
  assert.equal(claimSlot("vaultr", "tab:s1"), false);
  state.panes = [term("p1", "t1"), vaultr("v2", "t9", true)];
  state.focused = { space: "s1", tab: "t9", pane: "v2" };
  assert.equal(claimSlot("vaultr", "tab:s1"), true);
  assert.deepEqual(state.shared["vaultr.slots"], { "tab:s1": { pane: "v2", tab: "t9" } });
});

test("open as: the launcher is an overlay copy without the dialog prop", () => {
  state.props = { overlay: "o1" };
  assert.equal(isLauncher(), true);
  state.props = { overlay: "o1", dialog: true };
  assert.equal(isLauncher(), false);
  state.props = { pane: true };
  assert.equal(isLauncher(), false);
});

// A link click: Place (place.js) says where, openFor opens or reuses the tab or pane there.
const note = { vault: "C:/v", note: "a.md", temporary: false, obsidian: false, line: null };
const from = { space: "s1", tab: "t1", pane: "p1" };

test("link: a new tab opens in the clicked space with the note, and remembers the clicked tab", () => {
  openFor("vaultr", "Vault", { do: "new", kind: "tab", slot: "tab:s1", space: "s1" }, from, note);
  assert.deepEqual(ran, [{ name: "tab.new", args: { name: "Vault", mod: "vaultr", space: "s1", props: { tab: true, slot: "tab:s1", open: note } } }]);
  assert.deepEqual(state.shared["vaultr.back"], from);
});

test("link: the space's Vaultr Tab is shown, given the keyboard and sent the note", () => {
  state.focused = { space: "s1", tab: "t1", pane: "p1" };
  state.shared["vaultr.goto"] = { n: 4 };
  openFor("vaultr", "Vault", { do: "reuse", slot: "tab:s1", pane: "v1", tab: "t9" }, from, note);
  assert.deepEqual(ran, [{ name: "tab.select", args: { id: "t9" } }, { name: "vaultr.focus", args: undefined }]);
  assert.deepEqual(state.shared["vaultr.goto"], { slot: "tab:s1", ...note, n: 5 });
  assert.deepEqual(state.shared["vaultr.back"], from);
});

test("link: a Vaultr Tab in a space that is not focused selects that space first", () => {
  state.focused = { space: "s2", tab: "t5", pane: "p5" };
  openFor("vaultr", "Vault", { do: "reuse", slot: "tab:s1", pane: "v1", tab: "t9" }, from, note);
  assert.deepEqual(ran.slice(0, 2), [{ name: "space.select", args: { id: "s1" } }, { name: "tab.select", args: { id: "t9" } }]);
});

test("link: a new pane splits the clicked pane with the note", () => {
  openFor("vaultr", "Vault", { do: "new", kind: "pane", slot: "pane:t1", pane: "p1" }, from, note);
  assert.deepEqual(ran, [{ name: "pane.split", args: { pane: "p1", direction: "right", mod: "vaultr", props: { pane: true, slot: "pane:t1", open: note } } }]);
  assert.equal(state.shared["vaultr.pane-back"], "p1");
});

test("link: the tab's Vaultr Pane is focused, sent the note, and goes back to the clicked pane", () => {
  state.shared["vaultr.goto"] = { n: 1 };
  openFor("vaultr", "Vault", { do: "reuse", slot: "pane:t1", pane: "v2", tab: "t1" }, from, note);
  assert.deepEqual(ran, [{ name: "pane.focus", args: { pane: "v2" } }, { name: "vaultr.focus", args: undefined }]);
  assert.deepEqual(state.shared["vaultr.goto"], { slot: "pane:t1", ...note, n: 2 });
  assert.equal(state.shared["vaultr.pane-back"], "p1");
});

test("link: a click with no pane splits the focused one", () => {
  openFor("vaultr", "Vault", { do: "new", kind: "pane", slot: "pane:t1", pane: null }, { space: "s1", tab: "t1", pane: null }, note);
  assert.deepEqual(ran, [{ name: "pane.split", args: { direction: "right", mod: "vaultr", props: { pane: true, slot: "pane:t1", open: note } } }]);
});
