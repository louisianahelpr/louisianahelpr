import { BrowseEmptyState } from "@/components/ui/BrowseEmptyState";
import { Suspense, useCallback, useMemo, useRef, useEffect, useState } from "react";
import { browseFilteredEmptyCopy, browseGroupEmptyTitle, nextRadiusRung } from "@/lib/browseEmptyCopy";
import { JOB_CATEGORY_GROUPS, groupTileLabel } from "@/lib/jobCategoryGroups";
import { Search } from "lucide-react";
import { MapShowListPill } from "./MapShowListPill";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { SavedOnlyState } from "./SavedOnlyState";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import PullToRefreshWrapper from "@/components/PullToRefreshWrapper";
import {
  JobCardSkeleton,
  RecommendedJobCardSkeleton,
} from "@/components/ui/skeletons/JobCardSkeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { getCachedUserLocation } from "@/hooks/useUserLocation";
import { compareJobsBySortMode } from "@/lib/smartSort";
import { useNotifyWhenWorkLands } from "@/hooks/useNotifyWhenWorkLands";
import { useNotifyFromSignup } from "@/hooks/useNotifyFromSignup";
import { openJobFromPin } from "@/components/browseMap/openJobFromPin";
import { toast } from "sonner";
import { partitionBrowseFeed } from "@/pages/home/browseFeedSections";
import { BrowseMap } from "@/components/dashboard/lazyBrowseMap";
import { CompactFeedCard, type CompactCardCommonProps, type JobCardCommonProps } from "@/components/dashboard/feedCards";
import { MainFeedSection } from "@/components/dashboard/MainFeedSection";
import { JobsQuoteRequestsSlot } from "@/components/dashboard/JobsQuoteRequestsSlot";
import { JobsDeliveriesSlot } from "@/components/dashboard/JobsDeliveriesSlot";
import { NewSinceContext } from "@/components/dashboard/newSinceContext";
import { JobsEndCard } from "@/components/dashboard/JobsEndCard";
import { EmptyFeedActions } from "@/components/dashboard/EmptyFeedActions";
import { OwnOpenJobsNote } from "@/components/dashboard/OwnOpenJobsNote";
import { BrowseHowItWorks } from "@/components/dashboard/BrowseHowItWorks";
import { BROWSE_EMPTY_SLOT } from "@/components/sections/browseHeaderSpacing";
import { ScrollAwaySpacer } from "@/components/sections/ScrollAwayScope";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { JobsSaveSearchRow } from "@/components/dashboard/JobsSaveSearchRow";
import { NearbyUnavailableLine } from "@/components/dashboard/NearbyUnavailableLine";
import type { BrowseTasksFeedProps } from "@/components/dashboard/browseTasksFeedProps";
import { wordInLang } from "@/lib/i18n/inLang";

/** FTU-1131 (fix queue 12-03 Q3-23): the Jobs feed's empty words, in the member's language. Words without a key
 *  (a group's own title, the filtered copy) pass through as they are. */
const FEED_EMPTY_KEYS: Record<string, string> = {
  "No open jobs right now.": "jh.empty.noOpenJobs",
  "No boosted jobs right now. Clear the filter to see all open work.": "jh.empty.noBoosted",
  "New jobs show up here as people post them.": "jh.empty.newJobsShowUp",
};
const feedEmptyWord = (english: string): string => (FEED_EMPTY_KEYS[english] ? wordInLang(FEED_EMPTY_KEYS[english], english) : english);

/**
 * BrowseTasksFeed — the Dashboard feed body: the Map view, and the
 * pull-to-refresh job list (error / empty states, the relevance-sorted
 * feed with recommended picks marked by a pill, and the infinite-scroll
 * sentinel).
 *
 * Extracted verbatim from Dashboard.tsx (a step in splitting that
 * file) — the JSX is unchanged and every value it reads is now a prop.
 */
