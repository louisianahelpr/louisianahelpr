// useDashboardFilters owns the filter+sort logic that decides which
// jobs every user sees and in what order. The sort priority chain
// (urgent → boosted → same-parish → subscriber-tier → user-chosen sortBy)
// directly affects helper conversion + customer-perceived discovery
// quality. Tests cover all filter branches and the sort-priority
// invariants.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EnrichedJob } from "@/components/dashboard/types";
import type { Database } from "@/integrations/supabase/types";
import { useDashboardFilters } from "./useDashboardFilters";
import { displayedPayDollars } from "@/lib/jobDisplayPay";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

// Smart-sort is now the persisted default. Wipe the storage key between
// tests so each renderHook starts from a clean slate and existing tests
// that expect the legacy "newest" ordering keep their assertions valid
// after they explicitly opt into setSortBy("newest").
beforeEach(() => {
  try {
    window.localStorage.removeItem("helpr_browse_sort");
  } catch {
    /* jsdom always provides localStorage; defensive */
  }
});

type Profile = Database["public"]["Tables"]["profiles"]["Row"];

// Bypass the geolocation rationale dialog by stubbing the hook output.
// The tier ladder below only applies while memberships are on (owner 2026-10-27:
// off = no wait); these tests grade the ladder.
const daysOffState = vi.hoisted(() => ({ days: undefined as string[] | undefined, calls: [] as unknown[][] }));
vi.mock("@/hooks/useDaysOff", () => ({
  useDaysOff: (...args: unknown[]) => { daysOffState.calls.push(args); return { data: daysOffState.days }; },
}));
vi.mock("@/hooks/useMembershipsOn", () => ({ useMembershipsOn: () => true }));
vi.mock("@/hooks/useUserLocation", () => ({
  useUserLocation: () => ({ status: "idle" }),
}));

// useDashboardJobsCount fires a real Supabase network query — irrelevant to
// what this file tests (the client-side filter/sort pipeline over `allJobs`)
// and covered by its own unit tests. Stub it out so these tests don't
// depend on network access or a live Supabase client.
vi.mock("@/hooks/useDashboardJobsCount", () => ({
  useDashboardJobsCount: () => ({ data: undefined, isLoading: false }),
}));

// Helper: build a baseline EnrichedJob — old enough to clear the
// 20-minute early-access delay so the default tests aren't gated by it.
const OLD_ENOUGH = new Date(Date.now() - 30 * 60 * 1000).toISOString();

function makeJob(overrides: Partial<EnrichedJob> = {}): EnrichedJob {
  return {
    id: "job-1",
    customer_id: "customer-1",
    title: "Mow lawn",
    description: "Front + back yard",
    category: "yard_work",
    budget: 50,
    location: "New Orleans",
    parish: "Orleans",
    date_needed: jobLocalDateISO(1), // Central, not UTC — see src/test/helpers/jobLocalDate.ts
    start_time: "flexible",
    status: "open",
    is_urgent: false,
    isBoosted: false,
    expires_at: null,
    posterSubscriptionTier: null,
    created_at: OLD_ENOUGH,
    ...overrides,
  } as unknown as EnrichedJob;
}

const baseProfile = { parish: "Orleans" } as unknown as Profile;

function setup(allJobs: EnrichedJob[], opts: Partial<{ userId: string; profile: Profile | null; helprTier: string | null; effectiveFee: number; dismissedJobIds: ReadonlySet<string>; savedOnlyJobIds: ReadonlySet<string> | null }> = {}) {
  // Fresh client per test — retry: false so a would-be network failure
  // (there shouldn't be any real queries left; useDashboardJobsCount is
  // mocked above) doesn't retry-loop and slow the suite down.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() =>
    useDashboardFilters({
      allJobs,
      userId: opts.userId,
      profile: opts.profile ?? null,
      helprTier: opts.helprTier ?? null,
      helperAvailability: [],
      effectiveFee: opts.effectiveFee ?? 12,
      dismissedJobIds: opts.dismissedJobIds,
      savedOnlyJobIds: opts.savedOnlyJobIds ?? null,
    }),
    // The hook now mirrors its filters into the URL (so a history entry
    // carries the view it represents), which needs a router in scope. It
    // also runs useDashboardJobsCount (mocked above), which needs a
    // QueryClientProvider in scope even though the mock never calls
    // useQueryClient itself — React Query's hooks still expect one to exist.
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>{children}</MemoryRouter>
        </QueryClientProvider>
      ),
    },
  );
}

