---
name: herdr-modding
description: Flow for building and changing Herdr Desktop mods in the herdr-mods repo, with designer, builder, tester and reviewer workers and two approval gates. Use for any mod work here: a new mod, a feature or look change, a keybind or text tweak, a bug in a mod, or an issue about one.
---

# Herdr modding

You are the **coordinator**. You size the request, run the interview with the user, write briefs, start workers, route findings and hold the two gates. Workers do the design, build, test and review. You never write mod code yourself.

This is Matt Pocock's main flow (grill, spec, tickets, implement, review) with Herdr steps added. Where a step names a skill (`/grill-with-docs`), you or the worker read `~/.agents/skills/<name>/SKILL.md` and follow it. Many are marked user-only; reading the file is the sanctioned way to run them in this flow, and the gates stand in for the user's manual start.

Before anything else, read `AGENTS.md` at the repo root and do all work in a worktree under `.worktrees/`. Branch it from the branch this skill was read on (`main` once the flow is merged), so the worktree carries the role docs and `CODING_STANDARDS.md`.

`<docs>` is the docs folder named in the user's global instructions (their Obsidian vault's `docs/` folder). Specs, briefs, reports and ADRs live under `<docs>/herdr-mods/`, outside this public repo.

## 1. Size

Pick one and tell the user in one line. They can override.

| Size | Examples | Path |
|---|---|---|
| **Tweak** | rebind a key, change a color, text or default | Build → quick review → Gate 2 |
| **Change** | a visible feature, a new view, a layout change | Grill → Design → **Gate 1** → Build → Review → **Gate 2** |
| **Project** | a new mod, a rework across several files | Grill → Design → **Gate 1** → Tickets → Build per ticket → Test + Review → **Gate 2** |
| **Bug** | broken, throwing, slow | Build in diagnose mode → Review → Gate 2. Escalate to Change when the fix alters behaviour the user sees. |

Raw issues the user did not write go through `/triage` first. Work too large and unclear for one session starts with `/wayfinder`, then joins at Design.

## 2. Grill (Change, Project)

Run `/grill-with-docs` with the user yourself, aimed at usability: who uses it, how they find it, what they do in the first ten seconds, what happens when data is empty, huge or failing, how it fits the other mods. It updates `CONTEXT.md` and ADRs as it goes. Prototypes run only when the user asks (`/prototype`).

Done when every question has the user's answer. Write the answers into the designer's brief.

## 3. Design (Change, Project)

Start the designer (`roles/designer.md`). It returns a spec draft in the vault. Read it in full.

### Gate 1

Show the user the draft path, its UX decisions, test seams, key changes and any proposed change to `docs/design/patterns.md`. Stop and wait. On approval, publish the spec as a GitHub issue following `/to-spec` (template from the draft, `ready-for-agent` label). The repo is public: in the issue, replace work data (ticket ids, slugs, repo names) and personal paths with placeholders such as `12345`, `<repo>` and `<vault>`, and keep the real ones in the vault. Then move the draft folder's contents into `herdr-mods/<issue>-<slug>/`, and apply the approved pattern changes. On change requests, send them back to the designer.

For a Project, then split the issue with `/to-tickets`. Tickets are vertical slices, each one demoable in the private app. Re-cut a designer's horizontal split (one module per ticket) before showing it to the user.

## 4. Build

Start the builder (`roles/builder.md`) with the issue, ticket or tweak. For a Project, one builder run per ticket, blockers first.

## 5. Test and review

- **Tester** (`roles/tester.md`): Projects only, after the last ticket is built.
- **Reviewer** (`roles/reviewer.md`): every size. For a Tweak, brief it for the quick pass.

Start both before waiting on either.

## 6. Fix loop

Send every fail and every confirmed finding back to the builder as a fix brief that quotes them by code (`TF1`, `RF1`, ...). Then re-run whichever of tester and reviewer reported them.

