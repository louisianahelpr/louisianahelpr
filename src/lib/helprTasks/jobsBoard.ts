/**
 * OWN-6 (owner, Dec 11: "Yes, show in both"): which of the open deliveries the Deliver tab lists also show on the Jobs
 * list, for the filters that are on. The list itself is fetchOpenTasks (helpr_tasks_open_near), so the server has
 * already decided who may see each one; this only keeps a Jobs filter from showing a delivery it did not ask for.
 *
 * A delivery has an area, a size and a pay, and none of a job's other facts (a day, urgent, boosted, hours, a parish).
 * So: no filter, the search words, the distance, and the category delivery sits in can match one; any other filter on
 * means "jobs like this", and no delivery shows.
 */
import { browseSearchMatches } from "@/lib/browseSearch";
import { categoryFilterMatches } from "@/lib/jobCategoryGroups";
import type { useDashboardFilters } from "@/hooks/useDashboardFilters";
import type { OpenTask } from "@/lib/helprTasks/api";

export type JobsBoardFilters = Pick<
  ReturnType<typeof useDashboardFilters>,
  "searchQuery" | "selectedCategory" | "activeFilterCount" | "nearbyMiles" | "nearbyApplied" | "nearbyUnavailable"
>;

/** False when a filter is on that no delivery can answer, so the deliveries are not even read. */
export function deliveriesFitFilters(f: JobsBoardFilters, savedOnly: boolean): boolean {
  if (savedOnly || !categoryFilterMatches(f.selectedCategory, "delivery")) return false;
  const answered = (f.searchQuery ? 1 : 0) + (f.selectedCategory ? 1 : 0) + (f.nearbyMiles !== null && !f.nearbyUnavailable ? 1 : 0);
  return f.activeFilterCount <= answered;
}

/** The deliveries the search words and the distance keep, in the order the server sent them. */
export function deliveriesForJobs(tasks: readonly OpenTask[], f: JobsBoardFilters): OpenTask[] {
  return tasks.filter((t) => {
    if (f.nearbyApplied && f.nearbyMiles !== null && (t.miles_to_pickup === null || t.miles_to_pickup > f.nearbyMiles)) return false;
    return browseSearchMatches({ title: t.title, category: "delivery", location: `${t.pickup_area} ${t.dropoff_area}` }, f.searchQuery ?? "");
  });
}
