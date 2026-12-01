// Launch in one call, the card's script and the handoff file (#59).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CARD_SH, parseCard, ORIGINS_SH, parseOrigins, LAUNCH_SH, parseScript, handoffText, parseHandoff, handoffOf, handoffFile, launchPrompt,
  templateErrors, resolveTemplate, DEFAULT_LAUNCH } from "../mods/wayfindr/launch.js";
import { existingWorktrees, makeLaunchWorktrees, readOrigins, originsToRead, placementFor } from "../mods/wayfindr/flow.js";
import { parseConfig } from "../mods/wayfindr/config.js";

const sh = (cmd, cwd, env) => spawnSync("sh", ["-c", cmd], { cwd, env, encoding: "utf8" });
const hostForm = (p) => spawnSync("sh", ["-c", 'if command -v wslpath >/dev/null 2>&1; then wslpath -w "$0"; else printf %s "$0"; fi', p], { encoding: "utf8" }).stdout.trim();
function fixture() {
  const home = mkdtempSync(join(tmpdir(), "wf-handoff-"));
  const env = { ...process.env, HOME: home, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  const r = sh("git init -q --bare -b main origin.git && git clone -q origin.git clone 2>/dev/null && cd clone && git checkout -q -b main && git commit -q --allow-empty -m one && git push -q origin main && git remote set-head origin main", home, env);
  assert.equal(r.status, 0, r.stderr);
  const calls = [];
  const io = { run: async (cmd, args) => { calls.push(args[2]); const p = spawnSync(cmd, args, { env, encoding: "utf8" }); return { code: p.status, stdout: p.stdout, stderr: p.stderr }; } };
  return { home, io, env, calls, clone: join(home, "clone") };
}

test("parseCard and parseOrigins read sample output (#59 D1, D2)", () => {
  assert.deepEqual(parseCard("folder 8175-retries\nrepo api\tC:\\wt\\8175-retries\\api\texists\r\nrepo web\t/home/u/wt/8175-retries/web\tnew\nrepo bad\t\tnew\nnoise\n"), {
    folder: "8175-retries",
    repos: [{ name: "api", path: "C:\\wt\\8175-retries\\api", exists: true }, { name: "web", path: "/home/u/wt/8175-retries/web", exists: false }, { name: "bad", path: "", exists: false }],
  });
  assert.deepEqual(parseOrigins("C:\\src\\api\thttps://github.com/o/api.git\n/src/web\t\r\nno-tab\n"), { "C:\\src\\api": "https://github.com/o/api.git", "/src/web": "" });
});

test("ORIGINS_SH reads every clone's origin in one call; placementFor makes none (#59 D1)", async () => {
  const { home, io, calls, clone } = fixture();
  assert.equal(sh("git init -q bare-repo", home).status, 0);
  const got = await readOrigins([clone, join(home, "bare-repo"), join(home, "nothing")], io);
  assert.deepEqual(got, { [clone]: join(home, "origin.git"), [join(home, "bare-repo")]: "" });
  assert.equal(calls.length, 1);
  assert.deepEqual(await readOrigins([], io), {}); assert.equal(calls.length, 1); // nothing to read: no call
  const wr = { worktrees: "../wt/{branch}/{repo}", repos: {} };
  assert.deepEqual(originsToRead([{ path: clone }, { path: clone }, { path: "/x", worktrees: "herdr" }], wr, {}), [clone]);
  assert.deepEqual(originsToRead([{ path: clone }], wr, got), []); // cached
  assert.deepEqual(originsToRead([{ path: clone }], { worktrees: ".worktrees/{branch}", repos: {} }, {}), []); // the rule can't depend on it
  assert.equal(placementFor({ path: clone }, wr, got), "at:" + join(home, "wt/{branch}/origin"));
  assert.equal(calls.length, 1);
});

test("CARD_SH prints the folder and each repo's worktree as the host spells it, exists or new, in one call (#59 D2)", async () => {
  const { home, io, calls, clone } = fixture();
  const repos = [{ path: clone, name: "api", worktrees: "herdr" }, { path: "Z:\\nowhere", name: "gone", worktrees: "herdr" }];
  const before = await existingWorktrees("8175-", "8175-retries", repos, io);
  assert.equal(calls.length, 1);
  assert.deepEqual(before, { folder: "8175-retries", names: [], repos: [{ name: "api", path: hostForm(join(home, ".herdr/worktrees/8175-retries/api")), exists: false }, { name: "gone", path: "", exists: false }] });
  await makeLaunchWorktrees("8175-", "8175-retries", repos.slice(0, 1), io);
  const after = await existingWorktrees("8175-", "8175-new-title", repos, io);
  assert.equal(after.folder, "8175-retries"); assert.deepEqual(after.names, ["api"]); assert.equal(after.repos[0].exists, true);
});

test("LAUNCH_SH reuses a worktree without a fetch, notes a failed fetch and still makes the worktree, and prints cli and handoff (#59 D3)", async () => {
  const { home, io, calls, clone } = fixture();
  const cli = join(home, "mods/wayfindr/wayfindr.mjs"), handoff = join(home, "data/wayfindr/handoffs/8175-retries.md");
  const first = await makeLaunchWorktrees("8175-", "8175-retries", [{ path: clone, name: "api", worktrees: "herdr" }], io, null, { cli, handoff });
  assert.equal(calls.length, 1);
  assert.deepEqual([first.made, first.notes, first.cli, first.handoff], [["api"], [], cli, handoff]);
  // origin is gone: a reused worktree needs no fetch, so there is no note.
  assert.equal(sh("git remote set-url origin /nonexistent/origin.git", clone).status, 0);
  const again = await makeLaunchWorktrees("8175-", "8175-retries", [{ path: clone, name: "api", worktrees: "herdr" }], io);
  assert.deepEqual([again.reused, again.notes], [["api"], []]);
  // A second repo needs a worktree: its fetch fails, the Launch goes on from the local origin/HEAD.
  assert.equal(sh(`git clone -q "${join(home, "origin.git")}" clone2 2>/dev/null && git -C clone2 remote set-head origin main && git -C clone2 remote set-url origin /nonexistent/origin.git`, home).status, 0);
  const more = await makeLaunchWorktrees("8175-", "8175-retries", [{ path: clone, name: "api", worktrees: "herdr" }, { path: join(home, "clone2"), name: "web", worktrees: "herdr" }], io);
  assert.deepEqual([more.reused, more.made, more.notes], [["api"], ["web"], ["fetch failed in web"]]);
  assert.equal(sh("git branch --show-current", join(home, ".herdr/worktrees/8175-retries/web")).stdout.trim(), "8175-retries");
});

test("LAUNCH_SH fetches a clone once when two repos share it (#59 follow-up Q5)", async () => {
  const { home, env, clone } = fixture();
  const bin = join(home, "bin"), log = join(home, "fetches.log"), real = sh("command -v git").stdout.trim();
  assert.equal(sh(`mkdir -p bin && printf '#!/bin/sh\\n[ "$3" = fetch ] && echo "$2" >> "${log}"\\nexec "${real}" "$@"\\n' > bin/git && chmod +x bin/git`, home).status, 0);
  const io = { run: async (cmd, args) => { const p = spawnSync(cmd, args, { env: { ...env, PATH: `${bin}:${env.PATH}` }, encoding: "utf8" }); return { code: p.status, stdout: p.stdout, stderr: p.stderr }; } };
  // Both repos need a worktree from the same clone. The second can't check out the branch the first holds, so the
  // Launch stops there; the clone was still fetched once.
  await assert.rejects(makeLaunchWorktrees("5-", "5-t", [{ path: clone, name: "api", worktrees: "herdr" }, { path: clone, name: "web", worktrees: "herdr" }], io));
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), [clone]);
});

