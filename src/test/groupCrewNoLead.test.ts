import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { walkSource } from "./helpers/walkSource";
import {
  CREW_COMPLETES_WHEN_HIRED_DONE,
  CREW_FEE_PAYS_UNCONFIRMED,
} from "../../supabase/functions/_shared/crewShares";
import { readdirSync } from "./helpers/trackedFiles";

/**
 * THE CLASS: something a crew's "lead" gets that the rest of the crew does not.
 *
 * Owner decision, docs/OPEN.md Q407 (2026-09-25): a crew has NO lead. Every
 * hired member is equal in access, messaging the poster, pay share,
 * cancellation-fee share and review. Before 20260925154606, jobs.helper_id
 * named the first hire and every rule keyed on it handed that one member the
 * job row (UPDATE policy), the job-level completion (create-payment release),
 * the whole late-cancellation fee (void-cancelled-payments), the only review
 * and the proof-photo folder.
 *
 * The fix is structural: jobs.helper_id is NULL on every group job, enforced
 * in every context by trg_group_job_has_no_lead, so every helper_id-keyed rule
 * grants NOTHING on a crew and each crew need is built on the roster. These
 * are the standing guards, all read from the world:
 *
 *   1. the invariant: no writer, server included, can name a lead;
 *   2. an exact, two-way inventory of every function that authorises a caller
 *      through jobs.helper_id without reading the roster — each is dead on a
 *      crew by (1); a NEW one fails here until someone decides whether a crew
 *      needs its own version;
 *   3. the hire never writes helper_id, and freezes each member's share;
 *   4. the crew's fee, strike, completion, reviews and proof photos run on
 *      the roster; the two owner rules agree between SQL and TypeScript;
 *   5. the money paths (edge) read the roster: create-payment's escrow refund
 *      re-reads it after its claim, and a stuck claim pages.
 *
 * Behaviour (red before, 3x replay): src/test/pglite/groupCrewNoLead.pglite.mjs.
 */

