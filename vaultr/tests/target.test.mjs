import { test } from "node:test";
import assert from "node:assert/strict";
import { linkTarget, rootFor, inFolder, pathRoot, rootRefusal, linkOf, typed, typedVault } from "../mods/vaultr/target.js";
import { readPlan, linuxForm, windowsForm } from "../mods/vaultr/system.js";
import { posix } from "node:path";

const WIN = { platform: "windows", homes: ["C:\\Users\\x"] };
const WSL = { platform: "windows", wsl: "Ubuntu", homes: ["/home/x", "C:\\Users\\x"] };
const HERE = { terminal: "t1", machine: null, cwd: null, pane: "p1", tab: "t1", space: "s1" };
const file = (path, extra = {}) => ({ kind: "file", raw: path ?? "x.md", path, ...extra });
const open = (vault, note, temporary, more = {}) => ({ do: "open", vault, note, temporary, line: null, ...more });

test("a link that is not a .md file passes", () => {
  assert.deepEqual(linkTarget(WIN, { kind: "url", raw: "https://x.md", url: "https://x.md" }, HERE, []), { do: "pass" });
  assert.deepEqual(linkTarget(WIN, file("C:/Users/x/a.png"), HERE, []), { do: "pass" });
  assert.deepEqual(linkTarget(WIN, file("C:/Users/x/a.md.txt"), HERE, []), { do: "pass" });
  assert.deepEqual(linkTarget(WIN, { kind: "file", raw: "a.json:4", path: null, line: 4 }, HERE, []), { do: "pass" });
});

test(".MD in any case is taken", () => {
  assert.equal(linkTarget(WIN, file("C:/Users/x/n/A.MD"), HERE, []).do, "open");
});

test("a remote link says so and is handled", () => {
  const t = linkTarget(WIN, file("/srv/a.md"), { ...HERE, machine: "box" }, []);
  assert.equal(t.do, "say");
  assert.equal(t.title, "Note on another machine");
  assert.equal(t.body, "Vaultr reads notes on this computer only: /srv/a.md");
  assert.equal(t.level, "warning");
  assert.equal(t.result, "handled");
});

test("a null path says there is no note, with the raw text, also with a line suffix", () => {
  const t = linkTarget(WIN, { kind: "file", raw: "nothere/x.md:40", path: null, line: 40 }, HERE, []);
  assert.deepEqual(t, { do: "say", title: "No note there", body: "nothere/x.md:40", level: "warning", result: "handled" });
  assert.equal(linkTarget(WIN, { kind: "file", raw: "x.md#L5-L9", path: null }, HERE, []).do, "say");
});

test("Windows mode: a note in a saved vault, case ignored, mixed separators", () => {
  assert.deepEqual(linkTarget(WIN, file("c:\\users\\X\\Vault\\a/b.md"), HERE, ["C:/Users/x/vault"]), open("C:/Users/x/vault", "a/b.md", false));
});

test("nested saved vaults pick the deepest", () => {
  const vaults = ["C:/Users/x/vault", "C:/Users/x/vault/sub"];
  assert.deepEqual(linkTarget(WIN, file("C:/Users/x/vault/sub/n.md"), HERE, vaults), open("C:/Users/x/vault/sub", "n.md", false));
  assert.deepEqual(linkTarget(WIN, file("C:/Users/x/vault/n.md"), HERE, [...vaults].reverse()), open("C:/Users/x/vault", "n.md", false));
});

test("a sibling folder with a shared prefix does not match", () => {
  const t = linkTarget(WIN, file("C:/Users/x/vault2/n.md"), HERE, ["C:/Users/x/vault"]);
  assert.equal(t.temporary, true);
  assert.equal(t.vault, "C:/Users/x/vault2");
});

test("outside every vault gives the file's folder, temporary, with the folders up to the home folder", () => {
  assert.deepEqual(linkTarget(WIN, file("C:\\Users\\x\\a\\b\\n.md"), HERE, ["C:/Users/x/vault"]),
    open("C:/Users/x/a/b", "n.md", true, { roots: ["C:/Users/x/a/b", "C:/Users/x/a", "C:/Users/x"] }));
});

test("a file in the home folder root gives the home folder only", () => {
  assert.deepEqual(linkTarget(WIN, file("C:/Users/X/n.md"), HERE, []).roots, ["C:/Users/X"]);
});

test("a file outside the home folder gives no roots", () => {
  const t = linkTarget(WIN, file("D:/notes/n.md"), HERE, []);
  assert.deepEqual(t, open("D:/notes", "n.md", true));
  assert.equal("roots" in t, false);
});

