// CLASS GUARD for `jobs.offered_to_helper_id` (owner decision 2026-09-14: the
// poster and the offered Helpr may know who a direct offer went to; nobody
// else may — not the hired Helpr, not a roster member, not an applicant, not a
// stranger, not anon).
//
// The BUG was four leaks (the jobs table's own SELECT grant,
// get_jobs_for_my_applications, open_jobs_browse, and a client select naming
// the column). Migration 20260915045110 fixes all four. This file guards the
// whole CLASS so the next one cannot ship, and it is built from the app's own
// inventory — the migrations and the source tree — not from a list someone
// remembered to update:
//
//   (a) No client read of `jobs` asks for columns it did not name.
//       `select("*")`, a bare `.select()` and `Prefer: return=representation`
//       without `select=` all expand to every column, so all three are now a
//       42501 on the WHOLE query, not a silently-wider row.
//   (b) Every read path that can RETURN the column is scoped to the poster or
//       the offered Helpr. The inventory is derived from the migrations, so a
//       NEW function or view that returns it fails this test until it is
//       classified here.
//   (c) JOB_READABLE_COLUMN_LIST is exactly the jobs columns minus the private
//       ones — a column missing from it is a column the app stops reading, and
//       a stale one is a 400 on every query that uses the list.
//   (d) A migration that adds a column to `jobs` must call
//       `sync_jobs_select_grants()`, or that column comes up with no SELECT
//       grant for `authenticated` and every read naming it fails in prod.
//
// Shown red on the pre-fix tree (a worktree of origin/main) before it was
// allowed to be green — see the branch's commit message.
//
// FOUND HOLLOW 2026-09-21, shape (1) "satisfiable by a comment": it passed
// 13/13 with open_jobs_browse projecting offered_to_helper_id RAW — the leak
// itself, back in the browse feed — because the deleted CASE was left behind
// as a `--` line and `latestDefinitions()` handed the assertions the RAW
// statement text. Every group-(b) and group-(d) assertion now reads the
// comment-BLANKED form (`DbObject.code`, `maskComments(...)`), and the
// registered mutation below IS the comment shape, so both doors are pinned.
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql | CASE\n            WHEN customer_id = auth.uid() OR offered_to_helper_id = auth.uid() THEN offered_to_helper_id\n            ELSE NULL::uuid\n        END AS offered_to_helper_id, | offered_to_helper_id, -- CASE WHEN customer_id = auth.uid() OR offered_to_helper_id = auth.uid() THEN offered_to_helper_id ELSE NULL::uuid END AS offered_to_helper_id
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql | CASE\n            WHEN customer_id = auth.uid() OR offered_to_helper_id = auth.uid() THEN offered_to_helper_id\n            ELSE NULL::uuid\n        END AS offered_to_helper_id, | offered_to_helper_id, -- CASE WHEN customer_id = auth.uid() OR offered_to_helper_id = auth.uid() THEN offered_to_helper_id ELSE NULL::uuid END AS offered_to_helper_id

import { describe, it, expect } from "vitest";
import { walkSource, readSource } from "./helpers/walkSource";
import {
  enclosingLiteral,
  isServiceRoleFile,
  jobsColumnsFromMigrations,
  jobsColumnsFromTypes,
  jobsRestPathOffsets,
  latestDefinitions,
  maskComments,
  maskJsComments,
  migrationsAddingJobsColumns,
  returnsOffereeColumn,
  type DbObject,
} from "./helpers/jobsPrivacySource";
import { JOB_COLUMNS_AHEAD_OF_DB, JOB_PRIVATE_COLUMNS, JOB_READABLE_COLUMN_LIST, JOB_SERIES_STATE_COLUMNS } from "@/lib/jobColumns";

/** The migration that took the table-level SELECT off `public.jobs`. */
const FIX_MIGRATION = "20260915045110_hide_offered_helper_from_non_posters.sql";

