import { ilikeContains } from "@/lib/postgrestIlike";
import { categoriesMatchingSearch } from "@/lib/jobCategories";

/** Which result group /search shows (board 89's chips). */
export type SearchSection = "all" | "jobs" | "declutter" | "shops";

/**
 * A PostgREST `ilike` pattern that matches the typed words as literal text.
 * `%` and `_` are LIKE wildcards and `\` is its escape, so each is escaped;
 * a search for "50%" finds "50%", not everything. PostgREST also reads `*` as
 * `%` in a like/ilike value, and has no escape for it, so `*` becomes a space. Commas and parentheses are
 * safe here because the pattern goes through `.ilike()`, not an `or=` string.
 */
export function likePattern(q: string): string {
  return `%${q.trim().replace(/\*/g, " ").replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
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
  return `title.ilike.${q},description.ilike.${q}${cats.length ? `,category.in.(${cats.join(",")})` : ""}`;
}
