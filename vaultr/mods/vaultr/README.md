# Vaultr

A read-only reader for an Obsidian vault, as a Herdr mod. A folder tree and a name search on the left, the note on the right.

## Install

1. Copy `mods/vaultr/` to `~/.config/herdr-app/mods/vaultr/`.
2. Merge `keys.json` into `~/.config/herdr-app/keys.json`. It binds `ctrl-shift-y` to `mod.open:vaultr`, which opens Vaultr where its settings say (a dialog, a tab or a pane), and closes it or goes back again.
3. Run `herdr-app check ~/.config/herdr-app/mods/vaultr`.

For link clicks (below), use a layout of your own. Herdr gives shipped layouts no link handlers, so clone one in Settings > Layouts first.

## The vault folders

The first time it opens, Vaultr asks for the vault: type the path and press `enter`, or click Browse. The folder is kept in Herdr's shared state as `vaultr.vault`, so the dialog, tabs and panes all read the same vault.

"vaults" at the bottom right, or the `vaultr.vault` command, shows the vaults form. It lists the saved vaults: click one to read it, or its ✕ to drop it from the list (the folder is not touched). The path field adds another vault and switches to it. The list is kept in shared state as `vaultr.vaults`.

Each time the dialog closes, by its ✕, Escape or anything else, Vaultr adds 1 to the number in shared state `vaultr.closed`, so a mod that opened it can take the keyboard back.

`]` switches to the next saved vault and `[` to the one before, going round. The commands `vaultr.next` and `vaultr.prev` do the same for the copy that is showing, so a key in `keys.json` can switch without Vaultr having the keyboard, for example `"alt-v": "vaultr.next"`. Each vault opens on the note it last showed, with the folders it had open.

The folder must be inside your home folder. Herdr only lets a mod read files there, and Vaultr says so when the folder is outside it. In Herdr's WSL mode any folder on this computer reads: one outside your Windows home is read another way (see Herdr's WSL mode). Vaultr takes `.`, `..` and doubled slashes out of a typed path before it checks or saves it, and `..` never climbs above the drive or `/`: `C:\..\c` is saved as `C:/c`. A whole drive (`C:/`, `/mnt/c`) or `/` is never a vault, in any mode: Vaultr says "`<path>` is a whole drive. Pick a folder inside it." (or "the whole file system" for `/`) and saves nothing. In Herdr's WSL mode `/mnt`, which holds every drive, is refused the same way ("`/mnt` holds every drive. Pick a folder inside it."). Elsewhere `/mnt` is an ordinary folder. A drive saved as a vault before this shows the same line when it opens.

One copy can read a different vault through its props: `{ "vault": "<folder>", "note": "<path below the vault>" }`. `note` is optional. That copy stays on its vault, and `]` / `[` do nothing in it.

## Link clicks

Ctrl-click (Cmd-click on macOS) a path to a `.md` file in a Herdr terminal and it opens in Vaultr at that note, where Open as says (Settings): the dialog, the Vaultr Tab of the space you clicked in, or a Vaultr Pane beside the terminal you clicked in. `mod.json` declares the rule `{ "kind": "file", "pattern": "(?i)\\.md$" }`, and `link.js` answers the click.

