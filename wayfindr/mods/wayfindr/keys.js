// Wayfindr's keys, as CodeyPacker's mods and Dockr have them: what a keystroke does in each layer, and
// what the legend and the "?" list say. One function decides both, so the legend never names a key
// that does nothing. No Herdr calls here.
//
// Layers: "board", "ticket" (the detail panel open), "tasks" (the Tasks view, #55), "task" (its Task panel open, #57),
// "findings" (the Task panel's Findings table has the keys, #57), "move" (the Move list open), "launch" (the Launch
// card open), "prs" (the Pull Request list), "pr" (the overlay or the pane copy), "review" (the Post review
// screen), "confirm" (the Post confirm), "help" (the "?" list), "settings".
// Facts, all booleans: hasRows (in "launch": the card has repos), url, canLaunch, canReview, canUpdate, canMove, canComment, canPost, pane, full,
// hasFile (a file is shown, not the Overview), hasRows, hasTask (the open Ticket has a Task), canAdvance and canKickback
// (the open Ticket's Task, or the Task under the Tasks cursor, sits at a gate: `a` and `b`, #56), vim.
// The review keys (#57 D3), for the Task under the cursor: canDiff (`d`), canTour (`t`), canBoard (`v`); and in the Task
// panel hasFindings (enter gives the Findings table the keys), hasTicket (`t` opens the Ticket where it isn't a Tour) and
// hasMove (#58 D3: `m` asks the Task's pending card move, or the move when the Board is behind). In "pr", f is "full" (the overlay) or "zoom" (the pane copy). In "review", canPost means the review is ready to post.
// `nextProfile` is a string, the Profile that P switches to, or null with one Profile. `vim` is the "vimKeys" setting (D13). canNextReview: a counted row of the Review chip is listed (`n`, #103). Off, only the keys Wayfindr had before work: arrows, home, end, enter,
// esc, shift-left/right, ctrl-n/ctrl-p, space (the Launch card's toggle, #59) and v/p/f in the overlay. No letters, q, g/G, ? or letter jumps.
// `copy` (#60) is how this copy was opened: "dialog", "tab" or "pane" (undefined in a Review or diff pane). The copy's own keys work
// with vim on or off: f fills the window in the dialog (where the layer has no f of its own), shift-f moves the dialog to a pane and a
// pane to the dialog, and ctrl-x closes a tab or pane. Esc at the top closes the dialog and does nothing in a tab or pane. `filled`: the
// dialog fills the window.

/** The letters the "prs" layer's own keys use, so no Pull Request row gets one as its hint. */
export const RESERVED = "jkghlsoyrqnv";

const NAV = {
  j: "next", down: "next", "ctrl-n": "next",
  k: "prev", up: "prev", "ctrl-p": "prev",
  g: "first", home: "first",
  "shift-g": "last", end: "last",
};
const HELP = new Set(["?", "shift-/"]);
const PLAIN = new Set(["up", "down", "left", "right", "home", "end", "enter", "escape", "shift-left", "shift-right", "ctrl-n", "ctrl-p", "space"]);
const LAYERS = ["board", "ticket", "tasks", "task", "findings", "move", "launch", "prs", "pr", "review", "confirm", "help", "settings"];

// The top layers: esc and q there close Wayfindr itself.
const TOP = new Set(["board", "tasks", "prs"]);
// Where the layer's own f wins over the dialog's: the overlay's fullscreen, and the Tasks filter (a vim key).
const ownF = (layer, f) => layer === "pr" || ((layer === "tasks" || layer === "task") && Boolean(f.vim));

const act = (action, arg) => (arg === undefined ? { action } : { action, arg });
const when = (ok, action) => (ok ? act(action) : null);

/**
 * What keystroke `k` does in `layer`: { action, arg? }, or null when it does nothing there.
 * `k` is the keystroke as Herdr gives it ("j", "shift-g", "shift-/", "ctrl-n", "down", "enter", "escape").
 * A modifier makes another key: "ctrl-left" is not "left".
 * @param {string} layer
 * @param {string} k
 * @param {Record<string, boolean>} [facts]
 * @returns {{ action: string, arg?: string } | null}
 */
