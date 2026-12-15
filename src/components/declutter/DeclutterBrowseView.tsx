/**
 * Declutter > Browse, laid out like Jobs > Browse (owner 2026-10-28: "declutter should have the same search filter
 * and map view as jobs"; Jobs' layout: Dashboard.tsx desktopBrowseEnd, JobsSection makeHeader):
 *   - desktop website: Browse's count sits beside the "Browse" tab, and the search (opens in place, leftward), the
 *     Filters square and the map show/hide toggle sit at the END of the tabs row. The list and a map column sit side
 *     by side (list | map), the map's shown/hidden choice kept for the next visit. No permanent Filters column.
 *   - phone: the one "Search items" row (filter button inside) under the tabs, in the steady header; the filter
 *     sheet's "View" switches between the list and the map, as Jobs' does.
 * The map's pins are each item's ROUGH AREA from the server (declutter_map_pins; owner decision 2026-10-28).
 *
 * Nearest first, a distance filter in the sheet, area + miles only (spec rows 5, 27). Any distance by default (owner,
 * 2026-10-19); a saved search (Q2275) opens Browse with its filters in the URL.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Sofa } from "lucide-react";
import { ErrorState } from "@/components/ui/ErrorState";
import { BrowseEmptyState } from "@/components/ui/BrowseEmptyState";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useFeedPhase } from "@/hooks/useFeedPhase";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useFeature } from "@/hooks/useFeature";
import { usePageTitle } from "@/hooks/usePageTitle";
import { safeStorage } from "@/lib/safeStorage";
import { fetchDropStates, fetchDroppedIntoBudget, fetchItemShips, fetchItemWays, fetchLiveItems, fetchMapPins, fetchPhotos, fetchWatching, type DeclutterItem } from "@/lib/declutter/api";
import { useWatchToggle } from "./useWatchToggle";
import { SectionNewcomerSubtitle } from "@/components/sections/sectionNewcomerLazy";
import { shownSaves } from "@/lib/declutter/saveCounts";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { nearestFirst } from "@/lib/declutter/distance";
import { fetchBumpedUntil, withBumps } from "@/lib/declutter/bump";
import { NO_FILTERS, activeFilterCount, applyBrowseFilters, browseStateFromParams, savedNearFromParams, forSaleCount, browseStateInParams, browseMovedFrom, dropOutlook, droppedQueryFromParams, isNewSince, newSinceFromParams, type DeclutterFilters } from "@/lib/declutter/browseFilters";
import { CATEGORY_LABEL } from "@/lib/declutter/categoryIcons";
import { newThisWeek } from "@/lib/declutter/newThisWeek";
import { closeSearch, searchWords } from "@/lib/declutter/searchMatch";
import { BrowseEndCard } from "@/components/sections/BrowseEndCard";
import { InlineListSearch } from "@/components/sections/InlineListSearch";
import { SectionScreen } from "@/components/sections/SectionScreen";
import { GuestAlertLink, SaveSearchButton } from "@/components/savedSearches/SaveSearchButton";
import { hasExtras } from "@/lib/savedSearches";
import { FiltersIconButton } from "@/components/dashboard/browseTasksToolbar/FiltersIconButton";
import { MapToggleButton } from "@/components/dashboard/browseTasksToolbar/MapToggleButton";
import { ItemCard, firstPhotos } from "./DeclutterItemCard";
import { DeclutterGrowingGrid } from "./DeclutterGrowingGrid";
import { DeclutterAddZip, DeclutterDeviceNote, DeclutterMilesOrigin, DeclutterNearYou, DeclutterSavedNear } from "./DeclutterMilesFrom";
import { DeclutterActiveFilters } from "./DeclutterActiveFilters";
import { declutterFilterSections, sortChoices } from "./DeclutterFilterPanel";
import { DeclutterResultsBar, DeclutterResultsHead } from "./DeclutterResultsBar";
import { DeclutterFilterSheet } from "./DeclutterBrowseBar";
import { SectionSearchBar } from "@/components/sections/SectionSearchBar";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { useDeclutterOrigin } from "./useDeclutterOrigin";
import { useFillHeight } from "./useMapFillHeight";
import { DECLUTTER_GRID, DECLUTTER_GRID_FULL, DeclutterBrowseBones, declutterAboveFoldCount, declutterFirstRowCount } from "./DeclutterSkeletons";
import { releaseDeclutterShellForCards } from "./declutterShell";
import { fetchBundleSellers } from "@/lib/declutter/bundle";
import { guestSaveHref } from "@/lib/declutter/guestSave";
import { SELL_FREE_PATH } from "@/lib/declutter/sellChooser";
import { MapEmptyActions, NothingForSaleActions, WantedLink } from "./DeclutterBrowseWanted";
import { placeForZip, withTypedZip, type TypedZipPlace } from "./declutterZipOrigin";
import { townForSearch } from "./declutterTownPlace";
import { toast } from "sonner";
import { previewIsTopOfList, readFirstScreenPreview, type FirstScreenAnswer } from "@/lib/declutter/bootPrefetch";
import { readGuestPreview } from "@/lib/declutter/guestBootPrefetch";
import { useFirstRowPhotosSettled } from "./firstRowPhotoGate";
import { toastWatching } from "./declutterLightActions";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclBrowse";
import { BROWSE_EMPTY_SLOT } from "@/components/sections/browseHeaderSpacing";
import { DeclutterNewThisWeek } from "./declutterNewThisWeekLazy";
import { DeclutterLookedRow, DeclutterSearchSuggest } from "./declutterBrowseExtrasLazy";
import { becauseYouLooked, readLookedCategories } from "@/lib/declutter/lookedCategories";
import { DeclutterBrowseEnd } from "./DeclutterBrowseEnd";
import { AllItemsHeading, OwnItemsNote } from "./DeclutterBrowseNotes";

// The map (and the MapKit script it asks for) loads only when a map is shown.
const DeclutterMap = lazy(() => import("./DeclutterMap"));

import { BROWSE_URL_WAIT_MS, GUEST_FULL_LIST_WAIT_MS, MAP_KEY, PHONE_VIEW_KEY, readSaves, widerMiles, type DeclutterBrowseHeader, type DeclutterChrome } from "./declutterBrowseParts";
export type { DeclutterBrowseHeader, DeclutterChrome } from "./declutterBrowseParts";

/**
 * userId null: a guest (BUY-16, owner 10-30 "Guests see Declutter Browse and item pages; sign up to buy or offer"). A
 * guest reads the listings, their photos and drop columns (the anon policies of 20261031060656); the hearts, saved
 * searches, bundle chips and the map read member-only data (declutter_watchlist, saved searches, and the
 * declutter_bundle_sellers / declutter_map_pins RPCs granted to authenticated only), so a guest gets none of them.
 */
