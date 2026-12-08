// Fix queue 12-03, Q4-35: Jobs Browse, search, filters, map and job alerts.
//
// One test per finding, each named with its id. The SQL halves (JOB-011, JOB-010, FTU-0210, JOB-007) read the
// NEWEST effective definition of each function; their behaviour is proved in
// src/test/pglite/q435JobAlertsAndMap.pglite.mjs (3x, and red on the previous definitions with NEW_MIGRATION=skip).
//
// @mutate src/components/dashboard/BrowseTasksFeed.tsx |     const visible = rest.slice(); |     const visible = rest.slice().sort((a, b) => filters.sortBy === "smart" ? Number(b.is_urgent ?? false) - Number(a.is_urgent ?? false) : 0);
// @mutate src/components/dashboard/BrowseTasksFeed.tsx |       ) : filters.filteredJobs.length === 0 && hasNextPage && !loadError && !offline ? ( |       ) : filters.filteredJobs.length === 0 && false ? (
// @mutate src/components/dashboard/BrowseTasksFeed.tsx |       ) : filters.filteredJobs.length === 0 && hasNextPage && !loadError && !offline ? ( |       ) : filters.filteredJobs.length === 0 && hasNextPage ? (
// @mutate src/components/browseMap/config.ts | export const MAP_EDGE_PAD_PX = 48; | export const MAP_EDGE_PAD_PX = 0;
// @mutate src/components/browseMap/MapLayers.tsx |   if (!busy && !clusters) return null; |   if (!busy) return null;
// @mutate src/components/browseMap/MapLayers.tsx |       : wordInLang("jh.mapKeyClusters", "A number means a few jobs close together."); |       : "A number means a few jobs close together.";
// @mutate src/components/browseMap/mapMarkers.ts |   return -(clusterSize(count) / 2 + CLUSTER_TAIL_PX); |   return 0;
// @mutate src/components/browseMap/useMapLayersSync.ts |     obs.observe(el, { childList: true, subtree: true }); |     void obs;
// @mutate src/hooks/useDashboardFilters.ts |     savedOnlyJobIds !== null ? "on" : ""].filter(Boolean).length; |     ""].filter(Boolean).length;
// @mutate src/hooks/useDashboardFilters.ts |     onClearSavedOnly?.(); |
// @mutate src/hooks/useDashboardFilters.ts |         const pay = Math.floor(displayedPayDollars(job, effectiveFee)); |         const pay = job.budget;
// @mutate src/lib/browseSearch.ts | \|\| (job.description ?? "").toLowerCase().includes(q) | \|\| false
// @mutate supabase/migrations/20261204004751_job_alerts_take_home_and_map_description.sql |         '/jobs?tab=browse', |         '/home',
// @mutate supabase/migrations/20261208041401_saved_search_jobs_centroid_and_category_words.sql |       AND (s.min_budget IS NULL OR public.job_take_home_whole_dollars(NEW.budget, NEW.urgent_fee, NEW.is_group_job, NEW.helpers_needed, NEW.helper_fee_flat_cents, NEW.helper_fee_percent) >= s.min_budget) |       AND (s.min_budget IS NULL OR NEW.budget >= s.min_budget)
// @mutate src/components/dashboard/JobCard.tsx |         {row && showMedia && <JobRowChevron />} |         {false && <JobRowChevron />}
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen, renderHook, act, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { EnrichedJob } from "@/components/dashboard/types";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
vi.mock("@/components/dashboard/JobsEndCard", () => ({ JobsEndCard: () => null }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: null }) }));
vi.mock("@/hooks/useHelprActivity", () => ({ useHelprActivity: () => ({ activity: null }) }));
vi.mock("@/hooks/useMembershipsOn", () => ({ useMembershipsOn: () => true }));
vi.mock("@/hooks/useUserLocation", () => ({ useUserLocation: () => ({ status: "idle" }), getCachedUserLocation: () => null }));
vi.mock("@/hooks/useDashboardJobsCount", () => ({ useDashboardJobsCount: () => ({ data: undefined, isLoading: false }) }));

