import { test } from "node:test";
import assert from "node:assert/strict";
import { click } from "./gpui-shim.mjs";
import { Shortcuts } from "../mods/vaultr/kit/shortcuts.js";

const t = new Proxy({}, { get: () => "#808080" });
const cx = { notify() {}, stop_propagation() {}, bind_keys() {} };
const storage = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const CHOICE = { id: "open-as", label: "Open as", choices: [{ value: "dialog", label: "Dialog" }, { value: "tab", label: "Tab" }, { value: "pane", label: "Pane" }], value: "dialog" };
const make = (s, changes = [], extra = []) => new Shortcuts({ mod: "vaultr", keys: [], storage: s, options: [CHOICE, ...extra], onChange: (id, v) => changes.push([id, v]) });
const key = (k) => ({ key: k, keystroke: k, modifiers: {} });

test("kit choice row: space moves Dialog, Tab, Pane, Dialog", () => {
  const s = make(storage());
  s.key(key(","), cx);
  s.key(key("j"), cx); // row 1: the choice row, under "Show key hints"
  const seen = [];
  for (let i = 0; i < 3; i++) { s.key(key("space"), cx); seen.push(s.choice("open-as")); }
  assert.deepEqual(seen, ["tab", "pane", "dialog"]);
  s.key(key("enter"), cx);
  assert.equal(s.choice("open-as"), "tab");
});

test("kit choice row: a click on a word picks it, a click on the row moves to the next", () => {
  const changes = [];
  const s = make(storage(), changes);
  s.show();
  s.panel(t);
  click("kit-setting-1-pane", cx);
  assert.equal(s.choice("open-as"), "pane");
  s.panel(t);
  click("kit-setting-1", cx);
  assert.equal(s.choice("open-as"), "dialog");
  assert.deepEqual(changes, [["open-as", "pane"], ["open-as", "dialog"]]);
});

test("kit choice row: a click on the chosen word changes nothing", () => {
  const changes = [];
  const s = make(storage(), changes);
  s.show();
  s.panel(t);
  click("kit-setting-1-dialog", cx);
  assert.deepEqual(changes, []);
});

test("kit choice row: the value saves as a string and reads back", () => {
  const st = storage();
  const s = make(st);
  s.setOption("open-as", "pane");
  assert.equal(JSON.parse(st.m.get("settings"))["open-as"], "pane");
  assert.equal(make(st).choice("open-as"), "pane");
});

test("kit choice row: a saved value not in the choices gives the default", () => {
  for (const bad of ["side", true, 2, null]) {
    const st = storage();
    st.setItem("settings", JSON.stringify({ "open-as": bad }));
    assert.equal(make(st).choice("open-as"), "dialog");
  }
});

test("kit choice row: the row's own value is its start", () => {
  const s = new Shortcuts({ mod: "vaultr", keys: [], storage: storage(), options: [{ ...CHOICE, value: "tab" }] });
  assert.equal(s.choice("open-as"), "tab");
});

test("kit choice row: onChange gets the string", () => {
  const changes = [];
  const s = make(storage(), changes);
  s.flip(1);
  assert.deepEqual(changes, [["open-as", "tab"]]);
  assert.equal(typeof changes[0][1], "string");
});

test("kit: on/off rows behave as before", () => {
  const changes = [];
  const st = storage();
  const s = make(st, changes, [{ id: "full", label: "Full", on: false }]);
  assert.equal(s.option("hints"), true);
  assert.equal(s.option("full"), false);
  s.flip(0);
  s.flip(2);
  assert.equal(s.option("hints"), false);
  assert.equal(s.option("full"), true);
  assert.deepEqual(changes, [["hints", false], ["full", true]]);
  const back = make(st, [], [{ id: "full", label: "Full", on: false }]);
  assert.equal(back.option("hints"), false);
  assert.equal(back.option("full"), true);
  assert.equal(back.choice("open-as"), "dialog");
});

test("kit: option() of a choice row and choice() of an on/off row", () => {
  const s = make(storage());
  assert.equal(typeof s.option("open-as"), "boolean");
  assert.equal(s.choice("hints"), null);
});

test("kit: esc closes the panel", () => {
  const s = make(storage());
  s.key(key(","), cx);
  assert.equal(s.open, true);
  s.key(key("escape"), cx);
  assert.equal(s.open, false);
});
