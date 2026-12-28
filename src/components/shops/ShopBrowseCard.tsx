/**
 * The Shops Browse card (owner-approved design, 2026-10-19 14:55Z: Etsy), shared
 * by Shops Browse and Declutter's "Sell it for me" business list so a shop
 * looks the same wherever it shows.
 */
import { Link } from "react-router-dom";
import { ChevronRight, Store } from "lucide-react";
import type { ReactNode } from "react";
import type { ShopCard } from "@/lib/shops/api";
import { shopBrowsePhotoUrl } from "@/lib/shops/browsePhoto";
import { FallbackImg } from "@/components/declutter/FallbackImg";
import { openStatus } from "@/lib/shops/hours";
import { shopGroupIcon } from "@/lib/shops/categoryIcons";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { ShopInitials, shopInitials } from "./ShopInitials";
import { earnedBadgeWords, ShopBadgeList, ShopBadgeMark, ShopRating } from "./shopsUi";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enShopsBrowse";

type Tr = (key: MsgKey, vars?: Record<string, string | number>) => string;

function milesText(miles: number | null, t: Tr): string | null {
  if (miles == null) return null;
  return miles < 1 ? t("shb.card.underMi") : t("shb.card.mi", { n: Math.round(Number(miles)) });
}

/** ", 3 miles away" for the card's link name (S2-040), in the member's language. */
function milesAway(miles: number | null, t: Tr): string {
  if (miles == null) return "";
  if (miles < 1) return t("shb.card.underMile");
  const n = Math.round(Number(miles));
  return n === 1 ? t("shb.card.mile1") : t("shb.card.miles", { n });
}

/** SHO-016: the sizes the card draws at 2x: the 56px round logo (and the phone row's cover in its place), the 2:1 cover. */
const LOGO_PX = 112;
const COVER_W = 640;

/**
 * The card's photo, card-sized, by its signed ref through the shop-photo function (SHO-020: never the storage path,
 * which names the owner's user id), then `fallback` if it does not load.
 */
function CardPhoto({ photoRef, width, shape, fallback }: { photoRef: string; width: number; shape: "square" | "wide"; fallback: ReactNode }) {
  return (
    <FallbackImg
      loading="lazy"
      src={shopBrowsePhotoUrl(photoRef, width, shape)}
      alt=""
      className="h-full w-full object-cover"
      fallback={fallback}
    />
  );
}

/**
 * A Browse card (owner-approved design, 2026-10-19 14:55Z: Etsy): the cover
 * photo (or the category's icon on a soft tint, never a blank box), the round
 * logo overlapping it, then the name, the rating ONLY when the shop has
 * reviews, the category, and "Open now" / when it opens. No box around it:
 * the photo's rounded corners are the card, as on Declutter and Homes.
 */