import { BrowseTasksFeed } from "@/components/dashboard/BrowseTasksFeed";
import { useDashboardFilters } from "@/hooks/useDashboardFilters";
import { buildMapJobFilter, type MapJobFilterInput } from "@/components/browseMap/mapFilter";
import type { MapJob } from "@/components/browseMap/config";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { BusyAreasMapKey } from "@/components/browseMap/MapLayers";
import { useClustersShown, useFitPinsOnChange } from "@/components/browseMap/useMapLayersSync";
import { clusterAnchorOffsetY, clusterElement } from "@/components/browseMap/mapMarkers";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { displayedPayDollars } from "@/lib/jobDisplayPay";
import { SHELL_CARD_CLASSES } from "@/lib/browseShellCards.mjs";
import { JOB_ROW_CHEVRON } from "@/components/job/cardGeometry";
import JobCard from "@/components/dashboard/JobCard";

const AGO = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

function job(tag: string, over: Partial<EnrichedJob> = {}): EnrichedJob {
  return {
    id: `id-${tag}`,
    title: `JOB ${tag}`,
    description: `Task ${tag} description, long enough to render.`,
    category: "cleaning",
    budget: 100,
    date_needed: jobLocalDateISO(5),
    location: "New Orleans, LA",
    parish: "Orleans",
    customer_id: "poster-1",
    status: "open",
    created_at: AGO(60),
    is_urgent: false,
    isBoosted: false,
    start_time: "flexible",
    expires_at: null,
    pricing_mode: "set_price",
    ...over,
  } as unknown as EnrichedJob;
}

function renderFeed(opts: {
  filteredJobs: EnrichedJob[];
  hasFilters?: boolean;
  hasNextPage?: boolean;
  fetchNextPage?: () => void;
  allJobs?: EnrichedJob[];
  loadError?: boolean;
  offline?: boolean;
}) {
  const filters = {
    filteredJobs: opts.filteredJobs,
    nearbyJobs: [],
    hasFilters: opts.hasFilters ?? true,
    activeFilterCount: opts.hasFilters === false ? 0 : 1,
    searchQuery: "",
    selectedCategory: null,
    sortBy: "smart",
    userLoc: null,
    nearbyMiles: null,
    nearbyApplied: false,
    locationFilter: "all",
    boostedOnly: false,
    mapFilter: "all",
    clearFilters: vi.fn(),
    setLocationFilter: vi.fn(),
  };
  const noop = vi.fn();
  render(
    <MemoryRouter>
      <BrowseTasksFeed
        view="list"
        density={"compact" as never}
        filters={filters as never}
        user={{ id: "viewer-1" } as never}
        allJobs={opts.allJobs ?? opts.filteredJobs}
        loadError={opts.loadError ?? false}
        offline={opts.offline ?? false}
        refresh={noop}
        recommendedJobs={[]}
        recommendedLoading={false}
        savedOnly={false}
        savedJobIds={new Set<string>()}
        effectiveFee={10}
        handleApplyRequest={noop}
        handleDismissRequest={noop}
        handleToggleSave={noop}
        expandedCardId={null}
        setExpandedCardId={noop}
        setReportJobId={noop}
        setDetailJob={noop}
        containerRef={{ current: null }}
        pullDistance={0}
        refreshing={false}
        isPulling={false}
        loadMoreRef={{ current: null }}
        hasNextPage={opts.hasNextPage ?? false}
        isFetchingNextPage={false}
        fetchNextPage={opts.fetchNextPage ?? noop}
      />
    </MemoryRouter>,
  );
}

function renderedTitles(): string[] {
  return Array.from(document.querySelectorAll("[aria-label]"))
    .map((el) => el.getAttribute("aria-label") ?? "")
    .filter((l) => /^JOB /.test(l))
    .map((l) => l.split(",")[0]);
}

function setupFilters(allJobs: EnrichedJob[], extra: Partial<Parameters<typeof useDashboardFilters>[0]> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
  );
  return renderHook(() => useDashboardFilters({ allJobs, profile: null, helperAvailability: [], effectiveFee: 10, ...extra }), { wrapper });
}

