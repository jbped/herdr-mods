// Which vault and note a terminal link names. Pure, so node can test it. env is { platform, wsl,
// homes }: window().platform, settings().wsl, and the home folders Vaultr may read (in WSL mode the
// distro's and the Windows one), in any path form.
import { linuxForm, wslMode, windowsHere } from "./system.js";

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

// link, source: LinkClick's. vaults: the saved vaults as main.js keeps them. -> one of
//   { do: "pass" }
//   { do: "say", title, body, level, result }
//   { do: "open", vault, note, temporary, line, roots? }
// vault is the deepest saved vault holding the file, as stored, else the file's folder with
// temporary true. roots: for a temporary one, the folders to test for .obsidian, the file's folder
// first, up to and including the home folder it is in. In WSL mode a folder outside every home
// goes up to its path root instead: its drive ("/mnt/c") or "/". Windows mode gives no roots
// outside the home, as Vaultr cannot read there.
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
    const f = form(env, v);
    if (under(env, file, f) && (!best || f.length > best.f.length)) best = { v, f };
  }
  if (best) return { do: "open", vault: best.v, note: file.slice(best.f.length + 1), temporary: false, line };
  const dir = file.slice(0, file.lastIndexOf("/"));
  const out = { do: "open", vault: dir, note: file.slice(dir.length + 1), temporary: true, line };
  const home = (env.homes ?? []).map((h) => form(env, h)).find((h) => caseKey(env, h) === caseKey(env, dir) || under(env, dir, h));
  const stop = home ?? (wslMode(env) && dir ? wslRoot(dir) : null);
  if (stop) {
    out.roots = [dir];
    for (let at = dir; caseKey(env, at) !== caseKey(env, stop);) out.roots.push(at = parent(at));
  }
  return out;
}

// The folder above p, in form()'s Linux form: "/a" -> "/".
const parent = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
// Where the .obsidian search stops for a WSL-mode folder outside every home: its drive ("/mnt/c"),
// else "/" for WSL's own files. null for another distro, which Vaultr cannot read.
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
