/**
 * FTU-1274 (fix queue 1203, Q4-62): the buyer's and the seller's line for a delivery the server closed as 'failed'.
 * Four paths close a task that way (helpr_task_view end_reason, the same rule as the Helpr's own list, DEC-201); the
 * order card said "decided as damaged on the way" for all four. Only a delivery decided as damaged says damaged; one
 * whose reason is not known says it was closed, never a reason it may not have had. Words only, no React.
 */
import type { TaskView } from "@/lib/helprTasks/api";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclDeliver";

export function customerEndLine(v: Pick<TaskView, "end_reason">, side: "buyer" | "seller", who: string, damaged: string): string {
  const buyer = side === "buyer";
  switch (v.end_reason) {
    case "damaged":
      return damaged;
    case "back_with_seller":
      return t(buyer ? "ddw.q462.endBackBuyer" : "ddw.q462.endBackSeller");
    case "buyer_collected":
      return t(buyer ? "ddw.q462.endCollectedBuyer" : "ddw.q462.endCollectedSeller", { who });
    case "helpr_fault":
      return t(buyer ? "ddw.q462.endFaultBuyer" : "ddw.q462.endFaultSeller", { who });
    default:
      return t(buyer ? "ddw.q462.endClosedBuyer" : "ddw.q462.endClosedSeller");
  }
}
