import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewWaiting, nextWaiting, reviewShare, reviewLabel, REVIEW_KEY } from "../mods/wayfindr/review.js";

const pr = (key, head) => ({ key, head, id: `#${key}`, title: key, repo: "o/r" });
const list = (account, needsReview, extra = {}) => ({ account, mine: [], needsReview, recent: [], ...extra });

test("reviewWaiting: a Pull Request never opened counts", () => {
  assert.deepEqual(reviewWaiting([list("gh", [pr("a", "h1")])], {}), { count: 1, keys: ["a"] });
});

test("reviewWaiting: one opened at the same head does not count, one opened at another head does", () => {
  const data = [list("gh", [pr("a", "h1"), pr("b", "h2")])];
  assert.deepEqual(reviewWaiting(data, { a: "h1", b: "old" }), { count: 1, keys: ["b"] });
});

test("reviewWaiting: a null head counts until opened with null", () => {
  const data = [list("gh", [pr("a", null)])];
  assert.equal(reviewWaiting(data, {}).count, 1);
  assert.equal(reviewWaiting(data, { a: "h1" }).count, 1);
  assert.equal(reviewWaiting(data, { a: null }).count, 0);
});

test("reviewWaiting: an Account with an error is skipped", () => {
  const data = [{ account: "gh", error: "boom", needsReview: [pr("x", "h")] }, list("ado", [pr("a", "h1")])];
  assert.deepEqual(reviewWaiting(data, {}), { count: 1, keys: ["a"] });
});

test("reviewWaiting: keys keep list order, Account by Account; Mine and Recent never count", () => {
  const data = [list("gh", [pr("c", "1"), pr("a", "1")], { mine: [pr("m", "1")], recent: [pr("r", "1")] }), list("ado", [pr("b", "1")])];
  assert.deepEqual(reviewWaiting(data, {}).keys, ["c", "a", "b"]);
});

test("reviewWaiting: no list, a broken list or a broken opened map count nothing or everything", () => {
  assert.deepEqual(reviewWaiting(null, {}), { count: 0, keys: [] });
  assert.deepEqual(reviewWaiting([null, { account: "gh" }], {}), { count: 0, keys: [] });
  assert.equal(reviewWaiting([list("gh", [pr("a", "1")])], null).count, 1);
});

test("nextWaiting: the first counted key after the cursor, wrapping; the first with no cursor", () => {
  const rows = ["a", "b", "c", "d"], waiting = ["b", "d"];
  assert.equal(nextWaiting(rows, waiting, null), "b");
  assert.equal(nextWaiting(rows, waiting, "a"), "b");
  assert.equal(nextWaiting(rows, waiting, "b"), "d");
  assert.equal(nextWaiting(rows, waiting, "d"), "b");
  assert.equal(nextWaiting(rows, waiting, "gone"), "b");
  assert.equal(nextWaiting(rows, ["c"], "c"), "c");
  assert.equal(nextWaiting(rows, [], "a"), null);
  assert.equal(nextWaiting(rows, ["zz"], "a"), null); // a counted key the list doesn't show
});

test("reviewShare: the shape and until", () => {
  assert.equal(REVIEW_KEY, "wayfindr.review");
  assert.deepEqual(reviewShare(null, { profile: "work", count: 2, now: 1000, minutes: 5 }),
    { profile: "work", count: 2, at: 1000, until: 1000 + 2 * 5 * 60000 + 60000 });
});

test("reviewShare: skips an unchanged value within half its span, writes after, or when profile or count change", () => {
  const prev = reviewShare(null, { profile: "work", count: 2, now: 0, minutes: 5 }); // span 660000
  assert.equal(reviewShare(prev, { profile: "work", count: 2, now: 329999, minutes: 5 }), null);
  assert.equal(reviewShare(prev, { profile: "work", count: 2, now: 330000, minutes: 5 })?.at, 330000);
  assert.equal(reviewShare(prev, { profile: "work", count: 3, now: 10, minutes: 5 })?.count, 3);
  assert.equal(reviewShare(prev, { profile: "home", count: 2, now: 10, minutes: 5 })?.profile, "home");
  assert.equal(reviewShare({ junk: true }, { profile: "work", count: 2, now: 10, minutes: 5 })?.count, 2);
});

test("reviewLabel: the count, 99+ over 99", () => {
  assert.equal(reviewLabel(1), "1");
  assert.equal(reviewLabel(99), "99");
  assert.equal(reviewLabel(100), "99+");
});
