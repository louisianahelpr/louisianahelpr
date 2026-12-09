// Fix queue 12-03, Q4-36: Jobs Browse filters, crew jobs and repeating jobs.
//
// One test per finding, each named with its id. The SQL halves are proved in PGlite (3x, and red on the previous
// definitions with NEW_MIGRATION=skip): JOB-014 src/test/pglite/q436GuestsGetNoJobPhotos.pglite.mjs (view and ranked RPC), JOB-009
// src/test/pglite/q436SavedSearchOrigin.pglite.mjs. Here they read the NEWEST definitions.
//
// @mutate src/components/dashboard/browseTasksToolbar/BrowseTasksActions.tsx |       type="button"\n      variant="ghost"\n      size="iconCompact"\n      onClick={() => { filters.setFiltersOpen | variant="ghost"\n      size="iconCompact"\n      onClick={() => { filters.setFiltersOpen
// @mutate src/components/sections/SectionSearchBar.tsx | onSubmit={(e) => { e.preventDefault(); inputRef.current?.blur(); }} | onSubmit={(e) => e.preventDefault()}
// @mutate src/components/dashboard/JobsEndCard.tsx |       footnote={userId ? <OwnOpenJobsNote userId={userId} /> : undefined} |
// @mutate src/components/dashboard/JobsEndCard.tsx |       footnote={userId ? <OwnOpenJobsNote userId={userId} /> : undefined} |       footnote={<OwnOpenJobsNote userId={userId} />}
// @mutate src/components/sections/BrowseEndCard.tsx | text-muted-foreground empty:hidden"> | text-muted-foreground">
// @mutate src/pages/home/useDashboardSideQueries.ts |     if (!feedComplete \|\| allJobs.length === 0 | if (allJobs.length === 0
// @mutate src/hooks/useDrivingTime.ts |       precise && originLat != null |       originLat != null
// @mutate src/hooks/useDrivingTime.ts |       !precise \|\|\n      mapKitStatus !== "ready" \|\| |       mapKitStatus !== "ready" \|\|
// @mutate src/components/dashboard/JobActiveFilters.tsx |   if (filters) pills.push(...jobFilterPills(filters)); |
// @mutate src/components/dashboard/JobActiveFilters.tsx |       {filters && pills.length >= 2 && ( |       {false && (
// @mutate src/components/dashboard/JobActiveFilters.tsx |   if (f.expiresWithin) { |   if (false) {
// @mutate src/components/dashboard/JobFilters.tsx |           {approximate\n            ? | {false\n            ?
// @mutate src/components/dashboard/JobsSaveSearchRow.tsx |   if (!on \|\| !user) return noLocation; |   if (!on \|\| !user) return null;
// @mutate src/hooks/useDashboardFilters.ts |   const userLoc = useUserLocation(nearbyMiles !== null, "location", locationAttempt); |   const userLoc = useUserLocation(nearbyMiles !== null, "location", 0);
// @mutate src/components/dashboard/JobsSaveSearchRow.tsx | loc.status === "ready" && loc.source === "device" ? | loc.status === "ready" ?
// @mutate src/components/dashboard/JobCard.tsx | <span className="shrink-0 flex items-center gap-1" data-job-repeats=""> | <span className="shrink-0 hidden [@media(min-width:400px)]:flex items-center gap-1" data-job-repeats="">
// @mutate src/components/dashboard/JobCard.tsx | perVisit={!!job.is_recurring} | perVisit={false}
// @mutate src/components/dashboard/jobDetailDialog/JobDetailTitleRow.tsx |   if (!job.is_recurring) return null; |   return null;
// @mutate src/components/dashboard/jobDetailDialog/JobStatTiles.tsx |                 sub: wordInLang("jh.crew.split", "Pay is split"), |                 sub: null,
// @mutate src/lib/guestJobsQuery.ts |  customer_id, status, |  customer_id, photos, status,
// @mutate src/lib/guestJobsQuery.ts |   return lastPage.rowsRead >= GUEST_JOBS_LIMIT ? allPages.length : undefined; |   return undefined;
// @mutate src/pages/home/fetchGuestJobs.ts |   return { jobs, rowsRead: (rawJobs ?? []).length }; |   return { jobs, rowsRead: jobs.length };
// @mutate src/pages/home/useGuestJobPages.ts |     if (hasFilters && hasNextPage && !isFetchingNextPage) void fetchNextPage(); |
// @mutate src/pages/home/fetchGuestJobs.ts |       .range(from, from + GUEST_JOBS_LIMIT - 1), { browseView: true }), |       , { browseView: true }),
// @mutate src/pages/home/DashboardGuest.tsx |     queryKey: queryKeys.dashboard.guestJobPages(), |     queryKey: queryKeys.dashboard.guestJobs(),
// @mutate src/lib/queryKeys.ts |     guestJobPages: () => ["guestDashboardJobPages"] as const, |     guestJobPages: () => ["guestDashboardJobs"] as const,
// @mutate src/components/dashboard/filterSheet/payRange.ts | import { wordInLang } from "@/lib/i18n/inLang"; | import { wordInLang } from "@/lib/i18n/inLang"; import "@/lib/i18n/enJobsHelpr";
// @mutate src/components/sections/GuestListEnd.tsx |       {more && !card && ( |       {false && (
// @mutate src/pages/home/DashboardGuest.tsx | filters.filteredJobs.length === 0 && !(filters.hasFilters && hasNextPage) ? | filters.filteredJobs.length === 0 ?
// @mutate src/components/dashboard/SavedOnlyState.tsx | action={onShowAll ? | action={false ?
// @mutate supabase/migrations/20261208041401_saved_search_jobs_centroid_and_category_words.sql | COALESCE(s.origin_lng, p.longitude), v_job_lat, v_job_lng) <= s.radius_miles | COALESCE(s.origin_lng, p.longitude), NEW.latitude, NEW.longitude) <= s.radius_miles
// @mutate supabase/migrations/20261208041401_saved_search_jobs_centroid_and_category_words.sql | ('pressure_washing', 'Pressure washing'), ('other', 'Other')\n          ) AS cat | ('other', 'Other')\n          ) AS cat
// @mutate supabase/migrations/20261208051500_guests_get_no_job_photos_after_text_mask.sql |     CASE WHEN (SELECT auth.uid()) IS NULL THEN NULL::text[] ELSE photos END AS photos, |     photos,
// @mutate supabase/migrations/20261208051500_guests_get_no_job_photos_after_text_mask.sql |     CASE WHEN CURRENT_USER = 'anon'::name THEN NULL::text[] ELSE photos END AS photos, |     photos,
// @mutate supabase/migrations/20261208051500_guests_get_no_job_photos_after_text_mask.sql |     CASE WHEN customer_id = auth.uid() THEN description ELSE public.mask_guest_contact(description) END AS description, |     CASE WHEN CURRENT_USER = 'anon'::name THEN public.mask_guest_contact(description) ELSE description END AS description,
// @mutate supabase/migrations/20261208051500_guests_get_no_job_photos_after_text_mask.sql |     public.mask_guest_contact(special_requirements) AS special_requirements, created_at, |     CASE WHEN (SELECT auth.uid()) IS NULL THEN public.mask_guest_contact(special_requirements) ELSE special_requirements END AS special_requirements, created_at,
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { render, screen, renderHook, act, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { InfiniteQueryObserver, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resolve } from "node:path";
import { staticReach } from "../../../scripts/perf/bootReach.mjs";
import { queryKeys } from "@/lib/queryKeys";
import type { ReactNode } from "react";
import type { EnrichedJob } from "@/components/dashboard/types";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

const mapKitCalls: { enabled?: boolean }[] = [];
const mapKitState: { status: string } = { status: "idle" };
const locationAttempts: number[] = [];
const locState: { value: unknown } = { value: { status: "idle" } };

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: null }) }));
vi.mock("@/hooks/useMapKitJs", () => ({
  useMapKitJs: (o: { enabled?: boolean } = {}) => { mapKitCalls.push(o); return mapKitState.status; },
}));
vi.mock("@/hooks/useUserLocation", () => ({
  useUserLocation: (_enabled: boolean, _why?: string, attempt = 0) => { locationAttempts.push(attempt); return locState.value; },
  getCachedUserLocation: () => null,
}));
vi.mock("@/hooks/useDashboardJobsCount", () => ({ useDashboardJobsCount: () => ({ data: undefined, isLoading: false }) }));
vi.mock("@/components/dashboard/OwnOpenJobsNote", () => ({
  OwnOpenJobsNote: ({ userId }: { userId: string | null | undefined }) => <p data-testid="own-open-jobs-note">{`note for ${userId ?? "nobody"}`}</p>,
}));

