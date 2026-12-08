import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { azure, azArgs, azDir, loginCommand, validOrg, boardWiql, boardShape, mapWorkItems, tokenCache, parseAzToken, resetTokens } from "../mods/wayfindr/providers/azure.js";

beforeEach(() => resetTokens()); // az tokens are kept in module memory; each test starts without one
import { parseConfig } from "../mods/wayfindr/config.js";
import { signInStates } from "../mods/wayfindr/flow.js";
import { byColumn } from "../mods/wayfindr/providers/contract.js";

const ORG = "https://dev.azure.com/acme";
const COLUMN_FIELD = "WEF_ABC_Kanban.Column";
const BOARD = {
  name: "Stories",
  fields: { columnField: { referenceName: COLUMN_FIELD } },
  columns: [
    { name: "New", columnType: "incoming", stateMappings: { "User Story": "New", Bug: "New" } },
    { name: "Doing", columnType: "inProgress", stateMappings: { "User Story": "Active", Bug: "Active" } },
    { name: "Review", columnType: "inProgress", stateMappings: { "User Story": "Active", Bug: "Active" } },
    { name: "Closed", columnType: "outgoing", stateMappings: { "User Story": "Closed", Bug: "Closed" } },
  ],
};
const item = (id, f = {}) => ({ id, fields: { "System.Title": `T${id}`, "System.WorkItemType": "User Story", "System.State": "New", ...f } });

test("each Profile gets its own az config folder, passed as argv to a fixed script", () => {
  const work = azArgs("work", ["account", "show"]), home = azArgs("home", ["account", "show"]);
  assert.equal(work[1], home[1]); // the same script
  assert.equal(work[3], "work");
  assert.equal(home[3], "home");
  assert.deepEqual(work.slice(4), ["az", "account", "show"]);
  assert.match(work[1], /AZURE_CONFIG_DIR="\$d" AZURE_DEVOPS_EXT_CONFIG_DIR="\$d\/azuredevops" exec "\$@"/);
  assert.equal(azDir("../x y"), "___x_y");
  assert.equal(loginCommand("work"), "AZURE_CONFIG_DIR=~/.config/wayfindr/azure/work AZURE_DEVOPS_EXT_CONFIG_DIR=~/.config/wayfindr/azure/work/azuredevops az login --allow-no-subscriptions");
});

test("only Azure DevOps organization URLs are accepted", () => {
  for (const ok of ["https://dev.azure.com/acme", "https://dev.azure.com/acme/", "https://acme.visualstudio.com"]) assert.ok(validOrg(ok), ok);
  for (const bad of ["http://dev.azure.com/acme", "https://evil.com/dev.azure.com/acme", "https://dev.azure.com/acme/proj", "https://dev.azure.com.evil.com/x", ""]) assert.ok(!validOrg(bad), bad);
});

test("config: an Azure Board needs project and team", () => {
  const cfg = (ref, org = ORG) => JSON.stringify({ profiles: { w: { runner: "native", accounts: [{ id: "a", provider: "azure", org, projects: ["P"] }], boards: [{ id: "b", account: "a", ref }] } } });
  assert.deepEqual(parseConfig(cfg({ project: "P", team: "T" }), "linux").errors, []);
  assert.match(parseConfig(cfg({ project: "P" }), "linux").errors.join(), /"project" and "team"/);
  assert.match(parseConfig(cfg({ project: "P", team: "T" }, "https://example.com"), "linux").errors.join(), /organization URL/);
});

test("the board's shape: Columns in order, the types it shows, the done states", () => {
  // Each Column keeps its state per type: a Move sets that state (#15).
  assert.deepEqual(boardShape(BOARD), {
    columns: BOARD.columns.map((c) => ({ id: c.name, name: c.name, states: c.stateMappings })),
    types: ["User Story", "Bug"], doneStates: ["Closed"], columnField: COLUMN_FIELD,
  });
});

test("WIQL quotes values and limits done items to recent ones", () => {
  const q = boardWiql({ types: ["User Story", "Bug"], teamField: "System.AreaPath", areas: [{ value: "P\\Team's", includeChildren: true }, { value: "P", includeChildren: false }], doneStates: ["Closed"], orderField: "Microsoft.VSTS.Common.StackRank" });
  assert.equal(q, "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.WorkItemType] IN ('User Story', 'Bug') AND ([System.AreaPath] UNDER 'P\\Team''s' OR [System.AreaPath] = 'P') AND [System.State] <> 'Removed' AND ([System.State] NOT IN ('Closed') OR [System.ChangedDate] >= @Today - 30) ORDER BY [Microsoft.VSTS.Common.StackRank] ASC, [System.Id] ASC");
  assert.throws(() => boardWiql({ types: ["X"], teamField: "Bad]Field", areas: [{ value: "a" }], doneStates: [], orderField: null }), /Unexpected field/);
});

