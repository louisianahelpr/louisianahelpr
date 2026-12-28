/**
 * Board 141, Declutter side (mockup "141 - Refund request (Jobs + Declutter)", panels 3 and 4): after the
 * handover, the buyer asks the seller for a refund within 24 hours; the seller refunds it all, offers part,
 * or says no; the buyer takes an offer or asks Louisiana Helpr to decide. One panel on the paid order card,
 * for both sides. Every amount and every rule is the server's (migration 20261026155251,
 * declutter_refund_request_view); this panel only shows them and sends the choices.
 * A full refund the seller agreed waits for the item (owner 2026-10-23, #3558 answer 2): the buyer gives it
 * back, the seller taps "I got it back", and only then is the refund sent.
 */
import { useState } from "react";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { Button } from "@/components/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchMyHandover } from "@/lib/declutter/handover";
import { toast } from "sonner";
import { ErrorState } from "@/components/ui/ErrorState";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import {
  answerRefund,
  answerRefundOffer,
  askRefund,
  confirmItemReturned,
  fetchRefundRequestView,
  offerCentsFromInput,
  refundDollars,
  withdrawRefund,
  type RefundReason,
  type RefundRequestView,
} from "@/lib/declutter/refundRequests";
import { acceptRefundWithReturn } from "@/lib/declutter/refundReturns";
import { useAuthReady } from "@/hooks/useAuthReady";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { NextStep, type NextStepValue } from "@/components/ui/NextStep";
import { ProblemPhotoPicker, uploadProblemPhotos } from "./DeclutterProblemPhotos";
import { ProblemPhotos } from "./DeclutterProblemSides";
import { REFUND_FORM_PHOTOS_READY } from "@/lib/declutter/problemPhotos";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { hapticLight } from "@/lib/haptics";
import {
  cap,
  DeclutterReturnBuyer,
  DeclutterReturnPhotoPick,
  DeclutterReturnSellerInfo,
  DeclutterReturnWayPicker,
  emptyReturnPick,
  returnPickArgs,
  sellerReturnPhotoPath,
} from "./DeclutterRefundReturn";
import { SellerSideFields, SellerSideShown } from "./DeclutterRefundSellerSide";
import { DeclutterRefundAskUs } from "./DeclutterRefundAskUs";
import { decidesBy } from "@/lib/declutter/decideBy";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclPanels";
import "@/lib/i18n/enDeclRefund";
import type { MsgKey } from "@/lib/i18n/en";
import { useAskRefundListener } from "@/lib/declutter/askRefundEvent";
import { ProblemForm } from "./DeclutterProblemForm";
import { invalidateProblemReads } from "./paidOrders";

const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-15";
/** Audit 1028 part 2, D2-15: the amount is a few digits; a full-width box read as a text field. */
const amountInput = `${input} max-w-[12rem]`;

// DEC-230: every word on this panel is in enDeclRefund.ts (drf.*), with its Spanish twin.
const REFUND_REASONS: readonly RefundReason[] = ["not_as_described", "damaged", "not_received"];
const reasonWords = (r: RefundReason) => t(`drf.reason.${r}` as MsgKey);

/**
 * Deep audit 2026-10-28 B-5 (#5): a "full refund" of $33.01 on a $34.30 payment, never explained. The server's full
 * refund (declutter_full_refund_cents) is the payment less what the card network kept for it (Stripe does not return
 * it), and less a delivery a Helpr already made. Members never see a fee name or number (owner 2026-10-25), so the
 * gap is said in plain words, with no figure, wherever the full-refund amount is shown to the buyer.
 */

/**
 * AUD31-37: on a Helpr-delivery order the delivery a Helpr made stays paid, so the full refund is not "all you paid":
 * it is what was paid for the item. Said the same way, still with no fee name or figure.
 */
const fullRefundWhy = (deliveryKeptCents: number) => t(deliveryKeptCents > 0 ? "drf.fullWhyItem" : "drf.fullWhy");
/**
 * V-622 (owner 2026-12-22): an item that is not as described gives the buyer everything back and the seller covers it.
 * Read from the server's own two amounts, so the words always match what is sent: until the server's full refund is all
 * they paid, the "less" sentence stays.
 */
