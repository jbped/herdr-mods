// Which vault and note a terminal link names. Pure, so node can test it. env is { platform, wsl,
// homes }: window().platform, settings().wsl, and the home folders Vaultr may read (in WSL mode the
// distro's and the Windows one), in any path form.
import { linuxForm, wslMode, windowsHere } from "./system.js";
import { slash } from "./vault.js";

const PASS = { do: "pass" };
const MD = /\.md$/i;
// What Herdr may leave on a link's raw text: ":40", ":40:2", ":5-12", "#L5", "#L5-L12".
const SUFFIX = /(?::\d+(?:[:-]\d+)?|#L\d+(?:-L?\d+)?)$/;

// The root of a path in form()'s form. Windows mode: "C:/", "//host/share/" or "/". WSL mode: a
// "//" is a root only as "//wsl.localhost/<distro>/" or "//wsl$/<distro>/" (another distro), any
// other leading "//" is "/", as in Linux. Elsewhere "/".
const ROOT = {
  windows: /^(?:[A-Za-z]:\/|\/\/[^/]+\/[^/]+\/?|\/)/,
  wsl: /^(?:\/\/(?:wsl\.localhost|wsl\$)\/[^/]+\/?|\/)/i,
  other: /^\//,
};
const rootOf = (env) => ROOT[wslMode(env) ? "wsl" : windowsHere(env) ? "windows" : "other"];

// "." and ".." segments taken out, and empty ones: Herdr joins a relative link ("./a.md",
// "../v/a.md") to the terminal's folder as it is. The root stays, and ".." never climbs above it.
function collapse(env, p) {
  const root = rootOf(env).exec(p)?.[0] ?? "";
  const out = [];
  for (const seg of p.slice(root.length).split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg !== "..") out.push(seg);
    else if (out.length && out.at(-1) !== "..") out.pop();
    else if (!root) out.push(seg);
  }
  if (!root) return out.join("/") || ".";
  return out.length ? `${root.replace(/\/$/, "")}/${out.join("/")}` : root;
}

// The one form paths are compared in: in Windows mode "C:/x" with "/" ("/mnt/c/x" too), in WSL
// mode the Linux form, elsewhere as given. No "." or ".." segments. Never ends in "/".
function form(env, path) {
  let p = String(path).trim();
  if (wslMode(env)) p = linuxForm(p, env.wsl);
  else if (windowsHere(env)) {
    p = p.replace(/\\/g, "/");
    const m = /^\/mnt\/([a-z])(\/|$)/.exec(p);
    if (m) p = `${m[1].toUpperCase()}:/${p.slice(m[0].length)}`;
  }
  p = collapse(env, p);
  return p.length > 1 ? p.replace(/\/+$/, "") : p;
}
// Windows mode ignores case.
const caseKey = (env, p) => (windowsHere(env) ? p.toLowerCase() : p);
const under = (env, path, folder) => caseKey(env, path).startsWith(`${caseKey(env, folder)}/`);
// How a folder is compared with a home: as caseKey, and in WSL mode a drive path ("/mnt/c/...")
// without case too, as Windows drives ignore it. Distro paths keep their case.
const homeKey = (env, p) => (wslMode(env) && /^\/mnt\/[a-z](\/|$)/.test(p) ? p.toLowerCase() : caseKey(env, p));

// D7: a path root is never a vault. -> "drive" for a drive root in any form ("C:/", "C:\\", "c:",
// "/mnt/c/", a distro's "/mnt/c"), "system" for "/" or a distro's root ("//wsl.localhost/<d>/",
// "//wsl$/<d>"), in WSL mode "drives" for "/mnt", which holds every drive (D8), else null. The rest
// is the same in every mode: outside WSL mode "/mnt" is an ordinary folder. "." and ".." segments
// are taken out first. "/mnt/C" is a Linux folder: WSL mounts drives in lowercase.
export function pathRoot(path, env = {}) {
  const p = String(path ?? "").trim().replace(/\\/g, "/");
  const top = /^[A-Za-z]:/.exec(p) ?? /^\/\/(?:wsl\.localhost|wsl\$)\/[^/]+/i.exec(p) ?? (p.startsWith("/") ? [""] : null);
  if (!top) return null;
  const segs = [];
  for (const seg of p.slice(top[0].length).split("/")) {
    if (seg === "..") segs.pop();
    else if (seg !== "" && seg !== ".") segs.push(seg);
  }
  if (/:$/.test(top[0])) return segs.length ? null : "drive";
  if (!segs.length) return "system";
  if (segs[0] !== "mnt") return null;
  if (segs.length === 1) return wslMode(env) ? "drives" : null;
  return segs.length === 2 && /^[a-z]$/.test(segs[1]) ? "drive" : null;
}
const whole = (kind) => ({ drive: "a whole drive", system: "the whole file system", drives: "the folder of every drive" })[kind];
// Why a path root cannot be a vault, for the Vaults dialog, or null.
export function rootRefusal(path, env = {}) {
  const kind = pathRoot(path, env);
  if (!kind) return null;
  return `${String(path).trim()} ${kind === "drives" ? "holds every drive" : `is ${whole(kind)}`}. Pick a folder inside it.`;
}

