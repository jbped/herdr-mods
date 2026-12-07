import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig, defaultRunner } from "../mods/wayfindr/config.js";

const good = {
  activeProfile: "work",
  profiles: {
    work: {
      runner: "wsl:Ubuntu",
      accounts: [
        { id: "gh", provider: "github", login: "me" },
        { id: "ado", provider: "azure", org: "https://dev.azure.com/x", projects: ["P"] },
      ],
      repos: [{ id: "fe", path: "/src/fe" }],
      boards: [{ id: "b", account: "ado", ref: { project: "P", team: "T" }, repos: ["fe"], trackedStatuses: ["New", "Active"] }],
    },
    personal: { accounts: [] },
  },
};
const parse = (o, platform = "linux") => parseConfig(JSON.stringify(o), platform);

test("a valid config gives the active profile", () => {
  const r = parse(good);
  assert.deepEqual(r.errors, []);
  assert.equal(r.profile.name, "work");
  assert.equal(r.profile.runner, "wsl:Ubuntu");
  assert.deepEqual(r.profileNames, ["work", "personal"]);
});

test("invalid JSON is reported, not thrown", () => {
  const r = parseConfig("{ nope", "linux");
  assert.equal(r.profile, null);
  assert.match(r.errors[0], /Not valid JSON/);
});

test("runner defaults by platform", () => {
  assert.equal(defaultRunner("windows"), "wsl:Ubuntu");
  assert.equal(defaultRunner("linux"), "native"); // Herdr's This computer inside WSL counts as linux
  assert.equal(parse({ profiles: { p: {} } }, "macos").profile.runner, "native");
});

test("activeProfile falls back to the first profile", () => {
  assert.equal(parse({ profiles: { a: {}, b: {} } }).profile.name, "a");
});

test("missing activeProfile target is an error", () => {
  const r = parse({ ...good, activeProfile: "nope" });
  assert.equal(r.profile, null);
  assert.ok(r.errors.some((e) => e.startsWith("activeProfile")));
});

test("secret fields are rejected anywhere", () => {
  const o = structuredClone(good);
  o.profiles.work.accounts[0].token = "x";
  const r = parse(o);
  assert.ok(r.errors.some((e) => /accounts\[0\]\.token/.test(e)));
  // "path" must not be mistaken for "pat"
  assert.ok(!r.errors.some((e) => /\.path/.test(e)));
});

test("a secret under a near-miss key is rejected, the variable-name keys are not (security F8)", () => {
  const o = structuredClone(good);
  Object.assign(o.profiles.work.accounts[0], { clickupToken: "pk_1_X", azurePat: "x", api_key: "x", "my-secret": "x" });
  const e = parse(o).errors.join("\n");
  for (const k of ["clickupToken", "azurePat", "api_key", "my-secret"]) assert.match(e, new RegExp(`\\.${k}: Wayfindr doesn't store secrets.*patEnv.*tokenEnv`));
  const ok = parse({ profiles: { p: { accounts: [{ id: "a", provider: "azure", org: "https://dev.azure.com/o", patEnv: "ADO_PAT" }, { id: "c", provider: "clickup", tokenEnv: "CU_TOKEN" }] } } });
  assert.deepEqual(ok.errors, []);
});

test("boards must reference known accounts and repos", () => {
  const o = structuredClone(good);
  o.profiles.work.boards[0].account = "zzz";
  o.profiles.work.boards[0].repos = ["nope"];
  const r = parse(o);
  assert.ok(r.errors.some((e) => /no account "zzz"/.test(e)));
  assert.ok(r.errors.some((e) => /no repo "nope"/.test(e)));
});