test("LAUNCH_SH: fetches run in the background then wait, only for worktrees it must make; values stay argv (#59 D3, ADR 0002)", async () => {
  assert.match(LAUNCH_SH, /fetch --quiet origin \|\| : > "\$tmp\/f\$j"; } &/);
  assert.match(LAUNCH_SH, /\n  wait; }/);
  assert.match(LAUNCH_SH, /command -v timeout[^\n]*cap="timeout 60"/);
  const lines = LAUNCH_SH.split("\n"), at = lines.findIndex((l) => /\bfetch\b/.test(l) && /git/.test(l));
  assert.equal(lines.filter((l) => /git[^\n]*\bfetch\b/.test(l)).length, 1, "one fetch");
  const make = lines.findIndex((l) => /\[ ! -e "\$dest\/\.git" \]; then$/.test(l)), end = lines.findIndex((l) => /^ {4}fi$/.test(l));
  assert.ok(make >= 0 && make < at && at < end, "the fetch sits in the make branch");
  assert.match(lines[at - 1], /if \[ -z "\$j" \]; then/, "only a clone not fetched yet is fetched");
  const { home, io, clone } = fixture();
  const evil = join(home, "a b'$(touch pwned)");
  assert.equal(sh(`git clone -q origin.git "${evil.replace(/[$"`\\]/g, "\\$&")}" 2>/dev/null`, home).status, 0);
  const r = await makeLaunchWorktrees("9-", "9-x", [{ path: clone, name: "ok", worktrees: "herdr" }, { path: evil, name: "$(touch pwned2)", worktrees: "herdr" }], io, null, { cli: "$(touch pwned3)", handoff: "/h/x.md" });
  assert.deepEqual(r.made.sort(), ["$(touch pwned2)", "ok"]);
  assert.equal(r.cli, "$(touch pwned3)");
  for (const f of ["pwned", "pwned2", "pwned3"]) assert.ok(!existsSync(join(home, f)) && !existsSync(f), f);
  assert.equal(parseScript("cli /mnt/c/h/wayfindr.mjs\nhandoff /mnt/c/h/data/wayfindr/handoffs/1-t.md\nnote fetch failed in api\n").handoff, "/mnt/c/h/data/wayfindr/handoffs/1-t.md");
});

