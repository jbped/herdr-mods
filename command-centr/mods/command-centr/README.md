# Command Centr

Lists the Items of each ticket's Register, the `decisions.md` that agents write with the `decision` skill, as a Herdr mod, with the selected Item's Evidence beside the list. `s` settles or reopens an Item, `n` adds one and `x` supersedes one, and `t` sends an agent one line about one. A dot marks what is new or changed since you last looked.

## Install

1. Copy `mods/command-centr/` to `~/.config/herdr-app/mods/command-centr/`.
2. Merge `keys.json` into `~/.config/herdr-app/keys.json`. It binds `ctrl-shift-s` to `mod.open:command-centr`, which opens the dialog and closes it again.
3. Run `herdr-app check ~/.config/herdr-app/mods/command-centr`.

## The vault

When `~/.config/herdr-app/roots.json` exists (see Roots), Command Centr reads every Root it lists, and the settings below are not read. It reads the file at open, on `r`, and when the file changes (see Following the files). The Roots screen (`,`) changes it (see The Roots screen). Its banners:

| When | Banner |
|---|---|
| The file does not parse | roots.json is not valid (line 2, column 13): <message>. Using the last good Roots. Press , then o to open it. The Roots read before stay. |
| No Fallback root, or two | roots.json has no fallback Root. The skill can't log outside a home. Press , to pick one. (with two: "has 2 fallback Roots: a, b") |
| A `version` above 1 | roots.json is version 2; this Command Centr reads version 1 fields only. |
| A Root's docs folder is missing | <root>: docs folder not found. Press , to fix it. (with several: "2 Roots' docs folders not found: a, b. Press , to fix them.") |

With no `roots.json`, Command Centr reads one Root: the folder in Herdr's shared state `command-centr.vault`, else Vaultr's `vaultr.vault`, as the vault, with its `docs` folder as the Root's docs when there is one, else the vault itself. With neither, it says "No Roots yet. Press , to choose the docs folder your decisions live in." The first change saved in the Roots screen writes `roots.json`, with the old setting's vault as the Fallback root (docs `<vault>/docs` when that folder exists, else the vault, and `vault` the vault), and from then on the settings are not read. Command Centr never writes `roots.json` on its own.

The folder must be inside your home folder. Herdr only lets a mod read files there. In WSL mode (Herdr 0.1.19, This computer in a WSL distro) that is your Windows home: Herdr lists only Windows folders there, so the vault must be on a Windows drive (`C:/…` or `/mnt/c/…`). A vault only Linux has, such as one under `/home/…`, shows "Cannot read <vault>: … is outside every granted read root".

## Registers

At open it walks each Root's vault, skipping dot folders and `node_modules`, and reads every `decisions.md` the Root's layout places below its `docs`: `<docs>/<repo>/<ticket folder>/decisions.md` laid out by repo (the vault), `<docs>/<ticket folder>/decisions.md` flat (a home repo). A ticket folder is a ticket id of 1 to 6 digits without a leading zero, a hyphen, then a lowercase letter or digit (`73-decision-skill`, `51234-dup-check`). A folder named for a date (`2026-11`, `2026-11-16-plan`, a month of 01 to 12) is not a ticket folder, so `5123-24-hour-clock` is ticket 5123. The rule is `TICKET_FOLDER` in `register.js`, which the `decision` skill shares. The ticket id is the folder's leading digits. The repo is the folder above it, or in a flat Root the Register's front matter `repo:`. A front matter `ticket:` that disagrees shows in the ticket heading's tooltip.

A row is an Item when its first cell is a Code (`^[A-Z]\d+$`). Cells split on `|` that is not escaped (`\|`) and not inside a closed `[[…]]` or a closed backtick span, so `[[note#Heading\|alias]]` is one cell. A `[[` or backtick with no closer protects nothing, so the pipe after `see [[note` still splits. Every other line is ignored. An Item it cannot read is listed dimmed with the first reason:

| Problem | Reason shown |
|---|---|
| a letter other than `D Q O F R` | `unknown type X` |
| not 4 or 5 cells | `3 cells, expected 5` |
| a Status other than `open`, `settled`, `superseded by <Code>` (any case) | `status 'pending'` |
| a date that is not a real `YYYY-MM-DD` | `date '11/11'` |
| a Code that appeared above | `duplicate of line N` |

Unreadable Items show under every Status filter, so nothing in the file is hidden.

## Scope and order

- **This ticket.** The focused space's ticket. The candidates are every ticket id in its branch's `/` segments (`feature/73-x`, any case after the hyphen: `40999-Update-2`), then in its folder's and its panes' live folders' segments (the walk's rule), in order. The first candidate that matches a Register wins. A Register matches by id and repo: the space's repo is any segment of its folder or its panes' folders equal to the Register's repo folder name. An id of 1 to 3 digits matches only a Register in the space's repo, so issue 14 of one repo never shows in another repo's space. An id of 4 to 6 digits matches its one Register in any repo, and when several repos hold it the space's repo picks one. With none of them in the space, This ticket lists them all. It starts with the Status filter at All.
- **All tickets.** Every Register, starting at Open, so it lists every ticket with an open Item. It is the default when the space names no ticket, and then `a` does nothing and the scope chip says "This space names no ticket."
- Each scope keeps its own Status filter. The type toggles apply to both. When the focused space changes ticket, Command Centr starts again on that ticket.
- Order: tickets by id, newest first, then by Root name (one id in two Roots is two headings); then Questions, Risks, Options, Decisions, Findings (unknown letters last, under Other); then the Code's number.
- The header counts the open Items in scope, whatever the filters, then " · N Q/R unseen" for the open questions and risks in scope that are unseen. That part is left out when N is 0.
- `u` lists only unseen Items. Like the Status filter, each scope keeps its own.
- **Every Root.** With two or more Roots the list holds every Root's Registers. Each ticket heading shows its Root's name as a chip after the slug, the Evidence pane's Register line reads "<root> · <path below its docs>", and the footer reads "3 roots · 40 registers", with " · 1 missing" when a Root's docs folder or vault cannot be read. This ticket's scope chip names a Home root's Register by its Root, "51236 · home-a", and the Fallback root's by its repo, as before. With one Root none of this shows. With two or more Roots, This ticket looks for each candidate id in the space's Root first, then in the one other Home root that holds it (ids of 4 to 6 digits only), then in the Fallback root, so a ticket held by two Roots shows only one of them.
- **Focused and Global.** With two or more Roots the header shows the view control after the title: the Focused view's Root ("home-a", cut at 120px with the full name in its tooltip) and "All roots". `1` or a click shows Focused: only the Registers of the focused space's Root, with no Root chips, and the footer reads "home-a · 12 registers". `2` or a click shows Global: every Root, as above. The space's Root is the Home root whose `home` holds its folder or one of its panes' folders, else the Home root whose `repos` hold it, the deepest match winning. A folder in a worktree placed outside its repo maps by its main checkout, which Command Centr asks git for once per folder (`git -C <folder> rev-parse --path-format=absolute --git-common-dir`); until git answers, the folder's path alone decides. A space in no Home root, a repo two Home roots both cover, and a space on another Machine have none: then Focused shows the Fallback root. Its tooltip says "This space is in no home repo, so this is your fallback Root", or for a tie "repo-b is covered by home-a and home-b, so this space opens in All roots". Command Centr opens in Focused when the space is in a Home root, else in Global, and starts again there when the focused space changes ticket or Root. When git fails to answer, it is asked again every 30 s while the window shows, with no input needed. A git answer that arrives after the open and moves the same space into a Home root changes only the view: This ticket or All tickets, the filters and the selection stay. `a` works in either view. With one Root the control is hidden and `1` and `2` do nothing.

