import { test } from "node:test";
import assert from "node:assert/strict";
import { withRepo, repoAdded, plan, copy, readBack } from "../skill/migrate.js";
import { parse } from "../mods/command-centr/register.js";

const w = (text, repo = "sample-repo") => withRepo(Buffer.from(text), repo).toString("utf8");

test("withRepo puts repo: after type:, else at the end of the front matter, else in a new one", () => {
  assert.equal(w("---\nticket: 1\ntype: decisions\n---\n# 1\n"), "---\nticket: 1\ntype: decisions\nrepo: sample-repo\n---\n# 1\n");
  assert.equal(w("---\r\nticket: 1\r\ntype: decisions\r\n---\r\n# 1\r\n"), "---\r\nticket: 1\r\ntype: decisions\r\nrepo: sample-repo\r\n---\r\n# 1\r\n");
  assert.equal(w("---\nticket: 1\n---\n# 1\n"), "---\nticket: 1\nrepo: sample-repo\n---\n# 1\n");
  assert.equal(w("# 1\n| Code |\n"), "---\nrepo: sample-repo\n---\n# 1\n| Code |\n");
  assert.equal(w("---\nrepo: other\ntype: decisions\n---\n"), "---\nrepo: other\ntype: decisions\n---\n");
  assert.equal(w("---\ntype: decisions\n---\n", null), "---\ntype: decisions\n---\n");
  assert.equal(w("---\ntype: decisions\n---\n", "dépôt 日"), "---\ntype: decisions\nrepo: dépôt 日\n---\n");
});

test("withRepo: 5,000 random Registers keep every byte but the one line, and parse with the repo", () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const BITS = ["a", " ", "|", "\\", "-", "---", ":", "type", "repo", "é", "日", "😀", "\t", "\r", "#"];
  const junk = () => Array.from({ length: rnd(12) }, () => BITS[rnd(BITS.length)]).join("");
  for (let c = 0; c < 5000; c++) {
    const eol = rnd(2) ? "\r\n" : "\n";
    const keys = [`ticket: ${c}`, ...(rnd(4) ? ["type: decisions"] : []), ...Array.from({ length: rnd(3) }, () => `k${rnd(9)}: ${junk().replace(/[\r\n]|---/g, "")}`)];
    keys.sort(() => rnd(3) - 1);
    const text = `---${eol}${keys.join(eol)}${eol}---${eol}${junk()}${eol}${junk()}`;
    const repo = `r${junk().replace(/[\r\n\t]/g, "").trim()}`.trim();
    const out = withRepo(Buffer.from(text), repo).toString("utf8");
    const line = `repo: ${repo}${eol}`;
    const at = out.indexOf(line);
    assert.ok(at > 0, `case ${c}: ${JSON.stringify([text, repo, out])}`);
    assert.equal(out.slice(0, at) + out.slice(at + line.length), text, `case ${c}`);
    assert.equal(parse(out, "").front.repo, repo.trim(), `case ${c}`);
    const lines = out.split(eol);
    const t = lines.indexOf("type: decisions");
    if (t >= 0) assert.equal(lines[t + 1], `repo: ${repo}`, `case ${c}`);
  }
});

test("RF2: withRepo ends the repo: line as the type: line ends, with mixed line endings", () => {
  assert.equal(w("---\r\ntype: decisions\n---\r\n", "r"), "---\r\ntype: decisions\nrepo: r\n---\r\n");
  assert.equal(w("---\ntype: decisions\r\n---\n", "r"), "---\ntype: decisions\r\nrepo: r\r\n---\n");
  assert.equal(w("---\ntype: decisions", "r"), "---\ntype: decisions\nrepo: r");
  assert.equal(w("---\n---\n", "r"), "---\nrepo: r\n---\n");
});

