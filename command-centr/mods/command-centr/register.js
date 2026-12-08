// A Register as data: the Items of one ticket's decisions.md. Pure, so node can test it.
// It parses, and changes one row's Status and date. The format is the decision skill's: one markdown table of
// | Code | Status | Date | Decision and why | Evidence |.

export const LETTERS = ["Q", "R", "O", "D", "F"]; // also the order types are listed in
const CODE = /^([A-Z])(\d+)$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const slash = (p) => String(p).replace(/\\/g, "/");

// A ticket id: 1 to 6 digits without a leading zero, so a GitHub issue number (73) and a work item
// number (51234) both work, and a numbered notes folder (01-intro) does not.
const ID = "[1-9]\\d{0,5}";
export const TICKET_ID = new RegExp(`^${ID}$`);

// A folder or branch segment that starts with a date (2026-11, 2026-11-16-plan) does not name a ticket.
// Only months 01 to 12 count, so 5123-24-hour-clock is ticket 5123.
const NOT_DATE = "(?!\\d{4}-(?:0[1-9]|1[0-2])(?:-|$))";

// The one rule for a ticket folder, shared with the decision skill: the id, a hyphen, then a lowercase
// letter or digit, and not a date.
export const TICKET_FOLDER = new RegExp(`^${NOT_DATE}(${ID})-[a-z0-9]`);

// The one rule for a branch segment, shared with the decision skill: as a ticket folder, but any case
// after the hyphen (40999-Update-2).
export const TICKET_BRANCH = new RegExp(`^${NOT_DATE}(${ID})-[A-Za-z0-9]`);

const ids = (s, rule) => (s ? slash(s).split("/").map((part) => rule.exec(part)?.[1]).filter(Boolean) : []);

// A path -> the id of every segment that is a ticket folder, in order.
export const pathTickets = (s) => ids(s, TICKET_FOLDER);

// A branch -> the id of every "/" segment that names a ticket, in order.
export const branchTickets = (s) => ids(s, TICKET_BRANCH);

// A branch or a path -> the id of its first segment that is a ticket folder, or null.
export const ticketOf = (s) => pathTickets(s)[0] ?? null;

// A Register's path -> { ticket, repo, folder }, or null when its folder is not a ticket folder.
// layout is its Root's: "repo" (<repo>/<id>-<slug>/, the repo is the folder above) or "flat"
// (<id>-<slug>/, the repo is the front matter's repo:, which parse fills in, else null).
export function registerPlace(path, layout = "repo") {
  const parts = slash(path).split("/");
  const folder = parts.at(-2) ?? "";
  const m = TICKET_FOLDER.exec(folder);
  if (!m) return null;
  return { ticket: m[1], repo: layout === "flat" ? null : parts.at(-3) ?? "", folder };
}

// Where a span that opens at s[i] (a backtick or [[) closes: the index after its closer, or -1 when it
// is not closed. A backtick closes at the next unescaped backtick. [[ closes at the next ]], unless
// another [[ comes first.
function spanEnd(s, i) {
  if (s[i] === "`") {
    for (let j = i + 1; j < s.length; j++) {
      if (escapes(s, j)) j++;
      else if (s[j] === "`") return j + 1;
    }
    return -1;
  }
  const close = s.indexOf("]]", i + 2), again = s.indexOf("[[", i + 2);
  return close >= 0 && (again < 0 || again > close) ? close + 2 : -1;
}

// The escapes a cell may hold: \| \` \[ and \\ (a backslash typed before one of them).
const ESCAPED = "|`[\\";
const escapes = (s, i) => s[i] === "\\" && i + 1 < s.length && ESCAPED.includes(s[i + 1]);

// Walks s and calls on(kind, i) for each bare pipe ("pipe") and each opener with no closer ("open"),
// and on("link", i, end) for each closed [[…]] at [i, end).
// A pipe is not bare when it is escaped (\|) or inside a closed [[…]] or a closed backtick span. An
// escaped backtick or [ (\` \[) opens nothing, and an opener with no closer protects nothing. Each [
// that starts an unclosed [[ is an opener, so in [[[ the first two are.
function walk(s, on) {
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (escapes(s, i)) { i++; continue; }
    if (c === "`" || (c === "[" && s[i + 1] === "[")) {
      const end = spanEnd(s, i);
      if (end > 0) { if (c === "[") on("link", i, end); i = end - 1; continue; }
      on("open", i);
      continue;
    }
    if (c === "|") on("pipe", i);
  }
}

