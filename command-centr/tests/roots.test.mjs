import { test } from "node:test";
import assert from "node:assert/strict";
import {
  pathKey, within, parseRoots, rootsText, pickRoot, placeRoot, localPath, ROOTS_VERSION, below, registerIn, vaultOf, vaultGroups, planWalk,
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