test("RF8, RF9: withRepo finds the front matter and a repo line exactly as parse does", () => {
  assert.equal(w("\uFEFF---\nticket: 1\ntype: decisions\n---\n", "r"), "\uFEFF---\nticket: 1\ntype: decisions\nrepo: r\n---\n");
  assert.equal(w("--- \nticket: 1\nrepo: old\n---\n", "r"), "--- \nticket: 1\nrepo: old\n---\n");
  assert.equal(w(" ---\t\ntype: decisions\n  ---  \n", "r"), " ---\t\ntype: decisions\nrepo: r\n  ---  \n");
  assert.equal(w("---\nticket: 1\nrepo : old\n---\n", "r"), "---\nticket: 1\nrepo : old\nrepo: r\n---\n");
  assert.equal(w("\uFEFF# 1\n", "r"), "\uFEFF---\nrepo: r\n---\n# 1\n");
  for (const t of ["\uFEFF---\ntype: decisions\n---\n", "--- \nticket: 1\n---\n", "---\nrepo : old\n---\n"]) {
    assert.equal(parse(w(t, "r"), "").front.repo, "r", JSON.stringify(t));
  }
});

test("FF-b: the read-back checks the copy with the reader and refuses the old writer's corrupt output", () => {
  const src = Buffer.from("---\r\ntype: decisions\n---\r\n| D1 | settled | 2026-01-02 | x | |\n");
  assert.equal(repoAdded(src, withRepo(src, "r"), "r"), null);
  assert.notEqual(repoAdded(src, Buffer.from("---\r\ntype: decisions\n-repo: r\r\n--\r\n| D1 | settled | 2026-01-02 | x | |\n"), "r"), null);
  assert.notEqual(repoAdded(src, Buffer.from("---\r\ntype: decisions\nrepo: r\n---\r\n| D1 | settled | 2026-01-02 | y | |\n"), "r"), null);
  assert.notEqual(repoAdded(src, Buffer.from("---\r\ntype: decisions\nrepo: r\n---\r\n| D1 | settled | 2026-01-02 | x | |\n "), "r"), null);
  assert.notEqual(repoAdded(src, Buffer.from("---\r\ntype: decisions\nrepo: q\n---\r\n| D1 | settled | 2026-01-02 | x | |\n"), "r"), null);
  assert.equal(repoAdded(src, src, null), null);
});

test("withRepo (property): 20,000 random front matters, checked with parse, not with withRepo", () => {
  let seed = 93;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const pick = (l) => l[rnd(l.length)];
  const eolOf = () => (rnd(2) ? "\r\n" : "\n");
  const BITS = ["a", " ", "|", "\\", "-", ":", "é", "日", "😀", "\t", "#"];
  const junk = () => Array.from({ length: rnd(10) }, () => pick(BITS)).join("");
  const ROW = () => `| D${rnd(9) + 1} | ${pick(["open", "settled"])} | 2026-0${rnd(9) + 1}-1${rnd(9)} | ${junk().replace(/\|/g, "")} | |`;
  for (let c = 0; c < 20000; c++) {
    const dash = () => `${pick(["", " ", "  ", "\t"])}---${pick(["", " ", "\t "])}`;
    const keys = [`ticket: ${c}`];
    if (rnd(4)) keys.push(`type: ${pick(["decisions", "", " decisions "])}`);
    if (!rnd(5)) keys.push(pick(["repo : old", "repo:", "repo: ", "repo: old", " repo: old", "repository: x"]));
    for (let n = rnd(3); n > 0; n--) keys.push(`k${rnd(9)}: ${junk()}`);
    keys.sort(() => rnd(3) - 1);
    const hasFront = rnd(6) > 0;
    let text = (rnd(4) ? "" : "\uFEFF");
    if (hasFront) {
      text += dash() + eolOf();
      for (const k of keys) text += k + eolOf();
      if (rnd(8)) text += dash() + eolOf();
    }
    for (let n = rnd(4); n > 0; n--) text += pick([ROW(), `# ${junk()}`, junk()]) + eolOf();
    if (rnd(3)) text += ROW();
    const repo = `r${junk().replace(/[\t]/g, "").trim()}`.trim();
    const src = Buffer.from(text);
    const out = withRepo(src, repo);
    const a = parse(text, ""), b = parse(out.toString("utf8"), "");
    const ctx = `case ${c}: ${JSON.stringify([text, repo, out.toString("utf8")])}`;
    if (a.front.repo != null) { assert.equal(out.toString("utf8"), text, ctx); continue; }
    assert.deepEqual(b.front, { ...a.front, repo }, ctx);
    const rows = (r) => r.items.map((i) => r.lines[i.line].replace(/^\uFEFF/, ""));
    assert.deepEqual(rows(b), rows(a), ctx);
    assert.equal(out.toString("utf8").startsWith("\uFEFF"), text.startsWith("\uFEFF"), ctx);
    assert.equal(repoAdded(src, out, repo), null, ctx);
    // After the front matter's first type: line, ended as that line is; nothing else changes.
    if (a.lines[0].trim() !== "---") continue;
    let close = 1;
    while (close < a.lines.length && a.lines[close].trim() !== "---") close++;
    const t = a.lines.slice(1, close).findIndex((l) => /^type:/.test(l)) + 1;
    if (t === 0) continue;
    const before = text.split(/(?<=\n)/), after = out.toString("utf8").split(/(?<=\n)/);
    const end = (l) => /\r\n$/.test(l) ? "\r\n" : /\n$/.test(l) ? "\n" : "";
    if (end(before[t])) {
      assert.equal(after[t + 1], `repo: ${repo}${end(before[t])}`, ctx);
      assert.deepEqual([...after.slice(0, t + 1), ...after.slice(t + 2)], before, ctx);
    } else assert.equal(after[t], `${before[t]}\nrepo: ${repo}`.replace(/^/, ""), ctx);
  }
});

