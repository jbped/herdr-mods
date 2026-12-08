// Vaultr's terminal link handler: a Ctrl-clicked .md path opens in the Vaultr dialog at that note.
// A note in a saved vault opens in that vault. Any other opens as a Temporary Vault: the nearest
// folder above it holding .obsidian/, else its own folder. The open dialog is reused through the
// shared "vaultr.goto". Runs without a view: every call here was checked to work in handleLink.
import { window as win, settings, home, exec, shared, setShared, notify, openOverlay } from "herdr";
import { linkTarget, rootFor } from "./target.js";
import { base, vaultList } from "./vault.js";
import { vaultReader } from "./platform.js";

const VAULT = "vaultr.vault";
const VAULTS = "vaultr.vaults";
const DIALOG = "vaultr.dialog"; // shared: { overlay, seen } of the open dialog, set by the dialog itself
const GOTO = "vaultr.goto";     // shared: { slot, vault, note, temporary, obsidian, line, n } for a copy to show

// The Windows home, which the mod's fs reads in WSL mode. Asked of Windows once, then kept.
async function windowsHome() {
  const kept = localStorage.getItem("windows-home");
  if (kept) return kept;
  const r = await exec("cmd.exe", ["/c", "echo %USERPROFILE%"]).catch(() => null);
  const h = r?.stdout?.trim();
  if (!h || !/^[A-Za-z]:\\/.test(h)) return null;
  localStorage.setItem("windows-home", h);
  return h;
}

async function environment() {
  const platform = win()?.platform, wsl = settings()?.wsl;
  const homes = [home()];
  if (platform === "windows" && wsl) homes.push(await windowsHome());
  return { platform, wsl, homes: homes.filter(Boolean) };
}

const hasObsidian = async (folder) => { try { return await vaultReader(`${folder}/.obsidian`).exists(); } catch { return false; } };

// The open dialog shows the note, or a new dialog opens on it. A dialog that never took the last
// goto meant for it is gone (the app stopped without closing it), so a new one opens.
function show(open) {
  const dialog = shared(DIALOG), goto = shared(GOTO);
  const last = Number(goto?.n) || 0;
  const live = dialog?.overlay != null && !(goto?.slot === "dialog" && last > (Number(dialog.seen) || 0));
  if (live) { setShared(GOTO, { slot: "dialog", ...open, n: last + 1 }); return; }
  openOverlay({ mod: "vaultr", kind: "dialog", width: 1100, height: 0.85, props: { dialog: true, slot: "dialog", open } });
}

export async function handleLink({ link, source }) {
  const file = base(String(link?.path ?? link?.raw ?? "").replace(/\\/g, "/"));
  try {
    const target = linkTarget(await environment(), link, source, vaultList(shared(VAULTS), shared(VAULT)));
    if (target.do === "pass") return "pass";
    if (target.do === "say") { notify({ title: target.title, body: target.body, level: target.level }); return target.result; }
    const reader = vaultReader(target.vault);
    let found;
    try { found = await reader.exists(); } catch (e) {
      if (!reader.home) throw e;
      notify({ title: "Opened outside Vaultr", body: `Vaultr reads only inside ${reader.home}. ${file} opened in its own app.`, level: "info" });
      return "pass";
    }
    if (!found || !(await reader.has(target.note))) {
      notify({ title: "No note there", body: link.path, level: "warning" });
      return "handled";
    }
    const t = await rootFor(target, hasObsidian);
    show({ vault: t.vault, note: t.note, temporary: t.temporary, obsidian: Boolean(t.obsidian), line: t.line });
    return "handled";
  } catch (e) {
    notify({ title: "Vaultr could not open the note", body: `${file}: ${e?.message ?? e}`, level: "error" });
    return "handled";
  }
}
