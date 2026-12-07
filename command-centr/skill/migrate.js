// Migrate: moves one ticket folder from one Root to a Home root, in three runs. Pure over an injected fs,
// so Node tests it and decision.mjs runs it on the real one.
//
//   plan     what a move would do: the files, the links, the inbound links (R1), the repo: line, the
//            target's state and any reason to stop. Writes nothing.
//   copy     makes the target's folders and writes every file it lacks. Never overwrites.
//   readBack every source file read again and compared with the target, and every link that was ok
//            resolved from the target Root to the copy.
//   remove   deletes the source folder. The caller runs it only after a passing readBack in the same run.
//
// fs: kind(path) -> "dir" | "file" | "link" | "other" | null, list(dir) -> [{ name, kind }],
// read(path) -> Buffer, write(path, bytes) (fails when the file exists), mkdir(path), remove(path).
// Paths of files below a folder are relative, with "/". Links (symlinks) are never followed or copied.
import { join, posix } from "node:path";
import { parse, TICKET_FOLDER } from "../mods/command-centr/register.js";
import { classify, makeIndex, resolve } from "../mods/command-centr/evidence.js";
import { below } from "../mods/command-centr/roots.js";

export const REGISTER = "decisions.md";

const slash = (p) => p.replace(/\\/g, "/");
const at = (base, rel) => (rel ? join(base, ...rel.split("/")) : base);
// path below base, as within compares paths (a drive path in any case), or null.
const relTo = (base, path) => below(path, base);

// Every folder, file and link below dir: { dirs, files, links }, relative paths in walk order.
// skip(name) leaves out a folder and everything below it.
export function walk(fs, dir, skip = () => false) {
  const out = { dirs: [], files: [], links: [] };
  const go = (rel) => {
    const entries = [...fs.list(at(dir, rel))].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.kind === "dir") { if (skip(e.name)) continue; out.dirs.push(r); go(r); }
      else if (e.kind === "file") out.files.push(r);
      else out.links.push(r);
    }
  };
  go("");
  return out;
}

// The notes of a vault, as Command Centr lists them: dot folders and node_modules left out.
const vaultWalk = (fs, vault) => (fs.kind(vault) === "dir" ? walk(fs, vault, (n) => n.startsWith(".") || n === "node_modules").files : []);

// A link's note part, from the note at from (vault path), -> the vault file it opens, or null. A
// relative path (../x/y.md) is taken from the note's folder first, then Vaultr's rule.
function opens(index, name, from) {
  const n = slash(name.trim());
  if (n.includes("/") && !n.startsWith("/")) {
    const dir = from.includes("/") ? from.slice(0, from.lastIndexOf("/") + 1) : "";
    const joined = posix.normalize(dir + n);
    if (!joined.startsWith("../")) {
      const hit = index.lower.get(joined.toLowerCase()) ?? index.lower.get(`${joined.toLowerCase()}.md`);
      if (hit) return hit;
    }
  }
  return resolve(index, n, from);
}

const inside = (file, folderRel) => file.toLowerCase().startsWith(folderRel.toLowerCase() + "/");

// Every wikilink and Markdown link in a note's text, as written.
const linksIn = (text) => [...text.matchAll(/!?\[\[[^\]\n]+\]\]|!?\[[^\]\n]*\]\([^)\n]+\)/g)].map((m) => m[0]);

// The file's lines (s: its bytes as latin1): { text, eol, end }, text decoded as parse decodes it,
// end the byte offset where the line's text ends.
function linesOf(s) {
  const out = [];
  let start = 0;
  while (start <= s.length) {
    const nl = s.indexOf("\n", start);
    const end = nl < 0 ? s.length : nl;
    const cr = nl > start && s[nl - 1] === "\r";
    const raw = s.slice(start, cr ? end - 1 : end);
    out.push({ text: Buffer.from(raw, "latin1").toString("utf8"), eol: nl < 0 ? "" : cr ? "\r\n" : "\n", end: start + raw.length });
    if (nl < 0) break;
    start = nl + 1;
  }
  return out;
}

// The front matter as parse (register.js frontMatter) finds it: the first line is "---" once trimmed,
// and it runs to the next such line or the end. -> { lines, close } (close: lines.length when
// it never closes), or null.
function frontOf(s) {
  const lines = linesOf(s);
  if (lines[0].text.trim() !== "---") return null;
  let close = 1;
  while (close < lines.length && lines[close].text.trim() !== "---") close++;
  return { lines, close };
}

// A front matter line's key as parse reads it, or null.
const keyOf = (text) => /^([A-Za-z_][\w-]*):/.exec(text)?.[1] ?? null;

