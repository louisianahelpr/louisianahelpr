/**
 * The screens of Declutter slice 4 (docs/specs/declutter-auctions.md rows 14-15, 18-19, 25-28, 45, 52, 93-99;
 * B49-B58): what happens after the buyer paid. One card per paid order, for both sides:
 *   - the exact pickup address (the paid buyer, row 98),
 *   - book / move the 30-minute pickup (buyer books first; each side may move it once; 7-day deadline),
 *   - the buyer's "I got it" (both pickups), which pays the seller; at the door (big items), the seller's "Picked up"
 *     (photo optional) does too; with neither, the 24 h auto-pay, which on a porch pickup needs the "Left on porch"
 *     photo (rows 25, 28, 93; owner 2026-10-18),
 *   - at the door: short safety tips for both sides, and "Add a Helpr" to carry it,
 *   - porch: the seller's "out all day / out until" and "Set out" photo; the buyer's "Picked up" photo, taken at the
 *     address, which pays the seller right away (rows 26, 97, 99),
 *   - "They didn't show" from 15 minutes after the booked time (row 94),
 *   - "Report a problem" once the booked pickup is over or the item is handed over, until the seller is paid
 *     (rows 15, 67, 96; owner 2026-10-29: never while the order waits for pickup),
 *   - the seller's payout status (row 93) and, after handover, a review both ways (row 45).
 * Every rule is enforced by the server (20261015042253); these screens only explain it. Plain words come from
 * declutterErrorMessage.
 *
 * No QR code and no 4-digit code (owner 2026-10-17 + 2026-10-18: porch pickup, buyer and seller never meet): the
 * "Set out" photo, "I got it", the "Picked up" photo and the 24 h auto-pay are the whole handover (20261018183715).
 */
import { PhotoPickButton } from "@/components/ui/PhotoPickButton";
import { Button } from "@/components/ui/button";
import { lazy, Suspense, useState, type ReactNode, useEffect, useRef } from "react";
import { HelprSpinner } from "@/components/ui/HelprSpinner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ErrorState } from "@/components/ui/ErrorState";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { OrderTalkButton } from "@/components/declutter/DeclutterOrderTalk";
import { useFeature } from "@/hooks/useFeature";
import { FailedPayoutLink, PayoutLineText } from "./FailedPayoutLink";
import { PAYOUT_TRIES } from "@/lib/declutter/payoutWords";
import type { CartLine } from "@/lib/declutter/api";
import { invalidate, isFreeClaim, isTradeOrder, liveSalesFirst, meetsFromChat, noHelprFallback, paidOrdersFromCart, type PaidOrder } from "./paidOrders";
import { OrderCardHead } from "./OrderCardHead";
import {
  confirmHandover,
  fetchMyBookings,
  fetchMyHandover,
  fetchMyPayouts,
  fetchOrderProblem,
  porchNote,
  porchPhoto,
  sellerPickedUp,
  uploadHandoverPhoto,
  type MyBooking,
  type MyPayout,
  type OpenProblem,
} from "@/lib/declutter/handover";
import { buyerOnWayToday } from "@/lib/declutter/pickupDay";
import { ProblemOpenNote } from "./DeclutterProblemOpen";
import { OrderGetHelpNow } from "@/components/jobs/GetHelpNow";
import { payoutLine } from "./declutterPayoutWords";
import { payoutAccountReady } from "@/lib/payoutAccountReady";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { usePayoutChecking } from "@/hooks/usePayoutChecking";
import { ManagerSaleShareGate } from "./ManagerSaleShareGate";
import { useOpenProblemsRead } from "./useOpenProblems";
import { useOrderProblemRow } from "./useOrderProblemRow";
import { handoverRowWanted, usePaidHandoverRowsWait } from "./usePaidHandoverRows";
import { DeclutterReviewForm } from "./DeclutterReviewForm";
import { BuyerCheckWindow, MemberReportWindow } from "./BuyerCheckWindow";
import { CancelledOrderNote } from "./CancelledOrderNote";
import { markReviewPrompt } from "@/lib/declutter/reviewPrompt";
import { REVIEW_ACTION, useReviewAction } from "./useReviewAction";
import { GotItSheet, GotItWaitsForPorchPhoto, PickedUpSheet, PutItOutSheet } from "./DeclutterHandoverSheets";
import { GotItPickupPhoto } from "./GotItPickupPhoto";
import { PorchNoPhotoFinish } from "./PorchNoPhotoFinish";
import { MeetupPanel, MeetupPlace } from "./DeclutterMeetup";
import { noShowFrom, pickupTimeOver, porchBuyerWindowEnd, porchDayIsNow, PorchDayPanel, porchPhotoDay, porchPhotoDayOver } from "./DeclutterPorchDay";
import { AfterSpotConfirmed, OrderPorchPlace } from "./DeclutterPorchPlaces";
import { useOrderOtherPerson } from "./useOrderOtherPerson";
import { BuyerOrderHead, byBucket, refundStanding, type BuyerOrderView } from "./BuyingOrders";
import { fetchRefundRequestView, refundedInFull, refundHoldsTheItem, refundTookItBack } from "@/lib/declutter/refundRequests";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { CancelFreePickup, DoorPickupTips, MeetupTips, PickupAddresses, SellerAfterActions, SellerMoveHelpr } from "./DeclutterOrderBits";
import { currentPosition } from "@/lib/declutter/position";
import { useLinkedOrder, useScrollToLinkedOrder } from "./useLinkedOrder";
// The delivery screens load on their own (Q178, 2026-10-17): imported statically they put /posts over its budget.
import { DeliveryDoneStatus, onDay, PickupStatus, PorchOutPhoto, SellerDeliveryMoney, SellerDeliveryStatus } from "./DeclutterPorchHandover";
import { gotItOpen, gotItOpensAt, refundIsOpen } from "./OrderSteps";
import { PorchOutTime } from "./DeclutterPorchOutTime";
import { ProblemForm } from "./DeclutterProblemForm";
import { BookingPanel } from "./DeclutterBookingPanel";
import { DeclutterProblemDecided, DeclutterProblemSides, DeclutterRefundPanel, OrderDeliveryPanel, ReturnLabelPanel, SellerDeliveryOrderPanel, ShipOrderPanel } from "./handoverLazyPanels";
import type { CardAsk } from "./SellerDeliveryOrder";
// Seller delivery (20261027153244) loads with its own orders only (Q178).
import { NoShowAnswer, NoShowButton, noShowKind } from "./DeclutterNoShowAnswer";
import { BuyerNoShowAnswer } from "./DeclutterBuyerNoShowAnswer";
import { paidRowsReserve } from "./paidRowsReserve";
import { NoHelprChoice } from "./DeclutterNoHelpr";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { useOrderControlScroll } from "./orderControlScroll";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclBuy";
import { PAID_GRID } from "./paidGrid";
const AddHelprPanel = lazy(() => import("./DeclutterAddHelpr").then((m) => ({ default: m.AddHelprPanel }))); // Add a Helpr: the buyer's card only (Q178).