describe("useDashboardFilters — base filter behaviors", () => {
  it("hides jobs the current user posted (can't apply to own posts)", () => {
    const jobs = [
      makeJob({ id: "mine", customer_id: "user-A" }),
      makeJob({ id: "theirs", customer_id: "user-B" }),
    ];
    const { result } = setup(jobs, { userId: "user-A" });
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["theirs"]);
  });

  it("shows all jobs when no userId is provided (guest browse)", () => {
    const jobs = [makeJob({ id: "j1", customer_id: "c1" }), makeJob({ id: "j2", customer_id: "c2" })];
    const { result } = setup(jobs);
    expect(result.current.filteredJobs).toHaveLength(2);
  });

  it("filters by case-insensitive search across title + description", () => {
    const jobs = [
      makeJob({ id: "lawn", title: "Mow lawn", description: "front yard" }),
      makeJob({ id: "move", title: "Move couches", description: "two pieces" }),
      makeJob({ id: "paint", title: "Paint kitchen", description: "white trim" }),
    ];
    const { result } = setup(jobs);
    act(() => result.current.setSearchQuery("KITCHEN"));
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["paint"]);
  });

  it("filters by maxBudget — strictly less-than-or-equal", () => {
    const jobs = [
      makeJob({ id: "cheap", budget: 30 }),
      makeJob({ id: "mid", budget: 50 }),
      makeJob({ id: "pricey", budget: 100 }),
    ];
    const { result } = setup(jobs);
    act(() => result.current.setMaxBudget("50"));
    const ids = result.current.filteredJobs.map((j) => j.id);
    expect(ids).toContain("cheap");
    expect(ids).toContain("mid");
    expect(ids).not.toContain("pricey");
  });

  // JOB-016: the pay filter compares the card's whole-dollar take-home (12% off here): $57 shows $50.
  it("filters by minBudget — strictly greater-than-or-equal", () => {
    const jobs = [
      makeJob({ id: "cheap", budget: 30 }),
      makeJob({ id: "mid", budget: 57 }),
      makeJob({ id: "pricey", budget: 100 }),
    ];
    const { result } = setup(jobs);
    act(() => result.current.setMinBudget("50"));
    const ids = result.current.filteredJobs.map((j) => j.id);
    expect(ids).not.toContain("cheap");
    expect(ids).toContain("mid");
    expect(ids).toContain("pricey");
  });

  it("filters by a min+max budget range together", () => {
    const jobs = [
      makeJob({ id: "cheap", budget: 30 }),
      makeJob({ id: "mid", budget: 75 }),
      makeJob({ id: "pricey", budget: 200 }),
    ];
    const { result } = setup(jobs);
    act(() => {
      result.current.setMinBudget("50");
      result.current.setMaxBudget("100");
    });
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["mid"]);
  });

  it("filters by selectedCategory exact match", () => {
    const jobs = [
      makeJob({ id: "yard", category: "yard_work" }),
      makeJob({ id: "clean", category: "cleaning" }),
    ];
    const { result } = setup(jobs);
    act(() => result.current.setSelectedCategory("cleaning"));
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["clean"]);
  });

  it("filters by boostedOnly", () => {
    const jobs = [
      makeJob({ id: "norm", isBoosted: false }),
      makeJob({ id: "boost", isBoosted: true }),
    ];
    const { result } = setup(jobs);
    act(() => result.current.setBoostedOnly(true));
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["boost"]);
  });

  it("expiresWithin '24h' filters out jobs without expires_at", () => {
    const soon = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
    const later = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString();
    const jobs = [
      makeJob({ id: "soon", expires_at: soon }),
      makeJob({ id: "later", expires_at: later }),
      makeJob({ id: "no-exp", expires_at: null }),
    ];
    const { result } = setup(jobs);
    act(() => result.current.setExpiresWithin("24h"));
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["soon"]);
  });
});

