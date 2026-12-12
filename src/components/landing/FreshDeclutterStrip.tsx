import { useLayoutEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Sofa } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { buyerPriceLabel } from "@/components/declutter/BuyerPrice";
import { PhotoTag, PhotoTagStack } from "@/components/ui/PhotoTag";
import { PRICE_DEAL } from "@/components/ui/designScale";
import { FRESH_DECLUTTER_LIMIT, FRESH_GRID, FRESH_PRICE, FRESH_TITLE, FRESH_TOWN, type FreshItem } from "./FreshDeclutterSection";
import { displayTitle } from "@/lib/declutter/displayTitle";
import { useGuestSpanish } from "./useGuestSpanish";
import { LANDING_CARD_PHOTO } from "@/lib/declutter/landingCardPhoto";
import { DECLUTTER_SHELL, LandingBrowseShell, type BrowseShellCopy } from "./LandingBrowseShell";

/**
 * The landing's Declutter grid markup (FreshDeclutterSection.tsx has the read and the rules). Its own chunk,
 * fetched with the listings, so the landing's page chunk carries only the loader and the placeholder.
 */
export function FreshDeclutterFailed({ shell = DECLUTTER_SHELL, onRetry }: { shell?: BrowseShellCopy; onRetry?: () => void }) {
  // FTU-0054: the Spanish words, read like the shell around it (useGuestSpanish; English stays the default).
  const es = useGuestSpanish();
  return (
    <LandingBrowseShell testId="landing-fresh-declutter-failed-section" titleId="landing-fresh-declutter-title" {...shell}>
      <p className="text-ds-15" style={{ color: "var(--lp-body)" }} data-testid="landing-fresh-declutter-failed">
        {es?.["landing.declutterFailed"] ?? "We couldn’t load the Declutter listings just now."}
      </p>
      {/* FTU-0056: start the read over (a phone that just got its signal back). */}
      {onRetry && (
        <Button type="button" variant="outline" size="sm" className="self-start" data-testid="landing-fresh-declutter-retry" onClick={onRetry}>
          {es?.["landing.tryAgain"] ?? "Try again"}
        </Button>
      )}
    </LandingBrowseShell>
  );
}

/**
 * One card in the /declutter browse card's style (DeclutterItemCard.tsx's ItemCard, owner picks 2 and 4, 11-08): the
 * 4:5 photo, then the title, the town and the price. Not ItemCard itself: it imports the Declutter api (Supabase) and
 * the category icons, and as part of this lazy chunk that regrouped the shared icon chunks (measured with
 * scripts/perf/critical-path.mjs: /declutter?tab=selling 557 -> 563 KB gz, over its budget), so this card uses the same
 * shared pieces without them. A guest has no location here, so there is no distance; a missing photo leaves the empty
 * photo tile.
 *
 * D006 (landing design audit 11-10): every card said "Porch pickup" and "Like new", so neither told the cards apart.
 * The Porch pickup tag shows only when the grid mixes porch and non-porch items (porchTagTellsApart), and the town
 * takes the condition's line. Type sizes: FRESH_TITLE / FRESH_TOWN / FRESH_PRICE.
 */
/**
 * V-049: the photos in the phone's first row (FRESH_GRID is 2 across on a phone) load at once, so the row a visitor
 * reaches first is never grey. The rest stay lazy: on a phone they sit below the fold, and on a wide screen the browser
 * still fetches a lazy photo well before it scrolls into view. The couch placeholder covers any photo still loading.
 */
const FIRST_ROW = 2;

