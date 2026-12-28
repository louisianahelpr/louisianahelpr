// stalled-completion-reminder — the missing sweep for a job that is
// `in_progress` and that NOBODY ever marked done.
//
// THE HOLE IT FILLS. Every other scheduled sweep needs a stamp this job does
// not have: auto-expire-jobs wants `accepted`/`open`, auto-release-payment
// wants one of the two completion stamps, arrival-confirm-reminder wants an
// unconfirmed arrival. So a job whose Helpr simply never tapped "Mark Job
// Complete" held its escrow forever, and the person who posted it was shown no
// Approve control and no explanation. Eleven rows were in that trap on prod
// when this was written. See `_shared/stalledCompletion.ts` for the evidence
// and for where the three thresholds come from.
//
// THE LADDER (owner, 2026-09-19: "Nudge both, then admin queue. Never move
// money automatically."), measured from the job's SCHEDULED END:
//
//   +2h  → push + email BOTH parties                  (ledger.first_sent_at)
//   +24h → push + email BOTH parties again            (ledger.second_sent_at)
//   +48h → a queue item awaiting an admin, an admin_alert per admin, an ops
//          alert, and both parties told a person is looking (ledger.escalated_at)
//
// MONEY NEVER MOVES HERE. This function releases nothing and refunds nothing.
// Stage three is a QUEUE ITEM — `admin_stalled_job_queue()` returns it and an
// admin clears it with `resolve_stalled_job_flag()`. It is deliberately not an
// `admin_audit_log` row: every row there names an `admin_id`, and no admin has
// acted yet.
//
// Each stage is CLAIMED in public.job_completion_nudges with a conditional
// write before anything is sent, so two overlapping runs cannot double-send; a
// claim matching zero rows means another run took it.
//
// SEED ROWS ARE SWEPT TOO — no `is_seed` filter anywhere on this path (owner,
// 2026-09-19, pop-up, verbatim: "Sweep everything, fixtures included."). This
// deliberately DIVERGES from arrival-confirm-reminder and money-reconciliation,
// which both keep `.eq("is_seed", false)`; the owner was shown the tradeoff —
// escalating a fixture puts a fake job in front of whoever works the admin
// queue — and chose it anyway. It is also the only way this sweep can be seen
// working at all: all eleven rows in the trap on prod are `is_seed = true`.
// Do not "restore consistency" with the other two sweeps here.
//
// seed-policy: swept, nudged and queued like real jobs (above); only the
// ALERTS differ. A seed job (jobs.is_seed, the same predicate 20261117041858
// uses for the dispute sweep: `j.is_seed IS NOT TRUE`) sends NO admin_alert
// and NO ops alert at all (owner rule, test data never reaches the owner;
// 2026-11-17 prod error_logs held "Job stalled — nobody marked it done" and
// "Job stalled with escrow held" rows for job 60191cb1, a SEED TEST job). The
// digest routing (postSlackOpsAlert `seed`) still wrote those rows, so a seed
// job now skips both sends instead of being routed lower.
//
// Auth: CRON_SECRET or service-role bearer. Schedule: hourly through the Louisiana day, '46 13-23,0-2 * * *'
// (7:46am-8:46pm CST; JOB-592, 20261217110730). Each rung is measured from the job's SCHEDULED END
// (jobScheduledEndMs), so a once-a-day run delivered the "+2h" reminder up to ~26h late. Nights stay quiet, and the
// per-job ledger keeps every hourly re-run from sending a stage twice.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.99.0";
import { boundedFetch } from "../_shared/boundedFetch.ts";
import { cronError, cronResult, defectTracker } from "../_shared/cron-result.ts";
import { scanAll, scanDefect } from "../_shared/paginate.ts";
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";
import { seedBoundaryDropsRow } from "../_shared/seedBoundary.ts";
import { forEachBounded, SWEEP_CONCURRENCY } from "../_shared/forEachBounded.ts";
import {
  hoursPastScheduledEnd,
  stalledCompletionStage,
  STALLED_ADMIN_TITLE,
  STALLED_ESCALATED_TITLE,
  STALLED_NUDGE_TITLE_POSTED,
  STALLED_NUDGE_TITLE_WORKING,
  stalledAdminBody,
  stalledEscalatedBody,
  stalledNudgeBodyPosted,
  stalledNudgeBodyPostedCrew,
  stalledNudgeBodyWorking,
  type NudgeLedger,
  type StalledEvidence,
} from "../_shared/stalledCompletion.ts";
import { serve } from "../_shared/buildStamp.ts";
import { louisianaToday } from "../_shared/louisianaDate.ts";
import { fetchFunction, invocationDeadline } from "../_shared/functionFetch.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { heldByContinueDay, lapsedContinueDay, loadContinuingJobs } from "../_shared/continueDay.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type StalledJob = StalledEvidence & {
  id: string;
  title: string;
  customer_id: string | null;
  helper_id: string | null;
  is_group_job: boolean | null;
  is_seed: boolean | null;
};

