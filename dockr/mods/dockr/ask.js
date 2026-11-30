// A question before something that cannot be undone. "Yes" hands the action to the list through
// shared state, as a menu item does. Dockr asks in its own dialog, not the confirm mod's, because
// the list gets the keyboard back only when one of Dockr's own dialogs closes.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { closeOverlay, props, setShared } from "herdr";
import { legend } from "./kit/legend.js";

export function init(self) {
  self.handle.focus();
}

function yes(self) {
  const a = self.asking;
  setShared("dockr.request", { n: Date.now(), kind: "act", key: a.key, action: "confirmed", arg: a.arg });
  closeOverlay(props().overlay);
}

export function render(self, t) {
  const a = self.asking, close = () => closeOverlay(props().overlay);
  return v_flex().id("dockr-ask").track_focus(self.handle).size_full().p(14).gap(8).bg(t.popover).text_color(t.foreground).text_size(12.5)
    .on_key_down((e, cx) => {
      if (e.key === "y" || e.key === "enter") yes(self);
      else if (e.key === "n" || e.key === "escape" || e.key === "q") close();
      else return;
      cx.stop_propagation();
    })
    .child(div().w_full().font_semibold().text_size(13.5).child(a.title))
    .child(v_flex().w_full().flex_1().min_h(0).gap(2).text_size(11.5).text_color(t.muted)
      .children((a.lines ?? []).map((l) => div().w_full().truncate().child(l)))
      .child(div().w_full().pt(4).text_color(t.dim).child(a.detail)))
    .child(h_flex().w_full().flex_none().gap(6).items_center()
      .child(div().flex_1().min_w(0).child(legend(t, [["y", a.yes.toLowerCase()], ["n", "cancel"]])))
      .child(self.button(t, "ask-no", "Cancel", () => close()))
      .child(self.button(t, "ask-yes", a.yes, () => yes(self), { danger: true })));
}
