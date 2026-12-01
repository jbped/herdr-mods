import { test } from "node:test";
import assert from "node:assert/strict";
import { recordKids, kidTree, kidStatus, footerRows, footerIndex, mainIndex } from "../mods/wranglr/subagents.js";

const claude = { key: "claude", name: "Claude Code" };
const parent = (records) => ({ address: "t1", state: "live", program: claude, records });

test("recordKids makes a row per in-process subagent of a live terminal", () => {
  const kids = recordKids([
    parent({ a1: { app: "claude-code", state: "working", title: "Find the bug" }, a2: { app: "claude-code" } }),
    { address: "t2", state: "exited", records: { x: {} } },
    { address: "t3", state: "live" },
  ]);
  assert.deepEqual(kids.map((k) => [k.address, k.parent, k.name, k.status]), [
    ["rec:t1:a1", "t1", "Find the bug", "working"],
    ["rec:t1:a2", "t1", "a2", "working"],
  ]);
  assert.deepEqual(kids[1].order, ["a1", "a2"]);
  assert.equal(kids[0].record.id, "a1");
});

test("kidTree lists live subagents depth first and stops on a loop", () => {
  const all = [
    { address: "t1", state: "live" },
    { address: "t2", parent: "t1", state: "live" },
    { address: "t3", parent: "t2", state: "live" },
    { address: "t4", parent: "t1", state: "exited" },
    { address: "t5", parent: "t1", state: "live" },
  ];
  assert.deepEqual(kidTree(all, "t1").map((s) => [s.t.address, s.depth]), [["t2", 0], ["t3", 1], ["t5", 0]]);
  const loop = [{ address: "a", parent: "b", state: "live" }, { address: "b", parent: "a", state: "live" }];
  assert.deepEqual(kidTree(loop, "a").map((s) => s.t.address), ["b"]);
});

test("kidStatus reads error as blocked and done as idle, and prefers the listed agent's word", () => {
  assert.equal(kidStatus({ address: "x", status: "error" }), "blocked");
  assert.equal(kidStatus({ address: "x", status: "done" }), "idle");
  assert.equal(kidStatus({ address: "x", status: "idle" }, new Map([["x", "working"]])), "working");
  assert.equal(kidStatus({ address: "x" }), "idle");
});

const SCREEN = [
  "some output",
  "",
  "❯ ● main",
  "  ◯ general-purpose  Find the bug      8s · ↓ 37k tokens",
  "  ◯ Explore          Reading files now",
].join("\n");

test("footerRows reads Claude Code's agent list from the bottom of the screen", () => {
  const rows = footerRows(SCREEN);
  assert.deepEqual(rows.map((r) => [r.first, r.selected, r.viewed]), [["main", true, true], ["general-purpose", false, false], ["Explore", false, false]]);
  assert.equal(mainIndex(rows), 0);
  assert.deepEqual(footerRows("no list here\n> prompt"), []);
  assert.deepEqual(footerRows(null), []);
});

test("footerIndex finds a subagent by its description, else by its place", () => {
  const rows = footerRows(SCREEN);
  const order = ["a1", "a2"];
  assert.equal(footerIndex(rows, { record: { id: "a1", title: "Find the bug" }, order }), 1);
  // The footer no longer shows the description: the place in records tells.
  assert.equal(footerIndex(rows, { record: { id: "a2", title: "Map the modules" }, order }), 2);
  // The lists differ in length and no description matches: nothing tells.
  assert.equal(footerIndex(rows, { record: { id: "a2", title: "Map the modules" }, order: ["a1", "a2", "a3"] }), -1);
  assert.equal(footerIndex([], { record: { id: "a1", title: "Find the bug" }, order }), -1);
});
