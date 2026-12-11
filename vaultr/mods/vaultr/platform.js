// Runs what system.js decides for this computer: reading the vault, opening a URL or file in its
// default app, copying a file, and listing a vault that cannot be watched. Call these from handlers
// or tasks: window() and settings() need a host call. main.js reaches system.js only through here.
import { window as win, settings, exec, readTextFile } from "herdr";
import * as fs from "fs/promises";
import { openCommand, outsidePath, obsidianUrl, copyCommand, copyFailed, pollsVault, listCommand, parseListing, readPlan, changedPaths, wslMode } from "./system.js";
import { walkFiles, capped } from "./vault.js";

export { changedPaths };

const env = () => ({ platform: win()?.platform, wsl: settings()?.wsl });
// { platform, wsl } for target.js's path checks, which change in WSL mode.
export const modeEnv = env;

// The Windows home ("C:\\Users\\me"), which the mod's fs reads below in WSL mode, or null. Asked of
// Windows once, then kept in localStorage. A failed ask is not asked again until retryHome() (ctrl-r,
// "Vaultr: Reload", or adding a vault) or the mod reloads.
let homeFailed = false;
export const retryHome = () => { homeFailed = false; };
export async function windowsHome() {
  const kept = localStorage.getItem("windows-home");
  if (kept) return kept;
  if (homeFailed) return null;
  const r = await exec("cmd.exe", ["/c", "echo %USERPROFILE%"]).catch(() => null);
  const h = r?.stdout?.trim();
  if (!h || !/^[A-Za-z]:\\/.test(h)) { homeFailed = true; return null; }
  localStorage.setItem("windows-home", h);
  return h;
}

// Every read of this vault: files(cap) lists the files below it, skipping dot folders and
// node_modules and stopping at cap files ({ files, cut }), read(path) gives a file's text, has(path)
// whether that file is there, exists() whether the folder is there (it throws when the folder
// cannot be read at all), polls(rejected) whether it is polled instead of watched (pollsVault).
// home: the folder fs is limited to, for the message, or null. Through the mod's fs in Windows mode
// and for a Windows drive inside the Windows home in WSL mode, from the distro by Linux path
// otherwise (readPlan).
export async function vaultReader(vault) {
  const e = env();
  if (wslMode(e)) e.home = await windowsHome();
  const { fs: viaFs, root } = readPlan(e, vault);
  const polls = (rejected = false) => pollsVault(e, vault, rejected);
  if (viaFs) return {
    polls,
    home: e.wsl && e.platform === "windows" ? "your Windows home folder" : "your home folder",
    files: (cap) => walkFiles(async (dir) => (await fs.readdir(dir ? `${root}/${dir}` : root, { withFileTypes: true }))
      .map((f) => ({ name: f.name, dir: f.isDirectory() })), cap),
    read: (path) => fs.readFile(`${root}/${path}`, "utf8"),
    has: (path) => fs.exists(`${root}/${path}`),
    exists: () => fs.exists(root),
  };
  return {
    polls,
    home: null,
    // One file past the cap, so capped() can tell a cut list.
    files: async (cap) => capped([...(await listVault(root, cap + 1)).keys()], cap),
    async read(path) {
      const text = await readTextFile(`${root}/${path}`);
      if (text == null) throw new Error(`No file at ${root}/${path}`);
      return text;
    },
    has: async (path) => (await exec("test", ["-f", `${root}/${path}`])).code === 0,
    exists: async () => (await exec("test", ["-d", root])).code === 0,
  };
}

export function fileUrl(path) {
  const p = outsidePath(env(), path);
  if (/^[A-Za-z]:\//.test(p)) return "file:///" + encodeURI(p);
  return "file://" + encodeURI(p);
}

// The default browser, or the default app for a file or obsidian:// URL.
export function openExternal(target) {
  const [cmd, args] = openCommand(env(), target);
  return exec(cmd, args).catch(() => {});
}

// Opens the note at this full path in Obsidian.
export const openInObsidian = (path) => openExternal(obsidianUrl(env(), path));

// Copies the file `name` from one folder to another, making the target folder. Paths use "/".
// The mod's own fs.writeFile writes 0 bytes for binary data (app 0.1.x), so the system copies.
// Rejects with a message fit to show.
export async function copyFile(fromDir, toDir, name) {
  const e = env();
  const [cmd, args] = copyCommand(e, fromDir, toDir, name);
  const failed = copyFailed(e, await exec(cmd, args));
  if (failed) throw new Error(failed);
}

// Every file below the vault -> Map of path -> "size time", the first cap of them: the walk itself
// stops there. Rejects when find lists nothing and fails (the vault is gone). A folder it cannot
// read only leaves that folder out.
export async function listVault(vault, cap = Infinity) {
  const [cmd, args] = listCommand(env(), vault, cap);
  const r = await exec(cmd, args);
  if (r.code !== 0 && !r.stdout) throw new Error((r.stderr || "listing failed").trim());
  const all = parseListing(r.stdout ?? "");
  return all.size > cap ? new Map([...all].slice(0, cap)) : all;
}