const NO_MAP_FILTER: MapJobFilterInput = {
  selectedCategory: null, searchQuery: "", minBudget: "", maxBudget: "", urgentOnly: false, boostedOnly: false,
  expiresWithin: "", whenRange: null, matchAvailability: false, nearbyMiles: null, userLoc: null, earlyAccessDelayMs: 0,
};
function mapJob(over: Partial<MapJob> = {}): MapJob {
  return { id: "m1", title: "Help around the house", category: "cleaning", budget: 100, is_urgent: false, latitude: 30, longitude: -91, parish: "Orleans", created_at: AGO(60), ...over };
}

const MIG = "supabase/migrations";
const NEW_MIGRATION = "20261204004751_job_alerts_take_home_and_map_description.sql";
// JOB-016 moved both saved-search functions to the take-home in 20261204070812_saved_search_jobs_match_take_home.sql.
// Q4-43 (DEC-006/009/458) restated saved_search_new_counts after it in
// 20261204085617_declutter_saved_search_buyer_price_trades_ways.sql, keeping its Jobs branch as is. Q3-27 (JOB-002)
// restated both after that, adding the town and parish to the query match and keeping the budget lines as is; the
// take-home checks below still run on that newest body.
const TOWN_MIGRATION = "20261207201426_saved_search_jobs_match_town_parish.sql";
const defs = effectiveDefs(MIG);
function newest(fn: string): string {
  const d = defs.get(fn);
  if (!d) throw new Error(`no definition of ${fn}`);
  return blankSqlComments(d.stmt);
}

beforeEach(() => {
  cleanup();
  try { window.localStorage.removeItem("helpr_browse_sort"); } catch { /* jsdom has localStorage */ }
});

