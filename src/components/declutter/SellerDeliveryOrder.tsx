/**
 * A paid seller-delivered order, for both sides (migration 20261027153244;
 * switch declutter_seller_delivery; docs/specs/declutter-seller-delivery.md).
 * Loaded on its own from the order card (Q178: off /posts' critical path).
 *
 * What each side sees and can do, all decided on the server:
 *   both    the booked time, the buyer's door choice, a new time (ask from the
 *           seller's open times, once per side; the other side accepts),
 *           Report a problem
 *   seller  the buyer's address (after payment only), "Delivered" (a photo
 *           when left at the door) / "Handed over"
 *   buyer   change the door choice, "I got it", "It wasn't delivered" (from
 *           15 minutes after the hour ends)
 * Neither side can cancel a paid order (owner 2026-10-29, Q2477: "once they pay it can only be
 * rescheduled once. never cancelled."; migration 20261030002630 makes both cancel RPCs refuse).
 */
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";
// Audit 12-1 #6: "Sat, Oct 25, 2:05 PM" in Louisiana time, in the reader's language (was an en-US formatter).
import { orderWhen } from "@/lib/declutter/timeLeft";
import { PhotoPickButton } from "@/components/ui/PhotoPickButton";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { confirmHandover, fetchMyHandover, handoverPhotoUrl, uploadHandoverPhoto } from "@/lib/declutter/handover";
import { markReviewPrompt } from "@/lib/declutter/reviewPrompt";
import {
  answerDeliveryTime,
  deliveryPhotoPosition,
  fetchDeliveryOpenTimes,
  fetchSellerDeliveryBooking,
  groupSlotsByDay,
  markDelivered,
  proposeDeliveryTime,
  reportNotDelivered,
  sameSlot,
  setDeliveryHandoff,
  slotLabel,
  slotTimeLabel,
  type DeliveryHandoff,
  type SellerDeliveryBooking,
} from "@/lib/declutter/sellerDelivery";
import { sellerDeliveryErrorMessage } from "@/lib/declutter/sellerDeliveryErrors";
import { ErrorState } from "@/components/ui/ErrorState";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { FallbackImg } from "./FallbackImg";
import { useDeliveryBookBy } from "./DeclutterPorchHandover";
import { bookByWords } from "@/lib/declutter/orderPickupTimes";
import { OrderTalkButton } from "./DeclutterOrderTalk";

// min-h-11: the 44px tap floor (they were 36px; Declutter audit 2026-10-28).

/** The Louisiana calendar day of an instant, "2026-11-01" (sorts as text). */
const LA_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" });
const laDay = (ms: number) => LA_DAY.format(new Date(ms));
/** Audit 12-1 #6 (round 2): the door choice in the viewer's language (the checkout's HANDOFF_WORDS is English). */
const HANDOFF_TITLE = { leave: "dso.handoffLeave", hand: "dso.handoffHand" } as const satisfies Record<DeliveryHandoff, string>;

/** Which buttons a side gets right now (pure, so the rules are tested apart from the screen). */
/** A card button that opens its sheet at once; `n` counts the taps, so a second tap after closing opens it again. */
export interface CardAsk { what: "gotIt" | "notDelivered"; n: number }

export function sellerDeliveryActions(b: SellerDeliveryBooking, now: number = Date.now()) {
  const booked = b.status === "booked" && !!b.slot_start;
  const marked = !!b.delivered_at;
  const started = booked && now >= Date.parse(b.slot_start!);
  const open = b.order_status === "paid";
  const slotOver = booked && now >= Date.parse(b.slot_end ?? b.slot_start!);
  return {
    markDelivered: open && b.side === "seller" && started && !marked,
    // Deep audit 2026-10-28 B-7 (#7): "I got it" showed a day before the delivery and one tap finished the sale.
    // It now shows once the seller marked it delivered, or from the delivery day (Louisiana time); it still asks first.
    gotIt: open && b.side === "buyer" && (marked || (booked && laDay(now) >= laDay(Date.parse(b.slot_start!)))),
    notDelivered: open && b.side === "buyer" && booked && !marked && !!b.not_delivered_from && now >= Date.parse(b.not_delivered_from),
    // AUD31-38: door or hand is a choice for a delivery still to come; once its hour has passed it is not (the card is
    // late, and It wasn't delivered / a new time lead). The panel also hides it during the seller's 24 hours to answer.
    changeHandoff: open && b.side === "buyer" && !marked && (b.status === "needs_time" || (b.status === "booked" && !slotOver)),
    askNewTime: open && !marked && (b.status === "booked" || b.status === "needs_time") && b.proposals_left > 0 && !(b.proposed_by === b.side),
    answerProposal: open && !!b.proposed_start && b.proposed_by !== b.side,
    withdrawProposal: open && !!b.proposed_start && b.proposed_by === b.side,
  };
}

