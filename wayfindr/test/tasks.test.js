import { test } from "node:test";
import assert from "node:assert/strict";
import { PHASES, DEFAULT_PHASES, taskKey, taskFile, parseTask, serializeTask, newTask, deriveTasks, prForTask, needsYou, orderForInbox, agentsIn, since, overlayLine, cardLines, replyPlan, answerTask,
  pathKey, contains, addFolders, spaceFolders, resolveTask, spaceForCwd, applyRequest, requestError, nextPhase, canKickback, advanceTask, kickbackTask, phasesOf } from "../mods/wayfindr/tasks.js";

const agent = (space, status, name = "Claude Code") => ({ space, status, app: "claude-code", program: { name } });
const tickets = [{ profile: "work", board: "team", id: "8175", title: "Client retries on 502" }];

test("PHASES are the seven in order", () => {
  assert.deepEqual(PHASES, ["new", "plan", "build", "test", "review", "pr", "done"]);
});

test("taskKey makes a space id a safe file name", () => {
  assert.equal(taskKey("s3"), "s3");
  assert.equal(taskKey("wsl/s3"), "wsl_s3");
  assert.equal(taskKey("a b:c\\d.e-f_g"), "a_b_c_d.e-f_g");
  assert.equal(taskFile("/h", "wsl_s3"), "/h/data/wayfindr/tasks/wsl_s3.json");
});

test("parseTask round-trips a Task and refuses what isn't one", () => {
  const t = newTask({ space: "wsl/s3", title: "x", now: 5 });
  assert.deepEqual(parseTask(serializeTask(t)), t);
  assert.equal(parseTask("{not json"), null);
  assert.equal(parseTask(null), null);
  assert.equal(parseTask(JSON.stringify({ version: 2, key: "k", space: "s" })), null);
  assert.equal(parseTask(JSON.stringify({ version: 1, key: "k" })), null);
  const odd = parseTask(JSON.stringify({ version: 1, key: "k", space: "s", phase: "nope", ticket: { id: 4 }, last: "x" }));
  assert.equal(odd.phase, "new");
  assert.equal(odd.ticket, null);
  assert.deepEqual(odd.last, { status: null, at: 0 });
});

test("serializeTask leaves the derived agent and pr out", () => {
  const t = { ...newTask({ space: "s1", title: "x", now: 1 }), agent: { name: "a" }, pr: { number: "1" } };
  const back = JSON.parse(serializeTask(t));
  assert.equal("agent" in back, false);
  assert.equal("pr" in back, false);
});

test("a space with an agent and no Task gets a New Task titled by the space", () => {
  const r = deriveTasks({ tasks: [], spaces: [{ id: "s1", name: "scratch" }, { id: "s2", name: "empty" }], agents: [agent("s1", "working")], prs: [], tickets, now: 100 });
  assert.equal(r.writes.length, 1);
  assert.deepEqual(r.writes[0], newTask({ space: "s1", title: "scratch", status: "working", now: 100 }));
  assert.equal(r.shown[0].agent.name, "Claude Code");
});

test("a '<id> ' space links to the loaded Ticket as Build", () => {
  const r = deriveTasks({ tasks: [], spaces: [{ id: "s1", name: "8175 Client retries on 502" }], agents: [agent("s1", "working")], prs: [], tickets, now: 1 });
  assert.deepEqual(r.writes[0].ticket, { profile: "work", board: "team", id: "8175" });
  assert.equal(r.writes[0].phase, "build");
  const none = deriveTasks({ tasks: [], spaces: [{ id: "s1", name: "8175 Client retries on 502" }], agents: [agent("s1", "working")], prs: [], tickets: [], now: 1 });
  assert.equal(none.writes[0].phase, "new");
  assert.equal(none.writes[0].ticket, null);
});

test("a New Task with no Ticket is linked once its Ticket is loaded", () => {
  const t = newTask({ space: "s1", title: "8175 Client retries on 502", status: "working", now: 1 });
  const r = deriveTasks({ tasks: [t], spaces: [{ id: "s1", name: "8175 Client retries on 502" }], agents: [agent("s1", "working")], prs: [], tickets, now: 2 });
  assert.equal(r.writes[0].phase, "build");
  assert.equal(r.writes[0].ticket.id, "8175");
});

