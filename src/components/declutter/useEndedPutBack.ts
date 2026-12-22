/**
 * DEC-518 review: the seller's ended listings that can go back on sale (no haul-away holds them, not ended by the
 * fourth round; the server decides), id -> photo count. Asked only when she has an ended listing. Its own file so the
 * item page can ask without the buttons' code (Q178).
 */
import { useQuery } from "@tanstack/react-query";
import { fetchMyEndedPutBack } from "@/lib/declutter/endedPutBack";

export function useEndedPutBack(userId: string | undefined, enabled: boolean) {
  return useQuery({ queryKey: ["declutter", "ended-put-back", userId], queryFn: fetchMyEndedPutBack, enabled: !!userId && enabled });
}
