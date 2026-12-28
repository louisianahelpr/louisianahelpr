/**
 * The Buying tab as an order tracker (owner 2026-10-28: "buyers and sellers need a very organized way to keep track
 * of all their purchases"), mirroring Jobs > Posted: one chip row from ORDER_BUCKETS (Needs you · Waiting · Upcoming ·
 * Done · Cancelled, only the chips that hold orders, each with its count), and each order card shows <OrderSteps> and
 * its ONE next action as the button. Offers are their own group under the orders, never mixed into the chips.
 *
 * Every fact comes from the real rows the order's own panels read (and with their query keys, so nothing is read
 * twice): the order status and handover kind (declutter_my_cart), the booked time (declutter_bookings), the handover row
 * (declutter_my_handover: the porch photo, the pickup, the "I got it"), the seller-delivery booking and the Helpr task.
 * A checkout still in the cart is the buyer's to pay, so it counts under Needs you. A read that has not answered yet
 * leaves its fact unknown (false): an order is never filed further along than its rows show.
 */
import { useEffect, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useQueries, useQuery } from "@tanstack/react-query";
import { fetchMyOffers, type CartLine } from "@/lib/declutter/api";
import { fetchMyRefundTodos, refundTookItBack, REFUNDED_IN_FULL, type RefundTookItBack } from "@/lib/declutter/refundRequests";
import { useFeatureStatus } from "@/hooks/useFeature";
import { declutterBuyingTodos } from "@/lib/declutter/declutterTodos";
import { fetchMyBookings, fetchMyHandover, fetchOrderProblem, type MyBooking, type MyHandover, type OrderProblem } from "@/lib/declutter/handover";
import { fetchSellerDeliveryBooking, slotLabel, type SellerDeliveryBooking } from "@/lib/declutter/sellerDelivery";
import { fetchTaskView, type TaskView } from "@/lib/helprTasks/api";
import { fetchMyShipTracking, shipByWords, shipTrackingKey, trackingStatusWords, type ShipTracking } from "@/lib/declutter/shipOrder";
import { heldPastADay, stillInHandLine } from "@/lib/declutter/stillInHand";
import { deliveryHeadStep } from "@/lib/declutter/deliveryHeadStep";
import { checkWindowEnds, orderWhen } from "@/lib/declutter/timeLeft";
import { deliveryRaiseQuery } from "@/lib/declutter/deliveryRaiseQuery";
import { formatPrice } from "@/lib/declutter/distance";
import { buyerPriceLabel } from "./BuyerPrice";
import { endedOnPrefix } from "./DeclutterEndedSales";
import { porchBuyerWindowEnd, porchDayNear, porchDayWords } from "./DeclutterPorchDay";
import { useMyPaidCents } from "./useMyPaidCents";
import { fetchMyRefundedCents } from "@/lib/declutter/refundedCents";
import { useOpenProblemsRead } from "./useOpenProblems";
import { NextStep, type NextStepValue } from "@/components/ui/NextStep";
import { fetchOrderPickupTimes, orderPickupTimesKey, orderTimeWords } from "@/lib/declutter/orderPickupTimes";
import { useCartWithOlder } from "./useCartWithOlder";
import { getLang, t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclPanels";
import "@/lib/i18n/enDeclBuy";
import type { MsgKey } from "@/lib/i18n/en";
import { buyerPaidOrders, endedLines, finishesByItself, meetsFromChat, openCheckouts } from "./buyingCart";
import { ORDER_BUCKETS, OrderSteps, gotItOpen, orderBucket, orderStepAt, orderWaitsOnYou, type OrderBucket, type OrderFacts, type OrderHandover } from "./OrderSteps";

export { finishesByItself };

/** One paid order on the buyer's side, as the tracker files it. */
export type BuyerOrderView = {
  orderId: string;
  facts: OrderFacts;
  bucket: OrderBucket;
  /** The one next move, when it is the buyer's ("Pick a pickup day", "I got it"); null when nothing is asked. */
  action: string | null;
  /** Where it stands, as the shared next-step line (buyerNextStep). */
  next: NextStepValue;
  /** "You paid $34.30." / "Free." */
  money: string | null;
  /** Audit 11-30 #38: the card charge, the ONE price the buyer's card head shows (null until read, or on a free item). */
  paidCents?: number | null;
  /** App audit 11-23 DB1: the buyer reported the seller didn't show and the report is still waiting (buyerNoShowStep). */
  noShow?: boolean;
};

/**
 * App audit 11-23 DB1: the orders the pickup-day card leaves out. An order on hold (NIGHT-BUYINGopenpr-1) and an order
 * whose buyer already reported that the seller didn't show: "Your pickup today" offered "I'm on my way" for a time
 * that had passed, right above the card saying "You reported the seller didn't show."
 */
export function pickupDayHeld(views: ReadonlyMap<string, Pick<BuyerOrderView, "facts" | "noShow">>): Set<string> {
  const out = new Set<string>();
  for (const [id, v] of views) if (v.facts.problem || v.noShow || v.facts.sellerConfirmed) out.add(id); // FTU-1145: seller says handed over
  return out;
}

const KINDS: readonly OrderHandover[] = ["porch", "pickup_home", "meetup", "delivery", "seller_delivery", "ship"];
const kindOf = (h: string | null): OrderHandover => (KINDS as readonly string[]).includes(h ?? "") ? (h as OrderHandover) : "pickup_home";

/** What the order's rows say, per handover kind. Pure: the rule is tested apart from the screen. */
export function buyerOrderFacts(
  order: { handover: string | null; status: string | null; lines: (Pick<CartLine, "price_cents" | "source"> & Partial<Pick<CartLine, "delivery_cents">>)[] },
  rows: { slotStart?: string | null; /** Porch: when the pickup window ends (porchBuyerWindowEnd). */ windowEnd?: string | null; missedAt?: string | null; handover?: Pick<MyHandover, "set_out_at" | "picked_up_at" | "confirmed_at"> & Partial<Pick<MyHandover, "seller_confirmed_at">> | null;
    sellerDelivery?: Pick<SellerDeliveryBooking, "status" | "slot_start" | "delivered_at">
      & Partial<Pick<SellerDeliveryBooking, "proposed_start" | "proposed_by" | "not_delivered_from">> | null;
    task?: Pick<TaskView, "accepted_at" | "picked_up_at" | "delivered_at"> | null;
    ship?: Pick<ShipTracking, "packed_at" | "accepted_at" | "delivered_at"> | null },
  now: number = Date.now(),
): OrderFacts {
  const handover = kindOf(order.handover);
  const base: OrderFacts = {
    handover,
    side: "buyer",
    free: order.lines.length > 0 && order.lines.every((l) => l.price_cents === 0),
    trade: order.lines.some((l) => l.source === "swap"), ...(meetsFromChat(order) ? { chatMeet: true } : {}), // DEC-195
    booked: false, rebook: !!rows.missedAt && !rows.slotStart, // DEC-179
    done: order.status === "handed_over",
    // A paid order that was refunded in full (declutter_orders.status 'refunded') did not go ahead.
    cancelled: order.status === "refunded",
  };
  const h = rows.handover;
  const tookIt = !!(h?.picked_up_at || h?.confirmed_at);
  switch (handover) {
    case "porch":
      return { ...base, booked: !!rows.slotStart, out: !!h?.set_out_at, pickedUp: tookIt,
        ...(rows.windowEnd && h && !h.set_out_at && !tookIt && now >= Date.parse(rows.windowEnd) ? { late: true, lateAt: rows.windowEnd } : {}) }; // DBU-02
    case "seller_delivery": {
      const sd = rows.sellerDelivery;
      return { ...base, booked: sd?.status === "booked" && !!sd.slot_start, delivered: !!sd?.delivered_at,
        needsTime: sd?.status === "needs_time", moveAsked: !!sd?.proposed_start && sd.proposed_by === "seller",
        // AUD31-2: the panel's own "It wasn't delivered" rule (SellerDeliveryOrder can.notDelivered).
        late: sd?.status === "booked" && !sd.delivered_at && !!sd.not_delivered_from && now >= Date.parse(sd.not_delivered_from) };
    }
    case "delivery": {
      const t = rows.task;
      return { ...base, booked: !!t?.accepted_at, pickedUp: !!t?.picked_up_at, delivered: !!t?.delivered_at,
        inHandLong: !t?.delivered_at && heldPastADay(t?.picked_up_at, now) };
    }
    case "ship": {
      // B134: packed (the seller's tap), shipped (the carrier's acceptance scan), delivered (the delivered scan).
      const sh = rows.ship;
      return { ...base, packed: !!sh?.packed_at, pickedUp: !!sh?.accepted_at, delivered: !!sh?.delivered_at };
    }
    default:
      // DEC-165: at a door pickup or meetup only the seller sets picked_up_at (declutter_seller_picked_up, with a photo),
      // so it never means the buyer has it: their own "I got it" (confirmed_at) does. The seller's tap is sellerConfirmed.
      return { ...base, booked: !!rows.slotStart, pickedUp: !!h?.confirmed_at,
        sellerConfirmed: !!h?.seller_confirmed_at && !h?.confirmed_at, gotItOpen: gotItOpen(rows.slotStart, now) };
  }
}

/**
 * NIGHT-BUYINGopenpr-2: an open problem the buyer did not report and has not answered yet. The order card's "Add your
 * side" (DeclutterProblemSides) is then the buyer's move. Null (still loading or no problem): not theirs.
 */
function problemAwaitsBuyer(p: Pick<OrderProblem, "status" | "reporter_side" | "other_side_note"> | null): boolean {
  return !!p && p.status === "open" && p.reporter_side !== "buyer" && !p.other_side_note;
}

/** The buyer's one next move, named as the control that does it. Null when the order does not wait on the buyer. */
export function buyerNextAction(f: OrderFacts): string | null {
  if (f.problem && f.problemAwaitsYou && !f.cancelled) return "Add your side";
  if (!orderWaitsOnYou(f)) return null;
  if (f.handover === "porch") return f.booked ? (f.late && !f.out ? "It wasn't put out" : "I got it") : "Pick a pickup time";
  if (f.handover === "pickup_home") return f.booked ? "I got it" : "Book a pickup time";
  if (f.handover === "meetup") return f.booked ? "I got it" : "Book a time to meet";
  // AUD31-3: the seller-delivery panel's own button words.
  if (f.handover === "seller_delivery" && !f.delivered) {
    return f.needsTime ? "Pick a time" : f.moveAsked ? "Accept the new time" : f.late ? "It wasn't delivered" : "I got it";
  }
  return "I got it";
}

/**
 * Where it stands, for the buyer, as the shared next-step line (owner 11-01 12:02 PM: "how are they supposed to know"
 * what to do next): the buyer's own move reads "Next: <step>" (the card's one button does it), someone else's reads
 * "Waiting on <who> to <step>", and a state that asks nothing of anyone is said plainly. `when` is the booked time in
 * words, when there is one. A "you" step has no full stop (NextStep adds "Next: "); the others are whole sentences.
 */
export function buyerNextStep(f: OrderFacts, when: string | null, helprName: string | null = null, taskPickedUpAt: string | null = null,
  taskStatus: string | null = null, times: { chosen: string | null; by: string | null } = { chosen: null, by: null },
  ship: Pick<ShipTracking, "ship_by" | "tracking_status"> | null = null, checkUntil: string | null = null,
  finishes: string | null = null): NextStepValue {
  const you = (text: string, by?: string | null): NextStepValue => ({ who: "you", text, by: by ?? null, ...(f.rebook && orderStepAt(f) === 0 ? { body: t(f.free ? "dbuy.nx.rebookFree" : "dbuy.nx.rebook") } : by && orderStepAt(f) === 0 ? { body: t(f.free ? "dbuy.nx.byStrike" : "dbuy.nx.byStrikePaid") } : {}) }); // DEC-179, DEC-164, FTU-0804
  const them = (text: string): NextStepValue => ({ who: "them", text });
  const info = (text: string): NextStepValue => ({ who: "info", text });
  // Audit 11-10 F370: the tracker passes the refund figure and day through cancelledStep; this is the words-only fallback.
  if (f.cancelled) return cancelledStep(null, null);
  if (f.problem) return f.problemAwaitsYou ? you(t("dbuy.nx.addSide")) : info(t("dbuy.nx.onHold"));
  // Audit 11-10 F365: inside the buyer's 24 hours the row says until when they can report a problem.
  if (f.done && checkUntil) return info(t(f.free || f.trade ? "dbuy.nx.checkItFree" : "dbuy.nx.checkIt", { when: orderWhen(checkUntil) })); // SELL-02: no money, so no refund to ask for
  if (f.done) return info(t("dbuy.nx.yours"));
  const at = orderStepAt(f);
  // A3-19 (lead 11-01 5:01 PM): nothing booked says "by <book_by>"; a checkout time once booked is named, no "by".
  const { chosen, by } = times;
  // DEC-165: once the seller says it changed hands (or the porch photo is in), when the sale finishes by itself.
  const finishBy = finishes ? t("dbuy.nx.finishesBy", { when: orderWhen(finishes) }) : null;
  const sellerSays = (): NextStepValue => ({ who: "you", text: t("dbuy.nx.sellerSaysTap"), by: finishBy, body: t("dbuy.nx.sellerSays") });
  switch (f.handover) {
    case "porch":
      return at === 0 ? you(t("dbuy.act.pickPorch"), by)
        : at === 1 && f.late && f.lateAt ? info(t("dbuy.nx.porchLate", { when: orderWhen(f.lateAt) }))
        : at === 1 && chosen ? info(t("dbuy.nx.porchChosen", { chosen }))
        : at === 1 ? them(when ? t("dbuy.nx.porchOutFor", { when }) : t("dbuy.nx.porchOutDay"))
          : at === 2 ? you(t("dbuy.nx.porchPick"), finishBy)
            : info(t("dbuy.nx.pickedUp"));
    case "pickup_home":
      if (at === 0) return you(t("dbuy.act.bookPickup"), by);
      if (at === 1 && f.sellerConfirmed) return sellerSays();
      if (at === 1 && chosen && !f.gotItOpen) return info(t("dbuy.nx.doorChosenHome", { chosen }));
      if (at === 1) return f.gotItOpen ? you(t("dbuy.nx.doorPick"), when ? t("dbuy.nx.bookedFor", { when }) : null) : info(when ? t("dbuy.nx.pickupBookedFor", { when }) : t("dbuy.nx.pickupBooked"));
      return info(t("dbuy.nx.pickedUp"));
    case "meetup": if (at === 0 && f.chatMeet) return you(t("dbuy.nx.chatMeet"), by); // DEC-195
      if (at === 0) return you(t("dbuy.nx.bookMeet"), by);
      if (at === 1 && f.sellerConfirmed) return sellerSays();
      if (at === 1 && chosen && !f.gotItOpen) return info(t("dbuy.nx.meetChosen", { chosen }));
      if (at === 1) return f.gotItOpen ? you(t("dbuy.nx.meetPick"), when ? t("dbuy.nx.bookedFor", { when }) : null) : info(when ? t("dbuy.nx.meetBookedFor", { when }) : t("dbuy.nx.meetBooked"));
      return info(t("dbuy.nx.met"));
    case "seller_delivery":
      if (at === 0) return f.needsTime ? you(t("dbuy.nx.sdPick")) : them(t("dbuy.nx.sdWaiting"));
      // AUD31-2: past its time and not marked delivered, it says it is late, never "booked".
      // The card's button ("It wasn't delivered") is the step; the line says why.
      if (at === 1 && f.late) return info(when ? t("dbuy.nx.sdLate", { when }) : t("dbuy.nx.sdLateEarlier"));
      if (at === 1 && f.moveAsked) return you(t("dbuy.nx.sdMove"));
      return at === 1 ? info(when ? t("dbuy.nx.sdBookedFor", { when }) : t("dbuy.nx.sdBooked")) : you(t("dbuy.nx.tapGotIt"));
    case "delivery":
      // AUD31-7: a delivery nobody took, or one that was closed, is never still "Finding a Helpr" (the task says so
      // under Details: DeclutterDeliveryViews' own lines).
      if (taskStatus === "unfilled") return info(t("dbuy.nx.dUnfilled"));
      if (taskStatus && !LIVE_TASK.has(taskStatus)) return info(t("dbuy.nx.dClosed"));
      if (at === 0) return them(t("dbuy.nx.dFinding"));
      // Audit 1c D3-3: "<First> picks it up from the seller <day, time>" from the booked pickup (pickup_slot_start),
      // never "on the way" days before it.
      if (at === 1) return them(when ? t("dbuy.nx.dPicksAt", { name: helprName ?? t("dbuy.nx.yourHelpr"), when }) : t("dbuy.nx.dPicks", { name: helprName ?? t("dbuy.nx.yourHelpr") }));
      if (at === 2) {
        // LEAD-GOTIT30H: held 24 hours undelivered, the buyer may say they have it.
        const held = stillInHandLine(helprName ?? t("dbuy.nx.yourHelpr"), taskPickedUpAt);
        if (f.inHandLong) return you(held ? t("dbuy.nx.dIfHaveHeld", { held }) : t("dbuy.nx.dIfHave"));
        return held ? info(held) : them(t("dbuy.nx.dOnWay"));
      }
      return you(t("dbuy.nx.tapGotIt"));
    case "ship": {
      // B134: the seller packs it and drops it off by the Ship-by day; then the carrier's scans say where it is.
      const by = shipByWords(ship?.ship_by);
      if (at === 0) return them(by ? t("dbuy.nx.shipBy", { by }) : t("dbuy.nx.ship"));
      if (at === 1) return them(by ? t("dbuy.nx.packedBy", { by }) : t("dbuy.nx.packed"));
      if (at === 2) return info(t("dbuy.nx.shipped", { status: trackingStatusWords(ship?.tracking_status) ?? t("dbuy.nx.onItsWay") }));
      return info(t("dbuy.nx.delivered"));
    }
  }
}

/**
 * Area 05 #3 (design audit 11-18): once the buyer has reported that the seller didn't show (declutter_report_no_show:
 * no_show_reported_at, with the seller's no_show_answer_by), the card said "Next: pick it up, then tap I got it · booked
 * for <a past time>" with an I got it button. It now says where the report stands; Details is the only control. Null
 * when no report is waiting (or the order already moved on: done, cancelled, or a problem took over).
 */
export function buyerNoShowStep(f: Pick<OrderFacts, "done" | "cancelled" | "problem">,
  row: Pick<MyHandover, "no_show_reported_at" | "no_show_answer_by"> | null | undefined): NextStepValue | null {
  if (!row?.no_show_reported_at || f.done || f.cancelled || f.problem) return null;
  return { who: "info", text: row.no_show_answer_by
    ? t("dbuy.noShow.until", { by: orderWhen(row.no_show_answer_by) })
    : t("dbuy.noShow.waiting") };
}

/** The Helpr task statuses of a delivery still under way or done (helpr_tasks.status); any other one is closed. */
const LIVE_TASK = new Set(["open", "accepted", "picked_up", "delivered", "confirmed"]);

/**
 * Audit BUY-31: a handed-over order with a refund still being worked out. The card said "Handed over. It's yours." over
 * a return, or with Louisiana Helpr deciding. Null when no refund is open (the standing above is right).
 */
export function refundStanding(status: string | null | undefined, inFull = false, request?: (RefundTookItBack & { answer_by?: string | null }) | null): string | null {
  // AUD31-36, checked before soldstates-7's inFull (merged by Lander 9): a full refund with the item given back ends
  // "agreed" with returned_at set (20261030071818); the order stays handed_over, so without this line the card read
  // "Handed over. It's yours." over a returned item.
  if (refundTookItBack(request)) {
    const back = request!.refund_cents ? formatPrice(request!.refund_cents) : null;
    if (!back) return t("dbuy.rf.returned");
    return request!.refund_status === "succeeded" ? t("dbuy.rf.returnedGot", { amount: back }) : t("dbuy.rf.returnedOnWay", { amount: back });
  }
  // Audit 11-10 F364: a part refund names the money back; the row read "Handed over. It's yours." over it.
  if (status === "agreed" && !inFull && request?.refund_cents) {
    const back = formatPrice(request.refund_cents);
    return request.refund_status === "succeeded" ? t("dbuy.rf.partGot", { amount: back }) : t("dbuy.rf.partOnWay", { amount: back });
  }
  switch (status) {
    // NIGHT-SELL-soldstates-7: a full refund undid the sale (refundedInFull); a part refund leaves it handed over.
    case "agreed": return inFull ? REFUNDED_IN_FULL.buyer : null;
    // F364: who is waiting and until when (declutter_refund_requests.answer_by).
    case "open": return request?.answer_by
      ? t("dbuy.rf.askedUntil", { day: new Date(request.answer_by).toLocaleDateString(dayLocale(), { weekday: "short", month: "short", day: "numeric" }) })
      : t("dbuy.rf.asked");
    case "declined": return t("dbuy.rf.declined");
    case "offered": return t("dbuy.rf.offered");
    case "returning": return t("dbuy.rf.returning");
    case "to_admin": return t("dbuy.rf.toAdmin");
    default: return null;
  }
}

/** Audit 12-1 #6: dates on the buyer's cards in the member's language ("9 nov", not "Nov 9", in Spanish). */
const dayLocale = () => (getLang() === "es" ? "es-US" : "en-US");

/** "today", "tomorrow" or "Thu, Oct 30", to sit after "for". */
const porchDayLower = (day: string) => (porchDayNear(day) ? porchDayWords(day).toLowerCase() : porchDayWords(day)); // FTU-0825: by date, any language
const whenWords = (iso: string) => orderWhen(iso);

export type BuyingTracker = {
  /** Null until the cart has answered. */
  ready: boolean;
  /** Audit 11-20 night #11: the cart read has not answered yet, or failed with nothing loaded; `retry` reads again. */
  loading?: boolean;
  failed?: boolean;
  error?: unknown;
  retry?: () => void;
  views: Map<string, BuyerOrderView>;
  checkouts: number;
  ended: CartLine[];
  counts: Record<OrderBucket, number>;
  /** D-NEW11: the orders and booked times the pickup-day card reads (the same read as above). */
  live: { orderId: string; handover: string | null; status: string | null; lines: CartLine[] }[];
  bookings: MyBooking[] | undefined;
  /** F409: the bookings and open-problem reads behind the pickup-day card have answered (or failed). */
  pickupsSettled: boolean;
  /** DEC-137: what is coming back to the card on an ended line whose closed order was paid anyway (by order id). */
  endedBack?: Map<string, number> | null;
};

export function useBuyingTracker(): BuyingTracker {
  const cart = useCartWithOlder(); // DBU-01: an open order never leaves the list
  const lines = cart.data ?? [];
  const orders = buyerPaidOrders(lines);
  const live = orders.filter((o) => o.status === "paid");
  const ids = orders.map((o) => o.orderId);
  // The same keys as the order card's panels, so a card that opens reads nothing again.
  const bookings = useQuery({ queryKey: ["declutter", "bookings", ids.join(",")], queryFn: () => fetchMyBookings(ids), enabled: ids.length > 0 });
  // A1-B2: "You paid" is the card charge (the sale plus a first purchase's setup fee), never the line's total_cents.
  const paidCents = useMyPaidCents(ids);
  // Q2630 (audit 1102c R5): a refunded order says what came back (declutter_my_refunded_cents), never a bare "refunded".
  const refundedIds = orders.filter((o) => o.status === "refunded").map((o) => o.orderId).sort();
  const refundedCents = useQuery({ queryKey: ["declutter", "my-refunded-cents", refundedIds.join(",")], queryFn: () => fetchMyRefundedCents(refundedIds), enabled: refundedIds.length > 0 });
  // Audit 1b D2-2: an open problem puts the order on hold (the same key the order card reads).
  const problemsRead = useOpenProblemsRead(ids);
  const problems = problemsRead.problems;
  // NIGHT-BUYINGopenpr-2: whether this buyer still owes their side of each open problem (the card reads the same key).
  const problemIds = ids.filter((id) => problems.has(id));
  const problemRows = useQueries({ queries: problemIds.map((id) => ({ queryKey: ["declutter", "problem", id], queryFn: () => fetchOrderProblem(id) })) });
  const pickups = live.filter((o) => o.handover !== "delivery" && o.handover !== "seller_delivery" && o.handover !== "ship");
  // ONE read of the order's times (lead 11-01): book_by (the server's 7-day mark, pinned to the handover sweep) and
  // the window chosen at checkout (pickup_slot_start / pickup_slot_end; a porch booking holds only its first 30 min).
  const pickupIds = pickups.map((o) => o.orderId);
  const times = useQuery({ queryKey: orderPickupTimesKey(pickupIds), queryFn: () => fetchOrderPickupTimes(pickupIds), enabled: pickupIds.length > 0 });
  // B134: a shipped order's tracking (the same key the order card's ShipOrderPanel reads).
  const shipOrders = live.filter((o) => o.handover === "ship");
  const shipRows = useQueries({ queries: shipOrders.map((o) => ({ queryKey: shipTrackingKey(o.orderId), queryFn: () => fetchMyShipTracking(o.orderId) })) });
  const handovers = useQueries({ queries: pickups.map((o) => ({ queryKey: ["declutter", "handover", o.orderId], queryFn: () => fetchMyHandover(o.orderId) })) });
  // F365/F375: a handed-over order's handover row says when the buyer's 24 hours to check it end (the same key).
  const handedOver = orders.filter((o) => o.status === "handed_over" && !cart.olderIds.has(o.orderId)); // an old one's 24 hours are long over
  const doneRows = useQueries({ queries: handedOver.map((o) => ({ queryKey: ["declutter", "handover", o.orderId], queryFn: () => fetchMyHandover(o.orderId) })) });
  const sd = live.filter((o) => o.handover === "seller_delivery");
  const sdRows = useQueries({ queries: sd.map((o) => ({ queryKey: ["declutter", "seller-delivery-booking", o.orderId], queryFn: () => fetchSellerDeliveryBooking(o.orderId) })) });
  const helpr = live.filter((o) => o.handover === "delivery" && o.taskId);
  const tasks = useQueries({
    queries: helpr.map((o) => ({ queryKey: ["helpr-tasks", "view", o.taskId], queryFn: () => fetchTaskView(o.taskId as string), meta: { persist: false } })),
  });
  // A2-7: "Raise the pay" waited for Details, then for the delivery card's code, then for its own read. Both start
  // here, with the list, so opening Details finds them ready.
  useQueries({ queries: helpr.map((o) => deliveryRaiseQuery(o.orderId)) });
  const hasHelpr = helpr.length > 0;
  useEffect(() => {
    // A warm-up only: Details' own lazy load asks again and recovers a stale chunk (uncaught, it was an unhandled rejection).
    if (hasHelpr) import("./DeclutterDeliveryViews").catch(() => { /* warm-up only; Details' own load reports a real failure */ });
  }, [hasHelpr]);
  // Owner 11-11 (F363, option b): Needs you is exactly the Home To-do list's Buying rows (declutterBuyingTodos, the
  // badges' rule), from the same reads and keys Home uses: an order is under Needs you when it has such a row (a paid
  // order waiting on its handover, a refund offer to answer), and the chip counts those rows. Anything else the old
  // rule called Needs you goes to Done (handed over, the 24 hours to check still open) or Waiting.
  const myOffers = useQuery({ queryKey: ["declutter", "my-offers"], queryFn: fetchMyOffers });
  const refundsOn = useFeatureStatus("declutter_refund_requests").on;
  const myRefunds = useQuery({ queryKey: ["declutter", "my-refund-todos"], queryFn: fetchMyRefundTodos, enabled: refundsOn });
  const refundRows = refundsOn ? myRefunds.data ?? [] : [];
  // F363 side effect (b) (owner 11-11): a seller's problem report still waiting on the buyer's side is a Home To-do
  // Buying row (dp-<order>), so the order moves into Needs you here too. Home reads the same problem rows
  // (declutter_order_problem under the same key) and the same rule (declutterTodos).
  const homeProblems = [...problems.values()].map((p) => ({
    order_id: p.order_id,
    reporter_side: p.reporter_side,
    awaits_buyer: problemAwaitsBuyer(problemRows[problemIds.indexOf(p.order_id)]?.data ?? null),
  }));
  const homeRows = declutterBuyingTodos(lines, myOffers.data ?? [], refundRows, Date.now(), homeProblems);
  const refundOrder = new Map(refundRows.map((r) => [`dr-${r.request_id}`, r.order_id]));
  const needsYouOrders = new Set(homeRows.map((r) => (r.id.startsWith("dh-") || r.id.startsWith("dp-") ? r.id.slice(3) : refundOrder.get(r.id))).filter((x): x is string => !!x));
  const views = new Map<string, BuyerOrderView>();
  const counts: Record<OrderBucket, number> = { needs_you: 0, waiting: 0, upcoming: 0, done: 0, cancelled: 0 };
  for (const o of orders) {
    const bookingRow = (bookings.data ?? []).find((b) => b.order_id === o.orderId);
    const slot = bookingRow?.slot_start ?? null;
    const sdRow = sdRows[sd.indexOf(o)]?.data ?? null;
    const task = tasks[helpr.indexOf(o)]?.data ?? null;
    const facts: OrderFacts = {
      ...buyerOrderFacts(o, {
        slotStart: slot, windowEnd: bookingRow ? porchBuyerWindowEnd(bookingRow) : null, missedAt: bookingRow?.buyer_missed_at ?? null,
        handover: handovers[pickups.indexOf(o)]?.data ?? null,
        sellerDelivery: sdRow,
        task,
        ship: shipRows[shipOrders.indexOf(o)]?.data ?? null,
      }),
      problem: problems.has(o.orderId),
      problemAwaitsYou: problemAwaitsBuyer(problemRows[problemIds.indexOf(o.orderId)]?.data ?? null),
    };
    const checkUntil = facts.done ? checkWindowEnds(doneRows[handedOver.indexOf(o)]?.data?.confirmed_at) : null;
    facts.checkOpen = !!checkUntil;
    const ruled = orderBucket(facts);
    const bucket: OrderBucket = needsYouOrders.has(o.orderId) ? "needs_you" : ruled !== "needs_you" ? ruled : facts.done && !facts.problem ? "done" : "waiting";
    if (bucket !== "needs_you") counts[bucket]++;
    const whenIso = o.handover === "seller_delivery" ? sdRow?.slot_start ?? null
      : o.handover === "delivery" ? task?.pickup_slot_start ?? null : slot;
    // A1-C2: a porch pickup is a DAY (pickup_day); its slot_start is only the day's start, so never show it as a time.
    // B112 / A3-19: the window chosen at checkout is named by buyerNextStep's `chosen` ("Pickup Sun 11/2, 3–5 PM · porch").
    const orderTimes = (times.data ?? []).find((t) => t.id === o.orderId);
    const when = o.handover === "porch" && bookingRow?.pickup_day ? porchDayLower(bookingRow.pickup_day)
      : whenIso ? (o.handover === "seller_delivery" ? slotLabel(whenIso) : whenWords(whenIso)) : null;
    const total = paidCents?.get(o.orderId) ?? null;
    const back = facts.cancelled ? refundedCents.data?.get(o.orderId) ?? null : null;
    // Area 05 #3 (design audit 11-18): after the buyer reports a no-show the card stops asking for "I got it".
    const noShow = buyerNoShowStep(facts, handovers[pickups.indexOf(o)]?.data ?? null);
    views.set(o.orderId, {
      orderId: o.orderId,
      facts,
      bucket,
      action: noShow ? null : buyerNextAction(facts),
      next: facts.cancelled ? cancelledStep(back, o.lines[0]?.closed_at ?? null) : noShow ?? buyerNextStep(facts, when, o.handover === "delivery" ? task?.helpr_first_name ?? null : null, o.handover === "delivery" ? task?.picked_up_at ?? null : null,
        o.handover === "delivery" ? task?.status ?? null : null,
        orderTimeWords(orderTimes, o.handover, slot), shipRows[shipOrders.indexOf(o)]?.data ?? null, checkUntil,
        finishesByItself(o.handover, slot, bookingRow?.pickup_day ?? null, handovers[pickups.indexOf(o)]?.data ?? null)),
      // #6: a free item never reads like a paid order ("You paid $0").
      // Audit 12-1 #151: the card head already shows what was paid (paidCents, the card charge), so no second
      // "You paid $X." line repeats the same figure under the status.
      money: facts.free ? t("dbuy.order.free") : null,
      paidCents: facts.free ? null : total,
      noShow: !!noShow,
    });
    // FTU-1163: a Helpr delivery under way says in the head what only its panel used to say.
    const headDetail = o.handover === "delivery" && !facts.cancelled && !noShow && !facts.problem && !facts.done ? deliveryHeadStep(task) : null, shown = views.get(o.orderId);
    if (headDetail && shown) shown.next = headDetail;
  }
  const checkouts = openCheckouts(lines, Date.now());
  counts.needs_you = homeRows.length;
  const ended = endedLines(lines);
  // DEC-137: a closed order that was paid anyway (late, or after the seller called it off) is refunded while the order
  // stays expired; declutter_my_refunded_cents (20261203191951) says how much, so its line never says "Nothing was charged". DEC-174: a refunded paid order's line says how much too.
  const lateIds = [...new Set(ended.filter((l) => l.order_id && (l.order_status === "expired" || (l.order_status === "refunded" && (l.total_cents ?? 0) > 0)) && l.price_cents > 0 && l.source !== "swap").map((l) => l.order_id as string))].sort();
  const endedBack = useQuery({ queryKey: ["declutter", "my-refunded-cents", lateIds.join(",")], queryFn: () => fetchMyRefundedCents(lateIds), enabled: lateIds.length > 0 });
  counts.cancelled += ended.length;
  return { ready: !!cart.data, loading: cart.isLoading, failed: cart.isError && !cart.data, error: cart.error, retry() { void cart.refetch(); }, views, checkouts, ended, counts, live, bookings: bookings.data, pickupsSettled: !bookings.isLoading && problemsRead.answered, endedBack: endedBack.data ?? null };
}

/**
 * Q2630: "Cancelled. $42.70 was refunded to your card on Nov 2." (the day only when the server sends closed_at).
 * Audit 11-10 F370: with no figure yet the row still gives the day and says when the money shows up, instead of a bare
 * "Cancelled and refunded to your card." (no amount, no date). Card refunds take 5-10 business days to show on a statement.
 */
function cancelledStep(cents: number | null, closedAt: string | null): NextStepValue {
  const day = closedAt && !Number.isNaN(Date.parse(closedAt)) ? new Date(closedAt).toLocaleDateString(dayLocale(), { month: "short", day: "numeric" }) : null;
  const when = t("dbuy.cx.statement");
  if (cents != null && cents > 0) return { who: "info", text: `${day ? t("dbuy.cx.refundedOn", { amount: formatPrice(cents), day }) : t("dbuy.cx.refunded", { amount: formatPrice(cents) })}${when}` };
  return { who: "info", text: `${day ? t("dbuy.cx.paymentOn", { day }) : t("dbuy.cx.payment")}${when}` };
}

/**
 * Audit DB-6 (2026-10-30): Buying listed orders in cart order, so a Done order could sit above one that Needs you.
 * Orders now follow ORDER_BUCKETS (Needs you, Waiting, Upcoming, Done, Cancelled), newest first inside a group
 * (FTU-1777); an order with no view yet goes last.
 */
export function byBucket<T extends { orderId: string; lines?: readonly { checkout_by?: string | null }[] }>(orders: readonly T[], views: ReadonlyMap<string, BuyerOrderView>): T[] {
  const rank = (o: T) => {
    const b = views.get(o.orderId)?.bucket;
    const i = ORDER_BUCKETS.findIndex((x) => x.key === b);
    return i < 0 ? ORDER_BUCKETS.length : i;
  };
  // FTU-1777: newest first inside a group. The cart comes oldest first (declutter_my_cart orders by checkout_by), so a
  // just-paid order that needs a pickup time sat under a dozen older ones. A line's checkout_by is set when it was added.
  const newest = (o: T) => Math.max(0, ...(o.lines ?? []).map((l) => (l.checkout_by ? Date.parse(l.checkout_by) || 0 : 0)));
  return orders.map((o, i) => ({ o, i, r: rank(o), n: newest(o) })).sort((a, b) => a.r - b.r || b.n - a.n || a.i - b.i).map((x) => x.o);
}

/** The chips that hold orders, in ORDER_BUCKETS order. */
export function bucketChips(counts: Record<OrderBucket, number>) {
  return ORDER_BUCKETS.filter((b) => counts[b.key] > 0).map((b) => ({ key: b.key, label: b.label, count: counts[b.key] }));
}

/**
 * The top of a buyer's order card: the tracker, where it stands, what was paid, and the ONE next action. The rest of
 * the card (the pickup panel, the address, reporting a problem, the review) opens under "Details", and the next
 * action opens it at that control.
 */
export function BuyerOrderHead({ view, standing, refundOpen = false, refundOffered = false, open, onOpen, onClose, onAction = onOpen, onProblem, onWasThere, talk, place }: {
  view: BuyerOrderView; open: boolean; onOpen: () => void; onClose: () => void; /** FTU-0802: "I was there" under the rebook line opens the card's problem form; FTU-1145: so does "I didn't get it" once the seller says it changed hands. */ onWasThere?: () => void; /** FTU-0811: "Message the seller", beside Details (never folded away). FTU-1165: `place`, a booked door pickup's address (SELL-09: or a meetup's spot). */ talk?: ReactNode; place?: ReactNode;
  /** DEC-248: inside the 24 hours to check it, "Something wrong?" opens Details at Ask for a refund. */
  onProblem?: () => void;
  /** F366 (rest): a refund still being worked out; the step bar ends on "Refund asked", never "Done". */
  refundOpen?: boolean;
  /** Area 05 #5: the seller offered part of the refund; the card's button is "See the offer" (it opens Details). */
  refundOffered?: boolean;
  /** Says more than the tracker's sentence: a refund being worked out (refundStanding). */ standing?: string | null;
  /** The next-action button; defaults to opening Details (D3-7: a Helpr delivery's "I got it" also asks at once). */ onAction?: () => void;
}) {
  useLanguage();
  // Area 05 #5: an offer to answer is the buyer's move even when the order itself asks nothing.
  const action = view.action ?? (refundOffered && !view.facts.cancelled ? SEE_OFFER : null);
  const details = (
    <Button type="button" variant="link" size="sm" className="px-0 text-ds-13 font-semibold underline decoration-current underline-offset-2 text-[color:inherit]" aria-expanded={open} onClick={open ? onClose : onOpen} data-order-details="">
      {open ? t("dbuy.order.hideDetails") : t(PICKUP_KINDS.includes(view.facts.handover) ? "dbuy.order.pickupDetails" : "dbuy.order.orderDetails")}
    </Button>
  );
  // Area 05 #13: with no main button, Details sits at the end of the money line instead of on a row of its own.
  const lone = !action || open;
  const askRefund = !!onProblem && !open && !refundOpen && view.facts.done && !!view.facts.checkOpen && !view.facts.problem && !view.facts.cancelled;
  return (
    <div className="space-y-2" data-buyer-order={view.bucket}>
      {/* Q2630: a refunded order did not go ahead, so no step bar stopped at "Paid" as if it were still in progress. */}
      {!view.facts.cancelled && <OrderSteps facts={view.facts} refundOpen={refundOpen} refundOffered={refundOffered} />}
      <NextStep value={standing ? { who: "info", text: standing } : view.next} className="!text-ds-14" />
      {onWasThere && !standing && ((view.facts.rebook && orderStepAt(view.facts) === 0) || view.facts.sellerConfirmed) && !view.facts.problem && !view.facts.cancelled && !view.facts.done && <Button type="button" variant="link" size="sm" className="px-0 text-ds-13 font-semibold underline decoration-current underline-offset-2 text-[color:inherit]" onClick={onWasThere} {...(view.facts.sellerConfirmed ? { "data-not-got": "" } : { "data-was-there": "" })}>{t(view.facts.sellerConfirmed ? "dbuy.nx.notGot" : "dbuy.nx.wasThere")}</Button>}
      {!open && (view.facts.handover === "pickup_home" || view.facts.handover === "meetup") && view.facts.booked && !view.facts.done && !view.facts.cancelled && place && <div data-order-head-place="">{place}</div>}
      {/* FTU-1163: the tracker's "Helpr found" step, said once in plain words until the item is picked up. */}
      {view.facts.handover === "delivery" && !view.facts.cancelled && !view.facts.done && orderStepAt(view.facts) <= 1 && <p className="text-ds-12 text-muted-foreground" data-helpr-explained="">{t("dbuy.q4.helprIs")}</p>}
      {lone ? (
        <div className="flex items-center justify-between gap-3" data-order-money-row="">
          <p className="text-ds-13 text-muted-foreground">{view.money ?? ""}</p>
          <div className="flex flex-wrap items-center justify-end gap-x-3">{talk}
            {askRefund && (
              <Button type="button" variant="link" size="sm" className="px-0 text-ds-13 font-semibold underline decoration-current underline-offset-2 text-[color:inherit]" onClick={onProblem} data-order-something-wrong="">
                {t("dbuy.order.somethingWrong")}
              </Button>
            )}
            {details}
          </div>
        </div>
      ) : (
        <>
          {view.money && <p className="text-ds-13 text-muted-foreground">{view.money}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="primary" size="sm" className="px-5 text-ds-13 font-semibold" onClick={action === SEE_OFFER ? onOpen : onAction} data-next-action="">
              {actionWords(action)}
            </Button>
            {talk}{details}
          </div>
          {/* FTU-1159: the folded card's "I got it" at a door pickup or meetup says it asks first (as HandoverPanel). */}{action === "I got it" && (view.facts.handover === "meetup" || view.facts.handover === "pickup_home") && !view.facts.free && <p className="text-ds-13 text-muted-foreground" data-got-it-asks-head="">{t("dho.gotItAsks")}</p>}
        </>
      )}
    </div>
  );
}

/** Area 05 #5: the button a part-refund offer puts on the card. FTU-1165: the handovers whose Details are "Pickup details". */
const SEE_OFFER = "See the offer"; const PICKUP_KINDS: readonly OrderHandover[] = ["porch", "pickup_home", "meetup"];

/** Area 05 #1: buyerNextAction's English names, in the member's language at render (the rule keeps the English). */
const ACTION_KEYS: Record<string, MsgKey> = {
  "I got it": "dbuy.act.gotIt",
  "Pick a pickup time": "dbuy.act.pickPorch",
  "Book a pickup time": "dbuy.act.bookPickup",
  "Book a time to meet": "dbuy.act.bookMeet",
  "Pick a time": "dbuy.act.pickTime",
  "Accept the new time": "dbuy.act.acceptTime",
  "It wasn't delivered": "dbuy.act.notDelivered", "It wasn't put out": "dns.notPutOut",
  "Add your side": "dbuy.act.addSide", "Leave a review": "dbuy.act.review", // DEC-495: useReviewAction's REVIEW_ACTION
  [SEE_OFFER]: "dbuy.act.seeOffer",
};
const actionWords = (action: string) => (ACTION_KEYS[action] ? t(ACTION_KEYS[action]) : action);

/**
 * What an ended line says. Audit 2 A2-4 (B2-1, 2026-10-28, a2-42-buyer-noshow-done-p1-390): after a no-show closed a
 * free order its card left Buying with no record; the record now kept here must not read like an unpaid checkout
 * ("The time to check out ran out. Nothing was charged." on a paid sale that is being refunded would be false).
 */
function endedWords(line: Pick<CartLine, "status" | "order_id" | "order_status" | "total_cents" | "price_cents"> & { source?: CartLine["source"] }, back: number | null = null, struck = false): string {
  const closedAfterPaying = !!line.order_id && line.order_status === "refunded";
  const sellerFault = line.status === "cancelled_by_seller";
  // Area 05 #17 (design audit 11-18): a free claim or a trade never had a charge, so it never says "Nothing was
  // charged", and it says what really ended it.
  const trade = line.source === "swap";
  const free = !trade && line.price_cents === 0;
  // DEC-137: paid after the order had closed, so the card was charged and the money is on its way back.
  if (!closedAfterPaying && back != null && back > 0 && !trade && !free) {
    const amount = formatPrice(back);
    return line.status === "missed" ? t("dbuy.end.paidLate", { amount }) : t("dbuy.end.paidCalledOff", { amount });
  }
  if (!closedAfterPaying) {
    if (trade) return sellerFault ? t("dbuy.end.tradeCalledOff") : t("dbuy.end.tradeNoPickup");
    if (free) return sellerFault ? t("dbuy.end.giverCalledOff") : t("dbuy.end.notPickedUp");
    // FTU-1175: the cart warned a missed checkout is a strike; the record says when it was one.
    if (line.status === "missed") return struck ? `${t("dbuy.end.ranOut")} ${t("dbuy.end.struck")}` : t("dbuy.end.ranOut");
    return t("dbuy.end.sellerCalledOff");
  }
  if (trade) return sellerFault ? t("dbuy.end.tradeCancelledBy") : t("dbuy.end.tradeCancelled");
  if ((line.total_cents ?? 0) === 0) {
    return sellerFault ? t("dbuy.end.freeCancelledBy") : t("dbuy.end.freeCancelled");
  }
  // Audit 11-20 night #14: an order paid all by gift card goes back to the gift balance, so this never names a card.
  return back != null && back > 0 ? t(sellerFault ? "dbuy.end.saleCancelledByBack" : struck ? "dbuy.end.saleCancelledBackStruck" : "dbuy.end.saleCancelledBack", { amount: formatPrice(back) }) : sellerFault ? t("dbuy.end.saleCancelledBy") : t("dbuy.end.saleCancelled"); // DEC-174
}

export function EndedLine({ line, back = null, struck = false }: { line: CartLine; back?: number | null; struck?: boolean }) {
  return (
    <li className="rounded-[20px] border border-border bg-card p-4" data-ended-line="">
      {/* DB-19: the price and the day it ended, as on the seller's ended rows. */}
      <div className="flex items-baseline gap-3">
        <p className="min-w-0 flex-1 truncate text-ds-15 font-semibold" title={line.item_title}>{line.item_title}</p>
        {/* Design audit 11-17 #33: a trade has no price, so "Trade offer" is a small chip, not a word in the price slot. */}
        {/* Audit 12-1 #42: the buyer's one price, fee included (as the offer rows and every card), never the seller's price. */}
        {line.source === "swap"
          ? <span className="shrink-0 self-center rounded-full bg-muted px-2 py-0.5 text-ds-12 font-semibold text-muted-foreground" data-ended-trade="">{t("dbuy.end.tradeOffer")}</span>
          : <span className="shrink-0 text-ds-15 font-bold tabular-nums text-muted-foreground">{buyerPriceLabel(line.price_cents, t("dbuy.co.free"))}</span>}
      </div>
      <p className="text-ds-13 text-muted-foreground">{endedOnPrefix(line.closed_at)}{endedWords(line, back, struck)}</p>
    </li>
  );
}
