import { test } from "node:test";
import assert from "node:assert/strict";
import { mapItems, mapColumns, github, recentChunks, recentSince, prsQuery, PRS_QUERY, SEARCH_MAX } from "../mods/wayfindr/providers/github.js";
import { byColumn, initials, NO_COLUMN, can } from "../mods/wayfindr/providers/contract.js";
import { loadBoard } from "../mods/wayfindr/flow.js";

const issue = (n, opt, extra = {}) => ({
  id: `item-${n}`, type: "ISSUE", isArchived: false,
  status: opt ? { optionId: opt, name: opt } : null,
  priority: extra.priority ? { name: extra.priority } : null,
  content: {
    __typename: extra.kind ?? "Issue", id: `c-${n}`, number: extra.kind === "DraftIssue" ? undefined : n, title: `T${n}`,
    url: extra.kind === "DraftIssue" ? undefined : `https://github.com/o/web/issues/${n}`,
    repository: extra.kind === "DraftIssue" ? undefined : { name: "web", nameWithOwner: "o/web" },
    assignees: { nodes: extra.assignees ?? [] },
  },
});

const field = { id: "F", name: "Status", options: [{ id: "todo", name: "Todo" }, { id: "doing", name: "Doing" }, { id: "done", name: "Done" }] };

test("items map to TicketSummaries", () => {
  const [t] = mapItems([issue(12, "doing", { priority: "P1", assignees: [{ login: "ann", name: "Ann Lee" }] })]);
  assert.deepEqual(t, {
    ref: { itemId: "item-12", contentId: "c-12", kind: "Issue", url: "https://github.com/o/web/issues/12" },
    key: "item-12", id: "web#12", title: "T12", type: "Issue", url: "https://github.com/o/web/issues/12",
    columnId: "doing", status: "doing", assignees: [{ id: "ann", name: "Ann Lee" }], priority: "P1",
  });
});

test("archived items and items without content are skipped; drafts have no number", () => {
  const items = mapItems([{ ...issue(1, "todo"), isArchived: true }, { ...issue(2, "todo"), content: null }, issue(3, null, { kind: "DraftIssue" })]);
  assert.equal(items.length, 1);
  assert.equal(items[0].id, "Draft");
  assert.equal(items[0].type, "Draft");
  assert.equal(items[0].columnId, NO_COLUMN);
});

test("Status options are Columns in order; No Status leads only when needed", () => {
  assert.deepEqual(mapColumns(field, mapItems([issue(1, "todo")])).map((c) => c.name), ["Todo", "Doing", "Done"]);
  assert.deepEqual(mapColumns(field, mapItems([issue(1, null)])).map((c) => c.name), ["No Status", "Todo", "Doing", "Done"]);
});

test("byColumn groups in Column order and filters Mine", () => {
  const tickets = mapItems([issue(1, "done"), issue(2, "todo", { assignees: [{ login: "me" }] }), issue(3, "todo")]);
  const board = { me: "me", columns: mapColumns(field, tickets), tickets };
  assert.deepEqual(byColumn(board).map((g) => g.tickets.map((t) => t.id)), [["web#2", "web#3"], [], ["web#1"]]);
  assert.deepEqual(byColumn(board, { mine: true }).map((g) => g.tickets.length), [1, 0, 0]);
});

test("initials", () => {
  assert.equal(initials("Ann Lee"), "AL");
  assert.equal(initials("jbped"), "JB");
  assert.equal(initials(""), "?");
});

function fakeIo(pages) {
  const calls = [];
  return {
    calls,
    run: async (cmd, args) => { calls.push([cmd, ...args].join(" ")); return { code: 0, stdout: "tok\n", stderr: "" }; },
    fetch: async (_url, opts) => {
      const body = JSON.parse(opts.body);
      calls.push(`fetch after=${body.variables.after}`);
      assert.equal(opts.headers.Authorization, "bearer tok");
      return { status: 200, ok: true, text: async () => JSON.stringify(pages.shift()) };
    },
  };
}
const page = (nodes, next) => ({ data: { viewer: { login: "me" }, repositoryOwner: { projectV2: {
  title: "P", url: "u", field, items: { pageInfo: { hasNextPage: Boolean(next), endCursor: next ?? null }, nodes } } } } });

test("board pages through items and gets the token from gh for the account", async () => {
  const io = fakeIo([page([issue(1, "todo")], "c1"), page([issue(2, "done")])]);
  const b = await github.board({ login: "jbped" }, { owner: "o", number: 1 }, io);
  assert.equal(b.tickets.length, 2);
  assert.equal(b.me, "me");
  assert.ok(io.calls[0].startsWith("gh auth token --user jbped"));
  assert.ok(io.calls.includes("fetch after=c1"));
});

