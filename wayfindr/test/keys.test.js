import { test } from "node:test";
import assert from "node:assert/strict";
import { keyAction, keyHints, coreHints, HINT_KEYS, RESERVED } from "../mods/wayfindr/keys.js";

const ALL_FACTS = { nextProfile: "work", url: true, canLaunch: true, canReview: true, canUpdate: true, canMove: true, canComment: true, canPost: true, hasFile: true, hasRows: true, pane: false, full: false, vim: true };
const PLAIN = { ...ALL_FACTS, vim: false };
const NONE = {};
const LAYERS = ["board", "ticket", "tasks", "task", "findings", "move", "launch", "prs", "pr", "review", "confirm", "help", "settings"];
const a = (layer, k, facts = ALL_FACTS) => keyAction(layer, k, facts)?.action ?? null;

test("shared movement: j/k, arrows, ctrl-n/ctrl-p, g/G, enter, r, q, ?", () => {
  for (const layer of ["board", "ticket", "prs"]) {
    for (const k of ["j", "down", "ctrl-n"]) assert.equal(a(layer, k), "next", `${layer} ${k}`);
    for (const k of ["k", "up", "ctrl-p"]) assert.equal(a(layer, k), "prev", `${layer} ${k}`);
    assert.equal(a(layer, "g"), "first");
    assert.equal(a(layer, "shift-g"), "last");
    assert.equal(a(layer, "enter"), "open");
    assert.equal(a(layer, "r"), "refresh");
    assert.equal(a(layer, "q"), "close");
    assert.equal(a(layer, "?"), "help");
    assert.equal(a(layer, "shift-/"), "help");
  }
});

test("modifiers make another key: ctrl-left is not left, ctrl-j is not j", () => {
  assert.equal(a("board", "left"), "colPrev");
  assert.equal(a("board", "ctrl-left"), null);
  assert.equal(a("board", "alt-right"), null);
  assert.equal(a("board", "ctrl-j"), null);
  assert.equal(a("prs", "ctrl-a"), null);
  assert.equal(a("prs", "shift-a"), null);
  assert.equal(a("pr", "ctrl-v"), null);
});

test("board: columns, moving a card, browser, copy, launch, views", () => {
  assert.equal(a("board", "h"), "colPrev");
  assert.equal(a("board", "l"), "colNext");
  assert.equal(a("board", "right"), "colNext");
  for (const k of ["shift-h", "shift-left"]) assert.equal(a("board", k), "moveLeft");
  for (const k of ["shift-l", "shift-right"]) assert.equal(a("board", k), "moveRight");
  assert.equal(a("board", "shift-left", { ...ALL_FACTS, canMove: false }), null);
  assert.equal(a("board", "o"), "browser");
  assert.equal(a("board", "y"), "copy");
  assert.equal(a("board", "o", { ...ALL_FACTS, url: false }), null);
  assert.equal(a("board", "s"), "launch");
  assert.equal(a("board", "s", { ...ALL_FACTS, canLaunch: false }), null);
  assert.equal(a("board", "tab"), "toggleView");
  assert.equal(a("board", "shift-tab"), "prevView");
  assert.equal(a("ticket", "shift-tab"), "prevView");
  assert.equal(a("board", "shift-tab", PLAIN), null, "shift-tab is a vim key, as tab is");
  assert.equal(a("board", "shift-p"), "profile");
  assert.equal(a("board", "shift-p", { ...ALL_FACTS, nextProfile: null }), null);
  assert.equal(a("board", "b"), null);
  assert.equal(a("board", ","), "settings");
  assert.equal(a("board", "c"), null); // the comment box is the detail panel's
  assert.equal(a("board", "j", NONE), null); // no cards
});

test("ticket: the Board's keys plus comment, edit and Move", () => {
  assert.equal(a("ticket", "h"), "colPrev");
  assert.equal(a("ticket", "s"), "launch");
  assert.equal(a("ticket", "c"), "comment");
  assert.equal(a("ticket", "e"), "edit");
  assert.equal(a("ticket", "m"), "move");
  assert.equal(a("ticket", "c", { ...ALL_FACTS, canComment: false }), null);
  assert.equal(a("ticket", "e", { ...ALL_FACTS, canUpdate: false }), null);
  assert.equal(a("ticket", "m", { ...ALL_FACTS, canMove: false }), null);
});