serve(async (req) => {
  const startedAt = Date.now();
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const url = new URL(req.url);
  if (url.searchParams.get("health") === "1") {
    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))!;
  const cronSecret = Deno.env.get("CRON_SECRET");
  const authHeader = req.headers.get("Authorization");
  if (
    !authHeader ||
    ((!cronSecret || authHeader !== `Bearer ${cronSecret}`) &&
      (!serviceRoleKey || authHeader !== `Bearer ${serviceRoleKey}`))
  ) {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, { global: { fetch: boundedFetch() } });
  const defects = defectTracker();
  const now = new Date();

  // Push is fanned out by the notifications insert trigger; email is sent
  // explicitly and its answer is read (same shape as arrival-confirm-reminder).
  const notifyUser = async (
    userId: string,
    title: string,
    message: string,
    link: string,
    type: string,
    // The SUBJECT (Q139): the Q137 seed boundary reads it, so a seed job never
    // notifies a real account.
    jobId: string,
  ) => {
    // .select("id"): a null `error` is not a write. Without the row count back
    // there is no way to tell a landed insert from a silent no-op.
    const { data, error } = await supabase
      .from("notifications")
      .insert({ user_id: userId, job_id: jobId, title, message, type, link })
      .select("id");
    if (error) throw error;
    if ((data?.length ?? 0) === 0) {
      // Dropped BY DESIGN by the seed boundary: not a defect, and no email.
      if ((await seedBoundaryDropsRow(supabase, { user_id: userId, job_id: jobId, link })) === true) return;
      // Dropped BY DESIGN by the member's Job reminders switch (20261030031059):
      // not a defect, and no email.
      const { data: switchedOff, error: switchErr } = await supabase.rpc("job_reminder_switched_off", {
        p_user_id: userId, p_type: type, p_title: title, p_message: message,
      });
      if (!switchErr && switchedOff === true) return;
      throw new Error(`notification insert matched 0 rows for ${userId}${switchErr ? ` (switch check: ${switchErr.message})` : ""}`);
    }
    try {
      const res = await fetchFunction(`${supabaseUrl}/functions/v1/send-notification-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceRoleKey}` },
        body: JSON.stringify({ user_id: userId, title, message, type, link, job_id: jobId }),
      }, { deadlineAt: invocationDeadline(startedAt) });
      if (!res.ok) {
        defects.record(
          `email ${userId}: HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 160)}`,
        );
      } else {
        // Q1917: send-notification-email answers 200 with success:false when the queue AND the direct send both
        // failed, so the status alone does not mean it went out. skipped:true (opted out, seed boundary) is fine.
        const sent = await res.json().catch(() => null) as { success?: boolean; reason?: string; error?: string } | null;
        if (sent?.success === false) {
          defects.record(`email ${userId}: not sent (${sent.reason ?? sent.error ?? "no reason"})`);
        }
      }
    } catch (e) {
      defects.record(`email ${userId}: ${(e as Error).message}`);
    }
  };

  /** Claim one stage. true = this run owns it; false = another run took it. */
  const claim = async (jobId: string, stage: "first" | "second" | "escalate"): Promise<boolean> => {
    const stamp = now.toISOString();
    if (stage === "first") {
      const { data, error } = await supabase
        .from("job_completion_nudges")
        .upsert({ job_id: jobId, first_sent_at: stamp }, { onConflict: "job_id", ignoreDuplicates: true })
        .select("job_id");
      if (error) throw error;
      return (data?.length ?? 0) > 0;
    }
    const col = stage === "second" ? "second_sent_at" : "escalated_at";
    const { data, error } = await supabase
      .from("job_completion_nudges")
      .update({ [col]: stamp })
      .eq("job_id", jobId)
      .is(col, null)
      .select("job_id");
    if (error) throw error;
    return (data?.length ?? 0) > 0;
  };

  try {
    // DB-side prefilter only — coarse and generous. The exact "is the scheduled
    // work over?" comparison needs start_time + estimated_hours resolved in
    // America/Chicago, which PostgREST cannot express, so it happens below
    // against the same `stalledCompletionStage` the app's card reads.
    const today = louisianaToday(now);

    const scan = await scanAll<StalledJob>("in_progress with no completion stamp", (countOpt) =>
      supabase
        .from("jobs")
        .select(
          "id, title, status, customer_id, helper_id, date_needed, start_time, estimated_hours, helper_completed_at, poster_completed_at, is_group_job, is_seed",
          countOpt,
        )
        .order("id", { ascending: true })
        .eq("status", "in_progress")
        .eq("payment_status", "escrow")
        // No `is_seed` clause, on purpose — see the header. Seed jobs are
        // nudged and escalated exactly like real ones.
        .is("helper_completed_at", null)
        .is("poster_completed_at", null)
        .lte("date_needed", today)
        .not("customer_id", "is", null)
        // JWO-04: a crew has no jobs.helper_id (its Helprs are the roster below), so asking for one skipped every crew.
        .or("helper_id.not.is.null,is_group_job.is.true"),
    );
    if (scan.error) return cronError("stalled-completion-reminder", scan.error.message, corsHeaders);
    const short = scanDefect("in_progress with no completion stamp", scan);
    if (short) defects.record(short);

    const ids = scan.rows.map((j) => j.id);
    const ledgers = new Map<string, NudgeLedger>();
    if (ids.length > 0) {
      const { data, error } = await supabase
        .from("job_completion_nudges")
        .select("job_id, first_sent_at, second_sent_at, escalated_at")
        .in("job_id", ids);
      if (error) throw error;
      for (const r of data ?? []) ledgers.set(r.job_id, r);
    }

    // JWO-04: who on each crew still owes a Done. Someone who never said yes to their spot, or whose part is done, is
    // not asked. A failed read throws: telling only the poster would hide the crew's half.
    const crewOwing = new Map<string, string[]>();
    const crewIds = scan.rows.filter((j) => j.is_group_job === true).map((j) => j.id);
    if (crewIds.length > 0) {
      const { data, error } = await supabase
        .from("group_job_helpers")
        .select("job_id, helper_id, helper_confirmed_at, helper_completed_at")
        .in("job_id", crewIds);
      if (error) throw error;
      for (const m of data ?? []) {
        if (!m.helper_id || !m.helper_confirmed_at || m.helper_completed_at) continue;
        crewOwing.set(m.job_id, [...(crewOwing.get(m.job_id) ?? []), m.helper_id]);
      }
    }

    // Continue another day (owner 2026-11-01): a job set to finish on a later day is not stalled; it is neither
    // nudged nor sent to the admin queue while that day is active. Fails closed: an unread check holds every job.
    // Owner 11-08 (audit F1): the hold ends at the day's start + a grace (_shared/continueDay.ts). A LAPSED day takes
    // the job's place in the ladder, so every stage is measured from the day the work moved to, not day 1.
    const continuing = await loadContinuingJobs(supabase, ids, now);
    if (!continuing.ok) defects.record(`continue day read: ${continuing.message}`);

    const counts = { first: 0, second: 0, escalate: 0, errors: 0 };
    await forEachBounded(scan.rows, SWEEP_CONCURRENCY, async (job) => {
      if (heldByContinueDay(continuing, job.id)) return;
      const moved = lapsedContinueDay(continuing, job.id);
      const evidence = moved ? { ...job, date_needed: moved.new_date, start_time: moved.new_start_time } : job;
      const stage = stalledCompletionStage(evidence, ledgers.get(job.id) ?? null, now);
      if (!stage) return;
      try {
        if (!(await claim(job.id, stage))) return;
        const postedLink = `/posts?job=${job.id}`;
        const workingLink = `/jobs?job=${job.id}`;
        const crew = job.is_group_job === true;
        const workers = crew ? crewOwing.get(job.id) ?? [] : job.helper_id ? [job.helper_id] : [];

        if (stage === "first" || stage === "second") {
          const second = stage === "second";
          // BOTH sides, every time — the owner's rule is "nudge both". One of
          // them is the only person who can end this, and neither of them knows
          // which until they talk.
          await notifyUser(
            job.customer_id!,
            STALLED_NUDGE_TITLE_POSTED,
            crew ? stalledNudgeBodyPostedCrew(job.title, second) : stalledNudgeBodyPosted(job.title, second),
            postedLink,
            "job_updates",
            job.id,
          );
          for (const worker of workers) await notifyUser(
            worker,
            STALLED_NUDGE_TITLE_WORKING,
            stalledNudgeBodyWorking(job.title, second),
            workingLink,
            "job_updates",
            job.id,
          );
        } else {
          // The ledger row claimed above IS the queue item: escalated_at set,
          // resolved_at null, read by admin_stalled_job_queue(). No
          // admin_audit_log row is written — no admin has acted yet.
          const hours = hoursPastScheduledEnd(evidence, now);
          // Test data never reaches the owner: a seed job alerts no admin and posts no ops alert.
          const ownerFacing = job.is_seed !== true;
          const { data: admins, error: adminsErr } = await supabase
            .from("user_roles")
            .select("user_id")
            .eq("role", "admin");
          if (adminsErr) throw adminsErr;
          for (const a of ownerFacing ? admins ?? [] : []) {
            await notifyUser(
              a.user_id,
              STALLED_ADMIN_TITLE,
              stalledAdminBody(job.title, hours),
              // The Stuck Jobs queue (`?view=stalled` in Admin.tsx's VIEW_LABELS
              // / adminNavGroups) is the screen built for exactly this row —
              // `admin_stalled_job_queue()` is what it renders, and "Mark
              // Reviewed" is the action this alert is asking for. It used to
              // be `/admin?job=<id>`, which Admin.tsx never reads (it reads
              // `?view=` only), so the alert landed on the dashboard home.
              // The `&job=` names the SUBJECT (2026-09-23, Q2): the admin
              // Slack mirror keys its once-a-day dedupe on title + link, so
              // without it every stalled job that day was ONE post (a real
              // job's page could be swallowed by a seed job's), and the
              // mirror could not tell a seed job's alert from a real one.
              `/admin?view=stalled&job=${job.id}`,
              "admin_alert",
              job.id,
            );
          }
          await notifyUser(
            job.customer_id!,
            STALLED_ESCALATED_TITLE,
            stalledEscalatedBody(job.title),
            postedLink,
            "job_updates",
            job.id,
          );
          for (const worker of workers) await notifyUser(
            worker,
            STALLED_ESCALATED_TITLE,
            stalledEscalatedBody(job.title),
            workingLink,
            "job_updates",
            job.id,
          );
          if (ownerFacing) await postSlackOpsAlert({
            kind: "custom",
            severity: "warning",
            title: "Job stalled with escrow held",
            message: `Job ${job.id} — in_progress, ${Math.round(hours)}h past its scheduled end, neither completion stamp set. Escrow still held. Needs a human decision; nothing moves automatically.`,
            fields: { job_id: job.id },
            oncePerDayKey: `stalled-completion-escalation:${job.id}`,
            // Defence in depth: ownerFacing already keeps seed jobs out of this call.
            seed: job.is_seed === true,
          });
        }
        counts[stage] += 1;
      } catch (e) {
        counts.errors += 1;
        defects.record(`${stage} ${job.id}: ${(e as Error).message ?? String(e)}`);
      }
    });

    return cronResult(
      "stalled-completion-reminder",
      {
        processed: scan.rows.length,
        sent: counts.first + counts.second + counts.escalate,
        ...counts,
      },
      { count: defects.count, reasons: defects.reasons },
      corsHeaders,
    );
  } catch (e) {
    return cronError("stalled-completion-reminder", caughtMessage(e), corsHeaders);
  }
});
