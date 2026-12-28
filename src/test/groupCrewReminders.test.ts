import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

/**
 * THE CLASS: a cron or a count that finds "the booked Helpr" through
 * jobs.helper_id and never reads the roster.
 *
 * A crew has no lead (Q407, 20260925154606): jobs.helper_id is NULL on every
 * group job, so `j.helper_id IS NOT NULL` skips every crew and
 * `j.helper_id = <user>` never counts a crew member's job. Before
 * 20260927012241 (docs/OPEN.md Q728) that meant no day-of, start or no-show
 * message to any crew member, no auto-start, and crew jobs missing from every
 * completed count (red on the before state:
 * src/test/pglite/groupCrewReminders.pglite.mjs R1-R5).
 *
 * The inventory below is EXACT and two-way, read from the effective
 * definitions: every function that matches the pattern without reading
 * group_job_helpers is listed with why a crew does not need it (or which Q line
 * owns building it). A new one fails here until someone decides; a fixed one
 * fails until it is taken off.
 */

// @mutate supabase/migrations/20261228101502_job_day_notices_one_rule.sql |      AND j.is_group_job IS TRUE\n      AND j.status IN ('open', 'accepted')\n      AND j.date_needed IS NOT NULL\n      AND EXISTS | AND false\n      AND j.status IN ('open', 'accepted')\n      AND j.date_needed IS NOT NULL\n      AND EXISTS
// @mutate supabase/migrations/20261102100421_no_start_time_job_is_due_at_the_end_of_its_day.sql |          OR (j.is_group_job IS TRUE\n             AND EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id IS NOT NULL)\n             AND NOT EXISTS |          OR (false\n             AND EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id IS NOT NULL)\n             AND NOT EXISTS
// @mutate supabase/migrations/20261102100421_no_start_time_job_is_due_at_the_end_of_its_day.sql |                               WHERE g.job_id = j.id AND g.helper_id IS NOT NULL AND g.helper_confirmed_at IS NULL)) |                               WHERE false))
// @mutate supabase/migrations/20261030015205_test_data_never_counts.sql |   JOIN public.jobs j\n    ON j.status = 'completed'\n   AND (j.helper_id = u.id\n        OR (j.is_group_job IS TRUE AND EXISTS ( |   JOIN public.jobs j\n    ON j.status = 'completed'\n   AND (j.helper_id = u.id\n        OR (false AND EXISTS (
// @mutate supabase/migrations/20260927012241_group_crew_reminders_and_counts.sql | REVOKE ALL ON FUNCTION public.get_helper_completed_counts(uuid[]) FROM PUBLIC, anon; | REVOKE ALL ON FUNCTION public.get_helper_completed_counts(uuid[]) FROM PUBLIC;
// @mutate supabase/migrations/20261217110740_profile_star_histogram.sql | JOIN public.jobs j ON j.id = g.job_id AND j.is_group_job IS TRUE AND j.status = 'completed'\n      AND j.is_seed | JOIN public.jobs j ON j.id = g.job_id AND false\n      AND j.is_seed
// @mutate supabase/migrations/20261217110740_profile_star_histogram.sql |     FROM worked w\n    WHERE w.customer_id IS NOT NULL | FROM target t JOIN public.jobs j ON j.helper_id = t.user_id CROSS JOIN LATERAL (SELECT t.user_id, j.customer_id) w\n    WHERE w.customer_id IS NOT NULL
// @mutate supabase/migrations/20261228054724_earnings_export_by_pay_day.sql |       WHERE p.job_id = j.id AND p.helper_id = g.helper_id AND p.status IN ('paid', 'reversed')\n |       WHERE false\n
// @mutate supabase/migrations/20261030015205_test_data_never_counts.sql |            OR (j.is_group_job IS TRUE AND EXISTS (\n                 SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id = p_helper_id))) |            OR (false AND EXISTS (\n                 SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id = p_helper_id)))
// @mutate supabase/migrations/20261030015205_test_data_never_counts.sql |       OR (j.is_group_job IS TRUE AND EXISTS (\n            SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id = p.user_id)) |       OR (false AND EXISTS (\n            SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id = p.user_id))
// @mutate supabase/migrations/20261102070622_late_cancel_notice_whole_dollars.sql |         OR (j.is_group_job IS TRUE\n            AND j.status::text IN ('completed', 'cancelled') |         OR (false\n            AND j.status::text IN ('completed', 'cancelled')

