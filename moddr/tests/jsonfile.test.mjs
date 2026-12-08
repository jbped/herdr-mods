// jsonfile.js: moddr.json's guarded writes, with a second writer between a save's read and its
// write. node --test moddr/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { claimIn, parse, persistIn, saveTo } from "../mods/moddr/jsonfile.js";

const text = (data) => JSON.stringify(data, null, 2) + "\n";

/** A moddr.json in memory with Herdr's expected-text guard. between(), when set, runs once after
 *  the next read and before the write that follows it: the other writer. before(), when set,
 *  runs once before the next read: what happens while a save waits to read. */
function file(initial) {
  const f = {
    text: initial === null ? null : text(initial),
    between: null,
    before: null,
    writes: 0,
    io: {
      read: async () => {
        const first = f.before;
        f.before = null;
        if (first) {
          // Held back, so between() runs after this read, not a read inside first().
          const held = f.between;
          f.between = null;
          await first();
          f.between = held;
        }
        const t = f.text;
        const other = f.between;
        f.between = null;
        if (other) await other();
        return t;
      },
      write: async (next, expected) => {
        if (f.text !== (expected ?? null)) throw new Error("changed meanwhile");
        f.text = next;
        f.writes++;
      },
    },
    data: () => JSON.parse(f.text),
  };
  return f;
}

/** A copy: its data and base as load gives them. */
const load = (f) => ({ data: parse(f.text), known: f.text });
/** Ctx.load in an existing copy: data and base replaced together. */
const reload = (f, copy) => { copy.data = parse(f.text); copy.known = f.text; };

const PENDING = { action: "update", sha: "new1234", source: "/x/source", at: 5 };

test("staging: a claim between a save's read and its write keeps the pending record", async () => {
  const f = file({ mods: { moddr: { installed: "old1234" }, dockr: { installed: "d1" } } });
  const copy = load(f);
  copy.data.mods.dockr.check = { latest: { sha: "d2" } };
  // The list's keep: the pending record on Moddr's entry.
  f.between = () => claimIn(f.io, (d) => { d.mods.moddr = { ...d.mods.moddr, self: PENDING }; return true; });
  await saveTo(f.io, copy.data, new Set(["dockr"]), copy.known);
  const d = f.data();
  assert.deepEqual(d.mods.moddr.self, PENDING);
  assert.equal(d.mods.moddr.installed, "old1234");
  assert.deepEqual(d.mods.dockr.check, { latest: { sha: "d2" } });
});

test("staging: a save of Moddr's own check keeps the pending record a claim wrote after its read", async () => {
  const f = file({ mods: { moddr: { installed: "old1234" } } });
  const copy = load(f);
  copy.data.mods.moddr.check = { latest: { sha: "new1234" } };
  f.between = () => claimIn(f.io, (d) => { d.mods.moddr.self = PENDING; return true; });
  await saveTo(f.io, copy.data, new Set(["moddr"]), copy.known);
  const d = f.data();
  assert.deepEqual(d.mods.moddr.self, PENDING);
  assert.deepEqual(d.mods.moddr.check, { latest: { sha: "new1234" } });
});

test("staging: a claim before the save's read, after the copy loaded, is kept too", async () => {
  const f = file({ mods: { moddr: { installed: "old1234" }, dockr: {} } });
  const copy = load(f);
  await claimIn(f.io, (d) => { d.mods.moddr.self = PENDING; return true; });
  copy.data.mods.moddr.check = { error: "x" };
  await saveTo(f.io, copy.data, new Set(["moddr"]), copy.known);
  assert.deepEqual(f.data().mods.moddr.self, PENDING);
});

const settle = (d) => {
  const e = d.mods.moddr;
  if (!e?.self) return false;
  e.installed = e.self.sha;
  delete e.self;
  return true;
};

