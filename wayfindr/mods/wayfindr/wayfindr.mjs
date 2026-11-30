#!/usr/bin/env node
// wayfindr: how an agent in a Herdr pane reports its work to Wayfindr's Tasks.
//
//   node wayfindr.mjs task new "<title>" [--ticket <id>]   names this folder's Task, linked to a Ticket on a loaded Board
//   node wayfindr.mjs show                                  this Task, its phase and history
//   node wayfindr.mjs phase <plan|build|test|review|pr|done> "<note>"   a phase is finished; the Task moves to <phase>
//   node wayfindr.mjs ask "<question>"                      you need an answer before you can go on (then stop)
//   node wayfindr.mjs report "<text>"                       progress worth recording
//   node wayfindr.mjs finding --file <path> --line <n> --severity <low|medium|high> [--reviewer <name>] "<text>"
//
// Every command takes --task <key> (the Task's key, from the Launch message) and --json (machine output).
// Without --task, the Task is the one whose folders hold the working folder (the longest match).
//
// Only Wayfindr writes Task files. Every command but show writes one request into
// <home>/data/wayfindr/tasks/inbox/ and prints "queued <command>"; Wayfindr applies it within a few seconds.
// <home> is the folder two levels above this script's folder (mods/wayfindr/ -> home), or $HERDR_APP_HOME.
// Exits 1 on a usage error, 2 when show finds no Task. No network.
// Self-contained on purpose: no imports from the mod, so any node runs it. Path matching is tasks.js's (D3).
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const PHASES = ["plan", "build", "test", "review", "pr", "done"];
const SEVERITIES = ["low", "medium", "high"];
const USAGE = `usage:
  wayfindr.mjs task new "<title>" [--ticket <id>]
  wayfindr.mjs show
  wayfindr.mjs phase <plan|build|test|review|pr|done> "<note>"
  wayfindr.mjs ask "<question>"
  wayfindr.mjs report "<text>"
  wayfindr.mjs finding --file <path> --line <n> --severity <low|medium|high> [--reviewer <name>] "<text>"
every command takes --task <key> and --json`;

class Problem extends Error {
  constructor(message, code = 1) { super(message); this.code = code; }
}

/** Herdr's home: $HERDR_APP_HOME (a Windows drive path read from WSL becomes /mnt/<drive>/...), else two up from here. */
function appHome() {
  const env = process.env.HERDR_APP_HOME;
  if (env) {
    const m = /^([A-Za-z]):[\\/](.*)$/.exec(env);
    if (m && process.platform !== "win32") return `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, "/")}`;
    return resolve(env);
  }
  return resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
}
const tasksDir = () => join(appHome(), "data", "wayfindr", "tasks");

// As tasks.js: paths compare case-insensitively with "\" as "/".
const pathKey = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const contains = (folder, cwd) => { const f = pathKey(folder), c = pathKey(cwd); return f.length > 0 && (c === f || c.startsWith(`${f}/`)); };

