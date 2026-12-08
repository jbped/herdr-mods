#!/usr/bin/env node
// The decision skill's command: finds a ticket's Register (decisions.md) in its Root and writes one
// row to it, with the Code, the bytes and the read-back done here rather than by the agent.
//
//   node decision.mjs [<where>] [--ticket <id>] [--repo <name>] [--json] find
//   node decision.mjs [<where>] [--ticket <id>] [--repo <name>] [--json] add <D|Q|O|F|R> "<sentence>" --evidence "<link>" [--status <s>] [--date <d>]
//   node decision.mjs [<where>] [--ticket <id>] [--repo <name>] [--json] set <code> <open|settled|"superseded by <code>">
//   node decision.mjs [<where>] [--repo <name>] [--json] scan
//   node decision.mjs [<where>] [--ticket <id>] [--repo <name>] [--json] backfill <items.json> [--write]
//   node decision.mjs [<where>] [--ticket <id>] [--json] roots
//   node decision.mjs [<where>] [--root <from>] [--repo <name>] [--json] migrate <id> --to <root> [--write | --delete-source]
//
// <where>: nothing (roots.json, found as below), --roots <file>, or --vault <path> (one Root, the vault,
// exactly as before roots.json). --root <name> names the Root and skips picking one.
//
// Exit codes: 0 done, 1 usage, no inferred id with a folder, an invalid row, a linked Register or an
// invalid roots.json (nothing written), 2 ask the person: no ticket folder, the ticket in more than one
// folder, an id of 1 to 3 digits with no folder for the git repo here (D6), two Roots that tie, or the
// ticket in another Home root (D7), 3 a write could not be confirmed, or a migrate copy whose read-back
// does not match (nothing is deleted).
//
// Linked (symlinked) repo and ticket folders are not followed, and a linked decisions.md is never
// written, so every write stays in the Root.
//
// It reuses Command Centr's register.js, roots.js and evidence.js. Node resolves these imports from this
// file's real path, so they hold when the skill folder is reached through a symlink.
import { readFileSync, writeFileSync, readdirSync, realpathSync, statSync, lstatSync, mkdirSync, rmSync } from "node:fs";
import { basename, dirname, join, relative, resolve as resolvePath, sep } from "node:path";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parse, append, setStatus, nextCode, formatRow, splitCells, aliasPipes, TICKET_FOLDER, TICKET_ID, branchTickets, LETTERS } from "../mods/command-centr/register.js";
import { parseRoots, pickRoot, placeRoot, localPath } from "../mods/command-centr/roots.js";
import { classify, makeIndex, resolve, section, headingKey, splitFrontmatter } from "../mods/command-centr/evidence.js";
import { localDate, newStatus } from "../mods/command-centr/actions.js";
import { plan as migratePlan, copy as migrateCopy, readBack, remove as migrateRemove } from "./migrate.js";

const REGISTER = "decisions.md";
const TRIES = 3;

class Exit extends Error {
  constructor(code, message, extra = {}) { super(message); this.code = code; this.extra = extra; }
}

const lineCounts = (text) => {
  const m = new Map();
  for (const l of text.split(/\r?\n/)) m.set(l, (m.get(l) ?? 0) + 1);
  return m;
};

// The one write every command uses, over injected read(path) -> text | null and write(path, text).
// change(text | null) -> { text, code }: the new file text and the Code of the row it adds or changes,
// computed from this fresh read.
// 1. read, 2. change, 3. read again and start over when the file moved (at most TRIES times),
// 4. write, 5. read back: the row must be there exactly once as written, and every other line too.
// -> { kind: "written", row, text } | { kind: "busy" } | { kind: "lost", row, text }
export async function oneWrite({ path, read, write, change, tries = TRIES }) {
  for (let n = 0; n < tries; n++) {
    const fresh = await read(path);
    const next = change(fresh);
    const want = parse(next.text, path).items.find((i) => i.ok && i.code === next.code);
    if (!want) throw new Error(`the change has no readable ${next.code}`);
    const row = parse(next.text, path).lines[want.line];
    if ((await read(path)) !== fresh) continue;
    await write(path, next.text);
    const back = await read(path);
    if (back == null) return { kind: "lost", row, text: back };
    const found = parse(back, path).items.filter((i) => i.code === next.code);
    const same = found.length === 1 && found[0].ok && ["status", "by", "date", "text", "evidence"].every((k) => found[0][k] === want[k]);
    const have = lineCounts(back);
    const kept = [...lineCounts(next.text)].every(([l, c]) => l === row || (have.get(l) ?? 0) >= c);
    return same && kept ? { kind: "written", row, text: back } : { kind: "lost", row, text: back };
  }
  return { kind: "busy" };
}

// --- The vault and the ticket. ---

