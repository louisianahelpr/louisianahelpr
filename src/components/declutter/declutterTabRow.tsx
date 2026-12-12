/**
 * V-202 (audit 12-3): a first-time member could not tell what Deliver, Wanted and Free were on Declutter's tab row.
 * The names stay one word (owner 10-19/10-28/10-30, guarded), so each of those three tab buttons carries one plain
 * line as its title and aria-description (SectionTabs' `hint`). Deliver and Wanted open on their own intro
 * (DeliverExplainer, WantedIntro), and Free on its own intro (DeclutterFreeView, decl.fv.intro, Q3-37).
 * Kept out of DeclutterHomeView.tsx (componentSizeRatchet). Guard: src/test/fixQueue1203/q3-19.test.tsx.
 */
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclBrowse";

const HINT_KEYS: Readonly<Record<string, MsgKey>> = {
  deliver: "decl.tabHint.deliver",
  wanted: "decl.tabHint.wanted",
  free: "decl.tabHint.free",
};

/** The row's tabs, with Deliver, Wanted and Free's one-line hint added. */
export function withTabHints<L extends { value: string }>(lists: readonly L[], tr: (key: MsgKey) => string): Array<L & { hint?: string }> {
  return lists.map((l) => {
    const key = HINT_KEYS[l.value];
    return key ? { ...l, hint: tr(key) } : l;
  });
}

/**
 * FTUD-40 (first-time-user audit 12-11): after opening a to-do ("Hand over Lamp", &order=...), tapping Buying jumped
 * straight back to Selling, because the order link stayed in the address and useLinkedOrderOutcome moved the tab to
 * the order's side again. A tab switch now takes off every "open this one thing" link: the order, the offer, and the
 * two chats, along with the view and the status filter it already dropped.
 */
const TAB_SWITCH_DROPS = ["view", "status", "order", "offer", "talk", "order_talk"] as const;

export function tabSwitchParams(p: URLSearchParams, tab: string): URLSearchParams {
  const next = new URLSearchParams(p);
  for (const k of TAB_SWITCH_DROPS) next.delete(k);
  if (tab === "browse") next.delete("tab");
  else next.set("tab", tab);
  return next;
}
