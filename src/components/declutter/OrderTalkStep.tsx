/**
 * A3-27 (audit 11-01): the Declutter order chat had no step line, while the job chat's DealCard has one. The top of the
 * chat now shows the SAME next-step value the order card shows, from the same reads (same query keys, so an open card
 * costs nothing more), and the card's one button, which opens that order's card (?order=, BUY-30's link) where the
 * step is done. Loaded only when the chat opens (DeclutterOrderTalk lazy-loads it), so Messages' chunk does not grow.
 *
 * - Buyer: useBuyingTracker's view (buyerNextStep and buyerNextAction, BuyingOrders.tsx).
 * - Seller: the card's own words (standing / deliveryStanding, DeclutterPorchHandover.tsx) for a pickup, porch, meetup
 *   or seller-delivery sale. A Helpr delivery's line lives in its delivery panel, so none is drawn here.
 * Guard: src/components/declutter/declutterNextStepLows.test.tsx.
 */
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { NextStep, type NextStepValue } from "@/components/ui/NextStep";
import { fetchMyCart } from "@/lib/declutter/api";
import { fetchMyBookings } from "@/lib/declutter/handover";
import { fetchSellerDeliveryBooking } from "@/lib/declutter/sellerDelivery";
import { useBuyingTracker } from "./BuyingOrders";
import { deliveryStanding, sellerMissedStep, sellerPickupStep, standing, useMyHandover } from "./DeclutterPorchHandover";
import { porchPhotoDay } from "./DeclutterPorchDay";
import { problemOnHold } from "./DeclutterProblemOpen";
import { orderStepAt, type OrderFacts } from "./OrderSteps";
import { paidOrdersFromCart } from "./paidOrders";
import { useOpenProblems } from "./useOpenProblems";
import { useOrderOtherPerson } from "./useOrderOtherPerson";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { chatTimeWords, fetchOrderPickupTimes, orderPickupTimesKey } from "@/lib/declutter/orderPickupTimes";

type Side = "buyer" | "seller";

/** The order card this chat is about: Buying or Selling, opened at the order (useLinkedOrder). */
function orderCardHref(orderId: string, side: Side): string {
  return `/declutter?tab=${side === "buyer" ? "buying" : "selling"}&order=${orderId}`;
}

function BuyerStep({ orderId }: { orderId: string }) {
  const view = useBuyingTracker().views.get(orderId);
  if (!view) return null;
  // FTU-0812: no button on the buyer's line either. It printed the rule's English action name and only opened the card,
  // the same as the chat's own "See the order" link right under it; the step is done on the card that link opens.
  return <StepLine orderId={orderId} side="buyer" step={view.next} action={null} />;
}

function SellerStep({ orderId }: { orderId: string }) {
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart });
  const order = paidOrdersFromCart(cart.data ?? []).find((o) => o.orderId === orderId && o.side === "seller") ?? null;
  const pickup = order?.handover === "porch" || order?.handover === "pickup_home" || order?.handover === "meetup";
  const delivers = order?.handover === "seller_delivery";
  const problems = useOpenProblems(order ? [orderId] : [], !!order);
  const bookings = useQuery({ queryKey: ["declutter", "bookings", orderId], queryFn: () => fetchMyBookings([orderId]), enabled: pickup });
  // An ended chat's order (refunded, cancelled) has no handover to read: asked anyway, it answered 404 on every open.
  const handover = useMyHandover(orderId, !!order);
  const sd = useQuery({ queryKey: ["declutter", "seller-delivery-booking", orderId], queryFn: () => fetchSellerDeliveryBooking(orderId), enabled: delivers });
  // The card's own words (lead 11-01): the chosen pickup time / "by" deadline and the buyer's name, the same reads
  // and keys DeclutterPorchHandover uses, so the chat never disagrees with the card.
  const times = useQuery({ queryKey: orderPickupTimesKey([orderId]), queryFn: () => fetchOrderPickupTimes([orderId]), enabled: pickup });
  const { user } = useCurrentUser();
  const other = useOrderOtherPerson(orderId, user?.id ?? "", "seller");
  if (!order || (!pickup && !delivers)) return null;
  const free = order.lines.reduce((sum, l) => sum + l.price_cents, 0) === 0;
  const done = order.status === "handed_over";
  let step: NextStepValue | null = null;
  if (problems.has(orderId) && !done) step = { who: "info", text: problemOnHold() };
  else if (pickup && bookings.data && handover.data !== undefined) {
    const b = bookings.data.find((x) => x.order_id === orderId) ?? null;
    const kind = order.handover as "porch" | "pickup_home" | "meetup";
    const facts: OrderFacts = {
      handover: kind, side: "seller", free, booked: !!b?.slot_start,
      out: !!handover.data?.set_out_at,
      // DEC-165: the seller's Picked up / Handed over counts, photo or not (door pickup, meetup).
      pickedUp: !!(handover.data?.picked_up_at || handover.data?.confirmed_at || (kind !== "porch" && handover.data?.seller_confirmed_at)),
      done: done || handover.data?.status === "handed_over",
    };
    const at = orderStepAt(facts);
    const base = standing(kind, "seller", at, b?.pickup_day ?? null, free,
      { ...chatTimeWords(times.data?.[0], kind, b), buyer: other.first, photoDay: kind === "porch" && b ? porchPhotoDay(b) : null });
    // DEC-180: the card's own late-pickup line (answer the report by / the time passed), never the stale "have it ready".
    step = sellerPickupStep(base, handover.data, { slot_start: b?.slot_start ?? null, pickup_day: b?.pickup_day ?? null },
      { side: "seller", handover: kind, at, done: !!facts.done || at === 3 });
    // DEC-179: the card's own note that the seller reported the buyer missed the pickup.
    if (at === 0) step = sellerMissedStep(step, b?.buyer_missed_at, b?.slot_start ?? null, other.first);
  } else if (delivers && sd.data) {
    const facts: OrderFacts = {
      handover: "seller_delivery", side: "seller", free,
      booked: sd.data.status === "booked" && !!sd.data.slot_start,
      delivered: !!sd.data.delivered_at,
      done: sd.data.order_status === "handed_over",
    };
    // A3-71: late / reported, as the card reads them.
    const late = facts.booked && !facts.delivered && !!sd.data.not_delivered_from && Date.now() >= Date.parse(sd.data.not_delivered_from);
    const reportedBy = !facts.done && !facts.delivered ? (handover.data?.no_show_answer_by ?? null) : null;
    step = deliveryStanding("seller", orderStepAt(facts), free, late, reportedBy);
  }
  if (!step) return null;
  // Area 08 H4 (design audit 11-18): no button here. The chat's own "See the order" link sits right under this line,
  // so a "See the order" button said the same words twice; the seller's step is done on the card that link opens.
  return <StepLine orderId={orderId} side="seller" step={step} action={null} />;
}

function StepLine({ orderId, side, step, action }: { orderId: string; side: Side; step: NextStepValue; action: string | null }) {
  const navigate = useNavigate();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2" data-order-talk-step={step.who}>
      <NextStep value={step} className="!text-ds-14 min-w-0" />
      {action && (
        <Button type="button" variant="outline" size="sm" className="rounded-full shrink-0" onClick={() => navigate(orderCardHref(orderId, side))}>
          {action}
        </Button>
      )}
    </div>
  );
}

export default function OrderTalkStep({ orderId, side }: { orderId: string; side: Side }) {
  return side === "buyer" ? <BuyerStep orderId={orderId} /> : <SellerStep orderId={orderId} />;
}