test("provider-specific account fields are required", () => {
  const r = parse({ profiles: { p: { accounts: [{ id: "a", provider: "github" }, { id: "b", provider: "azure", projects: "P" }, { id: "c", provider: "jira" }] } } });
  assert.ok(r.errors.some((e) => /\.login/.test(e)));
  assert.ok(r.errors.some((e) => /\.org/.test(e)));
  assert.ok(r.errors.some((e) => /\.projects/.test(e)));
  assert.ok(r.errors.some((e) => /\.provider/.test(e)));
  // projects is optional (Settings finds Boards across the organization); prRepos names must be "a/b"
  assert.deepEqual(parse({ profiles: { p: { accounts: [{ id: "b", provider: "azure", org: "https://dev.azure.com/x" }] } } }).errors, []);
  assert.ok(parse({ profiles: { p: { accounts: [{ id: "a", provider: "github", login: "x", prRepos: { mode: "ignored", ignored: ["nope"] } }] } } }).errors.some((e) => /prRepos/.test(e)));
});

test("duplicate ids and bad runners are errors", () => {
  const r = parse({ profiles: { p: { runner: "docker", accounts: [{ id: "a", provider: "github", login: "x" }, { id: "a", provider: "github", login: "y" }] } } });
  assert.ok(r.errors.some((e) => /runner/.test(e)));
  assert.ok(r.errors.some((e) => /used twice/.test(e)));
});

test("notifications default to on every 5 minutes with new Pull Request toasts, and bad values are reported", () => {
  assert.deepEqual(parse(good).profile.notifications, { enabled: true, minutes: 5, newPullRequests: true });
  const p = (n) => parse({ profiles: { p: { notifications: n } } });
  assert.deepEqual(p({ enabled: false, minutes: 15 }).profile.notifications, { enabled: false, minutes: 15, newPullRequests: true });
  assert.deepEqual(p({ minutes: 60 }).profile.notifications, { enabled: true, minutes: 60, newPullRequests: true });
  assert.deepEqual(p({ newPullRequests: false }).profile.notifications, { enabled: true, minutes: 5, newPullRequests: false });
  for (const bad of [{ minutes: 0 }, { minutes: 61 }, { minutes: 2.5 }, { minutes: "5" }, { enabled: "yes" }, [], { newPullRequests: "no" }, { newPullRequests: 0 }]) {
    assert.deepEqual(p(bad).errors, ['profiles.p.notifications: { "enabled": true | false, "minutes": 1..60, "newPullRequests": true | false }'], JSON.stringify(bad));
  }
});

test("a Repo's checkout is worktree by default, branch when set, and anything else is an error", () => {
  const p = (c) => parse({ profiles: { p: { repos: [{ id: "r", path: "/x", ...c }] } } });
  assert.equal(p({}).profile.repos[0].checkout, "worktree");
  assert.equal(p({ checkout: "branch" }).profile.repos[0].checkout, "branch");
  assert.deepEqual(p({ checkout: "x" }).errors, ['profiles.p.repos[0].checkout: "worktree" (a detached worktree, the default) or "branch" (the branch in the clone itself)']);
  assert.equal(p({ checkout: "branch" }).config.profiles.p.repos[0].checkout, "branch");
  assert.equal(p({}).config.profiles.p.repos[0].checkout, undefined); // the raw config is left as read
});

test("a Repo's worktrees is wranglr by default, herdr, beside or a folder when set, and empty or not text is an error", () => {
  const p = (c) => parse({ profiles: { p: { repos: [{ id: "r", path: "/x", ...c }] } } });
  assert.equal(p({}).profile.repos[0].worktrees, "wranglr");
  assert.equal(p({ worktrees: "herdr" }).profile.repos[0].worktrees, "herdr");
  assert.equal(p({ worktrees: "beside" }).profile.repos[0].worktrees, "beside");
  assert.equal(p({ worktrees: "D:\\wt" }).profile.repos[0].worktrees, "D:\\wt");
  for (const bad of ["", 3, ["/x"]]) assert.deepEqual(p({ worktrees: bad }).errors, ['profiles.p.repos[0].worktrees: "wranglr" (Wranglr\'s rule for the Repo, the default), "herdr" (Herdr\'s worktrees folder), "beside" (next to the clone) or a folder'], JSON.stringify(bad));
  assert.equal(p({}).config.profiles.p.repos[0].worktrees, undefined); // the raw config is left as read
});

