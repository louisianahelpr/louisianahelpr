import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { blankNonCode } from "../test/helpers/blankNonCode";

import {
  SEED_GATED_SURFACES,
  SEED_VISIBILITY_AUTHORITY,
  SEED_VISIBILITY_FLAG_KEY,
} from "./showSeedJobs";
import { readdirSync } from "../test/helpers/trackedFiles";

/**
 * The fixture-visibility switch reached ONE of three browse surfaces for as
 * long as it was a client constant: `/jobs` passed `p_include_seed`, while the
 * map RPC took no arguments and `open_jobs_browse` had no `is_seed` column.
 * Nothing failed — the two surfaces that could not honour it simply did not,
 * silently, and the docstring went on claiming otherwise.
 *
 * Now that the switch is one SQL function, the same drift is one careless
 * `CREATE OR REPLACE` away: a later migration re-issues `get_open_jobs_for_map`
 * from an older body, the gate quietly leaves that surface, and every test in
 * the repo still passes. So this grades the LATEST definition of every gated
 * object in the migration tree — not the migration that introduced the gate,
 * which would keep passing forever after being superseded (the exact trap
 * `earlyAccess.parity.test.ts` documents having fallen into twice).
 */

const MIGRATIONS_DIR = resolve(__dirname, "../../supabase/migrations");

const FILES = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  // Timestamp-prefixed, so filename order is chronological.
  .sort()
  .map((name) => ({ name, sql: readFileSync(resolve(MIGRATIONS_DIR, name), "utf8") }));

/** `public.foo` → the markers that begin a definition of it. */
function markersFor(object: string): string[] {
  return [
    `CREATE OR REPLACE FUNCTION ${object}(`,
    `CREATE FUNCTION ${object}(`,
    `CREATE OR REPLACE VIEW ${object} `,
    `CREATE VIEW ${object} `,
    // A view statement whose name ends its line (`CREATE OR REPLACE VIEW
    // public.open_jobs_browse\nWITH (security_invoker = false)`). Without these
    // the suite graded open_jobs_browse from 20260907034811 while four newer
    // statements had replaced it (found 2026-10-07, Q552).
    `CREATE OR REPLACE VIEW ${object}\n`,
    `CREATE VIEW ${object}\n`,
  ];
}
const isViewMarker = (m: string) => / VIEW /.test(m);

/**
 * The last definition of `object` anywhere in the tree, as the SQL text of
 * that one statement. Dollar-quoted function bodies are sliced to their
 * closing tag; a view runs to its first `;` (view bodies here contain none).
 */
function latestDefinition(object: string): { file: string; body: string } {
  for (let i = FILES.length - 1; i >= 0; i--) {
    const { name, sql } = FILES[i];
    let start = -1;
    let view = false;
    for (const marker of markersFor(object)) {
      const at = sql.lastIndexOf(marker);
      if (at > start) {
        start = at;
        view = isViewMarker(marker);
      }
    }
    if (start === -1) continue;

    // A view has no dollar-quoted body of its own: the next `AS $tag$` belongs
    // to whatever statement follows it.
    const tagMatch = view ? null : sql.slice(start).match(/AS (\$[A-Za-z_]*\$)/);
    if (tagMatch) {
      const tag = tagMatch[1];
      const bodyStart = sql.indexOf(tag, start) + tag.length;
      const end = sql.indexOf(tag, bodyStart);
      return { file: name, body: sql.slice(start, end === -1 ? undefined : end) };
    }
    const semi = sql.indexOf(";", start);
    return { file: name, body: sql.slice(start, semi === -1 ? undefined : semi) };
  }
  throw new Error(`no definition of ${object} found in ${MIGRATIONS_DIR}`);
}

/** Comment lines can say anything; only executable SQL counts as a gate. */
function executable(body: string): string {
  return body
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
}

