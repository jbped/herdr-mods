// What Command Centr lists: the ticket a space names, the scope and filters, the order, the header
// count and where the cursor starts. Pure, so node can test it.
import { LETTERS, ticketOf, pathTickets, branchTickets } from "./register.js";
import { placeRoot, pathKey, within } from "./roots.js";

export const STATUSES = ["all", "open", "settled", "superseded"];
export const TYPE_NAMES = { Q: "Questions", R: "Risks", O: "Options", D: "Decisions", F: "Findings" };

// A branch or a folder -> the ticket id it names, or null.
export const ticketIn = ticketOf;

const segments = (p) => (p ? String(p).replace(/\\/g, "/").split("/").filter(Boolean) : []);

// The repo a Register counts for: its repo folder, or a flat Register's front matter repo:.
// Short ids: an id of 1 to 3 digits.
const short = (id) => id.length < 4;

// The space's Root by D8 (#96): steps 1 and 2 of the Root order over the space's folder, then its pane
// folders, in order. commonTops: Map pathKey(folder) -> the folder above its git common dir (the main
// checkout), for a worktree placed outside its repo; a folder not in it is matched by prefix alone.
// A space on another Machine has none: Roots list this computer's paths. A tie at a step picks none.
// -> { root, step } | null
export function spaceRoot(space, paneCwds, roots, commonTops = new Map()) {
  if (!space || space.machine || !roots?.length) return null;
  for (const cwd of [space.folder, ...(paneCwds ?? [])].filter(Boolean)) {
    const at = placeRoot({ cwd, commonTop: commonTops.get(pathKey(cwd)) ?? null }, roots);
    if (at?.kind === "root") return { root: at.root, step: at.step };
    if (at) return null;
  }
  return null;
}

// space: { branch, folder, machine }. paneCwds: the live folders of the space's panes. registers: the
// { root, ticket, repo, layout } of every Register. roots: every Root, the Fallback root marked fallback.
// commonTops: as spaceRoot. -> the focus { root, ticket, repo }, or null; with fewer than two Roots,
// { ticket, repo }.
// The candidates are every ticket id in the branch's "/" segments, then the folder's, then the pane
// folders', in order. The space's repos: for each of its folder and pane folders, the deepest segment
// named like any Register's repo, and with two or more Roots the name of its main checkout. An id of 1 to 3 digits matches only
// with its repo. An id of 4 to 6 digits matches its one Register, and with several the repo breaks the
// tie. With none, the focus has repo null and This ticket shows them all.
// With two or more Roots each id is looked for in the space's Root (D8), else in the one other Home root
// that holds it (long ids only), else in the Fallback root. A flat Register with no repo: matches a short
// id when it is the one Register with that id in its Root.
export function spaceTicket(space, paneCwds, registers, roots = [], commonTops = new Map()) {
  if (!space) return null;
  const folders = [space.folder, ...(paneCwds ?? [])];
  const known = new Set(registers.map((r) => r.repo).filter(Boolean));
  const repos = new Set(folders.map((f) => segments(f).reverse().find((s) => known.has(s))).filter(Boolean));
  // With one Root the space's repos are as before; the main checkout's name counts only with Roots.
  for (const f of roots.length < 2 ? [] : folders) {
    const top = f && commonTops.get(pathKey(f));
    if (top) repos.add(segments(top).at(-1));
  }
  const ids = [...branchTickets(space.branch), ...folders.flatMap(pathTickets)];
  // Today's rule within one set of Registers: -> { ticket, repo } or null.
  const match = (id, regs, flat) => {
    const mine = regs.map((r) => r.repo).filter((repo) => repos.has(repo)).sort();
    if (mine.length) return { ticket: id, repo: mine[0] };
    if (short(id)) return flat && regs.length === 1 && regs[0].repo == null ? { ticket: id, repo: null } : null;
    if (!regs.length) return null;
    return { ticket: id, repo: regs.length === 1 ? regs[0].repo : null };
  };
  if (roots.length < 2) {
    for (const id of ids) {
      const hit = match(id, registers.filter((r) => r.ticket === id), false);
      if (hit) return hit;
    }
    return null;
  }
  const own = spaceRoot(space, paneCwds, roots, commonTops)?.root ?? null;
  const fallback = roots.find((r) => r.fallback) ?? null;
  const homes = roots.filter((r) => r !== fallback && r !== own);
  const of = (root, id) => registers.filter((r) => r.root === root.name && r.ticket === id);
  const inRoot = (root, id) => { const hit = match(id, of(root, id), root.layout === "flat"); return hit && { root: root.name, ...hit }; };
  for (const id of ids) {
    const hit = (own && inRoot(own, id)) || (() => {
      if (short(id)) return null;
      const holders = homes.filter((r) => of(r, id).length);
      return holders.length === 1 ? inRoot(holders[0], id) : null;
    })() || (fallback && fallback !== own && inRoot(fallback, id));
    if (hit) return hit;
  }
  return null;
}