// @mutate supabase/migrations/20261221203030_block_quote_and_unaccepted_offer_reopens.sql |          OR (j.customer_id = p_blocked AND g.helper_id = v_user) |          OR false
// @mutate supabase/migrations/20261221203030_block_quote_and_unaccepted_offer_reopens.sql |     DELETE FROM public.group_job_helpers WHERE id = v_crew.slot_id; |     PERFORM 1;
// @mutate supabase/migrations/20261221203030_block_quote_and_unaccepted_offer_reopens.sql |           p_violation_type            => 'cancel_with_helper',\n          p_description               => 'Removed |           p_violation_type            => 'x',\n          p_description               => 'Removed
// @mutate supabase/migrations/20261221203030_block_quote_and_unaccepted_offer_reopens.sql |       ELSIF v_member_fee > 0 THEN |       ELSIF false THEN
// @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql |        AND g.response_deadline < now()\n  LOOP |        AND false\n  LOOP
// @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql |       DELETE FROM public.group_job_helpers WHERE id = v_slot.slot_id; |       PERFORM 1;
// @mutate supabase/migrations/20261103025348_crew_seat_takes_helpr_schedule_lock.sql |      SET response_deadline = v_crew_deadline |      SET response_deadline = NULL
// @mutate supabase/migrations/20261005172453_crew_block_and_unanswered_spot.sql |     'proof_after_urls',\n    'response_deadline'\n  ]; |     'proof_after_urls'\n  ];
// @mutate supabase/migrations/20261103025348_crew_seat_takes_helpr_schedule_lock.sql | v_crew_deadline := LEAST(GREATEST(LEAST(COALESCE(p_deadline, now() + interval '48 hours'), now() + interval '48 hours'), now() + interval '55 minutes'), v_cutoff); | v_crew_deadline := p_deadline;
// @mutate supabase/migrations/20261221203030_block_quote_and_unaccepted_offer_reopens.sql |        WHERE r.role = 'admin'\n         AND v_new_block;\n      v_settled := v_settled \|\| jsonb_build_object('job_id', v_crew.id |        WHERE r.role = 'admin';\n      v_settled := v_settled \|\| jsonb_build_object('job_id', v_crew.id
// @mutate supabase/migrations/20261217110540_crew_roster_update_revoked_and_arrival_needs_on_the_way.sql |   IF v_row.helper_confirmed_at IS NULL THEN\n    RAISE EXCEPTION 'helper_not_confirmed' USING ERRCODE = '23514',\n      HINT = 'Confirm the job before marking arrival.'; |   IF false THEN\n    RAISE EXCEPTION 'helper_not_confirmed' USING ERRCODE = '23514',\n      HINT = 'Confirm the job before marking arrival.';
// @mutate supabase/functions/auto-expire-jobs/index.ts |       .not("is_group_job", "is", true)\n      .lte("date_needed", tomorrow) |       .lte("date_needed", tomorrow)
const root = resolve(__dirname, "../..");
const MIGRATIONS = resolve(root, "supabase/migrations");
const THIS = "20260927012241_group_crew_reminders_and_counts.sql";
/** Q731 + Q729 (2026-10-05): the last helper_id-only readers a crew needs. */
const CREW_COUNTS = "20261005171601_crew_counts_exports_and_ban_alert.sql";
// Q2093 (2026-10-18, 20261018050953) restated the ban settlement (offer notices wait for the money).
/** Q1979 (2026-11-02) restates the ban settlement again (the late-cancel notice in whole dollars; roster reads unchanged). */
const Q1979 = "20261102070622_late_cancel_notice_whole_dollars.sql";
/** Q2082 (b) (2026-10-19) restated the export (the Helpr-fault fee added back), and Q2083 part 2
 *  (2026-11-02) again (only the Taxable/Exempt column reads the poster's tax answer; roster reads unchanged). */
