// Kanban alignment, the PR phase and Done (#58): the pure reads in tasks.js, config's `columns`, and the worktree removal
// script run on real git.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newTask, parseTask, serializeTask, applyRequest, advanceTask, kickbackTask, needsYou, MAPPED_PHASES, columnMapErrors, unknownColumns,
  boardBehind, boardKickback, seeColumn, moveAsk, answerMove, phaseOfColumn, columnForPhase, prSignal, prStep, doneAt, tasksForView, DONE_SHOWN_MS,
  launchWorktrees } from "../mods/wayfindr/tasks.js";
import { parseConfig } from "../mods/wayfindr/config.js";
import { WORKTREES_SH, parseWorktrees } from "../mods/wayfindr/launch.js";

const columns = [{ id: "c1", name: "New" }, { id: "c2", name: "Active" }, { id: "c3", name: "Code Review" }, { id: "c4", name: "Closed" }];
const mapping = { build: "Active", pr: "Code Review", done: "Closed" };
const task = (phase, extra = {}) => ({ ...newTask({ space: "s1", title: "Retries", ticket: { profile: "w", board: "b", id: "8175" }, phase, now: 1 }), ...extra });
const in_ = (columnId) => ({ id: "8175", columnId });

test("columns: config takes phases without New and string names; names are checked against the loaded Board (D1)", () => {
  assert.deepEqual(MAPPED_PHASES, ["plan", "build", "test", "review", "pr", "done"]);
  assert.deepEqual(columnMapErrors(undefined, "x"), []);
  assert.deepEqual(columnMapErrors(mapping, "x"), []);
  assert.equal(columnMapErrors(["Active"], "x").length, 1);
  const errs = columnMapErrors({ new: "New", build: 3, pr: "" }, "x");
  assert.equal(errs.length, 3);
  assert.ok(errs[0].startsWith("x.new: not a phase"));
  const cfg = (columns) => JSON.stringify({ profiles: { w: { accounts: [{ id: "gh", provider: "github", login: "me" }], boards: [{ id: "b", account: "gh", ref: {}, columns }] } } });
  assert.deepEqual(parseConfig(cfg(mapping), "linux").errors, []);
  assert.deepEqual(parseConfig(cfg({ build: "Nowhere" }), "linux").errors, []); // unknown names wait for the Board
  assert.ok(parseConfig(cfg({ shipped: "Closed" }), "linux").errors.some((e) => e.startsWith("profiles.w.boards[0].columns.shipped")));
  assert.deepEqual(unknownColumns(mapping, columns), []);
  assert.deepEqual(unknownColumns({ build: "active", test: "QA" }, columns), ['columns.test: "QA" isn\'t a column on this Board (New, Active, Code Review, Closed)']);
});

test("phaseOfColumn and columnForPhase match names without regard to case", () => {
  assert.equal(phaseOfColumn(mapping, "code review"), "pr");
  assert.equal(phaseOfColumn(mapping, "New"), null);
  assert.deepEqual(columnForPhase(mapping, "done", columns), { id: "c4", name: "Closed" });
  assert.equal(columnForPhase(mapping, "test", columns), null);
  assert.equal(columnForPhase({ test: "QA" }, "test", columns), null);
});

test("boardBehind: the card's column is mapped to an earlier phase than the column the Task belongs in (D2)", () => {
  assert.deepEqual(boardBehind(task("pr"), in_("c2"), mapping, columns), { id: "c3", name: "Code Review" });
  assert.equal(boardBehind(task("pr"), in_("c3"), mapping, columns), null);
  assert.equal(boardBehind(task("build"), in_("c3"), mapping, columns), null); // ahead is not behind
  // Test has no column: a Test Task belongs in Build's, where the card is.
  assert.equal(boardBehind(task("test"), in_("c2"), mapping, columns), null);
  assert.equal(boardBehind(task("pr"), in_("c1"), mapping, columns), null); // an unmapped column says nothing
  assert.deepEqual(boardBehind(task("done"), in_("c3"), mapping, columns), { id: "c4", name: "Closed" });
  assert.equal(boardBehind(task("new"), in_("c1"), { plan: "New", build: "Active" }, columns), null);
});

