/**
 * /declutter — Declutter's own tab (spec rows 1, 2). Section dashboard (owner, 2026-10-19): the shared top bar and
 * Browse | Buying | Selling, Browse leftmost and the default; Wanted and Deliver are sub-views at ?view=.
 * Tabs (src/lib/declutter/tabs.ts): Browse (nearest first, a distance filter in the slide-up sheet, area + miles only:
 * rows 5, 27) · Buying (cart, your offers, purchases) · Selling (your listings with every status in plain words, incl.
 * waiting for a review: row 33; offers on your items; sales waiting to be paid; paid sales and payouts) · Deliver ·
 * Wanted · Free (the live free items nearby, OWN-FREE). Old links (?view=mine|offers|cart) open the tab that now holds
 * them. Hidden unless the 'declutter' switch is on for the member (DeclutterGate).
 */
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { HelprSpinner } from "@/components/ui/HelprSpinner";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AutoLikerOfferRow, SaverOfferLine, useSaverOfferData } from "./SaverOffer";
import { BulkBar, BulkHeading, BulkPick, bulkPickable, useBulkSelect } from "./BulkActions";
import "@/lib/i18n/enDeclTop5";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useFeatureStatus } from "@/hooks/useFeature";
import { useNeedsYouCounts } from "@/lib/needsYouStore";
import { BoughtWhatNext, ListedWhatNext } from "./whatNextOnDemand";
import { YourPageLink } from "@/components/profile/YourPageLink";
import { ManagerWaitingForOkGate } from "./ManagerWaitingForOkGate";
import { fetchMyCart, fetchMySales, fetchOpenFreeRequestCounts, fetchPhotos, fetchDropStates, fetchWatching, photoPublicUrl, withdrawItem } from "@/lib/declutter/api";
import { DECLUTTER_MINE_LABELS, DECLUTTER_TAB_CAPTIONS, declutterMineItems, withSavedSearchesRow } from "./declutterMineItems";
import { SellingHowSteps } from "./SellingHowSteps";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { useSoldPayouts } from "./useSoldPayouts";
import { listingNextStep, listingRowLine } from "./listingStatusLine";
import { ChevronRight, Eye, Search, Tags } from "lucide-react";
import { SellChooserEntry } from "./SellChooserEntry";
import { useTradedFor } from "./useMyTrades";
import type { DeclutterItem } from "@/lib/declutter/api";
import { firstPhotos } from "./DeclutterItemCard";
import { PriceNudgeSummary, priceNudgeItems, usePriceNudgeLink, useSellingNudge } from "./DeclutterPriceNudge";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { useMyDropsTonight } from "./useMyDropsTonight";
import { SectionHeading, SellerHiddenNotice, StrikeCount, useDeclutterTodo } from "./DeclutterTabHeads";
import { BuyingDash, SellingDash, useWarmMineViews, YourMovingSaleCard } from "./DeclutterMineLazy";
import { OrdersUpdating } from "./OrdersUpdating";
import { useUnansweredQuestions } from "./SellerQuestionsToAnswer";
import { liveListingCount } from "@/lib/declutter/liveListingCount";
import { DeliverEntry } from "./DeclutterDeliverEntry";
import { TabletSellRow } from "./TabletSellRow";
import { ItemViewsCount } from "./ItemViewsCount";
import { SectionSettingsButton } from "@/components/sections/AppTopBar";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { SectionSearchBar } from "@/components/sections/SectionSearchBar";
import { SectionCreateFab } from "@/components/sections/SectionCreateFab";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import type { DeclutterBrowseHeader, DeclutterChrome } from "./DeclutterBrowseView";
import type { SectionMineMenu } from "@/components/sections/sectionMine";
import { DeclutterGuestHome } from "./DeclutterGuestHome";
import { SectionScreen } from "@/components/sections/SectionScreen";
import { ExploreSearchEntry } from "@/components/sections/ExploreSearchEntry";
import { sectionByKey } from "@/components/sections/sectionsConfig";
import { SectionActionPill } from "@/components/ui/SectionActionPill";
import { SELL_FREE_PATH } from "@/lib/declutter/sellChooser";
import { SectionTabs, useSectionTab } from "@/components/sections/SectionTabs";
import { tabSwitchParams, withTabHints } from "./declutterTabRow";
import { DeclutterMemberIntro } from "./DeclutterMemberIntro";
import { OLD_DECLUTTER_VIEWS, oldDeclutterView, tabFromOldTabLink, type DeclutterTab, type DeclutterTodo, type OldDeclutterView } from "@/lib/declutter/tabs";
import { OldOffersLinkHint } from "./OldOffersLinkHint";
import { HaulAwayCard, HaulAwayItemActions, HaulAwayItemLine, HaulAwayTooSoonTip } from "./DeclutterHaulAway";
import { DonationReceipts } from "./DeclutterDonate";
import { DeclutterEmptyCard } from "./DeclutterEmptyCard";
// Types only: the predicates (oneTripGroup, haulJobToDelete) come with the lazily loaded haul-away code (Q178).
import type { HaulAwayRow } from "@/lib/declutter/haulAwayParam";
import { useArrivalGate } from "@/hooks/useArrivalGate";
import { DeclutterHomeSkeleton, DeclutterTabBones, ListingsSkeleton, TabSkeleton } from "./DeclutterSkeletons";
import { ListingThumb } from "./ListingThumb";
import { isListingsRow, myItemsQuery, PAST_LISTING, useMyItemsFollowNotices } from "./myItemsQuery";
import { useOpenProblems } from "./useOpenProblems";
import { haulLib, useHaulRowActions } from "./useHaulRowActions";
import { PutBackOnSaleButton, ReopenListingButton, useEndedPutBack } from "./DeclutterReopenListing";
import { untilReload } from "@/lib/loadModule";
import { t, useLanguage } from "@/lib/i18n/language";
import { DECLUTTER_SETTINGS, ListedForYouCard, ListingPrice, ManagerPanelGate, matchesListingSearch, SellingSettingsEntry, SOLD } from "./declutterSellingParts";
import "@/lib/i18n/enDeclutter";

