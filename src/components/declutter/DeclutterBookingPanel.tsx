/**
 * The paid order's pickup booking (Declutter slice 4, rows 14-15): book or move the pickup time, once per side, with
 * the no-show rule. Split out of DeclutterHandoverViews.tsx (componentSizeRatchet, 600-line threshold); unchanged.
 * Every rule is enforced by the server (bookPickup -> declutter RPCs); this only explains it.
 */
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DateTimeField } from "@/components/DateTimeField";
import { bookPickup, type MyBooking } from "@/lib/declutter/handover";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { BookedTimeLine, usePorchWindowWords } from "./DeclutterBookedTimeLine";
import { PickupSlotPicker, SellerNoOpenTimes, formatDeadline } from "./DeclutterPickupWindows";
import { invalidate, isFreeClaim, isTradeOrder, localInputToIso, meetsFromChat, type PaidOrder } from "./paidOrders";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";

export function BookingPanel({ order, booking, frozen = false, noTimes = null, out = false }: { order: PaidOrder; booking: MyBooking | null; frozen?: boolean; noTimes?: ReactNode;
  /** DBU-04 review: the porch photo is in. The buyer can't pick another day then (seller_set_out); only the seller can move it. */ out?: boolean }) {
  useLanguage();
  const qc = useQueryClient();
  const [value, setValue] = useState("");
  // Deep audit #2: the buyer picks from the seller's own times (day + time chips); DEC-182: so does the seller's move.
  const [slot, setSlot] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const book = useMutation({
    mutationFn: (iso: string) => bookPickup(order.orderId, iso),
    onSuccess: (r) => {
      toast(r.result === "booked" ? t("dbk.booked") : t("dbk.changed"));
      setValue("");
      setSlot(null);
      setMoving(false);
      invalidate(qc, order.orderId);
    },
    onError: (err) => {
      // DEC-182: the seller's refused move gets the seller's sentence (the deadline is the buyer's), not the buyer's.
      if (order.side === "seller" && (err as { message?: unknown } | null)?.message === "invalid_slot") {
        const by = qc.getQueryData<{ latestPickupAt: string | null } | null>(["declutter", "order-pickup-windows", order.orderId])?.latestPickupAt;
        toast.error(by ? t("dbk.sellerBadSlot", { by: formatDeadline(by) }) : t("dbk.sellerBadSlotNoDate"));
        return;
      }
      // The photo went in after this card was read: the same words the card says once it knows.
      if (order.side === "buyer" && (err as { message?: unknown } | null)?.message === "seller_set_out") {
        toast.error(t("dbk.outStays"));
        invalidate(qc, order.orderId);
        return;
      }
      toast.error(declutterErrorMessage(err));
    },
  });
  const booked = booking?.slot_start;
  const movedAlready = !!booked && ((order.side === "buyer" ? booking?.buyer_reschedules : booking?.seller_reschedules) ?? 0) >= 1;
  // A3-63 (lead 1:14 PM: a porch pickup is a 2-hour window the seller leaves it out for): a porch booking at the
  // checkout window says the window from the order row (pickup_slot_start / _end, the same read the buyer's card
  // uses), never "(30 minutes)". Door and meetup keep their exact 30-minute time.
  const porch = order.handover === "porch";
  const windowWords = usePorchWindowWords(order, booked);
  // Q2632 (audit 1102c R7): a safe-spot meeting is a meeting in its buttons too, as its tracker and time line say.
  const meet = order.handover === "meetup";
  const timeLine = (label: string) => <BookedTimeLine order={order} booked={booked!} label={label} windowWords={windowWords} />;
  // A3-49: the seller's wait is said once, by the card's next-step line ("Waiting on Ann to pick a pickup time · by …").
  // DEC-158 / FTU-1144 (12-03): except when none of the seller's times is open before the deadline, so the buyer
  // can't book at all: then the seller is told here, with "Add a pickup time" (not on a frozen card).
  if (!booked && order.side === "seller") return frozen ? null : <SellerNoOpenTimes orderId={order.orderId} porch={porch} />;
  const id = `dcl-slot-${order.orderId}`;
  const buttons = (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant={booked ? "outline" : "primary"} size="sm" disabled={book.isPending || !(slot ?? localInputToIso(value))}
        onClick={() => { const iso = slot ?? localInputToIso(value); if (iso) book.mutate(iso); }}>{booked ? t("dbk.move") : t("dbk.book")}</Button>
      {booked && <Button type="button" variant="outline" size="sm" onClick={() => { setMoving(false); setSlot(null); }}>{t("dbk.cancel")}</Button>}
    </div>
  );
  if (frozen) return booked ? timeLine(t("dbk.pickup")) : null;
  // Q2432: the no-show rule (declutter_report_no_show) where the buyer books, plus the reminder. Q2635 (audit 1102c
  // R10): before a time is booked the picker comes first, and the rule follows it once a time is chosen.
  // FTUD-234: a short confirmation (the reminder, and the one move) and the strike rules behind "What if I miss it?".
  const noShowRule = order.side === "buyer" && (
    <div className="text-ds-11 text-muted-foreground" data-testid="declutter-no-show-warning">
      {/* DBU-02: "We'll remind you an hour before" is for a time still to come. */}
      {!(booked && Date.now() >= new Date(booked).getTime()) && <p data-remind-short="">{movedAlready || out ? t("dbk.remindShortMoved") : t("dbk.remindShort")}</p>}
      <details className="group" data-no-show-rules="">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 font-semibold text-[hsl(var(--olivewood))] [&::-webkit-details-marker]:hidden">
          {t("dbk.missWhat")}
          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <p>{t(isTradeOrder(order) ? "dbk.remindTrade" : isFreeClaim(order) ? "dbk.remindFree" : "dbk.remind")}</p>
      </details>
    </div>
  );
  return (
    <div className="space-y-2">
      {booked && timeLine(meet ? t("dbk.meeting") : t("dbk.pickup"))}
      {booked && noShowRule}
      {/* Each side moves a booked time once (deep audit #25: "Move it" was still offered after the move was used). */}
      {booked && out && order.side === "buyer" ? (
        <p className="text-ds-13 text-muted-foreground" data-testid="declutter-out-stays">{t((booking?.seller_reschedules ?? 0) >= 1 ? "dbk.outStaysMoved" : "dbk.outStays")}</p>
      ) : movedAlready ? (
        <p className="text-ds-11 text-muted-foreground" data-testid="declutter-move-used">{order.side === "seller" ? (meet ? t("dbk.movedMeetSeller") : t("dbk.movedPickupSeller")) : meet ? t("dbk.movedMeet") : t("dbk.movedPickup")}</p>
      ) : booked && order.side === "seller" && !out && Date.now() >= new Date(booked).getTime() ? (
        // Night audit sold states #3: once the booked time has started the seller's next step is "Picked up" or
        // "They didn't show", so "Move the pickup" goes. DBU-04 review: not once it is out on the porch; a buyer who
        // can't come is told the seller can move it.
        null
      ) : booked && !moving ? (
        // Deep audit #32: folded behind one button, so a booked card is not two full pickers deep at 390.
        // DEC-182: the seller's move opens their OWN times as chips (with the buyer's deadline), like the buyer's, and
        // stays open until the server answers (onSuccess closes it), never a free 2 AM box that closes on tap.
        // The buyer's move folds the same way (#32), and opens the seller's own times (#2).
        <Button type="button" variant="outline" size="sm" aria-expanded={false} disabled={book.isPending} onClick={() => setMoving(true)}>{meet ? t("dbk.moveMeet") : t("dbk.movePickup")}</Button>
      ) : (
      <>
      <label htmlFor={id} className="block text-ds-11 font-medium">{booked ? t("dbk.moveOnce") : t("dbk.pickTime")}</label>
      {/* Area 05 #20: the card's "Book a pickup time" scrolls here (goToOrderControl). */}
      <div className="scroll-mt-3 space-y-2" tabIndex={-1} data-booking-picker="">
        {/* Deep audit 11-22 #48: a first booking's Book rides in the picker's `actions`, so no dead "Book" shows when no
            times are open. A move keeps its row outside: its Cancel is the way out of the picker even with no times. */}
        <PickupSlotPicker orderId={order.orderId} value={slot} onPick={setSlot} noTimes={booked ? null : noTimes} porch={porch}
          own={order.side === "seller"} free={isFreeClaim(order)} chatMeet={meetsFromChat(order)} current={order.side === "seller" ? booked ?? null : null}
          fallback={<DateTimeField id={id} label={booked ? t("dbk.newPickupTime") : t("dbk.pickupTime")} value={value} onChange={setValue} />}
          actions={booked ? null : buttons} />
        {booked && buttons}
        {!booked && !!(slot ?? localInputToIso(value)) && noShowRule}
      </div>
      </>
      )}
    </div>
  );
}
