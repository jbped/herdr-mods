// platform.js: which program and which path form Moddr uses, in Windows mode, Herdr's WSL mode
// (0.1.19, "This computer" in WSL) and on Linux or macOS. node --test moddr/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { argPath, copyCommand, herdrAppCommands, isWindowsHere, openCommand, placePath, wslPath } from "../mods/moddr/platform.js";

// appHome() as Herdr gives it on Windows, in both modes, and paths Moddr builds under it.
const HOME = "C:\\Users\\me\\AppData\\Roaming\\herdr-app";
const STAGE = `${HOME}/data/moddr/staging/x`;

test("isWindowsHere: Windows mode only", () => {
  assert.equal(isWindowsHere({ platform: "windows" }, {}), true);
  assert.equal(isWindowsHere({ platform: "windows" }, null), true);
  assert.equal(isWindowsHere({ platform: "windows" }, { wsl: "Ubuntu" }), false);
  assert.equal(isWindowsHere({ platform: "linux" }, {}), false);
  assert.equal(isWindowsHere({ platform: "macos" }, {}), false);
  assert.equal(isWindowsHere(null, null), false);
});

test("wslPath: drive paths to /mnt/<d>/, anything else as is", () => {
  assert.equal(wslPath(STAGE), "/mnt/c/Users/me/AppData/Roaming/herdr-app/data/moddr/staging/x");
  assert.equal(wslPath("D:/x/y"), "/mnt/d/x/y");
  assert.equal(wslPath("/home/me/.config/herdr-app/mods"), "/home/me/.config/herdr-app/mods");
});

test("copyCommand: cmd's copy with backslashes in Windows mode, as before", () => {
  assert.deepEqual(copyCommand(`${HOME}/mods/a/LICENSE`, `${HOME}/data/b/LICENSE`, true),
    ["cmd", ["/c", "copy", "/y", `${HOME}\\mods\\a\\LICENSE`, `${HOME}\\data\\b\\LICENSE`]]);
});

test("copyCommand: cp with Linux paths in WSL mode", () => {
  assert.deepEqual(copyCommand(`${HOME}/mods/a/run.sh`, `${HOME}/data/b/run.sh`, false),
    ["cp", ["/mnt/c/Users/me/AppData/Roaming/herdr-app/mods/a/run.sh", "/mnt/c/Users/me/AppData/Roaming/herdr-app/data/b/run.sh"]]);
});

test("copyCommand: cp with the paths as is on Linux and macOS", () => {
  assert.deepEqual(copyCommand("/home/me/a.png", "/home/me/b.png", false), ["cp", ["/home/me/a.png", "/home/me/b.png"]]);
});

test("argPath: as is in Windows mode, Linux in WSL mode", () => {
  assert.equal(argPath(STAGE, true), STAGE);
  assert.equal(argPath(STAGE, false), "/mnt/c/Users/me/AppData/Roaming/herdr-app/data/moddr/staging/x");
  assert.equal(argPath("/home/me/x", false), "/home/me/x");
});

test("placePath: this computer in Windows mode gets backslashes, as before", () => {
  assert.equal(placePath(`${HOME}/data/moddr/drift/x`, null, true), `${HOME}\\data\\moddr\\drift\\x`);
});

test("placePath: this computer in WSL mode gets a Linux path", () => {
  assert.equal(placePath(`${HOME}/data/moddr/drift/x`, null, false), "/mnt/c/Users/me/AppData/Roaming/herdr-app/data/moddr/drift/x");
});

test("placePath: another machine gets the WSL form in both modes", () => {
  const want = "/mnt/c/Users/me/AppData/Roaming/herdr-app/mods/x";
  assert.equal(placePath(`${HOME}/mods/x`, "wsl", true), want);
  assert.equal(placePath(`${HOME}/mods/x`, "wsl", false), want);
});

test("placePath: Linux and macOS paths stay as they are", () => {
  assert.equal(placePath("/home/me/.config/herdr-app/mods/x", null, false), "/home/me/.config/herdr-app/mods/x");
});

test("openCommand: rundll32.exe on a Windows window, whatever the mode", () => {
  const url = "https://github.com/o/r";
  assert.deepEqual(openCommand(url, "windows"), ["rundll32.exe", ["url.dll,FileProtocolHandler", url]]);
  assert.deepEqual(openCommand(url, "macos"), ["open", [url]]);
  assert.deepEqual(openCommand(url, "linux"), ["xdg-open", [url]]);
});

// herdrAppCommands(live, machine, windowsHere, appOnWindows): BRIEF.md step 4.
const LIVE = `${HOME}/mods/x`;

test("herdrAppCommands: Windows mode on this computer, as before", () => {
  assert.deepEqual(herdrAppCommands(LIVE, null, true, true),
    { check: `herdr-app check ${HOME}\\mods\\x`, status: "herdr-app status" });
});

test("herdrAppCommands: an agent in Linux on Windows runs herdr-app.exe with the Windows path", () => {
  const want = { check: `herdr-app.exe check '${HOME}\\mods\\x'`, status: "herdr-app.exe status" };
  assert.deepEqual(herdrAppCommands(LIVE, null, false, true), want, "WSL mode, this computer");
  assert.deepEqual(herdrAppCommands(LIVE, "wsl", true, true), want, "Windows mode, wsl machine");
  assert.deepEqual(herdrAppCommands(LIVE, "wsl", false, true), want, "WSL mode, wsl machine");
});

test("herdrAppCommands: a ' in the path stays inside the shell quotes", () => {
  assert.equal(herdrAppCommands("C:/Users/o'neil/mods/x", null, false, true).check,
    "herdr-app.exe check 'C:\\Users\\o'\\''neil\\mods\\x'");
});

test("herdrAppCommands: Linux and macOS keep herdr-app and the path as is", () => {
  assert.deepEqual(herdrAppCommands("/home/me/.config/herdr-app/mods/x", null, false, false),
    { check: "herdr-app check /home/me/.config/herdr-app/mods/x", status: "herdr-app status" });
});
