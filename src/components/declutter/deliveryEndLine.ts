/**
 * DEC-201 (fix queue 1203, Q1-18): the line under a Helpr's finished delivery. Four server paths close a task as
 * 'failed', each with its own close_note, and helpr_my_tasks names which (end_reason); a no-fault return confirms the
 * task with no drop-off ('returned_paid'). The card said "Decided as damaged in delivery" for all four.
 */
import { t as tl } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclDeliver";
import type { MyTask } from "@/lib/helprTasks/api";

const PAID_FOR_TRIP: ReadonlyArray<MyTask["payout_status"]> = [null, "pending", "succeeded", "settled_by_hand"];

export function myTaskEndLine(
  t: Pick<MyTask, "status" | "payout_status" | "end_reason">,
  confirmedPayLine: (s: MyTask["payout_status"]) => string,
): string {
  if (t.status === "confirmed") {
    if (t.end_reason !== "returned_paid") return confirmedPayLine(t.payout_status);
    // Never "Delivered." for a delivery that went back to the seller, whatever the payout's state.
    if (PAID_FOR_TRIP.includes(t.payout_status ?? null)) return tl("ddv.q118.endReturnedPaid");
    if (t.payout_status === "failed") return tl("ddv.q118.endReturnedFailed");
    if (t.payout_status === "nothing_due") return tl("ddv.q118.endReturnedNothingDue");
    return tl("ddv.q118.endReturnedHeld");
  }
  if (t.status === "cancelled") return tl("ddw.q518.endCancelled");
  if (t.status !== "failed") return tl("ddw.q518.endClosedNoPay");
  switch (t.end_reason) {
    case "damaged":
      return tl("ddv.q118.endDamaged");
    case "helpr_fault":
      return tl("ddv.q118.endHelprFault");
    case "buyer_collected":
      return tl("ddv.q118.endBuyerCollected");
    case "back_with_seller":
      return tl("ddv.q118.endBackWithSeller");
    default:
      return tl("ddv.q118.endClosedUnpaid");
  }
}
