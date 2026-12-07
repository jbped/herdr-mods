// The Review chip (#103): which Needs my review Pull Requests changed since the person last opened them in Wayfindr,
// and the count other mods read from shared state. Pure: no Herdr imports.

/** The shared key: { profile, count, at, until }, written by the lease holder only. tabs-plus reads it. */
export const REVIEW_KEY = "wayfindr.review";

/**
 * The Needs my review rows of every Account without an error that the list draws, in list order, never opened or
 * opened at another head. A row with a null head counts until it is opened once (with null).
 * @param {Array<object> | null} prsData loadPullRequests()'s answer
 * @param {Record<string, string | null> | null} opened Pull Request key -> the list row's head when last opened
 * @param {{ last?: Array<object> | null, hidden?: (account: string) => boolean }} [opts] `last`: the last list that
 *   landed with no failed Account (or the cached one), counted instead when every Account in `prsData` failed (T3 RF3).
 *   `hidden`: Accounts the list leaves out (signed out), never counted (T3 RF7).
 * @returns {{ count: number, keys: string[] }}
 */
export function reviewWaiting(prsData, opened, { last = null, hidden = () => false } = {}) {
  const seen = opened && typeof opened === "object" ? opened : {};
  const keys = [];
  const failed = Array.isArray(prsData) && prsData.length > 0 && prsData.every((l) => l?.error);
  for (const l of failed && Array.isArray(last) ? last : Array.isArray(prsData) ? prsData : []) {
    if (!l || l.error || hidden(l.account)) continue;
    for (const pr of Array.isArray(l.needsReview) ? l.needsReview : []) {
      const head = pr?.head ?? null;
      if (typeof pr?.key !== "string") continue;
      if (!Object.hasOwn(seen, pr.key) || seen[pr.key] !== head) keys.push(pr.key);
    }
  }
  return { count: keys.length, keys };
}

/**
 * The first counted key after `from` in the list's row order, wrapping; the first counted key when `from` is not a row.
 * Null when no counted key is a row.
 * @param {string[]} rowKeys @param {string[]} waitingKeys @param {string | null} from
 */
export function nextWaiting(rowKeys, waitingKeys, from) {
  const counted = new Set(waitingKeys ?? []), n = rowKeys.length;
  const at = rowKeys.indexOf(from);
  for (let i = 1; i <= n; i++) {
    const k = rowKeys[(at + i + n) % n];
    if (counted.has(k)) return k;
  }
  return null;
}

/**
 * The value to write under REVIEW_KEY, or null to skip the write: the profile and count are unchanged and less than
 * a quarter of the old value's span has passed (D18), so a steady count is rewritten at every check. `until` is two
 * missed checks and a minute after `at`. A null count (no list known yet) writes 0 when the value names another
 * Profile, so the badge never shows the old Profile's count (T3 RF6), and nothing when it names this one.
 * @param {any} prev the key's value now
 * @param {{ profile: string, count: number | null, now: number, minutes: number }} next
 */
export function reviewShare(prev, { profile, count, now, minutes }) {
  const ok = prev && typeof prev === "object" && typeof prev.at === "number" && typeof prev.until === "number";
  if (count == null) {
    if (prev && typeof prev === "object" && prev.profile === profile) return null;
    count = 0;
  }
  if (ok && prev.profile === profile && prev.count === count && now - prev.at < (prev.until - prev.at) / 4) return null;
  return { profile, count, at: now, until: now + 2 * minutes * 60000 + 60000 };
}

/**
 * The count the lease holder shares: null (no count known, see reviewShare) until the first sign-in check has landed,
 * since before it a signed-out Account's rows would count (R5).
 * @param {{ count: number } | null} waiting reviewWaiting's answer @param {object | null} signIn the sign-in states
 */
export const sharedCount = (waiting, signIn) => (signIn ? waiting?.count ?? null : null);

/** The count as the chip shows it. */
export const reviewLabel = (n) => (n > 99 ? "99+" : String(n));
