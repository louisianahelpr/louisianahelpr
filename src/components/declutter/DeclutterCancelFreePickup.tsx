/**
 * DEC-383 (fix queue 12-03, Declutter small call S3): either side of a booked free pickup can call it off before its
 * time, with no strike (declutter_cancel_free_pickup, 20261210180000). Before this the giver got "The buyer already
 * paid. Contact support to cancel." and the picked asker had no way out but a no-show (a strike and a 30-day pause).
 *   * the picked asker: "Can't make it? Cancel this pickup", then "Cancel your free pickup?" (Cancel pickup / Keep my pickup);
 *   * the giver: "Cancel this pickup", then "Put it back up" (the others who asked can be picked) or "It's gone".
 * Shown only while the pickup time has not come; from then on a miss is a no-show, under its own rules.
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cancelFreePickup, type MyBooking } from "@/lib/declutter/handover";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";

/** Today in Louisiana, as the server's pickup_day compares it (America/Chicago). */
function todayInLouisiana(now: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The server's rule (free_pickup_time_came): a booked time that has started, or a porch day that is today or past. */
export function freePickupTimeCame(booking: Pick<MyBooking, "slot_start" | "pickup_day"> | null, now = Date.now()): boolean {
  if (!booking) return false;
  if (booking.slot_start && Date.parse(booking.slot_start) <= now) return true;
  return !!booking.pickup_day && booking.pickup_day <= todayInLouisiana(now);
}

export function CancelFreePickup({ orderId, side, booking }: { orderId: string; side: "buyer" | "seller"; booking: MyBooking | null }) {
  useLanguage();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const cancel = useMutation({
    mutationFn: async (backUp: boolean) => ({ backUp, res: await cancelFreePickup(orderId, backUp) }),
    onSuccess: ({ backUp, res }) => {
      setAsking(false);
      // The giver asked to put it back up but is out of Declutter right now: say the item stayed down.
      toast(t(side === "seller" && backUp && !res.back_up ? "dfc.stayedDown" : "dfc.done"));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (freePickupTimeCame(booking)) return null;
  const seller = side === "seller";
  return (
    <>
      <Button type="button" variant="link" size="sm" className="px-0 text-ds-14 font-semibold" disabled={cancel.isPending}
        onClick={() => setAsking(true)} data-cancel-free-pickup={side}>
        {t(seller ? "dfc.seller.open" : "dfc.buyer.open")}
      </Button>
      <ConfirmSheet
        open={asking}
        plain
        pair
        title={t(seller ? "dfc.seller.title" : "dfc.buyer.title")}
        confirmLabel={t(seller ? "dfc.seller.backUp" : "dfc.buyer.go")}
        cancelLabel={t(seller ? "dfc.seller.keep" : "dfc.buyer.keep")}
        pending={cancel.isPending}
        testId="cancel-free-pickup"
        onClose={() => setAsking(false)}
        onConfirm={() => cancel.mutate(true)}
      >
        {t(seller ? "dfc.seller.body" : "dfc.buyer.body")}
        {seller && (
          <Button type="button" variant="link" size="sm" className="mt-1 block px-0 text-ds-14 font-semibold" disabled={cancel.isPending}
            onClick={() => cancel.mutate(false)} data-cancel-free-gone="">
            {t("dfc.seller.gone")}
          </Button>
        )}
      </ConfirmSheet>
    </>
  );
}
