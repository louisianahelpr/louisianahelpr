/**
 * SHO-258 (review): ONE payouts read for the whole Shop dashboard. Each Done card used to send its own shop_payouts
 * request (up to 100 at once, refetched together on every refresh). The dashboard reads the payout rows for every
 * card that shows a payout line in a single request and hands each card its row. The ["shops", "payouts"] prefix
 * keeps every invalidation (ShopHandoverActions.refresh, ShopOrderCancel) working.
 */
import { useQuery } from "@tanstack/react-query";
import { fetchMyShopPayouts, shopPayoutLineShows, type ShopPayout } from "@/lib/shops/handover";
import type { ShopOrder } from "@/lib/shops/orders";

export function useShopPayoutsByOrder(userId: string | null | undefined, orders: ShopOrder[]): Map<string, ShopPayout> {
  const ids = orders.filter(shopPayoutLineShows).map((o) => o.id);
  const payouts = useQuery({
    queryKey: ["shops", "payouts", userId ?? null, ids],
    queryFn: () => fetchMyShopPayouts(ids),
    enabled: !!userId && ids.length > 0,
  });
  const byOrder = new Map<string, ShopPayout>();
  // Newest first from the server, so the first row per order wins.
  for (const p of payouts.data ?? []) if (!byOrder.has(p.order_id)) byOrder.set(p.order_id, p);
  return byOrder;
}