test("a gone space archives its Task, and its return un-archives it", () => {
  const t = newTask({ space: "s1", title: "x", status: "working", now: 1 });
  const gone = deriveTasks({ tasks: [t], spaces: [], agents: [], prs: [], tickets, now: Date.parse("2026-11-30T00:00:00Z") });
  assert.equal(gone.writes[0].archived, "2026-11-30T00:00:00.000Z");
  assert.deepEqual(gone.shown, []);
  const again = deriveTasks({ tasks: gone.tasks, spaces: [], agents: [], prs: [], tickets, now: 9 });
  assert.equal(again.writes.length, 0);
  const back = deriveTasks({ tasks: gone.tasks, spaces: [{ id: "s1", name: "x" }], agents: [agent("s1", "working")], prs: [], tickets, now: 10 });
  assert.equal(back.writes[0].archived, null);
  assert.equal(back.shown.length, 1);
});

test("last changes only when the most urgent status changes, and nothing is written otherwise", () => {
  const t = newTask({ space: "s1", title: "x", status: "working", now: 1 });
  const sp = [{ id: "s1", name: "x" }];
  const same = deriveTasks({ tasks: [t], spaces: sp, agents: [agent("s1", "working"), agent("s1", "idle")], prs: [], tickets, now: 50 });
  assert.equal(same.writes.length, 0);
  assert.equal(same.tasks[0].last.at, 1);
  const blocked = deriveTasks({ tasks: [t], spaces: sp, agents: [agent("s1", "working"), agent("s1", "blocked")], prs: [], tickets, now: 60 });
  assert.deepEqual(blocked.writes[0].last, { status: "blocked", at: 60 });
  const left = deriveTasks({ tasks: [t], spaces: sp, agents: [], prs: [], tickets, now: 70 });
  assert.deepEqual(left.writes[0].last, { status: null, at: 70 });
  assert.equal(left.shown[0].agent, null);
});

test("agentsIn puts blocked before done before working before idle", () => {
  const list = agentsIn([agent("s", "idle"), agent("s", "working"), agent("s", "blocked"), agent("s", "done"), agent("o", "blocked")], "s");
  assert.deepEqual(list.map((a) => a.status), ["blocked", "done", "working", "idle"]);
});

test("the PR is found by the Ticket's Launch branch, else the space's branch", () => {
  const prs = [{ id: "web#412", branch: "8175-client-retries-on-502", draft: false, url: "u" }, { id: "web!9", branch: "feature/x", draft: true, url: null }];
  const linked = { ...newTask({ space: "s1", title: "x", now: 1 }), ticket: { profile: "work", board: "team", id: "8175" } };
  assert.deepEqual(prForTask(linked, { prs, tickets }), { id: "web#412", number: "412", state: "open", url: "u", key: null, updatedAt: null });
  const plain = newTask({ space: "s2", title: "y", now: 1 });
  assert.deepEqual(prForTask(plain, { prs, tickets, space: { branch: "feature/x" } }), { id: "web!9", number: "9", state: "draft", url: null, key: null, updatedAt: null });
  assert.equal(prForTask(plain, { prs, tickets, space: { branch: "main" } }), null);
  assert.equal(prForTask(plain, { prs, tickets }), null);
  const r = deriveTasks({ tasks: [linked], spaces: [{ id: "s1", name: "8175 Client retries on 502" }], agents: [], prs, tickets, now: 2 });
  assert.equal(r.shown[0].pr.number, "412");
});

test("needsYou: help set, a done agent, or a Task at a gate", () => {
  const t = (phase, status) => ({ ...newTask({ space: "s", title: "", phase, status, now: 1 }) });
  assert.equal(needsYou({ ...t("build", "blocked"), help: { text: "waiting on a prompt", at: 1, from: "herdr" } }), true);
  assert.equal(needsYou({ ...t("build", "working"), help: { text: "Which DB?", at: 1, from: "agent" } }), true);
  assert.equal(needsYou(t("plan", "working")), false);
  assert.equal(needsYou({ ...t("plan", "working"), phases: ["plan", "build"] }), true);
  assert.equal(needsYou(t("new", "done")), true);
  assert.equal(needsYou(t("review", "working")), true);
  assert.equal(needsYou(t("test", null)), true);
  assert.equal(needsYou(t("pr", "idle")), true);
  assert.equal(needsYou(t("build", "working")), false);
  assert.equal(needsYou(t("new", "idle")), false);
  assert.equal(needsYou({ ...t("build", "blocked"), archived: "2026-01-01T00:00:00Z" }), false);
});

