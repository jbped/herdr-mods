# wayfindr

Your Boards (kanban) and Pull Requests from GitHub and Azure DevOps, in a full-window dialog, a tab or a pane. Start a space from a Ticket, or a review from a Pull Request. Work in progress: GitHub Projects boards and Azure DevOps team boards, with Ticket detail, work today. Pull Requests, Launch and Review are still to come.

## Install

1. Copy `mods/wayfindr/` to `~/.config/herdr-app/mods/` and run `herdr-app check ~/.config/herdr-app/mods/wayfindr`.
2. Merge this share's `keys.json` into `~/.config/herdr-app/keys.json`: it binds `ctrl-shift-j` to `mod.open:wayfindr` (open Wayfindr) and, in a `mod:wayfindr` section, to `wayfindr.close` (close the dialog, or go back from the tab or pane, while Wayfindr holds the keyboard). Pick another key if that one is taken, in both places.
3. Optional, the keeper: in a layout of your own (a clone of `main`, not a shipped one), add a hidden Wayfindr block anywhere, for example to the `work-body` row:

   ```json
   { "id": "wayfindr", "type": "block", "content": { "mod": "wayfindr" }, "hidden": true }
   ```

   Leave it hidden. It does the model work while Wayfindr is closed (How it opens, below). Without it, Tasks, the agents' reports, handoff rewrites, Board alignment and background checks run only while Wayfindr is open; the CLI's requests wait in the inbox until then.
4. Optional: the `tabs-plus` share from this repo shows a Wayfindr button in the tab bar when Wayfindr is installed.
5. Create `~/.config/herdr-app/data/wayfindr.json` (below).
6. Sign in where the runner runs commands: `gh auth login`, the per-Profile `az login` that Wayfindr shows (below), or export the token variable for a PAT or ClickUp Account.

## Use

`ctrl-shift-j`, the tab bar's Wayfindr button (tabs-plus) or the palette's `Wayfindr: Open` opens Wayfindr as a full-window dialog, its own tab or a pane in the current tab, as Settings' Window section says (How it opens, below). Palette: `Wayfindr: Open`, `Wayfindr: Close`, `Wayfindr: Switch Profile`, `Wayfindr: Refresh`. With two or more Profiles, the header shows a switcher for them. Wayfindr shows one Profile at a time, and switching saves it as `activeProfile` in `wayfindr.json` (rewritten as formatted JSON), so it holds across restarts. Going to a space from Wayfindr (`o`, a Launch or Review that opens one, `d`, `t`) closes the dialog and leaves a tab or pane open. Wayfindr remembers its view (Board, Tasks, Pull Requests or Settings), Board and Mine choice in every space and across restarts. Click a card to open its detail panel on the right (fields, description, linked Pull Requests, comments). Azure images in the text and attached images show in the panel. Wayfindr saves them through az into `data/wayfindr-images/` in the herdr-app folder, and deletes ones saved over 30 days ago (a Ticket shown again saves them again). Click another card to switch it, or the Board outside the cards to close it. Keys are below, under Keys.

### Background checks

Every `minutes` (default 5), the copy doing the model work (How it opens, below) refreshes the Profile's Pull Requests and followed Boards: the open Wayfindr, else the keeper block while Wayfindr is closed. Without a keeper there are no checks while Wayfindr is closed. It posts a toast for each Pull Request that newly asks for your review and each Ticket newly assigned to you, up to five of each, plus one toast counting the rest. Clicking a toast opens Wayfindr, and if you open it within two minutes it lands on the Pull Requests view or the Board the toast came from. There is no toast for your own Pull Requests or for items on screen at that moment. An Account that needs a sign-in gets one toast per session. The first check after a start compares with the last saved data, so items that arrived while Herdr was closed are announced once. Settings has a "Background checks" tick per Profile. `minutes` is set in the file.

## How it opens

Each copy of Wayfindr has one role, fixed when it starts from its props (`open.js`):