// A path typed in the Vaults form with its ".", ".." and empty segments taken out (D8). ".." never
// climbs above the root: "C:/", "/", "//wsl.localhost/<d>/" or "//wsl$/<d>/", "//<host>/<share>/".
// "\\" is a separator only in a Windows-form path ("C:\\x", "\\\\host\\x"). A relative path keeps
// its leading "..". Ends in "/" only when it is a root.
export function typed(path) {
  let p = String(path ?? "").trim();
  if (/^([A-Za-z]:|\\\\)/.test(p)) p = p.replace(/\\/g, "/");
  const top = /^[A-Za-z]:/.exec(p) ?? /^\/\/[^/]+\/[^/]+/.exec(p) ?? (p.startsWith("/") ? [""] : null);
  const root = top ? `${top[0]}/` : "";
  const out = [];
  for (const seg of p.slice(top ? top[0].length : 0).split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg !== "..") out.push(seg);
    else if (out.length && out.at(-1) !== "..") out.pop();
    else if (!root) out.push(seg);
  }
  return root + out.join("/");
}

// What the Vaults form saves for a typed path -> { vault, refused }: collapse, then check, then
// save (D8). vault: the collapsed path as clean() keeps it, or null. refused: rootRefusal's line.
export function typedVault(env, path) {
  const t = typed(path);
  const refused = rootRefusal(t, env);
  return { vault: refused ? null : clean(t) || null, refused };
}

// link, source: LinkClick's. vaults: the saved vaults as main.js keeps them. -> one of
//   { do: "pass" }
//   { do: "say", title, body, level, result }
//   { do: "open", vault, note, temporary, line, roots? }
// vault is the deepest saved vault holding the file, as stored, else the file's folder with
// temporary true. A saved path root holds no file (RF12). roots: for a temporary one, the folders to test for .obsidian, the file's folder
// first, up to and including the home folder it is in. In WSL mode a folder outside every home
// goes up to one folder below its path root instead: below its drive ("/mnt/c") or "/". A path
// root is never in roots (D7). Windows mode gives no roots outside the home, as Vaultr cannot read
// there. A file directly in a path root passes, with a toast: a path root is never a vault.
export function linkTarget(env, link, source, vaults) {
  if (link?.kind !== "file") return PASS;
  if (!MD.test(link.path ?? String(link.raw ?? "").replace(SUFFIX, ""))) return PASS;
  if (source?.machine != null) {
    return { do: "say", title: "Note on another machine", body: `Vaultr reads notes on this computer only: ${link.raw}`, level: "warning", result: "handled" };
  }
  if (link.path == null) return { do: "say", title: "No note there", body: link.raw, level: "warning", result: "handled" };
  const file = form(env, link.path);
  const line = link.line ?? null;
  let best = null;
  for (const v of vaults) {
    // RF12: a saved path root claims no link.
    if (pathRoot(v, env)) continue;
    const f = form(env, v);
    if (under(env, file, f) && (!best || f.length > best.f.length)) best = { v, f };
  }
  if (best) return { do: "open", vault: best.v, note: file.slice(best.f.length + 1), temporary: false, line };
  const dir = file.slice(0, file.lastIndexOf("/"));
  const note = file.slice(dir.length + 1);
  const root = pathRoot(dir || (file.startsWith("/") ? "/" : dir), env);
  if (root) return { do: "say", title: "Opened outside Vaultr", body: `Vaultr does not open ${whole(root)} as a vault. ${note} opened in its own app.`, level: "info", result: "pass" };
  const out = { do: "open", vault: dir, note, temporary: true, line };
  const key = (p) => homeKey(env, p);
  const home = (env.homes ?? []).map((h) => form(env, h)).find((h) => key(h) === key(dir) || key(dir).startsWith(`${key(h)}/`));
  const stop = home ?? (wslMode(env) ? wslRoot(dir) : null);
  if (stop) {
    const roots = [dir];
    for (let at = dir; key(at) !== key(stop);) roots.push(at = parent(at));
    out.roots = roots.filter((r) => !pathRoot(r, env));
  }
  return out;
}

// The folder above p, in form()'s Linux form: "/a" -> "/".
const parent = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
// The path root above a WSL-mode folder outside every home: its drive ("/mnt/c"), else "/" for
// WSL's own files. null for another distro, which Vaultr cannot read. linkTarget drops the root
// itself from roots, so the .obsidian search stops one folder below it.
function wslRoot(dir) {
  const drive = /^\/mnt\/[a-z](?=\/|$)/.exec(dir);
  if (drive) return drive[0];
  return dir.startsWith("/") && !dir.startsWith("//") ? "/" : null;
}

// A temporary target re-rooted at the first of its roots that holds .obsidian, nearest first.
// hasObsidian(folder) may be async and is not asked past the first yes. None: the target as it was.
export async function rootFor(target, hasObsidian) {
  if (!target.temporary || !target.roots) return target;
  const file = inFolder(target.vault, target.note);
  for (const folder of target.roots) {
    if (await hasObsidian(folder)) return { ...target, vault: folder, note: file.slice(inFolder(folder, "").length), obsidian: true };
  }
  return target;
}

// The path of name below folder: "/" and "C:/" end in "/" already.
export const inFolder = (folder, name) => `${folder.replace(/\/$/, "")}/${name}`;

// The path with no "\\" and no "/" at its end, or null. "/" and "C:/" give "" and "C:".
export const clean = (p) => (p ? slash(String(p).trim()).replace(/\/+$/, "") : null);
// A link's { vault, note, temporary, obsidian, line, shared } from props.open or a goto, or null.
// shared: a settings move of a copy that follows the shared vault, which the new copy follows too.
export function linkOf(o) {
  const vault = clean(o?.vault), note = typeof o?.note === "string" ? slash(o.note) : null;
  if (!vault || !note) return null;
  return { vault, note, temporary: Boolean(o.temporary), obsidian: Boolean(o.obsidian), line: Number(o.line) || null, shared: Boolean(o.shared) };
}
