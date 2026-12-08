import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { realpathSync, cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, existsSync, symlinkSync, renameSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { oneWrite, main } from "../skill/decision.mjs";
import { parse } from "../mods/command-centr/register.js";
import { localDate } from "../mods/command-centr/actions.js";

const CMD = fileURLToPath(new URL("../skill/decision.mjs", import.meta.url));
const FIXTURE = fileURLToPath(new URL("./fixture/vault", import.meta.url));
const SAMPLE = "sample-repo/51234-sample-duplicate-check/decisions.md";
const ITEMS = fileURLToPath(new URL("./fixture/51235-items.json", import.meta.url));
const NO_REGISTER = "sample-repo/51235-sample-no-register";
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

test("case 1: a web link, a Markdown link or a path is taken as Evidence without a check", (t) => {
  const dir = vault(t);
  assert.equal(run(dir, "--ticket", "51234", "add", "F", "The PR is up.", "--evidence", "https://example.com/pr/1").code, 0);
  assert.equal(run(dir, "--ticket", "51234", "add", "F", "The check lives here.", "--evidence", "src/check.js").code, 0);
  assert.equal(run(dir, "--ticket", "51234", "add", "F", "The notes say so.", "--evidence", "notes.md").code, 0);
  assert.equal(run(dir, "--ticket", "51234", "add", "F", "The PR says so.", "--evidence", "[the PR](https://example.com/pr/2)").code, 0);
});

test("RF4: Evidence that is not a link exits 1 and writes nothing", (t) => {
  const dir = vault(t);
  const path = join(dir, SAMPLE);
  const before = readFileSync(path, "utf8");
  for (const ev of ["see notes", "the spec", "[[sample-spec#Further Notes]] and the plan", "PR 12"]) {
    const r = run(dir, "--ticket", "51234", "add", "F", "A fact.", "--evidence", ev);
    assert.equal(r.code, 1, ev);
    assert.match(r.err, /is not a link/, ev);
  }
  assert.equal(readFileSync(path, "utf8"), before);
});

test("case 2: add to a ticket folder with no Register creates it with the exact header", (t) => {
  const dir = vault(t);
  const folder = join(dir, "sample-repo", "51235-sample-no-register");
  assert.equal(run(dir, "--ticket", "51235", "find").out, `none ${folder}\n`);
  const r = run(dir, "--ticket", "51235", "add", "R", "The scan may be slow on a large vault.", "--evidence", "[[51235 Plan#Risks found (R)|R1]]");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /created /);
  const path = join(folder, "decisions.md");
  assert.equal(readFileSync(path, "utf8"), [
    "---", "ticket: 51235", "type: decisions", "---", "# 51235 decisions",
    "| Code | Status | Date | Decision and why | Evidence |", "|---|---|---|---|---|",
    `| R1 | open | ${today} | The scan may be slow on a large vault. | [[51235 Plan#Risks found (R)\\|R1]] |`, "",
  ].join("\n"));
  assert.equal(run(dir, "--ticket", "51235", "find").out, `${path}\n`);
});

test("Q44: --ticket 73 adds to a <repo>/73-<slug> folder; 0, 073 and 7 digits are refused", (t) => {
  const dir = vault(t);
  const folder = join(dir, "sample-repo", "73-sample-short");
  mkdirSync(folder);
  const r = run(dir, "--ticket", "73", "--repo", "sample-repo", "add", "Q", "Does a short id work?", "--evidence", "[[sample-spec#Further Notes]]");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /created /);
  const reg = parse(readFileSync(join(folder, "decisions.md"), "utf8"), join(folder, "decisions.md"));
  assert.equal(reg.ticket, "73");
  assert.deepEqual(reg.items.map((i) => i.code), ["Q1"]);
  for (const bad of ["0", "073", "1234567", "7a"]) {
    const b = run(dir, "--ticket", bad, "find");
    assert.equal(b.code, 1, bad);
    assert.match(b.err, /is not 1 to 6 digits/, bad);
  }
});