// @mutate supabase/migrations/20261027185146_card_hold_at_post.sql | IF NOT public.job_payment_is_listed(v_payment) THEN | IF false THEN
// @mutate supabase/migrations/20261027185146_card_hold_at_post.sql |   IF v_pay = 'held' THEN\n    RAISE EXCEPTION 'payment_not_captured'\n      USING | IF false THEN\n    RAISE EXCEPTION 'payment_not_captured'\n      USING
// @mutate supabase/migrations/20260925154606_group_crew_has_no_lead.sql |   IF NEW.is_group_job IS TRUE AND NEW.helper_id IS NOT NULL THEN | IF public.is_server_context() THEN RETURN NEW; END IF;\n  IF NEW.is_group_job IS TRUE AND NEW.helper_id IS NOT NULL THEN
// @mutate supabase/migrations/20260925154606_group_crew_has_no_lead.sql |   BEFORE INSERT OR UPDATE OF helper_id, is_group_job, helpers_needed ON public.jobs |   BEFORE INSERT OR UPDATE OF helper_id ON public.jobs
// @mutate supabase/migrations/20260925154606_group_crew_has_no_lead.sql |     AND NOT public.is_server_context()\n     AND (OLD.payment_status IS DISTINCT FROM 'unpaid' |     AND false\n     AND (OLD.payment_status IS DISTINCT FROM 'unpaid'
// @mutate supabase/migrations/20261103025348_crew_seat_takes_helpr_schedule_lock.sql |   INSERT INTO public.group_job_helpers (job_id, helper_id, slot_no, share_cents) |   UPDATE public.jobs SET helper_id = v_helper_id WHERE id = v_job_id;\n  INSERT INTO public.group_job_helpers (job_id, helper_id, slot_no, share_cents)
// @mutate supabase/migrations/20261103025348_crew_seat_takes_helpr_schedule_lock.sql |         status = (CASE WHEN v_current >= v_needed THEN 'accepted' ELSE 'open' END)::job_status |         status = CASE WHEN v_current >= v_needed THEN 'accepted' ELSE 'open' END
// Q706: the rule's NEWEST definition is 20261004193450 (false); the twin check reads that one.
// @mutate supabase/migrations/20261004193450_hire_moment_is_the_accept.sql | AS $function$ SELECT false $function$; | AS $function$ SELECT true $function$;
// @mutate supabase/migrations/20261108200000_poster_cancel_refused_once_work_started.sql |     INSERT INTO public.crew_cancellation_fee_shares\n      (job_id | --\n      (job_id
// @mutate supabase/migrations/20260925154606_group_crew_has_no_lead.sql |       ADD CONSTRAINT reviews_one_per_reviewee_per_job UNIQUE (job_id, reviewer_id, reviewee_id); |       ADD CONSTRAINT reviews_one_per_reviewee_per_job UNIQUE (job_id, reviewer_id);
// @mutate supabase/migrations/20260925154606_group_crew_has_no_lead.sql |     AND reviewer_id = NEW.reviewee_id\n |     AND true\n
// @mutate supabase/migrations/20260925154606_group_crew_has_no_lead.sql |       OR public.is_crew_member_of_job_folder(name)\n    )\n  );\n\nDROP POLICY IF EXISTS "Users can read | \n    )\n  );\n\nDROP POLICY IF EXISTS "Users can read
// @mutate src/components/PhotoProof.tsx |   if (crew) {\n    const { data, error } = await supabase.rpc( |   if (false) {\n    const { data, error } = await supabase.rpc(
// @mutate src/pages/jobs/appliedJobCard/steps/HelperPhotoAsk.tsx |       label="Before photo"\n      crew={crew} |       label="Before photo"
// @mutate supabase/migrations/20260925154606_group_crew_has_no_lead.sql |   ON public.tips (job_id, helper_id)\n  WHERE source = 'auto'; |   ON public.tips (job_id)\n  WHERE source = 'auto';
// @mutate supabase/migrations/20261222200102_auto_tip_goes_to_each_crew_member.sql |   WHERE j.status = 'completed'::job_status\n    AND j.is_group_job IS TRUE |   WHERE j.status = 'completed'::job_status\n    AND j.is_group_job IS NOT TRUE
// @mutate supabase/functions/create-payment/index.ts |             await postSlackOpsAlert({\n              kind: "money_at_risk",\n              severity: "critical",\n              title: "Crew job stuck in 'cancelling' | console.log({\n              kind: "money_at_risk",\n              severity: "critical",\n              title: "Crew job stuck in 'cancelling'

const root = resolve(__dirname, "../..");
const MIGRATIONS = resolve(root, "supabase/migrations");
const read = (rel: string) => readFileSync(resolve(root, rel), "utf8");
const EFFECTIVE = effectiveDefs(MIGRATIONS);
const body = (name: string) => blankSqlComments(EFFECTIVE.get(name)?.stmt ?? "");
const allMigrationSql = () =>
  readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => ({ f, sql: blankSqlComments(read(`supabase/migrations/${f}`)) }));

/** A caller authorised through jobs.helper_id: `helper_id = auth.uid()` and its spellings. */
const HELPER_ID_KEYED =
  /\bhelper_id\s*(?:=|IS NOT DISTINCT FROM|IS DISTINCT FROM)\s*(?:\(SELECT auth\.uid\(\)\)|auth\.uid\(\)|v_uid|v_user|_user_id|_sender|_reviewer_id|_uid)\b|(?:auth\.uid\(\)|v_uid|v_user|_user_id)\s*(?:=|IS NOT DISTINCT FROM|IS DISTINCT FROM)\s*(?:\w+\.)?helper_id\b/i;

/**
 * Every function that authorises a caller through jobs.helper_id and never
 * reads the roster, with why that grants nothing to anyone on a crew. EXACT
 * and two-way: a new one fails until it is classified; a removed or
 * roster-aware one fails until it is taken off.
 */