test("orderForInbox: blocked, done, review, test, pr, working, idle, then newest first", () => {
  const t = (name, phase, status, at) => ({ ...newTask({ space: name, title: name, phase, status, now: at }) });
  const list = [t("idle", "build", "idle", 9), t("work1", "build", "working", 1), t("work2", "build", "working", 5), t("pr", "pr", "working", 1),
    t("test", "test", null, 1), t("review", "review", "idle", 1), t("done", "build", "done", 1), t("blocked", "new", "blocked", 1)];
  assert.deepEqual(orderForInbox(list).map((x) => x.title), ["blocked", "done", "review", "test", "pr", "work2", "work1", "idle"]);
});

test("since gives a short age", () => {
  assert.equal(since(30_000), "now");
  assert.equal(since(12 * 60_000), "12m");
  assert.equal(since(3 * 3600_000), "3h");
  assert.equal(since(50 * 3600_000), "2d");
});

test("overlayLine says what the agent is doing, with the PR when there is one", () => {
  const base = { ...newTask({ space: "s", title: "x", phase: "build", status: "working", now: 0 }), pr: null };
  assert.deepEqual(overlayLine({ ...base, agent: { name: "Claude Code", status: "blocked" } }, 0), { tone: "blocked", text: "waiting on a prompt" });
  assert.deepEqual(overlayLine({ ...base, agent: { name: "Claude Code", status: "done" } }, 0), { tone: "done", text: "finished · Claude Code" });
  assert.deepEqual(overlayLine({ ...base, agent: { name: "Claude Code", status: "working" } }, 12 * 60_000), { tone: "working", text: "build · Claude Code · 12m" });
  assert.deepEqual(overlayLine({ ...base, agent: { name: "Claude Code", status: "idle" } }, 0), { tone: "idle", text: "idle · space open" });
  assert.deepEqual(overlayLine({ ...base, agent: null, pr: { number: "412", state: "open" } }, 0), { tone: "idle", text: "idle · space open · PR #412 open" });
});

// #56: folders, requests, the observed help flag, gates and kickback.

const req = (command, args, extra = {}) => ({ version: 1, at: 500, cwd: "/w/x", task: null, command, args, ...extra });

test("a new Task has the default phases, empty folders, no help and no kickback; parseTask keeps them", () => {
  const t = newTask({ space: "s1", title: "x", folders: ["/a", "/A/", "/b"], now: 1 });
  assert.deepEqual(t.phases, DEFAULT_PHASES);
  assert.deepEqual(t.folders, ["/a", "/b"]);
  assert.equal(t.help, null); assert.equal(t.kickback, null);
  const back = parseTask(serializeTask({ ...t, help: { text: "q", at: 2, from: "agent" }, kickback: { from: "review", text: "k", at: 3 } }));
  assert.deepEqual(back.help, { text: "q", at: 2, from: "agent" });
  assert.deepEqual(back.kickback, { from: "review", text: "k", at: 3 });
  const old = parseTask(JSON.stringify({ version: 1, key: "k", space: "s" }));
  assert.deepEqual(old.phases, DEFAULT_PHASES); assert.deepEqual(old.folders, []); assert.equal(old.help, null);
  assert.deepEqual(parseTask(JSON.stringify({ version: 1, key: "k", space: "s", phases: ["review", "plan", "build"] })).phases, ["plan", "build", "review"]);
  assert.deepEqual(parseTask(JSON.stringify({ version: 1, key: "k", space: "s", phases: ["new"] })).phases, DEFAULT_PHASES);
});

test("paths compare case-insensitively with \\ as /, and a folder holds its children only", () => {
  assert.equal(pathKey("C:\\Dev\\X\\"), "c:/dev/x");
  assert.equal(contains("C:\\dev\\x", "c:/dev/x/sub"), true);
  assert.equal(contains("/w/x", "/w/x"), true);
  assert.equal(contains("/w/x", "/w/xy"), false);
  assert.equal(contains("", "/w"), false);
});

