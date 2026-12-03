// What this computer is and which path forms its folders have. Pure, so node can test it.
// Herdr 0.1.19 on Windows can run This computer in a WSL distro (settings().wsl names it). The
// window stays Windows, but programs, terminals and agents on this computer are Linux.

// True when programs on this computer are Windows programs. platform: window().platform.
// wsl: settings().wsl. False in WSL mode.
export const windowsHere = (platform, wsl) => platform === "windows" && !wsl;

// The program and arguments that open a web link in the default browser. platform is the
// window's: in WSL mode the browser is still Windows', and Windows programs run only by their
// .exe name there.
export function opener(platform, url) {
  if (platform === "windows") return ["rundll32.exe", ["url.dll,FileProtocolHandler", url]];
  return platform === "macos" ? ["open", [url]] : ["xdg-open", [url]];
}

// True for a folder only Linux has: a POSIX path that is not under /mnt/<drive>/. In WSL mode
// watchFolder reports nothing for one, so Command Centr reads it on a timer instead.
export function linuxOnly(dir) {
  const s = String(dir ?? "").replace(/\\/g, "/");
  return s.startsWith("/") && !s.startsWith("//") && !/^\/mnt\/[a-z](\/|$)/i.test(s);
}

// A path under /mnt/<drive>/ in its drive form: /mnt/c/x -> C:/x. Other paths stay. In WSL mode
// Herdr's fs (readdir, exists) reads only Windows paths, though readTextFile reads every form.
export function driveForm(path) {
  const m = /^\/mnt\/([a-z])(?:\/(.*))?$/i.exec(String(path ?? ""));
  return m ? `${m[1].toUpperCase()}:/${(m[2] ?? "").replace(/\/+$/, "")}` : path;
}
