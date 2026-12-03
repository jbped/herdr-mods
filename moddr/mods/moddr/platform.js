// Which program Moddr runs on this computer, and which form a path takes for it. No herdr
// import, so the tests can run it.
//
// In Herdr's WSL mode (0.1.19, "This computer" in a WSL distro) window().platform stays
// "windows" and appHome() stays a Windows path, but exec() runs in the distro: programs and
// paths there are Linux ones. settings().wsl is set only in that mode.

/** True when programs on this computer are Windows programs. False in WSL mode. */
export const isWindowsHere = (win, settings) => win?.platform === "windows" && !settings?.wsl;

/** C:\Users\me\x as WSL sees it: /mnt/c/Users/me/x. A Linux path is unchanged. */
export const wslPath = (p) => p.replace(/^([A-Za-z]):[\\/]/, (_m, d) => `/mnt/${d.toLowerCase()}/`).replace(/\\/g, "/");

const backslashes = (p) => p.replace(/\//g, "\\");

/** A path under appHome() as an argument to a program on this computer. */
export const argPath = (p, windowsHere) => (windowsHere ? p : wslPath(p));

/** [program, args] that copies one file on this computer. */
export const copyCommand = (src, dst, windowsHere) => windowsHere
  ? ["cmd", ["/c", "copy", "/y", backslashes(src), backslashes(dst)]]
  : ["cp", [wslPath(src), wslPath(dst)]];

/** A path under appHome() as an agent on `machine` (null: this computer) reads it. Another
 *  machine is WSL on this computer, so it gets the /mnt/<d>/ form. */
export const placePath = (p, machine, windowsHere) => (machine === null && windowsHere ? backslashes(p) : wslPath(p));

/** [program, args] that opens a URL in the browser of the window's system. Windows programs
 *  need their .exe in WSL mode, and it does no harm in Windows mode. */
export const openCommand = (url, platform) => platform === "windows"
  ? ["rundll32.exe", ["url.dll,FileProtocolHandler", url]]
  : platform === "macos" ? ["open", [url]] : ["xdg-open", [url]];

/** BRIEF.md's `herdr-app check <live>` and `herdr-app status` for an agent on `machine`.
 *  Herdr itself is a Windows program when appOnWindows, so an agent in Linux there (WSL mode,
 *  or another machine) runs herdr-app.exe and gives it the Windows path, quoted for the shell. */
export const herdrAppCommands = (live, machine, windowsHere, appOnWindows) => {
  if (appOnWindows && !(machine === null && windowsHere)) {
    const quoted = `'${backslashes(live).replace(/'/g, "'\\''")}'`;
    return { check: `herdr-app.exe check ${quoted}`, status: "herdr-app.exe status" };
  }
  return { check: `herdr-app check ${placePath(live, machine, windowsHere)}`, status: "herdr-app status" };
};