/** Every paid order in `cart` (the cart's paid lines). The Buying and Selling tabs pass one side's lines and their own heading (PaidOrders in DeclutterTradeViews). */
export function PaidOrdersSection({ cart, heading, label, views, show }: {
  cart: CartLine[]; heading?: ReactNode; label?: string;
  /** Buying's tracker (BuyingOrders.tsx): each buyer order's steps, chip and one next action. */
  views?: Map<string, BuyerOrderView>;
  /** Which orders the chosen chip shows (all when absent). */
  show?: (orderId: string) => boolean;
}) {
  useLanguage(); // audit 11-20 night Low 6: the card's own words follow the member's language (dho.*)
  const { user, profile } = useCurrentUser();
  const userId = user?.id ?? "";
  const orders = paidOrdersFromCart(cart);
  const ids = orders.map((o) => o.orderId);
  const bookings = useQuery({
    queryKey: ["declutter", "bookings", ids.join(",")],
    queryFn: () => fetchMyBookings(ids),
    enabled: ids.length > 0,
  });
  const payouts = useQuery({
    queryKey: ["declutter", "payouts", userId],
    queryFn: () => fetchMyPayouts(userId),
    enabled: !!userId && orders.some((o) => o.side === "seller"),
  });
  // Owner 2026-11-20: no setup fee comes out of a Declutter payout, so the card's "You get" is the row's own amount.
  const payoutReady = payoutAccountReady(profile);
  const setupPaused = usePayoutSetupPaused();
  // DEC-287: Stripe still checking the seller's bank: the payout line says so instead of "set up payouts".
  // Only a seller order has a payout to check: a buyer on Buying never fires the Stripe status call.
  const payoutChecking = usePayoutChecking(!payoutReady && orders.some((o) => o.side === "seller"));
  // Audit 1b D2-2: an open problem shows on both cards and hides booking and a second report.
  const { problems, settled: problemsSettled, answered: problemsAnswered } = useOpenProblemsRead(ids);
  // BUY-30: the order a notice opened shows whatever the chip.
  const linked = useLinkedOrder();
  const chosen = show ? orders.filter((o) => show(o.orderId) || o.orderId === linked) : orders;
  // DB-6: on Buying, what needs the buyer comes first and history (Done, Cancelled) last; on Selling (soldstates-2),
  // the sales still to hand over, then handed over, then refunded.
  const shown = views ? byBucket(chosen, views) : liveSalesFirst(chosen);
  const handoversWait = usePaidHandoverRowsWait(shown, payouts.data);
  if (shown.length === 0 || !userId) return null;
  const waitingOnReads = bookings.isLoading || payouts.isLoading;
  // VERIFY 11-20 (measured with a layout-shift + ResizeObserver run at 390, ~/.lh-shots/declutter-selling-shift-1120):
  // the reserve kept the section's height, but the cards still drew first with no booking ("Paid. Waiting on the buyer
  // to book a pickup time.", 277px) and grew to 568px when it came, so the door tips and "Message the buyer" INSIDE the
  // first card moved down 31px on screen (Selling CLS +0.03-0.05). While those reads (and the open-problem read, which
  // adds the on-hold note) are on the way, the section draws a card-height box per card instead, and the cards arrive
  // whole.
  const cardsWait = waitingOnReads || !problemsAnswered || handoversWait; // DEC-183: + the handover rows (usePaidHandoverRows)
  if (bookings.isError) {
    return <ErrorState variant="inline" title={t("dho.loadErr")} body={declutterErrorMessage(bookings.error)} onRetry={() => void bookings.refetch()} />;
  }
  return (
    // Audit 11-10 F407: at 1440 each card stretched ~1,590px, the price stranded far from its title; capped like a reading column.
    // F409 (whole-app audit 11-10, measured B3g 11-12): the cards drew before their pickup bookings and payouts
    // answered, then each grew by its booking or payout block (a seeded seller's "Sold" cards went 337 -> 674 px and
    // pushed Offers off screen: Selling CLS 0.42-0.78 at 375). Until both reads answer, the section holds a card's
    // height (16rem, as PaidOrdersLoading's boxes) for each of its first 4 cards, so the cards grow into kept space.
    // Guard: paidOrdersWaitForBookings.
    // Deep audit 11-22 #46: at 1440 this 768px column sat beside full-width blocks (the cart, the chips, the lists) with a
    // ~376px dead band on the right. The section now runs the tab's width like every other block, and the cards (still a
    // reading width each, F407) sit two to a row from lg; the reserve holds half the rows there, so nothing jumps.
    <section className="space-y-3 min-h-[calc(var(--paid-rows)*16.75rem+2rem)] lg:min-h-[calc(var(--paid-rows-lg)*16.75rem+2rem)]" aria-label={label ?? t("dho.paidSales")} data-paid-orders-reserve={waitingOnReads ? "" : undefined} aria-busy={cardsWait || undefined}
      style={waitingOnReads ? paidRowsReserve(Math.min(4, shown.length)) : undefined}>
      {heading ?? <h2 className="text-base font-semibold">{t("dho.paidTitle")}</h2>}
      <div className={PAID_GRID} data-paid-orders-grid="">
      {cardsWait && shown.slice(0, 4).map((o) => <div key={o.orderId} className="h-64 rounded-[20px] border border-border bg-card" data-paid-order-bones="" aria-hidden />)}
      {!cardsWait && shown.map((o) => (
        <OrderCard
          key={o.orderId}
          order={o}
          view={views?.get(o.orderId)}
          userId={userId}
          booking={(bookings.data ?? []).find((b) => b.order_id === o.orderId) ?? null}
          payout={(payouts.data ?? []).find((p) => p.order_id === o.orderId) ?? null}
          holdUnknown={!problemsSettled}
          payoutReady={payoutReady}
          setupPaused={setupPaused}
          payoutChecking={payoutChecking}
          problem={problems.get(o.orderId) ?? null}
          linked={o.orderId === linked}
        />
      ))}
      </div>
    </section>
  );
}