// The delivery screens load on their own (Q178, 2026-10-17): imported statically from two Declutter screens, the shared Helpr task module rode in signed-in-shared and put /posts over its budget.
const DeliverView = lazy(() => import("./DeclutterDeliveryViews").then((m) => ({ default: m.DeliverView })));

// B77 (2026-11-01, "Nothing slow for users"): each tab's code loads on its own (Buying/Selling via DeclutterMineLazy,
// B74), so the first screen downloads only its tab (all tabs statically: 608 KB gz with boot, first draw 5.7 s on
// Slow 4G). src/boot/declutterRoute.ts starts the URL's tab beside the page, so it costs no extra round.
const DeclutterBrowse = lazy(() => import("./DeclutterBrowseView").then((m) => ({ default: m.DeclutterBrowse })));
const WantedView = lazy(() => import("./DeclutterWantedViews").then((m) => ({ default: m.WantedView })));
// Opened from a listing's Manage button (or a price-drop notice), never part of the first screen.
const ManageListingSheet = lazy(() => import("./DeclutterManageListing").then((m) => ({ default: m.ManageListingSheet })));
const FreeView = lazy(() => import("./DeclutterFreeView").then((m) => ({ default: m.FreeView })));
/**
 * FTUD-272: a Selling row's main tap target. With `manage` (a live or paused row, not in Select mode) it opens Manage
 * listing, as the row's ">" does; otherwise it links (a draft to Finish listing, anything else to its item page).
 */
function RowOpen({ manage, to, children }: { manage: (() => void) | null; to: string; children: ReactNode }) {
  const cls = "flex min-w-0 flex-1 items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  if (manage) {
    return <button type="button" className={`${cls} text-left`} onClick={manage} data-listing-open="manage">{children}</button>;
  }
  return <Link to={to} className={cls} data-listing-open="">{children}</Link>;
}