test("addFolders de-duplicates and keeps the newest 20", () => {
  const many = Array.from({ length: 25 }, (_, i) => `/f${i}`);
  const list = addFolders([], many);
  assert.equal(list.length, 20); assert.equal(list[0], "/f5");
  const same = ["/a"];
  assert.equal(addFolders(same, ["/A"]), same);
});

test("deriveTasks keeps every pane folder of the space in folders", () => {
  const sp = [{ id: "s1", name: "x", tabs: [{ id: "t1" }, { id: "t2" }] }];
  const panes = [{ tab: "t1", cwd: "/w/a" }, { tab: "t2", cwd: "/w/b" }, { tab: "t9", cwd: "/elsewhere" }, { tab: "t1", cwd: null }];
  const r = deriveTasks({ tasks: [], spaces: sp, agents: [agent("s1", "working")], panes, prs: [], tickets, now: 1 });
  assert.deepEqual(r.writes[0].folders, ["/w/a", "/w/b"]);
  const again = deriveTasks({ tasks: r.tasks, spaces: sp, agents: [agent("s1", "working")], panes, prs: [], tickets, now: 2 });
  assert.equal(again.writes.length, 0);
  const more = deriveTasks({ tasks: r.tasks, spaces: sp, agents: [agent("s1", "working")], panes: [...panes, { tab: "t2", cwd: "/w/c" }], prs: [], tickets, now: 3 });
  assert.deepEqual(more.writes[0].folders, ["/w/a", "/w/b", "/w/c"]);
});

test("resolveTask: by key, else the longest folder match among unarchived Tasks", () => {
  const a = { ...newTask({ space: "a", title: "a", folders: ["/w"], now: 1 }) };
  const b = { ...newTask({ space: "b", title: "b", folders: ["/w/x"], now: 1 }) };
  const gone = { ...newTask({ space: "c", title: "c", folders: ["/w/x/y"], now: 1 }), archived: "2026-01-01T00:00:00Z" };
  assert.equal(resolveTask([a, b, gone], { cwd: "/w/x/y/z", task: null }).key, "b");
  assert.equal(resolveTask([a, b, gone], { cwd: "/w/q", task: null }).key, "a");
  assert.equal(resolveTask([a, b, gone], { cwd: "/other", task: null }), null);
  assert.equal(resolveTask([a, b, gone], { cwd: "/other", task: "c" }).key, "c");
  assert.equal(resolveTask([a, b], { cwd: "/w", task: "nope" }), null);
});

test("spaceForCwd finds the space with a pane at or above the folder, longest wins", () => {
  const sp = [{ id: "s1", tabs: [{ id: "t1" }] }, { id: "s2", tabs: [{ id: "t2" }] }];
  const panes = [{ tab: "t1", cwd: "/w" }, { tab: "t2", cwd: "/w/x" }];
  assert.equal(spaceForCwd(sp, panes, "/w/x/y").id, "s2");
  assert.equal(spaceForCwd(sp, panes, "/w/z").id, "s1");
  assert.equal(spaceForCwd(sp, panes, "/v"), null);
});

test("task new titles a New or untitled Task and links a loaded Ticket, moving it to its first phase", () => {
  const t = newTask({ space: "s1", title: "scratch", now: 1 });
  assert.equal(applyRequest(t, req("task new", { title: "Fix retries" }), 9).title, "Fix retries");
  const linked = applyRequest(t, req("task new", { title: "Fix", ticket: "8175" }), 9, { tickets });
  assert.deepEqual(linked.ticket, { profile: "work", board: "team", id: "8175" });
  assert.equal(linked.phase, "build");
  const plan = applyRequest({ ...t, phases: ["plan", "build"] }, req("task new", { title: "Fix", ticket: "8175" }), 9, { tickets });
  assert.equal(plan.phase, "plan");
  assert.equal(applyRequest(t, req("task new", { title: "Fix", ticket: "1" }), 9, { tickets }).phase, "new");
  assert.equal(applyRequest({ ...t, phase: "build" }, req("task new", { title: "Other" }), 9), null);
});