function OrderCard({ order, userId, booking, payout, holdUnknown = false, payoutReady = true, setupPaused = true, payoutChecking = false, view, problem, linked }: { order: PaidOrder; userId: string; booking: MyBooking | null; payout: MyPayout | null; holdUnknown?: boolean; payoutReady?: boolean; setupPaused?: boolean; payoutChecking?: boolean; view?: BuyerOrderView; problem: OpenProblem | null; linked: boolean }) {
  useLanguage();
  const title = order.lines.map((l) => l.item_title).join(", ");
  const items = order.lines.reduce((sum, l) => sum + l.price_cents, 0);
  const done = order.status === "handed_over";
  const cancelled = order.status === "refunded" && order.handover !== "ship" && order.handover !== "delivery"; // F377 (CancelledOrderNote)
  // Lead 11-08: an order from a trade is worded as a trade ("Trade", "Your trade: <item>", "Message about the trade").
  const trade = isTradeOrder(order);
  // Boards 159/160: the other person by first name in the handover sheets; the problem form opens from "Something's not right".
  const { who, otherId } = useOrderOtherPerson(order.orderId, userId, order.side);
  // The same row and key HandoverPanel, NoShowButton and NoShowAnswer read: a buyer's no-show report and its 24 hours.
  // F156 (lab 11-09): only a PAID order is asked. declutter_my_handover answers paid and handed-over orders only, so a
  // refunded order's card (enabled: !done) got item_not_found and logged a QueryCache error on every Buying load.
  const handoverRow = useQuery({ queryKey: ["declutter", "handover", order.orderId], queryFn: () => fetchMyHandover(order.orderId), enabled: handoverRowWanted(order, payout) });
  const noShowWaiting = !!(handoverRow.data?.no_show_reported_at || handoverRow.data?.buyer_no_show_reported_at); // DEC-175: the seller's "missed it again" freezes it too.
  const porchOutBuyer = order.handover === "porch" && order.side === "buyer" && !!handoverRow.data?.set_out_at; // FTU-1146: the porch photo's Report a problem is the buyer's only one
  const porchBuyerCard = order.handover === "porch" && order.side === "buyer"; // FTUD-72: its no-show waits for the porch window's end too.
  const porchSeller = order.handover === "porch" && order.side === "seller"; // Q2627: its no-show and Report a problem wait for the porch window's end (noShowFrom).
  const [problemOpen, setProblemOpen] = useState(false);
  const [atHandover, setAtHandover] = useState(false), [atPorch, setAtPorch] = useState(false); // opened from the "I got it" sheet (D2-11), or under the porch photo (DBU-05)
  // Board 141 (Declutter side, 20261026155251): ask for / answer a refund in the 24 hours after the handover.
  const refundRequests = useFeature("declutter_refund_requests");
  // Audit BUY-31: the buyer's head line is always on screen, so it reads the refund panel's own query (same key).
  // NIGHT-SELL-soldstates-7: the seller's card too, for a sale refunded in full (the panel reads it anyway).
  const refund = useQuery({
    queryKey: ["declutter", "refund-request", order.orderId],
    queryFn: () => fetchRefundRequestView(order.orderId),
    enabled: done && refundRequests && items > 0,
  });
  const refundStatus = refund.data?.request?.status;
  const fullRefund = refundedInFull(refund.data);
  const reviewNext = useReviewAction(order.orderId, !!view && !view.action && view.facts.done && !view.facts.checkOpen && !view.facts.cancelled && !problem && !refundStatus && !fullRefund && (refund.isSuccess || !refundRequests || items === 0)); // DEC-495
  // F360b loose end (lead 11-11): the sale is final at once when Louisiana Helpr decided a problem or confirmed the
  // handover itself (declutter_sale_decided), so an unsent payout goes in the next run, not 24 hours after the handover.
  // The same read and key as DeclutterProblemDecided. A failed read keeps the 24-hour day (later, never earlier).
  const lastProblem = useQuery({ queryKey: ["declutter", "problem", order.orderId], queryFn: () => fetchOrderProblem(order.orderId),
    enabled: done && order.side === "seller" && !!payout && items > 0 && !problem });
  const saleDecided = lastProblem.data?.status === "decided" || handoverRow.data?.confirmed_by === "admin";
  // FTU-0820 review (the other side added its words) and DEC-259 (this member took back their report): useOrderProblemRow.
  const { otherSideAdded, tookBack } = useOrderProblemRow(order.orderId, order.side, problem);
  // Buying's tracker: the card shows its steps and ONE next action; the rest opens under Details, at that action.
  const [open, setOpen] = useState(false);
  // Audit 1c D3-7: a Helpr delivery's "I got it" opened Details only; it now opens the "Do you have it?" sheet too.
  // Deep audit 11-22 #15: every handover's "I got it" (and a late delivery's "It wasn't delivered") does, so the buyer's
  // most common move is two taps (the card's button, then the sheet's), not three. `n` counts taps: a re-tap re-opens it.
  const [askFor, setAskFor] = useState<CardAsk | { what: "notPutOut"; n: number } | null>(null);
  const askGot = askFor?.what === "gotIt";
  // Opening Details scrolls to the next action's control; DEC-248's "Something wrong?" opens it at Ask for a refund.
  const { bodyRef, goToRefund } = useOrderControlScroll(open, view);
  const body = !view || open;
  // NIGHT-SELL-soldstates-3 (B18's order): the seller's open pickup sale leads with what to do next. Tracker and line,
  // the pickup and Move, When will it be out, Take the porch photo; THEN the money note and Message the buyer.
  const sellerNextFirst = !view && order.side === "seller" && !done && !cancelled
    && (order.handover === "porch" || order.handover === "pickup_home" || order.handover === "meetup");
  const cardRef = useRef<HTMLElement>(null);
  useScrollToLinkedOrder(cardRef, linked, () => setOpen(true));
  return (
    <article ref={cardRef} tabIndex={linked ? -1 : undefined} data-linked-order={linked ? "" : undefined} className="scroll-mt-3 rounded-[20px] border border-border bg-card p-4 space-y-3">
      <OrderCardHead order={order} userId={userId} paidCents={view?.paidCents} sellerOut={!!handoverRow.data?.seller_out} />
      {/* Boards 71/72: one tracker, where it stands and the money note, from the real handover row
          (delivery has its own, in OrderDeliveryPanel). */}
      {view && <BuyerOrderHead view={reviewNext ? { ...view, action: REVIEW_ACTION } : tookBack && view.action === "It wasn't put out" ? { ...view, action: null } : view} standing={problem ? null : refundStanding(refundStatus, fullRefund, refund.data?.request)} refundOpen={refundIsOpen(refundStatus)} refundOffered={refundStatus === "offered"} open={open} onOpen={() => setOpen(true)} onClose={() => { setOpen(false); setAskFor(null); }}
        onProblem={refundRequests && items > 0 ? () => { setOpen(true); goToRefund(); } : items === 0 && otherId ? () => { setOpen(true); setProblemOpen(true); } : undefined} onWasThere={problem || tookBack ? undefined : () => { setOpen(true); setProblemOpen(true); }}
        talk={cancelled ? undefined : <OrderTalkButton orderId={order.orderId} side={order.side} trade={trade} free={isFreeClaim(order)} quiet />} place={order.handover === "meetup" ? <MeetupPlace orderId={order.orderId} /> : <PickupAddresses lines={order.lines} />}
        onAction={() => {
          if (reviewNext) markReviewPrompt(view.orderId);
          setOpen(true);
          const what = view.action === "I got it" ? "gotIt" : view.action === "It wasn't delivered" ? "notDelivered" : view.action === "It wasn't put out" ? "notPutOut" : null;
          setAskFor(what ? (a) => ({ what, n: (a?.n ?? 0) + 1 }) : null);
        }} />}
      {problem && view && <ProblemOpenNote problem={problem} side={order.side} answered={!!handoverRow.data?.no_show_reported_at} delivery={order.handover === "seller_delivery"} otherSideAdded={otherSideAdded} />}
      {/* DEC-251: when we decided a refund request, the open refund panel already says so; the decision is said once. */}
      {done && !problem && !(body && refundRequests && items > 0 && refund.data?.request?.admin_decided) && <Suspense fallback={null}><DeclutterProblemDecided orderId={order.orderId} side={order.side} errorShownBelow={body} /></Suspense>}
      {/* Outside the folded body: the buyer's notice says "Print it from your order". */}
      {order.side === "buyer" && order.handover === "ship" && (order.status === "handed_over" || order.status === "refunded") && <Suspense fallback={null}><ReturnLabelPanel orderId={order.orderId} /></Suspense>}
      {done && order.side === "buyer" && order.handover === "delivery" && order.deliveryTaskId && <Suspense fallback={null}><OrderDeliveryPanel taskId={order.deliveryTaskId} side="buyer" orderId={order.orderId} tipOnly /></Suspense>}
      {body && <div ref={bodyRef} className="space-y-3" data-order-body="">
      {/* DC-16: ONE sale card: every handover kind shows the tracker, where it stands and the money note (Helpr delivery's is in OrderDeliveryPanel). */}
      {!view && !cancelled && order.handover === "seller_delivery" && <SellerDeliveryStatus orderId={order.orderId} side={order.side} itemsCents={items} itemCount={order.lines.length} problemOpen={!!problem} refunded={fullRefund} />}
      {!view && !cancelled && (order.handover === "porch" || order.handover === "pickup_home" || order.handover === "meetup") && (
        <PickupStatus
          orderId={order.orderId}
          handover={order.handover}
          side={order.side}
          slot={booking?.slot_start ?? null}
          missedAt={booking?.buyer_missed_at ?? null}
          day={booking?.pickup_day ?? null}
          itemsCents={items}
          problemOpen={!!problem}
          refunded={fullRefund}
          part={sellerNextFirst ? "status" : "all"}
          payoutShown={order.side === "seller" && !!payout && items > 0}
          itemCount={order.lines.length}
        />
      )}
      {/* NIGHT-BUYINGopenpr-8: the same order as the buyer's card: the tracker, then the problem note, then each side. */}
      {problem && !view && <ProblemOpenNote problem={problem} side={order.side} answered={!!handoverRow.data?.no_show_reported_at} delivery={order.handover === "seller_delivery"} otherSideAdded={otherSideAdded} />}
      <Suspense fallback={null}><DeclutterProblemSides orderId={order.orderId} side={order.side} /></Suspense>
      {/* DEC-289 review: the sale split shows from paid, the same share the pre-handover "You get" already takes off. */}
      {!cancelled && order.side === "seller" && items > 0 && <ManagerSaleShareGate orderId={order.orderId} itemsCents={items} itemCount={order.lines.length} />}
      {done ? (
        <>
          {/* BUY-31: said once (the buyer's head line; SellerDeliveryStatus to the seller). NIGHT-SELL-soldstates-7: a finished delivery shows the tracker at its end too. */}
          {order.handover === "delivery" && !view && <DeliveryDoneStatus free={items === 0} refunded={fullRefund} />}
          {/* An unsent payout's day waits on every hold read: the open problems and the refund request
              (declutter_payouts_due holds on an open problem or a running request; a declined one moves the day). */}
          {order.side === "seller" && payout && items > 0 && !((holdUnknown || (refundRequests && !refund.isSuccess) || lastProblem.isLoading) && (payout.status === "pending" || payout.status === "failed")) && <p className="text-ds-13"><PayoutLineText line={payoutLine(payout, !!problem, {
            handedOverAt: handoverRow.data?.confirmed_at ?? null, refundOpen: refundIsOpen(refundStatus), payoutReady, setupPaused, payoutChecking,
            declinedAt: refundStatus === "declined" ? refund.data?.request?.declined_at ?? null : null,
            refundAgreed: refundStatus === "agreed" ? refund.data?.request?.refund_status ?? "unknown" : null, saleDecided, })} />
            {/* DEC-274: after the last try "Check your payouts" fixes nothing (the words already say Support). */}
            {payout.status === "failed" && (payout.attempts ?? 0) < PAYOUT_TRIES && <FailedPayoutLink />}</p>}
          {refundRequests && items > 0 && (
            <Suspense fallback={null}>
              <DeclutterRefundPanel orderId={order.orderId} who={who} problemOpen={!!problem} tookBack={tookBack} />
            </Suspense>
          )}
          {order.side === "buyer" && !refundRequests && !problem && items > 0 && <BuyerCheckWindow orderId={order.orderId} />}
          {(order.side === "seller" || items === 0) && <MemberReportWindow orderId={order.orderId} personId={otherId} side={order.side} open={problemOpen} onOpenChange={setProblemOpen} />}
          <DeclutterReviewForm orderId={order.orderId} side={order.side} userId={userId} refundPanel={!!refundRequests && items > 0} problemOpen={!!problem} free={items === 0} handover={order.handover} />
        </>
      ) : cancelled ? (
        <CancelledOrderNote side={order.side} userId={userId} itemIds={order.lines.map((l) => l.item_id)} orderId={order.orderId} />
      ) : order.handover === "seller_delivery" ? (
        <>
          {/* 20261027153244: the seller brings it at the time the buyer picked. */}
          <Suspense fallback={<HelprSpinner />}>
            <SellerDeliveryOrderPanel orderId={order.orderId} userId={userId} trade={trade} askFor={askFor?.what === "notPutOut" ? null : askFor} onProblem={() => setProblemOpen(true)} problemOpen={!!problem && problem.reporter_side !== "system"} />
          </Suspense>
          {!problem && <NoShowAnswer orderId={order.orderId} side={order.side} delivery free={order.lines.every((l) => l.price_cents === 0)} />}
          {!problem && <ProblemForm orderId={order.orderId} side={order.side} stage="delivery" open={problemOpen} onOpenChange={setProblemOpen} trigger={false} />}
        </>
      ) : order.handover === "ship" ? (
        // B134: a shipped order has no pickup to book; the seller prints, packs and drops it off, the buyer tracks it.
        <Suspense fallback={<HelprSpinner />}><ShipOrderPanel orderId={order.orderId} side={order.side} /></Suspense>
      ) : order.handover === "delivery" ? (
        <>
          {/* Slice 5: a Helpr picks it up and brings it; the task shows its progress. D-NEW14: where, for the seller. */}
          {order.side === "seller" && <OrderPorchPlace orderId={order.orderId} side="seller" />}
          {order.side === "seller" && <SellerDeliveryMoney itemsCents={items} problemOpen={!!problem} />}
          {order.deliveryTaskId
            ? <Suspense fallback={<HelprSpinner />}><OrderDeliveryPanel taskId={order.deliveryTaskId} side={order.side} orderId={order.orderId} askGot={askGot} problemForm={!problem} inCard={!!view} /></Suspense>
            : <p className="text-ds-13 text-muted-foreground">{t("dho.findingHelpr")}</p>}
          {/* BUY-22 / D2-9: the panel holds "Report a problem" until a Helpr has it or their pickup time is over
              (deliveryProblemTimeCame); still finding a Helpr, none. */}
        </>
      ) : (
        <>
          {/* D-NEW11: the seller's side of "I'm on my way". The notice can be missed; the card says it too. */}
          {order.side === "seller" && !problem && buyerOnWayToday(booking) && (
            <p className="text-ds-13 font-semibold text-[hsl(var(--sage-ink))]" role="status" data-buyer-on-way="">{t("dho.buyerOnWay")}</p>
          )}{order.side === "seller" && !problem && !noShowWaiting && <SellerMoveHelpr orderId={order.orderId} /> /* FTU-0986 */}
          {/* Q2425: a safe-spot meetup shows the public place, never the seller's home address. */}
          {order.side === "buyer" && order.handover !== "meetup" && <PickupAddresses lines={order.lines} />}
          {order.handover === "porch" && <OrderPorchPlace orderId={order.orderId} side={order.side} />}
          {/* DEC-159 (12-03): a door-pickup seller with more than one place sees the one the buyer picked at checkout. */}
          {order.handover === "pickup_home" && order.side === "seller" && <OrderPorchPlace orderId={order.orderId} side="seller" door />}
          {/* LEAD-PLACE-TIMES (owner 2026-10-31): porch day+time inside the checkout place's frozen hours (BookingPanel,
              declutter_order_pickup_windows / declutter_book_pickup); a porch DAY booked under the 10-28 design keeps its card. */}
          {/* D2-2: no booking while a problem is open (the server refuses it: problem_open). */}
          {/* T9: while the seller has their 24 hours the time stands (the server refuses a move: no_show_waiting). */}
          {/* BUY-2 (owner 10-31): no Helpr took the delivery; the buyer may cancel instead (the buyer bears the card fee). A
              pickup order with a delivery fee is one (CartLine.delivery_cents is kept after the no-Helpr fallback). */}
          {order.side === "buyer" && noHelprFallback(order) && !booking?.slot_start && !problem && <NoHelprChoice orderId={order.orderId} meet={meetsFromChat(order)} />}
          {problem ? null : noShowWaiting ? <BookingPanel order={order} booking={booking} frozen /> : order.handover === "porch" && booking?.pickup_day
            ? <PorchDayPanel orderId={order.orderId} side={order.side} booking={booking} fallback={<BookingPanel order={order} booking={booking} out={order.handover === "porch" && !!handoverRow.data?.set_out_at} />}
                noDays={<ProblemForm orderId={order.orderId} side={order.side} stage="waiting" />} />
            : <BookingPanel order={order} booking={booking} out={order.handover === "porch" && !!handoverRow.data?.set_out_at}
                // DEC-158 (12-03): every buyer who can't book (no open time before the deadline) can report it, not only
                // porch; an open problem holds the 7-day close, so no strike while Louisiana Helpr looks.
                noTimes={order.side === "buyer" ? <ProblemForm orderId={order.orderId} side={order.side} stage="waiting" /> : null} />}
          {order.handover === "meetup" && <MeetupPanel orderId={order.orderId} side={order.side} slotStart={booking?.slot_start ?? null} />}
          {/* NIGHT-BUYINGopenpr-7: door tips only for a pickup still to come; a held order says what happens instead. */}
          {order.handover === "pickup_home" && !problem && !noShowWaiting && <DoorPickupTips side={order.side} />}
          {order.handover === "meetup" && !problem && !noShowWaiting && <MeetupTips side={order.side} /> /* DEC-166: the meetup's own tips */}
          {/* F378: the buyer's "Report it before you tap I got it" has its button; it opens the card's form below. */}
          {order.handover === "porch" && <PorchOutPhoto orderId={order.orderId} side={order.side} onProblem={problem ? undefined : () => { setAtPorch(true); setProblemOpen(true); }} />}
          {booking?.slot_start && order.handover === "porch" && order.side === "seller" && <AfterSpotConfirmed orderId={order.orderId}><PorchPanel order={order} userId={userId} booking={booking} who={who} held={!!problem} /></AfterSpotConfirmed>}
          {booking?.slot_start && <HandoverPanel windowOver={porchBuyerCard && pickupTimeOver(booking, Date.now(), false, true)} order={order} userId={userId} slotStart={booking.slot_start} askGot={askGot ? askFor?.n ?? 0 : 0} anyProblem={!!problem} who={who} problemOpen={!!problem && problem.reporter_side !== "system"} onProblem={() => { setAtHandover(true); setProblemOpen(true); }} />}
          {/* Polish audit 11-27 #12: on the seller's open pickup sale, They didn't show and Report a problem join Message the
              buyer in ONE row of text buttons (SellerAfterActions), each with its own rules unchanged. */}
          {(() => {
            const noShow = booking?.slot_start && !problem && !tookBack
              ? <NoShowButton order={order} slotStart={noShowFrom(booking, porchSeller, porchBuyerCard) ?? booking.slot_start} who={who} quiet={sellerNextFirst} photoDayOver={order.handover === "porch" && porchPhotoDayOver(booking)} porchWindowEnd={porchBuyerCard ? porchBuyerWindowEnd(booking) : null} ask={askFor?.what === "notPutOut" ? askFor.n : 0} moved={porchBuyerCard && (booking.seller_reschedules ?? 0) >= 1} /> : null;
            // D2-9 (owner 2026-10-29): no "Report a problem" button until the booked pickup is over (pickupTimeOver). D2-2: none while a problem is open.
            const report = !problem && !tookBack ? <ProblemForm noShow={noShowKind(order, booking, porchSeller, handoverRow.data, !!problem)} orderId={order.orderId} side={order.side} stage={atPorch ? "porchOut" : atHandover ? "handover" : "waiting"} open={problemOpen}
              onOpenChange={(o) => { setProblemOpen(o); if (!o) { setAtHandover(false); setAtPorch(false); } }} trigger={!porchOutBuyer && pickupTimeOver(booking, Date.now(), porchSeller, porchBuyerCard)} quiet={sellerNextFirst} /> : null;
            const answer = booking?.slot_start && !problem ? <><NoShowAnswer orderId={order.orderId} side={order.side} delivery={false} porch={order.handover === "porch"} free={order.lines.every((l) => l.price_cents === 0)} />
              <BuyerNoShowAnswer orderId={order.orderId} side={order.side} free={order.lines.every((l) => l.price_cents === 0)} /></> : null;
            return sellerNextFirst
              ? <>{answer}<SellerAfterActions order={order} booking={booking} itemsCents={items} problemOpen={!!problem} refunded={fullRefund}>{noShow}{report}</SellerAfterActions></>
              : <>{noShow}{answer}{report}</>;
          })()}
          {order.status === "paid" && !problem && !noShowWaiting && isFreeClaim(order) && <CancelFreePickup orderId={order.orderId} side={order.side} booking={booking} /> /* DEC-383 */}
        </>
      )}
      {/* Area 05 #2 (design audit 11-18): a refunded or cancelled order has nothing to move, so no "Need help moving it?"
          chips (bookedOnly keeps a Helpr task already booked visible). */}
      {order.side === "buyer" && order.handover !== "ship" && <Suspense fallback={null}><AddHelprPanel orderId={order.orderId} handedOver={done} bookedOnly={order.status === "refunded" || !!problem || refundHoldsTheItem(refundStatus) || refundTookItBack(refund.data?.request) || fullRefund} /></Suspense>}
      {/* D2-1: the paid order's chat (DeclutterOrderTalk, ?order_talk=). F397 (audit 1110): "Message the buyer" jumped around
          by stage; it is now the body's LAST control on every card (openpr-8); the open pickup sale keeps it in SellerAfterActions. */}
      {!sellerNextFirst && !(cancelled && order.side === "seller") && !(view && !cancelled) && <div data-order-talk-row=""><OrderTalkButton orderId={order.orderId} side={order.side} trade={trade} free={isFreeClaim(order)} /></div>}
      </div>}
      {/* CMP-3: outside Details, so it is one tap from the card; BUY-22: only on an order with a problem open. */}
      <OrderGetHelpNow order={{ orderId: order.orderId, title, status: order.status }} problemOpen={!!problem} />
    </article>
  );
}

