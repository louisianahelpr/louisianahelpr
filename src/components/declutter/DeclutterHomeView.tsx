/**
 * /declutter — Declutter's own tab (spec rows 1, 2). Section dashboard (owner, 2026-10-19): the shared top bar and
 * Browse | Buying | Selling, Browse leftmost and the default; Wanted and Deliver are sub-views at ?view=.
 * Tabs (src/lib/declutter/tabs.ts): Browse (nearest first, a distance filter in the slide-up sheet, area + miles only:
 * rows 5, 27) · Buying (cart, your offers, purchases) · Selling (your listings with every status in plain words, incl.
 * waiting for a review: row 33; offers on your items; sales waiting to be paid; paid sales and payouts) · Deliver ·
 * Wanted · Free (the live free items nearby, OWN-FREE). Old links (?view=mine|offers|cart) open the tab that now holds
 * them. Hidden unless the 'declutter' switch is on for the member (DeclutterGate).
 */
import { lazy, Suspense, useEffect, useState } from "react";
import { HelprSpinner } from "@/components/ui/HelprSpinner";
import { useLocation, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import "@/lib/i18n/enDeclTop5";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useFeatureStatus } from "@/hooks/useFeature";
import { useNeedsYouCounts } from "@/lib/needsYouStore";
import { BoughtWhatNext, ListedWhatNext } from "./whatNextOnDemand";
import { YourPageLink } from "@/components/profile/YourPageLink";
import { ManagerWaitingForOkGate } from "./ManagerWaitingForOkGate";
import { fetchWatching } from "@/lib/declutter/api";
import { DECLUTTER_MINE_LABELS, DECLUTTER_TAB_CAPTIONS, declutterMineItems, withSavedSearchesRow } from "./declutterMineItems";
import { SellChooserEntry } from "./SellChooserEntry";
import { SellerHiddenNotice, StrikeCount, useDeclutterTodo } from "./DeclutterTabHeads";
import { BuyingDash, SellingDash, useWarmMineViews, YourMovingSaleCard } from "./DeclutterMineLazy";
import { OrdersUpdating } from "./OrdersUpdating";
import { useUnansweredQuestions } from "./SellerQuestionsToAnswer";
import { liveListingCount } from "@/lib/declutter/liveListingCount";
import { DeliverEntry } from "./DeclutterDeliverEntry";
import { TabletSellRow } from "./TabletSellRow";
import { SectionSettingsButton } from "@/components/sections/AppTopBar";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { SectionSearchBar } from "@/components/sections/SectionSearchBar";
import { SectionCreateFab } from "@/components/sections/SectionCreateFab";
import type { DeclutterBrowseHeader, DeclutterChrome } from "./DeclutterBrowseView";
import type { SectionMineMenu } from "@/components/sections/sectionMine";
import { DeclutterGuestHome } from "./DeclutterGuestHome";
import { SectionScreen } from "@/components/sections/SectionScreen";
import { ExploreSearchEntry } from "@/components/sections/ExploreSearchEntry";
import { SELL_FREE_PATH } from "@/lib/declutter/sellChooser";
import { SectionTabs, useSectionTab } from "@/components/sections/SectionTabs";
import { phoneTabs, tabSwitchParams, withTabHints } from "./declutterTabRow";
import { DeclutterMemberIntro } from "./DeclutterMemberIntro";
import { OLD_DECLUTTER_VIEWS, oldDeclutterView, tabFromOldTabLink, type DeclutterTab, type DeclutterTodo, type OldDeclutterView } from "@/lib/declutter/tabs";
import { OldOffersLinkHint } from "./OldOffersLinkHint";
// Types only: the predicates (oneTripGroup, haulJobToDelete) come with the lazily loaded haul-away code (Q178).
import { useArrivalGate } from "@/hooks/useArrivalGate";
import { fetchListedForMe, LISTED_FOR_ME_KEY } from "@/lib/declutter/listForSeller";
import { DeclutterHomeSkeleton, DeclutterTabBones, TabSkeleton } from "./DeclutterSkeletons";
import { t, useLanguage } from "@/lib/i18n/language";
import { DECLUTTER_SETTINGS, ListedForYouCard, ManagerPanelGate, SellingSettingsEntry } from "./declutterSellingParts";
import "@/lib/i18n/enDeclutter";

// The delivery screens load on their own (Q178, 2026-10-17): imported statically from two Declutter screens, the shared Helpr task module rode in signed-in-shared and put /posts over its budget.
const DeliverView = lazy(() => import("./DeclutterDeliveryViews").then((m) => ({ default: m.DeliverView })));

// B77 (2026-11-01, "Nothing slow for users"): each tab's code loads on its own (Buying/Selling via DeclutterMineLazy,
// B74), so the first screen downloads only its tab (all tabs statically: 608 KB gz with boot, first draw 5.7 s on
// Slow 4G). src/boot/declutterRoute.ts starts the URL's tab beside the page, so it costs no extra round.
const DeclutterBrowse = lazy(() => import("./DeclutterBrowseView").then((m) => ({ default: m.DeclutterBrowse })));
const WantedView = lazy(() => import("./DeclutterWantedViews").then((m) => ({ default: m.WantedView })));
const FreeView = lazy(() => import("./DeclutterFreeView").then((m) => ({ default: m.FreeView })));
import { myItemsQuery } from "./myItemsQuery";
import { MyListingsView } from "./DeclutterMyListingsView";
export { MyListingsView };