- The first time Herdr sees the rule on a layout of your own, it adds `vaultr` to that layout's root `link_handlers`. Herdr tries the mods in that list in order. When another mod also takes `.md`, put `vaultr` first to have Vaultr open them, or remove it from the list to stop.
- A note inside a saved vault opens in that vault. With vaults inside each other, the deepest wins. The vault is that copy's own, also when it is the vault the other copies show: switching the vault in another copy does not move it. `]`, `[` or picking a vault in that copy go back to the shared one.
- Any other note opens as a **Temporary Vault**: the nearest folder above it that holds `.obsidian/`, up to your home folder, else the note's own folder. In WSL mode a note outside your home folders is searched up to the folder just below its drive (`C:/dev`) or, in WSL's own files, just below `/` (`/srv`). A drive or `/` is never a vault: a note directly in one, such as `C:/a.md`, opens in its own app with the toast "Opened outside Vaultr". The tree, search, links, images and backlinks work across it. It is not added to your vaults, and Vaultr remembers nothing about it (no last note, no open folders).
- The footer shows a "Temporary" chip after its name. Its tooltip says whether a `.obsidian/` folder chose it. Click it, or "vaults", and the vaults form opens with the folder filled in: `enter` or Add saves it, and the note stays on screen. `]`, `[` and picking a vault leave it.
- A Temporary Vault lists at most 5,000 files, and stops reading there, in WSL's own files too. Past that the chip reads "Temporary · first 5,000 files" and a strip says the list is cut. Links to notes left out may not open, and backlinks cover the listed notes only.
- `plan.md:40` opens at the heading at or before line 40 (frontmatter lines count), that heading even when an earlier one has the same text. A line above the first heading opens at the top, also in the note already shown. The column is ignored.
- A note in a folder Vaultr skips (a dot folder, `node_modules`) still shows, with the line "<name> is in a folder Vaultr does not list."
- A click reuses the Vaultr that Vaultr already opened there: the space's Vaultr Tab, or the tab's Vaultr Pane. It shows the clicked note instead of another opening, takes the keyboard, and `backspace` goes back to the note before. A note in another vault starts a new history. The copy takes its link through shared state `vaultr.goto`.
- With no Vaultr there yet, the tab opens in the space you clicked in, and the pane opens to the right of the pane you clicked in. `ctrl-shift-y` from it goes back to that tab or pane. When the pane cannot be split, a toast titled "Vaultr could not open a pane here" says why. When a settings move cannot open the dialog, a toast titled "Vaultr could not open the dialog" says why, and Vaultr stays where it was. When the old copy does not close after a settings move, a toast titled "Vaultr could not close the old copy" says why, and the new choice is kept.
- Herdr closes the dialog on a click outside it, so with Dialog chosen each click opens a new dialog. The reuse is for the tab and the pane.
- A path on another machine, or one that is not there: a toast, and nothing opens. A note outside the folder Vaultr may read (your home folder, in Windows mode): a toast that names that folder, and the note opens in its own app as before.
- Herdr turns forward-slash and relative paths into links. Backslash paths (`C:\x\plan.md`) and bare file names are not links. `./` and `../` in a path are followed, so `../vault/plan.md` opens in the saved vault `vault`.

## Where it opens

| How | Command |
|---|---|
| Where the settings say: a dialog, a tab or a pane | `mod.open {"name": "vaultr"}` (`ctrl-shift-y`) |
| A tab | `tab.new {"name": "Vault", "mod": "vaultr"}` |
| Beside the focused pane | `pane.split {"direction": "right", "mod": "vaultr"}` |

All three are in the palette as "Vaultr: Open", "Vaultr: Open in a tab" and "Vaultr: Open beside this pane". The last two open a copy Vaultr does not keep track of: the key never goes to it, `q` does not close it, and changing a setting in it moves nothing.

**The side panel.** Vaultr can also sit in a layout's side panel, next to Files and Changes. This takes a layout of your own (clone a shipped one first):

1. Add a block to the panel's stack: `{ "id": "vaultr", "type": "block", "content": { "mod": "vaultr" } }`.
2. Show it with two commands: `layout.select {"stack": "<the stack's id>", "child": "vaultr"}`, then `layout.show {"id": "<the panel's id>"}`.

A palette entry or a key runs one command, so the pair has to come from a mod. "Vaultr: Open in the side panel" sends `tabs-plus.vaultr`, which a tab bar mod named `tabs-plus` must handle by running those two commands. `vault.svg` in this folder is an icon for its button. The palette also has "Vaultr: Next vault" (`vaultr.next`), "Vaultr: Previous vault" (`vaultr.prev`), "Vaultr: Vaults" (`vaultr.vault`) and "Vaultr: Reload" (`vaultr.reload`), which act on the copy that is showing.

Narrower than 620px, the list and the note take turns: opening a note hides the list, and `b` or the ☰ button brings it back. To return to the note without choosing another, click "← Back to <note>" above the search box, or press `b` or `escape`.

