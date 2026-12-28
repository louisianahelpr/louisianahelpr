/**
 * The items on a shop's page (Shops slice 2; docs/specs/local-shops-prep.md
 * L5-L22): photo, title, price, when it can be ready, its type, and on every
 * home-kitchen food item the notice the law asks for (L7, R.S. 40:4.9 D(1)).
 * Only LIVE items show here; the owner manages every item on /shops/mine.
 * Ordering is ShopOrderSheet, below this list on the shop's page (M1).
 */
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useDownloadBuyMode } from "@/hooks/useDownloadBuyMode";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { digitalBuyUrl } from "@/lib/shops/digitalFiles";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchShopItems } from "@/lib/shops/items";
import { fetchItemOptions } from "@/lib/shops/variants";
import { fetchItemPreorders } from "@/lib/shops/preorders";
import { fetchOrderTerms } from "@/lib/shops/orders";
import { useShopsPausedForMe } from "./ShopEditNotices";
import { SHOP_ITEMS_GRID, ShopItemsGrid } from "./ShopProfile";
import { shopsErrorMessage } from "@/lib/shops/errors";
import ShopItemSheet from "./ShopItemSheet";
import { orderableItems, useHasShopCart } from "./shopCart";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/**
 * S026 (Shops audit 11-12): scrolls to an item's row in the order sheet below (the same page) and focuses its first
 * live control (the stepper's add, or the first option picker). An item the sheet has no row for lands on the sheet.
 * SHO-154 (12-03): the item card's "Order" no longer uses this; it opens the item sheet, which starts at 1.
 */
export function goToOrderRow(itemId: string): void {
  const row = document.querySelector<HTMLElement>(`[data-order-item="${CSS.escape(itemId)}"]`);
  const target = row ?? document.getElementById("shop-order-sheet");
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  row?.querySelector<HTMLElement>("button:not(:disabled), select:not(:disabled), [role=combobox]")?.focus({ preventScroll: true });
}

export default function ShopItemsList({ shopId, reportable = false, orderable = false }: { shopId: string; reportable?: boolean; orderable?: boolean }) {
  const { t } = useLanguage();
  const items = useQuery({ queryKey: ["shops", "items", shopId], queryFn: () => fetchShopItems(shopId), enabled: !!shopId });
  // The same query the order sheet reads (one fetch); a failed read only drops the "From" word.
  const options = useQuery({ queryKey: ["shops", "item-options", shopId], queryFn: () => fetchItemOptions(shopId), enabled: !!shopId });
  // Preorders (20261108184654): the same query the order sheet reads; a failed read only drops the preorder words
  // (the order sheet refuses to order while it can't tell which items are preorders).
  const preorders = useQuery({ queryKey: ["shops", "item-preorders", shopId], queryFn: () => fetchItemPreorders(shopId), enabled: !!shopId });
  // One gate (oneLoadingGatePerScreen): the items, their "From" words and their preorder lines paint together.
  const listLoading = items.isLoading || options.isLoading || preorders.isLoading;
  const live = (items.data ?? []).filter((i) => i.status === "live");
  // S026 (rest): on a page that shares one order (ShopView's ShopCartProvider), a card opens the item sheet.
  const sharesOrder = useHasShopCart();
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = orderable && sharesOrder ? live.find((i) => i.id === openId) ?? null : null;
  // SSH-25: no "Add to order" where nothing can be ordered: a member at the strike limit, or a shop with no open day
  // (the order sheet below says which; both reads are the ones it makes). A download needs no open day.
  const struck = useShopsPausedForMe();
  const terms = useQuery({ queryKey: ["shops", "order-terms", shopId], queryFn: () => fetchOrderTerms(shopId), enabled: !!shopId && orderable && sharesOrder });
  const blocked = struck ? "struck" as const : terms.data?.open_weekdays.length === 0 ? "noDays" as const : null;
  const canOrder = blocked ? [] : orderableItems(items.data, preorders.data);
  // SHO-154 (12-03): a download's card "Buy" opens its billing step in ShopDigitalBuy (?buy=<id>, the same param the
  // app's link-out uses); in the iPhone app it opens the website, as ShopDigitalBuy's own Buy does.
  // SHO-358: the app links out only on the US App Store storefront; anywhere else (or while StoreKit answers) the card
  // has no Buy.
  const [params, setParams] = useSearchParams();
  // SHO-149: a follower's "New from <shop>" notice links ?item=<id>; that item's sheet opens once, when it is live
  // and orderable here (otherwise the page shows as it did).
  const itemParam = params.get("item");
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!itemParam || openedFor.current === itemParam || listLoading || !(orderable && sharesOrder)) return;
    openedFor.current = itemParam;
    if (live.some((i) => i.id === itemParam)) setOpenId(itemParam);
  }, [itemParam, listLoading, orderable, sharesOrder, live]);
  const closeSheet = () => {
    setOpenId(null);
    if (itemParam) setParams((p) => { const next = new URLSearchParams(p); next.delete("item"); return next; }, { replace: true });
  };
  const buyMode = useDownloadBuyMode();
  const buyDigital = (itemId: string) => {
    if (buyMode === "app") {
      void openExternalUrl(digitalBuyUrl(shopId, itemId)).catch(() => toast.error(t("shb.items.webFailed")));
      return;
    }
    setParams((p) => { const next = new URLSearchParams(p); next.set("buy", itemId); return next; }, { replace: true });
    document.querySelector<HTMLElement>("[data-testid=shop-digital-buy]")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  return (
    <section className="space-y-2 rounded-2xl border border-border bg-card p-4 shadow-sm" aria-labelledby="shop-items">
      <h2 id="shop-items" className="font-sans text-base font-bold not-italic text-foreground">{t("shb.items.title")}</h2>
      {listLoading ? (
        <div role="status" aria-label={t("shb.sp.loadingItems")} className={SHOP_ITEMS_GRID}>
          <Skeleton className="h-48 w-full rounded-2xl" />
          <Skeleton className="h-48 w-full rounded-2xl" />
        </div>
      ) : items.isError && !items.data ? (
        // Polish 12-02: the shared error card every other Shops list uses (title, reason, Try again), not a bare line
        // and a hand-made button. Still announced (role=alert), as the old block was.
        <div role="alert">
          <ErrorState variant="inline" title={t("shb.items.loadFailed")} body={shopsErrorMessage(items.error)}
            onRetry={() => void items.refetch()} retryDisabled={items.isFetching} retryLabel={t("shb.pub.retry")} />
        </div>
      ) : (
        <ShopItemsGrid items={live} reportable={reportable} withOptions={options.data} preorders={preorders.data} onOrder={orderable && sharesOrder ? setOpenId : undefined}
          onOpen={orderable && sharesOrder ? setOpenId : undefined} orderableIds={new Set(canOrder.map((i) => i.id))}
          onBuyDigital={orderable && sharesOrder && !struck && (buyMode === "web" || buyMode === "app") ? buyDigital : undefined} />
      )}
      {orderable && sharesOrder && (
        <ShopItemSheet item={opened} blocked={blocked} onClose={closeSheet} options={opened ? options.data?.get(opened.id) : undefined}
          preorder={opened ? preorders.data?.get(opened.id) : undefined} orderable={canOrder}
          preorders={preorders.data} reportable={reportable} />
      )}
    </section>
  );
}
