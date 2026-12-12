/**
 * /declutter/item/:id — one Declutter item (owner mockups 11-01, Mockup 1 computer / Mockup 2 phone): the gallery,
 * then the title with Save and Share beside it, the price with the condition chip, the place line; Make an offer
 * (left) and Buy now (right) with the delivery line under them (OfferPanel, with a bar above the dock on a phone);
 * the seller card with "12+ more items" folded in; "About this item" then Category and Size; ONE pickup block;
 * the public Questions (board 162); Report at the bottom. Two columns from lg.
 * Owner 11-20 (item page polish): from lg the lone back row is gone (a "← Declutter · <Category>" breadcrumb sits
 * above the title) and the GALLERY column is the sticky one, so the left side never sits empty while the details
 * scroll; the condition chip and ONE icon row (Buyer protection, place + porch pickup, listed) replace three stacked
 * lines; titles show in smart title case (displayTitle, display only).
 */
import { lazy, Suspense, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, Clock, Heart, MapPin, MessageCircleQuestion, Share2, ShieldCheck } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useDeclutterOrigin } from "./useDeclutterOrigin";
import { seedItemFromBrowse, seedPhotosFromBrowse } from "./itemSeedFromBrowse";
import { DeclutterItemSkeleton, DeclutterItemUnavailable, isItemId } from "./DeclutterSkeletons";
import {
  fetchItem,
  fetchItemDropState,
  fetchManageState,
  fetchMySales,
  fetchMyItemReview,
  fetchPhotos,
  fetchSoldItemCard,
  fetchWatching,
  photoPublicUrl,
} from "@/lib/declutter/api";
import { bootRead } from "@/lib/declutter/itemPrefetchTake";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice, milesBetween, milesLabel } from "@/lib/declutter/distance";
import { DeliveryEstimateLine } from "./DeliveryEstimateLine";
import {
  CATEGORY_LABEL,
  ConditionChip,
  DeclutterNotice,
  SIZE_LABEL,
  statusHelp,
  sellerStatusLabel,
} from "./declutterUi";
import { isFreeItem } from "./freeItem";
import { Skeleton } from "@/components/ui/skeleton";
import type { DeclutterItem, DeclutterPhoto } from "@/lib/declutter/api";
import { OfferPanel } from "./DeclutterOfferPanel";
import PriceHint from "./DeclutterPriceHint";
import { DeclutterGallery } from "./DeclutterGallery";
import { Detail } from "./DeclutterItemDetail";
import { ITEM_PHOTO_ASPECT, ITEM_PHOTO_BLEED, ITEM_PHOTO_FRAME_BASE } from "./itemPhotoFrame";
import { DeclutterSellerCard } from "./DeclutterSellerCard";
import { DeclutterMovingSaleNote } from "./DeclutterMovingSaleNote";
import { DeclutterItemRows, NewestItemsRow, SimilarToGoneRow, SoldItemCard, goneCategoryWords } from "./DeclutterItemRows";
import { BundleLine, BundleSaveBox, useBundleSummary } from "./DeclutterBundleRow";
import { DeclutterGuestAskReport, DeclutterGuestFreeHow, DeclutterGuestJoin, DeclutterGuestSeller, DeclutterSignedOutOwner, useSignedOutOwner } from "./DeclutterGuest";
import { ItemPickupBlock } from "./ItemPickupBlock";
import { ItemHeaderPrice } from "./ItemHeaderPrice";
import { ItemTotalPickupNote } from "./ItemTotalPickupNote";
import { PriceDropBanner } from "./DeclutterPriceDrop";
import { nextPriceDrop, sellerStateStopsDrops } from "@/lib/declutter/priceDrop";
import { shareListing } from "./DeclutterShareCard";
import { HeldTakeDownButton, PutBackOnSaleButton, ReopenListingButton, useEndedPutBack } from "./DeclutterReopenListing";
import { DeclutterReportListing } from "./DeclutterReportListing";
import { toastWatching } from "./declutterLightActions";
import { useWatchToggle } from "./useWatchToggle";
import { pagePhoto } from "@/lib/declutter/pagePhoto";
import { recordItemView } from "@/lib/declutter/itemViews";
import { ItemViewsCount } from "./ItemViewsCount";
import { buyerPriceLabel, oneItemTotalDollars } from "./BuyerPrice";
import { memberProfilePath, PROFILE_FROM_DECLUTTER } from "@/lib/profileLink/memberProfilePath";
import { PRICE_PAID, TYPE } from "@/components/ui/designScale";
import { SellerTrustBadges } from "./SellerTrustBadges";
import { useAfterPaint } from "./useAfterPaint";
import { listedAgo } from "@/lib/declutter/sellerBadges";
import { displayTitle } from "@/lib/declutter/displayTitle";
import { useTradedFor } from "./useMyTrades";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enItemPage";
import { guestSaveItemHref, rememberPendingDeclutterSave } from "@/lib/declutter/guestSave";
import { wordInLang } from "@/lib/i18n/inLang";

