// Talk: the one line Command Centr sends an agent about an Item, the path as the agent's machine
// reads it, and which agent gets it by default. Pure, so node can test it.

// The line: the Code and where the Item is, then what the user typed. Never the row's content.
export function line(code, path, text) {
  const said = String(text ?? "").replace(/\s+/g, " ").trim();
  return `${code} in ${path}#${code}${said ? `: ${said}` : ""}`;
}

// path as an agent whose live folder is agentCwd reads it. The agent reads POSIX paths when that
// folder is one, or, with no folder known, when posixHere (this computer is Linux: WSL mode). Then a
// drive path C:/x becomes /mnt/c/x and a WSL share path //wsl.localhost/<distro>/x becomes /x.
// Otherwise the path stays as read.
export function targetPath(path, agentCwd, posixHere = false) {
  const cwd = String(agentCwd ?? "");
  if (!(cwd ? cwd.startsWith("/") : posixHere)) return path;
  const s = String(path).replace(/\\/g, "/");
  const drive = /^([A-Za-z]):\/(.*)$/.exec(s);
  if (drive) return `/mnt/${drive[1].toLowerCase()}/${drive[2]}`;
  const share = /^\/\/(?:wsl\.localhost|wsl\$)\/[^/]+(\/.*)$/i.exec(s);
  return share ? share[1] : path;
}

// agents: { address, ticket, seq, focused }, ticket being the one their space names (or null).
// focusedAddress: the terminal that has the keyboard, or null.
// Among the ticket's agents: the focused one, else the highest seq. Null when it has none.
export function defaultTarget(agents, ticket, focusedAddress) {
  const mine = agents.filter((a) => ticket && a.ticket === ticket);
  const hit = mine.find((a) => a.address === focusedAddress) ?? mine.find((a) => a.focused);
  if (hit) return hit.address;
  return mine.reduce((best, a) => (!best || a.seq > best.seq ? a : best), null)?.address ?? null;
}

// The agent list: "In <ticket> spaces", then "Other agents", each by seq, highest first.
// Empty groups are left out.
export function targetGroups(agents, ticket) {
  const bySeq = (list) => [...list].sort((a, b) => b.seq - a.seq);
  const mine = agents.filter((a) => ticket && a.ticket === ticket);
  const rest = agents.filter((a) => !mine.includes(a));
  return [
    { label: `In ${ticket} spaces`, agents: bySeq(mine) },
    { label: "Other agents", agents: bySeq(rest) },
  ].filter((g) => g.agents.length);
}
