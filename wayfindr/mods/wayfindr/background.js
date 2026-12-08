// Background checks (#1). Pure: which Pull Requests newly ask for the user's review, which were newly
// opened in a watched repo (#102), and which Tickets were newly assigned to the user, between two loads,
// and the toasts for them.
import { isMine } from "./providers/contract.js";

const ok = (list) => new Map((list ?? []).filter((a) => a && !a.error).map((a) => [a.account, a]));
const keys = (a) => new Set([...(a?.needsReview ?? []), ...(a?.mine ?? [])].map((pr) => pr.key));
// What an Account had listed before: Mine and Needs my review, plus Recent when its rows toast. With the
// toasts off a Recent row never toasted, so its later review request still does (#102).
const seenKeys = (a, newPullRequests) => {
  const seen = keys(a);
  if (newPullRequests) for (const pr of a?.recent ?? []) seen.add(pr.key);
  return seen;
};
const created = (pr) => { const t = Date.parse(pr?.createdAt); return Number.isFinite(t) ? t : null; };
// Next Recent rows first seen, in a repo the previous answer already watched, that don't ask for review
// (those toast once, as a review). A previous answer without `watched` is no baseline. When the previous Recent
// list was capped, a row it left out may be an old one coming back, so only rows created after its newest count (D17),
// and none when it has no dated row to compare with (#100).
function newRecent(prev, next, seen) {
  if (!Array.isArray(prev?.watched)) return [];
  const watched = new Set(prev.watched), asked = new Set((next.needsReview ?? []).map((pr) => pr.key));
  const dates = (prev.recent ?? []).map(created).filter((t) => t != null);
  if (prev.more?.recent > 0 && !dates.length) return [];
  const newest = prev.more?.recent > 0 ? Math.max(...dates) : null;
  return (next.recent ?? []).filter((pr) => !seen.has(pr.key) && watched.has(pr.repo) && !asked.has(pr.key)
    && (newest == null || (created(pr) ?? -Infinity) > newest));
}

// prevPrs/nextPrs: loadPullRequests() answers, prevPrs null when there is no baseline.
// prevBoards/nextBoards: { [boardId]: BoardData | null }. newPullRequests: notifications.newPullRequests;
// off, `recent` is empty.
export function newItems({ prevPrs, nextPrs, prevBoards, nextBoards, newPullRequests = false }) {
  const reviews = [], recent = [];
  if (prevPrs != null) {
    const before = ok(prevPrs), errored = new Set(prevPrs.filter((a) => a?.error).map((a) => a.account));
    for (const a of nextPrs ?? []) {
      // An Account that wasn't there before has no baseline: adding one must not announce every PR.
      if (!a || a.error || errored.has(a.account) || !before.has(a.account)) continue;
      const seen = seenKeys(before.get(a.account), newPullRequests);
      for (const pr of a.needsReview ?? []) if (!seen.has(pr.key)) reviews.push({ account: a.account, pr });
      if (newPullRequests) for (const pr of newRecent(before.get(a.account), a, seen)) recent.push({ account: a.account, pr });
    }
  }

  const assigned = [];
  for (const [boardId, next] of Object.entries(nextBoards ?? {})) {
    const prev = prevBoards?.[boardId];
    if (!next || !prev) continue;
    const mineBefore = new Set(prev.tickets.filter((t) => isMine(t, prev.me)).map((t) => t.key));
    for (const ticket of next.tickets) {
      if (isMine(ticket, next.me) && !mineBefore.has(ticket.key)) assigned.push({ boardId, ticket });
    }
  }
  return { reviews, assigned, recent };
}

export function oneLine(text, max = 80) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

