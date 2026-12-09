import { categoriesMatchingSearch } from "@/lib/jobCategories";
import { ilikeContains } from "@/lib/postgrestIlike";

/**
 * Does a job match what someone typed in "Search jobs"? The ONE rule the Browse list (useDashboardFilters) and the map
 * (mapFilter) share: the title, the description, a category whose name holds the words ("yard" finds Yard work,
 * A2-C22), or the town and parish printed on every card. Fix queue 12-03 JOB-002: a newcomer types the town on the
 * card ("Houma") and used to get "No jobs match". The server reads (useDashboardJobsCount, /search) send the same
 * five fields through jobSearchOr (below). `location` here is the masked "City, State"
 * the browse view and the map RPC return, never a street address.
 * Guard: src/test/fixQueue1203/q3-27.test.tsx.
 */
export function browseSearchMatches(
  job: { title: string; description?: string | null; category: string; location?: string | null; parish?: string | null },
  query: string,
  searchCategories: readonly string[] = categoriesMatchingSearch(query),
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    job.title.toLowerCase().includes(q)
    || (job.description ?? "").toLowerCase().includes(q)
    || searchCategories.includes(job.category)
    || (job.location ?? "").toLowerCase().includes(q)
    || (job.parish ?? "").toLowerCase().includes(q)
  );
}

/**
 * The jobs search predicate, the same one Browse's header count sends (useDashboardJobsCount): the typed text in the
 * title or the description, or a category whose name holds it ("yard" finds Yard work, A2-C22). Fix queue 12-03
 * JOB-006 / FTU-0195: /search used to look in the title only, so "yard" found nothing Browse listed. A quoted value
 * (ilikeContains, Q2350), so a comma or ")" typed in the search cannot break the `.or()` list.
 * Parity guard: src/test/fixQueue1203/q1-09-search.test.tsx.
 */
export function jobSearchOr(raw: string): string {
  const q = ilikeContains(raw.trim());
  const cats = categoriesMatchingSearch(raw);
  // JOB-002: the town and parish printed on every card too ("Houma"). The browse view masks location to "City, State".
  return `title.ilike.${q},description.ilike.${q},location.ilike.${q},parish.ilike.${q}${cats.length ? `,category.in.(${cats.join(",")})` : ""}`;
}
