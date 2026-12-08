import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "../mods/command-centr/register.js";
import {
  ticketIn, spaceTicket, spaceNames, inFocus, sameFocus, initialState, cycleStatus, toggleScope, toggleType, clearFilters, filtered,
  view, cursorStart, stepTicket, headerCount, toggleUnseen, isFiltered,
  matches, setQuery, clearSearch, isSearched, spaceRoot, setRoots,
  pickSel, restoreFrom, reusable, rootAt, saveLands, asksGit, GIT_RETRY,
  spaceTie, tieLine, focusStep, noteOnRoots, walkLands, gitRetryIn,
} from "../mods/command-centr/scope.js";
import { parseRoots, pathKey } from "../mods/command-centr/roots.js";

const fixture = readFileSync(new URL("./fixture/vault/sample-repo/51234-sample-duplicate-check/decisions.md", import.meta.url), "utf8");
const A = parse(fixture, "C:/vault/sample-repo/51234-sample-duplicate-check/decisions.md");
const HEAD = "| Code | Status | Date | Decision and why | Evidence |\n|---|---|---|---|---|\n";
const B = parse(`${HEAD}| D1 | settled | 2026-11-01 | done | |\n| Q1 | open | 2026-11-02 | newer ticket question | |\n`, "C:/vault/other/60001-newer/decisions.md");
const C = parse(`${HEAD}| D1 | settled | 2026-11-01 | all settled | |\n`, "C:/vault/other/40001-older/decisions.md");
const known = [A, B, C].map(({ ticket, repo }) => ({ ticket, repo }));
// The focus a space gives when one Register has the id.
const F = (id) => ({ ticket: id, repo: null });
const at = (ticket, repo) => ({ ticket, repo });

const codes = (v) => v.items.map((r) => r.item.code);

test("the ticket comes from a branch or a worktree folder, and none from main", () => {
  assert.equal(ticketIn("51234-dup"), "51234");
  assert.equal(ticketIn("/mnt/c/dev/sample-repo/.worktrees/51234-sample-duplicate-check"), "51234");
  assert.equal(ticketIn("C:\\dev\\sample-repo\\.worktrees\\51234-sample-duplicate-check"), "51234");
  assert.equal(ticketIn("feature/51234-dup"), "51234");
  assert.equal(ticketIn("main"), null);
  assert.equal(ticketIn("release-2026-11"), null);
  assert.equal(ticketIn("x51234-dup"), null);
  assert.equal(ticketIn(null), null);
  assert.equal(ticketIn("73-decision-skill"), "73");
  assert.equal(ticketIn("/mnt/c/dev/herdr-mods/.worktrees/61-command-centr"), "61");
  assert.equal(ticketIn("/v/herdr-mods/2026-11-16-dockr-plan"), null);
  assert.equal(ticketIn("/v/2026-11"), null);
  assert.equal(ticketIn("/v/1234567-x"), null);
  assert.equal(ticketIn("/v/073-x"), null);
});

test("a space's ticket: branch, then folder, then pane folders, counting only ids with a Register", () => {
  assert.deepEqual(spaceTicket({ branch: "51234-dup", folder: "/x/60001-newer" }, [], known), at("51234", "sample-repo"));
  assert.deepEqual(spaceTicket({ branch: "99999-none", folder: "/x/60001-newer" }, [], known), at("60001", "other"));
  assert.deepEqual(spaceTicket({ branch: "main", folder: "/home/me" }, ["/x/.worktrees/40001-older"], known), at("40001", "other"));
  assert.equal(spaceTicket({ branch: "main", folder: "/home/me" }, ["/x/12345-unknown"], known), null);
  assert.equal(spaceTicket(null, [], known), null);
  assert.deepEqual(spaceTicket({ branch: "73-decision-skill", folder: "/dev/herdr-mods" }, [], [at("73", "herdr-mods")]), at("73", "herdr-mods"));
});

test("a space folder names the ticket whatever path form it and the vault have (WSL mode)", () => {
  for (const vault of ["C:/Users/me/vault", "/mnt/c/Users/me/vault", "/home/me/vault", "//wsl.localhost/Ubuntu/home/me/vault"]) {
    const reg = parse(fixture, `${vault}/sample-repo/51234-sample-duplicate-check/decisions.md`);
    const ids = [{ ticket: reg.ticket, repo: reg.repo }];
    for (const folder of ["/mnt/c/dev/sample-repo/.worktrees/51234-sample-duplicate-check", "/home/me/dev/sample-repo/51234-sample-duplicate-check",
      "C:\\dev\\sample-repo\\.worktrees\\51234-sample-duplicate-check"]) {
      assert.deepEqual(spaceTicket({ branch: null, folder }, [], ids), at("51234", "sample-repo"), `${vault} ${folder}`);
      assert.deepEqual(spaceTicket({ branch: null, folder: "/home/me" }, [folder], ids), at("51234", "sample-repo"), `${vault} pane ${folder}`);
    }
  }
});

test("default scope: This ticket at All when the space names a ticket, else All tickets at Open", () => {
  const s1 = initialState("51234");
  assert.equal(s1.scope, "ticket");
  assert.equal(filtered(s1).status, "all");
  const s2 = initialState(null);
  assert.equal(s2.scope, "all");
  assert.equal(filtered(s2).status, "open");
});

test("This ticket shows all 16 Items, and the open filter shows 5 of 16", () => {
  let s = initialState("51234");
  const v = view([A, B, C], s, F("51234"));
  assert.equal(v.items.length, 16);
  assert.equal(v.total, 16);
  s = cycleStatus(s);
  assert.equal(filtered(s).status, "open");
  const open = view([A, B, C], s, F("51234"));
  assert.equal(open.items.length, 5);
  assert.equal(open.total, 16);
  assert.deepEqual(codes(open), ["Q1", "Q2", "Q3", "Q4", "R1"]);
});

test("Items are ordered Questions, Risks, Options, Decisions, Findings, then by number", () => {
  const v = view([A], initialState("51234"), F("51234"));
  assert.deepEqual(codes(v), ["Q1", "Q2", "Q3", "Q4", "R1", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "F1"]);
  const heads = v.rows.filter((r) => r.kind === "type").map((r) => r.label);
  assert.deepEqual(heads, ["Questions 4", "Risks 1", "Decisions 10", "Findings 1"]);
  assert.equal(v.rows.some((r) => r.kind === "ticket"), false);
});

test("All tickets lists tickets newest id first and only those with an open Item", () => {
  const v = view([C, A, B], initialState(null), null);
  const tickets = v.rows.filter((r) => r.kind === "ticket").map((r) => [r.ticket, r.open]);
  assert.deepEqual(tickets, [["60001", 1], ["51234", 5]]);
  assert.deepEqual(codes(v), ["Q1", "Q1", "Q2", "Q3", "Q4", "R1"]);
});

