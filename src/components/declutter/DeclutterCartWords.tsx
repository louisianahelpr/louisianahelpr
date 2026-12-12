/**
 * DA-4 (Declutter audit 2026-10-30): a free claim is not a purchase. The claimer's Buying tab read "Your cart · 1 to
 * check out" over a "Checkout" card for a free item nobody pays for. These are the words CartView uses: give-away
 * words when the lines are all free, the cart words otherwise. A line is free when its price is 0 (a CHECK keeps a
 * free listing's price and current price at 0 together; the cart line copies it).
 */
import type { CartLine } from "@/lib/declutter/api";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclPanels";
import "@/lib/i18n/enDeclBuy";
import { itemPriceLabel } from "@/lib/declutter/distance";
import { isTradeLine as isTrade } from "@/lib/declutter/tradeLine";
import { buyerPriceLabel } from "./BuyerPrice";

/** The cart section's title and its count words: "Claimed · 1 to choose a pickup" when every waiting line is free. */
export function cartSectionWords(waiting: CartLine[]): { title: string; todoWords: string } {
  const claimsOnly = waiting.length > 0 && waiting.every((l) => l.price_cents === 0);
  // Trades audit 11-08 #2: a trade is not a claim. All trades: "Trades"; trades and claims together: "To pick up".
  const trades = waiting.filter((l) => l.source === "swap").length;
  if (claimsOnly && trades > 0) return { title: trades === waiting.length ? t("dbuy.cart.trades") : t("dbuy.cart.toPickUp"), todoWords: t("dbuy.cart.toChoose") };
  return claimsOnly ? { title: t("dbuy.cart.claimed"), todoWords: t("dbuy.cart.toChoose") } : { title: t("dbuy.cart.yours"), todoWords: t("dbuy.cart.toCheckOut") };
}

/** Trades audit 11-08 #2: a trade line's price reads "Trade", never "Free" (src/lib/declutter/tradeLine.ts). */
export { isTradeLine } from "@/lib/declutter/tradeLine";

/**
 * Audit 12-1 #43: a cart line's price. A one-item checkout shows the buyer's one price, fee included (the figure on
 * the card, Buy now and Pay); with 2+ items the one service fee is charged once on the total, so each line is the
 * item price and the breakdown below adds the fee. Display only: no amount charged changes.
 */
export function cartLinePriceLabel(l: Pick<CartLine, "price_cents" | "source">, lineCount: number, tradeWord: string, freeWord: string): string {
  if (isTrade(l)) return tradeWord;
  return lineCount === 1 ? buyerPriceLabel(l.price_cents, freeWord) : itemPriceLabel(l.price_cents);
}

/** FTUD-315: what the cart's line prices are: one item with its fee, or (2+ items) the seller's prices. */
export function cartPriceColumnLabel(lineCount: number): string {
  return lineCount === 1 ? t("dbuy.cart.colPrice") : t("dbuy.cart.colSeller");
}

/** One seller's card: its heading, and (2+ items) what the items share. */
function checkoutCardWords(allFree: boolean, count: number, trade: boolean, sellerName: string | null): { heading: string; shared: string } {
  if (trade) {
    return { heading: count > 1 ? t("dbuy.card.tradeMany", { n: count }) : t("dbuy.card.tradeOne"), shared: t("dbuy.card.tradeShared") };
  }
  if (allFree) {
    return { heading: count > 1 ? t("dbuy.card.freeMany", { n: count }) : t("dbuy.card.freeOne"), shared: t("dbuy.card.freeShared") };
  }
  // FTUD-13: a paid card names its seller ("From Ann S.: 2 items"), so two cards read as two sellers and two payments.
  if (sellerName) {
    return { heading: count > 1 ? t("dbuy.card.fromMany", { name: sellerName, n: count }) : t("dbuy.card.fromOne", { name: sellerName }), shared: t("dbuy.card.paidShared") };
  }
  return { heading: count > 1 ? t("dbuy.card.paidMany", { n: count }) : t("dbuy.card.paidOne"), shared: t("dbuy.card.paidShared") };
}

/**
 * FTUD-13: with paid items from 2+ sellers, the line under "Your cart" that says each seller is its own payment with its
 * own fee (the buyer fee is charged per checkout), so paying one card is not read as paying for everything. Null otherwise.
 */
export function multiSellerNote(paidCheckouts: number): string | null {
  return paidCheckouts >= 2 ? t("dbuy.cart.multiSeller", { n: paidCheckouts }) : null;
}

/** The heading of one seller's card in the cart, and (2+ items) the line saying what they share. */
export function CheckoutCardHead({ allFree, count, trade = false, sellerName = null }: { allFree: boolean; count: number; trade?: boolean; sellerName?: string | null }) {
  const w = checkoutCardWords(allFree, count, trade, sellerName);
  return (
    <>
      <h3 className="text-base font-semibold">{w.heading}</h3>
      {(count > 1 || trade) && <p className="text-ds-13 text-muted-foreground">{w.shared}</p>}
    </>
  );
}
