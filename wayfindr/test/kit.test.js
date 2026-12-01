// kit/open-as.js and openpane.js with a stand-in for Herdr's module: which tab and pane the key acts on when a
// PR Review pane (a Wayfindr copy too) is listed first (#60 Q4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

const STUB = `const h = () => globalThis.__herdr;
export const panes = () => h().panes, spaces = () => h().spaces, focused = () => h().focused;
export const shared = (k) => h().shared[k], setShared = (k, v) => { h().shared[k] = v; };
export const run = (c, a) => { h().calls.push([c, a]); }, props = () => ({}), openOverlay = () => "o1", closeOverlay = () => null;`;
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) { return spec === "herdr" ? { url: "herdr:stub", shortCircuit: true } : next(spec, ctx); }
export async function load(url, ctx, next) { return url === "herdr:stub" ? { format: "module", source: ${JSON.stringify(STUB)}, shortCircuit: true } : next(url, ctx); }`)}`);
const kit = await import("../mods/wayfindr/kit/open-as.js");
const pane = await import("../mods/wayfindr/openpane.js");

// Tab t1 "1": a terminal and a PR Review pane (mod wayfindr). Tab t2 "Wayfindr": Wayfindr's tab. The Review pane comes first.
const world = ({ withTab = true, at = "t1" } = {}) => {
  globalThis.__herdr = {
    spaces: [{ id: "s1", tabs: [{ id: "t1", name: "1" }, ...(withTab ? [{ id: "t2", name: "Wayfindr" }] : [])] }],
    panes: [{ pane: "p1", tab: "t1", focused: at === "t1" }, { pane: "pr", mod: "wayfindr", tab: "t1", focused: false },
      ...(withTab ? [{ pane: "pw", mod: "wayfindr", tab: "t2", focused: at === "t2" }] : [])],
    focused: { space: "s1", tab: at, pane: at === "t1" ? "p1" : "pw" },
    shared: {}, calls: [],
  };
  return globalThis.__herdr;
};

test("closeTab with the tab's name closes Wayfindr's tab, never the Review pane's", () => {
  const h = world({ at: "t2" });
  h.shared["wayfindr.back"] = { space: "s1", tab: "t1" };
  kit.closeTab("wayfindr", "Wayfindr");
  assert.deepEqual(h.calls.at(-1), ["tab.close", { id: "t2", confirmed: true }]);
  const b = world({ at: "t2" });
  kit.closeTab("wayfindr");
  assert.deepEqual(b.calls.at(-1), ["tab.close", { id: "t1", confirmed: true }], "without a name it is Brunr's: the first Wayfindr pane's tab");
});

test("toggleTab with match goes to the named tab, and makes one when only a Review pane exists", () => {
  const h = world({ at: "t1" });
  kit.toggleTab("wayfindr", "Wayfindr", { tab: true }, "Wayfindr");
  assert.deepEqual(h.calls, [["tab.select", { id: "t2" }]]);
  const n = world({ withTab: false, at: "t1" });
  kit.toggleTab("wayfindr", "Wayfindr", { tab: true }, "Wayfindr");
  assert.deepEqual(n.calls, [["tab.new", { name: "Wayfindr", mod: "wayfindr", props: { tab: true } }]], "the Review pane's tab is not taken for Wayfindr's");
  const b = world({ withTab: false, at: "t1" });
  kit.toggleTab("wayfindr", "Wayfindr", { tab: true });
  assert.deepEqual(b.calls, [], "without match, Brunr's: the Review pane's tab counts as the mod's, and it is the focused one");
});

test("paneIn (unchanged from Brunr): a Review pane and a Wayfindr pane in one tab are not told apart", () => {
  const all = [{ pane: "pr", mod: "wayfindr", tab: "t1", focused: false }, { pane: "pw", mod: "wayfindr", tab: "t1", focused: true }];
  assert.equal(pane.paneIn(all, "wayfindr", "t1").pane, "pr", "pane.split takes no name, so the first one counts (Q4, pane case)");
});
