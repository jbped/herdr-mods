# Vaultr

Read your Obsidian vault inside Herdr: the folder tree, name search, links that open in place, images and backlinks.

![Vaultr](preview.png)

## Features

- **Ctrl-click a .md path.** A markdown path an agent prints in a terminal opens in Vaultr at that note, at the heading for `plan.md:40`. A note outside your saved vaults opens with its folder, or its whole Obsidian vault, as a temporary vault you can add in one step.
- **Notes as Obsidian shows them.** Wikilinks, aliases, callouts, highlights, tables, task lists, code and the properties block all draw. The mod never writes to the vault.
- **Links open in place.** Click a wikilink or a link to another note and it opens here, at the heading when the link names one. Back returns to the note before.
- **Folder tree and search.** The vault's folders, with a search box that filters notes by name and path as you type. Breadcrumbs above the note show where it lives.
- **Several vaults.** Save more than one vault and switch between them with a key. Each one opens on the note you left it on.
- **Images.** Embedded and linked PNG, JPEG, GIF, WebP and SVG files draw in the note.
- **Backlinks.** Every note lists the notes that link to it.
- **Live.** A note redraws when Obsidian or an agent saves it, and new notes appear in the tree.
- **Four places.** Open it as a dialog over the window, as a tab, beside the pane you are working in, or in your layout's side panel. A narrow one shows the note alone.
- **Settings.** The gear or `,` chooses where `ctrl-shift-y` and Ctrl-clicked notes open Vaultr: a dialog, a tab in this space, or a pane beside your terminal. A second click reuses that tab or pane. Changing it moves an open Vaultr at once, on the same note.
- **Keyboard.** Every action has a key, and the dialog opens on the note you closed it on.
- **Open in Obsidian.** One key or click opens the note you are reading in Obsidian to edit it.

## Needs

- Herdr on Windows, macOS or Linux. Only Windows has been tested, in Windows mode and WSL mode.
- A vault inside your home folder. In Herdr's WSL mode, any folder on this computer, but not a whole drive, `/mnt` or `/`. Herdr does not let a mod read other files.
- It reads every note in the vault you are reading. It copies the images you view to `~/.config/herdr-app/data/vaultr/`, and runs `robocopy` (Windows) or `cp` (macOS, Linux, Herdr's WSL mode) to do it.
- It runs your system's opener (`rundll32.exe`, `open` or `xdg-open`) for web links, other files and Open in Obsidian. It uses no network itself.
- In Herdr's WSL mode, it runs `find` and `test` to read a vault in WSL's own files, or on a Windows drive outside your Windows home, and to see its changes. On the first vault it opens it runs `cmd.exe /c echo %USERPROFILE%` to find your Windows home.
- It binds `ctrl-shift-y`. Check that your `keys.json` does not already use it.
- It takes Ctrl-clicks on `.md` paths in terminals. Herdr's Files panel and other apps still open them in their own app.

## Install

Tell your agent:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/jbped/herdr-mods/tree/main/vaultr
```

Or by hand:

1. Copy `mods/vaultr/` to `~/.config/herdr-app/mods/`.
2. Merge `keys.json` into `~/.config/herdr-app/keys.json`. It binds `ctrl-shift-y`.
3. Run `herdr-app check ~/.config/herdr-app/mods/vaultr`.

Ctrl-clicks on `.md` paths need a layout of your own: on a shipped layout, clone it in Settings > Layouts first. Herdr then adds `vaultr` to the layout's `link_handlers` by itself. When another mod also takes `.md`, put `vaultr` first in that list to have Vaultr open them, or remove it to stop.

## Use

Press `ctrl-shift-y`. It opens a dialog until you choose a tab or a pane in the settings (the gear). The first time, type or browse to your vault folder. "vaults" at the bottom right adds more. Click a folder to open it, a note to read it and a link to follow it.

| Key | Action |
|---|---|
| `ctrl-shift-y` | open Vaultr where the settings say; again closes the dialog, or goes back from its tab or pane |
| `/` | search notes by name |
| `j` / `k`, `down` / `up` | move in the list |
| `enter` | open the note, or open and close the folder |
| `}` / `{` | next / previous heading |
| `backspace` | back to the note before |
| `]` / `[` | switch to the next / previous vault |
| `o` | open the note in Obsidian |
| `,` | settings |
| `q` | close Vaultr. Not in the vaults form, or in a copy opened from the palette's tab and pane entries or a layout block |

Every key, the settings, the tab and pane commands, link clicks, what is not drawn and the limits: [`mods/vaultr/README.md`](mods/vaultr/README.md).
