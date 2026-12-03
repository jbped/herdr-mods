#!/usr/bin/env node
// The decision skill's command: finds a ticket's Register (decisions.md) in the vault and writes one
// row to it, with the Code, the bytes and the read-back done here rather than by the agent.
//
//   node decision.mjs --vault <path> [--ticket <id>] [--json] find
//   node decision.mjs --vault <path> [--ticket <id>] [--json] add <D|Q|O|F|R> "<sentence>" --evidence "<link>" [--status <s>] [--date <d>]
//   node decision.mjs --vault <path> [--ticket <id>] [--json] set <code> <open|settled|"superseded by <code>">
//   node decision.mjs --vault <path> [--json] scan
//   node decision.mjs --vault <path> [--ticket <id>] [--json] backfill <items.json> [--write]
//
// Exit codes: 0 done, 1 usage or an invalid row (nothing written), 2 no ticket folder or the ticket in
// more than one folder, 3 a write could not be confirmed.
//
// It reuses Command Centr's register.js and evidence.js. Node resolves these imports from this file's
// real path, so they hold when the skill folder is reached through a symlink.
import { readFileSync, writeFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parse, append, setStatus, nextCode, formatRow, splitCells, aliasPipes, TICKET_FOLDER, LETTERS } from "../mods/command-centr/register.js";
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

const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

