import { Skeleton } from "@/components/ui/skeleton";
import { GuestIntroLines } from "@/components/sections/GuestIntroLines";
import { JobCardSkeleton } from "@/components/ui/skeletons/JobCardSkeleton";
import PageHeader from "@/components/PageHeader";
import { PUBLIC_CONTAINER } from "@/lib/publicContainer";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { t } from "@/lib/i18n/language";

/**
 * The guest feed's card grid. ONE definition, shared with DashboardGuest, so
 * this placeholder and the page it stands in for cannot lay their cards out
 * differently.
 */
export const GUEST_FEED_GRID_CLASS = "grid grid-cols-1 gap-list md:grid-cols-2 md:gap-4";

/**
 * The loading grid's reserve (Q169). At phone width a screenful, so the site
 * footer stays below the fold until the cards are in: six bones end ~560px
 * down and the footer used to paint under them and be shoved off-screen when
 * the list landed (CLS 0.042 at 375). From md the grid is two columns and a
 * screenful over-reserves (a short real list then pulled the footer UP,
 * CLS 0.049 at 1440), so the bones' own height is the reserve there.
 */
export const GUEST_FEED_RESERVE_CLASS = "min-h-screen md:min-h-0 content-start";

/**
 * Suspense fallback for the /browse guest route's lazy chunk (and the frame
 * DashboardGuest shows while it checks for a session).
 *
 * WEB paints the page's REAL frame (Q169, owner 2026-09-23: "most of the
 * skeletons are not even the page shape"). The web page is PublicHeaderPage:
 * the fixed marketing nav, its spacer, the shared PageHeader ("← Browse
 * Jobs"), then the card column. This used to draw a native-style header, a
 * search bar and a chip row the web page does not have; measured at 375 the
 * first bone sat at y=212 against the first card's y=148, 16px left of it and
 * 8px wider, with no title at all. Now the header is the real PageHeader, the
 * nav strip is the nav's own box, and the grid is the page's grid, so the
 * bones stand exactly where the cards will land. The nav's own component is
 * not used because it pulls the auth client into the eager bundle; its box
 * (glass-nav, h-[var(--public-nav-h)], safe-area top padding) and the layout's spacer are
 * restated from Navbar.tsx / PublicLayout.tsx.
 *
 * PHONE WEB AND THE APP keep the PageScaffold-shaped placeholder below: that is DashboardGuest's in-app branch
 * (PageScaffold + the members' AppTopBar, M13). Picked by width like the page (Q2836, owner 11-29 "One look for both"),
 * never by isNativePlatform; "WEB" above now means the wide desktop browser.
 *
 * Deliberately light (Skeleton, JobCardSkeleton, PageHeader) so it stays in
 * the eager bundle and renders before the route chunk arrives.
 */