## Search

The 30px field at the top of the list says "Search Items" with `/` on the right. `/` gives it the keyboard and its border turns `accent`. The list then shows only the Items in scope that pass the filters and hold every word typed, without case, in their Code, sentence or Evidence cell. An unreadable row is matched on its Code and its raw line. Each scope keeps its own search, like the Status filter, and a new ticket in the focused space starts with none.

- Enter selects the first match and gives the list the keyboard. `tab` gives the list the keyboard and keeps the selection.
- Escape clears the text. Escape in an empty field gives the list the keyboard.
- From the list, Escape clears the search before it returns the filters to the scope's default.
- While the field has the keyboard, letters are its text: `s` in the field settles nothing.
- The cursor starts on the first open question of the space's ticket, else its first open risk, else the first open Item shown, else the first Item. It stays on the same Code when the file is read again. When a filter hides it, it moves back to that start.

## Evidence

The right side shows the selected Item: its Code, Status, full date and Register path, the full sentence, an "Open in Vaultr" button (`o`), the Evidence cell as a link, and then what it links to.

The Evidence cell is read as the first of:

| Cell | Read as |
|---|---|
| `[[note]]`, `[[note#Heading]]`, `[[note#Heading\|alias]]` | a note, and a heading in it |
| `[text](path#Heading)` | a note (the path is URL-decoded) |
| `[text](https://…)` or a bare `http(s)://` URL | a web link |
| anything else, such as `specs/spec.md#Heading` | a path to a note |

A note resolves as Vaultr resolves a link, in the Register's own Root's vault: a path from the vault root, then from the Register's folder, then the base name anywhere in the vault. When several notes share the base name, the one under the Register's ticket folder wins, then the first in path order. An absolute path not found there resolves in the Root whose vault holds it, the deepest first. An absolute `.md` path in no Root's vault is outside: the pane says "Outside your Roots: <path>" and "o opens it outside Herdr", and `o` opens it with the system's default app when the file exists. Nothing but an existing `.md` file is opened that way.

What it shows:

| When | It shows |
|---|---|
| The link has a heading | That heading's line through the line before the next heading of the same or a higher level |
| The link has no heading | The whole note without its front matter |
| The heading is not in the note | `No heading "<Heading>" in <note>. Showing the whole note.`, then the whole note |
| The note is not in the vault | `Evidence not found: <link>` and "o opens the Register in Vaultr" |
| The cell is empty | This Item has no Evidence link. |
| A web link | Opens in the browser: <url> |
| An unreadable row | Its raw line and the reason |
| While the note is read | Reading <note>… |

The section is Markdown, with Obsidian's wikilinks, callouts, `==highlights==` and `%%comments%%` turned into plain Markdown. Images show as links, not pictures. A link in the section opens its note in Vaultr, or an `http:` or `https:` page in the browser. Any other link, such as `file:`, is not opened, and the banner says "Not opened: file links are blocked."

`o`, the button and a click on the Evidence link open the note in Vaultr as a dialog (1100px by 85%), at the note's top, on the vault of the note's Root. The dialog gets the vault and the note as its own props, so a docked Vaultr and Vaultr's `vaultr.vault` never change. When Vaultr closes, by its ✕ or Escape, Command Centr has the keyboard again. When the note is not found, or the Item has no Evidence, they open the Register. A web link opens in the default browser. Without Vaultr in `mods/`, the banner says "Vaultr is not installed."

A note is read only when its Item is selected. The last 20 are kept, and one is read again when the watch reports it changed.

Below 620px wide the list and the Evidence take turns, the header's filter chips drop to a second row that wraps, the count moves under the title when the first row is too short for it, and the footer's key hints wrap onto more lines. `enter` or `tab` shows the Evidence with a "← Back to the list" row at its top. `tab`, Escape or a click on that row returns.

## Settle and reopen

`s`, the "Settle s" / "Reopen s" button in the Evidence pane, or Settle / Reopen in the row menu changes the selected Item's Status: `open` becomes `settled`, `settled` becomes `open`. The Date cell becomes today's local date. Nothing else in the file changes: not the other cells of the row, not the spaces around the cells, not another line, not the line endings.

The write is guarded. Command Centr writes with `writeTextFile(path, text, expected)`, where `expected` is the text the list was built from. If the file changed on disk since then (an agent wrote a row in the last 300 ms, before Command Centr read it again), the write is refused and the other change stays. Command Centr reads the file again, keeps the cursor on the same Code, and shows the banner "<ticket> changed on disk. Your change was not saved. Press s again." It never retries on its own. The banner stays until the next save succeeds or you press its ✕. Herdr's refusal says the file changed, so this banner shows even when Command Centr had already read the newer file. A write that fails for another reason (the file is locked, say) shows "Could not save <Code>: <message>".

While a write runs, the row shows a spinner in place of its Status, and another `s` on the same Register waits ("A save to this Register is still running.").