const Q2082B = "20261228054724_earnings_export_by_pay_day.sql"; // MOQ-09 restates it (the day the pay was sent; roster reads unchanged)
/** Q729 + Q1282 (2026-10-05): a block, and an unanswered spot, reach a crew member. */
const CREW_BLOCK = "20261005172453_crew_block_and_unanswered_spot.sql";
const EFFECTIVE = effectiveDefs(MIGRATIONS);
const body = (name: string) => blankSqlComments(EFFECTIVE.get(name)?.stmt ?? "");

/** Booked-job selection or a per-Helpr count through jobs.helper_id. */
const SINGLE_HELPER_SELECT =
  /\bj\.helper_id IS NOT NULL\b|\bj\.helper_id\s*=\s*(?:_user_id|p_user_id|t\.user_id|p\.user_id|ANY\s*\(\s*p_user_ids\s*\)|_helper_id|p_helper_id|u\.id|u\.user_id)\b/i;

const NOT_FOR_A_CREW: Record<string, string> = {
  close_moot_backout_notices: "back-out notices are one-Helpr only: record_backout_notice returns early for a crew job (is_group_job), so no crew notice exists to close (JOB-438)",
  declutter_order_move_helpr_booked: "no reminder and no count: it tells a sale's seller whether the buyer's moving job has one hired Helpr. A crew move answers false, so its seller gets no line on the card (FTU-0986)",
  get_payout_batch_job_ids: "admin single-helper release batches (release-payout refuses a crew); a crew is paid only by process-scheduled-payouts' fan-out",
  get_payout_batches: "admin single-helper release batches (release-payout refuses a crew); a crew is paid only by process-scheduled-payouts' fan-out",
  my_confirm_deadlines: "one-Helpr jobs only: a crew owes no day-of confirm (A3-51) and is never reposted, so it has no such deadline (20261228154117)",
  sweep_come_back_reminders: "one-Helpr jobs only: a refund request, whose come-back it reminds of, is refused on a crew (rpc_request_refund, 20261021102943)",
  sweep_job_continue_day_reminders: "one-Helpr jobs only: propose_job_continue_day refuses a crew job (is_group_job), so no continue day ever names a crew (20261101231015)",
  sweep_confirm_reminders_and_repost: "one-Helpr jobs only by design (owner 2026-10-08 answer 1): a crew's members confirm on their own roster rows and their unconfirmed spots expire per member (expire_unanswered_offers, Q1409)",
};

