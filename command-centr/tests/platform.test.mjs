import { test } from "node:test";
import assert from "node:assert/strict";
import { windowsHere, opener, linuxOnly, driveForm } from "../mods/command-centr/platform.js";

test("programs here are Windows programs only on Windows without a WSL distro", () => {
  assert.equal(windowsHere("windows", undefined), true);
  assert.equal(windowsHere("windows", null), true);
  assert.equal(windowsHere("windows", ""), true);
  assert.equal(windowsHere("windows", "Ubuntu"), false);
  assert.equal(windowsHere("linux", undefined), false);
  assert.equal(windowsHere("macos", undefined), false);
});

test("a web link opens with rundll32.exe on Windows, in both modes, else open or xdg-open", () => {
  const url = "https://example.com/a?b=1";
  assert.deepEqual(opener("windows", url), ["rundll32.exe", ["url.dll,FileProtocolHandler", url]]);
  assert.deepEqual(opener("macos", url), ["open", [url]]);
  assert.deepEqual(opener("linux", url), ["xdg-open", [url]]);
  assert.deepEqual(opener(undefined, url), ["xdg-open", [url]]);
});

test("a Linux-only folder is a POSIX path not under /mnt/<drive>/", () => {
  for (const d of ["/home/me/vault", "/tmp/v", "/", "/mnt/wsl/x", "/mnt/cc/x", "/mntc/x"]) assert.equal(linuxOnly(d), true, d);
  for (const d of ["/mnt/c/Users/me/vault", "/mnt/D/v", "/mnt/c", "C:/Users/me/vault", "C:\\Users\\me\\vault",
    "//wsl.localhost/Ubuntu/home/me/v", "\\\\wsl$\\Ubuntu\\home", "", null, undefined]) assert.equal(linuxOnly(d), false, String(d));
});

test("a /mnt/<drive>/ path takes its drive form, which Herdr's fs reads in WSL mode; others stay", () => {
  assert.equal(driveForm("/mnt/c/Users/me/vault"), "C:/Users/me/vault");
  assert.equal(driveForm("/mnt/d/v/a b"), "D:/v/a b");
  assert.equal(driveForm("/mnt/c"), "C:/");
  assert.equal(driveForm("/mnt/c/"), "C:/");
  for (const p of ["C:/Users/me/vault", "/home/me/vault", "/mnt/wsl/x", "/mnt/cc/x", "//wsl.localhost/Ubuntu/home", null]) assert.equal(driveForm(p), p);
});
