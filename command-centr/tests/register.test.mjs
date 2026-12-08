import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse, splitCells, registerPlace, TICKET_FOLDER, TICKET_BRANCH, TICKET_ID, ticketOf, pathTickets, branchTickets, setStatus, keepGood, append, nextCode, formatRow, aliasPipes } from "../mods/command-centr/register.js";

const PATH = "C:/vault/sample-repo/51234-sample-duplicate-check/decisions.md";
const fixture = readFileSync(new URL("./fixture/vault/sample-repo/51234-sample-duplicate-check/decisions.md", import.meta.url), "utf8");

const HEAD = "---\nticket: 51234\n---\n# 51234 decisions\n| Code | Status | Date | Decision and why | Evidence |\n|---|---|---|---|---|\n";

test("the fixture parses to 16 readable Items, 5 of them open", () => {
  const r = parse(fixture, PATH);
  assert.equal(r.items.length, 16);
  assert.ok(r.items.every((i) => i.ok));
  assert.equal(r.items.filter((i) => i.status === "open").length, 5);
  assert.deepEqual(r.items.map((i) => i.code).slice(9, 12), ["D10", "Q1", "Q2"]);
});

test("the Register knows its ticket, repo, folder and line ending", () => {
  const r = parse(fixture, PATH);
  assert.equal(r.ticket, "51234");
  assert.equal(r.repo, "sample-repo");
  assert.equal(r.folder, "51234-sample-duplicate-check");
  assert.equal(r.eol, "\n");
  assert.equal(r.front.ticket, "51234");
  assert.equal(parse(fixture.replace(/\n/g, "\r\n"), PATH).eol, "\r\n");
});

test("an Item carries every field, with the escaped pipe shown as a pipe", () => {
  const r = parse(fixture, PATH);
  const q4 = r.items.find((i) => i.code === "Q4");
  assert.equal(q4.letter, "Q");
  assert.equal(q4.num, 4);
  assert.equal(q4.status, "open");
  assert.equal(q4.by, null);
  assert.equal(q4.date, "2026-11-23");
  assert.equal(q4.text, "Is a pipe | allowed in display names, or is it rejected?");
  assert.equal(r.lines[q4.line].startsWith("| Q4 |"), true);
});

test("an alias wikilink [[a#b\\|c]] stays one cell", () => {
  assert.deepEqual(splitCells("| Q4 | open | 2026-11-23 | x | [[a#b\\|c]] |"), ["Q4", "open", "2026-11-23", "x", "[[a#b\\|c]]"]);
  assert.deepEqual(splitCells("| Q4 | open | 2026-11-23 | x | [[a#b|c]] |"), ["Q4", "open", "2026-11-23", "x", "[[a#b|c]]"]);
  const q4 = parse(fixture, PATH).items.find((i) => i.code === "Q4");
  // Evidence reads as shown, like the sentence: \\| without its backslash.
  assert.equal(q4.evidence, "[[sample-findings#Messages|messages]]");
});

test("a pipe inside a backtick span does not split a cell", () => {
  assert.deepEqual(splitCells("| F2 | settled | 2026-11-23 | run `a | b` first | |"), ["F2", "settled", "2026-11-23", "run `a | b` first", ""]);
});

test("superseded keeps the Code that replaced it, compared without case", () => {
  const r = parse(`${HEAD}| D1 | Superseded by D2 | 2026-11-01 | old | |\n| D2 | SETTLED | 2026-11-02 | new | |\n`, PATH);
  assert.equal(r.items[0].status, "superseded");
  assert.equal(r.items[0].by, "D2");
  assert.equal(r.items[1].status, "settled");
});

test("four cells is an Item with no Evidence", () => {
  const r = parse(`${HEAD}| D1 | settled | 2026-11-01 | no link |\n`, PATH);
  assert.equal(r.items[0].ok, true);
  assert.equal(r.items[0].evidence, "");
});

