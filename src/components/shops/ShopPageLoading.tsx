/**
 * /shops/:id's reads, and the page while the switch answer or a view's own code is on its way (SHO-156). The page used
 * to wait for the switch, then read the shop, then start every other read, one trip after another. ShopPageReads asks
 * for all of it at once, under the cache keys the views read, so nothing is fetched twice.
 * A member whose switch turns out to be off gets refusals the public page never reads, so these reads report nothing
 * (meta.reportsItself); a view that mounts reads under its own rules.
 */
import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import AppPage from "@/components/AppPage";
import { useAuthReady } from "@/hooks/useAuthReady";
import { fetchShop } from "@/lib/shops/api";
import { fetchShopItems } from "@/lib/shops/items";
import { fetchItemOptions } from "@/lib/shops/variants";
import { fetchItemPreorders } from "@/lib/shops/preorders";
import { fetchCustomOrders, fetchOrderTerms } from "@/lib/shops/orders";
import { fetchPublicShop, isShopId } from "@/lib/shops/publicShop";

type ShopPageView = "member" | "public";

export function ShopPageReads({ view }: { view: ShopPageView }) {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  useEffect(() => {
    if (!isShopId(id)) return;
    // A prefetch gives up on the first failure unless told otherwise, and the view would show that failure: retry as it does.
    const retry = qc.getDefaultOptions().queries?.retry;
    const ask = (key: string, queryFn: () => Promise<unknown>) =>
      void qc.prefetchQuery({ queryKey: ["shops", key, id], queryFn, retry, meta: { reportsItself: true } });
    if (view === "public") {
      ask("public", () => fetchPublicShop(id));
      return;
    }
    ask("page", () => fetchShop(id));
    ask("items", () => fetchShopItems(id));
    ask("item-options", () => fetchItemOptions(id));
    ask("item-preorders", () => fetchItemPreorders(id));
    ask("order-terms", () => fetchOrderTerms(id));
    ask("custom-orders", () => fetchCustomOrders(id));
  }, [view, id, qc]);
  return null;
}

/** Nothing but the header until the view is known. */
export default function ShopPageLoading() {
  return (
    <AppPage title="Shop" backTo="/">
      <p className="sr-only" role="status">Loading</p>
    </AppPage>
  );
}

/** The switch answer is on its way: a signed-in visitor's member reads and code start now, not after it. */
export function ShopPageChecking({ preloadMember }: { preloadMember: () => void }) {
  const { user, isReady } = useAuthReady();
  const member = isReady && !!user?.id;
  useEffect(() => {
    if (member) preloadMember();
  }, [member, preloadMember]);
  return (
    <>
      {member && <ShopPageReads view="member" />}
      <ShopPageLoading />
    </>
  );
}