test("boardKickback: the card moved back since last seen sends the Task to Build, once, never New or Done (D2)", () => {
  const t = task("pr", { seenColumn: "Code Review" });
  const k = boardKickback(t, in_("c2"), mapping, columns, t.seenColumn, { now: 50, comment: "Needs the retry count\nin the config. ".repeat(20) });
  assert.equal(k.phase, "build");
  assert.equal(k.seenColumn, "Active");
  assert.equal(k.kickback.from, "board");
  assert.ok(k.kickback.text.startsWith("Code Review → Active: Needs the retry count in the config."));
  assert.equal(k.kickback.text.length, "Code Review → Active: ".length + 200);
  assert.deepEqual(k.reports.at(-1), { phase: "build", text: k.kickback.text, at: 50, from: "board" });
  assert.equal(boardKickback(t, in_("c2"), mapping, columns, t.seenColumn, { now: 50 }).kickback.text, "Code Review → Active");
  assert.equal(boardKickback(k, in_("c2"), mapping, columns, k.seenColumn, { now: 60 }), null); // seen now
  assert.equal(boardKickback(t, in_("c2"), mapping, columns, null, { now: 50 }), null); // never seen: nothing to compare
  assert.equal(boardKickback(t, in_("c4"), mapping, columns, t.seenColumn, { now: 50 }), null); // forward
  assert.equal(boardKickback(t, in_("c1"), mapping, columns, t.seenColumn, { now: 50 }), null); // unmapped
  assert.equal(boardKickback(task("done", { seenColumn: "Closed" }), in_("c2"), mapping, columns, "Closed", { now: 50 }), null);
  assert.equal(boardKickback(task("new", { seenColumn: "Closed" }), in_("c2"), mapping, columns, "Closed", { now: 50 }), null);
  // A Test Task (no column, belongs in Active) whose card goes from Code Review to Active is where it belongs.
  assert.equal(boardKickback(task("test"), in_("c2"), mapping, columns, "Code Review", { now: 50 }), null);
  assert.equal(seeColumn(t, in_("c3"), columns), t);
  assert.equal(seeColumn(t, in_("c2"), columns).seenColumn, "Active");
  assert.equal(seeColumn(t, in_("zz"), columns), t);
});

test("moveAsk: a mapped phase whose column the card isn't in, until answered for that phase (D3)", () => {
  assert.deepEqual(moveAsk(task("pr"), in_("c2"), mapping, columns), { id: "c3", name: "Code Review" });
  assert.equal(moveAsk(task("pr"), in_("c3"), mapping, columns), null);
  assert.equal(moveAsk(task("test"), in_("c2"), mapping, columns), null); // Test isn't mapped
  const no = answerMove({ ...task("pr"), pendingMove: { phase: "pr", at: 1 } }, 9);
  assert.deepEqual(no.askedMove, { phase: "pr", at: 9 });
  assert.equal(no.pendingMove, null);
  assert.equal(moveAsk(no, in_("c2"), mapping, columns), null);
  // A phase change forgets the answer: the agent's phase request queues the ask, `a` and kickbacks clear it.
  const back = applyRequest(no, { version: 1, command: "phase", args: { phase: "build", note: "" }, at: 20 }, 20);
  assert.equal(back.askedMove, null);
  assert.deepEqual(back.pendingMove, { phase: "build", at: 20 });
  const fwd = advanceTask({ ...task("review"), askedMove: { phase: "review", at: 1 }, pendingMove: { phase: "review", at: 1 } }, 30);
  assert.equal(fwd.phase, "pr");
  assert.equal(fwd.askedMove, null);
  assert.equal(fwd.pendingMove, null);
  assert.equal(kickbackTask({ ...no }, "redo", 40).askedMove, null);
  // Needs you counts a pending ask (the view sets moveAsk on a shown Task).
  assert.equal(needsYou({ ...task("build"), moveAsk: { id: "c2", name: "Active" } }), true);
  assert.equal(needsYou(task("build")), false);
});

