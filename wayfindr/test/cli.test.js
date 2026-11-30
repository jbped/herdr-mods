// wayfindr.mjs (#56) run under node with HERDR_APP_HOME at a temp folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), "../mods/wayfindr/wayfindr.mjs");
const home = () => mkdtempSync(join(tmpdir(), "wf-cli-"));
const run = (h, args, cwd = h) => spawnSync(process.execPath, [CLI, ...args], { cwd, env: { ...process.env, HERDR_APP_HOME: h }, encoding: "utf8" });
const inbox = (h) => join(h, "data/wayfindr/tasks/inbox");
const writeTask = (h, task) => {
  mkdirSync(join(h, "data/wayfindr/tasks"), { recursive: true });
  writeFileSync(join(h, "data/wayfindr/tasks", `${task.key}.json`), JSON.stringify({ version: 1, title: "", ticket: null, phase: "build", phases: ["build", "test"], archived: null, reports: [], findings: [], ...task }));
};

test("no arguments prints the usage and exits 1", () => {
  const h = home();
  const r = run(h, []);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /usage:\n  wayfindr\.mjs task new/);
  rmSync(h, { recursive: true });
});

test("usage errors exit 1 with one line on stderr and queue nothing", () => {
  const h = home();
  for (const args of [["phase", "ship", "x"], ["ask"], ["report", "   "], ["nope"], ["show", "--bogus"], ["task", "new"], ["task", "old", "x"], ["phase", "--task"],
    ["finding", "x"], ["finding", "--file", "a.js", "--line", "0", "--severity", "low", "x"], ["finding", "--file", "a.js", "--line", "2", "--severity", "huge", "x"]]) {
    const r = run(h, args);
    assert.equal(r.status, 1, args.join(" "));
    assert.equal(r.stderr.trim().split("\n").length, 1, args.join(" "));
    assert.doesNotMatch(r.stderr, /at .*\.mjs:\d+/);
  }
  assert.throws(() => readdirSync(inbox(h)));
  rmSync(h, { recursive: true });
});

test("phase queues one request with the D2 shape and prints its file with --json", () => {
  const h = home(), cwd = join(h, "work");
  mkdirSync(cwd);
  const r = run(h, ["phase", "build", "started", "--json"], cwd);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.queued, "phase");
  const req = JSON.parse(readFileSync(out.file, "utf8"));
  assert.equal(req.version, 1); assert.equal(req.command, "phase"); assert.equal(req.task, null);
  assert.deepEqual(req.args, { phase: "build", note: "started" });
  assert.equal(typeof req.at, "number");
  assert.equal(resolve(req.cwd), resolve(cwd));
  assert.deepEqual(readdirSync(inbox(h)).filter((n) => n.startsWith(".")), []);
  assert.equal(run(h, ["report", "half done"]).stdout.trim(), "queued report");
  rmSync(h, { recursive: true });
});

test("every write takes --task, task new takes --ticket, finding its flags", () => {
  const h = home();
  const files = () => readdirSync(inbox(h)).sort().map((n) => JSON.parse(readFileSync(join(inbox(h), n), "utf8")));
  assert.equal(run(h, ["task", "new", "Fix retries", "--ticket", "8175", "--task", "wsl_s3"]).status, 0);
  assert.equal(run(h, ["finding", "--file", "a.js", "--line", "4", "--severity", "high", "SQL", "injection"]).status, 0);
  const [a, b] = files();
  assert.equal(a.command, "task new"); assert.equal(a.task, "wsl_s3"); assert.deepEqual(a.args, { title: "Fix retries", ticket: "8175" });
  assert.deepEqual(b.args, { file: "a.js", line: 4, severity: "high", text: "SQL injection" });
  rmSync(h, { recursive: true });
});

test("finding takes --reviewer; without --file or --line it is a usage error", () => {
  const h = home();
  const r = run(h, ["finding", "--reviewer", "security", "--file", "a.js", "--line", "9", "--severity", "medium", "Token", "logged"]);
  assert.equal(r.status, 0);
  const [req] = readdirSync(inbox(h)).map((n) => JSON.parse(readFileSync(join(inbox(h), n), "utf8")));
  assert.equal(req.reviewer, "security"); assert.deepEqual(req.args, { file: "a.js", line: 9, severity: "medium", text: "Token logged" });
  for (const bad of [["finding", "--line", "2", "--severity", "low", "x"], ["finding", "--file", "a.js", "--severity", "low", "x"],
    ["finding", "--reviewer", "two words", "--file", "a.js", "--line", "2", "--severity", "low", "x"], ["report", "--reviewer", "spec", "x"]]) {
    const b = run(h, bad);
    assert.equal(b.status, 1, bad.join(" ")); assert.equal(b.stdout, "");
  }
  rmSync(h, { recursive: true });
});

test("show prints the Task as text, and --json clips findings longer than 200 characters", () => {
  const h = home();
  writeTask(h, { key: "inner", space: "s2", title: "Inner", folders: [join(h, "repo")], reports: [{ phase: "build", text: "started", at: 1, from: "agent" }],
    findings: [{ reviewer: "agent", file: "a", line: 1, severity: "low", text: "x".repeat(500), at: 1 }] });
  mkdirSync(join(h, "repo"));
  const text = run(h, ["show"], join(h, "repo"));
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^Task inner: Inner\nPhase: build/);
  assert.match(text.stdout, /build · agent · .*: started/);
  const byKey = JSON.parse(run(h, ["show", "--task", "inner", "--json"]).stdout);
  assert.equal(byKey.findings[0].text.length, 201);
  rmSync(h, { recursive: true });
});

test("show prints handoff <path> when the Task has a handoff file (#59 D9)", () => {
  const h = home();
  writeTask(h, { key: "k1", space: "s1", title: "T", folders: [], handoff: "C:/h/data/wayfindr/handoffs/8175-x.md" });
  writeTask(h, { key: "k2", space: "s2", title: "U", folders: [] });
  assert.match(run(h, ["show", "--task", "k1"]).stdout, /^Phase: build {2}\(phases: build, test\)\nhandoff C:\/h\/data\/wayfindr\/handoffs\/8175-x\.md$/m);
  assert.doesNotMatch(run(h, ["show", "--task", "k2"]).stdout, /handoff/);
  rmSync(h, { recursive: true });
});

test("show by folder: the longest folder wins, case-insensitively with \\ as /", () => {
  const h = home(), deep = join(h, "repo", "sub");
  mkdirSync(deep, { recursive: true });
  writeTask(h, { key: "outer", space: "s1", folders: [h] });
  writeTask(h, { key: "inner", space: "s2", folders: [join(h, "repo").toUpperCase().replace(/\//g, "\\")] });
  assert.equal(JSON.parse(run(h, ["show", "--json"], deep).stdout).key, "inner");
  assert.equal(JSON.parse(run(h, ["show", "--json"], h).stdout).key, "outer");
  rmSync(h, { recursive: true });
});

test("show with no Task exits 2", () => {
  const h = home();
  const r = run(h, ["show"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /No Task for /);
  assert.equal(run(h, ["show", "--task", "nope"]).status, 2);
  rmSync(h, { recursive: true });
});
