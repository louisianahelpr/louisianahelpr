import type { MyOffer } from "@/lib/declutter/api";
import { formatPrice } from "@/lib/declutter/distance";
import { t as tr } from "@/lib/i18n/language";
import { oneItemTotalCents, oneItemTotalDollars } from "./BuyerPrice";
import "@/lib/i18n/enOfferCards";

/**
 * NIGHT-SELL-offers,sale-4: the counter box took any number ($1 and $99 on a $45 item) and said nothing. The range is
 * the server's (declutter_respond_offer, 20261029162620): at least $1 and at most the price now; a buyer's at least half
 * the price now; never the amount already on the table (that is Accept).
 */
export function counterRange(o: Pick<MyOffer, "my_side" | "current_price_cents" | "amount_cents">): { min: number; max: number } {
  // Audit 11-10 F355: inside the server's range, a counter also has to MOVE the other way: the seller's above the
  // buyer's offer on the table, the buyer's below the seller's counter (a price equal to it is Accept, one past it is
  // nonsense: "$10" to someone who already offered $13.50).
  const serverMin = o.my_side === "buyer" ? Math.max(100, Math.ceil(o.current_price_cents / 2)) : 100;
  const serverMax = o.current_price_cents;
  const min = o.my_side === "seller" ? Math.min(serverMax, Math.max(serverMin, o.amount_cents + 1)) : serverMin;
  const max = o.my_side === "buyer" ? Math.max(min, Math.min(serverMax, o.amount_cents - 1)) : serverMax;
  return { min, max };
}

/**
 * Area 06 M8 (11-18): the range as it is SAID, in whole dollars inside the real one ("Between $33 and $40", not
 * "$32.01"). Display only: counterProblem still checks the exact range the server takes.
 */
export function shownRange(o: Pick<MyOffer, "my_side" | "current_price_cents" | "amount_cents">): { min: string; max: string } {
  const range = counterRange(o);
  // Audit 11-30 #38: the buyer's range is said in the fee-included figures they type.
  const min = o.my_side === "buyer" ? oneItemTotalCents(range.min) : range.min;
  const max = o.my_side === "buyer" ? oneItemTotalCents(range.max) : range.max;
  const minW = Math.ceil(min / 100) * 100;
  const maxW = Math.floor(max / 100) * 100;
  return minW <= maxW ? { min: formatPrice(minW), max: formatPrice(maxW) } : { min: formatPrice(min), max: formatPrice(max) };
}

/** Why a typed counter can't be sent, in words; null when it can. */
export function counterProblem(o: Pick<MyOffer, "my_side" | "current_price_cents" | "amount_cents">, cents: number | null): string | null {
  if (cents === null) return null;
  // lh-money-escrow note (11-30): a buyer's typed figure under the fixed 70c converts to a $0 item price; say the range.
  if (cents === 0) return tr("dof.mustBeBetween", shownRange(o));
  const { min, max } = counterRange(o);
  if (o.my_side === "seller" && cents <= o.amount_cents && cents >= 100) return tr("dof.alreadyOffered", { amount: formatPrice(o.amount_cents) });
  if (o.my_side === "buyer" && cents >= o.amount_cents && cents <= o.current_price_cents) return tr("dof.askingLess", { amount: oneItemTotalDollars(o.amount_cents) });
  if (cents < min || cents > max) return tr("dof.mustBeBetween", shownRange(o));
  return null;
}
