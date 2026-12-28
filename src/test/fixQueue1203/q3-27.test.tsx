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
 *   JOB-457            An open Helpr Guarantee request reaches Needs You, the card's line (with its answer-by) and
 *                      Home's to-dos on both sides (get_my_activity_cores' poster_/helpr_guarantee_claims; PGlite proof
 *                      src/test/pglite/activityCoresGuaranteeClaims.pglite.mjs).
 *
 * @mutate src/lib/browseSearch.ts | job.location ?? "", job.parish ?? ""]; | ];
 * @mutate src/lib/browseSearch.ts | ["title", "description", "location", "parish"] | ["title", "description"]
 * @mutate supabase/migrations/20261228061304_saved_searches_match_every_word.sql | NEW.category::text, public.mask_job_location(NEW.location), NEW.parish) | NEW.category::text, NULL, NEW.parish)
 * @mutate supabase/migrations/20261228061304_saved_searches_match_every_word.sql | j.category::text, public.mask_job_location(j.location), j.parish) | j.category::text, NULL, NULL)
 * @mutate src/hooks/useDashboardJobsCount.ts | query = query.or(searchOr); | query = query.or(`title.ilike.${searchQuery}`);
 * @mutate src/components/postjob/BudgetSection.tsx | <BudgetUnitLine budget={budgetNum} isRecurring={isRecurring} | <BudgetUnitLine budget={budgetNum} isRecurring={false}
 * @mutate src/components/postjob/BudgetUnitLine.tsx | t(taxed ? "postJob.f.unitVisitsPaidEachTax" : "postJob.f.unitVisitsPaidEach", { | t("postJob.f.unitVisits", {
 * @mutate src/pages/post-job/FormStep.tsx | question={t(budgetQuestionKey(form.isRecurring, form.isGroupJob))} | question={t("postJob.priceQ")}
 * @mutate src/pages/posts/SeriesStrip.tsx | <span className="min-w-0 break-words" data-series-next> | <span className="truncate" data-series-next>
 * @mutate src/components/quotes/PostJobQuoteChoice.tsx | unavailable: true, | unavailable: false,
 * @mutate src/components/job-card/activityFilters.ts | if (j.is_group_job) return !!j.crew_poster_move_due; | if (j.is_group_job) return false;
 * @mutate src/hooks/useActivityData.ts | return withGuaranteeClaim(crewMoveDue.has(j.id) ? Object.assign(row, { crew_poster_move_due: true }) : row, posterClaims); | return withGuaranteeClaim(row, posterClaims);
 * @mutate src/components/job-card/jobStatusLine.ts | .crew_poster_move_due) return "crew_confirm"; | .crew_poster_move_due) return "crew_underway";
 * @mutate src/components/job-card/activityFilters.ts | if (jobStatus === "completed" && guaranteeHelprMove(app.job)) return "needs_you"; | if (false) return "needs_you";
 * @mutate src/components/job-card/activityFilters.ts | if (j.status === "completed" && guaranteePosterMove(j, now.getTime())) return "needs_you"; | if (false) return "needs_you";
 * @mutate src/hooks/useActivityData.ts | const helprClaims = guaranteeClaimMap(cores?.helpr_guarantee_claims); | const helprClaims = guaranteeClaimMap(undefined);
 * @mutate src/pages/home/homeDashboard/needsYouTodos.ts |   if (GUARANTEE_LINES.has(line.id)) return line.detail; | 
 * @mutate src/components/guarantee/HelprGuaranteePanel.tsx |         void qc.invalidateQueries({ queryKey: queryKeys.activity.all }); | 
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { EnrichedJob } from "@/components/dashboard/types";
import type { MapJob } from "@/components/browseMap/config";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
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
vi.mock("@/lib/activityCoreContinueDays", () => ({ keepActiveContinueDays: () => {}, activeContinueDayByJob: () => new Map() }));

const { useDashboardFilters } = await import("@/hooks/useDashboardFilters");
const { useDashboardJobsCount } = await import("@/hooks/useDashboardJobsCount");
const { buildMapJobFilter } = await import("@/components/browseMap/mapFilter");
const { browseSearchMatches } = await import("@/lib/browseSearch");
const { jobSearchOr } = await import("@/pages/search/searchQuery");
const { BudgetSection } = await import("@/components/postjob/BudgetSection");
const { budgetQuestionKey } = await import("@/components/postjob/BudgetUnitLine");
const { SeriesStrip } = await import("@/pages/posts/SeriesStrip");
const { PriceModeChoice } = await import("@/components/quotes/PostJobQuoteChoice");
const { postedActivityBucket, appliedActivityBucket } = await import("@/components/job-card/activityFilters");
const { derivePosterWait, posterStatusLine, helperStatusLine } = await import("@/components/job-card/jobStatusLine");
const { fetchPostedActivity, fetchAppliedActivity } = await import("@/hooks/useActivityData");
const { deriveNeedsYouTodos } = await import("@/pages/home/homeDashboard/needsYouTodos");
const { HelprGuaranteePanel } = await import("@/components/guarantee/HelprGuaranteePanel");
const { queryKeys } = await import("@/lib/queryKeys");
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
    expect(jobSearchOr("houma")).toMatch(/,location\.imatch\."h[^,]*m[^,]*",parish\.imatch\."h[^,]*m/);
    renderHook(() => useDashboardJobsCount({ userId: undefined, selectedCategory: null, searchQuery: "houma", minBudget: "", maxBudget: "",
      urgentOnly: false, boostedOnly: false, expiresWithin: "", earlyAccessTier: null, appliedJobIds: [], blockedUserIds: [], dismissedJobIds: [],
      savedOnlyJobIds: null }), { wrapper });
    await waitFor(() => expect(orCalls.some((s) => s.includes("title.imatch"))).toBe(true));
    expect(orCalls.find((s) => s.includes("title.imatch"))).toBe(jobSearchOr("houma"));
    expect(src("src/pages/search/SearchPage.tsx")).toMatch(/\.or\(jobSearchOr\(q\) \?\? "id\.is\.null"\)/);
  });

  it("JOB-002: a saved search alerts on and counts the town and parish, read from the masked 'City, State', never the street", () => {
    const defs = effectiveDefs(join(ROOT, "supabase/migrations"));
    const cases = [["notify_saved_searches_on_new_job", "NEW"], ["saved_search_new_counts", "j"]] as const;
    for (const [fn, row] of cases) {
      const def = defs.get(fn);
      expect(def, fn).toBeDefined();
      const body = blankSqlComments(def?.stmt ?? "");
      // JFI-07: one word rule for both. The town goes in masked, and the raw street address never does.
      const call = /public\.job_search_hits\([\s\S]*?parish\)/.exec(body)?.[0] ?? "";
      for (const kept of [`${row}.title`, `${row}.description`, `public.mask_job_location(${row}.location)`, `${row}.parish`]) expect(call, fn).toContain(kept);
      expect(call.replace(`public.mask_job_location(${row}.location)`, ""), fn).not.toContain(`${row}.location`);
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
      .toBe("8 visits × $40 = $320 in labor. You pay one visit at a time, not all at once.");
    // MOQ-13: the poster pays no fee on top; sales tax is the one thing added, and only on work that carries it.
    repeats.rerender(<BudgetSection {...budgetProps} budget="40" isRecurring visitCount={8} taxed />);
    expect(repeats.container.querySelector("[data-budget-unit]")?.textContent)
      .toBe("8 visits × $40 = $320 in labor, plus sales tax. You pay one visit at a time, not all at once.");
    // Not "charged a few days before it": the first visit is paid at posting or hire, and a visit of $300 or more is
    // paid by tapping Pay (SERIES_LATER_VISITS_PAID_BY_HAND). One at a time is true of every visit.
    expect(es["postJob.f.unitVisitsPaidEach"]).toBe("{n} visitas × ${price} = ${total} de mano de obra. Paga una visita a la vez, no todo junto.");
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
    expect(form).toContain("isRecurring={form.isRecurring} urgentFee=");
    expect(src("src/pages/post-job/SubmitLabel.tsx")).toMatch(/isRecurring \? ` \$\{t\("postJob\.ctaPerVisit"\)\}` : ""/);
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

describe("Q3-27 JOB-457: a Helpr Guarantee request is somebody's move, on the card and on Home", () => {
  const HOUR = 3_600_000;
  const at = (h: number) => new Date(Date.now() + h * HOUR).toISOString();
  const done = (claim: Record<string, unknown> | null, over: Record<string, unknown> = {}) =>
    ({ id: "job-g", status: "completed", payment_status: "payout_pending", is_group_job: false, helper_id: "helpr-1",
       customer_id: "me", title: "Pressure wash the porch", date_needed: jobLocalDateISO(-1), start_time: null,
       helper_completed_at: at(-30), poster_completed_at: at(-29), open_guarantee: claim, ...over }) as unknown as Job;
  const claim = (status: string, over: Record<string, unknown> = {}) =>
    ({ job_id: "job-g", status, helpr_answer_by: at(20), poster_answer_by: null, fix_date: null, ...over });
  const app = (job: Job) =>
    ({ id: "app-g", job_id: job.id, helper_id: "helpr-1", status: "accepted", posterName: "Pierre B.", job }) as unknown as AppliedApp;

  it("JOB-457: the activity buckets, a claim in each status, on both sides", () => {
    const cases: [string, Record<string, unknown> | null, "needs_you" | "done", "needs_you" | "done"][] = [
      // [what, claim, poster's bucket, Helpr's bucket]
      ["no request", null, "done", "done"],
      ["awaiting the Helpr's answer", claim("awaiting_helpr"), "done", "needs_you"],
      ["the Helpr's answer window has passed", claim("awaiting_helpr", { helpr_answer_by: at(-1) }), "done", "done"],
      ["fix scheduled", claim("fix_scheduled", { fix_date: jobLocalDateISO(1) }), "done", "needs_you"],
      ["the Helpr says it's fixed", claim("fixed", { poster_answer_by: at(30), fix_date: jobLocalDateISO(0) }), "needs_you", "done"],
      ["the poster's window has passed", claim("fixed", { poster_answer_by: at(-1) }), "done", "done"],
    ];
    for (const [what, c, poster, helpr] of cases) {
      expect(postedActivityBucket(done(c)), `poster: ${what}`).toBe(poster);
      expect(appliedActivityBucket(app(done(c))), `Helpr: ${what}`).toBe(helpr);
    }
  });

  it("JOB-457: the card's line names the step and its answer-by, never 'Done · payout pending'", () => {
    const answer = helperStatusLine(app(done(claim("awaiting_helpr"))));
    expect(answer.id).toBe("guarantee_answer");
    expect(answer.detail).toMatch(/^Needs a fix · answer by \w{3} \d{1,2}:\d{2} (AM|PM)$/);
    expect(answer.eyebrow).toBe("Needs You");
    expect(answer.tone).toBe("you");
    const fix = helperStatusLine(app(done(claim("fix_scheduled", { fix_date: "2026-12-11" }))));
    expect(fix.id).toBe("guarantee_fix");
    expect(fix.detail).toBe("Fix it on Fri, Dec 11 · then Mark fixed");
    const check = posterStatusLine(done(claim("fixed", { poster_answer_by: at(30) })), 0, new Date(), undefined, false, "Hallie Hart");
    expect(check.id).toBe("guarantee_check");
    expect(check.detail).toMatch(/^Hallie says it's fixed · tell us by \w{3} \d{1,2}:\d{2} (AM|PM)$/);
    expect(check.detailSaysWhen).toBe(true);
    expect(posterStatusLine(done(claim("fixed", { poster_answer_by: at(30) }))).detail).toMatch(/^Check the fix · tell us by /);
    // Without an open request the line is the done line it always was.
    expect(helperStatusLine(app(done(null))).detail).toBe("Done · payout pending");
    // Every new line has its Spanish.
    for (const k of ["cl.p.guarantee_check", "cl.h.guarantee_answer", "cl.h.guarantee_fix", "cl.gu.checkBy", "cl.gu.checkByName", "cl.gu.answerBy", "cl.gu.fixOn", "todo.guaranteeAnswer", "todo.guaranteeCheck"] as const) {
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
    }
  });

  it("JOB-457: Home's to-dos carry both sides, in the card's words, opening the Guarantee panel", () => {
    const base = { pendingApplicantCounts: {}, shopOrders: [], backout: new Map() };
    const posterTodos = deriveNeedsYouTodos({ ...base, postedJobs: [done(claim("fixed", { poster_answer_by: at(30) }))], appliedApps: [] });
    expect(posterTodos).toHaveLength(1);
    expect(posterTodos[0].title).toMatch(/^Check the fix · tell us by /);
    expect(posterTodos[0].to).toBe("/jobs/job-g#guarantee");
    expect(posterTodos[0].action).toBe("Check the fix");
    const helprTodos = deriveNeedsYouTodos({ ...base, postedJobs: [], appliedApps: [app(done(claim("awaiting_helpr")))] });
    expect(helprTodos).toHaveLength(1);
    expect(helprTodos[0].title).toMatch(/^Needs a fix · answer by /);
    expect(helprTodos[0].to).toBe("/jobs/job-g#guarantee");
    expect(helprTodos[0].action).toBe("Answer");
    // No request: no to-do (a plain done job is not a to-do).
    expect(deriveNeedsYouTodos({ ...base, postedJobs: [done(null)], appliedApps: [app(done(null))] })).toEqual([]);
  });

  it("JOB-457: the lists lay the server's open requests on their jobs (absent key = as before)", async () => {
    coresPayload.current = {
      posted_jobs: [
        { id: "job-g", status: "completed", customer_id: "me", created_at: "2026-12-01T00:00:00Z" },
        { id: "job-h", status: "completed", customer_id: "me", created_at: "2026-11-30T00:00:00Z" },
      ],
      poster_applications: [], offer_targets: [], open_continue_days: [], active_continue_days: [],
      poster_guarantee_claims: [{ job_id: "job-g", status: "fixed", helpr_answer_by: at(-20), poster_answer_by: at(30), fix_date: "2026-12-08" },
        { job_id: "job-h", status: "closed", helpr_answer_by: at(-20), poster_answer_by: null, fix_date: null }],
    };
    const { postedJobs } = await fetchPostedActivity("me");
    const claims = Object.fromEntries(postedJobs.map((j) => [j.id, (j as { open_guarantee?: { status: string } }).open_guarantee?.status ?? null]));
    expect(claims).toEqual({ "job-g": "fixed", "job-h": null });
    coresPayload.current = { ...coresPayload.current, poster_guarantee_claims: undefined };
    const older = await fetchPostedActivity("me");
    expect(older.postedJobs.every((j) => !(j as { open_guarantee?: unknown }).open_guarantee)).toBe(true);

    coresPayload.current = {
      my_applications: [{ id: "app-g", job_id: "job-g", helper_id: "me", status: "accepted", created_at: "2026-12-01T00:00:00Z" }],
      application_jobs: [{ id: "job-g", status: "completed", customer_id: "poster-1", helper_id: "me", created_at: "2026-12-01T00:00:00Z" }],
      direct_offers: [], violations: [], reviews: [], open_continue_days: [], active_continue_days: [],
      helpr_guarantee_claims: [{ job_id: "job-g", status: "awaiting_helpr", helpr_answer_by: at(20), poster_answer_by: null, fix_date: null }],
    };
    const { appliedApps } = await fetchAppliedActivity("me");
    expect((appliedApps[0]?.job as { open_guarantee?: { status: string } } | null)?.open_guarantee?.status).toBe("awaiting_helpr");
  });

  it("JOB-457: the newest get_my_activity_cores carries both keys, scoped to me", () => {
    const fn = blankSqlComments(effectiveDefs(join(ROOT, "supabase/migrations")).get("get_my_activity_cores")!.stmt);
    expect(fn).toMatch(/'poster_guarantee_claims'[\s\S]*WHERE g\.poster_id = v_uid AND j\.customer_id = v_uid/);
    expect(fn).toMatch(/'helpr_guarantee_claims'[\s\S]*WHERE g\.helper_id = v_uid AND g\.status IN \('awaiting_helpr', 'fix_scheduled', 'fixed'\)/);
    expect(fn).toMatch(/OR j\.id IN \(SELECT g\.job_id FROM public\.job_guarantee_claims g WHERE g\.poster_id = v_uid AND g\.status = 'fixed'\)/);
  });
  it("JOB-457: the one who taps a Guarantee button sees Needs You, the card and Home refresh at once (no realtime wakes them)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(["guarantee", "job-g"], { id: "claim-g", job_id: "job-g", status: "fix_scheduled", fix_date: "2026-12-11",
      helpr_answer_by: at(-1), poster_answer_by: null, note: "Streaks left", photo_paths: [], close_reason: null });
    const invalidate = vi.spyOn(qc, "invalidateQueries").mockResolvedValue(undefined);
    const job = { id: "job-g", customer_id: "poster-1", helper_id: "me", status: "completed", is_group_job: false } as unknown as Parameters<typeof HelprGuaranteePanel>[0]["job"];
    render(<QueryClientProvider client={qc}><MemoryRouter><HelprGuaranteePanel job={job} userId="me" side="helpr" /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Mark fixed" }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.activity.all }));
    expect(queryKeys.activity.all).toEqual(["activity"]);
    // Home's badge read sits outside ["activity"]: it is refreshed too.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["needs-you"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["guarantee", "job-g"] });
  });
});
