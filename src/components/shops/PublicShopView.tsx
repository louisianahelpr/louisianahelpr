/**
 * /shops/:id for anyone with the link (SH2/SH2b, owner 2026-10-19): no
 * account needed to LOOK; ordering and messaging ask the visitor to sign in
 * or sign up and bring them back here. Reads shops_public_shop only (never
 * the owner id, the pin or the pickup address). Hidden from search engines
 * until the Shops switch opens to everyone: noindex here (after JS) and in
 * api/share.ts (before JS: its meta and X-Robots-Tag). SHO-008: once
 * features_open_to_everyone has 'shops', a found live shop is "index, follow"
 * in both; a paused or missing shop, and any failed read, stay noindex.
 */
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "react-router-dom";
import { Share2 } from "lucide-react";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMemo, useState } from "react";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import PublicShopItemSheet from "./PublicShopItemSheet";
import { PublicShopGuestSoon } from "./PublicShopGuestSoon";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useAuthReady } from "@/hooks/useAuthReady";
import { fetchPublicShop, isPausedShop, isShopId, shareShop, shopLink, type PausedPublicShop, type PublicShop } from "@/lib/shops/publicShop";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopCategoryWord, ShopsNotice, ShopUnavailable } from "./shopsUi";
import { ShopAboutCard, ShopCard, ShopGallery, ShopHero, ShopHoursCard, ShopItemsGrid } from "./ShopProfile";
import ShopFaqs from "./ShopFaqs";
import ShopSpecial from "./ShopSpecial";
import { PublicShopCustomAndFollow, PublicShopReviews } from "./PublicShopExtras";
import ShopPolicies from "./ShopPolicies";
import { ShopReportShop } from "./ShopReport";
import { useLanguage } from "@/lib/i18n/language";
import { useOpenToEveryoneAnswer } from "@/components/landing/useSectionsOpen";
import "@/lib/i18n/enShopsBrowse";
import { hideUnopenedInApp } from "@/lib/hideUnopenedInApp";

const SHOP_PAGE_ROBOTS = "noindex, follow";
/** SHO-008: a found live shop once Shops is open to everyone (api/share.ts SHOP_ROBOTS_OPEN says the same before JS). */
const SHOP_PAGE_ROBOTS_OPEN = "index, follow";

function ShopMeta({ shop, id }: { shop: PublicShop | PausedPublicShop | null | undefined; id: string }) {
  const { t } = useLanguage();
  // null while loading and after any failure: noindex (fails closed).
  const openToEveryone = useOpenToEveryoneAnswer(!!shop);
  const indexable = !!shop && !isPausedShop(shop) && !!openToEveryone?.has("shops");
  usePageMeta({
    title: shop ? t("shb.pub.metaTitle", { name: shop.name }) : t("shb.pub.metaShop"),
    description: shop && !isPausedShop(shop) ? t("shb.pub.metaDesc", { category: shop.category_label ?? t("shb.pub.localShop"), area: shop.area_label }) : t("shb.pub.metaDefault"),
    canonical: shopLink(id),
    robots: indexable ? SHOP_PAGE_ROBOTS_OPEN : SHOP_PAGE_ROBOTS,
  });
  return null;
}

