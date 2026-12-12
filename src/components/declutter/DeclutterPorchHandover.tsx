/**
 * Boards 71 (buyer: paid, porch pickup ready) and 72 (seller: sold, put it
 * out). Where a paid pickup stands, for both sides, read from
 * declutter_my_handover (never a code or QR, owner 2026-10-17/18). Started by
 * Builder 3b (wip/builder3b-porch 9a124b08ab), finished here.
 *   - One tracker (OrderSteps, owner 2026-10-28): porch Paid -> Day picked -> On the porch ->
 *     Picked up; door pickup Paid -> Time booked -> Picked up -> Done. Each step comes
 *     from the real row: set_out_at (the seller's porch photo), the booked
 *     slot, picked_up_at / confirmed_at, and the order's handed_over.
 *   - One line saying where it stands and what is next, by name of side.
 *   - One money note: what the buyer paid (the order's total), or what the
 *     seller is paid (the whole item price) and when, from the real rule.
 *   - The porch photo IS the handover (board 159): once the seller posts it,
 *     both sides see it (private bucket, a short signed link).
 *   - DC-16 (Declutter selling audit 2026-10-30): ONE sale card. Only porch and door-pickup sales drew this tracker,
 *     sentence and money note on the seller's side; a seller-delivers sale (and a meetup) opened straight into its
 *     booking panel with no steps and no "You get $X" note. Every pickup kind uses PickupStatus now, and a
 *     seller-delivers sale uses SellerDeliveryStatus: the same three parts, its steps read from the delivery booking.
 */
import { Link } from "react-router-dom";
import { useState } from "react";
import { checkWindowEnds, orderWhen, payoutDayAfterWindow } from "@/lib/declutter/timeLeft";
import { payoutAccountReady } from "@/lib/payoutAccountReady";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { usePayoutChecking } from "@/hooks/usePayoutChecking";
import { useQuery } from "@tanstack/react-query";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { ErrorState } from "@/components/ui/ErrorState";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchMyHandover, handoverPhotoUrl } from "@/lib/declutter/handover";
import { fetchSellerDeliveryBooking, slotLabel } from "@/lib/declutter/sellerDelivery";
import { formatPrice } from "@/lib/declutter/distance";
import { OrderSteps, orderStepAt, type OrderFacts } from "./OrderSteps";
import { NextStep, type NextStepValue } from "@/components/ui/NextStep";
import { useMyPaidCents } from "./useMyPaidCents";
import { pickupTimeOver, porchDayIsNow, porchDayNear, porchDayPassed, porchDayWords, porchPhotoDay } from "./DeclutterPorchDay";
import { problemOnHold } from "./DeclutterProblemOpen";
import { GOOD_NEWS_NOTE } from "./goodNews";
import { REFUNDED_IN_FULL } from "@/lib/declutter/refundRequests";
import { sellerPayoutRule, type SellerPayoutKind } from "@/lib/declutter/sellerPayoutRule";
import { fetchOrderPickupTimes, orderPickupTimesKey, orderTimeWords } from "@/lib/declutter/orderPickupTimes";
import { useOrderOtherPerson } from "./useOrderOtherPerson";
import { refundAwaitsSeller } from "./useSellerReportsToAnswer";
import { useBuyerCheckWindow } from "./BuyerCheckWindow";
import { fetchRefundRequestView, type RefundRequestView } from "@/lib/declutter/refundRequests";
import { bookByWords } from "@/lib/declutter/orderPickupTimes";
import { useFeature } from "@/hooks/useFeature";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { agreedRefundCents, handedOverSellerCents, preHandoverSellerCents } from "./declutterPayoutWords";
import { t } from "@/lib/i18n/language";
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { shareCentsOf, useMyManagerGrants, useOrderManagerShares } from "@/lib/declutter/managerMode";
import { useFeesOwed } from "@/components/money/payoutProblems";
import { fetchMyCart } from "@/lib/declutter/myReads";
import { fetchMySalePayouts, salePayoutsKey } from "@/lib/declutter/salePayouts";
import { declutterSalesBeforeHandover, preHandoverDebtByOrder, type SaleBeforeHandover } from "./declutterSaleMoney";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclPanels";
import "@/lib/i18n/enDeclBuy";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclPayout";

type Pickup = "porch" | "pickup_home" | "meetup";

// FTU-0832: Central (orderWhen), like the booked line on the same card.
const time = orderWhen;

export function useMyHandover(orderId: string) {
  return useQuery({ queryKey: ["declutter", "handover", orderId], queryFn: () => fetchMyHandover(orderId) });
}

/**
 * The words for where it stands, per side and step (OrderSteps: porch Paid -> Day picked -> On the porch ->
 * Picked up; door Paid -> Time booked -> Picked up -> Done). Names the other side only by role (no pronouns).
 * Plain sentences, never dot-joined fragments (lead 2026-10-28). A porch DAY (owner 2026-10-28): until the
 * seller's photo the buyer is told NOT to go; once it is in, "Pick it up today". `day` is null for a porch
 * pickup booked for a time before days existed.
 */
