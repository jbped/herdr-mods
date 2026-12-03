---
name: decision
description: Log a settled decision, open question, option, finding or risk in the ticket's decisions.md in the vault, with the decision.mjs command. Use when the person settles a D/Q/O code, says "log that", or a new Q/F/R is raised that a later session must not re-ask.
---

# decision

Each ticket has one Register: `<vault>/<repo>/<ticket-id>-<slug>/decisions.md`. A session can load it at start so settled Items are never re-asked, and Command Centr lists it.

You decide what to log, its type, the sentence and its Evidence. The command does the rest: it finds the Register, creates it when the ticket folder has none, picks the next Code, adds the row without touching any other line, and reads the file back to confirm the row landed.

## The command

`decision.mjs` sits in this skill's folder. It needs Node and no Herdr. Run it from your working folder:

```sh
node <this skill's folder>/decision.mjs --vault <vault> <command> ...
```

- `--vault <path>`: the vault folder from your instructions. When they name none, ask the person. Never guess it.
- `--ticket <id>`: leave it out when the branch starts with the ticket id (`<id>-<slug>`) or the working folder is a `.worktrees/<id>-...` folder. Else pass it.
- `--json`: one JSON object instead of text.

| Command | Does |
|---|---|
| `find` | Prints the Register's path, or `none <ticket folder>` when the folder has no Register yet. |
| `add <D\|Q\|O\|F\|R> "<sentence>" --evidence "<link>"` | Adds one Item with the next Code and prints the row. `--status open\|settled` and `--date YYYY-MM-DD` override the defaults: settled for D and F, open for Q, O and R, and today. |
| `set <code> open\|settled\|"superseded by <code>"` | Changes that Item's Status and sets its date to today. Only that row changes. |

`scan` and `backfill` are coming.

| Exit | Means |
|---|---|
| 0 | Done. The output is the row as written. |
| 1 | Usage, or the row is invalid. Nothing was written. Fix it and run again. |
| 2 | No ticket folder for the ticket, or the ticket is in more than one folder. The candidates are printed: ask the person which. |
| 3 | The write could not be confirmed. Tell the person, with the row and the path it printed. Never say it is saved. |

## When to log

- The person settles a D, Q or O code, or says "log that".
- A question, finding or risk comes up that a later session must not re-ask.
- A new Item replaces an old one: `add` the new one, then `set <old> "superseded by <new>"`. Keep the old row.

## The row

- Type: `D` decision, `Q` question, `O` option, `F` finding, `R` risk.
- Sentence: one sentence, under about 25 words, with the why. Reasoning goes in the Evidence note, not here.
- Evidence: one link. A wikilink to the note section, `[[<note>#<heading>]]`, is checked: the note must be in the vault and the heading in it. When the heading holds more than one item, add an alias naming the item: `[[<note>#<heading>|R1]]`. A path or a web link is also taken, unchecked.
- Codes are never reused. The command picks the next one.

## After a write

Show the person the row the command printed.

## Do not

- Do not edit `decisions.md` by hand. Use the command.
- Do not store secrets, passwords or personal data.
- Do not copy evidence into the row.