test("scope errors become a sign-in hint", async () => {
  const io = fakeIo([{ errors: [{ type: "INSUFFICIENT_SCOPES", message: "Your token has not been granted the required scopes" }] }]);
  await assert.rejects(github.board({ login: "x" }, { owner: "o", number: 1 }, io), /read:project/);
});

test("the flow picks the Provider by the account and checks capabilities", async () => {
  const profile = { accounts: [{ id: "a", provider: "fake" }, { id: "b", provider: "none" }] };
  const fake = { id: "fake", capabilities: ["board"], board: async (acc, ref) => ({ acc: acc.id, ref }) };
  assert.deepEqual(await loadBoard(profile, { id: "x", account: "a", ref: 1 }, {}, { fake }), { acc: "a", ref: 1 });
  await assert.rejects(loadBoard(profile, { id: "x", account: "b", ref: 1 }, {}, { fake }), /aren't supported/);
  await assert.rejects(loadBoard(profile, { id: "x", account: "zz", ref: 1 }, {}, { fake }), /isn't in this profile/);
  assert.ok(can(github, "board"));
});

test("issue bodies and comments lose non-http links (security F3)", async () => {
  const { mapTicket } = await import("../mods/wayfindr/providers/github.js");
  const t = mapTicket({ content: { __typename: "Issue", number: 1, title: "t", body: "[docs](ms-msdt:/id x) [ok](https://ok)",
    repository: { name: "r" }, comments: { totalCount: 1, nodes: [{ author: { login: "a" }, body: "<file:///C:/x.exe>" }] } } }, { itemId: "I" });
  assert.equal(t.description, "\\[docs](ms-msdt:/id x) [ok](https://ok)"); // not a link: its "[" is escaped
  assert.equal(t.comments[0].body, "file:///C:/x.exe");
});

// Recent (#101): watched repos' new Pull Requests in the list's one request.

const NOW = Date.parse("2026-12-07T03:00:00Z");
const node = (n, repo, extra = {}) => ({ id: `pr-${n}`, number: n, title: `T${n}`, url: `https://github.com/${repo}/pull/${n}`, isDraft: false,
  createdAt: `2026-12-0${n}T00:00:00Z`, updatedAt: `2026-12-0${n}T00:00:00Z`, author: { login: "bob", name: "Bob" }, repository: { nameWithOwner: repo }, ...extra });

// A fake gh and GraphQL endpoint: answer(variables, query) gives the JSON body.
function ghIo(answer) {
  const sent = [];
  return {
    sent, now: () => NOW,
    run: async () => ({ code: 0, stdout: "tok\n", stderr: "" }),
    fetch: async (_u, opts) => { const b = JSON.parse(opts.body); sent.push(b); return { status: 200, ok: true, text: async () => JSON.stringify(answer(b.variables, b.query)) }; },
  };
}
const base = { viewer: { login: "ann" }, mine: { issueCount: 1, nodes: [node(1, "o/web", { author: { login: "ann" } })] }, review: { issueCount: 0, nodes: [] } };

test("the Recent search text for a fixed now and login", () => {
  assert.equal(recentSince(NOW), "2026-11-30");
  assert.deepEqual(recentChunks("ann", ["o/web", "o/api"], "2026-11-30"),
    [{ text: "is:pr is:open archived:false -author:ann created:>=2026-11-30 sort:created-desc repo:o/web repo:o/api", repos: ["o/web", "o/api"] }]);
});

test("recentChunks keeps every text within 256 characters and the names in order", () => {
  const names = Array.from({ length: 30 }, (_, i) => `org-${i % 7}/repository-number-${i}${"x".repeat(i % 11)}`);
  const chunks = recentChunks("a-long-login-name", names, "2026-11-30");
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.text.length <= SEARCH_MAX));
  assert.deepEqual(chunks.flatMap((c) => c.repos), names);
  for (const c of chunks) assert.deepEqual([...c.text.matchAll(/ repo:(\S+)/g)].map((m) => m[1]), c.repos);
  // the fewest: no chunk could have taken the next chunk's first name
  chunks.slice(0, -1).forEach((c, i) => assert.ok(c.text.length + ` repo:${chunks[i + 1].repos[0]}`.length > SEARCH_MAX));
});