test("the Status filter is kept per scope", () => {
  let s = initialState("51234");                  // This ticket at All
  s = toggleScope(s, F("51234"));                    // All tickets at Open
  assert.equal(filtered(s).status, "open");
  s = cycleStatus(s);                             // All tickets at Settled
  s = toggleScope(s, F("51234"));                    // back: This ticket still at All
  assert.equal(filtered(s).status, "all");
  s = toggleScope(s, F("51234"));
  assert.equal(filtered(s).status, "settled");
  assert.deepEqual(["all", "open", "settled", "superseded", "all"].reduce((acc, _x, i) => {
    let t = initialState("1"); for (let n = 0; n < i; n++) t = cycleStatus(t); acc.push(filtered(t).status); return acc;
  }, []), ["all", "open", "settled", "superseded", "all"]);
});

test("scope does not change when the space names no ticket", () => {
  const s = initialState(null);
  assert.equal(toggleScope(s, null), s);
});

test("type toggles hide and show a type", () => {
  let s = toggleType(initialState("51234"), "D");
  assert.deepEqual(codes(view([A], s, F("51234"))), ["Q1", "Q2", "Q3", "Q4", "R1", "F1"]);
  s = toggleType(s, "D");
  assert.equal(view([A], s, F("51234")).items.length, 16);
});

test("header counts open Items in scope, whatever the filters", () => {
  assert.equal(headerCount([A, B, C], initialState("51234"), F("51234")).open, 5);
  assert.equal(headerCount([A, B, C], toggleType(cycleStatus(initialState("51234")), "Q"), F("51234")).open, 5);
  assert.equal(headerCount([A, B, C], initialState(null), null).open, 6);
});

test("the cursor starts on Q1, else the first open R, else the first open Item, else the first", () => {
  assert.equal(cursorStart(view([A], initialState("51234"), F("51234")), F("51234")).split("|")[1], "Q1");
  const noQ = parse(`${HEAD}| D1 | settled | 2026-11-01 | a | |\n| O1 | open | 2026-11-01 | b | |\n| R2 | open | 2026-11-01 | c | |\n`, "C:/v/r/70001-x/decisions.md");
  assert.equal(cursorStart(view([noQ], initialState("70001"), F("70001")), F("70001")).split("|")[1], "R2");
  const noQR = parse(`${HEAD}| D1 | settled | 2026-11-01 | a | |\n| O1 | open | 2026-11-01 | b | |\n`, "C:/v/r/70001-x/decisions.md");
  assert.equal(cursorStart(view([noQR], initialState("70001"), F("70001")), F("70001")).split("|")[1], "O1");
  assert.equal(cursorStart(view([C], initialState("40001"), F("40001")), F("40001")).split("|")[1], "D1");
  assert.equal(cursorStart(view([], initialState(null), null), null), null);
});

test("[ and ] step between ticket headings", () => {
  const v = view([A, B], cycleStatus(cycleStatus(cycleStatus(initialState(null)))), null); // All
  const first = v.items[0].key;
  const next = stepTicket(v, first, 1);
  assert.equal(v.items.find((r) => r.key === next).reg, A);
  assert.equal(stepTicket(v, next, 1), next);
  assert.equal(stepTicket(v, next, -1), first);
});

test("a folded ticket keeps its heading and hides its rows", () => {
  const v = view([A, B], initialState(null), null, new Set([A.path]));
  assert.equal(v.rows.filter((r) => r.kind === "ticket").length, 2);
  assert.deepEqual(codes(v), ["Q1"]);
});

test("filtered lists say why they are empty", () => {
  let s = cycleStatus(cycleStatus(cycleStatus(initialState("40001")))); // superseded
  assert.equal(view([C], s, F("40001")).empty, "Nothing superseded. Press f to show all.");
  s = cycleStatus(initialState("40001"));
  assert.equal(view([C], s, F("40001")).empty, "Nothing open. Press f to show all.");
  s = toggleType(initialState("40001"), "D");
  assert.equal(view([C], s, F("40001")).empty, "No questions, risks, options or findings here. Press escape to show every type.");
  s = toggleType(cycleStatus(initialState("40001")), "Q");
  assert.equal(view([C], s, F("40001")).empty, "Nothing open. Press escape to clear the filters.");
  assert.equal(view([parse(HEAD, "C:/v/r/40001-older/decisions.md")], initialState("40001"), F("40001")).empty, "No Items in 40001 yet.");
  assert.equal(view([], initialState(null), null).empty, "No decisions.md in the vault yet. Agents create one with the decision skill.");
  assert.equal(view([C], initialState(null), null).empty, "Nothing open. Press f to show all.");
  assert.equal(view([A], initialState("51234"), F("51234")).empty, null);
});

test("RF16: in All tickets the empty-line hints say Escape returns to open Items", () => {
  // C holds only settled and superseded Items, so its open view is empty.
  const back = "Press Escape to return to open Items.";
  let s = toggleType(cycleStatus(initialState(null)), "D"); // All tickets, settled, D hidden
  assert.equal(view([C], s, null).empty, `Nothing settled. ${back}`);
  s = toggleType(cycleStatus(cycleStatus(cycleStatus(initialState(null)))), "D"); // status all, D hidden
  assert.equal(s.status.all, "all");
  assert.equal(view([C], s, null).empty, `No questions, risks, options or findings here. ${back}`);
  // After Escape the line says what is shown, and points to f.
  assert.equal(view([C], clearFilters(s), null).empty, "Nothing open. Press f to show all.");
});

test("escape clears the Status filter and the type toggles of the scope", () => {
  const s = clearFilters(toggleType(cycleStatus(initialState("51234")), "D"));
  assert.equal(filtered(s).status, "all");
  assert.deepEqual(filtered(s).hidden, []);
});

test("RF5: escape returns the filters to the scope's default, and the default view is not filtered", () => {
  // This ticket: All. All tickets: Open.
  const ticket = initialState("51234");
  assert.equal(isFiltered(ticket), false);
  assert.equal(isFiltered(cycleStatus(ticket)), true);
  assert.equal(filtered(clearFilters(cycleStatus(ticket))).status, "all");
  const all = initialState(null);
  assert.equal(filtered(all).status, "open");
  assert.equal(isFiltered(all), false); // Escape on the default All tickets view closes at once
  assert.equal(isFiltered(toggleScope(ticket, F("51234"))), false);
  const busy = toggleUnseen(toggleType(cycleStatus(all), "D")); // settled, D hidden, unseen only
  assert.equal(isFiltered(busy), true);
  const back = clearFilters(busy);
  assert.deepEqual([filtered(back).status, filtered(back).hidden, filtered(back).unseen], ["open", [], false]);
  assert.equal(isFiltered(back), false);
  assert.equal(isFiltered(cycleStatus(cycleStatus(cycleStatus(all)))), true); // All tickets at All is not its default
});