test("work items map to TicketSummaries in their team's Column", () => {
  const [a, b] = mapWorkItems([
    item(7, { [COLUMN_FIELD]: "Review", "System.State": "Active", "System.AssignedTo": { id: "u1", displayName: "Ann Lee" }, "Microsoft.VSTS.Common.Priority": 2 }),
    item(8, { "System.State": "Active" }), // not placed on this board yet: by state
  ], BOARD, { org: ORG, project: "My Proj" });
  assert.deepEqual(a, {
    ref: { id: 7, project: "My Proj", columnField: COLUMN_FIELD }, key: "7", id: "7", title: "T7", type: "User Story", url: `${ORG}/My%20Proj/_workitems/edit/7`,
    columnId: "Review", status: "Active", assignees: [{ id: "u1", name: "Ann Lee" }], priority: "P2",
  });
  assert.equal(b.columnId, "Doing");
  assert.deepEqual(b.assignees, []);
  assert.equal(b.priority, null);
});

// A fake runner and Azure DevOps: records calls, answers by URL.
function fakeIo(profile, routes, { tokenCode = 0 } = {}) {
  const calls = [];
  return {
    calls, profile,
    run: async (cmd, args) => {
      calls.push([cmd, ...args]);
      if (tokenCode) return { code: tokenCode, stdout: "", stderr: "ERROR: Please run 'az login' to setup account." };
      return { code: 0, stdout: args.some((a) => String(a).includes("accessToken")) ? "tok\n4102444800\n" : "2026-11-09 15:00:00\n", stderr: "" };
    },
    fetch: async (url, opts) => {
      calls.push(`${opts.method} ${url}`);
      assert.equal(opts.headers.Authorization, "Bearer tok");
      assert.ok(url.startsWith(`${ORG}/`) && /api-version=7\.1(-preview(\.\d+)?)?($|&)/.test(url), url);
      const hit = Object.entries(routes).find(([k]) => url.includes(k));
      if (!hit) return { status: 404, ok: false, text: async () => JSON.stringify({ message: `no route ${url}` }) };
      const body = typeof hit[1] === "function" ? hit[1](JSON.parse(opts.body ?? "null")) : hit[1];
      return { status: 200, ok: true, text: async () => JSON.stringify(body) };
    },
  };
}

test("board rebuilds the team board: Columns in order, items in backlog order, Mine by identity", async () => {
  let wiql = null;
  const io = fakeIo("work", {
    "_apis/connectionData": { authenticatedUser: { id: "me-id" } },
    "_apis/work/boards/Stories": BOARD,
    "_apis/work/boards?": { value: [{ name: "Stories" }, { name: "Features" }] },
    "teamfieldvalues": { field: { referenceName: "System.AreaPath" }, values: [{ value: "P", includeChildren: true }] },
    "processconfiguration": { typeFields: { Order: { referenceName: "Microsoft.VSTS.Common.StackRank" } } },
    "_apis/wit/wiql": (b) => { wiql = b.query; return { workItems: [{ id: 3 }, { id: 1 }, { id: 2 }] }; },
    "workitemsbatch": (b) => ({ value: b.ids.slice().sort().map((id) => item(id, id === 1 ? { [COLUMN_FIELD]: "Closed", "System.State": "Closed", "System.AssignedTo": { id: "me-id", displayName: "Me" } } : {})) }),
  });
  const board = await azure.board({ org: ORG }, { project: "P", team: "T" }, io);
  assert.equal(board.title, "T · Stories");
  assert.equal(board.url, `${ORG}/P/_boards/board/t/T/Stories`);
  assert.equal(board.me, "me-id");
  assert.deepEqual(board.columns.map((c) => c.name), ["New", "Doing", "Review", "Closed"]);
  assert.deepEqual(board.tickets.map((t) => t.id), ["3", "1", "2"]);
  assert.deepEqual(byColumn(board).map((g) => g.tickets.map((t) => t.id)), [["3", "2"], [], [], ["1"]]);
  assert.deepEqual(byColumn(board, { mine: true }).map((g) => g.tickets.length), [0, 0, 0, 1]);
  assert.match(wiql, /\[System.AreaPath\] UNDER 'P'/);
  assert.match(wiql, /ORDER BY \[Microsoft.VSTS.Common.StackRank\]/);
  // a fresh token for the refresh, through this Profile's az folder (R3)
  const tokenCall = io.calls.find((c) => Array.isArray(c));
  assert.deepEqual(tokenCall.slice(0, 1), ["sh"]);
  assert.equal(tokenCall[4], "work");
  assert.ok(!io.calls.flat().some((c) => String(c).includes("tok") && !String(c).includes("token")), "the token is never on a command line");
});

