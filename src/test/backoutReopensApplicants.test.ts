/**
 * JOBS-12 (jobs audit 12-25, high): a hired Helpr backs out, and everyone else who applied can be hired again.
 *
 * THE DEFECT. complete_job_accept closed every other applicant 'rejected' with no reason the moment a Helpr accepted.
 * When that Helpr backed out the job reopened and those rows stayed closed for good: accept_application refused them,
 * apply_to_job refused them, and the banner told the poster to pick one of them.
 *
 * THE CLASS. A write that closes OTHER people's applications because of one person's hire must say so ('filled'), and
 * every way a booked job reopens must give those rows back. One trigger on jobs.status does the second half, so a new
 * reopen path is covered without knowing about it; this test fails if the trigger narrows or a new bulk close has no reason.
 *
 * Behaviour, on the real functions: src/test/pglite/backoutReopensApplicants.pglite.mjs (ALL PASS; 18 FAIL with --old).
 *
 * @mutate supabase/migrations/20261226064431_backout_reopens_the_applicants.sql |        SET status = 'rejected', closed_reason = 'filled', updated_at = now()\n |        SET status = 'rejected', updated_at = now()\n
 * @mutate supabase/migrations/20261226064431_backout_reopens_the_applicants.sql |   WHEN (NEW.status::text = 'open' AND OLD.status::text IS DISTINCT FROM 'open') |   WHEN (NEW.status::text = 'open' AND OLD.status::text = 'in_progress')
 * @mutate supabase/migrations/20261226064431_backout_reopens_the_applicants.sql |        SET status = 'pending', closed_reason = NULL\n |        SET closed_reason = NULL\n
 * JOBS-13 (review 12-26). Every poster-side kind of the back-out email asks job_reopen_state first, so "open to everyone"
 * and the waiting count are never said about a job nobody can be hired for.
 * JOBS-02 (review 12-26). Whatever takes the window off an open job for an offer keeps the whole of it aside first.
 * WITHDRAW, the class: a server function the POSTER runs that takes a Helpr off a job must do it under
 * app.trusted_ladder_write, or enforce_poster_jobs_money_lock refuses it on every paid job (rpc_poster_withdraw_offer did).
 *
 * @mutate supabase/migrations/20261226064431_backout_reopens_the_applicants.sql |     ELSIF public.job_reopen_state(OLD.id) = 'open' THEN |     ELSE
 * @mutate supabase/migrations/20261226064431_backout_reopens_the_applicants.sql |   IF v_job.date_window_end IS NOT NULL THEN\n    INSERT INTO |   IF false THEN\n    INSERT INTO
 * @mutate supabase/migrations/20261226064431_backout_reopens_the_applicants.sql |     PERFORM set_config('app.trusted_ladder_write', 'on', true);\n    UPDATE public.jobs\n       SET status = 'open',\n           helper_id = NULL,\n           response_deadline = NULL\n     WHERE id = p_job_id; |     UPDATE public.jobs\n       SET status = 'open',\n           helper_id = NULL,\n           response_deadline = NULL\n     WHERE id = p_job_id;
 */
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { newestTriggerText } from "./helpers/migrationTriggers";

const defs = effectiveDefs("supabase/migrations");
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");

/** Every UPDATE of applications that closes somebody OTHER than the person named. */
function bulkCloses(): { fn: string; set: string }[] {
  const out: { fn: string; set: string }[] = [];
  for (const [fn, d] of defs) {
    const sql = blankSqlComments(d.stmt).replace(/\s+/g, " ");
    for (const m of sql.matchAll(/UPDATE (?:public\.)?applications(?: a)? SET ([^;]*?) WHERE ([^;]*);/gi)) {
      if (/status = 'rejected'/.test(m[1]) && /helper_id IS DISTINCT FROM|helper_id <>/.test(m[2])) out.push({ fn, set: m[1] });
    }
  }
  return out;
}