/** "today", "tomorrow", "on Thu, Oct 30". */
export function onDay(day: string): string {
  // FTU-0825: porchDayWords now speaks the member's language, so today/tomorrow are told apart by the day, not the word.
  const near = porchDayNear(day);
  return near === "today" ? t("dho.today") : near === "tomorrow" ? t("dho.tomorrow") : t("dho.onDay", { day: porchDayWords(day) });
}

/** A3-18 (lead 11-01 5:01 PM): the checkout time once booked ("Sat 11/2, 3–5 PM"), or "by <book_by>" while nothing is. */
type TimeWords = { chosen: string | null; by: string | null; buyer?: string | null;
  /** Q2626: a porch pickup's photo day (porchPhotoDay); before it the seller is told the day, not "put it out" now. */
  photoDay?: string | null };

export function standing(handover: Pickup, side: "buyer" | "seller", at: number, day: string | null, free = false,
  times: TimeWords = { chosen: null, by: null }): NextStepValue {
  // Owner 11-01 12:02 PM: the line is the shared next step. The viewer's own move reads "Next: <step>"; the other
  // side's move reads "Waiting on the buyer to …" / where it stands. #6: a free claim was never paid ("Claimed.").
  const paid = free ? t("dsl.nx.claimed") : t("dsl.nx.paid");
  const you = (text: string, by: string | null = null): NextStepValue => ({ who: "you", text, by });
  const them = (text: string, by: string | null = null): NextStepValue => ({ who: "them", text, by });
  const info = (text: string): NextStepValue => ({ who: "info", text });
  const { chosen, by } = times;
  // A3-49: the seller's one waiting line names the buyer ("Waiting on Ann to …"); "the buyer" until the name is in.
  const buyer = times.buyer || t("dsl.nx.theBuyer");
  // Nothing booked yet: the other side's line drops its full stop so " · by <date>" follows it.
  // Area 06b H1 (design audit 11-18): the seller's lines in the member's language (enDeclSell dsl.nx.*).
  const waiting = (key: MsgKey) => them(`${t(key, { paid, buyer })}${by ? "" : "."}`, by);
  // The booked day or time is the booking panel's line, right below; it is not repeated here.
  if (handover === "porch") {
    // LEAD-PLACE-TIMES: a porch pickup is booked for a time inside the place's hours (a day booked before stays a day).
    if (at === 0) return side === "buyer" ? you(wl("dho.nx.pickPorchTime", "Pick a time to collect it from the porch"), by) : waiting("dsl.nx.waitPickTime");
    if (at === 1) {
      // DEC-171 (Q4-78 review): the seller's photo day is over and none is in; the server takes none now.
      if (side === "seller" && times.photoDay && porchDayPassed(times.photoDay)) return info(t("dsl.nx.dayPassed"));
      // Q2626 (audit 1102c R1): booked for tomorrow, "put it out" read as tonight. Before the photo day, the day.
      const early = side === "seller" && !day && times.photoDay && !porchDayIsNow(times.photoDay) ? times.photoDay : null;
      if (side === "seller" && chosen) return you(early ? t("dsl.nx.putOutThenPhoto", { day: onDay(early) }) : t("dsl.nx.putOutPhoto"), t("dsl.nx.pickupAt", { when: chosen }));
      if (side === "seller") return day ? you(t("dsl.nx.putOutDayPhoto", { day: onDay(day) }))
        : early ? you(t("dsl.nx.putOutThenOne", { day: onDay(early) })) : you(t("dsl.nx.putOutOne"));
      if (chosen) return them(wl("dho.nx.notOutYet", "Not out yet. We'll tell you when it's on the porch"), t("dsl.nx.pickupAt", { when: chosen }));
      return them(wl("dho.nx.notOutYetGo", "Not out yet. We'll tell you when it's on the porch. Don't go before then."));
    }
    if (at === 2) {
      if (side === "seller") return them(t("dsl.nx.itsOut"));
      if (!day) return you(wl("dho.nx.pickUpAtTime", "Pick it up at your pickup time"));
      return porchDayIsNow(day) ? you(wl("dho.nx.pickUpToday", "Pick it up today")) : you(wl("dho.nx.pickUpOn", `Pick it up ${onDay(day)}`, { day: onDay(day) }));
    }
    return info(t("dsl.nx.pickedUp"));
  }
  if (handover === "meetup") {
    if (at === 0) return side === "buyer" ? you(wl("dho.nx.bookMeet", "Book a time to meet"), by) : waiting("dsl.nx.waitBookMeet");
    if (at === 1 && chosen) return side === "seller" ? you(t("dsl.nx.meetPlaceBelow"), t("dsl.nx.meetAt", { when: chosen })) : info(t("dsl.nx.meetAt", { when: chosen }));
    if (at === 1) return side === "seller" ? you(t("dsl.nx.meetTimePlaceBelow")) : info(wl("dho.nx.bookedMeet", "Booked. The time and place are below."));
    return info(at === 2 ? t("dsl.nx.met") : t("dsl.nx.handedOver"));
  }
  if (at === 0) return side === "buyer" ? you(wl("dho.nx.bookPickup", "Book a pickup time"), by) : waiting("dsl.nx.waitBookPickup");
  if (at === 1 && chosen) return side === "seller" ? you(t("dsl.nx.readyAtDoor"), t("dsl.nx.pickupAt", { when: chosen })) : info(t("dbuy.nx.doorChosenHome", { chosen }));
  if (at === 1) return side === "seller" ? you(t("dsl.nx.readyAtTime")) : info(wl("dho.nx.bookedPickup", "Booked. The pickup time is below."));
  return info(at === 2 ? t("dsl.nx.pickedUp") : t("dsl.nx.handedOver"));
}

