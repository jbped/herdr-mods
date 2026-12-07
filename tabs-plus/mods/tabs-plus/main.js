import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, layout, settings, nextCommand, appHome, readTextFile } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Wayfindr's hidden keeper block (Wayfindr's open.js keeperToWake, copied: shares import nothing from each other).
// Herdr loads a hidden block only once it has been shown, so at start a hidden "wayfindr" block with no fresh
// entry in wayfindr.copies is shown and hidden once, and Wayfindr's keeper runs from app start.
function wayfindrKeeperToWake(tree, copies, now) {
  const block = (function walk(n) {
    if (!n || typeof n !== "object") return null;
    if (n.content?.mod === "wayfindr") return n;
    for (const c of n.children ?? []) { const hit = walk(c); if (hit) return hit; }
    return null;
  })(tree);
  if (!block || typeof block.id !== "string" || !block.hidden) return null;
  const fresh = Object.values(copies && typeof copies === "object" ? copies : {}).some(at => typeof at === "number" && now - at < 30000);
  return fresh ? null : block.id;
}

// Wayfindr's Review count (wayfindr.review: { profile, count, at, until }), or null when the key is absent, malformed
// or past until: shared values persist across restarts, and until keeps an old count from showing without a keeper.
function wayfindrReview(v, now) {
  if (!v || typeof v !== "object" || !Number.isInteger(v.count) || v.count < 1 || typeof v.until !== "number" || now > v.until) return null;
  return { count: v.count, profile: String(v.profile ?? "") };
}

const WIDE = { "wingman-review": 960, "wingman-edit": 960, "wingman-changes": 960, vaultr: 520 }; // a first width for panels that want more than the panel's default

export default class Tabs extends View {
  init(_props, cx) {
    this.pressed = null;
    // "Wingman: Review" / "Wingman: Edit" in the palette: one command can't both pick the panel
    // child and show the panel, so the always-shown tab bar does it.
    cx.spawn(async () => {
      for (;;) {
        const c = String(await nextCommand()).replace(/^tabs-plus\./, "");
        const child = { wingmanReview: "wingman-review", wingmanEdit: "wingman-edit", wingmanChanges: "wingman-changes", vaultr: "vaultr" }[c];
        if (child) { run("layout.select", { stack: "panel-body", child }); run("layout.show", { id: "panel" }); }
      }
    });
    // The Wayfindr button shows when Wayfindr is installed, checked once. It opens Wayfindr as its key does.
    this.wayfindr = false;
    cx.spawn(async (cx) => {
      try { this.wayfindr = (await readTextFile(`${appHome()}/mods/wayfindr/mod.json`)) != null; } catch { this.wayfindr = false; }
      cx.notify();
    });
    cx.timer.after(1000, () => {
      const id = wayfindrKeeperToWake(layout(), shared("wayfindr.copies"), Date.now());
      if (id) { run("layout.show", { id }); run("layout.hide", { id }); }
    });
    this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}");
    this.widths = JSON.parse(localStorage.getItem("panelWidths") ?? "{}");
  }

  // Each panel child keeps its own width: switching to one resizes the panel to the width it had
  // last time (Wingman starts wide), and dragging the panel records the width for the one shown.
  fitPanel(panel, body) {
    const id = body?.active, px = panel?.size?.px;
    if (!id || panel.hidden || typeof px !== "number") return;
    if (id !== this.shownChild) {
      this.shownChild = id;
      const want = this.widths[id] ?? WIDE[id];
      if (want && Math.abs(want - px) > 1) { run("layout.resize", { id: "panel", px: want }); return; }
    }
    if (this.widths[id] === px) return;
    this.widths[id] = px;
    localStorage.setItem("panelWidths", JSON.stringify(this.widths));
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render(cx) {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const item = (c, i) => {
      const program = panes().find(p => p.tab === c.id && p.program?.agent)?.program ?? panes().find(p => p.tab === c.id)?.program;
      const name = /^tb\d+$/.test(c.name) ? program?.name ?? "Terminal" : c.name;
      return h_flex().id(`tab-${c.id}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        .border(1).border_color(c.active ? t.border : t.chrome).bg(c.active ? t.raised : t.chrome).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    // Wingman's Review and Edit show whenever the layout's panel holds them: one button per Wingman
    // block, named for its view. Herdr's Files and Changes panels get no button here.
    const wingmen = (body?.children ?? []).filter(c => c.content?.mod === "wingman");
    // Vaultr's block, when the layout's panel holds one: "Vaultr: Open in the side panel" and a Vault button.
    const vault = (body?.children ?? []).find(c => c.content?.mod === "vaultr");
    const enabled = [...wingmen, ...(vault ? [vault] : [])].map(c => c.id);
    this.syncPanel(space, panel, body, enabled);
    this.fitPanel(panel, body);
    // Lit while Wayfindr's dialog is open (its kit keeps the overlay id in wayfindr.dialog).
    const wfOn = typeof shared("wayfindr.dialog") === "string";
    // Reviews waiting, as a badge on the button while Wayfindr's dialog is closed (its header chip shows them when open).
    const review = wfOn ? null : wayfindrReview(shared("wayfindr.review"), Date.now());
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        }).child(svg(icon).size(14)).child(label);
    };
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => { if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next"); })
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().children(shown.map(item)))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .children(wingmen.map(c => panelButton(c.id, { edit: "Edit", changes: "Changes" }[c.content.props?.view] ?? "Review", "mods/wingman/wingman.svg")))
      .when(Boolean(vault), el => el.child(panelButton(vault.id, "Vault", "mods/vaultr/vault.svg")))
      .when(this.wayfindr, el => el.child(h_flex().id("wayfindr-button").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(wfOn ? t.selected : t.chrome).text_color(wfOn ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop).on_click(() => run("mod.open", { name: "wayfindr" }))
        .child(svg("mods/wayfindr/wayfindr.svg").size(14)).child("Wayfindr")
        .when(Boolean(review), el => el.tooltip(`${review.count} Pull Requests wait for your review in ${review.profile} (ctrl-shift-j)`)
          .child(h_flex().id("wayfindr-review").h(16).px(5).flex_none().items_center().rounded(4).bg(t.accent)
            .text_size(10.5).font_semibold().text_color(t.accent_foreground).child(review.count > 99 ? "99+" : String(review.count))))))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/tabs-plus/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/tabs-plus/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/tabs-plus/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
