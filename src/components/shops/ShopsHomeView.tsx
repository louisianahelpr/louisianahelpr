/**
 * /shops (owner, 2026-10-19): the Shops section. Opens on Browse (leftmost);
 * "Orders" is the member's orders as a buyer (ShopMyOrdersView, embedded);
 * "Shop" is their own shop (ShopDashboardView, embedded) with See my shop /
 * Share my shop and the shop settings. Browse below is the existing list:
 * browse shops and businesses (L69, L87: all of Louisiana, nearest
 * first, then rating), filtered by category group (L54). The member's own
 * shop sits in the title row ("Open a shop" / "My shop", and "Shop dashboard"
 * once it exists); "My orders" (the member's orders as a buyer) under the intro. Hidden unless the
 * 'shops' switch is on for the member (ShopsGate). No boosts and no "Ad"
 * cards yet (L57-L68, a later slice).
 */
import { SectionActionPill } from "@/components/ui/SectionActionPill";
import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronRight, ExternalLink, Share2, ShieldCheck } from "lucide-react";
import { SectionScreen } from "@/components/sections/SectionScreen";
import { ChoiceSheet } from "@/components/sections/ChoiceFilterRow";
import { SectionSearchRow } from "@/components/sections/SectionSearchRow";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { useFeedPhase } from "@/hooks/useFeedPhase";
import { SectionTabs, useSectionTab } from "@/components/sections/SectionTabs";
import { SectionSearchBar } from "@/components/sections/SectionSearchBar";
import { SectionCreateFab } from "@/components/sections/SectionCreateFab";
import type { SectionMineMenu } from "@/components/sections/sectionMine";
import type { SectionAdd } from "@/components/sections/sectionsConfig";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useAuthReady } from "@/hooks/useAuthReady";
import { useNeedsYouCounts } from "@/lib/needsYouStore";
import ShopMyOrdersView from "./ShopMyOrdersView";
import ShopDashboardView from "./ShopDashboardView";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { browseShops, fetchMyShopId, fetchShop, SHOPS_BROWSE_PAGE, SHOPS_SEARCH_WAIT_MS } from "@/lib/shops/api";
import { takeShopsFirstPage } from "@/lib/shops/bootPrefetch";
import { shareShop } from "@/lib/shops/publicShop";
import { DeclutterMilesFrom } from "@/components/declutter/DeclutterMilesFrom";
import { browseParamsFrom, browseParamsWith, HowShopsWorks, ShopsBrowseEmpty, ShopsBrowseEnd } from "./ShopsBrowseParts";
import { Button } from "@/components/ui/button";
import { ShopBrowseCard } from "./ShopBrowseCard";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useDeclutterOrigin } from "@/components/declutter/useDeclutterOrigin";
import { categoryGroups, categoryLabel, shopCategoryWord, useShopCategories, useShopsPaused } from "./shopsUi";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enShopsBrowse";

/** The Browse grid: one card across on a phone, 2 on a tablet, 3-4 on a desktop. */
// S2-043: phone rows sit closer (compact row cards); the photo cards keep their 24px.
const SHOP_GRID = "grid gap-x-4 gap-y-4 sm:grid-cols-2 sm:gap-y-6 lg:grid-cols-3 xl:grid-cols-4";

/** One word each, Browse always first (owner, 2026-10-19). */
// Area 07 H1: each tab names its dictionary key; the member sees t(labelKey) (shopsTabs below).
const SHOPS_TABS = [
  { value: "orders", labelKey: "shb.tab.orders" },
  { value: "shop", labelKey: "shb.tab.shop" },
] as const satisfies readonly { value: string; labelKey: MsgKey }[];
/** The tabs with their words in the member's language. */
const shopsTabs = (t: (k: MsgKey) => string) => SHOPS_TABS.map((x) => ({ value: x.value, label: t(x.labelKey) }));
const SHOPS_TAB_VALUES = SHOPS_TABS.map((t) => t.value);