/** DC-16: a seller-delivers sale, in the same words (OrderSteps: Paid -> Time booked -> Delivered -> Done). */
const answerByWords = orderWhen; // F367: date and Central time

/** A3-71: the seller's line once the hour has passed (late), or once the buyer says it never came (reported). */
const SELLER_DELIVERY_LATE = () => t("dsl.nx.deliveryLate");
const sellerDeliveryReported = (by: string) => t("dsl.nx.deliveryReported", { by: answerByWords(by) });

export function deliveryStanding(side: "buyer" | "seller", at: number, free: boolean, late = false, reportedBy: string | null = null,
  bookBy: string | null = null): NextStepValue {
  if (at === 1 && side === "seller" && reportedBy) return { who: "you", text: sellerDeliveryReported(reportedBy) };
  if (at === 1 && side === "seller" && late) return { who: "info", text: SELLER_DELIVERY_LATE() };
  // A3-72 (lead 11-01 5:34 PM): no time yet carries book_by (paid + 7 days); at it the order is closed and refunded in full.
  const by = bookBy ? bookByWords(bookBy) : null;
  if (at === 0) return side === "buyer" ? { who: "you", text: wl("dho.nx.pickDelivery", "Pick a delivery time"), by } : { who: "them", text: t("dsl.nx.waitDeliveryTime", { paid: free ? t("dsl.nx.claimed") : t("dsl.nx.paid") }), by };
  if (at === 1) return side === "seller" ? { who: "you", text: t("dsl.nx.deliverBelow") } : { who: "info", text: wl("dho.nx.bookedDelivery", "Booked. The delivery time is below.") };
  if (at === 2) return side === "buyer" ? { who: "you", text: wl("dho.nx.tapGotIt", "Tap I got it once you have it") } : { who: "them", text: t("dsl.nx.deliveredWaiting") };
  return { who: "info", text: t("dsl.nx.handedOver") };
}

/**
 * DEC-180 (deep audit 12-03): the seller's line once the booked door or meetup time has passed. With the buyer's
 * no-show report open it is the seller's deadline; with nothing marked it points at the two buttons that show from
 * the same moment (pickupTimeOver). The card (PickupStatus) and the order chat (OrderTalkStep) both call this, so the
 * chat never says "Have it ready at the door" while the card says "Answer the buyer's report".
 */
export function sellerPickupStep(base: NextStepValue,
  row: { no_show_answer_by?: string | null; no_show_reported_at?: string | null } | null | undefined,
  booking: { slot_start: string | null; pickup_day: string | null },
  o: { side: "buyer" | "seller"; handover: Pickup; at: number; done: boolean }): NextStepValue {
  const waitingSeller = o.side === "seller" && o.at === 1 && o.handover !== "porch" && !o.done;
  if (!waitingSeller) return base;
  const reportedBy = row?.no_show_answer_by ?? null;
  if (reportedBy) return { who: "you", text: t("dsl.nx.pickupReported", { by: orderWhen(reportedBy) }) };
  if (!row?.no_show_reported_at && pickupTimeOver(booking)) return { who: "info", text: t("dsl.nx.pickupPassed") };
  return base;
}

/**
 * DEC-179 (deep audit 12-03): the seller reported the buyer missed the pickup (declutter_report_no_show set
 * buyer_missed_at and cleared the booking). Until a new time is booked the seller's line keeps a note of it, on the card
 * (PickupStatus) and in the order chat (OrderTalkStep) alike. The buyer's own line is buyerNextStep's (OrderFacts.rebook).
 */
export function sellerMissedStep(base: NextStepValue, missedAt: string | null | undefined, slot: string | null, buyer: string | null): NextStepValue {
  if (!missedAt || slot) return base;
  return { ...base, body: t("dsl.nx.waitRebook", { buyer: buyer || t("dsl.nx.theBuyer") }) };
}