import { SectionSearchBar } from "@/components/sections/SectionSearchBar";
import { BrowseFiltersButton } from "@/components/dashboard/browseTasksToolbar/BrowseTasksActions";
import { JobsEndCard } from "@/components/dashboard/JobsEndCard";
import { useDashboardSideQueries } from "@/pages/home/useDashboardSideQueries";
import { useDrivingTime } from "@/hooks/useDrivingTime";
import JobCard from "@/components/dashboard/JobCard";
import { JobActiveFilters, type JobPillFilters } from "@/components/dashboard/JobActiveFilters";
import { payRangeLabel } from "@/components/dashboard/filterSheet/payRange";
import { NearbyContent } from "@/components/dashboard/JobFilters";
import { JobsSaveSearchRow, savedSearchOrigin } from "@/components/dashboard/JobsSaveSearchRow";
import { useDashboardFilters } from "@/hooks/useDashboardFilters";
import { JobDetailTitleRow } from "@/components/dashboard/jobDetailDialog/JobDetailTitleRow";
import { JobStatTiles } from "@/components/dashboard/jobDetailDialog/JobStatTiles";
import { GUEST_JOBS_LIMIT, GUEST_JOBS_SELECT, guestJobsNextPage, type GuestJobsPage } from "@/lib/guestJobsQuery";
import { useGuestJobPages, useGuestPagingForFilters } from "@/pages/home/useGuestJobPages";
import { GuestListEnd } from "@/components/sections/GuestListEnd";
import { SavedOnlyState } from "@/components/dashboard/SavedOnlyState";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { JOB_CATEGORY_LABELS } from "@/lib/jobCategories";

const code = (p: string) => blankComments(readFileSync(p, "utf8"));

function job(tag: string, over: Partial<EnrichedJob> = {}): EnrichedJob {
  return {
    id: `id-${tag}`,
    title: `JOB ${tag}`,
    description: `Task ${tag} description, long enough to render.`,
    category: "cleaning",
    budget: 100,
    date_needed: jobLocalDateISO(5),
    location: "Lafayette, LA",
    parish: "Lafayette",
    latitude: 30.22,
    longitude: -92.02,
    customer_id: "poster-1",
    status: "open",
    created_at: new Date(Date.now() - 3_600_000).toISOString(),
    is_urgent: false,
    isBoosted: false,
    start_time: "flexible",
    expires_at: null,
    pricing_mode: "set_price",
    ...over,
  } as unknown as EnrichedJob;
}

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
}

