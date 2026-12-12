/**
 * The seller's "Handed over" on a Helpr delivery (audit 2026-10-28, report 1c #1; helpr_task_handed_over,
 * 20261030012018): the seller says the item is in the assigned Helpr's hands, which lets that Helpr mark it picked
 * up before the 30-minute window. It changes no status and moves no money. Asked in the app, never window.confirm.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { markHandedOver } from "@/lib/helprTasks/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { invalidateTasks } from "./useTaskSteps";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { SellerMoveHelprPickup } from "./SellerMoveHelprPickup";
import "@/lib/i18n/enDeclutter";
import { t } from "@/lib/i18n/language";
import { orderClock } from "@/lib/declutter/timeLeft";

// FTU-0832: Central, like the rest of the order card.
const clock = orderClock;

/**
 * DEC-215: "Handed over" is the card's one main button. `moveHere` false: the delivery panel puts "Move pickup time" in
 * its row of text buttons instead.
 */
export function SellerHandedOver({ taskId, orderId, who, handedOverAt, pickupAt = null, moveHere = true }: { taskId: string; orderId: string; who: string; handedOverAt: string | null | undefined; pickupAt?: string | null; moveHere?: boolean }) {
  const qc = useQueryClient();
  const [ask, setAsk] = useState(false);
  const handed = useMutation({
    mutationFn: () => markHandedOver(taskId),
    onSettled: () => setAsk(false),
    onSuccess: () => {
      toast(t("dsl.ho.thanks"));
      invalidateTasks(qc);
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (handedOverAt) return <p className="text-ds-13" data-handed-over="">{t("dsl.ho.said", { time: clock(handedOverAt) })}</p>;
  return (
    <>
      <Button type="button" variant="primary" size="sm" className="text-ds-13 font-semibold" disabled={handed.isPending} onClick={() => setAsk(true)}>
        {t("dsl.ho.button")}
      </Button>
      {/* BUY-42: until it is handed over, the seller may move the Helpr's pickup once. */}
      {moveHere && <SellerMoveHelprPickup taskId={taskId} orderId={orderId} who={who} current={pickupAt} />}
      <ConfirmSheet open={ask} title={t("dsl.ho.ask", { who })} confirmLabel={t("dsl.ho.button")} pending={handed.isPending}
        onConfirm={() => handed.mutate()} onClose={() => setAsk(false)} testId="delivery-handed-over">
        {t("dsl.ho.body")}
      </ConfirmSheet>
    </>
  );
}
