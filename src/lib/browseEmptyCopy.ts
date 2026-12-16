/**
 * The Jobs Browse empty state's words when filters (or a search) leave nothing,
 * for the signed-in feed (BrowseTasksFeed) and the guest one (DashboardGuest).
 *
 * Cowork design audit 2026-10-20, J10: a typed search with no hits said "No
 * jobs match your filters." and offered "Clear Filters", although the person
 * had set no filter, only typed a word. A search is named as a search, with the
 * word they typed, and its way out is "Clear search".
 * Guard: src/lib/browseEmptyCopy.test.ts.
 *
 * Walk 12-1 (FINDINGS.md:235): every line here was English in Spanish. Each goes through wordInLang (pub.browse.* in
 * enPublic.ts / esPublic.ts), so English reads exactly as before and a Spanish reader gets Spanish.
 */
import { wordInLang } from "@/lib/i18n/inLang";

export interface BrowseEmptyInputs {
  searchQuery: string;
  /** useDashboardFilters' count, which counts a typed search as one filter. */
  activeFilterCount: number;
  nearbyActive: boolean;
  currentMiles: number;
  /** The next round rung (nextRadiusRung), or null past 50 mi: the next step is every distance (JOB-039). */
  nextMiles: number | null;
}

/**
 * JOB-039 (audit 12-03): the radius rungs the Distance chips offer (5/10/25/50). Past 50 there is no chip, so the next
 * step is every distance, never "Widen to 100 mi" (a value no chip shows as selected).
 */
const RADIUS_RUNGS = [5, 10, 25, 50] as const;
export function nextRadiusRung(currentMiles: number): number | null {
  return RADIUS_RUNGS.find((r) => r > currentMiles) ?? null;
}

export interface BrowseEmptyCopy {
  title: string;
  body: string;
  /** The label of the button that clears what is narrowing the feed. */
  clearLabel: string;
}

export function browseFilteredEmptyCopy(i: BrowseEmptyInputs): BrowseEmptyCopy {
  const q = i.searchQuery.trim();
  const searchOnly = !!q && i.activeFilterCount <= 1;
  if (searchOnly) {
    return {
      title: wordInLang("pub.browse.searchTitle", `No jobs match “${q}”.`, { q }),
      body: wordInLang("pub.browse.searchBody", "Try another word, or clear the search to see all open work."),
      clearLabel: wordInLang("pub.browse.clearSearch", "Clear search"),
    };
  }
  if (i.nearbyActive && !q) {
    return {
      title: wordInLang("pub.browse.nearTitle", `No jobs within ${i.currentMiles} mi of you.`, { n: i.currentMiles }),
      body: i.nextMiles === null
        ? wordInLang("pub.browse.nearBodyAll", "Show every distance to see every open job.")
        : wordInLang("pub.browse.nearBody", `Try ${i.nextMiles} mi, or show every distance.`, { next: i.nextMiles }),
      clearLabel: wordInLang("pub.browse.clearFilters", "Clear filters"),
    };
  }
  return {
    title: q
      ? wordInLang("pub.browse.searchFiltersTitle", `No jobs match “${q}” with your filters.`, { q })
      : wordInLang("pub.browse.filtersTitle", "No jobs match your filters."),
    body: wordInLang("pub.browse.filtersBody", "Try a different category, a wider time window, or clearing a filter."),
    clearLabel: wordInLang("pub.browse.clearFilters", "Clear filters"),
  };
}

/**
 * Owner 2026-11-13: Jobs Browse's chips row shows all 8 Post a job groups, so a chip can name a group with no open job in
 * it. When that group is the ONLY thing narrowing the feed (no search, no other filter), the empty state reads like
 * the unfiltered one, for that group ("No Yard jobs near you yet." with Post a job + Notify me), not "No jobs match
 * your filters." with a Clear button. Returns null when anything else narrows the feed (then the filtered copy above).
 * `groupId` names the group in Spanish (postJob.group.<id>, Post a job's own words); English keeps `groupLabel`.
 * Guard: src/test/jobsCategoryChipsRow.test.tsx.
 */
export function browseGroupEmptyTitle(i: { groupLabel: string | null; groupId?: string | null; activeFilterCount: number; searchQuery: string }): string | null {
  if (!i.groupLabel || i.activeFilterCount !== 1 || i.searchQuery.trim()) return null;
  const group = i.groupId ? wordInLang(`postJob.group.${i.groupId}`, i.groupLabel) : i.groupLabel;
  // JOB-039: "right now", not "near you yet": the list is statewide when no distance is set.
  return wordInLang("pub.browse.groupTitle", `No ${i.groupLabel} jobs right now.`, { group });
}
