/**
 * Owner bug 11-03: the server dates a job with an OPEN continue day (job_continue_days status 'set', closed_at null) by
 * that day where it decides "late". Held on the NEWEST definitions (effectiveDefs: any dollar tag; comments blanked):
 *   - admin_stalled_job_queue returns the open SET day's date and start time for a job in progress, and leaves out a
 *     job whose SET day is today or still ahead (not stalled; it comes back once that day passes; lead 11-03);
 *   - sweep_no_show_alerts' CREW branch skips a crew job with an open SET day.
 * Behaviour: src/test/pglite/continuingJobServerDates.pglite.mjs (16 checks and 5 FAILs on prod bodies, measured 2026-11-03).
 */
// @mutate supabase/migrations/20261209233500_q4_67_review_followup.sql |     coalesce(c.new_date, j.date_needed), |     j.date_needed,
// @mutate supabase/migrations/20261217110600_crew_no_show_alert_names_real_button.sql |       -- Owner bug 11-03: a crew job with an open SET continue day is not asked about its passed first day.\n      AND NOT EXISTS (SELECT 1 FROM public.job_continue_days d | AND EXISTS (SELECT 1 FROM public.job_continue_days d
// @mutate supabase/migrations/20261209233500_q4_67_review_followup.sql |       AND ((d.status = 'set' AND d.closed_at IS NULL) OR d.status = 'lapsed') |       AND (d.status = 'set' OR d.status = 'lapsed')
// @mutate supabase/migrations/20261209233500_q4_67_review_followup.sql |     AND NOT (c.status = 'set' AND c.new_date IS NOT NULL AND c.new_date >= (now() AT TIME ZONE 'America/Chicago')::date) |     AND true
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
const flat = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "").replace(/\s+/g, " ");

describe("the server dates a continuing job by its open continue day (owner bug 11-03)", () => {
  it("reads the newest definitions (inventory floor)", () => {
    expect(defs.size).toBeGreaterThan(100);
    // Restated by 20261108214605 (owner #4): a day closed 'lapsed' by a missed-return report also dates the row;
    // restated again by 20261115185124_stalled_queue_drops_finished_jobs.sql (Q2789): the open list holds only jobs still in the trap.
    // and by 20261209233500_q4_67_review_followup.sql (Q4-67 JOB-288): a poster-only stamp stays on the open list.
    expect(defs.get("admin_stalled_job_queue")?.file).toBe("20261209233500_q4_67_review_followup.sql");
    // JOB-407 (20261206163414) restated it: the solo branch also takes auto-started hired jobs; the crew branch is verbatim.
    expect(defs.get("sweep_no_show_alerts")?.file).toBe("20261217110600_crew_no_show_alert_names_real_button.sql");
  });

  it("the admin stalled queue returns the open SET day's date and start for a job in progress", () => {
    const q = flat("admin_stalled_job_queue");
    expect(q).toContain("coalesce(c.new_date, j.date_needed)");
    expect(q).toContain("CASE WHEN c.new_date IS NOT NULL THEN c.new_start_time ELSE j.start_time END");
    expect(q).toContain("WHERE d.job_id = j.id AND j.status = 'in_progress' AND ((d.status = 'set' AND d.closed_at IS NULL) OR d.status = 'lapsed')");
    expect(q).toContain("public.has_role(auth.uid(), 'admin')");
    expect(q).toContain("AND NOT (c.status = 'set' AND c.new_date IS NOT NULL AND c.new_date >= (now() AT TIME ZONE 'America/Chicago')::date)");
  });

  it("the crew no-show branch skips a crew with an open SET day; so does the solo branch, now that it reads in_progress", () => {
    const s = flat("sweep_no_show_alerts");
    expect(s).toContain(
      "AND NOT EXISTS (SELECT 1 FROM public.job_continue_days d WHERE d.job_id = j.id AND d.status = 'set' AND d.closed_at IS NULL)",
    );
    // JOB-407 (audit 12-03): auto_start_due_jobs moves a hired job to in_progress at its start, so 'accepted' alone
    // never matched a hired job at +30 min. The solo branch takes both, and (being in_progress) skips an open SET day
    // like the crew branch: two NOT EXISTS clauses.
    expect(s).toContain("AND j.status IN ('accepted', 'in_progress')");
    expect(s.split("AND NOT EXISTS (SELECT 1 FROM public.job_continue_days d WHERE d.job_id = j.id AND d.status = 'set' AND d.closed_at IS NULL)").length - 1).toBe(2);
  });
});
