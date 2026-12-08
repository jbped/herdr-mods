import { test } from "node:test";
import assert from "node:assert/strict";
import { newItems, toastsFor, oneLine } from "../mods/wayfindr/background.js";

const pr = (n, title = `PR ${n}`) => ({ key: `k${n}`, id: `r#${n}`, repo: "o/r", title });
const acct = (needsReview = [], mine = [], account = "a") => ({ account, me: "u", mine, needsReview, more: { mine: 0, needsReview: 0 } });
const t = (key, assignees = []) => ({ key, id: `#${key}`, title: `Ticket ${key}`, columnId: "c", assignees: assignees.map((id) => ({ id, name: id })) });
const board = (tickets, me = "u") => ({ title: "B", url: "", me, columns: [{ id: "c", name: "C" }], tickets });

test("no previous Pull Requests means no baseline and no reviews", () => {
  assert.deepEqual(newItems({ prevPrs: null, nextPrs: [acct([pr(1)])], prevBoards: {}, nextBoards: {} }).reviews, []);
});

test("a Pull Request newly in needsReview counts; one already there or moved from mine doesn't", () => {
  const prev = [acct([pr(1)], [pr(2)])];
  const next = [acct([pr(1), pr(2), pr(3)])];
  assert.deepEqual(newItems({ prevPrs: prev, nextPrs: next, prevBoards: {}, nextBoards: {} }).reviews, [{ account: "a", pr: pr(3) }]);
});

test("an Account with an error in either list contributes nothing", () => {
  const err = { account: "a", error: "boom" };
  const next = [acct([pr(1)]), acct([pr(2)], [], "b")];
  const prev = [err, acct([], [], "b")];
  assert.deepEqual(newItems({ prevPrs: prev, nextPrs: next, prevBoards: {}, nextBoards: {} }).reviews, [{ account: "b", pr: pr(2) }]);
  assert.deepEqual(newItems({ prevPrs: [acct()], nextPrs: [err], prevBoards: {}, nextBoards: {} }).reviews, []);
});

test("Tickets newly assigned count, including one reassigned away and back; a Board without previous data doesn't", () => {
  const prevBoards = { b1: board([t("1", ["u"]), t("2"), t("3", ["x"])]), b2: null };
  const mid = { b1: board([t("1", ["x"]), t("2"), t("3", ["x"])]) };
  const nextBoards = { b1: board([t("1", ["u"]), t("2", ["u"]), t("3", ["x"]), t("4", ["u", "x"])]), b2: board([t("9", ["u"])]), b3: board([t("8", ["u"])]) };
  assert.deepEqual(newItems({ prevPrs: null, nextPrs: [], prevBoards, nextBoards }).assigned.map((x) => [x.boardId, x.ticket.key]), [["b1", "2"], ["b1", "4"]]);
  // Assigned away, then back: counts again.
  assert.deepEqual(newItems({ prevPrs: null, nextPrs: [], prevBoards: mid, nextBoards: { b1: board([t("1", ["u"])]) } }).assigned.map((x) => x.ticket.key), ["1"]);
  // Unknown me: nothing is mine.
  assert.deepEqual(newItems({ prevPrs: null, nextPrs: [], prevBoards: { b1: board([]) }, nextBoards: { b1: board([t("1", ["u"])], null) } }).assigned, []);
});

test("toasts: one each up to the cap, then a count", () => {
  const reviews = Array.from({ length: 7 }, (_, i) => ({ account: "a", pr: pr(i + 1) }));
  const assigned = [...Array.from({ length: 6 }, (_, i) => ({ boardId: "b1", ticket: t(String(i + 1)) }))];
  const out = toastsFor({ reviews, assigned });
  assert.equal(out.length, 12);
  assert.deepEqual(out[0], { title: "Review requested", body: "o/r r#1: PR 1", view: "prs", boardId: null, prs: ["k1"] });
  assert.deepEqual(out[5], { title: "Review requested", body: "2 more Pull Requests ask for your review", view: "prs", boardId: null, prs: ["k6", "k7"] });
  assert.deepEqual(out[6], { title: "Assigned to you", body: "#1 Ticket 1", view: "board", boardId: "b1" });
  assert.deepEqual(out[11], { title: "Assigned to you", body: "1 more Tickets were assigned to you", view: "board", boardId: "b1" });
  assert.deepEqual(toastsFor({ reviews: reviews.slice(0, 2), assigned: [] }, { maxEach: 1 }).map((x) => x.body), ["o/r r#1: PR 1", "1 more Pull Requests ask for your review"]);
  assert.deepEqual(toastsFor({ reviews: [], assigned: [] }), []);
});