const GuestBrowseSkeleton = () => {
  // Q1368 (owner at launch, 2026-10-07): cold or warm, the feed's card
  // shapes; real jobs are public, so the empty outline (Q722) is retired here.
  const isWebDesktop = useIsWebDesktop();
  if (!isWebDesktop) {
    return (
  <div
    role="status"
    aria-live="polite"
    aria-busy="true"
    className="w-full min-h-screen bg-premium-page"
    data-testid="guest-browse-skeleton"
  >
    <span className="sr-only">Loading jobs…</span>

    {/* Header row: FTU-0164 (audit 12-16) mirrors the guest feed's compact AppTopBar row (phoneCompactBrowse1125):
        the 44px back slot, the H, then the search, Filters and gift icons (40px each) and the one "Join / Log in" pill. */}
    <div className="glass-header sticky top-0 z-50">
      <div className="mx-auto w-full max-w-3xl lg:max-w-5xl flex h-14 items-center gap-1 px-4 lg:px-8" data-skeleton-top-row="">
        <div className="h-11 w-11 shrink-0" aria-hidden />
        <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1" aria-hidden />
        <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
        <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
        <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
        <Skeleton className="h-9 w-20 shrink-0 rounded-full" />
      </div>
    </div>

    {/* First launch 12-03: the page's Jobs | Declutter tab row sits 4px under the 54px bar (y58: tightPanelGap); here
        the 56px header + pt-0.5 = 58. The row (held invisible: 44px tabs over the 1px hairline, 45px like the page's)
        and the two intro lines (static text, drawn for real), then the bones straight after, as the list follows the
        intro on the page (no gap between them), so the bones stand where the rows land. */}
    <div className="mx-auto w-full max-w-3xl lg:max-w-5xl px-4 pt-0.5">
      <div className="invisible flex items-center border-b border-border/60" aria-hidden data-skeleton-section-switch=""><div className="h-11 [.senior-mode_&]:h-12" /></div>
      <GuestIntroLines at="jobs" />
      {/* Job card list — shape-matched to the real feed cards. */}
      <div className="space-y-list">
        {/* FTU-0164: six, as DashboardGuest's own loader draws. */}
        {Array.from({ length: 6 }).map((_, i) => (
          <JobCardSkeleton key={i} />
        ))}
      </div>
    </div>
  </div>

    );
  }
  // Outer box: the documented document-scroll wrapper (/browse is a
  // DOCUMENT_SCROLL_ROUTES route); inner box: PublicLayout's own root, so the
  // ground colour is the page's.
  return (
  <div className="min-h-screen bg-premium-page">
  <div
    role="status"
    aria-live="polite"
    aria-busy="true"
    className="min-h-screen page-warmth relative flex flex-col overflow-x-clip"
    data-testid="guest-browse-skeleton"
  >
    <span className="sr-only">Loading jobs…</span>
    <div aria-hidden className="mesh-gradient-global" />
    <div
      aria-hidden
      className="fixed top-0 left-0 right-0 z-50 glass-nav"
      style={{ paddingTop: "max(var(--safe-area-top, 0px), 0.25rem)" }}
    >
      <div className={`w-full flex items-center justify-end gap-2 h-[var(--public-nav-h)] px-5 sm:px-8 lg:px-12 ${PUBLIC_CONTAINER}`}>
        <Skeleton className="h-9 w-16 rounded-ds-md" />
        <Skeleton className="h-9 w-24 rounded-ds-md" />
      </div>
    </div>
    {/* PublicLayout's nav spacer, verbatim. src/test/listArrivesInOneWave
        compares the two strings, so this cannot drift from the page again. */}
    <div aria-hidden style={{ height: "calc(max(var(--safe-area-top, 0px), 0.25rem) + var(--public-nav-h))" }} />
    {/* Owner 11-21: the page has a back arrow left of its title "Jobs" now (DashboardGuest); its loading frame holds
        the arrow's box (reserveBackSlot, the same BACK_BUTTON_BOX_CLASS) so the title does not move when it lands. */}
    {/* F017: the same 78rem container PublicHeaderPage holds the title and body to. */}
    <div className={PUBLIC_CONTAINER}>
    <PageHeader title={t("nav.jobs")} hideBack reserveBackSlot width="public" topInsetHandled />
    <div className="px-5 sm:px-8 lg:px-12 pb-16">
      <div className="mx-auto page-measure">
        {/* First launch 12-03: the desktop page (no Jobs | Declutter switch since polish 11-27 #7) opens with the intro
            line (GuestIntro desktop: static text, so drawn for real), then the count row (GuestBrowseHeaderRow: min-h-11,
            mb-3), held invisible here so the list does not drop when it lands. */}
        <GuestIntroLines at="jobs" desktop />
        <div className="mb-3 invisible flex min-h-11 items-center" aria-hidden data-skeleton-count-row="" />
        <div className={`${GUEST_FEED_GRID_CLASS} ${GUEST_FEED_RESERVE_CLASS}`}>
          {Array.from({ length: 6 }).map((_, i) => (
            <JobCardSkeleton key={i} />
          ))}
        </div>
      </div>
    </div>
    </div>
  </div>
  </div>
  );
};

export default GuestBrowseSkeleton;