test("an Account that watches nothing adds no fields and answers an empty Recent", async () => {
  const io = ghIo(() => ({ data: base }));
  const r = await github.pullRequests({ login: "ann" }, io);
  assert.equal(io.sent[0].query, PRS_QUERY);
  assert.doesNotMatch(io.sent[0].query, /recent/);
  assert.deepEqual(Object.keys(io.sent[0].variables), ["mine", "review"]);
  assert.deepEqual(r.recent, []);
  assert.deepEqual(r.watched, []);
  assert.equal(r.more.recent, 0);
  assert.equal("recentError" in r, false);
});

test("watched repos ride in the same request as aliased fields; own rows drop, newest first", async () => {
  const watch = ["o/web", "o/api"];
  const io = ghIo((v) => {
    assert.equal(v.recent0, recentChunks("ann", watch, "2026-11-30")[0].text);
    return { data: { ...base, recent0: { issueCount: 3, nodes: [node(2, "o/web"), node(4, "o/api"), node(3, "o/web", { author: { login: "ann" } })] } } };
  });
  const r = await github.pullRequests({ login: "ann", watch }, io);
  assert.equal(io.sent.length, 1);
  assert.equal(io.sent[0].query, prsQuery(1, 2));
  assert.match(io.sent[0].query, /recent0: search\(type: ISSUE, query: \$recent0, first: 100\)/);
  assert.match(io.sent[0].query, /createdAt/);
  assert.deepEqual(r.recent.map((p) => [p.id, p.createdAt]), [["api#4", "2026-12-04T00:00:00Z"], ["web#2", "2026-12-02T00:00:00Z"]]);
  assert.deepEqual(r.watched, watch);
  assert.deepEqual(r.mine.map((p) => p.id), ["web#1"]);
});

test("Recent keeps the newest 100 across chunks and counts the rest", async () => {
  const watch = Array.from({ length: 12 }, (_, i) => `some-organisation-name/repository-${i}`);
  const chunks = recentChunks("ann", watch, "2026-11-30");
  assert.ok(chunks.length >= 2);
  const many = (c) => Array.from({ length: 60 }, (_, j) => node(1, chunks[c].repos[0], { id: `c${c}-${j}`, number: j + 1, createdAt: `2026-12-0${1 + (j % 6)}T${String(c).padStart(2, "0")}:00:00Z` }));
  const io = ghIo(() => ({ data: { ...base, ...Object.fromEntries(chunks.map((_, i) => [`recent${i}`, { issueCount: 70, nodes: many(i) }])) } }));
  const r = await github.pullRequests({ login: "ann", watch }, io);
  assert.equal(r.recent.length, 100);
  assert.equal(r.more.recent, 70 * chunks.length - 100);
  const times = r.recent.map((p) => p.createdAt);
  assert.deepEqual(times, [...times].sort().reverse());
});

// Query.search is non-null, so a Recent field's error nulls the whole data (D15, #100).
test("data nulled by a Recent error alone: Mine and Needs my review come from a second request without Recent", async () => {
  const watch = ["o/web", "o/api"];
  const io = ghIo((_v, q) => (/recent0/.test(q)
    ? { data: null, errors: [{ type: "INVALID", path: ["recent0"], message: "x" }] }
    : { data: base }));
  const r = await github.pullRequests({ login: "ann", watch }, io);
  assert.equal(io.sent.length, 2);
  assert.equal(io.sent[1].query, PRS_QUERY);
  assert.deepEqual(Object.keys(io.sent[1].variables), ["mine", "review"]);
  assert.equal(r.recentError, "Couldn't search o/web, o/api: x");
  assert.deepEqual(r.mine.map((p) => p.id), ["web#1"]);
  assert.deepEqual(r.recent, []);
  assert.equal(r.more.recent, 0);
  assert.deepEqual(r.watched, watch);
});

test("data nulled beside an error outside the soft fields still throws", async () => {
  const io = ghIo(() => ({ data: null, errors: [{ path: ["recent0"], message: "x" }, { path: ["review"], message: "boom" }] }));
  await assert.rejects(github.pullRequests({ login: "ann", watch: ["o/web"] }, io), /^Error: boom$/);
});

test("each watched repo is checked by an aliased repository field in the same request, its parts as variables", async () => {
  const watch = ["o/web", "acme.co/api-2"];
  const io = ghIo(() => ({ data: { ...base, recent0: { issueCount: 0, nodes: [] }, watch0: { nameWithOwner: "o/web" }, watch1: { nameWithOwner: "acme.co/api-2" } } }));
  const r = await github.pullRequests({ login: "ann", watch }, io);
  assert.equal(io.sent.length, 1);
  assert.equal(io.sent[0].query, prsQuery(1, 2));
  assert.match(io.sent[0].query, /watch1: repository\(owner: \$watch1Owner, name: \$watch1Name\) \{ nameWithOwner \}/);
  assert.deepEqual([io.sent[0].variables.watch1Owner, io.sent[0].variables.watch1Name], ["acme.co", "api-2"]);
  assert.equal("recentError" in r, false);
});

