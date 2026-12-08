// Where Vaultr opens for its key, a settings move or a link: the copy it opened before in that
// place, or a new one. Pure: it reads only the facts it is given.
//
// A copy Vaultr opens itself carries a slot: "dialog", "tab:<space>" (one Vaultr Tab per space)
// or "pane:<tab>" (one Vaultr Pane per tab). Tab and pane copies write { pane, tab } under their
// slot in shared "vaultr.slots"; the open dialog writes "vaultr.dialog".

/** The place a slot names: "dialog", "tab", "pane", or null for a copy without one. @param {unknown} slot */
export function slotOf(slot) {
  if (slot === "dialog") return "dialog";
  if (typeof slot !== "string") return null;
  if (slot.startsWith("tab:")) return "tab";
  if (slot.startsWith("pane:")) return "pane";
  return null;
}

/**
 * A slot's { pane, tab } while that pane is still the mod's and still in that tab, else null.
 * @param {any} slots shared "<mod>.slots" @param {string} slot
 * @param {{ pane: string, tab: string, mod?: string }[]} panes @param {string} mod
 */
export function liveSlot(slots, slot, panes, mod) {
  const at = slots && typeof slots === "object" ? slots[slot] : null;
  if (!at || typeof at.pane !== "string" || typeof at.tab !== "string") return null;
  return panes.some((p) => p.pane === at.pane && p.tab === at.tab && p.mod === mod) ? { pane: at.pane, tab: at.tab } : null;
}

/**
 * Where a copy goes for a choice.
 * @param {string} choice "dialog" | "tab" | "pane". Anything else is the dialog.
 * @param {{ mod: string, dialog: any, slots: any, panes: { pane: string, tab: string, mod?: string }[],
 *   source?: { space?: string | null, tab?: string | null, pane?: string | null } | null,
 *   focused?: { space?: string | null, tab?: string | null, pane?: string | null } | null }} facts
 *   `mod`: whose slots. `dialog`: the open dialog, or null. `source`: the clicked terminal, or null for the key.
 *   Each part `source` lacks comes from `focused` (a terminal in a window has no pane).
 * @returns {{ do: "reuse", slot: string, pane?: string, tab?: string } | { do: "new", kind: string, slot: string, space?: string | null, pane?: string | null }}
 */
export function placeFor(choice, facts) {
  const here = (k) => facts.source?.[k] ?? facts.focused?.[k] ?? null;
  if (choice === "tab") {
    const space = here("space");
    const slot = `tab:${space}`;
    const live = liveSlot(facts.slots, slot, facts.panes, facts.mod);
    return live ? { do: "reuse", slot, ...live } : { do: "new", kind: "tab", slot, space };
  }
  if (choice === "pane") {
    const slot = `pane:${here("tab")}`;
    const live = liveSlot(facts.slots, slot, facts.panes, facts.mod);
    return live ? { do: "reuse", slot, ...live } : { do: "new", kind: "pane", slot, pane: here("pane") };
  }
  return facts.dialog ? { do: "reuse", slot: "dialog" } : { do: "new", kind: "dialog", slot: "dialog" };
}