test("titles collapse to one line and cut at 80 characters with an ellipsis", () => {
  assert.equal(oneLine("a\n  b\tc "), "a b c");
  const long = "x".repeat(100);
  assert.equal(oneLine(long).length, 80);
  assert.ok(oneLine(long).endsWith("…"));
  assert.equal(oneLine("y".repeat(80)), "y".repeat(80));
  assert.equal(toastsFor({ reviews: [{ account: "a", pr: pr(1, `line one\nline two ${long}`) }], assigned: [] })[0].body, `o/r r#1: ${oneLine(`line one line two ${long}`)}`);
});

// New Pull Request toasts (#102): Recent rows first seen in a watched repo.
const rpr = (n, repo = "o/r", author = "Ann") => ({ ...pr(n), repo, author: { id: author.toLowerCase(), name: author } });
const w = (a, recent = [], watched = ["o/r"]) => ({ ...a, recent, watched, more: { ...a.more, recent: 0 } });
const run = (prev, next, newPullRequests = true) => newItems({ prevPrs: prev, nextPrs: next, prevBoards: {}, nextBoards: {}, newPullRequests });

test("a new Recent row in a watched repo toasts as recent", () => {
  const out = run([w(acct(), [rpr(1)])], [w(acct(), [rpr(1), rpr(2)])]);
  assert.deepEqual(out.recent, [{ account: "a", pr: rpr(2) }]);
  assert.deepEqual(out.reviews, []);
});

test("a Recent row already in prev mine, needsReview or recent does not toast", () => {
  const prev = [w(acct([pr(2)], [pr(3)]), [rpr(4)])];
  const next = [w(acct(), [rpr(2), rpr(3), rpr(4)])];
  assert.deepEqual(run(prev, next).recent, []);
});

test("a Recent row in a repo not in prev watched does not toast", () => {
  const prev = [w(acct(), [], ["o/r"])];
  const next = [w(acct(), [rpr(1, "o/new"), rpr(2)], ["o/r", "o/new"])];
  assert.deepEqual(run(prev, next).recent.map((x) => x.pr.key), ["k2"]);
});

test("a Pull Request both new in recent and in needsReview lands in reviews only", () => {
  const out = run([w(acct(), [])], [w(acct([pr(5)]), [rpr(5)])]);
  assert.deepEqual(out.reviews.map((x) => x.pr.key), ["k5"]);
  assert.deepEqual(out.recent, []);
});

test("a prev Recent row that later asks for review toasts as review only when newPullRequests was off", () => {
  const prev = [w(acct(), [rpr(6)])], next = [w(acct([pr(6)]), [])];
  assert.deepEqual(run(prev, next, true).reviews, []);
  assert.deepEqual(run(prev, next, false).reviews.map((x) => x.pr.key), ["k6"]);
});

test("newPullRequests off returns no recent", () => {
  assert.deepEqual(run([w(acct(), [])], [w(acct(), [rpr(1)])], false).recent, []);
  assert.deepEqual(newItems({ prevPrs: [w(acct(), [])], nextPrs: [w(acct(), [rpr(1)])], prevBoards: {}, nextBoards: {} }).recent, []);
});

test("an Account with a prev error, a next error or no prev entry toasts no Recent", () => {
  const next = [w(acct(), [rpr(1)]), w(acct([], [], "b"), [rpr(2)])];
  assert.deepEqual(run([{ account: "a", error: "boom" }], next).recent, []);
  assert.deepEqual(run([w(acct(), [])], [{ account: "a", error: "boom" }]).recent, []);
  assert.deepEqual(run(null, next).recent, []);
});

test("a prev answer without watched is no baseline for Recent", () => {
  const prev = [{ ...acct(), recent: [] }];
  assert.deepEqual(run(prev, [w(acct(), [rpr(1)])]).recent, []);
});