/** What each money moment says before it runs (the words window.confirm used to carry, plus "I got it", which had none). */
/** Audit 12-1 #6: in the reader's language (dsd.*); #152: "we look at both sides", the problem copy's own voice. */
/** Polish 12-2 #139: the seller's "Handed over" / "Delivered" asks first too; one mis-tap started the buyer's clock. */
type PanelAsk = "gotIt" | "notDelivered" | "delivered";
const askWords = (ask: PanelAsk, hand: boolean) => ask === "gotIt"
  ? { title: t("dhs.haveIt"), confirm: t("dhs.gotIt"), cancel: t("dhs.notNow"), words: t("dsd.gotItWords") }
  : ask === "delivered"
    ? { title: t(hand ? "dso.handedQ" : "dso.leftQ"), confirm: t(hand ? "dso.handedBtn" : "dso.deliveredBtn"), cancel: t("dhs.notYet"), words: t("dso.markWords") }
    : { title: t("dsd.notDeliveredQ"), confirm: t("dsd.notDelivered"), cancel: t("dhs.notNow"), words: t("dsd.notDeliveredWords") };

/**
 * `problemOpen` (audit 1030 DB-2): a problem report is open on this order, so Louisiana Helpr decides before anyone is
 * paid. The panel then offers no "I got it" (the server refuses it: problem_open), no "Tap I got it ... 24 hours" line
 * and no second "Report a problem"; the card's own note says a problem is open.
 */