test("move: j/k move in the list, enter picks, q and esc close it", () => {
  assert.equal(a("move", "j"), "next");
  assert.equal(a("move", "up"), "prev");
  assert.equal(a("move", "enter"), "pick");
  assert.equal(a("move", "q"), "close");
  assert.equal(a("move", "escape"), "close");
  assert.equal(a("move", "s"), null);
});

test("launch: j/k move the row cursor, space and x toggle, enter starts, q and esc close the card (#59 D4)", () => {
  assert.equal(a("launch", "enter"), "start");
  assert.equal(a("launch", "q"), "close");
  assert.equal(a("launch", "escape"), "close");
  assert.deepEqual(["j", "k", "down", "up", "g", "shift-g"].map((k) => a("launch", k)), ["next", "prev", "next", "prev", "first", "last"]);
  assert.equal(a("launch", "space"), "toggle");
  assert.equal(a("launch", "x"), "toggle");
  assert.equal(a("launch", "j", { ...ALL_FACTS, hasRows: false }), null); // no repos: nothing to move over
  assert.equal(a("launch", "space", { ...ALL_FACTS, hasRows: false }), null);
  // vim off: arrows and space work, j and x don't
  assert.deepEqual(["down", "space", "j", "x"].map((k) => a("launch", k, PLAIN)), ["next", "toggle", null, null]);
  assert.deepEqual(coreHints("launch", ALL_FACTS), [["j/k", "repo"], ["space", "toggle"], ["enter", "launch"], ["q", "close"], ["?", "all keys"]]);
  assert.deepEqual(coreHints("launch", PLAIN), [["up/down", "repo"], ["space", "toggle"], ["enter", "launch"], ["esc", "close"]]);
  assert.deepEqual(keyHints("launch", ALL_FACTS).map(([l]) => l), ["j/k", "g/G", "space", "x", "enter", "q", "?"]);
  assert.deepEqual(keyHints("launch", { ...ALL_FACTS, hasRows: false }).map(([l]) => l), ["enter", "q", "?"]);
});

test("prs: browser, copy, review, views and a letter per row", () => {
  assert.equal(a("prs", "o"), "browser");
  assert.equal(a("prs", "y"), "copy");
  assert.equal(a("prs", "s"), "review");
  assert.equal(a("prs", "s", { ...ALL_FACTS, canReview: false }), null);
  assert.equal(a("prs", "tab"), "toggleView");
  assert.equal(a("prs", "shift-tab"), "prevView");
  assert.equal(a("prs", "shift-p"), "profile");
  assert.equal(a("prs", "b"), "letter");
  assert.equal(a("prs", "p"), "letter");
  assert.equal(a("prs", ","), "settings");
  assert.equal(a("prs", "a"), "letter");
  assert.equal(a("prs", "z"), "letter");
  assert.equal(a("prs", "a", { ...ALL_FACTS, hasRows: false }), null);
  for (const c of RESERVED) assert.notEqual(a("prs", c), "letter", c);
});

test("pr: files, viewed, checks, post, fullscreen, browser, copy, review, refetch, close", () => {
  assert.equal(a("pr", "j"), "next");
  assert.equal(a("pr", "k"), "prev");
  assert.equal(a("pr", "g"), "first");
  assert.equal(a("pr", "shift-g"), "last");
  assert.equal(a("pr", "v"), "viewed");
  assert.equal(a("pr", "v", { ...ALL_FACTS, hasFile: false }), null);
  assert.equal(a("pr", "c"), "checks");
  assert.equal(a("pr", "p"), "post");
  assert.equal(a("pr", "p", { ...ALL_FACTS, canPost: false }), null);
  assert.equal(a("pr", "f"), "full");
  assert.equal(a("pr", "o"), "browser");
  assert.equal(a("pr", "y"), "copy");
  assert.equal(a("pr", "s"), "review");
  assert.equal(a("pr", "r"), "refresh");
  assert.equal(a("pr", "q"), "close");
  assert.equal(a("pr", "enter"), null);
});

test("pr in the pane copy: f zooms the pane, no Review, q does nothing", () => {
  const pane = { ...ALL_FACTS, pane: true };
  assert.equal(a("pr", "f", pane), "zoom");
  assert.equal(a("pr", "s", pane), null);
  assert.equal(a("pr", "q", pane), null);
  assert.equal(a("pr", "j", pane), "next");
});