test("the new fields round-trip through the Task file", () => {
  const t = { ...task("pr"), seenColumn: "Active", askedMove: { phase: "pr", at: 2 }, pendingMove: { phase: "pr", at: 3 }, seenPr: { id: "web#4", updatedAt: "2026-11-30T00:00:00Z" } };
  assert.deepEqual(parseTask(serializeTask(t)), t);
  const old = JSON.parse(serializeTask(task("pr")));
  for (const k of ["seenColumn", "askedMove", "pendingMove", "seenPr"]) delete old[k];
  const back = parseTask(JSON.stringify(old));
  assert.equal(back.seenColumn, null);
  assert.equal(back.seenPr, null);
  assert.equal(parseTask(JSON.stringify({ ...old, askedMove: { phase: "nope", at: 1 } })).askedMove, null);
});

test("prSignal: the open list, the cached detail and the Ticket's PRs, by the Task's PR id (D4)", () => {
  const pr = { id: "web#4", number: "4", state: "open", updatedAt: "u1" };
  assert.deepEqual(prSignal(task("pr"), pr, null, null), { id: "web#4", number: "4", state: "open", updatedAt: "u1", changes: null });
  const detail = { id: "web#4", state: "open", updatedAt: "u2", reviewers: [{ name: "ana", state: "approved" }, { name: "bo", state: "changes" }] };
  assert.equal(prSignal(task("pr"), pr, detail, null).changes, "bo");
  assert.equal(prSignal(task("pr"), pr, detail, null).updatedAt, "u2");
  assert.equal(prSignal(task("pr"), pr, { ...detail, id: "web#5" }, null).changes, null); // another PR's detail
  // Gone from the open list: known by seenPr, merged from the detail or the Ticket's PR list.
  const gone = task("pr", { seenPr: { id: "web#4", updatedAt: "u1" } });
  assert.equal(prSignal(gone, null, { ...detail, state: "merged" }, null).state, "merged");
  assert.equal(prSignal(gone, null, null, [{ id: "web#4", state: "closed" }]).state, "closed");
  assert.equal(prSignal(gone, null, null, null), null);
  assert.equal(prSignal(task("pr"), null, null, null), null);
  assert.equal(prSignal(gone, null, { ...detail, reviewers: [{ name: "az", state: "rejected" }] }, null).changes, "az");
});

test("prStep: review to PR when the PR appears; changes or closed kick back once per update; merged waits for a (D4)", () => {
  const open = { id: "web#4", number: "4", state: "open", updatedAt: "u1", changes: null };
  const up = prStep(task("review"), open, 10);
  assert.equal(up.phase, "pr");
  assert.deepEqual(up.seenPr, { id: "web#4", updatedAt: "u1" });
  assert.deepEqual(up.reports.at(-1), { phase: "pr", text: "PR #4 opened", at: 10, from: "pr" });
  assert.equal(prStep(task("review", { phases: ["build", "test", "review"] }), open, 10), null); // no PR phase
  assert.equal(prStep(task("build"), open, 10), null);
  assert.equal(prStep(up, open, 11), null); // seen
  const asked = prStep(up, { ...open, updatedAt: "u2", changes: "bo" }, 12);
  assert.equal(asked.phase, "build");
  assert.deepEqual(asked.kickback, { from: "pr", text: "bo requested changes", at: 12 });
  assert.equal(asked.reports.at(-1).from, "pr");
  assert.equal(prStep({ ...asked, phase: "pr" }, { ...open, updatedAt: "u2", changes: "bo" }, 13), null); // once per updatedAt
  assert.equal(prStep(up, { ...open, updatedAt: "u3", state: "closed" }, 14).kickback.text, "PR closed");
  const merged = prStep(up, { ...open, updatedAt: "u4", state: "merged", changes: "bo" }, 15);
  assert.equal(merged.phase, "pr");
  assert.deepEqual(merged.seenPr, { id: "web#4", updatedAt: "u4" });
  assert.equal(prStep(task("done"), { ...open, changes: "bo" }, 16), null); // Done isn't watched (D6)
});