describe("useDashboardFilters — early-access (subscription tier delay)", () => {
  it("non-subscribers see jobs only after 20-minute delay", () => {
    const fresh = new Date(Date.now() - 5 * 60 * 1000).toISOString(); // 5 min old
    const old = new Date(Date.now() - 25 * 60 * 1000).toISOString();   // 25 min old
    const jobs = [makeJob({ id: "fresh", created_at: fresh }), makeJob({ id: "old", created_at: old })];

    const { result } = setup(jobs, { helprTier: null });
    // Fresh job should be hidden; old job visible
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["old"]);
  });

  it("elite-tier subscribers see jobs immediately (full 20 min shaved off)", () => {
    const fresh = new Date(Date.now() - 1 * 60 * 1000).toISOString(); // 1 min old
    const jobs = [makeJob({ id: "fresh", created_at: fresh })];

    // The gate reads the PROFILE tier (resolveEarlyAccessTier), not helprTier.
    const { result } = setup(jobs, {
      profile: { subscription_tier: "elite", subscription_expires_at: null } as unknown as Profile,
    });
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["fresh"]);
  });

  it("basic-tier shaves off 5 minutes (sees jobs 15+ min old)", () => {
    const min10 = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const min16 = new Date(Date.now() - 16 * 60 * 1000).toISOString();
    const jobs = [makeJob({ id: "min10", created_at: min10 }), makeJob({ id: "min16", created_at: min16 })];

    const { result } = setup(jobs, {
      profile: { subscription_tier: "basic", subscription_expires_at: null } as unknown as Profile,
    });
    // Free=20, basic=15. 16 min old visible; 10 min old hidden.
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["min16"]);
  });
});

