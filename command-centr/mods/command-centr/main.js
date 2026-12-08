// Command Centr: the Items of each ticket's Register (decisions.md in the vault), grouped by ticket
// and type, with the open questions and risks first. It follows the files as agents write them.
// The selected Item's Evidence shows on the right. s settles or reopens an Item: one row's Status
// and date, written only if the file is still what the list was built from. n adds an Item and x
// supersedes one, through the ask strip that replaces the footer. A 6px dot marks an Item that is
// new or changed since the user last selected it, and the Evidence pane shows what changed. t sends an
// agent one line about the Item: its Code and path, and what the user typed, never the row's content.
// / searches the Codes, sentences and Evidence links of the scope. ? lists every key.
// It reads every Root listed in roots.json (in the app folder), else one Root from shared state
// "command-centr.vault", else Vaultr's "vaultr.vault". , opens the Roots screen, which adds, renames
// and removes Roots and writes roots.json. Every copy opens without props.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, VirtualListScrollHandle, Scrollbar, v_virtual_list, TextView, InputState, Input } from "gpui-base";
import {
  props, theme, checking, nextCommand, shared, pickFolder, closeOverlay, watchFolder,
  readTextFile, writeTextFile, spaces, panes, focused, window as win, openOverlay, appHome, exec, settings,
  agents, hc,
} from "herdr";
import * as fs from "fs/promises";
import { parse, registerPlace, keepGood, nextCode } from "./register.js";
import {
  spaceTicket, spaceNames, inFocus, initialState, cycleStatus, toggleScope, toggleType, clearFilters, isFiltered, filtered,
  view, cursorStart, stepTicket, headerCount, toggleUnseen, setQuery, clearSearch, isSearched, TYPE_NAMES,
  spaceRoot, setRoots, shownRegisters, pickSel, restoreFrom, reusable, rootAt, saveLands, asksGit, gitRetryIn,
  spaceTie, tieLine, focusStep, noteOnRoots, walkLands,
} from "./scope.js";
import { makeSeen } from "./seen.js";
import { classify, makeIndex, locate, section, toMarkdown, parseLink, blocks, blockedLink } from "./evidence.js";
import { toggle, toggleable, localDate, addItem, supersede, supersedable, supersedeChoices } from "./actions.js";
import { line, targetPath, defaultTarget, targetGroups } from "./talk.js";
import { windowsHere, opener, driveForm } from "./platform.js";
import {
  parseRoots, pathKey, below, isAbsolute, registerIn, vaultOf, vaultGroups, planWalk, parentOf, localPath,
  firstRoots, addRoot, removeRoot, renameRoot, setRootField, setFallback, addRepo, removeRepo, detectLayout, writeRoots,
} from "./roots.js";

const VAULT = "command-centr.vault";
const VAULTR_VAULT = "vaultr.vault";
// Vaultr raises this number whenever its dialog closes. Herdr does not hand the keyboard back to a
// pane or dialog when a dialog over it closes, so Command Centr takes it back when this changes.
const VAULTR_CLOSED = "vaultr.closed";
const vaultrClosed = () => Number(shared(VAULTR_CLOSED)) || 0;
const REGISTER = "decisions.md";
const COALESCE = 300;       // ms: an agent's burst of writes is read once
const POLL = 10000;         // ms: when a vault is too big to watch, or no watch is left
const WATCHES = 63;         // Herdr watches at most 64 folders: one is the app folder's, for roots.json
const ROOTS = "roots.json";
const NARROW = 620;         // below this the list and the Evidence take turns
const CACHED = 20;          // Evidence notes kept read

// Sizes (patterns 8.2, 8.3, 6.4, 8.17, 8.7).
const HEAD_H = 40;
const ROW_H = 28;
const TICKET_H = 26;
const TYPE_H = 24;
const PROBLEM_H = 22;        // the line under an unreadable Register's heading
const FOOT_H = 28;
const SEARCH_H = 30;
const HELP_KEY_W = 92;      // the ? list's key column        // the search field (patterns 8.6, panes and side lists)
const PAD_X = 10;
const GAP = 8;
const LIST_MIN = 340;
const STATUS_W = 56;        // the Status chip's column, so sentences line up
const PAGE = 10;
const EV_PAD = 14;          // the Evidence pane's padding and gap between blocks
const EV_GAP = 10;
const BACK_H = 32;          // the narrow layout's "Back to the list" row
const HALF_PAGE = 6;
const MENU_W = 220;         // the row menu (patterns 8.13)
const MENU_ROW = 31;
const MENU_PAD = 5;
const EDGE = 8;             // the row menu stays this far inside the view
const FIELD_H = 36;         // the ask strip (patterns 7.5, 8.15, 8.16)
const ASK_BTN_H = 32;
const PICK_ROW = 31;
const PICK_MAX = 6;         // choices shown before the list scrolls
const CHANGE_LABEL_W = 56; // the change box's field names
const LONG = 25;            // words: a longer sentence turns the count t.working
const VIEW_LABEL_W = 120;   // the view control's Focused segment, truncated past this (E10)
const GIT_WAIT = 5000;      // ms: git rev-parse for a space folder's main checkout
const ROOTS_MIN = 300;      // the Roots screen's list (E11)
const FIELD_LABEL_W = 72;   // the Roots screen's field labels
const BTN_H = 26;           // buttons in the Roots screen's detail (patterns 8.16)

const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
const STATUS_LABEL = { all: "All", open: "Open", settled: "Settled", superseded: "Superseded" };
const TYPE_KEYS = ["Q", "R", "O", "D", "F"];
const ONE = { D: "Decision", Q: "Question", O: "Option", F: "Finding", R: "Risk" };
const ASK_TYPES = ["D", "Q", "O", "F", "R"]; // the order of the type step's buttons
// The legend: [key, what, action]. A click on a hint runs its action, as its key does. CORE is the
// footer line (E8), PANE_CORE the line while the Evidence pane has the keyboard.
const CORE = [["j/k", "move", "down"], ["/", "search", "search"], ["s", "settle", "settle"], ["x", "supersede", "supersede"], ["n", "new", "new"], ["t", "talk", "talk"], ["o", "open", "open"], ["a", "scope", "scope"], ["f", "filter", "filter"], [",", "roots", "roots"], ["?", "keys", "help"]];
// The Roots screen's line (E11). Its actions are the key they name.
const ROOTS_CORE = [["j/k", "move", "rk:j"], ["enter", "edit", "rk:enter"], ["n", "new", "rk:n"], ["x", "remove", "rk:x"], ["f2", "rename", "rk:f2"], ["p", "fallback", "rk:p"], ["o", "open file", "rk:o"], ["esc", "back", "rk:escape"], ["?", "keys", "help"]];
const PANE_CORE = [["j/k", "scroll", "scroll"], ["space", "page", "page"], ["tab", "back", "back"], ["s", "settle", "settle"], ["x", "supersede", "supersede"], ["n", "new", "new"], ["t", "talk", "talk"], ["o", "open", "open"], ["?", "keys", "help"]];
// The list "?" shows in place of the footer line: every key and mouse action, in four columns of groups.
const KEYS = [
  [["List", [["j / k", "down / up"], ["g / G", "first / last"], ["home / end", "first / last"], ["pageup/down", "10 rows"], ["ctrl-d / ctrl-u", "half a page"], ["[ / ]", "previous / next ticket"], ["enter / tab", "read the Evidence"]]],
   ["Evidence", [["j / k", "scroll"], ["(shift-)space", "page down (up)"], ["g / G", "top / bottom"], ["tab", "back to the list"]]]],
  [["Item", [["s", "settle or reopen"], ["x", "supersede"], ["n", "new Item"], ["t", "talk to an agent"], ["o", "open the Evidence"], ["m", "mark seen"], ["M", "mark all shown seen"]]],
   ["Show", [["/", "search Code, sentence, Evidence"], ["1 / 2", "this Root / every Root"], ["a", "this or all tickets"], ["f", "Status filter"], ["shift-q r o d f", "show or hide a type"], ["u", "unseen only"]]]],
  [["Search field", [["enter", "first match, to the list"], ["tab", "to the list"], ["esc", "clear, then to the list"]]],
   ["Asks", [["enter", "next, save or send"], ["d q o f r", "pick the type (n)"], ["j / k", "pick a choice"], ["tab", "pick the agent (t)"], ["esc", "back a step, then close"]]],
   ["Esc steps back", [["1", "close the menu or ask"], ["2", "leave the Evidence"], ["3", "clear the search"], ["4", "clear the filters"], ["5", "close Command Centr"]]]],
  [["Mouse", [["click row", "select it"], ["right-click row", "the row menu"], ["in the menu", "j / k, enter, s x t o m"], ["click chip", "toggle it"], ["click heading", "fold the ticket"], ["click hint", "what its key does"], ["click roots label", "the Roots screen"]]],
   ["Other", [["r", "reload"], [",", "the Roots screen"], ["q", "close"], ["?", "hide this list"]]]],
];
// The Roots screen's ? list.
const ROOT_KEYS = [
  [["Roots", [["j / k", "down / up"], ["g / G", "first / last"], ["enter / l", "the detail, or edit a field"], ["h / tab", "back to the list"]]]],
  [["Change", [["n", "new Root, or new repo"], ["x", "remove"], ["f2", "rename"], ["p", "make it the fallback"]]]],
  [["roots.json", [["o", "open it"], ["r", "read it again"]]], ["Other", [["?", "hide this list"], ["esc / q", "back to the Items"]]]],
  [["Mouse", [["click Root", "select it"], ["click field", "edit it"], ["right-click Root", "its menu"], ["click button", "what its key does"]]]],
];
const LOCKED = "Fix roots.json first (o opens it).";

const slash = (p) => String(p).replace(/\\/g, "/");
const clean = (p) => (p ? slash(String(p).trim()).replace(/\/+$/, "") : null);
const base = (p) => p.slice(p.lastIndexOf("/") + 1);
const stem = (p) => base(p).replace(/\.md$/i, "");
// localStorage, reached only inside seen.js's guards: a missing or failing one loses seen marks only.
const STORAGE = { getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v) };
// An agent as people know it: "Claude Code", else what it reported, else its address.
const agentName = (a) => a.program?.name || a.app || a.address;
const lastIndex = (list, fn) => { for (let i = list.length - 1; i >= 0; i--) if (fn(list[i])) return i; return -1; };

// The default browser for a URL. Call from handlers or tasks.
function openExternal(target) {
  const [cmd, args] = opener(win()?.platform, target);
  return exec(cmd, args).catch(() => {});
}

// WSL mode (Herdr 0.1.19): the window is Windows, this computer is Linux.
const wslMode = () => win()?.platform === "windows" && !windowsHere(win()?.platform, settings()?.wsl);
// A folder as Herdr's fs reads it: in WSL mode a /mnt/<drive>/ path in its drive form.
const readable = (p) => (p && wslMode() ? driveForm(p) : p);
const configured = () => readable(clean(shared(VAULT)) ?? clean(shared(VAULTR_VAULT)));

