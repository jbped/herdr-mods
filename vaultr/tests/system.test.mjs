import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import {
  windowsHere, windowsForm, linuxForm, openCommand, outsidePath, obsidianUrl, copyCommand, pollsVault,
  listCommand, parseListing, changedPaths, readPlan, copyFailed,
} from "../mods/vaultr/system.js";

const WIN = { platform: "windows" };
const WSL = { platform: "windows", wsl: "Ubuntu" };
const MAC = { platform: "macos" };
const LINUX = { platform: "linux" };

test("programs here are Windows programs only in Windows mode", () => {
  assert.equal(windowsHere(WIN), true);
  assert.equal(windowsHere(WSL), false);
  assert.equal(windowsHere(MAC), false);
  assert.equal(windowsHere(LINUX), false);
  assert.equal(windowsHere({ platform: "windows", wsl: "" }), true);
});

test("a path converts to the form Windows programs read", () => {
  assert.equal(windowsForm("/mnt/c/Users/me/vault", "Ubuntu"), "C:/Users/me/vault");
  assert.equal(windowsForm("/mnt/d", "Ubuntu"), "D:/");
  assert.equal(windowsForm("/home/me/vault", "Ubuntu"), "//wsl.localhost/Ubuntu/home/me/vault");
  assert.equal(windowsForm("/mnt/wsl/x", "Ubuntu"), "//wsl.localhost/Ubuntu/mnt/wsl/x");
  assert.equal(windowsForm("C:/Users/me/vault", "Ubuntu"), "C:/Users/me/vault");
  assert.equal(windowsForm("C:\\Users\\me", "Ubuntu"), "C:/Users/me");
  assert.equal(windowsForm("//wsl.localhost/Ubuntu/home/me", "Ubuntu"), "//wsl.localhost/Ubuntu/home/me");
});

test("a path converts to the form Linux programs read", () => {
  assert.equal(linuxForm("C:/Users/me/AppData/Roaming/herdr-app", "Ubuntu"), "/mnt/c/Users/me/AppData/Roaming/herdr-app");
  assert.equal(linuxForm("C:\\Users\\me", "Ubuntu"), "/mnt/c/Users/me");
  assert.equal(linuxForm("d:/", "Ubuntu"), "/mnt/d/");
  assert.equal(linuxForm("//wsl.localhost/Ubuntu/home/me/vault", "Ubuntu"), "/home/me/vault");
  assert.equal(linuxForm("\\\\wsl$\\ubuntu\\home\\me", "Ubuntu"), "/home/me");
  assert.equal(linuxForm("//wsl.localhost/Debian/home/me", "Ubuntu"), "//wsl.localhost/Debian/home/me");
  assert.equal(linuxForm("/home/me/vault", "Ubuntu"), "/home/me/vault");
  assert.equal(linuxForm("/mnt/c/x", "Ubuntu"), "/mnt/c/x");
});

test("a backslash converts only in a Windows-form path, and only a lowercase /mnt drive is a drive", () => {
  assert.equal(linuxForm("/home/me/a\\b", "Ubuntu"), "/home/me/a\\b");
  assert.equal(windowsForm("/home/me/a\\b", "Ubuntu"), "//wsl.localhost/Ubuntu/home/me/a\\b");
  assert.equal(linuxForm("//wsl.localhost/Ubuntu/home/me/a\\b", "Ubuntu"), "/home/me/a\\b");
  assert.equal(linuxForm("\\\\wsl.localhost\\Ubuntu\\home\\me", "Ubuntu"), "/home/me");
  assert.equal(linuxForm("C:\\Users/me\\v", "Ubuntu"), "/mnt/c/Users/me/v");
  assert.equal(windowsForm("/mnt/D/x", "Ubuntu"), "//wsl.localhost/Ubuntu/mnt/D/x");
  assert.equal(pollsVault(WSL, "/mnt/D/x"), true);
});