describe("useDashboardFilters — sort priority chain", () => {
  it("urgent no longer jumps the queue — same-age jobs keep their post-time order", () => {
    // Owner, 2026-08-29: "urgent does not go first, it's just go by when
    // they posted it — boosted is the only one that truly pins at the
    // top." Urgent stays a badge; it no longer wins the priority chain,
    // nor does it add any score bonus in the smart-sort ranking (see
    // smartSort.ts — urgencyBonus was removed entirely).
    //
    // Same `created_at` on both jobs means every ranking signal (recency,
    // budget, proximity) ties, so a correct sort is a STABLE one: the
    // non-urgent job, listed first, must stay first. If urgency still
    // broke the tie, "urgent-second" would jump ahead of it.
    const same = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const jobs = [
      makeJob({ id: "first", is_urgent: false, created_at: same }),
      makeJob({ id: "urgent-second", is_urgent: true, created_at: same }),
    ];
    const { result } = setup(jobs);
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["first", "urgent-second"]);
  });

  it("boosted jobs float above non-boosted (within same urgency tier)", () => {
    const jobs = [
      makeJob({ id: "norm", is_urgent: false, isBoosted: false }),
      makeJob({ id: "boost", is_urgent: false, isBoosted: true }),
    ];
    const { result } = setup(jobs);
    expect(result.current.filteredJobs[0].id).toBe("boost");
  });

  it("same-parish jobs float above other-parish (after urgent + boosted tiers)", () => {
    const jobs = [
      makeJob({ id: "other", parish: "Jefferson" }),
      makeJob({ id: "same", parish: "Orleans" }),
    ];
    const { result } = setup(jobs, { profile: baseProfile });
    expect(result.current.filteredJobs[0].id).toBe("same");
  });

  it("does NOT apply parish-priority when user has no parish set", () => {
    const jobs = [
      makeJob({ id: "j1", parish: "Jefferson", created_at: new Date(Date.now() - 60 * 60 * 1000).toISOString() }),
      makeJob({ id: "j2", parish: "Orleans", created_at: new Date(Date.now() - 30 * 60 * 1000).toISOString() }),
    ];
    const { result } = setup(jobs, { profile: { parish: null } as unknown as Profile });
    // Opt into the legacy newest sort so this test asserts the no-parish
    // fall-through deterministically (the new default is "smart").
    act(() => result.current.setSortBy("newest"));
    expect(result.current.filteredJobs[0].id).toBe("j2");
  });

  // ── Poster placement: bounded, viewer-independent ────────────────────────
  //
  // This slot used to assert the opposite contract: "subscribed posters' jobs
  // prioritized for SUBSCRIBED helpers", with a Basic poster beating a free
  // one. Three things were wrong with the behaviour it pinned, all fixed on
  // 2026-09-01. It was viewer-gated, so two helpers side by side saw different
  // orders. It graded ANY tier, including Basic, which does not carry
  // `priorityPlacement` in TIER_PERKS. And it was an unbounded stratum sitting
  // above the smart rank, so a paid poster's job beat a fresher, closer,
  // better-paid one outright. The perk is now a bounded term inside
  // `smartScore` (see smartSort.test.ts for the cap).

  it("floats a paid poster's job above an otherwise identical free one", () => {
    const sameTime = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const jobs = [
      makeJob({ id: "free-poster", posterSubscriptionTier: null, created_at: sameTime, budget: 100 }),
      makeJob({ id: "paid-poster", posterSubscriptionTier: "elite", created_at: sameTime, budget: 100 }),
    ];
    const { result } = setup(jobs, { helprTier: null });
    expect(result.current.filteredJobs[0].id).toBe("paid-poster");
  });

  it("applies that lift for an UNsubscribed viewer too", () => {
    // The old behaviour required helprTier to be set. Ranking must not depend
    // on who is looking at it.
    const sameTime = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const jobs = [
      makeJob({ id: "free-poster", posterSubscriptionTier: null, created_at: sameTime, budget: 100 }),
      makeJob({ id: "paid-poster", posterSubscriptionTier: "pro", created_at: sameTime, budget: 100 }),
    ];
    const { result } = setup(jobs, { helprTier: null });
    expect(result.current.filteredJobs[0].id).toBe("paid-poster");
  });

  it("does NOT let a paid poster outrank a materially better job", () => {
    // A free poster's job that is both fresher and better paid must win. The
    // boost settles near-ties; it does not buy the top of the feed.
    const jobs = [
      makeJob({ id: "paid-stale", posterSubscriptionTier: "elite", budget: 40, created_at: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString() }),
      makeJob({ id: "free-strong", posterSubscriptionTier: null, budget: 400, created_at: new Date(Date.now() - 60 * 60 * 1000).toISOString() }),
    ];
    const { result } = setup(jobs, { helprTier: "elite" });
    expect(result.current.filteredJobs[0].id).toBe("free-strong");
  });

  it("gives a Basic poster no lift — Basic has no priorityPlacement perk", () => {
    const sameTime = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const jobs = [
      makeJob({ id: "basic-poster", posterSubscriptionTier: "basic", created_at: sameTime, budget: 100 }),
      makeJob({ id: "free-poster", posterSubscriptionTier: null, created_at: sameTime, budget: 100 }),
    ];
    const { result } = setup(jobs, { helprTier: "elite" });
    // Exact tie in score → stable sort keeps input order, so the first-listed
    // job stays first. Basic bought nothing.
    expect(result.current.filteredJobs[0].id).toBe("basic-poster");
    expect(result.current.filteredJobs[1].id).toBe("free-poster");
  });

  it("sortBy='newest' orders by created_at descending after priority tiers", () => {
    const t1 = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const t2 = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const t3 = new Date(Date.now() - 90 * 60 * 1000).toISOString();
    const jobs = [makeJob({ id: "j1", created_at: t1 }), makeJob({ id: "j2", created_at: t2 }), makeJob({ id: "j3", created_at: t3 })];
    const { result } = setup(jobs);
    act(() => result.current.setSortBy("newest"));
    // newest first: t2 > t1 > t3
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["j2", "j1", "j3"]);
  });

  it("sortBy='highest_pay' orders by budget descending", () => {
    const jobs = [
      makeJob({ id: "low", budget: 30 }),
      makeJob({ id: "high", budget: 200 }),
      makeJob({ id: "mid", budget: 75 }),
    ];
    const { result } = setup(jobs);
    act(() => result.current.setSortBy("highest_pay"));
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["high", "mid", "low"]);
  });

  it("an explicit sort dominates urgent/boosted/parish/poster-tier lifts (unfiltered feed + highest_pay = strictly descending budgets)", () => {
    // Regression: with urgent + boosted + same-parish jobs in the feed,
    // the priority lifts ran AHEAD of the user's chosen sort, so
    // "Highest pay" only sorted within each priority stratum and the
    // list never looked sorted. Explicit sorts must win outright.
    const jobs = [
      makeJob({ id: "b119", budget: 119, is_urgent: true }),
      makeJob({ id: "b368", budget: 368 }),
      makeJob({ id: "b74", budget: 74, isBoosted: true }),
      makeJob({ id: "b239", budget: 239, parish: "Jefferson" }),
      makeJob({ id: "b175", budget: 175, is_urgent: true, isBoosted: true }),
      makeJob({ id: "b61", budget: 61, posterSubscriptionTier: "elite" }),
    ];
    const { result } = setup(jobs, { profile: baseProfile, helprTier: "basic" });
    act(() => result.current.setSortBy("highest_pay"));
    const budgets = result.current.filteredJobs.map((j) => j.budget);
    expect(budgets).toEqual([368, 239, 175, 119, 74, 61]);
    for (let i = 1; i < budgets.length; i++) {
      expect(budgets[i]).toBeLessThanOrEqual(budgets[i - 1]);
    }
  });

  it("sortBy='lowest_pay' orders by budget ascending", () => {
    const jobs = [
      makeJob({ id: "low", budget: 30 }),
      makeJob({ id: "high", budget: 200 }),
      makeJob({ id: "mid", budget: 75 }),
    ];
    const { result } = setup(jobs);
    act(() => result.current.setSortBy("lowest_pay"));
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["low", "mid", "high"]);
  });

  // Prevents: a GROUP job ranked by its gross budget instead of the per-helper
  // take-home printed on its own card. External QA, 2026-09-06 — "Highest pay"
  // returned $352, $58, $79, … because the $200 ÷ 3 = $58 group job sorted as
  // if it paid $200. A solo job's net is a fixed % of budget, so the two orders
  // agree there and only a group job can catch this.
  it("sortBy='highest_pay' ranks a group job by the per-helper take-home its card shows, not the gross budget", () => {
    const FEE = 12;
    const group = makeJob({ id: "group200x3", budget: 200, is_group_job: true, helpers_needed: 3 });
    const solo = makeJob({ id: "solo79", budget: 79 });
    // The fixture is only a regression test if the two orders actually
    // disagree: gross says group > solo, displayed take-home says the reverse.
    expect(group.budget).toBeGreaterThan(solo.budget);
    expect(displayedPayDollars(group, FEE)).toBeLessThan(displayedPayDollars(solo, FEE));

    const { result } = setup([group, solo, makeJob({ id: "solo35", budget: 35 })], { effectiveFee: FEE });
    act(() => result.current.setSortBy("highest_pay"));
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["solo79", "group200x3", "solo35"]);

    // …and the sorted sequence is monotonically non-increasing in the number
    // the card renders, which is the property the control promises.
    const shown = result.current.filteredJobs.map((j) => displayedPayDollars(j, FEE));
    for (let i = 1; i < shown.length; i++) {
      expect(shown[i]).toBeLessThanOrEqual(shown[i - 1]);
    }
  });

  it("the pay sort follows the VIEWER's fee tier, so two viewers can order the same feed differently", () => {
    // Commission scales the budget but NOT the urgent bonus (that passes
    // through whole, Q362: the poster pays its card fee on top), so a job whose
    // pay is mostly bonus climbs as the viewer's fee rises. If the hook ignored
    // `effectiveFee` these two would order identically for everyone. At fee 0
    // plain shows $101 and bonusy $100 (a $100 plain budget would tie now that
    // the bonus is no longer netted).
    const plain = makeJob({ id: "plain", budget: 101 });
    const bonusy = makeJob({ id: "bonusy", budget: 80, is_urgent: true, urgent_fee: 20 });

    const elite = setup([plain, bonusy], { effectiveFee: 0 });
    act(() => elite.result.current.setSortBy("highest_pay"));
    expect(displayedPayDollars(plain, 0)).toBeGreaterThan(displayedPayDollars(bonusy, 0));
    expect(elite.result.current.filteredJobs.map((j) => j.id)).toEqual(["plain", "bonusy"]);

    const pricey = setup([plain, bonusy], { effectiveFee: 50 });
    act(() => pricey.result.current.setSortBy("highest_pay"));
    expect(displayedPayDollars(plain, 50)).toBeLessThan(displayedPayDollars(bonusy, 50));
    expect(pricey.result.current.filteredJobs.map((j) => j.id)).toEqual(["bonusy", "plain"]);
  });
});