test("each malformed row is listed with its problem", () => {
  const text = `${HEAD}| X1 | open | 2026-11-01 | unknown letter | |
| Q1 | open | 2026-11-01 |
| Q2 | pending | 2026-11-01 | bad status | |
| Q3 | open | 11/11 | bad date | |
| Q4 | open | 2026-02-30 | not a real date | |
| D1 | settled | 2026-11-01 | first | |
| D1 | settled | 2026-11-02 | again | |
`;
  const r = parse(text, PATH);
  const problems = r.items.map((i) => [i.code, i.ok, i.problem ?? null]);
  assert.deepEqual(problems, [
    ["X1", false, "unknown type X"],
    ["Q1", false, "3 cells, expected 5"],
    ["Q2", false, "status 'pending'"],
    ["Q3", false, "date '11/11'"],
    ["Q4", false, "date '2026-02-30'"],
    ["D1", true, null],
    ["D1", false, "duplicate of line 12"],
  ]);
  for (const i of r.items.filter((i) => !i.ok)) {
    assert.equal(i.raw, r.lines[i.line]);
    assert.equal(typeof i.num, "number");
  }
});

test("header, separator, prose and other tables are not Items", () => {
  const text = `${HEAD}| D1 | settled | 2026-11-01 | a | |\n\nSome prose.\n\n| Name | Value |\n|---|---|\n| x | y |\n`;
  const r = parse(text, PATH);
  assert.deepEqual(r.items.map((i) => i.code), ["D1"]);
});

test("rows in a second table are still Items, and tableEnd follows the table of the last Item", () => {
  const text = `${HEAD}| D1 | settled | 2026-11-01 | a | |\n\nNotes.\n\n| Code | Status | Date | Decision and why | Evidence |\n|---|---|---|---|---|\n| D2 | settled | 2026-11-02 | b | |\n| x | trailing row |\n\nAfter.\n`;
  const r = parse(text, PATH);
  assert.deepEqual(r.items.map((i) => i.code), ["D1", "D2"]);
  assert.equal(r.lines[r.tableEnd - 1], "| x | trailing row |");
  assert.equal(r.lines[r.tableEnd], "");
});

test("tableEnd is the line after the last row when the table ends the file", () => {
  const r = parse(fixture, PATH);
  assert.equal(r.tableEnd, r.items.at(-1).line + 1);
});

test("a Register with a table but no Items has no Items", () => {
  const r = parse(HEAD, PATH);
  assert.deepEqual(r.items, []);
});

test("registerPlace finds the ticket and repo from a path, and refuses other folders", () => {
  assert.deepEqual(registerPlace("C:/v/sample-repo/51234-sample-duplicate-check/decisions.md"), { ticket: "51234", repo: "sample-repo", folder: "51234-sample-duplicate-check" });
  assert.deepEqual(registerPlace("C:\\v\\sample-repo\\51234-sample-duplicate-check\\decisions.md"), { ticket: "51234", repo: "sample-repo", folder: "51234-sample-duplicate-check" });
  assert.equal(registerPlace("C:/v/sample-repo/notes/decisions.md"), null);
  assert.deepEqual(registerPlace("C:/v/sample-repo/73-decision-skill/decisions.md"), { ticket: "73", repo: "sample-repo", folder: "73-decision-skill" });
  assert.equal(registerPlace("C:/v/sample-repo/2026-11-16-dockr-plan/decisions.md"), null);
  assert.equal(registerPlace("C:/v/sample-repo/51234-Upper/decisions.md"), null);
});

test("a flat Root's Register takes its repo from front matter repo:, else none", () => {
  const path = "C:/dev/home-a/docs/12-other-short/decisions.md";
  assert.deepEqual(registerPlace(path, "flat"), { ticket: "12", repo: null, folder: "12-other-short" });
  assert.equal(parse("---\nticket: 12\nrepo: repo-b\n---\n" + HEAD.slice(HEAD.indexOf("#")), path, "flat").repo, "repo-b");
  assert.equal(parse(HEAD, path, "flat").repo, null);
  assert.equal(parse(HEAD, path).repo, "docs");
});