const readOrNull = (path) => {
  try { return readFileSync(path, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
};

const isSymlink = (p) => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };

const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

// Every id the working place names, in order: each "/" segment of the branch that names a ticket
// (Command Centr's branch rule), then the .worktrees/<id>-<slug> folder in the working path (the ticket
// folder rule).
function ticketsHere(cwd) {
  let branch = "";
  try {
    branch = execFileSync("git", ["-C", cwd, "--no-optional-locks", "rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000 }).trim();
  } catch { /* not a repo */ }
  const w = /\/\.worktrees\/([^/]+)/.exec(cwd.replace(/\\/g, "/"));
  const wt = w && TICKET_FOLDER.exec(w[1])?.[1];
  return [...branchTickets(branch), ...(wt ? [wt] : [])];
}

// The basename of the git repo the command runs in: the main repo's, also from a worktree. null outside a repo.
function gitRepo(cwd) {
  try {
    const common = execFileSync("git", ["-C", cwd, "--no-optional-locks", "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000 }).trim();
    return common ? basename(dirname(common)) : null;
  } catch { return null; }
}

// The vault's repo folders: every real folder not starting with ".", or only the one --repo names.
const repoFolders = (vault, only) => readdirSync(vault, { withFileTypes: true })
  .filter((r) => r.isDirectory() && !r.name.startsWith(".") && (only == null || r.name === only));

// Every <repo>/<id>-<slug> folder of the vault for this ticket.
function ticketFolders(vault, ticket, only) {
  const out = [];
  for (const repo of repoFolders(vault, only)) {
    for (const f of readdirSync(join(vault, repo.name), { withFileTypes: true })) {
      const m = TICKET_FOLDER.exec(f.name);
      if (f.isDirectory() && m && m[1] === ticket) out.push(join(vault, repo.name, f.name));
    }
  }
  return out.sort();
}

// D6: an id of 1 to 3 digits is reused across repos, so its folder counts only in the repo folder --repo
// names, else in the one named like the git repo the command runs in. 4 to 6 digits: any repo folder.
// -> { all, found, here }: every folder for the ticket, those that count, and the git repo's name.
function ticketMatches(vault, ticket, only, cwd) {
  const all = ticketFolders(vault, ticket, only);
  const short = only == null && ticket.length <= 3;
  const here = short ? gitRepo(cwd) : null;
  return { all, found: short ? all.filter((f) => repoOf(vault, f) === here) : all, here };
}

const repoOf = (vault, f) => relative(vault, f).split(sep)[0];

function ticketFolder(vault, ticket, only, cwd) {
  const { all, found, here } = ticketMatches(vault, ticket, only, cwd);
  if (found.length === 1) return found[0];
  if (!found.length && all.length) {
    const repos = all.map((f) => repoOf(vault, f));
    throw new Exit(2, `ticket ${ticket} has 1 to 3 digits, so its folder must be in the repo folder of the git repo here (${here ?? "not a git repo"}). Ask the person which repo, then pass --repo <name> (${repos.join(", ")}):\n${all.join("\n")}`,
      { candidates: all, repos });
  }
  if (!found.length) throw new Exit(2, `no ticket folder for ${ticket} in ${only == null ? vault : join(vault, only)}`);
  const repos = found.map((f) => repoOf(vault, f));
  throw new Exit(2, `ticket ${ticket} is in ${found.length} folders. Ask the person which, then pass --repo <name> (${repos.join(", ")}):\n${found.join("\n")}`,
    { candidates: found, repos });
}

// With no --ticket (RF6): the first id the working place names whose folder counts under D6 is the
// ticket. When none has one, the first id of 4 to 6 digits gets exit 2 as with --ticket, else exit 1.
// -> { ticket, folder }
function inferredFolder(vault, only, cwd) {
  const ids = ticketsHere(cwd);
  const pick = ids.find((id) => ticketMatches(vault, id, only, cwd).found.length) ?? ids.find((id) => id.length >= 4);
  if (pick) return { ticket: pick, folder: ticketFolder(vault, pick, only, cwd) };
  if (!ids.length) throw new Exit(1, "no ticket in the branch or the working folder: pass --ticket <id>");
  throw new Exit(1, `no ticket folder for ${ids.join(", ")} from the branch or the working folder (an id of 1 to 3 digits counts only in the git repo's repo folder): pass --ticket <id>`);
}

// Every file below the vault, with "/", skipping dot folders and node_modules as Command Centr does.
function vaultFiles(vault) {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".") || e.name === "node_modules") continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(relative(vault, p).split(sep).join("/"));
    }
  };
  walk(vault);
  return out;
}

// One link: a wikilink, a Markdown link, a URL, or a path (it has a / or ends .md).
const isLink = (s) => /^\[\[[^\]\n]+\]\]$/.test(s) || /^\[[^\]\n]*\]\([^)\n]+\)$/.test(s)
  || /^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(s) || s.includes("/") || /\.md$/i.test(s);

// Evidence must be one link. A wikilink must open a note in the vault, and its heading must be in that
// note. A web link, a path or a Markdown link is taken as written.
function checkEvidence(vault, register, evidence) {
  if (!evidence.trim()) throw new Exit(1, "--evidence is required: one link to the note section, a path or a web link");
  if (!isLink(evidence.trim())) {
    throw new Exit(1, `--evidence '${evidence}' is not a link: use [[<note>#<heading>]], a Markdown link, a URL or a path`);
  }
  if (!evidence.includes("[[")) return;
  const cell = classify(evidence);
  if (cell.kind !== "note") return;
  const from = relative(vault, register).split(sep).join("/");
  const hit = resolve(makeIndex(vaultFiles(vault)), cell.name, from);
  if (!hit) throw new Exit(1, `Evidence ${evidence}: no note "${cell.name}" in the vault`);
  if (cell.heading && section(readFileSync(join(vault, hit), "utf8"), cell.heading).notice) {
    throw new Exit(1, `Evidence ${evidence}: no heading "${cell.heading}" in ${hit}`);
  }
}

// --- Commands. ---

// A new Register's header. A flat Root's gets repo: (D6), the git repo it started in, when there is one.
const header = (ticket, repo) => `---\nticket: ${ticket}\ntype: decisions\n${repo ? `repo: ${repo}\n` : ""}---\n# ${ticket} decisions\n`;

async function write(path, change) {
  if (isSymlink(path)) throw new Exit(1, `${path} is a link (symlink). Nothing was written: the skill writes only a real decisions.md in the vault.`, { path });
  let r;
  try {
    r = await oneWrite({ path, read: readOrNull, write: (p, t) => writeFileSync(p, t, "utf8"), change });
  } catch (e) {
    if (e instanceof Exit) throw e;
    throw new Exit(3, `could not write ${path}: ${e.message}. Check the file before you say the row is saved.`, { path });
  }
  if (r.kind === "busy") throw new Exit(3, `${path} kept changing while it was read ${TRIES} times. Nothing was written.`, { path });
  if (r.kind === "lost") throw new Exit(3, `wrote ${path}, but the read-back does not match. Check the file for this row:\n${r.row}`, { path, row: r.row });
  return r;
}

// One new Item at the end of the Register, with the next Code from a fresh read, through the one
// write. Creates the Register with its header when the folder has none. -> { row, code, created }
async function addRow(place, item) {
  let created = false;
  const r = await write(place.register, (text) => {
    created = text == null;
    const base = text ?? header(place.ticket, place.newRepo);
    const code = nextCode(parse(base, place.register).items, item.type);
    return { text: append(base, { code, status: item.status, date: item.date, text: item.text, evidence: item.evidence }), code };
  });
  return { row: r.row, code: /^\| (\S+) /.exec(r.row)[1], created };
}

async function add(o, place, args) {
  const [type, sentence = ""] = args;
  const letter = String(type ?? "").toUpperCase();
  if (!LETTERS.includes(letter)) throw new Exit(1, `type '${type ?? ""}' is not one of D, Q, O, F, R`);
  if (!sentence.trim()) throw new Exit(1, "the sentence is empty");
  const status = o.status ?? newStatus(letter);
  if (status !== "open" && status !== "settled") throw new Exit(1, `--status '${status}': a new Item is open or settled`);
  const date = o.date ?? localDate();
  // The row must read back as an Item: this also checks the date is a real YYYY-MM-DD.
  const probe = parse(formatRow({ code: `${letter}1`, status, date, text: sentence, evidence: o.evidence ?? "" }), "").items[0];
  if (!probe?.ok) throw new Exit(1, `--date '${date}' is not a real YYYY-MM-DD`);
  checkEvidence(place.root.vault, place.register, o.evidence ?? "");
  const { row, code, created } = await addRow(place, { type: letter, status, date, text: sentence, evidence: o.evidence });
  return { ok: true, action: "add", path: place.register, created, code, row, ...rootFields(place),
    lines: [...(created ? [`created ${place.register}`] : []), `added ${code} to ${place.register}${where(place)}`, row] };
}

