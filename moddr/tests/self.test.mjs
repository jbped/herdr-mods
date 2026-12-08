// self.js: Moddr updating or restoring itself through an agent. node --test moddr/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { DAY, backupWhen, selfPrune, sameFolder, selfBlockReason, selfBrief, selfLine, selfLive, selfState, selfTask, selfTip, selfToast } from "../mods/moddr/self.js";
import { herdrAppCommands, placePath } from "../mods/moddr/platform.js";

const HOME = "C:\\Users\\me\\AppData\\Roaming\\herdr-app";
const LIVE = `${HOME}/mods/moddr`;
const SOURCE = `${HOME}/data/moddr/self/source/moddr/mods/moddr`;
const BACKUP = `${HOME}/data/moddr/backups/moddr/20261208-101500-self-1155947`;
const OLD = `${HOME}/data/moddr/backups/moddr/20261123-191918-3ca957c`;
const FILES = ["README.md", "box.svg", "engine.js", "main.js", "mod.json", "update.js"];
const PLAN = { write: ["box.svg", "self.js", "update.js", "mod.json", "main.js"], remove: [] };
const SHA = "0bbc8bc1234567890abcdef1234567890abcdef0";

function brief(windowsHere, over = {}) {
  const conv = (p) => placePath(p, null, windowsHere);
  return selfBrief({
    action: "update", sha: SHA, message: "Moddr: Update all runs in the badge", backupName: null,
    paths: { live: conv(LIVE), source: conv(SOURCE), backup: conv(BACKUP), agents: conv(`${HOME}/AGENTS.md`) },
    plan: PLAN, files: FILES,
    herdrApp: herdrAppCommands(LIVE, null, windowsHere, true),
    windowsHere,
    ...over,
  });
}

const copyLines = (text) => text.split("\n").map((l) => l.trim()).filter((l) => /^(cp |cmd \/c copy )/.test(l));

test("selfBrief: the backup comes before any copy into the live folder", () => {
  for (const win of [false, true]) {
    const lines = copyLines(brief(win));
    const live = win ? "mods\\moddr\\" : "mods/moddr/";
    const firstIn = lines.findIndex((l) => l.split(/\s+/).at(-1).includes(live));
    const lastBackup = lines.findLastIndex((l) => l.includes("backups"));
    assert.ok(lastBackup >= 0 && firstIn > lastBackup, `backup first (${win ? "Windows" : "WSL"})`);
    assert.equal(lines.filter((l) => l.includes("backups")).length, FILES.length);
  }
});

