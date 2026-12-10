/**
 * FTU-1274 (fix queue 1203, Q4-62): the buyer's and the seller's line for a delivery the server closed as 'failed'.
 * Four paths close a task that way (helpr_task_view end_reason, the same rule as the Helpr's own list, DEC-201); the
 * order card said "decided as damaged on the way" for all four. Only a delivery decided as damaged says damaged; one
 * whose reason is not known says it was closed, never a reason it may not have had. Words only, no React.
 */
import type { TaskView } from "@/lib/helprTasks/api";
import { wordInLang } from "@/lib/i18n/inLang";

// Land #5225 (12-09): the English rides here (wordInLang; the same words as enDeclDeliver's ddw.q462.* keys, which a
// Spanish reader gets). deliveryHeadStep is on the Buying tab's first screen, and importing enDeclDeliver for these
// eight lines put that whole dictionary (23 KB raw) on it: /declutter?tab=buying 570 -> 578 KB gz, over its budget.

export function customerEndLine(v: Pick<TaskView, "end_reason">, side: "buyer" | "seller", who: string, damaged: string): string {
  const buyer = side === "buyer";
  switch (v.end_reason) {
    case "damaged":
      return damaged;
    case "back_with_seller":
      return buyer
        ? wordInLang("ddw.q462.endBackBuyer", "The delivery couldn't be finished and the item went back to the seller. What happens to your money shows on this order.")
        : wordInLang("ddw.q462.endBackSeller", "The delivery couldn't be finished, so the item came back to you.");
    case "buyer_collected":
      return buyer
        ? wordInLang("ddw.q462.endCollectedBuyer", `You collected it from ${who}.`, { who })
        : wordInLang("ddw.q462.endCollectedSeller", `The buyer collected it from ${who}.`, { who });
    case "helpr_fault":
      return buyer
        ? wordInLang("ddw.q462.endFaultBuyer", `Louisiana Helpr looked into this delivery and found ${who} at fault. What happens to your money shows on this order.`, { who })
        : wordInLang("ddw.q462.endFaultSeller", `Louisiana Helpr looked into this delivery and found ${who} at fault.`, { who });
    default:
      return buyer
        ? wordInLang("ddw.q462.endClosedBuyer", "This delivery was closed before it got to you. What happens to your money shows on this order.")
        : wordInLang("ddw.q462.endClosedSeller", "This delivery was closed before it got to the buyer.");
  }
}
