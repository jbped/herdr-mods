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
    if (a.front.repo) { assert.equal(out.toString("utf8"), text, ctx); continue; }
    assert.deepEqual(b.front, { ...a.front, repo }, ctx);
    const rows = (r) => r.items.map((i) => r.lines[i.line].replace(/^\uFEFF/, ""));
    assert.deepEqual(rows(b), rows(a), ctx);
    assert.equal(out.toString("utf8").startsWith("\uFEFF"), text.startsWith("\uFEFF"), ctx);
    assert.equal(repoAdded(src, out, repo), null, ctx);
    // After the front matter's first type: line, ended as that line is; nothing else changes.
    if (a.lines[0].trim() !== "---" || a.front.repo === "") continue;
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

test("RF23: withRepo sees a repo line exactly when parse reads one, and never joins a lone CR into CRLF", () => {
  // A value holding a lone CR, U+2028 or U+2029 makes no key for parse, so repo: is added.
  for (const odd of ["\r", "\u2028", "\u2029"]) {
    const text = `---\nticket: 1\nrepo: old${odd}x\n---\n`;
    assert.equal(w(text, "r"), `---\nticket: 1\nrepo: old${odd}x\nrepo: r\n---\n`, JSON.stringify(odd));
    assert.equal(parse(w(text, "r"), "").front.repo, "r");
    assert.equal(repoAdded(Buffer.from(text), Buffer.from(w(text, "r")), "r"), null);
  }
  // An unclosed front matter whose last line ends in a lone CR: that line keeps its bytes.
  for (const text of ["---\nticket: 1\r", "---\ntype: decisions\r", "---\r"]) {
    const out = w(text, "r");
    assert.equal(out, `${text}\r\nrepo: r`, JSON.stringify(text));
    assert.deepEqual(parse(out, "").lines.slice(0, -1), parse(text, "").lines, JSON.stringify(text));
    assert.equal(repoAdded(Buffer.from(text), Buffer.from(out), "r"), null);
  }
});

test("Q71: an empty repo: line is filled with the repo, its line ending and every other byte kept", () => {
  assert.equal(w("---\ntype: decisions\nrepo:\n---\n", "r"), "---\ntype: decisions\nrepo: r\n---\n");
  assert.equal(w("---\r\nrepo:  \r\nticket: 1\r\n---\r\n", "r"), "---\r\nrepo:  r\r\nticket: 1\r\n---\r\n");
  assert.equal(w("---\nrepo:\t\n---\n", "r"), "---\nrepo:\tr\n---\n");
  assert.equal(w("---\nrepo:", "r"), "---\nrepo: r");
  // parse reads the last repo line, so that one is filled.
  assert.equal(w("---\nrepo: x\nrepo:\n---\n", "r"), "---\nrepo: x\nrepo: r\n---\n");
  assert.equal(w("---\nrepo:\nrepo: x\n---\n", "r"), "---\nrepo:\nrepo: x\n---\n");
  const src = Buffer.from("---\ntype: decisions\nrepo:\n: r\n---\n| D1 | settled | 2026-01-02 | x | |\n");
  assert.equal(repoAdded(src, withRepo(src, "r"), "r"), null);
  // Only that change: not the repo elsewhere, not without its space after a bare colon.
  assert.notEqual(repoAdded(src, Buffer.from("---\ntype: decisions\nrepo:r\n: r\n---\n| D1 | settled | 2026-01-02 | x | |\n"), "r"), null);
  assert.notEqual(repoAdded(src, Buffer.from("---\ntype: decisions\nrepo:\nrepo: r\n---\n| D1 | settled | 2026-01-02 | x | |\n"), "r"), null);
  assert.notEqual(repoAdded(src, Buffer.from("---\ntype: decisions\nrepo:\nrepo: r\n: r\n---\n| D1 | settled | 2026-01-02 | x | |\n"), "r"), null);
});

