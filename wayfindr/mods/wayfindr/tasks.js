// Tasks (#55): one unit of agent work, bound to one Herdr space, optionally linked to a Ticket. Pure: no
// Herdr imports, so it runs under node for tests. Wayfindr derives Tasks from spaces() and agents() on its
// 2 s timer and keeps one file per Task under data/wayfindr/tasks/<key>.json in Herdr's home:
// { version: 1, key, space, title, ticket: { profile, board, id } | null, phase, last: { status, at }, archived, reports, findings }
// `last` is the most urgent agent status Wayfindr last saw in the space (null: no agent) and when it changed.
// The agents and the PR are derived, never stored.
import { ticketFolder } from "./launch.js";

export const PHASES = ["new", "plan", "build", "test", "review", "pr", "done"];
export const PHASE_LABELS = { new: "New", plan: "Plan", build: "Build", test: "Test", review: "Review", pr: "PR", done: "Done" };

export const TASKS_DIR = "data/wayfindr/tasks";
/** A space id as a file name: every character outside [A-Za-z0-9._-] becomes "_". */
export const taskKey = (spaceId) => String(spaceId ?? "").replace(/[^A-Za-z0-9._-]/g, "_");
export const taskFile = (home, key) => `${home}/${TASKS_DIR}/${key}.json`;

// The order SpaceInfo.status uses: blocked > done > working > idle.
const RANK = { blocked: 3, done: 2, working: 1, idle: 0 };
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v) => typeof v === "string" && v.length > 0;

const validTicket = (t) => isObj(t) && str(t.profile) && str(t.board) && str(t.id) ? { profile: t.profile, board: t.board, id: t.id } : null;
const validLast = (l) => isObj(l) && (l.status === null || l.status in RANK) && typeof l.at === "number" ? { status: l.status, at: l.at } : null;

/** A Task file's text as a Task, or null when it isn't one (unreadable, another version, no key or space). */
export function parseTask(text) {
  let raw;
  try { raw = JSON.parse(text ?? ""); } catch { return null; }
  if (!isObj(raw) || raw.version !== 1 || !str(raw.key) || !str(raw.space)) return null;
  return {
    version: 1, key: raw.key, space: raw.space, title: typeof raw.title === "string" ? raw.title : "",
    ticket: validTicket(raw.ticket), phase: PHASES.includes(raw.phase) ? raw.phase : "new",
    last: validLast(raw.last) ?? { status: null, at: 0 },
    archived: typeof raw.archived === "string" ? raw.archived : null,
    reports: Array.isArray(raw.reports) ? raw.reports : [], findings: Array.isArray(raw.findings) ? raw.findings : [],
  };
}

/** The stored fields only: what deriveTasks adds for showing (agent, pr) stays out. */
export function serializeTask(t) {
  const { version, key, space, title, ticket, phase, last, archived, reports, findings } = { version: 1, ...t };
  return JSON.stringify({ version, key, space, title, ticket: ticket ?? null, phase, last, archived: archived ?? null, reports: reports ?? [], findings: findings ?? [] }, null, 2) + "\n";
}

