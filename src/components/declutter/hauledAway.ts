import { useMemo } from "react";
import { skipToken, useQuery, type QueryKey } from "@tanstack/react-query";
import type { DeclutterItem } from "@/lib/declutter/api";

/**
 * DEC-556: an item a Helpr already hauled away stays 'ended' with nothing left to do, so it is history (Selling history),
 * not a Your listings row for ever. The haul-away read (My listings' own, same key) says which ones.
 */
export const haulAwayKey = (userId: string): QueryKey => ["declutter", "haul-away", userId];
export const isHauledAway = (i: Pick<DeclutterItem, "id" | "status">, hauled: ReadonlySet<string>) => i.status === "ended" && hauled.has(i.id);
/** The ids the haul-away read says are hauled. Reads the cache My listings fills; it never fetches by itself. */
export function useHauledIds(userId: string): ReadonlySet<string> {
  const read = useQuery({ queryKey: haulAwayKey(userId), queryFn: skipToken });
  const rows = (read.data as { rows?: { item_id: string; state: string }[] } | undefined)?.rows;
  return useMemo(() => new Set((rows ?? []).filter((r) => r.state === "hauled").map((r) => r.item_id)), [rows]);
}