A superseded Item and an unreadable row cannot be settled. `s` on one does nothing but say why in the footer, such as "Z9 can't be read, so it can't be settled." Their button and menu item are disabled.

When the Status filter hides the Item once it is settled, the cursor moves to the next row.

Only a `decisions.md` in a ticket folder (the walk's rule) is ever written.

## New Items

`n` opens the ask strip in place of the footer, for the selected Item's Register (in This ticket with no Item yet, the ticket's Register). It has three steps, each with its title on the left and "Esc" on the right:

1. "New Item: type". Press `d`, `q`, `o`, `f` or `r`, or click its button.
2. "New Q5: sentence". The field takes the sentence. A word count shows under it and turns `working` above 25 words, without stopping you. Enter with an empty field says "Write a sentence first."
3. "New Q5: Evidence". The field starts with the selected Item's Evidence. Change it, empty it or keep it.

Enter goes to the next step and saves at the last. Escape goes back a step, then closes the strip. The Code is the highest number used with that letter in the Register, readable or not, superseded or not, plus one. A question, risk or option starts `open`, a decision or finding `settled`. The date is today's local date.

The row `| Q5 | open | 2026-12-02 | <sentence> | <Evidence> |` goes after the last row of the table, with the file's line ending. When the table ends the file and the file has no final line ending, one is added first. When the file has no table, the header row `| Code | Status | Date | Decision and why | Evidence |` and the separator `|---|---|---|---|---|` go at its end first, after a blank line unless the file ends on a heading. No other line moves or changes. A `|` in the sentence or Evidence is written as `\|`, a backslash typed before `|`, a backtick, `[` or another backslash as `\\`, each backtick or `[` that starts a span with no closer as `` \` `` or `\[` (so `[[[` becomes `\[\[[`), and a line break as a space. The row always reads back with the same cells, and the sentence and Evidence show exactly as typed: they are shown without these escapes. One exception, in the Evidence only: `\|` typed inside a closed `[[…]]` is the Obsidian alias pipe, written once, so `[[a\|b]]` and `[[a|b]]` both write `[[a\|b]]` and show `[[a|b]]`. After the save the cursor is on the new Item, and the list scrolls to show it.

## Supersede

`x`, the "Supersede x" button in the Evidence pane or Supersede in the row menu opens "Supersede D3 with". The first choice is "New decision (D11)", then every other readable Item of the same type that is not superseded. `j`/`k` or the arrows move, Enter or a click picks.

- An existing Code: one write sets D3's Status to `superseded by D5` and its date to today.
- New: the sentence and Evidence steps of `n` follow, the Evidence starting with D3's. Then two writes: D11 is added with D3's Status, then D3 becomes `superseded by D11`. The second write expects the text of the first.

If the second write is refused, D11 stays and the banner says "D11 was added. D3 was not marked superseded: press x and pick D11."

`x` on a superseded or unreadable Item does nothing but say why in the footer, such as "D1 is already superseded by D12." Its button and menu item are disabled.

## Talk

`t`, the "Talk t" button in the Evidence pane or Talk in the row menu opens "Talk about Q4" in the ask strip. It sends one agent exactly one line:

```text
Q4 in C:/vault/repo/51234-dup-check/decisions.md#Q4: check this
```

With the field left empty the line ends at `#Q4`. It never holds the Item's sentence, Evidence or any other part of the row: the agent reads the row from the file. A line break typed into the field becomes a space.

- **The path** is the Register's path as the agent's machine reads it. When the agent's pane is in a POSIX folder (`/…`), or its folder is not known and the agent is on this computer in WSL mode, a drive path `C:/x` is sent as `/mnt/c/x`, as WSL mounts it. Otherwise it is sent as Command Centr read it. A space's ticket is matched on the ticket id in its branch and folders and the repo folder name in its folders, so a Linux space folder and a Windows vault path still match.
- **The target** is shown above the field: "To: <program> · <space> · <tab>" with the agent's status dot. By default it is an agent in a space whose branch, folder or pane folders name the Item's ticket, in the Item's Root, by This ticket's rule: the focused one, else the one that changed most recently (`seq`). `tab` or a click on the line opens the agent list, "In <ticket> spaces" then "Other agents", each most recent first. `j`/`k` or the arrows move, Enter or a click picks, and `tab` or Escape goes back to the field.
- **No agent in the ticket's spaces:** the list opens with "No agent in a <ticket> space. Pick one."
- **No agent at all:** the banner "No agent to talk to. Start one in the ticket's space." shows, no strip opens and nothing starts.
- **Sending:** Enter or Send runs `hc send <agent> <line>`, which pastes the line and presses Enter. The Send button spins until it returns, which can take a few seconds. Then the strip closes and the banner says "Sent Q4 to <program> in <space>." A failed send keeps the text and shows "Could not send: <hc's message>" under the field. An agent that is gone by then opens the list with "That agent is gone. Pick another."

The banner of a refused write is kept: the talk messages then show in the footer.

## Guarded writes for n and x

Each write is guarded like `s`. A refused first write shows "<ticket> changed on disk. Your change was not saved. Press n again." (or `x`), and nothing is saved. The strip closes, but its sentence and Evidence come back when you press the same key on the same Item. A write that fails for another reason shows "Could not save <Code>: <message>". While the save runs, the Save button spins, and for `x` the old row's Status does too.

## The row menu

A right-click on an Item row selects it and opens a menu at the pointer: Settle or Reopen (`s`), Supersede (`x`), Talk (`t`) and Open in Vaultr, or Open in the browser for a web link (`o`). `j`/`k` or the arrows move, `enter` or the item's letter picks, and Escape or a click outside closes it. Settle and Supersede are disabled for a superseded or unreadable Item. Mark seen (`m`) is last, and disabled for an Item that is already seen.

## Seen

Command Centr keeps the copy of each Item you last looked at: `localStorage` key `seen:<register path>`, value `{ "<Code>": [status, date, sentence] }`. Every copy opens without props, so the dialog, tab and pane share it.