export function PickupStatus({
  orderId,
  handover,
  side,
  slot,
  day = null,
  missedAt = null,
  itemsCents,
  problemOpen = false,
  refunded = false,
  part = "all",
  payoutShown = false,
  itemCount = 1,
}: {
  orderId: string;
  handover: Pickup;
  side: "buyer" | "seller";
  /** The booked pickup time, when there is one. */
  slot: string | null;
  /** The porch pickup DAY (yyyy-mm-dd), when one is booked. */
  day?: string | null;
  /** DEC-179: when the seller reported the buyer missed the pickup (the booking's buyer_missed_at). */
  missedAt?: string | null;
  /** The items' price: what the seller keeps. */
  itemsCents: number;
  /** Audit 1b D2-2: a problem is open, so the order is on hold and the money is held until Louisiana Helpr decides. */
  problemOpen?: boolean;
  /** NIGHT-SELL-soldstates-7: the sale was refunded in full after the handover (refundedInFull). */
  refunded?: boolean;
  /** NIGHT-SELL-soldstates-3: the seller's open sale shows the tracker and its line first ("status") and the money
   *  note below the next action ("money"); every other card shows all three together. */
  part?: "all" | "status" | "money";
  /** F394: the card already shows its "Your earnings" payout line (a payout row is in), so the money note does not repeat the payout day. */
  payoutShown?: boolean;
  /** DEC-289: the sale's item count, for a flat per-item manager share. */
  itemCount?: number;
}) {
  const h = useMyHandover(orderId);
  const times = useQuery({ queryKey: orderPickupTimesKey([orderId]), queryFn: () => fetchOrderPickupTimes([orderId]) });
  // A3-49: the seller's waiting line names the buyer (the order row's buyer id, then the public first name).
  const { user } = useCurrentUser();
  const other = useOrderOtherPerson(orderId, user?.id ?? "", side);
  // A3-78: a handed-over sale with a refund request waiting on the seller says so in its next-step line, with the
  // deadline (the refund panel's own read and key).
  const refundsOn = useFeature("declutter_refund_requests");
  const refund = useQuery({ queryKey: ["declutter", "refund-request", orderId], queryFn: () => fetchRefundRequestView(orderId),
    enabled: refundsOn && side === "seller" && itemsCents > 0 && h.data?.status === "handed_over" });
  // #6 / A2-9: a free claim reads Claimed, never "You paid $0" or "You get $0": no money line at all.
  const free = itemsCents === 0;
  // A1-B2: the buyer's "You paid" is the card charge (the sale plus a first purchase's setup fee), read for the buyer
  // only; until it is in, no figure.
  const totalCents = useMyPaidCents([orderId], side === "buyer" && !free)?.get(orderId) ?? null;
  // FTU-0837: while the buyer's 24 hours to check it run (and the seller's payout waits), the bar says "Checking it".
  const checkUntil = useBuyerCheckWindow(orderId, h.data?.status === "handed_over");
  // DEC-184: a failed read used to return null and drop the tracker, the Next line and the money note with no word.
  // Q4-31 review: a seller card renders part="status" and part="money" apart; only the status part says so (one error).
  if (h.isError && part === "money") return null;
  if (h.isError) return <ErrorState variant="inline" title={t("dho.statusErr")} body={declutterErrorMessage(h.error)} onRetry={() => void h.refetch()} />;
  // The one Declutter order tracker (OrderSteps), from the real rows: the booking, the porch photo, the pickup.
  const facts: OrderFacts = {
    handover, side, free, booked: !!slot,
    out: !!h.data?.set_out_at,
    // DEC-165: the seller's own Picked up / Handed over moves their tracker, photo or not (door pickup, meetup).
    pickedUp: !!(h.data?.picked_up_at || h.data?.confirmed_at || (side === "seller" && handover !== "porch" && h.data?.seller_confirmed_at)),
    done: h.data?.status === "handed_over",
    checkOpen: !!checkUntil,
  };
  const at = orderStepAt(facts);
  const done = facts.done || at === 3;
  // Audit 11-10 F394: the seller's handed-over card said only "Picked up."; now it says when, and the money line
  // names the payout day (24 hours after the handover row's confirmed_at, the buyer's window: checkWindowEnds).
  const handedOverAt = done ? h.data?.confirmed_at ?? null : null;
  const money = <MoneyNote orderId={orderId} side={side} kind={handover} free={free} done={done} problemOpen={problemOpen} refunded={refunded} itemsCents={itemsCents} totalCents={totalCents} after="pick it up" handedOverAt={payoutShown ? null : handedOverAt} itemCount={itemCount} />;
  if (part === "money") return money;
  const stands = standing(handover, side, at, day, free, { ...orderTimeWords(times.data?.[0], handover, slot), buyer: side === "seller" ? other.first : null, photoDay: handover === "porch" ? porchPhotoDay({ pickup_day: day, slot_start: slot }) : null });
  const doneWhen0 = handedOverAt && stands.who === "info" && stands.text.endsWith(".") ? { ...stands, text: `${stands.text.slice(0, -1)} ${orderWhen(handedOverAt)}.` } : stands;
  // Polish audit 11-27 #12 (date once): on the seller's card a booked time is the booking panel's "Pickup: <day, time>"
  // line right below, so the Next line drops its " · Pickup <time>" (the order chat still says it: standing()).
  const doneWhen1 = side === "seller" && at === 1 && slot ? { ...doneWhen0, by: null } : doneWhen0;
  // Walk 3 DS3-3 (12-1): a booked pickup or meetup whose time has passed kept saying "Have it ready at the door". With
  // the buyer's no-show report open the line is the seller's deadline (as a late delivery's: deliveryStanding); with
  // nothing marked it points at the two buttons below, which show from the same moment (pickupTimeOver).
  const doneWhen = sellerPickupStep(doneWhen1, h.data, { slot_start: slot, pickup_day: day }, { side, handover, at, done });
  const nextLine = side === "seller" && at === 0 ? sellerMissedStep(doneWhen, missedAt, slot, other.first) : doneWhen; // DEC-179
  return (
    <div className="space-y-2" data-pickup-status={at}>
      <OrderSteps facts={facts} />
      <NextStep className="!text-ds-14" value={refunded && done ? { who: "info", text: REFUNDED_IN_FULL[side] } : problemOpen && !done ? { who: "info", text: problemOnHold() }
        : side === "seller" && refundAwaitsSeller(refund.data) ? sellerRefundStep(refund.data!) : nextLine} />
      {part === "all" && money}
    </div>
  );
}

