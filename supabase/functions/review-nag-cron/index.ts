// review-nag-cron — Once-a-day cron that reminds participants to leave a
// review on completed jobs they haven't reviewed yet.
//
// Why this exists: review density is the marketplace flywheel. Most users
// forget to leave a review — without an active nag, only ~10-20% of
// completed jobs get a review. With a 24h + 72h reminder, that climbs
// to ~50%+ across most marketplaces.
//
// Logic:
//   - Find jobs where status='completed' AND completed_at >= now-7d
//     (completed_at is stamped on every completion, Instant Release and crews
//     included), whose payment is released or payout_pending, with no open
//     dispute
//   - For each (job, party-not-yet-reviewed) pair (a crew job gets one nag
//     per crew member, plus the poster):
//     - First nag at 24h after completion (window: 24-48h)
//     - Second nag at 72h after completion (window: 72-96h)
//     - Skip if user already reviewed
//     - Skip if a review notification was already sent this window
//   - Each nag inserts an in-app notification only. The email goes out
//     through the notifications trigger (trg_email_jobs_notice, mapped to the
//     email_reviews pref since 20261203183925); the cron calls no function.
//
// Wakes via the same cron pattern as auto-release-payment / auto-resolve-disputes.
// Runs daily (`26 16 * * *`, migration 20260829010000).
//
// ─── WHY THE WINDOWS ARE 24 HOURS WIDE, NOT 12 ──────────────────────────────
//
// They were `[24,36)` and `[72,84)` — twelve hours wide — against a cron that
// samples once every twenty-four. A window narrower than the sampling interval
// is not a window; it is a coin toss.
//
// Let t₀ be the gap between a job's completion and the next cron tick, so
// t₀ ∈ [0,24). The tick times a job is ever graded at are t₀, t₀+24, t₀+48, …
// With a 12-hour first window, `t₀+24k ∈ [24,36)` has a solution only when
// t₀ ∈ [0,12). With the second window, `t₀+24k ∈ [72,84)` needs t₀ ∈ [0,12) —
// THE SAME HALF. So it is not "half the jobs miss the first nag and catch the
// second": every job completed in the twelve hours BEFORE a tick is graded at
// 12–24h (too early), then 36–48h (past the window), then 60–72h, then 84–96h,
// and is never once inside either window. Half of all completed jobs got zero
// review nags, forever, while the run reported `nags_sent` and a 200.
//
// Widening to 24 makes the window exactly as wide as the sampling interval, so
// `t₀+24k ∈ [24,48)` has a solution — exactly one, at k=1 — for every t₀ in
// [0,24). Full coverage, and still precisely one nag per window per party.
//
// The alternative, running twice as often against the 12-hour windows, also
// closes the hole but with zero margin: the sample grid would exactly equal the
// window width, so a single skipped tick (pg_net times out at 5s, and this
// project logs those routinely) reopens it, and it needs a migration to the
// schedule. Widening is the change that makes the function correct on its own
// terms, independent of how often it is called — which is the property worth
// having, since nothing in this file can see its own schedule. A review nag has
// no hard deadline, so the cost of arriving up to 24h later is nil.
//
// Any change to the schedule MUST keep `period ≤ WINDOW_HOURS`.

import { serve } from "../_shared/buildStamp.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { boundedFetch } from "../_shared/boundedFetch.ts";
import { cronError, cronResult, defectTracker } from "../_shared/cron-result.ts";
import { scanAll, scanDefect } from "../_shared/paginate.ts";
import { seedBoundaryDropsRow } from "../_shared/seedBoundary.ts";
import { forEachBounded, SWEEP_CONCURRENCY } from "../_shared/forEachBounded.ts";
import { memberDisplayName } from "../_shared/memberDisplayName.ts";
import { reviewNagCopy, reviewUntilLabel } from "../_shared/reviewNagCopy.ts";