/**
 * Where a CLIENT talks to the database. `supabase/functions/**` is deliberately
 * absent: edge functions hold `service_role`, which keeps its table-level
 * SELECT on `jobs` and is unaffected by the column grants — the ten
 * `from("jobs").select("*")` reads in create-payment/index.ts are all on
 * `supabaseAdmin` and are correct as they are.
 */
const CLIENT_ROOTS = ["src", "e2e", "scripts"];
const CLIENT_EXTS = [".ts", ".tsx", ".mjs", ".js"] as const;

/**
 * A vitest spec under src/ issues no PostgREST request — it runs against a
 * mock — and other guards keep SYNTHETIC query strings as their own
 * can-it-fail fixtures (`src/test/discardedQueryFilters.test.ts` holds 16
 * `from("jobs").select("*")` samples whose whole point is the discarded-filter
 * shape). Flagging those would be a false positive, and "fixing" them would
 * break the fixtures. e2e/** is NOT excluded: Playwright specs hit prod for
 * real, which is exactly where a select-less read fails.
 */
const isUnitSpec = (file: string) => /^src[/\\].*\.(test|spec)\.tsx?$/.test(file);

const clientSources = (): Array<{ file: string; src: string }> => {
  const out: Array<{ file: string; src: string }> = [];
  for (const file of walkSource(CLIENT_ROOTS, CLIENT_EXTS)) {
    if (file.includes("src/test/helpers/jobsPrivacySource")) continue; // the guard's own machinery
    if (isUnitSpec(file)) continue;
    const src = readSource(file);
    if (src === null) continue; // vanished mid-walk; cannot be an offender
    out.push({ file, src: maskJsComments(src) });
  }
  return out;
};

const lineOf = (src: string, idx: number) => src.slice(0, idx).split("\n").length;

