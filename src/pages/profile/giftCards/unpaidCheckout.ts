import type { GiftCardRow } from "./types";

/**
 * V-345: a gift whose Stripe checkout closed unpaid. The webhook stamps status 'expired' with payment_status
 * 'abandoned' (20261025161801); rows from before then still read 'pending'. Nothing was charged and no card was
 * ever made, so it must not read "Expired" beside "Never expires": the sender sees "Not paid", the recipient
 * never sees it at all.
 */
export function isUnpaidCheckout(row: Pick<GiftCardRow, "status" | "payment_status">): boolean {
  return row.status === "expired" && (row.payment_status === "abandoned" || row.payment_status === "pending");
}

/** PRO-08 (audit 12-27): saved when the sender opened the card page, not paid for (yet). */
export function isAwaitingPayment(row: Pick<GiftCardRow, "payment_status">): boolean {
  return row.payment_status === "pending";
}
