// Moddr: lists the mods in the mods folder, where each came from on GitHub, and whether its
// Source has changed since it was installed.
//
// Two views, chosen by props:
//   dialog  opened by mod.open moddr: the list, with keys.
//   badge   props { badge: true }: a status-bar block with the number of mods with updates. It
//           refreshes in the background when one is due.
// Both refresh through engine.js. The dialog also refreshes when it opens and one is due.
// The record is <appHome>/moddr.json (store.js). The comparison is track.js.
//
// Herdr drops a copy's pending calls when the copy closes or reloads. So with a badge in the
// layout, the dialog hands an update, a restore or Update all to the badge's copy, which stays
// alive while the dialog opens and closes, through the shared record moddr.work (handoff.js).
// Every copy renders the job from that record. Without a badge, and for the drift space, the
// dialog runs the work itself and beats the record; the next dialog shows work whose copy went
// away as stopped, on its row or in the Update all banner (guard.js).
//
// Moddr never writes its own folder. Update and Restore on its own row stage the files in the
// dialog, save a pending record on Moddr's entry in moddr.json, and open a space where the
// person's agent copies them in (update.js openSelf). Every copy that loads checks whether the
// live files now match, and the one whose write wins records it (self.js, settleSelf).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import { checking, closeOverlay, notify, props, run, setShared, settings, shared, spaces, theme } from "herdr";
import { SEARCH, fingerprint, parseSource, resolve, sourceUrl, state, writePlan } from "./track.js";
import { Ctx, SUMMARY, busyElsewhere, io, settings as settings_ } from "./engine.js";
import { backups, openDrift, openSelf, restore, rmTree, selfSource, update } from "./update.js";
import { files, filesIn, openUrl } from "./store.js";
import { BEAT, batchSettled, beatDue, within } from "./guard.js";
import { backupWhen, sameFolder, selfBlockReason, selfLine, selfLive, selfState, selfTip, selfToast } from "./self.js";
import { accept, active, ask, badgeTip, bannerView, defer, leftQueued, listOpen, orphaned, rowView, sweep, takeBack, toast } from "./handoff.js";

const HALF_PAGE = 6;
const SHOWN_COMMITS = 8;
const BADGE_POLL = 10 * 60e3; // how often the badge asks whether a refresh is due
const BADGE_FIRST = 30e3; // the badge's first look, after Herdr has settled
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SELF = "moddr"; // Moddr's own row
// The legend: [key, what]. KEYS is the list "?" shows; the footer line is built in render.
const KEYS = [
  ["j / k", "down / up"], ["g / G", "first / last"], ["ctrl-r", "refresh"], ["f", "find sources again"],
  ["] / [", "group by source / state"], ["enter", "check this one"], ["u", "update"], ["U", "update every mod with updates"], ["a", "discuss drift with an agent"],
  ["s", "set source"], ["o", "open the source in the browser"], ["m", "mark installed"], ["z", "restore the last backup"], ["x", "stop tracking"],
  ["q", "close"], ["?", "hide this list"],
];
const SORT = "moddr.sort"; // localStorage: "state" or "source"
const WORK = "moddr.work"; // shared: the one job, queued, running or ended (handoff.js)
const BADGE = "moddr.badge"; // shared: { id, at, beat } a badge copy is in the layout
const OPEN = "moddr.open"; // shared: { id, beat } a dialog copy is open
const TICK = 1000; // the badge looks for a job this often
const SIGN_IN_LIMIT = 20e3; // gh auth token (Herdr stops it at 10 s)
const ENDED = new Set(["done", "failed", "stopped"]);
/** A timer for the deadlines, on the task's own cx. */
const waiter = (cx) => (ms) => new Promise((done) => cx.timer.after(ms, () => done()));
const SECTIONS = [
  { key: "updates", title: "Updates" },
  { key: "attention", title: "Needs a look" },
  { key: "current", title: "Up to date" },
  { key: "untracked", title: "Not tracked" },
];

/** The list section a mod is in, from its saved state (a running check does not move it). */
function section(entry) {
  const s = state(entry);
  if (s === "updates") return "updates";
  if (s === "current") return "current";
  if (s === "untracked") return "untracked";
  return "attention";
}

/** The groups the list shows, in order, each { key, title, names }. By state: the SECTIONS. By
 *  source: one per repo, by name, then the mods with no source. */
function groups(names, entry, by) {
  if (by === "source") {
    const repos = new Map();
    const none = [];
    for (const n of names) {
      const src = entry(n)?.source;
      if (!src) { none.push(n); continue; }
      const k = `${src.owner}/${src.repo}`;
      if (!repos.has(k)) repos.set(k, []);
      repos.get(k).push(n);
    }
    const out = [...repos.keys()].sort((a, b) => a.localeCompare(b)).map((k) => ({ key: k, title: k, names: repos.get(k) }));
    if (none.length) out.push({ key: "none", title: "No source", names: none });
    return out;
  }
  return SECTIONS.map((g) => ({ ...g, names: names.filter((n) => section(entry(n)) === g.key) })).filter((g) => g.names.length);
}

function loadSort() {
  try { return localStorage.getItem(SORT) === "source" ? "source" : "state"; } catch { return "state"; }
}

