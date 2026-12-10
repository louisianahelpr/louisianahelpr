/**
 * FTU-1163: the buyer order card head's delivery line (moved out of BuyingOrders to keep it under the component size
 * threshold). Words only, no React.
 */
import type { NextStepValue } from "@/components/ui/NextStep";
import type { TaskView } from "@/lib/helprTasks/api";
import { cantFinishLine } from "@/lib/declutter/cantFinishWords";
import { customerEndLine } from "@/lib/declutter/deliveryCustomerEndLine";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";

/**
 * FTU-1163: inside the buyer's order card the delivery panel prints no status line of its own (OrderDeliveryPanel
 * `inCard`), so the head's one line carries what only the panel used to say: the deadline while a Helpr is found, the
 * can't-finish wording, the time it confirms itself after the drop-off, and a delivery decided as damaged. Null:
 * buyerNextStep's own line says it all.
 */
export function deliveryHeadStep(task: TaskView | null): NextStepValue | null {
  if (!task) return null;
  const who = task.helpr_first_name ?? t("dbuy.nx.yourHelpr");
  if (task.status === "open" && task.open_until) return { who: "them", text: t("dbuy.q4.dFindingBy", { when: orderWhen(task.open_until).replace(/\.$/, "") }) };
  if (task.status === "picked_up") {
    const stuck = cantFinishLine(task, "buyer", who);
    if (stuck) return { who: task.stuck_stage === "waiting_fix" || task.stuck_stage === "awaiting_choice" || task.stuck_stage === "collecting" ? "you" : "info", text: stuck };
  }
  if (task.status === "delivered" && task.delivered_at) {
    const by = new Date(new Date(task.delivered_at).getTime() + 24 * 3_600_000).toISOString();
    return { who: "you", text: t("dbuy.q4.dTapGotItBy", { when: orderWhen(by).replace(/\.$/, "") }) };
  }
  // FTU-1274: only a delivery decided as damaged says damaged; the others say how they ended.
  if (task.status === "failed") return { who: "info", text: customerEndLine(task, "buyer", who, t("dbuy.q4.dDamaged")) };
  return null;
}
