/**
 * DEC-082 (deep audit 12-03): declutter_make_offer can answer at once for a seller with "Answer offers for me" on. At
 * or above their lowest price it ACCEPTS (the item is reserved for the buyer, on a 24-hour checkout clock that ends in
 * a strike); below it, it COUNTERS at the lowest price. The RPC returns only the offer id (old app builds read that),
 * so the buyer's screen reads its own offers and cart again and looks the new offer up, instead of always saying
 * "the seller has 48 hours".
 */
import type { CartLine, MyOffer } from "./api";

export type OfferOutcome =
  | { kind: "sent" }
  | { kind: "accepted"; checkoutBy: string }
  | { kind: "countered"; offerId: string; amountCents: number };

export async function readOfferOutcome(
  offerId: string,
  itemId: string,
  readOffers: () => Promise<MyOffer[]>,
  readCart: () => Promise<CartLine[]>,
): Promise<OfferOutcome> {
  try {
    const [offers, cart] = await Promise.all([readOffers(), readCart()]);
    const mine = offers.find((o) => o.offer_id === offerId && o.my_side === "buyer");
    if (mine?.status === "accepted") {
      const line = cart.find((l) => l.item_id === itemId && l.my_side === "buyer" && l.status === "in_cart");
      if (line) return { kind: "accepted", checkoutBy: line.checkout_by };
    }
    if (mine?.status === "open" && mine.awaiting === "buyer") {
      return { kind: "countered", offerId, amountCents: mine.amount_cents };
    }
  } catch (err) {
    // Not silent: the offer itself went through, so the plain "Offer sent" sheet is shown and the reason is logged.
    console.warn("[declutter] could not read the offer's answer after sending it", err);
  }
  return { kind: "sent" };
}