// True when the space's focus, against every Register, takes Register reg: Talk's "In <ticket> spaces".
// roots and commonTops: as spaceTicket.
export const spaceNames = (space, paneCwds, registers, reg, roots = [], commonTops = new Map()) =>
  inFocus(reg, spaceTicket(space, paneCwds, registers, roots, commonTops));

// True when Register r is in the focus { root, ticket, repo }. A null repo takes every repo, and a
// focus with no root every Root.
export const inFocus = (r, focus) => Boolean(focus) && r.ticket === focus.ticket && (focus.repo == null || r.repo === focus.repo)
  && (focus.root == null || r.root === focus.root);

// Two foci name the same Registers.
export const sameFocus = (a, b) => (a ?? null) === (b ?? null)
  || (Boolean(a) && Boolean(b) && a.ticket === b.ticket && a.repo === b.repo && (a.root ?? null) === (b.root ?? null));

// state: { scope: "ticket" | "all", roots: "focused" | "all", status: { ticket, all }, unseen: { ticket, all },
// query: { ticket, all }, hidden: letters }. Immutable. roots: the Focused view (the space's Root) or the
// Global view (every Root); it counts only with two or more Roots.
// Each scope's default Status: This ticket shows all, All tickets shows open Items.
const DEFAULT_STATUS = { ticket: "all", all: "open" };

export function initialState(ticket, roots = "all") {
  return { scope: ticket ? "ticket" : "all", roots, status: { ...DEFAULT_STATUS }, unseen: { ticket: false, all: false }, query: { ticket: "", all: "" }, hidden: [] };
}

// The filters of the shown scope.
export const filtered = (s) => ({ status: s.status[s.scope], unseen: Boolean(s.unseen?.[s.scope]), query: s.query?.[s.scope] ?? "", hidden: s.hidden });

const words = (q) => String(q ?? "").toLowerCase().split(/\s+/).filter(Boolean);

// True when every word of query is in the Item's Code, sentence or Evidence cell, without case.
// An unreadable Item is matched on its Code and its raw line. An empty query matches every Item.
export function matches(item, query) {
  const ws = words(query);
  if (!ws.length) return true;
  const cells = (item.ok ? [item.code, item.text, item.evidence] : [item.code, item.raw]).map((c) => String(c ?? "").toLowerCase());
  return ws.every((w) => cells.some((c) => c.includes(w)));
}

// /: the search text, kept per scope like the Status filter.
export const setQuery = (s, q) => ({ ...s, query: { ...s.query, [s.scope]: q } });
export const clearSearch = (s) => setQuery(s, "");
export const isSearched = (s) => words(s.query?.[s.scope]).length > 0;

export function cycleStatus(s) {
  const next = STATUSES[(STATUSES.indexOf(s.status[s.scope]) + 1) % STATUSES.length];
  return { ...s, status: { ...s.status, [s.scope]: next } };
}

// u: only unseen Items, kept per scope like the Status filter.
export function toggleUnseen(s) {
  return { ...s, unseen: { ...s.unseen, [s.scope]: !s.unseen?.[s.scope] } };
}

