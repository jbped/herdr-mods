import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

test("case 1: a web link or a path is taken as Evidence without a check", (t) => {
  const dir = vault(t);
  assert.equal(run(dir, "--ticket", "51234", "add", "F", "The PR is up.", "--evidence", "https://example.com/pr/1").code, 0);
  assert.equal(run(dir, "--ticket", "51234", "add", "F", "The check lives here.", "--evidence", "src/check.js").code, 0);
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
    "new      D1   settled   2026-11-25  Exports run nightly so the database is quiet while they run.             [[51235 Plan#Decisions taken as defaults (D)\\|D1]]",
    "new      D2   settled   2026-11-25  An export writes one CSV per table.                                      [[51235 Plan#Decisions taken as defaults (D)\\|D2]]",
    "new      R1   open      2026-11-25  A nightly export may overlap the backup window.                          [[51235 Plan#Risks found (R)\\|R1]]",
    "new      R2   open      2026-11-25  Large tables may not fit in one file.                                    [[51235 Plan#Risks found (R)\\|R2]]",
    "new      D3   settled   2026-11-26  Export files are named by table and date.                                [[51235 Spec#Implementation Decisions\\|item 1]]",
    "new      D4   settled   2026-11-26  Exports skip archived rows.                                              [[51235 Spec#Implementation Decisions\\|item 2]]",
    "new      Q1   open      2026-11-26  Should an export include deleted rows?                                   [[51235 Spec#Open questions\\|item 1]]",
    "new      Q2   open      2026-11-26  Who can download an export?                                              [[51235 Spec#Open questions\\|Q3]]",
    "new    ~ D5   settled   2026-11-28  Rows are streamed, not loaded whole, because the largest table is 4 GB.  [[export-notes#2026-11-28 Approach\\|para 1]]",
    `new      F1   settled   ${m}* Staging exported in 12 minutes.                                          [[export-notes#Results\\|item 1]]`,
    `new      F2   settled   ${m}* The backup window starts at 02:00.                                       [[export-notes#Results\\|item 2]]`,
    "skipped  plans/51235 Plan.md#Steps               4 items  steps",
    "skipped  specs/51235 Spec.md#Background                   background",
    "skipped  specs/51235 Spec.md#Out of scope                 out of scope",
    "skipped  findings/export-notes.md#Further Notes           prose, nothing to log",
    "~ judged from prose: check these first. * dated by the note's modified date.",
    "11 new (2 Q, 2 R, 5 D, 2 F), 0 already in the Register, 4 skipped. Add --write to write them.",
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
  assert.equal(items.length, 11);
  assert.ok(items.every((i) => i.ok));
  assert.deepEqual(items.map((i) => i.code), ["D1", "D2", "R1", "R2", "D3", "D4", "Q1", "Q2", "D5", "F1", "F2"]);
  assert.equal(items[0].evidence, "[[51235 Plan#Decisions taken as defaults (D)|D1]]");
  assert.equal(items[8].date, "2026-11-28");
  assert.match(r.out, /^wrote    D1   settled   2026-11-25 /m);
  assert.match(r.out, /^11 written \(2 Q, 2 R, 5 D, 2 F\), 0 already in the Register, 4 skipped\.$/m);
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
  assert.equal(lines.filter((l) => l.startsWith("have ")).length, 11);
  assert.ok(!lines.some((l) => l.startsWith("new ") || l.startsWith("wrote ")));
  assert.equal(lines.at(-1), "nothing new: 11 already in the Register, 4 skipped.");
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

test("backfill --write: sentences over the special characters read back as given", async (t) => {
  const dir = vault(t);
  const chars = "ab |\\`[]*#_ -.:!?é";
  let seed = 7;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const want = [];
  for (let i = 0; i < 400; i++) {
    let s = "";
    const len = 1 + rand(30);
    for (let j = 0; j < len; j++) s += chars[rand(chars.length)];
    s = s.replace(/\s+/g, " ").trim() || "x";
    want.push(s);
  }
  const items = itemsFile(t, { items: want.map((text, i) => ({ type: "F", text, evidence: `[[export-notes#Results|case ${i}]]`, date: "2026-11-30" })) });
  const r = await main(["--vault", dir, "--ticket", "51235", "backfill", items, "--write"], dir);
  assert.equal(r.new.length, 400);
  const got = parse(readFileSync(join(dir, NO_REGISTER, "decisions.md"), "utf8"), "").items;
  assert.deepEqual(got.map((i) => i.ok && i.text), want);
  assert.deepEqual(got.map((i) => i.evidence), want.map((_s, i) => `[[export-notes#Results|case ${i}]]`));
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
