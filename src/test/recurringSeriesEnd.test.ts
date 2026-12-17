/**
 * A recurring series can be ENDED, and its schedule holds after hire.
 *
 * Measured on prod 2026-09-25 (rolled-back probe as poster-e2e on a hired seed
 * series): poster_cancel_job refuses a completed parent (not_cancellable) while
 * charge-recurring-visits keeps funding it, so nothing could stop the charges
 * after visit one; and the poster's PATCH of recurrence_weeks 4 -> 52 and of
 * date_needed/start_time landed (rows=1), which the cron turns into bookings the
 * Helpr never agreed to.
 *
 * Executable proof: src/test/pglite/recurringSeriesEnd.pglite.mjs (old state
 * RED, migration applied 3x GREEN). This file pins the shape in the NEWEST
 * definition of each object, so a later migration that drops a clause fails.
 *
 * The newest definitions of end_recurring_series, enforce_series_visit_within_end
 * and enforce_series_columns_client_lock live in 20260927012806 (split days);
 * enforce_ban_gate and the helper whitelist in 20260927012804.
 *
 * @mutate supabase/migrations/20261018024950_poster_fee_job_schedule_locked.sql | OR NEW.date_needed IS DISTINCT FROM OLD.date_needed | OR false
 * @mutate supabase/migrations/20261018024950_poster_fee_job_schedule_locked.sql |                  AND EXISTS (SELECT 1 FROM public.series_visit_holds h WHERE h.parent_job_id = OLD.id)); |                  AND false);
 * @mutate supabase/migrations/20261018024950_poster_fee_job_schedule_locked.sql |   AND (NEW.recurrence_weeks IS DISTINCT FROM OLD.recurrence_weeks | AND (false
 * @mutate supabase/migrations/20261018024950_poster_fee_job_schedule_locked.sql |   IF NEW.series_ended_on IS DISTINCT FROM OLD.series_ended_on THEN | IF false THEN
 * @mutate supabase/migrations/20260927012806_recurring_split_days.sql |   -- ── A Helpr leaves: their future dates go back (owner decision 6) ──────\n  IF v_uid IS DISTINCT FROM v_job.customer_id THEN |   IF false THEN
 * @mutate supabase/migrations/20260927012806_recurring_split_days.sql |  OR v_uid IS DISTINCT FROM v_job.helper_id) THEN | ) THEN
 * @mutate supabase/migrations/20260927012806_recurring_split_days.sql | REVOKE ALL ON FUNCTION public.end_recurring_series(uuid) FROM PUBLIC, anon; | REVOKE ALL ON FUNCTION public.end_recurring_series(uuid) FROM PUBLIC;
 * @mutate supabase/migrations/20260927012806_recurring_split_days.sql |   IF TG_OP = 'INSERT' AND v_ended IS NOT NULL THEN |   IF TG_OP = 'INSERT' AND v_ended IS NOT NULL AND NEW.date_needed > v_ended THEN
 * @mutate supabase/migrations/20260927012806_recurring_split_days.sql |    WHERE j.id = NEW.parent_job_id\n   FOR SHARE; |    WHERE j.id = NEW.parent_job_id;
 * @mutate supabase/migrations/20260927012804_recurring_series_end.sql |      AND current_setting('app.series_end_rpc', true) IS DISTINCT FROM '1' THEN |      THEN
 * @mutate src/components/series/JobSeriesCardControls.tsx | job.recurring_helper_id === userId && job.helper_id === userId && | job.recurring_helper_id === userId &&
 * @mutate supabase/migrations/20260927012806_recurring_split_days.sql |       SELECT v_job.recurring_helper_id WHERE v_job.recurring_helper_id = v_job.helper_id |       SELECT v_job.recurring_helper_id
 * @mutate supabase/functions/charge-recurring-visits/index.ts | .not("customer_id", "is", null) | .not("id", "is", null)
 * @mutate supabase/functions/charge-recurring-visits/index.ts | recurring_helper_id, helper_id, status, series_ended_on, payment_status, dispute_status, stripe_payment_intent_id, helper_fee_percent, helper_fee_flat_cents, poster_fee_flat_cents, platform_fee_percent", | recurring_helper_id, helper_id, status, payment_status, dispute_status, stripe_payment_intent_id, helper_fee_percent, helper_fee_flat_cents, poster_fee_flat_cents, platform_fee_percent",
 * @mutate supabase/functions/charge-recurring-visits/index.ts | Can't make it? Cancel this visit from My Jobs. | Can't make it? Release the date from My Jobs.
 * @mutate src/components/series/JobSeriesCardControls.tsx | <EndSeriesControl jobId={job.id} | <span data-x={job.id}
 * @mutate src/pages/posts/PostedJobSeriesControls.tsx | canEnd={job.status !== "cancelled" && !job.series_ended_on} | canEnd={false}
 */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { readdirSync } from "./helpers/trackedFiles";