export function toggleScope(s, ticket) {
  if (!ticket) return s;
  return { ...s, scope: s.scope === "ticket" ? "all" : "ticket" };
}

// 1 and 2: the Focused or the Global view.
export const setRoots = (s, roots) => (s.roots === roots ? s : { ...s, roots });

// The Registers a view lists: with two or more Roots in the Focused view, the focused Root's only.
// opts: { roots: how many Roots, focused: the Focused view's Root name }.
export function shownRegisters(registers, s, { roots = 1, focused = null } = {}) {
  const only = roots > 1 && s.roots === "focused" ? focused : null;
  return only ? registers.filter((r) => r.root === only) : registers;
}

export function toggleType(s, letter) {
  const hidden = s.hidden.includes(letter) ? s.hidden.filter((l) => l !== letter) : [...s.hidden, letter];
  return { ...s, hidden };
}

// Escape: the filters back to the scope's default (This ticket: All; All tickets: Open).
export function clearFilters(s) {
  return { ...s, hidden: [], status: { ...s.status, [s.scope]: DEFAULT_STATUS[s.scope] }, unseen: { ...s.unseen, [s.scope]: false } };
}

// True when the filters differ from the scope's default, so Escape on the default view closes.
export const isFiltered = (s) => s.hidden.length > 0 || s.status[s.scope] !== DEFAULT_STATUS[s.scope] || Boolean(s.unseen?.[s.scope]);

const typeRank = (l) => { const i = LETTERS.indexOf(l); return i < 0 ? LETTERS.length : i; };
const cmp = (x, y) => ((x ?? "") < (y ?? "") ? -1 : (x ?? "") > (y ?? "") ? 1 : 0);
// Newest id first, then by Root name, then by repo.
const byTicket = (a, b) => Number(b.ticket) - Number(a.ticket) || cmp(a.root, b.root) || cmp(a.repo, b.repo);
// Every Register in scope, unreadable ones included. readable: those with Items.
const inScope = (registers, s, ticket) => (s.scope === "ticket" && ticket ? registers.filter((r) => inFocus(r, ticket)) : registers);
const readable = (registers) => registers.filter((r) => !r.error);
const openCount = (r) => r.items.filter((i) => i.ok && i.status === "open").length;

const never = () => false;

// Open Items in scope, and open Q and R Items that are unseen, whatever the filters.
// ticket: the focus { ticket, repo }, or null. isUnseen(reg, item) -> true when the Item is new or changed since the user last looked.
// opts: as shownRegisters.
export function headerCount(registers, s, ticket, isUnseen = never, opts = {}) {
  let open = 0, unseen = 0;
  for (const r of readable(inScope(shownRegisters(registers, s, opts), s, ticket))) {
    open += openCount(r);
    unseen += r.items.filter((i) => i.ok && i.status === "open" && (i.letter === "Q" || i.letter === "R") && isUnseen(r, i)).length;
  }
  return { open, unseen };
}

// The line under the ticket heading of a Register that cannot be read. read() gives the over 1 MiB
// case its whole sentence.
export function readProblem(reg) {
  return /^decisions\.md is over/.test(reg.error) ? reg.error : `Cannot read decisions.md: ${reg.error}`;
}

