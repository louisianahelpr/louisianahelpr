/**
 * The shop page's look (SH2/SH12, owner 2026-10-19: "Shops looks very basic
 * and generic"): a cover hero with the logo, name, category, area, rating
 * (hidden when there is none), badges, then clean cards for about, items,
 * hours (open now / closed) and parishes. Presentational only: the signed-in
 * ShopView and the signed-out PublicShopView both render these, so the two
 * never drift apart.
 */
import { ShopReportItem } from "./ShopReport";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { Clock, House, MapPin, ShoppingBag, Store } from "lucide-react";
import { shopPhotoUrl, type ShopBadges, type ShopHour, type ShopPhotoKind } from "@/lib/shops/api";
import type { ItemPreorder } from "@/lib/shops/preorders";
import { PreorderCardLines } from "./ShopPreorderBits";
import { formatItemPrice, HOME_KITCHEN_CARD_LINE, HOME_KITCHEN_NOTICE, itemPhotoUrl, readinessLabel, SHOP_ITEM_TYPE_LABEL, type ShopItem } from "@/lib/shops/items";
import { shopWords } from "@/lib/shops/shopWords";
import { publicPhotoUrl } from "@/lib/shops/publicShop";
import { shopBrowsePhotoUrl } from "@/lib/shops/browsePhoto";
import { CARD_PHOTO_SMALL_PX, squarePhotoUrl, widePhotoUrl } from "@/lib/declutter/photoSizes";
import { ShopBadgeList, ShopRating, WEEKDAYS } from "./shopsUi";
import { fmtTime, louisianaNow, openStatus } from "@/lib/shops/hours";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enShopsBrowse";
import type { ShopLinks } from "@/lib/shops/links";
import { ShopSocialRow } from "./ShopSocialRow";
import { ShopInitials, shopInitials } from "./ShopInitials";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";

/** A member's read carries storage paths; the public read carries ids only (publicPhotoUrl). */
type Photo = { id: string; kind: ShopPhotoKind; storage_path?: string; photo_ref?: string };
type ItemPhoto = { id: string; storage_path?: string; photo_ref?: string };

/**
 * SHO-163 (Shops audit 12-03): a member's read used to load the ORIGINAL (up to 1920px) into an 80px logo, a 160px
 * cover strip and every ~162px card. It now asks the render endpoint for the size each place draws, as the public
 * page's shop-photo widths and Declutter's squarePhotoUrl do: the cover at its width (its own shape), everything else
 * as a square. A URL that is not a public Storage object keeps the original.
 * SHO-047: a member who is not the owner gets a signed ref per photo, never the path (it starts with the owner's id).
 */
function shopSrc(p: Photo, width: number): string {
  if (p.photo_ref) return shopBrowsePhotoUrl(p.photo_ref, width, p.kind === "cover" ? "wide" : "square");
  if (!p.storage_path) return publicPhotoUrl(p.id, "shop", width);
  const original = shopPhotoUrl(p.storage_path);
  return (p.kind === "cover" ? widePhotoUrl(original, width) : squarePhotoUrl(original, width)) ?? original;
}
/** An item photo: 340 on a card (a 2x phone's half-width card), 640 in the item sheet. */
export function shopItemSrc(p: ItemPhoto, width = CARD_PHOTO_SMALL_PX): string {
  if (p.photo_ref) return shopBrowsePhotoUrl(p.photo_ref, width <= CARD_PHOTO_SMALL_PX ? 320 : width, "square");
  if (!p.storage_path) return publicPhotoUrl(p.id, "item", width <= CARD_PHOTO_SMALL_PX ? 320 : width);
  const original = itemPhotoUrl(p.storage_path);
  return squarePhotoUrl(original, width) ?? original;
}
/** SHO-163: the cover is the page's largest paint, so it is fetched first. */
const COVER_PRIORITY: Record<string, string> = { fetchpriority: "high" };