test("unreadable rows show under every Status filter, dimmed by the view", () => {
  const bad = parse(`${HEAD}| Q1 | pending | 2026-11-01 | bad | |\n| D1 | settled | 2026-11-01 | ok | |\n`, "C:/v/r/70002-y/decisions.md");
  const open = view([bad], cycleStatus(initialState("70002")), F("70002"));
  assert.deepEqual(codes(open), ["Q1"]);
  assert.equal(open.items[0].item.ok, false);
});

// Q2 and D3 of A, and Q1 of B, are unseen in these tests.
const UNSEEN = new Set([`${A.path}|Q2`, `${A.path}|D3`, `${B.path}|Q1`]);
const unseen = (reg, item) => UNSEEN.has(`${reg.path}|${item.code}`);

test("u shows only unseen Items, kept per scope like f", () => {
  let s = toggleUnseen(initialState("51234"));
  assert.deepEqual(codes(view([A, B], s, F("51234"), new Set(), unseen)), ["Q2", "D3"]);
  assert.equal(filtered(s).unseen, true);
  assert.equal(isFiltered(s), true);
  s = toggleScope(s, F("51234"));
  assert.equal(filtered(s).unseen, false);
  assert.deepEqual(codes(view([A, B], toggleUnseen(s), F("51234"), new Set(), unseen)), ["Q1", "Q2"]); // newest ticket first, at Open
  s = toggleScope(s, F("51234"));
  assert.equal(filtered(clearFilters(s)).unseen, false);
  assert.equal(view([A], toggleUnseen(initialState("51234")), F("51234")).items.length, 0); // no predicate: nothing is unseen
});

test("u with nothing unseen says so", () => {
  const s = toggleUnseen(initialState("51234"));
  assert.equal(view([A], s, F("51234"), new Set(), () => false).empty, "Nothing unseen. Press u to show all.");
});

test("the header counts unseen open questions and risks in scope", () => {
  assert.deepEqual(headerCount([A, B, C], initialState("51234"), F("51234"), unseen), { open: 5, unseen: 1 });
  assert.deepEqual(headerCount([A, B, C], initialState(null), null, unseen), { open: 6, unseen: 2 });
  assert.deepEqual(headerCount([A, B, C], initialState(null), null), { open: 6, unseen: 0 });
});

const item = (code) => A.items.find((i) => i.code === code);

test("search matches the Code, the sentence or the Evidence, without case", () => {
  assert.equal(matches(item("Q2"), "q2"), true);
  assert.equal(matches(item("Q2"), "ARCHIVED"), true);
  assert.equal(matches(item("Q2"), "observations"), true);
  assert.equal(matches(item("Q2"), "sample-findings"), true);
  assert.equal(matches(item("Q2"), "messages"), false);
});

test("search needs every word to match, in any of the three cells", () => {
  assert.equal(matches(item("Q2"), "archived observations"), true);
  assert.equal(matches(item("Q2"), "  Archived   Q2 "), true);
  assert.equal(matches(item("Q2"), "archived messages"), false);
});

test("an empty or blank query matches every Item", () => {
  for (const q of ["", "   ", undefined, null]) assert.equal(matches(item("D1"), q), true);
});

test("search keeps unreadable rows findable by their Code and line", () => {
  const bad = parse(`${HEAD}| Q1 | pending | 2026-11-01 | blurry row | |\n`, "C:/v/r/70002-y/decisions.md").items[0];
  assert.equal(bad.ok, false);
  assert.equal(matches(bad, "q1 blurry"), true);
  assert.equal(matches(bad, "sharp"), false);
});

test("search is a filter per scope that narrows the list and says when nothing matches", () => {
  let s = setQuery(initialState("51234"), "messages");
  assert.deepEqual(codes(view([A, B], s, F("51234"))), ["Q3", "Q4", "D4", "D6"]);
  assert.equal(isSearched(s), true);
  assert.equal(isFiltered(s), false); // escape clears the search before the filters
  s = toggleScope(s, F("51234"));
  assert.equal(isSearched(s), false);
  assert.deepEqual(codes(view([A, B], s, F("51234"))), ["Q1", "Q1", "Q2", "Q3", "Q4", "R1"]);
  s = toggleScope(s, F("51234"));
  assert.equal(filtered(s).query, "messages");
  assert.equal(isSearched(clearSearch(s)), false);
  s = setQuery(initialState("51234"), "zebra");
  assert.equal(view([A], s, F("51234")).empty, 'Nothing matches "zebra". Press Escape to clear.');
  s = setQuery(initialState(null), "zebra");
  assert.equal(view([A, B], s, null).empty, 'Nothing matches "zebra". Press Escape to clear.');
});

test("RF12: a problem heading does not hide the other Registers' empty line", () => {
  const big = { path: "C:/vault/other/70001-big/decisions.md", ticket: "70001", repo: "other", folder: "70001-big", error: "decisions.md is over 1 MiB. Command Centr reads up to 1 MiB." };
  const zzz = setQuery(initialState(null), "zzz");
  const v = view([A, big], zzz, null);
  assert.deepEqual(v.rows.map((r) => r.problem), [big.error]);
  assert.equal(v.empty, 'Nothing matches "zzz". Press Escape to clear.');
  assert.equal(view([A, big], toggleUnseen(initialState(null)), null, new Set(), () => false).empty, "Nothing unseen. Press u to show all.");
  assert.equal(view([C, big], initialState(null), null).empty, "Nothing open. Press f to show all.");
  // A folded heading is shown, so no empty line.
  assert.equal(view([A, big], initialState(null), null, new Set([A.path])).empty, null);
});

test("a Register that cannot be read shows its ticket heading with the problem, never an empty line", () => {
  const big = { path: "C:/vault/other/70001-big/decisions.md", ticket: "70001", repo: "other", folder: "70001-big", error: "decisions.md is over 1 MiB. Command Centr reads up to 1 MiB." };
  const locked = { path: "C:/vault/other/70002-locked/decisions.md", ticket: "70002", repo: "other", folder: "70002-locked", error: "being used by another process" };
  for (const [reg, line] of [[big, big.error], [locked, "Cannot read decisions.md: being used by another process"]]) {
    for (const regs of [[reg], [A, reg]]) {
      const v = view(regs, initialState(reg.ticket), F(reg.ticket));
      assert.equal(v.empty, null);
      assert.deepEqual(v.rows.map((r) => [r.kind, r.ticket, r.problem]), [["ticket", reg.ticket, line]]);
      assert.deepEqual(v.items, []);
    }
    const all = view([A, reg], initialState(null), null);
    assert.equal(all.empty, null);
    assert.deepEqual(all.rows.filter((r) => r.kind === "ticket").map((r) => [r.ticket, r.problem]), [[reg.ticket, line], ["51234", null]]);
    assert.equal(all.items.length, 5);
    assert.deepEqual(headerCount([A, reg], initialState(null), null), { open: 5, unseen: 0 });
  }
});

