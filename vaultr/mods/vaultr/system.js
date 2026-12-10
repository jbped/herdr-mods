// What differs between Windows, Herdr's WSL mode, macOS and Linux, as data: which program runs and
// which path form it gets. Pure, so node can test it. env is { platform, wsl }: window().platform
// and settings().wsl. In WSL mode (Herdr 0.1.19) platform stays "windows" while exec() runs in the
// distro named by wsl: Windows programs need ".exe" and take Windows paths, Linux programs take
// Linux paths, and appHome() stays a Windows path.

// True when programs on this computer are Windows programs. False in WSL mode.
export const windowsHere = (env) => env.platform === "windows" && !env.wsl;
// True in Herdr's WSL mode.
export const wslMode = (env) => env.platform === "windows" && Boolean(env.wsl);

// Separators turn into "/" only in a Windows-form path ("C:\x", "\\server\x"): a "\" in a Linux
// path is part of a name.
const slashed = (p) => (/^([A-Za-z]:|\\\\)/.test(p) ? p.replace(/\\/g, "/") : p);
const DRIVE = /^([A-Za-z]):(\/|$)/;
const MNT = /^\/mnt\/([a-z])(\/|$)/; // WSL mounts drives in lowercase: /mnt/D is a Linux folder
const UNC = /^\/\/(?:wsl\.localhost|wsl\$)\/([^/]+)(\/.*|$)/i;

// "/mnt/c/x" -> "C:/x", "/home/x" -> "//wsl.localhost/<distro>/home/x". A Windows path stays.
export function windowsForm(path, distro) {
  const p = slashed(path);
  if (DRIVE.test(p) || p.startsWith("//")) return p;
  const m = MNT.exec(p);
  if (m) return `${m[1].toUpperCase()}:/${p.slice(m[0].length)}`;
  return `//wsl.localhost/${distro}${p}`;
}

// "C:/x" -> "/mnt/c/x", "//wsl.localhost/<distro>/x" -> "/x". Another distro's path stays.
export function linuxForm(path, distro) {
  const p = slashed(path);
  const d = DRIVE.exec(p);
  if (d) return `/mnt/${d[1].toLowerCase()}/${p.slice(d[0].length)}`;
  const u = UNC.exec(p);
  if (u && u[1].toLowerCase() === String(distro).toLowerCase()) return u[2] || "/";
  return p;
}

// The default browser, or the default app for a file or obsidian:// URL. In WSL mode that is still
// the Windows one, called with ".exe".
export function openCommand(env, target) {
  return env.platform === "windows" ? ["rundll32.exe", ["url.dll,FileProtocolHandler", target]]
    : env.platform === "macos" ? ["open", [target]] : ["xdg-open", [target]];
}

// A vault path as the program openCommand starts reads it.
export const outsidePath = (env, path) => (wslMode(env) ? windowsForm(path, env.wsl) : path);

export const obsidianUrl = (env, path) => `obsidian://open?path=${encodeURIComponent(outsidePath(env, path))}`;

// How a vault is read -> { fs, root }. fs: through the mod's fs, which in WSL mode reads only below
// the Windows home and only in "C:/" form, so a Windows-drive vault inside that home goes to it in
// that form. env.home is that home as %USERPROFILE% gives it ("C:\\Users\\me"). A drive vault outside
// it, and any other vault in WSL mode, is read from the distro by its Linux path (listVault,
// readTextFile). With no known home a drive vault goes to fs, which says if it cannot read it.
// Another distro's vault stays with fs, which says why it cannot read it.
export function readPlan(env, vault) {
  if (!wslMode(env)) return { fs: true, root: vault };
  const p = linuxForm(vault, env.wsl);
  if (MNT.test(p)) return !env.home || below(p, linuxForm(env.home, env.wsl)) ? { fs: true, root: windowsForm(p, env.wsl) } : { fs: false, root: p };
  if (p.startsWith("/") && !p.startsWith("//")) return { fs: false, root: p };
  return { fs: true, root: vault };
}

// Whether the /mnt path p is the folder dir or below it. Windows drives ignore case.
function below(p, dir) {
  const [a, b] = [p, dir.replace(/\/+$/, "")].map((x) => x.toLowerCase());
  return a === b || a.startsWith(`${b}/`);
}

// Copies the file `name` from one folder to another, making the target folder. -> [program, args].
// robocopy skips a file that is already the same.
export function copyCommand(env, fromDir, toDir, name) {
  if (windowsHere(env)) {
    const w = (p) => p.replace(/\//g, "\\");
    return ["robocopy", [w(fromDir), w(toDir), name, "/NJH", "/NJS", "/NP", "/NFL", "/NDL", "/R:0", "/W:0"]];
  }
  const l = (p) => (wslMode(env) ? linuxForm(p, env.wsl) : p);
  return ["sh", ["-c", 'mkdir -p "$2" && cp -p "$1/$3" "$2/"', "vaultr", l(fromDir), l(toDir), name]];
}

// copyCommand's result -> null, or why the copy failed. robocopy exits below 8 when nothing failed.
export function copyFailed(env, r) {
  if (windowsHere(env)) return r.code >= 8 ? (r.stdout || r.stderr || "copy failed").trim() : null;
  return r.code !== 0 ? (r.stderr || "copy failed").trim() : null;
}

// Whether the vault is polled instead of watched, in WSL mode only: a vault readPlan reads from the
// distro is polled, as watchFolder never fires for a folder in WSL's own files, and a watch that
// rejected (too many folders) polls too. A Windows-drive vault read by fs is watched.
export function pollsVault(env, vault, rejected = false) {
  if (!wslMode(env)) return false;
  return rejected || !MNT.test(linuxForm(vault, env.wsl)) || !readPlan(env, vault).fs;
}

// Everything below the vault that is not a folder, with its size and time, skipping what the walk
// skips. It is the file list of a vault read by Linux path, and the poll's signature. -H follows the
// vault folder when it is a symlink, not links below it. Each record ends in NUL and the path comes
// last, so no name can split a record. With a limit, find stops once that many files are listed:
// head ends the pipe and find with it. A folder that is not there or cannot be read fails, as find
// alone does. -> [program, args]
export function listCommand(env, vault, limit = Infinity) {
  const find = ["-H", linuxForm(vault, env.wsl), "-mindepth", "1", "(", "-name", ".*", "-o", "-name", "node_modules", ")", "-prune",
    "-o", "!", "-type", "d", "-printf", "%s\\t%T@\\t%P\\0"];
  if (!Number.isFinite(limit)) return ["find", find];
  const script = 'n=$1; shift; [ -d "$2" ] && [ -r "$2" ] && [ -x "$2" ] || { echo "Cannot read $2" >&2; exit 1; }; find "$@" | head -z -n "$n"';
  return ["sh", ["-c", script, "vaultr", String(Math.max(0, Math.floor(limit))), ...find]];
}

// listCommand's output -> Map of path below the vault -> "size time".
export function parseListing(text) {
  const out = new Map();
  for (const rec of text.split("\0")) {
    const m = /^([^\t]*)\t([^\t]*)\t([^]+)$/.exec(rec);
    if (m) out.set(m[3], `${m[1]} ${m[2]}`);
  }
  return out;
}

// The files added, removed or changed between two listings, as full paths like watchFolder gives.
export function changedPaths(vault, before, after) {
  const out = [];
  for (const [p, s] of after) if (before.get(p) !== s) out.push(`${vault}/${p}`);
  for (const p of before.keys()) if (!after.has(p)) out.push(`${vault}/${p}`);
  return out;
}