describe("Q4-35 Jobs Browse", () => {
  it("JOB-005: an urgent job does not jump above a better-ranked job under Best match", async () => {
    // useDashboardFilters already ordered these (boosted, parish, smart score); the feed keeps that order.
    renderFeed({ filteredJobs: [job("best"), job("urgent", { is_urgent: true })] });
    await waitFor(() => expect(renderedTitles()).toEqual(["JOB best", "JOB urgent"]), { timeout: 10000 });
  });

  it("JOB-003: no match on the pages read so far, more pages left: it reads the next page and never says 'No jobs match'", () => {
    const fetchNextPage = vi.fn();
    renderFeed({ filteredJobs: [], hasNextPage: true, fetchNextPage });
    expect(fetchNextPage).toHaveBeenCalled();
    expect(screen.getByText("Loading more jobs…")).toBeInTheDocument();
    expect(screen.queryByText(/No jobs match/i)).toBeNull();
    expect(document.querySelector("[data-browse-empty-slot]")).toBeNull();
  });

  it("JOB-003: a failed or offline next-page read never leaves the spinner up for good", () => {
    for (const state of [{ loadError: true }, { offline: true }]) {
      cleanup();
      const fetchNextPage = vi.fn();
      renderFeed({ filteredJobs: [], allJobs: [job("loaded")], hasNextPage: true, fetchNextPage, ...state });
      expect(screen.queryByText("Loading more jobs…")).toBeNull();
      expect(fetchNextPage).not.toHaveBeenCalled();
      expect(document.querySelector("[data-paging-for-matches]")).toBeNull();
    }
  });

  it("JOB-003: the paging line reads from i18n in English and Spanish", () => {
    expect(enJobsHelpr["jh.loadingMore"]).toBe("Loading more jobs…");
    expect(esJobsHelpr["jh.loadingMore"]).toBe("Cargando más trabajos…");
    const feed = readFileSync("src/components/dashboard/BrowseTasksFeed.tsx", "utf8");
    const row = feed.slice(feed.indexOf("data-paging-for-matches"), feed.indexOf("data-paging-for-matches") + 400);
    expect(row).toContain('wordInLang("jh.loadingMore", "Loading more jobs…")');
  });

  it("JOB-003: once the feed has ended, an empty filtered list shows the empty state and reads nothing more", () => {
    const fetchNextPage = vi.fn();
    renderFeed({ filteredJobs: [], hasNextPage: false, fetchNextPage });
    expect(fetchNextPage).not.toHaveBeenCalled();
    expect(document.querySelector("[data-browse-empty-slot]")).not.toBeNull();
  });

  it("FTU-0357: 'Saved jobs only' counts as a filter, and Clear all turns it off", () => {
    const onClearSavedOnly = vi.fn();
    const { result } = setupFilters([job("a")], { savedOnlyJobIds: new Set(["id-a"]), onClearSavedOnly });
    expect(result.current.activeFilterCount).toBe(1);
    expect(result.current.hasFilters).toBe(true);
    act(() => result.current.clearFilters());
    expect(onClearSavedOnly).toHaveBeenCalledTimes(1);
    const off = setupFilters([job("a")], { savedOnlyJobIds: null });
    expect(off.result.current.activeFilterCount).toBe(0);
  });

  it("FTU-0357: desktop shows what is on (Saved ×) in the Browse strip", () => {
    const dash = readFileSync("src/pages/home/Dashboard.tsx", "utf8");
    const strip = dash.slice(dash.indexOf("const desktopBrowseEnd"), dash.indexOf("const phoneBrowseSearch"));
    expect(strip).toMatch(/<JobActiveFilters savedOn=\{savedOnly\} onClearSaved=\{toggleSavedOnly\}\s+category=\{filters\.selectedCategory\}/);
    expect(dash).toMatch(/onClearSavedOnly: clearSavedOnly/);
  });

  it("JOB-016 / FTU-0354: the pay filter compares the take-home the card prints, not the posted price", () => {
    // 10%: a $95 job shows $85; an $85 job with a $15 urgent bonus shows $91 ($76.50 + $15 less its card fee).
    const { result } = setupFilters([
      job("ninetyfive", { budget: 95 }),
      job("urgent85", { budget: 85, urgent_fee: 15, is_urgent: true }),
    ]);
    act(() => result.current.setMinBudget("90"));
    const ids = result.current.filteredJobs.map((j) => j.id);
    expect(ids).not.toContain("id-ninetyfive");
    expect(ids).toContain("id-urgent85");
    // The server count compares the posted price, so it steps aside while a pay band is on.
    expect(result.current.totalMatchingCount).toBeNull();
  });

  it("JOB-016: the map's pay filter uses the same take-home", () => {
    const f = buildMapJobFilter({ ...NO_MAP_FILTER, minBudget: "90", effectiveFee: 10 });
    expect(f(mapJob({ budget: 95 }))).toBe(false);
    expect(f(mapJob({ budget: 100 }))).toBe(true);
  });

  it("JOB-007: a search that matches only the description finds the pin, and the map RPC returns it (masked for a guest)", () => {
    const f = buildMapJobFilter({ ...NO_MAP_FILTER, searchQuery: "gutters" });
    expect(f(mapJob({ description: "Clean the gutters" }))).toBe(true);
    expect(f(mapJob({ description: "Wash a car" }))).toBe(false);
    const map = newest("get_open_jobs_for_map");
    // JOB-154 (Q4-38) restated the map RPC after this packet, masking the description for every caller (a guest too).
    expect([NEW_MIGRATION, "20261208035957_job_text_masked_for_everyone_but_the_poster.sql"]).toContain(defs.get("get_open_jobs_for_map")!.file);
    expect(map).toMatch(/RETURNS TABLE\([^)]*\bdescription text\)/);
    expect(map).toMatch(/(?:CASE WHEN \(SELECT auth\.uid\(\)\) IS NULL THEN public\.mask_guest_contact\(j\.description\) ELSE j\.description END|public\.mask_guest_contact\(j\.description\)) AS description/);
    const sql = readFileSync(`${MIG}/${NEW_MIGRATION}`, "utf8");
    expect(sql).toMatch(/DROP FUNCTION IF EXISTS public\.get_open_jobs_for_map\(\);/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_open_jobs_for_map\(\) TO anon, authenticated, service_role;/);
  });

  it("JOB-011 / FTU-0363: the daily parish list opens Jobs > Browse, and says only the count", () => {
    const digest = newest("sweep_daily_job_digest");
    expect(digest).toContain("'/jobs?tab=browse'");
    expect(digest).not.toMatch(/'\/home'/);
    expect(digest).not.toMatch(/Tap to browse/);
    expect(digest).not.toMatch(/budget_lo|budget_hi|\$%s/);
  });

  it("JOB-010 / FTU-0210: the saved-search alert names no price and quotes the name only when it has no quotes", () => {
    const alert = newest("deliver_saved_search_alert");
    expect(alert).not.toMatch(/v_job\.budget/);
    expect(alert).toMatch(/p_search_name ~ '\["“”\]' OR p_search_name ~ ' in Jobs\$' THEN p_search_name/);
    const edge = readFileSync("supabase/functions/instant-job-match/index.ts", "utf8");
    expect(edge).toContain("message: `${job.title} in ${displayLocation}. Open it to see the details and apply.`,");
    expect(edge).not.toMatch(/\$\$\{job\.budget\}/);
  });

  it("JOB-016: Jobs saved searches (the alert trigger and the 'N new' counts) match on the take-home, not the posted price", () => {
    const TAKE_HOME = /public\.job_take_home_whole_dollars\(([a-zA-Z]+)\.budget, \1\.urgent_fee, \1\.is_group_job, \1\.helpers_needed, \1\.helper_fee_flat_cents, \1\.helper_fee_percent\)/;
    const trig = newest("notify_saved_searches_on_new_job");
    expect(defs.get("notify_saved_searches_on_new_job")!.file >= TOWN_MIGRATION).toBe(true); // Q4-36 JOB-009 restated it after (radius from the origin)
    expect(trig).not.toMatch(/NEW\.budget\s*[<>]=\s*s\.(min|max)_budget/);
    expect(trig).toMatch(new RegExp(`s\\.min_budget IS NULL OR ${TAKE_HOME.source} >= s\\.min_budget`));
    expect(trig).toMatch(new RegExp(`s\\.max_budget IS NULL OR ${TAKE_HOME.source} <= s\\.max_budget`));
    const counts = newest("saved_search_new_counts");
    expect(defs.get("saved_search_new_counts")!.file >= TOWN_MIGRATION).toBe(true); // Q4-36 JOB-009 restated it after (radius from the origin)
    expect(counts).not.toMatch(/j\.budget\s*[<>]=\s*s\.(min|max)_budget/);
    expect(counts).toMatch(new RegExp(`s\\.min_budget IS NULL OR ${TAKE_HOME.source} >= s\\.min_budget`));
    expect(counts).toMatch(new RegExp(`s\\.max_budget IS NULL OR ${TAKE_HOME.source} <= s\\.max_budget`));
    // The SQL helper's cases (src/test/pglite/q435SavedSearchTakeHome.pglite.mjs CASES) are the whole dollars the card prints.
    // [budget, urgent_fee, is_group_job, helpers_needed, flat_cents, percent, expected]
    const CASES: [number, number | null, boolean, number, number | null, number | null, number][] = [
      [95, null, false, 1, 0, 10, 85], [95, null, false, 1, null, null, 83], [95, null, false, 1, 70, 10, 84],
      [200, null, true, 3, null, null, 58], [200, null, false, 3, null, null, 176], [100, 10, false, 1, 70, 10, 98],
      [95, null, false, 1, 0, 0, 95], [95, null, false, 1, 0, null, 95], [0.5, null, false, 1, 70, 10, 0],
    ];
    const pglite = readFileSync("src/test/pglite/q435SavedSearchTakeHome.pglite.mjs", "utf8");
    for (const [budget, urgent, group, helpers, flat, pct, want] of CASES) {
      // 12: the standard rate a legacy job is priced at (tierFeePercent; memberships retired), as the SQL helper uses.
      const got = Math.floor(displayedPayDollars({ budget, urgent_fee: urgent, is_group_job: group, helpers_needed: helpers, helper_fee_flat_cents: flat, helper_fee_percent: pct }, 12));
      expect(got, JSON.stringify([budget, urgent, group, helpers, flat, pct])).toBe(want);
      expect(pglite).toContain(`[${[budget, urgent, group, helpers, flat, pct, want].map(String).join(", ")}]`);
    }
  });

  it("V-102: every Browse row ends in a small muted chevron, and the pre-boot shell row draws the same one", () => {
    // The Browse feed's rows (MainFeedSection, the default density) and the guest list are JobCard rows.
    render(
      <MemoryRouter>
        <JobCard job={job("a")} effectiveFee={10} currentUserId="viewer" showApply onApply={() => {}} onReport={() => {}} onSelect={() => {}} onToggleSave={() => {}} index={0} />
        <JobCard job={job("b")} variant="guest" effectiveFee={12} currentUserId={undefined} showApply onApply={() => {}} onReport={() => {}} onSelect={() => {}} onToggleSave={() => {}} index={1} />
      </MemoryRouter>,
    );
    const chevrons = document.querySelectorAll("[data-feed-row] > div > div:first-child > [data-row-chevron]");
    expect(chevrons.length).toBe(2);
    for (const c of Array.from(chevrons)) {
      expect(c.getAttribute("aria-hidden")).toBe("true");
      expect(c.getAttribute("class")).toBe(JOB_ROW_CHEVRON);
      expect(c.querySelector("svg.lucide-chevron-right")).not.toBeNull();
    }
    expect(JOB_ROW_CHEVRON).toMatch(/\btext-muted-foreground\b/);
    expect(SHELL_CARD_CLASSES.chevron).toBe(JOB_ROW_CHEVRON);
  });

  it("V-102: a Browse row tints under the pointer on desktop, and one line says what opening a job does", () => {
    renderFeed({ filteredJobs: [job("a"), job("b")] });
    expect(document.querySelector("[data-browse-how-to]")?.textContent).toBe("Open a job to see the details and apply.");
    expect(enJobsHelpr["jh.browseHowTo"]).toBe("Open a job to see the details and apply.");
    expect(esJobsHelpr["jh.browseHowTo"]).toBe("Abra un trabajo para ver los detalles y postularse.");
    const card = readFileSync("src/components/dashboard/JobCard.tsx", "utf8");
    expect(card).toContain("? `${JOB_CARD_ROW_FRAME} transition-colors lg:hover:bg-muted/50`");
  });
});