// [{ title, body, view, boardId, prs? }]: up to maxEach of each kind, then one toast counting the rest.
// `prs`: the Pull Request keys a toast names, where its click lands (#102).
export function toastsFor(items, { maxEach = 5 } = {}) {
  const out = [];
  const reviews = items?.reviews ?? [], assigned = items?.assigned ?? [], recent = items?.recent ?? [];
  const rest = (list) => list.slice(maxEach).map((x) => x.pr.key);
  for (const { pr } of reviews.slice(0, maxEach)) {
    out.push({ title: "Review requested", body: `${pr.repo} ${pr.id}: ${oneLine(pr.title)}`, view: "prs", boardId: null, prs: [pr.key] });
  }
  if (reviews.length > maxEach) {
    out.push({ title: "Review requested", body: `${reviews.length - maxEach} more Pull Requests ask for your review`, view: "prs", boardId: null, prs: rest(reviews) });
  }
  for (const { pr } of recent.slice(0, maxEach)) {
    out.push({ title: "New Pull Request", body: `${pr.repo} ${pr.id}: ${oneLine(pr.title)}${pr.author?.name ? ` · ${pr.author.name}` : ""}`, view: "prs", boardId: null, prs: [pr.key] });
  }
  if (recent.length > maxEach) {
    out.push({ title: "New Pull Request", body: `${recent.length - maxEach} more new Pull Requests in your watched repos`, view: "prs", boardId: null, prs: rest(recent) });
  }
  for (const { boardId, ticket } of assigned.slice(0, maxEach)) {
    out.push({ title: "Assigned to you", body: `${ticket.id} ${oneLine(ticket.title)}`, view: "board", boardId });
  }
  if (assigned.length > maxEach) {
    const rest = assigned.slice(maxEach), boards = new Set(rest.map((x) => x.boardId));
    out.push({ title: "Assigned to you", body: `${rest.length} more Tickets were assigned to you`, view: "board", boardId: boards.size === 1 ? rest[0].boardId : null });
  }
  return out;
}

/**
 * The start of a Pull Request list fetch (#100): `prev` is its toast baseline, the last list that landed (ok or cached),
 * never another fetch's parts; `loading` is the state to show meanwhile, the parts so far in `data` and the baseline
 * kept beside them in `landed`.
 * @param {{ status: string, data: any, at: number | null, landed?: any } | null} prs the list state now
 * @param {number} tried
 */
export function startPrFetch(prs, tried) {
  // A state with `landed` is a fetch's, even after a Settings save marked it "cached" (#100).
  const prev = prs && "landed" in prs ? prs.landed ?? null : prs?.data ?? null;
  return { prev, loading: { status: "loading", data: prs?.data ?? null, at: prs?.at ?? null, tried, landed: prev } };
}

/**
 * A newer cached list laid over the list state, as a UI copy taking the lease reads it (D5, #100). Skipped, returning
 * `prs` itself, when there is no cache, a fetch is loading, or the cache is not newer. Else "ok" stays "ok" and any
 * other status becomes "cached". A state with `landed` (a fetch's, marked "cached" by a Settings save) takes the
 * cache as the next fetch's baseline.
 * @param {{ status: string, data: any, at: number | null, landed?: any } | null} prs the list state now
 * @param {{ data: any, at: number } | null} cp the cached list
 */
export function layCachedPrs(prs, cp) {
  if (!cp || prs?.status === "loading" || (prs?.at && cp.at <= prs.at)) return prs;
  return { ...(prs ?? {}), status: prs?.status === "ok" ? "ok" : "cached", ...cp, ...(prs && "landed" in prs ? { landed: cp.data } : {}) };
}

/**
 * One Pull Request list fetch (#102), without Herdr so its baseline and its race are tested (#100).
 * `prev`: the last list that landed, the toast diff's baseline. `shown`: the list shown when the fetch starts, which
 * may hold an older fetch's parts; the per-Account parts start from it (#100). Defaults to `prev`.
 * `load(onAccount)`: loadPullRequests with its per-Account callback. `order`: the Profile's Account ids.
 * `current()`: this fetch is still the newest for the same Profile. `onPart(list)`: the list so far, as each Account
 * lands. `notifications`: the Profile's. Null when a newer fetch or a Profile switch replaced this one: it then
 * neither toasts nor replaces the list. Else { data, toasts }.
 */
export async function fetchPrList({ prev, shown = prev, order, load, current, onPart, notifications }) {
  const parts = new Map((shown ?? []).map((r) => [r.account, r]));
  const data = await load((r) => {
    if (!current()) return;
    parts.set(r.account, r);
    onPart(order.map((id) => parts.get(id)).filter(Boolean));
  });
  if (!current()) return null;
  const toasts = notifications?.enabled
    ? toastsFor(newItems({ prevPrs: prev ?? null, nextPrs: data, prevBoards: {}, nextBoards: {}, newPullRequests: notifications.newPullRequests }))
    : [];
  return { data, toasts };
}
