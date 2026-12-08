---
name: decision
description: Log a settled decision, open question, option, finding or risk in the ticket's decisions.md in its Root (the vault or a home repo's docs), or backfill a ticket's decisions.md from its plans, specs and findings, with the decision.mjs command. Use when the person settles a D/Q/O code, says "log that", a new Q/F/R is raised that a later session must not re-ask, or the person asks to backfill a ticket.
---

# decision

Each ticket has one Register, `decisions.md`, in one Root. `~/.config/herdr-app/roots.json` lists the Roots: the Fallback root (the vault, `<docs>/<repo>/<ticket-id>-<slug>/`) and each Home root (a home repo's docs, `<docs>/<ticket-id>-<slug>/`, with the product repos it covers). A session can load the Register at start so settled Items are never re-asked, and Command Centr lists it.

You decide what to log, its type, the sentence and its Evidence. The command does the rest: it finds the Register, creates it when the ticket folder has none, picks the next Code, adds the row without touching any other line, and reads the file back to confirm the row landed.

## The command

`decision.mjs` sits in this skill's folder. It needs Node and no Herdr. Run it from your working folder:

```sh
node <this skill's folder>/decision.mjs <command> ...
```

Run it with no `--vault`. It finds `roots.json` itself and picks the Root from where you run: the Home root whose home repo you are in, else the one that covers your repo (also from a worktree), else the one that already holds the ticket, else the Fallback root. When it exits 2, ask the person the question it prints and pass the option it names.

- `--root <name>`: the Root to use, skipping the pick. Pass it only when exit 2 asks for it, after the person picks one.
- `--roots <file>`: a `roots.json` elsewhere. `--vault <path>`: one Root, the vault, as before `roots.json`. Use either only when your instructions name it.
- `--ticket <id>`: the ticket id, 1 to 6 digits without a leading zero (`73`, `51234`). Leave it out when a `/` segment of the branch starts with the ticket id (`<id>-<slug>`, `feature/<id>-<slug>`) or the working folder is a `.worktrees/<id>-...` folder. Then the first of those ids, branch first, whose ticket folder counts (see `--repo`) is the ticket. Else pass it.
- `--repo <name>`: the repo to look in: the vault's repo folder, or in a Home root the `repo:` in a Register's front matter. Pass it only when exit 2 asks for it, after the person picks one. A ticket id of 1 to 3 digits is reused across repos, so its folder counts only for the git repo you run in (the main repo's name, also from a worktree). Elsewhere it needs `--repo`. A new Register in a Home root records that repo as `repo:`.
- `--json`: one JSON object instead of text.

| Command | Does |
|---|---|
| `find` | Prints the Register's path, or `none <ticket folder>` when the folder has no Register yet, then the Root and the step that picked it. A `note:` line says the ticket can be migrated. |
| `add <D\|Q\|O\|F\|R> "<sentence>" --evidence "<link>"` | Adds one Item with the next Code and prints the row. `--status open\|settled` and `--date YYYY-MM-DD` override the defaults: settled for D and F, open for Q, O and R, and today. |
| `set <code> open\|settled\|"superseded by <code>"` | Changes that Item's Status and sets its date to today. Only that row changes. |
| `scan` | Lists the ticket folders with no Register in every Root (or the `--root` one), with their source doc count and newest source date. Needs no ticket. |
| `backfill <items.json> [--write]` | Prints the dry run of your proposed rows. With `--write`, writes the new ones. See Backfill. |
| `roots` | Prints every Root, the `roots.json` it read, and the Root this place picks with its step. Writes nothing. Use it to tell the person where a write goes and why. |
| `migrate <ticket> --to <root> [--write \| --delete-source]` | Moves a ticket folder from the vault to a Home root, in three runs. See Migrate. |

| Exit | Means |
|---|---|
| 0 | Done. The output is the row as written. |
| 1 | Usage, no ticket id in the branch or working folder has a ticket folder (pass `--ticket`), the row is invalid, `decisions.md` is a link (symlink), or there is no valid `roots.json` (the message names the path). Nothing was written. Fix it and run again, or tell the person. |
| 2 | Ask the person: no ticket folder for the ticket, the ticket in more than one folder, an id of 1 to 3 digits with no folder for the git repo here, two Roots that match this place, or the ticket already in another Home root. The candidates are printed: ask the person which, then run the same command again with the `--repo <name>` or `--root <name>` it names. Nothing was written. |
| 3 | The write could not be confirmed, or a migrated copy does not match its source. Tell the person, with what it printed. Never say it is saved or moved. |

## When to log

- The person settles a D, Q or O code, or says "log that".
- A question, finding or risk comes up that a later session must not re-ask.
- A new Item replaces an old one: `add` the new one, then `set <old> "superseded by <new>"`. Keep the old row.

## The row

- Type: `D` decision, `Q` question, `O` option, `F` finding, `R` risk.
- Sentence: one sentence, under about 25 words, with the why. Reasoning goes in the Evidence note, not here.
- Evidence: one link. A wikilink to the note section, `[[<note>#<heading>]]`, is checked: the note must be in the Root's vault and the heading in it. When the heading holds more than one item, add an alias naming the item: `[[<note>#<heading>|R1]]`. A Markdown link, a web link or a path (with a `/`, or ending `.md`) is also taken, unchecked. Any other text exits 1.
- Codes are never reused. The command picks the next one.

## After a write

Show the person the row the command printed, and the Root it names.

## Backfill

Fills a ticket's Register from its plans, specs, findings and research, so a later session sees what was already settled. Never edit a source doc.

### Which tickets

1. Run `scan`. Propose as active the folders whose newest source date is in the last 30 days, and ask the person to confirm or edit the list.
2. Backfill the first ticket as a dry run and show it to the person. Correct types, sentences or skips as they say, edit your items file, and run the dry run again until they say write.
3. Run it with `--write`. Then do each other ticket on the list the same way: show its dry run and wait for the person's go before you run it with `--write`.

### Read the docs

Read the `.md` notes in the ticket folder's `plans/`, `specs/`, `findings/`, `research/`, `decisions/`, `questions/` and `analysis/` folders, oldest first. An item is a top-level list item with its sub-items, or a section with no list. Classify each section by its heading:

| Source shape | Becomes |
|---|---|
| A heading that ends in a type letter in brackets, such as `## Decisions taken as defaults (D)` or `(F)` | Each top-level list item under it: that type. The source's code is the alias. |
| A heading naming a type: decision(s), implementation or testing decisions, defaults, fix (the fix chosen) | D, settled |
| open question(s), questions, unknowns | Q, open |
| risk(s) | R, open |
| option(s), fix options, alternatives, approaches | O, open |
| finding(s), cause, facts, observations, results, conclusion | F, settled |
| A list item that starts with a code (`**Q3.**`, `R2.`) under any other heading | Its letter's type when the letter is D, Q, O, F or R. Any other letter (actions, collisions) is skipped. |
| Steps, plan, tasks, done, status log, PR, test cases, integration order, worktrees | Skipped, one line per section: "steps". |
| Background, context, problem statement, solution, user stories, further notes, out of scope, withdrawn | Skipped, one line per section. |
| A paragraph that starts with a type word as its label (`Cause:`, `Result:`, `Fix:`, `Decision:`, `Risk:`, `Question:`), under any heading | Read as a heading of that name, by the rows above. The row is `judged`. |
| Free prose under any other heading | Only a sentence that states a choice with its reason (D), an unanswered question (Q) or a named risk (R). Each such row is `judged`. Everything else in the section is skipped with "prose, nothing to log". |

- The sentence is your own one-sentence summary, under about 25 words. Never copy the source paragraph.
- A Q or R that a later doc of the same ticket answers or closes is `settled`, its sentence states the answer, its Evidence stays on the question's source, and it is `judged`.
- Evidence is one wikilink to the source heading: `[[<note>#<heading>]]`. When the heading holds more than one item, add an alias naming the item: the source's own code (`R1`), else its bold label, else its place (`item 3`, or `para 2` in prose). Use the note's name, or `<subfolder>/<name>` when the name is used more than once in the vault. The command tells you when it is.
- Leave `date` out to have the command date the row by its source: front matter `date:`, else `created:`, else a date in the heading, else the note's modified date.

### The items file

Write it in your scratch folder, never in a Root or a repo:

```json
{
  "items": [
    { "type": "R", "text": "<one sentence>", "evidence": "[[12345 Plan#Risks\\|R1]]", "status": "open", "judged": false }
  ],
  "skipped": [
    { "source": "plans/12345 Plan.md#Steps", "count": 4, "reason": "steps" }
  ]
}
```

`status`, `date` and `judged` are optional. List every skipped section, with its reason, so the person can check nothing that matters was dropped.

### The dry run

`backfill <items.json>` prints one line per row: `new` with the Code it would get, `have` with the Item that already covers that source, `skipped` per skipped section, then a summary. `~` marks a judged row and `*` a date taken from the note's modified date: point the person to those first. A rerun adds only what is new, so rerun the same file after a fix or after new docs appear. Exit 1 lists every invalid row with its reason and writes nothing: fix them and run again.

## Migrate

Moves one ticket's folder from the vault (the Fallback root) to a Home root, when the person asks, or when `find` prints a `note:` that says migrate and the person agrees. One ticket at a time. Each step waits for the person's go.

1. Run the dry run: `migrate <ticket> --to <root>`. It writes nothing.
2. Show the person what it printed: the source and target folders, the files, any `skipped` links, the Evidence links (`outside` and `missing` ones will not open from the home), the `inbound` notes that link into the folder and will break once the vault copy is deleted (they are not edited), and the `repo:` line it adds to the Register. Ask whether to copy. On exit 1, show the reason and stop.
3. On their go, run it with `--write`. It copies, reads every file back and prints `copied and verified`. The vault copy stays.
4. Tell the person where the copy is, and ask whether to delete the vault copy.
5. On their go, run it with `--delete-source`. It reads the copy back again and deletes the vault copy only when it matches. It exits 1 while the folder holds a link (the dry run lists them as `skipped`): show them to the person, who moves or removes them.

Exit 3 at step 3 or 5 means the copy does not match: show the files it lists and stop. Nothing was deleted. A rerun of the same step is safe: `--write` finishes an interrupted copy or reports `already copied and verified`, and `--delete-source` reports `already moved` once the vault copy is gone. Never edit the notes it lists as `inbound`, and never move or delete a ticket folder by hand.

## Do not

- Do not edit `decisions.md` by hand. Use the command.
- Do not edit a plan, spec, finding or research note during a backfill.
- Do not store secrets, passwords or personal data.
- Do not copy evidence into the row.