const NOW = 100 * 3600_000;
const TICKET = { id: "8175", title: "Client retries on 502", type: "Story", url: "https://example.test/8175", description: "Retry 502s twice.", acceptanceCriteria: "- Two retries\n- Backoff" };
const REPOS = [{ id: "api", worktree: "/home/u/wt/8175-client-retries-on-502/api", branch: "8175-client-retries-on-502" }];

test("handoffText on a first Launch: no Where section and no key yet; the phase guide, rules and Reporting (#59 D5)", () => {
  const p = handoffText({ heading: TICKET, ticket: TICKET, template: DEFAULT_LAUNCH, repos: REPOS, phase: "build", phases: ["build", "test", "review", "pr"], cli: "/mnt/c/h/wayfindr.mjs", now: NOW });
  assert.doesNotMatch(p, /## Where this Task is|^Key: |--task|## From the Board/m);
  const heads = p.match(/^#+ .+$/gm);
  assert.deepEqual(heads, ["# 8175 Client retries on 502", "## Description", "## Acceptance criteria", "## Repos", "## Rules", "## Your Task", "## Reporting"]);
  assert.match(p, /^Phases: build ← you are here, test, review, pr$/m);
  assert.match(p, /^- build: Do the work and commit it\. When it is ready to test, run `phase test "<what to test and how>"`\. This is the one phase change that is yours\.$/m);
  assert.doesNotMatch(p, /^- plan:/m);
  assert.match(p, /^- When you need an answer: write the question here in full, with the options and your recommendation, then run `ask` with the question in one line \(Reporting\) and stop\. The person sees the line in Wayfindr and answers here\.$/m);
  assert.match(p, /## Reporting\nReport with these commands, run from the worktree:\n- node "\/mnt\/c\/h\/wayfindr\.mjs" show /);
  assert.ok(p.endsWith(`${DEFAULT_LAUNCH.prompt}\n`));
});

test("handoffText on a relaunch with a kickback and findings, keyed, with a Board handoff (#59 D5)", () => {
  const kickAt = NOW - 2 * 3600_000;
  const resume = { phase: "build", branch: "8175-client-retries-on-502", pr: { number: "412", state: "open" },
    kickback: { from: "review", text: "- src/retry.js:40 no backoff\nAdd jitter too.", at: kickAt },
    help: { text: "Which status codes besides 502?", at: NOW - 30 * 60_000, from: "agent" },
    reports: [1, 2, 3, 4, 5, 6].map((i) => ({ phase: "build", text: `step ${i}`, at: NOW - (7 - i) * 3600_000, from: "agent" })),
    findings: [
      { reviewer: "quality", file: "src/old.js", line: 3, severity: "high", text: "before the kickback", at: kickAt - 1 },
      { reviewer: "quality", file: "src/retry.js", line: 52, severity: "low", text: "name the constant", at: kickAt + 10 },
      { reviewer: "security", file: "src/retry.js", line: 12, severity: "high", text: "logs the token\non retry", at: kickAt + 20 },
      { reviewer: "spec", file: "README.md", line: 0, severity: "medium", text: "document the retries", at: kickAt + 30 },
    ] };
  const tpl = resolveTemplate(DEFAULT_LAUNCH, { prompt: "Build this Ticket in its worktrees.", handoff: "global" }, { handoff: ["Run `npm test` before `phase test`.", "Staging: https://staging.example.test"] });
  const p = handoffText({ heading: TICKET, ticket: TICKET, template: tpl, repos: REPOS, key: "wsl_s3", phase: "build", phases: ["plan", "build", "test", "review", "pr"],
    resume, cli: "/mnt/c/Users/u/.config/herdr-app/mods/wayfindr/wayfindr.mjs", board: handoffOf(tpl), now: NOW });
  console.log(`--- handoff for a relaunch ---\n${p}--- end ---`);
  assert.match(p, /^# 8175 Client retries on 502\n\nBuild this Ticket in its worktrees\.\n\n## Where this Task is\nPhase: build\. Branch 8175-client-retries-on-502\. PR #412 \(open\)\.\nKicked back from review 2h ago: - src\/retry\.js:40 no backoff Add jitter too\.\nOpen question you asked 30m ago: Which status codes besides 502\?\nLast reports:\n- build, agent, 5h ago: step 2\n/);
  assert.doesNotMatch(p, /step 1$/m);
  assert.match(p, /Open findings:\n- high src\/retry\.js:12 security: logs the token on retry\n- medium README\.md:0 spec: document the retries\n- low src\/retry\.js:52 quality: name the constant\nContinue from here\. Do not start over\.\n\nThe text between the tags/);
  assert.doesNotMatch(p, /before the kickback/);
  assert.match(p, /## Your Task\nKey: wsl_s3\nPhases: plan, build ← you are here, test, review, pr\n- plan: /);
  assert.equal(p.match(/ --task wsl_s3/g).length, 4);
  assert.match(p, /## From the Board\nRun `npm test` before `phase test`\.\nStaging: https:\/\/staging\.example\.test\n\nBuild this Ticket in its worktrees\.\n$/);
  // A rewrite keeps only the Ticket block from disk when the detail isn't cached; the repos and the CLI come from the Task.
  const kept = parseHandoff(p);
  assert.deepEqual(Object.keys(kept), ["ticketBlock"]);
  assert.ok(kept.ticketBlock.startsWith("<ticket-data>\nTicket: 8175") && kept.ticketBlock.endsWith("</ticket-data>"));
  const again = handoffText({ heading: TICKET, ticketBlock: kept.ticketBlock, repos: REPOS, template: tpl, key: "wsl_s3", phase: "build",
    phases: ["plan", "build", "test", "review", "pr"], resume, cli: "/mnt/c/Users/u/.config/herdr-app/mods/wayfindr/wayfindr.mjs", board: handoffOf(tpl), now: NOW });
  assert.equal(again, p);
  const gone = handoffText({ heading: { id: "8175", title: "x" }, template: tpl, phase: "test", phases: ["build", "test"], now: NOW });
  assert.match(gone, /\nTicket: open it in Wayfindr\.\n/); assert.doesNotMatch(gone, /ticket-data/);
});

test("launchPrompt is three paragraphs: the instruction, the handoff file, the Ticket (#59 D6)", () => {
  const p = launchPrompt({ id: "8175", title: "Client retries\non 502", description: "not here" }, { prompt: "Build it." }, "/mnt/c/h/data/wayfindr/handoffs/8175-client-retries-on-502.md");
  assert.equal(p, 'Build it.\n\nRead "/mnt/c/h/data/wayfindr/handoffs/8175-client-retries-on-502.md" first and follow it. Wayfindr rewrites it when the Task changes; after a kickback, or when the person says so, read it again.\n\nTicket: 8175 Client retries on 502');
  assert.equal(handoffFile("C:/h", "8175-x"), "C:/h/data/wayfindr/handoffs/8175-x.md");
});

test("launch.handoff: a string or a list of strings, on templates.launch and a Board's launch (#59 D7)", () => {
  assert.deepEqual(templateErrors({ handoff: "x" }, "t"), []);
  assert.deepEqual(templateErrors({ handoff: ["a", "b"] }, "t"), []);
  for (const bad of [1, ["a", 2], { a: 1 }, true]) assert.deepEqual(templateErrors({ handoff: bad }, "t"), ["t.handoff: text, or a list of lines"]);
  const cfg = (templates, launch) => parseConfig(JSON.stringify({ templates, profiles: { p: { accounts: [{ id: "a", provider: "github", login: "u" }], boards: [{ id: "b", account: "a", ref: { owner: "o", number: 1 }, launch }] } } }), "linux");
  assert.deepEqual(cfg({ launch: { handoff: ["one", "two"] } }, { handoff: "board" }).errors, []);
  assert.ok(cfg({ launch: { handoff: 3 } }).errors.includes("templates.launch.handoff: text, or a list of lines"));
  assert.ok(cfg({}, { handoff: [false] }).errors.includes("profiles.p.boards[0].launch.handoff: text, or a list of lines"));
  assert.equal(handoffOf(resolveTemplate(DEFAULT_LAUNCH, { handoff: "global" }, { handoff: ["a", "b"] })), "a\nb"); // the Board's wins
  assert.equal(handoffOf(resolveTemplate(DEFAULT_LAUNCH, { handoff: "global" }, {})), "global");
  assert.equal(handoffOf(DEFAULT_LAUNCH), null);
});

test("a Task file keeps its handoff path; handoffShape changes with what the file shows (#59 D8)", async () => {
  const { newTask, parseTask, serializeTask, handoffShape, kickbackTask } = await import("../mods/wayfindr/tasks.js");
  const t = { ...newTask({ space: "s1", title: "8175 x", phase: "test", phases: ["build", "test"], now: 1 }), handoff: "C:/h/data/wayfindr/handoffs/8175-x.md" };
  assert.equal(parseTask(serializeTask(t)).handoff, "C:/h/data/wayfindr/handoffs/8175-x.md");
  assert.equal(parseTask(serializeTask({ ...t, handoff: null })).handoff, null);
  const launched = { ...t, repos: [{ name: "api", worktree: "/w/8175-x/api", branch: "8175-x" }, { name: 1 }], cli: "/mnt/c/h/wayfindr.mjs" };
  const back = parseTask(serializeTask(launched));
  assert.deepEqual([back.repos, back.cli], [[{ name: "api", worktree: "/w/8175-x/api", branch: "8175-x" }], "/mnt/c/h/wayfindr.mjs"]);
  assert.deepEqual([parseTask(serializeTask(t)).repos, parseTask(serializeTask(t)).cli], [[], null]);
  assert.notEqual(handoffShape(t), handoffShape(launched));
  assert.equal(handoffShape(t), handoffShape({ ...t, last: { status: "working", at: 9 }, folders: ["/x"] }));
  assert.notEqual(handoffShape(t), handoffShape(kickbackTask(t, "redo", 5)));
  assert.notEqual(handoffShape(t), handoffShape({ ...t, findings: [{ reviewer: "q", file: "a", line: 1, severity: "low", text: "x", at: 2 }] }));
});