// SHO-014: "9 AM to 5 PM" / "9 AM a 5 PM" in the member's language.
function hoursText(h: { opens: string; closes: string }): string {
  return tr("shb.hours.range", { opens: fmtTime(h.opens), closes: fmtTime(h.closes) });
}

/**
 * V-454 (audit 12-16): the closed pill is dark text (grey on grey was hard to read), and where the visitor can order,
 * one line under it says closed now does not mean no orders (orders are for a later day anyway).
 */
function OpenNowPill({ hours, orderLater = false, paused }: { hours: ShopHour[]; orderLater?: boolean; paused?: boolean }) {
  const { t } = useLanguage();
  const s = openStatus(hours);
  // SHO-174: a paused shop never reads "Open now" under its own "paused for now" notice.
  if (paused) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-ds-11 font-semibold text-foreground" data-testid="shop-open-status">
        <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" aria-hidden />
        {t("shb.profile.pausedPill")}
      </span>
    );
  }
  if (!s) return null;
  return (
    <>
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-ds-11 font-semibold ${
        // SHO-187: brand tokens (success tint + ink), not Tailwind's emerald.
        s.open ? "bg-[hsl(var(--success-tint))] text-[hsl(var(--success-ink-deep))]" : "bg-muted text-foreground"
      }`}
      data-testid="shop-open-status"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${s.open ? "bg-[hsl(var(--success-ink))]" : "bg-muted-foreground"}`} aria-hidden />
      {s.label}
    </span>
    {!s.open && orderLater && (
      <span className="basis-full text-ds-13 text-muted-foreground" data-testid="shop-order-later">{tr("shb.hours.orderLater")}</span>
    )}
    </>
  );
}