function listWords(words) {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`;
}

// registers: parsed Registers (and { path, error } for one that could not be read), each with the name of
// its Root in root. ticket: the focus { root, ticket, repo } from spaceTicket, or null. folded: the paths
// of folded ticket headings (All tickets only). roots: how many Roots there are; missing: how many of them
// cannot be read; focused: the Focused view's Root name, used when s.roots is "focused" and there are two
// or more Roots: the list holds that Root's Registers alone, with no chip.
// -> { rows, items, total, empty, blank }
// rows: { kind: "ticket", key, reg, ticket, open, problem, chip } | { kind: "type", key, letter, label }
//     | { kind: "item", key, reg, item, group }. items: the item rows alone, in order. chip: the Root's
// name on the heading, with two or more Roots, else null.
// total: Items in scope. empty: why no item is listed, or null. blank: every Root is missing, so the
// line takes the whole list. isUnseen(reg, item): as headerCount.
// A Register that cannot be read shows its ticket heading with the problem in either scope, whatever
// the filters, and no Items.
export function view(registers, s, ticket, folded = new Set(), isUnseen = never, { roots = 1, missing = 0, focused = null } = {}) {
  const { status, unseen, query, hidden } = filtered(s);
  const all = s.scope === "all" || !ticket;
  const only = roots > 1 && s.roots === "focused" ? focused : null;
  const shown = shownRegisters(registers, s, { roots, focused });
  const regs = [...inScope(shown, s, ticket)].sort(byTicket);
  const chip = (reg) => (roots > 1 && !only ? reg.root ?? null : null);
  const shows = (reg) => (i) => !hidden.includes(i.letter) && (!i.ok || status === "all" || i.status === status)
    && (!unseen || isUnseen(reg, i)) && matches(i, query);
  const rows = [], items = [];
  let total = 0, group = -1;
  for (const reg of regs) {
    if (reg.error) {
      rows.push({ kind: "ticket", key: `t:${reg.path}`, reg, ticket: reg.ticket, open: 0, problem: readProblem(reg), chip: chip(reg) });
      continue;
    }
    total += reg.items.length;
    const keep = reg.items.filter(shows(reg));
    if (all && !keep.length) continue;
    group++;
    if (all) rows.push({ kind: "ticket", key: `t:${reg.path}`, reg, ticket: reg.ticket, open: openCount(reg), problem: null, chip: chip(reg) });
    if (all && folded.has(reg.path)) continue;
    // Occurrences make a duplicate Code's key unique, and keep the selection on re-reads.
    const seen = new Map();
    const keyed = reg.items.map((item) => { const n = seen.get(item.code) ?? 0; seen.set(item.code, n + 1); return { item, key: `${reg.path}|${item.code}|${n}` }; });
    const sorted = keyed.filter((k) => shows(reg)(k.item)).sort((a, b) => typeRank(a.item.letter) - typeRank(b.item.letter) || a.item.num - b.item.num || a.item.line - b.item.line);
    let letter = null;
    for (const { item, key } of sorted) {
      const l = LETTERS.includes(item.letter) ? item.letter : "?";
      if (l !== letter) {
        letter = l;
        const count = sorted.filter((k) => (LETTERS.includes(k.item.letter) ? k.item.letter : "?") === l).length;
        rows.push({ kind: "type", key: `y:${reg.path}:${l}`, letter: l, label: `${TYPE_NAMES[l] ?? "Other"} ${count}` });
      }
      const row = { kind: "item", key, reg, item, group };
      rows.push(row); items.push(row);
    }
  }
  // The empty line comes from the Items shown: a problem heading neither hides it nor counts as an Item.
  // When no readable Register in scope has an Item, a problem heading already says why.
  let empty = null;
  const blank = roots > 1 && missing >= roots;
  const problems = rows.some((r) => r.problem);
  if (!items.length && rows.every((r) => r.problem) && !(problems && total === 0)) {
    if (blank) empty = "None of your Roots can be read. Press , to check them.";
    else if (only && !shown.length) empty = `No decisions.md in ${only} yet. Agents create one with the decision skill. Press 2 to see every Root.`;
    else if (!registers.length) empty = `No decisions.md in ${roots > 1 ? "any Root" : "the vault"} yet. Agents create one with the decision skill.`;
    else if (!all && total === 0 && only && ticket.root && ticket.root !== only) empty = `${ticket.ticket} lives in ${ticket.root}. Press 2 to see every Root.`;
    else if (!all && total === 0) empty = `No Items in ${ticket.ticket} yet.`;
    else if (words(query).length) empty = `Nothing matches "${query.trim()}". Press Escape to clear.`;
    else if (unseen) empty = "Nothing unseen. Press u to show all.";
    // In All tickets Escape also sets the Status back to Open, so the hint names that result.
    else if (status !== "all") empty = `Nothing ${status}.${hidden.length ? (all ? " Press Escape to return to open Items." : " Press escape to clear the filters.") : " Press f to show all."}`;
    else if (hidden.length) empty = `No ${listWords(LETTERS.filter((l) => !hidden.includes(l)).map((l) => TYPE_NAMES[l].toLowerCase()))} here. ${all ? "Press Escape to return to open Items." : "Press escape to show every type."}`;
    else if (all) empty = "No Items yet.";
  }
  return { rows, items, total, empty, blank };
}

// The key the cursor starts on: the first open Q, then the first open R, of the current ticket;
// else the first open Item shown; else the first Item shown. Null when nothing is shown.
export function cursorStart(v, ticket) {
  const mine = v.items.filter((r) => inFocus(r.reg, ticket) && r.item.ok && r.item.status === "open");
  const pick = mine.find((r) => r.item.letter === "Q") ?? mine.find((r) => r.item.letter === "R")
    ?? v.items.find((r) => r.item.ok && r.item.status === "open") ?? v.items[0];
  return pick?.key ?? null;
}

// The first item of the ticket group before (by -1) or after (by 1) the one holding `key`.
// Stays on `key` at either end.
export function stepTicket(v, key, by) {
  const at = v.items.find((r) => r.key === key);
  if (!at) return v.items[0]?.key ?? null;
  const target = by > 0 ? v.items.find((r) => r.group > at.group)
    : v.items.find((r) => r.group === Math.max(...v.items.filter((x) => x.group < at.group).map((x) => x.group)));
  return target?.key ?? key;
}

// --- What main.js keeps between reads (#93 review RF1, RF4, RF11, RF12, RF17). Pure, so each rule
// is tested with a second writer between two reads. ---

// The selection after the list is built. items: the rows; sel: the selected key; restore: the
// { root, ticket, code, key } of the Item selected (key) when a roots.json change started a walk; auto:
// the key the cursor start (or a settled Item's neighbour) gave while restore waited; after: that
// neighbour; loading: a walk still runs; start(): the cursor start. Until the walks end, restore wins
// over a row the person did not pick: its own old row, a missing one, or auto. A row the person picked
// ends it. -> { sel, restore, auto, moved } (moved: sel changed, so scroll to it).
export function pickSel({ items, sel, restore = null, auto = null, after = null, loading = false, start }) {
  const has = (k) => k != null && items.some((x) => x.key === k);
  const mine = Boolean(restore) && (!has(sel) || sel === auto || sel === restore.key);
  if (mine) {
    const back = items.find((x) => x.reg.root === restore.root && x.reg.ticket === restore.ticket && x.item.code === restore.code);
    if (back) {
      const keep = !loading ? null : restore.key === back.key ? restore : { ...restore, key: back.key };
      return { sel: back.key, restore: keep, auto: null, moved: back.key !== sel };
    }
  }
  if (has(sel)) return { sel, restore: mine && loading ? restore : null, auto: mine && loading ? auto : null, moved: false };
  const next = has(after) ? after : start();
  const waiting = loading && restore ? restore : null;
  return { sel: next, restore: waiting, auto: waiting ? next : null, moved: true };
}

// The restore a walk starting now must use: the one already waiting while the selection is still its
// (its row or the cursor start's), else the selected row's { root, ticket, code, key }.
export function restoreFrom(row, { restore = null, auto = null, sel = null } = {}) {
  if (restore && (sel === auto || sel === restore.key)) return restore;
  return row ? { root: row.reg.root, ticket: row.reg.ticket, code: row.item.code, key: row.key } : null;
}

// A Register read again keeps its parsed object only when nothing the parse depends on changed: the
// text and the layout (a flat Register's repo is its front matter's repo:, a repo layout's its folder).
export const reusable = (old, text, layout) => Boolean(old) && old.text === text && !old.stale && old.layout === layout;

// The Root whose docs hold path, among a group's Roots as they are now (a rename during a walk), or null.
export const rootAt = (roots, path) => roots.find((r) => within(path, r.docs)) ?? null;

// A save that resolves lands only while its Register is still listed in a group that still exists:
// a Root removed during the write takes its Registers away for good.
export const saveLands = (reg, groups) => Boolean(reg) && reg.group != null && groups.has(reg.group);

// git's main checkout for a folder is asked when it is not known and not being asked, and again once a
// failed answer (null) is at least wait ms old. failed: key -> when the null came.
export const GIT_RETRY = 30000;
export function asksGit(key, tops, asking, failed, now, wait = GIT_RETRY) {
  if (!key || asking.has(key)) return false;
  if (!tops.has(key)) return true;
  return tops.get(key) == null && failed.has(key) && now - failed.get(key) >= wait;
}

// The ms until the first of keys whose git answer failed is due to be asked again (F3), or null when
// none is waiting: a key not asked yet, known, or being asked has no wait.
export function gitRetryIn(keys, tops, asking, failed, now, wait = GIT_RETRY) {
  let due = null;
  for (const key of keys) {
    if (!key || asking.has(key) || !tops.has(key) || tops.get(key) != null || !failed.has(key)) continue;
    const at = Math.max(0, failed.get(key) + wait - now);
    if (due == null || at < due) due = at;
  }
  return due;
}

// The tie the space's folders meet first, as spaceRoot walks them: two or more Home roots that hold the
// same folder (step 1) or cover the same repo (step 2) at the same depth. -> { repo, roots: [name] }, repo
// the tied folder's name, or null when the first folder that matches picks one Root, or none matches.
export function spaceTie(space, paneCwds, roots, commonTops = new Map()) {
  if (!space || space.machine || !roots?.length) return null;
  for (const cwd of [space.folder, ...(paneCwds ?? [])].filter(Boolean)) {
    const commonTop = commonTops.get(pathKey(cwd)) ?? null;
    const at = placeRoot({ cwd, commonTop }, roots);
    if (!at) continue;
    if (at.kind !== "tie") return null;
    const tops = at.candidates.flatMap((r) => (at.step === 1 ? [r.home] : r.repos ?? []))
      .filter((p) => p && (within(cwd, p) || (commonTop && pathKey(commonTop) === pathKey(p))))
      .sort((a, b) => pathKey(b).length - pathKey(a).length);
    return { repo: segments(tops[0]).at(-1) ?? "This space's repo", roots: at.candidates.map((r) => r.name) };
  }
  return null;
}

// The Focused segment's tooltip line for a tie (Q63).
export function tieLine(tie) {
  const n = tie.roots;
  return `${tie.repo} is covered by ${n.slice(0, -1).join(", ")} and ${n.at(-1)}, so this space opens in All roots`;
}

// What a render's focus { space, ticket, home } changes, from the one the last render saw (Q62):
// "none" (the same focus and Home root, in any space), "view" (the same space and ticket id with
// another Home root, as when a late git answer moves it into a Home root: the focus and the view) or
// "reset" (no state yet, or any other change: the default scope, view and filters). With one Root home
// is always null, so every focus change resets, as before Home roots (RF26).
export function focusStep(prev, now, hasState) {
  if (!hasState || !prev) return "reset";
  if (sameFocus(prev.ticket, now.ticket) && prev.home === now.home) return "none";
  return prev.space === now.space && prev.home !== now.home
    && (prev.ticket?.ticket ?? null) === (now.ticket?.ticket ?? null) ? "view" : "reset";
}

// The footer note once the Roots screen opens: the Talk line goes, any other note stays (TF2, RF24).
// talk: the text the last Talk line put there, or null.
export const noteOnRoots = (note, talk) => (note != null && note === talk ? null : note);

// The Registers a group's walk lands, over the ones listed now (RF25): each path the walk read, except a
// path read again since the walk started (fresh), which keeps its newer read (current, or gone).
// -> [[path, reg]]
export function walkLands(next, current, fresh) {
  const out = next.filter(([path, reg]) => reg && !fresh.has(path));
  for (const path of fresh) if (current.has(path)) out.push([path, current.get(path)]);
  return out;
}