/** See my shop + Share my shop, on top of the Shop tab. */
// SHO-043: the ONE share helper (publicShop.shareShop): without Web Share it copies the link and SAYS so (shareNative's
// visible confirmation), with the shop's name and what it is. Its page read is the setup card's, so no extra request.
function MyShopActions({ shopId }: { shopId: string }) {
  const { t } = useLanguage();
  const shop = useQuery({ queryKey: ["shops", "page", shopId], queryFn: () => fetchShop(shopId) });
  const categories = useShopCategories();
  const share = () => {
    const s = shop.data;
    void shareShop({ id: shopId, name: s?.name || t("shb.shareTitle"), category_label: s && categories.data ? categoryLabel(categories.data, s.category) : null, area_label: s?.area_label ?? null });
  };
  return (
    <div className="flex gap-2" data-testid="my-shop-actions">
      <SectionActionPill asChild variant="outline" className="flex-1">
        <Link to={`/shops/${shopId}`}>
          <ExternalLink className="w-4 h-4" aria-hidden /> {t("shb.seeMyShop")}
        </Link>
      </SectionActionPill>
      <SectionActionPill className="flex-1" onClick={share}>
        <Share2 className="w-4 h-4" aria-hidden /> {t("shb.shareMyShop")}
      </SectionActionPill>
    </div>
  );
}

/** Shop settings (the last row under the dashboard's "Shop settings" head): Licensed & Insured moved here from the Profile list (owner, 2026-10-19); same route. */
function ShopSettings() {
  const { t } = useLanguage();
  return (
    <section className="flex flex-col gap-2" aria-label={t("shb.settings")}>
      {/* Area 07 M5/M4: no head of its own; it sits under the dashboard's one "Shop settings" head (ShopSectionHead). */}
      <div className="liquid-glass overflow-hidden">
        <Link to="/profile?tab=credentials" className="btn-press flex items-center gap-3 px-4 py-3" data-testid="shop-licensed-insured">
          <span className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <ShieldCheck className="w-[18px] h-[18px]" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-ds-15 font-semibold">{t("shb.licensed")}</span>
            <span className="block text-ds-13 text-muted-foreground">{t("shb.licensedSub")}</span>
          </span>
          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden />
        </Link>
      </div>
    </section>
  );
}

/** "My Shops" (owner 11-08): Shop carries my shop's orders waiting for its answer (Home's to-dos, needsYouStore). */
/**
 * A member who already has a shop is offered "+ Add an item" (to the item editor), never "+ Open a shop" over their
 * open shop (Builder 1 Shops pass 11-10: helper-e2e owns a shop and /shops still floated "+ Open a shop", which landed
 * on "Edit my shop"). The center "+" sheet makes the same switch (CreateSheet). Until the answer is in, neither shows,
 * so the pill never changes its words under the member's thumb. Guard: src/test/shopOwnerAddNotOpenShop.test.tsx.
 */
const addAnItem = (t: (k: MsgKey) => string): SectionAdd => ({ label: t("shb.addItemLabel"), cta: t("shb.addItem"), path: "/shops/mine#add-item" });

// Read with the plain t() (as tr): ShopsHomeView re-renders on a language change (useLanguage), so the words follow.
const myShops = (shopToDo: number): SectionMineMenu => ({
  title: tr("shb.myShops"),
  items: shopsTabs(tr).map((t) => ({ key: t.value, label: t.label, to: `/shops?tab=${t.value}`, count: t.value === "shop" ? shopToDo : undefined })),
});