test("Q44: a date folder is not a ticket folder, for --ticket and for scan", (t) => {
  const dir = vault(t);
  mkdirSync(join(dir, "sample-repo", "2026-11-16-dockr-plan"));
  mkdirSync(join(dir, "sample-repo", "2026-11"));
  mkdirSync(join(dir, "sample-repo", "73-sample-short"));
  assert.equal(run(dir, "--ticket", "2026", "find").code, 2);
  const out = run(dir, "scan").out;
  assert.match(out, /^sample-repo\/73-sample-short /m);
  assert.ok(!out.includes("2026-11"), out);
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

test("RF1: a ticket in two repo folders is narrowed with --repo", (t) => {
  const dir = vault(t);
  mkdirSync(join(dir, "other-repo", "51234-same-id"), { recursive: true });
  const r = run(dir, "--ticket", "51234", "find");
  assert.equal(r.code, 2);
  assert.match(r.err, /ask the person which, then pass --repo <name> \(other-repo, sample-repo\)/i);
  assert.equal(run(dir, "--ticket", "51234", "--repo", "sample-repo", "find").out, join(dir, SAMPLE) + "\n");
  assert.equal(run(dir, "--ticket", "51234", "--repo", "other-repo", "find").out, `none ${join(dir, "other-repo", "51234-same-id")}\n`);
  const add = run(dir, "--ticket", "51234", "--repo", "sample-repo", "add", "Q", "Which repo owns it?", "--evidence", "[[sample-spec#Further Notes]]");
  assert.equal(add.code, 0, add.err);
  assert.match(readFileSync(join(dir, SAMPLE), "utf8"), /\| Q5 \| open \| .* \| Which repo owns it\? \|/);
  assert.equal(run(dir, "--ticket", "51234", "--repo", "sample-repo", "set", "Q5", "settled").code, 0);
  assert.equal(run(dir, "--ticket", "51234", "--repo", "sample-repo", "backfill", ITEMS).code, 1);
  assert.equal(run(dir, "--ticket", "51234", "--repo", "no-repo", "find").code, 2);
  assert.equal(run(dir, "--ticket", "51234", "--repo", "../x", "find").code, 1);
  const j = JSON.parse(run(dir, "--ticket", "51234", "--json", "find").out);
  assert.deepEqual(j.repos, ["other-repo", "sample-repo"]);
  assert.equal(run(dir, "--repo", "other-repo", "scan").out, "other-repo/51234-same-id  0 docs  -\n");
  assert.ok(!run(dir, "--repo", "sample-repo", "scan").out.includes("other-repo"));
});

test("RF2: a decisions.md that is a link is never written, and a linked ticket folder is not followed", (t) => {
  const dir = vault(t);
  const outside = mkdtempSync(join(tmpdir(), "decision-outside-"));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const target = join(outside, "decisions.md");
  const path = join(dir, SAMPLE);
  renameSync(path, target);
  symlinkSync(target, path);
  const before = readFileSync(target, "utf8");
  const ev = ["--evidence", "[[sample-spec#Further Notes]]"];
  for (const args of [["add", "Q", "Linked?", ...ev], ["set", "Q2", "settled"]]) {
    const r = run(dir, "--ticket", "51234", ...args);
    assert.equal(r.code, 1, args.join(" "));
    assert.match(r.err, /is a link \(symlink\)\. Nothing was written/);
  }
  const items = itemsFile(t, { items: [{ type: "Q", text: "Linked?", evidence: "[[sample-spec#Further Notes|para 9]]", date: "2026-11-24" }] });
  assert.equal(run(dir, "--ticket", "51234", "backfill", items, "--write").code, 1);
  assert.equal(readFileSync(target, "utf8"), before);
  // A linked ticket folder is not followed.
  const real = join(outside, "51299-linked");
  mkdirSync(real);
  symlinkSync(real, join(dir, "sample-repo", "51299-linked"));
  assert.equal(run(dir, "--ticket", "51299", "find").code, 2);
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

test("Q44: a .worktrees/<id>- folder of 1 to 6 digits names the ticket, a date folder does not", (t) => {
  const dir = vault(t);
  mkdirSync(join(dir, "sample-repo", "73-sample-short"));
  const wt = join(dir, "repo", ".worktrees", "73-short");
  mkdirSync(wt, { recursive: true });
  const out = execFileSync(process.execPath, [CMD, "--vault", dir, "--repo", "sample-repo", "find"], { cwd: wt, encoding: "utf8" });
  assert.equal(out, `none ${join(dir, "sample-repo", "73-sample-short")}\n`);
  const date = join(dir, "repo", ".worktrees", "2026-11-16-plan");
  mkdirSync(date, { recursive: true });
  try {
    execFileSync(process.execPath, [CMD, "--vault", dir, "find"], { cwd: date, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    assert.fail("a date folder named a ticket");
  } catch (e) {
    assert.equal(e.status, 1);
    assert.match(e.stderr, /no ticket in the branch/);
  }
});

// A git repo named name, outside the vault, on branch, as the working folder.
function repoOn(t, branch, name = "sample-repo") {
  const parent = mkdtempSync(join(tmpdir(), "decision-repo-"));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const dir = join(parent, name);
  execFileSync("git", ["init", "-q", "-b", branch, dir]);
  execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"]);
  return dir;
}

test("RF3, RF5: the branch names the ticket in its first ticket / segment, with any case after the hyphen", (t) => {
  const dir = vault(t);
  mkdirSync(join(dir, "sample-repo", "73-sample-short"));
  mkdirSync(join(dir, "sample-repo", "40999-update"));
  const find = (branch) => execFileSync(process.execPath, [CMD, "--vault", dir, "find"], { cwd: repoOn(t, branch), encoding: "utf8" });
  assert.equal(find("feature/73-x"), `none ${join(dir, "sample-repo", "73-sample-short")}\n`);
  assert.equal(find("40999-Update-2"), `none ${join(dir, "sample-repo", "40999-update")}\n`);
  // A date segment is skipped, so the next segment names the ticket.
  assert.equal(find("2026-11-16-Plan/73-y"), `none ${join(dir, "sample-repo", "73-sample-short")}\n`);
});

test("D6: an id of 1 to 3 digits finds its folder only in the git repo's repo folder or the one --repo names", (t) => {
  const dir = vault(t);
  const folder = join(dir, "sample-repo", "14-x");
  mkdirSync(folder);
  mkdirSync(join(dir, "sample-repo", "40123-y"));
  const go = (cwd, ...args) => {
    try {
      return { code: 0, out: execFileSync(process.execPath, [CMD, "--vault", dir, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) };
    } catch (e) {
      return { code: e.status, out: e.stdout, err: e.stderr };
    }
  };
  const before = snapshot(dir);
  // Another repo's branch names 14: the folder is in sample-repo, so nothing is picked or written.
  // An inferred id with no folder here is no ticket (RF6): pass --ticket.
  const other = repoOn(t, "40123/14-sample-spike", "other-app");
  for (const args of [["find"], ["add", "Q", "Which 14?", "--evidence", "[[sample-spec#Further Notes]]"]]) {
    const r = go(other, ...args);
    assert.equal(r.code, 1, args[0]);
    assert.match(r.err, /no ticket folder for 14 .*pass --ticket <id>/, args[0]);
  }
  // --ticket 14 there lists the candidates.
  const r = go(other, "--ticket", "14", "find");
  assert.equal(r.code, 2);
  assert.match(r.err, /1 to 3 digits.*\(other-app\)\. Ask the person which repo, then pass --repo <name> \(sample-repo\)/);
  assert.match(r.err, new RegExp(`\n${folder.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}\n$`));
  assert.deepEqual(snapshot(dir), before);
  // The same branch in a repo named sample-repo, and in a worktree of it, finds 14-x.
  const own = repoOn(t, "40123/14-sample-spike");
  assert.equal(go(own, "find").out, `none ${folder}\n`);
  const wt = join(own, ".worktrees", "14-w");
  execFileSync("git", ["-C", own, "worktree", "add", "-q", "-b", "14-w", wt]);
  assert.equal(go(wt, "find").out, `none ${folder}\n`);
  // --repo picks it from anywhere: another repo, or no repo at all.
  assert.equal(go(other, "--repo", "sample-repo", "find").out, `none ${folder}\n`);
  assert.equal(go(dir, "--ticket", "14", "--repo", "sample-repo", "find").out, `none ${folder}\n`);
  assert.equal(go(dir, "--ticket", "14", "find").code, 2);
  // 4 to 6 digits: any repo folder, as before.
  assert.equal(go(repoOn(t, "40123-y", "other-app"), "find").out, `none ${join(dir, "sample-repo", "40123-y")}\n`);
});

test("RF6: the skill takes the first branch or worktree id with a folder, else exit 1 asks for --ticket", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "decision-rf6-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "other-app", "40123-y"), { recursive: true });
  const go = (cwd, ...args) => {
    try {
      return { code: 0, out: execFileSync(process.execPath, [CMD, "--vault", dir, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), err: "" };
    } catch (e) {
      return { code: e.status, out: e.stdout, err: e.stderr };
    }
  };
  // A bare 40123 segment names no ticket, and 14 has no folder: exit 1, nothing written.
  const before = snapshot(dir);
  const spike = go(repoOn(t, "40123/14-x", "other-app"), "find");
  assert.equal(spike.code, 1);
  assert.match(spike.err, /no ticket folder for 14 .*pass --ticket <id>/);
  assert.deepEqual(snapshot(dir), before);
  // The second candidate has a folder: it is the ticket.
  assert.equal(go(repoOn(t, "40123-y/14-x", "other-app"), "find").out, `none ${join(dir, "other-app", "40123-y")}\n`);
  // The worktree folder comes after the branch.
  const own = repoOn(t, "14-x", "other-app");
  const wt = join(own, ".worktrees", "40123-w");
  execFileSync("git", ["-C", own, "worktree", "add", "-q", "-b", "15-w", wt]);
  assert.equal(go(wt, "find").out, `none ${join(dir, "other-app", "40123-y")}\n`);
  // The first id with a folder wins over a later one.
  mkdirSync(join(dir, "other-app", "14-z"));
  assert.equal(go(repoOn(t, "14-x/40123-y", "other-app"), "find").out, `none ${join(dir, "other-app", "14-z")}\n`);
  // No id has a folder, but one has 4 to 6 digits: exit 2 for it, as on main.
  const none = go(repoOn(t, "51299-new", "other-app"), "find");
  assert.equal(none.code, 2);
  assert.match(none.err, /no ticket folder for 51299/);
});

// --- Seam 1, cases 4 to 8: scan and backfill. ---

// Every file below dir -> its text, to show a dry run wrote nothing.
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p); else out[p] = readFileSync(p, "utf8");
    }
  };
  walk(dir);
  return out;
}

// An items file in the temp vault's parent folder, never in the vault.
function itemsFile(t, data) {
  const dir = mkdtempSync(join(tmpdir(), "decision-items-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "items.json");
  writeFileSync(path, JSON.stringify(data));
  return path;
}

// The Results note has no date, so it is dated by its modified date in the temp copy.
const modified = (dir) => localDate(statSync(join(dir, NO_REGISTER, "findings", "export-notes.md")).mtime);

test("case 4: backfill without --write prints the dry run and changes no byte in the vault", (t) => {
  const dir = vault(t);
  const before = snapshot(dir);
  const r = run(dir, "--ticket", "51235", "backfill", ITEMS);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(snapshot(dir), before);
  const m = modified(dir);
  assert.equal(r.out, [
    "backfill 51235 in sample-repo/51235-sample-no-register: dry run, nothing written",
    "new      D1   settled   2026-11-25  Exports run nightly so the database is quiet while they run.                [[51235 Plan#Decisions taken as defaults (D)\\|D1]]",
    "new      D2   settled   2026-11-25  An export writes one CSV per table.                                         [[51235 Plan#Decisions taken as defaults (D)\\|D2]]",
    "new      R1   open      2026-11-25  A nightly export may overlap the backup window.                             [[51235 Plan#Risks found (R)\\|R1]]",
    "new      R2   open      2026-11-25  Large tables may not fit in one file.                                       [[51235 Plan#Risks found (R)\\|R2]]",
    "new      D3   settled   2026-11-26  Export files are named by table and date.                                   [[51235 Spec#Implementation Decisions\\|item 1]]",
    "new      D4   settled   2026-11-26  Exports skip archived rows.                                                 [[51235 Spec#Implementation Decisions\\|item 2]]",
    "new      Q1   open      2026-11-26  Should an export include deleted rows?                                      [[51235 Spec#Open questions\\|item 1]]",
    "new      Q2   open      2026-11-26  Who can download an export?                                                 [[51235 Spec#Open questions\\|Q3]]",
    "new    ~ D5   settled   2026-11-28  Rows are streamed, not loaded whole, because the largest table is 4 GB.     [[export-notes#2026-11-28 Approach\\|para 1]]",
    `new      F1   settled   ${m}* Staging exported in 12 minutes.                                             [[export-notes#Results\\|item 1]]`,
    `new      F2   settled   ${m}* The backup window starts at 02:00.                                          [[export-notes#Results\\|item 2]]`,
    `new    ~ F3   settled   ${m}* The first staging run was slow because the writer flushed after every row.  [[export-notes#Further Notes\\|para 2]]`,
    `new    ~ R3   open      ${m}* The writer holds a table lock while it runs.                                [[export-notes#Further Notes\\|para 3]]`,
    "skipped  plans/51235 Plan.md#Steps               4 items  steps",
    "skipped  specs/51235 Spec.md#Background                   background",
    "skipped  specs/51235 Spec.md#Out of scope                 out of scope",
    "skipped  findings/export-notes.md#Further Notes           prose, nothing to log",
    "~ judged from prose: check these first. * dated by the note's modified date.",
    "13 new (2 Q, 3 R, 5 D, 3 F), 0 already in the Register, 4 skipped. Add --write to write them.",
    "",
  ].join("\n"));
});

test("case 5: backfill --write creates the Register and adds every new row, and each reads back", (t) => {
  const dir = vault(t);
  const r = run(dir, "--ticket", "51235", "backfill", ITEMS, "--write");
  assert.equal(r.code, 0, r.err);
  const text = readFileSync(join(dir, NO_REGISTER, "decisions.md"), "utf8");
  assert.ok(text.startsWith("---\nticket: 51235\ntype: decisions\n---\n# 51235 decisions\n| Code | Status | Date | Decision and why | Evidence |\n|---|---|---|---|---|\n"));
  const items = parse(text, "").items;
  assert.equal(items.length, 13);
  assert.ok(items.every((i) => i.ok));
  assert.deepEqual(items.map((i) => i.code), ["D1", "D2", "R1", "R2", "D3", "D4", "Q1", "Q2", "D5", "F1", "F2", "F3", "R3"]);
  assert.equal(items[0].evidence, "[[51235 Plan#Decisions taken as defaults (D)|D1]]");
  assert.equal(items[8].date, "2026-11-28");
  assert.match(r.out, /^wrote    D1   settled   2026-11-25 /m);
  assert.match(r.out, /^13 written \(2 Q, 3 R, 5 D, 3 F\), 0 already in the Register, 4 skipped\.$/m);
});

test("case 5: backfill --write continues each letter's Codes from the highest in the Register", (t) => {
  const dir = vault(t);
  const path = join(dir, SAMPLE);
  const before = readFileSync(path, "utf8");
  const items = itemsFile(t, { items: [
    { type: "Q", text: "Do imports fold accents?", evidence: "[[sample-spec#Further Notes|para 1]]", date: "2026-11-24" },
    { type: "D", text: "The server owns the check.", evidence: "[[sample-spec#Implementation Decisions|item 1]]" },
    { type: "O", text: "Fold accents with a second index.", evidence: "[[sample-spec#Index]]", date: "2026-11-24", status: "open" },
    { type: "R", text: "Staging pairs may block the index.", evidence: "[[sample-findings#Observations|para 1]]", date: "2026-11-24" },
  ] });
  const r = run(dir, "--ticket", "51234", "backfill", items, "--write");
  assert.equal(r.code, 0, r.err);
  const added = readFileSync(path, "utf8").slice(before.length).split("\n");
  // The sample notes carry no date: the row's own date is used when given, else the note's modified date.
  const m = localDate(statSync(join(dir, "sample-repo/51234-sample-duplicate-check/specs/sample-spec.md")).mtime);
  assert.deepEqual(added, [
    "| Q5 | open | 2026-11-24 | Do imports fold accents? | [[sample-spec#Further Notes\\|para 1]] |",
    `| D11 | settled | ${m} | The server owns the check. | [[sample-spec#Implementation Decisions\\|item 1]] |`,
    "| O1 | open | 2026-11-24 | Fold accents with a second index. | [[sample-spec#Index]] |",
    "| R2 | open | 2026-11-24 | Staging pairs may block the index. | [[sample-findings#Observations\\|para 1]] |",
    "",
  ]);
});

test("case 6: rerunning the same backfill --write adds nothing and reports every row as have", (t) => {
  const dir = vault(t);
  assert.equal(run(dir, "--ticket", "51235", "backfill", ITEMS, "--write").code, 0);
  const path = join(dir, NO_REGISTER, "decisions.md");
  const once = readFileSync(path, "utf8");
  const r = run(dir, "--ticket", "51235", "backfill", ITEMS, "--write");
  assert.equal(r.code, 0, r.err);
  assert.equal(readFileSync(path, "utf8"), once);
  const lines = r.out.trimEnd().split("\n");
  assert.equal(lines.filter((l) => l.startsWith("have ")).length, 13);
  assert.ok(!lines.some((l) => l.startsWith("new ") || l.startsWith("wrote ")));
  assert.equal(lines.at(-1), "nothing new: 13 already in the Register, 4 skipped.");
  assert.match(r.out, /^have     D1   \[\[51235 Plan#Decisions taken as defaults \(D\)\\\|D1\]\]$/m);
});

test("case 6: a row is have when an Item's Evidence opens the same note, heading and alias, however written", (t) => {
  const dir = vault(t);
  const items = itemsFile(t, { items: [
    { type: "Q", text: "Is a pipe allowed in names?", evidence: "[[Sample-Findings#messages\\| Messages ]]", date: "2026-11-23" },
    { type: "D", text: "The server owns the check.", evidence: "[[specs/sample-spec#Implementation  Decisions]]", date: "2026-11-23" },
  ] });
  const r = run(dir, "--ticket", "51234", "backfill", items);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^have     Q4   /m);
  assert.match(r.out, /^have     D1   /m);
  assert.match(r.out, /^nothing new: 2 already in the Register, 0 skipped\.$/m);
});

test("case 7: two items under one heading with different aliases are both kept", (t) => {
  const dir = vault(t);
  const r = run(dir, "--ticket", "51235", "--json", "backfill", ITEMS);
  const o = JSON.parse(r.out);
  const plan = o.new.filter((n) => n.evidence.startsWith("[[51235 Plan#Decisions"));
  assert.deepEqual(plan.map((n) => n.code), ["D1", "D2"]);
});

test("case 7: an invalid row exits 1, names each reason, and writes nothing even with --write", (t) => {
  const dir = vault(t);
  const before = snapshot(dir);
  const good = { type: "D", text: "Fine.", evidence: "[[51235 Plan#Steps|step 1]]", date: "2026-11-25" };
  const items = itemsFile(t, { items: [
    good,
    { type: "Q", text: "Gone?", evidence: "[[51235 Plan#No Such Heading]]" },
    { type: "Q", text: "Elsewhere?", evidence: "[[sample-spec#Further Notes]]" },
    { type: "Q", text: "No heading?", evidence: "[[51235 Plan]]" },
    { type: "Q", text: "A path?", evidence: "plans/51235 Plan.md" },
    { type: "X", text: "Type?", evidence: "[[51235 Plan#Steps|step 2]]" },
    { type: "Q", text: " ", evidence: "[[51235 Plan#Steps|step 3]]" },
    { type: "Q", text: "Date?", evidence: "[[51235 Plan#Steps|step 4]]", date: "2026-02-30" },
    { type: "Q", text: "Status?", evidence: "[[51235 Plan#Steps|step 5]]", status: "superseded by Q1" },
    { ...good, text: "Again." },
  ] });
  const r = run(dir, "--ticket", "51235", "backfill", items, "--write");
  assert.equal(r.code, 1);
  assert.equal(r.out, "");
  const lines = r.err.trimEnd().split("\n");
  assert.equal(lines.length, 9, r.err);
  assert.match(r.err, /^item 2: .*no heading "No Such Heading"/m);
  assert.match(r.err, /^item 3: .*not in 51235's folder/m);
  assert.match(r.err, /^item 4: .*heading/m);
  assert.match(r.err, /^item 5: .*wikilink/m);
  assert.match(r.err, /^item 6: .*type/m);
  assert.match(r.err, /^item 7: .*sentence/m);
  assert.match(r.err, /^item 8: .*date/m);
  assert.match(r.err, /^item 9: .*status/m);
  assert.match(r.err, /^item 10: .*same source as item 1/m);
  assert.deepEqual(snapshot(dir), before);
});

test("case 7: a note name used twice in the vault must carry its folder", (t) => {
  const dir = vault(t);
  writeFileSync(join(dir, "sample-repo/51234-sample-duplicate-check/specs/export-notes.md"), "# Other\n\n## Results\n");
  const items = itemsFile(t, { items: [{ type: "F", text: "Staging took 12 minutes.", evidence: "[[export-notes#Results|item 1]]" }] });
  const r = run(dir, "--ticket", "51235", "backfill", items);
  assert.equal(r.code, 1);
  assert.match(r.err, /findings\/export-notes/);
  const fixed = itemsFile(t, { items: [{ type: "F", text: "Staging took 12 minutes.", evidence: "[[findings/export-notes#Results|item 1]]" }] });
  assert.equal(run(dir, "--ticket", "51235", "backfill", fixed).code, 0);
});

test("backfill: an empty items file has nothing to add, and a bad file is a usage error", (t) => {
  const dir = vault(t);
  const r = run(dir, "--ticket", "51235", "backfill", itemsFile(t, { items: [], skipped: [{ source: "plans/51235 Plan.md#Steps", count: 1, reason: "steps" }] }));
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out.trimEnd().split("\n").at(-1), "nothing to add, 1 skipped.");
  assert.equal(run(dir, "--ticket", "51235", "backfill").code, 1);
  assert.equal(run(dir, "--ticket", "51235", "backfill", join(dir, "nope.json")).code, 1);
  assert.equal(run(dir, "--ticket", "51235", "backfill", itemsFile(t, { rows: [] })).code, 1);
});

test("backfill --write: 10,000 seeded sentences over the special characters read back as given", async (t) => {
  const dir = vault(t);
  const register = join(dir, NO_REGISTER, "decisions.md");
  const chars = "ab |\\`[]*#_ -.:!?é<>(){\t\n";
  let seed = 7;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  // 100 Registers of 100 rows each: one long Register would make every write re-read 10,000 rows.
  for (let batch = 0; batch < 100; batch++) {
    const given = [];
    for (let i = 0; i < 100; i++) {
      let s = "";
      const len = 1 + rand(30);
      for (let j = 0; j < len; j++) s += chars[rand(chars.length)];
      given.push(s.trim() ? s : "x");
    }
    // formatRow's rule: a line break and the spaces around it become one space, then the ends are trimmed.
    const want = given.map((s) => s.replace(/\s*\r?\n\s*/g, " ").trim());
    const items = itemsFile(t, { items: given.map((text, i) => ({ type: "F", text, evidence: `[[export-notes#Results|case ${i}]]`, date: "2026-11-30" })) });
    const r = await main(["--vault", dir, "--ticket", "51235", "backfill", items, "--write"], dir);
    assert.equal(r.new.length, 100);
    const got = parse(readFileSync(register, "utf8"), "").items;
    assert.deepEqual(got.map((i) => i.ok && i.text), want, `batch ${batch}`);
    assert.deepEqual(got.map((i) => i.evidence), want.map((_s, i) => `[[export-notes#Results|case ${i}]]`));
    rmSync(register);
  }
});

test("RF3: backfill --write prints each wrote line as its row lands", async (t) => {
  const dir = vault(t);
  const register = join(dir, NO_REGISTER, "decisions.md");
  const seen = [];
  const r = await main(["--vault", dir, "--ticket", "51235", "backfill", ITEMS, "--write"], dir, (line) => {
    const m = /^wrote  [~ ] (\S+)/.exec(line);
    // A wrote line's row is already in the file when it prints.
    if (m) assert.ok(parse(readFileSync(register, "utf8"), "").items.some((i) => i.code === m[1]), line);
    seen.push(line);
  });
  assert.equal(r.printed, 14);
  assert.deepEqual(seen, r.lines.slice(0, 14));
  assert.match(seen[0], /^backfill 51235 in .*: writing /);
  // The command line prints the same text once.
  const other = vault(t);
  const out = run(other, "--ticket", "51235", "backfill", ITEMS, "--write").out;
  assert.equal(out.replaceAll(other, dir), r.lines.join("\n") + "\n");
});

test("Q39: a labelled paragraph's row is judged and its alias names the paragraph", (t) => {
  const dir = vault(t);
  const r = run(dir, "--ticket", "51235", "backfill", ITEMS, "--write");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^wrote  ~ F3 .*\[\[export-notes#Further Notes\\\|para 2\]\]$/m);
  assert.match(r.out, /^wrote  ~ R3 .*\[\[export-notes#Further Notes\\\|para 3\]\]$/m);
  const items = parse(readFileSync(join(dir, NO_REGISTER, "decisions.md"), "utf8"), "").items;
  assert.equal(items.find((i) => i.code === "F3").evidence, "[[export-notes#Further Notes|para 2]]");
  assert.equal(items.find((i) => i.code === "R3").evidence, "[[export-notes#Further Notes|para 3]]");
  const again = run(dir, "--ticket", "51235", "backfill", ITEMS);
  assert.match(again.out, /^have     F3   \[\[export-notes#Further Notes\\\|para 2\]\]$/m);
  assert.match(again.out, /^have     R3   \[\[export-notes#Further Notes\\\|para 3\]\]$/m);
});

test("case 8: scan lists the register-less ticket folder and not the one with a Register", (t) => {
  const dir = vault(t);
  const r = run(dir, "scan");
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, `sample-repo/51235-sample-no-register  3 docs  ${modified(dir)}\n`);
  assert.ok(!r.out.includes("51234"));
  const o = JSON.parse(run(dir, "--json", "scan").out);
  assert.deepEqual(o.folders, [{ folder: "sample-repo/51235-sample-no-register", docs: 3, newest: modified(dir) }]);
  assert.equal(run(dir, "--ticket", "51235", "backfill", ITEMS, "--write").code, 0);
  assert.equal(run(dir, "scan").out, "every ticket folder has a Register\n");
});

// --- Home roots (#94), tests 4 to 11: the command over roots.json, on a temp copy of fixture/roots. ---

const ROOTS_FIXTURE = fileURLToPath(new URL("./fixture/roots", import.meta.url));
const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { stdio: "ignore" });

// The fixture in a temp folder: today's vault fixture under vault/docs, roots.json naming the temp folder,
// repo-a, repo-b and repo-c as git repos, and wt-a, a worktree of repo-a outside it on branch 51236-x.
function roots(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "decision-roots-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(ROOTS_FIXTURE, dir, { recursive: true });
  cpSync(FIXTURE, join(dir, "vault", "docs"), { recursive: true });
  writeFileSync(join(dir, "roots.json"), readFileSync(join(ROOTS_FIXTURE, "roots.json"), "utf8").replaceAll("__DIR__", dir));
  for (const repo of ["repo-a", "repo-b", "repo-c"]) {
    git("init", "-q", "-b", "main", join(dir, repo));
    git("-C", join(dir, repo), "commit", "-q", "--allow-empty", "-m", "x");
  }
  git("-C", join(dir, "repo-a"), "worktree", "add", "-q", "-b", "51236-x", join(dir, "wt-a"));
  return dir;
}

// Runs the command in cwd with roots.json looked for only where env says: HOME is an empty folder, and
// neither WSL nor HERDR_APP_HOME leads to the person's own file. -> { code, out, err }
function rootsRun(dir, cwd, args, env = {}) {
  const e = { ...process.env, HOME: join(dir, "no-home"), USERPROFILE: join(dir, "no-home") };
  delete e.WSL_DISTRO_NAME;
  delete e.HERDR_APP_HOME;
  Object.assign(e, env);
  try {
    return { code: 0, out: execFileSync(process.execPath, [CMD, ...args], { cwd, env: e, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), err: "" };
  } catch (x) {
    return { code: x.status, out: x.stdout, err: x.stderr };
  }
}
const withRoots = (dir, cwd, ...args) => rootsRun(dir, cwd, ["--roots", join(dir, "roots.json"), ...args]);
const docsOf = (dir) => ["vault/docs", "home-a/docs", "home-b/docs"].map((d) => snapshot(join(dir, d)));
const URL_EV = ["--evidence", "https://example.com/e"];
const esc = (s) => s.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");

test("roots 4: add from repo-a writes to home-a, with repo: on a new Register; the outside worktree picks the same", (t) => {
  const dir = roots(t);
  const reg = join(dir, "home-a", "docs", "51238-no-register", "decisions.md");
  const r = withRoots(dir, join(dir, "repo-a"), "--ticket", "51238", "add", "Q", "Which repo owns the flag?", ...URL_EV);
  assert.equal(r.code, 0, r.err);
  assert.equal(readFileSync(reg, "utf8"), `---\nticket: 51238\ntype: decisions\nrepo: repo-a\n---\n# 51238 decisions\n| Code | Status | Date | Decision and why | Evidence |\n|---|---|---|---|---|\n| Q1 | open | ${today} | Which repo owns the flag? | https://example.com/e |\n`);
  assert.match(r.out, new RegExp(`added Q1 to ${esc(reg)} \\(root home-a, step 2: covers ${esc(join(dir, "repo-a"))}\\)`));
  // The worktree outside repo-a matches by its common dir.
  const wt = withRoots(dir, join(dir, "wt-a"), "--ticket", "51238", "find");
  assert.equal(wt.out, `${reg} (root home-a, step 2: covers ${join(dir, "repo-a")})\n`);
  // Its branch names 51236, which home-a holds: add appends to that Register.
  const before = readFileSync(join(dir, "home-a", "docs", "51236-flat-ticket", "decisions.md"), "utf8");
  assert.equal(rootsRun(dir, join(dir, "wt-a"), ["add", "D", "Keep one Register.", ...URL_EV], { HERDR_APP_HOME: dir }).code, 0);
  assert.equal(readFileSync(join(dir, "home-a", "docs", "51236-flat-ticket", "decisions.md"), "utf8"), before + `| D2 | settled | ${today} | Keep one Register. | https://example.com/e |\n`);
});

test("roots 5: add from home-a itself picks home-a at step 1", (t) => {
  const dir = roots(t);
  const r = withRoots(dir, join(dir, "home-a", "docs", "51236-flat-ticket"), "--ticket", "51236", "add", "F", "Step 1 picks the home.", ...URL_EV);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /\(root home-a, step 1: home .*home-a\)/);
});

test("roots 6: add from repo-b, which two homes cover, exits 2 naming both; --root picks one", (t) => {
  const dir = roots(t);
  const before = docsOf(dir);
  const r = withRoots(dir, join(dir, "repo-b"), "--ticket", "51236", "add", "Q", "Which home?", ...URL_EV);
  assert.equal(r.code, 2);
  assert.match(r.err, /matches 2 Roots at step 2: home-a \(.*\), home-b \(.*\)\. Ask the person which Root, then pass --root <name>\./);
  assert.deepEqual(docsOf(dir), before);
  const ok = withRoots(dir, join(dir, "repo-b"), "--root", "home-a", "--ticket", "51236", "add", "Q", "Which home?", ...URL_EV);
  assert.equal(ok.code, 0, ok.err);
  assert.match(ok.out, /\(root home-a, --root\)/);
  assert.equal(withRoots(dir, join(dir, "repo-b"), "--root", "nope", "find").code, 1);
});

test("roots 7: add for a ticket another home holds exits 2 (D7) and writes nothing", (t) => {
  const dir = roots(t);
  const before = docsOf(dir);
  const r = withRoots(dir, join(dir, "repo-a"), "--ticket", "51237", "add", "Q", "Here?", ...URL_EV);
  assert.equal(r.code, 2);
  assert.match(r.err, /^Ticket 51237 already lives in home-b \(.*51237-b-ticket\), and this place picks home-a \(step 2: covers .*repo-a\)\. Ask the person which Root keeps it, then pass --root <name>\./);
  assert.deepEqual(docsOf(dir), before);
});

test("roots 8: a short id counts in a flat Root only by its repo: (D6)", (t) => {
  const dir = roots(t);
  // From repo-a: home-a's 12 is repo-b's and the vault's is sample-repo's, so neither counts.
  const r = withRoots(dir, join(dir, "repo-a"), "--ticket", "12", "find");
  assert.equal(r.code, 2);
  assert.match(r.err, /an id of 1 to 3 digits counts only for the git repo here \(repo-a\)/);
  assert.match(r.err, new RegExp(`\nhome-a  repo-b  ${esc(join(dir, "home-a", "docs", "12-other-short"))}\n`));
  assert.match(r.err, new RegExp(`\nvault  sample-repo  ${esc(join(dir, "vault", "docs", "sample-repo", "12-short-id"))}\n`));
  // From repo-b, with --root home-a: its repo: matches.
  const b = withRoots(dir, join(dir, "repo-b"), "--root", "home-a", "--ticket", "12", "find");
  assert.equal(b.out, `${join(dir, "home-a", "docs", "12-other-short", "decisions.md")} (root home-a, --root)\n`);
  // --repo matches front matter repo: in a flat Root, from anywhere.
  assert.equal(withRoots(dir, join(dir, "repo-a"), "--root", "home-a", "--repo", "repo-b", "--ticket", "12", "find").code, 0);
  // A short id never counts at step 3: from no repo, the fallback's repo rule applies.
  assert.equal(withRoots(dir, dir, "--ticket", "12", "find").code, 2);
  // Two short-id folders with no repo: to tell them apart: exit 2 with both.
  mkdirSync(join(dir, "home-a", "docs", "14-one"));
  mkdirSync(join(dir, "home-a", "docs", "14-two"));
  const two = withRoots(dir, join(dir, "repo-a"), "--ticket", "14", "find");
  assert.equal(two.code, 2);
  assert.match(two.err, /14-one\n.*14-two\n$/);
  // One such folder with no repo: counts.
  rmSync(join(dir, "home-a", "docs", "14-two"), { recursive: true });
  assert.equal(withRoots(dir, join(dir, "repo-a"), "--ticket", "14", "find").out, `none ${join(dir, "home-a", "docs", "14-one")} (root home-a, step 2: covers ${join(dir, "repo-a")})\n`);
});

test("roots 9: --vault works as before; with --roots it exits 1; no roots.json exits 1 naming the path", async (t) => {
  const dir = roots(t);
  const docs = join(dir, "vault", "docs");
  assert.equal(rootsRun(dir, join(dir, "repo-a"), ["--vault", docs, "--ticket", "51234", "find"]).out, `${join(docs, SAMPLE)}\n`);
  assert.deepEqual(JSON.parse(rootsRun(dir, dir, ["--vault", docs, "--ticket", "51234", "--json", "find"]).out),
    { ok: true, action: "find", path: join(docs, SAMPLE), folder: dirname(join(docs, SAMPLE)) });
  const both = rootsRun(dir, dir, ["--vault", docs, "--roots", join(dir, "roots.json"), "find"]);
  assert.equal(both.code, 1);
  assert.match(both.err, /--vault and --roots/);
  // In process, as Linux outside WSL, so the person's own Windows home is never looked at.
  const home = join(dir, "no-home");
  await assert.rejects(main(["--ticket", "51234", "find"], dir, null, { HOME: home }, "linux"),
    { code: 1, message: `No roots.json at ${join(home, ".config", "herdr-app", "roots.json")}. Pass --vault <path>, or add your Roots in Command Centr (Roots, \`,\`).` });
  // HERDR_APP_HOME comes first; one without roots.json is passed over.
  await assert.rejects(main(["find"], dir, null, { HOME: home, HERDR_APP_HOME: join(dir, "vault") }, "linux"), { code: 1, message: /no-home/ });
  // HERDR_APP_HOME leads to the fixture's roots.json.
  assert.equal(rootsRun(dir, dir, ["--ticket", "51234", "find"], { HERDR_APP_HOME: dir }).code, 0);
  // An invalid roots.json exits 1 with its line and column.
  writeFileSync(join(dir, "roots.json"), '{\n  "roots": [,]\n}\n');
  const bad = withRoots(dir, dir, "--ticket", "51234", "find");
  assert.equal(bad.code, 1);
  assert.equal(bad.err, `${join(dir, "roots.json")}:2:13: unexpected ",". Fix roots.json, or pass --vault <path>.\n`);
});

test("roots 10: roots prints every Root and the pick with its step; find --json names the Root, step and migrate note", (t) => {
  const dir = roots(t);
  const r = withRoots(dir, join(dir, "repo-a"), "roots");
  assert.equal(r.code, 0, r.err);
  const lines = r.out.trimEnd().split("\n");
  assert.equal(lines[0], `roots.json: ${join(dir, "roots.json")}`);
  assert.equal(lines[1], `vault   by repo  fallback  ${join(dir, "vault", "docs")}`);
  assert.ok(lines.includes(`home-a  flat               ${join(dir, "home-a", "docs")}`), r.out);
  assert.ok(lines.includes(`        covers  ${join(dir, "repo-b")}`));
  assert.ok(lines.some((l) => /^warning: .*repo-b is listed by home-a and home-b$/.test(l)));
  assert.equal(lines.at(-1), `here (no ticket: step 3 needs one): home-a, step 2: covers ${join(dir, "repo-a")}`);
  assert.match(withRoots(dir, join(dir, "repo-b"), "roots").out, /here .*: a tie at step 2 between home-a and home-b/);
  assert.match(withRoots(dir, join(dir, "wt-a"), "roots").out, /here for ticket 51236: home-a, step 2/);
  const j = JSON.parse(withRoots(dir, join(dir, "repo-a"), "--json", "roots").out);
  assert.deepEqual(j.roots.map((x) => x.name), ["vault", "home-a", "home-b"]);
  assert.deepEqual([j.pick.root, j.pick.step], ["home-a", 2]);
  // 51234 lives only in the vault: from repo-a it stays there, with the migrate note.
  const f = JSON.parse(withRoots(dir, join(dir, "repo-a"), "--ticket", "51234", "--json", "find").out);
  assert.deepEqual({ root: f.root, step: f.step, layout: f.layout, register: f.register, note: f.note },
    { root: "vault", step: 4, layout: "repo", register: join(dir, "vault", "docs", SAMPLE), note: "in vault, not home-a: migrate" });
  // From no repo, home-a holds 51236 at step 3.
  const s3 = JSON.parse(withRoots(dir, dir, "--ticket", "51236", "--json", "find").out);
  assert.deepEqual([s3.root, s3.step, s3.layout], ["home-a", 3, "flat"]);
});

test("roots 11: scan walks every Root by its layout, each line starting with the Root", (t) => {
  const dir = roots(t);
  const r = withRoots(dir, dir, "scan");
  assert.equal(r.code, 0, r.err);
  const lines = r.out.trimEnd().split("\n");
  assert.equal(lines.length, 2, r.out);
  assert.ok(lines.some((l) => /^home-a  51238-no-register\s+1 doc \s+\d{4}-\d{2}-\d{2}$/.test(l)), r.out);
  assert.ok(lines.some((l) => /^vault   sample-repo\/51235-sample-no-register\s+3 docs\s+\d{4}-\d{2}-\d{2}$/.test(l)), r.out);
  const one = JSON.parse(withRoots(dir, dir, "--root", "home-a", "--json", "scan").out);
  assert.deepEqual(one.folders.map((f) => [f.root, f.folder, f.docs]), [["home-a", "51238-no-register", 1]]);
});

// --- Home roots (#98), tests 12 to 15: migrate a ticket folder from the vault to a Home root. ---

const SRC = (dir) => join(dir, "vault", "docs", "sample-repo", "51234-sample-duplicate-check");
const DST = (dir) => join(dir, "home-a", "docs", "51234-sample-duplicate-check");
// Every byte below dir, as Buffers, to compare before and after.
function bytes(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) { out[p + "/"] = null; walk(p); } else out[p] = readFileSync(p);
    }
  };
  walk(dir);
  return out;
}
// The fixture with 51234's Register given one link outside its folder and one that resolves nowhere.
function migrateRoots(t) {
  const dir = roots(t);
  const reg = join(SRC(dir), "decisions.md");
  writeFileSync(reg, readFileSync(reg, "utf8")
    + "| F2 | settled | 2026-11-24 | The links note points back here. | [[links-in]] |\n"
    + "| F3 | settled | 2026-11-24 | A note that was never written. | [[never-written#Gone]] |\n");
  return dir;
}
const mig = (dir, ...args) => withRoots(dir, dir, "migrate", "51234", "--to", "home-a", ...args);
const withRepo = (text) => text.replace("type: decisions\n", "type: decisions\nrepo: sample-repo\n");

test("migrate 12: the dry run changes no byte anywhere and lists files, ok, outside, missing and inbound links", (t) => {
  const dir = migrateRoots(t);
  const before = bytes(dir);
  const r = mig(dir);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(bytes(dir), before);
  const lines = r.out.trimEnd().split("\n");
  assert.equal(lines[0], "migrate 51234 from vault to home-a: dry run, nothing written");
  assert.ok(lines.includes(`source   ${SRC(dir)}`), r.out);
  assert.ok(lines.includes(`target   ${DST(dir)}  (new)`), r.out);
  assert.ok(lines.some((l) => /^file     decisions\.md\s+\d+ bytes$/.test(l)), r.out);
  assert.ok(lines.some((l) => /^file     specs\/sample-spec\.md\s+\d+ bytes$/.test(l)), r.out);
  assert.ok(lines.some((l) => /^ok       D1, D2, D3, D5, D8\s+\[\[sample-spec#Implementation Decisions\]\]$/.test(l)), r.out);
  assert.ok(lines.some((l) => /^outside  F2\s+\[\[links-in\]\]  docs\/notes\/links-in\.md$/.test(l)), r.out);
  assert.ok(lines.some((l) => /^missing  F3\s+\[\[never-written#Gone\]\]$/.test(l)), r.out);
  assert.ok(lines.includes("inbound  docs/notes/links-in.md  [[sample-spec#Further Notes]]"), r.out);
  assert.ok(lines.includes("inbound  docs/notes/links-in.md  [the findings](../sample-repo/51234-sample-duplicate-check/findings/sample-findings.md)"), r.out);
  assert.ok(lines.includes("front    decisions.md gains \"repo: sample-repo\""), r.out);
  assert.match(lines.at(-2), /^3 files, \d+ bytes\. Links: \d+ ok, 1 outside, 1 missing\. 2 inbound links from outside the folder will not follow it \(R1\)\.$/);
  assert.equal(lines.at(-1), "Add --write to copy. The vault copy stays until --delete-source.");
  const j = JSON.parse(mig(dir, "--json").out);
  assert.deepEqual([j.action, j.mode, j.state, j.repo, j.files.length, j.inbound.length], ["migrate", "dry", "new", "sample-repo", 3, 2]);
  // --to must be a Home root, and a vault folder whose id another target folder holds is refused.
  assert.equal(withRoots(dir, dir, "migrate", "51234", "--to", "vault").code, 1);
  mkdirSync(join(dir, "home-a", "docs", "51234-other-name"));
  const clash = mig(dir, "--write");
  assert.equal(clash.code, 1);
  assert.match(clash.err, /51234-other-name/);
  assert.equal(existsSync(DST(dir)), false);
});

test("migrate 13: --write copies, adds only the repo: line to the Register, and reports verified; the source is untouched", (t) => {
  const dir = migrateRoots(t);
  const src = bytes(SRC(dir));
  const vault = bytes(join(dir, "vault"));
  const r = mig(dir, "--write");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(`^copied and verified: 3 files, \\d+ bytes in ${esc(DST(dir))}\n`, "m"));
  assert.deepEqual(bytes(join(dir, "vault")), vault);
  for (const [p, b] of Object.entries(src)) {
    const to = DST(dir) + p.slice(SRC(dir).length);
    if (b == null) { assert.ok(statSync(to).isDirectory()); continue; }
    const want = p.endsWith("decisions.md") ? Buffer.from(withRepo(b.toString("utf8"))) : b;
    assert.deepEqual(readFileSync(to), want, to);
  }
  assert.equal(Object.keys(bytes(DST(dir))).length, Object.keys(src).length);
  // The copy's Register is found in home-a with its repo:.
  const f = JSON.parse(withRoots(dir, join(dir, "repo-a"), "--root", "home-a", "--repo", "sample-repo", "--ticket", "51234", "--json", "find").out);
  assert.equal(f.path, join(DST(dir), "decisions.md"));
});

test("migrate 14: a rerun --write is already copied and verified; a target with one file changed exits 1 and writes nothing", (t) => {
  const dir = migrateRoots(t);
  assert.equal(mig(dir, "--write").code, 0);
  const again = mig(dir, "--write");
  assert.equal(again.code, 0, again.err);
  assert.match(again.out, /^already copied and verified: 3 files/m);
  // An interrupted copy (one file missing) is finished by the rerun.
  rmSync(join(DST(dir), "specs", "sample-spec.md"));
  const finish = mig(dir, "--write");
  assert.equal(finish.code, 0, finish.err);
  assert.match(finish.out, /^copied and verified: 3 files/m);
  // One file changed in the target: exit 1, nothing written anywhere.
  writeFileSync(join(DST(dir), "findings", "sample-findings.md"), "changed\n");
  rmSync(join(DST(dir), "specs", "sample-spec.md"));
  const before = bytes(dir);
  const changed = mig(dir, "--write");
  assert.equal(changed.code, 1);
  assert.match(changed.err, /findings\/sample-findings\.md/);
  assert.deepEqual(bytes(dir), before);
  assert.match(mig(dir).out, /^target   .*  \(exists and differs\)$/m);
});

test("migrate 15: --delete-source deletes only after the read-back; a corrupted target exits 3 and keeps the source; a rerun is already moved", (t) => {
  const dir = migrateRoots(t);
  // Before any copy: the read-back fails, nothing is deleted.
  const early = mig(dir, "--delete-source");
  assert.equal(early.code, 3);
  assert.ok(existsSync(SRC(dir)));
  assert.equal(mig(dir, "--write").code, 0);
  // A target file corrupted before the delete: exit 3, the source stays.
  const spec = join(DST(dir), "specs", "sample-spec.md");
  const good = readFileSync(spec);
  writeFileSync(spec, Buffer.concat([good, Buffer.from(" ")]));
  const bad = mig(dir, "--delete-source");
  assert.equal(bad.code, 3);
  assert.match(bad.err, /specs\/sample-spec\.md/);
  assert.match(bad.err, /Nothing was deleted\./);
  assert.ok(existsSync(SRC(dir)));
  writeFileSync(spec, good);
  const notes = bytes(join(dir, "vault", "docs", "notes"));
  const del = mig(dir, "--delete-source");
  assert.equal(del.code, 0, del.err);
  assert.match(del.out, new RegExp(`^verified and deleted ${esc(SRC(dir))}`, "m"));
  assert.equal(existsSync(SRC(dir)), false);
  assert.ok(existsSync(join(DST(dir), "decisions.md")));
  // No note outside the ticket folder was edited.
  assert.deepEqual(bytes(join(dir, "vault", "docs", "notes")), notes);
  const rerun = mig(dir, "--delete-source");
  assert.equal(rerun.code, 0, rerun.err);
  assert.match(rerun.out, new RegExp(`^already moved: ${esc(DST(dir))}`, "m"));
  // The ticket now resolves to home-a from no repo (step 3).
  assert.equal(JSON.parse(withRoots(dir, dir, "--ticket", "51234", "--json", "find").out).root, "home-a");
});

test("migrate: links below the folder are not followed and are listed as skipped; --write and --delete-source together exit 1", (t) => {
  const dir = migrateRoots(t);
  symlinkSync(join(dir, "vault", "docs", "notes"), join(SRC(dir), "linked-notes"));
  const r = mig(dir);
  assert.match(r.out, /^skipped  linked-notes  \(a link, not followed\)$/m);
  assert.equal(mig(dir, "--write").code, 0);
  assert.equal(existsSync(join(DST(dir), "linked-notes")), false);
  assert.equal(mig(dir, "--write", "--delete-source").code, 1);
  assert.equal(withRoots(dir, dir, "migrate", "51234").code, 1);
});

test("D10: --delete-source exits 1 while the folder holds a skipped link, naming it, and deletes nothing; the dry run says so", (t) => {
  const dir = migrateRoots(t);
  symlinkSync(join(dir, "vault", "docs", "notes"), join(SRC(dir), "linked-notes"));
  assert.equal(mig(dir).out.trimEnd().split("\n").at(-1),
    "Add --write to copy. The vault copy stays: --delete-source refuses while the folder holds 1 skipped link (D10).");
  assert.equal(mig(dir, "--write").code, 0);
  // bytes() would follow the link, so the source is checked without it.
  const reg = readFileSync(join(SRC(dir), "decisions.md"));
  const home = bytes(join(dir, "home-a"));
  const del = mig(dir, "--delete-source");
  assert.equal(del.code, 1);
  assert.match(del.err, /holds 1 link that migrate does not copy:\nlinked-notes\nNothing was deleted\./);
  assert.deepEqual(readFileSync(join(SRC(dir), "decisions.md")), reg);
  assert.ok(lstatSync(join(SRC(dir), "linked-notes")).isSymbolicLink());
  assert.deepEqual(bytes(join(dir, "home-a")), home);
  // With the link removed by hand, the delete goes ahead.
  rmSync(join(SRC(dir), "linked-notes"));
  assert.equal(mig(dir, "--delete-source").code, 0);
  assert.equal(existsSync(SRC(dir)), false);
});

test("Q68: a short id stops the dry run, --write and --delete-source when the Home root has a folder with that id and no repo:", (t) => {
  const dir = roots(t);
  const other = join(dir, "home-a", "docs", "12-other-short", "decisions.md");
  const short = (...args) => withRoots(dir, dir, "--repo", "sample-repo", "migrate", "12", "--to", "home-a", ...args);
  // 12-other-short has repo: repo-b, so it is told apart: the copy goes ahead.
  assert.equal(short().code, 0, short().err);
  assert.equal(short("--write").code, 0);
  // Its repo: line removed: every run stops and changes nothing.
  writeFileSync(other, readFileSync(other, "utf8").replace("repo: repo-b\n", ""));
  const before = bytes(dir);
  for (const mode of [[], ["--write"], ["--delete-source"]]) {
    const r = short(...mode);
    assert.equal(r.code, 1, `${mode}: ${r.err}`);
    assert.match(r.err, /home-a already has a folder for 12 with repo: sample-repo or no repo:/, `${mode}`);
    assert.match(r.err, /12-other-short  \(no repo:\)/, `${mode}`);
  }
  assert.deepEqual(bytes(dir), before);
});

test("F2: without --repo, a short id whose vault folder is in another repo folder exits 2 in the dry run, --write and --delete-source", (t) => {
  const dir = roots(t);
  const other = join(dir, "home-a", "docs", "12-other-short", "decisions.md");
  const short = (...args) => withRoots(dir, dir, "migrate", "12", "--to", "home-a", ...args);
  // home-a's 12-other-short with repo: repo-b, then with none: neither is a copy of the vault's 12.
  for (const strip of [false, true]) {
    if (strip) writeFileSync(other, readFileSync(other, "utf8").replace("repo: repo-b\n", ""));
    const before = bytes(dir);
    for (const mode of [[], ["--write"], ["--delete-source"]]) {
      const r = short(...mode);
      assert.equal(r.code, 2, `${strip} ${mode}: ${r.out}${r.err}`);
      assert.match(r.err, /pass --repo <name>/, `${mode}`);
      assert.doesNotMatch(r.out, /already moved/, `${mode}`);
    }
    assert.deepEqual(bytes(dir), before);
  }
});

test("Q71: migrate fills an empty repo: line in the copied Register, and the dry run says so", (t) => {
  const dir = migrateRoots(t);
  const reg = join(SRC(dir), "decisions.md");
  writeFileSync(reg, readFileSync(reg, "utf8").replace("type: decisions\n", "type: decisions\r\nrepo:\r\n"));
  const src = readFileSync(reg, "utf8");
  assert.ok(mig(dir).out.includes("front    decisions.md's empty repo: becomes \"repo: sample-repo\""), mig(dir).out);
  const r = mig(dir, "--write");
  assert.equal(r.code, 0, r.err);
  assert.equal(readFileSync(join(DST(dir), "decisions.md"), "utf8"), src.replace("repo:\r\n", "repo: sample-repo\r\n"));
  assert.equal(mig(dir, "--delete-source").code, 0);
});

test("migrate --write: 300 random folder trees read back byte for byte, the Register aside", async (t) => {
  const dir = roots(t);
  let seed = 98;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const CHARS = ["a", "Z", "0", " ", ".", "-", "_", "é", "ß", "日", "😀", "#", "[", "]", "(", ")", "'", "%"];
  const name = () => {
    let s = "";
    for (let n = 1 + rnd(8); n > 0; n--) s += CHARS[rnd(CHARS.length)];
    return s === "." || s === ".." || s.endsWith(".") || s.endsWith(" ") ? `${s}x` : s;
  };
  const env = { HOME: join(dir, "no-home") };
  for (let c = 0; c < 300; c++) {
    const id = String(100000 + c);
    const src = join(dir, "vault", "docs", "sample-repo", `${id}-random`);
    mkdirSync(src);
    const make = (d, depth) => {
      for (let n = rnd(4); n > 0; n--) {
        const p = join(d, name());
        if (existsSync(p)) continue;
        if (depth < 3 && rnd(3) === 0) { mkdirSync(p); make(p, depth + 1); }
        else writeFileSync(p, Buffer.from(Array.from({ length: rnd(3) === 0 ? 0 : rnd(200) }, () => rnd(256))));
      }
    };
    make(src, 0);
    const before = bytes(src);
    const r = await main(["--roots", join(dir, "roots.json"), "migrate", id, "--to", "home-a", "--write"], dir, null, env, "linux");
    assert.match(r.lines.at(-2), /^copied and verified/, `case ${c}`);
    const dst = join(dir, "home-a", "docs", `${id}-random`);
    const after = bytes(dst);
    assert.deepEqual(Object.keys(after).map((p) => p.slice(dst.length)).sort(), Object.keys(before).map((p) => p.slice(src.length)).sort(), `case ${c}`);
    for (const [p, b] of Object.entries(before)) assert.deepEqual(after[dst + p.slice(src.length)], b, `case ${c}: ${p}`);
    assert.deepEqual(bytes(src), before, `case ${c}: the source changed`);
  }
});