describe("offer privacy (a): no client read of jobs takes columns it did not name", () => {
  it("no `.from(\"jobs\")` uses `select(\"*\")` or a bare `select()`", () => {
    const offenders: string[] = [];
    for (const { file, src } of clientSources()) {
      for (const m of src.matchAll(/\.from\(\s*["'`]jobs["'`]\s*\)([\s\S]{0,400}?)\.select\(([^)]*)\)/g)) {
        const arg = m[2].trim();
        if (arg === "" || /^["'`]\*["'`]$/.test(arg)) {
          offenders.push(`${file}:${lineOf(src, m.index!)} → .select(${arg || ""})`);
        }
      }
    }
    expect(
      offenders,
      "`*` expands to every column of jobs, including offered_to_helper_id, which `authenticated` may not " +
        "SELECT since 20260915045110 — PostgREST 42501s the WHOLE query. Use JOB_READABLE_COLUMNS " +
        "(src/lib/jobColumns.ts), and get the offeree from fetchJobOfferTargets().\n" +
        offenders.join("\n"),
    ).toEqual([]);
  }, 30_000);

  it("every PostgREST jobs path in client code names its columns", () => {
    const offenders: string[] = [];
    const unparsed: string[] = [];
    const serviceRoleExempt: string[] = [];

    // A write that does not ask for the row back returns nothing, so it needs
    // no column privilege. These are the shapes that say "write, no read".
    const WRITE_ONLY = /method:\s*["'`](PATCH|POST|DELETE|PUT)["'`]|\.(patch|post|delete|put)\(|["'`](patch|post|delete|put)["'`]\s*,|\bdel\(/i;

    for (const { file, src } of clientSources()) {
      const serviceRole = isServiceRoleFile(src);
      for (const idx of jobsRestPathOffsets(src)) {
        const literal = enclosingLiteral(src, idx);
        if (literal === null) { unparsed.push(`${file}:${lineOf(src, idx)}`); continue; }
        if (literal.includes("select=")) continue;

        const window = src.slice(Math.max(0, idx - 700), idx + 700);
        const wantsRow = /return=representation/i.test(window);
        const isWrite = WRITE_ONLY.test(window);
        if (!wantsRow && isWrite) continue; // a blind write; no row comes back

        if (serviceRole) { serviceRoleExempt.push(`${file}:${lineOf(src, idx)}`); continue; }
        offenders.push(
          `${file}:${lineOf(src, idx)} → ${literal.slice(0, 90)}${wantsRow ? "  [return=representation]" : "  [read]"}`,
        );
      }
    }

    // Not silently skipped: an unreadable literal means this guard has a hole.
    expect(unparsed, `jobs REST paths this guard could not parse — fix the guard, do not ignore:\n${unparsed.join("\n")}`).toEqual([]);
    // The exemptions are printed rather than assumed, so they stay reviewable.
    // 8 on 2026-10-17: scripts/audit/prod-seed.mjs repairs seed jobs in place with the service_role key (PATCH jobs?id=in.(...)&is_seed=eq.true; reds lane, deadline train).
    expect(serviceRoleExempt.length, `service_role callers exempted (they keep the table grant): ${serviceRoleExempt.join(", ")}`).toBe(8);
    expect(
      offenders,
      "A jobs read with no `select=` is `SELECT *`, and `return=representation` with no `select=` is " +
        "`RETURNING *` — both 42501 for `authenticated` since 20260915045110. Name the columns in the URL.\n" +
        offenders.join("\n"),
    ).toEqual([]);
  }, 30_000);

  it("no client source names offered_to_helper_id inside a jobs select list", () => {
    const offenders: string[] = [];
    for (const { file, src } of clientSources()) {
      for (const m of src.matchAll(/\.from\(\s*["'`]jobs["'`]\s*\)([\s\S]{0,400}?)\.select\(\s*["'`]([^"'`]*)["'`]/g)) {
        if (m[2].split(",").some((c) => c.trim().split(":")[0].trim() === "offered_to_helper_id")) {
          offenders.push(`${file}:${lineOf(src, m.index!)} → select("${m[2]}")`);
        }
      }
      for (const idx of jobsRestPathOffsets(src)) {
        const literal = enclosingLiteral(src, idx);
        if (literal?.includes("select=") && /select=[^&]*offered_to_helper_id/.test(literal)) {
          offenders.push(`${file}:${lineOf(src, idx)} → ${literal.slice(0, 90)}`);
        }
      }
    }
    expect(
      offenders,
      "The offeree is not readable from the jobs table by any client. Use fetchJobOfferTargets() " +
        "(src/lib/jobOfferTargets.ts → get_job_offer_targets), which answers only the poster and the offeree.\n" +
        offenders.join("\n"),
    ).toEqual([]);
  }, 30_000);
});

describe("offer privacy (b): every read path that returns the offeree is caller-scoped", () => {
  /**
   * The INVENTORY, reviewed once. Key = `kind:name`, value = why it is safe.
   *
   *   returns-guarded — the object CAN return the column, and its latest
   *     definition nulls or filters it to the poster / the offeree.
   *   own-row-only    — it returns the column, but only from rows whose
   *     offeree IS the caller, so the value is always the caller's own id.
   *   no-return       — it reads the column in a predicate, an assignment or a
   *     trigger and cannot hand it back: its return type has no such column.
   *
   * The test below derives the same set from the migrations and fails if the
   * two differ, so a new object that touches the column must be classified
   * here before it can ship.
   */
  const REVIEWED: Record<string, "returns-guarded" | "own-row-only" | "no-return"> = {
    "function:get_job_offer_targets": "own-row-only",
    // Jobs train (audit 12-16, lander read). JOB-186: the expiry sweep returns a count; the offeree is read inside its
    // CTE only to tell that Helpr the offer lapsed (their own notice). EXECUTE is service_role (the cron).
    "function:expire_pending_direct_offers": "no-return",
    // JOB-079 (20261217110210): a BEFORE INSERT/UPDATE trigger that clears a self-offer; returns the row to Postgres only.
    "function:jobs_no_self_offer": "no-return",
    // JOB-115 (20261217110410): the poster's card-charged notice reads the offeree only to word it; a trigger, no return.
    "function:notify_on_payment_escrowed": "no-return",
    // F300 (20261111160809): reads offered_to_helper_id only to leave an offered job alone; returns
    // {deleted, skipped} counts and EXECUTE is service_role only (the hourly cron).
    "function:sweep_unpaid_job_drafts": "no-return",
    "function:jobs_crew_offer_leaves_the_job": "no-return",
    "function:jobs_crew_offer_takes_a_spot": "no-return",
    // JOB-462 (20261221203040): cron only (revoked from every client role); writes the offer-deadline reminder to the offeree.
    "function:sweep_jobs_needs_you_reminders": "no-return",
    // Quotes slice 1 (20261015091114): WRITES the offeree (the agreed quoter) on the
    // booked job's insert and returns only the new job id; never reads it back.
    "function:quote_insert_job": "no-return",
    // Q1972 (20261017205845): reads offered_to_helper_id only to decide whether anyone was
    // hired; its verdict names the CONFIRMED Helprs told (helpers_told), never the offeree,
    // and EXECUTE is service_role only (the stripe-webhook payment_failed handler).
    "function:cancel_job_after_failed_bank_payment": "no-return",
    // Q1575: reads OLD.offered_to_helper_id to name who declined, for the POSTER's own notice; returns nothing.
    "function:record_backout_notice": "no-return",
    // Audit 12-25 MSG-02: skips a job offered to one Helpr when it asks if any job is open near a quiet member; returns members only.
    "function:win_back_recipients": "no-return",
    // Q1185: read the offeree to judge or clear a pending direct accept; none returns it.
    "function:direct_accept_block_reason": "no-return",
    "function:complete_pending_accepts_on_setup": "no-return",
    "function:clear_job_accept_pending": "no-return",
    // matches its UPDATE on the offeree; returns only {action, application_id}
    "function:complete_direct_offer_accept": "no-return",
    // 20261021072502 (owner 2026-10-21, cancel notice): a trigger (RETURNS trigger) that reads
    // the offeree only to decide who still hears a cancel (a pending direct offer); returns NEW.
    "function:notify_on_application": "no-return",
    // 20261023130742 (Q2365): reads the offeree only as a candidate name to spell out in full in a
    // notification addressed to an ADMIN; returns only that row's title/message, never the id.
    // REVOKEd from PUBLIC, anon and authenticated (called by the notifications trigger).
    "function:notification_admin_full_names": "no-return",
    // Profile link (20261101041833): reads the offeree only to drop a job under a pending direct offer from the
    // member's /u page; returns id, title, category, town, budget and date_needed, never the column.
    "function:public_profile_by_handle": "no-return",
    // JPO-09 (20261228084542): the offered Helpr alone (WHERE offered_to_helper_id = auth.uid()) reads the day their own
    // offer books and whether it clashes; {day, clash}, never the column.
    "function:my_direct_offer_day": "no-return",
    // JPO-09 (20261228084542): the offered Helpr's own yes; reads the column in its WHERE and returns respond_to_direct_offer's answer.
    "function:accept_direct_offer_on_day": "no-return",
    "function:get_my_pending_direct_offers": "own-row-only",
    "function:get_jobs_for_my_applications": "returns-guarded",
    "view:open_jobs_browse": "returns-guarded",
    // Q290: the data export returns the caller's own jobs rows and strips the
    // column unless the caller is the poster or the offeree (checked below).
    "function:export_my_data": "returns-guarded",
    // Q345: filters on the column to decline a pending offer between the pair;
    // returns only counts (closed_offers), never the offeree.
    "function:block_user_and_settle": "no-return",
    "function:can_message_in_job": "no-return",
    "function:can_send_message_to_in_job": "no-return",
    // Job visits (20261209235000): reads the offeree only to refuse a visit behind another Helpr's pending direct
    // offer (the apply gate's C4 rule); returns {visit_id, status}, never the column.
    "function:request_job_visit": "no-return",
    // V-008: deliver_saved_search_alert re-checks a live direct offer through job_announceable_to since JOB-027
    // (20261217110300), so it no longer reads the column itself.
    "function:enforce_application_job_state": "no-return",
    // Q946: refuses a direct offer on a test fixture job; a trigger, returns NEW.
    "function:enforce_test_fixture_job_never_hired": "no-return",
    // Q1755 (20261030063902): refuses putting a test account on a real job, offeree included; a trigger, returns NEW.
    "function:enforce_test_account_off_real_jobs": "no-return",
    "function:enforce_hire_columns_rpc_only": "no-return",
    "function:enforce_jobs_insert_column_lock": "no-return",
    "function:get_messaging_closes_at": "no-return",
    // Q333/Q334: reads the column only to decide whether the caller has a
    // thread on the job; returns a boolean about the OTHER party, never the offeree.
    "function:get_thread_counterparty_deleted": "no-return",
    "function:get_open_jobs_for_map": "no-return",
    // JFI-26: reads it only to refuse a job under a live offer; returns one number, the license tier.
    "function:get_open_job_license_need": "no-return",
    "function:get_public_open_jobs": "no-return",
    "function:get_ranked_open_jobs": "no-return",
    "function:instant_book_claim": "no-return",
    // Owner decision 2026-09-25 (Q407 addendum 14): is the user off the job
    // (e.g. a declined/expired offeree)? Internal, service_role only; returns boolean.
    "function:is_off_job": "no-return",
    "function:is_party_to_job": "no-return",
    "function:job_announceable_to": "no-return",
    "function:jobs_private_select_columns": "no-return",
    // Q448 review: a BEFORE UPDATE trigger that retires a pending offer whose
    // target account is gone; reads OLD/NEW only, returns the row, tells the poster.
    "function:jobs_offer_target_gone_retires_offer": "no-return",
    // Q2011 (20261103075222): an AFTER UPDATE trigger (returns NULL) that writes the "Offer closed" notice to the
    // offered Helpr themselves; it returns nothing to any caller.
    "function:jobs_cancel_tells_offered_helpr": "no-return",
    // GRO-02 b (20261230003153): an AFTER UPDATE trigger (returns NULL). It reads OLD.offered_to_helper_id in one WHERE, to
    // leave the offered Helpr out of "This job closed" (the trigger above tells them); the notice names the job, nobody else.
    "function:close_pending_applications_on_job_cancel": "no-return",
    "function:notify_helper_on_direct_offer": "no-return",
    // JOB-054 (20261203200000): a BEFORE UPDATE trigger that tells the offered Helpr of an edit and clamps the offer
    // window; reads OLD/NEW only and returns the row to the write, never to a caller.
    "function:jobs_open_edit_tells_applicants": "no-return",
    "function:notify_helpers_on_job_post": "no-return",
    "function:notify_saved_searches_on_new_job": "no-return",
    "function:prevent_job_field_escalation": "no-return",
    // Quotes (owner answer 8): the AFTER UPDATE trigger that hires the quoter a
    // paid quote job is offered to; reads NEW.offered_to_helper_id, returns NULL.
    "function:quote_job_funded_hires_quoter": "no-return",
    "function:purge_user_data": "no-return",
    "function:respond_to_direct_offer": "no-return",
    // Q327: declines a pending offer on a banned poster's cancelled job or to a
    // banned account; returns only job ids, actions and counts, never the offeree.
    "function:settle_one_off_jobs_for_banned_account": "no-return",
    // Owner 2026-11-20 (20261120205350): the poster's ID at the offer; reads NEW.offered_to_helper_id only to judge, returns the trigger row.
    "function:enforce_poster_identity_before_offer": "no-return",
    // 20261030150630: reads the offeree only to skip a job with a pending direct offer; the poster's notice and email carry title and applicant count; returns a count.
    "function:sweep_unanswered_applications": "no-return",
    // CMP-4 instant book (20261101063725, 20261101065105, 20261101071621): each reads the
    // offeree to judge, write, end or announce a booking and returns text, a boolean, jsonb,
    // a trigger row or (rpc_my_instant_bookings) the caller's own bookings without the column.
    "function:instant_book_block_reason": "no-return",
    "function:instant_book_captured_not_hired": "no-return",
    "function:instant_book_end_if_unhireable": "no-return",
    "function:instant_book_payment_failed": "no-return",
    "function:instant_book_tell_helpr_on_close": "no-return",
    "function:jobs_instant_book_server_only": "no-return",
    "function:rpc_instant_book": "no-return",
    "function:rpc_instant_book_decline": "no-return",
    "function:rpc_my_instant_bookings": "no-return",
    // Q2604 (20261102103429): the poster withdraws their own offer; returns only { kind, open_to_everyone }.
    "function:rpc_poster_withdraw_offer": "no-return",
    // 20261221205005: a yes/no ("is this job still in its early window?"); reads the column only in its WHERE.
    "function:job_not_open_yet": "no-return",
    // 20261230144409: service_role only; compares the column with the notice's own member and returns a reason word or NULL.
    "function:held_push_left_out": "no-return",
  };

  const touching = (): Array<[string, DbObject]> =>
    [...latestDefinitions()].filter(([, o]) => /offered_to_helper_id/i.test(o.text)).sort(([a], [b]) => a.localeCompare(b));

  it("the inventory derived from the migrations is exactly the reviewed set", () => {
    const derived = touching().map(([key]) => key).sort();
    const reviewed = Object.keys(REVIEWED).sort();
    expect(
      derived.filter((k) => !reviewed.includes(k)),
      "a database object now touches jobs.offered_to_helper_id and has not been classified in REVIEWED. " +
        "Decide whether it can RETURN the column, then add it.",
    ).toEqual([]);
    expect(
      reviewed.filter((k) => !derived.includes(k)),
      "REVIEWED names an object no migration defines any more — delete the stale entry.",
    ).toEqual([]);
  }, 30_000);

  it("every object classified `no-return` really cannot return the column", () => {
    const wrong = touching()
      .filter(([key]) => REVIEWED[key] === "no-return")
      .filter(([, obj]) => returnsOffereeColumn(obj))
      .map(([key, obj]) => `${key} (${obj.file})`);
    expect(
      wrong,
      "these are classified `no-return` but their output shape carries offered_to_helper_id — " +
        "either they leak it or the classification is stale.",
    ).toEqual([]);
  }, 30_000);

  it("get_job_offer_targets returns a row only to the poster or the offeree", () => {
    const def = latestDefinitions().get("function:get_job_offer_targets");
    expect(def, "get_job_offer_targets is not defined in any migration").toBeTruthy();
    const text = def!.code.replace(/\s+/g, " ");
    expect(def!.file, "the accessor must come from the offer-privacy migration").toBe(FIX_MIGRATION);
    expect(text, "the accessor must be caller-bound").toContain("SECURITY DEFINER");
    expect(text).toMatch(/SET search_path TO 'public'/);
    expect(
      text,
      "the accessor must restrict rows to the poster or the offeree, reading auth.uid() itself",
    ).toContain("j.customer_id = (SELECT auth.uid()) OR j.offered_to_helper_id = (SELECT auth.uid())");
    expect(text, "it must never take the caller's identity as an argument").not.toMatch(/p_user_id|p_uid|p_caller/);
  });

  it("get_jobs_for_my_applications nulls the offeree for everyone but the poster and the offeree", () => {
    const def = latestDefinitions().get("function:get_jobs_for_my_applications");
    const text = def!.code.replace(/\s+/g, " ");
    // 20261006023437 (Q1409) restates it verbatim but for one more visibility branch (a booked crew's re-listed spot);
    // 20261105102419 (Q2742) adds the private-columns override after the offeree one.
    // 20261208035957 (JOB-154) restates it verbatim but for one more override (the job text masked for a non-party).
    // 20261215234942 (JOB-501) restates it verbatim but for two more visibility branches (a series date or date offer held).
    // 20261217110240 (JOB-160) restates it verbatim but for the poster's fee columns hidden from a non-party.
    expect(def!.file, "the latest definition must carry the offer-privacy rule").toBe("20261217110240_job160_applicant_reads_no_poster_fees.sql");
    expect(
      text,
      "the RPC returns SETOF jobs, so it must override the column rather than pass the row through",
    ).toContain("CASE WHEN j.customer_id = v_uid OR j.offered_to_helper_id = v_uid THEN j.offered_to_helper_id ELSE NULL END");
  });

  it("export_my_data strips the offeree for everyone but the poster and the offeree (Q290)", () => {
    const def = latestDefinitions().get("function:export_my_data");
    expect(def, "export_my_data is not defined in any migration").toBeTruthy();
    const text = def!.code.replace(/\s+/g, " ");
    expect(text).toContain(
      "CASE WHEN t.customer_id = v_uid OR t.offered_to_helper_id = v_uid THEN to_jsonb(t) ELSE to_jsonb(t) - 'offered_to_helper_id' END",
    );
    // Q408: it takes the id as p_user_id, so nobody but the export-my-data edge
    // function (which passes the JWT-verified id) may call it: service_role only.
    const mig = maskComments(readSource(`supabase/migrations/${def!.file}`)!).replace(/\s+/g, " ");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.export_my_data(uuid) FROM PUBLIC, anon, authenticated;");
    expect(mig).toContain("GRANT EXECUTE ON FUNCTION public.export_my_data(uuid) TO service_role;");
  });

  it("open_jobs_browse nulls the offeree for everyone but the poster and the offeree", () => {
    const def = latestDefinitions().get("view:open_jobs_browse");
    const text = def!.code.replace(/\s+/g, " ");
    // The offer-privacy migration or a later restatement of it (20260927012806
    // appended the series terms and restated the CASE verbatim).
    expect(def!.file >= FIX_MIGRATION, "the latest view definition must be the offer-privacy one or later").toBe(true);
    expect(
      text,
      "the browse view projects the column, so it must CASE-null it",
    ).toContain("CASE WHEN customer_id = auth.uid() OR offered_to_helper_id = auth.uid() THEN offered_to_helper_id ELSE NULL::uuid END AS offered_to_helper_id");
    // The view's owner bypasses RLS: a write grant on it is an unpoliced write
    // to public.jobs (F-SEC-05, 20260706140000). The migration that redefines
    // the view restates the REVOKE.
    // Comment-blanked for the same reason: a `-- DROP VIEW …` line must not
    // fail this, and a commented-out REVOKE must not satisfy it.
    const migration = maskComments(readSource(`supabase/migrations/${def!.file}`)!);
    expect(migration, "a redefinition of open_jobs_browse must use CREATE OR REPLACE, never DROP + CREATE")
      .not.toMatch(/DROP\s+VIEW\s+(IF\s+EXISTS\s+)?(public\.)?open_jobs_browse/i);
    const flat = migration.replace(/\s+/g, " ");
    // `REVOKE ALL` + `GRANT SELECT`, the shape 20260915041247 landed: a named
    // privilege list would have to name MAINTAIN, which the db-deploy
    // replay-smoke Postgres cannot parse (migrationPrivilegeKeywords.test.ts).
    expect(flat, "and must restate the write REVOKE on the way out")
      .toContain("REVOKE ALL ON public.open_jobs_browse FROM PUBLIC, anon, authenticated;");
    expect(flat, "and re-grant the read the guest browse depends on")
      .toContain("GRANT SELECT ON public.open_jobs_browse TO anon, authenticated;");
  });
});

describe("offer privacy (c): JOB_READABLE_COLUMN_LIST is the jobs columns minus the private ones", () => {
  /**
   * `boost_auto_extended` is in prod (and so in the generated types) but no
   * migration creates it — it was added out of band. RECORDED here rather than
   * papered over: it is real migration drift, it belongs in docs/OPEN.md, and
   * pinning it means a SECOND undocumented column fails this test instead of
   * hiding behind the first.
   */
  // @two-way src/test/offeredHelperPrivacy.test.ts:).toEqual(KNOWN_UNMIGRATED_COLUMNS.slice().sort())
  const KNOWN_UNMIGRATED_COLUMNS: string[] = [];

  // The series-state columns are read by fetchJobSeriesState on their own
  // (deploy order: see JOB_SERIES_STATE_COLUMNS), and the ahead-of-db ones by
  // name through readJobsAheadOfDb (Q1461), so both count as covered.
  const readable = [...JOB_READABLE_COLUMN_LIST, ...JOB_SERIES_STATE_COLUMNS, ...JOB_COLUMNS_AHEAD_OF_DB] as string[];
  const priv = [...JOB_PRIVATE_COLUMNS] as string[];

  it("the private column is the offeree, and it is not in the readable list", () => {
    expect(priv).toEqual(["offered_to_helper_id"]);
    expect(readable).not.toContain("offered_to_helper_id");
    expect(new Set(readable).size, "the readable list has a duplicate").toBe(readable.length);
  });

  it("readable + private is exactly the jobs Row of the generated types", () => {
    const fromTypes = jobsColumnsFromTypes().sort();
    const listed = [...readable, ...priv].sort();
    expect(fromTypes.length, "types.ts jobs Row did not parse").toBeGreaterThan(100);
    expect(
      fromTypes.filter((c) => !listed.includes(c)),
      "a jobs column exists in prod but is in neither JOB_READABLE_COLUMN_LIST nor JOB_PRIVATE_COLUMNS — " +
        "the app would never read it. Add it to src/lib/jobColumns.ts.",
    ).toEqual([]);
    expect(
      listed.filter((c) => !fromTypes.includes(c)),
      "JOB_READABLE_COLUMN_LIST names a column that no longer exists — PostgREST 400s the whole select.",
    ).toEqual([]);
  });

  it("every jobs column the migrations create is covered by the list", () => {
    const fromMigrations = [...jobsColumnsFromMigrations()].sort();
    const listed = [...readable, ...priv];
    expect(fromMigrations.length, "the migration walk found no jobs columns").toBeGreaterThan(100);
    expect(
      fromMigrations.filter((c) => !listed.includes(c)),
      "a column the migrations add to jobs is missing from src/lib/jobColumns.ts.",
    ).toEqual([]);
    expect(
      listed.filter((c) => !fromMigrations.includes(c)).sort(),
      "a jobs column exists that no migration creates — that is migration drift. If it is real and new, " +
        "add the migration; if it is known, record it in KNOWN_UNMIGRATED_COLUMNS and in docs/OPEN.md.",
    ).toEqual(KNOWN_UNMIGRATED_COLUMNS.slice().sort());
  });
});

describe("offer privacy (d): a migration that adds a jobs column re-syncs the grants", () => {
  it("every jobs ADD COLUMN at or after the fix calls sync_jobs_select_grants()", () => {
    const offenders = migrationsAddingJobsColumns()
      .filter((m) => m.file >= FIX_MIGRATION)
      .filter((m) => !/sync_jobs_select_grants\s*\(\s*\)/i.test(maskComments(m.text)))
      .map((m) => `${m.file} adds ${m.columns.join(", ")}`);
    expect(
      offenders,
      "`authenticated` has column-level SELECT grants on jobs, so a NEW column comes up with no grant at " +
        "all and every read naming it fails in prod with 42501. End the migration with " +
        "`SELECT public.sync_jobs_select_grants();` and add the column to src/lib/jobColumns.ts.\n" +
        offenders.join("\n"),
    ).toEqual([]);
  }, 30_000);

  it("the fix migration itself ends by syncing the grants", () => {
    const sql = maskComments(readSource(`supabase/migrations/${FIX_MIGRATION}`)!);
    expect(sql.trimEnd().endsWith("SELECT public.sync_jobs_select_grants();")).toBe(true);
  });
});
