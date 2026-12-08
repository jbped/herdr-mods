import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { line, targetPath, defaultTarget, targetGroups } from "../mods/command-centr/talk.js";
import { parse } from "../mods/command-centr/register.js";

const PATH = "C:/vault/sample-repo/51234-sample-duplicate-check/decisions.md";
const fixture = readFileSync(new URL("./fixture/vault/sample-repo/51234-sample-duplicate-check/decisions.md", import.meta.url), "utf8");
const q4 = parse(fixture, PATH).items.find((i) => i.code === "Q4");

test("the line is exactly the Code, the path and the text", () => {
  assert.equal(line("Q4", PATH, "check this"), `Q4 in ${PATH}#Q4: check this`);
});

test("the line has no part of the Item's sentence or Evidence", () => {
  const l = line(q4.code, PATH, "check this");
  assert.ok(q4.text.length > 10 && q4.evidence.length > 5);
  for (const part of [q4.text, q4.evidence, ...q4.text.split(/\s+/).filter((w) => w.length > 4)]) assert.ok(!l.includes(part), `"${part}" is in the line`);
});

test("an empty text drops the colon", () => {
  assert.equal(line("Q4", PATH, ""), `Q4 in ${PATH}#Q4`);
  assert.equal(line("Q4", PATH, "   "), `Q4 in ${PATH}#Q4`);
});

test("the line is one line", () => {
  assert.equal(line("Q4", PATH, " a\r\nb\nc "), `Q4 in ${PATH}#Q4: a b c`);
});

test("a drive path becomes /mnt/<drive>/ for a POSIX target", () => {
  assert.equal(targetPath(PATH, "/mnt/c/dev/x"), "/mnt/c/vault/sample-repo/51234-sample-duplicate-check/decisions.md");
  assert.equal(targetPath("D:\\v\\a\\decisions.md", "/home/j"), "/mnt/d/v/a/decisions.md");
});

test("the path stays as read for a Windows target or an unknown folder", () => {
  assert.equal(targetPath(PATH, "C:\\dev\\x"), PATH);
  assert.equal(targetPath(PATH, null), PATH);
  assert.equal(targetPath("/home/j/vault/decisions.md", "/home/j"), "/home/j/vault/decisions.md");
});

test("with no known folder, an agent on a Linux computer (WSL mode) gets the Linux path", () => {
  assert.equal(targetPath(PATH, null, true), "/mnt/c/vault/sample-repo/51234-sample-duplicate-check/decisions.md");
  assert.equal(targetPath(PATH, "", true), "/mnt/c/vault/sample-repo/51234-sample-duplicate-check/decisions.md");
  assert.equal(targetPath("/home/j/vault/decisions.md", null, true), "/home/j/vault/decisions.md");
  assert.equal(targetPath(PATH, "C:\\dev\\x", true), PATH);
});

const agent = (address, ticket, seq, focused = false) => ({ address, ticket, seq, focused });

test("the default target is the focused agent of the ticket", () => {
  const list = [agent("t1", "51234", 9), agent("t2", "51234", 3), agent("t3", null, 20)];
  assert.equal(defaultTarget(list, "51234", "t2"), "t2");
  assert.equal(defaultTarget([agent("t1", "51234", 9), agent("t2", "51234", 3, true)], "51234", null), "t2");
});

test("else the ticket's agent with the highest seq", () => {
  const list = [agent("t1", "51234", 4), agent("t2", "51234", 7), agent("t3", null, 20)];
  assert.equal(defaultTarget(list, "51234", "t3"), "t2");
});

test("else none", () => {
  assert.equal(defaultTarget([agent("t3", "77777", 20, true)], "51234", "t3"), null);
  assert.equal(defaultTarget([], "51234", null), null);
});

test("the agent list puts the ticket's agents first", () => {
  const g = targetGroups([agent("t3", null, 20), agent("t1", "51234", 4), agent("t2", "51234", 7)], "51234");
  assert.deepEqual(g.map((x) => [x.label, x.agents.map((a) => a.address)]), [["In 51234 spaces", ["t2", "t1"]], ["Other agents", ["t3"]]]);
  assert.deepEqual(targetGroups([agent("t3", null, 1)], "51234").map((x) => x.label), ["Other agents"]);
});

// 17 (#96): the agent list groups by the Item's Root and ticket. Agents' tickets come from spaceNames,
// as main.js's talkAgents gives them.
test("17: an agent in repo-a's outside worktree is in 51236's spaces; one on 51236 in another Root is not", async () => {
  const { spaceNames } = await import("../mods/command-centr/scope.js");
  const { parseRoots, pathKey } = await import("../mods/command-centr/roots.js");
  const FX = "C:/fx";
  const roots = parseRoots(readFileSync(new URL("./fixture/roots/roots.json", import.meta.url), "utf8").replaceAll("__DIR__", FX)).roots;
  const rel = "home-a/docs/51236-flat-ticket/decisions.md";
  const reg = { ...parse(readFileSync(new URL(`./fixture/roots/${rel}`, import.meta.url), "utf8"), `${FX}/${rel}`, "flat"), root: "home-a", layout: "flat" };
  const other = { ...reg, root: "home-b", path: `${FX}/home-b/docs/51236-x/decisions.md` };
  const regs = [reg, other];
  const tops = new Map([[pathKey(`${FX}/wt-a`), `${FX}/repo-a`]]);
  const spaces = { s1: { branch: "51236-x", folder: `${FX}/wt-a` }, s2: { branch: "51236-x", folder: `${FX}/home-b` } };
  const agents = [{ address: "a1", space: "s1", seq: 1 }, { address: "a2", space: "s2", seq: 2 }]
    .map((a) => ({ ...a, ticket: spaceNames(spaces[a.space], [], regs, reg, roots, tops) ? reg.ticket : null }));
  assert.deepEqual(targetGroups(agents, "51236").map((g) => [g.label, g.agents.map((a) => a.address)]),
    [["In 51236 spaces", ["a1"]], ["Other agents", ["a2"]]]);
});