- **Launcher.** `ctrl-shift-j` (`mod.open:wayfindr`) opens a tiny overlay copy. It opens Wayfindr as Settings say, then closes, as Brunr's key does (`kit/open-as.js`, `openpane.js`, copied from Brunr). With "as a pane" on and no dialog open, it splits the focused pane the first time, goes to Wayfindr's pane, or goes back from it. Otherwise an open dialog closes; with "as a tab" on it goes to Wayfindr's tab (making it the first time) or back from it; else it opens the dialog.
- **Dialog.** An overlay over the whole window, with Wayfindr in a centered box 96% wide (at most 1800 px) and 92% high. A click beside the box closes it. `f` fills the window and is remembered as "Open the dialog in full screen" (`wayfindr.full` in Herdr's shared state). `shift-f` moves it to a pane. `esc` and `q` at the top, the header's close button and `wayfindr.close` close it.
- **Tab** and **Pane.** Wayfindr fills the tab or the pane. `ctrl-x`, `q` at the top and the header's close button close it; `esc` at the top does nothing there. `shift-f` moves a pane back to the dialog. Wayfindr's tab is found by its name, "Wayfindr" (Wayfindr's copy of the kit takes a tab name; a renamed tab is not found, and its own `ctrl-x` closes it). A pane can't be named when it is split, so in pane mode a tab that also holds a PR Review or diff pane may have the key focus that pane; closing always closes the copy's own pane.
- **Review** and **Diff.** The PR Review pane and a Task's diff pane, unchanged (Launch and Review, Tasks).
- **Keeper.** A copy with no props: the optional hidden `wayfindr` layout block. It takes no keyboard, and where a layout shows it, it draws one dim line. It does the model work while no dialog, tab or pane holds the lease. Herdr loads a hidden block only once it has been shown, so the key (and tabs-plus at start) shows and hides the block once when no keeper is registered in `wayfindr.copies`; the keeper renews its entry every 10 s.

The model work is the 2 s Task pass (derive, the CLI inbox, Board alignment and the PR phase, handoff rewrites), notifications and background checks, and the polling of the shown Board or Pull Requests after the first refresh. It runs in exactly one copy, chosen by a lease in Herdr's shared state, `wayfindr.lease` = `{ copy, at }`:

- A dialog, tab or pane takes the lease when it opens and renews it every 2 s. The lease is fresh for 6 s after its last renewal.
- The keeper works only while the lease is stale or absent. When a dialog, tab or pane closes, it clears its own lease, so the keeper takes over on its next 2 s pass.
- With two open at once (a tab and a dialog), the newest holds the lease. The other reads the Task files again every 2 s and shows them; it hands nothing to the holder. When the holder closes, the other takes the lease.
- A copy that takes the work first reads the Task files and the Board and Pull Request cache again from disk (the keeper reloads everything), so it never writes from stale memory. Writes stay compare-and-swap as before. Your own actions (a gate, a kickback, a move) write from whichever copy you use.
- Review and diff panes never take the lease.

A toast's click runs `mod.open` and lands on the toast's view (`wayfindr.pendingView` in shared state, for two minutes).

## Keys

The keys follow CodeyPacker's mods (`run`, `jump`, `branch`) and Dockr, so they are the same letters you use there. The letter keys are off until you tick **Vim keys** in Settings (`"vimKeys": true` at the top of `wayfindr.json`, default false). Off, only arrows, `home`/`end`, `enter`, `esc`, `shift-left`/`shift-right`, `ctrl-n`/`ctrl-p` and the overlay's `v`/`p`/`f` work, Pull Request rows have no letters, and the legend lists the arrow keys. The table below applies with it on. `ctrl-shift-j`, the accent border and the legend work either way. `ctrl-shift-j` opens Wayfindr and gives it the keyboard; pressed again it closes the dialog, or goes back from the tab or pane to where you came from. `f`, `shift-f`, `ctrl-x` and `esc` at the top work with Vim keys off too (How it opens, below). While Wayfindr holds the keyboard its border is the accent color, every Pull Request row has a letter, and a legend at the bottom shows the few keys that apply now. `?` lists every key that works now. A click outside Wayfindr hands the keyboard back. In a text box letters type: `esc` leaves the box and keeps a comment draft (a title edit is cancelled), `ctrl-enter` saves it.

| Key | Action |
|---|---|
| `j` / `k`, `down` / `up`, `ctrl-n` / `ctrl-p` | move |
| `g` / `G` (`home` / `end`) | first / last |
| `enter` | open |
| `r` | refresh (the view, or refetch the open Pull Request) |
| `q` | close this layer; at the top, close the dialog, tab or pane |
| `esc` | as `q`, and leaves a text box; at the top it closes the dialog and does nothing in a tab or pane |
| `f` | the dialog: fill the window, or the centered box again (in the Pull Request overlay, and in the Tasks view with Vim keys on, `f` keeps its own meaning) |
| `shift-f` | the dialog moves to a pane in the current tab; a pane moves back to the dialog |
| `ctrl-x` | close the tab or pane and go back to where you came from |
| `?` | every key that works now |
| `tab` | the next view: Board, Tasks, Pull Requests, then Board again |
| `P` | the next Profile (the legend names it; absent with one Profile) |
| `,` | Settings (`q` or `esc` returns to the view) |
| `o` / `y` | open the selected card or Pull Request in the browser / copy its URL |
| `a` / `b` | a Task at a gate: advance it / kick it back to Build with text |
| `d` / `t` / `v` | a Task in Test or Review: its diff pane / a Tourist tour (also in PR) / the review board |
| `m` | the Task panel: ask to move the Task's card (its pending move, or the move when the Board is behind) |
| `y` / `n` | answer the confirm shown under the header (a card move, or Done's questions) |

- **Board:** `h` / `l` (and `left` / `right`) previous and next Column with cards, `j` / `k` the card in the Column, `H` / `L` (and `shift-left` / `shift-right`) move the card one Column, `s` Launch, `enter` opens the detail panel, which then follows the cursor.
- **Detail panel:** the Board's keys, plus `c` the comment box, `e` edit the title, `m` the Move to list (`j` / `k`, `enter` moves there, `q` closes it). With the Launch card open: `j` / `k` (and `up` / `down`) move the row cursor over its repos, `space` or `x` ticks or unticks the repo under it, `enter` launches, `q` closes Add repo's list, then the card; on a Done Task Launch asks first, `y` launches, `n` or `q` cancels. `space` works with Vim keys off too. When the Ticket has a Task, `o` goes to its space instead of the browser, and at a gate `a` advances the Task and `b` opens the kickback box.
- **Tasks:** `h` / `l` (and `left` / `right`) previous and next column with cards, `j` / `k` the Task in the column, `enter` opens the Task panel, `o` goes to the Task's space, `a` advances the Task under the cursor through its gate, `b` opens the kickback box for it, `d`, `t` and `v` the review actions (Review, below; the legend names them only in Test and Review, `t` also in PR), `f` turns the Needs you filter on and off.
- **Task panel:** the Tasks keys, and the panel follows the cursor. `enter` gives the Findings table the keys (a click on its heading or a row does too), `t` opens the linked Ticket's detail panel on the Board when `t` isn't a Tour (a click on the Ticket line always does), `q` closes the panel, then Wayfindr.
- **Findings table:** `j` / `k` (and `g` / `G`) the finding, `x` selects or unselects it, `b` opens the kickback box with the selected findings written in, `q` back to the panel. Selections last until the kickback is sent or Wayfindr reloads.
- **Pull Requests:** a cursor over every row (Mine, then Needs my review, then Recent), a row's letter opens it, `s` Review. The list does not scroll to follow the cursor.
- **Pull Request overlay and pane:** `j` / `k` next and previous file (`k` from the first file is the Overview), `g` Overview, `G` last file, `v` viewed, `c` Checks (the Overview), `p` Post review, `f` fullscreen (in the pane: Herdr's pane zoom, again to unzoom), `s` Review (overlay only), `r` refetch, `q` closes the overlay (nothing in a pane: its header closes it).
- **Post review:** `p` or `enter` asks to post when the review is ready, `q` back to the Overview. Then `y` posts, `n` or `q` cancels.
- **Settings:** `q` or `esc` goes back to the last view. Its boxes take letters.
- The legend and the `?` list come from `keys.js`, the same function that decides what a key does, so they never name a key that does nothing.
- `kit/` is CodeyPacker's shared kit (MIT): the letter badges and the legend.

## Pull Request detail

Click a Pull Request row to open it as an overlay over the list, against the right edge, 60% of Wayfindr's width to start. Drag its left edge to resize it, between 30% and 95%; the width is remembered. Under its header, a rail of the PR's files sits on the left and the content on the right. Drag the rail's right edge to resize it, between 140 and 560 px; the width is remembered. The fullscreen button before Close, or `f`, makes the overlay take Wayfindr's whole width with the list not drawn behind it, and the same button or key puts it back. Esc still closes the overlay, and the choice is remembered for the next one.

The rail starts with "N of M viewed" ("All M viewed" when done) and an "Overview" row, then the files in two groups: "Code", then "Tests, docs and generated" (test folders and `.test`/`.spec` files, docs and markdown, lock files, minified, snapshot and build output). Each file row shows its status letter, folder and name, `+added −deleted`, and an accent badge with its review thread count. Click a row to show that file. Click its first cell, or press `v` on the shown file, or use the "Viewed" / "Unviewed" button over its diff, to mark it viewed: the cell turns into a green check. Viewed marks are saved per PR under Herdr's home in `data/wayfindr/viewed/<repo>-pr-<n>.json`, with the PR's head commit: a new push clears them. Without a head commit they last until Wayfindr reloads.

The overlay's keys are under Keys.

The Overview shows what the Ticket panel shows: author, branch into target, reviewers and their state, dates, "Open in browser", the description, the files summary line, and the comments. A file shows its diff with its review threads under the lines they are on: the first comment, then the replies indented. A resolved thread folds to one dim line, "Resolved · author: first line"; click it to open it, and "Fold" folds it again. Comments not on a file, and threads that can't go under a shown row (on no line, outdated, or on a line or file the diff doesn't show), stay in the Overview's Comments with their path and line. Each diff shows as numbered rows in the terminal font: hunk headers, then each line with its line number (the new file's, the old file's for a removed line), a +/− mark and a green or red tint for added and removed lines. Long lines scroll sideways. A file shows 500 rows before "Show N more lines". While it is open the list is dimmed and inert: click the dimmed list, or press Esc, to close it. The Review button is in the row and in the overlay's header.

Checks: the overlay's header shows a badge after the PR's state, "✗ N failing" in red, else "● N running" in amber, else "✓ N passed" in green (skipped checks aren't counted, and a PR with none shows no badge). Click it to show the Overview. The Overview has a "Checks" section between the files summary line and the comments: one row per check, failures first, then running, passed and skipped, each with its mark, `group / name` and its description. Click a row to open its link in the browser. "No checks reported" when there are none. GitHub checks are the head commit's status check rollup: Actions and app check runs (grouped by workflow, else app) and commit statuses. Azure checks are the PR's branch policies (group "Policy", build policies named with their pipeline) and its PR statuses (grouped by genre). In the Pull Requests list, a GitHub row shows a small ✗, ● or ✓ before its title for the rollup's state. Azure rows show no mark, since the list would need one more call per PR.

Files and diffs come from the PR's local clone when Wayfindr knows one: the Profile Repo for the PR's repo, else the one clone of it the clone search found. Wayfindr fetches the PR branch and the target there, and diffs the branch against their merge base; nothing is checked out. The summary line under Files then ends with "diffs from <clone>". A rename shows as a delete and an add. Without a clone, or when git fails (the dim line under the summary says why), the Provider's API gives them:

- GitHub: one GraphQL request for the fields and comments, and the REST files endpoint for each file's patch (up to 300 files, 100 issue comments, 50 review threads).
- Azure: the PR, its threads, the last iteration's changes, and both sides of each file (the merge base and the source commit), diffed by Wayfindr. Up to 50 files are diffed and 100 threads shown; a file over 3000 lines shows no diff.

Each PR's detail (fields, files with their diffs, threads, checks, head commit, and where the diffs came from) is cached under Herdr's home in `data/wayfindr/prs/<repo>-pr-<n>.json`, and opening the PR shows that copy at once. Wayfindr asks the Provider again only when the PR has no cached copy, the copy is older than 30 minutes, or the Pull Requests list says the PR moved: its head commit or (on GitHub) its updated time differs from the copy's. While it does, the header reads "Refreshing…" over the cached copy. `Wayfindr: Refresh`, the header's refresh button, and Refresh in the Review pane always fetch the open PR again, and so does posting a review or a reply. After every fetch of the Pull Requests list, the cached details and viewed marks of PRs no longer in it (merged, closed, or no longer yours or asking for your review) are deleted. When an Account's list fails, nothing is deleted that time. Saved comments under `data/wayfindr/comments/` are never deleted this way: they are your own text.

### Comments and reviews

Click a numbered line in a diff to open a comment box under it. Shift-click another line in the same hunk to stretch it to a range: the range stops at a hunk header, since GitHub takes ranges inside one hunk only, and the rows it covers get an accent edge. Ctrl+Enter or Save keeps the comment (Enter is a new line), Esc or Cancel drops the box, and an empty box saves nothing. A saved comment shows under its last line in an accent box, with "Lines a-b" on a range. Click its text to edit it, or × to delete it. A line that already has a thread or a comment still takes another. The line over the diff counts the file's saved comments.

Saved comments stay on this computer, in `data/wayfindr/comments/<repo>-pr-<n>.json` under Herdr's home, until a review posts them. Nothing leaves the machine until you press Yes.

"Post review (N)" in the overlay's header, or `p`, opens the review screen in place of a file: who it posts as, the saved comments (`path:line` and the text), the verdict, and an optional summary. Verdicts: Comment, Approve, Request changes. On your own Pull Request only Comment is offered, because GitHub refuses the others from the author. A post needs a comment, Approve, or a summary. "Post as <verdict>" asks once more, `Post <verdict> to <PR> as <you> with N comments? Everyone on the PR will see it.`, and Yes posts. After it posts, "Posted. Open on <site>" links to it, the saved comments are deleted, and the PR reloads. If it fails, the error shows and the comments stay. A review goes out as the signed-in account, and Wayfindr can't undo it.

- GitHub: one review through the reviews API, on the PR's head commit. An empty summary is sent as "See the inline comments." (except on Approve). It needs the `repo` scope, which `gh auth login` grants by default.
- Azure: one thread per comment, then the summary as a thread on no file, then your vote: Approve votes "Approved", Request changes votes "Rejected", and Comment casts no vote. A failure part way says how many threads were posted, and the comments that went out leave the saved list, so posting again sends only the rest.

"Reply" under an open review thread opens the same box under it. Save posts the reply at once as the signed-in account, then the PR reloads. A refused reply shows its error under the thread and keeps the text.

### Limits

- A clone diff leaves the ref `refs/wayfindr/pr-<number>` in the clone, updated on each open. Remove it with `git update-ref -d refs/wayfindr/pr-<number>` in the clone.

## Move

The detail panel's "Move to" dropdown moves a Ticket to another Column, and Shift with Left or Right moves the card under the arrow-key cursor one Column over. The card moves at once, then the Board reloads, and a failure puts it back with the error.

- Azure: a Tracked Statuses Column sets the work item's State. A Column of the team's board sets the State that Column maps for the item's type, plus the board's own Column field.
- GitHub: sets the item's Status option. It needs the `project` scope: `gh auth refresh -h github.com -s project`.

## Tasks

A Task is one piece of agent work, bound to one Herdr space and linked to a Ticket when it has one. Wayfindr makes them itself; nothing is written to Azure or GitHub.

- **Where Tasks come from.** Every 2 seconds, and on every reload, Wayfindr compares Herdr's spaces and agents with its Task files. A space with an agent and no Task gets one in New, titled by the space's name. When the space's name starts with `<id> ` for a Ticket on a loaded Board (the name Launch gives), the Task is linked to that Ticket and starts in its first phase; a New Task with no Ticket is linked the same way once its Board loads. Launch also records the Task as soon as its space shows up. A Task whose space closes is archived and hidden, and comes back if a space with the same id returns. An agent can also make one with `task new` (below).
- **Phases.** New, Plan, Build, Test, Review, PR, Done. Each Task has its own list, `phases`, taken from the Launch template (`"phases"`, below) when Launch makes it: a list from plan, build, test, review and pr, in that order. The default is build, test, review, pr; plan is there only when a template names it. The agent moves the Task with `phase`; you move it through the gates.
- **Gates.** Plan, Test, Review and PR wait on you. `a` advances the Task: Plan, Test and Review go to the next phase in its list, PR and the last phase go to Done. `b` kicks it back: a text box opens (letters type, `ctrl-enter` sends, `esc` cancels) and the Task goes to Build with a `kickback` holding the phase it left, your text and the time, and a report from you. `a` does nothing in New or Build, and `b` nothing in New or Build. Both work in the Tasks view (on the Task under the cursor) and in a Ticket's detail panel when it has a Task, and need Vim keys; the detail panel also has Pass to … and Kick back… buttons. A kickback shows on the Tasks card while the Task is in Build and clears when it leaves Build.
- **Needs help.** A flag over any phase, `help`: `{ text, at, from }`. The agent sets it with `ask`, with the question in one line after writing it in full in its terminal; `phase` and `report` clear it. On the Tasks card the agent line reads `asks you · <agent> · <age>`, the question's first lines follow in the blocked colour, and `Answer in its terminal →` goes to the space (as `o` does). The Task panel and the Ticket's Task section show the whole question as markdown in a Question block with two buttons: Reply… opens a text box whose text (`ctrl-enter` or Send) goes into the agent's terminal through `hc send <terminal> <text>` (pasted, then Enter), after which the question clears and a report from you, `Answered: <text>`, is recorded; Answer in its terminal goes to the space. A reply is sent only while the agent waits at its prompt (idle or done): a working agent, an agent at a dialog (hc refuses those; Wayfindr never passes `--force`) or a space with no agent gets a note under the box instead, and the text stays. `esc` closes the box. Herdr sets it too: an agent that turns blocked gives `waiting on a prompt` (from `herdr`), but only when no help is set, so it never replaces the agent's own question. A change back to working clears only Herdr's flag. After a `report` clears the agent's question, an agent still blocked gets Herdr's flag again on the next pass.
- **The agent.** The most urgent status of the space's agents (blocked, then done, then working, then idle), read live from Herdr. The Task records the status it last saw and when it changed.
- **The Pull Request.** Found in the listed Pull Requests by head branch: the Launch branch `<id>-<slug>` of the Task's Ticket, else the space's branch. Once found, its id is kept in `seenPr`, so a PR that leaves the open list (merged or closed) is still known by what Wayfindr has cached: its loaded detail, or the linked Ticket's Pull Requests when that Ticket's detail was opened. Wayfindr fetches nothing more for it (The PR phase, below).
- **The card line.** A Ticket with a Task shows one more line on its Board card, a dot and a text: the help text on the blocked dot when `help` is set, else `waiting on a prompt` (blocked), `finished · <agent>` (done), `<phase> · <agent> · <time since the status changed>` (working), `idle · space open` (idle or no agent), then ` · PR #<n> open` (or `draft`) when the Pull Request is found. The Tasks view's cards show the same line.
- **The detail panel.** A Task section above Comments: the phase list with the current phase marked, agent and status, space name and machine, branch, the Pull Request, the help text, the kickback (from, age, text), the last report (phase, age, text), the number of findings, and Go to space (`o`), which selects the space and closes the dialog (a tab or pane stays).
- **The Tasks view.** The header's Tasks button or `tab`. One column per phase, a card per Task with its title, the Ticket id when linked, the card line, a kickback, its last report (who, when, what) and, in accent, what you can do now: answer the agent, a pending move, a merged PR, the Board behind, the gate's next phase, or a finished agent. Archived Tasks don't show, except a Done Task, which stays in the Done column for 24 hours after it became Done, archived or not, then hides. A click or `enter` opens the Task panel.
- **The Task panel.** On the right of the Tasks view, for the Task under the cursor: its title, the Ticket line (a click or `t` opens that Ticket on the Board), the detail panel's Task rows (phases, agent and status, space, branch, Pull Request, help, kickback), the buttons (Go to space, Pass to …, Kick back…, and in Test and Review Diff, Tour and Review board), the newest 5 reports, and the Findings table.
- **Findings.** Rows of `severity · file:line · reviewer` with the text under them, high, then medium, then low, then oldest first. Selected rows are ticked. `b` (or Kick back…) with findings selected opens the kickback box with one line per selected finding, `- <file>:<line> <text>`, and the cursor under them for your own words.
- **Needs you.** A Task needs you when `help` is set, its agent is done, a move ask waits (Board alignment, below), or it waits at a gate (Test, Review, PR, and Plan when its list has it). The header shows `Needs you N` when there are any; a click opens the Tasks view with the Needs you filter on. The filter (its button in the Tasks bar, or `f`) keeps only those Tasks, ordered help, done, Review, Test, PR, Plan, working, idle, then the newest change first.
- **Folders.** Each Task keeps `folders`: every pane folder Wayfindr has seen in its space and the Launch worktrees, de-duplicated, the newest 20. The CLI finds its Task by them.
- **The file.** One per Task, `data/wayfindr/tasks/<key>.json` in Herdr's home, the key being the space id with every character outside `A-Z a-z 0-9 . _ -` turned into `_`: `{ "version": 1, "key", "space", "title", "ticket": { "profile", "board", "id" } | null, "phase", "phases": [], "last": { "status", "at" }, "archived": <ISO time> | null, "folders": [], "help": { "text", "at", "from" } | null, "kickback": { "from", "text", "at" } | null, "reports": [{ "phase", "text", "at", "from" }], "findings": [{ "reviewer", "file", "line", "severity", "text", "at" }], "reviewRuns": [{ "at", "reviewers": [] }], "seenColumn": <column name> | null, "askedMove": { "phase", "at" } | null, "pendingMove": { "phase", "at" } | null, "seenPr": { "id", "updatedAt" } | null, "handoff": <host path> | null, "repos": [{ "name", "worktree", "branch" }], "cli": <path> | null }`. `handoff` is the Task's handoff file (Agents, below), and `repos` (the Launch's worktrees) and `cli` (the CLI's path as the space's machine spells it) are what its rewrites use; Launch sets all three. Times are milliseconds. Only Wayfindr writes it, and only when something changed. `reports` keeps the last 50, `findings` the last 200, `reviewRuns` the last 10.

### The CLI and the inbox

`mods/wayfindr/wayfindr.mjs` is how an agent reports. Run it with `node`:

```
wayfindr.mjs task new "<title>" [--ticket <id>]
wayfindr.mjs show
wayfindr.mjs phase <plan|build|test|review|pr|done> "<note>"
wayfindr.mjs ask "<question>"
wayfindr.mjs report "<text>"
wayfindr.mjs finding --file <path> --line <n> --severity <low|medium|high> [--reviewer <name>] "<text>"
```

Every command takes `--task <key>` and `--json`. Herdr's home is the folder two levels above the script's folder, or `$HERDR_APP_HOME`. `show` reads the Task files and prints the Task (finding texts cut to 200 characters); it exits 2 when no Task is found. Every other command writes one request, `{ "version": 1, "at", "cwd", "task", "command", "args" }`, to `data/wayfindr/tasks/inbox/<ms>-<random>.json` and prints `queued <command>`. A usage error exits 1 with one line on stderr. It needs no network and no other files from the mod.

Wayfindr reads the inbox every 2 seconds, oldest first, applies each request to its Task and deletes it. The Task is the one named by `--task`; else the unarchived Task whose `folders` hold the working folder (or a folder above it), the longest match; else, for `task new` only, the space with a pane in that folder, which gets a Task if it has none. Paths compare without case, with `\` as `/`. A request no Task takes waits 10 minutes, then is dropped. A `phase` the Task's list doesn't have is ignored. Both are logged to Herdr's log.

- `task new` titles the Task when it is New or untitled, and links `--ticket <id>` when that Ticket is on a loaded Board, which moves a New Task to its first phase.
- `phase` sets the phase (one in the Task's list, or done), records the note as a report and clears `help`.
- `ask` sets `help` from the agent and records the question, one line that stands for the full question the agent wrote in its terminal. `report` records the text and clears `help`.
- `finding` adds a finding with the `--reviewer` name (one short word; `agent` without it). `--file` and `--line` are required. The detail panel shows how many, the Task panel lists them.

### Review

Three actions on a Task in Test or Review, as keys in the Tasks view and the Task panel and as the panel's buttons. Each works on the Task's worktree: the first of its `folders` that is a git worktree, asked of git on the space's machine.

- **Diff (`d`).** A Wayfindr pane split right of the Task's agent pane (its most urgent agent's, else the first terminal pane), in the Task's space, which Wayfindr then shows. The pane has the Pull Request pane's file rail, diff rows and viewed marks for the branch's changes: `git diff --merge-base <base>` in the worktree, from the merge base to the files on disk (committed, staged and unstaged), plus untracked files (not ignored ones) as added. `<base>` is the repo's default branch: `origin/HEAD` while the branch it names exists, else `main`, else `master`. Its Overview shows the folder, branch, base, commit and the file count. Viewed marks are kept under `task:<key>` and reset when the branch gets a new commit. There are no comments and nothing is posted. `r` refreshes it, and it refreshes every 30 seconds while it has the keyboard. When the space has a Wayfindr pane already, `d` focuses that one. At most 100 untracked files are read; the Overview counts the rest.
- **Tour (`t`).** Opens [Tourist](https://github.com/CodeyPacker/herdr-mods/tree/main/tourist), CodeyPacker's guided review mod, in a new tab of the Task's space named `Tour <title>`, through `herdr-app do tab.new`, with `{ "folder": <worktree>, "scope": "branch" }`: Tourist tours the branch from the merge base to the files on disk and skips its scope question. A Task in PR whose Pull Request is on GitHub gets `{ "folder", "pr": <number> }`, Tourist's GitHub review of that PR. Tourist reviews GitHub Pull Requests only, so an Azure one gets the branch tour and the note "Tourist reviews GitHub Pull Requests only; touring the branch". Without Tourist (no `mods/tourist/mod.json` in Herdr's home), `t` shows its install line instead: `Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/CodeyPacker/herdr-mods/tree/main/tourist`. Tourist's own behaviour, and what it runs, are Tourist's.
- **Review board (`v`).** One tab per reviewer in `templates.reviewers` (Configuration, below), named `Review: <name>`, opened in the Task's space at the worktree through `herdr-app do tab.new` without taking the focus. Each runs its agent (`agent`, `model`, `args`, as Launch's templates; `claude` by default) with a first message. In a space on this computer with a `wsl:` runner the agent starts in a login shell in that distro (`wsl.exe -d <distro> --cd <worktree> --exec bash -lc "exec '<agent>' '<arg>' …"`). Herdr starts a tab's program through the Windows shell, which would change `$` and quotes, so an `args` entry with `'`, `"`, `$`, `` ` `` or `\` stops that reviewer with a note. The first message: the reviewer's prompt; for `spec`, the Ticket as Launch sends it (when Wayfindr has loaded the Ticket's detail, else a line asking the agent to read it) and the Task's last 10 reports; the diff's scope (branch, worktree, base); and the Reporting lines, `node "<cli>" finding --task <key> --reviewer <name> --file <path> --line <n> --severity <low|medium|high> "<text>"` per finding and `node "<cli>" report --task <key> "<name> review: <summary>"` at the end; then "Do not change any file. Do not post anything anywhere." The findings land in the Task panel. A second `v` while a `Review: <name>` tab of this board is open in the space asks "Run the reviewers again?" (`y` or `n`). Each run is recorded in `reviewRuns`.

### Board alignment

A Board's `columns` (Configuration, below) maps phases to its columns, such as `{ "build": "Active", "pr": "Code Review", "done": "Closed" }`. Wayfindr reads the mapping every 2 seconds and on reload, against the Board's data it already has, and never writes to the tracker without asking. A Task's card belongs in its phase's column, or, when its phase has none, in the column of the latest mapped phase before it (a Test Task's card belongs in Build's column). Names match without regard to case. A mapped name that isn't a column of the loaded Board shows in red in the Board's bar and is ignored.

- **Where the card is.** The Task section and the Task panel show the card's column in a Board row.
- **Board is behind.** When the card's column is mapped to an earlier phase than the column the Task belongs in, the row reads "Board is behind: <column>", with a Move to <column>… button (and `m` in the Task panel) that asks first.
- **Board kickback.** Wayfindr remembers the card's column (`seenColumn`). When the card moves to a column mapped to an earlier phase than the one the Task belongs in, the Task goes to Build with a kickback from `board`: "<old column> → <new column>", then the newest comment's first 200 characters when the Ticket's detail has been loaded, and a report from `board`. Never for a New or Done Task, and never the first time Wayfindr sees the card.
- **The move confirm.** When `a` passes a Task to a mapped phase, or the agent's `phase` lands on one, and the card isn't in that column, Wayfindr asks "Move <id> to <column>?" under the header. `y` (or Yes) moves the card with the Move list's write (Move, above). `n` (or No) does nothing, and the ask doesn't come back for that Task and phase until the phase changes (`askedMove`). The agent's asks (`pendingMove`) wait until Wayfindr is open and show one at a time; Needs you counts them, and the Task panel shows "Move to <column> pending", which `m` brings up first. A confirm takes `y` and `n` in the Board and Tasks views until it is answered.
- Wayfindr never moves a card on a kickback, on archive, or on any change it derived itself.

### The PR phase

- **Opened.** A Task in Review whose Pull Request is open goes to PR by itself when PR is in its phases, with a report from `pr` ("PR #<n> opened"). This is the one forward move Wayfindr makes without you.
- **Changes requested or closed.** A Task in PR whose Pull Request has a reviewer asking for changes (GitHub's Changes requested, Azure's Rejected vote, from a loaded detail), or that was closed without merging, goes to Build with a kickback from `pr`, "<reviewer> requested changes" or "PR closed", and a report. This happens once per update of the PR (`seenPr` holds its id and update time).
- **Merged.** A Task in PR whose Pull Request merged shows "PR merged" in its PR row, and `a` (Pass to Done) passes it to Done. Nothing happens by itself.
- A Done Task isn't watched: a PR that gets changes requested later leaves it Done.

### Done

`a` on a Task's last phase, or on PR with a merged PR, passes it to Done with a report from you. Then Wayfindr asks, one at a time under the header, and No is always fine:

1. "Remove <n> worktrees?" with their paths, when Launch made any for this Task: the Task's `folders` named as Launch names them (`<id>-<slug>`, or `<clone>-<id>-<slug>` beside a clone), and only those that are a linked worktree's top folder (never a clone). Yes runs `git worktree remove --force` on each, from its repository, on the space's machine (through the Profile's runner on this computer). The branches stay.
2. "Close the space?" Yes closes it (`space.close`), and its Task is archived on the next pass.
3. "Move <id> to <column>?" when Done is mapped and the card isn't there.

### Relaunch

Launch on a Ticket whose space is closed but whose Task has a history (a kickback, help, reports, a Pull Request, or a phase past its first) adds a "Where this Task is" section to the handoff file (Agents, below): the phase, branch and Pull Request, the kickback, the agent's open question, the last 5 reports, the open findings, and "Continue from here. Do not start over." The new space's Task carries the phase, reports, findings and kickback over. On a Task in Done, Launch first asks "This Task is Done. Launch again?" (`y` or Yes); the Task then starts at its first phase.

### Agents

Launch writes a handoff file for the agent, `data/wayfindr/handoffs/<id>-<slug>.md` in Herdr's home (the Launch folder's name; never inside a worktree), and the first message is three paragraphs: the instruction, `Read "<file>" first and follow it.` with the path as the space's machine spells it (`/mnt/c/...` under WSL), and `Ticket: <id> <title>`. The file holds, in order:

1. `# <id> <title>` and the template's instruction.
2. `## Where this Task is` when the Task has a history (Relaunch, above): phase, branch, PR, kickback, the agent's open question, the last 5 reports, then the open findings (those filed after the last kickback, else all; high, medium, low; at most 20) as `- <severity> <file>:<line> <reviewer>: <text>`.
3. The Ticket as data (id, title, type, URL, the Provider's other fields, description, acceptance criteria, fenced).
4. `## Repos`: each repo's worktree and branch.
5. `## Rules`: work only in those worktrees, read each repo's AGENTS.md or CLAUDE.md first, commit on the branch, never push, open a Pull Request, merge or write to the Ticket unless the person says so in the terminal, and, for a question, write it in full in the terminal, then `ask` with it in one line, then stop.
6. `## Your Task`: its key once known, the phase list with the current one marked, and one line per phase on what it asks of the agent. `build → test` is the agent's one phase change; every other one is the person's.
7. `## Reporting`: the CLI's commands (`show`, `phase`, `ask`, `report`), with `--task <key>` once the key is known.
8. `## From the Board`: the template's `handoff` text (Configuration, below), when it has one.

It ends with the instruction again. Wayfindr rewrites the file whenever the Task's phase, kickback, help, findings or reports change (at most once per 2 s pass), and Launch rewrites it whole on a relaunch. A rewrite takes the repos and the CLI path from the Task, and keeps only the Ticket block from the file on disk, when the Ticket's detail isn't loaded; a file that is gone is written again with "Ticket: open it in Wayfindr." in place of the Ticket. Removing the worktrees at Done deletes it; archiving alone keeps it. `show` prints `handoff <path>`.

For agents started any other way, the share has a skill, `skill/SKILL.md` (`wayfindr-tasks`), that tells an agent in a Herdr pane to run `task new` once, then `phase`, `ask` and `report`. Install it for Claude Code with:

```sh
ln -s <share>/skill ~/.claude/skills/wayfindr-tasks
```

## Edit and comment

In the detail panel, Edit beside the title changes it (Enter or Save), and the box under Comments posts a markdown comment. Both reload the Ticket after. GitHub draft issues can't take comments. Writing on GitHub needs the `repo` scope, which `gh auth login` gives by default.

## Launch and Review

- **Launch** (`s`, or the Launch button in a Ticket's detail panel) opens a card. Its note line reads `Branch <id>-<slug> · <agent> (<model>) · <machine or this computer>`. Under it is one row per Board repo (its `repos`, else every repo in the Profile): the checkbox, the repo's name, the worktree path it gets (dim, cut from the left so the end shows) and "exists" or "new". Clone paths and placements are in Settings. Opening the card is one runner call, two the first time in a session when Wranglr's rule needs the clones' origins (read once for every repo and kept until a reload). "Add repo…" opens a list of the clones the scan found (started when the card opens; "Scanning…" until it ends) that aren't Repos of the Profile yet, as `name · path`; a click adds that clone to the Profile and the Board and ticks it. "Pick folder…", the last row, picks one with the folder picker. Launch is one runner call before the space opens. It reuses a worktree that exists without fetching. The clones that need a worktree are fetched at once, each clone once (60 s each where `timeout` exists), and each gets a worktree at its Worktree Placement (below) for the folder `<id>-<slug>`, on branch `<id>-<slug>` from the default branch. A fetch that fails doesn't stop the Launch: the worktree comes from the clone's last-fetched `origin/HEAD` (else `origin/main`, else `main`), and the Task gets a report from `herdr`, "fetch failed in <repo>". Launch writes the handoff file (Agents, above), then opens a space named `<id> <title>` (through `herdr-app do space.new`, so it knows the space's id; through the app command when that fails) with the agent, at the worktrees' shared parent folder, else at the first repo's worktree, and the first message naming the file. Launching again reuses the worktrees (an earlier Launch's folder is found by the `<id>-` prefix, so a title edit keeps it), and selects the space while it is open. Either way Wayfindr closes once the space is open.
- **Review** (on each Pull Request row) needs a clone of the PR's repo. Wayfindr first looks for one among the clones it finds on this machine (the home folder and the folders beside your spaces and other Repos, three folders deep, matched by each clone's `origin` URL; a linked worktree shows as "worktree"), and remembers it as that Repo's `prRepo`. When it finds several, it asks which. When it finds none, it asks for the folder and checks that the folder's `origin` is that repo. It fetches the PR branch, opens a space named `Review <id>` there (closing Wayfindr), and gives the agent a first message holding the acceptance criteria of every linked Ticket (GitHub: the body of each issue the PR closes), else the PR description. Nothing is posted to the PR. PRs from forks aren't supported.
- **Review pane**: when Review opens the space, Wayfindr also opens a pane right of the agent's terminal in it that shows that Pull Request with everything the overlay has (the rail, diffs, threads, checks, line comments, Reply and Post review), so you work the PR beside the agent. The pane is a copy of Wayfindr that shows only that PR: it has no Review, Close or fullscreen button, and Herdr's pane header closes it. Esc in it closes the comment box, the confirm or the review screen, then does nothing. Its viewed marks and saved comments are the same files the overlay uses. Review on a PR whose space is open adds the pane only when that space has no Wayfindr pane yet (one per space). When the space's terminal doesn't show up within 15 seconds no pane is opened; split one yourself. The pane keeps its Pull Request when Herdr is closed and opened again and after a computer restart. Wayfindr also records each pane it opens in `data/wayfindr/panes.json` (its tab, space, Account and PR). A pane whose PR arrives a moment after it opens (a space on another machine) picks it up by itself within 20 seconds. When a Wayfindr pane in a recorded tab comes back without its PR, Wayfindr closes it and opens it again from that record; records of closed tabs are dropped then. Nothing is re-made while every Wayfindr copy has what it needs. `"pane": false` in the Review template turns it off.
- Each Repo has a Checkout mode for Reviews. Worktree (the default): a detached worktree at the Repo's Worktree Placement for the folder `review-<repo>-<number>`, so no local branch is touched. Branch: the PR branch checked out in the clone itself, created tracking `origin` when new, and fast-forwarded when it exists (a local branch that has diverged is left as it was, with a note). A dirty tree that the checkout would overwrite stops it with git's message.
- Each Repo has a Worktree Placement for its Launch and Review worktrees: Wranglr's rule (the default), Herdr's folder (`~/.herdr/worktrees/<folder>/<repo>`), beside the clone (`<clone>-<folder>` next to it) or a folder of your own (`<folder of your own>/<folder>/<repo>`). Wranglr's rule is the pattern Wranglr uses for that Repo (`repos[<identity>].worktrees` in `~/.config/herdr-app/wranglr.json`, else its `settings.worktrees`, else `.worktrees/{branch}`), with `{branch}` the Launch or Review folder name and `{repo}` the Repo's name, and a relative pattern goes under the clone. Without Wranglr set up it is Herdr's folder. A pattern without `{branch}` gets it appended as a last folder, so two worktrees never share a path (Wranglr itself doesn't do this).
- The review board's reviewers come from `templates.reviewers`, a list of `{ "name", "prompt", "agent"?, "model"?, "args"? }` (Review, above). `name` is one short word (letters, digits, `_` and `-`, at most 24) used once. Without the list there are three: `spec` (the Ticket's acceptance criteria and the Task's reports), `quality` (bugs, missing error handling, dead code, misleading names, tests that don't test) and `security` (injection, secrets, unvalidated input, broad permissions, unsafe shell or file handling).
- The agent comes from templates: `{ "agent": "claude", "model": "opus", "args": [], "prompt": "…" }`, each field optional. A Review template also takes `"pane": false` (no Review pane, above; on by default). A Launch template also takes `"phases"`, the Task's phase list (Tasks, above), and `"handoff"`, text for the handoff file's "From the Board" section: a string, or a list of strings joined with newlines (a Board's wins over `templates.launch`). Launch uses `templates.launch` in the file, then the Board's `launch`. Review uses `templates.review`, then the repo's `review`. The defaults run `claude`. The space opens on the Herdr machine that matches the runner (the Profile's `machine`, else the one named after a wsl runner's distro or `wsl`), at the worktree, and the agent starts there in your shell with the Ticket or Pull Request as its first message. Without such a machine the space opens on this computer and the agent starts through the runner in a login shell.

## Settings

The Settings icon (the gear) in the header edits `wayfindr.json` for you, and each change is saved at once:

- Vim keys: turns on the letter keys (Keys, above), saved as `"vimKeys"` at the top of `wayfindr.json`.
- Window: how `ctrl-shift-j` opens Wayfindr, kept in Herdr's shared state (not in `wayfindr.json`). "Open as a tab (off: a full-screen dialog)" switches the open copy at once: a dialog becomes the tab, the tab becomes a dialog. "Open as a pane in the current tab" wins over the tab setting, and switching it on in the dialog moves it to a pane at once. "Open the dialog in full screen" is what `f` switches.
- Profiles: add, show, rename, reorder (the switcher follows this order) or remove (with a second click). The last Profile stays. A rename moves the Profile's `az` login folder and copies its cache to the new name (Herdr can't delete files, so the old cache file stays until you remove it).
- Accounts in the shown Profile: add a GitHub user name or an Azure DevOps organization URL, or remove one (its Boards go with it). An Account that needs signing in shows the command.
- Active Boards: the Boards Wayfindr shows. Untick one to stop following it. For an Azure Board, "Edit displayed statuses" lists its states: tick the ones to show as Columns and order them with the arrows (Tracked Statuses). None ticked means the board's own Columns.
- Other Boards: every other Board each Account can see (GitHub Projects, and the Azure boards of every team you're on), with a search box. Tick one to make it active. Each Account's list folds away, and Wayfindr remembers that.
- Local clones: the Repos with their clone folder, Checkout choice (Worktree or Branch) and Placement choice (Wranglr, Herdr, Beside, Folder…). The scan's hits say "worktree" when they are linked worktrees. Find scans for clones again, Pick… chooses a Repo's folder, and Remove drops the Repo (and takes it off every Board).
- Pull Request repos: per Account, All (every repo), Selected (only the ticked repos) or Ignored (every repo except the ticked ones), with a search box. Selected and Ignored keep separate lists, so switching keeps both.
- Watched repos: per GitHub or Azure Account, the repos whose new Pull Requests show under Recent. The watched ones are ticked first, then the other repos the Account can see, the Profile's clones and the repos in its last list, with a search box. Type a name no list has (`owner/name`, or `project/repo` for Azure) and a `Watch "<name>"` row adds it. A malformed name turns the box red and says why. Up to 30 per Account.

Refresh reloads the lists. A change that would make the file invalid is refused with the reason, and if the file changed elsewhere, Wayfindr reads it again instead of overwriting it.

## Configuration

`~/.config/herdr-app/data/wayfindr.json`:

```json
{
  "activeProfile": "work",
  "profiles": {
    "work": {
      "accounts": [
        { "id": "gh-work", "provider": "github", "login": "<gh user>" },
        { "id": "ado", "provider": "azure", "org": "https://dev.azure.com/<org>", "projects": ["<project>"] }
      ],
      "repos": [{ "id": "frontend", "path": "/home/me/src/frontend", "prRepo": "<owner>/frontend" }],
      "boards": [
        { "id": "team", "account": "gh-work", "ref": { "owner": "<user or org>", "number": 1 } },
        { "id": "sprint", "account": "ado", "ref": { "project": "<project>", "team": "<team>" } }
      ]
    }
  }
}
```

- A Repo is `{ "id", "path" }` plus optional `prRepo` (the Pull Request repo it clones, `"owner/name"` or `"project/repo"`), `review` (a template), `checkout`: `"worktree"` (a detached worktree for each Review, the default) or `"branch"` (the PR branch checked out in the clone itself), and `worktrees`, its Worktree Placement: `"wranglr"` (Wranglr's rule for the Repo, the default), `"herdr"` (Herdr's worktrees folder), `"beside"` (next to the clone) or a folder.
- `runner`: where commands run. `native`, or `wsl:<distro>`. Leave it out for the default: `wsl:Ubuntu` on Windows, `native` elsewhere. When Herdr 0.1.19 runs **This computer** inside a WSL distro (Settings > Machines), this computer counts as Linux: the default is `native` (commands run in that distro, where `gh` and `az` are signed in), and a `wsl:<distro>` runner still works through `wsl.exe`.
- `machine`: the Herdr machine (from `hc machine ls`) Launch and Review spaces open on, `""` for this computer. Absent, Wayfindr picks the machine named after a wsl runner's distro, else `wsl`, else this computer. With This computer inside WSL there is no such machine: spaces open on this computer, at the worktree's Linux path.
- An Azure Account that `az login` can't reach (an organization on a personal Microsoft account) can use a PAT instead: set `"patEnv": "AZURE_DEVOPS_PAT"` on the Account and export that variable in the runner's `~/.profile` (a login shell reads `~/.bash_profile` instead when it exists). The name must be upper case, at most 40 characters. Wayfindr reads it through a login shell on each refresh and sends it only as a request header. It never stores it. Images in such an Account's Tickets show as links.
- A ClickUp Account is `{ "id": "cu", "provider": "clickup" }`. ClickUp has no CLI, so it reads a personal token (ClickUp Settings, Apps) from the environment variable `CLICKUP_API_TOKEN` (or the Account's `tokenEnv`, an upper-case name) in the runner's `~/.profile` (or `~/.bash_profile` when it exists), on each refresh. It never stores it. A ClickUp Board's `ref` is `{ "list": "<list id>" }`, and Settings lists every List the token can see. Its Columns are the List's statuses. Closed and done tasks show if they closed in the last 30 days. The newest 25 comments show, with a link to the rest.
- A GitHub account's `login` is a user signed in with `gh` (`gh auth status` lists them).
- A GitHub Board's `ref` is the project's owner and number (from its URL, `github.com/users/<owner>/projects/<number>` or `orgs/<owner>/...`). Its Columns are the `Status` field's options, and every item shows (view filters don't apply). Optional: `statusField` and `priorityField` to use other single-select fields, and a Board `name`. Private and org projects may need `gh auth refresh -h github.com -s read:project`.
- Any Board can set `trackedStatuses`, an ordered list of states (Azure `State`, GitHub `Status` values). Each becomes one Column in that order, so two states that share a web-board column show apart, and Tickets in other states are hidden. Case doesn't matter. Leave it out to use the Provider's own columns.
- An Azure Board's `ref` is the `project` and `team`, plus an optional `board` (its name, e.g. `Stories` or `Features`; the team's first board by default). Its Columns are the team board's, in order. Azure has no list of a board's items, so Wayfindr rebuilds it: the board's work item types on the team's area paths, in backlog order, each in the Column the team's board field says. Items in the last Column show if they changed in the last 30 days. Swimlanes are ignored, and "View in Azure" opens the real board.
- Azure Ticket detail converts the HTML fields to markdown. A Bug shows its repro steps where the description goes, and acceptance criteria get their own section. When a work item has no description and no repro steps, the text comes from the process's own field (the first `Custom.*` field named like summary, description, details, repro, steps, notes or background) under that field's name. Severity, story points, effort, the iteration and every other `Custom.*` field with a value show as rows under Parent, and go to the agent in the Ticket data. Linked Azure pull requests show with their state. GitHub pull request links show by URL only. The last 100 comments show, oldest first.
- Each Profile has its own `az` login in `~/.config/wayfindr/azure/<profile>` (inside the runner), so two Profiles never share Azure credentials. "Sign in needed" shows the exact `az login` command for it. Every refresh gets a fresh token.
- With several Boards, a switcher shows them. "Mine" shows only Tickets assigned to the Account, and is remembered per Board.
- Each Account's sign-in is checked with `gh auth status` on every refresh. A missing or expired login, or a Board Account without `read:project`, shows "Sign in needed" with the exact command and a button that runs it in a new tab through the runner. gh refreshes only its active account, so for another account the command switches to it and back. The Profile's other Accounts keep working. Press Refresh afterwards.
- Pull Requests lists each GitHub Account's open PRs in two sections: "Mine" (open and draft PRs it authored, drafts marked) and "Needs my review" (open PRs that request its review, directly or through a team). Both come from one GitHub search request per Account, across every repo the login can see, grouped by Account, then repo. Up to 100 per section are shown, with a count of the rest. "Open in browser" opens the PR.
- Azure Accounts list active PRs in the projects of their selected repos, else in every project of the organization (two requests per project): "Mine" uses the creator filter and "Needs my review" the reviewer filter. Azure's reviewer filter matches only you, so PRs that ask one of your teams for a review don't show. Azure has no updated time, so its rows say when the PR was opened. Up to 100 per project and section.
- `watch` on a GitHub or Azure Account lists its Watched repos: `["owner/name", …]` for GitHub, `["project/repo", …]` for Azure, up to 30, no name twice. GitHub names use letters, digits, `-`, `.` and `_` only. A GitHub list is searched in pieces of at most 256 characters, and a list that needs more than 8 pieces is refused (30 names of 20 to 30 characters need 5 or 6). ClickUp Accounts refuse it.
- "Recent", the third section, lists other people's open Pull Requests opened in the last 7 days in the Account's watched repos, newest opened first, grouped by Account and repo. Your own never show, and one that also asks for your review shows only under "Needs my review". The `prRepos` filter does not apply to it. GitHub adds one search per 256 characters of names to the same request as the other two sections (at most 8, so still one request per Account). Azure adds one request per watched repo. Up to 100 per Account, with a count of the rest on GitHub. An Account that watches nothing has no Recent part, and with no Account watching the section is gone. An Account with none says "None opened in the last 7 days.", and a watched repo that can't be searched (deleted, private, misspelled) shows the error above the rows that did load, while Mine and Needs my review still list.
- `prRepos` on an Account filters its Pull Requests: `{ "mode": "selected", "selected": ["owner/name"] }` shows only those, `{ "mode": "ignored", "ignored": [...] }` shows all but those, and leaving it out (or `"all"`) shows every repo. Names are `"owner/name"` for GitHub and `"project/repo"` for Azure. For GitHub the filter applies to the 100 newest matches.
- Board and Pull Request data are cached per Profile in `~/.config/herdr-app/data/wayfindr-cache-<profile>.json`. Refresh loads the shown view: the Board or the Pull Requests. Opening Wayfindr shows the cache at once with its age ("Updated 12m ago"), then refreshes in the background. While Wayfindr shows, it refreshes every 30 minutes. Background checks also run while it is closed when the keeper block is there, so D14's "never while hidden" no longer holds. Refresh re-reads the configuration and refreshes now. A failed refresh keeps the cached Board and shows the error.
- Any Board can set `columns`, an object from phase (`plan`, `build`, `test`, `review`, `pr`, `done`, any of them) to the name of one of its columns, for Board alignment (Tasks, above):
  ```json
  "columns": { "build": "Active", "pr": "Code Review", "done": "Closed" }
  ```
  The keys and the names' type are checked when the file loads; whether each name is a column is checked when the Board loads, and shown in its bar.
- `notifications` on a Profile sets the background checks: `{ "enabled": true | false, "minutes": 1..60 }`, on every 5 minutes when left out.
- Wayfindr never stores secrets. A field whose name ends in `token`, `pat`, `password`, `secret`, `accessToken` or `apiKey` (such as `clickupToken`) is rejected. `patEnv` and `tokenEnv` hold a variable's name, not a secret. Sign-in is `gh` for GitHub, `az` for Azure, or an environment variable: `patEnv` for an Azure PAT and `tokenEnv` for ClickUp.

## Tests

From the repo's `wayfindr/` folder: `node --test test/*.test.js`.