export function keyAction(layer, k, facts = {}) {
  const f = facts ?? {};
  const own = copyKey(layer, k, f);
  if (own !== undefined) return own;
  if (!f.vim && !PLAIN.has(k) && !(layer === "pr" && (k === "v" || k === "p" || k === "f"))) return null;
  if (layer === "help") return HELP.has(k) || k === "q" || k === "escape" ? act("hide") : null;
  if (layer === "settings") return k === "q" || k === "escape" ? act("back") : null;
  if (HELP.has(k)) return LAYERS.includes(layer) ? act("help") : null;
  if (layer === "confirm") {
    if (k === "y") return act("yes");
    if (k === "n" || k === "q" || k === "escape") return act("no");
    return null;
  }
  if (layer === "launch") { // the Launch card (#59 D4): a row cursor over its repos
    if (NAV[k]) return when(f.hasRows, NAV[k]);
    if (k === "space" || k === "x") return when(f.hasRows, "toggle");
    if (k === "enter") return act("start");
    if (k === "q" || k === "escape") return act("close");
    return null;
  }
  if (layer === "move") {
    if (NAV[k]) return act(NAV[k]);
    if (k === "enter") return act("pick");
    if (k === "q" || k === "escape") return act("close");
    return null;
  }
  if (layer === "review") {
    if (k === "p" || k === "enter") return when(f.canPost, "ask");
    if (k === "q" || k === "escape") return act("back");
    if (NAV[k]) return act(NAV[k]);
    if (k === "r") return act("refresh");
    return null;
  }
  if (layer === "pr") {
    if (NAV[k]) return act(NAV[k]);
    if (k === "v") return when(f.hasFile, "viewed");
    if (k === "c") return act("checks");
    if (k === "p") return when(f.canPost, "post");
    if (k === "f") return act(f.pane ? "zoom" : "full"); // the pane copy: Herdr's pane zoom is its fullscreen
    if (k === "o") return when(f.url, "browser");
    if (k === "y") return when(f.url, "copy");
    if (k === "s") return when(f.canReview && !f.pane, "review");
    if (k === "n") return when(f.canNextReview && !f.pane, "nextReview"); // the Review chip's next (#103)
    if (k === "r") return act("refresh");
    if (k === "q" || k === "escape") return when(!f.pane, "close");
    return null;
  }
  if (layer === "prs") {
    if (NAV[k] || k === "enter") return when(f.hasRows, NAV[k] ?? "open");
    if (k === "o") return when(f.url, "browser");
    if (k === "y") return when(f.url, "copy");
    if (k === "s") return when(f.canReview, "review");
    if (k === "n") return when(f.canNextReview, "nextReview");
    if (k === "tab") return act("toggleView");
    if (k === "shift-tab") return act("prevView");
    if (k === "shift-p") return when(Boolean(f.nextProfile), "profile");
    if (k === ",") return act("settings");
    if (k === "r") return act("refresh");
    if (k === "q" || k === "escape") return act("close");
    if (/^[a-z]$/.test(k) && !RESERVED.includes(k)) return when(f.hasRows, "letter");
    return null;
  }
  if (layer === "findings") { // the Task panel's Findings table (#57 D2)
    if (NAV[k]) return when(f.hasFindings, NAV[k]);
    if (k === "x") return when(f.hasFindings, "select");
    if (k === "b") return when(f.canKickback, "kickback");
    if (k === "q" || k === "escape") return act("back");
    return null;
  }
  if (layer === "tasks" || layer === "task") {
    if (NAV[k]) return when(f.hasRows, NAV[k]);
    if (k === "enter") return layer === "task" ? when(f.hasFindings, "findings") : when(f.hasRows, "open"); // the Task panel (#57 D1)
    if (k === "h" || k === "left") return when(f.hasRows, "colPrev");
    if (k === "l" || k === "right") return when(f.hasRows, "colNext");
    if (k === "o") return when(f.hasRows, "space");
    if (k === "a") return when(f.canAdvance, "advance"); // the gates (#56 D10)
    if (k === "b") return when(f.canKickback, "kickback");
    if (k === "d") return when(f.canDiff, "diff"); // the review keys (#57 D3)
    if (k === "t") return f.canTour ? act("tour") : when(layer === "task" && f.hasTicket, "ticket");
    if (k === "v") return when(f.canBoard, "reviewers");
    if (k === "m") return when(layer === "task" && f.hasMove, "move"); // the card's move ask (#58 D3)
    if (k === "f") return act("filter");
    if (k === "n") return when(f.canNextReview, "nextReview");
    if (k === "tab") return act("toggleView");
    if (k === "shift-tab") return act("prevView");
    if (k === "q" || k === "escape") return act("close");
    return null;
  }
  if (layer === "board" || layer === "ticket") {
    if (NAV[k] || k === "enter") return when(f.hasRows, NAV[k] ?? "open");
    if (layer === "ticket" && k === "o" && f.hasTask) return act("space"); // the Task's space (D8)
    if (layer === "ticket" && k === "a") return when(f.hasTask && f.canAdvance, "advance"); // the gates (#56 D10)
    if (layer === "ticket" && k === "b") return when(f.hasTask && f.canKickback, "kickback");
    if (k === "h" || k === "left") return when(f.hasRows, "colPrev");
    if (k === "l" || k === "right") return when(f.hasRows, "colNext");
    if (k === "shift-h" || k === "shift-left") return when(f.canMove, "moveLeft");
    if (k === "shift-l" || k === "shift-right") return when(f.canMove, "moveRight");
    if (k === "o") return when(f.url, "browser");
    if (k === "y") return when(f.url, "copy");
    if (k === "s") return when(f.canLaunch, "launch");
    if (k === "n") return when(f.canNextReview, "nextReview");
    if (k === "tab") return act("toggleView");
    if (k === "shift-tab") return act("prevView");
    if (k === "shift-p") return when(Boolean(f.nextProfile), "profile");
    if (k === ",") return act("settings");
    if (k === "r") return act("refresh");
    if (k === "q" || k === "escape") return act("close");
    if (layer === "ticket") {
      if (k === "c") return when(f.canComment, "comment");
      if (k === "e") return when(f.canUpdate, "edit");
      if (k === "m") return when(f.canMove, "move");
    }
    return null;
  }
  return null;
}