test("the line is carried", () => {
  assert.equal(linkTarget(WIN, file("C:/Users/x/vault/n.md", { line: 40, column: 2 }), HERE, ["C:/Users/x/vault"]).line, 40);
});

test("the returned vault is the stored string", () => {
  assert.equal(linkTarget(WIN, file("C:/USERS/x/Vault/n.md"), HERE, ["c:/users/x/vault"]).vault, "c:/users/x/vault");
  assert.equal(linkTarget(WSL, file("/mnt/c/Users/x/vault/n.md"), HERE, ["C:/Users/x/vault"]).vault, "C:/Users/x/vault");
});

test("WSL mode: a /mnt/c link matches a C:/ vault and the other way round", () => {
  assert.deepEqual(linkTarget(WSL, file("/mnt/c/Users/x/vault/a/n.md"), HERE, ["C:/Users/x/vault"]), open("C:/Users/x/vault", "a/n.md", false));
  assert.deepEqual(linkTarget(WSL, file("C:/Users/x/vault/n.md"), HERE, ["/mnt/c/Users/x/vault"]), open("/mnt/c/Users/x/vault", "n.md", false));
});

test("WSL mode: a guest path matches a //wsl.localhost vault, case kept", () => {
  assert.deepEqual(linkTarget(WSL, file("/home/x/notes/n.md"), HERE, ["//wsl.localhost/Ubuntu/home/x/notes"]), open("//wsl.localhost/Ubuntu/home/x/notes", "n.md", false));
  assert.equal(linkTarget(WSL, file("/home/x/Notes/n.md"), HERE, ["//wsl.localhost/Ubuntu/home/x/notes"]).temporary, true);
});

test("WSL mode: a temporary folder and its roots are in Linux form", () => {
  assert.deepEqual(linkTarget(WSL, file("/home/x/a/n.md"), HERE, []), open("/home/x/a", "n.md", true, { roots: ["/home/x/a", "/home/x"] }));
  assert.deepEqual(linkTarget(WSL, file("C:/Users/x/a/n.md"), HERE, []).roots, ["/mnt/c/Users/x/a", "/mnt/c/Users/x"]);
});

// D6: in WSL mode a note outside every home folder searches up to its path root.
test("WSL mode: a drive note outside the homes gets roots down to one folder below the drive root, in both link forms (D7)", () => {
  const want = open("/mnt/c/dev/x/v/a", "b.md", true, { roots: ["/mnt/c/dev/x/v/a", "/mnt/c/dev/x/v", "/mnt/c/dev/x", "/mnt/c/dev"] });
  assert.deepEqual(linkTarget(WSL, file("/mnt/c/dev/x/v/a/b.md"), HERE, []), want);
  assert.deepEqual(linkTarget(WSL, file("C:/dev/x/v/a/b.md"), HERE, []), want);
  assert.deepEqual(linkTarget(WSL, file("C:\\dev\\x\\v\\a\\b.md"), HERE, []), want);
  assert.deepEqual(linkTarget(WSL, file("D:/n/a.md"), HERE, []).roots, ["/mnt/d/n"]);
});

test("WSL mode: a distro note outside the homes gets roots down to one folder below / (D7)", () => {
  assert.deepEqual(linkTarget(WSL, file("/srv/notes/a.md"), HERE, []), open("/srv/notes", "a.md", true, { roots: ["/srv/notes", "/srv"] }));
  assert.deepEqual(linkTarget(WSL, file("/tmp/n.md"), HERE, []).roots, ["/tmp"]);
  assert.deepEqual(linkTarget(WSL, file("/mnt/wsl/n.md"), HERE, []).roots, ["/mnt/wsl"], "/mnt/wsl is not a drive, and /mnt is a path root (D8)");
});