// The characters parse treats specially, found by asking parse: every code point of the BMP (surrogates
// aside) whose result in one of these probes differs from a plain letter's (é, with the character put
// back in its place). The probes cover each pattern parse reads front matter with: the line split, trim
// around ---, the key class, \s after the colon, . and $ in the value, and trim of the value.
const PROBES = [
  (c) => parse(`---\nk: a${c}b\n---\n`, "").front,
  (c) => parse(`---\nk:${c}b\n---\n`, "").front,
  (c) => parse(`---\nk${c}: b\n---\n`, "").front,
  (c) => parse(`${c}---${c}\nk: b\n${c}---\n`, "").front,
  (c) => parse(`---\nk: b${c}x: y\n---\n`, "").front,
  (c) => parse(`---\nk: b ${c}\n---\n`, "").front,
  (c) => parse(`---\nk: b\n---\n| D1 | open | 2026-01-02 | a${c}b | |${c}| D2 | open | 2026-01-02 | x | |\n`, "").items.length,
];
function specials() {
  const norm = (v, c) => JSON.stringify(v ?? null).split(JSON.stringify(c).slice(1, -1)).join("é");
  const base = PROBES.map((p) => norm(p("é"), "é"));
  const out = [];
  for (let cp = 0; cp < 0x10000; cp++) {
    if (cp >= 0xd800 && cp < 0xe000) continue;
    const c = String.fromCharCode(cp);
    if (PROBES.some((p, i) => norm(p(c), c) !== base[i])) out.push(c);
  }
  return out;
}

test("RF23 (property): 30,000 front matters built from the characters parse treats specially, checked with parse and repoAdded", () => {
  const SPECIAL = specials();
  // The classes a fixed list missed must be among them.
  for (const c of ["\r", "\n", "\u2028", "\u2029", "\uFEFF", " ", "\t", ":", "-", "a"]) assert.ok(SPECIAL.includes(c), JSON.stringify(c));
  // Those that end parse's . in a value: a repo (a folder name) holds none of them.
  const BREAKS = SPECIAL.filter((c) => parse(`---\nk: a${c}b\n---\n`, "").front.k !== `a${c}b`.trim());
  // Those parse trims around ---: the padding of a --- line.
  const PAD = SPECIAL.filter((c) => parse(`${c}---${c}\nk: b\n${c}---\n`, "").front.k === "b");
  let seed = 2026;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const pick = (l) => l[rnd(l.length)];
  const TOKENS = [...SPECIAL, "é", "repo", "type", "ticket", "---", ":", " "];
  const junk = (n) => Array.from({ length: rnd(n) }, () => (rnd(3) ? pick(SPECIAL) : pick(TOKENS))).join("");
  const pad = () => (rnd(4) ? Array.from({ length: rnd(3) }, () => pick(PAD)).join("") : junk(2));
  const eol = () => pick(["\n", "\r\n", "\n", "\r\n", pick(SPECIAL)]);
  const ROW = () => `| D${rnd(9) + 1} | ${pick(["open", "settled"])} | 2026-0${rnd(9) + 1}-1${rnd(9)} | ${junk(4).replace(/[|\r\n]/g, "")} | |`;
  for (let c = 0; c < 30000; c++) {
    let text = rnd(4) ? "" : "\uFEFF";
    let open = false;
    if (rnd(6)) {
      text += `${pad()}---${pad()}${eol()}`;
      for (let n = rnd(5); n > 0; n--) {
        const key = pick(["repo", "repo", "type", "ticket", `k${junk(2)}`]);
        text += `${rnd(8) ? "" : junk(2)}${key}${pick([":", ":", " :", ""])}${junk(5)}${eol()}`;
      }
      // An unclosed front matter that ends the file, its last line ended by any character.
      if (!rnd(6)) { text = text.slice(0, -1); open = true; }
      else if (rnd(8)) text += `${pad()}---${pad()}${rnd(6) ? eol() : ""}`;
    }
    if (!open) {
      for (let n = rnd(3); n > 0; n--) text += pick([ROW(), junk(6)]) + eol();
      if (rnd(3)) text += ROW();
    }
    const repo = `r${junk(4)}`.split("").filter((ch) => !BREAKS.includes(ch)).join("").trim();
    const src = Buffer.from(text);
    const out = withRepo(src, repo);
    const o = out.toString("utf8");
    const ctx = `case ${c}: ${JSON.stringify([text, repo, o])}`;
    const a = parse(text, ""), b = parse(o, "");
    if (a.front.repo) { assert.equal(o, text, ctx); continue; }
    assert.deepEqual(b.front, { ...a.front, repo }, ctx);
    const rows = (r) => r.items.map((i) => r.lines[i.line].replace(/^\uFEFF/, ""));
    assert.deepEqual(rows(b), rows(a), ctx);
    assert.equal(o.startsWith("\uFEFF"), text.startsWith("\uFEFF"), ctx);
    assert.equal(repoAdded(src, out, repo), null, ctx);
    // One run of bytes added, and every line of the source keeps its bytes: the filled line only gains
    // the repo at its end, else the copy is the source's lines with repo: (and a new front matter) added.
    let pre = 0;
    while (pre < src.length && src[pre] === out[pre]) pre++;
    assert.equal(out.subarray(pre + out.length - src.length).compare(src.subarray(pre)), 0, ctx);
    const A = a.lines.map((l, i) => (i ? l : l.replace(/^\uFEFF/, ""))), B = b.lines.map((l, i) => (i ? l : l.replace(/^\uFEFF/, "")));
    if (a.front.repo === "") {
      const diff = A.map((l, i) => (l === B[i] ? -1 : i)).filter((i) => i >= 0);
      assert.equal(B.length, A.length, ctx);
      assert.equal(diff.length, 1, ctx);
      assert.ok(B[diff[0]].startsWith(A[diff[0]]) && B[diff[0]].endsWith(repo), ctx);
    } else if (B[0] === "---" && B[1] === `repo: ${repo}` && b.lines.length === a.lines.length + 3) {
      assert.deepEqual(B.slice(3), A, ctx);
    } else {
      const at = B.indexOf(`repo: ${repo}`);
      assert.ok(at > 0, ctx);
      assert.deepEqual([...B.slice(0, at), ...B.slice(at + 1)], A, ctx);
    }
  }
});

