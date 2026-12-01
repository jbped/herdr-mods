// Tasks (#55): one unit of agent work, bound to one Herdr space, optionally linked to a Ticket. Pure: no
// Herdr imports, so it runs under node for tests. Wayfindr derives Tasks from spaces() and agents() on its
// 2 s timer and keeps one file per Task under data/wayfindr/tasks/<key>.json in Herdr's home:
// { version: 1, key, space, title, ticket: { profile, board, id } | null, phase, phases, last: { status, at }, archived,
//   folders, help, kickback, reports, findings, reviewRuns, seenColumn, askedMove, pendingMove, seenPr, handoff, repos, cli }
// `last` is the most urgent agent status Wayfindr last saw in the space (null: no agent) and when it changed.
// `phases`: the Task's phase list (its template's, #56), without new and done. `folders`: every pane folder seen in
// the space and the Launch worktrees, which the CLI (wayfindr.mjs) matches its working folder against.
// `help`: { text, at, from: "agent" | "herdr" } or null. `kickback`: { from, text, at } or null.
// Reports are { phase, text, at, from: "agent" | "person" | "board" | "pr" }. Findings are { reviewer, file, line, severity, text, at }.
// `reviewRuns`: the review board's runs (#57 D3), { at, reviewers: [names] }, the newest 10. Times are ms.
// Kanban alignment (#58): `seenColumn` the linked Ticket's column name when Wayfindr last saw it (null: not yet),
// `askedMove` { phase, at } the phase whose move ask was answered (not asked again until the phase changes),
// `pendingMove` { phase, at } an agent's phase change waiting for its move ask, `seenPr` { id, updatedAt } the PR
// state the PR rules last acted on. `handoff` (#59 D8): the host path of the handoff file Launch wrote for the Task, or null;
// `repos` [{ name, worktree, branch }] the Launch's worktrees and `cli` wayfindr.mjs's path as the space's machine spells it
// (null before a Launch), which the handoff's rewrites use.
// The agents and the PR are derived, never stored. Only Wayfindr writes Task files: the CLI queues requests in
// data/wayfindr/tasks/inbox/ and Wayfindr applies them (applyRequest).
import { ticketFolder, ticketPrefix, since, TEMPLATE_PHASES, DEFAULT_TEMPLATE_PHASES, ticketDataLines, oneLine } from "./launch.js";

export { since };

export const PHASES = ["new", "plan", "build", "test", "review", "pr", "done"];
export const PHASE_LABELS = { new: "New", plan: "Plan", build: "Build", test: "Test", review: "Review", pr: "PR", done: "Done" };

export const TASKS_DIR = "data/wayfindr/tasks";
export const INBOX_DIR = `${TASKS_DIR}/inbox`;
/** The phase list a Task gets when its template names none (#56). */
export const DEFAULT_PHASES = DEFAULT_TEMPLATE_PHASES;
/** The phases a template may list, in order. */
export const LISTABLE = TEMPLATE_PHASES;
const MAX_FOLDERS = 20, MAX_REPORTS = 50, MAX_FINDINGS = 200, MAX_RUNS = 10;
/** How long a request no Task takes stays in the inbox (D1). */
export const REQUEST_TTL_MS = 10 * 60_000;
/** A space id as a file name: every character outside [A-Za-z0-9._-] becomes "_". */
export const taskKey = (spaceId) => String(spaceId ?? "").replace(/[^A-Za-z0-9._-]/g, "_");
export const taskFile = (home, key) => `${home}/${TASKS_DIR}/${key}.json`;

// The order SpaceInfo.status uses: blocked > done > working > idle.
const RANK = { blocked: 3, done: 2, working: 1, idle: 0 };
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v) => typeof v === "string" && v.length > 0;

const validTicket = (t) => isObj(t) && str(t.profile) && str(t.board) && str(t.id) ? { profile: t.profile, board: t.board, id: t.id } : null;
const validPhases = (v) => Array.isArray(v) && v.length && v.every((p) => LISTABLE.includes(p)) ? LISTABLE.filter((p) => v.includes(p)) : [...DEFAULT_PHASES];
const validHelp = (h) => isObj(h) && str(h.text) && typeof h.at === "number" && (h.from === "agent" || h.from === "herdr") ? { text: h.text, at: h.at, from: h.from } : null;
const validKickback = (k) => isObj(k) && typeof k.text === "string" && typeof k.at === "number" && str(k.from) ? { from: k.from, text: k.text, at: k.at } : null;
const validRun = (r) => isObj(r) && typeof r.at === "number" && Array.isArray(r.reviewers) ? { at: r.at, reviewers: r.reviewers.filter(str) } : null;
const validAsk = (a) => isObj(a) && PHASES.includes(a.phase) && typeof a.at === "number" ? { phase: a.phase, at: a.at } : null;
const validSeenPr = (v) => isObj(v) && str(v.id) && (v.updatedAt === null || typeof v.updatedAt === "string") ? { id: v.id, updatedAt: v.updatedAt } : null;
const validRepo = (r) => isObj(r) && str(r.name) && str(r.worktree) && typeof r.branch === "string" ? { name: r.name, worktree: r.worktree, branch: r.branch } : null;
const validLast = (l) => isObj(l) && (l.status === null || l.status in RANK) && typeof l.at === "number" ? { status: l.status, at: l.at } : null;

