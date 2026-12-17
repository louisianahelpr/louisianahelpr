import { useQuery } from "@tanstack/react-query";
import { loadModule, untilReload } from "@/lib/loadModule";

/**
 * SHO-500: the member's own shop id for the You page's "My shop" tile (null = no shop yet, undefined = not known).
 * Same cache key as the Shops screens (["shops", "mine"]); the Shops api loads only when Shops is open to the member.
 */
export function useMyShopId(enabled: boolean): string | null | undefined {
  const q = useQuery({
    queryKey: ["shops", "mine"],
    queryFn: () => loadModule(() => import("@/lib/shops/api")).then((m) => (m ? m.fetchMyShopId() : untilReload())),
    enabled,
    staleTime: 60_000,
  });
  return q.data;
}