test("selfBrief: every file of the plan in order, main.js last, one copy each", () => {
  const into = copyLines(brief(false)).filter((l) => l.endsWith("/mods/moddr/" + l.split("/").at(-1)) && !l.includes("backups"));
  assert.deepEqual(into.map((l) => l.split("/").at(-1).replace(/'$/, "")), PLAN.write);
  assert.ok(into.at(-1).endsWith("/main.js'"));
  // The backup goes back main.js last too.
  const saved = copyLines(brief(false)).filter((l) => l.includes("backups"));
  assert.ok(saved.at(-1).endsWith("/main.js'"));
});

test("selfBrief: the remove step only with files to remove", () => {
  assert.doesNotMatch(brief(false), /Remove these files/);
  const text = brief(false, { plan: { ...PLAN, remove: ["old.js"] } });
  assert.match(text, /Remove these files from the live folder, one at a time/);
  assert.match(text, /rm '\/mnt\/c\/Users\/me\/AppData\/Roaming\/herdr-app\/mods\/moddr\/old\.js'/);
  assert.match(brief(true, { plan: { ...PLAN, remove: ["old.js"] } }), /cmd \/c del "C:\\Users\\me\\AppData\\Roaming\\herdr-app\\mods\\moddr\\old\.js"/);
});

test("selfBrief: no bulk copy as a step, and a warning against cp -r, xcopy and robocopy", () => {
  for (const win of [false, true]) {
    const text = brief(win);
    const steps = text.split("\n").filter((l) => /^\s+(cp|cmd|rm)\b/.test(l));
    for (const l of steps) assert.doesNotMatch(l, /cp -r|xcopy|robocopy|\*/);
    assert.match(text, /Never copy the folder in bulk \(`cp -r`, `xcopy`, `robocopy`\)/);
  }
});

test("selfBrief: WSL form, /mnt/c paths, cp, herdr-app.exe check with the Windows path", () => {
  const text = brief(false);
  assert.match(text, /cp '\/mnt\/c\/Users\/me\/AppData\/Roaming\/herdr-app\/data\/moddr\/self\/source\/moddr\/mods\/moddr\/main\.js' '\/mnt\/c\/Users\/me\/AppData\/Roaming\/herdr-app\/mods\/moddr\/main\.js'/);
  assert.match(text, /herdr-app\.exe check 'C:\\Users\\me\\AppData\\Roaming\\herdr-app\\mods\\moddr'/);
  assert.match(text, /herdr-app\.exe status/);
  assert.doesNotMatch(text, /copy \/y/);
});

test("selfBrief: Windows form, C:\\ paths, copy /y, herdr-app check C:\\", () => {
  const text = brief(true);
  assert.match(text, /cmd \/c copy \/y "C:\\Users\\me\\AppData\\Roaming\\herdr-app\\data\\moddr\\self\\source\\moddr\\mods\\moddr\\main\.js" "C:\\Users\\me\\AppData\\Roaming\\herdr-app\\mods\\moddr\\main\.js"/);
  assert.match(text, /herdr-app check C:\\Users\\me\\AppData\\Roaming\\herdr-app\\mods\\moddr/);
  assert.doesNotMatch(text, /\/mnt\/c|^\s+cp /m);
});

test("selfBrief: the sha and message, go ahead without asking, the check, the fallback", () => {
  const text = brief(false);
  assert.match(text, new RegExp(SHA));
  assert.match(text, /"Moddr: Update all runs in the badge"/);
  assert.match(text, /go ahead without asking/);
  assert.match(text, /judge only this final check/);
  assert.match(text, /If the check fails: copy the backup made in step 1 back the same way, one file at a time, `main\.js` last, remove the files step 2 added \(`self\.js`\)/);
  assert.match(text, /Change nothing else/);
  assert.match(text, /Moddr confirms the update itself/);
});

test("selfBrief: a restore names the backup as the source, a before-restore backup, no download", () => {
  const conv = (p) => placePath(p, null, false);
  const text = brief(false, {
    action: "restore", sha: null, message: null, backupName: "Nov 23, 19:19",
    paths: { live: conv(LIVE), source: conv(OLD), backup: conv(`${HOME}/data/moddr/backups/moddr/20261208-101500-before-restore`), agents: conv(`${HOME}/AGENTS.md`) },
  });
  assert.match(text, /going back to its backup from Nov 23, 19:19/);
  assert.match(text, /Source \(the backup from Nov 23, 19:19\): `\/mnt\/c\/.*\/backups\/moddr\/20261123-191918-3ca957c`/);
  assert.match(text, /before-restore/);
  assert.match(text, /cp '\/mnt\/c\/.*\/20261123-191918-3ca957c\/main\.js' '\/mnt\/c\/.*\/mods\/moddr\/main\.js'/);
  assert.doesNotMatch(text, /[Dd]ownload|null|undefined/);
  assert.match(text, /go ahead without asking/);
  assert.match(text, /Moddr confirms the restore itself/);
});

test("selfBrief: quotes a path with a quote in it for the shell", () => {
  const text = brief(false, { paths: { live: "/mnt/c/it's/moddr", source: "/s", backup: "/b", agents: "/a" } });
  assert.match(text, /cp '\/s\/main\.js' '\/mnt\/c\/it'\\''s\/moddr\/main\.js'/);
});

const now = 2_000_000_000_000;
const pending = (action = "update", over = {}) => ({ action, sha: action === "update" ? SHA : null, at: now - 60e3, fp: "aaaa", folder: "/x", ...over });

test("selfState: each row of the table, for both actions", () => {
  for (const action of ["update", "restore"]) {
    const p = pending(action);
    assert.deepEqual(selfState(p, { matches: false, space: true, agent: null, fp: "aaaa" }, now), { state: "opened", action });
    assert.deepEqual(selfState(p, { matches: false, space: true, agent: "idle", fp: "aaaa" }, now), { state: "opened", action });
    assert.deepEqual(selfState(p, { matches: false, space: true, agent: "working", fp: "aaaa" }, now), { state: "working", action });
    assert.deepEqual(selfState(p, { matches: false, space: true, agent: "blocked", fp: "aaaa" }, now), { state: "blocked", action });
    assert.deepEqual(selfState(p, { matches: true, space: true, agent: "working", fp: "bbbb" }, now), { state: "done", action });
    assert.deepEqual(selfState(p, { matches: true, space: false, agent: null, fp: "bbbb" }, now), { state: "done", action });
    assert.deepEqual(selfState(p, { matches: false, space: false, agent: null, fp: "aaaa" }, now), { state: "failed", action, why: "closed", changed: false });
    assert.deepEqual(selfState(p, { matches: false, space: false, agent: null, fp: "bbbb" }, now), { state: "failed", action, why: "closed", changed: true });
    assert.deepEqual(selfState(p, { matches: false, space: false, agent: null, fp: null }, now), { state: "failed", action, why: "closed", changed: null });
  }
  assert.equal(selfState(null, { matches: true }, now), null);
  assert.equal(selfState({}, { matches: true }, now), null);
});

test("selfState: a reload mid-way is still working, and the 24 h limit", () => {
  // Files part written, the space alive: not done, not failed.
  assert.equal(selfState(pending(), { matches: false, space: true, agent: "working", fp: "bbbb" }, now).state, "working");
  assert.equal(selfState(pending("update", { at: now - DAY + 1 }), { matches: false, space: true, agent: null, fp: "aaaa" }, now).state, "opened");
  assert.deepEqual(selfState(pending("update", { at: now - DAY }), { matches: false, space: true, agent: "working", fp: "bbbb" }, now),
    { state: "failed", action: "update", why: "day", changed: true });
  // A match after a day still counts.
  assert.equal(selfState(pending("update", { at: now - 2 * DAY }), { matches: true, space: false }, now).state, "done");
});

test("selfLive: only while the space is open and it has not ended", () => {
  assert.equal(selfLive(null), false);
  for (const s of ["opened", "working", "blocked"]) assert.equal(selfLive({ state: s }), true);
  for (const s of ["done", "failed"]) assert.equal(selfLive({ state: s }), false);
});

test("selfLine: the row's text for each state and action", () => {
  assert.deepEqual(selfLine({ state: "opened", action: "update" }), { text: "An agent is updating Moddr in the 'moddr update' space.", tone: "muted" });
  assert.deepEqual(selfLine({ state: "working", action: "update" }),
    { text: "An agent is updating Moddr in the 'moddr update' space.", tone: "muted", suffix: " · working", suffixTone: "accent" });
  assert.deepEqual(selfLine({ state: "blocked", action: "restore" }),
    { text: "An agent is restoring Moddr in the 'moddr restore' space.", tone: "muted", suffix: " · needs you", suffixTone: "working" });
  assert.equal(selfLine({ state: "failed", action: "update", why: "closed", changed: false }).text,
    "The update did not finish: its space was closed. Your files were not changed.");
  assert.equal(selfLine({ state: "failed", action: "update", why: "day", changed: true }).text,
    "The update did not finish: it did not finish in a day. Some files were already replaced. z puts the backup back.");
  assert.equal(selfLine({ state: "failed", action: "restore", why: "closed", changed: true }).text,
    "The restore did not finish: its space was closed. Some files were already replaced. z puts the backup back.");
  assert.equal(selfLine({ state: "failed", action: "restore", why: "closed", changed: null }).text,
    "The restore did not finish: its space was closed.");
  assert.equal(selfLine({ state: "failed", action: "update" }).tone, "blocked");
  assert.equal(selfLine({ state: "done", action: "update" }), null);
  assert.equal(selfLine(null), null);
});

test("selfBlockReason, selfTip, selfTask, selfToast", () => {
  assert.equal(selfBlockReason("update"), "Moddr is updating itself. Other updates wait until it is done.");
  assert.equal(selfBlockReason("restore"), "Moddr is restoring itself. Other updates wait until it is done.");
  assert.equal(selfTip("update"), "An agent is updating Moddr");
  assert.equal(selfTip("restore"), "An agent is restoring Moddr");
  assert.equal(selfTask("update", SHA),
    "Read BRIEF.md in this folder. It updates my Herdr mod Moddr to 0bbc8bc. Follow its steps in order without asking me first, and report what you did.");
  assert.equal(selfTask("restore", null, "20261123-191918-3ca957c"),
    "Read BRIEF.md in this folder. It puts back my Herdr mod Moddr's backup from Nov 23, 19:19. Follow its steps in order without asking me first, and report what you did.");
  const open = { name: "mod.open", args: { name: "moddr" } };
  assert.deepEqual(selfToast(pending()), { title: "Moddr updated", body: "Now at 0bbc8bc. The agent's herdr-app check is in the 'moddr update' space.", level: "info", action: open });
  assert.deepEqual(selfToast(pending("restore", { backup: "20261123-191918-3ca957c" })),
    { title: "Moddr restored", body: "From the backup of Nov 23, 19:19. The agent's herdr-app check is in the 'moddr restore' space.", level: "info", action: open });
});

test("backupWhen and sameFolder", () => {
  assert.equal(backupWhen("20261123-191918-3ca957c"), "Nov 23, 19:19");
  assert.equal(backupWhen("20260105-090500-before-restore"), "Jan 5, 09:05");
  assert.equal(backupWhen("odd"), "odd");
  assert.equal(sameFolder("C:\\Users\\Me\\x\\", "c:/users/me/x"), true);
  assert.equal(sameFolder("/mnt/c/x", "/mnt/c/x/"), true);
  assert.equal(sameFolder("/mnt/c/x", "/mnt/c/y"), false);
  assert.equal(sameFolder("", ""), false);
});

test("selfPrune: room for the agent's backup, the newest kept, the restore's source never removed", () => {
  const list = ["20261208-1", "20261207-1", "20261206-1", "20261205-1"].map((id) => ({ id, dir: `/b/${id}` }));
  assert.deepEqual(selfPrune(list, 3).map((b) => b.id), ["20261206-1", "20261205-1"]);
  assert.deepEqual(selfPrune(list.slice(0, 2), 3), []);
  assert.deepEqual(selfPrune([], 3), []);
  // A restore from an older backup keeps it, and frees room among the others.
  assert.deepEqual(selfPrune(list, 3, list[3]).map((b) => b.id), ["20261207-1", "20261206-1"]);
  assert.deepEqual(selfPrune(list, 1, list[0]).map((b) => b.id), ["20261207-1", "20261206-1", "20261205-1"]);
});
