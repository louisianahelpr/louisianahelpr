/**
 * One Shops order, as both sides read it (Shops M1): its lines, ready date,
 * note, money and status in plain words. The actions (withdraw for the buyer,
 * accept / decline for the shop) are passed in by the screen. Once the shop
 * accepts, the buyer also sees where to pick up (M1b part 2: the address is
 * private until then, and the server returns nothing earlier).
 * Delivery (20261106180902): a delivered order shows the drop-off address
 * instead, to the buyer always and to the shop once it has accepted (the
 * server returns nothing to the shop earlier or after the handover).
 */
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin } from "lucide-react";
import { parseLocalDate } from "@/lib/dateUtils";
import { buyerPaidCents, formatCents, orderCancelLine, orderStatusLabel, payOrderRest, refundCutoffMs, setupFeeChargedCents, SHOP_SERVICE_FEE_INCLUDED, type ShopOrder } from "@/lib/shops/orders";
import { shopGetsCents } from "@/lib/shops/shopGets";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { fetchOrderPickupAddress, fetchOrderServiceAddress, fetchShopHoursOn } from "@/lib/shops/pickupAddress";
import { fmtTime } from "@/lib/shops/hours";
import { fetchHeldOrderWhere, fetchOrderDeliveryAddress, fetchOrderHelprTask, formatDeliveryAddress, reportHelprNoShow } from "@/lib/shops/delivery";
import { fetchTaskView } from "@/lib/helprTasks/api";
import { fetchHelprNoShowReport } from "@/lib/declutter/noHelpr";
import { fetchHandover } from "@/lib/shops/handoverBatch";
import { toast } from "sonner";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { handoverDay, handoverUntil, isServiceOrder } from "@/lib/shops/handoverWords";
import { addDays } from "@/lib/shops/preorders";
import { shopWords } from "@/lib/shops/shopWords";
import { noShowStatusWords, openNoShowAt } from "@/lib/shops/noShowStatus";
import { ShopOrderMessageButton } from "./ShopTalk";
import { ShopOrderReview } from "./ShopReviews";
import ShopDigitalOrder from "./ShopDigitalOrder";
import ShopOrderRefundLine from "./ShopOrderRefundLine";
import ShopOrderPartRefundLine from "./ShopOrderPartRefundLine";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopOrders";
import { ShopsNotice } from "./shopsUi";

const ShopHelprDelivery = lazy(() => import("./ShopHelprDelivery"));

/** S013: the statuses where the buyer can still cancel, so the card shows the cancel rule. */
const CANCEL_RULE_VISIBLE = new Set(["held", "accepted"]);
/** The order statuses in which the buyer may read the shop's pickup address (shops_order_pickup_address). */
const PICKUP_VISIBLE = new Set(["accepted"]);

function PickupAddress({ orderId, service = false }: { orderId: string; service?: boolean }) {
  const q = useQuery({
    queryKey: ["shops", "order-pickup", orderId],
    queryFn: () => fetchOrderPickupAddress(orderId),
    staleTime: 5 * 60_000,
  });
  const { t } = useLanguage();
  if (q.isLoading) return <p className="text-ds-13 text-muted-foreground">{t("sho.loadingPickup")}</p>;
  if (q.isError) {
    return (
      <p className="text-ds-13">
        {t("sho.pickupFailed")}{" "}
        <InlineTextButton className="underline" onClick={() => void q.refetch()}>{t("sho.tryAgain")}</InlineTextButton>
      </p>
    );
  }
  const a = q.data;
  if (!a) return <p className="text-ds-13 text-muted-foreground">{t("sho.pickupUnavailable")}</p>;
  return (
    <div className="flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-ds-13" data-testid="shop-order-pickup-address">
      <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 [overflow-wrap:anywhere]">
        {/* SHO-353: a service done at the shop never says "Pick up at"; the buyer goes there for the work. */}
        <span className="font-semibold">{service ? t("sho.workDoneAt") : t("sho.pickUpAt")}</span>
        <br />
        {a.line1}
        {a.line2 ? `, ${a.line2}` : ""}
        <br />
        {a.city}, {a.state} {a.postal_code}
      </p>
    </div>
  );
}