test("done: a claim between a save's read and its write is not undone", async () => {
  const f = file({ mods: { moddr: { installed: "old1234", self: PENDING }, gitr: {} } });
  const copy = load(f);
  copy.data.mods.gitr.check = { latest: { sha: "g2" } };
  f.between = () => claimIn(f.io, settle);
  await saveTo(f.io, copy.data, new Set(["gitr"]), copy.known);
  const d = f.data();
  assert.equal(d.mods.moddr.self, undefined);
  assert.equal(d.mods.moddr.installed, "new1234");
  assert.deepEqual(d.mods.gitr.check, { latest: { sha: "g2" } });
});

test("done: a stale copy's save of Moddr's own entry keeps the claim's installed and cleared self", async () => {
  const f = file({ mods: { moddr: { installed: "old1234", self: PENDING } } });
  const copy = load(f);
  copy.data.mods.moddr.check = { latest: { sha: "new1234" } };
  f.between = () => claimIn(f.io, settle);
  await saveTo(f.io, copy.data, new Set(["moddr"]), copy.known);
  const d = f.data();
  assert.equal("self" in d.mods.moddr, false);
  assert.equal(d.mods.moddr.installed, "new1234");
  assert.deepEqual(d.mods.moddr.check, { latest: { sha: "new1234" } });
});

test("done: a claim long before the save, after the copy loaded, is not undone", async () => {
  const f = file({ mods: { moddr: { installed: "old1234", self: PENDING } } });
  const copy = load(f);
  await claimIn(f.io, settle);
  await saveTo(f.io, copy.data, new Set(["moddr"]), copy.known);
  assert.equal(f.data().mods.moddr.installed, "new1234");
  assert.equal("self" in f.data().mods.moddr, false);
});

test("a copy's own change to Moddr's installed is written when nobody else changed it", async () => {
  const f = file({ mods: { moddr: { installed: null } } });
  const copy = load(f);
  copy.data.mods.moddr.installed = "abc1234";
  copy.known = await saveTo(f.io, copy.data, new Set(["moddr"]), copy.known);
  assert.equal(f.data().mods.moddr.installed, "abc1234");
  // The next save from the same copy, on its new base, writes without merging.
  copy.data.mods.moddr.installed = "def5678";
  await saveTo(f.io, copy.data, new Set(["moddr"]), copy.known);
  assert.equal(f.data().mods.moddr.installed, "def5678");
});

test("another copy's change to a mod this copy did not change is kept; this copy's change wins on its own mod", async () => {
  const f = file({ mods: { dockr: { installed: "a" }, gitr: { installed: "b" } } });
  const mine = load(f);
  const other = load(f);
  other.data.mods.gitr.installed = "b2";
  await saveTo(f.io, other.data, new Set(["gitr"]), other.known);
  mine.data.mods.dockr.installed = "a2";
  await saveTo(f.io, mine.data, new Set(["dockr"]), mine.known);
  assert.deepEqual(f.data().mods, { dockr: { installed: "a2" }, gitr: { installed: "b2" } });
});

test("a save gives up after three writes lost to other writers", async () => {
  const f = file({ mods: {} });
  const copy = load(f);
  let n = 0;
  const io = { ...f.io, write: async () => { n++; throw new Error("changed meanwhile"); } };
  await assert.rejects(saveTo(io, copy.data, new Set(), copy.known), /kept changing/);
  assert.equal(n, 3);
});

test("a save over a file that changed to text that is not JSON throws, and writes nothing", async () => {
  const f = file({ mods: {} });
  const copy = load(f);
  f.text = "{ broken";
  await assert.rejects(saveTo(f.io, copy.data, new Set(), copy.known), /not valid JSON/);
  assert.equal(f.text, "{ broken");
});

test("claimIn: returns what it wrote, and null when change writes nothing or the file is not JSON", async () => {
  const f = file({ mods: {} });
  const r = await claimIn(f.io, (d) => { d.mods.x = { a: 1 }; return true; });
  assert.deepEqual(r.data.mods.x, { a: 1 });
  assert.equal(r.text, f.text);
  assert.equal(await claimIn(f.io, () => false), null);
  f.text = "[]";
  assert.equal(await claimIn(f.io, () => true), null);
});