test("Done Tasks stay in the Tasks view 24 h, archived or not (D5)", () => {
  const done = advanceTask(task("pr"), 1000);
  assert.equal(done.phase, "done");
  assert.equal(doneAt(done), 1000);
  const archived = { ...done, key: "k2", archived: "2026-11-30T00:00:00Z" };
  const live = task("build", { key: "k3" }), oldArchived = { ...task("build", { key: "k4" }), archived: "x" };
  const shown = [{ ...done, agent: { name: "a" }, pr: null }, { ...live, agent: null, pr: null }];
  const now = 1000 + DONE_SHOWN_MS - 1;
  assert.deepEqual(tasksForView([done, archived, live, oldArchived], shown, now).map((t) => t.key), [done.key, "k2", "k3"]);
  assert.equal(tasksForView([archived], [], now)[0].agent, null);
  assert.deepEqual(tasksForView([done, archived, live], shown, 1000 + DONE_SHOWN_MS).map((t) => t.key), ["k3"]);
});

test("launchWorktrees: the Task's folders named as Launch names them, and the folder below (D5)", () => {
  const t = task("done", { folders: [
    "/home/u/.herdr/worktrees/8175-client-retries-on-502/api",
    "/home/u/.herdr/worktrees/8175-client-retries-on-502/api/src",
    "/home/u/.herdr/worktrees/8175-client-retries-on-502",
    "/home/u/code/web-8175-client-retries-on-502",
    "\\\\wsl.localhost\\Ubuntu\\home\\u\\wt\\8175-x\\web",
    "/home/u/code/api",
    "/home/u/.herdr/worktrees/81750-other/api",
  ] });
  assert.deepEqual(launchWorktrees(t), [
    "/home/u/.herdr/worktrees/8175-client-retries-on-502",
    "/home/u/.herdr/worktrees/8175-client-retries-on-502/api",
    "/home/u/code/web-8175-client-retries-on-502",
    "\\\\wsl.localhost\\Ubuntu\\home\\u\\wt\\8175-x",
    "\\\\wsl.localhost\\Ubuntu\\home\\u\\wt\\8175-x\\web",
  ]);
  assert.deepEqual(launchWorktrees({ ...t, ticket: null }), []);
});

const git = (args, cwd) => spawnSync("git", args, { cwd, encoding: "utf8" });
test("WORKTREES_SH lists and removes only linked worktrees' top folders, leaving branches and clones (D5)", { skip: git(["--version"]).status !== 0 }, () => {
  const root = mkdtempSync(join(tmpdir(), "wf-wt-"));
  const repo = join(root, "api"), wt = join(root, "wt", "8175-retries", "api"), other = join(root, "plain");
  mkdirSync(repo); mkdirSync(other);
  git(["init", "-q", "-b", "main"], repo);
  git(["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init"], repo);
  assert.equal(git(["worktree", "add", "-q", "-b", "8175-retries", wt], repo).status, 0);
  writeFileSync(join(wt, "dirty.txt"), "uncommitted\n"); // --force removes it anyway
  const run = (mode, ...paths) => spawnSync("sh", ["-c", WORKTREES_SH, "wayfindr-worktrees", mode, ...paths], { encoding: "utf8" });
  // The values are argv entries: a path with quotes, $ and spaces is data, never shell text.
  const odd = join(root, "x'$(touch pwned) y");
  const listed = run("list", repo, join(root, "wt", "8175-retries"), wt, join(wt, "src"), other, odd);
  assert.equal(listed.status, 0);
  assert.deepEqual(parseWorktrees(listed.stdout), { worktrees: [wt], removed: [], failed: [] });
  const gone = run("remove", repo, wt, odd);
  assert.deepEqual(parseWorktrees(gone.stdout).removed, [wt]);
  assert.equal(existsSync(wt), false);
  assert.equal(existsSync(join(repo, ".git")), true);
  assert.equal(git(["show-ref", "--verify", "--quiet", "refs/heads/8175-retries"], repo).status, 0); // the branch stays
  assert.equal(existsSync(join(process.cwd(), "pwned")), false);
  assert.deepEqual(parseWorktrees(run("list", wt).stdout).worktrees, []);
  assert.deepEqual(parseWorktrees("worktree /a\nworktree /a\nremoved /b\n"), { worktrees: ["/a"], removed: ["/b"], failed: [] }); // two spellings, one folder
});

test("WORKTREES_SH is fixed text: no value is interpolated into it (ADR 0002)", () => {
  assert.match(WORKTREES_SH, /git --git-dir="\$common" worktree remove --force "\$p"/);
  assert.equal(WORKTREES_SH.includes("${"), false); // only shell parameters, all quoted
});