/**
 * SHO-274 (Shops audit 12-03): when the shop is open on the ready day, under the pickup address, so the buyer knows
 * whether to come at 7 AM or 8 PM. No hours listed: say so and point at Message (already on the card).
 */
function PickupHours({ shopId, readyDate, orderId }: { shopId: string; readyDate: string; orderId: string }) {
  const weekday = parseLocalDate(readyDate).getDay();
  const q = useQuery({
    queryKey: ["shops", "hours-on", shopId, weekday, orderId],
    queryFn: () => fetchShopHoursOn(shopId, weekday, orderId),
    staleTime: 30 * 60_000,
  });
  const { t } = useLanguage();
  if (!q.data) return null;
  const day = readyDateText(readyDate);
  return (
    <p className="text-ds-13" data-testid="shop-order-pickup-hours">
      {q.data.length === 0
        ? t("sho.hoursNone")
        : t("sho.hoursOpen", { day, hours: q.data.map((h) => t("sho.hoursSpan", { opens: fmtTime(h.opens), closes: fmtTime(h.closes) })).join(", ") })}
    </p>
  );
}

/** H8 (b): the statuses in which the SHOP may read an at-home cleaning's address (shops_order_service_address). SHO-281: never after the handover. */
const SERVICE_VISIBLE_TO_SHOP = new Set(["accepted"]);

function ServiceAddress({ orderId }: { orderId: string }) {
  const q = useQuery({
    queryKey: ["shops", "order-service-address", orderId],
    queryFn: () => fetchOrderServiceAddress(orderId),
    staleTime: 5 * 60_000,
  });
  const { t } = useLanguage();
  if (q.isLoading) return <p className="text-ds-13 text-muted-foreground">{t("sho.loadingWork")}</p>;
  if (q.isError) {
    return (
      <p className="text-ds-13">
        {t("sho.workFailed")}{" "}
        <InlineTextButton className="underline" onClick={() => void q.refetch()}>{t("sho.tryAgain")}</InlineTextButton>
      </p>
    );
  }
  const a = q.data;
  if (!a) return null;
  return (
    <div className="flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-ds-13" data-testid="shop-order-service-address">
      <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 [overflow-wrap:anywhere]">
        <span className="font-semibold">{t("sho.workDoneAt")}</span>
        <br />
        {a.line1}
        <br />
        {a.city}, {a.state} {a.postal_code}
      </p>
    </div>
  );
}

/**
 * SHO-246: on a held order the shop sees the town (and, for its own delivery, the miles) before it says yes; the street
 * stays hidden until accept. Quiet while loading or when it can't be read (the card still works without it).
 */
function HeldOrderWhereLine({ orderId }: { orderId: string }) {
  const q = useQuery({ queryKey: ["shops", "held-order-where", orderId], queryFn: () => fetchHeldOrderWhere(orderId), staleTime: 5 * 60_000 });
  const { t } = useLanguage();
  const w = q.data;
  if (!w) return null;
  return (
    <p className="flex items-start gap-2 text-ds-13" data-testid="shop-order-held-where">
      <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {w.kind === "service" ? t("sho.heldWorkIn", { city: w.city }) : w.miles !== null ? t("sho.heldDeliverToMiles", { city: w.city, miles: w.miles }) : t("sho.heldDeliverTo", { city: w.city })}
      </span>
    </p>
  );
}

