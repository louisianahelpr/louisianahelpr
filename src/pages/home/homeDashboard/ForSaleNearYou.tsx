/**
 * "For sale near you" on a new member's Home (owner 11-14: Home leads with real things near them, not an empty
 * "Nothing booked yet"). Real live Declutter listings with a photo, not the member's own, nearest first from the
 * position Home already knows (the device fix, else the profile's place: homePlace.ts; no device prompt), never from someone either side of a block, in a row that scrolls sideways; a tile opens
 * the item. Nothing near (or a failed read): the strip is not drawn and Home's big actions stand alone.
 *
 * Loaded on its own (HomeDashboard -> NewMemberHome lazy()), never with Home's first screen. Its tile is a small one
 * of its own (photo, price, title, area), not Declutter's ItemCard: the card's category icons, reached from a new
 * chunk, regrouped the shared icon chunks and every route's first load grew past its budget (/admin, /profile,
 * /declutter/item; scripts/perf/critical-path-budget.json, measured 2026-11-14). Every listing has a photo (posting
 * requires one), so the strip shows only listings whose photo is known.
 * Guard: src/test/newMemberHome1114.test.tsx.
 */
import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { supabase } from "@/integrations/supabase/client";
import { readItems } from "@/lib/declutter/myReads";
import { fetchPhotos, photoCardUrl, type DeclutterItem } from "@/lib/declutter/api";
import { nearestFirst } from "@/lib/declutter/distance";
import { buyerPriceLabel } from "@/components/declutter/BuyerPrice";
import { useHomePlace } from "./homePlace";
import { getBlockedUserIds } from "@/lib/userBlocks";
import { PRICE_PAID } from "@/components/ui/designScale";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { categoryIcon } from "@/lib/declutter/categoryIcons";
import "@/lib/i18n/enHome";
import "@/lib/i18n/enNewMember";
import { useLanguage } from "@/lib/i18n/language";

/** Read this many of the newest listings, then show the nearest few. */
const READ = 40;
const FOR_SALE_SHOWN = 8;

/** The first photo of each item, by item id. */
function coverPhotos(photos: { item_id: string; storage_path: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of photos) if (!out.has(p.item_id)) out.set(p.item_id, p.storage_path);
  return out;
}

function ForSaleTile({ item, photoPath, className, onPhotoFailed }: { item: DeclutterItem; photoPath: string; className: string; onPhotoFailed: (id: string) => void }) {
  const { t } = useLanguage();
  // V-081 (fix queue 12-03): a tile whose photo fails to load tells the strip, which leaves it out of the row, so Home's
  // row never shows a run of tan boxes with a small couch icon (the shop looked empty). The placeholder only holds the
  // room while it loads.
  return (
    <li data-for-sale-item="" className={className}>
    <Link to={`/declutter/item/${item.id}`} data-for-sale-tile="" className="group block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="relative block aspect-[3/4] overflow-hidden rounded-xl bg-photo-empty">
        {/* Phone polish C #13 (11-25): the same ground as every Declutter card, the category icon on its tint, so a
            photo loading, failed or transparent never reads as a plain grey box. */}
        <PhotoPlaceholder icon={categoryIcon(item.category)} seed={item.category} className="absolute inset-0 h-full w-full" />
        <img loading="lazy" decoding="async" src={photoCardUrl(photoPath)} alt={item.title} onError={() => onPhotoFailed(item.id)} className="absolute inset-0 h-full w-full object-cover" />
      </span>
      <span className={`mt-1.5 block text-ds-15 ${PRICE_PAID}`}>{buyerPriceLabel(item.current_price_cents, t("home.ns.free"))}</span>
      <span className="block truncate text-ds-13 text-foreground" title={item.title}>{item.title}</span>
      {item.area_label && <span className="block truncate text-ds-12 text-muted-foreground" title={item.area_label}>{item.area_label}</span>}
    </Link>
    </li>
  );
}

/** `max`: how many tiles to draw (Home's quiet-day "Near you" shows 4; the read and its cache are the same). */
export default function ForSaleNearYou({ userId, max = FOR_SALE_SHOWN }: { userId: string | undefined; max?: number }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  // FTU-0069 (Q3-05 review): the device fix, else the profile's place (homePlace.ts), nearest first from there.
  const { place: loc, ready } = useHomePlace();
  const near = useQuery({
    queryKey: ["home", "for-sale-near-you", userId, loc?.lat ?? null, loc?.lng ?? null],
    enabled: !!userId && ready,
    queryFn: async () => {
      const rows = (await readItems((cols) =>
        supabase
          .from("declutter_items")
          .select(cols)
          .eq("status", "live")
          .neq("seller_id", userId!)
          .order("live_at", { ascending: false })
          .limit(READ),
      )) as DeclutterItem[] | null;
      // Never a listing from someone either side of a block (review finding 4). The read fails closed: getBlockedUserIds
      // throws on an error, the query fails, and the strip is not drawn.
      const blocked = await getBlockedUserIds(userId!);
      const open = (rows ?? []).filter((r) => !blocked.has(r.seller_id));
      const ordered = nearestFirst(open, loc ? { lat: loc.lat, lng: loc.lng } : null, null);
      const cover = coverPhotos(await fetchPhotos(ordered.map((s) => s.item.id)));
      const shown = ordered.filter((s) => cover.has(s.item.id)).slice(0, FOR_SALE_SHOWN);
      return { shown, cover };
    },
  });
  // V-081: ids whose photo failed to load. They leave the row, and when none is left the whole strip (heading and
  // "See all" included) is not drawn, so Home never shows a section title over an empty row.
  const [failedIds, setFailedIds] = useState<ReadonlySet<string>>(() => new Set());
  const onPhotoFailed = useCallback((id: string) => {
    setFailedIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }, []);
  const shown = (near.data?.shown ?? []).filter(({ item }) => !failedIds.has(item.id)).slice(0, max);
  if (shown.length === 0) return null;
  const whole = shown.length <= 4;
  // FTU-0069 (fix queue Q3-05): with no place known the row is simply the newest listings, so it never says "near you".
  const heading = loc ? t("home.ns.forSale") : t("home.ns.forSaleNew");
  return (
    <section aria-label={heading} data-home-for-sale="" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground">{heading}</h2>
        <InlineTextButton data-fab-clear="" onClick={() => navigate("/declutter")} className="tap-44 text-ds-13 font-semibold text-primary">{t("home.ns.seeAll")}</InlineTextButton>
      </div>
      {/* V-081 (fix queue 12-03): on desktop the 4th card was sliced at the column edge with nothing saying the row
          scrolls. Four or fewer: whole cards in four even columns from lg. More: the row keeps scrolling, with a soft
          fade on its right edge so a cut card reads as "more this way". */}
      <ul data-for-sale-row={whole ? "whole" : "scroll"} className={whole
        ? "flex gap-3 overflow-x-auto snap-x pb-1 [scrollbar-width:none] lg:grid lg:grid-cols-4 lg:overflow-visible"
        : "flex gap-3 overflow-x-auto snap-x pb-1 [scrollbar-width:none] [mask-image:linear-gradient(to_right,black_85%,transparent)]"}>
        {shown.map(({ item }) => (
          <ForSaleTile key={item.id} item={item} photoPath={near.data!.cover.get(item.id)!} className={whole ? "w-[148px] shrink-0 snap-start lg:w-auto" : "w-[148px] shrink-0 snap-start lg:w-[176px]"} onPhotoFailed={onPhotoFailed} />
        ))}
      </ul>
    </section>
  );
}
