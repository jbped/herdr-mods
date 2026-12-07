// Roots as data: the folders that hold Registers, listed in ~/.config/herdr-app/roots.json. Pure, so
// node can test it, and the decision skill imports it as it imports register.js.
// One Root is the Fallback root (today's vault, <repo>/<id>-<slug>/). Every other Root is a Home root:
// a home repo's docs folder with one flat <id>-<slug>/ folder per ticket, and the product repos it covers.

import { registerPlace } from "./register.js";

export const ROOTS_VERSION = 1;
const NAME = /^[a-z0-9-]{1,32}$/;
const LAYOUTS = ["repo", "flat"];

// A path as one comparable key per place: backslashes become "/", C:/x and /mnt/c/x both become c:/x
// (lowercased whole: Windows drives ignore case), \\wsl.localhost\<distro>\x and \\wsl$\<distro>\x
// become /x, POSIX paths keep their case, and a trailing "/" goes.
export function pathKey(path) {
  const { s, lower } = place(path);
  return lower ? s.toLowerCase() : s;
}

// pathKey's steps before the case: { s, lower }, lower true for a drive or UNC path.
function place(path) {
  let s = String(path ?? "").trim().replace(/\\/g, "/");
  s = s.replace(/^\/\/\?\//, ""); // a Windows long path, //?/C:/x
  const unc = s.startsWith("//");
  s = (unc ? "/" : "") + s.replace(/\/{2,}/g, "/");
  let lower = false;
  const wsl = /^\/\/(?:wsl\.localhost|wsl\$)\/[^/]+(\/.*)?$/i.exec(s);
  if (wsl) s = wsl[1] ?? "/";
  else {
    const mnt = /^\/mnt\/([a-z])(\/.*)?$/i.exec(s);
    if (mnt) s = `${mnt[1]}:${mnt[2] ?? ""}`;
    lower = /^[a-z]:/i.test(s) || s.startsWith("//");
  }
  if (s.length > 1) s = s.replace(/\/+$/, "");
  return { s: dots(s), lower };
}

// s with its "." and ".." segments resolved. ".." never climbs above the drive (c:), the share
// (//server/share) or "/". A relative path keeps the ".." it starts with.
function dots(s) {
  if (!/(^|\/)\.\.?(\/|$)/.test(s)) return s;
  const head = /^(?:[a-z]:(?=\/|$)|\/\/[^/]+(?:\/[^/]+)?|\/)/i.exec(s)?.[0] ?? "";
  const out = [];
  for (const seg of s.slice(head.length).split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") { if (out.length && out.at(-1) !== "..") out.pop(); else if (!head) out.push(seg); continue; }
    out.push(seg);
  }
  const rest = out.join("/");
  if (!head) return rest || ".";
  return head.endsWith("/") ? head + rest : rest ? `${head}/${rest}` : head;
}

// True when path is top or a folder below it.
export function within(path, top) {
  const k = pathKey(path), t = pathKey(top);
  return k === t || k.startsWith(t.endsWith("/") ? t : `${t}/`);
}

// The path below top, with "/", in path's own case: "" for top itself, null when path is not below it.
export function below(path, top) {
  if (!within(path, top)) return null;
  const depth = pathKey(top).split("/").filter(Boolean).length;
  return place(path).s.split("/").filter(Boolean).slice(depth).join("/");
}

// An absolute path in any form a person writes: C:/x, C:\x, /x, \\server\x.
export const isAbsolute = (p) => typeof p === "string" && /^(?:[a-z]:[\\/]|[\\/])/i.test(p.trim());

// The folder above a path, in the path's own form: C:/dev/home/docs -> C:/dev/home.
export function parentOf(path) {
  const s = String(path).replace(/[\\/]+$/, "");
  const at = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
  return at <= 0 ? s : s.slice(0, at);
}

// A path in the form this reader's fs opens. platform: "windows", "wsl" or another (Linux, macOS).
// Under WSL a drive path becomes /mnt/<drive>/ and \\wsl.localhost\<distro>\x becomes /x. On Windows
// /mnt/<drive>/x becomes <DRIVE>:/x. Every other path stays.
export function localPath(path, platform) {
  const s = String(path ?? "").trim();
  if (platform === "wsl") {
    const drive = /^([a-z]):(?:[\\/](.*))?$/i.exec(s);
    if (drive) {
      const rest = (drive[2] ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
      return `/mnt/${drive[1].toLowerCase()}${rest ? `/${rest}` : ""}`;
    }
    const wsl = /^[\\/]{2}(?:wsl\.localhost|wsl\$)[\\/][^\\/]+([\\/].*)?$/i.exec(s);
    if (wsl) return (wsl[1] ?? "/").replace(/\\/g, "/");
    return s;
  }
  if (platform === "windows") {
    const mnt = /^\/mnt\/([a-z])(?:\/(.*))?$/i.exec(s);
    if (mnt) return `${mnt[1].toUpperCase()}:/${(mnt[2] ?? "").replace(/\/+$/, "")}`;
  }
  return s;
}

// The offset of the first JSON syntax error in text. Engines word JSON.parse errors differently, and
// some name no position, so the file is scanned here.
const SCALAR = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
function jsonErrorAt(text) {
  let i = 0;
  const fail = () => { throw i; };
  const ws = () => { while (i < text.length && " \t\n\r".includes(text[i])) i++; };
  const string = () => {
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text.charCodeAt(i) < 0x20) fail();
      if (text[i] === "\\") { i++; if (!/["\\/bfnrt]/.test(text[i] ?? "") && !/^u[0-9a-fA-F]{4}/.test(text.slice(i, i + 5))) fail(); }
      i++;
    }
    if (text[i] !== '"') fail();
    i++;
  };
  const list = (close, item) => {
    i++; ws();
    if (text[i] === close) { i++; return; }
    for (;;) {
      item(); ws();
      if (text[i] === ",") { i++; continue; }
      if (text[i] === close) { i++; return; }
      fail();
    }
  };
  const value = () => {
    ws();
    if (text[i] === "{") return list("}", () => { ws(); if (text[i] !== '"') fail(); string(); ws(); if (text[i] !== ":") fail(); i++; value(); });
    if (text[i] === "[") return list("]", value);
    if (text[i] === '"') return string();
    SCALAR.lastIndex = i;
    const m = SCALAR.exec(text);
    if (!m) fail();
    i += m[0].length;
  };
  try { value(); ws(); return i < text.length ? i : text.length; } catch (at) { return typeof at === "number" ? at : text.length; }
}

// The line and column of an offset, both from 1.
function lineColumn(text, at) {
  const before = text.slice(0, at).split(/\r?\n/);
  return { line: before.length, column: before.at(-1).length + 1 };
}

// One Root entry -> the Root with its defaults, or a string saying what is wrong.
function readRoot(raw, index) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "not an object";
  const { name, docs } = raw;
  if (typeof name !== "string" || !NAME.test(name)) return `name ${JSON.stringify(name ?? null)} is not 1 to 32 lowercase letters, digits or -`;
  if (!isAbsolute(docs)) return `docs ${JSON.stringify(docs ?? null)} is not an absolute path`;
  const layout = raw.layout ?? "flat";
  if (!LAYOUTS.includes(layout)) return `layout ${JSON.stringify(layout)} is not repo or flat`;
  const vault = raw.vault ?? docs;
  if (!isAbsolute(vault) || !within(docs, vault)) return `vault ${JSON.stringify(vault)} does not hold docs`;
  if (raw.home != null && !isAbsolute(raw.home)) return `home ${JSON.stringify(raw.home)} is not an absolute path`;
  const repos = raw.repos ?? [];
  if (!Array.isArray(repos) || !repos.every(isAbsolute)) return "repos is not a list of absolute paths";
  if (raw.fallback != null && typeof raw.fallback !== "boolean") return "fallback is not true or false";
  const home = raw.home ?? (layout === "flat" ? parentOf(docs) : null);
  return { name, docs, vault, home, layout, fallback: raw.fallback === true, repos: [...repos], index };
}

// roots.json's text -> { ok: false, error: { message, line, column } } when the whole file is refused, else
// { ok: true, data, version, newer, roots, errors, fallback, problem, warnings }:
// data: the parsed object, unknown keys kept, for a write. roots: the Roots that work, in file order.
// errors: { index, name, message } for each Root skipped. fallback: the one Fallback root, or null.
// problem: why there is no single fallback, or null. warnings: a repo listed by two Roots.
export function parseRoots(text) {
  const body = String(text).replace(/^\uFEFF/, "");
  let data;
  try { data = JSON.parse(body); }
  catch { const at = jsonErrorAt(body); return { ok: false, error: { message: at < body.length ? `unexpected ${JSON.stringify(body[at])}` : "unexpected end", ...lineColumn(body, at) } }; }
  if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, error: { message: "roots.json is not an object", line: 1, column: 1 } };
  if (!Array.isArray(data.roots)) return { ok: false, error: { message: "\"roots\" is not a list", line: 1, column: 1 } };
  const version = data.version ?? ROOTS_VERSION;
  const errors = [];
  const read = [];
  const names = new Set();
  data.roots.forEach((raw, index) => {
    const r = readRoot(raw, index);
    const name = typeof raw?.name === "string" ? raw.name : null;
    if (typeof r === "string") { errors.push({ index, name, message: r }); return; }
    if (names.has(r.name)) { errors.push({ index, name, message: `the name ${r.name} is used twice` }); return; }
    names.add(r.name);
    read.push(r);
  });
  // A docs inside another Root's docs would have its Registers read twice: the inner one, or the
  // later of two equal ones, is skipped.
  const roots = read.filter((r, n) => {
    const outer = read.find((o, m) => m !== n && (pathKey(o.docs) === pathKey(r.docs) ? m < n : within(r.docs, o.docs)));
    if (outer) errors.push({ index: r.index, name: r.name, message: `docs is inside the Root ${outer.name}'s docs` });
    return !outer;
  });
  errors.sort((a, b) => a.index - b.index);
  const fallbacks = roots.filter((r) => r.fallback);
  const problem = fallbacks.length === 1 ? null
    : fallbacks.length ? `${fallbacks.length} fallback Roots: ${fallbacks.map((r) => r.name).join(", ")}` : "no fallback Root";
  const warnings = [];
  const seen = new Map();
  for (const r of roots) {
    for (const repo of r.repos) {
      const k = pathKey(repo);
      const first = seen.get(k);
      if (first && first !== r.name) warnings.push(`${repo} is listed by ${first} and ${r.name}`);
      else seen.set(k, r.name);
    }
  }
  return {
    ok: true, data, version, newer: typeof version === "number" && version > ROOTS_VERSION,
    roots, errors, fallback: fallbacks.length === 1 ? fallbacks[0] : null, problem, warnings,
  };
}

// The parsed object as roots.json's text: 2-space indentation, the file's own line ending, unknown keys kept.
export function rootsText(data, eol = "\n") {
  return JSON.stringify(data, null, 2).replace(/\n/g, eol) + eol;
}

// --- Picking a Root (Q46). place: { cwd, repoTop, commonTop }, commonTop the main checkout's folder. ---

// Steps 1 and 2: the Root whose home holds the place, else the Root that covers its repo. At each step
// the deepest match wins; two at the same depth tie.
// -> { kind: "root", root, step, why } | { kind: "tie", step, candidates } | null
export function placeRoot(place, roots) {
  const { cwd, commonTop } = place;
  const depth = (top) => {
    if (!top) return -1;
    if (cwd && within(cwd, top)) return pathKey(top).length;
    if (commonTop && pathKey(commonTop) === pathKey(top)) return pathKey(top).length;
    return -1;
  };
  const steps = [
    [1, (r) => [[r.home, `home ${r.home}`]]],
    [2, (r) => r.repos.map((p) => [p, `covers ${p}`])],
  ];
  for (const [step, tops] of steps) {
    let best = -1, hits = [];
    for (const r of roots) {
      for (const [top, why] of tops(r)) {
        const d = depth(top);
        if (d < 0 || d < best) continue;
        if (d > best) { best = d; hits = []; }
        if (!hits.some((h) => h.root === r)) hits.push({ root: r, why });
      }
    }
    if (hits.length === 1) return { kind: "root", root: hits[0].root, step, why: hits[0].why };
    if (hits.length > 1) return { kind: "tie", step, candidates: hits.map((h) => h.root) };
  }
  return null;
}

// The Root a place writes a ticket to. ticketIn(root, how) says whether a Root holds the ticket, how
// being "picked" (steps 1, 2), "other" (step 3, a Home root the place did not pick) or "fallback".
// -> { kind: "root", root, step, why, note? }   step 1 to 4
//  | { kind: "tie", step, candidates }          ask the person, then --root
//  | { kind: "elsewhere", root, step, why, others }  D7: the picked Home root lacks it, others hold it
//  | { kind: "none" }                            no Root matches and there is no fallback
export function pickRoot(place, roots, ticketIn = () => false, fallback = roots.find((r) => r.fallback) ?? null) {
  const inFallback = (not) => fallback && fallback !== not && ticketIn(fallback, "fallback");
  const homes = roots.filter((r) => r !== fallback);
  const at = placeRoot(place, roots);
  if (at?.kind === "tie") return at;
  if (at) {
    const { root } = at;
    if (ticketIn(root, root === fallback ? "fallback" : "picked")) {
      return inFallback(root) ? { ...at, note: `also in ${fallback.name}: migrate` } : at;
    }
    const others = homes.filter((r) => r !== root && ticketIn(r, "other"));
    if (others.length) return { kind: "elsewhere", root, step: at.step, why: at.why, others };
    if (inFallback(root)) return { kind: "root", root: fallback, step: 4, why: `${root.name} (step ${at.step}: ${at.why}) has no folder for it`, note: `in ${fallback.name}, not ${root.name}: migrate` };
    return at;
  }
  const holders = homes.filter((r) => ticketIn(r, "other"));
  if (holders.length === 1) return { kind: "root", root: holders[0], step: 3, why: "holds the ticket" };
  if (holders.length > 1) return { kind: "tie", step: 3, candidates: holders };
  return fallback ? { kind: "root", root: fallback, step: 4, why: "fallback" } : { kind: "none" };
}

// --- Command Centr's walk (#95). ---

// True when a file at rel, below a Root's docs, is a Register in that layout: repo takes
// <repo>/<id>-<slug>/decisions.md, flat takes <id>-<slug>/decisions.md.
export function registerIn(rel, layout) {
  const parts = String(rel).replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.at(-1) === "decisions.md" && parts.length === (layout === "flat" ? 2 : 3) && registerPlace(parts.join("/"), layout) != null;
}

// The Root whose vault holds an absolute path, the deepest vault first, or null.
export function vaultOf(path, roots) {
  let best = null;
  for (const r of roots) if (within(path, r.vault) && (!best || pathKey(r.vault).length > pathKey(best.vault).length)) best = r;
  return best;
}

// Roots by vault folder, in file order: one walk, one name index and one watch each.
// -> Map pathKey(vault) -> { key, vault, roots, sig }. sig names what a walk reads: each Root's docs and
// layout. A name is not in it, so a rename needs no walk.
export function vaultGroups(roots) {
  const groups = new Map();
  for (const r of roots) {
    const key = pathKey(r.vault);
    if (!groups.has(key)) groups.set(key, { key, vault: r.vault, roots: [] });
    groups.get(key).roots.push(r);
  }
  for (const g of groups.values()) g.sig = g.roots.map((r) => `${pathKey(r.docs)}|${r.layout}`).sort().join("\n");
  return groups;
}

// What a roots.json change does to the groups: walk the added and changed ones, drop the removed
// ones, keep the rest as read. -> { walk, drop, keep }, lists of group keys.
export function planWalk(before, after) {
  const walk = [], keep = [];
  for (const [key, g] of after) (before.get(key)?.sig === g.sig ? keep : walk).push(key);
  return { walk, drop: [...before.keys()].filter((key) => !after.has(key)), keep };
}

// --- The Roots screen's edits (#97). Each takes roots.json's parsed object and returns
// { ok: true, data }, a new object with only the changed field replaced, so unknown keys and the
// person's order stay, or { ok: false, error } and changes nothing. index is the Root's place in
// data.roots, which a Root that does not read (parseRoots' errors) has too.

// The file the first save writes when there is none: the old vault setting as the Fallback root
// (Q51), else no Roots yet. docs: the folder Command Centr reads today.
export function firstRoots(vault, docs = vault ? `${vault}/docs` : null) {
  return { version: ROOTS_VERSION, roots: vault ? [{ name: "vault", docs, vault, layout: "repo", fallback: true }] : [] };
}

const entryAt = (data, index) => {
  const e = Array.isArray(data?.roots) ? data.roots[index] : undefined;
  return e && typeof e === "object" && !Array.isArray(e) ? e : null;
};

// The indexes of the Roots that read, for the guard below.
function valid(data) {
  const r = parseRoots(rootsText(data));
  const bad = new Set(r.ok ? r.errors.map((e) => e.index) : data.roots.map((_, i) => i));
  return new Set(data.roots.map((_, i) => i).filter((i) => !bad.has(i)));
}

// The edit as a result: refused when it would make a Root that reads stop reading (the changed one,
// or another through a clash), with that Root's error. A Root that did not read may be fixed one
// field at a time. Roots are compared by index: changed is the edited Root's index in after, wasValid
// whether it read before, and from(i) a Root's index in before for its index i in after.
function checked(before, after, { changed = null, wasValid = true, from = (i) => i } = {}) {
  const r = parseRoots(rootsText(after));
  if (!r.ok) return { ok: false, error: r.error.message };
  const ok = valid(before);
  for (const e of r.errors) {
    const self = e.index === changed;
    if (self ? wasValid : ok.has(from(e.index))) {
      return { ok: false, error: self ? e.message : `${e.name ?? "another Root"}: ${e.message}` };
    }
  }
  return { ok: true, data: after };
}

// Replaces the entry at index with next.
function put(data, index, next) {
  const roots = data.roots.slice();
  roots[index] = next;
  return { ...data, roots };
}

function edit(data, index, fn) {
  const e = entryAt(data, index);
  if (!e) return { ok: false, error: `There is no Root at ${index + 1}.` };
  const next = fn(e);
  if (typeof next === "string") return { ok: false, error: next };
  return checked(data, put(data, index, next), { changed: index, wasValid: valid(data).has(index) });
}

const nameError = (name) => (typeof name === "string" && NAME.test(name) ? null
  : "A name is 1 to 32 lowercase letters, digits or -.");

// A new Root at the end: { name, docs, layout }. It is the fallback when no Root is.
export function addRoot(data, { name, docs, layout }) {
  const bad = nameError(name);
  if (bad) return { ok: false, error: bad };
  const roots = Array.isArray(data?.roots) ? data.roots : [];
  if (roots.some((e) => e?.name === name)) return { ok: false, error: `The name ${name} is used by another Root.` };
  const entry = { name, docs, layout };
  if (!roots.some((e) => e?.fallback === true)) entry.fallback = true;
  return checked({ ...data, roots }, { ...data, roots: [...roots, entry] }, { changed: roots.length });
}

// The Root at index leaves the list. Its folder stays on disk. The Fallback root stays.
export function removeRoot(data, index) {
  const e = entryAt(data, index);
  if (!e) return { ok: false, error: `There is no Root at ${index + 1}.` };
  if (e.fallback === true) return { ok: false, error: "Make another Root the fallback first." };
  return checked(data, { ...data, roots: data.roots.filter((_, i) => i !== index) }, { from: (i) => (i >= index ? i + 1 : i) });
}

export function renameRoot(data, index, name) {
  return edit(data, index, (e) => {
    if (e.name === name) return e;
    const bad = nameError(name);
    if (bad) return bad;
    if (data.roots.some((o, i) => i !== index && o?.name === name)) return `The name ${name} is used by another Root.`;
    return { ...e, name };
  });
}

// docs, vault, home (absolute folders) or layout ("flat" | "repo").
export function setRootField(data, index, field, value) {
  if (!["docs", "vault", "home", "layout"].includes(field)) return { ok: false, error: `${field} is not a field the Roots screen sets.` };
  return edit(data, index, (e) => {
    if (field === "layout" ? !LAYOUTS.includes(value) : !isAbsolute(value)) {
      return field === "layout" ? `layout ${JSON.stringify(value)} is not repo or flat` : `${field} ${JSON.stringify(value)} is not an absolute path`;
    }
    return { ...e, [field]: value };
  });
}

// The Root at index becomes the one fallback: every other Root marked fallback is marked false.
export function setFallback(data, index) {
  const e = entryAt(data, index);
  if (!e) return { ok: false, error: `There is no Root at ${index + 1}.` };
  const roots = data.roots.map((o, i) => (i === index ? (o.fallback === true ? o : { ...o, fallback: true })
    : o && typeof o === "object" && o.fallback === true ? { ...o, fallback: false } : o));
  return checked(data, { ...data, roots }, { changed: index, wasValid: valid(data).has(index) });
}

// A Covered repo at the end of the Root's repos.
export function addRepo(data, index, path) {
  return edit(data, index, (e) => {
    if (!isAbsolute(path)) return `${path} is not an absolute path`;
    const repos = Array.isArray(e.repos) ? e.repos : [];
    if (repos.some((p) => typeof p === "string" && pathKey(p) === pathKey(path))) return `${e.name} already covers ${path}.`;
    return { ...e, repos: [...repos, path] };
  });
}

// The Root's repo at place at leaves its repos.
export function removeRepo(data, index, at) {
  return edit(data, index, (e) => {
    if (!Array.isArray(e.repos) || at < 0 || at >= e.repos.length) return `${e.name} has no repo at ${at + 1}.`;
    return { ...e, repos: e.repos.filter((_, i) => i !== at) };
  });
}

// A new Root's layout from the files below its docs folder ("/" or "\" paths): "repo" when it holds
// <a>/<id>-<slug>/decisions.md and no <id>-<slug>/decisions.md, else "flat".
export function detectLayout(files) {
  const rels = files.map((f) => String(f).replace(/\\/g, "/"));
  return rels.some((f) => registerIn(f, "repo")) && !rels.some((f) => registerIn(f, "flat")) ? "repo" : "flat";
}

// Herdr's writeTextFile refuses a write whose expected text is no longer on disk with this error.
const STALE = /changed outside Herdr/i;

// Writes data as roots.json, only if the file is still snapshot (null: there is no file, so the write
// only creates it). read and write are injected: write(path, text, expected) is Herdr's writeTextFile.
// A data that does not read, or a snapshot that does not parse, is never written: the person's text stays.
// -> { kind: "saved", text } | { kind: "conflict", text, message } (text: the file read again)
//  | { kind: "failed", text, message }
export async function writeRoots({ path, snapshot, data, key, read, write }) {
  if (snapshot != null && !parseRoots(snapshot).ok) return { kind: "failed", text: snapshot, message: "roots.json is not valid, so it was not written. Fix it first (o opens it)." };
  const eol = snapshot != null && /\r\n/.test(snapshot) ? "\r\n" : "\n";
  let text;
  try { text = rootsText(data, eol); } catch (e) { return { kind: "failed", text: snapshot, message: `Could not write roots.json: ${e?.message ?? e}` }; }
  if (!parseRoots(text).ok) return { kind: "failed", text: snapshot, message: "That change would make roots.json invalid, so it was not written." };
  try {
    await write(path, text, snapshot);
  } catch (e) {
    let now;
    try { now = await read(path); } catch { now = snapshot; }
    if (STALE.test(String(e?.message ?? e)) || now !== snapshot) {
      return { kind: "conflict", text: now, message: `roots.json changed on disk. Your change was not saved. Press ${key} again.` };
    }
    return { kind: "failed", text: now, message: `Could not write roots.json: ${e?.message ?? e}` };
  }
  return { kind: "saved", text };
}
