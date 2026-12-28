/**
 * A buyer's no-show report on an order (owner 10-30, declutter_report_no_show / declutter_report_not_delivered): the seller
 * has 24 hours to answer, nothing is refunded and nobody gets a strike until then. Both cards say where it stands; the
 * seller's has the answer. An answer goes to Louisiana Helpr with the money held.
 */
import { useEffect, useState } from "react";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { answerNoShow, fetchMyHandover, reportNoShow, sellerMissedIt, type MyBooking, type MyHandover } from "@/lib/declutter/handover";
import { ErrorState } from "@/components/ui/ErrorState";
import { ProblemPhotoPicker, uploadProblemPhotos } from "./DeclutterProblemPhotos";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { toast } from "sonner";
import { NoShowSheet } from "./DeclutterHandoverSheets";
import { invalidate, invalidateProblemReads, type PaidOrder } from "./paidOrders";
import { noShowFrom } from "./DeclutterPorchDay";
import { Textarea } from "@/components/ui/textarea";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";
import "@/lib/i18n/enDeclPanels";


const when = orderWhen; // F367: date and Central time

export function NoShowAnswer({ orderId, side, delivery, free, porch = false }: { orderId: string; side: "buyer" | "seller"; delivery: boolean; free: boolean; porch?: boolean }) {
  useLanguage();
  const qc = useQueryClient();
  const handover = useQuery({ queryKey: ["declutter", "handover", orderId], queryFn: () => fetchMyHandover(orderId) });
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  // DEC-241 (fix queue 12-03 Q4-95): up to 3 photos with the answer (declutter_answer_no_show takes p_photo_paths).
  const [photos, setPhotos] = useState<File[]>([]);
  const answer = useMutation({
    mutationFn: async () => answerNoShow(orderId, note.trim(), photos.length ? await uploadProblemPhotos(orderId, photos) : []),
    onSuccess: () => {
      setFailed(null);
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    // On the card, beside the button: it is a deadline with a strike behind it.
    onError: (err) => setFailed(declutterErrorMessage(err)),
  });
  // FTU-0810 (Q4-95): a seller who really missed it closes it now, as the 24 hours would (declutter_seller_missed_it).
  const [admitting, setAdmitting] = useState(false);
  const missed = useMutation({
    mutationFn: () => sellerMissedIt(orderId),
    onSuccess: () => { setAdmitting(false); setFailed(null); void qc.invalidateQueries({ queryKey: ["declutter"] }); },
    onError: (err) => { setAdmitting(false); setFailed(declutterErrorMessage(err)); },
  });
  // DEC-247 (Q4-95): a failed read hid the answer box with no word, and after 24 hours the seller got a strike. It says so.
  if (handover.isError) {
    return <ErrorState variant="inline" title={t("dns.loadErr")} body={declutterErrorMessage(handover.error)} onRetry={() => void handover.refetch()} />;
  }
  const by = handover.data?.no_show_answer_by;
  if (!by) return null;
  if (side === "buyer") {
    return (
      <p role="status" className="border-t border-border pt-3 text-ds-13" data-no-show-told="">
        {/* DEC-192: the card head already says "You reported the seller didn't show. They have until ..."; this adds only what is new. */}
        {delivery && <>{t("dns.toldNotDelivered", { when: when(by) })}{" "}</>}
        {t(free ? "dns.buyerIfFree" : "dns.buyerIfPaid")}
        {" "}{t("dns.buyerOtherwise")}
      </p>
    );
  }
  const noteId = `no-show-answer-${orderId}`;
  return (
    <div className="space-y-2 border-t border-border pt-3" data-no-show-answer="">
      <p className="text-ds-14 font-semibold">{t(delivery ? "dns.saysNotDelivered" : porch ? "dns.saysNotOut" : "dns.saysNoShow")}</p>
      <p className="text-ds-13 text-muted-foreground">
        {t("dns.answerBy", { when: when(by) })} {t(free ? "dns.sellerIfFree" : "dns.sellerIfPaid")}
        {" "}{t(free ? "dns.reviewFree" : "dns.reviewPaid")}
      </p>
      {/* DEC-185 (Q4-95, small call S7): saying nothing is the honest choice for a seller who missed it. */}
      <p className="text-ds-13 text-muted-foreground" data-no-show-missed="">{t(free ? "dns.missedFree" : "dns.missedPaid", { when: when(by) })}</p>
      <label htmlFor={noteId} className="block text-ds-11 font-medium">{t("dns.whatHappened")}</label>
      <Textarea id={noteId} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-15" />
      <ProblemPhotoPicker files={photos} onChange={setPhotos} disabled={answer.isPending} />
      {failed && <p role="alert" className="text-ds-13 text-destructive-ink">{failed}</p>}
      {/* DEC-254: a dark answer button says why. */}
      {!note.trim() && <p className="text-ds-12 text-muted-foreground" data-no-show-why="">{t("drr.sayWhatHappened")}</p>}
      <Button type="button" size="md" className="w-full rounded-full" disabled={answer.isPending || !note.trim()} onClick={() => answer.mutate()}>
        {t(delivery ? "dns.delivered" : porch ? "dns.putItOut" : "dns.wasThere")}
      </Button>
      <div>
        <Button type="button" variant="link" size="sm" className="px-0 text-ds-14 font-semibold" disabled={missed.isPending || answer.isPending} onClick={() => setAdmitting(true)} data-no-show-missed-button="">
          {t(free ? "dns.missedBtnFree" : "dns.missedBtnPaid")}
        </Button>
      </div>
      <ConfirmSheet open={admitting} title={t(free ? "dns.missedTitleFree" : "dns.missedTitlePaid")} confirmLabel={t(free ? "dns.missedConfirmFree" : "dns.missedConfirmPaid")}
        cancelLabel={t("dns.missedKeep")} pending={missed.isPending} onConfirm={() => missed.mutate()} onClose={() => setAdmitting(false)} testId="no-show-missed-it">
        {t(free ? "dns.missedBodyFree" : "dns.missedBodyPaid")}
      </ConfirmSheet>
    </div>
  );
}

/**
 * DEC-249 / FTU-0809 (deep audit 12-03): whether "They didn't show" (or a porch buyer's "It wasn't put out") is on
 * screen for this viewer, the same rules NoShowButton follows. The order card reads it so "Report a problem" leaves out
 * its own no-show reason while this button is there: one claim, one way to make it.
 */
type NoShowRow = Pick<MyHandover, "no_show_reported_at" | "seller_confirmed_at" | "set_out_at" | "buyer_no_show_reported_at">;
export function noShowButtonShows(order: Pick<PaidOrder, "side" | "handover">, slotStart: string, row: Partial<NoShowRow> | null | undefined, now: number): boolean {
  // Row 94: from 15 minutes after the booked time. The server checks again.
  if (now < new Date(slotStart).getTime() + 15 * 60_000) return false;
  // One report at a time; after the seller's "Picked up" it is a problem report (seller_confirmed).
  // DEC-175: nor once the seller said the buyer missed it again (the buyer's 24 hours to answer run).
  if (row?.no_show_reported_at || row?.buyer_no_show_reported_at || row?.seller_confirmed_at) return false;
  // DEC-156: a porch seller waits for the porch photo. FTU-1146: a porch buyer can't once it is up.
  if (order.handover === "porch" && (order.side === "seller" ? !row?.set_out_at : !!row?.set_out_at)) return false;
  return true;
}

/** What Report a problem is told on the order card: which no-show button is on screen now ("porch": the porch buyer's "It wasn't put out"), or none. */
export function noShowKind(order: Pick<PaidOrder, "side" | "handover">, booking: MyBooking | null, porchSeller: boolean, row: Partial<NoShowRow> | null | undefined, problemOpen: boolean): "show" | "porch" | undefined {
  const porchBuyer = order.side === "buyer" && order.handover === "porch";
  const slot = booking?.slot_start && !problemOpen ? noShowFrom(booking, porchSeller, porchBuyer) ?? booking.slot_start : null;
  if (!slot || !noShowButtonShows(order, slot, row, Date.now())) return undefined;
  return order.side === "buyer" && order.handover === "porch" ? "porch" : "show";
}

/** `quiet` (polish audit 11-27 #12): a 14px text button in the seller card's one row of secondary actions. */
export function NoShowButton({ order, slotStart, who, quiet = false, photoDayOver = false, porchWindowEnd = null, ask = 0, moved = false }: { /** The seller moved a porch pickup: if it had been out, our team looks first (declutter_report_no_show, team_told). */ moved?: boolean; order: PaidOrder; slotStart: string; who: string; quiet?: boolean; photoDayOver?: boolean;
  /** FTUD-72: the porch buyer's window end (porchBuyerWindowEnd); until then the seller still has time to put it out. */
  porchWindowEnd?: string | null; /** DBU-02: taps on the card's own "It wasn't put out"; a new one opens the sheet. */ ask?: number }) {
  useLanguage();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  useEffect(() => { if (ask > 0) setAsking(true); }, [ask]);
  const report = useMutation({
    mutationFn: () => reportNoShow(order.orderId),
    // Where it stands shows on the card (NoShowAnswer): toasts for a confirmation show nothing (toastPolicy).
    onSuccess: () => { setAsking(false); invalidate(qc, order.orderId); invalidateProblemReads(qc, order.orderId); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const handover = useQuery({ queryKey: ["declutter", "handover", order.orderId], queryFn: () => fetchMyHandover(order.orderId) });
  const porchBuyer = order.side === "buyer" && order.handover === "porch";
  // Row 94: from 15 minutes after the booked time. The server checks again. FTUD-72: a porch buyer's slotStart is the
  // window's end less 15 minutes (noShowFrom), and until then the card says how long the seller has to put it out.
  if (Date.now() < new Date(slotStart).getTime() + 15 * 60_000) {
    const waitLine = porchBuyer && porchWindowEnd && handover.data && !handover.data.set_out_at && !handover.data.no_show_reported_at && !handover.data.seller_confirmed_at;
    return waitLine ? <p className="text-ds-13 text-muted-foreground" data-porch-window-wait="">{t("dns.porchSellerUntil", { when: orderWhen(porchWindowEnd) })}</p> : null;
  }
  // One report at a time; after the seller's "Picked up" it is a problem report (seller_confirmed).
  // DEC-175: nor while the seller's "missed it again" waits for the buyer's answer.
  if (handover.data?.no_show_reported_at || handover.data?.buyer_no_show_reported_at || handover.data?.seller_confirmed_at) return null;
  // DEC-156 (12-03): the porch buyer can't pick it up before the porch photo is in, so the seller can't say they missed
  // it until then (porch_photo_first on the server). Nothing is said while the row loads.
  if (order.side === "seller" && order.handover === "porch" && !handover.data?.set_out_at) {
    // DEC-171 (Q4-78 review): once the photo day is over the server takes no photo any more, so "post the porch photo" is
    // not something the seller can do; the card's own line says the day has passed.
    if (photoDayOver) return null;
    return handover.data ? <p className="text-ds-13 text-muted-foreground" data-porch-photo-first="">{t("dns.porchPhotoFirst")}</p> : null;
  }
  // FTU-1146 (fix queue 12-03): once the porch photo is up the server refuses a buyer's no-show (seller_set_out), so the
  // button goes; before it, nobody meets on a porch pickup, so it says what went wrong: it wasn't put out.
  if (porchBuyer && handover.data?.set_out_at) return null;
  return (
    <div>
      <Button type="button" variant={quiet ? "link" : "outline"} size="sm" className={quiet ? "px-0 text-ds-14 font-semibold" : "text-ds-13 font-semibold"} disabled={report.isPending} onClick={() => setAsking(true)} data-no-show-button="">
        {t(porchBuyer ? "dns.notPutOut" : "dns.theyDidntShow")}
      </Button>
      <NoShowSheet open={asking} onOpenChange={setAsking} side={order.side} porch={porchBuyer} moved={moved} who={who} free={order.lines.every((l) => l.price_cents === 0)} pending={report.isPending} onConfirm={() => report.mutate()} />
    </div>
  );
}
