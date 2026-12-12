import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { setPorchTime, type MyBooking } from "@/lib/declutter/handover";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import { FoldedTimePicker } from "./DeclutterFoldedTime";
import { invalidate, when, type PaidOrder } from "./paidOrders";
import { usePorchWindowWords } from "./DeclutterBookedTimeLine";

/**
 * The seller's porch "out all day / out until" row on a paid porch order (moved out of DeclutterHandoverViews.tsx's
 * PorchPanel, god-component ratchet, 2026-12-03). Only for a porch TIME booking: a porch DAY is out all that day.
 * FTU-0808 (fix queue 12-03 Q4-54): a booking at the checkout window already says how long it is out ("Leave it out:
 * Sun 11/2, 3-5 PM", BookedTimeLine), so the row shows only for an old porch time with no window.
 */
export function PorchOutTime({ order, booking, posted }: { order: PaidOrder; booking: MyBooking; posted: boolean }) {
  useLanguage();
  const orderId = order.orderId;
  const windowWords = usePorchWindowWords(order, booking.slot_start);
  const qc = useQueryClient();
  const timing = useMutation({
    mutationFn: (v: { mode: "all_day" | "until"; iso: string | null }) => setPorchTime(orderId, v.mode, v.iso),
    onSuccess: () => { toast(t("dho.saved")); invalidate(qc, orderId); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (windowWords) return null;
  return (
    <>
      {/* Area 06 M4 (design audit 11-18): the booked line above already names the time, so "out until <time>" is said
          only once the porch photo is up (until then it repeated the same time a third way). */}
      {!(booking.porch_until && booking.porch_mode !== "all_day" && !posted) && <p className="text-ds-13" data-porch-out-line="">
        {booking.porch_mode === "all_day" ? t("dho.outAllDaySaid") : booking.porch_until ? t("dho.outUntilSaid", { when: when(booking.porch_until) }) : t("dho.whenOut")}
      </p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={timing.isPending} onClick={() => timing.mutate({ mode: "all_day", iso: null })}>{t("dho.outAllDay")}</Button>
        <FoldedTimePicker id={`dcl-out-${orderId}`} openLabel={t("dho.outUntilOpen")} title={t("dho.outUntil")} fieldLabel={t("dho.outUntil")}
          confirmLabel={t("dho.outUntilThen")} pending={timing.isPending} onConfirm={(iso) => timing.mutateAsync({ mode: "until", iso })} />
      </div>
    </>
  );
}
