import { test } from "node:test";
import assert from "node:assert/strict";
import {
  pathKey, within, parseRoots, rootsText, pickRoot, placeRoot, localPath, ROOTS_VERSION, below, registerIn, vaultOf, vaultGroups, planWalk,
  firstRoots, addRoot, removeRoot, renameRoot, setRootField, setFallback, addRepo, removeRepo, detectLayout, writeRoots,
} from "../mods/command-centr/roots.js";

const VAULT = { name: "vault", docs: "C:/u/vault/docs", vault: "C:/u/vault", layout: "repo", fallback: true };
const HOME_A = { name: "home-a", docs: "C:/dev/home-a/docs", repos: ["C:/dev/repo-a", "C:/dev/repo-b"] };
const HOME_B = { name: "home-b", docs: "/home/u/home-b/docs", repos: ["/home/u/repo-c", "C:\\dev\\repo-b"] };
const file = (...roots) => JSON.stringify({ version: 1, roots });
const read = (...roots) => parseRoots(file(...roots));

// --- Test 1: parse and validate. ---

test("roots 1: a valid file gives every Root with its defaults and the fallback", () => {
  const r = read(VAULT, HOME_A, HOME_B);
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.equal(r.problem, null);
  assert.equal(r.fallback.name, "vault");
  assert.deepEqual(r.roots.map((x) => [x.name, x.layout, x.vault, x.home]), [
    ["vault", "repo", "C:/u/vault", null],
    ["home-a", "flat", "C:/dev/home-a/docs", "C:/dev/home-a"],
    ["home-b", "flat", "/home/u/home-b/docs", "/home/u/home-b"],
  ]);
  assert.deepEqual(r.warnings, ["C:\\dev\\repo-b is listed by home-a and home-b"]);
  assert.equal(r.newer, false);
});

test("roots 1: a file that is not JSON, not an object, or has no roots list is refused with its line and column", () => {
  const bad = parseRoots('{\n  "version": 1,\n  "roots": [\n    { "name": "vault" ,, }\n  ]\n}');
  assert.equal(bad.ok, false);
  assert.equal(bad.error.line, 4);
  assert.ok(bad.error.column > 1);
  assert.equal(parseRoots("[]").ok, false);
  assert.equal(parseRoots("null").ok, false);
  assert.match(parseRoots('{"roots": {}}').error.message, /"roots" is not a list/);
  assert.equal(parseRoots("").ok, false);
});