/** `askFor` (deep audit 11-22 #15): the card's own button was tapped, so its sheet opens at once (each tap is a new `n`). */
export function SellerDeliveryOrderPanel({ orderId, userId, onProblem, problemOpen = false, trade = false, askFor = null }: { orderId: string; userId: string; onProblem: () => void; problemOpen?: boolean; trade?: boolean; askFor?: CardAsk | null }) {
  const qc = useQueryClient();
  const key = ["declutter", "seller-delivery-booking", orderId] as const;
  const booking = useQuery({ queryKey: key, queryFn: () => fetchSellerDeliveryBooking(orderId) });
  // Review of 7496d29c8b #2: during "It wasn't delivered"'s 24 hours the time stands (the server refuses a move: no_show_waiting).
  const handoverRow = useQuery({ queryKey: ["declutter", "handover", orderId], queryFn: () => fetchMyHandover(orderId) });
  const noShowWaiting = !!handoverRow.data?.no_show_reported_at;
  const bookBy = useDeliveryBookBy(orderId, booking.data?.status === "needs_time");
  const [moving, setMoving] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  // The money moments ask in the app, never window.confirm (lead 2026-10-28, DeclutterConfirmSheet).
  const [ask, setAsk] = useState<PanelAsk | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["declutter", "my-cart"] });
    void qc.invalidateQueries({ queryKey: ["declutter", "payouts"] });
    void qc.invalidateQueries({ queryKey: ["declutter", "handover", orderId] });
  };
  const act = <T, V = void>(fn: (v: V) => Promise<T>, done: string | ((r: T) => string)) =>
    ({ mutationFn: fn, onSuccess: (r: T) => { toast(typeof done === "string" ? done : done(r)); refresh(); },
       onError: (err: unknown) => toast.error(sellerDeliveryErrorMessage(err)) });
  const b = booking.data;
  // A photo is taken at the buyer's door (20261028235709): the position first, so a refusal uploads nothing.
  const delivered = useMutation(act(async () => {
    const where = photo ? await deliveryPhotoPosition() : null;
    return markDelivered(orderId, photo ? await uploadHandoverPhoto(userId, orderId, photo) : "", where);
  },
    // LEAD-DOOR-PAYLINE: "paid when the buyer confirms" was a day early (the buyer's 24 hours to ask for a refund follow).
    b?.handoff === "hand" ? t("dso.markedHanded") : t("dso.markedDelivered")));
  // Deep audit 11-22 #15: the card's "I got it" / "It wasn't delivered" opens its sheet here, never a second button to find.
  const cardAsk = askFor && b && !problemOpen ? askFor : null;
  const canNow = b ? sellerDeliveryActions(b) : null;
  const askNow = cardAsk && canNow && (cardAsk.what === "gotIt" ? canNow.gotIt : canNow.notDelivered && !noShowWaiting) ? cardAsk : null;
  useEffect(() => { if (askNow) setAsk(askNow.what); }, [askNow?.what, askNow?.n]);
  const gotIt = useMutation(act(async () => { const r = await confirmHandover(orderId); markReviewPrompt(orderId); return r; }, () => t("dso.handoverDone")));
  const notDelivered = useMutation(act(async () => { await reportNotDelivered(orderId); void qc.invalidateQueries({ queryKey: ["declutter", "handover", orderId] }); }, () => t("dso.toldSeller")));
  const handoff = useMutation(act((h: DeliveryHandoff) => setDeliveryHandoff(orderId, h), () => t("dso.handoffSaved")));
  const answer = useMutation(act((accept: boolean) => answerDeliveryTime(orderId, accept),
    (r) => (r === "moved" ? t("dso.timeChanged") : r === "slot_taken" ? t("dso.slotTaken") : t("dso.keepsTime"))));
  if (booking.isLoading) return <p className="text-ds-13 text-muted-foreground" role="status">{t("dso.loading")}</p>;
  // A failed read is an error with a retry, like every Declutter list (audit 2026-10-28: it was a grey line with no way to try again).
  if (booking.isError || !b) {
    return <ErrorState variant="inline" title={t("dso.loadFailed")} body={sellerDeliveryErrorMessage(booking.error)} onRetry={() => void booking.refetch()} />;
  }
  const can = sellerDeliveryActions(b);
  // AUD31-2: late = the buyer may say it wasn't delivered (past not_delivered_from, never marked delivered).
  const late = can.notDelivered && !noShowWaiting;
  const busy = delivered.isPending || gotIt.isPending || notDelivered.isPending || handoff.isPending || answer.isPending;
  const fileId = `sd-photo-${orderId}`;
  // A3-73: while the choice shows as chips, the summary line would say the same words a second time.
  const handoffChips = can.changeHandoff && !noShowWaiting;
  return (
    <div className="space-y-3" data-seller-delivery-order="">
      <div className="rounded-xl bg-muted/50 px-3 py-2 text-ds-13 space-y-1">
        <p className="font-semibold">
          {b.status === "needs_time" ? t("dso.pickNew")
            : b.slot_start ? t("dso.deliveryAt", { when: slotLabel(b.slot_start) }) : t("dso.delivery")}
        </p>
        {/* A3-72 (lead 11-01 5:34 PM + 9:05 PM): what happens at book_by, on both sides. */}
        {b.status === "needs_time" && bookBy && b.order_status === "paid" && (
          <p data-delivery-book-by="">{b.side === "buyer"
            ? t("dso.bookByBuyer", { by: bookByWords(bookBy) })
            : t("dso.bookBySeller", { by: bookByWords(bookBy) })}</p>
        )}
        {!handoffChips && <p className="text-muted-foreground">{t(HANDOFF_TITLE[b.handoff])}{b.side === "seller" ? t("dso.buyersChoice") : ""}</p>}
        {b.side === "seller" && b.dropoff_address && <p>{t("dso.deliverTo", { address: b.dropoff_address })}</p>}
        {/* Area 06 M13 (11-18): the seller was never told when "Delivered" can be tapped. */}
        {b.side === "seller" && b.order_status === "paid" && b.status === "booked" && !b.delivered_at && !can.markDelivered && (
          <p data-delivered-later="">{t(b.handoff === "hand" ? "dso.tapHandedLater" : "dso.tapDeliveredLater")}</p>
        )}
        {b.side === "buyer" && !can.gotIt && !problemOpen && b.order_status === "paid" && b.status === "booked" && !b.delivered_at && (
          <p data-got-it-later="">{t("dso.gotItLater")}</p>
        )}
        {b.delivered_at && <p>{t(b.handoff === "hand" ? "dso.wasHanded" : "dso.wasLeft")}{problemOpen ? null : b.side === "buyer" ? ` ${t("dso.afterBuyer")}` : ` ${t("dso.afterSeller")}`}</p>}
      </div>
      {b.delivered_at && b.delivered_photo_path && <DeliveredPhoto path={b.delivered_photo_path} hand={b.handoff === "hand"} at={b.delivered_at} mine={b.side === "seller"} />}
      {handoffChips && (
        <div role="radiogroup" aria-labelledby={`sd-handoff-${orderId}`} className="flex flex-wrap items-center gap-2">
          <p id={`sd-handoff-${orderId}`} className="w-full text-ds-13 font-medium">{t("dso.whenArrives")}</p>
          {(["leave", "hand"] as const).map((h) => (
            <ChoicePill key={h} selected={b.handoff === h} disabled={busy} onClick={() => b.handoff !== h && handoff.mutate(h)}>{t(HANDOFF_TITLE[h])}</ChoicePill>
          ))}
        </div>
      )}
      {b.proposed_start && (
        <div className="rounded-xl border border-border px-3 py-2 text-ds-13 space-y-2" role="status">
          <p>{t(b.proposed_by === b.side ? "dso.youAsked" : b.proposed_by === "seller" ? "dso.sellerAsked" : "dso.buyerAsked", { when: slotLabel(b.proposed_start) })}</p>
          <div className="flex flex-wrap gap-2">
            {can.answerProposal && !noShowWaiting && <Button type="button" variant="primary" size="sm" disabled={busy} onClick={() => answer.mutate(true)}>{t("dso.accept")}</Button>}
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => answer.mutate(false)}>{t(can.withdrawProposal ? "dso.takeBack" : "dso.keepCurrent")}</Button>
          </div>
        </div>
      )}
      {can.markDelivered && !noShowWaiting && (
        <div className="space-y-2">
          <label htmlFor={fileId} className="block text-ds-11 font-medium">
            {t(b.handoff === "leave" ? "dso.photoLeave" : "dso.photoHand")}
          </label>
          <PhotoPickButton id={fileId} picked={photo} disabled={busy} onPick={setPhoto} />
          <Button type="button" variant="primary" size="sm" disabled={busy || (b.handoff === "leave" && !photo)} onClick={() => setAsk("delivered")}>
            {t(b.handoff === "hand" ? "dso.handedBtn" : "dso.deliveredBtn")}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2" data-seller-delivery-actions="">
        {/* AUD31-2: past its window and never marked delivered, the delivery is late: "It wasn't delivered" leads (the
            main button) and "Ask for a new time" follows; "I got it" stays, after them, as an ordinary button. */}
        {late && <Button type="button" variant="primary" size="sm" disabled={busy} onClick={() => setAsk("notDelivered")}>{t("dsd.notDelivered")}</Button>}
        {can.gotIt && !problemOpen && !late && <Button type="button" variant="primary" size="sm" disabled={busy} onClick={() => setAsk("gotIt")}>{t("dhs.gotIt")}</Button>}
        {/* Audit 11-10 F385: four equal outlined buttons hid which one was the move. Only a real move is a button
            ("Pick a time", "I got it", "It wasn't delivered"); "Ask for a new time" and "Report a problem" are text links. */}
        {can.askNewTime && !noShowWaiting && (b.status === "needs_time" && b.side === "buyer"
          ? <Button type="button" variant="primary" size="sm" disabled={busy} onClick={() => setMoving((m) => !m)}>{t("dsd.pickTime")}</Button>
          : <Button type="button" variant="link" size="sm" disabled={busy} onClick={() => setMoving((m) => !m)}>{t("dsd.askNewTime")}</Button>)}
        {can.gotIt && !problemOpen && late && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setAsk("gotIt")}>{t("dhs.gotIt")}</Button>}
        {!problemOpen && <Button type="button" variant="link" size="sm" onClick={onProblem}>{t("dpf.report")}</Button>}
      </div>
      {ask && (
        <ConfirmSheet open title={askWords(ask, b.handoff === "hand").title} confirmLabel={askWords(ask, b.handoff === "hand").confirm} cancelLabel={askWords(ask, b.handoff === "hand").cancel} pending={busy} testId={`seller-delivery-${ask}`}
          onClose={() => setAsk(null)}
          onConfirm={() => ({ gotIt, notDelivered, delivered })[ask].mutate(undefined, { onSettled: () => setAsk(null) })}>
          {askWords(ask, b.handoff === "hand").words}
        </ConfirmSheet>
      )}
      {moving && can.askNewTime && <NewTimePicker orderId={orderId} current={b} trade={trade} onDone={() => { setMoving(false); refresh(); }} />}
    </div>
  );
}