async function set(o, place, args) {
  const code = String(args[0] ?? "").toUpperCase();
  const raw = String(args[1] ?? "").trim();
  const m = /^superseded by ([a-z]\d+)$/i.exec(raw);
  const status = m ? `superseded by ${m[1].toUpperCase()}` : raw.toLowerCase();
  if (!/^(open|settled|superseded by [A-Z]\d+)$/.test(status)) throw new Exit(1, `status '${raw}': use open, settled or "superseded by <code>"`);
  if (readOrNull(place.register) == null) throw new Exit(1, `${place.ticket} has no Register yet: ${place.register}`);
  const r = await write(place.register, (text) => {
    const items = parse(text ?? "", place.register).items;
    if (!items.some((i) => i.ok && i.code === code)) throw new Exit(1, `no readable Item ${code} in ${place.register}`);
    if (m) {
      const by = m[1].toUpperCase();
      if (by === code) throw new Exit(1, `${code} can't supersede itself`);
      if (!items.some((i) => i.ok && i.code === by)) throw new Exit(1, `no readable Item ${by} to supersede ${code}`);
    }
    return { text: setStatus(text, code, status, localDate()), code };
  });
  return { ok: true, action: "set", path: place.register, code, row: r.row, ...rootFields(place), lines: [`set ${code} in ${place.register}${where(place)}`, r.row] };
}

function find(_o, place) {
  const there = readOrNull(place.register) != null;
  const extra = place.pick ? { register: there ? place.register : null, layout: place.root.layout, ...rootFields(place), ...(place.pick.note ? { note: place.pick.note } : {}) } : {};
  return { ok: true, action: "find", path: there ? place.register : null, folder: place.folder, ...extra,
    lines: [`${there ? place.register : `none ${place.folder}`}${where(place)}`, ...(place.pick?.note ? [`note: ${place.pick.note}`] : [])] };
}

// --- Backfill. ---

// The folders of a ticket folder that hold source docs, as the skill's classification reads them.
const SOURCE_FOLDERS = ["plans", "specs", "findings", "research", "decisions", "questions", "analysis"];

// A real YYYY-MM-DD, by the same rule a Register row is read with.
const realDay = (d) => typeof d === "string" && !!parse(formatRow({ code: "D1", status: "open", date: d, text: "x", evidence: "" }), "").items[0]?.ok;

// A note's front matter date:, else created:, as YYYY-MM-DD, or null.
function frontDate(text) {
  const front = splitFrontmatter(text).front ?? "";
  for (const key of ["date", "created"]) {
    const m = new RegExp(`^${key}:\\s*["']?(\\d{4}-\\d{2}-\\d{2})`, "m").exec(front);
    if (m && realDay(m[1])) return m[1];
  }
  return null;
}

const fileDate = (path) => localDate(statSync(path).mtime);

// The first wikilink in a cell -> { inner, name, heading, alias } or null. An alias typed \| reads as |.
function wikiParts(cell) {
  const m = /\[\[([^\]\n]+)\]\]/.exec(aliasPipes(cell ?? ""));
  if (!m) return null;
  const bar = m[1].indexOf("|");
  const target = bar < 0 ? m[1] : m[1].slice(0, bar);
  const hash = target.indexOf("#");
  return {
    whole: m[0], name: (hash < 0 ? target : target.slice(0, hash)).trim(),
    heading: hash < 0 ? null : target.slice(hash + 1).trim() || null, alias: bar < 0 ? "" : m[1].slice(bar + 1).trim(),
  };
}

// What a link points to, for the duplicate check: the note, the heading by headingKey, the alias
// without case or spaces.
const sourceKey = (file, heading, alias) => `${file.toLowerCase()}#${headingKey(heading ?? "")}|${alias.toLowerCase().replace(/\s+/g, "")}`;

// Every .md file below the ticket folder's source folders, as vault paths.
const sourceDocs = (files, folderRel) => files.filter((f) => {
  const rest = f.startsWith(folderRel + "/") ? f.slice(folderRel.length + 1) : null;
  return rest && /\.md$/i.test(f) && SOURCE_FOLDERS.includes(rest.split("/")[0]) && rest.includes("/");
});

// The ticket's vault, files and index, shared by every row's check.
function backfillContext(vault, place) {
  const files = vaultFiles(vault);
  const rel = (p) => relative(vault, p).split(sep).join("/");
  return { vault, files, index: makeIndex(files), folderRel: rel(place.folder), registerRel: rel(place.register) };
}

// A proposed row's Evidence -> { file, heading, alias, key }, or throws a reason. It must be one
// wikilink to a heading of a note in this ticket's folder, named by its folder when the name is used
// twice in the vault.
function checkSource(ctx, ticket, evidence) {
  if (typeof evidence !== "string" || !evidence.trim()) throw "no evidence: one wikilink to the source heading";
  const w = wikiParts(evidence);
  if (!w || w.whole !== aliasPipes(evidence).trim()) throw `Evidence ${evidence} is not one wikilink, [[<note>#<heading>]]`;
  if (!w.heading) throw `Evidence ${evidence} names no heading: link the section, [[<note>#<heading>]]`;
  const file = resolve(ctx.index, w.name, ctx.registerRel);
  if (!file) throw `Evidence ${evidence}: no note "${w.name}" in the vault`;
  if (!file.toLowerCase().startsWith(ctx.folderRel.toLowerCase() + "/")) throw `Evidence ${evidence} opens ${file}, not in ${ticket}'s folder`;
  if (!w.name.includes("/")) {
    const same = (ctx.index.byName.get(w.name.replace(/\.md$/i, "").toLowerCase()) ?? []).filter((f) => /\.md$/i.test(f));
    if (same.length > 1) throw `Evidence ${evidence}: ${same.length} notes in the vault are named "${w.name}", write it as [[${file.slice(ctx.folderRel.length + 1).replace(/\.md$/i, "")}#${w.heading}]]`;
  }
  const text = readFileSync(join(ctx.vault, file), "utf8");
  if (section(text, w.heading).notice) throw `Evidence ${evidence}: no heading "${w.heading}" in ${file}`;
  return { file, text, heading: w.heading, alias: w.alias, key: sourceKey(file, w.heading, w.alias) };
}

// The Register's Items by what their Evidence points to: key -> the first Item's Code.
function haveKeys(ctx, register) {
  const out = new Map();
  for (const i of parse(register ?? "", ctx.registerRel).items) {
    if (!i.ok) continue;
    const w = wikiParts(i.evidence);
    if (!w || classify(i.evidence).kind !== "note") continue;
    const file = resolve(ctx.index, w.name, ctx.registerRel);
    if (!file) continue;
    const key = sourceKey(file, w.heading, w.alias);
    if (!out.has(key)) out.set(key, i.code);
  }
  return out;
}