function PublicShopBody({ shop, signedIn }: { shop: PublicShop; signedIn: boolean }) {
  const { t } = useLanguage();
  // SHO-161: the way back keeps the query (?buy=<item> from the app's Buy, ?talk= from a notice), so after signing in the
  // member lands on the same step, not the top of the shop (SHO-411: ?talk=<id> lands back on the chat).
  const { search } = useLocation();
  const back = encodeURIComponent(`/shops/${shop.id}${search}`);
  // S2-038 (Shops audit 2): "From $18" for an item with options, as members read it; an item opens a read-only sheet.
  // FTU-0888: a signed-in member without Shops opens it too (signing in never shows less); its footer says ordering opens soon.
  const withOptions = useMemo(() => new Map(shop.items.filter((i) => i.has_options).map((i) => [i.id, true])), [shop.items]);
  // SHO-171: a preorder card says "Preorder · ready by ...", as members read it, never "Ready the same day".
  const preorders = useMemo(() => new Map(shop.items.flatMap((i) => (i.preorder ? [[i.id, i.preorder] as const] : []))), [shop.items]);
  // SHO-149: a follower notice's ?item=<id> opens that item's sheet (guests; a member's page is ShopView).
  const [openId, setOpenId] = useState<string | null>(() => new URLSearchParams(search).get("item"));
  const opened = shop.items.find((i) => i.id === openId) ?? null;
  // FTU-0884 / FTU-1593 / FTU-0889: while Shops isn't open to everyone, a new account still can't order, so a guest is
  // never promised ordering for signing up. Fails closed: no answer yet, or a failed read, reads "not open".
  const ordersOpen = !!useOpenToEveryoneAnswer(true)?.has("shops");
  return (
    // S2-039 (Shops audit 2): at 1440 the page ran edge to edge (a 1,358px sign-up bar); it keeps a readable width.
    <div className="mx-auto w-full max-w-5xl space-y-4 pb-8" data-public-shop-body="">
      <ShopHero
        name={shop.name}
        categoryLabel={shop.category_label ? shopCategoryWord(shop.category, shop.category_label) : t("shb.pub.localShop")}
        areaLabel={shop.area_label}
        storefront={shop.storefront}
        photos={shop.photos}
        badges={shop.badges}
        rating={shop.rating ?? null}
        reviewCount={shop.review_count ?? 0}
        hours={shop.hours}
        pickupLine={shop.offers_selling}
        coverAction={
          // A plain 44px round button (the tap-target minimum), not <Button size="icon"> (56px swamps a 160px cover).
          <button
            type="button"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-background/90 text-foreground shadow-md backdrop-blur focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t("shb.pub.share")}
            onClick={() => void shareShop(shop)}
          >
            <Share2 className="h-[18px] w-[18px]" aria-hidden />
          </button>
        }
        actions={
          signedIn ? (
            // A member without Shops yet (testers-only today): they can look and share; ordering opens later.
            // SHO-032: the iPhone app says nothing is "coming soon" (owner 10-31, hideUnopenedInApp).
            hideUnopenedInApp() ? null : <p className="w-full rounded-xl bg-muted/70 px-3 py-2.5 text-center text-ds-13 text-muted-foreground">
              {t("shb.pub.opensSoon")}
            </p>
          ) : !ordersOpen ? (
            <PublicShopGuestSoon back={back} />
          ) : (
            // S2-039: sized like other primaries from sm up (not a full-width bar); the text link has a 44px tap area.
            <div className="w-full space-y-1 sm:w-auto">
              <Button asChild className="btn-grad-primary w-full rounded-full sm:w-auto sm:px-8">
                <Link to={`/signup?redirect=${back}`}>{t("shb.pub.signUp")}</Link>
              </Button>
              <p className="text-center text-ds-13 text-muted-foreground">
                {t("shb.pub.member")}{" "}
                <Link className="link-standard inline-flex min-h-11 items-center px-1 font-semibold" to={`/login?redirect=${back}`}>
                  {t("shb.pub.signIn")}
                </Link>
              </p>
              {/* SHO-167: what ordering here is, before the sign-up ask (kept in step with the policy lines, SHO-160). */}
              <p className="text-center text-ds-13 text-muted-foreground" data-testid="public-shop-how">{t("shb.pub.how")}</p>
            </div>
          )
        }
      />
      <ShopSpecial shopId={shop.id} />
      <ShopAboutCard title={t("shb.pub.about")} about={shop.about} links={shop.links} />
      {shop.offers_selling && (
        <ShopCard id="shop-items" title={t("shb.pub.items")}>
          <ShopItemsGrid items={shop.items} reportable={signedIn} withOptions={withOptions} preorders={preorders} onOpen={setOpenId} />
        </ShopCard>
      )}
      {/* SHO-172: shops_public_shop now says whether the shop takes custom orders (takes_custom); a guest is asked to
          sign up to ask, and to follow, and comes back here. */}
      {!signedIn && ordersOpen && <PublicShopCustomAndFollow shop={shop} back={back} />}
      {/* SHO-170: the words of its public buyer reviews, read-only. */}
      <PublicShopReviews shop={shop} signedIn={signedIn} back={back} />
      <ShopHoursCard hours={shop.hours} storefront={shop.storefront} />
      {shop.parishes_served.length > 0 && (
        <ShopCard id="shop-parishes" title={t("shb.pub.parishes")}>
          {/* V-457 (audit 12-16): plain text, not rounded chips that looked tappable and did nothing. */}
          <p className="text-ds-14 text-foreground" data-testid="shop-parishes-list">{shop.parishes_served.join(", ")}</p>
        </ShopCard>
      )}
      <ShopGallery photos={shop.photos} name={shop.name} />
      {/* FTU-0884: its "Paying" line describes a checkout nobody can reach until ordering opens to everyone. */}
      {ordersOpen && <>
      {shop.offers_selling && <ShopPolicies shopId={shop.id} />}
      </>}
      <ShopFaqs shopId={shop.id} />
      <ShopReportShop shopId={shop.id} signedIn={signedIn} />
      {/* FTU-1599: a signed-in member reads an item too (signed in gave less than signed out); a member here can't order
          yet, so the sheet's footer says ordering opens soon, with no sign-up button. */}
      <PublicShopItemSheet item={opened} signupTo={!signedIn && ordersOpen ? `/signup?redirect=${back}` : null} signinTo={signedIn ? undefined : `/login?redirect=${back}`} onClose={() => setOpenId(null)} />
    </div>
  );
}