// --- RF1, RF2: every ticket id in the space is a candidate, matched by id and repo. ---

test("RF1: a numbered folder above the ticket folder does not hide the ticket", () => {
  const regs = [at("51234", "repo")];
  assert.deepEqual(spaceTicket({ branch: "main", folder: "/work/1-active/repo/.worktrees/51234-x" }, [], regs), at("51234", "repo"));
  assert.deepEqual(spaceTicket({ branch: "main", folder: "C:/Users/u/10-19 Projects/app/.worktrees/51234-x" }, [], [at("51234", "app")]), at("51234", "app"));
  // A short id with a Register in the space's repo still wins when it comes first.
  assert.deepEqual(spaceTicket({ branch: "main", folder: "/work/1-active/repo" }, [], [at("1", "repo"), at("51234", "repo")]), at("1", "repo"));
});

test("RF2: an id of 1 to 3 digits matches only a Register in the space's repo", () => {
  const regs = [at("14", "herdr-mods"), at("40123", "other-app")];
  const branch = "40123/14-sample-spike";
  // A space of another repo: 14 has no Register there. A bare "40123" segment is not a ticket segment.
  assert.equal(spaceTicket({ branch, folder: "/mnt/c/dev/other-app" }, [], regs), null);
  // Its worktree folder still names 40123.
  assert.deepEqual(spaceTicket({ branch, folder: "/mnt/c/dev/other-app/.worktrees/40123-sample" }, [], regs), at("40123", "other-app"));
  // A herdr-mods space: 14 matches by repo, in its folder or a pane folder.
  assert.deepEqual(spaceTicket({ branch: "14-x", folder: "/mnt/c/dev/herdr-mods/.worktrees/x" }, [], regs), at("14", "herdr-mods"));
  assert.deepEqual(spaceTicket({ branch: "14-x", folder: "/home/me" }, ["C:\\dev\\herdr-mods"], regs), at("14", "herdr-mods"));
  // The branch alone does not name the repo.
  assert.equal(spaceTicket({ branch: "herdr-mods/14-x", folder: "/home/me" }, [], [at("14", "herdr-mods")]), null);
});

test("RF2: two repos sharing a short id each match only their own space", () => {
  const regs = [at("7", "alpha"), at("7", "beta")];
  assert.deepEqual(spaceTicket({ branch: "7-x", folder: "/dev/alpha/.worktrees/7-x" }, [], regs), at("7", "alpha"));
  assert.deepEqual(spaceTicket({ branch: "7-x", folder: "/dev/beta" }, [], regs), at("7", "beta"));
  assert.equal(spaceTicket({ branch: "7-x", folder: "/dev/gamma" }, [], regs), null);
  // This ticket lists only the matched repo's Register.
  const a = parse(`${HEAD}| Q1 | open | 2026-11-02 | alpha? | |\n`, "C:/v/alpha/7-x/decisions.md");
  const b = parse(`${HEAD}| Q1 | open | 2026-11-02 | beta? | |\n`, "C:/v/beta/7-y/decisions.md");
  const focus = spaceTicket({ branch: "7-x", folder: "/dev/beta" }, [], [a, b]);
  assert.deepEqual(view([a, b], initialState(focus), focus).items.map((r) => r.item.text), ["beta?"]);
  assert.equal(headerCount([a, b], initialState(focus), focus).open, 1);
});

test("RF2: an id of 4 to 6 digits matches its one Register in any repo, and the repo breaks a tie", () => {
  assert.deepEqual(spaceTicket({ branch: "51234-x", folder: "/dev/elsewhere" }, [], [at("51234", "sample-repo")]), at("51234", "sample-repo"));
  const two = [at("51234", "alpha"), at("51234", "beta")];
  assert.deepEqual(spaceTicket({ branch: "51234-x", folder: "/dev/beta" }, [], two), at("51234", "beta"));
  // No repo breaks the tie: both, as before.
  const both = spaceTicket({ branch: "51234-x", folder: "/dev/elsewhere" }, [], two);
  assert.deepEqual(both, at("51234", null));
  assert.equal(inFocus(two[0], both) && inFocus(two[1], both), true);
});

test("RF5: each / segment of the branch is tested, in order, with any case after the hyphen", () => {
  const regs = [at("73", "r"), at("40999", "r")];
  assert.deepEqual(spaceTicket({ branch: "feature/73-x", folder: "/dev/r" }, [], regs), at("73", "r"));
  assert.deepEqual(spaceTicket({ branch: "40999-Update-2", folder: "/dev/r" }, [], regs), at("40999", "r"));
});

test("sameFocus compares id and repo", () => {
  assert.equal(sameFocus(null, undefined), true);
  assert.equal(sameFocus(at("7", "a"), at("7", "a")), true);
  assert.equal(sameFocus(at("7", "a"), at("7", "b")), false);
  assert.equal(sameFocus(at("7", "a"), null), false);
});

// --- RF7: the space's repo is the deepest folder segment named like a repo; RF8: Talk uses the same focus. ---

test("RF7: a parent folder named like a repo folder is not the space's repo", () => {
  // Two repos hold the id: the deeper segment, the space's own folder, wins over its parent.
  const two = [at("51234", "work-server"), at("51234", "work")];
  assert.deepEqual(spaceTicket({ branch: "51234-x", folder: "/mnt/c/dev/work/work-server" }, [], two), at("51234", "work-server"));
  assert.deepEqual(spaceTicket({ branch: "51234-x", folder: "/mnt/c/dev/work" }, [], two), at("51234", "work"));
  // A short id in the parent's repo folder does not match a space of the deeper repo.
  const regs = [at("12", "dev"), at("60001", "work-server")];
  assert.equal(spaceTicket({ branch: "12-x", folder: "/mnt/c/dev/work/work-server" }, [], regs), null);
  assert.equal(spaceTicket({ branch: "12-x", folder: "/mnt/c/dev/work/work-server/.worktrees/12-x" }, [], regs), null);
  // Each folder of the space has its own repo: a pane in the parent's repo still counts.
  assert.deepEqual(spaceTicket({ branch: "12-x", folder: "/mnt/c/dev/work/work-server" }, ["/mnt/c/dev"], regs), at("12", "dev"));
});

