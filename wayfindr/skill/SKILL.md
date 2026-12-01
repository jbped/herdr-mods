---
name: wayfindr-tasks
description: Report development work to Wayfindr's Tasks from a Herdr Desktop pane, with its wayfindr.mjs command (phase, ask, report).
---

# Wayfindr Tasks

Use this when you do development work in a Herdr Desktop pane. Wayfindr shows the person each Task's phase, your questions and your reports.

## Find the command

- macOS, Linux: `~/.config/herdr-app/mods/wayfindr/wayfindr.mjs`
- Windows: `%USERPROFILE%\.config\herdr-app\mods\wayfindr\wayfindr.mjs`
- WSL: `/mnt/c/Users/<user>/.config/herdr-app/mods/wayfindr/wayfindr.mjs`

When it isn't there, Wayfindr isn't installed. Say nothing about it and go on with the work.

## Report

Run each command with `node <path>` from your working folder. When your first message gave you these commands, use them as written.

When your first message names a handoff file, read it first, and again after a kickback or when the person says so.

1. When your first message did not name a Task, run `task new "<title>"` once, with a short title for the work. Add `--ticket <id>` when you work on a Ticket.
2. `show` prints this Task: its phase, phases and history.
3. When a phase is finished: `phase <next> "<note>"`. The phases are plan, build, test, review, pr and done. `show` lists this Task's own.
4. When you need an answer before you can go on: write the question in full in your reply, with the options and your recommendation, then `ask "<the question in one line>"`, then stop and wait. The person reads the line in Wayfindr and answers in your pane.
5. Progress worth recording: `report "<text>"`.

Each command prints `queued <command>`. Wayfindr applies it within a few seconds.
