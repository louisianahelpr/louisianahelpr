import { report } from "@/lib/errorLogger";

/** The Browse filter setters a saved Jobs search restores (useDashboardFilters). */
export interface SavedSearchFilterSetters {
  clearFilters: () => void;
  setSearchQuery: (q: string) => void;
  setSearchOpen: (open: boolean) => void;
  setSelectedCategory: (c: string | null) => void;
  setMinBudget: (v: string) => void;
  setMaxBudget: (v: string) => void;
  setLocationFilter: (v: string) => void;
}

export interface AppliedSavedSearch {
  id: string;
  query: string | null;
  category: string | null;
  min_budget: number | null;
  max_budget: number | null;
  radius_miles: number | null;
}

/**
 * JOB-030 (audit 12-03): applying a saved search from Filters set q, category, price and radius but left When, Urgent,
 * Boosted and During my hours on, so the feed was not the saved search; and it never marked the search seen, so its
 * "N new" pill stayed. Every other filter is cleared first, then the search's own dimensions are set, then it is
 * marked seen (a failed mark only leaves the count as it was; the results still show).
 */
export function applySavedJobSearch(filters: SavedSearchFilterSetters, saved: AppliedSavedSearch, userId: string | undefined): Promise<void> {
  filters.clearFilters();
  // Restore EVERY dimension the search was saved with. Anything left out here comes back wider than the user saved
  // it, with nothing on screen to say so.
  filters.setSearchQuery(saved.query ?? "");
  // Open the search field when a query comes back, for the same reason useDashboardFilters opens it for `?q=`: a
  // restored query that is applied but invisible reads as a broken feed.
  if (saved.query) filters.setSearchOpen(true);
  filters.setSelectedCategory(saved.category);
  filters.setMinBudget(saved.min_budget ? String(saved.min_budget) : "");
  filters.setMaxBudget(saved.max_budget ? String(saved.max_budget) : "");
  // The radius round-trips through the same `nearby:<miles>` token the filter state uses.
  filters.setLocationFilter(saved.radius_miles ? `nearby:${saved.radius_miles}` : "");
  if (!userId) return Promise.resolve();
  // Loaded on use: the saved-search module (and its supabase reads) stays off Browse's first screen.
  return Promise.all([import("@/lib/savedSearches"), import("@/components/savedSearches/SaveSearchSheet"), import("@/lib/queryClient")])
    .then(async ([m, sheet, qc]) => {
      await m.markSeen(userId, saved.id);
      void qc.queryClient.invalidateQueries({ queryKey: [...sheet.SAVED_SEARCHES_KEY, "counts"] });
    })
    .catch((err: unknown) => {
      report(err, { tags: { source: "applySavedJobSearch.markSeen" } });
    });
}
