// WSL mode (Herdr 0.1.19): "This computer" runs in a WSL distro. window().platform stays "windows",
// settings().wsl names the distro, and programs, home() and folders are Linux.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { state, calls, watched } from "./herdr-shim.mjs";
import { FIXTURES } from "./helpers.mjs";
import * as machine from "../mods/brunr/machine.js";
import { insideRoot, trash } from "../mods/brunr/effects.js";
import { defaultWorkspacePaths, discover } from "../mods/brunr/sources.js";

const fx = FIXTURES.replace(/\/+$/, "");
const scratch = () => mkdtempSync(join(tmpdir(), "brunr-wsl-"));
const reset = (extra = {}) => { Object.assign(state, { appHome: "/nonexistent", home: "/nonexistent", platform: "windows", wsl: "Ubuntu", visible: true, path: null, maxTimeout: Infinity }, extra); calls.length = 0; watched.length = 0; };
const windowsMode = (extra = {}) => reset({ wsl: null, ...extra });

/** A timer like cx.timer whose ticks the test fires by hand. */
function handTimer() {
  const t = { fn: null, ms: null, cancelled: 0, every(ms, fn) { t.ms = ms; t.fn = fn; return { cancel() { t.cancelled++; t.fn = null; } }; } };
  return t;
}

const settle = () => new Promise((r) => setTimeout(r, 50));

test("windowsHere: Windows programs only on Windows outside WSL mode", () => {
  windowsMode();
  assert.equal(machine.windowsHere(), true);
  assert.equal(machine.osHere(), "windows");
  reset();
  assert.equal(machine.windowsHere(), false);
  assert.equal(machine.osHere(), "linux");
  assert.equal(machine.platform(), "windows", "the window itself is still Windows");
  reset({ platform: "macos", wsl: null });
  assert.equal(machine.windowsHere(), false);
  assert.equal(machine.osHere(), "macos");
});

test("bru in WSL mode is plain bru, as on Linux", () => {
  reset();
  assert.deepEqual(machine.bruCommand(null), ["bru", []]);
  windowsMode();
  assert.deepEqual(machine.bruCommand(null), ["bru.cmd", []]);
});

test("linuxPath turns a drive path into its /mnt path, and leaves other paths alone", () => {
  assert.equal(machine.linuxPath("C:\\dev\\shop"), "/mnt/c/dev/shop");
  assert.equal(machine.linuxPath("D:/Work/a b"), "/mnt/d/Work/a b");
  assert.equal(machine.linuxPath("c:\\"), "/mnt/c/");
  assert.equal(machine.linuxPath("C:"), "/mnt/c");
  assert.equal(machine.linuxPath("\\\\?\\C:\\dev"), "/mnt/c/dev");
  assert.equal(machine.linuxPath("/home/sam/x"), "/home/sam/x");
  assert.equal(machine.linuxPath("/mnt/c/x"), "/mnt/c/x");
  assert.equal(machine.linuxPath("relative\\x"), "relative/x");
  assert.equal(machine.linuxPath("C:relative"), "C:relative", "a drive-relative path is not guessed at");
});

test("localPath converts only in WSL mode", () => {
  windowsMode();
  assert.equal(machine.localPath("C:\\dev\\shop"), "C:\\dev\\shop");
  reset();
  assert.equal(machine.localPath("C:\\dev\\shop"), "/mnt/c/dev/shop");
  assert.equal(machine.localPath("/tmp/x"), "/tmp/x");
});

test("windowsUser: the Windows user folder from the app home, as a /mnt path, in WSL mode only", () => {
  reset({ appHome: "C:\\Users\\sam\\.config\\herdr-app" });
  assert.equal(machine.windowsUser(), "/mnt/c/Users/sam");
  reset({ appHome: "C:\\herdr\\home" });
  assert.equal(machine.windowsUser(), null);
  windowsMode({ appHome: "C:\\Users\\sam\\.config\\herdr-app" });
  assert.equal(machine.windowsUser(), null);
});

