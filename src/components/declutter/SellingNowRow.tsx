/**
 * Board 40, "SELLING NOW · N" on a member's profile (/user/:id): the seller's
 * live and reserved Declutter items (fetchSellerItems, the item page's own
 * "More from this seller" read: RLS shows only what a buyer may see), price
 * over title, each opening its item. Two at first, "See all" shows the rest
 * in place (there is no per-seller listing route); a seller with more than the
 * first page of 12 gets the real count in the title and a "Show more" that
 * loads the next 24 (walk 3, 12-01: it stopped at 12 of 235). Nothing at all while the
 * declutter switch is off for the viewer, while loading, on a failed read, or
 * when the seller has nothing for sale: most profiles have no shop, and the
 * absence is the empty state.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useFeature } from "@/hooks/useFeature";
import { fetchPhotos, fetchSellerItems, fetchSellerItemsPage, fetchSellerListedCount, photoPublicUrl, SELLER_ITEMS_MORE } from "@/lib/declutter/api";
import { fetchSellerMovingSale } from "@/lib/declutter/movingSale";
import { buyerPriceLabel } from "./BuyerPrice";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { categoryIcon } from "@/lib/declutter/categoryIcons";
import { FallbackImg } from "./FallbackImg";
import { Button } from "@/components/ui/button";
import "@/lib/i18n/enSellingNow";
import { t } from "@/lib/i18n/language";

/** fetchSellerItems leaves one item out (the item page's own); none here, so the nil id. */
const NO_ITEM = "00000000-0000-0000-0000-000000000000";
const SELLING_NOW_FIRST = 2;
/** fetchSellerItems' page: a full one may hide more. */
const FIRST_PAGE = 12;

export function SellingNowRow({ sellerId }: { sellerId: string }) {
  const on = useFeature("declutter");
  const [all, setAll] = useState(false);
  const items = useQuery({ queryKey: ["declutter", "seller-items", sellerId], queryFn: () => fetchSellerItems(sellerId, NO_ITEM), enabled: on });
  // Audit BUY-33: the moving sale above already lists its items (MovingSaleBanner's own read, same key).
  const moving = useFeature("declutter_moving_out");
  const sale = useQuery({ queryKey: ["declutter", "moving-sale", sellerId], queryFn: () => fetchSellerMovingSale(sellerId), enabled: on && moving });
  const inSale = new Set((sale.data?.items ?? []).map((i) => i.id));
  const rest = (items.data ?? []).filter((i) => !inSale.has(i.id));
  const ids = rest.map((i) => i.id);
  const photos = useQuery({ queryKey: ["declutter", "photos", ids.join(",")], queryFn: () => fetchPhotos(ids), enabled: on && ids.length > 0 });
  // Walk 3 (12-01): the first read holds 12. A full page asks for the real number, and "See all" loads the rest a
  // page at a time (each page with its own photos, so no read names hundreds of items).
  const full = (items.data?.length ?? 0) >= FIRST_PAGE;
  const total = useQuery({ queryKey: ["declutter", "seller-listed-count", sellerId], queryFn: () => fetchSellerListedCount(sellerId), enabled: on && full });
  const more = useInfiniteQuery({
    queryKey: ["declutter", "seller-items-more", sellerId],
    queryFn: async ({ pageParam }) => {
      const page = await fetchSellerItemsPage(sellerId, pageParam);
      return { from: pageParam, items: page, photos: page.length ? await fetchPhotos(page.map((i) => i.id)) : [] };
    },
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => (last.items.length >= SELLER_ITEMS_MORE ? last.from + SELLER_ITEMS_MORE : undefined),
    enabled: on && full && all,
  });
  if (!on || !items.data || rest.length === 0 || photos.isLoading) return null;
  const cover = new Map<string, string>();
  for (const p of photos.data ?? []) if (!cover.has(p.item_id)) cover.set(p.item_id, p.storage_path);
  const seen = new Set(items.data.map((i) => i.id));
  const later: typeof rest = [];
  for (const page of more.data?.pages ?? []) {
    for (const p of page.photos) if (!cover.has(p.item_id)) cover.set(p.item_id, p.storage_path);
    for (const it of page.items) {
      if (seen.has(it.id)) continue;
      seen.add(it.id);
      if (!inSale.has(it.id)) later.push(it);
    }
  }
  const loaded = rest.length + later.length;
  // The count leaves out what the moving sale above already lists, and is never under what is on the page.
  const count = full && typeof total.data === "number" ? Math.max(total.data - inSale.size, loaded) : loaded;
  const shown = all ? [...rest, ...later] : rest.slice(0, SELLING_NOW_FIRST);
  return (
    <section aria-labelledby="selling-now-title" data-testid="selling-now" className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h2 id="selling-now-title" className="font-sans uppercase tracking-wider text-ds-11 font-semibold" style={{ color: "hsl(var(--olivewood) / 0.75)", letterSpacing: "0.14em" }}>
          {t("sn.title", { n: count })}
        </h2>
        {rest.length > SELLING_NOW_FIRST && (
          <Button type="button" variant="ghost" size="sm" className="px-1 text-ds-13 font-semibold" onClick={() => setAll((v) => !v)}>
            {all ? t("sn.fewer") : t("sn.all")}
          </Button>
        )}
      </div>
      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {shown.map((it) => (
          <li key={it.id} className="min-w-0">
            <Link
              to={`/declutter/item/${it.id}`}
              className="flex h-full items-center gap-2.5 rounded-2xl liquid-glass p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-photo-empty">
                {cover.get(it.id) ? (
                  <FallbackImg src={photoPublicUrl(cover.get(it.id)!)} alt="" loading="lazy" className="w-full h-full object-cover"
                    fallback={<PhotoPlaceholder icon={categoryIcon(it.category)} seed={it.category} className="h-full w-full" />} />
                ) : (
                  <PhotoPlaceholder icon={categoryIcon(it.category)} seed={it.category} className="h-full w-full" />
                )}
              </div>
              <div className="min-w-0">
                {/* Owner 11-27 (polish audit #2, "One price, fee included"): ONE price, the buyer's total with the fee in it. */}
                <p className="text-ds-14 font-bold tabular-nums text-foreground">{buyerPriceLabel(it.current_price_cents)}</p>
                {/* Area 06b M2: the title wraps to two lines, never cut to "Kids b…". */}
                <p className="text-ds-13 line-clamp-2 [overflow-wrap:anywhere]" data-selling-now-title="" title={it.title}>{it.title}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {all && full && (more.hasNextPage || more.isFetching) && (
        <div className="flex justify-center">
          <Button type="button" variant="outline" size="sm" data-testid="selling-now-more" disabled={more.isFetching} onClick={() => void more.fetchNextPage()}>
            {t("sn.more")}
          </Button>
        </div>
      )}
    </section>
  );
}