test("toasts: New Pull Request with author, five then a count, prs keys carried", () => {
  const recent = Array.from({ length: 7 }, (_, i) => ({ account: "a", pr: rpr(i + 1) }));
  const out = toastsFor({ reviews: [], assigned: [], recent });
  assert.equal(out.length, 6);
  assert.deepEqual(out[0], { title: "New Pull Request", body: "o/r r#1: PR 1 · Ann", view: "prs", boardId: null, prs: ["k1"] });
  assert.deepEqual(out[5], { title: "New Pull Request", body: "2 more new Pull Requests in your watched repos", view: "prs", boardId: null, prs: ["k6", "k7"] });
  const one = toastsFor({ recent: [{ account: "a", pr: { ...rpr(1, "o/r", "Bo"), title: "a\nb" } }] });
  assert.deepEqual(one.map((x) => x.body), ["o/r r#1: a b · Bo"]);
});

test("toasts: reviews, then new Pull Requests, then assignments", () => {
  const out = toastsFor({ reviews: [{ account: "a", pr: pr(1) }], recent: [{ account: "a", pr: rpr(2) }], assigned: [{ boardId: "b1", ticket: t("1") }] });
  assert.deepEqual(out.map((x) => x.title), ["Review requested", "New Pull Request", "Assigned to you"]);
});

// D17 (T2 RF1): a capped previous Recent list toasts only rows created after its newest createdAt.
const at = (n) => new Date(Date.UTC(2026, 11, 1) + n * 60000).toISOString();
const dated = (n) => ({ ...rpr(n), createdAt: at(1000 - n) }); // k0 newest, k100 oldest
const capped = (keys, more) => [{ ...w(acct(), keys.map(dated)), more: { mine: 0, needsReview: 0, recent: more } }];
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

test("D17: the review's k0..k100 trace toasts k0 once and never k100", () => {
  const p1 = capped(range(1, 100), 1);
  const p2 = capped(range(0, 99), 1);
  const p3 = capped([...range(0, 49), ...range(51, 100)], 0);
  assert.deepEqual(run(p1, p2).recent.map((x) => x.pr.key), ["k0"]);
  assert.deepEqual(run(p2, p3).recent, []);
  assert.deepEqual(run(p1, p3).recent.map((x) => x.pr.key), ["k0"]);
});

test("D17: a capped previous list drops next rows without createdAt", () => {
  const prev = capped(range(1, 100), 3);
  const next = [{ ...prev[0], recent: [{ ...rpr(200) }, dated(0)] }];
  assert.deepEqual(run(prev, next).recent.map((x) => x.pr.key), ["k0"]);
});

test("D17: a capped previous list with no dated row counts nothing as new (R11)", () => {
  const prev = [{ ...w(acct(), [{ ...rpr(1), createdAt: null }, { ...rpr(2), createdAt: "bad" }]), more: { mine: 0, needsReview: 0, recent: 5 } }];
  const next = [{ ...prev[0], recent: [...prev[0].recent, { ...rpr(3), createdAt: "2020-01-01T00:00:00Z" }, dated(0), rpr(4)] }];
  assert.deepEqual(run(prev, next).recent, []);
});

test("D17: an uncapped previous list keeps the plain rule, older rows and rows without createdAt toast", () => {
  const prev = capped(range(1, 5), 0);
  const next = [{ ...prev[0], recent: [...range(1, 5).map(dated), dated(500), rpr(200)] }];
  assert.deepEqual(run(prev, next).recent.map((x) => x.pr.key), ["k500", "k200"]);
});

// fetchPrList (T2 RF6, RF2): the list fetch's baseline and race, through a fake loadPullRequests.
import { fetchPrList } from "../mods/wayfindr/background.js";

const on = { enabled: true, newPullRequests: true };
const deferred = () => { let resolve; const p = new Promise((r) => { resolve = r; }); return { p, resolve }; };

test("fetchPrList diffs against the list captured before the fetch, though the per-Account callback rewrote it", async () => {
  const p0 = [w(acct([pr(1)]))], p1 = [w(acct([pr(1), pr(2)]))];
  const state = { list: p0 };
  const done = await fetchPrList({
    prev: state.list, order: ["a"], notifications: on, current: () => true,
    onPart: (list) => { state.list = list; },
    load: async (onAccount) => { onAccount(p1[0]); return p1; },
  });
  assert.equal(state.list[0], p1[0]); // the callback rewrote the list before load resolved
  assert.deepEqual(done.data, p1);
  assert.deepEqual(done.toasts.map((x) => x.prs), [["k2"]]);
});

