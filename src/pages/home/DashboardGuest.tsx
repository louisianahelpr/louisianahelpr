import { useCallback, useEffect, useState, useRef, lazy, Suspense } from "react";
import { browseFilteredEmptyCopy } from "@/lib/browseEmptyCopy";
import { usePersistedBrowseView } from "@/hooks/usePersistedBrowseView";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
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
import { GUEST_JOBS_LIMIT } from "@/lib/guestJobsQuery";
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
// stays out of the first-screen chunk. Guard: src/test/firstLaunchPolish1203.test.tsx.
const GuestListEnd = lazy(() => loadModule(() => import("@/components/sections/GuestListEnd")).then((m) => (m ? { default: m.GuestListEnd } : untilReload())));
const GuestHowItWorks = lazy(() => loadModule(() => import("@/components/sections/GuestHowItWorks")).then((m) => (m ? { default: m.GuestHowItWorks } : untilReload())));
import { queryKeys } from "@/lib/queryKeys";

/** Calls onMount once it is drawn: inside a Suspense beside a lazy part, it says when that part is on screen. */
function OnMount({ onMount }: { onMount: () => void }) {
  useEffect(onMount, [onMount]);
  return null;
}
import { whenPageSettled } from "@/lib/pageSettled";
import { loadModule, untilReload } from "@/lib/loadModule";
import { TIER_PERKS } from "@/lib/subscriptionTiers";
import { usePageMeta } from "@/hooks/usePageMeta";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { signupUrlFor, NOTIFY_SIGNUP_URL, guestLogInUrl } from "@/lib/jobIntent";
import PullToRefreshWrapper from "@/components/PullToRefreshWrapper";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { GuestSectionSwitch } from "@/components/sections/GuestSectionSwitch";
import { SectionAddLink } from "@/components/sections/SectionAddLink";
import { GuestIntro } from "@/components/sections/GuestIntro";
import { AppTopBar } from "@/components/sections/AppTopBar";
import { SectionSearchBar } from "@/components/sections/SectionSearchBar";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { guestHasLandingPage } from "@/lib/guestHasLandingPage";
import { useOnlineStatus } from "@/lib/useOnlineStatus";
import { feedPhase } from "@/lib/feedPhase";
import { fetchGuestJobs, useBrowseShellHandoff } from "./fetchGuestJobs";
import { useArrivalGate } from "@/hooks/useArrivalGate";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import { useGuestPosterEnrichment } from "./useGuestPosterEnrichment";
import { useGuestSessionCheck } from "./useGuestSessionCheck";
import { useGuestJobSheet } from "./useGuestJobSheet";

/**
 * DashboardGuest — read-only "browse" view shown to logged-out visitors,
 * reached natively (the iOS/Android app's guest home) and on the web at
 * `/browse`.
 *
 * SHELL SPLITS ON WIDTH, never on `isNativePlatform` (Q2836, owner pop-up 2026-11-29: "One look for both"; CLAUDE.md:
 * phone web == native app). `appLook` is every screen but the wide desktop browser (useIsWebDesktop), the same axis
 * PublicLayout's `phoneAppChrome` uses for Legal/Help/Support. Guard: src/test/oneLookPhoneAndApp1129.test.tsx.
 *
 *   - Phone web and the app: the in-app dashboard chrome (PageScaffold's two-card layout —
 *     greeting card on top, Browse Tasks card extending to the viewport
 *     bottom) so a guest inside the app sees the actual marketplace surface,
 *     not marketing chrome it can't be part of yet.
 *   - Desktop web: `PublicLayout` — the SAME shell as /legal, /help and /support on desktop
 *     (marketing Navbar with its own Log in / Get Started, and the site
 *     Footer with Company/Legal links). A signed-out visitor landing on
 *     /browse in a browser was getting the app's fixed-viewport dashboard
 *     frame with no footer and no way back to the rest of the site — the
 *     one guest-reachable page that didn't look like it belonged to the same
 *     site as Terms/Rules/Privacy.
 *
 * Every interactive action still routes to /signup so Apple's "preview
 * before signup" requirement is met without exposing private data.
 *
 * Lives parallel to Dashboard.tsx because Dashboard pervasively assumes
 * an authenticated user (Supabase calls scoped by user.id, approval
 * gating, stripe checks). Sharing layout, not logic, is the cleanest
 * boundary — and the Browse toolbar itself is the SAME component the
 * authenticated dashboard renders (BrowseTasksToolbar driven by
 * useDashboardFilters), so the category picker, the active-filter chip row
 * and the feed itself behave identically. SavedSearches is internally gated
 * on a signed-in user, so it correctly stays hidden for guests.
 *
 * On native, the chrome matches Home too: a brand row — emblem, then
 * "Log in" / "Join free" where Home puts its live-job pill and its bell.
 * There is no app bar. The one deliberate difference from Home is that this
 * row carries NO search or filter icons (see the DashboardTitleBar comment
 * below); Home does. On web, search/filters live in PageHeader's
 * `titleActions` instead — Navbar already owns the brand row and the auth
 * actions there.
 */