// The items file -> { items, skipped } checked, or Exit 1 with every reason.
function readItems(ctx, ticket, path) {
  if (!path) throw new Exit(1, "usage: backfill <items.json> [--write]");
  let data;
  try { data = JSON.parse(readFileSync(path, "utf8")); } catch (e) { throw new Exit(1, `can't read the items file ${path}: ${e.message}`); }
  if (!data || !Array.isArray(data.items)) throw new Exit(1, `${path} has no "items" list`);
  if (data.skipped != null && !Array.isArray(data.skipped)) throw new Exit(1, `${path}: "skipped" is not a list`);
  const errors = [], items = [], seen = new Map();
  data.items.forEach((raw, n) => {
    const at = `item ${n + 1}`;
    try {
      if (!raw || typeof raw !== "object") throw "not an object";
      const type = String(raw.type ?? "").toUpperCase();
      if (!LETTERS.includes(type)) throw `type '${raw.type ?? ""}' is not one of D, Q, O, F, R`;
      if (typeof raw.text !== "string" || !raw.text.trim()) throw "the sentence is empty";
      const status = raw.status ?? newStatus(type);
      if (status !== "open" && status !== "settled") throw `status '${status}': a backfilled Item is open or settled`;
      if (raw.date != null && !realDay(raw.date)) throw `date '${raw.date}' is not a real YYYY-MM-DD`;
      if (raw.judged != null && typeof raw.judged !== "boolean") throw "judged is true or false";
      const src = checkSource(ctx, ticket, raw.evidence);
      if (seen.has(src.key)) throw `same source as item ${seen.get(src.key) + 1}: ${raw.evidence}`;
      seen.set(src.key, n);
      // The source doc's date: front matter date:, else created:, else a date in the heading, else
      // the file's modified date, which the dry run marks.
      let date = raw.date, modified = false;
      if (date == null) {
        date = frontDate(src.text) ?? (/\d{4}-\d{2}-\d{2}/.exec(src.heading) ?? [])[0];
        if (!date || !realDay(date)) { date = fileDate(join(ctx.vault, src.file)); modified = true; }
      }
      items.push({ type, text: raw.text, evidence: raw.evidence, status, date, modified, judged: raw.judged === true, key: src.key });
    } catch (e) {
      if (typeof e !== "string") throw e;
      errors.push(`${at}: ${e}`);
    }
  });
  const skipped = [];
  (data.skipped ?? []).forEach((s, n) => {
    const ok = s && typeof s.source === "string" && s.source.trim() && typeof s.reason === "string" && s.reason.trim()
      && (s.count == null || (Number.isInteger(s.count) && s.count > 0));
    if (ok) skipped.push({ source: s.source, count: s.count ?? null, reason: s.reason });
    else errors.push(`skipped ${n + 1}: needs a source, a reason and, if given, a whole count`);
  });
  if (errors.length) throw new Exit(1, errors.join("\n"), { errors });
  return { items, skipped };
}

const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

// The column widths of the dry run's or the write's row lines, from the planned rows.
function backfillWidths(rows, have) {
  return {
    codeW: Math.max(5, ...rows.map((r) => r.code.length + 1), ...have.map((h) => h.code.length + 1)),
    textW: Math.max(0, ...rows.map((r) => splitCells(formatRow(r))[3].length)),
  };
}

const backfillTitle = (place, folderRel, write) =>
  `backfill ${place.ticket} in ${folderRel}: ${write ? `writing ${place.register}` : "dry run, nothing written"}`;

// One row's line: "new" in a dry run, "wrote" once it is written.
function rowLine(r, { codeW, textW }, write) {
  const [, , , text, evidence] = splitCells(formatRow(r));
  return `${(write ? "wrote" : "new").padEnd(7)}${r.judged ? "~ " : "  "}${r.code.padEnd(codeW)}${r.status.padEnd(10)}${r.date}${r.modified ? "*" : " "} ${text.padEnd(textW)}  ${evidence}`;
}

// The dry run's or the write's lines: title, rows, haves, skips, marks and the summary.
function backfillLines(place, folderRel, rows, have, skipped, nothing, write, widths) {
  const out = [backfillTitle(place, folderRel, write), ...rows.map((r) => rowLine(r, widths, write))];
  const { codeW } = widths;
  for (const h of have) out.push(`${"have".padEnd(9)}${h.code.padEnd(codeW)}${h.evidence}`);
  const counted = skipped.some((s) => s.count != null);
  const srcW = Math.max(0, ...skipped.map((s) => s.source.length));
  const countW = Math.max(0, ...skipped.map((s) => (s.count == null ? 0 : plural(s.count, "item").length)));
  for (const s of skipped) {
    const cols = [s.source.padEnd(srcW), ...(counted ? [(s.count == null ? "" : plural(s.count, "item")).padEnd(countW)] : []), s.reason];
    out.push(`${"skipped".padEnd(9)}${cols.join("  ")}`);
  }
  const marks = [];
  if (rows.some((r) => r.judged)) marks.push("~ judged from prose: check these first.");
  if (rows.some((r) => r.modified)) marks.push("* dated by the note's modified date.");
  if (marks.length) out.push(marks.join(" "));
  const tail = `${have.length} already in the Register, ${skipped.length} skipped.`;
  if (nothing) out.push(`nothing to add, ${skipped.length} skipped.`);
  else if (!rows.length) out.push(`nothing new: ${tail}`);
  else {
    const counts = LETTERS.map((l) => [l, rows.filter((r) => r.type === l).length]).filter(([, n]) => n).map(([l, n]) => `${n} ${l}`).join(", ");
    out.push(`${rows.length} ${write ? "written" : "new"} (${counts}), ${tail}${write ? "" : " Add --write to write them."}`);
  }
  return out;
}

// emit(line), when given, prints a line at once: --write prints the title and each row as it lands.
async function backfill(o, place, args, emit) {
  const ctx = backfillContext(place.root.vault, place);
  const { items, skipped } = readItems(ctx, place.ticket, args[0]);
  const register = readOrNull(place.register);
  const keys = haveKeys(ctx, register);
  const have = [], fresh = [];
  for (const i of items) {
    if (keys.has(i.key)) have.push({ code: keys.get(i.key), evidence: splitCells(formatRow({ ...i, code: "D1" }))[4] });
    else fresh.push(i);
  }
  // Codes as --write would assign them if nothing else writes first.
  const known = [...parse(register ?? "", ctx.registerRel).items];
  const rows = fresh.map((i) => {
    const code = nextCode(known, i.type);
    known.push({ letter: i.type, num: Number(code.slice(1)) });
    return { ...i, code };
  });
  const widths = backfillWidths(rows, have);
  let created = false, printed = 0;
  if (o.write) {
    const written = [];
    const say = (line) => { if (emit) { emit(line); printed++; } };
    if (rows.length) say(backfillTitle(place, ctx.folderRel, true));
    for (const r of rows) {
      try {
        const w = await addRow(place, r);
        created ||= w.created;
        r.code = w.code;
        written.push(w.row);
        say(rowLine(r, widths, true));
      } catch (e) {
        if (!(e instanceof Exit)) throw e;
        const before = written.length ? `\nwritten before it:\n${written.join("\n")}` : "\nnothing was written before it.";
        throw new Exit(e.code, `${e.message}${before}\nA rerun skips the rows already written.`, { ...e.extra, written });
      }
    }
  }
  const lines = backfillLines(place, ctx.folderRel, rows, have, skipped, !items.length, !!o.write, widths);
  return {
    ok: true, action: "backfill", ticket: place.ticket, folder: ctx.folderRel, path: place.register, write: !!o.write, created,
    new: rows.map(({ key: _k, ...r }) => ({ ...r, row: formatRow(r) })), have, skipped, lines, printed,
  };
}

// --- Roots. ---