test("fetchPrList: notifications off gives no toasts, and parts keep the other Accounts in order", async () => {
  const a = acct([pr(1)]), b = acct([pr(9)], [], "b"), parts = [];
  const done = await fetchPrList({
    prev: [a, b], order: ["a", "b"], notifications: { enabled: false }, current: () => true,
    onPart: (list) => parts.push(list.map((x) => x.needsReview[0].key)),
    load: async (onAccount) => { const nb = acct([pr(8)], [], "b"); onAccount(nb); return [a, nb]; },
  });
  assert.deepEqual(parts, [["k1", "k8"]]);
  assert.deepEqual(done.toasts, []);
});

test("fetchPrList: of two overlapping fetches only the newest toasts and assigns, whichever lands first", async () => {
  for (const olderLandsFirst of [false, true]) {
    const p0 = [w(acct([pr(1)]))], p1 = [w(acct([pr(1), pr(2)]))];
    let seq = 0;
    const start = (load) => { const mine = ++seq; return fetchPrList({ prev: p0, order: ["a"], notifications: on, current: () => seq === mine, onPart: () => {}, load }); };
    const da = deferred(), db = deferred();
    const a = start(async (onAccount) => { await da.p; onAccount(p1[0]); return p1; });
    const b = start(async (onAccount) => { await db.p; onAccount(p1[0]); return p1; });
    if (olderLandsFirst) { da.resolve(); db.resolve(); } else { db.resolve(); await b; da.resolve(); }
    const [ra, rb] = await Promise.all([a, b]);
    assert.equal(ra, null);
    assert.deepEqual(rb.toasts.map((x) => x.prs), [["k2"]]);
  }
});

test("fetchPrList: a fetch replaced before it lands (a Profile switch) returns null and sends no parts", async () => {
  let live = true; const parts = [];
  const done = await fetchPrList({
    prev: null, order: ["a"], notifications: on, current: () => live, onPart: (l) => parts.push(l),
    load: async (onAccount) => { live = false; onAccount(acct()); return [acct()]; },
  });
  assert.equal(done, null);
  assert.deepEqual(parts, []);
});

// R8 (rereview 2 RF2): a fetch started while another is loading takes the last list that landed as its baseline.
import { startPrFetch } from "../mods/wayfindr/background.js";

test("startPrFetch: the baseline is the landed list, and a loading state keeps it beside its parts", () => {
  const p0 = [w(acct([pr(1)]))];
  const a = startPrFetch({ status: "ok", data: p0, at: 5 }, 9);
  assert.equal(a.prev, p0);
  assert.deepEqual(a.loading, { status: "loading", data: p0, at: 5, tried: 9, landed: p0 });
  const b = startPrFetch({ ...a.loading, data: [w(acct([pr(1), pr(2)]))] }, 10);
  assert.equal(b.prev, p0);
  assert.equal(b.loading.landed, p0);
  assert.deepEqual(startPrFetch({ status: "cached", data: p0, at: 5 }, 9).prev, p0);
  assert.equal(startPrFetch(null, 9).prev, null);
  assert.equal(startPrFetch({ status: "loading", data: null, at: null, tried: 1, landed: null }, 9).prev, null);
});

test("fetchPrList: fetch B started while fetch A's parts have landed still toasts A's new PR once", async () => {
  const p0 = [w(acct([pr(1)])), w(acct([pr(9)], [], "b"))];
  const a1 = w(acct([pr(1), pr(2)])); // fetch A's Account a, with new k2
  const state = { prs: { status: "ok", data: p0, at: 1 } };
  let seq = 0;
  const begin = (load) => {
    const mine = ++seq, { prev, loading } = startPrFetch(state.prs, seq);
    state.prs = loading;
    return fetchPrList({ prev, order: ["a", "b"], notifications: on, current: () => seq === mine,
      onPart: (data) => { state.prs = { ...state.prs, data }; }, load });
  };
  const da = deferred(), db = deferred();
  const a = begin(async (onAccount) => { onAccount(a1); await da.p; return [a1, p0[1]]; });
  assert.equal(state.prs.data[0], a1); // A's part landed in the loading state
  const b = begin(async (onAccount) => { await db.p; onAccount(a1); return [a1, p0[1]]; });
  da.resolve(); db.resolve();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra, null);
  assert.deepEqual(rb.toasts.map((x) => x.prs), [["k2"]]);
});

