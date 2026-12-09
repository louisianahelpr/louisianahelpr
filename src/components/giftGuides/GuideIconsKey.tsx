import { giftGuides as G } from "@/content/giftGuides";
import type { CatalogPick } from "@/content/giftGuideCatalog";
import { amazonCartUrl } from "@/lib/retailerCart";

/**
 * Fix queue 1203 Q3-11 (V-025): one quiet line above a guide's list that says what a card's small buttons do (the
 * heart and the cart had no words, and the cart sits on some cards only). The cards keep the owner's layout (heart and
 * cart on the photo, owner 11-22; "shop similar" left of the cart, owner 11-23); this only explains them. The cart part
 * shows only when a row on the list has the Amazon cart, the "shop similar" part only when a row has similar items.
 */
export function GuideIconsKey({ picks, similar = true }: { picks: readonly CatalogPick[]; similar?: boolean }) {
  if (picks.length === 0) return null;
  const cart = picks.some((p) => amazonCartUrl([p.href]) !== null);
  const dupes = similar && picks.some((p) => (p.dupes?.length ?? 0) > 0);
  return (
    <p className="gg-price-note" data-gift-icons-about="">
      {G.guideIconsHeart}
      {cart && <>{" "}<span data-gift-icons-cart="">{G.guideIconsCart}</span></>}
      {dupes && <>{" "}<span data-gift-icons-similar="">{G.guideIconsSimilar}</span></>}
    </p>
  );
}