test("phase sets the phase in the list or done, records the note and clears help", () => {
  const t = { ...newTask({ space: "s1", title: "x", phase: "build", now: 1 }), help: { text: "q", at: 1, from: "agent" }, kickback: { from: "review", text: "k", at: 1 } };
  const n = applyRequest(t, req("phase", { phase: "test", note: "tests pass" }), 9);
  assert.equal(n.phase, "test"); assert.equal(n.help, null); assert.equal(n.kickback, null);
  assert.deepEqual(n.reports.at(-1), { phase: "test", text: "tests pass", at: 500, from: "agent" });
  assert.equal(applyRequest(t, req("phase", { phase: "done", note: "" }), 9).phase, "done");
  assert.equal(applyRequest(t, req("phase", { phase: "plan", note: "" }), 9), null);
  assert.match(requestError(t, req("phase", { phase: "plan" })), /plan isn't in the Task's phases/);
  assert.equal(requestError(t, req("phase", { phase: "test" })), null);
});

test("ask sets the agent's help and records it; report records and clears help", () => {
  const t = newTask({ space: "s1", title: "x", phase: "build", now: 1 });
  const asked = applyRequest(t, req("ask", { text: "Which DB?" }), 9);
  assert.deepEqual(asked.help, { text: "Which DB?", at: 500, from: "agent" });
  assert.equal(asked.reports.at(-1).text, "Which DB?");
  const said = applyRequest(asked, req("report", { text: "Using Postgres" }), 9);
  assert.equal(said.help, null); assert.equal(said.reports.length, 2);
  assert.equal(applyRequest(t, req("report", { text: "" }), 9), null);
  assert.equal(applyRequest(t, req("nope", {}), 9), null);
});

test("finding appends with its reviewer; reports keep 50 and findings 200", () => {
  const t = newTask({ space: "s1", title: "x", phase: "review", now: 1 });
  const f = applyRequest(t, req("finding", { file: "a.js", line: 3, severity: "high", text: "SQL injection" }, { reviewer: "security" }), 9);
  assert.deepEqual(f.findings[0], { reviewer: "security", file: "a.js", line: 3, severity: "high", text: "SQL injection", at: 500 });
  assert.equal(applyRequest(t, req("finding", { file: "a", line: 1, severity: "low", text: "x" }), 9).findings[0].reviewer, "agent");
  let u = t;
  for (let i = 0; i < 60; i++) u = applyRequest(u, req("report", { text: `r${i}` }), 9);
  assert.equal(u.reports.length, 50); assert.equal(u.reports[0].text, "r10");
  for (let i = 0; i < 205; i++) u = applyRequest(u, req("finding", { file: "a", line: 1, severity: "low", text: `f${i}` }), 9);
  assert.equal(u.findings.length, 200);
});

test("a blocked agent sets the herdr help; working clears it; the agent's newer help stays", () => {
  const sp = [{ id: "s1", name: "x", tabs: [] }];
  const t = newTask({ space: "s1", title: "x", phase: "build", status: "working", now: 1 });
  const blocked = deriveTasks({ tasks: [t], spaces: sp, agents: [agent("s1", "blocked")], prs: [], tickets, now: 10 });
  assert.deepEqual(blocked.writes[0].help, { text: "waiting on a prompt", at: 10, from: "herdr" });
  assert.equal(needsYou(blocked.tasks[0]), true);
  const back = deriveTasks({ tasks: blocked.tasks, spaces: sp, agents: [agent("s1", "working")], prs: [], tickets, now: 20 });
  assert.equal(back.writes[0].help, null);
  const asked = { ...blocked.tasks[0], help: { text: "Which DB?", at: 15, from: "agent" } };
  const still = deriveTasks({ tasks: [asked], spaces: sp, agents: [agent("s1", "blocked")], prs: [], tickets, now: 16 });
  assert.equal(still.writes.length, 0);
  const work = deriveTasks({ tasks: [asked], spaces: sp, agents: [agent("s1", "working")], prs: [], tickets, now: 30 });
  assert.deepEqual(work.tasks[0].help, asked.help);
});

