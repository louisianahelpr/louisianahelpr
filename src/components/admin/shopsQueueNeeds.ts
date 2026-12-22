/**
 * SHO-456 / SHO-515: which rows of shops_admin_queue wait for a person, shared by Admin > Shops (its Payouts card) and
 * the Shops row's number in the rail. Kept tiny: the rail is in every desktop page's bundle.
 */
type Row = { status: string; attempts: number };

/** On hold, held for review, or failed 3 times or more. Anything else is pending or retrying and pays on the next run. */
export function payoutNeedsAdmin(p: Row & { on_hold: boolean }): boolean {
  return p.on_hold || p.status === "held_for_review" || (p.status === "failed" && p.attempts >= 3);
}

/** A refund is retried this many times, then it stops and waits for a person. */
export const REFUND_MAX_TRIES = 12;

/** Held for review, or out of tries. Anything else is retrying on its own. */
export function refundNeedsAdmin(r: Row): boolean {
  return r.status === "held_for_review" || r.attempts >= REFUND_MAX_TRIES;
}