// The bytes of the copied Register: the source's, with "repo: <repo>" after its front matter's type: line
// (where a new flat Register has it), ended as that line is, else at the end of its front matter, else
// in a new front matter. The front matter is found as parse finds it (a BOM, spaces around ---).
// Unchanged when parse reads a repo key in it already, or there is no repo. Every other byte is kept.
export function withRepo(bytes, repo) {
  if (!repo) return bytes;
  const s = bytes.toString("latin1");
  const bom = s.startsWith("\xEF\xBB\xBF") ? 3 : 0;
  const fileEol = s.includes("\r\n") ? "\r\n" : "\n";
  const fm = frontOf(s);
  const insert = (at, text) => Buffer.concat([bytes.subarray(0, at), Buffer.from(text, "utf8"), bytes.subarray(at)]);
  if (!fm) return insert(bom, `---${fileEol}repo: ${repo}${fileEol}---${fileEol}`);
  const body = fm.lines.slice(1, fm.close);
  if (body.some((l) => keyOf(l.text) === "repo")) return bytes;
  // After the type: line, else after the last line of the front matter (the opening --- when it is empty).
  const after = body.find((l) => keyOf(l.text) === "type") ?? fm.lines[fm.close - 1];
  const eol = after.eol || (fm.lines.find((l) => l.eol)?.eol ?? fileEol);
  return after.eol ? insert(after.end + after.eol.length, `repo: ${repo}${eol}`) : insert(after.end, `${eol}repo: ${repo}`);
}

// Whether copy is source with only a repo: <repo> line added, checked with the reader, not withRepo:
// parse(copy) reads the source's front matter plus repo, every Item row is the same bytes, and the copy
// is the source with one run of bytes added, which is "repo: <repo>" and its line ending, or a new front
// matter holding only it. -> null when it is, else why not.
export function repoAdded(source, copy, repo) {
  if (!repo) return same(source, copy) ? null : "differs";
  const a = parse(source.toString("utf8"), ""), b = parse(copy.toString("utf8"), "");
  const want = { ...a.front, repo: repo.trim() };
  if (a.front.repo != null) return same(source, copy) ? null : "differs";
  const keys = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  if (keys(b.front) !== keys(want)) return `its front matter reads ${JSON.stringify(b.front)}, not the source's with repo: ${repo}`;
  // The file's BOM stays first, so a row on the source's first line loses it in the copy.
  const rows = (r) => r.items.map((i) => (i.line === 0 ? r.lines[0].replace(/^\uFEFF/, "") : r.lines[i.line]));
  if (JSON.stringify(rows(a)) !== JSON.stringify(rows(b))) return "its Item rows differ from the source's";
  // One run of bytes added at some place at: copy[0, at) and copy[at + added, end) are the source's.
  // pre and post are the longest common start and end, so at runs over [source.length - post, pre].
  const added = copy.length - source.length;
  if (added <= 0) return "differs";
  let pre = 0;
  while (pre < source.length && source[pre] === copy[pre]) pre++;
  let post = 0;
  while (post < source.length && source[source.length - 1 - post] === copy[copy.length - 1 - post]) post++;
  const ok = new Set([`repo: ${repo}\n`, `repo: ${repo}\r\n`, `\nrepo: ${repo}`, `\r\nrepo: ${repo}`,
    `---\nrepo: ${repo}\n---\n`, `---\r\nrepo: ${repo}\r\n---\r\n`]);
  for (let at = source.length - post; at <= pre; at++) {
    if (ok.has(copy.subarray(at, at + added).toString("utf8"))) return null;
  }
  return "differs";
}

const same = (a, b) => a != null && b != null && Buffer.compare(a, b) === 0;
const readOr = (fs, p) => (fs.kind(p) === "file" ? fs.read(p) : null);