test("roots 1: each bad Root is skipped with its error and the rest work", () => {
  const r = read(
    VAULT,
    { name: "Bad Name", docs: "C:/x/docs" },
    { name: "rel", docs: "docs" },
    { name: "vault-out", docs: "C:/a/docs", vault: "C:/b" },
    { name: "lay", docs: "C:/l/docs", layout: "tree" },
    { name: "rep", docs: "C:/r/docs", repos: ["relative"] },
    { name: "home-a", docs: "C:/dev/home-a/docs" },
    { name: "home-a", docs: "C:/dev/other/docs" },
    { name: "inner", docs: "C:/u/vault/docs/inner" },
    { name: "fb", docs: "C:/f/docs", fallback: "yes" },
    7,
  );
  assert.deepEqual(r.roots.map((x) => x.name), ["vault", "home-a"]);
  assert.deepEqual(r.errors.map((e) => [e.index, e.message.split(" ")[0]]), [
    [1, "name"], [2, "docs"], [3, "vault"], [4, "layout"], [5, "repos"], [7, "the"], [8, "docs"], [9, "fallback"], [10, "not"],
  ]);
  assert.match(r.errors.find((e) => e.index === 8).message, /inside the Root vault's docs/);
});

test("roots 1: no fallback, or two, is a problem with the set", () => {
  const none = read(HOME_A);
  assert.equal(none.fallback, null);
  assert.equal(none.problem, "no fallback Root");
  const two = read(VAULT, { ...HOME_A, fallback: true });
  assert.equal(two.fallback, null);
  assert.equal(two.problem, "2 fallback Roots: vault, home-a");
  // Q52: a Home root may be the fallback.
  assert.equal(read({ ...HOME_A, fallback: true }).fallback.name, "home-a");
});

test("roots 1: a higher version is read with the fields it knows", () => {
  const r = parseRoots(JSON.stringify({ version: ROOTS_VERSION + 1, roots: [VAULT], future: true }));
  assert.equal(r.ok, true);
  assert.equal(r.newer, true);
  assert.equal(r.fallback.name, "vault");
});

test("roots 1: a round trip keeps unknown keys, order and the file's line ending", () => {
  const data = { version: 1, mine: { x: [1, 2] }, roots: [{ name: "vault", docs: "C:/v", fallback: true, color: "red" }] };
  const text = JSON.stringify(data, null, 2).replace(/\n/g, "\r\n") + "\r\n";
  const r = parseRoots(text);
  assert.deepEqual(r.roots[0].name, "vault");
  assert.equal(rootsText(r.data, "\r\n"), text);
  assert.deepEqual(Object.keys(r.data), ["version", "mine", "roots"]);
});

// A seeded random source, so a failure repeats.
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
const SPECIAL = ["\\", "/", "\"", "'", ":", " ", "\n", "\t", "é", "{", "}", "[", "]", ",", "C:", "\\\\wsl$", "\u2028", "😀", "a", "Z"];
const word = (r, n = 1 + Math.floor(r() * 8)) => Array.from({ length: n }, () => SPECIAL[Math.floor(r() * SPECIAL.length)]).join("");

test("roots 1 (property): 5,000 random files with unknown keys read back the same object", () => {
  const r = rng(73);
  for (let n = 0; n < 5000; n++) {
    const data = { version: 1, roots: [{ ...VAULT, [word(r)]: word(r) }, { name: "home-a", docs: `C:/${word(r)}/docs`, extra: { [word(r)]: [word(r), n] } }] };
    data[word(r)] = word(r);
    const eol = r() < 0.5 ? "\n" : "\r\n";
    const text = rootsText(data, eol);
    const back = parseRoots(text);
    assert.equal(back.ok, true, text);
    assert.deepEqual(back.data, data);
    assert.equal(rootsText(back.data, eol), text);
  }
});

// --- Test 2: pathKey. ---

test("roots 2: C:\\x, C:/x and /mnt/c/x are one key; a WSL share path equals its POSIX path", () => {
  assert.equal(pathKey("C:\\Dev\\X"), "c:/dev/x");
  assert.equal(pathKey("C:/Dev/X"), "c:/dev/x");
  assert.equal(pathKey("/mnt/c/Dev/X"), "c:/dev/x");
  assert.equal(pathKey("\\\\wsl.localhost\\Ubuntu\\home\\U\\x"), "/home/U/x");
  assert.equal(pathKey("\\\\wsl$\\Ubuntu\\home\\U\\x"), "/home/U/x");
  assert.equal(pathKey("/home/U/x"), "/home/U/x");
  assert.equal(pathKey("/home/U/x/"), "/home/U/x");
  assert.equal(pathKey("C:/x/"), "c:/x");
  assert.equal(pathKey("\\\\?\\C:\\x"), "c:/x");
  assert.equal(pathKey("/"), "/");
});

test("roots 2: within needs a whole folder name", () => {
  assert.ok(within("/mnt/c/dev/repo-a/src", "C:\\dev\\repo-a"));
  assert.ok(within("C:/dev/repo-a", "c:/dev/repo-a/"));
  assert.ok(!within("C:/dev/repo-ab", "C:/dev/repo-a"));
  assert.ok(!within("/home/u/X", "/home/u/x"));
});

test("RF16: pathKey resolves . and .. and never climbs above the drive, the share or /", () => {
  assert.equal(pathKey("C:/a/x/.."), "c:/a");
  assert.equal(pathKey("C:/a/./b/."), "c:/a/b");
  assert.equal(pathKey("C:\\a\\q\\..\\..\\..\\etc"), "c:/etc");
  assert.equal(pathKey("/mnt/c/a/../../.."), "c:");
  assert.equal(pathKey("/home/u/../../../x"), "/x");
  assert.equal(pathKey("/.."), "/");
  assert.equal(pathKey("\\\\srv\\share\\a\\..\\..\\b"), "//srv/share/b");
  assert.equal(pathKey("a/../../b"), "../b");
  assert.ok(!within("C:/a/q/../../../etc", "C:/a"));
  assert.ok(within("C:/a/q/../r", "C:/a"));
  assert.ok(within("C:/a/x/..", "C:/a"));
  assert.equal(below("C:/A/q/../R/s", "c:/a"), "R/s");
});

test("RF16 (property): 5,000 random paths with . and .. equal the path they resolve to", () => {
  const r = rng(16);
  const seg = () => ["a", "B", "c d", "é", "x.y", "..x", ".git"][Math.floor(r() * 7)];
  for (let c = 0; c < 5000; c++) {
    const real = [];
    const written = [];
    for (let n = Math.floor(r() * 8); n > 0; n--) {
      const k = r();
      if (k < 0.2) written.push(".");
      else if (k < 0.45) { written.push(".."); real.pop(); }
      else { const s = seg(); written.push(s); real.push(s); }
    }
    const drive = r() < 0.5 ? "C:" : "/mnt/c";
    const sep = r() < 0.5 ? "/" : "\\";
    const path = [drive, ...written].join(drive === "C:" ? sep : "/");
    assert.equal(pathKey(path), pathKey(["C:", ...real].join("/")), path);
    assert.equal(pathKey(pathKey(path)), pathKey(path), path);
    assert.equal(within(path, "C:/" + (real[0] ?? "zz")), real.length > 0, path);
  }
});

test("roots 2 (property): every form of 5,000 random Windows paths gives one key", () => {
  const r = rng(51234);
  // A folder name: letters, digits and marks, with a space only inside.
  const chars = () => Array.from({ length: 1 + Math.floor(r() * 6) }, () => "aBz09.-_é"[Math.floor(r() * 9)]).join("");
  const seg = () => chars() + (r() < 0.3 ? ` ${chars()}` : "");
  for (let n = 0; n < 5000; n++) {
    const drive = "cdeCDE"[Math.floor(r() * 6)];
    const parts = Array.from({ length: Math.floor(r() * 5) }, seg);
    const forms = [
      `${drive}:/${parts.join("/")}`, `${drive}:\\${parts.join("\\")}`, `/mnt/${drive.toLowerCase()}/${parts.join("/")}`,
      `${drive}:/${parts.join("/")}/`, `\\\\?\\${drive}:\\${parts.join("\\")}`,
    ];
    const keys = new Set(forms.map(pathKey));
    assert.equal(keys.size, 1, forms.join(" | "));
    const key = [...keys][0];
    assert.equal(key, key.toLowerCase());
    assert.ok(!key.endsWith("/"), key);
    const posix = `/home/${parts.join("/")}`;
    assert.equal(pathKey(`\\\\wsl.localhost\\Distro\\home\\${parts.join("\\")}`), pathKey(posix));
  }
});

test("localPath: under WSL a drive path is /mnt; on Windows /mnt is a drive path", () => {
  assert.equal(localPath("C:\\Users\\u\\docs", "wsl"), "/mnt/c/Users/u/docs");
  assert.equal(localPath("C:/", "wsl"), "/mnt/c");
  assert.equal(localPath("\\\\wsl.localhost\\Ubuntu\\home\\u", "wsl"), "/home/u");
  assert.equal(localPath("/home/u", "wsl"), "/home/u");
  assert.equal(localPath("/mnt/c/Users/u/", "windows"), "C:/Users/u");
  assert.equal(localPath("C:/x", "linux"), "C:/x");
});

// --- Test 3: pickRoot. ---

const ROOTS = read(VAULT, HOME_A, HOME_B, { name: "nested", docs: "C:/dev/home-a/sub/docs", home: "C:/dev/home-a/sub", repos: ["C:/dev/repo-a/pkg"] }).roots;
const [vault, homeA, homeB, nested] = ROOTS;
const at = (cwd, commonTop = null) => ({ cwd, repoTop: commonTop, commonTop });
const names = (p) => ({ ...p, root: p.root?.name, candidates: p.candidates?.map((r) => r.name), others: p.others?.map((r) => r.name) });

test("roots 3: step 1 picks the Home root whose home holds the place, or whose home is the common top", () => {
  assert.deepEqual(names(pickRoot(at("/mnt/c/dev/home-a/wiki"), ROOTS)), { kind: "root", root: "home-a", step: 1, why: "home C:/dev/home-a", candidates: undefined, others: undefined });
  // A worktree of the home repo outside it.
  assert.equal(pickRoot(at("C:/wt/home-a-x", "C:/dev/home-a"), ROOTS).root, homeA);
  // The deepest home wins: no tie.
  const deep = pickRoot(at("C:/dev/home-a/sub/x"), ROOTS);
  assert.equal(deep.root, nested);
  assert.equal(deep.step, 1);
});

test("roots 3: step 2 picks the Home root that covers the repo, inside it or by its common top", () => {
  assert.deepEqual([pickRoot(at("C:/dev/repo-a/src"), ROOTS).root, pickRoot(at("C:/dev/repo-a/src"), ROOTS).step], [homeA, 2]);
  assert.equal(pickRoot(at("C:/elsewhere/wt", "C:/dev/repo-a"), ROOTS).root, homeA);
  assert.equal(pickRoot(at("/home/u/repo-c"), ROOTS).root, homeB);
  // The deepest repo wins.
  assert.equal(pickRoot(at("C:/dev/repo-a/pkg/x"), ROOTS).root, nested);
});

test("roots 3: a repo two Home roots cover is a tie at step 2", () => {
  const p = pickRoot(at("/mnt/c/dev/repo-b"), ROOTS);
  assert.equal(p.kind, "tie");
  assert.equal(p.step, 2);
  assert.deepEqual(p.candidates.map((r) => r.name), ["home-a", "home-b"]);
});

test("roots 3: step 3 takes the one Home root that holds the ticket; two are a tie", () => {
  const p = pickRoot(at("C:/nowhere"), ROOTS, (r, how) => r === homeB && how === "other");
  assert.deepEqual([p.root, p.step], [homeB, 3]);
  const tie = pickRoot(at("C:/nowhere"), ROOTS, (r) => r === homeA || r === homeB);
  assert.deepEqual([tie.kind, tie.step, tie.candidates.length], ["tie", 3, 2]);
});

test("roots 3: step 4 is the fallback; with none, nothing is picked", () => {
  assert.deepEqual([pickRoot(at("C:/nowhere"), ROOTS).root, pickRoot(at("C:/nowhere"), ROOTS).step], [vault, 4]);
  assert.deepEqual(pickRoot(at("C:/nowhere"), read(HOME_A).roots), { kind: "none" });
});

test("roots 3 (D7): a picked Home root without the ticket, while another holds it, is elsewhere", () => {
  const p = pickRoot(at("C:/dev/repo-a"), ROOTS, (r) => r === homeB);
  assert.deepEqual([p.kind, p.root, p.others], ["elsewhere", homeA, [homeB]]);
});

test("roots 3 (Q56): a ticket only the fallback holds keeps writing there, with a migrate note", () => {
  const p = pickRoot(at("C:/dev/repo-a"), ROOTS, (r, how) => r === vault && how === "fallback");
  assert.deepEqual([p.root, p.step, p.note], [vault, 4, "in vault, not home-a: migrate"]);
  const both = pickRoot(at("C:/dev/repo-a"), ROOTS, (r) => r === vault || r === homeA);
  assert.deepEqual([both.root, both.step, both.note], [homeA, 2, "also in vault: migrate"]);
});

test("roots 3: placeRoot gives steps 1 and 2 alone", () => {
  assert.equal(placeRoot(at("C:/nowhere"), ROOTS), null);
  assert.equal(placeRoot(at("C:/dev/repo-a"), ROOTS).root, homeA);
});

test("roots 1: the error's line and column point at the first bad character", () => {
  const at = (text) => { const e = parseRoots(text).error; return [e.line, e.column, e.message]; };
  assert.deepEqual(at('{\n  "roots": [,]\n}'), [2, 13, 'unexpected ","']);
  assert.deepEqual(at('{\n  "roots": []\n'), [3, 1, "unexpected end"]);
  assert.deepEqual(at('{ "a": "x\\q" }'), [1, 11, 'unexpected "q"']);
  assert.deepEqual(at('{ "a": 1 } x'), [1, 12, 'unexpected "x"']);
  assert.deepEqual(at('{ "a": tru }'), [1, 8, 'unexpected "t"']);
});

// --- T2 (#95): Command Centr walks every Root. ---

const R = (name, docs, more = {}) => ({ name, docs, vault: more.vault ?? docs, layout: more.layout ?? "flat", fallback: false, repos: [], ...more });

test("walk: below gives the path under a folder in the path's own case, whatever the forms", () => {
  assert.equal(below("C:/Users/Me/Vault/docs/a/b.md", "C:/Users/Me/Vault"), "docs/a/b.md");
  assert.equal(below("/mnt/c/Users/Me/Vault/Docs", "c:\\users\\me\\vault"), "Docs");
  assert.equal(below("C:/x", "C:/x/"), "");
  assert.equal(below("//wsl.localhost/Ubuntu/home/me/v/n.md", "/home/me/v"), "n.md");
  assert.equal(below("C:/xy/n.md", "C:/x"), null);
  assert.equal(below("/home/Me/n.md", "/home/me"), null);
});

test("walk: a Root's layout decides which decisions.md count below its docs", () => {
  assert.equal(registerIn("sample-repo/51234-dup/decisions.md", "repo"), true);
  assert.equal(registerIn("51236-flat-ticket/decisions.md", "flat"), true);
  assert.equal(registerIn("51236-flat-ticket/decisions.md", "repo"), false);
  assert.equal(registerIn("sample-repo/51234-dup/decisions.md", "flat"), false);
  assert.equal(registerIn("a/b/51234-dup/decisions.md", "repo"), false);
  assert.equal(registerIn("sample-repo/notes/decisions.md", "repo"), false);
  assert.equal(registerIn("51238-no-register/specs/plan.md", "flat"), false);
  assert.equal(registerIn("51236-flat-ticket/Decisions.md", "flat"), false);
});

test("walk: an absolute path belongs to the Root whose vault holds it, the deepest first", () => {
  const roots = [R("vault", "C:/v/docs", { vault: "C:/v" }), R("inner", "C:/v/home/docs"), R("b", "C:/b/docs")];
  assert.equal(vaultOf("c:\\v\\home\\docs\\1-x\\n.md", roots).name, "inner");
  assert.equal(vaultOf("/mnt/c/v/notes/n.md", roots).name, "vault");
  assert.equal(vaultOf("C:/elsewhere/n.md", roots), null);
});

test("walk: one group per distinct vault, and a roots.json change re-walks only added or changed groups", () => {
  const before = vaultGroups([R("vault", "C:/v/docs", { vault: "C:/v", layout: "repo", fallback: true }), R("home-a", "C:/a/docs"), R("home-b", "C:/b/docs")]);
  assert.deepEqual([...before.keys()], ["c:/v", "c:/a/docs", "c:/b/docs"]);
  assert.deepEqual(before.get("c:/v").roots.map((r) => r.name), ["vault"]);
  const shared = vaultGroups([R("x", "C:/v/docs", { vault: "C:/v" }), R("y", "C:/v/other", { vault: "C:\\V" })]);
  assert.deepEqual([...shared.keys()], ["c:/v"]);
  assert.deepEqual(shared.get("c:/v").roots.map((r) => r.name), ["x", "y"]);
  // home-a renamed (no walk), home-b's layout changed, home-c added, vault removed.
  const after = vaultGroups([R("first", "C:/a/docs"), R("home-b", "C:/b/docs", { layout: "repo" }), R("home-c", "C:/c/docs")]);
  assert.deepEqual(planWalk(before, after), { walk: ["c:/b/docs", "c:/c/docs"], drop: ["c:/v"], keep: ["c:/a/docs"] });
  assert.deepEqual(planWalk(after, after), { walk: [], drop: [], keep: ["c:/a/docs", "c:/b/docs", "c:/c/docs"] });
  // The same docs read through another vault is a changed group.
  const moved = vaultGroups([R("first", "C:/a/docs", { vault: "C:/a" })]);
  assert.deepEqual(planWalk(vaultGroups([R("first", "C:/a/docs")]), moved), { walk: ["c:/a"], drop: ["c:/a/docs"], keep: [] });
});

// --- The Roots screen's edits (#97). ---

// The fixture's shape, with unknown keys at the top level and in one Root.
const FILE = () => ({
  version: 1,
  note: "kept",
  roots: [
    { name: "vault", docs: "C:/u/vault/docs", vault: "C:/u/vault", layout: "repo", fallback: true },
    { name: "home-a", docs: "C:/dev/home-a/docs", layout: "flat", repos: ["C:/dev/repo-a", "C:/dev/repo-b"], color: "kept" },
    { name: "home-b", docs: "C:/dev/home-b/docs", layout: "flat", repos: ["C:/dev/repo-c", "C:/dev/repo-b"] },
  ],
  tail: { x: 1 },
});

test("edits: each returns a new object with only the changed field replaced, unknown keys and order kept", () => {
  const data = FILE();
  const frozen = JSON.stringify(data);
  const renamed = renameRoot(data, 1, "alpha");
  assert.equal(renamed.ok, true);
  assert.deepEqual(Object.keys(renamed.data), ["version", "note", "roots", "tail"]);
  assert.deepEqual(Object.keys(renamed.data.roots[1]), ["name", "docs", "layout", "repos", "color"]);
  assert.equal(renamed.data.roots[1].name, "alpha");
  assert.equal(renamed.data.roots[0], data.roots[0]);
  assert.equal(JSON.stringify(data), frozen, "the input is not changed");

  const docs = setRootField(data, 1, "docs", "C:/dev/home-z/docs");
  assert.equal(docs.data.roots[1].docs, "C:/dev/home-z/docs");
  assert.deepEqual(Object.keys(docs.data.roots[1]), ["name", "docs", "layout", "repos", "color"]);
  const home = setRootField(data, 1, "home", "C:/dev/home-a");
  assert.deepEqual(Object.keys(home.data.roots[1]), ["name", "docs", "layout", "repos", "color", "home"]);
  assert.equal(setRootField(data, 0, "layout", "flat").data.roots[0].layout, "flat");

  const fb = setFallback(data, 2);
  assert.deepEqual(fb.data.roots.map((r) => r.fallback), [false, undefined, true]);
  assert.deepEqual(Object.keys(fb.data.roots[0]), ["name", "docs", "vault", "layout", "fallback"]);
  assert.equal(parseRoots(rootsText(fb.data)).fallback.name, "home-b");

  const repo = addRepo(data, 2, "C:/dev/repo-d");
  assert.deepEqual(repo.data.roots[2].repos, ["C:/dev/repo-c", "C:/dev/repo-b", "C:/dev/repo-d"]);
  assert.deepEqual(addRepo(data, 0, "C:/dev/repo-d").data.roots[0].repos, ["C:/dev/repo-d"]);
  assert.match(addRepo(data, 2, "c:\\dev\\repo-c").error, /already covers/);
  assert.deepEqual(removeRepo(data, 1, 0).data.roots[1].repos, ["C:/dev/repo-b"]);

  const gone = removeRoot(data, 1);
  assert.deepEqual(gone.data.roots.map((r) => r.name), ["vault", "home-b"]);
  assert.deepEqual(Object.keys(gone.data), ["version", "note", "roots", "tail"]);
});

test("edits: a change that would make a Root invalid is refused with why", () => {
  const data = FILE();
  assert.match(renameRoot(data, 1, "Home A").error, /lowercase letters/);
  assert.match(renameRoot(data, 1, "home-b").error, /home-b is used/);
  assert.equal(renameRoot(data, 1, "home-a").ok, true);
  assert.match(setRootField(data, 1, "docs", "docs").error, /absolute/);
  assert.match(setRootField(data, 1, "docs", "C:/u/vault/docs/inner").error, /inside the Root vault's docs/);
  assert.match(setRootField(data, 0, "vault", "C:/elsewhere").error, /does not hold docs/);
  assert.match(setRootField(data, 1, "layout", "tree").error, /layout/);
  assert.match(removeRoot(data, 0).error, /Make another Root the fallback first/);
  assert.match(addRepo(data, 1, "relative").error, /absolute/);
  assert.match(removeRoot(data, 9).error, /no Root/);
  // A Root that does not read is fixed one field at a time: its bad name and bad docs.
  const broken = { ...data, roots: [...data.roots, { name: "Bad", docs: "rel" }] };
  const named = renameRoot(broken, 3, "good");
  assert.equal(named.ok, true);
  const fixed = setRootField(named.data, 3, "docs", "C:/g/docs");
  assert.deepEqual(parseRoots(rootsText(fixed.data)).errors, []);
  // A clash that would break another Root names it.
  assert.equal(setRootField(data, 1, "docs", "C:/dev").error, "home-b: docs is inside the Root home-a's docs");
});

test("edits: addRoot appends a Root, the fallback when there is none, and refuses a bad or nested one", () => {
  const data = FILE();
  const added = addRoot(data, { name: "home-c", docs: "C:/dev/home-c/docs", layout: "flat" });
  assert.equal(added.ok, true);
  assert.deepEqual(added.data.roots[3], { name: "home-c", docs: "C:/dev/home-c/docs", layout: "flat" });
  assert.match(addRoot(data, { name: "vault", docs: "C:/x/docs", layout: "flat" }).error, /vault is used/);
  assert.match(addRoot(data, { name: "inner", docs: "C:/dev/home-a/docs/inner", layout: "flat" }).error, /inside the Root home-a's docs/);
  assert.match(addRoot(data, { name: "outer", docs: "C:/dev", layout: "flat" }).error, /inside the Root outer's docs/);
  // No fallback yet (no file and no old vault setting): the first Root is the fallback (Q52).
  const first = addRoot(firstRoots(null), { name: "mine", docs: "C:/m/docs", layout: "flat" });
  assert.deepEqual(first.data, { version: 1, roots: [{ name: "mine", docs: "C:/m/docs", layout: "flat", fallback: true }] });
  assert.equal(parseRoots(rootsText(first.data)).fallback.name, "mine");
});

test("edits: the first save starts from the old vault setting as the Fallback root (Q51)", () => {
  assert.deepEqual(firstRoots("C:/u/vault"), {
    version: 1,
    roots: [{ name: "vault", docs: "C:/u/vault/docs", vault: "C:/u/vault", layout: "repo", fallback: true }],
  });
  assert.equal(firstRoots("C:/u/vault", "C:/u/vault").roots[0].docs, "C:/u/vault");
  const plus = addRoot(firstRoots("C:/u/vault"), { name: "home-a", docs: "C:/dev/home-a/docs", layout: "flat" });
  const read = parseRoots(rootsText(plus.data));
  assert.deepEqual(read.roots.map((r) => [r.name, r.fallback]), [["vault", true], ["home-a", false]]);
});

test("edits: detectLayout is by repo only when the folder holds <a>/<id>-<slug>/decisions.md and no <id>-<slug>/decisions.md", () => {
  assert.equal(detectLayout(["sample-repo/51234-x/decisions.md", "notes/a.md"]), "repo");
  assert.equal(detectLayout(["51236-flat/decisions.md"]), "flat");
  assert.equal(detectLayout(["51236-flat/decisions.md", "repo/51234-x/decisions.md"]), "flat");
  assert.equal(detectLayout([]), "flat");
  assert.equal(detectLayout(["a\\51234-x\\decisions.md"]), "repo");
});

test("RF3: setFallback that would turn a reading Root off is refused, by index", () => {
  const twice = { roots: [{ name: "b", docs: "/x/docs", fallback: "yes" }, { name: "b", docs: "/y/docs", fallback: true }] };
  const got = setFallback(twice, 0);
  assert.equal(got.ok, false);
  assert.match(got.error, /used twice|b/);
  const nested = { roots: [{ name: "a", docs: "/x/docs", fallback: "yes" }, { name: "c", docs: "/x/docs/in", fallback: true }] };
  assert.equal(setFallback(nested, 0).ok, false);
  // Fixing a broken Root that clashes with nothing still works.
  const fine = { roots: [{ name: "a", docs: "/x/docs", fallback: "yes" }, { name: "c", docs: "/y/docs", fallback: true }] };
  assert.equal(setFallback(fine, 0).ok, true);
});

test("edits (property): 3,000 random runs of edits round-trip through rootsText with every unknown key and order kept", () => {
  const r = rng(97);
  const pick = (list) => list[Math.floor(r() * list.length)];
  for (let run = 0; run < 3000; run++) {
    let data = FILE();
    data[word(r)] = word(r);
    data.roots[1][word(r)] = { [word(r)]: [word(r), run] };
    const eol = r() < 0.5 ? "\n" : "\r\n";
    for (let step = 0; step < 6; step++) {
      const n = data.roots.length;
      const at = Math.floor(r() * n);
      const before = data;
      const got = pick([
        () => renameRoot(data, at, `r-${Math.floor(r() * 50)}`),
        () => setRootField(data, at, pick(["docs", "home", "vault"]), `C:/${pick(["a", "b", "c"])}/${run}/docs`),
        () => setRootField(data, at, "layout", pick(["flat", "repo"])),
        () => setFallback(data, at),
        () => addRepo(data, at, `C:/repo/${word(r).replace(/[^a-z]/gi, "") || "x"}`),
        () => removeRepo(data, at, 0),
        () => addRoot(data, { name: `n-${step}-${Math.floor(r() * 9)}`, docs: `D:/${run}/${step}/docs`, layout: "flat" }),
        () => removeRoot(data, at),
      ])();
      if (!got.ok) { assert.equal(typeof got.error, "string"); continue; }
      data = got.data;
      // Untouched Roots are the same objects, keys in the same order.
      const text = rootsText(data, eol);
      const back = parseRoots(text);
      assert.equal(back.ok, true, text);
      assert.deepEqual(back.data, data);
      assert.equal(rootsText(back.data, eol), text);
      assert.deepEqual(Object.keys(data).filter((k) => k !== "roots"), Object.keys(before).filter((k) => k !== "roots"));
      for (const root of data.roots) {
        const old = before.roots.find((o) => o === root);
        if (old) assert.deepEqual(Object.keys(root), Object.keys(old));
      }
      // No edit makes a valid Root invalid: each Root that read before, by index, reads after.
      assert.ok(parseRoots(rootsText(data)).errors.length <= parseRoots(rootsText(before)).errors.length);
      const badBefore = new Set(parseRoots(rootsText(before)).errors.map((e) => e.index));
      const removed = data.roots.length < before.roots.length ? before.roots.findIndex((o, i) => o !== data.roots[i]) : -1;
      for (const e of parseRoots(rootsText(data)).errors) {
        if (e.index == null) continue;
        const was = removed >= 0 && e.index >= removed ? e.index + 1 : e.index;
        assert.ok(was >= before.roots.length || badBefore.has(was), `Root ${e.index} stopped reading: ${e.message}`);
      }
    }
  }
});

test("writeRoots: writes with expected, refuses a stale file with the key to press again, never writes an invalid one", async () => {
  const data = FILE();
  const snapshot = rootsText(data, "\r\n");
  const calls = [];
  const write = async (path, text, expected) => { calls.push({ path, text, expected }); };
  const saved = await writeRoots({ path: "C:/h/roots.json", snapshot, data: renameRoot(data, 1, "alpha").data, key: "f2", read: async () => snapshot, write });
  assert.equal(saved.kind, "saved");
  assert.equal(calls[0].expected, snapshot);
  assert.ok(calls[0].text.includes("\r\n"), "the file's line ending");
  assert.equal(parseRoots(saved.text).roots[1].name, "alpha");

  // No file yet: expected is null, so the write only creates.
  const created = await writeRoots({ path: "p", snapshot: null, data: firstRoots("C:/v"), key: "n", read: async () => null, write });
  assert.equal(created.kind, "saved");
  assert.equal(calls[1].expected, null);
  assert.ok(!calls[1].text.includes("\r"));

  const changed = rootsText({ ...data, note: "theirs" });
  const stale = await writeRoots({
    path: "p", snapshot, data, key: "p", read: async () => changed,
    write: async () => { throw new Error("file changed outside Herdr"); },
  });
  assert.equal(stale.kind, "conflict");
  assert.equal(stale.text, changed);
  assert.equal(stale.message, "roots.json changed on disk. Your change was not saved. Press p again.");

  const failed = await writeRoots({ path: "p", snapshot, data, key: "p", read: async () => snapshot, write: async () => { throw new Error("disk full"); } });
  assert.equal(failed.kind, "failed");
  assert.match(failed.message, /disk full/);

  // An invalid result, or a snapshot that does not parse, is never written.
  const n = calls.length;
  const bad = await writeRoots({ path: "p", snapshot, data: { roots: "x" }, key: "n", read: async () => snapshot, write });
  assert.equal(bad.kind, "failed");
  const broken = await writeRoots({ path: "p", snapshot: "{ nope", data, key: "n", read: async () => snapshot, write });
  assert.equal(broken.kind, "failed");
  assert.equal(calls.length, n);
});
