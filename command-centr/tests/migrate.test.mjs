import { test } from "node:test";
import assert from "node:assert/strict";
import { withRepo } from "../skill/migrate.js";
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