export default function PublicShopView() {
  const { t } = useLanguage();
  const { id = "" } = useParams();
  const { user } = useAuthReady();
  // A non-uuid id never asks the server (fetchPublicShop answers null for it):
  // it is a link to no shop, so it gets "isn't available", not a retry.
  const shop = useQuery({ queryKey: ["shops", "public", id], queryFn: () => fetchPublicShop(id), enabled: isShopId(id) });
  return (
    // S2-039: the header says "Shop"; the card under it names the shop once (as the member page, S029).
    // Q3-47 (V-445): a link to no shop is titled "Shop not found", not "Shop".
    <AppPage title={!isShopId(id) || (shop.isSuccess && !shop.data) ? t("shb.un.pageTitle") : t("shb.pub.shop")} backTo={user ? "/home" : "/"}>
      <ShopMeta shop={shop.data} id={id} />
      {!isShopId(id) ? (
        <ShopUnavailable />
      ) : shop.isPending ? (
        <div className="space-y-4" role="status" aria-label={t("shb.pub.loading")}>
          <Skeleton className="h-64 w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
        </div>
      ) : shop.isError ? (
        <ShopsNotice title={t("shb.pub.loadFailed")} tone="warn">
          <ReportErrorScreen source="PublicShopView.load" title={t("shb.pub.loadFailed")} />
          <p>{shopsErrorMessage(shop.error)}</p>
          <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void shop.refetch()}>
            {t("shb.pub.retry")}
          </Button>
        </ShopsNotice>
      ) : !shop.data ? (
        <ShopUnavailable />
      ) : isPausedShop(shop.data) ? (
        // S044: a paused shop's shared link says so, not "not found".
        <ShopUnavailable title={t("shb.pub.paused", { name: shop.data.name })} body={t("shb.pub.pausedBody")} />
      ) : (
        <PublicShopBody shop={shop.data} signedIn={!!user} />
      )}
    </AppPage>
  );
}