// RF9: the oracle builds each expected root from the link's own segments, not with parent(). Names
// include ".", ".." and empty segments, and some paths run through a home, so the home and D6/D7
// boundaries are both crossed.
test("property: roots run from the note's folder up to the home, else to one folder below the path root", () => {
  let seed = 11;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const chars = "aZ09 -_#:%()é,;=+";
  const name = () => Array.from({ length: 1 + rand(6) }, () => chars[rand(chars.length)]).join("").trim() || "n";
  const tops = [
    { link: "/mnt/d", segs: [], top: ["mnt", "d"] },
    { link: "D:", segs: [], top: ["mnt", "d"] },
    { link: "/srv", segs: ["srv"], top: [] },
    { link: "/home/x", segs: ["home", "x"], top: [], home: 2 },
    { link: "C:/Users/x", segs: ["Users", "x"], top: ["mnt", "c"], home: 2 },
    { link: "/mnt/c/Users", segs: ["Users"], top: ["mnt", "c"] },
    { link: "/home", segs: ["home"], top: [] },
  ];
  let homes = 0, outside = 0;
  for (let i = 0; i < 5000; i++) {
    const t0 = tops[rand(tops.length)];
    const real = [...t0.segs, ...Array.from({ length: rand(4) }, name)];
    const md = `${name()}.md`;
    // What the link says: the real segments with ".", "", and "<x>/.." put in at random.
    const noisy = [];
    for (const seg of real.slice(t0.segs.length)) {
      if (rand(4) === 0) noisy.push(".");
      if (rand(4) === 0) noisy.push("");
      if (rand(4) === 0) noisy.push(name(), "..");
      noisy.push(seg);
    }
    const path = `${t0.link}/${[...noisy, md].join("/")}`;
    const all = [...t0.top, ...real];
    const t = linkTarget(WSL, file(path), HERE, []);
    const at = (n) => `/${all.slice(0, n).join("/")}`;
    // The deepest root: the home when the note is inside one, else one folder below the path root.
    const last = t0.home != null ? t0.top.length + t0.home : t0.top.length + 1;
    if (all.length < last) { assert.equal(t.do, "say", path); continue; }
    t0.home != null ? homes++ : outside++;
    const want = [];
    for (let n = all.length; n >= last; n--) want.push(at(n));
    assert.deepEqual(t, open(at(all.length), md, true, { roots: want }), path);
  }
  assert.ok(homes > 1000 && outside > 1000, `${homes} inside a home, ${outside} outside`);
});

test("WSL mode: a note inside a home still stops at the home", () => {
  assert.deepEqual(linkTarget(WSL, file("C:/Users/x/a/n.md"), HERE, []).roots, ["/mnt/c/Users/x/a", "/mnt/c/Users/x"]);
  assert.deepEqual(linkTarget({ ...WSL, homes: [] }, file("/home/x/a/n.md"), HERE, []).roots, ["/home/x/a", "/home/x", "/home"], "no known home: one below the path root");
});

// RF7: Windows drives ignore case, so a drive link stops at the Windows home whatever its case.
test("WSL mode: a drive link stops at the Windows home whatever the case", () => {
  assert.deepEqual(linkTarget(WSL, file("c:\\users\\X\\a b.md"), HERE, []).roots, ["/mnt/c/users/X"]);
  assert.deepEqual(linkTarget(WSL, file("C:/USERS/X/n/a.md"), HERE, []).roots, ["/mnt/c/USERS/X/n", "/mnt/c/USERS/X"]);
  assert.deepEqual(linkTarget({ ...WSL, homes: ["c:\\users\\x\\"] }, file("/mnt/c/Users/X/n/a.md"), HERE, []).roots, ["/mnt/c/Users/X/n", "/mnt/c/Users/X"]);
  assert.deepEqual(linkTarget(WSL, file("c:/dev/n/a.md"), HERE, []).roots, ["/mnt/c/dev/n", "/mnt/c/dev"], "lowercase c: outside the home");
});

test("WSL mode: distro paths and /mnt/C keep their case", () => {
  assert.deepEqual(linkTarget(WSL, file("/home/X/a.md"), HERE, []).roots, ["/home/X", "/home"], "not the home /home/x");
  // WSL mounts drives in lowercase: /mnt/C is a Linux folder, not drive C.
  assert.deepEqual(linkTarget(WSL, file("/mnt/C/Users/x/a.md"), HERE, []).roots, ["/mnt/C/Users/x", "/mnt/C/Users", "/mnt/C"]);
});

test("Windows mode: a note outside the home still gets no roots", () => {
  assert.equal("roots" in linkTarget(WIN, file("C:/dev/x/v/a/b.md"), HERE, []), false);
  assert.equal("roots" in linkTarget(WIN, file("/mnt/c/dev/x/b.md"), HERE, []), false);
});

