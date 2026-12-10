/**
 * DEC-354: Selling's home read (counts, To do, the price nudge's server list), shared by SellingHome.tsx and the
 * home view's DeclutterPriceNudge. Its own tiny module so the home chunk never pulls Selling's dashboard
 * (src/boot/declutterTabsLoadAlone.test.ts (e)).
 */
import { fetchSellingHome } from "./api";

export const sellingHomeQuery = { queryKey: ["declutter", "selling-home"], queryFn: () => fetchSellingHome(), staleTime: 60_000 };
