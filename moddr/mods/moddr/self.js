// Moddr updating or restoring itself. No herdr import, so the tests can run it.
//
// Moddr never writes its own folder: a write reloads it, which cancels the work doing the
// writing. So it stages the files, writes a brief, and opens a space where the person's agent
// copies them in. The pending change is saved in moddr.json on Moddr's entry:
//
//   self: { action, sha, message, source, backup, at, folder, fp, plan }
//     action  "update" or "restore"
//     sha     the staged commit (null for a restore)
//     source  the folder the files come from (appHome form): the staged commit or a backup
//     backup  a restore's backup id, for its date
//     folder  the space's folder, as space.new was given it
//     fp      the live files' fingerprint at staging: whether files changed since
//     plan    writePlan's { write, remove }
//
// The copies that load after the agent's last write find the live files match the source and
// record it (selfState "done").
import { writePlan } from "./track.js";

export const DAY = 24 * 3600e3; // a pending change that has not matched by then failed
export const SPACE = { update: "moddr update", restore: "moddr restore" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const verb = (action) => (action === "restore" ? "restore" : "update");

/** A backup id, 20261123-191918-3ca957c, as its date: "Nov 23, 19:19". The id when it is not one. */
export function backupWhen(id) {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\d{2}/.exec(String(id ?? ""));
  if (!m) return String(id ?? "");
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[4]}:${m[5]}`;
}

/** Folders compared as Herdr may give them back: either slash, any case, no trailing slash. */
export const sameFolder = (a, b) => {
  const n = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return Boolean(a) && n(a) === n(b);
};

/**
 * The row's state of a pending self change: { state, action, why?, changed? }, or null with none.
 * facts: { matches: the live files equal the source's, space: its space exists, agent: the
 * space's agent status or null, fp: the live files' fingerprint now, or null when not read }.
 *   opened   the space exists, its agent reports no status (or is idle or done)
 *   working  its agent is working
 *   blocked  its agent needs the person
 *   done     the live files match the source
 *   failed   no match, and the space is gone (why "closed") or a day passed (why "day").
 *            changed: the live files differ from the fingerprint at staging (null: not read)
 */
export function selfState(pending, facts, now) {
  if (!pending?.action) return null;
  const action = verb(pending.action);
  if (facts?.matches) return { state: "done", action };
  const late = now - (Number(pending.at) || 0) >= DAY;
  if (!facts?.space || late) {
    const changed = facts?.fp ? facts.fp !== pending.fp : null;
    return { state: "failed", action, why: facts?.space ? "day" : "closed", changed };
  }
  if (facts.agent === "working") return { state: "working", action };
  if (facts.agent === "blocked") return { state: "blocked", action };
  return { state: "opened", action };
}

/** True while a pending self change holds other updates: its space is open and it has not ended. */
export const selfLive = (st) => Boolean(st) && ["opened", "working", "blocked"].includes(st.state);

/** What Moddr's row says about a pending self change: { text, tone, suffix?, suffixTone? }, or
 *  null when there is nothing to say (none, or done). tone names a theme color. */
export function selfLine(st) {
  if (!st || st.state === "done") return null;
  const ing = st.action === "restore" ? "restoring" : "updating";
  if (st.state === "failed") {
    const cause = st.why === "day" ? "it did not finish in a day" : "its space was closed";
    const files = st.changed === true ? " Some files were already replaced. z puts the backup back."
      : st.changed === false ? " Your files were not changed." : "";
    return { text: `The ${st.action} did not finish: ${cause}.${files}`, tone: "blocked" };
  }
  const line = { text: `An agent is ${ing} Moddr in the '${SPACE[st.action]}' space.`, tone: "muted" };
  if (st.state === "working") return { ...line, suffix: " · working", suffixTone: "accent" };
  if (st.state === "blocked") return { ...line, suffix: " · needs you", suffixTone: "working" };
  return line;
}

/** Why Update, Update all and Restore on other mods wait. */
export const selfBlockReason = (action) =>
  `Moddr is ${action === "restore" ? "restoring" : "updating"} itself. Other updates wait until it is done.`;

/** The badge's tooltip while the change is pending, without the click hint. */
export const selfTip = (action) => `An agent is ${action === "restore" ? "restoring" : "updating"} Moddr`;

/** The toast once the change is recorded. */
export function selfToast(pending) {
  const action = { name: "mod.open", args: { name: "moddr" } };
  // Done is the files matching. The agent's check comes after, and its result is in the space.
  const check = `The agent's herdr-app check is in the '${SPACE[verb(pending.action)]}' space.`;
  if (pending.action === "restore") return { title: "Moddr restored", body: `From the backup of ${backupWhen(pending.backup)}. ${check}`, level: "info", action };
  return { title: "Moddr updated", body: `Now at ${String(pending.sha ?? "").slice(0, 7)}. ${check}`, level: "info", action };
}