test("default workspace: Linux file first, then Bruno's Windows one, in WSL mode", () => {
  reset({ appHome: "C:\\Users\\sam\\.config\\herdr-app", home: "/home/sam" });
  assert.deepEqual(defaultWorkspacePaths(), [
    "/home/sam/.config/bruno/default-workspace/workspace.yml",
    "/mnt/c/Users/sam/AppData/Roaming/bruno/default-workspace/workspace.yml",
  ]);
  windowsMode({ appHome: "C:\\Users\\sam\\.config\\herdr-app", home: "C:\\Users\\sam" });
  assert.deepEqual(defaultWorkspacePaths(), ["C:/Users/sam/AppData/Roaming/bruno/default-workspace/workspace.yml"]);
});

test("a config path in Windows form reaches sh as its /mnt path in WSL mode", async () => {
  reset();
  await discover({ workspace: null, collections: [{ machine: null, path: "C:\\nowhere-brunr\\shop" }], problems: [] });
  const c = calls.find((x) => x.cmd === "sh");
  assert.ok(c, "listed with sh");
  assert.equal(c.args.at(-1), "/mnt/c/nowhere-brunr/shop");
  assert.ok(!calls.some((x) => /^(powershell|cmd)$/i.test(x.cmd)), "no Windows program without .exe");
});

test("listing in WSL mode is sh, never powershell; in Windows mode it is powershell", async () => {
  reset();
  const roots = await machine.findRoots(null, `${fx}/yaml`);
  assert.deepEqual(roots, [`${fx}/yaml`]);
  assert.ok(calls.some((x) => x.cmd === "sh"));
  assert.ok(!calls.some((x) => x.cmd === "powershell"));
  windowsMode();
  await machine.findRoots(null, "C:/nowhere-brunr").catch(() => {});
  assert.ok(calls.some((x) => x.cmd === "powershell"));
});

test("readCollection in WSL mode reads a Linux folder through sh", async () => {
  reset();
  const files = await machine.readCollection(null, `${fx}/yaml`);
  assert.ok(files["opencollection.yml"]);
  assert.ok(!Object.keys(files).some((p) => p.includes(".env")));
});

test("paths compare case-sensitively in WSL mode, case-blind in Windows mode", () => {
  reset();
  assert.equal(insideRoot("/mnt/c/dev/Shop", "/mnt/c/dev/shop/a.yml"), false);
  windowsMode();
  assert.equal(insideRoot("C:/dev/Shop", "c:/dev/shop/a.yml"), true);
});

test("trash in WSL mode is gio trash, and a missing gio is named", async () => {
  const bin = scratch();
  const mv = execFileSync("sh", ["-c", "command -v mv"], { encoding: "utf8" }).trim();
  writeFileSync(join(bin, "gio"), `#!/bin/sh\n[ "$1" = trash ] && [ "$2" = -- ] && exec ${mv} "$3" "${bin}/"\n`);
  chmodSync(join(bin, "gio"), 0o755);
  const dir = scratch();
  writeFileSync(join(dir, "a.yml"), "a");
  reset({ path: bin });
  assert.deepEqual(await trash(join(dir, "a.yml")), { ok: true, missing: false, message: "" });
  assert.ok(existsSync(join(bin, "a.yml")));
  assert.ok(!calls.some((x) => x.cmd === "node"), "not the Windows recycle bin");
  writeFileSync(join(dir, "b.yml"), "b");
  reset({ path: scratch() });
  const none = await trash(join(dir, "b.yml"));
  assert.equal(none.missing, true);
  assert.match(none.message, /\(gio\)/);
});

test("parseTreeState and changedPaths: added, removed and changed files, in order", () => {
  const a = machine.parseTreeState("a.yml\x001.0 10\x00b/c.yml\x002.0 5\x00");
  assert.deepEqual([...a], [["a.yml", "1.0 10"], ["b/c.yml", "2.0 5"]]);
  assert.deepEqual(machine.changedPaths(a, a), []);
  const b = machine.parseTreeState("b/c.yml\x003.0 5\x00d.yml\x001.0 1\x00");
  assert.deepEqual(machine.changedPaths(a, b), ["a.yml", "b/c.yml", "d.yml"]);
  assert.deepEqual(machine.changedPaths(new Map(), new Map()), []);
  const many = Array.from({ length: 2500 }, (_, i) => `f${i}\x001 1\x00`).join("");
  assert.equal(machine.parseTreeState(many).size, 2000, "no more than MAX_FILES entries");
});