/**
 * Selling (owner, 2026-10-18; boxes 2026-10-19): your listings, the offers on
 * your items, sales waiting for the buyer to pay, and paid sales (pickup,
 * handover, payout), under SellingDash's status boxes.
 */
// Board 80: opens once after a publish (router state from DeclutterSellView).
function SellingView({ userId, haulOn, movingOutOn, todo, search, onClearSearch, forSale }: { userId: string; haulOn: boolean; movingOutOn: boolean; todo: DeclutterTodo | null; search: string; onClearSearch: () => void; forSale?: number }) {
  const searching = search.trim().length > 0;
  // DEC-563 (deep audit 12-03): "Listed for you" rendered nothing until its own read landed, so it popped in above
  // "Your listings" after the list painted and pushed it down. The tab now waits for that read (started with the tab's
  // other reads by DeclutterMemberHome, so usually nothing to wait for; capped at ARRIVAL_CAP_MS) and paints the card
  // and the list together. The manager cards' switch comes in the one batched switch read the tab row waits for.
  // Guard: src/test/declutterSellingOnePaint.test.ts.
  const listedForMe = useQuery({ queryKey: LISTED_FOR_ME_KEY, queryFn: fetchListedForMe });
  const topReady = useArrivalGate(true, !listedForMe.isPending);
  if (!topReady) return <DeclutterTabBones />;
  return (
    // Q2562: a flex gap, not space-y-6 (space-y gave the child after the display:none Sell row a 24px margin).
    <div className="flex flex-col gap-6">
      {/* Owner 2026-11-04: the seller's page link (every listing shows there), with Copy and Share. Owner request
          11-05 ("mine is kind of hidden"): it leads the tab. F127 (UI audit 11-09, lead 11-09): one slim line
          ("Your page · Copy · Share"), not a third full card; Home and You keep the card. */}
      {/* Deep audit 11-22 #53: while the seller searches their listings, only the matches show. */}
      {!searching && <>
        {/* FTU-1220: with nothing for sale the page has nothing to share, so the line waits for the first listing and
            then says what the page shows ("Your profile shows your 3 items for sale"). */}
        {(forSale ?? 0) > 0 && <YourPageLink slim forSale={forSale} />}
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
  // DEC-563: Selling's "Listed for you" read starts here, with the tab row's reads, not after the tab mounts.
  useQuery({ queryKey: LISTED_FOR_ME_KEY, queryFn: fetchListedForMe, enabled: !!user?.id && view === "selling" });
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
    { value: "deliver", label: "Deliver for pay", labelKey: "decl.tab.deliver" },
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
    tabs: <SectionTabs label={t("decl.hv.view")} value={view} onChange={goTab} tabs={phoneTabs(tabDefs, view)} end={<SectionSettingsButton settings={DECLUTTER_SETTINGS} />} />, // FTUD-188: gear. D-071: three tabs, one header height (no line under them)
  };
  // Owner pick 4 (11-08, design audit B #12): no "+ Sell" pill on a screen with its own main button (Wanted's "Post what
  // you're looking for", Deliver's vehicle form): two filled primaries competed there, and the pill covered "I have a truck".
  // Audit 11-10 F360: no "+ Sell" pill on Buying either. It sat on the order cards (a price, a pickup chip, a trade
  // card's title, "See the item") and a member looking at what they bought is not here to sell.
  // Lead 11-25 (phone audit #1): none on Selling either, where it sat on the listing cards' buttons ("Change", "Send them
  // an offer"); and on Browse it is the round "+" from the start, so it never covers a card's price line.
  const ownMainButton = view === "wanted" || view === "deliver" || view === "buying" || view === "selling";
  // DEC-391 / FTU-1304: on Free the pill gives something away (Sell's flow with Free on), not "+ Sell".
  // FTU-1787: Free is the same two-column photo grid as Browse, so it is the round "+" there too (the wide pill sat on a
  // right-column card's photo).
  const fab = desktop || ownMainButton ? undefined : <SectionCreateFab section="declutter" text={view === "free" ? undefined : t("decl.hv.sell")} add={view === "free" ? { label: t("decl.fv.giveAwayLabel"), cta: t("decl.fv.giveAwayFab"), path: SELL_FREE_PATH } : undefined} round={view === "browse" || view === "free"} />;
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
          : view === "selling" ? <SellingView userId={user.id} haulOn={haulAway.on} movingOutOn={movingOut.on} todo={todo} search={sellingQ} onClearSearch={() => setSellingQ("")} forSale={forSale} />
            : view === "deliver" ? <Suspense fallback={<HelprSpinner />}><DeliverView /></Suspense>
              : view === "free" ? <FreeView userId={user.id} />
                : <WantedView />}
      </Suspense>
      </div>
    </SectionScreen>
  );
}