describe("useDashboardFilters — smart-default sort + persistence", () => {
  it("defaults sortBy to 'smart' on first open (no localStorage entry yet)", () => {
    const { result } = setup([]);
    expect(result.current.sortBy).toBe("smart");
  });

  it("persists the user's sort choice to localStorage", () => {
    const { result } = setup([]);
    act(() => result.current.setSortBy("highest_pay"));
    expect(window.localStorage.getItem("helpr_browse_sort")).toBe("highest_pay");
  });

  it("re-hydrates the persisted sort on the next mount", () => {
    window.localStorage.setItem("helpr_browse_sort", "ending_soon");
    const { result } = setup([]);
    expect(result.current.sortBy).toBe("ending_soon");
  });

  it("smart-sort ranks jobs by the composite score (recency + log-budget + urgency)", () => {
    // All three clear the early-access delay; smart should float the
    // rich+urgent recent job above a stale low-budget job.
    const now = Date.now();
    const jobs = [
      makeJob({
        id: "stale-cheap",
        budget: 20,
        created_at: new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString(),
      }),
      makeJob({
        id: "fresh-rich-urgent",
        budget: 500,
        urgent_fee: 50,
        created_at: new Date(now - 60 * 60 * 1000).toISOString(),
      }),
      makeJob({
        id: "fresh-mid",
        budget: 75,
        created_at: new Date(now - 90 * 60 * 1000).toISOString(),
      }),
    ];
    // Elite tier so the 60-min-old job clears the 20-min delay.
    const { result } = setup(jobs, { helprTier: "elite" });
    expect(result.current.sortBy).toBe("smart");
    // urgent_fee>0 carries is_urgent semantics in the global priority
    // chain too, so the fresh+rich+urgent job lands at the top.
    expect(result.current.filteredJobs[0].id).toBe("fresh-rich-urgent");
    // After the urgent winner, smart score should pick fresh-mid over
    // stale-cheap (newer + higher budget).
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual([
      "fresh-rich-urgent",
      "fresh-mid",
      "stale-cheap",
    ]);
  });
});

