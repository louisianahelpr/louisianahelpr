import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

/**
 * Q1378 (docs/OPEN.md; owner decision 2026-10-05 ~18:40 CT): when a member
 * leaves a full crew, THE REST CARRY ON.
 *
 * THE CLASS: a writer that takes a member off a crew (deletes their
 * group_job_helpers row) and sends the booked crew back to 'open'. An open
 * crew cannot be worked (the member set-out and arrival RPCs need accepted or
 * in_progress), and auto-expire-jobs then cancels it as "no Helpr assigned"
 * with no fee for the members who turned up.
 *
 * The inventory is read from the EFFECTIVE definitions and is EXACT and
 * two-way: every function whose body deletes a roster row is listed here, so a
 * new one fails until someone checks it keeps the rest of the crew booked.
 * Each one may reopen a crew only when NOBODY is left on it.
 *
 * Behaviour: src/test/pglite/crewRestCarryOn.pglite.mjs (8 checks RED on the
 * old functions with --before, all green after, migration applied 3x).
 */

// @mutate supabase/migrations/20261222200202_backout_closes_and_late_backout_after_start.sql |     IF v_job.status::text = 'accepted' AND v_remaining = 0 THEN | IF v_job.status::text = 'accepted' AND v_remaining < COALESCE(v_job.helpers_needed, 1) THEN
// @mutate supabase/migrations/20261221203030_block_quote_and_unaccepted_offer_reopens.sql | ELSIF v_crew.status = 'accepted' AND v_remaining = 0 THEN | ELSIF v_crew.status = 'accepted' AND v_remaining < COALESCE(v_crew.helpers_needed, 1) THEN
// @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql |       IF v_cjob.status = 'accepted' AND v_remaining = 0 THEN |       IF v_cjob.status = 'accepted' AND v_remaining < COALESCE(v_cjob.helpers_needed, 1) THEN
// @mutate supabase/migrations/20261103025348_crew_seat_takes_helpr_schedule_lock.sql |   IF v_job_status IS NULL OR v_job_status NOT IN ('open', 'accepted') THEN |   IF v_job_status IS DISTINCT FROM 'open' THEN
// @mutate supabase/migrations/20261103025348_crew_seat_takes_helpr_schedule_lock.sql |    WHERE id = v_job_id\n     -- A refill of a booked crew (Q1378) leaves it booked, full or not.\n     AND v_job_status = 'open'; |    WHERE id = v_job_id;
// @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql |                WHEN v_cjob.status = 'accepted' AND v_remaining > 0 |                WHEN false
// @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql |        AND j.status IN ('open', 'accepted', 'in_progress')\n       AND g.helper_id IS NOT NULL |        AND j.status IN ('open', 'accepted')\n       AND g.helper_id IS NOT NULL
// @mutate supabase/migrations/20261222200206_early_crew_member_approved_alone.sql |   SELECT count(*) FILTER (WHERE g.helper_completed_at IS NULL AND g.helper_confirmed_at IS NOT NULL), |   SELECT count(*) FILTER (WHERE g.helper_completed_at IS NULL),
// @mutate supabase/migrations/20261222200206_early_crew_member_approved_alone.sql |         DELETE FROM public.group_job_helpers\n         WHERE job_id = _job_id\n           AND helper_confirmed_at IS NULL |         DELETE FROM public.group_job_helpers\n         WHERE false\n           AND helper_confirmed_at IS NULL
// @mutate supabase/migrations/20261222200206_early_crew_member_approved_alone.sql |       IF v_left > 0 THEN | IF false THEN
// @mutate supabase/migrations/20261222200206_early_crew_member_approved_alone.sql |          AND a.helper_id = ANY (COALESCE(v_gone, '{}'::uuid[])) |          AND a.helper_id IS NOT NULL
// @mutate src/pages/posts/postedJobCard/crewRefill.ts |   return job.status === "open" \|\| crewSpotRefillable(job, roster, now, closedSpots); |   return job.status === "open";
// @mutate src/pages/posts/postedJobCard/PostedJobApplicants.tsx |   if (!takesApplicants(job, crewRoster, undefined, closedSpots)) return null; |   if (job.status !== "open") return null;
// @mutate supabase/migrations/20261111214523_crew_no_show_opens_30_minutes_after_start.sql | IF v_starts_at IS NULL OR v_now < v_opens_at THEN\n    RAISE EXCEPTION 'job_not_started' | IF v_starts_at IS NULL OR v_now < v_opens_at THEN\n    RAISE EXCEPTION 'job_not_begun'