test("sign-in states: ok, not signed in with this Profile's login command, az unreachable", async () => {
  assert.deepEqual(await azure.signInState({}, fakeIo("work", {})), { ok: true });
  assert.deepEqual(await azure.signInState({}, fakeIo("work", {}, { tokenCode: 1 })), { ok: false, reason: "Not signed in to Azure for this Profile", command: loginCommand("work") });
  assert.equal((await azure.signInState({}, fakeIo("work", {}, { tokenCode: 127 }))).command, null);
});

test("two Profiles' sign-in checks use different az folders", async () => {
  const profile = (name) => ({ name, accounts: [{ id: "ado", provider: "azure", org: ORG, projects: [] }], boards: [] });
  const work = fakeIo("work", {}), home = fakeIo("home", {});
  await signInStates(profile("work"), work);
  await signInStates(profile("home"), home);
  assert.equal(work.calls[0][4], "work");
  assert.equal(home.calls[0][4], "home");
});

test("a refused login tells how to sign in, and the kept token goes", async () => {
  const io = fakeIo("work", {});
  io.fetch = async () => ({ status: 401, ok: false, text: async () => "" });
  await assert.rejects(azure.board({ org: ORG }, { project: "P", team: "T", board: "Stories" }, io), /refused the login.*az login/);
  await assert.rejects(azure.board({ org: ORG }, { project: "P", team: "T", board: "Stories" }, io), /refused the login/);
  assert.equal(io.calls.filter((c) => Array.isArray(c)).length, 2, "az was asked again after the refusal");
});

test("one az token serves a Profile's calls until it nears its end", async () => {
  const io = fakeIo("work", {});
  await azure.boards({ org: ORG }, io).catch(() => {});
  await azure.boards({ org: ORG }, io).catch(() => {});
  assert.equal(io.calls.filter((c) => Array.isArray(c)).length, 1, "the second call reused the token");
  const other = fakeIo("home", {});
  await azure.boards({ org: ORG }, other).catch(() => {});
  assert.equal(other.calls.filter((c) => Array.isArray(c)).length, 1, "another Profile asks its own az");
});

import { linkedPrs, mapPr, mapComments, mapTicket, ticketFields, fieldLabel } from "../mods/wayfindr/providers/azure.js";

test("a GitHub PR relation is anchored and rebuilt, so it can't carry a second link (security F4)", () => {
  const l = linkedPrs([
    { rel: "Hyperlink", url: "https://github.com/a/b/pull/1>)[Open](file:///C:/x.exe)" },
    { rel: "Hyperlink", url: "https://github.com/a/b/pull/2 [Open](file:///C:/x.exe)" },
    { rel: "Hyperlink", url: "https://github.com/a/b/pull/3/files?w=1#x" },
  ]);
  assert.deepEqual(l.github.map((p) => p.url), ["https://github.com/a/b/pull/3"]);
});

test("markdown comments lose non-http links", () => {
  const c = mapComments({ comments: [{ createdDate: "1", format: "markdown", text: "[x](file:///C:/x.exe) [y](https://y)" }] }, "u");
  assert.equal(c.comments[0].body, "x [y](https://y)");
});

