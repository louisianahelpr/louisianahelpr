/**
 * VD-8 (owner 12-11): one short safety line on Baby and kids and Toys and games listings, shown to buyers on the item
 * page and to sellers while listing. It is a reminder only and blocks nothing.
 */
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";

/** The categories the line shows on (src/lib/declutter/categoryIcons.ts keys). */
export const KIDS_SAFETY_CATEGORIES: ReadonlySet<string> = new Set(["baby_kids", "toys_games"]);
export const CPSC_RECALLS_URL = "https://www.cpsc.gov/Recalls";

export function KidsSafetyLine({ category, seller }: { category: string; seller: boolean }) {
  if (!KIDS_SAFETY_CATEGORIES.has(category)) return null;
  return (
    <p className="pt-2 text-ds-13 text-muted-foreground" data-kids-safety={seller ? "seller" : "buyer"}>
      {t(seller ? "decl.safety.seller" : "decl.safety.buyer")}{" "}
      <a href={CPSC_RECALLS_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-[hsl(var(--sage-ink))] underline">
        {t("decl.safety.link")}
      </a>
    </p>
  );
}
