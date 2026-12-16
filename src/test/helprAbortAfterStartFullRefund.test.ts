/**
 * JOB-408 (audit 12-03, owner Q6 answer A): a Helpr's Cancel job after the start is treated like a no-show. The newest
 * helper_abort_job stamps jobs.no_show_reported_at (the key void-cancelled-payments and create-payment cancel_quote
 * read for the full refund) when it reopens a job at or past its start, closes the application 'helper_cancelled',
 * and tells the poster every cent comes back. Behaviour (real Postgres, RED on the old body):
 * src/test/pglite/helprAbortAfterStartFullRefund.pglite.mjs.
 *
 * @mutate supabase/migrations/20261215233411_helpr_abort_after_start_refunds_in_full.sql |          no_show_reported_at = CASE WHEN v_after_start THEN COALESCE(no_show_reported_at, now()) ELSE no_show_reported_at END, |          no_show_reported_at = no_show_reported_at,
 * @mutate supabase/migrations/20261215233411_helpr_abort_after_start_refunds_in_full.sql |          closed_reason = 'helper_cancelled' |          closed_reason = NULL
 */
import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

describe("a Helpr walking away after the start refunds the poster in full (JOB-408)", () => {
  const defs = effectiveDefs(join(process.cwd(), "supabase/migrations"));
  const def = defs.get("helper_abort_job");
  const fn = blankSqlComments(def?.stmt ?? "");

  it("the newest helper_abort_job stamps the no-show marker past the start, through the marker's own flag", () => {
    expect(fn.length).toBeGreaterThan(2000);
    // A job with no start time is due at its day's end (20261102100421), never "after the start" on its day.
    expect(fn).toMatch(/v_after_start := v_job\.date_needed IS NOT NULL\s+AND now\(\) >= \(CASE WHEN v_job\.start_time IS NULL THEN \(v_job\.date_needed \+ 1\) \+ '00:00'::time ELSE v_job\.date_needed \+ v_job\.start_time END\) AT TIME ZONE 'America\/Chicago'/);
    expect(fn).toMatch(/IF v_after_start THEN\s+PERFORM set_config\('app\.no_show_report_rpc', '1', true\);/);
    expect(fn).toContain("no_show_reported_at = CASE WHEN v_after_start THEN COALESCE(no_show_reported_at, now()) ELSE no_show_reported_at END,");
    // The flag is cleared right after the one UPDATE, as report_helper_no_show does.
    expect(fn).toMatch(/WHERE id = v_job\.id;\s+PERFORM set_config\('app\.no_show_report_rpc', '', true\);/);
    // The refund key also needs no confirmed Helpr: the reopen clears it.
    expect(fn).toContain("helper_confirmed_at = NULL,");
  });

  it("the close says why and the poster hears the full refund", () => {
    expect(fn).toMatch(/SET status = 'rejected',\s+closed_reason = 'helper_cancelled'/);
    expect(fn).toContain("you get every cent back, fees included.");
  });
});
