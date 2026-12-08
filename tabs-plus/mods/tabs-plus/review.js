// Wayfindr's Review count for the Wayfindr button's badge. Pure: no Herdr imports, so it is tested
// (test/review.test.js).

/**
 * Wayfindr's Review count (wayfindr.review: { profile, count, at, until }), or null when the key is absent, malformed
 * or past until: shared values persist across restarts, and until keeps an old count from showing without a keeper.
 * `profile` is null when the value names none.
 * @param {any} v the shared value @param {number} now
 * @returns {{ count: number, profile: string | null } | null}
 */
export function wayfindrReview(v, now) {
  if (!v || typeof v !== "object" || !Number.isInteger(v.count) || v.count < 1 || typeof v.until !== "number" || now > v.until) return null;
  const profile = typeof v.profile === "string" && v.profile.trim() ? v.profile : null;
  return { count: v.count, profile };
}

/** The badge's tooltip; without a Profile it leaves the Profile part out. */
export const reviewTooltip = ({ count, profile }) =>
  `${count} Pull Requests wait for your review${profile ? ` in ${profile}` : ""} (ctrl-shift-j)`;

/** The badge's text: the count, 99+ over 99. */
export const reviewBadge = (count) => (count > 99 ? "99+" : String(count));
