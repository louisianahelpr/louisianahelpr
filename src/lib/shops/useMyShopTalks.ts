/**
 * SHO-400: the member's shop chats, a page at a time. Its key sits under MY_SHOP_TALKS_KEY, so sending, opening or
 * reading a chat refreshes every page already shown.
 */
import { useInfiniteQuery } from "@tanstack/react-query";
import { fetchMyShopTalks, MY_SHOP_TALKS_KEY, SHOP_TALKS_PAGE, type ShopTalksCursor } from "./talk";

export function useMyShopTalks(side?: "buyer" | "shop") {
  return useInfiniteQuery({
    queryKey: [...MY_SHOP_TALKS_KEY, "pages", side ?? "both"],
    queryFn: ({ pageParam }) => fetchMyShopTalks({ before: pageParam, side }),
    initialPageParam: null as ShopTalksCursor | null,
    getNextPageParam: (page) => (page.length < SHOP_TALKS_PAGE ? undefined : page[page.length - 1]),
    // A chat that moves between two page reads could show twice; the newer place wins.
    select: (d) => [...new Map(d.pages.flat().reverse().map((r) => [r.talk_id, r])).values()].reverse(),
    staleTime: 30_000,
  });
}