// #100: a Settings save marks a loading state "cached"; the next fetch still diffs against the last landed list.
test("fetchPrList: a fetch started after a Settings save during another still toasts the older fetch's new PR once", async () => {
  const p0 = [w(acct([pr(1)])), w(acct([pr(9)], [], "b"))];
  const a1 = w(acct([pr(1), pr(2)])); // fetch A's Account a, with new k2
  const state = { prs: { status: "ok", data: p0, at: 1 } };
  let seq = 0;
  const begin = (load) => {
    const mine = ++seq, { prev, loading } = startPrFetch(state.prs, seq);
    state.prs = loading;
    return fetchPrList({ prev, shown: loading.data, order: ["a", "b"], notifications: on, current: () => seq === mine,
      onPart: (data) => { state.prs = { ...state.prs, data }; }, load });
  };
  const da = deferred(), db = deferred();
  const a = begin(async (onAccount) => { onAccount(a1); await da.p; return [a1, p0[1]]; });
  state.prs = { ...state.prs, status: "cached" }; // saveConfig's in-place save
  const b = begin(async (onAccount) => { await db.p; onAccount(a1); return [a1, p0[1]]; });
  da.resolve(); db.resolve();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra, null);
  assert.deepEqual(rb.toasts.map((x) => x.prs), [["k2"]]);
});

// #100: a fetch started during another starts its parts from what is shown, so the older fetch's rows stay.
test("fetchPrList: a fetch started during another keeps the older fetch's landed Accounts until its own land", async () => {
  const p0 = [w(acct([pr(1)])), w(acct([pr(9)], [], "b"))];
  const a1 = w(acct([pr(1), pr(2)])), b1 = w(acct([pr(9)], [], "b"));
  const state = { prs: { status: "ok", data: p0, at: 1 } };
  let seq = 0;
  const begin = (load) => {
    const mine = ++seq, { prev, loading } = startPrFetch(state.prs, seq);
    state.prs = loading;
    return fetchPrList({ prev, shown: loading.data, order: ["a", "b"], notifications: on, current: () => seq === mine,
      onPart: (data) => { state.prs = { ...state.prs, data }; }, load });
  };
  const da = deferred(), dbb = deferred(), dba = deferred();
  const a = begin(async (onAccount) => { onAccount(a1); await da.p; return [a1, p0[1]]; });
  const b = begin(async (onAccount) => { await dbb.p; onAccount(b1); await dba.p; onAccount(a1); return [a1, b1]; });
  dbb.resolve(); await new Promise((r) => setTimeout(r, 0));
  assert.equal(state.prs.data[0], a1); // B's Account b landed first: a's rows still hold k2
  assert.equal(state.prs.data[1], b1);
  dba.resolve(); da.resolve();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra, null);
  assert.deepEqual(state.prs.data, [a1, b1]);
  assert.deepEqual(rb.toasts.map((x) => x.prs), [["k2"]]);
});

import { layCachedPrs } from "../mods/wayfindr/background.js";

// #100: a newer cache laid over the list (reloadModel) replaces the next fetch's baseline when the state keeps one.
test("layCachedPrs: a newer cache over a state with landed makes the cache the baseline, status cached", () => {
  const l0 = [w(acct([pr(1)]))], c = [w(acct([pr(1), pr(2)]))];
  const next = layCachedPrs({ status: "cached", data: [w(acct([pr(3)]))], at: 5, tried: 4, landed: l0 }, { data: c, at: 9 });
  assert.deepEqual(next, { status: "cached", data: c, at: 9, tried: 4, landed: c });
});

test("layCachedPrs: an ok state stays ok", () => {
  const c = [w(acct([pr(2)]))];
  assert.deepEqual(layCachedPrs({ status: "ok", data: [], at: 5, tried: 4 }, { data: c, at: 9 }), { status: "ok", data: c, at: 9, tried: 4 });
  assert.deepEqual(layCachedPrs(null, { data: c, at: 9 }), { status: "cached", data: c, at: 9 });
});

test("layCachedPrs: a loading state, an older cache and no cache leave the state as it is", () => {
  const loading = { status: "loading", data: [], at: 5, tried: 6, landed: [] };
  assert.equal(layCachedPrs(loading, { data: [], at: 9 }), loading);
  const ok = { status: "ok", data: [], at: 9 };
  assert.equal(layCachedPrs(ok, { data: [], at: 9 }), ok);
  assert.equal(layCachedPrs(ok, { data: [], at: 3 }), ok);
  assert.equal(layCachedPrs(ok, null), ok);
});

test("layCachedPrs: a state without landed gains none", () => {
  const next = layCachedPrs({ status: "cached", data: [], at: 5 }, { data: [], at: 9 });
  assert.equal("landed" in next, false);
});