test("linked PRs: Azure ones by id, GitHub ones by URL only, commits ignored", () => {
  const l = linkedPrs([
    { rel: "ArtifactLink", url: "vstfs:///Git/PullRequestId/p%2Fr%2F8084" },
    { rel: "ArtifactLink", url: "vstfs:///Git/PullRequestId/p%2Fr%2F8084" },
    { rel: "ArtifactLink", url: "vstfs:///Git/Commit/p%2fr%2fabc" },
    { rel: "Hyperlink", url: "https://github.com/acme/web/pull/12" },
    { rel: "ArtifactLink", url: "vstfs:///GitHub/PullRequest/conn%2F7" },
  ]);
  assert.deepEqual(l.azure, [8084]);
  assert.deepEqual(l.github.map((p) => [p.id, p.url]), [["web#12", "https://github.com/acme/web/pull/12"], ["GitHub #7", null]]);
  assert.deepEqual(mapPr({ pullRequestId: 8084, title: "Fix", status: "completed", isDraft: false, repository: { name: "client", webUrl: "https://dev.azure.com/o/P/_git/client" } }),
    { id: "client!8084", title: "Fix", url: "https://dev.azure.com/o/P/_git/client/pullrequest/8084", state: "merged", draft: false });
  assert.equal(mapPr({ pullRequestId: 1, status: "active", isDraft: true, repository: {} }).state, "open");
});

test("comments are oldest first, HTML converted, markdown kept, the rest counted", () => {
  const c = mapComments({ totalCount: 5, comments: [
    { createdDate: "2026-11-05T00:00:00Z", createdBy: { displayName: "B" }, format: "markdown", text: "- new" },
    { createdDate: "2024-09-19T00:00:00Z", createdBy: { displayName: "A" }, format: "html", text: "<div><b>old</b></div>" },
  ] }, "u");
  assert.deepEqual(c.comments.map((x) => [x.author, x.body]), [["A", "**old**"], ["B", "- new"]]);
  assert.equal(c.moreComments, 3);
  assert.equal(c.comments[0].url, "u");
});

test("a Bug shows its repro steps as the description; acceptance criteria are their own section", () => {
  const bug = mapTicket({ id: 5, fields: { "System.WorkItemType": "Bug", "System.Title": "Crash", "System.Description": "<p>ignored</p>",
    "Microsoft.VSTS.TCM.ReproSteps": "<ol><li>open</li></ol>", "System.Tags": "a; b ", [COLUMN_FIELD]: "Doing", "System.State": "Active" } },
  { org: ORG, project: "P", columnField: COLUMN_FIELD });
  assert.equal(bug.description, "1. open");
  assert.equal(bug.descriptionLabel, "Repro steps");
  assert.equal(bug.acceptanceCriteria, null);
  assert.deepEqual(bug.tags, ["a", "b"]);
  assert.equal(bug.column, "Doing");
  const story = mapTicket({ id: 6, fields: { "System.WorkItemType": "User Story", "System.Description": "<p>As a user</p>",
    "Microsoft.VSTS.Common.AcceptanceCriteria": "<div>GIVEN x</div>", "System.BoardColumn": "Review" } }, { org: ORG, project: "P" });
  assert.equal(story.description, "As a user");
  assert.equal(story.descriptionLabel, "Description");
  assert.equal(story.acceptanceCriteria, "GIVEN x");
  assert.equal(story.column, "Review");
  assert.equal(story.url, `${ORG}/P/_workitems/edit/6`);
});

test("ticket fetches the item, parent, comments (pinned preview version) and linked PRs", async () => {
  const io = fakeIo("work", {
    "workitems/9?$expand=relations": { id: 9, fields: { "System.WorkItemType": "User Story", "System.Title": "T9", "System.Parent": 3 },
      relations: [{ rel: "ArtifactLink", url: "vstfs:///Git/PullRequestId/p%2Fr%2F44" }] },
    "workitems/3?fields": { id: 3, fields: { "System.Title": "Epic", "System.TeamProject": "Q" } },
    "/comments?": { totalCount: 1, comments: [{ createdDate: "2026-01-01", createdBy: { displayName: "A" }, format: "html", text: "<p>hi</p>" }] },
    "pullrequests/44": { pullRequestId: 44, title: "PR", status: "active", repository: { name: "r", webUrl: `${ORG}/P/_git/r` } },
  });
  const t = await azure.ticket({ org: ORG }, { id: 9, project: "P", columnField: COLUMN_FIELD }, io);
  assert.deepEqual(t.parent, { id: "3", title: "Epic", url: `${ORG}/Q/_workitems/edit/3` });
  assert.deepEqual(t.comments.map((c) => c.body), ["hi"]);
  assert.deepEqual(t.pullRequests.map((p) => [p.id, p.state]), [["r!44", "open"]]);
  assert.ok(io.calls.some((c) => typeof c === "string" && c.includes("/comments?") && c.includes("api-version=7.1-preview.4")));
  await assert.rejects(azure.ticket({ org: ORG }, { id: "1 or 1=1", project: "P" }, io), /no work item/);
});

