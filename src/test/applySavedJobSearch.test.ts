/**
 * JOB-030: applying a saved Jobs search left When / Urgent / Boosted / hours on and never cleared its "N new".
 * applySavedJobSearch clears every filter first, sets the search's own, and marks it seen.
 * @mutate src/components/dashboard/applySavedJobSearch.ts | filters.clearFilters(); |
 */
import { describe, expect, it, vi } from "vitest";

const markSeen = vi.hoisted(() => vi.fn(async () => {}));
const invalidate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/savedSearches", () => ({ markSeen }));
vi.mock("@/components/savedSearches/SaveSearchSheet", () => ({ SAVED_SEARCHES_KEY: ["saved-searches"] }));
vi.mock("@/lib/queryClient", () => ({ queryClient: { invalidateQueries: invalidate } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { applySavedJobSearch } from "@/components/dashboard/applySavedJobSearch";

describe("applying a saved Jobs search (JOB-030)", () => {
  it("clears every other filter first, then sets its own, then marks it seen", async () => {
    const calls: string[] = [];
    const rec = (name: string) => (v?: unknown) => { calls.push(v === undefined ? name : `${name}:${String(v)}`); };
    const filters = {
      clearFilters: rec("clear"), setSearchQuery: rec("q"), setSearchOpen: rec("open"), setSelectedCategory: rec("cat"),
      setMinBudget: rec("min"), setMaxBudget: rec("max"), setLocationFilter: rec("loc"),
    };
    await applySavedJobSearch(filters, { id: "s1", query: "lawn", category: "yard", min_budget: 50, max_budget: null, radius_miles: 25 }, "u1");
    expect(calls[0]).toBe("clear");
    expect(calls).toEqual(["clear", "q:lawn", "open:true", "cat:yard", "min:50", "max:", "loc:nearby:25"]);
    expect(markSeen).toHaveBeenCalledWith("u1", "s1");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["saved-searches", "counts"] });
  });
});
