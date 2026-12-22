import { useCallback, useEffect, useState, useRef, lazy, Suspense } from "react";
import { browseFilteredEmptyCopy, nextRadiusRung } from "@/lib/browseEmptyCopy";
import { usePersistedBrowseView } from "@/hooks/usePersistedBrowseView";
import { useNavigate } from "react-router-dom";
import { Search, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { wordInLang } from "@/lib/i18n/inLang";
import { PageScaffold } from "@/components/ui/PageScaffold";
import { Skeleton } from "@/components/ui/skeleton";
import { JobCardSkeleton } from "@/components/ui/skeletons/JobCardSkeleton";
import GuestBrowseSkeleton, { GUEST_FEED_GRID_CLASS, GUEST_FEED_RESERVE_CLASS } from "@/components/GuestBrowseSkeleton";
import { GuestEmptyStateActions } from "@/components/dashboard/GuestEmptyStateActions";
import JobCard from "@/components/dashboard/JobCard";
import { BrowseTasksToolbar } from "@/components/dashboard/BrowseTasksToolbar";
import { BrowseFiltersButton } from "@/components/dashboard/browseTasksToolbar/BrowseTasksActions";
import { JobActiveFilters } from "@/components/dashboard/JobActiveFilters";
import { GuestBrowseHeaderRow, guestOpenJobsLabel } from "./GuestBrowseHeaderRow";
import { useDashboardFilters } from "@/hooks/useDashboardFilters";
import { sheetResultCount } from "@/pages/home/headerJobCount";
// Lazy-load the map so the map chunk (and Apple's MapKit JS script) only
// loads when guests actually toggle to map view. List view stays cheap.
const BrowseMap = lazy(() =>
  import("@/components/BrowseMap").then((m) => ({ default: m.BrowseMap })),
);

// Guests may open a job preview (Apple "preview before signup"): title, category, parish, budget (JOBS-29).
// Q2705 (11-17): loaded when first opened, and warmed once the page settles. A static import put the dialog stack
// (dialog.tsx, Radix Dialog, react-remove-scroll, focus scope: ~12 KB gz) into browse-first-screen, the chunk signed-in
// /jobs shares for JobCard, so every phone's /jobs and guest /browse downloaded it before the first card.
// Guard: src/test/guestJobPreviewLoadsOnOpen.test.ts.
// loadModule: a prevented preload (recovery reload) answers null, and the tap waits on untilReload() instead of throwing.
const loadGuestJobPreview = () => loadModule(() => import("@/components/dashboard/GuestJobPreview"));
const GuestJobPreview = lazy(() => loadGuestJobPreview().then((m) => (m ? { default: m.GuestJobPreview } : untilReload())));
// First launch 12-03: the end of the list (end card + text "How it works") loads after the list is on screen, so it
// stays out of the first-screen chunk. optionalLazy (review 12-03): a failed load of this extra draws nothing instead of
// replacing the whole page (job list included) with the error screen; loadModule, as the loader above. Guard: src/test/firstLaunchPolish1203.test.tsx.
const loadGuestListEnd = () => loadModule(() => import("@/components/sections/GuestListEnd"));
const GuestListEnd = optionalLazy(() => loadGuestListEnd().then((m) => (m ? { default: m.GuestListEnd } : untilReload())), "GuestListEnd");
const MapShowListPill = lazy(() => import("@/components/dashboard/MapShowListPill").then((m) => ({ default: m.MapShowListPill })));
// Owner 12-12: the round "+" (Post a job) loads after the list, outside /browse's critical path (measured: in the page
// chunk it cost /browse +2,236 B gz); a failed load draws nothing rather than the error screen.
const SectionCreateFab = optionalLazy(() => import("@/components/sections/SectionCreateFab").then((m) => ({ default: m.SectionCreateFab })), "SectionCreateFab");
const GuestHowItWorks = optionalLazy(() => import("@/components/sections/GuestHowItWorks").then((m) => ({ default: m.GuestHowItWorks })), "GuestHowItWorks");
import { whenPageSettled } from "@/lib/pageSettled";
import { loadModule, untilReload } from "@/lib/loadModule";
import { optionalLazy } from "@/lib/optionalLazy";
import { useSectionsOpen } from "@/components/landing/useSectionsOpen";
import { TIER_PERKS } from "@/lib/subscriptionTiers";
import { usePageMeta } from "@/hooks/usePageMeta";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { signupUrlFor, NOTIFY_SIGNUP_URL } from "@/lib/jobIntent";
import PullToRefreshWrapper from "@/components/PullToRefreshWrapper";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { GuestSectionSwitch } from "@/components/sections/GuestSectionSwitch";
import { GuestIntro } from "@/components/sections/GuestIntro";
import { AppTopBar } from "@/components/sections/AppTopBar";
import { SectionSearchBar } from "@/components/sections/SectionSearchBar";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { guestHasLandingPage } from "@/lib/guestHasLandingPage";
import { useOnlineStatus } from "@/lib/useOnlineStatus";
import { feedPhase } from "@/lib/feedPhase";
import { useBrowseShellHandoff } from "./fetchGuestJobs";
import { useGuestFeedKeepsLooking, useGuestJobFeed } from "./useGuestJobFeed";
import { useLoadMoreSentinel } from "./useLoadMoreSentinel";
import { useArrivalGate } from "@/hooks/useArrivalGate";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import { useGuestPosterEnrichment } from "./useGuestPosterEnrichment";
import { useGuestSessionCheck } from "./useGuestSessionCheck";
import { useGuestJobSheet } from "./useGuestJobSheet";

/** Calls onMount once it is drawn: inside a Suspense beside a lazy part, it says when that part is on screen. */
function OnMount({ onMount }: { onMount: () => void }) {
  useEffect(onMount, [onMount]);
  return null;
}

/**
 * DashboardGuest — read-only "browse" view shown to logged-out visitors,
 * reached natively (the iOS/Android app's guest home) and on the web at
 * `/browse`.
 *
 * SHELL SPLITS ON WIDTH, never on `isNativePlatform` (Q2836, owner pop-up 2026-11-29: "One look for both"; CLAUDE.md:
 * phone web == native app). `appLook` is every screen but the wide desktop browser (useIsWebDesktop), the same axis
 * PublicLayout's `phoneAppChrome` uses for Legal/Help/Support. Guard: src/test/oneLookPhoneAndApp1129.test.tsx.
 *
 *   - Phone web and the app: the in-app dashboard chrome (PageScaffold, AppTopBar), so a guest sees the actual
 *     marketplace surface, not marketing chrome it can't be part of yet.
 *   - Desktop web: PublicHeaderPage, the SAME shell as /legal, /help and /support (marketing Navbar, site Footer):
 *     the app's fixed-viewport frame there had no footer and no way back to the rest of the site.
 *
 * Every interactive action routes to /signup (Apple's "preview before signup", no private data). It lives beside
 * Dashboard.tsx because Dashboard assumes a signed-in user throughout; the Browse toolbar is the SAME component
 * (BrowseTasksToolbar on useDashboardFilters), so filters and feed behave identically (SavedSearches hides itself).
 */

/**
 * The guest feed's card grid: ONE constant, so the loading skeletons and the loaded cards cannot drift out of shape (a
 * skeleton laid out unlike what replaces it is a layout shift the moment the query lands). Two columns from `md` up,
 * matching /jobs (V9, visual audit 2026-08-24: /browse stranded one narrow column in a panel `ds-desktop-wide` makes
 * wide). `md`, not `lg`: /jobs is web-only, so 768-1023px is a band where both are reachable and must agree. Below `md`
 * one column at the shared 12px `gap-list` pitch (Q213a); `gap-4` only for two columns.
 */
// Defined beside GuestBrowseSkeleton so the chunk-load placeholder lays its
// bones out on the very grid the cards land on (Q169).
const FEED_GRID_CLASS = GUEST_FEED_GRID_CLASS;
/** The app look's list end: the dock clearance (pb-safe-nav's sum) plus the round "+"'s own (owner 12-12). */
const GUEST_FAB_BOTTOM_CLASS = "pb-[calc(var(--safe-area-bottom,0px)+var(--bottom-nav-h,96px)+1rem+var(--section-fab-clearance,0px))]";

const DashboardGuest = () => {
  const navigate = useNavigate();
  // Audit 11-30 #33: the page's words (its title, the open-jobs count, the empty and error lines) follow a language
  // switch at once; before, the page never re-rendered on one and stayed English until a reload. This subscribes.
  useLanguage();
  // Title/description/canonical/og come from the table api/share.ts also
  // serves pre-JS (src/lib/publicPageMeta.mjs), so the two cannot drift.
  usePageMeta({
    ...PUBLIC_PAGE_META["/browse"],
    geoRegion: "US-LA",
    geoPlacename: "Louisiana",
  });

  const [storedView, setView] = usePersistedBrowseView("list");
  // Q2836: the in-app look on phone web and in the app alike; only the wide desktop browser gets the site frame.
  const appLook = !useIsWebDesktop();
  // JOB-021: the app look has no map (owner 08-19), so a Map remembered from a signed-in session never strands a guest.
  const view = appLook ? "list" : storedView;

  // Public open-jobs feed — no auth required (open_jobs_browse view is RLS-public).
  // TWO queries, deliberately, not one. One queryFn that awaited the list THEN poster names + rating stats kept the
  // skeleton up for the whole chain (prod: paint 244ms, list ~1.3s, cards ~2.3s), for nothing a guest card renders but
  // the rating badge (reviewCount > 0). Split, the enrichment starts when the list lands, and the list waits for it at
  // most ARRIVAL_CAP_MS (`feedReady`, Q169); every enrichment field is optional and the card hides absent signals.
  const feed = useGuestJobFeed();
  const { baseJobs, status: jobsStatus, fetchStatus: jobsFetchStatus, refetch } = feed;

  // Social-proof enrichment (poster names, avatars, tiers, ratings); the feed waits at most for it to settle.
  const { jobs, enrichmentSettled } = useGuestPosterEnrichment(baseJobs);

  // Q332: "is the list in" is the query's STATUS, never `!isLoading` — a query
  // paused offline is not loading and has no data (see feedPhase).
  const { online } = useOnlineStatus();
  const phase = feedPhase({ status: jobsStatus, fetchStatus: jobsFetchStatus }, online);
  const arrived = useArrivalGate(phase === "ready" || phase === "error", enrichmentSettled);

  // Same filter engine the authenticated dashboard uses (search, category, budget, radius, expiry, sort); guests pass no
  // user, profile or availability. Guests WAIT THE FULL 20 MINUTES like any free viewer (owner 2026-09-01: guest 20,
  // free 20, Basic 15, Pro 10, Elite 0): the old `earlyAccessExempt: true` let anyone read early jobs by logging out.
  // The flag is gone, not passed `false`: public.early_access_cutoff() enforces it server-side.
  const filters = useDashboardFilters({
    allJobs: jobs,
    userId: undefined,
    profile: null,
    helprTier: null,
    helperAvailability: [],
    // A guest has no tier, so every card here renders at the free rate — the
    // pay sorts must use the same one or the order won't match the numbers.
    effectiveFee: TIER_PERKS.free.platformFeePercent,
  });
  // JOB-013: a filter keeps reading pages until it has matches; a page that fails with nothing listed is an error.
  const stillLooking = useGuestFeedKeepsLooking(feed, filters.filteredJobs.length);
  const feedReady = arrived && !stillLooking;
  const isError = feed.isError || (feed.moreFailed && filters.filteredJobs.length === 0);
  const loadMoreRef = useLoadMoreSentinel({ hasNextPage: feed.hasMore, isFetchingNextPage: feed.loadingMore, fetchNextPage: feed.loadMore, itemCount: filters.filteredJobs.length });
  // F070: a visit that came with ?q= opens with the field holding the word (useDashboardFilters opens search for a
  // ?q=), unfocused, and it stays even emptied (its X closes it). G1 (app audit 1123, repeat of 1122 #1 High): on the
  // web the field also opens from the header row's search icon, as on member Browse, and then takes focus.
  const [arrivedWithSearch, setArrivedWithSearch] = useState(() => !!filters.searchQuery);
  useEffect(() => { if (!filters.searchOpen) setArrivedWithSearch(false); }, [filters.searchOpen]);

  // Held until the session answer is in; a signed-in visitor is sent to /home (useGuestSessionCheck).
  const sessionChecked = useGuestSessionCheck(navigate);

  // All interactive actions route to signup. Direct redirect matches what
  // authenticated users feel (immediate response, no toast noise).
  //
  // Every action worth gating happens ON a job, so the job rides along as
  // `?redirect=/jobs/<id>`. Signup persists it (see lib/jobIntent) and the
  // signup-pending screen spends it the moment the email is confirmed, so
  // the visitor lands back on the job that motivated them to sign up instead
  // of on a bare dashboard with no trace of it. `signupUrlFor` sanitizes the
  // path; the handful of call sites with no job in scope pass nothing and get
  // a plain `/signup`.
  const requireSignup = useCallback((jobId?: string) => {
    navigate(signupUrlFor(jobId ? `/jobs/${jobId}` : null));
  }, [navigate]);

  // Read-only detail view for guests (JOBS-29); the sheet is its own history entry (F260u, useGuestJobSheet).
  const { detailJob, openDetailJob, closeDetailJob } = useGuestJobSheet(jobs);
  // The preview's code arrives after the first screen is in, so a tap opens it without a wait.
  useEffect(() => whenPageSettled(() => void loadGuestJobPreview().catch(() => { /* the tap retries the load */ })), []);

  // Anchors the desktop-web filter popover to the Filters button, exactly as
  // Dashboard does — the sheet is rendered by BrowseTasksToolbar, a different
  // component, so the two are joined by this ref.
  const filtersButtonRef = useRef<HTMLButtonElement>(null);
  const [endDrawn, setEndDrawn] = useState(false);
  const markEndDrawn = useCallback(() => setEndDrawn(true), []);
  // Review 12-03: the end's chunk starts as soon as the feed is in, whatever it holds, so a later change of filter
  // (filtered-to-nothing, then cleared) finds it loaded. The footer below also stays once it has shown.
  useEffect(() => { if (feedReady) void loadGuestListEnd().catch(() => { /* optionalLazy reports a failed load */ }); }, [feedReady]);
  const [footerShown, setFooterShown] = useState(false);
  // Settled = whatever replaces the loading bones is on screen: the list, the
  // empty state, the error state or the offline notice.
  const feedSettled = feedReady || phase === "offline-empty";
  // First launch 12-03: the list's end (GuestListEnd, or "How it works" under zero jobs) is lazy, so on the web the
  // footer also waits for it: a footer drawn first and then pushed down by the end would be a layout shift. Only in the
  // list view: the map view draws no end, so waiting there would keep the footer away for good.
  const endExpected = view === "list" && feedReady && !isError && phase === "ready" && (filters.filteredJobs.length > 0 || !filters.hasFilters);
  const footerNow = feedSettled && (!endExpected || endDrawn);
  // Latched (review 12-03): once shown, a filter change that waits on the end's chunk does not take the footer away.
  useEffect(() => { if (footerNow) setFooterShown(true); }, [footerNow]);
  // Review 12-03: line 2 ("Each price is what the job pays. Tap one for details.") points at prices, so it is held
  // invisible (its 19px kept: nothing moves) while no job is listed: zero jobs, filtered to nothing, error, offline.
  const hidePriceLine = phase === "offline-empty" || (feedReady && filters.filteredJobs.length === 0);
  // Review 12-03 (if Declutter is ever closed): the zero-jobs "Browse used items for sale (Declutter)" asks the same answer the
  // Jobs | Declutter switch does (one shared query), in the app look only, as the switch does (desktop makes no new request).
  const sectionsOpen = useSectionsOpen(appLook);
  const declutterClosed = appLook && sectionsOpen.settled && !sectionsOpen.open?.has("declutter");

  // Pull-to-refresh: re-runs the guestDashboardJobs query so swiping down on
  // the empty-state / list surface fetches fresh open_jobs_browse rows.
  // Mirrors the pattern used in the authenticated Dashboard at the page root.
  const { containerRef, pullDistance, refreshing, isPulling, canTrigger } = usePullToRefresh({
    onRefresh: async () => { await refetch(); },
  });
  useBrowseShellHandoff(sessionChecked && (feedReady || phase === "offline-empty")); // PERF-SHELL (Q652)
  // Never paint the guest surface before we know whether there's a session.
  if (!sessionChecked) return <GuestBrowseSkeleton />;

  // Web (non-native) scrolls the document, so "clear filters" scrolls the
  // window instead of reaching into the native branch's internal
  // PullToRefreshWrapper container — there is no such container on web (see
  // the shell-split note atop this component).
  const scrollFeedToTop = () => {
    if (appLook) {
      const el = containerRef.current;
      if (el) el.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  // Shared Browse toolbar — the category picker row and the active-filter
  // chips. Search and the filter sheet open from `titleActions`/`actions`
  // in each shell's header below. `user={null}` keeps SavedSearches hidden
  // for guests. Identical on both shells; only the surrounding chrome
  // differs.
  // "+ Post a job"; below 360px "+ Post a job" / "+ Publicar" (the Spanish full label does not fit a 320 row).
  // Bigger text (html.senior-mode, review 12-03): the short label at every width, or the Spanish row runs off the right edge.
  const toolbar = (
    <>
    {/* M13 (iOS audit 11-16): the visible "Jobs | Declutter" switch, the same one guest Declutter starts with. Polish
        audit 11-27 #7: on the web the site bar above already has the Jobs and Declutter icons, so the chips were a second
        header row there; only the app's guest screen (no site bar) keeps them. First launch 12-03: underline tabs, 4px
        under the bar (the scaffold's tightPanelGap, the members' gap). Owner 12-12: the row is the two tabs only; "+ Post a job"
        is the round floating "+" at the bottom right (`postFab`, below). */}
    {appLook && <GuestSectionSwitch at="jobs" />}
    {/* Walk 12-1 (FINDINGS.md:228): the phone shows the category that is ON as a removable chip ("Moving ×"), as member Browse does. */}
    {/* Review 12-03: the chip row owns its 8px under the tab row's hairline (design rule 5); nothing when no category is on. */}
    {appLook && filters.selectedCategory && <div className="pt-2"><JobActiveFilters category={filters.selectedCategory} onClearCategory={() => filters.setSelectedCategory(null)} /></div>}
    {/* First launch 12-03: the intro sentence under the "Jobs" title on the web, above the count row. */}
    {/* Visual check 12-03: "Each price is what the job pays." is held invisible at zero jobs here too, as on a phone. */}
    {!appLook && <GuestIntro at="jobs" desktop hidePriceLine={hidePriceLine} />}
    {/* G1 (app audit 1123): member Browse's header row on the web (count, search icon, Filters). */}
    {!appLook && <GuestBrowseHeaderRow filters={filters} filtersButtonRef={filtersButtonRef} autoFocusSearch={!arrivedWithSearch}
      countLabel={guestOpenJobsLabel({ listedCount: filters.filteredJobs.length, complete: !feed.hasMore, ready: feedReady && !isError && phase === "ready" })} />}
    <BrowseTasksToolbar
      // Same anchor the Filters button carries, so the desktop-web popover
      // opens against it instead of floating.
      filtersAnchorRef={filtersButtonRef}
      titleSrOnly
      // WEB renders this page through `PublicHeaderPage title="Jobs"`,
      // which draws a visible <h1>. Without this the toolbar's own sr-only
      // heading made a SECOND one on the same page. Native has no visible
      // title (PageScaffold's card is the H logo), so there the toolbar's
      // heading is the only one and must stay.
      // M13: in the app the header (AppTopBar) carries the page's h1 now, so the toolbar draws none on either shell.
      renderHeading={false}
      filters={filters}
      user={null}
      helperAvailability={[]}
      view={view}
      setView={setView}
      onClearAllFilters={scrollFeedToTop}
      // The app's guest Jobs has no map (owner 2026-08-19, below): the Filters icon it gained 11-25 opens the sheet
      // without the List / Map row.
      hideViewToggle={appLook}
      // Polish audit 11-27 #115: the sheet's button reads "Show 4 jobs" as it does signed in (board 24's truth rule:
      // a number only when it is exact, so not while more pages remain, the map or an error).
      resultCount={sheetResultCount({ listedCount: filters.filteredJobs.length, listComplete: !feed.hasMore, listOnScreen: view === "list" && feedReady && !isError && phase === "ready" })}
    />
    </>
  );

  const mapView = (
    <Suspense
      fallback={
        <div className="p-4">
          <Skeleton className="h-full w-full rounded-2xl" />
        </div>
      }
    >
      <BrowseMap
        // JOB-020: a pin's job opens the same preview a list tap does (look first), not the sign-up form.
        onJobAction={(id) => { const j = jobs.find((x) => x.id === id); if (j) openDetailJob(j); else navigate(`/jobs/${id}`); }}
        filters={filters.mapFilter}
        onClearFilters={filters.clearFilters}
        // Guests have no tier, so they see the free-plan rate — the same
        // assumption the guest JobCard below already makes, so list and map
        // quote one number.
        effectiveFee={TIER_PERKS.free.platformFeePercent}
        emptyStateCta={{
          label: wordInLang("pub.guest.notifyCta", "Get job alerts"),
          onClick: () => navigate(NOTIFY_SIGNUP_URL),
        }}
      />
    </Suspense>
  );

  // `feedBottomClass` fills the slot `pb-safe-nav` filled before (dock
  // clearance for MobileNav, which never renders for guests — see the
  // original comment this replaced): on web the page ends in the real
  // Footer, not a bottom dock, so a small fixed gap stands in for it instead.
  // Owner 12-12: the app look's round "+" floats over the list's end, so the list ends its clearance higher
  // (--section-fab-clearance, set while the button shows; SectionCreateFab), and the last row is never under it.
  const feedBottomClass = appLook ? GUEST_FAB_BOTTOM_CLASS : "pb-4";
  // Web: no screen-tall reserve (Q1312: it left a big blank gap above the
  // footer). The Footer waits for the feed instead (the page's footer prop is feedSettled):
  // a footer first painted under settled content is a new node, not a shift.
  // First launch 12-03: a column, so the zero-jobs state and the "How it works" under it stack (in the app look with no
  // stray scroll: min-h-full is gone).
  const emptyWrapperClass = appLook ? "flex-1 flex flex-col" : "flex flex-col";

  const feedList = (
    <>
      {phase === "offline-empty" ? (
        /* Offline with nothing loaded yet (Q332): say exactly that. Not the
           skeleton (nothing is coming) and not the empty state (we do not
           know that there are no jobs). The query resumes by itself when
           the connection returns (TanStack onlineManager). */
        <div className={emptyWrapperClass}>
          <EmptyState
            icon={WifiOff}
            title={wordInLang("pub.guest.offlineTitle", "You're offline.")}
            body={wordInLang("pub.guest.offlineBody", "Open jobs will load here as soon as you're back online.")}
            action={
              <Button variant="outline" size="sm" onClick={() => void refetch()}>{wordInLang("core.tryAgain", "Try again")}</Button>
            }
          />
        </div>
      ) : !feedReady ? (
        /* Loading feed — shape-matched JobCardSkeletons (the dashboard's
           primitive), so the cards swap in with no layout shift. A cold
           visit draws them too (owner at launch, 2026-10-07, Q1368: real
           jobs are public now, so an "empty" outline would flash first). */
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          // Reserve (Q169): the same class the chunk-load skeleton uses; see
          // GUEST_FEED_RESERVE_CLASS for the measured reason.
          className={`${FEED_GRID_CLASS} ${feedBottomClass} ${GUEST_FEED_RESERVE_CLASS}`}
        >
          <span className="sr-only">Loading jobs…</span>
          {/* Six, GuestBrowseSkeleton's count: the chunk-load frame's picture. */}
          {Array.from({ length: 6 }).map((_, i) => (
            <JobCardSkeleton key={i} />
          ))}
        </div>
      ) : filters.filteredJobs.length === 0 ? (() => {
        // Geo-aware empty copy mirrors the authed BrowseTasksFeed
        // (#690 parity): when "Near me" is active and coords
        // resolved, suggest a concrete wider radius rather than a
        // generic "widen your parish".
        // Only a radius that RAN (A2-B5): before location is shared it keeps every job.
        const nearbyActive = filters.nearbyApplied;
        const currentMiles = filters.nearbyMiles ?? 0;
        const nextMiles = nextRadiusRung(currentMiles);
        return (
        <div className={emptyWrapperClass}>
          {isError ? (
          // Audit 11-21 (P16): "Pull down to refresh, or tap Try again" on desktop web, which has neither. The inline card
          // and one retry line, as on /helprs and /search.
          <ErrorState
            variant="inline"
            title={wordInLang("pub.jobsLoadFailed", "We couldn't load jobs.")}
            body={wordInLang("pub.retryBody", "Try again. If it sticks, our end is having a hiccup, not yours.")}
            onRetry={() => refetch()}
          />
          ) : (
          <EmptyState
            icon={Search}
            // Review 12-03 (design rule 5): in the app look "How it works" follows the zero-jobs state and carries the
            // bottom clearance itself, so the state is the bare look (the dock's layout without its bottom padding).
            variant={appLook && !filters.hasFilters ? "bare" : undefined}
            title={
              filters.hasFilters
                ? browseFilteredEmptyCopy({ searchQuery: filters.searchQuery, activeFilterCount: filters.activeFilterCount, nearbyActive, currentMiles, nextMiles }).title
                : wordInLang("pub.guest.emptyTitle", "No open jobs right now.")
            }
            body={
              filters.hasFilters
                ? browseFilteredEmptyCopy({ searchQuery: filters.searchQuery, activeFilterCount: filters.activeFilterCount, nearbyActive, currentMiles, nextMiles }).body
                : wordInLang("pub.guest.emptyBody", "New jobs show up here as people post them.")
            }
            action={
              <GuestEmptyStateActions
                hasFilters={filters.hasFilters}
                nearbyActive={nearbyActive}
                nextMiles={nextMiles}
                onWiden={() => filters.setLocationFilter(`nearby:${nextMiles}`)}
                onShowAllLocations={() => filters.setLocationFilter("")}
                onClearFilters={filters.clearFilters}
                clearLabel={browseFilteredEmptyCopy({ searchQuery: filters.searchQuery, activeFilterCount: filters.activeFilterCount, nearbyActive, currentMiles, nextMiles }).clearLabel}
                onNotify={() => navigate(NOTIFY_SIGNUP_URL)}
                onDeclutter={declutterClosed ? undefined : () => navigate("/declutter")}
              />
            }
          />
          )}
          {/* First launch 12-03: zero jobs (no filter, no error) still says how it works; filtered-to-nothing does not. */}
          {!isError && !filters.hasFilters && (
            /* In the app look it is the scroller's last child, so it carries the list's bottom clearance (home indicator). */
            <div className={appLook ? feedBottomClass : undefined}>
              <Suspense fallback={null}><GuestHowItWorks at="jobs" links={appLook} /><OnMount onMount={markEndDrawn} /></Suspense>
            </div>
          )}
        </div>
        );
      })() : (
        // No fade-in (Q169; a 500ms fade left a blank frame). No reserve (Q1312):
        // the Footer mounts only once the feed has settled, so nothing is pulled up.
        <div className={`${FEED_GRID_CLASS} ${feedBottomClass}`}>
          {/* No re-sort here: useDashboardFilters already sorts
              urgent-first (then boosted etc.), so a second
              urgent-only sort was a redundant pass that could only
              ever scramble the tie-breaks below it. */}
          {filters.filteredJobs.map((job, idx) => (
            <JobCard
              key={job.id}
              job={job}
              variant="guest"
              effectiveFee={TIER_PERKS.free.platformFeePercent}
              currentUserId={undefined}
              showApply
              onApply={requireSignup}
              onReport={requireSignup}
              onSelect={openDetailJob}
              index={idx}
            />
          ))}
          {feed.hasMore && <div ref={loadMoreRef} className="col-span-full h-px" aria-hidden="true" />}
          {/* First launch 12-03: the end card and "How it works" (both columns wide on desktop). */}
          <Suspense fallback={null}>
            <GuestListEnd filters={filters} complete={!feed.hasMore} links={appLook} />
            <OnMount onMount={markEndDrawn} />
          </Suspense>
        </div>
      )}
    </>
  );

  const detailDialog = detailJob && (
    <Suspense fallback={null}>
      <GuestJobPreview job={detailJob} onClose={closeDetailJob} onSignUp={requireSignup} />
    </Suspense>
  );

  if (appLook) {
    return (
      /* Bottom clearance is the `pb-safe-nav` token, never a hardcoded 96px: MobileNav sets --bottom-nav-h: 0px where the
         dock does not render (guests), and an inlined 96px reserved ~146px under the last card for a dock never there. */
      <PageScaffold
        maxWidth="narrow"
        animate
        // The members' gutter (Dashboard, member Declutter): 16px, so the header and the Jobs | Declutter switch sit at
        // the same x on both guest screens and every member one (sim check 11-16: guest Jobs was at 20, the rest at 16).
        tightGutter
        // The members' 4px between the bar and the Jobs | Declutter tab row (Dashboard; owner 11-12). First launch 12-03:
        // the row sits at y58 with nothing clipped (a -mt-2 on the row pushed it out of the panel's overflow-hidden box).
        tightPanelGap
        // No `header` — the guest feed carried a sticky app bar whose only job
        // was to state the brand and hold the two auth actions. Both now live in
        // the title card's single row below, exactly as Home's emblem + bell do,
        // so the screen is one band of chrome over a large title instead of a
        // bar over a card over a title. PageScaffold takes on the top safe-area
        // inset itself when no header is passed.
        // M13 (owner 11-16, replacing 09-11's "no search in the guest bar"): the members' header. AppTopBar with the
        // same SectionSearchBar the member Jobs screen draws (it searches this feed in place), and Log in / Join free
        // where a member's Inbox and photo sit. Guest Declutter draws the same bar (SectionScreen).
        // Owner 11-21, restored 12-01: the back arrow to Home leads the row on phone web (the app has no landing page).
        titleCard={
          <AppTopBar title={tr("nav.jobs")} desktopGap={false} backHome={guestHasLandingPage()}
            search={<SectionSearchBar noun="jobs" home="/browse" value={filters.searchQuery} onChange={filters.setSearchQuery}
              // Owner 11-25 (lead): with the category chips moved into Filters, a signed-out visitor needs the Filters
              // icon to pick one, so the app's guest bar has it as member Jobs and Declutter do. Guard:
              // src/test/phoneCompactBrowse1125.test.tsx.
              filter={<BrowseFiltersButton filters={filters} filtersButtonRef={filtersButtonRef} />} />} />
        }
        // The member Jobs header's title card (Dashboard): the search row's own spacing, nothing clipped.
        titleCardClassName="!overflow-visible z-10"
      >
        {/* The inline List ⇄ Map chips were REMOVED here (owner, 2026-08-19:
            "Don't give the list or map option in the guest page like this.
            Remove it and move jobs up").

            Consequence, recorded deliberately: a signed-out visitor in the app
            has no route to the map, and `view` is pinned to "list" here. That
            is the owner's call, not an oversight. Since 11-25 the guest bar has
            the Filters icon (the category chips moved into Filters), and the
            toolbar opens the sheet with hideViewToggle, so still no map. */}
        {toolbar}

        {/* Inner scroll area — list of cards or map. Map renders flush
            with no padding so its tiles can fill the panel edge-to-edge. */}
        {view === "map" ? (
          <div className="flex-1 min-h-0 overflow-hidden">{mapView}</div>
        ) : (
          // Owner 11-25 (compact rows): no second 16px gutter inside the scaffold's (the rows sat 32px in, the switch
          // above them 16px), and 4px, not 12px, under the switch.
          <PullToRefreshWrapper
            ref={containerRef}
            pullDistance={pullDistance}
            refreshing={refreshing}
            isPulling={isPulling}
            canTrigger={canTrigger}
            className="flex-1 min-h-0 px-0 pt-0 pb-0"
          >
            {/* First launch 12-03: the two intro lines scroll with the list (they carry their own top space). */}
            <GuestIntro at="jobs" hidePriceLine={hidePriceLine} />
            {feedList}
          </PullToRefreshWrapper>
        )}
        {detailDialog}
        {/* Owner 12-12 (Marketplace / Vinted): ONE round "+" at the bottom right, over the dock on the shared clearance
            (bottom-safe-nav, safe-area insets), named "Post a job" (sectionsConfig). Guard:
            src/test/homeOpensOnDeclutter1212.test.tsx. */}
        <Suspense fallback={null}>
          <SectionCreateFab section="jobs" text={wordInLang("pub.guest.postShort", "Post")} round />
        </Suspense>
      </PageScaffold>
    );
  }

  // Owner 11-21: the web title row's back arrow always goes Home (see PublicHeaderPage below).
  const goHome = () => navigate("/");

  // Web: the SAME shell as /legal, /help and /support (owner 2026-08-30: "one component and share the same shell"):
  // PublicHeaderPage, never a hand-rolled PublicLayout + PageHeader. The hand-rolled first version drifted at once (a
  // stray `pt-3` made the title gap 36px, /help 24). The header owns the gap above and below the title; the body adds none.
  return (
    // No `titleActions`: G1 (app audit 1123) puts the count, search icon and Filters in the toolbar's own header row
    // (above), the row member Browse draws, rather than in the title row beside the back arrow.
    // Owner 11-21: "needs a back button to the left of browse jobs" and "just name it jobs not browse jobs". The arrow
    // sits on the title's row (PageHeader's own back slot) and always goes Home, as Declutter's guest page does; the
    // title is "Jobs", the app's own name for this tab (the native branch's AppTopBar says the same).
    <PublicHeaderPage
      title={tr("nav.jobs")}
      width="public"
      onBack={goHome}
      backLabel={tr("nav.goHome")}
      // Owner 2026-11-17: pb-4, not pb-16. With the feed's own pb-4 a short list left ~80px of blank page above the
      // footer; now 32px. The raw-HTML shell (browseShellCards.mjs) draws the same padding.
      bottomPaddingClassName="pb-4"
      footer={footerNow || footerShown}
    >
      <div className="mx-auto page-measure">
        {toolbar}
        {view === "map" ? (
          <div className="relative h-[70vh] min-h-[420px] overflow-hidden rounded-2xl mt-3">
            {/* JOB-021: the members' List pill, so the map has a way back besides Filters > View. */}
            <Suspense fallback={null}><MapShowListPill onClick={() => setView("list")} /></Suspense>
            {mapView}
          </div>
        ) : (
          feedList
        )}
      </div>
      {detailDialog}
    </PublicHeaderPage>
  );
};

export default DashboardGuest;