/**
 * Width of each nag window, in hours. MUST be >= the cron period, or jobs fall
 * between samples and are never graded — see the header. At the current daily
 * schedule this is exactly equal, which yields precisely one hit per window.
 */
const WINDOW_HOURS = 24;
/** Hours after completion the first nag becomes due. */
const FIRST_NAG_AT_HOURS = 24;
/** Hours after completion the last-chance nag becomes due. */
const SECOND_NAG_AT_HOURS = 72;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const cronSecret = Deno.env.get("CRON_SECRET");
  const serviceRoleKey = (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  const authHeader = req.headers.get("Authorization");
  if (
    !authHeader ||
    ((!cronSecret || authHeader !== `Bearer ${cronSecret}`) &&
      (!serviceRoleKey || authHeader !== `Bearer ${serviceRoleKey}`))
  ) {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "";
  const supabase = createClient(supabaseUrl, serviceKey, { global: { fetch: boundedFetch() } });
  const defects = defectTracker();

  // JOB-371 (audit 12-03): no email call from here. Each reminder's in-app row
  // is emailed by the notifications trigger (trg_email_jobs_notice ->
  // send_notice_email, pg_net, outside this trace; the two titles are on
  // jobs_notice_email_type since 20261203183925). One send-notification-email
  // call per reminder from inside this invocation hit Supabase's per-trace
  // function limit (Q2734: "Rate limit exceeded for trace", 500), and at
  // launch volume one run would pass it again. send-notification-email still
  // reads the Reviews switch and refuses test and seed inboxes.

  try {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

    // Paged. The seven-day filter bounds this in principle, but PostgREST caps
    // ANY result at `db-max-rows = 1000` regardless of `.limit()` (measured on
    // prod: `limit=5000` against a 1,619-row table returns exactly 1000), so a
    // week with more than a thousand completed jobs would silently grade a
    // subset and report a clean run. `scanAll` pages past the cap and compares
    // what it read against the server's own exact count, so a short read is a
    // reported defect rather than a quiet one.
    type NagJob = {
      id: string;
      title: string;
      customer_id: string | null;
      helper_id: string | null;
      poster_completed_at: string | null;
      helper_completed_at: string | null;
      completed_at?: string | null;
      is_group_job?: boolean | null;
      payment_status?: string | null;
      has_active_dispute?: boolean | null;
      dispute_resolved_at?: string | null;
    };
    // JOB-370 (audit 12-03): the reviews INSERT policy only takes a review once
    // the money is released (payment_status released / payout_pending) and no
    // dispute is open (20260925154606), and the cards hide Review on the same
    // rule. A refunded, charged-back or disputed job used to be nagged twice
    // anyway, and the tap opened a card with nothing to press.
    const REVIEWABLE_PAYMENT = ["released", "payout_pending"];
    const reviewable = (j: NagJob) =>
      REVIEWABLE_PAYMENT.includes(j.payment_status ?? "") &&
      (j.has_active_dispute !== true || !!j.dispute_resolved_at);
    const jobScan = await scanAll<NagJob>("completed jobs", (countOpt) =>
      supabase
        .from("jobs")
        .select("id, title, customer_id, helper_id, poster_completed_at, helper_completed_at, completed_at, is_group_job, payment_status, has_active_dispute, dispute_resolved_at", countOpt)
        .order("id", { ascending: true })
        .eq("status", "completed")
        // Fixture jobs are driven by test harnesses: their poster and Helpr are
        // test accounts, so a review nag reaches nobody real. Q2734 (prod
        // 2026-11-04 16:26Z): all 73 completed jobs of the week were is_seed,
        // and their 90 send-notification-email calls tripped the per-trace
        // function rate limit (30 failed, answered 500, paged). Same scope as
        // arrival-confirm-reminder; stalled-completion-reminder alone sweeps
        // fixtures, by the owner's 2026-09-19 choice for that sweep.
        .eq("is_seed", false)
        // JOB-370: only jobs a review can still be written for.
        .in("payment_status", REVIEWABLE_PAYMENT)
        .or("has_active_dispute.eq.false,dispute_resolved_at.not.is.null")
        // JOB-369 (audit 12-03): completed_at is stamped on EVERY completion
        // (the status trigger, 20260914201350). poster_completed_at is not set
        // when auto-release-payment completes an Instant Release job, and a crew
        // has no helper_id, so `.not("helper_id","is",null)` plus
        // poster_completed_at skipped both: no reminder ever, for either side.
        .gte("completed_at", sevenDaysAgo),
    );
    if (jobScan.error) throw jobScan.error;
    // A short scan ABORTS here rather than grading the partial set, and that is
    // the opposite of the choice `engagement-automations` makes for its
    // recipient lists. The difference is whether tomorrow's run can repair it.
    // There, it can: a skipped drip recipient is simply picked up next time.
    // Here it cannot — this file's own header proves `t₀+24k ∈ [24,48)` has
    // EXACTLY ONE solution, so a job dropped by a short read misses its window
    // permanently and is never nagged for it. Grading the subset would turn a
    // read fault into a silent, unrecoverable loss and still report which nags
    // "were sent".
    const jobScanDefect = scanDefect("completed jobs", jobScan);
    if (jobScanDefect) throw new Error(jobScanDefect);
    const jobs = jobScan.rows.filter(reviewable);

    // JOB-369: a crew's members, one read for every crew job in the scan. An
    // errored read skips those crews this run (a defect), never nags blind.
    const crewIds = jobs.filter((j) => j.is_group_job === true).map((j) => j.id);
    const crewMembers = new Map<string, string[]>();
    let crewReadFailed = false;
    if (crewIds.length > 0) {
      const { data: crewRows, error: crewErr } = await supabase
        .from("group_job_helpers")
        .select("job_id, helper_id")
        .in("job_id", crewIds);
      if (crewErr) {
        crewReadFailed = true;
        console.error("[review-nag-cron] crew read failed:", crewErr);
        defects.record(`crew read: ${crewErr.message}; crew jobs skipped`);
      } else {
        for (const r of (crewRows ?? []) as Array<{ job_id: string; helper_id: string | null }>) {
          if (!r.helper_id) continue;
          crewMembers.set(r.job_id, [...(crewMembers.get(r.job_id) ?? []), r.helper_id]);
        }
      }
    }
    /** The Helprs who worked the job: the crew's members, or the one hired Helpr. */
    const helprsOf = (j: NagJob): string[] =>
      j.is_group_job === true ? (crewMembers.get(j.id) ?? []) : j.helper_id ? [j.helper_id] : [];

    // FTU-0442: the reminders name the person. One read per member, shared across jobs; a failed read is plain words.
    const firstNames = new Map<string, Promise<string | null>>();
    const firstNameOf = (userId: string): Promise<string | null> => {
      let got = firstNames.get(userId);
      if (!got) {
        got = (async () => {
          try {
            const { data, error } = await supabase.from("profiles").select("full_name").eq("user_id", userId).maybeSingle();
            if (error) return null;
            return memberDisplayName((data as { full_name?: string | null } | null)?.full_name, "").split(/\s+/)[0] || null;
          } catch (err) {
            // A name in a reminder only: the reminder still goes out in plain words ("your Helpr"), and is logged.
            console.warn("[review-nag-cron] name read failed:", err);
            return null;
          }
        })();
        firstNames.set(userId, got);
      }
      return got;
    };

    // nags_sent counts in-app reminder rows proven written (the trigger emails
    // each one; email_send_log / notification_logs hold how each email went).
    let nags_sent = 0;
    const results: Array<{ job_id: string; recipient: string; window: string }> = [];

    await forEachBounded(jobs, SWEEP_CONCURRENCY, async (job) => {
      if (job.is_group_job === true && crewReadFailed) return;
      const completionTime = new Date(
        job.completed_at ?? job.poster_completed_at ?? job.helper_completed_at ?? 0,
      ).getTime();
      const hoursSince = (now.getTime() - completionTime) / (1000 * 60 * 60);

      const inFirstWindow =
        hoursSince >= FIRST_NAG_AT_HOURS && hoursSince < FIRST_NAG_AT_HOURS + WINDOW_HOURS;
      const inSecondWindow =
        hoursSince >= SECOND_NAG_AT_HOURS && hoursSince < SECOND_NAG_AT_HOURS + WINDOW_HOURS;
      if (!inFirstWindow && !inSecondWindow) return;

      const windowLabel = inFirstWindow ? "24h" : "72h";

      // Not paged: a job has at most one review per party. The `error` IS
      // checked, because an errored read yields an EMPTY `reviewedBy` set,
      // which reads identically to "neither party has reviewed" and nags two
      // people who already did.
      const { data: existingReviews, error: reviewsErr } = await supabase
        .from("reviews")
        .select("reviewer_id, reviewee_id")
        .eq("job_id", job.id);
      if (reviewsErr) {
        console.error("[review-nag-cron] reviews read failed:", reviewsErr);
        defects.record(`reviews read for job ${job.id}: ${reviewsErr.message}; skipped`);
        return;
      }
      // JOB-369: keyed on (reviewer, reviewee) pairs. On a crew the poster owes
      // one review per member, so "the poster reviewed someone" is not "done".
      const reviewed = new Set((existingReviews ?? []).map((r) => `${r.reviewer_id}>${r.reviewee_id ?? ""}`));
      const helprs = helprsOf(job);
      const crew = job.is_group_job === true;
      const owesReview = (reviewer: string, reviewees: string[]) =>
        reviewees.some((rv) => !reviewed.has(`${reviewer}>${rv}`));

      // Avoid duplicate nags within the same window. The lookback tracks
      // WINDOW_HOURS rather than being pinned at 12: a dedupe shorter than the
      // window it guards lets a job that lands in the window twice (a retried
      // run, a schedule change, clock skew at the boundary) nag the same person
      // twice. The two windows are 48h apart, so a 24h lookback cannot suppress
      // the legitimate second nag.
      const windowStart = new Date(now.getTime() - WINDOW_HOURS * 60 * 60 * 1000).toISOString();
      // A `head: true` count is not subject to db-max-rows — it returns a
      // number, not rows — so this one needs no paging. It DOES need its error:
      // dropped, a failed count reads as `null` → 0 → "not yet nagged", and the
      // dedupe guard inverts into a duplicate-send guarantee. Failing closed
      // (treat an unreadable count as "already nagged") is the right side to
      // err on: a missed nag costs a review, a double nag costs trust.
      const alreadyNagged = async (userId: string): Promise<boolean> => {
        const { count, error: countErr } = await supabase
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .eq("type", "review")
          .ilike("link", `%job=${job.id}%`)
          .gte("created_at", windowStart);
        if (countErr) {
          console.error("[review-nag-cron] dedupe count failed:", countErr);
          defects.record(`dedupe count ${userId} job ${job.id}: ${countErr.message}; nag withheld`);
          return true;
        }
        return (count ?? 0) > 0;
      };

      // `surface` is the page that can actually WRITE the review this nag is
      // asking for, and the two sides are different pages:
      //   * the poster reviews their helper from a My Posts card
      //     (PostedJobsTab -> onReview -> ActivityDialogs' "Poster reviewing
      //     helper" ReviewForm), and
      //   * the helper reviews the poster from a My Jobs card
      //     (AppliedJobsTab -> onHelperReview -> the sibling ReviewForm).
      // Both routes parse `?job=` (src/components/job-card/JobListPage.tsx) and open on the
      // right bucket for that job.
      const parties: Array<{ user_id: string | null; side: "poster" | "helpr"; surface: string; reviewees: string[] }> = [
        { user_id: job.customer_id, side: "poster", surface: "/posts", reviewees: helprs },
        ...helprs.map((h) => ({
          user_id: h,
          side: "helpr" as const,
          surface: "/jobs",
          reviewees: job.customer_id ? [job.customer_id] : [],
        })),
      ];
      // The reviews policy's own anchor (COALESCE(poster_completed_at, helper_completed_at, ...)).
      const until = reviewUntilLabel(job.poster_completed_at ?? job.helper_completed_at ?? job.completed_at ?? null);
      for (const party of parties) {
        if (!party.user_id) continue;
        if (party.reviewees.length === 0) continue;
        if (!owesReview(party.user_id, party.reviewees)) continue;
        if (await alreadyNagged(party.user_id)) continue;

        const onlyReviewee = party.side === "helpr" || (!crew && party.reviewees.length === 1) ? party.reviewees[0] : null;
        const { title, message } = reviewNagCopy({
          side: party.side,
          jobTitle: job.title,
          revieweeFirst: onlyReviewee ? await firstNameOf(onlyReviewee) : null,
          crew: party.side === "poster" && crew,
          until,
        });
        // Every nag used to point at `/profile?tab=reviews&job=<id>`. That page
        // is READ-ONLY — it lists reviews RECEIVED — and Profile.tsx never
        // reads `?job=` at all, so the id was inert. So a notification whose
        // entire ask is "take 30 seconds to rate your helper" landed the reader
        // on a screen with no way to rate anyone, twice per job, and the
        // clearer the copy got the more it lied.
        //
        // The `job=` param SHAPE is load-bearing and deliberately unchanged:
        // the dedupe count below matches on `%job=<id>%`, and
        // notification_job_id_from_link() (20260901035600) fills
        // notifications.job_id off the same `[?&]job=` anchor — from which
        // notificationDestination() re-derives the live bucket at tap time.
        const link = `${party.surface}?job=${job.id}`;

        // `.select("id")` + a zero-row branch. A null `error` does NOT mean the
        // row exists, and `nags_sent++` below asserts that it does — the same
        // guard `weekly-helper-report` carries, for the same reason. `id` is a
        // real `notifications` column (id, user_id, title, message, type, read,
        // link, created_at); a reflexive `.select("id")` on a table without one
        // is a hard 400.
        const { data: inserted, error: insertErr } = await supabase
          .from("notifications")
          .insert({
            user_id: party.user_id,
            // The SUBJECT (Q139): the Q137 seed boundary reads it, so a seed
            // job never nags a real account.
            job_id: job.id,
            title,
            message,
            type: "review",
            link,
          })
          .select("id");
        if (insertErr) {
          console.error("[review-nag-cron] notification insert failed:", insertErr);
          defects.record(`notification insert ${party.user_id}: ${insertErr.message}`);
          continue;
        }
        if ((inserted?.length ?? 0) === 0) {
          // Dropped BY DESIGN by the seed boundary (seed job, real party): not
          // a defect, and no email either.
          if ((await seedBoundaryDropsRow(supabase, { user_id: party.user_id, job_id: job.id, link })) === true) {
            continue;
          }
          console.error("[review-nag-cron] notification insert matched 0 rows:", party.user_id);
          defects.record(
            `notification insert ${party.user_id}: no error, zero rows written — no nag exists for job ${job.id}`,
          );
          continue;
        }

        nags_sent++;
        results.push({ job_id: job.id, recipient: party.user_id, window: windowLabel });
      }
    });

    return cronResult(
      "review-nag-cron",
      { success: true, jobs_checked: jobs.length, nags_sent, results },
      defects.defects,
      corsHeaders,
    );
  } catch (err) {
    console.error("[review-nag-cron] error:", err);
    return cronError("review-nag-cron", (err as Error).message, corsHeaders);
  }
});