test("RF8: Talk counts a space as the Item's ticket only when its focus takes the Item's Register", () => {
  const regs = [at("51234", "alpha"), at("51234", "beta"), at("7", "alpha")];
  const beta = { branch: "51234-x", folder: "/dev/beta" };
  assert.equal(spaceNames(beta, [], regs, regs[1]), true);
  assert.equal(spaceNames(beta, [], regs, regs[0]), false);
  // No repo breaks the tie: the focus takes both, as This ticket does.
  const elsewhere = { branch: "51234-x", folder: "/dev/gamma" };
  assert.equal(spaceNames(elsewhere, [], regs, regs[0]) && spaceNames(elsewhere, [], regs, regs[1]), true);
  // A space whose first ticket is another one does not name this Item's.
  assert.equal(spaceNames({ branch: "7-x/51234-x", folder: "/dev/alpha" }, [], regs, regs[0]), false);
  assert.equal(spaceNames(null, [], regs, regs[0]), false);
});

// --- 18, Global part (#95): every Root in one list. ---
const inRoot = (reg, root) => ({ ...reg, root });
const HOME = (ticket, slug, text) => parse(`${HEAD}| Q1 | open | 2026-11-02 | ${text} | |\n`, `C:/home/docs/${ticket}-${slug}/decisions.md`, "flat");

test("18 Global: with two or more Roots each ticket heading names its Root; with one it does not", () => {
  const regs = [inRoot(B, "vault"), inRoot(HOME("51236", "flat-ticket", "home question"), "home-a")];
  const s = initialState(null);
  const two = view(regs, s, null, new Set(), undefined, { roots: 2 });
  assert.deepEqual(two.rows.filter((r) => r.kind === "ticket").map((r) => [r.ticket, r.chip]), [["60001", "vault"], ["51236", "home-a"]]);
  const one = view(regs, s, null, new Set(), undefined, { roots: 1 });
  assert.deepEqual(one.rows.filter((r) => r.kind === "ticket").map((r) => r.chip), [null, null]);
  assert.deepEqual(view(regs, s, null).rows.filter((r) => r.kind === "ticket").map((r) => r.chip), [null, null]);
});

test("18 Global: one id in two Roots is two headings, ordered by id, then Root name", () => {
  const regs = [
    inRoot(HOME("12", "other-short", "b's twelve"), "home-b"),
    inRoot(parse(`${HEAD}| Q1 | open | 2026-11-02 | vault twelve | |\n`, "C:/v/docs/sample-repo/12-short-id/decisions.md"), "vault"),
    inRoot(HOME("12", "other-short", "a's twelve"), "home-a"),
    inRoot(B, "vault"),
  ].map((r, n) => ({ ...r, path: `${r.path}#${n}` }));
  const v = view(regs, initialState(null), null, new Set(), undefined, { roots: 3 });
  assert.deepEqual(v.rows.filter((r) => r.kind === "ticket").map((r) => `${r.ticket} ${r.chip}`), ["60001 vault", "12 home-a", "12 home-b", "12 vault"]);
  assert.deepEqual(v.items.map((r) => r.item.text), ["newer ticket question", "a's twelve", "b's twelve", "vault twelve"]);
});

test("18 Global: a focus with a Root takes only that Root's Register; one without a Root takes every Root's", () => {
  const a = inRoot(HOME("51236", "x", "a"), "home-a"), b = inRoot({ ...HOME("51236", "x", "b"), path: "C:/b/docs/51236-x/decisions.md" }, "home-b");
  assert.equal(inFocus(a, { root: "home-a", ticket: "51236", repo: null }), true);
  assert.equal(inFocus(b, { root: "home-a", ticket: "51236", repo: null }), false);
  assert.equal(inFocus(b, { ticket: "51236", repo: null }), true);
  assert.equal(sameFocus({ root: "home-a", ticket: "1", repo: null }, { root: "home-b", ticket: "1", repo: null }), false);
  assert.equal(sameFocus({ root: "home-a", ticket: "1", repo: null }, { root: "home-a", ticket: "1", repo: null }), true);
  assert.equal(sameFocus({ ticket: "1", repo: "r" }, { ticket: "1", repo: "r" }), true);
});

test("18 Global: when every Root is missing the list says so, and an empty set of Roots says no Register", () => {
  const all = view([], initialState(null), null, new Set(), undefined, { roots: 3, missing: 3 });
  assert.equal(all.empty, "None of your Roots can be read. Press , to check them.");
  assert.equal(all.blank, true);
  const some = view([], initialState(null), null, new Set(), undefined, { roots: 3, missing: 1 });
  assert.equal(some.empty, "No decisions.md in any Root yet. Agents create one with the decision skill.");
  assert.equal(some.blank, false);
  assert.equal(view([], initialState(null), null).empty, "No decisions.md in the vault yet. Agents create one with the decision skill.");
});

// --- 16 to 18 (#96): the space's Root, Focused and Global. The roots fixture, read in place of a temp
// copy at C:/fx: a pure test needs no git, so the worktree's main checkout comes in commonTops. ---
const FX = "C:/fx";
const fxRoots = (text = readFileSync(new URL("./fixture/roots/roots.json", import.meta.url), "utf8")) =>
  parseRoots(text.replaceAll("__DIR__", FX)).roots;
const ROOTS16 = fxRoots();
const fxReg = (rel, root, layout = "flat") => ({ ...parse(readFileSync(new URL(`./fixture/roots/${rel}`, import.meta.url), "utf8"), `${FX}/${rel}`, layout), root, layout });
const REGS16 = [
  fxReg("home-a/docs/51236-flat-ticket/decisions.md", "home-a"),
  fxReg("home-a/docs/12-other-short/decisions.md", "home-a"),
  fxReg("home-b/docs/51237-b-ticket/decisions.md", "home-b"),
  fxReg("vault/docs/sample-repo/12-short-id/decisions.md", "vault", "repo"),
  { ...parse(fixture, `${FX}/vault/docs/sample-repo/51234-sample-duplicate-check/decisions.md`), root: "vault", layout: "repo" },
];
// The worktree of repo-a placed outside it, as the fixture's setup makes it.
const TOPS = new Map([[pathKey(`${FX}/wt-a`), `${FX}/repo-a`]]);

test("16: a space in repo-a's outside worktree on 51236-x focuses home-a's 51236", () => {
  const space = { branch: "51236-x", folder: `${FX}/wt-a` };
  assert.deepEqual(spaceTicket(space, [], REGS16, ROOTS16, TOPS), { root: "home-a", ticket: "51236", repo: "repo-a" });
  assert.equal(spaceRoot(space, [], ROOTS16, TOPS).root.name, "home-a");
  assert.equal(spaceRoot(space, [], ROOTS16, TOPS).step, 2);
  // Until git answers, prefix matching alone decides: the outside worktree is in no Root.
  assert.equal(spaceRoot(space, [], ROOTS16), null);
});

