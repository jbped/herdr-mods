# Coding standards

Rules for mod code in this repo. The reviewer checks every diff against them. The source of most rules is `~/.config/herdr-app/AGENTS.md` (written by the Herdr app), cited by section.

## Mod structure ("A mod")

1. `main.js` default-exports a class extending `View`. Instance state and host calls live in `init`, never at module top level: module code runs once per source version and is shared by every copy.
2. Every callback uses the `cx` it is given. A `cx` is never stored and used later.
3. No `setTimeout`, `setInterval` or top-level `await`. Timers use `cx.timer`, async work uses `cx.spawn`.
4. `init()` guards helpers and file writes with `if (checking()) return;`.
5. Live data (`spaces()`, `agents()`, `terminals()`, `focused()`, `theme()`, shared state) is read in `render`, never polled.
6. Timers run only as often as what they show changes, and stop while `window()?.visible` is false.
7. Animation uses `.frames`, `.spin`, `.loop` or `.transition`, never a timer calling `cx.notify()`.
8. Cleanup that must happen on close lives in `async close(cx)` and finishes within 250 ms.
9. No HTML, CSS, web views or Node APIs.

## Look ("UI")

10. Colors come from `theme()` by name. No hardcoded colors except in a mod's own SVG assets.
11. Images and SVGs are referenced as `mods/<name>/<file>`.
12. Layout and spacing follow `docs/design/patterns.md`.

## Keys ("Keys")

13. A mod's keys sit in its own `mod:<name>` section unless they must work globally.
14. A new key conflicts with neither Herdr's default keys nor another share's `keys.json`.
15. Every key a mod binds is listed in its reference README.

## Security

16. `exec` and `hc` take a program and an argument array. User input, file content and fetched data never become part of a shell command string.
17. Paths a mod writes to are inside its own data folder or validated against an allow-list. URLs it fetches are fixed or validated.
18. No secrets, tokens or personal data in code, config, tests or `preview.png`.

## Tests

19. Logic with a seam (parsing, models, stores, effects) has Node tests in `<share>/tests/*.test.mjs`, run with `node --test`.
20. Every change passes `herdr-app check` on the mod in a private app (`tools/private-app/`), never in the user's running Herdr.

## Shares

21. A change to a share's features, keys, config, install steps or look updates its pages per `docs/agents/shares.md`, and `./check.sh` prints `ok`.