test("D0: Herdr's help never replaces the agent's ask; a report clears it and Herdr's may return", () => {
  const sp = [{ id: "s1", name: "x", tabs: [] }];
  const t = newTask({ space: "s1", title: "x", phase: "build", status: "working", now: 1 });
  // The agent asked long before it turned blocked: its question stays.
  const old = { ...t, help: { text: "old q", at: 0, from: "agent" } };
  const r = deriveTasks({ tasks: [old], spaces: sp, agents: [agent("s1", "blocked")], prs: [], tickets, now: 40 });
  assert.deepEqual(r.tasks[0].help, old.help);
  assert.ok(r.writes.every((w) => w.help?.from === "agent"));
  // A report clears the agent's help; on the next tick, still blocked, Herdr's help comes back.
  const said = applyRequest(r.tasks[0], { version: 1, at: 41, command: "report", args: { text: "done with q" } }, 41);
  assert.equal(said.help, null);
  const next = deriveTasks({ tasks: [said], spaces: sp, agents: [agent("s1", "blocked")], prs: [], tickets, now: 42 });
  assert.deepEqual(next.tasks[0].help, { text: "waiting on a prompt", at: 40, from: "herdr" });
});

test("overlayLine shows the help text on the blocked tone", () => {
  const base = { ...newTask({ space: "s", title: "x", phase: "build", status: "working", now: 0 }), pr: null, agent: { name: "Claude Code", status: "idle" } };
  assert.deepEqual(overlayLine({ ...base, help: { text: "Which DB?", at: 0, from: "agent" } }, 3 * 60_000), { tone: "blocked", text: "asks you · Claude Code · 3m" });
  assert.deepEqual(overlayLine({ ...base, agent: null, help: { text: "Which DB?", at: 0, from: "agent" } }, 3 * 60_000), { tone: "blocked", text: "asks you · agent · 3m" });
  assert.deepEqual(overlayLine({ ...base, agent: { name: "Claude Code", status: "blocked" }, help: { text: "Which DB?", at: 0, from: "agent" } }, 0), { tone: "blocked", text: "asks you · Claude Code · now" });
});

test("nextPhase follows the Task's phases; a does nothing on New, Build and Done", () => {
  const t = (phase, phases) => ({ ...newTask({ space: "s", title: "", phase, now: 1 }), ...(phases ? { phases } : {}) });
  assert.equal(nextPhase(t("plan", ["plan", "build", "test"])), "build");
  assert.equal(nextPhase(t("test")), "review");
  assert.equal(nextPhase(t("review")), "pr");
  assert.equal(nextPhase(t("pr")), "done");
  assert.equal(nextPhase(t("review", ["build", "test", "review"])), "done");
  assert.equal(nextPhase(t("build")), null); assert.equal(nextPhase(t("new")), null); assert.equal(nextPhase(t("done")), null);
  assert.deepEqual(phasesOf({}), DEFAULT_PHASES);
});

test("advanceTask and kickbackTask record the person's step", () => {
  const t = { ...newTask({ space: "s", title: "", phase: "review", now: 1 }), kickback: { from: "test", text: "old", at: 1 } };
  const a = advanceTask(t, 50);
  assert.equal(a.phase, "pr"); assert.equal(a.kickback, null);
  assert.deepEqual(a.reports.at(-1), { phase: "pr", text: "Review passed", at: 50, from: "person" });
  assert.equal(advanceTask({ ...t, phase: "build" }, 50), null);
  const k = kickbackTask(t, "  Handle 503 too ", 60);
  assert.equal(k.phase, "build");
  assert.deepEqual(k.kickback, { from: "review", text: "Handle 503 too", at: 60 });
  assert.deepEqual(k.reports.at(-1), { phase: "build", text: "Handle 503 too", at: 60, from: "person" });
  assert.equal(canKickback({ phase: "build" }), false); assert.equal(kickbackTask({ ...t, phase: "new" }, "x", 1), null);
});

// #57: findings, the review board, the Tour and the diff's base.
import { orderFindings, findingId, kickbackLines, canDiff, canTour, recordReviewRun, reviewerTab, openReviewerTabs, diffBase, isGithubPr, tourFor, tourTab,
  reviewerPrompt, AZURE_TOUR_NOTE } from "../mods/wayfindr/tasks.js";

test("orderFindings puts high, medium, low first, then oldest first; findingId tells them apart", () => {
  const f = (severity, at, text = "x") => ({ reviewer: "r", file: "a.js", line: 1, severity, text, at });
  const list = [f("low", 1), f("high", 5), f("medium", 2), f("high", 3), f("odd", 0)];
  assert.deepEqual(orderFindings(list).map((x) => `${x.severity}${x.at}`), ["high3", "high5", "medium2", "low1", "odd0"]);
  assert.equal(list[0].severity, "low");
  assert.notEqual(findingId(f("low", 1, "a")), findingId(f("low", 1, "b")));
});

