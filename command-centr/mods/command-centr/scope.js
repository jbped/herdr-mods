// What Command Centr lists: the ticket a space names, the scope and filters, the order, the header
// count and where the cursor starts. Pure, so node can test it.
import { LETTERS, ticketOf, pathTickets, branchTickets } from "./register.js";

export const STATUSES = ["all", "open", "settled", "superseded"];
export const TYPE_NAMES = { Q: "Questions", R: "Risks", O: "Options", D: "Decisions", F: "Findings" };

// A branch or a folder -> the ticket id it names, or null.
export const ticketIn = ticketOf;

const segments = (p) => (p ? String(p).replace(/\\/g, "/").split("/").filter(Boolean) : []);

// space: { branch, folder }. paneCwds: the live folders of the space's panes. registers: { ticket, repo }
// of every Register. -> the focus { ticket, repo }, or null.
// The candidates are every ticket id in the branch's "/" segments, then the folder's, then the pane
// folders', in order. A candidate matches a Register by id and repo. The space's repos: for each of its
// folder and pane folders, the deepest segment named like any Register's repo folder, so a parent folder
// named like a repo folder does not count. An id of 1 to 3 digits matches only with its repo. An id of 4
// to 6 digits matches its one Register, and with several the repo breaks the tie. With none, the focus
// has repo null and This ticket shows them all.
export function spaceTicket(space, paneCwds, registers) {
  if (!space) return null;
  const folders = [space.folder, ...(paneCwds ?? [])];
  const known = new Set(registers.map((r) => r.repo));
  const repos = new Set(folders.map((f) => segments(f).reverse().find((s) => known.has(s))).filter(Boolean));
  const ids = [...branchTickets(space.branch), ...folders.flatMap(pathTickets)];
  for (const id of ids) {
    const regs = registers.filter((r) => r.ticket === id);
    const mine = regs.map((r) => r.repo).filter((repo) => repos.has(repo)).sort();
    if (mine.length) return { ticket: id, repo: mine[0] };
    if (id.length < 4 || !regs.length) continue;
    return { ticket: id, repo: regs.length === 1 ? regs[0].repo : null };
  }
  return null;
}

// True when the space's focus, against every Register, takes Register reg: Talk's "In <ticket> spaces".
export const spaceNames = (space, paneCwds, registers, reg) => inFocus(reg, spaceTicket(space, paneCwds, registers));

// True when Register r is in the focus { root, ticket, repo }. A null repo takes every repo, and a
// focus with no root every Root.
export const inFocus = (r, focus) => Boolean(focus) && r.ticket === focus.ticket && (focus.repo == null || r.repo === focus.repo)
  && (focus.root == null || r.root === focus.root);

// Two foci name the same Registers.
export const sameFocus = (a, b) => (a ?? null) === (b ?? null)
  || (Boolean(a) && Boolean(b) && a.ticket === b.ticket && a.repo === b.repo && (a.root ?? null) === (b.root ?? null));

// state: { scope: "ticket" | "all", status: { ticket, all }, unseen: { ticket, all },
// query: { ticket, all }, hidden: letters }. Immutable.
// Each scope's default Status: This ticket shows all, All tickets shows open Items.
const DEFAULT_STATUS = { ticket: "all", all: "open" };

export function initialState(ticket) {
  return { scope: ticket ? "ticket" : "all", status: { ...DEFAULT_STATUS }, unseen: { ticket: false, all: false }, query: { ticket: "", all: "" }, hidden: [] };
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
export function headerCount(registers, s, ticket, isUnseen = never) {
  let open = 0, unseen = 0;
  for (const r of readable(inScope(registers, s, ticket))) {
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
// cannot be read. -> { rows, items, total, empty, blank }
// rows: { kind: "ticket", key, reg, ticket, open, problem, chip } | { kind: "type", key, letter, label }
//     | { kind: "item", key, reg, item, group }. items: the item rows alone, in order. chip: the Root's
// name on the heading, with two or more Roots, else null.
// total: Items in scope. empty: why no item is listed, or null. blank: every Root is missing, so the
// line takes the whole list. isUnseen(reg, item): as headerCount.
// A Register that cannot be read shows its ticket heading with the problem in either scope, whatever
// the filters, and no Items.
export function view(registers, s, ticket, folded = new Set(), isUnseen = never, { roots = 1, missing = 0 } = {}) {
  const { status, unseen, query, hidden } = filtered(s);
  const all = s.scope === "all" || !ticket;
  const regs = [...inScope(registers, s, ticket)].sort(byTicket);
  const chip = (reg) => (roots > 1 ? reg.root ?? null : null);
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
    if (blank) empty = "None of your Roots can be read. Check their docs folders in roots.json.";
    else if (!registers.length) empty = `No decisions.md in ${roots > 1 ? "any Root" : "the vault"} yet. Agents create one with the decision skill.`;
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