// B67 (DECL-ITEM-SPEED): only the seller sees the manage panel, so its edit flow (sell steps, handover choices)
// loads when it shows, not on every buyer's and guest's cold item page.
// Below the photos and price: the questions list and a past buyer's own notice load after the first screen (critical-path
// budget 12-12; the FTUD batch had put /declutter/item/:id 10 KB over).
const DeclutterQuestions = lazy(() => import("./DeclutterQuestions").then((m) => ({ default: m.DeclutterQuestions })));
const ItemBoughtNotice = lazy(() => import("./ItemBoughtNotice").then((m) => ({ default: m.ItemBoughtNotice })));
const ItemOrderProblemLink = lazy(() => import("./ItemBoughtNotice").then((m) => ({ default: m.ItemOrderProblemLink })));
const SellerListingPanel = lazy(() => import("./DeclutterManageListing").then((m) => ({ default: m.SellerListingPanel })));
// Off the critical path (Q178: the item page went 400 -> 441 KB gz with it eager). The button shows only after its own
// "open to trades" read answers, so loading its chunk alongside that read adds no visible wait.
const ItemTradeOffers = lazy(() => import("./DeclutterTradeOffers").then((m) => ({ default: m.ItemTradeOffers })));
const OfferTradeButton = lazy(() => import("./DeclutterOfferTrade").then((m) => ({ default: m.OfferTradeButton })));
// Q178 (Builder 2, 11-11): the free-item panels (DeclutterFreeClaim.tsx, 26 KB source) load only on a free listing, not on
// every paid item page. The claim panel holds its place with a bone of its own height while its chunk arrives.
// Q178 (11-20): the "In demand" / shop-sale line (#4779) loads on use. It waits on its own read after the page is up and
// draws nothing below its thresholds, so it never needed to ride the item page's first chunk.
const DemandLine = lazy(() => import("./DemandLine").then((m) => ({ default: m.DemandLine })));
// DEC-590: the admin's take-down (a dialog with a reason) loads only for an admin viewing someone else's listing.
const AdminTakeDownLazy = lazy(() => import("@/components/admin/adminReports/DeclutterTakeDown").then((m) => ({ default: m.AdminItemTakeDown })));
const FreeClaimPanelLazy = lazy(() => import("./DeclutterFreeClaim").then((m) => ({ default: m.FreeClaimPanel })));
const FreeRequestsForGiverLazy = lazy(() => import("./DeclutterFreeClaim").then((m) => ({ default: m.FreeRequestsForGiver })));
function FreeClaimPanel({ item }: { item: DeclutterItem }) {
  return (
    <Suspense fallback={<div className="rounded-2xl border border-border bg-card p-4 space-y-2" aria-hidden="true"><Skeleton className="h-11 w-full rounded-full" /><Skeleton className="h-4 w-2/3" /></div>}>
      <FreeClaimPanelLazy item={item} />
    </Suspense>
  );
}
function FreeRequestsForGiver({ item }: { item: DeclutterItem }) {
  return <Suspense fallback={null}><FreeRequestsForGiverLazy item={item} /></Suspense>;
}
// FTU-1763: after the pick, who is coming and when (DeclutterFreeClaim's chunk, loaded only on the giver's own page).
const FreeGiverPicked = lazy(() => import("./DeclutterFreeClaim").then((m) => ({ default: m.FreeGiverPicked })));