test("16: a space in repo-c on 51236-x focuses home-a's 51236 through step 3", () => {
  const space = { branch: "51236-x", folder: `${FX}/repo-c` };
  assert.equal(spaceRoot(space, [], ROOTS16).root.name, "home-b");
  assert.deepEqual(spaceTicket(space, [], REGS16, ROOTS16), { root: "home-a", ticket: "51236", repo: "repo-a" });
});

test("16: a space in no repo on 51234-x focuses the vault's 51234", () => {
  const space = { branch: "51234-x", folder: "C:/scratch" };
  assert.equal(spaceRoot(space, [], ROOTS16), null);
  assert.deepEqual(spaceTicket(space, [], REGS16, ROOTS16), { root: "vault", ticket: "51234", repo: "sample-repo" });
});

test("16: a space on another Machine maps to the Fallback root", () => {
  const space = { branch: "51236-x", folder: `${FX}/repo-a`, machine: "box" };
  assert.equal(spaceRoot(space, [], ROOTS16), null);
  // 51236 is a long id in one Home root: step 3 still finds it.
  assert.deepEqual(spaceTicket(space, [], REGS16, ROOTS16), { root: "home-a", ticket: "51236", repo: "repo-a" });
});

test("16: a repo two Home roots cover is in no Root, and step 3 never takes a short id", () => {
  const space = { branch: "12-x", folder: `${FX}/repo-b` };
  assert.equal(spaceRoot(space, [], ROOTS16), null);
  assert.equal(spaceTicket(space, [], REGS16, ROOTS16), null);
});

test("16: a long id in two Home roots is not step 3's; the Fallback root's comes next", () => {
  const twice = [...REGS16, { ...REGS16[0], root: "home-b", path: `${FX}/home-b/docs/51236-x/decisions.md` }];
  assert.equal(spaceTicket({ branch: "51236-x", folder: "C:/scratch" }, [], twice, ROOTS16), null);
});

test("16: a flat Register with no repo: takes a short id as the one folder with it", () => {
  const bare = { ...REGS16[1], repo: null };
  const space = { branch: "12-x", folder: `${FX}/repo-a` };
  assert.deepEqual(spaceTicket(space, [], [bare], ROOTS16), { root: "home-a", ticket: "12", repo: null });
  assert.equal(spaceTicket(space, [], [bare, { ...bare, path: "C:/fx/home-a/docs/12-two/decisions.md" }], ROOTS16), null);
});

test("16: with one Root the focus is as before, with no Root", () => {
  const one = fxRoots().filter((r) => r.name === "vault");
  assert.deepEqual(spaceTicket({ branch: "51234-x", folder: "C:/scratch" }, [], REGS16, one), { ticket: "51234", repo: "sample-repo" });
});

// Talk's "In <ticket> spaces": each space groups with its own Root's 12. home-b covers repo-c alone here,
// so repo-b maps to home-a.
test("17: two Registers with id 12 in two Roots: each space groups only with its Root's", () => {
  const roots = fxRoots().map((r) => (r.name === "home-b" ? { ...r, repos: [`${FX}/repo-c`] } : r));
  const [home12, vault12] = [REGS16[1], REGS16[3]];
  const inB = { branch: "12-x", folder: `${FX}/repo-b` };
  const inSample = { branch: "12-x", folder: "C:/dev/sample-repo" };
  assert.equal(spaceNames(inB, [], REGS16, home12, roots), true);
  assert.equal(spaceNames(inB, [], REGS16, vault12, roots), false);
  assert.equal(spaceNames(inSample, [], REGS16, vault12, roots), true);
  assert.equal(spaceNames(inSample, [], REGS16, home12, roots), false);
});

const ticketsOf = (v) => v.rows.filter((r) => r.kind === "ticket").map((r) => `${r.ticket} ${r.chip}`);

test("18: Focused lists the focused Root's Registers alone, with no chip; Global every Root with chips", () => {
  const s0 = initialState(null, "focused");
  const s = { ...s0, status: { ...s0.status, all: "all" } };
  const opts = { roots: 3, focused: "home-a" };
  assert.deepEqual(ticketsOf(view(REGS16, s, null, new Set(), undefined, opts)), ["51236 null", "12 null"]);
  assert.deepEqual(ticketsOf(view(REGS16, setRoots(s, "all"), null, new Set(), undefined, opts)),
    ["51237 home-b", "51236 home-a", "51234 vault", "12 home-a", "12 vault"]);
  // With one Root the view is Global whatever the state says.
  assert.equal(view(REGS16, s, null, new Set(), undefined, { roots: 1, focused: "home-a" }).items.length > 2, true);
  assert.equal(headerCount(REGS16, s, null, undefined, opts).open, view(REGS16, s, null, new Set(), undefined, opts).items.filter((r) => r.item.status === "open").length);
  assert.equal(headerCount(REGS16, s, null, undefined, opts).open, 1);
});

test("18: Focused This ticket says where the space's ticket lives when it is in another Root", () => {
  const focus = { root: "home-a", ticket: "51236", repo: "repo-a" };
  const s = initialState(focus, "focused");
  assert.equal(view(REGS16, s, focus, new Set(), undefined, { roots: 3, focused: "home-b" }).empty, "51236 lives in home-a. Press 2 to see every Root.");
  assert.equal(view(REGS16, s, focus, new Set(), undefined, { roots: 3, focused: "home-a" }).empty, null);
  assert.equal(view(REGS16, setRoots(s, "all"), focus, new Set(), undefined, { roots: 3, focused: "home-b" }).empty, null);
});

test("18: a Focused Root with no Register says so", () => {
  const v = view(REGS16, initialState(null, "focused"), null, new Set(), undefined, { roots: 4, focused: "home-c" });
  assert.equal(v.empty, "No decisions.md in home-c yet. Agents create one with the decision skill. Press 2 to see every Root.");
});

test("18: the view state starts Global unless told, and setRoots switches it", () => {
  assert.equal(initialState(null).roots, "all");
  assert.equal(initialState(null, "focused").roots, "focused");
  const s = initialState(null);
  assert.equal(setRoots(s, "all"), s);
  assert.equal(setRoots(s, "focused").roots, "focused");
});

// --- What main.js keeps between reads (review RF1, RF4, RF11, RF12, RF17). ---

const row = (root, ticket, code, path = `/${root}/${ticket}/decisions.md`) => ({ key: `${path}|${code}|0`, reg: { root, ticket, path }, item: { code } });