function DeliveryAddress({ orderId, side }: { orderId: string; side: "buyer" | "shop" }) {
  const q = useQuery({
    queryKey: ["shops", "order-delivery", orderId],
    queryFn: () => fetchOrderDeliveryAddress(orderId),
    staleTime: 5 * 60_000,
  });
  const { t } = useLanguage();
  if (q.isLoading) return <p className="text-ds-13 text-muted-foreground">{t("sho.loadingDelivery")}</p>;
  if (q.isError) {
    return (
      <p className="text-ds-13">
        {t("sho.deliveryFailed")}{" "}
        <InlineTextButton onClick={() => void q.refetch()} className="underline">{t("sho.tryAgain")}</InlineTextButton>
      </p>
    );
  }
  if (!q.data) return null;
  return (
    <div className="flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-ds-13" data-testid="shop-order-delivery-address">
      <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 [overflow-wrap:anywhere]">
        <span className="font-semibold">{side === "shop" ? t("sho.deliverTo") : t("sho.deliveringTo")}</span>
        <br />
        {formatDeliveryAddress(q.data)}
      </p>
    </div>
  );
}

/**
 * Custom orders (50% deposit, slice 2b): half is charged when the shop accepts, the rest on the ready date to the card
 * saved at checkout. When that card did not take it (balance_failed_at), the buyer pays it here (shop-checkout
 * pay_balance); the shop waits, and the order cannot be handed over until it is paid.
 */
function DepositRest({ order, side }: { order: ShopOrder; side: "buyer" | "shop" }) {
  const [opening, setOpening] = useState(false);
  const { t } = useLanguage();
  const rest = order.balance_cents ?? null;
  if (order.payment_plan !== "deposit_50" || rest === null || rest <= 0) return null;
  if (order.status !== "accepted" && order.status !== "handed_over") return null;
  const paid = !!order.balance_captured_at;
  const owedNow = !paid && !!order.balance_failed_at && order.status === "accepted";
  const pay = async () => {
    setOpening(true);
    try {
      const url = await payOrderRest(order.id);
      await openExternalUrl(url, () => setOpening(false));
    } catch (err) {
      toast.error(shopsErrorMessage(err));
      setOpening(false);
    }
  };
  // S037 (Shops audit 11-12, copy only): the shop read the BUYER's charged amounts (with the service fee and tax), which
  // never added up to its own price. The shop's box says the halves in words; its price is the card's own line.
  if (side === "shop") {
    return (
      <div className="space-y-2 rounded-xl bg-muted/60 p-3 text-ds-13" data-testid="shop-order-deposit">
        <p>
          {t("sho.depShopHalf")}{" "}
          {paid
            ? t("sho.depShopPaid")
            : owedNow
              ? t("sho.depShopOwed")
              : t("sho.depShopLater")}
        </p>
      </div>
    );
  }
  if (side === "buyer" && owedNow) {
    // Area 07 L9 (design audit 11-18): the unpaid rest is the shared warning notice, like a moved preorder date.
    return (
      <div className="space-y-2" data-testid="shop-order-deposit">
        <ShopsNotice tone="warn" title={t("sho.depOwedTitle", { rest: formatCents(rest) })}>
          {t("sho.depOwedBody", { paid: formatCents(order.deposit_cents ?? 0) })}
        </ShopsNotice>
        <Button type="button" className="btn-grad-primary w-full" disabled={opening} onClick={() => void pay()}>
          {opening ? t("sho.opening") : t("sho.payRest", { rest: formatCents(rest) })}
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-xl bg-muted/60 p-3 text-ds-13" data-testid="shop-order-deposit">
      <p>
        {t("sho.depPaidWhen", { paid: formatCents(order.deposit_cents ?? 0) })}{" "}
        {paid
          ? t("sho.depRestPaid", { rest: formatCents(rest) })
          : owedNow
            ? t("sho.depRestOwedBuyer", { rest: formatCents(rest) })
            : t("sho.depRestLaterBuyer", { rest: formatCents(rest) })}
      </p>
      {side === "buyer" && owedNow && (
        <Button type="button" className="btn-grad-primary w-full" disabled={opening} onClick={() => void pay()}>
          {opening ? t("sho.opening") : t("sho.payRest", { rest: formatCents(rest) })}
        </Button>
      )}
    </div>
  );
}

export function readyDateText(iso: string): string {
  return parseLocalDate(iso).toLocaleDateString(undefined, { weekday: "short", month: "long", day: "numeric" });
}

function stampDateText(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { timeZone: "America/Chicago", weekday: "short", month: "long", day: "numeric" });
}