/** A3-78: the seller's move on a refund request: answer it, or confirm the item came back; by its deadline. */
function sellerRefundStep(v: RefundRequestView): NextStepValue {
  const r = v.request!;
  if (r.status === "open") return { who: "you", text: t("dsl.nx.answerRefund"), by: r.answer_by ? bookByWords(r.answer_by) : null };
  return { who: "you", text: t("dsl.nx.confirmBack"), by: r.return_deadline ? bookByWords(r.return_deadline) : null };
}

/** Area 06b H1: a translated money line with its amount still in bold, as the English line had it. */
/** FTU-0826: the buyer's money line in their language; `after` is the step that pays the seller (none once done). */
function buyerPaidLine(amount: string, after: string | null) {
  const line = after == null ? wl("dho.youPaid", `You paid ${amount}.`, { amount })
    : after === "have it" ? wl("dho.youPaidHave", `You paid ${amount}. The seller is paid after you have it.`, { amount })
      : wl("dho.youPaidPick", `You paid ${amount}. The seller is paid after you pick it up.`, { amount });
  return strongAmount(line, amount);
}

function strongAmount(line: string, amount: string) {
  const i = line.indexOf(amount);
  return i < 0 ? line : <>{line.slice(0, i)}<strong className="tabular-nums">{amount}</strong>{line.slice(i + amount.length)}</>;
}

/** F394: the seller's handed-over line: the payout day while the buyer's 24 hours run, or that they are over. */
function sellerPaidWhen(cents: number, handedOverAt: string | null, held: boolean, payoutReady: boolean, setupPaused: boolean, parts = "", payoutChecking = false) {
  if (held || !handedOverAt) return null;
  // DEC-287: the seller finished Stripe and Stripe is checking the bank: no "Set up payouts" link, nothing to do.
  if (!payoutReady && payoutChecking) return <>{strongAmount(t("dsl.getOnceChecked", { amount: formatPrice(cents), parts }), formatPrice(cents))}</>;
  // F360b (lh-money-escrow review): with no ready payout account the run puts the payout off, so no day is promised.
  // While payout setup is not offered (usePayoutSetupPaused), the line never sends the seller to set it up.
  if (!payoutReady) return setupPaused
    ? <>{strongAmount(t("dsl.getOnceReady", { amount: formatPrice(cents), parts }), formatPrice(cents))}</>
    : <>{strongAmount(t("dsl.getOnceSetup", { amount: formatPrice(cents), parts }), formatPrice(cents))}{" "}<Link to="/profile?tab=payment" className="link-standard underline font-semibold" data-payout-setup-link="">{t("dsl.setUpPayouts")}</Link></>;
  const ends = checkWindowEnds(handedOverAt);
  return ends
    ? <>{strongAmount(t("dsl.getPaidOn", { amount: formatPrice(cents), parts, day: payoutDayAfterWindow(ends) }), formatPrice(cents))}</>
    : <>{strongAmount(t("dsl.getWindowOver", { amount: formatPrice(cents), parts }), formatPrice(cents))}</>;
}