const ROOT = resolve(__dirname, "../..");
const MIGRATIONS = resolve(ROOT, "supabase/migrations");
const EFFECTIVE = effectiveDefs(MIGRATIONS);
const body = (name: string) => blankSqlComments(EFFECTIVE.get(name)?.stmt ?? "");
const THIS = "20261006015121_crew_rest_carry_on.sql";
/** Q1390 (the crew block-fee ledger, 20261007073145) restated block_user_and_settle and accept_group_application from THIS; Q1919 restates accept_group_application again. */
const UNCONFIRMED = "20261006022526_crew_unconfirmed_spot_never_blocks_completion.sql";
/** Q1281 restates expire_unanswered_offers from UNCONFIRMED with its strikes removed. */
/** Q1889 restates it again (the poster's too-late words); the crew pass is unchanged. */
// 20261104050109 (Q2331) restates expire_unanswered_offers to name the Helpr; crew path unchanged.
// 20261109211412 (Part 3 F196) restates it again, strings only ("ID check" for "Stripe ID"); crew path unchanged.
// 20261209120006 (FTU-0243) restates it again, the single-offer too-late words only; crew path unchanged.
// 20261209235900 (JOB-181) restates it again, the capped single-offer Helpr words only; crew path unchanged.
const OFFER_WORDS = "20261222070202_ftu1456_add_your_bank_notice_words.sql";
/** lh-money-escrow review of bc9ea3a47: the roll-up closes only what its DELETE removed, then re-counts. */
const RACE = "20261006031350_crew_completion_rechecks_after_closing_spots.sql";
/** JOB-497 / JOB-498 (fix queue Q1-29) restate the roll-up and helper_cancel_booking verbatim plus the poster's notices
 *  and the member's own-slot leave window; JOB-508 adds the approve-by time to one notice. The roll-up and the rest-carry-on rule are unchanged. */
const EARLY = "20261222200206_early_crew_member_approved_alone.sql";
/** The migration each roster deleter is expected at (the newest that restates it). */
const NEWEST: Record<string, string> = {
  helper_cancel_booking: "20261222200202_backout_closes_and_late_backout_after_start.sql", // JOBS-21, Q1-29, then JOB-505 (closes 2 h before); the crew rules hold there.
  // Q1380 restated it (the slotless hire-order fallback); the crew rules hold there.
  block_user_and_settle: "20261221203030_block_quote_and_unaccepted_offer_reopens.sql", // JOB-413 (Q4-70): + ID / frozen waivers, 24 h crew strike
  expire_unanswered_offers: OFFER_WORDS,
};

/** Every function that takes a member off a crew, and the roster DELETE that does it. */
const ROSTER_DELETERS: Record<string, string> = {
  helper_cancel_booking: "DELETE FROM public.group_job_helpers WHERE id = v_slot_id;",
  block_user_and_settle: "DELETE FROM public.group_job_helpers WHERE id = v_crew.slot_id;",
  expire_unanswered_offers: "DELETE FROM public.group_job_helpers WHERE id = v_slot.slot_id;",
};
/** Deleters that never reopen anything: the completion roll-up closing spots still unconfirmed. */
/** crew_finish_after_hold (20261228154153, JWO-23) is the same roll-up for a crew that finished while a report was open. */
const CLOSES_UNCONFIRMED_AT_COMPLETION = ["rpc_group_member_mark_done", "crew_finish_after_hold"];
/** JOBS-3 (20261101031804): the poster's per-member no-show, after the start. The spot is never re-offered
 *  (a refill is a before-the-start rule) and the job is never reopened; its share is refunded at payout. */
const CLOSES_NO_SHOW_AFTER_START = ["rpc_poster_report_member_no_show"];
/** JOB-495 (20261206175919): the poster takes a member off a crew that is still staffing. The job is 'open' by rule
 *  (crew_already_booked otherwise), so there is no booked crew to carry on and nothing to reopen. */
