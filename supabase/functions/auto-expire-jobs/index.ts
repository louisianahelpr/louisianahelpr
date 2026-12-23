import { createClient } from "https://esm.sh/@supabase/supabase-js@2.99.0";
import { boundedFetch } from "../_shared/boundedFetch.ts";

// Q1777 (measured 2026-10-13 04:00Z): expire_unanswered_offers came back
// "Internal server error." once. edge_logs: HTTP 555 from the API gateway,
// text/plain, response.origin_time 10178 ms; postgres_logs in that window hold
// no error (nine crons started at 04:00:00 and a 53 s checkpoint ended at
// 04:00:10.97), and the RPC's other 22 calls in a day answered 200 in p50 95 ms,
// max 608 ms. So the gateway gave up on one slow call: not a database defect.
// Every sweep RPC here is set-based and idempotent (it acts only on rows still
// past their deadline), so a gateway failure is retried ONCE before it counts
// as a defect. A Postgres error always carries a SQLSTATE `code`; a code-less
// 5xx is the gateway's, never the function's.
type RpcResult = { data: unknown; error: { message: string; code?: string } | null; status?: number };
function isGatewayFailure(res: RpcResult): boolean {
  return !!res.error && !res.error.code && (res.status === undefined || res.status >= 500);
}
async function sweepRpc(call: () => PromiseLike<RpcResult>): Promise<RpcResult> {
  const first = await call();
  if (!isGatewayFailure(first)) return first;
  console.warn("[auto-expire-jobs] gateway failure, retrying once:", first.error?.message);
  return await call();
}
import { cronError, cronResult, defectTracker } from "../_shared/cron-result.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { CONFIRM_DEADLINE_HOURS_BEFORE_START, confirmDeadlineMs } from "../_shared/confirmDeadline.ts";
import { insertNotifications } from "../_shared/insertNotifications.ts";
import { fetchFunction, invocationDeadline } from "../_shared/functionFetch.ts";
import { serve } from "../_shared/buildStamp.ts";
import { louisianaToday } from "../_shared/louisianaDate.ts";
import { isLiveSeriesParent } from "../_shared/seriesParent.ts";
import { canStillPickNewDate } from "../_shared/noShowGrace.ts";
import { LISTED_PAYMENT_STATUSES } from "../_shared/listedPaymentStatus.ts";
import { memberDisplayNameOf } from "../_shared/memberDisplayName.ts";