export function DeclutterBrowse({ userId, chrome, top, fab, after }: { userId: string | null; chrome: (browse: DeclutterBrowseHeader) => DeclutterChrome; top?: ReactNode; fab?: ReactNode; after?: ReactNode }) {
  const desktop = useIsWebDesktop();
  // F260q (owner 11-11): Browse's words come from the dictionary (enDeclutter.ts / esDeclutter.ts).
  const { t, lang } = useLanguage();
  const member = userId !== null;
  // FTU-0737: keep the server head's short description in the tab after load (publicPageMeta "/declutter"). This
  // component is SectionScreen's parent, so its effect runs after SectionScreen's "Declutter — Helpr" and wins.
  usePageTitle("Declutter: used things for sale near you — Helpr");
  const location = useLocation();
  // F052: a guest's heart opens sign-up and comes back to this exact Browse (filters and search kept).
  const guestSaveTo = member ? undefined : guestSaveHref(location.pathname + location.search);
  const [params, setParams] = useSearchParams();
  const [start] = useState(() => browseStateFromParams(params));
  // BUY-53: from a saved search, the listings its "N new" counted wear the New tag.
  const [newSinceAtOpen] = useState(() => newSinceFromParams(params));
  // BUY-52: and the ones whose price dropped into its top price since then (the count's same rule).
  const [droppedAskAtOpen] = useState(() => droppedQueryFromParams(params));
  const [maxMiles, setMaxMiles] = useState<number | null>(start.maxMiles);
  const [query, setQuery] = useState(start.query);
  const [filters, setFilters] = useState<DeclutterFilters>(start.filters);
  // DEC-029: the New tags describe the saved search as it opened; once the words, filters or distance change they go.
  const moved = browseMovedFrom(start, { query, filters, maxMiles });
  const newSince = moved ? null : newSinceAtOpen;
  const droppedAsk = moved ? null : droppedAskAtOpen;
  // Checkout offers "Seller delivers" only while its switch is on (DeclutterTradeViews); the filter follows it.
  const sellerDeliveryOn = useFeature("declutter_seller_delivery");
  // BUY-13: what Save this search keeps beyond words, category, price and distance.
  const saveExtras = useMemo(() => ({ freeOnly: filters.freeOnly, porchOnly: filters.porchOnly, dropsOnly: filters.dropsOnly, conditions: filters.conditions, tradesOnly: filters.tradesOnly, ways: filters.ways }),
    [filters.freeOnly, filters.porchOnly, filters.dropsOnly, filters.conditions, filters.tradesOnly, filters.ways]);
  // Audit item 4 / BUY-35: the search stays in the URL (no new history entry), so Back from an item finds it. A short
  // wait, so typing doesn't re-render everything that reads the route on every key.
  useEffect(() => {
    const t = setTimeout(() => {
      const next = browseStateInParams(params, { query, filters, maxMiles });
      if (moved) next.delete("new");
      if (next.toString() !== params.toString()) setParams(next, { replace: true, preventScrollReset: true });
    }, BROWSE_URL_WAIT_MS);
    return () => clearTimeout(t);
  }, [query, filters, maxMiles, moved, params, setParams]);
  // Audit 11-30 #36 (search-after-scroll-out-375.png): searching or filtering after scrolling down left the shorter
  // results above the screen, so only the footer showed. When the words or filters change and the results' top is out
  // of view, bring it back under the search bar. Never on the first paint, and never when the top is already in view.
  const resultsTopRef = useRef<HTMLDivElement>(null);
  const firstAsk = useRef(true);
  useEffect(() => {
    if (firstAsk.current) { firstAsk.current = false; return; }
    const el = resultsTopRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  }, [query, filters, maxMiles]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // DEC-017: "Change" beside "Near you" / the miles origin opens Filters AT Distance (where "Use my location" and the
  // ZIP box are), not at the top of the sheet; the results bar's section links use the same scroll. Two frames: the
  // sheet's body is drawn by then. Guard: src/test/declutterFilterFocusDistance.test.tsx.
  const openFilters = (section?: string) => {
    setFiltersOpen(true);
    if (section) requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector(`[data-filter-section="${section}"]`)?.scrollIntoView({ block: "start" })));
  };
  const filtersButtonRef = useRef<HTMLButtonElement>(null);
  // Phone: the list or the map (the sheet's View). Desktop: the map column shown or hidden.
  const [phoneView, setPhoneViewState] = useState<"list" | "map">(() => (safeStorage.getItem(PHONE_VIEW_KEY) === "map" ? "map" : "list"));
  const setPhoneView = useCallback((v: "list" | "map") => {
    setPhoneViewState(v);
    safeStorage.setItem(PHONE_VIEW_KEY, v);
  }, []);
  const [mapChoice, setMapChoice] = useState<boolean>(() => safeStorage.getItem(MAP_KEY) !== "0");
  // BUY-16: no map for a guest (its pins are a member-only read).
  const mapVisible = member && mapChoice;
  const toggleMap = useCallback(() => {
    const next = !mapChoice;
    setMapChoice(next);
    safeStorage.setItem(MAP_KEY, next ? "1" : "0");
  }, [mapChoice]);
  const fill = useFillHeight();

  // No location prompt on landing: miles come from what we already know, and the device is asked only from the
  // "Use my location" button (in the filters, and on the miles line above the cards, DA-10).
  // FTU-0717: a ZIP typed into search can be where the miles are measured from (declutterZipOrigin.ts).
  const [typedZip, setTypedZip] = useState<TypedZipPlace | null>(null);
  const { origin, askDevice, asked, asking, canAskAgain, deviceNote, zip, fromSavedSearch } = withTypedZip(useDeclutterOrigin(savedNearFromParams(params)), typedZip, () => setTypedZip(null)); // DEC-010
  const from = origin.status === "ready" ? { lat: origin.lat, lng: origin.lng } : null;
  const droppedIn = useQuery({
    queryKey: ["declutter", "dropped-into-budget", droppedAsk?.since, droppedAsk?.maxDollars],
    queryFn: () => fetchDroppedIntoBudget(droppedAsk?.since ?? "", droppedAsk?.maxDollars ?? 0),
    enabled: member && droppedAsk !== null,
  });
  // More listings than a cold load's first answer holds (declutter_first_screen): its cards show while the full read
  // runs, ONLY when they are exactly the top of the final list, so nothing moves when the rest arrive. Searching,
  // filtering, a distance or another sort needs the whole list, so each of those waits for it. A guest's preview
  // (Q2705, 11-07): declutter_guest_preview's top 24, read the same way. `undefined`: not known yet.
  const [capped, setCapped] = useState<Pick<FirstScreenAnswer, "items" | "near"> | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void readFirstScreenPreview()
      .then((p) => p ?? (member ? null : readGuestPreview()))
      .then((p) => {
        if (alive) setCapped(p);
      });
    return () => {
      alive = false;
    };
  }, [member]);
  const defaultView = query.trim() === "" && filters.sort === "closest" && activeFilterCount(filters, maxMiles) === 0;
  const previewFits = !!capped && origin.status !== "pending" && previewIsTopOfList(capped.near, from, defaultView);
  // A guest's full list (67 KB gz on 11-07, with every description) waits until the preview's first photos are in
  // (firstRowPhotoGate) or GUEST_FULL_LIST_WAIT_MS has passed, so on a slow link it does not share the line with the
  // photos the guest is waiting for. Without a preview that fits, it reads at once. A member reads at once, as before.
  const firstPhotosIn = useFirstRowPhotosSettled();
  const [waitedForPhotos, setWaitedForPhotos] = useState(false);
  useEffect(() => {
    if (member || !previewFits) return;
    const t = setTimeout(() => setWaitedForPhotos(true), GUEST_FULL_LIST_WAIT_MS);
    return () => clearTimeout(t);
  }, [member, previewFits]);
  const fullListNow = member || capped === null || (capped !== undefined && origin.status !== "pending" && (!previewFits || firstPhotosIn || waitedForPhotos));
  const [fullListAsked, setFullListAsked] = useState(false);
  useEffect(() => {
    if (fullListNow) setFullListAsked(true);
  }, [fullListNow]);
  // Once asked, it stays asked (a later search or filter never turns the read off).
  const items = useQuery({ queryKey: ["declutter", "live"], queryFn: fetchLiveItems, enabled: fullListNow || fullListAsked });
  const preview = !items.data && previewFits;
  // DEC-008: a mount that painted the preview never inserts "New this week" above cards already on screen.
  const [hadPreview, setHadPreview] = useState(false);
  if (preview && !hadPreview) setHadPreview(true);
  const listed = (items.data ?? (preview ? capped?.items : undefined)) as typeof items.data;
  // Owner 2026-11-25 (phone audit #40, reverses 11-16): Browse is for other people's items. The viewer's own
  // listings are left out here; they show under Selling. Guard: src/test/declutterBrowseShowsOwn.test.tsx.
  const others = useMemo(() => (listed ?? []).filter((i) => !userId || i.seller_id !== userId), [listed, userId]);
  const ownCount = member ? (listed ?? []).length - others.length : 0; // FTU-0736: how many of the viewer's own are left out
  // keepPreviousData: when the full list replaces the preview the ids change, and the cards on screen keep their photos
  // and tags instead of going back to the bones. Below them, a card's photo comes with the next read.
  const photos = useQuery({
    queryKey: ["declutter", "photos", others.map((i) => i.id).join(",")],
    queryFn: () => fetchPhotos(others.map((i) => i.id)),
    enabled: others.length > 0,
    placeholderData: keepPreviousData,
  });
  const cover = useMemo(() => firstPhotos(photos.data ?? []), [photos.data]);
  // The nightly drop plan per item (board 25's "May drop tonight" tag and the "Price drops" filter), beside the
  // photos and inside the one loading gate.
  const drops = useQuery({
    queryKey: ["declutter", "drop-states", others.map((i) => i.id).join(",")],
    queryFn: () => fetchDropStates(others.map((i) => i.id)),
    enabled: others.length > 0,
    placeholderData: keepPreviousData,
  });
  // A3-109: the sellers' ticks, only while the filter asks for meet up or seller delivery (porch and Helpr delivery
  // read columns Browse already has).
  const needWays = filters.ways.some((w) => w !== "delivery");
  const itemWays = useQuery({
    queryKey: ["declutter", "item-ways", others.map((i) => i.id).join(",")],
    queryFn: () => fetchItemWays(others.map((i) => i.id)),
    enabled: needWays && others.length > 0,
    placeholderData: keepPreviousData,
  });
  // FTUD-3: which listings can be mailed ("Can ship" on the card, the Ships filter), only while shipping is on.
  const shippingOn = useFeature("declutter_shipping");
  const itemShips = useQuery({
    queryKey: ["declutter", "item-ships", others.map((i) => i.id).join(",")],
    queryFn: () => fetchItemShips(others.map((i) => i.id)),
    enabled: shippingOn && others.length > 0,
    placeholderData: keepPreviousData,
  });
  // D-NEW12: the sellers on this page with a bundle discount on (one read; no chip until it is deployed).
  const sellerIds = useMemo(() => [...new Set(others.map((i) => i.seller_id))].sort(), [others]);
  const bundles = useQuery({ queryKey: ["declutter", "bundle-sellers", sellerIds.join(",")], queryFn: () => fetchBundleSellers(sellerIds), enabled: member && sellerIds.length > 0, placeholderData: keepPreviousData });
  // The hearts on the cards: the same watchlist read and write as the item page's heart (row 46).
  const watching = useQuery({ queryKey: ["declutter", "watching", userId], queryFn: () => fetchWatching(userId ?? ""), enabled: member });
  const navigate = useNavigate();
  // SS-5: a new heart says where to find the item again. The heart fills on the tap (Q2018).
  const toggleWatch = useWatchToggle(userId, () => toastWatching(navigate));
  const mapShown = desktop ? mapVisible : member && phoneView === "map";
  // The pins are read only while a map is on screen.
  // DEC-014: the pins of exactly the listings held here (any age; the old read stopped at the newest 500).
  const pinIds = useMemo(() => others.map((i) => i.id), [others]);
  const pins = useQuery({ queryKey: ["declutter", "map-pins", pinIds.join(",")], queryFn: () => fetchMapPins(pinIds), enabled: mapShown && others.length > 0, placeholderData: keepPreviousData });

  const bumps = useQuery({ queryKey: ["declutter", "bumped"], queryFn: () => fetchBumpedUntil(), enabled: others.length > 0, staleTime: 60_000 });
  const now = new Date();
  const outlook = new Map(others.map((i) => [i.id, dropOutlook(i, drops.data?.get(i.id), now)]));
  const showDrops = [...outlook.values()].some((o) => o.planned);
  // F205: a tie (one spot, one live_at) keeps the first answer's order when the full list replaces it, so nothing moves.
  const firstOrder = useMemo(() => (capped ? new Map(capped.items.map((it, n) => [String(it.id), n])) : undefined), [capped]);
  // VD-10 Bump: the running bumps, their own read; a failed read shows the list unbumped (never empty).
  const nearest = nearestFirst(withBumps(others, bumps.data), from, from ? maxMiles : null, firstOrder);
  const rows = applyBrowseFilters(nearest, filters, query, drops.data, now, itemWays.data, itemShips.data);
  const q = query.trim().toLowerCase();
  // Audit 1110 F311: a zip code in the search box finds no listing (location lives in Filters > Distance), and a search
  // with no words in it (an emoji alone) matches everything; each gets told so instead of a blank "Nothing matches".
  const zipSearch = /^\d{5}$/.test(q);
  const wordlessSearch = q !== "" && searchWords(query).length === 0;
  const filterCount = activeFilterCount(filters, from ? maxMiles : null);
  const clearAll = () => {
    setFilters(NO_FILTERS);
    setMaxMiles(null);
  };
  // FTU-0717: "Show items near 70560" measures from that ZIP's area, nearest first, and clears the search words.
  const nearPlace = (place: TypedZipPlace) => {
    setTypedZip(place);
    setFilters((f) => ({ ...f, sort: "closest" }));
    setQuery("");
  };
  const nearZip = (z: string) => void placeForZip(z).then((place) => {
    if (!place) return void toast.error(t("decl.zipNotFound"));
    nearPlace(place);
  }, (err: unknown) => {
    console.warn("[declutter] ZIP lookup failed", err);
    toast.error(t("decl.zipLookupFailed"));
  });
  // FTUD-31/32: the ZIP or town box (above the grid and in Filters > Distance): a ZIP as above, a town Declutter has
  // listings in measured from that town (declutterTownPlace.ts).
  const goToPlace = (text: string) => {
    if (/^\d{5}$/.test(text.trim())) return nearZip(text.trim());
    const town = townForSearch(text, others);
    if (!town) return void toast.error(t("decl.place.notFound"));
    nearPlace(town);
  };
  // A search or a filter that found nothing is never "Opens soon" (lead walkthrough 2026-10-28, shot 04): it says
  // nothing matched, with a way to clear it and the Wanted link.
  const searched = q !== "" || filterCount > 0;
  // DEC-037: a search narrowed only by distance gets the distance's own empty state and a one-step widen.
  const distanceOnly = filterCount === 1 && from !== null && maxMiles !== null && q === "";
  // Selling boost (owner 11-20): "New this week", plain full list only. Owner 11-21 ("its listed twice"): cut from the
  // page's own rows, and its cards leave the grid, so no listing shows twice and the count stays rows.length.
  const freshRows = newThisWeek(rows.map((r) => r.item), userId, Date.now());
  const showFresh = !searched && !preview && !hadPreview && filters.sort === NO_FILTERS.sort && freshRows.length > 0; // DEC-023: a price or Newest sort has no row above it
  const freshIds = new Set(showFresh ? freshRows.map((i) => i.id) : []);
  // Vinted vs Declutter part 2 #10: "Because you looked at <category>" under it, from the categories looked at on this
  // device or hearted; cut from the same rows, and its cards leave the grid too (no listing twice).
  const [looked] = useState(readLookedCategories);
  const lookedRow = !searched && !preview && !hadPreview ? becauseYouLooked(rows.map((r) => r.item), looked, watching.data ?? new Set<string>(), userId, freshIds) : null;
  const rowIds = new Set([...freshIds, ...(lookedRow?.items.map((i) => i.id) ?? [])]);
  const gridRows = rows.filter((r) => !rowIds.has(r.item.id));
  // F310: a one-letter typo ("lamb") that finds nothing is offered the search that would ("lamp"), within the filters.
  const nearSearch = rows.length === 0 && q !== "" && !zipSearch ? closeSearch(query, others) : null;
  // FTUD-31: a search that names a town ("New Iberia") finds no words in the listings; it is offered the town instead.
  const townSearch = rows.length === 0 && q !== "" && !zipSearch ? townForSearch(query, others) : null;
  const nearFinds = nearSearch !== null && applyBrowseFilters(nearest, filters, nearSearch, drops.data, now, itemWays.data, itemShips.data).length > 0;
  // ONE gate for the list and its cover photos, so the cards arrive in one paint instead of the list first and its
  // photos in a second wave (oneLoadingGatePerScreen.test.ts). The photos query is disabled (never loading) when
  // there is nothing to show.
  // A guest's full list not asked yet (it waits on the preview, above) is loading too, never "Nothing for sale".
  const fullListWaiting = !fullListNow && !fullListAsked && items.data === undefined;
  // #40: a seller whose own listings fill the capped first answer sees bones, not "Nothing for sale", until the full list.
  const listLoading = ((items.isLoading || fullListWaiting) && (!preview || others.length === 0)) || photos.isLoading || drops.isLoading || watching.isLoading || origin.status === "pending" || (needWays && itemWays.isLoading); // DEC-016
  // Owner 11-07 (Vinted review): each heart shows how many saved the item. Read only AFTER the cards have painted,
  // never inside the gate above (a guest from Facebook waits for nothing extra), for guests and members alike.
  const [cardsPainted, setCardsPainted] = useState(false);
  useEffect(() => {
    if (listLoading || cardsPainted) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const raf = requestAnimationFrame(() => { t = setTimeout(() => setCardsPainted(true), 0); });
    return () => { cancelAnimationFrame(raf); if (t) clearTimeout(t); };
  }, [listLoading, cardsPainted]);
  // Q2705 (11-09): index.html's skeleton may carry the first card photos and waits for the cards (declutterShell.ts).
  useEffect(() => {
    if (!listLoading) releaseDeclutterShellForCards();
  }, [listLoading]);
  const saveCounts = useQuery({
    queryKey: ["declutter", "save-counts", others.map((i) => i.id).join(",")],
    // The viewer's own saves at read time, so a heart tap moves the number at once (shownSaves) without a new read.
    // Top 5 #3 (owner 11-19): the same read fills `inDemand` (2+ buyers' offers this week) for the cards' tag.
    queryFn: () => readSaves(others.map((i) => i.id), new Set(watching.data ?? [])),
    enabled: cardsPainted && others.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const savesOf = (id: string): number | null => {
    const read = saveCounts.data;
    if (!read?.counts) return null;
    return shownSaves(read.counts.get(id) ?? 0, read.mine.has(id), watching.data?.has(id) ?? false);
  };
  // ONE card for the grid and the "New this week" row (owner 11-21): `slot` is the card's place among the page's cards.
  const fullGrid = desktop && !mapVisible;
  const firstRowN = declutterFirstRowCount(fullGrid, window.innerWidth);
  // DEC-008: a "New this week" card (inRow) past the first row sits off screen to the right, so it is not above the fold.
  const cardOf = (item: DeclutterItem, miles: number | null, slot: number, inRow = false) => (
    <ItemCard item={item} photoPath={cover.get(item.id)} miles={miles} approximate={origin.status === "ready" && origin.approximate}
      firstRow={slot < firstRowN} aboveFold={slot < (inRow ? firstRowN : declutterAboveFoldCount(fullGrid, window.innerWidth, window.innerHeight))}
      tag={isNewSince(item, newSince, droppedIn.data) ? "new" : outlook.get(item.id)?.tonight ? "drop" : saveCounts.data?.inDemand?.has(item.id) ? "demand" : item.delivery_size !== "small" && item.current_price_cents > 0 ? "delivery" : null /* DEC-015: free items are never delivered */}
      bundle={item.seller_id !== userId && (bundles.data?.has(item.seller_id) ?? false)} mine={!!userId && item.seller_id === userId} saves={savesOf(item.id)} ships={itemShips.data?.has(item.id) ?? false}
      save={member ? { on: !!watching.data?.has(item.id), toggle: () => toggleWatch.mutate({ id: item.id, on: !watching.data?.has(item.id) }), pending: toggleWatch.isPending && toggleWatch.variables?.id === item.id } : undefined}
      guestSaveTo={guestSaveTo} />
  );
  const { sorts: resultsSorts, sortNow } = sortChoices(origin.status === "ready", filters.sort);
  const resultsSort = { sorts: resultsSorts, sort: sortNow };
  // Offline with nothing loaded is never "Nothing for sale yet" (Q571).
  const itemsPhase = useFeedPhase(items);
  // Owner 11-14 (Depop/Vinted audit item 7): a phone search shows the query and a Filter | Sort bar over the grid.
  const phoneResults = !desktop && q !== "" && itemsPhase !== "offline-empty";
  const ask = { origin, asked, asking, canAskAgain, deviceNote, askDevice, zip, fromSavedSearch, guest: !member };

  // OWNER 11-25 ("move the category chips into the filter bc they take up too much space here", signed in and out): no
  // category chip row on any width (desktop moved them 11-21). Category is the Filters sheet's FIRST section
  // (declutterFilterSections), and a category that is on shows as one small "Home decor ×" chip above the cards
  // (DeclutterActiveFilters) and in the Filters icon's count. Guard: src/test/phoneCompactBrowse1125.test.tsx.
  const header: DeclutterBrowseHeader = desktop
    ? {
        count: listLoading || preview || items.isError ? undefined : forSaleCount(rows), // DEC-007: on-hold items are not counted
        end: (
          // Owner 11-21 (header polish): a guest's row is centred (DeclutterGuestHome), so the strip adds no bottom
          // padding there (it lifted the controls 2px off the count's centre line, measured on www at 1440); a member's
          // strip still sits on SectionTabs' underline (items-end), 2px up as before.
          <div data-feed-strip="" className={`ml-auto flex shrink-0 items-center gap-2 ${member ? "pb-0.5" : ""}`}>
            {/* Owner 11-21 (desktop header): the row keeps the count, then two plain icons: search (opens into the field,
                and stays open while it holds words) and Filters, which now holds the categories and "Use my location". */}
            <InlineListSearch value={query} onChange={setQuery} label={t("decl.searchItems")} />
            {/* V-201: on desktop the sliders carry the word "Filters" (search stays an icon, owner 11-21). */}
            <FiltersIconButton plain word={t("decl.filters")} open={filtersOpen} count={filterCount} buttonRef={filtersButtonRef} onClick={() => setFiltersOpen((o) => !o)} />
            {member && <MapToggleButton visible={mapVisible} onToggle={toggleMap} disabled={items.isError} />}
          </div>
        ),
      }
    : {
        // Phone (owner 11-08, the Vinted header): "Search Declutter" is its own full-width bar with Filters inside its
        // right end; the tabs row under it carries only the tabs.
        search: (
          <SectionSearchBar noun="Declutter" home="/declutter" value={query} onChange={setQuery}
            filter={<FiltersIconButton plain open={filtersOpen} count={filterCount} buttonRef={filtersButtonRef} onClick={() => setFiltersOpen(true)} />} />
        ),
      };

  const sheet = (
    <DeclutterFilterSheet
      open={filtersOpen}
      onOpenChange={setFiltersOpen}
      anchorRef={filtersButtonRef}
      sections={declutterFilterSections({ filters, onChange: setFilters, maxMiles, onMaxMiles: setMaxMiles, ask, showDrops, sellerDelivery: sellerDeliveryOn, shipping: shippingOn, onPlace: goToPlace })}
      filterCount={filterCount}
      shown={listLoading || preview ? null : forSaleCount(rows)}
      onClearAll={clearAll}
      view={desktop || !member ? undefined : { value: phoneView, set: setPhoneView }}
    />
  );

  // DEC-032: on a phone the map replaces the list, so a search that finds nothing gets the list's ways out beside it.
  const mapEmptyActions: ReactNode = rows.length === 0 && searched && !desktop ? (
    <MapEmptyActions query={query} category={filters.category} guest={!member} nearSearch={nearFinds ? nearSearch : null}
      onNear={() => setQuery(nearSearch!)} onShowAll={() => { setQuery(""); clearAll(); }} />
  ) : undefined;
  const map = (flush: boolean) => (
    <Suspense fallback={<Skeleton className="h-full w-full rounded-2xl" />}>
      <DeclutterMap
        rows={rows}
        pins={pins.data}
        pinsLoading={pins.isLoading}
        pinsError={pins.isError}
        onRetry={() => void pins.refetch()}
        cover={cover}
        approximate={origin.status === "ready" && origin.approximate}
        flush={flush}
        emptyActions={mapEmptyActions}
      />
    </Suspense>
  );

  let body: ReactNode;
  if (items.isError) {
    body = <ErrorState variant="inline" title={t("decl.loadFailed")} body={declutterErrorMessage(items.error)} onRetry={() => void items.refetch()} />;
  } else if (listLoading) {
    // ONE PAINT: the origin line and the cards arrive together (Q?declutter-settle: CLS 0.0322 at 375 on prod).
    body = <DeclutterBrowseBones map={desktop && mapVisible} full={desktop && !mapVisible} />;
  } else if (!desktop && mapShown) {
    // DA-13: the map's way back is on the map, not only inside Filters > View (where the map itself stays, owner 2026-10-20).
    body = (
      <div className="space-y-2">
        <div className="flex justify-end">
          <Button type="button" variant="outline" size="sm" className="rounded-full" data-map-back="" onClick={() => setPhoneView("list")}>
            {t("decl.showList")}
          </Button>
        </div>
        {/* Deep audit 11-22 #8: the floating "+ Sell" covered the map's main cluster of pins; it steps aside on the map. */}
        <HideSectionCreateFab />
        <div className="h-[calc(100dvh-19rem)] min-h-[320px]">{map(false)}</div>
      </div>
    );
  } else {
    // F055 (UI audit 11-09): what is filtered, each removable.
    const chips = <DeclutterActiveFilters filters={filters} maxMiles={from ? maxMiles : null} onChange={(next) => { setFilters(next.filters); setMaxMiles(next.maxMiles); }} />;
    // The filters a saved search keeps: words, category, price, distance and (BUY-13) Free, porch pickup, price drops and
    // condition; the sheet shows them. Sort is how the list is ordered, not what it alerts on.
    // FTUD-244: a guest's search gets "Get an alert when one is listed" (through sign-up) where a member gets Alert me.
    const guestAlert = !member && q ? <GuestAlertLink to={`/declutter${window.location.search}`} /> : null;
    const saveSearch = (compact: boolean) => member && (q || filters.category || filters.minDollars !== null || filters.maxDollars !== null || (from && maxMiles !== null) || hasExtras(saveExtras)) && (
      <SaveSearchButton compact={compact} userId={userId} editId={params.get("edit")}
        draft={{ section: "declutter", query, category: filters.category, minDollars: filters.minDollars, maxDollars: filters.maxDollars, radiusMiles: from ? maxMiles : null, origin: from ?? null, extras: saveExtras }} />
    );
    const list = (
      <div className={rows.length === 0 ? "flex min-h-0 min-w-0 flex-1 flex-col gap-4" : "min-w-0 space-y-4"}>
        {q !== "" && !preview && <Suspense fallback={null}><DeclutterSearchSuggest query={query} titles={nearest.map((r) => r.item.title)} onPick={setQuery} /></Suspense>}
        {/* Owner 11-14 (Depop/Vinted audit item 7): a phone search shows the query and a Filter | Sort bar over the grid.
            DEC-018: in one tight block (the query, its count and a compact Save on one row, the chips, then the bar), so
            the first card is not pushed under five 44px rows at 375. */}
        {phoneResults ? (
          <div className="space-y-2" data-results-block="">
            <div className="flex items-start justify-between gap-2">
              <DeclutterResultsHead query={query} count={preview ? null : forSaleCount(rows)} />
              {saveSearch(true)}
            </div>
            {chips}
            <DeclutterResultsBar filterCount={filterCount} searching={query.trim() !== ""} onFilters={openFilters} {...resultsSort} onSort={(sort) => setFilters((f) => ({ ...f, sort }))} />
          </div>
        ) : <>{chips}{saveSearch(false)}</>}
        {/* Owner 11-21: "Use my location" is in Filters at every width; here, what it did ("Near you") or, on a computer,
            why it could not (the device's note: denied, timed out). */}
        {itemsPhase !== "offline-empty" && <>{!phoneResults && <DeclutterNearYou ask={ask} maxMiles={maxMiles} closest={sortNow === "closest"} onChange={() => openFilters("distance")} />}<DeclutterSavedNear ask={ask} maxMiles={maxMiles} /><DeclutterMilesOrigin ask={ask} onChange={() => openFilters("distance")} /><DeclutterAddZip ask={ask} maxMiles={maxMiles} onPlace={goToPlace} /></>}
        {desktop && itemsPhase !== "offline-empty" && <DeclutterDeviceNote ask={ask} />}
        {/* Audit 1110 F311: an emoji alone is no search, so every item shows; say why instead of looking like a match. */}
        {wordlessSearch && rows.length > 0 && (
          <p className="text-ds-13 text-muted-foreground" role="status" data-search-wordless="">{t("decl.wordless")}</p>
        )}
        {member && !searched && !preview && <OwnItemsNote count={ownCount} />}
        {itemsPhase === "offline-empty" ? (
          <OfflineEmptyState body={t("decl.offline")} onRetry={() => void items.refetch()} />
        ) : rows.length === 0 ? (
          // The shared empty state every Browse wears (owner, 2026-10-19: Homes' style, same place), in Jobs' slot (owner 11-12).
          <div className={BROWSE_EMPTY_SLOT} data-browse-empty-slot="">
          {/* Area 05 #9 (11-18): the floating "+ Sell" covered this state's own "Ask for…" link; it steps aside here. */}
          <HideSectionCreateFab />
          <BrowseEmptyState
            icon={Sofa}
            title={zipSearch ? t("decl.empty.zip", { q }) : q ? t("decl.empty.search") : filters.freeOnly && filterCount === 1 ? t("decl.empty.free") : distanceOnly ? t("decl.empty.withinN", { miles: maxMiles }) : filters.tradesOnly && filterCount === 1 ? t("decl.empty.trades") : filters.category && filterCount === 1 ? t("decl.empty.category", { category: CATEGORY_LABEL[filters.category] ? t(`decl.cat.${filters.category}` as MsgKey) : t("decl.empty.thisCategory") }) : filterCount > 0 ? t("decl.empty.filters") : others.length === 0 ? (origin.status === "ready" ? t("decl.empty.none") : t("decl.empty.noneAnywhere")) : t("decl.empty.close")}
            // The category line no longer says "tap it again": the category chips left Browse for the filter sheet
            // (owner 2026-10-21); the Clear button below is the way back to everything.
            body={zipSearch ? t("decl.emptyBody.zip") : q ? t("decl.emptyBody.search") : filters.freeOnly && filterCount === 1 ? t("decl.emptyBody.free") : distanceOnly ? t("decl.emptyBody.close") : filters.tradesOnly && filterCount === 1 ? t("decl.emptyBody.trades") : filters.category && filterCount === 1 ? t("decl.emptyBody.category") : filterCount > 0 ? t("decl.emptyBody.filters") : others.length === 0 ? t("decl.emptyBody.none") : t("decl.emptyBody.close")}
            action={
              // Owner 2026-10-30 (via the lead): nothing for sale at all is a real empty state for everyone who has
              // Declutter, never "Opens soon": Sell something, and Post what you're looking for (NothingForSaleActions).
              !searched && others.length === 0 ? <NothingForSaleActions guest={!member} /> :
              <div className="flex flex-col items-center gap-2">
                {zipSearch && (
                  <Button type="button" variant="default" size="sm" className="rounded-full" data-testid="declutter-zip-near" onClick={() => nearZip(q)}>
                    {t("decl.zipNear", { zip: q })}
                  </Button>
                )}
                {townSearch && (
                  <Button type="button" variant="default" size="sm" className="rounded-full" data-testid="declutter-town-near" onClick={() => nearPlace(townSearch)}>
                    {t("decl.zipNear", { zip: townSearch.zip })}
                  </Button>
                )}
                {nearFinds && (
                  <Button type="button" size="sm" className="rounded-full" data-near-search={nearSearch} onClick={() => setQuery(nearSearch!)}>
                    {t("decl.searchInstead", { word: nearSearch ?? "" })}
                  </Button>
                )}
                {distanceOnly && maxMiles !== null && (
                  <Button type="button" size="sm" className="rounded-full" data-widen-distance="" onClick={() => setMaxMiles(widerMiles(maxMiles))}>
                    {widerMiles(maxMiles) === null ? t("decl.anyDistance") : t("decl.widenTo", { miles: widerMiles(maxMiles) ?? "" })}
                  </Button>
                )}
                {/* FTU-0711: the free-only empty line says "give something away", so it carries the button for it. */}
                {filters.freeOnly && filterCount === 1 && !q && !zipSearch && (
                  <Button type="button" size="sm" className="rounded-full" data-free-give-away="" onClick={() => navigate(SELL_FREE_PATH)}>{t("decl.fv.giveAway")}</Button>
                )}
                {searched && (
                  <Button type="button" variant="outline" size="sm" className="rounded-full" data-testid="declutter-clear-search" onClick={() => { setQuery(""); clearAll(); }}>
                    {/* Not "Clear search": that name is the search field's own ✕ (searchFieldsAllChecked). */}
                    {t("decl.showAll")}
                  </Button>
                )}
                {guestAlert}
                <WantedLink query={query} category={filters.category} guest={!member} />
              </div>
            }
          />
          </div>
        ) : (
          <>
          {showFresh && <Suspense fallback={null}><DeclutterNewThisWeek items={freshRows} full={fullGrid} card={(it, n) => cardOf(it, rows.find((r) => r.item.id === it.id)?.miles ?? null, n, true)} /></Suspense>}
          {lookedRow && <Suspense fallback={null}><DeclutterLookedRow category={lookedRow.category} items={lookedRow.items} full={fullGrid} firstN={showFresh ? firstRowN : 0} card={(it, k) => cardOf(it, rows.find((r) => r.item.id === it.id)?.miles ?? null, k, true)} /></Suspense>}
          {showFresh && <AllItemsHeading />}
          {/* Owner 12-12 ("not a smooth scroll"): a page of cards at a time, never all ~400 at once (DeclutterGrowingGrid). */}
          <DeclutterGrowingGrid className={fullGrid ? DECLUTTER_GRID_FULL : DECLUTTER_GRID} rows={gridRows} rowKey={(r) => r.item.id}
            renderRow={({ item, miles }, index) => cardOf(item, miles, index + (showFresh || lookedRow ? firstRowN : 0))} />
          </>
        )}
        {rows.length > 0 && !preview && (
          <BrowseEndCard
            // Widen one step (DISTANCE_CHOICES), up to "Any distance"; none when the distance is already any (lead,
            // 2026-10-19).
            onWiden={from && maxMiles !== null ? () => setMaxMiles(widerMiles(maxMiles)) : undefined}
            widenLabel={from && maxMiles !== null ? (widerMiles(maxMiles) === null ? t("decl.anyDistance") : t("decl.widenTo", { miles: widerMiles(maxMiles) ?? "" })) : undefined}
            // FTU-0738: after a search, the next step is an alert (the same Save button as above the cards).
            footnote={<>{saveSearch(true)}{guestAlert}<WantedLink query={query} category={filters.category} guest={!member} /></>}
          />
        )}
        {/* "How it works" not on a search, a filter (zip search included) or offline: those get the way out (spec 12-03
            section 4, design rule 7), as on Jobs. Then the gift guides banner, revealed together (DeclutterBrowseEnd). */}
        {!preview && <DeclutterBrowseEnd after={itemsPhase !== "offline-empty" && !searched ? after : undefined} gap={rows.length === 0 ? "column" : "stack"} />}
      </div>
    );
    body = desktop && mapVisible ? (
      // list | map, the map at Jobs' 48% and sticky beside the scrolling list.
      <div data-browse-split="" className="grid grid-cols-[minmax(0,1fr)_48%] gap-6">
        {list}
        <div className="sticky top-1 self-start" style={{ height: fill.height ?? 480 }}>{map(false)}</div>
      </div>
    ) : list;
  }

  const head = chrome(header);
  // FTU-0167: Browse says what Declutter is until this member has listed or bought (lazy chunk, off first paint).
  // FTUD-158: "Declutter" is an English word, so a Spanish guest gets a plain line under it saying what it is.
  const newcomer = member ? <SectionNewcomerSubtitle section="declutter" />
    : lang === "es" ? <p className="text-ds-13 text-muted-foreground" data-guest-subtitle="declutter">{t("decl.guestSub")}</p> : undefined;
  return (
    <SectionScreen section="declutter" title="Declutter" subtitle={newcomer} globalSearch={false} search={head.search} mine={head.mine} fab={fab} tabs={head.tabs} homeBack={!member}>
      <div ref={fill.ref} className="contents" />
      {top}
      <div ref={resultsTopRef} data-browse-results-top="" className="scroll-mt-28" aria-hidden />
      {body}
      {sheet}
    </SectionScreen>
  );
}