- An Item with no stored copy is new. One whose Status, date or sentence differs from its copy is changed. Both carry a 6px `accent` dot before the Code.
- The selected Item shows a "Changed since you looked" box under its sentence, with each changed field's old value ("was") and its value now. A new Item shows "New since you looked." instead.
- An Item is stored as seen when the cursor leaves it, on `m` (the selected Item, or the row menu's Mark seen) and `M` (every Item shown), and when Command Centr writes it with `s`, `n` or `x`, so its own changes carry no dot.
- The very first run (no baseline recorded) waits for every Root's walk, then stores every Item of every Register as seen, shows no dots, and records the baseline in the key `seen:baseline`. After that, a Register that appears (a new ticket's `decisions.md`) shows all its Items as new. A store kept from before the baseline key existed counts as no baseline: that run is silent too.
- Unreadable rows never carry a dot.
- When `localStorage` fails to read or write, Command Centr shows the view without the lost marks. It never stops on it.

## Following the files

One `watchFolder` per vault folder: Roots that share a vault share its walk, its name index and its watch. Changes are collected for 300 ms, so an agent's burst of writes is read once. A changed Register is read again, and a changed note is dropped from the Evidence kept read. A new `decisions.md`, a new or removed note, a changed folder or a whole-vault change walks that vault again. A deleted Register leaves the list. Changes inside `.obsidian/` and `.git/` are ignored.

`roots.json`: Herdr cannot watch one file, so Command Centr watches the app folder and drops every change but the file's. A change, collected for 300 ms, reads the file again, walks only the Roots it added or whose `docs`, `vault` or `layout` changed, and drops the Roots it removed. A rename walks nothing. The selected Item stays selected, found again by its Root, ticket and Code when its Register was walked again. When the app folder's watch is refused, the file is read every 10 seconds while the window is visible.

When a vault's watch is refused (Linux with more than 4096 folders, or Herdr's 64-folder limit, of which the app folder takes one and the vaults at most 63), a banner says "<vault> is too big to watch. Command Centr checks every 10 seconds." It then reads that vault's known Registers again every 10 seconds while the window is visible. `r` reads `roots.json` and walks every vault again to find new ones.

In WSL mode a vault under `/mnt/<drive>/` is read as `<DRIVE>:/…`, the form Herdr lists, and is watched. A vault only Linux has is not supported: Herdr 0.1.19 does not let it list such a folder, and the banner shows its read error (see The vault).

A Register that cannot be read shows the banner "Cannot read decisions.md in <ticket>: <message>". When it was never read, the list shows its ticket heading, in either scope and whatever the filters, with "Cannot read decisions.md: <message>" under it on one line (the full text in its tooltip), or "decisions.md is over 1 MiB. Command Centr reads up to 1 MiB." for a file over 1 MiB. When it was read before, as when another program holds the file for a moment, its last good Items and the cursor stay until the next read. A Register leaves the list only when its file is gone. `readTextFile` reads up to 1 MiB, about 5,000 rows, but see Limits for long Registers.

## Where it opens

| How | Command |
|---|---|
| A dialog over the window, 1000px by 80% | `mod.open {"name": "command-centr"}` (`ctrl-shift-s`) |
| A tab | `tab.new {"name": "Command Centr", "mod": "command-centr"}` |
| Beside the focused pane | `pane.split {"direction": "right", "mod": "command-centr"}` |

All three are in the palette as "Command Centr: Open", "Command Centr: Open in a tab" and "Command Centr: Open beside this pane". The palette also has "Command Centr: Reload" (`command-centr.reload`) and "Command Centr: Roots" (`command-centr.roots`, the Roots screen), which act on the copy that is showing. Every copy opens without props.

## Keys

The keys work while Command Centr has the keyboard and the search field does not. While the Evidence has it, `j`, `k`, `space` and the page keys scroll the Evidence instead, and the footer says so.

The footer shows `j/k move · / search · s settle · x supersede · n new · t talk · o open · a scope · f filter · , roots · ? keys`, or the Evidence's keys while it has the keyboard. Each hint can be clicked and does what its key does: `j/k` moves down a row, `j/k scroll` scrolls down, `space page` pages down. `?` replaces that line with a panel on `raised` listing every key and mouse action in groups, with a clickable "? hide keys".

