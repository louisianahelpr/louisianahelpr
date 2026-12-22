/**
 * SHO-261: what the BUYER of a Helpr-delivered shop order sees about the delivery itself: the tracker, one status line in
 * shop words, what happened and when, the live map, both photos, the chat with the Helpr and the shop, and the delivery's
 * own "I got it" (helpr_task_customer_confirm: it finishes the task AND the order, so the Helpr is paid too; the order's
 * plain "I got it" left the task open). The Declutter panel (OrderDeliveryPanel) is about an item that can go back to a
 * seller, a raise and a Declutter problem form, none of which a shop order has, so this is its own small panel over the
 * same pieces. Loaded only on a card that has one (ShopOrderCard lazy), so the delivery words stay off the first screen.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { StepTracker } from "@/components/tracker/StepTracker";
import { ConfirmSheet } from "@/components/declutter/DeclutterConfirmSheet";
import { buyerMayConfirm } from "@/components/declutter/DeliveryCantFinish";
import { DeliveryLiveMap } from "@/components/declutter/DeliveryLiveMap";
import { DeliveryTalkButton } from "@/components/declutter/DeliveryTalk";
import { HelprComing } from "@/components/declutter/HelprComing";
import { HelprThanksCard } from "@/components/declutter/HelprDeliveryReview";
import { TaskPhotos } from "@/components/declutter/DeliveryTaskPhotos";
import { invalidateTasks } from "@/components/declutter/useTaskSteps";
import { customerEndLine } from "@/lib/declutter/deliveryCustomerEndLine";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { markHelprReviewPrompt, markReviewPrompt } from "@/lib/declutter/reviewPrompt";
import { heldPastADay, stillInHandLine } from "@/lib/declutter/stillInHand";
import { orderClock, orderWhen } from "@/lib/declutter/timeLeft";
import { confirmReceived, fetchTaskView, type TaskView } from "@/lib/helprTasks/api";
import { fetchOrderHelprTask } from "@/lib/shops/delivery";
import { assertNeverSafe } from "@/lib/assertNever";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclDeliver";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enShopOrders";

const STEP: Partial<Record<TaskView["status"], number>> = { accepted: 0, picked_up: 1, delivered: 2, confirmed: 2 };
const DAY_MS = 24 * 3_600_000;

/** The one status line, in shop words. */
function deliveryLine(v: TaskView, who: string): string {
  if (v.problem_open && v.status !== "confirmed") return tr("sho.hd.onHold");
  switch (v.status) {
    case "open":
      return tr("sho.hd.finding", { when: orderWhen(v.open_until) });
    case "accepted":
      return v.pickup_slot_start ? tr("sho.hd.accepted", { who, when: orderWhen(v.pickup_slot_start) }) : tr("sho.hd.acceptedNoTime", { who });
    case "picked_up":
      return stillInHandLine(who, v.picked_up_at) ?? tr("sho.hd.onTheWay", { who });
    case "delivered":
      return v.delivered_at
        ? tr("sho.hd.delivered", { who, when: orderWhen(v.delivered_at), by: orderWhen(new Date(new Date(v.delivered_at).getTime() + DAY_MS).toISOString()) })
        : tr("sho.hd.deliveredNoTime", { who });
    case "confirmed":
      return tr("sho.hd.done");
    case "unfilled":
      return tr("sho.hd.unfilled");
    case "failed":
      // The item goes back to the shop, not to "the seller"; the other endings read the same as a Declutter delivery.
      return v.end_reason === "back_with_seller" ? tr("sho.hd.backAtShop") : customerEndLine(v, "buyer", who, tr("sho.hd.damaged"));
    case "cancelled":
      return tr("sho.hd.closed");
    default:
      return assertNeverSafe(v.status, tr("sho.hd.closed"), "delivery status");
  }
}

