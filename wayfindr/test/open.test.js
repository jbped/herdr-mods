import { test } from "node:test";
import assert from "node:assert/strict";
import { roleOf, leaseFresh, leaseStep, leaseOnClose, howOf, closeAction, keeperBlock, keeperToWake, wakeKeeper, COPY_WINDOW_MS, LEASE_MS, DIALOG_SPEC, MOD } from "../mods/wayfindr/open.js";

test("roleOf: each copy's role from its props", () => {
  assert.equal(roleOf({ overlay: "o1" }), "launcher");
  assert.equal(roleOf({ overlay: "o1", dialog: true }), "dialog");
  assert.equal(roleOf({ tab: true }), "tab");
  assert.equal(roleOf({ pane: true }), "pane");
  assert.equal(roleOf({ pr: { account: "gh", pr: { key: "k" } } }), "review");
  assert.equal(roleOf({ task: "t1", diff: "branch" }), "diff");
  assert.equal(roleOf({}), "keeper");
  assert.equal(roleOf(null), "keeper");
  assert.equal(roleOf(undefined), "keeper");
  assert.equal(roleOf({ task: "", diff: "branch" }), "keeper");
  assert.equal(roleOf({ pane: "yes" }), "keeper");
});

test("leaseFresh: fresh within LEASE_MS of its renewal", () => {
  assert.equal(leaseFresh({ copy: "a", at: 1000 }, 1000), true);
  assert.equal(leaseFresh({ copy: "a", at: 1000 }, 1000 + LEASE_MS - 1), true);
  assert.equal(leaseFresh({ copy: "a", at: 1000 }, 1000 + LEASE_MS), false);
  assert.equal(leaseFresh(null, 1000), false);
  assert.equal(leaseFresh({ at: 1000 }, 1000), false);
  assert.equal(leaseFresh({ copy: "a" }, 1000), false);
  assert.equal(leaseFresh("x", 1000), false);
  assert.equal(leaseFresh({ copy: "a", at: 1_000_000 }, 1000), false, "a lease from the far future is stale");
});

test("leaseStep: a UI copy takes a stale lease and renews its own", () => {
  for (const role of ["dialog", "tab", "pane"]) {
    assert.deepEqual(leaseStep({ role, lease: null, copy: "me", now: 10 }), { holds: true, write: { copy: "me", at: 10 } });
    assert.deepEqual(leaseStep({ role, lease: { copy: "me", at: 5 }, copy: "me", now: 10 }), { holds: true, write: { copy: "me", at: 10 } });
    assert.deepEqual(leaseStep({ role, lease: { copy: "other", at: 0 }, copy: "me", now: LEASE_MS + 1 }), { holds: true, write: { copy: "me", at: LEASE_MS + 1 } });
    assert.deepEqual(leaseStep({ role, lease: { copy: "other", at: 5 }, copy: "me", now: 10 }), { holds: false });
  }
});

test("leaseStep: the keeper works only while no fresh lease exists, and never writes it", () => {
  assert.deepEqual(leaseStep({ role: "keeper", lease: null, copy: "k", now: 10 }), { holds: true });
  assert.deepEqual(leaseStep({ role: "keeper", lease: { copy: "d", at: 5 }, copy: "k", now: 10 }), { holds: false });
  assert.deepEqual(leaseStep({ role: "keeper", lease: { copy: "d", at: 5 }, copy: "k", now: 5 + LEASE_MS }), { holds: true });
});

test("leaseStep: review and diff panes and the launcher never work", () => {
  for (const role of ["review", "diff", "launcher"]) assert.deepEqual(leaseStep({ role, lease: null, copy: "x", now: 10 }), { holds: false });
});

test("leaseOnClose: a closing copy clears only its own lease", () => {
  assert.equal(leaseOnClose({ copy: "me", at: 1 }, "me"), null);
  assert.equal(leaseOnClose({ copy: "other", at: 1 }, "me"), undefined);
  assert.equal(leaseOnClose(null, "me"), undefined);
});

test("howOf: the tab's props and the dialog's overlay", () => {
  const calls = [];
  const how = howOf((mod, spec) => { calls.push([mod, spec]); return "id"; });
  assert.equal(how.name, "Wayfindr");
  assert.deepEqual(how.tab, { tab: true });
  assert.equal(how.match, "Wayfindr", "the kit finds the tab by this name");
  assert.equal(how.dialog(), "id");
  assert.deepEqual(calls, [[MOD, DIALOG_SPEC]]);
  assert.deepEqual(DIALOG_SPEC, { mod: "wayfindr", props: { dialog: true }, kind: "dialog", width: 1, height: 1, frame: "none" });
});

test("closeAction: esc dismisses a dialog only; q and ctrl-x close a tab or pane", () => {
  assert.equal(closeAction("dialog"), "dismiss");
  assert.equal(closeAction("dialog", { esc: true }), "dismiss");
  assert.equal(closeAction("tab"), "closeTab");
  assert.equal(closeAction("tab", { esc: true }), null);
  assert.equal(closeAction("pane"), "closePane");
  assert.equal(closeAction("pane", { esc: true }), null);
  assert.equal(closeAction("keeper"), null);
});

const tree = (hidden = true, extra = {}) => ({ id: "root", type: "column", children: [
  { id: "work-body", type: "row", children: [{ id: "main", type: "block", content: { tab: "active" } }, { id: "wayfindr", type: "block", content: { mod: "wayfindr" }, hidden, ...extra }] },
] });

test("keeperBlock: the layout node that runs Wayfindr", () => {
  assert.equal(keeperBlock(tree()).id, "wayfindr");
  assert.equal(keeperBlock({ id: "root", children: [{ id: "x", content: { mod: "tabs-plus" } }] }), null);
  assert.equal(keeperBlock(null), null);
});

test("keeperToWake: a hidden Wayfindr block with no fresh copy registered", () => {
  const now = 100_000;
  assert.equal(keeperToWake(tree(), undefined, now), "wayfindr");
  assert.equal(keeperToWake(tree(), {}, now), "wayfindr");
  assert.equal(keeperToWake(tree(), { a: now - COPY_WINDOW_MS }, now), "wayfindr", "a stale entry is no keeper");
  assert.equal(keeperToWake(tree(), { a: now - 1000 }, now), null, "a fresh entry: the keeper runs");
  assert.equal(keeperToWake(tree(false), {}, now), null, "a shown block is loaded already");
  assert.equal(keeperToWake({ id: "root", children: [] }, {}, now), null, "no block, nothing to wake");
  assert.equal(keeperToWake(tree(true, { id: 7 }), {}, now), null);
});

test("wakeKeeper: shows then hides the block once, only when it should", () => {
  const calls = [];
  const h = (copies) => ({ layout: () => tree(), shared: () => copies, run: (c, a) => calls.push([c, a]) });
  assert.equal(wakeKeeper(h({})), "wayfindr");
  assert.deepEqual(calls, [["layout.show", { id: "wayfindr" }], ["layout.hide", { id: "wayfindr" }]]);
  calls.length = 0;
  assert.equal(wakeKeeper(h({ k: Date.now() })), null);
  assert.deepEqual(calls, []);
});