/** Payment states in which a listing was live to Helprs (open_jobs_browse; Q2399: a held card included). */
const FUNDED_STATUSES = new Set<string>(LISTED_PAYMENT_STATUSES);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  const startedAt = Date.now();
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Verify cron secret
  const cronSecret = Deno.env.get("CRON_SECRET");
  const svcRoleKey = (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || ((!cronSecret || authHeader !== `Bearer ${cronSecret}`) && (!svcRoleKey || authHeader !== `Bearer ${svcRoleKey}`))) {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))!;
    const supabase = createClient(supabaseUrl, serviceRoleKey, { global: { fetch: boundedFetch() } });

    const now = new Date().toISOString();
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    // jobs.date_needed is a bare DATE that only means anything in Louisiana's
    // zone, so "today" has to be computed there too. toISOString() gave the UTC
    // date, which between 19:00 and midnight Central is already TOMORROW — so
    // an open job dated today with a 21:00 start satisfied `date_needed < today`
    // and got cancelled that same evening, hours before it was due, telling the
    // poster its "scheduled time passed with no helper assigned" while helpers
    // could still see and want it.
    //
    // en-CA formats as YYYY-MM-DD, which is what the DATE comparison needs.
    // Same computation as todayMs() in src/lib/jobDate.ts, which exists to be
    // the one correct reader of this column.
    const today = louisianaToday();

    // Declared before step 1 so the writes inside the reopen loop below can
    // record a defect. It used to be created just before step 3, which is why
    // a failed application-rejection there had nowhere to go but a log line.
    const defects = defectTracker();

    // 1. Expire accepted jobs that were accepted 24h+ ago but never started
    // `helper_confirmed_at IS NULL` is the real predicate for "stale
    // acceptance". Selecting on `updated_at` alone un-booked CONFIRMED helpers:
    // a helper who accepted and confirmed a job scheduled for next week had
    // their booking destroyed 24h after the row was last touched, purely
    // because nothing had written to it since. auto_start_due_jobs gets this
    // right and requires helper_confirmed_at IS NOT NULL; this did not.
    // Keyed on `accepted_at` — the moment the job actually entered
    // `accepted` (trigger-stamped, migration 20260824213000) — so an
    // incidental row write can no longer reset the ghosting clock. Rows
    // that predate the stamp keep the old updated_at fallback.
    //
    // AND NOT BEFORE THE HELPER COULD ACTUALLY ANSWER. There used to be no
    // predicate on `date_needed` at all, while JobConfirmation renders no
    // confirm control until the job is inside 24 hours — so a helper who
    // accepted a job five days out was un-booked at hour 24, four days before
    // the button existed, and told they "didn't start within 24 hours". The
    // deadline now comes from `_shared/confirmDeadline.ts`, which the card
    // imports too: owed until 2 hours before the START (owner, 2026-10-08;
    // the same instant sweep_confirm_reminders_and_repost reposts at). Q1647:
    // this read "12 hours after the window opens" (noon the day before) while
    // the card and the SQL sweep said 2 hours before the start.
    //
    // WHICH SWEEP OWNS WHICH ROW. `helper_confirmed_at IS NULL` on an accepted
    // job is an accept that was never completed (complete_job_accept stamps
    // it). Every such hire carries `response_deadline` (accept_application),
    // and expire_unanswered_offers expires it then, on the clock the Helpr's
    // card counts down ("3h left to accept"). So this step never reopens a row
    // whose answer window is still running: it is the backstop for a row with
    // no answer window, or one whose expiry has not run.
    //
    // `tomorrow` is a coarse DB-side prefilter only — the deadline is 2 hours
    // before a start that is at the earliest midnight of the job's day, so
    // nothing dated past tomorrow can possibly have lapsed. The exact per-job
    // comparison happens below.
    const tomorrow = louisianaToday(new Date(Date.now() + 24 * 60 * 60 * 1000));

    const { data: acceptedCandidates, error: fetchError } = await supabase
      .from("jobs")
      .select("id, title, customer_id, helper_id, date_needed, start_time, accepted_at, response_deadline")
      .eq("status", "accepted")
      .is("helper_confirmed_at", null)
      // A crew has no lead (Q407): jobs.helper_confirmed_at is never set on a
      // group job (members confirm on their own roster rows), so without this
      // every booked crew was reopened the day before its date (lh-money-escrow
      // review of Q780, 2026-10-05). An unanswered crew spot expires per member
      // in expire_unanswered_offers instead.
      .not("is_group_job", "is", true)
      .lte("date_needed", tomorrow)
      .or(
        `accepted_at.lt.${twentyFourHoursAgo},and(accepted_at.is.null,updated_at.lt.${twentyFourHoursAgo})`,
      );

    if (fetchError) throw fetchError;

    const nowMs = Date.now();
    const staleAccepted = (acceptedCandidates || []).filter((j) => {
      // No date to measure against: fall back to the old acceptance clock
      // rather than stranding the row forever. `date_needed` is NOT NULL in
      // prod, so this is belt-and-braces.
      if (!j.date_needed) return true;
      // The poster's answer window is still running: expire_unanswered_offers owns it.
      if (j.response_deadline && new Date(j.response_deadline).getTime() > nowMs) return false;
      return confirmDeadlineMs(j.date_needed, j.start_time ?? null) <= nowMs;
    });

    let expiredCount = 0;

    for (const job of staleAccepted) {
      // Conditional + row-count checked. The write used to carry no status
      // predicate, and ('in_progress','open') IS an allowed transition — so a
      // job the helper had STARTED in the window between the read above and
      // this write was silently reset to open with helper_id nulled, while its
      // escrow was still held.
      const { data: reopened, error: updateError } = await supabase
        .from("jobs")
        .update({ status: "open", helper_id: null })
        .eq("id", job.id)
        .eq("status", "accepted")
        .is("helper_confirmed_at", null)
        .not("is_group_job", "is", true)
        .select("id");
      if (!updateError && (reopened?.length ?? 0) === 0) {
        console.log(`[auto-expire-jobs] job ${job.id} changed since read — skipping reopen`);
        continue;
      }

      if (updateError) {
        console.error(`Failed to expire job ${job.id}:`, updateError);
        continue;
      }

      // The job above is now `open` with no helper, so the helper's own
      // application must not stay `accepted`. This write discarded its result
      // entirely: supabase-js RESOLVES with `{ error }` rather than throwing,
      // so a PostgREST failure was invisible, and a zero-row match returns
      // `{ data: [], error: null }` — leaving the helper reading "accepted" on
      // a job that has been re-opened and may already be someone else's.
      const { data: rejectedApps, error: rejectErr } = await supabase
        .from("applications")
        // JOB-436: with a reason, so the Helpr's card says the offer expired, never "Not selected".
        .update({ status: "rejected", closed_reason: "offer_expired" })
        .eq("job_id", job.id)
        .eq("status", "accepted")
        .select("id");
      if (rejectErr) {
        console.error(`[auto-expire-jobs] failed to reject applications for job ${job.id}:`, rejectErr);
        defects.record(`reject applications for job ${job.id}: ${rejectErr.message}`);
      } else if ((rejectedApps?.length ?? 0) === 0) {
        // The job WAS in 'accepted' a moment ago (the guarded reopen above
        // matched), so exactly one accepted application should have existed.
        // Zero means the two tables disagree — worth saying out loud.
        defects.record(
          `job ${job.id} was reopened but no accepted application was found to reject`,
        );
      }

      // FTU-0243 (fix queue Q3-37): name the Helpr and say what to do next. Never across a block; a blank or
      // unread name says "Your Helpr" (memberDisplayNameOf never throws).
      const helprName = await memberDisplayNameOf(supabase, job.helper_id, job.customer_id, "Your Helpr");
      const { error: notifyErr } = await supabase.from("notifications").insert({
        user_id: job.customer_id,
        title: "Job re-opened",
        message: `${helprName} didn't finish accepting "${job.title}" by the deadline, so it's open again. Pick another applicant or share it.`,
        // A change of status on the poster's own job — `job_updates`, the
        // category this event belongs to. `warning` routed it through
        // `system_alerts`, so muting platform alerts muted it.
        type: "job_updates",
        // `?job=`, not `?filter=open`. The job is open again, but whether that
        // is "Waiting" (nobody has applied yet) or "Needs you" (applicants are
        // queued, or the day has already passed) depends on live state — and
        // `open` has had no chip since the strip became five buckets.
        link: `/posts?job=${job.id}`,
      });
      if (notifyErr) {
        console.error(`[auto-expire-jobs] poster notification failed for job ${job.id}:`, notifyErr);
        defects.record(`poster notification for job ${job.id}: ${notifyErr.message}`);
      }

      if (job.helper_id) {
        const { error: helperNotifyErr } = await supabase.from("notifications").insert({
          user_id: job.helper_id,
          job_id: job.id,
          title: "Job expired",
          // NOT "you didn't start". Starting is not something this helper was
          // ever permitted to do — the job may still be days away. What they
          // missed is the confirmation, and the copy has to name the thing the
          // card actually asked them for, on the clock the card actually showed.
          // These rows are accepts that were never completed (helper_confirmed_at
          // IS NULL), so the copy names that, at the one deadline (Q1647).
          message: `You didn't finish accepting "${job.title}" by ${CONFIRM_DEADLINE_HOURS_BEFORE_START} hours before it started, so it's been re-opened for other Helprs.`,
          // `expired` is the existing type for exactly this (it maps to
          // `job_updates`), and it is what the notification centre already
          // draws an expiry icon for.
          type: "expired",
          // The helper's application was just set to `rejected` above, so an
          // applications row exists and `?job=` resolves against it.
          link: `/jobs?job=${job.id}`,
        });
        if (helperNotifyErr) {
          console.error(`[auto-expire-jobs] helper notification failed for job ${job.id}:`, helperNotifyErr);
          defects.record(`helper notification for job ${job.id}: ${helperNotifyErr.message}`);
        }
      }

      expiredCount++;
    }

    // 2a. Q1460 (owner, 2026-10-06): an under-filled crew STARTS WITH WHO IS
    // HIRED. Book every funded, expired, still-open crew that has at least one
    // hired member BEFORE the cancel step below can see it ('open' -> 'accepted');
    // the empty spots' share is refunded at payout. PGRST202 = the migration
    // has merged but db-deploy has not finished: expected for a few minutes,
    // and the guard in the loop below keeps such a crew from being cancelled.
    let crewsStarted = 0;
    {
      const { data: crewRpc, error: crewRpcErr } = await sweepRpc(() => supabase.rpc("start_underfilled_crews"));
      if (crewRpcErr) {
        if (crewRpcErr.code !== "PGRST202") {
          console.error("start_underfilled_crews error:", crewRpcErr);
          defects.record(`start_underfilled_crews: ${crewRpcErr.message}`);
        }
      } else {
        crewsStarted = (crewRpc as number) || 0;
      }
    }

    // 3. Expire UNANSWERED offers past their response_deadline.
    //
    // Runs after step 1 and BEFORE step 2's past-date cancel: it is really
    // step 1's missing half: this keys on the deadline the poster actually
    // set, reopens the job and tells both sides.
    //
    // WHY BEFORE STEP 2. An offer's answer-by is capped at the job's start
    // (job_offer_cutoff), so on a job dated yesterday it runs out exactly when
    // the date rolls over and this re-opens a job whose date has already
    // passed. Run after step 2 (as it was), that job then sat open + escrow
    // for a whole hour until the next run cancelled it: listed as open, and
    // holding one of its poster's five open-job slots (enforce_open_job_limit).
    // On 2026-10-15 05:00Z it re-opened three past-dated funded journey jobs,
    // poster-e2e reached 5, and prod-audit's seed at 05:55Z was refused
    // "maximum of 5 open jobs" (run 38689259675; cancelled 06:00Z, refunded
    // 06:10Z). Same again 2026-10-17 05:00Z. Here, step 2 below cancels such
    // a job in the same run, and void-cancelled-payments refunds it as before. It files no strike, and
    // neither does decline_job_offer (owner, 2026-10-05, Q1281: an offer is
    // free to decline or let run out; strikes are for backing out after an
    // accept).
    let unansweredExpired = 0;
    // PGRST202 is deliberately NOT a defect: it means the migration merged but
    // db-deploy has not finished, which is expected for a few minutes on every
    // deploy. Any other RPC error is a real one.
    try {
      const { data: unRpc, error: unRpcErr } = await sweepRpc(() => supabase.rpc("expire_unanswered_offers"));
      if (unRpcErr) {
        // PGRST202 = the migration has merged but db-deploy has not finished.
        // Expected for a few minutes on every deploy; not worth an error line.
        if (unRpcErr.code !== "PGRST202") {
          console.error("expire_unanswered_offers error:", unRpcErr);
          defects.record(`expire_unanswered_offers: ${unRpcErr.message}`);
        }
      } else {
        unansweredExpired = (unRpc as number) || 0;
      }
    } catch (e) {
      console.error("Unanswered offer expiry call failed:", e);
      defects.record(`expire_unanswered_offers threw: ${e instanceof Error ? e.message : String(e)}`);
    }

    // JOBS-19: a date or time request nobody answered in time: marked expired, and whoever asked is told.
    let scheduleChangesExpired = 0;
    try {
      const { data: scRpc, error: scRpcErr } = await sweepRpc(() => supabase.rpc("expire_unanswered_schedule_changes"));
      if (scRpcErr) {
        if (scRpcErr.code !== "PGRST202") {
          console.error("expire_unanswered_schedule_changes error:", scRpcErr);
          defects.record(`expire_unanswered_schedule_changes: ${scRpcErr.message}`);
        }
      } else {
        scheduleChangesExpired = (scRpc as number) || 0;
      }
    } catch (e) {
      console.error("Schedule change expiry call failed:", e);
      defects.record(`expire_unanswered_schedule_changes threw: ${caughtMessage(e)}`);
    }

    // 2. Auto-cancel open jobs whose expires_at has passed OR date_needed is in the past
    const { data: expiredByTime, error: expTimeErr } = await supabase
      .from("jobs")
      .select("*")
      .eq("status", "open")
      .not("expires_at", "is", null)
      .lt("expires_at", now);

    if (expTimeErr) throw expTimeErr;

    const { data: expiredByDate, error: expDateErr } = await supabase
      .from("jobs")
      .select("*")
      .eq("status", "open")
      .is("expires_at", null)
      .lt("date_needed", today);

    if (expDateErr) throw expDateErr;

    // Merge and deduplicate
    const allExpired = [...(expiredByTime || []), ...(expiredByDate || [])];
    const seen = new Set<string>();
    let cancelledCount = 0;

    for (const job of allExpired) {
      if (seen.has(job.id)) continue;
      seen.add(job.id);
      // Money review MED-3: a live series parent stays open while Helprs pick
      // its dates; cancelling it on its own date would end the whole series.
      if (isLiveSeriesParent(job, today)) continue;
      // JOB-417 (owner 2026-12-22): after a no-show the poster has 24 hours to pick a new date.
      if (canStillPickNewDate(job, Date.now())) continue;
      // Q1460: a crew with a CONFIRMED member is never cancelled here; step 2a
      // (and the 5-minute start-underfilled-crews cron) books it. If it was not
      // booked (not deployed yet, an error, or no longer funded), leave it for
      // the next run rather than cancel confirmed Helprs out of their pay, and
      // record why so it is never skipped silently.
      if (job.is_group_job === true) {
        const { count: confirmed, error: hiredErr } = await supabase
          .from("group_job_helpers")
          .select("id", { count: "exact", head: true })
          .eq("job_id", job.id)
          .not("helper_id", "is", null)
          .not("helper_confirmed_at", "is", null);
        if (hiredErr) {
          defects.record(`crew roster read for job ${job.id}: ${hiredErr.message}`);
          continue;
        }
        if ((confirmed ?? 0) > 0) {
          defects.record(`crew ${job.id} has ${confirmed} confirmed member(s) but was not booked (payment_status ${job.payment_status}); left open, not cancelled`);
          continue;
        }
      }

      // A Helpr's accept is capturing this job's held card right now: the
      // expiry waits for the next run (the capture re-reads the job after its
      // claim, so the two never both win; Q2399 round 2, money #1).
      if (job.payment_status === "held") {
        const { data: holdRow, error: holdErr } = await supabase.from("job_card_holds").select("state").eq("job_id", job.id).maybeSingle();
        if (holdErr) {
          defects.record(`job ${job.id}: card hold not read before expiry (${holdErr.message}); left open`);
          continue;
        }
        if ((holdRow as { state?: string } | null)?.state === "capturing") continue;
      }

      // Conditional on still being open — see the reopen guard above. Without
      // it, a helper who won this job via accept_application or
      // instant_book_claim between the read and this write ended up accepted on
      // a CANCELLED job: no cancellation_fee written, and void-cancelled-payments
      // then refunded the poster in full while the helper still believed they
      // were booked.
      // Q2399 (lh-money-escrow review 2026-10-26 #1): a held job is cancelled
      // only while its card is STILL held. A direct offer or crew confirm keeps
      // the job 'open' while the hire captures the card and moves it to
      // escrow; without this filter the stale read cancelled a job whose card
      // was just charged and told the poster "Your card was not charged".
      let cancelQuery = supabase
        .from("jobs")
        .update({
          status: "cancelled",
          cancelled_at: now,
          cancellation_reason: "Job listing expired — scheduled time passed with no Helpr assigned",
        })
        .eq("id", job.id)
        .eq("status", "open");
      if (job.payment_status === "held") cancelQuery = cancelQuery.eq("payment_status", "held");
      const { data: cancelledRows, error: cancelError } = await cancelQuery.select("id");

      if (cancelError) {
        console.error(`Failed to cancel expired job ${job.id}:`, cancelError);
        // Q1890: a past-dated job (a funded one included) left open is a defect in the cron's own result, not only a log line.
        defects.record(`past-date cancel for job ${job.id} (payment_status ${job.payment_status ?? "none"}): ${cancelError.message}`);
        continue;
      }
      if ((cancelledRows?.length ?? 0) === 0) {
        // Someone claimed it between the read and now. Leave it alone and do
        // NOT notify the poster that it was cancelled — it wasn't.
        console.log(`[auto-expire-jobs] job ${job.id} was claimed since read — skipping cancel`);
        continue;
      }

      // A job that was never funded was never shown to anyone: close it
      // quietly. "No helpr assigned" about a checkout the poster never
      // finished reads as their real job being cancelled (owner report,
      // 2026-10-09: Ben's unpaid "Grass cutting" draft beside his paid job).
      if (!FUNDED_STATUSES.has(job.payment_status ?? "")) {
        cancelledCount++;
        continue;
      }

      const autoCancelNotice = {
        user_id: job.customer_id,
        job_id: job.id,
        // JOB-449: an expired listing is not a cancellation (owner 10-31), so the title says so too. sms_kind_for
        // (20261217110550) and the bell's Post again pill (quickActions.ts) take this title and the old one.
        title: "Your job expired",
        // Q2399: a held card was never charged; card-hold-sweep cancels the
        // hold and, told here already, does not say it a second time.
        // FTU-0242: a paid job's refund is void-cancelled-payments' (cancelled + escrow); it sends its own notice with
        // the amount, so this one only points to it ("if": a gift whose donation was reversed gives nothing back and sends none). It never says "to your card": credit goes back as credit.
        message: `"${job.title}" expired: the scheduled time passed with no Helpr hired. You can repost anytime.${job.payment_status === "held" ? " Your card was not charged." : job.payment_status === "escrow" ? " If money is owed back to you, we'll send you a separate notice with the amount." : ""}`,
        // 61 of the 71 prod rows under this title went to ordinary posters,
        // not admins — a job-lifecycle event, not a platform alert.
        type: "job_updates",
        link: `/post-job?rebook=${job.id}`,
      };
      const noticeLanded = await insertNotifications(supabase, autoCancelNotice);
      if (noticeLanded && job.payment_status === "held") {
        // The "not charged" sentence went out above: card-hold-sweep's release
        // (job_card_holds.notified_state) does not repeat it.
        // Zero rows is legitimate: a held job whose hold row is already gone.
        const { error: toldErr } = await supabase.from("job_card_holds").update({ notified_state: "released" }).eq("job_id", job.id)
          // Never on a hold a capture claimed or took (review 2026-10-26 #1): its own notice must still go out.
          .in("state", ["authorized", "scheduled", "needs_action", "failed"]);
        if (toldErr) defects.record(`job ${job.id}: hold notice state not recorded (${toldErr.message}); the poster may hear "not charged" twice`);
      }
      // Q1817: the in-app row fans out to push only; nothing turned it into an
      // email, so a poster who was not in the app never heard their paid job
      // was cancelled. Sent explicitly and its answer read, the way
      // stalled-completion-reminder does. send-notification-email applies the
      // poster's email_job_updates preference and the seed boundary itself.
      // The email goes out even when the in-app row failed: the job is already
      // cancelled and never selected again, so the email is then the only
      // channel left (lh-silent-failure review #2). No retry, so no double.
      if (!noticeLanded) {
        defects.record(`auto-cancel notice for job ${job.id} was not written`);
      }
      if (job.customer_id) {
        try {
          const res = await fetchFunction(`${supabaseUrl}/functions/v1/send-notification-email`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceRoleKey}` },
            body: JSON.stringify(autoCancelNotice),
          }, { deadlineAt: invocationDeadline(startedAt) });
          if (!res.ok) {
            defects.record(`auto-cancel email for job ${job.id}: HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 160)}`);
          } else {
            // send-notification-email answers 200 with success:false when the
            // queue AND the direct send both failed (lh-silent-failure review
            // #1). skipped:true (opted out, seed boundary) is legitimate.
            const sent = await res.json().catch(() => null) as { success?: boolean; reason?: string } | null;
            if (sent?.success === false) {
              defects.record(`auto-cancel email for job ${job.id}: not sent (${sent.reason ?? "no reason"})`);
            }
          }
        } catch (e) {
          defects.record(`auto-cancel email for job ${job.id}: ${(e as Error).message}`);
        }
      }

      // JOB-412 (audit 12-03; prod 11-29: 27 applicants on two expired listings heard nothing): the cancel above
      // closed every pending application (close_pending_applications_on_job_cancel stamps closed_reason
      // 'job_cancelled', and notify_on_application stays quiet for an applicant nobody hired or offered; owner
      // 2026-10-21, a POSTER's cancel). An expired listing is not a cancel (owner 10-31), so each of those applicants
      // is told once that it closed with nobody hired. A pending direct offer's Helpr was already told by that trigger.
      const { data: closedApps, error: closedAppsErr } = await supabase
        .from("applications")
        .select("helper_id")
        .eq("job_id", job.id)
        .eq("status", "rejected")
        .eq("closed_reason", "job_cancelled");
      if (closedAppsErr) {
        defects.record(`expired-listing applicants for job ${job.id} not read: ${closedAppsErr.message}`);
      } else {
        const alreadyTold = job.direct_offer_status === "pending" ? job.offered_to_helper_id : null;
        const applicantIds = [...new Set(((closedApps ?? []) as { helper_id: string | null }[])
          .map((a) => a.helper_id)
          .filter((id): id is string => !!id && id !== job.customer_id && id !== job.helper_id && id !== alreadyTold))];
        if (applicantIds.length > 0) {
          const applicantNotices = applicantIds.map((helperId) => ({
            user_id: helperId,
            job_id: job.id,
            title: "This job closed",
            message: `"${job.title}" closed without anyone being hired. Nothing for you to do. Keep applying.`,
            type: "job_updates",
            link: "/jobs?tab=browse",
          }));
          if (!(await insertNotifications(supabase, applicantNotices))) {
            defects.record(`expired-listing notices for job ${job.id} (${applicantIds.length} applicants) were not written`);
          }
        }
      }

      cancelledCount++;
    }

    // 4. Expire pending direct offers (window is whatever the poster picked
    // in ResponseDeadlineDialog — 1/2/4/8h, stored per-offer as
    // direct_offer_expires_at — not a fixed 24h)
    let directOfferExpired = 0;
    try {
      const { data: expRpc, error: expRpcErr } = await sweepRpc(() => supabase.rpc("expire_pending_direct_offers"));
      if (expRpcErr) {
        console.error("expire_pending_direct_offers error:", expRpcErr);
        if (expRpcErr.code !== "PGRST202") defects.record(`expire_pending_direct_offers: ${expRpcErr.message}`);
      } else {
        directOfferExpired = (expRpc as number) || 0;
      }
    } catch (e) {
      console.error("Direct offer expiry call failed:", e);
      defects.record(`expire_pending_direct_offers threw: ${e instanceof Error ? e.message : String(e)}`);
    }

    return cronResult(
      "auto-expire-jobs",
      {
        message: `Expired ${expiredCount} accepted jobs, started ${crewsStarted} under-filled crews, cancelled ${cancelledCount} past-time open jobs, expired ${unansweredExpired} unanswered offers, expired ${directOfferExpired} direct offers`,
        expiredCount,
        crewsStarted,
        cancelledCount,
        unansweredExpired,
        directOfferExpired,
        scheduleChangesExpired,
      },
      defects.defects,
      corsHeaders,
    );
  } catch (error) {
    console.error("Auto-expire error:", error);
    return cronError("auto-expire-jobs", (error as Error).message, corsHeaders);
  }
});