const rootsPath = () => `${slash(appHome()).replace(/\/+$/, "")}/${ROOTS}`;
// A Root's folder as Herdr's fs reads it: on Windows, WSL mode included, a /mnt/<drive>/ path in its
// drive form.
const rootFolder = (p) => (win()?.platform === "windows" ? driveForm(clean(p)) : clean(p));
const notGit = (p) => !p.includes("/.obsidian/") && !p.includes("/.git/");
// A folder Herdr's fs can list: on Windows, WSL mode included, a drive or \\server path only.
const listable = (p) => win()?.platform !== "windows" || /^[a-z]:/i.test(rootFolder(p) ?? "") || /^[\\/]{2}/.test(String(p));
// A new Root's name: its home folder's name, lowercased, as a Root name may be.
const defaultName = (docs) => base(slash(parentOf(docs))).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "home";
const layoutWords = (layout) => (layout === "repo" ? "by repo" : "flat");
// A watched path: Windows reports "\\?\C:\..." (patterns 9.5).
const watched = (p) => slash(p).replace(/^\/\/\?\//, "");

// The Roots to read (#93, #95): roots.json in the app folder, else one Root from the vault settings,
// its docs <vault>/docs when that folder exists. Once roots.json exists the settings are not read.
// -> { file, roots, fallback, banner, text, parsed, invalid }. roots: null when roots.json cannot be read
// or does not parse (keep the last good Roots), and then invalid is true. fallback: the Fallback root's
// name, or with no single one the first Root laid out by repo, for display only. banner: the file's
// problem. text and parsed: the file as read and parseRoots' answer, for the Roots screen's writes.
async function readRoots() {
  const path = rootsPath();
  let there = false;
  try { there = await fs.exists(path); } catch { there = false; }
  if (!there) {
    const vault = configured();
    if (!vault) return { file: false, roots: [], fallback: null, banner: null };
    let docs = vault;
    try { if (await fs.exists(`${vault}/docs`)) docs = `${vault}/docs`; } catch {}
    return { file: false, roots: [{ name: "vault", docs, vault, layout: "repo", fallback: true, repos: [] }], fallback: "vault", banner: null };
  }
  let r, text;
  try { text = (await readTextFile(path)) ?? ""; r = parseRoots(text); }
  catch (e) { return { file: true, invalid: true, roots: null, banner: { text: `Cannot read ${path}: ${e?.message ?? e}. Using the last good Roots.`, color: "blocked" } }; }
  if (!r.ok) {
    return { file: true, invalid: true, roots: null, banner: { text: `roots.json is not valid (line ${r.error.line}, column ${r.error.column}): ${r.error.message}. Using the last good Roots. Press , then o to open it.`, color: "blocked" } };
  }
  const stand = r.fallback ?? r.roots.find((x) => x.layout === "repo") ?? null;
  const banner = !r.fallback ? { text: `roots.json has ${r.problem}. The skill can't log outside a home. Press , to pick one.`, color: "blocked" }
    : r.newer ? { text: `roots.json is version ${r.version}; this Command Centr reads version 1 fields only.`, color: "working" } : null;
  const roots = r.roots.map((x) => ({ ...x, docs: rootFolder(x.docs), vault: rootFolder(x.vault) }));
  return { file: true, roots, fallback: stand?.name ?? null, banner, text, parsed: r, invalid: false };
}

// The keymap is the app's, so bind once per module load. Escape inside Command Centr steps back
// a layer instead of letting Herdr close the dialog. Tab moves between the list and the Evidence,
// and never reaches on_key_down. A context is one word: "Command Centr" does not parse.
let escapeBound = false;
function bindEscape(cx) {
  if (escapeBound) return;
  escapeBound = true;
  try {
    cx.bind_keys([
      { keystroke: "escape", action: "command-centr::Escape", context: "CommandCentr" },
      { keystroke: "tab", action: "command-centr::Tab", context: "CommandCentr" },
      // Herdr binds f2 to its tab rename: here it renames a Root (keys.md).
      { keystroke: "f2", action: "command-centr::Rename", context: "CommandCentr" },
      // A field of the ask strip: Escape steps back instead of reaching Herdr, tab stays put.
      { keystroke: "escape", action: "command-centr::Escape", context: "CommandCentr > Input" },
      { keystroke: "tab", action: "command-centr::Tab", context: "CommandCentr > Input" },
    ]);
  } catch (e) { console.log(`command-centr: escape and tab not bound: ${e?.message ?? e}`); }
}

export default class CommandCentr extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    // The list is lazy: Herdr interrupts a render that takes too long, and building every row of a
    // Register of 600 rows took that long (TF5). Only the rows on screen are built.
    this.listScroll = VirtualListScrollHandle.new();
    this.listH = 0;        // the list area's height in px, for the lazy list
    this.size = null;
    this.help = false;
    this.gen = 0;          // a new vault or a reload ends the tasks of the one before
    this.state = null;     // scope and filters, set once the Registers are read
    this.ticket = undefined;
    this.folded = new Set();
    this.sel = null;       // the item key the cursor is on
    this.pane = false;     // the Evidence pane has the keyboard (narrow: it shows instead of the list)
    this.evKey = null;     // the item the Evidence pane shows, so a new one starts at its top
    this.evScroll = ScrollHandle.new();
    this.evH = [];         // the pane's children's heights, measured (kept: a size that did not change reports nothing)
    this.noteVersion = 0;  // TextView ids change when a note is read again
    this.busy = new Set(); // item keys whose write is running
    this.note = null;      // a dim line in the footer: why s did nothing
    this.menu = null;      // the row menu: { key, x, y, at }
    this.menuFor = null;   // the row a right-click landed on, until the root places the menu
    this.after = null;     // where the cursor goes if a settled Item leaves the filtered list
    this.vaultrOpen = null; // Vaultr's close stamp when this copy opened it, until it closes
    this.reveal = null;    // an Item key to scroll into view once the next render lists it (a saved n or x)
    this.seen = makeSeen(STORAGE); // the copy of each Item last looked at, shared by every copy
    this.lastSel = null;   // { key, path, code } of the Item the cursor was on: marked seen when it leaves
    // The ask strip for n and x: { kind: "new" | "supersede", path, old, step, letter, by, at, error, saving }.
    // step: "type" | "pick" | "text" | "evidence". A refused save keeps its draft for the next n or x.
    // For t: { kind: "talk", path, reg, code, ticket, step: "talk", target, list, at, error, saving }:
    // target is the agent's address, list is true while the agent list has the keyboard.
    this.ask = null;
    this.draft = null;
    this.talkNote = null;  // the text the last Talk line put in the footer note (RF24)
    this.parked = null; // { ask, text, ev, talk }: an Items ask the Roots screen hid, back when it closes
    this.askText = InputState.new({ placeholder: "One sentence: what and why" });
    this.pickScroll = ScrollHandle.new();
    this.askEv = InputState.new({ placeholder: "[[note#Heading]], a link, or empty" });
    this.askText.on("change", (_e, cx) => { if (this.ask) this.ask.error = null; cx.notify(); });
    this.askText.on("submit", (_e, cx) => this.askNext(cx));
    this.askEv.on("submit", (_e, cx) => this.askNext(cx));
    this.askTalk = InputState.new({ placeholder: "What to ask, or leave it empty" });
    this.askTalk.on("change", (_e, cx) => { if (this.ask) this.ask.error = null; cx.notify(); });
    this.askTalk.on("submit", (_e, cx) => this.askNext(cx));
    this.talkScroll = ScrollHandle.new();
    // The Roots screen (E11): rs.at the Root's place in roots.json, rs.side the list or the detail,
    // rs.field the detail row. pending: what the shipped confirm asks before it is done.
    this.rootsOpen = false;
    this.rs = { at: 0, side: "list", field: 0 };
    this.rootsGood = null;   // { text, parsed } of the last roots.json that parsed
    this.rootsBusy = false;  // a write of roots.json is running
    this.repoFound = new Map(); // pathKey(repo) -> true | false | null (asking)
    this.pending = null;
    this.rootsScroll = ScrollHandle.new();
    this.detailScroll = ScrollHandle.new();
    this.askName = InputState.new({ placeholder: "lowercase letters, digits and -" });
    this.askName.on("change", (_e, cx) => { if (this.ask) this.ask.error = null; cx.notify(); });
    this.askName.on("submit", (_e, cx) => this.askNext(cx));
    // The search field (E4). typing: it has the keyboard, so letters are its text.
    this.search = InputState.new({ placeholder: "Search Items" });
    this.typing = false;
    this.search.on("change", (_e, cx) => { if (this.state) this.state = setQuery(this.state, this.search.value()); cx.notify(); });
    this.search.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.search.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.search.on("submit", (_e, cx) => this.searchEnter(cx));
    // The Roots and what was read from them. A group is the Roots of one vault folder: one walk, one
    // name index and one watch (#95).
    this.roots = null;       // readRoots' last answer
    this.rootList = [];      // the last good Roots, folders as Herdr's fs reads them
    this.fallbackName = null;
    this.groups = new Map(); // pathKey(vault) -> group
    this.registers = new Map(); // path -> Register (with root and group), or { path, ticket, repo, folder, root, group, error }
    this.cache = new Map();  // pathKey(note) -> { text, version } | { error }, the last CACHED read
    this.reading = new Set();
    this.writing = new Set(); // Register paths with a write running: one at a time each
    this.error = null;       // the one Root cannot be read
    this.banner = null;      // { text, color: "blocked" | "working" | "done", read?, write? }
    this.rootsBanner = null; // roots.json's problem
    this.missingBanner = null; // Roots whose docs folder is missing
    this.dismissed = null;   // the text of a missing-docs banner the user closed
    this.restore = null;     // { root, ticket, code } of the selection, while a roots.json change re-walks
    this.restoreAuto = null; // the row the cursor start gave while restore waits: restore still wins over it
    this.settingVault = undefined; // the vault setting read, while there is no roots.json
    // The view (#96): the focused space's Home root (null: none, so the Focused view is the Fallback root's),
    // and the main checkout of each local folder, from git: pathKey(folder) -> folder | null.
    this.spaceHome = null;
    this.spaceTie = null;   // the Home roots that tie for the focused space's repo: { repo, roots } (Q63)
    this.focusSeen = null;  // the last render's focus { space, ticket, home } (Q62)
    this.commonTops = new Map();
    this.topsFailed = new Map(); // pathKey(folder) -> when git failed to answer: asked again 30 s later
    this.asking = new Set();
    this.topsRetry = null;  // { at, timer }: the render that asks a failed folder's git again (F3)
    this.scopeRootsOf = null; // [rootList, fallbackName, the Roots with the fallback marked]
    this.loading = true;
    bindEscape(cx);
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") this.focusHome();
        else if (c === "reload") this.reload(cx);
        else if (c === "roots" || c === "vault") this.openRoots(cx);
        cx.notify();
      }
    });
    this.focusHome();
    if (props()?.overlay) cx.timer.after(600, () => this.focusHome());
    this.reload(cx, true, true);
    this.watchRoots(cx);
  }

  // Reads roots.json (else the settings), then walks the Roots. full: walk every Root again (r, a new
  // vault setting); else only those added or changed. fresh: a new vault, so the scope starts over.
  reload(cx, full = true, fresh = false) {
    cx.spawn(async (cx) => {
      const got = await readRoots();
      this.roots = got;
      this.settingVault = got.file ? undefined : configured();
      this.rootsBanner = got.banner;
      // A save's line gives way to a problem the file now has, and its done line to a change from
      // outside (a save sets rootsGood to the text it wrote, so its own re-read keeps the line).
      if (got.banner && this.banner?.roots) this.banner = null;
      else if (this.banner?.roots && this.banner.color === "done" && (got.text ?? null) !== (this.rootsGood?.text ?? null)) this.banner = null;
      if (got.roots) { this.rootList = got.roots; this.fallbackName = got.fallback; this.rootsGood = got.file ? { text: got.text, parsed: got.parsed } : null; }
      this.apply(cx, full, fresh);
      cx.notify();
    });
  }

  // Brings the groups in line with this.rootList.
  apply(cx, full, fresh) {
    const next = vaultGroups(this.rootList);
    const plan = planWalk(this.groups, next);
    const walk = full ? [...plan.walk, ...plan.keep] : plan.walk;
    // r and a new vault start over as before: the notes are read again and the last banner goes.
    if (full) { this.gen++; this.cache.clear(); this.commonTops.clear(); this.banner = null; this.dismissed = null; }
    if (fresh) { this.state = null; this.sel = null; this.ticket = undefined; this.restore = null; this.restoreAuto = null; }
    // A re-walked Register is a new row: the selection comes back by { root, ticket, code }, also
    // after a dropped group moved the cursor to the cursor start (RF4).
    const row = this.v?.items.find((r) => r.key === this.sel);
    if (!fresh) {
      const back = restoreFrom(row, { restore: this.restore, auto: this.restoreAuto, sel: this.sel });
      if (back !== this.restore) { this.restore = back; this.restoreAuto = null; }
    }
    for (const key of plan.drop) { this.stopGroup(this.groups.get(key)); this.groups.delete(key); this.dropRegisters(key); }
    for (const key of full ? [] : plan.keep) {
      const g = this.groups.get(key);
      g.roots = next.get(key).roots;
      for (const reg of this.registers.values()) {
        if (reg.group === key) reg.root = rootAt(g.roots, reg.path)?.name ?? reg.root;
      }
    }
    for (const key of walk) {
      const old = this.groups.get(key);
      if (old) this.stopGroup(old);
      const g = { ...next.get(key) };
      this.groups.set(key, g);
      this.startGroup(g, cx);
    }
    this.checkRoots();
  }

  stopGroup(g) {
    if (!g) return;
    g.dead = true;
    try { g.watch?.cancel(); } catch {}
    try { g.poll?.cancel(); } catch {}
  }

  dropRegisters(key) {
    for (const [p, reg] of this.registers) if (reg.group === key) this.registers.delete(p);
  }

  // Walks a group's vault and watches it from the start, so a Register written while the walk runs is
  // read again once it ends (RF10). Its Registers stay as they were until the walk ends.
  startGroup(g, cx) {
    Object.assign(g, { loading: true, error: null, missing: new Set(), index: makeIndex([]), pending: new Set(), flushing: null,
      watch: null, watching: false, poll: null, polling: false, dead: false, fresh: new Set() });
    const live = () => !g.dead;
    const watch = [...this.groups.values()].filter((x) => x.watching).length < WATCHES;
    // A change the watch saw is flushed after the walk: during it, it waits in g.pending.
    const later = (cx) => { if (live() && !g.loading && g.pending.size && !g.flushing) g.flushing = cx.timer.after(COALESCE, (cx) => { g.flushing = null; this.flush(g, live, cx); }); };
    if (watch) {
      g.watching = true;
      cx.spawn(async (cx) => {
        for (;;) {
          let changed;
          try { g.watch = watchFolder(g.vault); changed = (await g.watch).map(watched); }
          // A watch that fails during the walk: the walk's end starts polling (RF25).
          catch { const was = g.watching; g.watching = false; if (was && live() && !g.loading) this.startPolling(g, cx); return; }
          if (!live() || !g.watching) { g.watching = false; return; }
          changed = changed.filter(notGit);
          if (!changed.length) continue;
          for (const p of changed) g.pending.add(p);
          later(cx);
        }
      });
    }
    cx.spawn(async (cx) => {
      try {
        await this.walk(g, live);
      } catch (e) {
        if (!live()) return;
        g.loading = false;
        g.error = `Cannot read ${g.vault}: ${e?.message ?? e}`;
        g.watching = false;
        try { g.watch?.cancel(); } catch {}
        this.dropRegisters(g.key);
        this.checkRoots();
        cx.notify();
        return;
      }
      if (!live()) return;
      g.loading = false;
      this.checkRoots();
      cx.notify();
      if (!g.watching) { this.startPolling(g, cx); return; }
      later(cx);
    });
  }

  // roots.json: the app folder's watch, filtered to the file (Herdr cannot watch one file). A change
  // re-reads it and walks only the Roots it added or changed.
  watchRoots(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        let changed;
        try { this.rootsWatch = watchFolder(appHome()); changed = await this.rootsWatch; }
        catch { this.rootsPolling = true; this.resumeRootsPoll(cx); return; }
        const file = pathKey(rootsPath()), home = pathKey(appHome());
        if (!changed.some((p) => { const k = pathKey(p); return k === file || k === home; })) continue;
        if (!this.rootsFlush) this.rootsFlush = cx.timer.after(COALESCE, (cx) => { this.rootsFlush = null; this.reload(cx, false); });
      }
    });
  }

  // No watch for the app folder: roots.json is read every 10 s while the window shows.
  resumeRootsPoll(cx) {
    this.rootsPoll = cx.timer.every(POLL, (cx) => {
      if (!win()?.visible) { try { this.rootsPoll?.cancel(); } catch {} this.rootsPoll = null; return; }
      this.reload(cx, false);
    });
  }

  // Which Roots cannot be read, after a walk or a roots.json change: the one Root's error, else the
  // missing-docs banner.
  checkRoots() {
    const missing = this.missingRoots();
    const one = this.rootList.length === 1 ? this.rootList[0] : null;
    const g = one && this.groups.get(pathKey(one.vault));
    this.error = one && missing.length ? g?.error ?? `Cannot read ${one.docs}: the docs folder is not found` : null;
    const n = this.rootList.length;
    let text = null;
    if (n > 1 && missing.length && missing.length < n) {
      text = missing.length === 1 ? `${missing[0].name}: docs folder not found. Press , to fix it.`
        : `${missing.length} Roots' docs folders not found: ${missing.map((r) => r.name).join(", ")}. Press , to fix them.`;
    }
    this.missingBanner = text && text !== this.dismissed ? { text, color: "working" } : null;
  }

  // The Roots read whose docs folder is missing or whose vault cannot be read. A Root still walking
  // is not counted.
  missingRoots() {
    return this.rootList.filter((r) => {
      const g = this.groups.get(pathKey(r.vault));
      return g && !g.loading && (g.error || g.missing.has(pathKey(r.docs)));
    });
  }

  rootOf(name) { return this.rootList.find((r) => r.name === name) ?? null; }
  groupOf(reg) { return this.groups.get(reg?.group) ?? null; }
  // Commands that need Registers: there are Roots, and the one Root is readable.
  ready() { return this.rootList.length > 0 && !this.error; }

  // Every decisions.md the group's Roots hold by their layout, read, and the name index of every file
  // below the vault.
  async walk(g, live) {
    const vault = g.vault;
    const files = [];
    const dirs = new Set([""]);
    const walk = async (dir) => {
      for (const e of await fs.readdir(dir ? `${vault}/${dir}` : vault, { withFileTypes: true })) {
        if (e.name.startsWith(".") || e.name === "node_modules") continue;
        const path = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory()) { dirs.add(path.toLowerCase()); await walk(path); continue; }
        files.push(path);
      }
    };
    await walk("");
    if (!live()) return;
    const docs = g.roots.map((r) => ({ r, at: below(r.docs, vault)?.toLowerCase() ?? null }));
    g.missing = new Set(docs.filter(({ at }) => at == null || !dirs.has(at)).map(({ r }) => pathKey(r.docs)));
    const found = [];
    for (const f of files) {
      if (base(f) !== REGISTER) continue;
      const lower = f.toLowerCase();
      for (const { r, at } of docs) {
        const rest = at == null ? null : at === "" ? f : lower.startsWith(`${at}/`) ? f.slice(at.length + 1) : null;
        if (rest != null && registerIn(rest, r.layout)) { found.push([`${vault}/${f}`, r]); break; }
      }
    }
    const next = await Promise.all(found.map(async ([path, r]) => {
      const place = { root: r.name, group: g.key, layout: r.layout };
      return [path, this.placed(keepGood(this.registers.get(path), await this.read(path, place)), place)];
    }));
    if (!live()) return;
    // A Register read again while the walk ran (a save) keeps that newer read (RF25).
    const lands = walkLands(next, this.registers, g.fresh);
    this.dropRegisters(g.key);
    g.fresh.clear();
    // A rename while the walk ran changed g.roots, not the Roots it started with (RF12).
    for (const [path, reg] of lands) this.registers.set(path, Object.assign(reg, { root: rootAt(g.roots, path)?.name ?? reg.root }));
    g.index = makeIndex(files);
    this.baseline(g);
    this.showReadErrors();
  }

  // A Register read again while its group walks: the walk's end keeps this read (RF25).
  freshen(path) {
    const g = this.groups.get(this.registers.get(path)?.group);
    if (g?.loading) g.fresh.add(path);
  }

  // A Register with its Root's name, group and layout.
  placed(reg, place) {
    if (reg) Object.assign(reg, place);
    return reg;
  }

  // Where a known Register is: { root, group, layout }.
  placeOf(path) {
    const reg = this.registers.get(path);
    return { root: reg?.root ?? null, group: reg?.group ?? null, layout: reg?.layout ?? "repo" };
  }

  // A save's result: the text written, or read again after a refusal (null: the file is gone). Only
  // while the Register is still listed in a live group: a Root removed during the write keeps it gone (RF1).
  landSave(path, text) {
    const reg = this.registers.get(path);
    if (!saveLands(reg, this.groups)) return;
    this.freshen(path);
    if (text == null) this.registers.delete(path);
    else if (text !== reg.text) this.registers.set(path, this.reparse(path, text));
  }

  // A Register's new text, parsed in its Root's layout.
  reparse(path, text) {
    const place = this.placeOf(path);
    return { ...parse(text, path, place.layout), text, ...place };
  }

  // One Register, or null when the file is gone. Keeps the old object when the text is the same.
  // A failed read gives an error entry: callers pass it through keepGood.
  async read(path, place = this.placeOf(path)) {
    try {
      const text = await readTextFile(path);
      if (text == null) return null;
      const old = this.registers.get(path);
      if (reusable(old, text, place.layout)) return old;
      return { ...parse(text, path, place.layout), text, ...place };
    } catch (e) {
      const at = registerPlace(path, place.layout) ?? { ticket: "", repo: "", folder: "" };
      const msg = String(e?.message ?? e);
      return { path, ...at, ...place, error: /MiB|too large|too big/i.test(msg) ? "decisions.md is over 1 MiB. Command Centr reads up to 1 MiB." : msg };
    }
  }

  // The first run stores every Item as seen, so dots mark later changes only. After it, a Register
  // that appears shows all its Items as new. The first run waits for every Root's walk: g is the group
  // whose walk just ended, so a Root read later does not show as new.
  baseline(g = null) {
    if ([...this.groups.values()].some((x) => x !== g && x.loading)) return;
    this.seen.baseline(this.registers.values());
  }

  // Is the Item new or changed since the user last looked? reg is the Register it is in.
  unseen(reg, item) { return this.seen.state(reg.path, item).kind !== "seen"; }

  // Stores the Items with these Codes, as the Register now has them, as seen.
  markCodes(path, codes) {
    const reg = this.registers.get(path);
    if (!reg?.items) return;
    this.seen.mark(path, reg.items.filter((i) => i.ok && codes.includes(i.code)));
  }

  // m: the selected Item (or key's). M: every shown Item.
  markSeen(cx, key = this.sel) {
    const row = this.v.items.find((r) => r.key === key);
    if (row) this.seen.mark(row.reg.path, [row.item]);
    cx.notify();
  }

  markShown(cx) {
    const by = new Map();
    for (const r of this.v.items) { if (!by.has(r.reg.path)) by.set(r.reg.path, []); by.get(r.reg.path).push(r.item); }
    for (const [path, items] of by) this.seen.mark(path, items);
    cx.notify();
  }

  // The cursor left the Item it was on: store it as seen, as it is now.
  leave() {
    const last = this.lastSel;
    if (!last || last.key === this.sel) return;
    this.lastSel = null;
    this.markCodes(last.path, [last.code]);
  }

  // A write's banner stays until a successful write or its ✕.
  showReadErrors() {
    if (this.banner?.write) return;
    // A Register that failed to read again keeps its last good Items (stale) and shows the error.
    const bad = [...this.registers.values()].find((r) => r.error || r.stale);
    if (bad) this.banner = { text: `Cannot read decisions.md in ${bad.ticket}: ${bad.error ?? bad.stale}`, color: "blocked", read: true };
    else if (this.banner?.read) this.banner = null;
  }

  // The paths a group's watch reported in the last 300 ms.
  flush(g, live, cx) {
    const changed = [...g.pending];
    g.pending.clear();
    // A changed note is read again when its Item is next shown.
    for (const p of changed) this.cache.delete(pathKey(p));
    const known = (p) => g.index.lower.has((below(p, g.vault) ?? p).toLowerCase());
    const notes = changed.filter((p) => /\.md$/i.test(p) && base(p) !== REGISTER);
    // A new Register or note, a folder created, moved or removed, or "everything": walk again.
    let rewalk = changed.some((p) => pathKey(p) === g.key || (base(p) === REGISTER && !this.registers.has(p)) || !base(p).includes("."))
      || notes.some((p) => !known(p));
    cx.spawn(async (cx) => {
      // A removed note: the watch cannot tell it from a changed one.
      if (!rewalk) for (const p of notes) { try { if (!(await fs.exists(p))) rewalk = true; } catch {} }
      if (!live()) return;
      if (rewalk) {
        try { await this.walk(g, live); } catch (e) { if (live()) { g.error = `Cannot read ${g.vault}: ${e?.message ?? e}`; this.dropRegisters(g.key); } }
        if (live()) this.checkRoots();
      } else {
        await this.reread(changed.filter((p) => this.registers.has(p)), live);
      }
      if (live()) cx.notify();
    });
  }

  async reread(paths, live) {
    const results = await Promise.all(paths.map(async (p) => [p, keepGood(this.registers.get(p), await this.read(p))]));
    if (!live()) return;
    for (const [p] of results) this.freshen(p);
    for (const [p, reg] of results) { if (reg) this.registers.set(p, this.placed(reg, this.placeOf(p))); else this.registers.delete(p); }
    this.baseline();
    this.showReadErrors();
  }

  // Linux will not watch more than 4096 folders, and Herdr no more than 64: re-read the group's known
  // Registers every 10 s while the window shows. r walks the vault again for new ones.
  startPolling(g, cx) {
    this.banner = { text: `${g.vault} is too big to watch. Command Centr checks every 10 seconds.`, color: "working" };
    g.polling = true;
    this.resumePoll(g, cx);
    cx.notify();
  }

  resumePoll(g, cx) {
    g.poll = cx.timer.every(POLL, (cx) => {
      if (g.dead) return;
      if (!win()?.visible) { try { g.poll?.cancel(); } catch {} g.poll = null; return; }
      const live = () => !g.dead;
      cx.spawn(async (cx) => {
        await this.reread([...this.registers.values()].filter((r) => r.group === g.key).map((r) => r.path), live);
        if (live()) cx.notify();
      });
    });
  }

  // --- The Roots screen (E11, #97): a layer under the header that lists roots.json's Roots and
  // changes them. Every change is one guarded write of the whole file (patterns 3.11). ---

  // , v, the footer's Root label and the palette's "Command Centr: Roots".
  openRoots(cx) {
    // An Items ask and its draft wait until the screen closes (RF21). The Talk line goes (TF2).
    const a = this.ask;
    if (a && a.kind !== "name" && a.kind !== "confirm" && !a.saving) {
      this.parked = { ask: a, text: this.askText.value(), ev: this.askEv.value(), talk: this.askTalk.value() };
      this.ask = null;
    } else if (a && a.kind !== "name") this.ask = null;
    if (this.banner?.talk) this.banner = null;
    this.note = noteOnRoots(this.note, this.talkNote);
    this.talkNote = null;
    this.rootsOpen = true;
    this.help = false;
    this.menu = null;
    this.pane = false;
    this.rs.side = "list";
    this.focusHome();
    cx.notify();
  }

  // escape or q: back to the Items, with their selection as it was.
  closeRoots(cx) {
    this.rootsOpen = false;
    this.help = false;
    this.pending = null;
    if (this.ask?.kind === "name" || this.ask?.kind === "confirm") this.ask = null;
    if (this.menu && String(this.menu.key).startsWith("root:")) this.menu = null;
    const p = this.parked;
    this.parked = null;
    if (p && !this.ask) {
      this.ask = p.ask;
      this.askText.set_value(p.text);
      this.askEv.set_value(p.ev);
      this.askTalk.set_value(p.talk);
    }
    this.focusHome();
    cx.notify();
  }

  // The Roots the screen lists, in file order: { index, name, root, error, raw, setting }. root: the Root
  // as read, defaults filled in, or null when it is skipped with error. raw: its entry in the file. With
  // no file, the one Root from the old vault setting (setting: true). An invalid file shows the last
  // good copy, read-only.
  screenEntries() {
    if (!this.roots) return [];
    if (!this.roots.file) return this.rootList.map((r, index) => ({ index, name: r.name, root: r, error: null, raw: r, setting: true }));
    const good = this.rootsGood?.parsed;
    if (!good) return [];
    return good.data.roots.map((raw, index) => {
      const root = good.roots.find((r) => r.index === index) ?? null;
      const error = root ? null : good.errors.find((e) => e.index === index)?.message ?? "not read";
      const name = typeof raw?.name === "string" && raw.name ? raw.name : `Root ${index + 1}`;
      return { index, name, root, error, raw: raw && typeof raw === "object" ? raw : {}, setting: false };
    });
  }

  selectedEntry() { return this.screenEntries()[this.rs.at] ?? null; }

  // A Root's field as the screen shows it: as read, else as written.
  field(e, key) { return e?.root?.[key] ?? e?.raw?.[key] ?? null; }

  // ok, error (it does not read), missing (its docs folder is not there) or far (Herdr cannot list it).
  entryState(e, missing) {
    if (e.error) return "error";
    if (!listable(e.root.docs)) return "far";
    return missing.has(e.name) ? "missing" : "ok";
  }

  countIn(name) {
    let n = 0;
    for (const r of this.registers.values()) if (r.root === name && !r.error) n++;
    return n;
  }

  // The detail's rows, top to bottom: the fields, then a flat Root's Covered repos.
  detailRows(e) {
    if (!e) return [];
    const layout = this.field(e, "layout") ?? "flat";
    const rows = ["name", "docs", "vault", "home", "layout", "fallback"].map((id) => ({ id }));
    if (layout === "flat") {
      const repos = Array.isArray(e.raw.repos) ? e.raw.repos : [];
      repos.forEach((path, at) => rows.push({ id: "repo", at, path: String(path) }));
    }
    return rows;
  }

  // Edits need a roots.json that parses, or none yet, and no write running. false: the footer says why.
  editable(cx) {
    if (!this.roots) return false;
    if (this.roots.invalid) { this.note = LOCKED; cx.notify(); return false; }
    if (this.rootsBusy) { this.note = "A save to roots.json is still running."; cx.notify(); return false; }
    return true;
  }

  // One write of roots.json: change(data) on the file as the screen was built from it, written only if
  // the file is still that text. With no file yet, the first save writes the old vault setting as the
  // Fallback root plus the change (Q51). -> the change's error, or null once the write started.
  // then: { note, select } on a save: the line to show, and the Root to select (its index).
  saveRoots(change, key, cx, then = {}) {
    if (!this.editable(cx)) return LOCKED;
    const file = this.roots.file;
    if (file && !this.rootsGood) return LOCKED;
    const snapshot = file ? this.rootsGood.text : null;
    const old = file ? null : this.rootList[0] ?? null;
    const data = file ? this.rootsGood.parsed.data : firstRoots(old ? rootFolder(old.vault) : null, old ? rootFolder(old.docs) : null);
    const got = change(data);
    if (!got.ok) { this.note = got.error; cx.notify(); return got.error; }
    this.rootsBusy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try { r = await writeRoots({ path: rootsPath(), snapshot, data: got.data, key, read: readTextFile, write: writeTextFile }); }
      catch (e) { r = { kind: "failed", message: `Could not write roots.json: ${e?.message ?? e}` }; }
      this.rootsBusy = false;
      if (r.kind === "saved") {
        // The next save's expected is the text this one wrote, before the re-read below lands (RF15).
        const parsed = parseRoots(r.text);
        if (parsed.ok) this.rootsGood = { text: r.text, parsed };
        const made = file ? null : `Created roots.json with ${old ? rootFolder(old.vault) : parseRoots(r.text).fallback?.name ?? "it"} as your fallback Root.`;
        const text = [made, then.note].filter(Boolean).join(" ");
        if (text) this.banner = { text, color: "done", roots: true };
        else if (this.banner?.roots) this.banner = null;
        if (then.select != null) { this.rs.at = then.select; this.rs.field = 0; }
      } else this.banner = { text: r.message, color: "blocked", roots: true };
      // Read again, by the watch too: the selection stays by its place in the file.
      this.reload(cx, false);
      cx.notify();
    });
    return null;
  }

  // The system's folder picker, as a folder Herdr's fs reads (drive form on Windows). null on cancel.
  async pick(prompt, cx) {
    let dir = null;
    try { dir = await pickFolder({ prompt }); } catch (e) { this.note = `No folder picker: ${e?.message ?? e}`; cx.notify(); return null; }
    return dir ? rootFolder(dir) : null;
  }

  // The decisions.md files below a folder, two folders deep at most, for its layout.
  async registerFiles(dir) {
    const out = [];
    const read = async (rel, depth) => {
      let list;
      try { list = await fs.readdir(rel ? `${dir}/${rel}` : dir, { withFileTypes: true }); } catch { return; }
      for (const e of list) {
        if (e.name.startsWith(".") || e.name === "node_modules") continue;
        const p = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) { if (depth < 2) await read(p, depth + 1); }
        else if (e.name === REGISTER) out.push(p);
      }
    };
    await read("", 0);
    return out;
  }

  // n in the list: pick the docs folder, then name the Root. Its layout comes from what it holds.
  addRootFlow(cx) {
    if (!this.editable(cx)) return;
    cx.spawn(async (cx) => {
      const docs = await this.pick("Choose the docs folder", cx);
      if (!docs) return;
      const layout = detectLayout(await this.registerFiles(docs));
      this.openName({ purpose: "add", docs, layout }, defaultName(docs), cx);
      cx.notify();
    });
  }

  // f2, enter on Name: the name prompt, prefilled.
  renameSelected(cx) {
    const e = this.selectedEntry();
    if (!e || !this.editable(cx)) return;
    this.openName({ purpose: "rename", index: e.index, from: e.name }, e.setting || e.root ? e.name : "", cx);
  }

  // The name prompt, in the ask strip's place (patterns 7.5).
  openName(what, value, cx) {
    this.askName.set_value(value);
    this.ask = { kind: "name", step: "name", ...what, error: null, saving: false };
    this.menu = null;
    this.help = false;
    this.note = null;
    this.focusHome();
    cx.notify();
  }

  saveName(cx) {
    const a = this.ask;
    const name = this.askName.value().trim();
    const err = a.purpose === "add"
      ? this.saveRoots((d) => addRoot(d, { name, docs: a.docs, layout: a.layout }), "n", cx,
        { note: `Added ${name}, laid out ${layoutWords(a.layout)}.`, select: this.screenEntries().length })
      : this.saveRoots((d) => renameRoot(d, a.index, name), "f2", cx, { note: name === a.from ? null : `Renamed ${a.from} to ${name}.` });
    if (err) { a.error = err; this.note = null; cx.notify(); return; }
    this.closeAsk(cx);
  }

  // enter on a field: Name renames, Docs, Vault and Home pick a folder, Layout switches, Fallback makes it so.
  editField(e, row, cx) {
    if (!e || !row) return;
    if (row.id === "name") this.renameSelected(cx);
    else if (row.id === "docs" || row.id === "vault" || row.id === "home") this.pickField(e, row.id, cx);
    else if (row.id === "layout") this.toggleLayout(e, cx);
    else if (row.id === "fallback") this.makeFallback(e, cx);
  }

  pickField(e, field, cx) {
    if (!this.editable(cx)) return;
    const prompt = field === "docs" ? "Choose the docs folder" : field === "vault" ? "Choose the Obsidian vault folder" : "Choose the home repo's folder";
    cx.spawn(async (cx) => {
      const dir = await this.pick(prompt, cx);
      if (!dir) return;
      this.saveRoots((d) => setRootField(d, e.index, field, dir), "enter", cx, { note: `${e.name}: ${field} is ${dir}.` });
    });
  }

  // Layout: flat <-> by repo, after a confirm when the Root holds Registers, since they stop showing.
  toggleLayout(e, cx) {
    if (!this.editable(cx)) return;
    const now = this.field(e, "layout") ?? "flat";
    const to = now === "repo" ? "flat" : "repo";
    const n = this.countIn(e.name);
    if (!n) { this.saveRoots((d) => setRootField(d, e.index, "layout", to), "enter", cx, { note: `${e.name} is laid out ${layoutWords(to)}.` }); return; }
    this.confirm({ kind: "layout", index: e.index, name: e.name, to },
      `${e.name} holds ${n} ${n === 1 ? "Register" : "Registers"} laid out ${layoutWords(now)}. Switch to ${layoutWords(to)}?`,
      "They will stop showing until they move.", cx);
  }

  // p: the selected Root becomes the one fallback.
  makeFallback(e, cx) {
    if (!e || !this.editable(cx)) return;
    // The one fallback already. With two marked, p on either clears the other.
    const single = !this.roots.file || !this.rootsGood?.parsed.problem;
    if (this.field(e, "fallback") === true && single) { this.note = `${e.name} is the fallback already.`; cx.notify(); return; }
    if (e.error) { this.note = `Fix ${e.name} first: ${e.error}.`; cx.notify(); return; }
    this.saveRoots((d) => setFallback(d, e.index), "p", cx, { note: `${e.name} is your fallback Root.` });
  }

  // x on a Root: the shipped confirm first. The Fallback root stays.
  askRemove(e, cx) {
    if (!e || !this.editable(cx)) return;
    if (this.field(e, "fallback") === true) { this.note = "Make another Root the fallback first."; cx.notify(); return; }
    this.confirm({ kind: "remove", index: e.index, name: e.name }, `Remove the Root ${e.name}?`,
      "Its folder and Registers stay on disk. Command Centr and the skill stop reading them.", cx);
  }

  // x on a repo: no ask, since one pick adds it back and nothing is deleted.
  removeRepoAt(e, at, cx) {
    const path = e.raw.repos?.[at];
    const err = this.saveRoots((d) => removeRepo(d, e.index, at), "x", cx, { note: `${e.name} no longer covers ${path}.` });
    if (!err) this.rs.field = Math.max(0, this.rs.field - (at === (e.raw.repos?.length ?? 1) - 1 ? 1 : 0));
  }

  // The confirm, in the ask strip's place with the shipped confirm's look (patterns 7.4, 8.12). The
  // shipped confirm dialog is not used: closed by Cancel or Esc it tells Command Centr nothing, so the
  // keyboard never came back to it.
  confirm(pending, title, detail, cx) {
    this.pending = pending;
    this.ask = { kind: "confirm", step: "confirm", title, detail, error: null, saving: false };
    this.menu = null;
    this.help = false;
    this.note = null;
    this.focusHome();
    cx.notify();
  }

  // y or enter on the confirm.
  confirmed(cx) {
    const p = this.pending;
    this.pending = null;
    if (this.ask?.kind === "confirm") this.closeAsk(cx);
    if (!p) return;
    const e = this.screenEntries()[p.index];
    if (!e || e.name !== p.name) {
      this.note = `roots.json changed on disk. Your change was not saved. Press ${p.kind === "layout" ? "enter" : "x"} again.`;
      cx.notify();
      return;
    }
    if (p.kind === "remove") {
      this.saveRoots((d) => removeRoot(d, p.index), "x", cx, { note: `Removed ${p.name}. Its folder stays on disk.`, select: Math.max(0, p.index - 1) });
    } else if (p.kind === "layout") {
      this.saveRoots((d) => setRootField(d, p.index, "layout", p.to), "enter", cx, { note: `${p.name} is laid out ${layoutWords(p.to)}.` });
    }
  }

  // n in the detail: pick a repo folder. A worktree is stored as its main checkout, so every worktree of
  // the repo matches (D8).
  addRepoFlow(e, cx) {
    if (!e || !this.editable(cx)) return;
    if ((this.field(e, "layout") ?? "flat") !== "flat") { this.note = "A Root laid out by repo covers no repos. Switch Layout to flat first."; cx.notify(); return; }
    cx.spawn(async (cx) => {
      const dir = await this.pick(`Choose a repo ${e.name} covers`, cx);
      if (!dir) return;
      const at = await this.mainCheckout(dir);
      const note = at.worktree ? `Stored ${at.path}, the main checkout of the worktree you picked.`
        : pathKey(at.path) !== pathKey(dir) ? `Stored ${at.path}, the top of the repo you picked.` : `${e.name} covers ${at.path}.`;
      this.saveRoots((d) => addRepo(d, e.index, at.path), "n", cx, { note });
      cx.notify();
    });
  }

  // A folder's repo: { path: its main checkout, worktree } from git, or the folder itself when git
  // cannot say. In WSL mode git is Linux's, so it reads the /mnt/<drive>/ form.
  async mainCheckout(dir) {
    const arg = wslMode() ? localPath(dir, "wsl") : dir;
    try {
      const r = await exec("git", ["-C", arg, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], { timeout: GIT_WAIT });
      const [top, common] = r?.code === 0 ? r.stdout.split(/\r?\n/).map((x) => x.trim()) : [];
      if (!top || !common) return { path: dir, worktree: false };
      const main = rootFolder(parentOf(common));
      return { path: main, worktree: pathKey(main) !== pathKey(top) };
    } catch { return { path: dir, worktree: false }; }
  }

  // o: roots.json in the system's default app.
  openRootsFile(cx) {
    const path = rootsPath();
    cx.spawn(async (cx) => {
      let ok = false;
      try { ok = await fs.exists(path); } catch { ok = false; }
      if (!ok) { this.note = "No roots.json yet. Your first change creates it."; cx.notify(); return; }
      openExternal(win()?.platform === "windows" ? path.replace(/\//g, "\\") : path);
    });
  }

  // Which Covered repos are gone, asked once per path while the screen shows (r asks again). A path
  // Herdr cannot list is not asked.
  checkRepos(cx) {
    if (checking()) return;
    for (const e of this.screenEntries()) {
      for (const p of Array.isArray(e.raw.repos) ? e.raw.repos : []) {
        if (typeof p !== "string" || !isAbsolute(p)) continue;
        const k = pathKey(p);
        if (this.repoFound.has(k) || !listable(p)) continue;
        this.repoFound.set(k, null);
        cx.spawn(async (cx) => {
          let ok = true;
          try { ok = await fs.exists(rootFolder(p)); } catch { ok = true; }
          this.repoFound.set(k, ok);
          cx.notify();
        });
      }
    }
  }

  // Keys while the Roots screen shows and no prompt or menu is open. false: not a Roots key.
  rootsKey(k, lower, shifted, cx) {
    const list = this.screenEntries();
    const e = list[this.rs.at] ?? null;
    const detail = this.rs.side === "detail" && e;
    const rows = this.detailRows(e);
    const move = (by) => {
      if (detail) { this.rs.field = Math.max(0, Math.min(rows.length - 1, this.rs.field + by)); return; }
      this.rs.at = Math.max(0, Math.min(list.length - 1, this.rs.at + by));
      this.rs.field = 0;
      this.rootsScroll.scroll_to_item(this.rs.at);
    };
    if (k === "?" || (shifted && lower === "/")) this.help = !this.help;
    else if (k === "escape" || (lower === "q" && !shifted)) this.closeRoots(cx);
    else if (lower === "j" || k === "down") move(1);
    else if (lower === "k" || k === "up") move(-1);
    else if ((lower === "g" && shifted) || k === "end") move(Infinity);
    else if (lower === "g" || k === "home") move(-Infinity);
    else if (k === "enter" || k === "right" || (lower === "l" && !shifted)) {
      if (!detail) { if (e) { this.rs.side = "detail"; this.rs.field = 0; } }
      else if (k === "enter") this.editField(e, rows[this.rs.field], cx);
    } else if (k === "left" || (lower === "h" && !shifted)) this.rs.side = "list";
    else if (k === "f2") this.renameSelected(cx);
    else if (lower === "n" && !shifted) { if (detail) this.addRepoFlow(e, cx); else this.addRootFlow(cx); }
    else if (lower === "x" && !shifted) {
      const row = detail ? rows[this.rs.field] : null;
      if (row?.id === "repo") { if (this.editable(cx)) this.removeRepoAt(e, row.at, cx); }
      else this.askRemove(e, cx);
    } else if (lower === "p" && !shifted) this.makeFallback(e, cx);
    else if (lower === "o" && !shifted) this.openRootsFile(cx);
    else if (lower === "r" && !shifted) { this.repoFound.clear(); this.reload(cx); }
    else return false;
    return true;
  }

  // The own menu on a Root (patterns 8.13).
  rootMenuItems(index) {
    const e = this.screenEntries()[index];
    if (!e) return [];
    const lock = this.roots?.invalid ? LOCKED : null;
    const fb = this.field(e, "fallback") === true;
    return [
      { id: "r-rename", label: "Rename", key: "f2", disabled: Boolean(lock), why: lock },
      { id: "r-fallback", label: "Make fallback", key: "p", disabled: Boolean(lock) || (fb && (!this.roots.file || !this.rootsGood?.parsed.problem)), why: lock ?? "It is the fallback." },
      { id: "r-remove", label: "Remove", key: "x", disabled: Boolean(lock) || fb, why: lock ?? "Make another Root the fallback first." },
      { id: "r-open", label: "Open roots.json", key: "o" },
    ];
  }

  openRootMenu(key, x, y, cx) {
    const index = Number(String(key).slice(5));
    this.rs.at = index;
    this.rs.side = "list";
    this.rs.field = 0;
    const items = this.rootMenuItems(index);
    this.menu = { key, x, y, at: Math.max(0, items.findIndex((i) => !i.disabled)) };
    this.focusHome();
    cx.notify();
  }

  // The Roots as scope reads them: the Fallback root, or the stand-in one, marked fallback.
  scopeRoots() {
    const c = this.scopeRootsOf;
    if (c && c[0] === this.rootList && c[1] === this.fallbackName) return c[2];
    const roots = this.rootList.map((r) => ({ ...r, fallback: r.name === this.fallbackName }));
    this.scopeRootsOf = [this.rootList, this.fallbackName, roots];
    return roots;
  }

  // A space and the live folders of its panes.
  spaceCwds(space) {
    const tabs = new Set((space?.tabs ?? []).map((t) => t.id));
    return panes().filter((p) => tabs.has(p.tab) && p.cwd).map((p) => p.cwd);
  }

  // Asks git, once per folder, for the main checkout of each local folder of a space, so a worktree
  // placed outside its repo maps to the Root that covers the repo. Until it answers, prefix matching
  // alone decides; the answer re-renders. Only with two or more Roots, and never for another Machine's
  // space: those map to the Fallback root.
  learnTops(space, cwds, cx) {
    if (checking() || !space || space.machine || this.rootList.length < 2) return;
    const folders = [space.folder, ...cwds];
    for (const folder of folders) {
      const key = folder && pathKey(folder);
      if (!asksGit(key, this.commonTops, this.asking, this.topsFailed, Date.now())) continue;
      this.asking.add(key);
      cx.spawn(async (cx) => {
        let top = null;
        try {
          const r = await exec("git", ["-C", folder, "rev-parse", "--path-format=absolute", "--git-common-dir"], { on: space.machine, timeout: GIT_WAIT });
          const dir = r?.code === 0 ? r.stdout.trim() : "";
          if (dir) top = parentOf(dir);
        } catch { top = null; }
        this.asking.delete(key);
        // A failed answer is "not known yet": prefix matching decides, and git is asked again later.
        this.commonTops.set(key, top);
        if (top == null) this.topsFailed.set(key, Date.now()); else this.topsFailed.delete(key);
        this.retryTops([key], cx);
        cx.notify();
      });
    }
    this.retryTops(folders.map((f) => f && pathKey(f)), cx);
  }

  // A failed git answer is asked again 30 s later even when nothing else renders (F3): a timer renders
  // when the first of keys is due, and that render's learnTops asks. Only while the window is visible:
  // a hidden window drops the timer, and its next render asks whatever is due.
  retryTops(keys, cx) {
    if (!win()?.visible) return;
    const ms = gitRetryIn(keys, this.commonTops, this.asking, this.topsFailed, Date.now());
    if (ms == null) return;
    const at = Date.now() + ms;
    if (this.topsRetry && this.topsRetry.at <= at) return;
    try { this.topsRetry?.timer.cancel(); } catch {}
    this.topsRetry = { at, timer: cx.timer.after(ms, (cx) => { this.topsRetry = null; if (win()?.visible) cx.notify(); }) };
  }

  // The focused space's id, its focus { root, ticket, repo } when a Register has it, its Home root's
  // name (null when it is in none, or the Root it is in is the fallback), and its tie (spaceTie) or null.
  focusNow(cx) {
    const f = focused();
    const list = spaces();
    const space = list.find((s) => s.id === f?.space) ?? list.find((s) => s.active);
    if (!space) return { space: null, ticket: null, home: null, tie: null };
    const cwds = this.spaceCwds(space);
    const roots = this.rootList.length > 1 ? this.scopeRoots() : [];
    this.learnTops(space, cwds, cx);
    const at = spaceRoot(space, cwds, roots, this.commonTops);
    return {
      space: space.id,
      ticket: spaceTicket(space, cwds, [...this.registers.values()], roots, this.commonTops),
      home: at && at.root.name !== this.fallbackName ? at.root.name : null,
      tie: at ? null : spaceTie(space, cwds, roots, this.commonTops),
    };
  }

  // The Focused view's Root: the space's Home root, else the Fallback root.
  focusedRoot() { return this.spaceHome ?? this.fallbackName; }

  // What view and headerCount need about the Roots.
  rootsView() {
    return { roots: this.rootList.length, missing: this.missingRoots().length, focused: this.focusedRoot() };
  }

  // 1 and 2: the Focused or the Global view. Nothing with one Root.
  setView(which, cx) {
    if (!this.state || this.rootList.length < 2) return;
    this.state = setRoots(this.state, which);
    this.focusHome();
    cx.notify();
  }

  // The first Register of This ticket that passes ok, in the order This ticket lists them (repo name), or
  // null. With one repo in the focus it is that repo's Register.
  mine(ok = () => true) {
    const regs = [...this.registers.values()].filter((r) => inFocus(r, this.ticket) && ok(r));
    const cmp = (x, y) => ((x ?? "") < (y ?? "") ? -1 : (x ?? "") > (y ?? "") ? 1 : 0);
    return regs.sort((a, b) => cmp(a.repo, b.repo) || cmp(a.root, b.root))[0] ?? null;
  }

  narrow() { return this.size != null && this.size.width < NARROW; }

  // A read note, kept as the most recent; undefined until read. Keyed by pathKey of its full path.
  cached(path) {
    const key = pathKey(path);
    const got = this.cache.get(key);
    if (got) { this.cache.delete(key); this.cache.set(key, got); }
    return got;
  }

  // Notes are read only when their Item is selected. path: the note's full path.
  readNote(path, cx) {
    const key = pathKey(path);
    if (this.reading.has(key) || checking()) return;
    this.reading.add(key);
    const gen = this.gen;
    cx.spawn(async (cx) => {
      let got;
      try {
        const text = await readTextFile(path);
        got = text == null ? { error: "gone" } : { text, version: ++this.noteVersion, cuts: new Map() };
      } catch (e) { got = { error: String(e?.message ?? e) }; }
      this.reading.delete(key);
      if (gen !== this.gen) return;
      this.cache.set(key, got);
      while (this.cache.size > CACHED) this.cache.delete(this.cache.keys().next().value);
      cx.notify();
    });
  }

  // An absolute Evidence path inside a Root's vault -> { group, path below its vault }, or null.
  byPath(name) {
    const root = vaultOf(name, this.rootList);
    const g = root && this.groups.get(pathKey(root.vault));
    if (!g) return null;
    const rel = (below(name, g.vault) ?? "").toLowerCase();
    const hit = rel && (g.index.lower.get(rel) ?? g.index.lower.get(`${rel}.md`));
    return hit ? { group: g, path: hit } : null;
  }

  // What the Evidence pane shows for an item row. reg and regVault: the Register below its vault, and
  // that vault. A note is in the Register's own Root's index first, then, for an absolute path, in the
  // Root whose vault holds it (path below that vault, and the vault). An absolute .md path in no Root
  // is "outside": o opens it outside Herdr.
  evidence(row, cx) {
    if (!row) return { kind: "empty" };
    const g = this.groupOf(row.reg);
    const regVault = g?.vault ?? null;
    const reg = (regVault && below(row.reg.path, regVault)) || row.reg.path;
    const at = { reg, regVault };
    if (!row.item.ok) return { kind: "unreadable", ...at };
    const cell = classify(row.item.evidence);
    let loc = g ? locate(cell, reg, g.index) : cell.kind === "note" ? { kind: "missing", link: cell.link } : cell;
    let home = g;
    if (loc.kind === "missing" && isAbsolute(cell.name)) {
      const hit = this.byPath(cell.name);
      if (hit) { loc = { kind: "note", path: hit.path, heading: cell.heading, link: cell.link }; home = hit.group; }
      else if (/\.md$/i.test(cell.name) && !vaultOf(cell.name, this.rootList)) return { kind: "outside", file: cell.name, link: cell.link, ...at };
    }
    if (loc.kind !== "note") return { ...loc, ...at };
    const note = { path: loc.path, vault: home.vault, group: home, link: loc.link, ...at };
    const full = `${home.vault}/${loc.path}`;
    const got = this.cached(full);
    if (!got) { this.readNote(full, cx); return { kind: "loading", ...note }; }
    if (got.error) return { kind: "missing", link: loc.link, ...at };
    const key = loc.heading ?? "";
    if (!got.cuts.has(key)) {
      const cut = section(got.text, loc.heading, stem(loc.path));
      got.cuts.set(key, { notice: cut.notice, blocks: blocks(toMarkdown(cut.text)) });
    }
    return { kind: "section", ...note, version: got.version, ...got.cuts.get(key) };
  }

  // o: the Evidence note in Vaultr on its Root's vault (the Register when there is no note), a URL in
  // the browser, a note outside every Root in the system's default app.
  open(cx) {
    const row = this.v.items.find((r) => r.key === this.sel);
    if (!row) return;
    const ev = this.evidence(row, cx);
    if (ev.kind === "url") openExternal(ev.url);
    else if (ev.kind === "outside") this.openOutside(ev.file, cx);
    else if (ev.path) this.openVaultr(ev.path, ev.vault, cx);
    else if (ev.regVault) this.openVaultr(ev.reg, ev.regVault, cx);
  }

  // A note in no Root, opened by the system: only an existing .md file, never a program.
  openOutside(file, cx) {
    const windows = win()?.platform === "windows";
    const path = windows ? driveForm(slash(file)) : file;
    cx.spawn(async (cx) => {
      let ok = false;
      try { ok = /\.md$/i.test(path) && (await fs.exists(path)); } catch { ok = false; }
      if (!ok) { this.banner = { text: `Not found: ${file}`, color: "working" }; cx.notify(); return; }
      openExternal(windows ? path.replace(/\//g, "\\") : path);
    });
  }

  // s: settle an open Item or reopen a settled one, on the selected row or `key`.
  settle(cx, key = this.sel) {
    const row = this.v.items.find((r) => r.key === key);
    if (!row) return;
    const can = toggleable(row.item);
    if (!can.ok) { this.note = can.why; cx.notify(); return; }
    const reg = this.registers.get(row.reg.path);
    if (!reg || reg.error || reg.text == null) return;
    const path = reg.path;
    if (this.writing.has(path)) { this.note = "A save to this Register is still running."; cx.notify(); return; }
    // If the Item leaves the filtered list once settled, the cursor goes to its neighbour.
    const at = this.v.items.indexOf(row);
    const after = this.v.items[at + 1]?.key ?? this.v.items[at - 1]?.key ?? null;
    const code = row.item.code;
    const gen = this.gen;
    this.busy.add(row.key);
    this.writing.add(path);
    cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try {
        r = await toggle({ path, snapshot: reg.text, code, read: readTextFile, write: writeTextFile, today: () => localDate() });
      } catch (e) {
        r = { kind: "failed", code, text: reg.text, message: `Could not save ${code}: ${e?.message ?? e}` };
      }
      this.busy.delete(row.key);
      this.writing.delete(path);
      if (gen !== this.gen) return;
      if (r.kind === "skip") this.note = r.message;
      else {
        // The text written, or read again after a refusal. The selection stays on the Code.
        this.landSave(path, r.text);
        if (r.kind === "saved") {
          // Command Centr's own change is not news.
          this.markCodes(path, [code]);
          if (this.banner?.write) this.banner = null;
          if (this.sel === row.key) this.after = after;
        } else this.banner = { text: r.message, color: "blocked", write: true };
        this.showReadErrors();
      }
      cx.notify();
    });
  }

  // The keyboard's home: the ask strip's field while one is open, else the view.
  focusHome() {
    const step = this.ask?.step;
    if (step === "text") this.askText.focus();
    else if (step === "evidence") this.askEv.focus();
    else if (step === "talk" && !this.ask.list && !this.ask.saving) this.askTalk.focus();
    else if (step === "name") this.askName.focus();
    else this.handle.focus();
  }

  // The Register an ask writes to, while it can be written.
  askRegister(path) {
    const reg = this.registers.get(path);
    return reg && !reg.error && reg.text != null ? reg : null;
  }

  // n: a new Item in the selected Item's Register (or this ticket's, when it has no Items yet).
  openNew(cx) {
    const row = this.v.items.find((r) => r.key === this.sel);
    const reg = row ? this.askRegister(row.reg.path)
      : this.state?.scope === "ticket" ? this.mine((r) => !r.error && r.text != null) : null;
    if (!reg) { this.note = "Select an Item in the Register to add to."; cx.notify(); return; }
    const evidence = row?.item.ok ? row.item.evidence : "";
    this.showAsk({ kind: "new", path: reg.path, old: null, step: "type", letter: null, by: undefined, at: 0 }, evidence, cx);
  }

  // x: supersede the selected Item (or `key`'s), by a new Item or another of the same letter.
  openSupersede(cx, key = this.sel) {
    const row = this.v.items.find((r) => r.key === key);
    if (!row) return;
    const can = supersedable(row.item);
    if (!can.ok) { this.note = can.why; cx.notify(); return; }
    if (!this.askRegister(row.reg.path)) return;
    this.showAsk({ kind: "supersede", path: row.reg.path, old: row.item.code, step: "pick", letter: row.item.letter, by: undefined, at: 0 }, row.item.evidence, cx);
  }

  // Opens the strip. A draft left by a refused save of the same ask comes back.
  showAsk(ask, evidence, cx) {
    const d = this.draft;
    const same = d && d.kind === ask.kind && d.path === ask.path && d.old === ask.old;
    this.askText.set_value(same ? d.text : "");
    this.askEv.set_value(same ? d.evidence : evidence);
    if (same && ask.kind === "new") ask.letter = d.letter;
    this.ask = { ...ask, error: null, saving: false };
    this.pickScroll.scroll_to_item(0);
    this.menu = null;
    this.help = false;
    this.note = null;
    this.focusHome();
    cx.notify();
  }

  closeAsk(cx) {
    this.ask = null;
    this.handle.focus();
    cx.notify();
  }

  // The choices of the supersede ask, from the Register as it is now.
  askChoices() {
    const reg = this.askRegister(this.ask.path);
    return reg ? supersedeChoices(reg.items, this.ask.old) : [];
  }

  // The Code a new Item gets, from the Register as it is now.
  askCode() {
    const a = this.ask;
    if (a.kind === "supersede" && a.by) return a.by;
    const reg = this.askRegister(a.path);
    return reg && a.letter ? nextCode(reg.items, a.letter) : null;
  }

  askStep(step, cx) {
    this.ask.step = step;
    this.ask.error = null;
    this.focusHome();
    cx.notify();
  }

  // Enter: the next step, or save at the last.
  askNext(cx) {
    const a = this.ask;
    if (!a || a.saving) return;
    if (a.kind === "name") { this.saveName(cx); return; }
    if (a.kind === "confirm") { this.confirmed(cx); return; }
    if (a.step === "talk") { if (a.list) this.pickTarget(this.talkChoices()[a.at], cx); else this.sendTalk(cx); return; }
    if (a.step === "type") { if (a.letter) this.askStep("text", cx); else { a.error = "Press d, q, o, f or r."; cx.notify(); } }
    else if (a.step === "pick") {
      const c = this.askChoices()[a.at];
      if (!c) return;
      a.by = c.fresh ? null : c.code;
      if (c.fresh) this.askStep("text", cx); else this.saveAsk(cx);
    } else if (a.step === "text") {
      if (!this.askText.value().trim()) { a.error = "Write a sentence first."; cx.notify(); return; }
      this.askStep("evidence", cx);
    } else this.saveAsk(cx);
  }

  // Escape: back one step, then close.
  askBack(cx) {
    const a = this.ask;
    if (a.saving) return;
    if (a.kind === "name" || a.kind === "confirm") { this.pending = null; this.closeAsk(cx); return; }
    if (a.step === "talk" && a.list && a.target) { a.list = false; this.focusHome(); cx.notify(); return; }
    if (a.step === "evidence") this.askStep("text", cx);
    else if (a.step === "text") this.askStep(a.kind === "new" ? "type" : "pick", cx);
    else this.closeAsk(cx);
  }

  // Keys while the strip is open and no field has the keyboard. It takes every key.
  askKey(k, lower, cx) {
    const a = this.ask;
    if (a.saving) return;
    if (a.kind === "confirm") {
      if (k === "enter" || lower === "y") this.confirmed(cx);
      else if (lower === "n") { this.pending = null; this.closeAsk(cx); }
      cx.notify();
      return;
    }
    if (a.step === "talk") {
      const n = this.talkChoices().length;
      if (lower === "j" || k === "down") a.at = Math.min(n - 1, a.at + 1);
      else if (lower === "k" || k === "up") a.at = Math.max(0, a.at - 1);
      else if (k === "enter") { this.askNext(cx); return; }
      this.talkScroll.scroll_to_item(this.talkRowIndex(a.at));
    } else if (a.step === "type") {
      const l = lower.toUpperCase();
      if (ASK_TYPES.includes(l)) { a.letter = l; this.askStep("text", cx); }
      else if (k === "enter") this.askNext(cx);
    } else if (a.step === "pick") {
      const n = this.askChoices().length;
      if (lower === "j" || k === "down") a.at = Math.min(n - 1, a.at + 1);
      else if (lower === "k" || k === "up") a.at = Math.max(0, a.at - 1);
      else if (k === "enter") { this.askNext(cx); return; }
      this.pickScroll.scroll_to_item(a.at);
    }
    cx.notify();
  }

  // Writes the ask: one guarded write for n and for x by an existing Code, two for x by a new Item.
  saveAsk(cx) {
    const a = this.ask;
    const reg = this.askRegister(a.path);
    if (!reg) { a.error = "The Register can't be read now."; cx.notify(); return; }
    if (this.writing.has(a.path)) { a.error = "A save to this Register is still running."; cx.notify(); return; }
    const text = this.askText.value(), evidence = this.askEv.value().trim();
    const path = a.path, snapshot = reg.text, gen = this.gen;
    const oldKey = a.old ? this.v.items.find((r) => r.reg.path === path && r.item.code === a.old && r.item.ok)?.key : null;
    a.saving = true;
    this.writing.add(path);
    if (oldKey) this.busy.add(oldKey);
    cx.notify();
    const io = { path, snapshot, read: readTextFile, write: writeTextFile, today: () => localDate() };
    cx.spawn(async (cx) => {
      let r;
      try {
        r = a.kind === "new"
          ? await addItem({ ...io, letter: a.letter, text, evidence })
          : await supersede({ ...io, code: a.old, by: a.by, text, evidence });
      } catch (e) {
        r = { kind: "failed", code: a.old ?? a.letter, text: snapshot, message: `Could not save: ${e?.message ?? e}` };
      }
      this.writing.delete(path);
      if (oldKey) this.busy.delete(oldKey);
      a.saving = false;
      if (gen !== this.gen) return;
      if (r.kind === "skip") { a.error = r.message; cx.notify(); return; }
      this.landSave(path, r.text);
      if (this.ask === a) this.ask = null;
      if (this.parked?.ask === a) this.parked = null;
      if (r.kind === "saved" || r.kind === "half") {
        this.draft = null;
        // Command Centr's own change is not news.
        this.markCodes(path, [r.code, a.old].filter(Boolean));
        // The new Item, or for x by an existing Code, the Item that now supersedes.
        // The list has no row for it until the next render, so render scrolls to it (RF20).
        this.sel = this.reveal = `${path}|${r.code}|0`;
        if (r.kind === "saved") { if (this.banner?.write) this.banner = null; }
        else this.banner = { text: r.message, color: "blocked", write: true };
      } else {
        this.draft = { kind: a.kind, path, old: a.old, letter: a.letter, text, evidence };
        this.banner = { text: r.message, color: "blocked", write: true };
      }
      this.showReadErrors();
      this.focusHome();
      cx.notify();
    });
  }

  // A short note under the header. A write's banner stays: then the note goes in the footer.
  notice(text, color, tag = {}) {
    if (this.banner?.write) { this.note = text; this.talkNote = tag.talk ? text : null; }
    else this.banner = { text, color, ...tag };
  }

  // Every agent, with the live folder of its pane and whether its space names reg's ticket: its focus,
  // against every Register, takes reg (as This ticket).
  talkAgents(reg) {
    const list = spaces(), all = panes(), regs = [...this.registers.values()];
    const roots = this.rootList.length > 1 ? this.scopeRoots() : [];
    return agents().map((a) => {
      const space = list.find((s) => s.id === a.space);
      const cwds = this.spaceCwds(space);
      return { ...a, ticket: spaceNames(space, cwds, regs, reg, roots, this.commonTops) ? reg.ticket : null, cwd: all.find((p) => p.pane === a.pane)?.cwd ?? null, here: !space?.machine };
    });
  }

  // The agent list, flat, in the order it shows.
  talkChoices() {
    return this.ask?.kind === "talk" ? targetGroups(this.talkAgents(this.ask.reg), this.ask.ticket).flatMap((g) => g.agents) : [];
  }

  // The list's child index of choice n: each group's heading is a child too.
  talkRowIndex(n) {
    let i = 0, seen = 0;
    for (const g of targetGroups(this.talkAgents(this.ask.reg), this.ask.ticket)) {
      i++;
      if (n < seen + g.agents.length) return i + n - seen;
      i += g.agents.length;
      seen += g.agents.length;
    }
    return 0;
  }

  // t: talk to an agent about the selected Item (or key's). With no agent at all, nothing opens.
  openTalk(cx, key = this.sel) {
    const row = this.v.items.find((r) => r.key === key);
    if (!row) return;
    if (!row.item.code) { this.note = "This row has no Code to talk about."; cx.notify(); return; }
    const ticket = row.reg.ticket;
    const list = this.talkAgents(row.reg);
    if (!list.length) { this.notice("No agent to talk to. Start one in the ticket's space.", "working"); cx.notify(); return; }
    const target = defaultTarget(list, ticket, focused()?.terminal ?? null);
    this.askTalk.set_value("");
    this.showAsk({ kind: "talk", path: row.reg.path, reg: row.reg, code: row.item.code, ticket, step: "talk", target, list: !target, at: 0 }, "", cx);
    if (!target) { this.ask.error = `No agent in a ${ticket} space. Pick one.`; this.focusHome(); }
    this.talkScroll.scroll_to_item(0);
    cx.notify();
  }

  // tab: open the agent list on the current target, or close it.
  toggleTalkList(cx) {
    const a = this.ask;
    if (a.saving) return;
    if (a.list) { if (a.target) a.list = false; }
    else {
      a.list = true;
      a.at = Math.max(0, this.talkChoices().findIndex((c) => c.address === a.target));
      this.talkScroll.scroll_to_item(this.talkRowIndex(a.at));
    }
    this.focusHome();
    cx.notify();
  }

  pickTarget(agent, cx) {
    const a = this.ask;
    if (!agent || a.saving) return;
    a.target = agent.address;
    a.list = false;
    a.error = null;
    this.focusHome();
    cx.notify();
  }

  // Sends the one line with hc send, which pastes it and presses Enter. The text stays if it fails.
  sendTalk(cx) {
    const a = this.ask;
    const agent = this.talkAgents(a.reg).find((x) => x.address === a.target);
    if (!agent) { a.target = null; a.list = true; a.at = 0; a.error = "That agent is gone. Pick another."; this.focusHome(); cx.notify(); return; }
    // With no folder known, an agent on this computer reads POSIX paths when the computer is POSIX:
    // WSL mode, Linux or macOS.
    const posixHere = agent.here && !windowsHere(win()?.platform, settings()?.wsl);
    const text = line(a.code, targetPath(a.path, agent.cwd, posixHere), this.askTalk.value());
    const who = `${agentName(agent)} in ${agent.space_name}`;
    a.saving = true;
    a.error = null;
    this.askTalk.blur();
    this.handle.focus();
    cx.notify();
    cx.spawn(async (cx) => {
      let failed = null;
      try {
        const r = await hc(["send", agent.address, text]);
        if (r.code !== 0) failed = (r.stderr || r.stdout || `hc send exited with ${r.code}`).trim().slice(0, 300);
      } catch (e) { failed = String(e?.message ?? e); }
      a.saving = false;
      if (this.ask !== a) return;
      if (failed) a.error = `Could not send: ${failed}`;
      else { this.ask = null; this.notice(`Sent ${a.code} to ${who}.`, "done", { talk: true }); }
      this.focusHome();
      cx.notify();
    });
  }

  // The row menu's items for an item row.
  menuItems(key) {
    if (String(key).startsWith("root:")) return this.rootMenuItems(Number(String(key).slice(5)));
    const row = this.v?.items.find((r) => r.key === key);
    if (!row) return [];
    const can = toggleable(row.item);
    const sup = supersedable(row.item);
    const cell = row.item.ok ? classify(row.item.evidence) : { kind: "none" };
    const url = cell.kind === "url";
    const outside = cell.kind === "note" && isAbsolute(cell.name) && /\.md$/i.test(cell.name) && !vaultOf(cell.name, this.rootList);
    return [
      { id: "settle", label: can.label, key: "s", disabled: !can.ok, why: can.why },
      { id: "supersede", label: "Supersede", key: "x", disabled: !sup.ok, why: sup.why },
      { id: "talk", label: "Talk", key: "t" },
      { id: "open", label: url ? "Open in the browser" : outside ? "Open outside Herdr" : "Open in Vaultr", key: "o" },
      { id: "seen", label: "Mark seen", key: "m", disabled: !this.unseen(row.reg, row.item), why: "Already seen." },
    ];
  }

  // Right-click: select the row and open the menu at the pointer (x, y below the view's top left).
  openMenu(key, x, y, cx) {
    this.pane = false;
    this.select(key, cx);
    const items = this.menuItems(key);
    this.menu = { key, x, y, at: Math.max(0, items.findIndex((i) => !i.disabled)) };
    this.focusHome();
    cx.notify();
  }

  closeMenu(cx) { this.menu = null; this.focusHome(); cx.notify(); }

  chooseMenu(item, cx) {
    if (!item || item.disabled) return;
    const key = this.menu?.key;
    this.menu = null;
    if (item.id.startsWith("r-")) {
      const e = this.selectedEntry();
      if (item.id === "r-rename") this.renameSelected(cx);
      else if (item.id === "r-fallback") this.makeFallback(e, cx);
      else if (item.id === "r-remove") this.askRemove(e, cx);
      else if (item.id === "r-open") this.openRootsFile(cx);
      if (!this.ask) this.focusHome();
      cx.notify();
      return;
    }
    if (item.id === "settle") this.settle(cx, key);
    else if (item.id === "supersede") { this.openSupersede(cx, key); return; }
    else if (item.id === "talk") { this.openTalk(cx, key); return; }
    else if (item.id === "open") this.open(cx);
    else if (item.id === "seen") this.markSeen(cx, key);
    this.focusHome();
    cx.notify();
  }

  // Keys while the row menu is open. It takes every key.
  menuKey(k, lower, cx) {
    const items = this.menuItems(this.menu.key);
    const step = (by) => {
      let i = this.menu.at;
      for (let n = 0; n < items.length; n++) { i = (i + by + items.length) % items.length; if (!items[i].disabled) break; }
      this.menu.at = i;
    };
    if (k === "down" || lower === "j") step(1);
    else if (k === "up" || lower === "k") step(-1);
    else if (k === "enter") this.chooseMenu(items[this.menu.at], cx);
    else { const hit = items.find((i) => i.key === lower); if (hit) this.chooseMenu(hit, cx); }
    cx.notify();
  }

  // Vaultr on vault, through this copy's props: the docked Vaultr's vault never changes (Q50).
  openVaultr(path, vault, cx) {
    cx.spawn(async (cx) => {
      let ok = false;
      try { ok = await fs.exists(`${slash(appHome())}/mods/vaultr/main.js`); } catch { ok = false; }
      if (!ok) { this.banner = { text: "Vaultr is not installed.", color: "working" }; cx.notify(); return; }
      this.vaultrOpen = vaultrClosed(); // the stamp before it opened: a new one means it closed
      openOverlay({ mod: "vaultr", kind: "dialog", width: 1100, height: 0.85, props: { vault, note: path } });
    });
  }

  // A link clicked inside the section: a vault note opens in Vaultr, an http(s) URL in the browser.
  // Any other scheme is blocked.
  follow(url, ev, cx) {
    const target = parseLink(url);
    if (target == null) {
      const blocked = blockedLink(url);
      if (blocked) { this.banner = { text: blocked, color: "working" }; cx.notify(); } else openExternal(url);
      return;
    }
    const name = target.split("#")[0].trim();
    const g = ev.group;
    const path = name ? locate(classify(`[[${name}]]`), ev.path, g.index).path : ev.path;
    if (path) this.openVaultr(path, g.vault, cx);
    else { this.banner = { text: `Not in the vault: ${name}`, color: "working" }; cx.notify(); }
  }

  toPane(cx) { this.pane = true; this.help = false; this.focusHome(); cx.notify(); }

  // /: the search field takes the keyboard, with the list showing.
  openSearch(cx) { this.pane = false; this.help = false; this.menu = null; this.search.focus(); cx.notify(); }

  // Enter in the field: the first match, and the list gets the keyboard.
  searchEnter(cx) {
    const first = this.v?.items[0];
    if (first) this.select(first.key, cx);
    this.handle.focus();
    cx.notify();
  }

  // Escape in the field: clear the text, then give the list the keyboard.
  searchEscape(cx) {
    if (this.search.value()) this.setSearch("");
    else this.handle.focus();
    cx.notify();
  }

  // The field shows the scope's query: a, a new ticket and Escape change it.
  setSearch(q) {
    if (this.state) this.state = setQuery(this.state, q);
    if (this.search.value() !== q) this.search.set_value(q);
  }

  syncSearch() { this.setSearch(this.state ? filtered(this.state).query : ""); }
  toList(cx) { this.pane = false; this.focusHome(); cx.notify(); }

  // The pane scrolls by its children (the head, then one per Markdown block): a scroll area moves
  // only to a child, and scroll_to_item moves as little as it can. So down reveals the first child
  // cut off at the bottom (past one taller than the view), and up the first cut off at the top.
  // Heights are measured on layout.
  evSpans() {
    const spans = [];
    let top = EV_PAD;
    for (let i = 0; i < this.evH.length; i++) { const h = this.evH[i] ?? 0; spans.push([top, top + h]); top += h + EV_GAP; }
    return spans;
  }

  evStep(by, cx) {
    const y = this.evScroll.offset()?.y ?? 0;
    const end = y + (this.evScroll.viewport_size()?.height ?? 0);
    const spans = this.evSpans();
    const at = by > 0 ? spans.findIndex(([a, b]) => b > end + 1 && a > y + 1) : lastIndex(spans, ([a]) => a < y - 1);
    this.evTo(at, cx);
  }

  // A page: the last child that ends within one view below (or the first that starts within one
  // view above), at least one child.
  evPage(by, cx) {
    const y = this.evScroll.offset()?.y ?? 0;
    const h = this.evScroll.viewport_size()?.height ?? 0;
    const spans = this.evSpans();
    let at;
    if (by > 0) {
      const next = spans.findIndex(([a, b]) => b > y + h + 1 && a > y + 1);
      if (next < 0) return;
      at = Math.max(next, lastIndex(spans, ([, b]) => b <= y + 2 * h));
    } else {
      const prev = lastIndex(spans, ([a]) => a < y - 1);
      if (prev < 0) return;
      const far = spans.findIndex(([a]) => a >= y - h);
      at = far < 0 ? prev : Math.min(prev, far);
    }
    this.evTo(at, cx);
  }

  evTo(i, cx) {
    const n = this.evH.length;
    if (!n || i < 0) return;
    this.evScroll.scroll_to_item(Math.min(n - 1, i));
    cx.notify();
  }

  select(key, cx, { up = false } = {}) {
    if (!key) return;
    this.sel = key;
    const at = this.v.rows.findIndex((r) => r.key === key);
    if (at < 0) return;
    // Moving up onto a group's first row shows its headings too.
    let to = at;
    if (up) while (to > 0 && this.v.rows[to - 1].kind !== "item") to--;
    this.listScroll.scroll_to_item(to);
    cx.notify();
  }

  move(by, cx) {
    const items = this.v.items;
    if (!items.length) return;
    const at = items.findIndex((r) => r.key === this.sel);
    const next = Math.max(0, Math.min(items.length - 1, at < 0 ? 0 : at + by));
    this.select(items[next].key, cx, { up: by < 0 });
  }

  halfPage() {
    const h = this.listScroll.viewport_size?.()?.height ?? 0;
    return h > 0 ? Math.max(1, Math.floor(h / ROW_H / 2)) : HALF_PAGE;
  }

  act(name, cx) {
    if (name === "help") { this.help = !this.help; this.focusHome(); cx.notify(); return; }
    if (name === "roots") { this.openRoots(cx); return; }
    // The Roots screen's hints: the key each names.
    if (name.startsWith("rk:")) {
      const k = name.slice(3);
      if (k === "escape") { this.closeRoots(cx); return; }
      if (!this.rootsKey(k, k, false, cx)) return;
      if (!this.ask) this.focusHome();
      cx.notify();
      return;
    }
    if (!this.state) return;
    if (name === "scope") { this.state = toggleScope(this.state, this.ticket); this.syncSearch(); }
    else if (name === "search") { this.openSearch(cx); return; }
    else if (name === "down") this.move(1, cx);
    else if (name === "scroll") this.evStep(1, cx);
    else if (name === "page") this.evPage(1, cx);
    else if (name === "filter") this.state = cycleStatus(this.state);
    else if (name === "unseen") this.state = toggleUnseen(this.state);
    else if (name === "reload") this.reload(cx);
    else if (name === "pane") { this.toPane(cx); return; }
    else if (name === "back") { this.toList(cx); return; }
    else if (name === "open") this.open(cx);
    else if (name === "settle") this.settle(cx);
    else if (name === "new") { this.openNew(cx); return; }
    else if (name === "supersede") { this.openSupersede(cx); return; }
    else if (name === "talk") { this.openTalk(cx); return; }
    else if (TYPE_KEYS.includes(name)) this.state = toggleType(this.state, name);
    this.focusHome();
    cx.notify();
  }

  escape(cx) {
    if (this.menu) this.menu = null;
    else if (this.ask) { this.askBack(cx); return; }
    else if (this.typing) { this.searchEscape(cx); return; }
    else if (this.rootsOpen) {
      if (this.help) this.help = false;
      else if (this.narrow() && this.rs.side === "detail") this.rs.side = "list";
      else { this.closeRoots(cx); return; }
    }
    else if (this.pane) this.pane = false;
    else if (this.help) this.help = false;
    else if (this.state && isSearched(this.state)) this.setSearch("");
    else if (this.state && isFiltered(this.state)) this.state = clearFilters(this.state);
    else if (props()?.overlay) closeOverlay(props().overlay);
    cx.notify();
  }

  key(e, cx) {
    const m = e.modifiers ?? {};
    const k = e.key;
    // Herdr closes the dialog on an Escape that reaches it, so it stops here (as in gitr).
    if (k === "escape") { this.escape(cx); cx.stop_propagation(); return; }
    if (m.alt || m.platform) return;
    // The search field has the keyboard: the keys are its text, never letter actions.
    if (this.typing) return;
    this.note = null;
    if (m.control) {
      if (k === "d") { if (this.pane) this.evPage(1, cx); else this.move(this.halfPage(), cx); }
      else if (k === "u") { if (this.pane) this.evPage(-1, cx); else this.move(-this.halfPage(), cx); }
      else return;
      cx.stop_propagation(); return;
    }
    const lower = k.length === 1 ? k.toLowerCase() : k;
    const shifted = m.shift || (k.length === 1 && k !== lower);
    if (this.menu) { this.menuKey(k, lower, cx); cx.stop_propagation(); return; }
    if (this.ask) {
      // A field has the keyboard: the keys are its text.
      if (this.ask.step === "text" || this.ask.step === "evidence" || this.ask.step === "name" || (this.ask.step === "talk" && !this.ask.list)) return;
      this.askKey(k, lower, cx); cx.stop_propagation(); return;
    }
    // The Roots screen takes its own keys. A confirm still pending was answered no.
    if (this.rootsOpen) {
      this.pending = null;
      if (!this.rootsKey(k, lower, shifted, cx)) return;
      cx.stop_propagation(); cx.notify(); return;
    }
    if (k === "?" || (shifted && lower === "/")) this.help = !this.help;
    else if (k === "/" && this.ready()) this.openSearch(cx);
    else if (k === "," || (lower === "v" && !shifted)) this.openRoots(cx);
    else if (lower === "q" && !shifted) { if (props()?.overlay) closeOverlay(props().overlay); else return; }
    else if (!this.ready()) return;
    else if (lower === "o" && !shifted) this.open(cx);
    else if (lower === "s" && !shifted) this.settle(cx);
    else if (lower === "n" && !shifted) this.openNew(cx);
    else if (lower === "x" && !shifted) this.openSupersede(cx);
    else if (lower === "t" && !shifted) this.openTalk(cx);
    else if (lower === "m") { if (shifted) this.markShown(cx); else this.markSeen(cx); }
    else if (this.pane && this.paneKey(k, lower, shifted, cx)) {}
    else if (k === "enter" || k === "tab") this.toPane(cx);
    else if (shifted && TYPE_KEYS.includes(k.toUpperCase()) && lower !== "g") this.act(k.toUpperCase(), cx);
    else if (lower === "j" || k === "down") this.move(1, cx);
    else if (lower === "k" || k === "up") this.move(-1, cx);
    else if ((lower === "g" && shifted) || k === "end") this.move(this.v.items.length, cx);
    else if (lower === "g" || k === "home") this.move(-this.v.items.length, cx);
    else if (k === "pagedown") this.move(PAGE, cx);
    else if (k === "pageup") this.move(-PAGE, cx);
    else if (k === "]") this.select(stepTicket(this.v, this.sel, 1), cx);
    else if (k === "[") this.select(stepTicket(this.v, this.sel, -1), cx, { up: true });
    else if ((k === "1" || k === "2") && !shifted && this.rootList.length > 1) this.setView(k === "1" ? "focused" : "all", cx);
    else if (lower === "a") this.act("scope", cx);
    else if (lower === "f") this.act("filter", cx);
    else if (lower === "u" && !shifted) this.act("unseen", cx);
    else if (lower === "r") this.act("reload", cx);
    else return;
    cx.stop_propagation(); cx.notify();
  }

  // Keys while the Evidence pane has the keyboard. False: the key is the list's.
  paneKey(k, lower, shifted, cx) {
    if (lower === "j" || k === "down") this.evStep(1, cx);
    else if (lower === "k" || k === "up") this.evStep(-1, cx);
    else if (k === "space" || k === "pagedown") this.evPage(shifted && k === "space" ? -1 : 1, cx);
    else if (k === "pageup") this.evPage(-1, cx);
    else if ((lower === "g" && shifted) || k === "end") this.evTo(this.evH.length, cx);
    else if (lower === "g" || k === "home") this.evTo(0, cx);
    else if (k === "tab") this.toList(cx);
    else if (k === "enter") {}
    else return false;
    return true;
  }

  chip(id, label, t, { on, tip, filled = false, color = null, disabled = false }) {
    return div().id(id).flex_none().h(22).px(8).rounded(5).text_size(11)
      .bg(filled ? t.selected : t.raised)
      .text_color(disabled ? t.dim : color ?? (filled ? t.foreground : t.muted))
      .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.bg(filled ? t.selected : t.hover).text_color(t.foreground)).on_click(on))
      .tooltip(tip)
      .child(h_flex().h_full().items_center().child(label));
  }

  header(t) {
    // The Roots screen: its title, and the view, scope and filter chips hidden (E11).
    if (this.rootsOpen) {
      const n = this.screenEntries().length;
      return h_flex().flex_none().h(HEAD_H).px(12).gap(GAP).items_center().border_b(1).border_color(t.border)
        .child(div().flex_none().text_size(13).font_semibold().child("Command Centr · Roots"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim)
          .child(!this.roots ? "" : this.rootsBusy ? "Saving roots.json…" : `${n} ${n === 1 ? "Root" : "Roots"}${this.roots.invalid ? " · read-only" : ""}`));
    }
    const s = this.ready() ? this.state : null;
    const regs = [...this.registers.values()];
    const count = s ? headerCount(regs, s, this.ticket, (r, i) => this.unseen(r, i), this.rootsView()) : { open: 0, unseen: 0 };
    const mine = this.mine();
    // A Home root's Register is named by its Root, the Fallback root's by its repo, as before (E1).
    const home = mine && this.rootList.length > 1 && mine.root !== this.fallbackName;
    const scopeLabel = s?.scope === "ticket" && mine ? `${mine.ticket} · ${(home ? mine.root : mine.repo) ?? mine.root}` : "All tickets";
    const f = s ? filtered(s) : { status: "all", unseen: false, hidden: [] };
    const status = this.loading
      ? h_flex().gap(6).items_center().child(svg(ICON("spinner")).size(12).text_color(t.dim).spin(900)).child("Reading the registers…")
      : div().child(!this.ready() ? ""
        : `${count.open ? `${count.open} open` : "Nothing open"}${count.unseen ? ` · ${count.unseen} Q/R unseen` : ""}`);
    // Narrow: the count wraps under the title when the row is too short for it, so it is never cut.
    const narrow = this.narrow();
    const top = (el) => el
      .child(div().flex_none().text_size(13).font_semibold().child("Command Centr"))
      .when(Boolean(s) && this.rootList.length > 1, (el) => el.child(this.viewControl(s, t)))
      .when(Boolean(s), (el) => el.child(this.chip("cc-scope", scopeLabel, t, {
        on: (_e, cx) => this.act("scope", cx),
        tip: this.ticket ? "This ticket or all tickets (a)" : "This space names no ticket.",
        disabled: !this.ticket,
      })))
      .child((narrow ? div().flex_none() : div().flex_1().min_w(0).truncate()).text_size(12).text_color(t.dim).child(status));
    const chips = (el) => el.when(Boolean(s), (el) => el
        .child(this.chip("cc-status", STATUS_LABEL[f.status], t, {
          on: (_e, cx) => this.act("filter", cx), tip: "Status: all, open, settled, superseded (f)", filled: f.status !== "all",
        }))
        .child(h_flex().flex_none().gap(3).children(TYPE_KEYS.map((l) => {
          const off = f.hidden.includes(l);
          return this.chip(`cc-type-${l}`, l, t, {
            on: (_e, cx) => this.act(l, cx),
            tip: `${off ? "Show" : "Hide"} ${TYPE_NAMES[l].toLowerCase()} (shift-${l.toLowerCase()})`,
            filled: !off && f.hidden.length > 0,
            color: off ? t.dim : null,
          });
        })))
        .child(this.chip("cc-unseen", "Unseen", t, {
          on: (_e, cx) => this.act("unseen", cx), tip: f.unseen ? "Show seen Items too (u)" : "Only Items new or changed since you looked (u)", filled: f.unseen,
        })));
    // Narrow: the chips drop to a second row that wraps, so none is cut off.
    if (narrow) {
      return v_flex().flex_none().px(12).py(6).gap(6).border_b(1).border_color(t.border)
        .child(top(h_flex().flex_wrap().min_h(28).gap(GAP).items_center()))
        .when(Boolean(s), (el) => el.child(chips(h_flex().flex_wrap().gap(GAP).items_center())));
    }
    return chips(top(h_flex().flex_none().h(HEAD_H).px(12).gap(GAP).items_center().border_b(1).border_color(t.border)));
  }

  // E10: the Focused view's Root and "All roots", as in-mod tabs (patterns 2.12). Only with two or more
  // Roots.
  viewControl(s, t) {
    const name = this.focusedRoot() ?? "fallback";
    const seg = (id, label, which, tip, w = null) => {
      const on = s.roots === which;
      return div().id(id).flex_none().h(22).px(8).rounded(5).text_size(11).cursor_pointer()
        .bg(on ? t.selected : t.raised).text_color(on ? t.foreground : t.muted)
        .when(!on, (el) => el.hover((st) => st.bg(t.hover).text_color(t.foreground)))
        .on_click((_e, cx) => this.setView(which, cx))
        .tooltip(tip)
        .child(h_flex().h_full().items_center().child(w ? div().max_w(w).truncate().child(label) : label));
    };
    const fallback = this.spaceTie ? `\n${tieLine(this.spaceTie)}` : this.spaceHome ? "" : "\nThis space is in no home repo, so this is your fallback Root";
    return h_flex().flex_none().gap(3)
      .child(seg("cc-view-focused", name, "focused", `${name}: the focused space's Root (1)${fallback}`, VIEW_LABEL_W))
      .child(seg("cc-view-all", "All roots", "all", "Every Root (2)"));
  }

  // One banner at a time: a read or write problem, then roots.json's, then the missing docs folders.
  shownBanner() { return this.banner ?? this.rootsBanner ?? this.missingBanner; }

  bannerRow(t) {
    const b = this.shownBanner();
    return h_flex().flex_none().px(12).py(6).gap(8).items_center().bg(t.raised).text_size(12)
      .child(div().flex_none().size(6).rounded(3).bg(b.color === "blocked" ? t.blocked : b.color === "done" ? t.done : t.working))
      .child(div().flex_1().min_w(0).text_color(t.muted).child(b.text))
      .child(div().id("cc-banner-close").flex_none().p(2).rounded(4).cursor_pointer().hover((s) => s.bg(t.hover))
        .tooltip("Dismiss")
        .on_click((_e, cx) => {
          if (this.banner) this.banner = null;
          else if (this.rootsBanner) this.rootsBanner = null;
          else { this.dismissed = this.missingBanner?.text ?? null; this.missingBanner = null; }
          cx.notify();
        })
        .child(svg(ICON("x")).size(12).text_color(t.dim)));
  }

  ticketRow(row, t) {
    const reg = row.reg;
    const folded = this.folded.has(reg.path);
    const rest = reg.folder.slice(reg.ticket.length + 1);
    const front = reg.front?.ticket && reg.front.ticket !== reg.ticket ? `\nFront matter says ticket ${reg.front.ticket}.` : "";
    // A Register that cannot be read: its heading and why, with no Items to fold.
    if (row.problem) {
      return v_flex().id(`cc-${row.key}`).flex_none().w_full().h(TICKET_H + PROBLEM_H)
        .child(h_flex().flex_none().h(TICKET_H).px(PAD_X).gap(6).items_center().text_size(11).text_color(t.dim).tooltip(reg.path)
          .child(div().flex_none().font_semibold().text_color(t.muted).child(reg.ticket))
          .child(div().min_w(0).truncate().child(rest))
          .when(Boolean(row.chip), (el) => el.child(this.rootChip(row.chip, t)))
          .child(div().flex_1()))
        .child(div().id(`cc-p-${row.key}`).h(PROBLEM_H).px(PAD_X).truncate().text_size(12).text_color(t.blocked).tooltip(row.problem).child(row.problem));
    }
    // A click folds it: the list's on_item_click (rows of a lazy list hold no handlers).
    return h_flex().id(`cc-${row.key}`).flex_none().w_full().h(TICKET_H).px(PAD_X).gap(6).items_center().text_size(11).text_color(t.dim)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(`${reg.path}${front}`)
      .child(svg(ICON(folded ? "chevron-right" : "chevron-down")).size(11).flex_none().text_color(t.dim))
      .child(div().flex_none().font_semibold().text_color(t.muted).child(reg.ticket))
      .child(div().min_w(0).truncate().child(rest))
      .when(Boolean(row.chip), (el) => el.child(this.rootChip(row.chip, t)))
      .child(div().flex_1())
      .child(div().flex_none().child(`${row.open} open`));
  }

  // The Root's name on a ticket heading in two or more Roots (E3, patterns 6.3).
  rootChip(name, t) {
    return div().flex_none().h(18).px(6).rounded(4).bg(t.raised).text_size(10.5).text_color(t.dim)
      .child(h_flex().h_full().items_center().child(name));
  }

  typeRow(row, t) {
    return h_flex().flex_none().w_full().h(TYPE_H).px(PAD_X).items_end().pb(4).text_size(11).text_color(t.dim).child(row.label);
  }

  itemRow(row, t) {
    const i = row.item;
    const sel = row.key === this.sel;
    const superseded = i.ok && i.status === "superseded";
    const busy = this.busy.has(row.key);
    const chip = !i.ok ? null
      : i.status === "open" ? ["open", t.working]
      : i.status === "settled" ? ["settled", t.done]
      : [`→ ${i.by}`, t.dim];
    // A click selects it and a right-click opens its menu: the list's on_item_click and
    // on_item_secondary_click (rows of a lazy list hold no handlers).
    return h_flex().id(`cc-${row.key}`).flex_none().w_full().h(ROW_H).px(PAD_X).gap(GAP).items_center().rounded(6)
      .when(sel, (el) => el.bg(t.selected))
      .when(!sel, (el) => el.hover((s) => s.bg(t.hover)))
      .when(!i.ok, (el) => el.opacity(0.55))
      .text_color(sel ? t.foreground : superseded ? t.dim : t.muted)
      .child(this.unseen(row.reg, i) ? div().flex_none().size(6).rounded(3).bg(t.accent) : div().flex_none().w(6))
      .child(div().flex_none().w(34).text_size(12).font_semibold().text_color(superseded ? t.dim : t.foreground).child(i.code))
      .child(h_flex().flex_none().w(STATUS_W)
        .when(busy, (el) => el.child(svg(ICON("spinner")).size(12).text_color(t.dim).spin(900)))
        .when(!busy && Boolean(chip), (el) => el.child(div().flex_none().h(18).px(6).rounded(4).bg(t.raised).text_size(10.5).text_color(chip[1])
          .child(h_flex().h_full().items_center().child(chip?.[0] ?? "")))))
      // No sentence tooltip while the row menu is open: it would cover the menu's first item.
      .child(div().id(`cc-text-${row.key}`).flex_1().min_w(0).truncate()
        .when(!this.menu, (el) => el.tooltip(i.ok ? i.text : i.raw))
        .child(i.ok ? i.text : `can't read: ${i.problem}`))
      .when(i.ok, (el) => el.child(div().id(`cc-date-${row.key}`).flex_none().text_size(11).text_color(t.dim).when(!this.menu, (d) => d.tooltip(i.date)).child(i.date.slice(5))));
  }

  list(t) {
    const v = this.v;
    const line = (text, color = t.dim) => div().px(12).py(8).text_size(12).text_color(color).child(text);
    let body;
    if (!this.rootList.length) {
      body = [line(this.roots?.file ? "No Roots to read. Press , to check roots.json." : "No Roots yet. Press , to choose the docs folder your decisions live in.")];
    } else if (this.loading && !this.registers.size) body = [];
    else if (v.empty) body = [line(v.empty, v.blank ? t.muted : t.dim)];
    else body = null;
    const field = h_flex().id("cc-search").flex_none().h(SEARCH_H).mx(8).mt(8).mb(2).px(8).gap(6).items_center().rounded(6).border(1)
      .border_color(this.typing ? t.accent : t.border).bg(t.background)
      .child(Input.new(this.search).flex_1().text_size(12.5).text_color(t.foreground))
      .child(div().flex_none().text_size(11).text_color(t.dim).child("/"));
    return v_flex().size_full()
      .when(this.ready() && !v.blank, (el) => el.child(field))
      .child(body ? v_flex().id("cc-list").flex_1().min_h(0).px(4).py(4).on_mouse_down("left", () => this.focusHome()).children(body)
        : this.rowList(t));
  }

  // The rows as a lazy list: only those on screen are built. It needs a definite height, so the area
  // around it reports its own.
  rowList(t) {
    const rows = this.v.rows;
    const size = (r) => (r.kind === "item" ? ROW_H : r.kind === "type" ? TYPE_H : r.problem ? TICKET_H + PROBLEM_H : TICKET_H);
    const row = (r) => (r.kind === "ticket" ? this.ticketRow(r, t) : r.kind === "type" ? this.typeRow(r, t) : this.itemRow(r, t));
    return div().id("cc-list").flex_1().min_h(0).relative().overflow_hidden().px(4).py(4)
      .on_size_change((sz, cx) => {
        const h = sz.height / (settings()?.zoom || 1);
        if (Math.abs(this.listH - h) > 0.5) { this.listH = h; cx.notify(); }
      })
      .on_mouse_down("left", () => this.focusHome())
      .child(v_virtual_list("cc-rows", rows.length, rows.map(size), (i) => rows[i].key, (range) => rows.slice(range.start, range.end).map(row))
        .w_full().h(Math.max(ROW_H, this.listH - 8)).track_scroll(this.listScroll)
        .on_item_click((key, cx) => this.clickRow(key, cx))
        // The root places the menu: it knows where the pointer is inside the view.
        .on_item_secondary_click((key) => { if (this.v.items.some((r) => r.key === key)) this.menuFor = key; }))
      .child(Scrollbar.vertical("cc-rows").viewport_from_layout().absolute().inset_0());
  }

  // A click on a row: an Item is selected, a ticket heading folds or unfolds.
  clickRow(key, cx) {
    const r = this.v.rows.find((x) => x.key === key);
    if (!r) return;
    if (r.kind === "item") { this.pane = false; this.note = null; this.focusHome(); this.select(key, cx); return; }
    if (r.kind !== "ticket" || r.problem) return;
    const path = r.reg.path;
    if (this.folded.has(path)) this.folded.delete(path); else this.folded.add(path);
    this.focusHome();
    cx.notify();
  }

  // The Evidence pane's children, top to bottom: the head, then the state or the section's blocks.
  evidenceParts(row, ev, t) {
    const note = (text, color = t.dim) => div().text_size(12).text_color(color).child(text);
    if (!row) return [note("Select an Item to read its Evidence.")];
    const i = row.item;
    const chip = !i.ok ? null
      : i.status === "open" ? ["open", t.working]
      : i.status === "settled" ? ["settled", t.done]
      : [`→ ${i.by}`, t.dim];
    const link = ev.link ?? null;
    const change = this.changeBox(row, t);
    const head = v_flex().gap(8)
      .child(h_flex().gap(GAP).items_center()
        .child(div().flex_none().text_size(15).font_semibold().child(i.code))
        .when(Boolean(chip), (el) => el.child(div().flex_none().h(18).px(6).rounded(4).bg(t.raised).text_size(10.5).text_color(chip[1])
          .child(h_flex().h_full().items_center().child(chip[0]))))
        .when(i.ok, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(i.date)))
        .child(div().id("cc-ev-path").flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).tooltip(row.reg.path).child(this.regLine(row.reg, ev))))
      .child(div().text_size(13).child(i.ok ? i.text : `can't read: ${i.problem}`))
      .when(Boolean(change), (el) => el.child(change))
      .child(h_flex().gap(6)
        .child(this.settleButton(row, t))
        .child(this.supersedeButton(row, t))
        .child(h_flex().id("cc-talk").flex_none().h(26).px(10).gap(6).items_center().rounded(6).border(1).border_color(t.border).bg(t.surface)
          .text_size(12).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.openTalk(cx, row.key))
          .child("Talk")
          .child(div().text_color(t.dim).child("t")))
        .child(h_flex().id("cc-open").flex_none().h(26).px(10).gap(6).items_center().rounded(6).border(1).border_color(t.border).bg(t.surface)
          .text_size(12).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.open(cx))
          .child(ev.kind === "url" ? "Open in the browser" : ev.kind === "outside" ? "Open outside Herdr" : "Open in Vaultr")
          .child(div().text_color(t.dim).child("o"))))
      .when(Boolean(link), (el) => el.child(div().id("cc-ev-link").text_size(12).text_color(t.accent).cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .tooltip(ev.kind === "url" ? ev.url : ev.kind === "outside" ? ev.file : ev.path ?? "Not in the vault")
        .on_click((_e, cx) => this.open(cx))
        .child(link)));
    const out = [head];
    if (ev.kind === "unreadable") {
      out.push(TextView.markdown(`cc-raw-${row.key}`, "```\n" + i.raw + "\n```").selectable(true));
    } else if (ev.kind === "none") out.push(note("This Item has no Evidence link."));
    else if (ev.kind === "url") out.push(note(`Opens in the browser: ${ev.url}`));
    else if (ev.kind === "outside") out.push(v_flex().gap(2).child(note(`Outside your Roots: ${ev.file}`, t.muted)).child(note("o opens it outside Herdr")));
    else if (ev.kind === "missing") out.push(v_flex().gap(2).child(note(`Evidence not found: ${ev.link}`, t.muted)).child(note("o opens the Register in Vaultr")));
    else if (ev.kind === "loading") {
      out.push(h_flex().gap(6).items_center().text_size(12).text_color(t.dim)
        .child(svg(ICON("spinner")).size(12).text_color(t.dim).spin(900)).child(`Reading ${stem(ev.path)}…`));
    } else if (ev.kind === "section") {
      if (ev.notice) out.push(note(ev.notice, t.working));
      ev.blocks.forEach((b, n) => out.push(TextView.markdown(`cc-md-${ev.version}-${n}`, b).selectable(true)
        .on_link_click((url, cx) => this.follow(url, ev, cx))));
    }
    return out;
  }

  // The Evidence head's Register line: its path below the vault, or with two or more Roots
  // "<root> · <path below its docs>" (E5).
  regLine(reg, ev) {
    if (this.rootList.length < 2) return ev.reg;
    const root = this.rootOf(reg.root);
    return `${reg.root} · ${(root && below(reg.path, root.docs)) || ev.reg}`;
  }

  // What changed since the user last looked (E5 item 3): each changed field's old value in t.dim and its
  // value now. A new Item gets one line. Null when the Item is seen.
  changeBox(row, t) {
    const st = this.seen.state(row.reg.path, row.item);
    if (st.kind === "new") return div().text_size(12).text_color(t.dim).child("New since you looked.");
    if (st.kind !== "changed") return null;
    const i = row.item;
    const fields = [["status", "Status", i.status], ["date", "Date", i.date], ["text", "Sentence", i.text]].filter(([f]) => f in st.was);
    return v_flex().id("cc-change").p(10).gap(6).rounded(6).bg(t.surface).border(1).border_color(t.border)
      .child(div().text_size(11).text_color(t.dim).child("Changed since you looked"))
      .children(fields.map(([f, label, now]) => h_flex().gap(GAP).items_start().text_size(12)
        .child(div().flex_none().w(CHANGE_LABEL_W).text_size(11).text_color(t.dim).child(label))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_color(t.dim).child(`was ${st.was[f]}`))
          .child(div().text_color(t.foreground).child(`now ${now}`)))));
  }

  // "Settle s" or "Reopen s", disabled for a superseded or unreadable Item.
  settleButton(row, t) {
    const can = toggleable(row.item);
    const busy = this.busy.has(row.key);
    return h_flex().id("cc-settle").flex_none().h(26).px(10).gap(6).items_center().rounded(6).border(1).border_color(t.border).bg(t.surface)
      .text_size(12).text_color(can.ok ? t.foreground : t.dim)
      .when(can.ok && !busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => { this.note = null; this.settle(cx, row.key); }))
      .when(!can.ok, (el) => el.tooltip(can.why))
      .when(busy, (el) => el.child(svg(ICON("spinner")).size(12).text_color(t.dim).spin(900)))
      .child(can.label)
      .child(div().text_color(t.dim).child("s"));
  }

  // "Supersede x", disabled for a superseded or unreadable Item.
  supersedeButton(row, t) {
    const can = supersedable(row.item);
    return h_flex().id("cc-supersede").flex_none().h(26).px(10).gap(6).items_center().rounded(6).border(1).border_color(t.border).bg(t.surface)
      .text_size(12).text_color(can.ok ? t.foreground : t.dim)
      .when(can.ok, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.openSupersede(cx, row.key)))
      .when(!can.ok, (el) => el.tooltip(can.why))
      .child("Supersede")
      .child(div().text_color(t.dim).child("x"));
  }

  // The shipped confirm's buttons (patterns 7.4): the action on t.solid, Cancel on t.raised.
  askButton(id, label, t, on, { primary = false, busy = false } = {}) {
    return h_flex().id(id).flex_none().h(ASK_BTN_H).px(14).gap(6).items_center().rounded(8).text_size(12.5)
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .when(!primary, (el) => el.border(1).border_color(t.input))
      .when(!busy, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(on))
      .when(busy, (el) => el.child(svg(ICON("spinner")).size(12).text_color(primary ? t.solid_foreground : t.dim).spin(900)))
      .child(label);
  }

  // The ask strip for n and x, in place of the footer (E6): the step's title, its field or choices,
  // and Cancel and Next or Save.
  askStrip(t) {
    const a = this.ask;
    if (a.kind === "talk") return this.talkStrip(t);
    if (a.kind === "name") return this.nameStrip(t);
    if (a.kind === "confirm") {
      return v_flex().id("cc-ask").flex_none().px(12).pt(10).pb(12).gap(8).border_t(1).border_color(t.border).bg(t.raised)
        .child(h_flex().items_center().gap(GAP)
          .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(a.title))
          .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc")))
        .child(div().text_size(12.5).text_color(t.muted).child(a.detail))
        .child(h_flex().justify_end().gap(8)
          .child(this.askButton("cc-ask-cancel", "Cancel", t, (_e, cx) => { this.pending = null; this.closeAsk(cx); }))
          .child(this.askButton("cc-ask-ok", "Confirm", t, (_e, cx) => this.confirmed(cx), { primary: true })));
    }
    const code = this.askCode();
    const fresh = a.kind === "supersede" ? `${code} supersedes ${a.old}` : `New ${code}`;
    const title = a.step === "type" ? "New Item: type"
      : a.step === "pick" ? `Supersede ${a.old} with`
      : a.step === "text" ? `${fresh}: sentence` : `${fresh}: Evidence`;
    const last = a.step === "evidence" || (a.step === "pick" && !this.askChoices()[a.at]?.fresh);
    const field = (state) => Input.new(state).h(FIELD_H).flex_none().px(10).rounded(9).border_1().border_color(t.accent).bg(t.background)
      .text_size(12.8).text_color(t.foreground);
    let body;
    if (a.step === "type") {
      body = h_flex().flex_wrap().gap(6).children(ASK_TYPES.map((l) => h_flex().id(`cc-ask-type-${l}`).flex_none().h(ASK_BTN_H).px(12).gap(6).items_center().rounded(8)
        .border(1).border_color(a.letter === l ? t.accent : t.input).bg(a.letter === l ? t.selected : t.raised)
        .cursor_pointer().hover((s) => s.opacity(0.88))
        .on_click((_e, cx) => { a.letter = l; this.askStep("text", cx); })
        .child(div().font_semibold().text_color(t.accent).child(l.toLowerCase()))
        .child(div().text_size(12.5).child(ONE[l]))));
    } else if (a.step === "pick") {
      const choices = this.askChoices();
      // A fixed height: a max_h list clips but does not scroll.
      body = v_flex().id("cc-ask-pick").flex_none().h(PICK_ROW * Math.min(PICK_MAX, choices.length)).overflow_y_scrollbar().track_scroll(this.pickScroll)
        .children(choices.map((c, n) => h_flex().id(`cc-ask-pick-${c.code}`).flex_none().h(PICK_ROW).px(8).gap(GAP).items_center().rounded(6)
          .when(n === a.at, (el) => el.bg(t.selected))
          .when(n !== a.at, (el) => el.hover((s) => s.bg(t.hover)))
          .cursor_pointer()
          .on_click((_e, cx) => { a.at = n; this.askNext(cx); })
          .child(div().flex_none().when(!c.fresh, (d) => d.w(34)).text_size(12).font_semibold().child(c.fresh ? `New ${ONE[a.letter].toLowerCase()} (${c.code})` : c.code))
          .when(!c.fresh, (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(c.text)))));
    } else if (a.step === "text") {
      const words = this.askText.value().trim().split(/\s+/).filter(Boolean).length;
      body = v_flex().gap(4).child(field(this.askText))
        .child(div().text_size(11).text_color(words > LONG ? t.working : t.dim)
          .child(`${words} ${words === 1 ? "word" : "words"}${words > LONG ? ". One sentence reads best." : ""}`));
    } else body = field(this.askEv);
    return v_flex().id("cc-ask").flex_none().px(12).pt(10).pb(12).gap(8).border_t(1).border_color(t.border).bg(t.raised)
      .child(h_flex().items_center().gap(GAP)
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(title))
        .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc")))
      .child(body)
      .when(Boolean(a.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(a.error)))
      .child(h_flex().justify_end().gap(8)
        .child(this.askButton("cc-ask-cancel", "Cancel", t, (_e, cx) => this.closeAsk(cx)))
        .when(a.step !== "type", (el) => el.child(this.askButton("cc-ask-ok", last ? "Save" : "Next", t, (_e, cx) => this.askNext(cx), { primary: true, busy: a.saving }))));
  }

  // The ask strip for t: the target line (or the agent list), the field, Cancel and Send.
  talkStrip(t) {
    const a = this.ask;
    const all = this.talkAgents(a.reg);
    const to = all.find((x) => x.address === a.target);
    const dot = (status) => div().flex_none().size(6).rounded(3).bg(t[status] ?? t.unknown);
    const where = (x) => `${x.space_name} · ${x.tab_name}`;
    let body;
    if (a.list) {
      const groups = targetGroups(all, a.ticket);
      const choices = groups.flatMap((g) => g.agents);
      const rows = [];
      for (const g of groups) {
        rows.push(h_flex().flex_none().h(TYPE_H).px(8).items_end().pb(4).text_size(11).text_color(t.dim).child(`${g.label} ${g.agents.length}`));
        for (const x of g.agents) {
          const n = choices.indexOf(x);
          rows.push(h_flex().id(`cc-talk-to-${x.address}`).flex_none().h(PICK_ROW).px(8).gap(GAP).items_center().rounded(6)
            .when(n === a.at, (el) => el.bg(t.selected))
            .when(n !== a.at, (el) => el.hover((s) => s.bg(t.hover)))
            .cursor_pointer()
            .on_click((_e, cx) => { a.at = n; this.pickTarget(x, cx); })
            .child(dot(x.status))
            .child(div().flex_none().text_size(12).font_semibold().child(agentName(x)))
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(where(x)))
            .when(x.address === a.target, (el) => el.child(svg(ICON("check")).size(12).flex_none().text_color(t.dim))));
        }
      }
      const h = groups.length * TYPE_H + Math.min(PICK_MAX, choices.length) * PICK_ROW;
      body = v_flex().id("cc-talk-list").flex_none().h(h).overflow_y_scrollbar().track_scroll(this.talkScroll).children(rows);
    } else {
      body = v_flex().gap(8)
        .child(h_flex().id("cc-talk-target").gap(6).items_center().text_size(12).text_color(t.muted).cursor_pointer()
          .hover((s) => s.text_color(t.foreground))
          .tooltip("Pick another agent (tab)")
          .on_click((_e, cx) => this.toggleTalkList(cx))
          .child(dot(to?.status))
          .child(div().flex_1().min_w(0).truncate().child(to ? `To: ${agentName(to)} · ${where(to)}` : "To: nobody yet"))
          .child(div().flex_none().text_size(11).text_color(t.dim).child("tab")))
        .child(Input.new(this.askTalk).h(FIELD_H).flex_none().px(10).rounded(9).border_1().border_color(a.error ? t.blocked : t.accent).bg(t.background)
          .text_size(12.8).text_color(t.foreground).when(a.saving, (el) => el.opacity(0.6)));
    }
    return v_flex().id("cc-ask").flex_none().px(12).pt(10).pb(12).gap(8).border_t(1).border_color(t.border).bg(t.raised)
      .child(h_flex().items_center().gap(GAP)
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(`Talk about ${a.code}`))
        .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc")))
      .child(body)
      .when(Boolean(a.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(a.error)))
      .child(h_flex().justify_end().gap(8)
        .child(this.askButton("cc-ask-cancel", "Cancel", t, (_e, cx) => { if (!a.saving) this.closeAsk(cx); }))
        .when(!a.list, (el) => el.child(this.askButton("cc-ask-ok", "Send", t, (_e, cx) => this.askNext(cx), { primary: true, busy: a.saving }))));
  }

  // The name prompt for a new or renamed Root, in the ask strip's place (patterns 7.5).
  nameStrip(t) {
    const a = this.ask;
    const title = a.purpose === "add" ? "Name the new Root" : `Rename ${a.from}`;
    const hint = a.purpose === "add" ? `${a.docs} · ${layoutWords(a.layout)}. 1 to 32 lowercase letters, digits or -.` : "1 to 32 lowercase letters, digits or -. The skill's --root takes it.";
    return v_flex().id("cc-ask").flex_none().px(12).pt(10).pb(12).gap(8).border_t(1).border_color(t.border).bg(t.raised)
      .child(h_flex().items_center().gap(GAP)
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(title))
        .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc")))
      .child(Input.new(this.askName).h(FIELD_H).flex_none().px(10).rounded(9).border_1().border_color(a.error ? t.blocked : t.accent).bg(t.background)
        .text_size(12.8).text_color(t.foreground))
      .child(div().text_size(11).text_color(t.dim).truncate().child(hint))
      .when(Boolean(a.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(a.error)))
      .child(h_flex().justify_end().gap(8)
        .child(this.askButton("cc-ask-cancel", "Cancel", t, (_e, cx) => this.closeAsk(cx)))
        .child(this.askButton("cc-ask-ok", "Save", t, (_e, cx) => this.askNext(cx), { primary: true, busy: this.rootsBusy })));
  }

  // E11: the Root list on the left, the selected Root's detail on the right. Narrow: they take turns.
  rootsBody(t) {
    const line = (text, color = t.dim) => div().px(12).py(8).text_size(12).text_color(color).child(text);
    if (!this.roots) {
      return v_flex().flex_1().min_h(0).child(h_flex().px(12).py(8).gap(6).items_center().text_size(12).text_color(t.dim)
        .child(svg(ICON("spinner")).size(12).text_color(t.dim).spin(900)).child("Reading roots.json…"));
    }
    const list = this.screenEntries();
    if (this.rs.at >= list.length) this.rs.at = Math.max(0, list.length - 1);
    const e = list[this.rs.at] ?? null;
    const narrow = this.narrow();
    const missing = new Set(this.missingRoots().map((r) => r.name));
    const showList = !narrow || this.rs.side !== "detail" || !e;
    const showDetail = Boolean(e) && (!narrow || this.rs.side === "detail");
    const under = !this.roots.file && list.length ? "No roots.json yet. Your vault is the only Root. Press n to add a home repo's docs folder."
      : !list.length ? (this.roots.invalid ? "roots.json is not valid and was never read. Press o to open it."
        : this.roots.file ? "roots.json lists no Roots. Press n to choose the docs folder your decisions live in." : "No Roots yet. Press n to choose the docs folder your decisions live in.")
      : null;
    const rows = list.map((x, n) => this.rootRow(x, n, missing, t));
    const left = v_flex().id("cc-roots").flex_1().min_h(0).px(4).py(4).overflow_y_scrollbar().track_scroll(this.rootsScroll)
      .on_mouse_down("left", () => this.focusHome())
      .children(rows)
      .when(Boolean(under), (el) => el.child(line(under)));
    return h_flex().flex_1().min_h(0)
      .when(showList, (el) => el.child(div().h_full().flex_1().min_w(narrow ? 0 : ROOTS_MIN).when(!narrow, (d) => d.max_w("40%")).child(left)))
      .when(showDetail, (el) => el.child(div().h_full().flex_1().min_w(0).when(!narrow, (d) => d.border_l(1).border_color(t.border))
        .child(this.rootDetail(e, missing, narrow, t))));
  }

  // A Root's row: its dot, name, then fallback, layout and Register count (patterns 8.2, 6.8).
  rootRow(e, n, missing, t) {
    const sel = n === this.rs.at;
    const state = this.entryState(e, missing);
    const dot = state === "ok" ? t.done : state === "far" ? t.working : t.blocked;
    const why = state === "error" ? e.error : state === "missing" ? "Docs folder not found" : state === "far" ? "Not readable from Herdr" : "Readable";
    const fallback = this.field(e, "fallback") === true;
    const count = e.root ? this.countIn(e.name) : null;
    return h_flex().id(`cc-root-${n}`).flex_none().h(ROW_H).px(PAD_X).gap(GAP).items_center().rounded(6).cursor_pointer()
      .when(sel, (el) => el.bg(t.selected))
      .when(!sel, (el) => el.hover((s) => s.bg(t.hover)))
      .when(Boolean(this.roots?.invalid), (el) => el.opacity(0.55))
      .text_color(sel ? t.foreground : t.muted)
      .on_click((_e, cx) => { this.rs.at = n; this.rs.field = 0; this.rs.side = this.narrow() ? "detail" : "list"; this.note = null; this.focusHome(); cx.notify(); })
      // The root opens the menu where the pointer is (as the Items' right-click).
      .on_mouse_down("right", () => { this.menuFor = `root:${n}`; })
      .child(div().id(`cc-root-dot-${n}`).flex_none().size(6).rounded(3).bg(dot).tooltip(why))
      .child(div().flex_1().min_w(0).truncate().child(e.setting ? `${e.name} (from your old setting)` : e.name))
      .child(h_flex().flex_none().gap(8).text_size(11).text_color(t.dim)
        .when(fallback, (el) => el.child(div().child("fallback")))
        .child(div().child(layoutWords(this.field(e, "layout") ?? "flat")))
        .when(count != null, (el) => el.child(div().id(`cc-root-count-${n}`).tooltip(`${count} ${count === 1 ? "Register" : "Registers"}`).child(String(count)))));
  }

  // The selected Root's fields, its Covered repos and its buttons. A click on a field edits it.
  rootDetail(e, missing, narrow, t) {
    const rows = this.detailRows(e);
    const locked = Boolean(this.roots?.invalid);
    const inDetail = this.rs.side === "detail";
    const layout = this.field(e, "layout") ?? "flat";
    const fallback = this.field(e, "fallback") === true;
    const state = this.entryState(e, missing);
    const docs = this.field(e, "docs");
    const head = [];
    if (state === "error") head.push(div().text_size(12).text_color(t.blocked).child(`${e.error}.`));
    else if (state === "missing") head.push(div().text_size(12).text_color(t.working).child(`Docs folder not found: ${docs}. Press enter on Docs to choose it again.`));
    else if (state === "far") head.push(div().text_size(12).text_color(t.working).child(`Command Centr can't list ${docs} in WSL mode. The skill can still use it. Use a folder on a Windows drive to see it here.`));
    // Repos listed by another Root too (a warning: the skill asks which Root there).
    const others = new Map();
    for (const x of this.screenEntries()) {
      if (x.index === e.index || !x.root) continue;
      for (const p of x.root.repos) { const k = pathKey(p); if (!others.has(k)) others.set(k, x.name); }
    }
    const value = (row) => {
      if (row.id === "name") return e.name;
      if (row.id === "layout") return layout === "repo" ? "by repo: <repo>/<id>-<slug>/" : "flat: <id>-<slug>/";
      return this.field(e, row.id);
    };
    const LABEL = { name: "Name", docs: "Docs", vault: "Vault", home: "Home", layout: "Layout", fallback: "Fallback" };
    const button = (id, label, key, on, { disabled = false, tip = null } = {}) => h_flex().id(id).flex_none().h(BTN_H).px(10).gap(6).items_center().rounded(6)
      .border(1).border_color(t.border).bg(t.surface).text_size(12).text_color(disabled ? t.dim : t.foreground)
      .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(on))
      .when(disabled, (el) => el.opacity(0.55))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .child(label).child(div().text_color(t.dim).child(key));
    const select = (n) => { this.rs.side = "detail"; this.rs.field = n; this.note = null; this.focusHome(); };
    const fieldRow = (row, n) => {
      const sel = inDetail && n === this.rs.field;
      const v = value(row);
      const el0 = h_flex().id(`cc-field-${row.id}`).flex_none().h(ROW_H).px(PAD_X).gap(GAP).items_center().rounded(6)
        .when(sel, (el) => el.bg(t.selected))
        .when(!sel, (el) => el.hover((s) => s.bg(t.hover)))
        .child(div().flex_none().w(FIELD_LABEL_W).text_size(11).text_color(t.dim).child(LABEL[row.id]));
      if (row.id === "fallback") {
        return el0.child(fallback ? div().flex_1().text_size(12.5).child("yes")
          : h_flex().flex_1().child(button("cc-make-fallback", "Make fallback", "p", (_e, cx) => { select(n); this.makeFallback(e, cx); cx.notify(); },
            { disabled: locked, tip: locked ? LOCKED : "This Root takes a Register when no home matches (p)" })));
      }
      const path = row.id !== "name" && row.id !== "layout";
      return el0.cursor_pointer()
        .when(locked, (el) => el.tooltip(LOCKED))
        // A click selects; a click on the selected row edits, as enter does (patterns 5.1, 8.27).
        .on_click((_e, cx) => { const again = sel; select(n); if (again && !locked) this.editField(e, row, cx); cx.notify(); })
        .child(div().id(`cc-field-v-${row.id}`).flex_1().min_w(0).truncate().text_size(12.5).text_color(v == null ? t.dim : t.foreground)
          .when(path && v != null && !locked, (el) => el.tooltip(String(v)))
          .child(v == null ? (row.id === "home" ? "none" : "") : String(v)));
    };
    const repoRow = (row, n) => {
      const sel = inDetail && n === this.rs.field;
      const k = pathKey(row.path);
      const gone = this.repoFound.get(k) === false;
      const also = others.get(k);
      return h_flex().id(`cc-repo-${row.at}`).flex_none().h(ROW_H).px(PAD_X).gap(GAP).items_center().rounded(6).cursor_pointer()
        .when(sel, (el) => el.bg(t.selected))
        .when(!sel, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => { select(n); cx.notify(); })
        .child(svg(ICON("git-branch")).size(12).flex_none().text_color(t.dim))
        .child(div().flex_none().text_size(12.5).text_color(t.foreground).child(base(slash(row.path).replace(/\/+$/, ""))))
        .child(div().id(`cc-repo-path-${row.at}`).flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).tooltip(row.path).child(row.path))
        .when(gone, (el) => el.child(div().flex_none().text_size(11).text_color(t.working).child("not found")))
        .when(Boolean(also), (el) => el.child(div().id(`cc-repo-also-${row.at}`).flex_none().text_size(11).text_color(t.working)
          .tooltip("The skill asks which Root when it runs in this repo.").child(`also in ${also}`)));
    };
    const fields = rows.filter((r) => r.id !== "repo");
    const repos = rows.filter((r) => r.id === "repo");
    const onRepo = inDetail && rows[this.rs.field]?.id === "repo";
    const removeTip = locked ? LOCKED : onRepo ? "Remove the selected repo (x)" : fallback ? "Make another Root the fallback first." : `Remove the Root ${e.name} (x)`;
    const body = v_flex().id("cc-root-detail").flex_1().min_h(0).p(EV_PAD).gap(4).overflow_y_scrollbar().track_scroll(this.detailScroll)
      .on_mouse_down("left", () => this.focusHome())
      .children(head)
      .children(fields.map((r) => fieldRow(r, rows.indexOf(r))))
      .when(layout === "flat", (el) => el
        .child(h_flex().flex_none().h(TYPE_H).px(PAD_X).gap(6).items_end().pb(4).text_size(11).text_color(t.dim)
          .child("Repos").child(div().child(String(repos.length))))
        .children(repos.map((r) => repoRow(r, rows.indexOf(r))))
        .when(!repos.length, (el) => el.child(div().px(PAD_X).py(4).text_size(12).text_color(t.dim).child(`No repos yet. Press n to add one ${e.name} covers.`))))
      .child(h_flex().flex_none().pt(8).px(PAD_X).gap(6)
        .when(layout === "flat", (el) => el.child(button("cc-add-repo", "Add repo", "n", (_e, cx) => { this.rs.side = "detail"; this.addRepoFlow(e, cx); cx.notify(); },
          { disabled: locked, tip: locked ? LOCKED : `Pick a repo folder ${e.name} covers (n)` })))
        .child(button("cc-remove", "Remove", "x", (_e, cx) => {
          const row = onRepo ? rows[this.rs.field] : null;
          if (row) this.removeRepoAt(e, row.at, cx); else this.askRemove(e, cx);
          cx.notify();
        }, { disabled: locked || (!onRepo && fallback), tip: removeTip })));
    return v_flex().size_full()
      .when(narrow, (el) => el.child(h_flex().id("cc-roots-back").flex_none().h(BACK_H).px(10).gap(8).items_center().border_b(1).border_color(t.border)
        .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { this.rs.side = "list"; this.focusHome(); cx.notify(); })
        .child(div().flex_none().child("←"))
        .child(div().min_w(0).truncate().child("Back to Roots"))))
      .child(body);
  }

  // The row menu, drawn over the view at the pointer. A press outside it closes it.
  menuPopup(t) {
    const m = this.menu;
    const items = this.menuItems(m.key);
    const zoom = settings()?.zoom || 1;
    const h = items.length * MENU_ROW + 2 * MENU_PAD + 2;
    const w = (this.size?.width ?? 0) / zoom, vh = (this.size?.height ?? 0) / zoom;
    const left = Math.max(EDGE, w ? Math.min(m.x, w - MENU_W - EDGE) : m.x);
    const top = Math.max(EDGE, vh ? (m.y + h <= vh - EDGE ? m.y : m.y - h) : m.y);
    const panel = v_flex().id("cc-menu").absolute().top(top).left(left).w(MENU_W).p(MENU_PAD)
      .bg(t.popover).rounded(8).border(1).border_color(t.border).shadow_lg().text_size(12.5)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_down("right", (_e, cx) => cx.stop_propagation())
      .children(items.map((item, n) => h_flex().id(`cc-menu-${item.id}`).flex_none().h(MENU_ROW).px(8).gap(8).items_center().rounded(7)
        .text_color(item.disabled ? t.dim : t.foreground)
        .when(n === m.at && !item.disabled, (el) => el.bg(t.selected))
        .when(!item.disabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.chooseMenu(item, cx)))
        .when(Boolean(item.disabled && item.why), (el) => el.tooltip(item.why))
        .child(div().flex_1().min_w(0).truncate().child(item.label))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(item.key))));
    return div().id("cc-menu-around").absolute().inset_0()
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.closeMenu(cx); })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.closeMenu(cx); })
      .child(panel);
  }

  // The selected Item's Evidence. Each part is a child of the scroll area, measured for j/k (evStep).
  evidencePane(t, narrow, cx) {
    const row = this.v.items.find((r) => r.key === this.sel) ?? null;
    if ((row?.key ?? null) !== this.evKey) {
      // A new Item starts at its top. (A new handle cannot be made during render.)
      this.evKey = row?.key ?? null;
      this.evScroll.scroll_to_item(0);
    }
    const zoom = settings()?.zoom || 1;
    const parts = this.evidenceParts(row, this.evidence(row, cx), t);
    this.evH.length = parts.length;
    const children = parts.map((el, n) => div().id(`cc-ev-part-${n}`).flex_none()
      .on_size_change((size) => { this.evH[n] = size.height / zoom; })
      .child(el));
    return v_flex().size_full()
      .when(narrow, (el) => el.child(h_flex().id("cc-back").flex_none().h(BACK_H).px(10).gap(8).items_center().border_b(1).border_color(t.border)
        .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => this.toList(cx))
        .child(div().flex_none().child("←"))
        .child(div().min_w(0).truncate().child("Back to the list"))))
      .child(v_flex().id("cc-ev").flex_1().min_h(0).p(EV_PAD).gap(EV_GAP).overflow_y_scrollbar().track_scroll(this.evScroll)
        .on_mouse_down("left", (_e, cx) => { if (!this.pane) { this.pane = true; cx.notify(); } this.focusHome(); })
        .children(children));
  }

  footer(t) {
    // Every hint is clickable and runs what its key does (patterns 8.7).
    const hint = ([k, what, action]) => h_flex().id(`cc-hint-${what}`).flex_none().gap(5).px(3).rounded(4)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { this.note = null; this.act(action, cx); })
      .child(div().font_semibold().text_color(t.accent).child(k)).child(div().text_color(t.dim).child(what));
    const key = ([k, what]) => h_flex().gap(8).items_start()
      .child(div().flex_none().w(HELP_KEY_W).font_semibold().text_color(t.accent).child(k))
      .child(div().flex_1().min_w(0).text_color(t.muted).child(what));
    // One Root: its vault, as before. Several: how many, and how many cannot be read (E8).
    const n = this.rootList.length;
    const one = n === 1 ? this.rootList[0] : null;
    const missing = this.missingRoots().length;
    const focusedView = n > 1 && this.state?.roots === "focused";
    const shown = focusedView ? shownRegisters([...this.registers.values()], this.state, this.rootsView()).length : this.registers.size;
    const regs = `${shown} ${shown === 1 ? "register" : "registers"}`;
    const label = focusedView ? `${this.focusedRoot()} · ${regs}`
      : n > 1 ? `${n} roots · ${regs}${missing ? ` · ${missing} missing` : ""}` : `${one ? base(one.vault) : "no vault"} · ${regs}`;
    const tip = n > 1 ? `${this.rootList.map((r) => `${r.name}: ${r.docs}`).join("\n")}\nListed in ${rootsPath()}. The Roots screen (,)`
      : one ? `${one.vault}\nThe Roots screen (,)` : "The Roots screen (,)";
    const live = this.ready();
    const narrow = this.narrow();
    // ? replaces the footer line with every key, by group, on t.raised (patterns 8.8).
    const help = h_flex().id("cc-help").flex_none().items_start().px(12).pt(8).pb(10).gap(20)
      .bg(t.raised).border_t(1).border_color(t.border).text_size(11)
      .children((this.rootsOpen ? ROOT_KEYS : KEYS).map((col) => v_flex().flex_1().min_w(0).gap(8).children(col.map(([group, rows]) => v_flex().gap(1)
        .child(div().text_color(t.dim).pb(1).child(group))
        .children(rows.filter(([k]) => k !== "1 / 2" || n > 1).map(key))))));
    return v_flex().flex_none()
      .when(this.help, (el) => el.child(help))
      // Narrow: the legend wraps onto more lines instead of running into the vault label (patterns 2.11).
      .child(h_flex().min_h(FOOT_H).px(12).gap(12).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
        .when(narrow, (el) => el.py(4))
        .child(this.note
          ? div().flex_1().min_w(0).truncate().text_color(t.dim).child(this.note)
          : h_flex().flex_1().min_w(0).gap(9).items_center().when(narrow, (el) => el.flex_wrap()).when(!narrow, (el) => el.overflow_hidden())
            .children(this.help ? [hint(["?", "hide keys", "help"])] : this.rootsOpen ? ROOTS_CORE.map(hint)
              : live ? (this.pane ? PANE_CORE : CORE).map(hint) : [hint([",", "roots", "roots"]), hint(["?", "keys", "help"])]))
        .child(div().id("cc-vault").flex_none().cursor_pointer().hover((s) => s.text_color(t.foreground))
          .tooltip(tip)
          .on_click((_e, cx) => this.openRoots(cx))
          .child(label)));
  }

  render(cx) {
    const t = theme();
    // Another copy chose a vault (the settings, when there is no roots.json).
    if (!checking() && this.roots && !this.roots.file && configured() !== this.settingVault) {
      this.settingVault = configured();
      this.reload(cx, true, true);
    }
    this.loading = !this.roots || [...this.groups.values()].some((g) => g.loading);
    for (const g of this.groups.values()) if (g.polling && !g.poll && !g.dead && win()?.visible) this.resumePoll(g, cx);
    if (this.rootsPolling && !this.rootsPoll && win()?.visible) this.resumeRootsPoll(cx);
    // The Vaultr this copy opened has closed: take the keyboard back (TF1).
    if (this.vaultrOpen != null && vaultrClosed() !== this.vaultrOpen) {
      this.vaultrOpen = null;
      cx.spawn(async (cx) => { await null; if (!this.typing) this.focusHome(); cx.notify(); });
    }
    const regs = [...this.registers.values()];
    // Another copy's marks show from here: the seen store is read once per Register per render.
    this.seen.sync();
    // The cursor moved since the last render: the Item it left is seen.
    this.leave();
    // The focused space decides the scope while nothing is chosen, and again when it changes.
    // Its Root decides the view the same way: Focused when it is in a Home root, else Global.
    if (!this.loading) {
      const { space, ticket, home, tie } = this.focusNow(cx);
      this.spaceTie = tie;
      // Talk groups agents by their space's Root: their folders' main checkouts are asked for ahead.
      if (this.rootList.length > 1) for (const sp of new Set(agents().map((x) => x.space))) { const space = spaces().find((x) => x.id === sp); if (space) this.learnTops(space, this.spaceCwds(space), cx); }
      // The same space and ticket with its Home root or focus newly known (a late git answer): only
      // the view follows; This ticket or All tickets, the filters and the selection stay (Q62).
      const now = { space, ticket, home };
      const step = focusStep(this.focusSeen, now, Boolean(this.state));
      this.focusSeen = now;
      if (step === "reset") {
        this.ticket = ticket;
        this.spaceHome = home;
        this.state = initialState(ticket, home ? "focused" : "all");
        this.sel = null;
        // A new scope starts with no search: the field empties after this render.
        if (this.search.value()) cx.spawn(async (cx) => { this.syncSearch(); cx.notify(); });
      } else if (step === "view") {
        this.ticket = ticket;
        if (home !== this.spaceHome) this.state = setRoots(this.state, home ? "focused" : "all");
        this.spaceHome = home;
      }
    }
    this.v = this.state ? view(regs, this.state, this.ticket, this.folded, (r, i) => this.unseen(r, i), this.rootsView()) : { rows: [], items: [], total: 0, empty: null, blank: false };
    // A Register a roots.json change walked again: the same Item by { root, ticket, code }, also over
    // the cursor start the walk's wait gave. A settled Item the filter now hides: its neighbour.
    // Otherwise the cursor start.
    const picked = pickSel({ items: this.v.items, sel: this.sel, restore: this.restore, auto: this.restoreAuto, after: this.after,
      loading: this.loading, start: () => cursorStart(this.v, this.ticket) });
    this.sel = picked.sel;
    this.restore = picked.restore;
    this.restoreAuto = picked.auto;
    if (picked.moved) {
      const at = this.v.rows.findIndex((r) => r.key === this.sel);
      if (at >= 0) this.listScroll.scroll_to_item(at);
    }
    this.after = null;
    if (this.reveal) {
      const at = this.v.rows.findIndex((r) => r.key === this.reveal);
      if (at >= 0) this.listScroll.scroll_to_item(at);
      this.reveal = null;
    }
    this.leave();
    const cur = this.v.items.find((r) => r.key === this.sel);
    this.lastSel = cur ? { key: cur.key, path: cur.reg.path, code: cur.item.code } : null;
    if (this.menu && (String(this.menu.key).startsWith("root:") ? !this.rootsOpen : !this.v.items.some((r) => r.key === this.menu.key))) this.menu = null;
    if (this.rootsOpen) this.checkRepos(cx);
    // The Register the ask writes to is gone, or its Item to supersede no longer can be.
    if (this.ask && !this.ask.saving && this.ask.kind !== "name" && this.ask.kind !== "confirm") {
      const reg = this.askRegister(this.ask.path);
      const old = this.ask.old && reg?.items.find((i) => i.ok && i.code === this.ask.old);
      if (!reg || (this.ask.old && (!old || !supersedable(old).ok))) { this.ask = null; this.note = "The Item changed on disk, so the ask closed."; this.handle.focus(); }
    }
    const narrow = this.narrow();
    const surface = props()?.overlay ? t.popover : t.background;
    const body = this.rootsOpen ? this.rootsBody(t)
      : this.error
      ? v_flex().flex_1().min_h(0).px(12).py(8).gap(4).text_size(12)
        .child(div().text_color(t.muted).child(this.error))
        .child(div().text_color(t.dim).child("Press , to check your Roots."))
      // Below 620px the list and the Evidence take turns.
      : h_flex().flex_1().min_h(0)
        .when(!narrow || !this.pane, (el) => el.child(div().h_full().flex_1().min_w(narrow ? 0 : LIST_MIN).when(!narrow, (d) => d.max_w("46%")).child(this.list(t))))
        .when(!narrow || this.pane, (el) => el.child(div().h_full().flex_1().min_w(0).when(!narrow, (d) => d.border_l(1).border_color(t.border))
          .child(this.evidencePane(t, narrow, cx))));
    return v_flex().id("command-centr").key_context("CommandCentr").track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .on_action("command-centr::Escape", (_e, cx) => this.escape(cx))
      .on_action("command-centr::Tab", (_e, cx) => {
        if (this.typing && !this.ask) { this.handle.focus(); cx.notify(); return; }
        if (this.ask) { if (this.ask.kind === "talk") this.toggleTalkList(cx); return; }
        // The Roots screen: tab goes back to the list, or into the detail from it.
        if (this.rootsOpen) { if (!this.menu) { this.rs.side = this.rs.side === "detail" || !this.selectedEntry() ? "list" : "detail"; cx.notify(); } return; }
        if (this.pane) this.toList(cx); else if (this.ready()) this.toPane(cx);
      })
      .on_action("command-centr::Rename", (_e, cx) => { if (this.rootsOpen && !this.ask && !this.menu) { this.renameSelected(cx); cx.notify(); } })
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .on_mouse_down("right", (e, cx) => {
        const key = this.menuFor;
        this.menuFor = null;
        if (!key) return;
        const zoom = settings()?.zoom || 1;
        const p = e.local_position ?? (e.position && e.bounds ? { x: e.position.x - e.bounds.x, y: e.position.y - e.bounds.y } : { x: 12 * zoom, y: (HEAD_H + 8) * zoom });
        if (key.startsWith("root:")) this.openRootMenu(key, p.x / zoom, p.y / zoom, cx);
        else this.openMenu(key, p.x / zoom, p.y / zoom, cx);
      })
      .size_full().bg(surface).text_color(t.foreground).text_size(13)
      .child(this.header(t))
      .when(Boolean(this.shownBanner()), (el) => el.child(this.bannerRow(t)))
      .child(body)
      .child(this.ask ? this.askStrip(t) : this.footer(t))
      .when(Boolean(this.menu), (el) => el.child(this.menuPopup(t)));
  }
}