/**
 * The copy's own keys (#60), before the layer's: an action, null (the key does nothing here), or undefined (the layer decides).
 * @param {string} layer @param {string} k @param {Record<string, any>} f
 * @returns {{ action: string } | null | undefined}
 */
function copyKey(layer, k, f) {
  if (layer === "help") return undefined;
  const copy = f.copy;
  if (k === "ctrl-x" && (copy === "tab" || copy === "pane")) return act("closeCopy");
  if (k === "shift-f" && (copy === "dialog" || copy === "pane")) return act("movePane");
  if (k === "f" && copy === "dialog" && !ownF(layer, f)) return act("fill");
  if (k === "escape" && TOP.has(layer) && (copy === "tab" || copy === "pane")) return null;
  return undefined;
}

/** The keystroke a hint's label stands for, where the label is not itself one. */
export const HINT_KEYS = { "j/k": "j", "g/G": "g", "h/l": "h", "H/L": "shift-h", P: "shift-p", "a letter": "a", "?": "?",
  "up/down": "down", "left/right": "left", "home/end": "home", "shift-left/right": "shift-left", esc: "escape" };
// The labels the legend uses with vim off. With it on, j/k, h/l, g/G, H/L and q say the same.
const PLAIN_LABELS = new Set(["up/down", "left/right", "home/end", "shift-left/right", "esc"]);

