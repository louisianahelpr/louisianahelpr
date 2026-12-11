import type { CartLine } from "@/lib/declutter/api";

/**
 * Trades audit 11-08 #2: a trade line's price reads "Trade", never "Free". Its own file (11-18 train, Q178): the item
 * page's offer panel (DeclutterYourOffer) needs only this, and importing it from DeclutterCartWords put the checkout
 * card words and their dictionary (enDeclBuy) on every cold public item page. DeclutterCartWords re-exports it.
 */
export const isTradeLine = (l: Pick<CartLine, "source">): boolean => l.source === "swap";

/**
 * One checkout card per seller (the cart). A line still waiting for checkout always has its seller (an account with a line
 * in flight cannot be deleted). Trades audit 11-08 #8: a seller's $0 lines check out apart (declutter_checkout_free takes
 * only them whenever one is waiting, a trade or a free claim; a priced line from the same seller is its own card checkout, after the trade
 * pickup. FTU-1761: a seller's free claims (not trades) never share a card with their priced lines either: the paid
 * checkout leaves them out (declutter_start_checkout), so they get their own all-free card, with none of the paid card's
 * deadline or strike words.
 */
export function groupCartLines(waiting: readonly CartLine[]): { bySeller: Map<string, CartLine[]>; tradeSellers: Set<string | null> } {
  const bySeller = new Map<string, CartLine[]>();
  const tradeSellers = new Set(waiting.filter(isTradeLine).map((l) => l.seller_id));
  const pricedSellers = new Set(waiting.filter((l) => l.price_cents > 0).map((l) => l.seller_id));
  for (const l of waiting) {
    if (!l.seller_id) continue;
    const split = tradeSellers.has(l.seller_id) ? (l.price_cents === 0 ? "trade" : "paid")
      : pricedSellers.has(l.seller_id) ? (l.price_cents === 0 ? "free" : "paid") : null;
    const key = split ? `${l.seller_id}:${split}` : l.seller_id;
    bySeller.set(key, [...(bySeller.get(key) ?? []), l]);
  }
  return { bySeller, tradeSellers };
}