test("Q68: a short id stops when the target has another folder with that id and the same repo: or none", () => {
  const reg = (front) => `${front}| D1 | settled | 2026-01-02 | x | |\n`;
  const from = { name: "vault", vault: "C:/V", docs: "C:/V/docs", layout: "repo" };
  const to = { name: "home", vault: "C:/H/docs", docs: "C:/H/docs", layout: "flat" };
  const run = (other) => {
    const fs = memFs({ "C:/V/docs/sample-repo/12-x/decisions.md": reg("---\ntype: decisions\n---\n"), "C:/H/docs/keep.md": "", ...other });
    return plan(fs, { ticket: "12", from, to, folder: "C:/V/docs/sample-repo/12-x", repo: "sample-repo" }).stop;
  };
  assert.equal(run({}), null);
  assert.equal(run({ "C:/H/docs/12-y/decisions.md": reg("---\nrepo: other\n---\n") }), null);
  assert.match(run({ "C:/H/docs/12-y/decisions.md": reg("---\nrepo: sample-repo\n---\n") }), /12-y  \(repo: sample-repo\)/);
  for (const front of ["---\ntype: decisions\n---\n", "---\nrepo:\n---\n", ""]) {
    assert.match(run({ "C:/H/docs/12-y/decisions.md": reg(front) }), /already has a folder for 12 .*\n.*12-y  \(no repo:\)$/, JSON.stringify(front));
  }
  assert.match(run({ "C:/H/docs/12-y/plan.md": "no Register" }), /12-y  \(no repo:\)$/);
  // A long id stops on any other folder with that id, as before.
  const fs = memFs({ "C:/V/docs/sample-repo/51234-x/decisions.md": reg(""), "C:/H/docs/51234-y/decisions.md": reg("---\nrepo: other\n---\n") });
  assert.match(plan(fs, { ticket: "51234", from, to, folder: "C:/V/docs/sample-repo/51234-x", repo: "sample-repo" }).stop, /51234-y$/);
});