test("review: p and enter ask when ready, q and esc go back", () => {
  assert.equal(a("review", "p"), "ask");
  assert.equal(a("review", "enter"), "ask");
  assert.equal(a("review", "p", { ...ALL_FACTS, canPost: false }), null);
  assert.equal(a("review", "q"), "back");
  assert.equal(a("review", "escape"), "back");
  assert.equal(a("review", "down"), "next"); // arrows keep working
});

test("confirm: y yes, n q esc no", () => {
  assert.equal(a("confirm", "y"), "yes");
  for (const k of ["n", "q", "escape"]) assert.equal(a("confirm", k), "no");
  assert.equal(a("confirm", "j"), null);
  assert.equal(a("confirm", "enter"), null);
});

test("help: ?, q and esc hide it, nothing else", () => {
  for (const k of ["?", "shift-/", "q", "escape"]) assert.equal(a("help", k), "hide");
  assert.equal(a("help", "j"), null);
});

test("settings: q and esc go back, nothing else (its boxes take letters)", () => {
  assert.equal(a("settings", "q"), "back");
  assert.equal(a("settings", "escape"), "back");
  assert.equal(a("settings", "j"), null);
  assert.equal(a("settings", "?"), null);
});

test("unknown layers do nothing", () => {
  assert.equal(keyAction("nope", "j", ALL_FACTS), null);
});

// The Dockr invariant: the legend and the "?" list name only keys that do something now.
for (const layer of LAYERS) {
  test(`hints in ${layer} name only keys keyAction does something with`, () => {
    for (const facts of [ALL_FACTS, NONE, { ...ALL_FACTS, pane: true }, { hasRows: true, vim: true }, PLAIN, { ...PLAIN, pane: true }]) {
      const hints = keyHints(layer, facts), core = coreHints(layer, facts);
      for (const [label] of [...hints, ...core]) {
        assert.notEqual(keyAction(layer, HINT_KEYS[label] ?? label, facts), null, `${layer} ${label} ${JSON.stringify(facts)}`);
      }
      for (const h of core) assert.ok(hints.some((x) => x[0] === h[0]), `${layer} core ${h[0]} is in keyHints`);
    }
  });
}

test("coreHints: the few per layer, then ? when it works", () => {
  const labels = (layer, facts = ALL_FACTS) => coreHints(layer, facts).map(([k]) => k);
  assert.deepEqual(labels("board"), ["j/k", "h/l", "enter", "s", "P", "q", "?"]);
  assert.deepEqual(labels("board", { ...ALL_FACTS, nextProfile: null }), ["j/k", "h/l", "enter", "s", "q", "?"]);
  assert.deepEqual(labels("ticket"), ["j/k", "c", "m", "s", "q", "?"]);
  assert.deepEqual(labels("prs"), ["j/k", "a letter", "enter", "s", "P", "q", "?"]);
  assert.deepEqual(labels("pr"), ["j/k", "v", "p", "s", "q", "?"]);
  assert.deepEqual(labels("review"), ["p", "q", "?"]);
  assert.deepEqual(labels("confirm"), ["y", "n", "?"]);
  assert.deepEqual(labels("settings"), ["q"]);
  assert.deepEqual(labels("pr", { ...ALL_FACTS, pane: true, hasFile: false }), ["j/k", "p", "?"]);
  assert.deepEqual(labels("board", { vim: true }), ["q", "?"]);
});

test("keyHints lists every key that works, and drops the rest", () => {
  const labels = keyHints("pr", { ...ALL_FACTS, pane: true }).map(([k]) => k);
  assert.ok(labels.includes("f") && !labels.includes("s") && !labels.includes("q"));
  assert.ok(labels.includes("v") && labels.includes("o") && labels.includes("?"));
  assert.deepEqual(keyHints("help", ALL_FACTS).map(([k]) => k), ["?", "q"]);
});

