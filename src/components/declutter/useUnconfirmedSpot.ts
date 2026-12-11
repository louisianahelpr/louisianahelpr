/** The seller's own pickup address still to confirm, for a sale or a saved place (FTU-0850). One read for every card. */
import { useQuery } from "@tanstack/react-query";
import { fetchUnconfirmedSpots, UNCONFIRMED_SPOTS_KEY, type UnconfirmedSpot } from "@/lib/declutter/confirmSpot";

/** The server compares addresses the same way (case and spacing ignored). */
export const addressKey = (a: string) => a.trim().replace(/\s+/g, " ").toLowerCase();

/** Null while it reads and when it can't: the server still refuses the steps that need the spot, and says why. */
export function useUnconfirmedSpot({ orderId, address, enabled = true }: { orderId?: string; address?: string; enabled?: boolean }): UnconfirmedSpot | null {
  const q = useQuery({ queryKey: UNCONFIRMED_SPOTS_KEY, queryFn: fetchUnconfirmedSpots, enabled });
  return q.data?.find((s) => (orderId ? s.order_ids.includes(orderId) : !!address && addressKey(s.address) === addressKey(address))) ?? null;
}