const dir = "supabase/migrations";
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

/** The newest CREATE of `public.<name>(`, body included, comments blanked. */
function newestFunction(name: string): { file: string; body: string } {
  const header = `FUNCTION public.${name}(`;
  for (let i = files.length - 1; i >= 0; i--) {
    const sql = blankSqlComments(readFileSync(`${dir}/${files[i]}`, "utf8"));
    const at = sql.lastIndexOf(`CREATE OR REPLACE ${header}`);
    if (at < 0) continue;
    const tag = /AS\s+(\$[A-Za-z_]*\$)/.exec(sql.slice(at))?.[1];
    if (!tag) throw new Error(`${name}: no dollar-quote tag in ${files[i]}`);
    const open = sql.indexOf(tag, at);
    const close = sql.indexOf(tag, open + tag.length);
    return { file: files[i], body: sql.slice(at, close + tag.length) };
  }
  return { file: "", body: "" };
}

/** Every statement in the migrations, comments blanked, in order. */
const allSql = files.map((f) => blankSqlComments(readFileSync(`${dir}/${f}`, "utf8"))).join("\n");

describe("recurring series: end + schedule lock", () => {
  it("inventory: the objects exist in a migration", () => {
    const names = ["enforce_series_columns_client_lock", "enforce_series_visit_within_end", "end_recurring_series", "enforce_helper_jobs_column_whitelist", "enforce_ban_gate"];
    const found = names.filter((n) => newestFunction(n).body.length > 0);
    expect(found).toEqual(names);
    expect(found.length).toBeGreaterThan(3);
  });

  it("a hired series parent's schedule columns are client-locked", () => {
    const { body } = newestFunction("enforce_series_columns_client_lock");
    expect(body).toMatch(
      /IF OLD\.recurrence_days IS NOT NULL AND OLD\.parent_job_id IS NULL AND v_hired\s+AND \(NEW\.recurrence_weeks IS DISTINCT FROM OLD\.recurrence_weeks\s+OR NEW\.date_needed IS DISTINCT FROM OLD\.date_needed\s+OR NEW\.start_time IS DISTINCT FROM OLD\.start_time\s+OR NEW\.recurrence_end_date IS DISTINCT FROM OLD\.recurrence_end_date\) THEN\s+RAISE/,
    );
    // Hired = a Helpr on the parent OR anyone holding a date of a split series.
    expect(body).toMatch(/v_hired := OLD\.helper_id IS NOT NULL\s+OR \(OLD\.recurrence_days IS NOT NULL AND OLD\.parent_job_id IS NULL\s+AND EXISTS \(SELECT 1 FROM public\.series_visit_holds h WHERE h\.parent_job_id = OLD\.id\)\);/);
    expect(body).toMatch(/IF NEW\.series_ended_on IS DISTINCT FROM OLD\.series_ended_on THEN\s+RAISE/);
    expect(body).toMatch(/IF NEW\.series_ended_on IS NOT NULL THEN\s+RAISE/);
    // The trigger fires on every one of those columns (the newest CREATE TRIGGER).
    const triggers = [...allSql.matchAll(/CREATE TRIGGER trg_enforce_series_columns_client_lock\s+BEFORE INSERT OR UPDATE OF ([a-z_, ]+) ON public\.jobs/g)];
    const cols = (triggers.pop()?.[1] ?? "").split(",").map((c) => c.trim());
    for (const c of ["parent_job_id", "recurrence_days", "recurrence_weeks", "date_needed", "start_time", "recurrence_end_date", "series_ended_on"]) {
      expect(cols, `trigger column list is missing ${c}`).toContain(c);
    }
  });

  it("end_recurring_series: parties only, sets the flag the whitelist reads, not callable by anon", () => {
    const { body, file } = newestFunction("end_recurring_series");
    expect(body).toMatch(/SECURITY DEFINER/);
    // The poster ends it; anyone else must hold a future date or be the
    // standing Helpr still hired on the parent (20260927012806: a Helpr's call
    // LEAVES the series, owner decision 6).
    expect(body).toMatch(/IF v_uid IS DISTINCT FROM v_job\.customer_id THEN/);
    expect(body).toMatch(
      /IF cardinality\(v_mine\) = 0\s+AND \(v_uid IS DISTINCT FROM v_job\.recurring_helper_id OR v_uid IS DISTINCT FROM v_job\.helper_id\) THEN\s+RAISE EXCEPTION 'not_authorized'/,
    );
    expect(body).toMatch(/FOR UPDATE;/);
    expect(body).toContain("set_config('app.series_end_rpc', '1', true)");
    const mig = blankSqlComments(readFileSync(`${dir}/${file}`, "utf8"));
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.end_recurring_series(uuid) FROM PUBLIC, anon;");
    const wl = newestFunction("enforce_helper_jobs_column_whitelist").body;
    expect(wl).toMatch(/IF changed_col = 'series_ended_on'\s+AND current_setting\('app\.series_end_rpc', true\) = '1' THEN\s+CONTINUE;/);
  });

  it("a banned party can still end a series: the newest enforce_ban_gate passes under app.series_end_rpc", () => {
    const gate = newestFunction("enforce_ban_gate").body;
    expect(gate).toMatch(/AND current_setting\('app\.series_end_rpc', true\) IS DISTINCT FROM '1' THEN\s+RAISE EXCEPTION 'account_restricted'/);
    // The same-transaction ban carve-out survives the restatement.
    expect(gate).toContain("current_setting('app.ban_started_in_txn', true) IS DISTINCT FROM auth.uid()::text");
    const rpc = newestFunction("end_recurring_series").body;
    const on = rpc.indexOf("set_config('app.series_end_rpc', '1', true)");
    const off = rpc.indexOf("set_config('app.series_end_rpc', '0', true)");
    expect(on).toBeGreaterThan(rpc.indexOf("RAISE EXCEPTION 'not_authorized'"));
    // Only a recurring_helper_id still hired on the parent is notified.
    expect(rpc).toMatch(/SELECT v_job\.recurring_helper_id WHERE v_job\.recurring_helper_id = v_job\.helper_id/);
    expect(off).toBeGreaterThan(on);
  });

  it("no new visit of an ENDED series is inserted, whatever its date (DB belt, race-safe)", () => {
    const { body } = newestFunction("enforce_series_visit_within_end");
    expect(body).toMatch(/WHERE j\.id = NEW\.parent_job_id\s+FOR SHARE;/);
    // Review 2026-09-25: a date-bounded refusal let a GAP on or before the end
    // be funded after the series ended.
    expect(body).toMatch(/IF TG_OP = 'INSERT' AND v_ended IS NOT NULL THEN\s+RAISE EXCEPTION 'series_ended/);
    expect(body).not.toMatch(/NEW\.date_needed > v_ended/);
    expect(allSql).toMatch(/CREATE TRIGGER trg_series_visit_within_end\s+BEFORE INSERT ON public\.jobs/);
  });

  it("the cron scans only series with a poster, and reads series_ended_on", () => {
    const src = blankComments(readFileSync("supabase/functions/charge-recurring-visits/index.ts", "utf8"));
    const scan = src.slice(src.indexOf('scanAll<SeriesRow>("recurring series"'), src.indexOf("const seriesDefect"));
    expect(scan).toContain('.not("customer_id", "is", null)');
    expect(scan).toMatch(/select\(\s*"[^"]*\bseries_ended_on\b[^"]*"/);
    // An ended series funds nothing at all (not "nothing after the end date").
    expect(src).toMatch(/if \(parent\.series_ended_on\) \{\s+results\.skippedEnded\+\+;\s+continue;/);
  });

  it("the executable PGlite proof exists and runs this migration", () => {
    const probe = readFileSync("src/test/pglite/recurringSeriesEnd.pglite.mjs", "utf8");
    expect(probe).toContain('read("20260927012804_recurring_series_end.sql")');
    expect(probe).toContain("OLD STATE RED");
  });

  it("both parties have the control: the poster's series strip and the standing Helpr's card", () => {
    // The poster's card renders its series controls; they carry the strip's End.
    expect(blankComments(readFileSync("src/pages/posts/PostedJobCard.tsx", "utf8"))).toMatch(/<PostedJobSeriesControls job=\{job\}/);
    const posted = blankComments(readFileSync("src/pages/posts/PostedJobSeriesControls.tsx", "utf8"));
    // JOB-530 (audit 1216): the poster may end a running series whether or not a Helpr committed.
    expect(posted).toMatch(/<SeriesStrip[\s\S]*?canEnd=\{job\.status !== "cancelled" && !job\.series_ended_on\}/);
    const strip = blankComments(readFileSync("src/pages/posts/SeriesStrip.tsx", "utf8"));
    expect(strip).toMatch(/canEnd && !seriesEndedOn && next && \([\s\S]*?<EndSeriesControl/);
    // The Helpr's card renders the recurring footer row, which carries Leave.
    expect(blankComments(readFileSync("src/pages/jobs/appliedJobCard/HelperDoneBands.tsx", "utf8"))).toMatch(/job\.is_recurring && <HelperSeriesRow job=\{job\}/);
    const applied = blankComments(readFileSync("src/components/series/JobSeriesCardControls.tsx", "utf8"));
    // Review 2026-09-25: only the standing Helpr who is STILL hired on the parent.
    expect(applied).toMatch(/job\.recurring_helper_id === userId && job\.helper_id === userId[\s\S]{0,200}<EndSeriesControl jobId=\{job\.id\}/);
    const control = blankComments(readFileSync("src/components/series/EndSeriesControl.tsx", "utf8"));
    expect(control).toContain('supabase.rpc("end_recurring_series", { p_job_id: jobId })');
  });

  it("no notification promises a per-date release while nothing in the app writes recurring_visit_releases", () => {
    const tracked = execFileSync("git", ["ls-files", "src", "supabase/functions"], { encoding: "utf8" })
      .split("\n")
      .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.startsWith("src/test/") && f !== "src/integrations/supabase/types.ts");
    expect(tracked.length).toBeGreaterThan(100);
    const code = tracked.map((f) => [f, blankComments(readFileSync(f, "utf8"))] as const);
    const writers = code.filter(([, c]) => /from\(\s*["']recurring_visit_releases["']\s*\)\s*\.\s*(insert|upsert)/.test(c));
    const promises = code.filter(([, c]) => /release (the|this) (date|visit)/i.test(c)).map(([f]) => f);
    if (writers.length === 0) expect(promises).toEqual([]);
  });
});