// D7: a path root is never a vault: not a root, not a saved vault, not a Temporary Vault.
test("pathRoot: every form of /, a drive root and a distro root", () => {
  for (const p of ["/", "//", "/.", "/mnt/..", " / ", "\\"]) assert.equal(pathRoot(p), "system", p);
  for (const p of ["//wsl.localhost/Ubuntu/", "//wsl.localhost/Ubuntu", "//wsl$/Debian", "\\\\wsl$\\Debian\\", "//WSL.LOCALHOST/Ubuntu//"]) assert.equal(pathRoot(p), "system", p);
  for (const p of ["C:/", "C:\\", "c:", "C:", "c:/.", "D:\\x\\..", "/mnt/c", "/mnt/c/", "/mnt/z//", "/mnt/c/x/..", "//wsl.localhost/Ubuntu/mnt/c", "\\\\wsl$\\Ubuntu\\mnt\\d\\"]) assert.equal(pathRoot(p), "drive", p);
  for (const p of ["/srv", "/mnt", "/mnt/wsl", "/mnt/C", "/mnt/cc", "C:/x", "c:\\Users", "//wsl.localhost/Ubuntu/home", "//host/share", "x", "", null, "/mnt/c/x"]) assert.equal(pathRoot(p), null, String(p));
});

test("rootRefusal: a drive, the whole file system, or null", () => {
  assert.equal(rootRefusal("C:\\"), "C:\\ is a whole drive. Pick a folder inside it.");
  assert.equal(rootRefusal(" /mnt/c/ "), "/mnt/c/ is a whole drive. Pick a folder inside it.");
  assert.equal(rootRefusal("/"), "/ is the whole file system. Pick a folder inside it.");
  assert.equal(rootRefusal("/srv"), null);
});

test("linkTarget: roots never hold a path root, in any mode or form", () => {
  const envs = [WSL, { ...WSL, homes: [] }, { ...WSL, homes: ["/", "C:\\"] }, WIN, { platform: "windows", homes: ["C:\\"] }, { platform: "linux", homes: ["/"] }, { platform: "macos", homes: ["/"] }];
  const paths = ["/srv/a/b.md", "/mnt/c/a/b/c.md", "C:/a/b.md", "c:\\a\\b.md", "D:/x/y/z.md", "/home/x/a.md", "C:/Users/x/a/b.md", "/a/b.md", "//wsl.localhost/Ubuntu/srv/a.md"];
  for (const env of envs) for (const p of paths) {
    const t = linkTarget(env, file(p), HERE, []);
    for (const r of t.roots ?? []) assert.equal(pathRoot(r), null, `${p}: ${r}`);
  }
});

// D7: a note directly under a path root opens in its own app, with the toast link.js shows for a note Vaultr cannot read.
test("linkTarget: a note directly under a path root passes with a toast, in every mode and form", () => {
  const drive = { do: "say", title: "Opened outside Vaultr", body: "Vaultr does not open a whole drive as a vault. a.md opened in its own app.", level: "info", result: "pass" };
  const system = { ...drive, body: "Vaultr does not open the whole file system as a vault. a.md opened in its own app." };
  for (const p of ["C:/a.md", "c:\\a.md", "/mnt/c/a.md", "C:/x/../a.md"]) {
    assert.deepEqual(linkTarget(WSL, file(p), HERE, []), drive, `WSL ${p}`);
    assert.deepEqual(linkTarget(WIN, file(p), HERE, []), drive, `Windows ${p}`);
  }
  assert.deepEqual(linkTarget(WSL, file("/a.md"), HERE, []), system);
  assert.deepEqual(linkTarget(WSL, file("//wsl.localhost/Debian/a.md"), HERE, []), system);
  for (const platform of ["linux", "macos"]) assert.deepEqual(linkTarget({ platform, homes: ["/home/me"] }, file("/a.md"), HERE, []), system, platform);
});

// RF12: a saved path root claims no link. Its notes go by the Temporary Vault rules.
test("linkTarget: a saved path root claims no link", () => {
  const drive = linkTarget(WSL, file("C:/a.md"), HERE, []);
  assert.deepEqual(linkTarget(WSL, file("C:/a.md"), HERE, ["C:"]), drive);
  assert.deepEqual(linkTarget(WSL, file("C:/Users/x/n/a.md"), HERE, ["C:", "/mnt/c/"]), linkTarget(WSL, file("C:/Users/x/n/a.md"), HERE, []));
  assert.deepEqual(linkTarget(WSL, file("/srv/a.md"), HERE, ["/", "/mnt"]), linkTarget(WSL, file("/srv/a.md"), HERE, []));
  assert.deepEqual(linkTarget(WSL, file("C:/v/a.md"), HERE, ["C:", "C:/v"]), open("C:/v", "a.md", false));
  // Outside WSL mode /mnt is an ordinary folder, and a saved one claims its notes.
  assert.deepEqual(linkTarget({ platform: "linux", homes: ["/home/me"] }, file("/mnt/a.md"), HERE, ["/mnt"]), open("/mnt", "a.md", false));
});

