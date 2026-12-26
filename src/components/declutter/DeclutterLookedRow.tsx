/**
 * Vinted vs Declutter part 2 #10 (owner 12-12): Browse's "Because you looked at <category>" row, a sideways row of
 * the grid's own cards (as "New this week"), from becauseYouLooked (src/lib/declutter/lookedCategories.ts). Its own
 * chunk (lazy from DeclutterBrowseView), so Browse's first screen downloads none of it; it asks the server nothing.
 */
import type { ReactNode } from "react";
import type { DeclutterItem } from "@/lib/declutter/api";
import { CATEGORY_LABEL } from "@/lib/declutter/categoryIcons";
import type { MsgKey } from "@/lib/i18n/en";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclBrowse";
import "@/lib/i18n/enDeclBrowseHow";
import { DECLUTTER_ROW, DECLUTTER_ROW_FULL, DECLUTTER_ROW_MAP } from "./DeclutterSkeletons";

export default function DeclutterLookedRow({ category, items, card, full, map, firstN }: {
  category: string;
  items: DeclutterItem[];
  card: (item: DeclutterItem, n: number) => ReactNode;
  full: boolean;
  /** The list sits beside the map (desktop). */
  map: boolean;
  /** The slot number of this row's first card (the rows above it come first). */
  firstN: number;
}) {
  const { t } = useLanguage();
  if (items.length === 0) return null;
  const name = CATEGORY_LABEL[category] ? t(`decl.cat.${category}` as MsgKey) : category;
  const title = t("decl.lookedAt", { category: name });
  return (
    <section data-looked-row="" className="space-y-2" aria-label={title}>
      <h2 className="text-base font-semibold">{title}</h2>
      <ul className={full ? DECLUTTER_ROW_FULL : map ? DECLUTTER_ROW_MAP : DECLUTTER_ROW}>
        {items.map((it, n) => (
          <li key={it.id} className="min-w-0 snap-start">{card(it, firstN + n)}</li>
        ))}
      </ul>
    </section>
  );
}