- Before a fix brief, check whether the fix needs a change in another share. If it does, it goes to the user as a scope decision, not to the builder.
- Order a fix brief's findings so the ones that still need a diagnosis come first, or name which files the one-commit-per-file rule covers.
- A property a fix brief asks for names each field it covers and whether it means the raw or the shown value. A fix that adds a cache asks for a test with a second writer between two reads.
- A reviewer's suggested fix goes in as the outcome to reach, not the method. The builder checks a suggested call against the data it reads.
- A re-review brief lists the invariants earlier rounds recorded, beside the findings that could break them. For a parser change it lists the input forms real files hold (hand-written rows, the editor's own escapes). For a cache it names every writer of the cached data.

- At most **3** fix rounds. After the third, stop and show the user what is still open.
- A finding that says the **spec** is wrong or missing something goes to the user at once, whatever the round. On the user's answer, the designer amends the spec draft, you re-publish the issue, and the build resumes.

### Gate 2

When tester and reviewer are clean, show the user the branch, the commits, the reports and what nobody could verify (for example click paths). Stop and wait. On approval, write the PR with `/pr`. Push and open the PR only when the user says so. Never merge.

## Workers

Start each worker as a sub-agent terminal with `hc`, so the user sees it in Herdr's agents list. Any coding agent CLI works:

```sh
hc run --bg --outlive-parent --name <slug> --cwd <worktree> "$(command -v claude)" [model flags] "Read <flow worktree>/.agents/skills/herdr-modding/roles/<role>.md, then the brief at <brief path>, and carry it out."
hc wait <slug> --timeout 3600   # run in the background; returns when it stops working
test -f <report path>           # the report is the signal it finished
```

Builders and testers open a private Herdr window on the user's screen: say so in one line when you start them. Name the slug `<role>-<task>`, for example `build-wranglr-drag`. Start independent workers before waiting on any. `--outlive-parent` keeps a worker alive when the coordinator's session ends or restarts. Without it, `hc` ends the worker with its parent. Give the CLI by its full path (`$(command -v claude)` or `codex`): `hc` does not search the shell's `PATH`. Point workers at the roles in the worktree that holds the flow (`mod-agents` until it merges, then the task worktree), so a fix to a role applies to the next worker. When `hc wait` returns, check that the report file exists: `hc wait` can return while a new worker is still starting, with `hc get` showing `idle` at turn 0. No report and still working means wait again. Blocked means `hc read <slug>`: a permission prompt goes to the user, a question in the report is yours to answer with `hc send <slug> "<answer>"`. End a finished worker with `hc kill <slug>` before moving or removing its worktree: on `/mnt/c`, a terminal still holding the old path leaves WSL unable to see the moved folder.

**Briefs and reports** follow the brief format in `~/.agents/skills/herdr-orchestrate/SKILL.md` (Goal, Context, Already done, Decisions, Steps, Out of scope, Acceptance, Report). Save briefs under `<docs>/herdr-mods/<issue>-<slug>/briefs/`. Before an issue exists (design, or a Tweak with none), use `herdr-mods/<slug>/`. Workers write reports beside them under `reports/`. Read the report, not the terminal, for results. Writing a brief:

- Behaviour comes from the spec. Cite its section and restate only what the spec does not say. Mark a deliberate difference "differs from spec" and amend the spec in the same step.
- Cite a known item with its source (`TK4 RF2`), never a bare code.
- When a step can run through more than one code path, name the one meant or list each.
- A step that depends on timing names its numbers (rows, interval, when a key is pressed) and says a miss is rerun, not failed. A static file of the final size is tried first.
- Acceptance for a wrap or overflow fix names a case that must wrap. Zooming the private app (`key ctrl-=`) narrows it cheaply.
- When a ticket adds a feature bullet to a share page, name `check.sh`'s cap of 12 bullets.
- The Report section asks for flaws in the flow itself (a role, a tool, a brief) as flow findings coded `FF-a`, `FF-b`, .... You give each its `FF` number when you log it, so two workers never pick the same code.

**Model tier.** Each role names a tier. Map it to the CLI you start:

| Tier | Roles | Claude Code | Codex |
|---|---|---|---|
| Deep | designer, reviewer | `--model opus` | `-c model_reasoning_effort=high` |
| Build | builder | `--model opus` | `-c model_reasoning_effort=medium` |
| Fast | tester, Tweak builds | `--model sonnet` | `-c model_reasoning_effort=low` |

## Done

The flow is done when Gate 2 is approved and the PR is written, or the user stops it. Report each worker's role, CLI, model and report path in one list.