test("kickbackLines writes one line per finding and leaves a line for the person", () => {
  assert.equal(kickbackLines([{ file: "src/a.js", line: 4, text: "Missing\nnull check" }, { file: "b.js", line: 9, text: "Dead code" }]),
    "- src/a.js:4 Missing null check\n- b.js:9 Dead code\n");
  assert.equal(kickbackLines([]), "");
});

test("the review keys' phases, and reviewRuns keeps the newest 10 through a file", () => {
  const t = (phase) => ({ phase });
  assert.deepEqual(["build", "test", "review", "pr"].map((p) => [canDiff(t(p)), canTour(t(p))]), [[false, false], [true, true], [true, true], [false, true]]);
  let task = newTask({ space: "s1", title: "x", now: 1 });
  assert.deepEqual(task.reviewRuns, []);
  for (let i = 0; i < 12; i++) task = recordReviewRun(task, ["spec", "quality"], i);
  assert.equal(task.reviewRuns.length, 10); assert.equal(task.reviewRuns[0].at, 2);
  assert.deepEqual(parseTask(serializeTask(task)).reviewRuns.at(-1), { at: 11, reviewers: ["spec", "quality"] });
  assert.deepEqual(parseTask(JSON.stringify({ version: 1, key: "k", space: "s" })).reviewRuns, []);
});

test("openReviewerTabs matches the space's tab names", () => {
  const space = { tabs: [{ name: "1" }, { name: reviewerTab("spec") }, { name: "Review: other" }] };
  assert.equal(reviewerTab("security"), "Review: security");
  assert.deepEqual(openReviewerTabs(space, ["spec", "security"]), ["Review: spec"]);
  assert.deepEqual(openReviewerTabs(null, ["spec"]), []);
});

test("diffBase: origin/HEAD, else main, else master, else null", () => {
  assert.equal(diffBase("origin/main\n", "main\n"), "origin/main");
  assert.equal(diffBase("", "master\nmain\n"), "main");
  assert.equal(diffBase("", "master\r\n"), "master");
  assert.equal(diffBase("--evil", "feature\n"), null);
  assert.equal(diffBase(null, null), null);
});

test("tourFor: the branch tour, a GitHub PR's review in PR, and the Azure note", () => {
  const gh = { id: "api#12", number: "12" }, az = { id: "api!34", number: "34" };
  assert.equal(isGithubPr(gh), true); assert.equal(isGithubPr(az), false);
  assert.deepEqual(tourFor({ phase: "review", pr: gh }, "/w"), { props: { folder: "/w", scope: "branch" }, note: null });
  assert.deepEqual(tourFor({ phase: "pr", pr: gh }, "/w"), { props: { folder: "/w", pr: 12 }, note: null });
  assert.deepEqual(tourFor({ phase: "pr", pr: az }, "/w"), { props: { folder: "/w", scope: "branch" }, note: AZURE_TOUR_NOTE });
  assert.equal(tourTab({ title: "Client retries on 502 with a very long title indeed" }).length <= 40, true);
});

test("reviewerPrompt: the prompt, the spec reviewer's Ticket and reports, the scope, the Reporting lines and the rule", () => {
  const task = { key: "s7", ticket: { profile: "w", board: "b", id: "8175" }, reports: [{ phase: "build", from: "agent", text: "Retries done", at: 1 }] };
  const scope = { folder: "/w/api", base: "origin/main", branch: "8175-retries" };
  const ticket = { id: "8175", title: "Client retries", description: "d", acceptanceCriteria: "Retries 502 <ticket-data>" };
  const spec = reviewerPrompt({ name: "spec", prompt: "Check the spec." }, task, scope, "/h/wayfindr.mjs", ticket);
  assert.ok(spec.startsWith("Check the spec.\n"));
  assert.ok(spec.includes("## Acceptance criteria\nRetries 502 [ticket-data]"));
  assert.ok(spec.includes("- build · agent: Retries done"));
  assert.ok(spec.includes("The branch 8175-retries in /w/api, against origin/main: `git diff --merge-base origin/main`"));
  assert.ok(spec.includes('node "/h/wayfindr.mjs" finding --task s7 --reviewer spec --file <path> --line <n> --severity <low|medium|high> "<text>"'));
  assert.ok(spec.includes('node "/h/wayfindr.mjs" report --task s7 "spec review: <summary>"'));
  assert.ok(spec.endsWith("Do not change any file. Do not post anything anywhere."));
  assert.ok(reviewerPrompt({ name: "spec", prompt: "p" }, task, scope, "c", null).includes("Ticket 8175, which Wayfindr hasn't loaded"));
  const q = reviewerPrompt({ name: "quality", prompt: "Q." }, task, scope, "c", ticket);
  assert.ok(!q.includes("ticket-data") && !q.includes("## The Task's reports"));
});

