/**
 * The dashboard's Products section (Area 07 M8, design audit 11-18: a shop's products sat at the very bottom of
 * "Edit my shop", and the dashboard had none). The shop's items with where each stands and its price, "Add an item"
 * (the same /shops/mine#add-item screen every other "Add an item" opens) and "Edit products" (the full list with Edit
 * and Take down, on Edit my shop). Read only: every change still happens in ShopItemsSection.
 * Its own file and query, the same key ShopItemsSection reads (one fetch), so it loads on its own like the pickers.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { SectionActionPill } from "@/components/ui/SectionActionPill";
import { fetchShopItems, formatItemPrice, readinessLabel, type ShopItem, type ShopItemStatus } from "@/lib/shops/items";
import { fetchItemOptions } from "@/lib/shops/variants";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enShopsBrowse";
import { ShopSectionHead } from "./shopSettingsUi";

/** How many rows the dashboard shows before "+ N more" (the full list is on Edit my shop). */
const SHOWN = 5;
const statusKey = (s: ShopItemStatus) => `shb.prod.${s}` as MsgKey;

/** SHO-125: an item with options sells from its lowest option price, so it says "From $X" (here and on Edit my shop). */
export function itemPriceWords(item: Pick<ShopItem, "price_cents">, hasOptions: boolean, t: (k: MsgKey, v?: Record<string, string | number>) => string): string {
  const price = formatItemPrice(item.price_cents);
  return hasOptions ? t("shb.sp.from", { price }) : price;
}

/** SHO-107: true while the element is on screen (no IntersectionObserver: treated as on screen). */
function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [on, setOn] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, on] as const;
}

export default function ShopDashboardProducts({ shopId, hidden = false }: { shopId: string; /** SMA-12: Louisiana Helpr hid the shop. */ hidden?: boolean }) {
  const { t } = useLanguage();
  const items = useQuery({ queryKey: ["shops", "items", shopId], queryFn: () => fetchShopItems(shopId) });
  // The same read (and key) Edit my shop's list uses. One gate with the items, so a price never repaints to "From".
  const options = useQuery({ queryKey: ["shops", "item-options", shopId], queryFn: () => fetchItemOptions(shopId) });
  const listLoading = items.isLoading || options.isLoading;
  // SHO-107: the floating "+ Add an item" steps aside while this section's own Add an item is on screen.
  const [addRef, addOnScreen] = useOnScreen<HTMLAnchorElement>();
  // The same rows ShopItemsSection lists: every item that is not taken down.
  const rows = (items.data ?? []).filter((i) => i.status !== "withdrawn");
  return (
    <section className="space-y-2" aria-labelledby="shop-products" data-testid="shop-dashboard-products">
      <ShopSectionHead id="shop-products" label={t("shb.prod.title")} count={items.isSuccess ? rows.length : undefined} />
      {listLoading ? (
        <Skeleton className="h-24 w-full rounded-2xl" />
      ) : items.isError ? (
        <ErrorState variant="inline" title={t("shb.prod.loadFailed")} body={shopsErrorMessage(items.error)} onRetry={() => void items.refetch()} />
      ) : (
        <>
          {rows.length === 0 ? (
            <p className="text-ds-13 text-muted-foreground">{t("shb.prod.none")}</p>
          ) : (
            <ul className="divide-y divide-border/70 rounded-2xl border border-border/60">
              {rows.slice(0, SHOWN).map((i) => (
                <li key={i.id} data-shop-product-row="">
                  {/* SHO-125: each row opens its own item (the Edit item screen, SHO-127), and says if it is sold out. */}
                  <Link to={`/shops/mine#edit-item=${encodeURIComponent(i.id)}`} className="btn-press flex min-h-11 flex-col gap-x-3 gap-y-0.5 px-4 py-3 sm:flex-row sm:items-baseline lg:flex-col">
                    {/* SMA-20: two lines on a phone (and in the narrow side column), so the status never squeezes the name out. */}
                    <span className="w-full min-w-0 truncate text-ds-15 font-semibold sm:w-auto sm:flex-1 lg:w-full lg:flex-none" title={i.title}>{i.title}</span>
                    <span className="min-w-0 text-ds-13 text-muted-foreground sm:shrink-0 lg:shrink">
                      {t("shb.prod.line", { status: hidden && i.status === "live" ? t("shb.prod.hidden") : t(statusKey(i.status)), price: itemPriceWords(i, !!options.data?.has(i.id), t) })}
                      {i.kind !== "service" && i.kind !== "rental" && i.kind !== "digital" ? ` · ${readinessLabel(i)}` : ""}
                    </span>
                  </Link>
                </li>
              ))}
              {rows.length > SHOWN && (
                <li className="px-4 py-2 text-ds-13 text-muted-foreground">{t("shb.prod.more", { n: rows.length - SHOWN })}</li>
              )}
            </ul>
          )}
          <HideSectionCreateFab active={addOnScreen} />
          <div className="flex flex-wrap items-center gap-3">
            {!hidden && <SectionActionPill asChild>
              <Link ref={addRef} to="/shops/mine#add-item" data-testid="shop-dashboard-add-item">
                <Plus className="h-4 w-4" aria-hidden /> {t("shb.prod.add")}
              </Link>
            </SectionActionPill>}
            {rows.length > 0 && (
              // Audit 12-01 #220: a 44px tap target at phone width (it was a 19px text link), like shop-settings-jump.
              // SHO-125: lands on the items list itself (ShopEditView scrolls #shop-my-items into view), not the shop form.
              <Link to="/shops/mine#shop-my-items" className="link-standard inline-flex min-h-11 items-center text-ds-13 font-semibold" data-testid="shop-dashboard-edit-products">
                {t("shb.prod.manage")}
              </Link>
            )}
          </div>
        </>
      )}
    </section>
  );
}