/** Exported for the admin Declutter stage preview (Q2585), which draws Selling on sample data. */
export function MyListingsView({ userId, haulOn, search = "", onClearSearch }: { userId: string; haulOn: boolean; search?: string; onClearSearch?: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  useLanguage(); // the rows' status words follow the member's language (F260q)
  // Audit 1028 D1-8: read again while a listing waits for review, and on every new notice (an approval sends one).
  const mine = useQuery(myItemsQuery(userId));
  useMyItemsFollowNotices(userId);
  // Lead 11-08: a listing that went in a trade reads "Traded for <item>" (the trade sections' own read and key).
  const tradedFor = useTradedFor(userId);
  // Board 26's thumbs and "May drop tonight" line: the same batched reads Browse uses.
  const mineIds = (mine.data ?? []).filter((i) => !PAST_LISTING.has(i.status)).map((i) => i.id);
  const myPhotos = useQuery({ queryKey: ["declutter", "photos", mineIds.join(",")], queryFn: () => fetchPhotos(mineIds), enabled: mineIds.length > 0 });
  const myCover = useMemo(() => firstPhotos(myPhotos.data ?? []), [myPhotos.data]);
  const myDrops = useQuery({ queryKey: ["declutter", "drop-states", mineIds.join(",")], queryFn: () => fetchDropStates(mineIds), enabled: mineIds.length > 0 });
  const dropsTonight = useMyDropsTonight(mine.data ?? [], myDrops.data);
  // Declutter top 5 (owner 11-19): #1 "Send them an offer" under each saved row; #5 bulk actions (Select).
  const saverOffers = useSaverOfferData(userId, mine.data);
  const bulk = useBulkSelect();
  // The Free change (Q2487): each live free listing shows its open asks as "Requests (n)"; read only when there is one.
  // Builder 187: only once someone has asked; a "Requests (0)" button opened a list with nobody in it.
  const anyFreeLive = (mine.data ?? []).some((i) => i.status === "live" && i.current_price_cents === 0);
  const freeAsks = useQuery({ queryKey: ["declutter", "free-request-counts", userId], queryFn: () => fetchOpenFreeRequestCounts(userId), enabled: anyFreeLive });
  // SE-5: a sold listing shows what it SOLD for (the paid line), never its list price; read only when one is sold.
  const anySold = (mine.data ?? []).some((i) => SOLD.has(i.status));
  const sales = useQuery({ queryKey: ["declutter", "sales", userId], queryFn: () => fetchMySales(userId), enabled: anySold });
  // Area 06 L7: a reserved listing's agreed price, from the cart read Selling's checkout box already makes (same key).
  const anyReserved = (mine.data ?? []).some((i) => i.status === "reserved");
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: anyReserved });
  const agreed = new Map((cart.data ?? []).filter((l) => l.my_side === "seller" && l.status === "in_cart" && l.item_id).map((l) => [l.item_id as string, l.price_cents]));
  // #60 + DEC-277: where its payout stands, and what it waits on (useSoldPayouts.ts).
  const { payoutOf, waitOf } = useSoldPayouts(userId, mine.data ?? [], sales.data, anySold);
  // Audit 1b D2-2: a sold listing whose order has an open problem says the money is held.
  const problems = useOpenProblems([...(sales.data?.values() ?? [])].map((s) => s.orderId).filter((id): id is string => !!id), anySold);
  const problemOn = (itemId: string) => {
    const orderId = sales.data?.get(itemId)?.orderId;
    return !!orderId && problems.has(orderId);
  };
  // Haul-away (docs/specs/declutter-haul-away.md): hidden behind its own switch,
  // read by DeclutterHome so the page lands once (Q?declutter-settle).
  const haul = useQuery({
    queryKey: ["declutter", "haul-away", userId],
    enabled: haulOn,
    queryFn: async () => {
      const lib = (await haulLib()) ?? (await untilReload());
      const [all, optedIn] = await Promise.all([lib.fetchHaulAwayState(), lib.fetchHaulAwayOptIns()]);
      // Owner 2026-11-20: only listings the seller asked a haul-away for (plus one already booked or linked).
      const rows = lib.offeredHaulAwayRows(all, optedIn);
      // The items one trip can take, by the same rule as the server's link (isPostable).
      return { rows, optedIn, trip: lib.oneTripGroup(rows), tripMore: lib.oneTripLeftOver(rows) };
    },
  });
  const haulById = useMemo(() => new Map<string, HaulAwayRow>((haul.data?.rows ?? []).map((r) => [r.item_id, r])), [haul.data]);
  const freeIds = useMemo(() => new Set((mine.data ?? []).filter((i) => i.current_price_cents === 0).map((i) => i.id)), [mine.data]);
  // DEC-518 review: an ended listing no haul-away holds (the server decides which) gets "Put back on sale".
  const endedPutBack = useEndedPutBack(userId, (mine.data ?? []).some((i) => i.status === "ended"));
  // FTUD-49: ended, no haul-away holds it, and Put back on sale does not take it (the server's list): it ran all four rounds.
  // A haul-away row read first (when haul-away is on), so a haul-held item never shows these.
  const endedRoundsDone = (item: DeclutterItem) => item.status === "ended" && (!haulOn || haul.isSuccess) && !haulById.get(item.id) && endedPutBack.isSuccess && !endedPutBack.data.has(item.id);
  const { putBack, finishBooking } = useHaulRowActions(haul.data?.rows); // Put back on sale / Finish booking (DEC-541: the job's items)
  // An id, not a snapshot (money review 5): the sheet always shows the freshly read listing.
  const [managingId, setManagingId] = useState<string | null>(null);
  const managing = (mine.data ?? []).find((i) => i.id === managingId) ?? null;
  // CMP-5: opened from the "drop the price?" nudge (the row or the notice's link): Change price, about 15% off filled in.
  const [suggestDrop, setSuggestDrop] = useState(false);
  const openNudge = (id: string) => { setSuggestDrop(true); setManagingId(id); };
  usePriceNudgeLink(mine.data, openNudge);
  // FTU-0867 / FTU-1204: To do's "drops" row opens the first nudged listing; on the whole tab the To do card carries it.
  const nudge = useSellingNudge(mine.data, myDrops, mineIds.length, openNudge);
  // #18: "Take this item off sale?" asks in the app (ConfirmSheet), never window.confirm.
  const [asking, setAsking] = useState<DeclutterItem | null>(null);
  const takeDown = useMutation({
    mutationFn: (itemId: string) => withdrawItem(itemId),
    onSettled: () => setAsking(null),
    onSuccess: () => {
      toast(t("decl.sl.takenDown"));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });

  if (mine.isError) {
    return <ErrorState variant="inline" title={t("decl.sl.loadFail")} body={declutterErrorMessage(mine.error)} onRetry={() => void mine.refetch()} />;
  }
  if (mine.isLoading) return <ListingsSkeleton />;
  const searching = search.trim().length > 0;
  const all = (mine.data ?? []).filter((i) => isListingsRow(i, searching) && !(i.status === "ended" && haulById.get(i.id)?.state === "hauled")); // DEC-556: hauled away = history
  const list = searching ? all.filter((i) => matchesListingSearch(i, search)) : all;
  if (all.length === 0) {
    // Area 06 M15 (11-18): a seller with past listings (taken down, sold, ended) is not new here; "You haven't listed
    // anything yet" was wrong for them.
    const returning = (mine.data ?? []).length > 0;
    return (
      <section className="space-y-2" aria-label={t("decl.sl.yours")}>
        <SectionHeading title={t("decl.sl.yours")} />
        {/* D3 (Cowork audit 2026-10-20): the copy said 'Tap "Sell an item"' with no
            such button on screen (only the top bar's "+"). The action is here, as
            the section's own pill, to the same path as the "+". */}
        {/* Q2639 (audit 1102c R14): the same iconed empty card as "No offers yet" and "Nothing sold yet". */}
        <DeclutterEmptyCard icon={Tags} title={t(returning ? "decl.sl.emptyNow" : "decl.sl.empty")} data-seller-empty=""
          action={<><HideSectionCreateFab /><SectionActionPill className="mt-3" onClick={() => navigate(sectionByKey("declutter").add.path)}>{t("decl.hv.sellOne")}</SectionActionPill></>}>
          {t("decl.sl.emptyBody")}
        </DeclutterEmptyCard>
        {!returning && <SellingHowSteps />}
        {/* Q2667: a donation that took the last item still shows its receipt (HaulAwayCard, below, is not drawn here). */}
        {haulOn && <DonationReceipts />}
      </section>
    );
  }
  // Owner 11-13: a search that finds none of the seller's own listings says so here, with Clear; it never opens Browse.
  if (searching && list.length === 0) {
    return (
      <section className="space-y-2" aria-label={t("decl.sl.yours")} data-selling-search-empty="">
        <SectionHeading title={t("decl.sl.yours")} />
        {/* M5 (iOS audit 11-16): the shared empty card, not a dashed box of its own. */}
        <DeclutterEmptyCard icon={Search} title={t("decl.sl.noMatch", { q: search.trim() })}
          action={onClearSearch && (
            <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onClearSearch} data-selling-search-clear="">
              {t("decl.sl.clear")}
            </Button>
          )}>{null}</DeclutterEmptyCard>
        {/* FTUD-105: a search never hides the donation receipts (a seller looking for one types its item). */}
        {haulOn && <DonationReceipts />}
      </section>
    );
  }
  return (
    <section className="space-y-3" aria-label={t("decl.sl.yours")}>
      <BulkHeading title={searching ? t("decl.sl.yours") : t("decl.sl.yoursN", { n: liveListingCount(all) })} items={list} bulk={bulk} action={!searching && <SectionActionPill onClick={() => navigate(sectionByKey("declutter").add.path)}>{t("decl.hv.sellOne")}</SectionActionPill>} />
      {/* Deep audit 11-22 #53: what the search found, right under the search box (the rest of the tab steps aside). */}
      {searching && <p role="status" className="text-ds-13 text-muted-foreground" data-selling-search-count="">
        {t(list.length === 1 ? "decl.sl.matchOne" : "decl.sl.matchMany", { n: list.length, q: search.trim() })}</p>}
      {!searching && list.filter((i) => i.status === "draft").length > 1 && (
        <p className="text-ds-13"><Link className="underline" to="/declutter/sell?mode=bunch" data-list-all-drafts="">{t("decl.sl.allDrafts")}</Link></p>
      )}
      {/* FTUD-105: the receipts stay on screen during a search (HaulAwayCard, which carries them, steps aside). */}
      {haulOn && searching && <DonationReceipts />}
      {haulOn && !haul.isError && !searching && (
        <HaulAwayCard group={haul.data?.trip ?? []} moreCount={haul.data?.tripMore ?? 0} pausedCount={list.filter((i) => i.status === "paused" && !!haul.data?.optedIn.has(i.id)).length} />
      )}
    {haulOn && haul.isError && (
      <ErrorState variant="inline" title={t("decl.sl.haulFail")} body={declutterErrorMessage(haul.error)} onRetry={() => void haul.refetch()} />
    )}
      {haulOn && !haul.isError && <HaulAwayTooSoonTip rows={haul.data?.rows ?? []} isFree={(id) => freeIds.has(id)} />}
      {/* Polish audit 11-27 #11: the "drop the price?" nudge once above the list, not on every row. */}
      {!searching && !anySold && <SellingHowSteps />}
      {!searching && <PriceNudgeSummary due={priceNudgeItems(list, myDrops.data, nudge.ids)} onOpen={openNudge} hidden={nudge.onWholeTab} />}
      {/* Board 26: one card of rows; each row = thumb (the Browse card's photo or category icon), title, ONE status
          line, the price in money ink; the actions sit at the row's right end from sm up (owner 2026-10-28). */}
      <ul className="divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-card" data-selling-list="">
        {list.map((item) => {
          const drop = dropsTonight.has(item.id);
          const thumb = myCover.get(item.id);
          const next = listingNextStep(item, sales.data?.get(item.id)?.cents, payoutOf(item.id), problemOn(item.id), tradedFor.get(item.id) ?? null, waitOf(item.id));
          const statusLine = listingRowLine(next, drop);
          // Polish audit 11-27 #11: a live or paused row has one control (the Manage chevron), so it sits on the row's
          // right at every width; drafts and listings in review keep their labelled buttons under the row on a phone.
          const oneControl = (item.status === "live" || item.status === "paused") && !haulById.get(item.id);
          // Polish audit 11-27 #129: in Select mode a tickable row shows only its checkbox, photo, title and price (the
          // bulk bar acts on it); its own Manage chevron, haul actions and saver-offer line wait until Done.
          const picking = bulk.selecting && bulkPickable(item);
          // Audit 12-1 #54: a free listing's "Requests (n)" pill squeezed the title to "S…"; one-control rows give it its own line.
          const asks = item.status === "live" && item.current_price_cents === 0 ? (freeAsks.data?.get(item.id) ?? 0) : 0;
          const requestsPill = asks > 0 ? (
            <Button asChild variant="outline" size="sm"><Link to={`/declutter/item/${item.id}#free-requests`} data-free-request-count="">{t("decl.sl.requests", { n: asks })}</Link></Button>
          ) : null;
          return (
          <li key={item.id} className="space-y-2 px-4 py-3" data-listing-row="">
            <div className={oneControl ? "flex items-center gap-2" : "flex flex-col gap-3 sm:flex-row sm:items-center"}>
              <BulkPick item={item} selecting={bulk.selecting} picked={bulk.picked.has(item.id)} onToggle={() => bulk.toggle(item.id)}>
              {/* NIGHT-SELL-Sellinglist-4 (night audit 10-30): at 375 the title takes two lines and the row itself opens the
                  item (a draft's opens Finish listing), so View is only a button from sm up.
                  FTUD-272 (12-11): a live or paused row opened the public page while its ">" opened Manage, two places
                  for one row. Both open Manage now (Preview inside it shows the public page); in Select mode the row
                  keeps its link, as the tick does the picking. */}
              <RowOpen
                manage={!picking && (item.status === "live" || item.status === "paused") ? () => { setSuggestDrop(false); setManagingId(item.id); } : null}
                to={item.status === "draft" ? `/declutter/sell?item=${item.id}` : `/declutter/item/${item.id}`}
              >
                <ListingThumb row path={thumb} category={item.category} />
                <div className="min-w-0 flex-1">
                  {/* Audit 12-1 #39: the title wraps to two lines (cut at ~13 characters at 375, similar listings looked alike). */}
                  <p className="line-clamp-2 break-words text-ds-15 font-semibold" title={item.title}>{item.title}</p>
                  {/* Polish audit 11-27 #11: a live or paused row's status and views share ONE line (the status ends in an
                      ellipsis, its full words stay on title); a row that asks the seller to act keeps two lines. */}
                  <div className={oneControl ? "flex min-w-0 items-center gap-2" : undefined} data-listing-meta="">
                  <p data-listing-status={item.status} title={statusLine}
                    data-next-step={drop ? undefined : next.who}
                    className={`${oneControl ? "min-w-0 truncate" : "line-clamp-2"} text-ds-13 ${drop ? "font-medium text-[hsl(var(--sienna-ink))]" : next.who === "you" ? "font-medium text-foreground" : "text-muted-foreground"}`}
                  >
                    {statusLine}
                  </p>
                  {/* Owner request 11-05: how many people saw it (unique, the seller only). */}
                  {/* FTUD-278: and saves and days listed (live and paused rows). */}
                  {item.status !== "draft" && <ItemViewsCount sellerId={userId} itemId={item.id} className={oneControl ? "shrink-0" : ""}
                    saves={saverOffers.saves?.get(item.id)} listedAt={item.status === "live" || item.status === "paused" ? item.live_at : null} />}
                  </div>
                </div>
                <ListingPrice item={item} sold={sales.data?.get(item.id)?.cents} agreed={agreed.get(item.id)} />
              </RowOpen></BulkPick>
              {!picking && (
              <div className={oneControl ? "flex shrink-0" : "flex flex-wrap gap-2 sm:shrink-0 sm:justify-end"} data-listing-actions="">
                {item.status === "draft" ? (
                  <Button type="button" size="sm" aria-label={t("decl.sl.finishAria", { title: item.title })} onClick={() => navigate(`/declutter/sell?item=${item.id}`)}>
                    {t("decl.sl.finish")}
                  </Button>
                ) : !oneControl ? requestsPill : null}
                {/* Polish audit 11-27 #11: one control per live or paused row, a chevron that opens Manage; Preview and
                    Share (owner request 11-05) are rows inside it, not two more icon buttons on every row. */}
                {/* A listing in review has no Manage sheet, so it keeps its own Preview (LEAD-ONE-PREVIEW). */}
                {item.status === "pending_review" && (
                  <Button asChild variant="outline" size="iconCompact" className="rounded-full" data-listing-preview="">
                    <Link to={`/declutter/item/${item.id}?preview=buyer`} aria-label={t("decl.sl.previewAria", { title: item.title })}><Eye aria-hidden /><span className="sr-only">{t("decl.sl.preview")}</span></Link>
                  </Button>
                )}
                {(item.status === "live" || item.status === "paused") && (
                  <Button type="button" variant="ghost" size="iconCompact" className="-mr-2 rounded-full text-muted-foreground" data-listing-manage=""
                    aria-label={t("decl.sl.manageAria", { title: item.title })} onClick={() => { setSuggestDrop(false); setManagingId(item.id); }}>
                    <ChevronRight aria-hidden className="h-5 w-5" />
                  </Button>
                )}
                {item.status === "ended" && !haulById.get(item.id) && endedPutBack.data?.has(item.id) && (
                  <PutBackOnSaleButton itemId={item.id} quiet />
                )}
                {/* FTUD-49: an ended listing that ran all four rounds (no haul-away holds it, no Put back) was a dead row:
                    it can be listed again as a fresh listing, or taken down. */}
                {endedRoundsDone(item) && (
                  <>
                    <ReopenListingButton itemId={item.id} quiet kind="again" />
                    <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={takeDown.isPending} data-ended-take-down=""
                      aria-label={t("decl.sl.takeDownAria", { title: item.title })} onClick={() => { setAsking(item); }}>
                      {t("decl.sl.takeDown")}
                    </Button>
                  </>
                )}
                {(item.status === "draft" || item.status === "pending_review") && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={takeDown.isPending}
                    aria-label={t(item.status === "draft" ? "decl.sl.deleteAria" : "decl.sl.takeDownAria", { title: item.title })}
                    onClick={() => setAsking(item)}
                  >
                    {item.status === "draft" ? t("decl.sl.delete") : t("decl.sl.takeDown")}
                  </Button>
                )}
                {haulOn && (
                  <HaulAwayItemActions
                    row={haulById.get(item.id)} rows={haul.data?.rows} shown={list}
                    onFinishBooking={(row) => finishBooking.mutate(row)}
                    onPutBack={(row) => putBack.mutate(row)}
                    pending={putBack.isPending || finishBooking.isPending}
                  />
                )}
              </div>
              )}
            </div>
            {oneControl && !picking && requestsPill && <div className="pl-[68px]" data-free-request-line="">{requestsPill}</div>}
            {/* FTUD-49: an ended row says why it came off sale. */}
            {item.status === "ended" && !haulById.get(item.id) && endedPutBack.isSuccess && (
              <p className="text-ds-13 text-muted-foreground" data-ended-why="">{t(endedRoundsDone(item) ? "decl.end.whyRounds" : "decl.end.whyOther")}</p>
            )}
            {haulOn && !picking && <HaulAwayItemLine row={haulById.get(item.id)} itemId={item.id} itemStatus={item.status} optedIn={!!haul.data?.optedIn.has(item.id)} />}
            {!picking && <SaverOfferLine item={item} saves={saverOffers.saves?.get(item.id) ?? 0} lastSend={saverOffers.sends?.get(item.id)}
              floors={saverOffers.floors} onChangePrice={() => { setSuggestDrop(false); setManagingId(item.id); }} />}
          </li>
          );
        })}
      </ul>
      {bulk.selecting && <BulkBar items={list} picked={bulk.picked} onDone={bulk.stop} onKeep={bulk.keep} />}
      <ConfirmSheet open={!!asking} title={asking?.status === "draft" ? t("decl.sl.deleteQ") : t("decl.sl.takeDownQ")}
        confirmLabel={asking?.status === "draft" ? t("decl.sl.delete") : t("decl.sl.takeDown")} pending={takeDown.isPending} testId="declutter-take-down" destructive={asking?.status === "draft"}
        onConfirm={() => asking && takeDown.mutate(asking.id)} onClose={() => setAsking(null)}>
        {asking?.status === "draft" ? t("decl.sl.draftWords") : t("decl.sl.takeDownWords")}
      </ConfirmSheet>
      {managing && (
        <Suspense fallback={null}>
        <ManageListingSheet
          key={managing.id}
          item={managing}
          coverUrl={myCover.get(managing.id) ? photoPublicUrl(myCover.get(managing.id)!) : null}
          startOn={suggestDrop ? "price" : "menu"}
          suggestDrop={suggestDrop}
          autoOffer={managing.status === "live" && managing.current_price_cents >= 200
            ? <AutoLikerOfferRow item={managing} pct={saverOffers.auto?.get(managing.id) ?? null} /> : undefined}
          open
          onOpenChange={(o) => {
            if (!o) setManagingId(null);
          }}
        />
        </Suspense>
      )}
    </section>
  );
}

