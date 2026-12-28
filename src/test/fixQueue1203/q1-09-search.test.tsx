/**
 * Fix queue 12-03, packet Q1-09, JOB-006 (same problem: FTU-0195): /search looked for jobs by TITLE only
 * (`.ilike("title", ...)`), while Browse's list, its header count and the map match the title, the description and
 * the category's name ("yard" finds Yard work, A2-C22). /search "yard" said "Nothing matches" while Browse listed the
 * Yard work jobs, and "See all N" opened a Browse list of a different size. /search also listed the viewer's own
 * open jobs, which Browse hides. Both readers now send the same search predicate and both leave out the viewer's own
 * posts; this test is shared by both.
 *
 * @mutate src/pages/search/SearchPage.tsx | .or(jobSearchOr(q) ?? "id.is.null") | .ilike("title", `%${q}%`)
 * @mutate src/pages/search/SearchPage.tsx | if (userId) query = query.neq("customer_id", userId); | if (false) query = query.neq("customer_id", userId);
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const calls = vi.hoisted(() => ({ or: [] as Array<{ table: string; f: string }>, neq: [] as Array<{ table: string; col: string; val: unknown }>, ilike: [] as string[] }));

vi.mock("@/hooks/useFeature", () => ({ useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "viewer-1" }, profile: null }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/hooks/usePageTitle", () => ({ usePageTitle: () => undefined }));
vi.mock("@/hooks/useMembershipsOn", () => ({ useMembershipsOn: () => false }));
vi.mock("@/lib/userBlocks", () => ({ getBlockedUserIds: async () => new Set<string>() }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/savedSearches/SaveSearchButton", () => ({ SaveSearchButton: () => null }));
vi.mock("@/lib/declutter/api", () => ({ fetchPhotos: async () => [], photoPublicUrl: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const rows = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "not", "in", "order", "limit", "eq", "lte", "gte", "gt"]) b[m] = () => b;
    b.ilike = (col: string) => { calls.ilike.push(`${table}.${col}`); return b; };
    b.neq = (col: string, val: unknown) => { calls.neq.push({ table, col, val }); return b; };
    b.or = (f: string) => { calls.or.push({ table, f }); return b; };
    b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(res);
    return b;
  };
  return { supabase: { from: (t: string) => rows(t), rpc: async () => ({ data: [], error: null }) } };
});

const { default: SearchPage } = await import("@/pages/search/SearchPage");
const { useDashboardJobsCount } = await import("@/hooks/useDashboardJobsCount");

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}
const searchPredicate = () => calls.or.filter((c) => c.table === "open_jobs_browse" && c.f.includes("title.imatch")).map((c) => c.f);

async function searchPagePredicate(q: string): Promise<string> {
  calls.or.length = 0;
  calls.neq.length = 0;
  calls.ilike.length = 0;
  render(
    <QueryClientProvider client={client()}>
      <MemoryRouter initialEntries={[`/search?q=${encodeURIComponent(q)}`]}>
        <SearchPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(searchPredicate().length).toBeGreaterThan(0));
  return searchPredicate()[0];
}

async function browseCountPredicate(q: string): Promise<string> {
  calls.or.length = 0;
  const qc = client();
  renderHook(() => useDashboardJobsCount({ userId: "viewer-1", selectedCategory: null, searchQuery: q, minBudget: "", maxBudget: "",
    urgentOnly: false, boostedOnly: false, expiresWithin: "", earlyAccessTier: null, appliedJobIds: [], blockedUserIds: [], dismissedJobIds: [],
    savedOnlyJobIds: null }), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
  await waitFor(() => expect(searchPredicate().length).toBeGreaterThan(0));
  return searchPredicate()[0];
}

beforeEach(() => { calls.or.length = 0; calls.neq.length = 0; calls.ilike.length = 0; });

describe("Q1-09 JOB-006 (FTU-0195)", () => {
  it("JOB-006 (FTU-0195): /search sends Browse's own predicate (title, description, category)", async () => {
    for (const q of ["yard", "deep clean, kitchen)"]) {
      const browse = await browseCountPredicate(q);
      const search = await searchPagePredicate(q);
      expect(search).toBe(browse);
      expect(search).toMatch(/description\.imatch/);
    }
    // "yard" names Yard work's category, as on Browse.
    expect(await searchPagePredicate("yard")).toMatch(/,category\.in\.\([^)]*yard_work[^)]*\)\)\)$/);
    // No title-only search left on the jobs read.
    expect(calls.ilike.filter((c) => c === "open_jobs_browse.title")).toEqual([]);
  });

  it("JOB-006: signed in, /search leaves out your own posts, the same way Browse does", async () => {
    await browseCountPredicate("yard");
    const browseOwn = calls.neq.filter((c) => c.table === "open_jobs_browse" && c.col === "customer_id");
    expect(browseOwn).toEqual([{ table: "open_jobs_browse", col: "customer_id", val: "viewer-1" }]);
    await searchPagePredicate("yard");
    const searchOwn = calls.neq.filter((c) => c.table === "open_jobs_browse" && c.col === "customer_id");
    expect(searchOwn.length).toBeGreaterThan(0);
    expect(searchOwn.every((c) => c.val === "viewer-1")).toBe(true);
  });
});
