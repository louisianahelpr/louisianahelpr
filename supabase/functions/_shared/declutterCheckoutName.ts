/**
 * The name the buyer reads on Stripe's Declutter payment page (audit 1a #15,
 * 2026-10-29: one page read "Pay Helpr $15.30", another "Declutter purchase
 * $26.95"). The purchase line always carries what the buyer is buying: the
 * item's own title, or the first title and how many more for a bundle.
 * "Declutter purchase" is only the fallback when no title could be read.
 *
 * Pure (no Deno, no network) so vitest can prove it: src/test/declutterCheckoutName.test.ts.
 */

/** The fallback when the order's titles could not be read. */
export const DECLUTTER_CHECKOUT_FALLBACK_NAME = "Declutter purchase";

/* Titles are 3-80 characters in SQL (declutter_items.title CHECK), so the name stays one short line. */

export function declutterCheckoutLineName(titles: ReadonlyArray<string | null | undefined>): string {
  const clean = titles
    .map((t) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim() : ""))
    .filter((t) => t.length > 0)
    .sort((a, b) => a.localeCompare(b));
  if (clean.length === 0) return DECLUTTER_CHECKOUT_FALLBACK_NAME;
  const first = clean[0];
  const more = clean.length - 1;
  return more === 0 ? first : `${first} + ${more} more ${more === 1 ? "item" : "items"}`;
}

/**
 * The purchase lines on Stripe's Declutter payment page (owner 2026-12-12, pop-up, FTU-1083): the app shows the item
 * price and the service fee as two lines, so the Stripe page does too. The cents are the order's own frozen
 * items_cents and premium_cents, never recomputed: the lines always add up to exactly items + premium, so the page's
 * amount_total (and the total check in declutter-checkout) is unchanged. A zero fee, or an order with no item cents,
 * keeps the one combined line (Stripe is never sent a $0 line).
 *
 * Guards: src/test/declutterOwnerDecisions1212.test.tsx, src/test/edge/declutter-payments.test.ts ("owner 12-12").
 */

/** The name of the fee line on Stripe's page, the same "service fee" the app and the Terms use. */
export const DECLUTTER_SERVICE_FEE_LINE_NAME = "Service fee";

export interface DeclutterPurchaseLine {
  name: string;
  cents: number;
}

export function declutterPurchaseLines(itemsCents: number, premiumCents: number, purchaseName: string): DeclutterPurchaseLine[] {
  if (itemsCents > 0 && premiumCents > 0) {
    return [{ name: purchaseName, cents: itemsCents }, { name: DECLUTTER_SERVICE_FEE_LINE_NAME, cents: premiumCents }];
  }
  return [{ name: purchaseName, cents: itemsCents + premiumCents }];
}