/**
 * The guest feed's card grid — ONE constant so the loading skeletons and the
 * loaded cards cannot drift out of shape (they did not share a class before,
 * and a skeleton that lays out differently from what replaces it is a
 * guaranteed layout shift the moment the query lands).
 *
 * Two columns from `md` up, matching /jobs (Jobs.tsx renders
 * `grid grid-cols-1 md:grid-cols-2 gap-4`, CARDS_PER_ROW = 2). V9 of the
 * 2026-08-24 visual audit: the two guest browse surfaces rendered the SAME
 * JobCard differently — /jobs in a 2-col grid, /browse as a full-width
 * single-column stack that stranded one narrow column in a wide panel on
 * desktop. The panel really is wide here: PageScaffold's `narrow` column is
 * `max-w-xl ds-desktop-wide`, and `ds-desktop-wide` lifts the cap to
 * `max-width: none` on web-desktop AND in the ≥768 tablet/native band
 * (index.css), so above `md` there was always room for two.
 *
 * `md`, not `lg`, is deliberate and is what makes the two surfaces actually
 * agree: /jobs is web-only (it redirects native visitors here — see the
 * Capacitor guard in Jobs.tsx), so 768–1023px is a band where BOTH are
 * reachable in a browser. Breaking to two columns at `lg` would have left
 * /jobs at two columns and /browse at one across that whole band — the same
 * finding, one breakpoint further along.
 *
 * The mobile rendering is untouched: below `md` this is a single column at
 * the shared 12px `gap-list` pitch (Q213a). Only at `md`+ does it widen to /jobs'
 * `gap-4`, which is the gutter a two-column layout needs.
 */