test("a Profile's machine is null when absent, a string when set, and an error otherwise", () => {
  assert.equal(parse({ profiles: { p: {} } }).profile.machine, null);
  assert.equal(parse({ profiles: { p: { machine: "wsl" } } }).profile.machine, "wsl");
  assert.equal(parse({ profiles: { p: { machine: "" } } }).profile.machine, "");
  assert.ok(parse({ profiles: { p: { machine: 3 } } }).errors.some((e) => /machine/.test(e)));
});

test("vimKeys: a top-level boolean, default false, anything else an error (D13)", async () => {
  const { parseConfig } = await import("../mods/wayfindr/config.js");
  const { setVimKeys } = await import("../mods/wayfindr/settings.js");
  const base = { profiles: { work: { runner: "native", accounts: [], repos: [], boards: [] } } };
  assert.equal(parseConfig(JSON.stringify(base), "windows").vimKeys, false);
  assert.equal(parseConfig(JSON.stringify({ ...base, vimKeys: true }), "windows").vimKeys, true);
  const bad = parseConfig(JSON.stringify({ ...base, vimKeys: "yes" }), "windows");
  assert.ok(bad.errors.some((e) => e.startsWith("vimKeys:")));
  const on = setVimKeys(base, true);
  assert.equal(on.vimKeys, true);
  assert.equal(base.vimKeys, undefined); // the original stays as read
  assert.equal(setVimKeys(on, false).vimKeys, false);
  assert.equal(parseConfig(JSON.stringify(on), "windows").errors.length, 0);
});

test("parseConfig checks templates.launch.phases and a Board's launch.phases (#56 D9)", () => {
  const cfg = (templates, launch) => parseConfig(JSON.stringify({ templates, profiles: { p: { accounts: [{ id: "a", provider: "github", login: "u" }], boards: [{ id: "b", account: "a", ref: { owner: "o", number: 1 }, launch }] } } }), "linux");
  assert.deepEqual(cfg({ launch: { phases: ["plan", "build", "test", "review", "pr"] } }, { phases: ["build", "pr"] }).errors, []);
  assert.ok(cfg({ launch: { phases: ["review", "build"] } }).errors.some((e) => /^templates\.launch\.phases: /.test(e)));
  assert.ok(cfg(undefined, { phases: ["done"] }).errors.some((e) => /boards\[0\]\.launch\.phases: /.test(e)));
});

test("templates.reviewers: a list of named reviewers with prompts and agent fields (#57 D4)", async () => {
  const { reviewersOf, DEFAULT_REVIEWERS } = await import("../mods/wayfindr/launch.js");
  const cfg = (reviewers) => JSON.stringify({ profiles: { w: {} }, templates: { reviewers } });
  assert.deepEqual(parseConfig(cfg([{ name: "spec", prompt: "p" }, { name: "perf", prompt: "q", agent: "codex", model: "o3", args: ["--x"] }]), "linux").errors, []);
  const errs = parseConfig(cfg([{ name: "two words", prompt: "p" }, { name: "a", prompt: "" }, { name: "a", prompt: "p", agent: "rm -rf" }, 3]), "linux").errors;
  assert.ok(errs.some((e) => e.startsWith("templates.reviewers[0].name")));
  assert.ok(errs.some((e) => e.startsWith("templates.reviewers[1].prompt")));
  assert.ok(errs.some((e) => e.startsWith("templates.reviewers[2].name") && e.includes("twice")));
  assert.ok(errs.some((e) => e.startsWith("templates.reviewers[2].agent")));
  assert.ok(errs.some((e) => e.startsWith("templates.reviewers[3]")));
  assert.ok(parseConfig(cfg([]), "linux").errors.some((e) => e.startsWith("templates.reviewers")));
  assert.deepEqual(reviewersOf({}).map((r) => r.name), ["spec", "quality", "security"]);
  assert.equal(reviewersOf({ reviewers: [{ name: "x", prompt: "y" }] })[0].name, "x");
  assert.equal(DEFAULT_REVIEWERS.length, 3);
});