// A folder tree in memory, for plan, copy and readBack. Paths ignore case, as a Windows drive does.
function memFs(files) {
  const low = (p) => p.toLowerCase().replace(/\/$/, "");
  const map = new Map(Object.entries(files).map(([k, v]) => [low(k), Buffer.from(v)]));
  const dirs = new Set();
  const addDirs = (p) => { for (let d = p.slice(0, p.lastIndexOf("/")); d.includes("/"); d = d.slice(0, d.lastIndexOf("/"))) dirs.add(d); };
  for (const k of map.keys()) addDirs(k);
  return {
    kind: (p) => (map.has(low(p)) ? "file" : dirs.has(low(p)) ? "dir" : null),
    list: (d) => [...new Set([...map.keys(), ...dirs].filter((k) => k.startsWith(low(d) + "/") && !k.slice(low(d).length + 1).includes("/")))]
      .map((k) => ({ name: k.slice(low(d).length + 1), kind: map.has(k) ? "file" : "dir" })),
    read: (p) => map.get(low(p)),
    write: (p, b) => { if (map.has(low(p))) throw new Error("exists"); map.set(low(p), Buffer.from(b)); addDirs(low(p)); },
    mkdir: (p) => { dirs.add(low(p)); addDirs(low(p) + "/x"); },
    remove: () => {},
  };
}

test("RF5: a vault and docs that differ only in case migrate without a TypeError", () => {
  const fs = memFs({
    "C:/Users/V/docs/sample-repo/51234-x/decisions.md": "---\ntype: decisions\n---\n| D1 | settled | 2026-01-02 | x | [[51234-x/plan]] |\n",
    "C:/Users/V/docs/sample-repo/51234-x/plan.md": "plan",
    "C:/Users/V/notes.md": "[[plan]]",
    "C:/dev/home/docs/keep.md": "",
  });
  const from = { name: "vault", vault: "C:/Users/V", docs: "c:/users/v/docs", layout: "repo" };
  const to = { name: "home", vault: "C:/dev/home/docs", docs: "C:/dev/home/docs", layout: "flat" };
  const p = plan(fs, { ticket: "51234", from, to, folder: "c:/users/v/docs/sample-repo/51234-x", repo: "sample-repo" });
  assert.equal(p.stop, null);
  assert.equal(p.sourceRel.toLowerCase(), "docs/sample-repo/51234-x");
  assert.deepEqual(p.links.map((l) => l.state), ["ok"]);
  assert.equal(p.inbound.length, 1);
  copy(fs, p);
  assert.deepEqual(readBack(fs, p), []);
  const bad = plan(fs, { ticket: "51234", from: { ...from, vault: "C:/Other" }, to, folder: "C:/Users/V/docs/sample-repo/51234-x", repo: "sample-repo" });
  assert.match(bad.stop, /not inside/);
});
