// An Item's Evidence: what its cell links to, which vault file that is, and the section to show.
// Pure, so node can test it. The name index, resolver, heading key and Markdown transform are
// copied from Vaultr (vault.js, md.js), one mod per idea. Paths are below the vault, with "/".

const SCHEME = "command-centr://open/";
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const WEB = /^https?:\/\//i;

const slash = (p) => p.replace(/\\/g, "/");
const base = (p) => p.slice(p.lastIndexOf("/") + 1);
const stem = (p) => base(p).replace(/\.md$/i, "");
const isNote = (p) => /\.md$/i.test(p);
const order = (a, b) => { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; };
const dirOf = (p) => (p && p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "");
function safeDecode(s) { try { return decodeURI(s); } catch { return s; } }

export const headingKey = (text) => text.replace(/[*_`=\[\]]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

export function splitFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return m ? { front: m[1], body: text.slice(m[0].length) } : { front: null, body: text };
}

// "Note#Heading|Alias" or "Note#Heading\|Alias" -> { target: "Note#Heading", label: "Alias" }
function parts(inner) {
  const [target, alias] = inner.split(/\\?\|/);
  return { target: target.trim(), label: (alias ?? target.replace(/^#/, "").replace(/#/g, " > ")).trim() };
}

// "Note#Heading" -> { name, heading | null }
function splitTarget(target) {
  const at = target.indexOf("#");
  return at < 0 ? { name: target.trim(), heading: null } : { name: target.slice(0, at).trim(), heading: target.slice(at + 1).trim() || null };
}

// An Evidence cell -> { kind: "note", name, heading, link } | { kind: "url", url, link } | { kind: "none" }.
// The first wikilink wins, then the first Markdown link, then a URL; anything else is a bare path.
export function classify(cell) {
  const link = (cell ?? "").trim();
  if (!link) return { kind: "none" };
  const wiki = /!?\[\[([^\]\n]+)\]\]/.exec(link);
  if (wiki) return { kind: "note", ...splitTarget(parts(wiki[1]).target), link };
  const md = /!?\[[^\]\n]*\]\(([^)\s]+)[^)\n]*\)/.exec(link);
  if (md) {
    if (WEB.test(md[1])) return { kind: "url", url: md[1], link };
    return { kind: "note", ...splitTarget(safeDecode(md[1])), link };
  }
  const url = /https?:\/\/[^\s<>()]+/i.exec(link);
  if (url) return { kind: "url", url: url[0].replace(/[.,;:!?]+$/, ""), link };
  return { kind: "note", ...splitTarget(link), link };
}

// files: every file below the vault.
export function makeIndex(files) {
  const sorted = [...files].map(slash).sort(order);
  const lower = new Map();  // lowercased path -> path
  const byName = new Map(); // lowercased base name (notes without .md) -> paths
  for (const f of sorted) {
    lower.set(f.toLowerCase(), f);
    const key = stem(f).toLowerCase();
    if (byName.has(key)) byName.get(key).push(f); else byName.set(key, [f]);
  }
  return { files: sorted, lower, byName };
}

// A link's note part -> a file below the vault, or null. Vaultr's rule: a path from the vault root,
// then from the Register's folder, then the base name anywhere. Of several with that base name,
// one under the Register's (ticket) folder wins, then Vaultr's order.
export function resolve(index, name, from) {
  const want = slash(name.trim()).replace(/^\.\//, "").replace(/^\//, "").toLowerCase();
  if (!want) return null;
  const dir = dirOf(from).toLowerCase();
  for (const candidate of [want, `${want}.md`, dir + want, `${dir}${want}.md`]) {
    const hit = index.lower.get(candidate);
    if (hit) return hit;
  }
  const hits = index.byName.get(stem(want)) ?? [];
  const named = hits.filter((f) => { const l = f.toLowerCase(); return l.endsWith(`/${want}`) || l.endsWith(`/${want}.md`); });
  const pool = named.length ? named : want.includes("/") ? [] : [...hits.filter(isNote), ...hits.filter((f) => !isNote(f))];
  return pool.find((f) => dir && f.toLowerCase().startsWith(dir)) ?? pool[0] ?? null;
}

// A classified cell and the Register's path -> what the pane shows:
// { kind: "note", path, heading, link } | { kind: "missing", link } | { kind: "url", url, link } | { kind: "none" }.
export function locate(cell, register, index) {
  if (cell.kind !== "note") return cell;
  const path = resolve(index, cell.name, register);
  return path ? { kind: "note", path, heading: cell.heading, link: cell.link } : { kind: "missing", link: cell.link };
}

// The heading's section: its line through the line before the next heading of the same or a higher
// level. No heading: the whole note. A heading not found: the whole note and a notice. Front matter
// is never shown.
export function section(text, heading, name = "this note") {
  const lines = splitFrontmatter(text).body.split(/\r?\n/);
  const whole = { text: lines.join("\n").trim(), notice: null };
  if (!heading) return whole;
  const want = headingKey(heading);
  let start = -1, level = 0, end = lines.length, fence = null;
  for (let i = 0; i < lines.length; i++) {
    const f = /^\s*(`{3,}|~{3,})/.exec(lines[i]);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; }
    if (fence) continue;
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(lines[i]);
    if (!h) continue;
    if (start < 0) { if (headingKey(h[2]) === want) { start = i; level = h[1].length; } }
    else if (h[1].length <= level) { end = i; break; }
  }
  if (start < 0) return { ...whole, notice: `No heading "${heading}" in ${name}. Showing the whole note.` };
  return { text: lines.slice(start, end).join("\n").trim(), notice: null };
}

