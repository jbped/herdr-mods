// Runs a program for a Profile. Providers and flows use this, never exec directly.
import { exec, settings, window as herdrWindow } from "herdr";
import { invocation, hostPlatformOf } from "./command.js";

// The platform of programs on this computer: "linux" when Herdr runs This computer inside a WSL distro
// (Settings > Machines, settings().wsl: exec, home() and space folders are Linux while window().platform
// stays "windows"), else the window's. Decides the default runner, how a sign-in command runs and the
// path form a space on this computer gets. The window's own platform stays for appHome() paths.
export const hostPlatform = () => hostPlatformOf(herdrWindow().platform, settings()?.wsl);

export function createRunner(runner) {
  const platform = hostPlatform();
  return {
    runner,
    // Resolves with { code, stdout, stderr }. A program that can't start gives code 127.
    async run(cmd, args = [], { env, cwd, timeout } = {}) {
      let call;
      try { call = invocation(runner, platform, cmd, args, { env, cwd }); } catch (e) {
        return { code: 127, stdout: "", stderr: String(e.message ?? e) };
      }
      try {
        return await exec(call.command, call.args, { cwd: call.cwd, timeout });
      } catch (e) {
        return { code: 127, stdout: "", stderr: String(e.message ?? e) };
      }
    },
  };
}