test("the two forms read each other back", () => {
  for (const p of ["/mnt/c/a b/c", "/home/me/v", "/mnt/z", "/"]) assert.equal(linuxForm(windowsForm(p, "Ubuntu"), "Ubuntu"), p.replace(/^\/mnt\/z$/, "/mnt/z/"));
  for (const p of ["C:/a b/c", "//wsl.localhost/Ubuntu/home/me"]) assert.equal(windowsForm(linuxForm(p, "Ubuntu"), "Ubuntu"), p);
});

test("a URL opens with rundll32.exe on Windows, in both modes", () => {
  assert.deepEqual(openCommand(WIN, "https://x"), ["rundll32.exe", ["url.dll,FileProtocolHandler", "https://x"]]);
  assert.deepEqual(openCommand(WSL, "https://x"), ["rundll32.exe", ["url.dll,FileProtocolHandler", "https://x"]]);
  assert.deepEqual(openCommand(MAC, "https://x"), ["open", ["https://x"]]);
  assert.deepEqual(openCommand(LINUX, "https://x"), ["xdg-open", ["https://x"]]);
});

test("a vault file goes to Windows programs as a Windows path only in WSL mode", () => {
  assert.equal(outsidePath(WIN, "C:/v/a.png"), "C:/v/a.png");
  assert.equal(outsidePath(WIN, "//wsl.localhost/Ubuntu/v/a.png"), "//wsl.localhost/Ubuntu/v/a.png");
  assert.equal(outsidePath(WSL, "/home/me/v/a.png"), "//wsl.localhost/Ubuntu/home/me/v/a.png");
  assert.equal(outsidePath(WSL, "/mnt/c/v/a.png"), "C:/v/a.png");
  assert.equal(outsidePath(WSL, "C:/v/a.png"), "C:/v/a.png");
  assert.equal(outsidePath(LINUX, "/home/me/v/a.png"), "/home/me/v/a.png");
  assert.equal(outsidePath(MAC, "/Users/me/v/a.png"), "/Users/me/v/a.png");
});

test("the Obsidian URL names the note as Obsidian's OS sees it", () => {
  assert.equal(obsidianUrl(WIN, "C:/v/a b.md"), "obsidian://open?path=C%3A%2Fv%2Fa%20b.md");
  assert.equal(obsidianUrl(WSL, "/mnt/c/v/a b.md"), "obsidian://open?path=C%3A%2Fv%2Fa%20b.md");
  assert.equal(obsidianUrl(WSL, "/home/me/v/a.md"), "obsidian://open?path=%2F%2Fwsl.localhost%2FUbuntu%2Fhome%2Fme%2Fv%2Fa.md");
  assert.equal(obsidianUrl(LINUX, "/home/me/v/a.md"), "obsidian://open?path=%2Fhome%2Fme%2Fv%2Fa.md");
});

test("a copy failed by robocopy's rule in Windows mode and by its exit code elsewhere", () => {
  assert.equal(copyFailed(WIN, { code: 1, stdout: "copied" }), null);
  assert.equal(copyFailed(WIN, { code: 7, stdout: "" }), null);
  assert.equal(copyFailed(WIN, { code: 8, stdout: " ERROR x \n", stderr: "" }), "ERROR x");
  assert.equal(copyFailed(WIN, { code: 16, stdout: "", stderr: "" }), "copy failed");
  assert.equal(copyFailed(WSL, { code: 0, stderr: "" }), null);
  assert.equal(copyFailed(WSL, { code: 1, stderr: "cp: cannot stat 'x'\n" }), "cp: cannot stat 'x'");
  assert.equal(copyFailed(LINUX, { code: 1, stderr: "" }), "copy failed");
});

test("Windows mode copies with robocopy and backslash paths, as before", () => {
  assert.deepEqual(copyCommand(WIN, "C:/v/img", "C:/Users/me/herdr/data/vaultr/k/img", "a.png"),
    ["robocopy", ["C:\\v\\img", "C:\\Users\\me\\herdr\\data\\vaultr\\k\\img", "a.png", "/NJH", "/NJS", "/NP", "/NFL", "/NDL", "/R:0", "/W:0"]]);
});

