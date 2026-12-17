/**
 * JOB-501 and the accept half of JOB-500 (audit 12-03): a series Helpr who holds dates keeps the series after the
 * first hire, and a split-days series keeps its other applicants to offer dates to. Reads the NEWEST definitions.
 * Behaviour (real Postgres, RED on the old bodies): src/test/pglite/seriesDateHoldersKeepTheSeries.pglite.mjs.
 *
 * @mutate supabase/migrations/20261216234836_job160_applicant_reads_no_poster_fees.sql |                WHERE h.parent_job_id = j.id AND h.helper_id = v_uid AND h.visit_date >= (now() AT TIME ZONE 'America/Chicago')::date |               WHERE false
 * @mutate supabase/migrations/20261215234942_series_date_holders_keep_the_series.sql |   IF v_split THEN |   IF false THEN
 * @mutate supabase/migrations/20261215234942_series_date_holders_keep_the_series.sql |        AND NOT EXISTS (SELECT 1 FROM public.series_visit_holds h |        AND true OR NOT EXISTS (SELECT 1 FROM public.series_visit_holds h
 */
import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

describe("a series date holder keeps the series (JOB-501, JOB-500)", () => {
  const defs = effectiveDefs(join(process.cwd(), "supabase/migrations"));
  const list = blankSqlComments(defs.get("get_jobs_for_my_applications")?.stmt ?? "");
  const accept = blankSqlComments(defs.get("complete_job_accept")?.stmt ?? "");

  it("the Working read lists the parent to a Helpr holding a future date or a date offer", () => {
    expect(list.length).toBeGreaterThan(2000);
    expect(list).toMatch(/FROM public\.series_visit_holds h\s+WHERE h\.parent_job_id = j\.id AND h\.helper_id = v_uid AND h\.visit_date >= \(now\(\) AT TIME ZONE 'America\/Chicago'\)::date/);
    expect(list).toMatch(/FROM public\.series_date_offers o\s+WHERE o\.parent_job_id = j\.id AND o\.helper_id = v_uid/);
    // The address stays masked by the same rule as for any applicant.
    expect(list).toContain("CASE WHEN e.ok THEN j.location ELSE public.mask_job_location(j.location) END");
  });

  it("the accept keeps a split-days series' applicants and never turns down a date holder", () => {
    expect(accept.length).toBeGreaterThan(1000);
    expect(accept).toMatch(/v_split := COALESCE\(v_job\.series_split_ok, false\) AND COALESCE\(v_job\.is_recurring, false\) AND v_job\.parent_job_id IS NULL;\s+IF v_split THEN/);
    expect(accept).toContain("is filled. You may still be offered other dates.");
    expect(accept).toMatch(/AND NOT EXISTS \(SELECT 1 FROM public\.series_visit_holds h\s+WHERE h\.parent_job_id = p_job_id AND h\.helper_id = applications\.helper_id AND h\.visit_date >= \(now\(\) AT TIME ZONE 'America\/Chicago'\)::date\)/);
    expect(accept).toMatch(/AND NOT EXISTS \(SELECT 1 FROM public\.series_date_offers o\s+WHERE o\.parent_job_id = p_job_id AND o\.helper_id = applications\.helper_id\)/);
  });
});