// from, to: Roots ({ name, docs, vault, layout }). folder: the ticket folder in from. repo: the repo it
// belongs to (its repo folder, or a flat Register's repo:), or null.
// -> { ticket, from, to, source, target, sourceRel, targetRel, dirs, files: [{ path, size }], total,
//      skipped, register, links: [{ evidence, codes, state, path }], inbound: [{ note, link }],
//      state: "new" | "partial" | "same" | "differs", differs: [path], stop: message | null }
export function plan(fs, { ticket, from, to, folder, repo }) {
  const name = slash(folder).split("/").at(-1);
  const target = join(to.docs, name);
  const tree = walk(fs, folder);
  const register = tree.files.includes(REGISTER) ? withRepo(fs.read(at(folder, REGISTER)), repo) : null;
  const files = tree.files.map((path) => ({ path, size: fs.read(at(folder, path)).length }));
  const want = (path) => (path === REGISTER ? register : fs.read(at(folder, path)));

  // The source vault: the Register's Evidence and the notes that link into the folder.
  const vaultFiles = vaultWalk(fs, from.vault);
  const index = makeIndex(vaultFiles);
  const sourceRel = relTo(from.vault, folder);
  const regRel = `${sourceRel}/${REGISTER}`;
  const links = [];
  if (register && sourceRel != null) {
    const byLink = new Map();
    for (const i of parse(fs.read(at(folder, REGISTER)).toString("utf8"), regRel).items) {
      if (!i.ok) continue;
      const cell = classify(i.evidence);
      if (cell.kind !== "note") continue;
      const key = i.evidence.trim();
      if (!byLink.has(key)) {
        const hit = opens(index, cell.name, regRel);
        byLink.set(key, { evidence: key, codes: [], state: !hit ? "missing" : inside(hit, sourceRel) ? "ok" : "outside", path: hit });
      }
      byLink.get(key).codes.push(i.code);
    }
    links.push(...byLink.values());
  }
  const inbound = [];
  for (const note of sourceRel == null ? [] : vaultFiles) {
    if (!/\.md$/i.test(note) || inside(note, sourceRel)) continue;
    for (const link of linksIn(fs.read(at(from.vault, note)).toString("utf8"))) {
      const cell = classify(link);
      if (cell.kind !== "note" || !cell.name) continue;
      const hit = opens(index, cell.name, note);
      if (hit && inside(hit, sourceRel)) inbound.push({ note, link });
    }
  }

  // The target: what is there already, and whether it may be written.
  let state = "new";
  const differs = [];
  const kind = fs.kind(target);
  if (kind && kind !== "dir") { state = "differs"; differs.push(name); }
  else if (kind === "dir") {
    const there = walk(fs, target);
    const ours = new Set([...tree.dirs, ...tree.files]);
    for (const p of [...there.dirs, ...there.files, ...there.links]) if (!ours.has(p)) differs.push(p);
    for (const d of tree.dirs) if (there.files.includes(d) || there.links.includes(d)) differs.push(d);
    let missing = 0;
    for (const f of tree.files) {
      const got = readOr(fs, at(target, f));
      if (got == null && fs.kind(at(target, f)) == null) missing++;
      else if (!same(got, want(f))) differs.push(f);
    }
    state = differs.length ? "differs" : missing || tree.dirs.some((d) => fs.kind(at(target, d)) !== "dir") ? "partial" : "same";
  }
  let stop = null;
  if (sourceRel == null) stop = `${folder} is not inside ${from.name}'s vault ${from.vault}`;
  else if (fs.kind(to.docs) !== "dir") stop = `${to.name}'s docs folder ${to.docs} does not exist`;
  else if (state === "differs") stop = `${target} exists and differs from the source:\n${[...new Set(differs)].join("\n")}`;
  else {
    const short = ticket.length <= 3;
    const others = fs.list(to.docs)
      .filter((e) => e.kind === "dir" && e.name !== name && TICKET_FOLDER.exec(e.name)?.[1] === ticket)
      .filter((e) => {
        if (!short) return true;
        const reg = readOr(fs, join(to.docs, e.name, REGISTER));
        return reg != null && parse(reg.toString("utf8"), "").front.repo === repo;
      })
      .map((e) => join(to.docs, e.name));
    if (others.length) stop = `${to.name} already has a folder for ${ticket}${short ? ` with repo: ${repo}` : ""}:\n${others.join("\n")}`;
  }
  return {
    ticket, from, to, source: folder, target, sourceRel, targetRel: relTo(to.vault, target), dirs: tree.dirs, files,
    total: files.reduce((n, f) => n + f.size, 0), skipped: tree.links, register, repo: register && !same(register, fs.read(at(folder, REGISTER))) ? repo : null,
    links, inbound, state, differs: [...new Set(differs)], stop,
  };
}

// Makes the target's folders and writes each file it lacks: the source's bytes, or the Register with repo:.
export function copy(fs, p) {
  if (fs.kind(p.target) == null) fs.mkdir(p.target);
  for (const d of p.dirs) if (fs.kind(at(p.target, d)) == null) fs.mkdir(at(p.target, d));
  for (const f of p.files) {
    const to = at(p.target, f.path);
    if (fs.kind(to) != null) continue;
    fs.write(to, f.path === REGISTER ? p.register : fs.read(at(p.source, f.path)));
  }
}

// Reads every source file again and its copy: each must be equal byte for byte, the Register to the
// source with only its repo: line added. Each link that was ok must open the copy from the target Root.
// -> [{ path, why }], empty when the copy is good.
export function readBack(fs, p) {
  const bad = [];
  if (fs.kind(p.target) !== "dir") return [{ path: p.target, why: "missing" }];
  for (const d of p.dirs) if (fs.kind(at(p.target, d)) !== "dir") bad.push({ path: d, why: "missing folder" });
  for (const f of p.files) {
    const src = readOr(fs, at(p.source, f.path));
    if (src == null) { bad.push({ path: f.path, why: "gone from the source" }); continue; }
    const got = readOr(fs, at(p.target, f.path));
    if (got == null) { bad.push({ path: f.path, why: "missing" }); continue; }
    const why = f.path === REGISTER ? repoAdded(src, got, p.repo) : same(got, src) ? null : "differs";
    if (why) bad.push({ path: f.path, why });
  }
  const ok = p.links.filter((l) => l.state === "ok");
  if (ok.length && p.targetRel != null) {
    const index = makeIndex(vaultWalk(fs, p.to.vault));
    const reg = `${p.targetRel}/${REGISTER}`;
    for (const l of ok) {
      const want = `${p.targetRel}${l.path.slice(p.sourceRel.length)}`.toLowerCase();
      const hit = opens(index, classify(l.evidence).name, reg);
      if (hit?.toLowerCase() !== want) bad.push({ path: REGISTER, why: `${l.evidence} opens ${hit ?? "nothing"} from ${p.to.name}, not the copy` });
    }
  }
  return bad;
}

export const remove = (fs, p) => fs.remove(p.source);
