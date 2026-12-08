// Wayfindr: one Profile's Boards, Tasks and Pull Requests. ctrl-shift-j opens it as a full-window dialog, its own
// tab or a pane in the current tab, as Settings say (kit/open-as.js, openpane.js, #60). An optional hidden
// "wayfindr" layout block is the keeper: it does the model work while nothing is open (open.js's lease).
// Keys as CodeyPacker's mods and Dockr have them (keys.js): j/k move, enter opens, q closes a layer, ? lists
// every key, and a legend shows the few that apply now.
// Board data comes from the cache at once, then refreshes in the background on show and every
// 30 minutes while shown (D25).
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, TextView, InputState, Input, TextareaState, Textarea, Popup, Scrollbar, ScrollHandle } from "gpui-base";
import * as fs from "fs/promises";
import { run, exec, layout, props, panes, focused, closeOverlay, shared, setShared, theme, settings, home, appHome, readTextFile, writeTextFile, nextCommand, notify, spaces, agents, machines, pickFolder, checking, window as herdrWindow } from "herdr";
import { parseConfig, defaultRunner, validWatchName, watchNameHint, MAX_WATCH } from "./config.js";
import { parseWranglr } from "./wranglr.js";
import { createRunner, hostPlatform } from "./runner.js";
import { loadBoard, loadTicket, loadPullRequests, loadPullRequestDetail, loadLocalPrDiff, signInStates, discoverBoards, discoverRepos, loadImages, IMAGE_MD, existingWorktrees, makeLaunchWorktrees, readOrigins, originsToRead, makeReviewWorktree, listClones, cloneOrigin, loadReviewInfo, localPath, moveTicket, updateTicket, commentOnTicket, postPrReview, replyToPrThread, pruneImages, boardStatuses, providerFor, taskWorktrees, renameProfileData, recentLoaded } from "./flow.js";
import * as edits from "./settings.js";
import { DEFAULT_LAUNCH, DEFAULT_REVIEW, reviewersOf, localAgentArgv, resolveTemplate, agentArgv, launchPrompt, reviewPrompt, ticketFolder, ticketPrefix, reviewFolder, slug, repoName, spaceTarget, launchSpaceName, reviewSpaceName, reviewPaneSpot, taskPaneSpot, diffPaneName, newModPane, handoffText, parseHandoff, handoffOf, handoffFile } from "./launch.js";
import { shellInvocation } from "./command.js";
import { sameRepo, scanRoots } from "./clones.js";
import { diffRows, longestLine, loadBranchDiff, firstWorktree, branchScope } from "./prdiff.js";
import { groupFiles, viewedKey, applyViewed, threadsOn, unplacedThreads, barePath } from "./prfiles.js";
import { COMMENTS_DIR, parseComments, commentsOn, coveredRows, openAt, extendOpen, saveComment, removeComment, linesOf, rowOf, verdictsFor, verdictLabel, canPost, toReview, confirmText } from "./prcomments.js";
import { newItems, toastsFor, fetchPrList, startPrFetch } from "./background.js";
import { byColumn, byRepo, initials, trackColumns, can, repoFilter, moveTarget, NO_COLUMN } from "./providers/contract.js";
import { panesFile, parsePanes, serializePanes, addPane, prunePanes, tabIdsOf, recordedPanes, remakePlan } from "./panes.js";
import { cacheFile, parseCache, serializeCache, cachedBoard, withBoard, cachedPrs, withPrs, prsKey, formatAge, due, POLL_MS, cachedOpened, withOpened, prunedOpened, withPaneOpened, mergeOpened } from "./cache.js";
import { PR_CACHE_DIR, prCacheFile, parsePrCache, serializePrCache, detailStale, prunePrKeys, listedPrs } from "./prcache.js";
import { keyAction, keyHints, coreHints, RESERVED } from "./keys.js";
import { reviewWaiting, nextWaiting, reviewShare, reviewLabel, sharedCount, REVIEW_KEY } from "./review.js";
import { TASKS_DIR, INBOX_DIR, REQUEST_TTL_MS, PHASES, PHASE_LABELS, taskKey, taskFile, parseTask, serializeTask, newTask, deriveTasks, overlayLine, cardLines, replyPlan, answerTask, needsYou, orderForInbox,
  resolveTask, spaceForCwd, spaceFolders, addFolders, pathKey, applyRequest, requestError, phasesOf, nextPhase, canKickback, advanceTask, kickbackTask, since, prForTask, hasHistory,
  orderFindings, findingId, kickbackLines, canDiff, canTour, canReviewBoard, tourFor, tourTab, TOURIST_INSTALL, reviewerTab, openReviewerTabs, reviewerPrompt, recordReviewRun,
  boardBehind, boardKickback, seeColumn, moveAsk, answerMove, columnName, unknownColumns, prSignal, prStep, tasksForView, launchWorktrees, handoffShape } from "./tasks.js";
import { assignLetters, letterBadge, navigateByLetter } from "./kit/letters.js";
import { legend } from "./kit/legend.js";
import { launch, toggleDialog, dialogClosed, closeTab, opensAsTab, onOpenAsChange, OPEN_AS } from "./kit/open-as.js";
import { opensAsPane, setOpensAsPane, dialogOpen, togglePane, closePane, paneIn } from "./openpane.js";
import { MOD, LEASE, FULL, DIALOG, UI_ROLES, COPIES, COPY_WINDOW_MS, roleOf, leaseStep, leaseOnClose, howOf, closeAction, wakeKeeper } from "./open.js";

/** How Wayfindr opens: a tab, or a dialog that fills the window (kit/open-as.js, #60). */
const HOW = howOf(toggleDialog);
// A toast's click (mod.open) opens a new copy: the view it lands on waits here for that copy's first show.
const PENDING = "wayfindr.pendingView";
// Esc while something is open in the dialog: bound in this key context to the mod's own action, as Brunr does.
const STEP_BACK = "WayfindrStepBack", BACK_ACTION = "wayfindr-back";
// A toast's click opens Wayfindr as the key does (D7).
const OPEN_ACTION = { name: "mod.open", args: { name: MOD } };

const VIEW_KEY = "wayfindr.view.v1";
const COLUMN_W = 280, PANEL_W = 460;
const IMAGE_DIR = "data/wayfindr-images"; // under Herdr's home: image() reads from there
const SITE = { github: "GitHub", azure: "Azure", clickup: "ClickUp" }; // for the Board's "View in …" link
const FILE_STATUS = { added: "A", modified: "M", deleted: "D", renamed: "R" };
// The Pull Request overlay's width as a fraction of Wayfindr's: 60% to start, dragged by its left edge.
const PR_W_KEY = "wayfindr.prWidth", PR_W_DEFAULT = 0.6, PR_W_MIN = 0.3, PR_W_MAX = 0.95;
// The overlay's file rail (#24): 210 px to start, dragged by its right edge.
// The overlay fullscreen (#29): "1" or "0" in Herdr's shared state (load/save), off by default.
const PR_FULL_KEY = "wayfindr.prFull";
const PR_RAIL_KEY = "wayfindr.prRail", PR_RAIL_DEFAULT = 210, PR_RAIL_MIN = 140, PR_RAIL_MAX = 560;
// Viewed marks, one file per Pull Request: { head, files: { [path]: true } }, under Herdr's home.
const VIEWED_DIR = "data/wayfindr/viewed";
const viewedDir = () => `${appHome()}/${VIEWED_DIR}`.replace(/\\/g, "/");
const prCacheDir = () => `${appHome()}/${PR_CACHE_DIR}`.replace(/\\/g, "/"); // the Pull Request detail cache (#31)
// Line comments (#27), one file per Pull Request: [{ id, path, line, side, startLine?, startSide?, text, code }].
// The save path is data/wayfindr/comments/<viewedKey>.json under Herdr's home (COMMENTS_DIR).
const commentsDir = () => `${appHome()}/${COMMENTS_DIR}`.replace(/\\/g, "/");
// Tasks (#55): one file per Task, data/wayfindr/tasks/<key>.json under Herdr's home (tasks.js).
const tasksDir = () => `${appHome()}/${TASKS_DIR}`.replace(/\\/g, "/");
// The CLI's requests (#56 D1): data/wayfindr/tasks/inbox/<ms>-<random>.json, applied and deleted by the copy holding the lease (open.js).
const inboxDir = () => `${appHome()}/${INBOX_DIR}`.replace(/\\/g, "/");
const REQUEST_FILE = /^(\d+)-[A-Za-z0-9]+\.json$/;
const REVIEW_SCREEN = "__review__"; // prShown's value for the Post review screen (#27): not a file, not in the rail order
const DIFF_LINES = 500; // a patch's rows shown before "Show N more lines"
const DIFF_CHAR_W = 7, DIFF_GUTTER = 80; // about one terminal-font character at 11.5 px; number, mark and gaps
const PR_SITE = { github: "GitHub", azure: "Azure DevOps" }; // where API diffs come from
const diffRowsOf = new WeakMap(); // a PrDetail file -> { rows, longest }, so a render doesn't parse again
// A faint background of a theme color (#rrggbb), or none.
const tint = (c) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? `${c}1f` : null);

const configPath = () => `${appHome()}/data/wayfindr.json`;
// Review panes that come back without props (#30): a copy that may be one asks, one copy re-makes them.
const ORPHAN = "wayfindr.orphan", REMAKE = "wayfindr.remake";
// Every copy started without pr or overlay props registers here: { [copy id]: when }. One such copy is the main
// one; a second means a Review pane lost its props. The id is this copy's own (localStorage), so a reload keeps it.
// Wranglr's config: its worktree rule is the default Worktree Placement when Wranglr is set up.
const wranglrPath = () => `${appHome()}/wranglr.json`;

// The example config: the runner line only where the default isn't native (Windows, where commands run in WSL).
const example = () => `{
  "activeProfile": "work",
  "profiles": {
    "work": {${hostPlatform() === "windows" ? '\n      "runner": "wsl:Ubuntu",' : ""}
      "accounts": [{ "id": "gh-work", "provider": "github", "login": "<gh user>" }],
      "repos": [],
      "boards": [{ "id": "team", "account": "gh-work", "ref": { "owner": "<user or org>", "number": 1 } }]
    }
  }
}`;

const stop = (_e, cx) => cx.stop_propagation();
// localStorage holds per-viewer niceties only; it can be missing, so every access is guarded.
// Remembered view state lives in Herdr's shared state: saved across restarts and the same for every
// copy (localStorage is per copy, so a Wayfindr in another space or layout started blank). A value
// only localStorage has is still read.
const load = (k, fallback) => {
  const v = shared(k);
  if (v != null) return v;
  try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; }
};
const save = (k, v) => setShared(k, v);

// A header action as an icon, like Herdr's pane actions. `on` marks the one that is open.
function iconButton(id, icon, t, onClick, { on = false } = {}) {
  return div().id(id).p(4).flex_none().rounded(4).cursor_pointer()
    .text_color(on ? t.foreground : t.dim).when(on, (el) => el.bg(t.hover))
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_mouse_down("left", stop).on_click((_e, cx) => onClick(cx))
    .child(svg(`mods/wayfindr/icons/${icon}.svg`).size(14));
}

// `inert`: under the Pull Request overlay's scrim, which takes the events: no hover or pointer cursor.
function button(id, label, t, onClick, { on = false, inert = false } = {}) {
  return h_flex().id(id).h(26).px(10).flex_none().items_center().rounded(6)
    .text_size(12).text_color(on ? t.foreground : t.muted).bg(on ? t.selected : t.background)
    .when(!inert, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
    .on_mouse_down("left", stop).on_click((_e, cx) => onClick(cx))
    .child(label);
}

// A header chip (Needs you, Review): a dot and text on the color's tint, bordered in it. `onClick(cx)`; `tooltip` optional.
function chip(id, color, text, t, onClick, { tooltip = null } = {}) {
  return h_flex().id(id).h(24).px(10).flex_none().items_center().gap(6).rounded(12)
    .bg(tint(color) ?? t.raised).border_1().border_color(color).text_size(12).text_color(t.foreground).cursor_pointer()
    .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => onClick(cx))
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .child(div().text_color(color).child("●")).child(text);
}

function segmented(id, options, value, t, onPick) {
  return h_flex().id(id).p(2).gap(2).rounded(8).bg(t.chrome).border_1().border_color(t.border).children(options.map(([key, label]) => {
    const on = key === value;
    return h_flex().id(`${id}-${key}`).h(24).px(12).items_center().rounded(6)
      .bg(on ? t.raised : t.chrome).text_size(12).text_color(on ? t.foreground : t.muted).when(on, (el) => el.font_semibold())
      .cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_mouse_down("left", stop).on_click((_e, cx) => onPick(key, cx))
      .child(div().truncate().child(label));
  }));
}

// `disabled`: shown dim, and a click does nothing.
function checkRow(id, on, label, t, onClick, { disabled = false } = {}) {
  return h_flex().id(id).flex_1().min_w(0).h(28).px(8).gap(8).items_center().rounded(6)
    .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => onClick(cx)))
    .child(h_flex().w(14).h(14).flex_none().justify_center().items_center().rounded(3).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.accent : t.background).text_size(10).text_color(t.background).when(on, (el) => el.child("✓")))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(disabled ? t.dim : t.foreground).child(label));
}

// The wrapper keeps the click from reaching the root, whose mouse-down would take the focus back.
const FOLD_PARTS = ["", "boards", "repos", "repos.others", "watch", "watch.others"];
// `invalid`: the border says the text can't be used (patterns 3.7).
const field = (state, t, w = 260, { invalid = false } = {}) => div().on_mouse_down("left", stop)
  .child(Input.new(state).w(w).h(28).px(8).items_center().rounded(6).border(1).border_color(invalid ? t.blocked : t.input).bg(t.background).text_size(12).text_color(t.foreground));

// Markdown link text: brackets would end the link early.
const linkText = (s) => String(s ?? "").replace(/([[\]\\])/g, "\\$1");
// Only web and mail links are links (security F3). Others show as plain text. `<`, `>` and whitespace
// would end the `<…>` destination early, so they are percent-encoded.
const SAFE_URL = /^(https?:\/\/|mailto:)/i;
const linkUrl = (url) => String(url).replace(/[<>\s]/g, (c) => encodeURIComponent(c));
const link = (label, url) => url && SAFE_URL.test(String(url)) ? `[${linkText(label)}](<${linkUrl(url)}>)` : linkText(label);

// A Task's agent line (D7, #55): a dot in the agent's color, then what it is doing.
const toneColor = (tone, t) => tone === "blocked" ? t.blocked : tone === "done" ? t.done : tone === "working" ? t.accent : t.muted;
// The card's question preview (#59): the first 3 lines, at most 200 characters, with an ellipsis when cut.
function questionPreview(text) {
  const lines = String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const head = lines.slice(0, 3).join("\n"), cut = lines.length > 3 || head.length > 200;
  return cut ? `${head.slice(0, 200).trimEnd()}…` : head;
}

function taskLine(task, t) {
  const o = overlayLine(task, Date.now());
  return h_flex().gap(6).items_center().text_size(11)
    .child(div().flex_none().text_color(toneColor(o.tone, t)).child("●"))
    .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(o.text));
}

// `cursor`: the card the arrow keys are on (#20). `task`: the Ticket's Task, shown as its agent line (#55).
function card(tk, t, selected, onClick, cursor = false, task = null) {
  return v_flex().id(`wf-card-${tk.key}`).gap(6).p(10).rounded(8).bg(cursor ? t.hover : t.surface).border_1().border_color(selected ? t.accent : cursor ? t.foreground : t.border)
    .cursor_pointer().hover((s) => s.border_color(selected ? t.accent : t.input))
    .on_mouse_down("left", stop).on_click((_e, cx) => onClick(cx))
    .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim)
      .child(div().child(tk.id)).child(div().child("·")).child(div().truncate().child(tk.type)))
    .child(div().text_size(13).text_color(t.foreground).child(tk.title))
    .when(Boolean(task), (el) => el.child(taskLine(task, t)))
    .when(Boolean(tk.priority) || tk.assignees.length > 0, (el) => el.child(h_flex().gap(4).items_center()
      .when(Boolean(tk.priority), (r) => r.child(h_flex().h(18).px(6).items_center().rounded(9).bg(t.selected).text_size(11).text_color(t.muted).child(tk.priority)))
      .child(div().flex_1())
      .children(tk.assignees.slice(0, 3).map((a) => h_flex().id(`wf-a-${tk.key}-${a.id}`).w(20).h(20).flex_none().justify_center().items_center()
        .rounded(10).bg(t.raised).border_1().border_color(t.border).text_size(9).font_semibold().text_color(t.muted).child(initials(a.name))))));
}

// With `opened`, the time it was opened (Recent, #101).
const prAge = (pr, opened = false) => opened ? (pr.createdAt ? ` · opened ${formatAge(Date.now() - Date.parse(pr.createdAt))}` : "")
  : pr.updatedAt ? ` · updated ${formatAge(Date.now() - Date.parse(pr.updatedAt))}`
  : pr.createdAt ? ` · opened ${formatAge(Date.now() - Date.parse(pr.createdAt))}` : "";

// A scanned clone as a button label: its full path, then a `worktree` tag when it is a worktree.
function hitLabel(h, t) {
  return h_flex().gap(6).items_center().child(div().child(h.path))
    .when(h.kind === "worktree", (el) => el.child(div().text_size(11).text_color(t.muted).child("worktree")));
}

// The one hit to save without asking: exactly one, and a clone. A worktree never counts as the one.
const soleClone = (hits) => hits.length === 1 && hits[0].kind === "clone" ? hits[0] : null;

// A clone state (cloneState) as a coloured dot, or a spinner while searching.
const STATE_TEXT = { unscanned: "not looked for", searching: "searching…", none: "no clone found", several: "several found", one: "found, not saved" };
const stateColor = (status, t) => status === "found" ? t.done : status === "unscanned" ? t.dim : status === "none" ? t.blocked : t.working;
function stateMark(status, t) {
  if (status === "searching") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
  return div().w(8).h(8).flex_none().rounded(4).bg(stateColor(status, t));
}

// A Pull Request's checks (#26): a mark and a colour per state, and the header badge's text.
const CHECK_MARK = { fail: "✗", pending: "●", pass: "✓", skipped: "–" };
const checkColor = (state, t) => state === "fail" ? t.blocked : state === "pending" ? t.working : state === "pass" ? t.done : t.dim;
const CHECK_ORDER = { fail: 0, pending: 1, pass: 2, skipped: 3 };
function checksBadge(checks) {
  const n = (s) => (checks?.list ?? []).filter((c) => c.state === s).length;
  if (n("fail")) return { state: "fail", text: `✗ ${n("fail")} failing` };
  if (n("pending")) return { state: "pending", text: `● ${n("pending")} running` };
  if (n("pass")) return { state: "pass", text: `✓ ${n("pass")} passed` };
  return null;
}

// Where a Repo's worktrees go, as the Launch card says it. wr: Wranglr's parsed config, or null.
// A path's last part, for Add repo's list (#59 D4).
const baseOf = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const placementText = (w, wr) => w === "wranglr" ? (wr ? `Wranglr's rule (${wr.worktrees})` : "Herdr's worktrees folder (Wranglr isn't set up)")
  : w === "herdr" ? "Herdr's worktrees folder" : w === "beside" ? "beside the clone" : w;

// Several clones of the Pull Request's repo: one button per clone, then Cancel. `review` as in prRow.
function cloneChooser(id, review, t, inert = false) {
  return v_flex().id(id).gap(4).items_start()
    .child(div().text_size(11).text_color(t.dim).child("Several clones found. Review in:"))
    .children(review.state.hits.map((h, i) => button(`${id}-${i}`, hitLabel(h, t), t, (cx) => review.choose(h.path, cx), { inert })))
    .child(button(`${id}-cancel`, "Cancel", t, (cx) => review.cancel(cx), { inert }));
}

// `review`: { state, start, choose, cancel } from reviewActions.
// `select`: { selected, onClick, inert }, the row opens the Pull Request panel; inert while the overlay's
// scrim covers the list (hit testing has no occlusion, so the row's hover is left off instead).
// `badge`: the row's letter (D7), drawn before its title while Wayfindr holds the keyboard, else null.
// `frame` draws the row as one of a repo group's flat rows (the list scrolls to a row only when it is a direct
// child): its sides, and the bottom with its corners on the group's last row.
// `waiting`: the Review chip counts the row (#103): a dot before its first text.
function prRow(pr, t, review = null, select = null, badge = null, frame = null, waiting = false) {
  const inert = Boolean(select?.inert);
  return h_flex().id(`wf-pr-${pr.key}`).gap(12).px(12).py(8).items_center().border_t(1).border_color(t.border)
    .when(Boolean(frame), (el) => el.bg(t.surface).border_l(1).border_r(1).when(Boolean(frame.last), (x) => x.border_b(1).rounded_b(8)))
    .when(Boolean(select?.selected), (el) => el.bg(t.selected))
    .when(Boolean(select) && !inert, (el) => el.cursor_pointer()
      .hover((s) => s.bg(select.selected ? t.selected : t.hover))
      .on_mouse_down("left", stop).on_click((_e, cx) => select.onClick(cx)))
    .when(Boolean(badge), (el) => el.child(badge))
    .child(v_flex().flex_1().min_w(0).gap(4)
      .child(h_flex().gap(8).items_center().min_w(0)
        .when(waiting, (el) => el.child(div().size(6).rounded(3).flex_none().bg(t.accent)))
        .when(pr.checks != null && pr.checks !== "none" && pr.checks in CHECK_MARK, (el) => el.child(div().flex_none().text_size(11).text_color(checkColor(pr.checks, t)).child(CHECK_MARK[pr.checks])))
        .when(pr.draft, (el) => el.child(h_flex().h(18).px(6).flex_none().items_center().rounded(9).bg(t.selected).text_size(11).text_color(t.muted).child("Draft")))
        .child(div().min_w(0).truncate().text_size(13).text_color(t.foreground).child(pr.title)))
      .child(div().text_size(11).text_color(t.dim).truncate()
        .child(`${pr.id} · ${pr.author.name}${prAge(pr, Boolean(frame?.opened))}`))
      .when(review?.state?.status === "choose", (el) => el.child(cloneChooser(`wf-pr-choose-${pr.key}`, review, t, inert))))
    .when(Boolean(review?.state?.status === "error"), (el) => el.child(div().max_w(260).flex_none().text_size(11).text_color(t.blocked).child(review.state.error)))
    .when(Boolean(review), (el) => el.child(button(`wf-pr-review-${pr.key}`, review.state?.status === "busy" ? (review.state.message ?? "Starting…") : "Review", t,
      (cx) => review.start(cx), { on: review.state?.status === "busy", inert })))
    .when(Boolean(pr.url), (el) => el.child(div().flex_none().text_size(12).on_mouse_down("left", stop).child(TextView.markdown(`wf-pr-open-${pr.key}`, link("Open in browser", pr.url)))));
}

// Loading placeholders: grey bars in the shape of what's coming, pulsing (native animation, no timer).
const bar = (t, w, h = 10) => div().w(w).h(h).flex_none().rounded(4).bg(t.raised);
const pulse = (el) => el.loop("opacity", { from: 0.45, to: 1, period: 1400 });

function skeletonColumns(t) {
  return pulse(h_flex().id("wf-columns-skeleton").size_full().min_w(0).min_h(0).px(16).pb(16).gap(12).items_start().overflow_hidden()
    .children([3, 2, 4, 1].map((n, i) => v_flex().id(`wf-col-skel-${i}`).w(COLUMN_W).flex_none().rounded(10).bg(t.chrome).border_1().border_color(t.border)
      .child(h_flex().h(36).px(12).gap(8).flex_none().items_center().child(bar(t, 80, 12)).child(bar(t, 14)))
      .child(v_flex().px(8).pb(8).gap(8).children(Array.from({ length: n }, (_, j) =>
        v_flex().gap(8).p(10).rounded(8).bg(t.surface).border_1().border_color(t.border)
          .child(bar(t, 70, 9)).child(bar(t, (i + j) % 2 ? 210 : 230, 12)).child(bar(t, (i + j) % 2 ? 120 : 160, 12))))))));
}

// Both skeletons follow their panel's order below the title.
const skelRow = (t, w) => h_flex().gap(8).items_center().child(div().w(84).flex_none().child(bar(t, 56))).child(bar(t, w));
const skelSection = (t, w) => div().pt(8).child(bar(t, w, 9));
const skelComment = (t) => v_flex().gap(8).p(10).rounded(8).bg(t.surface).border_1().border_color(t.border)
  .child(bar(t, 120, 9)).child(bar(t, 360, 11)).child(bar(t, 240, 11));

// Column, Assignees, Tags, Priority, Parent; Open in browser; Move to; description; Pull requests; Comments.
function skeletonTicket(t) {
  return pulse(v_flex().gap(10)
    .child(v_flex().gap(8).children([90, 140, 70, 40, 180].map((w) => skelRow(t, w))))
    .child(bar(t, 96, 12))
    .child(bar(t, 180, 26))
    .child(skelSection(t, 80))
    .child(v_flex().gap(8).children([380, 400, 340, 360, 300, 390, 220].map((w) => bar(t, w, 11))))
    .child(skelSection(t, 100)).child(bar(t, 240, 11))
    .child(skelSection(t, 110))
    .child(skelComment(t)));
}

// Author, Branch, Reviewers, Opened, Updated; Open in browser; description; files; comments.
function skeletonPr(t) {
  return pulse(v_flex().gap(10)
    .child(v_flex().gap(8).children([110, 200, 160, 80, 80].map((w) => skelRow(t, w))))
    .child(bar(t, 96, 12))
    .child(skelSection(t, 80))
    .child(v_flex().gap(8).children([380, 400, 340, 360, 220].map((w) => bar(t, w, 11))))
    .child(skelSection(t, 60))
    .child(v_flex().gap(6).children([0, 1, 2].map(() => div().w_full().h(22).rounded(4).bg(t.raised))))
    .child(skelSection(t, 110))
    .child(skelComment(t)));
}

