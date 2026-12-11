import { test } from "node:test";
import assert from "node:assert/strict";
import { state, calls } from "herdr";
import { windowsHome } from "../mods/vaultr/platform.js";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
const asked = () => calls.filter((c) => c.cmd === "cmd.exe").length;

// RF4: a failed lookup is remembered for this run, in memory only. A good one is kept in localStorage.
test("windowsHome: a failure is asked once per run and not saved", async () => {
  state.path = "/nonexistent"; // cmd.exe cannot start
  const before = asked();
  assert.equal(await windowsHome(), null);
  assert.equal(await windowsHome(), null);
  assert.equal(asked() - before, 1);
  assert.equal(store.has("windows-home"), false);
});

test("windowsHome: a saved home is read from localStorage without asking", async () => {
  store.set("windows-home", "C:\\Users\\x");
  const before = asked();
  assert.equal(await windowsHome(), "C:\\Users\\x");
  assert.equal(asked() - before, 0);
});
