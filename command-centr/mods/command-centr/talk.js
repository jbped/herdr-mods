// Talk: the one line Command Centr sends an agent about an Item, the path as the agent's machine
// reads it, and which agent gets it by default. Pure, so node can test it.

// The line: the Code and where the Item is, then what the user typed. Never the row's content.
export function line(code, path, text) {
  const said = String(text ?? "").replace(/\s+/g, " ").trim();
  return `${code} in ${path}#${code}${said ? `: ${said}` : ""}`;
}

// path as an agent whose live folder is agentCwd reads it: a drive path C:/x becomes /mnt/c/x
// when that folder is a POSIX path. Otherwise the path stays as read.
export function targetPath(path, agentCwd) {
  const m = /^([A-Za-z]):[\\/](.*)$/.exec(String(path));
  if (!m || !String(agentCwd ?? "").startsWith("/")) return path;
  return `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, "/")}`;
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