The bar above the note holds, left to right: ☰ (show or hide the list), ← (back to the note you read before this one, like a browser's back button; `backspace` does the same), and breadcrumbs: the folders above the note, then its name. Click a folder in the breadcrumbs to see it open in the list.

Vaultr opens on the note it last showed in that vault, and remembers which folders were open.

## Settings

The gear at the right end of the footer, `,`, the Settings button in the vaults form, or "Vaultr: Settings" (`vaultr.settings`) open the settings panel over Vaultr. Like "Vaultr: Vaults", the command reaches only a Vaultr that is showing: Herdr cannot open a closed mod on its settings. `j`/`k` move, `space` or `enter` change the selected row, a click changes a row, `escape` or a click beside the panel closes it.

| Row | Values | What it does |
|---|---|---|
| Show key hints | On (default), Off | Off hides the footer's key legend. The vault text, the gear and `?` stay. |
| Open as | Dialog (default), Tab, Pane | Where `ctrl-shift-y`, "Vaultr: Open" and Ctrl-clicked notes (Link clicks) open Vaultr. `space` moves Dialog, Tab, Pane, Dialog. Click a word to pick it. |

Each place, for the key:

- **Dialog**: the key opens the dialog over the window, and again closes it.
- **Tab**: the key goes to the space's Vaultr Tab, making it the first time, and from it back to the tab you came from. Each space has its own Vaultr Tab.
- **Pane**: the key splits the focused pane with a Vaultr Pane at its right the first time, then moves the keyboard to it, and from it back to the pane you came from. Each tab has its own Vaultr Pane.

`q` closes the dialog, the Vaultr Tab or the Vaultr Pane, and gives the keyboard back to the tab or pane you came from. It does nothing in the vaults form, or in a copy opened from the palette's tab and pane entries or a layout block. `escape` in a tab or pane steps back (settings, search, the list of a narrow Vaultr) and never closes it.

Changing Open as while Vaultr shows in a dialog, its tab or its pane moves it at once, on the same note: the new place opens, then the old one closes. From a tab to a pane, the pane opens beside the pane you came from, in the tab you came from. When the new place cannot open, a toast titled by what failed says why, and Open as and Vaultr stay as they were. A copy opened from the palette's tab and pane entries, or a layout block, only saves the choice.

The settings are kept in Herdr's shared state, so every copy reads the same ones:

| Key | Holds |
|---|---|
| `vaultr.saved.settings` | the panel's rows, as JSON: `{"hints": true, "open-as": "dialog", ...}` |
| `vaultr.open-as` | `"dialog"`, `"tab"` or `"pane"`. Anything else is the dialog. |
| `vaultr.slots` | `{ "tab:<space>": { pane, tab }, "pane:<tab>": { pane, tab } }`: the Vaultr Tab of each space and Vaultr Pane of each tab. A copy writes its own entry when it starts, and drops it when it closes. |
| `vaultr.dialog` | `{ overlay, seen }` of the open dialog |
| `vaultr.back` | `{ space, tab, pane }`: the tab the key or a link click came from to the Vaultr Tab |
| `vaultr.pane-back` | the pane the key or a link click came from to the Vaultr Pane |

`vaultr.focus` gives the keyboard to the Vaultr whose pane is focused (any copy Vaultr does not keep track of takes it too).

## Keys

The keys work while Vaultr has the keyboard: click it, or move onto it with `pane.go`.

| Key | Action |
|---|---|
| `/` | put the cursor in the search box |
| `j` / `down`, `k` / `up` | move down / up the list |
| `g` / `home`, `shift-g` / `end` | go to the first / last row of the list |
| `ctrl-d` / `ctrl-u` | move half a page down / up the list |
| `enter` | open the selected note, or open and close the selected folder |
| `l` / `right`, `h` / `left` | open / close the selected folder |
| `}` / `{` | scroll to the next / previous heading |
| `backspace` | back to the note before |
| `]` / `[` | switch to the next / previous saved vault |
| `b` | show or hide the list |
| `?` | show or hide the list of every key |
| `o` | open the note in Obsidian |
| `ctrl-r` | read the vault again, also from the search box |
| `,` | open or close the settings |
| `q` | close the dialog, or the Vaultr Tab or Vaultr Pane. Nothing in the vaults form, or in a copy the palette or a layout block opened |
| `escape` | close the settings, leave the search box, clear the search, or hide the list of a narrow Vaultr, in that order |

In the search box, `down` and `up` move through the results and `enter` opens the selected one, or the first.

In the dialog, `escape` closes the dialog, unless the settings are open: then it closes the settings. Herdr handles it before the mod does otherwise. In a tab or pane it never closes Vaultr.

## What is drawn

- Markdown as Herdr's text view draws it: headings, lists, task lists, tables, quotes, code blocks with a language label, links.
- The properties block (frontmatter) as a box of plain lines above the note.
- `[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`, `[[#Heading]]` and `[text](Other note.md)` as links that open in Vaultr. A link to a file that is not a note opens in that file's own app.
- `![[image.png]]` and `![alt](image.png)` as the picture, at most 720px wide.
- `> [!note] Title` callouts as a quote with a bold first line. They have no icon or color, and do not fold.
- `==highlight==` as bold. `%%comments%%` are left out.
- Backlinks under the note, once the vault has been read.

A link finds its note the way Obsidian does: a path from the vault's root, then a path from the note's own folder, then the same name anywhere in the vault.

## What is not drawn

- Mermaid, Dataview and other plugin blocks show as code.
- `![[Note]]` shows a link to the note, not its text.
- Canvas files, PDFs and other attachments are not in the list. A link to one opens it in its own app.
- Images on the web (`![alt](https://…)`) are not fetched.
- Block links (`[[Note#^id]]`) open the note at its top.
- Tags are plain text. There is no tag list, graph or search inside notes.
- An animated GIF may show one frame. This has not been tested.

## Limits

- Read-only. Edit in Obsidian (`o`).
- The vault must be on this computer and inside your home folder. In WSL mode it can be any folder on this computer.
- Folders whose name starts with a dot, and `node_modules`, are skipped.
- In WSL mode, a note over 1 MiB in a vault in WSL's own files, or on a Windows drive outside your Windows home, does not open, and its links are missing from backlinks: Herdr's `readTextFile` reads at most 1 MiB.
- Search shows at most 200 notes.
- Backlinks need every note read once. Measured at about 18 ms a note, so a vault of 280 notes takes about 5 seconds. The note you opened shows first.
- The list draws every row of every open folder. It was tested with 280 notes.
- `]`, `[` and heading links put the heading at the top of the view. Near the end of a note there is not enough text below it, so it stops lower.
- Each image you view is copied to `~/.config/herdr-app/data/vaultr/<vault id>/`, because Herdr only draws images from its own folder. The copies are refreshed when the file changes and are never removed. Delete the folder to clear them.
- Image copies are kept for Temporary Vaults too.
- A Temporary Vault in your home folder's root is watched like a vault: on Linux the watch fails above 4096 folders and Vaultr stops following changes.
- Link clicks reach Vaultr only from terminals. Herdr's Files panel and other apps keep the system opener.
- Herdr closes a dialog when you click outside it, so a click in a terminal behind the dialog closes it and the next click opens a new one.
- On Linux, Herdr refuses to watch a vault with more than 4096 folders. Vaultr then stops following changes. Press `ctrl-r` to read the vault again.
- Only Windows has been tested, in Windows mode and WSL mode. The macOS and Linux paths (`cp`, `open`, `xdg-open`) have not been run.

## Herdr's WSL mode

When Herdr runs "This computer" inside WSL (Settings > Machines, `"wsl"` in `settings.json`), Vaultr runs Linux programs in that distro and still opens links in Windows:

- Images are copied with `sh` and `cp`, with the app's folder given as `/mnt/<drive>/...`.
- Web links, other files and Open in Obsidian go to `rundll32.exe`, with the vault path in Windows form: `/mnt/c/x` as `C:/x`, and a folder in WSL's own files as `//wsl.localhost/<distro>/...`.
- A vault on a Windows drive inside your Windows home (`C:/Users/<you>`), typed as `C:/x` or `/mnt/c/x`, is read in its `C:/x` form, the only form Herdr lets a mod read in WSL mode, and only there. It is watched as in Windows mode. A drive is `/mnt/` and a lowercase letter: `/mnt/D` is a folder in WSL's own files. Vaultr asks Windows for the home once (`cmd.exe /c echo %USERPROFILE%`) and keeps it. When that fails, it does not ask again until `ctrl-r` with a vault open, "Vaultr: Reload", or the next vault you add, or until the mod is changed or Herdr restarts.
- A vault on a Windows drive outside your Windows home, such as `C:/dev/notes` or `/mnt/c/dev/notes`, is read from the distro by its `/mnt/c/...` path, as a vault in WSL's own files is, and polled as below.
- A vault in WSL's own files, typed as `/home/<you>/x` or `//wsl.localhost/<distro>/home/<you>/x` (or `\\wsl.localhost\...`, `\\wsl$\...`), is read from the distro by its Linux path: `find` lists its files, Herdr's `readTextFile` reads a note, and `test -d` checks the folder when you add it. The vault list keeps the path as you typed it.
- Herdr does not report changes in WSL's own files. For such a vault, and a drive vault outside your Windows home, Vaultr runs `find` on it every 4 seconds while the window shows, and redraws only when a file was added, removed, or changed size or time. While the window is hidden no timer runs, and the vault is listed again when it shows. It does the same for any vault whose watch Herdr refuses.

## Files

- `main.js`: the view.
- `link.js`: the terminal link handler.
- `target.js`: which vault and note a clicked path names, and where a Temporary Vault is rooted.
- `md.js`: Obsidian markdown to what the text view draws.
- `vault.js`: which file a link names, and the list's rows.
- `system.js`: which program runs and which path form it gets, on each system and in WSL mode, how a vault is read, and when it is listed instead of watched.
- `platform.js`: runs what `system.js` decides: reading the vault, opening a URL, copying a file, listing a vault.
- `place.js`: where Vaultr opens for a choice: the copy it opened there before, or a new one.
- `openpane.js`: the Vaultr Pane: split, go to, go back, close. Copied from Brunr and changed.
- `kit/`: the settings panel (`shortcuts.js`), Open As with its launcher and moves (`open-as.js`), and the kit files they draw with. Copied from Brunr's kit: `shortcuts.js` adds the choice row, `open-as.js` holds one three-way value.
- `vault.svg`: an icon for a side panel button.

`md.js`, `vault.js`, `system.js`, `target.js`, `place.js`, `openpane.js`, `kit/open-as.js` and `kit/shortcuts.js` have tests: `sh vaultr/tests/run.sh` in the repo.