// This computer as roots.js's localPath takes it: "windows", "wsl" or another. WSL_DISTRO_NAME marks
// WSL, but a program started from Herdr's WSL terminals may not have it, so the kernel's name counts too.
function platformOf(env) {
  if (process.platform === "win32") return "windows";
  if (env.WSL_DISTRO_NAME) return "wsl";
  try { if (/microsoft/i.test(readFileSync("/proc/sys/kernel/osrelease", "utf8"))) return "wsl"; } catch { /* not Linux */ }
  return process.platform;
}

const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };

const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000 }).trim();

// Where roots.json is: --roots, else $HERDR_APP_HOME/roots.json, else the home's .config/herdr-app/roots.json
// (under WSL its own when the person linked one, else the Windows home's). -> the first that exists.
// None: exit 1, naming the last path looked at.
function rootsPath(o, env, cwd, platform) {
  if (o.roots != null) {
    const p = resolvePath(cwd, o.roots);
    if (!isFile(p)) throw new Exit(1, `No roots.json at ${p}. Pass --vault <path>, or add your Roots in Command Centr (Roots, \`,\`).`, { path: p });
    return p;
  }
  const tried = [];
  const look = (p) => { if (!p) return null; tried.push(p); return isFile(p) ? p : null; };
  const inApp = (home) => join(home, ".config", "herdr-app", "roots.json");
  const found = (env.HERDR_APP_HOME && look(join(localPath(env.HERDR_APP_HOME, platform), "roots.json")))
    || (platform === "windows" && look(inApp(env.USERPROFILE ?? homedir())))
    || (platform !== "windows" && look(inApp(env.HOME ?? homedir())))
    || (platform === "wsl" && look(windowsHome()));
  if (found) return found;
  const last = tried.at(-1) ?? "roots.json";
  throw new Exit(1, `No roots.json at ${last}. Pass --vault <path>, or add your Roots in Command Centr (Roots, \`,\`).`, { path: last });
}

// Under WSL: the Windows home's roots.json, as a /mnt/<drive>/ path, or null without Windows interop.
function windowsHome() {
  try {
    const win = run("cmd.exe", ["/d", "/c", "echo %USERPROFILE%"]);
    if (!win || win.includes("%")) return null;
    return join(run("wslpath", ["-u", win]), ".config", "herdr-app", "roots.json");
  } catch { return null; }
}

// The place the command runs in: { cwd, repoTop, commonTop }, the git top level and the main checkout's
// folder (from a worktree too), null outside a repo.
function placeOf(cwd) {
  try {
    const [top, common] = run("git", ["-C", cwd, "--no-optional-locks", "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"]).split(/\r?\n/);
    return { cwd, repoTop: top || null, commonTop: common ? dirname(common) : null };
  } catch { return { cwd, repoTop: null, commonTop: null }; }
}

// The Roots this run reads. --vault: one Root, the vault, as before roots.json (legacy). Else roots.json.
// -> { legacy, path, roots, fallback, problem, errors, warnings, newer, place, here, only, named }
function loadRoots(o, env, cwd, platform) {
  if (o.vault != null && o.roots != null) throw new Exit(1, "--vault and --roots: pass one");
  let base;
  if (o.vault != null) {
    if (!isDir(o.vault)) throw new Exit(1, `no vault folder at ${o.vault}`);
    const vault = { name: "vault", docs: o.vault, vault: o.vault, home: null, layout: "repo", fallback: true, repos: [] };
    base = { legacy: true, path: null, roots: [vault], fallback: vault, problem: null, errors: [], warnings: [], newer: false };
  } else {
    const path = rootsPath(o, env, cwd, platform);
    const r = parseRoots(readFileSync(path, "utf8"));
    if (!r.ok) throw new Exit(1, `${path}:${r.error.line}:${r.error.column}: ${r.error.message}. Fix roots.json, or pass --vault <path>.`, { path });
    // Each path in the form this computer's fs opens. repos are only compared, by pathKey.
    const here = (root) => ({ ...root, docs: localPath(root.docs, platform), vault: localPath(root.vault, platform), home: root.home && localPath(root.home, platform) });
    const roots = r.roots.map(here);
    base = { legacy: false, path, roots, fallback: roots.find((x) => x.fallback && r.fallback?.name === x.name) ?? null,
      problem: r.problem, errors: r.errors, warnings: r.warnings, newer: r.newer };
  }
  const place = placeOf(cwd);
  const named = o.root == null ? null : base.roots.find((x) => x.name === o.root);
  if (o.root != null && !named) throw new Exit(1, `no Root named '${o.root}' in ${base.path ?? "--vault"} (${base.roots.map((x) => x.name).join(", ")})`);
  return { ...base, place, here: place.commonTop ? basename(place.commonTop) : null, only: o.repo ?? null, named };
}

const listRoots = (roots) => roots.map((r) => `${r.name} (${r.docs})`).join(", ");

// A flat Register's front matter repo:, or null when it has none or no Register.
function frontRepo(folder) {
  const text = readOrNull(join(folder, REGISTER));
  return text == null ? null : parse(text, "").front.repo || null;
}

// Every folder of a Root for the ticket: <docs>/<repo>/<id>-<slug> by repo, <docs>/<id>-<slug> flat.
// only (--repo) names the repo folder, or a flat Register's repo:. A missing docs folder has none.
function rootFolders(root, ticket, only) {
  if (!isDir(root.docs)) return [];
  if (root.layout === "repo") return ticketFolders(root.docs, ticket, only);
  return readdirSync(root.docs, { withFileTypes: true })
    .filter((f) => f.isDirectory() && TICKET_FOLDER.exec(f.name)?.[1] === ticket)
    .map((f) => join(root.docs, f.name))
    .filter((f) => only == null || frontRepo(f) === only)
    .sort();
}

const folderRepo = (root, f) => (root.layout === "repo" ? repoOf(root.docs, f) : frontRepo(f));

// D6 in every layout: the folders of a Root that count for the ticket. An id of 1 to 3 digits never
// counts in a Root the place did not pick (how "other", step 3). Else, with no --repo, it counts in the
// repo folder named like the git repo here, or in a flat folder whose repo: is that repo, or the one
// flat folder with that id when it has no repo:.
function counted(ctx, root, ticket, how) {
  const short = ticket.length <= 3;
  if (short && how === "other") return [];
  const all = rootFolders(root, ticket, ctx.only);
  if (!short || ctx.only != null) return all;
  if (root.layout === "repo") return all.filter((f) => repoOf(root.docs, f) === ctx.here);
  return all.filter((f) => { const r = frontRepo(f); return r ? r === ctx.here : all.length === 1; });
}

const stepText = (pick) => (pick.step === "root" ? "--root" : `step ${pick.step}: ${pick.why}`);

// The Root a write went to, for the person: " (root <name>, step 2: covers <repo>)". Nothing with --vault.
const where = (place) => (place.pick ? ` (root ${place.root.name}, ${stepText(place.pick)})` : "");
const rootFields = (place) => (place.pick ? { root: place.root.name, step: place.pick.step, why: place.pick.why } : {});