/** A Task file's text as a Task, or null when it isn't one (unreadable, another version, no key or space). */
export function parseTask(text) {
  let raw;
  try { raw = JSON.parse(text ?? ""); } catch { return null; }
  if (!isObj(raw) || raw.version !== 1 || !str(raw.key) || !str(raw.space)) return null;
  return {
    version: 1, key: raw.key, space: raw.space, title: typeof raw.title === "string" ? raw.title : "",
    ticket: validTicket(raw.ticket), phase: PHASES.includes(raw.phase) ? raw.phase : "new", phases: validPhases(raw.phases),
    last: validLast(raw.last) ?? { status: null, at: 0 },
    archived: typeof raw.archived === "string" ? raw.archived : null,
    folders: Array.isArray(raw.folders) ? raw.folders.filter(str).slice(-MAX_FOLDERS) : [],
    help: validHelp(raw.help), kickback: validKickback(raw.kickback),
    reports: Array.isArray(raw.reports) ? raw.reports : [], findings: Array.isArray(raw.findings) ? raw.findings : [],
    reviewRuns: Array.isArray(raw.reviewRuns) ? raw.reviewRuns.map(validRun).filter(Boolean).slice(-MAX_RUNS) : [],
    seenColumn: str(raw.seenColumn) ? raw.seenColumn : null, askedMove: validAsk(raw.askedMove), pendingMove: validAsk(raw.pendingMove), seenPr: validSeenPr(raw.seenPr),
    handoff: str(raw.handoff) ? raw.handoff : null,
    repos: Array.isArray(raw.repos) ? raw.repos.map(validRepo).filter(Boolean) : [], cli: str(raw.cli) ? raw.cli : null,
  };
}

/** The stored fields only: what deriveTasks adds for showing (agent, pr) stays out. */
export function serializeTask(t) {
  const { version, key, space, title, ticket, phase, phases, last, archived, folders, help, kickback, reports, findings, reviewRuns, seenColumn, askedMove, pendingMove, seenPr, handoff, repos, cli } = { version: 1, ...t };
  return JSON.stringify({ version, key, space, title, ticket: ticket ?? null, phase, phases: phases ?? [...DEFAULT_PHASES], last, archived: archived ?? null,
    folders: folders ?? [], help: help ?? null, kickback: kickback ?? null, reports: reports ?? [], findings: findings ?? [], reviewRuns: reviewRuns ?? [],
    seenColumn: seenColumn ?? null, askedMove: askedMove ?? null, pendingMove: pendingMove ?? null, seenPr: seenPr ?? null, handoff: handoff ?? null, repos: repos ?? [], cli: cli ?? null }, null, 2) + "\n";
}

/** A new Task for a space. */
export function newTask({ space, title, ticket = null, phase = "new", phases = DEFAULT_PHASES, status = null, folders = [], now }) {
  return { version: 1, key: taskKey(space), space, title: String(title ?? ""), ticket, phase, phases: [...phases], last: { status, at: now }, archived: null,
    folders: addFolders([], folders), help: null, kickback: null, reports: [], findings: [], reviewRuns: [], seenColumn: null, askedMove: null, pendingMove: null, seenPr: null, handoff: null, repos: [], cli: null };
}

/** A path for comparing (D3): "\\" as "/", no trailing "/", lower case. */
export const pathKey = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
/** Whether `folder` is `cwd` or one of its ancestors, compared as pathKey does. */
export function contains(folder, cwd) {
  const f = pathKey(folder), c = pathKey(cwd);
  return f.length > 0 && (c === f || c.startsWith(`${f}/`));
}

/** `list` with `more` added, de-duplicated as pathKey compares, the newest MAX_FOLDERS kept. The same array when nothing is new. */
export function addFolders(list, more) {
  const seen = new Set((list ?? []).map(pathKey));
  const add = (more ?? []).filter((f) => str(f) && !seen.has(pathKey(f)) && seen.add(pathKey(f)));
  if (!add.length) return list ?? [];
  return [...(list ?? []), ...add].slice(-MAX_FOLDERS);
}

/** The pane folders of a space (D4): every pane in its tabs with a cwd. */
export function spaceFolders(space, paneList) {
  const tabs = new Set((space?.tabs ?? []).map((x) => x.id));
  return (paneList ?? []).filter((p) => tabs.has(p.tab) && str(p.cwd)).map((p) => p.cwd);
}

/**
 * The Task a request is for (D3): by its `task` key; else the non-archived Task whose `folders` hold the request's
 * cwd or an ancestor, the longest match. Returns the Task or null. (The space fallback for `task new` is
 * spaceForCwd.)
 */
export function resolveTask(tasks, request) {
  if (str(request?.task)) return (tasks ?? []).find((t) => t.key === request.task) ?? null;
  let best = null, len = -1;
  for (const t of tasks ?? []) {
    if (t.archived) continue;
    for (const f of t.folders ?? []) if (contains(f, request?.cwd) && pathKey(f).length > len) { best = t; len = pathKey(f).length; }
  }
  return best;
}

/** The space with a pane whose cwd is the request's cwd or holds it, the longest match (D3), or null. */
export function spaceForCwd(spaceList, paneList, cwd) {
  let best = null, len = -1;
  for (const s of spaceList ?? []) for (const f of spaceFolders(s, paneList)) if (contains(f, cwd) && pathKey(f).length > len) { best = s; len = pathKey(f).length; }
  return best;
}