/** `askGot` (deep audit 11-22 #15): the card's "I got it" tap count; a new one opens "Do you have it?" at once. */
function HandoverPanel({ order, userId, slotStart, windowOver = false, askGot = 0, anyProblem, who, problemOpen, onProblem }: { order: PaidOrder; userId: string; slotStart: string; windowOver?: boolean; askGot?: number; anyProblem: boolean; who: string; problemOpen: boolean; onProblem: () => void }) {
  useLanguage();
  const qc = useQueryClient();
  // BUY-17 (owner 11-03): a porch buyer's "I got it" waits for the porch photo (set_out_at) whatever the day; see
  // GotItWaitsForPorchPhoto. The same handover row and key PorchOutPhoto reads, so nothing is read twice.
  const porchBuyer = order.side === "buyer" && order.handover === "porch";
  const doorSeller = order.side === "seller" && (order.handover === "pickup_home" || order.handover === "meetup");
  const handoverRow = useQuery({ queryKey: ["declutter", "handover", order.orderId], queryFn: () => fetchMyHandover(order.orderId), enabled: porchBuyer || doorSeller });
  const porchReady = !porchBuyer || !!handoverRow.data?.set_out_at;
  // #6: a free claim has no payment, payout or refund to speak of.
  const free = order.lines.every((l) => l.price_cents === 0);
  // LEAD-DOOR-PAYLINE: when the seller is paid is said once, in the card's money note (sellerPayoutRule). A free claim has no
  // money note, so it says what finishes the handover.
  const rule = (words: string) => free ? <p className="text-ds-13 text-muted-foreground">{words}</p> : null;
  const [photo, setPhoto] = useState<File | null>(null);
  const [asking, setAsking] = useState(false);
  // The same checks as the button below: only when "I got it" would show (a meetup or door pickup waits for its time).
  const waitsForSlot = order.handover === "meetup" || order.handover === "pickup_home";
  const mayAskGot = askGot > 0 && order.side === "buyer" && !problemOpen && porchReady && !(waitsForSlot && !gotItOpen(slotStart));
  useEffect(() => { if (mayAskGot) setAsking(true); }, [mayAskGot, askGot]);
  const confirm = useMutation({
    mutationFn: () => confirmHandover(order.orderId),
    onSuccess: () => {
      markReviewPrompt(order.orderId);
      toast(t("dho.done"));
      setAsking(false);
      invalidate(qc, order.orderId);
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const pickedUp = useMutation({
    // A photo is taken where the handover is (20261028235709): the position first, so a refusal uploads nothing.
    mutationFn: async () => {
      const where = photo ? await currentPosition() : null;
      return sellerPickedUp(order.orderId, photo ? await uploadHandoverPhoto(userId, order.orderId, photo) : null, where);
    },
    onSuccess: () => {
      setPhoto(null);
      setAsking(false);
      invalidate(qc, order.orderId);
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (order.side === "seller") {
    // NIGHT-BUYINGopenpr-4: nothing about when the seller is paid while a problem holds the money (the card's note says so).
    // T9: any open problem, the 60-day one too: the server refuses "Picked up" then (problem_open).
    if (anyProblem) return null;
    // Q2425: at a safe meeting spot the seller hands it over as at the door ("Picked up").
    if (order.handover !== "pickup_home" && order.handover !== "meetup") {
      return rule(t("dho.rule.porch"));
    }
    const fileId = `dcl-door-${order.orderId}`;
    // Q2632 (audit 1102c R7): at a safe meeting spot the seller hands it over: "Handed over", "from the meeting time".
    const meet = order.handover === "meetup";
    const done = meet ? t("dho.handedOver") : t("dho.pickedUp");
    const from = orderWhen(slotStart); // DEC-190: the clock time, not "the pickup time"
    // A buyer's no-show report: the card's answer is the seller's way forward (the server refuses Picked up: no_show_reported).
    if (handoverRow.data?.no_show_reported_at) return null;
    // Owner 10-30: the seller's word waits for the buyer. Said once; toasts for a confirmation show nothing (toastPolicy).
    if (handoverRow.data?.seller_confirmed_at && !free) {
      return <p role="status" className="text-ds-13 text-foreground" data-seller-confirmed="">{t(meet ? "dho.saidHanded" : "dho.saidPicked")}</p>;
    }
    // From the booked time only (the server checks again: before_pickup_time).
    if (Date.now() < new Date(slotStart).getTime()) {
      return free ? rule(t("dho.rule.from", { done, from }))
        : <p className="text-ds-13 text-muted-foreground">{t("dho.canTapFrom", { done, from })}</p>;
    }
    return (
      <div className="space-y-2">
        {rule(t("dho.rule.now", { done }))}
        {/* DEC-195: with no spot on the order the server can't place a photo (not_at_meetup), so none is asked for. */}
        {!meetsFromChat(order) && <><label htmlFor={fileId} className="block text-ds-11 font-medium">{t("dho.photoLabel")}</label><PhotoPickButton id={fileId} picked={photo} disabled={pickedUp.isPending} onPick={setPhoto} /></>}
        {/* Polish audit 11-27 #12: the seller's next step is the card's one full-width 48px filled button. */}
        <Button type="button" variant="primary" size="md" className="w-full" disabled={pickedUp.isPending} onClick={() => setAsking(true)} data-seller-next-button="">
          {done}
        </Button>
        <PickedUpSheet open={asking} onOpenChange={setAsking} who={who} free={free} pending={pickedUp.isPending} onConfirm={() => pickedUp.mutate()} label={done} />
      </div>
    );
  }
  // Audit 1030 DB-2: no "I got it" while a problem is open (the server refuses it: problem_open); the card's note says why.
  // FTU-1146 review: a porch buyer can still say they picked it up with the photo once it is on the porch. The server
  // takes it then (declutter_porch_photo: picked_up, paid false, 20261203232757) and pays nobody, so the words say so.
  if (problemOpen) {
    return porchBuyer && handoverRow.data?.set_out_at
      ? <GotItPickupPhoto orderId={order.orderId} userId={userId} who={who} held free={free} onDone={() => {}} />
      : null;
  }
  if (!porchReady) {
    return <GotItWaitsForPorchPhoto orderId={order.orderId} windowOver={windowOver && !!handoverRow.data && !handoverRow.data.no_show_reported_at} free={free} />;
  }
  // Audit 1030 DB-3: at a safe meeting spot or a door pickup "I got it" opens an hour before the booked time, as
  // "I'm here" does (the server refuses it before then: got_it_too_early, 20261030061753; declutter_meetup_rules()
  // here_from_minutes_before).
  if ((order.handover === "meetup" || order.handover === "pickup_home") && !gotItOpen(slotStart)) {
    // Audit 11-10 F384: say WHEN the button appears, not only "an hour before".
    return <p className="text-ds-13 text-muted-foreground" data-got-it-wait="">{t(order.handover === "meetup" ? "dho.appearsMeet" : "dho.appearsPickup", { when: orderWhen(gotItOpensAt(slotStart)) })}</p>;
  }
  // Audit 1028 D1-12: its own block, so "I got it" never sits edge to edge with "Report a problem" below it.
  return (
    <div>
      <Button type="button" variant="primary" size="md" className="w-full" disabled={confirm.isPending} onClick={() => setAsking(true)} data-got-it-button="">
        {t("dho.gotIt")}
      </Button>
      {waitsForSlot && !free && <p className="mt-1 text-ds-13 text-muted-foreground" data-got-it-asks="">{t("dho.gotItAsks") /* FTU-1159 */}</p>}
      <GotItSheet
        open={asking}
        onOpenChange={setAsking}
        orderId={order.orderId}
        porch={order.handover === "porch"} free={free}
        who={who}
        pending={confirm.isPending}
        onConfirm={() => confirm.mutate()}
        onProblem={() => { setAsking(false); onProblem(); }}
        photo={porchBuyer ? <GotItPickupPhoto orderId={order.orderId} userId={userId} who={who} held={anyProblem} free={free} onDone={() => setAsking(false)} /> : undefined}
      />
    </div>
  );
}

function PorchPanel({ order, userId, booking, who, held }: { order: PaidOrder; userId: string; booking: MyBooking; who: string; held: boolean }) {
  useLanguage();
  const qc = useQueryClient();
  const free = order.lines.every((l) => l.price_cents === 0); // #6: no pay words on a free claim
  // LEAD-PORCH-SR: while a problem holds the money, the photo pays nobody; its label and hint stop saying it does.
  const payWords = !free && !held;
  const [preview, setPreview] = useState<File | null>(null);
  // D1-5: once the porch photo is in the card stops asking (a retake stays possible); D1-4: before the booked day it says the day.
  // FTU-1146: the seller's only (the buyer's pickup photo sits inside the "I got it" sheet).
  const handoverRow = useQuery({ queryKey: ["declutter", "handover", order.orderId], queryFn: () => fetchMyHandover(order.orderId) });
  const posted = !!handoverRow.data?.set_out_at;
  // Q2626: a porch TIME counts too: its day is the slot's (porchPhotoDay, the server's rule).
  const photoDay = porchPhotoDay(booking);
  const notYet = !posted && !!photoDay && !porchDayIsNow(photoDay);
  const dayOver = porchPhotoDayOver(booking); // DEC-171: after the booked day the server takes no photo and no retake
  const noPhotoFinish = !held && !!handoverRow.data && !posted && !handoverRow.data.no_show_reported_at && pickupTimeOver(booking, Date.now(), false, true) && <PorchNoPhotoFinish orderId={order.orderId} side="seller" free={free} />; // DBU-09
  const photo = useMutation({
    mutationFn: async ({ file, note }: { file: File; note?: string }) => {
      // The seller's porch photo is taken at the address (since 20261028235709).
      const where = await currentPosition();
      const path = await uploadHandoverPhoto(userId, order.orderId, file);
      const r = await porchPhoto(order.orderId, path, where);
      // Q2266: the note follows the photo; a note that cannot be saved never undoes the photo.
      // Always sent with a seller's photo, even empty: a retake must never leave the old note under the new photo
      // (lh-authz-rls review of Q2266 #1; an empty note clears it on the server).
      let noteProblem: string | null = null;
      if (r.result === "set_out") {
        try {
          if ((await porchNote(order.orderId, note ?? "")) === "not_deployed" && note) noteProblem = t("dho.noteNotYet");
        } catch (err) {
          // The photo is in and the buyer is told; only the note failed. Say why, and keep the error in the logs.
          console.warn("[declutter] porch note not saved", err);
          noteProblem = t("dho.noteNotSaved", { why: declutterErrorMessage(err) });
        }
      }
      return { ...r, noteProblem };
    },
    onSuccess: (r) => {
      setPreview(null);
      if (r.result === "set_out") toast(r.noteProblem ? t("dho.leftOnPorchNote", { note: r.noteProblem }) : t("dho.leftOnPorch"));
      invalidate(qc, order.orderId);
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const fileId = `dcl-porch-${order.orderId}`;
  return (
    <div className="space-y-2">
      {/* A porch DAY is out all that day: no "out until" (owner 2026-10-28). A time booked before keeps it. */}
      {!booking.pickup_day && <PorchOutTime order={order} booking={booking} posted={posted} />}
      {dayOver ? (
        // DEC-171: photo in = nothing left; none = move the day while the one move is there, else talk to the buyer.
        (held || !handoverRow.data || posted || handoverRow.data.no_show_reported_at) ? null : <p className="text-ds-13" data-porch-day-over="">{t(booking.pickup_day && (booking.seller_reschedules ?? 0) < 1 ? "dho.dayOverMove" : "dho.dayOverTalk")}</p>
      ) : notYet ? (
        // Night audit sold states #3: the card's status line already says "Put it out <day> and post the porch photo";
        // this one says only what is not there yet.
        <p className="text-ds-13" data-porch-not-yet="">{t("dho.porchNotYet", { day: onDay(photoDay as string) })}</p>
      ) : (<>
      <label htmlFor={fileId} className="sr-only">
        {t(payWords ? "dho.sr.sellerPay" : "dho.sr.seller")}
      </label>
      {/* The shops' handover pattern (ShopHandoverActions): a hidden camera input opened by a real button. */}
      <HiddenFileInput id={fileId} accept="image/*" capture="environment" tabIndex={-1} disabled={photo.isPending}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) setPreview(f); e.target.value = ""; }} />
      <Button type="button" variant={posted ? "outline" : "primary"} size="md" className="w-full" disabled={photo.isPending} onClick={() => document.getElementById(fileId)?.click()}>
        {photo.isPending ? t("dho.saving") : posted ? t("dho.retake") : t("dho.takePorch")}
      </Button>
      {!posted && (
        <p className="text-ds-12 text-muted-foreground">
          {t(payWords ? "dho.hint.sellerPay" : "dho.hint.seller")}
        </p>
      )}
      <PutItOutSheet
        file={preview}
        who={who}
        pending={photo.isPending}
        onSend={(f, note) => photo.mutate({ file: f, note })}
        onRetake={() => document.getElementById(fileId)?.click()}
        onClose={() => setPreview(null)}
      />
      </>)}{noPhotoFinish}
    </div>
  );
}
