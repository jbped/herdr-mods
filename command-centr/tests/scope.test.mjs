import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "../mods/command-centr/register.js";
import {
  ticketIn, spaceTicket, initialState, cycleStatus, toggleScope, toggleType, clearFilters, filtered,
  view, cursorStart, stepTicket, headerCount, toggleUnseen, isFiltered,
  matches, setQuery, clearSearch, isSearched,
} from "../mods/command-centr/scope.js";

const fixture = readFileSync(new URL("./fixture/vault/sample-repo/51234-sample-duplicate-check/decisions.md", import.meta.url), "utf8");
const A = parse(fixture, "C:/vault/sample-repo/51234-sample-duplicate-check/decisions.md");
const HEAD = "| Code | Status | Date | Decision and why | Evidence |\n|---|---|---|---|---|\n";
const B = parse(`${HEAD}| D1 | settled | 2026-11-01 | done | |\n| Q1 | open | 2026-11-02 | newer ticket question | |\n`, "C:/vault/other/60001-newer/decisions.md");
const C = parse(`${HEAD}| D1 | settled | 2026-11-01 | all settled | |\n`, "C:/vault/other/40001-older/decisions.md");
const known = new Set(["51234", "60001", "40001"]);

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
  assert.equal(spaceTicket({ branch: "51234-dup", folder: "/x/60001-newer" }, [], known), "51234");
  assert.equal(spaceTicket({ branch: "99999-none", folder: "/x/60001-newer" }, [], known), "60001");
  assert.equal(spaceTicket({ branch: "main", folder: "/home/me" }, ["/x/.worktrees/40001-older"], known), "40001");
  assert.equal(spaceTicket({ branch: "main", folder: "/home/me" }, ["/x/12345-unknown"], known), null);
  assert.equal(spaceTicket(null, [], known), null);
  assert.equal(spaceTicket({ branch: "73-decision-skill", folder: "/home/me" }, [], new Set(["73"])), "73");
});

