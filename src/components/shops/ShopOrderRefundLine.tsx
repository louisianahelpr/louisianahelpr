/**
 * SHO-295 (deep audit 12-03): a refunded or cancelled Shops order said only what was paid. This line says what came
 * back and whether it went through (the order's shop_refunds row, read with the order: ORDER_COLUMNS).
 *   Buyer: sent (with the date), on its way, or taking longer than usual (failed and retrying, or held for a person).
 *   Shop:  not paid out (the buyer got it back once it went through, is refunded before), and the card cost that comes out of its next payout when the shop carries it.
 * Nothing shows for an order with no refund row or a refund of nothing.
 */
import { formatCents, type ShopOrder, type ShopOrderRefund } from "@/lib/shops/orders";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopOrders";

/** The order's one app refund: PostgREST answers a one-to-one embed as an object, an older read as an array. */
export function orderRefund(order: Pick<ShopOrder, "shop_refunds">): ShopOrderRefund | null {
  const r = order.shop_refunds;
  if (!r) return null;
  return Array.isArray(r) ? r[0] ?? null : r;
}

export default function ShopOrderRefundLine({ order, side }: { order: ShopOrder; side: "buyer" | "shop" }) {
  const { t, lang } = useLanguage();
  const r = orderRefund(order);
  if (!r || r.refund_cents <= 0) return null;
  const amount = formatCents(r.refund_cents);
  let words: string;
  if (side === "shop") {
    // Paid out already (a refund after the handover) is the payout screen's to explain, not this line's.
    if (order.handed_over_at) return null;
    words = r.fee_policy === "full_shop_pays_fee" && r.card_fee_cents > 0
      ? t("sho.refund.shopFee", { fee: formatCents(r.card_fee_cents) })
      : r.status === "succeeded" || r.status === "settled_by_hand"
        ? t("sho.refund.shopNotPaid", { amount })
        // Q2-02 review: pending, failed or held for review: the buyer hasn't "got" it back yet.
        : t("sho.refund.shopRefunding", { amount });
  } else if ((r.status === "succeeded" || r.status === "settled_by_hand") && r.executed_at) {
    const date = new Date(r.executed_at).toLocaleDateString(lang === "es" ? "es-US" : "en-US", {
      month: "short", day: "numeric", timeZone: "America/Chicago",
    });
    words = t("sho.refund.sent", { amount, date });
  } else if (r.status === "failed" || r.status === "held_for_review") {
    words = t("sho.refund.late", { amount });
  } else {
    words = t("sho.refund.sending", { amount });
  }
  return (
    <p className="text-ds-13" data-testid="shop-order-refund-line" data-refund-status={r.status}>
      {words}
    </p>
  );
}
