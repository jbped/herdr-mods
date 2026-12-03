// repos: where git runs for a folder on this computer, in Windows mode and in WSL mode.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { fake, execCalls, win, reset } from "herdr";
import { git, windowsHere } from "../mods/gitr/repos.js";

beforeEach(() => { reset(); fake.exec = () => Promise.resolve({ code: 0, stdout: "", stderr: "" }); });

test("git: a / path on Windows goes through wsl.exe", async () => {
  win.platform = "windows";
  assert.equal(windowsHere(), true);
  await git(["status"], { cwd: "/mnt/c/r" });
  assert.deepEqual([execCalls[0].cmd, execCalls[0].args], ["wsl.exe", ["--cd", "/mnt/c/r", "-e", "git", "status"]]);
});

test("git: a drive path on Windows runs git there", async () => {
  win.platform = "windows";
  await git(["status"], { cwd: "C:/r" });
  assert.deepEqual([execCalls[0].cmd, execCalls[0].args, execCalls[0].cwd], ["git", ["status"], "C:/r"]);
});

test("git: with This computer in WSL, a / path runs git plainly", async () => {
  win.platform = "windows"; win.wsl = "Ubuntu";
  assert.equal(windowsHere(), false);
  await git(["status"], { cwd: "/mnt/c/r" });
  assert.deepEqual([execCalls[0].cmd, execCalls[0].args, execCalls[0].cwd], ["git", ["status"], "/mnt/c/r"]);
});

test("git: another machine runs git there, whatever this computer is", async () => {
  win.platform = "windows";
  await git(["status"], { cwd: "/srv/r", machine: "box" });
  assert.deepEqual([execCalls[0].cmd, execCalls[0].on, execCalls[0].cwd], ["git", "box", "/srv/r"]);
});
