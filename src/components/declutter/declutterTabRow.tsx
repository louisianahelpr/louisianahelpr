/**
 * V-202 (audit 12-3): a first-time member could not tell what Deliver, Wanted and Free were on Declutter's tab row.
 * The names stay one word (owner 10-19/10-28/10-30, guarded), so each of those three tab buttons carries one plain
 * line as its title and aria-description (SectionTabs' `hint`). Deliver and Wanted open on their own intro
 * (DeliverExplainer, WantedIntro); Free had none, so it opens on FreeTabIntro, the same line in muted text.
 * Kept out of DeclutterHomeView.tsx (componentSizeRatchet). Guard: src/test/fixQueue1203/q3-19.test.tsx.
 */
import type { MsgKey } from "@/lib/i18n/en";
import { useLanguage } from "@/lib/i18n/language";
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

/** Free's first line: what the tab is, in muted text above the list. */
export function FreeTabIntro() {
  const { t } = useLanguage();
  return <p data-tab-intro="free" className="text-ds-13 text-muted-foreground">{t("decl.tabHint.free")}</p>;
}