test("review maps a same-repo PR and rejects one from a fork", async () => {
  const pr = { sourceRefName: "refs/heads/feat/x", targetRefName: "refs/heads/main", description: "d", repository: { id: "r1" } };
  const routes = (d) => ({ "pullRequests/5/workitems": { value: [{ id: 7 }] }, "_apis/git/pullrequests/5": d, "_apis/wit/workitems?ids=7": { value: [item(7)] } });
  const row = { key: "r1!5", repo: "P/r" };
  const r = await azure.review({ org: ORG }, row, fakeIo("work", routes(pr)));
  assert.equal(r.branch, "feat/x");
  assert.equal(r.target, "main");
  assert.equal(r.fork, false);
  assert.deepEqual(r.criteria.map((c) => c.id), ["7"]);
  const forked = { ...pr, forkSource: { name: "refs/heads/feat/x", repository: { id: "r2" } } };
  await assert.rejects(azure.review({ org: ORG }, row, fakeIo("work", routes(forked))), /comes from a fork/);
});

test("a custom process's Bug: the text comes from its Custom.* text field, and the other fields are rows", () => {
  const f = { "System.WorkItemType": "Bug", "System.Title": "Cut off", "Custom.Summary": "<div><span>All of the &quot;Filter by&quot; fields</span></div>",
    "Custom.ApplicableLanguages": "ANZ;CAE", "Custom.Developer": { displayName: "Dev One", id: "d1" }, "Custom.Finder": { displayName: "", uniqueName: "f@x" },
    "Microsoft.VSTS.Common.Severity": "4 - Low", "Microsoft.VSTS.Scheduling.StoryPoints": 3, "System.IterationPath": "DevCore\\Sprint 11.23", "System.BoardColumnDone": false,
    "Custom.Empty": "", "Custom.Flag": true };
  const t = mapTicket({ id: 9, fields: f }, { org: ORG, project: "P" });
  assert.equal(t.description, 'All of the "Filter by" fields');
  assert.equal(t.descriptionLabel, "Summary");
  assert.deepEqual(t.fields, [{ label: "Severity", value: "4 - Low" }, { label: "Story points", value: "3" }, { label: "Iteration", value: "Sprint 11.23" },
    { label: "Applicable languages", value: "ANZ;CAE" }, { label: "Developer", value: "Dev One" }, { label: "Finder", value: "f@x" }, { label: "Flag", value: "Yes" }]);
  // System.Description wins over the custom field; a Bug's repro steps win over both.
  const d = mapTicket({ id: 10, fields: { ...f, "System.Description": "<p>plain</p>" } }, { org: ORG, project: "P" });
  assert.equal(d.description, "plain"); assert.equal(d.descriptionLabel, "Description");
  assert.equal(d.fields.find((x) => x.label === "Summary")?.value, 'All of the "Filter by" fields');
  const r = mapTicket({ id: 11, fields: { ...f, "Microsoft.VSTS.TCM.ReproSteps": "<p>steps</p>" } }, { org: ORG, project: "P" });
  assert.equal(r.description, "steps"); assert.equal(r.descriptionLabel, "Repro steps");
  assert.equal(fieldLabel("Custom.Steps_ToRepro"), "Steps to repro");
  assert.deepEqual(ticketFields({}), []);
});

test("an az token is reused until five minutes before it ends, and forgotten on a refusal", () => {
  const c = tokenCache(), m = 60_000;
  c.put("p|org", "Bearer x", 100 * m, 40 * m);
  assert.equal(c.get("p|org", 50 * m), "Bearer x");
  assert.equal(c.get("p|org", 94 * m), "Bearer x");
  assert.equal(c.get("p|org", 96 * m), null, "too close to its end");
  assert.equal(c.get("q|org", 50 * m), null, "another Profile has its own");
  c.forget("p|org");
  assert.equal(c.get("p|org", 50 * m), null);
  c.put("p|org", "Bearer y", 44 * m, 40 * m);
  assert.equal(c.size(), 0, "a token about to end isn't kept");
});

test("az's token answer: the token, then expires_on in seconds when az gives it", () => {
  assert.deepEqual(parseAzToken("abc\n1764700000\n"), { token: "abc", until: 1764700000000 });
  assert.deepEqual(parseAzToken("abc\nNone\n"), { token: "abc", until: null });
  assert.deepEqual(parseAzToken("abc"), { token: "abc", until: null });
  assert.equal(parseAzToken(""), null);
  assert.equal(parseAzToken("\n1764700000"), null);
});

