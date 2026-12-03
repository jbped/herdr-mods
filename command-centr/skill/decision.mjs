#!/usr/bin/env node
// The decision skill's command: finds a ticket's Register (decisions.md) in the vault and writes one
// row to it, with the Code, the bytes and the read-back done here rather than by the agent.
//
//   node decision.mjs --vault <path> [--ticket <id>] [--repo <name>] [--json] find
//   node decision.mjs --vault <path> [--ticket <id>] [--repo <name>] [--json] add <D|Q|O|F|R> "<sentence>" --evidence "<link>" [--status <s>] [--date <d>]
//   node decision.mjs --vault <path> [--ticket <id>] [--repo <name>] [--json] set <code> <open|settled|"superseded by <code>">
//   node decision.mjs --vault <path> [--repo <name>] [--json] scan
//   node decision.mjs --vault <path> [--ticket <id>] [--repo <name>] [--json] backfill <items.json> [--write]
//
// Exit codes: 0 done, 1 usage, no inferred id with a folder, an invalid row or a linked Register (nothing
// written), 2 no ticket folder, the ticket in more than one repo folder, or an id of 1 to 3 digits with no
// folder in the git repo's repo folder (D6) (--repo picks one), 3 a write could not be confirmed.
//
// Linked (symlinked) repo and ticket folders are not followed, and a linked decisions.md is never
// written, so every write stays in the vault.
//
// It reuses Command Centr's register.js and evidence.js. Node resolves these imports from this file's
// real path, so they hold when the skill folder is reached through a symlink.
import { readFileSync, writeFileSync, readdirSync, realpathSync, statSync, lstatSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parse, append, setStatus, nextCode, formatRow, splitCells, aliasPipes, TICKET_FOLDER, TICKET_ID, branchTickets, LETTERS } from "../mods/command-centr/register.js";
import { classify, makeIndex, resolve, section, headingKey, splitFrontmatter } from "../mods/command-centr/evidence.js";
import { localDate, newStatus } from "../mods/command-centr/actions.js";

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

const header = (ticket) => `---\nticket: ${ticket}\ntype: decisions\n---\n# ${ticket} decisions\n`;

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
    const base = text ?? header(place.ticket);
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
  checkEvidence(o.vault, place.register, o.evidence ?? "");
  const { row, code, created } = await addRow(place, { type: letter, status, date, text: sentence, evidence: o.evidence });
  return { ok: true, action: "add", path: place.register, created, code, row,
    lines: [...(created ? [`created ${place.register}`] : []), `added ${code} to ${place.register}`, row] };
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
  return { ok: true, action: "set", path: place.register, code, row: r.row, lines: [`set ${code} in ${place.register}`, r.row] };
}

function find(_o, place) {
  const there = readOrNull(place.register) != null;
  return { ok: true, action: "find", path: there ? place.register : null, folder: place.folder,
    lines: [there ? place.register : `none ${place.folder}`] };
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
  const ctx = backfillContext(o.vault, place);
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

// Ticket folders with no Register: <repo>/<folder>, its source doc count and its newest source date.
function scan(o) {
  const files = vaultFiles(o.vault);
  const folders = [];
  for (const repo of repoFolders(o.vault, o.repo)) {
    for (const f of readdirSync(join(o.vault, repo.name), { withFileTypes: true })) {
      if (!f.isDirectory() || !TICKET_FOLDER.test(f.name)) continue;
      const folderRel = `${repo.name}/${f.name}`;
      if (readOrNull(join(o.vault, repo.name, f.name, REGISTER)) != null) continue;
      const docs = sourceDocs(files, folderRel);
      const dates = docs.map((d) => { const p = join(o.vault, d); return frontDate(readFileSync(p, "utf8")) ?? fileDate(p); });
      folders.push({ folder: folderRel, docs: docs.length, newest: dates.sort().at(-1) ?? null });
    }
  }
  folders.sort((a, b) => (b.newest ?? "").localeCompare(a.newest ?? "") || a.folder.localeCompare(b.folder));
  const w = Math.max(0, ...folders.map((f) => f.folder.length));
  const dw = Math.max(0, ...folders.map((f) => plural(f.docs, "doc").length));
  const lines = folders.length
    ? folders.map((f) => `${f.folder.padEnd(w)}  ${plural(f.docs, "doc").padEnd(dw)}  ${f.newest ?? "-"}`)
    : ["every ticket folder has a Register"];
  return { ok: true, action: "scan", folders, lines };
}

const COMMANDS = { find, add, set, backfill };

// emit(line), when given, prints lines as they happen. The result's printed counts the lines it took,
// which the caller then leaves out of the result's lines.
export async function main(argv, cwd = process.cwd(), emit = null) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: {
      vault: { type: "string" }, ticket: { type: "string" }, repo: { type: "string" }, json: { type: "boolean" },
      evidence: { type: "string" }, status: { type: "string" }, date: { type: "string" }, write: { type: "boolean" },
    } });
  } catch (e) {
    throw new Exit(1, e.message);
  }
  const o = parsed.values;
  const [name, ...args] = parsed.positionals;
  const run = COMMANDS[name];
  if (!run && name !== "scan") throw new Exit(1, `usage: decision.mjs --vault <path> [--ticket <id>] [--repo <name>] [--json] <find|add|set|scan|backfill> ...${name ? ` ('${name}' is not a command)` : ""}`);
  if (!o.vault) throw new Exit(1, "--vault <path> is required: the vault from your instructions, else ask the person");
  if (!isDir(o.vault)) throw new Exit(1, `no vault folder at ${o.vault}`);
  if (o.repo != null && (!o.repo.trim() || /[\\/]/.test(o.repo) || o.repo.startsWith("."))) throw new Exit(1, `--repo '${o.repo}' is not a repo folder name`);
  if (name === "scan") return scan(o);
  if (o.ticket != null && !TICKET_ID.test(o.ticket)) throw new Exit(1, `--ticket '${o.ticket}' is not 1 to 6 digits without a leading zero`);
  const { ticket, folder } = o.ticket != null ? { ticket: o.ticket, folder: ticketFolder(o.vault, o.ticket, o.repo, cwd) } : inferredFolder(o.vault, o.repo, cwd);
  return run(o, { ticket, folder, register: join(folder, REGISTER) }, args, emit);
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