| Key | Action |
|---|---|
| `j` / `down`, `k` / `up` | move one row |
| `g` / `home`, `G` / `end` | first / last row |
| `pageup` / `pagedown` | 10 rows |
| `ctrl-u` / `ctrl-d` | half a page |
| `[` / `]` | previous / next ticket (All tickets) |
| `/` | give the search field the keyboard |
| `enter` | in the search field: the first match, and the list gets the keyboard |
| `tab` | in the search field: the list gets the keyboard |
| `escape` | in the search field: clear the text, then the list gets the keyboard |
| `enter` / `tab` | give the keyboard to the Evidence (narrow: show it) |
| `tab` | back to the list (from the Evidence) |
| `j` / `down`, `k` / `up` | in the Evidence: scroll one block |
| `space` / `shift-space`, `pagedown` / `pageup`, `ctrl-d` / `ctrl-u` | in the Evidence: about a page |
| `g` / `home`, `G` / `end` | in the Evidence: top / bottom |
| `s` | settle an open Item, reopen a settled one (from the list or the Evidence) |
| `n` | new Item in the selected Item's Register |
| `x` | supersede the selected Item |
| `t` | talk to an agent about the selected Item |
| `tab` | in the talk ask: open or close the agent list |
| `j` / `k`, `down` / `up`, `enter` | in the agent list: move, pick |
| `d` `q` `o` `f` `r` | in the ask's type step: the type |
| `j` / `k`, `down` / `up`, `enter` | in the supersede choices: move, pick |
| `enter` | in the ask: next step, or save (send) at the last |
| `o` | open the Evidence in Vaultr (the Register when there is no note), or a web link in the browser |
| `1` / `2` | the Focused view (the space's Root) / the Global view (every Root); only with two or more Roots |
| `a` | this ticket / all tickets |
| `f` | Status filter: all, open, settled, superseded |
| `u` | only unseen Items |
| `m` | mark the selected Item seen |
| `M` | mark every shown Item seen |
| `shift-q` `shift-r` `shift-o` `shift-d` `shift-f` | hide or show questions, risks, options, decisions, findings |
| `r` | read `roots.json` and every vault again |
| `,` / `v` | the Roots screen (`v`, kept from "choose the vault", is not in the legend) |
| `?` | show or hide the list of every key |
| `q` | close (the dialog only) |
| `escape` | close the row menu, else step back in the ask (then close it), else the search field's escape, else back to the list from the Evidence, else hide the key list, else clear the search, else return the filters to the scope's default (This ticket: All; All tickets: Open; every type shown, unseen off), else close (the dialog only). Escape on the default view closes at once. |
| right-click a row | the row menu (`j`/`k`, `up`/`down`, `enter`, `s`, `x`, `t`, `o`, `m`, Escape) |

## Empty and filtered lists

| When | It says |
|---|---|
| No `roots.json` and no vault setting | No Roots yet. Press , to choose the docs folder your decisions live in. |
| `roots.json` gives no Root | No Roots to read. Press , to check roots.json. |
| The vault cannot be read (one Root) | Cannot read <vault>: <message>, and "Press , to check your Roots." |
| The one Root's docs folder is missing | Cannot read <docs>: the docs folder is not found, and "Press , to check your Roots." |
| Every Root of two or more is missing | None of your Roots can be read. Press , to check them. (in `muted`, with no search field) |
| No Register in the vault | No decisions.md in the vault yet. Agents create one with the decision skill. (two or more Roots: in any Root) |
| This ticket's Register has no Items | No Items in <ticket> yet. |
| Focused, and the focused Root has no Register | No decisions.md in <root> yet. Agents create one with the decision skill. Press 2 to see every Root. |
| Focused This ticket, and the space's ticket lives in another Root | <ticket> lives in <root>. Press 2 to see every Root. |
| The Status filter hides everything | Nothing open. Press f to show all. (or settled, superseded) |
| The type toggles hide everything | No <types> here. Press escape to show every type. (All tickets: Press Escape to return to open Items.) |
| The Status filter and the type toggles hide everything | Nothing settled. Press escape to clear the filters. (All tickets: Press Escape to return to open Items.) |
| `u` hides everything | Nothing unseen. Press u to show all. |
| The search matches nothing | Nothing matches "<q>". Press Escape to clear. |

## Roots

`~/.config/herdr-app/roots.json` lists every Root, a docs folder that holds Registers. One is the Fallback root, the vault with Registers at `<repo>/<id>-<slug>/decisions.md`. Every other is a Home root: a home repo's docs folder with one flat `<id>-<slug>/` folder per ticket, whatever repos it spans, and the product repos it covers. The `decision` skill reads every field. Command Centr reads every Root's `docs` by its `layout`, its `vault` for Evidence, and its `home` and `repos` to find the focused space's Root.

```json
{
  "version": 1,
  "roots": [
    { "name": "vault", "docs": "C:/Users/<user>/<vault>/docs", "vault": "C:/Users/<user>/<vault>", "layout": "repo", "fallback": true },
    { "name": "<scope>", "docs": "C:/dev/<home>/docs", "layout": "flat", "repos": ["C:/dev/<repo>", "/home/<user>/dev/<repo-b>"] }
  ]
}
```

| Field | Meaning | Default |
|---|---|---|
| `version` | The schema version. A higher one is read for the fields this version knows. | `1` |
| `name` | Shown in headings and passed as `--root`. Lowercase letters, digits and `-`, 1 to 32, unique. | required |
| `docs` | The docs folder, absolute. | required |
| `vault` | The Obsidian vault that holds `docs`, for wikilinks. `docs` or a folder above it. | `docs` |
| `home` | The home repo's folder. | the folder above `docs` for `flat`, none for `repo` |
| `layout` | `repo`: `<repo>/<id>-<slug>/`. `flat`: `<id>-<slug>/`. | `flat` |
| `fallback` | The Fallback root. Exactly one. | `false` |
| `repos` | Covered repos: the main checkouts of the product repos. | `[]` |

A path may be written `C:/x`, `C:\x`, `/mnt/c/x`, `\\wsl.localhost\<distro>\x` or as a POSIX path. Each reader turns it into the form its own files take, and compares them by one key (`pathKey` in `roots.js`). A file that does not parse is refused whole. A Root with a bad field, a duplicate name, or a `docs` inside another Root's `docs` is skipped with its error, and the rest work. A repo two Roots list is a warning. Unknown keys are kept for a later writer.

## The Roots screen

`,`, `v`, a click on the Root label at the bottom right, or the palette's "Command Centr: Roots" replaces the list and the Evidence with the Roots screen, under a header that reads "Command Centr · Roots" and the Root count. `escape` or `q` returns to the Items with their selection as it was.

On the left, one row per entry in `roots.json`, in file order: a dot (`done` readable, `blocked` it does not read or its docs folder is missing, `working` not readable from Herdr), the name, then "fallback", the layout ("flat" or "by repo") and its Register count. On the right, the selected Root's Name, Docs, Vault, Home, Layout and Fallback, each path in full in a tooltip. A flat Root also lists its Covered repos, each with its folder name and path, "not found" in `working` when the folder is gone, and "also in <root>" in `working` when another Root lists it too (the skill asks which Root there). Under them are "Add repo n" (flat Roots only) and "Remove x". The detail starts with the Root's error when it does not read, "Docs folder not found: <path>. Press enter on Docs to choose it again." when its docs folder is missing, and "Command Centr can't list <path> in WSL mode. …" for a POSIX-only docs path.

| Key | Action |
|---|---|
| `j` / `k`, `down` / `up` | move in the list, or in the detail's rows |
| `g` / `G`, `home` / `end` | to the first or last row |
| `enter` / `l` / `right` | into the detail; in the detail, edit the field |
| `h` / `left` / `tab` | back to the list (`tab` from the list goes into the detail) |
| `n` | in the list: a new Root (pick its docs folder, then name it); in the detail: a new Covered repo |
| `x` | on a repo row: remove the repo; else remove the Root, after a confirm |
| `f2` | rename the Root |
| `p` | make the Root the fallback |
| `o` | open `roots.json` in the system's default app |
| `r` | read `roots.json` again, and ask again which repo folders exist |
| `?` | every Roots key |
| `escape` / `q` | back to the Items (narrow, from the detail: back to the list first) |
| right-click a Root | its menu: Rename, Make fallback, Remove, Open roots.json |

A click on a Root or a field selects it, `enter` or a second click on the selected field edits it, and each button does what its key does. A button that cannot act now is drawn greyed, with why in its tooltip.

- **Name** (`enter` or `f2`): a prompt prefilled with the name, in the footer's place. A name is 1 to 32 lowercase letters, digits or `-`, unused by another Root. A refused name keeps the prompt open with why.
- **Docs, Vault, Home** (`enter`): the system's folder picker. The folder is stored in the drive form (`C:/x`) on Windows.
- **Layout** (`enter`): flat and by repo switch. When the Root holds Registers it asks first: "<root> holds 12 Registers laid out flat. Switch to by repo?" / "They will stop showing until they move."
- **Fallback** (`enter`, `p`, or "Make fallback p"): this Root becomes the one fallback, and the Root that was is marked `false`.
- **A new Root** (`n` in the list): the folder picker, "Choose the docs folder", then the name prompt prefilled with the home folder's name, lowercased. Its layout is by repo when the folder holds `<a>/<id>-<slug>/decisions.md` and no `<id>-<slug>/decisions.md`, else flat. With no fallback yet it becomes the fallback.
- **A new repo** (`n` in a flat Root's detail): the folder picker. `git rev-parse --show-toplevel --git-common-dir` turns a worktree into its main checkout ("Stored C:/dev/<repo>, the main checkout of the worktree you picked.") and a folder inside a repo into the repo's top. A folder git does not know is stored as picked.
- **Remove** (`x`): a repo goes with no ask, since one pick adds it back. A Root asks first, "Remove the Root <name>?" / "Its folder and Registers stay on disk. Command Centr and the skill stop reading them.", with `y` or `enter` to remove and `n` or `escape` to keep it. The Fallback root cannot be removed: "Make another Root the fallback first."

Every change is one `writeTextFile(roots.json, text, expected)`: the file as the screen read it, with only the changed field replaced, so unknown keys and the order stay, in 2-space JSON with the file's own line ending. A change that would make a Root that reads stop reading (a used name, a `docs` inside another Root's, a `vault` that does not hold `docs`) is refused with why, and nothing is written. When the file changed on disk since it was read, the write is refused, the file is read again, the selection stays, and the banner says "roots.json changed on disk. Your change was not saved. Press <key> again." A save says what it did in a `done` banner. With no `roots.json` yet, the first save writes it, with the old vault setting as the Fallback root plus the change, and says "Created roots.json with <vault> as your fallback Root."

| State | It shows |
|---|---|
| Reading | "Reading roots.json…" with the spinner |
| No file, an old vault setting | one row "vault (from your old setting)", and "No roots.json yet. Your vault is the only Root. Press n to add a home repo's docs folder." |
| No file, no setting | "No Roots yet. Press n to choose the docs folder your decisions live in." |
| The file does not parse | the last good Roots, dimmed and read-only, with the file's banner; every edit key and button is off ("Fix roots.json first (o opens it).") |
| Narrow (under 620px) | the list and the detail take turns, with "← Back to Roots" |

## Agent skill

The share's `skill/` folder holds the `decision` skill: `SKILL.md`, which tells an agent when and how to log an Item, and `decision.mjs`, the command it runs. The command needs Node, not Herdr, and imports `register.js`, `roots.js`, `evidence.js` and `actions.js` from this folder, so it runs from a clone of the repo.

```sh
node decision.mjs [--vault <path> | --roots <file>] [--root <name>] [--ticket <id>] [--repo <name>] [--json] <command> ...
```

**Finding roots.json.** `--roots <file>`, else `$HERDR_APP_HOME/roots.json`, else `~/.config/herdr-app/roots.json` (`%USERPROFILE%\.config\herdr-app\roots.json` on Windows). Under WSL (`WSL_DISTRO_NAME` set, or a kernel named for Microsoft, since a program started from a Herdr terminal may not have the variable) it takes `~/.config/herdr-app/roots.json` when there is one, else the Windows home's, found with `cmd.exe` and `wslpath`. With none it exits 1 naming the last path it looked at. `--vault <path>` skips the search and uses one Root, the vault, exactly as before `roots.json`. `--vault` with `--roots` exits 1.

**Picking the Root.** From the working folder, its git top level and its main checkout (from a worktree too):

1. The Home root whose `home` holds the working folder, or is the main checkout.
2. The Home root with a covered repo that holds the working folder, or is the main checkout. A worktree inside the repo matches by the first test, one elsewhere by the second.
3. The one Home root that already holds the ticket.
4. The Fallback root.

At steps 1 and 2 the deepest match wins. Two at one depth, or two Home roots at step 3, exit 2 with the candidates. When step 1 or 2 picks a Home root without the ticket and another Home root holds it, it exits 2 too (the ticket keeps one Register). When only the Fallback root holds it, it writes there, and `find` adds the note `in <fallback>, not <home>: migrate`. `--root <name>` skips the order. Writes go to the configured `docs`, never to a copy of it in a worktree of the home repo.

The ticket id is 1 to 6 digits without a leading zero. It defaults to the id of the first `/` segment of the git branch that names a ticket (`73-x`, `feature/73-x`, `40999-Update-2`), the branch rule Command Centr uses, else of the `.worktrees/<id>-<slug>` folder in the working path, the first such id whose folder counts. Its folder is the one ticket folder for it in the picked Root, by the Root's layout. An id of 1 to 3 digits counts only for the git repo the command runs in (the main repo's name, also from a worktree), as This ticket does: in a Root laid out by repo, the repo folder of that name; in a flat Root, a Register whose front matter `repo:` names it, or the one folder with that id when it has no `repo:`. It never counts at step 3. Elsewhere it exits 2 with the candidates of every Root. `--repo <name>` picks a repo folder, or a flat Register's `repo:`. `scan` takes `--repo` too, to list one repo folder.

