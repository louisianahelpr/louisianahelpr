import { useQuery } from "@tanstack/react-query";
import { useDeclutterOrigin } from "@/components/declutter/useDeclutterOrigin";
import { loadModule, untilReload } from "@/lib/loadModule";

/** The most shops one shops_browse answer holds (SHOPS_BROWSE_PAGE in src/lib/shops/api.ts; the test pins it). */
export const SHOP_HITS_MAX = 60;

// The Shops code loads only for a member who has Shops, never with everyone's search (CreateSheet's rule).
const shopsApi = () => loadModule(() => import("@/lib/shops/api"));

/**
 * SHO-015: /search finds the shops Shops Browse finds. It read the shops table for the words in a shop's name, about or
 * category SLUG, so "Lafayette bakery" or "king cake" found nothing, and its row policy hid the test shop from the test
 * accounts. Now it asks shops_browse itself: name, category, area and live item titles, nearest first, with the same
 * idea of who sees which shop. Members only (signed out is refused). Guard: src/pages/search/searchShops.test.tsx.
 */
export function useShopHits(q: string, on: boolean) {
  const { origin } = useDeclutterOrigin();
  const lat = origin.status === "ready" ? origin.lat : null;
  const lng = origin.status === "ready" ? origin.lng : null;
  return useQuery({
    queryKey: ["search", "shops", q, lat, lng],
    enabled: on && q.length > 0 && origin.status !== "pending",
    staleTime: 30_000,
    queryFn: () => shopsApi().then((m) => (m ? m.browseShops({ lat, lng, query: q }) : untilReload())),
  });
}
