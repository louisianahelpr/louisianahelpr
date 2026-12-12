/**
 * Declutter checkout amounts, the same rule the server freezes in
 * declutter_start_checkout (declutter_buyer_fee_cents) and the
 * declutter_orders_premium_rule constraint enforces. Owner decision F1
 * (docs/specs/louisiana-hub-roadmap.md, 2026-10-14) replaced rows 20-21: the
 * buyer's fee is 5% of the item total + 70 cents, once per seller checkout
 * (row 38), and the card cost comes out of it (the buyer sees one number). The
 * seller keeps every cent of the item prices (row 22); no tax on a casual
 * seller's sale (row 54). The server's numbers are the ones charged; this is the
 * preview the cart shows before checkout starts.
 */
const BUYER_FEE_RATE = 0.05;
const BUYER_FEE_FIXED_CENTS = 70;

/**
 * F236/F258 (audit 11-10): Help and the Terms name the buyer's fee from THESE numbers, the ones checkoutAmounts
 * charges, never a hand-typed copy. Owner 11-07: Declutter shows its fee (the 10-25 no-fee-words rule stays for Jobs).
 */
export const DECLUTTER_BUYER_FEE_PERCENT = Math.round(BUYER_FEE_RATE * 100);
export const DECLUTTER_BUYER_FEE_FIXED_CENTS = BUYER_FEE_FIXED_CENTS;
/**
 * "5% of the item price and of any shipping or seller delivery charge, plus 70 cents" (owner 2026-12-11 5:20 PM, "Fix
 * them to match": the fee is figured on the postage of a shipped order and on a seller delivery charge too, as
 * declutter_buyer_fee_cents_seller_delivery and the shipping checkout charge it; a Helpr delivery is not in it).
 */
export const DECLUTTER_BUYER_FEE_WORDS = `${DECLUTTER_BUYER_FEE_PERCENT}% of the item price and of any shipping or seller delivery charge, plus ${
  DECLUTTER_BUYER_FEE_FIXED_CENTS < 100 ? `${DECLUTTER_BUYER_FEE_FIXED_CENTS} cents` : `$${(DECLUTTER_BUYER_FEE_FIXED_CENTS / 100).toFixed(2)}`
}`;

export function checkoutAmounts(itemPricesCents: number[]): { itemsCents: number; premiumCents: number; totalCents: number } {
  const itemsCents = itemPricesCents.reduce((a, b) => a + b, 0);
  // Postgres round() on numeric rounds half away from zero; Math.round agrees for positives.
  const premiumCents = Math.round(itemsCents * BUYER_FEE_RATE) + BUYER_FEE_FIXED_CENTS;
  return { itemsCents, premiumCents, totalCents: itemsCents + premiumCents };
}

/**
 * What Buy now on one item costs at checkout, in cents: the price plus the
 * buyer's fee, from checkoutAmounts (the same rule declutter_start_checkout
 * freezes). The Buy now button shows this, never the bare price (Cowork design
 * audit 2026-10-20, D6). Buying more from the same seller shares one 70c.
 */
export function buyNowTotalCents(priceCents: number): number {
  return checkoutAmounts([priceCents]).totalCents;
}

/** The lowest offer the server accepts (row 58): at least half the current price, in whole cents. */
export function minOfferCents(currentPriceCents: number): number {
  return Math.max(100, Math.ceil(currentPriceCents / 2));
}

/**
 * VD2 item 3 (owner 12-12): how many offers one buyer may make on one item in 24 hours, the server's B27 rule in
 * declutter_make_offer (offer_rate_limited). The offer sheet says it up front. src/test/vd2Items1to5.test.tsx reads
 * the live definition of declutter_make_offer and fails if the two ever differ.
 */
export const OFFERS_PER_ITEM_PER_DAY = 3;

/** The offer sheet's quick chips (owner 11-07, Vinted review): "10% off" and "20% off" the current price. */
export const OFFER_CHIP_PERCENTS = [10, 20] as const;

/**
 * What a "N% off" chip offers, in whole cents (rounded to the cent), or null when the server would refuse it: under
 * the lowest offer (minOfferCents) or not under the price. The server checks again (declutter_make_offer).
 */
export function offerChipCents(currentPriceCents: number, percentOff: number): number | null {
  const cents = Math.round((currentPriceCents * (100 - percentOff)) / 100);
  return cents >= minOfferCents(currentPriceCents) && cents < currentPriceCents ? cents : null;
}

/**
 * Audit 11-30 #6 (High): the buyer types an offer in the ONE price they see, fee included (owner 11-27, "One price, fee
 * included"), and the offer sent is the item price under it: the largest item price whose one-item checkout total
 * (buyNowTotalCents) is at most what they typed, so the buyer never pays more than the figure they entered. The
 * inverse of buyNowTotalCents; 0 when the typed figure is under the fixed 70 cents. The server still checks the
 * result against the price and the half-price floor (declutter_make_offer).
 */
export function offerCentsFromBuyerTotal(totalCents: number): number {
  if (!Number.isFinite(totalCents) || totalCents < BUYER_FEE_FIXED_CENTS) return 0;
  let p = Math.max(0, Math.floor((totalCents - BUYER_FEE_FIXED_CENTS) / (1 + BUYER_FEE_RATE)) + 2);
  while (p > 0 && buyNowTotalCents(p) > totalCents) p--;
  return p;
}

/** An item price as the fee-included figure for an amount box ("24.33"), the inverse of offerCentsFromBuyerTotal. */
export const buyerTotalInputDollars = (priceCents: number) => centsToDollars(buyNowTotalCents(priceCents));

/** Dollars as typed -> whole cents, or null. */
export function dollarsToCents(v: string): number | null {
  const n = Number(v.replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

/** Cents -> dollars for an input ("38", "38.50"). */
export const centsToDollars = (c: number) => (c / 100).toFixed(2).replace(/\.00$/, "");

/** "$12.50" -> 1250; null for anything that is not a positive amount with at most 2 decimals. */
export function dollarsInputToCents(raw: string): number | null {
  const t = raw.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const cents = Math.round(Number(t) * 100);
  return cents > 0 ? cents : null;
}