export function BrowseTasksFeed({
  view,
  onShowList,
  density,
  filters,
  user,
  allJobs,
  loadError,
  offline = false,
  refresh,
  recommendedJobs,
  recommendedLoading,
  savedOnly = false,
  savedRead,
  effectiveFee,
  handleApplyRequest,
  handleDismissRequest,
  handleToggleSave,
  expandedCardId,
  setExpandedCardId,
  savedJobIds,
  setReportJobId,
  setDetailJob,
  containerRef,
  pullDistance,
  refreshing,
  isPulling,
  canTrigger = false,
  loadMoreRef,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  hoveredJobId,
  setHoveredJobId,
  exclusions,
  mapRefreshKey,
  onSheetOrder,
}: BrowseTasksFeedProps) {
  // Personalize the signed-in empty state — greet by first name instead of
  // the generic "neighbor" the guest screen uses. Falls back to "neighbor"
  // when we don't yet have a name (unauthed OR still-loading profile) so
  // the copy never reads as broken.
  // Lift the viewer's cached coords out of filters.userLoc — or fall back
  // to the module-level cache populated by any prior useUserLocation()
  // call elsewhere (the BrowseMap, the "nearby" filter, JobTracking) so
  // we never re-prompt just to render a distance pill. Passing primitives
  // down (not the full GeoState object) keeps SwipeableJobCard's memo
  // stable across unrelated dashboard re-renders.
  const filterLoc = filters.userLoc?.status === "ready"
    ? { lat: filters.userLoc.lat, lng: filters.userLoc.lng }
    : null;
  // FTU-0355: then the profile's own point (stored coordinates, signup ZIP or parish), so a first visit shows "~12 mi".
  const fallbackLoc = filterLoc ?? getCachedUserLocation() ?? filters.profileLoc ?? null;
  const userLat = fallbackLoc?.lat ?? null;
  const userLng = fallbackLoc?.lng ?? null;
  const notifyWhenWorkLands = useNotifyWhenWorkLands();
  // FTU-0149: back from "Notify me when work lands" sign-up (/jobs?notify=1), turn the alerts on once.
  useNotifyFromSignup(notifyWhenWorkLands);

  // Stable per-card expand toggle. Previously an inline arrow was created
  // for every card on every render — that defeated SwipeableJobCard's
  // React.memo, since each card got a fresh `onToggleExpand` reference.
  // The functional setState form keeps this callback free of an
  // `expandedCardId` dependency, so it never changes identity.
  const handleToggleExpand = useCallback(
    (id: string) => {
      setExpandedCardId((current) => (current === id ? null : id));
    },
    [setExpandedCardId],
  );

  // JOB-003: filters, search, applied and dismissed jobs are applied on the client over the pages already read. When
  // those pages hold no match but more pages exist, read the next one and show "Loading more jobs…" instead of
  // "No jobs match", which only shows once the feed has ended.
  const pageForMatches = filters.filteredJobs.length === 0 && hasNextPage && !isFetchingNextPage && !loadError && !offline;
  useEffect(() => {
    if (pageForMatches) void fetchNextPage();
  }, [pageForMatches, fetchNextPage]);

  // Track previous job count to announce newly appended pages to screen
  // readers via an aria-live="polite" region, without moving focus.
  const prevJobCountRef = useRef(filters.filteredJobs.length);
  const [infiniteScrollMsg, setInfiniteScrollMsg] = useState("");

  useEffect(() => {
    const prev = prevJobCountRef.current;
    const next = filters.filteredJobs.length;
    if (next > prev && !isFetchingNextPage) {
      const added = next - prev;
      setInfiniteScrollMsg(`${added} more job${added === 1 ? "" : "s"} loaded`);
    }
    prevJobCountRef.current = next;
  }, [filters.filteredJobs.length, isFetchingNextPage]);

  // Derive the "Everything else" list and the Recommended slice once per
  // dependency change rather than on every render (dialog toggles, expand
  // state, banners all re-render this component). Pure derivation.
  const { visibleJobs, recommendedVisible } = useMemo(() => {
    // NO dismissed / saved-only cull here any more, deliberately.
    //
    // Both used to run on this line, and NOWHERE else — so `filteredJobs`,
    // the set the header count falls back to and the set the map is measured
    // against, still held every dismissed job. Owner, 2026-09-19: "map shows
    // 7 jobs. list shows 4" — three dismissed jobs, culled here and counted
    // everywhere else. They live in useDashboardFilters now, one layer up,
    // where every surface reads them. Re-adding either here would not
    // reinforce anything; it would re-open the same divergence.
    // ONE partition of `filters.filteredJobs` — see
    // src/pages/home/browseFeedSections.ts. The band and the rest are
    // both drawn from that one list, so no row can be subtracted here on the
    // grounds that a section below renders it while that section is switched
    // off. Two bugs came out of doing this as a subtraction plus a separately
    // gated band (nearbyJobs 2026-09-16, savedOnly 2026-09-20); it is a
    // partition now so the gate can only move rows, never delete them.
    const showRecommendedBand = !filters.hasFilters && !savedOnly;
    const { band, rest } = partitionBrowseFeed({
      filteredJobs: filters.filteredJobs,
      recommendedIds: recommendedJobs.map(j => j.id),
      showRecommendedBand,
    });

    // JOB-005: the order comes only from useDashboardFilters (boosted, then parish, then smart score). Owner
    // 2026-08-29: "Urgent is a badge, not a queue-jump", so no urgent-first re-sort here.
    const visible = rest.slice();
    // No "Picked for you" band while filtering to saved — the user asked for
    // one specific list, and a personalised section above it is the app
    // answering a question it wasn't asked.
    //
    // Order within the band follows the Sort By control (except "smart",
    // which keeps the recommendation-score order that IS this band's
    // notion of "smart"). Without this, Sort By on the default unfiltered
    // feed looked like a no-op: this band holds up to 5 of the visible
    // jobs and never reordered when sortBy changed, since it was built
    // purely from the recommendation score. See compareJobsBySortMode.
    // `band` is already gated by `showRecommendedBand` and already drawn from
    // `filteredJobs`, so the dismissed-cull that used to run here is gone: it
    // duplicated a rule that belongs to useDashboardFilters (the ONE registry,
    // viewerFeedExclusions.ts) and applied it to a list the registry had
    // already cleaned.
    const recommended = band
      .slice()
      .sort((a, b) => filters.sortBy === "smart" ? 0 : compareJobsBySortMode(a, b, filters.sortBy, effectiveFee));
    return { visibleJobs: visible, recommendedVisible: recommended };
  }, [filters.filteredJobs, filters.hasFilters, filters.sortBy, recommendedJobs, savedOnly, effectiveFee]);

  // ONE list — recommended picks first, then everything else — EXCEPT
  // boosted jobs, which pin above everything (including recommended) while
  // their boost is active. `useDashboardFilters` already floats boosted
  // jobs to the top of `filteredJobs`, but the recommended band is built
  // from a separate (non-boost-aware) score in useDashboardData and was
  // always spliced in front of it, silently burying an active boost below
  // up to 5 recommended picks. Re-partition after merging so a boosted job
  // never sits below an unboosted one, recommended or not.
  //
  // An EXPLICIT sort must win over both of those arrangements. This used to
  // concatenate two independently-sorted lists — which is not a sorted list —
  // and then pin boosted jobs on top unconditionally, so "Highest pay"
  // returned $211, $352, $228, $132, $77, $74, $58, $140, … : the 8th item
  // paid more than the 4th. `filters.sortBy` was not even in the dep array,
  // so the memo did not recompute when the user changed it. The two sibling
  // sort sites above both guard on `sortBy === "smart"`; this one did not.
  const combinedVisible = useMemo(() => {
    const merged = [...recommendedVisible, ...visibleJobs];

    // Explicit sort: honour it across the WHOLE list. No recommended band, no
    // boost pinning — the user asked for an order and gets exactly that.
    if (filters.sortBy !== "smart") {
      return merged.slice().sort((a, b) => compareJobsBySortMode(a, b, filters.sortBy, effectiveFee));
    }

    // "Smart" (the default): recommended band first, then everything else,
    // with active boosts pinned above both.
    const boosted = merged.filter((j) => j.isBoosted);
    if (boosted.length === 0) return merged;
    const rest = merged.filter((j) => !j.isBoosted);
    return [...boosted, ...rest];
  }, [recommendedVisible, visibleJobs, filters.sortBy, effectiveFee]);

  // The "Recommended" pill goes on the first combined-list card that is
  // actually a recommended pick — not always index 0, now that a boosted
  // (but unrecommended) job can sit ahead of the recommended band.
  const recommendedBadgeId = useMemo(() => {
    if (recommendedVisible.length === 0) return null;
    const recommendedIds = new Set(recommendedVisible.map((j) => j.id));
    return combinedVisible.find((j) => recommendedIds.has(j.id))?.id ?? null;
  }, [combinedVisible, recommendedVisible]);
  // FTU-0353 (audit 12-03): the job sheet swipes through what is on screen (filters and exclusions applied) and
  // shows "Recommended" exactly when the card does, never the raw page read's order.
  useEffect(() => { onSheetOrder?.({ jobs: combinedVisible, recommendedId: recommendedBadgeId }); }, [onSheetOrder, combinedVisible, recommendedBadgeId]);

  // Built once per render and handed to both list call sites (recommended +
  // everything-else) so JobFeedCard/CompactFeedCard don't each need a dozen
  // individual props threaded through — see JobFeedCard in feedCards.tsx.
  const cardCommon: JobCardCommonProps = {
    effectiveFee,
    currentUserId: user?.id,
    onApply: handleApplyRequest,
    onReport: setReportJobId,
    onSelect: setDetailJob,
    onDismiss: handleDismissRequest,
    expandedCardId,
    onToggleExpand: handleToggleExpand,
    savedJobIds,
    onToggleSave: handleToggleSave,
    userLat,
    userLng,
  };
  const compactCardCommon: CompactCardCommonProps = {
    effectiveFee,
    onSelect: setDetailJob,
    hoveredJobId,
    setHoveredJobId,
  };

  // JOB-037: from a saved search, the jobs its "N new" counted wear New.
  const newMarks = useMemo(() => ({ since: filters.newSince ?? null, viewerId: user?.id }), [filters.newSince, user?.id]);

  // OWN-6: the Deliver tab's open deliveries, a small group on the list (never a job: no count, pin or apply here).
  // JOBS-17: and the people asking for quotes, the same way.
  const deliveries = (
    <>
    <JobsQuoteRequestsSlot userId={user?.id} narrowed={savedOnly || filters.hasFilters} />
    <JobsDeliveriesSlot userId={user?.id} savedOnly={savedOnly} filters={filters} refreshKey={mapRefreshKey}
      where={userLat !== null && userLng !== null ? { lat: userLat, lng: userLng } : null} />
    </>
  );

  return (
    <NewSinceContext.Provider value={newMarks}>
      {/* Visually hidden aria-live region — announces newly loaded page
          of jobs to screen readers after infinite scroll without moving
          focus or interrupting the user mid-scroll. */}
      <p
        className="sr-only"
        aria-live="polite"
        aria-atomic="true"
      >
        {infiniteScrollMsg}
      </p>

      {view === "map" && (
        <div className="relative flex-1 min-h-0 px-3 pt-2 pb-0">
          {/* Deep audit 11-22 #8: the floating "+ Post a job" sat on the map's my-location button (same corner, same
              floor), so a Helpr could not re-center. The pill steps aside while the phone map shows (createFabHidden). */}
          <HideSectionCreateFab />
          {onShowList && <MapShowListPill onClick={onShowList} />}
          <Suspense fallback={<Skeleton className="h-full w-full rounded-t-2xl" />}>
            <BrowseMap
              // Apply from a pin opens the SAME job-detail dialog as tapping
              // a feed card (`setDetailJob`) — not the standalone quick-apply
              // sheet `handleApplyRequest` opens for the feed's swipe/Apply
              // affordance. One apply surface, reached the same way, whether
              // you found the job on the map or in the list.
              //
              //
              // VN-10: this used to be `filteredJobs.find(...)` and nothing
              // else, so a pin whose job the LIST doesn't hold — the feed is
              // paginated and separately filtered, the map RPC returns every
              // open job in view — made the card a dead tap. `openJobFromPin`
              // widens the lookup (filtered jobs → every job loaded → the
              // authoritative row) and says so when even that finds nothing.
              // Shared with the desktop split map in Dashboard.tsx, which had
              // its own narrower copy of this handler.
              onJobAction={(jobId) =>
                openJobFromPin({
                  jobId,
                  lists: [filters.filteredJobs, allJobs],
                  open: setDetailJob,
                  onError: (m) => toast.error(m),
                })
              }
              currentUserId={user?.id}
              filters={filters.mapFilter}
              onClearFilters={filters.clearFilters}
              hoveredJobId={hoveredJobId}
              // Same fee the cards below use — so a pin popup and the card for
              // the same job print the same take-home, not gross vs net.
              effectiveFee={effectiveFee}
              // Every cull the feed applies, applied to the pins too.
              exclusions={exclusions}
              // …and re-read whenever the list is.
              refreshKey={mapRefreshKey}
            />
          </Suspense>
        </div>
      )}

      <PullToRefreshWrapper
        ref={containerRef}
        pullDistance={pullDistance}
        refreshing={refreshing}
        isPulling={isPulling}
        canTrigger={canTrigger}
        className="flex-1 min-h-0 flex flex-col overscroll-contain scrollbar-hide pb-0"
        style={view === "map" ? { display: "none" } : undefined}
        // Owner 11-14 (Depop/Vinted audit item 5): room for Jobs' tabs and chips, which overlay the list's top on a phone
        // and slide away while it scrolls down (ScrollAway.tsx). None in the map view, so the rows stay steady there.
        // Deep audit 11-22 #29: Save this search sits right under the spacer while the chips overlay the list (a phone).
        top={view === "map" ? undefined : <><ScrollAwaySpacer /><JobsSaveSearchRow filters={filters} user={user} place="list" /><NearbyUnavailableLine unavailable={filters.nearbyUnavailable} loading={filters.userLoc?.status === "loading" || filters.userLoc?.status === "idle"} onRetry={filters.retryLocation} /></>}
      >
      {/* Job list — rendered directly in the PageScaffold panel (which is
          already a frosted liquid-glass surface), mirroring the Messages /
          Activity layout. No nested glass box: the panel IS the Browse
          Tasks surface, so the home page reads as two clean cards (title
          card + panel) like every other tab. */}
      {(loadError || offline) && allJobs.length === 0 ? (
      // Owner 10-31: a failed or offline read is never "Nothing today" or "0". Jobs already loaded stay on screen.
      <div className="px-3 pt-4 flex-1 min-h-0 flex">
        <ErrorState
          // JOB-031: the guest board's title and words, so one outage reads the same signed in or out, in both languages.
          title={wordInLang("pub.jobsLoadFailed", "We couldn't load jobs.")}
          // Audit 11-21 (P16): no "pull" or "tap" (desktop web has neither), the guest board's words.
          body={offline
            ? wordInLang("jh.feed.offline", "You're offline. Jobs will load when you're back online.")
            : wordInLang("pub.retryBody", "Try again. If it sticks, our end is having a hiccup, not yours.")}
          onRetry={refresh}
        />
      </div>
      ) : savedOnly && (savedRead?.failed || visibleJobs.length === 0) ? (
        <SavedOnlyState savedRead={savedRead} />
      ) : filters.filteredJobs.length === 0 && hasNextPage && !loadError && !offline ? (
        <div className="px-4 py-6 flex justify-center" data-paging-for-matches="">
          <span className="text-ds-11 text-muted-foreground inline-flex items-center gap-2">
            <span className="w-3 h-3 rounded-full border-2 border-primary/30 border-t-primary motion-safe:animate-spin" />
            {wordInLang("jh.loadingMore", "Loading more jobs…")}
          </span>
        </div>
      ) : filters.filteredJobs.length === 0 ? (() => {
        // Geo-aware empty copy: when the "Near me" radius filter is
        // active and the user's coords resolved, suggest a concrete
        // wider radius rather than the generic "widen your parish".
        // Falls back gracefully when coords aren't known or no radius
        // is set, so the message never reads as broken.
        // Only a radius that RAN (A2-B5): before location is shared it keeps every job.
        const nearbyActive = filters.nearbyApplied;
        const currentMiles = filters.nearbyMiles ?? 0;
        // Next-rung suggestion — round-numbered radii (5/10/25/50) read
        // cleaner in a sentence than the previous value × 2 ("13 mi").
        // JOB-039: past 50 mi the next step is every distance (no chip shows 100).
        const nextMiles = nextRadiusRung(currentMiles);
        // J10: a search is named as a search (browseEmptyCopy.ts).
        const filtered = browseFilteredEmptyCopy({ searchQuery: filters.searchQuery, activeFilterCount: filters.activeFilterCount, nearbyActive, currentMiles, nextMiles });
        // Owner 11-13: a category chip alone on an empty group gets the group's own empty state, not "Clear filters".
        const chipGroup = JOB_CATEGORY_GROUPS.find((g) => g.id === filters.selectedCategory);
        const groupTitle = browseGroupEmptyTitle({ groupLabel: !chipGroup ? null : chipGroup.id === "other" ? "other" : groupTileLabel(chipGroup), groupId: chipGroup?.id, activeFilterCount: filters.activeFilterCount, searchQuery: filters.searchQuery });
        const narrowed = filters.hasFilters && !groupTitle;
        return (
      <>
      <div className="px-0 lg:px-4 empty:hidden">{deliveries}</div>
      {/* The shared Browse empty state (owner, 2026-10-19: Homes' style, in the same place as every section's). */}
      <div className={BROWSE_EMPTY_SLOT} data-browse-empty-slot="">
        <BrowseEmptyState
          icon={Search}
          title={feedEmptyWord(
            groupTitle
              ?? (filters.hasFilters
                ? filtered.title
                : "No open jobs right now.")
          )}
          body={feedEmptyWord(
            narrowed
              ? filters.boostedOnly
                ? "No boosted jobs right now. Clear the filter to see all open work."
                : filtered.body
              // Owner 11-02 (1.0.4): one line, the same shape as Declutter's ("New items show up here as people list
              // them."); the parish count left this screen (it stays on checkout, HelprActivityNote).
              : "New jobs show up here as people post them."
          )}
          footnote={filters.hasFilters ? undefined : <OwnOpenJobsNote userId={user?.id} />}
          action={
            // Filtered: offer a way out. Otherwise — for both signed-in
            // and signed-out users — surface BOTH a Post and a Notify CTA
            // side by side. App is never role-based per
            // [[app-is-never-role-based]]: every account can post AND do
            // jobs, so an empty feed should let them flip to the other
            // side of the marketplace right here (Post your first task)
            // OR opt in to be pinged when a match lands (Notify me),
            // instead of dead-ending on body copy.
            narrowed ? (
              nearbyActive ? (
                <div className="flex flex-col items-center gap-2 sm:flex-row sm:gap-3">
                  {nextMiles !== null && (
                  <BarkPillButton onClick={() => filters.setLocationFilter(`nearby:${nextMiles}`)}>
                    {wordInLang("jh.empty.widenTo", `Widen to ${nextMiles} mi`, { miles: nextMiles })}
                  </BarkPillButton>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => filters.setLocationFilter("")}
                    className="font-sans font-medium"
                    style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                  >
                    {wordInLang("jh.empty.allLocations", "Show every distance")}
                  </Button>
                </div>
              ) : (
                <Button variant="outline" onClick={filters.clearFilters}>
                  {filtered.clearLabel}
                </Button>
              )
            ) : (
              // Post a job + Notify me (and the under-18 grey-out, Q1586(c)).
              <EmptyFeedActions onNotify={notifyWhenWorkLands} />
            )
          }
        />
      </div>
      </>
        );
      })() : (() => {
        // While the feed's first page is still resolving and we don't yet know whether any of the ALREADY-rendered
        // jobs are about to become recommended picks, don't paint the real list at all. It used to: render
        // `visibleJobs` (recommended candidates included, in their ordinary position) immediately, then — once
        // `recommendedJobs` resolved a beat later — yank 1-2 of those same jobs out of the middle of the list and
        // re-insert them at the top via `combinedVisible`. Every other row was already sitting still, so the two that
        // got promoted visibly jumped from wherever they'd been up to the top (owner, 2026-08-30: "the effect like
        // all the jobs are there then these top 2 scroll in"). Holding the WHOLE list behind one skeleton until
        // recommendations are known removes the reorder entirely — the list paints once, already in its final order.
        const showFullSkeleton =
          recommendedLoading && !filters.hasFilters && !savedOnly && recommendedVisible.length === 0;
        // The end of the list, short lists included (owner, 2026-10-19). It rides INSIDE the list, above the
        // list's dock clearance (6rem), so it sits right under the last job instead of ~200px below it.
        const endCard = !showFullSkeleton && !hasNextPage && combinedVisible.length > 0 ? (() => {
          // Only a radius that RAN (A2-B5): before location is shared it keeps every job.
          const nearby = filters.nearbyApplied;
          const miles = filters.nearbyMiles ?? 0;
          // The next round rung, then "any distance" (clears the radius).
          const next = miles < 5 ? 10 : miles < 10 ? 25 : miles < 25 ? 50 : null;
          return (
            <JobsEndCard
              userId={user?.id}
              nearby={nearby}
              narrowed={filters.activeFilterCount - (nearby ? 1 : 0) > 0}
              onWiden={nearby ? () => filters.setLocationFilter(next ? `nearby:${next}` : "") : undefined}
              widenLabel={next ? wordInLang("jh.empty.widenTo", `Widen to ${next} mi`, { miles: next }) : wordInLang("jh.empty.anyDistance", "Any distance")}
              onAlerts={notifyWhenWorkLands}
            />
          );
        })() : null;
        return (
          <>
            {showFullSkeleton && density === "comfortable" && (
              <div
                // The list's own inset (MainFeedSection), so bones -> cards do not shift (Q2222).
                className="px-0 lg:px-4 pt-1 lg:pt-3 pb-1 space-y-list"
                aria-hidden
              >
                {/* Recommended-section variant — matches the real recommended
                    card geometry (sienna rail, longer title row, taller price
                    tile) — up front, then plain rows for the rest of the
                    first page, so the WHOLE visible feed has a placeholder
                    rather than just the top slot. */}
                {[0, 1].map((i) => (
                  <RecommendedJobCardSkeleton key={`rec-skel-${i}`} />
                ))}
                {[0, 1, 2, 3, 4].map((i) => (
                  <JobCardSkeleton key={`row-skel-${i}`} />
                ))}
              </div>
            )}
            {/* ONE list, recommended picks first then everything else —
                not two components (owner, 2026-08-30, repeated instruction:
                "all jobs belong in one component period"). The recommended/
                everything-else split is still real (it drives sort order
                and which single card gets the "Recommended" pill), but it's
                now just how `combinedVisible` is ORDERED, not two separate
                rendered lists. Suppressed entirely during `showFullSkeleton`
                (above) so the real rows only ever paint once, already in
                their settled order. */}
            {/* V-102: what opening a job does, once, above the list (design rule 8: 13px muted, no tooltip). */}
            {!showFullSkeleton && (
              <p data-browse-how-to="" className="px-0 lg:px-4 pt-1 lg:pt-3 text-ds-13 text-muted-foreground">
                {wordInLang("jh.browseHowTo", "Open a job to see the details and apply.")}
              </p>
            )}
            {!showFullSkeleton && <BrowseHowItWorks userId={user?.id} />}
            {showFullSkeleton ? null : density === "compact" ? (
              /* Compact: plain list of 48px rows — no virtualizer needed
                 at this row height for typical feed sizes. */
              <ul
                style={{
                  // + the floating "+ Post a job" pill's room while it shows (F150, SectionCreateFab).
                  paddingBottom: "calc(6rem + var(--safe-area-bottom, 0px) + var(--section-fab-clearance, 0px))",
                }}
              >
                {combinedVisible.map((job) => (
                  <CompactFeedCard key={job.id} job={job} recommended={job.id === recommendedBadgeId} common={compactCardCommon} />
                ))}
                <li className="px-0 lg:px-4 empty:hidden">{deliveries}</li>
                {endCard && <li className="px-0 lg:px-4">{endCard}</li>}
              </ul>
            ) : (
              <MainFeedSection
                jobs={combinedVisible}
                recommendedBadgeId={recommendedBadgeId}
                common={cardCommon}
                containerRef={containerRef}
                setHoveredJobId={setHoveredJobId}
                footer={endCard}
                deliveries={deliveries}
                splitFarther={filters.sortBy === "smart" && filters.nearbyMiles === null}
              />
            )}
            {/* Infinite scroll sentinel + manual fallback */}
            {hasNextPage && (
              <div ref={loadMoreRef} className="px-4 py-4 flex justify-center">
                {isFetchingNextPage ? (
                  <span className="text-ds-11 text-muted-foreground inline-flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full border-2 border-primary/30 border-t-primary motion-safe:animate-spin" />
                    {wordInLang("jh.loadingMore", "Loading more jobs…")}
                  </span>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => fetchNextPage()}
                    className="text-ds-11 text-muted-foreground hover:text-foreground btn-press"
                  >
                    {wordInLang("jh.loadMore", "Load more")}
                  </Button>
                )}
              </div>
            )}
          </>
        );
      })()}
      </PullToRefreshWrapper>
    </NewSinceContext.Provider>
  );
}