describe("Q4-35 Jobs map", () => {
  it("V-101: the map pads 48 px on the top, left and right so no framed pin or city label sits on the edge", () => {
    class Padding {
      constructor(public top: number, public right: number, public bottom: number, public left: number) {}
    }
    const w = window as unknown as { mapkit?: unknown };
    const before = w.mapkit;
    w.mapkit = { Padding, CoordinateRegion: class {}, Coordinate: class {}, CoordinateSpan: class {} };
    try {
      const map = { padding: undefined as Padding | undefined, element: { clientHeight: 600 }, setRegionAnimated: vi.fn() };
      const probe = { current: { offsetHeight: 112 } as HTMLDivElement };
      renderHook(() => useFitPinsOnChange({ current: map as never }, true, [], probe));
      expect(map.padding).toBeInstanceOf(Padding);
      expect([map.padding!.top, map.padding!.right, map.padding!.bottom, map.padding!.left]).toEqual([48, 48, 112, 48]);
    } finally {
      w.mapkit = before;
    }
  });

  it("V-101: a cluster with no shading gets its own whole key line, in English and in Spanish", async () => {
    render(<BusyAreasMapKey busy={false} clusters={false} />);
    expect(screen.queryByTestId("browse-map-busy-key")).toBeNull();
    cleanup();
    render(<BusyAreasMapKey busy={false} clusters />);
    expect(screen.getByTestId("browse-map-busy-key").textContent).toBe("A number means a few jobs close together.");
    cleanup();
    render(<BusyAreasMapKey busy clusters={false} />);
    expect(screen.getByTestId("browse-map-busy-key").textContent).toBe("Shaded areas show where jobs are waiting.");
    cleanup();
    render(<BusyAreasMapKey busy clusters />);
    expect(screen.getByTestId("browse-map-busy-key").textContent).toBe(
      "Shaded areas have jobs waiting. A number means a few jobs close together.",
    );
    cleanup();
    // Spanish: every case is one whole key, so no English is left on the line.
    setLang("es");
    await ensureLangLoaded();
    try {
      const cases: Array<[boolean, boolean, string]> = [
        [false, true, esJobsHelpr["jh.mapKeyClusters"]],
        [true, false, esJobsHelpr["jh.mapKeyShaded"]],
        [true, true, esJobsHelpr["jh.mapKeyShadedClusters"]],
      ];
      for (const [busy, clusters, es] of cases) {
        render(<BusyAreasMapKey busy={busy} clusters={clusters} />);
        expect(screen.getByTestId("browse-map-busy-key").textContent).toBe(es);
        cleanup();
      }
    } finally {
      __resetLangForTests();
    }
    expect(esJobsHelpr["jh.mapKeyClusters"]).toBe("Un número quiere decir varios trabajos cerca uno del otro.");
    expect(esJobsHelpr["jh.mapKeyShaded"]).toBe("Las áreas sombreadas muestran dónde hay trabajos esperando.");
    expect(esJobsHelpr["jh.mapKeyShadedClusters"]).toBe(
      "Las áreas sombreadas tienen trabajos esperando. Un número quiere decir varios trabajos cerca uno del otro.",
    );
  });

  it("V-101: the key knows a cluster is on the map from the cluster bubble itself, with no shading", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const { result } = renderHook(() => useClustersShown({ current: { element: el } as never }, true));
    expect(result.current).toBe(false);
    const bubble = clusterElement(3);
    act(() => { el.appendChild(bubble); });
    await waitFor(() => expect(result.current).toBe(true));
    act(() => { bubble.remove(); });
    await waitFor(() => expect(result.current).toBe(false));
    el.remove();
  });

  it("V-101: a cluster bubble sits above its point with a tail, so it no longer covers the city name", () => {
    // MapKit centres the element on the point: lift by half the bubble plus the 10 px tail, for each size.
    expect(clusterAnchorOffsetY(2)).toBe(-(36 / 2 + 10));
    expect(clusterAnchorOffsetY(7)).toBe(-(40 / 2 + 10));
    expect(clusterAnchorOffsetY(12)).toBe(-(44 / 2 + 10));
    const bubble = clusterElement(4);
    expect(bubble.textContent).toBe("4");
    const tail = bubble.querySelector<HTMLElement>("[data-cluster-tail]");
    expect(tail).not.toBeNull();
    expect(tail!.style.top).toBe("100%");
    expect(tail!.style.borderTopWidth).toBe("10px");
    const map = readFileSync("src/components/BrowseMap.tsx", "utf8");
    expect(map).toContain("new DOMPoint(0, clusterAnchorOffsetY(members.length))");
    expect(map).toContain("{!mapKitUnusable && tilesSettled && <BusyAreasMapKey busy={busyShown} clusters={clustersShown} />}");
  });
});