/**
 * Selling (owner, 2026-10-18; boxes 2026-10-19): your listings, the offers on
 * your items, sales waiting for the buyer to pay, and paid sales (pickup,
 * handover, payout), under SellingDash's status boxes.
 */
// Board 80: opens once after a publish (router state from DeclutterSellView).
function SellingView({ userId, haulOn, movingOutOn, todo, search, onClearSearch }: { userId: string; haulOn: boolean; movingOutOn: boolean; todo: DeclutterTodo | null; search: string; onClearSearch: () => void }) {
  const searching = search.trim().length > 0;
  return (
    // Q2562: a flex gap, not space-y-6 (space-y gave the child after the display:none Sell row a 24px margin).
    <div className="flex flex-col gap-6">
      {/* Owner 2026-11-04: the seller's page link (every listing shows there), with Copy and Share. Owner request
          11-05 ("mine is kind of hidden"): it leads the tab. F127 (UI audit 11-09, lead 11-09): one slim line
          ("Your page · Copy · Share"), not a third full card; Home and You keep the card. */}
      {/* Deep audit 11-22 #53: while the seller searches their listings, only the matches show. */}
      {!searching && <>
        <YourPageLink slim />
        <ListedWhatNext />
        <ListedForYouCard userId={userId} />
        <ManagerWaitingForOkGate userId={userId} />
        <ManagerPanelGate only="status" />
        <TabletSellRow userId={userId} />{movingOutOn && <Suspense fallback={null}><YourMovingSaleCard userId={userId} /></Suspense>}
      </>}
      <Suspense fallback={<DeclutterTabBones />}><SellingDash
        todo={todo}
        userId={userId}
        searching={searching}
        listings={
          <div className="space-y-6">
            <MyListingsView userId={userId} haulOn={haulOn} search={search} onClearSearch={onClearSearch} />
            {!searching && <>
            {/* Owner 2026-10-30: "More ways to sell" is ONE row that opens "What do you want to sell?" (the chooser holds
                every way: a bunch, a moving out sale, free, a Helpr lists it, a Wanted), never a second list of them. */}
            <section aria-label={t("decl.hv.moreWays")} data-sell-more="">
              <div className="overflow-hidden rounded-[20px] border border-border bg-card">
                <SellChooserEntry movingOutOn={movingOutOn} />
              </div>
            </section>
            </>}
          </div>
        }
        promos={<>
          {/* Audit 11-10 F399: "Let a friend sell for you" is a promo until used, so it waits under the to-dos. FTU-0844:
              it and Deliver for pay wait for a first listing (SellingDash), so a newcomer sees Sell an item first. */}
          <ManagerPanelGate only="setup" />
          <DeliverEntry />
        </>}
        settings={<>
          {/* Owner 2026-10-30: the seller's settings moved to /declutter/settings, behind the gear that ends the tabs row
              (Jobs' pattern). This one row keeps them findable from where they used to be, under the lists. */}
          <SellingSettingsEntry />
        </>}
      /></Suspense>
    </div>
  );
}