// D13: with vim off, only the keys Wayfindr had before, plus ctrl-n/ctrl-p.
for (const layer of LAYERS) {
  test(`vim off: ${layer} lists and takes no letter keys but the overlay's v/p/f`, () => {
    for (const facts of [PLAIN, { ...PLAIN, pane: true }, NONE]) {
      const allowed = layer === "pr" ? ["v", "p", "f"] : [];
      for (const [label] of [...keyHints(layer, facts), ...coreHints(layer, facts)]) {
        const k = HINT_KEYS[label] ?? label;
        assert.ok(!/^[a-z?]$|^shift-[a-z/]$/.test(k) || allowed.includes(k), `${layer} hint ${label}`);
      }
      for (const c of "abcdefghijklmnopqrstuvwxyz") {
        if (!allowed.includes(c)) assert.equal(keyAction(layer, c, facts), null, `${layer} ${c}`);
        assert.equal(keyAction(layer, `shift-${c}`, facts), null, `${layer} shift-${c}`);
      }
      for (const k of ["?", "shift-/"]) assert.equal(keyAction(layer, k, facts), null, `${layer} ${k}`);
    }
  });
}

test("vim off: arrows, home/end, enter, esc, shift-arrows and ctrl-n/ctrl-p still work", () => {
  assert.equal(a("board", "down", PLAIN), "next");
  assert.equal(a("board", "ctrl-n", PLAIN), "next");
  assert.equal(a("board", "ctrl-p", PLAIN), "prev");
  assert.equal(a("board", "left", PLAIN), "colPrev");
  assert.equal(a("board", "home", PLAIN), "first");
  assert.equal(a("board", "end", PLAIN), "last");
  assert.equal(a("board", "enter", PLAIN), "open");
  assert.equal(a("board", "escape", PLAIN), "close");
  assert.equal(a("board", "shift-right", PLAIN), "moveRight");
  assert.equal(a("pr", "up", PLAIN), "prev");
  assert.equal(a("pr", "home", PLAIN), "first");
  for (const [k, act] of [["v", "viewed"], ["p", "post"], ["f", "full"]]) assert.equal(a("pr", k, PLAIN), act);
  assert.equal(a("prs", "enter", PLAIN), "open");
  assert.equal(a("move", "enter", PLAIN), "pick");
  assert.equal(a("confirm", "escape", PLAIN), "no");
  assert.equal(a("settings", "escape", PLAIN), "back");
});

test("vim off: the legend lists arrow keys and esc, and no ?", () => {
  const labels = (layer, facts = PLAIN) => coreHints(layer, facts).map(([k]) => k);
  assert.deepEqual(labels("board"), ["up/down", "left/right", "enter", "esc"]);
  assert.deepEqual(labels("prs"), ["up/down", "enter", "esc"]);
  assert.deepEqual(labels("pr"), ["up/down", "v", "p", "esc"]);
  assert.deepEqual(labels("pr", { ...PLAIN, pane: true }), ["up/down", "v", "p"]);
  // With vim on, the arrow labels give way to j/k and the rest.
  assert.ok(!keyHints("board", ALL_FACTS).some(([k]) => k === "up/down" || k === "esc"));
});

test("the legend names the Profile P switches to, and drops P with one Profile", () => {
  assert.deepEqual(keyHints("board", ALL_FACTS).find(([k]) => k === "P"), ["P", "work"]);
  assert.equal(keyHints("board", { ...ALL_FACTS, nextProfile: null }).find(([k]) => k === "P"), undefined);
  assert.deepEqual(keyHints("prs", ALL_FACTS).find(([k]) => k === "tab"), ["tab", "Board"]);
  assert.deepEqual(keyHints("board", ALL_FACTS).find(([k]) => k === "tab"), ["tab", "Tasks"]);
  assert.deepEqual(keyHints("ticket", ALL_FACTS).find(([k]) => k === "tab"), ["tab", "Tasks"]);
  assert.deepEqual(keyHints("tasks", ALL_FACTS).find(([k]) => k === "tab"), ["tab", "Pull Requests"]);
  assert.deepEqual(keyHints("tasks", ALL_FACTS).find(([k]) => k === "shift-tab"), ["shift-tab", "Board"]);
  assert.deepEqual(keyHints("prs", ALL_FACTS).find(([k]) => k === "shift-tab"), ["shift-tab", "Tasks"]);
  assert.deepEqual(keyHints("board", ALL_FACTS).find(([k]) => k === "shift-tab"), ["shift-tab", "Pull Requests"]);
});

