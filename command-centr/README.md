# Command Centr

See the open questions, risks and decisions your agents logged for a ticket, and the note behind each, from the `decisions.md` files in your Obsidian vault.

![Command Centr](preview.png)

## Features

- **This ticket.** Opens on the ticket the focused space is working on, found from its branch, its folder or its panes' folders, and lists every Item in that ticket's `decisions.md`, grouped by type with questions and risks first and the cursor on the first open question. When an agent adds or changes a row, the list shows it without a reload.
- **Evidence.** The selected Item's Evidence shows on the right: the section of the note it links to, rendered as Markdown. `o` opens that note in Vaultr, or a web link in your browser. A missing note or heading is named, never hidden.
- **Settle and reopen.** `s`, the Settle button or the row menu marks an open Item settled, or a settled one open again, with today's date. Only that row changes. If an agent changed the file since Command Centr read it, nothing is saved, the agent's change is kept, and a banner asks you to press `s` again.
- **New Items.** `n` adds a question, risk, option, decision or finding to the selected Item's Register with the next free Code: pick the type, write the sentence, and keep or change the Evidence. The row goes at the end of the table, and nothing else in the file changes.
- **Supersede.** `x`, the Supersede button or the row menu marks an Item `superseded by` another of its type, or by a new Item you write in the same step.
- **Talk.** `t`, the Talk button or the row menu sends an agent one line about the Item: its Code, the path to its `decisions.md` and what you type, never the row itself. It goes to the agent in the ticket's space unless you pick another with `tab`. With no agent running, nothing starts.
- **All tickets.** When the space names no ticket, or after `a`, it lists every ticket that still has an open Item, newest ticket first.
- **Unseen.** A dot marks every Item that is new or changed since you last selected it. The header counts the open Items and the open questions and risks among them that are unseen: "5 open · 2 Q/R unseen". The selected Item shows what changed, old and new. `u` lists only unseen Items, `m` marks the selected one seen and `M` every one shown. The first run marks nothing, a `decisions.md` that appears after that shows all its Items as new, and your own settle, add and supersede are never marked.
- **Search and filters.** `/` lists only the Items whose Code, sentence or Evidence link holds every word you type, and Enter goes to the first. `f` shows all, open, settled or superseded Items, and `u` only unseen ones. `shift-q`, `shift-r`, `shift-o`, `shift-d` and `shift-f` hide or show a type. Escape clears the search, then puts the filters back to the scope's default.
- **Nothing hidden.** A row it cannot read is shown dimmed with the reason, such as "can't read: status 'pending'".
- **Three places.** Open it as a dialog over the window, as a tab, or beside the pane you are working in. In a narrow pane the list and the Evidence take turns.
- **Agent skill.** A `decision` skill tells your agents how to log an Item to a ticket's Register and how to fill a new Register from the ticket's plans, specs and findings. With your Roots added in Command Centr's Roots screen (`,`), it logs to a home repo's docs folder, the one whose repo the agent works in, and Command Centr opens on the focused space's home, with `2` listing every home's Registers beside the vault's. `o` opens a home's notes in Vaultr on that home's folder, and an edit to `roots.json` shows without a reload. `migrate` moves a ticket's folder from the vault to a home, after a dry run and a byte-for-byte check.

## Needs

- Herdr on Windows, macOS or Linux. Only Windows has been tested.
- An Obsidian vault inside your home folder (in Herdr's WSL mode, your Windows home), with Registers in the `decision` skill's format at `<repo>/<ticket-id>-<slug>/decisions.md`. The ticket id is 1 to 6 digits, such as a work item or GitHub issue number.
- It reads every `decisions.md` in a ticket folder of the vault (and of each Root `roots.json` lists), watches `roots.json` through Herdr's app folder, and the notes their Evidence links to when you select an Item. It writes only when you settle, reopen, add or supersede an Item: that row of that `decisions.md`, and for a new Item one row added after the table. The Roots screen writes `~/.config/herdr-app/roots.json` when you change a Root there, keeping every key it does not know, and runs `git rev-parse` on a repo folder you add. It keeps what you have seen in the mod's own storage, inside Herdr. When you talk to an agent, it types one line into that agent's terminal with `hc send`. It uses no network.
- `o` opens notes in the Vaultr mod, when it is installed. On a web link it runs the system's opener (`rundll32.exe`, `open` or `xdg-open`).
- It uses Vaultr's vault when Vaultr is set up, else you add your docs folder in the Roots screen (`,`). The vault alone is all it needs. To keep some tickets' Registers in home repos instead, add each home repo's docs folder and the repos it covers in the Roots screen, which writes `~/.config/herdr-app/roots.json` with the vault as the fallback. Command Centr then lists every Root's Registers.
- It binds `ctrl-shift-s`. Check that your `keys.json` does not already use it.
- The `decision` skill needs Node and a clone of this repo, and writes only `decisions.md` files in the vault or the Roots `roots.json` lists, except `migrate`, which copies a ticket folder into a Home root and, on your go, deletes the vault's copy. Under WSL it asks `cmd.exe` for your Windows home to find `roots.json`.

## Install

Tell your agent:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/jbped/herdr-mods/tree/main/command-centr
```

Or by hand:

1. Copy `mods/command-centr/` to `~/.config/herdr-app/mods/`.
2. Merge `keys.json` into `~/.config/herdr-app/keys.json`. It binds `ctrl-shift-s`.
3. Optional: for Claude Code, link the skill with `ln -s <clone>/command-centr/skill ~/.claude/skills/decision`.
4. Run `herdr-app check ~/.config/herdr-app/mods/command-centr`.

## Use

Press `ctrl-shift-s`. Without a vault, press `,`, then `n`, and pick the docs folder your decisions live in. Click a row to select it and read its Evidence, right-click it for its menu, click a ticket heading to fold it, and a header chip to change the scope or a filter. Every hint in the footer can be clicked and does what its key does. `?` lists every key.

| Key | Action |
|---|---|
| `ctrl-shift-s` | open the dialog, or close it |
| `j` / `k`, `down` / `up` | move |
| `/` | search (Enter: first match, Escape: clear, then back to the list) |
| `[` / `]` | previous / next ticket |
| `enter` / `tab` | read the Evidence (`j` / `k` and `space` scroll it, `tab` returns) |
| `s` | settle an open Item, reopen a settled one |
| `n` | new Item |
| `x` | supersede the Item |
| `t` | talk to an agent about the Item (`tab` picks the agent) |
| `o` | open the Evidence in Vaultr or the browser |
| `1` / `2` | the focused space's Root / every Root (with a `roots.json` of two or more) |
| `a` | this ticket / all tickets |
| `f` | all, open, settled, superseded |
| `u` | only unseen Items |
| `m` / `M` | mark the Item / every shown Item seen |
| `shift-q` `r` `o` `d` `f` | hide or show a type |
| `,` | the Roots screen: add, rename or remove Roots, pick the fallback, add a home's repos |
| `?` | every key |
| `escape` | close the menu or ask, leave the Evidence, clear the search, reset the filters, then close |

Every key, the tab and pane commands, how a ticket is found, how Evidence links resolve, `roots.json` and the Roots screen, the agent skill's command and the limits: [`mods/command-centr/README.md`](mods/command-centr/README.md).