Linked (symlinked) repo and ticket folders are not followed: their tickets are not found and `scan` leaves them out. A `decisions.md` that is a link is never written: the command exits 1 and writes nothing.

| Command | Does | Writes |
|---|---|---|
| `find` | Prints the Register's path, or `none <ticket folder>`, then `(root <name>, step 2: covers <repo>)`. A `note: …` line follows when the ticket can be migrated. | nothing |
| `add <D\|Q\|O\|F\|R> "<sentence>" --evidence "<link>" [--status open\|settled] [--date YYYY-MM-DD]` | Adds one Item with the next Code, after the table. Status defaults to `settled` for D and F, `open` for Q, O and R, and the date to today. With no `decisions.md`, it creates one: front matter `ticket`, `type: decisions` and, in a flat Root inside a git repo, `repo: <repo>`, then `# <id> decisions` and the table header. | one row |
| `set <code> <open\|settled\|"superseded by <code>">` | Changes that Item's Status, and its date to today. A superseding Code must be a readable Item. | one row |
| `scan` | Lists the ticket folders with no `decisions.md` in every Root, or the `--root` one: the Root's name, the folder below `docs`, the count of source docs (`.md` files under its `plans/`, `specs/`, `findings/`, `research/`, `decisions/`, `questions/` and `analysis/`) and the newest one's date (front matter `date:`, else `created:`, else the file's modified date), newest first. Takes no ticket. | nothing |
| `backfill <items.json> [--write]` | Checks every proposed row in the items file, marks the ones the Register already has, assigns Codes and prints the dry run. With `--write`, writes the new rows one at a time, each with the checked write below. | rows, with `--write` |
| `roots` | Prints every Root (name, layout, fallback, docs, home, covered repos, skipped Roots and warnings), the `roots.json` it read, and the Root this place picks with its step, for `--ticket` or the branch's ticket when there is one. | nothing |
| `migrate <ticket> --to <root> [--write \| --delete-source]` | Moves one ticket folder from the Fallback root (or the `--root` one) to a Home root, in three runs. See Migrate. | the copy, then the delete |

`--evidence` must be one link: a wikilink, a Markdown link, a URL, or a path (it has a `/` or ends `.md`). Other text exits 1. A wikilink must resolve, by the rules under Evidence, to a note in the Root's `vault` whose heading exists. A Markdown link, URL or path is written as given. An alias typed as `|` or `\|` is written `\|`.

Every write re-reads the file, computes the row from that read, reads again and starts over when the file changed (at most 3 times), writes, then reads back: the row must parse with the same Code, Status, date, sentence and Evidence exactly once, and every other line must still be there.

| Exit | Means |
|---|---|
| 0 | Done. Prints the row (and `created <path>` for a new Register). |
| 1 | Usage, an invalid row, a `decisions.md` that is a link, no `roots.json`, one that does not parse (with its line and column), or no fallback when one is needed. Nothing was written. |
| 2 | Ask the person: no ticket folder, the ticket in more than one folder, an id of 1 to 3 digits with no folder for the git repo here, two Roots that tie, or the ticket in another Home root. The candidates are printed: rerun with the `--repo <name>` or `--root <name>` it names. |
| 3 | The write could not be confirmed: the file kept changing, the read-back did not match, or the write failed. Prints the row and the path. For `migrate`, the copy's read-back did not match or the copy failed: it lists each file and keeps the source. |

`--json` prints the same facts as one object: `ok`, `action`, `path`, `code`, `row`, `created`, or `ok: false` with `exit` and `error`. With `roots.json`, `find`, `add` and `set` add `root`, `step` (1 to 4, or `"root"` for `--root`) and `why`, and `find` adds `register` (the path, or null), `layout` and, when the ticket can be migrated, `note`. `scan` gives `folders` (`root` with `roots.json`, `folder`, `docs`, `newest`). `roots` gives `path`, `roots`, `errors`, `warnings`, `problem`, `ticket` and `pick` (`kind`, `root`, `step`, `why`, `note`, `candidates`). `backfill` gives `ticket`, `folder`, `path`, `write`, `created`, `new` (each row with its `code`, `type`, `status`, `date`, `modified`, `judged`, `text`, `evidence` and `row`), `have` (`code`, `evidence`) and `skipped`. `migrate` gives `mode` (`dry`, `write`, `delete`), `ticket`, `from`, `to`, `source`, `target`, `state`, `files` (`path`, `size`), `total`, `skipped`, `links` (`codes`, `evidence`, `state`, `path`), `inbound` (`note`, `link`) and `repo` (the `repo:` value added or filled in, or null).

### Migrate

`migrate <ticket> --to <root> [--write | --delete-source] [--repo <name>]` moves one ticket folder into a Home root, keeping its `<id>-<slug>` name. The source is the ticket's folder in the Fallback root, or in the Root `--root` names. `--to` must be a Home root (not the fallback, layout `flat`). A ticket of 1 to 3 digits is found as D6 finds it, with `--repo` or the git repo here. `--write` and `--delete-source` together exit 1, and `migrate` with `--vault` exits 1: it needs `roots.json`.

1. **Dry run** (no flag). Writes nothing. Prints the source and the target with the target's state (`new`, `exists, partly copied: --write finishes it`, `exists, same as the source`, `exists and differs`), each file with its size, each link (symlink) below the folder as `skipped` (links are not followed or copied), each Evidence link of the Register with the Codes that use it, the notes outside the folder that link into it (`inbound`), the `repo:` line (`gains "repo: <repo>"`, or `'s empty repo: becomes "repo: <repo>"`), and a summary. When the folder holds a link, the last line says `--delete-source` will refuse. An Evidence link is `ok` when it opens a note in the folder, `outside` when it opens a note elsewhere in the source vault (shown with that note; it opens from the home only when the home's vault has a note of that name), and `missing` when it opens nothing today. Exit 1 when the target exists and differs from the source (it lists the files), when the Home root has another folder with the ticket's id (for an id of 1 to 3 digits, one whose `repo:` is the source's repo or that has no `repo:`, an empty one or no Register, since D6 could not tell the two apart; each is listed with its `repo:`), or when its docs folder does not exist.
2. **`--write`.** Makes the target's folders and writes each file the target lacks: the source's bytes, and the Register with `repo: <source repo>` added after its `type:` line when its front matter has no `repo:` (the source's repo folder, so D6 keeps working in the flat Root), or the repo written at the end of an empty `repo:` line, before its line ending. That is the only change. A `repo:` line counts only as `parse` reads it: a value holding a lone CR, U+2028 or U+2029 is no `repo:`, so one is added. An existing file is never overwritten. Then it reads every source file and its copy again: each must be equal byte for byte, the Register with only that line added, and each `ok` link must open the copy from the Home root's vault. Prints `copied and verified: N files, B bytes in <target>`, or exits 3 listing each file that differs or is missing. The source is not touched. A rerun on a target that already equals the source skips the copy and prints `already copied and verified`. A rerun after an interrupted copy (files missing, none different) writes the missing ones.
3. **`--delete-source`.** Exits 1, naming them, while the folder holds a link (a link is never copied, so the delete would lose it): move or remove each by hand first. Exits 1 on another folder with the ticket's id, as the dry run does. Otherwise runs the same read-back, and deletes the source folder only when it passes. Otherwise exit 3, "Nothing was deleted." It finds the source as the dry run does, so a short id whose folder is in another repo folder exits 2 asking for `--repo`. A rerun with no source folder for the id and repo left prints `already moved: <target>` and exits 0.

Notes elsewhere in the vault that link into the moved folder are listed, never edited (R1): those links stop resolving once the source is deleted. Command Centr sees the move through its watches, the Register leaving one Root and appearing in the other. Its Seen marks are keyed by the Register's path, so the moved ticket's Items show as new once (R2).

### Backfill

The agent reads the ticket's docs with the classification table in [`skill/SKILL.md`](../../skill/SKILL.md) and writes its proposed rows to a file outside the vault and the repo:

```json
{
  "items": [
    { "type": "R", "text": "<one sentence>", "evidence": "[[12345 Plan#Risks\\|R1]]", "date": "2026-10-14", "status": "open", "judged": false }
  ],
  "skipped": [
    { "source": "plans/12345 Plan.md#Steps", "count": 4, "reason": "steps" }
  ]
}
```

`type`, `text` and `evidence` are required. `status` is `open` or `settled`, by default the type's. `date` defaults to the source note's front matter `date:`, else `created:`, else a date in the heading, else the note's modified date, which the dry run marks `*`. `judged` marks a row read from free prose, shown `~`. A `skipped` entry needs `source` and `reason`; `count` is optional.

Each row's Evidence must be one wikilink to a heading, `[[<note>#<heading>]]`, with an alias naming the item when the heading holds more than one. The note must resolve to a file in this ticket's folder, the heading must exist there, and a note name used more than once in the vault must carry its folder (`[[findings/notes#Results]]`). Two rows of one file may not point at the same source. Any failure exits 1 with one line per invalid row and writes nothing.

A row is `have` when an Item of the Register has Evidence that resolves to the same note, the same heading (compared as headings are found) and the same alias (without case or spaces). A rerun of the same file therefore adds nothing. Codes continue from the highest of each letter, in the file's order. With `--write`, each `wrote` line prints as its row lands, and a failed write exits 3 and lists the rows written before it.

```text
backfill 12345 in <repo>/12345-<slug>: dry run, nothing written
new      Q7   open      2026-10-14  <sentence>  [[12345 Plan#Open questions\|Q1]]
new    ~ D11  settled   2026-10-16  <sentence>  [[notes#Approach\|para 2]]
have     R1   [[12345 Plan#Risks\|R1]]
skipped  plans/12345 Plan.md#Steps        4 items  steps
skipped  findings/notes.md#Background              prose, nothing to log
~ judged from prose: check these first.
2 new (1 Q, 1 D), 1 already in the Register, 2 skipped. Add --write to write them.
```

## The session hook: contract

A session hook that prints the ticket's open Items at start is the person's own. To read every Root, it does this:

- **Input.** The session's working folder (from the hook's stdin, else its own).
- **Root and ticket.** Run `node <skill>/decision.mjs find --json` in that folder with a 2-second timeout. That applies the Root order, D6 and the ticket rule in one place. On exit 0 with a `register`, read that file. On any other exit, or no Node, print nothing, or fall back to its own one-vault glob.
- **Output.** `Decisions for ticket 12345 in <root> (source: <path>). Do not re-ask settled items.`, every open row, settled rows from the last 14 days, the count line, and "Log new decisions with the `decision` skill." When `find` returns a `note`, one more line: `Also in <root>: migrate with the decision skill.`
- **Never.** It writes nothing, and reads only the Register `find` names.

## Limits

- A row written by hand, not by Command Centr, with an unclosed backtick in its sentence and a backtick in its Evidence reads as one cell: the sentence's backtick pairs with the Evidence's. Reading cannot tell which cell such a backtick belongs to. A row Command Centr writes escapes the unclosed backtick.
- A hand-written Evidence cell with a backslash before `\`, `[`, a backtick or `|` shows without that backslash, and `n` and `x` copy it without it: `C:\dev\[x]` shows and is copied as `C:\dev[x]`.
- Herdr stops a mod whose work runs too long at once, and shows "This view could not be re-rendered; showing the last version that worked" with "interrupted". In testing, Registers of 600 to 1,200 rows opened every time, and 600 rows followed a burst of appends. One of 1,500 rows crossed the limit on its first open in one try of two, and 2,000 rows always did. The list builds only the rows on screen, but reading a Register and counting its Items still take time in proportion to its rows.
- Search matches whole cells as written: `[[note#Heading]]` is matched on that text, not on the note's content.
- Talk reaches only agents Herdr lists, the terminals that report a status. It cannot start one.
- Seen marks live in this Herdr's storage, so another computer starts with its own baseline. An Item's sentence and Evidence cannot be edited.
- The guard is Herdr's `writeTextFile(path, text, expected)`. In testing, a row another program appended in the few milliseconds between the guard's check and its write was lost (2 of 6 tries with a row appended the moment the first write of `x` landed). A write is refused only when the change lands before the check.
- Vaultr opens a note at its top, not at the Evidence heading: Vaultr takes no heading.
- The Evidence scrolls by blocks (a paragraph, a list, a code block). A block taller than the pane is passed over by `j`. The mouse wheel scrolls freely.
- Images in the Evidence show as links.
- Registers on another machine are not read: the vault is read on this computer only.
- A Root's `docs` and `vault` must be on a Windows drive or a `\\wsl.localhost\…` path for Command Centr in WSL mode: a POSIX-only path such as `/home/<user>/docs` counts as missing there, though the skill reads it.
- The Roots screen asks before removing a Root in Command Centr's own strip, not in Herdr's shipped confirm dialog: closed by Cancel or Escape, that dialog tells the mod nothing, so the keyboard did not come back.
- Moving a Root's Registers when its layout switches is not done: they stop showing until they are moved by hand.
- In a flat Root, two folders with one id of 1 to 3 digits and no `repo:` cannot be told apart by `--repo`: add `repo:` to their Registers' front matter.
- `migrate` leaves links into the moved folder from the rest of the vault as they are (R1), and its Items show as new once in Command Centr (R2). A copy interrupted in the middle of one file leaves that file different: the next `--write` exits 1 listing it, and the person deletes it from the target before running again.
