// Runs what system.js decides for this computer: reading the vault, opening a URL or file in its
// default app, copying a file, and listing a vault that cannot be watched. Call these from handlers
// or tasks: window() and settings() need a host call. main.js reaches system.js only through here.
import { window as win, settings, exec, readTextFile } from "herdr";
import * as fs from "fs/promises";
import { openCommand, outsidePath, obsidianUrl, copyCommand, copyFailed, pollsVault, listCommand, parseListing, readPlan, changedPaths } from "./system.js";

export { changedPaths };

const env = () => ({ platform: win()?.platform, wsl: settings()?.wsl });

// Every read of this vault: files() lists the files below it, skipping dot folders and
// node_modules, read(path) gives a file's text, exists() whether the folder is there (it throws when
// the folder cannot be read at all). home: the folder fs is limited to, for the message, or null.
// Through the mod's fs in Windows mode and for a Windows drive in WSL mode, from the distro by
// Linux path otherwise (readPlan).
export function vaultReader(vault) {
  const e = env();
  const { fs: viaFs, root } = readPlan(e, vault);
  if (viaFs) return {
    home: e.wsl && e.platform === "windows" ? "your Windows home folder" : "your home folder",
    async files() {
      const files = [];
      const walk = async (dir) => {
        for (const f of await fs.readdir(dir ? `${root}/${dir}` : root, { withFileTypes: true })) {
          if (f.name.startsWith(".") || f.name === "node_modules") continue;
          const path = dir ? `${dir}/${f.name}` : f.name;
          if (f.isDirectory()) await walk(path); else files.push(path);
        }
      };
      await walk("");
      return files;
    },
    read: (path) => fs.readFile(`${root}/${path}`, "utf8"),
    exists: () => fs.exists(root),
  };
  return {
    home: null,
    files: async () => [...(await listVault(root)).keys()],
    async read(path) {
      const text = await readTextFile(`${root}/${path}`);
      if (text == null) throw new Error(`No file at ${root}/${path}`);
      return text;
    },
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

// Whether this vault is polled with listVault instead of watched; rejected: its watch rejected.
export const pollsHere = (vault, rejected = false) => pollsVault(env(), vault, rejected);

// Every file below the vault -> Map of path -> "size time". Rejects when find lists nothing and
// fails (the vault is gone). A folder it cannot read only leaves that folder out.
export async function listVault(vault) {
  const [cmd, args] = listCommand(env(), vault);
  const r = await exec(cmd, args);
  if (r.code !== 0 && !r.stdout) throw new Error((r.stderr || "listing failed").trim());
  return parseListing(r.stdout ?? "");
}