test("a space folder names the ticket whatever path form it and the vault have (WSL mode)", () => {
  for (const vault of ["C:/Users/me/vault", "/mnt/c/Users/me/vault", "/home/me/vault", "//wsl.localhost/Ubuntu/home/me/vault"]) {
    const reg = parse(fixture, `${vault}/sample-repo/51234-sample-duplicate-check/decisions.md`);
    const ids = new Set([reg.ticket]);
    for (const folder of ["/mnt/c/dev/sample-repo/.worktrees/51234-sample-duplicate-check", "/home/me/dev/sample-repo/51234-sample-duplicate-check",
      "C:\\dev\\sample-repo\\.worktrees\\51234-sample-duplicate-check"]) {
      assert.equal(spaceTicket({ branch: null, folder }, [], ids), "51234", `${vault} ${folder}`);
      assert.equal(spaceTicket({ branch: null, folder: "/home/me" }, [folder], ids), "51234", `${vault} pane ${folder}`);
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
  const v = view([A, B, C], s, "51234");
  assert.equal(v.items.length, 16);
  assert.equal(v.total, 16);
  s = cycleStatus(s);
  assert.equal(filtered(s).status, "open");
  const open = view([A, B, C], s, "51234");
  assert.equal(open.items.length, 5);
  assert.equal(open.total, 16);
  assert.deepEqual(codes(open), ["Q1", "Q2", "Q3", "Q4", "R1"]);
});

test("Items are ordered Questions, Risks, Options, Decisions, Findings, then by number", () => {
  const v = view([A], initialState("51234"), "51234");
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
  s = toggleScope(s, "51234");                    // All tickets at Open
  assert.equal(filtered(s).status, "open");
  s = cycleStatus(s);                             // All tickets at Settled
  s = toggleScope(s, "51234");                    // back: This ticket still at All
  assert.equal(filtered(s).status, "all");
  s = toggleScope(s, "51234");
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
  assert.deepEqual(codes(view([A], s, "51234")), ["Q1", "Q2", "Q3", "Q4", "R1", "F1"]);
  s = toggleType(s, "D");
  assert.equal(view([A], s, "51234").items.length, 16);
});

test("header counts open Items in scope, whatever the filters", () => {
  assert.equal(headerCount([A, B, C], initialState("51234"), "51234").open, 5);
  assert.equal(headerCount([A, B, C], toggleType(cycleStatus(initialState("51234")), "Q"), "51234").open, 5);
  assert.equal(headerCount([A, B, C], initialState(null), null).open, 6);
});

test("the cursor starts on Q1, else the first open R, else the first open Item, else the first", () => {
  assert.equal(cursorStart(view([A], initialState("51234"), "51234"), "51234").split("|")[1], "Q1");
  const noQ = parse(`${HEAD}| D1 | settled | 2026-11-01 | a | |\n| O1 | open | 2026-11-01 | b | |\n| R2 | open | 2026-11-01 | c | |\n`, "C:/v/r/70001-x/decisions.md");
  assert.equal(cursorStart(view([noQ], initialState("70001"), "70001"), "70001").split("|")[1], "R2");
  const noQR = parse(`${HEAD}| D1 | settled | 2026-11-01 | a | |\n| O1 | open | 2026-11-01 | b | |\n`, "C:/v/r/70001-x/decisions.md");
  assert.equal(cursorStart(view([noQR], initialState("70001"), "70001"), "70001").split("|")[1], "O1");
  assert.equal(cursorStart(view([C], initialState("40001"), "40001"), "40001").split("|")[1], "D1");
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
  assert.equal(view([C], s, "40001").empty, "Nothing superseded. Press f to show all.");
  s = cycleStatus(initialState("40001"));
  assert.equal(view([C], s, "40001").empty, "Nothing open. Press f to show all.");
  s = toggleType(initialState("40001"), "D");
  assert.equal(view([C], s, "40001").empty, "No questions, risks, options or findings here. Press escape to show every type.");
  s = toggleType(cycleStatus(initialState("40001")), "Q");
  assert.equal(view([C], s, "40001").empty, "Nothing open. Press escape to clear the filters.");
  assert.equal(view([parse(HEAD, "C:/v/r/40001-older/decisions.md")], initialState("40001"), "40001").empty, "No Items in 40001 yet.");
  assert.equal(view([], initialState(null), null).empty, "No decisions.md in the vault yet. Agents create one with the decision skill.");
  assert.equal(view([C], initialState(null), null).empty, "Nothing open. Press f to show all.");
  assert.equal(view([A], initialState("51234"), "51234").empty, null);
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
  assert.equal(isFiltered(toggleScope(ticket, "51234")), false);
  const busy = toggleUnseen(toggleType(cycleStatus(all), "D")); // settled, D hidden, unseen only
  assert.equal(isFiltered(busy), true);
  const back = clearFilters(busy);
  assert.deepEqual([filtered(back).status, filtered(back).hidden, filtered(back).unseen], ["open", [], false]);
  assert.equal(isFiltered(back), false);
  assert.equal(isFiltered(cycleStatus(cycleStatus(cycleStatus(all)))), true); // All tickets at All is not its default
});

test("unreadable rows show under every Status filter, dimmed by the view", () => {
  const bad = parse(`${HEAD}| Q1 | pending | 2026-11-01 | bad | |\n| D1 | settled | 2026-11-01 | ok | |\n`, "C:/v/r/70002-y/decisions.md");
  const open = view([bad], cycleStatus(initialState("70002")), "70002");
  assert.deepEqual(codes(open), ["Q1"]);
  assert.equal(open.items[0].item.ok, false);
});

// Q2 and D3 of A, and Q1 of B, are unseen in these tests.
const UNSEEN = new Set([`${A.path}|Q2`, `${A.path}|D3`, `${B.path}|Q1`]);
const unseen = (reg, item) => UNSEEN.has(`${reg.path}|${item.code}`);

test("u shows only unseen Items, kept per scope like f", () => {
  let s = toggleUnseen(initialState("51234"));
  assert.deepEqual(codes(view([A, B], s, "51234", new Set(), unseen)), ["Q2", "D3"]);
  assert.equal(filtered(s).unseen, true);
  assert.equal(isFiltered(s), true);
  s = toggleScope(s, "51234");
  assert.equal(filtered(s).unseen, false);
  assert.deepEqual(codes(view([A, B], toggleUnseen(s), "51234", new Set(), unseen)), ["Q1", "Q2"]); // newest ticket first, at Open
  s = toggleScope(s, "51234");
  assert.equal(filtered(clearFilters(s)).unseen, false);
  assert.equal(view([A], toggleUnseen(initialState("51234")), "51234").items.length, 0); // no predicate: nothing is unseen
});

test("u with nothing unseen says so", () => {
  const s = toggleUnseen(initialState("51234"));
  assert.equal(view([A], s, "51234", new Set(), () => false).empty, "Nothing unseen. Press u to show all.");
});

test("the header counts unseen open questions and risks in scope", () => {
  assert.deepEqual(headerCount([A, B, C], initialState("51234"), "51234", unseen), { open: 5, unseen: 1 });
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
  assert.deepEqual(codes(view([A, B], s, "51234")), ["Q3", "Q4", "D4", "D6"]);
  assert.equal(isSearched(s), true);
  assert.equal(isFiltered(s), false); // escape clears the search before the filters
  s = toggleScope(s, "51234");
  assert.equal(isSearched(s), false);
  assert.deepEqual(codes(view([A, B], s, "51234")), ["Q1", "Q1", "Q2", "Q3", "Q4", "R1"]);
  s = toggleScope(s, "51234");
  assert.equal(filtered(s).query, "messages");
  assert.equal(isSearched(clearSearch(s)), false);
  s = setQuery(initialState("51234"), "zebra");
  assert.equal(view([A], s, "51234").empty, 'Nothing matches "zebra". Press Escape to clear.');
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
      const v = view(regs, initialState(reg.ticket), reg.ticket);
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