/**
 * Area 07 L1 (design audit 11-18): a finished order shows its final event, not the ready date it once had. Built only
 * from the order's own stamps (handed_over_at, closed_at); an open order keeps its ready date.
 */
export function orderDateLine(order: Pick<ShopOrder, "status" | "ready_date" | "preorder_item_id" | "handed_over_at" | "closed_at"> & Partial<Pick<ShopOrder, "shop_order_lines">>): string {
  if (order.status === "handed_over" && order.handed_over_at) return tr("sho.dateHandedOver", { date: stampDateText(order.handed_over_at) });
  if (order.status !== "held" && order.status !== "accepted" && order.closed_at) return tr("sho.dateClosed", { date: stampDateText(order.closed_at) });
  // SHO-196: a service is done on its day, it is never "ready".
  const service = !!order.shop_order_lines && isServiceOrder({ shop_order_lines: order.shop_order_lines });
  return tr(order.preorder_item_id ? "sho.datePreorder" : service ? "sho.dateService" : "sho.dateReady", { date: readyDateText(order.ready_date) });
}

/** SHO-244: "Fri 3:12 PM" (Louisiana time) for a held order's answer-by time, or null once it has passed. */
function shopAnswerByWhen(acceptBy: string | null | undefined): string | null {
  if (!acceptBy) return null;
  const at = new Date(acceptBy);
  if (!(at.getTime() > Date.now())) return null;
  return at.toLocaleString(undefined, { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" });
}

/**
 * SHO-304 (Shops audit 12-03): the buyer's cancel rule as a date, its own line ("Cancel for a refund until the end of
 * Wed, Dec 3"), from the same Louisiana cutoff the server uses (shop_order_free_cancel_until via refundCutoffMs). A
 * preorder or a cancel that ends at accept keeps orderCancelLine's words. null: no line.
 */
export function cancelDateLine(
  order: Pick<ShopOrder, "status" | "handed_over_at" | "preorder_item_id" | "cancel_policy" | "ready_tap_cancel" | "ready_date">,
  now: Date = new Date(),
  /** SHO-308: the shop's ready tap (shop_handovers.ready_at), which can end the refund time early. */
  readyAt?: string | null,
): string | null {
  if ((order.status !== "held" && order.status !== "accepted") || order.handed_over_at) return null;
  if (order.preorder_item_id || order.cancel_policy === "until_accept") return orderCancelLine(order, now, readyAt);
  const cutoff = refundCutoffMs(order, readyAt);
  if (!Number.isFinite(cutoff)) return orderCancelLine(order, now, readyAt);
  const until = handoverUntil(cutoff);
  if (order.status === "accepted" && now.getTime() >= cutoff) return tr("sho.cancelEnded", { until });
  if (order.cancel_policy === "until_handover") {
    const tap = order.ready_tap_cancel ?? "from_day_before";
    if (tap === "ends_at_tap") return tr("sho.cancelUntilOrReady", { until });
    if (tap === "from_day_before") return tr("sho.cancelUntilReadyDayBefore", { until, day: handoverDay(addDays(order.ready_date.slice(0, 10), -1)) });
  }
  return tr("sho.cancelUntil", { until });
}

/** Area 07 M3: the order's status as a small pill (one style on both sides' cards). */
export function OrderStatusPill({ text }: { text: string }) {
  return (
    <p className="inline-flex max-w-full rounded-full bg-muted px-2.5 py-0.5 text-ds-11 font-semibold text-foreground [overflow-wrap:anywhere]" data-testid="shop-order-status">
      {text}
    </p>
  );
}

export function ShopOrderCard({
  order,
  heading,
  side,
  deadline,
  actions,
  children,
}: {
  order: ShopOrder;
  heading: string;
  side: "buyer" | "shop";
  /** SHO-233: the held order's answer-by line, right under the status pill (the fact that decides everything). */
  deadline?: ReactNode;
  /** SHO-233: Decline / Accept, right after the price line and before Message. */
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const delivered = order.fulfillment === "shop_delivers";
  // Helpr delivery (20261106194913): a Helpr picks up at the shop; if none took it, it became a pickup.
  const byHelpr = order.fulfillment === "helpr_delivers" && !order.helpr_unfilled_at;
  // SHO-254: a finished order Louisiana Helpr closed by paying the shop says so (the handover card's own query key,
  // so one request per card).
  const handover = useQuery({
    queryKey: ["shops", "handover", order.id],
    queryFn: () => fetchHandover(order.id),
    // SHO-269: a paid, accepted order reads it too, for its pill (ShopHandoverActions reads the same key: no extra request).
    // SHO-308: the same read gives the shop's ready tap, which can end the refund time early.
    enabled: (order.status === "handed_over" || (order.status === "accepted" && !!order.captured_at)) && !order.is_digital,
  });
  const readyAt = order.status === "accepted" ? handover.data?.ready_at ?? null : null;
  const missedAt = openNoShowAt(order.status, handover.data);
  // Work done at the buyer's place never needs the shop's private pickup address (shops audit 11-08 #2; the server
  // read, shops_order_pickup_address, refuses it too).
  const atBuyer = order.shop_order_lines.some((l) => l.at_buyer);
  // The shop is paid its items and its own delivery fee (shop_complete_handover, 20261106180902); a Helpr
  // delivery's price is the Helpr's, never the shop's.
  const deliveryCents = order.delivery_cents ?? 0;
  // SHO-228: one rule with Home's to-do (shopGetsCents).
  const shopGets = shopGetsCents(order);
  const { t } = useLanguage();
  if (order.is_digital) return <DigitalOrderCard order={order} heading={heading} side={side} />;
  return (
    <li className="space-y-2 rounded-2xl border border-border bg-card p-4" data-testid="shop-order-card" data-order-id={order.id}>
      {/* Area 07 M3 (design audit 11-18): the status is a pill beside the price, not a grey 11px line under the title. */}
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 font-semibold [overflow-wrap:anywhere]">{heading}</p>
        <p className="shrink-0 text-ds-13 font-semibold">{formatCents(side === "buyer" ? buyerPaidCents(order) : shopGets)}</p>
      </div>
      <OrderStatusPill text={noShowStatusWords(missedAt, side) ?? orderStatusLabel(order, side, handover.data?.confirmed_how, order.status === "accepted" ? handover.data : null)} />
      {missedAt && children}
      {deadline}
      {/* SHO-244: the buyer's held order says by when the shop must answer (it drops after that, nothing charged). */}
      {side === "buyer" && order.status === "held" && shopAnswerByWhen(order.accept_by) && (
        <p className="text-ds-13" data-testid="shop-order-answer-by">{t("sho.shopHasUntil", { when: shopAnswerByWhen(order.accept_by)! })}</p>
      )}
      <p className="text-ds-13">{orderDateLine(order)}</p>
      {/* SHO-304: the refund deadline is a date on its own line, not a rule at the end of the money sentence. */}
      {side === "buyer" && CANCEL_RULE_VISIBLE.has(order.status) && cancelDateLine(order, new Date(), readyAt) && (
        <p className="text-ds-13 text-foreground" data-testid="shop-order-cancel-line">{cancelDateLine(order, new Date(), readyAt)}</p>
      )}
      {/* Area 07 L9: the moved-date note is the shared warning notice (it was bold body text). */}
      {order.preorder_item_id && order.preorder_moved_at && order.status === "accepted" && (
        <div data-testid="shop-preorder-moved">
          <ShopsNotice tone="warn" title={side === "buyer" ? t("sho.movedBuyerTitle") : t("sho.movedShopTitle")}>
            {side === "buyer" ? t("sho.movedBuyerBody") : t("sho.movedShopBody")}
          </ShopsNotice>
        </div>
      )}
      <ul className="text-ds-13 text-muted-foreground">
        {order.shop_order_lines.map((l) => (
          <li key={l.id} className="[overflow-wrap:anywhere]">
            {l.quantity} × {l.title} · {formatCents(l.line_cents)}
          </li>
        ))}
      </ul>
      {order.note && <p className="text-ds-13 whitespace-pre-line [overflow-wrap:anywhere]">{t("sho.note", { note: order.note })}</p>}
      {/* SHO-238: the reason is the shop's own words, so the shop reads "Your reason". */}
      {order.decline_reason && <p className="text-ds-13 [overflow-wrap:anywhere]">{t(side === "shop" ? "sho.yourReason" : "sho.shopReason", { reason: order.decline_reason })}</p>}
      {side === "buyer" && !delivered && !byHelpr && !atBuyer && PICKUP_VISIBLE.has(order.status) && <PickupAddress orderId={order.id} service={isServiceOrder(order)} />}
      {side === "buyer" && !delivered && !byHelpr && !atBuyer && PICKUP_VISIBLE.has(order.status) && order.shop_id && (
        <PickupHours shopId={order.shop_id} readyDate={order.ready_date} orderId={order.id} />
      )}
      {order.shop_order_lines.some((l) => l.at_buyer) && (side === "buyer" || SERVICE_VISIBLE_TO_SHOP.has(order.status)) && (
        <ServiceAddress orderId={order.id} />
      )}
      {side === "shop" && order.status === "held" && (delivered || atBuyer) && <HeldOrderWhereLine orderId={order.id} />}
      {delivered && (side === "buyer" || order.status === "accepted") && <DeliveryAddress orderId={order.id} side={side} />}
      {byHelpr && side === "buyer" && <DeliveryAddress orderId={order.id} side={side} />}
      {/* SHO-261: once the shop accepted, the buyer follows the Helpr here; a finished order keeps the stars and the tip. */}
      {byHelpr && side === "buyer" && (order.status === "accepted" || order.status === "handed_over") && (
        <Suspense fallback={null}>
          <ShopHelprDelivery orderId={order.id} thanksOnly={order.status === "handed_over"} />
        </Suspense>
      )}
      {side === "buyer" ? (
        <p className="text-ds-11 text-muted-foreground">
          {/* S010: no fee name or number (10-25 rule); S036: the one-time setup fee the card carried is its own part. */}
          {t("sho.items", { amount: formatCents(order.items_cents) })}
          {delivered ? t("sho.plusDelivery", { amount: deliveryCents > 0 ? formatCents(deliveryCents) : t("sho.free") }) : ""}
          {byHelpr ? t("sho.plusHelprDelivery", { amount: formatCents(deliveryCents) }) : ""}
          {/* SHO-291: no Helpr took it, so the delivery price (still in the total above) is coming back. */}
          {order.fulfillment === "helpr_delivers" && order.helpr_unfilled_at && deliveryCents > 0
            ? t("sho.plusHelprRefunded", { amount: formatCents(deliveryCents) }) : ""}
          {order.tax_cents > 0 ? t("sho.plusTax", { amount: formatCents(order.tax_cents) }) : ""}
          {setupFeeChargedCents(order) > 0 ? t("sho.plusSetupFee", { amount: formatCents(setupFeeChargedCents(order)) }) : ""}.
          {` ${shopWords(SHOP_SERVICE_FEE_INCLUDED)}`}
          {/* SHO-304: the cancel rule is its own dated line under the date (cancelDateLine). */}
        </p>
      ) : (
        // S037 (Shops audit 11-12, copy only): "You get the item price in full" promised an amount that a card-cost debt
        // or the first-payout setup fee can lower. The line says the shop's own price; what is paid out (the payout's
        // own numbers, owner 11-11 F360b) needs the payout read on this card (money lane).
        <p className="text-ds-11 text-muted-foreground" data-testid="shop-order-your-price">
          {delivered && deliveryCents > 0
            ? t("sho.priceWithDelivery", { amount: formatCents(shopGets) })
            : delivered
              ? t("sho.priceYouDeliver", { amount: formatCents(shopGets) })
              : byHelpr
                ? t("sho.priceHelpr", { amount: formatCents(shopGets) })
                : t("sho.price", { amount: formatCents(shopGets) })}
        </p>
      )}
      {/* SHO-295: what came back and whether it went through (nothing for an order with no refund). */}
      <ShopOrderRefundLine order={order} side={side} />
      <ShopOrderPartRefundLine order={order} side={side} />
      {actions}
      {side === "shop" && byHelpr && order.status === "accepted" && !order.handed_over_at && <HelprPickup orderId={order.id} />}
      <DepositRest order={order} side={side} />
      {/* SHO-285 (Shops audit 12-03): the stage's own step (Mark ready, Handed over, I got it) and the shop's payout
          line come right after the order's money, above Message and the review. SELL-06: a no-show report to answer leads. */}
      {!missedAt && children}
      {/* Q1947: the chat with the other side (none once the buyer deleted their account). Shops H9: one review each after the handover. SHO-436: one row. */}
      <div className="flex flex-wrap items-start gap-2 empty:hidden">
        {order.buyer_id && <ShopOrderMessageButton orderId={order.id} side={side} />}
        <ShopOrderReview orderId={order.id} handedOver={!!order.handed_over_at} />
      </div>
    </li>
  );
}

/**
 * A digital download's card (20261108185110): no ready date, pickup, delivery or handover taps, and no cancel (a
 * download can only be refunded through a problem report an admin decides). The chat and the review stay.
 */
function DigitalOrderCard({ order, heading, side }: { order: ShopOrder; heading: string; side: "buyer" | "shop" }) {
  const { t } = useLanguage();
  return (
    <li className="space-y-2 rounded-2xl border border-border bg-card p-4" data-testid="shop-order-card" data-order-id={order.id}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 font-semibold [overflow-wrap:anywhere]">{heading}</p>
        <p className="shrink-0 text-ds-13 font-semibold">{formatCents(side === "buyer" ? buyerPaidCents(order) : order.items_cents)}</p>
      </div>
      <OrderStatusPill text={orderStatusLabel(order, side)} />
      <ul className="text-ds-13 text-muted-foreground">
        {order.shop_order_lines.map((l) => (
          <li key={l.id} className="[overflow-wrap:anywhere]">{t("sho.downloadLine", { title: l.title, amount: formatCents(l.line_cents) })}</li>
        ))}
      </ul>
      <ShopDigitalOrder order={order} side={side} />
      <ShopOrderPartRefundLine order={order} side={side} />
      <div className="flex flex-wrap items-start gap-2 empty:hidden">
        {order.buyer_id ? <ShopOrderMessageButton orderId={order.id} side={side} /> : null}
        <ShopOrderReview handedOver={!!order.handed_over_at} orderId={order.id} />
      </div>
    </li>
  );
}

/** The server's "didn't come" opens 15 minutes after the booked pickup time (shop_report_helpr_no_show: too_early). */
const NO_SHOW_AFTER_MS = 15 * 60_000;
const pickupWhen = (iso: string) =>
  new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * The shop's view of the Helpr pickup (lead 11-07): who is booked and when (shops_order_helpr_task, 20261107164311,
 * then helpr_task_view as the task's pickup contact), and the "didn't come" button only from 15 minutes after the
 * booked time, while it is still booked, not handed over and no problem holds the order. Before that the server
 * answered too_early to a button that showed all along.
 */
function HelprPickup({ orderId }: { orderId: string }) {
  const task = useQuery({ queryKey: ["shops", "order-helpr-task", orderId], queryFn: () => fetchOrderHelprTask(orderId) });
  const taskId = task.data ?? null;
  const view = useQuery({
    queryKey: ["helpr-tasks", "view", taskId],
    queryFn: () => fetchTaskView(taskId as string),
    enabled: !!taskId,
    meta: { persist: false },
  });
  const report = useQuery({
    queryKey: ["helpr-tasks", "no-show", taskId],
    queryFn: () => fetchHelprNoShowReport(taskId as string),
    enabled: !!taskId,
    meta: { persist: false },
  });
  const slot = view.data?.status === "accepted" ? view.data.pickup_slot_start : null;
  const opensAt = slot ? new Date(slot).getTime() + NO_SHOW_AFTER_MS : null;
  // The button appears on its own when the time comes, without a reload.
  const [now, setNow] = useState(() => Date.now());
  const { t } = useLanguage();
  useEffect(() => {
    if (opensAt === null || opensAt <= now) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(opensAt - now + 500, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [opensAt, now]);
  if (task.isError || view.isError) {
    return (
      <p className="text-ds-13">
        {t("sho.helprTimeFailed")}{" "}
        <InlineTextButton className="underline" onClick={() => { void task.refetch(); if (taskId) void view.refetch(); }}>{t("sho.tryAgain")}</InlineTextButton>
      </p>
    );
  }
  const v = view.data;
  if (!taskId || !v) return null;
  // SHO-279: once the shop reported the Helpr, the card says where it stands (not the link again).
  if (report.data) {
    const who = v.helpr_first_name ?? t("sho.yourHelpr");
    return (
      <p role="status" className="text-ds-13" data-testid="shop-helpr-no-show-told">
        {report.data.answered_at
          ? t("sho.nh.answered", { who })
          : report.data.settled_at
            ? t("sho.nh.noAnswer", { who })
            : t("sho.nh.told", { who, when: pickupWhen(report.data.answer_by) })}
      </p>
    );
  }
  if (v.status === "open") return <p className="text-ds-13" data-testid="shop-helpr-pickup">{t("sho.noHelprYet")}</p>;
  if (!slot) return null;
  const canReport = opensAt !== null && now >= opensAt && !v.problem_open && !v.handed_over_at;
  return (
    <>
      <p className="text-ds-13" data-testid="shop-helpr-pickup">{t("sho.helprPicksUp", { name: v.helpr_first_name ?? t("sho.yourHelpr"), when: pickupWhen(slot) })}</p>
      {canReport && <HelprNoShowButton orderId={orderId} taskId={taskId} />}
    </>
  );
}

/**
 * The shop says the booked Helpr didn't come (shop_report_helpr_no_show, 20261106211136). Shown by HelprPickup from
 * 15 minutes after the booked pickup time; the server still checks the time and the booking and answers in words.
 * Two taps: the first asks, the second sends.
 */
function HelprNoShowButton({ orderId, taskId }: { orderId: string; taskId: string }) {
  const [asking, setAsking] = useState(false);
  const { t } = useLanguage();
  const qc = useQueryClient();
  const report = useMutation({
    mutationFn: () => reportHelprNoShow(orderId),
    onSuccess: () => {
      setAsking(false);
      toast(t("sho.noShowSent"));
      // SHO-279: the card re-reads the task and the report, so the link goes and where it stands shows.
      void qc.invalidateQueries({ queryKey: ["helpr-tasks", "view", taskId] });
      void qc.invalidateQueries({ queryKey: ["helpr-tasks", "no-show", taskId] });
      void qc.invalidateQueries({ queryKey: ["shops", "order-helpr-task", orderId] });
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  if (!asking) {
    return (
      <InlineTextButton onClick={() => setAsking(true)} data-testid="shop-helpr-no-show">
        {t("sho.helprDidntCome")}
      </InlineTextButton>
    );
  }
  return (
    <div className="space-y-2 rounded-xl bg-muted/60 p-3" role="group" aria-label={t("sho.helprDidntCome")}>
      <p className="text-ds-13">{t("sho.noShowAsk")}</p>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" disabled={report.isPending} onClick={() => report.mutate()}>
          {report.isPending ? t("sho.sending") : t("sho.yesTellThem")}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={report.isPending} onClick={() => setAsking(false)}>
          {t("sho.notNow")}
        </Button>
      </div>
    </div>
  );
}