const everythingBack = (v: RefundRequestView) => v.never_got_it_refund_cents != null && v.full_refund_cents >= v.never_got_it_refund_cents;
/** DBU-10: what goes back once the item is returned (the server's own figure); the full refund before that read is live. */
const returnCents = (v: RefundRequestView) => v.request?.return_refund_cents ?? v.full_refund_cents;
const everythingWhy = (deliveryKeptCents: number) => t(deliveryKeptCents > 0 ? "drf.everythingItem" : "drf.everything");
// Audit 11-10 F367/F381/F395: every refund deadline with its date ("Sat, Nov 14, 12:31 PM", Central), never "Sat 12:31 PM".
const at = orderWhen;

export function DeclutterRefundPanel({ orderId, who, problemOpen = false, tookBack = false }: {
  orderId: string;
  /** The other person by first name, or "the buyer" / "the seller". */
  who: string;
  /** DEC-235: a problem is already open on the order, so the report-other form is not offered again. */
  problemOpen?: boolean;
  /** DEC-259: this member took back their own report on the order; the server refuses a new one (problem_taken_back). */
  tookBack?: boolean;
}) {
  useLanguage(); // DEC-230: redraws in the member's language
  const view = useQuery({ queryKey: ["declutter", "refund-request", orderId], queryFn: () => fetchRefundRequestView(orderId) });
  if (view.isPending) return null;
  if (view.isError) {
    return <ErrorState variant="inline" title={t("drf.loadErr")} body={declutterErrorMessage(view.error)} onRetry={() => void view.refetch()} />;
  }
  const v = view.data;
  if (!v.handed_over) return null;
  return (
    <div className="space-y-2" data-refund-request="">
      {v.side === "buyer" ? <DeclutterRefundBuyer v={v} who={who} problemOpen={problemOpen} tookBack={tookBack} /> : <DeclutterRefundSeller v={v} who={who} />}
    </div>
  );
}

function useRefresh(orderId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["declutter", "refund-request", orderId] });
    void qc.invalidateQueries({ queryKey: ["declutter", "payouts"] });
    void qc.invalidateQueries({ queryKey: ["declutter", "my-cart"] });
    // A3-81: Home's "Answer a refund request" goes once it is answered.
    void qc.invalidateQueries({ queryKey: ["declutter", "my-refund-todos"] });
    // DEC-240: "Ask Louisiana Helpr to decide" opens a problem; its note and sides box show at once.
    invalidateProblemReads(qc, orderId);
  };
}

/**
 * DEC-251 (deep audit 12-03): the buyer read "Louisiana Helpr decided to refund the buyer", a failed or held refund
 * still said "is coming back", and the seller read "The buyer got $X back" while it was still pending. Each side now
 * reads its own words, by the refund's real status. No "card": part of it may go back to a gift balance (DEC-232).
 */
export function settledRefundWords(side: "buyer" | "seller", r: { refund_cents: number; refund_status?: string | null; admin_decided?: boolean }): string {
  const amount = refundDollars(r.refund_cents);
  const status = r.refund_status ?? "pending";
  const decided = r.admin_decided ? t(side === "buyer" ? "drr.decidedYou" : "drr.decidedBuyer") + " " : "";
  // settled_by_hand: the refund was already paid outside Stripe, so it reads as sent, never as slow.
  const sent = status === "succeeded" || status === "settled_by_hand";
  if (side === "seller") return decided + t(sent ? "drr.sellerGot" : "drr.sellerGetting", { amount });
  if (sent) return decided + t("drr.buyerSent", { amount });
  if (status === "pending") return decided + t("drr.buyerOnWay", { amount });
  return decided + t("drr.buyerSlow", { amount });
}

function DeclutterRefundSettled({ v }: { v: RefundRequestView }) {
  const r = v.request;
  if (!r || r.refund_cents == null) return null;
  return <p className="text-ds-13" data-refund-settled="">{settledRefundWords(v.side, { ...r, refund_cents: r.refund_cents })}</p>;
}

