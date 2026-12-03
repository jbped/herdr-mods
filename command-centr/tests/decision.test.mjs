import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { oneWrite } from "../skill/decision.mjs";
import { localDate } from "../mods/command-centr/actions.js";

const CMD = fileURLToPath(new URL("../skill/decision.mjs", import.meta.url));
const FIXTURE = fileURLToPath(new URL("./fixture/vault", import.meta.url));
const SAMPLE = "sample-repo/51234-sample-duplicate-check/decisions.md";
const today = localDate();

// A temp copy of the fixture vault, removed after the test.
function vault(t) {
  const dir = mkdtempSync(join(tmpdir(), "decision-"));
  cpSync(FIXTURE, dir, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Runs the command as an agent does: -> { code, out, err }. cwd is the temp vault, so no branch names a ticket.
function run(dir, ...args) {
  try {
    const out = execFileSync(process.execPath, [CMD, "--vault", dir, ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { code: 0, out, err: "" };
  } catch (e) {
    return { code: e.status, out: e.stdout, err: e.stderr };
  }
}

// --- Seam 2: the one-write step, over injected read and write. ---

const ROW = (code) => ({ code, status: "open", date: "2026-12-03", text: "Is it so?", evidence: "[[sample-spec#Further Notes]]" });
const BASE = "# 1 decisions\n| Code | Status | Date | Decision and why | Evidence |\n|---|---|---|---|---|\n| Q1 | open | 2026-12-01 | One? | |\n";

// A store with one file, whose read and write a test can intercept.
function store(text) {
  const s = { text, reads: 0, writes: 0 };
  s.read = () => { s.reads++; return s.text; };
  s.write = (_p, t) => { s.writes++; s.text = t; };
  return s;
}

test("one write: reads, changes, checks, writes and reads back the row", async () => {
  const s = store(BASE);
  const r = await oneWrite({ path: "x", read: s.read, write: s.write, change: (t) => ({ text: t + "| Q2 | open | 2026-12-03 | Two? | |\n", code: "Q2" }) });
  assert.equal(r.kind, "written");
  assert.equal(r.row, "| Q2 | open | 2026-12-03 | Two? | |");
  assert.equal(s.text, BASE + "| Q2 | open | 2026-12-03 | Two? | |\n");
  assert.equal(s.writes, 1);
});

test("one write: a second writer between the fresh read and the write starts it over, with the next Code", async () => {
  const s = store(BASE);
  const read = s.read;
  // The second read (step 3 of the first try) finds a row another writer added.
  s.read = () => { const t = read(); if (s.reads === 2) s.text = t + "| Q2 | open | 2026-12-02 | Theirs. | |\n"; return s.text; };
  const { append, parse, nextCode } = await import("../mods/command-centr/register.js");
  const tries = [];
  const r = await oneWrite({
    path: "x", read: s.read, write: s.write,
    change: (t) => { const code = nextCode(parse(t, "").items, "Q"); tries.push(code); return { text: append(t, ROW(code)), code }; },
  });
  assert.equal(r.kind, "written");
  assert.deepEqual(tries, ["Q2", "Q3"]);
  assert.equal(s.writes, 1);
  assert.match(s.text, /\| Q2 \| open \| 2026-12-02 \| Theirs\. \|/);
  assert.match(s.text, /\| Q3 \| open \| 2026-12-03 \| Is it so\? \|/);
});

test("one write: a file that keeps changing gives up after 3 tries and writes nothing", async () => {
  const s = store(BASE);
  let n = 0;
  s.read = () => { s.reads++; return BASE + `<!-- ${n++} -->\n`; };
  const r = await oneWrite({ path: "x", read: s.read, write: s.write, change: (t) => ({ text: t + "| Q2 | open | 2026-12-03 | Two? | |\n", code: "Q2" }) });
  assert.equal(r.kind, "busy");
  assert.equal(s.writes, 0);
});

test("one write: a writer that overwrites our row after the write is caught on read-back", async () => {
  const s = store(BASE);
  s.write = (_p, t) => { s.writes++; s.text = BASE + "| Q2 | open | 2026-12-02 | Theirs. | |\n"; void t; };
  const r = await oneWrite({ path: "x", read: s.read, write: s.write, change: (t) => ({ text: t + "| Q2 | open | 2026-12-03 | Two? | |\n", code: "Q2" }) });
  assert.equal(r.kind, "lost");
  assert.equal(r.row, "| Q2 | open | 2026-12-03 | Two? | |");
});

test("one write: a read-back that lost another line is caught too", async () => {
  const s = store(BASE);
  s.write = (_p, t) => { s.writes++; s.text = t.replace("| Q1 | open | 2026-12-01 | One? | |\n", ""); };
  const r = await oneWrite({ path: "x", read: s.read, write: s.write, change: (t) => ({ text: t + "| Q2 | open | 2026-12-03 | Two? | |\n", code: "Q2" }) });
  assert.equal(r.kind, "lost");
});

test("one write: a missing file reads as null and a create writes it", async () => {
  const s = store(null);
  const r = await oneWrite({ path: "x", read: s.read, write: s.write, change: (t) => ({ text: (t ?? "") + BASE, code: "Q1" }) });
  assert.equal(r.kind, "written");
  assert.equal(s.text, BASE);
});

// --- Seam 1, cases 1 to 3: the command on a copy of the fixture vault. ---

test("case 1: add appends a row with the next Code and leaves every other byte", (t) => {
  const dir = vault(t);
  const path = join(dir, SAMPLE);
  const before = readFileSync(path, "utf8");
  const r = run(dir, "--ticket", "51234", "add", "Q", "Should names fold accents?", "--evidence", "[[sample-spec#Further Notes]]");
  assert.equal(r.code, 0, r.err);
  const row = `| Q5 | open | ${today} | Should names fold accents? | [[sample-spec#Further Notes]] |`;
  assert.equal(readFileSync(path, "utf8"), before + row + "\n");
  assert.match(r.out, new RegExp(row.replace(/[|?[\]]/g, "\\$&")));
  assert.match(r.out, /added Q5/);
});

test("case 1: add takes a status and a date, and a D defaults to settled", (t) => {
  const dir = vault(t);
  const path = join(dir, SAMPLE);
  assert.equal(run(dir, "--ticket", "51234", "add", "D", "Imports keep accents.", "--evidence", "[[sample-spec#Further Notes]]").code, 0);
  assert.equal(run(dir, "--ticket", "51234", "add", "R", "Old rows may clash.", "--evidence", "[[sample-findings#Observations]]", "--status", "settled", "--date", "2026-11-30").code, 0);
  const lines = readFileSync(path, "utf8").trimEnd().split("\n");
  assert.equal(lines.at(-2), `| D11 | settled | ${today} | Imports keep accents. | [[sample-spec#Further Notes]] |`);
  assert.equal(lines.at(-1), "| R2 | settled | 2026-11-30 | Old rows may clash. | [[sample-findings#Observations]] |");
});

test("case 1: add with an alias writes the pipe once, escaped", (t) => {
  const dir = vault(t);
  const r = run(dir, "--ticket", "51234", "add", "F", "Staging has two clashing pairs.", "--evidence", "[[sample-findings#Observations|item 2]]");
  assert.equal(r.code, 0, r.err);
  assert.ok(readFileSync(join(dir, SAMPLE), "utf8").endsWith("| F2 | settled | " + today + " | Staging has two clashing pairs. | [[sample-findings#Observations\\|item 2]] |\n"));
});

test("case 1: add refuses a bad type, status, date, empty sentence or broken Evidence, and writes nothing", (t) => {
  const dir = vault(t);
  const path = join(dir, SAMPLE);
  const before = readFileSync(path, "utf8");
  const ev = ["--evidence", "[[sample-spec#Further Notes]]"];
  for (const args of [
    ["add", "X", "A sentence.", ...ev],
    ["add", "Q", "A sentence.", ...ev, "--status", "pending"],
    ["add", "Q", "A sentence.", ...ev, "--date", "2026-02-30"],
    ["add", "Q", "   ", ...ev],
    ["add", "Q", "A sentence."],
    ["add", "Q", "A sentence.", "--evidence", "[[gone-note#Usage]]"],
    ["add", "Q", "A sentence.", "--evidence", "[[sample-spec#No Such Heading]]"],
  ]) {
    const r = run(dir, "--ticket", "51234", ...args);
    assert.equal(r.code, 1, `${args.join(" ")}: ${r.out}${r.err}`);
  }
  assert.equal(readFileSync(path, "utf8"), before);
});

test("case 1: a web link or a path is taken as Evidence without a check", (t) => {
  const dir = vault(t);
  assert.equal(run(dir, "--ticket", "51234", "add", "F", "The PR is up.", "--evidence", "https://example.com/pr/1").code, 0);
  assert.equal(run(dir, "--ticket", "51234", "add", "F", "The check lives here.", "--evidence", "src/check.js").code, 0);
});

test("case 2: add to a ticket folder with no Register creates it with the exact header", (t) => {
  const dir = vault(t);
  const folder = join(dir, "sample-repo", "51235-sample-no-register");
  mkdirSync(join(folder, "plans"), { recursive: true });
  writeFileSync(join(folder, "plans", "51235 Plan.md"), "# Plan\n\n## Risks\n\n- R1. It may be slow.\n");
  assert.equal(run(dir, "--ticket", "51235", "find").out, `none ${folder}\n`);
  const r = run(dir, "--ticket", "51235", "add", "R", "The scan may be slow on a large vault.", "--evidence", "[[51235 Plan#Risks|R1]]");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /created /);
  const path = join(folder, "decisions.md");
  assert.equal(readFileSync(path, "utf8"), [
    "---", "ticket: 51235", "type: decisions", "---", "# 51235 decisions",
    "| Code | Status | Date | Decision and why | Evidence |", "|---|---|---|---|---|",
    `| R1 | open | ${today} | The scan may be slow on a large vault. | [[51235 Plan#Risks\\|R1]] |`, "",
  ].join("\n"));
  assert.equal(run(dir, "--ticket", "51235", "find").out, `${path}\n`);
});

test("case 3: set changes only that row, to the status and today", (t) => {
  const dir = vault(t);
  const path = join(dir, SAMPLE);
  const before = readFileSync(path, "utf8");
  const r = run(dir, "--ticket", "51234", "set", "q2", "settled");
  assert.equal(r.code, 0, r.err);
  const want = before.replace("| Q2 | open | 2026-11-21 |", `| Q2 | settled | ${today} |`);
  assert.equal(readFileSync(path, "utf8"), want);
  assert.match(r.out, /\| Q2 \| settled \|/);
  assert.equal(run(dir, "--ticket", "51234", "set", "D3", "superseded by D9").code, 0);
  assert.match(readFileSync(path, "utf8"), new RegExp(`\\| D3 \\| superseded by D9 \\| ${today} \\|`));
});

test("case 3: superseded by a missing Code, or a Code with no Item, exits 1 and writes nothing", (t) => {
  const dir = vault(t);
  const path = join(dir, SAMPLE);
  const before = readFileSync(path, "utf8");
  assert.equal(run(dir, "--ticket", "51234", "set", "D3", "superseded by D99").code, 1);
  assert.equal(run(dir, "--ticket", "51234", "set", "D3", "superseded by D3").code, 1);
  assert.equal(run(dir, "--ticket", "51234", "set", "Q9", "settled").code, 1);
  assert.equal(run(dir, "--ticket", "51234", "set", "Q1", "pending").code, 1);
  assert.equal(readFileSync(path, "utf8"), before);
});

// --- find and the ticket rules. ---

test("find prints the Register, and a ticket with no folder or two folders exits 2", (t) => {
  const dir = vault(t);
  assert.equal(run(dir, "--ticket", "51234", "find").out, join(dir, SAMPLE) + "\n");
  assert.equal(run(dir, "--ticket", "99999", "find").code, 2);
  mkdirSync(join(dir, "other-repo", "51234-again"), { recursive: true });
  const r = run(dir, "--ticket", "51234", "find");
  assert.equal(r.code, 2);
  assert.match(r.err, /other-repo/);
  assert.match(r.err, /sample-repo/);
});

test("--json prints one object", (t) => {
  const dir = vault(t);
  const r = run(dir, "--ticket", "51234", "--json", "add", "Q", "Is it so?", "--evidence", "[[sample-spec#Further Notes]]");
  const o = JSON.parse(r.out);
  assert.equal(o.ok, true);
  assert.equal(o.code, "Q5");
  assert.equal(o.path, join(dir, SAMPLE));
  assert.equal(o.created, false);
});

test("no ticket from the branch or folder, and no --ticket, is a usage error", (t) => {
  const dir = vault(t);
  const r = run(dir, "find");
  assert.equal(r.code, 1);
  assert.match(r.err, /--ticket/);
});

test("the ticket comes from a .worktrees/<id>- folder in the working path", (t) => {
  const dir = vault(t);
  const wt = join(dir, "repo", ".worktrees", "51234-dup-check");
  mkdirSync(wt, { recursive: true });
  const out = execFileSync(process.execPath, [CMD, "--vault", dir, "find"], { cwd: wt, encoding: "utf8" });
  assert.equal(out, join(dir, SAMPLE) + "\n");
  assert.equal(existsSync(join(dir, SAMPLE)), true);
});