describe("useDashboardFilters — activeFilterCount + clearFilters", () => {
  it("activeFilterCount counts searchQuery as one active filter", () => {
    const { result } = setup([]);
    expect(result.current.activeFilterCount).toBe(0);

    act(() => {
      result.current.setSearchQuery("foo");
      result.current.setSelectedCategory("cleaning");
      result.current.setBoostedOnly(true);
    });
    // A typed search query counts too — otherwise the "Filtered · N active"
    // eyebrow could read "Filtered · 0 active" while search-only filtering
    // was in effect (owner-reported bug, 2026-08-30).
    expect(result.current.activeFilterCount).toBe(3);
    expect(result.current.hasFilters).toBe(true);
  });

  it("hasFilters is true when only searchQuery is set", () => {
    const { result } = setup([]);
    act(() => result.current.setSearchQuery("foo"));
    expect(result.current.activeFilterCount).toBe(1);
    expect(result.current.hasFilters).toBe(true);
  });

  it("clearFilters resets every filter except searchQuery is also reset", () => {
    const { result } = setup([]);
    act(() => {
      result.current.setSearchQuery("foo");
      result.current.setSelectedCategory("cleaning");
      result.current.setMinBudget("25");
      result.current.setMaxBudget("50");
      result.current.setBoostedOnly(true);
    });
    act(() => result.current.clearFilters());
    expect(result.current.searchQuery).toBe("");
    expect(result.current.selectedCategory).toBeNull();
    expect(result.current.minBudget).toBe("");
    expect(result.current.maxBudget).toBe("");
    expect(result.current.boostedOnly).toBe(false);
    expect(result.current.activeFilterCount).toBe(0);
    expect(result.current.hasFilters).toBe(false);
  });
});