const SINGLE_HELPER_ONLY: Record<string, string> = {
  answer_job_visit: "Job visits (20261209235000): the helper_id it keys on is job_visits.helper_id, the Helpr who asked to SEE an open job before applying, never jobs.helper_id; a visit grants nothing on the job and exists before any hire, crew or not",
  cancel_job_visit: "Job visits (20261209235000): the helper_id it keys on is job_visits.helper_id, the Helpr who asked to SEE an open job before applying, never jobs.helper_id; a visit grants nothing on the job and exists before any hire, crew or not",
  get_job_visits: "Job visits (20261209235000): the helper_id it keys on is job_visits.helper_id, the Helpr who asked to SEE an open job before applying, never jobs.helper_id; a visit grants nothing on the job and exists before any hire, crew or not",
  request_job_visit: "Job visits (20261209235000): the helper_id it keys on is job_visits.helper_id, the Helpr who asked to SEE an open job before applying, never jobs.helper_id; a visit grants nothing on the job and exists before any hire, crew or not",
  rpc_guarantee_helpr_answer: "Helpr Guarantee (Q2450, 20261027200455): a request opens only on a one-Helpr job (rpc_guarantee_open refuses j.is_group_job), so its Helpr is the job's single helper_id; a crew member is never granted anything",
  rpc_guarantee_mark_fixed: "Helpr Guarantee (Q2450): the same one-Helpr request as rpc_guarantee_helpr_answer (rpc_guarantee_open refuses a crew job), answered by the job's single Helpr",
  rpc_admin_end_recurring_series: "reads helper_id only to REFUSE an admin who worked the series (admin_is_party); it grants nothing, and a recurring series is a one-Helpr booking",
  nudge_confirm: "one-Helpr booking by design (owner 2026-10-08): a crew's members confirm on their roster rows (rpc_group_member_confirm)",
  enforce_revision_columns_client_lock: "JOB fix clock (20261221202009): reads helper_id only to decide whom to REFUSE (the poster or the single Helpr writing the fix status, deadlines or count directly); it grants nothing, and a crew member matches no jobs UPDATE policy",
  rentals_propose_visit: "Rentals S3 (20261017221621): only the job's single CONFIRMED Helpr may offer a visit time; a crew member is refused (job_not_found), never granted. No crew job is ever linked to a maintenance request: link_maintenance_request_job refuses a group job (Q2081, 20261107031822)",
  rentals_visit_for_job: "Rentals S3: reads the visit for the single confirmed Helpr or the poster; a crew member gets no rows, never another member's access",
  rpc_answer_refund_request: "Board 141 (20261021102943): reads helper_id only to check the request's Helpr is still the job's Helpr; refund requests refuse a crew job outright (refund_request_assert_job_open: refund_request_crew_job), so a crew member is never granted anything",
  get_closed_application_job_labels: "JOBS-12 (20261031021424): keys on applications.helper_id, the caller's OWN application, never jobs.helper_id; returns only the title and date of a job the caller applied to, so a crew member reads their own applications and is granted nothing else",
  propose_job_continue_day: "continue another day (20261101231015): refuses a group job outright (continue_day_not_in_progress on is_group_job), so a crew member is never granted anything",
  confirm_job_continue_day: "continue another day (20261101231015): only a day set on a one-Helpr job exists (propose refuses a crew), so helper_id is the one Helpr",
  confirm_job_still_on: "JOB-238 (20261206043000): the day-before confirm; a crew has no lead (Q407), so on a crew job helper_id is NULL, only the poster's side can be stamped and a crew member gets not_your_job, granted nothing",
  report_continue_day_missed: "owner #4 (20261108214605): refuses a group job outright (continue_day_missed_not_live on is_group_job), and a continue day exists only on a one-Helpr job, so helper_id is the one Helpr",
  accept_job_offer: "the single Helpr's Accept (Q1180); it refuses a group job outright (group_job_not_supported), a crew confirms through rpc_group_member_confirm",
  claim_series_dates: "a recurring series is never a group job (20260831200113 constraint); each date has one Helpr",
  can_review_job: "legacy, service_role only; the review gates are enforce_review_validity + the INSERT policy, both roster-aware",
  end_recurring_series: "a recurring series is never a group job (20260831200113 constraint)",
  enforce_dispute_markers_server_owned: "a crew member cannot write jobs at all (no UPDATE policy match)",
  enforce_application_party_columns: "Q1234: matches applications.helper_id (the applicant's own row), not jobs.helper_id; it decides who edits an application's note, nothing about a hire",
  enforce_helper_completion_gates: "judges the single Helpr's job-level Done; a crew completes through the roster roll-up",
  enforce_helper_jobs_column_whitelist: "the single Helpr's jobs UPDATE whitelist; a crew member matches no jobs UPDATE policy",
  give_up_series_dates: "a recurring series is never a group job (20260831200113 constraint)",
  helper_abort_job: "the single Helpr aborting; a crew member leaves through helper_cancel_booking's crew branch",
  helper_mark_on_the_way: "single-helper tracking; a crew uses rpc_group_member_on_the_way",
  mark_helper_arrival: "single-helper arrival; a crew uses rpc_group_member_mark_arrival",
  my_applications_paused_until: "FTU-1658 (20261209121000): reads the CALLER's own helper_shadowbans end (helper_shadowbans.helper_id is the paused member, not a job's Helpr); it authorises nothing on any job, and a crew member's pause is that same row",
  prevent_job_field_escalation: "a crew member cannot write jobs at all",
  respond_job_detail_change: "Q1254: matches job_detail_change_answers.helper_id (the caller's own answer row); who is booked comes from job_booked_helpr_ids, which reads the crew roster, so a crew's every member answers",
  enforce_jobs_proof_arrays_only_grow: "Q2839 (20261130030041): only the single assigned Helpr may remove a path from jobs.proof_before_urls / proof_after_urls; a crew member's proof is its own group_job_helpers row, appended only through rpc_group_member_set_proof (SECURITY DEFINER), and a crew member matches no jobs UPDATE policy",
  enforce_identity_before_start:"the single booked Helpr's On the way (trg_jobs_identity_before_start on jobs); a crew member's start is gated by its own trg_crew_identity_before_start (20261021081258)",
  rpc_helper_mark_done: "single-helper Done; a crew uses rpc_group_member_mark_done",
  // CMP-4 instant book: a booking is a single-Helpr direct offer; rpc_instant_book refuses a crew job
  // (instant_book_block_reason), so neither has a crew version.
  rpc_instant_book_decline: "single-Helpr instant booking (a crew job is never booked)",
  rpc_set_instant_book_floor: "the Helpr's own floors; reads helper_id of instant_book_floors, not a job's",
  withdraw_job_schedule_change: "withdraws a date/time request; request_job_schedule_change refuses group jobs (is_group_job), so no crew request exists to withdraw (board 66/172 slice 3)",
  save_weekly_availability: "matches helper_availability.helper_id (the caller's own weekly hours), not jobs: nothing crew-specific (re-read for Q728)",
  set_day_off: "JOB-251 (20261222070105): matches helper_availability.helper_id (the caller's own day off), not jobs: nothing crew-specific",
  user_has_pending_application: "a pending application, not a hire",
  notify_poster_on_application_withdrawn: "F297 (20261111195445): matches applications.helper_id (OLD.helper_id = auth.uid(), the applicant withdrawing their own pending row), not jobs.helper_id; it only tells the poster, grants nothing and decides nothing about a hire",
  audit_admin_job_status_change: "NOID-23 (20261031213213): an audit-log trigger that grants nothing; it reads customer_id/helper_id only to SKIP logging an admin's own member move as an override. An admin in a crew is not jobs.helper_id, so their move is still logged (over-logged, never hidden)",
};