/** The one money note on a sale card: what the buyer paid, or what the seller gets and when (DC-16: every kind). */
function MoneyNote({ orderId, side, kind, free, done, problemOpen, refunded = false, itemsCents, totalCents, after, deliveryCents = 0, handedOverAt = null, itemCount = 1 }: {
  /** Deep audit 1122 #5: the order, so a handed-over seller line can take this order's part refund off. */
  orderId: string;
  side: "buyer" | "seller"; kind: SellerPayoutKind; free: boolean; done: boolean; problemOpen: boolean; refunded?: boolean; itemsCents: number; totalCents: number | null; after: string;
  /** F394: the handover row's confirmed_at once handed over; the seller is paid 24 hours after it unless the buyer reports a problem. */
  handedOverAt?: string | null;
  /** AUD31-1: a seller who delivers is paid this on top of the items (declutter_complete_handover's v_rate). */
  deliveryCents?: number;
  /** DEC-289: the sale's item count, for a flat per-item manager share. */
  itemCount?: number;
}) {
  const [ruleOpen, setRuleOpen] = useState(false);
  const { profile } = useCurrentUser();
  const payoutReady = payoutAccountReady(profile);
  const setupPaused = usePayoutSetupPaused();
  const payoutChecking = usePayoutChecking(!payoutReady && side === "seller" && done);
  // Owner 2026-11-20: no setup fee comes out of a Declutter payout, so "You get" is items + delivery.
  const sellerCents = preHandoverSellerCents(itemsCents, deliveryCents);
  // Deep audit 1122 #5: after a part refund the payout is items + delivery minus the refund (declutter_rebook_payout),
  // so "You get $40 ($60 minus $20 refunded)", never "$60" over "The buyer got $20 back". The refund panel's own read
  // and key; a full refund (refunded) shows no amount at all.
  const refundsOn = useFeature("declutter_refund_requests");
  const refund = useQuery({ queryKey: ["declutter", "refund-request", orderId], queryFn: () => fetchRefundRequestView(orderId),
    enabled: refundsOn && side === "seller" && !free && done && !refunded });
  const refundedCents = refundsOn && !refunded ? agreedRefundCents(refund.data?.request) : 0;
  const paidCents = handedOverSellerCents(itemsCents, deliveryCents, refundedCents);
  const refundParts = refundedCents > 0
    ? t("dsl.refundParts", { gross: formatPrice(sellerCents), refunded: formatPrice(refundedCents) }) : "";
  // F398 (owner 11-11 ~2:10 PM): "You get $50 ($45 + $5 delivery)", the payout's own parts (items + v_rate).
  const parts = deliveryCents > 0 ? t("dsl.deliveryParts", { items: formatPrice(itemsCents), delivery: formatPrice(deliveryCents) }) : "";
  const money = free ? null
    : side === "buyer"
      // NIGHT-BUYINGopenpr-8 (buyer's held card): while a problem is open the note says "Nobody is paid until they
      // decide.", so the money line no longer says the seller is paid after the pickup right above it.
      ? totalCents != null ? <>{buyerPaidLine(formatPrice(totalCents), done || problemOpen ? null : after)}</> : null
      : done
        ? sellerPaidWhen(paidCents, handedOverAt, refunded || problemOpen, payoutReady, setupPaused, refundParts, payoutChecking)
        : problemOpen
          ? <>{strongAmount(t("dsl.heldWhile", { amount: formatPrice(sellerCents) }), formatPrice(sellerCents))}</>
        // Deep audit #31: one payout rule, the live one. LEAD-DOOR-PAYLINE: said per handover kind from the owner's
        // 10-30 rule and the server it describes (sellerPayoutRule): "I got it" pays 24 hours later; the seller's own
        // step plus the buyer's silence about 48 hours; nobody speaks, the money stays held.
        // Q2634 (owner 11-02): one line; the 10-30 rule, word for word, opens under "Details".
        // DEC-289: less the manager's share and any amount owed, which the handover takes off (PreHandoverYouGet).
        : <><PreHandoverYouGet orderId={orderId} grossCents={sellerCents} itemsCents={itemsCents} itemCount={itemCount} deliveryParts={parts} />{" "}
          {/* FTUD-11 (12-11): at a door pickup or a meetup nothing pays the seller until someone taps, so the step that
              gets them paid is on the card itself, not only under Details (declutter_mark_handover_reminders nudges too). */}
          {(kind === "pickup_home" || kind === "meetup") && <><span data-mark-to-get-paid="">{t(kind === "meetup" ? "dsl.tapHanded" : "dsl.tapPicked")}</span>{" "}</>}
          <InlineTextButton className="font-semibold underline underline-offset-2" aria-expanded={ruleOpen} data-payout-details="" onClick={() => setRuleOpen((o) => !o)}>{ruleOpen ? t("dbuy.order.hideDetails") : t("dbuy.order.details")}</InlineTextButton>
          {ruleOpen && <span className="mt-1 block" data-payout-rule="">{sellerPayoutRule(kind)} <span data-payout-when="">{t("dpo.when")}</span></span>}</>;
  // The seller's "You get $X once the sale is final" is good news: the sage tint, not the rust one a held payout
  // keeps (audit 1030 DC-13).
  const goodNews = side === "seller" && !problemOpen;
  if (!money) return null;
  return goodNews ? (
    <p className={GOOD_NEWS_NOTE} data-money-note="" data-tone="good">{money}</p>
  ) : (
    // Rust on the amount only (lead, board 65 note): the sentence is ink on the money tint.
    <p className="rounded-xl px-3 py-2 text-ds-13 text-foreground [&_strong]:text-[hsl(var(--sienna-ink))]" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }} data-money-note="">
      {money}
    </p>
  );
}

/**
 * DEC-289: the seller's "You get $X after the handover." with what the handover will take off already taken off: the
 * manager's share of this sale (declutter_complete_handover's v_share: shareCentsOf over the locked terms) and an open
 * card-fee debt from an earlier refund (declutter_consume_fee_debt, capped at what is left). It said "You get $40"
 * and then "You get $32" on the same card once the payout row came in.
 */
function PreHandoverYouGet({ orderId, grossCents, itemsCents, itemCount, deliveryParts }: {
  orderId: string; grossCents: number; itemsCents: number; itemCount: number; deliveryParts: string;
}) {
  const shares = useOrderManagerShares();
  const grants = useMyManagerGrants();
  const owed = useFeesOwed();
  const s = (shares.data ?? []).find((x) => x.order_id === orderId);
  const share = s ? Math.min(grossCents, Math.max(0, shareCentsOf(s, itemsCents, itemCount))) : 0;
  const debtOpen = (owed.data ?? []).filter((d) => d.kind === "seller").reduce((n, d) => n + d.cents, 0);
  // DEC-289 review: the debt comes off once, at the first handover, so only the oldest sale waiting on one shows it
  // (the rest of a bigger debt on the next): the Selling prompt's own cart and payout reads, split oldest first.
  const before = useSalesBeforeHandoverList(debtOpen > 0);
  const byOrder = preHandoverDebtByOrder(before, (b) => {
    const x = (shares.data ?? []).find((y) => y.order_id === b.orderId);
    return x ? shareCentsOf(x, b.itemsCents, b.count) : 0;
  }, debtOpen);
  const debt = Math.min(byOrder.get(orderId) ?? 0, grossCents - share);
  const net = grossCents - share - debt;
  const name = s ? ((grants.data ?? []).find((g) => g.manager_id === s.manager_id)?.manager_first_name || t("dsl.yourManager")) : "";
  const gross = formatPrice(grossCents);
  const parts = share > 0 && debt > 0
    ? t("dsl.minusShareOwed", { gross, share: formatPrice(share), name, owed: formatPrice(debt) })
    : share > 0 ? t("dsl.minusShare", { gross, share: formatPrice(share), name })
      : debt > 0 ? t("dsl.minusOwed", { gross, owed: formatPrice(debt) })
        : deliveryParts;
  return <>{strongAmount(t("dsl.youGetAfter", { amount: formatPrice(net), parts }), formatPrice(net))}</>;
}