/** A new Task for a space. */
export function newTask({ space, title, ticket = null, phase = "new", status = null, now }) {
  return { version: 1, key: taskKey(space), space, title: String(title ?? ""), ticket, phase, last: { status, at: now }, archived: null, reports: [], findings: [] };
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
 * prs: PrSummary[] with `branch`. Returns { number, state: "open" | "draft", url, id } or null.
 */
export function prForTask(task, { prs, tickets, space } = {}) {
  const branches = [];
  const tk = task.ticket && (tickets ?? []).find((t) => t.id === task.ticket.id && t.board === task.ticket.board && t.profile === task.ticket.profile);
  if (tk?.title != null) branches.push(ticketFolder(tk));
  if (str(space?.branch)) branches.push(space.branch);
  if (!branches.length) return null;
  const pr = (prs ?? []).find((p) => str(p?.branch) && branches.includes(p.branch));
  return pr ? { id: pr.id, number: prNumber(pr), state: pr.draft ? "draft" : "open", url: pr.url ?? null } : null;
}

/**
 * One derivation pass (D4). tasks: the Tasks read from their files (an array). spaces, agents: Herdr's.
 * tickets: [{ profile, board, id, title }] from the loaded Boards. prs: PrSummary[]. now: ms.
 * - A space with an agent and no Task gets one: New, titled by the space; Build and linked when the space's name
 *   starts with a Ticket's "<id> ". A New Task with no Ticket is linked the same way once its Ticket is loaded.
 * - A Task whose space is gone is archived (an ISO time); one whose space is back is un-archived.
 * - last changes only when the space's most urgent agent status changes.
 * Returns { tasks: every Task, stored fields only; shown: the unarchived ones with `agent` ({ name, status } or
 * null) and `pr` (prForTask) added; writes: the Tasks whose file must be written }.
 */
export function deriveTasks({ tasks, spaces, agents, prs, tickets, now }) {
  const byKey = new Map((tasks ?? []).map((t) => [t.key, t]));
  const spaceById = new Map((spaces ?? []).map((s) => [s.id, s]));
  const writes = [];
  const iso = new Date(now).toISOString();
  for (const s of spaces ?? []) {
    const key = taskKey(s.id);
    if (byKey.has(key) || !agentsIn(agents, s.id).length) continue;
    const tk = ticketForSpace(s, tickets);
    const t = newTask({ space: s.id, title: s.name, ticket: tk ? ticketRef(tk) : null, phase: tk ? "build" : "new", status: agentsIn(agents, s.id)[0].status, now });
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
          if (tk) { next.ticket = ticketRef(tk); next.phase = "build"; }
        }
      }
      if (next.archived !== t.archived || next.last !== t.last || next.ticket !== t.ticket) { t = next; writes.push(t); }
    }
    out.push(t);
  }
  const shown = out.filter((t) => !t.archived).map((t) => {
    const s = spaceById.get(t.space), a = agentsIn(agents, t.space)[0];
    return { ...t, agent: a ? { name: agentName(a), status: a.status } : null, pr: prForTask(t, { prs, tickets, space: s }) };
  });
  return { tasks: out, shown, writes };
}

/** Whether a Task waits on the person (D11): its agent is blocked or done, or it sits at a gate. */
export function needsYou(task) {
  if (!task || task.archived) return false;
  const s = task.last?.status;
  return s === "blocked" || s === "done" || task.phase === "review" || task.phase === "test" || task.phase === "pr";
}

// The inbox order: blocked, done, review, test, pr, working, idle.
function inboxRank(t) {
  const s = t.last?.status;
  if (s === "blocked") return 0;
  if (s === "done") return 1;
  const gate = ["review", "test", "pr"].indexOf(t.phase);
  if (gate >= 0) return 2 + gate;
  return s === "working" ? 5 : 6;
}

/** Tasks in inbox order, then by last.at newest first. A new array. */
export const orderForInbox = (tasks) => [...(tasks ?? [])].sort((x, y) => inboxRank(x) - inboxRank(y) || (y.last?.at ?? 0) - (x.last?.at ?? 0));

/** A short age: "now", "12m", "3h", "2d". */
export function since(ms) {
  const m = Math.floor(Math.max(0, ms) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/**
 * The card's agent line (D7) for a shown Task (deriveTasks' shown: `agent` and `pr` set): { tone, text }.
 * tone: "blocked" | "done" | "working" | "idle", which the view colors.
 */
export function overlayLine(task, now) {
  const a = task.agent, pr = task.pr ? ` · PR #${task.pr.number} ${task.pr.state}` : "";
  if (a?.status === "blocked") return { tone: "blocked", text: `waiting on a prompt${pr}` };
  if (a?.status === "done") return { tone: "done", text: `finished · ${a.name}${pr}` };
  if (a?.status === "working") return { tone: "working", text: `${task.phase} · ${a.name} · ${since(now - (task.last?.at ?? now))}${pr}` };
  return { tone: "idle", text: `idle · space open${pr}` };
}