describe("useDashboardFilters — nearbyJobs (substring location match)", () => {
  it("matches jobs whose location contains the user's location", () => {
    const jobs = [
      makeJob({ id: "yes", location: "New Orleans, LA" }),
      makeJob({ id: "no", location: "Baton Rouge, LA" }),
    ];
    const profile = { location: "New Orleans" } as unknown as Profile;
    const { result } = setup(jobs, { profile });
    expect(result.current.nearbyJobs.map((j) => j.id)).toContain("yes");
    expect(result.current.nearbyJobs.map((j) => j.id)).not.toContain("no");
  });

  it("returns empty when user has no location set", () => {
    const jobs = [makeJob({ id: "any" })];
    const { result } = setup(jobs, { profile: { location: null } as unknown as Profile });
    expect(result.current.nearbyJobs).toEqual([]);
  });
});

// Owner, 2026-09-19: "map shows 7 jobs. list shows 4." Both culls below used
// to live in BrowseTasksFeed alone, one layer BELOW `filteredJobs` — so the
// header count (which falls back to `filteredJobs.length`) and the map (which
// is measured against this list) both still counted jobs the feed had removed.
// They belong here, where every surface reads them.
/**
 * A JOB CAN OUTLIVE ITS POSTER.
 *
 * Account deletion anonymises rather than deletes: `customer_id` goes NULL and
 * the job row stays, status and all. `browsableJobs` culls those before any
 * other filter runs, because an ownerless post cannot be applied to — there is
 * nobody to message, hire or pay — and every downstream surface here (the
 * header count, the map, `nearbyJobs`) is measured against this list.
 *
 * Nothing in this file used to touch that line: replacing the cull with
 * `allJobs.filter(() => true)` left all 39 tests green (probed 2026-09-21), so
 * the one filter standing between a deleted account and the browse feed was
 * unguarded. It is asserted on `filteredJobs` AND on `nearbyJobs`, since the
 * two derive from it separately.
 */
describe("useDashboardFilters — a job whose poster deleted their account", () => {
  it("never reaches the feed, even with every filter off", () => {
    const jobs = [
      makeJob({ id: "ownerless", customer_id: null as unknown as string }),
      makeJob({ id: "live", customer_id: "customer-9" }),
    ];
    const { result } = setup(jobs);
    expect(
      result.current.filteredJobs.map((j) => j.id),
      "an ownerless job has nobody to message, hire or pay — it is not browsable",
    ).toEqual(["live"]);
  });

  it("is culled for a signed-in viewer too — the cull is not the own-post filter", () => {
    // The own-post filter is `userId && job.customer_id === userId`, which a
    // NULL customer_id passes straight through. Only the browsable cull stops it.
    const jobs = [makeJob({ id: "ownerless", customer_id: null as unknown as string })];
    const { result } = setup(jobs, { userId: "user-A" });
    expect(result.current.filteredJobs).toEqual([]);
  });

  it("is culled out of nearbyJobs as well, not just the main list", () => {
    const jobs = [
      makeJob({ id: "ownerless", customer_id: null as unknown as string, location: "New Orleans" }),
      makeJob({ id: "live", customer_id: "customer-9", location: "New Orleans" }),
    ];
    const { result } = setup(jobs, {
      profile: { parish: "Orleans", location: "New Orleans" } as unknown as Profile,
    });
    expect(result.current.nearbyJobs.map((j: { id: string }) => j.id)).toEqual(["live"]);
  });
});