// Q44: one rule for a ticket folder, shared by the mod and the decision skill.
test("a ticket folder is 1 to 6 digits without a leading zero, then a hyphen; a date folder is not one", () => {
  const id = (name) => TICKET_FOLDER.exec(name)?.[1] ?? null;
  assert.equal(id("73-decision-skill"), "73");
  assert.equal(id("61-command-centr"), "61");
  assert.equal(id("7-x"), "7");
  assert.equal(id("51234-sample"), "51234");
  assert.equal(id("123456-x"), "123456");
  assert.equal(id("1234567-x"), null);
  assert.equal(id("073-x"), null);
  assert.equal(id("0-x"), null);
  assert.equal(id("2026-11-16-dockr-plan"), null);
  assert.equal(id("2026-11"), null);
  assert.equal(id("2026-11-x"), null);
  assert.equal(id("2026-abc"), "2026");
  assert.equal(id("73-Upper"), null);
  assert.equal(id("73-"), null);
  assert.equal(id("x73-y"), null);
  for (const ok of ["1", "73", "51234", "999999"]) assert.ok(TICKET_ID.test(ok), ok);
  for (const no of ["", "0", "073", "1234567", "7a", " 73"]) assert.ok(!TICKET_ID.test(no), no);
});

test("ticketOf finds the first path segment that is a ticket folder", () => {
  assert.equal(ticketOf("73-decision-skill"), "73");
  assert.equal(ticketOf("feature/73-x"), "73");
  assert.equal(ticketOf("/mnt/c/dev/r/.worktrees/73-decision-skill"), "73");
  assert.equal(ticketOf("C:\\v\\herdr-mods\\61-command-centr"), "61");
  assert.equal(ticketOf("/v/2026-11-16-dockr-plan/notes"), null);
  assert.equal(ticketOf("/v/2026-11/73-x"), "73");
  assert.equal(ticketOf("/v/073-x"), null);
  assert.equal(ticketOf("main"), null);
  assert.equal(ticketOf(null), null);
});

test("RF4: the date guard counts only months 01 to 12", () => {
  const id = (name) => TICKET_FOLDER.exec(name)?.[1] ?? null;
  assert.equal(id("5123-24-hour-clock"), "5123");
  assert.equal(id("2026-13-x"), "2026");
  assert.equal(id("2026-00-x"), "2026");
  assert.equal(id("2026-01-x"), null);
  assert.equal(id("2026-12"), null);
  assert.equal(TICKET_BRANCH.exec("5123-24-hour-clock")?.[1], "5123");
  assert.equal(TICKET_BRANCH.exec("2026-11-16-plan"), null);
});

test("RF1: pathTickets lists every ticket folder segment, in order", () => {
  assert.deepEqual(pathTickets("/work/1-active/repo/.worktrees/51234-x"), ["1", "51234"]);
  assert.deepEqual(pathTickets("C:/Users/u/10-19 Projects/app/.worktrees/51234-x"), ["10", "51234"]);
  assert.deepEqual(pathTickets("C:\\v\\2026-11\\73-x"), ["73"]);
  assert.deepEqual(pathTickets(null), []);
});

test("RF3, RF5: a branch names a ticket in any / segment, with any case after the hyphen", () => {
  assert.deepEqual(branchTickets("40999-Update-2"), ["40999"]);
  assert.deepEqual(branchTickets("feature/73-x"), ["73"]);
  assert.deepEqual(branchTickets("40123/14-sample-spike"), ["14"]);
  assert.deepEqual(branchTickets("51234-Fix/7-a"), ["51234", "7"]);
  for (const no of ["main", "073-x", "1234567-x", "2026-11-16-plan", "73-", "73-_x", "x73-y"]) assert.deepEqual(branchTickets(no), [], no);
});

