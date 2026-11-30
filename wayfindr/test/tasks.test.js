import { test } from "node:test";
import assert from "node:assert/strict";
import { PHASES, taskKey, taskFile, parseTask, serializeTask, newTask, deriveTasks, prForTask, needsYou, orderForInbox, agentsIn, since, overlayLine } from "../mods/wayfindr/tasks.js";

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
  assert.deepEqual(prForTask(linked, { prs, tickets }), { id: "web#412", number: "412", state: "open", url: "u" });
  const plain = newTask({ space: "s2", title: "y", now: 1 });
  assert.deepEqual(prForTask(plain, { prs, tickets, space: { branch: "feature/x" } }), { id: "web!9", number: "9", state: "draft", url: null });
  assert.equal(prForTask(plain, { prs, tickets, space: { branch: "main" } }), null);
  assert.equal(prForTask(plain, { prs, tickets }), null);
  const r = deriveTasks({ tasks: [linked], spaces: [{ id: "s1", name: "8175 Client retries on 502" }], agents: [], prs, tickets, now: 2 });
  assert.equal(r.shown[0].pr.number, "412");
});

test("needsYou: blocked or done agents, or a Task at a gate", () => {
  const t = (phase, status) => ({ ...newTask({ space: "s", title: "", phase, status, now: 1 }) });
  assert.equal(needsYou(t("build", "blocked")), true);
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
