/**
 * SSH-22 (Shops audit 12-27): an order card's title. The buyer's card is headed by the shop's name, and it opens the shop,
 * so a buyer turned down for one day doesn't have to hunt for it. The shop's own card keeps the buyer's name as text.
 */
import { Link } from "react-router-dom";
import type { ShopOrder } from "@/lib/shops/orders";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopOrders";

export default function ShopOrderHeading({ order, side, heading }: { order: Pick<ShopOrder, "shop_id" | "shops">; side: "buyer" | "shop"; heading: string }) {
  // No name back means the shop is closed, hidden or gone (fetchMyOrders): nothing to open.
  const to = side === "buyer" && order.shop_id && order.shops?.name ? `/shops/${order.shop_id}` : null;
  return (
    <p className="min-w-0 font-semibold [overflow-wrap:anywhere]">
      {to ? <Link to={to} className="underline underline-offset-2" data-testid="shop-order-shop-link">{heading}</Link> : heading}
    </p>
  );
}

/** Declined, not answered in time, or a day that filled up: the buyer can ask for another day. */
const ASK_AGAIN = new Set(["no_answer", "day_full"]);
export function PickAnotherDay({ order }: { order: Pick<ShopOrder, "shop_id" | "shops" | "status" | "close_reason" | "is_digital"> }) {
  const { t } = useLanguage();
  if (order.is_digital || !order.shop_id || !order.shops?.name) return null;
  if (order.status !== "declined" && !(order.status === "expired" && ASK_AGAIN.has(order.close_reason ?? ""))) return null;
  return (
    <Link to={`/shops/${order.shop_id}`} className="inline-flex min-h-11 items-center text-ds-13 font-semibold underline underline-offset-2" data-testid="shop-order-another-day">
      {t("sho.pickAnotherDay")}
    </Link>
  );
}
