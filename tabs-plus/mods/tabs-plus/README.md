# tabs-plus

Herdr's `tabs` mod (the tab bar) with a side panel that more mods can join. A clone of `tabs` 0.1.14: Herdr never updates clones, so changes to the shipped `tabs` don't reach it.

## What it adds

- **Panel buttons for mod blocks.** In place of Herdr's Files and Changes buttons, which it leaves out, a button for each block in the layout's `panel-body` stack that runs Wingman (one per view: Review, Edit, Changes). A block only gets a button when the layout has it.
- **A width per panel tab.** Switching to a panel tab resizes the panel to the width it had last time, and dragging the panel records the width for the tab shown. Wingman starts at 960px.
- **Commands for the palette.** `tabs-plus.wingmanReview`, `tabs-plus.wingmanEdit`, and `tabs-plus.wingmanChanges` select that panel tab and show the panel. A palette entry runs one command, and a hidden panel block gets no commands, so the tab bar, which is always shown, does it.
- **A Vault button.** When `panel-body` holds a block that runs Vaultr, a Vault button shows it, and `tabs-plus.vaultr` (Vaultr's "Open in the side panel") selects it and shows the panel. Vaultr starts at 520px.
- **A Wayfindr button.** When `mods/wayfindr/mod.json` exists in the app home (checked once when the tab bar starts), a Wayfindr button after the Wingman buttons runs `mod.open` with name `wayfindr`, as ctrl-shift-j does: Wayfindr opens as a dialog, a tab or a pane, as its settings say. It is lit while Wayfindr's dialog is open (`wayfindr.dialog` in Herdr's shared state holds a string). The layout's `wayfindr` block is not needed for the button. That block, when a layout has one, is Wayfindr's hidden keeper. Herdr loads a hidden block only once it has been shown, so a second after it starts the tab bar shows and hides that block once when no keeper is registered in `wayfindr.copies`, and the keeper runs from app start.
- **A Review badge on the Wayfindr button.** After the label, the count of Pull Requests waiting for your review, from `wayfindr.review` in Herdr's shared state (`{ profile, count, at, until }`, written by Wayfindr). It shows `99+` over 99, and the button's tooltip reads `<n> Pull Requests wait for your review in <profile> (ctrl-shift-j)`, without ` in <profile>` when the value names none. It is hidden when the key is absent or malformed, when `count` is not a positive whole number, after `until` (shared values persist across restarts, so an old count from a session with no Wayfindr keeper doesn't show), and while Wayfindr's dialog is open, where its header chip shows the count. A count that goes stale by time alone hides at the tab bar's next redraw. The click is unchanged.

## Install

1. Copy `mods/tabs-plus/` to `~/.config/herdr-app/mods/` and run `herdr-app check ~/.config/herdr-app/mods/tabs-plus`.
2. In a layout of your own (a clone, since Herdr's shipped layouts are read-only), set the `tabs` block's `content.mod` to `tabs-plus`.
3. Add the panel blocks of the mods you use to `panel-body`, and raise the `panel` column's `max` (for example to 2400) so wide tabs fit. See the Wingman README for its blocks.