function FreshCard({ it, showPorch, firstRow, es }: { it: FreshItem; showPorch: boolean; firstRow: boolean; es: Record<string, string> | null }) {
  const free = es?.["landing.free"] ?? "Free";
  return (
    <Link to={`/declutter/item/${encodeURIComponent(it.id)}`} data-item-card="" className="group block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="relative block aspect-[4/5] overflow-hidden rounded-xl bg-photo-empty">
        {/* V-049: the signed-in cards' placeholder is always the tile's ground, so a photo still loading, a failed one or
            none at all shows the couch icon on the warm tint, never a flat grey box. */}
        <PhotoPlaceholder icon={Sofa} seed={null} warm className="absolute inset-0 h-full w-full" />
        {it.photo && (
          <img
            loading={firstRow ? "eager" : "lazy"}
            decoding="async"
            src={it.photo}
            alt=""
            width={LANDING_CARD_PHOTO.width}
            height={LANDING_CARD_PHOTO.height}
            className="relative h-full w-full object-cover"
            onError={(e) => {
              const img = e.currentTarget;
              if (it.photoFull && img.src !== it.photoFull) img.src = it.photoFull;
              else img.style.display = "none"; // V-049: no photo after all; the placeholder underneath shows
            }}
          />
        )}
        {showPorch && it.porch_ok && (
          <PhotoTagStack>
            <PhotoTag data-card-porch="">{es?.["landing.porchPickup"] ?? "Porch pickup"}</PhotoTag>
          </PhotoTagStack>
        )}
      </span>
      <span className="block min-w-0 px-0.5 pt-2">
        <span data-card-title className={`line-clamp-2 break-words ${FRESH_TITLE}`} style={{ color: "var(--lp-ink)" }} title={displayTitle(it.title)}>{displayTitle(it.title)}</span>
        <span data-card-town="" className={`block truncate ${FRESH_TOWN}`} style={{ color: "var(--lp-body)" }}>{it.area_label || "\u00a0"}</span>
        <span data-card-price="" className="mt-0.5 flex min-w-0 flex-col leading-tight">
          {it.current_price_cents > 0 ? (
            // Owner 11-27 (polish audit #2, "One price, fee included"): ONE bold price, the buyer's total with the fee
            // in it, as on the /declutter cards; a price drop strikes the old total beside it in the body ink.
            <span data-card-base-price="" className={`${FRESH_PRICE} font-bold tabular-nums text-foreground`}>
              {buyerPriceLabel(it.current_price_cents)}
              {it.current_price_cents < it.price_cents && (
                <span className="ml-1 text-ds-11 font-medium text-[color:var(--lp-body)]">
                  <span className="sr-only">{es?.["landing.priceDropped"] ?? "Price dropped, was"} {buyerPriceLabel(it.price_cents)}</span>
                  <s aria-hidden>{buyerPriceLabel(it.price_cents)}</s>
                </span>
              )}
            </span>
          ) : (
            <span data-card-free="" className={`${FRESH_PRICE} ${PRICE_DEAL}`}>{buyerPriceLabel(it.current_price_cents, free)}</span>
          )}
        </span>
      </span>
    </Link>
  );
}

/** D006: the Porch pickup tag tells cards apart only when some items have it and some do not. */
export function porchTagTellsApart(items: Pick<FreshItem, "porch_ok">[]): boolean {
  return items.some((i) => i.porch_ok) && items.some((i) => !i.porch_ok);
}

/**
 * The Shop Declutter grid (owner 11-08): up to FRESH_DECLUTTER_LIMIT items in the /declutter browse card style (FreshCard
 * above), two across on a phone, three from sm, six from lg (polish audit 11-27 #2: six cards, 2 columns, 15px titles
 * up to 2 lines; the 11-18 three-across cut every title off at 375), then "See everything".
 */
export default function FreshDeclutterStrip({ items, shell = DECLUTTER_SHELL }: { items: FreshItem[]; shell?: BrowseShellCopy }) {
  const es = useGuestSpanish();
  const shown = items.slice(0, FRESH_DECLUTTER_LIMIT);
  const showPorch = porchTagTellsApart(shown);
  const listRef = useRef<HTMLUListElement>(null);
  // PD-009 (12-10): Chromium keeps an <img> whose photo is still downloading alive after it leaves the page, and
  // through it the whole old landing (measured: 435 detached nodes, 6 photos pending, on a slow photo response). On
  // leaving, a photo still on its way is called off. A LAYOUT effect, so it runs while the image is still in the page:
  // the same call on an image already taken out of the page keeps it for good (Chromium re-registers it with the
  // document's viewport listeners; measured on a scratch page, 12-10).
  useLayoutEffect(() => {
    const list = listRef.current;
    return () => {
      list?.querySelectorAll("img").forEach((img) => {
        if (!img.complete) img.removeAttribute("src");
      });
    };
  }, []);
  return (
    // Owner 11-09 (10:35 PM): the same frame as the Jobs view (LandingBrowseShell), so the two modes look alike.
    <LandingBrowseShell testId="landing-fresh-declutter" titleId="landing-fresh-declutter-title" {...shell}>
      <ul ref={listRef} className={FRESH_GRID} data-testid="landing-fresh-declutter-list">
        {shown.map((it, i) => (
          <li key={it.id} className="min-w-0">
            <FreshCard it={it} showPorch={showPorch} firstRow={i < FIRST_ROW} es={es} />
          </li>
        ))}
      </ul>
    </LandingBrowseShell>
  );
}