export default function ShopsHomeView() {
  const { t } = useLanguage();
  const ADD_AN_ITEM = addAnItem(t);
  const tabsShown = shopsTabs(t);
  const [tab, setTab] = useSectionTab(SHOPS_TAB_VALUES);
  const desktop = useIsWebDesktop();
  const shopToDo = useNeedsYouCounts(useAuthReady().user?.id).shops;
  // SHO-004 review: while Shops is paused (ShopsGate let an open order through) shops_my_shop_id refuses and no new
  // shop or item can start, so neither "+ Open a shop" nor "+ Add an item" is offered, and the refusing read is not asked.
  const paused = useShopsPaused();
  const myShop = useQuery({ queryKey: ["shops", "mine"], queryFn: fetchMyShopId, enabled: !paused });
  const known = !paused && (myShop.isSuccess || myShop.isError);
  // SHO-014: with no shop the "+" is named "Open a shop" in the member's language (it fell back to the section's
  // English "Add an item or open a shop" beside the Spanish "Abrir una tienda").
  const add = myShop.data ? ADD_AN_ITEM : { label: t("shb.openShop"), cta: t("shb.openShop"), path: "/shops/mine" };
  // PHONE (owner 11-08, the Vinted header): Browse's "Search shops" row draws itself in the bar (searchSlot) beside
  // the bell and the photo; "+ Open a shop" floats. V-438: the tabs row shows on a phone too, as Jobs' and Declutter's
  // do (F152/F153, owner 11-09: "show them under the search bar"), so a buyer finds Orders from the Shops screen
  // itself; "My Shops" under the photo keeps the same lists with the shop's to-do count.
  // SHO-029: the Shop tab carries the shop's to-do count (orders waiting on the 24-hour answer), as Declutter's tabs
  // carry theirs, so a maker on the desktop sees it too (the phone's My Shops menu already did).
  const tabsCounted = tabsShown.map((x) => (x.value === "shop" ? { ...x, count: shopToDo } : x));
  const tabs = <SectionTabs label={t("shb.title")} tabs={tabsCounted} value={tab} onChange={setTab} />;
  return (
    // ONE search on Browse ("Search shops"). SHO-035 (owner 11-21, "search is an icon" everywhere; supersedes the 10-21
    // desktop field): no always-open "Search all sections" field on Orders or Shop either, the same as Declutter.
    // Searching every section stays in the top bar's search icon.
    // Q3-47 (V-437): Browse says in one line what Shops is; How Shops works (below) gives the steps.
    <SectionScreen section="shops" title={t("nav.shops")} subtitle={tab === "browse" ? t("shb.subtitle") : undefined} tabs={tabs} globalSearch={false}
      searchSlot={tab === "browse"} search={desktop || tab === "browse" ? undefined : <SectionSearchBar noun="shops" home="/shops" />}
      mine={desktop ? undefined : myShops(shopToDo)} showAdd={known} add={add}
      fab={desktop || !known ? undefined : <SectionCreateFab section="shops" text={t("shb.openShop")} add={add} />}>
      {tab === "orders" ? (
        <ShopMyOrdersView embedded />
      ) : tab === "shop" ? (
        <ShopDashboardView embedded header={(id) => <MyShopActions shopId={id} />} footer={<ShopSettings />} />
      ) : (
        <ShopsBrowse />
      )}
    </SectionScreen>
  );
}

/**
 * SHO-022: Browse's bones are the card each width draws: below sm ShopBrowseCard is a compact row (a 56px round logo
 * and the name, category/hours and place lines), from sm up a 2:1 photo card. A phone's first paint no longer drops by
 * several hundred px when the rows land. CSS picks the shape, so no width read can disagree with the card's own classes.
 */
function ShopsBrowseBones() {
  return (
    <>
      {[0, 1, 2].map((i) => (
        <li key={i} aria-hidden>
          <div data-shop-row-bone="" className="flex items-center gap-3 sm:hidden">
            <Skeleton className="h-14 w-14 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1.5 px-0.5">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="h-3.5 w-3/5" />
              <Skeleton className="h-3.5 w-1/3" />
            </div>
          </div>
          <div data-shop-card-bone="" className="hidden sm:block">
            <Skeleton className="aspect-[2/1] w-full rounded-2xl" />
            <div className="space-y-1.5 px-0.5 pt-8">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="h-3.5 w-3/5" />
              <Skeleton className="h-3.5 w-1/3" />
            </div>
          </div>
        </li>
      ))}
    </>
  );
}