describe("a crew gets its reminders, auto-start and counts (Q728)", () => {
  it("every function that finds the booked Helpr through jobs.helper_id either reads the roster or is classified", () => {
    const found = [...EFFECTIVE.entries()]
      .filter(([, d]) => {
        const b = blankSqlComments(d.stmt);
        return SINGLE_HELPER_SELECT.test(b) && !/group_job_helpers/i.test(b);
      })
      .map(([n]) => n)
      .sort();
    expect(found.length).toBeGreaterThan(1);
    expect(found, "an unclassified helper_id-only cron or count: give a crew its roster version, or classify it").toEqual(
      Object.keys(NOT_FOR_A_CREW).sort(),
    );
    // Inventory floor for the fixed side: these read the roster now.
    const fixed = [
      "sweep_dayof_confirm_reminders", "sweep_job_start_reminders", "sweep_no_show_alerts", "auto_start_due_jobs",
      "get_helper_completed_counts", "get_public_profile_stats",
    ];
    for (const fn of fixed) {
      const b = body(fn);
      expect(b, `${fn} is gone`).not.toHaveLength(0);
      expect(b, `${fn} no longer reads the roster`).toMatch(/group_job_helpers/);
      // 20261007033530 (Q552) restates get_public_profile_stats with its seed clauses only;
      // 20261015051301 (Declutter row 45) adds Declutter reviews to visible_reviews only.
      // 20261021074131 (ID badge = Stripe Identity only) changes the identity verdict only.
      // 20261029173937 (A2-C40) restates sweep_no_show_alerts with its copy only (the start time, "Helpr").
      // 20261030015205 (b62) restates get_public_profile_stats and get_helper_completed_counts with the
      // test-data exclusion only (test data never counts in any number).
      // 20261031234653 (owner 10-31) leaves an unfilled expired listing out of cancelled_jobs only.
      // 20261102040000 (A3-75) leaves a Declutter review an admin removed out of the rating only.
      // 20261105171508 (owner 11-05, L4) leaves a review between one person's own accounts out of the rating only.
      // 20261208040000 (Q4-34 DEC-498) leaves a Declutter sale refunded in full out of the rating only.
      // 20261102100421 (Q2588) restates auto_start_due_jobs with a no-start-time job due at its day's end only.
      // 20261103214229 (owner bug 11-03) restates sweep_no_show_alerts with the crew branch skipping a crew with an
      // open SET continue day only (the roster reads are unchanged).
      // 20261110205345 (audit 11-10 F508) restates sweep_dayof_confirm_reminders with shorter crew titles only.
      // 20261110224500 (audit 11-10 F477) restates it with the job's day and time in the reminder bodies only.
      // 20261203154839 (JOB-605, audit 12-03) restates it: the crew rows become a heads-up and the crew poster's
      // T-12h "haven't confirmed" pass is gone (a crew owes no day-of confirm); the roster reads are unchanged.
      // 20261203192005 (Q4-08, audit 12-03) restates it: the single-booking passes name the deadline and the Helpr, and
      // lose the 24-hour accept grace; the crew pass 1c and its roster reads are unchanged.
      // 20261205202617 (Q4-08 review, JOB-617) restates it: pass 1 skips the Helpr's ask after a fresh confirm ask only.
      const want = fn === "get_public_profile_stats"
        ? [CREW_COUNTS, "20261007033530_seed_switch_hides_test_profiles.sql", "20261015051301_declutter_shared_star_rating.sql", "20261021074131_id_badge_reads_stripe_identity_only.sql", "20261030015205_test_data_never_counts.sql", "20261031234653_public_stats_expired_is_not_cancelled.sql", "20261102040000_declutter_review_report.sql", "20261105171508_public_profile_stats_same_person.sql", "20261208040000_declutter_reviews_badges_close_and_notify.sql", "20261211020000_helpr_task_reviews.sql", "20261217110740_profile_star_histogram.sql"]
        : fn === "sweep_no_show_alerts"
          ? [THIS, "20261029173937_no_show_alert_says_the_start_time.sql", "20261103214229_continuing_job_admin_stalled_and_crew_no_show.sql", "20261206163414_no_show_alert_reaches_hired_helpr.sql", "20261217110600_crew_no_show_alert_names_real_button.sql"]
          : fn === "get_helper_completed_counts"
            ? [THIS, "20261030015205_test_data_never_counts.sql"]
            : fn === "auto_start_due_jobs"
              ? [THIS, "20261102100421_no_start_time_job_is_due_at_the_end_of_its_day.sql"]
              : fn === "sweep_dayof_confirm_reminders"
                ? [THIS, "20261110205345_push_titles_fit_lock_screen.sql", "20261110224500_dayof_reminder_names_the_day.sql", "20261203154839_crew_dayof_heads_up.sql", "20261203192005_confirm_reminders_say_the_deadline.sql", "20261205202617_dayof_confirm_skips_a_fresh_ask.sql", "20261217110330_dayof_ask_says_today.sql",
                    // JWO-02/03/25 (audit 12-27): the shared confirm deadline, and the crew pass only for members who said yes.
                    "20261228101502_job_day_notices_one_rule.sql"]
                : fn === "sweep_job_start_reminders"
                  // JOB-246 (20261217110220): the solo half's words and skips only; the crew roster reads are unchanged.
                  ? [THIS, "20261217110220_start_reminder_names_the_helpr_and_skips_left.sql"]
                  : [THIS];
      expect(want, `${fn} is not the Q728 (or Q731/Q552) definition`).toContain(EFFECTIVE.get(fn)?.file);
    }
    for (const fn of ["get_helper_earnings_export", "get_helper_tiers", "get_neighbor_hire_count", "settle_one_off_jobs_for_banned_account"]) {
      expect(body(fn), `${fn} no longer reads the roster`).toMatch(/group_job_helpers/);
      // settle_one_off_jobs_for_banned_account is restated by Q1324's follow-up
      // (the confirm's as-of price), body otherwise the Q731 one.
      // Q1379 restated the export (one definition of net), Q1520 again (the
      // withheld amounts in the fee); it still reads the roster.
      // Q1840 (20261017104746) restated both (the flat 70c on a notice / no-ledger row), roster
      // reads unchanged; Q2093 restates the settlement again (notices only), and Q1979 again (notices only).
      expect(EFFECTIVE.get(fn)?.file, `${fn} is not the Q731/Q729 definition`).toBe(
        fn === "settle_one_off_jobs_for_banned_account" ? Q1979
          : fn === "get_helper_earnings_export" ? Q2082B
          // b62 (20261030015205) restates tiers and neighbours with the test-data exclusion only.
          : fn === "get_helper_tiers" || fn === "get_neighbor_hire_count" ? "20261030015205_test_data_never_counts.sql"
          : CREW_COUNTS,
      );
    }
  });

  it("Q731/Q729: the profile timing and repeat figures, the export, tiers, neighbours and a ban all reach a crew member", () => {
    const stats = body("get_public_profile_stats");
    // One `worked` set, single jobs UNION the member's crew jobs with their own
    // roster arrival; timing and repeat-client both read only it.
    expect(stats).toMatch(/worked AS \([\s\S]*JOIN public\.jobs j ON j\.helper_id = t\.user_id AND j\.status = 'completed'[^;]*?UNION ALL[\s\S]*g\.helper_arrived_at[\s\S]*JOIN public\.group_job_helpers g ON g\.helper_id = t\.user_id\s+JOIN public\.jobs j ON j\.id = g\.job_id AND j\.is_group_job IS TRUE AND j\.status = 'completed'/);
    const timing = stats.slice(stats.indexOf("timing AS ("), stats.indexOf("timing_agg AS ("));
    const repeat = stats.slice(stats.indexOf("repeat_clients AS ("), stats.indexOf("repeat_agg AS ("));
    for (const [name, cte] of [["timing", timing], ["repeat_clients", repeat]] as const) {
      expect(cte, `${name} reads jobs.helper_id again, so crews drop out`).toMatch(/FROM worked w/);
      expect(cte, `${name} reads jobs.helper_id again, so crews drop out`).not.toMatch(/helper_id/);
    }
    expect(body("get_neighbor_hire_count")).toMatch(/OR \(j\.is_group_job IS TRUE AND EXISTS \(\s*SELECT 1 FROM public\.group_job_helpers g WHERE g\.job_id = j\.id AND g\.helper_id = p_helper_id\)\)/);
    expect(body("get_helper_tiers")).toMatch(/LEFT JOIN public\.jobs j\s+ON j\.helper_id = p\.user_id\s+OR \(j\.is_group_job IS TRUE AND EXISTS \(\s*SELECT 1 FROM public\.group_job_helpers g WHERE g\.job_id = j\.id AND g\.helper_id = p\.user_id\)\)/);
    expect(body("get_helper_tiers")).toMatch(/OR EXISTS \(SELECT 1 FROM public\.group_job_helpers gg WHERE gg\.helper_id = p\.user_id\)/);
    // Q1379: the crew half reads every ledger row and lists a member only with money kept (paid, or a reversal's remainder).
    expect(body("get_helper_earnings_export")).toMatch(/WHERE p\.job_id = j\.id AND p\.helper_id = g\.helper_id AND p\.status IN \('paid', 'reversed'\)\s+GROUP BY [^\n]+\s+\) pt ON pt\.total_paid_cents > 0 AND pt\.paid_cents \+ pt\.fee_cents > 0\s+WHERE g\.helper_id = _helper_id/);
    expect(body("settle_one_off_jobs_for_banned_account")).toMatch(/OR \(j\.is_group_job IS TRUE\s+AND j\.status::text IN \('completed', 'cancelled'\)\s+AND j\.payment_status IN \('escrow', 'payout_pending'\)\s+AND EXISTS \(SELECT 1 FROM public\.group_job_helpers g\s+WHERE g\.job_id = j\.id AND g\.helper_id = p_user\)/);
    const proof = readFileSync(resolve(root, "src/test/pglite/crewCountsAndBanAlert.pglite.mjs"), "utf8");
    expect(proof).toContain("effectiveDefs(DIR, { before: THIS })");
    for (const c of ["C1 a crew member's on-time", "C2 a crew member's paid shares", "C3 a crew-only Helpr", "C4 'hired by N neighbours'", "C5 a crew member banned", "RED as expected"]) {
      expect(proof).toContain(c);
    }
  });

  it("the crew reminder passes stamp the job once and address the members from the roster", () => {
    const dayof = body("sweep_dayof_confirm_reminders");
    // Each crew path selects crews (not a constant-false branch).
    expect(dayof).toMatch(/WHERE j\.dayof_confirm_reminder_sent_at IS NULL\s+AND j\.is_group_job IS TRUE\s+AND j\.status IN \('open', 'accepted'\)/);
    // JOB-605 (20261203154839): no crew T-12h "haven't confirmed" pass; a crew owes no day-of confirm.
    expect(dayof).not.toMatch(/WHERE j\.dayof_unanswered_poster_alert_sent_at IS NULL\s+AND j\.is_group_job IS TRUE/);
    expect(body("sweep_job_start_reminders")).toMatch(/WHERE j\.start_reminder_sent_at IS NULL\s+AND j\.is_group_job IS TRUE/);
    expect(body("sweep_no_show_alerts")).toMatch(/WHERE j\.no_show_alert_sent_at IS NULL\s+AND j\.is_group_job IS TRUE/);
    expect(body("auto_start_due_jobs")).toMatch(/OR \(j\.is_group_job IS TRUE\s+AND EXISTS \(SELECT 1 FROM public\.group_job_helpers g WHERE g\.job_id = j\.id AND g\.helper_id IS NOT NULL\)/);
    expect(body("get_helper_completed_counts")).toMatch(/OR \(j\.is_group_job IS TRUE AND EXISTS \(\s*SELECT 1 FROM public\.group_job_helpers g WHERE g\.job_id = j\.id AND g\.helper_id = u\.id\)\)/);
    expect(body("get_public_profile_stats")).toMatch(/OR \(j\.is_group_job IS TRUE AND EXISTS \(\s*SELECT 1 FROM public\.group_job_helpers g WHERE g\.job_id = j\.id AND g\.helper_id = t\.user_id\)\)/);
    // JWO-25: a member who never said yes is not told "just tap I'm on my way" (NULL fails the comparison).
    expect(dayof).toMatch(/g\.helper_dayof_confirmed_at IS NULL\s+AND v_start - g\.helper_confirmed_at > INTERVAL '24 hours'/);
    expect(dayof.match(/UPDATE public\.jobs SET dayof_confirm_reminder_sent_at = NOW\(\)/g)?.length).toBe(2);
    expect(dayof.match(/UPDATE public\.jobs SET dayof_unanswered_poster_alert_sent_at = NOW\(\)/g)?.length).toBe(1);
    expect(body("sweep_no_show_alerts")).toMatch(/g\.helper_arrived_at IS NULL/);
    // Auto-start never starts a crew with an unconfirmed member.
    expect(body("auto_start_due_jobs")).toMatch(/NOT EXISTS \(SELECT 1 FROM public\.group_job_helpers g\s+WHERE g\.job_id = j\.id AND g\.helper_id IS NOT NULL AND g\.helper_confirmed_at IS NULL\)/);
  });

  it("grants: get_helper_completed_counts is authenticated-only; the PGlite proof runs the effective definitions", () => {
    const sql = blankSqlComments(readFileSync(resolve(MIGRATIONS, THIS), "utf8"));
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.get_helper_completed_counts(uuid[]) FROM PUBLIC, anon;");
    expect(sql).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.get_helper_completed_counts\(uuid\[\]\) TO [^;]*\banon\b/);
    const proof = resolve(root, "src/test/pglite/groupCrewReminders.pglite.mjs");
    expect(existsSync(proof)).toBe(true);
    const src = readFileSync(proof, "utf8");
    expect(src).toContain("effectiveDefs(DIR, { before: THIS })");
    for (const c of ["R1 nobody on the crew", "R4 a fully confirmed crew", "R5 M1's two completed crew jobs", "A7 auto-start", "A8 M1's two crew jobs count"]) {
      expect(src).toContain(c);
    }
  });

  it("Q729/Q1282: a block takes only that member off the crew, and an unanswered spot expires", () => {
    expect(EFFECTIVE.get("enforce_group_member_lifecycle_server_owned")?.file).toBe(CREW_BLOCK);
    // 20261005184940 restated expire_unanswered_offers and accept_group_application
    // from the Q729 bodies (the offer cap), and 20261006015121 (Q1378, the rest
    // of a crew carry on) restates both with block_user_and_settle; the crew
    // rules below must survive every restatement.
    // 20261007073145 (Q1390, the crew block fee ledger) restates both once
    // more; the crew rules below must survive it too. Q1919 (20261103025348_crew_seat_takes_helpr_schedule_lock.sql) restates
    // accept_group_application with the Helpr schedule lock.
    // 20261012124103 (Q1380) restates block_user_and_settle once more. 20261102131745 (Q2675/Q2692) restates it again, crew path unchanged.
    expect(EFFECTIVE.get("accept_group_application")?.file, "accept_group_application is not the newest crew-aware definition").toBe("20261103025348_crew_seat_takes_helpr_schedule_lock.sql");
    // 20261206163412 (JOB-406) restated it with a waiver insert for a Helpr's block; 20261209162206 (JOB-413, Q4-70), then 20261221203030 (JOB-414),
    // adds the ID / frozen waivers and the 24-hour gate on the crew strike.
    expect(EFFECTIVE.get("block_user_and_settle")?.file, "block_user_and_settle is not the newest crew-aware definition").toBe("20261221203030_block_quote_and_unaccepted_offer_reopens.sql");
    // 20261006022526 (the money review of Q1378) restates the sweep once more:
    // its crew pass also covers a started crew. 20261012184444 (Q1281: no
    // strike for an unanswered offer) restates it again; the crew rules hold.
    // 20261103023713 (Q1889) restates it once more, poster words only; the crew rules hold.
    // 20261104050109 (Q2331) restates it to name the Helpr in the poster's notice; the crew rules hold.
    // 20261109211412 (Part 3 F196) restates it once more, strings only; the crew rules hold.
    // 20261209120006 (FTU-0243) restates it once more, the single-offer too-late words only; the crew rules hold.
    // 20261209235900 (JOB-181) restates it once more, the capped single-offer Helpr words only; the crew rules hold.
    expect(EFFECTIVE.get("expire_unanswered_offers")?.file).toBe("20261222070202_ftu1456_add_your_bank_notice_words.sql");
    const block = body("block_user_and_settle");
    expect(block).toMatch(/WHERE j\.is_group_job IS TRUE[\s\S]*\(j\.customer_id = v_user\s+AND g\.helper_id = p_blocked\)\s+OR \(j\.customer_id = p_blocked AND g\.helper_id = v_user\)/);
    expect(block).toMatch(/DELETE FROM public\.group_job_helpers WHERE id = v_crew\.slot_id;/);
    // The poster's strike and the by-hand fee alert (since Q1390 only for a
    // slotless legacy row; src/test/crewBlockFeeLedger.test.ts pins the
    // ledger); the member's strike mirrors helper_cancel_booking.
    // JOB-413 (Q4-70): the same owner rule, now also minus an ID-outstanding or frozen member (poster_cancel_job's).
    expect(block).toMatch(/v_committed := \(public\.crew_fee_pays_unconfirmed\(\) OR v_crew\.member_confirmed_at IS NOT NULL\)\s+AND NOT \(/);
    expect(block).toMatch(/p_violation_type\s+=> 'cancel_with_helper'/);
    expect(block).toMatch(/IF v_member_fee > 0 THEN[\s\S]{0,600}'Crew block: fee owed by hand'/);
    expect(block).toMatch(/v_crew\.member_confirmed_at IS NOT NULL\s+AND public\.is_late_cancellation\(true,[\s\S]*apply_job_denial_consequence\(\s*v_user, v_crew\.id/);
    const expire = body("expire_unanswered_offers");
    expect(expire).toMatch(/AND g\.helper_confirmed_at IS NULL\s+AND g\.response_deadline IS NOT NULL\s+AND g\.response_deadline < now\(\)\s+LOOP/);
    expect(expire).toMatch(/DELETE FROM public\.group_job_helpers WHERE id = v_slot\.slot_id;/);
    expect(body("accept_group_application")).toMatch(/SET response_deadline = v_crew_deadline\s+WHERE job_id = v_job_id AND slot_no = v_slot;/);
    expect(body("accept_group_application")).toMatch(/v_crew_deadline := LEAST\(GREATEST\(LEAST\(COALESCE\(p_deadline, now\(\) \+ interval '48 hours'\), now\(\) \+ interval '48 hours'\), now\(\) \+ interval '55 minutes'\), v_cutoff\);/);
    // Review fixes (lh-authz-rls 2026-10-05): no backdated deadline, no admin flood, no unconfirmed arrival.
    expect(body("accept_group_application")).toMatch(/now\(\) \+ interval '48 hours'\), now\(\) \+ interval '55 minutes'\)/);
    expect(block).toMatch(/WHERE r\.role = 'admin'\s+AND v_new_block;/);
    expect(block).toMatch(/GET DIAGNOSTICS v_updated = ROW_COUNT;\s+v_new_block := v_updated > 0;/);
    // Restated verbatim (no-pin branch only) by 20261203220648 (JOB-253), then by 20261206175918 (JOB-494: the GPS verdict and the
    // named notice), then by 20261217110540 (JOB-527: arrival needs On the way first); the unconfirmed-arrival refusal
    // is unchanged.
    expect(EFFECTIVE.get("rpc_group_member_mark_arrival")?.file).toBe("20261217110540_crew_roster_update_revoked_and_arrival_needs_on_the_way.sql");
    expect(body("rpc_group_member_mark_arrival")).toMatch(/IF v_row\.helper_confirmed_at IS NULL THEN\s+RAISE EXCEPTION 'helper_not_confirmed'/);
    expect(body("rpc_group_member_mark_arrival")).toMatch(/IF v_row\.helper_on_the_way_at IS NULL AND v_row\.helper_arrived_at IS NULL THEN\s+RAISE EXCEPTION 'on_the_way_required'/);
    expect(body("enforce_group_member_lifecycle_server_owned")).toMatch(/'response_deadline'\s+\];[\s\S]*NEW\.response_deadline\s+:= NULL;/);
    const proof = readFileSync(resolve(root, "src/test/pglite/crewBlockAndUnansweredSpot.pglite.mjs"), "utf8");
    expect(proof).toContain("effectiveDefs(DIR, { before: THIS })");
    for (const c of ["B1 poster blocks a confirmed member", "B2 the member blocks the poster", "B3 a crew past its start", "E1 a crew hire keeps", "E2 an unconfirmed member", "L1 the poster cannot move", "E1b a backdated reply deadline", "RED as expected"]) {
      expect(proof).toContain(c);
    }
  });

  it("auto-expire-jobs never reopens a crew for a job-level confirmation it can never have (Q780 review)", () => {
    const src = blankComments(readFileSync(resolve(root, "supabase/functions/auto-expire-jobs/index.ts"), "utf8"));
    const i = src.indexOf("const { data: acceptedCandidates");
    expect(i).toBeGreaterThan(-1);
    const query = src.slice(i, src.indexOf(";", i));
    expect(query).toMatch(/\.is\("helper_confirmed_at", null\)/);
    expect(query, "the stale-acceptance sweep selects crews again").toMatch(/\.not\("is_group_job", "is", true\)/);
  });
});