/** The backups ({ id, dir }, newest first) to remove before the agent writes its own, so Moddr
 *  keeps `keep` like every mod. `from`, a restore's source, is never removed. */
export function selfPrune(list, keep, from = null) {
  const others = list.filter((b) => b.dir !== from?.dir);
  return others.slice(Math.max(0, keep - 1 - (from ? 1 : 0)));
}

/** The agent's first message. */
export function selfTask(action, sha, backup) {
  const what = action === "restore"
    ? `It puts back my Herdr mod Moddr's backup from ${backupWhen(backup)}.`
    : `It updates my Herdr mod Moddr to ${String(sha ?? "").slice(0, 7)}.`;
  return `Read BRIEF.md in this folder. ${what} Follow its steps in order without asking me first, and report what you did.`;
}

/**
 * BRIEF.md for the agent. paths (each as the agent reads it): live, source, backup (the folder
 * to make first), agents (Herdr's AGENTS.md). files: the live folder's files, for the backup.
 * plan: writePlan's { write, remove }, in Moddr's write order. herdrApp: { check, status }.
 * windowsHere: the agent runs Windows programs (Windows mode), else Linux ones (WSL mode).
 */
export function selfBrief({ action, sha, message, backupName, paths, plan, files, herdrApp, windowsHere }) {
  const restore = action === "restore";
  const sep = windowsHere ? "\\" : "/";
  const at = (dir, p) => `${dir}${sep}${windowsHere ? p.replace(/\//g, "\\") : p}`;
  const q = (p) => (windowsHere ? `"${p}"` : `'${p.replace(/'/g, "'\\''")}'`);
  const copy = (src, dst) => (windowsHere ? `cmd /c copy /y ${q(src)} ${q(dst)}` : `cp ${q(src)} ${q(dst)}`);
  const del = (p) => (windowsHere ? `cmd /c del ${q(p)}` : `rm ${q(p)}`);
  const block = (lines) => ["", "   ```", ...lines.map((l) => `   ${l}`), "   ```", ""];
  // The backup in Moddr's write order too: its main.js goes back last.
  const saved = writePlan({}, Object.fromEntries((files ?? []).map((f) => [f, "x"]))).write;
  const added = plan.write.filter((p) => !(files ?? []).includes(p));
  const remove = plan.remove ?? [];
  const n = { backup: 1, copy: 2, remove: 3, check: remove.length ? 4 : 3 };
  const lines = [
    restore ? "# Moddr: going back to its backup" : `# Moddr: update to ${String(sha).slice(0, 7)}`,
    "",
    restore
      ? `Moddr, the Herdr mod, is going back to its backup from ${backupName}.`
      : `This updates Moddr, the Herdr mod, to \`${sha}\`${message ? ` ("${message}")` : ""}.`,
    `The person has confirmed it in Moddr, so go ahead without asking. Herdr reloads Moddr on every write to its folder. That is expected.`,
    "",
    "## Folders",
    "",
    `- Live folder: \`${paths.live}\``,
    `- Source${restore ? ` (the backup from ${backupName})` : ` (Moddr's files at ${String(sha).slice(0, 7)})`}: \`${paths.source}\``,
    `- Backup to make first: \`${paths.backup}\``,
    `- Herdr's mod guide: \`${paths.agents}\``,
    "",
    "## Steps",
    "",
    `${n.backup}. Back up first. Make the backup folder, then copy every file of the live folder into it, one file at a time, and stop if any copy fails. Make a file's folder first when it has one.`,
    ...block(saved.map((p) => copy(at(paths.live, p), at(paths.backup, p)))),
    `${n.copy}. Copy these files from the source folder into the live folder, one at a time, in this order, waiting 2 s after each. \`main.js\` goes last. Never copy the folder in bulk (\`cp -r\`, \`xcopy\`, \`robocopy\`): a burst of writes has crashed Herdr.`,
    ...block(plan.write.map((p) => copy(at(paths.source, p), at(paths.live, p)))),
    ...(remove.length ? [
      `${n.remove}. Remove these files from the live folder, one at a time.`,
      ...block(remove.map((p) => del(at(paths.live, p)))),
    ] : []),
    `${n.check}. Run \`${herdrApp.check}\`, then \`${herdrApp.status}\`. Errors in \`status\` while files were being copied are expected: judge only this final check.`,
    `${n.check + 1}. If the check fails: copy the backup made in step ${n.backup} back the same way, one file at a time, \`main.js\` last${added.length ? `, remove the files step ${n.copy} added (${added.map((p) => `\`${p}\``).join(", ")})` : ""}, run the check again, and tell the person.`,
    `${n.check + 2}. Report the files written and removed and the check's result. Moddr confirms the ${restore ? "restore" : "update"} itself the next time it loads.`,
    `${n.check + 3}. Change nothing else: no other mod, no file not listed here.`,
  ];
  return lines.join("\n") + "\n";
}