function ShopsBrowse() {
  const { t } = useLanguage();
  // SHO-013: the words and category live in the URL (?q=, ?group=), so Back from a shop finds them; the loaded pages
  // come back from the query cache under the same key.
  const [params, setParams] = useSearchParams();
  // SHO-023: the Orders/Shop tabs' search icon comes here asking for the field open and focused.
  const arrivedToSearch = !!(useLocation().state as { focusSectionSearch?: boolean } | null)?.focusSectionSearch;
  const [start] = useState(() => browseParamsFrom(params));
  const [group, setGroup] = useState<string | null>(start.group);
  // No location prompt on landing: miles come from what the app already knows. SHO-012: "Use my location" is on the
  // miles line above the cards (DeclutterMilesFrom), which never says "add your ZIP" when one is on file.
  // Its explainer speaks for Shops (shops_location), not Declutter.
  const ask = useDeclutterOrigin(null, "shops_location");
  const { origin } = ask;
  const myShop = useQuery({ queryKey: ["shops", "mine"], queryFn: fetchMyShopId });
  // SHO-003: "Open a free shop" only once the read said there is none, never while it loads or after it failed.
  const noShop = myShop.isSuccess && !myShop.data;
  const userId = useAuthReady().user?.id;
  const from = origin.status === "ready" ? { lat: origin.lat, lng: origin.lng } : null;
  const categories = useShopCategories();
  // S043 (Shops audit 11-12): search runs on the server (shops_browse p_query: shop name, category, area and the
  // titles of its live items), a short wait after the last key, so a shop past the loaded page or an item's title
  // is found. The cards already drawn stay while the next answer loads.
  const [query, setQuery] = useState(start.q);
  const words = query.trim().toLowerCase();
  const [searched, setSearched] = useState(words);
  useEffect(() => {
    const wait = setTimeout(() => setSearched(words), SHOPS_SEARCH_WAIT_MS);
    return () => clearTimeout(wait);
  }, [words]);
  const typed = query.trim();
  useEffect(() => {
    const wait = setTimeout(() => {
      const next = browseParamsWith(params, typed, group);
      if (next.toString() !== params.toString()) setParams(next, { replace: true, preventScrollReset: true });
    }, SHOPS_SEARCH_WAIT_MS);
    return () => clearTimeout(wait);
  }, [typed, group, params, setParams]);
  // S043 (Shops audit 11-12): Browse held only the nearest page with no way past it, so search could never reach
  // a shop beyond it. Pages of SHOPS_BROWSE_PAGE (shops_browse's own cap), "Show more shops" asks for the next.
  const shops = useInfiniteQuery({
    queryKey: ["shops", "browse", from?.lat ?? null, from?.lng ?? null, group, searched],
    // SHO-011: a cold /shops already asked for this first page beside the app's download (src/boot/shopsPrefetch.ts).
    queryFn: async ({ pageParam }) =>
      (pageParam === 0 && !group && !searched ? await takeShopsFirstPage(userId, from) : null) ??
      browseShops({ lat: from?.lat ?? null, lng: from?.lng ?? null, group, offset: pageParam, query: searched }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length >= SHOPS_BROWSE_PAGE ? all.length * SHOPS_BROWSE_PAGE : undefined),
    enabled: origin.status !== "pending",
    placeholderData: keepPreviousData,
  });
  const list = shops.data?.pages.flat() ?? [];
  // SHO-011: each card's cover, hours, category name and group come with its row, so the cards wait on this one read.
  // Only an empty answer to a category from the link waits for the category list, which names it.
  // SHO-017: the last answer's empty list, held while the next one loads, is not "none": bones (or the offline card),
  // never an empty state worded for the new filter.
  const emptyHeld = shops.isPlaceholderData && list.length === 0;
  const loading = (emptyHeld && shops.fetchStatus !== "paused") || origin.status === "pending" || shops.isLoading || (!!group && list.length === 0 && categories.isLoading);
  const [sheetOpen, setSheetOpen] = useState(false);
  // Offline with nothing loaded is never "No shops here yet" (Q571).
  const phase = useFeedPhase(shops);
  // The server already matched the search (S043): every row it sent is shown.
  const shown = list;
  const groupLabel = group ? (categoryGroups(categories.data).find((g) => g.slug === group)?.label ?? null) : null;
  const showAll = () => {
    setQuery("");
    setSearched("");
    setGroup(null);
  };

  return (
    <>
      {/* The shared Browse search row; categories live in its slide-up filter sheet, not a pill row (owner, 2026-10-19). */}
      <SectionSearchRow
        value={query}
        onChange={setQuery}
        placeholder={t("shb.search")}
        openOnArrive={arrivedToSearch}
        filterCount={group ? 1 : 0}
        filtersLabel={groupLabel ? t("shb.filtersWith", { group: groupLabel }) : undefined}
        filtersOpen={sheetOpen}
        onFilters={() => setSheetOpen(true)}
      />
      <ChoiceSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title={t("shb.category")}
        allLabel={t("shb.allShops")}
        value={group}
        options={categoryGroups(categories.data).map((g) => ({ value: g.slug, label: g.label }))}
        onChange={setGroup}
        // SHO-033: a failed category read said nothing; the sheet held only "All shops". It says so, with Try again.
        footer={categories.isError ? (
          <div className="mt-3">
            <ErrorState variant="inline" title={t("shb.catLoadFailed")} onRetry={() => void categories.refetch()} />
          </div>
        ) : undefined}
      />
      <DeclutterMilesFrom ask={ask} useLocText={t("shb.mf.useLoc")} />
      {!loading && !shops.isError && shown.length > 0 && <HowShopsWorks userId={userId} hasShop={!noShop} />}
      {shops.isError ? (
        <ErrorState variant="inline" title={t("shb.loadFailed")} body={shopsErrorMessage(shops.error)} onRetry={() => void shops.refetch()} />
      ) : loading ? (
        <ul className={SHOP_GRID} role="status" aria-label={t("shb.loading")}>
          <ShopsBrowseBones />
        </ul>
      ) : phase === "offline-empty" || emptyHeld ? (
        <OfflineEmptyState body={t("shb.offline")} onRetry={() => void shops.refetch()} />
      ) : shown.length === 0 ? (
        // The shared empty state every Browse wears (owner, 2026-10-19: Homes' style, same place). SHO-003/SHO-017: what
        // Shops is with "Open a free shop" when there is none anywhere; a filter or search names itself and offers the
        // way back.
        <ShopsBrowseEmpty searched={searched ? typed || searched : ""} groupLabel={group ? (groupLabel ?? group) : null} hasShop={!noShop} onShowAll={showAll} />
      ) : (
        // V-443 (audit 12-16): a little air between the page title and the first phone row.
        <ul className={`${SHOP_GRID} pt-2 sm:pt-0`}>
          {shown.map((s) => (
            <li key={s.id} className="min-w-0">
              <ShopBrowseCard
                shop={s}
                category={s.category_label ? shopCategoryWord(s.category, s.category_label) : categoryLabel(categories.data, s.category)}
                group={s.group_slug ?? null}
              />
            </li>
          ))}
        </ul>
      )}
      {!shops.isError && !loading && shops.hasNextPage && (
        <Button type="button" variant="outline" className="w-full rounded-full" disabled={shops.isFetchingNextPage} onClick={() => void shops.fetchNextPage()}>
          {shops.isFetchingNextPage ? t("shb.loadingMore") : t("shb.showMore")}
        </Button>
      )}
      {/* No distance filter in Shops and no shop alerts yet. V-441: the end says Shops are new and where to go next. */}
      {!shops.isError && !loading && shown.length > 0 && !shops.hasNextPage && <ShopsBrowseEnd hasShop={!noShop} />}
    </>
  );
}