/** argv as { words, flags }. Flags with a value: --task, --ticket, --file, --line, --severity, --reviewer. */
function parse(argv) {
  const words = [], flags = {};
  const valued = new Set(["--task", "--ticket", "--file", "--line", "--severity", "--reviewer"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") flags.json = true;
    else if (valued.has(a)) {
      if (argv[i + 1] === undefined) throw new Problem(`${a} needs a value.`);
      flags[a.slice(2)] = argv[++i];
    } else if (a.startsWith("--")) throw new Problem(`Unknown option ${a}.`);
    else words.push(a);
  }
  return { words, flags };
}

/** The request a command makes (D2), or throws a usage Problem. */
function requestFor(words, flags) {
  const [cmd, ...rest] = words;
  const text = (what) => { const t = rest.join(" ").trim(); if (!t) throw new Problem(`${cmd} needs ${what}.`); return t; };
  let command = cmd, args;
  if (cmd === "task") {
    if (rest[0] !== "new") throw new Problem('task takes "new": task new "<title>"');
    const title = rest.slice(1).join(" ").trim();
    if (!title) throw new Problem('task new needs a title: task new "<title>"');
    command = "task new"; args = { title, ...(flags.ticket ? { ticket: flags.ticket } : {}) };
  } else if (cmd === "phase") {
    const phase = rest[0];
    if (!PHASES.includes(phase)) throw new Problem(`phase takes one of ${PHASES.join(", ")}.`);
    args = { phase, note: rest.slice(1).join(" ").trim() };
  } else if (cmd === "ask") args = { text: text('a question: ask "<question>"') };
  else if (cmd === "report") args = { text: text('text: report "<text>"') };
  else if (cmd === "finding") {
    const line = Number(flags.line);
    if (!flags.file) throw new Problem("finding needs --file <path>.");
    if (!Number.isInteger(line) || line < 1) throw new Problem("finding needs --line <n>, a line number from 1.");
    if (!SEVERITIES.includes(flags.severity)) throw new Problem(`finding needs --severity ${SEVERITIES.join("|")}.`);
    if (flags.reviewer != null && !/^[A-Za-z0-9._-]{1,32}$/.test(flags.reviewer)) throw new Problem("--reviewer takes a short name: letters, digits, . _ or -.");
    args = { file: flags.file, line, severity: flags.severity, text: text('text: finding ... "<text>"') };
  } else throw new Problem(cmd ? `Unknown command ${cmd}.` : "No command.");
  if (flags.reviewer != null && cmd !== "finding") throw new Problem("--reviewer goes with finding only.");
  return { version: 1, at: Date.now(), cwd: process.cwd(), task: flags.task ?? null, command, args, ...(flags.reviewer ? { reviewer: flags.reviewer } : {}) };
}

/** Writes the request into the inbox: a dot-named draft, then renamed, so Wayfindr never reads half a file. */
function queue(request) {
  const dir = join(tasksDir(), "inbox");
  mkdirSync(dir, { recursive: true });
  const name = `${request.at}-${randomBytes(4).toString("hex")}.json`, file = join(dir, name), draft = join(dir, `.${name}.tmp`);
  writeFileSync(draft, JSON.stringify(request, null, 2) + "\n");
  renameSync(draft, file);
  return file;
}

/** Every Task file, parsed; unreadable ones are skipped. */
function readTasks() {
  let names = [];
  try { names = readdirSync(tasksDir()).filter((n) => n.endsWith(".json")); } catch { return []; }
  const out = [];
  for (const n of names) {
    try { const t = JSON.parse(readFileSync(join(tasksDir(), n), "utf8")); if (t?.version === 1 && typeof t.key === "string") out.push(t); } catch { /* skipped */ }
  }
  return out;
}

/** The Task for this folder or key (D3), or null. */
function resolveTask(tasks, key, cwd) {
  if (key) return tasks.find((t) => t.key === key) ?? null;
  let best = null, len = -1;
  for (const t of tasks) {
    if (t.archived) continue;
    for (const f of Array.isArray(t.folders) ? t.folders : []) if (contains(f, cwd) && pathKey(f).length > len) { best = t; len = pathKey(f).length; }
  }
  return best;
}

const clip = (s, n = 200) => (String(s ?? "").length > n ? `${String(s).slice(0, n)}…` : String(s ?? ""));
const age = (at) => {
  const m = Math.floor(Math.max(0, Date.now() - (at ?? 0)) / 60000);
  return m < 1 ? "now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
};

function show(task) {
  const lines = [`Task ${task.key}: ${task.title || "(untitled)"}`];
  if (task.ticket) lines.push(`Ticket: ${task.ticket.id} (${task.ticket.board})`);
  const phases = Array.isArray(task.phases) ? task.phases : [];
  lines.push(`Phase: ${task.phase}${phases.length ? `  (phases: ${phases.join(", ")})` : ""}`);
  if (typeof task.handoff === "string" && task.handoff) lines.push(`handoff ${task.handoff}`); // the handoff file (#59 D9), as the host spells it
  if (task.kickback) lines.push(`Kicked back from ${task.kickback.from} ${age(task.kickback.at)}: ${task.kickback.text}`);
  if (task.help) lines.push(`Waiting on: ${task.help.text} (${task.help.from}, ${age(task.help.at)})`);
  const reports = Array.isArray(task.reports) ? task.reports.slice(-10) : [];
  if (reports.length) lines.push("Reports:", ...reports.map((r) => `  ${r.phase} · ${r.from} · ${age(r.at)}: ${r.text}`));
  const findings = Array.isArray(task.findings) ? task.findings : [];
  if (findings.length) lines.push(`Findings: ${findings.length}`, ...findings.slice(-10).map((f) => `  ${f.severity} ${f.file}:${f.line} (${f.reviewer}): ${clip(f.text)}`));
  return lines.join("\n");
}

function main(argv) {
  const { words, flags } = parse(argv);
  if (!words.length) throw new Problem(USAGE);
  if (words[0] === "show") {
    if (words.length > 1) throw new Problem("show takes no words.");
    const task = resolveTask(readTasks(), flags.task, process.cwd());
    if (!task) throw new Problem(flags.task ? `No Task ${flags.task}.` : `No Task for ${process.cwd()}. Run "task new" first, or pass --task <key>.`, 2);
    const out = { ...task, findings: (task.findings ?? []).map((f) => ({ ...f, text: clip(f.text) })) };
    console.log(flags.json ? JSON.stringify(out, null, 2) : show(out));
    return;
  }
  const request = requestFor(words, flags);
  const file = queue(request);
  console.log(flags.json ? JSON.stringify({ queued: request.command, file }) : `queued ${request.command}`);
}

try {
  main(process.argv.slice(2));
} catch (e) {
  // One line, unless it's the usage. Nothing but the message: no stack, no environment.
  console.error(e instanceof Problem ? e.message : `wayfindr: ${e?.message ?? e}`);
  process.exit(e instanceof Problem ? e.code : 1);
}
