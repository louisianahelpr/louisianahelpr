import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { loadModule, untilReload } from "@/lib/loadModule";
import { WhatNextSheet, type WhatNextStep } from "@/components/whatNext/WhatNextSheet";
import { fetchMyCart, type CartLine } from "@/lib/declutter/api";
import { formatPrice } from "@/lib/declutter/distance";
import { fetchMyBookings } from "@/lib/declutter/handover";
import { usePaySettling } from "./DeclutterPaySettling";
import { t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enBoughtWhatNext";
import { useMyPaidCents } from "./useMyPaidCents";
import { fetchReferralBonusPending } from "@/lib/declutter/referralBonusPending";
import { orderClock } from "@/lib/declutter/timeLeft";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The one order a ?paid=1 return is about, or null when that is not certain. The checkout return names the order
 * (?order=<id>, B48 live check 2026-10-29: with two paid orders the sheet never opened), so its lines are the order's.
 * A return without one (a page opened before that change) keeps the old rule: exactly ONE paid order of this buyer
 * still in its handover, else no sheet rather than a guess (truth rule).
 */
export function justPaidOrder(lines: CartLine[], orderId: string | null = null): CartLine[] | null {
  const mine = lines.filter((l) => l.my_side === "buyer" && l.status === "paid" && l.order_id && l.order_status === "paid");
  if (orderId && UUID.test(orderId)) {
    const named = mine.filter((l) => l.order_id === orderId);
    return named.length ? named : null;
  }
  const ids = [...new Set(mine.map((l) => l.order_id))];
  return ids.length === 1 ? mine : null;
}

/**
 * FTUD-14: the other sellers' checkouts still waiting in the buyer's cart after one is paid. Each seller is its own
 * payment with its own hold, and the hold runs out while the buyer reads "You bought X". One entry per other seller with
 * a priced line still in the cart (free claims and trades are not payments), soonest pay-by first.
 */
export interface WaitingCheckout {
  sellerId: string;
  itemTitle: string;
  sellerName: string | null;
  count: number;
  payBy: string;
}
export function otherCheckoutsWaiting(lines: CartLine[], paidSellerId: string | null): WaitingCheckout[] {
  const bySeller = new Map<string, CartLine[]>();
  for (const l of lines) {
    if (l.my_side !== "buyer" || l.status !== "in_cart" || l.price_cents <= 0 || l.source === "swap" || !l.seller_id) continue;
    if (paidSellerId && l.seller_id === paidSellerId) continue;
    bySeller.set(l.seller_id, [...(bySeller.get(l.seller_id) ?? []), l]);
  }
  return [...bySeller.entries()].map(([sellerId, ls]) => ({
    sellerId,
    itemTitle: ls[0].item_title,
    sellerName: ls.find((l) => l.seller_name)?.seller_name ?? null,
    count: ls.length,
    payBy: ls.map((l) => l.pay_until ?? l.checkout_by).sort()[0],
  })).sort((a, b) => a.payBy.localeCompare(b.payBy));
}

/** FTUD-14: "1 more checkout waiting: Lamp from Ann S., held until 3:45 PM." Null with none waiting. */
export function waitingCheckoutWords(waiting: WaitingCheckout[]): string | null {
  const first = waiting[0];
  if (!first) return null;
  const item = first.count > 1 ? t("dbuy.wn.waitItems", { item: first.itemTitle, n: first.count - 1 }) : first.itemTitle;
  const what = first.sellerName ? t("dbuy.wn.waitFrom", { item, name: first.sellerName }) : item;
  return waiting.length === 1
    ? t("dbuy.wn.waitOne", { what, time: orderClock(first.payBy) })
    : t("dbuy.wn.waitMany", { n: waiting.length, what, time: orderClock(first.payBy) });
}

/**
 * The steps between paying and "You tap I got it", for the order's handover. `booked`: the pickup day or time is
 * booked (declutter_bookings.slot_start). Seller delivery's time lives in its own booking (declutter_seller_deliveries),
 * picked AT checkout: audit 1030 DB-7, the sheet said "Pick a delivery time · Now" while the card said it was booked.
 * FTU-1151 / FTU-0783 (fix queue 12-03 Q3-48): every word in the member's language, and a door or porch pickup's first
 * step says where the address is (the item page promised "Exact address after you pay").
 */
export function buyerSteps(handover: CartLine["handover"], booked: boolean): WhatNextStep[] {
  const book = (label: MsgKey, detail: MsgKey): WhatNextStep => ({ key: "book", label: t(label), detail: t(detail), state: "now" });
  const go = (label: MsgKey, detail: MsgKey, now: boolean): WhatNextStep => ({ key: "go", label: t(label), detail: t(detail), state: now ? "now" : "later" });
  const withAddress = (steps: WhatNextStep[]): WhatNextStep[] =>
    steps.map((s, i) => (i === 0 ? { ...s, detail: `${s.detail}. ${t("dbuy.wn.address")}` } : s));
  switch (handover) {
    case "delivery":
      return [go("dbuy.wn.dGo", "dbuy.wn.dGoDetail", true)];
    case "ship":
      // B134: a shipped order was booked by "Book a pickup time" (it fell to the default). Ship-by is the 3rd business
      // day (declutter_ship_by, 20261102023246); the tracking number shows on the order in Buying.
      return [go("dbuy.wn.shipGo", "dbuy.wn.shipGoDetail", true)];
    case "seller_delivery":
      return booked
        ? [go("dbuy.wn.sdGo", "dbuy.wn.sdGoDetail", true)]
        : [book("dbuy.wn.sdBook", "dbuy.wn.sdBookDetail"), go("dbuy.wn.sdGo", "dbuy.wn.sdGoDetail", false)];
    case "porch":
      return withAddress(booked
        ? [go("dbuy.wn.porchGo", "dbuy.wn.porchGoBooked", true)]
        : [book("dbuy.wn.porchBook", "dbuy.wn.porchBookDetail"), go("dbuy.wn.porchGo", "dbuy.wn.porchGoDetail", false)]);
    case "meetup":
      return booked
        ? [go("dbuy.wn.meetGo", "dbuy.wn.meetGoDetail", true)]
        : [book("dbuy.wn.meetBook", "dbuy.wn.meetBookDetail"), go("dbuy.wn.meetGo", "dbuy.wn.meetGoDetail", false)];
    default:
      return withAddress(booked
        ? [go("dbuy.wn.doorGo", "dbuy.wn.doorGoDetail", true)]
        : [book("dbuy.wn.doorBook", "dbuy.wn.doorBookDetail"), go("dbuy.wn.doorGo", "dbuy.wn.doorGoDetail", false)]);
  }
}

/**
 * Board 82, "What next" after buying, on the shared WhatNextSheet, opened on the Buying tab
 * when the checkout returns (?paid=1). The amount is what the card was charged (useMyPaidCents); the
 * steps follow the order's handover (pickup at home, porch, Helpr delivery, or shipping).
 */
export function BoughtWhatNext() {
  useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const paid = params.get("paid") === "1";
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: paid });
  // B-1: never from the saved cache or before the payment settles (it named an older order); when the checkout just
  // paid is known, only its seller's lines.
  const settling = usePaySettling();
  const [since] = useState(() => Date.now());
  const fresh = !!cart.data && cart.dataUpdatedAt >= since && !settling.settling;
  const lines = fresh ? cart.data.filter((l) => settling.sellerId === null || l.seller_id === settling.sellerId) : null;
  const order = paid && lines ? justPaidOrder(lines, params.get("order")) : null;
  // A1-B2: "You paid" is the card charge (the sale plus a first purchase's setup fee), never the sale's total_cents.
  const orderId = order?.[0]?.order_id ?? null;
  const paidCents = useMyPaidCents(orderId ? [orderId] : [], !!orderId);
  // The same key as the Buying card's booking read, so the card behind the sheet reads nothing again.
  const booking = useQuery({ queryKey: ["declutter", "bookings", orderId ?? ""], queryFn: () => fetchMyBookings([orderId as string]), enabled: !!orderId });
  // DB-7: a seller delivery's own booking, the key the Buying card's panel reads (its module loads only for one).
  const sellerDelivery = order?.[0]?.handover === "seller_delivery";
  const sdBooking = useQuery({
    queryKey: ["declutter", "seller-delivery-booking", orderId ?? ""],
    queryFn: () => loadModule(() => import("@/lib/declutter/sellerDelivery")).then((m) => (m ? m.fetchSellerDeliveryBooking(orderId as string) : untilReload())),
    enabled: !!orderId && sellerDelivery,
  });
  const paidTotal = orderId ? paidCents?.get(orderId) ?? null : null;
  // FTUD-364: a buyer who joined with a friend's code and has not had their $5 yet learns this purchase counts.
  const referral = useQuery({
    queryKey: ["referral-bonus-pending"],
    queryFn: fetchReferralBonusPending,
    enabled: !!orderId && !!paidTotal,
    staleTime: 60_000,
  });
  // Wait for the booking answer; a failed read counts as not booked (a just-paid order has no day or time yet).
  if (!order || booking.isLoading || (sellerDelivery && sdBooking.isLoading)) return null;
  const close = () => { params.delete("paid"); params.delete("order"); navigate({ pathname: location.pathname, search: params.toString() }, { replace: true }); };
  // FTUD-14: another seller's checkout still waiting: say so, with a "Pay for it now" that closes the sheet onto that card.
  const waiting = otherCheckoutsWaiting(cart.data ?? [], order[0].seller_id);
  const waitingWords = waitingCheckoutWords(waiting);
  const payNext = () => {
    const sellerId = waiting[0]?.sellerId;
    close();
    if (sellerId) window.setTimeout(() => document.querySelector(`[data-checkout-seller="${sellerId}"][data-checkout-kind="paid"]`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
  };
  const first = order[0];
  const total = orderId ? paidCents?.get(orderId) ?? null : null;
  // Audit 1028 D1-3: the buyer's real next step comes first ("Pick a pickup day", "Book a time to meet"), never
  // "Pick it up · Now" before a day or time is booked.
  const handoverSteps = buyerSteps(first.handover, sellerDelivery
    ? sdBooking.data?.status === "booked" && !!sdBooking.data.slot_start
    : !!booking.data?.some((b) => b.order_id === orderId && b.slot_start));
  // FTU-1151: "You paid $X" keeps the amount in its accent; the words around it come from the member's language.
  const [before, after = ""] = t("dbuy.wn.lead", { amount: "\u0000" }).split("\u0000");
  return (
    <WhatNextSheet
      open
      onClose={close}
      title={order.length === 1 ? t("dbuy.wn.titleOne", { item: first.item_title }) : t("dbuy.wn.titleMany", { n: order.length })}
      lead={total ? <>{before}<span className="font-semibold tabular-nums text-[hsl(var(--accent-ink))]">{formatPrice(total)}</span>{after}</> : t("dbuy.wn.leadFree")}
      steps={[
        { key: "paid", label: t("dbuy.wn.paid"), detail: t("dbuy.wn.today"), state: "done" },
        ...handoverSteps,
        // FTU-1151 / FTU-0783: the 24 hours to check it, and words that are not the order's own "I got it" button.
        { key: "got", label: t("dbuy.wn.gotLabel"), detail: t("dbuy.wn.gotDetail"), state: "later" },
      ]}
      // FTU-1151: "Got it" read like the order's "I got it"; this button only closes the sheet onto the order.
      // FTUD-14: with another checkout waiting, paying it is the next thing to do; "See my order" moves to the second button.
      primary={waitingWords ? { label: t("dbuy.wn.payNext"), onClick: payNext } : { label: t("dbuy.wn.seeOrder"), acknowledge: true }}
      secondary={waitingWords ? { label: t("dbuy.wn.seeOrder"), onClick: close } : undefined}
    >
      {waitingWords && <p className="rounded-2xl border border-border bg-muted/40 p-3 text-ds-14 font-semibold text-foreground" data-bought-more-waiting="">{waitingWords}</p>}
      {/* FTUD-364: free items never count toward the bonus, so a $0 order (no total) never shows it. */}
      {total && referral.data === true ? (
        <p data-wn-referral="" className="font-sans text-ds-13 leading-snug" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {t("dbuy.wn.referral")}
        </p>
      ) : null}
    </WhatNextSheet>
  );
}