/** DEC-289 review: the seller's paid sales not handed over yet, from the Selling prompt's reads and keys (no new request). */
function useSalesBeforeHandoverList(on: boolean): SaleBeforeHandover[] {
  const { user } = useCurrentUser();
  const userId = user?.id ?? "";
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: on && !!userId });
  const payouts = useQuery({ queryKey: salePayoutsKey(userId), queryFn: () => fetchMySalePayouts(userId), enabled: on && !!userId });
  return on && cart.data && payouts.data ? declutterSalesBeforeHandover(cart.data, payouts.data) : [];
}

/**
 * A3-72: book_by of a seller-delivered order whose delivery lost its time (needs_time), read from the order row
 * (20261102031000), the same key the pickup cards read. NULL while there is a time, or before the column is deployed.
 */
export function useDeliveryBookBy(orderId: string, needsTime: boolean): string | null {
  const q = useQuery({ queryKey: orderPickupTimesKey([orderId]), queryFn: () => fetchOrderPickupTimes([orderId]), enabled: needsTime });
  return needsTime ? (q.data?.find((t) => t.id === orderId)?.book_by ?? null) : null;
}

/**
 * DC-16: a seller-delivers sale's tracker, sentence and money note, the same three parts as PickupStatus. The steps
 * come from the delivery booking (the same row and query key SellerDeliveryOrderPanel reads): booked with a time,
 * delivered_at, and the order's handed_over.
 */
export function SellerDeliveryStatus({ orderId, side, itemsCents, problemOpen = false, refunded = false, itemCount = 1 }: {
  orderId: string; side: "buyer" | "seller"; itemsCents: number; problemOpen?: boolean; refunded?: boolean;
  /** DEC-289: the sale's item count, for a flat per-item manager share. */
  itemCount?: number;
}) {
  const b = useQuery({ queryKey: ["declutter", "seller-delivery-booking", orderId], queryFn: () => fetchSellerDeliveryBooking(orderId) });
  const free = itemsCents === 0;
  const totalCents = useMyPaidCents([orderId], side === "buyer" && !free)?.get(orderId) ?? null;
  // A3-71: the buyer's "it wasn't delivered" report (and the seller's answer-by) lives on the handover row.
  const h = useMyHandover(orderId);
  const bookBy = useDeliveryBookBy(orderId, b.data?.status === "needs_time");
  // FTU-0837: the same "Checking it" step while the buyer's 24 hours run (the handover row's confirmed_at).
  const checkUntil = useBuyerCheckWindow(orderId, b.data?.order_status === "handed_over");
  if (b.isError || !b.data) return null;
  const facts: OrderFacts = {
    handover: "seller_delivery", side, free,
    booked: b.data.status === "booked" && !!b.data.slot_start,
    delivered: !!b.data.delivered_at,
    done: b.data.order_status === "handed_over",
    checkOpen: !!checkUntil,
  };
  const at = orderStepAt(facts);
  const done = facts.done || at === 3;
  // AUD31-3 (the other side): a move the OTHER party asked for waits on this viewer's answer; the sentence says so
  // instead of "Booked" (the panel below has Accept the new time / Keep the current time).
  const p = b.data;
  const moveAskedOfMe = !done && !facts.delivered && p.proposed_start && p.proposed_by && p.proposed_by !== side
    ? wl("dho.nx.moveAsked", `Accept the ${p.proposed_by}'s new time, ${slotLabel(p.proposed_start)}, or keep yours, below`,
      { who: p.proposed_by === "buyer" ? t("dho.who.buyer") : t("dho.who.seller"), when: slotLabel(p.proposed_start) })
    : null;
  // Late: booked, not marked delivered, and past the point the buyer may say it didn't come (as BuyingOrders reads it).
  const late = facts.booked && !facts.delivered && !!p.not_delivered_from && Date.now() >= Date.parse(p.not_delivered_from);
  const reportedBy = !done && !facts.delivered ? (h.data?.no_show_answer_by ?? null) : null;
  return (
    <div className="space-y-2" data-pickup-status={at} data-delivery-status="">
      <OrderSteps facts={facts} />
      <NextStep className="!text-ds-14" value={refunded && done ? { who: "info", text: REFUNDED_IN_FULL[side] } : problemOpen && !done ? { who: "info", text: problemOnHold() } : moveAskedOfMe ? { who: "you", text: moveAskedOfMe } : deliveryStanding(side, at, free, late, reportedBy, bookBy)} />
      <MoneyNote orderId={orderId} side={side} kind="seller_delivery" free={free} done={done} problemOpen={problemOpen} itemsCents={itemsCents} totalCents={totalCents} after="have it"
        deliveryCents={b.data.delivery_cents ?? 0} itemCount={itemCount} />
    </div>
  );
}