test("tasks: columns, cards, open, go to space, the Needs you filter, views (#55)", () => {
  assert.equal(a("tasks", "h"), "colPrev");
  assert.equal(a("tasks", "right"), "colNext");
  assert.equal(a("tasks", "j"), "next");
  assert.equal(a("tasks", "up"), "prev");
  assert.equal(a("tasks", "enter"), "open");
  assert.equal(a("tasks", "o"), "space");
  assert.equal(a("tasks", "f"), "filter");
  assert.equal(a("tasks", "tab"), "toggleView");
  assert.equal(a("tasks", "shift-tab"), "prevView");
  assert.equal(a("task", "shift-tab"), "prevView");
  assert.equal(a("tasks", "q"), "close");
  assert.equal(a("tasks", "escape", PLAIN), "close");
  assert.equal(a("tasks", "?"), "help");
  assert.equal(a("tasks", "o", NONE), null); // vim off
  assert.equal(a("tasks", "j", { vim: true }), null); // no Tasks
  assert.equal(a("tasks", "f", { vim: true }), "filter");
  assert.equal(a("tasks", "s"), null);
  assert.deepEqual(coreHints("tasks", ALL_FACTS).map(([k]) => k), ["j/k", "h/l", "enter", "o", "f", "q", "?"]);
  assert.deepEqual(coreHints("tasks", PLAIN).map(([k]) => k), ["up/down", "left/right", "enter", "esc"]);
});

test("ticket: o goes to the Task's space when the Ticket has one, else opens the browser (#55)", () => {
  assert.equal(a("ticket", "o", { ...ALL_FACTS, hasTask: true }), "space");
  assert.equal(a("ticket", "o"), "browser");
  assert.equal(a("board", "o", { ...ALL_FACTS, hasTask: true }), "browser");
  assert.deepEqual(keyHints("ticket", { ...ALL_FACTS, hasTask: true }).find(([k]) => k === "o"), ["o", "go to space"]);
  assert.deepEqual(keyHints("ticket", ALL_FACTS).find(([k]) => k === "o"), ["o", "browser"]);
});

test("gates: a advances and b kicks back in tasks and in ticket with a Task, only where they apply (#56)", () => {
  const gate = { ...ALL_FACTS, canAdvance: true, canKickback: true };
  assert.equal(a("tasks", "a", gate), "advance");
  assert.equal(a("tasks", "b", gate), "kickback");
  assert.equal(a("tasks", "a", { ...gate, canAdvance: false }), null); // Build or New
  assert.equal(a("tasks", "b", { ...gate, canKickback: false }), null);
  assert.equal(a("ticket", "a", { ...gate, hasTask: true }), "advance");
  assert.equal(a("ticket", "b", { ...gate, hasTask: true }), "kickback");
  assert.equal(a("ticket", "a", gate), null); // no Task
  assert.equal(a("board", "a", { ...gate, hasTask: true }), null);
  assert.equal(a("tasks", "a", { canAdvance: true, canKickback: true, hasRows: true }), null); // vim off
  assert.deepEqual(keyHints("tasks", gate).filter(([k]) => k === "a" || k === "b"), [["a", "advance"], ["b", "kick back"]]);
  assert.deepEqual(keyHints("ticket", { ...gate, hasTask: true }).filter(([k]) => k === "a" || k === "b"), [["a", "advance Task"], ["b", "kick back"]]);
  assert.deepEqual(coreHints("tasks", gate).map(([k]) => k), ["j/k", "h/l", "enter", "o", "a", "b", "f", "q", "?"]);
  assert.deepEqual(coreHints("ticket", { ...gate, hasTask: true }).map(([k]) => k), ["j/k", "c", "m", "a", "b", "s", "q", "?"]);
});

