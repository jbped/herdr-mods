# Moddr reference

Moddr lists the folders in `~/.config/herdr-app/mods/` that Herdr did not ship, finds where each came from on GitHub, and compares each tracked one with its source.

## Terms

- **Source**: the GitHub folder a mod was installed from: owner, repo, branch (or the default branch) and the path of the mod's own folder.
- **Installed version**: the newest upstream commit, among the last 30 that touched the source, whose files equal the local files.
- **Update**: a commit that touched the source after the installed version.
- **Trusted repo**: a repo where a mod is tracked even when its files match no recent version. See Finding sources.

## Views

- **List**: a dialog, opened by `ctrl-shift-u`, the palette's "Moddr: Open" or the badge.
- **Badge**: a block in your layout, `{ "mod": "moddr", "props": { "badge": true } }`, 48px wide fits. A box icon in `muted`, or in `done` with the number of mods with updates. A spinner while a refresh, an update, a restore or Update all runs. The tooltip names the mods with updates, or the last error. During an update or restore it says what it is doing: "Moddr is updating dockr · Writing main.js (3 of 6)", "Moddr is restoring dockr · …", or "Moddr will update dockr after the check". During Update all: "Moddr is updating 2 of 5 mods · gitr · Writing main.js (3 of 6)". A click opens the list. `"bare": true` drops its background and top border. With the badge in the layout, updates, restores and Update all run in the badge (see Updating).

## States

Mods are listed in sections: Updates, Needs a look (edited here, unknown version, error, not checked), Up to date, Not tracked. Each row shows the name and, outside Up to date and Not tracked, its status. `]` groups them by source repo instead (`[` goes back), A to Z, then "No source", and every row shows its status:

| Status | Meaning |
|---|---|
| no source | not tracked. The details say whether Moddr looked, what it found, or that you stopped tracking it |
| not checked | tracked, never checked |
| checking… | a check of this mod is running |
| up to date | the local files equal the newest upstream version |
| N updates | N commits touched the source after the installed version. "30+" when the installed version is older than the last 30 |
| edited here | no updates, and local files differ from the installed version |
| unknown version | the local files match none of the newest 11 versions, and no installed version is saved |
| error | the last check failed. The message is under the row |

