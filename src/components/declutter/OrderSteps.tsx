/**
 * ONE Declutter order tracker (owner 2026-10-28: "buyers and sellers need a very organized way to keep
 * track of all their purchases and sells"), the Declutter twin of Jobs > Posted's tracker. Buying and
 * Selling both draw an order's progress through `orderSteps` (the words and the current step, from the
 * real order facts) and `<OrderSteps>` (the shared StepTracker bar), and file each order under one chip
 * with `orderBucket`: Needs you · Waiting · Upcoming · Done · Cancelled.
 *
 * Steps per handover (the same words on both sides; a free item's first step is "Claimed", never "Paid"):
 *   porch           Paid -> Time booked -> On the porch -> Picked up (LEAD-PLACE-TIMES, 2026-10-31; was Day picked)
 *   pickup_home     Paid -> Time booked -> Picked up -> Done
 *   meetup          Paid -> Time booked -> Met -> Done
 *   seller_delivery Paid -> Time booked -> Delivered -> Done
 *   delivery        Paid -> Helpr found -> Picked up -> Delivered
 *   ship            Paid -> Packed -> Shipped -> Delivered (B134: Shipped is the carrier's acceptance scan)
 * Every fact is read by the caller from the real rows (order status, booking, handover row, delivery
 * task); nothing here guesses a step the data does not show.
 */
import { StepTracker } from "@/components/tracker/StepTracker";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclPanels";
import type { MsgKey } from "@/lib/i18n/en";

export type OrderHandover = "porch" | "pickup_home" | "meetup" | "delivery" | "seller_delivery" | "ship";
export type OrderSide = "buyer" | "seller";

export type OrderFacts = {
  handover: OrderHandover;
  side: OrderSide;
  /** Every item in the order was free: the first step reads "Claimed". */
  free?: boolean;
  /** Lead 11-08: the order is one side of a trade (cart line source "swap"): the first step reads "Trade", never "Claimed". */
  trade?: boolean;
  /** A pickup day (porch) or time is booked; for Helpr delivery, a Helpr has taken it. */
  booked: boolean;
  /** Ship: the seller tapped Packed (shipments.packed_at). */
  packed?: boolean;
  /** Porch: the seller's "on the porch" photo is in. */
  out?: boolean;
  /** Door pickup or meetup: "I got it" is open (from an hour before the booked time: gotItOpen). */
  gotItOpen?: boolean;
  /** The item has left the seller: the buyer picked it up, met, the Helpr picked it up, or (ship) the carrier scanned it. */
  pickedUp?: boolean;
  /** Helpr delivery: picked up 24 hours ago and not marked delivered (heldPastADay); the buyer may say they got it. */
  inHandLong?: boolean;
  /** Delivery kinds: dropped off at the buyer's. */
  delivered?: boolean;
  /** AUD31-3, seller delivery: no time is set, and only the buyer can pick one (status needs_time). */
  needsTime?: boolean;
  /** AUD31-3, seller delivery: the other side asked to move the time, and only this viewer can accept it. */
  moveAsked?: boolean;
  /** AUD31-2, seller delivery: the booked time is over and it is not marked delivered (the booking's not_delivered_from).
   *  DBU-02, porch: the pickup window ended and there is no porch photo; `lateAt` is when it ended. */
  late?: boolean;
  lateAt?: string | null;
  /** The order is handed over (final). */
  done: boolean;
  cancelled?: boolean;
  /** Audit 1b D2-2: a problem is open; nothing is asked of either side until Louisiana Helpr decides. */
  problem?: boolean;
  /**
   * NIGHT-BUYINGopenpr-2: the other side (or Louisiana Helpr) reported the problem and this viewer has not added their
   * side yet ("Add your side" waits on them).
   */
  problemAwaitsYou?: boolean;
  /** Audit 11-10 F375: a handed-over order still in the buyer's 24 hours to check it (never Done while it runs). */
  checkOpen?: boolean;
  /** DEC-165, door pickup or meetup: the seller tapped Picked up / Handed over (seller_confirmed_at) and the buyer has not
   *  tapped I got it yet. "I got it" is then the buyer's move, whatever the clock says. */
  sellerConfirmed?: boolean;
  /** DEC-195: a meetup with no spot: no Helpr took the delivery, so the two agree the place and time in chat. */
  chatMeet?: boolean;
  /** DEC-179: the seller reported the buyer missed the pickup and nothing is booked again yet (buyer_missed_at). */
  rebook?: boolean;
};