test("a watched repo GitHub can't find becomes recentError; Mine, Needs my review and the others' rows stay", async () => {
  const watch = ["o/web", "o/gone", "o/api"];
  const io = ghIo(() => ({
    data: { ...base, recent0: { issueCount: 1, nodes: [node(5, "o/api")] }, watch0: { nameWithOwner: "o/web" }, watch1: null, watch2: { nameWithOwner: "o/api" } },
    errors: [{ type: "NOT_FOUND", path: ["watch1"], message: "Could not resolve to a Repository with the name 'o/gone'." }],
  }));
  const r = await github.pullRequests({ login: "ann", watch }, io);
  assert.equal(r.recentError, "Couldn't find o/gone");
  assert.deepEqual(r.mine.map((p) => p.id), ["web#1"]);
  assert.deepEqual(r.recent.map((p) => p.id), ["api#5"]);
  assert.deepEqual(r.watched, watch);
});

// A nulled answer carries no chunk's rows, so every watched repo is named as not searched (#100).
test("data nulled by one chunk's error: the error names every watched repo, since no chunk's rows came back", async () => {
  const watch = Array.from({ length: 12 }, (_, i) => `org/repo-${i}`);
  const chunks = recentChunks("ann", watch, "2026-11-30");
  assert.equal(chunks.length, 2);
  const io = ghIo((_v, q) => (/recent0/.test(q)
    ? { data: null, errors: [{ type: "INVALID", path: ["recent0"], message: "The listed repos cannot be searched" }] }
    : { data: base }));
  const r = await github.pullRequests({ login: "ann", watch }, io);
  assert.equal(io.sent.length, 2);
  assert.equal(r.recentError, `Couldn't search ${watch.join(", ")}: The listed repos cannot be searched`);
  assert.deepEqual(r.recent, []);
  assert.deepEqual(r.mine.map((p) => p.id), ["web#1"]);
});

test("data nulled by two chunks failing with the same message: the message shows once (R12)", async () => {
  const watch = Array.from({ length: 12 }, (_, i) => `org/repo-${i}`);
  const msg = "The listed users and repositories cannot be searched";
  const io = ghIo((_v, q) => (/recent0/.test(q)
    ? { data: null, errors: [{ type: "INVALID", path: ["recent0"], message: msg }, { type: "INVALID", path: ["recent1"], message: msg }] }
    : { data: base }));
  const r = await github.pullRequests({ login: "ann", watch }, io);
  assert.equal(io.sent.length, 2);
  assert.equal(r.recentError, `Couldn't search ${watch.join(", ")}: ${msg}`);
});

test("a missing repo beside a failed search nulls the answer: both show, and Mine and Needs my review stay", async () => {
  const watch = Array.from({ length: 12 }, (_, i) => `some-organisation-name/repository-${i}`);
  const chunks = recentChunks("ann", watch, "2026-11-30");
  const gone = chunks[1].repos[0];
  const review = { issueCount: 1, nodes: [node(6, "o/api")] };
  const io = ghIo((_v, q) => (/recent0/.test(q)
    ? { data: null, errors: [{ type: "NOT_FOUND", path: [`watch${watch.indexOf(gone)}`], message: "nope" }, { type: "INVALID", path: ["recent1"], message: "The listed repos cannot be searched" }] }
    : { data: { ...base, review } }));
  const r = await github.pullRequests({ login: "ann", watch }, io);
  assert.equal(io.sent.length, 2);
  assert.equal(r.recentError, `Couldn't find ${gone}; Couldn't search ${watch.join(", ")}: The listed repos cannot be searched`);
  assert.deepEqual(r.recent, []);
  assert.deepEqual(r.mine.map((p) => p.id), ["web#1"]);
  assert.deepEqual(r.needsReview.map((p) => p.id), ["api#6"]);
});

test("an error outside the Recent fields still throws", async () => {
  const io = ghIo(() => ({ data: { ...base, mine: null }, errors: [{ path: ["mine"], message: "boom" }, { path: ["recent0"], message: "x" }] }));
  await assert.rejects(github.pullRequests({ login: "ann", watch: ["o/web"] }, io), /^Error: boom$/);
  const noPath = ghIo(() => ({ data: null, errors: [{ message: "Something went wrong" }] }));
  await assert.rejects(github.pullRequests({ login: "ann", watch: ["o/web"] }, noPath), /Something went wrong/);
});