describe("fixture-job visibility — one switch, every surface", () => {
  it("the authority function exists and reads the documented flag key", () => {
    const { body } = latestDefinition(SEED_VISIBILITY_AUTHORITY);
    expect(executable(body)).toContain(SEED_VISIBILITY_FLAG_KEY);
    expect(executable(body)).toContain("platform_settings");
  });

  it("fails toward TODAY'S behaviour — an unreadable flag keeps fixtures visible", () => {
    // `COALESCE(…, false)` is the whole safety property: a missing key, a
    // reset blob or an absent settings row must never empty the public
    // marketplace. Named for the exception (`…_hidden_…`) for the same reason.
    const { body } = latestDefinition(SEED_VISIBILITY_AUTHORITY);
    expect(executable(body)).toMatch(/COALESCE\([\s\S]*false\s*\)/);
    expect(SEED_VISIBILITY_FLAG_KEY).toContain("hidden");
  });

  it.each(SEED_GATED_SURFACES.map((s) => [s.surface, s.object, "via" in s ? s.via : undefined] as const))(
    "%s (%s) consults the authority in its LATEST definition",
    (_surface, object, via) => {
      const { file, body } = latestDefinition(object);
      if (via) {
        // A surface that asks through another registered surface: the call
        // must be there, and the one it asks must itself be registered (and
        // is proven by its own row of this test).
        expect(SEED_GATED_SURFACES.some((s) => s.object === via && !("via" in s))).toBe(true);
        expect(executable(body), `${object} was last defined in ${file} and no longer calls ${via}(`).toContain(
          `${via}(`,
        );
        return;
      }
      expect(
        executable(body),
        `${object} was last defined in ${file} and no longer calls ${SEED_VISIBILITY_AUTHORITY}()`,
      ).toContain(`${SEED_VISIBILITY_AUTHORITY}()`);
    },
  );

  /**
   * THE LIST ITSELF IS THE WEAK POINT, and this is the test that says so.
   *
   * The `it.each` above proves every surface IN `SEED_GATED_SURFACES` consults
   * the authority. It cannot prove the list is COMPLETE — and on 2026-09-02 it
   * was not. `public.get_public_open_jobs`, the anon landing teaser, was absent,
   * so the suite passed while that one surface had no `is_seed` reference at
   * all. Flipping the flag at launch would have silenced /jobs, the dashboard
   * and the map while the public marketing page kept advertising fixture jobs,
   * which reads as a content problem and is actually a missing `AND`.
   *
   * A registry guarded by a test that only checks what the registry names is a
   * guard with a hole exactly the shape of whatever you forgot to register. So:
   * discover the surfaces from the migrations instead of from the list, and
   * fail if the migrations know about one the list does not.
   */
  it("every open-jobs feed in the migrations is registered as a gated surface", () => {
    const registered = new Set<string>(SEED_GATED_SURFACES.map((s) => s.object));

    // Replay the migrations in order: a CREATE registers a surface, a later
    // DROP retires it. Without the DROP half this flags every predecessor the
    // history ever contained — `public.open_jobs_safe` was dropped in
    // 20260618120000 for leaking raw locations to anon, and demanding a seed
    // gate on an object that no longer exists is noise that gets the whole
    // test deleted.
    const discovered = new Set<string>();
    for (const { sql } of FILES) {
      for (const m of sql.matchAll(
        /CREATE (?:OR REPLACE )?(?:FUNCTION|VIEW)\s+(public\.\w*open_jobs\w*)/gi,
      )) {
        discovered.add(m[1].toLowerCase());
      }
      for (const m of sql.matchAll(
        /DROP\s+(?:FUNCTION|VIEW)\s+(?:IF EXISTS\s+)?(public\.\w*open_jobs\w*)/gi,
      )) {
        discovered.delete(m[1].toLowerCase());
      }
    }

    // Sanity: the discovery must actually find things, or this test passes for
    // the wrong reason — the exact failure it exists to prevent.
    expect(discovered.size).toBeGreaterThan(0);

    const unregistered = [...discovered].filter(
      (o) => ![...registered].some((r) => r.toLowerCase() === o),
    );

    expect(
      unregistered,
      `These browse feeds select open jobs but are NOT in SEED_GATED_SURFACES, so ` +
        `nothing asserts they honour ${SEED_VISIBILITY_AUTHORITY}(). Add them to the ` +
        `list in showSeedJobs.ts — and give them the gate — before the flag is flipped.`,
    ).toEqual([]);
  });

  /**
   * THE OTHER DIRECTION, and the one that actually found something.
   *
   * The test above discovers browse feeds by NAME (`public.*open_jobs*`) and
   * asks whether each is registered. That is a convention masquerading as a
   * definition, and the registry's own fifth entry already violates it:
   * `notify_saved_searches_on_new_job` is a gated surface the name rule cannot
   * see. A byte-identical function passes or fails purely on what it is called.
   *
   * The obvious repair — discover by BEHAVIOUR, "selects jobs where status is
   * open" — was prototyped over all migrations before this was written, and it
   * is STRICTLY WORSE: it returns 13 candidates, ZERO of which are the four
   * real browse surfaces, and all 13 of which are ordinary job logic
   * (`enforce_open_job_limit`, `helper_cancel_booking`, `rpc_open_dispute`…).
   * A guard that noisy gets an allowlist bolted on until it is quiet, and then
   * it guards nothing. Recorded here so nobody re-derives it.
   *
   * What IS decidable without ambiguity: an object that CALLS the gate is a
   * gated surface, by construction. Zero false positives possible. So this
   * asks the reverse question — is everything that consults the authority
   * actually registered? — and the answer was no: `notify_helpers_on_job_post`
   * calls `seed_jobs_hidden_publicly()` and was absent from the list. Confirmed
   * against the live database, where exactly six objects call the gate.
   *
   * The consequence of that gap is the subtle kind: the surface BEHAVES
   * correctly today, so nothing is visibly broken. But the parity suite proves
   * its claim only over registered surfaces, so if someone later removed the
   * gate from an unregistered one, every test would still pass.
   */
  /**
   * DISCOVERY AXIS TWO: what SELECTS open jobs?
   *
   * This is the forward question, and it is kept alongside the caller-based
   * check below because NEITHER SUBSUMES THE OTHER, which took a real bug to
   * learn:
   *
   *   · "what calls the gate, and is it all registered?" is decidable with zero
   *     false positives, and it found a gated surface missing from the registry
   *     (`notify_helpers_on_job_post`). It is structurally BLIND to a feed that
   *     never had a gate at all — such a feed calls nothing, so a check that
   *     starts from callers cannot see it.
   *   · This one is noisy and needs the allowlist below. It is also the only
   *     half that found `sweep_daily_job_digest`: a daily per-parish digest
   *     EMAIL counting fixture jobs, with no `is_seed` reference anywhere in it.
   *     At the time, 9 of 9 open jobs with a parish were fixtures — so flipping
   *     the launch switch would have silenced every browse surface while that
   *     email kept telling users about jobs they could not find.
   *
   * I had prototyped this predicate, measured it as noisy, and set it aside as
   * "strictly worse". That judgement was wrong about what it is FOR. Noisy
   * discovery plus a reasoned allowlist beats precise discovery that cannot see
   * the case you care about.
   *
   * Every allowlist entry states why it is not a public feed. Nothing goes in
   * here to quiet a failure — that is how the name regex this replaced came to
   * exist.
   */
  const NOT_A_PUBLIC_FEED = new Map<string, string>([
    ["public.get_open_job_license_need", "one job by its id: the license tier it needs, for a member who does not hold it (20261228061358); applies the feed's own seed, block and early-access gates and never lists a job"],
    ["public.record_backout_notice", "trigger on ONE job someone backed out of: re-reads that row for its poster's own email; lists no job to anyone"],
    ["public.reopen_filled_applications", "trigger on ONE job that reopens (20261226064431): puts back the applicants its own hire closed; lists no job to anyone"],
    ["public.approve_early_crew_members", "service_role cron (20261222200206) that approves a finished crew member's part after 24 hours; reads in-progress jobs, never lists one to anyone"],
    // Mutations on ONE job the caller is already party to. They read
    // `status = 'open'` as a precondition, not as a feed filter.
    ["public.accept_direct_offer_on_day", "single-job mutation (20261228084542): only the Helpr the job was offered to; status is a precondition"],
    ["public.my_direct_offer_day", "ONE job, only for the Helpr it was offered to (20261228084542): the day a yes would book, never a list"],
    ["public.decline_job_offer", "single-job mutation; status is a precondition"],
    // Audit 12-25 MSG-02 (20261226052724): who gets the quiet-member email; returns members, never a job.
    ["public.win_back_recipients", "service_role only: asks whether a real open job is near each quiet member and returns the member, never the job; always drops is_seed jobs and test posters"],
    // JOB-156 (20261217110400): the applicant roundup recounts pending applicants on the POSTER's own open jobs.
    ["public.send_application_roundups", "counts applicants on the recipient poster's own open jobs (j.customer_id = the poster); a count in their own email, not a feed"],
    // Profile link (20261101041833): one member's own open jobs on their /u page; always drops is_seed jobs and test
    // members (stricter than the switch); not the browse feed.
    ["public.public_profile_by_handle", "one member's own open jobs on their /u page; always drops is_seed jobs and test members, stricter than the switch; not the browse feed"],
    // CMP-4 instant book (20261101065105, 20261101074901): the booked Helpr's own pending instant bookings
    // (offered_to_helper_id = auth.uid()), and the service-only end of ONE captured booking; not a feed.
    ["public.rpc_my_instant_bookings", "the caller's own pending instant bookings (offered_to_helper_id = auth.uid()); not a feed"],
    ["public.instant_book_captured_not_hired", "service-only single-job mutation; status is a precondition"],
    // Helpr Guarantee (Q2450, 20261027200455): the poster opens a request on ONE job they posted, read FOR UPDATE.
    ["public.rpc_guarantee_open", "single-job mutation on the caller's own completed job; status is a precondition"],
    // Card hold at posting (Q2399, 20261027185146): the crew-seat trigger reads ONE job's status to refuse a seat confirm on a held card.
    ["public.enforce_crew_seat_held_never_confirmed", "trigger on one crew seat; the job's status/payment_status is a precondition, not a feed"],
    // Checkout nudge (20261025170841): a service_role claim on ONE new job whose checkout expired unpaid.
    ["public.claim_checkout_nudge", "single-job claim (service_role) on the poster's own unpaid job after its checkout expires; status is a precondition, not a feed"],
    // Board 141 refund requests (20261021102943): checks/mutations on ONE job the
    // caller is party to; 'open' (or under way) is a precondition, never a feed.
    ["public.refund_request_assert_job_open", "single-job precondition check (the job is still under way); not a feed"],
    ["public.rpc_withdraw_refund_request", "single-job mutation on the poster's own request; status is a precondition"],
    ["public.request_job_schedule_change", "single-job mutation by a party to the job (a date/time change or come back and finish); status is a precondition"],
    // Declutter haul-away (20261017070827): the caller's OWN haul-away job only
    // (customer_id = auth.uid() / the seller's own items); 'open' is a state
    // test, never a list of jobs shown to anyone.
    ["public.declutter_haul_away_state", "the seller's own haul-away job's state; not a feed"],
    ["public.declutter_link_haul_away", "single-job mutation on the caller's own job; status is a precondition"],
    // Declutter haul-away sweep (20261027165903, Train D): service_role cron that unlinks a seller's
    // stale haul-away from its cancelled or abandoned job; reads `status = 'open'` only to find an
    // abandoned unpaid booking, writes, and lists no job to anyone.
    ["public.declutter_haul_away_sweep", "service_role cron over sellers' own haul-away links; writes, never lists a job to anyone"],
    ["public.declutter_haul_away_sweep_candidates", "service_role-only candidate list for declutter_haul_away_sweep (item ids, no job fields); not a feed"],
    // Rentals S3 (20261017220911): the landlord cancels the ONE job linked to
    // their own maintenance request (customer_id = auth.uid()); 'open' is a
    // precondition, the function returns nothing.
    ["public.rentals_cancel_request_job", "single-job mutation on the caller's own job; status is a precondition"],
    // A service_role sweep that tells a series POSTER their own funded visit is
    // still empty tomorrow (20261012195747); it shows no job to anyone else.
    ["public.sweep_unanswered_applications", "service_role sweep telling a poster about their own job; filters is_seed and is_test_member; not a feed"],
    ["public.sweep_unfilled_series_visit_reminders", "service_role sweep notifying the poster of their own series visit; not a feed"],
    // Q1732: an admin clears ONE dispute's test-mode stamps; it locks that
    // dispute's job by id (service_role only). Not a list of jobs.
    ["public.clear_test_mode_dispute_ledger", "service_role single-dispute admin repair; reads its one job by id"],
    // Owner 2026-10-08: reminds or reposts the CALLER-less sweep's own booked
    // jobs; the reposted job reaches browse through the gated surfaces.
    ["public.sweep_confirm_reminders_and_repost", "cron over booked jobs; writes, never lists them to anyone"],
    // Q768: links the caller's own STR turnover to the caller's own job; it
    // reads `status = 'open'` of that one job as a precondition.
    // Declutter "Add a Helpr" (20261017073146): links the caller's own open,
    // not-yet-paid job to the caller's own paid order; status and
    // payment_status of that one job are preconditions, nothing is listed.
    ["public.declutter_link_setup_job", "single-job mutation on the caller's own job; status is a precondition"],
    ["public.link_str_turnover_job", "single-job mutation on the caller's own job; status is a precondition"],
    // Rentals S1 (20261017205605): the same rule for a maintenance request: it
    // links the landlord's own approved request to the landlord's own job and
    // reads `status = 'open'` of that one job as a precondition.
    ["public.link_maintenance_request_job", "single-job mutation on the caller's own job; status is a precondition"],
    // Q1460: books an already-staffed crew (open -> accepted) at its hiring
    // cutoff; a server sweep over funded crews with hired members, not a feed.
    ["public.start_underfilled_crews", "server sweep that books staffed crews; not a feed"],
    // Q1185: completing one direct offer's accept (its own Helpr's, its job
    // locked); 'open' is the offer's precondition. Seed jobs are refused
    // through direct_accept_block_reason, a registered seed-gated surface.
    ["public.complete_direct_offer_accept", "single-job mutation; status is a precondition"],
    ["public.complete_pending_accepts_on_setup", "the profile's own pending accepts; 'open' marks a live direct offer"],
    ["public.expire_unanswered_offers", "sweep over offers, not a browse feed"],
    // Q1409, 20261006023437: one job's free-spot count; the surfaces that list
    // jobs with it (open_jobs_browse and the three browse RPCs) are registered
    // and seed-gated themselves.
    ["public.crew_spots_open", "a per-job count of a crew's free spots; lists nothing"],
    // Q729/Q1282, 20261005172453: the crew pass settles the crews the caller and
    // the person they block share; 'open' is a crew still filling, not a feed.
    ["public.block_user_and_settle", "the caller's own shared crews; 'open' marks a crew still filling"],
    ["public.helper_abort_job", "single-job mutation; status is a precondition"],
    ["public.helper_cancel_booking", "single-job mutation; status is a precondition"],
    // Q2604, 20261102103429: the poster ends one unanswered offer on their own job; 'open' is a precondition.
    ["public.rpc_poster_withdraw_offer", "single-job mutation by its poster; status is a precondition"],
    // Q407 (5)/(6), 20260927012806: each reads 'open' on the VISITS of one
    // series the caller is on (a vacated visit), never a browse list.
    ["public.claim_series_dates", "one series the caller is on; 'open' marks a vacated visit"],
    ["public.end_series_for_banned_account", "server-only ban path over the banned account's own series; 'open' marks visits to cancel or hand back"],
    ["public.offer_series_dates", "one series the caller posted; 'open' marks a vacated visit"],
    ["public.series_release_dates", "one series' visits; 'open' marks a vacated visit"],
    // Q327, 20260927012042: the ban trigger's settlement over the banned
    // account's own one-off jobs; 'open' is a status it settles, not a feed.
    ["public.settle_one_off_jobs_for_banned_account", "server-only ban path over the banned account's own one-off jobs; 'open' is a status to settle"],
    ["public.report_helper_no_show", "single-job mutation; status is a precondition"],
    ["public.rpc_open_dispute", "single-job mutation; status is a precondition"],
    ["public.rpc_report_crew_member_problem", "JWO-23 (20261228095932): single-job mutation by the job's poster; the 'open' is the dispute's status, a precondition"],
    ["public.rpc_answer_dispute","JOB-456 (20261207105243): single-job mutation by the job's poster on its open dispute; the 'open' is the dispute's status, a precondition"],
    // The shared body rpc_open_dispute now delegates to, so the platform's own
    // filings (an undelivered revision past its deadline) take the identical
    // path a person's do. Same shape as its caller: one job by id.
    ["public.open_dispute_as", "single-job mutation; status is a precondition"],
    // 20260915034822 gave it the job row FOR UPDATE (lock order jobs ->
    // disputes); the 'open' it reads is the DISPUTE's status, not a feed.
    ["public.rpc_decide_dispute", "single-job admin mutation; the 'open' it reads is the dispute's status"],
    // The `status = 'open'` it reads is DISPUTES.status (the live dispute on
    // one job the caller opened), not jobs.status — re-created by
    // 20260908024937 so the helper-opener can withdraw.
    ["public.rpc_withdraw_dispute", "single-job mutation on the caller's own dispute; status is a precondition"],
    ["public.settle_dispute_record", "single-job mutation; status is a precondition"],
    ["public.can_message_in_job", "authorisation check on one job"],
    // Counts the POSTER'S OWN open jobs to enforce a cap. Their own fixtures
    // should count against their own cap.
    ["public.enforce_open_job_limit", "BEFORE-trigger counting the poster's own open jobs"],
    // The helper's own applications. A fixture job you applied to must keep
    // rendering on your activity screen after the flag flips, or the row you
    // are looking at silently vanishes.
    ["public.get_jobs_for_my_applications", "the caller's OWN applications, not a public feed"],
    // Q2742 (20261105102419): the offeree's own pending direct offers (offered_to_helper_id = auth.uid()); its
    // `status = 'open'` keeps a job a Helpr is already on out of the list, as the policy would. Not a feed.
    ["public.get_my_pending_direct_offers", "the caller's own pending direct offers (offered_to_helper_id = auth.uid()); not a feed"],
    // 20260925154606 (Q407): a BEFORE-UPDATE trigger judging the ONE row being
    // written; `OLD.status = 'open'` is its hire carve-out, and the jobs read
    // the scan pairs it with is the crew fee ledger's RLS policy in the same file.
    ["public.enforce_poster_jobs_money_lock", "BEFORE-trigger on one row; status is a precondition"],
    // 20260925154606 (Q407): the crew roll-up closes ONE under-filled crew's
    // staffing (open -> accepted) on the job the caller is on.
    ["public.rpc_group_member_mark_done", "single-job mutation on the caller's own crew; status is a precondition"],
    // b60 per-member crew pay (20261101044659): approve locks ONE job by id; the
    // due list is service_role only (process-scheduled-payouts), never a client feed.
    ["public.rpc_poster_approve_member", "single-job mutation on the poster's own crew; status is a precondition"],
    ["public.crew_members_due_early_payout", "service_role-only payout list for process-scheduled-payouts; no client can read it"],
    ["public.rpc_poster_report_member_no_show", "single-job mutation on the poster's own crew (JOBS-3); status is a precondition"],
    // 20260926034237 (Q342): locks ONE job by id to settle its chargeback; the
    // 'open' it tests is disputes.status, not a jobs feed.
    ["public.settle_dispute_by_chargeback", "single-job money settlement by id; 'open' is the dispute's status"],
    // Quotes (20261018155222): cancel_quote_request deletes the caller's ONE
    // never-funded quote job by id; the hire trigger re-reads the ONE job whose
    // payment it is reacting to. 'open' is a precondition in both, never a feed.
    ["public.cancel_quote_request", "single-job mutation on the caller's own quote job; status is a precondition"],
    ["public.quote_job_funded_hires_quoter", "AFTER-trigger re-reading the one job being funded; status is a precondition"],
    // Job visits (20261209235000, 20261209235001): each reads ONE job's 'open' status as a precondition for a visit
    // the caller is party to (the poster or that Helpr), or, in the sweep, for a reminder on an ACCEPTED visit; none
    // lists jobs to anyone. Who may ASK to visit a seed job is request_job_visit's seed_hidden_for check (the apply gate's).
    ["public.get_job_visits", "the visits on ONE job, to its poster or that Helpr only; 'open' gates the street, not a feed"],
    ["public.sweep_job_visit_reminders", "service-only reminder for accepted visits; 'open' is a precondition, not a feed"],
    ["public.job_visit_chat_open", "authorisation check on one job (the caller's own accepted visit)"],
    ["public.can_send_message_to_in_job", "authorisation check on one job and one receiver"],
    // Audit train 12-22: each answers staff, the clock or one member about one job; none lists open jobs to anyone.
    ["public.admin_flagged_job_count", "admin-only count of listings waiting on a staff look; leaves is_seed jobs out itself"],
    ["public.admin_queue_counts", "admin-only queue counts; the 'open' it reads is an exception's, a dispute's or a report's status"],
    ["public.job_not_open_yet", "yes/no about ONE job; applies seed_hidden_in_discovery itself, returns no job content"],
    ["public.held_push_left_out", "service-only yes/no about ONE phone alert already written to one member; returns a reason word, no job content"],
    ["public.resolve_dispute_and_release", "settles ONE dispute the caller is party to; 'open' is the dispute's status"],
    ["public.sweep_jobs_needs_you_reminders", "service-only reminders to the people already on a job; 'open' is a precondition, not a feed"],
  ]);

  it("every migration object that SELECTS open jobs is gated or declared not-a-feed", () => {
    const registered = new Set(SEED_GATED_SURFACES.map((s) => s.object.toLowerCase()));

    const header = /CREATE (?:OR REPLACE )?(?:FUNCTION|VIEW)\s+(public\.\w+)/gi;
    const selectsOpenJobs = new Set<string>();
    const dropped = new Set<string>();
    for (const { sql } of FILES) {
      const heads = [...sql.matchAll(header)];
      heads.forEach((h, i) => {
        const body = sql.slice(
          (h.index ?? 0) + h[0].length,
          i + 1 < heads.length ? heads[i + 1].index : sql.length,
        );
        if (
          /\b(?:FROM|JOIN)\s+(?:public\.)?jobs\b/i.test(body) &&
          /\bstatus\s*(?:::\s*\w+)?\s*=\s*'open'/i.test(body)
        ) {
          selectsOpenJobs.add(h[1].toLowerCase());
        }
      });
      for (const d of sql.matchAll(
        /DROP\s+(?:FUNCTION|VIEW)\s+(?:IF EXISTS\s+)?(public\.\w+)/gi,
      )) {
        dropped.add(d[1].toLowerCase());
      }
    }
    for (const d of dropped) selectsOpenJobs.delete(d);
    const discovered = [...selectsOpenJobs];

    // Sanity: the discovery must find things, or this passes vacuously.
    expect(discovered.length, "discovery found nothing — the extraction drifted").toBeGreaterThan(0);

    // NO "the browse RPCs must appear here" ANCHOR, and the reason is worth
    // stating because the obvious version of it is wrong. The three browse RPCs
    // read the GATED VIEW `open_jobs_browse` (which carries
    // `NOT is_seed OR NOT seed_jobs_hidden_publicly()`), so in migration TEXT
    // they do not present as `FROM jobs` + `status = 'open'` and this scan does
    // not discover them. That is correct behaviour, not a gap: they inherit the
    // gate from the view, and the caller-based check below is what covers them.
    //
    // The positive anchor here is the anti-rot rule instead. Every one of the
    // NOT_A_PUBLIC_FEED entries must still be discovered, so if the extraction
    // ever breaks, all of them go stale at once and this fails loudly rather
    // than quietly finding nothing. A guard needs SOME assertion that fails
    // when it stops working; this is that assertion.

    // Anti-rot: an allowlist entry for something no longer discovered is stale
    // and must be removed, so the list can only shrink.
    const stale = [...NOT_A_PUBLIC_FEED.keys()].filter((o) => !discovered.includes(o));
    expect(stale, "stale NOT_A_PUBLIC_FEED entries — remove them").toEqual([]);

    const unaccounted = discovered
      .filter((o) => !registered.has(o) && !NOT_A_PUBLIC_FEED.has(o))
      .sort();
    expect(
      unaccounted,
      `These objects select open jobs but are neither registered as seed-gated ` +
        `surfaces nor declared NOT_A_PUBLIC_FEED. Either give them the gate and ` +
        `register them, or declare why they are not a public feed.`,
    ).toEqual([]);
  });

  it("every object that CALLS the seed gate is registered as a gated surface", () => {
    const registered = new Set(SEED_GATED_SURFACES.map((s) => s.object.toLowerCase()));

    // Union across every definition in history, not just the latest: if any
    // revision of an object ever consulted the gate, it is a gated surface and
    // must be on the list. Conservative in the safe direction.
    //
    // The body ends at the DEFINITION's end, not at the next `CREATE` header.
    // Header-to-header swallows whatever sits BETWEEN two definitions — prose
    // and, in a migration that guards its DDL, `to_regprocedure('public.
    // seed_jobs_hidden_publicly()')` replay checks. 20260915045110 has exactly
    // that shape and the wide slice read the gate check belonging to
    // `open_jobs_browse` (registered, gated) as belonging to
    // `get_jobs_for_my_applications` (which has no is_seed filter and never
    // had one). Registering a non-feed to silence that would have been a lie
    // on the list this file exists to keep honest. Measured before changing:
    // the narrower slice drops that one false positive and nothing else.
    const header = /CREATE (?:OR REPLACE )?(?:FUNCTION|VIEW)\s+(public\.\w+)/gi;
    const callers = new Set<string>();
    const dropped = new Set<string>();
    /** End of the definition starting at `from`: its dollar-tag close, else its `;`. */
    const definitionEnd = (sql: string, from: number, limit: number): number => {
      const tag = sql.slice(from, limit).match(/\$[A-Za-z_]*\$/)?.[0];
      if (tag) {
        const open = sql.indexOf(tag, from) + tag.length;
        const close = sql.indexOf(tag, open);
        if (close > 0) return Math.min(close + tag.length, limit);
      }
      const semi = sql.indexOf(";", from);
      return semi < 0 ? limit : Math.min(semi, limit);
    };
    for (const { sql } of FILES) {
      const heads = [...sql.matchAll(header)];
      heads.forEach((h, i) => {
        const start = (h.index ?? 0) + h[0].length;
        const limit = i + 1 < heads.length ? (heads[i + 1].index ?? sql.length) : sql.length;
        const body = sql.slice(start, definitionEnd(sql, start, limit));
        if (body.includes(SEED_VISIBILITY_AUTHORITY)) callers.add(h[1].toLowerCase());
      });
      for (const d of sql.matchAll(
        /DROP\s+(?:FUNCTION|VIEW)\s+(?:IF EXISTS\s+)?(public\.\w+)/gi,
      )) {
        dropped.add(d[1].toLowerCase());
      }
    }
    // The authority defines itself; it is not one of its own consumers.
    callers.delete(SEED_VISIBILITY_AUTHORITY.toLowerCase());
    for (const d of dropped) callers.delete(d);

    // Same sanity floor as above: a discovery that finds nothing passes for
    // exactly the reason this file exists to prevent.
    expect(
      callers.size,
      "found NO callers of the seed gate — the extraction has drifted",
    ).toBeGreaterThan(0);

    expect(
      [...callers].filter((c) => !registered.has(c)).sort(),
      `These objects call ${SEED_VISIBILITY_AUTHORITY}() — so they ARE seed-gated ` +
        `surfaces — but are absent from SEED_GATED_SURFACES, which means nothing ` +
        `asserts they keep the gate. Add them to showSeedJobs.ts.`,
    ).toEqual([]);
  });

  it("keeps `p_include_seed` narrowing-only — a caller can hide fixtures, never re-admit them", () => {
    const { body } = latestDefinition("public.get_ranked_open_jobs");
    // `NOT is_seed OR (p_include_seed AND NOT <flag>)`: the argument is
    // AND-ed with the flag, so `p_include_seed => true` cannot widen.
    expect(executable(body)).toMatch(
      /NOT j\.is_seed OR \(\s*p_include_seed AND NOT [\w.]*seed_hidden\s*\)/,
    );
  });

  it("no client-side seed flag survives", () => {
    // The constant that could only ever reach one of the three surfaces. If
    // it comes back as live code, this file's whole premise is wrong.
    // Comments are stripped first: showSeedJobs.ts names the retired constant
    // in prose on purpose, so the next reader can find out where it went.
    //
    // WAS a two-regex stripper (`/\/\*[\s\S]*?\*\//g`, then a line-comment
    // pass). A regex does not know it is inside a string, so the `/` + `*` in
    // a regex literal or a URL opened a "comment" that ran to the next `*` +
    // `/` anywhere later in the file and DELETED everything between — 157 of
    // 1,054 source files in this repo lose real code to that chain. A scan
    // over an emptied file finds nothing and reports green, which is this
    // guard's own failure mode pointed inward. `blankNonCode` is a single
    // string-aware pass that BLANKS rather than deletes (and blanks string
    // bodies too, so the identifier only counts as live code), so no file this
    // walker visits can be silently emptied before it is searched.
    const srcDir = resolve(__dirname, "..");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = resolve(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (
          /\.tsx?$/.test(entry.name) &&
          !entry.name.endsWith("parity.test.ts") &&
          // Same race as the walker above: the edge harness's `.gen.ts` temp
          // files vanish between readdir and read under the full suite.
          !/\.gen\.tsx?$/.test(entry.name)
        ) {
          let content: string;
          try {
            content = readFileSync(path, "utf8");
          } catch {
            continue;
          }
          if (blankNonCode(content).includes("SHOW_SEED_JOBS_PUBLICLY")) {
            offenders.push(path);
          }
        }
      }
    };
    walk(srcDir);
    expect(offenders).toEqual([]);
  });
});

// The seed gate on the anon landing teaser — the surface whose omission WAS
// the 2026-09-02 bug. Its latest definition is 20260904203654; strip the gate
// there and the flag flips every other surface quiet while the public page
// keeps advertising fixture jobs.
// @mutate supabase/migrations/20261115064940_teaser_profile_instant_match_hide_blocked.sql | AND (NOT j.is_seed OR NOT public.seed_jobs_hidden_publicly()) |
// @mutate src/config/showSeedJobs.parity.test.ts |     ["public.declutter_link_setup_job", "single-job mutation on the caller's own job; status is a precondition"],\n | \n