export type OrderBucket = "needs_you" | "waiting" | "upcoming" | "done" | "cancelled";

/** The chips, in order, with their words (a chip shows only when it has orders). */
export const ORDER_BUCKETS: readonly { key: OrderBucket; label: string }[] = [
  { key: "needs_you", label: "Needs you" },
  { key: "waiting", label: "Waiting" },
  { key: "upcoming", label: "Upcoming" },
  { key: "done", label: "Done" },
  { key: "cancelled", label: "Cancelled" },
];

const STEPS: Record<OrderHandover, readonly [string, string, string, string]> = {
  porch: ["Paid", "Time booked", "On the porch", "Picked up"],
  pickup_home: ["Paid", "Time booked", "Picked up", "Done"],
  meetup: ["Paid", "Time booked", "Met", "Done"],
  seller_delivery: ["Paid", "Time booked", "Delivered", "Done"],
  delivery: ["Paid", "Helpr found", "Picked up", "Delivered"],
  ship: ["Paid", "Packed", "Shipped", "Delivered"],
};

/**
 * BUY-7 / audit 1030 DB-3: at a door pickup or a safe meeting spot "I got it" opens an hour before the booked
 * time, as "I'm here" does (the server refuses it before then: got_it_too_early, 20261030061753). One rule for
 * the card's action and the button under Details.
 */
const GOT_IT_OPENS_MINUTES_BEFORE = 60;
/** Audit 11-10 F384: the ISO time "I got it" opens (an hour before the booked time), for the card's waiting line. */
export function gotItOpensAt(slotStart: string): string {
  return new Date(new Date(slotStart).getTime() - GOT_IT_OPENS_MINUTES_BEFORE * 60_000).toISOString();
}

export function gotItOpen(slotStart: string | null | undefined, now: number = Date.now()): boolean {
  if (!slotStart) return false;
  const t = new Date(slotStart).getTime();
  return Number.isFinite(t) && now >= t - GOT_IT_OPENS_MINUTES_BEFORE * 60_000;
}

/** The step words for this order (free: "Claimed" first). */
export function orderStepWords(f: Pick<OrderFacts, "handover" | "free" | "trade">): readonly string[] {
  const s = STEPS[f.handover];
  return f.trade ? ["Trade", ...s.slice(1)] : f.free ? ["Claimed", ...s.slice(1)] : s;
}

/** The current step (0-based; the ones before it are done). */
export function orderStepAt(f: OrderFacts): number {
  if (f.done) return 3;
  switch (f.handover) {
    case "porch":
      return f.pickedUp ? 3 : f.out ? 2 : f.booked ? 1 : 0;
    case "delivery":
      return f.delivered ? 3 : f.pickedUp ? 2 : f.booked ? 1 : 0;
    case "seller_delivery":
      return f.delivered ? 2 : f.booked ? 1 : 0;
    case "ship":
      return f.delivered ? 3 : f.pickedUp ? 2 : f.packed ? 1 : 0;
    default:
      return f.pickedUp ? 2 : f.booked ? 1 : 0;
  }
}