test("WSL mode copies with sh, with both folders as Linux paths", () => {
  const script = 'mkdir -p "$2" && cp -p "$1/$3" "$2/"';
  assert.deepEqual(copyCommand(WSL, "/home/me/v/img", "C:/Users/me/herdr/data/vaultr/k/img", "a.png"),
    ["sh", ["-c", script, "vaultr", "/home/me/v/img", "/mnt/c/Users/me/herdr/data/vaultr/k/img", "a.png"]]);
  assert.deepEqual(copyCommand(WSL, "C:/v", "C:/h", "a.png"), ["sh", ["-c", script, "vaultr", "/mnt/c/v", "/mnt/c/h", "a.png"]]);
  assert.deepEqual(copyCommand(LINUX, "/home/me/v", "/home/me/.config/herdr-app/data", "a.png"),
    ["sh", ["-c", script, "vaultr", "/home/me/v", "/home/me/.config/herdr-app/data", "a.png"]]);
});

test("only a Linux-only vault in WSL mode is polled", () => {
  assert.equal(pollsVault(WSL, "/home/me/vault"), true);
  assert.equal(pollsVault(WSL, "/tmp/vault"), true);
  assert.equal(pollsVault(WSL, "//wsl.localhost/Ubuntu/home/me/vault"), true);
  assert.equal(pollsVault(WSL, "/mnt/wsl/vault"), true);
  assert.equal(pollsVault(WSL, "/mnt/c/Users/me/vault"), false);
  assert.equal(pollsVault(WSL, "/mnt/c"), false);
  assert.equal(pollsVault(WSL, "C:/Users/me/vault"), false);
  assert.equal(pollsVault(WSL, "C:\\Users\\me\\vault"), false);
  assert.equal(pollsVault(WSL, "/mnt/D/vault"), true);
  assert.equal(pollsVault(WIN, "C:/Users/me/vault"), false);
  assert.equal(pollsVault(WIN, "//wsl.localhost/Ubuntu/home/me/vault"), false);
  assert.equal(pollsVault(LINUX, "/home/me/vault"), false);
  assert.equal(pollsVault(MAC, "/Users/me/vault"), false);
});

// review RF9: the same Linux form readPlan reads by, so a Windows drive given by its WSL share path is
// watched like the drive.
test("a Windows drive is watched in any path form, as readPlan reads it with fs", () => {
  for (const v of ["//wsl.localhost/Ubuntu/mnt/c/x", "\\\\wsl$\\Ubuntu\\mnt\\c\\x", "//WSL.LOCALHOST/ubuntu/mnt/d"]) {
    assert.equal(readPlan(WSL, v).fs, true, v);
    assert.equal(pollsVault(WSL, v), false, v);
  }
  assert.equal(pollsVault(WSL, "//wsl.localhost/Debian/mnt/c/x"), true);
  for (const v of ["/home/me/v", "/mnt/D/v", "//wsl.localhost/Ubuntu/home/me/v", "C:/v", "/mnt/c/v", "//wsl.localhost/Ubuntu/mnt/c/x"]) {
    assert.equal(pollsVault(WSL, v), !readPlan(WSL, v).fs, v);
  }
});

test("a rejected watch falls back to polling in WSL mode only", () => {
  assert.equal(pollsVault(WSL, "/mnt/c/Users/me/vault", true), true);
  assert.equal(pollsVault(WSL, "C:/Users/me/vault", true), true);
  assert.equal(pollsVault(WIN, "C:/Users/me/vault", true), false);
  assert.equal(pollsVault(LINUX, "/home/me/vault", true), false);
  assert.equal(pollsVault(MAC, "/Users/me/vault", true), false);
});

test("the listing runs find on the Linux path, skipping what the walk skips", () => {
  const [cmd, args] = listCommand(WSL, "//wsl.localhost/Ubuntu/home/me/v");
  assert.equal(cmd, "find");
  assert.deepEqual(args, ["-H", "/home/me/v", "-mindepth", "1", "(", "-name", ".*", "-o", "-name", "node_modules", ")", "-prune",
    "-o", "!", "-type", "d", "-printf", "%s\\t%T@\\t%P\\0"]);
});