export const linkUrl = (target) => SCHEME + encodeURIComponent(target);

// The link target a clicked URL names, or null for any other URL.
export function parseLink(url) {
  const at = url.indexOf(SCHEME);
  if (at < 0) return null;
  try { return decodeURIComponent(url.slice(at + SCHEME.length)); } catch { return null; }
}

// Why a clicked URL that is not a vault link is not opened in the browser, or null for an http(s)
// URL. Only those open: a file: link in a note an agent wrote would run the file.
export function blockedLink(url) {
  const u = String(url ?? "").trim();
  if (WEB.test(u)) return null;
  const m = HAS_SCHEME.exec(u);
  // A one-letter scheme is a Windows drive: C:/tmp/a.bat.
  return m && m[0].length > 2 ? `Not opened: ${m[0].slice(0, -1).toLowerCase()} links are blocked.` : `Not opened: ${u} is not a web link.`;
}

function inline(text) {
  return text
    .replace(/%%.*?%%/g, "")
    .replace(/==(.+?)==/g, "**$1**")
    // Images are not copied in v1: they show as links, like an embed.
    .replace(/!\[[^\]\n]*\]\(([^)\s]+)[^)\n]*\)/g, (m, href) => (HAS_SCHEME.test(href) ? `[↪ ${href}](${href})` : `[↪ ${safeDecode(href)}](${linkUrl(safeDecode(href))})`))
    // A Markdown link to a file in the vault opens in Vaultr, like a wikilink.
    .replace(/\[([^\]\n]*)\]\(([^)\s]+)[^)\n]*\)/g, (m, label, href) => (HAS_SCHEME.test(href) ? m : `[${label}](${linkUrl(href.startsWith("#") ? href : safeDecode(href))})`))
    .replace(/!\[\[([^\]\n]+)\]\]/g, (_m, inner) => { const p = parts(inner); return `[↪ ${p.target}](${linkUrl(p.target)})`; })
    .replace(/\[\[([^\]\n]+)\]\]/g, (_m, inner) => { const p = parts(inner); return `[${p.label}](${linkUrl(p.target)})`; });
}

// Leaves `code spans` alone.
const line = (text) => text.split(/(`[^`]*`)/).map((s, i) => (i % 2 ? s : inline(s))).join("");

// Obsidian Markdown -> Markdown TextView draws. Code fences are left as they are.
export function toMarkdown(text) {
  const out = [];
  let fence = null;
  for (const raw of text.split(/\r?\n/)) {
    const f = /^\s*(`{3,}|~{3,})/.exec(raw);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; out.push(raw); continue; }
    if (fence) { out.push(raw); continue; }
    const callout = /^(\s*>\s*)\[!(\w+)\][+-]?\s*(.*)$/.exec(raw);
    if (callout) {
      const kind = callout[2][0].toUpperCase() + callout[2].slice(1).toLowerCase();
      out.push(`${callout[1]}**${kind}${callout[3] ? ": " + line(callout[3]) : ""}**`);
      continue;
    }
    out.push(line(raw));
  }
  return out.join("\n");
}

// Markdown -> its blocks (split on blank lines outside code fences), so the pane can scroll a block
// to the top: a scroll area moves only to a child.
export function blocks(md) {
  const out = [];
  let buf = [];
  let fence = null;
  const flush = () => { if (buf.join("").trim()) out.push(buf.join("\n")); buf = []; };
  for (const raw of md.split(/\r?\n/)) {
    const f = /^\s*(`{3,}|~{3,})/.exec(raw);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; }
    else if (!fence && !raw.trim()) { flush(); continue; }
    buf.push(raw);
  }
  flush();
  return out;
}
