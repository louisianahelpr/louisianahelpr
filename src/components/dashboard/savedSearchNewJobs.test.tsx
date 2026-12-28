/**
 * JOB-037: "2 new" on a saved Jobs search opened Browse with no mark on which jobs were new. The search now opens Browse
 * with `new=<last look>` as Declutter's does (BUY-53), and each job posted after it says New, until a filter moves.
 *
 * @mutate src/lib/savedSearches.ts |   if (jobsSince) p.set("new", jobsSince); |   if (jobsSince) p.delete("new");
 * @mutate src/components/dashboard/newSinceContext.ts |   return Date.parse(job.created_at) > since; |   return Date.parse(job.created_at) < since;
 * @mutate src/components/dashboard/newSinceContext.ts |   if (viewerId && job.customer_id === viewerId) return false; |   if (viewerId === "nobody") return false;
 * @mutate src/components/dashboard/JobQuietRow.tsx |   if (isNew) { |   if (false) {
 * @mutate src/hooks/useDashboardFilters.ts |   const newSinceAt = newFor.key === filterKey ? Date.parse(newFor.raw) : NaN; |   const newSinceAt = Date.parse(newFor.raw);
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";

vi.mock("@/hooks/useDashboardJobsCount", () => ({ useDashboardJobsCount: () => ({ data: 0 }) }));
import { JobCardBadge } from "./JobCardBadges";
import { JobQuietRow } from "./JobQuietRow";
import { NewSinceContext } from "./newSinceContext";
import type { JobCardProps } from "./jobCardProps";
import { useDashboardFilters } from "@/hooks/useDashboardFilters";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { resultsPath, type SavedSearch } from "@/lib/savedSearches";

const LAST_LOOK = "2026-10-30T12:00:00.000Z";
const job = (over: Record<string, unknown>) => ({ id: "j1", customer_id: "poster", created_at: "2026-10-30T13:00:00.000Z", date_needed: null, ...over }) as unknown as JobCardProps["job"];
const search = (over: Partial<SavedSearch>) => ({ id: "s1", section: "jobs", query: "lawn", category: null, min_budget: null, max_budget: null, radius_miles: null, created_at: "2026-10-01T00:00:00.000Z", last_seen_at: null, ...over }) as unknown as SavedSearch;
const badge = (over: Record<string, unknown>, since: number | null = Date.parse(LAST_LOOK)) =>
  render(
    <NewSinceContext.Provider value={{ since, viewerId: "me" }}>
      <JobCardBadge job={job(over)} justIn={false} recommended={false} />
    </NewSinceContext.Provider>,
  ).container.textContent;

afterEach(() => { act(() => setLang("en")); });

describe("JOB-037: the jobs a saved search's \"N new\" counted say New", () => {
  // The rest of this file opens Browse at an address it wrote itself; this is the address the saved search really gives.
  it("a saved Jobs search opens Browse with the last look on it, or the day it was saved before a first look", () => {
    const since = (s: SavedSearch) => new URL(resultsPath(s), "https://x.test").searchParams.get("new");
    expect(resultsPath(search({}))).toMatch(/^\/jobs\?tab=browse&q=lawn/);
    expect(since(search({ last_seen_at: LAST_LOOK }))).toBe(LAST_LOOK);
    expect(since(search({}))).toBe("2026-10-01T00:00:00.000Z");
  });

  it("a job posted after the last look, and only that one", () => {
    expect(badge({})).toBe("New");
    expect(badge({ created_at: "2026-10-30T11:00:00.000Z" })).toBe("");
    expect(badge({ customer_id: "me" })).toBe("");
    expect(badge({}, null)).toBe("");
  });

  it("keeps the badge it already had beside it", () => {
    expect(badge({ is_urgent: true })).toBe("New · Urgent");
  });

  it("the feed's quiet row says it in its line of words", () => {
    const row = (over: Record<string, unknown>) => render(
      <NewSinceContext.Provider value={{ since: Date.parse(LAST_LOOK), viewerId: "me" }}>
        <JobQuietRow job={job({ title: "Mow", ...over })} recommended={false} town="Houma" distance={null} timeLabel={null} expiry={null} price={null} />
      </NewSinceContext.Provider>,
    ).container.querySelector("[data-job-new]")?.textContent;
    expect(row({})).toBe("New");
    expect(row({ created_at: "2026-10-30T11:00:00.000Z" })).toBeUndefined();
  });

  it("in Spanish", async () => {
    act(() => setLang("es"));
    await act(async () => { await ensureLangLoaded(); });
    expect(badge({})).toBe("Nuevo");
  });

  it("Browse reads it at open and drops it once a filter moves", async () => {
    let search = "";
    const Spy = () => { search = useLocation().search; return null; };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/jobs?tab=browse&q=lawn&new=${encodeURIComponent(LAST_LOOK)}`]}><Spy />{children}</MemoryRouter>
      </QueryClientProvider>
    );
    const args = { allJobs: [], profile: null, userId: "me" } as unknown as Parameters<typeof useDashboardFilters>[0];
    const { result } = renderHook(() => useDashboardFilters(args), { wrapper });
    expect(result.current.newSince).toBe(Date.parse(LAST_LOOK));
    expect(search).toContain("new=");
    act(() => result.current.setSelectedCategory("cleaning"));
    expect(result.current.newSince).toBeNull();
    await waitFor(() => expect(search).not.toContain("new="));
  });
});
