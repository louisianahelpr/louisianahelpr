/**
 * The price on a Declutter item's link preview (api/share.ts og:title and product:price:amount) and in the seller's
 * share text (listingShare.ts groupPostText, DeclutterShareCard.tsx).
 *
 * Owner 11-30 3:15 PM (audit 11-30 #42; supersedes the 11-20 site polish E "seller's price" choice): the preview shows
 * the buyer's ONE price, fee included ("$26.95" for a $25 item), the same figure the item page shows buyers
 * (BuyerPrice.tsx, owner 11-27 "One price, fee included"). A free item says "Free".
 *
 * The fee rule is restated here because the serverless function imports this file with no TypeScript step (plain
 * dependency-free ESM, like browseShellCards.mjs). It MUST equal src/lib/declutter/money.ts buyNowTotalCents
 * (checkoutAmounts: price + round(5%) + 70c, the rule declutter_start_checkout freezes); the parity guard in
 * src/test/declutterShareCard.test.ts checks every price from 1c to $2,000. Display only: nothing charged changes.
 */

const SHARE_FEE_RATE = 0.05;
const SHARE_FEE_FIXED_CENTS = 70;

/** The one-item, free-pickup checkout total in cents (price + fee); 0 for a free item (no fee rides a $0 line). */
export function shareCardTotalCents(priceCents) {
  if (!Number.isFinite(priceCents) || priceCents <= 0) return 0;
  return priceCents + Math.round(priceCents * SHARE_FEE_RATE) + SHARE_FEE_FIXED_CENTS;
}

/** "Free" for $0, else the fee-included total as exact dollars and cents ("$26.95", "$89.95"), like buyerPriceLabel. */
export function shareCardPriceLabel(priceCents) {
  const total = shareCardTotalCents(priceCents);
  if (total <= 0) return "Free";
  return `$${(total / 100).toFixed(2)}`;
}

/** The fee-included total as product:price:amount wants it ("89.95"); null for a free item (no price to state). */
export function shareCardPriceAmount(priceCents) {
  const total = shareCardTotalCents(priceCents);
  if (total <= 0) return null;
  return (total / 100).toFixed(2);
}
