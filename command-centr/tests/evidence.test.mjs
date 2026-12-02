import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classify, makeIndex, locate, section, toMarkdown, parseLink, blocks, blockedLink } from "../mods/command-centr/evidence.js";

const TICKET = "sample-repo/51234-sample-duplicate-check";
const REG = `${TICKET}/decisions.md`;
const note = (p) => readFileSync(new URL(`./fixture/vault/${p}`, import.meta.url), "utf8");
const spec = note(`${TICKET}/specs/sample-spec.md`);
const findings = note(`${TICKET}/findings/sample-findings.md`);

const index = makeIndex([
  REG,
  `${TICKET}/specs/sample-spec.md`,
  `${TICKET}/findings/sample-findings.md`,
  "other-repo/40001-older/sample-findings.md", // the same base name in another ticket, sorted first
  "notes/top.md",
  `${TICKET}/local.md`,
  "local.md",
]);

test("each cell kind: wikilink with heading and alias, Markdown link, URL, bare path, empty", () => {
  assert.deepEqual(classify("[[sample-spec]]"), { kind: "note", name: "sample-spec", heading: null, link: "[[sample-spec]]" });
  assert.deepEqual(classify("[[sample-spec#Further Notes]]"), { kind: "note", name: "sample-spec", heading: "Further Notes", link: "[[sample-spec#Further Notes]]" });
  assert.deepEqual(classify("[[sample-findings#Messages\\|messages]]"), { kind: "note", name: "sample-findings", heading: "Messages", link: "[[sample-findings#Messages\\|messages]]" });
  assert.deepEqual(classify("[the spec](specs/sample-spec.md#Further%20Notes)"), { kind: "note", name: "specs/sample-spec.md", heading: "Further Notes", link: "[the spec](specs/sample-spec.md#Further%20Notes)" });
  assert.deepEqual(classify("[PR 101](https://example.com/pr/101)"), { kind: "url", url: "https://example.com/pr/101", link: "[PR 101](https://example.com/pr/101)" });
  assert.deepEqual(classify("https://example.com/pr/101"), { kind: "url", url: "https://example.com/pr/101", link: "https://example.com/pr/101" });
  assert.deepEqual(classify("see http://example.com/x."), { kind: "url", url: "http://example.com/x", link: "see http://example.com/x." });
  assert.deepEqual(classify("specs/sample-spec.md#Implementation Decisions"), { kind: "note", name: "specs/sample-spec.md", heading: "Implementation Decisions", link: "specs/sample-spec.md#Implementation Decisions" });
  assert.deepEqual(classify("  "), { kind: "none" });
  assert.deepEqual(classify(""), { kind: "none" });
});

test("a note resolves from the vault root, then the Register's folder, then its base name", () => {
  assert.equal(locate(classify("[[notes/top]]"), REG, index).path, "notes/top.md");
  assert.equal(locate(classify("[[local]]"), REG, index).path, "local.md"); // the vault root wins
  assert.equal(locate(classify("specs/sample-spec.md"), REG, index).path, `${TICKET}/specs/sample-spec.md`);
  assert.equal(locate(classify("[[top]]"), REG, index).path, "notes/top.md");
  assert.equal(locate(classify("[[Sample-Spec]]"), REG, index).path, `${TICKET}/specs/sample-spec.md`);
});

test("with several notes of one base name, the one under the Register's ticket folder wins", () => {
  const hit = locate(classify("[[sample-findings#Messages]]"), REG, index);
  assert.deepEqual(hit, { kind: "note", path: `${TICKET}/findings/sample-findings.md`, heading: "Messages", link: "[[sample-findings#Messages]]" });
  // From another ticket's Register, Vaultr's order decides.
  assert.equal(locate(classify("[[sample-findings]]"), "other-repo/50000-x/decisions.md", index).path, "other-repo/40001-older/sample-findings.md");
});

test("a missing note, a URL and no Evidence", () => {
  assert.deepEqual(locate(classify("[[gone#Further Notes]]"), REG, index), { kind: "missing", link: "[[gone#Further Notes]]" });
  assert.deepEqual(locate(classify("https://example.com"), REG, index), { kind: "url", url: "https://example.com", link: "https://example.com" });
  assert.deepEqual(locate(classify(""), REG, index), { kind: "none" });
});

