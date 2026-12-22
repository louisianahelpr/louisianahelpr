import { lazy, Suspense, useState, type ReactNode } from "react";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { HeaderSearchSlot } from "./headerSearchSlot";
import AppShell from "@/components/AppShell";
// Owner polish 11-20 (/home critical-path budget, Q178): the guest frame (PublicLayout, the public header and footer)
// is only ever drawn for a signed-out visitor, so it loads on demand: every member screen built on SectionScreen
// (Home first) no longer downloads the public header and footer it never shows.
const GuestPublicFrame = lazy(() => import("@/components/marketing/GuestPublicFrame").then((m) => ({ default: m.GuestPublicFrame })));
import { isNativePlatform } from "@/lib/nativeInit";
import { useGuestPublicFrame } from "@/hooks/useGuestPublicFrame";
import { AppTopBar } from "./AppTopBar";
import { usePageTitle } from "@/hooks/usePageTitle";
import { pageTitleNoun } from "./sectionPageTitle";
import { ExploreSearchEntry } from "./ExploreSearchEntry";
import { ScrollAwayScope, ScrollAwaySpacer } from "./ScrollAwayScope";
import type { SectionAdd, SectionKey } from "./sectionsConfig";
import type { SectionMineMenu } from "./sectionMine";

/**
 * A section's screen frame (owner, 2026-10-19): the shared top bar over a scrolling column. Same fixed-shell
 * geometry as AppPage, so the content column sits where it always did.
 *
 * THE EXPLORE HEADER (owner, 2026-10-22): on one of the four sections the header is the section chips (with the
 * bell and the photo), then the section's thin tabs, then the search, and it is STEADY: it sits above the scroll
 * column, so nothing in it hides, shrinks or moves while the list scrolls under it (the Jobs header already sat
 * outside its scroll panel). No "early preview" banner over the content (owner, 2026-10-28: "remove coming soon
 * early preview. the bottom stuff already says that"): the chips' "Coming soon" and Browse's "Opens soon" say it.
 * Guard: src/test/exploreHeaderSteady.test.ts.
 *
 * EXCEPT ON A PHONE'S BROWSE (owner 11-14, Depop/Vinted audit item 5): a page that wraps its tabs and chips in
 * ScrollAwayRows lets them slide up behind the top bar while the list scrolls down (the top bar stays). The spacer that
 * makes room for them sits first in the scroll column, drawn only when a page opted in (ScrollAway.tsx).
 */
