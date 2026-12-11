import { test } from "node:test";
import assert from "node:assert/strict";
import { linkTarget, rootFor, inFolder } from "../mods/vaultr/target.js";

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
test("WSL mode: a drive note outside the homes gets roots down to the drive root, in both link forms", () => {
  const want = open("/mnt/c/dev/x/v/a", "b.md", true, { roots: ["/mnt/c/dev/x/v/a", "/mnt/c/dev/x/v", "/mnt/c/dev/x", "/mnt/c/dev", "/mnt/c"] });
  assert.deepEqual(linkTarget(WSL, file("/mnt/c/dev/x/v/a/b.md"), HERE, []), want);
  assert.deepEqual(linkTarget(WSL, file("C:/dev/x/v/a/b.md"), HERE, []), want);
  assert.deepEqual(linkTarget(WSL, file("C:\\dev\\x\\v\\a\\b.md"), HERE, []), want);
  assert.deepEqual(linkTarget(WSL, file("D:/n.md"), HERE, []).roots, ["/mnt/d"]);
});

test("WSL mode: a distro note outside the homes gets roots down to /", () => {
  assert.deepEqual(linkTarget(WSL, file("/srv/notes/a.md"), HERE, []), open("/srv/notes", "a.md", true, { roots: ["/srv/notes", "/srv", "/"] }));
  assert.deepEqual(linkTarget(WSL, file("/tmp/n.md"), HERE, []).roots, ["/tmp", "/"]);
  assert.deepEqual(linkTarget(WSL, file("/mnt/wsl/n.md"), HERE, []).roots, ["/mnt/wsl", "/mnt", "/"], "/mnt/wsl is not a drive");
});

test("WSL mode: outside the homes, each root is the folder above the one before, ending at the path root", () => {
  let seed = 11;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const chars = "aZ09 .-_#:%()é,;=+";
  const name = () => Array.from({ length: 1 + rand(6) }, () => chars[rand(chars.length)]).join("").replace(/^\.+|[ .]+$/g, "") || "n";
  for (let i = 0; i < 3000; i++) {
    const parts = [...Array.from({ length: rand(4) }, name), `${name()}.md`];
    const kind = rand(3);
    const top = kind === 0 ? "/mnt/d" : kind === 1 ? "/srv" : "/tmp";
    const path = kind === 0 && rand(2) ? `D:/${parts.join("/")}` : `${top}/${parts.join("/")}`;
    const t = linkTarget(WSL, file(path), HERE, []);
    assert.equal(t.roots[0], t.vault, path);
    assert.equal(t.roots.at(-1), kind === 0 ? "/mnt/d" : "/", path);
    for (let j = 1; j < t.roots.length; j++) {
      const up = t.roots[j - 1].slice(0, t.roots[j - 1].lastIndexOf("/")) || "/";
      assert.equal(t.roots[j], up, path);
    }
  }
});

test("WSL mode: a note inside a home still stops at the home", () => {
  assert.deepEqual(linkTarget(WSL, file("C:/Users/x/a/n.md"), HERE, []).roots, ["/mnt/c/Users/x/a", "/mnt/c/Users/x"]);
  assert.deepEqual(linkTarget({ ...WSL, homes: [] }, file("/home/x/a/n.md"), HERE, []).roots, ["/home/x/a", "/home/x", "/home", "/"], "no known home: the path root");
});

test("Windows mode: a note outside the home still gets no roots", () => {
  assert.equal("roots" in linkTarget(WIN, file("C:/dev/x/v/a/b.md"), HERE, []), false);
  assert.equal("roots" in linkTarget(WIN, file("/mnt/c/dev/x/b.md"), HERE, []), false);
});

test("rootFor: .obsidian at / or a drive root gives the note's whole path below it (D6)", async () => {
  const t = linkTarget(WSL, file("/srv/notes/a.md"), HERE, []);
  assert.deepEqual(await rootFor(t, (f) => f === "/"), { ...t, vault: "/", note: "srv/notes/a.md", obsidian: true });
  const d = linkTarget(WSL, file("C:/dev/x/b.md"), HERE, []);
  assert.deepEqual(await rootFor(d, (f) => f === "/mnt/c"), { ...d, vault: "/mnt/c", note: "dev/x/b.md", obsidian: true });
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
  assert.deepEqual(linkTarget(WIN, file("C:/Users/x/../../../a.md"), HERE, ["C:/"]), open("C:/", "a.md", false), ".. stops at the drive");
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
