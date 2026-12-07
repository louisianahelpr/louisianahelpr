/**
 * DEC-200 (fix queue 1203, Q1-18): the one-time setup fee comes out of a delivery Helpr's first delivery payout
 * (helpr_task_payout_take_setup_fee, owner 2026-11-20: kept for delivery Helprs). It is skipped when the payout would
 * then be under $1 (amount - raised - fee < 100), so a pay figure only drops by the fee when the server would take it.
 *
 * `feeCents` is useFirstPayoutFeeCents() (0 once the fee is paid). Returns the first payout's figure and whether the
 * fee comes out of it.
 */
export function firstDeliveryPay(takeHomeCents: number, feeCents: number): { cents: number; feeTaken: boolean } {
  if (feeCents > 0 && takeHomeCents - feeCents >= 100) return { cents: takeHomeCents - feeCents, feeTaken: true };
  return { cents: takeHomeCents, feeTaken: false };
}