describe("useDashboardFilters — viewer-local culls reach filteredJobs", () => {
  it("hides a job the viewer dismissed", () => {
    const jobs = [makeJob({ id: "kept" }), makeJob({ id: "gone" })];
    const { result } = setup(jobs, { dismissedJobIds: new Set(["gone"]) });
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["kept"]);
  });

  it("shows ONLY saved jobs while the 'Only saved' lens is on", () => {
    const jobs = [makeJob({ id: "saved" }), makeJob({ id: "unsaved" })];
    const { result } = setup(jobs, { savedOnlyJobIds: new Set(["saved"]) });
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["saved"]);
  });

  it("shows NOTHING — not everything — when the lens is on with nothing saved", () => {
    // An empty set is a real answer. Treating it as "no filter" is how a
    // list-only lens starts printing the whole board's count over an empty list.
    const jobs = [makeJob({ id: "a" }), makeJob({ id: "b" })];
    const { result } = setup(jobs, { savedOnlyJobIds: new Set() });
    expect(result.current.filteredJobs).toEqual([]);
  });

  it("leaves the feed untouched when the lens is off (null, not an empty set)", () => {
    const jobs = [makeJob({ id: "a" }), makeJob({ id: "b" })];
    const { result } = setup(jobs, { savedOnlyJobIds: null });
    expect(result.current.filteredJobs).toHaveLength(2);
  });
});
// The ownership cull is the load-bearing line: without it every poster sees
// (and can apply to) their own posts in the browse feed.
// @mutate src/hooks/useDashboardFilters.ts | if (userId && job.customer_id === userId) return false; |

// ...and the paid early-access delay, the one filter a non-subscriber must not
// be able to see through.
// @mutate src/hooks/useDashboardFilters.ts | if (jobAge < earlyAccessDelayMs(earlyAccessTier, membershipsOn)) return false; |
// ...and the ownerless cull — a job outlives its poster with customer_id NULL,
// and the own-post filter above passes a NULL straight through.
// @mutate src/hooks/useDashboardFilters.ts | allJobs.filter((j) => !!j.customer_id) | allJobs.filter(() => true)

// JOB-251: a day marked off on Schedule leaves the "matches my availability" view.
// @mutate src/hooks/useDashboardFilters.ts | if (matchAvailability && !jobFitsHours(job, helperAvailability, daysOff)) return false; |
describe("useDashboardFilters: days off (JOB-251)", () => {
  it("hides a job on a day off, only while the availability filter is on", () => {
    const job = makeJob({ id: "a" });
    const ids = (r: ReturnType<typeof setup>["result"]) => r.current.filteredJobs.map((j) => j.id);
    daysOffState.days = [];
    const open = setup([job], { userId: "u1" });
    act(() => open.result.current.setMatchAvailability(true));
    expect(ids(open.result)).toEqual(["a"]);
    open.unmount();

    daysOffState.days = [job.date_needed!];
    const { result } = setup([job], { userId: "u1" });
    expect(ids(result)).toEqual(["a"]);
    expect(daysOffState.calls[daysOffState.calls.length - 1]).toEqual(["u1", false]);
    act(() => result.current.setMatchAvailability(true));
    expect(ids(result)).toEqual([]);
    expect(daysOffState.calls[daysOffState.calls.length - 1]).toEqual(["u1", true]);
    daysOffState.days = undefined;
  });
});