export function ShopBrowseCard({ shop, category, group }: { shop: ShopCard; category: string; group: string | null }) {
  const { t } = useLanguage();
  const away = milesText(shop.miles, t);
  const reviewed = shop.review_count > 0 && shop.rating != null;
  const status = shop.paused ? { open: false, label: t("shb.card.paused") } : openStatus(shop.hours ?? []);
  const cover = shop.cover_ref ?? null;
  // V-440: the shop's own initials on a tint (a lone letter on white read as the site's "H" logo).
  const letter = shopInitials(shop.name) ? <ShopInitials name={shop.name} /> : <Store className="h-6 w-6 text-muted-foreground" />;
  const placeholder = <PhotoPlaceholder icon={shopGroupIcon(group)} seed={group} className="h-full w-full" />;
  const logo = shop.logo_ref ?? null;
  const rowPhoto = logo ?? cover;
  // SHO-026: the phone row shows one trust mark (the link's name stays short, S2-040).
  const hasBadge = earnedBadgeWords(shop.badges, t).length > 0;
  // S2-040 (Shops audit 2): a short link name (name, rating, category, open or not, place) instead of every line and
  // badge run together with the logo's letter; the card's text still reads as it shows.
  const label = [
    shop.name,
    reviewed ? t(shop.review_count === 1 ? "shb.card.rated1" : "shb.card.rated", { rating: Number(shop.rating).toFixed(1), count: shop.review_count }) : null,
    category,
    status?.label ?? null,
    `${shop.area_label}${milesAway(shop.miles, t)}`,
  ].filter(Boolean).join(", ");
  return (
    <Link
      to={`/shops/${shop.id}`}
      aria-label={label}
      data-shop-card=""
      // S2-043 (Shops audit 2): on phones a compact row (logo, name, rating, category, hours, place), so a screen
      // shows several shops instead of ~2 (each card was ~350px tall at 375); sm and up keep the photo card.
      // V-443 (audit 12-16): the phone row read as plain text, so it is a bordered card with a "›" on phones too.
      className="group flex items-center gap-3 rounded-2xl border border-border bg-card p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:block sm:border-0 sm:bg-transparent sm:p-0"
    >
      <span
        data-shop-logo-row=""
        className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-card text-lg font-bold text-foreground sm:hidden"
        aria-hidden
      >
        {rowPhoto ? <CardPhoto photoRef={rowPhoto} width={LOGO_PX} shape="square" fallback={letter} /> : letter}
      </span>
      <span className="relative hidden sm:block">
        <span className="block aspect-[2/1] overflow-hidden rounded-2xl bg-muted">
          {cover ? <CardPhoto photoRef={cover} width={COVER_W} shape="wide" fallback={placeholder} /> : placeholder}
        </span>
        <span
          data-shop-logo=""
          className="absolute -bottom-6 left-3 flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border-[3px] border-card bg-card text-lg font-bold text-foreground shadow-sm"
          aria-hidden
        >
          {logo ? <CardPhoto photoRef={logo} width={LOGO_PX} shape="square" fallback={letter} /> : letter}
        </span>
      </span>
      <span className="block min-w-0 flex-1 space-y-0.5 px-0.5 sm:pt-8">
        <span data-card-title className="block truncate text-ds-15 font-semibold" title={shop.name}>{shop.name}</span>
        <span data-card-category className="block truncate text-ds-13 text-muted-foreground sm:hidden" title={category}>{category}</span>
        <span className={`${reviewed || hasBadge ? "flex" : "hidden sm:flex"} min-w-0 items-center gap-1.5 text-ds-13 text-muted-foreground`}>
          {reviewed && (
            <>
              <span data-card-rating className="shrink-0">
                <ShopRating rating={shop.rating} count={shop.review_count} />
              </span>
              <span aria-hidden className="hidden sm:inline">·</span>
            </>
          )}
          {/* SSH-16: beside a rating and a badge the category had no room on a phone, so there it has its own line. */}
          <span className="hidden min-w-0 truncate sm:inline" title={category}>{category}</span>
          {/* SHO-026: the phone row's one trust mark (the full badge list is sm and up, below). */}
          {hasBadge && (
            <>
              {reviewed && <span aria-hidden className="sm:hidden">·</span>}
              <ShopBadgeMark badges={shop.badges} className="sm:hidden" />
            </>
          )}
        </span>
        {status && (
          <span
            data-card-hours
            title={status.label}
            className={`block truncate text-ds-13 ${status.open ? "font-semibold text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}
          >
            {status.label}
          </span>
        )}
        <span data-card-place className="block truncate text-ds-13 text-muted-foreground" title={`${shop.area_label}${away ? ` · ${away}` : ""}`}>
          {shop.area_label}
          {away ? ` · ${away}` : ""}
        </span>
        <span className="hidden sm:block">
          <ShopBadgeList badges={shop.badges} compact />
        </span>
      </span>
      <ChevronRight data-shop-row-chevron="" aria-hidden className="h-5 w-5 shrink-0 text-muted-foreground sm:hidden" />
    </Link>
  );
}