/** "now", "5m", "3h", "2d", then "Nov 16". */
function ago(at, now = Date.now()) {
  if (!at) return "";
  const t = typeof at === "number" ? at : Date.parse(at);
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  const d = new Date(t);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

const short = (sha) => String(sha ?? "").slice(0, 7);

/** A backup's id, 20261123-191918-3ca957c, as "Nov 23, 19:19 · 3ca957c". The agent's backup
 *  before Moddr's own update is labelled self-<sha>. */
function backupName(id) {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\d{2}(?:-(.+))?$/.exec(String(id ?? ""));
  if (!m) return String(id ?? "");
  const label = { "before-restore": "before a restore", drift: "before a drift talk" }[m[6]] ?? m[6]?.replace(/^self-/, "");
  return `${backupWhen(id)}${label ? ` · ${label}` : ""}`;
}

export default class Moddr extends View {
  init(_props, cx) {
    this.ctx = new Ctx();
    this.view = props()?.badge ? "badge" : "dialog";
    this.seen = 0; // the summary this copy last loaded
    if (this.view === "badge") return this.initBadge(cx);
    this.sel = null; // the selected mod's name: rows move between sections as their state changes
    this.help = false;
    this.sort = loadSort(); // "state" or "source": how the list is grouped
    this.editing = null; // the mod whose source is being typed
    this.editError = null;
    this.resolving = false;
    this.confirm = null; // { name, kind: "update" | "restore" } or { kind: "all", names, skipped } waiting for y
    this.work = null; // the record of the work this copy runs, as shared in moddr.work
    this.endedSeen = 0; // the end time of the last job this copy loaded the results of
    this.beatAt = 0;
    this.elsewhere = false; // another copy's refresh, as last rendered
    this.saved = {}; // name -> its backups, newest first
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "https://github.com/<owner>/<repo>/tree/<branch>/<folder>" });
    this.input.on("submit", (_e, cx) => this.saveSource(cx));
    this.input.on("change", (_e, cx) => { this.editError = null; cx.notify(); });
    this.handle.focus();
    if (checking()) return;
    cx.timer.after(600, () => { if (!this.editing) this.handle.focus(); });
    setShared(OPEN, { id: this.ctx.id, beat: Date.now() });
    const w = shared(WORK);
    if (w?.kind) {
      this.takeLeft(w.state === "stopped" ? w : orphaned(w, this.ctx.id, Date.now()));
      if (w.name) this.sel = w.name;
      this.endedSeen = Number(w.ended) || 0;
    }
    cx.spawn(async (cx) => {
      await this.ctx.load();
      await this.settleSelf(waiter(cx));
      await this.loadBackups();
      this.seen = shared(SUMMARY)?.at ?? 0;
      cx.notify();
      await this.ctx.signIn();
      cx.notify();
      if (this.ctx.due()) this.refresh(cx);
    });
    // Another copy (the badge) may refresh or run a job while this is open: load what it saved.
    cx.timer.every(3000, (cx) => {
      this.pulse(cx);
      this.watch(cx);
      const at = shared(SUMMARY)?.at ?? 0;
      if (at > this.seen && !this.ctx.running) {
        this.seen = at;
        cx.spawn(async (cx) => { await this.ctx.load(); await this.settleSelf(waiter(cx)); cx.notify(); });
      }
    });
  }

  initBadge(cx) {
    if (checking()) return;
    this.beatAt = 0;
    this.elsewhere = false;
    this.job = null; // the record of the job this badge runs
    this.selfAt = 0; // when this badge last looked at Moddr's own pending change
    this.selfBusy = true;
    setShared(BADGE, { id: this.ctx.id, at: Date.now(), beat: Date.now() });
    // Work is never resumed after a restart: files may be part written, and the person did not
    // ask again. What no live copy runs is reported as stopped.
    const swept = sweep(shared(WORK), this.ctx.id, Date.now());
    if (swept) setShared(WORK, swept);
    const held = () => this.ctx.running || busyElsewhere(this.ctx.id) || active(shared(WORK), Date.now());
    const tick = (cx) => cx.spawn(async (cx) => {
      if (held()) return;
      await this.ctx.load();
      if (!this.ctx.due()) { if (!shared(SUMMARY)) this.ctx.share(); return; }
      if (this.ctx.gh === null) await this.ctx.signIn();
      if (held()) return; // a job was asked for meanwhile: it goes first
      await this.ctx.refresh({ onChange: () => cx.notify(), wait: waiter(cx) });
      this.seen = shared(SUMMARY)?.at ?? 0;
    });
    // The saved record, for Moddr's own pending change: a reload as its agent writes the last
    // file is how that change ends, and this badge may be the copy that records it.
    cx.spawn(async (cx) => {
      this.seen = shared(SUMMARY)?.at ?? 0;
      await this.ctx.load();
      await this.settleSelf(waiter(cx));
      this.selfBusy = false;
      cx.notify();
    });
    cx.timer.after(BADGE_FIRST, (cx) => tick(cx));
    cx.timer.every(BADGE_POLL, (cx) => tick(cx));
    // Takes a queued job, beats this copy's marks, and drops the spinner when another copy's mark
    // stops beating. Runs while hidden too: a refresh and a job do.
    // An exception to CODING_STANDARDS rule 6 (timers stop while hidden): a hidden copy still
    // refreshes and runs jobs, and a mark that stops beating reads as a copy that went away, so
    // the beat cannot pause with the window.
    cx.timer.every(TICK, (cx) => this.badgeTick(cx));
  }

  /** The badge's tick. An exception to CODING_STANDARDS rules 5 and 6, beside pulse's: render is
   *  not a place to start tasks, so a timer is how the badge notices a job the dialog asked for.
   *  A tick with nothing to do reads two shared values and writes nothing. */
  badgeTick(cx) {
    if (this.closed) return;
    const now = Date.now();
    this.pulse(cx);
    this.watchSelf(cx, now);
    // Two badges: the one that started last holds the hint and clears it when it closes. The
    // other takes it back here. The holder beats it, so a list can tell a badge that went away.
    const hint = shared(BADGE);
    if (!hint) setShared(BADGE, { id: this.ctx.id, at: now, beat: now });
    else if (hint.id === this.ctx.id && beatDue(Number(hint.beat) || Number(hint.at) || 0, now)) setShared(BADGE, { ...hint, beat: now });
    if (this.job) {
      if (beatDue(Number(this.job.beat) || 0, now)) this.setJob({});
      return;
    }
    const w = shared(WORK);
    if (!w?.kind) return;
    const left = orphaned(w, this.ctx.id, now);
    if (left) { setShared(WORK, left); return; }
    if (w.state !== "queued") return;
    const refreshing = this.ctx.running || busyElsewhere(this.ctx.id);
    const taken = accept(w, this.ctx.id, refreshing, now);
    if (taken) { this.runJob(cx, taken); return; }
    const waiting = refreshing ? defer(w, this.ctx.id, now) : null;
    if (waiting) setShared(WORK, waiting);
  }

  /** The badge loads the record again when another copy saved a check or a job (the dialog that
   *  staged Moddr's own change shares one), and while that change is pending and its space is
   *  open, looks every BEAT whether the live files match. An exception to CODING_STANDARDS rule
   *  5, beside pulse's: a file the agent removes may not reload Moddr, so nothing else wakes a
   *  copy to look. */
  watchSelf(cx, now) {
    if (this.selfBusy || this.job || this.ctx.running) return;
    const at = shared(SUMMARY)?.at ?? 0;
    const reload = at > this.seen;
    const due = selfLive(this.selfNow()?.st) && now - this.selfAt >= BEAT;
    if (!reload && !due) return;
    this.seen = at;
    this.selfAt = now;
    this.selfBusy = true;
    cx.spawn(async (cx) => {
      if (reload) await this.ctx.load();
      await this.settleSelf(waiter(cx));
      this.selfBusy = false;
      cx.notify();
    });
  }

  /** Moddr's own pending change now: { pending, space, st } (selfState), or null with none. */
  selfNow() {
    const pending = this.ctx.entry(SELF)?.self;
    if (!pending?.action) return null;
    const space = spaces().find((sp) => sp.machine == null && sameFolder(sp.folder, pending.folder)) ?? null;
    const f = this.selfFacts?.at === pending.at ? this.selfFacts : null;
    const st = selfState(pending, { matches: Boolean(f?.matches), space: Boolean(space), agent: space?.status ?? null, fp: f?.fp ?? null }, Date.now());
    return { pending, space, st };
  }

  /** Moddr's own change while it holds other updates (its space is open), or null. */
  selfHeld() {
    const now = this.selfNow();
    return now && selfLive(now.st) ? now : null;
  }

  /** u or z on Moddr's row while its change is pending: its space, and the list closes. */
  goSelf(held) {
    if (!held?.space) return;
    run("space.select", { id: held.space.id });
    this.dismiss();
  }

  /** Looks whether Moddr's live files match its pending change's source. When they do, records
   *  it: the copy whose moddr.json write wins sets installed, clears the change, deletes the
   *  staged files, posts the toast and checks Moddr again. The others find the change gone. */
  async settleSelf(wait) {
    const pending = this.ctx.entry(SELF)?.self;
    if (!pending?.action) { this.selfFacts = null; return; }
    let live;
    let want;
    try {
      live = await files(SELF, wait);
      want = await filesIn(pending.source, wait);
    } catch {
      // The source went with a change another copy recorded, or git failed: read the record again.
      await this.ctx.load();
      return;
    }
    const { write, remove } = writePlan(live, want);
    const matches = !write.length && !remove.length;
    this.selfFacts = { at: pending.at, matches, fp: fingerprint(live) };
    if (!matches) return;
    const data = await this.ctx.claim((d) => {
      const e = d.mods[SELF];
      if (!e?.self || e.self.at !== pending.at) return false;
      e.installed = pending.action === "restore" ? null : pending.sha;
      delete e.self;
      return true;
    }).catch(() => null);
    if (!data) { await this.ctx.load(); return; }
    this.selfFacts = null;
    // Only the staged files: the agent may still be reading BRIEF.md or working in the folder.
    await rmTree(selfSource()).catch(() => {});
    notify(selfToast(pending));
    if (this.ctx.entry(SELF)?.source) {
      // Signed in, for the check: a badge signs in only before a refresh.
      if (this.ctx.gh === null) await within(this.ctx.signIn(), SIGN_IN_LIMIT, wait, "gh").catch(() => {});
      try { await this.ctx.checkOne(SELF, () => {}, wait); } catch { /* the error is on the record */ }
    }
    this.ctx.share();
  }

  /** Changes the record of the badge's job and shares it, beaten now. */
  setJob(change) {
    if (this.closed) return;
    this.job = { ...this.job, ...change, beat: Date.now() };
    setShared(WORK, this.job);
  }

  /** Runs an update, a restore or Update all the dialog asked for, checks each mod again, and
   *  posts the result as a toast when no dialog is open. */
  runJob(cx, record) {
    this.job = record;
    setShared(WORK, record);
    cx.spawn(async (cx) => {
      const wait = waiter(cx);
      const { name, kind } = record;
      // The saved entries, not the dialog's copy of them.
      await this.ctx.load();
      // Signed in, for the check after it: the badge signs in only before a refresh.
      if (this.ctx.gh === null) await within(this.ctx.signIn(), SIGN_IN_LIMIT, wait, "gh").catch(() => {});
      const onStep = (step) => {
        const change = { step };
        if (/^(Writing|Removing) /.test(step) && !this.job.files) change.files = true;
        this.setJob(change);
      };
      const checkAgain = async (n) => {
        if (!this.ctx.entry(n)?.source) return;
        try { await this.ctx.checkOne(n, () => {}, wait); } catch { /* the error is on the record */ }
        this.ctx.share();
      };
      let end;
      if (kind === "all") {
        // A failure does not stop the rest. Each mod is settled before its check, so a stop
        // during the check reports it as it ended.
        const failed = [];
        for (const [i, n] of record.names.entries()) {
          this.setJob({ at: i, name: n, step: "Starting", files: false });
          try { await update(n, this.ctx.entry(n), { wait, onStep }); } catch (err) { failed.push([n, String(err?.message ?? err)]); }
          this.setJob(batchSettled(i, failed));
          await checkAgain(n);
        }
        end = { state: "done" };
      } else {
        const e = this.ctx.entry(name);
        try {
          if (kind === "update") await update(name, e, { wait, onStep });
          else await restore(name, record.backup, { wait, onStep });
          end = { state: "done" };
        } catch (err) {
          end = { state: "failed", error: String(err?.message ?? err) };
        }
        if (e?.source) this.setJob({ step: "Checking it again" });
        await checkAgain(name);
      }
      this.ctx.share();
      this.setJob({ ...end, step: null, ended: Date.now() });
      const done = this.job;
      this.job = null;
      const note = listOpen(shared(OPEN), Date.now()) ? null : toast(done);
      if (note) notify(note);
      cx.notify();
    });
  }

  /** Beats this copy's marks, and redraws when another copy's refresh starts or goes stale.
   *  An exception to CODING_STANDARDS rule 5 (shared state is read in render, never polled):
   *  another copy's mark goes stale with time, not with a change of moddr.running, so no
   *  setShared wakes render then. The poll is what redraws when it does. */
  pulse(cx) {
    if (this.closed) return;
    const now = Date.now();
    if (beatDue(this.beatAt, now)) {
      this.beatAt = now;
      this.ctx.beat();
      if (this.work) this.setWork({});
    }
    const elsewhere = busyElsewhere(this.ctx.id);
    if (elsewhere !== this.elsewhere) { this.elsewhere = elsewhere; cx.notify(); }
  }

  /** Changes the record of the work in hand and shares it, beaten now. null: the work ended. */
  setWork(change) {
    if (this.closed) return;
    this.work = change === null ? null : { ...this.work, ...change, beat: Date.now() };
    setShared(WORK, this.work);
  }

  /** The dialog's 3 s look at the shared record: beats moddr.open, runs its own request when no
   *  badge took it, reports work whose copy went away, and loads the results of a job that ended. */
  watch(cx) {
    // A tick in the 250 ms after close would mark this list open again, and the badge would not
    // toast a job that ends in the next 10 s.
    if (this.closed) return;
    const now = Date.now();
    setShared(OPEN, { id: this.ctx.id, beat: now });
    const w = shared(WORK);
    const back = takeBack(w, this.ctx.id, now);
    if (back) {
      // The hint was left by a badge that went away without closing: ask none next time.
      if (shared(BADGE)) setShared(BADGE, null);
      this.runHere(cx, back);
      return;
    }
    this.takeLeft(orphaned(w, this.ctx.id, now));
    const ended = Number(w?.ended) || 0;
    if (ended > this.endedSeen) {
      this.endedSeen = ended;
      const names = w.kind === "all" ? (Array.isArray(w.names) ? w.names : []) : [w.name].filter(Boolean);
      cx.spawn(async (cx) => {
        await this.ctx.load();
        for (const n of names) this.saved[n] = await backups(n);
        cx.notify();
      });
    }
  }

  /** Shares a stopped record. Rows and the Update all banner show it until the dialog closes. */
  takeLeft(left) {
    if (left) setShared(WORK, left);
  }

  /** Herdr's last call when a copy closes. The dialog: work it runs stops here, so say so in the
   *  record; a result it has shown goes; a request still queued is left for a live badge, else
   *  stopped. The badge: its job stops, and its hint goes. Both take back their running mark.
   *  Herdr lets the copy's tasks and timers run on for up to 250 ms after this: closed keeps them
   *  from writing a shared value again. */
  async close() {
    this.closed = true;
    if (this.ctx.running) this.ctx.unmark();
    const w = shared(WORK);
    const now = Date.now();
    if (this.view === "badge") {
      if (shared(BADGE)?.id === this.ctx.id) setShared(BADGE, null);
      if (this.job && w?.id === this.ctx.id && w.state === "running") setShared(WORK, { ...w, state: "stopped", why: "restart", ended: now });
      return;
    }
    if (shared(OPEN)?.id === this.ctx.id) setShared(OPEN, null);
    // Its own request that no live badge took would block every update until it went stale.
    const left = leftQueued(w, this.ctx.id, shared(BADGE), now);
    if (left) setShared(WORK, left);
    else if (this.work && w?.id === this.ctx.id && w.state === "running") setShared(WORK, { ...w, state: "stopped", why: "list", ended: now });
    else if (w && ENDED.has(w.state)) setShared(WORK, null);
  }

  /** The onStep of an update or restore: shows the step and notes when live files start to change. */
  stepper(cx) {
    return (step) => {
      if (this.work) {
        const change = { step };
        if (/^(Writing|Removing) /.test(step) && !this.work.files) change.files = true;
        this.setWork(change);
      }
      cx.notify();
    };
  }

  refresh(cx, force = false) {
    if (this.ctx.running || checking() || active(shared(WORK), Date.now())) return;
    cx.spawn(async (cx) => {
      await this.ctx.refresh({ force, onChange: () => cx.notify(), wait: waiter(cx) });
      this.seen = shared(SUMMARY)?.at ?? 0;
      cx.notify();
    });
  }

  checkOne(name, cx) {
    cx.spawn(async (cx) => {
      try { await this.ctx.checkOne(name, () => cx.notify(), waiter(cx)); } catch { /* the error is on the record */ }
      this.ctx.share();
      cx.notify();
    });
  }

  /** The mods in the order the list shows them: by section, then by name. */
  ordered() {
    return groups(this.ctx.names, (n) => this.ctx.entry(n), this.sort).flatMap((g) => g.names);
  }

  selected() {
    const list = this.ordered();
    return list.includes(this.sel) ? this.sel : list[0] ?? null;
  }

  /** Moves the selection by `by` rows, or to an end with Infinity. */
  move(by) {
    const list = this.ordered();
    if (!list.length) return;
    const at = Math.max(0, list.indexOf(this.selected()));
    this.sel = list[Math.max(0, Math.min(list.length - 1, at + by))];
  }

  async loadBackups() {
    for (const n of this.ctx.names) this.saved[n] = await backups(n);
  }

  /** u: asks first. Only a tracked mod with something to take. */
  askUpdate(name) {
    // Moddr's own change pending: u on its row goes to its space, other updates wait.
    const held = this.selfHeld();
    if (held) { if (name === SELF) this.goSelf(held); return; }
    const e = this.ctx.entry(name);
    const s = state(e, this.ctx.busy.has(name));
    if (!e?.source || active(shared(WORK), Date.now()) || !["updates", "edited", "unknown"].includes(s)) return;
    this.confirm = { name, kind: "update" };
  }

  /** The mods U updates: updates waiting, no local edits, not Moddr itself. And the ones it leaves. */
  updatable() {
    const all = this.ctx.tracked().filter((n) => n !== "moddr" && state(this.ctx.entry(n), this.ctx.busy.has(n)) === "updates");
    const edited = (n) => (this.ctx.entry(n)?.check?.edited?.length ?? 0) > 0;
    return { names: all.filter((n) => !edited(n)), skipped: all.filter(edited) };
  }

  /** U: asks once, naming every mod it will update and every one it leaves. */
  askUpdateAll() {
    if (active(shared(WORK), Date.now()) || this.selfHeld()) return;
    const { names, skipped } = this.updatable();
    if (!names.length) return;
    this.confirm = { name: null, kind: "all", names, skipped };
  }

  /** Asks for Update all: the badge runs it when one is in the layout, else this copy. */
  updateAll(cx, names) {
    this.confirm = null;
    if (active(shared(WORK), Date.now())) return;
    const record = ask("all", { names, at: 0, name: null, failed: [] }, this.ctx.id, shared(BADGE), Date.now());
    if (record.state === "running") this.runHere(cx, record);
    else setShared(WORK, record);
  }

  /** Updates each mod in turn in this copy, a backup first, then checks it again. A failure does
   *  not stop the rest. Closing the dialog stops it (close marks the record). */
  runBatchHere(cx, record) {
    this.work = record;
    setShared(WORK, record);
    cx.spawn(async (cx) => {
      const wait = waiter(cx);
      const failed = [];
      for (const [i, name] of record.names.entries()) {
        const e = this.ctx.entry(name);
        this.setWork({ at: i, name, step: "Starting", files: false });
        cx.notify();
        try {
          await update(name, e, { wait, onStep: this.stepper(cx) });
        } catch (err) {
          failed.push([name, String(err?.message ?? err)]);
        }
        // Settled: a close from here on reports this mod as it ended, not as stopped.
        this.setWork(batchSettled(i, failed));
        this.saved[name] = await backups(name);
        if (e?.source) this.checkOne(name, cx);
      }
      this.setWork({ state: "done", step: null, ended: Date.now() });
      this.endedSeen = this.work.ended;
      this.work = null;
      cx.notify();
    });
  }

  askRestore(name) {
    const held = this.selfHeld();
    if (held) { if (name === SELF) this.goSelf(held); return; }
    if (!this.saved[name]?.length || active(shared(WORK), Date.now())) return;
    this.confirm = { name, kind: "restore" };
  }

  /** Asks for an update or a restore: the badge runs it when one is in the layout, else this copy. */
  change(cx, name, kind) {
    if (name === SELF) { this.selfStart(cx, kind); return; }
    this.confirm = null;
    if (active(shared(WORK), Date.now()) || this.selfHeld()) return;
    const fields = kind === "restore" ? { name, backup: this.saved[name]?.[0]?.dir } : { name };
    if (kind === "restore" && !fields.backup) return;
    const record = ask(kind, fields, this.ctx.id, shared(BADGE), Date.now());
    if (record.state === "running") this.runHere(cx, record);
    else setShared(WORK, record);
  }

  /** Runs an update or a restore in this copy, then checks the mod again. Closing the dialog
   *  stops it (close marks the record). Update all goes to runBatchHere. */
  runHere(cx, record) {
    if (record.kind === "all") { this.runBatchHere(cx, record); return; }
    const { name, kind } = record;
    this.work = record;
    setShared(WORK, record);
    const e = this.ctx.entry(name);
    cx.spawn(async (cx) => {
      const wait = waiter(cx);
      const onStep = this.stepper(cx);
      let end;
      try {
        if (kind === "update") await update(name, e, { wait, onStep });
        else await restore(name, record.backup, { wait, onStep });
        end = { state: "done" };
      } catch (err) {
        end = { state: "failed", error: String(err?.message ?? err) };
      }
      this.setWork({ ...end, step: null, ended: Date.now() });
      this.endedSeen = this.work.ended;
      this.work = null;
      this.saved[name] = await backups(name);
      cx.notify();
      if (e?.source) this.checkOne(name, cx);
    });
  }

  /** Moddr's own update or restore: stages it in this copy, like the drift space, saves the
   *  pending record and opens the agent's space, then the list closes. A close before the space
   *  opens is reported as a stop. */
  selfStart(cx, action) {
    this.confirm = null;
    if (active(shared(WORK), Date.now()) || this.selfHeld()) return;
    const e = this.ctx.entry(SELF);
    const from = action === "restore" ? this.saved[SELF]?.[0] : null;
    if (action === "restore" ? !from : !e?.source) return;
    this.work = ask("self", { name: SELF, action }, this.ctx.id, null, Date.now());
    setShared(WORK, this.work);
    cx.spawn(async (cx) => {
      const keep = async (pending) => {
        await this.ctx.claim((d) => { d.mods[SELF] = { ...(d.mods[SELF] ?? {}), self: pending }; return true; });
        // A new summary makes a live badge load the record, so it follows the space too.
        this.ctx.share();
      };
      try {
        const r = await openSelf(action, e, { from, wait: waiter(cx), keep, onStep: (step) => { this.setWork({ step }); cx.notify(); } });
        if (!r.already) {
          this.setWork(null);
          this.dismiss();
          return;
        }
        // Nothing to copy: recorded at once.
        await this.ctx.claim((d) => {
          const m = d.mods[SELF] ?? (d.mods[SELF] = {});
          m.installed = action === "restore" ? null : r.sha;
          delete m.self;
          return true;
        });
        const note = action === "restore" ? `Your files already match the backup from ${backupWhen(from.id)}.` : `Your files already match ${short(r.sha)}.`;
        this.setWork({ state: "done", step: null, note, ended: Date.now() });
        this.endedSeen = this.work.ended;
        this.work = null;
        if (this.ctx.entry(SELF)?.source) this.checkOne(SELF, cx);
      } catch (err) {
        this.setWork({ state: "failed", step: null, error: String(err?.message ?? err), ended: Date.now() });
        this.endedSeen = this.work.ended;
        this.work = null;
      }
      cx.notify();
    });
  }

  /** d: a new space where an agent walks the person through the mod's drift. */
  discuss(cx, name) {
    const e = this.ctx.entry(name);
    if (!e?.source || !e.check?.latest || active(shared(WORK), Date.now())) return;
    this.work = ask("drift", { name }, this.ctx.id, null, Date.now());
    setShared(WORK, this.work);
    cx.spawn(async (cx) => {
      try {
        await openDrift(name, e, { wait: waiter(cx), onStep: (step) => { this.setWork({ step }); cx.notify(); } });
        this.setWork(null);
        this.saved[name] = await backups(name);
        this.dismiss();
      } catch (err) {
        this.setWork({ state: "failed", step: null, error: String(err?.message ?? err), ended: Date.now() });
        this.endedSeen = this.work.ended;
        this.work = null;
      }
      cx.notify();
    });
  }

  /** o: the source's GitHub folder in the browser, or the folder Moddr offered. */
  openSource(name) {
    const e = this.ctx.entry(name);
    const src = e?.source ?? e?.candidate;
    if (src) openUrl(sourceUrl(src));
  }

  startEdit(name) {
    if (!name) return;
    this.editing = name;
    this.editError = null;
    const e = this.ctx.entry(name);
    const guess = e?.source ?? e?.candidate;
    this.input.set_value(guess ? sourceUrl(guess) : (this.ctx.readmes[name]?.[0] ?? ""));
    this.input.focus();
  }

  stopEdit() {
    this.editing = null;
    this.editError = null;
    this.handle.focus();
  }

  /** Reads what was typed, finds the mod's folder in that repo, saves it and checks it. */
  saveSource(cx) {
    const name = this.editing;
    if (!name || this.resolving) return;
    let src;
    try { src = parseSource(this.input.value()); } catch (e) { this.editError = e.message; cx.notify(); return; }
    this.resolving = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        src = await resolve(io, src, name, this.ctx.token());
      } catch (e) {
        this.resolving = false;
        this.editError = String(e?.message ?? e);
        cx.notify();
        return;
      }
      this.resolving = false;
      const old = this.ctx.entry(name) ?? {};
      const same = old.source && sourceUrl(old.source) === sourceUrl(src);
      this.ctx.data.mods[name] = {
        ...old, source: src, installed: same ? old.installed ?? null : null, tracked: old.tracked ?? Date.now(),
        check: same ? old.check : null, ignored: undefined, candidate: undefined, found: undefined,
      };
      this.stopEdit();
      await this.ctx.persist([name]);
      this.checkOne(name, cx);
    });
  }

  /** Takes the newest upstream version as the installed one. Local differences then show as edits. */
  markInstalled(name, cx) {
    const e = this.ctx.entry(name);
    const latest = e?.check?.latest?.sha;
    if (!latest || this.ctx.busy.has(name)) return;
    e.installed = latest;
    e.check = null;
    cx.spawn(async (cx) => { await this.ctx.persist([name]); this.checkOne(name, cx); });
  }

  /** Stops tracking, and stops looking for its source: a found source would track it again. */
  untrack(name, cx) {
    if (!this.ctx.entry(name)?.source || this.ctx.busy.has(name)) return;
    this.ctx.data.mods[name] = { ignored: true };
    cx.spawn(async (cx) => { await this.ctx.persist([name]); this.ctx.share(); cx.notify(); });
  }


  /** Closes the dialog. */
  dismiss() {
    const id = props()?.overlay;
    if (id != null) closeOverlay(id);
  }

  onKey(ev, cx) {
    const m = ev.modifiers ?? {};
    const k = ev.key;
    if (this.editing) {
      if (k === "escape") { this.stopEdit(); cx.stop_propagation(); cx.notify(); }
      return;
    }
    if (this.confirm) {
      const { name, kind } = this.confirm;
      if ((k === "y" || k === "enter") && kind === "all") this.updateAll(cx, this.confirm.names);
      else if (k === "y" || k === "enter") this.change(cx, name, kind);
      else this.confirm = null;
      cx.stop_propagation();
      cx.notify();
      return;
    }
    const plain = !m.control && !m.alt && !m.platform;
    const shift = Boolean(m.shift);
    const name = this.selected();
    // While a job is queued or running, the keys that change files or check them wait.
    const held = active(shared(WORK), Date.now());
    if (k === "escape" || (plain && !shift && k === "q")) this.dismiss();
    else if (ev.keystroke === "ctrl-d") this.move(HALF_PAGE);
    else if (ev.keystroke === "ctrl-u") this.move(-HALF_PAGE);
    else if (ev.keystroke === "ctrl-r") { if (!held) this.refresh(cx); }
    else if (!plain) return;
    else if (k === "?" || (shift && k === "/")) this.help = !this.help;
    else if (k === "down" || (!shift && k === "j")) this.move(1);
    else if (k === "up" || (!shift && k === "k")) this.move(-1);
    else if (k === "G" || (shift && k === "g") || k === "end") this.move(Infinity);
    else if (k === "g" || k === "home") this.move(-Infinity);
    else if (held && ["f", "enter", "u", "U", "a", "m", "x", "z"].includes(k)) { /* waits for the job */ }
    else if (!shift && k === "f") this.refresh(cx, true);
    else if (!shift && (k === "]" || k === "[")) {
      this.sort = this.sort === "source" ? "state" : "source";
      try { localStorage.setItem(SORT, this.sort); } catch { /* remembered for this session only */ }
    }
    else if (k === "enter") { if (name && this.ctx.entry(name)?.source) this.checkOne(name, cx); }
    else if (!shift && k === "u") this.askUpdate(name);
    else if (k === "U" || (shift && k === "u")) this.askUpdateAll();
    else if (!shift && k === "a") this.discuss(cx, name);
    else if (!shift && k === "s") this.startEdit(name);
    else if (!shift && k === "o") this.openSource(name);
    else if (!shift && k === "m") this.markInstalled(name, cx);
    else if (!shift && k === "x") this.untrack(name, cx);
    else if (!shift && k === "z") this.askRestore(name);
    else return;
    this.sel = this.selected();
    if (this.rowIndex != null) this.scroll.scroll_to_item(this.rowIndex(this.sel));
    cx.stop_propagation();
    cx.notify();
  }

  render() {
    const t = theme();
    return this.view === "badge" ? this.renderBadge(t) : this.renderDialog(t);
  }

  /** The status-bar block. props { bare: true } drops its background and top border. */
  renderBadge(t) {
    const p = props() ?? {};
    const sum = shared(SUMMARY);
    const updates = Array.isArray(sum?.updates) ? sum.updates : [];
    const w = shared(WORK);
    const own = this.selfHeld();
    const job = active(w, Date.now()) ? badgeTip(w) : own ? selfTip(own.pending.action) : null;
    const running = Boolean(job) || this.ctx.running || busyElsewhere(this.ctx.id);
    const color = updates.length ? t.done : sum?.error ? t.working : t.muted;
    const tip = job ? job
      : running ? "Moddr is checking your mods"
      : updates.length ? `Updates: ${updates.join(", ")}`
      : sum?.error ? sum.error
      : sum ? `${sum.tracked} tracked mods, none with updates. Checked ${ago(sum.at)}`
      : "Moddr has not checked yet";
    return h_flex()
      .id("moddr-badge")
      .size_full()
      .gap(5)
      .items_center()
      .justify_center()
      .when(!p.bare, (el) => el.bg(t.chrome).border_t(1).border_color(t.border))
      .text_size(11.8)
      .text_color(color)
      .cursor_pointer()
      .hover((x) => x.text_color(t.foreground))
      .tooltip(`${tip}. Click to open Moddr (ctrl-shift-u)`)
      .on_click(() => run("mod.open", { name: "moddr" }))
      .child(running
        ? div().text_color(t.accent).frames(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], 90)
        : svg("mods/moddr/box.svg").size(14).flex_none().text_color(color))
      .when(updates.length > 0, (el) => el.child(div().child(String(updates.length))));
  }

  renderDialog(t) {
    const ctx = this.ctx;
    const mono = String(settings()?.font ?? "") || "JetBrains Mono";
    const elsewhere = !ctx.running && busyElsewhere(ctx.id);
    const busy = ctx.running || elsewhere;
    const w = shared(WORK);
    const held = active(w, Date.now()); // a job is queued or running in some copy
    const free = !busy && !held;
    const own = this.selfNow(); // Moddr's own pending change
    const ownHeld = own && selfLive(own.st) ? own : null; // ...while it holds other updates
    const sel = this.selected();
    const tracked = ctx.tracked();
    const updates = tracked.filter((n) => state(ctx.entry(n)) === "updates").length;
    const lastAt = Number(ctx.data.lastRun?.at) || 0;
    const every = settings_(ctx.data).every;

    // ---- small parts ----
    const text = (s, size, color) => div().text_size(size).text_color(color).child(s);
    const keyHint = (k) => div().text_size(10.5).text_color(t.dim).font_family(mono).child(k);
    const button = (id, label, on, { key: k = null, primary = false, enabled = true } = {}) =>
      h_flex().id(id).flex_none().h(26).px(10).gap(6).items_center().rounded(5).text_size(12)
        .when(primary, (el) => el.bg(enabled ? t.solid : t.raised).text_color(enabled ? t.solid_foreground : t.dim))
        .when(!primary, (el) => el.border(1).border_color(t.border).text_color(enabled ? t.foreground : t.dim))
        .when(enabled, (el) => el.cursor_pointer()
          .hover((x) => (primary ? x.opacity(0.9) : x.bg(t.hover)))
          .on_click((_e, cx) => { on(cx); cx.notify(); }))
        .child(label)
        .when(Boolean(k), (el) => el.child(div().text_size(10.5).font_family(mono).text_color(primary && enabled ? t.solid_foreground : t.dim).opacity(primary ? 0.7 : 1).child(k)));
    // ---- a row ----
    const STATUS = {
      untracked: ["no source", t.dim], unchecked: ["not checked", t.muted], checking: ["checking…", t.accent],
      error: ["error", t.blocked], unknown: ["unknown version", t.working], edited: ["edited here", t.working], current: ["up to date", t.dim],
    };
    const status = (s, e) => {
      if (s === "updates") {
        const n = e.check.behind.length;
        return [`${n}${e.check.more ? "+" : ""} ${n === 1 && !e.check.more ? "update" : "updates"}`, t.done];
      }
      return STATUS[s];
    };

    const details = (name, e, s) => {
      const c = e?.check;
      const box = v_flex().gap(8).pt(6);
      const ask = this.confirm?.name === name ? this.confirm.kind : null;
      const saved = this.saved[name] ?? [];
      const edits = c?.edited ?? [];

      // One line saying why, only when the state is not obvious from the commits.
      const why = s === "untracked"
        ? (e?.ignored ? "Not tracked. Moddr won't look for its source."
          : e?.candidate ? `${e.candidate.owner}/${e.candidate.repo} has a ${name} folder, but no version matches your files.`
          : e?.discovered ? `No source found ${ago(e.discovered)} ago.` : "Not looked for yet.")
        : s === "unknown" ? `Your files match none of the last ${1 + SEARCH} upstream versions.`
        : s === "unchecked" ? "Not checked yet."
        : null;
      if (why) box.child(text(why, 12, t.muted));
      if (c?.error) box.child(text(c.error, 12, t.blocked));

      // New commits.
      if (c?.behind?.length) {
        const list = v_flex().gap(3);
        for (const b of c.behind.slice(0, SHOWN_COMMITS)) {
          list.child(h_flex().gap(10).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(b.message))
            .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(b.date))));
        }
        const rest = c.behind.length - SHOWN_COMMITS;
        if (rest > 0 || c.more) list.child(text(`and ${c.more ? "more" : rest} older`, 11, t.dim));
        box.child(list);
      }

      // Files changed here, as one line.
      if (edits.length) {
        const shown = edits.slice(0, 4).join(", ") + (edits.length > 4 ? ` and ${edits.length - 4} more` : "");
        box.child(text(`${e.installed ? "You changed" : "Differs in"} ${shown}`, 12, t.working));
      }

      // Progress, a question, or the actions, from the shared record.
      const rv = rowView(w, name);
      if (rv?.spin) {
        box.child(h_flex().gap(8).items_center().text_size(12).text_color(t.accent)
          .child(div().frames(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], 90))
          .child(h_flex().gap(4).min_w(0).child(rv.text).when(rv.close, (el) => el.child(div().text_color(t.dim).child("· you can close this list")))));
        return box;
      }
      if (rv) box.child(text(rv.text, 12, t[rv.tone]));
      const self = name === SELF;
      // Moddr's own change: who is doing it and where, or why it did not finish.
      const line = self && !rv && own ? selfLine(own.st) : null;
      if (line) {
        box.child(h_flex().gap(0).min_w(0).flex_wrap().text_size(12)
          .child(div().text_color(t[line.tone]).child(line.text))
          .when(Boolean(line.suffix), (el) => el.child(div().text_color(t[line.suffixTone]).child(line.suffix))));
      }
      if (self && ownHeld) {
        box.child(h_flex().pt(2).gap(6).items_center()
          .child(button("moddr-self-go", "Go to the space", () => this.goSelf(ownHeld), { key: "u" })));
        return box;
      }
      if (ask) {
        const q = self
          ? (ask === "update"
            ? "Update Moddr with an agent? Your agent opens in a new space and copies the new files in one at a time. Moddr reloads as they land."
            : `Put back the backup from ${backupWhen(saved[0]?.id)} with an agent? Your agent opens in a new space and copies the files back one at a time. Moddr reloads as they land.`)
          : ask === "update"
            ? `${edits.length ? `Replace your changes to ${edits.length} ${edits.length === 1 ? "file" : "files"}?` : `Update ${name}?`} A backup is kept.`
            : `Put back the backup from ${backupName(saved[0]?.id)}? A backup is kept.`;
        box.child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).text_size(12).text_color(edits.length && ask === "update" && !self ? t.working : t.foreground).child(q))
          .child(button(`moddr-yes-${name}`, ask === "update" ? "Update" : "Restore", (cx) => this.change(cx, name, ask), { key: "y", primary: true }))
          .child(button(`moddr-no-${name}`, "Cancel", () => { this.confirm = null; }, { key: "n" })));
        return box;
      }

      // At most two buttons, the first solid. Every other action is a key, listed under ?.
      const acts = [];
      if (s === "updates") acts.push(["update", self ? "Update with an agent" : "Update", () => this.askUpdate(name), "u"]);
      if (edits.length || s === "unknown") acts.push(["drift", "Discuss drift", (cx) => this.discuss(cx, name), "a"]);
      if (s === "unknown") acts.push(["mark", "Mark installed", (cx) => this.markInstalled(name, cx), "m"]);
      if (s === "untracked") acts.push(["set", "Set source", () => this.startEdit(name), "s"]);
      if (s === "error" || s === "unchecked") acts.push(["check", "Check", (cx) => this.checkOne(name, cx), "enter"]);
      const ver = !e?.installed ? ""
        : c?.latest && c.latest.sha !== e.installed ? `${short(e.installed)} → ${short(c.latest.sha)}`
        : `${short(e.installed)}${c?.latest?.date ? ` · ${ago(c.latest.date)} old` : ""}`;
      const src = e?.source ?? e?.candidate;
      const repo = src && !(e?.source && this.sort === "source") ? `${src.owner}/${src.repo}` : "GitHub";
      // The repo (or "GitHub" when the heading names it) opens the source in the browser, like o.
      const open = src
        ? h_flex().id(`moddr-open-${name}`).flex_none().gap(5).items_center().text_color(t.muted).cursor_pointer()
          .hover((x) => x.text_color(t.foreground)).tooltip(sourceUrl(src)).on_click(() => this.openSource(name))
          .child(repo).child(svg("mods/moddr/external.svg").size(10).text_color(t.dim)).child(div().text_color(t.dim).child("o"))
        : null;
      // While Moddr changes itself, this row's Update and Restore wait, and the row says why.
      const waits = ownHeld && (s === "updates" || saved.length > 0);
      const reason = () => { if (waits) box.child(text(selfBlockReason(ownHeld.pending.action), 12, t.muted)); return box; };
      if (!acts.length && !src && !ver) return reason();
      box.child(h_flex().pt(2).gap(6).items_center()
        .children(acts.slice(0, 2).map(([id, label, on, k], i) => button(`moddr-${id}-${name}`, label, on, { key: k, primary: i === 0, enabled: free && !(ownHeld && id === "update") })))
        .child(h_flex().flex_1().min_w(0).justify_end().gap(10).items_center().text_size(11).font_family(mono)
          .when(Boolean(ver), (el) => el.child(div().min_w(0).truncate().text_color(t.dim).child(ver)))
          .when(Boolean(open), (el) => el.child(open))));
      return reason();
    };

    const row = (name) => {
      const e = ctx.entry(name);
      const s = state(e, ctx.busy.has(name));
      const [label, color] = status(s, e);
      const open = name === sel;
      // Up to date and not tracked rows need no word: their section says it.
      const quiet = this.sort === "state" && (s === "current" || s === "untracked");
      return v_flex()
        .id(`moddr-row-${name}`)
        .flex_none()
        .mx(6)
        .px(10)
        .py(7)
        .rounded(6)
        .when(open, (el) => el.bg(t.selected).pb(10))
        .when(!open, (el) => el.cursor_pointer().hover((x) => x.bg(t.hover)))
        .on_click((_ev, cx) => { if (!this.editing) { this.sel = name; this.confirm = null; this.handle.focus(); cx.notify(); } })
        .child(h_flex().gap(10).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(quiet && !open ? t.muted : t.foreground).child(name))
          .when(!quiet, (el) => el.child(div().flex_none().text_size(12).text_color(color).child(label))))
        .when(open, (el) => el.child(details(name, e, s)));
    };

    // ---- sections ----
    const children = [];
    const index = {};
    for (const g of groups(ctx.names, (n) => ctx.entry(n), this.sort)) {
      const names = g.names;
      const all = g.key === "updates" && this.sort === "state" && this.updatable().names.length >= 2;
      const allFree = free && !ownHeld;
      children.push(h_flex().flex_none().px(16).pt(children.length ? 14 : 10).pb(4).gap(6).items_center()
        .child(div().text_size(11).font_semibold().text_color(t.muted).child(g.title))
        .child(div().text_size(11).text_color(t.dim).child(String(names.length)))
        .when(all, (el) => el.child(div().flex_1()).child(h_flex().id("moddr-update-all").flex_none().gap(5).items_center().text_size(11)
          .text_color(allFree ? t.muted : t.dim)
          .when(allFree, (x) => x.cursor_pointer().hover((y) => y.text_color(t.foreground)).on_click((_e, cx) => { this.askUpdateAll(); cx.notify(); }))
          .child("Update all").child(keyHint("U")))));
      // The first row of a section scrolls to its heading, so the heading stays in view.
      names.forEach((n, i) => { index[n] = i === 0 ? children.length - 1 : children.length; children.push(row(n)); });
    }
    children.push(div().flex_none().h(8));
    this.rowIndex = (n) => index[n] ?? 0;

    // ---- source editor ----
    const editor = this.editing
      ? v_flex().flex_none().mx(12).mt(10).p(10).gap(6).rounded(6).bg(t.raised).border(1).border_color(t.border)
          .child(text(`Source of ${this.editing}`, 12, t.foreground))
          .child(h_flex().h(28).px(8).rounded(4).border(1).border_color(t.input).bg(t.background).items_center()
            .child(Input.new(this.input).flex_1().h_full().text_size(12.5).text_color(t.foreground)))
          .child(text(this.resolving ? "Looking it up on GitHub…" : this.editError ?? "A GitHub folder that holds the mod, or its share. enter saves, escape cancels.",
            11.5, this.resolving ? t.accent : this.editError ? t.blocked : t.dim))
      : null;

    // ---- header ----
    const when = lastAt ? `checked ${ago(lastAt)} ago`.replace("now ago", "just now") : "not checked yet";
    const sub = busy
      ? div().text_color(t.accent).child(ctx.phase === "finding" ? "Finding sources…" : "Checking…")
      : h_flex().gap(6)
        .when(updates > 0, (el) => el.child(div().text_color(t.done).child(`${updates} with ${updates === 1 ? "an update" : "updates"}`)).child(div().text_color(t.dim).child("·")))
        .child(div().text_color(t.dim).child(when));
    const header = h_flex().flex_none().h(52).px(16).gap(10).items_center().border_b(1).border_color(t.border)
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().font_semibold().text_size(14).child("Mods"))
        .child(div().text_size(11.5).child(sub)))
      .child(h_flex().id("moddr-refresh").flex_none().gap(6).items_center().text_size(12)
        .text_color(busy ? t.accent : held ? t.dim : t.muted)
        .when(!busy && !held && ctx.names.length > 0, (el) => el.cursor_pointer().hover((x) => x.text_color(t.foreground)).on_click((_e, cx) => { this.refresh(cx); cx.notify(); }))
        .child(busy ? div().frames(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], 90) : svg("mods/moddr/refresh.svg").size(13).text_color(t.muted))
        .when(!busy, (el) => el.child("Refresh").child(keyHint("ctrl-r"))));

    // ---- banners ----
    const runError = !busy ? ctx.data.lastRun?.error : null;
    const banner = (msg, color) => h_flex().flex_none().mx(12).mt(10).px(10).py(7).gap(8).items_start().rounded(6).bg(t.raised)
      .child(div().flex_none().mt(5).size(6).rounded(3).bg(color))
      .child(div().flex_1().text_size(11.5).text_color(t.muted).child(msg));

    // ---- update all: the question, then progress, then what happened ----
    const list = (ns) => ns.length > 3 ? `${ns.slice(0, 3).join(", ")} and ${ns.length - 3} more` : ns.join(", ");
    const ask = this.confirm?.kind === "all" ? this.confirm : null;
    const bv = ask ? null : bannerView(w);
    const allBox = ask
      ? v_flex().flex_none().mx(12).mt(10).p(10).gap(6).rounded(6).bg(t.raised).border(1).border_color(t.border)
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).text_size(12).text_color(t.foreground).child(`Update ${ask.names.length} mods: ${list(ask.names)}? A backup of each is kept.`))
          .child(button("moddr-all-yes", "Update all", (cx) => this.updateAll(cx, ask.names), { key: "y", primary: true }))
          .child(button("moddr-all-no", "Cancel", () => { this.confirm = null; }, { key: "n" })))
        .when(ask.skipped.length > 0, (el) => el.child(text(`Leaves ${list(ask.skipped)}: changed here. a on a mod talks its changes through with an agent.`, 11.5, t.working)))
        .when(state(ctx.entry(SELF)) === "updates", (el) => el.child(text("Leaves moddr: it updates through an agent. u on its row starts it.", 11.5, t.muted)))
      : bv?.spin
        ? h_flex().flex_none().mx(12).mt(10).px(10).py(7).gap(8).items_center().rounded(6).bg(t.raised).text_size(12).text_color(t.accent)
          .child(div().frames(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], 90))
          .child(h_flex().flex_1().min_w(0).gap(4).child(bv.text).when(bv.close, (el) => el.child(div().text_color(t.dim).child("· you can close this list"))))
        : bv?.done
          ? h_flex().flex_none().mx(12).mt(10).px(10).py(7).gap(8).items_center().rounded(6).bg(t.raised).text_size(11.5)
            .child(div().flex_none().size(6).rounded(3).bg(t[bv.tone]))
            .child(div().flex_1().min_w(0).text_color(t.muted).child(bv.text))
            .child(div().id("moddr-all-done").flex_none().text_color(t.dim).cursor_pointer().hover((x) => x.text_color(t.foreground))
              .on_click((_e, cx) => { setShared(WORK, null); cx.notify(); }).child("✕"))
          : null;

    // ---- footer ----
    const hint = ([k, what]) => h_flex().flex_none().gap(5).child(div().text_color(t.accent).child(k)).child(div().text_color(t.dim).child(what));
    const core = [["j/k", "move"], ["o", "open source"], ["] / [", this.sort === "source" ? "by state" : "by source"], ["?", "keys"]];
    const keyList = h_flex().flex_none().flex_wrap().px(12).py(8).gap_x(16).gap_y(4).bg(t.raised).border_t(1).border_color(t.border).text_size(11)
      .children(KEYS.map(hint));
    const footer = h_flex().flex_none().h(28).px(12).gap(12).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
      .child(h_flex().flex_1().min_w(0).gap(14).items_center().overflow_hidden().children(this.help ? [] : core.map(hint)))
      .child(div().flex_none().child(`${every ? `every ${every}h` : "manual"} · ${ctx.auth()}`));

    return v_flex()
      .id("moddr")
      .track_focus(this.handle)
      .on_key_down((ev, cx) => this.onKey(ev, cx))
      .size_full()
      .bg(t.popover)
      .text_color(t.foreground)
      .child(header)
      .when(Boolean(ctx.error), (el) => el.child(banner(ctx.error, t.blocked)))
      .when(Boolean(runError), (el) => el.child(banner(runError, t.working)))
      .when(Boolean(editor), (el) => el.child(editor))
      .when(Boolean(allBox), (el) => el.child(allBox))
      .child(ctx.names.length
        ? v_flex().id("moddr-rows").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).children(children)
        : v_flex().flex_1().items_center().justify_center().text_size(12).text_color(t.dim).child("No mods of your own in the mods folder."))
      .when(this.help, (el) => el.child(keyList))
      .child(footer);
  }
}