// D8: in WSL mode /mnt holds every drive and is a path root. Elsewhere it is a folder.
test("pathRoot: /mnt is a path root in WSL mode only", () => {
  for (const p of ["/mnt", "/mnt/", "/mnt/c/..", "//wsl.localhost/Ubuntu/mnt", "\\\\wsl$\\Ubuntu\\mnt\\"]) assert.equal(pathRoot(p, WSL), "drives", p);
  for (const env of [WIN, { platform: "linux" }, { platform: "macos" }, undefined]) assert.equal(pathRoot("/mnt", env), null, String(env?.platform));
  assert.equal(pathRoot("/mnt/C", WSL), null);
  assert.equal(pathRoot("/mnt/wsl", WSL), null);
  assert.equal(rootRefusal("/mnt/", WSL), "/mnt/ holds every drive. Pick a folder inside it.");
  assert.equal(rootRefusal("/mnt", { platform: "linux" }), null);
});

test("linkTarget: in WSL mode a note directly in /mnt passes, and /mnt is never a root", () => {
  assert.deepEqual(linkTarget(WSL, file("/mnt/a.md"), HERE, []), { do: "say", title: "Opened outside Vaultr", body: "Vaultr does not open the folder of every drive as a vault. a.md opened in its own app.", level: "info", result: "pass" });
  assert.deepEqual(linkTarget(WSL, file("/mnt/wsl/x/a.md"), HERE, []).roots, ["/mnt/wsl/x", "/mnt/wsl"]);
});

// D8: a typed vault path is collapsed, then checked, then saved.
test("typed: . .. and empty segments collapse, and .. never climbs above the root", () => {
  const cases = [
    ["C:\\..\\c", "C:/c"], ["C:/Users/x/../../..", "C:/"], ["c:", "c:/"], ["C:\\a\\.\\\\b\\", "C:/a/b"],
    ["/mnt/c/..", "/mnt"], ["/mnt/", "/mnt"], ["/mnt", "/mnt"], ["/a/../../b", "/b"], ["//", "/"], ["/", "/"], [" /srv/./n/ ", "/srv/n"],
    ["//wsl.localhost/Ubuntu/home/..", "//wsl.localhost/Ubuntu/"], ["\\\\wsl$\\Debian\\..\\x", "//wsl$/Debian/x"],
    ["\\\\host\\share\\a\\..\\..", "//host/share/"], ["/mnt/C/..", "/mnt"], ["/srv/a\\b", "/srv/a\\b"], ["v/../w", "w"], ["", ""],
  ];
  for (const [p, want] of cases) assert.equal(typed(p), want, p);
});

test("typedVault: what the Vaults form saves, or why it refuses", () => {
  const lin = { platform: "linux" };
  assert.deepEqual(typedVault(WSL, "C:\\..\\c"), { vault: "C:/c", refused: null });
  assert.deepEqual(typedVault(WSL, "/mnt/c/.."), { vault: null, refused: "/mnt holds every drive. Pick a folder inside it." });
  assert.deepEqual(typedVault(WSL, "/mnt"), { vault: null, refused: "/mnt holds every drive. Pick a folder inside it." });
  assert.deepEqual(typedVault(WSL, "/mnt/"), { vault: null, refused: "/mnt holds every drive. Pick a folder inside it." });
  assert.deepEqual(typedVault(lin, "/mnt/"), { vault: "/mnt", refused: null });
  assert.deepEqual(typedVault(WSL, "/mnt/C"), { vault: "/mnt/C", refused: null });
  assert.deepEqual(typedVault(WSL, "C:/Users/x/../../.."), { vault: null, refused: "C:/ is a whole drive. Pick a folder inside it." });
  assert.deepEqual(typedVault(WIN, "C:/Users/x/../../.."), { vault: null, refused: "C:/ is a whole drive. Pick a folder inside it." });
  assert.deepEqual(typedVault(WSL, "/srv/../.."), { vault: null, refused: "/ is the whole file system. Pick a folder inside it." });
  assert.deepEqual(typedVault(WSL, "C:\\Users\\x\\notes\\"), { vault: "C:/Users/x/notes", refused: null });
  assert.deepEqual(typedVault(WSL, "  "), { vault: null, refused: null });
});

