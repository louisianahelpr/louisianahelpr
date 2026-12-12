/**
 * BUY-42 (buying audit 10-30 #42): the seller's one move of a booked Helpr's pickup (helpr_task_seller_move_pickup,
 * 20261031095846). The Helpr picks a time inside the seller's pickup times; a seller who then can't make it moves it
 * once, to another of their own times at least 2 hours away, and the Helpr and the buyer are told. The chips are the
 * buyer's booking chips over the same windows (PickupSlotPicker); the server re-checks every rule.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { moveHelprPickup } from "@/lib/helprTasks/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { invalidateTasks } from "./useTaskSteps";
import { PickupSlotPicker } from "./DeclutterPickupWindows";
import "@/lib/i18n/enDeclSell";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclDeliver";


/**
 * `quiet` (DEC-215): a text button in the seller card's one row of secondary actions.
 * FTU-0982 / FTU-1208: once the seller's one move is used (`movedAlready`, helpr_task_view.seller_moved_pickup) or the
 * pickup time has started (`current` <= now), the button is gone and one line says to message the Helpr (the server
 * refuses both, already_moved / too_late). Under 2 hours away still shows it: a later time 2+ hours out is allowed.
 */
export function SellerMoveHelprPickup({ taskId, orderId, who, current = null, quiet = false, movedAlready = false }: { taskId: string; orderId: string; who: string; current?: string | null; quiet?: boolean; movedAlready?: boolean | null }) {
  const qc = useQueryClient();
  useLanguage();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: (iso: string) => moveHelprPickup(taskId, iso),
    onSuccess: () => {
      toast(t("ddw.move.moved", { who }));
      setOpen(false);
      setPick(null);
      invalidateTasks(qc);
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const started = current != null && new Date(current).getTime() <= Date.now();
  if (movedAlready || started) {
    return (
      <p className="w-full basis-full text-ds-13 text-muted-foreground" data-move-helpr-pickup-used="">
        {t(movedAlready ? "ddv.q415.movedOnce" : "ddv.q415.started", { who })}
      </p>
    );
  }
  if (!open) {
    return (
      <Button type="button" variant={quiet ? "link" : "outline"} size="sm" className={quiet ? "px-0 text-ds-14 font-semibold" : "text-ds-13 font-semibold"} onClick={() => setOpen(true)} aria-expanded={false} data-move-helpr-pickup="">
        {t("ddw.move.btn")}
      </Button>
    );
  }
  return (
    // basis-full: opened from the seller card's row of text buttons, the panel takes the whole row.
    <div className="w-full basis-full space-y-2 rounded-xl border border-border p-3" data-move-helpr-pickup-panel="">
      <p className="text-ds-13">
        {t("ddw.move.body", { who })}
      </p>
      <PickupSlotPicker orderId={orderId} value={pick} onPick={setPick} own helpr current={current}
        fallback={<p className="text-ds-13 text-muted-foreground">{t("ddw.move.fallback")}</p>} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" className="text-ds-13 font-semibold" disabled={move.isPending} onClick={() => { setOpen(false); setPick(null); }}>
          {t("ddw.move.keep")}
        </Button>
        <Button type="button" variant="primary" size="sm" className="text-ds-13 font-semibold" disabled={!pick || move.isPending}
          onClick={() => { if (pick) move.mutate(pick); }}>
          {t("ddw.move.to")}
        </Button>
      </div>
    </div>
  );
}
