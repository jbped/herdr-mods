// Changing a mod's files: an update from its source, a restore from a backup, and the folder an
// agent uses to talk the person through a mod's drift.
//
// Herdr reloads a mod on every write to its folder, and a burst of writes has crashed it. So
// files go in one at a time with a pause between, in writePlan's order (main.js last), and only
// the ones that differ.
//
// Herdr's fs.writeFile writes 0 bytes for binary data, so text files are written as text and
// every other file is copied by the system (cmd's copy on Windows, cp elsewhere, WSL mode included).
//
// Every program run here is awaited with a deadline on the caller's timer (`wait`, from cx.timer)
// a little past Herdr's own timeout, so a call that never answers fails the step with its reason
// instead of holding the update.
import { appHome, exec, knownAgents, machines, run, focused, spaces } from "herdr";
import * as fs from "fs/promises";
import * as store from "./store.js";
import { fingerprint, sourceUrl, writePlan } from "./track.js";
import { SPACE, backupWhen, selfBrief, selfPrune, selfTask } from "./self.js";
import { argPath, copyCommand, herdrAppCommands, placePath } from "./platform.js";
import { within } from "./guard.js";

const TEXT = /\.(m?js|cjs|json|md|svg|txt|css|ts|html|toml|ya?ml|csv)$/i;
const KEEP_BACKUPS = 3;
export const PAUSE = 1500; // ms between two writes into a live mod folder

export const dataDir = () => `${appHome()}/data/moddr`;
export const backupsDir = (name) => `${dataDir()}/backups/${name}`;
// The app runs on Windows (appHome() is a drive path), in either mode.
const appOnWindows = () => /^[A-Za-z]:[\\/]/.test(appHome());
const windowsHere = store.windowsHere;
const parent = (p) => p.replace(/[\\/][^\\/]*$/, "");
const GRACE = 10e3; // Moddr's deadline is Herdr's timeout plus this

/** exec with Moddr's deadline on the timer `wait`, past Herdr's own `timeout`. */
const execWithin = (cmd, args, opts, wait) => within(exec(cmd, args, opts), opts.timeout + GRACE, wait, cmd);

async function exists(p) {
  try { return await fs.exists(p); } catch { return false; }
}

/** Copies one file, making its folder. */
export async function copyFile(src, dst, wait) {
  await fs.mkdir(parent(dst), { recursive: true });
  if (TEXT.test(src)) { await fs.writeFile(dst, await fs.readFile(src, "utf8")); return; }
  const [cmd, args] = copyCommand(src, dst, windowsHere());
  const r = await execWithin(cmd, args, { timeout: 20000 }, wait);
  if (r.code !== 0) throw new Error(`Copying ${src} failed: ${(r.stderr || r.stdout).trim().slice(0, 200)}`);
}

/** Deletes a folder and everything in it, dot files included. */
export async function rmTree(dir) {
  if (!(await exists(dir))) return;
  for (const d of await fs.readdir(dir, { withFileTypes: true })) {
    const p = `${dir}/${d.name}`;
    if (d.isDirectory()) await rmTree(p);
    else await fs.unlink(p);
  }
  await fs.rmdir(dir);
}

/** Copies every file of a folder (skipping Herdr's own and dot files) into another. */
async function copyTree(src, dst, wait) {
  for (const p of await store.list(src)) await copyFile(`${src}/${p}`, `${dst}/${p}`, wait);
}

/** Downloads the source folder at the branch's newest commit into `dir` with a sparse git
 *  clone. Returns { root: the folder's files, sha }. */
