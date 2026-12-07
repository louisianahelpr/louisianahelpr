/**
 * Fix queue 12-03, packet Q3-27 (Jobs: crew jobs and repeating jobs).
 *
 *   JOB-002            Search finds the town printed on every card, on the list, the map, the count and /search, and a
 *                      saved search alerts and counts on it too (PGlite proof src/test/pglite/q327SavedSearchTown.pglite.mjs).
 *   JOB-060 / FTU-0272 The Budget step says the number is per visit (Repeats) or for the whole crew (Group).
 *   JOB-522 / FTU-0397 The series strip wraps to two lines and says "Next charge", never a cut-off "next funds".
 *   FTU-1596 / FTU-0896 The greyed Get quotes: no second question, the line says so from the start, Helprs not "local
 *                      pros", and the pill is aria-disabled. The pill stays on the website (owner 10-31).
 *   JOB-502            A crew member waiting on the poster's Confirm arrived / Confirm work files the crew under Needs
 *                      You and the card says so (the server's crew_poster_move_due; PGlite proof
 *                      src/test/pglite/activityCoresCrewPosterMoveDue.pglite.mjs).
 *
 * @mutate src/lib/browseSearch.ts | \|\| (job.location ?? "").toLowerCase().includes(q) | \|\| false
 * @mutate src/lib/browseSearch.ts | ,location.ilike.${q},parish.ilike.${q} | ${""}
 * @mutate supabase/migrations/20261207201426_saved_search_jobs_match_town_parish.sql | OR strpos(lower(COALESCE(public.mask_job_location(NEW.location), '')), lower(btrim(s.query))) > 0 | OR false
 * @mutate supabase/migrations/20261207201426_saved_search_jobs_match_town_parish.sql | OR strpos(lower(COALESCE(j.parish, '')), lower(btrim(s.query))) > 0) | )
 * @mutate src/hooks/useDashboardJobsCount.ts | query = query.or(jobSearchOr(searchQuery)); | query = query.or(`title.ilike.${searchQuery}`);
 * @mutate src/components/postjob/BudgetSection.tsx | <BudgetUnitLine budget={budgetNum} isRecurring={isRecurring} | <BudgetUnitLine budget={budgetNum} isRecurring={false}
 * @mutate src/components/postjob/BudgetUnitLine.tsx | t("postJob.f.unitVisitsPaidEach", { | t("postJob.f.unitVisits", {
 * @mutate src/pages/post-job/FormStep.tsx | question={t(budgetQuestionKey(form.isRecurring, form.isGroupJob))} | question={t("postJob.priceQ")}
 * @mutate src/pages/posts/SeriesStrip.tsx | <span className="min-w-0 break-words" data-series-next> | <span className="truncate" data-series-next>
 * @mutate src/components/quotes/PostJobQuoteChoice.tsx | unavailable: true, | unavailable: false,
 * @mutate src/components/job-card/activityFilters.ts | if (j.is_group_job) return !!j.crew_poster_move_due; | if (j.is_group_job) return false;
 * @mutate src/hooks/useActivityData.ts | return crewMoveDue.has(j.id) ? Object.assign(row, { crew_poster_move_due: true }) : row; | return row;
 * @mutate src/components/job-card/jobStatusLine.ts | .crew_poster_move_due) return "crew_confirm"; | .crew_poster_move_due) return "crew_underway";
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { EnrichedJob } from "@/components/dashboard/types";
import type { MapJob } from "@/components/browseMap/config";
import type { Job } from "@/components/job-card/activityConstants";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const orCalls: string[] = [];
function builder() {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "neq", "lte", "eq", "gte", "gt", "not", "in", "order", "limit", "is"]) b[m] = () => b;
  b.or = (s: string) => { orCalls.push(s); return b; };
  b.then = (resolve: (v: { count: number; data: unknown[]; error: null }) => void) => resolve({ count: 0, data: [], error: null });
  return b;
}
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => builder(), rpc: async () => ({ data: null, error: null }) } }));
vi.mock("@/hooks/useMembershipsOn", () => ({ useMembershipsOn: () => false }));
vi.mock("@/hooks/useUserLocation", () => ({ useUserLocation: () => ({ status: "idle" }) }));

const coresPayload: { current: Record<string, unknown> | null } = { current: null };
vi.mock("@/lib/activityCores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/activityCores")>()),
  fetchActivityCores: async () => coresPayload.current,
  fetchLeanPostedCores: async () => null,
}));
vi.mock("@/lib/jobSeriesState", () => ({ fetchJobSeriesState: async () => new Map() }));
vi.mock("@/lib/activityCoreContinueDays", () => ({ keepActiveContinueDays: () => {} }));

const { useDashboardFilters } = await import("@/hooks/useDashboardFilters");
const { useDashboardJobsCount } = await import("@/hooks/useDashboardJobsCount");
const { buildMapJobFilter } = await import("@/components/browseMap/mapFilter");
const { browseSearchMatches } = await import("@/lib/browseSearch");
const { jobSearchOr } = await import("@/pages/search/searchQuery");
const { BudgetSection } = await import("@/components/postjob/BudgetSection");
const { budgetQuestionKey } = await import("@/components/postjob/BudgetUnitLine");
const { SeriesStrip } = await import("@/pages/posts/SeriesStrip");
const { PriceModeChoice } = await import("@/components/quotes/PostJobQuoteChoice");
const { postedActivityBucket } = await import("@/components/job-card/activityFilters");
const { derivePosterWait, posterStatusLine } = await import("@/components/job-card/jobStatusLine");
const { fetchPostedActivity } = await import("@/hooks/useActivityData");
const { en } = await import("@/lib/i18n/en");
const { es } = await import("@/lib/i18n/es");

const ROOT = join(__dirname, "..", "..", "..");
const src = (f: string) => blankComments(readFileSync(join(ROOT, f), "utf8"));

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
}

const OLD_ENOUGH = new Date(Date.now() - 30 * 60 * 1000).toISOString();
const listJob = (id: string, location: string, parish: string) =>
  ({ id, customer_id: "c-1", title: "Mow the yard", description: "Two hours.", category: "yard_work", budget: 50, location, parish,
     date_needed: jobLocalDateISO(1), start_time: "flexible", status: "open", is_urgent: false, isBoosted: false, expires_at: null,
     posterSubscriptionTier: null, created_at: OLD_ENOUGH }) as unknown as EnrichedJob;

beforeEach(() => { orCalls.length = 0; });

describe("Q3-27 JOB-002: search finds the town on the card", () => {
  it("JOB-002: 'houma' finds a job at 'Houma, LA' on the list, the map, the count and /search", async () => {
    // The helper: town or parish, any case; a job elsewhere is not kept.
    expect(browseSearchMatches({ title: "Mow", category: "yard_work", location: "Houma, LA", parish: "Terrebonne" }, "houma")).toBe(true);
    expect(browseSearchMatches({ title: "Mow", category: "yard_work", location: "Lafayette, LA", parish: "Lafayette" }, "terrebonne")).toBe(false);
    expect(browseSearchMatches({ title: "Mow", category: "yard_work", location: "Lafayette, LA", parish: "Lafayette" }, "houma")).toBe(false);

    // The list.
    const { result } = renderHook(
      () => useDashboardFilters({ allJobs: [listJob("houma", "Houma, LA", "Terrebonne"), listJob("laf", "Lafayette, LA", "Lafayette")], userId: undefined,
        profile: null, helprTier: null, helperAvailability: [], effectiveFee: 12, dismissedJobIds: undefined, savedOnlyJobIds: null }),
      { wrapper },
    );
    act(() => result.current.setSearchQuery("houma"));
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["houma"]);
    act(() => result.current.setSearchQuery("Terrebonne"));
    expect(result.current.filteredJobs.map((j) => j.id)).toEqual(["houma"]);

    // The map.
    const keep = buildMapJobFilter({ searchQuery: "houma", selectedCategory: null, minBudget: "", maxBudget: "", urgentOnly: false, boostedOnly: false,
      expiresWithin: "", nearbyMiles: null, userLoc: null, whenRange: null } as unknown as Parameters<typeof buildMapJobFilter>[0]);
    expect(keep({ id: "a", title: "Mow", category: "yard_work", budget: 50, location: "Houma, LA", parish: "Terrebonne" } as unknown as MapJob)).toBe(true);
    expect(keep({ id: "b", title: "Mow", category: "yard_work", budget: 50, location: "Lafayette, LA", parish: "Lafayette" } as unknown as MapJob)).toBe(false);

    // The count, and /search (both send jobSearchOr): the town and the parish are in the server's predicate.
    expect(jobSearchOr("houma")).toMatch(/,location\.ilike\.[^,]*houma[^,]*,parish\.ilike\.[^,]*houma/);
    renderHook(() => useDashboardJobsCount({ userId: undefined, selectedCategory: null, searchQuery: "houma", minBudget: "", maxBudget: "",
      urgentOnly: false, boostedOnly: false, expiresWithin: "", earlyAccessTier: null, appliedJobIds: [], blockedUserIds: [], dismissedJobIds: [],
      savedOnlyJobIds: null }), { wrapper });
    await waitFor(() => expect(orCalls.some((s) => s.startsWith("title.ilike"))).toBe(true));
    expect(orCalls.find((s) => s.startsWith("title.ilike"))).toBe(jobSearchOr("houma"));
    expect(src("src/pages/search/SearchPage.tsx")).toMatch(/\.or\(jobSearchOr\(q\)\)/);
  });

  it("JOB-002: a saved search alerts on and counts the town and parish, read from the masked 'City, State', never the street", () => {
    const defs = effectiveDefs(join(ROOT, "supabase/migrations"));
    const cases = [["notify_saved_searches_on_new_job", "NEW"], ["saved_search_new_counts", "j"]] as const;
    for (const [fn, row] of cases) {
      const def = defs.get(fn);
      expect(def, fn).toBeDefined();
      const body = blankSqlComments(def?.stmt ?? "");
      // The jobs query match: from "s.query IS NULL" to the location_keyword clause.
      const start = body.indexOf("s.query IS NULL");
      const end = body.indexOf("s.location_keyword IS NULL", start);
      expect(start, fn).toBeGreaterThan(0);
      expect(end, fn).toBeGreaterThan(start);
      const block = body.slice(start, end).replace(/\s+/g, " ");
      const q = "lower(btrim(s.query))) > 0";
      for (const kept of [`lower(${row}.title), ${q}`, `lower(COALESCE(${row}.description, '')), ${q}`]) expect(block, fn).toContain(kept);
      expect(block, fn).toContain(`lower(COALESCE(public.mask_job_location(${row}.location), '')), ${q}`);
      expect(block, fn).toContain(`lower(COALESCE(${row}.parish, '')), ${q}`);
      // Never the raw street address.
      expect(block, fn).not.toContain(`COALESCE(${row}.location`);
    }
    const proof = readFileSync(join(ROOT, "src/test/pglite/q327SavedSearchTown.pglite.mjs"), "utf8");
    expect(proof).toContain("20261207201426_saved_search_jobs_match_town_parish.sql");
    expect(proof).toContain(`["b1", "houma", [J_HOUMA], true]`);
    expect(proof).toContain(`["b5", "bayou black", [], false]`);
  });
});

const budgetProps = {
  stepNumber: 3, setBudget: () => {}, isUrgent: false, setIsUrgent: () => {}, urgentFee: "", setUrgentFee: () => {},
  customUrgentFee: false, setCustomUrgentFee: () => {}, budgetComplete: true,
};

describe("Q3-27 JOB-060 / FTU-0272: the Budget step says what the number buys", () => {
  it("JOB-060 / FTU-0272: Repeats is per visit with the series total; Group is the whole crew with each share; one-time is the whole job", () => {
    const repeats = render(<BudgetSection {...budgetProps} budget="40" isRecurring visitCount={8} />);
    expect(repeats.container.querySelector("[data-budget-unit]")?.textContent)
      .toBe("8 visits × $40 = $320 in labor, before fees. You pay one visit at a time, not all at once.");
    // Not "charged a few days before it": the first visit is paid at posting or hire, and a visit of $300 or more is
    // paid by tapping Pay (SERIES_LATER_VISITS_PAID_BY_HAND). One at a time is true of every visit.
    expect(es["postJob.f.unitVisitsPaidEach"]).toBe("{n} visitas × ${price} = ${total} de mano de obra, antes de cargos. Paga una visita a la vez, no todo junto.");
    repeats.unmount();
    const repeatsEmpty = render(<BudgetSection {...budgetProps} budget="" isRecurring visitCount={8} />);
    expect(repeatsEmpty.container.querySelector("[data-budget-unit]")?.textContent).toBe("This is the price for each visit, not the whole series.");
    repeatsEmpty.unmount();
    const crew = render(<BudgetSection {...budgetProps} budget="90" isGroupJob helpersNeeded={3} />);
    expect(crew.container.querySelector("[data-budget-unit]")?.textContent).toBe("Split 3 ways: at least $30 each.");
    crew.unmount();
    const once = render(<BudgetSection {...budgetProps} budget="90" />);
    expect(once.container.querySelector("[data-budget-unit]")?.textContent).toBe("For the whole job, not per hour.");
    once.unmount();

    // The question names the unit; FormStep asks it and hands BudgetSection the schedule and the crew.
    expect(budgetQuestionKey(true, false)).toBe("postJob.priceQVisit");
    expect(budgetQuestionKey(false, true)).toBe("postJob.priceQCrew");
    expect(budgetQuestionKey(false, false)).toBe("postJob.priceQ");
    expect(en["postJob.priceQVisit"]).toBe("What will you pay for each visit?");
    expect(en["postJob.priceQCrew"]).toBe("What will you pay for the whole crew?");
    const form = src("src/pages/post-job/FormStep.tsx");
    expect(form).toMatch(/question=\{t\(budgetQuestionKey\(form\.isRecurring, form\.isGroupJob\)\)\}/);
    expect(form).toMatch(/visitCount=\{form\.isRecurring \? recurringVisitDates\(form\.dateNeeded, form\.recurrenceDays, form\.recurrenceWeeks\)\.length : 0\}/);
    expect(form).toMatch(/helpersNeeded=\{parseInt\(form\.helpersNeeded\) \|\| 0\}/);
    // The button chip names the unit too ("· $40 a visit").
    expect(form).toMatch(/form\.isRecurring \? ` \$\{t\("postJob\.ctaPerVisit"\)\}` : ""/);
    expect(en["postJob.ctaPerVisit"]).toBe("a visit");
  });
});

describe("Q3-27 JOB-522 / FTU-0397: the series strip", () => {
  it("JOB-522 / FTU-0397: two lines, nothing truncated, 'Next charge' with the visit it pays for, End series on line 2", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-01T17:00:00Z"));
    try {
      const qc = new QueryClient();
      const { container } = render(
        <QueryClientProvider client={qc}>
          <SeriesStrip jobId="j1" recurrenceDays={[1, 3, 5]} recurrenceWeeks={6} dateNeeded="2026-08-31" seriesHelperCommitted canEnd userId="u1" jobTitle="Yard" />
        </QueryClientProvider>,
      );
      const strip = container.querySelector("[data-series-strip]")!;
      expect(strip).not.toBeNull();
      expect(strip.querySelectorAll(".truncate")).toHaveLength(0);
      expect(strip.textContent).not.toMatch(/next funds/);
      expect(strip.textContent).toMatch(/Mon, Wed, Fri · 6 weeks · 18 visits/);
      const next = strip.querySelector("[data-series-next]")!;
      expect(next.textContent).toMatch(/^Next charge \w{3}, \w{3} \d+ \(for the \w{3}, \w{3} \d+ visit\)$/);
      // End series sits on the second line, beside what comes next.
      expect(next.parentElement?.querySelector("button")?.textContent).toMatch(/End series/);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Q3-27 FTU-1596 / FTU-0896: the greyed Get quotes", () => {
  it("FTU-1596 / FTU-0896: no second question, the coming-soon line from the start calls them Helprs, and the pill is aria-disabled", () => {
    const { container } = render(<PriceModeChoice value="price" onChange={() => {}} quotesComingSoon />);
    expect(screen.queryByText(en["postJob.f.priceHow"])).toBeNull();
    expect(screen.getByText("Set your price. Getting quotes from Helprs is coming soon.")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/local pros/);
    expect(screen.getByRole("radio", { name: en["postJob.f.priceQuotesSoonAria"] })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("radio", { name: en["postJob.f.priceSet"] })).not.toHaveAttribute("aria-disabled");
    expect(es["postJob.f.quotesSoonLine"]).toMatch(/Helprs/);
  });

  it("FTU-0896: with quotes open (a tester) the question and both real choices stay", () => {
    render(<PriceModeChoice value="price" onChange={() => {}} />);
    expect(screen.getByText(en["postJob.f.priceHow"])).toBeInTheDocument();
    expect(screen.queryByText(/coming soon/i)).toBeNull();
  });
});

describe("Q3-27 JOB-502: a crew waiting on the poster's tap is the poster's move", () => {
  const TODAY = jobLocalDateISO(0);
  const crew = (over: Record<string, unknown> = {}) =>
    ({ id: "crew-1", status: "in_progress", is_group_job: true, helper_id: null, date_needed: TODAY, start_time: null,
       payment_status: "escrow", title: "Move a couch", customer_id: "me", ...over }) as unknown as Job;

  it("JOB-502: a crew with one member done and not confirmed lands in needs_you, and the card says so", () => {
    expect(postedActivityBucket(crew({ crew_poster_move_due: true }))).toBe("needs_you");
    expect(postedActivityBucket(crew())).toBe("waiting");
    expect(derivePosterWait(crew({ crew_poster_move_due: true }))).toBe("crew_confirm");
    expect(derivePosterWait(crew())).toBe("crew_underway");
    const line = posterStatusLine(crew({ crew_poster_move_due: true }));
    expect(line.detail).toBe("A crew member needs your OK");
    expect(line.tone).toBe("you");
  });

  it("JOB-502: the posted list attaches the server's crew_poster_move_due to exactly those crews", async () => {
    coresPayload.current = {
      posted_jobs: [
        { id: "crew-1", status: "in_progress", is_group_job: true, customer_id: "me", created_at: "2026-12-01T00:00:00Z" },
        { id: "crew-2", status: "in_progress", is_group_job: true, customer_id: "me", created_at: "2026-11-30T00:00:00Z" },
      ],
      poster_applications: [], offer_targets: [], open_continue_days: [], active_continue_days: [],
      crew_poster_move_due: ["crew-1"],
    };
    const { postedJobs } = await fetchPostedActivity("me");
    const due = Object.fromEntries(postedJobs.map((j) => [j.id, (j as { crew_poster_move_due?: boolean }).crew_poster_move_due ?? false]));
    expect(due).toEqual({ "crew-1": true, "crew-2": false });
    // An older database (no key) leaves every crew as it was.
    coresPayload.current = { ...coresPayload.current, crew_poster_move_due: undefined };
    const older = await fetchPostedActivity("me");
    expect(older.postedJobs.every((j) => !(j as { crew_poster_move_due?: boolean }).crew_poster_move_due)).toBe(true);
    expect(older.postedJobs).toHaveLength(2);
  });
});