const MINE_TABS = ["buying", "selling", "deliver"] as const; // Deliver tab: owner 2026-10-28
// The Wanted tab (owner 2026-10-28, "Both": the tab AND Browse's bottom link), only while 'declutter_wanted' is on.
// The Free tab, last, next to Wanted (OWN-FREE, owner via the lead 2026-10-30): for everyone, as the Free section is.
const MINE_TABS_FREE = [...MINE_TABS, "free"] as const;
const MINE_TABS_WITH_WANTED = [...MINE_TABS, "wanted", "free"] as const;

/**
 * BUY-16: a signed-out visitor (DeclutterGate lets one in only while Declutter is open to everyone) gets Browse alone
 * (DeclutterGuestHome). DeclutterPage draws DeclutterHomeEntry, which loads this file for a member only (Q2705).
 */
export default function DeclutterHome() {
  const { user, isLoading } = useCurrentUser();
  if (user) return <DeclutterMemberHome />;
  if (isLoading) return <DeclutterHomeSkeleton />;
  return <DeclutterGuestHome />;
}

function DeclutterMemberHome() {
  const { user } = useCurrentUser();
  const desktop = useIsWebDesktop();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  // W14: "Wanted" exists only while its own switch is on for this member.
  // The tab row waits for that answer (Q?declutter-settle): painted before it,
  // the Wanted tab arrived ~20 ms later and, at 375, wrapped the row onto a
  // third line that pushed the whole view 46px down. DeclutterPage starts the
  // read alongside the 'declutter' one, so the wait is usually nothing.
  const wanted = useFeatureStatus("declutter_wanted");
  // The haul-away and moving-out switches shape My listings the same way, so
  // they are read here and waited for with it (one paint, no late card).
  const haulAway = useFeatureStatus("declutter_haul_away");
  const movingOut = useFeatureStatus("declutter_moving_out");
  // The Buying / Selling badges (what needs the member) are read with the
  // switches and waited for with them: a count landing after the tab row
  // painted would widen its tab and could re-wrap the row (Q?declutter-settle).
  // The same reads fill the Buying and Selling tabs, so those open filled.
  const { todo, settled: todoSettled } = useDeclutterTodo();
  const needsYou = useNeedsYouCounts(user?.id);
  // The questions read is waited for with the tab row (Selling's "To answer" chip counts it).
  const questions = useUnansweredQuestions(user?.id);
  // Owner request 11-05: Selling's number is how many items are for sale; its to-dos stay as a dot beside it. The same
  // cached read useUnansweredQuestions makes (and the tab row already waits for), so nothing new is fetched.
  const mineForCount = useQuery({ ...myItemsQuery(user?.id ?? ""), enabled: !!user?.id });
  const forSale = mineForCount.data ? liveListingCount(mineForCount.data) : undefined;
  // FTU-1058: My Declutter names Saved, so a returning buyer finds it without scrolling to the end of Buying. The same
  // cached read as the hearts and the Saved list (["declutter", "watching", id]).
  const savedIds = useQuery({ queryKey: ["declutter", "watching", user?.id ?? ""], queryFn: () => fetchWatching(user?.id ?? ""), enabled: !!user?.id });
  const savedCount = savedIds.data?.size ?? 0;
  const tabsReady = useArrivalGate(true, wanted.settled && haulAway.settled && movingOut.settled && todoSettled && questions.settled);
  const wantedOn = wanted.on;
  const [sectionTab] = useSectionTab<DeclutterTab>(wantedOn ? MINE_TABS_WITH_WANTED : MINE_TABS_FREE);
  const asked = params.get("view");
  const legacy = OLD_DECLUTTER_VIEWS.includes(asked as OldDeclutterView) ? (asked as OldDeclutterView) : null;
  // ?view= is the pre-2026-10-19 address (still in sent notifications and
  // emails): mine|offers|cart open their tab; deliver and wanted stay sub-views
  // (Wanted only while its switch is on; its tab is hidden, owner 2026-10-19).
  const subView: "deliver" | "wanted" | null = asked === "deliver" ? "deliver" : asked === "wanted" && wantedOn ? "wanted" : null;
  // DEC-517 (deep audit 12-03): the manager invite notice linked to ?tab=managing, a tab that never existed (Browse
  // opened). Its Accept / Decline card is on Selling, so such a link opens Selling and is rewritten to it.
  const fromView: DeclutterTab | null = legacy ? oldDeclutterView(legacy, todo) : asked === "buying" || asked === "selling" ? asked : tabFromOldTabLink(params.get("tab"));
  const view: DeclutterTab = subView ?? fromView ?? sectionTab;
  // An old ?view= link is rewritten to ?tab= once the badges' reads are in
  // (they decide which side an offers/cart link meant), keeping its other params and its router state
  // (audit posting 1030 #3: dropping it closed "Your listing is live" before it opened).
  useEffect(() => {
    if (!fromView || !tabsReady) return;
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.delete("view");
      if (fromView === "browse") next.delete("tab");
      else next.set("tab", fromView);
      return next;
    }, { replace: true, state: location.state });
  }, [fromView, tabsReady, setParams, location.state]);
  useWarmMineViews(view === "buying" || view === "selling" ? view : null);
  const { t: tr } = useLanguage();
  // Owner 11-13: on Selling the bar searches the seller's own listings in place (it used to open Browse and search
  // everyone's). The words belong to the tab they were typed on, so switching tabs clears them (OWNER-DECISIONS 11-13).
  // Kept with the tab it was typed on, and reset the moment the tab changes (the tab row, My Declutter or a link).
  const [mineSearch, setMineSearch] = useState<{ tab: DeclutterTab; q: string }>({ tab: view, q: "" });
  if (mineSearch.tab !== view) setMineSearch({ tab: view, q: "" });
  const sellingQ = mineSearch.tab === view ? mineSearch.q : "";
  const setSellingQ = (q: string) => setMineSearch({ tab: view, q });
  if (!user) return null;
  if (!tabsReady) return <DeclutterHomeSkeleton tab={view} />; // DEC-039: the bones of the tab the link opens
  // FTUD-40: a tab switch also drops the order, offer and chat links (tabSwitchParams), so the tab stays put.
  const goTab = (v: string) => setParams((p) => tabSwitchParams(p, v), { replace: true });
  // Owner 11-11 (F363/F396): the Buying and Selling badges are the Home To-do count (the bottom bar's), by side.
  const lists: Array<{ value: Exclude<DeclutterTab, "browse">; label: string; labelKey: `decl.tab.${Exclude<DeclutterTab, "browse">}`; count?: number; quiet?: number }> = [
    { value: "buying", label: "Buying", labelKey: "decl.tab.buying", count: needsYou.declutterBuying },
    { value: "selling", label: "Selling", labelKey: "decl.tab.selling", quiet: forSale, count: needsYou.declutterSelling },
    { value: "deliver", label: "Deliver", labelKey: "decl.tab.deliver" },
    ...(wantedOn ? [{ value: "wanted" as const, label: "Wanted", labelKey: "decl.tab.wanted" as const }] : []),
    { value: "free", label: "Free", labelKey: "decl.tab.free" },
  ];
  // PHONE (owner 11-08, the Vinted header): the bar is "Search Declutter" (Filters inside it on Browse) with the bell
  // and the photo; under it Browse's category chips, or a list's name and the way back. Buying, Selling and the rest,
  // with their to-do counts, and the settings live in "My Declutter" under the photo; Sell is the floating pill.
  // DESKTOP keeps its row: the tabs, then Browse's search, filters and map, and the gear last (Jobs, owner 2026-10-30).
  const mine: SectionMineMenu = { title: tr("decl.myDeclutter"),
    // FTU-1058: Saved sits under Buying (it is Buying's last list), only while something is saved.
    items: declutterMineItems(lists.map((l) => ({ ...l, label: tr(DECLUTTER_MINE_LABELS[l.value] ?? l.labelKey), caption: tr(DECLUTTER_TAB_CAPTIONS[l.value]) })), savedCount, (n) => tr("decl.mine.saved", { n })),
    settings: { label: DECLUTTER_SETTINGS.label, to: DECLUTTER_SETTINGS.path },
  };
  // The tab row's tabs, on desktop and (F153) on a phone: Selling's to-dos are a dot beside its for-sale count.
  // Design audit 11-17 #24: Buying's to-dos were a rose pill beside Selling's plain number and dot (three styles in one
  // row). Every Declutter to-do is the dot now; a plain muted number is only ever a quiet count.
  const tabDefs = withTabHints(lists.map((l) => ({ ...l, hint: tr(DECLUTTER_TAB_CAPTIONS[l.value]), ...(l.value === "selling" || l.value === "buying" ? { countAsDot: true } : {}) })), tr);
  const chrome = (browse?: DeclutterBrowseHeader): DeclutterChrome => desktop ? {
    tabs: (
      <SectionTabs
        label={t("decl.hv.view")}
        browseCount={browse?.count}
        end={<>{browse?.end}<SectionSettingsButton settings={DECLUTTER_SETTINGS} /></>}
        value={view}
        onChange={goTab}
        tabs={tabDefs} showHint
      />
    ),
  } : {
    // FTUD-245: on the Free tab the search opens Browse with Free already on (and kept), not all items.
    search: browse?.search ?? <SectionSearchBar noun="Declutter" home={view === "free" ? "/declutter?free=1" : "/declutter"} />,
    mine: withSavedSearchesRow(mine, tr("decl.mine.savedSearches")),
    // F153 (owner UI audit 11-09: "Buying / Selling / Deliver / Wanted / Free tabs aren't visible. Show them (scrollable)
    // under the search bar"): the section's tabs, one sideways row under the search, then Browse's category chips.
    // The row is the desktop's SectionTabs (it scrolls and never cuts a word); the gear stays in My Declutter.
    // Owner 11-14 (Depop/Vinted item 5): on Browse the chips slide away while the grid scrolls down (ScrollAway.tsx).
    // The tabs stay pinned, as on Jobs (M14, owner 11-16: "keep tabs pinned"), so a tab switch never needs a scroll up.
    // Owner 11-25: no category chips under the tabs any more (they are in Filters).
    tabs: <SectionTabs label={t("decl.hv.view")} value={view} onChange={goTab} tabs={tabDefs} showHint end={<SectionSettingsButton settings={DECLUTTER_SETTINGS} />} />, // FTUD-188/190: gear + tab line
  };
  // Owner pick 4 (11-08, design audit B #12): no "+ Sell" pill on a screen with its own main button (Wanted's "Post what
  // you're looking for", Deliver's vehicle form): two filled primaries competed there, and the pill covered "I have a truck".
  // Audit 11-10 F360: no "+ Sell" pill on Buying either. It sat on the order cards (a price, a pickup chip, a trade
  // card's title, "See the item") and a member looking at what they bought is not here to sell.
  // Lead 11-25 (phone audit #1): none on Selling either, where it sat on the listing cards' buttons ("Change", "Send them
  // an offer"); and on Browse it is the round "+" from the start, so it never covers a card's price line.
  const ownMainButton = view === "wanted" || view === "deliver" || view === "buying" || view === "selling";
  // DEC-391 / FTU-1304: on Free the pill gives something away (Sell's flow with Free on), not "+ Sell".
  const fab = desktop || ownMainButton ? undefined : <SectionCreateFab section="declutter" text={view === "free" ? undefined : t("decl.hv.sell")} add={view === "free" ? { label: t("decl.fv.giveAwayFab"), path: SELL_FREE_PATH } : undefined} round={view === "browse"} />;
  // Browse draws its own section screen, so its header can carry its search, filters, chips, map toggle and count.
  if (view === "browse") return <Suspense fallback={<DeclutterHomeSkeleton />}><DeclutterBrowse userId={user.id} chrome={chrome} top={<><DeclutterMemberIntro /><StrikeCount userId={user.id} full={false} pausedOnly /></>} fab={fab} /></Suspense>;
  // Owner 11-13: Selling's bar is a field over the seller's own listings (desktop: the same field before the gear).
  const sellingBar = view === "selling"
    ? <SectionSearchBar noun="your listings" home="/declutter" value={sellingQ} onChange={setSellingQ} />
    : undefined;
  const head = chrome(desktop
    ? { end: sellingBar ? <div className="w-[260px]" data-selling-search="">{sellingBar}</div> : <ExploreSearchEntry variant="icon" /> }
    : sellingBar ? { search: sellingBar } : undefined);
  return (
    // LEAD-DECL-SEARCHBAR / LEAD-SEARCH-ALL-TABS (owner 2026-10-31): no "Search all sections" bar on any tab. Desktop:
    // Jobs' 40px search square right before the gear. Phone (owner 11-08): the "Search Declutter" bar, which opens
    // Browse's field. Guard: src/components/declutter/sellingDash.test.tsx.
    <SectionScreen section="declutter" title="Declutter" globalSearch={false} search={head.search} mine={head.mine} fab={fab} tabs={head.tabs}>
      {/* Q2562 (lead 11-02): pt-3 = Browse's first line, 12px into its 44px Miles-from row; guard declutterTabs.test.tsx. */}
      <div data-declutter-tab-body="" className="flex flex-1 flex-col gap-4 pt-3">
      <StrikeCount userId={user.id} full={view === "selling"} pausedOnly={view !== "selling" && view !== "buying"} />
      {view === "selling" && <SellerHiddenNotice userId={user.id} />}
      {(view === "buying" || view === "selling") && <><OrdersUpdating /><OldOffersLinkHint side={view} /></>}
      <Suspense fallback={<TabSkeleton />}>
      {view === "buying" ? <><BoughtWhatNext /><Suspense fallback={<DeclutterTabBones />}><BuyingDash todo={todo} /></Suspense></>
          : view === "selling" ? <SellingView userId={user.id} haulOn={haulAway.on} movingOutOn={movingOut.on} todo={todo} search={sellingQ} onClearSearch={() => setSellingQ("")} />
            : view === "deliver" ? <Suspense fallback={<HelprSpinner />}><DeliverView /></Suspense>
              : view === "free" ? <FreeView userId={user.id} />
                : <WantedView />}
      </Suspense>
      </div>
    </SectionScreen>
  );
}