test("RF15: a load and a claim during a copy's save leave its base on the loaded text", async () => {
  const f = file({ mods: { moddr: { installed: "old1234", self: PENDING }, x: { source: "s" } } });
  const copy = load(f);
  // 1. The list starts a save that untracks x.
  const untracked = structuredClone(copy.data);
  delete untracked.mods.x.source;
  copy.data = untracked;
  f.before = async () => {
    // 2. The same copy loads the file as it was, and 3. a badge's done claims.
    reload(f, copy);
    await claimIn(f.io, (d) => { d.mods.moddr.installed = "new1234"; delete d.mods.moddr.self; return true; });
  };
  // 4. The save reads the claim, merges it and writes.
  await persistIn(f.io, copy, new Set(["x"]));
  assert.equal(f.data().mods.x.source, undefined);
  // 5. The copy's next save, from the loaded data.
  copy.data.mods.dockr = { check: { n: 1 } };
  await persistIn(f.io, copy, new Set(["dockr"]));
  const d = f.data();
  assert.equal(d.mods.moddr.installed, "new1234");
  assert.equal(d.mods.moddr.self, undefined);
  assert.equal(d.mods.x.source, undefined, "the untracked mod stays untracked");
  assert.deepEqual(d.mods.dockr.check, { n: 1 });
});

test("persistIn: a save with nothing in between moves the base to the text written", async () => {
  const f = file({ mods: { x: {} } });
  const copy = load(f);
  copy.data.mods.x.check = { n: 1 };
  const written = await persistIn(f.io, copy, new Set(["x"]));
  assert.equal(copy.known, written);
  assert.equal(f.text, written);
});

// Saves and claims from several copies, the second writer at every point: a save never writes
// a self or an installed for Moddr that a claim replaced after the save's copy read the file.
test("property: random saves, claims and in-copy loads never undo a claim or another save", async () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 16) % n; };
  for (let round = 0; round < 2000; round++) {
    const f = file({ mods: { moddr: { installed: "v0" }, dockr: {} } });
    const copies = [load(f), load(f), load(f)];
    let version = 0; // the claims' last installed, and whether self is pending
    let pending = false;
    const last = {}; // each mod's check as the saves last wrote it
    // A claim stages Moddr's change or settles it. The model takes what the claim wrote, since
    // claimIn asks change again after a lost write.
    const claimStep = async () => {
      const r = await claimIn(f.io, (d) => {
        const e = d.mods.moddr;
        if (e.self) { e.installed = e.self.sha; delete e.self; }
        else e.self = { sha: `v${Number(e.installed.slice(1)) + 1}` };
        return true;
      });
      version = Number(r.data.mods.moddr.installed.slice(1));
      pending = Boolean(r.data.mods.moddr.self);
    };
    for (let step = 0; step < 8; step++) {
      const c = copies[rnd(3)];
      if (rnd(3) === 0) { const fresh = load(f); c.data = fresh.data; c.known = fresh.known; }
      const own = rnd(2) ? "moddr" : "dockr";
      c.data.mods[own] = { ...c.data.mods[own], check: { n: step } };
      if (rnd(2)) f.between = claimStep;
      else if (rnd(2)) await claimStep();
      // The same copy loads while its save waits to read, before or after a claim (RF15).
      const inCopy = rnd(3);
      if (inCopy === 1) f.before = async () => { reload(f, c); if (rnd(2)) await claimStep(); };
      else if (inCopy === 2) f.before = async () => { if (rnd(2)) await claimStep(); reload(f, c); };
      await persistIn(f.io, c, new Set([own]));
      last[own] = step;
      const d = f.data();
      assert.equal(d.mods.moddr.installed, `v${version}`, `round ${round} step ${step}: installed`);
      assert.equal(Boolean(d.mods.moddr.self), pending, `round ${round} step ${step}: self`);
      for (const [name, n] of Object.entries(last)) assert.equal(d.mods[name]?.check?.n, n, `round ${round} step ${step}: ${name}'s check`);
    }
  }
});