// The lines of a and b that differ, as [index, old, new].
function changed(a, b) {
  const x = a.split("\n"), y = b.split("\n");
  assert.equal(x.length, y.length);
  return x.map((l, i) => [i, l, y[i]]).filter(([, l, m]) => l !== m);
}

test("setStatus on Q4 changes exactly one line, only its Status and Date cells", () => {
  const out = setStatus(fixture, "Q4", "settled", "2026-12-02");
  const diff = changed(fixture, out);
  assert.equal(diff.length, 1);
  assert.equal(diff[0][1], "| Q4 | open | 2026-11-23 | Is a pipe \\| allowed in display names, or is it rejected? | [[sample-findings#Messages\\|messages]] |");
  assert.equal(diff[0][2], "| Q4 | settled | 2026-12-02 | Is a pipe \\| allowed in display names, or is it rejected? | [[sample-findings#Messages\\|messages]] |");
  assert.equal(parse(out, PATH).items.find((i) => i.code === "Q4").status, "settled");
});

test("setStatus keeps a CRLF file CRLF, a missing final line ending missing, and the spaces around cells", () => {
  const crlf = fixture.replace(/\n/g, "\r\n");
  const out = setStatus(crlf, "Q4", "settled", "2026-12-02");
  assert.equal(out.split("\r\n").length, crlf.split("\r\n").length);
  assert.ok(!/[^\r]\n/.test(out));
  assert.equal(changed(crlf.replace(/\r\n/g, "\n"), out.replace(/\r\n/g, "\n")).length, 1);
  const tight = `${HEAD}|D1|  open  |2026-11-01|x|`;
  assert.equal(setStatus(tight, "D1", "settled", "2026-12-02"), `${HEAD}|D1|  settled  |2026-12-02|x|`);
});

test("setStatus reopens a settled Item and marks one superseded", () => {
  const out = setStatus(fixture, "D3", "open", "2026-12-02");
  assert.equal(parse(out, PATH).items.find((i) => i.code === "D3").status, "open");
  const sup = parse(setStatus(fixture, "Q1", "superseded by D11", "2026-12-02"), PATH).items.find((i) => i.code === "Q1");
  assert.equal(sup.status, "superseded");
  assert.equal(sup.by, "D11");
});