test("watch: watchFolder in Windows mode and for /mnt folders, no timer", () => {
  const t = handTimer();
  windowsMode();
  machine.watch("C:\\dev\\shop", t);
  state.wsl = "Ubuntu";
  machine.watch("C:\\dev\\shop", t);
  machine.watch("/mnt/d/x", t);
  assert.deepEqual(watched, ["C:/dev/shop", "/mnt/c/dev/shop", "/mnt/d/x"]);
  assert.equal(t.fn, null, "no timer runs");
});

test("watch on a Linux-only folder in WSL mode polls every 3 s and resolves on a change", async () => {
  const dir = scratch();
  writeFileSync(join(dir, "a.yml"), "a");
  reset();
  const t = handTimer();
  const w = machine.watch(dir, t);
  assert.equal(t.ms, 3000);
  assert.deepEqual(watched, [], "watchFolder is not used");
  let done = null;
  w.then((paths) => { done = paths; });
  await settle(); await settle();
  t.fn({}); await settle(); await settle();
  assert.equal(done, null, "nothing changed yet");
  writeFileSync(join(dir, "b.yml"), "b");
  writeFileSync(join(dir, ".env"), "secret");
  t.fn({}); await settle(); await settle();
  assert.deepEqual(done, [`${dir}/b.yml`]);
  assert.equal(t.cancelled, 1, "the timer stops once it resolved");
});

test("a polling watch skips ticks while the window is hidden, and cancel() settles it and stops the timer", async () => {
  const dir = scratch();
  reset();
  const t = handTimer();
  const w = machine.watch(dir, t);
  await settle(); await settle();
  state.visible = false;
  calls.length = 0;
  t.fn({}); await settle();
  assert.equal(calls.length, 0, "no exec while hidden");
  w.cancel();
  assert.deepEqual(await w, []);
  assert.equal(t.cancelled, 1);
});