/**
 * Audit 2026-10-30 DB-8: the notice told the buyer the seller took a photo, and no screen showed it. The photo the
 * seller took at the buyer's address (declutter_seller_delivery_booking's delivered_photo_path, the order's handover
 * photo), for both sides; the private bucket lets the two sides of the order read it (declutter_handover_photo_access).
 */
function DeliveredPhoto({ path, hand, at, mine }: { path: string; hand: boolean; at: string; mine: boolean }) {
  const url = useQuery({ queryKey: ["declutter", "handover-photo", path], queryFn: () => handoverPhotoUrl(path), staleTime: 5 * 60_000 });
  // AUD31-5: the seller's own card says "Your photo"; the buyer's names the seller.
  const label = mine
    ? t(hand ? "dso.ph.mineHand" : "dso.ph.mineLeft")
    : t(hand ? "dso.ph.theirsHand" : "dso.ph.theirsLeft");
  return (
    <figure className="space-y-1.5" data-delivered-photo="">
      <div className="aspect-[4/3] w-full overflow-hidden rounded-2xl bg-photo-empty">
        {url.data && <FallbackImg src={url.data} alt={label} className="h-full w-full object-cover" />}
      </div>
      {url.isSuccess && !url.data && <p className="text-ds-11" role="alert">{t("dso.ph.failed")}</p>}
      <figcaption className="text-ds-13 text-muted-foreground">{t("dso.ph.taken", { label, when: orderWhen(at) })}</figcaption>
    </figure>
  );
}