test("RF4: a vault change drops the selected row, the cursor start fills in, and the walk's end brings the Item back", () => {
  const other = row("home-a", "1", "Q1"), mine = row("home-b", "2", "D3", "/old/2/decisions.md");
  const start = () => other.key;
  // Before: the Item in home-b is selected. The vault change starts a walk.
  const restore = restoreFrom(mine, { sel: mine.key });
  // The old group is dropped at once: the row is gone, the cursor start is picked while the walk runs.
  let s = pickSel({ items: [other], sel: mine.key, restore, loading: true, start });
  assert.deepEqual([s.sel, s.restore, s.auto], [other.key, restore, other.key]);
  // A second roots.json change while it waits keeps the same restore, not the cursor start's row.
  assert.equal(restoreFrom(other, { restore: s.restore, auto: s.auto, sel: s.sel }), restore);
  // More renders while it walks: the cursor start stays, restore waits.
  s = pickSel({ items: [other], sel: s.sel, restore: s.restore, auto: s.auto, loading: true, start });
  assert.deepEqual([s.sel, s.restore, s.auto], [other.key, restore, other.key]);
  // The walk ends: the Item under the new vault path is selected again, and restore ends.
  const moved = row("home-b", "2", "D3", "/new/2/decisions.md");
  s = pickSel({ items: [other, moved], sel: s.sel, restore: s.restore, auto: s.auto, loading: false, start });
  assert.deepEqual([s.sel, s.restore, s.auto, s.moved], [moved.key, null, null, true]);
});

test("RF4: a row the person picks while the walk runs ends the restore", () => {
  const a = row("home-a", "1", "Q1"), b = row("home-a", "1", "Q2"), mine = row("home-b", "2", "D3", "/old/2/decisions.md");
  let s = pickSel({ items: [a, b], sel: mine.key, restore: restoreFrom(mine), loading: true, start: () => a.key });
  assert.equal(s.sel, a.key);
  s = pickSel({ items: [a, b, row("home-b", "2", "D3", "/new/2/decisions.md")], sel: b.key, restore: s.restore, auto: s.auto, loading: false, start: () => a.key });
  assert.deepEqual([s.sel, s.restore], [b.key, null]);
});

test("RF4: a walk that keeps the old row until it ends follows the Item to its new path", () => {
  const old = row("home-b", "2", "D3", "/old/2/decisions.md"), now = row("home-b", "2", "D3", "/new/2/decisions.md");
  const restore = restoreFrom(old);
  let s = pickSel({ items: [old], sel: old.key, restore, loading: true, start: () => null });
  assert.deepEqual([s.sel, s.restore], [old.key, restore]);
  s = pickSel({ items: [now], sel: s.sel, restore: s.restore, auto: s.auto, loading: false, start: () => null });
  assert.equal(s.sel, now.key);
  // With no walk running, a missing row goes to the settled neighbour, then the cursor start.
  assert.equal(pickSel({ items: [now], sel: "gone", after: now.key, start: () => null }).sel, now.key);
  assert.equal(pickSel({ items: [now], sel: "gone", start: () => now.key }).restore, null);
});

test("RF11: a Register is parsed again when its layout changed, even with the same text (two reads, a layout change between)", () => {
  const text = "---\nrepo: front\n---\n";
  const first = { ...parse(text, "C:/v/docs/home/51234-x/decisions.md", "repo"), text, layout: "repo" };
  assert.equal(first.repo, "home");
  assert.equal(reusable(first, text, "repo"), true);
  // A save changed the Root to docs C:/v/docs/home, layout flat: the second read must not reuse it.
  assert.equal(reusable(first, text, "flat"), false);
  assert.equal(parse(text, "C:/v/docs/home/51234-x/decisions.md", "flat").repo, "front");
  assert.equal(reusable(first, `${text} `, "repo"), false);
  assert.equal(reusable({ ...first, stale: "x" }, text, "repo"), false);
  assert.equal(reusable(null, text, "repo"), false);
});

test("RF12: a rename during a walk: the walk's Registers take the Root's name as it is when the walk ends", () => {
  const captured = [{ name: "home-a", docs: "C:/h/docs" }, { name: "home-b", docs: "C:/h2/docs" }];
  // The walk started with captured; a rename replaced g.roots before it ended.
  const now = [{ name: "home-x", docs: "C:/h/docs" }, captured[1]];
  assert.equal(rootAt(captured, "C:/h/docs/51234-x/decisions.md").name, "home-a");
  assert.equal(rootAt(now, "/mnt/c/h/docs/51234-x/decisions.md").name, "home-x");
  assert.equal(rootAt(now, "C:/h2/docs/1-x/decisions.md").name, "home-b");
  assert.equal(rootAt(now, "C:/elsewhere/decisions.md"), null);
});

test("RF1: a save that resolves after its Root was removed adds no Register", () => {
  const groups = new Map([["c:/v", {}]]);
  const registers = new Map([["C:/v/docs/a/1-x/decisions.md", { group: "c:/v" }]]);
  const path = "C:/v/docs/a/1-x/decisions.md";
  // The write starts while the Register is listed; the Root is removed before it resolves.
  assert.equal(saveLands(registers.get(path), groups), true);
  groups.delete("c:/v");
  for (const [p, r] of registers) if (r.group === "c:/v") registers.delete(p);
  assert.equal(saveLands(registers.get(path), groups), false);
  // A Register whose group is null (the old orphan) never lands either.
  assert.equal(saveLands({ group: null }, new Map([[null, {}]])), false);
});

test("RF17: a failed git answer is asked again after 30 s, a good one never, one in flight not twice", () => {
  const tops = new Map(), asking = new Set(), failed = new Map();
  assert.equal(asksGit("c:/x", tops, asking, failed, 0), true);
  asking.add("c:/x");
  assert.equal(asksGit("c:/x", tops, asking, failed, 0), false);
  asking.delete("c:/x");
  tops.set("c:/x", null); failed.set("c:/x", 1000);
  assert.equal(asksGit("c:/x", tops, asking, failed, 1000 + GIT_RETRY - 1), false);
  assert.equal(asksGit("c:/x", tops, asking, failed, 1000 + GIT_RETRY), true);
  assert.ok(GIT_RETRY >= 30000);
  tops.set("c:/y", "c:/repo");
  assert.equal(asksGit("c:/y", tops, asking, failed, 1e12), false);
  assert.equal(asksGit(null, tops, asking, failed, 0), false);
});