export function SectionScreen({
  title,
  section,
  tabs,
  globalSearch = true,
  search,
  searchSlot = false,
  mine,
  fab,
  showAdd = true,
  add,
  homeBack = false,
  foot,
  subtitle,
  children,
}: {
  /**
   * A way Home from a guest's public page (owner 11-20 site polish A1; owner 11-21: "move the back button to the left
   * of declutter"): the shared back arrow on the title's own row, left of the title (AppTopBar `backHome`), always to
   * Home. Drawn only in a guest's public frame (a member's rail and bottom nav already carry Home). Declutter's guest
   * Browse passes it. BackButton already loads with AppTopBar (PageTitleBar draws it), so it costs /home nothing.
   */
  homeBack?: boolean;
  /** A row that ends the screen (GuestFootRow): under the scrolling list in the app frame, after it in the public one. */
  foot?: ReactNode;
  /** FTU-0167: drawn under the top bar's title row (AppTopBar `subtitle`). */
  subtitle?: ReactNode;
  /** A section screen (not Home): draws the Explore header (chips row, tabs, search) above the scroll column. */
  section?: SectionKey;
  /** Omit on Home: the logo shows instead. */
  title?: string;
  /** The section's tabs (SectionTabs), the header's second row. */
  tabs?: ReactNode;
  /**
   * Explore's "Search all sections" field. ONE search per screen (owner 2026-10-21: two search bars stacked on
   * Browse): a tab that draws its own section search (SectionSearchRow) passes false, and the global field shows
   * only where there is no section search.
   */
  globalSearch?: boolean;
  /**
   * THE VINTED HEADER (owner 11-08): on a phone the bar is this search (Filters inside it) with the bell (which holds
   * Messages) and the photo beside it; no visible title (a visually hidden h1 keeps the page's name). `tabs` is then
   * the row under it (Declutter: the category chips).
   */
  search?: ReactNode;
  /**
   * Phone: the bar holds a slot that the page's own SectionSearchRow draws itself into (headerSearchSlot.ts; Shops,
   * Homes). Ignored when `search` is given and on the desktop website.
   */
  searchSlot?: boolean;
  /** The section's "My …" menu under the photo (its lists, their to-do counts, its settings). */
  mine?: SectionMineMenu;
  /** A floating action (Declutter's "+ Sell"): drawn over the screen, with room under the last row so it covers none. */
  fab?: ReactNode;
  /**
   * False while the section is closed to this member (ShopsOpensSoon, Q2005): the desktop bar draws no "+ Open a shop"
   * over a "Coming soon" screen. Guard: src/test/shopsClosedNoAddButton.test.tsx.
   */
  showAdd?: boolean;
  /** This member's own add action on the desktop bar when it differs from the section's (Shops: "+ Add an item"). */
  add?: SectionAdd;
  children: ReactNode;
}) {
  // D12 (Cowork audit 2026-10-20): every section screen names itself in the browser tab; a page that sets a more
  // specific title (its own usePageTitle) still wins, because a parent's effect runs after this child's.
  usePageTitle(`${pageTitleNoun(title)} — Helpr`); // FTU-0178: the nav calls it Home
  const desktop = useIsWebDesktop();
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);
  const slotted = searchSlot && search === undefined && !desktop;
  const barSearch = slotted ? <div ref={setSlotEl} data-header-search-slot="" className="min-w-0" /> : search;
  // Q2784 + Q2785: a guest on the web (/declutter) gets the public header and footer and scrolls the document
  // (useGuestPublicFrame). The section's header (its bar, tabs and search) heads the page body, and the list follows
  // it in the same flow; a member keeps the steady header over AppShell's scroll column, as below.
  const guestFrame = useGuestPublicFrame();
  const header = (
      <>
        {section && (
          // py/gap = JobsSection's header stack (section-shell-alignment): the bar, 4px, the tabs, 4px, the search.
          <div data-explore-header="" className="explore-header page-measure w-full shrink-0 flex flex-col gap-1">
            <AppTopBar title={title} explore section={section} search={barSearch} mine={mine} showAdd={showAdd} add={add} backHome={homeBack && !desktop && !isNativePlatform} subtitle={subtitle} />
            {tabs}
            {globalSearch && <ExploreSearchEntry />}
          </div>
        )}
      </>
  );
  const content = (
        <>
          {!section && <AppTopBar title={title} search={search} mine={mine} subtitle={subtitle} />}
          <div className={`flex min-h-full flex-col gap-4 pt-1 ${fab ? "pb-[88px]" : "pb-6"}`}>
            <HeaderSearchSlot.Provider value={slotted ? slotEl : null}>{children}</HeaderSearchSlot.Provider>
          </div>
          {fab}
        </>
  );
  if (guestFrame) {
    return (
      <ScrollAwayScope>
        <Suspense fallback={null}>
        <GuestPublicFrame>
          {/* The section's header stays put under the fixed public header while the window scrolls (owner 2026-10-30,
              e2e/a11y-prod/sectionTabsStayPut.spec.ts), on the page's own paper (bg-premium-page is fixed-attached,
              so it reads as the page behind it), across the frame's gutters. */}
          <div
            data-guest-explore-sticky=""
            className="sticky z-30 -mx-5 px-5 sm:-mx-8 sm:px-8 lg:-mx-12 lg:px-12 pt-2 pb-1 bg-premium-page"
            style={{ top: "calc(max(var(--safe-area-top, 0px), 0.25rem) + var(--public-nav-h))" }}
          >
            {header}
          </div>
          <ScrollAwaySpacer />{content}{foot}
        </GuestPublicFrame>
        </Suspense>
      </ScrollAwayScope>
    );
  }
  return (
    <ScrollAwayScope>
    <AppShell scrollable={false} contentClassName="overflow-hidden" className="bg-premium-page pt-safe-top">
      {/* A bar holding its section's search (the Vinted header, owner 11-08) sits on 16px gutters; every other screen
          keeps 20px, Dashboard's searchless `search={null}` bar included (DashboardRouteSkeleton draws px-5). */}
      <div className={`container mx-auto ${barSearch || homeBack ? "px-4" : "px-5"} lg:px-6 xl:px-6 pb-0 flex-1 min-h-0 flex flex-col overflow-hidden`}>
        {header}
        <div data-app-page-scroll="" className={`page-measure w-[calc(100%+1.5rem)] flex-1 min-h-0 overflow-y-auto px-3 -mx-3 ${foot ? "" : "pb-safe-nav"}`}>
          <ScrollAwaySpacer />
          {content}
        </div>
        {foot}
      </div>
    </AppShell>
    </ScrollAwayScope>
  );
}