// The session hook's rule: the leading digits of the branch, else of a .worktrees/<id>- folder in the
// working path.
function ticketHere(cwd) {
  let branch = "";
  try {
    branch = execFileSync("git", ["-C", cwd, "--no-optional-locks", "rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000 }).trim();
  } catch { /* not a repo */ }
  const b = /^(\d{4,6})-/.exec(branch);
  if (b) return b[1];
  const w = /\/\.worktrees\/(\d{4,6})-/.exec(cwd.replace(/\\/g, "/"));
  return w ? w[1] : null;
}

// Every <repo>/<id>-<slug> folder of the vault for this ticket.
function ticketFolders(vault, ticket) {
  const out = [];
  for (const repo of readdirSync(vault, { withFileTypes: true })) {
    if (!repo.isDirectory() || repo.name.startsWith(".")) continue;
    for (const f of readdirSync(join(vault, repo.name), { withFileTypes: true })) {
      const m = TICKET_FOLDER.exec(f.name);
      if (f.isDirectory() && m && m[1] === ticket) out.push(join(vault, repo.name, f.name));
    }
  }
  return out.sort();
}

function ticketFolder(vault, ticket) {
  const found = ticketFolders(vault, ticket);
  if (found.length === 1) return found[0];
  if (!found.length) throw new Exit(2, `no ticket folder for ${ticket} in ${vault}`);
  throw new Exit(2, `ticket ${ticket} is in ${found.length} folders, ask which:\n${found.join("\n")}`, { candidates: found });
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

// A wikilink must open a note in the vault, and its heading must be in that note. A web link, a path
// or a Markdown link is taken as written.
function checkEvidence(vault, register, evidence) {
  if (!evidence.trim()) throw new Exit(1, "--evidence is required: one link to the note section, a path or a web link");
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
  let created = false;
  const r = await write(place.register, (text) => {
    created = text == null;
    const base = text ?? header(place.ticket);
    const code = nextCode(parse(base, place.register).items, letter);
    return { text: append(base, { code, status, date, text: sentence, evidence: o.evidence }), code };
  });
  const code = /^\| (\S+) /.exec(r.row)[1];
  return { ok: true, action: "add", path: place.register, created, code, row: r.row,
    lines: [...(created ? [`created ${place.register}`] : []), `added ${code} to ${place.register}`, r.row] };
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

// The dry run's or the write's lines: rows, haves, skips, marks and the summary.
function backfillLines(place, folderRel, rows, have, skipped, nothing, write) {
  const cell = (r) => splitCells(formatRow(r));
  const codeW = Math.max(5, ...rows.map((r) => r.code.length + 1), ...have.map((h) => h.code.length + 1));
  const textW = Math.max(0, ...rows.map((r) => cell(r)[3].length));
  const out = [`backfill ${place.ticket} in ${folderRel}: ${write ? `writing ${place.register}` : "dry run, nothing written"}`];
  for (const r of rows) {
    const [, , , text, evidence] = cell(r);
    out.push(`${(write ? "wrote" : "new").padEnd(7)}${r.judged ? "~ " : "  "}${r.code.padEnd(codeW)}${r.status.padEnd(10)}${r.date}${r.modified ? "*" : " "} ${text.padEnd(textW)}  ${evidence}`);
  }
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

async function backfill(o, place, args) {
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
  let created = false;
  if (o.write) {
    const written = [];
    for (const r of rows) {
      try {
        const w = await write(place.register, (text) => {
          if (text == null) created = true;
          const base = text ?? header(place.ticket);
          const code = nextCode(parse(base, place.register).items, r.type);
          return { text: append(base, { code, status: r.status, date: r.date, text: r.text, evidence: r.evidence }), code };
        });
        r.code = /^\| (\S+) /.exec(w.row)[1];
        written.push(w.row);
      } catch (e) {
        if (!(e instanceof Exit)) throw e;
        const before = written.length ? `\nwritten before it:\n${written.join("\n")}` : "\nnothing was written before it.";
        throw new Exit(e.code, `${e.message}${before}\nA rerun skips the rows already written.`, { ...e.extra, written });
      }
    }
  }
  const lines = backfillLines(place, ctx.folderRel, rows, have, skipped, !items.length, !!o.write);
  return {
    ok: true, action: "backfill", ticket: place.ticket, folder: ctx.folderRel, path: place.register, write: !!o.write, created,
    new: rows.map(({ key: _k, ...r }) => ({ ...r, row: formatRow(r) })), have, skipped, lines,
  };
}

// Ticket folders with no Register: <repo>/<folder>, its source doc count and its newest source date.
function scan(o) {
  const files = vaultFiles(o.vault);
  const folders = [];
  for (const repo of readdirSync(o.vault, { withFileTypes: true })) {
    if (!repo.isDirectory() || repo.name.startsWith(".")) continue;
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

export async function main(argv, cwd = process.cwd()) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: {
      vault: { type: "string" }, ticket: { type: "string" }, json: { type: "boolean" },
      evidence: { type: "string" }, status: { type: "string" }, date: { type: "string" }, write: { type: "boolean" },
    } });
  } catch (e) {
    throw new Exit(1, e.message);
  }
  const o = parsed.values;
  const [name, ...args] = parsed.positionals;
  const run = COMMANDS[name];
  if (!run && name !== "scan") throw new Exit(1, `usage: decision.mjs --vault <path> [--ticket <id>] [--json] <find|add|set|scan|backfill> ...${name ? ` ('${name}' is not a command)` : ""}`);
  if (!o.vault) throw new Exit(1, "--vault <path> is required: the vault from your instructions, else ask the person");
  if (!isDir(o.vault)) throw new Exit(1, `no vault folder at ${o.vault}`);
  if (name === "scan") return scan(o);
  const ticket = o.ticket ?? ticketHere(cwd);
  if (!ticket) throw new Exit(1, "no ticket in the branch or the working folder: pass --ticket <id>");
  if (!/^\d{4,6}$/.test(ticket)) throw new Exit(1, `--ticket '${ticket}' is not 4 to 6 digits`);
  const folder = ticketFolder(o.vault, ticket);
  return run(o, { ticket, folder, register: join(folder, REGISTER) }, args);
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};

if (isMain()) {
  const json = process.argv.includes("--json");
  try {
    const r = await main(process.argv.slice(2));
    const { lines, ...rest } = r;
    process.stdout.write(json ? JSON.stringify(rest) + "\n" : lines.join("\n") + "\n");
  } catch (e) {
    const code = e instanceof Exit ? e.code : 1;
    const message = e instanceof Exit ? e.message : `failed: ${e.message}`;
    if (json) process.stdout.write(JSON.stringify({ ok: false, exit: code, error: message, ...(e.extra ?? {}) }) + "\n");
    process.stderr.write(message + "\n");
    process.exit(code);
  }
}