test("F3: a failed git answer is due again GIT_RETRY after it came, for the keys still in view only", () => {
  const tops = new Map([["c:/x", null], ["c:/y", null], ["c:/k", "c:/repo"]]);
  const failed = new Map([["c:/x", 1000], ["c:/y", 5000]]);
  const asking = new Set();
  assert.equal(gitRetryIn(["c:/x", "c:/y"], tops, asking, failed, 2000), GIT_RETRY - 1000);
  assert.equal(gitRetryIn(["c:/y"], tops, asking, failed, 2000), GIT_RETRY + 3000);
  assert.equal(gitRetryIn(["c:/x"], tops, asking, failed, 1000 + GIT_RETRY + 5), 0);
  // Known, not asked yet, being asked, or out of view: no wait.
  assert.equal(gitRetryIn(["c:/k", "c:/new", null], tops, asking, failed, 2000), null);
  asking.add("c:/x");
  assert.equal(gitRetryIn(["c:/x"], tops, asking, failed, 2000), null);
  assert.equal(gitRetryIn([], tops, asking, failed, 2000), null);
});

test("Q63: a space in repo-b, which home-a and home-b both cover, names the tie; a picked Root or none names none", () => {
  const tie = spaceTie({ branch: "12-x", folder: `${FX}/repo-b/src` }, [], ROOTS16);
  assert.deepEqual(tie, { repo: "repo-b", roots: ["home-a", "home-b"] });
  assert.equal(tieLine(tie), "repo-b is covered by home-a and home-b, so this space opens in All roots");
  assert.equal(tieLine({ repo: "r", roots: ["a", "b", "c"] }), "r is covered by a, b and c, so this space opens in All roots");
  assert.equal(spaceTie({ branch: "x", folder: `${FX}/repo-a` }, [], ROOTS16), null);
  assert.equal(spaceTie({ branch: "x", folder: "C:/scratch" }, [], ROOTS16), null);
  assert.equal(spaceTie({ branch: "x", folder: `${FX}/repo-b`, machine: "box" }, [], ROOTS16), null);
  // The first folder that matches decides, as spaceRoot: repo-a first picks home-a.
  assert.equal(spaceTie({ branch: "x", folder: `${FX}/repo-a` }, [`${FX}/repo-b`], ROOTS16), null);
  assert.deepEqual(spaceTie({ branch: "x", folder: "C:/scratch" }, [`${FX}/repo-b`], ROOTS16).roots, ["home-a", "home-b"]);
  // A worktree outside repo-b ties once git names repo-b as its main checkout.
  const wt = "C:/wt/12-x";
  assert.equal(spaceTie({ branch: "12-x", folder: wt }, [], ROOTS16), null);
  assert.equal(spaceTie({ branch: "12-x", folder: wt }, [], ROOTS16, new Map([[pathKey(wt), `${FX}/repo-b`]])).repo, "repo-b");
});

test("RF26: with one Root, any focus change in the same space resets the scope, as on main", () => {
  // With one Root home is always null, so the view step never fires.
  const f = { ticket: "51236", repo: "repo-a" };
  const before = { space: "s1", ticket: f, home: null };
  assert.equal(focusStep(before, { space: "s1", ticket: { ...f, repo: "repo-b" }, home: null }, true), "reset");
  assert.equal(focusStep(before, { space: "s1", ticket: { ...f, repo: null }, home: null }, true), "reset");
  assert.equal(focusStep(before, { space: "s1", ticket: { ...f, root: "vault" }, home: null }, true), "reset");
  assert.equal(focusStep(before, { space: "s1", ticket: { ...f, ticket: "51237" }, home: null }, true), "reset");
  assert.equal(focusStep(before, { space: "s1", ticket: null, home: null }, true), "reset");
  assert.equal(focusStep({ ...before, ticket: null }, before, true), "reset");
  assert.equal(focusStep(before, { ...before }, true), "none");
  // With two Roots, a repo-only change in the same Home root resets too.
  const inA = { space: "s1", ticket: { ...f, root: "home-a" }, home: "home-a" };
  assert.equal(focusStep(inA, { ...inA, ticket: { ...inA.ticket, repo: "repo-b" } }, true), "reset");
});

test("Q62: a late git answer that moves the space into a Home root changes only the view", () => {
  const f = { root: "vault", ticket: "51236", repo: "repo-a" };
  const before = { space: "s1", ticket: f, home: null };
  // Same space and ticket id: the Root found by git, or the focus found in it: the view only.
  assert.equal(focusStep(before, { space: "s1", ticket: f, home: "home-a" }, true), "view");
  assert.equal(focusStep(before, { space: "s1", ticket: { ...f, root: "home-a" }, home: "home-a" }, true), "view");
  assert.equal(focusStep(before, { ...before }, true), "none");
  // Another space with the same focus and Root: nothing, as before.
  assert.equal(focusStep(before, { ...before, space: "s2" }, true), "none");
  // Another space, another ticket, or no state yet: the default scope and view.
  assert.equal(focusStep(before, { space: "s2", ticket: f, home: "home-a" }, true), "reset");
  assert.equal(focusStep(before, { space: "s1", ticket: { ...f, ticket: "51237" }, home: null }, true), "reset");
  assert.equal(focusStep(before, { space: "s1", ticket: null, home: "home-a" }, true), "reset");
  assert.equal(focusStep(null, before, true), "reset");
  assert.equal(focusStep(before, before, false), "reset");
  // The view step keeps scope, filters and query: only roots moves.
  let s = toggleType(cycleStatus(setQuery(initialState("51236", "all"), "x")), "D");
  s = toggleScope(s, "51236");
  const moved = setRoots(s, "focused");
  assert.deepEqual({ ...moved, roots: s.roots }, s);
  assert.equal(moved.roots, "focused");
});

test("RF24: opening the Roots screen clears the footer note only when it is the Talk line", () => {
  assert.equal(noteOnRoots("Sent D1 to claude.", "Sent D1 to claude."), null);
  assert.equal(noteOnRoots("Skipped: the Item changed.", "Sent D1 to claude."), "Skipped: the Item changed.");
  assert.equal(noteOnRoots("Skipped: the Item changed.", null), "Skipped: the Item changed.");
  assert.equal(noteOnRoots(null, null), null);
});

test("RF25: the walk's end keeps a Register read again during the walk, and lands the rest", () => {
  const old = { text: "walk" }, saved = { text: "save" }, other = { text: "b" };
  const next = [["a", old], ["b", other], ["c", null]];
  assert.deepEqual(walkLands(next, new Map([["a", saved]]), new Set(["a"])), [["b", other], ["a", saved]]);
  assert.deepEqual(walkLands(next, new Map([["a", saved]]), new Set()), [["a", old], ["b", other]]);
  // Read again and found gone: the walk's older read does not bring it back.
  assert.deepEqual(walkLands(next, new Map(), new Set(["a"])), [["b", other]]);
});
