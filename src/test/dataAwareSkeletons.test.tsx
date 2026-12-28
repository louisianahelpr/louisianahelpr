// @mutate src/components/JobsSectionSkeleton.tsx | const coldEmpty = tab === "posted" ? cachedPosts === 0 : cachedApps === 0; | const coldEmpty = tab === "posted" ? false : cachedApps === 0;
// @mutate src/components/JobsSectionSkeleton.tsx | const coldEmpty = tab === "posted" ? cachedPosts === 0 : cachedApps === 0; | const coldEmpty = tab === "posted" ? cachedPosts === 0 : false;
// @mutate src/components/profile/ProfileTabFallback.tsx |   if (tab === "notifications") return <NotificationsReserve />; |   // removed
// @mutate src/components/GuestBrowseSkeleton.tsx | six, as DashboardGuest's own loader draws. */}\n        {Array.from({ length: 6 }).map((_, i) => ( | six, as DashboardGuest's own loader draws. */}\n        {Array.from({ length: 0 }).map((_, i) => (
// @mutate src/pages/home/DashboardGuest.tsx | ) : !feedReady ? ( | ) : false ? (
// @mutate src/components/ui/skeletons/EmptyStateSkeleton.tsx | if (data != null) n = Math.max(n, count(data)); | n = 0;
// @mutate src/pages/post-job/EntryChoice.tsx |   return base + (known.draftCard ? 1 : 0) + (known.repostCard ? 1 : 0); |   return 5;
// @mutate src/components/profile/ProfileTabFallback.tsx |   if (tab === "reviews") return <ReviewRowReserve />;\n |
// @mutate src/components/profile/ProfileTabFallback.tsx |       <Skeleton className="h-3.5 w-5/6" />\n      <Skeleton className="h-3 w-1/2" /> |       <Skeleton className="h-3 w-1/2" />
// @mutate src/components/profile/ProfileTabFallback.tsx | wrapped: [{ h: 333 }], | wrapped: [{ h: 744 }],
// @mutate src/components/profile/ReviewsTab.tsx | {sectionError ? null : loading ? (reviewCount === 0 ? ( | {sectionError ? null : loading ? (false ? (
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
// Re-pointed 2026-10-19 (Q2205): ActivityPageSkeleton (the old My Posts / My Jobs silhouette) became the Jobs
// section's Posted / Working loading frame, which carries the same cold-visit rule.
import { JobsListLoadingFrame } from "@/components/JobsSectionSkeleton";
import GuestBrowseSkeleton from "@/components/GuestBrowseSkeleton";
const desk = vi.hoisted(() => ({ wide: false }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => desk.wide }));
import { NOTIFICATION_ROWS, ProfileTabBodyReserve, TAB_SHAPES } from "@/components/profile/ProfileTabFallback";
import { ReviewsTab } from "@/components/profile/ReviewsTab";

// Board 179: ReviewsTab's own Declutter read; here only the job count's shape is under test.
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null })); // Its top bar's Help needs the app's providers.
vi.mock("@/components/profile/reviewsTab/reviewsAboutYou", async (orig) => ({
  ...(await orig<object>()),
  useDeclutterReviewsAboutYou: () => ({ data: [], isLoading: false }),
  useShopReviewsAboutYou: () => ({ data: [], isLoading: false }), // SHO-415: ReviewsTab's own Shops read.
}));
import { entryCardCount, ENTRY_BASE_CARD_COUNT } from "@/pages/post-job/EntryChoice";

/**
 * DATA-AWARE SKELETONS (owner, 2026-10-03, Q722; the cold-visit outline for
 * My Posts and guest Browse decided 2026-10-05). A placeholder draws the state
 * the KNOWN data says will land, never the populated layout by default.
 * Measured at 375 on prod (2026-10-05) before this: reviews 3 rows/86px ->
 * the 307px "No reviews yet" card, wrapped 744 -> 419/510px (zero-activity card 333px), post-job 5 cards
 * -> 4, My Posts 52px card row -> the empty state, guest Browse 27px -> the
 * empty state. The measurement itself is scripts/check-loading-state-shape.mjs
 * (src/test/loadingStateShape.test.ts); this file pins each rule in source so
 * a refactor that drops one fails here, not a day later on prod.
 */

const withCache = (seed: (qc: QueryClient) => void, node: ReactNode) => {
  const qc = new QueryClient();
  seed(qc);
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
};

afterEach(cleanup);