/** The space's agents, the most urgent first (blocked > done > working > idle). */
export function agentsIn(agentList, spaceId) {
  return (agentList ?? []).filter((a) => a.space === spaceId).sort((x, y) => (RANK[y.status] ?? -1) - (RANK[x.status] ?? -1));
}

/** The name a person knows the agent by: its program's, else what it reported. */
export const agentName = (a) => a?.program?.name || a?.app || "agent";

/** The Ticket whose "<id> " starts the space's name (Launch names spaces so), or null. */
export const ticketForSpace = (space, tickets) => (tickets ?? []).find((t) => str(t.id) && String(space?.name ?? "").startsWith(`${t.id} `)) ?? null;

const ticketRef = (t) => ({ profile: t.profile, board: t.board, id: t.id });
const prNumber = (pr) => String(pr.id ?? "").split(/[#!]/).pop();

/**
 * The PR for a Task, by head branch (D6): the Launch branch of its Ticket (<id>-<slug>), else the space's branch.
 * prs: PrSummary[] with `branch`. Returns { number, state: "open" | "draft", url, id, key, updatedAt } or null.
 */
export function prForTask(task, { prs, tickets, space } = {}) {
  const branches = [];
  const tk = task.ticket && (tickets ?? []).find((t) => t.id === task.ticket.id && t.board === task.ticket.board && t.profile === task.ticket.profile);
  if (tk?.title != null) branches.push(ticketFolder(tk));
  if (str(space?.branch)) branches.push(space.branch);
  if (!branches.length) return null;
  const pr = (prs ?? []).find((p) => str(p?.branch) && branches.includes(p.branch));
  return pr ? { id: pr.id, number: prNumber(pr), state: pr.draft ? "draft" : "open", url: pr.url ?? null, key: pr.key ?? null, updatedAt: pr.updatedAt ?? null } : null;
}

/**
 * One derivation pass (D4). tasks: the Tasks read from their files (an array). spaces, agents, panes: Herdr's.
 * tickets: [{ profile, board, id, title }] from the loaded Boards. prs: PrSummary[]. now: ms.
 * - A space with an agent and no Task gets one: New, titled by the space; Build and linked when the space's name
 *   starts with a Ticket's "<id> ". A New Task with no Ticket is linked the same way once its Ticket is loaded.
 * - A Task whose space is gone is archived (an ISO time); one whose space is back is un-archived.
 * - last changes only when the space's most urgent agent status changes.
 * - folders gains every pane folder in the space (#56).
 * - help is observed (D7): a blocked agent sets { text: "waiting on a prompt", from: "herdr" } only when help is null
 *   (#57 D0: it never replaces the agent's own `ask`); a change to working clears a "herdr" help only.
 * Returns { tasks: every Task, stored fields only; shown: the unarchived ones with `agent` ({ name, status } or
 * null) and `pr` (prForTask) added; writes: the Tasks whose file must be written }.
 */
export function deriveTasks({ tasks, spaces, agents, panes, prs, tickets, now }) {
  const byKey = new Map((tasks ?? []).map((t) => [t.key, t]));
  const spaceById = new Map((spaces ?? []).map((s) => [s.id, s]));
  const writes = [];
  const iso = new Date(now).toISOString();
  for (const s of spaces ?? []) {
    const key = taskKey(s.id);
    if (byKey.has(key) || !agentsIn(agents, s.id).length) continue;
    const tk = ticketForSpace(s, tickets);
    const t = observeHelp(newTask({ space: s.id, title: s.name, ticket: tk ? ticketRef(tk) : null, phase: tk ? "build" : "new", status: agentsIn(agents, s.id)[0].status,
      folders: spaceFolders(s, panes), now }), null);
    byKey.set(key, t); writes.push(t);
  }
  const out = [];
  for (const t0 of byKey.values()) {
    let t = t0;
    const s = spaceById.get(t.space);
    if (!writes.includes(t)) {
      const next = { ...t };
      if (!s && !t.archived) next.archived = iso;
      if (s && t.archived) next.archived = null;
      if (s) {
        const status = agentsIn(agents, s.id)[0]?.status ?? null;
        if (status !== t.last.status) next.last = { status, at: now };
        if (!t.ticket && t.phase === "new") {
          const tk = ticketForSpace(s, tickets);
          if (tk) { next.ticket = ticketRef(tk); next.phase = t.phases?.[0] ?? "build"; }
        }
        next.folders = addFolders(t.folders, spaceFolders(s, panes));
        next.help = observeHelp(next, t.last).help;
      }
      if (["archived", "last", "ticket", "folders", "help"].some((k) => next[k] !== t[k])) { t = next; writes.push(t); }
    }
    out.push(t);
  }
  const shown = out.filter((t) => !t.archived).map((t) => {
    const s = spaceById.get(t.space), a = agentsIn(agents, t.space)[0];
    return { ...t, agent: a ? { name: agentName(a), status: a.status, address: a.address ?? null } : null, pr: prForTask(t, { prs, tickets, space: s }) };
  });
  return { tasks: out, shown, writes };
}

const PROMPT_HELP = "waiting on a prompt";
// D7 on one Task: `t.last` is the status now, `was` the one before (null: none seen). Returns t, or a copy with help changed.
function observeHelp(t, was) {
  const status = t.last?.status, h = t.help ?? null;
  if (status === "blocked" && !h) return { ...t, help: { text: PROMPT_HELP, at: t.last.at, from: "herdr" } };
  if (status === "working" && was && was.status !== "working" && h?.from === "herdr") return { ...t, help: null };
  return t;
}

/** The Task's phase list (D9). */
export const phasesOf = (task) => (Array.isArray(task?.phases) && task.phases.length ? task.phases : DEFAULT_PHASES);

/** The gates (D7): phases that wait on the person. */
const isGate = (task) => ["test", "review", "pr"].includes(task.phase) || (task.phase === "plan" && phasesOf(task).includes("plan"));

/** Where `a` takes a Task (D10): the next phase in its list after a gate, "done" after the last, null on New, Build and Done. */
export function nextPhase(task) {
  if (!task || ["new", "build", "done"].includes(task.phase)) return null;
  const list = phasesOf(task), i = list.indexOf(task.phase);
  if (i < 0) return task.phase === "pr" ? "done" : null;
  return list[i + 1] ?? "done";
}

/** Whether a relaunch must tell the agent where the Task is (#56 D12): kickback, help, reports, a PR, or a phase past the first. */
export const hasHistory = (task, pr = null) => Boolean(task) && Boolean(task.kickback || task.help || (task.reports ?? []).length || pr
  || (task.phase !== "new" && task.phase !== phasesOf(task)[0]));

/** What the handoff file shows of a Task (#59 D8): a rewrite is due when this changes. */
export const handoffShape = (t) => JSON.stringify([t?.phase, t?.phases, t?.kickback, t?.help, t?.findings, t?.reports, t?.key, t?.repos, t?.cli]);

/** Whether `b` can kick a Task back (D10): it is past Build. */
export const canKickback = (task) => Boolean(task) && !["new", "build"].includes(task.phase);

const keep = (list, item, max) => [...(list ?? []), item].slice(-max);

/** `a` (D10): the Task moved to its next phase by the person, or null when `a` does nothing there. */
export function advanceTask(task, now) {
  const to = nextPhase(task);
  if (!to) return null;
  return { ...task, phase: to, kickback: null, askedMove: null, pendingMove: null,
    reports: keep(task.reports, { phase: to, text: `${PHASE_LABELS[task.phase]} passed`, at: now, from: "person" }, MAX_REPORTS) };
}

/** `b` (D10): the Task back in Build with the person's text, or null when it can't go back. */
export function kickbackTask(task, text, now) {
  if (!canKickback(task)) return null;
  const body = String(text ?? "").trim();
  return { ...task, phase: "build", kickback: { from: task.phase, text: body, at: now }, askedMove: null, pendingMove: null,
    reports: keep(task.reports, { phase: "build", text: body, at: now, from: "person" }, MAX_REPORTS) };
}

/** Why a request can't be applied to its Task, or null (D1 logging). */
export function requestError(task, request) {
  if (request?.command === "phase") {
    const p = request.args?.phase;
    if (p !== "done" && !phasesOf(task).includes(p)) return `phase ${p} isn't in the Task's phases (${phasesOf(task).join(", ")})`;
  }
  return null;
}

/**
 * One CLI request applied to its Task (D6): the changed Task, or null when nothing changes (or it can't apply:
 * see requestError). tickets: [{ profile, board, id }] from the loaded Boards, for `task new --ticket`.
 * request: { version: 1, at, cwd, task, command, args, reviewer? }. Commands and their args:
 * task new { title, ticket? }, phase { phase, note }, ask { text }, report { text }, finding { file, line, severity, text }.
 */
export function applyRequest(task, request, now, { tickets } = {}) {
  if (!task || !isObj(request)) return null;
  const a = isObj(request.args) ? request.args : {}, at = typeof request.at === "number" ? request.at : now;
  const report = (phase, text) => keep(task.reports, { phase, text: String(text ?? ""), at, from: "agent" }, MAX_REPORTS);
  switch (request.command) {
    case "task new": {
      const next = { ...task };
      if (str(a.title) && (task.phase === "new" || !task.title)) next.title = a.title;
      if (str(a.ticket) && !task.ticket) {
        const tk = (tickets ?? []).find((x) => String(x.id) === a.ticket);
        if (tk) { next.ticket = ticketRef(tk); if (task.phase === "new") next.phase = phasesOf(task)[0]; }
      }
      return next.title !== task.title || next.ticket !== task.ticket ? next : null;
    }
    case "phase": {
      if (requestError(task, request)) return null;
      // The phase's move ask waits for Wayfindr to be open (#58 D3); a phase change forgets the last answer.
      const moved = a.phase !== task.phase;
      return { ...task, phase: a.phase, help: null, kickback: a.phase === "build" ? task.kickback : null, reports: report(a.phase, a.note),
        askedMove: moved ? null : task.askedMove ?? null, pendingMove: { phase: a.phase, at } };
    }
    case "ask":
      if (!str(a.text)) return null;
      return { ...task, help: { text: a.text, at, from: "agent" }, reports: report(task.phase, a.text) };
    case "report":
      if (!str(a.text)) return null;
      return { ...task, help: null, reports: report(task.phase, a.text) };
    case "finding": {
      if (!str(a.text)) return null;
      const f = { reviewer: str(request.reviewer) ? request.reviewer : "agent", file: String(a.file ?? ""), line: Number(a.line) || 0, severity: a.severity, text: a.text, at };
      return { ...task, findings: keep(task.findings, f, MAX_FINDINGS) };
    }
    default:
      return null;
  }
}

/** Whether a Task waits on the person (D7): help is set, its agent is done, it sits at a gate, or (#58 D3) a move ask
 * waits (`moveAsk`, which the view sets on a shown Task). */
export function needsYou(task) {
  if (!task || task.archived) return false;
  return Boolean(task.help) || task.last?.status === "done" || isGate(task) || Boolean(task.moveAsk);
}

// The inbox order: help (or blocked), done, review, test, pr, plan, working, idle.
function inboxRank(t) {
  const s = t.last?.status;
  if (t.help || s === "blocked") return 0;
  if (s === "done") return 1;
  const gate = ["review", "test", "pr", "plan"].indexOf(t.phase);
  if (gate >= 0 && isGate(t)) return 2 + gate;
  return s === "working" ? 6 : 7;
}

/** Tasks in inbox order, then by last.at newest first. A new array. */
export const orderForInbox = (tasks) => [...(tasks ?? [])].sort((x, y) => inboxRank(x) - inboxRank(y) || (y.last?.at ?? 0) - (x.last?.at ?? 0));

/**
 * The card's agent line (D7, #56 D8) for a shown Task (deriveTasks' shown: `agent` and `pr` set): { tone, text }.
 * With the agent's question set, "asks you · <agent> · <age>" on the blocked tone (the question is its own block on
 * the card, #59); with Herdr's help, its text.
 * tone: "blocked" | "done" | "working" | "idle", which the view colors.
 */
export function overlayLine(task, now) {
  const a = task.agent, pr = task.pr ? ` · PR #${task.pr.number} ${task.pr.state}` : "";
  if (task.help?.from === "agent") return { tone: "blocked", text: `asks you · ${a?.name ?? "agent"} · ${since(now - task.help.at)}${pr}` };
  if (task.help) return { tone: "blocked", text: `${task.help.text}${pr}` };
  if (a?.status === "blocked") return { tone: "blocked", text: `waiting on a prompt${pr}` };
  if (a?.status === "done") return { tone: "done", text: `finished · ${a.name}${pr}` };
  if (a?.status === "working") return { tone: "working", text: `${task.phase} · ${a.name} · ${since(now - (task.last?.at ?? now))}${pr}` };
  return { tone: "idle", text: `idle · space open${pr}` };
}

/**
 * A reply to the agent's question (#59): what to run, or why not. The text goes into the agent's terminal through
 * `hc send <address> <text>` (pasted, then Enter), only when the agent waits at its prompt: idle or done. A working
 * agent would get the text mid-turn, and hc itself refuses a blocked one (a dialog) without --force, which is never
 * passed. Returns { ok: true, argv } or { ok: false, why }.
 */
export function replyPlan(task, text) {
  const a = task?.agent, s = String(text ?? "").trim();
  if (!s) return { ok: false, why: "Write the answer first" };
  if (!a?.address) return { ok: false, why: "No agent in the space to answer" };
  if (a.status === "working") return { ok: false, why: `${a.name} is still working; answer in its terminal when it stops` };
  if (a.status === "blocked") return { ok: false, why: `${a.name} waits at a dialog; answer in its terminal` };
  return { ok: true, argv: ["send", a.address, s] };
}

/** The Task after the person answered (#59): the agent's question cleared and a report from the person. A new Task. */
export function answerTask(task, text, now) {
  const help = task.help?.from === "agent" ? null : task.help ?? null;
  const reports = [...(task.reports ?? []), { phase: task.phase, text: `Answered: ${oneLine(text)}`, at: now, from: "person" }].slice(-50);
  return { ...task, help, reports };
}

/**
 * The card's two lines under the agent line (#59): `last`, the newest report as "<from> · <age> · <text>", and
 * `action`, what the person can do now, each null when there is nothing. action, the first that applies: the agent's
 * question, Herdr's prompt, the pending move ask, a merged PR in pr, the Board behind, the gate's next phase, a
 * finished agent. `moveAsk`, `behind` and `column` are the view's reads on a shown Task.
 */
export function cardLines(task, now) {
  const r = (task.reports ?? []).at(-1);
  const last = r ? `${r.from ?? "agent"} · ${since(now - (r.at ?? now))} · ${oneLine(r.text)}` : null;
  const next = nextPhase(task);
  let action = null;
  if (task.help?.from === "agent") action = "Answer in its terminal";
  else if (task.help) action = "Answer the prompt in its terminal";
  else if (task.moveAsk) action = `Move to ${task.moveAsk.name} pending`;
  else if (task.pr?.state === "merged" && task.phase === "pr") action = "PR merged · pass to Done";
  else if (task.behind) action = `Board is behind: ${task.column}`;
  else if (next) action = `Pass to ${PHASE_LABELS[next] ?? next}, or kick back`;
  else if (task.last?.status === "done") action = "Agent finished · check its work";
  return { last, action };
}

// Review (#57): the findings table, the review board, the Tour and the diff's base. Pure.

const SEVERITY_RANK = { high: 0, medium: 1, low: 2 };
/** A finding's identity for the table's selection (not stored): its time, reviewer, file, line and text. */
export const findingId = (f) => JSON.stringify([f?.at ?? 0, f?.reviewer ?? "", f?.file ?? "", f?.line ?? 0, f?.text ?? ""]);
/** The findings table's order (D2): high, medium, low (anything else last), then oldest first. A new array. */
export const orderFindings = (findings) => [...(findings ?? [])].sort((x, y) =>
  (SEVERITY_RANK[x?.severity] ?? 3) - (SEVERITY_RANK[y?.severity] ?? 3) || (x?.at ?? 0) - (y?.at ?? 0));

/** The kickback box's text for the selected findings (D2): one "- <file>:<line> <text>" line each, then an empty line for the person's words. */
export function kickbackLines(findings) {
  const lines = (findings ?? []).map((f) => `- ${oneLine(f.file)}:${Number(f.line) || 0} ${oneLine(f.text)}`);
  return lines.length ? `${lines.join("\n")}\n` : "";
}

/** The phases the review keys work in (D3): `d` and `v` in test and review; `t` there and in pr. */
export const canDiff = (task) => Boolean(task) && ["test", "review"].includes(task.phase);
export const canTour = (task) => Boolean(task) && ["test", "review", "pr"].includes(task.phase);
export const canReviewBoard = canDiff;

/** A review board run recorded on the Task (D3): the newest MAX_RUNS kept. */
export const recordReviewRun = (task, reviewers, now) => ({ ...task, reviewRuns: keep(task.reviewRuns, { at: now, reviewers: [...reviewers] }, MAX_RUNS) });

/** A reviewer's tab name (D3). */
export const reviewerTab = (name) => `Review: ${name}`;
/** The reviewer tabs open in a space now: the names of its tabs that are reviewerTab(name) for one of `names`. */
export function openReviewerTabs(space, names) {
  const want = new Set((names ?? []).map(reviewerTab));
  return (space?.tabs ?? []).map((x) => x.name).filter((n) => want.has(n));
}

/**
 * The diff's base (D3) from git's answers as text: `originHead` is `git symbolic-ref --short refs/remotes/origin/HEAD`'s
 * stdout ("origin/main", or "" when there is none), `branches` is `git branch --list main master --format=%(refname:short)`'s.
 * origin/HEAD, else main, else master, else null.
 */
export function diffBase(originHead, branches) {
  const head = String(originHead ?? "").trim();
  if (/^[A-Za-z0-9._/-]+$/.test(head) && !head.startsWith("-")) return head;
  const list = String(branches ?? "").split(/\r?\n/).map((l) => l.trim());
  return list.includes("main") ? "main" : list.includes("master") ? "master" : null;
}

/** Whether the Task's PR is a GitHub one (its id "repo#n"; Azure's are "repo!n"). */
export const isGithubPr = (pr) => Boolean(pr) && /#\d+$/.test(String(pr.id ?? ""));
export const AZURE_TOUR_NOTE = "Tourist reviews GitHub Pull Requests only; touring the branch";
export const TOURIST_INSTALL = "Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/CodeyPacker/herdr-mods/tree/main/tourist";

/**
 * What `t` opens (D3): Tourist's props for the Task's worktree `folder`, and a note to show (or null). A Task in PR on a
 * GitHub PR gets that PR's review ({ folder, pr }); every other Task, and an Azure PR (with AZURE_TOUR_NOTE), the branch tour.
 */
export function tourFor(task, folder) {
  if (task?.phase === "pr" && task.pr) {
    if (isGithubPr(task.pr)) return { props: { folder, pr: Number(task.pr.number) }, note: null };
    return { props: { folder, scope: "branch" }, note: AZURE_TOUR_NOTE };
  }
  return { props: { folder, scope: "branch" }, note: null };
}
/** The Tour tab's name (D3). */
export const tourTab = (task) => `Tour ${oneLine(task?.title ?? "")}`.slice(0, 40).trim();

/**
 * A reviewer's first message (D3, D4): its prompt; for "spec", the Ticket as Launch sends it (or a line saying it isn't
 * loaded) and the Task's reports; then the diff scope, the Reporting lines and the rule.
 * reviewer: { name, prompt }. task: the Task. scope: { folder, base, branch }. cli: wayfindr.mjs's path as the space's
 * machine spells it. ticket: the linked Ticket's full data, or null when not loaded.
 */
export function reviewerPrompt(reviewer, task, { folder, base, branch = null }, cli, ticket = null) {
  const lines = [reviewer.prompt, ""];
  if (reviewer.name === "spec") {
    if (ticket) lines.push(...ticketDataLines(ticket), "");
    else if (task.ticket) lines.push(`The Task is for Ticket ${task.ticket.id}, which Wayfindr hasn't loaded: read its acceptance criteria from the tracker yourself.`, "");
    else lines.push("The Task has no Ticket: use the Task's reports as the criteria.", "");
    const reports = (task.reports ?? []).slice(-10);
    lines.push("## The Task's reports", ...(reports.length ? reports.map((r) => `- ${r.phase} · ${r.from}: ${oneLine(r.text)}`) : ["None."]), "");
  }
  const node = `node "${cli}"`;
  lines.push("## What to review",
    `The branch${branch ? ` ${oneLine(branch)}` : ""} in ${folder}, against ${base}: \`git diff --merge-base ${base}\` there, and the untracked files \`git status\` lists.`, "",
    "## Reporting", "Run these from that folder. A file path is relative to the repository's root.",
    `- For each finding: ${node} finding --task ${task.key} --reviewer ${reviewer.name} --file <path> --line <n> --severity <low|medium|high> "<text>"`,
    `- Once, at the end: ${node} report --task ${task.key} "${reviewer.name} review: <summary>"`, "",
    "Do not change any file. Do not post anything anywhere.");
  return lines.join("\n");
}

// Kanban alignment (#58): a per-Board map from phase to column name, read against the Board's columns ({ id, name }) and
// the linked Ticket ({ columnId }). Pure. Wayfindr never moves a card by itself: every move is asked first.

/** The phases a Board's `columns` may map (D1): every phase but New. */
export const MAPPED_PHASES = PHASES.filter((p) => p !== "new");

/** Config errors for a Board's `columns` (D1): an object from MAPPED_PHASES to a column name. */
export function columnMapErrors(v, at) {
  if (v == null) return [];
  if (!isObj(v)) return [`${at}: an object from phase (${MAPPED_PHASES.join(", ")}) to a column name on the Board`];
  const out = [];
  for (const [k, name] of Object.entries(v)) {
    if (!MAPPED_PHASES.includes(k)) out.push(`${at}.${k}: not a phase; use ${MAPPED_PHASES.join(", ")}`);
    else if (!str(name) || !name.trim()) out.push(`${at}.${k}: the name of a column on the Board`);
  }
  return out;
}

const norm = (s) => String(s ?? "").trim().toLowerCase();
const rank = (p) => PHASES.indexOf(p);

/** The mapped names that aren't columns of the loaded Board (D1), as errors to show with the Board. */
export function unknownColumns(mapping, columns, at = "columns") {
  const names = (columns ?? []).map((c) => c.name);
  return Object.entries(isObj(mapping) ? mapping : {}).filter(([p, n]) => MAPPED_PHASES.includes(p) && str(n) && !names.some((x) => norm(x) === norm(n)))
    .map(([p, n]) => `${at}.${p}: "${n}" isn't a column on this Board (${names.join(", ") || "none"})`);
}

/** The Ticket's column name, or null when it is in none of `columns`. */
export const columnName = (ticket, columns) => (columns ?? []).find((c) => c.id === ticket?.columnId)?.name ?? null;

/** The phase a column name is mapped to (the earliest when two are), or null. */
export function phaseOfColumn(mapping, name) {
  if (!isObj(mapping) || !str(name)) return null;
  return MAPPED_PHASES.find((p) => str(mapping[p]) && norm(mapping[p]) === norm(name)) ?? null;
}

/** The Board's column for a phase: { id, name } when the phase is mapped and the column is on the Board, else null. */
export function columnForPhase(mapping, phase, columns) {
  const n = isObj(mapping) ? mapping[phase] : null;
  return str(n) ? (columns ?? []).find((c) => norm(c.name) === norm(n)) ?? null : null;
}

// The column a Task's card belongs in: its phase's, else the latest mapped phase before it (a Test Task's card stays in
// Build's column when Test has none). { phase, column } or null when no phase up to the Task's is mapped.
function boardTarget(task, mapping, columns) {
  for (let i = rank(task?.phase); i > 0; i--) {
    const column = columnForPhase(mapping, PHASES[i], columns);
    if (column) return { phase: PHASES[i], column };
  }
  return null;
}

/**
 * Whether the Board is behind the Task (D2): its Ticket's column is mapped to an earlier phase than the column the Task
 * belongs in (its phase's, else the latest mapped one before it). Returns that column ({ id, name }) to offer the move to,
 * or null. Never for a New Task.
 */
export function boardBehind(task, ticket, mapping, columns) {
  if (!task || !ticket || task.phase === "new") return null;
  const at = phaseOfColumn(mapping, columnName(ticket, columns)), target = boardTarget(task, mapping, columns);
  return at && target && rank(at) < rank(target.phase) ? target.column : null;
}

/**
 * The board kickback (D2): when the Ticket's column changed since `previousColumn` (the Task's seenColumn; null: not
 * seen yet, so nothing) to a column mapped to an earlier phase than the column the Task belongs in, the Task goes to
 * Build with kickback { from: "board", text: "<old> → <new>" and the newest comment's first 200 characters when given }
 * and a report from "board". Returns that Task, or null. Never for a New or Done Task.
 */
export function boardKickback(task, ticket, mapping, columns, previousColumn, { now, comment = null } = {}) {
  if (!task || !ticket || ["new", "done"].includes(task.phase)) return null;
  const name = columnName(ticket, columns);
  if (!name || !str(previousColumn) || norm(name) === norm(previousColumn)) return null;
  const at = phaseOfColumn(mapping, name), target = boardTarget(task, mapping, columns);
  if (!at || !target || rank(at) >= rank(target.phase)) return null;
  const said = str(comment) ? oneLine(comment).trim().slice(0, 200) : "";
  const text = `${previousColumn} → ${name}${said ? `: ${said}` : ""}`;
  return { ...task, phase: "build", seenColumn: name, help: null, askedMove: null, pendingMove: null, kickback: { from: "board", text, at: now },
    reports: keep(task.reports, { phase: "build", text, at: now, from: "board" }, MAX_REPORTS) };
}

/** The Task with seenColumn set to its Ticket's column now, or the same Task when that is known already (or unknown). */
export function seeColumn(task, ticket, columns) {
  const name = columnName(ticket, columns);
  return name && name !== task.seenColumn ? { ...task, seenColumn: name } : task;
}

/**
 * The move to ask about for a Task (D3): its phase's column ({ id, name }) when the phase is mapped, the column is on the
 * Board, the card is elsewhere and the ask wasn't answered for this phase (askedMove). Else null.
 */
export function moveAsk(task, ticket, mapping, columns) {
  if (!task || !ticket || task.askedMove?.phase === task.phase) return null;
  const col = columnForPhase(mapping, task.phase, columns);
  return col && col.id !== ticket.columnId ? col : null;
}

/** An answered move ask (D3): asked for this phase, so not again until the phase changes; nothing pending. */
export const answerMove = (task, now) => ({ ...task, askedMove: { phase: task.phase, at: now }, pendingMove: null });

// The PR phase (#58 D4). Reviewer states that ask for changes: GitHub's "changes" (CHANGES_REQUESTED), and Azure's
// "rejected" vote.
const CHANGES = new Set(["changes", "changes_requested", "rejected"]);

/**
 * What Wayfindr knows of a Task's PR (D4), from cached data only: pr (prForTask's, from the open PR list, or null),
 * detail (the PR's cached detail, or null), ticketPrs (the linked Ticket's loaded detail's pullRequests, or null). A PR
 * that left the open list is still known by the Task's seenPr id. Returns { id, number, state: "open" | "draft" |
 * "merged" | "closed", updatedAt, changes: the first reviewer who requested changes, or null } or null.
 */
export function prSignal(task, pr, detail, ticketPrs) {
  const id = pr?.id ?? task?.seenPr?.id ?? null;
  if (!id) return null;
  const d = detail && detail.id === id ? detail : null;
  const linked = (ticketPrs ?? []).find((x) => x?.id === id && (x.state === "merged" || x.state === "closed"));
  const state = d?.state === "merged" || d?.state === "closed" ? d.state : linked ? linked.state : pr ? pr.state : d?.state ?? null;
  if (!state) return null;
  const changes = (d?.reviewers ?? []).find((r) => CHANGES.has(r?.state))?.name ?? null;
  return { id, number: String(id).split(/[#!]/).pop(), state, updatedAt: d?.updatedAt ?? pr?.updatedAt ?? null, changes };
}

/**
 * The PR rules (D4) on one Task, with prSignal's `sig`. Returns the changed Task, or null.
 * - Review with a PR open (and PR in its phases): to PR, a report from "pr". The one derived forward move.
 * - PR with a reviewer asking for changes, or the PR closed unmerged: to Build with kickback { from: "pr" } and a
 *   report, once per PR updatedAt (seenPr).
 * - PR otherwise: seenPr follows the PR. A merged PR changes nothing here: the view offers Done.
 */
export function prStep(task, sig, now) {
  if (!task || !sig) return null;
  const seen = { id: sig.id, updatedAt: sig.updatedAt ?? null };
  if (task.phase === "review" && (sig.state === "open" || sig.state === "draft") && phasesOf(task).includes("pr")) {
    const text = `PR #${sig.number} opened`;
    return { ...task, phase: "pr", seenPr: seen, askedMove: null, pendingMove: null, help: null,
      reports: keep(task.reports, { phase: "pr", text, at: now, from: "pr" }, MAX_REPORTS) };
  }
  if (task.phase !== "pr") return null;
  if (task.seenPr?.id === seen.id && task.seenPr.updatedAt === seen.updatedAt) return null;
  const why = sig.state === "closed" ? "PR closed" : sig.state !== "merged" && sig.changes ? `${sig.changes} requested changes` : null;
  if (!why) return { ...task, seenPr: seen };
  return { ...task, phase: "build", seenPr: seen, askedMove: null, pendingMove: null, kickback: { from: "pr", text: why, at: now },
    reports: keep(task.reports, { phase: "build", text: why, at: now, from: "pr" }, MAX_REPORTS) };
}

// Done (#58 D5).

/** How long a Done Task stays in the Tasks view's Done column. */
export const DONE_SHOWN_MS = 24 * 3600_000;
/** When the Task became Done: its newest Done report, else its last status change. */
export const doneAt = (task) => [...(task?.reports ?? [])].reverse().find((r) => r?.phase === "done" && typeof r.at === "number")?.at ?? task?.last?.at ?? 0;

/**
 * The Tasks the Tasks view shows (D5): every shown (unarchived) Task that isn't Done, and every Done Task, archived or
 * not, for DONE_SHOWN_MS after it became Done. all: deriveTasks' tasks; shown: its shown. An archived one gets agent
 * and pr null.
 */
export function tasksForView(all, shown, now) {
  const byKey = new Map((shown ?? []).map((t) => [t.key, t]));
  return (all ?? []).filter((t) => (t.phase === "done" ? now - doneAt(t) < DONE_SHOWN_MS : !t.archived))
    .map((t) => byKey.get(t.key) ?? { ...t, agent: null, pr: null });
}

/**
 * The folders that may be worktrees Launch made for this Task (D5): in its `folders`, a path with a part named after the
 * Ticket as Launch names it (<id>-<slug>, or <clone>-<id>-<slug> beside a clone); that part's path and the one below it.
 * The removal script keeps only those that are linked worktrees' top folders. [] without a Ticket.
 */
export function launchWorktrees(task) {
  if (!task?.ticket?.id) return [];
  const pre = ticketPrefix(task.ticket).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const named = new RegExp(`^(?:.+-)?${pre}[a-z0-9-]+$`);
  const out = [], seen = new Set();
  const add = (p) => { if (!seen.has(pathKey(p))) { seen.add(pathKey(p)); out.push(p); } };
  for (const f of task.folders ?? []) {
    const parts = [...String(f).matchAll(/[^\\/]+/g)];
    const i = parts.findIndex((m) => named.test(m[0]));
    if (i < 0) continue;
    const end = (j) => String(f).slice(0, parts[j].index + parts[j][0].length);
    add(end(i));
    if (parts[i + 1]) add(end(i + 1));
  }
  return out;
}