// RF10 / D8: the check and the reader agree. A typed path that passes is never read at a path root,
// in the form the reader opens, resolved as the system resolves it.
test("property: a typed path that passes is not a path root in the reader's form", () => {
  let seed = 11;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const tops = ["C:", "c:", "D:\\", "C:\\", "/", "//", "/mnt", "/mnt/c", "/mnt/C", "/mnt/z", "//wsl.localhost/Ubuntu", "\\\\wsl$\\Ubuntu", "//wsl$/Debian", "/home/x", "C:/Users/x", "\\\\host\\share", " ", ""];
  const segs = ["..", ".", "", "c", "C", "mnt", "x", "Users", "a b", "é"];
  const envs = [WSL, { ...WSL, home: "C:\\Users\\x" }, WIN, { platform: "linux" }, { platform: "macos" }];
  let passed = 0;
  for (let i = 0; i < 40000; i++) {
    const sep = rnd(2) ? "/" : "\\";
    let s = tops[rnd(tops.length)];
    for (let k = rnd(6); k > 0; k--) s += sep + segs[rnd(segs.length)];
    if (rnd(4) === 0) s += sep;
    for (const env of envs) {
      const { vault, refused } = typedVault(env, s);
      if (refused || !vault) continue;
      passed++;
      const { root } = readPlan(env, vault);
      const forms = env.wsl ? [linuxForm(root, env.wsl), windowsForm(root, env.wsl)] : [root];
      for (const f of forms) {
        const resolved = f.startsWith("/") && !f.startsWith("//") ? posix.normalize(f) : f;
        assert.equal(pathRoot(resolved, env), null, `${s} -> ${vault} -> ${f}`);
        assert.equal(pathRoot(f, env), null, `${s} -> ${vault} -> ${f}`);
      }
    }
  }
  assert.ok(passed > 10000, `only ${passed} passed`);
});

// Rereview-1 FF-a: from the click through rootFor to what the view takes (linkOf), at the deepest root allowed.
test("a clicked note re-rooted at the deepest allowed root reaches the view whole", async () => {
  const cases = [
    [WSL, "/srv/notes/a.md", "/srv", "notes/a.md"],
    [WSL, "C:/dev/x/b.md", "/mnt/c/dev", "x/b.md"],
    [WSL, "/mnt/c/dev/b.md", "/mnt/c/dev", "b.md"],
    [{ ...WSL, homes: [] }, "/home/x/a/n.md", "/home", "x/a/n.md"],
    [WSL, "C:/Users/x/a/n.md", "/mnt/c/Users/x", "a/n.md"],
  ];
  for (const [env, path, deepest, note] of cases) {
    const t = linkTarget(env, file(path), HERE, []);
    assert.equal(t.roots.at(-1), deepest, path);
    const asked = [];
    const r = await rootFor(t, (f) => { asked.push(f); return f === deepest; });
    assert.equal(asked.some((f) => pathRoot(f)), false, path);
    assert.deepEqual(linkOf({ ...r, n: 1, slot: "dialog" }), { vault: deepest, note, temporary: true, obsidian: true, line: null, shared: false }, path);
  }
});

test("linkOf: a vault and a note, or null", () => {
  assert.deepEqual(linkOf({ vault: "C:\\v\\", note: "a\\b.md", line: "4" }), { vault: "C:/v", note: "a/b.md", temporary: false, obsidian: false, line: 4, shared: false });
  assert.equal(linkOf({ vault: "", note: "a.md" }), null);
  assert.equal(linkOf({ vault: "/v" }), null);
  assert.equal(linkOf(null), null);
});

test("inFolder joins a name below a folder, / included", () => {
  assert.equal(inFolder("/", ".obsidian"), "/.obsidian");
  assert.equal(inFolder("/mnt/c", ".obsidian"), "/mnt/c/.obsidian");
  assert.equal(inFolder("C:/", ".obsidian"), "C:/.obsidian");
});

const temp = { do: "open", vault: "C:/h/a/x/y", note: "n.md", temporary: true, line: null, roots: ["C:/h/a/x/y", "C:/h/a/x", "C:/h/a", "C:/h"] };

test("rootFor: .obsidian two levels up gives that folder", async () => {
  const t = await rootFor(temp, (f) => f === "C:/h/a");
  assert.equal(t.vault, "C:/h/a");
  assert.equal(t.note, "x/y/n.md");
  assert.equal(t.obsidian, true);
  assert.equal(t.temporary, true);
});

test("rootFor: two .obsidian folders on the way pick the nearer, and stop asking", async () => {
  const asked = [];
  const t = await rootFor(temp, async (f) => { asked.push(f); return f === "C:/h/a/x" || f === "C:/h"; });
  assert.equal(t.vault, "C:/h/a/x");
  assert.equal(t.note, "y/n.md");
  assert.deepEqual(asked, ["C:/h/a/x/y", "C:/h/a/x"]);
});