// The ticket's folder in the Root this place picks.
// -> { ticket, folder, root, pick, newRepo }. pick is null with --vault, which works as before roots.json.
function locate(ctx, ticket, cwd) {
  if (ctx.legacy) return { ticket, folder: ticketFolder(ctx.roots[0].docs, ticket, ctx.only, cwd), root: ctx.roots[0], pick: null, newRepo: null };
  const pick = ctx.named ? { kind: "root", root: ctx.named, step: "root", why: "--root" }
    : pickRoot(ctx.place, ctx.roots, (r, how) => counted(ctx, r, ticket, how).length > 0, ctx.fallback);
  if (pick.kind === "tie") {
    throw new Exit(2, `this place matches ${pick.candidates.length} Roots at step ${pick.step}: ${listRoots(pick.candidates)}. Ask the person which Root, then pass --root <name>.`,
      { roots: pick.candidates.map((r) => r.name) });
  }
  if (pick.kind === "elsewhere") {
    const at = pick.others.map((r) => `${r.name} (${counted(ctx, r, ticket, "other").join(", ")})`).join(", ");
    throw new Exit(2, `Ticket ${ticket} already lives in ${at}, and this place picks ${pick.root.name} (step ${pick.step}: ${pick.why}). Ask the person which Root keeps it, then pass --root <name>.`,
      { roots: [pick.root, ...pick.others].map((r) => r.name) });
  }
  if (pick.kind === "none") {
    throw new Exit(1, `${ctx.path} has no fallback Root (${ctx.problem}), and no Home root matches here. Pass --root <name> (${ctx.roots.map((r) => r.name).join(", ")}), or pick a fallback in Command Centr (Roots, \`,\`).`);
  }
  const root = pick.root;
  const how = pick.step === 3 ? "other" : pick.step === 4 ? "fallback" : "picked";
  const found = counted(ctx, root, ticket, how);
  const place = { ticket, root, pick, newRepo: root.layout === "flat" ? ctx.here : null };
  if (found.length === 1) return { ...place, folder: found[0] };
  if (found.length > 1) {
    const repos = found.map((f) => folderRepo(root, f) ?? "no repo:");
    throw new Exit(2, `ticket ${ticket} is in ${found.length} folders of ${root.name}. Ask the person which, then pass --repo <name> (${repos.join(", ")}):\n${found.join("\n")}`,
      { candidates: found, repos });
  }
  // No folder counts here: every folder with that id in any Root, for the person to choose from.
  const all = ctx.roots.flatMap((r) => rootFolders(r, ticket, null).map((f) => ({ root: r.name, repo: folderRepo(r, f), folder: f })));
  if (!all.length) throw new Exit(2, `no ticket folder for ${ticket} in ${root.name} (${root.docs}), picked by ${stepText(pick)}`, { missing: true });
  throw new Exit(2, `ticket ${ticket} has no folder that counts in ${root.name} (${stepText(pick)})${ticket.length <= 3 ? `: an id of 1 to 3 digits counts only for the git repo here (${ctx.here ?? "not a git repo"})` : ""}. Ask the person which, then pass --root <name> and --repo <name>:\n${all.map((c) => `${c.root}  ${c.repo ?? "no repo:"}  ${c.folder}`).join("\n")}`,
    { missing: true, candidates: all.map((c) => c.folder), roots: all.map((c) => c.root), repos: all.map((c) => c.repo) });
}

// With no --ticket: the first id the working place names whose folder counts, as RF6 does with --vault.
// A tie or another Home root stops at once. With none, the first id of 4 to 6 digits gets its exit 2, else exit 1.
function inferred(ctx, cwd) {
  if (ctx.legacy) {
    const { ticket, folder } = inferredFolder(ctx.roots[0].docs, ctx.only, cwd);
    return { ticket, folder, root: ctx.roots[0], pick: null, newRepo: null };
  }
  const ids = ticketsHere(cwd);
  let long = null;
  for (const id of ids) {
    try { return locate(ctx, id, cwd); } catch (e) {
      if (!(e instanceof Exit) || !e.extra.missing) throw e;
      if (!long && id.length >= 4) long = e;
    }
  }
  if (long) throw long;
  if (!ids.length) throw new Exit(1, "no ticket in the branch or the working folder: pass --ticket <id>");
  throw new Exit(1, `no ticket folder for ${ids.join(", ")} from the branch or the working folder (an id of 1 to 3 digits counts only for the git repo here): pass --ticket <id>`);
}

// Ticket folders with no Register, in every Root or the one --root names: the folder below docs, its
// source doc count and its newest source date. With roots.json each line starts with the Root's name.
function scan(ctx) {
  const folders = [];
  for (const root of ctx.named ? [ctx.named] : ctx.roots) {
    if (!isDir(root.docs)) continue;
    const files = vaultFiles(root.docs);
    const tickets = root.layout === "repo"
      ? repoFolders(root.docs, ctx.only).flatMap((repo) => readdirSync(join(root.docs, repo.name), { withFileTypes: true }).filter((f) => f.isDirectory()).map((f) => `${repo.name}/${f.name}`))
      : readdirSync(root.docs, { withFileTypes: true }).filter((f) => f.isDirectory()).map((f) => f.name);
    for (const folderRel of tickets) {
      if (!TICKET_FOLDER.test(folderRel.split("/").at(-1))) continue;
      if (readOrNull(join(root.docs, folderRel, REGISTER)) != null) continue;
      const docs = sourceDocs(files, folderRel);
      const dates = docs.map((d) => { const p = join(root.docs, d); return frontDate(readFileSync(p, "utf8")) ?? fileDate(p); });
      folders.push({ ...(ctx.legacy ? {} : { root: root.name }), folder: folderRel, docs: docs.length, newest: dates.sort().at(-1) ?? null });
    }
  }
  folders.sort((a, b) => (b.newest ?? "").localeCompare(a.newest ?? "") || (a.root ?? "").localeCompare(b.root ?? "") || a.folder.localeCompare(b.folder));
  const rw = Math.max(0, ...folders.map((f) => (f.root ?? "").length));
  const w = Math.max(0, ...folders.map((f) => f.folder.length));
  const dw = Math.max(0, ...folders.map((f) => plural(f.docs, "doc").length));
  const lines = folders.length
    ? folders.map((f) => `${ctx.legacy ? "" : `${f.root.padEnd(rw)}  `}${f.folder.padEnd(w)}  ${plural(f.docs, "doc").padEnd(dw)}  ${f.newest ?? "-"}`)
    : ["every ticket folder has a Register"];
  return { ok: true, action: "scan", folders, lines };
}