// Every hint each layer can show, in order: [label, what]. keyHints keeps the ones whose key does something.
const ALL = {
  board: [["up/down", "card"], ["left/right", "column"], ["home/end", "first / last"], ["shift-left/right", "move card"], ["esc", "close"],
    ["j/k", "card"], ["h/l", "column"], ["g/G", "first / last"], ["enter", "open"], ["H/L", "move card"],
    ["s", "launch"], ["o", "browser"], ["y", "copy URL"], ["n", "next review"], ["tab", "Tasks"], ["shift-tab", "Pull Requests"], ["P", "profile"], [",", "Settings"], ["r", "refresh"], ["q", "close"]],
  ticket: [["up/down", "card"], ["left/right", "column"], ["home/end", "first / last"], ["shift-left/right", "move card"], ["esc", "close"],
    ["j/k", "card"], ["h/l", "column"], ["g/G", "first / last"], ["enter", "open"], ["H/L", "move card"],
    ["c", "comment"], ["e", "edit title"], ["m", "move to"], ["a", "advance Task"], ["b", "kick back"], ["s", "launch"], ["o", "browser"], ["y", "copy URL"], ["n", "next review"],
    ["tab", "Tasks"], ["shift-tab", "Pull Requests"], ["P", "profile"], [",", "Settings"], ["r", "refresh"], ["q", "close"]],
  tasks: [["up/down", "card"], ["left/right", "column"], ["home/end", "first / last"], ["esc", "close"],
    ["j/k", "card"], ["h/l", "column"], ["g/G", "first / last"], ["enter", "open"], ["o", "go to space"], ["a", "advance"], ["b", "kick back"],
    ["d", "diff"], ["t", "tour"], ["v", "review board"], ["f", "Needs you"], ["n", "next review"], ["tab", "Pull Requests"], ["shift-tab", "Board"], ["q", "close"]],
  task: [["up/down", "card"], ["left/right", "column"], ["home/end", "first / last"], ["esc", "close panel"],
    ["j/k", "card"], ["h/l", "column"], ["g/G", "first / last"], ["enter", "findings"], ["o", "go to space"], ["a", "advance"], ["b", "kick back"],
    ["d", "diff"], ["t", "tour"], ["v", "review board"], ["m", "move card"], ["f", "Needs you"], ["n", "next review"], ["tab", "Pull Requests"], ["shift-tab", "Board"], ["q", "close panel"]],
  findings: [["up/down", "finding"], ["home/end", "first / last"], ["esc", "back"], ["j/k", "finding"], ["g/G", "first / last"], ["x", "select"],
    ["b", "kick back with them"], ["q", "back"]],
  move: [["up/down", "column"], ["esc", "close"], ["j/k", "column"], ["g/G", "first / last"], ["enter", "move here"], ["q", "close"]],
  launch: [["up/down", "repo"], ["home/end", "first / last"], ["esc", "close"], ["j/k", "repo"], ["g/G", "first / last"], ["space", "toggle"], ["x", "toggle"],
    ["enter", "launch"], ["q", "close"]],
  prs: [["up/down", "move"], ["home/end", "first / last"], ["esc", "close"], ["j/k", "move"], ["a letter", "open that row"], ["g/G", "first / last"], ["enter", "open"], ["s", "review"],
    ["o", "browser"], ["y", "copy URL"], ["n", "next review"], ["tab", "Board"], ["shift-tab", "Tasks"], ["P", "profile"], [",", "Settings"], ["r", "refresh"], ["q", "close"]],
  pr: [["up/down", "file"], ["home/end", "Overview / last file"], ["esc", "close"], ["j/k", "file"], ["g/G", "Overview / last file"], ["v", "viewed"], ["c", "checks"], ["p", "post review"],
    ["s", "review"], ["f", "fullscreen"], ["o", "browser"], ["y", "copy URL"], ["n", "next review"], ["r", "refetch"], ["q", "close"]],
  review: [["up/down", "file"], ["esc", "back"], ["p", "post"], ["enter", "post"], ["j/k", "file"], ["r", "refetch"], ["q", "back"]],
  confirm: [["esc", "no"], ["y", "yes"], ["n", "no"], ["q", "no"]],
  help: [["esc", "hide this list"], ["?", "hide this list"], ["q", "hide this list"]],
  settings: [["esc", "back"], ["q", "back"]],
};

// The few each layer's legend shows with vim off.
const CORE_PLAIN = {
  board: ["left/right", "up/down", "enter", "esc"],
  ticket: ["up/down", "enter", "esc"],
  tasks: ["left/right", "up/down", "enter", "esc"],
  task: ["up/down", "enter", "esc"],
  findings: ["up/down", "esc"],
  move: ["up/down", "enter", "esc"],
  launch: ["up/down", "space", "enter", "esc"],
  prs: ["up/down", "enter", "esc"],
  pr: ["up/down", "v", "p", "esc"],
  review: ["enter", "esc"],
  confirm: ["esc"],
  help: ["esc"],
  settings: ["esc"],
};

