/**
 * BUY-36 / FTU-1163: where a delivery the Helpr can't finish stands, in the buyer's or the seller's words. Words only
 * (no React, no Supabase), so the buyer's order card head (BuyingOrders) can say it as its one status line while the
 * delivery panel (DeliveryCantFinish, DeclutterDeliveryViews) is still lazy.
 */
import type { TaskView } from "@/lib/helprTasks/api";

const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** What the buyer gets back when nobody is at fault (owner 10-30: the buyer bears the card fee, and the screen says so). */
const NOBODYS_FAULT_REFUND =
  "You'd get back what you paid, less what the delivery cost, which pays the Helpr for the trip, and less the small part the card network kept for the payment, which it doesn't give back.";

/** The buyer's and the seller's line on the delivery card, while it is reported. */
export function cantFinishLine(v: TaskView, side: "buyer" | "seller", who: string): string | null {
  const by = (iso?: string | null) => (iso ? when(iso) : "soon");
  switch (v.stuck_stage) {
    case "waiting_fix":
      return side === "buyer"
        ? `${who} can't finish this delivery yet. Fix it by ${by(v.stuck_fix_by)} and they try once more. If it isn't fixed, it goes back to the seller and the sale is cancelled. ${NOBODYS_FAULT_REFUND}`
        : `${who} can't finish this delivery yet. The buyer has until ${by(v.stuck_fix_by)} to fix it.`;
    case "retrying":
      return `${who} is trying the delivery once more.`;
    case "returning":
      if (v.stuck_fault === "helpr") {
        return side === "buyer"
          ? `${who} can't finish this delivery and has to take it back to the seller by ${by(v.stuck_return_by)}.`
          : `${who} can't finish this delivery and has to bring it back to you by ${by(v.stuck_return_by)}.`;
      }
      return side === "buyer"
        ? `This delivery couldn't be finished, so it goes back to the seller and the sale is cancelled. ${NOBODYS_FAULT_REFUND}`
        : `${who} couldn't leave it, and brings it back to you by ${by(v.stuck_return_by)}.`;
    case "returned":
      return side === "buyer" ? `${who} says it's back with the seller. We're waiting for the seller to confirm.` : null;
    case "awaiting_choice":
      return side === "buyer" ? `It's back with the seller. Choose what happens by ${by(v.stuck_choice_by)}, or Louisiana Helpr decides.` : "It's back with you. We're waiting for the buyer to choose.";
    case "collecting":
      return side === "buyer" ? `You're collecting it from ${who}: "${v.stuck_collect_note ?? ""}". Tap "I got it" once you have it.` : "The buyer is collecting it from the Helpr.";
    default:
      return null;
  }
}