/** `thanksOnly`: the handed-over order's card, which keeps only the Helpr's stars and tip. */
export default function ShopHelprDelivery({ orderId, thanksOnly = false }: { orderId: string; thanksOnly?: boolean }) {
  const qc = useQueryClient();
  useLanguage();
  const task = useQuery({ queryKey: ["shops", "order-helpr-task", orderId], queryFn: () => fetchOrderHelprTask(orderId) });
  const taskId = task.data ?? null;
  // Exact addresses: never written to the on-device query cache.
  const view = useQuery({
    queryKey: ["helpr-tasks", "view", taskId],
    queryFn: () => fetchTaskView(taskId as string),
    enabled: !!taskId,
    meta: { persist: false },
  });
  const [asking, setAsking] = useState(false);
  const gotIt = useMutation({
    mutationFn: () => confirmReceived(taskId as string),
    onSettled: () => setAsking(false),
    onSuccess: () => {
      if (taskId) markHelprReviewPrompt(taskId);
      markReviewPrompt(`shop:${orderId}`);
      toast(tr("sho.hd.thanks"));
      invalidateTasks(qc);
      // The same tap finished the order (shop_delivery_on_task_event 'confirmed'), so its card is re-read too.
      void qc.invalidateQueries({ queryKey: ["shops", "my-orders"] });
      void qc.invalidateQueries({ queryKey: ["shops", "handover", orderId] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (task.isError || view.isError) {
    if (thanksOnly) return null;
    return (
      <ErrorState variant="inline" title={tr("sho.hd.loadErr")} body={declutterErrorMessage(task.error ?? view.error)}
        onRetry={() => void (task.isError ? task.refetch() : view.refetch())} />
    );
  }
  const v = view.data;
  // No task yet (the shop hasn't accepted): the order's own lines say where it stands.
  if (!taskId || !v) return null;
  if (thanksOnly) {
    return v.status === "confirmed" ? <HelprThanksCard taskId={taskId} helprFirstName={v.helpr_first_name} confirmedAt={v.confirmed_at} /> : null;
  }
  const who = v.helpr_first_name ?? tr("sho.yourHelpr");
  const at = STEP[v.status];
  const canConfirm = !v.problem_open && buyerMayConfirm(v)
    && (v.status === "delivered" || (v.status === "picked_up" && heldPastADay(v.picked_up_at)));
  const events = [
    v.accepted_at && { key: "a", text: tr("ddw.v.evTook", { who }), at: v.accepted_at },
    v.picked_up_at && { key: "p", text: tr("sho.hd.evPicked", { who }), at: v.picked_up_at },
    v.delivered_at && { key: "d", text: tr("ddw.v.evLeft", { who }), at: v.delivered_at },
  ].filter(Boolean) as { key: string; text: string; at: string }[];
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-3" data-testid="shop-helpr-delivery">
      {at !== undefined && <StepTracker steps={[tr("ddw.step.booked"), tr("ddw.step.picked"), tr("ddw.step.delivered")]} at={at} />}
      <p className="text-ds-13" role="status" data-testid="shop-helpr-delivery-line">{deliveryLine(v, who)}</p>
      <HelprComing v={v} side="buyer" />
      {v.status === "accepted" && <p className="text-ds-13 text-muted-foreground">{tr("ddv.q319.buyerHome")}</p>}
      {events.length > 0 && (
        <ul className="flex flex-col items-center gap-1.5" aria-label={tr("ddw.v.happened")}>
          {events.map((e) => (
            <li key={e.key} className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-ds-12 text-foreground">
              <Check className="h-3.5 w-3.5 text-primary" aria-hidden />
              {e.text} · {orderClock(e.at)}
            </li>
          ))}
        </ul>
      )}
      <DeliveryLiveMap taskId={taskId} side="buyer" status={v.status} who={who} />
      <TaskPhotos view={v} />
      {canConfirm && (
        <Button type="button" size="sm" className="btn-grad-primary" disabled={gotIt.isPending} onClick={() => setAsking(true)}>
          {tr("ddw.v.gotIt")}
        </Button>
      )}
      {["accepted", "picked_up", "delivered"].includes(v.status) && <DeliveryTalkButton taskId={taskId} label={tr("sho.hd.talk")} />}
      {v.status === "confirmed" && <HelprThanksCard taskId={taskId} helprFirstName={v.helpr_first_name} confirmedAt={v.confirmed_at} />}
      <ConfirmSheet open={asking} title={tr("ddw.v.haveIt")} confirmLabel={tr("ddw.v.gotIt")} pending={gotIt.isPending}
        onConfirm={() => gotIt.mutate()} onClose={() => setAsking(false)} testId="shop-delivery-got-it">
        {tr("sho.hd.gotItBody")}
      </ConfirmSheet>
    </div>
  );
}
