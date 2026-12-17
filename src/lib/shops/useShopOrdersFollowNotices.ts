/**
 * SHO-278 (Shops audit 12-03): the other side's tap ("Handed over", "Mark ready", "I got it", a problem report) rings
 * the bell, but the open order list kept its old state until a refocus after the 60 s staleTime. A new Shops notice
 * for this member (its link starts with /shops) now reads the orders, handovers and payouts again, on the one shared
 * per-user realtime channel (src/lib/userRealtimeBus.ts).
 */
import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { subscribeUserRealtime, type UserRealtimePayload } from "@/lib/userRealtimeBus";

const SHOP_KEYS = [["shops", "my-orders"], ["shops", "shop-orders"], ["shops", "handover"], ["shops", "payouts"]] as const;

export function refreshShopOrdersOnNotice(qc: QueryClient, payload: Pick<UserRealtimePayload, "new">): void {
  const link = (payload.new as { link?: unknown } | null)?.link;
  if (typeof link !== "string" || !link.startsWith("/shops")) return;
  for (const queryKey of SHOP_KEYS) void qc.invalidateQueries({ queryKey: [...queryKey] });
}

export function useShopOrdersFollowNotices(userId: string | null | undefined): void {
  const qc = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    return subscribeUserRealtime(userId, "notifications:insert", (payload) => refreshShopOrdersOnNotice(qc, payload));
  }, [qc, userId]);
}
