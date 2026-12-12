import type { Handover } from "@/lib/declutter/api";

/** PayForSeller's props (DeclutterTradeViews.tsx), kept here so the checkout component stays under the 600-line cap. */
export type PayForSellerProps = {
  sellerId: string; itemsTotalCents: number; totalCents: number; porchOk: boolean; onBack: () => void;
  /**
   * Audit 11-10 F350 (High): the title of this seller's trade still waiting in the cart. declutter_start_checkout
   * (20261103224955) links EVERY in_cart line of the seller into the paid order, and the swap_free_only trigger
   * (20261108195151) then refuses it (trade_checkout_first), so Pay failed every time with only a toast. Pay is off
   * and says why until the trade is confirmed, with a jump to its card.
   */
  tradeFirst?: string | null;
  /** DEC-122: until when Pay works (payUntilOf); after it Pay is off and says so. */
  payUntil?: string | null;
  /** DEC-123: this buyer's open order with this seller (awaiting payment), whose page may carry a gift set aside. */
  openOrderId?: string | null;
  /** B-1: this checkout was just paid and the cart has not caught up: Pay stays off. */
  held?: boolean;
  /** Owner 2026-10-28: the ways every item in this checkout allows (null = older items: every way). */
  ways?: Handover[] | null;
  /** Q2427: the bundle discount on the paid items (0 when none); totalCents is already after it. */
  discountCents?: number;
  /** FTUD-79: the bundle discount is still loading or failed to load (bundleDiscountWait): Pay waits, with a retry. */
  discountWait?: "loading" | "failed" | null;
  onDiscountRetry?: () => void;
  /** B110: an item of this checkout, to read the seller's pickup times (declutter_item_pickup_windows). */
  itemId?: string | null;
  /** A3-53: every item of this checkout, to mark the size the delivery is priced at before any quote. Shipping S3: and to ask whether all of them can ship. */
  itemIds?: string[];
  /** Board 161: how many items this one checkout covers (one service fee for all of them; owner 11-07 shows it as a line). */
  itemCount?: number;
};