// Recent (#101): one request per watched repo.
const RNOW = Date.parse("2026-12-07T03:00:00Z");
const rpr = (id, project, repo, created, by = "u-bob") => ({ pullRequestId: id, title: `T${id}`, status: "active", isDraft: false, creationDate: created,
  createdBy: { id: by, displayName: by }, repository: { id: `r-${repo}`, name: repo, project: { name: project } } });

function recentIo(byRepo) {
  const urls = [];
  return {
    urls, profile: "work", now: () => RNOW,
    run: async () => ({ code: 0, stdout: "tok\n", stderr: "" }),
    fetch: async (url) => {
      urls.push(url);
      const u = new URL(url);
      let body, status = 200;
      if (u.pathname.endsWith("/_apis/connectionData")) body = { authenticatedUser: { id: "u-me" } };
      else if (u.pathname.endsWith("/_apis/projects")) body = { value: [] };
      else if (u.pathname.includes("/_apis/git/repositories/")) {
        const parts = u.pathname.split("/"), key = `${decodeURIComponent(parts[2])}/${decodeURIComponent(parts[6])}`;
        if (byRepo[key] instanceof Error) { status = 404; body = { message: byRepo[key].message }; } else body = { value: byRepo[key] ?? [] };
      } else body = { value: [] };
      return { status, ok: status < 400, text: async () => JSON.stringify(body) };
    },
  };
}

test("Azure Recent: one request per watched repo with the created-time range, own and old rows dropped", async () => {
  const io = recentIo({
    "My P/web": [rpr(1, "My P", "web", "2026-12-06T10:00:00.1234567Z"), rpr(2, "My P", "web", "2026-12-05T00:00:00Z", "u-me"), rpr(3, "My P", "web", "2026-11-29T00:00:00Z")],
    "Q/api": [rpr(4, "Q", "api", "2026-12-07T01:00:00Z")],
  });
  const r = await azure.pullRequests({ org: ORG, projects: [], watch: ["My P/web", "Q/api"] }, io);
  const calls = io.urls.filter((u) => u.includes("/_apis/git/repositories/"));
  assert.equal(calls.length, 2);
  const u = new URL(calls[0]);
  assert.equal(u.pathname, "/acme/My%20P/_apis/git/repositories/web/pullrequests");
  assert.equal(u.searchParams.get("searchCriteria.status"), "active");
  assert.equal(u.searchParams.get("searchCriteria.queryTimeRangeType"), "created");
  assert.equal(u.searchParams.get("searchCriteria.minTime"), "2026-11-30T03:00:00.000Z");
  assert.equal(u.searchParams.get("$top"), "100");
  assert.deepEqual(r.recent.map((p) => p.id), ["api!4", "web!1"]);
  assert.deepEqual(r.watched, ["My P/web", "Q/api"]);
  assert.equal(r.more.recent, 0);
  assert.equal("recentError" in r, false);
});

test("Azure Recent: a failing repo sets recentError and the others still list", async () => {
  const io = recentIo({ "P/gone": new Error("TF401019: The Git repository gone does not exist"), "P/web": [rpr(1, "P", "web", "2026-12-06T00:00:00Z")], "P/old": new Error("nope") });
  const r = await azure.pullRequests({ org: ORG, watch: ["P/gone", "P/web", "P/old"] }, io);
  assert.deepEqual(r.recent.map((p) => p.id), ["web!1"]);
  assert.equal(r.recentError, "Couldn't list P/gone: TF401019: The Git repository gone does not exist; Couldn't list P/old: nope");
});

test("Azure Recent: nothing watched, no repo requests and an empty Recent", async () => {
  const io = recentIo({});
  const r = await azure.pullRequests({ org: ORG }, io);
  assert.equal(io.urls.some((u) => u.includes("/_apis/git/repositories/")), false);
  assert.deepEqual([r.recent, r.watched], [[], []]);
});

test("RF3: Azure Recent over 100 rows counts the rest, a lower bound", async () => {
  const rows = (repo) => Array.from({ length: 80 }, (_, j) => rpr(repo === "web" ? j + 1 : j + 1001, "P", repo, `2026-12-0${1 + (j % 6)}T00:00:00Z`));
  const io = recentIo({ "P/web": rows("web"), "P/api": rows("api") });
  const r = await azure.pullRequests({ org: ORG, watch: ["P/web", "P/api"] }, io);
  assert.equal(r.recent.length, 100);
  assert.equal(r.more.recent, 60);
});