// Defined beside GuestBrowseSkeleton so the chunk-load placeholder lays its
// bones out on the very grid the cards land on (Q169).
const FEED_GRID_CLASS = GUEST_FEED_GRID_CLASS;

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

  const [view, setView] = usePersistedBrowseView("list");
  // Q2836: the in-app look on phone web and in the app alike; only the wide desktop browser gets the site frame.
  const appLook = !useIsWebDesktop();

  // Public open-jobs feed — no auth required (open_jobs_browse view is RLS-public).
  // TWO queries, deliberately, not one.
  //
  // This used to be a single queryFn that awaited the job list and THEN awaited
  // poster names + rating stats before resolving — so `isLoading` stayed true
  // for the whole chain and the feed showed a skeleton until every request had
  // landed. Measured on production: the page painted at 244ms, the job list
  // arrived at ~1.3s, and the cards did not appear until ~2.3s. That last
  // second bought nothing the card actually renders.
  //
  // JobCard reads exactly ONE enrichment field — the rating badge, and only
  // when reviewCount > 0. posterName/posterAvatarUrl are not rendered on this
  // surface at all. So the cards are complete without the second request, and
  // waiting on it was pure dead time.
  //
  // Split, the enrichment starts the moment the list lands, and the list waits
  // for it for at most ARRIVAL_CAP_MS (see `feedReady` below, Q169) rather than
  // for the whole chain. Every enrichment field is optional on EnrichedJob and
  // the card already hides the signals when they are absent.
  const {
    data: baseJobs = [],
    status: jobsStatus,
    fetchStatus: jobsFetchStatus,
    isError,
    refetch,
  } = useQuery({
    queryKey: queryKeys.dashboard.guestJobs(),
    // The read, the prefetch hand-over and each crew's open-spot count (Q1409).
    queryFn: fetchGuestJobs,
    staleTime: 60 * 1000,
  });

  // Social-proof enrichment (poster names, avatars, tiers, ratings); the feed waits at most for it to settle.
  const { jobs, enrichmentSettled } = useGuestPosterEnrichment(baseJobs);

  // Q332: "is the list in" is the query's STATUS, never `!isLoading` — a query
  // paused offline is not loading and has no data (see feedPhase).
  const { online } = useOnlineStatus();
  const phase = feedPhase({ status: jobsStatus, fetchStatus: jobsFetchStatus }, online);
  const feedReady = useArrivalGate(phase === "ready" || phase === "error", enrichmentSettled);

  // Same filter engine the authenticated dashboard uses — search, category,
  // budget range, location radius, expiry, sort. Guests pass no user /
  // profile / availability.
  //
  // Guests now WAIT THE FULL 20 MINUTES, like any other free viewer.
  // This call used to pass `earlyAccessExempt: true`, on the reasoning that a
  // conversion preview shouldn't impose a subscriber perk's delay on someone
  // evaluating signup. That exemption was the bypass: Early Access is sold as
  // "see new jobs before non-subscribers", and a free member could sign out —
  // or just open a private window — and read the same early jobs for nothing.
  // A perk anyone can have by clicking Log out is not a perk. Owner decided on
  // 2026-09-01: guest 20 min, free 20 min, Basic 15, Pro 10, Elite 0.
  //
  // The flag is gone entirely rather than left passing `false`: it is enforced
  // server-side now (`public.early_access_cutoff()`), so a client flag could
  // not have re-granted the exemption anyway, and a no-op prop that reads as
  // live is exactly the failure mode this codebase keeps hitting.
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
  const postJobLabel = (
    <>
      <span className="min-[360px]:hidden">{wordInLang("pub.guest.postShort", "Post a job")}</span>
      <span className="hidden min-[360px]:inline">{wordInLang("cs.postJob", "Post a job")}</span>
    </>
  );
  const toolbar = (
    <>
    {/* M13 (iOS audit 11-16): the visible "Jobs | Declutter" switch, the same one guest Declutter starts with. Polish
        audit 11-27 #7: on the web the site bar above already has the Jobs and Declutter icons, so the chips were a second
        header row there; only the app's guest screen (no site bar) keeps them. First launch 12-03: underline tabs, 4px
        under the bar (the scaffold's tightPanelGap, the members' gap), with "+ Post a job" at the row's end (someone who came to hire has a way in; /post-job allows a guest). */}
    {appLook && <GuestSectionSwitch at="jobs" end={<SectionAddLink to="/post-job" label={postJobLabel} data-guest-post-job="" />} />}
    {/* Walk 12-1 (FINDINGS.md:228): the phone shows the category that is ON as a removable chip ("Moving ×"), as member Browse does. */}
    {appLook && <JobActiveFilters category={filters.selectedCategory} onClearCategory={() => filters.setSelectedCategory(null)} />}
    {/* First launch 12-03: the intro sentence under the "Jobs" title on the web, above the count row. */}
    {!appLook && <GuestIntro at="jobs" desktop />}
    {/* G1 (app audit 1123): member Browse's header row on the web (count, search icon, Filters). */}
    {!appLook && <GuestBrowseHeaderRow filters={filters} filtersButtonRef={filtersButtonRef} autoFocusSearch={!arrivedWithSearch}
      countLabel={guestOpenJobsLabel({ listedCount: filters.filteredJobs.length, readCount: baseJobs.length, ready: feedReady && !isError && phase === "ready" })} />}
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
      // a number only when it is exact, so not on a full guest read of GUEST_JOBS_LIMIT rows, the map or an error).
      resultCount={sheetResultCount({ listedCount: filters.filteredJobs.length, listComplete: baseJobs.length < GUEST_JOBS_LIMIT, listOnScreen: view === "list" && feedReady && !isError && phase === "ready" })}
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
        onJobAction={requireSignup}
        filters={filters.mapFilter}
        onClearFilters={filters.clearFilters}
        // Guests have no tier, so they see the free-plan rate — the same
        // assumption the guest JobCard below already makes, so list and map
        // quote one number.
        effectiveFee={TIER_PERKS.free.platformFeePercent}
        emptyStateCta={{
          label: wordInLang("pub.guest.notifyCta", "Get pinged when a job lands"),
          onClick: () => navigate(NOTIFY_SIGNUP_URL),
        }}
      />
    </Suspense>
  );

  // `feedBottomClass` fills the slot `pb-safe-nav` filled before (dock
  // clearance for MobileNav, which never renders for guests — see the
  // original comment this replaced): on web the page ends in the real
  // Footer, not a bottom dock, so a small fixed gap stands in for it instead.
  const feedBottomClass = appLook ? "pb-safe-nav" : "pb-4";
  // Web: no screen-tall reserve (Q1312: it left a big blank gap above the
  // footer). The Footer waits for the feed instead (the page's footer prop is feedSettled):
  // a footer first painted under settled content is a new node, not a shift.
  // First launch 12-03: a column, so the zero-jobs state and the "How it works" under it stack (in the app look with no
  // stray scroll: min-h-full is gone).
  const emptyWrapperClass = appLook ? "flex-1 flex flex-col" : "flex flex-col";
  // Settled = whatever replaces the loading bones is on screen: the list, the
  // empty state, the error state or the offline notice.
  const feedSettled = feedReady || phase === "offline-empty";
  // First launch 12-03: the list's end (GuestListEnd, or "How it works" under zero jobs) is lazy, so on the web the
  // footer also waits for it: a footer drawn first and then pushed down by the end would be a layout shift. Only in the
  // list view: the map view draws no end, so waiting there would keep the footer away for good.
  const endExpected = view === "list" && feedReady && !isError && phase === "ready" && (filters.filteredJobs.length > 0 || !filters.hasFilters);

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
        const nextMiles =
          currentMiles < 5 ? 10 : currentMiles < 10 ? 25 : currentMiles < 25 ? 50 : 100;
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
            title={
              filters.hasFilters
                ? browseFilteredEmptyCopy({ searchQuery: filters.searchQuery, activeFilterCount: filters.activeFilterCount, nearbyActive, currentMiles, nextMiles }).title
                : wordInLang("pub.guest.emptyTitle", "Nothing today, neighbor.")
            }
            body={
              filters.hasFilters
                ? browseFilteredEmptyCopy({ searchQuery: filters.searchQuery, activeFilterCount: filters.activeFilterCount, nearbyActive, currentMiles, nextMiles }).body
                : wordInLang("pub.guest.emptyBody", "New jobs post throughout the day — fresh work lands here as neighbors post it. Check back soon.")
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
                onHire={() => navigate("/post-job")}
                onDeclutter={() => navigate("/declutter")}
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
              onToggleSave={requireSignup}
              index={idx}
            />
          ))}
          {/* First launch 12-03: the end card and "How it works" (both columns wide on desktop). */}
          <Suspense fallback={null}>
            <GuestListEnd filters={filters} readCount={baseJobs.length} links={appLook} />
            <OnMount onMount={markEndDrawn} />
          </Suspense>
        </div>
      )}
    </>
  );

  const detailDialog = detailJob && (
    <Suspense fallback={null}>
      <GuestJobPreview job={detailJob} onClose={closeDetailJob} onSignUp={requireSignup} onLogIn={(id) => navigate(guestLogInUrl(id))} />
    </Suspense>
  );

  if (appLook) {
    return (
      /* Bottom clearance uses the `pb-safe-nav` token, never a hardcoded 96px.
         The token resolves to
         `calc(safe-area-bottom + var(--bottom-nav-h, 96px) + 1rem)`, and
         MobileNav sets `--bottom-nav-h: 0px` (through the `no-bottom-nav`
         class) on every surface where the dock does not render. This is one
         of them: MobileNav.tsx:284 returns null for guests. Inlining the
         96px opted out of that signal, so the guest feed reserved ~146px of
         clearance under the last card for a dock that is never there. */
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
            <GuestIntro at="jobs" />
            {feedList}
          </PullToRefreshWrapper>
        )}
        {detailDialog}
      </PageScaffold>
    );
  }

  // Owner 11-21: the web title row's back arrow always goes Home (see PublicHeaderPage below).
  const goHome = () => navigate("/");

  // Web: the SAME shell as /legal, /help and /support — marketing Navbar
  // (which already renders Jobs | Log in · Join free for a signed-out visitor)
  // above, the site Footer (Company/Legal columns) below. See the shell-split
  // note atop this component for why this diverges from the native branch.
  // PublicHeaderPage, NOT a hand-rolled PublicLayout + PageHeader + padded
  // body. This first shipped as that hand-rolled skeleton, which is precisely
  // the thing PublicHeaderPage was extracted to stop anyone writing again
  // (owner, 2026-08-30: "legal help center and jobs should all be one
  // component and share the same shell") — and it drifted immediately and in
  // exactly the documented way: a stray `pt-3` on the feed wrapper stacked
  // onto PageHeader's own `pb-6`, so the title-to-content gap here was 36px
  // while /help and /legal held at 24. That is the SAME defect, to the class
  // of value, that PublicHeaderPage's own header comment records Legal and
  // Help Center growing with a stray `pt-4`. The header owns the full gap
  // above and below the title; a body under it must never add its own.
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
      footer={feedSettled && (!endExpected || endDrawn)}
    >
      <div className="mx-auto page-measure">
        {toolbar}
        {view === "map" ? (
          <div className="h-[70vh] min-h-[420px] overflow-hidden rounded-2xl mt-3">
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
