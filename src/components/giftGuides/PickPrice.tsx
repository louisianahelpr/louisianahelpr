import { giftGuides as G } from "@/content/giftGuides";
import type { CatalogPick } from "@/content/giftGuideCatalog";
import { pickPriceCurrent, pickPriceShown, shownDollars } from "@/lib/pickPriceShown.mjs";

/**
 * Prices on gift-guide picks (owner 11-18): "~$24" beside Shop on a pick with a checked price, and one "Prices as of
 * Nov 18, may change" note per list. AMAZON TOO since owner 2026-11-21 ~12:05 PM ("each item also needs a price"):
 * warned in a pop-up that Amazon allows prices only from its PA-API feed and that showing them risks the Associates
 * account, she chose "Show Amazon prices anyway". An Amazon pick's price is the one captured from her own saved list.
 * A price older than PRICE_MAX_AGE_DAYS on the day the page opens reads with the day we checked it ("~$24 on Nov 24"), so a
 * file nobody re-imported never passes an old price off as today's (audit 12-27 PUB-01). The rule (and the rounding) lives in src/lib/pickPriceShown.mjs, shared with the guide's JSON-LD; holiday
 * audit 1121 (High) moved its limit from 3 to 30 days so the Nov 21 prices do not go blank the week of Black Friday.
 * Guard: src/test/giftGuidePrices.test.tsx.
 */
const todayInLouisiana = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());

/** Whether a pick shows its price today. */
export const showsPrice = (pick: CatalogPick, today: string = todayInLouisiana()): boolean => pickPriceShown(pick.price, pick.priceAt, today);

/** "~$24" (rounded to the dollar, at least $1), "~$24 on Nov 24" for an older check, or nothing. */
export function PickPrice({ pick }: { pick: CatalogPick }) {
  const today = todayInLouisiana();
  if (!showsPrice(pick, today)) return null;
  return (
    <span className="gg-price" data-gift-price="">
      {pick.priceFrom ? G.priceFrom(shownDollars(pick.price)) : G.priceApprox(shownDollars(pick.price))}
      {!pickPriceCurrent(pick.price, pick.priceAt, today) && <span className="gg-price-day" data-gift-price-day="">{` ${G.priceOnDay(pick.priceAt as string, today)}`}</span>}
    </span>
  );
}

/** The list's one price note (the span of the shown prices' check days, audit 11-30 #106), or nothing when no row shows a price. */
export function PricesAsOf({ picks }: { picks: CatalogPick[] }) {
  const today = todayInLouisiana();
  const days = picks.filter((p) => showsPrice(p, today)).map((p) => p.priceAt as string).sort();
  if (days.length === 0) return null;
  return <p className="gg-price-note" data-gift-prices-as-of="">{G.pricesAsOf(days[0], days[days.length - 1])}</p>;
}

/**
 * Fix queue 1203 Q3-02 (V-011, V-024): the line at the top of a guide's list: who picked the gifts and where a tap goes,
 * then what "~$24" means and the list's check days (the same span as PricesAsOf), or nothing for an empty list.
 */
export function GuideAbout({ picks }: { picks: CatalogPick[] }) {
  if (picks.length === 0) return null;
  const today = todayInLouisiana();
  const days = picks.filter((p) => showsPrice(p, today)).map((p) => p.priceAt as string).sort();
  return (
    <p className="gg-price-note" data-gift-guide-about="">
      {G.guideAbout}{days.length > 0 && <>{" "}{G.guidePricesAbout(days[0], days[days.length - 1])}</>}
    </p>
  );
}
