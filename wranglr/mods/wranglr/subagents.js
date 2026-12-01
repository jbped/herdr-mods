// An agent's subagents, as Agents+ shows them: terminals another terminal started (`hc run`),
// and Claude Code's in-process subagents (its Agent tool). herdr-core keeps the second kind per
// terminal in `records` ({id: {app, state, title}}). No rule here reads Herdr: the caller hands
// in terminals() and the text of a screen.

// In-process subagents as terminal-shaped rows under their live parent.
export function recordKids(all) {
  return all.filter((t) => t.state === "live" && t.records).flatMap((t) =>
    Object.entries(t.records).map(([id, r]) => ({
      address: `rec:${t.address}:${id}`,
      parent: t.address,
      state: "live",
      status: r?.state || "working",
      name: r?.title || id,
      program: t.program,
      record: { id, ...r },
      // Claude Code's footer lists the subagents in this order.
      order: Object.keys(t.records),
    })));
}

// Live subagents of `addr`, depth first, each with how deep it is.
export function kidTree(all, addr, depth = 0, seen = new Set()) {
  seen.add(addr);
  return all.filter((k) => k.parent === addr && k.state === "live" && !seen.has(k.address))
    .flatMap((k) => [{ t: k, depth }, ...kidTree(all, k.address, depth + 1, seen)]);
}

// A subagent's state word. error counts as blocked. It is never done: it reports to its parent.
export function kidStatus(k, listed) {
  const s = listed?.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s || "idle";
}

// Claude Code's footer agent list, at the bottom of its screen:
//   "❯ ● main" / "  ◯ general-purpose  Herdr nav target      8s · ↓ 37k tokens"
// ❯ is the selected row, ● the view on screen. `first` is the type column, or "main".
export function footerRows(text) {
  const lines = (text ?? "").replace(/ /g, " ").split("\n").map((l) => l.replace(/\s+$/, ""));
  const rows = [];
  for (let i = lines.length - 1; i >= 0 && i >= lines.length - 40; i--) {
    const m = /^(❯ |  )([●◯]) (.+)$/.exec(lines[i]);
    if (m) rows.unshift({ selected: m[1] !== "  ", viewed: m[2] === "●", label: m[3].replace(/\s+/g, " ").trim(), first: m[3].split(/\s{2,}/)[0].trim() });
    else if (rows.length) break;
  }
  return rows;
}

// Which footer row is the record subagent `k`: the one row showing its description, else its
// place in `records` when the footer lists as many subagents. -1 when neither tells.
export function footerIndex(rows, k) {
  const subs = rows.filter((r) => r.first !== "main");
  const title = (k.record?.title ?? "").replace(/\s+/g, " ").trim().slice(0, 24);
  const named = title ? subs.filter((r) => r.label.includes(title)) : [];
  if (named.length === 1) return rows.indexOf(named[0]);
  const pos = (k.order ?? []).indexOf(k.record?.id);
  return subs.length === (k.order ?? []).length && pos >= 0 ? rows.indexOf(subs[pos]) : -1;
}

export const mainIndex = (rows) => rows.findIndex((r) => r.first === "main");
