/**
 * SHO-267 / SHO-278 (deep audit 12-03): the Shop dashboard and My orders read the orders again when a Shops notice
 * arrives (the other side tapped "I got it", "Handed over", accepted, cancelled...). Before, a card only refreshed on
 * focus or after 60 s, so a shop at the pickup kept seeing "Handed over" after the buyer had finished the order.
 * Declutter does the same for its listings (useMyItemsFollowNotices). One shared realtime channel per member.
 */
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { subscribeUserRealtime, type UserRealtimePayload } from "@/lib/userRealtimeBus";

/** A notice that links into Shops (its link starts with /shops). */
export function isShopsNotice(payload: UserRealtimePayload): boolean {
  const link = (payload as { new?: { link?: unknown } }).new?.link;
  return typeof link === "string" && link.startsWith("/shops");
}

export function useShopsFollowNotices(userId: string | null | undefined) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!userId) return undefined;
    return subscribeUserRealtime(userId, "notifications:insert", (p) => {
      if (isShopsNotice(p)) void qc.invalidateQueries({ queryKey: ["shops"] });
    });
  }, [qc, userId]);
}