test("brunoApp in WSL mode looks for Linux bruno on PATH through sh", async () => {
  const bin = scratch();
  writeFileSync(join(bin, "bruno"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(bin, "bruno"), 0o755);
  const sh = execFileSync("sh", ["-c", "command -v sh"], { encoding: "utf8" }).trim();
  writeFileSync(join(bin, "sh"), `#!/bin/sh\nexec ${sh} "$@"\n`);
  chmodSync(join(bin, "sh"), 0o755);
  reset({ path: bin });
  assert.equal(await machine.brunoApp(), join(bin, "bruno"));
  assert.ok(!calls.some((x) => /^(cmd|powershell)$/i.test(x.cmd)));
});

test("openBruno starts a Windows Bruno.exe from WSL mode with cmd.exe and a Windows path", () => {
  assert.deepEqual(machine.startCommand("/mnt/c/Users/sam/AppData/Local/Programs/Bruno/Bruno.exe", "linux"),
    ["cmd.exe", ["/d", "/c", "start", "", "C:\\Users\\sam\\AppData\\Local\\Programs\\Bruno\\Bruno.exe"]]);
  assert.deepEqual(machine.startCommand("/usr/bin/bruno", "linux"), ["sh", ["-c", '"$1" >/dev/null 2>&1 &', "brunr", "/usr/bin/bruno"]]);
  assert.deepEqual(machine.startCommand("C:/Users/sam/AppData/Local/Programs/Bruno/Bruno.exe", "windows"),
    ["cmd", ["/d", "/c", "start", "", "C:\\Users\\sam\\AppData\\Local\\Programs\\Bruno\\Bruno.exe"]]);
  assert.deepEqual(machine.startCommand("/Applications/Bruno.app", "macos"), ["open", ["/Applications/Bruno.app"]]);
});

test("linuxPath with a distro turns that distro's UNC path into its Linux path, in both slash forms", () => {
  assert.equal(machine.linuxPath("\\\\wsl.localhost\\Ubuntu\\home\\sam\\api", "Ubuntu"), "/home/sam/api");
  assert.equal(machine.linuxPath("\\\\wsl$\\Ubuntu\\home\\sam\\api", "Ubuntu"), "/home/sam/api");
  assert.equal(machine.linuxPath("//wsl.localhost/Ubuntu/tmp/x", "Ubuntu"), "/tmp/x");
  assert.equal(machine.linuxPath("//wsl$/Ubuntu/tmp/x", "Ubuntu"), "/tmp/x");
  assert.equal(machine.linuxPath("\\\\wsl.localhost\\Ubuntu", "Ubuntu"), "/");
  assert.equal(machine.linuxPath("\\\\WSL.LOCALHOST\\ubuntu\\x", "Ubuntu"), "/x", "host and distro compare case-blind");
  assert.equal(machine.linuxPath("\\\\wsl$\\UBUNTU\\x", "ubuntu"), "/x");
  assert.equal(machine.linuxPath("\\\\wsl.localhost\\Debian\\x", "Ubuntu"), "//wsl.localhost/Debian/x", "another distro stays a UNC path");
  assert.equal(machine.linuxPath("\\\\wsl.localhost\\Ubuntu\\x"), "//wsl.localhost/Ubuntu/x", "no distro, no conversion");
  assert.equal(machine.linuxPath("\\\\server\\Ubuntu\\x", "Ubuntu"), "//server/Ubuntu/x");
});

test("localPath converts this distro's UNC path in WSL mode only", () => {
  reset({ wsl: "Ubuntu" });
  assert.equal(machine.localPath("\\\\wsl.localhost\\ubuntu\\home\\sam"), "/home/sam");
  assert.equal(machine.localPath("\\\\wsl$\\Debian\\home\\sam"), "//wsl$/Debian/home/sam");
  windowsMode();
  assert.equal(machine.localPath("\\\\wsl.localhost\\Ubuntu\\home\\sam"), "\\\\wsl.localhost\\Ubuntu\\home\\sam");
});

test("a polling watch on a folder that cannot be listed retries FIRST_TRIES checks, then rejects and stops its timer", async () => {
  reset();
  const t = handTimer();
  const w = machine.watch(join(scratch(), "gone"), t);
  let outcome = null;
  w.then(() => { outcome = "resolved"; }, () => { outcome = "rejected"; });
  await settle(); await settle();
  for (let i = 1; i < machine.FIRST_TRIES; i++) {
    assert.equal(outcome, null, `still watching after ${i} failed checks`);
    t.fn({}); await settle(); await settle();
  }
  assert.equal(outcome, "rejected", "main.js drops a rejected watch instead of starting another");
  assert.equal(t.cancelled, 1);
  assert.equal(t.fn, null, "no more ticks");
  assert.equal(calls.filter((x) => x.cmd === "sh").length, machine.FIRST_TRIES, "a bounded number of tree checks ran");
  assert.ok(machine.FIRST_TRIES * machine.POLL_EVERY <= 12000, "it gives up within about 10 s");
});

test("a polling watch whose folder fails its first check, then lists, resolves on the next real change", async () => {
  const parent = scratch();
  const dir = join(parent, "coll");
  reset();
  const t = handTimer();
  const w = machine.watch(dir, t);
  let done = null, failed = false;
  w.then((paths) => { done = paths; }, () => { failed = true; });
  await settle(); await settle();
  execFileSync("mkdir", [dir]);
  writeFileSync(join(dir, "a.yml"), "a");
  t.fn({}); await settle(); await settle();
  assert.equal(done, null, "the first good listing is the baseline, not a change");
  t.fn({}); await settle(); await settle();
  assert.equal(done, null, "nothing changed yet");
  writeFileSync(join(dir, "b.yml"), "b");
  t.fn({}); await settle(); await settle();
  assert.equal(failed, false);
  assert.deepEqual(done, [`${dir}/b.yml`]);
  assert.equal(t.cancelled, 1);
});

test("no default workspace: every path tried is kept for the message", async () => {
  reset({ appHome: "C:\\Users\\sam\\.config\\herdr-app", home: "/nonexistent-brunr" });
  const d = await discover({ workspace: null, collections: [], problems: [] });
  assert.equal(d.workspace.missing, true);
  assert.deepEqual(d.workspace.tried, defaultWorkspacePaths());
  assert.equal(d.workspace.path, defaultWorkspacePaths()[0]);
});