function NewTimePicker({ orderId, current, onDone, trade = false }: { orderId: string; current: SellerDeliveryBooking; onDone: () => void; trade?: boolean }) {
  const times = useQuery({ queryKey: ["declutter", "seller-delivery-times", orderId], queryFn: () => fetchDeliveryOpenTimes(orderId) });
  const inRouter = useInRouterContext();
  const [slot, setSlot] = useState<string | null>(null);
  const days = groupSlotsByDay((times.data?.slots ?? []).filter((s) => !sameSlot(s, current.slot_start)));
  const [day, setDay] = useState<string | null>(null);
  const shown = days.find((d) => d.day === day) ?? days[0];
  const propose = useMutation({
    mutationFn: () => proposeDeliveryTime(orderId, slot!),
    onSuccess: (r) => { toast(r === "booked" ? t("dso.booked") : t("dso.asked")); onDone(); },
    onError: (err) => toast.error(sellerDeliveryErrorMessage(err)),
  });
  if (times.isLoading) return <p className="text-ds-13 text-muted-foreground" role="status">{t("dso.loadingTimes")}</p>;
  if (times.isError) return <ErrorState variant="inline" title={t("dso.timesFailed")} body={sellerDeliveryErrorMessage(times.error)} onRetry={() => void times.refetch()} />;
  // A3-72: a buyer who must pick a time and finds none is told what to do (Report a problem stays on the panel).
  if (!shown && current.status === "needs_time" && current.side === "buyer") {
    return (
      <div className="space-y-2" role="status" data-no-open-times="">
        <p className="text-ds-13">{t("dso.noTimesBuyer")}</p>
        <OrderTalkButton orderId={orderId} side="buyer" trade={trade} />
      </div>
    );
  }
  // Walk 3 DS3-5 (12-1): the seller's "Ask for a new time" with none open was a dead end (one grey line). The seller
  // owns the times, so it says where to add them and offers the chat, as the buyer's no-times note does.
  if (!shown && current.side === "seller") {
    return (
      <div className="space-y-2" role="status" data-no-open-times="seller">
        <p className="text-ds-13">{t("dso.noTimesSeller")} {inRouter && <Link to="/declutter/settings" className="link-standard underline font-semibold" data-add-delivery-times="">{t("dso.addTimes")}</Link>}</p>
        <OrderTalkButton orderId={orderId} side="seller" trade={trade} />
      </div>
    );
  }
  if (!shown) return <p className="text-ds-13 text-muted-foreground" role="status">{t("dso.noOtherTimes")}</p>;
  return (
    <div className="space-y-2 rounded-xl border border-border p-3">
      {/* DEC-216 (audit 12-03): each side can move a booked delivery once (rules.proposals_per_side 1). */}
      {!(current.status === "needs_time" && current.side === "buyer") && (
        <p className="text-ds-11 text-muted-foreground" data-move-once="">{t("dso.moveOnce")}</p>
      )}
      <div role="radiogroup" aria-label={t("dso.newDay")} className="flex flex-wrap gap-2">
        {days.map((d) => <ChoicePill key={d.day} selected={d.day === shown.day} onClick={() => { setDay(d.day); setSlot(null); }}>{d.label}</ChoicePill>)}
      </div>
      <div role="radiogroup" aria-label={t("dso.newTime")} className="flex flex-wrap gap-2">
        {shown.slots.map((s) => <ChoicePill key={s} selected={sameSlot(s, slot)} onClick={() => setSlot(s)}>{slotTimeLabel(s, times.data?.slot_minutes)}</ChoicePill>)}
      </div>
      <Button type="button" variant="primary" size="sm" disabled={!slot || propose.isPending} onClick={() => propose.mutate()}>
        {t(current.status === "needs_time" && current.side === "buyer" ? "dso.bookThis" : "dso.askThis")}
      </Button>
    </div>
  );
}