const CLOSES_WHILE_STAFFING = ["rpc_poster_remove_crew_member"];

describe("Q1378: a booked crew a member leaves stays booked for the rest", () => {
  it("knows every function that deletes a roster row (exact, two-way)", () => {
    const deleters = [...EFFECTIVE.keys()]
      .filter((n) => /\bDELETE\s+FROM\s+(?:public\.)?group_job_helpers\b/i.test(body(n)))
      .sort();
    expect(deleters.length, "the inventory read nothing: the parser is broken").toBeGreaterThan(2);
    expect(deleters, "a function takes members off a crew and is not checked for the rest-carry-on rule").toEqual(
      [...Object.keys(ROSTER_DELETERS), ...CLOSES_UNCONFIRMED_AT_COMPLETION, ...CLOSES_NO_SHOW_AFTER_START, ...CLOSES_WHILE_STAFFING].sort(),
    );
  });

  it.each(CLOSES_NO_SHOW_AFTER_START)("%s closes a no-show's spot after the start and never reopens the job", (fn) => {
    const b = body(fn);
    expect(b).toMatch(/RAISE EXCEPTION 'job_not_started'/);
    expect(b).not.toMatch(/SET status = 'open'/);
  });

  it.each(CLOSES_WHILE_STAFFING)("%s removes a member only while the crew is staffing and never touches the job", (fn) => {
    const b = body(fn);
    expect(b).toMatch(/IF v_job\.status <> 'open' THEN\s*RAISE EXCEPTION 'crew_already_booked'/);
    expect(b).not.toMatch(/UPDATE public\.jobs/);
  });

  it.each(Object.entries(ROSTER_DELETERS))("%s reopens a crew only when nobody is left", (fn, del) => {
    expect(EFFECTIVE.get(fn)?.file, `${fn} is not the Q1378 definition`).toBe(NEWEST[fn]);
    const b = body(fn);
    const at = b.indexOf(del);
    expect(at, `${fn}: its roster DELETE moved; re-read the function`).toBeGreaterThan(-1);
    // Everything after the member is taken off, up to the end of that branch
    // (3500: block_user_and_settle's Q1390 all-spots-closed alert sits in it).
    const after = b.slice(at, at + 3500);
    const flips = [...after.matchAll(/UPDATE public\.jobs\s+SET status = 'open'/g)];
    expect(flips.length, `${fn}: no reopen after the DELETE (an empty crew must still reopen)`).toBe(1);
    const guard = after.slice(Math.max(0, flips[0].index! - 120), flips[0].index!);
    expect(guard, `${fn}: a booked crew with members left is sent back to open`).toMatch(
      /= 'accepted' AND v_remaining = 0 THEN\s*$/,
    );
    expect(after).not.toMatch(/v_remaining < COALESCE\(/);
    // The poster is told the rest of the crew is still on (copy class: no
    // "open to everyone again" for a crew that stays booked).
    expect(after).toMatch(/AND v_remaining > 0\s+THEN '"\. The rest of your crew is still on\./);
  });

  it("an unconfirmed spot never holds a started crew (money review of 50a721785)", () => {
    // The sweep reaches a STARTED crew: an early arrival must not exempt an unanswered spot.
    const expire = body("expire_unanswered_offers");
    const crewPass = expire.slice(expire.indexOf("FOR v_slot IN"));
    expect(crewPass.match(/j\.status IN \('open', 'accepted', 'in_progress'\)/g)?.length, "scan and lock both cover in_progress").toBe(2);
    // A booked crew with members left: the poster is told the rest are still on and can hire for the open spot. The
    // in_progress branch says "The rest of your crew is still on" too, so the accepted branch is named here (Q3-37:
    // the shared check above stayed green with this branch removed).
    expect(crewPass).toMatch(/WHEN v_cjob\.status = 'accepted' AND v_remaining > 0\s+THEN '"\. The rest of your crew is still on\. You can hire someone from your applicants/);
    expect(crewPass).not.toMatch(/j\.status IN \('open', 'accepted'\)\s/);
    // The roll-up counts confirmed members only, and closes what is left unconfirmed when it completes.
    const done = body("rpc_group_member_mark_done");
    expect(EFFECTIVE.get("rpc_group_member_mark_done")?.file).toBe(EARLY);
    expect(done).toMatch(/count\(\*\) FILTER \(WHERE g\.helper_completed_at IS NULL AND g\.helper_confirmed_at IS NOT NULL\),\s+count\(\*\) FILTER \(WHERE g\.helper_confirmed_at IS NOT NULL OR g\.helper_completed_at IS NOT NULL\)\s+INTO v_remaining, v_filled/);
    const start = done.indexOf("IF v_remaining = 0");
    const complete = done.slice(start, done.indexOf("v_job_complete := true;"));
    expect(start, "the completion branch moved").toBeGreaterThan(-1);
    // The race (money review of bc9ea3a47): DELETE first with RETURNING; close
    // and tell ONLY the removed members; re-count; roll the closing back if
    // anyone (a member who confirmed meanwhile) is still not done.
    const del = complete.search(/WITH gone AS \(\s+DELETE FROM public\.group_job_helpers\s+WHERE job_id = _job_id\s+AND helper_confirmed_at IS NULL\s+AND helper_completed_at IS NULL\s+RETURNING helper_id\s+\)/);
    const close = complete.search(/SET status = 'rejected', closed_reason = 'offer_expired'\s+WHERE a\.job_id = _job_id\s+AND a\.helper_id = ANY \(COALESCE\(v_gone, '\{\}'::uuid\[\]\)\)/);
    const tell = complete.search(/FROM unnest\(COALESCE\(v_gone, '\{\}'::uuid\[\]\)\) AS m/);
    const recount = complete.search(/SELECT count\(\*\) INTO v_left\s+FROM public\.group_job_helpers g\s+WHERE g\.job_id = _job_id\s+AND g\.helper_completed_at IS NULL;\s+IF v_left > 0 THEN\s+RAISE EXCEPTION 'crew_changed_under_completion' USING ERRCODE = 'LHC01';/);
    const rollup = complete.indexOf("SET helper_completed_at = v_now");
    expect([del, close, tell, recount].every((x) => x > -1), `delete=${del} close=${close} tell=${tell} recount=${recount}`).toBe(true);
    expect(del < close && close < tell && tell < recount && recount < rollup, "the order is delete, close, tell, re-count, complete").toBe(true);
    expect(done).toMatch(/EXCEPTION WHEN SQLSTATE 'LHC01' THEN[\s\S]{0,300}v_job_complete := false;/);
    // Nothing reads the roster to close or tell before the DELETE decides who left.
    expect(complete.slice(0, del)).not.toMatch(/closed_reason = 'offer_expired'|'Your offer closed'/);
    // Only there: a member is never taken off a crew that has not completed.
    expect(done.indexOf("DELETE FROM public.group_job_helpers")).toBeGreaterThan(start);
    expect(done, "no strike for a spot whose answer-by had not run out").not.toMatch(/apply_job_denial_consequence/);
    expect(done).not.toMatch(/SET status = 'open'/);
    const proof = readFileSync(resolve(ROOT, "src/test/pglite/crewUnconfirmedSpot.pglite.mjs"), "utf8");
    expect(proof).toContain(`const THIS = "${UNCONFIRMED}"`);
    for (const c of ["zzb_group_member_completion_gates", "trg_helper_completion_gates", "U1 an unconfirmed spot on a STARTED crew",
      "U2 the members who worked finish", "U3 the payout's roster", "const expected = 4;"]) {
      expect(proof).toContain(c);
    }
    const race = readFileSync(resolve(ROOT, "src/test/pglite/crewCompletionRace.pglite.mjs"), "utf8");
    expect(race).toContain(`const THIS = "${RACE}"`);
    for (const c of ["test_confirm_lands_mid_delete", "X1 a member who confirms during the last Done's roll-up counts",
      "X2 that member is not told", "X4 control", "X5 the member who confirmed then works", "const expected = 2;"]) {
      expect(race).toContain(c);
    }
  });

  it("a crew that finished while a report was open closes only spots nobody took, and counts again after", () => {
    const b = body("crew_finish_after_hold").replace(/\s+/g, " ");
    const del = b.indexOf("DELETE FROM public.group_job_helpers WHERE job_id = _job_id AND helper_confirmed_at IS NULL AND helper_completed_at IS NULL RETURNING helper_id");
    const recount = b.indexOf("IF EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = _job_id AND g.helper_completed_at IS NULL) THEN RAISE EXCEPTION 'crew_changed_under_completion' USING ERRCODE = 'LHC01'");
    const finish = b.indexOf("SET helper_completed_at = v_now");
    expect(del).toBeGreaterThan(b.indexOf("IF v_remaining > 0 OR v_done = 0"));
    expect(recount).toBeGreaterThan(del);
    expect(finish).toBeGreaterThan(recount);
    expect(b).not.toMatch(/SET status = 'open'|apply_job_denial_consequence/);
  });

  it("accept_group_application refills a booked crew's free spot and keeps it booked", () => {
    // Q1919 restates it with the Helpr schedule lock; the refill rules ride along.
    expect(EFFECTIVE.get("accept_group_application")?.file).toBe("20261103025348_crew_seat_takes_helpr_schedule_lock.sql");
    const b = body("accept_group_application");
    expect(b).toMatch(/IF v_job_status IS NULL OR v_job_status NOT IN \('open', 'accepted'\) THEN\s+RAISE EXCEPTION 'job_not_open';/);
    // A full booked crew still takes nobody, and never inside 15 minutes of the start.
    expect(b).toMatch(/IF v_current >= v_needed THEN\s+RAISE EXCEPTION 'roster_full';/);
    expect(b).toMatch(/IF v_cutoff IS NOT NULL AND v_cutoff <= now\(\) \+ interval '15 minutes' THEN\s+RAISE EXCEPTION 'job_starts_too_soon';/);
    // Only a STAFFING crew's status is written; a refill leaves a booked crew booked.
    expect(b).toMatch(/ELSE 'open' END\)::job_status\s+WHERE id = v_job_id\s+AND v_job_status = 'open';/);
  });

  it("restates the grants the live functions carry", () => {
    const sql = blankSqlComments(readFileSync(resolve(MIGRATIONS, THIS), "utf8"));
    for (const sig of ["helper_cancel_booking(uuid)", "block_user_and_settle(uuid, text)", "accept_group_application(uuid, timestamp with time zone, text)"]) {
      expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${sig} FROM PUBLIC, anon;`);
      expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${sig} TO authenticated, service_role;`);
    }
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.expire_unanswered_offers() FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.expire_unanswered_offers() TO service_role;");
  });

  it("the poster's card offers the refill on a booked crew with a free spot", () => {
    const card = blankComments(readFileSync(resolve(ROOT, "src/pages/posts/PostedJobCard.tsx"), "utf8"));
    expect(card).toMatch(/<PostedJobApplicants\s+job=\{job\}\s+crewRoster=\{initialGroupHelpers\}/);
    const button = blankComments(readFileSync(resolve(ROOT, "src/pages/posts/postedJobCard/PostedJobApplicants.tsx"), "utf8"));
    expect(button).toMatch(/if \(!takesApplicants\(job, crewRoster, undefined, closedSpots\)\) return null;/);
    const gate = blankComments(readFileSync(resolve(ROOT, "src/pages/posts/postedJobCard/crewRefill.ts"), "utf8"));
    expect(gate).toMatch(/return job\.status === "open" \|\| crewSpotRefillable\(job, roster, now, closedSpots\);/);
  });

  it("has a PGlite proof that is red on the old functions", () => {
    const proof = resolve(ROOT, "src/test/pglite/crewRestCarryOn.pglite.mjs");
    expect(existsSync(proof)).toBe(true);
    const src = readFileSync(proof, "utf8");
    expect(src).toContain(`const THIS = "${THIS}"`);
    expect(src).toContain("effectiveDefs(DIR, { before: THIS })");
    for (const c of ["C1 a member leaves a booked crew", "C2 a member left can still set out", "B1 the poster blocks one member",
      "B2 a member blocks the poster", "E1 an unanswered spot expires", "R1 the poster refills the spot", "Z1 a crew with nobody left reopens",
      "const expected = 8;"]) {
      expect(src).toContain(c);
    }
  });
});