// The indexes of the pipes that split a row into cells.
function splitPipes(s) {
  const pipes = [];
  // With no backslash, backtick or [ every pipe is bare: find them without walking each character.
  // Parsing a long Register is then fast enough for Herdr, which interrupts long work (TF5).
  if (!/[\\`[]/.test(s)) {
    for (let i = s.indexOf("|"); i >= 0; i = s.indexOf("|", i + 1)) pipes.push(i);
    return pipes;
  }
  walk(s, (kind, i) => kind === "pipe" && pipes.push(i));
  return pipes;
}

// One table row -> its trimmed cells, without the empty edges outside the first and last pipe.
// A pipe splits unless it is escaped (\|), inside a closed [[…]] or inside a closed backtick span.
export function splitCells(line) {
  const s = line.trim();
  let cells;
  if (!/[\\`[]/.test(s)) cells = s.split("|"); // every pipe is bare, as in splitPipes
  else {
    const ends = [-1, ...splitPipes(s), s.length];
    cells = ends.slice(1).map((end, n) => s.slice(ends[n] + 1, end));
  }
  // "| a | b |" splits to ["", " a ", " b ", ""]: drop the edges.
  if (s.startsWith("|")) cells.shift();
  if (s.endsWith("|") && cells.length && cells.at(-1).trim() === "") cells.pop();
  return cells.map((c) => c.trim());
}

function realDate(s) {
  const m = DATE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

function readStatus(cell) {
  const s = cell.trim().toLowerCase();
  if (s === "open" || s === "settled") return { status: s, by: null };
  const m = /^superseded by ([a-z]\d+)$/.exec(s);
  return m ? { status: "superseded", by: m[1].toUpperCase() } : null;
}

// A cell as shown: the escapes a written cell may hold (\| \` \[ \\) without their backslash.
const unescape = (s) => s.replace(/\\([|`[\\])/g, "$1");

// A front matter line parse reads as `key: value`: the whole line must match, so a value holding a lone
// CR, U+2028 or U+2029 (which . does not match) makes no key. m[1] the key, m[2].trim() the value.
export const FRONT_LINE = /^([A-Za-z_][\w-]*):\s*(.*)$/;

// The front matter's simple `key: value` lines.
function frontMatter(lines) {
  const out = {};
  if (lines[0]?.trim() !== "---") return out;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") break;
    const m = FRONT_LINE.exec(lines[i]);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

// text: the file's content. path: where it was read, with "/" or "\" between folders. layout: its
// Root's, as registerPlace takes it.
// -> { path, ticket, repo, folder, front, eol, lines, items, tableEnd }
// items: { code, letter, num, status, by, date, text, evidence, line, ok: true }
//      | { code, letter, num, line, raw, ok: false, problem }
// line is the zero-based line index. tableEnd is the line index after the last row of the
// table that holds the last Item (the end of the first table when there are no Items).
export function parse(text, path, layout = "repo") {
  const place = registerPlace(path, layout) ?? { ticket: "", repo: "", folder: "" };
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const items = [];
  const seen = new Map(); // code -> first line index
  lines.forEach((line, at) => {
    if (!line.trimStart().startsWith("|")) return;
    const cells = splitCells(line);
    const m = CODE.exec(cells[0] ?? "");
    if (!m) return;
    const code = cells[0], letter = m[1], num = Number(m[2]);
    const bad = (problem) => items.push({ code, letter, num, line: at, raw: line, ok: false, problem });
    const first = seen.get(code);
    if (first == null) seen.set(code, at);
    if (!LETTERS.includes(letter)) return bad(`unknown type ${letter}`);
    if (cells.length !== 4 && cells.length !== 5) return bad(`${cells.length} cells, expected 5`);
    const st = readStatus(cells[1]);
    if (!st) return bad(`status '${cells[1]}'`);
    if (!realDate(cells[2])) return bad(`date '${cells[2]}'`);
    if (first != null) return bad(`duplicate of line ${first + 1}`);
    items.push({ code, letter, num, status: st.status, by: st.by, date: cells[2], text: unescape(cells[3]), evidence: unescape(cells[4] ?? ""), line: at, ok: true });
  });
  const isRow = (i) => lines[i] != null && lines[i].trimStart().startsWith("|");
  let tableEnd;
  if (items.length) {
    let i = items.at(-1).line;
    while (isRow(i + 1)) i++;
    tableEnd = i + 1;
  } else {
    let i = lines.findIndex((_l, n) => isRow(n));
    if (i < 0) tableEnd = lines.length;
    else { while (isRow(i + 1)) i++; tableEnd = i + 1; }
  }
  const front = frontMatter(lines);
  if (layout === "flat" && place.ticket) place.repo = front.repo || null;
  return { path, ...place, front, eol, lines, items, tableEnd };
}

// Where each cell of a table row sits in the line: [start, end) of the text between two pipes,
// with the same splitting rules as splitCells. The edges outside the first and last pipe are not cells.
function cellSpans(line) {
  const pipes = splitPipes(line);
  return pipes.slice(1).map((end, n) => [pipes[n] + 1, end]);
}

// The line with one cell's content replaced, keeping the spaces around it.
function replaceCell(line, [a, b], value) {
  const cell = line.slice(a, b);
  const lead = cell.length - cell.trimStart().length;
  const trail = cell.length - cell.trimEnd().length;
  return line.slice(0, a + lead) + value + line.slice(b - trail);
}

// text with the Status and Date of the readable Item `code` set to status and today. Every other
// byte stays, line endings included. Throws "can't edit" when no readable Item has that Code.
// status: "open", "settled" or "superseded by <Code>". today: YYYY-MM-DD.
export function setStatus(text, code, status, today) {
  if (!/^(open|settled|superseded by [A-Z]\d+)$/.test(status)) throw new Error(`status '${status}' is not one a Register takes`);
  if (!realDate(today)) throw new Error(`date '${today}' is not YYYY-MM-DD`);
  const item = parse(text, "").items.find((i) => i.ok && i.code === code);
  if (!item) throw new Error(`can't edit ${code}: no readable Item has that Code`);
  // Lines at even indexes, their endings at odd ones.
  const parts = text.split(/(\r?\n)/);
  const line = parts[item.line * 2];
  const spans = cellSpans(line);
  // Date first: it sits after the Status, so the Status's offsets stay right.
  parts[item.line * 2] = replaceCell(replaceCell(line, spans[2], today), spans[1], status);
  return parts.join("");
}

// A Register read again: `fresh` is the new read, an error entry ({ path, …, error }) or null when the
// file is gone. A failed read keeps the last good Items (old), marked `stale` with the error, so a
// file that another program holds for a moment does not empty the list. Gone drops the Register.
export function keepGood(old, fresh) {
  if (fresh?.error && old && !old.error) return { ...old, stale: fresh.error };
  return fresh;
}

// A cell's text as written: on one line, with a typed backslash before | ` [ or \ escaped as \\, every
// pipe escaped as \|, and each backtick or [ that starts an unclosed span escaped as \` or \[, so it
// cannot pair with one in a later cell. The row then always reads back with the same cells, and
// parse shows the cell exactly as typed.
function cellText(v) {
  const s = String(v ?? "").replace(/\s*\r?\n\s*/g, " ").trim().replace(/\\(?=[|`[\\])/g, "\\\\").replace(/\|/g, "\\|");
  const at = [];
  walk(s, (kind, i) => kind === "open" && at.push(i));
  return at.reduceRight((t, i) => t.slice(0, i) + "\\" + t.slice(i), s);
}

// Evidence as typed, with each typed \| inside a closed [[…]] read as the Obsidian alias pipe |, so
// cellText writes it once (\|), the form Obsidian keeps in a table. A \\ there stays a pair. Text
// outside a closed [[…]], or inside a backtick span, is unchanged.
export function aliasPipes(v) {
  const s = String(v ?? "").replace(/\s*\r?\n\s*/g, " ").trim();
  const links = [];
  walk(s, (kind, i, end) => kind === "link" && links.push([i, end]));
  const one = (m, c) => (c === "|" ? "|" : m);
  return links.reduceRight((t, [a, b]) => t.slice(0, a) + t.slice(a, b).replace(/\\([\\|])/g, one) + t.slice(b), s);
}

// One table row for item { code, status, date, text, evidence }, without a line ending.
export function formatRow(item) {
  return `| ${item.code} | ${item.status} | ${item.date} | ${cellText(item.text)} | ${cellText(aliasPipes(item.evidence))} |`;
}

const HEADER = ["| Code | Status | Date | Decision and why | Evidence |", "|---|---|---|---|---|"];

// text with item's row inserted after the last table row (tableEnd), with the file's line ending.
// When the table ends the file, the row goes at the end, after a line ending if the file has none.
// When the file has no table, the decision skill's header row and separator go at the end first, after
// a blank line unless the file is empty or ends on a heading or a blank line.
// Every other line stays byte for byte.
export function append(text, item) {
  const { eol, lines, tableEnd } = parse(text, "");
  const row = formatRow(item) + eol;
  if (!lines.some((l) => l.trimStart().startsWith("|"))) {
    const body = text.replace(/(\r?\n)+$/, "");
    const last = body.split(/\r?\n/).at(-1).trim();
    const end = text === "" ? "" : text.endsWith("\n") ? "" : eol;
    const gap = body === "" || last.startsWith("#") || /(\r?\n){2}$/.test(text) ? "" : eol;
    return text + end + gap + HEADER.join(eol) + eol + row;
  }
  // Lines at even indexes, their endings at odd ones.
  const parts = text.split(/(\r?\n)/);
  const count = (parts.length + 1) / 2;
  if (tableEnd >= count) return text + eol + row;
  const at = parts.slice(0, tableEnd * 2).join("").length;
  return text.slice(0, at) + row + text.slice(at);
}

// The next free Code for a letter: the highest number used with it, readable or not, superseded or
// not, plus one.
export function nextCode(items, letter) {
  const top = items.filter((i) => i.letter === letter).reduce((n, i) => Math.max(n, i.num), 0);
  return `${letter}${top + 1}`;
}