export async function stage(src, dir, wait) {
  await rmTree(dir);
  await fs.mkdir(parent(dir), { recursive: true });
  const git = async (args, what) => {
    const r = await execWithin("git", args, { timeout: 180000 }, wait).catch((e) => ({ code: -1, stderr: String(e?.message ?? e) || "git could not be run" }));
    if (r.code !== 0) throw new Error(`${what} failed: ${(r.stderr || r.stdout || "").trim().slice(0, 300)}`);
    return r.stdout.trim();
  };
  const url = `https://github.com/${src.owner}/${src.repo}.git`;
  const at = argPath(dir, windowsHere());
  // Byte for byte: a Windows git would otherwise write CRLF line endings, and every file would
  // then differ from its source.
  const raw = ["-c", "core.autocrlf=false", "-c", "core.eol=lf"];
  await git([...raw, "clone", "--depth", "1", "--filter=blob:none", "--no-checkout", "--quiet", "--config", "core.autocrlf=false", ...(src.ref ? ["--branch", src.ref] : []), url, at], "Downloading the source");
  if (src.path) await git(["-C", at, "sparse-checkout", "set", "--no-cone", `/${src.path}/`], "Choosing the mod's folder");
  await git([...raw, "-C", at, "checkout", "--quiet"], "Checking out the source");
  const sha = await git(["-C", at, "rev-parse", "HEAD"], "Reading the commit");
  const root = src.path ? `${dir}/${src.path}` : dir;
  if (!(await exists(`${root}/main.js`))) throw new Error(`The source has no main.js at ${src.path || "its root"} any more`);
  return { root, sha };
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");

/** The mod's backups, newest first: [{ id, dir }]. */
export async function backups(name) {
  try {
    const ids = (await fs.readdir(backupsDir(name), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
    return ids.sort().reverse().map((id) => ({ id, dir: `${backupsDir(name)}/${id}` }));
  } catch { return []; }
}

/** Copies the mod's folder to a new backup and keeps the newest few. Returns its folder. */
export async function backup(name, label = "", wait = null) {
  const dir = `${backupsDir(name)}/${stamp()}${label ? `-${label}` : ""}`;
  await fs.mkdir(dir, { recursive: true });
  await copyTree(`${store.modsDir()}/${name}`, dir, wait);
  for (const old of (await backups(name)).slice(KEEP_BACKUPS)) await rmTree(old.dir);
  return dir;
}

/** Makes the live mod folder hold the files of `from`, one file at a time. */
async function apply(name, from, { wait, onStep }) {
  const live = `${store.modsDir()}/${name}`;
  const { write, remove } = writePlan(await store.files(name, wait), await store.filesIn(from, wait));
  let i = 0;
  for (const p of write) {
    onStep(`Writing ${p} (${++i} of ${write.length})`);
    await copyFile(`${from}/${p}`, `${live}/${p}`, wait);
    await wait(PAUSE);
  }
  for (const p of remove) {
    onStep(`Removing ${p}`);
    await fs.unlink(`${live}/${p}`).catch(() => {});
    await wait(PAUSE);
  }
  return { written: write.length, removed: remove.length };
}

/** Puts the newest upstream version in place. The current files are backed up first. */
export async function update(name, entry, { wait, onStep = () => {} }) {
  if (name === "moddr") throw new Error("Moddr cannot rewrite itself while it runs. Copy its folder from the source by hand");
  onStep("Downloading the source");
  const dir = `${dataDir()}/staging/${name}`;
  const { root, sha } = await stage(entry.source, dir, wait);
  onStep("Backing up your files");
  const saved = await backup(name, (entry.installed ?? "unknown").slice(0, 7), wait);
  const done = await apply(name, root, { wait, onStep });
  await rmTree(dir).catch(() => {});
  return { ...done, sha, backup: saved };
}

/** Puts a backup back. The files there now are backed up first, so a restore can be undone. */
export async function restore(name, from, { wait, onStep = () => {} }) {
  onStep("Backing up your files");
  await backup(name, "before-restore", wait);
  return apply(name, from, { wait, onStep });
}

// ---- The drift space ----

/** Where an agent can run for the person: the focused space's machine first, then this
 *  computer, then the others. here: this computer only. A machine counts when an agent is
 *  installed there and it can see this computer's files (this computer, or WSL on it). In WSL
 *  mode this computer is Linux and gets the /mnt/<d>/ path. Returns { machine, agent, path } or null. */
async function agentPlace(wait, here = false) {
  const dir = appHome();
  const focusedMachine = spaces().find((s) => s.id === focused()?.space)?.machine ?? null;
  const order = here ? [null] : [focusedMachine, null, ...machines().map((m) => m.name).filter(Boolean)];
  const tried = new Set();
  for (const machine of order) {
    if (tried.has(machine)) continue;
    tried.add(machine);
    let path = placePath(dir, machine, windowsHere());
    if (machine !== null) {
      if (!appOnWindows()) continue;
      const r = await execWithin("test", ["-d", path], { on: machine, timeout: 15000 }, wait).catch(() => null);
      if (r?.code !== 0) continue;
    }
    const agents = await within(knownAgents({ on: machine }), 30e3 + GRACE, wait, "Finding agents").catch(() => []);
    const agent = agents.find((a) => a.installed);
    if (agent) return { machine, agent, path };
  }
  return null;
}

function brief({ name, entry, live, paths, backupDir, diffStat, herdrApp }) {
  const c = entry.check ?? {};
  const lines = [
    `# ${name}: drift from its source`,
    "",
    `The Herdr mod \`${name}\` differs from where it was installed. Help the person understand how, and decide what to do.`,
    "",
    "## Facts",
    "",
    `- Live mod folder (Herdr reloads it on every write): \`${paths.live}\``,
    `- Source: ${sourceUrl(entry.source)}`,
    `- Installed version: ${entry.installed ?? "unknown: the local files match none of the recent upstream versions"}`,
    `- Newest upstream: ${c.latest?.sha ?? "?"} (${c.latest?.date ?? "?"}) ${c.latest?.message ?? ""}`,
    `- Upstream commits since the installed version: ${c.behind?.length ? "" : "none"}`,
    ...(c.behind ?? []).map((b) => `  - ${b.sha.slice(0, 7)} ${b.message}`),
    ...(c.more ? ["  - and older ones not listed"] : []),
    `- Files changed here since the installed version: ${c.edited?.length ? c.edited.join(", ") : "none"}`,
    `- Backup of the live files, made just now: \`${paths.backup}\``,
    "",
    "## In this folder",
    "",
    "- `local/`: a copy of the live mod folder, now.",
    "- `upstream/`: the source folder at its newest commit.",
    "- `drift.diff`: `git diff --no-index local upstream`.",
    entry.installed
      ? `- The installed version is not here. Fetch it when you need the common base: \`git clone --filter=blob:none https://github.com/${entry.source.owner}/${entry.source.repo}.git base\`, then \`git -C base show ${entry.installed}:${entry.source.path}/<file>\`.`
      : "- There is no known common base: compare `local/` with the upstream history if you need one.",
    "",
    diffStat ? "Diff summary:\n\n```\n" + diffStat + "\n```\n" : "",
    "## What to do",
    "",
    "1. Read `drift.diff` and the commits. Explain, file by file, what changed upstream, what was changed here, and where the two overlap.",
    "2. Recommend one of: take upstream, keep the local files, or merge. Say what each loses. Ask the person before changing anything.",
    "3. To apply a choice, change the live folder one file at a time: other files first, then `.js` modules, then `mod.json`, then `main.js` last, a few seconds apart. Never copy the whole folder at once: a burst of reloads can crash Herdr.",
    `4. Then run \`${herdrApp.check}\` and \`${herdrApp.status}\`. Tell the person to press Refresh in Moddr. Moddr's Restore button puts the backup back.`,
    "",
    `Before writing mod code, read Herdr's mod guide: \`${paths.agents}\`.`,
  ];
  return lines.filter((l) => l !== null).join("\n") + "\n";
}

/**
 * Prepares <data>/drift/<name>/ (local copy, upstream copy, diff, BRIEF.md) and opens a new space
 * there with the person's agent. Returns { space, agent, machine } or throws a message fit to show.
 */
export async function openDrift(name, entry, { wait = null, onStep = () => {} } = {}) {
  const dir = `${dataDir()}/drift/${name}`;
  const live = `${store.modsDir()}/${name}`;
  onStep("Finding an agent");
  const place = await agentPlace(wait);
  if (!place) throw new Error("No agent is installed where Moddr can start one. Install one from Herdr's + menu first");
  onStep("Downloading the source");
  await rmTree(dir);
  const { root } = await stage(entry.source, `${dir}/.source`, wait);
  onStep("Copying the files");
  await copyTree(root, `${dir}/upstream`, wait);
  await copyTree(live, `${dir}/local`, wait);
  await rmTree(`${dir}/.source`).catch(() => {});
  onStep("Backing up your files");
  const backupDir = await backup(name, "drift", wait);
  const cwd = argPath(dir, windowsHere());
  const diff = await execWithin("git", ["diff", "--no-index", "--no-color", "local", "upstream"], { cwd, timeout: 30000 }, wait).catch(() => null);
  const stat = await execWithin("git", ["diff", "--no-index", "--stat", "local", "upstream"], { cwd, timeout: 30000 }, wait).catch(() => null);
  await fs.writeFile(`${dir}/drift.diff`, diff?.stdout ?? "");
  const conv = (p) => placePath(p, place.machine, windowsHere());
  const agentsMd = `${appHome()}/AGENTS.md`;
  await fs.writeFile(`${dir}/BRIEF.md`, brief({
    name, entry,
    paths: { live: conv(live), backup: conv(backupDir), agents: conv(agentsMd) },
    herdrApp: herdrAppCommands(live, place.machine, windowsHere(), appOnWindows()),
    diffStat: stat?.stdout?.trim().split("\n").slice(-12).join("\n") ?? "",
  }));
  onStep("Opening the space");
  const folder = conv(dir);
  run("space.new", {
    name: `${name} drift`,
    folder,
    machine: place.machine ?? "",
    argv: place.agent.run,
    task: `Read BRIEF.md in this folder. It is about the drift of my Herdr mod "${name}" from its source. Walk me through it and recommend what to do. Do not change the live mod folder until I say so.`,
  });
  return { agent: place.agent.name, machine: place.machine };
}

// ---- Moddr's own update or restore ----

export const selfDir = () => `${dataDir()}/self`;
/** The staged clone of an update, deleted once the change is done. BRIEF.md beside it stays
 *  until the next openSelf, for the agent still working through it. */
export const selfSource = () => `${selfDir()}/source`;

/**
 * Stages Moddr's own update (action "update", from its source) or restore ("restore", from the
 * backup `from` { id, dir }), writes <data>/self/BRIEF.md and opens a space on this computer
 * where the person's agent copies the files in. keep(pending) saves the pending record before
 * the space opens. Returns { already: true, sha } when the live files already match, without
 * opening a space, else { already: false, sha }. Throws a message fit to show.
 */
export async function openSelf(action, entry, { from = null, wait = null, onStep = () => {}, keep }) {
  const restore = action === "restore";
  const dir = selfDir();
  onStep("Finding an agent");
  const place = await agentPlace(wait, true);
  if (!place) throw new Error("No agent is installed on this computer. Install one from Herdr's + menu first");
  // On Windows an earlier space's shell keeps the folder as its working folder: its files go,
  // the folder stays, and that is enough.
  await rmTree(dir).catch(() => {});
  let source = from?.dir;
  let sha = null;
  let message = null;
  if (!restore) {
    onStep("Downloading the source");
    const staged = await stage(entry.source, selfSource(), wait);
    source = staged.root;
    // The clone's sha is the branch's newest commit, which may not touch the folder. The check's
    // newest commit of the folder is the version a check finds these files at.
    const latest = entry.check?.latest;
    sha = latest?.sha ?? staged.sha;
    message = latest?.sha ? latest.message ?? null : null;
  }
  onStep("Writing the brief");
  const live = `${store.modsDir()}/moddr`;
  const have = await store.files("moddr", wait);
  const plan = writePlan(have, await store.filesIn(source, wait));
  if (!plan.write.length && !plan.remove.length) return { already: true, sha };
  // The agent's backup goes through no prune: make its room here.
  for (const old of selfPrune(await backups("moddr"), KEEP_BACKUPS, from)) await rmTree(old.dir);
  const label = restore ? "before-restore" : `self-${(entry?.installed ?? "unknown").slice(0, 7)}`;
  const backupDir = `${backupsDir("moddr")}/${stamp()}-${label}`;
  const conv = (p) => placePath(p, null, windowsHere());
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(`${dir}/BRIEF.md`, selfBrief({
    action, sha, message, backupName: restore ? backupWhen(from.id) : null,
    paths: { live: conv(live), source: conv(source), backup: conv(backupDir), agents: conv(`${appHome()}/AGENTS.md`) },
    plan, files: Object.keys(have),
    herdrApp: herdrAppCommands(live, null, windowsHere(), appOnWindows()),
    windowsHere: windowsHere(),
  }));
  const folder = conv(dir);
  await keep({ action, sha, message, source, backup: restore ? from.id : null, at: Date.now(), folder, fp: fingerprint(have), plan });
  onStep("Opening the space");
  run("space.new", { name: SPACE[action], folder, machine: "", argv: place.agent.run, task: selfTask(action, sha, restore ? from.id : null) });
  return { already: false, sha };
}