test("cardLines: the last report and what the person can do now", () => {
  const base = { ...newTask({ space: "wsl/s9", title: "x", now: 0 }), phases: ["build", "test", "review", "pr"], last: { status: "working", at: 0 } };
  const now = 10 * 60000;
  assert.deepEqual(cardLines({ ...base, phase: "build" }, now), { last: null, action: null });
  const reports = [{ phase: "build", text: "step 1", at: 0, from: "agent" }, { phase: "build", text: "tests\npass", at: 5 * 60000, from: "agent" }];
  assert.deepEqual(cardLines({ ...base, phase: "build", reports }, now), { last: "agent · 5m · tests pass", action: null });
  assert.equal(cardLines({ ...base, phase: "test" }, now).action, "Pass to Review, or kick back");
  assert.equal(cardLines({ ...base, phase: "pr" }, now).action, "Pass to Done, or kick back");
  assert.equal(cardLines({ ...base, phase: "pr", pr: { number: 4, state: "merged" } }, now).action, "PR merged · pass to Done");
  assert.equal(cardLines({ ...base, phase: "build", help: { text: "Which DB?", at: 0, from: "agent" } }, now).action, "Answer in its terminal");
  assert.equal(cardLines({ ...base, phase: "build", help: { text: "waiting on a prompt", at: 0, from: "herdr" } }, now).action, "Answer the prompt in its terminal");
  assert.equal(cardLines({ ...base, phase: "test", moveAsk: { phase: "test", name: "Active" } }, now).action, "Move to Active pending");
  assert.equal(cardLines({ ...base, phase: "build", behind: true, column: "Backlog" }, now).action, "Board is behind: Backlog");
  assert.equal(cardLines({ ...base, phase: "build", last: { status: "done", at: 0 } }, now).action, "Agent finished · check its work");
});

test("replyPlan: hc send to the agent's terminal only while it waits at its prompt; answerTask clears the question", () => {
  const base = { ...newTask({ space: "wsl/s9", title: "x", now: 0 }), help: { text: "Which DB?", at: 0, from: "agent" } };
  const agent = (status) => ({ name: "Claude Code", status, address: "wsl/t4" });
  assert.deepEqual(replyPlan({ ...base, agent: agent("idle") }, " Use Redis.\nIt is shared. "), { ok: true, argv: ["send", "wsl/t4", "Use Redis.\nIt is shared."] });
  assert.equal(replyPlan({ ...base, agent: agent("done") }, "ok").ok, true);
  assert.equal(replyPlan({ ...base, agent: agent("working") }, "ok").ok, false);
  assert.match(replyPlan({ ...base, agent: agent("blocked") }, "ok").why, /dialog/);
  assert.match(replyPlan({ ...base, agent: null }, "ok").why, /No agent/);
  assert.match(replyPlan({ ...base, agent: agent("idle") }, "  ").why, /Write the answer/);
  assert.equal(replyPlan({ ...base, agent: { name: "x", status: "idle", address: null } }, "ok").ok, false);
  const a = answerTask({ ...base, phase: "build", reports: [{ phase: "build", text: "step", at: 1, from: "agent" }] }, "Use Redis.\nIt is shared.", 9);
  assert.equal(a.help, null);
  assert.deepEqual(a.reports.at(-1), { phase: "build", text: "Answered: Use Redis. It is shared.", at: 9, from: "person" });
  assert.equal(a.reports.length, 2);
  // Herdr's own help is not the agent's question: it stays.
  assert.deepEqual(answerTask({ ...base, help: { text: "waiting on a prompt", at: 0, from: "herdr" } }, "ok", 9).help, { text: "waiting on a prompt", at: 0, from: "herdr" });
});