test("review keys: d, t and v in tasks and the Task panel only where they apply; the Task panel and its Findings table (#57)", () => {
  const review = { ...ALL_FACTS, canDiff: true, canTour: true, canBoard: true };
  for (const layer of ["tasks", "task"]) {
    assert.equal(a(layer, "d", review), "diff");
    assert.equal(a(layer, "t", review), "tour");
    assert.equal(a(layer, "v", review), "reviewers");
    assert.equal(a(layer, "d"), null); assert.equal(a(layer, "v"), null);
    assert.deepEqual(keyHints(layer, review).filter(([k]) => "dtv".includes(k)), [["d", "diff"], ["t", "tour"], ["v", "review board"]]);
    assert.deepEqual(keyHints(layer, ALL_FACTS).filter(([k]) => k === "d" || k === "v"), []);
  }
  // In the Task panel, t opens the linked Ticket where it isn't a Tour; enter gives the Findings table the keys.
  assert.equal(a("tasks", "t", { ...ALL_FACTS, hasTicket: true }), null);
  assert.equal(a("task", "t", { ...ALL_FACTS, hasTicket: true }), "ticket");
  assert.deepEqual(keyHints("task", { ...ALL_FACTS, hasTicket: true }).find(([k]) => k === "t"), ["t", "open Ticket"]);
  assert.equal(a("tasks", "enter"), "open");
  assert.equal(a("task", "enter"), null);
  assert.equal(a("task", "enter", { ...ALL_FACTS, hasFindings: true }), "findings");
  assert.equal(a("task", "enter", { ...PLAIN, hasFindings: true }), "findings");
  assert.equal(a("task", "q"), "close");
  assert.deepEqual(coreHints("task", review).map(([k]) => k), ["j/k", "o", "d", "t", "v", "q", "?"]);
  // The Findings table.
  const f = { ...ALL_FACTS, hasFindings: true, canKickback: true };
  assert.equal(a("findings", "j", f), "next");
  assert.equal(a("findings", "shift-g", f), "last");
  assert.equal(a("findings", "x", f), "select");
  assert.equal(a("findings", "b", f), "kickback");
  assert.equal(a("findings", "b", { ...f, canKickback: false }), null);
  assert.equal(a("findings", "escape", PLAIN), "back");
  assert.equal(a("findings", "x", { ...f, vim: false }), null);
  assert.deepEqual(coreHints("findings", f).map(([k]) => k), ["j/k", "x", "b", "q", "?"]);
  assert.deepEqual(keyHints("findings", f).find(([k]) => k === "b"), ["b", "kick back with them"]);
});

test("m in the Task panel asks the card's move when one waits or the Board is behind; y and n answer the confirm (#58 D3)", () => {
  const mv = { ...ALL_FACTS, hasMove: true };
  assert.equal(a("task", "m", mv), "move");
  assert.equal(a("task", "m"), null);
  assert.equal(a("tasks", "m", mv), null); // the panel only
  assert.equal(a("task", "m", { ...mv, vim: false }), null);
  assert.deepEqual(keyHints("task", mv).find(([k]) => k === "m"), ["m", "move card"]);
  assert.ok(coreHints("task", mv).some(([k]) => k === "m"));
  assert.equal(keyHints("task", ALL_FACTS).some(([k]) => k === "m"), false);
  assert.equal(a("confirm", "y"), "yes");
  assert.equal(a("confirm", "n"), "no");
  assert.equal(a("confirm", "escape", PLAIN), "no");
});

test("the copy's own keys (#60): f and shift-f in the dialog, shift-f and ctrl-x in a pane, ctrl-x in a tab, vim on or off", () => {
  for (const vim of [true, false]) {
    const d = { ...ALL_FACTS, vim, copy: "dialog" }, tb = { ...ALL_FACTS, vim, copy: "tab" }, pn = { ...ALL_FACTS, vim, copy: "pane" };
    for (const layer of ["board", "ticket", "prs", "settings", "move", "launch", "confirm"]) assert.equal(a(layer, "f", d), "fill", `${layer} vim ${vim}`);
    for (const layer of ["board", "tasks", "prs", "pr", "settings"]) {
      assert.equal(a(layer, "shift-f", d), "movePane", layer);
      assert.equal(a(layer, "shift-f", pn), "movePane", layer);
      assert.equal(a(layer, "shift-f", tb), null, layer);
      assert.equal(a(layer, "ctrl-x", tb), "closeCopy", layer);
      assert.equal(a(layer, "ctrl-x", pn), "closeCopy", layer);
      assert.equal(a(layer, "ctrl-x", d), null, layer);
    }
    assert.equal(a("board", "f", tb), null);
    assert.equal(a("board", "f", pn), null);
    assert.equal(a("help", "ctrl-x", tb), null, "the ? list takes only its own keys");
  }
});

test("the copy's own keys (#60): a layer's own f wins over the dialog's where it acts", () => {
  const d = { ...ALL_FACTS, copy: "dialog" };
  assert.equal(a("tasks", "f", d), "filter");
  assert.equal(a("task", "f", d), "filter");
  assert.equal(a("pr", "f", d), "full");
  assert.equal(a("pr", "f", { ...d, vim: false }), "full");
  assert.equal(a("tasks", "f", { ...d, vim: false }), "fill", "with vim off the Tasks filter has no f, so the dialog's works");
  const plain = coreHints("tasks", { ...d, vim: false });
  assert.ok(plain.some(([l, w]) => l === "f" && w === "full screen"));
  assert.ok(!plain.some(([l, w]) => l === "f" && w === "Needs you"));
});

