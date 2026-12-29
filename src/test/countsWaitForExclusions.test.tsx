/**
 * /jobs asks its two counts once, with the viewer's applied and blocked sets in them (request budgets, 2026-12-29). The
 * sets are part of the count's key, so a count asked before they were read was thrown away and asked again: three HEAD
 * reads of open_jobs_browse on every /jobs load. A failed read of the sets still lets the count go out.
 *
 * @mutate src/hooks/useDashboardJobsCount.ts |     enabled,\n |
 * @mutate src/hooks/useDashboardFilters.ts |     savedOnlyJobIds: savedOnlyIdsKey,\n  }, exclusionsRead); |     savedOnlyJobIds: savedOnlyIdsKey,\n  });
 * @mutate src/hooks/useDashboardData.ts | exclusionsRead: !!ctx \|\| ctxStatus === "error", | exclusionsRead: !!ctx,
 */
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { blankComments } from "./helpers/blankNonCode";

const reads = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "neq", "or", "lte", "gte", "gt", "eq", "in", "not"]) q[m] = () => q;
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ count: 4, error: null, status: 200 }).then(ok);
  return { supabase: { from: () => { reads.n++; return q; } } };
});
import { useDashboardJobsCount } from "@/hooks/useDashboardJobsCount";

const base = {
  userId: "u1", selectedCategory: null, searchQuery: "", minBudget: "", maxBudget: "", urgentOnly: false, boostedOnly: false,
  expiresWithin: "", earlyAccessTier: null, blockedUserIds: [], dismissedJobIds: [], savedOnlyJobIds: null,
};

describe("the header count waits for the sets it leaves out", () => {
  it("one read, once the applied set is known", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result, rerender } = renderHook(
      ({ applied, read }) => useDashboardJobsCount({ ...base, appliedJobIds: applied }, read),
      { wrapper, initialProps: { applied: [] as string[], read: false } },
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(reads.n).toBe(0);
    rerender({ applied: ["j1"], read: true });
    await waitFor(() => expect(result.current.data).toBe(4));
    expect(reads.n).toBe(1);
  });

  it("both counts take the wait, and a failed read of the sets ends it", () => {
    const filters = blankComments(readFileSync("src/hooks/useDashboardFilters.ts", "utf8"));
    expect([...filters.matchAll(/= useDashboardJobsCount\(\{[\s\S]*?\}, exclusionsRead\);/g)].length).toBe(2);
    expect(blankComments(readFileSync("src/hooks/useDashboardData.ts", "utf8"))).toContain('exclusionsRead: !!ctx || ctxStatus === "error",');
    expect(blankComments(readFileSync("src/pages/home/Dashboard.tsx", "utf8")).match(/\bexclusionsRead\b/g)?.length).toBe(2);
  });
});