// The real find, where this machine has GNU find: a vault folder that is a symlink lists its
// files (review RF7), and a newline or tab in a name stays in the name (review RF8).
test("find lists a symlinked vault and keeps newlines and tabs in names", { skip: process.platform !== "linux" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "vaultr-"));
  try {
    mkdirSync(join(dir, "v", "sub"), { recursive: true });
    mkdirSync(join(dir, "v", ".obsidian"));
    for (const f of ["plain.md", "a\nb.md", "tab\there.md", "sub/x.md", ".obsidian/skip.md"]) writeFileSync(join(dir, "v", f), "x");
    symlinkSync(join(dir, "v"), join(dir, "link"));
    const [cmd, args] = listCommand(LINUX, join(dir, "link"));
    const m = parseListing(execFileSync(cmd, args, { encoding: "utf8" }));
    assert.deepEqual([...m.keys()].sort(), ["a\nb.md", "plain.md", "sub/x.md", "tab\there.md"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The capped walk (review RF3): find itself stops after the limit, the records are whole, and a
// folder that is not there still fails.
test("a capped find stops at the limit and fails for a missing folder", { skip: process.platform !== "linux" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "vaultr-"));
  try {
    mkdirSync(join(dir, "v", "sub"), { recursive: true });
    mkdirSync(join(dir, "v", ".git"));
    const names = Array.from({ length: 40 }, (_, i) => (i % 3 ? `n${i}.md` : `sub/a\nb ${i}.md`));
    for (const f of names) writeFileSync(join(dir, "v", f), "x");
    writeFileSync(join(dir, "v", ".git", "skip.md"), "x");
    const run = (limit) => { const [cmd, args] = listCommand(LINUX, join(dir, "v"), limit); return parseListing(execFileSync(cmd, args, { encoding: "utf8" })); };
    const all = run(Infinity);
    assert.equal(all.size, 40);
    for (const limit of [0, 1, 7, 39, 40, 41, 500]) {
      const m = run(limit);
      assert.equal(m.size, Math.min(limit, 40), `limit ${limit}`);
      for (const [p, sig] of m) assert.equal(all.get(p), sig, `a whole record: ${JSON.stringify(p)}`);
    }
    const [cmd, args] = listCommand(LINUX, join(dir, "gone"), 5);
    assert.throws(() => execFileSync(cmd, args, { encoding: "utf8", stdio: "pipe" }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a capped listing runs find in sh with the limit, in Linux form", () => {
  const [cmd, args] = listCommand(WSL, "C:/Users/me/v", 5001);
  assert.equal(cmd, "sh");
  assert.equal(args[0], "-c");
  assert.deepEqual(args.slice(2, 6), ["vaultr", "5001", "-H", "/mnt/c/Users/me/v"]);
  assert.deepEqual(args.slice(4), listCommand(WSL, "C:/Users/me/v")[1]);
});

test("a vault is read by fs as given outside WSL mode", () => {
  for (const env of [WIN, MAC, LINUX]) for (const v of ["C:/Users/me/v", "//wsl.localhost/Ubuntu/home/me/v", "/home/me/v", "/mnt/c/v"]) {
    assert.deepEqual(readPlan(env, v), { fs: true, root: v });
  }
});

test("in WSL mode a vault on a Windows drive is read by fs in C: form, any other by Linux path", () => {
  assert.deepEqual(readPlan(WSL, "C:/Users/me/v"), { fs: true, root: "C:/Users/me/v" });
  assert.deepEqual(readPlan(WSL, "c:/Users/me/v"), { fs: true, root: "C:/Users/me/v" });
  assert.deepEqual(readPlan(WSL, "C:\\Users\\me\\v"), { fs: true, root: "C:/Users/me/v" });
  assert.deepEqual(readPlan(WSL, "/mnt/c/Users/me/v"), { fs: true, root: "C:/Users/me/v" });
  assert.deepEqual(readPlan(WSL, "/mnt/d"), { fs: true, root: "D:/" });
  assert.deepEqual(readPlan(WSL, "/home/me/v"), { fs: false, root: "/home/me/v" });
  assert.deepEqual(readPlan(WSL, "/mnt/D/v"), { fs: false, root: "/mnt/D/v" });
  assert.deepEqual(readPlan(WSL, "/mnt/wsl/v"), { fs: false, root: "/mnt/wsl/v" });
  assert.deepEqual(readPlan(WSL, "//wsl.localhost/Ubuntu/home/me/v"), { fs: false, root: "/home/me/v" });
  assert.deepEqual(readPlan(WSL, "\\\\wsl.localhost\\Ubuntu\\home\\me\\v"), { fs: false, root: "/home/me/v" });
  assert.deepEqual(readPlan(WSL, "\\\\wsl$\\Ubuntu\\home\\me\\v"), { fs: false, root: "/home/me/v" });
  assert.deepEqual(readPlan(WSL, "//wsl.localhost/Debian/home/me/v"), { fs: true, root: "//wsl.localhost/Debian/home/me/v" });
});

test("a listing parses into paths with their size and time", () => {
  const m = parseListing("10\t1700000000.5\ta.md\0" + "0\t1700000001.0\tsub dir/b c.md\0\0" + "3\t1.0\todd\tname.md\0"
    + "4\t2.0\ta\nb.md\0" + "5\t3.0\t\ttab\tand\nline\n.md\0");
  assert.deepEqual([...m], [["a.md", "10 1700000000.5"], ["sub dir/b c.md", "0 1700000001.0"], ["odd\tname.md", "3 1.0"],
    ["a\nb.md", "4 2.0"], ["\ttab\tand\nline\n.md", "5 3.0"]]);
});

test("random names with newlines and tabs read back from a listing as written", () => {
  const parts = ["a", "é", " ", "\t", "\n", "\r", "/", ".", "\\", "$", "日", "😀", "1", "\t1\t"];
  let seed = 11;
  const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
  for (let i = 0; i < 5000; i++) {
    const rows = new Map();
    for (let k = 1 + rand(5); k > 0; k--) {
      let name = "";
      for (let j = 1 + rand(8); j > 0; j--) name += parts[rand(parts.length)];
      rows.set(name, `${rand(9999)} ${rand(9999)}.${rand(99)}`);
    }
    const text = [...rows].map(([p, st]) => `${st.replace(" ", "\t")}\t${p}\0`).join("");
    assert.deepEqual(parseListing(text), rows);
  }
});

test("changed paths are the added, removed and changed files, below the vault", () => {
  const L = (rows) => parseListing(rows.map(([p, s]) => `${s}\t1\t${p}\0`).join(""));
  const a = L([["a.md", 1], ["b.md", 1], ["c.md", 1]]);
  const b = L([["a.md", 1], ["b.md", 2], ["d.md", 1]]);
  assert.deepEqual(changedPaths("/home/me/v", a, b).sort(), ["/home/me/v/b.md", "/home/me/v/c.md", "/home/me/v/d.md"]);
  assert.deepEqual(changedPaths("/home/me/v", a, L([["c.md", 1], ["b.md", 1], ["a.md", 1]])), []);
  assert.deepEqual(changedPaths("/home/me/v", a, a), []);
});

test("random paths survive the trip to Windows form and back", () => {
  const parts = ["a", "B", " ", "é", "$", "'", '"', "%", "#", "&", "(", ")", "-", ".", "wsl$", "mnt", "c:", "x", "\\"];
  let seed = 7;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const name = () => Array.from({ length: 1 + rand(6) }, () => parts[rand(parts.length)]).join("").replace(/\//g, "") || "n";
  for (let i = 0; i < 5000; i++) {
    const segs = Array.from({ length: 1 + rand(4) }, name);
    const root = ["/home/me", "/mnt/c", "/tmp", "/mnt/wsl", "/mnt/D", ""][rand(6)];
    const p = `${root}/${segs.join("/")}`;
    // A Windows drive cannot hold a backslash in a name, so only other Linux paths keep one.
    if (!root.startsWith("/mnt/c") || !p.includes("\\")) assert.equal(linuxForm(windowsForm(p, "Ubuntu"), "Ubuntu"), p, p);
    const w = `${"CD"[rand(2)]}:/${segs.join("/").replace(/\\/g, "_")}`;
    assert.equal(windowsForm(linuxForm(w, "Ubuntu"), "Ubuntu"), w, w);
  }
});

// The Windows home the mod's fs reads below in WSL mode, as cmd.exe gives %USERPROFILE%.
const WSLH = { ...WSL, home: "C:\\Users\\me" };

test("in WSL mode a drive vault outside the Windows home is read from the distro by its /mnt path, in either form", () => {
  for (const v of ["C:/dev/notes", "c:\\dev\\notes", "/mnt/c/dev/notes", "//wsl.localhost/Ubuntu/mnt/c/dev/notes"]) {
    assert.deepEqual(readPlan(WSLH, v), { fs: false, root: "/mnt/c/dev/notes" }, v);
  }
  assert.deepEqual(readPlan(WSLH, "D:/notes"), { fs: false, root: "/mnt/d/notes" });
  assert.deepEqual(readPlan(WSLH, "/mnt/d"), { fs: false, root: "/mnt/d" });
  assert.deepEqual(readPlan(WSLH, "C:/Users/meX/v"), { fs: false, root: "/mnt/c/Users/meX/v" });
  assert.deepEqual(readPlan(WSLH, "C:/Users"), { fs: false, root: "/mnt/c/Users" });
});

test("in WSL mode a drive vault inside the Windows home is still read by fs in C: form, in either form", () => {
  for (const v of ["C:/Users/me/v", "c:/users/ME/v", "C:\\Users\\me\\v", "/mnt/c/Users/me/v", "/mnt/c/users/me/v", "//wsl.localhost/Ubuntu/mnt/c/Users/me/v"]) {
    assert.equal(readPlan(WSLH, v).fs, true, v);
  }
  assert.deepEqual(readPlan(WSLH, "/mnt/c/Users/me/v"), { fs: true, root: "C:/Users/me/v" });
  assert.deepEqual(readPlan(WSLH, "C:/Users/me"), { fs: true, root: "C:/Users/me" });
  assert.deepEqual(readPlan({ ...WSL, home: "C:/Users/me/" }, "/mnt/c/Users/me/v"), { fs: true, root: "C:/Users/me/v" });
  assert.deepEqual(readPlan(WSLH, "/home/me/v"), { fs: false, root: "/home/me/v" });
});

test("in WSL mode with no known Windows home a drive vault is read by fs, as before", () => {
  for (const home of [undefined, null, ""]) {
    assert.deepEqual(readPlan({ ...WSL, home }, "C:/dev/notes"), { fs: true, root: "C:/dev/notes" });
    assert.deepEqual(readPlan({ ...WSL, home }, "/mnt/c/dev/notes"), { fs: true, root: "C:/dev/notes" });
  }
});

test("Windows mode reads a vault outside the home by fs, which says it cannot", () => {
  for (const v of ["C:/dev/notes", "C:\\dev\\notes", "C:/Users/me/v"]) {
    assert.deepEqual(readPlan({ ...WIN, home: "C:\\Users\\me" }, v), { fs: true, root: v });
    assert.equal(pollsVault({ ...WIN, home: "C:\\Users\\me" }, v), false);
  }
});

test("in WSL mode a drive vault outside the Windows home is polled, one inside is watched", () => {
  for (const v of ["C:/dev/notes", "/mnt/c/dev/notes", "D:/notes"]) assert.equal(pollsVault(WSLH, v), true, v);
  for (const v of ["C:/Users/me/v", "/mnt/c/Users/me/v"]) {
    assert.equal(pollsVault(WSLH, v), false, v);
    assert.equal(pollsVault(WSLH, v, true), true, v);
  }
  for (const v of ["C:/dev/notes", "/mnt/c/dev/notes", "C:/Users/me/v", "/home/me/v"]) {
    assert.equal(pollsVault(WSLH, v), !readPlan(WSLH, v).fs, v);
  }
});
