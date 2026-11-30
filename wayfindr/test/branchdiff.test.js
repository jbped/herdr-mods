// A Task's branch diff (#57 D3): loadBranchDiff against a real git repository in a temp folder, and untracked files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadBranchDiff, untrackedFile, zPaths, diffRows } from "../mods/wayfindr/prdiff.js";

const io = {
  git: async (args, cwd) => { const r = spawnSync("git", args, { cwd, encoding: "utf8" }); if (r.error) throw r.error; return { code: r.status, stdout: r.stdout, stderr: r.stderr }; },
  read: async (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } },
};
const git = (cwd, ...args) => { const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout; };

function repo() {
  const d = mkdtempSync(join(tmpdir(), "wf-branch-"));
  git(d, "init", "-q", "-b", "main");
  writeFileSync(join(d, "a.js"), "one\ntwo\nthree\n");
  writeFileSync(join(d, "gone.js"), "bye\n");
  git(d, "add", "."); git(d, "commit", "-qm", "base");
  git(d, "checkout", "-qb", "feature");
  writeFileSync(join(d, "a.js"), "one\n2\nthree\nfour\n");
  git(d, "rm", "-q", "gone.js"); git(d, "add", "-A"); git(d, "commit", "-qm", "change a, drop gone");
  writeFileSync(join(d, "b.js"), "new\n"); git(d, "add", "b.js"); git(d, "commit", "-qm", "add b");
  return d;
}

test("loadBranchDiff: the branch's changes from the merge base, working tree edits and untracked files as added", async () => {
  const d = repo();
  try {
    git(d, "checkout", "-q", "main"); writeFileSync(join(d, "main-only.js"), "x\n"); git(d, "add", "."); git(d, "commit", "-qm", "on main"); git(d, "checkout", "-q", "feature");
    writeFileSync(join(d, "b.js"), "new\nedited\n"); // not committed
    mkdirSync(join(d, "src")); writeFileSync(join(d, "src", "u.txt"), "u1\nu2"); writeFileSync(join(d, ".gitignore"), "ignored.log\n"); writeFileSync(join(d, "ignored.log"), "no");
    const r = await loadBranchDiff([join(d, "..", "not-a-repo-xyz"), join(d, "src")], io);
    assert.equal(r.base, "main"); assert.equal(r.branch, "feature"); assert.match(r.head, /^[0-9a-f]{40}$/);
    const by = Object.fromEntries(r.files.map((f) => [f.path, f]));
    assert.deepEqual(Object.keys(by).sort(), [".gitignore", "a.js", "b.js", "gone.js", "src/u.txt"]); // main-only.js is main's, not the branch's
    assert.equal(by["a.js"].status, "modified"); assert.equal(by["a.js"].additions, 2); assert.equal(by["a.js"].deletions, 1);
    assert.equal(by["gone.js"].status, "deleted");
    assert.equal(by["b.js"].status, "added"); assert.equal(by["b.js"].additions, 2);
    assert.equal(by["src/u.txt"].status, "added"); assert.equal(by["src/u.txt"].additions, 2);
    assert.deepEqual(diffRows(by["src/u.txt"].patch).map((x) => x.kind), ["@", "+", "+", ""]);
    assert.equal(r.moreFiles, 0); assert.equal(r.truncated, false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("loadBranchDiff prefers origin/HEAD, and says why when there is no worktree or no base", async () => {
  const d = repo();
  try {
    git(d, "update-ref", "refs/remotes/origin/main", "main");
    git(d, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
    assert.equal((await loadBranchDiff([d], io)).base, "origin/main");
    git(d, "update-ref", "-d", "refs/remotes/origin/main"); // origin/HEAD names a branch that is gone: main stands in
    assert.equal((await loadBranchDiff([d], io)).base, "main");
    await assert.rejects(loadBranchDiff([tmpdir() + "/wf-nowhere-xyz"], io), /None of the Task's folders is a git worktree/);
    git(d, "symbolic-ref", "--delete", "refs/remotes/origin/HEAD"); git(d, "branch", "-q", "-m", "main", "trunk");
    await assert.rejects(loadBranchDiff([d], io), /no origin\/HEAD, main or master/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("untrackedFile: lines as one added hunk, no newline at the end, empty, binary and unreadable", () => {
  const f = untrackedFile("n.txt", "a\r\nb");
  assert.deepEqual({ ...f, patch: undefined }, { path: "n.txt", oldPath: null, status: "added", deletions: 0, additions: 2, patch: undefined, binary: false, truncated: false });
  assert.equal(f.patch, "@@ -0,0 +1,2 @@\n+a\n+b\n\\ No newline at end of file");
  assert.equal(untrackedFile("e", "").patch, null);
  assert.equal(untrackedFile("bin", "a\0b").binary, true);
  assert.equal(untrackedFile("gone", null).binary, false);
  assert.equal(untrackedFile("gone", null).patch, null);
  assert.deepEqual(zPaths("a b\0c/d\0"), ["a b", "c/d"]);
});