test("rootFor: none gives the file's folder, without obsidian", async () => {
  const t = await rootFor(temp, () => false);
  assert.equal(t.vault, "C:/h/a/x/y");
  assert.equal(t.note, "n.md");
  assert.equal("obsidian" in t, false);
});

test("rootFor: a target with no roots is unchanged", async () => {
  const t = { do: "open", vault: "D:/n", note: "n.md", temporary: true, line: null };
  assert.equal(await rootFor(t, () => { throw new Error("asked"); }), t);
});

// Property: for random names over the special characters, the vault and note put back together
// give the clicked file, and a temporary note is a bare file name.
// Herdr joins a relative link to the terminal's folder without collapsing it (review RF2).
test("Windows mode: . and .. segments are collapsed before matching a vault", () => {
  const saved = ["C:/Users/x/vault"];
  assert.deepEqual(linkTarget(WIN, file("C:\\Users\\x\\vault\\./plan.md"), HERE, saved), open("C:/Users/x/vault", "plan.md", false));
  assert.deepEqual(linkTarget(WIN, file("C:\\Users\\x\\vault\\sub/../plan.md"), HERE, saved), open("C:/Users/x/vault", "plan.md", false));
  assert.deepEqual(linkTarget(WIN, file("C:\\Users\\x\\proj\\../vault/docs/./plan.md"), HERE, saved), open("C:/Users/x/vault", "docs/plan.md", false));
  assert.deepEqual(linkTarget(WIN, file("C:/Users/x/vault/./a/.//b/../n.md"), HERE, ["C:/Users/x/./vault/"]), open("C:/Users/x/./vault/", "a/n.md", false), "the stored vault string is returned");
});

test("Windows mode: a temporary folder from a dotted path is the real folder, its roots too", () => {
  assert.deepEqual(linkTarget(WIN, file("C:\\Users\\x\\proj\\../notes/./a.md"), HERE, []),
    open("C:/Users/x/notes", "a.md", true, { roots: ["C:/Users/x/notes", "C:/Users/x"] }));
  assert.deepEqual(linkTarget(WIN, file("C:/Users/x/../../../a.md"), HERE, ["C:/Users/x"]).body, "Vaultr does not open a whole drive as a vault. a.md opened in its own app.", ".. stops at the drive");
});

test("WSL mode: . and .. segments are collapsed, guest and /mnt/c paths alike", () => {
  assert.deepEqual(linkTarget(WSL, file("/home/x/proj/./../gvault/Sub/n.md"), HERE, ["//wsl.localhost/Ubuntu/home/x/gvault"]),
    open("//wsl.localhost/Ubuntu/home/x/gvault", "Sub/n.md", false));
  assert.deepEqual(linkTarget(WSL, file("/mnt/c/Users/x/proj/../vault/a.md"), HERE, ["C:/Users/x/vault"]), open("C:/Users/x/vault", "a.md", false));
  assert.deepEqual(linkTarget(WSL, file("/home/x/a/../b/./n.md"), HERE, []), open("/home/x/b", "n.md", true, { roots: ["/home/x/b", "/home/x"] }));
});

// Property: a link with "." and "x/.." segments put in at random gives the same target as without.
test("property: dot segments never change the target", () => {
  let seed = 3;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const chars = "aZ09 .-_#()[]é~";
  const name = () => Array.from({ length: 1 + rand(6) }, () => chars[rand(chars.length)]).join("").replace(/^\.+|[ .]+$/g, "") || "n";
  for (let i = 0; i < 3000; i++) {
    const wsl = i % 2 === 1;
    const env = wsl ? WSL : WIN;
    const parts = ["Users", "x", ...Array.from({ length: rand(4) }, name), `${name()}.md`];
    const vaults = rand(2) ? [`C:/Users/x/${parts[2] ?? "v"}`] : [];
    const plain = (wsl ? "/mnt/c/" : "C:/") + parts.join("/");
    const dotted = (wsl ? "/mnt/c/" : "C:/") + parts.flatMap((p, k) => {
      const extra = [];
      if (k >= 2 && rand(3) === 0) extra.push(".");
      if (k >= 2 && rand(3) === 0) extra.push(name(), "..");
      return [...extra, p];
    }).join(rand(2) && !wsl ? "\\" : "/");
    assert.deepEqual(linkTarget(env, file(dotted), HERE, vaults), linkTarget(env, file(plain), HERE, vaults), dotted);
  }
});

