/**
 * SHO-273 (owner, 2026-12-22): "Mark ready" shows once an order is accepted, and the shop reads what the tap does to the
 * buyer's free cancel before tapping it. The dates are the server's own rule (refundCutoffMs mirrors
 * shop_order_free_cancel_until), so the line never says more than the tap does.
 */
import "@/lib/i18n/enShopOrders";
import { refundCutoffMs, type ShopOrder } from "@/lib/shops/orders";
import { handoverUntil } from "@/lib/shops/handoverWords";
import { t } from "@/lib/i18n/language";

export function readyTapLine(
  order: Pick<ShopOrder, "cancel_policy" | "ready_date" | "ready_tap_cancel" | "preorder_item_id">,
  nowMs: number = Date.now(),
): string {
  // A preorder can be cancelled until it is marked ready, whatever its date (BuyerCancelPreorder).
  if (order.preorder_item_id) return t("sho.ho.readyEndsCancel");
  if (order.cancel_policy !== "until_handover") return t("sho.ho.readyTells");
  const after = refundCutoffMs(order, new Date(nowMs).toISOString());
  if (after > nowMs) return t("sho.ho.readyKeepsCancel", { until: handoverUntil(after) });
  return refundCutoffMs(order) > nowMs ? t("sho.ho.readyEndsCancel") : t("sho.ho.readyTells");
}