/**
 * NIGHT-SELL-soldstates-7: a finished Helpr delivery on the seller's card had no tracker, only "Handed over." (the
 * delivery panel with its tracker leaves the card once the sale is done). The one tracker at its end, and one line.
 */
export function DeliveryDoneStatus({ free, refunded = false }: { free: boolean; refunded?: boolean }) {
  const facts: OrderFacts = { handover: "delivery", side: "seller", free, booked: true, pickedUp: true, delivered: true, done: true };
  return (
    <div className="space-y-2" data-pickup-status={orderStepAt(facts)} data-delivery-done="">
      <OrderSteps facts={facts} />
      <p className="text-ds-14">{refunded ? REFUNDED_IN_FULL.seller : t("dsl.nx.handedOver")}</p>
    </div>
  );
}

/**
 * NIGHT-SELL-soldstates-7: a Helpr delivery's seller card said nothing of the money until the drop-off (every other
 * kind's card shows "You get $X" from the start). The amount, in the same good-news note; the delivery panel's own
 * line gives the payout rule once the Helpr has left it.
 */
export function SellerDeliveryMoney({ itemsCents, problemOpen = false }: { itemsCents: number; problemOpen?: boolean }) {
  if (itemsCents === 0) return null;
  return problemOpen ? (
    <p className="rounded-xl px-3 py-2 text-ds-13 text-foreground [&_strong]:text-[hsl(var(--sienna-ink))]" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }} data-money-note="">
      {strongAmount(wl("dho.yoursWaits", `Your ${formatPrice(itemsCents)} waits until we decide.`, { amount: formatPrice(itemsCents) }), formatPrice(itemsCents))}
    </p>
  ) : (
    <p className={GOOD_NEWS_NOTE} data-money-note="" data-tone="good">
      {/* FTU-0976: the same rule as the delivery line (sellerPayoutRule "delivery"), not "once the buyer has it". */}
      {strongAmount(t("dsl.getAfterGotIt", { amount: formatPrice(itemsCents) }), formatPrice(itemsCents))}
    </p>
  );
}

/**
 * Board 159: the seller's porch photo, for both sides, once it's out.
 * Audit 11-10 F378: the buyer's caption said "Report it before you take your pickup photo" with no Report button in
 * sight (the card's own "Report a problem" waits for the pickup time to pass). `onProblem` puts a text button right
 * under that sentence, opening the card's one problem form; the card leaves it out while a problem is already open.
 * Q3-18 FTU-1146: the card finishes a porch pickup with "I got it" only (the pickup photo sits inside that sheet), so the
 * buyer's caption says report it before you tap I got it, not before a pickup photo step the card no longer has.
 */
export function PorchOutPhoto({ orderId, side, onProblem }: { orderId: string; side: "buyer" | "seller"; onProblem?: () => void }) {
  const h = useMyHandover(orderId);
  const path = h.data?.set_out_photo_path ?? null;
  const url = useQuery({
    queryKey: ["declutter", "handover-photo", path],
    queryFn: () => handoverPhotoUrl(path!),
    enabled: !!path,
    staleTime: 5 * 60_000,
  });
  // FTU-1172: the photo is how the buyer finds the item, so a tap opens it full size in the app's own viewer.
  const { open: openPhoto, viewer } = useInAppPhotoViewer([url.data], [t("ho.porchPhotoAlt")]);
  if (!h.data?.set_out_at || !path) return null;
  return (
    <figure className="space-y-1.5" data-porch-photo="">
      <p className="text-sm font-semibold">
        {side === "buyer" ? wl("dho.itsOut", "It's out") : wl("dho.youPutOut", "You put it out")} · {time(h.data.set_out_at)}
      </p>
      <div className="aspect-[4/3] w-full max-w-[320px] overflow-hidden rounded-2xl bg-photo-empty">
        {url.data && (
          <PhotoOpenButton onClick={() => openPhoto(0)} aria-label={t("ho.porchPhotoOpen")} className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-porch-photo-open="">
            <img src={url.data} alt={t("ho.porchPhotoAlt")} className="h-full w-full object-cover" />
          </PhotoOpenButton>
        )}
      </div>
      {viewer}
      {/* Q2266: the seller's "Where exactly?" note, under the photo for both sides. */}
      {h.data.set_out_note && <p className="text-ds-14 [overflow-wrap:anywhere]" data-porch-note="">"{h.data.set_out_note}"</p>}
      <figcaption className="text-ds-13 text-muted-foreground">
        {side === "buyer"
          ? t("dho.porchOutBuyerCap")
          : wl("dho.buyerSeesPhoto", "The buyer sees this photo.")}
      </figcaption>
      {side === "buyer" && onProblem && (
        <InlineTextButton className="text-sm font-semibold underline underline-offset-2" onClick={onProblem} data-porch-report="">{wl("dho.reportProblem", "Report a problem")}</InlineTextButton>
      )}
    </figure>
  );
}
