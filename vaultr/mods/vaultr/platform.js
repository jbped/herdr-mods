// Runs what system.js decides for this computer: opening a URL or file in its default app, copying
// a file, and listing a vault that cannot be watched. Call these from handlers or tasks: window()
// and settings() need a host call.
import { window as win, settings, exec } from "herdr";
import { openCommand, outsidePath, obsidianUrl, copyCommand, pollsVault, listCommand, parseListing } from "./system.js";

const env = () => ({ platform: win()?.platform, wsl: settings()?.wsl });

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
  const [cmd, args] = copyCommand(env(), fromDir, toDir, name);
  const r = await exec(cmd, args);
  if (cmd === "robocopy") {
    if (r.code >= 8) throw new Error((r.stdout || r.stderr || "copy failed").trim());
    return;
  }
  if (r.code !== 0) throw new Error((r.stderr || "copy failed").trim());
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