// Every Root, the file it came from, its problems, and the Root this place picks with its step. Writes nothing.
function roots(ctx, o, cwd) {
  const ticket = o.ticket ?? ticketsHere(cwd)[0] ?? null;
  let pick;
  if (ctx.named) pick = { kind: "root", root: ctx.named, step: "root", why: "--root" };
  else if (ticket) pick = pickRoot(ctx.place, ctx.roots, (r, how) => counted(ctx, r, ticket, how).length > 0, ctx.fallback);
  else pick = placeRoot(ctx.place, ctx.roots) ?? (ctx.fallback ? { kind: "root", root: ctx.fallback, step: 4, why: "fallback" } : { kind: "none" });
  const nw = Math.max(0, ...ctx.roots.map((r) => r.name.length));
  const lines = [`roots.json: ${ctx.path ?? "none, --vault"}${ctx.newer ? " (a newer version: only version 1 fields are read)" : ""}`];
  for (const r of ctx.roots) {
    lines.push(`${r.name.padEnd(nw)}  ${(r.layout === "flat" ? "flat" : "by repo").padEnd(7)}  ${r.fallback ? "fallback  " : "          "}${r.docs}${isDir(r.docs) ? "" : "  (docs folder not found)"}`);
    if (r.home) lines.push(`${"".padEnd(nw)}  home    ${r.home}`);
    for (const repo of r.repos) lines.push(`${"".padEnd(nw)}  covers  ${repo}`);
  }
  for (const e of ctx.errors) lines.push(`skipped Root ${e.index + 1}${e.name ? ` (${e.name})` : ""}: ${e.message}`);
  for (const w of ctx.warnings) lines.push(`warning: ${w}`);
  if (ctx.problem) lines.push(`problem: ${ctx.problem}`);
  const forTicket = ticket ? ` for ticket ${ticket}` : " (no ticket: step 3 needs one)";
  if (pick.kind === "root") lines.push(`here${forTicket}: ${pick.root.name}, ${stepText(pick)}${pick.note ? ` (note: ${pick.note})` : ""}`);
  else if (pick.kind === "tie") lines.push(`here${forTicket}: a tie at step ${pick.step} between ${pick.candidates.map((r) => r.name).join(" and ")}: ask the person, then pass --root <name>`);
  else if (pick.kind === "elsewhere") lines.push(`here${forTicket}: ${pick.root.name} (step ${pick.step}: ${pick.why}), but the ticket lives in ${pick.others.map((r) => r.name).join(", ")}: ask the person, then pass --root <name>`);
  else lines.push(`here${forTicket}: no Root (no fallback, and no Home root matches)`);
  const out = (r) => ({ name: r.name, layout: r.layout, docs: r.docs, vault: r.vault, home: r.home, fallback: r.fallback, repos: r.repos });
  return {
    ok: true, action: "roots", path: ctx.path, roots: ctx.roots.map(out), errors: ctx.errors, warnings: ctx.warnings, problem: ctx.problem, ticket,
    pick: { kind: pick.kind, root: pick.root?.name ?? null, step: pick.step ?? null, why: pick.why ?? null, note: pick.note ?? null,
      candidates: (pick.candidates ?? pick.others ?? []).map((r) => r.name) },
    lines,
  };
}

// --- Migrate (Q48). ---

const kindOf = (s) => (s.isSymbolicLink() ? "link" : s.isDirectory() ? "dir" : s.isFile() ? "file" : "other");

// The real fs, as migrate.js takes it. A file is written only when it does not exist yet.
const realFs = {
  kind: (p) => { try { return kindOf(lstatSync(p)); } catch { return null; } },
  list: (p) => readdirSync(p, { withFileTypes: true }).map((e) => ({ name: e.name, kind: kindOf(e) })),
  read: (p) => readFileSync(p),
  write: (p, bytes) => writeFileSync(p, bytes, { flag: "wx" }),
  mkdir: (p) => mkdirSync(p),
  remove: (p) => rmSync(p, { recursive: true }),
};

const pad = (rows) => { const w = Math.max(0, ...rows.map((r) => r.length)); return (s) => s.padEnd(w); };

// The dry run's lines: the folders, each file, each skipped link, each Evidence link, each inbound link,
// the repo: line and the summary.
function planLines(p) {
  const state = { new: "new", partial: "exists, partly copied: --write finishes it", same: "exists, same as the source", differs: "exists and differs" }[p.state];
  const out = [`migrate ${p.ticket} from ${p.from.name} to ${p.to.name}: dry run, nothing written`, `source   ${p.source}`, `target   ${p.target}  (${state})`];
  const fw = pad(p.files.map((f) => f.path));
  for (const f of p.files) out.push(`file     ${fw(f.path)}  ${f.size} bytes`);
  for (const l of p.skipped) out.push(`skipped  ${l}  (a link, not followed)`);
  const cw = pad(p.links.map((l) => l.codes.join(", ")));
  for (const l of p.links) out.push(`${l.state.padEnd(9)}${cw(l.codes.join(", "))}  ${l.evidence}${l.state === "outside" ? `  ${l.path}` : ""}`);
  for (const i of p.inbound) out.push(`inbound  ${i.note}  ${i.link}`);
  if (p.repo) out.push(p.filled ? `front    ${REGISTER}'s empty repo: becomes "repo: ${p.repo}"` : `front    ${REGISTER} gains "repo: ${p.repo}"`);
  const n = (s) => p.links.filter((l) => l.state === s).length;
  out.push(`${plural(p.files.length, "file")}, ${p.total} bytes. Links: ${n("ok")} ok, ${n("outside")} outside, ${n("missing")} missing. `
    + (p.inbound.length ? `${plural(p.inbound.length, "inbound link")} from outside the folder will not follow it (R1).` : "No note outside the folder links into it."));
  out.push(p.skipped.length
    ? `Add --write to copy. The ${p.from.name} copy stays: --delete-source refuses while the folder holds ${plural(p.skipped.length, "skipped link")} (D10).`
    : `Add --write to copy. The ${p.from.name} copy stays until --delete-source.`);
  return out;
}

const readBackError = (p, bad, after) => new Exit(3, `the read-back of ${p.target} does not match the source:\n${bad.map((b) => `${b.path}  ${b.why}`).join("\n")}\n${after}`,
  { target: p.target, differs: bad });

