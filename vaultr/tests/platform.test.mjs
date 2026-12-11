import { test } from "node:test";
import assert from "node:assert/strict";
import { state, calls } from "herdr";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { windowsHome, retryHome } from "../mods/vaultr/platform.js";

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

// RF8: ctrl-r asks again after a failure.
test("windowsHome: after retryHome a failed lookup is asked again", async () => {
  store.clear();
  state.path = "/nonexistent";
  assert.equal(await windowsHome(), null);
  const before = asked();
  assert.equal(await windowsHome(), null);
  assert.equal(asked() - before, 0, "remembered");
  retryHome();
  assert.equal(await windowsHome(), null);
  assert.equal(asked() - before, 1, "asked again");
});

// RF9: a good lookup is written to localStorage, and later calls read it from there.
test("windowsHome: a good lookup is saved in localStorage", async () => {
  store.clear();
  const bin = mkdtempSync(join(tmpdir(), "vaultr-cmd-"));
  writeFileSync(join(bin, "cmd.exe"), "#!/bin/sh\nprintf 'C:\\\\Users\\\\me\\r\\n'\n");
  chmodSync(join(bin, "cmd.exe"), 0o755);
  state.path = bin;
  retryHome();
  const before = asked();
  assert.equal(await windowsHome(), "C:\\Users\\me");
  assert.equal(store.get("windows-home"), "C:\\Users\\me");
  assert.equal(await windowsHome(), "C:\\Users\\me");
  assert.equal(asked() - before, 1);
  state.path = null;
});