test("the section runs from the heading to the next heading of the same or a higher level", () => {
  assert.deepEqual(section(spec, "Implementation Decisions"), {
    text: "## Implementation Decisions\n\n- The server owns the check.\n- Names are folded before they are compared.\n\n### Index\n\nOne index on the folded name.",
    notice: null,
  });
  assert.deepEqual(section(spec, "Further Notes"), { text: "## Further Notes\n\nImports and accents are still to settle.", notice: null });
  assert.equal(section(spec, "index").text, "### Index\n\nOne index on the folded name.");
  assert.equal(section(findings, "Messages").text, "## Messages\n\nThe 409 body names the field.");
});

test("a heading inside a code fence does not start or end a section", () => {
  const text = "## A\n\n```\n## B\n```\nafter\n\n## C\n";
  assert.equal(section(text, "A").text, "## A\n\n```\n## B\n```\nafter");
  assert.equal(section(text, "B").notice, 'No heading "B" in this note. Showing the whole note.');
});

test("no heading in the link gives the whole note without front matter", () => {
  assert.deepEqual(section(findings, null), {
    text: "# Sample findings\n\n## Messages\n\nThe 409 body names the field.\n\n## Observations\n\nStaging has two clashing pairs.",
    notice: null,
  });
});

test("a heading not found gives the whole note and the notice", () => {
  const out = section(findings, "Nope", "sample-findings");
  assert.equal(out.text, section(findings, null).text);
  assert.equal(out.notice, 'No heading "Nope" in sample-findings. Showing the whole note.');
});

test("CRLF notes cut the same way", () => {
  assert.equal(section(spec.replace(/\n/g, "\r\n"), "Further Notes").text, "## Further Notes\n\nImports and accents are still to settle.");
});

test("the Markdown for TextView: wikilinks open in the mod, images show as links, URLs stay", () => {
  const md = toMarkdown("See [[sample-spec#Further Notes|the notes]] and ![[shot.png]] and ![alt](img/a.png).\n[site](https://example.com) `[[code]]`");
  assert.match(md, /\[the notes\]\(command-centr:\/\/open\/sample-spec%23Further%20Notes\)/);
  assert.match(md, /\[↪ shot\.png\]\(command-centr:\/\/open\/shot\.png\)/);
  assert.match(md, /\[↪ img\/a\.png\]\(command-centr:\/\/open\/img%2Fa\.png\)/);
  assert.match(md, /\[site\]\(https:\/\/example\.com\)/);
  assert.match(md, /`\[\[code\]\]`/);
  assert.equal(parseLink("command-centr://open/sample-spec%23Further%20Notes"), "sample-spec#Further Notes");
  assert.equal(parseLink("https://example.com"), null);
});

test("callouts and Obsidian comments turn into plain Markdown", () => {
  assert.equal(toMarkdown("> [!note] Read this\n> body %%hidden%%"), "> **Note: Read this**\n> body ");
});

test("blocks split on blank lines, keeping code fences whole", () => {
  assert.deepEqual(blocks("# A\n\npara one\nstill one\n\n\n```\nx\n\ny\n```\n\n- a\n- b\n"), ["# A", "para one\nstill one", "```\nx\n\ny\n```", "- a\n- b"]);
  assert.deepEqual(blocks(""), []);
});

test("a clicked link opens in the browser only for http and https", () => {
  assert.equal(blockedLink("https://example.com/a"), null);
  assert.equal(blockedLink("HTTP://example.com"), null);
  assert.equal(blockedLink("file:///C:/tmp/a.bat"), "Not opened: file links are blocked.");
  assert.equal(blockedLink("ms-settings:privacy"), "Not opened: ms-settings links are blocked.");
  assert.equal(blockedLink("javascript:alert(1)"), "Not opened: javascript links are blocked.");
  assert.equal(blockedLink("C:/tmp/a.bat"), "Not opened: C:/tmp/a.bat is not a web link.");
  assert.equal(blockedLink("www.example.com"), "Not opened: www.example.com is not a web link.");
  const md = toMarkdown("[log](file:///C:/tmp/a.bat)");
  assert.equal(parseLink(/\]\(([^)]+)\)/.exec(md)[1]), null);
});