test("esc at the top closes the dialog and does nothing in a tab or pane (#60)", () => {
  for (const layer of ["board", "tasks", "prs"]) {
    assert.equal(a(layer, "escape", { ...PLAIN, copy: "dialog" }), "close");
    assert.equal(a(layer, "escape", { ...PLAIN, copy: "tab" }), null);
    assert.equal(a(layer, "escape", { ...PLAIN, copy: "pane" }), null);
    assert.equal(a(layer, "q", { ...ALL_FACTS, copy: "tab" }), "close", "q still closes the tab");
  }
  assert.equal(a("ticket", "escape", { ...PLAIN, copy: "tab" }), "close", "below the top, esc steps back as before");
});

test("the legend's close hint: esc in the dialog, ctrl-x in a tab or pane; f and shift-f in the dialog, shift-f in the pane (#60)", () => {
  for (const vim of [true, false]) {
    const d = coreHints("board", { ...ALL_FACTS, vim, copy: "dialog" });
    assert.ok(d.some(([l, w]) => l === "esc" && w === "close"), `dialog vim ${vim}`);
    assert.ok(d.some(([l, w]) => l === "f" && w === "full screen"));
    assert.ok(d.some(([l, w]) => l === "shift-f" && w === "to a pane"));
    assert.ok(!d.some(([l]) => l === "ctrl-x"));
    const tb = coreHints("board", { ...ALL_FACTS, vim, copy: "tab" });
    assert.ok(tb.some(([l, w]) => l === "ctrl-x" && w === "close"), `tab vim ${vim}`);
    assert.ok(!tb.some(([l]) => l === "esc" || l === "f" || l === "shift-f"));
    const pn = coreHints("board", { ...ALL_FACTS, vim, copy: "pane" });
    assert.ok(pn.some(([l, w]) => l === "ctrl-x" && w === "close"));
    assert.ok(pn.some(([l, w]) => l === "shift-f" && w === "to a dialog"));
    assert.ok(!pn.some(([l]) => l === "esc" || l === "f"));
  }
  assert.ok(coreHints("board", { ...ALL_FACTS, copy: "dialog", filled: true }).some(([l, w]) => l === "f" && w === "leave full screen"));
  assert.ok(keyHints("tasks", { ...ALL_FACTS, copy: "dialog" }).some(([l, w]) => l === "f" && w === "Needs you"));
  assert.ok(!keyHints("tasks", { ...ALL_FACTS, copy: "dialog" }).some(([l, w]) => l === "f" && w === "full screen"));
  assert.deepEqual(coreHints("board", ALL_FACTS), coreHints("board", { ...ALL_FACTS, copy: undefined }), "a Review pane's keys are as before");
});

test("n: next review in board, ticket, tasks, task, prs and the overlay, only with a counted row (#103)", () => {
  const on = { ...ALL_FACTS, canNextReview: true };
  for (const layer of ["board", "ticket", "tasks", "task", "prs", "pr"]) {
    assert.equal(a(layer, "n", on), "nextReview", layer);
    assert.equal(a(layer, "n", { ...on, canNextReview: false }), null, `${layer} without a counted row`);
    assert.equal(a(layer, "n", { ...on, vim: false }), null, `${layer} vim off`);
    assert.ok(keyHints(layer, on).some(([l, w]) => l === "n" && w === "next review"), `${layer} lists n`);
    assert.ok(!keyHints(layer, { ...on, canNextReview: false }).some(([l]) => l === "n"), `${layer} drops n`);
    assert.ok(!keyHints(layer, { ...on, vim: false }).some(([l]) => l === "n"), `${layer} vim off drops n`);
  }
  assert.equal(a("pr", "n", { ...on, pane: true }), null); // the pane copy shows one Pull Request
  for (const layer of ["findings", "move", "launch", "review", "help", "settings"]) assert.equal(a(layer, "n", on), null, layer);
  assert.equal(a("confirm", "n", on), "no");
  assert.ok(coreHints("prs", on).some(([l]) => l === "n"));
  assert.ok(!coreHints("prs", ALL_FACTS).some(([l]) => l === "n"));
  assert.ok(RESERVED.includes("n"));
});
