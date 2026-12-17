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
type Photo = { id: string; kind: ShopPhotoKind; storage_path?: string };
type ItemPhoto = { id: string; storage_path?: string };

function shopSrc(p: Photo, width: number): string {
  return p.storage_path ? shopPhotoUrl(p.storage_path) : publicPhotoUrl(p.id, "shop", width);
}
export function shopItemSrc(p: ItemPhoto): string {
  return p.storage_path ? itemPhotoUrl(p.storage_path) : publicPhotoUrl(p.id, "item", 320);
}

// SHO-014: "9 AM to 5 PM" / "9 AM a 5 PM" in the member's language.
function hoursText(h: { opens: string; closes: string }): string {
  return tr("shb.hours.range", { opens: fmtTime(h.opens), closes: fmtTime(h.closes) });
}

/**
 * V-454 (audit 12-16): the closed pill is dark text (grey on grey was hard to read), and where the visitor can order,
 * one line under it says closed now does not mean no orders (orders are for a later day anyway).
 */
function OpenNowPill({ hours, orderLater = false }: { hours: ShopHour[]; orderLater?: boolean }) {
  const s = openStatus(hours);
  if (!s) return null;
  return (
    <>
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-ds-11 font-semibold ${
        s.open ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100" : "bg-muted text-foreground"
      }`}
      data-testid="shop-open-status"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${s.open ? "bg-emerald-600 dark:bg-emerald-300" : "bg-muted-foreground"}`} aria-hidden />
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
}) {
  const { t } = useLanguage();
  const cover = props.photos.find((p) => p.kind === "cover");
  const logo = props.photos.find((p) => p.kind === "logo");
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      {/* V-440: with no cover, the shop's category tint and a store mark (the plain gradient read as a photo that failed). */}
      <div className="relative h-40 w-full bg-muted">
        {cover ? <img src={shopSrc(cover, 1200)} alt="" className="h-full w-full object-cover" /> : <PhotoPlaceholder icon={Store} seed={props.categoryLabel} className="h-full w-full" />}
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
        <p className="font-sans text-xl font-bold not-italic leading-tight text-foreground [overflow-wrap:anywhere]" data-testid="shop-hero-name">
          {props.name}
        </p>
        <p className="mt-0.5 text-ds-13 font-medium text-primary">{props.categoryLabel}</p>
        <p className="mt-1 flex items-center gap-1 text-ds-13 text-muted-foreground">
          <MapPin className="h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{props.areaLabel}{props.storefront ? ` · ${t("shb.profile.storefront")}` : ""}</span>
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <OpenNowPill hours={props.hours} orderLater={props.orderLater} />
          {(props.reviewCount ?? 0) > 0 && props.rating != null ? <ShopRating rating={props.rating} count={props.reviewCount ?? 0} /> : null}
        </div>
        <div className="mt-3">
          <ShopBadgeList badges={props.badges} />
        </div>
        {props.actions ? <div className="mt-4 flex flex-wrap gap-2">{props.actions}</div> : null}
      </div>
    </div>
  );
}

export function ShopHoursCard({ hours }: { hours: ShopHour[] }) {
  // Audit 12-01 #190 (slice): the card titles and the empty line read the dictionary (they were English in Español).
  const { t } = useLanguage();
  if (hours.length === 0) return null;
  const today = louisianaNow(new Date()).weekday;
  return (
    <ShopCard id="shop-hours" title={t("shb.profile.hours")} action={<Clock className="h-4 w-4 text-muted-foreground" aria-hidden />}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-ds-13">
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
                {preorders?.get(item.id) ? (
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
                {reportable && <ShopReportItem itemId={item.id} title={item.title} />}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function ShopGallery({ photos }: { photos: Photo[] }) {
  const { t } = useLanguage();
  const gallery = photos.filter((p) => p.kind === "gallery");
  if (gallery.length === 0) return null;
  return (
    <ShopCard id="shop-photos" title={t("shb.profile.photos")}>
      <ul className="grid grid-cols-3 gap-2">
        {gallery.map((p) => (
          <li key={p.id} className="aspect-square overflow-hidden rounded-xl bg-muted">
            <img loading="lazy" src={shopSrc(p, 320)} alt="" className="h-full w-full object-cover" />
          </li>
        ))}
      </ul>
    </ShopCard>
  );
}