The open row shows the new commits, the files you changed, and at most two buttons: Update for a mod that is only behind ("Update with an agent" on Moddr's own row), Discuss drift for an edited or unknown one, Set source for an untracked one. The repo and versions are at the right. Every other action is a key, listed under `?`.

## Keys

| Key | Action |
|---|---|
| `j` / `down`, `k` / `up` | move |
| `g` / `home`, `G` / `end` | first / last |
| `ctrl-d` / `ctrl-u` | move 6 |
| `ctrl-r` | refresh: look for sources not looked for this week, then check every tracked mod |
| `f` | refresh, looking again for every untracked mod's source |
| `]` / `[` | group by source repo or by state (the default), remembered for next time |
| `o` | open the selected mod's source folder on GitHub in the browser (or the folder Moddr offered). Clicking the repo at the right of the open row does the same |
| `enter` | check the selected mod |
| `s` | set or change the selected mod's source |
| `m` | save the newest upstream version as installed (unknown version only) |
| `u` | update the selected mod (updates, edited here or unknown version). `y` or `enter` confirms, any other key cancels. On Moddr's own row an agent does it (see Moddr updates itself through an agent), and while that is pending `u` goes to its space |
| `U` | update every mod in Updates that has no local changes, Moddr itself excepted. One question names the mods it updates and the ones it leaves. Also "Update all" in the Updates heading, with two or more |
| `a` | open a drift space for the selected mod |
| `z` | restore the selected mod's newest backup. `y` or `enter` confirms. On Moddr's own row an agent does it, and while that is pending `z` goes to its space |
| `x` | stop tracking the selected mod. Moddr stops looking for its source until you set one |
| `?` | every key |
| `q` / `escape` | close. In the source box, `escape` cancels and `enter` saves |

While an update or a restore is waiting or running, `u`, `U`, `z`, `a`, `ctrl-r`, `f`, `enter`, `m` and `x` do nothing, and their buttons and Refresh are grey.

## When it refreshes

- The badge looks 30 seconds after Herdr starts and then every 10 minutes. It refreshes when the last refresh is older than `every_hours`.
- The list refreshes when it opens and one is due.
- `ctrl-r` and `f` refresh at once.
- One copy refreshes at a time. Another copy that wants to meanwhile skips, and the list shows "checking in the background…" and loads the results when it ends.
- No refresh starts while an update or restore is waiting or running. An update asked for during a refresh waits for it ("Waiting for the check to finish").
- A copy that is closed or reloaded mid-refresh stops refreshing. Its mark stops counting 35 seconds after its last beat (every 10 seconds), so it never holds the others or leaves the spinner on.
- Each GitHub request has 30 seconds and `git hash-object` 30 seconds. One that does not answer ends that mod's check with an error.
- After a refresh GitHub cut short, the next one is due after an hour.

## Finding sources

A refresh looks for each untracked mod not looked for in the last 7 days (`f`: all of them). It tries, in order:

1. Repos linked from any mod's `README.md`, repos of tracked mods, and `repos` from `moddr.json`. These are trusted.
2. With `search` on, for each mod still not found: trusted repos found during this refresh, then the top 3 repos GitHub's search returns for `<name> in:name,description,readme topic:herdr-mod`.
3. Once more, the trusted repos, for mods looked up before a repo became trusted.

In each repo, a folder named like the mod with a `main.js` in it is a match: `mods/<name>/` first, then the shallowest. The repo's default branch is used.

- The files match a version: the mod is tracked, and the repo becomes trusted.
- The files match no version and the repo is trusted: the mod is tracked with an unknown version.
- The files match no version and the repo came from search: the folder is offered, not tracked. `s` fills it in.

## Sources by hand

The source box takes `https://github.com/<owner>/<repo>/tree/<branch>/<folder>`, `https://github.com/<owner>/<repo>` or `<owner>/<repo>/<folder>`. The folder may be the mod's own or a share folder holding it at `mods/<name>/`. Moddr checks that `main.js` is there before it saves. A branch name with a `/` in it is not supported. The box is filled with the current source, else the folder Moddr offered, else the first GitHub link in the mod's README.

## How a check works

1. `git hash-object --no-filters` hashes every local file, as git would for a commit. `jsconfig.json`, `*.d.ts`, dot files and `node_modules` are skipped: Herdr writes the first two into every mod folder.
2. GitHub lists the last 30 commits that touched the source folder, and the file tree at the newest one. Equal hashes mean up to date, and the newest commit is saved as installed.
3. Otherwise, with no installed version saved, the trees of the next 10 commits are tried, newest first. The first match is saved as installed. That search is not repeated until the local files or the newest commit change.
4. The commits newer than the installed version are the updates. The installed version's tree gives the locally edited files.

A current mod takes 2 requests, one behind or edited 3, an unknown one 12 the first time and 2 after. Finding sources takes 1 request per repo, 1 per search, and a check per folder found.

Each update is notified once: a refresh that finds a newer upstream commit than the last one notified posts a toast naming the mods. Clicking it opens the list.

Reinstalling a mod needs no step in Moddr: the next check finds the new files' version.

## Updating

`u`, or the Update button, asks first. The question says how many of your changed files it replaces. Then:

1. `git clone --depth 1 --filter=blob:none --no-checkout` downloads the source's branch into `data/moddr/staging/<name>/`, a sparse checkout takes only the mod's folder, and `core.autocrlf=false` keeps the files byte for byte.
2. The mod's folder is copied to `data/moddr/backups/<name>/<time>-<installed sha>/`. The newest 3 backups of each mod are kept.
3. Only files that differ are written, one at a time with 1.5 seconds between: other files first, then `.js` modules, then `mod.json`, then `main.js`. Files gone upstream are removed. Herdr reloads the mod on every write, and a burst of writes has crashed it.
4. The mod is checked again. It should read "up to date".

Every program an update runs has a deadline 10 seconds past Herdr's own timeout: git 190 seconds, a copy 30 seconds. Past it the step fails on the mod's row ("Checking out the source failed: git did not answer in 190 s"), and Update all moves to the next mod.

Herdr ends a closed copy's work, so where an update runs decides whether it survives closing the list:

- **With the badge in the layout**, the list hands the update to the badge, which stays alive while the list opens and closes. The row reads "Updating · Writing main.js (3 of 6) · you can close this list". Close the list at any time: the update finishes, the mod is checked again, and, when the list is closed, a toast says "dockr updated" (or "dockr was not updated" with the error). Click it to open the list. The next list shows the result. Reloading Moddr, switching to a layout without the badge or quitting Herdr still stops it, and the next list says "The update stopped: Moddr restarted before it finished", with whether files were already replaced. Stopped work is never started again by itself.
- **Update all** runs the same way. With the badge, the banner reads "Updating 2 of 5 · gitr · Writing main.js (3 of 6) · you can close this list", and when the list is closed at the end a toast says "5 mods updated" with their names, or "Updated 3 of 5 mods" with each failure. The next list shows the finished banner until ✕ or a close. A stop names the mod in hand ("Moddr restarted before it finished") and the ones not started.
- **Without the badge**, the list runs the update or Update all. Closing the list stops it. The next time the list opens, the mod's row says the update stopped and whether some files were already replaced, and after Update all the banner names the mod in hand and the ones not started. Leave the list open until it finishes.

One update, restore or Update all runs at a time. The list asks through the shared value `moddr.work`, and the badge takes the request within a second. A badge that does not answer in 5 seconds (it went away without closing) leaves the update to the list. If the list closes first, a request no badge answered in 3 seconds, or whose badge stopped beating, reads as stopped because the list closed, and other updates can go at once. With two badges in the layout, the first to take it runs it and both show the spinner.

Text files are written by Moddr. Other files (images, fonts, extensionless files) are copied with `cmd /c copy` on Windows and `cp` elsewhere (Herdr's WSL mode included, with `/mnt/<drive>/` paths), because Herdr's `fs.writeFile` writes nothing for binary data.

Moddr cannot write its own folder: the first write would reload it mid-update. It updates itself through an agent instead (below). Update all leaves it out and says so: "Leaves moddr: it updates through an agent. u on its row starts it."

An update does not change your `keys.json` or layout. When a mod's install steps change, read its page.

## Restoring

`z` puts the newest backup back with the same one-file-at-a-time writes. The files there now are backed up first (`<time>-before-restore`), so `z` again undoes a restore. A restore runs where an update would: in the badge when there is one, with the toast "dockr restored", else in the list.

## Moddr updates itself through an agent

`u` (or "Update with an agent") on Moddr's own row asks: "Update Moddr with an agent? Your agent opens in a new space and copies the new files in one at a time. Moddr reloads as they land." `y` or `enter` goes. `z` on its row asks the same for its newest backup: "Put back the backup from Nov 23, 19:19 with an agent?…".

1. The list prepares everything, with a spinner on the row: "Finding an agent" (the first installed agent from Herdr's agent list, on this computer only), "Downloading the source" (an update only, into `data/moddr/self/source/`), "Writing the brief", "Opening the space". With no agent installed it says "No agent is installed on this computer. Install one from Herdr's + menu first". Closing the list before the space opens stops it: "Moddr was closed before the update space was ready. u starts again." When your files already match, the row says "Your files already match <sha7>." and the version is saved at once.
2. It writes `data/moddr/self/BRIEF.md`: back up the live folder first (`<time>-self-<sha7 of your version>`, or `<time>-before-restore`, so `z` lists it; Moddr first removes its oldest backups so 3 are kept with it), copy the listed files in one at a time, 2 s apart, `main.js` last, never in bulk, remove the listed files, run `herdr-app check` and `herdr-app status` in the form for WSL or Windows mode, and put the backup back if the check fails. It saves the pending change on Moddr's entry in `moddr.json` (`self`), then opens a "moddr update" (or "moddr restore") space in that folder with your agent and the task "Read BRIEF.md in this folder…". The agent goes ahead without asking. The list closes.
3. While it is pending, Moddr's row says "An agent is updating Moddr in the 'moddr update' space." with " · working" or " · needs you" from the agent's status, and an outlined "Go to the space" button. `u` and `z` on its row go to the space. Other mods' Update, Update all and Restore wait, with "Moddr is updating itself. Other updates wait until it is done." under their buttons, because Moddr's reload would stop them. Refresh still works. The badge spins, with the tooltip "An agent is updating Moddr".
4. Herdr reloads Moddr as each file lands. The first copy to load and find its files equal to the source records it: the update's commit as installed (a restore clears it, and the check finds the version from the files), the toast "Moddr updated" / "Now at <sha7>. The agent's herdr-app check is in the 'moddr update' space." (or "Moddr restored" / "From the backup of Nov 23, 19:19. The agent's herdr-app check is in the 'moddr restore' space."), the staged `data/moddr/self/source/` deleted, and Moddr checked again. Done means the files match: the agent still runs its check after that, and puts the backup back if it fails, so read its result in its space. `BRIEF.md` stays until the next update or restore clears the folder. The badge looks every 10 seconds while the space is open, in case the last change was a removal that did not reload it.
5. When the space is closed without a match, or a day passes, the row says "The update did not finish: its space was closed." (or "…: it did not finish in a day."), then "Your files were not changed." or "Some files were already replaced. z puts the backup back." The Update button returns, and `u` starts again.

Moddr sees only the agent's status, not its steps, and trusts only the files: a wrong or partial copy never reads as done.

## Discussing drift

`a`, or Discuss drift, on a tracked mod that is not up to date:

1. Finds an agent: the first installed one in Herdr's agent list (most used first), on the focused space's machine when that machine can see this computer's files (WSL on Windows), else on this computer. In Herdr's WSL mode this computer is the distro, so the space folder and the paths in `BRIEF.md` are `/mnt/<drive>/` paths. An agent in Linux on Windows (WSL mode, or the WSL machine) is told to run `herdr-app.exe check '<C:\...\mods\name>'` and `herdr-app.exe status`, because Herdr is a Windows program.
2. Prepares `data/moddr/drift/<name>/`: `local/` (a copy of your files), `upstream/` (the source's newest files), `drift.diff` (`git diff --no-index local upstream`) and `BRIEF.md` (the source, versions, commits, edited files, the live folder, a fresh backup, and the safe way to write into a live mod).
3. Opens a space named "<name> drift" there, with the agent asked to read `BRIEF.md`, explain the drift and recommend what to do, and not to change the live folder until you say so.

The list closes when the space opens. Each `a` starts the folder afresh.

## Signing in

GitHub requests use the first of:

1. `token` in `moddr.json`.
2. The token `gh auth token --hostname github.com` prints, when the GitHub CLI is installed and signed in where Herdr runs. The list asks each time it opens, the badge before its first refresh. The token is kept in memory only.
3. Nothing: unsigned requests, 60 an hour (10 searches a minute), public repos only.

The list's footer ends with which one is in use. On Windows, gh must be installed on Windows itself: a gh inside WSL is not seen. In Herdr's WSL mode (Settings > Machines, This computer in a WSL distro) it is the other way round: gh and git are the distro's.

## moddr.json

`~/.config/herdr-app/moddr.json`, written by Moddr. The settings are added by hand:

```json
{
  "every_hours": 6,
  "search": true,
  "repos": ["jbped/herdr-mods"],
  "token": "github_pat_...",
  "lastRun": { "at": 1763550000000, "error": null },
  "mods": {
    "notifyr": {
      "source": { "owner": "jbped", "repo": "herdr-mods", "ref": null, "path": "notifyr/mods/notifyr" },
      "installed": "3ca957c32b5f48552d8f7870a8c9274b78bfeb30",
      "found": true,
      "notified": "add86772c617d859ce899a9aab9cda33cd7897b0",
      "check": { "at": 1763550000000, "latest": { "sha": "…", "message": "…", "date": "…" }, "behind": [], "more": false, "edited": [], "fp": "1a2b3c4d", "error": null }
    },
    "artifacts": { "discovered": 1763550000000, "candidate": { "owner": "…", "repo": "…", "ref": null, "path": "artifacts" } },
    "old-thing": { "ignored": true }
  }
}
```

| Setting | Default | Meaning |
|---|---|---|
| `every_hours` | `6` | hours between automatic refreshes, at least 1. `0` refreshes only when you press `ctrl-r` or `f` |
| `search` | `true` | look for sources in GitHub's `herdr-mod` repos. `false` uses only the README links, tracked repos and `repos` |
| `repos` | `[]` | repos to look in first, trusted, as `owner/repo` or a GitHub URL |
| `token` | none | a GitHub token. It wins over gh's. A fine-grained token with no permissions is enough for public repos. It is kept here as plain text: prefer gh, which keeps its token in the system's keyring |

A write that finds the file changed by another copy reads it again and keeps that copy's other mods.

## Limits

- GitHub.com only. Private repos need gh or a token with access to them.
- 30 commits are read per source. Older updates show as "30+".
- A repo too big for GitHub to list in one tree answer cannot be searched or checked.
- A found source follows the repo's default branch. Set the source by hand to follow another branch.
- Background checks run only while the badge is in the shown layout, or the list is open.
- Updates take the branch's newest commit, the same one the check compared with.
- An update needs `git` with partial clone and sparse checkout (git 2.27 or newer).