// migrate <id> --to <root>: the ticket's folder in the --root Root, else the Fallback root, moved to a Home root.
function migrate(ctx, o, args, emit) {
  if (ctx.legacy) throw new Exit(1, "migrate needs roots.json: it moves a ticket between Roots. Drop --vault.");
  const ticket = args[0];
  if (ticket == null || o.to == null || args.length > 1) throw new Exit(1, "usage: migrate <ticket> --to <root> [--write | --delete-source]");
  if (!TICKET_ID.test(ticket)) throw new Exit(1, `ticket '${ticket}' is not 1 to 6 digits without a leading zero`);
  if (o.write && o["delete-source"]) throw new Exit(1, "--write and --delete-source: pass one, --write first");
  const to = ctx.roots.find((r) => r.name === o.to);
  if (!to) throw new Exit(1, `no Root named '${o.to}' in ${ctx.path} (${ctx.roots.map((r) => r.name).join(", ")})`);
  if (to.fallback || to.layout !== "flat") throw new Exit(1, `--to ${to.name} is not a Home root: migrate moves a ticket into a home repo's docs`);
  const from = ctx.named ?? ctx.fallback;
  if (!from) throw new Exit(1, `${ctx.path} has no fallback Root (${ctx.problem}): pass --root <name> for the Root that holds the ticket`);
  if (from.name === to.name) throw new Exit(1, `the ticket is already in ${to.name}`);
  const short = ticket.length <= 3;
  const all = rootFolders(from, ticket, ctx.only);
  const found = short && ctx.only == null ? all.filter((f) => folderRepo(from, f) === ctx.here) : all;
  if (!found.length) {
    // A folder for the id in another repo folder: every mode asks for --repo, --delete-source too (F2).
    if (all.length) {
      throw new Exit(2, `ticket ${ticket} has 1 to 3 digits, so its folder in ${from.name} must be the git repo's here (${ctx.here ?? "not a git repo"}). Ask the person which, then pass --repo <name>:\n${all.map((f) => `${folderRepo(from, f) ?? "no repo:"}  ${f}`).join("\n")}`,
        { candidates: all });
    }
    // Already moved: no source folder for the id and repo, and the target holds the copy.
    const moved = rootFolders(to, ticket, short ? (ctx.only ?? ctx.here) : null);
    if (o["delete-source"] && moved.length) {
      return { ok: true, action: "migrate", mode: "delete", ticket, state: "moved", target: moved[0], lines: [`already moved: ${moved[0]} (no folder for ${ticket} in ${from.name})`] };
    }
    throw new Exit(2, `no ticket folder for ${ticket} in ${from.name} (${from.docs})`, { missing: true });
  }
  if (found.length > 1) {
    throw new Exit(2, `ticket ${ticket} is in ${found.length} folders of ${from.name}. Ask the person which, then pass --repo <name>:\n${found.join("\n")}`, { candidates: found });
  }
  const p = migratePlan(realFs, { ticket, from, to, folder: found[0], repo: folderRepo(from, found[0]) });
  const base = { ok: true, action: "migrate", ticket, from: from.name, to: to.name, source: p.source, target: p.target, state: p.state,
    files: p.files, total: p.total, skipped: p.skipped, links: p.links.map(({ codes, evidence, state, path }) => ({ codes, evidence, state, path })), inbound: p.inbound, repo: p.repo };
  const counts = `${plural(p.files.length, "file")}, ${p.total} bytes in ${p.target}`;

  if (o["delete-source"]) {
    // D10: a link below the folder is never copied, so deleting the folder would lose it.
    if (p.skipped.length) {
      throw new Exit(1, `${p.source} holds ${plural(p.skipped.length, "link")} that migrate does not copy:\n${p.skipped.join("\n")}\nNothing was deleted. Move or remove ${p.skipped.length === 1 ? "it" : "them"} by hand, then --delete-source again.`,
        { ...base, mode: "delete" });
    }
    if (p.clash) throw new Exit(1, `${p.clash}\nNothing was deleted.`, { ...base, mode: "delete" });
    const bad = readBack(realFs, p);
    if (bad.length) throw readBackError(p, bad, "Nothing was deleted. Run --write, or fix the target, then --delete-source again.");
    try { migrateRemove(realFs, p); } catch (e) { throw new Exit(3, `the copy is verified, but ${p.source} could not be deleted: ${e.message}. Check both folders.`, { source: p.source }); }
    if (realFs.kind(p.source) != null) throw new Exit(3, `the copy is verified, but ${p.source} is still there. Check both folders.`, { source: p.source });
    return { ...base, mode: "delete", lines: [`verified and deleted ${p.source}`, `${ticket} now lives in ${to.name}: ${p.target}`,
      ...(p.inbound.length ? [`${plural(p.inbound.length, "inbound link")} in ${from.name} still point to the old folder (R1).`] : [])] };
  }
  if (!o.write) {
    const lines = planLines(p);
    if (p.stop) {
      if (emit) lines.forEach((l) => emit(l));
      throw new Exit(1, `${p.stop}\nNothing can be copied until this is fixed.`, { ...base, mode: "dry" });
    }
    return { ...base, mode: "dry", lines };
  }
  if (p.stop) throw new Exit(1, `${p.stop}\nNothing was written.`, { ...base, mode: "write" });
  const was = p.state;
  if (was !== "same") {
    try { migrateCopy(realFs, p); } catch (e) { throw new Exit(3, `could not copy to ${p.target}: ${e.message}. The source is untouched; check the target, then run --write again.`, { target: p.target }); }
  }
  const bad = readBack(realFs, p);
  if (bad.length) throw readBackError(p, bad, "The source is untouched.");
  return { ...base, mode: "write", state: was === "same" ? "verified" : "copied",
    lines: [`${was === "same" ? "already copied and verified" : "copied and verified"}: ${counts}`, `Check the copy, then add --delete-source to remove ${p.source}.`] };
}

const COMMANDS = { find, add, set, backfill };
const USAGE = "usage: decision.mjs [--vault <path> | --roots <file>] [--root <name>] [--ticket <id>] [--repo <name>] [--json] <find|add|set|scan|backfill|roots|migrate> ...";

// emit(line), when given, prints lines as they happen. The result's printed counts the lines it took,
// which the caller then leaves out of the result's lines. env and platform: where roots.json is looked for.
export async function main(argv, cwd = process.cwd(), emit = null, env = process.env, platform = platformOf(env)) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: {
      vault: { type: "string" }, roots: { type: "string" }, root: { type: "string" },
      ticket: { type: "string" }, repo: { type: "string" }, json: { type: "boolean" },
      evidence: { type: "string" }, status: { type: "string" }, date: { type: "string" }, write: { type: "boolean" },
      to: { type: "string" }, "delete-source": { type: "boolean" },
    } });
  } catch (e) {
    throw new Exit(1, e.message);
  }
  const o = parsed.values;
  const [name, ...args] = parsed.positionals;
  const run = COMMANDS[name];
  if (!run && name !== "scan" && name !== "roots" && name !== "migrate") throw new Exit(1, `${USAGE}${name ? ` ('${name}' is not a command)` : ""}`);
  const ctx = loadRoots(o, env, cwd, platform);
  if (o.repo != null && (!o.repo.trim() || /[\\/]/.test(o.repo) || o.repo.startsWith("."))) throw new Exit(1, `--repo '${o.repo}' is not a repo folder name`);
  if (name === "scan") return scan(ctx);
  if (name === "migrate") return migrate(ctx, o, args, emit);
  if (o.ticket != null && !TICKET_ID.test(o.ticket)) throw new Exit(1, `--ticket '${o.ticket}' is not 1 to 6 digits without a leading zero`);
  if (name === "roots") return roots(ctx, o, cwd);
  const place = o.ticket != null ? locate(ctx, o.ticket, cwd) : inferred(ctx, cwd);
  return run(o, { ...place, register: join(place.folder, REGISTER) }, args, emit);
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};

if (isMain()) {
  const json = process.argv.includes("--json");
  try {
    const emit = json ? null : (line) => process.stdout.write(line + "\n");
    const r = await main(process.argv.slice(2), process.cwd(), emit);
    const { lines, printed = 0, ...rest } = r;
    process.stdout.write(json ? JSON.stringify(rest) + "\n" : lines.slice(printed).join("\n") + "\n");
  } catch (e) {
    const code = e instanceof Exit ? e.code : 1;
    const message = e instanceof Exit ? e.message : `failed: ${e.message}`;
    if (json) process.stdout.write(JSON.stringify({ ok: false, exit: code, error: message, ...(e.extra ?? {}) }) + "\n");
    process.stderr.write(message + "\n");
    process.exit(code);
  }
}