describe("cold visits draw the zero state, warm visits the list", () => {
  it("Jobs > Posted: no cached posts -> the empty-state outline; cached posts -> cards", () => {
    const cold = withCache(() => {}, <JobsListLoadingFrame header={<div />} tab="posted" />);
    expect(cold.queryByTestId("posts-empty-skeleton")).not.toBeNull();
    cleanup();
    const warm = withCache(
      (qc) => qc.setQueryData(["activity", "posted", "u1"], { postedJobs: [{ id: "j1" }], applicantCounts: {}, pendingApplicantCounts: {} }),
      <JobsListLoadingFrame header={<div />} tab="posted" />,
    );
    expect(warm.queryByTestId("posts-empty-skeleton")).toBeNull();
  });

  it("Jobs > Working: no cached applications -> the empty-state outline; cached ones -> cards (owner, 2026-10-07, Q201 b)", () => {
    const cold = withCache(() => {}, <JobsListLoadingFrame header={<div />} tab="applied" />);
    expect(cold.queryByTestId("jobs-empty-skeleton")).not.toBeNull();
    cleanup();
    const warm = withCache(
      (qc) => qc.setQueryData(["activity", "applied", "u1"], { appliedApps: [{ id: "a1" }] }),
      <JobsListLoadingFrame header={<div />} tab="applied" />,
    );
    expect(warm.queryByTestId("jobs-empty-skeleton")).toBeNull();
  });


  // Q1368 (owner at launch, 2026-10-07): real jobs are public, so a cold
  // guest visit draws card shapes too, never the empty outline that would
  // flash before a full list.
  it("guest Browse: cold or cached, the chunk skeleton draws job cards, never the empty outline (Q1368)", () => {
    // Q2836 (owner 11-29): the desktop browser's frame draws six rows; phone web and the app (one look) draw five.
    for (const [wide, rows] of [[true, 6], [false, 6]] as const) { // FTU-0164: six on a phone too, as DashboardGuest draws
      desk.wide = wide;
      const cold = withCache(() => {}, <GuestBrowseSkeleton />);
      expect(cold.container.querySelectorAll('[class*="w-[88px]"]').length).toBe(0);
      // JobCardSkeletons, counted by their row marker (Jobs audit 11-21, P10: the bone is the card's ROW form now;
      // the bordered card's clip it used to count is gone with that card).
      expect(cold.container.querySelectorAll("[data-feed-row-skeleton]").length, `wide=${wide}`).toBe(rows);
      expect(cold.container.textContent).not.toMatch(/Nothing today/);
      cleanup();
    }
    desk.wide = false;
    const warm = withCache((qc) => qc.setQueryData(["guestDashboardJobs"], [{ id: "j1" }]), <GuestBrowseSkeleton />);
    expect(warm.container.querySelectorAll('[class*="w-[88px]"]').length).toBe(0);
  });

  it("guest Browse's own loading frame draws job cards until the feed is ready, cold visit included (Q1368)", () => {
    const src = readFileSync(resolve(import.meta.dirname, "../pages/home/DashboardGuest.tsx"), "utf8");
    expect(src).not.toMatch(/GuestFeedEmptySkeleton/);
    expect(src).toMatch(/\) : !feedReady \? \(\s*\/\*[^*]*\*\/\s*<div/);
  });

  // JA-41 (owner pick, 2026-11-01): the group grid is static; the always-drawn rows are the three links under it.
  it("post-job: three links always, plus each conditional card only once its read says so", () => {
    expect(ENTRY_BASE_CARD_COUNT).toBe(3);
    expect(entryCardCount({ draftCard: false, repostCard: false })).toBe(3);
    expect(entryCardCount({ draftCard: true, repostCard: false })).toBe(4);
    expect(entryCardCount({ draftCard: true, repostCard: true })).toBe(5);
    // JOB-082: a guest gets only the template link.
    expect(entryCardCount({ draftCard: false, repostCard: false, isGuest: true })).toBe(1);
    expect(entryCardCount({ draftCard: true, repostCard: false, isGuest: true })).toBe(2);
  });

  it("wrapped reserves its ZERO state, one block", () => {
    expect(TAB_SHAPES.wrapped).toEqual([{ h: 333 }]); // fix queue 1203 V-434 cap undone 2026-12-04: full page width (owner rule "it should all be wide"). // Q2013: was centred at the real card's 420px
  });

  // Owner 2026-11-02 (via the lead), superseding Q722 for loading: Reviews waits in ONE neutral review-row shape
  // (stars, a date, two lines), not the 307px "No reviews yet" card's block, which read as "none" mid-load.
  it("reviews loads in one neutral review-row shape, not the empty card's block", () => {
    expect(TAB_SHAPES.reviews).toBeUndefined();
    const r = render(<ProfileTabBodyReserve tab="reviews" />);
    const row = r.container.querySelector("[data-review-row-reserve]") as HTMLElement;
    expect(row).not.toBeNull();
    expect(r.container.querySelectorAll("[data-testid='profile-tab-fallback']")).toHaveLength(1);
    expect(row.querySelectorAll(".rounded-sm.h-3\\.5.w-3\\.5")).toHaveLength(5);
    expect(row.querySelectorAll(".h-3\\.5:not(.rounded-sm)").length).toBeGreaterThan(1);
    expect(row.style.height).toBe("");
    expect(r.container.textContent).toBe("");
  });

  it("ReviewsTab draws the populated skeleton only when the count says there are reviews", () => {
    const zero = render(
      <MemoryRouter>
        <ReviewsTab reviews={[]} loading avgRating={null} reviewCount={0} onBack={() => {}} />
      </MemoryRouter>,
    );
    expect(zero.queryByTestId("profile-tab-fallback")).not.toBeNull();
    cleanup();
    const some = render(
      <MemoryRouter>
        <ReviewsTab reviews={[]} loading avgRating={4.5} reviewCount={3} onBack={() => {}} />
      </MemoryRouter>,
    );
    expect(some.queryByTestId("profile-tab-fallback")).toBeNull();
  });
});

describe("Notifications draws its icon rows (owner, 2026-10-07, Q201 a)", () => {
  // 43 preference icons plus the Text alerts card's one (run 43643232719, 2026-11-14; 39 on 11-07, 17 on 10-07).
  it("one round icon bone per preference row: 43, the count measured on prod, plus the Text alerts and Send a test cards'", () => {
    expect(NOTIFICATION_ROWS).toBe(43);
    const r = render(<ProfileTabBodyReserve tab="notifications" />);
    expect(r.container.querySelectorAll(".rounded-full.h-9.w-9").length).toBe(45);
  });
});