describe("JOBS-12: a back-out gives the other applicants back", () => {
  it("every close of the other applicants says why, and a hire's says 'filled'", () => {
    expect(defs.size).toBeGreaterThan(500);
    const closes = bulkCloses();
    expect(closes.map((c) => c.fn)).toContain("complete_job_accept");
    expect(closes.filter((c) => !/closed_reason = '/.test(c.set)).map((c) => c.fn)).toEqual([]);
    expect(closes.find((c) => c.fn === "complete_job_accept")!.set).toContain("closed_reason = 'filled'");
  });

  it("one trigger puts them back on every reopen, before the back-out email counts them", () => {
    const trigger = newestTriggerText("supabase/migrations", "trg_jobs_a_reopen_filled_applications");
    expect(trigger.replace(/\s+/g, " ")).toMatch(/AFTER UPDATE OF status ON public\.jobs FOR EACH ROW WHEN \(NEW\.status::text = 'open' AND OLD\.status::text IS DISTINCT FROM 'open'\) EXECUTE FUNCTION public\.reopen_filled_applications\(\)/);
    // AFTER triggers on one event run in name order.
    expect("trg_jobs_a_reopen_filled_applications" < "trg_jobs_record_backout_notice").toBe(true);
    const fn = body("reopen_filled_applications");
    expect(fn).toMatch(/SET status = 'pending', closed_reason = NULL WHERE a\.job_id = NEW\.id AND a\.status = 'rejected' AND a\.closed_reason = 'filled'/);
    expect(fn).toContain("public.user_blocks");
    // A 7-day suspension counts while it lasts: they could be hired but not accept.
    expect(fn).toContain("p.ban_status IN ('banned', 'temp_banned', 'permanently_banned') AND (p.ban_status <> 'temp_banned' OR p.auto_suspended_until IS NULL OR p.auto_suspended_until > now())");
    // The payment stays where it is: this never touches a job or money.
    expect(fn).not.toMatch(/UPDATE public\.jobs|payment_status =/);
  });
});

describe("JOBS-13: the back-out email never promises a hire nobody can make", () => {
  it("picks its words from job_reopen_state, and counts applicants only for an open job, by the hire rules", () => {
    const fn = body("record_backout_notice");
    expect(fn).toContain("public.backout_notice_text_now(v_kind, v_actor_name, OLD.title, v_visit, public.job_reopen_state(OLD.id))");
    const open = fn.indexOf("ELSIF public.job_reopen_state(OLD.id) = 'open' THEN");
    expect(open).toBeGreaterThan(0);
    expect(fn.indexOf("still waiting for you to pick")).toBeGreaterThan(open);
    expect(fn).toMatch(/a\.suggested_date IS NULL THEN COALESCE\(public\.job_offer_cutoff\(v_job\.date_needed, v_job\.start_time\) > now\(\) \+ interval '15 minutes'/);
    // The same 15 minutes and 2 hours the two hires use.
    expect(body("accept_application")).toContain("v_cutoff <= now() + interval '15 minutes'");
    expect(body("accept_application_at_suggested_time")).toContain("< now() + interval '2 hours'");
    expect(body("job_day_can_be_booked")).toContain(">= now() + interval '2 hours'");
    const late = body("backout_notice_text_now");
    for (const kind of ["offer_expired", "helper_unconfirmed"]) expect(late).toContain(`WHEN p_kind = '${kind}' AND p_state = 'late'`);
  });
});

describe("JOBS-02: the whole week is kept aside while an offer is out", () => {
  it("both hires keep the first day, the time and the last day, before the day moves", () => {
    const suggested = body("accept_application_at_suggested_time");
    const kept = suggested.indexOf("IF v_job.date_window_end IS NOT NULL THEN INSERT INTO public.job_held_date_windows (job_id, first_day, first_start, window_end, offered_day, offered_start)");
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(suggested.indexOf("UPDATE public.jobs SET date_needed = v_date"));
    expect(body("clear_job_date_window")).toContain("INSERT INTO public.job_held_date_windows (job_id, first_day, first_start, window_end, offered_day, offered_start)");
    expect(body("restore_held_date_window")).toContain("SET date_needed = v_held.first_day, start_time = v_held.first_start, date_window_end = v_held.window_end");
    expect(newestTriggerText("supabase/migrations", "trg_jobs_a_restore_held_date_window").replace(/\s+/g, " ")).toMatch(/AFTER UPDATE OF status ON public\.jobs/);
    expect("trg_jobs_a_restore_held_date_window" < "trg_jobs_record_backout_notice").toBe(true);
  });
});

describe("a poster's own request that takes a Helpr off a paid job", () => {
  it("runs under the flag the money lock asks for", () => {
    expect(body("enforce_poster_jobs_money_lock")).toMatch(/changed_col = 'helper_id' AND NEW\.helper_id IS NULL AND current_setting\('app\.trusted_ladder_write', true\) = 'on'/);
    const found: string[] = [];
    const bare: string[] = [];
    for (const [fn, d] of defs) {
      const sql = blankSqlComments(d.stmt);
      // Run by the poster: it compares the job's customer to the caller, or acts for whichever party calls it.
      if (!/customer_id\s+IS DISTINCT FROM\s+(v_uid|auth\.uid\(\)|v_caller|v_me)/i.test(sql)) continue;
      for (const m of sql.matchAll(/UPDATE\s+(?:public\.)?jobs\b[^;]*?\bhelper_id\s*=\s*NULL\b[^;]*;/gi)) {
        found.push(fn);
        const flag = sql.slice(0, m.index).match(/set_config\('app\.trusted_ladder_write',\s*'(on|off)'/g)?.pop();
        if (!flag || !flag.includes("'on'")) bare.push(fn);
      }
    }
    expect(found).toContain("rpc_poster_withdraw_offer");
    expect(found.length).toBeGreaterThan(1);
    expect(bare).toEqual([]);
  });
});