/** Whether the next move is the viewer's own. */
export function orderWaitsOnYou(f: OrderFacts): boolean {
  if (f.done || f.cancelled || f.problem) return false;
  const buyer = f.side === "buyer";
  switch (f.handover) {
    case "porch":
      // The buyer picks the day, then picks it up once it is out; the seller puts it out on that day.
      // DBU-02: the window over with no photo is the buyer's move too ("It wasn't put out").
      return buyer ? !f.booked || ((!!f.out || !!f.late) && !f.pickedUp) : f.booked && !f.out;
    case "pickup_home":
    case "meetup":
      // BUY-7: at the handover time "I got it" is the buyer's move, on the card, not under Details.
      return buyer && (!f.booked || ((!!f.gotItOpen || !!f.sellerConfirmed) && !f.pickedUp));
    case "seller_delivery":
      // AUD31-3: before the drop-off, a time to pick or a move to answer is the buyer's move too.
      return buyer && (!!f.delivered || (!f.delivered && (!!f.needsTime || !!f.moveAsked || !!f.late)));
    case "delivery":
      // Dropped off: the buyer says they have it. LEAD-GOTIT30H: so too once a Helpr has held it 24 hours undelivered.
      return buyer && (!!f.delivered || !!f.inHandLong);
    case "ship":
      // B134: the seller packs and drops it off (their card says so with its own Ship-by line); the buyer only waits.
      // The sale finishes itself 24 hours after the delivered scan (declutter_ship_sweep, 20261102013630).
      return false;
  }
}

/** Which chip the order sits under. */
export function orderBucket(f: OrderFacts): OrderBucket {
  if (f.cancelled) return "cancelled";
  // NIGHT-BUYINGopenpr-2: an open problem holds the money, so a handed-over order with one is never Done; when the
  // other side reported it and this viewer's side is still missing, the move is theirs.
  if (f.problem) return f.problemAwaitsYou ? "needs_you" : "waiting";
  // F375: the buyer's 24 hours to check it are theirs to use; the order is not Done until they end.
  if (f.done) return f.checkOpen ? "needs_you" : "done";
  if (orderWaitsOnYou(f)) return "needs_you";
  // A day or time is set, the handover has not happened and nothing is asked of the viewer before it: coming up.
  // Otherwise it is on the other person or the clock (a buyer's day to pick, a Helpr to take it, the sale to settle).
  return f.booked && !f.pickedUp && !f.delivered ? "upcoming" : "waiting";
}

/** The order's tracker bar: the shared StepTracker with this order's words and step. */
export function OrderSteps({ facts, refundOpen = false, refundOffered = false }: {
  facts: OrderFacts;
  /** F366 (rest): the buyer's refund request is still being worked out (refundIsOpen); no problem row is needed. */
  refundOpen?: boolean;
  /** Area 05 #5: the seller answered the refund request with a part-refund offer (status "offered"). */
  refundOffered?: boolean;
}) {
  useLanguage();
  const words = orderStepWords(facts);
  const last = words.length - 1;
  // Audit 11-10 F366: an open problem holds the money, so the bar never ends on "Done" (or "Delivered") over it. Once
  // the item changed hands the last step says "Problem reported" and is the current one; before that the bar stays
  // where the facts put it, with the same last word, so no step is claimed that did not happen.
  const handedOver = !!(facts.done || facts.pickedUp || facts.delivered);
  const marked = (!!facts.problem || refundOpen) && handedOver;
  // F366 (rest): a refund still being worked out holds the bar the same way, named for what it is.
  // Area 05 #5: a counter-offer from the seller reads "Refund offered", not "Refund asked".
  // FTU-0837: while the buyer's 24 hours to check it run, the bar's last step says "Checking it", never "Done".
  const checking = !marked && facts.done && !!facts.checkOpen && words[last] === "Done";
  const steps = marked ? [...words.slice(0, last), facts.problem ? "Problem reported" : refundOffered ? "Refund offered" : "Refund asked"] : checking ? [...words.slice(0, last), "Checking it"] : words;
  const at = marked ? last : orderStepAt(facts);
  return (
    <div data-order-steps={facts.handover} data-order-step={at} data-order-problem={facts.problem ? "" : undefined}>
      {/* Area 05 #1: the step words in the member's language (dbuy.step.<English word>). */}
      <StepTracker steps={steps.map((w) => t(`dbuy.step.${w}` as MsgKey))} at={at} />
    </div>
  );
}

/**
 * F366 (rest): a refund request still being worked out (declutter_refund_requests.status): asked, a counter-offer to
 * answer, the item going back, or Louisiana Helpr deciding. "agreed" and "declined" are settled.
 */
export function refundIsOpen(status: string | null | undefined): boolean {
  return status === "open" || status === "offered" || status === "returning" || status === "to_admin";
}