test("setStatus refuses a missing Code, an unreadable row and an unknown Status", () => {
  assert.throws(() => setStatus(fixture, "Q9", "settled", "2026-12-02"), /can't edit/);
  const bad = `${HEAD}| D1 | pending | 2026-11-01 | x | |\n`;
  assert.throws(() => setStatus(bad, "D1", "settled", "2026-12-02"), /can't edit/);
  assert.throws(() => setStatus(fixture, "Q4", "done", "2026-12-02"), /status/);
  assert.throws(() => setStatus(fixture, "Q4", "settled", "12/02"), /date/);
});

test("setStatus edits the readable row when a Code repeats, and leaves the duplicate alone", () => {
  const dup = `${HEAD}| D1 | open | 2026-11-01 | first | |\n| D1 | open | 2026-11-02 | again | |\n`;
  const diff = changed(dup, setStatus(dup, "D1", "settled", "2026-12-02"));
  assert.equal(diff.length, 1);
  assert.match(diff[0][2], /first/);
});

test("a failed re-read keeps the last good Items, marked with the error; a gone file drops the Register", () => {
  const good = { ...parse(fixture, PATH), text: fixture };
  const failed = { path: PATH, ticket: "51234", repo: "sample-repo", folder: "51234-sample-duplicate-check", error: "being used by another process" };
  const kept = keepGood(good, failed);
  assert.equal(kept.items.length, 16);
  assert.equal(kept.text, fixture);
  assert.equal(kept.error, undefined);
  assert.equal(kept.stale, "being used by another process");
  assert.equal(keepGood(good, null), null);
  assert.equal(keepGood(undefined, failed), failed);
  assert.equal(keepGood(failed, failed), failed);
  const next = { ...parse(fixture, PATH), text: fixture };
  assert.equal(keepGood(kept, next), next);
});

// The lines of `after` that are not in `before`, by position: the inserted line and where it went.
function inserted(before, after) {
  const a = before.split(/(?<=\n)/), b = after.split(/(?<=\n)/);
  assert.equal(b.length, a.length + 1, "exactly one line is added");
  const at = b.findIndex((l, i) => l !== a[i]);
  assert.deepEqual([...b.slice(0, at), ...b.slice(at + 1)], a, "no other line moves or changes");
  return { at, line: b[at] };
}

const Q5 = { code: "Q5", status: "open", date: "2026-12-02", text: "Should a pipe | stay?", evidence: "[[sample-spec#Further Notes]]" };

test("append adds one row after the table, at the end of the fixture", () => {
  const out = append(fixture, Q5);
  const { at, line } = inserted(fixture, out);
  assert.equal(line, "| Q5 | open | 2026-12-02 | Should a pipe \\| stay? | [[sample-spec#Further Notes]] |\n");
  assert.equal(at, parse(fixture, PATH).tableEnd);
  const q5 = parse(out, PATH).items.find((i) => i.code === "Q5");
  assert.equal(q5.ok, true);
  assert.equal(q5.text, "Should a pipe | stay?");
  assert.equal(q5.evidence, "[[sample-spec#Further Notes]]");
});

test("append puts the row after the table when prose follows it", () => {
  const text = fixture + "\n## Notes\nSome prose after the table.\n";
  const out = append(text, Q5);
  const { at } = inserted(text, out);
  assert.equal(at, parse(text, PATH).tableEnd);
  assert.equal(out.split("\n")[at + 1], "");
  assert.ok(out.endsWith("## Notes\nSome prose after the table.\n"));
});

test("append adds a line ending first when the file has none, and keeps CRLF", () => {
  const bare = fixture.replace(/\n$/, "");
  const out = append(bare, Q5);
  assert.ok(out.startsWith(bare + "\n| Q5 |"));
  assert.ok(out.endsWith("|\n"));
  assert.equal(out.split("\n").length, bare.split("\n").length + 2);
  const crlf = fixture.replace(/\n/g, "\r\n");
  const outCr = append(crlf, Q5);
  assert.ok(outCr.startsWith(crlf));
  assert.equal(outCr.slice(crlf.length), "| Q5 | open | 2026-12-02 | Should a pipe \\| stay? | [[sample-spec#Further Notes]] |\r\n");
  assert.equal(outCr.replace(/\r\n/g, "").includes("\n"), false);
  const bareCr = crlf.replace(/\r\n$/, "");
  assert.ok(append(bareCr, Q5).startsWith(bareCr + "\r\n| Q5 |"));
});

test("append keeps an empty Evidence cell and puts a sentence on one line", () => {
  const out = append(fixture, { ...Q5, text: "Two\nlines", evidence: "" });
  assert.match(out, /\| Q5 \| open \| 2026-12-02 \| Two lines \|  \|\n$/);
  assert.equal(parse(out, PATH).items.at(-1).ok, true);
});

test("nextCode is the highest number for the letter plus one, counting unreadable and superseded Codes", () => {
  const items = parse(fixture, PATH).items;
  assert.equal(nextCode(items, "Q"), "Q5");
  assert.equal(nextCode(items, "D"), "D11");
  assert.equal(nextCode(items, "O"), "O1");
  const text = fixture.replace("| Q2 | open |", "| Q2 | superseded by Q4 |") + "| Q7 | pending | 2026-12-02 | bad status | |\n| D12 | settled | 2026-12-02 | x |\n| D13 | settled | 2026-12-02 | superseded | | |\n";
  const more = parse(text, PATH).items;
  assert.equal(more.find((i) => i.code === "Q7").ok, false);
  assert.equal(nextCode(more, "Q"), "Q8");
  assert.equal(nextCode(more, "D"), "D14");
});

test("an unmatched [[ or backtick does not protect a later pipe", () => {
  assert.deepEqual(splitCells("| Q1 | open | 2026-12-02 | see [[note | [[sample-spec]] |"), ["Q1", "open", "2026-12-02", "see [[note", "[[sample-spec]]"]);
  assert.deepEqual(splitCells("| Q1 | open | 2026-12-02 | run `npm test | [[sample-spec]] |"), ["Q1", "open", "2026-12-02", "run `npm test", "[[sample-spec]]"]);
  const r = parse(`${HEAD}| D1 | settled | 2026-11-01 | run \`npm test first | [[sample-spec#Usage]] |\n`, PATH);
  assert.equal(r.items[0].ok, true);
  assert.equal(r.items[0].text, "run `npm test first");
  assert.equal(r.items[0].evidence, "[[sample-spec#Usage]]");
  assert.equal(setStatus(r.lines.join("\n"), "D1", "open", "2026-12-02").split("\n").at(-2), "| D1 | open | 2026-12-02 | run `npm test first | [[sample-spec#Usage]] |");
});

test("a written row reads back with the same cells, whatever the sentence holds", () => {
  const cases = [
    ["see [[note", "[[sample-spec]]"],
    ["run `npm test", "[[sample-spec]]"],
    ["run `npm test", "`x` and [[sample-spec]]"],
    ["a [[b [[c]] | d", "[[sample-spec#Usage\\|usage]]"],
    ["`a | b` and [[c|d]] and | e", ""],
    ["ends with [[", "`"],
  ];
  for (const [text, evidence] of cases) {
    const out = append(fixture, { ...Q5, text, evidence });
    const q5 = parse(out, PATH).items.find((i) => i.code === "Q5");
    assert.equal(q5.ok, true, text);
    assert.equal(q5.text, text.replace(/\\\|/g, "|"), text);
    assert.equal(splitCells(out.split("\n").at(-2)).length, 5, text);
  }
  assert.match(append(fixture, { ...Q5, text: "see [[note", evidence: "[[sample-spec]]" }), /\| see \\\[\[note \| \[\[sample-spec\]\] \|\n$/);
});

test("RF11: every [ that starts an unclosed [[ is escaped, so [[[ cannot pair across a cell pipe", () => {
  const out = append(fixture, { ...Q5, text: "matrix m[[[0]", evidence: "see a[0]]" });
  const row = out.split("\n").at(-2);
  assert.equal(row, "| Q5 | open | 2026-12-02 | matrix m\\[\\[[0] | see a[0]] |");
  const q5 = parse(out, PATH).items.find((i) => i.code === "Q5");
  assert.equal(q5.text, "matrix m[[[0]");
  assert.equal(q5.evidence, "see a[0]]");
  assert.equal(splitCells(row).length, 5);
});

test("RF14: a typed backslash before | ` [ or \\ reads back as typed", () => {
  for (const text of ["a \\` b", "a \\| b", "a \\[[b", "a \\\\| b", "C:\\dev\\x", "ends \\"]) {
    const out = append(fixture, { ...Q5, text, evidence: text });
    const q5 = parse(out, PATH).items.find((i) => i.code === "Q5");
    assert.equal(q5.text, text, text);
    assert.equal(q5.evidence, text, text);
    assert.equal(splitCells(out.split("\n").at(-2)).length, 5, text);
  }
  // Only a backslash before an escapable character is doubled: a Windows path stays as it is.
  assert.equal(append(fixture, { ...Q5, text: "C:\\dev\\x", evidence: "" }).split("\n").at(-2), "| Q5 | open | 2026-12-02 | C:\\dev\\x |  |");
  assert.equal(append(fixture, { ...Q5, text: "a \\` b", evidence: "" }).split("\n").at(-2), "| Q5 | open | 2026-12-02 | a \\\\\\` b |  |");
});

test("RF15: in Evidence, a typed \\| inside a closed [[…]] is the alias pipe and is written once", () => {
  for (const evidence of ["[[a\\|b]]", "[[a|b]]"]) {
    const out = append(fixture, { ...Q5, text: "x", evidence });
    const row = out.split("\n").at(-2);
    assert.equal(row, "| Q5 | open | 2026-12-02 | x | [[a\\|b]] |", evidence);
    const q5 = parse(out, PATH).items.find((i) => i.code === "Q5");
    assert.equal(q5.evidence, "[[a|b]]", evidence);
  }
  // The sentence keeps round 2: a typed \| reads back as typed.
  const text = parse(append(fixture, { ...Q5, text: "[[a\\|b]]", evidence: "" }), PATH).items.find((i) => i.code === "Q5").text;
  assert.equal(text, "[[a\\|b]]");
  // Outside a closed [[…]], and in a backtick span, a typed \| stays as typed.
  for (const evidence of ["a \\| b", "`[[a\\|b]]`", "\\[[a\\|b]]", "[[a\\|b"]) {
    const q5 = parse(append(fixture, { ...Q5, evidence }), PATH).items.find((i) => i.code === "Q5");
    assert.equal(q5.evidence, evidence, evidence);
  }
  assert.equal(aliasPipes("[[a\\|b]] and [[c\\|d]] \\| e"), "[[a|b]] and [[c|d]] \\| e");
});

// A seeded generator, so a failing case can be run again.
function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("property: any sentence and Evidence written with formatRow read back exactly, in 5 cells", () => {
  const SEED = 61, CASES = 10000, ABC = "|`[]\\ab ";
  const rand = mulberry32(SEED);
  const word = () => Array.from({ length: Math.floor(rand() * 13) }, () => ABC[Math.floor(rand() * ABC.length)]).join("");
  let aliases = 0;
  for (let n = 0; n < CASES; n++) {
    const text = word(), evidence = word();
    const row = formatRow({ code: "Q1", status: "open", date: "2026-12-02", text, evidence });
    const why = `case ${n} (seed ${SEED}): ${JSON.stringify({ text, evidence })} -> ${row}`;
    assert.equal(splitCells(row).length, 5, why);
    const item = parse(HEAD + row + "\n", PATH).items[0];
    assert.equal(item.ok, true, why);
    assert.equal(item.text, text.trim(), why);
    // RF15: Evidence reads back as typed, but for an alias pipe (\\| in a closed [[…]]) written once.
    const shown = aliasPipes(evidence.trim());
    if (shown !== evidence.trim()) aliases++;
    assert.equal(item.evidence, shown, why);
    // The shown Evidence written again (the n and x prefill) gives the same row.
    assert.equal(formatRow({ code: "Q1", status: "open", date: "2026-12-02", text: item.text, evidence: item.evidence }), row, why);
  }
  assert.ok(aliases > 0, "no case held an alias pipe");
});

test("append into a decisions.md with no table writes the header row and separator first", () => {
  const head = "---\nticket: 51234\ntype: decisions\n---\n# 51234 decisions\n";
  const out = append(head, Q5);
  assert.equal(out, head + "| Code | Status | Date | Decision and why | Evidence |\n|---|---|---|---|---|\n| Q5 | open | 2026-12-02 | Should a pipe \\| stay? | [[sample-spec#Further Notes]] |\n");
  assert.equal(parse(out, PATH).items[0].ok, true);
  assert.ok(append(head.replace(/\n$/, ""), Q5).startsWith(head + "| Code |"));
  assert.ok(append("Some prose.\n", Q5).startsWith("Some prose.\n\n| Code |"));
  assert.ok(append("", Q5).startsWith("| Code |"));
  assert.equal(append(head.replace(/\n/g, "\r\n"), Q5).replace(/\r\n/g, "").includes("\n"), false);
});