beforeEach(() => {
  mapKitCalls.length = 0;
  mapKitState.status = "idle";
  locationAttempts.length = 0;
  locState.value = { status: "idle" };
  localStorage.clear();
});
afterEach(cleanup);

describe("Q4-36 Jobs Browse, crew and series", () => {
  it("JOB-024: Enter in the phone search never opens the Filters sheet; it only drops the keyboard", () => {
    const setFiltersOpen = vi.fn();
    const filters = { activeFilterCount: 0, searchQuery: "furniture", filtersOpen: false, setFiltersOpen, searchOpen: false, setSearchOpen: vi.fn() };
    render(wrap(
      <SectionSearchBar noun="jobs" home="/jobs" value="furniture" onChange={() => {}}
        filter={<BrowseFiltersButton filters={filters as never} filtersButtonRef={{ current: null }} />} />,
    ));
    const form = document.querySelector('form[role="search"]') as HTMLFormElement;
    expect(form).not.toBeNull();
    const buttons = Array.from(form.querySelectorAll("button"));
    expect(buttons.length).toBeGreaterThan(1); // the X and Filters
    // A button with no type is the form's default submit button: Enter "clicks" it.
    expect(buttons.filter((b) => b.type !== "button").map((b) => b.getAttribute("aria-label"))).toEqual([]);
    const input = form.querySelector("input") as HTMLInputElement;
    input.focus();
    expect(document.activeElement).toBe(input);
    fireEvent.submit(form);
    expect(setFiltersOpen).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(input);
  });

  it("JOB-018: the end of the Jobs list tells a poster their own open job is not in Browse", () => {
    // Signed in: the note is handed the member's id (it counts their open jobs itself).
    // The card's own alerts read is answered from the cache (fresh for its 60 s staleTime), so nothing goes to Supabase.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["jobs-end-alert-prefs", "u1"], null);
    const { container, unmount } = render(<QueryClientProvider client={qc}><MemoryRouter><JobsEndCard userId="u1" nearby={false} narrowed={false} onAlerts={async () => {}} /></MemoryRouter></QueryClientProvider>);
    expect(screen.getByTestId("own-open-jobs-note").textContent).toBe("note for u1");
    // A note that draws nothing (0 open jobs) must leave no spacer: its wrapper hides itself when empty.
    expect(screen.getByTestId("own-open-jobs-note").parentElement!.className).toContain("empty:hidden");
    expect(container.querySelector(".mt-2.text-ds-13")).not.toBeNull();
    unmount();
    // Signed out (guests, through GuestListEnd): no footnote at all, so no empty mt-2 wrapper under the card.
    const guest = render(wrap(<JobsEndCard userId={undefined} nearby={false} narrowed={false} onAlerts={async () => {}} />));
    expect(screen.queryByTestId("own-open-jobs-note")).toBeNull();
    expect(guest.container.querySelector(".mt-2.text-ds-13")).toBeNull();
  });

  it("JOB-004: a job dismissed on page 2 survives page 1 loading; the prune waits for the whole feed", () => {
    localStorage.setItem("helpr_dismissed_jobs", JSON.stringify(["id-page2", "id-gone"]));
    const page1 = [job("page1")];
    const { result, rerender } = renderHook(
      ({ complete, jobs }: { complete: boolean; jobs: EnrichedJob[] }) => useDashboardSideQueries({ userId: undefined, allJobs: jobs, feedComplete: complete }),
      { initialProps: { complete: false, jobs: page1 }, wrapper: ({ children }) => wrap(children) },
    );
    expect([...result.current.dismissedJobIds].sort()).toEqual(["id-gone", "id-page2"]);
    expect(JSON.parse(localStorage.getItem("helpr_dismissed_jobs") ?? "[]").sort()).toEqual(["id-gone", "id-page2"]);
    // Every page in: only the id no longer in the feed goes.
    rerender({ complete: true, jobs: [...page1, job("page2")] });
    expect([...result.current.dismissedJobIds]).toEqual(["id-page2"]);
    expect(JSON.parse(localStorage.getItem("helpr_dismissed_jobs") ?? "[]")).toEqual(["id-page2"]);
    expect(code("src/pages/home/Dashboard.tsx")).toContain("useDashboardSideQueries({ userId: user?.id, allJobs, feedComplete: !hasNextPage && !loading })");
  });

  it("JOB-022: 25 feed cards with a known location never turn on MapKit (no script, token or route lookups)", () => {
    render(wrap(
      <>
        {Array.from({ length: 25 }, (_, i) => (
          <JobCard key={i} job={job(`c${i}`, { latitude: 30.2 + i / 1000, longitude: -92.0 })} effectiveFee={10} currentUserId="viewer"
            showApply onApply={() => {}} onReport={() => {}} onSelect={() => {}} onToggleSave={() => {}} index={i}
            userLat={30.25} userLng={-92.05} />
        ))}
      </>,
    ));
    expect(mapKitCalls.length).toBeGreaterThanOrEqual(25);
    expect(mapKitCalls.filter((o) => o.enabled)).toEqual([]);
    // The job detail's Where tile keeps real routes: the default still asks for MapKit.
    mapKitCalls.length = 0;
    const { result } = renderHook(() => useDrivingTime(30.25, -92.05, 30.22, -92.02, 3));
    expect(mapKitCalls.some((o) => o.enabled === true)).toBe(true);
    expect(result.current).toBeGreaterThan(0);
  });

  it("JOB-022: once another screen has loaded MapKit, 25 feed cards still never ask Apple for a route", () => {
    mapKitState.status = "ready";
    const route = vi.fn();
    const Directions = vi.fn(function Directions(this: { route: typeof route }) { this.route = route; });
    const Coordinate = vi.fn(function Coordinate() {});
    const w = window as unknown as { mapkit?: unknown };
    const prev = w.mapkit;
    w.mapkit = { Directions, Coordinate };
    try {
      render(wrap(
        <>
          {Array.from({ length: 25 }, (_, i) => (
            <JobCard key={i} job={job(`r${i}`, { latitude: 30.3 + i / 1000, longitude: -92.1 })} effectiveFee={10} currentUserId="viewer"
              showApply onApply={() => {}} onReport={() => {}} onSelect={() => {}} onToggleSave={() => {}} index={i}
              userLat={30.35} userLng={-92.15} />
          ))}
        </>,
      ));
      expect(mapKitCalls.length).toBeGreaterThanOrEqual(25);
      expect(Directions).not.toHaveBeenCalled();
      expect(route).not.toHaveBeenCalled();
      cleanup();
      // Control: the job detail's Where tile (precise) does ask for a route with the same mock.
      renderHook(() => useDrivingTime(30.45, -92.25, 30.42, -92.22, 3));
      expect(route).toHaveBeenCalledTimes(1);
    } finally {
      w.mapkit = prev;
    }
  });

  const pillFilters = (over: Partial<JobPillFilters> = {}): JobPillFilters => ({
    minBudget: "50", setMinBudget: vi.fn(), maxBudget: "150", setMaxBudget: vi.fn(),
    nearbyMiles: 10, nearbyApplied: true, setLocationFilter: vi.fn(),
    jobWhen: "today", setJobWhen: vi.fn(),
    expiresWithin: "24h", setExpiresWithin: vi.fn(),
    urgentOnly: true, setUrgentOnly: vi.fn(), boostedOnly: true, setBoostedOnly: vi.fn(),
    matchAvailability: true, setMatchAvailability: vi.fn(),
    clearFilters: vi.fn(),
    ...over,
  });

  it("JOB-015: every active filter is its own removable pill, each clears only itself, and Clear all shows at 2+", () => {
    const f = pillFilters();
    const onClearSaved = vi.fn();
    render(<JobActiveFilters category="yard" onClearCategory={vi.fn()} savedOn onClearSaved={onClearSaved} filters={f} />);
    const keys = Array.from(document.querySelectorAll("[data-active-filter]")).map((el) => el.getAttribute("data-active-filter"));
    expect(keys).toEqual(["category", "price", "distance", "when", "closes", "urgent", "boosted", "hours", "saved", "clear-all"]);
    const label = (k: string) => (document.querySelector(`[data-active-filter="${k}"]`) as HTMLElement).textContent;
    expect(label("price")).toBe("$50 – $150");
    expect(label("distance")).toBe("Within 10 mi");
    expect(label("when")).toBe("Today");
    expect(label("hours")).toBe("During my hours");
    expect(label("closes")).toBe("Closes within 24 hours");
    fireEvent.click(screen.getByRole("button", { name: "Remove filter: Urgent jobs" }));
    expect(f.setUrgentOnly).toHaveBeenCalledWith(false);
    for (const other of [f.setBoostedOnly, f.setMatchAvailability, f.setJobWhen, f.setExpiresWithin, f.setLocationFilter, f.setMinBudget, f.clearFilters, onClearSaved]) {
      expect(other).not.toHaveBeenCalled();
    }
    // The "?exp=" window (only a saved or shared link sets it now) is a pill too, and clears only itself.
    fireEvent.click(screen.getByRole("button", { name: "Remove filter: Closes within 24 hours" }));
    expect(f.setExpiresWithin).toHaveBeenCalledWith("");
    expect(f.setJobWhen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Remove filter: \$50/ }));
    expect(f.setMinBudget).toHaveBeenCalledWith("");
    expect(f.setMaxBudget).toHaveBeenCalledWith("");
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(f.clearFilters).toHaveBeenCalledTimes(1);
    cleanup();
    // A radius that is not running (no position) is not a pill; one pill alone gets no Clear all.
    render(<JobActiveFilters category={null} onClearCategory={vi.fn()} filters={pillFilters({ minBudget: "", maxBudget: "", nearbyApplied: false, jobWhen: "", expiresWithin: "", boostedOnly: false, matchAvailability: false })} />);
    expect(Array.from(document.querySelectorAll("[data-active-filter]")).map((el) => el.getAttribute("data-active-filter"))).toEqual(["urgent"]);
    cleanup();
    // An unknown "?exp=" value still keeps only jobs with a closing date, so it still shows.
    render(<JobActiveFilters category={null} onClearCategory={vi.fn()} filters={pillFilters({ minBudget: "", maxBudget: "", nearbyApplied: false, jobWhen: "", expiresWithin: "2w", urgentOnly: false, boostedOnly: false, matchAvailability: false })} />);
    expect((document.querySelector('[data-active-filter="closes"]') as HTMLElement).textContent).toBe("Has a closing date");
    // Phone and desktop both pass the whole filter state.
    const dash = code("src/pages/home/Dashboard.tsx");
    expect(dash).toContain("category={filters.selectedCategory} onClearCategory={() => filters.setSelectedCategory(null)} filters={filters} />");
    expect(dash).toContain("filters={filters} savedOn={savedOnly} onClearSaved={toggleSavedOnly} />");
  });

  it("JOB-019: the distance line never says 'of you' for a parish-centre position; no position = a line and Try again", () => {
    render(<NearbyContent locationFilter="nearby:5" setLocationFilter={vi.fn()} status="ready" approximate />);
    expect(screen.getByText("Measured from the middle of your parish. Allow location for an exact distance.")).toBeTruthy();
    expect(screen.queryByText(/(mi|miles) of you/)).toBeNull();
    cleanup();
    render(<NearbyContent locationFilter="nearby:10" setLocationFilter={vi.fn()} status="ready" />);
    expect(screen.getByText("Showing jobs within 10 mi of you")).toBeTruthy();
    cleanup();
    const retryLocation = vi.fn();
    const filters = { nearbyUnavailable: true, nearbyMiles: 10, userLoc: { status: "error", message: "denied" }, retryLocation, searchQuery: "", selectedCategory: null, minBudget: "", maxBudget: "" };
    render(wrap(<JobsSaveSearchRow filters={filters as never} user={{ id: "u1" } as never} place="toolbar" />));
    expect(screen.getByText("We can't see your location, so this list shows every distance.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retryLocation).toHaveBeenCalledTimes(1);
  });

  it("JOB-019: Try again asks the device for the position again", () => {
    locState.value = { status: "error", message: "denied" };
    const { result } = renderHook(() => useDashboardFilters({ allJobs: [], profile: null, helperAvailability: [], effectiveFee: 10 }), { wrapper: ({ children }) => wrap(children) });
    act(() => result.current.setLocationFilter("nearby:10"));
    expect(result.current.nearbyUnavailable).toBe(true);
    const before = Math.max(...locationAttempts);
    act(() => result.current.retryLocation());
    expect(Math.max(...locationAttempts)).toBe(before + 1);
  });

  it("JOB-009: both Jobs save paths send where the search was made; the SQL measures from it to the job's point and matches category words", () => {
    const ready = (source: string) => ({ status: "ready", lat: 30.2241, lng: -92.0198, source, approximate: source !== "device" });
    expect(savedSearchOrigin({ nearbyApplied: true, userLoc: ready("device") as never })).toEqual({ lat: 30.2241, lng: -92.0198 });
    expect(savedSearchOrigin({ nearbyApplied: true, userLoc: ready("parish") as never })).toBeNull();
    expect(savedSearchOrigin({ nearbyApplied: false, userLoc: ready("device") as never })).toBeNull();
    expect(code("src/components/dashboard/JobsSaveSearchRow.tsx")).toContain("...withOrigin(savedSearchOrigin(filters)),");
    expect(code("src/components/dashboard/BrowseTasksToolbar.tsx")).toContain("origin: savedSearchOrigin(filters),");
    expect(code("src/components/SavedSearches.tsx")).toMatch(/origin_lat: Math\.round\(currentFilters\.origin\.lat \* 100\) \/ 100/);
    const defs = effectiveDefs("supabase/migrations");
    for (const fn of ["notify_saved_searches_on_new_job", "saved_search_new_counts"]) {
      const d = defs.get(fn)!;
      expect(d.file).toBe("20261208041401_saved_search_jobs_centroid_and_category_words.sql");
      const sql = blankSqlComments(d.stmt);
      const jobs = fn === "saved_search_new_counts" ? sql.slice(sql.indexOf("WHEN 'jobs'"), sql.indexOf("WHEN 'declutter'")) : sql;
      // Review (a): from the search's origin to the job's point (its address, else its ZIP or parish centroid).
      expect(jobs).toMatch(/miles_between\(COALESCE\(s\.origin_lat, p\.latitude\), COALESCE\(s\.origin_lng, p\.longitude\), (v_job_lat, v_job_lng|pt\.lat, pt\.lng)\) <= s\.radius_miles/);
      expect(jobs).not.toMatch(/miles_between\(p\.latitude, p\.longitude/);
      expect(jobs).toMatch(/FROM public\.job_area_centroid\((NEW\.id|j\.id)\) c/);
      // Review (b): the query also matches the category's shown name, with the app's own label table.
      const values = jobs.slice(jobs.indexOf("(VALUES"), jobs.indexOf(") AS cat(value, label)"));
      const pairs = Object.fromEntries([...values.matchAll(/\('([a-z_]+)', '([^']+)'\)/g)].map((m) => [m[1], m[2]]));
      expect(Object.keys(pairs).length).toBeGreaterThan(20);
      expect(pairs).toEqual(JOB_CATEGORY_LABELS);
      expect(jobs).toMatch(/WHERE cat\.value = (NEW|j)\.category::text AND strpos\(lower\(cat\.label\), lower\(btrim\(s\.query\)\)\) > 0/);
    }
    // The centroid helper is get_open_jobs_for_map's point (ZIP, else parish middle) and is server-only.
    const centroid = defs.get("job_area_centroid")!;
    expect(centroid.file).toBe("20261208041401_saved_search_jobs_centroid_and_category_words.sql");
    const csql = blankSqlComments(centroid.stmt);
    expect(csql).toContain("WHERE z.zip_code = left(regexp_replace(j.zip_code, '\\D', '', 'g'), 5)");
    expect(csql).toContain("WHERE lower(z.parish) = lower(btrim(regexp_replace(j.parish, '\\s+Parish\\s*$', '', 'i')))");
    const mig = blankSqlComments(readFileSync(`supabase/migrations/${centroid.file}`, "utf8"));
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.job_area_centroid(uuid) FROM PUBLIC, anon, authenticated;");
    expect(mig).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.job_area_centroid\(uuid\) TO [^;]*\b(anon|authenticated)\b/);
  });

  it("JOB-014: a guest gets no job photos or scope video (view, guest select, boot prefetch); the card shows the category picture", () => {
    expect(GUEST_JOBS_SELECT).not.toMatch(/\bphotos\b|scope_video_url/);
    expect(code("src/boot/guestJobsPrefetch.ts")).not.toMatch(/\bphotos\b|scope_video_url/);
    const file = "supabase/migrations/20261208051500_guests_get_no_job_photos_after_text_mask.sql";
    const sql = blankSqlComments(readFileSync(file, "utf8"));
    expect(sql).toContain("CASE WHEN CURRENT_USER = 'anon'::name THEN NULL::text[] ELSE photos END AS photos,");
    expect(sql).toContain("CASE WHEN CURRENT_USER = 'anon'::name THEN NULL::text ELSE scope_video_url END AS scope_video_url,");
    // It is the newest definition of the view.
    const newest = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()
      .filter((f) => /CREATE\s+OR\s+REPLACE\s+VIEW\s+public\.open_jobs_browse\b/i.test(blankSqlComments(readFileSync(`supabase/migrations/${f}`, "utf8")))).pop();
    expect(newest).toBe("20261208051500_guests_get_no_job_photos_after_text_mask.sql");
    // Restated from JOB-154 (20261208035957), so its text masking survives: only the poster reads their own words.
    const viewSql = sql.slice(sql.indexOf("CREATE OR REPLACE VIEW public.open_jobs_browse"), sql.indexOf("CREATE OR REPLACE FUNCTION public.get_ranked_open_jobs"));
    for (const col of ["title", "description", "special_requirements", "materials_note"]) {
      expect(viewSql).toContain(`CASE WHEN customer_id = auth.uid() THEN ${col} ELSE public.mask_guest_contact(${col}) END AS ${col},`);
    }
    expect(viewSql).not.toMatch(/CURRENT_USER = 'anon'::name THEN public\.mask_guest_contact/);
    // The anon-granted ranked RPC is masked the same way (proved in the same PGlite file), in its newest definition.
    const ranked = effectiveDefs("supabase/migrations").get("get_ranked_open_jobs")!;
    expect(ranked.file).toBe("20261208051500_guests_get_no_job_photos_after_text_mask.sql");
    const rankedOut = blankSqlComments(ranked.stmt);
    expect(rankedOut).toContain("CASE WHEN (SELECT auth.uid()) IS NULL THEN NULL::text[] ELSE photos END AS photos,");
    expect(rankedOut).not.toMatch(/estimated_hours, photos,/);
    // JOB-154 kept: the ranked feed never lists the caller's own jobs, so its text is masked for every caller.
    expect(rankedOut).toContain("SELECT id, public.mask_guest_contact(title) AS title,");
    expect(rankedOut).toContain("public.mask_guest_contact(description) AS description,");
    expect(rankedOut).toContain("public.mask_guest_contact(special_requirements) AS special_requirements, created_at,");
    expect(rankedOut).not.toMatch(/auth\.uid\(\)\) IS NULL THEN public\.mask_guest_contact/);
    render(wrap(
      <JobCard job={job("g", { photos: undefined })} variant="guest" effectiveFee={12} currentUserId={undefined} showApply onApply={() => {}}
        onReport={() => {}} onSelect={() => {}} onToggleSave={() => {}} index={0} />,
    ));
    expect(document.querySelector("img[src*='job-photos']")).toBeNull();
  });

  it("JOB-518: on a phone the feed row keeps the repeat icon, the price says /visit, and the job sheet says 'for each visit'", () => {
    const series = job("s", { is_recurring: true, recurrence_days: [1], recurrence_weeks: 4, recurrence_interval: "weekly" } as Partial<EnrichedJob>);
    render(wrap(
      <JobCard job={series} effectiveFee={10} currentUserId="viewer" showApply onApply={() => {}} onReport={() => {}} onSelect={() => {}} onToggleSave={() => {}} index={0} />,
    ));
    const chip = document.querySelector("[data-job-repeats]") as HTMLElement;
    expect(chip).not.toBeNull();
    expect(chip.className.split(/\s+/)).not.toContain("hidden");
    expect(chip.querySelector("svg")).not.toBeNull();
    expect(chip.textContent).toMatch(/visits/);
    expect(document.querySelector("[data-per-visit]")?.textContent).toBe("/visit");
    cleanup();
    render(wrap(
      <JobCard job={job("one")} effectiveFee={10} currentUserId="viewer" showApply onApply={() => {}} onReport={() => {}} onSelect={() => {}} onToggleSave={() => {}} index={0} />,
    ));
    expect(document.querySelector("[data-per-visit]")).toBeNull();
    expect(document.querySelector("[data-job-repeats]")).toBeNull();
    cleanup();
    render(wrap(
      <JobDetailTitleRow hero={<h2>t</h2>} job={series} viewerUserId={null} descExpanded={false} setDescExpanded={() => {}} commissionPercent={10} helpers={1} />,
    ));
    expect(document.querySelector("[data-series-per-visit]")?.textContent).toMatch(/^for each visit · \d+ visits$/);
  });

  it("JOB-519: the crew tile says it is a crew, that the pay is split, and that each member checks in and is paid alone", () => {
    render(wrap(<JobStatTiles job={job("crew", { is_group_job: true, helpers_needed: 3 })} distMilesForDriving={null} drivingLabel={null} />));
    expect(screen.getByText("3 Helprs")).toBeTruthy();
    expect(screen.getByText("Pay is split")).toBeTruthy();
    expect(screen.getByText("Each of you checks in and is paid on your own.")).toBeTruthy();
    cleanup();
    render(wrap(<JobStatTiles job={job("solo")} distMilesForDriving={null} drivingLabel={null} />));
    expect(screen.queryByText("Pay is split")).toBeNull();
    expect(document.querySelector("[data-crew-note]")).toBeNull();
  });

  it("JOB-015 JOB-019 JOB-518 JOB-519: every new string is in English and Spanish, with no em dash", () => {
    const keys = ["jh.f.withinPill", "jh.f.approxArea", "jh.f.within", "jh.f.noLocationLine", "jh.f.tryAgain", "jh.crew.label", "jh.crew.split", "jh.crew.note", "jh.series.eachVisitN", "jh.series.eachVisit",
      "jh.f.closesWithin.24h", "jh.f.closesWithin.3d", "jh.f.closesWithin.7d", "jh.f.closesWithin.other"] as const;
    const en = enJobsHelpr as Record<string, string>;
    const es = esJobsHelpr as Record<string, string>;
    for (const k of keys) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(es[k]).not.toBe(en[k]);
      expect(en[k] + es[k]).not.toContain("—");
    }
  });
  it("JOB-013: the guest feed reads every page of open jobs, not just the newest 40", async () => {
    const full: GuestJobsPage<EnrichedJob> = { jobs: Array.from({ length: GUEST_JOBS_LIMIT - 1 }, (_, i) => job(`p0-${i}`)), rowsRead: GUEST_JOBS_LIMIT };
    // A full page (40 rows read, one dropped as expired) asks for the next; a short page ends the board.
    expect(guestJobsNextPage(full, [full])).toBe(1);
    const tail: GuestJobsPage<EnrichedJob> = { jobs: [job("p1-0"), job("p0-1")], rowsRead: 2 };
    expect(guestJobsNextPage(tail, [full, tail])).toBeUndefined();
    const { result } = renderHook(() => useGuestJobPages({ pages: [full, tail], pageParams: [0, 1] }));
    expect(result.current.baseJobs).toHaveLength(GUEST_JOBS_LIMIT); // 39 + 2, the job that moved pages listed once
    expect(result.current.lastRead).toBe(2);
    // While a search or filter is on, the rest of the board is read so the search runs over every job.
    const fetchNextPage = vi.fn();
    renderHook(() => useGuestPagingForFilters({ hasFilters: true, hasNextPage: true, isFetchingNextPage: false, fetchNextPage }));
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
    renderHook(() => useGuestPagingForFilters({ hasFilters: false, hasNextPage: true, isFetchingNextPage: false, fetchNextPage }));
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
    // The read itself pages, and DashboardGuest uses the paged query and its next-page rule.
    const fetchSrc = code("src/pages/home/fetchGuestJobs.ts");
    expect(fetchSrc).toMatch(/\.range\(from, from \+ GUEST_JOBS_LIMIT - 1\)/);
    expect(fetchSrc).toMatch(/const from = pageParam \* GUEST_JOBS_LIMIT;/);
    const page = code("src/pages/home/DashboardGuest.tsx");
    expect(page).toMatch(/useInfiniteQuery\(\{/);
    expect(page).toMatch(/getNextPageParam: guestJobsNextPage,/);
    expect(page).toMatch(/useGuestPagingForFilters\(/);
    // While a filter reads the rest of the board, "No jobs match" waits for the last page.
    expect(page).toMatch(/filters\.filteredJobs\.length === 0 && !\(filters\.hasFilters && hasNextPage\) \? \(\(\) => \{/);
    // Unfiltered, the list ends on "Show more jobs" while there is another page.
    const onMore = vi.fn();
    const filters = { filteredJobs: Array.from({ length: GUEST_JOBS_LIMIT }, (_, i) => ({ id: `j${i}` })), nearbyApplied: false, nearbyMiles: null, activeFilterCount: 0, hasFilters: false, setLocationFilter: vi.fn() } as never;
    render(wrap(<GuestListEnd filters={filters} readCount={GUEST_JOBS_LIMIT} links={false} more={{ onMore, loading: false }} />));
    fireEvent.click(await screen.findByRole("button", { name: "Show more jobs" }));
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it("JOB-013: a full page with an expired row still has a next page after the cache rebuilds it (persist restore, refetch)", async () => {
    // 40 rows read, one dropped as expired: 39 live jobs. Rebuilt as a plain object, as IndexedDB hydration and
    // TanStack's structural sharing (replaceEqualDeep) both do, it must still say a next page exists.
    const fresh: GuestJobsPage<EnrichedJob> = { jobs: Array.from({ length: GUEST_JOBS_LIMIT - 1 }, (_, i) => job(`r-${i}`)), rowsRead: GUEST_JOBS_LIMIT };
    const restored = JSON.parse(JSON.stringify(fresh)) as GuestJobsPage<EnrichedJob>;
    expect(restored).not.toBe(fresh);
    expect(restored.jobs).toHaveLength(GUEST_JOBS_LIMIT - 1);
    expect(guestJobsNextPage(restored, [restored])).toBe(1);
    const { result } = renderHook(() => useGuestJobPages({ pages: [restored], pageParams: [0] }));
    expect(result.current.lastRead).toBe(GUEST_JOBS_LIMIT);
    // Through a real QueryClient: data restored with setQueryData (what the persister does), then the observer.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = ["q436-restored-pages"];
    qc.setQueryData(key, JSON.parse(JSON.stringify({ pages: [fresh], pageParams: [0] })));
    const obs = new InfiniteQueryObserver(qc, { queryKey: key, queryFn: async () => fresh, initialPageParam: 0, getNextPageParam: guestJobsNextPage, enabled: false });
    expect(obs.getCurrentResult().hasNextPage).toBe(true);
    // The read keeps the server's row count, not the count left after the expiry filter.
    expect(code("src/pages/home/fetchGuestJobs.ts")).toMatch(/return \{ jobs, rowsRead: \(rawJobs \?\? \[\]\)\.length \};/);
    expect(code("src/lib/guestJobsQuery.ts")).not.toMatch(/WeakMap/);
  });

  it("JOB-013: a guest's saved copy of the old flat list never reaches the paged feed (its own key, nothing throws)", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // What a returning guest's IndexedDB holds from the old build: a plain array under ["guestDashboardJobs"].
    qc.setQueryData(queryKeys.dashboard.guestJobs(), [{ id: "j1" }]);
    const observe = (queryKey: readonly unknown[]) => new InfiniteQueryObserver(qc, {
      queryKey, queryFn: async () => ({ jobs: [], rowsRead: 0 }), initialPageParam: 0, getNextPageParam: guestJobsNextPage, enabled: false,
    }).getCurrentResult();
    // The hazard, so this test is not vacuous: the old key read as infinite data throws.
    expect(() => observe(queryKeys.dashboard.guestJobs())).toThrow(/length/);
    // The paged feed has its own key, so the old array is never read as pages.
    expect(queryKeys.dashboard.guestJobPages()).toEqual(["guestDashboardJobPages"]);
    expect(queryKeys.dashboard.guestJobPages()).not.toEqual(queryKeys.dashboard.guestJobs());
    expect(() => observe(queryKeys.dashboard.guestJobPages())).not.toThrow();
    expect(observe(queryKeys.dashboard.guestJobPages()).hasNextPage).toBe(false);
    const page = code("src/pages/home/DashboardGuest.tsx");
    expect(page).toMatch(/useInfiniteQuery\(\{\s*queryKey: queryKeys\.dashboard\.guestJobPages\(\),/);
    expect(page).not.toMatch(/queryKeys\.dashboard\.guestJobs\(\)/);
  });

  it("JOB-015: the price pill's words keep the English Jobs dictionary off Browse's first paint", () => {
    const root = process.cwd();
    for (const route of ["src/pages/home/Dashboard.tsx", "src/pages/home/DashboardGuest.tsx"]) {
      const reach = [...staticReach(root, [resolve(root, route)])].map((f) => f.slice(root.length + 1).replace(/\\/g, "/"));
      expect(reach, route).toContain("src/components/dashboard/filterSheet/payRange.ts");
      expect(reach, route).not.toContain("src/lib/i18n/enJobsHelpr.ts");
    }
    // Still "Any price" with nothing set, English and Spanish words both on file.
    render(<>{payRangeLabel("", "")}</>);
    expect(screen.getByText("Any price")).toBeTruthy();
    expect(esJobsHelpr["jh.f.anyPrice"]).toBe("Cualquier precio");
  });

  it("JOB-017: the saved-only empty page has a Show all jobs button that turns the switch off", () => {
    const onShowAll = vi.fn();
    render(wrap(<SavedOnlyState savedRead={{ failed: false, onRetry: () => undefined, retrying: false, total: 0 }} onShowAll={onShowAll} />));
    fireEvent.click(screen.getByRole("button", { name: "Show all jobs" }));
    expect(onShowAll).toHaveBeenCalledTimes(1);
    // Wired: Dashboard hands the feed clearSavedOnly, the feed hands it to the empty page.
    expect(code("src/pages/home/Dashboard.tsx")).toMatch(/onShowAllJobs=\{clearSavedOnly\}/);
    expect(code("src/components/dashboard/BrowseTasksFeed.tsx")).toMatch(/<SavedOnlyState savedRead=\{savedRead\} onShowAll=\{onShowAllJobs\} \/>/);
    // Already on the train (FTU-0357): the switch counts as a filter, so the badge lights and Clear all turns it off.
    const hook = code("src/hooks/useDashboardFilters.ts");
    expect(hook).toMatch(/savedOnlyJobIds !== null \? "on" : ""\]\.filter\(Boolean\)\.length/);
    expect(hook).toMatch(/onClearSavedOnly\?\.\(\);/);
  });

  it("JOB-013 JOB-017: the new strings are in English and Spanish, with no em dash", () => {
    const en = enJobsHelpr as Record<string, string>;
    const es = esJobsHelpr as Record<string, string>;
    for (const k of ["jh.g.moreJobs", "jh.saved.showAll"]) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(es[k]).not.toBe(en[k]);
      expect(en[k] + es[k]).not.toContain("—");
    }
  });
});
