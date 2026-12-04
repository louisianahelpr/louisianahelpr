import { giftGuides as G } from "@/content/giftGuides";
import type { CatalogPick } from "@/content/giftGuideCatalog";
import { GiftOut } from "@/pages/info/giftGuides/GiftOut";

/**
 * The guide page's one calm "Some of these gifts ship from Amazon. Try Prime free... (affiliate link)" line (Amazon Associates bounty, lead 11-21;
 * Amazon's rules and amount: src/content/giftGuides.ts `primeTrial`). Drawn once per list, under the picks, only when
 * the rows on screen include an Amazon pick; never on a card. The page's Amazon Associate statement covers it.
 * Guard: src/test/giftGuidePrimeTrial1121.test.tsx.
 */
export function PrimeTrialLink({ picks }: { picks: readonly CatalogPick[] }) {
  if (!picks.some((p) => p.store === "amazon")) return null;
  return (
    <p className="gg-price-note" data-gift-prime-trial="">
      {G.primeTrial.lead}{" "}
      <GiftOut href={G.primeTrial.href} className="gg-prime-trial">{G.primeTrial.label}</GiftOut>{" "}
      {G.primeTrial.tag}
    </p>
  );
}