function DeclutterRefundBuyer({ v, who, problemOpen, tookBack }: { v: RefundRequestView; who: string; problemOpen: boolean; tookBack: boolean }) {
  const refresh = useRefresh(v.order_id);
  const [open, setOpen] = useState(false);
  // DEC-504 (Q4-34): the review sheet's "Ask for a refund" opens this ask and brings it into view.
  useAskRefundListener(v.order_id, () => {
    setOpen(true);
    window.setTimeout(() => document.querySelector(`[data-refund-ask-for="${v.order_id}"]`)?.scrollIntoView({ block: "center" }), 50);
  });
  // DEC-258 / FTU-1168: nothing is picked at the start (F387), so a rushed tap never sends the wrong reason.
  const [reason, setReason] = useState<RefundReason | null>(null);
  const [note, setNote] = useState("");
  // Audit 1028 part 2, D2-11: no "Never got it" once the buyer said they have it ("I got it", or their pickup photo).
  // The same handover row and key the order card reads.
  const handover = useQuery({ queryKey: ["declutter", "handover", v.order_id], queryFn: () => fetchMyHandover(v.order_id) });
  // DEC-239 (deep audit 12-03): the SELLER's "Picked up" also writes picked_up_at (with their door photo and
  // seller_confirmed_at), so picked_up_at alone hid "Never got it" in exactly the case of a seller's false claim. It
  // counts as the buyer's only when the seller did not confirm it.
  const buyerHasIt = handover.data?.confirmed_by === "buyer" || (!!handover.data?.picked_up_at && !handover.data?.seller_confirmed_at);
  const reasons = REFUND_REASONS.filter((k) => !(buyerHasIt && k === "not_received"));
  // D2-7: up to 3 photos, uploaded when the request is sent (only once the server takes them: REFUND_FORM_PHOTOS_READY).
  const [photos, setPhotos] = useState<File[]>([]);
  const ask = useMutation({
    mutationFn: async (picked: RefundReason) => {
      const paths = REFUND_FORM_PHOTOS_READY && photos.length ? await uploadProblemPhotos(v.order_id, photos) : [];
      return askRefund(v.order_id, picked, note.trim(), paths);
    },
    onSuccess: () => { toast(t("drf.sentToast", { who: cap(who) })); setOpen(false); setNote(""); setPhotos([]); refresh(); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const offer = useMutation({
    mutationFn: (accept: boolean) => answerRefundOffer(v.request?.id ?? "", accept),
    onSuccess: (r) => { toast(t(r.result === "refunded" ? "drf.offerDone" : "drf.offerToAdmin")); refresh(); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const withdraw = useMutation({
    mutationFn: () => withdrawRefund(v.request?.id ?? ""),
    onSuccess: () => { toast(t("drf.withdrawnToast")); refresh(); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  // Audit 2026-10-30 DB-11: "Take it back" ended the request in one tap. It asks first, in Declutter's one confirm
  // style, and says what follows: declutter_ask_refund refuses a second request on the same sale (measured live).
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  // BUY-10 (buying audit 10-30 #10): taking a part refund, or turning it down for Louisiana Helpr to decide, was one
  // tap and final. Each asks first and says what ends.
  const [answering, setAnswering] = useState<null | "take" | "ask">(null);
  const r = v.request;
  // DEC-235 (fix queue 12-03 Q4-54): a refund covers three reasons only. "I felt unsafe" or anything else is reported
  // with the problem form (its safety help included) whenever the server takes a buyer's report (can_report), not only
  // after the seller says no. Not while a problem is already open (the card passes problemOpen).
  const canReport = v.can_report && !tookBack;
  const reportOther = canReport && !problemOpen ? <ReportOther orderId={v.order_id} /> : null;
  if (!r) {
    if (!v.can_ask) return reportOther;
    if (!open) {
      return (
        <div className="space-y-1">
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>{t("drf.ask")}</Button>
          {v.window_ends_at && <p className="text-ds-12 text-muted-foreground">{t("drf.askUntil", { when: at(v.window_ends_at) })}</p>}
          {reportOther}
        </div>
      );
    }
    const id = `dcl-refund-${v.order_id}`;
    // V-622: not as described gives back everything, the amount the server names never_got_it_refund_cents.
    const notAsDescribed = reason === "not_as_described" && v.never_got_it_refund_cents != null;
    return (
      <fieldset className="space-y-2 rounded-xl border border-border p-3" data-refund-ask="" data-refund-ask-for={v.order_id}>
        <legend className="px-1 text-ds-13 font-semibold">{t("drf.ask")}</legend>
        {/* D2-15: the app's one "pick one reason" list, not browser radios. DEC-258: its question is on screen too
            (the list's own label is for screen readers only), as the problem form shows its own. */}
        <p className="text-ds-11 font-medium" aria-hidden="true" data-refund-ask-question="">{t("drr.whatsWrong")}</p>
        <RadioCardList
          label={t("drr.whatsWrong")}
          required
          options={reasons.map((k) => ({ value: k, label: reasonWords(k) }))}
          value={reason ?? ""}
          onChange={(k, via) => { if (via === "click") hapticLight(); setReason(k as RefundReason); }}
        />
        <label htmlFor={`${id}-note`} className="block text-ds-11 font-medium">{t("drr.tellNeeded", { who })}</label>
        <Textarea id={`${id}-note`} className={input} maxLength={1000} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("drr.notePlaceholder")} />
        {REFUND_FORM_PHOTOS_READY && <ProblemPhotoPicker files={photos} onChange={setPhotos} disabled={ask.isPending} />}
        {/* DEC-258: the key facts as three short lines, not one 12px paragraph; the 24 hours and "we decide" are said
            before Send, not only in the toast after it. */}
        <div className="space-y-1 text-ds-13" data-refund-ask-facts="">
          <p>{t("drr.answerIn", { who: cap(who) })}</p>
          <p>
          {t(v.delivery_kept_cents > 0 ? "drf.fullIsKept" : "drf.fullIs", { amount: refundDollars(reason === "not_received" || notAsDescribed ? v.never_got_it_refund_cents ?? v.full_refund_cents : v.full_refund_cents) })}
          {reason === "not_received" ? "" : <> <span data-full-refund-why="">{notAsDescribed ? everythingWhy(v.delivery_kept_cents) : fullRefundWhy(v.delivery_kept_cents)}</span></>}{" "}
          {t(reason === "not_received" ? "drf.neverGotSent" : "drf.giveBackFirst", { who })}
          </p>
          <p>{t("drr.heldLine", { who: cap(who) })}</p>
          <p data-refund-when-back="">{t("drf.whenBack")}</p>
        </div>
        {/* DEC-254 / FTU-0817: a dark Send always says why, the problem form's way (DeclutterProblemForm). */}
        {!reason ? <p className="text-ds-12 text-muted-foreground" data-refund-ask-why="">{t("drr.pickReason")}</p>
          : !note.trim() ? <p className="text-ds-12 text-muted-foreground" data-refund-ask-why="">{t("drr.writeNote", { who })}</p> : null}
        {/* DEC-267: the F388 layout every sibling form uses (one main button, a quiet "Not now" under it). */}
        <div className="flex flex-col items-start gap-1" data-refund-ask-actions="">
          <Button type="button" variant="primary" size="sm" className="w-full sm:w-auto" disabled={ask.isPending || !reason || !note.trim()} onClick={() => { if (reason) ask.mutate(reason); }}>{t("drf.sendSeller")}</Button>
          <Button type="button" variant="link" size="sm" className="px-0" disabled={ask.isPending} onClick={() => setOpen(false)}>{t("drf.notNow")}</Button>
        </div>
      </fieldset>
    );
  }
  switch (r.status) {
    case "open":
      return (
        <div className="space-y-2">
          {/* A3-20: the shared next-step line, deadline after the dot; what happens after it stays in words. */}
          <NextStep value={{ who: "them", text: t("drf.waitingAnswer", { who }), by: at(r.answer_by) }} />
          <p className="text-ds-12 text-muted-foreground">{t("drf.noAnswerDecides", { who })}</p>
          <Button type="button" variant="outline" size="sm" disabled={withdraw.isPending} onClick={() => setConfirmWithdraw(true)}>{t("drf.cancelReq")}</Button>
          <ConfirmSheet
            open={confirmWithdraw}
            pending={withdraw.isPending}
            title={t("drf.withdrawTitle")}
            confirmLabel={withdraw.isPending ? t("drf.takingBack") : t("drf.takeBack")}
            cancelLabel={t("drf.keepReq")}
            onConfirm={() => withdraw.mutate(undefined, { onSettled: () => setConfirmWithdraw(false) })}
            onClose={() => setConfirmWithdraw(false)}
            testId="refund-withdraw"
          >
            {t("drf.withdrawBody", { who: cap(who) })}
          </ConfirmSheet>
        </div>
      );
    case "offered":
      return (
        <div className="space-y-2" data-refund-offer="">
          <NextStep value={{ who: "you", text: t("drf.offerStep"), by: r.offer_answer_by ? at(r.offer_answer_by) : null }} />
          <p className="text-ds-13">{t("drf.offered", { who: cap(who), amount: refundDollars(r.offer_cents ?? 0) })}</p>
          <SellerSideShown note={r.seller_note} photos={r.seller_photo_paths} who={who} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={offer.isPending} onClick={() => setAnswering("ask")}>{t("drf.askAdmin")}</Button>
            <Button type="button" variant="primary" size="sm" disabled={offer.isPending} onClick={() => setAnswering("take")}>
              {t("drf.take", { amount: refundDollars(r.offer_cents ?? 0) })}
            </Button>
          </div>
          <ConfirmSheet
            open={answering !== null}
            pending={offer.isPending}
            title={answering === "ask" ? t("drf.askAdminTitle") : t("drf.takeTitle", { amount: refundDollars(r.offer_cents ?? 0) })}
            confirmLabel={answering === "ask" ? t("drf.askAdminBtn") : t("drf.take", { amount: refundDollars(r.offer_cents ?? 0) })}
            cancelLabel={t("drf.notNow")}
            onConfirm={() => offer.mutate(answering === "take", { onSettled: () => setAnswering(null) })}
            onClose={() => setAnswering(null)}
            testId="refund-offer-answer"
          >
            {answering === "ask"
              ? t("drf.askAdminBody", { who: cap(who), amount: refundDollars(r.offer_cents ?? 0) })
              : t("drf.takeBody", { amount: refundDollars(r.offer_cents ?? 0) })}
          </ConfirmSheet>
          {r.offer_answer_by && <p className="text-ds-12 text-muted-foreground">{t("drf.youNoAnswer")}</p>}
        </div>
      );
    case "returning":
      return (
        <div className="space-y-2" data-refund-returning="">
          <NextStep value={returnStep(r, who)} />
          <p className="text-ds-13">
            {/* DBU-10: our decision is ours, never "Ann agreed to refund you", and the amount is the one that is sent. */}
            {r.admin_decided ? t("drf.weDecidedYou", { amount: refundDollars(returnCents(v)) }) : t("drf.agreedYou", { who: cap(who), amount: refundDollars(returnCents(v)) })} <span data-full-refund-why="">{r.return_keeps_fee ? t(r.return_keeps_delivery || v.delivery_kept_cents > 0 ? "drf.lessServiceFeeItem" : "drf.lessServiceFee") : everythingBack(v) ? everythingWhy(v.delivery_kept_cents) : fullRefundWhy(v.delivery_kept_cents)}</span>
            {r.return_way ? "" : ` ${t("drf.giveBackMsg", { who })}`} {t("drf.sentWhenConfirmed", { who })}
          </p>
          <DeclutterReturnBuyer v={v} who={who} />
          {(r.return_deadline ?? r.return_by) && <p className="text-ds-12 text-muted-foreground">{t(r.admin_decided ? "drf.sentByItself" : "drf.confirmBy", { who, when: at(r.return_deadline ?? r.return_by ?? "") })}</p>}
        </div>
      );
    case "agreed":
      return <DeclutterRefundSettled v={v} />;
    case "declined":
      // D2-5: Louisiana Helpr decided for the seller; the seller never said no.
      if (r.admin_decided) return <p className="text-ds-13" data-refund-admin-decided="">{t("drf.adminSeller", { who })}</p>;
      return (
        <div className="space-y-2">
          <p className="text-ds-13">
            {t("drf.saidNo", { who: cap(who) })}{canReport && r.report_until ? ` ${t("drf.reportBy", { when: at(r.report_until) })}` : ""}
          </p>
          <SellerSideShown note={r.seller_note} photos={r.seller_photo_paths} who={who} />
          {/* DEC-250: one tap asks us to decide, with the request's own reason, words and photos. */}
          {canReport && <DeclutterRefundAskUs requestId={r.id} who={who} onDone={refresh} />}
        </div>
      );
    case "to_admin":
      return <p className="text-ds-13" data-refund-to-admin="">{t("drf.toAdmin")}{decidesBy(r.decide_by)}</p>;
    case "withdrawn":
      return <div className="space-y-1"><p className="text-ds-13 text-muted-foreground">{t("drf.youWithdrew")}</p>{reportOther}</div>;
  }
}

/** DEC-235: the quiet way to report what a refund does not cover, after the handover. */
function ReportOther({ orderId }: { orderId: string }) {
  return (
    <div className="pt-1" data-refund-report-other="">
      <p className="text-ds-12 text-muted-foreground">{t("drf.reportOther")}</p>
      <ProblemForm orderId={orderId} side="buyer" stage="handover" quiet />
    </div>
  );
}

/**
 * A3-79: the buyer's step while an agreed full refund waits for the item: bring it back by the time Louisiana Helpr
 * takes over (return_deadline), or, once it is dropped off or the seller comes for it, who we are waiting on.
 */
function returnStep(r: NonNullable<RefundRequestView["request"]>, who: string): NextStepValue | null {
  const by = r.return_deadline ?? r.return_by;
  const byWords = by ? at(by) : null;
  if (r.return_way === "collect") return { who: "them", text: t("drf.comeFor", { who }), by: r.return_at ? at(r.return_at) : null };
  if (r.return_way === "drop_off" && r.return_dropped_off_at) return { who: "them", text: t("drf.confirmHave", { who }), by: byWords };
  return { who: "you", text: t("drf.bringBack"), by: byWords };
}

/**
 * A3-22 (audit 11-01): the seller's side of a return, in the shared line: waiting on the buyer to bring it back (by
 * the return deadline), going for it themselves (at the picked time), then "Next: tap I got it back".
 */
function sellerReturnStep(r: NonNullable<RefundRequestView["request"]>, who: string): NextStepValue {
  const by = r.return_deadline ?? r.return_by;
  if (r.return_way === "collect") return { who: "you", text: t("drf.pickUpFrom", { who }), by: r.return_at ? at(r.return_at) : null };
  if (r.return_dropped_off_at && r.return_way === "drop_off") return { who: "you", text: t("drf.tapBack"), by: null };
  return { who: "them", text: t("drf.waitReturn", { who }), by: by ? at(by) : null };
}

type Answer = "full" | "part" | "decline";

/** DEC-254: why the seller's Send answer is dark, in the same order as its disabled rule; null when it can be sent. */
export function sendAnswerWhy(choice: Answer | null, offerCents: number | null, neverGotIt: boolean, picked: boolean, itemsCents: number): string | null {
  if (!choice) return t("drr.pickAnswer");
  if (choice === "part" && offerCents === null) return t("drr.enterAmount", { price: refundDollars(itemsCents) });
  // DEC-261: the server refuses an offer at or above the item price (invalid_amount); say so before Send.
  if (choice === "part" && offerCents !== null && offerCents >= itemsCents) return t("drr.offerBelow", { price: refundDollars(itemsCents) });
  if (choice === "full" && !neverGotIt && !picked) return t("drr.pickWayBack");
  return null;
}

function DeclutterRefundSeller({ v, who }: { v: RefundRequestView; who: string }) {
  const refresh = useRefresh(v.order_id);
  // BUY-26: nothing is picked for the seller, and sending asks once, naming the money.
  const [choice, setChoice] = useState<Answer | null>(null);
  const [askingSend, setAskingSend] = useState(false);
  const neverGotIt = v.request?.reason === "not_received";
  const neverGotItCents = v.never_got_it_refund_cents ?? v.full_refund_cents;
  // V-622: the seller is told, before they answer and before they confirm, that they cover the card network's part.
  const sellerCovers = v.request?.reason === "not_as_described" && everythingBack(v);
  const canDropOff = v.can_drop_off !== false;
  // Owner 2026-10-21: the amount starts EMPTY.
  const [amount, setAmount] = useState("");
  const offerCents = offerCentsFromInput(amount);
  // Declutter returns: the way back is picked with "Refund in full" and sent in the same call.
  const [pick, setPick] = useState(() => emptyReturnPick(canDropOff));
  const pickArgs = returnPickArgs(pick);
  // A3-74: the seller's side on a part offer or a no (optional words, up to 3 photos), uploaded when sent.
  const [sideNote, setSideNote] = useState("");
  const [sidePhotos, setSidePhotos] = useState<File[]>([]);
  const send = useMutation({
    mutationFn: async (): Promise<{ result: string }> => {
      const r = v.request;
      // BUY-25: on "never got it" there is no way back to pick, and the refund goes at once.
      if (r && choice === "full" && pickArgs && !neverGotIt) return acceptRefundWithReturn(r.id, pick.way, pickArgs.day, pickArgs.atIso);
      const paths = choice !== "full" && sidePhotos.length ? await uploadProblemPhotos(v.order_id, sidePhotos) : [];
      return answerRefund(r?.id ?? "", choice ?? "decline", choice === "part" ? offerCents : null, choice === "full" ? "" : sideNote, paths);
    },
    onSuccess: (r) => {
      toast(t(r.result === "returning" ? "drf.agreedToast" : r.result === "refunded" ? "drf.refundSent" : r.result === "offered" ? "drf.offerSent" : "drf.answerSent"));
      setAskingSend(false);
      refresh();
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const [confirmBack, setConfirmBack] = useState(false);
  const [backPhoto, setBackPhoto] = useState<File | null>(null);
  const { user } = useAuthReady();
  const back = useMutation({
    mutationFn: async () => confirmItemReturned(v.request?.id ?? "", await sellerReturnPhotoPath(user?.id, v.order_id, backPhoto)),
    onSuccess: () => { toast(t("drf.refundSent")); refresh(); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const r = v.request;
  if (!r) return null;
  if (r.status === "agreed") return <DeclutterRefundSettled v={v} />;
  if (r.status === "returning") {
    return (
      <div className="space-y-2" data-refund-returning="">
        <NextStep value={sellerReturnStep(r, who)} />
        <p className="text-ds-13">{t(r.admin_decided ? "drf.weDecidedSeller" : "drf.sellerReturning", { who, amount: refundDollars(returnCents(v)) })}</p>
        <DeclutterReturnSellerInfo v={v} who={who} />
        {r.return_way && <DeclutterReturnPhotoPick orderId={v.order_id} file={backPhoto} onFile={setBackPhoto} />}
        <Button type="button" variant="primary" size="sm" disabled={back.isPending} onClick={() => setConfirmBack(true)}>{t("drf.gotBack")}</Button>
        {/* Money review 2026-10-27: sending the refund can't be undone, so the tap asks once. Deep audit 2026-10-28 #59:
            in Declutter's one confirm style (ConfirmSheet), like every other "I got it". */}
        <ConfirmSheet
          open={confirmBack}
          pending={back.isPending}
          title={t("drf.haveBackTitle")}
          confirmLabel={back.isPending ? t("drf.sending") : t("drf.yesSend")}
          cancelLabel={t("drf.notYet")}
          onConfirm={() => back.mutate(undefined, { onSettled: () => setConfirmBack(false) })}
          onClose={() => setConfirmBack(false)}
          testId="refund-item-back"
        >
          {t(sellerCovers ? "drf.backBodyCovers" : "drf.backBody", { amount: refundDollars(returnCents(v)), who })}
        </ConfirmSheet>
        {(r.return_deadline ?? r.return_by) && <p className="text-ds-12 text-muted-foreground">{t(r.admin_decided ? "drf.sentByItself" : "drf.tapBy", { when: at(r.return_deadline ?? r.return_by ?? "") })}</p>}
      </div>
    );
  }
  if (r.status === "offered") return <p className="text-ds-13">{t("drf.youOffered", { amount: refundDollars(r.offer_cents ?? 0), who })}</p>;
  if (r.status === "declined" && r.admin_decided) return <p className="text-ds-13" data-refund-admin-decided="">{t("drf.adminYou")}</p>;
  // Audit 12-1 #143 (Low): the "we" voice the rest of Declutter uses (#34), not "ask Louisiana Helpr".
  if (r.status === "declined") return <p className="text-ds-13">{r.report_until ? t("drf.youSaidNoUntil", { who: cap(who), when: at(r.report_until) }) : t("drf.youSaidNo", { who: cap(who) })}</p>;
  if (r.status === "to_admin") return <p className="text-ds-13" data-refund-to-admin="">{/* Audit 11-30 #34: "we", not "Louisiana Helpr" twice beside "we". */}{t("drf.toAdminSeller")}{decidesBy(r.decide_by)}</p>;
  if (r.status === "withdrawn") return <p className="text-ds-13 text-muted-foreground">{t("drf.theyWithdrew", { who: cap(who) })}</p>;
  const id = `dcl-answer-${r.id}`;
  return (
    <fieldset className="space-y-2 rounded-xl border border-border p-3" data-refund-answer="">
      <legend className="px-1 text-ds-13 font-semibold">{t("drf.legendSeller")}</legend>
      <NextStep value={{ who: "you", text: t("drf.answerStep"), by: at(r.answer_by) }} />
      <p className="text-ds-13">
        <span className="font-medium">{reasonWords(r.reason)}.</span> {t("drf.says", { who: cap(who), note: r.note })}
      </p>
      <ProblemPhotos paths={r.photo_paths ?? []} />
      {/* D2-15: the app's one "pick one" list, not browser radios. */}
      <RadioCardList
        label={t("drf.yourAnswer")}
        required
        options={[
          {
            value: "full",
            label: t("drf.full"),
            sub: neverGotIt
              ? t("drf.fullSubNever", { who: cap(who), amount: refundDollars(neverGotItCents) })
              // Area 06 L10 (11-18): copy only. "$41 on a $40 item" read as a mistake; the amount now says what it is.
              : t(sellerCovers ? (v.delivery_kept_cents > 0 ? "drf.fullSubItemCovers" : "drf.fullSubAllCovers") : v.delivery_kept_cents > 0 ? "drf.fullSubItem" : "drf.fullSubAll", { who: cap(who), amount: refundDollars(v.full_refund_cents) }),
          },
          { value: "part", label: t("drf.part"), sub: t("drf.partSub", { who: cap(who) }) },
          { value: "decline", label: t("drf.decline"), sub: t("drf.declineSub", { who: cap(who) }) },
        ]}
        value={choice ?? ""}
        onChange={(c, via) => { if (via === "click") hapticLight(); setChoice(c as Answer); }}
      />
      {choice === "full" && !neverGotIt && <DeclutterReturnWayPicker id={id} who={who} canDropOff={canDropOff} value={pick} onChange={setPick} />}
      {choice === "part" && (
        <div>
          <label htmlFor={`${id}-amount`} className="block text-ds-11 font-medium">{t("drf.howMuch", { amount: refundDollars(v.items_cents) })}</label>
          <Input id={`${id}-amount`} className={amountInput} inputMode="decimal" value={amount} placeholder="$" onChange={(e) => setAmount(e.target.value)} />
        </div>
      )}
      {(choice === "part" || choice === "decline") && (
        <SellerSideFields id={id} note={sideNote} onNote={setSideNote} photos={sidePhotos} onPhotos={setSidePhotos} disabled={send.isPending} />
      )}
      {/* DEC-254 / FTU-0817: a dark Send answer says what is missing. */}
      {!send.isPending && sendAnswerWhy(choice, offerCents, neverGotIt, !!pickArgs, v.items_cents) && (
        <p className="text-ds-12 text-muted-foreground" data-refund-answer-why="">{sendAnswerWhy(choice, offerCents, neverGotIt, !!pickArgs, v.items_cents)}</p>
      )}
      <Button type="button" variant="primary" size="sm" disabled={send.isPending || !choice || (choice === "part" && (offerCents === null || offerCents >= v.items_cents)) || (choice === "full" && !neverGotIt && !pickArgs)} onClick={() => setAskingSend(true)}>
        {t("drf.sendAnswer")}
      </Button>
      <ConfirmSheet
        open={askingSend}
        pending={send.isPending}
        title={t(choice === "full" ? "drf.titleFull" : choice === "part" ? "drf.titlePart" : "drf.titleNo")}
        confirmLabel={send.isPending ? t("drf.sending") : t("drf.sendAnswer")}
        cancelLabel={t("drf.notYet")}
        onConfirm={() => send.mutate(undefined, { onSettled: () => setAskingSend(false) })}
        onClose={() => setAskingSend(false)}
        testId="refund-answer"
      >
        {choice === "full"
          ? (neverGotIt ? t("drf.bodyFullNever", { amount: refundDollars(neverGotItCents), who }) : t(sellerCovers ? "drf.bodyFullCovers" : "drf.bodyFull", { who, amount: refundDollars(v.full_refund_cents) }))
          : choice === "part" ? t("drf.bodyPart", { who: cap(who), amount: refundDollars(offerCents ?? 0) })
          : t("drf.bodyNo", { who: cap(who) })}
      </ConfirmSheet>
      <p className="text-ds-12 text-muted-foreground">{t("drf.youNoAnswerPayout")}</p>
    </fieldset>
  );
}