export default function ItemView({ itemId }: { itemId: string }) {
  const { user, isAdmin } = useCurrentUser();
  const navigate = useNavigate();
  // F260q (owner 11-11): the item page's own words from the dictionary (enDeclutter.ts / esDeclutter.ts).
  const { t } = useLanguage();
  // Miles from what we already know; this screen never asks for location.
  const { origin: geo } = useDeclutterOrigin();
  // A link whose id is not an item id at all can never load one: say so at
  // once instead of asking the server (and showing a skeleton) first.
  const validId = isItemId(itemId);
  const qc = useQueryClient();
  // DEC-061: from a Browse card the page paints at once from the row Browse already holds; the fresh read replaces it.
  // The answer types are named: inferred from placeholderData, the seed function itself became the data type.
  const item = useQuery<DeclutterItem | null>({ queryKey: ["declutter", "item", itemId], queryFn: (ctx) => fetchItem(itemId, bootRead(ctx)), enabled: validId,
    placeholderData: () => seedItemFromBrowse(qc, itemId) });
  const photos = useQuery<DeclutterPhoto[]>({ queryKey: ["declutter", "item-photos", itemId], queryFn: (ctx) => fetchPhotos([itemId], bootRead(ctx)), enabled: validId,
    placeholderData: () => seedPhotosFromBrowse(qc, itemId) });
  const watching = useQuery({
    queryKey: ["declutter", "watching", user?.id],
    queryFn: () => fetchWatching(user!.id),
    enabled: !!user,
  });
  const ownListing = !!user && item.data?.seller_id === user.id;
  // F359o: the seller whose session ended on their own listing is told so, not shown the guest view.
  const signedOutOwner = useSignedOutOwner(ownListing, !!user);
  // "See what buyers see" (owner 2026-10-30, ?preview=buyer): the seller's own listing as a buyer reads it. The seller's
  // panels and private reads are off, as for anyone else; actions show but only say this is their listing. Only the
  // seller gets it: the same link for anyone else is the ordinary page. No server read changes.
  const [params, setParams] = useSearchParams();
  const preview = ownListing && params.get("preview") === "buyer";
  const [previewPressed, setPreviewPressed] = useState(false);
  // Owner 11-20 #5: "Buyer protection" in the meta row opens the protection words under it (no popover library).
  const [protectionOpen, setProtectionOpen] = useState(false);
  // AUD31-15: the Questions hint's "Make an offer" opens the offer box (OfferPanel's askSignal).
  const [offerAsk, setOfferAsk] = useState(0);
  // DEC-109: a guest's Make offer comes back from sign-up as ?do=offer; the offer box opens once and the param is dropped.
  const wantsOffer = params.get("do") === "offer";
  useEffect(() => {
    if (!wantsOffer || !user || !item.data) return;
    setOfferAsk((n) => n + 1);
    const next = new URLSearchParams(params);
    next.delete("do");
    setParams(next, { replace: true });
  }, [wantsOffer, !!user, !!item.data]);
  const isSeller = ownListing && !preview;
  // Audit 1110 F359e: the owner's listing in an accepted trade said "Someone is buying it"; it says what it is traded
  // for, as the Selling row does (lead 11-08). Read only for the owner of a reserved or sold listing.
  const tradedFor = useTradedFor(isSeller && ["reserved", "sold", "completed"].includes(item.data?.status ?? "") ? user?.id ?? null : null);
  // A failed read hides the drop line (nothing is promised); the item itself still shows.
  const dropState = useQuery({
    queryKey: ["declutter", "item-drop", itemId],
    queryFn: () => fetchItemDropState(itemId),
    enabled: validId && item.data?.status === "live",
  });
  // Board 158: the seller who stopped the drops is never told "Could drop" (same key as the Manage sheet).
  const sellerDrops = useQuery({
    queryKey: ["declutter", "manage", itemId],
    queryFn: () => fetchManageState(itemId),
    enabled: isSeller && item.data?.status === "live",
  });
  // DEC-050: the seller's own sold listing says what it sold for (the paid cart line), not its list price.
  const sales = useQuery({
    queryKey: ["declutter", "sales", user?.id],
    queryFn: () => fetchMySales(user!.id),
    enabled: !!user && isSeller && (item.data?.status === "sold" || item.data?.status === "completed"),
  });
  const review = useQuery({
    queryKey: ["declutter", "my-review", itemId],
    queryFn: () => fetchMyItemReview(itemId),
    // FTUD-169: a held listing (pending_review) reads it too, to say whether the photo check flagged it or didn't finish.
    enabled: isSeller && (item.data?.status === "rejected" || item.data?.status === "removed" || item.data?.status === "pending_review"),
  });
  // DEC-518 review: the seller's own ended listing asks whether it can go back on sale (no haul-away holds it).
  const endedPutBack = useEndedPutBack(user?.id, isSeller && item.data?.status === "ended");
  // Owner mockup 11-01: "12+ more items · check out together" folded into the seller card (the same reads as before).
  const bundle = useBundleSummary(item.data ?? null, user?.id ?? null, !!user && !!item.data && item.data.seller_id !== user.id
    && item.data.status === "live");
  const isWatching = watching.data?.has(itemId) ?? false;
  // SS-5: a new heart says where to find the item again. The heart fills on the tap (Q2018).
  // FTUD-66: a guest's heart came back through sign-up as ?save=1: saved once (with any stored pending save), then
  // the param is dropped so a reload or a shared link never saves again.
  const wantsSave = params.get("save") === "1";
  const saveFromLink = wantsSave && !!user && !!item.data && !ownListing ? itemId : null;
  const toggleWatch = useWatchToggle(user?.id, () => toastWatching(navigate), saveFromLink);
  useEffect(() => {
    if (!wantsSave || !user || !item.data) return;
    const next = new URLSearchParams(params);
    next.delete("save");
    setParams(next, { replace: true });
  }, [wantsSave, !!user, !!item.data]);
  // Owner request 11-05: one view per person, reported once the page has settled; never for the seller's own listing
  // (the server also drops admins, test accounts and test listings). Fire-and-forget: it never holds the page.
  const viewable = !!item.data && !ownListing && (item.data.status === "live" || item.data.status === "reserved");
  const signedIn = !!user;
  useEffect(() => (viewable ? recordItemView(itemId, signedIn) : undefined), [viewable, itemId, signedIn]);
  // Owner 11-07: everything below the item (the seller's badges, "More from this seller", "Similar items") is read
  // only once the item and its photos have painted, never in their loading gate (pages under 2 s; Facebook guests).
  const afterPaint = useAfterPaint(!!item.data && !photos.isLoading);

  // FTUD-139: an item that is gone says whether it sold (the sold card answers) or was taken down, and a sold one
  // offers its category's other items. Same query key as SoldItemCard, so it is one read.
  const goneItem = validId && !item.isLoading && !item.isError && !item.data;
  const goneCard = useQuery({ queryKey: ["declutter", "sold-card", itemId], queryFn: () => fetchSoldItemCard(itemId), enabled: goneItem });

  // Audit 11-10 F316: a malformed link never asks the server for anything (the sold-card RPC answered a 400 for
  // "abc") and says the link is broken, not that the item sold.
  if (!validId) return <DeclutterItemUnavailable notFound more={<NewestItemsRow viewerId={user?.id ?? null} />} />;
  // One gate for the item and its photos: the gallery paints once, never a placeholder that pops into a photo.
  if (item.isLoading || photos.isLoading) return <DeclutterItemSkeleton />;
  if (item.isError || !item.data) {
    // Deep audit 11-22 #19: a failed read is "couldn't load" with Try again, never "No longer available".
    if (item.isError) {
      return <DeclutterItemUnavailable detail={declutterErrorMessage(item.error)} onRetry={() => void item.refetch()}
        more={<NewestItemsRow viewerId={user?.id ?? null} />} />;
    }
    const known = goneCard.isSuccess;
    const sold = known ? goneCard.data : null;
    const catWords = goneCategoryWords(sold?.category);
    return <DeclutterItemUnavailable
      title={!known ? undefined : sold ? wordInLang("ip.gone.soldTitle", "This sold.") : wordInLang("ip.gone.downTitle", "This was taken down.")}
      detail={!known ? undefined : sold ? wordInLang("ip.gone.soldBody", "Someone bought it. Here are similar things for sale.") : wordInLang("ip.gone.downBody", "It's not for sale anymore.")}
      onward={sold?.category && catWords ? { to: `/declutter?cat=${encodeURIComponent(sold.category)}`, label: wordInLang("ip.gone.seeMoreCat", `See more ${catWords}`, { cat: catWords }) } : undefined}
      top={<SoldItemCard itemId={itemId} />}
      more={sold?.category ? <SimilarToGoneRow category={sold.category} itemId={itemId} viewerId={user?.id ?? null} /> : known ? <NewestItemsRow viewerId={user?.id ?? null} /> : null} />;
  }
  const it = item.data;
  // Owner 11-20 #7: the title as shown (smart title case); the stored title and its share text are the seller's own.
  const shownTitle = displayTitle(it.title);
  const categoryName = CATEGORY_LABEL[it.category] ? t(`decl.cat.${it.category}` as MsgKey) : t("decl.cat.other");
  const miles =
    geo.status === "ready" ? milesBetween({ lat: geo.lat, lng: geo.lng }, { lat: Number(it.area_lat), lng: Number(it.area_lng) }) : null;
  // Audit DC-7: the seller's own listing is not "About 52 mi away" from them; no distance on their own page.
  const away = ownListing ? null : milesLabel(miles, geo.status === "ready" && geo.approximate);
  const forSale = it.status === "live" || it.status === "reserved";
  const canAct = !isSeller && forSale;
  // Owner 11-07 (lead: no new messaging path): "Ask the seller" brings the public Questions box into view and focuses it.
  const askSeller = () => {
    const box = document.getElementById("declutter-question");
    box?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    box?.focus({ preventScroll: true });
  };
  // On the page, not a toast: toast.info renders nothing (src/lib/toastPolicy.ts), so Tester 5's press showed no note.
  const noteOwnListing = () => setPreviewPressed(true);
  // DA-6 (Declutter audit 2026-10-30): a member who is not the seller reads an item that is no longer for sale only
  // through a PAID cart line of their own (items read policy, 20261030080020): they bought or claimed it.
  const boughtByMe = !ownListing && !forSale;
  // DEC-050: what a sold listing went for, from the seller's own paid cart line; the list price until that read answers.
  const soldCents = isSeller && (it.status === "sold" || it.status === "completed") ? sales.data?.get(it.id)?.cents ?? null : null;
  const sellerNext: { to: string; label: MsgKey } | null = !isSeller ? null
    : it.status === "draft" ? { to: `/declutter/sell?item=${it.id}`, label: "ip.finishListing" }
    : it.status === "pending_seller_approval" ? { to: "/declutter?tab=selling", label: "ip.reviewIt" }
    : it.status === "reserved" || it.status === "sold" || it.status === "completed" ? { to: "/declutter?tab=selling", label: "ip.seeSale" }
    : null;

  const free = isFreeItem(it);
  const dropped = it.current_price_cents < it.price_cents;
  // Board 4: the next drop only from the real rule (priceDrop.ts), never a promise the server may not keep.
  const planned = dropState.data ? nextPriceDrop({ ...it, ...dropState.data }) : null;
  // The seller's own listing also knows its private lowest price and whether they stopped the drops: one that can't drop says nothing.
  const sellerState = isSeller && sellerDrops.data && sellerDrops.data !== "not_deployed" ? sellerDrops.data : null;
  const drop = planned && !(sellerState && sellerStateStopsDrops(sellerState, it.current_price_cents)) ? planned : null;
  // Owner mockup 11-01: the delivery line sits under Make an offer / Buy now, inside their card.
  // Helpr delivery is offered on every bought item while Declutter is open (the cart's own rule); a free item is
  // claimed, never bought. V-215 (owner 2026-12-11): one line with what delivering THIS item costs; never an all-in total a member reads as the delivery charge ("from $70.20" on a $40 chair, A3-48).
  const deliveredLine = canAct && !free ? <DeliveryEstimateLine size={it.delivery_size} /> : null;
  const actions = (<>
    {/* Owner mockup 11-01: Make an offer (left) and Buy now (right) sit right under the price and place. */}
    {/* The Free section (20261027170717): a free item is claimed, never bought or offered on, and has no price hint. */}
    {canAct && user && (free ? <FreeClaimPanel item={it} /> : <OfferPanel item={it} userId={user.id} askSignal={offerAsk} footer={deliveredLine} />)}
    {/* Declutter trades (owner 10-31): a listing Open to trades also takes one of the buyer's own listings in trade. */}
    {canAct && user && !free && it.status === "live" && <Suspense fallback={null}><OfferTradeButton item={it} userId={user.id} /></Suspense>}
    {/* BUY-16: a guest signs up (or logs in) to buy, offer or ask, and comes back here. */}
    {signedOutOwner && <DeclutterSignedOutOwner />}
    {canAct && !user && !signedOutOwner && <DeclutterGuestJoin free={free} offers={it.accepts_offers !== false} reserved={it.status === "reserved"} trades={!free && it.accepts_trades === true} footer={deliveredLine} />}
  </>);
  const urls = (photos.data ?? []).map((p) => photoPublicUrl(p.storage_path));
  // B67 (DECL-ITEM-SPEED): the frame shows a resized WebP (462 -> 124 KB measured on a live photo), the viewer the original.
  const display = urls.map(pagePhoto);

  // Phone polish C #12 (11-25): heart and share are plain 22px icons on 44px targets, no circle (they were two
  // differently drawn 44px circles; owner 11-21: no circles on header icons).
  const saveShare = (
    <div className="flex shrink-0 items-center gap-1" data-item-save-share="">
      {/* FTUD-66: a guest (most arrive from a Facebook link) gets the heart too; it opens sign-up and saves this item. */}
      {canAct && !user && (
        <Button asChild variant="ghost" size="iconCompact">
          <Link to={guestSaveItemHref(itemId)} onClick={() => rememberPendingDeclutterSave(itemId)} aria-label={t("decl.item.save")} data-item-guest-heart="">
            <Heart className="!h-[22px] !w-[22px]" fill="none" />
          </Link>
        </Button>
      )}
      {canAct && user && (
        <Button
          type="button"
          variant="ghost"
          size="iconCompact"
          aria-pressed={isWatching}
          aria-label={isWatching ? t("decl.item.unsave") : t("decl.item.save")}
          className={isWatching ? "text-[hsl(var(--burnt-sienna))]" : undefined}
          disabled={toggleWatch.isPending}
          onClick={() => (preview ? noteOwnListing() : toggleWatch.mutate({ id: itemId, on: !isWatching }))}
        >
          <Heart className="!h-[22px] !w-[22px]" fill={isWatching ? "currentColor" : "none"} />
        </Button>
      )}
      {/* Area 06b L2: the seller's live listing already has the Share row in its own card; one share control, not two. */}
      {/* DEC-047: only a listing others can open (live or reserved) is shared; a paused, ended or bought one is a dead link. */}
      {forSale && !(isSeller && it.status === "live") && (
        <Button
          type="button"
          variant="ghost"
          size="iconCompact"
          aria-label={t("decl.item.share")}
          onClick={() => shareListing(it)}
        >
          <Share2 className="!h-[22px] !w-[22px]" aria-hidden />
        </Button>
      )}
    </div>
  );

  return (
    <AppPage
      title={shownTitle}
      backTo="/declutter"
      // Owner 11-20 #1: from lg the back arrow no longer sits alone on its own row above an empty gap; the details column
      // carries a "← Declutter · <Category>" breadcrumb instead. A phone keeps its pinned back arrow.
      desktopHidesHeader
      // Owner mockup 11-01: the title is painted once, in the item column with Save and Share beside it; the header
      // keeps back (pinned while the buyer scrolls, DA-9) and the h1 for screen readers.
      phoneHidesTitle
      hidesTitle
      stickyHeader
      // Owner 11-14 (Depop/Vinted audit item 9): the photo runs edge to edge on a phone.
      phoneBleed
    >
      {/* Polish audit 11-27 #124: the buyer-preview banner is the page's first row, one line (its words + the 44px way
          back, audit 1110 F333), not a card mid-page under the price where a seller missed it. */}
      {preview && (
        <div data-item-preview="" className="mb-3 flex min-h-11 items-center justify-between gap-3 border-b border-border pb-2">
          <p className="min-w-0 text-ds-14 font-semibold text-foreground">{t(it.status === "paused" ? "decl.item.previewPaused" : "decl.item.previewTitle")}</p>
          <Button asChild variant="outline" size="sm" className="shrink-0 rounded-full">
            <Link to={`/declutter/item/${it.id}`} data-preview-back="">{t("decl.item.previewBack")}</Link>
          </Button>
        </div>
      )}
      <div className="lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start lg:gap-8">
        {/* Owner 11-20 #2: on a computer the photos stay in view while the details scroll (it was the other way round,
            and the left side sat empty under a short gallery). */}
        <div className="lg:sticky lg:top-4 lg:self-start [[data-guest-public-frame]_&]:lg:top-[84px]" data-item-gallery-column="">
          <div className={ITEM_PHOTO_BLEED} data-item-photo-bleed="">
            {/* DEC-049: a failed photo read says so with Try again, never the empty "no photos" placeholder. */}
            {photos.isError ? (
              <div data-item-photos-error="" className={`${ITEM_PHOTO_FRAME_BASE} ${ITEM_PHOTO_ASPECT.item} flex items-center justify-center p-4`}>
                <ErrorState variant="inline" title={t("ip.photosFailed")} body={t("ip.photosFailedBody")} retryLabel={t("ip.tryAgain")}
                  retryDisabled={photos.isFetching} onRetry={() => void photos.refetch()} />
              </div>
            ) : (
              <DeclutterGallery urls={urls} display={display} category={it.category} title={shownTitle} />
            )}
          </div>
        </div>

        <div className="mt-4 lg:mt-0 min-w-0 space-y-5" data-item-column="">
          <section aria-label={t("decl.item.priceAndCondition")} className="space-y-2">
            <div>
              {/* Owner 11-20 #1: from lg, the way back is a small breadcrumb above the title, each part a link. The page's
                  h1 for that width is here too (the header row that holds it on a phone is not drawn from lg). */}
              <nav aria-label={t("ip.breadcrumb")} data-item-breadcrumb="" className="mb-1 hidden flex-wrap items-center gap-x-1.5 text-ds-13 text-muted-foreground lg:flex">
                <Link to="/declutter" data-item-breadcrumb-home="" className="inline-flex min-h-11 items-center gap-1 font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md">
                  <ArrowLeft className="h-4 w-4" aria-hidden />
                  {wordInLang("nav.declutter", "Declutter")}
                </Link>
                <span aria-hidden>·</span>
                <Link to={`/declutter?cat=${encodeURIComponent(it.category)}`} data-item-breadcrumb-category="" className="inline-flex min-h-11 items-center font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md">
                  {categoryName}
                </Link>
              </nav>
              <h1 className="sr-only max-lg:hidden" data-item-desktop-h1="">{shownTitle}</h1>
              <div className="flex items-start justify-between gap-3">
                {/* The title once (audit #47), with Save and Share beside it (owner mockup 11-01). */}
                <h2 className="min-w-0 text-ds-22 font-bold leading-snug [overflow-wrap:anywhere] lg:text-ds-28" data-item-title="">{shownTitle}</h2>
                {saveShare}
              </div>
            </div>
            {/* The condition chip under the price (board D5, owner mockup 11-01), not again as a Details row. Design
                audit 11-17 #17: price, chip and "Listed 1 week ago" shared one line and "Trades OK" wrapped alone, so the
                price stands alone, the chips (condition, Trades OK) are a row under it, and the age joins the place line. */}
            <div className="space-y-2">
              {/* Owner 11-27 (polish audit #2, "One price, fee included"): a buyer sees ONE price, the total with the fee
                  in it (the item page's one t-xl, ink), the same figure as the card; no "incl. fee" line. The seller
                  still reads their own list price, with who pays the total under it. Free stays burnt sienna. */}
              <p data-item-price="" className="flex flex-col leading-tight">
                {soldCents !== null ? (
                  <span data-item-sold-for="" className={`${TYPE.xl} ${PRICE_PAID}`}>{t("ip.soldFor", { price: formatPrice(soldCents) })}</span>
                ) : boughtByMe && it.current_price_cents > 0 ? (
                  // DEC-057: the buyer's own bought item shows the list price muted, never as what they paid.
                  <span data-item-listed-at="" className="text-ds-15 font-medium tabular-nums text-muted-foreground">{t("ip.listedAt", { price: buyerPriceLabel(it.current_price_cents) })}</span>
                ) : it.current_price_cents > 0 ? (
                  // DEC-051: a buyer holding it at an accepted lower offer sees that price, the list price struck.
                  <ItemHeaderPrice it={it} isSeller={isSeller} dropped={dropped} signedIn={!!user} />
                ) : (
                  <span className="text-ds-28 font-bold tabular-nums text-[hsl(var(--burnt-sienna))]">{buyerPriceLabel(it.current_price_cents)}</span>
                )}
                {/* V-211 (fix queue 12-03): the buyer's one price is the whole pickup total (BuyerPrice.tsx); said once, quietly, only when a pickup way is offered. */}
                {it.current_price_cents > 0 && !isSeller && !boughtByMe && forSale && soldCents === null && <ItemTotalPickupNote itemId={itemId} />}
                {/* Area 06b M9: the seller reads who pays the total ("Buyers pay $26.95 with the fee"), not a bare "incl. fee". */}
                {it.current_price_cents > 0 && isSeller && forSale && (
                  <span data-item-buyers-pay="" className="mt-0.5 text-ds-13 font-medium tabular-nums text-muted-foreground">
                    {t("dsl.item.buyersPay", { amount: oneItemTotalDollars(it.current_price_cents) })}
                  </span>
                )}
              </p>
              <div className="flex flex-wrap items-center gap-2" data-item-chips="">
              <ConditionChip stars={it.condition_stars} />
              {/* Trades audit 11-08 #3: a listing Open to trades says so up front, for guests too. */}
              {it.accepts_trades === true && !free && (
                <span data-item-trades="" className="inline-flex items-center rounded-full border border-border bg-card px-3 py-1 text-ds-13 font-medium text-foreground">{t("decl.card.trades")}</span>
              )}
              </div>
              {/* Exec review 12-07 E10: a guest on a free item reads that asking is a request and the giver picks. */}
              {free && canAct && !user && !signedOutOwner && <DeclutterGuestFreeHow itemId={it.id} />}
            </div>
            {/* Owner 11-20 #5: one tidy row of small icon + words under the condition chip, in place of three stacked
                lines in three styles: Buyer protection (its words open under the row), the place with porch pickup, and
                how fresh the listing is. */}
            <ul data-item-meta="" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-ds-13 leading-snug text-muted-foreground">
              {/* Owner 11-11 (F229): protection only under a paid price, and never on the seller's own page. */}
              {it.current_price_cents > 0 && !isSeller && !boughtByMe && (
                <li data-item-protected="">
                  <Button
                    type="button"
                    variant="ghost"
                    size="inline"
                    aria-expanded={protectionOpen}
                    aria-controls="item-protection"
                    onClick={() => setProtectionOpen((o) => !o)}
                    data-item-protection-toggle=""
                    className="tap-44 gap-1.5 text-ds-13 font-medium text-foreground"
                  >
                    <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                    {t("ip.buyerProtection")}
                    <ChevronDown className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${protectionOpen ? "rotate-180" : ""}`} aria-hidden data-item-protection-chevron="" />
                  </Button>
                </li>
              )}
              {(it.area_label || away || it.porch_ok !== false) && (
                <li data-item-where="" className="inline-flex items-center gap-1.5 [overflow-wrap:anywhere]">
                  <MapPin className="h-4 w-4 shrink-0" aria-hidden />
                  <span>
                    {[it.area_label, away].filter(Boolean).join(" · ")}
                    {/* Owner 11-07: porch pickup where it applies (nothing is charged to pick it up). */}
                    {it.porch_ok !== false && <span data-item-porch-free="">{`${it.area_label || away ? " · " : ""}${t("ip.porchPickup")}`}</span>}
                  </span>
                </li>
              )}
              {/* Owner 11-07 (Vinted review): how fresh the listing is. */}
              {forSale && listedAgo(it.live_at) && (
                <li data-item-listed="" className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4 shrink-0" aria-hidden />
                  {listedAgo(it.live_at)}
                </li>
              )}
            </ul>
            {it.current_price_cents > 0 && !isSeller && !boughtByMe && protectionOpen && (
              <div id="item-protection" data-item-protected-detail="" className="space-y-1 rounded-xl bg-muted/60 px-3 py-2 text-ds-13 text-muted-foreground">
                <p>{t("ip.protected")}</p>
                <p>{t("ip.protected2")}</p>
                {/* FTU-0773 / V-210: the full answer is the Help center's Declutter section. */}
                <Link to="/help#faq-declutter" data-item-protection-how="" className="inline-flex min-h-11 items-center font-semibold text-foreground underline underline-offset-2">
                  {t("ip.protectionHow")}
                </Link>
              </div>
            )}
            {/* Declutter top 5 #3 (owner 11-19): "3 offers this week · 8 people saved this", real counts past a threshold. */}
            {forSale && <Suspense fallback={null}><DemandLine itemId={it.id} offersOn={it.accepts_offers !== false} /></Suspense>}
            {/* Audit 11-30 #83: the views count and the public-page link ran together ("0 viewsSee your public page"):
                two inline-flex boxes with no gap. One row with a gap, wrapping at Bigger text. */}
            {isSeller && (
              <div data-item-seller-meta="" className="flex flex-wrap items-center gap-x-3">
                <ItemViewsCount sellerId={it.seller_id} itemId={it.id} />
                {/* Area 06b M9: the seller's own item page has no seller card; a link to the public page buyers see instead. */}
                <Link to={memberProfilePath(it.seller_id, { from: PROFILE_FROM_DECLUTTER })} data-item-public-page="" className="inline-flex min-h-11 items-center text-ds-13 font-semibold text-primary underline underline-offset-2">
                  {t("dsl.item.publicPage")}
                </Link>
              </div>
            )}
            {drop && (
              <PriceDropBanner lowestCents={drop.lowestCents} at={drop.at} pct={drop.pct} mine={isSeller}
                onMakeOffer={!!user && canAct && !preview && it.accepts_offers !== false && it.status === "live" ? () => setOfferAsk((n) => n + 1) : undefined} />
            )}
          </section>

          {/* The banner's note after a buyer action is pressed stays here, beside the actions it answers. */}
          {preview && previewPressed && (
            <p role="status" className="text-ds-14 font-semibold text-foreground" data-preview-note="">{/* What a pressed Buy or Offer says in the seller's own preview. */}{wordInLang("ip.previewNote", "This is your listing. Buyers can press this; you can't buy your own.")}</p>
          )}

          {/* The Free change (Q2487): the giver sees who asked and picks one. */}
          {isSeller && it.status === "live" && free && <FreeRequestsForGiver item={it} />}
          {isSeller && (it.status === "live" || it.status === "paused") && <Suspense fallback={null}><SellerListingPanel item={it} coverUrl={urls[0] ?? null} onDeleted={() => navigate("/declutter?tab=selling")} /></Suspense>}
          {isSeller && user && it.status === "live" && it.accepts_trades === true && <Suspense fallback={null}><ItemTradeOffers itemId={it.id} userId={user.id} /></Suspense>}
          {isSeller && user && free && (it.status === "sold" || it.status === "reserved") && <Suspense fallback={null}><FreeGiverPicked itemId={it.id} userId={user.id} waiting={it.status === "reserved"} /></Suspense>}
          {isSeller && it.status !== "live" && it.status !== "paused" && (
            <DeclutterNotice title={t("decl.yourListing", { status: sellerStatusLabel(it, tradedFor.get(it.id) ?? null) })}>
              {it.status === "pending_seller_approval" ? t("ip.helpPendingApproval") : statusHelp(it.status)}
              {(it.status === "rejected" || it.status === "removed") && review.data?.review_note ?<p className="mt-1">{t("decl.reviewReason", { note: review.data.review_note })}</p> : null}
              {/* SE-1 (deep audit 2026-10-28): a taken-down listing can come back, from its own page too. */}
              {/* FTUD-169: a held listing says why (flag or unfinished check), how long, and lets her take it down. */}
              {it.status === "pending_review" && (
                <div className="mt-1 space-y-1" data-held-why="">
                  {review.data ? <p>{t(review.data.ai_flagged ? "decl.held.flagged" : "decl.held.unfinished")}</p> : null}
                  <p>{t("decl.held.change")}</p>
                  <div className="mt-2"><HeldTakeDownButton itemId={it.id} /></div>
                </div>
              )}
              {it.status === "withdrawn" && <div className="mt-3"><ReopenListingButton itemId={it.id} /></div>}
              {/* FTUD-50: a listing that wasn't approved comes back to a draft with its photos. */}
              {it.status === "rejected" && <div className="mt-3"><ReopenListingButton itemId={it.id} kind="fix" /></div>}
              {/* DEC-518 review: an ended listing no haul-away holds can go back on sale from its own page too. */}
              {it.status === "ended" && endedPutBack.data?.has(it.id) && <div className="mt-3"><PutBackOnSaleButton itemId={it.id} /></div>}
              {/* DEC-050: each of these says what to do next, with the way to do it. */}
              {sellerNext && (
                <div className="mt-3">
                  <Button asChild variant="outline" size="sm" className="rounded-full">
                    <Link to={sellerNext.to} data-item-seller-next={it.status}>{t(sellerNext.label)}</Link>
                  </Button>
                </div>
              )}
            </DeclutterNotice>
          )}

          {boughtByMe && <Suspense fallback={null}><ItemBoughtNotice itemId={it.id} free={free} /></Suspense>}

          {/* A preview shows what a buyer would press; pressing it only says whose listing this is (the server refuses
              a seller's own listing anyway). Capture: no click or submit reaches the real panels. */}
          {preview ? (
            <div
              className="space-y-5"
              data-item-actions="preview"
              onClickCapture={(e) => { e.preventDefault(); e.stopPropagation(); noteOwnListing(); }}
              onSubmitCapture={(e) => { e.preventDefault(); e.stopPropagation(); noteOwnListing(); }}
            >
              {actions}
            </div>
          ) : actions}

          {/* Owner mockup 11-01: the seller card right under the buttons, with "12+ more items" folded into it. */}
          {!isSeller && user && (
            <DeclutterSellerCard
              sellerId={it.seller_id}
              // Owner pick 1 (11-08): Message moved off the action stack to the seller row. Declutter has no messaging
              // before a sale (lead 11-07: no new messaging path), so it opens the public Questions box, as "Ask the
              // seller" did. FTU-0471 (Q3-44): a question bubble plus the word "Ask", so a sighted buyer never reads it as a
              // private chat.
              action={canAct && !preview ? (
                <Button type="button" variant="outline" size="sm" aria-label={t("decl.item.messageSeller")} data-ask-seller="" className="shrink-0 gap-1.5 rounded-full" onClick={askSeller}>
                  <MessageCircleQuestion className="h-5 w-5" aria-hidden />
                  <span>{t("decl.item.askShort")}</span>
                </Button>
              ) : null}
              extra={<>
                {bundle && canAct ? <BundleLine summary={bundle} /> : null}
                {/* Owner 11-07: trust badges from real data, none when the data is thin (read after paint). */}
                <SellerTrustBadges sellerId={it.seller_id} itemId={it.id} after={afterPaint} />
              </>}
            />
          )}
          {/* Owner 11-07: "Bundle and save" when the seller's bundle discount can apply here. */}
          {!isSeller && user && bundle && canAct && <BundleSaveBox summary={bundle} />}
          {/* BUY-16 + F227/F319: a guest sees a small seller card ("Ann S.", rating), no photo or link. */}
          {!user && <DeclutterGuestSeller itemId={it.id} free={free} />}
          {!isSeller && user && <DeclutterMovingSaleNote itemId={it.id} sellerId={it.seller_id} />}

          {/* Owner mockup 11-01: "About this item" (the description) first, then the Category and Size rows. */}
          <section className="space-y-1" aria-labelledby="declutter-details">
            <h2 id="declutter-details" className="text-base font-semibold">{t("decl.item.about")}</h2>
            {it.description && <p className="pb-1 text-ds-15 whitespace-pre-line [overflow-wrap:anywhere]" data-item-description="">{it.description}</p>}
            <dl className="divide-y divide-border border-t border-border">
              <Detail label={t("decl.item.category")}>{categoryName}</Detail>
              <Detail label={t("decl.item.size")}>{SIZE_LABEL[it.delivery_size] ? t(`decl.size.${it.delivery_size}` as MsgKey) : null}</Detail>
            </dl>
          </section>

          {!free && user && !boughtByMe && <PriceHint category={it.category} conditionStars={it.condition_stars} at={{ lat: Number(it.area_lat), lng: Number(it.area_lng) }} place="this_area" buyer={!isSeller} />}

          {/* Owner mockup 11-01: ONE pickup block, the ways and cities once, identical hours once. */}
          <ItemPickupBlock
            itemId={itemId}
            sellerId={it.seller_id}
            guest={!user}
            porchOk={it.porch_ok !== false}
            deliveryAlways={canAct && !free}
            areaLabel={it.area_label}
            free={free}
            isSeller={isSeller}
            showAddressNote={forSale && !boughtByMe && !(isSeller && free && it.status !== "live")}
            readTimes={forSale}
          />

          {/* V-213: a guest reads the questions and answers too (declutter_guest_item_questions, read-only), and asks after
              logging in (DeclutterGuestAskReport below). */}
          {(user || (canAct && !signedOutOwner)) && (
            <Suspense fallback={null}><DeclutterQuestions itemId={itemId} sellerId={it.seller_id} isSeller={isSeller} canAsk={!!user && canAct && !preview} preview={preview} free={free} onMakeOffer={() => setOfferAsk((n) => n + 1)} offers={!!user && it.accepts_offers !== false && it.status === "live"} guest={!user} listingDown={it.status === "withdrawn"} closed={["sold", "completed", "removed", "rejected", "ended", "sold_elsewhere"].includes(it.status)} /></Suspense>
          )}

          {/* Item B (owner 2026-10-29): listings go live when posted; a member's report is what reaches an admin. */}
          {/* FTU-0788: a buyer's problem with an order goes through Buying, not the moderation report. */}
          {!ownListing && user && (boughtByMe ? <Suspense fallback={null}><ItemOrderProblemLink /></Suspense> : <DeclutterReportListing itemId={itemId} />)}
          {/* DEC-590: an admin who is not the seller can take a listing down from its own page (no report needed). */}
          {isAdmin && !ownListing && it.status === "live" && <Suspense fallback={null}><AdminTakeDownLazy itemId={it.id} title={shownTitle} onDone={() => void qc.invalidateQueries({ queryKey: ["declutter", "item", itemId] })} /></Suspense>}
          {canAct && !user && !signedOutOwner && <DeclutterGuestAskReport />}
        </div>
      </div>
      {/* Owner 11-07: the rows load after the item has painted, and guests see them too (they land here from Facebook). */}
      {/* DEC-042 (deep audit 12-03): "See <name>'s items" scrolls here, so the wrapper is drawn for every non-seller from
          the first paint (before afterPaint too); scrolling to it brings the rows near, which loads them. */}
      {!isSeller && (
        <div id="declutter-more-from-seller" data-item-rows-mount="" className="mt-8 scroll-mt-20">
          {afterPaint ? (
            <DeclutterItemRows item={it} viewerId={user?.id ?? null} bundleSaveShown={!isSeller && !!user && !!bundle?.offer && canAct} from={geo.status === "ready" ? { lat: geo.lat, lng: geo.lng, approximate: geo.approximate } : null} />
          ) : (
            <div className="min-h-48" aria-hidden="true" />
          )}
        </div>
      )}
    </AppPage>
  );
}