/** One titled card. Titles are upright Montserrat (the app's sans), never the display face. */
export function ShopCard({ id, title, children, action }: { id: string; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-sm" aria-labelledby={id}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 id={id} className="font-sans text-base font-bold not-italic text-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/**
 * The about card, with the shop's "Find us on" row below the text (Social pages, 12-03 L2). Shown when the shop has
 * about text or at least one link; ShopView and PublicShopView both use it so the two pages never drift apart.
 */
export function ShopAboutCard({ title, about, links }: { title: string; about: string; links?: Partial<ShopLinks> | null }) {
  const anyLink = !!links && Object.values(links).some(Boolean);
  if (!about && !anyLink) return null;
  return (
    <ShopCard id="shop-about" title={title}>
      {about ? <p className="text-ds-13 whitespace-pre-line break-words">{about}</p> : null}
      <ShopSocialRow links={links} />
    </ShopCard>
  );
}

export function ShopHero(props: {
  name: string;
  categoryLabel: string;
  areaLabel: string;
  storefront: boolean;
  photos: Photo[];
  /** The SHOP's own rating from its buyers' reviews, only at 3 or more (Shops H9; never the owner's person rating, Q2207). */
  rating?: number | null;
  reviewCount?: number;
  badges: ShopBadges | null | undefined;
  hours: ShopHour[];
  actions?: ReactNode;
  /** A small round control over the cover's top-right corner (the public page's Share, Airbnb-style). */
  coverAction?: ReactNode;
  /** V-454: the visitor can order here, so a closed shop says orders still go in for a later day. */
  orderLater?: boolean;
  /** SHO-174: the shop is paused, so the hours pill says Paused, never "Open now". */
  paused?: boolean;
  /** SHO-166: a shop that sells from home (no storefront) says where pickup is and when the address comes. */
  pickupLine?: boolean;
}) {
  const { t } = useLanguage();
  const cover = props.photos.find((p) => p.kind === "cover");
  const logo = props.photos.find((p) => p.kind === "logo");
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      {/* V-440: with no cover, the shop's category tint and a store mark (the plain gradient read as a photo that failed). */}
      {/* SHO-168: taller from sm up, so a wide screen doesn't crop the cover to a thin strip. */}
      <div className="relative h-40 w-full bg-muted sm:h-56 lg:h-64">
        {cover ? <img src={shopSrc(cover, 1200)} alt="" className="h-full w-full object-cover" {...COVER_PRIORITY} /> : <PhotoPlaceholder icon={Store} seed={props.categoryLabel} className="h-full w-full" />}
        {props.coverAction ? <div className="absolute right-3 top-3">{props.coverAction}</div> : null}
      </div>
      <div className="relative px-4 pb-4">
        <div className="-mt-10 mb-2 flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl border-4 border-card bg-muted shadow-md">
          {logo ? (
            <img src={shopSrc(logo, 160)} alt={t("shb.profile.logoAlt", { name: props.name })} className="h-full w-full object-cover" />
          ) : shopInitials(props.name) ? (
            // V-440: the shop's own initials on a tint, not a grey box with a store icon.
            <ShopInitials name={props.name} className="text-2xl" />
          ) : (
            <Store className="h-8 w-8 text-muted-foreground" aria-hidden />
          )}
        </div>
        {/* SHO-181: the shop's name is the page's heading under "Shop", so screen readers land on it. */}
        <h2 className="font-sans text-xl font-bold not-italic leading-tight text-foreground [overflow-wrap:anywhere]" data-testid="shop-hero-name">
          {props.name}
        </h2>
        <p className="mt-0.5 text-ds-13 font-medium text-primary">{props.categoryLabel}</p>
        <p className="mt-1 flex items-center gap-1 text-ds-13 text-muted-foreground">
          <MapPin className="h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{props.areaLabel}{props.storefront ? ` · ${t("shb.profile.storefront")}` : ""}</span>
        </p>
        {props.pickupLine && !props.storefront && props.areaLabel ? (
          <p className="mt-0.5 text-ds-13 text-muted-foreground" data-testid="shop-hero-pickup">{t("shb.profile.pickupIn", { area: props.areaLabel })}</p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <OpenNowPill hours={props.hours} orderLater={props.orderLater} paused={props.paused} />
          {/* SHO-434: the hero shows the rating line from the first review (same as the browse card), and it jumps to the reviews. */}
          {(props.reviewCount ?? 0) > 0 ? (
            <a href="#shop-reviews" className="inline-flex min-h-11 items-center" data-testid="shop-hero-rating">
              <ShopRating rating={props.rating ?? null} count={props.reviewCount ?? 0} />
            </a>
          ) : null}
        </div>
        <div className="mt-3">
          <ShopBadgeList badges={props.badges} />
        </div>
        {props.actions ? <div className="mt-4 flex flex-wrap gap-2">{props.actions}</div> : null}
      </div>
    </div>
  );
}

export function ShopHoursCard({ hours, storefront }: { hours: ShopHour[]; storefront?: boolean }) {
  // Audit 12-01 #190 (slice): the card titles and the empty line read the dictionary (they were English in Español).
  const { t } = useLanguage();
  if (hours.length === 0) return null;
  const today = louisianaNow(new Date()).weekday;
  // SHO-166: a home maker's days are when orders are ready, not walk-in hours. Left out (an older caller), "Hours".
  const title = storefront === undefined ? t("shb.profile.hours") : storefront ? t("shb.profile.storeHours") : t("shb.profile.orderDays");
  return (
    <ShopCard id="shop-hours" title={title} action={<Clock className="h-4 w-4 text-muted-foreground" aria-hidden />}>
      {storefront === false && <p className="mb-2 text-ds-13 text-muted-foreground" data-testid="shop-hours-ready-line">{t("shb.profile.orderDaysLine")}</p>}
      {/* SHO-168: capped, so at 1440 the day and its hours don't sit ~900px apart. */}
      <dl className="grid max-w-sm grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-ds-13">
        {WEEKDAYS.map((day, i) => {
          const slots = hours.filter((h) => h.weekday === i);
          const isToday = i === today;
          return (
            <div key={day} className="contents">
              <dt className={isToday ? "font-semibold text-foreground" : "text-muted-foreground"}>{t(`shb.day.${i}` as MsgKey)}</dt>
              <dd className={`text-right ${isToday ? "font-semibold" : ""}`}>{slots.length ? slots.map(hoursText).join(", ") : t("shb.hours.closed")}</dd>
            </div>
          );
        })}
      </dl>
    </ShopCard>
  );
}

/** `reportable`: a visitor's view, so each item carries a Report (Shops H2); never on the owner's own shop. */
/**
 * `withOptions`: the items that have option lists (variants, 20261106165310), keyed by id; their price is the lowest
 * offered combination's (shop_items_variant_rollup), so the card says "From $X".
 */
/** S024 (Shops audit 2026-11-12): the items grid was 2 columns at every width, so at 1440 each card was ~760px with a huge
 * photo. Declutter's breakpoints (DECLUTTER_GRID): 2 on a phone, 3 from sm, 4 from lg. The loading skeleton uses it too. */
export const SHOP_ITEMS_GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4";

export function ShopItemsGrid({ items, reportable = false, withOptions, preorders, onOrder, onOpen, orderableIds, onBuyDigital }: {
  items: (Omit<ShopItem, "photos"> & { photos: ItemPhoto[] })[];
  reportable?: boolean;
  /** S026 (Shops audit 11-12): an "Order" button on each card that takes the buyer to that item's row in the order
   * sheet (scrolls to it and focuses its add button). Only where this page has an order sheet. */
  onOrder?: (itemId: string) => void;
  /** S026 (rest): tapping the card's photo or title opens the item sheet (photos, description, options, quantity). */
  onOpen?: (itemId: string) => void;
  /** SHO-154 (12-03): the ids the order can hold (orderableItems). A card outside it (sold out, closed preorder) shows no
   * "Order"; its readiness line already says why. Left out, every card gets "Order", as before. */
  orderableIds?: ReadonlySet<string>;
  /** SHO-154: a download's card reads "Buy" and opens that download's billing step. */
  onBuyDigital?: (itemId: string) => void;
  withOptions?: ReadonlyMap<string, unknown>;
  /** Preorder items (20261108184654), keyed by id: the card says "Preorder · ready by ..." and its goal progress. */
  preorders?: ReadonlyMap<string, ItemPreorder>;
}) {
  const { t } = useLanguage();
  if (items.length === 0) return <p className="text-ds-13 text-muted-foreground">{t("shb.profile.noItems")}</p>;
  const anyHomeKitchen = items.some((i) => i.home_kitchen);
  return (
    <>
      {anyHomeKitchen && (
        // L7 (R.S. 40:4.9 D(1)): the full statement once, above the grid.
        <p className="mb-3 flex gap-1.5 text-ds-12 leading-snug text-muted-foreground" data-testid="home-kitchen-statement">
          <House className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>Items marked home kitchen: {HOME_KITCHEN_NOTICE.charAt(0).toLowerCase() + HOME_KITCHEN_NOTICE.slice(1)}</span>
        </p>
      )}
      <ul className={SHOP_ITEMS_GRID} data-testid="shop-items-grid">
        {items.map((item) => {
          const cover = item.photos[0];
          return (
            <li key={item.id} className="overflow-hidden rounded-xl border border-border bg-background">
              {/* S026: with onOpen the photo opens the item sheet too (a mouse target; the title is the one keyboard stop). */}
              <div
                className={`flex aspect-square w-full items-center justify-center bg-muted${onOpen ? " cursor-pointer" : ""}`}
                onClick={onOpen ? () => onOpen(item.id) : undefined}
                data-item-photo={onOpen ? "" : undefined}
              >
                {cover ? (
                  <img loading="lazy" src={shopItemSrc(cover)} alt="" className="h-full w-full object-cover" />
                ) : (
                  <ShoppingBag className="h-8 w-8 text-muted-foreground" aria-hidden />
                )}
              </div>
              <div className="space-y-0.5 p-2.5">
                {onOpen ? (
                  <InlineTextButton
                    className="flex min-h-11 w-full items-center text-left text-ds-13 font-semibold leading-snug [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-haspopup="dialog"
                    title={item.title}
                    onClick={() => onOpen(item.id)}
                  >
                    {/* S2-032: the clamp sits on a plain span; on the <button> itself a third line leaked through. */}
                    <span className="line-clamp-2" data-item-title="">{item.title}</span>
                  </InlineTextButton>
                ) : (
                  <p className="line-clamp-2 text-ds-13 font-semibold leading-snug [overflow-wrap:anywhere]">{item.title}</p>
                )}
                <p className="text-ds-13 font-bold text-foreground">{withOptions?.has(item.id) ? t("shb.sp.from", { price: formatItemPrice(item.price_cents) }) : formatItemPrice(item.price_cents)}</p>
                {preorders?.get(item.id) && !item.orders_closed ? (
                  <>
                    <p className="text-ds-11 text-muted-foreground">{shopWords(SHOP_ITEM_TYPE_LABEL[item.subtype] ?? t("shb.sp.item"))}</p>
                    <PreorderCardLines preorder={preorders.get(item.id) as ItemPreorder} />
                  </>
                ) : (
                  <p className="text-ds-11 text-muted-foreground">{shopWords(SHOP_ITEM_TYPE_LABEL[item.subtype] ?? t("shb.sp.item"))} · {readinessLabel(item)}</p>
                )}
                {item.home_kitchen && (
                  // L7 on EVERY home-food card, as one compact line; the full words for screen readers.
                  <p className="flex items-center gap-0.5 text-ds-10 tracking-normal text-muted-foreground" data-testid="home-kitchen-notice">
                    <House className="h-3 w-3 shrink-0" aria-hidden />
                    <span className="truncate" aria-hidden>{HOME_KITCHEN_CARD_LINE}</span>
                    <span className="sr-only">{HOME_KITCHEN_NOTICE}</span>
                  </p>
                )}
                {onOrder && item.kind === "digital" && onBuyDigital ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-1.5 w-full text-ds-13 font-semibold"
                    aria-label={t("shb.items.buyAria", { title: item.title })}
                    onClick={() => onBuyDigital(item.id)}
                  >
                    {t("shb.items.buy")}
                  </Button>
                ) : onOrder && (!orderableIds || orderableIds.has(item.id)) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-1.5 w-full text-ds-13 font-semibold"
                    aria-label={t("shb.items.addToOrderAria", { title: item.title })}
                    onClick={() => onOrder(item.id)}
                  >
                    {/* Q3-47 (V-451): the card adds to the ONE order below ("Your order"), not a second way to order. */}
                    {t("shb.items.addToOrder")}
                  </Button>
                )}
                {/* SHO-183: where a tap opens the item's sheet, Report lives in the sheet; a card keeps it only where no sheet
                    opens (a shop not taking orders, the public page signed in), so every visitor can still report. */}
                {reportable && !onOpen && <ShopReportItem itemId={item.id} title={item.title} />}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function ShopGallery({ photos, name }: { photos: Photo[]; /** SHO-189: names each photo for screen readers. */ name: string }) {
  const { t } = useLanguage();
  const gallery = photos.filter((p) => p.kind === "gallery");
  if (gallery.length === 0) return null;
  return (
    <ShopCard id="shop-photos" title={t("shb.profile.photos")}>
      <ul className="grid grid-cols-3 gap-2">
        {gallery.map((p, i) => (
          <li key={p.id} className="aspect-square overflow-hidden rounded-xl bg-muted">
            <img loading="lazy" src={shopSrc(p, 320)} alt={t("shb.profile.galleryAlt", { n: i + 1, name })} className="h-full w-full object-cover" />
          </li>
        ))}
      </ul>
    </ShopCard>
  );
}