// The few each layer's legend shows with vim on.
const CORE = {
  board: ["h/l", "j/k", "enter", "s", "P", "q"],
  ticket: ["j/k", "c", "s", "m", "a", "b", "q"],
  tasks: ["h/l", "j/k", "enter", "o", "a", "b", "d", "t", "v", "f", "q"],
  task: ["j/k", "enter", "o", "a", "b", "d", "t", "v", "m", "q"],
  findings: ["j/k", "x", "b", "q"],
  move: ["j/k", "enter", "q"],
  launch: ["j/k", "space", "enter", "q"],
  prs: ["j/k", "a letter", "enter", "s", "n", "P", "q"],
  pr: ["j/k", "v", "p", "s", "q"],
  review: ["p", "q"],
  confirm: ["y", "n"],
  help: ["q"],
  settings: ["q"],
};

// The copy's own hints (#60) where its keys act: f and shift-f in the dialog, shift-f and ctrl-x in a pane, ctrl-x in a tab.
function copyHints(layer, facts = {}) {
  const f = facts ?? {}, out = [];
  if (copyKey(layer, "f", f)?.action === "fill") out.push(["f", f.filled ? "leave full screen" : "full screen"]);
  if (copyKey(layer, "shift-f", f)?.action === "movePane") out.push(["shift-f", f.copy === "pane" ? "to a dialog" : "to a pane"]);
  if (copyKey(layer, "ctrl-x", f)?.action === "closeCopy") out.push(["ctrl-x", "close"]);
  return out;
}

const works = (layer, label, facts) => keyAction(layer, HINT_KEYS[label] ?? label, facts) != null;

/**
 * Every key that does something in `layer` now: [label, what] pairs, plus "?" when it works there.
 * @param {string} layer
 * @param {Record<string, boolean>} [facts]
 * @returns {[string, string][]}
 */
export function keyHints(layer, facts = {}) {
  const vim = Boolean(facts?.vim);
  // The dialog's esc closes it at the top, so its hint stays with vim on too (#60).
  const keepEsc = facts?.copy === "dialog" && TOP.has(layer);
  // Where the dialog's f fills the window, the layer's own f hint (Needs you) is not what f does.
  const fills = copyKey(layer, "f", facts ?? {})?.action === "fill";
  const out = (ALL[layer] ?? []).filter(([label]) => (vim && !(keepEsc && label === "esc") ? !PLAIN_LABELS.has(label) : true) && works(layer, label, facts) && !(fills && label === "f"))
    .map(([label, what]) => (label === "P" && typeof facts?.nextProfile === "string" ? [label, facts.nextProfile]
      : layer === "ticket" && label === "o" && facts?.hasTask ? [label, "go to space"]
        : layer === "task" && label === "t" && !facts?.canTour ? [label, "open Ticket"] : [label, what]));
  out.push(...copyHints(layer, facts));
  // esc closes, so it goes last, as q does.
  out.sort((x, y) => (x[0] === "esc") - (y[0] === "esc"));
  if (layer !== "help" && works(layer, "?", facts)) out.push(["?", "all keys"]);
  return out;
}

/**
 * The legend's few keys for `layer`, then "?" when it works there.
 * @param {string} layer
 * @param {Record<string, boolean>} [facts]
 * @returns {[string, string][]}
 */
export function coreHints(layer, facts = {}) {
  const core = new Set([...((facts?.vim ? CORE : CORE_PLAIN)[layer] ?? []), ...copyHints(layer, facts).map(([label]) => label), ...(facts?.copy === "dialog" && TOP.has(layer) ? ["esc"] : [])]);
  const seen = new Set();
  const out = keyHints(layer, facts).filter(([label]) => core.has(label) && label !== "?" && !seen.has(label) && seen.add(label));
  if (layer !== "help" && works(layer, "?", facts)) out.push(["?", "all keys"]);
  return out;
}