// Watched repos (#101)
const withWatch = (account) => parse({ profiles: { p: { accounts: [account] } } }).errors;
const WATCH_ERR = 'profiles.p.accounts[0].watch: a list of up to 30 "owner/name" (GitHub) or "project/repo" (Azure) names';

test("watch on GitHub takes owner/name names only, so nothing else reaches the search text", () => {
  const gh = (watch) => withWatch({ id: "gh", provider: "github", login: "ann", watch });
  assert.deepEqual(gh(["o/web", "my-org/api.v2", "x/a_b-c.d"]), []);
  assert.deepEqual(gh([]), []);
  for (const bad of [["o/web repo:x"], ["web"], ["o/"], ["/web"], ["o/w/x"], ["o_x/web"], [""], [3], "o/web"]) assert.deepEqual(gh(bad), [WATCH_ERR], JSON.stringify(bad));
});

test("watch on Azure takes project/repo names, the repo after the last '/'", () => {
  const ado = (watch) => withWatch({ id: "ado", provider: "azure", org: "https://dev.azure.com/x", watch });
  assert.deepEqual(ado(["My Proj/web", "P/api"]), []);
  for (const bad of [["web"], ["/web"], ["P/"], ["P/web/"], [""]]) assert.deepEqual(ado(bad), [WATCH_ERR], JSON.stringify(bad));
});

test("watch refuses duplicates (case ignored) and more than 30 names", () => {
  const gh = (watch) => withWatch({ id: "gh", provider: "github", login: "ann", watch });
  assert.deepEqual(gh(["o/web", "o/web"]), [WATCH_ERR]);
  assert.deepEqual(gh(["o/web", "O/Web"]), [WATCH_ERR]);
  const names = (n) => Array.from({ length: n }, (_, i) => `o/r${i}`);
  assert.deepEqual(gh(names(30)), []);
  assert.deepEqual(gh(names(31)), [WATCH_ERR]);
});

test("a GitHub watch list that needs more than 8 searches is refused", () => {
  const long = (i) => `some-organisation-name/a-fairly-long-repository-name-${String(i).padStart(2, "0")}`; // 2 to a search
  const gh = (watch) => withWatch({ id: "gh", provider: "github", login: "ann", watch });
  assert.deepEqual(gh(Array.from({ length: 16 }, (_, i) => long(i))), []);
  assert.deepEqual(gh(Array.from({ length: 17 }, (_, i) => long(i))), ["profiles.p.accounts[0].watch: these names need more than 8 searches. Watch fewer repos."]);
});

test("ClickUp refuses watch", () => {
  assert.deepEqual(withWatch({ id: "cu", provider: "clickup", watch: [] }), ["profiles.p.accounts[0].watch: ClickUp has no Pull Requests to watch"]);
  assert.deepEqual(withWatch({ id: "cu", provider: "clickup" }), []);
});

test("RF4: a name part equal to . or .. is refused for both Providers", () => {
  const gh = (watch) => withWatch({ id: "gh", provider: "github", login: "ann", watch });
  const ado = (watch) => withWatch({ id: "ado", provider: "azure", org: "https://dev.azure.com/x", watch });
  for (const bad of ["o/.", "o/.."]) assert.deepEqual(gh([bad]), [WATCH_ERR], bad);
  assert.deepEqual(gh(["a/.b", "a/b.", "a/..b"]), []);
  for (const bad of ["./y", "../x", "P/.", "P/..", "./.", "a b/.."]) assert.deepEqual(ado([bad]), [WATCH_ERR], bad);
  assert.deepEqual(ado(["P/.b", "P/b.", ".P/x"]), []);
});
