// Vaultr's terminal link handler: a Ctrl-clicked .md path opens in Vaultr at that note, where the
// settings' Open As says: the dialog, the clicked space's Vaultr Tab or the clicked tab's Vaultr
// Pane (place.js). A note in a saved vault opens in that vault. Any other opens as a Temporary
// Vault: the nearest folder above it holding .obsidian/, else its own folder. The copy Vaultr
// opened there before is reused through the shared "vaultr.goto". Runs without a view: every call
// here was checked to work in handleLink.
import { window as win, settings, home, exec, shared, notify, openOverlay, focused, panes } from "herdr";
import { linkTarget, rootFor } from "./target.js";
import { base, vaultList } from "./vault.js";
import { vaultReader } from "./platform.js";
import { placeFor } from "./place.js";
import { openAs, openFor, liveDialog, sendTo } from "./kit/open-as.js";
import { MOD, TAB_NAME, KEYS, dialogSpec } from "./state.js";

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

// The folder the mod's fs reads inside, as a path: the Windows home in WSL mode, else home().
async function fsHome(env) {
  const h = env.platform === "windows" && env.wsl ? await windowsHome() : home();
  return h ? String(h).replace(/\\/g, "/") : null;
}

// Opens the note where Open As says, from the clicked terminal: reuses the copy there or opens one.
// Exported for the tests.
export function openNote(open, source) {
  const here = focused();
  const from = { space: source?.space ?? here?.space ?? null, tab: source?.tab ?? here?.tab ?? null, pane: source?.pane ?? here?.pane ?? null };
  const place = placeFor(openAs(MOD), { mod: MOD, dialog: liveDialog(MOD), slots: shared(KEYS.slots), panes: panes(), source, focused: here });
  if (place.slot !== "dialog") {
    try { openFor(MOD, TAB_NAME, place, from, open); }
    catch (e) {
      if (place.do !== "new" || place.kind !== "pane") throw e;
      notify({ title: "Vaultr could not open a pane here", body: String(e?.message ?? e), level: "warning" });
    }
    return;
  }
  if (place.do === "reuse") { sendTo(MOD, "dialog", open); return; }
  openOverlay(dialogSpec(open));
}

export async function handleLink({ link, source }) {
  const file = base(String(link?.path ?? link?.raw ?? "").replace(/\\/g, "/"));
  try {
    const env = await environment();
    const target = linkTarget(env, link, source, vaultList(shared(KEYS.vaults), shared(KEYS.vault)));
    if (target.do === "pass") return "pass";
    if (target.do === "say") { notify({ title: target.title, body: target.body, level: target.level }); return target.result; }
    const reader = vaultReader(target.vault);
    let found;
    try { found = await reader.exists(); } catch (e) {
      if (!reader.home) throw e;
      notify({ title: "Opened outside Vaultr", body: `Vaultr reads only inside ${(await fsHome(env)) ?? reader.home}. ${file} opened in its own app.`, level: "info" });
      return "pass";
    }
    if (!found || !(await reader.has(target.note))) {
      notify({ title: "No note there", body: link.path, level: "warning" });
      return "handled";
    }
    const t = await rootFor(target, hasObsidian);
    openNote({ vault: t.vault, note: t.note, temporary: t.temporary, obsidian: Boolean(t.obsidian), line: t.line }, source);
    return "handled";
  } catch (e) {
    notify({ title: "Vaultr could not open the note", body: `${file}: ${e?.message ?? e}`, level: "error" });
    return "handled";
  }
}
