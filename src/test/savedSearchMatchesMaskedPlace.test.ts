/**
 * A search never confirms a job's street (review N1 leftovers): the place a member typed is compared with the masked
 * address, in every database function that reads saved_searches.location_keyword, and Browse search reads
 * open_jobs_browse, whose location is masked. Behaviour: src/test/pglite/savedSearchNeverConfirmsAStreet.pglite.mjs.
 *
 * @mutate supabase/migrations/20261228144647_saved_searches_match_the_town_not_the_street.sql | $q$strpos(lower(COALESCE(public.mask_job_location(NEW.location), '')), lower(s.location_keyword))$q$ | $q$strpos(lower(COALESCE(NEW.location, '')), lower(s.location_keyword))$q$
 * @mutate supabase/migrations/20261228144647_saved_searches_match_the_town_not_the_street.sql | '^(rue\|calle\| | '^(calle\|
 */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const defs = effectiveDefs("supabase/migrations");

it("every function that matches a typed place matches the masked address", () => {
  const readers = [...defs].map(([n, d]) => [n, blankSqlComments(d.stmt)] as const).filter(([, b]) => /strpos\([^\n]*location_keyword/.test(b));
  expect(readers.length).toBeGreaterThan(1);
  expect(readers.map(([n]) => n).sort()).toEqual(["notify_saved_searches_on_new_job", "saved_search_new_counts"]);
  for (const [name, body] of readers) {
    for (const line of body.split("\n").filter((l) => /strpos\([^\n]*location_keyword/.test(l))) expect(line, name).toMatch(/mask_job_location\((NEW|j)\.location\)/);
  }
});

it("the place label refuses a street whose kind comes first", () => {
  expect(blankSqlComments(defs.get("job_place_label")?.stmt ?? "")).toContain("'^(rue|calle|avenida|avenue|ave|highway|hwy|route|rte|camino)\\M'");
});

it("Search and Browse read the masked view, never the jobs table", () => {
  for (const f of ["src/pages/search/SearchPage.tsx", "src/hooks/useDashboardJobsCount.ts"]) {
    const src = blankComments(readFileSync(f, "utf8"));
    expect(src, f).toContain('from("open_jobs_browse")');
    expect(src, f).not.toMatch(/from\("jobs"\)/);
  }
});
