import type { GiftCardRow } from "./types";

const LIVE = new Set(["sent", "available", "reserved"]);
const cents = (amount: number) => Math.round(Number(amount) * 100);

/**
 * FTU-1383: a row is a split leftover only when a partial use made it. Rows a
 * cancelled job or Declutter order put back also carry parent_credit_id, but
 * that money came back; it never "paid for a job or purchase".
 */
export function isSplitLeftover(row: GiftCardRow): boolean {
  return !!row.parent_credit_id && !row.restored_from_job_id && !row.restored_from_declutter_order_id;
}

/**
 * FTU-1383: what a partly used gift actually spent and what its live leftover
 * rows still hold, in cents. The tax-due, Shops and Declutter splits lower the
 * parent to what it paid (the child carries a split_for_* id); the settled job
 * split keeps the parent at face value, so its leftover comes off "used".
 * Null when nothing is left.
 */
export function giftSplitSummary(parent: GiftCardRow, rows: GiftCardRow[]): { usedCents: number; leftCents: number } | null {
  const kids = rows.filter((c) => c.parent_credit_id === parent.id && isSplitLeftover(c));
  const leftCents = kids.filter((c) => LIVE.has(c.status)).reduce((sum, c) => sum + cents(c.amount), 0);
  if (leftCents <= 0) return null;
  const keptFace = kids
    .filter((c) => !c.split_for_job_id && !c.split_for_shop_order_id && !c.split_for_declutter_order_id)
    .reduce((sum, c) => sum + cents(c.amount), 0);
  const usedCents = cents(parent.amount) - keptFace;
  return { usedCents: Math.max(0, usedCents), leftCents };
}