export default class Wayfindr extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    // The copy's role, once (open.js, #60). The key (mod.open:wayfindr) opens a tiny overlay, the launcher, that opens
    // Wayfindr as a dialog, a tab or a pane, as Settings say, then closes. Nothing else starts in it.
    this.role = roleOf(props());
    if (this.role === "dialog") cx.bind_keys([{ keystroke: "escape", action: BACK_ACTION, context: STEP_BACK }]);
    if (this.role === "launcher") {
      if (checking()) return;
      try { wakeKeeper({ layout, shared, run }); } catch { /* no layout to read */ } // a hidden keeper block loads only once shown
      if (opensAsPane(MOD) && !dialogOpen(MOD)) { try { togglePane(MOD); } catch { /* no pane to split */ } closeOverlay(props()?.overlay); }
      else launch(MOD, HOW, cx);
      return;
    }
    this.ui = UI_ROLES.includes(this.role); // a dialog, tab or pane: shows Wayfindr and holds the lease
    this.leaseId = `${Date.now()}-${Math.random().toString(36).slice(2)}`; // this copy's id in the lease
    this.ownPane = null; // a tab or pane copy's own pane, learned while it holds the keyboard
    // The dialog fills the window: the setting "Open the dialog in full screen" (FULL), switched with f.
    this.full = this.role === "dialog" && shared(FULL) === true;
    // Keys (keys.js, D9). `kb`: Wayfindr holds the keyboard, asked of the handle at each render.
    this.kb = false;
    this.gone = false; // the keyboard left: a press outside, or a close
    this.help = false; // the "?" list is shown
    this.typed = ""; // letters typed toward a Pull Request row's hint
    this.prCursor = null; // the selected Pull Request row's key (D6)
    // The scroll areas the cursor keys move through, one ScrollHandle per area id, made by the first reveal() of the
    // area (a handler), except wf-prs, made just below. A key
    // that moves a cursor calls reveal() for its area, so the row under it comes on screen (scroll_to_item works
    // on direct children only: the Pull Request list, the file rail and the Findings draw their rows flat).
    this.scrolls = new Map();
    this.scrolls.set("wf-prs", ScrollHandle.new()); // made here: a toast's click reveals its row during a draw (#102)
    this.prLand = null; // { keys, until }: the toasted Pull Requests a toast's click puts the list's cursor on (#102)
    // { key, draws }: the row a landing (a toast's click #102, the chip or n from another view #103) put the
    // cursor on, revealed at this many draws of the list that have its row
    this.prReveal = null;
    this.prRowAt = new Map(); // Pull Request key -> its index among the list's children, from the last draw
    this.railAt = {}; // Pull Request key -> Map of file path (null: Overview) -> its index in the rail
    this.findRowAt = {}; // Task key -> the first Finding row's index in the Task panel's body
    this.moveCursor = 0; // the Move list's highlighted Column
    this.note = null; // { text, until }: shown in the legend's place, as "Copied"
    this.lastView = "board"; // where Settings goes back to
    // A pane copy (#30): Review's pane beside the agent, opened with pane.split props { pr: { account, pr } }.
    // It shows only that Pull Request: no views, no list, no Boards, no toasts.
    const pp = props()?.pr;
    this.paneFor = pp && typeof pp === "object" && typeof pp.account === "string" && pp.pr && typeof pp.pr.key === "string" ? { account: pp.account, pr: pp.pr } : null;
    // A Task's diff pane (#57 D3): pane.split props { task: <key>, diff: "branch" }. The PR pane's view, with a local
    // detail under the key "task:<key>": no account, so no comments and no posting.
    const tp = props()?.task;
    if (!this.paneFor && typeof tp === "string" && tp && props()?.diff === "branch") {
      this.paneFor = { account: null, pr: { key: `task:${tp}`, id: tp, title: "Task diff", repo: "task" }, diff: { task: tp } };
    }
    this.view = ["prs", "tasks", "settings"].includes(load(VIEW_KEY, "board")) ? load(VIEW_KEY, "board") : "board";
    this.state = { status: "loading" };
    this.checks = null;
    this.boards = {}; // board id -> { status: "cached" | "loading" | "ok" | "error", data, at, tried, error }
    this.boardSeq = {}; // board id -> the newest fetch's number: an older result is dropped
    this.movedRecently = {}; // board id -> { key, columnId, status, until }: the last Move, kept through stale reads
    this.hidden = true; // until seen on screen: the first show refreshes
    this.lastRefresh = null;
    this.selected = null; // { boardId, summary }: the Ticket in the detail panel
    this.tickets = {}; // ticket key -> { status, data, error }
    this.images = {}; // image url -> { status, file, error }: saved files stay across reloads
    this.launch = null; // the Launch card: { key, selected: repo ids, cursor, adding, repos: CARD_SH's rows | null, folder, status, error, message, confirm }
    this.origins = {}; // clone path -> origin url ("" none), read once per session for Wranglr's rule (#59 D1)
    this.handoffDue = {}; // Task key -> true: its handoff file is rewritten on the next 2 s pass (#59 D8)
    this.reviews = {}; // pr key -> { status: "busy" | "error" | "choose", message, error, hits }
    this.clones = null; // the clone index, scanned once per session: { status: "loading" | "ok" | "error", list, error, at }
    this.wranglr = null; // Wranglr's worktree rule (parseWranglr), read on reload and before each Launch and Review; null when Wranglr isn't set up
    this.cloneFind = {}; // settings: "<account id>:<repo>" -> { status: "loading" | "none" | "choose" | "error", hits, error }
    this.selectedPr = null; // { account, pr }: the Pull Request in the detail panel
    this.prDetails = {}; // pr key -> { status, data, at, error }: at is when data was fetched (#31)
    this.prCacheText = {}; // pr key -> the cache file's text last read or written, for compare-and-swap (#31)
    this.prAll = {}; // pr key -> { file path -> true }: every diff row shows, not only the first DIFF_LINES
    this.prShown = {}; // pr key -> the shown file's path, or null for the Overview (#24)
    this.prLast = null; // the last opened Pull Request's key: opening another shows its Overview
    this.prViewed = {}; // pr key -> { head, files: { path -> true }, file, text, saving }: the viewed marks (D8)
    this.prThreadsOpen = {}; // pr key -> Set of resolved thread ids drawn open (#25)
    this.railDrag = null; // the rail's edge drag: { x, from, w }
    this.prFull = load(PR_FULL_KEY, "0") === "1"; // the overlay fullscreen (#29)
    // Writing a review (#27).
    this.prComments = {}; // pr key -> { list, file, text, saving }: the line comments saved on this computer
    this.prOpen = {}; // pr key -> the comment box: { path, line, side, startLine?, startSide?, editId? } or { reply: thread id }, or null
    this.prBox = TextareaState.new({ placeholder: "Comment on this line (markdown)", rows: 3 });
    this.prBox.set_auto_grow(3, 10);
    this.prBox.on("focus", () => { this.typing = "pr"; });
    this.prBox.on("blur", () => { if (this.typing === "pr") this.typing = false; });
    this.prBox.on("submit", (_e, cx) => { this.savePrBox(cx); cx.notify(); });
    this.prSummary = TextareaState.new({ placeholder: "Summary (optional)", rows: 3 });
    this.prSummary.set_auto_grow(3, 10);
    this.prSummary.on("focus", () => { this.typing = "summary"; });
    this.prSummary.on("blur", () => { if (this.typing === "summary") this.typing = false; });
    this.prSummary.on("change", (_e, cx) => cx.notify()); // the Post button wakes when a summary is typed
    this.prVerdict = {}; // pr key -> "comment" | "approve" | "changes"
    this.prConfirm = null; // the pr key whose Post waits for Yes
    this.prPosting = null; // { key, status: "busy" | "done" | "error", url, error }
    this.prReplying = null; // { key, id (thread), status: "busy" | "error", error }
    this.editing = null; // the title being edited: { key, input, status, error }
    this.commentBox = TextareaState.new({ placeholder: "Write a comment (markdown)", rows: 3 });
    this.commentBox.set_auto_grow(3, 10);
    // `typing`: which text box has focus ("comment" or "title"), else false.
    this.commentBox.on("focus", () => { this.typing = "comment"; });
    this.commentBox.on("blur", () => { this.typing = false; });
    this.commentDrafts = {}; // ticket key -> the comment box's text, kept while another Ticket is open
    this.draftKey = null; // the Ticket whose draft is in the box
    this.commenting = null; // { key, status, error }
    this.prs = null; // { status, data: loadPullRequests()'s list, at, tried, error }
    this.prsSeq = 0; // the newest list fetch's number: an older one landing later is dropped (#100)
    this.opened = {}; // the Review chip's memory (#103): pr key -> the list row's head when last opened, from the cache
    this.openedSeq = 0; this.openedMarks = new Map(); // key -> the recordOpened() number that last set it (#100)
    this.prsWhole = null; // the last list that landed with no failed Account, or the cached one: the count when all fail (#100)
    this.reviewMemo = null; // { profile, data, opened, w }: reviewNow()'s last answer
    this.found = {}; // settings: account id -> { boards: { status, data, error }, repos: { ... } }
    this.statusLists = {}; // settings: board id -> { status, data, error }
    this.statusOpen = null; // settings: the board id whose statuses are shown
    this.confirm = null; // settings: the remove button waiting for a second click
    this.settingsError = null;
    this.inputs = {
      profile: InputState.new({ placeholder: "new profile name" }),
      gh: InputState.new({ placeholder: "GitHub user name" }),
      ado: InputState.new({ placeholder: "https://dev.azure.com/<org>" }),
      boards: {}, // account id -> InputState: each list's search
      repos: {},
      watch: {}, // account id -> InputState: the Watched repos search, which also takes a typed name (#101)
    };
    this.renaming = null; // { name, input }: the Profile being renamed
    this.signInToasted = new Set(); // account ids already toasted for sign-in this session
    this.lastBackground = null;
    this.pendingView = null; // { view, boardId, prs, until }: where the last toast's click lands; prs: the toasted keys (#102)
    // Tasks (#55). taskList: every Task read from its file or derived since (null until the files are read);
    // taskText: key -> the file's text last read or written, for writeTextFile's compare.
    this.taskList = null;
    this.taskText = {};
    this.taskChain = {}; // key -> the Task's last file write, so writes land in order
    this.draining = false; // an inbox pass is running
    this.taskCursor = null; // the Tasks view's selected Task key
    this.needsFilter = false; // the Tasks view shows only the Tasks that need you (D11)
    // Kickback (#56 D10): the text box `b` opens, for the Task `kicking` names ({ key }), else null.
    this.kicking = null;
    this.kickBox = TextareaState.new({ placeholder: "What to change. Ctrl+Enter sends the Task back to Build.", rows: 3 });
    this.kickBox.set_auto_grow(3, 8);
    this.kickBox.on("focus", () => { this.typing = "kickback"; });
    this.kickBox.on("blur", () => { if (this.typing === "kickback") this.typing = false; });
    this.kickBox.on("submit", (_e, cx) => { this.saveKickback(cx); cx.notify(); }); // ctrl-enter
    // The reply box (#59): Reply… in a Question block opens it for the Task `replying` names ({ key }); the text goes
    // to the agent's terminal with hc send. `replyNote` ({ key, text }) says why a send was refused.
    this.replying = null; this.replyNote = null; this.sending = null;
    this.replyBox = TextareaState.new({ placeholder: "Your answer. Ctrl+Enter sends it to the agent's terminal.", rows: 3 });
    this.replyBox.set_auto_grow(3, 8);
    this.replyBox.on("focus", () => { this.typing = "reply"; });
    this.replyBox.on("blur", () => { if (this.typing === "reply") this.typing = false; });
    this.replyBox.on("submit", (_e, cx) => { this.sendReply(cx); cx.notify(); }); // ctrl-enter
    // The Task panel (#57 D1): open on the Tasks cursor's Task. Its Findings table (D2) has the keys while findFocus;
    // findSel: Task key -> Set of findingId, the selected findings (not stored).
    this.taskPanel = false;
    this.findFocus = false;
    this.findCursor = 0;
    this.findSel = {};
    this.reviewNote = null; // { key, text }: the review keys' note for a Task (#57 D3), until the next review key
    this.reviewConfirm = null; // { key }: "Run the reviewers again?" waits for y (D3)
    // Kanban alignment and Done (#58): the confirms waiting for y or n, answered one at a time, the first shown:
    // [{ id, key, text, detail?, yes(cx), no(cx) }]. Agent move asks join while Wayfindr is open; doneFlow: Task keys whose Done
    // confirms are being worked out (their move ask waits for them).
    this.asks = [];
    this.doneFlow = {};
    if (this.paneFor) return this.initPane(cx);
    this.orphanSeen = null; // the last wayfindr.orphan this copy looked at
    if (this.role === "keeper") { this.registerCopy(); this.lookForOrphans(cx); } // a Review pane that lost its props starts as a keeper
    cx.timer.after(500, (cx) => this.remakeIfAsked(cx));
    // The lease (open.js, D5): a dialog, tab or pane takes it now; the keeper works while it is stale or absent.
    this.holding = this.leaseTick();
    this.takenAt = Date.now(); // the work waits for the Task files read after this (holdsWork)
    this.reload(cx); // reads the Task files and the caches from disk before any work
    if (this.ui && !checking()) { this.handle.focus(); cx.timer.after(600, () => { if (!this.typing) this.handle.focus(); }); }
    // Reads the layout only (due() gates requests), often enough that a show from anywhere is noticed.
    // Redraws on a show, and once a minute while shown (the "Updated" age).
    let drawn = 0;
    cx.timer.every(2_000, (cx) => {
      if (this.paneFor) return; // became a Review pane late (lookForOrphans)
      // The keeper renews its entry in the copies map, so a launcher doesn't wake it again (wakeKeeper).
      if (this.role === "keeper" && this.copyId && Date.now() - (this.copyTouched ?? 0) >= 10_000) { this.copyTouched = Date.now(); this.touchCopies((m) => { m[this.copyId] = Date.now(); }); }
      const was0 = this.holding;
      this.holding = this.leaseTick();
      if (this.holding && !was0) this.takeWork(cx);
      if (this.holdsWork()) { this.deriveTick(cx); this.alignTick(cx); this.drainInbox(cx); this.handoffTick(cx); }
      else if (!this.holding && this.ui) this.readTasksAgain(cx); // another copy holds the lease: show what it writes
      const was = this.hidden;
      this.remakeIfAsked(cx);
      if (this.watch(cx) && (was || Date.now() - drawn >= 60_000)) { drawn = Date.now(); cx.notify(); }
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand()).replace(/^wayfindr\./, "");
        if (this.role === "keeper" && c !== "refresh") continue; // the keeper takes no keyboard and shows nothing
        if (c === "focus") { this.gone = false; this.handle.focus(); }
        else if (c === "close") this.closeCommand(cx);
        else if (c === "refresh") { if (this.paneFor) { if (this.profile) this.fetchPr(cx, { force: true }); } else this.reload(cx); }
        else if (c === "profile") { if (!this.paneFor) await this.nextProfile(cx); }
        else if (c === "nextReview") { if (!this.paneFor) this.nextReviewCommand(cx); }
        cx.notify();
      }
    });
    cx.timer.every(60_000, (cx) => this.backgroundTick(cx));
  }

  // One step of the lease (open.js): renews or takes it for a UI copy. True when this copy does the model work.
  leaseTick() {
    if (this.paneFor || checking()) return false;
    const step = leaseStep({ role: this.role, lease: shared(LEASE), copy: this.leaseId, now: Date.now() });
    if (step.write) setShared(LEASE, step.write);
    return step.holds;
  }

  // The model work runs here now (D5): Tasks, the inbox, alignment, handoffs, notifications and polling. Not before
  // the Task files were read from disk after the lease was taken.
  holdsWork() { return !this.paneFor && Boolean(this.holding) && (this.tasksReadAt ?? 0) >= (this.takenAt ?? 0); }

  // Taking the work (D5): from disk first, so nothing is written from stale memory. The keeper reads everything again.
  takeWork(cx) {
    this.takenAt = Date.now();
    if (this.role === "keeper") this.reload(cx);
    else cx.spawn(async (cx) => { await this.reloadModel(); cx.notify(); });
  }

  // A UI copy taking the lease from another: the Task files and the Board and PR caches from disk (D5).
  async reloadModel() {
    await this.loadTasks();
    const p = this.profile;
    if (!p) return;
    let text = null;
    try { text = await readTextFile(cacheFile(appHome(), p.name)); } catch { /* no cache */ }
    const cache = parseCache(text);
    for (const b of p.boards) {
      const c = cachedBoard(cache, b), e = this.boards[b.id];
      if (c && e?.status !== "loading" && (!e?.at || c.at > e.at)) this.boards[b.id] = { ...(e ?? {}), status: e?.status === "ok" ? "ok" : "cached", ...c };
    }
    const cp = cachedPrs(cache, prsKey(p.accounts));
    if (cp && this.prs?.status !== "loading" && (!this.prs?.at || cp.at > this.prs.at)) {
      // A state a Settings save marked "cached" mid-fetch keeps `landed`, the next fetch's baseline: the cache is now it (#100).
      this.prs = { ...(this.prs ?? {}), status: this.prs?.status === "ok" ? "ok" : "cached", ...cp, ...(this.prs && "landed" in this.prs ? { landed: cp.data } : {}) };
      this.prsWhole = cp.data;
    }
    this.opened = cachedOpened(cache);
    this.publishReview();
  }

  // A UI copy without the lease reads the Task files again on the 2 s pass, so it shows what the holder writes.
  readTasksAgain(cx) {
    if (this.readingTasks || this.taskList == null) return;
    this.readingTasks = true;
    cx.spawn(async (cx) => { try { await this.loadTasks(); } finally { this.readingTasks = false; } if (!this.hidden) cx.notify(); });
  }

  // The app calls this when the copy goes: the dialog is gone, and the lease is left for the keeper (D5).
  close() {
    if (!this.ui) return;
    if (this.role === "dialog") dialogClosed(MOD);
    if (leaseOnClose(shared(LEASE), this.leaseId) === null) setShared(LEASE, null);
  }

  // The pane copy (#30): the config (runner, templates), then the Pull Request. refresh reloads the PR; focus
  // focuses; close and profile do nothing here (Herdr's pane header closes the pane).
  initPane(cx, { loop = true } = {}) {
    this.hidden = false;
    this.selectedPr = this.paneFor; this.prLast = this.paneFor.pr.key; this.prShown[this.paneFor.pr.key] = null;
    this.reload(cx);
    if (this.paneFor.diff) { // the diff pane (#57 D3): now, on r, and every 30 s while it has the keyboard
      this.fetchDiff(cx);
      cx.timer.every(30_000, (cx) => { if (this.handle.is_focused() && !this.gone) this.fetchDiff(cx); });
    }
    if (!loop) return; // the main loop above already handles a copy that became a pane late
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand()).replace(/^wayfindr\./, "");
        if (c === "focus") { this.gone = false; this.handle.focus(); }
        else if (c === "refresh" && (this.profile || this.paneFor.diff)) this.fetchPr(cx, { force: true }); // Refresh always refetches (#31)
        cx.notify();
      }
    });
  }

  // The exception to "never while hidden": every notifications.minutes, shown or hidden, the Pull Requests
  // and every followed Board refresh so their diffs can toast. Skipped when a foreground refresh ran
  // within the window, so a shown Wayfindr doesn't fetch twice.
  backgroundTick(cx) {
    if (!this.holdsWork() || this.state.status !== "ok" || !this.profile.notifications.enabled) return;
    const span = this.profile.notifications.minutes * 60000, now = Date.now();
    if (now - (this.lastBackground ?? 0) < span) return;
    if (this.lastRefresh != null && now - this.lastRefresh < span) return;
    this.lastBackground = now;
    this.checkSignIn(cx, { toast: true });
    this.fetchPrs(cx);
    for (const b of this.profile.boards) this.fetchBoard(b, cx);
  }

  // Toasts unless Wayfindr is shown on the toast's own view. A click shows Wayfindr and lands on pendingView.
  // `prs`: the Pull Request keys this pass toasted, in post order; the click puts the cursor on the first still listed (#102).
  announce(toasts, cx) {
    if (!this.holdsWork()) return; // only the copy doing the model work toasts (D5)
    const shown = toasts.length ? this.shownNow() : false, prs = [];
    for (const x of toasts) {
      if (shown && ((x.view === "prs" && this.view === "prs") || (x.view === "board" && this.view === "board" && this.board?.id === x.boardId))) continue;
      notify({ title: x.title, body: x.body, level: "info", icon: "mods/wayfindr/wayfindr.svg", timeout: 12000, action: OPEN_ACTION });
      prs.push(...(x.prs ?? []));
      this.pendingView = { view: x.view, boardId: x.boardId, prs, until: Date.now() + 120000 };
      setShared(PENDING, this.pendingView); // the copy the click opens lands there too
    }
  }

  // Esc and q at the top layer, and the header's close button (D4): the dialog closes; q and the button close a tab
  // or pane (ctrl-x too, doKey); esc there does nothing.
  closeTop(cx, { esc = false } = {}) {
    const a = closeAction(this.role, { esc });
    if (!a) return;
    this.help = false; this.typed = "";
    if (a === "dismiss") this.dismiss();
    else if (a === "closeTab") this.closeOwnTab();
    else if (a === "closePane") this.closeOwnPane();
  }

  // Closes the dialog copy. A tab or pane copy has nothing to dismiss.
  dismiss() {
    const overlay = props()?.overlay;
    if (this.role === "dialog" && overlay !== undefined) closeOverlay(overlay);
  }

  // Going to a space (o, Launch, Review, d, t; D7): a dialog closes, a tab or pane stays open.
  leaveForSpace() {
    this.help = false; this.typed = "";
    this.dismiss();
  }

  // wayfindr.close (ctrl-shift-j while Wayfindr has the keyboard, and the palette): the dialog closes; a tab or pane
  // gives the keyboard back to where it came from, as the key does in Brunr.
  closeCommand(cx) {
    if (this.role === "dialog") return this.dismiss();
    const f = focused(), own = this.ownPaneInfo();
    if (!f || !own || own.tab !== f.tab) return; // not the one in front
    if (this.role === "tab") {
      const back = shared(`${MOD}.back`); // kit/open-as.js's: the tab you came from
      if (back && typeof back.tab === "string" && back.tab !== own.tab && spaces().some((x) => x.id === back.space && x.tabs.some((t) => t.id === back.tab))) {
        if (f.space !== back.space) run("space.select", { id: back.space });
        run("tab.select", { id: back.tab });
      }
    } else if (this.role === "pane") {
      const back = shared(`${MOD}.pane-back`); // openpane.js's: the pane you came from
      if (typeof back === "string" && back !== own.pane && panes().some((x) => x.pane === back)) run("pane.focus", { pane: back });
    }
  }

  // A tab or pane copy's own pane, as learned while it held the keyboard, or null.
  ownPaneInfo() { return this.ownPane ? panes().find((p) => p.pane === this.ownPane) ?? null : null; }

  // ctrl-x and q in the tab copy. kit/open-as.js closes the tab named "Wayfindr" (HOW.match); a tab renamed since is
  // closed by its own pane, so an agent's tab is never closed.
  closeOwnTab() {
    const own = this.ownPaneInfo(), named = own && spaces().flatMap((x) => x.tabs).find((t) => t.id === own.tab)?.name === HOW.match;
    if (own && !named) run("tab.close", { id: own.tab, confirmed: true });
    else closeTab(MOD, HOW.match);
  }

  // ctrl-x and q in the pane copy. openpane.js closes the first Wayfindr pane in the focused tab; when that is another
  // (a Review or diff pane), this copy closes its own pane instead.
  closeOwnPane() {
    const own = this.ownPaneInfo(), pick = paneIn(panes(), MOD, focused()?.tab);
    if (own && pick && pick.pane !== own.pane) {
      const back = shared(`${MOD}.pane-back`);
      run("pane.close", { pane: own.pane });
      if (typeof back === "string" && back !== own.pane && panes().some((x) => x.pane === back)) run("pane.focus", { pane: back });
    } else closePane(MOD);
  }

  // shift-f (D4): the dialog moves to a pane in the current tab, and a pane back to the dialog. As Brunr's movePane.
  movePane(cx) {
    if (this.role !== "dialog" && this.role !== "pane") return this.flash("Wayfindr is open as a tab. Change how it opens in Settings.", cx);
    try {
      if (this.role === "dialog") {
        // The pane opens first: closing the dialog ends this copy.
        togglePane(MOD);
        this.dismiss();
      } else Promise.resolve(HOW.dialog()).finally(() => this.closeOwnPane());
    } catch { this.flash("There is no pane to split here.", cx); }
  }

  // f in the dialog (D4): the box fills the window, or not. Remembered as the setting "Open the dialog in full screen".
  toggleFill() {
    if (this.role !== "dialog") return;
    this.full = !this.full;
    setShared(FULL, this.full);
  }

  // Whether Wayfindr is on screen (D7): the dialog while it exists; a tab or pane copy while its pane is in the focused
  // tab; a Review or diff pane always; the keeper never.
  shownNow() {
    if (this.paneFor || this.role === "dialog") return true;
    if (this.role !== "tab" && this.role !== "pane") return false;
    const tab = focused()?.tab;
    if (!tab) return false;
    const own = this.ownPaneInfo();
    return own ? own.tab === tab : panes().some((p) => p.mod === MOD && p.tab === tab);
  }

  // Refreshes on show and every POLL_MS while shown. Never while hidden (D25), except backgroundTick. True when shown.
  watch(cx) {
    if (!this.shownNow()) { this.hidden = true; return false; }
    const showing = this.hidden;
    this.hidden = false;
    // A toast's view (announce): this copy's own, or the one a toast's click opened this copy for (PENDING).
    if (showing) this.landPending = true;
    if (this.landPending && this.profile) {
      this.landPending = false;
      const pv = this.pendingView ?? shared(PENDING);
      this.pendingView = null;
      if (shared(PENDING) != null) setShared(PENDING, null);
      if (pv && typeof pv === "object" && pv.until > Date.now()) {
        this.showView(pv.view, cx);
        if (pv.view === "board" && this.profile.boards.some((x) => x.id === pv.boardId)) this.selectBoard(pv.boardId, cx);
        this.prLand = pv.view === "prs" && Array.isArray(pv.prs) && pv.prs.length ? { keys: pv.prs, until: pv.until } : null;
      }
    }
    // The first show refreshes; the polling after it is model work, only in the lease holder (D5).
    if (this.profile && (!this.refreshed || this.holdsWork()) && due(this.lastRefresh, Date.now(), { showing })) this.refresh(cx);
    return true;
  }

  // Sign-in states and the shown view's data: the selected Board (or the CLI checks without one) or the
  // Pull Requests. Plus a Ticket a reload left open.
  refresh(cx) {
    this.lastRefresh = Date.now();
    this.refreshed = true;
    this.checkSignIn(cx);
    if (this.view === "settings") this.loadSettings(cx, true);
    else if (this.view === "prs") this.fetchPrs(cx);
    else if (this.board) this.fetchBoard(this.board, cx);
    else cx.spawn((cx) => this.check(cx));
    if (this.fetchTicketLater) { this.fetchTicketLater = false; this.fetchTicket(cx); }
    if (this.fetchPrLater) { this.fetchPrLater = false; this.fetchPr(cx, { force: true }); } // a reload (Refresh) refetches (#31)
  }

  // What a Provider gets: the runner, fetch, and the Profile's name (Azure keeps an az login per Profile).
  io() { return { run: this.state.runner.run, fetch, now: Date.now, profile: this.profile.name }; }

  get profile() { return this.state.status === "ok" ? this.state.profile : null; }

  // The selected Board's config: the remembered one, else the first.
  get board() {
    const p = this.profile;
    if (!p || p.boards.length === 0) return null;
    const id = load(`wayfindr.board.${p.name}`, null);
    return p.boards.find((b) => b.id === id) ?? p.boards[0];
  }

  mineKey(b) { return `wayfindr.mine.${this.profile.name}.${b.id}`; }

  // The Board's Columns as shown: Tracked Statuses or the Provider's, with the Mine filter.
  columnsOf(b, data) {
    const mine = load(this.mineKey(b), "0") === "1";
    return byColumn(b.trackedStatuses?.length ? trackColumns(data, b.trackedStatuses) : data, { mine });
  }

  // Brings the scroll area's direct child at `index` on screen at the next draw, with the smallest scroll. No-op
  // below 0. Called from handlers only: a ScrollHandle cannot be made during a draw, so an area's handle is made
  // here on its first move (wf-prs's in init) and the draws after attach it (`.when(this.scrolls.has(id), …)`). The
  // list's draw also scrolls wf-prs itself, for a landing (prReveal), through the handle init made.
  reveal(id, index) {
    if (typeof index !== "number" || index < 0) return;
    let h = this.scrolls.get(id);
    if (!h) { h = ScrollHandle.new(); this.scrolls.set(id, h); }
    h.scroll_to_item(index);
  }

  // The Board's cursor keys (#20, keys.js): next/prev in a Column, colPrev/colNext to the next Column with cards,
  // first/last in a Column, open the card. While the detail panel is open it follows the cursor.
  // moveLeft/moveRight move the card under the cursor one Column over (#15). True when the action was used.
  boardAct(action, cx) {
    const b = this.board, data = b && this.boards[b.id]?.data;
    if (this.view !== "board" || !data) return false;
    const cols = this.columnsOf(b, data);
    if (!cols.length) return false;
    let c = this.cursor?.board === b.id ? { ...this.cursor } : null;
    if (c && (action === "moveLeft" || action === "moveRight")) {
      const tk = cols[c.col]?.tickets[c.row], to = cols[c.col + (action === "moveLeft" ? -1 : 1)];
      // GitHub's "No Status" is not a target. The cursor follows the card only when the Move started.
      if (tk && to && to.column.id !== NO_COLUMN && this.canMove(b) && this.moveCard(b, tk, to.column.id, cx)) {
        const now = this.columnsOf(b, this.boards[b.id].data);
        const col = now.findIndex((x) => x.tickets.some((y) => y.key === tk.key));
        if (col >= 0) { this.cursor = { board: b.id, col, row: now[col].tickets.findIndex((y) => y.key === tk.key) }; this.revealCard(now, this.cursor); }
      }
      return true;
    }
    if (!c) {
      if (action === "moveLeft" || action === "moveRight") return false;
      const first = Math.max(0, cols.findIndex((x) => x.tickets.length));
      c = { board: b.id, col: first, row: 0 };
    } else if (action === "colPrev" || action === "colNext") {
      const step = action === "colPrev" ? -1 : 1;
      let i = c.col + step;
      while (i >= 0 && i < cols.length && !cols[i].tickets.length) i += step;
      if (i < 0 || i >= cols.length) return true;
      c.col = i; c.row = Math.min(c.row, cols[i].tickets.length - 1);
    } else if (action === "prev") c.row = Math.max(0, c.row - 1);
    else if (action === "next") c.row = Math.min(cols[c.col].tickets.length - 1, c.row + 1);
    else if (action === "first") c.row = 0;
    else if (action === "last") c.row = Math.max(0, cols[c.col].tickets.length - 1);
    else if (action !== "open") return false;
    c.col = Math.min(c.col, cols.length - 1);
    c.row = Math.max(0, Math.min(c.row, cols[c.col].tickets.length - 1));
    this.cursor = c;
    this.revealCard(cols, c);
    const tk = cols[c.col].tickets[c.row];
    if (tk && (action === "open" || this.selected)) this.openTicket(b, tk, cx);
    return true;
  }

  // Scrolls the Board so the card under the cursor shows: its Column across, the card down its Column.
  revealCard(cols, c) {
    if (!c || !cols[c.col]) return;
    this.reveal("wf-columns", c.col);
    this.reveal(`wf-col-body-${cols[c.col].column.id}`, c.row);
  }

  // The card under the Board's cursor (the open one while the detail panel shows): { b, tk } or null.
  cursorCard() {
    const b = this.board, data = b && this.boards[b.id]?.data;
    if (!data) return null;
    if (this.selected?.boardId === b.id) return { b, tk: this.selected.summary };
    const c = this.cursor?.board === b.id ? this.cursor : null;
    const tk = c ? this.columnsOf(b, data)[c.col]?.tickets[c.row] : null;
    return tk ? { b, tk } : null;
  }

  // Wranglr's worktree rule from its config file; null when Wranglr isn't set up or the file isn't readable.
  async readWranglr() {
    let text = null;
    try { text = await readTextFile(wranglrPath()); } catch { /* not set up */ }
    this.wranglr = parseWranglr(text);
    return this.wranglr;
  }

  reload(cx) {
    const before = this.profile?.name ?? this.lastProfile;
    this.state = { status: "loading" };
    this.boards = {};
    this.movedRecently = {};
    this.tickets = {};
    this.prDetails = {};
    this.prs = null; this.prsWhole = null;
    this.found = {};
    this.clones = null;
    this.origins = {};
    this.cloneFind = {};
    this.statusLists = {};
    this.signIn = null; // account id -> { ok } | { ok: false, reason, command }; null until checked
    this.lastRefresh = null;
    this.pendingView = null; this.prLand = null; this.prReveal = null; // signInToasted and lastBackground stay
    if (this.selected) this.fetchTicketLater = true;
    if (this.selectedPr) this.fetchPrLater = true;
    cx.spawn(async (cx) => {
      if (!this.paneFor) { await this.loadTasks(); this.deriveTick(cx); } // Tasks need no configuration
      await this.readWranglr();
      const path = configPath();
      let text = null;
      try { text = await readTextFile(path); } catch (e) { this.state = { status: "invalid", path, errors: [String(e.message ?? e)] }; cx.notify(); return; }
      if (text == null) { this.state = { status: "missing", path }; cx.notify(); return; }
      const parsed = parseConfig(text, hostPlatform());
      this.state = parsed.errors.length
        ? { status: "invalid", path, errors: parsed.errors }
        : { status: "ok", path, text, ...parsed, runner: createRunner(parsed.profile.runner) };
      // Another Profile: its Ticket detail must not carry over, even to a Board with the same id (D10).
      const now = parsed.profile?.name ?? null;
      if (now !== before) {
        this.selected = null; this.fetchTicketLater = false; this.moveOpen = null;
        this.selectedPr = null; this.fetchPrLater = false; this.prAll = {}; this.prShown = {}; this.prLast = null; this.prViewed = {}; this.prThreadsOpen = {};
        this.prComments = {}; this.prOpen = {}; this.prVerdict = {}; this.prConfirm = null; this.prPosting = null; this.prReplying = null;
        this.prBox.set_value(""); this.prSummary.set_value("");
        this.launch = null; this.reviews = {}; this.editing = null; this.typing = false;
        this.commenting = null; this.moving = null; this.cursor = null;
        if (this.paneFor) { this.selectedPr = this.paneFor; this.prLast = this.paneFor.pr.key; this.prShown[this.paneFor.pr.key] = null; }
      }
      this.lastProfile = now;
      // The pane copy (#30) fetches only its Pull Request: no cache, no Boards, no list.
      if (this.paneFor) {
        this.fetchPrLater = false;
        if (this.state.status === "ok" && !this.paneFor.diff) { this.recordOpened(this.paneFor.pr, cx, { pane: true }); this.fetchPr(cx); }
        cx.notify();
        return;
      }
      if (this.state.status === "ok") {
        let cached = null;
        try { cached = await readTextFile(cacheFile(appHome(), parsed.profile.name)); } catch { /* no cache */ }
        const cache = parseCache(cached);
        for (const b of parsed.profile.boards) {
          const c = cachedBoard(cache, b);
          if (c) this.boards[b.id] = { status: "cached", ...c };
        }
        const cp = cachedPrs(cache, prsKey(parsed.profile.accounts));
        if (cp) { this.prs = { status: "cached", ...cp }; this.prsWhole = cp.data; }
        this.opened = cachedOpened(cache);
        this.publishReview(); // on taking the lease, and after a Profile switch (#103)
        if (this.launch?.stale) this.loadLaunchCard(this.launch.ticket, cx); // Add repo saved a Repo (#59 D4)
      }
      this.deriveTick(cx);
      cx.notify();
      if (this.state.status === "ok") { this.ensureInputs(); this.watch(cx); }
    });
  }

  // Every Task file (#55). An unreadable one, or one whose key isn't its file name, is skipped.
  async loadTasks() {
    const started = Date.now(), list = [];
    let names = [];
    try { names = (await fs.readdir(tasksDir())).map((e) => (typeof e === "string" ? e : e?.name)); } catch { /* no folder yet */ }
    for (const name of names) {
      if (!/\.json$/.test(String(name))) continue;
      let text = null;
      try { text = await readTextFile(`${tasksDir()}/${name}`); } catch { continue; }
      const task = parseTask(text);
      if (!task || `${task.key}.json` !== name) continue;
      this.taskText[task.key] = text;
      list.push(task);
    }
    this.taskList = list;
    this.tasksReadAt = started;
  }

  // The Tickets on the loaded Boards and the listed Pull Requests, as deriveTasks takes them.
  taskInputs() {
    const p = this.profile, tickets = [], prs = [];
    for (const b of p?.boards ?? []) for (const tk of this.boards[b.id]?.data?.tickets ?? []) tickets.push({ profile: p.name, board: b.id, id: tk.id, title: tk.title, key: tk.key });
    for (const l of this.prs?.data ?? []) if (!l?.error) prs.push(...(l.mine ?? []), ...(l.needsReview ?? []));
    return { tickets, prs };
  }

  // The Tasks to show now, from live spaces() and agents(): nothing is written here (render calls it). { shown: the
  // unarchived Tasks with the Board's and the PR's reads (decorate), view: the Tasks view's (Done ones 24 h, #58 D5) }.
  tasksNow() {
    if (this.taskList == null) return { shown: [], view: [] };
    const inputs = this.taskInputs(), now = Date.now();
    const r = deriveTasks({ tasks: this.taskList, spaces: spaces(), agents: agents(), panes: panes(), ...inputs, now });
    const shown = r.shown.map((t) => this.decorate(t, inputs));
    return { shown, view: tasksForView(r.tasks, shown, now).map((t) => (t.archived ? this.decorate(t, inputs) : t)) };
  }

  // Kanban alignment (#58): the linked Ticket on its Board, as tasks.js reads it, or null while the Board isn't loaded
  // on this Profile. { b, mapping: the Board's `columns`, columns: [{ id, name }] as shown, ticket: its summary
  // (key, id, columnId), full: its loaded detail or null }.
  taskBoard(task) {
    const ref = task?.ticket, p = this.profile;
    if (!ref || !p || p.name !== ref.profile) return null;
    const b = p.boards.find((x) => x.id === ref.board), data = b && this.boards[b.id]?.data;
    if (!data) return null;
    const shown = b.trackedStatuses?.length ? trackColumns(data, b.trackedStatuses) : data;
    const ticket = shown.tickets.find((x) => String(x.id) === ref.id);
    return ticket ? { b, mapping: b.columns ?? {}, columns: shown.columns, ticket, full: this.tickets[ticket.key]?.data ?? null } : null;
  }

  // What Wayfindr knows of the Task's PR (#58 D4) from the open list, a cached detail and the Ticket's loaded PRs.
  prSignalOf(task, inputs = this.taskInputs()) {
    const pr = prForTask(task, { ...inputs, space: spaces().find((x) => x.id === task.space) });
    const id = pr?.id ?? task.seenPr?.id ?? null;
    const detail = id ? Object.values(this.prDetails).map((e) => e?.data).find((d) => d?.id === id) ?? null : null;
    return prSignal(task, pr, detail, this.taskBoard(task)?.full?.pullRequests ?? null);
  }

  // A Task for showing, with the reads (#58): behind (the column to offer when the Board is behind, D2), column (the
  // card's column name), moveAsk (the agent's pending move ask, D3), and pr from prSignal (merged or closed included).
  decorate(t, inputs) {
    const ctx = this.taskBoard(t), sig = this.prSignalOf(t, inputs);
    const pr = sig && (!t.pr || sig.state !== t.pr.state) ? { ...(t.pr ?? { url: null }), id: sig.id, number: sig.number, state: sig.state } : t.pr ?? null;
    return { ...t, pr, behind: ctx ? boardBehind(t, ctx.ticket, ctx.mapping, ctx.columns) : null, column: ctx ? columnName(ctx.ticket, ctx.columns) : null,
      moveAsk: ctx && t.pendingMove?.phase === t.phase ? moveAsk(t, ctx.ticket, ctx.mapping, ctx.columns) : null };
  }

  // The Board's and the PR's reads on every Task (#58 D2, D4), on the 2 s pass and reload, lease holder only: a card moved
  // back kicks the Task back, the card's column is remembered (seenColumn), the PR rules apply, and a pending move ask
  // that no longer applies is dropped. Nothing here writes to a tracker.
  alignTick(cx) {
    if (!this.holdsWork() || this.taskList == null) return;
    const now = Date.now(), inputs = this.taskInputs();
    let changed = false;
    for (const t of this.taskList) {
      if (t.archived) continue;
      let next = t;
      const ctx = this.taskBoard(t);
      if (ctx) {
        const comments = ctx.full?.comments ?? [], newest = comments.length ? [...comments].sort((x, y) => String(x.createdAt ?? "").localeCompare(String(y.createdAt ?? ""))).at(-1) : null;
        next = boardKickback(next, ctx.ticket, ctx.mapping, ctx.columns, next.seenColumn, { now, comment: newest?.body ?? null }) ?? seeColumn(next, ctx.ticket, ctx.columns);
      }
      next = prStep(next, this.prSignalOf(next, inputs), now) ?? next;
      const pm = next.pendingMove;
      if (pm && (pm.phase !== next.phase || !next.ticket || (ctx && !moveAsk(next, ctx.ticket, ctx.mapping, ctx.columns)))) next = { ...next, pendingMove: null };
      if (next !== t) { this.putTask(next); changed = true; }
    }
    if (!this.hidden) this.fillAsks();
    if (changed && !this.hidden) cx.notify();
  }

  // The confirms (#58 D3, D5). One shows at a time, in the Board and Tasks views, and takes y and n.
  askShown() { return !this.paneFor && this.asks.length > 0 && (this.view === "tasks" || this.view === "board"); }

  answerAsk(yes, cx) {
    const a = this.asks.shift();
    if (a) (yes ? a.yes : a.no)?.(cx);
  }

  // A move ask (D3) for the Task's card to `col` ({ id, name }) for `phase`: yes moves it with moveTicket (the Move list's
  // write), no remembers the answer for the phase. `first` puts it ahead of the others.
  askMove(key, phase, col, { first = false } = {}) {
    const id = `move:${key}:${phase}`;
    this.asks = this.asks.filter((a) => a.id !== id);
    const task = this.taskList?.find((x) => x.key === key), tk = task?.ticket?.id ?? "the card";
    const answer = (yes, cx) => {
      const cur = this.taskList?.find((x) => x.key === key);
      if (!cur) return;
      if (cur.phase === phase) this.putTask(answerMove(cur, Date.now()));
      if (!yes) return;
      const ctx = this.taskBoard(cur);
      if (!ctx || !this.canMove(ctx.b)) { this.flash(`Couldn't move ${tk}: its Board isn't loaded or can't move cards`, cx); return; }
      if (!this.moveCard(ctx.b, ctx.ticket, col.id, cx)) this.flash(`Couldn't move ${tk} now: try again from the Task`, cx);
    };
    const ask = { id, key, text: `Move ${tk} to ${col.name}?`, yes: (cx) => answer(true, cx), no: (cx) => answer(false, cx) };
    if (first) this.asks.unshift(ask); else this.asks.push(ask);
  }

  // The agents' move asks (D3), queued while Wayfindr is open: a shown Task's pending one, not while its Done confirms
  // are being worked out.
  fillAsks() {
    for (const t of this.shownTasks ?? []) {
      if (!t.moveAsk || this.doneFlow[t.key] || this.asks.some((a) => a.id === `move:${t.key}:${t.phase}`)) continue;
      this.askMove(t.key, t.phase, t.moveAsk);
    }
  }

  // `m` and the Task's Move button (D3): its pending move ask, else the Board-is-behind move, first in line.
  offerMove(task) {
    const col = task?.moveAsk ?? task?.behind;
    if (col) this.askMove(task.key, task.phase, col, { first: true });
  }

  // Done (#58 D5), after `a` passed the Task to Done: one confirm at a time, each fine to answer no. First the worktrees
  // Launch made for it (only linked worktrees named as Launch names them), removed on the space's machine with
  // `git worktree remove --force`, branches left; then the space, closed (its Task is archived when it goes); then the
  // card's move to the Done column when Done is mapped.
  startDone(task, cx) {
    const key = task.key;
    this.doneFlow[key] = true;
    cx.spawn(async (cx) => {
      try {
        const io = this.worktreeIo(task), candidates = launchWorktrees(task);
        let found = [];
        if (candidates.length) {
          try { found = (await taskWorktrees(candidates, io)).worktrees; } catch (e) { this.flash(`Couldn't list the worktrees: ${String(e.message ?? e).split("\n")[0]}`, cx); }
        }
        const n = found.length;
        if (n) this.asks.push({ id: `worktrees:${key}`, key, text: `Remove ${n} worktree${n === 1 ? "" : "s"}?`, detail: found.join(", "),
          yes: (cx) => this.removeWorktrees(found, io, cx, key), no: () => {} });
        const sp = spaces().find((x) => x.id === task.space);
        if (sp) this.asks.push({ id: `close:${key}`, key, text: "Close the space?", detail: sp.name,
          yes: () => run("space.close", { id: sp.id, confirmed: true }), no: () => {} });
        const cur = this.taskList?.find((x) => x.key === key) ?? task, ctx = this.taskBoard(cur);
        const col = cur.phase === "done" && ctx ? moveAsk(cur, ctx.ticket, ctx.mapping, ctx.columns) : null;
        if (col) this.askMove(key, "done", col);
      } finally {
        delete this.doneFlow[key];
        cx.notify();
      }
    });
  }

  // key: the Task's, whose handoff file goes after the worktrees (#59 D10).
  removeWorktrees(paths, io, cx, key = null) {
    cx.spawn(async (cx) => {
      try {
        const r = await taskWorktrees(paths, io, true), n = r.removed.length;
        const handoff = key && this.taskList?.find((x) => x.key === key)?.handoff;
        if (handoff) { try { await fs.unlink(handoff); } catch { /* gone already */ } }
        this.flash(r.failed.length ? `Removed ${n}; couldn't remove ${r.failed.join(", ")}` : `Removed ${n} ${n === 1 ? "worktree" : "worktrees"}`, cx);
      } catch (e) { this.flash(`Couldn't remove the worktrees: ${String(e.message ?? e).split("\n")[0]}`, cx); }
      cx.notify();
    });
  }

  // Where a Task's worktree scripts run (#58 D5): on its space's machine when it has one, else through the Profile's runner,
  // else this computer's default runner (Tasks need no Profile).
  worktreeIo(task) {
    const on = spaces().find((x) => x.id === task.space)?.machine ?? null;
    if (on) return { run: async (cmd, args, { timeout } = {}) => { try { return await exec(cmd, args, { on, timeout }); } catch (e) { return { code: 127, stdout: "", stderr: String(e.message ?? e) }; } } };
    if (this.profile) return this.io();
    return { run: createRunner(defaultRunner(hostPlatform())).run };
  }

  // The confirm line (D3, D5): the first ask, answered with y or n or its buttons.
  askLine(t) {
    const a = this.asks[0], more = this.asks.length - 1;
    return h_flex().id("wf-ask").gap(8).px(10).py(6).items_center().rounded(6).bg(t.surface).border_1().border_color(t.accent).text_size(12)
      .child(div().flex_none().text_color(t.foreground).child(a.text))
      .child(button("wf-ask-yes", "Yes (y)", t, (cx) => { this.answerAsk(true, cx); cx.notify(); }, { on: true }))
      .child(button("wf-ask-no", "No (n)", t, (cx) => { this.answerAsk(false, cx); cx.notify(); }))
      .when(more > 0, (el) => el.child(div().flex_none().text_color(t.dim).child(`${more} more`)))
      .when(Boolean(a.detail), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(a.detail)));
  }

  // The shown Task linked to a Ticket on this Profile's Board, or null.
  taskForTicket(boardId, id) {
    const p = this.profile;
    if (!p) return null;
    return (this.shownTasks ?? []).find((x) => x.ticket && x.ticket.profile === p.name && x.ticket.board === boardId && x.ticket.id === String(id)) ?? null;
  }

  // Shows a Task's space and hides Wayfindr, as Launch does when the space is open.
  goToSpace(spaceId, cx) {
    run("space.select", { id: spaceId });
    this.leaveForSpace();
  }

  // One derivation (D4), on reload and on the 2 s timer, lease holder only: the changed Tasks are written.
  deriveTick(cx) {
    if (!this.holdsWork() || this.taskList == null) return;
    const r = deriveTasks({ tasks: this.taskList, spaces: spaces(), agents: agents(), panes: panes(), ...this.taskInputs(), now: Date.now() });
    this.taskList = r.tasks;
    if (!r.writes.length) return;
    cx.spawn(async (cx) => { for (const t of r.writes) await this.writeTask(t); });
    if (!this.hidden) cx.notify();
  }

  // Best effort: a failed write is tried again with the file's current text; the next change writes again.
  // Writes of one Task run in order, and each writes the Task as it is then (taskList), not as it was asked.
  writeTask(t) {
    const key = t.key;
    const run = (this.taskChain[key] ?? Promise.resolve()).then(() => this.writeTaskNow(this.taskList?.find((x) => x.key === key) ?? t));
    this.taskChain[key] = run;
    return run;
  }

  async writeTaskNow(t) {
    if (checking()) return;
    const path = taskFile(appHome().replace(/\\/g, "/"), t.key), text = serializeTask(t);
    if (this.taskText[t.key] === text) return;
    try {
      await fs.mkdir(tasksDir(), { recursive: true });
      try { await writeTextFile(path, text, this.taskText[t.key] ?? null); } catch {
        const cur = await readTextFile(path);
        await writeTextFile(path, text, cur ?? null);
      }
      this.taskText[t.key] = text;
    } catch { /* the next change writes again */ }
  }

  // A Task changed here (a request, a gate key): kept in taskList and written. A Task with a handoff file whose phase,
  // kickback, help, findings or reports changed gets the file rewritten on the next 2 s pass (#59 D8).
  putTask(t) {
    const before = this.taskList?.find((x) => x.key === t.key);
    if (t.handoff && (!before || before.handoff !== t.handoff || handoffShape(before) !== handoffShape(t))) this.handoffDue[t.key] = true;
    this.taskList = [...(this.taskList ?? []).filter((x) => x.key !== t.key), t];
    return this.writeTask(t);
  }

  // The due handoff rewrites (#59 D8), lease holder only: at most one per Task per pass, in order with the Task's writes.
  handoffTick(cx) {
    if (!this.holdsWork() || this.taskList == null || checking()) return;
    const keys = Object.keys(this.handoffDue);
    if (!keys.length) return;
    this.handoffDue = {};
    for (const key of keys) {
      const run = (this.taskChain[key] ?? Promise.resolve()).then(() => {
        const t = this.taskList?.find((x) => x.key === key);
        return t?.handoff ? this.rewriteHandoff(t) : null;
      });
      this.taskChain[key] = run;
    }
  }

  // The Ticket's detail when Wayfindr has it loaded (#59 D8), else null.
  cachedTicket(ref) {
    const p = this.profile;
    if (!ref || !p || ref.profile !== p.name) return null;
    const sum = (this.boards[ref.board]?.data?.tickets ?? []).find((x) => String(x.id) === ref.id);
    return (sum && this.tickets[sum.key]?.data) || null;
  }

  // The Launch template for a Task's Ticket's Board: the Board's launch over templates.launch (#59 D7).
  taskTemplate(task) {
    const p = this.profile, b = task?.ticket && p?.name === task.ticket.profile ? p.boards.find((x) => x.id === task.ticket.board) : null;
    return resolveTemplate(DEFAULT_LAUNCH, this.state.templates?.launch, b?.launch);
  }

  // What the handoff's "Where this Task is" says (S2 D12, #59 D5), or null when the Task has no history.
  handoffResume(task, phase, branch) {
    const pr = prForTask(task, this.taskInputs());
    if (!hasHistory(task, pr)) return null;
    return { phase, branch, pr, kickback: task.kickback, help: task.help, reports: task.reports ?? [], findings: task.findings ?? [] };
  }

  // Rewrites a Task's handoff file outside Launch (#59 D8): the repos and the CLI path from the Task; only the Ticket
  // block comes from the file on disk, and only when the Ticket's detail isn't cached. A file that is gone is written
  // again with "Ticket: open it in Wayfindr." in place of the block.
  async rewriteHandoff(task) {
    const path = task.handoff;
    let cur = null;
    try { cur = await readTextFile(path); } catch { cur = null; }
    const ticket = this.cachedTicket(task.ticket), tpl = this.taskTemplate(task), repos = task.repos ?? [];
    const ticketBlock = ticket ? null : parseHandoff(cur).ticketBlock;
    const id = task.ticket?.id ?? "", named = ticketBlock && /^Ticket: (\S+) (.*)$/m.exec(ticketBlock);
    const text = handoffText({
      heading: ticket ? { id: ticket.id, title: ticket.title } : named ? { id: named[1], title: named[2] }
        : { id, title: id && task.title.startsWith(`${id} `) ? task.title.slice(id.length + 1) : task.title },
      ticket, ticketBlock, template: tpl, repos: repos.map((r) => ({ id: r.name, worktree: r.worktree, branch: r.branch })),
      key: task.key, phase: task.phase, phases: phasesOf(task), resume: this.handoffResume(task, task.phase, repos[0]?.branch ?? null),
      cli: task.cli ?? `${appHome()}/mods/wayfindr/wayfindr.mjs`, board: handoffOf(tpl), now: Date.now(),
    });
    if (text === cur) return;
    await this.writeHandoff(path, text, cur);
  }

  // Atomic as writeTaskNow: compare-and-swap with the text last read, once more with the file's current text.
  async writeHandoff(path, text, cur) {
    try {
      await fs.mkdir(path.replace(/[\\/][^\\/]*$/, ""), { recursive: true });
      try { await writeTextFile(path, text, cur ?? null); } catch {
        const now = await readTextFile(path).catch(() => null);
        await writeTextFile(path, text, now ?? null);
      }
    } catch { /* the next change writes again */ }
  }

  // The CLI's requests (#56 D1, D3), oldest first, on the 2 s timer in the lease holder. Each is applied to its Task
  // and deleted. One no Task takes stays REQUEST_TTL_MS (its Task may appear late), then is dropped and logged.
  drainInbox(cx) {
    if (!this.holdsWork() || this.taskList == null || this.draining || checking()) return;
    this.draining = true;
    cx.spawn(async (cx) => {
      let changed = false;
      try {
        let names = [];
        try { names = (await fs.readdir(inboxDir())).map((e) => (typeof e === "string" ? e : e?.name)); } catch { return; }
        const list = names.map((n) => [n, REQUEST_FILE.exec(String(n))]).filter(([, m]) => m).sort((x, y) => Number(x[1][1]) - Number(y[1][1]) || (x[0] < y[0] ? -1 : 1));
        for (const [name, m] of list) {
          if (!this.holdsWork()) break; // the lease moved: the new holder takes the rest
          const path = `${inboxDir()}/${name}`, drop = async () => { try { await fs.unlink(path); } catch { /* gone already */ } };
          let req = null;
          try { req = JSON.parse((await readTextFile(path)) ?? ""); } catch { /* not a request */ }
          if (!req || req.version !== 1 || typeof req.command !== "string") { console.log(`wayfindr: ${name} isn't a request; dropped`); await drop(); continue; }
          const now = Date.now();
          let task = resolveTask(this.taskList, req);
          if (!task && req.command === "task new" && !req.task) {
            const sp = spaceForCwd(spaces(), panes(), req.cwd);
            if (sp) {
              const had = this.taskList.find((x) => x.key === taskKey(sp.id));
              task = had ? { ...had, folders: addFolders(had.folders, [req.cwd]) } : newTask({ space: sp.id, title: sp.name, folders: [...spaceFolders(sp, panes()), req.cwd], now });
            }
          }
          if (!task) {
            if (now - (typeof req.at === "number" ? req.at : Number(m[1])) > REQUEST_TTL_MS) { console.log(`wayfindr: no Task for ${req.command} from ${req.task ?? req.cwd}; dropped`); await drop(); }
            continue;
          }
          const err = requestError(task, req);
          if (err) console.log(`wayfindr: ${req.command} for Task ${task.key}: ${err}; ignored`);
          const before = this.taskList.find((x) => x.key === task.key);
          const next = applyRequest(task, req, now, { tickets: this.taskInputs().tickets }) ?? (task !== before ? task : null);
          if (next) { await this.putTask(next); changed = true; }
          await drop();
        }
      } finally {
        this.draining = false;
        if (changed && !this.hidden) cx.notify();
      }
    });
  }

  // Launch's Task (D5): once the space it opened shows in spaces() (by its id when space.new gave it, else by
  // name), a Task linked to the Ticket with the template's phases (#56 D9) and the Launch worktrees as folders (D4).
  // A relaunch (prior: the Ticket's earlier Task) carries its phase, reports, findings and kickback over (D12).
  // A Task the space has already (derived meanwhile) keeps what it has and gains the rest.
  // handoff: the handoff file's host path (#59 D8); repos [{ name, worktree, branch }] and cli: what the file's rewrites use;
  // notes: the Launch script's notes, recorded as reports from herdr.
  recordLaunchTask(name, ticket, cx, { spaceId = null, phases = DEFAULT_LAUNCH.phases, folders = [], prior = null, handoff = null, repos = [], cli = null, notes = [] } = {}) {
    cx.spawn(async (cx) => {
      for (const end = Date.now() + 15_000; Date.now() < end; await cx.sleep(250)) {
        const sp = spaces().find((x) => (spaceId ? x.id === spaceId : x.name === name));
        if (!sp) continue;
        if (this.taskList == null) await this.loadTasks();
        const key = taskKey(sp.id), had = this.taskList.find((x) => x.key === key);
        const t = { ...(had ?? newTask({ space: sp.id, title: name, ticket, phase: phases[0], phases, now: Date.now() })) };
        t.ticket = t.ticket ?? ticket; t.phases = [...phases]; t.folders = addFolders(t.folders, folders);
        if (!(had?.reports ?? []).length) {
          if (prior) Object.assign(t, { phase: phases.includes(prior.phase) ? prior.phase : phases[0], reports: prior.reports ?? [], findings: prior.findings ?? [], kickback: prior.kickback ?? null });
          else if (t.phase === "new" || !phases.includes(t.phase)) t.phase = phases[0];
        }
        if (handoff) Object.assign(t, { handoff, repos: repos.map((r) => ({ ...r })), cli });
        const at = Date.now();
        if (notes.length) t.reports = [...(t.reports ?? []), ...notes.map((text) => ({ phase: t.phase, text, at, from: "herdr" }))].slice(-50);
        await this.putTask(t);
        cx.notify();
        return;
      }
    });
  }

  // The Ticket's newest Task, archived or not (#56 D12), or null.
  priorTask(ref) {
    const mine = (this.taskList ?? []).filter((x) => x.ticket && x.ticket.profile === ref.profile && x.ticket.board === ref.board && x.ticket.id === ref.id);
    return mine.sort((x, y) => (y.last?.at ?? 0) - (x.last?.at ?? 0))[0] ?? null;
  }

  // A space for Launch (#56 D11): `herdr-app do space.new` prints { space, tab, terminal }, so the space's id is
  // known. When herdr-app can't run, or fails, the app command makes it and the id is null (found by name).
  async newSpace(args) {
    let r = null;
    try { r = await exec("herdr-app", ["do", "space.new", JSON.stringify(args)], { timeout: 30_000 }); } catch { r = null; }
    if (!r || r.code !== 0) { run("space.new", args); return null; }
    try { const id = JSON.parse(r.stdout)?.space; return typeof id === "string" && id ? id : null; } catch { return null; }
  }

  // wayfindr.mjs's path as the Launch space's machine spells it (#56 D11), else the host path.
  async cliPath(io) {
    const host = `${appHome()}/mods/wayfindr/wayfindr.mjs`;
    try { return await localPath(host, io); } catch { return host; }
  }

  // A failed refresh keeps the data it had and shows the error beside its age.
  fetchBoard(b, cx) {
    const prev = this.boards[b.id], profile = this.profile, tried = Date.now();
    // Only the newest fetch of a Board lands: an older one finishing later is dropped.
    const seq = this.boardSeq[b.id] = (this.boardSeq[b.id] ?? 0) + 1;
    this.boards[b.id] = { status: "loading", data: prev?.data ?? null, at: prev?.at ?? null, tried };
    const io = this.io();
    cx.spawn(async (cx) => {
      let data = null;
      try { data = await loadBoard(profile, b, io); } catch (e) {
        if (this.profile?.name !== profile.name || this.boardSeq[b.id] !== seq) return; // a reload or a newer fetch replaced it
        this.boards[b.id] = { status: "error", data: prev?.data ?? null, at: prev?.at ?? null, tried, error: String(e.message ?? e) };
        cx.notify();
        return;
      }
      if (this.profile?.name !== profile.name || this.boardSeq[b.id] !== seq) return;
      const at = Date.now();
      // A service can answer with the pre-move Column for a while after a Move (Q4). For 15 seconds
      // after the write, the moved card keeps its new Column. A read that agrees, or the window
      // running out, drops the entry.
      const moved = this.movedRecently[b.id];
      if (moved) {
        const tk = moved.until > at ? data.tickets.find((x) => x.key === moved.key) : null;
        if (tk && (tk.columnId !== moved.columnId || tk.status !== moved.status)) {
          data = { ...data, tickets: data.tickets.map((x) => (x === tk ? { ...x, columnId: moved.columnId, status: moved.status } : x)) };
        } else delete this.movedRecently[b.id];
      }
      if (profile.notifications.enabled) {
        this.announce(toastsFor(newItems({ prevPrs: null, nextPrs: null, prevBoards: { [b.id]: this.boards[b.id]?.data ?? null }, nextBoards: { [b.id]: data } })), cx);
      }
      this.boards[b.id] = { status: "ok", data, at, tried };
      this.clampCursor(b, data);
      cx.notify();
      await this.saveCache(profile, (c) => withBoard(c, profile.boards, b, data, at));
    });
  }

  // After a Board's data changes: the cursor stays on a card, or goes when its Column has none.
  clampCursor(b, data) {
    const c = this.cursor;
    if (!c || c.board !== b.id) return;
    const cols = this.columnsOf(b, data);
    if (cols[c.col]?.tickets[c.row]) return;
    const col = Math.min(c.col, cols.length - 1), n = cols[col]?.tickets.length ?? 0;
    this.cursor = n ? { ...c, col, row: Math.min(c.row, n - 1) } : null;
  }

  // One request per Account. Accounts that fail show their error and the rest still list (D19). Each Account's
  // rows show as they land, in the Profile's Account order, the others' kept from the last list until theirs come.
  // Only the newest fetch toasts and replaces the list (#102); the toasts diff against the last list that landed (startPrFetch).
  fetchPrs(cx) {
    const profile = this.profile, tried = Date.now(), seq = ++this.prsSeq, since = this.openedSeq;
    const { prev, loading } = startPrFetch(this.prs, tried);
    this.prs = loading;
    const io = this.io();
    cx.spawn(async (cx) => {
      const done = await fetchPrList({
        prev, shown: loading.data, order: profile.accounts.map((a) => a.id), notifications: profile.notifications,
        load: (onAccount) => loadPullRequests(profile, io, undefined, onAccount),
        current: () => this.profile?.name === profile.name && this.prsSeq === seq,
        onPart: (data) => { this.prs = { ...this.prs, data }; cx.notify(); },
      });
      if (!done) return; // a reload replaced the Profile, or a newer fetch started, meanwhile
      const { data } = done, at = Date.now();
      this.announce(done.toasts, cx);
      this.prs = { status: "ok", data, at, tried };
      if (!data.some((r) => r?.error)) this.prsWhole = data;
      cx.notify();
      await this.saveCache(profile, (c) => withPrs(c, prsKey(profile.accounts), data, at));
      await this.prunePrFiles(data);
      await this.afterPrList(profile, data, since, cx);
    });
  }

  // After a list fetch (#103): the open Pull Request's opened head follows its new row, entries no longer listed go
  // (not when an Account failed, as prunePrFiles), then the cache's opened map is the count's, with what this copy
  // recorded since the fetch began (`since`, an openedSeq) laid over it (#100), and the count is shared.
  async afterPrList(profile, data, since, cx) {
    if (this.profile?.name !== profile.name || !Array.isArray(data)) return;
    const listed = listedPrs(data), sel = this.selectedPr?.pr.key ?? null, row = sel ? listed.find((r) => r.key === sel) : null;
    const prune = !data.some((r) => r?.error);
    let opened = null;
    await this.saveCache(profile, (c) => {
      let next = row ? withOpened(c, { [row.key]: row.head ?? null }) : c;
      if (prune) next = prunedOpened(next, [...listed.map((r) => r.key), ...(sel ? [sel] : [])]);
      opened = cachedOpened(next);
      return next;
    });
    if (this.profile?.name !== profile.name) return;
    if (opened) this.opened = mergeOpened(opened, this.opened, [...this.openedMarks].filter(([, n]) => n > since).map(([k]) => k));
    this.publishReview();
    cx.notify();
  }

  // Records a Pull Request as opened at its list row's head (#103), in memory at once and in the cache. The detail's
  // head is not used: the list is what the count compares against. `pane`: a Review pane's row, which may be older
  // than the cache's (withPaneOpened, #100); the pane keeps no count, so only the cache changes. The write is
  // retried up to 6 times against the other copies' writes, then logged (#100).
  recordOpened(pr, cx, { pane = false } = {}) {
    const profile = this.profile, key = pr?.key, head = pr?.head ?? null;
    if (!profile || typeof key !== "string" || checking()) return;
    if (!pane) {
      if (Object.hasOwn(this.opened, key) && this.opened[key] === head) return;
      this.opened = { ...this.opened, [key]: head };
      this.openedMarks.set(key, ++this.openedSeq);
      this.publishReview();
    }
    cx.spawn(async () => {
      const ok = await this.saveCache(profile, (c) => (pane ? withPaneOpened(c, key, head) : withOpened(c, { [key]: head })), { tries: 6 });
      if (!ok) console.log(`wayfindr: couldn't record ${key} as opened in the cache after 6 tries; the next open or list fetch writes it`);
    });
  }

  // The Review chip's count (#103): null before a list has landed. When every Account failed, the count of the last
  // whole list stays (#100). Signed-out Accounts, which the list leaves out, don't count.
  reviewNow() {
    const data = this.prs?.data ?? null, profile = this.profile?.name ?? null;
    if (!Array.isArray(data)) return null;
    const m = this.reviewMemo, last = this.prsWhole, signIn = this.signIn;
    if (m && m.profile === profile && m.data === data && m.opened === this.opened && m.last === last && m.signIn === signIn) return m.w;
    const w = reviewWaiting(data, this.opened, { last, hidden: (id) => signIn?.[id]?.ok === false });
    this.reviewMemo = { profile, data, opened: this.opened, last, signIn, w };
    return w;
  }

  // wayfindr.review (#103): written by the copy doing the model work only, skipped when nothing changed lately. With
  // no list known, or before the first sign-in check lands (#100), a count of 0 for a new Profile and nothing for the same.
  publishReview() {
    if (!this.holdsWork() || checking()) return;
    const p = this.profile, w = this.reviewNow();
    if (!p) return;
    const v = reviewShare(shared(REVIEW_KEY), { profile: p.name, count: sharedCount(w, this.signIn), now: Date.now(), minutes: p.notifications.minutes });
    if (v) setShared(REVIEW_KEY, v);
  }

  // The list's rows the Review chip counts, as keys, or none.
  reviewRows() {
    const w = this.reviewNow();
    if (!w?.count) return [];
    const counted = new Set(w.keys);
    return this.prListRows().filter((r) => counted.has(r.pr.key)).map((r) => r.pr.key);
  }

  // `n`, the chip and the palette (#103): in the overlay, the next counted Pull Request's detail; in the list, the
  // cursor to the next counted row after it, wrapping; elsewhere the list, its cursor on the first counted row. With no
  // counted row drawn (every Account failed, the chip on the last whole list's count) the list still shows, with its
  // errors, except from the list or the overlay (#100).
  nextReview(layer, cx) {
    const rows = this.prListRows(), w = this.reviewNow();
    const from = layer === "prs" ? this.prCursor : layer === "pr" ? this.selectedPr?.pr.key ?? null : null;
    const key = nextWaiting(rows.map((r) => r.pr.key), w?.keys ?? [], from);
    const row = key ? rows.find((r) => r.pr.key === key) : null;
    if (!row && (layer === "prs" || layer === "pr")) return;
    if (layer === "pr") { this.openPr(row.account, row.pr, cx); return; }
    if (layer !== "prs") this.closePr();
    if (this.view !== "prs") this.showView("prs", cx);
    if (!row) return;
    // From the list the row is drawn already, so one reveal; from another view the list's first layout may still change (#100).
    this.prCursor = key; this.prReveal = { key, draws: layer === "prs" ? 1 : 2 };
  }

  // The palette's Wayfindr: Next review: as n in the layer now, vim keys on or off.
  nextReviewCommand(cx) {
    const layer = this.layerNow(false);
    if (keyAction(layer, "n", { ...this.keyFacts(layer), vim: true })?.action !== "nextReview") return;
    this.gone = false; this.handle.focus();
    this.nextReview(layer, cx);
  }

  // After a list fetch (#31): the cached details and viewed marks of PRs no longer listed (merged, closed, or no
  // longer the person's) are deleted, on disk and in memory, except the open PR's. Comments files are kept: they
  // are the person's own text. When an Account's list failed, nothing is pruned. Errors are swallowed: the next
  // list fetch tries again.
  async prunePrFiles(data) {
    if (!Array.isArray(data) || data.some((r) => r?.error)) return;
    const summaries = listedPrs(data);
    for (const dir of [prCacheDir(), viewedDir()]) {
      let names = [];
      try { names = (await fs.readdir(dir)).map((e) => (typeof e === "string" ? e : e?.name)); } catch { continue; } // no folder yet
      for (const name of prunePrKeys(names, summaries)) {
        try { await fs.unlink(`${dir}/${name}`); } catch { /* next list fetch */ } // Herdr's fs has unlink, not rm
      }
    }
    const listed = new Set(summaries.map((s) => s.key)), open = this.selectedPr?.pr.key;
    for (const key of new Set([...Object.keys(this.prDetails), ...Object.keys(this.prViewed)])) {
      if (listed.has(key) || key === open) continue;
      delete this.prDetails[key]; delete this.prViewed[key]; delete this.prCacheText[key];
    }
  }

  // The view's data, when it has none yet, only a cached copy, or one older than a minute.
  showView(key, cx) {
    this.view = key; save(VIEW_KEY, key);
    this.prLand = null; this.prReveal = null; // a view switch drops a pending landing (#100) or reveal; callers set theirs after
    if (!this.profile) return;
    const e = key === "prs" ? this.prs : this.board && this.boards[this.board.id];
    const stale = !e || e.status === "cached" || (e.status !== "loading" && due(e.tried, Date.now(), { showing: true }));
    if (key === "prs" && stale) this.fetchPrs(cx);
    else if (key === "board" && this.board && stale) this.fetchBoard(this.board, cx);
  }

  // Best effort: a failed write leaves the old cache, and the next refresh writes again. `tries`: another try each
  // time another copy wrote in between. True when the write landed.
  async saveCache(profile, update, { tries = 2 } = {}) {
    const path = cacheFile(appHome(), profile.name);
    for (let i = 0; i < tries; i++) {
      let cur = null;
      try { cur = await readTextFile(path); } catch { /* unreadable: start over */ }
      try { await writeTextFile(path, serializeCache(update(parseCache(cur))), cur); return true; } catch { /* stale snapshot */ }
    }
    return false;
  }

  // `toast`: the background path only. One warning per Account per session; the panel's card covers the rest.
  checkSignIn(cx, { toast = false } = {}) {
    const profile = this.profile, io = this.io();
    cx.spawn(async (cx) => {
      const states = await signInStates(profile, io);
      if (this.profile?.name !== profile.name) return; // a reload replaced the Profile meanwhile
      this.signIn = states;
      this.publishReview(); // the count waits for the first sign-in states (#100)
      if (toast) {
        for (const [id, st] of Object.entries(states ?? {})) {
          if (st?.ok !== false || this.signInToasted.has(id)) continue;
          this.signInToasted.add(id);
          notify({ title: "Wayfindr: sign in needed", body: `${id}: ${st.reason}`, level: "warning", icon: "mods/wayfindr/wayfindr.svg", timeout: 12000, action: OPEN_ACTION });
        }
      }
      cx.notify();
    });
  }

  // Runs an Account's sign-in command in a new tab, through the Profile's runner (D19).
  signInTab(account, command) {
    try {
      const inv = shellInvocation(this.profile.runner, hostPlatform(), command);
      run("tab.new", { name: `Sign in: ${account.id}`, argv: [inv.command, ...inv.args] });
    } catch (e) {
      notify({ title: "Wayfindr", body: `Couldn't open the sign-in tab: ${e.message ?? e}`, level: "error" });
    }
  }

  signInCard(t, account, si) {
    const who = account.login ? `${account.id} (${account.login})` : account.id;
    return v_flex().id(`wf-signin-${account.id}`).p(14).gap(8).max_w(720).rounded(10).bg(t.surface).border_1().border_color(t.border)
      .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Sign in needed"))
      .child(div().text_size(12).text_color(t.muted).child(`${who}: ${si.reason}`))
      .when(Boolean(si.command), (el) => el
        .child(div().text_size(12).child(TextView.markdown(`wf-signin-cmd-${account.id}`, "```sh\n" + si.command + "\n```").selectable(true)))
        .child(h_flex().gap(8).items_center()
          .child(button(`wf-signin-run-${account.id}`, "Run in a new tab", t, () => this.signInTab(account, si.command), { on: true }))
          .child(div().text_size(12).text_color(t.dim).child("Then press Refresh."))));
  }

  // Opens the detail panel on a Ticket, or switches it to another.
  openTicket(b, summary, cx) {
    this.selected = { boardId: b.id, summary };
    this.moveOpen = null;
    this.handle.focus(); // a card's click stops the root's, which would focus: keys need it (#20)
    // One comment draft per Ticket: the box keeps the old Ticket's text aside and shows this one's.
    if (summary.key !== this.draftKey) {
      if (this.draftKey != null) {
        const text = this.commentBox.value();
        if (text.trim()) this.commentDrafts[this.draftKey] = text; else delete this.commentDrafts[this.draftKey];
      }
      this.commentBox.set_value(this.commentDrafts[summary.key] ?? "");
      this.draftKey = summary.key;
    }
    if (this.tickets[summary.key]?.status !== "ok") this.fetchTicket(cx);
    cx.notify();
  }

  closeTicket() {
    const key = this.selected?.summary.key;
    if (this.moving?.status === "error" && this.moving.key === key) this.moving = null;
    this.selected = null; this.editing = null; this.typing = false; this.launch = null; this.moveOpen = null;
  }

  fetchTicket(cx) {
    const sel = this.selected, p = this.profile;
    const b = p?.boards.find((x) => x.id === sel?.boardId);
    if (!b) { this.selected = null; return; }
    const key = sel.summary.key;
    this.tickets[key] = { status: "loading", data: this.tickets[key]?.data ?? null };
    const io = this.io();
    cx.spawn(async (cx) => {
      let next;
      try { next = { status: "ok", data: await loadTicket(p, b, sel.summary, io) }; } catch (e) {
        next = { status: "error", data: this.tickets[key]?.data ?? null, error: String(e.message ?? e) };
      }
      if (this.profile?.name !== p.name) return; // a reload replaced the Profile meanwhile
      this.tickets[key] = next;
      if (next.status === "ok") this.fetchImages(p, b, next.data, io, cx);
      cx.notify();
    });
  }

  // Opens the Pull Request panel, or switches it to another.
  openPr(accountId, pr, cx) {
    if (this.prLast !== pr.key) {
      this.prShown[pr.key] = null; this.prLast = pr.key;
      // One comment box and one summary for the overlay: another PR starts them empty.
      this.prOpen = {}; this.prBox.set_value(""); this.prSummary.set_value(""); this.prConfirm = null;
    }
    this.selectedPr = { account: accountId, pr };
    this.prCursor = pr.key; // the list's cursor stays on this row when the overlay closes (D6)
    this.recordOpened(pr, cx); // the Review chip drops it (#103)
    this.handle.focus(); // the row's click stops the root's, which would focus: Esc needs it
    // The cached copy shows at once; fetchPr refetches only when detailStale says the PR moved or the copy is old (#31).
    if (this.prDetails[pr.key]?.status !== "loading") this.fetchPr(cx);
    cx.notify();
  }

  closePr() { if (!this.paneFor) this.selectedPr = null; } // the pane copy keeps its PR (#30)

  // The overlay's fullscreen (#29): the choice stays for the next Pull Request.
  toggleFull() {
    this.prFull = !this.prFull;
    save(PR_FULL_KEY, this.prFull ? "1" : "0");
  }

  // A Pull Request's clone (D1): the Profile Repo for its repo, else the one clone of it the index found, else
  // null. Never asks and never scans: without a clone the diffs come from the API.
  cloneForPr(pr) {
    const repo = this.profile?.repos.find((r) => r.prRepo && sameRepo(r.prRepo, pr.repo));
    if (repo) return repo.path;
    return soleClone(this.clonesOf(pr.repo))?.path ?? null;
  }

  // The detail (#31): the cached copy on disk shows at once, then the Provider is asked only when `force`
  // (Refresh) or detailStale says so (no copy, an old copy, or the list row says the PR moved).
  // From the Provider: with a clone, its files and patches come from git there (#22); when git
  // fails, the Provider's are fetched instead and gitError says why. Each fetch is written to the cache file.
  fetchPr(cx, { force = false } = {}) {
    if (this.paneFor?.diff) return this.fetchDiff(cx); // the Task's diff pane (#57)
    const sel = this.selectedPr, p = this.profile;
    if (!sel || !p) return;
    const key = sel.pr.key, clone = this.cloneForPr(sel.pr), file = prCacheFile(appHome().replace(/\\/g, "/"), sel.pr);
    const io = this.io();
    cx.spawn(async (cx) => {
      if (!this.prDetails[key]?.data) {
        let text = null;
        try { text = await readTextFile(file); } catch { /* none yet */ }
        if (this.profile?.name !== p.name) return; // a reload replaced the Profile meanwhile
        this.prCacheText[key] = text;
        const c = parsePrCache(text, key);
        if (c && !this.prDetails[key]?.data) {
          this.prDetails[key] = { status: "ok", data: c.data, at: c.at };
          this.loadViewed(key, c.data, cx); this.loadPrComments(key, c.data, cx);
          cx.notify();
        }
      }
      const cur = this.prDetails[key];
      if (!force && cur?.status !== "error" && !detailStale(cur?.data ? { at: cur.at, data: cur.data } : null, sel.pr, Date.now(), POLL_MS)) return;
      this.prDetails[key] = { status: "loading", data: cur?.data ?? null, at: cur?.at ?? null };
      cx.notify();
      let next;
      try {
        let data = await loadPullRequestDetail(p, sel.account, sel.pr, io, clone ? { patches: false } : {});
        if (!clone) data = { ...data, source: { kind: "api" } };
        else {
          try {
            const number = String(data.id ?? sel.pr.id ?? "").split(/[#!]/).pop();
            const local = await loadLocalPrDiff(clone, data.branch, data.target, number, io);
            data = { ...data, files: local.files, moreFiles: 0, truncated: local.truncated, head: local.head, source: { kind: "clone", path: clone } };
          } catch (e) {
            const api = await loadPullRequestDetail(p, sel.account, sel.pr, io);
            data = { ...api, source: { kind: "api" }, gitError: String(e.message ?? e) };
          }
        }
        next = { status: "ok", data, at: Date.now() };
      } catch (e) {
        next = { status: "error", data: this.prDetails[key]?.data ?? null, at: this.prDetails[key]?.at ?? null, error: String(e.message ?? e) };
      }
      if (this.profile?.name !== p.name) return; // a reload replaced the Profile meanwhile
      this.prDetails[key] = next;
      if (next.status === "ok") { this.loadViewed(key, next.data, cx); this.loadPrComments(key, next.data, cx); }
      cx.notify();
      if (next.status === "ok") await this.writePrCache(key, file, serializePrCache(key, next.at, next.data));
    });
  }

  // The Task's branch diff (#57 D3), in the diff pane: its Task file names the folders, its space the machine git runs on.
  // The files keep the PR pane's shape; viewed marks are keyed by "task:<key>" and reset on a new commit.
  fetchDiff(cx) {
    const sel = this.selectedPr, key = sel?.pr.key, tk = this.paneFor?.diff?.task;
    if (!tk || this.diffBusy) return;
    this.diffBusy = true;
    const cur = this.prDetails[key];
    this.prDetails[key] = { status: "loading", data: cur?.data ?? null, at: cur?.at ?? null };
    cx.notify();
    cx.spawn(async (cx) => {
      let next;
      try {
        let text = null;
        try { text = await readTextFile(taskFile(appHome().replace(/\\/g, "/"), tk)); } catch { text = null; }
        const task = parseTask(text);
        if (!task) throw new Error(`No Task ${tk}`);
        const r = await loadBranchDiff(task.folders, this.gitIo(task));
        const data = { id: tk, repo: "task", title: task.title || "Task diff", files: r.files, moreFiles: r.moreFiles, truncated: r.truncated, head: r.head,
          viewedKey: `task:${tk}`, branch: r.branch, target: r.base, source: { kind: "branch", path: r.root } };
        next = { status: "ok", data, at: Date.now() };
      } catch (e) {
        next = { status: "error", data: this.prDetails[key]?.data ?? null, at: this.prDetails[key]?.at ?? null, error: String(e.message ?? e).split("\n")[0] };
      } finally { this.diffBusy = false; }
      this.prDetails[key] = next;
      // A path no longer in the diff goes back to the Overview.
      const shown = this.prShown[key];
      if (shown && shown !== REVIEW_SCREEN && next.data && !next.data.files.some((f) => f.path === shown)) this.prShown[key] = null;
      if (next.status === "ok") this.loadViewed(key, next.data, cx);
      cx.notify();
    });
  }

  // Best effort (#31): compare-and-swap on the text read before; on a conflict, read again and write once more.
  // A failed write leaves the old file, and the next fetch writes again.
  async writePrCache(key, file, text) {
    try {
      await fs.mkdir(prCacheDir(), { recursive: true });
      if (this.prCacheText[key] === undefined) { try { this.prCacheText[key] = await readTextFile(file); } catch { this.prCacheText[key] = null; } }
      try { await writeTextFile(file, text, this.prCacheText[key] ?? null); } catch {
        const now = await readTextFile(file);
        await writeTextFile(file, text, now ?? null);
      }
      this.prCacheText[key] = text;
    } catch { /* kept in memory only */ }
  }

  // The PR's saved line comments (#27), read once per PR when its detail first arrives. Comments made while the
  // file is read are kept.
  loadPrComments(key, d, cx) {
    if (this.prComments[key]?.file) return;
    const entry = { list: this.prComments[key]?.list ?? [], file: `${commentsDir()}/${viewedKey(d)}.json`, text: null };
    this.prComments[key] = entry;
    cx.spawn(async (cx) => {
      let text = null;
      try { text = await readTextFile(entry.file); } catch { /* none yet */ }
      entry.text = text;
      const ids = new Set(entry.list.map((c) => c.id));
      entry.list = [...parseComments(text).filter((c) => !ids.has(c.id)), ...entry.list];
      cx.notify();
    });
  }

  // Saves the PR's comments, one save after another. An empty list removes the file.
  persistPrComments(key, cx) {
    const c = this.prComments[key];
    if (!c?.file) return;
    const before = c.saving ?? Promise.resolve();
    let done;
    c.saving = new Promise((r) => { done = r; });
    cx.spawn(async () => {
      await before;
      try { await this.writePrComments(c); } catch { /* the comments stay in memory */ }
      done();
    });
  }

  // Compare-and-swap on the text read before, as the viewed marks; on a conflict, read again and write once more.
  async writePrComments(c) {
    if (c.list.length === 0) {
      try { await fs.unlink(c.file); c.text = null; return; } catch { /* already gone, or no unlink here: write an empty list */ }
    }
    const text = JSON.stringify(c.list, null, 2);
    await fs.mkdir(commentsDir(), { recursive: true });
    try { await writeTextFile(c.file, text, c.text); } catch {
      const cur = await readTextFile(c.file);
      await writeTextFile(c.file, text, cur ?? null);
    }
    c.text = text;
  }

  // Opens the comment box at a place (a line, a range, or { reply }) with its text, and gives it the keyboard.
  openPrBox(key, place, text = "") {
    this.prOpen[key] = place;
    this.prBox.set_value(text);
    this.prBox.focus();
    if (this.prReplying?.key === key && this.prReplying.status === "error") this.prReplying = null;
  }

  closePrBox(key) {
    this.prOpen[key] = null;
    this.prBox.set_value("");
    if (this.typing === "pr") this.typing = false;
    this.handle.focus();
  }

  // A click on a numbered diff row (D5): opens the box on it. With shift while the box is open on this file,
  // the box spans the rows between, cut at a hunk header, and keeps its text.
  clickPrRow(key, f, rows, i, shift) {
    const open = this.prOpen[key];
    if (shift && open && open.reply == null && barePath(open.path) === barePath(f.path)) {
      const text = this.prBox.value();
      this.prOpen[key] = extendOpen(rows, open, i);
      this.prBox.focus();
      if (this.prBox.value() !== text) this.prBox.set_value(text);
      return;
    }
    const place = openAt(rows, f.path, i);
    if (place) this.openPrBox(key, place);
  }

  // Enter or Save in the box: a reply posts at once; a line comment is saved on this computer. Empty text closes.
  savePrBox(cx) {
    const sel = this.selectedPr, key = sel?.pr.key, open = key ? this.prOpen[key] : null;
    if (!open) return;
    const text = this.prBox.value().trim();
    if (open.reply != null) { if (text) this.postPrReply(key, open.reply, text, cx); return; }
    if (text) {
      const d = this.prDetails[key]?.data, f = (d?.files ?? []).find((x) => barePath(x.path) === barePath(open.path));
      const rows = f && !f.binary && f.patch != null ? this.rowsOf(f).rows : [];
      const code = rows[rowOf(rows, open.line, open.side)]?.text ?? "";
      const c = (this.prComments[key] ??= { list: [], file: null, text: null });
      c.list = saveComment(c.list, open, text, code, `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
      this.persistPrComments(key, cx);
    }
    this.closePrBox(key);
  }

  deletePrComment(key, id, cx) {
    const c = this.prComments[key];
    if (!c) return;
    c.list = removeComment(c.list, id);
    if (this.prOpen[key]?.editId === id) this.closePrBox(key);
    this.persistPrComments(key, cx);
  }

  // Reply (D6): posts under the thread at once, then reloads the detail. A refusal shows under the thread and the
  // text stays in the box.
  postPrReply(key, threadId, text, cx) {
    const sel = this.selectedPr, p = this.profile, d = this.prDetails[key]?.data;
    const th = (d?.threads ?? []).find((x) => String(x.id) === String(threadId));
    if (!sel || !th || this.prReplying?.status === "busy") return;
    const R = this.prReplying = { key, id: String(threadId), status: "busy" };
    const io = this.io();
    cx.spawn(async (cx) => {
      try {
        await replyToPrThread(p, sel.account, sel.pr, d, th, text, io);
        if (this.prReplying === R) this.prReplying = null;
        if (this.prOpen[key]?.reply === threadId) this.closePrBox(key);
        if (this.selectedPr?.pr.key === key) this.fetchPr(cx, { force: true });
      } catch (e) {
        R.status = "error"; R.error = `Couldn't post the reply: ${e.message ?? e}`;
      }
      cx.notify();
    });
  }

  // Post review (D7), after Yes: one review with every saved comment, the verdict and the summary. Posted
  // comments leave this computer's list; a failure keeps them all.
  sendPrReview(cx) {
    const sel = this.selectedPr, p = this.profile, key = sel?.pr.key, d = this.prDetails[key]?.data;
    if (!d || this.prPosting?.status === "busy") return;
    const list = this.prComments[key]?.list ?? [], mine = Boolean(d.me && d.author?.id === d.me.id);
    const event = mine ? "comment" : (this.prVerdict[key] ?? "comment"), body = this.prSummary.value();
    this.prConfirm = null;
    if (!canPost(list, event, body)) return;
    const P = this.prPosting = { key, status: "busy" };
    const io = this.io(), posted = new Set(list.map((c) => c.id));
    cx.spawn(async (cx) => {
      try {
        const r = await postPrReview(p, sel.account, sel.pr, d, toReview(list, event, body), io);
        Object.assign(P, { status: "done", url: r?.url ?? d.url ?? null });
        const c = this.prComments[key];
        if (c) { c.list = c.list.filter((x) => !posted.has(x.id)); this.persistPrComments(key, cx); }
        if (this.selectedPr?.pr.key === key) { this.prSummary.set_value(""); this.fetchPr(cx, { force: true }); }
      } catch (e) {
        Object.assign(P, { status: "error", error: `Couldn't post the review: ${e.message ?? e}` });
        // Azure posts one thread per comment: the ones that went out leave the list, so a retry doesn't repeat them.
        const n = Number.isInteger(e?.posted) ? e.posted : 0, c = this.prComments[key];
        if (n > 0 && c) { const gone = new Set(list.slice(0, n).map((x) => x.id)); c.list = c.list.filter((x) => !gone.has(x.id)); this.persistPrComments(key, cx); }
      }
      cx.notify();
    });
  }

  // The viewed marks for the detail's head (D8): read from the PR's file, kept only when saved on the same head.
  // Without a head they live in memory only. Marks made while the file is read are kept.
  loadViewed(key, d, cx) {
    const head = d?.head ?? null, cur = this.prViewed[key];
    if (!head) {
      if (!cur || cur.head) this.prViewed[key] = { head: null, files: {}, file: null, text: null };
      return;
    }
    if (cur?.head === head) return;
    const name = d.viewedKey ? String(d.viewedKey).replace(/[^A-Za-z0-9._-]+/g, "_") : viewedKey(d); // a Task's diff: "task:<key>" (#57)
    const entry = { head, files: {}, file: `${viewedDir()}/${name}.json`, text: null };
    this.prViewed[key] = entry;
    cx.spawn(async (cx) => {
      let text = null, saved = null;
      try { text = await readTextFile(entry.file); } catch { /* none yet */ }
      try { saved = JSON.parse(text ?? "null"); } catch { /* unreadable: start over */ }
      entry.text = text;
      entry.files = { ...applyViewed(saved, head), ...entry.files };
      cx.notify();
    });
  }

  // Marks or unmarks one file, and saves at once when there is a head. Saves run one after another. Marks are
  // keyed by the path without a leading "/", so the API's Azure paths and the clone's match.
  toggleViewed(key, filePath, cx) {
    const v = (this.prViewed[key] ??= { head: null, files: {}, file: null, text: null }), path = barePath(filePath);
    if (v.files[path]) delete v.files[path]; else v.files[path] = true;
    cx.notify();
    if (!v.file) return;
    const before = v.saving ?? Promise.resolve();
    let done;
    v.saving = new Promise((r) => { done = r; });
    cx.spawn(async () => {
      await before;
      try { await this.saveViewed(v); } catch { /* the marks stay in memory */ }
      done();
    });
  }

  // Compare-and-swap on the text read before; on a conflict, read again and write once more.
  async saveViewed(v) {
    const text = JSON.stringify({ head: v.head, files: v.files }, null, 2);
    await fs.mkdir(viewedDir(), { recursive: true });
    try { await writeTextFile(v.file, text, v.text); } catch {
      const cur = await readTextFile(v.file);
      await writeTextFile(v.file, text, cur ?? null);
    }
    v.text = text;
  }

  // The rail's files in order: code, then tests, docs and generated files.
  railOrder(d) {
    const g = groupFiles(d?.files);
    return [...g.code, ...g.side];
  }

  // The overlay's file keys (D5): next and previous through the rail's order (previous from the first file is
  // the Overview), first is the Overview, last the last file. The Post review screen isn't in the order: next
  // from it goes to the first file, previous to the Overview.
  prFile(action) {
    const sel = this.selectedPr;
    if (!sel) return;
    const k = sel.pr.key, order = this.railOrder(this.prDetails[k]?.data).map((f) => f.path);
    const cur = this.prShown[k] ?? null, i = cur == null ? -1 : order.indexOf(cur);
    if (action === "first") this.prShown[k] = null;
    else if (action === "last") { if (order.length) this.prShown[k] = order[order.length - 1]; }
    else if (action === "next") { if (i + 1 < order.length) this.prShown[k] = order[i + 1]; }
    else if (action === "prev") this.prShown[k] = i <= 0 ? null : order[i - 1];
    this.reveal(`wf-pr-rail-list-${k}`, this.railAt[k]?.get(this.prShown[k] ?? null));
  }

  // A toast's click (#102): the cursor goes to the first toasted Pull Request still listed, in list order. Tried at
  // the list's first draw that has data, landed or not (#100, a draw before the cache read keeps it); a view switch or a
  // cursor key before then drops it. The landed key, for the draw to reveal.
  landPr(rows) {
    const land = this.prLand;
    if (land && land.until > Date.now() && !this.prs?.data) return null;
    this.prLand = null;
    if (!land || land.until <= Date.now()) return null;
    const hit = rows.find((r) => land.keys.includes(r.pr.key));
    if (!hit) return null;
    this.prCursor = hit.pr.key;
    return hit.pr.key;
  }

  // A key of the person's own moved the list's cursor: a pending landing or reveal must not move it back.
  ownPrMove() { this.prLand = null; this.prReveal = null; }

  // The Pull Request list's rows in draw order (D6): Mine, then Needs my review, then Recent (#101), each by Account then repo, as
  // prsView draws them. Each with its letter (D7): [{ account, pr, hint }].
  prListRows() {
    const p = this.profile, lists = this.prs?.data;
    if (!p || !lists) return [];
    const ok = lists.filter((l) => !l.error && this.signIn?.[l.account]?.ok !== false);
    const accounts = new Map(p.accounts.map((a) => [a.id, a]));
    const rows = [];
    for (const field of ["mine", "needsReview", "recent"]) {
      const from = field === "recent" ? ok.filter((l) => recentLoaded(accounts.get(l.account), l)) : ok;
      for (const l of from) for (const g of byRepo(l[field] ?? [], { opened: field === "recent" })) for (const pr of g.prs) rows.push({ account: l.account, pr });
    }
    const hints = assignLetters(rows.length, RESERVED);
    rows.forEach((r, i) => { r.hint = hints[i]; });
    return rows;
  }

  // Which keys apply (keys.js): the top layer now. `withHelp` false gives the layer under the "?" list.
  layerNow(withHelp = true) {
    if (withHelp && this.help) return "help";
    const pane = Boolean(this.paneFor);
    if (!pane && this.view === "settings") return "settings";
    if (this.askShown()) return "confirm"; // the move and Done confirms (#58)
    if (!pane && this.view === "tasks") {
      if (this.reviewConfirm) return "confirm";
      if (!this.taskPanel || !this.cursorTask()) return "tasks";
      return this.findFocus ? "findings" : "task";
    }
    if (pane || this.view === "prs") {
      const sel = this.selectedPr, k = sel?.pr.key;
      if (!k) return "prs";
      if (this.prConfirm === k) return "confirm";
      if (this.prShown[k] === REVIEW_SCREEN && this.canWritePr(sel.account, "postReview")) return "review";
      return "pr";
    }
    if (this.moveOpen) return "move";
    if (this.selected && this.launch?.key === this.selected.summary.key && this.tickets[this.launch.key]?.data) return this.launch.confirm ? "confirm" : "launch";
    if (this.selected) return "ticket";
    return "board";
  }

  // The "vimKeys" setting (D13): off, only arrows, home, end, enter, esc, shift-arrows, ctrl-n/ctrl-p and the
  // overlay's v/p/f work, and Pull Request rows have no letters.
  get vim() { return this.state.status === "ok" && this.state.vimKeys === true; }

  // What keyAction needs to know in `layer`, with the vim setting.
  keyFacts(layer) {
    return { ...this.layerFacts(layer), canNextReview: this.reviewRows().length > 0, nextProfile: this.nextProfileName(), vim: this.vim, copy: this.ui ? this.role : undefined, filled: Boolean(this.full) };
  }

  // The Profile P switches to, or null with one Profile.
  nextProfileName() {
    const s = this.state, names = s.status === "ok" ? s.profileNames : [];
    return names.length > 1 ? names[(names.indexOf(s.profile.name) + 1) % names.length] : null;
  }

  layerFacts(layer) {
    if (layer === "tasks" || layer === "task" || layer === "findings") { // Tasks need no Profile
      const cur = this.cursorTask();
      return { hasRows: this.taskColumns().some((c) => c.tasks.length > 0), canAdvance: Boolean(nextPhase(cur)), canKickback: canKickback(cur),
        canDiff: canDiff(cur), canTour: canTour(cur), canBoard: canReviewBoard(cur), hasFindings: (cur?.findings ?? []).length > 0, hasTicket: Boolean(cur?.ticket),
        hasMove: Boolean(cur?.moveAsk || cur?.behind) };
    }
    const p = this.profile;
    if (!p) return {};
    if (layer === "board" || layer === "ticket") {
      const b = this.board, data = b && this.boards[b.id]?.data;
      const hasRows = Boolean(data) && this.columnsOf(b, data).some((c) => c.tickets.length > 0);
      const cc = this.cursorCard(), tk = cc?.tk, full = tk ? this.tickets[tk.key]?.data : null;
      const open = layer === "ticket" && Boolean(full);
      return { hasRows, url: Boolean(full?.url ?? tk?.url), canLaunch: Boolean(tk), canMove: Boolean(tk) && this.canMove(b),
        canUpdate: open && this.canUpdate(b), canComment: open && this.canUpdate(b),
        ...(() => {
          const task = layer === "ticket" && this.selected ? this.taskForTicket(this.selected.boardId, this.selected.summary.id) : null;
          return { hasTask: Boolean(task), canAdvance: Boolean(nextPhase(task)), canKickback: canKickback(task) };
        })() };
    }
    if (layer === "launch") return { hasRows: this.launchRepos().length > 0 }; // the card's row cursor (#59 D4)
    if (layer === "prs") {
      const rows = this.prListRows(), cur = rows.find((r) => r.pr.key === this.prCursor);
      return { hasRows: rows.length > 0, url: Boolean(cur?.pr.url), canReview: Boolean(cur) };
    }
    if (layer === "pr" || layer === "review") {
      const sel = this.selectedPr, k = sel.pr.key, d = this.prDetails[k]?.data, shown = this.prShown[k] ?? null;
      const writable = this.canWritePr(sel.account, "postReview");
      // In "review", canPost is what wakes the Post button: the review is ready and nothing is posting.
      let ready = writable;
      if (layer === "review") {
        const mine = Boolean(d?.me && d.author?.id === d.me.id), verdicts = verdictsFor(mine);
        const event = verdicts.some((v) => v.event === this.prVerdict[k]) ? this.prVerdict[k] : "comment";
        ready = Boolean(d) && canPost(this.prComments[k]?.list ?? [], event, this.prSummary.value()) && this.prPosting?.status !== "busy";
      }
      return { pane: Boolean(this.paneFor), full: this.prFull, url: Boolean((d ?? sel.pr).url), canReview: true, canPost: ready,
        hasFile: shown != null && shown !== REVIEW_SCREEN };
    }
    return {};
  }

  // Every key (D5): Esc as the ladder always had it, then nothing while a text box has the keyboard; then a
  // letter toward a Pull Request row in the list, then keyAction. Handled keys stop here.
  onKey(e, cx) {
    if (e.key === "escape") { this.escape(cx); cx.stop_propagation(); cx.notify(); return; }
    if (this.typing) return; // keys in a text box are for the text
    this.keyPress(e, cx);
  }

  // Esc (D5), from a key press or, in the dialog, from STEP_BACK's action (the app closes a dialog on esc before the
  // mod hears of it, so the dialog binds esc while something is open). One esc acts once; an esc just after a step back
  // does not close the dialog.
  escape(cx) {
    const now = Date.now();
    if (now - (this.escAt ?? 0) < 40) return;
    this.escAt = now;
    {
      this.typed = "";
      const pane = Boolean(this.paneFor), prOn = pane || this.view === "prs", pk = this.selectedPr?.pr.key;
      // In a text box Esc only leaves it: a title edit is cancelled, a comment draft is kept.
      if (this.typing === "pr" || (prOn && pk && this.prOpen[pk])) {
        if (pk) this.closePrBox(pk); // the comment box: cancelled, before anything else (D5)
        this.typing = false; this.handle.focus();
      } else if (this.typing || this.kicking) {
        if (this.typing === "title") this.editing = null;
        if (this.typing === "kickback" || this.kicking) this.kicking = null; // the kickback box: cancelled
        if (this.typing === "reply") this.replying = null; // the reply box: cancelled
        this.typing = false;
        this.handle.focus();
      } else {
        const top = this.atTop();
        if (top && now - (this.steppedBack ?? 0) < 300) return;
        if (!top) this.steppedBack = now;
        this.closeStep(cx, { esc: true });
      }
    }
  }

  // At the top layer: nothing open that esc would step back from.
  atTop() {
    return !this.typing && !this.kicking && !this.help && ["board", "tasks", "prs"].includes(this.layerNow()) && !(this.selectedPr && this.prOpen[this.selectedPr.pr.key]);
  }

  keyPress(e, cx) {
    if (!this.handle.is_focused()) return; // a Settings box or another element has the keyboard
    const layer = this.layerNow(), m = e.modifiers ?? {};
    // A Pull Request row's letter (D7), as Dockr's panelKey: only letters no key of the list uses.
    if (layer === "prs" && this.vim && /^[a-z]$/.test(e.key) && !m.shift && !m.control && !m.alt && !m.platform && !RESERVED.includes(e.key)) {
      const rows = this.prListRows();
      const state = { at: Math.max(0, rows.findIndex((r) => r.pr.key === this.prCursor)), typed: this.typed };
      const nav = navigateByLetter(state, e, rows);
      this.typed = state.typed;
      if (nav === "hit") { const r = rows[state.at]; this.ownPrMove(); this.prCursor = r.pr.key; this.openPr(r.account, r.pr, cx); }
      if (nav === "hit" || nav === "done") { cx.stop_propagation(); cx.notify(); return; }
    }
    this.typed = "";
    const a = keyAction(layer, e.keystroke, this.keyFacts(layer));
    if (!a) return;
    cx.stop_propagation();
    this.doKey(layer, a.action, cx);
    cx.notify();
  }

  // One step back (Esc and q, D4): the top layer closes; at the top, Wayfindr hides.
  closeStep(cx, { esc = false } = {}) {
    const layer = this.layerNow(), k = this.selectedPr?.pr.key;
    if (layer === "help") this.help = false;
    else if (layer === "settings") this.showView(this.lastView === "settings" ? "board" : this.lastView, cx);
    else if (layer === "move") this.moveOpen = null;
    else if (layer === "launch") { if (this.launch?.adding) this.launch.adding = false; else this.launch = null; } // Add repo's list first (#59 D4)
    else if (layer === "confirm" && this.askShown()) this.answerAsk(false, cx);
    else if (layer === "confirm") { if (this.reviewConfirm) this.reviewConfirm = null; else if (this.launch?.confirm) this.launch.confirm = false; else this.prConfirm = null; }
    else if (layer === "findings") this.findFocus = false;
    else if (layer === "task") { this.taskPanel = false; this.findFocus = false; }
    else if (layer === "review") { this.prShown[k] = null; this.prConfirm = null; } // back to the Overview (D7)
    else if (layer === "pr") { if (!this.paneFor) this.closePr(); } // the pane copy (#30): nothing after its detail steps
    else if (layer === "ticket") this.closeTicket();
    else this.closeTop(cx, { esc });
  }

  // "Copied" in the legend's place for 2 s.
  flash(text, cx) {
    this.note = { text, until: Date.now() + 2000 };
    cx.spawn(async (cx) => { await cx.sleep(2050); cx.notify(); });
  }

  // What a key's action does (D10).
  doKey(layer, action, cx) {
    const sel = this.selectedPr, k = sel?.pr.key;
    const nav = action === "next" || action === "prev" || action === "first" || action === "last" || action === "open";
    if (action === "help") { this.help = true; return; }
    if (action === "hide") { this.help = false; return; }
    if (action === "fill") return this.toggleFill(); // the copy's own keys (#60)
    if (action === "movePane") return this.movePane(cx);
    if (action === "closeCopy") return this.closeTop(cx);
    if (action === "close" || action === "back" || action === "no") return this.closeStep(cx);
    if (action === "refresh") return layer === "pr" || layer === "review" ? this.fetchPr(cx, { force: true }) : this.reload(cx);
    if (action === "toggleView") { this.showView({ board: "tasks", tasks: "prs", prs: "board" }[this.view] ?? "board", cx); return; } // D9
    if (action === "prevView") { this.showView({ board: "prs", tasks: "board", prs: "tasks" }[this.view] ?? "board", cx); return; } // shift-tab: the view before
    if (action === "nextReview") return this.nextReview(layer, cx); // #103
    const onTasks = layer === "tasks" || layer === "task" || layer === "findings";
    if (action === "advance" || action === "kickback") {
      const shown = onTasks ? this.cursorTask() : this.selected && this.taskForTicket(this.selected.boardId, this.selected.summary.id);
      if (shown) this.gate(action, shown.key, cx);
      return;
    }
    if (layer === "findings") { // the Findings table (#57 D2)
      const task = this.cursorTask(), list = orderFindings(task?.findings), n = list.length;
      if (!n) return;
      const at = Math.min(this.findCursor, n - 1);
      if (action === "select") this.toggleFinding(task.key, findingId(list[at]));
      else this.findCursor = action === "first" ? 0 : action === "last" ? n - 1 : action === "next" ? Math.min(n - 1, at + 1) : action === "prev" ? Math.max(0, at - 1) : at;
      if (task && typeof this.findRowAt[task.key] === "number") this.reveal(`wf-taskp-body-${task.key}`, this.findRowAt[task.key] + Math.min(this.findCursor, n - 1));
      return;
    }
    if (layer === "confirm" && this.askShown()) { // the move and Done confirms (#58)
      if (action === "yes") this.answerAsk(true, cx);
      return;
    }
    if (layer === "confirm" && this.reviewConfirm) { // "Run the reviewers again?" (#57 D3)
      if (action === "yes") { const key = this.reviewConfirm.key; this.reviewConfirm = null; this.reviewBoard(key, cx, { confirmed: true }); }
      return;
    }
    if (layer === "tasks" || layer === "task") {
      if (action === "filter") { this.needsFilter = !this.needsFilter; return; }
      if (action === "findings") { this.findFocus = true; this.findCursor = 0; return; }
      if (action === "diff" || action === "tour" || action === "reviewers") { const cur = this.cursorTask(); if (cur) this.reviewAction(action, cur.key, cx); return; }
      if (action === "ticket") { const cur = this.cursorTask(); if (cur) this.openTaskTicket(cur, cx); return; }
      if (action === "move") { this.offerMove(this.cursorTask()); return; } // the Task panel's m (#58 D3)
      const was = this.taskCursor, task = this.tasksAct(action, cx);
      if (task?.key !== was) { this.findFocus = false; this.findCursor = 0; }
      if (task && action === "open") { this.taskPanel = true; this.findFocus = false; } // the Task panel (#57 D1)
      else if (task && action === "space") this.goToSpace(task.space, cx);
      return;
    }
    if (layer === "ticket" && action === "space") {
      const task = this.selected && this.taskForTicket(this.selected.boardId, this.selected.summary.id);
      if (task) this.goToSpace(task.space, cx);
      return;
    }
    if (layer === "confirm" && action === "yes" && this.launch?.confirm) { // "Launch again?" on a Done Task (#56 D12)
      const tk = this.tickets[this.launch.key]?.data;
      if (tk) this.startLaunch(tk, cx, { confirmed: true });
      return;
    }
    if (action === "profile") { cx.spawn(async (cx) => { await this.nextProfile(cx); cx.notify(); }); return; }
    if (action === "settings") { this.openSettings(cx); return; }
    if (layer === "board" || layer === "ticket") {
      if (nav || ["colPrev", "colNext", "moveLeft", "moveRight"].includes(action)) { this.boardAct(action, cx); return; }
      const cc = this.cursorCard();
      if (!cc) return;
      const { b, tk } = cc, full = this.tickets[tk.key]?.data;
      if (action === "browser" || action === "copy") {
        const url = full?.url ?? tk.url;
        if (!url) return;
        if (action === "browser") cx.open_url(url); else { cx.write_to_clipboard(url); this.flash("Copied", cx); }
      } else if (action === "launch") {
        if (this.selected?.summary.key !== tk.key) this.openTicket(b, tk, cx);
        this.openLaunch(full ?? tk, cx);
      } else if (action === "comment") this.commentBox.focus();
      else if (action === "edit") this.startEdit(tk, (full ?? tk).title);
      else if (action === "move") {
        const cols = this.moveCols(b, tk), cur = cols.findIndex((c) => c.here);
        this.moveOpen = tk.key; this.moveCursor = Math.max(0, cur);
      }
      return;
    }
    if (layer === "move") {
      const cc = this.cursorCard();
      if (!cc) return;
      const cols = this.moveCols(cc.b, cc.tk), n = cols.length;
      if (action === "next") this.moveCursor = Math.min(n - 1, this.moveCursor + 1);
      else if (action === "prev") this.moveCursor = Math.max(0, this.moveCursor - 1);
      else if (action === "first") this.moveCursor = 0;
      else if (action === "last") this.moveCursor = Math.max(0, n - 1);
      else if (action === "pick") {
        const c = cols[this.moveCursor];
        this.moveOpen = null;
        if (c && !c.here) this.moveCard(cc.b, cc.tk, c.id, cx);
      }
      return;
    }
    if (layer === "launch") {
      const L = this.launch, key = L?.key, tk = key && this.tickets[key]?.data, repos = this.launchRepos(), n = repos.length;
      if (action === "start" && tk) this.startLaunch(tk, cx);
      else if (L && n) { // the row cursor (#59 D4)
        const at = Math.min(L.cursor ?? 0, n - 1);
        if (action === "next") L.cursor = Math.min(n - 1, at + 1);
        else if (action === "prev") L.cursor = Math.max(0, at - 1);
        else if (action === "first") L.cursor = 0;
        else if (action === "last") L.cursor = n - 1;
        else if (action === "toggle") { const id = repos[at].id; L.selected = L.selected.includes(id) ? L.selected.filter((x) => x !== id) : [...L.selected, id]; }
      }
      return;
    }
    if (layer === "prs") {
      const rows = this.prListRows(), at = rows.findIndex((r) => r.pr.key === this.prCursor), cur = rows[at];
      if (nav && rows.length) {
        const i = action === "first" ? 0 : action === "last" ? rows.length - 1
          : action === "next" ? Math.min(rows.length - 1, at + 1) : action === "prev" ? Math.max(0, at - 1) : Math.max(0, at);
        this.ownPrMove();
        this.prCursor = rows[i].pr.key;
        this.reveal("wf-prs", this.prRowAt.get(this.prCursor));
        if (action === "open") this.openPr(rows[i].account, rows[i].pr, cx);
      } else if (cur && (action === "browser" || action === "copy") && cur.pr.url) {
        if (action === "browser") cx.open_url(cur.pr.url); else { cx.write_to_clipboard(cur.pr.url); this.flash("Copied", cx); }
      } else if (cur && action === "review") this.reviewActions(cur.account, cur.pr).start(cx);
      return;
    }
    if (!sel) return;
    if (nav) { this.prFile(action); return; }
    const d = this.prDetails[k]?.data, url = (d ?? sel.pr).url;
    if (action === "viewed") { const cur = this.prShown[k]; if (cur && cur !== REVIEW_SCREEN) this.toggleViewed(k, cur, cx); }
    else if (action === "checks") this.prShown[k] = null;
    else if (action === "post") this.prShown[k] = REVIEW_SCREEN;
    else if (action === "full") this.toggleFull();
    else if (action === "zoom") run("pane.zoom", {}); // the pane copy holds the keyboard, so the zoom is its own pane
    else if (action === "browser" && url) cx.open_url(url);
    else if (action === "copy" && url) { cx.write_to_clipboard(url); this.flash("Copied", cx); }
    else if (action === "review") this.reviewActions(sel.account, sel.pr).start(cx);
    else if (action === "ask") { this.prConfirm = k; if (this.prPosting?.key === k) this.prPosting = null; }
    else if (action === "yes") this.sendPrReview(cx);
  }

  // The legend at Wayfindr's foot while it holds the keyboard (D9): the few keys that apply now, the text
  // box's two while typing, every key in two columns after "?", or "Copied" for 2 s.
  keysFooter(t) {
    if (this.help && !this.typing) {
      const all = keyHints(this.layerNow(false), this.keyFacts(this.layerNow(false)));
      const rows = [...all.filter(([k]) => k !== "?"), ["?, q, esc", "hide this list"]];
      const half = Math.ceil(rows.length / 2);
      const col = (list) => v_flex().flex_1().min_w(0).gap(3).children(list.map(([k, what]) => h_flex().w_full().h(18).gap(8).items_center().text_size(11)
        .child(div().w(64).flex_none().font_semibold().text_color(t.accent).child(k))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(what))));
      return h_flex().id("wf-keys").w_full().flex_none().px(12).py(10).gap(14).items_start().border_t(1).border_color(t.border).bg(t.raised)
        .child(col(rows.slice(0, half))).child(col(rows.slice(half)));
    }
    const note = this.note && this.note.until > Date.now() ? this.note.text : null;
    const layer = this.layerNow();
    return h_flex().id("wf-legend").w_full().flex_none().px(12).py(8).border_t(1).border_color(t.border).bg(t.chrome)
      .child(note ? div().text_size(12).text_color(t.muted).child(note)
        : legend(t, this.typing ? [["ctrl-enter", "save"], ["esc", "back"]] : coreHints(layer, this.keyFacts(layer))));
  }

  // Whether the Account's Provider can post reviews or replies (#27).
  canWritePr(accountId, capability) {
    const a = this.profile?.accounts.find((x) => x.id === accountId);
    return Boolean(a) && can(providerFor(a), capability);
  }

  // A Ticket's images, saved under Herdr's home so image() can show them. Each shows as it arrives.
  fetchImages(p, b, ticket, io, cx) {
    cx.spawn(async (cx) => {
      // Once a session: images not saved again in 30 days go.
      if (!this.pruned) { this.pruned = true; try { await pruneImages(`${appHome()}/${IMAGE_DIR}`, io); } catch { /* next session */ } }
      await loadImages(p, b, ticket, `${appHome()}/${IMAGE_DIR}`, io, (url, name, error) => {
        this.images[url] = name ? { status: "ok", file: `${IMAGE_DIR}/${name}` } : { status: "error", error };
        cx.notify();
      }, { onStart: (url) => { if (!this.images[url]) this.images[url] = { status: "loading" }; } });
      cx.notify();
    });
  }

  selectBoard(id, cx) {
    this.closeTicket();
    save(`wayfindr.board.${this.profile.name}`, id);
    const e = this.boards[id];
    if (!e || e.status === "cached" || (e.status !== "loading" && due(e.tried, Date.now(), { showing: true }))) this.fetchBoard(this.board, cx);
    cx.notify();
  }

  // Confirms the Profile's runner can reach the CLIs Wayfindr signs in with.
  async check(cx) {
    const r = this.state.runner;
    this.checks = null;
    const version = async (cmd, args) => {
      const res = await r.run(cmd, args, { timeout: 20000 });
      return res.code === 0 ? { ok: true, text: res.stdout.split("\n")[0].trim() } : { ok: false, text: (res.stderr || res.stdout).trim().split("\n")[0] || `exit ${res.code}` };
    };
    const [gh, az] = await Promise.all([version("gh", ["--version"]), version("az", ["version", "--query", '"azure-cli"', "-o", "tsv"])]);
    this.checks = { gh, az };
    cx.notify();
  }

  async nextProfile(cx) {
    const s = this.state;
    if (s.status !== "ok") return;
    const names = s.profileNames;
    if (names.length < 2) { notify({ title: "Wayfindr", body: "Only one profile is configured.", level: "info" }); return; }
    await this.switchProfile(names[(names.indexOf(s.profile.name) + 1) % names.length], cx);
  }

  // Saves the choice as the config's activeProfile, so it holds across restarts, then shows it.
  async switchProfile(name, cx) {
    const s = this.state;
    if (s.status !== "ok" || name === s.profile.name || !s.profileNames.includes(name)) return;
    const updated = JSON.stringify({ ...s.config, activeProfile: name }, null, 2) + "\n";
    try { await writeTextFile(s.path, updated, s.text); } catch (e) {
      notify({ title: "Wayfindr", body: `Couldn't switch profile: ${e.message ?? e}`, level: "error" });
    }
    this.reload(cx);
  }

  // ---- Settings (#17): edits wayfindr.json. Each change is written at once, in order.

  openSettings(cx) {
    if (this.view !== "settings") this.lastView = this.view;
    this.view = "settings"; save(VIEW_KEY, "settings");
    this.settingsError = null;
    this.ensureInputs();
    this.loadSettings(cx);
  }

  // A search box per Account list. InputState needs a live host call, so never from render.
  ensureInputs() {
    for (const a of this.profile?.accounts ?? []) {
      const typed = a.provider === "azure" ? "project/repo" : "owner/name";
      for (const [kind, placeholder] of [["boards", "Search boards"], ["repos", "Search repos"], ["watch", `Search or type ${typed}`]]) {
        if (this.inputs[kind][a.id]) continue;
        const input = InputState.new({ placeholder });
        input.on("change", (_e, cx) => cx.notify());
        this.inputs[kind][a.id] = input;
      }
    }
  }

  // Whether part of an Account's Settings is folded away. Remembered per Profile and Account.
  // "" is the other Boards, "boards" and "repos" the whole cards, "repos.others" the other repos; "watch" and
  // "watch.others" the same for Watched repos.
  foldKey(a, part = "", profile = this.profile.name) { return `wayfindr.settings.fold.${profile}.${a.id}${part ? `.${part}` : ""}`; }

  startRename(name) {
    const input = InputState.new({ value: name, placeholder: "profile name" });
    input.on("submit", (_e, cx) => this.finishRename(cx));
    this.renaming = { name, input };
    input.focus();
  }

  // Renames the Profile in the file, then moves what is keyed by its name: the az login folder (through
  // that Profile's runner), the cache (copied: Herdr can't delete files, so the old one stays), and the
  // remembered Board and Mine choices.
  finishRename(cx) {
    const r = this.renaming, s = this.state;
    if (!r || s.status !== "ok") return;
    const from = r.name, to = r.input.value().trim();
    this.renaming = null;
    if (to === from) { cx.notify(); return; }
    const rawProfile = s.config.profiles?.[from];
    const platform = hostPlatform();
    this.saveConfig((raw) => edits.renameProfile(raw, from, to), cx, {
      after: async () => {
        const runner = from === s.profile.name ? s.runner : createRunner(rawProfile?.runner ?? defaultRunner(platform));
        const accounts = rawProfile?.accounts ?? [];
        try { await renameProfileData({ name: from, accounts }, to, { run: runner.run, fetch, profile: from }); } catch (e) {
          this.settingsError = `Renamed, but ${e.message ?? e}. Sign in again for ${to}.`;
        }
        try {
          const cache = await readTextFile(cacheFile(appHome(), from));
          if (cache != null) await writeTextFile(cacheFile(appHome(), to), cache, null);
        } catch { /* the cache is rebuilt on the next refresh */ }
        const key = (k) => `wayfindr.${k}.${from}`;
        const b = load(key("board"), null);
        if (b != null) save(`wayfindr.board.${to}`, b);
        for (const x of rawProfile?.boards ?? []) {
          const m = load(`wayfindr.mine.${from}.${x.id}`, null);
          if (m != null) save(`wayfindr.mine.${to}.${x.id}`, m);
        }
        for (const a of accounts) {
          for (const part of FOLD_PARTS) {
            const f = load(this.foldKey(a, part, from), null);
            if (f != null) save(this.foldKey(a, part, to), f);
          }
        }
      },
    });
  }

  // What each Account can offer: its Boards and its repos. Loaded once per open, or on Refresh.
  loadSettings(cx, force = false) {
    const p = this.profile;
    if (!p) return;
    const io = this.io();
    for (const a of p.accounts) {
      const f = (this.found[a.id] ??= {});
      const provider = providerFor(a);
      for (const [key, cap, fn] of [["boards", "boards", discoverBoards], ["repos", "repos", discoverRepos]]) {
        if (!can(provider, cap) || (!force && f[key] && f[key].status !== "error")) continue;
        f[key] = { status: "loading", data: f[key]?.data ?? null };
        cx.spawn(async (cx) => {
          let next;
          try { next = { status: "ok", data: await fn(a, io) }; } catch (e) { next = { status: "error", data: f[key]?.data ?? null, error: String(e.message ?? e) }; }
          if (this.profile?.name !== p.name || this.found[a.id] !== f) return;
          f[key] = next;
          cx.notify();
        });
      }
    }
    if (force) { this.statusLists = {}; if (this.statusOpen) this.loadStatuses(this.statusOpen, cx); }
  }

  loadStatuses(boardId, cx) {
    const p = this.profile, b = p?.boards.find((x) => x.id === boardId);
    if (!b) return;
    this.statusLists[boardId] = { status: "loading" };
    const io = this.io();
    cx.spawn(async (cx) => {
      let next;
      try { next = { status: "ok", data: await boardStatuses(p, b, io) }; } catch (e) { next = { status: "error", error: String(e.message ?? e) }; }
      if (this.profile?.name !== p.name) return;
      this.statusLists[boardId] = next;
      cx.notify();
    });
  }

  // Applies `change(rawConfig)` and writes it. A change that leaves the config invalid is refused.
  // Returns the refusal's message, else null (a failed write shows later, in settingsError).
  saveConfig(change, cx, { after = null } = {}) {
    const s = this.state;
    const base = s.status === "ok" ? s.config : s.status === "missing" ? {} : null;
    if (!base) return "the configuration isn't loaded";
    let raw;
    try { raw = change(base); } catch (e) { this.settingsError = String(e.message ?? e); cx.notify(); return this.settingsError; }
    const text = JSON.stringify(raw, null, 2) + "\n";
    const parsed = parseConfig(text, hostPlatform());
    if (parsed.errors.length) { this.settingsError = parsed.errors[0]; cx.notify(); return this.settingsError; }
    this.settingsError = null;
    this.confirm = null;
    const expected = s.status === "ok" ? s.text : null;
    // Another active Profile or runner needs a full reload. Otherwise the change applies in place.
    const reload = s.status !== "ok" || parsed.profile.name !== s.profile.name || parsed.profile.runner !== s.profile.runner;
    if (!reload && !after) {
      this.state = { ...s, text, config: parsed.config, profile: parsed.profile, profileNames: parsed.profileNames, vimKeys: parsed.vimKeys };
      if (this.prs) this.prs = { ...this.prs, status: "cached" }; // followed repos may have changed: refetch on show
    }
    // The chain only orders the file writes. What follows a write runs in this call's own task, with its own cx.
    const write = this.writes = (this.writes ?? Promise.resolve()).then(async () => {
      try { await writeTextFile(s.path, text, expected); return null; } catch (e) { return e; }
    });
    cx.spawn(async (cx) => {
      const failed = await write;
      if (failed) {
        this.settingsError = `Couldn't save (${failed.message ?? failed}). The file changed elsewhere, so it was read again.`;
        this.reload(cx); cx.notify(); return;
      }
      if (after) await after();
      if (reload || after) this.reload(cx);
      cx.notify();
    });
    cx.notify();
    return null;
  }

  // A remove button: the first click asks, the second removes.
  removeButton(id, t, onRemove) {
    const armed = this.confirm === id;
    return button(`wf-rm-${id}`, armed ? "Click again to remove" : "Remove", t, (cx) => {
      if (armed) onRemove(cx); else this.confirm = id;
      cx.notify();
    }, { on: armed });
  }

  // Under Background checks (#102, E3): New Pull Request toasts, indented, off while the checks are off, keeping its value.
  newPrToastsRow(p, t) {
    const n = p.notifications;
    return h_flex().pl(22).child(checkRow("wf-notify-newprs", n.newPullRequests, "New Pull Request toasts for watched repos", t,
      (cx) => this.saveConfig((raw) => edits.setNotifications(raw, p.name, { newPullRequests: !n.newPullRequests }), cx), { disabled: !n.enabled }));
  }

  settingsView(t) {
    const s = this.state, p = this.profile;
    const heading = (text) => div().pt(8).text_size(13).font_semibold().text_color(t.foreground).child(text);
    const note = (text, color = t.dim) => div().text_size(12).text_color(color).child(text);
    const card = (id, kids) => v_flex().id(id).p(12).gap(6).rounded(8).bg(t.surface).border_1().border_color(t.border).children(kids);
    const who = (a) => `${a.id} · ${a.provider === "azure" ? a.org : a.provider === "clickup" ? `ClickUp (token from ${a.tokenEnv ?? "CLICKUP_API_TOKEN"})` : a.login}`;
    const line = () => div().h(1).my(4).bg(t.border);
    // A clickable row that folds what follows it. Returns [row, folded].
    const fold = (id, a, part, label, color = t.muted) => {
      const folded = load(this.foldKey(a, part), "0") === "1";
      return [h_flex().id(id).gap(8).items_center().cursor_pointer()
        .on_mouse_down("left", stop).on_click((_e, cx) => { save(this.foldKey(a, part), folded ? "0" : "1"); cx.notify(); })
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(color).child(label))
        .child(div().text_size(12).text_color(t.dim).hover((x) => x.text_color(t.foreground)).child(folded ? "Show" : "Hide")), folded];
    };
    const out = [];
    if (this.settingsError) out.push(note(this.settingsError, t.blocked));

    // Vim keys (D13): the whole file's, above the Profiles.
    if (s.status === "ok") {
      out.push(card("wf-set-vim", [
        checkRow("wf-vim", this.vim, "Vim keys", t, (cx) => this.saveConfig((raw) => edits.setVimKeys(raw, !this.vim), cx)),
        note("j/k/h/l move, enter opens, q closes, ? lists every key, letters jump to Pull Requests"),
      ]));
    }

    // Window (D9, #60): how ctrl-shift-j opens Wayfindr, kept in Herdr's shared state (kit/open-as.js, openpane.js).
    const asTab = opensAsTab(MOD), asPane = opensAsPane(MOD), full = shared(FULL) === true;
    out.push(heading("Window"), card("wf-set-window", [
      checkRow("wf-open-tab", asTab, "Open as a tab (off: a full-screen dialog)", t, (cx) => { onOpenAsChange(MOD, OPEN_AS, !asTab, HOW); cx.notify(); }),
      checkRow("wf-open-pane", asPane, "Open as a pane in the current tab", t, (cx) => {
        setOpensAsPane(MOD, !asPane);
        if (!asPane && this.role === "dialog") this.movePane(cx); // as the tab row moves it, at once
        cx.notify();
      }),
      checkRow("wf-open-full", full, "Open the dialog in full screen", t, (cx) => {
        setShared(FULL, !full);
        if (this.role === "dialog") this.full = !full;
        cx.notify();
      }),
      note("ctrl-shift-j opens Wayfindr this way. The pane setting wins over the tab setting."),
    ]));

    // Profiles: order is the switcher's order.
    const names = s.profileNames ?? [];
    out.push(heading("Profiles"), note("Each Profile is a separate set of Accounts and Boards. Wayfindr shows one at a time, and the switcher lists them in this order."));
    out.push(card("wf-set-profiles", [
      ...names.flatMap((n, i) => {
        const renaming = this.renaming?.name === n;
        const row = h_flex().id(`wf-set-p-${n}`).gap(6).items_center()
          .when(renaming, (el) => el.child(field(this.renaming.input, t, 200))
            .child(button(`wf-ren-ok-${n}`, "Save", t, (cx) => this.finishRename(cx), { on: true }))
            .child(button(`wf-ren-no-${n}`, "Cancel", t, (cx) => { this.renaming = null; cx.notify(); }))
            .child(div().flex_1()))
          .when(!renaming, (el) => el.child(div().flex_1().text_size(12).text_color(t.foreground).child(n === p?.name ? `${n} (shown)` : n))
            .when(n !== p?.name, (r) => r.child(button(`wf-use-${n}`, "Show", t, (cx) => cx.spawn(async (cx) => { await this.switchProfile(n, cx); cx.notify(); }))))
            .child(button(`wf-ren-${n}`, "Rename", t, (cx) => { this.startRename(n); cx.notify(); })))
          .child(button(`wf-pu-${n}`, "↑", t, (cx) => this.saveConfig((raw) => edits.moveProfile(raw, n, -1), cx)))
          .child(button(`wf-pd-${n}`, "↓", t, (cx) => this.saveConfig((raw) => edits.moveProfile(raw, n, 1), cx)))
          .when(names.length > 1, (el) => el.child(this.removeButton(`profile-${n}`, t, (cx) => this.saveConfig((raw) => edits.removeProfile(raw, n), cx))));
        if (n !== p?.name) return [row];
        return [row, h_flex().child(checkRow("wf-notify", p.notifications.enabled,
          `Background checks every ${p.notifications.minutes} min with toasts for new reviews, assignments and watched repos' new Pull Requests`, t,
          (cx) => this.saveConfig((raw) => edits.setNotifications(raw, p.name, { enabled: !p.notifications.enabled }), cx))),
        this.newPrToastsRow(p, t)];
      }),
      h_flex().gap(8).items_center().child(field(this.inputs.profile, t, 200))
        .child(button("wf-add-profile", "Add profile", t, (cx) => {
          const name = this.inputs.profile.value().trim();
          this.saveConfig((raw) => {
            const next = edits.addProfile(raw, name);
            if (!names.length) next.activeProfile = name;
            return next;
          }, cx);
          this.inputs.profile.set_value("");
        })),
    ]));
    if (!p) return v_flex().id("wf-settings").size_full().min_h(0).p(16).gap(10).overflow_y_scrollbar().children(out);

    // Accounts
    out.push(heading(`Accounts in ${p.name}`), note("Wayfindr signs in through the gh and az CLIs, or a token it reads from an environment variable, and stores no secrets."));
    out.push(card("wf-set-accounts", [
      ...(p.accounts.length ? [] : [note("No accounts yet.")]),
      ...p.accounts.flatMap((a) => {
        const si = this.signIn?.[a.id];
        return [
          h_flex().id(`wf-set-a-${a.id}`).gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(who(a)))
            .child(div().text_size(11).text_color(si?.ok === false ? t.blocked : t.dim).child(si ? (si.ok ? "signed in" : "sign in needed") : ""))
            .child(this.removeButton(`account-${a.id}`, t, (cx) => this.saveConfig((raw) => edits.removeAccount(raw, p.name, a.id), cx))),
          ...(si && !si.ok ? [this.signInCard(t, a, si)] : []),
        ];
      }),
      h_flex().gap(8).items_center().child(field(this.inputs.gh, t))
        .child(button("wf-add-gh", "Add GitHub account", t, (cx) => {
          this.saveConfig((raw) => edits.addAccount(raw, p.name, { provider: "github", login: this.inputs.gh.value().trim() }), cx);
          this.inputs.gh.set_value(""); this.ensureInputs(); this.checkSignIn(cx); this.loadSettings(cx);
        })),
      h_flex().gap(8).items_center().child(field(this.inputs.ado, t))
        .child(button("wf-add-ado", "Add Azure account", t, (cx) => {
          this.saveConfig((raw) => edits.addAccount(raw, p.name, { provider: "azure", org: this.inputs.ado.value().trim() }), cx);
          this.inputs.ado.set_value(""); this.ensureInputs(); this.checkSignIn(cx); this.loadSettings(cx);
        })),
      h_flex().gap(8).items_center()
        .child(button("wf-add-cu", "Add ClickUp account", t, (cx) => {
          this.saveConfig((raw) => edits.addAccount(raw, p.name, { provider: "clickup" }), cx);
          this.ensureInputs(); this.checkSignIn(cx); this.loadSettings(cx);
        }))
        .child(note("Reads a personal token from CLICKUP_API_TOKEN in the runner's ~/.profile.")),
    ]));

    // Boards: one card per Account. Its followed Boards first, a line, then the others (foldable, searchable).
    out.push(heading("Boards"), note("Ticked Boards show in Wayfindr. With two or more, a switcher shows above the Board."));
    for (const a of p.accounts.filter((x) => can(providerFor(x), "boards"))) {
      const f = this.found[a.id]?.boards;
      const found = f?.data ?? [];
      const mine = p.boards.filter((b) => b.account === a.id);
      const cfgFor = (d) => mine.find((b) => edits.showsBoard(b, a.id, d, Boolean(d.teamDefault)));
      const search = this.inputs.boards[a.id];
      const unfollowed = found.filter((d) => !cfgFor(d));
      const others = edits.matchBoards(unfollowed, search?.value());
      const active = mine.flatMap((b) => {
        const open = this.statusOpen === b.id;
        const tracked = b.trackedStatuses?.length ?? 0;
        return [
          h_flex().id(`wf-set-ab-${b.id}`).gap(8).items_center()
            .child(checkRow(`wf-set-abc-${b.id}`, true, b.name ?? b.id, t, (cx) => this.saveConfig((raw) => edits.unfollowBoard(raw, p.name, b.id), cx)))
            .when(can(providerFor(a), "statuses"), (el) => el.child(button(`wf-st-${b.id}`,
              open ? "Done" : tracked ? `Edit displayed statuses (${tracked})` : "Edit displayed statuses", t,
              (cx) => { this.statusOpen = open ? null : b.id; if (this.statusOpen && !this.statusLists[b.id]) this.loadStatuses(b.id, cx); cx.notify(); },
              { on: open || tracked > 0 }))),
          ...(open ? [this.statusEditor(t, p, b)] : []),
        ];
      });
      const [cardRow, cardFolded] = fold(`wf-set-bc-${a.id}`, a, "boards", `${who(a)} · ${mine.length} followed`, t.foreground);
      const [othersRow, folded] = fold(`wf-set-bh-${a.id}`, a, "", `Other Boards${f?.status === "ok" ? ` · ${unfollowed.length}` : ""}`);
      out.push(card(`wf-set-boards-${a.id}`, [
        cardRow,
        ...(cardFolded ? [] : [
          ...(active.length ? active : [note("No Boards followed. Tick one below.")]),
          line(),
          othersRow,
          ...(folded ? [] : [
            ...(search ? [field(search, t)] : []),
            ...(f?.status === "loading" ? [note("Finding boards…")] : []),
            ...(f?.status === "error" ? [note(`Couldn't list boards: ${f.error}`, t.blocked)] : []),
            ...(f?.status === "ok" && !unfollowed.length ? [note(found.length ? "All followed." : "No boards found.")] : []),
            ...(unfollowed.length && !others.length ? [note("No match.")] : []),
            ...others.map((d) => h_flex().child(checkRow(`wf-set-bo-${a.id}-${found.indexOf(d)}`, false, d.title, t,
              (cx) => this.saveConfig((raw) => edits.followBoard(raw, p.name, a.id, d), cx)))),
          ]),
        ]),
      ]));
    }

    // Pull Request repos
    out.push(heading("Pull Request repos"), note("All: every repo's Pull Requests. Selected: only the ticked repos. Ignored: every repo except the ticked ones."));
    for (const a of p.accounts.filter((x) => can(providerFor(x), "repos"))) {
      const f = this.found[a.id]?.repos;
      const rf = repoFilter(a);
      const ticked = rf.mode === "all" ? [] : rf[rf.mode];
      const search = this.inputs.repos[a.id];
      const all = f?.data ?? [];
      // The ticked repos first, then the others to search. A ticked repo no longer listed still shows.
      const { rows, hidden } = edits.repoRows(all.filter((r) => !ticked.includes(r)), [], search?.value());
      const untickedCount = all.filter((r) => !ticked.includes(r)).length;
      const summary = rf.mode === "all" ? "all repos"
        : rf.mode === "selected" ? (ticked.length ? `only ${ticked.length} selected` : "nothing selected, so no Pull Requests")
        : `all but ${ticked.length} ignored`;
      const [cardRow, cardFolded] = fold(`wf-set-rc-${a.id}`, a, "repos", `${who(a)} · ${summary}`, t.foreground);
      const [othersRow, folded] = fold(`wf-set-rh-${a.id}`, a, "repos.others", `Other repos${f?.status === "ok" ? ` · ${untickedCount}` : ""}`);
      const tickLabel = rf.mode === "selected" ? "Selected repos" : "Ignored repos";
      out.push(card(`wf-set-repos-${a.id}`, [
        cardRow,
        ...(cardFolded ? [] : [
          h_flex().child(segmented(`wf-rm-${a.id}`, [["all", "All"], ["selected", "Selected"], ["ignored", "Ignored"]], rf.mode, t,
            (mode, cx) => this.saveConfig((raw) => edits.setRepoMode(raw, p.name, a.id, mode), cx))),
          ...(rf.mode === "all" ? [] : [
            note(tickLabel),
            ...(ticked.length ? ticked.map((r) => h_flex().child(checkRow(`wf-set-rt-${a.id}-${r}`, true, r, t,
              (cx) => this.saveConfig((raw) => edits.toggleRepo(raw, p.name, a.id, r), cx))))
              : [note(rf.mode === "selected" ? "None selected. Tick one below." : "None ignored. Tick one below.")]),
            line(),
            othersRow,
            ...(folded ? [] : [
              ...(search ? [field(search, t)] : []),
              ...(f?.status === "loading" ? [note("Listing repos…")] : []),
              ...(f?.status === "error" ? [note(`Couldn't list repos: ${f.error}`, t.blocked)] : []),
              ...(f?.status === "ok" && !untickedCount ? [note("All ticked.")] : []),
              ...(untickedCount && !rows.length ? [note("No match.")] : []),
              ...rows.map((r) => h_flex().child(checkRow(`wf-set-r-${a.id}-${r}`, false, r, t, (cx) => {
                const failed = this.saveConfig((raw) => edits.toggleRepo(raw, p.name, a.id, r), cx);
                if (!failed && rf.mode === "selected") this.autoClone(r, cx);
              }))),
              ...(hidden ? [note(`${hidden} more match. Search to narrow the list.`)] : []),
            ]),
          ]),
        ]),
      ]));
    }

    // Watched repos (#101): other people's new Pull Requests in them show under Recent.
    out.push(heading("Watched repos"), note("Other people's new Pull Requests in these repos show under Recent and toast once. Your own never do. The Pull Request repos filter does not apply here."));
    for (const a of p.accounts.filter((x) => can(providerFor(x), "repos"))) out.push(this.watchCard(a, t, { note, card, who, line, fold }));

    // Local clones: every Repo, then the Selected repos without one.
    const missing = this.missingClones(p);
    const c = this.clones;
    out.push(heading("Local clones"), note("A Review starts in the clone of the Pull Request's repo. Worktree: a new worktree. Branch: the branch checked out in the clone itself. Wranglr, Herdr, Beside or Folder: where the worktrees go."));
    out.push(card("wf-set-clones", [
      ...(p.repos.length || missing.length ? [] : [note("No clones yet.")]),
      ...p.repos.map((r) => {
        const placement = ["wranglr", "herdr", "beside"].includes(r.worktrees) ? r.worktrees : "folder";
        return v_flex().id(`wf-clone-${r.id}`).gap(4)
          .child(h_flex().gap(8).items_center()
            .child(stateMark("found", t))
            .child(v_flex().flex_1().min_w(0)
              .child(div().truncate().text_size(12).text_color(r.prRepo ? t.foreground : t.muted).child(r.prRepo ?? "Board clone"))
              .child(div().truncate().text_size(11).text_color(t.dim).child(r.path)))
            .child(segmented(`wf-co-${r.id}`, [["worktree", "Worktree"], ["branch", "Branch"]], r.checkout, t,
              (mode, cx) => this.saveConfig((raw) => edits.setRepoCheckout(raw, p.name, r.id, mode), cx)))
            .child(segmented(`wf-wp-${r.id}`, [["wranglr", "Wranglr"], ["herdr", "Herdr"], ["beside", "Beside"], ["folder", "Folder…"]], placement, t,
              (key, cx) => this.setPlacement(r.id, key, cx)))
            .child(button(`wf-clone-rm-${r.id}`, "Remove", t, (cx) => this.saveConfig((raw) => edits.removeRepo(raw, p.name, r.id), cx))))
          .when(placement === "folder", (el) => el.child(div().pl(16).truncate().text_size(11).text_color(t.dim).child(`Worktrees in ${r.worktrees}`)))
          .when(placement === "wranglr", (el) => el.child(div().pl(16).truncate().text_size(11).text_color(t.dim).child(`Worktrees by ${placementText("wranglr", this.wranglr)}`)));
      }),
      ...missing.flatMap(({ a, name, i }) => {
        const f = this.cloneFind[`${a.id}:${name}`];
        const st = this.cloneState(name);
        return [
          h_flex().id(`wf-nc-${a.id}-${i}`).gap(8).items_center()
            .child(stateMark(st.status, t))
            .child(h_flex().flex_1().min_w(0).gap(6).items_center()
              .child(div().min_w(0).truncate().text_size(12).text_color(t.foreground).child(name))
              .child(div().flex_none().text_size(12).text_color(st.status === "searching" ? t.working : stateColor(st.status, t)).child(STATE_TEXT[st.status] ?? "")))
            .child(button(`wf-find-${a.id}-${i}`, "Find", t, (cx) => this.findClone(a.id, name, cx)))
            .child(button(`wf-pick-${a.id}-${i}`, "Pick…", t, (cx) => this.pickClone(a.id, name, cx))),
          ...(st.status === "several" || st.status === "one" ? [v_flex().id(`wf-hits-${a.id}-${i}`).gap(4).items_start()
            .children(st.hits.map((h, j) => button(`wf-hit-${a.id}-${i}-${j}`, hitLabel(h, t), t, (cx) => {
              delete this.cloneFind[`${a.id}:${name}`];
              this.saveConfig((raw) => edits.addRepo(raw, p.name, { path: h.path, prRepo: name }).raw, cx);
            })))] : []),
          ...(f?.status === "error" ? [note(f.error, t.blocked)] : []),
        ];
      }),
      line(),
      h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(c?.status === "error" ? t.blocked : t.dim)
          .child(!c ? "Not scanned yet." : c.status === "loading" ? "Scanning…"
            : c.status === "error" ? c.error : `Scanned ${c.list.length} clones ${formatAge(Date.now() - c.at)}`))
        .child(button("wf-clones-scan", "Search all", t, (cx) => this.searchAll(cx))),
    ]));
    return v_flex().id("wf-settings").size_full().min_h(0).p(16).gap(10).overflow_y_scrollbar().children(out);
  }

  // An Account's Watched repos card (#101): the watched names ticked, then the other candidates to search, and a
  // typed name the lists don't have. Candidates: the Provider's repos, the Profile's clones' Pull Request repos that
  // are names for this Provider, and the repos in this Account's last list.
  watchCard(a, t, { note, card, who, line, fold }) {
    const p = this.profile, f = this.found[a.id]?.repos, watched = a.watch ?? [];
    const lower = (r) => String(r).toLowerCase(), isWatched = new Set(watched.map(lower));
    const last = (this.prs?.data ?? []).find((l) => l.account === a.id && !l.error);
    const listed = [...(f?.data ?? []), ...p.repos.map((r) => r.prRepo).filter((r) => validWatchName(a.provider, r)),
      ...["mine", "needsReview", "recent"].flatMap((k) => (last?.[k] ?? []).map((pr) => pr.repo))];
    const candidates = [...new Map(listed.map((r) => [lower(r), r])).values()].sort((x, y) => lower(x).localeCompare(lower(y)) || x.localeCompare(y));
    const unticked = candidates.filter((r) => !isWatched.has(lower(r)));
    const search = this.inputs.watch[a.id], q = String(search?.value() ?? "").trim();
    const { rows, hidden } = edits.repoRows(unticked, [], q);
    const full = watched.length >= MAX_WATCH;
    const known = candidates.some((r) => lower(r) === lower(q)) || isWatched.has(lower(q));
    const typedOk = Boolean(q) && !known && validWatchName(a.provider, q);
    const typedBad = q.includes("/") && !known && !validWatchName(a.provider, q);
    const toggle = (r) => (cx) => this.saveConfig((raw) => edits.toggleWatch(raw, p.name, a.id, r), cx);
    const [cardRow, cardFolded] = fold(`wf-set-wc-${a.id}`, a, "watch", `${who(a)} · ${watched.length ? `${watched.length} watched` : "none"}`, t.foreground);
    const [othersRow, folded] = fold(`wf-set-wh-${a.id}`, a, "watch.others", `Other repos${f?.status === "ok" ? ` · ${unticked.length}` : ""}`);
    return card(`wf-set-watch-${a.id}`, [
      cardRow,
      ...(cardFolded ? [] : [
        ...(watched.length ? watched.map((r, i) => h_flex().child(checkRow(`wf-set-wt-${a.id}-${i}`, true, r, t, toggle(r))))
          : [note(`None watched. Tick one below or type ${a.provider === "azure" ? "project/repo" : "owner/name"}.`)]),
        line(),
        othersRow,
        ...(folded ? [] : [
          ...(search ? [field(search, t, 260, { invalid: typedBad })] : []),
          ...(typedBad ? [note(watchNameHint(a.provider), t.blocked)] : []),
          ...(full ? [note(`${MAX_WATCH} watched, the most an Account can have. Untick one first.`)] : []),
          ...(f?.status === "loading" ? [note("Listing repos…")] : []),
          ...(f?.status === "error" ? [note(`Couldn't list repos: ${f.error}`, t.blocked)] : []),
          ...(f?.status === "ok" && !unticked.length ? [note("All ticked.")] : []),
          ...(unticked.length && !rows.length ? [note("No match.")] : []),
          // A valid name the lists don't have: the first row adds it.
          ...(typedOk ? [h_flex().child(checkRow(`wf-set-wtyped-${a.id}`, false, `Watch "${q}"`, t, (cx) => {
            if (!this.saveConfig((raw) => edits.toggleWatch(raw, p.name, a.id, q), cx)) search.set_value("");
          }, { disabled: full }))] : []),
          ...rows.map((r) => h_flex().child(checkRow(`wf-set-w-${a.id}-${candidates.indexOf(r)}`, false, r, t, toggle(r), { disabled: full }))),
          ...(hidden ? [note(`${hidden} more match. Search to narrow the list.`)] : []),
        ]),
      ]),
    ]);
  }

  // The Selected repos without a Repo: [{ a, name, i }], `i` the index within the account's list.
  missingClones(p) {
    const hasClone = (name) => p.repos.some((r) => r.prRepo && sameRepo(r.prRepo, name));
    return p.accounts.filter((a) => can(providerFor(a), "repos") && repoFilter(a).mode === "selected")
      .flatMap((a) => repoFilter(a).selected.filter((name) => !hasClone(name)).map((name, i) => ({ a, name, i })));
  }

  // A repo name's clone state in Settings: { status, hits }, status found | searching | unscanned | several | none | one.
  cloneState(name) {
    const p = this.profile;
    if (p?.repos.some((r) => r.prRepo && sameRepo(r.prRepo, name))) return { status: "found", hits: [] };
    const finding = Object.entries(this.cloneFind).some(([k, f]) => f?.status === "loading" && k.endsWith(`:${name}`));
    if (this.clones?.status === "loading" || finding) return { status: "searching", hits: [] };
    if (!this.clones || this.clones.status === "error") return { status: "unscanned", hits: [] };
    const hits = this.clonesOf(name);
    return { status: hits.length > 1 ? "several" : hits.length ? "one" : "none", hits };
  }

  // Settings' Worktree Placement: herdr or beside saves at once; folder asks for one (cancel keeps the old value).
  setPlacement(repoId, key, cx) {
    const pName = this.profile?.name;
    if (!pName) return;
    if (key !== "folder") { this.saveConfig((raw) => edits.setRepoWorktrees(raw, pName, repoId, key), cx); return; }
    cx.spawn(async (cx) => {
      const folder = await pickFolder({ prompt: `Worktrees folder for ${repoId}` });
      if (!folder || this.profile?.name !== pName) return;
      this.saveConfig((raw) => edits.setRepoWorktrees(raw, pName, repoId, folder), cx);
      cx.notify();
    });
  }

  // Settings' Search all: scans again, then saves each Selected repo's one clone, one save per name in sequence.
  searchAll(cx) {
    const pName = this.profile?.name;
    if (!pName) return;
    cx.spawn(async (cx) => {
      await this.scanClones(cx, { force: true });
      const p = this.profile;
      if (p?.name !== pName || this.clones?.status !== "ok") { cx.notify(); return; }
      for (const name of new Set(this.missingClones(p).map((m) => m.name))) {
        if (this.profile?.name !== pName) break;
        const hit = soleClone(this.clonesOf(name));
        if (!hit || this.cloneState(name).status === "found") continue;
        this.saveConfig((raw) => edits.addRepo(raw, pName, { path: hit.path, prRepo: name }).raw, cx);
      }
      cx.notify();
    });
  }

  // Settings' Find: scans again, then saves the one clone of `name`, or lists several.
  findClone(accountId, name, cx) {
    const pName = this.profile?.name, key = `${accountId}:${name}`;
    if (!pName) return;
    this.cloneFind[key] = { status: "loading" }; cx.notify();
    cx.spawn(async (cx) => {
      await this.scanClones(cx, { force: true });
      if (this.profile?.name !== pName) return;
      const hits = this.clonesOf(name);
      if (this.clones?.status === "error") this.cloneFind[key] = { status: "error", error: `Couldn't scan for clones: ${this.clones.error}` };
      else if (!hits.length) this.cloneFind[key] = { status: "none" };
      else if (!soleClone(hits)) this.cloneFind[key] = { status: "choose", hits };
      else {
        delete this.cloneFind[key];
        const failed = this.saveConfig((raw) => edits.addRepo(raw, pName, { path: hits[0].path, prRepo: name }).raw, cx);
        if (failed) this.cloneFind[key] = { status: "error", error: `Couldn't save the clone: ${failed}` };
      }
      cx.notify();
    });
  }

  // Settings' Pick…: a folder whose origin is `name`, saved as its Repo.
  pickClone(accountId, name, cx) {
    const pName = this.profile?.name, key = `${accountId}:${name}`;
    if (!pName) return;
    const io = this.io();
    cx.spawn(async (cx) => {
      const folder = await pickFolder({ prompt: `Pick your local clone of ${name}` });
      if (!folder || this.profile?.name !== pName) return;
      const wrong = await this.checkClone(folder, name, io);
      if (this.profile?.name !== pName) return;
      if (wrong) { this.cloneFind[key] = { status: "error", error: wrong }; cx.notify(); return; }
      delete this.cloneFind[key];
      const failed = this.saveConfig((raw) => edits.addRepo(raw, pName, { path: folder, prRepo: name }).raw, cx);
      if (failed) this.cloneFind[key] = { status: "error", error: `Couldn't save the clone: ${failed}` };
      cx.notify();
    });
  }

  // A repo just ticked in Selected mode: its one scanned clone becomes its Repo. Several or none wait for Settings.
  autoClone(name, cx) {
    const pName = this.profile?.name;
    if (!pName) return;
    cx.spawn(async (cx) => {
      await this.scanClones(cx);
      const p = this.profile;
      if (p?.name !== pName) return;
      const hits = this.clonesOf(name);
      if (!soleClone(hits) || p.repos.some((r) => r.prRepo && sameRepo(r.prRepo, name))) { cx.notify(); return; }
      this.saveConfig((raw) => edits.addRepo(raw, pName, { path: hits[0].path, prRepo: name }).raw, cx);
      cx.notify();
    });
  }

  // A Board's Tracked Statuses: ticked ones in Column order with up and down, then the rest.
  statusEditor(t, p, b) {
    const st = this.statusLists[b.id];
    const tracked = b.trackedStatuses ?? [];
    const set = (list, cx) => this.saveConfig((raw) => edits.setTrackedStatuses(raw, p.name, b.id, list), cx);
    const rest = (st?.data ?? []).filter((x) => !tracked.some((y) => y.toLowerCase() === x.toLowerCase()));
    return v_flex().id(`wf-st-ed-${b.id}`).ml(22).p(8).gap(2).rounded(6).bg(t.background).border_1().border_color(t.border)
      .child(div().text_size(11).text_color(t.dim).child(tracked.length ? "Each ticked status is one Column, in this order." : "None ticked: the Board's own Columns."))
      .when(st?.status === "loading", (el) => el.child(div().text_size(11).text_color(t.dim).child("Loading statuses…")))
      .when(st?.status === "error", (el) => el.child(div().text_size(11).text_color(t.blocked).child(`Couldn't list statuses: ${st?.error}`)))
      .children(tracked.map((x, i) => h_flex().id(`wf-st-t-${b.id}-${i}`).gap(4).items_center()
        .child(checkRow(`wf-st-c-${b.id}-${i}`, true, x, t, (cx) => set(edits.toggleStatus(tracked, x), cx)))
        .child(button(`wf-st-up-${b.id}-${i}`, "↑", t, (cx) => set(edits.move(tracked, i, -1), cx)))
        .child(button(`wf-st-dn-${b.id}-${i}`, "↓", t, (cx) => set(edits.move(tracked, i, 1), cx)))))
      .children(rest.map((x, i) => h_flex().child(checkRow(`wf-st-r-${b.id}-${i}`, false, x, t, (cx) => set(edits.toggleStatus(tracked, x), cx)))));
  }

  header(t) {
    const needs = (this.shownTasks ?? []).filter(needsYou).length; // the Needs you chip (D11)
    return h_flex().h(44).px(12).gap(10).flex_none().items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child("Wayfindr"))
      .child(segmented("wf-view", [["board", "Board"], ["tasks", "Tasks"], ["prs", "Pull Requests"]], this.view, t, (key, cx) => {
        this.showView(key, cx); cx.notify();
      }))
      .when(needs > 0, (el) => el.child(chip("wf-needs", t.blocked, `Needs you ${needs}`, t, (cx) => { this.needsFilter = true; this.showView("tasks", cx); cx.notify(); })))
      .when((this.reviewNow()?.count ?? 0) > 0, (el) => el.child(this.reviewChip(t)))
      .child(div().flex_1())
      .when(Boolean(this.profile) && this.state.profileNames.length > 1, (el) => el.child(segmented("wf-profiles",
        this.state.profileNames.map((n) => [n, n]), this.profile.name, t, (name, cx) => cx.spawn(async (cx) => { await this.switchProfile(name, cx); cx.notify(); }))))
      .child(h_flex().gap(2).items_center()
        .child(iconButton("wf-settings", "settings", t, (cx) => { this.openSettings(cx); cx.notify(); }, { on: this.view === "settings" }))
        .child(iconButton("wf-refresh", "refresh", t, (cx) => this.reload(cx)))
        .child(iconButton("wf-close", "close", t, (cx) => this.closeTop(cx))));
  }

  // The Review chip (#103): Needs my review Pull Requests changed since last opened. Its click lands on the first.
  reviewChip(t) {
    const n = this.reviewNow()?.count ?? 0;
    return chip("wf-review", t.accent, `Review ${reviewLabel(n)}`, t, (cx) => { this.gone = false; this.handle.focus(); this.nextReview("board", cx); cx.notify(); },
      { tooltip: `${n} Pull Requests ask for your review and changed since you opened them (n)` });
  }

  message(t, title, lines) {
    return v_flex().p(16).gap(8).max_w(720).child(div().text_size(14).font_semibold().text_color(t.foreground).child(title))
      .children(lines.map((l) => div().text_size(12).text_color(t.muted).child(l)));
  }

  boardView(t) {
    const p = this.profile, b = this.board;
    if (!b) {
      const c = this.checks;
      const check = (name, r) => r ? `${name}: ${r.ok ? r.text : `not reachable (${r.text})`}` : `${name}: checking…`;
      const bad = p.accounts.filter((a) => this.signIn?.[a.id]?.ok === false);
      return v_flex().p(16).gap(12)
        .child(this.message(t, "No Boards", [`Profile ${p.name} has no Boards. Add one under "boards" in ${this.state.path}.`, check("gh", c?.gh), check("az", c?.az)]).p(0))
        .children(bad.map((a) => this.signInCard(t, a, this.signIn[a.id])));
    }
    const entry = this.boards[b.id] ?? { status: "loading" };
    const mine = load(this.mineKey(b), "0") === "1";
    const title = b.name ?? entry.data?.title ?? b.id;
    const site = p.accounts.find((a) => a.id === b.account)?.provider;
    // The Board's phase to column map (#58 D1), checked against the columns it loaded with.
    const mapErrors = entry.data ? unknownColumns(b.columns, (b.trackedStatuses?.length ? trackColumns(entry.data, b.trackedStatuses) : entry.data).columns, `${b.id}.columns`) : [];

    const bar = h_flex().h(40).px(16).gap(10).flex_none().items_center()
      .when(p.boards.length > 1, (el) => el.child(segmented("wf-boards", p.boards.map((x) => [x.id, x.name ?? this.boards[x.id]?.data?.title ?? x.id]), b.id, t, (id, cx) => this.selectBoard(id, cx))))
      .when(p.boards.length <= 1, (el) => el.child(div().text_size(13).font_semibold().text_color(t.foreground).child(title)))
      .child(button("wf-mine", "Mine", t, (cx) => { save(this.mineKey(b), mine ? "0" : "1"); cx.notify(); }, { on: mine }))
      .when(Boolean(entry.data?.url), (el) => el.child(div().flex_none().text_size(12)
        .child(TextView.markdown(`wf-board-link-${b.id}`, link(`View in ${SITE[site] ?? "browser"}`, entry.data.url)))))
      .child(div().flex_1())
      .when(entry.status === "error" && Boolean(entry.data), (el) => el.child(div().min_w(0).text_size(12).text_color(t.blocked).truncate().child(`Couldn't refresh: ${entry.error}`)))
      .when(mapErrors.length > 0, (el) => el.child(div().min_w(0).text_size(12).text_color(t.blocked).truncate().child(mapErrors.join(" · "))))
      .when(entry.status === "loading" || Boolean(entry.at), (el) => el.child(div().flex_none().text_size(12).text_color(t.dim)
        .child(entry.status === "loading" ? (entry.data ? "Refreshing…" : "Loading…") : `Updated ${formatAge(Date.now() - entry.at)}`)));

    const account = p.accounts.find((a) => a.id === b.account);
    const si = account ? this.signIn?.[account.id] : null;
    let content;
    if (si && !si.ok) {
      content = v_flex().p(16).child(this.signInCard(t, account, si));
    } else if (!entry.data) {
      content = entry.status === "error" ? this.message(t, "Couldn't load this Board", [entry.error]) : skeletonColumns(t);
    } else {
      content = h_flex().id("wf-columns").size_full().min_w(0).min_h(0).px(16).pb(16).gap(12).items_start().overflow_x_scrollbar().when(this.scrolls.has("wf-columns"), (el) => el.track_scroll(this.scrolls.get("wf-columns")))
        .children(this.columnsOf(b, entry.data).map(({ column, tickets }, ci) =>
          v_flex().id(`wf-col-${column.id}`).w(COLUMN_W).flex_none().max_h_full().rounded(10).bg(t.chrome).border_1().border_color(t.border)
            .child(h_flex().h(36).px(12).gap(8).flex_none().items_center()
              .child(div().text_size(12).font_semibold().text_color(t.foreground).truncate().child(column.name))
              .child(div().text_size(11).text_color(t.dim).child(String(tickets.length))))
            .child(v_flex().id(`wf-col-body-${column.id}`).px(8).pb(8).gap(8).overflow_y_scrollbar().when(this.scrolls.has(`wf-col-body-${column.id}`), (el) => el.track_scroll(this.scrolls.get(`wf-col-body-${column.id}`)))
              .children(tickets.map((tk, ri) => card(tk, t, this.selected?.summary.key === tk.key, (cx) => { this.cursor = { board: b.id, col: ci, row: ri }; this.openTicket(b, tk, cx); },
                this.cursor?.board === b.id && this.cursor.col === ci && this.cursor.row === ri, this.taskForTicket(b.id, tk.id)))))));
    }
    const panel = this.selected?.boardId === b.id && !(si && !si.ok) ? this.ticketPanel(t) : null;
    // The detail panel takes the full height under the header, beside the Board's bar and Columns.
    return h_flex().size_full().items_start()
      // A click on the Board outside a card closes the detail panel. Cards and buttons stop their own.
      .child(v_flex().id("wf-board-area").flex_1().min_w(0).h_full()
        .on_click((_e, cx) => { if (this.moveOpen) this.moveOpen = null; else if (this.selected) this.closeTicket(); cx.notify(); })
        .child(bar).child(content))
      .when(Boolean(panel), (el) => el.child(panel));
  }

  canMove(b) {
    const a = this.profile.accounts.find((x) => x.id === b.account);
    return Boolean(a) && can(providerFor(a), "move");
  }

  // Moves a card (#15): shown in its new Column at once, then the Board reloads. A failure puts it back.
  // True when a write started.
  moveCard(b, summary, columnId, cx) {
    const entry = this.boards[b.id], data = entry?.data;
    if (!data || this.moving?.status === "busy") return false;
    let target;
    try { target = moveTarget(data, b, columnId); } catch (e) { this.moving = { key: summary.key, status: "error", error: String(e.message ?? e) }; return false; }
    const before = data.tickets.find((x) => x.key === summary.key);
    if (!before) return false;
    // Columns without states (GitHub, ClickUp) are the status themselves.
    const col = target.column;
    const status = target.status ?? (col?.states ? col.states[before.type] : col?.name) ?? before.status;
    const after = { ...before, columnId: col?.id ?? before.columnId, status };
    entry.data = { ...data, tickets: data.tickets.map((x) => (x.key === summary.key ? after : x)) };
    if (this.selected?.summary.key === summary.key) this.selected = { ...this.selected, summary: { ...this.selected.summary, ...after } };
    this.moving = { key: summary.key, status: "busy" };
    const io = this.io(), p = this.profile;
    cx.spawn(async (cx) => {
      try {
        await moveTicket(p, b, data, before, columnId, io);
        if (this.profile?.name === p.name) this.movedRecently[b.id] = { key: summary.key, columnId: after.columnId, status, until: Date.now() + 15000 };
        this.moving = null; this.moveOpen = null;
        delete this.tickets[summary.key]; // its Column changed: the detail reloads
        if (this.selected?.summary.key === summary.key) this.fetchTicket(cx);
      } catch (e) {
        if (this.profile?.name !== p.name) return; // a reload replaced the Profile meanwhile
        const cur = this.boards[b.id];
        if (cur?.data) cur.data = { ...cur.data, tickets: cur.data.tickets.map((x) => (x.key === summary.key ? before : x)) };
        if (this.selected?.summary.key === summary.key) {
          this.selected = { ...this.selected, summary: { ...this.selected.summary, columnId: before.columnId, status: before.status } };
        }
        this.moving = { key: summary.key, status: "error", error: `Couldn't move it: ${e.message ?? e}` };
        this.moveOpen = null;
      }
      if (this.profile?.name === p.name) this.fetchBoard(b, cx);
      cx.notify();
    });
    return true;
  }

  // The Move list's Columns for a card: [{ id, name, here }], `here` its current one. GitHub's "No Status" is not
  // a target: it shows only as the card's current Column.
  moveCols(b, sum) {
    const data = this.boards[b.id]?.data;
    if (!data) return [];
    const all = this.columnsOf(b, data), cur = all.find((x) => x.tickets.some((tk) => tk.key === sum.key))?.column.id;
    return all.map((x) => x.column).filter((c) => c.id !== NO_COLUMN || c.id === cur).map((c) => ({ id: c.id, name: c.name, here: c.id === cur }));
  }

  moveRow(t, b, sum) {
    const data = this.boards[b.id]?.data;
    if (!data || !this.canMove(b)) return null;
    const cols = this.moveCols(b, sum);
    const m = this.moving?.key === sum.key ? this.moving : null;
    const open = this.moveOpen === sum.key;
    const name = cols.find((c) => c.here)?.name ?? "—";
    const trigger = button("wf-move-trigger", h_flex().gap(6).items_center().child(name).child(svg("mods/workspace-chrome/chevron-down.svg").size(12)), t,
      (cx) => { this.moveOpen = open ? null : sum.key; this.moveCursor = Math.max(0, cols.findIndex((c) => c.here)); cx.notify(); }, { on: open });
    // The current Column shows selected and is not a target. The key cursor (j/k) has an accent border.
    const list = v_flex().id("wf-move-list").min_w(180).p(4).rounded(6).bg(t.popover).border_1().border_color(t.border).on_mouse_down("left", stop).on_scroll_wheel(stop)
      .children(cols.map((c, i) => {
        const here = c.here, keyed = this.kb && i === this.moveCursor;
        return h_flex().id(`wf-move-${c.id}`).px(10).h(26).items_center().rounded(4).text_size(12).border_1().border_color(keyed ? t.accent : t.popover)
          .text_color(here ? t.foreground : t.muted).when(here, (el) => el.bg(t.selected))
          .when(!here, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { this.moveOpen = null; this.moveCard(b, sum, c.id, cx); cx.notify(); }))
          .child(div().truncate().child(c.name));
      }));
    return v_flex().gap(6)
      .child(h_flex().gap(6).items_center()
        .child(div().w(84).flex_none().text_size(12).text_color(t.dim).child("Move to"))
        .child(Popup.new("wf-move-pop", trigger).anchor("bottom_left").when(open, (el) => el.content(list))))
      .when(m?.status === "busy", (el) => el.child(div().text_size(12).text_color(t.dim).child("Moving…")))
      .when(m?.status === "error", (el) => el.child(div().text_size(12).text_color(t.blocked).child(m.error)));
  }

  canUpdate(b) {
    const a = this.profile.accounts.find((x) => x.id === b.account);
    return Boolean(a) && can(providerFor(a), "update");
  }

  // Title editing (#16): an input in place of the title, saved with Enter or Save.
  startEdit(sum, title) {
    const input = InputState.new({ value: title });
    input.on("submit", (_e, cx) => { this.saveTitle(cx); cx.notify(); });
    input.on("focus", () => { this.typing = "title"; });
    input.on("blur", () => { this.typing = false; });
    this.editing = { key: sum.key, input, status: "idle" };
    input.focus();
  }

  saveTitle(cx) {
    const E = this.editing, sel = this.selected, p = this.profile;
    const b = p.boards.find((x) => x.id === sel?.boardId);
    if (!E || !b || E.status === "busy" || E.key !== sel.summary.key) return;
    const title = E.input.value().trim();
    E.status = "busy"; E.error = null;
    const io = this.io(), sum = sel.summary;
    cx.spawn(async (cx) => {
      try {
        await updateTicket(p, b, sum, { title }, io);
        if (this.editing === E) { this.editing = null; this.typing = false; }
        const entry = this.boards[b.id];
        if (entry?.data) entry.data = { ...entry.data, tickets: entry.data.tickets.map((x) => (x.key === sum.key ? { ...x, title } : x)) };
        if (this.selected?.summary.key === sum.key) { this.selected = { ...this.selected, summary: { ...this.selected.summary, title } }; this.fetchTicket(cx); }
      } catch (e) {
        E.status = "error"; E.error = `Couldn't save the title: ${e.message ?? e}`;
      }
      cx.notify();
    });
  }

  postComment(cx) {
    const sel = this.selected, p = this.profile, b = p.boards.find((x) => x.id === sel?.boardId);
    if (!b || this.commenting?.status === "busy") return;
    const text = this.commentBox.value().trim();
    if (!text) return;
    const C = this.commenting = { key: sel.summary.key, status: "busy" };
    const io = this.io(), sum = sel.summary;
    cx.spawn(async (cx) => {
      try {
        await commentOnTicket(p, b, sum, text, io);
        // The box is cleared only while it still holds this Ticket's draft. A draft put aside is
        // dropped when it is the text just posted.
        if (this.draftKey === sum.key && this.selected?.summary.key === sum.key) { this.commentBox.set_value(""); delete this.commentDrafts[sum.key]; }
        else if (this.commentDrafts[sum.key]?.trim() === text) delete this.commentDrafts[sum.key];
        if (this.commenting === C) this.commenting = null;
        if (this.selected?.summary.key === sum.key) this.fetchTicket(cx);
      } catch (e) {
        C.status = "error"; C.error = `Couldn't post the comment: ${e.message ?? e}`;
      }
      cx.notify();
    });
  }

  // Launch (#13, D5, D18). The repos offered are the Board's, else the Profile's.
  launchRepos() {
    const p = this.profile, b = p.boards.find((x) => x.id === this.selected?.boardId);
    const ids = b?.repos?.length ? b.repos : p.repos.map((r) => r.id);
    return ids.map((id) => p.repos.find((r) => r.id === id)).filter(Boolean);
  }

  launchTemplate() {
    const b = this.profile.boards.find((x) => x.id === this.selected?.boardId);
    return resolveTemplate(DEFAULT_LAUNCH, this.state.templates?.launch, b?.launch);
  }

  // The Launch card (#59 D2, D4): Wranglr's rule, the origins it needs that this session hasn't read (one call, the first
  // time), then the card script (one call). The clone scan starts for Add repo's list.
  openLaunch(tk, cx) {
    const repos = this.launchRepos();
    const key = this.selected.summary.key;
    this.launch = { key, ticket: { id: tk.id, title: tk.title }, selected: repos.map((r) => r.id), cursor: 0, adding: false, repos: null, folder: null, status: "idle" };
    this.scanClones(cx);
    this.loadLaunchCard(tk, cx);
  }

  // The card's rows from its script; again after Add repo saved a Repo (stale, once the reload has the new Profile).
  loadLaunchCard(tk, cx) {
    const repos = this.launchRepos(), key = this.launch.key, io = this.io();
    this.launch.stale = false;
    cx.spawn(async (cx) => {
      const wr = await this.readWranglr();
      let card = null;
      try { card = await existingWorktrees(ticketPrefix(tk), ticketFolder(tk), this.scriptRepos(repos), io, wr, await this.originsFor(repos, wr, io)); } catch { /* shown without paths */ }
      if (this.launch?.key !== key) return;
      this.launch.repos = card?.repos ?? []; this.launch.folder = card?.folder ?? null;
      cx.notify();
    });
  }

  // The Repos as the scripts take them.
  scriptRepos(repos) { return repos.map((r) => ({ path: r.path, name: repoName(r), worktrees: r.worktrees })); }

  // this.origins with the clones Wranglr's rule needs read in one call when any is missing (#59 D1). A failed read
  // leaves them unread: the placement falls back to the clone's name.
  async originsFor(repos, wr, io) {
    const want = originsToRead(repos, wr, this.origins);
    if (!want.length) return this.origins;
    try {
      const got = await readOrigins(want, io);
      for (const path of want) this.origins[path] = got[path] ?? "";
    } catch { /* read again next time */ }
    return this.origins;
  }

  // Adds a clone to the Profile and the Board, and selects it on the card. folder: a scanned clone, else (null) the
  // folder picker's choice.
  addLaunchRepo(cx, folder = null) {
    const boardId = this.selected?.boardId, name = this.profile.name, tk = this.launch?.ticket;
    if (this.launch) this.launch.adding = false;
    cx.spawn(async (cx) => {
      const path = folder ?? await pickFolder({ prompt: "Pick a local clone for this Board" });
      if (!path || this.profile?.name !== name) return; // none picked, or a reload replaced the Profile meanwhile
      let id = null;
      this.saveConfig((raw) => { const r = edits.addRepo(raw, name, { path, boardId }); id = r.id; return r.raw; }, cx, {
        after: () => {
          if (this.launch && id && !this.launch.selected.includes(id)) this.launch.selected.push(id);
          if (this.launch && tk) this.launch.stale = true; // its worktree row, once the reload has the Repo
        },
      });
    });
  }

  // Add repo's list (#59 D4): the scanned clones that are not Repos of the Profile yet.
  addableClones() {
    const have = new Set((this.profile?.repos ?? []).map((r) => pathKey(r.path)));
    return (this.clones?.list ?? []).filter((c) => c.kind !== "worktree" && !have.has(pathKey(c.path)));
  }

  // `confirmed`: Yes on "This Task is Done. Launch again?" (#56 D12).
  // One runner call before space.new (#59 D3): the Launch script makes the worktrees and spells the CLI's and the handoff
  // file's paths for the space's machine. The handoff file is written before the space opens; the first message names it.
  startLaunch(tk, cx, { confirmed = false } = {}) {
    const L = this.launch, p = this.profile;
    if (!L || L.status === "busy") return;
    // A second Launch selects the space it made (D18), found by the Ticket's id: a title edit renames the Ticket.
    const name = launchSpaceName(tk);
    const open = spaces().find((x) => x.name?.startsWith(`${tk.id} `) || x.name === name);
    if (open) { run("space.select", { id: open.id }); this.launch = null; this.leaveForSpace(); return; }
    const boardId = this.selected?.boardId, ref = { profile: p.name, board: boardId, id: String(tk.id) };
    const prior = this.priorTask(ref);
    if (prior?.phase === "done" && !confirmed) { L.confirm = true; return; }
    L.confirm = false;
    const repos = this.launchRepos().filter((r) => L.selected.includes(r.id));
    let argv;
    const tpl = this.launchTemplate();
    try { argv = agentArgv(tpl); } catch (e) { L.status = "error"; L.error = String(e.message ?? e); return; }
    const prefix = ticketPrefix(tk), folder = ticketFolder(tk), phases = phasesOf({ phases: tpl.phases });
    L.status = "busy"; L.message = repos.length ? "Making worktrees…" : "Starting…"; L.error = null;
    const io = this.io(), runner = p.runner, home = appHome().replace(/\\/g, "/");
    // The handoff file: the earlier Task's, else named after the Launch folder (the card's, an earlier Launch's by prefix).
    const handoff = prior?.handoff ?? handoffFile(home, L.folder ?? folder);
    const cli = `${home}/mods/wayfindr/wayfindr.mjs`;
    cx.spawn(async (cx) => {
      try {
        // An earlier Launch's folder and branch are reused when the title has changed since.
        const wr = await this.readWranglr();
        const origins = await this.originsFor(repos, wr, io);
        const made = await makeLaunchWorktrees(prefix, folder, this.scriptRepos(repos), io, wr, { origins, cli, handoff });
        const info = repos.map((r) => ({ id: r.id, branch: made.branch, worktree: made.worktrees?.[repoName(r)] ?? `${made.path}/${repoName(r)}` }));
        // On the runner's machine when Herdr has it (the agent runs there directly), else this computer.
        const target = spaceTarget(runner, hostPlatform(), p.machine, machines().map((m) => m.name), made.path, made.space, argv);
        // A relaunch tells the agent where the Task is (D12); a Done one starts over at its first phase.
        const phase = prior && phases.includes(prior.phase) ? prior.phase : phases[0];
        const resume = prior ? this.handoffResume(prior, phase, made.branch) : null;
        // The Task's key is its space's id, which space.new gives only after the message is sent: the file is written
        // again with the key once recordLaunchTask stores the Task.
        const text = handoffText({ heading: tk, ticket: tk, template: tpl, repos: info, key: null, phase, phases, resume,
          cli: made.cli ?? cli, board: handoffOf(tpl), now: Date.now() });
        let cur = null;
        try { cur = await readTextFile(handoff); } catch { cur = null; }
        await this.writeHandoff(handoff, text, cur);
        const spaceId = await this.newSpace({ name, ...target, task: launchPrompt(tk, tpl, made.handoff ?? handoff) });
        const folders = [...info.map((r) => r.worktree), made.path].filter(Boolean);
        this.recordLaunchTask(name, ref, cx, { spaceId, phases, folders, prior: resume ? prior : null, handoff, notes: made.notes,
          repos: info.map((r) => ({ name: r.id, worktree: r.worktree, branch: r.branch })), cli: made.cli ?? cli });
        if (this.launch === L) this.launch = null;
        this.leaveForSpace(); // the space is what you came for
      } catch (e) {
        L.status = "error"; L.error = `Launch failed: ${e.message ?? e}`;
      }
      cx.notify();
    });
  }

  // The machine the Launch space opens on, for the card's note: Herdr's name for it, or "this computer".
  launchMachine() {
    const p = this.profile;
    try { return spaceTarget(p.runner, hostPlatform(), p.machine, machines().map((m) => m.name), "", "", ["x"]).machine || "this computer"; } catch { return p.machine ?? "this computer"; }
  }

  // The card (#59 D4): the note line, one row per repo (checkbox, name, its worktree, exists or new), Add repo's list.
  launchCard(t, tk) {
    const L = this.launch, repos = this.launchRepos(), tpl = this.launchTemplate();
    const note = (text, color = t.dim) => div().text_size(12).text_color(color).child(text);
    const open = spaces().find((x) => x.name?.startsWith(`${tk.id} `) || x.name === launchSpaceName(tk));
    const row = (r) => L.repos?.find((x) => x.name === repoName(r)) ?? null;
    const toggle = (r) => { L.selected = L.selected.includes(r.id) ? L.selected.filter((x) => x !== r.id) : [...L.selected, r.id]; };
    const cursor = Math.min(L.cursor ?? 0, Math.max(0, repos.length - 1));
    const adds = this.addableClones(), scanning = this.clones?.status === "loading";
    const pickRow = (id, label, onClick) => h_flex().id(id).px(10).h(26).items_center().rounded(4).text_size(12).text_color(t.muted).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => { onClick(cx); cx.notify(); })
      .child(div().flex_1().min_w(0).truncate().text_ellipsis_start().child(label));
    const addList = v_flex().id("wf-launch-add-list").min_w(320).max_w(560).p(4).rounded(6).bg(t.popover).border_1().border_color(t.border).on_mouse_down("left", stop).on_scroll_wheel(stop)
      .when(scanning, (el) => el.child(h_flex().px(10).h(26).items_center().text_size(12).text_color(t.dim).child("Scanning…")))
      .children(adds.map((c, i) => pickRow(`wf-launch-add-${i}`, `${baseOf(c.path)} · ${c.path}`, (cx) => this.addLaunchRepo(cx, c.path))))
      .child(pickRow("wf-launch-add-pick", "Pick folder…", (cx) => this.addLaunchRepo(cx)));
    const addButton = button("wf-launch-add", "Add repo…", t, (cx) => { L.adding = !L.adding; if (L.adding) this.scanClones(cx); cx.notify(); }, { on: Boolean(L.adding) });
    return v_flex().id("wf-launch-card").p(12).gap(8).rounded(8).bg(t.surface).border_1().border_color(t.accent)
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child("Launch"))
      .child(note(open ? `The space "${open.name}" is open. Launch selects it.`
        : `Branch ${L.folder ?? ticketFolder(tk)} · ${tpl.agent}${tpl.model ? ` (${tpl.model})` : ""} · ${this.launchMachine()}`))
      .children(repos.length ? repos.map((r, i) => {
        const w = row(r), keyed = this.kb && i === cursor;
        return h_flex().id(`wf-launch-row-${r.id}`).gap(8).items_center().rounded(6).border_1().border_color(keyed ? t.accent : t.surface)
          .child(div().w(200).flex_none().child(checkRow(`wf-launch-r-${r.id}`, L.selected.includes(r.id), r.id, t, (cx) => { L.cursor = i; toggle(r); cx.notify(); })))
          .child(div().flex_1().min_w(0).truncate().text_ellipsis_start().text_size(11).text_color(t.dim).child(w?.path || (L.repos ? "" : "…")))
          .child(div().flex_none().pr(8).text_size(11).text_color(w?.exists ? t.foreground : t.dim).child(w ? (w.exists ? "exists" : "new") : ""));
      }) : [note("No repos for this Board yet. Add a local clone, or launch without one.")])
      .child(h_flex().gap(8).items_center()
        .child(Popup.new("wf-launch-add-pop", addButton).anchor("bottom_left").when(Boolean(L.adding), (el) => el.content(addList)))
        .child(div().flex_1())
        .when(L.status === "busy", (el) => el.child(note(L.message ?? "Working…")))
        .when(!L.confirm, (el) => el.child(button("wf-launch-go", open ? "Show space" : "Launch", t, (cx) => { this.startLaunch(tk, cx); cx.notify(); }, { on: true }))))
      .when(Boolean(L.confirm), (el) => el.child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(12).text_color(t.foreground).child("This Task is Done. Launch again?"))
        .child(button("wf-launch-no", "No", t, (cx) => { L.confirm = false; cx.notify(); }))
        .child(button("wf-launch-yes", "Yes", t, (cx) => { this.startLaunch(tk, cx, { confirmed: true }); cx.notify(); }, { on: true }))))
      .when(L.status === "error", (el) => el.child(note(L.error, t.blocked)));
  }

  // The clone index (#14): the git clones on this machine, scanned once per session. Resolves when the
  // scan ends, either way. A scan in flight is shared. `force` scans again after a finished one.
  scanClones(cx, { force = false } = {}) {
    const c = this.clones, p = this.profile;
    if (c?.status === "loading") return c.promise;
    if ((c?.status === "ok" && !force) || !p) return Promise.resolve();
    const roots = scanRoots({ folders: [...spaces().map((s) => s.folder), ...p.repos.map((r) => r.path)] });
    // The script scans the runner's home itself; on Windows the user's home is another folder, so it is a root too.
    const h = String(home() ?? "").replace(/[\\/]+$/, "");
    if (h && !roots.some((r) => r.toLowerCase() === h.toLowerCase())) roots.push(h);
    const io = this.io();
    const entry = { status: "loading", list: c?.list ?? [], error: null, at: c?.at ?? null };
    entry.promise = new Promise((resolve) => cx.spawn(async (cx) => {
      let next;
      try { next = { status: "ok", list: await listClones(roots, io), error: null, at: Date.now() }; }
      catch (e) { next = { status: "error", list: [], error: String(e.message ?? e), at: Date.now() }; }
      if (this.clones === entry) this.clones = next; // a reload meanwhile dropped this scan
      resolve();
      cx.notify();
    }));
    this.clones = entry;
    cx.notify();
    return entry.promise;
  }

  // The scanned clones of a Pull Request repo.
  clonesOf(prRepo) {
    return (this.clones?.list ?? []).filter((c) => c.repo && sameRepo(c.repo, prRepo));
  }

  // Saves a clone as the Profile's Repo for `prRepo`. Returns the Repo to use now and the save's refusal, if any.
  rememberClone(profileName, folder, prRepo, cx) {
    let id = null;
    const failed = this.saveConfig((raw) => { const r = edits.addRepo(raw, profileName, { path: folder, prRepo }); id = r.id; return r.raw; }, cx);
    return { failed, repo: { id: id ?? "repo", path: folder.replace(/[\\/]+$/, ""), prRepo, checkout: "worktree", worktrees: "wranglr" } };
  }

  // A picked folder's origin must be `prRepo`. Returns the error text, else null.
  async checkClone(folder, prRepo, io) {
    let origin;
    try { origin = await cloneOrigin(folder, io); } catch { return `${folder} isn't a git repository`; }
    if (!origin.repo || !sameRepo(origin.repo, prRepo)) return `${folder} clones ${origin.repo ?? origin.url ?? "nothing"}, not ${prRepo}`;
    return null;
  }

  // What a Pull Request row and the overlay's header need to start, choose a clone for, or cancel a Review.
  reviewActions(accountId, pr) {
    return {
      state: this.reviews[pr.key],
      start: (cx) => this.startReview(accountId, pr, cx),
      choose: (path, cx) => this.reviewWith(accountId, pr, path, cx),
      cancel: (cx) => { delete this.reviews[pr.key]; cx.notify(); },
    };
  }

  // The chooser's pick: saved as the Repo, then the Review starts with it.
  reviewWith(accountId, pr, path, cx) {
    const p = this.profile;
    if (!p) return;
    const failed = this.saveConfig((raw) => edits.addRepo(raw, p.name, { path, prRepo: pr.repo }).raw, cx);
    if (failed) { this.reviews[pr.key] = { status: "error", error: `Couldn't save the clone: ${failed}` }; cx.notify(); return; }
    delete this.reviews[pr.key];
    this.startReview(accountId, pr, cx);
  }

  // Review (#14, D15 to D17): the PR's clone from the Profile's repos, else the scanned clone, else asked for once.
  startReview(accountId, pr, cx) {
    if (this.reviews[pr.key]?.status === "busy") return;
    const name = reviewSpaceName(pr);
    const open = spaces().find((x) => x.name === name);
    if (open) {
      run("space.select", { id: open.id });
      // The pane too, unless the space has a Wayfindr pane already (#30).
      const repo = this.profile?.repos.find((r) => r.prRepo && sameRepo(r.prRepo, pr.repo));
      if (resolveTemplate(DEFAULT_REVIEW, this.state.templates?.review, repo?.review).pane !== false) this.openReviewPane(name, accountId, pr, cx);
      this.leaveForSpace(); return;
    }
    // The Profile as the Review started: a reload during an await must not mix in another's.
    const p = this.profile;
    if (!p) return;
    const st = this.reviews[pr.key] = { status: "busy", message: "Starting…" };
    const io = this.io(), runner = p.runner, templates = this.state.templates;
    const changed = (cx) => {
      if (this.profile?.name === p.name) return false;
      this.reviews[pr.key] = { status: "error", error: "The profile changed while finding the clone. Start the Review again." };
      cx.notify(); return true;
    };
    cx.spawn(async (cx) => {
      try {
        let repo = p.repos.find((r) => r.prRepo && sameRepo(r.prRepo, pr.repo));
        if (!repo) {
          st.message = "Looking for a clone…"; cx.notify();
          await this.scanClones(cx);
          if (changed(cx)) return;
          const hits = this.clonesOf(pr.repo);
          if (hits.length && !soleClone(hits)) { this.reviews[pr.key] = { status: "choose", hits }; cx.notify(); return; }
          let folder = hits[0]?.path;
          if (!folder) {
            st.message = "Pick its clone…"; cx.notify();
            folder = await pickFolder({ prompt: `Pick your local clone of ${pr.repo}` });
            if (changed(cx)) return;
            if (!folder) { delete this.reviews[pr.key]; cx.notify(); return; }
            st.message = "Checking the clone…"; cx.notify();
            const wrong = await this.checkClone(folder, pr.repo, io);
            if (changed(cx)) return;
            if (wrong) { this.reviews[pr.key] = { status: "error", error: wrong }; cx.notify(); return; }
          }
          const saved = this.rememberClone(p.name, folder, pr.repo, cx);
          // Not remembered, but this Review still goes ahead with the folder.
          if (saved.failed) st.error = `Couldn't save the clone: ${saved.failed}`;
          repo = saved.repo;
        }
        st.message = "Reading the Pull Request…"; cx.notify();
        const info = await loadReviewInfo(p, accountId, pr, io);
        st.message = "Making the worktree…"; cx.notify();
        const tpl = resolveTemplate(DEFAULT_REVIEW, templates?.review, repo.review);
        const wr = await this.readWranglr();
        const made = await makeReviewWorktree(reviewFolder(pr), { ...repo, name: repoName(repo) }, info.branch, io, repo.checkout ?? "worktree", wr);
        const target = spaceTarget(runner, hostPlatform(), p.machine, machines().map((m) => m.name), made.path, made.space, agentArgv(tpl));
        run("space.new", { name, ...target, task: reviewPrompt(pr, info, made.path, tpl) });
        if (tpl.pane !== false) this.openReviewPane(name, accountId, pr, cx);
        this.leaveForSpace();
        const notes = [...(st.error ? [st.error] : []), ...(made.notes?.length ? [`Note: ${made.notes.join(" ")}`] : [])];
        if (notes.length) this.reviews[pr.key] = { status: "error", error: notes.join(" ") };
        else delete this.reviews[pr.key];
      } catch (e) {
        this.reviews[pr.key] = { status: "error", error: `Review failed: ${e.message ?? e}` };
      }
      cx.notify();
    });
  }

  // Review's Pull Request pane (#30): a Wayfindr copy showing the PR, split right of the space's first terminal
  // pane. Waits up to 15 s for the space and its terminal; then quietly gives up (the user can split by hand).
  // One Wayfindr pane per space: none is added when one is there.
  openReviewPane(name, accountId, pr, cx) {
    cx.spawn(async (cx) => {
      for (const end = Date.now() + 15_000; Date.now() < end; await cx.sleep(250)) {
        const spot = reviewPaneSpot(spaces(), panes(), name);
        if (spot?.wayfindr) return;
        if (spot?.terminal) {
          run("pane.split", { pane: spot.terminal, direction: "right", mod: "wayfindr", props: { pr: { account: accountId, pr } } });
          const tab = panes().find((p) => p.pane === spot.terminal)?.tab;
          if (tab) await this.updatePanes((rec) => addPane(rec, tab, { space: name, account: accountId, pr, at: Date.now() }));
          return;
        }
      }
    });
  }

  // panes.json (#30), read-modify-write with compare-and-swap as saveCache. Best effort.
  async updatePanes(update) {
    const path = panesFile(appHome());
    for (let i = 0; i < 2; i++) {
      let cur = null;
      try { cur = await readTextFile(path); } catch { /* unreadable: start over */ }
      try { await writeTextFile(path, serializePanes(update(parsePanes(cur))), cur); return; } catch { /* stale snapshot */ }
    }
  }

  // This copy's own id (its localStorage, so a reload keeps it), registered in the shared COPIES map with
  // entries older than the window dropped.
  registerCopy() {
    let id = null;
    try { id = localStorage.getItem("wayfindr.copyId"); } catch { /* no storage */ }
    if (!id) { id = `${Date.now()}-${Math.random()}`; try { localStorage.setItem("wayfindr.copyId", id); } catch { /* no storage */ } }
    this.copyId = id;
    this.touchCopies((m) => { m[id] = Date.now(); });
  }

  touchCopies(change) {
    const now = Date.now(), cur = shared(COPIES), next = {};
    for (const [k, at] of Object.entries(cur && typeof cur === "object" ? cur : {})) if (typeof at === "number" && now - at < COPY_WINDOW_MS) next[k] = at;
    change(next);
    setShared(COPIES, next);
  }

  proplessCopies() {
    const now = Date.now(), cur = shared(COPIES);
    return Object.values(cur && typeof cur === "object" ? cur : {}).filter((at) => typeof at === "number" && now - at < COPY_WINDOW_MS).length;
  }

  // A copy started without pr or overlay props is the main copy or a Review pane that lost its props in a
  // restart; it can't tell which by itself. For 20 s it does two things each second. It reads props() again:
  // a pane on another machine can get its props after the view exists, and then it becomes that pane. And,
  // from the third second, when panes() lists a Wayfindr pane in a tab panes.json recorded and more than
  // one copy without props is registered (the main copy is one), it asks for a re-make.
  lookForOrphans(cx) {
    cx.spawn(async (cx) => {
      let rec = null;
      try { rec = parsePanes(await readTextFile(panesFile(appHome()))); } catch { /* no record: only the props re-read */ }
      const recorded = rec && Object.keys(rec.panes).length > 0;
      for (let i = 0; i < 20; i++) {
        const pp = props()?.pr;
        if (pp && typeof pp === "object" && typeof pp.account === "string" && pp.pr && typeof pp.pr.key === "string") {
          this.paneFor = { account: pp.account, pr: pp.pr };
          this.touchCopies((m) => { delete m[this.copyId]; });
          this.initPane(cx, { loop: false });
          cx.notify();
          return;
        }
        if (recorded && i >= 2 && recordedPanes(rec, panes()).length && this.proplessCopies() > 1) { setShared(ORPHAN, { n: Date.now() }); return; }
        await cx.sleep(1000);
      }
    });
  }

  // Every non-pane copy runs this; the wayfindr.remake claim lets one act per ask. It closes the Wayfindr
  // panes in recorded tabs and splits each again with its recorded props, so a re-made pane has its props
  // again. Records whose tab is gone are pruned. A second ask within 10 s of a re-make is only marked.
  remakeIfAsked(cx) {
    const o = shared(ORPHAN);
    if (!o?.n || o.n === this.orphanSeen) return;
    this.orphanSeen = o.n;
    const done = shared(REMAKE);
    if (done?.n === o.n) return;
    const me = `${Date.now()}-${Math.random()}`;
    const recent = done?.at && Date.now() - done.at < 10_000;
    setShared(REMAKE, { n: o.n, by: me, at: recent ? done.at : Date.now() });
    if (recent) return;
    cx.spawn(async (cx) => {
      await cx.sleep(150);
      if (shared(REMAKE)?.by !== me) return; // another copy claimed it
      let rec;
      try { rec = parsePanes(await readTextFile(panesFile(appHome()))); } catch { return; }
      const plan = remakePlan(rec, spaces(), panes());
      await this.updatePanes((r) => prunePanes(r, tabIdsOf(spaces())));
      // Splits first, closes last: this copy may be one of the panes it closes.
      for (const step of plan) run("pane.split", step.split);
      for (const step of plan) for (const pane of step.close) run("pane.close", { pane });
    });
  }

  titleRow(t, sum, tk) {
    const title = (tk ?? sum).title, E = this.editing?.key === sum.key ? this.editing : null;
    const b = this.profile.boards.find((x) => x.id === this.selected.boardId);
    if (E) {
      return v_flex().gap(6)
        .child(h_flex().gap(6).items_center().child(field(E.input, t, 300))
          .child(button("wf-title-save", E.status === "busy" ? "Saving…" : "Save", t, (cx) => { this.saveTitle(cx); cx.notify(); }, { on: true }))
          .child(button("wf-title-cancel", "Cancel", t, (cx) => { this.editing = null; this.typing = false; cx.notify(); })))
        .when(E.status === "error", (el) => el.child(div().text_size(12).text_color(t.blocked).child(E.error)));
    }
    return h_flex().gap(8).items_start()
      .child(div().flex_1().min_w(0).text_size(16).font_semibold().text_color(t.foreground).child(title))
      .when(Boolean(tk) && Boolean(b) && this.canUpdate(b), (el) => el.child(button("wf-title-edit", "Edit", t, (cx) => { this.startEdit(sum, title); cx.notify(); })));
  }

  commentForm(t, k) {
    const C = this.commenting?.key === k ? this.commenting : null;
    return v_flex().gap(6)
      .child(div().on_mouse_down("left", stop).rounded(6).border(1).border_color(t.input).bg(t.background).p(6).text_size(12).text_color(t.foreground)
        .child(Textarea.new(this.commentBox).w_full()))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(12).text_color(C?.status === "error" ? t.blocked : t.dim).child(C?.status === "error" ? C.error : ""))
        .child(button("wf-comment-post", C?.status === "busy" ? "Posting…" : "Post comment", t, (cx) => { this.postComment(cx); cx.notify(); }, { on: true })));
  }

  // The detail panel (D11, D23): the summary shows at once, the rest when the Ticket arrives.
  ticketPanel(t) {
    const sum = this.selected.summary;
    const entry = this.tickets[sum.key] ?? { status: "loading" };
    const tk = entry.data;
    const k = sum.key;
    const md = (id, text) => div().text_size(13).text_color(t.foreground).child(TextView.markdown(`wf-${id}-${k}`, text).selectable(true));
    // Text with its images shown in place. One not saved (yet) shows as a link.
    const pic = (url, alt) => {
      const im = this.images[url];
      if (im?.status === "ok") return div().max_w_full().rounded(6).overflow_hidden().border_1().border_color(t.border).child(image(im.file).max_w_full());
      return div().text_size(12).text_color(t.dim).child(im?.status === "error" ? `Couldn't load image: ${im.error}` : `Loading ${alt || "image"}…`);
    };
    const rich = (id, text) => {
      const parts = [];
      let at = 0, n = 0;
      for (const m of String(text).matchAll(IMAGE_MD)) {
        const before = text.slice(at, m.index);
        if (before.trim()) parts.push(md(`${id}-${n++}`, before));
        const alt = m[1].replace(/\\(.)/g, "$1");
        parts.push(this.images[m[2]] ? pic(m[2], alt) : md(`${id}-${n++}`, link(alt || "image", m[2])));
        at = m.index + m[0].length;
      }
      if (String(text).slice(at).trim() || !parts.length) parts.push(md(`${id}-${n}`, String(text).slice(at)));
      return v_flex().gap(8).children(parts);
    };
    const section = (title) => div().pt(8).text_size(11).font_semibold().text_color(t.dim).child(title.toUpperCase());
    const row = (label, value) => h_flex().gap(8).items_start().text_size(12)
      .child(div().w(84).flex_none().text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(value || "—"));

    const head = h_flex().h(40).px(14).gap(8).flex_none().items_center().border_b(1).border_color(t.border)
      .child(div().text_size(12).text_color(t.muted).truncate().child(`${(tk ?? sum).id} · ${(tk ?? sum).type}`))
      .child(div().flex_1())
      .when(entry.status === "loading", (el) => el.child(div().text_size(12).text_color(t.dim).child("Loading…")))
      .when(Boolean(tk), (el) => el.child(button("wf-launch", this.launch?.key === k ? "Cancel launch" : "Launch", t,
        (cx) => { if (this.launch?.key === k) this.launch = null; else this.openLaunch(tk, cx); cx.notify(); }, { on: this.launch?.key === k })))
      .child(button("wf-ticket-close", "Close", t, (cx) => { this.closeTicket(); cx.notify(); }));

    const body = v_flex().id(`wf-ticket-body-${k}`).flex_1().min_h(0).p(14).gap(10).overflow_y_scrollbar()
      .child(this.titleRow(t, sum, tk))
      .when(entry.status === "error", (el) => el.child(div().text_size(12).text_color(t.blocked).child(entry.error)))
      .when(!tk && entry.status === "loading", (el) => el.child(skeletonTicket(t)));
    const ub = this.profile.boards.find((x) => x.id === this.selected.boardId);
    const task = this.taskForTicket(this.selected.boardId, sum.id);
    if (tk && this.launch?.key === k) body.child(this.launchCard(t, tk));
    const mb = this.profile.boards.find((x) => x.id === this.selected.boardId);
    // Below "Open in browser" once the Ticket is here (the skeleton's bar holds its place), else after the error.
    const mr = mb && (tk || entry.status !== "loading") ? this.moveRow(t, mb, sum) : null;
    if (mr && !tk) body.child(mr);
    if (tk) {
      body
        .child(v_flex().gap(6)
          .child(row("Column", tk.column))
          .child(row("Assignees", tk.assignees.map((a) => a.name).join(", ")))
          .child(row("Tags", tk.tags.join(", ")))
          .child(row("Priority", tk.priority))
          .child(row("Parent", tk.parent ? `${tk.parent.id} ${tk.parent.title}` : null))
          .children((tk.fields ?? []).map((f) => row(f.label, f.value)))) // the Provider's other fields (#59)
        .when(Boolean(tk.url), (el) => el.child(md("url", link("Open in browser", tk.url))))
        .when(Boolean(mr), (el) => el.child(mr))
        .child(section(tk.descriptionLabel ?? "Description"))
        .child(tk.description.trim() ? rich("desc", tk.description) : div().text_size(12).text_color(t.dim).child("No description."))
        .when(tk.acceptanceCriteria != null, (el) => el.child(section("Acceptance criteria")).child(rich("ac", tk.acceptanceCriteria ?? "")))
        .when((tk.images ?? []).length > 0, (el) => el.child(section(`Attached images (${tk.images.length})`))
          .children(tk.images.map((im) => v_flex().gap(4).child(div().text_size(11).text_color(t.dim).child(im.name)).child(pic(im.url, im.name)))))
        .child(section(`Pull requests (${tk.pullRequests.length})`))
        .when(tk.pullRequests.length > 0, (el) => el.child(md("prs", tk.pullRequests
          .map((pr) => `- ${link(`${pr.id} ${pr.title}`, pr.url)}${pr.draft || pr.state ? ` · ${pr.draft ? "draft" : pr.state}` : ""}`).join("\n"))))
        .when(Boolean(task), (el) => el.child(section("Task")).child(this.taskSection(t, task, row)))
        .child(section(`Comments (${tk.comments.length + tk.moreComments})`))
        .when(Boolean(ub) && this.canUpdate(ub), (el) => el.child(this.commentForm(t, k)))
        .when(tk.moreComments > 0, (el) => el.child(md("more", link(tk.moreComments === 1 ? "1 older comment" : `${tk.moreComments} older comments`, tk.url))))
        .children(tk.comments.map((c, i) => v_flex().gap(4).p(10).rounded(8).bg(t.surface).border_1().border_color(t.border)
          .child(div().text_size(11).text_color(t.dim).child(`${c.author} · ${String(c.createdAt ?? "").slice(0, 10)}`))
          .child(rich(`c${i}`, c.body))));
    }
    // Wheel events end here: the panel's own scroll area has had them, the Board under it must not.
    return v_flex().id("wf-ticket").w(PANEL_W).flex_none().h_full().bg(t.chrome).border_l(1).border_color(t.border).on_scroll_wheel(stop)
      .child(head).child(body);
  }

  // The Tasks view's columns (D9): one per phase, each in inbox order; only the Tasks that need you with the filter on.
  taskColumns() {
    const list = orderForInbox((this.viewTasks ?? []).filter((x) => !this.needsFilter || needsYou(x)));
    return PHASES.map((phase) => ({ phase, tasks: list.filter((x) => x.phase === phase) }));
  }

  // The Tasks view's cursor keys, as the Board's: the Task now under the cursor, or null with none.
  tasksAct(action, cx) {
    const cols = this.taskColumns();
    if (!cols.some((c) => c.tasks.length)) return null;
    let col = -1, row = 0;
    for (let i = 0; i < cols.length && col < 0; i++) {
      const r = cols[i].tasks.findIndex((x) => x.key === this.taskCursor);
      if (r >= 0) { col = i; row = r; }
    }
    if (col < 0) col = cols.findIndex((c) => c.tasks.length);
    else if (action === "colPrev" || action === "colNext") {
      const step = action === "colPrev" ? -1 : 1;
      let i = col + step;
      while (i >= 0 && i < cols.length && !cols[i].tasks.length) i += step;
      if (i >= 0 && i < cols.length) { col = i; row = Math.min(row, cols[i].tasks.length - 1); }
    } else if (action === "prev") row = Math.max(0, row - 1);
    else if (action === "next") row = Math.min(cols[col].tasks.length - 1, row + 1);
    else if (action === "first") row = 0;
    else if (action === "last") row = cols[col].tasks.length - 1;
    const task = cols[col].tasks[row];
    this.taskCursor = task.key;
    this.reveal("wf-task-columns", col);
    this.reveal(`wf-tcol-body-${cols[col].phase}`, row);
    return task;
  }

  // The Task panel's Ticket line and `t` (#57 D1): the linked Ticket's detail panel on the Board, else its space.
  openTaskTicket(task, cx) {
    if (!task.ticket) return this.goToSpace(task.space, cx);
    const p = this.profile, b = p && p.name === task.ticket.profile ? p.boards.find((x) => x.id === task.ticket.board) : null;
    const summary = b ? this.boards[b.id]?.data?.tickets?.find((x) => String(x.id) === task.ticket.id) : null;
    if (!summary) { this.flash(`${task.ticket.id} isn't on a loaded Board`, cx); return; }
    this.showView("board", cx);
    if (this.board?.id !== b.id) this.selectBoard(b.id, cx);
    const cols = this.columnsOf(b, this.boards[b.id].data), col = cols.findIndex((c) => c.tickets.some((x) => x.key === summary.key));
    if (col >= 0) { this.cursor = { board: b.id, col, row: cols[col].tickets.findIndex((x) => x.key === summary.key) }; this.revealCard(cols, this.cursor); }
    this.openTicket(b, summary, cx);
  }

  // The shown Task under the Tasks view's cursor, or null.
  cursorTask() {
    return this.taskCursor ? this.taskColumns().flatMap((c) => c.tasks).find((x) => x.key === this.taskCursor) ?? null : null;
  }

  // The gates (#56 D10): `a` moves the Task to its next phase; `b` opens the kickback box for it.
  gate(action, key, cx) {
    const task = this.taskList?.find((x) => x.key === key);
    if (!task) return;
    if (action === "advance") {
      const next = advanceTask(task, Date.now());
      if (!next) return;
      this.putTask(next);
      this.flash(`${PHASE_LABELS[task.phase]} passed: ${PHASE_LABELS[next.phase]}`, cx);
      // Done asks about the worktrees, the space and the card, in turn (#58 D5); another phase asks about the card (D3).
      if (next.phase === "done") return this.startDone(next, cx);
      const ctx = this.taskBoard(next), col = ctx && moveAsk(next, ctx.ticket, ctx.mapping, ctx.columns);
      if (col) this.askMove(next.key, next.phase, col);
      return;
    }
    if (!canKickback(task)) return;
    this.kicking = { key };
    // The selected findings (#57 D2) go in first, one line each, with the cursor after them for the person's words.
    const pre = kickbackLines(this.selectedFindings(task));
    this.kickBox.set_value(pre);
    if (pre) this.kickBox.set_selected_range({ start: pre.length, end: pre.length });
    this.kickBox.focus();
  }

  // The Task's selected findings, in the table's order (#57 D2).
  selectedFindings(task) {
    const sel = this.findSel[task?.key];
    return sel?.size ? orderFindings(task.findings).filter((f) => sel.has(findingId(f))) : [];
  }

  toggleFinding(key, id) {
    const sel = (this.findSel[key] ??= new Set());
    if (sel.has(id)) sel.delete(id); else sel.add(id);
  }

  // Ctrl+Enter or Send in the kickback box: the Task goes back to Build with the text. Empty text does nothing.
  saveKickback(cx) {
    const k = this.kicking, text = this.kickBox.value().trim(), task = k && this.taskList?.find((x) => x.key === k.key);
    if (!task || !text) return;
    const next = kickbackTask(task, text, Date.now());
    if (next) { this.putTask(next); delete this.findSel[task.key]; this.findFocus = false; }
    this.kicking = null; this.typing = false; this.kickBox.set_value("");
    this.handle.focus();
    this.flash(`Back to Build from ${PHASE_LABELS[task.phase]}`, cx);
  }

  // Reply… (#59): opens the reply box under the question and gives it the keyboard.
  openReply(key, cx) {
    this.replying = { key }; this.replyNote = null; this.replyBox.set_value("");
    this.replyBox.focus();
  }

  // Sends the reply box's text into the agent's terminal (`hc send`, replyPlan), then clears the question and records
  // the answer as a report from the person. A refusal, by replyPlan or by hc, shows under the box; the text stays.
  sendReply(cx) {
    const r = this.replying, text = this.replyBox.value().trim(), task = r && this.viewTasks?.find((x) => x.key === r.key);
    if (!task || this.sending) return;
    const plan = replyPlan(task, text);
    if (!plan.ok) { this.replyNote = { key: task.key, text: plan.why }; return; }
    this.sending = task.key; this.replyNote = null;
    cx.spawn(async (cx) => {
      let failed = null;
      try {
        const res = await exec("hc", plan.argv, { timeout: 30_000 });
        if (res.code !== 0) failed = String(res.stderr || res.stdout || "").trim().split(/\r?\n/)[0] || `hc send exited ${res.code}`;
      } catch (e) { failed = `hc didn't run: ${e.message ?? e}`; }
      this.sending = null;
      if (failed) { this.replyNote = { key: task.key, text: `Not sent: ${failed}` }; cx.notify(); return; }
      const stored = this.taskList?.find((x) => x.key === task.key);
      if (stored) await this.putTask(answerTask(stored, text, Date.now()));
      if (this.replying?.key === task.key) { this.replying = null; this.typing = false; this.replyBox.set_value(""); this.handle.focus(); }
      this.flash(`Sent to ${task.agent?.name ?? "the agent"}`, cx);
      cx.notify();
    });
  }

  // The reply box (#59): the kickback box pattern, Ctrl+Enter sends, Esc or Cancel closes.
  replyboxEl(t, task) {
    const note = this.replyNote?.key === task.key ? this.replyNote.text : null;
    return v_flex().id(`wf-reply-${task.key}`).gap(6)
      .child(div().on_mouse_down("left", stop).rounded(6).border(1).border_color(t.input).bg(t.background).p(6).text_size(12).text_color(t.foreground)
        .on_key_down((e, cx) => { if (e.keystroke === "ctrl-enter" || e.keystroke === "cmd-enter") { cx.stop_propagation(); this.sendReply(cx); cx.notify(); } })
        .child(Textarea.new(this.replyBox).w_full()))
      .when(Boolean(note), (el) => el.child(div().text_size(11).text_color(t.blocked).whitespace_normal().child(note)))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child(this.sending === task.key ? "Sending…" : "Pasted into the agent's terminal, then Enter."))
        .child(button("wf-reply-cancel", "Cancel", t, (cx) => { this.replying = null; this.replyNote = null; this.typing = false; this.handle.focus(); cx.notify(); }))
        .child(button("wf-reply-send", "Send", t, (cx) => { this.sendReply(cx); cx.notify(); }, { on: true })));
  }

  // The kickback box (D10): the comment box pattern, Ctrl+Enter sends, Esc or Cancel closes.
  kickboxEl(t, task) {
    return v_flex().id(`wf-kick-${task.key}`).gap(6).p(10).rounded(8).bg(t.surface).border_1().border_color(t.accent)
      .child(div().text_size(12).text_color(t.foreground).child(`Kick back "${task.title}" from ${PHASE_LABELS[task.phase]} to Build`))
      .child(div().on_mouse_down("left", stop).rounded(6).border(1).border_color(t.input).bg(t.background).p(6).text_size(12).text_color(t.foreground)
        .on_key_down((e, cx) => { if (e.keystroke === "ctrl-enter" || e.keystroke === "cmd-enter") { cx.stop_propagation(); this.saveKickback(cx); cx.notify(); } })
        .child(Textarea.new(this.kickBox).w_full()))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1())
        .child(button("wf-kick-cancel", "Cancel", t, (cx) => { this.kicking = null; this.typing = false; this.handle.focus(); cx.notify(); }))
        .child(button("wf-kick-send", "Send back", t, (cx) => { this.saveKickback(cx); cx.notify(); }, { on: true })));
  }

  taskCard(task, t, cursor) {
    const lines = cardLines(task, Date.now());
    return v_flex().id(`wf-task-${task.key}`).gap(6).p(10).rounded(8).bg(cursor ? t.hover : t.surface).border_1().border_color(cursor ? t.foreground : t.border)
      .cursor_pointer().hover((s) => s.border_color(t.input))
      .on_mouse_down("left", stop).on_click((_e, cx) => {
        if (this.taskCursor !== task.key) { this.findFocus = false; this.findCursor = 0; }
        this.taskCursor = task.key; this.taskPanel = true; this.gone = false; this.handle.focus(); cx.notify();
      })
      .when(Boolean(task.ticket), (el) => el.child(div().text_size(11).text_color(t.dim).child(task.ticket?.id ?? "")))
      .child(div().text_size(13).text_color(t.foreground).child(task.title))
      .child(taskLine(task, t))
      .when(Boolean(task.kickback) && task.phase === "build", (el) => el.child(div().text_size(11).text_color(t.blocked).truncate()
        .child(`↩ from ${PHASE_LABELS[task.kickback.from] ?? task.kickback.from}: ${task.kickback.text}`)))
      // The agent's question (#59): its first lines, wrapped, in the blocked colour; the panel has it all.
      .when(task.help?.from === "agent", (el) => el.child(div().text_size(12).text_color(t.blocked).whitespace_normal().child(questionPreview(task.help.text))))
      // The last report and what you can do now (#59). The answer action goes to the space.
      .when(Boolean(lines.last), (el) => el.child(div().text_size(11).text_color(t.dim).truncate().child(lines.last)))
      .when(Boolean(lines.action) && task.help?.from !== "agent", (el) => el.child(div().text_size(11).text_color(t.accent).truncate().child(lines.action)))
      .when(Boolean(lines.action) && task.help?.from === "agent", (el) => el.child(div().id(`wf-task-answer-${task.key}`).text_size(11).text_color(t.accent).truncate().cursor_pointer()
        .hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => this.goToSpace(task.space, cx)).child(`${lines.action} →`)));
  }

  // The Tasks view (D9): one column per phase, a card per Task; the Needs you filter in the bar.
  tasksView(t) {
    const all = this.viewTasks ?? [], needs = all.filter(needsYou).length, cols = this.taskColumns();
    const bar = h_flex().h(40).px(16).gap(10).flex_none().items_center()
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child("Tasks"))
      .child(button("wf-needs-filter", `Needs you ${needs}`, t, (cx) => { this.needsFilter = !this.needsFilter; cx.notify(); }, { on: this.needsFilter }))
      .child(div().flex_1())
      .child(div().flex_none().text_size(12).text_color(t.dim).child(all.length === 1 ? "1 Task" : `${all.length} Tasks`));
    const content = !all.length
      ? this.message(t, "No Tasks yet", ["A Task appears when an agent runs in a space, or when Launch opens one."])
      : h_flex().id("wf-task-columns").size_full().min_w(0).min_h(0).px(16).pb(16).gap(12).items_start().overflow_x_scrollbar().when(this.scrolls.has("wf-task-columns"), (el) => el.track_scroll(this.scrolls.get("wf-task-columns")))
        .children(cols.map(({ phase, tasks }) => v_flex().id(`wf-tcol-${phase}`).w(240).flex_none().max_h_full().rounded(10).bg(t.chrome).border_1().border_color(t.border)
          .child(h_flex().h(36).px(12).gap(8).flex_none().items_center()
            .child(div().text_size(12).font_semibold().text_color(t.foreground).truncate().child(PHASE_LABELS[phase]))
            .child(div().text_size(11).text_color(t.dim).child(String(tasks.length))))
          .child(v_flex().id(`wf-tcol-body-${phase}`).px(8).pb(8).gap(8).overflow_y_scrollbar().when(this.scrolls.has(`wf-tcol-body-${phase}`), (el) => el.track_scroll(this.scrolls.get(`wf-tcol-body-${phase}`)))
            .children(tasks.map((x) => this.taskCard(x, t, this.taskCursor === x.key))))));
    const open = this.taskPanel ? this.cursorTask() : null;
    const kick = !open && this.kicking && all.find((x) => x.key === this.kicking.key);
    const note = !open && this.reviewNote && all.find((x) => x.key === this.reviewNote.key) ? this.reviewNote.text : null;
    const ask = !open && this.reviewConfirm ? this.confirmLine(t) : null;
    return v_flex().size_full().child(bar)
      .when(Boolean(kick), (el) => el.child(div().px(16).pb(12).flex_none().max_w(640).child(this.kickboxEl(t, kick))))
      .when(Boolean(ask), (el) => el.child(div().px(16).pb(12).flex_none().child(ask)))
      .when(Boolean(note), (el) => el.child(div().px(16).pb(12).flex_none().max_w(820).child(this.noteEl(t, note))))
      .child(h_flex().flex_1().min_h(0).items_stretch()
        .child(v_flex().flex_1().min_w(0).h_full().child(content))
        .when(Boolean(open), (el) => el.child(this.taskPanelEl(t, open))));
  }

  // The review keys' note (#57 D3): one line, selectable so the install line can be copied.
  noteEl(t, text) {
    return div().id("wf-review-note").px(10).py(6).rounded(6).bg(t.surface).border_1().border_color(t.border).text_size(12).text_color(t.muted)
      .child(TextView.markdown("wf-review-note-md", text).selectable(true));
  }

  // "Run the reviewers again?" (#57 D3), answered with y or n.
  confirmLine(t) {
    return h_flex().gap(8).items_center().text_size(12)
      .child(div().text_color(t.foreground).child("Run the reviewers again? Their tabs are still open."))
      .child(button("wf-review-again-yes", "Yes (y)", t, (cx) => { const key = this.reviewConfirm?.key; this.reviewConfirm = null; if (key) this.reviewBoard(key, cx, { confirmed: true }); cx.notify(); }, { on: true }))
      .child(button("wf-review-again-no", "No (n)", t, (cx) => { this.reviewConfirm = null; cx.notify(); }));
  }

  // The Task panel (#57 D1): the Ticket detail's Task section, the newest 5 reports and the Findings table, beside the columns.
  taskPanelEl(t, task) {
    const now = Date.now();
    const section = (title) => div().pt(8).text_size(11).font_semibold().text_color(t.dim).child(title.toUpperCase());
    const row = (label, value) => h_flex().gap(8).items_start().text_size(12)
      .child(div().w(84).flex_none().text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(value || "—"));
    const reports = (task.reports ?? []).slice(-5).reverse(), n = (task.findings ?? []).length, picked = this.findSel[task.key]?.size ?? 0;
    const head = h_flex().h(40).px(14).gap(8).flex_none().items_center().border_b(1).border_color(t.border)
      .child(div().text_size(12).text_color(t.muted).truncate().child(`Task · ${PHASE_LABELS[task.phase] ?? task.phase}`))
      .child(div().flex_1())
      .child(button("wf-taskp-close", "Close", t, (cx) => { this.taskPanel = false; this.findFocus = false; cx.notify(); }));
    const ticketLine = task.ticket ? h_flex().id(`wf-taskp-ticket-${task.key}`).gap(8).items_center().text_size(12).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => { this.openTaskTicket(task, cx); cx.notify(); })
      .child(div().w(84).flex_none().text_color(t.dim).child("Ticket"))
      .child(div().flex_1().min_w(0).truncate().text_color(t.accent).child(`${task.ticket.id} · ${task.ticket.board}${this.vim ? "  (t)" : ""}`)) : null;
    const findHead = h_flex().id(`wf-taskp-findings-${task.key}`).pt(8).gap(8).items_center().cursor_pointer()
      .on_mouse_down("left", stop).on_click((_e, cx) => { if (n) { this.findFocus = true; this.gone = false; this.handle.focus(); } cx.notify(); })
      .child(div().text_size(11).font_semibold().text_color(this.findFocus ? t.accent : t.dim).child(`FINDINGS (${n})`))
      .when(picked > 0, (el) => el.child(div().text_size(11).text_color(t.muted).child(`${picked} selected · b kicks back with them`)));
    // The body's children are flat, the Finding rows among them, so the Findings keys can scroll to a row
    // (reveal()). The gap the body had is each child's top margin; Finding rows sit 2 apart.
    const parts = [];
    const add = (el, mt = 10) => { parts.push(parts.length ? el.mt(mt) : el); };
    add(div().text_size(16).font_semibold().text_color(t.foreground).child(task.title || "(untitled)"));
    if (ticketLine) add(ticketLine);
    add(this.taskSection(t, task, row, { panel: true }));
    add(section(`Reports (${(task.reports ?? []).length})`));
    if (!reports.length) add(div().text_size(12).text_color(t.dim).child("No reports yet."));
    for (const r of reports) add(div().text_size(12).text_color(t.foreground).child(`${PHASE_LABELS[r.phase] ?? r.phase} · ${r.from} · ${since(now - (r.at ?? now))} · ${r.text}`));
    add(findHead);
    this.findRowAt[task.key] = parts.length;
    this.findingsRows(t, task).forEach((el, i) => add(el, i ? 2 : 10));
    const body = v_flex().id(`wf-taskp-body-${task.key}`).flex_1().min_h(0).p(14).overflow_y_scrollbar().when(this.scrolls.has(`wf-taskp-body-${task.key}`), (el) => el.track_scroll(this.scrolls.get(`wf-taskp-body-${task.key}`))).children(parts);
    return v_flex().id("wf-task-panel").w(PANEL_W).flex_none().h_full().bg(t.chrome).border_l(1).border_color(t.border).on_scroll_wheel(stop)
      .child(head).child(body);
  }

  // The Findings rows (#57 D2): severity · file:line · reviewer, the text under it; high first. A click selects a row.
  findingsRows(t, task) {
    const list = orderFindings(task.findings), sel = this.findSel[task.key], focus = this.findFocus;
    if (!list.length) return [div().text_size(12).text_color(t.dim).child("No findings. Reviewers file them with the CLI's finding command.")];
    const sev = (s) => (s === "high" ? t.blocked : s === "medium" ? t.working : t.dim);
    return list.map((f, i) => {
      const id = findingId(f), on = Boolean(sel?.has(id)), cur = focus && i === Math.min(this.findCursor, list.length - 1);
      return h_flex().id(`wf-find-${task.key}-${i}`).gap(8).px(6).py(4).items_start().rounded(5).text_size(12).cursor_pointer().border_1()
        .border_color(cur ? t.foreground : t.chrome).when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_mouse_down("left", stop).on_click((_e, cx) => { this.findCursor = i; this.toggleFinding(task.key, id); this.findFocus = true; this.gone = false; this.handle.focus(); cx.notify(); })
        .child(div().w(14).flex_none().text_color(on ? t.accent : t.dim).child(on ? "✓" : "·"))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().gap(6).min_w(0)
            .child(div().flex_none().font_semibold().text_color(sev(f.severity)).child(String(f.severity ?? "?")))
            .child(div().min_w(0).truncate().text_color(t.muted).child(`${f.file}:${f.line}`))
            .child(div().flex_none().text_color(t.dim).child(String(f.reviewer ?? ""))))
          .child(div().text_color(t.foreground).child(String(f.text ?? ""))));
    });
  }

  // The detail panel's Task section (D8, #56 D8): the phases with the current one marked, agent, space, branch and
  // PR, the help text, the kickback, the last report and the findings count; a way to the space and the gates.
  // In the Task panel (#57, panel: true) the last report and the findings count give way to the panel's own lists, and the
  // review buttons (Diff, Tour, Review board) and the review note join the buttons.
  taskSection(t, task, row, { panel = false } = {}) {
    const sp = spaces().find((x) => x.id === task.space), a = task.agent, now = Date.now();
    const last = (task.reports ?? []).at(-1), next = nextPhase(task);
    const phases = ["new", ...phasesOf(task), "done"].filter((p) => p !== "new" || task.phase === "new");
    const chips = h_flex().gap(4).flex_wrap().children(phases.map((p) => h_flex().h(20).px(8).items_center().rounded(10).text_size(11)
      .bg(p === task.phase ? t.accent : t.surface).text_color(p === task.phase ? t.accent_foreground : t.muted).child(PHASE_LABELS[p])));
    return v_flex().gap(6)
      .child(h_flex().gap(8).items_center().text_size(12).child(div().w(84).flex_none().text_color(t.dim).child("Phase")).child(chips))
      .child(row("Agent", a ? `${a.name} · ${a.status}` : "none in the space"))
      .child(row("Space", sp ? `${sp.name}${sp.machine ? ` · ${sp.machine}` : ""}` : null))
      .child(row("Branch", sp?.branch))
      .when(Boolean(task.pr), (el) => el.child(row("PR", `#${task.pr.number} ${task.pr.state}${task.pr.state === "merged" && task.phase === "pr" ? ": PR merged. Pass to Done when you're ready." : ""}`)))
      // The card's column (#58 D2, D3): behind the Task, or with a move ask waiting.
      .when(Boolean(task.column), (el) => el.child(row("Board", task.moveAsk ? `${task.column} · Move to ${task.moveAsk.name} pending${this.vim && panel ? " (m)" : ""}`
        : task.behind ? `Board is behind: ${task.column}` : task.column)))
      // The agent's question (#59): a block with the text as markdown and the way to answer it; Herdr's help stays a row.
      .when(task.help?.from === "agent", (el) => el.child(v_flex().gap(6).p(10).rounded(8).bg(t.surface).border_1().border_color(t.blocked)
        .child(h_flex().gap(8).items_center().text_size(11).text_color(t.blocked).child(div().font_semibold().child("Question")).child(div().text_color(t.dim).child(`${a?.name ?? "agent"} · ${since(now - task.help.at)}`)))
        .child(div().text_size(13).text_color(t.foreground).child(TextView.markdown(`wf-task-q-${task.key}`, task.help.text).selectable(true)))
        .when(this.replying?.key === task.key, (el) => el.child(this.replyboxEl(t, task)))
        .child(h_flex().gap(8)
          .when(this.replying?.key !== task.key, (el) => el.child(button(`wf-task-reply-${task.key}`, "Reply…", t, (cx) => { this.openReply(task.key, cx); cx.notify(); }, { on: true })))
          .child(button(`wf-task-answer-${task.key}`, "Answer in its terminal", t, (cx) => this.goToSpace(task.space, cx))))))
      .when(Boolean(task.help) && task.help.from !== "agent", (el) => el.child(row("Needs you", `${task.help.text} (Herdr, ${since(now - task.help.at)})`)))
      .when(Boolean(task.kickback), (el) => el.child(row("Kickback", `from ${PHASE_LABELS[task.kickback.from] ?? task.kickback.from}, ${since(now - task.kickback.at)}: ${task.kickback.text}`)))
      .when(!panel && Boolean(last), (el) => el.child(row("Last report", `${PHASE_LABELS[last.phase] ?? last.phase} · ${since(now - (last.at ?? now))} · ${last.text}`)))
      .when(!panel && (task.findings ?? []).length > 0, (el) => el.child(row("Findings", String(task.findings.length))))
      .when(this.kicking?.key === task.key, (el) => el.child(this.kickboxEl(t, task)))
      .when(panel && this.reviewConfirm?.key === task.key, (el) => el.child(this.confirmLine(t)))
      .child(h_flex().gap(8).flex_wrap()
        .child(button("wf-task-space", "Go to space", t, (cx) => this.goToSpace(task.space, cx)))
        .when(Boolean(next), (el) => el.child(button("wf-task-advance", `Pass to ${PHASE_LABELS[next] ?? next}`, t, (cx) => { this.gate("advance", task.key, cx); cx.notify(); })))
        .when(canKickback(task) && this.kicking?.key !== task.key, (el) => el.child(button("wf-task-kick", "Kick back…", t, (cx) => { this.gate("kickback", task.key, cx); cx.notify(); })))
        .when(Boolean(task.moveAsk || task.behind), (el) => el.child(button("wf-task-move", `Move to ${(task.moveAsk ?? task.behind)?.name}…`, t, (cx) => { this.offerMove(task); cx.notify(); })))
        .when(panel && canDiff(task), (el) => el.child(button("wf-task-diff", "Diff", t, (cx) => { this.reviewAction("diff", task.key, cx); cx.notify(); })))
        .when(panel && canTour(task), (el) => el.child(button("wf-task-tour", "Tour", t, (cx) => { this.reviewAction("tour", task.key, cx); cx.notify(); })))
        .when(panel && canReviewBoard(task), (el) => el.child(button("wf-task-board", "Review board", t, (cx) => { this.reviewAction("reviewers", task.key, cx); cx.notify(); }))))
      .when(panel && this.reviewNote?.key === task.key, (el) => el.child(this.noteEl(t, this.reviewNote.text)));
  }

  // The review keys (#57 D3) on a Task: d the diff pane, t the Tour, v the review board.
  reviewAction(action, key, cx) {
    this.reviewNote = null;
    const task = (this.viewTasks ?? this.tasksNow().view).find((x) => x.key === key);
    if (!task) return;
    if (action === "diff") return this.openDiffPane(task, cx);
    if (action === "tour") return this.openTour(task, cx);
    if (action === "reviewers") return this.reviewBoard(task.key, cx);
  }

  // The Task's worktree (#57 D3): the first of its folders that is a git worktree, as git names its top level on the
  // space's machine; null when none is.
  async taskWorktree(task) {
    return firstWorktree(task.folders, this.gitIo(task));
  }

  // git and file reads on the Task's space's machine (#57), as prdiff.js takes them.
  gitIo(task) {
    const on = spaces().find((x) => x.id === task.space)?.machine ?? null;
    return { git: (args, cwd) => exec("git", args, { cwd, on, timeout: 60_000 }), read: (path) => readTextFile(path, { on }) };
  }

  // A herdr-app command (#57 D3): `herdr-app do <name> <json>`, so it runs on the target space's machine. Resolves with
  // its output, or rejects with its first error line.
  async herdrDo(name, args) {
    const r = await exec("herdr-app", ["do", name, JSON.stringify(args)], { timeout: 30_000 });
    if (r.code !== 0) {
      let msg = null;
      try { msg = JSON.parse(r.stdout)?.error ?? null; } catch { /* not JSON */ }
      throw new Error(String(msg ?? r.stderr ?? "").trim().split("\n")[0] || `herdr-app do ${name} failed`);
    }
    try { return JSON.parse(r.stdout); } catch { return {}; }
  }

  // `t` (#57 D3): CodeyPacker's Tourist in a tab of the Task's space, on the branch (or a GitHub PR in phase PR). Without
  // Tourist, the note with its install line.
  openTour(task, cx) {
    if (!canTour(task)) return;
    cx.spawn(async (cx) => {
      const say = (text) => { this.reviewNote = { key: task.key, text }; cx.notify(); };
      let installed = null;
      try { installed = await readTextFile(`${appHome()}/mods/tourist/mod.json`.replace(/\\/g, "/")); } catch { installed = null; }
      if (installed == null) return say(`Tourist isn't installed. To add it: ${TOURIST_INSTALL}`);
      const folder = await this.taskWorktree(task);
      if (!folder) return say("None of the Task's folders is a git worktree, so there is nothing to tour.");
      const { props: tp, note } = tourFor(task, folder);
      try {
        await this.herdrDo("tab.new", { name: tourTab(task), mod: "tourist", props: tp, space: task.space });
      } catch (e) { return say(`Couldn't open Tourist: ${e.message ?? e}`); }
      if (note) say(note);
      this.leaveForSpace();
      cx.notify();
    });
  }

  // `d` (#57 D3): a Wayfindr pane copy with the Task's branch diff, split right of its agent's pane, in the Task's space.
  // The Task's own diff pane, found by its name (#58 D0), is focused instead; a PR Review pane never is. The new pane is
  // named diffPaneName(key) once it shows, so the next `d` finds it.
  openDiffPane(task, cx) {
    if (!canDiff(task)) return;
    const spot = taskPaneSpot(spaces(), panes(), agents(), task.space, task.key);
    if (!spot) { this.reviewNote = { key: task.key, text: "The Task's space isn't open." }; return; }
    if (spot.diff) { run("space.select", { id: task.space }); run("pane.focus", { pane: spot.diff }); this.leaveForSpace(); return; }
    if (!spot.pane) { this.reviewNote = { key: task.key, text: "The Task's space has no terminal pane to open the diff beside." }; return; }
    const before = panes().filter((p) => p.mod === "wayfindr").map((p) => p.pane);
    run("pane.split", { pane: spot.pane, direction: "right", mod: "wayfindr", props: { task: task.key, diff: "branch" } });
    cx.spawn(async (cx) => {
      for (const end = Date.now() + 5000; Date.now() < end; await cx.sleep(200)) {
        const made = newModPane(spaces(), before, panes(), task.space);
        if (made) { run("pane.rename", { pane: made, name: diffPaneName(task.key) }); return; }
      }
    });
    this.goToSpace(task.space, cx);
  }

  // `v` (#57 D3, D4): one tab per reviewer in the Task's space, each an agent with its prompt, the diff's scope and the
  // CLI's finding and report lines. With reviewer tabs of this Task still open, "Run the reviewers again?" first.
  reviewBoard(key, cx, { confirmed = false } = {}) {
    const task = this.taskList?.find((x) => x.key === key), sp = task && spaces().find((x) => x.id === task.space);
    if (!task || !canReviewBoard(task)) return;
    const say = (text) => { this.reviewNote = { key, text }; cx.notify(); };
    if (!sp) return say("The Task's space isn't open.");
    const ok = this.state.status === "ok", reviewers = reviewersOf(ok ? this.state.templates : null);
    if (!confirmed && openReviewerTabs(sp, reviewers.map((r) => r.name)).length) { this.reviewConfirm = { key }; return; }
    if (this.boardBusy) return;
    this.boardBusy = true;
    cx.spawn(async (cx) => {
      try {
        const io = this.gitIo(task), folder = await firstWorktree(task.folders, io);
        if (!folder) return say("None of the Task's folders is a git worktree, so there is nothing to review.");
        let scope;
        try { scope = await branchScope(folder, io); } catch (e) { return say(String(e.message ?? e)); }
        // Where the agents run: on the space's machine as it is; on this computer through the Profile's runner, as Launch does.
        const local = !sp.machine && ok;
        let at = folder, cli = `${appHome()}/mods/wayfindr/wayfindr.mjs`.replace(/\\/g, "/");
        if (local) {
          try { at = await localPath(folder, this.io()); } catch { at = folder; }
          cli = await this.cliPath(this.io());
        }
        const ticket = this.taskTicket(task);
        const names = [];
        for (const r of reviewers) {
          const tpl = resolveTemplate({ agent: "claude" }, r);
          let argv;
          try { argv = agentArgv(tpl); } catch (e) { say(`Reviewer ${r.name}: ${e.message ?? e}`); continue; }
          if (local) {
            try { argv = localAgentArgv(this.profile.runner, hostPlatform(), at, argv); } catch (e) { say(`Reviewer ${r.name}: ${e.message ?? e}`); continue; }
          }
          const prompt = reviewerPrompt(r, task, { folder: at, base: scope.base, branch: scope.branch }, cli, r.name === "spec" ? ticket : null);
          try {
            await this.herdrDo("tab.new", { name: reviewerTab(r.name), space: task.space, folder, argv, task: prompt, focus: false });
            names.push(r.name);
          } catch (e) { say(`Couldn't open the ${r.name} reviewer: ${e.message ?? e}`); }
        }
        if (!names.length) return;
        const cur = this.taskList?.find((x) => x.key === key);
        if (cur) await this.putTask(recordReviewRun(cur, names, Date.now()));
        if (names.length < reviewers.length) return;
        this.flash(`${names.length} reviewers started in ${sp.name}`, cx);
        cx.notify();
      } finally { this.boardBusy = false; }
    });
  }

  // The linked Ticket's full data when Wayfindr has loaded it (its detail was opened), else null (#57 D4).
  taskTicket(task) {
    const ref = task?.ticket, p = this.profile;
    if (!ref || !p || p.name !== ref.profile) return null;
    const sum = this.boards[ref.board]?.data?.tickets?.find((x) => String(x.id) === ref.id);
    return (sum && this.tickets[sum.key]?.data) ?? null;
  }

  body(t) {
    const s = this.state;
    if (s.status === "loading") return this.message(t, "Loading…", []);
    if (this.view === "settings" && s.status !== "invalid") return this.settingsView(t);
    if (this.view === "tasks") return this.tasksView(t); // Tasks need no configuration
    if (s.status === "missing") {
      return this.message(t, "No configuration yet", [`Open Settings to add a profile, or create ${s.path} and press Refresh. A minimal file:`])
        .child(div().p(10).rounded(6).bg(t.surface).border_1().border_color(t.border).text_size(12)
          .child(TextView.markdown("wf-example", "```json\n" + example() + "\n```").selectable(true)));
    }
    if (s.status === "invalid") return this.message(t, "The configuration has problems", [s.path, ...s.errors]);
    if (this.view === "board") return this.boardView(t);
    return this.prsView(t);
  }

  // Two sections (D6), each grouped by Account, then repo, and Recent (#101) when an Account watches repos.
  prsView(t) {
    const p = this.profile, entry = this.prs ?? { status: "loading" };
    const bar = h_flex().h(40).px(16).gap(10).flex_none().items_center()
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child("Pull Requests"))
      .child(div().flex_1())
      .when(entry.status === "loading" || Boolean(entry.at), (el) => el.child(div().flex_none().text_size(12).text_color(t.dim)
        .child(entry.status === "loading" ? (entry.data ? "Refreshing…" : "Loading…") : `Updated ${formatAge(Date.now() - entry.at)}`)));
    const signedOut = (id) => this.signIn?.[id]?.ok === false;
    const inert = Boolean(this.selectedPr);
    const lists = entry.data ?? [];
    const ok = lists.filter((l) => !l.error && !signedOut(l.account));
    const accounts = new Map(p.accounts.map((a) => [a.id, a]));
    const note = (text, color = t.dim) => div().text_size(12).text_color(color).child(text);
    // The key cursor and letters (D6, D7): the cursor starts on the first row.
    const rows = this.prListRows(), hintOf = new Map(rows.map((r) => [r.pr.key, r.hint]));
    const landed = this.landPr(rows);
    const counted = new Set(this.reviewNow()?.keys ?? []); // the Review chip's rows get a dot (#103)
    if (rows.length && !rows.some((r) => r.pr.key === this.prCursor)) this.prCursor = rows[0].pr.key;
    const keyed = this.kb && !this.selectedPr, lettered = keyed && this.vim;
    // Every row is a direct child of the scroll area, so the cursor keys can scroll to it (reveal()); the
    // spacing the nested groups had is each child's own top margin. `prRowAt` remembers each row's index.
    const parts = [];
    const add = (el, mt) => { parts.push(mt ? el.mt(mt) : el); return parts.length - 1; };
    this.prRowAt = new Map();
    // Recent lists every Account whose answer searched every repo it watches (#100), even with none, and says why it has none.
    const recent = (field) => field === "recent";
    const loaded = ok.filter((l) => recentLoaded(accounts.get(l.account), l));
    const section = (title, field) => {
      const lists = recent(field) ? loaded : ok;
      const total = lists.reduce((n, l) => n + (l[field]?.length ?? 0), 0);
      add(div().text_size(12).font_semibold().text_color(t.muted).child(`${title} (${total})`), parts.length ? 16 : 0);
      if (total === 0 && !recent(field)) { add(note("None"), 8); return; }
      for (const l of lists) {
        const prs = l[field] ?? [];
        if (!prs.length && !recent(field)) continue;
        const a = accounts.get(l.account);
        if (ok.length > 1) add(div().pt(4).text_size(12).text_color(t.dim).child(`${l.account} · ${a?.login ?? a?.org ?? ""}`), 8);
        if (recent(field) && l.recentError) add(note(l.recentError, t.blocked), 8);
        if (recent(field) && !prs.length) { if (!l.recentError) add(note("None opened in the last 7 days."), 8); continue; } // an error isn't an empty result (#100)
        for (const g of byRepo(prs, { opened: recent(field) })) {
          add(div().px(12).py(6).text_size(12).font_semibold().text_color(t.foreground).bg(t.surface).border_1().border_b(0).border_color(t.border).rounded_t(8).child(g.repo), 8);
          g.prs.forEach((pr, i) => this.prRowAt.set(pr.key, add(prRow(pr, t, this.reviewActions(l.account, pr),
            { selected: this.selectedPr?.pr.key === pr.key || (keyed && this.prCursor === pr.key), inert, onClick: (cx) => this.openPr(l.account, pr, cx) },
            lettered && hintOf.has(pr.key) ? letterBadge(t, hintOf.get(pr.key), this.typed, this.prCursor === pr.key) : null,
            { last: i === g.prs.length - 1, opened: recent(field) }, field === "needsReview" && counted.has(pr.key)))));
        }
        if (l.more?.[field]) add(note(`${l.more[field]} more not shown`), 8);
      }
    };
    for (const a of p.accounts.filter((x) => signedOut(x.id))) add(this.signInCard(t, a, this.signIn[a.id]), parts.length ? 16 : 0);
    for (const l of lists.filter((x) => x.error && !signedOut(x.account))) add(note(`${l.account}: couldn't load Pull Requests: ${l.error}`, t.blocked), parts.length ? 16 : 0);
    if (entry.data) {
      section("Mine", "mine"); section("Needs my review", "needsReview");
      if (loaded.length) section("Recent", "recent");
    }
    else if (entry.status !== "loading") add(note("No Pull Requests yet."), parts.length ? 16 : 0);
    // The list fills the view; with a Pull Request open, the scrim covers the list and the overlay
    // covers the scrim's right part. A click on the scrim closes the overlay. Fullscreen (#29): the overlay
    // alone, with no list or scrim under it.
    // A reveal scrolls the row into view at every draw until it has done so at `draws` draws that count. A draw counts
    // only with the row indexed (the list loaded) and the key legend drawn (#100): a just-opened Wayfindr draws its
    // first frames before it has the keyboard, and the legend that comes then shortens the list, which would leave a
    // row revealed at the bottom under it. A cursor key, a wheel scroll over the list, a view switch or a reload drops
    // it (ownPrMove, the list's on_scroll_wheel, showView, reload).
    if (landed) this.prReveal = { key: landed, draws: 2 };
    if (this.prReveal) {
      const at = this.prRowAt.get(this.prReveal.key);
      if (typeof at === "number") {
        this.scrolls.get("wf-prs").scroll_to_item(at);
        if (this.kb && --this.prReveal.draws <= 0) this.prReveal = null;
      }
    }
    if (this.selectedPr && this.prFull) return div().id("wf-prs-wrap").relative().size_full().child(this.prPanel(t));
    return div().id("wf-prs-wrap").relative().size_full()
      .child(v_flex().id("wf-prs-area").size_full().min_h(0)
        .child(bar)
        .child(v_flex().id("wf-prs").flex_1().min_h(0).px(16).pb(16).overflow_y_scrollbar().track_scroll(this.scrolls.get("wf-prs"))
          .on_scroll_wheel(() => { this.prReveal = null; }) // the person's own scroll: a pending reveal must not undo it (#100)
          .children(parts)))
      .when(Boolean(this.selectedPr), (el) => el.child(this.prScrim(t)).child(this.prPanel(t)));
  }

  // Under the overlay, over the whole list: a dimmed layer that takes every press, release, move and
  // wheel event, so nothing reaches the list under the overlay (events go to every element under the
  // pointer until one stops them; there is no occlusion to lean on). It does what the root's press does
  // (focus, a stale drag), carries the overlay's edge drag with its own width as the whole, and a click
  // on it closes the overlay. The overlay stops its own clicks so they don't count as one.
  prScrim(t) {
    return div().id("wf-pr-scrim").absolute().top(0).bottom(0).left(0).right(0).bg(t.background).opacity(0.6)
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.handle.focus(); this.prDrag = null; this.railDrag = null; if (this.moveOpen) { this.moveOpen = null; cx.notify(); } })
      .on_mouse_down("right", stop)
      .on_mouse_up("left", (_e, cx) => { cx.stop_propagation(); this.prDragEnd(cx); })
      .on_mouse_move((e, cx) => { cx.stop_propagation(); this.prDragMove(e, cx); })
      .on_scroll_wheel(stop)
      .on_click((_e, cx) => { cx.stop_propagation(); this.closePr(); cx.notify(); });
  }

  // The overlay's width: the live drag value, else the remembered one, else 60%.
  get prFrac() {
    if (this.prDrag) return this.prDrag.frac;
    const v = Number(load(PR_W_KEY, PR_W_DEFAULT));
    return Number.isFinite(v) && v >= PR_W_MIN && v <= PR_W_MAX ? v : PR_W_DEFAULT;
  }

  // The rail's width in px: the live drag value, else the remembered one, else 210.
  get prRailW() {
    if (this.railDrag) return this.railDrag.w;
    const v = Number(load(PR_RAIL_KEY, PR_RAIL_DEFAULT));
    return Number.isFinite(v) && v >= PR_RAIL_MIN && v <= PR_RAIL_MAX ? v : PR_RAIL_DEFAULT;
  }

  // The left-edge drag: the press records where it started and the width then; each move turns the
  // distance into a fraction of the handling element's width (the scrim's, which is the list's; the
  // root's once the pointer leaves the list); the release keeps it. A release outside Wayfindr isn't
  // reported, so the next press clears a stale drag. The rail's right-edge drag (#24) goes through here too:
  // its width in px follows the pointer.
  prDragMove(e, cx) {
    if (this.railDrag) {
      const w = Math.round(Math.min(PR_RAIL_MAX, Math.max(PR_RAIL_MIN, this.railDrag.from + e.position.x - this.railDrag.x)));
      if (w !== this.railDrag.w) { this.railDrag.w = w; cx.notify(); }
      return;
    }
    if (!this.prDrag || !e.bounds?.width) return;
    const frac = Math.min(PR_W_MAX, Math.max(PR_W_MIN, this.prDrag.from + (this.prDrag.x - e.position.x) / e.bounds.width));
    if (frac !== this.prDrag.frac) { this.prDrag.frac = frac; cx.notify(); }
  }

  prDragEnd(cx) {
    if (this.railDrag) { save(PR_RAIL_KEY, this.railDrag.w); this.railDrag = null; cx.notify(); return; }
    if (!this.prDrag) return;
    save(PR_W_KEY, Math.round(this.prDrag.frac * 1000) / 1000);
    this.prDrag = null;
    cx.notify();
  }

  // A file's diff rows, parsed once per file object.
  rowsOf(f) {
    let parsed = diffRowsOf.get(f);
    if (!parsed) { const rows = diffRows(f.patch); parsed = { rows, longest: longestLine(rows) }; diffRowsOf.set(f, parsed); }
    return parsed;
  }

  // One review thread under its line (#25): the first comment, then the replies indented. A resolved thread
  // folds to one dim line until clicked; open, it says so and has a Fold word.
  prThread(t, k, th, site) {
    const id = String(th.id), open = Boolean(this.prThreadsOpen[k]?.has(id)), first = th.comments[0];
    const flip = (cx) => {
      const s = (this.prThreadsOpen[k] ??= new Set());
      if (s.has(id)) s.delete(id); else s.add(id);
      cx.notify();
    };
    const box = v_flex().id(`wf-pr-th-${k}-${id}`).min_w(0).ml(56).mr(10).my(3).max_w(640).px(10).py(6).gap(6).rounded(7)
      .border_1().border_color(t.border).bg(t.raised).text_size(12);
    if (th.resolved && !open) {
      return box.cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => flip(cx))
        .child(div().truncate().text_size(11.5).text_color(t.dim)
          .child(`Resolved · ${first.author}: ${String(first.body ?? "").split("\n")[0]}`));
    }
    return box
      .when(Boolean(th.resolved), (el) => el.child(h_flex().gap(8).items_center().text_size(11).text_color(t.dim)
        .child(div().flex_1().min_w(0).truncate().child(`Resolved · on ${site}`))
        .child(div().id(`wf-pr-th-fold-${k}-${id}`).flex_none().text_color(t.accent).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_mouse_down("left", stop).on_click((_e, cx) => flip(cx)).child("Fold"))))
      .children(th.comments.map((c, i) => v_flex().min_w(0).gap(1).when(i > 0, (el) => el.pl(10).border_l_2().border_color(t.border))
        .child(div().text_size(11).font_semibold().text_color(t.muted).child(`${c.author} · ${String(c.createdAt ?? "").slice(0, 10)}`))
        .child(div().min_w(0).text_size(12).text_color(t.foreground).child(TextView.markdown(`wf-pr-th-${k}-${id}-${i}`, c.body ?? "").selectable(true)))))
      // Reply (D6): opens the comment box under the thread.
      .when(th.reply != null && this.prOpen[k]?.reply !== th.id && this.canWritePr(this.selectedPr?.account, "reply"), (el) => el
        .child(div().id(`wf-pr-th-reply-${k}-${id}`).text_size(11.5).text_color(t.accent).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.openPrBox(k, { reply: th.id }); cx.notify(); })
          .child("Reply")));
  }

  // The comment box under a row or a thread (D5, D6): the text, Save (Reply) and Cancel. Ctrl+Enter saves (Enter
  // is a new line in a markdown comment), Esc cancels.
  prBoxEl(t, k, { reply = false, busy = false, error = null, label = null } = {}) {
    return v_flex().id(`wf-pr-box-${k}`).min_w(0).ml(56).mr(10).my(4).max_w(640).gap(6)
      .when(Boolean(label), (el) => el.child(div().text_size(11).text_color(t.dim).child(label)))
      .child(div().on_mouse_down("left", stop).rounded(6).border(1).border_color(t.accent).bg(t.background).p(6).text_size(12).text_color(t.foreground)
        .on_key_down((e, cx) => { if (e.keystroke === "ctrl-enter" || e.keystroke === "cmd-enter") { cx.stop_propagation(); this.savePrBox(cx); cx.notify(); } })
        .child(Textarea.new(this.prBox).w_full()))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(error ? t.blocked : t.dim)
          .child(error ?? (reply ? "Posts at once, as the signed-in account." : "Saved on this computer until you post a review.")))
        .child(button(`wf-pr-box-cancel-${k}`, "Cancel", t, (cx) => { this.closePrBox(k); cx.notify(); }))
        .child(button(`wf-pr-box-save-${k}`, busy ? "Posting…" : reply ? "Reply" : "Save", t, (cx) => { this.savePrBox(cx); cx.notify(); }, { on: true })));
  }

  // A saved line comment under its last line (D5): "Lines a-b" on a range, the text (a click edits it), × deletes.
  prBubble(t, k, c) {
    return h_flex().id(`wf-pr-cm-${k}-${c.id}`).min_w(0).ml(56).mr(10).my(3).max_w(640).px(10).py(6).gap(8).items_start().rounded(7)
      .border_1().border_color(t.accent).bg(t.raised).text_size(12)
      .child(v_flex().id(`wf-pr-cm-edit-${k}-${c.id}`).flex_1().min_w(0).gap(2).cursor_pointer()
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          const place = { path: c.path, line: c.line, side: c.side, ...(c.startLine !== undefined ? { startLine: c.startLine, startSide: c.startSide } : {}), editId: c.id };
          this.openPrBox(k, place, c.text); cx.notify();
        })
        .when(c.startLine !== undefined, (el) => el.child(div().text_size(11).text_color(t.dim).child(`Lines ${linesOf(c)}`)))
        .child(div().min_w(0).text_color(t.foreground).child(c.text)))
      .child(div().id(`wf-pr-cm-del-${k}-${c.id}`).flex_none().px(4).rounded(4).text_color(t.dim).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.deletePrComment(k, c.id, cx); cx.notify(); })
        .child("×"));
  }

  // One file's diff rows (#23) with its review threads under their lines (#25). The first DIFF_LINES rows show,
  // then a row for the rest. Rows keep the longest line's width and scroll sideways; threads keep the visible width.
  prDiff(t, k, f, threads, site) {
    const note = (text) => div().px(8).py(6).text_size(11).text_color(t.dim).child(text);
    if (f.binary) return note("Binary file");
    if (f.patch == null) return note("Diff not shown");
    const { rows, longest } = this.rowsOf(f);
    const shown = this.prAll[k]?.[f.path] ? rows : rows.slice(0, DIFF_LINES);
    const width = DIFF_GUTTER + longest * DIFF_CHAR_W, mono = settings().font_family ?? settings().font ?? "monospace";
    const row = (r) => {
      if (r.kind === "@") return div().w_full().h(20).flex_none().px(12).whitespace_nowrap().bg(t.raised).text_color(t.dim).child(r.text);
      return h_flex().w_full().h(20).flex_none().gap(10).items_center()
        .when(r.kind === "+", (el) => el.bg(tint(t.done) ?? t.surface)).when(r.kind === "-", (el) => el.bg(tint(t.blocked) ?? t.surface))
        .child(div().w(36).flex_none().text_right().text_color(t.dim).child(r.number === undefined ? "" : String(r.number)))
        .child(div().w(10).flex_none().text_color(r.kind === "+" ? t.done : t.blocked).child(r.kind === "+" ? "+" : r.kind === "-" ? "−" : ""))
        .child(div().flex_none().pr(12).whitespace_nowrap().text_color(r.kind === "" ? t.dim : t.foreground).child(r.text.replace(/\t/g, "    ")));
    };
    // Comments (#27): a numbered row takes a click (shift extends the open box); saved ones and the box sit under
    // their last line; the rows a range covers get an accent edge.
    const i = (this.prDetails[k]?.data?.files ?? []).indexOf(f);
    const writable = this.canWritePr(this.selectedPr?.account, "postReview");
    const saved = this.prComments[k]?.list ?? [], open = this.prOpen[k] ?? null, covered = coveredRows(rows, saved, f.path, open);
    const R = this.prReplying?.key === k ? this.prReplying : null;
    const items = [];
    shown.forEach((r, idx) => {
      const clickable = writable && r.kind !== "@" && r.number !== undefined;
      items.push(div().id(`wf-pr-row-${k}-${i}-${idx}`).min_w(width).flex_none().font_family(mono).text_size(11.5)
        .when(covered.has(idx), (el) => el.border_l_2().border_color(t.accent))
        .when(clickable, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
          .on_mouse_down("left", stop)
          .on_click((e, cx) => { cx.stop_propagation(); this.clickPrRow(k, f, rows, idx, Boolean(e.modifiers?.shift)); cx.notify(); }))
        .child(row(r)));
      for (const th of threadsOn(threads, f.path, r)) {
        items.push(this.prThread(t, k, th, site));
        if (open?.reply != null && open.reply === th.id) items.push(this.prBoxEl(t, k, { reply: true, busy: R?.id === String(th.id) && R.status === "busy", error: R?.id === String(th.id) ? R.error ?? null : null }));
        else if (R?.id === String(th.id) && R.status === "error") items.push(div().ml(56).mr(10).max_w(640).text_size(11.5).text_color(t.blocked).child(R.error));
      }
      for (const c of commentsOn(saved, f.path, r)) if (c.id !== open?.editId) items.push(this.prBubble(t, k, c));
      if (open && open.reply == null && commentsOn([open], f.path, r).length) {
        items.push(this.prBoxEl(t, k, { label: open.startLine !== undefined ? `Lines ${linesOf(open)}` : null }));
      }
    });
    // A plain sideways scroll area with the bar drawn over it (Tourist's way): overflow_x_scrollbar sizes its
    // content to the longest row, which would make the threads as wide as it too.
    const sid = `wf-pr-diff-${k}-${i}`;
    return v_flex().w_full().min_w(0)
      .child(div().relative().w_full().min_w(0)
        .child(v_flex().id(sid).w_full().min_w(0).py(4).overflow_x_scroll().children(items))
        .child(Scrollbar.horizontal(sid).absolute().inset_0()))
      .when(shown.length < rows.length, (el) => el.child(h_flex().id(`wf-pr-more-${k}-${i}`).h(26).px(8).items_center().border_t(1).border_color(t.border)
        .cursor_pointer().text_size(12).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", stop).on_click((_e, cx) => { (this.prAll[k] ??= {})[f.path] = true; cx.notify(); })
        .child(`Show ${rows.length - shown.length} more lines`)));
  }

  // The file rail (#24): how many files are viewed, the Overview, then code files and the tests, docs and
  // generated ones. A row shows its file; its first cell marks it viewed. The strip on its right edge resizes it.
  prRail(t, k, d, threads) {
    const files = d?.files ?? [], g = groupFiles(files), shown = this.prShown[k] ?? null;
    const marks = this.prViewed[k]?.files ?? {}, viewed = files.filter((f) => marks[barePath(f.path)]).length;
    const bare = barePath, counts = new Map();
    for (const th of threads) counts.set(bare(th.path), (counts.get(bare(th.path)) ?? 0) + 1);
    const label = (text) => div().pt(8).pb(2).px(8).text_size(11).text_color(t.dim).child(text);
    const fileRow = (f) => {
      const i = files.indexOf(f), on = shown === f.path, seen = Boolean(marks[barePath(f.path)]), n = counts.get(bare(f.path)) ?? 0;
      const slash = f.path.lastIndexOf("/"), folder = f.path.slice(0, slash + 1), name = f.path.slice(slash + 1);
      return h_flex().id(`wf-pr-rail-${k}-${i}`).h(26).flex_none().px(6).gap(6).items_center().rounded(5).cursor_pointer()
        .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_mouse_down("left", stop).on_click((_e, cx) => { this.prShown[k] = f.path; cx.notify(); })
        .child(h_flex().id(`wf-pr-rail-v-${k}-${i}`).w(14).h(20).flex_none().justify_center().items_center().rounded(3)
          .text_size(11).text_color(seen ? t.done : t.dim).hover((s) => s.bg(t.raised))
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.toggleViewed(k, f.path, cx); })
          .child(seen ? "✓" : FILE_STATUS[f.status] ?? "?"))
        .child(h_flex().flex_1().min_w(0).overflow_hidden().text_size(12)
          // The folder gives way first; a long name is cut after it.
          .child(div().min_w(0).flex_shrink(100).truncate().text_color(t.dim).child(folder))
          .child(div().min_w(0).truncate().text_color(seen ? t.dim : t.foreground).child(name)))
        .child(h_flex().flex_none().gap(4).text_size(11)
          .child(div().text_color(t.done).child(`+${f.additions ?? 0}`))
          .child(div().text_color(t.blocked).child(`−${f.deletions ?? 0}`)))
        .when(n > 0, (el) => el.child(h_flex().h(16).min_w(16).px(4).flex_none().justify_center().items_center().rounded(8)
          .bg(t.accent).text_size(10).text_color(t.background).child(String(n))));
    };
    const top = d ? (viewed === files.length && files.length ? `All ${files.length} viewed` : `${viewed} of ${files.length} viewed`) : "";
    const overview = h_flex().id(`wf-pr-rail-o-${k}`).h(26).flex_none().px(8).items_center().rounded(5).cursor_pointer()
      .text_size(12).text_color(t.foreground).when(shown == null, (el) => el.bg(t.selected)).when(shown != null, (el) => el.hover((s) => s.bg(t.hover)))
      .on_mouse_down("left", stop).on_click((_e, cx) => { this.prShown[k] = null; cx.notify(); })
      .child("Overview");
    const strip = div().id("wf-pr-rail-grip").absolute().top(0).bottom(0).right(0).w(6).cursor_col_resize()
      .hover((s) => s.bg(t.accent)).when(Boolean(this.railDrag), (el) => el.bg(t.accent))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.railDrag = { x: e.position.x, from: this.prRailW, w: this.prRailW }; cx.notify(); });
    // Flat, so the file keys can scroll the rail to the shown file (reveal()): `railAt` keeps each row's index.
    const at = new Map([[null, 1]]), rows = [div().px(8).pb(4).text_size(11).text_color(t.dim).child(top), overview];
    for (const [text, list] of [["Code", g.code], ["Tests, docs and generated", g.side]]) {
      if (!list.length) continue;
      rows.push(label(text));
      for (const f of list) { at.set(f.path, rows.length); rows.push(fileRow(f)); }
    }
    this.railAt[k] = at;
    return div().id(`wf-pr-rail-${k}`).relative().flex_none().w(this.prRailW).h_full().border_r(1).border_color(t.border)
      .child(v_flex().id(`wf-pr-rail-list-${k}`).size_full().p(6).gap(1).overflow_y_scrollbar().when(this.scrolls.has(`wf-pr-rail-list-${k}`), (el) => el.track_scroll(this.scrolls.get(`wf-pr-rail-list-${k}`))).children(rows))
      .child(strip);
  }

  // The Post review screen (D7), in the content column: who posts, the saved comments, the verdict, the summary,
  // then Post with a confirm line in its place. Nothing leaves this computer until Yes.
  prReviewScreen(t, k, d, cur, body, site) {
    const list = this.prComments[k]?.list ?? [], me = d?.me?.name ?? "the signed-in account";
    const mine = Boolean(d?.me && d.author?.id === d.me.id), verdicts = verdictsFor(mine);
    const event = verdicts.some((v) => v.event === this.prVerdict[k]) ? this.prVerdict[k] : "comment";
    const P = this.prPosting?.key === k ? this.prPosting : null, ready = Boolean(d) && canPost(list, event, this.prSummary.value());
    const mono = settings().font_family ?? settings().font ?? "monospace";
    const section = (title) => div().pt(8).text_size(11).font_semibold().text_color(t.dim).child(title.toUpperCase());
    body
      .child(h_flex().gap(8).items_baseline()
        .child(div().text_size(16).font_semibold().text_color(t.foreground).child(`Post review on ${cur.id}`))
        .child(div().text_size(12).text_color(t.dim).child(`posting as ${me}`)))
      .child(section(`Comments (${list.length})`))
      .when(list.length === 0, (el) => el.child(div().text_size(12).text_color(t.dim).child("No line comments. Click a line in a file to add one.")))
      .children(list.map((c) => v_flex().id(`wf-pr-rv-c-${k}-${c.id}`).gap(4).p(10).rounded(8).bg(t.surface).border_1().border_color(t.border)
        .child(div().font_family(mono).text_size(11.5).text_color(t.dim).truncate().child(`${c.path}:${linesOf(c)}`))
        .when(Boolean(c.code), (el) => el.child(div().font_family(mono).text_size(11.5).text_color(t.muted).truncate().child(c.code.replace(/\t/g, "    "))))
        .child(div().text_size(12).text_color(t.foreground).child(c.text))))
      .child(section("Verdict"))
      .children(verdicts.map((v) => {
        const on = v.event === event;
        return h_flex().id(`wf-pr-rv-v-${k}-${v.event}`).h(30).px(8).gap(8).items_center().rounded(6).cursor_pointer()
          .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
          .on_mouse_down("left", stop).on_click((_e, cx) => { this.prVerdict[k] = v.event; this.prConfirm = null; cx.notify(); })
          .child(div().w(12).flex_none().text_size(12).text_color(on ? t.accent : t.dim).child(on ? "●" : "○"))
          .child(div().w(120).flex_none().text_size(12).text_color(t.foreground).child(v.label))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(v.hint));
      }))
      .when(mine, (el) => el.child(div().text_size(11.5).text_color(t.dim).child("This is your own Pull Request, so the verdict is Comment.")))
      .child(section("Summary"))
      .child(div().on_mouse_down("left", stop).rounded(6).border(1).border_color(t.input).bg(t.background).p(6).text_size(12).text_color(t.foreground)
        .child(Textarea.new(this.prSummary).w_full()));
    const label = verdictLabel(event);
    if (P?.status === "busy") body.child(div().text_size(12).text_color(t.dim).child("Posting…"));
    else if (this.prConfirm === k) {
      body.child(v_flex().gap(8).p(10).rounded(8).border_1().border_color(t.accent).bg(t.raised)
        .child(div().text_size(12).text_color(t.foreground).child(confirmText(event, cur.id, me, list.length)))
        .child(h_flex().gap(8)
          .child(button("wf-pr-rv-yes", "Yes", t, (cx) => { this.sendPrReview(cx); cx.notify(); }, { on: true }))
          .child(button("wf-pr-rv-no", "No", t, (cx) => { this.prConfirm = null; cx.notify(); }))));
    } else {
      body.child(h_flex().gap(8).items_center()
        .child(ready
          ? button("wf-pr-rv-post", `Post as ${label}`, t, (cx) => { this.prConfirm = k; if (this.prPosting?.key === k) this.prPosting = null; cx.notify(); }, { on: true })
          : h_flex().h(26).px(10).flex_none().items_center().rounded(6).text_size(12).text_color(t.dim).bg(t.background).child(`Post as ${label}`))
        .child(button("wf-pr-rv-back", "Back", t, (cx) => { this.prShown[k] = null; this.prConfirm = null; cx.notify(); }))
        .when(!ready, (el) => el.child(div().text_size(11.5).text_color(t.dim).child("Add a comment, choose Approve, or write a summary first."))));
    }
    if (P?.status === "done") body.child(div().text_size(12).text_color(t.foreground).child(TextView.markdown(`wf-pr-rv-done-${k}`, `Posted. ${link(`Open on ${site}`, P.url)}`)));
    if (P?.status === "error") body.child(div().text_size(12).text_color(t.blocked).child(P.error));
  }

  // The Pull Request overlay: a header, then the file rail and the content column (#24). The content is the
  // Overview (the summary, description, files line and comments) or one file's diff with its threads.
  // The Pull Request's header, rail and content column (#30): inside the overlay, or the whole of a pane copy.
  // A pane has no Review, Close or fullscreen: the space is the Review and Herdr's pane header closes it.
  prContent(t) {
    const sel = this.selectedPr, pr = sel.pr, k = pr.key, pane = Boolean(this.paneFor);
    const entry = this.prDetails[k] ?? { status: "loading" };
    const d = entry.data, cur = d ?? pr;
    const md = (id, text) => div().text_size(13).text_color(t.foreground).child(TextView.markdown(`wf-pr-${id}-${k}`, text).selectable(true));
    const section = (title) => div().pt(8).text_size(11).font_semibold().text_color(t.dim).child(title.toUpperCase());
    const note = (text) => div().text_size(12).text_color(t.dim).child(text);
    const row = (label, value) => h_flex().gap(8).items_start().text_size(12)
      .child(div().w(84).flex_none().text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(value || "—"));
    const date = (s) => String(s ?? "").slice(0, 10);
    const review = this.reviewActions(sel.account, pr), rv = review.state;
    const site = PR_SITE[this.profile?.accounts.find((a) => a.id === sel.account)?.provider] ?? "the API";
    const badge = checksBadge(d?.checks);
    const writable = this.canWritePr(sel.account, "postReview"), saved = this.prComments[k]?.list ?? [];

    const branchDiff = Boolean(this.paneFor?.diff); // the Task's diff pane (#57 D3)
    const head = h_flex().h(40).px(14).gap(8).flex_none().items_center().border_b(1).border_color(t.border)
      .child(div().min_w(0).text_size(12).text_color(t.muted).truncate().child(branchDiff
        ? [`Diff · ${cur.title}`, d?.branch && d?.target ? `${d.branch} against ${d.target}` : null].filter(Boolean).join(" · ")
        : [cur.id, cur.repo, cur.state].filter(Boolean).join(" · ")))
      // The checks badge: a click shows the Overview, where the Checks section is.
      .when(Boolean(badge), (el) => el.child(div().id("wf-pr-checks-badge").flex_none().px(6).rounded(9).text_size(11).cursor_pointer()
        .text_color(checkColor(badge.state, t)).hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stop).on_click((_e, cx) => { this.prShown[k] = null; cx.notify(); })
        .child(badge.text)))
      .when(Boolean(cur.draft), (el) => el.child(h_flex().h(18).px(6).flex_none().items_center().rounded(9).bg(t.selected).text_size(11).text_color(t.muted).child("Draft")))
      .child(div().flex_1())
      .when(entry.status === "loading", (el) => el.child(div().text_size(12).text_color(t.dim).child(d ? "Refreshing…" : "Loading…")))
      // Post review (#27): the saved comments, a verdict and a summary, posted as one review.
      .when(writable, (el) => el.child(button("wf-pr-post-review", `Post review (${saved.length})`, t,
        (cx) => { this.prShown[k] = REVIEW_SCREEN; cx.notify(); }, { on: this.prShown[k] === REVIEW_SCREEN })))
      .when(!pane, (el) => el
        .child(button("wf-pr-panel-review", rv?.status === "busy" ? (rv.message ?? "Starting…") : "Review", t,
          (cx) => review.start(cx), { on: rv?.status === "busy" }))
        .child(iconButton("wf-pr-full", this.prFull ? "exit-fullscreen" : "fullscreen", t, (cx) => { this.toggleFull(); cx.notify(); }))
        .child(button("wf-pr-close", "Close", t, (cx) => { this.closePr(); cx.notify(); })));

    const files = d?.files ?? [], threads = d?.threads ?? [];
    const shownPath = this.prShown[k] ?? null, f = shownPath == null ? null : files.find((x) => x.path === shownPath) ?? null;
    const reviewing = shownPath === REVIEW_SCREEN && writable;
    const body = v_flex().id(`wf-pr-body-${k}-${f ? files.indexOf(f) : reviewing ? "r" : "o"}`).flex_1().min_w(0).min_h(0).p(14).gap(10).overflow_y_scrollbar();
    if (f) {
      const seen = Boolean(this.prViewed[k]?.files[barePath(f.path)]);
      body
        .child(h_flex().gap(8).items_center()
          .child(div().w(12).flex_none().text_size(11).text_color(t.dim).child(FILE_STATUS[f.status] ?? "?"))
          .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground)
            .child(f.status === "renamed" && f.oldPath ? `${f.oldPath} → ${f.path}` : f.path))
          .child(h_flex().flex_none().gap(6).text_size(11)
            .child(div().text_color(t.done).child(`+${f.additions ?? 0}`))
            .child(div().text_color(t.blocked).child(`−${f.deletions ?? 0}`)))
          .child(button("wf-pr-viewed", seen ? "Viewed" : "Unviewed", t, (cx) => this.toggleViewed(k, f.path, cx), { on: seen })))
        .when(writable, (el) => el.child(div().text_size(11).text_color(t.dim)
          .child(`click a line to comment, shift-click to extend (${saved.filter((c) => barePath(c.path) === barePath(f.path)).length} saved)`)))
        .child(v_flex().min_w(0).rounded(6).bg(t.surface).border_1().border_color(t.border).overflow_hidden().child(this.prDiff(t, k, f, threads, site)));
    } else if (reviewing) {
      this.prReviewScreen(t, k, d, cur, body, site);
    } else {
      body
        .child(div().text_size(16).font_semibold().text_color(t.foreground).child(cur.title))
        .when(entry.status === "error", (el) => el.child(div().text_size(12).text_color(t.blocked).child(entry.error)))
        .when(rv?.status === "error", (el) => el.child(div().text_size(12).text_color(t.blocked).child(rv.error)))
        .when(!d && entry.status === "loading", (el) => el.child(skeletonPr(t)));
    }
    if (d && !f && !reviewing && branchDiff) {
      const adds = files.reduce((n, x) => n + (x.additions ?? 0), 0), dels = files.reduce((n, x) => n + (x.deletions ?? 0), 0);
      const untracked = files.filter((x) => x.status === "added" && !x.oldPath).length;
      body
        .child(v_flex().gap(6)
          .child(row("Folder", d.source?.path))
          .child(row("Branch", d.branch))
          .child(row("Base", d.target ? `${d.target} (from the merge base to the files on disk)` : null))
          .child(row("Commit", d.head ? d.head.slice(0, 12) : null))
          .child(row("Updated", entry.at ? formatAge(Date.now() - entry.at) : null)))
        .child(section("Files"))
        .child(note([`${files.length} ${files.length === 1 ? "file" : "files"} · +${adds} −${dels}`, untracked ? `${untracked} added` : null,
          ...(d.moreFiles ? [`${d.moreFiles} more untracked not shown`] : []), ...(d.truncated ? ["Some diffs were cut"] : [])].filter(Boolean).join(" · ")))
        .child(note("j/k or the rail shows a file, v marks it viewed, r refreshes. It also refreshes every 30 s while it has the keyboard."));
    } else if (d && !f && !reviewing) {
      const general = (d.comments ?? []).filter((c) => !c.path);
      const checks = [...(d.checks?.list ?? [])].sort((a, b) => (CHECK_ORDER[a.state] ?? 4) - (CHECK_ORDER[b.state] ?? 4));
      const unplaced = unplacedThreads(threads, files, (x) => (x.binary || x.patch == null ? [] : this.rowsOf(x).rows));
      const adds = files.reduce((n, x) => n + (x.additions ?? 0), 0), dels = files.reduce((n, x) => n + (x.deletions ?? 0), 0);
      const summary = [`${files.length} ${files.length === 1 ? "file" : "files"} · +${adds} −${dels}`,
        ...(d.moreFiles ? [`${d.moreFiles} more not shown`] : []), ...(d.truncated ? ["Some diffs were cut"] : []),
        ...(d.source?.kind === "clone" ? [`diffs from ${d.source.path}`] : [])].join(" · ");
      const card = (id, c, where) => v_flex().id(id).gap(4).p(10).rounded(8).bg(t.surface).border_1().border_color(t.border)
        .child(div().text_size(11).text_color(t.dim).child(`${c.author} · ${date(c.createdAt)}${where ? ` · ${where}` : ""}`))
        .child(div().text_size(13).text_color(t.foreground).child(TextView.markdown(`${id}-md`, c.body ?? "").selectable(true)));
      body
        .child(v_flex().gap(6)
          .child(row("Author", d.author?.name))
          .child(row("Branch", d.branch ? `${d.branch} → ${d.target ?? "?"}` : null))
          .child(row("Reviewers", (d.reviewers ?? []).map((r) => `${r.name} (${r.state})`).join(", ")))
          .child(row("Opened", date(d.createdAt)))
          .child(row("Updated", date(d.updatedAt))))
        .when(Boolean(d.url), (el) => el.child(md("url", link("Open in browser", d.url))))
        .child(section("Description"))
        .child(String(d.description ?? "").trim() ? md("desc", d.description) : note("No description."))
        .child(section("Files"))
        .child(note(summary))
        .when(Boolean(d.gitError), (el) => el.child(note(`Diffs from ${site}: ${String(d.gitError).split("\n")[0]}`)))
        .child(section("Checks"))
        .when(checks.length === 0, (el) => el.child(note("No checks reported")))
        .children(checks.map((c, i) => h_flex().id(`wf-pr-check-${k}-${i}`).h(24).gap(8).items_center().min_w(0).text_size(12)
          .when(Boolean(c.url), (r) => r.cursor_pointer().hover((s) => s.bg(t.hover))
            .on_mouse_down("left", stop).on_click((_e, cx) => cx.open_url(c.url)))
          .child(div().w(12).flex_none().text_color(checkColor(c.state, t)).child(CHECK_MARK[c.state] ?? "?"))
          .child(div().flex_none().max_w(320).truncate().text_color(t.foreground).child(c.group ? `${c.group} / ${c.name}` : c.name))
          .when(Boolean(c.description), (r) => r.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(c.description)))))
        .child(section(`Comments (${general.length + (d.moreComments ?? 0)})`))
        .children(general.map((c, i) => card(`wf-pr-c-${k}-${i}`, c, null)))
        // Threads no diff row takes: on no line, outdated, or on a file or line the diff doesn't show.
        .children(unplaced.flatMap((th) => th.comments.map((c, i) => card(`wf-pr-u-${k}-${th.id}-${i}`, c, `${th.path}${th.line != null ? `:${th.line}` : ""}`))));
    }
    return v_flex().id("wf-pr-content").size_full().min_h(0).bg(t.chrome)
      .child(head)
      .when(!pane && rv?.status === "choose", (el) => el.child(div().px(14).py(8).flex_none().border_b(1).border_color(t.border)
        .child(cloneChooser("wf-pr-panel-choose", review, t))))
      .child(h_flex().id(`wf-pr-main-${k}`).flex_1().min_h(0).items_stretch()
        .child(this.prRail(t, k, d, threads))
        .child(body));
  }

  // The overlay: prContent over the list, against the right edge, 60% wide to start; the strip on its left
  // edge resizes it.
  prPanel(t) {
    const grip = div().id("wf-pr-grip").absolute().top(0).bottom(0).left(0).w(6).cursor_col_resize()
      .hover((s) => s.bg(t.accent)).when(Boolean(this.prDrag), (el) => el.bg(t.accent))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.prDrag = { x: e.position.x, from: this.prFrac, frac: this.prFrac }; cx.notify(); });
    // Wheel events end here: the body has had them, the list under the overlay must not. Clicks end
    // here too: the scrim under the overlay closes it on a click of its own.
    // Fullscreen (#29): the whole width, no edge and no grip.
    return v_flex().id("wf-pr-panel").absolute().top(0).bottom(0).right(0)
      .when(this.prFull, (el) => el.w_full()).when(!this.prFull, (el) => el.w(`${Math.round(this.prFrac * 1000) / 10}%`).border_l(1).border_color(t.border))
      .bg(t.chrome).shadow_lg().on_scroll_wheel(stop).on_click(stop)
      .child(this.prContent(t))
      .when(!this.prFull, (el) => el.child(grip));
  }

  render(cx) {
    if (this.role === "launcher") return div();
    const t = theme();
    // The keeper (D6): one dim line when it is on screen, nothing else.
    if (this.role === "keeper" && !this.paneFor) {
      return div().size_full().px(12).py(8).bg(t.background).text_size(12).text_color(t.dim).child("Wayfindr runs in the background here. ctrl-shift-j opens it.");
    }
    if (this.hidden && !this.paneFor) this.watch(cx); // just shown: refresh in the background
    if (!this.paneFor) this.remakeIfAsked(cx);
    const pane = Boolean(this.paneFor);
    // The handle still answers "focused" in the render after a press elsewhere or a close, so `gone` says so (D9).
    this.kb = (this.handle.is_focused() && !this.gone) || Boolean(this.typing);
    // A tab or pane copy learns its own pane while it has the keyboard: Herdr's focused pane is this one.
    if (this.kb && (this.role === "tab" || this.role === "pane")) {
      const f = focused();
      if (f?.pane && f.pane !== this.ownPane && panes().some((p) => p.pane === f.pane && p.mod === MOD)) this.ownPane = f.pane;
    }
    const root = v_flex().id("wf-root").size_full().bg(t.background).border_1().border_color(this.kb ? t.accent : t.border)
      .track_focus(this.handle)
      // A press anywhere in Wayfindr closes the Move dropdown; its trigger and list stop their own.
      .on_mouse_down("left", (_e, cx) => { this.handle.focus(); this.gone = false; this.prDrag = null; this.railDrag = null; if (this.moveOpen) { this.moveOpen = null; } cx.notify(); })
      // The Pull Request overlay's edge drag: moves over Wayfindr resize it, the release keeps it.
      .on_mouse_move((e, cx) => this.prDragMove(e, cx))
      .on_mouse_up("left", (_e, cx) => this.prDragEnd(cx))
      .on_key_down((e, cx) => this.onKey(e, cx))
      // A press outside: the keyboard has gone, so no letters, legend or accent border (not in the pane copy).
      .when(!pane, (el) => el.on_mouse_down_out((_e, cx) => { if (!this.gone) { this.gone = true; this.help = false; this.typed = ""; cx.notify(); } }));
    const tn = pane ? null : this.tasksNow(); // the Tasks for this render (#55)
    this.shownTasks = tn?.shown ?? [];
    this.viewTasks = tn?.view ?? []; // the Tasks view's, with Done ones for 24 h (#58 D5)
    const footer = this.kb ? this.keysFooter(t) : null;
    // The pane copy (#30): only the Pull Request, at full size. A config that won't load says so instead.
    if (pane) {
      const s = this.state;
      const needs = !this.paneFor.diff; // the diff pane (#57) needs no configuration
      if (needs && s.status === "missing") return root.child(this.message(t, "No configuration yet", [`Open Wayfindr's Settings to add a profile (${s.path}).`]));
      if (needs && s.status === "invalid") return root.child(this.message(t, "The configuration has problems", [s.path, ...s.errors]));
      return root.child(v_flex().id("wf-pane-body").flex_1().min_h(0).child(this.prContent(t))).when(Boolean(footer), (el) => el.child(footer));
    }
    const main = root
      .child(this.header(t))
      .when(this.askShown(), (el) => el.child(div().px(16).pt(8).flex_none().child(this.askLine(t))))
      .child(v_flex().id("wf-body").flex_1().min_h(0).child(this.body(t)))
      .when(Boolean(footer), (el) => el.child(footer))
      // Esc with something open steps back from it. Without this the app closes the whole dialog (STEP_BACK).
      .when(this.role === "dialog" && !this.atTop(), (el) => el.key_context(STEP_BACK)
        .on_action(BACK_ACTION, (_e, cx) => { this.escape(cx); cx.notify(); }));
    // A tab, a pane, or the dialog in full screen: Wayfindr fills its room.
    if (this.role !== "dialog" || this.full) return main;
    // The dialog's overlay covers the window (D4). A click beside the box closes it, a click in it does not.
    return div().id("wf-around").size_full().flex().items_center().justify_center()
      .on_click(() => this.dismiss())
      .child(div().id("wf-box").w(DIALOG.width).max_w(DIALOG.maxWidth).h(DIALOG.height).flex_none().rounded(8).overflow_hidden().shadow_lg()
        .on_click((_e, cx) => cx.stop_propagation())
        .child(main));
  }
}