describe("a crew has no lead (Q407)", () => {
  it("1. no writer, the server included, can name a lead on a group job", () => {
    const fn = body("enforce_group_job_has_no_lead");
    expect(fn, "the invariant trigger function is gone").not.toHaveLength(0);
    const leadCheck = fn.indexOf("IF NEW.is_group_job IS TRUE AND NEW.helper_id IS NOT NULL THEN");
    expect(leadCheck).toBeGreaterThan(-1);
    // Context-free: nothing may return early before the lead check.
    expect(fn.slice(0, leadCheck), "a context early-return lets some writer name a lead").not.toMatch(/RETURN NEW|is_server_context/);
    // The shape lock: helpers_needed / is_group_job are fixed once funded or hired.
    expect(fn).toMatch(/NEW\.helpers_needed IS DISTINCT FROM OLD\.helpers_needed[\s\S]*NEW\.is_group_job IS DISTINCT FROM OLD\.is_group_job[\s\S]*NOT public\.is_server_context\(\)[\s\S]*group_job_helpers/);
    // The trigger that runs it, newest statement in the world.
    const creates = allMigrationSql().flatMap(({ sql }) =>
      [...sql.matchAll(/CREATE TRIGGER trg_group_job_has_no_lead\s+([\s\S]*?)\s+FOR EACH ROW EXECUTE FUNCTION (?:public\.)?(\w+)/gi)].map((m) => m),
    );
    expect(creates.length).toBeGreaterThan(0);
    const last = creates[creates.length - 1];
    expect(last[2]).toBe("enforce_group_job_has_no_lead");
    expect(last[1]).toMatch(/BEFORE INSERT OR UPDATE OF helper_id, is_group_job, helpers_needed ON public\.jobs/);
  });

  it("2. every function that authorises through jobs.helper_id without the roster is classified", () => {
    const found = [...EFFECTIVE.entries()]
      .filter(([, d]) => {
        const b = blankSqlComments(d.stmt);
        return HELPER_ID_KEYED.test(b) && !/group_job_helpers/i.test(b);
      })
      .map(([n]) => n)
      .sort();
    // Inventory floor: the class is real and the pattern still finds it.
    expect(found.length).toBeGreaterThan(10);
    expect(found, "an unclassified helper_id-keyed rule: decide whether a crew needs its own (roster) version").toEqual(
      Object.keys(SINGLE_HELPER_ONLY).sort(),
    );
    // And the rules a crew DOES need read the roster.
    for (const fn of ["is_party_to_job", "user_may_see_job_address", "can_message_in_job", "can_send_message_to_in_job", "enforce_review_validity", "poster_cancel_job", "apply_cancellation_violation_consequence", "is_crew_member_of_job_folder"]) {
      expect(body(fn), `${fn} no longer reads the roster`).toMatch(/group_job_helpers/);
    }
  });

  it("3. the hire adds a member, never a lead, and freezes that member's share", () => {
    const fn = body("accept_group_application");
    expect(fn, "accept_group_application writes jobs.helper_id again").not.toMatch(/\bhelper_id\s*=/);
    expect(fn).toMatch(/INSERT INTO public\.group_job_helpers \(job_id, helper_id, slot_no, share_cents\)/);
    expect(fn).toMatch(/public\.crew_slot_share_cents\(/);
    // The status CASE must be cast: a CASE of bare literals is text, which
    // Postgres will not assign to the job_status enum (every hire raised).
    expect(fn).toMatch(/\(CASE WHEN v_current >= v_needed THEN 'accepted' ELSE 'open' END\)::job_status/);
    // The split is exact: floor(T/N) + 1 cent for the first T mod N slots.
    expect(body("crew_slot_share_cents")).toMatch(/p_total_cents \/ GREATEST[\s\S]*p_slot < p_total_cents % GREATEST/);
    // Nobody but a server context moves a slot or a share.
    expect(body("freeze_crew_member_share")).toMatch(/NEW\.slot_no IS DISTINCT FROM OLD\.slot_no OR NEW\.share_cents IS DISTINCT FROM OLD\.share_cents[\s\S]*NOT public\.is_server_context\(\)/);
    // Every hire needs a funded job (the funding gate saw only the lead's write). Q2399 (20261027185146): a crew hire
    // is an offer, so a job whose card is held is enough to add the member; their Confirm is the commitment, and a
    // seat on a held card is never confirmed, whoever writes it (crew_seat_held_is_never_confirmed).
    expect(body("enforce_group_roster_award_gate")).toMatch(/IF NOT public\.job_payment_is_listed\(v_payment\) THEN\s+RAISE EXCEPTION/);
    expect(body("enforce_crew_seat_held_never_confirmed")).toMatch(/IF v_pay = 'held' THEN\s+RAISE EXCEPTION 'payment_not_captured'/);
  });

  it("4a. the owner rules are ONE place each, and SQL and TypeScript agree", () => {
    const sqlRule = (name: string) => {
      const m = /AS \$function\$\s*SELECT (true|false)\s*\$function\$/i.exec(EFFECTIVE.get(name)?.stmt ?? "");
      expect(m, `${name} is not a constant rule any more`).not.toBeNull();
      return m![1] === "true";
    };
    expect(sqlRule("crew_fee_pays_unconfirmed")).toBe(CREW_FEE_PAYS_UNCONFIRMED);
    expect(sqlRule("crew_completes_when_hired_done")).toBe(CREW_COMPLETES_WHEN_HIRED_DONE);
    expect(body("rpc_group_member_mark_done")).toMatch(/public\.crew_completes_when_hired_done\(\) AND v_filled >= 1/);
  });

  it("4b. a crew's late-cancellation fee is one ledger row per hired member, priced on their frozen share", () => {
    const fn = body("poster_cancel_job");
    const insertAt = fn.indexOf("INSERT INTO public.crew_cancellation_fee_shares");
    expect(insertAt, "poster_cancel_job no longer writes the crew ledger").toBeGreaterThan(-1);
    // The pricing branch: from its `IF v_crew THEN` to the single path's ELSE.
    const crewAt = fn.lastIndexOf("IF v_crew THEN", insertAt);
    expect(crewAt).toBeGreaterThan(-1);
    const crew = fn.slice(crewAt, fn.indexOf("ELSE", insertAt));
    expect(crew).toMatch(/INSERT INTO public\.crew_cancellation_fee_shares/);
    expect(crew).toMatch(/COALESCE\(g\.share_cents/);
    expect(crew).toMatch(/public\.crew_fee_pays_unconfirmed\(\) OR g\.helper_confirmed_at IS NOT NULL/);
    expect(crew, "the crew fee reads the (NULL) lead").not.toMatch(/v_job\.helper_id/);
    expect(fn).toMatch(/crew_fee_exceeds_budget/);
    // Nobody but poster_cancel_job writes the ledger.
    const writers = [...EFFECTIVE.entries()]
      .filter(([, d]) => /INSERT INTO public\.crew_cancellation_fee_shares/i.test(blankSqlComments(d.stmt)))
      .map(([n]) => n);
    expect(writers).toEqual(["poster_cancel_job"]);
  });

  it("4c. one review per Helpr: the key, the validity gate and the double-blind pairing", () => {
    const sql = allMigrationSql().map(({ sql }) => sql).join("\n");
    expect(sql).toMatch(/ADD CONSTRAINT reviews_one_per_reviewee_per_job UNIQUE \(job_id, reviewer_id, reviewee_id\)/);
    expect(sql).toMatch(/= ARRAY\['job_id', 'reviewer_id'\][\s\S]{0,200}DROP CONSTRAINT/);
    const validity = body("enforce_review_validity");
    expect(validity).toMatch(/IF v_job\.is_group_job IS TRUE THEN[\s\S]*v_reviewee_on_crew[\s\S]*v_reviewer_on_crew/);
    const reveal = body("set_review_visibility");
    expect(reveal, "the reveal pairs a review with any review naming its reviewer").toMatch(/AND reviewee_id = NEW\.reviewer_id\s+AND reviewer_id = NEW\.reviewee_id/);
  });

  it("4d. every crew member files and reads the job's proof photos, through their own roster row", () => {
    const sql = allMigrationSql();
    const lastPolicy = (name: string) =>
      sql.flatMap(({ sql: s }) => [...s.matchAll(new RegExp(`CREATE POLICY "${name}"[\\s\\S]*?;`, "g"))].map((m) => m[0])).slice(-1)[0] ?? "";
    expect(lastPolicy("Users can upload proof photos to own folder")).toMatch(/is_crew_member_of_job_folder\(name\)/);
    expect(lastPolicy("Users can read proof photos for their jobs")).toMatch(/is_crew_member_of_job_folder\(name\)/);
    // UPDATE/DELETE stay the uploader's own or a party's: no member edits another's evidence.
    expect(lastPolicy("Users can update their own proof photos")).not.toMatch(/is_crew_member_of_job_folder/);
    expect(lastPolicy("Users can delete their own proof photos")).not.toMatch(/is_crew_member_of_job_folder/);

    // Inventory from the client: every writer of jobs.proof_*_urls.
    const writers = walkSource([resolve(root, "src")], [".ts", ".tsx"])
      .filter((p) => !/\.test\.|\/test\//.test(p) && !/integrations\/supabase\/types\.ts$/.test(p))
      // An object-literal write key (`{ proof_before_urls: … }`), not a ternary.
      .filter((p) => /[{,]\s*proof_(before|after)_urls\s*:/.test(blankComments(readFileSync(p, "utf8"))))
      .map((p) => p.slice(root.length + 1));
    expect(writers.length).toBeGreaterThan(0);
    // Files whose proof_*_urls object literal is a READ, never a write, each with its reason. Exact:
    // an entry that stops matching is stale and fails below.
    const NOT_WRITERS: Record<string, string> = {
      "src/components/JobTrackingView.tsx": "the open tracker's view (Q806: moved out of JobTracking.tsx); hands the job's proof URLs (read by its own select) to jobProgress for the card's photo line; it writes no proof column",
      "src/pages/admin/preview/jobPreviewSamples.ts": "the admin job-page preview's SAMPLE job row (empty proof lists) that its fake backend answers reads with; the preview never sends a write (previewBackend answers every write as 'blocked' without sending it), so it writes no proof column",
    };
    expect(Object.keys(NOT_WRITERS).filter((f) => !writers.includes(f)), "stale NOT_WRITERS entry").toEqual([]);
    expect(writers.filter((f) => !(f in NOT_WRITERS)), "a new client writer of jobs.proof_*_urls: route a crew through rpc_group_member_set_proof").toEqual(["src/components/PhotoProof.tsx"]);
    const photo = blankComments(read("src/components/PhotoProof.tsx"));
    expect(photo).toMatch(/if \(crew\) \{\s*const \{ data, error \} = await supabase\.rpc\(\s*"rpc_group_member_set_proof"/);
    const ask = blankComments(read("src/pages/jobs/appliedJobCard/steps/HelperPhotoAsk.tsx"));
    const chips = [...ask.matchAll(/<PhotoProofCaptureChip[\s\S]*?\/>/g)].map((m) => m[0]);
    expect(chips.length).toBeGreaterThanOrEqual(2);
    for (const c of chips) expect(c, "a photo ask that writes the JOB's photos on a crew").toMatch(/crew=\{crew\}/);
  });

  it("4e. tips: a crew is tipped member by member, and auto-tip reads the poster's setting on each member's own pay (JOB-392)", () => {
    const sql = allMigrationSql();
    const lastIndex = sql.flatMap(({ sql: s }) => [...s.matchAll(/CREATE UNIQUE INDEX IF NOT EXISTS (tips_one_auto_per_job\w*)\s+ON public\.tips \(([^)]*)\)/g)].map((m) => m)).slice(-1)[0];
    expect(lastIndex?.[2], "one auto tip per JOB: a crew's second member can never be auto-tipped").toBe("job_id, helper_id");
    const cand = body("auto_tip_candidates");
    expect(cand).toMatch(/JOIN public\.group_job_helpers g ON g\.job_id = j\.id[\s\S]*resolve_auto_tip\(j\.customer_id, round\(COALESCE\(g\.share_cents, 0\) \/ 100\.0, 2\)\)[\s\S]*j\.is_group_job IS TRUE/);
    expect(cand, "one tip split across the crew falls under the $3 minimum, so nobody is tipped").not.toMatch(/crew_slot_share_cents/);
    const pay = blankComments(read("supabase/functions/create-payment/index.ts"));
    expect(pay).toMatch(/if \(job\.is_group_job\) \{\s*const named = \(body as \{ helperId\?: unknown \}\)\.helperId;[\s\S]{0,900}from\("group_job_helpers"\)/);
  });

  it("5. create-payment's escrow refund re-reads the crew after its claim, and a stuck claim pages", () => {
    const src = blankComments(read("supabase/functions/create-payment/index.ts"));
    const claim = src.indexOf('.update({ payment_status: "cancelling" })');
    const recheck = src.indexOf('.select("id, helper_id")', claim);
    expect(claim).toBeGreaterThan(-1);
    expect(recheck, "no post-claim crew read: a hire landing before the claim is refunded over").toBeGreaterThan(claim);
    expect(src.slice(recheck, recheck + 2500)).toMatch(/postSlackOpsAlert\(\{\s*kind: "money_at_risk",\s*severity: "critical",\s*title: "Crew job stuck in 'cancelling'/);
  });
});
