import { test } from "node:test";
import assert from "node:assert/strict";
import { wayfindrReview, reviewTooltip, reviewBadge } from "../mods/tabs-plus/review.js";

const now = 1000;
const v = (over = {}) => ({ profile: "work", count: 2, at: 0, until: 2000, ...over });

test("wayfindrReview: a valid value gives its count and Profile", () => {
  assert.deepEqual(wayfindrReview(v(), now), { count: 2, profile: "work" });
  assert.deepEqual(wayfindrReview(v({ until: now }), now), { count: 2, profile: "work" }); // until itself still shows
});

test("wayfindrReview: count 0, 1.5 or \"2\" gives null", () => {
  for (const count of [0, 1.5, "2", -1, null, undefined]) assert.equal(wayfindrReview(v({ count }), now), null);
});

test("wayfindrReview: a missing or expired until gives null", () => {
  assert.equal(wayfindrReview(v({ until: undefined }), now), null);
  assert.equal(wayfindrReview(v({ until: "2000" }), now), null);
  assert.equal(wayfindrReview(v({ until: now - 1 }), now), null);
});

test("wayfindrReview: no value or a non-object gives null", () => {
  for (const x of [null, undefined, 3, "x", true]) assert.equal(wayfindrReview(x, now), null);
});

test("wayfindrReview and the tooltip: a missing or blank Profile is left out, never \"in  (\"", () => {
  for (const profile of [undefined, null, "", "  ", 7]) {
    const r = wayfindrReview(v({ profile }), now);
    assert.equal(r.profile, null);
    assert.equal(reviewTooltip(r), "2 Pull Requests wait for your review (ctrl-shift-j)");
  }
  assert.equal(reviewTooltip(wayfindrReview(v(), now)), "2 Pull Requests wait for your review in work (ctrl-shift-j)");
});

test("reviewBadge: the count, 99+ over 99", () => {
  assert.equal(reviewBadge(1), "1");
  assert.equal(reviewBadge(99), "99");
  assert.equal(reviewBadge(100), "99+");
});