test("property: vault + note give back the file, in Windows and WSL mode", () => {
  let seed = 7;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const chars = "aZ09 .-_#:%()[]{}'&@!~é,;=+";
  const name = () => Array.from({ length: 1 + rand(8) }, () => chars[rand(chars.length)]).join("").replace(/^\.+|[ .]+$/g, "") || "n";
  for (let i = 0; i < 3000; i++) {
    const wsl = i % 2 === 1;
    const env = wsl ? WSL : WIN;
    const vaultParts = ["Users", "x", ...Array.from({ length: rand(3) }, name)];
    const noteParts = [...Array.from({ length: rand(3) }, name), `${name()}.md`];
    const vault = `C:/${vaultParts.join("/")}`;
    const saved = rand(2) === 0;
    const path = (wsl ? `/mnt/c/${vaultParts.join("/")}` : vault.replace(/\//g, rand(2) ? "\\" : "/")) + "/" + noteParts.join("/");
    const t = linkTarget(env, file(path), HERE, saved ? [vault] : []);
    assert.equal(t.do, "open", path);
    const whole = wsl ? `/mnt/c/${vaultParts.join("/")}/${noteParts.join("/")}` : `${vault}/${noteParts.join("/")}`;
    if (saved) {
      assert.equal(t.vault, vault, path);
      assert.equal(t.note, noteParts.join("/"), path);
    } else {
      assert.equal(`${t.vault}/${t.note}`, whole, path);
      assert.equal(t.note.includes("/"), false, path);
      assert.equal(t.roots[0], t.vault, path);
      assert.equal(t.roots.at(-1), wsl ? "/mnt/c/Users/x" : "C:/Users/x", path);
    }
  }
});

// In Linux a leading "//" is "/". Herdr joining a link at a root folder doubles the separator (re-review RF15).
test("WSL mode: a leading // is / unless it names a distro", () => {
  const saved = ["/home/me/notes"];
  const want = open("/home/me/notes", "a.md", false);
  assert.deepEqual(linkTarget(WSL, file("//home/me/notes/a.md"), HERE, saved), want);
  assert.deepEqual(linkTarget(WSL, file("\\\\wsl.localhost\\Ubuntu\\\\home\\me\\notes\\a.md"), HERE, saved), want);
  assert.deepEqual(linkTarget(WSL, file("//./home/me/notes/a.md"), HERE, saved), want);
  assert.deepEqual(linkTarget(WSL, file("//wsl$/Ubuntu//home/me/./notes/a.md"), HERE, saved), want);
  assert.deepEqual(linkTarget(WSL, file("//wsl.localhost/Debian//srv/./n/../a.md"), HERE, []),
    open("//wsl.localhost/Debian/srv", "a.md", true), "another distro keeps its root");
});

// macOS and Linux read a leading "//" as "/" too (re-review 2 RF24).
test("macOS and Linux: a leading // is /", () => {
  for (const platform of ["macos", "linux"]) {
    const env = { platform, homes: ["/Users/me"] };
    assert.deepEqual(linkTarget(env, file("//Users/me/notes/a.md"), HERE, ["/Users/me/notes"]), open("/Users/me/notes", "a.md", false), platform);
  }
});

test("each form joined at a root folder matches its vault, in both modes", () => {
  const rel = ["a.md", "./a.md", "x/../a.md", "../a.md"];
  const roots = [
    [WSL, "/", "home/me/notes", ["/home/me/notes", "//wsl.localhost/Ubuntu/home/me/notes"]],
    [WSL, "\\\\wsl.localhost\\Ubuntu\\", "home\\me\\notes", ["/home/me/notes", "//wsl.localhost/Ubuntu/home/me/notes"]],
    [WSL, "C:\\", "Users\\x\\vault", ["C:/Users/x/vault", "/mnt/c/Users/x/vault"]],
    [WIN, "C:\\", "Users\\x\\vault", ["C:/Users/x/vault"]],
    [WIN, "\\\\wsl.localhost\\Ubuntu\\", "home\\me\\notes", ["//wsl.localhost/Ubuntu/home/me/notes"]],
  ];
  for (const [env, root, folder, vaults] of roots) {
    for (const r of rel) {
      const dirs = r.startsWith("../") ? `${folder}\\sub\\` : `${folder}\\`;
      for (const sep of ["", "\\", "/"]) {
        const path = `${root}${sep}${dirs}${r}`.replace(/\\/g, env === WSL && root === "/" ? "/" : "\\");
        for (const v of vaults) assert.deepEqual(linkTarget(env, file(path), HERE, [v]), open(v, "a.md", false), `${path} in ${v}`);
      }
    }
  }
});
