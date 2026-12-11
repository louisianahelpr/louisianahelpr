import type { CartLine, MyOffer } from "./api";
import { offerLive } from "./tabs";

type LapseCartLine = Pick<CartLine, "item_id" | "my_side" | "status">;

/**
 * DEC-113 / DEC-121 / FTU-1779: what became of an ACCEPTED offer, read from its cart lines (the cart read AcceptedOfferNext
 * uses). "waiting" = still in the cart; "paid" = bought (the order card says the rest); "letGo" = the buyer took it out;
 * "tookDown" = the seller cancelled it; null = unknown (cart not read, or no line), so the chip keeps saying "Accepted".
 */
export type AcceptedOutcome = "waiting" | "paid" | "letGo" | "tookDown";
export function acceptedOutcome(o: Pick<MyOffer, "status" | "item_id" | "my_side">, cart: readonly LapseCartLine[] | undefined): AcceptedOutcome | null {
  if (o.status !== "accepted" || !cart) return null;
  const mine = cart.filter((l) => l.item_id === o.item_id && l.my_side === o.my_side);
  if (mine.some((l) => l.status === "in_cart")) return "waiting";
  if (mine.some((l) => l.status === "paid")) return "paid";
  if (mine.length > 0 && mine.every((l) => l.status === "removed")) return "letGo";
  if (mine.length > 0 && mine.every((l) => l.status === "cancelled_by_seller" || l.status === "removed")) return "tookDown";
  return null;
}

/** DEC-105: an offer still marked open whose answer-by time has passed (the sweep has not closed it yet). */
export const offerPastDue = (o: Pick<MyOffer, "status" | "respond_by">) => o.status === "open" && !offerLive(o);