// @mutate supabase/functions/_shared/noticeEs.ts |   ["A new job matches {any} in Jobs: {q} · Urgent", "Un trabajo nuevo coincide con {any} en Trabajos: {q} · Urgente"], |
// @mutate supabase/functions/_shared/noticeEs.ts |   ["New job matches your saved search", "Un trabajo nuevo coincide con su búsqueda guardada"], |
describe("Q4-35 saved-search alert in Spanish", () => {
  it("FTU-0210: the saved-search alert's title and message (default name, own name, urgent or not) read in Spanish", () => {
    expect(noticeInSpanish("New job matches your saved search")).toBe("Un trabajo nuevo coincide con su búsqueda guardada");
    expect(noticeInSpanish("A new job matches “mow” in Jobs: Mow the back lawn"))
      .toBe("Un trabajo nuevo coincide con “mow” en Trabajos: Mow the back lawn");
    expect(noticeInSpanish("A new job matches “mow” in Jobs: Mow the back lawn · Urgent"))
      .toBe("Un trabajo nuevo coincide con “mow” en Trabajos: Mow the back lawn · Urgente");
    expect(noticeInSpanish('A new job matches "Yard stuff": Rake: front and back'))
      .toBe('Un trabajo nuevo coincide con "Yard stuff": Rake: front and back');
    expect(noticeInSpanish('A new job matches "Yard stuff": Rake leaves · Urgent'))
      .toBe('Un trabajo nuevo coincide con "Yard stuff": Rake leaves · Urgente');
    // The message these shapes read is the one the newest migration writes.
    const sql = defs.get("deliver_saved_search_alert")!.stmt;
    expect(sql).toContain("v_title TEXT := 'New job matches your saved search';");
    expect(sql).toContain("'A new job matches '");
    expect(sql).toContain("|| CASE WHEN v_is_urgent THEN ' · Urgent' ELSE '' END;");
  });
});
