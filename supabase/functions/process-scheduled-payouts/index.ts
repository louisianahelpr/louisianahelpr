import { isTestObjectUnderLiveKey, logTestObjectUnderLiveKey } from "../_shared/stripeAccountUsable.ts";
import { serve } from "../_shared/buildStamp.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { boundedFetch } from "../_shared/boundedFetch.ts";
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";
import { corsHeadersFull as corsHeaders } from "../_shared/cors.ts";
import { readHelperFeePercentStrict, jobHelprCommissionDollars, DEFAULT_TIER_FEE_PERCENT } from "../_shared/helperFees.ts";
import { flatFeePercentOf, isFlatFeeJob, isGiveawayFixedPayJob } from "../_shared/helprFlatFee.ts";
import { isPosterFeeJob } from "../_shared/posterJobFee.ts";
import { actualOrEstimatedFeeCents, actualStripeFeeCents, netUrgentFeeDollars, stripeProcessingCostCents } from "../_shared/stripeFees.ts";
import { automaticTaxCentsFor, crewFeeShareReturnCents, jobSiteTaxableCents, taxOnKeptCents } from "../_shared/refundAmount.ts";
import { loadAdminIds } from "../_shared/adminIds.ts";
import { formatExactDollars, formatPayoutDollars, isDefiniteStripeRefusal, payoutWithheldMetadata, roundPayoutDownCents } from "../_shared/money.ts";
import { helprFaultFeeCapCents, helprFaultFeeDeductedClause, releaseClaimAndRestoreFaultFee, restoreHelprFaultFee, resumedClaimHelprFaultFee, stampClaimHelprFaultFee, takeHelprFaultFee } from "../_shared/helprFaultFee.ts";
import { cronError, cronResult, defectTracker } from "../_shared/cron-result.ts";
import { checkUnrecordedTransfers, claimPayout, classifyLedger, failClaim, settleClaim, type LedgerRow } from "../_shared/payoutClaim.ts";
// The post-transfer flip and its transient-only retry are SHARED with
// release-payout — see _shared/releaseFlip.ts for TC-008, the stranded payout
// that made a retry non-optional.
import { flipJobToReleased, type FlipResult } from "../_shared/releaseFlip.ts";
import { jobSiteTaxOnIntent, resolveCapturedEscrow } from "../_shared/capturedEscrow.ts";
import { checkUnsettledDispute } from "../_shared/unsettledDispute.ts";
import { stampDisputePayout } from "../_shared/disputePayoutStamp.ts";
import { insertNotifications } from "../_shared/insertNotifications.ts";
import { PAY_DELAY_SENDING_STATUSES, payDelayWhyForGate, tellHelprPayIsDelayed } from "../_shared/payDelayNotice.ts";
import { allocateCents, CREW_COMPLETES_WHEN_HIRED_DONE } from "../_shared/crewShares.ts";
import { checkIdentityHold, checkJobPayoutHold, checkPayoutHold, isPayoutHeldRefusal, PAYOUT_HELD_CODE } from "../_shared/payoutHold.ts";
import { redriveHeldClawbackRepays } from "../_shared/chargebackClawback.ts";
import { redriveHeldTips } from "../_shared/heldTipRepay.ts";
import { redriveInstantFeeReturns } from "../_shared/instantPayoutFeeReturn.ts";
import { sweepBankTransfers } from "../_shared/bankTransferSweep.ts";
import { payCrewBlockFees } from "../_shared/crewBlockFees.ts";
import { readCrewBlockFees, crewBlockFeeCents } from "../_shared/crewBlockFeeRead.ts";
import { refundNoticeProblem, sendRefundNotice } from "../_shared/refundNotice.ts";
import { createStripeModeResolver, StripeModeRefused, type StripeMode } from "../_shared/stripeMode.ts";
import type { LivePayoutGate } from "../_shared/livePayoutGate.ts";
import { holdUnlessPayable } from "../_shared/livePayoutHold.ts";

/** The notice a payee with no payout account gets while their payout waits (sent at most once a day per job). */
const PAYOUT_ACCOUNT_REQUIRED_TITLE = "Payout account required";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  /** FTU-0547: notices this run's release flip made (trg notify_on_payment_escrowed) are newer than this. */
  const runStartedIso = new Date(Date.now() - 1000).toISOString();

  // Defects are things that BROKE (a read rejected, a write refused, a transfer
  // that threw) — never business outcomes like "this helper has no Connect
  // account", which are permanent facts that would page forever. See
  // _shared/cron-result.ts.
  const defects = defectTracker();

  try {
    // Fail loud on missing config — previously masked by `?? ""` / `|| ""`
    // fallbacks below, which let the Stripe SDK constructor throw a generic
    // error outside the try block, producing a text/plain "Internal Server
    // Error" with no diagnostic context.
    const cronSecret = Deno.env.get("CRON_SECRET");
    const serviceRoleKey = Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const stripeSecretKey = Deno.env.get("STRIPE_SECRET_KEY");
    const missing: string[] = [];
    if (!supabaseUrl) missing.push("SUPABASE_URL");
    if (!stripeSecretKey) missing.push("STRIPE_SECRET_KEY");
    if (!serviceRoleKey) missing.push("SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY");
    // The `||` tail is logically redundant with `missing.length` — it is spelled
    // out so the compiler can narrow the three consts to `string` below. Without
    // it `createClient(supabaseUrl, serviceRoleKey)` and `new Stripe(key)` are
    // called with `string | undefined` as far as the types are concerned, which
    // is exactly the shape that hides a real missing-config crash.
    if (missing.length || !supabaseUrl || !stripeSecretKey || !serviceRoleKey) {
      throw new Error(`Missing required env vars: ${missing.join(", ")}`);
    }

    // Verify cron secret
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || ((!cronSecret || authHeader !== `Bearer ${cronSecret}`) && authHeader !== `Bearer ${serviceRoleKey}`)) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, { global: { fetch: boundedFetch() } });

    // Stripe mode (owner 2026-10-12): each payout runs on the key of its job's
    // own mode (test accounts on the test key); a job mixing test and real
    // accounts is skipped as a defect. The held-money re-drives at the end
    // pick each row's client from its job too (Q1753); `stripe` (live) is
    // only their fallback type, never used for a row.
    const stripes = createStripeModeResolver(supabaseAdmin, (key) => new Stripe(key, { apiVersion: "2025-08-27.basil" }));
    const stripe = stripes.clientFor("live");
    // Q1753: a re-drive row moves money ALREADY taken on its job out to its
    // Helpr, so the job decides the key (a test account's held tip or won
    // chargeback re-pay runs on the TEST key). A mixed job refuses; the
    // re-drive counts that as a defect and the row waits.
    // Q1908: a row that recorded where its money sits (stripe_mode, from the
    // Stripe object's livemode) runs on that mode, still checked against its
    // payees; an older row (NULL) falls back to the job's mode.
    const redriveStripeFor = async (jobId: string | null, payees: string[], storedMode?: StripeMode | null) =>
      storedMode
        ? (await stripes.clientForStoredMode(storedMode, payees)).stripe
        : (await stripes.clientForJob(jobId, "payout", payees)).stripe;

    const now = new Date().toISOString();

    // Seed fixtures are settled by harnesses and replay scripts, never by the
    // real money paths, so they fail here forever and legitimately. Excluding
    // them is the precedent money-reconciliation:249 already set
    // (`if (!includeSeed) jobQuery = jobQuery.eq("is_seed", false)`), and it is
    // not cosmetic: one unpayable fixture drove auto-release-payment to HTTP
    // 500 on 83 of its last 257 runs, every 30 minutes for two days, saturating
    // the money alarm until a genuine payout failure would have landed in a
    // channel everyone had learned to ignore. `?include_seed=1` restores the
    // old behaviour for a manual run against fixtures.
    const includeSeed = new URL(req.url).searchParams.get("include_seed") === "1";
    const JOB_COLUMNS = "id, title, helper_id, customer_id, budget, platform_fee_amount, helper_fee_percent, helper_fee_flat_cents, urgent_fee, stripe_session_id, stripe_payment_intent_id, status, payment_status, is_group_job, helpers_needed, sales_tax_rate, sales_tax_amount, customer_fee_amount, poster_fee_flat_cents, is_seed, payout_scheduled_at";
    let jobQuery = supabaseAdmin
      .from("jobs")
      .select(JOB_COLUMNS)
      .eq("status", "completed")
      .eq("payment_status", "payout_pending")
      // Never pay out a job under dispute. A CREW whose dispute CLOSED
      // (resolved / auto_resolved) is payable (docs/OPEN.md Q396(c)):
      // disputed_at is never cleared (it is the "was disputed once" record),
      // and this fan-out is the ONLY path that pays a crew, so a withdrawn or
      // auto-resolved crew dispute left every member unpaid forever. A decided
      // dispute whose split has not run is still refused per job below
      // (checkUnsettledDispute), as is a live settlement claim.
      //
      // A SINGLE-Helpr job keeps `disputed_at IS NULL` here, unchanged: its
      // closed disputes are release-payout's, and the one that strands (an
      // auto-resolved dispute closed with no cents while RELEASE_PAYOUT_AUTO is
      // off) is watched by sweep_disputes_closed_without_payment, whose premise
      // is exactly this exclusion (disputeClosedWithoutPaymentIsWatched.test.ts).
      // Widening it to singles would auto-pay that watched state: a decision
      // for the lead, not a side effect of Q396(c).
      .or("disputed_at.is.null,and(is_group_job.is.true,dispute_status.in.(resolved,auto_resolved))")
      .lte("payout_scheduled_at", now);
    if (!includeSeed) jobQuery = jobQuery.eq("is_seed", false);
    const { data: jobs, error } = await jobQuery;

    if (error) throw error;

    // ── Early crew-member payouts (JOBS-3, owner 2026-10-31 ~9:35 PM) ────────
    // "Crew members are paid individually once the poster confirms they
    // worked; the others are never held up." The poster confirms ONE member
    // (rpc_poster_approve_member, 20261101044659) and that member is due
    // crew_member_payout_delay() (3 days, as escrowTiming's standard pay)
    // later, before the rest of the crew is done or the job is approved.
    // crew_members_due_early_payout() lists those (job, member) pairs: not
    // disputed, no refund on the job, money held, no live transfer for the
    // member. They run through the SAME per-member checks, hard cap, ledger
    // claim and transfer as every payout, flagged `early`, and an early
    // target NEVER refunds unfilled shares, closes a crew decision or flips
    // the job to released: the job is not finished. When the crew later
    // completes and is approved, the normal pass finds the early member's
    // live ledger row (Step 4), pays only the rest, and settles once.
    // A job already in this run's normal pass is left to it (it pays every
    // member). An unreadable list is a defect and this run pays nobody
    // early; a list not deployed yet (PGRST202) is no early pass at all.
    const mainJobIds = new Set<string>((jobs ?? []).map((j) => j.id as string));
    const earlyMembersByJob = new Map<string, Set<string>>();
    const { data: dueRows, error: dueErr } = await supabaseAdmin.rpc("crew_members_due_early_payout");
    if (dueErr) {
      if (dueErr.code !== "PGRST202" && dueErr.code !== "42883") {
        console.error("[process-scheduled-payouts] early crew-member due list unreadable; no early payouts this run:", dueErr);
        defects.record(`early crew payout list: ${dueErr.message}`);
      }
    } else {
      for (const r of (dueRows ?? []) as Array<{ job_id: string | null; helper_id: string | null }>) {
        if (!r.job_id || !r.helper_id || mainJobIds.has(r.job_id)) continue;
        const set = earlyMembersByJob.get(r.job_id) ?? new Set<string>();
        set.add(r.helper_id);
        earlyMembersByJob.set(r.job_id, set);
      }
    }
    let earlyJobs: typeof jobs = [];
    if (earlyMembersByJob.size > 0) {
      let earlyQuery = supabaseAdmin
        .from("jobs")
        .select(JOB_COLUMNS)
        .in("id", [...earlyMembersByJob.keys()])
        .eq("is_group_job", true)
        .in("payment_status", ["escrow", "payout_pending"])
        .is("disputed_at", null);
      if (!includeSeed) earlyQuery = earlyQuery.eq("is_seed", false);
      const { data: earlyRows, error: earlyErr } = await earlyQuery;
      if (earlyErr) {
        console.error("[process-scheduled-payouts] early crew-member jobs unreadable; no early payouts this run:", earlyErr);
        defects.record(`early crew payout jobs: ${earlyErr.message}`);
      } else {
        earlyJobs = (earlyRows ?? []) as typeof jobs;
      }
    }
    const payoutJobs = [...(jobs ?? []), ...(earlyJobs ?? [])];

    // ── Seed subjects never page (docs/OPEN.md Q91) ──────────────────────────
    // On an `?include_seed=1` run `jobs` holds fixtures, and every per-job page
    // and defect below used to reach #ops-alerts exactly like a real failure
    // (money-reconciliation had the same bug, Q90). A job is SEED only by its
    // OWN `jobs.is_seed === true` — never by the helper, the roster or any other
    // associated row — and a missing flag is REAL (unknown => page). Seed jobs'
    // alerts carry postSlackOpsAlert `seed` (error_logs + daily digest, never
    // Slack, never the ledger); their defects are reported as `seedDefects` and
    // not counted. ROUTING ONLY: nothing here changes what is paid or skipped.
    // On the default run no seed job is selected, so this set stays empty.
    const seedJobIds = new Set<string>(
      payoutJobs.filter((j) => j.is_seed === true).map((j) => j.id as string),
    );
    const seedDefects: string[] = [];
    /** One live Connect read per payee account per run (_shared/livePayoutGate.ts). */
    const liveGates = new Map<string, Promise<LivePayoutGate>>();
    /** A defect about ONE job: counted, unless that job is a seed fixture. */
    const jobDefect = (jobId: string, reason: string) => {
      if (seedJobIds.has(jobId)) seedDefects.push(reason);
      else defects.record(reason);
    };

    let processed = 0;
    const results: any[] = [];

    // Load onboarding fee setting once. A dropped error here previously
    // defaulted to a hardcoded 200 (¢) — if the real configured fee differs,
    // that silently over/under-charges every payout in the run. On a read
    // failure, skip the deduction entirely (0): under-charging is recoverable
    // (onboarding_fee_paid stays false, so it's collected next run) whereas
    // over-charging on a bad read is not.
    const { data: settingsRow, error: settingsErr } = await supabaseAdmin
      .from("platform_settings")
      .select("onboarding_fee_cents")
      .limit(1)
      .single();
    if (settingsErr || settingsRow?.onboarding_fee_cents == null) {
      console.error("[process-scheduled-payouts] platform_settings read failed — skipping onboarding-fee deduction this run:", settingsErr);
    }
    const onboardingFeeCents = settingsErr ? 0 : (settingsRow?.onboarding_fee_cents ?? 0);

    // ── Fan out group jobs across their roster ──────────────────────────────
    // A group job holds ONE escrow for the whole job and splits it across N
    // helpers at completion (the per-helper math below already divides by
    // helpers_needed). But this loop used to resolve exactly one helper —
    // `jobs.helper_id` — so on a 3-helper job only the lead was ever paid and
    // the other two worked for nothing while their share sat on the platform
    // balance. Flatten to one entry per (job, helper) so each roster member
    // gets their own transfer, ledger row, and idempotency key.
    //
    // Iterating pairs rather than jobs also means every `continue` below still
    // reads as "skip this payout and move on", which gives partial-failure
    // isolation for free: one helper's missing Connect account can't block the
    // rest of the roster from being paid.
    const payoutTargets: { job: typeof jobs[number]; helperId: string; early?: boolean }[] = [];
    // How many helpers this job will ACTUALLY be paid out to, keyed by job id.
    //
    // This is not the same number as `helpers_needed`, and conflating the two
    // strands money and wedges the job. `helpers_needed` is what the poster
    // asked for and what the escrow was split into; the roster is who turned
    // up. `accept_group_application` keeps the job 'open' until the roster is
    // full, but a roster row can still be removed while it is staffing, and a
    // legacy group job may have no roster at all — so an UNDER-FILLED group
    // job can reach 'completed'. When it does:
    //
    //   * every roster member is correctly paid `budget / helpers_needed`,
    //     which is exactly the 1/N share they accepted, and
    //   * the release check below used to require
    //     `distinctPaid >= helpers_needed`, a threshold an under-filled roster
    //     can never reach — so the job sat in `payout_pending` forever, was
    //     re-swept every hour, and the unallocated remainder of the escrow was
    //     never surfaced to anyone.
    //
    // Counting against the roster releases the job once everyone who is owed
    // has been paid, and the alert below makes the leftover escrow visible so
    // it can be refunded to the poster instead of resting on the platform
    // balance in silence.
    const rosterSizeByJob = new Map<string, number>();
    // A crew has no lead (Q407), and each member's share of the budget is
    // FROZEN in cents at hire (group_job_helpers.share_cents / slot_no,
    // 20260925154606, largest remainder so the shares add up to the budget).
    // Paid from the frozen share, never re-derived from budget / helpers_needed
    // (money review HIGH-1 + MEDIUM-3).
    const crewSlotByJob = new Map<string, Map<string, { shareCents: number | null; slotNo: number | null }>>();
    // A crew dispute decided member by member (rpc_decide_crew_dispute,
    // 20260927012240, docs/OPEN.md Q728): each hired member's frozen share is
    // either paid ('pay') or returned to the poster ('refund'). This cron is
    // its executor: it pays only the 'pay' members, refunds every other cent
    // of the budget and urgent fee in ONE refund, and then closes the dispute
    // through mark_crew_dispute_executed.
    // `closed`: the decision was already stamped executed by an earlier run
    // whose release flip then failed (the close runs BEFORE the flip, review
    // M4). Its outcomes still bind this run: a refunded member is never paid.
    const crewDecisionByJob = new Map<string, { disputeId: string; refunded: Set<string>; closed?: boolean }>();
    /** Group jobs settled (refund + flip + dispute close) this run: once each. */
    const crewSettled = new Set<string>();
    /** A PostgREST / Postgres "no such column" error (the columns are not deployed yet). */
    const isMissingColumn = (e: { code?: string; message?: string } | null) =>
      !!e && (e.code === "42703" || e.code === "PGRST204" || /column .* does not exist/i.test(e.message ?? ""));
    for (const job of payoutJobs) {
      // JOBS-3: the members of this job due an EARLY payout, or undefined on
      // the normal pass (the whole roster).
      const earlyMembers = earlyMembersByJob.get(job.id);
      // ── Holds the job row may not show (defense in depth) ────────────────
      //
      // `.is("disputed_at", null)` above is this cron's only dispute guard on
      // the job row, and that marker was clearable by a path that never placed
      // it: charge.dispute.created overwrote dispute_status/disputed_at on any
      // job, and a dismissed inquiry then cleared disputed_at (OPEN.md HIGH,
      // d7a04acb9). Two holds that is not safe for live on their own tables:
      //
      //   1. a DECIDED dispute whose split has not executed. rpc_decide_dispute
      //      sets status='completed' + dispute_status='resolved' before
      //      execute-dispute-split moves a cent, so a full payout here pays the
      //      Helpr over the decided refund (release-payout has refused this
      //      since 2026-09-08 via the same shared check; this cron never did);
      //   2. a REVERSED transfer. The per-helper ledger read below blocks a
      //      reversed row for THIS helper, but then "heals" the job to
      //      released, erasing the clawback; and a row whose helper_id was
      //      NULLed or belongs to another roster member is not seen at all.
      //      Job-wide here; 'reversal_cleared' is an operator's release.
      //
      // Both read per job, before any helper fan-out. Fail closed on a read
      // error (a defect: work was dropped). A found hold is an outcome, not a
      // defect, but it is a broken invariant (payout_pending with no marker),
      // so it pages once a day per job.
      const settlement = await checkUnsettledDispute(supabaseAdmin, job.id, { crewFanout: job.is_group_job === true });
      if (settlement.blocked) {
        if (settlement.readError) {
          console.error(`[process-scheduled-payouts] dispute settlement check failed for job ${job.id}: ${settlement.readError}`);
          results.push({ job_id: job.id, status: "dispute_check_error", error: settlement.readError });
          jobDefect(job.id, `dispute settlement check ${job.id}: ${settlement.readError}`);
          continue;
        }
        if (settlement.testClosed) {
          // Q1910: an admin closed this job's dispute as a test after the select above. The close cancelled
          // its payment; nothing is paid and nothing pages.
          console.log(`[process-scheduled-payouts] job ${job.id} skipped: dispute ${settlement.testClosed.id} closed as a test`);
          results.push({ job_id: job.id, status: "dispute_closed_as_test", dispute_id: settlement.testClosed.id });
          continue;
        }
        console.error(
          `[process-scheduled-payouts] job ${job.id} refused: dispute ${settlement.dispute?.id} is decided but execution_status=${settlement.dispute?.execution_status}`,
        );
        results.push({ job_id: job.id, status: "unsettled_dispute_hold", dispute_id: settlement.dispute?.id });
        await postSlackOpsAlert({
          kind: "money_at_risk",
          seed: seedJobIds.has(job.id),
          severity: "critical",
          title: "Scheduled payout refused — decided dispute not executed",
          message:
            "A job reached the payout cron as payout_pending with no dispute marker, but its dispute is decided and the split has not run. No transfer was sent. Run the dispute split (not a full payout) and find what cleared the job's dispute marker.",
          fields: {
            "Job ID": job.id,
            "Dispute ID": settlement.dispute?.id ?? "—",
            "Execution status": settlement.dispute?.execution_status ?? "null",
          },
          // `?view=` is the ONLY query param /admin routes on (src/pages/admin/Admin.tsx
          // resolves `searchParams.get("view")` against VIEW_LABELS). This link
          // read `?tab=<name>` for as long as it has existed, which Admin.tsx
          // never looked at — every one of these alerts opened the dashboard home.
          link: "https://www.louisianahelpr.com/admin?view=disputes",
          oncePerDayKey: `scheduled-payout-unsettled-dispute:${job.id}`,
        });
        continue;
      }
      const { data: reversedRows, error: reversedErr } = await supabaseAdmin
        .from("payout_transfers")
        .select("id, status, stripe_transfer_id, helper_id")
        .eq("job_id", job.id)
        .eq("status", "reversed")
        .limit(1);
      if (reversedErr) {
        console.error(`[process-scheduled-payouts] reversed-transfer check failed for job ${job.id}:`, reversedErr);
        results.push({ job_id: job.id, status: "reversal_check_error", error: reversedErr.message });
        jobDefect(job.id, `reversed-transfer check ${job.id}: ${reversedErr.message}`);
        continue;
      }
      const reversed = (reversedRows ?? []).find((r) => r.status === "reversed");
      if (reversed) {
        console.error(
          `[process-scheduled-payouts] job ${job.id} refused: transfer ${reversed.stripe_transfer_id ?? reversed.id} was reversed and not cleared`,
        );
        results.push({ job_id: job.id, status: "reversed_transfer_hold", transfer_id: reversed.stripe_transfer_id });
        await postSlackOpsAlert({
          kind: "money_at_risk",
          seed: seedJobIds.has(job.id),
          severity: "critical",
          title: "Scheduled payout refused — a transfer on this job was reversed",
          message:
            "A job reached the payout cron as payout_pending with no dispute marker, but a payout on it was reversed and no operator has cleared it (payout_transfers.status='reversal_cleared'). No transfer was sent. Reconcile by hand and find what cleared the job's reversal hold.",
          fields: {
            "Job ID": job.id,
            "Reversed transfer": reversed.stripe_transfer_id ?? reversed.id,
          },
          link: "https://www.louisianahelpr.com/admin?view=payouts",
          oncePerDayKey: `scheduled-payout-reversed-transfer:${job.id}`,
        });
        continue;
      }

      if (job.is_group_job) {
        let { data: roster, error: rosterErr } = await supabaseAdmin
          .from("group_job_helpers")
          .select("helper_id, share_cents, slot_no")
          .eq("job_id", job.id);
        // DEPLOY ORDER (money review MEDIUM-5): this function can ship before
        // 20260925154606 adds the frozen-share columns. A roster from before
        // it has no frozen shares anyway, so read it the old way and pay the
        // old even split (shareCents / slotNo null below) rather than failing.
        if (rosterErr && isMissingColumn(rosterErr)) {
          ({ data: roster, error: rosterErr } = await supabaseAdmin
            .from("group_job_helpers")
            .select("helper_id")
            .eq("job_id", job.id) as unknown as { data: typeof roster; error: typeof rosterErr });
        }
        if (rosterErr) {
          // Fail closed for this job only: paying just the lead helper off a
          // partial view of the roster is exactly the bug being fixed.
          console.error(`[process-scheduled-payouts] roster read failed for group job ${job.id}:`, rosterErr);
          results.push({ job_id: job.id, status: "roster_read_error", error: rosterErr.message });
          jobDefect(job.id, `roster read ${job.id}: ${rosterErr.message}`);
          continue;
        }
        const rosterIds = (roster ?? []).map((r) => r.helper_id).filter(Boolean);
        // The crew decision, if any. Fail CLOSED on either read: paying a
        // member the decision refunded is a double spend against the refund.
        const { data: crewDispute, error: crewDisputeErr } = await supabaseAdmin
          .from("disputes")
          .select("id")
          .eq("job_id", job.id)
          .eq("status", "decided")
          .eq("execution_status", "crew_fanout")
          .limit(2);
        if (crewDisputeErr && !isMissingColumn(crewDisputeErr)) {
          console.error(`[process-scheduled-payouts] crew decision read failed for group job ${job.id}:`, crewDisputeErr);
          results.push({ job_id: job.id, status: "crew_decision_read_error", error: crewDisputeErr.message });
          jobDefect(job.id, `crew decision read ${job.id}: ${crewDisputeErr.message}`);
          continue;
        }
        if ((crewDispute ?? []).length > 1) {
          // One open dispute per job (disputes_one_open_per_job_idx) and a
          // supersede retires the old decision, so two live crew decisions is
          // a broken invariant: a person decides which one stands.
          results.push({ job_id: job.id, status: "crew_decision_ambiguous", skipped: true });
          jobDefect(job.id, `crew decision ${job.id}: ${(crewDispute ?? []).length} live crew decisions`);
          continue;
        }
        // No live decision: an earlier run may have CLOSED one (close before
        // flip, review M4) and then failed the flip. Its member outcomes still
        // bind; without them this run would pay a refunded member in full.
        let closedCrewDecision = false;
        let crewDecisionRows = (crewDispute ?? []) as Array<{ id: string }>;
        if (!crewDisputeErr && crewDecisionRows.length === 0) {
          const { data: closedRows, error: closedErr } = await supabaseAdmin
            .from("disputes")
            .select("id, executed_at")
            .eq("job_id", job.id)
            .eq("status", "decided")
            .eq("execution_status", "executed")
            .order("decided_at", { ascending: false })
            .limit(1);
          if (closedErr && !isMissingColumn(closedErr)) {
            console.error(`[process-scheduled-payouts] closed crew decision read failed for group job ${job.id}:`, closedErr);
            results.push({ job_id: job.id, status: "crew_decision_read_error", error: closedErr.message });
            jobDefect(job.id, `closed crew decision read ${job.id}: ${closedErr.message}`);
            continue;
          }
          if ((closedRows ?? []).length === 1) {
            const { data: closedOutcomes, error: closedOutErr } = await supabaseAdmin
              .from("crew_dispute_member_outcomes")
              .select("dispute_id")
              .eq("dispute_id", (closedRows as Array<{ id: string }>)[0].id)
              .limit(1);
            if (closedOutErr) {
              results.push({ job_id: job.id, status: "crew_decision_read_error", error: closedOutErr.message });
              jobDefect(job.id, `closed crew decision outcomes ${job.id}: ${closedOutErr.message}`);
              continue;
            }
            // Only a CREW decision has member outcomes; any other executed
            // dispute on the job is not this cron's to honour here.
            if ((closedOutcomes ?? []).length > 0) {
              crewDecisionRows = closedRows as Array<{ id: string }>;
              closedCrewDecision = true;
            }
          }
        }
        if (crewDecisionRows.length === 1) {
          const disputeId = crewDecisionRows[0].id;
          const { data: outcomes, error: outcomesErr } = await supabaseAdmin
            .from("crew_dispute_member_outcomes")
            .select("helper_id, member_outcome")
            .eq("dispute_id", disputeId);
          if (outcomesErr || !outcomes || outcomes.length === 0) {
            const why = outcomesErr?.message ?? "no member outcomes recorded";
            console.error(`[process-scheduled-payouts] crew decision ${disputeId} on job ${job.id} unreadable: ${why}`);
            results.push({ job_id: job.id, status: "crew_decision_read_error", error: why });
            jobDefect(job.id, `crew decision outcomes ${job.id}: ${why}`);
            continue;
          }
          crewDecisionByJob.set(job.id, {
            disputeId,
            closed: closedCrewDecision,
            refunded: new Set(
              (outcomes as Array<{ helper_id: string | null; member_outcome: string }>)
                .filter((o) => o.member_outcome === "refund" && !!o.helper_id)
                .map((o) => o.helper_id as string),
            ),
          });
        }
        crewSlotByJob.set(
          job.id,
          new Map(
            (roster ?? [])
              .filter((r) => !!r.helper_id)
              .map((r) => [r.helper_id as string, { shareCents: r.share_cents ?? null, slotNo: r.slot_no ?? null }]),
          ),
        );
        if (earlyMembers && rosterIds.length === 0) {
          // The approved member left the roster after the due list was read.
          results.push({ job_id: job.id, status: "early_member_not_on_roster", skipped: true });
          continue;
        }
        if (rosterIds.length === 0) {
          // Roster empty but the job completed — fall back to the lead helper
          // so a legacy group job (created before the roster existed) still
          // pays someone rather than silently paying nobody.
          if (job.helper_id) {
            payoutTargets.push({ job, helperId: job.helper_id });
            rosterSizeByJob.set(job.id, 1);
          } else {
            // Empty roster AND no lead helper. `jobs.helper_id` is nullable and
            // is actively NULLed by the account-deletion purge (migration
            // 20260901033011 re-points the FK to ON DELETE SET NULL), so this
            // is reachable, not defensive. Refuse to pay — there is nobody to
            // pay — but SAY SO: this used to be a bare `continue`, which left
            // the job in payout_pending forever with no log, no `results`
            // entry, and therefore invisible to sweep_silent_cron_failures.
            console.error(
              `[process-scheduled-payouts] group job ${job.id} has an empty roster AND no lead helper_id (helper account deleted?) — nobody can be paid; escrow is held.`,
            );
            results.push({ job_id: job.id, status: "no_payable_helper", skipped: true });
          }
          continue;
        }
        const distinctRoster = new Set(rosterIds);
        rosterSizeByJob.set(job.id, distinctRoster.size);
        // An early pass pays one approved member of a crew still under way:
        // under-filling is the normal pass's question, asked once at the end.
        if (!earlyMembers && distinctRoster.size < (job.helpers_needed ?? 1)) {
          // Under crew_completes_when_hired_done (Q407, money review MEDIUM-4)
          // the unfilled slots' shares go back to the poster automatically
          // (refundUnfilledCrewShares below; it pages itself on failure), so
          // there is nothing for a human to decide. Only when that cannot run
          // — the rule is off, or a member predates the frozen shares — does
          // the remainder stay on the platform balance, and then it pages as
          // it always did.
          const slots = crewSlotByJob.get(job.id);
          const autoRefunds =
            CREW_COMPLETES_WHEN_HIRED_DONE &&
            !!slots && [...slots.values()].every((m) => m.shareCents != null && m.slotNo != null);
          if (autoRefunds) {
            console.log(
              `[process-scheduled-payouts] group job ${job.id} is under-filled: ${distinctRoster.size} of ${job.helpers_needed} slots. Paying the crew; the unfilled shares are refunded to the poster.`,
            );
          } else {
            // Page, but do NOT skip. Everyone on the roster still gets the share
            // they agreed to; what needs a human is the slice of escrow that
            // belongs to a slot nobody filled, which no automatic path can
            // decide the destination of (refund to the poster vs. redistribute
            // is a product/contract call, not a cron's).
            console.error(
              `[process-scheduled-payouts] group job ${job.id} is under-filled: ${distinctRoster.size} of ${job.helpers_needed} slots. Paying the roster; the remaining share is unallocated.`,
            );
            await postSlackOpsAlert({
              kind: "payout_failed",
              seed: seedJobIds.has(job.id),
              severity: "warning",
              title: "Under-filled group job paid out — escrow remainder unallocated",
              message:
                "A group job completed with fewer helpers on its roster than it was funded for. Every roster member is being paid their agreed share, but the unfilled slot's share stays on the platform balance and needs a decision (refund the poster, or redistribute).",
              fields: {
                "Job ID": job.id,
                "Roster size": String(distinctRoster.size),
                "Helpers needed": String(job.helpers_needed ?? 1),
                "Unallocated share":
                  `${(job.helpers_needed ?? 1) - distinctRoster.size}/${job.helpers_needed ?? 1} of $${Number(job.budget ?? 0).toFixed(2)}`,
              },
              link: "https://www.louisianahelpr.com/admin?view=payouts",
            });
          }
        }
        const refundedByDecision = crewDecisionByJob.get(job.id)?.refunded ?? new Set<string>();
        let crewTargets = 0;
        for (const helperId of distinctRoster) {
          // A member the crew decision refunded is not paid: their frozen share
          // goes back to the poster in refundUnfilledCrewShares.
          if (refundedByDecision.has(helperId)) continue;
          // Early pass: only the members the poster approved and who are due.
          if (earlyMembers && !earlyMembers.has(helperId)) continue;
          payoutTargets.push({ job, helperId, early: !!earlyMembers });
          crewTargets++;
        }
        if (earlyMembers && crewTargets === 0) {
          results.push({ job_id: job.id, status: "early_member_not_on_roster", skipped: true });
        } else if (crewTargets === 0) {
          // rpc_decide_crew_dispute refuses refunding every member (that is a
          // full refund, which moves no transfer), so this is a broken invariant.
          results.push({ job_id: job.id, status: "crew_decision_pays_nobody", skipped: true });
          jobDefect(job.id, `crew decision on ${job.id} pays no member: settle it with a full refund`);
        }
      } else if (job.helper_id) {
        payoutTargets.push({ job, helperId: job.helper_id });
      } else {
        // Same reachable NULL, same rule: refuse rather than guess a recipient.
        // Also previously a silent fall-through with no `results` entry.
        console.error(
          `[process-scheduled-payouts] job ${job.id} is payout_pending with a NULL helper_id (helper account deleted?) — refusing to pay; escrow is held.`,
        );
        results.push({ job_id: job.id, status: "no_payable_helper", skipped: true });
      }
    }

    /**
     * Once every PAID member of a crew is paid, return the rest of the escrow's
     * budget and urgent fee to the poster, ONCE: the slots nobody filled (under
     * crew_completes_when_hired_done) and, on a crew dispute decided member by
     * member, the frozen share of every member the decision refunded. Both are
     * "the budget minus what the paid members' frozen shares add up to", so
     * they are one refund. Returns false when the job must not be released
     * yet (the next run retries); `manual` when a person has to return it.
     */
    const refundUnfilledCrewShares = async (a: {
      job: typeof jobs[number];
      paymentIntentId: string | null | undefined;
      isPifFunded: boolean;
      giftAppliedCents: number;
      capturedCents: number;
      /** Stripe's real fee on the charge, when it was read; else the card-rate estimate. */
      stripeFeeCents?: number | null;
      /** Q1827: stripeFeeCents is Stripe's ACTUAL fee (read off the balance transaction), not the estimate. */
      stripeFeeActual?: boolean;
      /** Q2717: jobSiteTaxableCents of the charge, else null. */
      jobTaxableCents?: number | null;
      /** The main loop found this gift job's card leg in Stripe TEST mode (Q891). */
      cardLegTestMode: boolean;
      paidCents: number;
      /** Q1390: block fees paid to members out of their closed spots' shares. */
      blockFeeCents: number;
      /** The client of this job's Stripe mode (owner 2026-10-12). */
      stripe: Stripe;
    }): Promise<{ ok: boolean; refundId?: string | null; refundCents?: number; manual?: boolean }> => {
      const { job, stripe } = a;
      const slots = crewSlotByJob.get(job.id);
      const decision = crewDecisionByJob.get(job.id);
      const needed = Math.max(1, Number(job.helpers_needed ?? 1));
      if (!slots) return { ok: !decision };
      if (!decision && (!CREW_COMPLETES_WHEN_HIRED_DONE || slots.size >= needed)) return { ok: true, refundCents: 0 };
      const paying = [...slots.entries()].filter(([helperId]) => !decision?.refunded.has(helperId)).map(([, m]) => m);
      if ([...slots.values()].some((m) => m.shareCents == null || m.slotNo == null)) {
        // A crew from before the slots existed: the old unallocated-share page
        // above already told a human; nothing automatic can price the rest.
        // (A crew decision is never recorded on one: rpc_decide_crew_dispute
        // refuses a member with no frozen share.)
        return { ok: !decision, manual: true };
      }
      const budgetCents = Math.round(Number(job.budget ?? 0) * 100);
      const urgentCents = Math.round(Number(job.urgent_fee ?? 0) * 100);
      const paidBudget = paying.reduce((sum, m) => sum + (m.shareCents as number), 0);
      const paidUrgent = paying.reduce((sum, m) => sum + allocateCents(urgentCents, needed, m.slotNo as number), 0);
      const unpaidBudgetCents = Math.max(0, budgetCents - paidBudget);
      // Q1390: a block fee comes out of its closed spot's share (it is the
      // member's, paid now or by void-cancelled-payments' block-fee sweep),
      // so that much of the budget is not owed back to the poster.
      const blockFeeCents = Math.min(a.blockFeeCents, unpaidBudgetCents);
      const unfilledCents = unpaidBudgetCents - blockFeeCents + Math.max(0, urgentCents - paidUrgent);
      // ── The rest of the charge goes back PRO-RATA (owner, MQ31(C), 2026-09-27) ──
      // The poster's service fee and sales tax come back in proportion to the
      // unpaid share of the BUDGET (the fee is a % of the budget and only the
      // budget line is taxed). Since Q362 customer_fee_amount also holds the
      // urgent bonus's card fee; it is pro-rated the same way, by the budget
      // share, which can differ from the bonus's slot share by a few cents
      // (refunded plus kept is still the charge, to the cent). The one-time
      // onboarding fee is a per-account charge, not this job's, and is kept.
      // Since 2026-10-14 the card fee Stripe keeps is never part of the fee
      // returned (see the cap below), so the platform no longer absorbs it.
      // Rounding: each component is FLOORED to the cent, so the sub-cent
      // remainder stays with the platform, and what is refunded plus what is
      // kept is the charge, to the cent. A re-run owes the same cents because
      // it prices with the Stripe fee the FIRST run used: that fee is stamped
      // on the refund's payment_refunds row (metadata.stripe_fee_cents) and read
      // back below. Without it, a run on the card-rate estimate and a later
      // run that read the lower real balance-transaction fee owed different
      // cents, and the re-run paged a few cents "short" (Q1827).
      const feeCents = Math.max(0, Math.round(Number(job.customer_fee_amount ?? 0) * 100));
      const taxCents = Math.max(0, Math.round(Number(job.sales_tax_amount ?? 0) * 100));
      // Q1390 (lh-money-escrow review): the service fee on a block fee is kept,
      // as the platform keeps it on any fee; the TAX on the whole closed share
      // goes back, as a cancellation refunds a cancelled job's tax.
      // Owner, 2026-10-14 ("we should never absorb any fee"): the card fee
      // Stripe kept on the WHOLE charge never comes back, so the fee share is
      // capped at the fee paid less Stripe's real fee (_shared/refundAmount.ts).
      // On a job priced with no service fee (2026-10-11) the fee IS the card
      // cost, so none of it returns; a legacy service fee still returns its
      // pro-rata share above the card cost. Tax is unchanged.
      const feeProRataCents = budgetCents > 0 ? Math.floor((feeCents * (unpaidBudgetCents - blockFeeCents)) / budgetCents) : 0;
      const crewStripeFeeCents = a.stripeFeeCents ?? stripeProcessingCostCents(a.capturedCents);
      /** Q1827: only Stripe's ACTUAL fee is final; an estimate can be undercut by the real fee read later. */
      const crewStripeFeeSource: "actual" | "estimate" = a.stripeFeeCents != null && a.stripeFeeActual === true ? "actual" : "estimate";
      // Jobs poster fee (Q2082 slice 4, re-review #1): a poster-fee job's 5% +
      // 70c is a percent of the budget, not the card cost, so its unfilled
      // share comes back whole; the share of Stripe's fee is kept once, by
      // flatCardFeeKeptCents below (isFlatFeeJob is true at its 0c Helpr stamp).
      const feeHoldsCardFee = !isPosterFeeJob(job);
      const feeReturnCents = crewFeeShareReturnCents({ customerFeeCents: feeCents, actualFeeCents: feeHoldsCardFee ? crewStripeFeeCents : 0, proRataCents: feeProRataCents });
      // Roadmap F3 (lh-money-escrow review N2, 2026-10-15): a FLAT job charged
      // the poster no fee line (customer_fee_amount 0), so nothing above holds
      // back the card fee, and only the filled spots pay the Helpr's 5% + 70c.
      // The unfilled share's part of Stripe's real fee is kept from the refund
      // (never absorb a fee), pro-rata by the same budget share the fee above
      // uses, floored. Only when a card actually paid (a gift has no card fee).
      const flatCardFeeKeptCents = isFlatFeeJob(job) && a.capturedCents > 0 && budgetCents > 0
        ? Math.min(unfilledCents, Math.floor((crewStripeFeeCents * (unpaidBudgetCents - blockFeeCents)) / budgetCents))
        : 0;
      // Q2148 (1) (owner 'J3', Q2082 (a)): the tax on what this refund KEEPS of the card fee is kept too, as
      // refundToPayerCents does on every other path. Kept at a given Stripe fee: the flat job's share of the card fee
      // (flatCardFeeKeptCents), plus on a fee-holds-card-fee job the part of the fee share the cap holds back. Stripe
      // Tax reverses a refund's tax in proportion to what it returns, so keeping K also keeps K x tax / (captured - tax).
      const crewCardFeeKeptAt = (stripeFee: number) =>
        (feeHoldsCardFee ? feeProRataCents - crewFeeShareReturnCents({ customerFeeCents: feeCents, actualFeeCents: stripeFee, proRataCents: feeProRataCents }) : 0)
        + (isFlatFeeJob(job) && a.capturedCents > 0 && budgetCents > 0
          ? Math.min(unfilledCents, Math.floor((stripeFee * (unpaidBudgetCents - blockFeeCents)) / budgetCents))
          : 0);
      const crewTaxKeptAt = (stripeFee: number) => taxOnKeptCents({ keptCents: crewCardFeeKeptAt(stripeFee), taxCents, capturedCents: a.capturedCents, taxableCents: a.jobTaxableCents });
      const taxShareCents = budgetCents > 0 ? Math.floor((taxCents * unpaidBudgetCents) / budgetCents) : 0;
      const crewTaxKeptCents = Math.min(taxShareCents, crewTaxKeptAt(crewStripeFeeCents));
      const taxReturnCents = taxShareCents - crewTaxKeptCents;
      const owedCents = unfilledCents - flatCardFeeKeptCents + feeReturnCents + taxReturnCents;
      /**
       * Q1827: what the unfilled share owes at another Stripe fee, by moving
       * only the two fee-dependent terms above (so at crewStripeFeeCents it is
       * owedCents exactly). A re-run prices a prior refund with the fee that
       * refund was priced with (its payment_refunds row's metadata.stripe_fee_cents).
       */
      const owedAtFee = (stripeFee: number) =>
        owedCents
        - feeReturnCents + crewFeeShareReturnCents({ customerFeeCents: feeCents, actualFeeCents: feeHoldsCardFee ? stripeFee : 0, proRataCents: feeProRataCents })
        + flatCardFeeKeptCents - (isFlatFeeJob(job) && a.capturedCents > 0 && budgetCents > 0
          ? Math.min(unfilledCents, Math.floor((stripeFee * (unpaidBudgetCents - blockFeeCents)) / budgetCents))
          : 0)
        // Q2148 (1): and the tax kept on that card fee, at that fee.
        + crewTaxKeptCents - Math.min(taxShareCents, crewTaxKeptAt(stripeFee));
      if (owedCents <= 0) return { ok: true, refundCents: 0 };

      const source = decision ? "crew_dispute_refund" : "crew_unfilled_refund";

      // ── A gift on the escrow goes back to the gift balance, pro-rata ──────
      // A gift paid (part of) the budget + urgent fee (redeem_gift_card), so
      // the unfilled share of what it applied is restored as gift credit, by
      // the same RPC execute-dispute-split uses. It is keyed on the job
      // (gift_cards.restored_from_job_id is UNIQUE), so a re-run reads back
      // `already_restored` and the same cents. The RPC floors
      // applied * bps / 10000; the bps is the largest that does not overshoot
      // the floored target, so the gift never returns more than its share.
      let giftRestoredCents = 0;
      if (a.isPifFunded) {
        const applied = Math.max(0, Math.floor(a.giftAppliedCents));
        const baseCents = budgetCents + urgentCents;
        const giftTarget = baseCents > 0 ? Math.floor((applied * Math.min(unfilledCents, baseCents)) / baseCents) : 0;
        if (giftTarget > 0) {
          const bps = Math.min(10000, Math.floor(((giftTarget + 1) * 10000 - 1) / applied));
          const { data: restoreData, error: restoreErr } = await supabaseAdmin.rpc("restore_gift_card_for_job", {
            p_job_id: job.id,
            p_share_bps: bps,
            p_dry_run: false,
          });
          if (restoreErr) {
            jobDefect(job.id, `crew ${source} gift restore ${job.id}: ${restoreErr.message}`);
            return { ok: false };
          }
          const restore = (restoreData ?? null) as { outcome?: string; restore_cents?: number } | null;
          const outcome = restore?.outcome;
          // One restore per job (restored_from_job_id is UNIQUE): an
          // `already_restored` is only this event's if it is the amount this
          // bps gives; any other amount was an earlier, different return.
          const expectedCents = Math.floor((applied * bps) / 10000);
          const restoreCentsRaw = Math.round(Number(restore?.restore_cents ?? 0));
          const known = outcome === "restored" || outcome === "nothing_to_restore"
            || (outcome === "already_restored" && restoreCentsRaw === expectedCents);
          if (known) {
            giftRestoredCents = Math.max(0, Math.round(Number(restore?.restore_cents ?? 0)));
          } else {
            // Not an answer this path knows (or a restore made by another
            // path): a person returns all of it.
            jobDefect(job.id, `crew ${source} gift restore ${job.id}: unrecognised outcome ${JSON.stringify(restore)}`);
            await postSlackOpsAlert({
              kind: "money_at_risk",
              seed: seedJobIds.has(job.id),
              severity: "warning",
              title: "Crew gift share could not be restored",
              message: `Group job ${job.id}: ${owedCents}c is owed back to the poster${decision ? ` under crew dispute ${decision.disputeId}` : " for unfilled slots"} (${giftTarget}c of it as gift credit), but restore_gift_card_for_job answered ${JSON.stringify(restore)}. Return it by hand${decision ? ", then close the dispute" : ""}.`,
              fields: { job_id: job.id, owed_cents: owedCents, gift_target_cents: giftTarget },
              oncePerDayKey: `crew-gift-restore:${job.id}`,
            });
            return { ok: true, refundCents: 0, manual: true };
          }
        }
      }
      // What the card still owes once the gift's share is back.
      const cardOwedCents = Math.max(0, owedCents - giftRestoredCents);
      const notifyPoster = async (cardCents: number, refundId: string | null = null) => {
        if (!job.customer_id || cardCents + giftRestoredCents <= 0) return;
        const parts = [
          cardCents > 0 ? `$${formatExactDollars(cardCents / 100)} is being refunded to your card` : null,
          giftRestoredCents > 0 ? `$${formatExactDollars(giftRestoredCents / 100)} is back on your gift card balance` : null,
        ].filter(Boolean).join(" and ");
        // Owner 2026-10-25: members never see a fee named; the notice says
        // what comes back (the share of tax is not a fee and is still named).
        const feeTaxClause = taxReturnCents > 0 ? ", including that share of the tax" : "";
        const why = decision
          ? `Following the dispute decision on "${job.title}", ${parts}${feeTaxClause}.`
          : `"${job.title}" was finished by fewer Helprs than you paid for, so for the unfilled spots ${parts}${feeTaxClause}.`;
        if (refundId && cardCents > 0) {
          // Q1714: a card refund gets THE refund notice (in the app and by
          // email), claimed on the refund's id, so the charge.refunded
          // webhook's safety net and a re-run never send a second one. The
          // rest of the charge paid the crew: nothing is "kept".
          const result = await sendRefundNotice(supabaseAdmin, {
            key: `refund:${refundId}`,
            kind: "refund",
            paymentIntentId: a.paymentIntentId ?? null,
            amountCents: cardCents,
            keptCents: 0,
            recipientId: job.customer_id,
            jobId: job.id,
            extra: why,
          });
          const problem = refundNoticeProblem(result);
          if (problem) {
            jobDefect(job.id, `crew ${source} refund notice ${job.id}: ${problem}`);
            await postSlackOpsAlert({
              kind: "custom",
              seed: seedJobIds.has(job.id),
              severity: "warning",
              title: "Money went back to a poster who was not fully told",
              message: `Crew job ${job.id} refund ${refundId}: ${problem}. Tell them by hand.`,
              fields: { job_id: job.id, refund_id: refundId, status: result.status },
              oncePerDayKey: `refund-notice:refund:${refundId}`,
            });
          }
          return;
        }
        await insertNotifications(supabaseAdmin, {
          user_id: job.customer_id,
          job_id: job.id,
          title: "Part of your payment is on its way back",
          message: why,
          type: "payment",
          link: `/posts?job=${job.id}`,
        });
      };
      if (cardOwedCents <= 0) {
        await notifyPoster(0);
        return { ok: true, refundId: null, refundCents: giftRestoredCents };
      }

      const { data: prior, error: priorErr } = await supabaseAdmin
        .from("payment_refunds")
        .select("stripe_refund_id, amount_cents, metadata")
        .eq("job_id", job.id)
        .eq("source", source)
        .limit(1);
      if (priorErr) {
        jobDefect(job.id, `crew ${source} dedupe ${job.id}: ${priorErr.message}`);
        return { ok: false };
      }
      /**
       * The refund came up short of what the decision (or the unfilled slots)
       * owes the poster: the charge no longer holds it (money review M3). The
       * job still releases (the crew is paid), but the shortfall is a
       * person's, and a crew decision is NOT closed as if it were settled.
       */
      const shortRefund = async (refundId: string | null, sentCents: number, fresh = true, owed = cardOwedCents) => {
        const shortCents = owed - sentCents;
        // Tell the poster what did go back (card and/or gift); a re-run that
        // only reads the prior row back does not tell them again.
        if (fresh) await notifyPoster(sentCents, refundId);
        jobDefect(job.id, `crew ${source} ${job.id}: refunded ${sentCents}c of ${owed}c owed`);
        await postSlackOpsAlert({
          kind: "money_at_risk",
          seed: seedJobIds.has(job.id),
          severity: "warning",
          title: "Crew refund short: the rest needs a manual refund",
          message: `Group job ${job.id}: ${owed}c is owed back to the poster's card${decision ? ` under crew dispute ${decision.disputeId}` : " for unfilled slots"} (the share plus that share of the service fee and tax${giftRestoredCents > 0 ? `; ${giftRestoredCents}c more went back as gift credit` : ""}), but ${fresh ? `only ${sentCents}c could be refunded from the charge. Return the other ${shortCents}c by hand` : `the earlier refund (${refundId ?? "no refund id"}) returned only ${sentCents}c. Refund the other ${shortCents}c from the charge in Stripe if it still holds it, else by hand`}${decision ? ", then close the dispute" : ""}.`,
          fields: { job_id: job.id, owed_cents: owed, refunded_cents: sentCents, short_cents: shortCents, gift_restored_cents: giftRestoredCents },
          oncePerDayKey: `crew-refund-short:${job.id}`,
        });
        return { ok: true, refundId, refundCents: sentCents + giftRestoredCents, manual: true };
      };
      /** An earlier crew refund (ledger row, or a stamped Stripe refund, Q1992): never sent again; compared with what is owed. */
      const fromPrior = (row: { stripe_refund_id: string | null; amount_cents: number | null; metadata?: unknown }) => {
        const priorCents = Number(row.amount_cents ?? 0);
        // Q1827: owed at the Stripe fee the refund was priced with, but ONLY
        // when its row says that fee was Stripe's ACTUAL one (and no more than
        // the charge). An estimate stamp is compared at today's fee: when the
        // real fee read now is lower, the difference really is owed back and
        // pages. A row from before the stamp, or one another writer made, is
        // compared at today's fee too, as before.
        const stampMeta = row.metadata as { stripe_fee_cents?: unknown; stripe_fee_source?: unknown } | null;
        const stamped = stampMeta?.stripe_fee_cents;
        const stampHonoured = stampMeta?.stripe_fee_source === "actual"
          && typeof stamped === "number" && Number.isInteger(stamped) && stamped >= 0 && stamped <= a.capturedCents;
        const owedThen = stampHonoured ? Math.max(0, owedAtFee(stamped as number) - giftRestoredCents) : cardOwedCents;
        if (priorCents < owedThen) return shortRefund(row.stripe_refund_id, priorCents, false, owedThen);
        if (priorCents > owedThen) {
          // Q1827 review nit 2: priced at an estimate the real fee now beats
          // (e.g. a Klarna fee above the card rate), so the earlier refund
          // returned more of the fee share than owed. Not recoverable from
          // the poster; said here so it is not silent.
          console.warn(`[process-scheduled-payouts] crew ${source} ${job.id}: the earlier refund ${row.stripe_refund_id} returned ${priorCents}c, ${priorCents - owedThen}c more than owed at today's Stripe fee (stamp source ${String(stampMeta?.stripe_fee_source ?? "none")}).`);
        }
        return { ok: true, refundId: row.stripe_refund_id, refundCents: priorCents + giftRestoredCents };
      };
      if ((prior ?? []).length > 0) {
        return fromPrior((prior as Array<{ stripe_refund_id: string | null; amount_cents: number | null; metadata?: unknown }>)[0]);
      }

      // A card leg the main loop found in Stripe TEST mode (Q891, read there
      // since Q1210) has no real money behind it: never refund against it,
      // never page a person to return it by hand, never release. The skip was
      // already logged there, once.
      if (a.isPifFunded && a.cardLegTestMode) return { ok: false };

      if (!a.paymentIntentId) {
        // No card charge to refund the rest to; a person decides. On a crew
        // decision the dispute is left open ('crew_fanout') so the admin queue
        // keeps it as unsettled until that person has.
        jobDefect(job.id, `crew ${source} ${job.id}: no charge to refund ${cardOwedCents}c to`);
        await postSlackOpsAlert({
          kind: "money_at_risk",
          seed: seedJobIds.has(job.id),
          severity: "warning",
          title: decision
            ? "Crew dispute — refunded members' shares need a manual refund"
            : "Under-filled crew — unfilled shares need a manual refund",
          message: decision
            ? `Group job ${job.id}: the crew dispute decision ${decision.disputeId} returns ${cardOwedCents}c to the poster${giftRestoredCents > 0 ? ` beyond the ${giftRestoredCents}c restored as gift credit` : ""}, but the job has no card charge to refund it to. Return it by hand, then close the dispute.`
            : `Group job ${job.id} completed under-filled; ${cardOwedCents}c of its escrow (unfilled shares plus that share of the service fee and tax${giftRestoredCents > 0 ? `, beyond the ${giftRestoredCents}c restored as gift credit` : ""}) is owed back, but it has no card charge to refund it to. Return it to the poster by hand.`,
          fields: { job_id: job.id, owed_cents: cardOwedCents, gift_restored_cents: giftRestoredCents },
          oncePerDayKey: `${decision ? "crew-dispute-manual" : "crew-unfilled-manual"}:${job.id}`,
        });
        await notifyPoster(0);
        return { ok: true, refundCents: giftRestoredCents, manual: true };
      }
      // Never refund more than the charge still holds after the crew's
      // transfers. A gift-funded crew was paid from the platform balance
      // (a plain transfer, no source_transaction), so its card difference
      // holds what the escrow (charge + gift) has left after the transfers
      // and the gift restore, and never more than the charge itself.
      // Since Q1210 the main loop reads a partial gift's card difference too,
      // so `capturedCents` already holds it (this used to re-read the charge
      // here; a test-mode card leg is handled above).
      const capturedCents = a.capturedCents;
      // Q1390: a block fee paid from the charge has left it too.
      const chargeLeftCents = a.isPifFunded
        ? Math.min(capturedCents, Math.max(0, capturedCents + a.giftAppliedCents - a.paidCents - giftRestoredCents - blockFeeCents))
        : Math.max(0, a.capturedCents - a.paidCents - blockFeeCents);
      const refundReason = decision
        ? "crew dispute: the refunded members' shares (and any unfilled slots), with that share of the service fee and tax"
        : "under-filled crew: the unfilled slots' shares, with that share of the service fee and tax";
      /**
       * Writes the crew refund's payment_refunds row, then claims a row only charge.refunded wrote (it labels every
       * refund 'stripe_dashboard', and it can reach the row first: both upsert with ignoreDuplicates). Without the
       * claim the job_id + source dedupe above never sees it (Q1992 (a)), as recordRefund does (Q1261 (6)). ZERO ROWS
       * IS LEGITIMATE (the zero-row-write rule's named exception): the upsert inserted the row, or another path owns it.
       */
      const ledgerCrewRefund = async (refundId: string, amountCents: number, currency: string, feeStamp: Record<string, unknown>) => {
        const { error: ledgerErr } = await supabaseAdmin.from("payment_refunds").upsert({
          job_id: job.id,
          customer_id: job.customer_id,
          stripe_refund_id: refundId,
          stripe_payment_intent_id: a.paymentIntentId,
          amount_cents: amountCents,
          currency,
          is_partial: true,
          reason: refundReason,
          source,
          initiated_by_user_id: null,
          metadata: feeStamp,
        }, { onConflict: "stripe_refund_id", ignoreDuplicates: true });
        if (ledgerErr) return ledgerErr.message;
        const { error: relabelErr } = await supabaseAdmin.from("payment_refunds").update({
          source,
          is_partial: true,
          reason: refundReason,
          metadata: feeStamp,
        }).eq("stripe_refund_id", refundId).eq("source", "stripe_dashboard").select("id");
        return relabelErr ? relabelErr.message : null;
      };
      // ── Q1992: a crew refund the ledger lost or holds under another label ──
      // The read above finds only a row under this crew source. One the webhook booked first (stripe_dashboard) or
      // one whose run died after refunds.create has none, and after Stripe's 24-hour idempotency window the same key
      // would send a SECOND real refund. Every crew refund is stamped { job_id, crew_source } (below), so a live one on
      // this charge is this job's: book it under the crew source and never refund again. A read that fails, or a charge
      // with more refunds than one page, refunds nothing this run (fail closed). Prod 2026-11-02: 0 crew refunds, so
      // there is no unstamped crew refund this could miss.
      {
        let listed: { data: Stripe.Refund[]; has_more: boolean } | null = null;
        let listErr: string | null = null;
        try {
          listed = await stripe.refunds.list({ payment_intent: a.paymentIntentId, limit: 100 }) as unknown as { data: Stripe.Refund[]; has_more: boolean };
        } catch (e) {
          listErr = (e as Error).message;
        }
        if (listErr || !listed || listed.has_more) {
          jobDefect(job.id, `crew ${source} dedupe ${job.id}: the charge's refunds could not be read whole (${listErr ?? "more than 100"}); no refund this run`);
          return { ok: false };
        }
        const mine = listed.data.find((r) =>
          r.metadata?.job_id === job.id && r.metadata?.crew_source === source
          && r.status !== "failed" && r.status !== "canceled");
        if (mine) {
          const meta = mine.metadata ?? {};
          const feeStamp: Record<string, unknown> = {};
          const fee = Number(meta.stripe_fee_cents);
          if (meta.stripe_fee_cents != null && Number.isInteger(fee)) feeStamp.stripe_fee_cents = fee;
          if (typeof meta.stripe_fee_source === "string") feeStamp.stripe_fee_source = meta.stripe_fee_source;
          const amountCents = Math.round(Number(mine.amount ?? 0));
          const problem = await ledgerCrewRefund(mine.id, amountCents, mine.currency ?? "usd", feeStamp);
          // Booking failed: the refund still stands in Stripe, so it is never sent again; the next run books it.
          if (problem) jobDefect(job.id, `crew ${source} ledger ${job.id} (recovered ${mine.id}): ${problem}`);
          return fromPrior({ stripe_refund_id: mine.id, amount_cents: amountCents, metadata: feeStamp });
        }
      }
      const refundCents = Math.min(cardOwedCents, chargeLeftCents);
      if (refundCents <= 0) return shortRefund(null, 0);
      try {
        const refund = await stripe.refunds.create(
          {
            payment_intent: a.paymentIntentId,
            amount: refundCents,
            // Q1992: the stamp the dedupe above finds when the ledger lost the row or holds it under another label;
            // the fee it was priced with rides along so a recovered row is compared as the original would be (Q1827).
            metadata: { job_id: job.id, crew_source: source, stripe_fee_cents: String(crewStripeFeeCents), stripe_fee_source: crewStripeFeeSource },
          },
          { idempotencyKey: decision ? `crew-dispute-refund-${decision.disputeId}` : `crew-unfilled-refund-${job.id}` },
        );
        // Q1827: the Stripe fee this refund was priced with, and whether it
        // was Stripe's actual fee or the estimate: a re-run honours only an
        // actual one, so a fee read differently later never pages it short.
        const ledgerProblem = await ledgerCrewRefund(refund.id, Math.round(Number(refund.amount ?? refundCents)), refund.currency ?? "usd",
          { stripe_fee_cents: crewStripeFeeCents, stripe_fee_source: crewStripeFeeSource });
        if (ledgerProblem) {
          const ledgerErr = { message: ledgerProblem };
          jobDefect(job.id, `crew ${source} ledger ${job.id}: ${ledgerErr.message}`);
          await postSlackOpsAlert({
            kind: "money_at_risk",
            seed: seedJobIds.has(job.id),
            severity: "critical",
            title: "Crew share refund sent but not recorded",
            message: `Refund ${refund.id} (${refundCents}c) for crew job ${job.id} went out, but its payment_refunds row was not written or labelled. The refund is stamped with the job, so the next run finds it on the charge and sends no second one; check the row is booked under the crew source.`,
            fields: { job_id: job.id, refund_id: refund.id, db_error: ledgerErr.message.slice(0, 200) },
          });
        }
        if (refundCents < cardOwedCents) return shortRefund(refund.id, refundCents);
        await notifyPoster(refundCents, refund.id);
        return { ok: true, refundId: refund.id, refundCents: refundCents + giftRestoredCents };
      } catch (refundErr) {
        jobDefect(job.id, `crew ${source} ${job.id}: ${(refundErr as Error).message}`);
        return { ok: false };
      }
    };

    /**
     * A crew whose every PAID member is paid: refund the rest (above), and
     * report whether the job may be released. Read from the ledger, so it is
     * the same answer whichever member's run asks, and it is asked again by a
     * later run whose members are ALL already paid (the already-transferred
     * branch): a refund that failed on the last member's run used to be
     * retried by nothing, leaving the job payout_pending forever.
     */
    const crewReadyToRelease = async (a: {
      job: typeof jobs[number];
      paymentIntentId: string | null | undefined;
      isPifFunded: boolean;
      giftAppliedCents: number;
      capturedCents: number;
      /** Stripe's real fee on the charge, when it was read. */
      stripeFeeCents?: number | null;
      /** Q1827: stripeFeeCents is Stripe's actual fee, not the card-rate estimate. */
      stripeFeeActual?: boolean;
      /** Q2717: jobSiteTaxableCents of the charge (a gift-reduced job-site charge's own tax rate), else null. */
      jobTaxableCents?: number | null;
      cardLegTestMode: boolean;
      /** The client of this job's Stripe mode (owner 2026-10-12). */
      stripe: Stripe;
    }): Promise<{ ready: boolean; paidCents: number; refundId?: string | null; refundCents?: number; manual?: boolean }> => {
      const { job, stripe } = a;
      const { data: paidRows, error: paidCountErr } = await supabaseAdmin
        .from("payout_transfers")
        .select("helper_id, amount_cents")
        .eq("job_id", job.id)
        .in("status", ["pending", "paid"]);
      if (paidCountErr) {
        // Fail closed — leaving the job payout_pending is recoverable (the
        // next run retries and Stripe dedupes on the same key); wrongly
        // releasing it is not.
        console.error(`[process-scheduled-payouts] roster payout count failed for job ${job.id}:`, paidCountErr);
        return { ready: false, paidCents: 0 };
      }
      const refunded = crewDecisionByJob.get(job.id)?.refunded ?? new Set<string>();
      // SYMMETRY WITH THE ROSTER READ ABOVE, which does
      // `.map(r => r.helper_id).filter(Boolean)`: a redacted (NULL) ledger
      // row is not a roster member this run can pay, so it must not count as
      // one (20260901033011 NULLs payout_transfers.helper_id on deletion).
      // Excluding it fails CLOSED: the job stays payout_pending and is retried.
      // A member the crew decision refunded is settled by the refund, not by a
      // transfer, and is never counted as paid (they have no transfer).
      const distinctPaid = new Set(
        (paidRows ?? [])
          .map((r: { helper_id: string | null }) => r.helper_id)
          .filter((id: string | null): id is string => typeof id === "string" && id.length > 0 && !refunded.has(id)),
      ).size;
      // Against the ROSTER, not `helpers_needed` — see rosterSizeByJob above.
      const paidCents = (paidRows ?? []).reduce((acc: number, r: { amount_cents: number | null }) => acc + Number(r.amount_cents ?? 0), 0);
      if (distinctPaid + refunded.size < (rosterSizeByJob.get(job.id) ?? job.helpers_needed ?? 1)) {
        return { ready: false, paidCents };
      }
      // ── The unfilled slots' (and refunded members') shares go back ──────
      // (money review MEDIUM-4; Q728.) Once every paid member is paid, the
      // rest is refunded ONCE: the payment_refunds ledger is read first (fail
      // closed), the Stripe key is per job (per dispute for a decision), and
      // the job is not released until it is done.
      // ── Q1390: a spot a block closed owes its member a fee from this escrow ──
      // Tried BEFORE the rest is refunded, and always withheld from that
      // refund. A fee that cannot go now (a payout hold, no payout account)
      // never holds up the poster's refund or the crew's release
      // (lh-money-escrow review): void-cancelled-payments' block-fee sweep
      // keeps trying it, and money-reconciliation reports one left owed.
      const blockFees = await readCrewBlockFees(supabaseAdmin, job.id);
      if (!blockFees.ok) {
        console.error(`[process-scheduled-payouts] crew block fee read failed for job ${job.id}: ${blockFees.error}`);
        jobDefect(job.id, `crew block fee read ${job.id}: ${blockFees.error}`);
        return { ready: false, paidCents };
      }
      if (blockFees.rows.some((r) => r.status === "owed" || r.status === "failed")) {
        let chargeId: string | null = null;
        if (!a.isPifFunded && a.paymentIntentId) {
          try {
            const piForCharge = await stripe.paymentIntents.retrieve(a.paymentIntentId, { expand: ["latest_charge"] });
            chargeId = piForCharge.latest_charge
              ? (typeof piForCharge.latest_charge === "string" ? piForCharge.latest_charge : piForCharge.latest_charge.id)
              : null;
          } catch (e) {
            console.warn(`[process-scheduled-payouts] could not link the charge for job ${job.id}'s block fees:`, e);
          }
        }
        const paidFees = await payCrewBlockFees({ stripe, admin: supabaseAdmin, fn: "process-scheduled-payouts", liveGates }, job, blockFees.rows, chargeId);
        for (const p of paidFees.problems) jobDefect(job.id, p);
      }
      const refund = await refundUnfilledCrewShares({ ...a, paidCents, blockFeeCents: crewBlockFeeCents(blockFees.rows) });
      return { ready: refund.ok, paidCents, refundId: refund.refundId, refundCents: refund.refundCents, manual: refund.manual };
    };

    /**
     * BEFORE the release flip: close a crew decision, once, through its one
     * writer. Returns false when the job must not be released: a released job
     * leaves the payout_pending queue, and nothing would ever retry the close
     * (money review M4). A decision closed by an earlier run whose flip failed
     * is already closed; a manual one (a short or impossible refund) is left
     * open for the person the page names, and the job releases.
     */
    const closeCrewDecision = async (
      job: typeof jobs[number],
      settled: { paidCents: number; refundId?: string | null; refundCents?: number; manual?: boolean },
    ): Promise<boolean> => {
      const decision = crewDecisionByJob.get(job.id);
      if (!decision || decision.closed || settled.manual) return true;
      const { data: closed, error: closeErr } = await supabaseAdmin.rpc("mark_crew_dispute_executed", {
        _dispute_id: decision.disputeId,
        _helper_cents: settled.paidCents,
        _refund_cents: settled.refundCents ?? 0,
        _refund_id: settled.refundId ?? null,
      });
      if (closeErr || closed !== true) {
        // The money is settled; only the record is not. The job is NOT
        // released, so the next run retries the close (the transfers and the
        // refund are deduped by the ledger and their Stripe keys).
        const why = closeErr?.message ?? "matched no crew_fanout dispute";
        console.error(`[process-scheduled-payouts] crew dispute ${decision.disputeId} on job ${job.id} settled but not closed: ${why}`);
        jobDefect(job.id, `crew dispute close ${job.id}: ${why}`);
        return false;
      }
      decision.closed = true;
      return true;
    };

    for (const { job, helperId, early } of payoutTargets) {
      // ── Payout hold (Q764) ──────────────────────────────────────────────
      // Checked per member, first, so a hold placed while this run is in
      // flight still stops the next transfer. A hold is an OUTCOME, not a
      // defect: the job stays payout_pending (a crew job cannot release while
      // a member is unpaid, see crewReadyToRelease) and the next run pays it
      // once an admin releases the hold. An unreadable hold fails closed and
      // IS a defect.
      const hold = await checkPayoutHold(supabaseAdmin, helperId);
      if (hold.kind === "error") {
        console.error(`[process-scheduled-payouts] payout hold check failed for ${helperId} (job ${job.id}): ${hold.message}`);
        results.push({ job_id: job.id, status: "payout_hold_check_error", error: hold.message });
        jobDefect(job.id, `payout hold check ${job.id}: ${hold.message}`);
        continue;
      }
      if (hold.kind === "held") {
        console.warn(`[process-scheduled-payouts] helper ${helperId} is on a payout hold; job ${job.id} left payout_pending`);
        results.push({ job_id: job.id, status: PAYOUT_HELD_CODE, skipped: true });
        continue;
      }
      // Q1902 (c) (lh-money-escrow review of 7133adc73, #3): a JOB payout hold
      // (job_payout_holds, Q1491) is found HERE, beside the Helpr's, not only at
      // the claim: otherwise every run repeats the account and transfer-group
      // Stripe reads and claims then rolls back the onboarding fee for a job
      // the claim trigger will refuse anyway. Same outcome (payout_held, no
      // defect); an unreadable hold fails closed and is a defect.
      const jobHold = await checkJobPayoutHold(supabaseAdmin, job.id);
      if (jobHold.kind === "error") {
        console.error(`[process-scheduled-payouts] job payout hold check failed for job ${job.id}: ${jobHold.message}`);
        results.push({ job_id: job.id, status: "payout_hold_check_error", error: jobHold.message });
        jobDefect(job.id, `job payout hold check ${job.id}: ${jobHold.message}`);
        continue;
      }
      if (jobHold.kind === "held") {
        console.warn(`[process-scheduled-payouts] job ${job.id} is on a job payout hold; left payout_pending`);
        results.push({ job_id: job.id, status: PAYOUT_HELD_CODE, skipped: true });
        continue;
      }
      // No payout without a verified ID (owner 2026-10-30): the job stays payout_pending and
      // this run asks again next time; claim_payout_setup_reminders tells the Helpr.
      const idHold = await checkIdentityHold(supabaseAdmin, helperId);
      if (idHold.kind === "error") {
        results.push({ job_id: job.id, status: "payout_hold_check_error", error: idHold.message });
        jobDefect(job.id, `ID check read ${job.id}: ${idHold.message}`);
        continue;
      }
      if (idHold.kind === "waits") {
        results.push({ job_id: job.id, status: PAYOUT_HELD_CODE, skipped: true });
        continue;
      }
      // Stripe mode for THIS job (owner 2026-10-12): shadows the run's live
      // client for the whole iteration.
      let stripe: Stripe;
      try {
        ({ stripe } = await stripes.clientForJob(job.id, "payout", [helperId]));
      } catch (e) {
        if (!(e instanceof StripeModeRefused)) throw e;
        results.push({ job_id: job.id, status: "stripe_mode_refused", error: e.reason });
        jobDefect(job.id, `stripe mode ${job.id}: ${e.reason}: ${e.message}${e.reason === "mixed_parties" ? " (a payee in the other Stripe mode cannot be paid from this escrow: refund the person who paid it, from Admin)" : ""}`);
        continue;
      }
      const helpersCount = job.is_group_job && job.helpers_needed ? job.helpers_needed : 1;
      // A crew member's FROZEN share; a roster row from before the slots existed
      // falls back to the old even split.
      const crewSlot = job.is_group_job ? crewSlotByJob.get(job.id)?.get(helperId) : undefined;
      const perHelperBudget = crewSlot?.shareCents != null ? crewSlot.shareCents / 100 : job.budget / helpersCount;
      // Resolve the helper's live subscription tier at payout time. Q1358: a
      // tier read that FAILS skips this job this run (the next run retries)
      // instead of transferring at a fallback rate. Only a Helpr with NO
      // profile row (no tier to read) takes the fee frozen on the job, then the
      // free-tier default (12, see helperFees.ts).
      // Roadmap F3: a flat-model job keeps its stamp and reads no tier, so a
      // tier read failure cannot hold up its payout either.
      const flatPercent = flatFeePercentOf(job);
      const feeRead = flatPercent !== null
        ? { ok: true as const, percent: flatPercent }
        : await readHelperFeePercentStrict(
          supabaseAdmin,
          helperId,
          job.helper_fee_percent ?? DEFAULT_TIER_FEE_PERCENT,
        );
      if (!feeRead.ok) {
        console.error(`[process-scheduled-payouts] helper fee read failed for ${helperId} (job ${job.id}): ${feeRead.error}`);
        results.push({ job_id: job.id, status: "helper_fee_read_error", error: feeRead.error });
        jobDefect(job.id, `Helpr fee tier read ${job.id}: ${feeRead.error}`);
        continue;
      }
      const jobHelperFeePercent = feeRead.percent;
      // Shared with release-payout. This used to be an unrounded
      // (perHelperBudget * pct) / 100, which disagreed with that path by a
      // cent on 2,243 (budget, tier) pairs under $200.
      // Urgent fee is collected from the poster ONCE → split across the roster
      // like the budget, else each of N helpers is paid the full urgent bonus
      // against a single fee collected and the platform over-pays N×.
      // On a crew with slots the urgent bonus is split by the same largest
      // remainder as the budget, in cents, so the N bonuses add up exactly.
      const urgentShare = crewSlot?.slotNo != null
        ? allocateCents(Math.round(netUrgentFeeDollars(job.urgent_fee) * 100), helpersCount, crewSlot.slotNo) / 100
        : netUrgentFeeDollars(job.urgent_fee) / helpersCount;
      // After urgentShare: on a flat-model job (F3) the bonus is part of the
      // job price the 5% + 70c is priced on (owner 2026-10-15).
      const helperCommission = jobHelprCommissionDollars(job, perHelperBudget, jobHelperFeePercent, urgentShare);
      // Whole dollars, rounded DOWN; the platform keeps the cents (Q236). Held
      // in dollars here but always a whole number of them. The onboarding-fee
      // branch below re-floors from the UNROUNDED cents, so the fee is taken
      // before the one floor, never between two (a $2.50 fee must not cost a
      // second dollar).
      let unroundedPayoutCents = Math.round((perHelperBudget - helperCommission + urgentShare) * 100);
      // What the ledger books as commission; the giveaway's claim below moves its setup fee out of it.
      let ledgerCommissionCents = Math.round(helperCommission * 100);
      let helperPayout = roundPayoutDownCents(unroundedPayoutCents) / 100;

      // ── Step 1: Get helper's connected Stripe account & onboarding fee status ──
      const { data: helperProfile, error: helperProfileErr } = await supabaseAdmin
        .from("profiles")
        .select("stripe_account_id, onboarding_fee_paid")
        .eq("user_id", helperId)
        .single();
      if (helperProfileErr) {
        // Fail closed: a transient DB read error must not masquerade as "helper
        // never set up their payout account" (which would fire a misleading
        // notification and permanently stall the payout until manual intervention).
        console.error(`[process-scheduled-payouts] helper profile read failed for ${helperId} (job ${job.id}):`, helperProfileErr);
        results.push({ job_id: job.id, status: "helper_profile_read_error", error: helperProfileErr.message });
        jobDefect(job.id, `payee profile read ${job.id}: ${helperProfileErr.message}`);
        continue;
      }

      // NOTE: the one-time onboarding-fee claim is deliberately deferred to
      // just before the transfer (Step 5 below), NOT here. Every viability
      // check between this point and the transfer (`continue`s for no Connect
      // account, missing/failed payment intent, ledger read error, an
      // already-existing transfer) must run BEFORE the flag is flipped —
      // otherwise a skip-after-claim would orphan `onboarding_fee_paid=true`
      // with no money moved, and the retry would read it as paid and never
      // collect the $2. Claiming immediately before the transfer leaves the
      // transfer-failure catch as the sole post-claim exit, which rolls back.
      let owesOnboardingFee = false;
      let onboardingFeeDollars = 0;

      if (!helperProfile?.stripe_account_id) {
        console.error(`Helper ${helperId} has no Stripe Connect for job ${job.id}`);
        // Once a day per job (lead, 2026-10-25): this cron runs hourly and the
        // notifications dedupe trigger only looks back 10 minutes, so the same
        // "Payout account required" notice went out every hour while the job
        // waited. A failed read sends it (one extra notice beats none).
        const { count: toldToday, error: toldErr } = await supabaseAdmin
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("user_id", helperId)
          .eq("job_id", job.id)
          .eq("title", PAYOUT_ACCOUNT_REQUIRED_TITLE)
          .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
        if (toldErr) console.error(`[process-scheduled-payouts] could not read today's notices for ${helperId} (job ${job.id}); sending:`, toldErr.message);
        if (toldErr || !toldToday) await insertNotifications(supabaseAdmin, {
          user_id: helperId,
          job_id: job.id,
          title: PAYOUT_ACCOUNT_REQUIRED_TITLE,
          message: `$${formatPayoutDollars(helperPayout)} from "${job.title}" is ready, but your payout account isn't set up yet. Tap to add your bank so we can send it.`,
          // User-facing and about money the helpr is owed — `financial_alerts`,
          // the category the prefs screen calls "Payments & Tips". As `warning`
          // it was gated by `system_alerts` instead.
          type: "financial_alerts", link: "/profile?tab=payment",
        });
        results.push({ job_id: job.id, status: "no_connect_account" });
        continue;
      }

      // ── Detect gift card funding ──
      // A gift-card-redeemed job was funded from the prepaid platform balance (the
      // donor's captured gift), not from a poster charge on THIS job. There is
      // either no payment intent (gift fully covered the budget) or one that
      // only covers the shortfall — so the normal "resolve PI → verify captured
      // → link source_transaction" path doesn't apply. We pay the helper from
      // the platform balance with a plain transfer instead. Detected by a
      // redeemed credit pointing at this job (set by redeem_gift_card or the
      // difference-payment webhook).
      const { data: giftCardRow, error: giftCardErr } = await supabaseAdmin
        .from("gift_cards")
        .select("id")
        .eq("job_id", job.id)
        .eq("status", "redeemed")
        .limit(1)
        .maybeSingle();
      if (giftCardErr) {
        // Fail closed: if we can't tell whether this is gift-card-funded, don't risk
        // paying out against an unverified charge — defer to the next run.
        console.error(`[process-scheduled-payouts] gift_cards read failed for job ${job.id}:`, giftCardErr);
        results.push({ job_id: job.id, status: "gift_card_check_error", error: giftCardErr.message });
        jobDefect(job.id, `gift_cards read ${job.id}: ${giftCardErr.message}`);
        continue;
      }
      const isPifFunded = !!giftCardRow;

      // How much of this escrow was funded by a gift credit, in cents.
      //
      // Needed for the HARD CAP below. `source_transaction` makes Stripe refuse
      // to over-draw a charge, but a gift-funded job has no charge to draw from
      // — so on that path the cap computed here is the ONLY guard left, and it
      // has to know what the gift was actually worth.
      //
      // Valued through the same dry-run RPC `execute-dispute-split` uses, so the
      // two payout paths cannot disagree about the size of the same escrow.
      let giftAppliedCents = 0;
      if (isPifFunded) {
        const { data: giftPreview, error: giftPreviewErr } = await supabaseAdmin.rpc(
          "restore_gift_card_for_job",
          { p_job_id: job.id, p_share_bps: 10000, p_dry_run: true },
        );
        const preview = (giftPreview ?? null) as { outcome?: string; applied_cents?: number } | null;
        const outcome = giftPreviewErr ? null : preview?.outcome;
        if (outcome !== "would_restore" && outcome !== "already_restored") {
          // A null error is not an answer — only the outcomes the function
          // defines are. PGRST202 means the migration has not deployed yet.
          // Either way the gift half of this escrow is unknowable, so nothing
          // may move: defer to the next run rather than transfer uncapped.
          const why = giftPreviewErr
            ? `${giftPreviewErr.message}${(giftPreviewErr as { code?: string }).code ? ` (${(giftPreviewErr as { code?: string }).code})` : ""}`
            : `unrecognised outcome ${JSON.stringify(preview)}`;
          console.error(`[process-scheduled-payouts] gift valuation failed for job ${job.id}: ${why}`);
          results.push({ job_id: job.id, status: "gift_valuation_failed", error: why });
          jobDefect(job.id, `gift valuation ${job.id}: ${why}`);
          continue;
        }
        giftAppliedCents = Number(preview?.applied_cents ?? 0);
        if (!Number.isFinite(giftAppliedCents) || giftAppliedCents < 0) {
          console.error(`[process-scheduled-payouts] job ${job.id} gift has no usable applied amount`);
          results.push({ job_id: job.id, status: "gift_amount_unusable", skipped: true });
          jobDefect(job.id, `gift amount unusable ${job.id}`);
          continue;
        }
      }

      // ── Step 2: Resolve payment intent ID (skipped for a wholly gift-funded job — no poster charge) ──
      //
      // Q1210: a gift smaller than the cost is RESERVED and the shortfall is
      // collected by card (create-payment's gift branch), so a gift job that
      // also carries a PaymentIntent or session is MIXED and its escrow is the
      // gift plus that capture. Skipping the read for every gift job capped the
      // payout at the gift alone and refused any payout larger than it. The
      // capture now counts toward the cap; the transfer is still never drawn
      // from that charge (Step 6 keeps `!isPifFunded`). On a gift job a card
      // leg with no intent, a test-mode one, or one that never captured adds
      // nothing (the pre-Q1210 cap); one that cannot be read defers.
      /** What Stripe actually captured, in cents. 0 for a purely gift-funded job. */
      let capturedCents = 0;
      /** Q1728: the job-site sales tax inside that capture (the state's money, never the Helpr's). */
      let capturedTaxCents = 0;
      /** Stripe's real fee on that charge (owner, 2026-10-14: a crew refund never returns it). null = not read. */
      let stripeFeeCents: number | null = null;
      /** Q1827: stripeFeeCents was read off the charge's balance transaction (not the estimate). */
      let stripeFeeActual = false;
      /** Q2717: metadata.job_taxable_cents of a gift-reduced job-site charge (the job's own tax rate), else null. */
      let jobTaxableCents: number | null = null;
      /** A gift job's card leg turned out to be a Stripe TEST-mode object. */
      let cardLegTestMode = false;
      /**
       * Q1220: the Q891 quiet skip is right for a SEED job. A REAL job on a
       * test-mode object is stuck (this cron skips it every run, forever), so
       * it pages a warning, once a day per job. Unknown is_seed is REAL (Q91).
       */
      const alertRealJobOnTestObject = async (object: string, id: string | null | undefined) => {
        if (job.is_seed === true) return;
        await postSlackOpsAlert({
          kind: "money_at_risk",
          seed: false,
          severity: "warning",
          title: "Real job stuck on a Stripe test-mode object",
          message: `Job ${job.id} is not a seed job, but its ${object} is a Stripe TEST-mode object, so the live key cannot read it and every payout run skips it. Decide by hand whether it was ever really paid, then fix its payment fields.`,
          fields: { job_id: job.id, object, id: id ?? "none" },
          oncePerDayKey: `psp-test-object-real-job:${job.id}`,
        });
      };
      let paymentIntentId = job.stripe_payment_intent_id;
      if (!isPifFunded || paymentIntentId || job.stripe_session_id) {
        if (!paymentIntentId && job.stripe_session_id) {
          try {
            const session = await stripe.checkout.sessions.retrieve(job.stripe_session_id, { expand: ["payment_intent"] });
            paymentIntentId = typeof session.payment_intent === "string"
              ? session.payment_intent
              : session.payment_intent?.id;
            if (paymentIntentId) {
              await supabaseAdmin.from("jobs").update({ stripe_payment_intent_id: paymentIntentId }).eq("id", job.id);
            }
          } catch (e) {
            if (isTestObjectUnderLiveKey(e)) {
              logTestObjectUnderLiveKey("process-scheduled-payouts", { job_id: job.id, object: "checkout.session", id: job.stripe_session_id });
              await alertRealJobOnTestObject("checkout.session", job.stripe_session_id);
              if (!isPifFunded) {
                results.push({ job_id: job.id, status: "skipped_test_mode_object", skipped: true });
                continue;
              }
              cardLegTestMode = true;
            } else if (isPifFunded) {
              // The card half of a mixed escrow is unknowable: defer rather
              // than cap at the gift alone and refuse under the wrong banner.
              console.error(`Could not retrieve the shortfall session for gift job ${job.id}:`, e);
              results.push({ job_id: job.id, status: "verify_error", error: (e as Error).message });
              jobDefect(job.id, `shortfall session ${job.id}: ${(e as Error).message}`);
              continue;
            } else {
              console.warn("Could not retrieve session:", e);
            }
          }
        }

        if (!paymentIntentId && !isPifFunded) {
          console.error(`No payment intent for job ${job.id}, cannot process payout`);
          results.push({ job_id: job.id, status: "no_pi" });
          continue;
        }

        // ── Step 3: Verify charge is captured (immediate capture — should be succeeded) ──
        if (paymentIntentId) {
          try {
            // The balance transaction carries Stripe's real fee, which a crew
            // refund keeps (owner, 2026-10-14: never absorb a fee).
            const pi = await stripe.paymentIntents.retrieve(paymentIntentId, {
              expand: ["latest_charge.balance_transaction"],
            });

            // Keep the AMOUNT, not just the status. This step already had the
            // PaymentIntent in hand and threw the figure away, which is why this
            // function could transfer more than was ever collected.
            const captured = resolveCapturedEscrow(pi);

            if (isPifFunded && (pi.status === "requires_payment_method" || pi.status === "canceled")) {
              // Q1975 part 2 (lead decision 11-01: 'failed' wins): the card or
              // bank leg of a gift + card job FAILED. stripe-webhook flips such
              // a job to 'failed' and gives the gift back; it is never paid from
              // the gift alone. Reaching here means that event has not landed
              // (or was missed): skip, and tell ops once a day.
              console.error(`Gift job ${job.id}: its card/bank leg ${paymentIntentId} is "${pi.status}" (failed); not paid from the gift alone.`);
              results.push({ job_id: job.id, status: "gift_job_card_leg_failed", skipped: true });
              await postSlackOpsAlert({
                kind: "money_at_risk",
                severity: "warning",
                seed: job.is_seed === true,
                title: "Payout skipped: a gift + card job's card or bank payment failed",
                message: `Job ${job.id} was paid partly by gift card and partly by card or bank, and that payment (${paymentIntentId}) is ${pi.status}. It is not paid from the gift alone. stripe-webhook normally marks such a job failed and gives the gift back; if the job is still in payout_pending, set payment_status to 'failed' and run return_bounced_gift_card for it.`,
                fields: { job_id: job.id, payment_intent: paymentIntentId, pi_status: pi.status },
                oncePerDayKey: `psp-gift-job-card-leg-failed:${job.id}`,
              });
              continue;
            } else if (pi.status !== "succeeded" && isPifFunded) {
              // A mixed job's card leg that never captured has no money behind
              // it: it adds nothing and the gift alone caps the payout (Q1210).
              console.warn(`Gift job ${job.id}: shortfall intent ${paymentIntentId} is "${pi.status}", so its card leg counts as 0.`);
            } else if (pi.status !== "succeeded") {
              console.error(`Payment ${paymentIntentId} for job ${job.id} has status "${pi.status}" — CANNOT transfer funds.`);
              results.push({ job_id: job.id, status: `pi_not_succeeded_${pi.status}`, skipped: true });
              // A SEED job's blocked payout never reaches the admins' in-app
              // inbox (docs/OPEN.md Q93): an `?include_seed=1` run filled
              // /admin notifications with fixture noise. Its result row above is
              // unchanged; unknown is_seed is REAL, as for every seed route (Q91).
              const { ids: adminIds } = job.is_seed === true
                ? { ids: [] as string[] }
                : await loadAdminIds(supabaseAdmin, "process-scheduled-payouts.piNotSucceeded");
              {
                for (const adminId of adminIds) {
                  await insertNotifications(supabaseAdmin, {
                    user_id: adminId,
                    job_id: job.id,
                    title: "Payout blocked — charge not captured",
                    message: `Job ${job.id} ("${job.title}") payout cannot proceed. PI status: ${pi.status}.`,
                    type: "admin_alert", link: `/admin?view=jobs&job=${job.id}`,
                  });
                }
              }
              continue;
            } else {
              // Status is succeeded, so anything still unverifiable is a missing
              // amount on Stripe's side, not an uncaptured charge. Skip THIS job
              // under its own status rather than letting a zero cap refuse it as
              // "exceeds captured escrow" — that message would send the on-call
              // after the poster's budget for what is an integration fault.
              if (captured.kind === "unverifiable") {
                console.error(`Cannot establish captured escrow for job ${job.id} (PI ${paymentIntentId}): ${captured.reason}`);
                results.push({ job_id: job.id, status: "escrow_amount_unverifiable", skipped: true });
                jobDefect(job.id, `escrow amount unverifiable ${job.id}: ${captured.reason}`);
                continue;
              }
              if (captured.source === "amount") {
                console.warn(`PI ${paymentIntentId} had no usable amount_received; falling back to amount (${captured.cents}c).`);
              }
              capturedCents = captured.cents;
              // Q1728 follow-up: a legacy / fallback automatic_tax charge carries no job_tax_cents;
              // its Stripe Tax figure is the state's money too, so it is no payout headroom either.
              const siteTaxCents = jobSiteTaxOnIntent(pi as { metadata?: Record<string, string> | null });
              capturedTaxCents = Math.min(captured.cents, siteTaxCents > 0 ? siteTaxCents : await automaticTaxCentsFor(stripe, pi));
              stripeFeeCents = actualOrEstimatedFeeCents(pi, captured.cents);
              stripeFeeActual = actualStripeFeeCents(pi) !== null;
              jobTaxableCents = jobSiteTaxableCents(pi.metadata as Record<string, string> | null);
            }
          } catch (e: any) {
            if (isTestObjectUnderLiveKey(e)) {
              logTestObjectUnderLiveKey("process-scheduled-payouts", { job_id: job.id, object: "payment_intent", id: paymentIntentId });
              await alertRealJobOnTestObject("payment_intent", paymentIntentId);
              if (!isPifFunded) {
                results.push({ job_id: job.id, status: "skipped_test_mode_object", skipped: true });
                continue;
              }
              cardLegTestMode = true;
            } else {
              console.error(`Failed to verify payment for job ${job.id}:`, e);
              results.push({ job_id: job.id, status: "verify_error", error: (e as Error).message });
              jobDefect(job.id, `payment verify ${job.id}: ${(e as Error).message}`);
              continue;
            }
          }
        }
      }

      // ── Step 4: Guard against duplicate transfers ──
      // release-payout (called by auto-release-payment Phase 2 or an admin)
      // and this cron both target the same payout_pending jobs. If they run
      // concurrently, the job's payment_status may not yet be flipped to
      // "released" when both read it, so both would pass the payment_status
      // filter above. They use DIFFERENT Stripe idempotency keys
      // ("release-payout-X" vs "scheduled-payout-X"), so Stripe would create
      // two distinct transfers — doubling the helper's payout. Checking
      // payout_transfers here closes the race window. Fetch ALL ledger rows
      // for the job once and derive two things:
      //  - blocking rows: pending/paid (transfer already sent) and reversed
      //    (money moved once and was clawed back — re-paying is a human
      //    decision; an operator signals it by setting the row to
      //    'reversal_cleared', which doesn't block). Mirrors release-payout.
      //  - failedCount: number of prior FAILED attempts, used to salt the
      //    Stripe idempotency key below.
      // Scoped to this HELPER, not just the job. On a group job the ledger holds
      // one row per roster member, so a job-wide query would see the first
      // helper's "paid" row and skip everyone after them — silently paying 1 of N.
      const { data: ledgerRows, error: ledgerReadErr } = await supabaseAdmin
        .from("payout_transfers")
        .select("id, stripe_transfer_id, status, created_at")
        .eq("job_id", job.id)
        .eq("helper_id", helperId);
      if (ledgerReadErr) {
        // Fail closed: without the ledger we can't rule out a prior transfer.
        console.error(`[process-scheduled-payouts] payout_transfers read failed for job ${job.id}:`, ledgerReadErr);
        results.push({ job_id: job.id, status: "ledger_read_error", error: ledgerReadErr.message });
        jobDefect(job.id, `payout_transfers read ${job.id}: ${ledgerReadErr.message}`);
        continue;
      }
      const blockingPayout = (ledgerRows ?? []).find((r) =>
        r.stripe_transfer_id !== null && ["pending", "paid", "reversed"].includes(r.status)
      );
      if (blockingPayout) {
        // ── Heal the split state instead of skipping past it forever ────────
        //
        // Skipping is right about the TRANSFER — the money is out, do not send
        // again. It was wrong about the job, and that is TC-008: a transfer
        // settled, the follow-up flip died on a transient `57014 statement
        // timeout`, and from then on every run reached exactly this line,
        // logged "already exists; skipping", and left the job reading
        // 'payout_pending' with the helper already paid. The cron reported
        // itself healthy while the split state was reachable only by
        // hand-written SQL.
        //
        // So a single-helper job with a settled transfer gets its missing flip
        // completed here. Stripe is never touched. The flip is guarded on the
        // releasable set — which includes 'released' — so a job that is already
        // fine matches its one row and nothing changes.
        //
        // The fee columns are deliberately NOT written: this path never
        // resolved the tier, and a guess would overwrite the numbers the paid
        // transfer was actually built from.
        //
        // A group job heals only through crewReadyToRelease, which reads the
        // WHOLE roster's ledger (this branch sees one member's row in
        // isolation; healing off it would release a job that still owes N-1
        // helpers). It is what retries a crew whose every member was paid but
        // whose refund of the rest, or whose flip, failed on the last member's
        // run: before it, nothing ever asked again and the job sat
        // payout_pending with its poster's refund unsent.
        // Never on an early target: its crew is not finished (JOBS-3).
        if (job.is_group_job && !early && !crewSettled.has(job.id)) {
          const settle = await crewReadyToRelease({ job, paymentIntentId, isPifFunded, giftAppliedCents, capturedCents, stripeFeeCents, stripeFeeActual, jobTaxableCents, cardLegTestMode, stripe });
          if (settle.ready && await closeCrewDecision(job, settle)) {
            const healed = await flipJobToReleased(supabaseAdmin, job.id);
            if (healed.ok) {
              crewSettled.add(job.id);
              console.log(`[process-scheduled-payouts] every paid member of crew job ${job.id} was already paid; completed its settlement and release.`);
              results.push({ job_id: job.id, status: "already_transferred", transfer_id: blockingPayout.stripe_transfer_id, healed: true });
              continue;
            }
            if (!healed.zeroRow) {
              jobDefect(job.id, `crew already-transferred heal ${job.id}: ${healed.message}`);
            }
          }
        }
        if (!job.is_group_job) {
          const healed = await flipJobToReleased(supabaseAdmin, job.id);
          if (healed.ok) {
            console.log(`[process-scheduled-payouts] Payout already exists for job ${job.id} (${blockingPayout.stripe_transfer_id}/${blockingPayout.status}); completed the missing status flip.`);
            results.push({ job_id: job.id, status: "already_transferred", transfer_id: blockingPayout.stripe_transfer_id, healed: true });
            continue;
          }
          // A zero-row match here is the ordinary case, not a fault: the job is
          // already 'released', or it was refunded / charged back and this
          // ledger row is history. Only a real DB failure is worth recording.
          if (!healed.zeroRow) {
            console.error(`[process-scheduled-payouts] job ${job.id} has transfer ${blockingPayout.stripe_transfer_id} but the status flip failed: ${healed.message}`);
            jobDefect(job.id, `already-transferred heal ${job.id}: ${healed.message}`);
          }
        }
        console.log(`[process-scheduled-payouts] Payout already exists for job ${job.id} (${blockingPayout.stripe_transfer_id}/${blockingPayout.status}); skipping.`);
        results.push({ job_id: job.id, status: "already_transferred", transfer_id: blockingPayout.stripe_transfer_id });
        continue;
      }

      // ── Live payout gate (lead, 2026-10-23) ──
      // Stripe rejected the platform and every connected account; prod gets
      // no Connect events (Q876), so the cached gate on profiles can read
      // payable when Stripe says otherwise. Before ANY claim or transfer, one
      // live read must say the account is payable; anything else (not
      // payable, rejected, gone, or a read that failed: "cannot verify") HOLDS
      // this payout without calling transfers.create. Nothing is claimed or
      // written for the job, so it stays payout_pending and the next run asks
      // again. A rejected or gone account also closes the cached gate
      // (towards false only), and ops hear once a day per Helpr.
      // After the already-transferred check on purpose: a transfer that went
      // out still heals its flip whatever the account reads now.
      // Adopt BEFORE the gate (Q2407, as chargebackClawback does): an orphaned
      // claim whose transfer Stripe already holds is money that went out, so
      // it is recorded whatever the account reads now; only a NEW transfer
      // waits for a payable account. Asked only when this Helpr's ledger holds
      // an open claim (no extra Stripe reads on the ordinary payout). Anything
      // but an unmistakable adopt (clear, conflict, in flight, a failed read)
      // falls to the gate; the check below runs again, fresh, before the claim.
      let adoptBeforeGate = false;
      if (classifyLedger((ledgerRows ?? []) as LedgerRow[]).openClaim) {
        const peek = await checkUnrecordedTransfers(supabaseAdmin, stripe, {
          jobId: job.id,
          helperId,
          stripeAccountId: helperProfile.stripe_account_id,
          amountCents: roundPayoutDownCents(unroundedPayoutCents),
        });
        adoptBeforeGate = peek.kind === "adopt";
      }
      {
        const live = adoptBeforeGate ? { held: false as const } : await holdUnlessPayable({
          stripe,
          supabaseAdmin,
          helperId,
          accountId: helperProfile.stripe_account_id as string,
          fn: "process-scheduled-payouts",
          what: "the scheduled payout",
          then: "It is tried again on the next run.",
          seed: seedJobIds.has(job.id),
          fields: { job_id: job.id, amount: formatPayoutDollars(helperPayout) },
          cache: liveGates,
        });
        if (live.held) {
          results.push({ job_id: job.id, status: "payee_not_payable", gate: live.kind, reason: live.reason });
          await tellHelprPayIsDelayed(supabaseAdmin, { helperId, job, why: payDelayWhyForGate(live.kind), source: "process-scheduled-payouts" });
          // A read that failed for an unknown reason is worth a red run; a
          // known not-payable account or a refused platform is a held payout,
          // already told to ops.
          if (live.defect) jobDefect(job.id, `${job.id}: ${live.defect}`);
          continue;
        }
      }

      // ── Onboarding-fee claim (deferred to HERE, immediately before the
      // transfer) ──
      // Every viability `continue` above (no Connect account, no/failed PI,
      // verify error, ledger read error, already-transferred) runs BEFORE
      // this point, so a skip can no longer orphan the claim. Race-safe
      // atomic claim: the conditional `.eq("onboarding_fee_paid", false)`
      // guarantees exactly one concurrent path (this cron, release-payout,
      // or create-payment) wins the $2. From here the ONLY post-claim exits
      // are the `helperPayout <= 0` guard and the transfer-failure catch —
      // both roll the claim back.
      if (!helperProfile.onboarding_fee_paid && onboardingFeeCents > 0) {
        const { data: claimed, error: claimErr } = await supabaseAdmin
          .from("profiles")
          .update({
            onboarding_fee_paid: true,
            onboarding_fee_charged_at: new Date().toISOString(),
          })
          .eq("user_id", helperId)
          .eq("onboarding_fee_paid", false)
          .select("user_id");
        if (claimErr) {
          // Fail closed BEFORE the transfer — treating a failed claim as
          // "lost the race" would silently skip collecting the fee forever.
          console.error(`[process-scheduled-payouts] onboarding-fee claim failed for ${helperId} (job ${job.id}):`, claimErr);
          results.push({ job_id: job.id, status: "onboarding_fee_claim_error", error: claimErr.message });
          jobDefect(job.id, `onboarding-fee claim ${job.id}: ${claimErr.message}`);
          continue;
        }
        if (claimed && claimed.length > 0) {
          // Owner 2026-10-30: on the giveaway the fee comes out of Louisiana Helpr's
          // $10, not the winner's $50: $8 commission + $2 setup fee, same transfer.
          if (isGiveawayFixedPayJob(job)) {
            unroundedPayoutCents += onboardingFeeCents;
            ledgerCommissionCents -= onboardingFeeCents;
          }
          if (roundPayoutDownCents(unroundedPayoutCents - onboardingFeeCents) <= 0) {
            // Claim succeeded but this payout is too small to cover the fee.
            // Roll the claim back and skip so the flag doesn't lie, and a
            // future (larger) payout — or manual reconciliation — collects it.
            const { error: rollbackErr } = await supabaseAdmin
              .from("profiles")
              .update({ onboarding_fee_paid: false, onboarding_fee_charged_at: null })
              .eq("user_id", helperId);
            if (rollbackErr) {
              console.error(
                `CRITICAL: [process-scheduled-payouts] payout too small AND onboarding-fee rollback failed for ${helperId} (job ${job.id}) — onboarding_fee_paid is incorrectly true but the fee was NOT collected; manual reconciliation needed:`,
                rollbackErr,
              );
            }
            results.push({ job_id: job.id, status: "payout_below_onboarding_fee", skipped: true });
            continue;
          }
          onboardingFeeDollars = onboardingFeeCents / 100;
          helperPayout = roundPayoutDownCents(unroundedPayoutCents - onboardingFeeCents) / 100;
          owesOnboardingFee = true;
        }
        // else: lost the race — flag flipped between read and claim. Don't deduct.
      }

      // Un-claim the one-time onboarding fee if THIS target claimed it. Every
      // post-claim exit that moves no money must call this, or the retry reads
      // the flag as already-paid and the $2 is silently lost forever.
      // Q2082 (b): what this payout withheld for a Helpr-fault card fee (below).
      let helprFaultFeeCents = 0;
      const rollBackOnboardingFeeClaim = async (opts: { transferMayExist?: boolean; keepHelprFaultFee?: boolean } = {}) => {
        // The Helpr-fault card fee taken below goes back on the same exits, except a transfer error that may have
        // moved money (Q2204, below).
        if (helprFaultFeeCents > 0 && !opts.transferMayExist && !opts.keepHelprFaultFee) await restoreHelprFaultFee(supabaseAdmin, helperId, job.id, "process-scheduled-payouts");
        // Lead 11-02: the one-time setup fee too stays claimed when the transfer may exist (a timeout may have
        // sent it with the fee held back; un-claimed, the next payout would take the fee again).
        if (!owesOnboardingFee || opts.transferMayExist) return;
        const { error: unclaimErr } = await supabaseAdmin
          .from("profiles")
          .update({ onboarding_fee_paid: false, onboarding_fee_charged_at: null })
          .eq("user_id", helperId);
        if (unclaimErr) {
          console.error(
            `CRITICAL: [process-scheduled-payouts] payout did not proceed AND onboarding-fee un-claim failed for ${helperId} (job ${job.id}) — onboarding_fee_paid is incorrectly true but the fee was NOT collected; manual reconciliation needed:`,
            unclaimErr,
          );
        }
      };

      // ── Step 4b: HARD CAP — never transfer more than the escrow was funded with ──
      //
      // `jobs.budget` is writable by the poster under RLS while
      // `payment_status` is still 'unpaid', and the Checkout Session freezes its
      // amount at creation — so a poster can pay a $10 session, raise the
      // budget, and this cron would compute the payout from the raised figure.
      //
      // `release-payout` and `execute-dispute-split` have carried this
      // assertion for some time. This function — the one that pays MOST jobs,
      // on the normal schedule — did not, and `source_transaction` below is not
      // a substitute: it is deliberately omitted for gift-funded jobs, because
      // there is no charge to draw from. On that path this check is the only
      // thing standing between a raised budget and an uncapped transfer out of
      // the platform's own balance.
      //
      // It runs BEFORE the claim (docs/OPEN.md LOW-7): every input is final
      // by here, and an exit after claimPayout left a pending claim row with a
      // null transfer id that nothing settled or failed — an orphan the next
      // run's classifyLedger resumes and checkUnrecordedTransfers must reason
      // about. Refusing before the INSERT leaves the ledger untouched.
      //
      // The gift leg counts toward the cap: it is real value leaving the
      // platform, denominated in credit rather than dollars.
      // Q1728: less the sales tax the capture holds: tax is never payout headroom.
      const escrowValueCents = capturedCents - capturedTaxCents + giftAppliedCents;
      // The transfer: whole dollars after the onboarding fee, less the exact
      // Helpr-fault debt (Q2165), the same figure helperPayout holds.
      // Q2172 (c): the Helpr-fault debt comes off after the claim (below).
      let payoutCents = roundPayoutDownCents(unroundedPayoutCents - (owesOnboardingFee ? onboardingFeeCents : 0));
      if (payoutCents > escrowValueCents) {
        console.error(
          `[process-scheduled-payouts] REFUSING: payout ${payoutCents}c exceeds escrow ${escrowValueCents}c ` +
            `(captured ${capturedCents}c + gift ${giftAppliedCents}c) for job ${job.id}`,
        );
        await rollBackOnboardingFeeClaim();
        await postSlackOpsAlert({
          kind: "custom",
          seed: seedJobIds.has(job.id),
          severity: "critical",
          title: "Scheduled payout blocked — exceeds captured escrow",
          message:
            "A scheduled payout computed to more than the escrow was funded with. Nothing moved. " +
            "The job's budget may have been altered after checkout.",
          fields: {
            job_id: job.id,
            helper_id: helperId,
            payout_cents: payoutCents,
            captured_cents: capturedCents,
            gift_applied_cents: giftAppliedCents,
          },
        });
        results.push({
          job_id: job.id,
          status: "exceeds_captured_escrow",
          payout_cents: payoutCents,
          escrow_cents: escrowValueCents,
        });
        // A defect, not an outcome: a payout that should have been payable and
        // was not means something upstream is wrong, and it must not answer 2xx.
        jobDefect(job.id,
          `payout ${payoutCents}c exceeds escrow ${escrowValueCents}c for job ${job.id}`,
        );
        continue;
      }

      // ── Claim the payout BEFORE calling Stripe ──────────────────────────
      // The ledger read above cannot close the race the comment at Step 4
      // claims it closes. This cron and release-payout target the same jobs
      // with DIFFERENT Stripe idempotency keys, so both would send; an unlocked
      // SELECT can only lose that race. The INSERT below is arbitrated by the
      // partial unique index on (job_id, helper_id) over the live statuses
      // (migration 20260831190418) — exactly one runner gets the row and the
      // rest stop here rather than at the Stripe call. The same row is what
      // records a FAILED attempt, which nothing in this function ever wrote.
      const claimAmountCents = payoutCents;

      // ── Ask Stripe first: a transfer for this job the ledger does not record ──
      // (round-5 lh-money-escrow review, HIGH). release-payout shares this
      // claim row but not this function's idempotency key: a claim it orphaned
      // after its transfer went out was resumed here under `scheduled-payout-*`
      // — a second real transfer. `checkUnrecordedTransfers` (shared with
      // release-payout) adopts one unmistakable match for an orphaned claim and
      // refuses anything else, paging. Fails closed.
      const unrecorded = await checkUnrecordedTransfers(supabaseAdmin, stripe, {
        jobId: job.id,
        helperId,
        stripeAccountId: helperProfile.stripe_account_id,
        amountCents: claimAmountCents,
      });
      if (unrecorded.kind === "error") {
        console.error(`[process-scheduled-payouts] unrecorded-transfer check failed for job ${job.id}: ${unrecorded.message}`);
        await rollBackOnboardingFeeClaim();
        results.push({ job_id: job.id, status: "transfer_check_error", error: unrecorded.message });
        jobDefect(job.id, `unrecorded-transfer check ${job.id}: ${unrecorded.message}`);
        continue;
      }
      if (unrecorded.kind === "inflight") {
        await rollBackOnboardingFeeClaim();
        results.push({ job_id: job.id, status: "already_claimed", detail: "another payout run is mid-transfer" });
        continue;
      }
      if (unrecorded.kind === "conflict") {
        console.error(`[process-scheduled-payouts] REFUSING job ${job.id}: Stripe shows ${unrecorded.transferIds.join(", ")} with no payout_transfers row`);
        // Q2172 (a): the transfer at Stripe may be an earlier run's, sent with this
        // job's Helpr-fault deduction held back (take_helpr_fault_fee answers per job):
        // keep the deduction, or the next payout takes the debt again.
        await rollBackOnboardingFeeClaim({ keepHelprFaultFee: true });
        await postSlackOpsAlert({
          kind: "money_at_risk",
          seed: seedJobIds.has(job.id),
          severity: "critical",
          title: "Scheduled payout refused — a transfer for this job is at Stripe with no ledger row",
          message: `Job ${job.id} is due a payout, but Stripe shows ${unrecorded.transferIds.join(", ")} in its transfer group and payout_transfers does not record it. No second transfer was sent; reconcile the ledger against Stripe by hand.`,
          fields: { job_id: job.id, helper_id: helperId, transfer_ids: unrecorded.transferIds.join(", ") },
        });
        results.push({ job_id: job.id, status: "unrecorded_transfer_at_stripe", transfer_ids: unrecorded.transferIds });
        jobDefect(job.id, `job ${job.id}: unrecorded Stripe transfer ${unrecorded.transferIds.join(", ")} — payout refused`);
        continue;
      }

      const claim = await claimPayout(supabaseAdmin, {
        jobId: job.id,
        helperId,
        amountCents: claimAmountCents,
        platformFeeCents: ledgerCommissionCents,
        stripeAccountId: helperProfile.stripe_account_id,
        initiatedBy: "system",
        // Q1520: what this payout withholds (onboarding fee, round-down remainder).
        metadata: {
          source: "scheduled_payout",
          ...payoutWithheldMetadata(unroundedPayoutCents, owesOnboardingFee ? onboardingFeeCents : 0, claimAmountCents, helprFaultFeeCents),
        },
        // NO ledgerRows: it must READ FRESH (lh-money-escrow review, HIGH-1).
        // The `ledgerRows` above were read at the top of this iteration, before
        // the Stripe round-trips and the unrecorded-transfer check. A claim
        // that a concurrent run settled in that window still reads 'pending'
        // with a NULL transfer id in the stale snapshot, so classifyLedger
        // called it an orphaned `openClaim`, claimPayout SKIPPED its INSERT (so
        // the payout_transfers_one_live_per_job_helper unique index never
        // fired), and this run made a SECOND transfer under a different
        // idempotency key. Passing no snapshot makes claimPayout re-read the
        // same query under the claim it is about to take.
        // Q1211: this batch read its due jobs once, at the top; a refund or
        // cancel that landed since stops the transfer here.
        // An early crew-member payout (JOBS-3) runs on a job still under way,
        // whose money is held as 'escrow' (or 'payout_pending' not yet due):
        // the claim re-reads the job expecting the state the due list saw.
        expectPaymentStatus: early ? String(job.payment_status) : "payout_pending",
      });
      if (claim.kind === "error" && isPayoutHeldRefusal(claim.message)) {
        // Q764: a hold landed after the check at the top of this loop and the
        // payout_transfers trigger refused the claim. An outcome, like the
        // check itself: no transfer, no defect, retried after release.
        await rollBackOnboardingFeeClaim();
        results.push({ job_id: job.id, status: PAYOUT_HELD_CODE, skipped: true });
        continue;
      }
      if (claim.kind === "error") {
        console.error(`[process-scheduled-payouts] payout claim failed for job ${job.id} / helper ${helperId}: ${claim.message}`);
        await rollBackOnboardingFeeClaim();
        results.push({ job_id: job.id, status: "claim_error", error: claim.message });
        jobDefect(job.id, `payout claim ${job.id}: ${claim.message}`);
        continue;
      }
      if (claim.kind === "blocked") {
        console.log(`[process-scheduled-payouts] payout not claimed for job ${job.id} / helper ${helperId}: ${claim.reason}`);
        await rollBackOnboardingFeeClaim();
        // Q1211: a refund or cancel moved the job during this run. An outcome
        // (the refund won), not a defect and not someone else's claim.
        results.push({ job_id: job.id, status: claim.jobMoved ? "job_moved_on" : "already_claimed", detail: claim.reason });
        continue;
      }
      const failedCount = claim.failedCount;
      // Adopting (see the check above): the orphaned claim this run resumed is
      // the one whose transfer Stripe already holds.
      const adoptedTransferId = unrecorded.kind === "adopt" && claim.resumed && claim.claimId === unrecorded.claimId
        ? unrecorded.transferId
        : null;
      if (unrecorded.kind === "adopt" && !adoptedTransferId) {
        await rollBackOnboardingFeeClaim();
        results.push({ job_id: job.id, status: "already_claimed", detail: "claim changed while verifying prior transfers" });
        continue;
      }

      // Q2082 (b), owner 2026-10-18 ("J4"): the card cost of a full refund this
      // Helpr was ruled at fault for (and Q2245's lapsed-visit card fee) comes
      // out of this payout (what keeps it at $1 or more; the rest waits for the
      // next one). Taken once per job, shared with release-payout
      // (_shared/helprFaultFee.ts). Fails closed.
      // Q2172 (c), lead 11-02 (C1): taken only AFTER this run holds the claim; a
      // resumed or adopted claim never takes again, it reads what that claim
      // recorded and clamps the booking to it.
      // Owner 2026-10-30: the giveaway sends exactly $50, so a debt waits for the next payout.
      if (!isGiveawayFixedPayJob(job)) {
        const take = claim.resumed
          ? await resumedClaimHelprFaultFee(supabaseAdmin, helperId, job.id, claim.claimId)
          : await takeHelprFaultFee(
            supabaseAdmin, helperId, job.id,
            helprFaultFeeCapCents(unroundedPayoutCents - (owesOnboardingFee ? onboardingFeeCents : 0)),
          );
        if (take.error !== undefined) {
          console.error(`[process-scheduled-payouts] Helpr-fault card fee read failed for job ${job.id}: ${take.error}`);
          // Nothing was sent: a fresh claim is released and anything a capped retry booked goes back.
          if (!claim.resumed) {
            await releaseClaimAndRestoreFaultFee(supabaseAdmin, claim.claimId, helperId, job.id, `helpr-fault fee: ${take.error}`, "process-scheduled-payouts");
          }
          await rollBackOnboardingFeeClaim();
          results.push({ job_id: job.id, status: "helpr_fault_fee_error", error: take.error });
          jobDefect(job.id, `helpr-fault fee ${job.id}: ${take.error}`);
          continue;
        }
        if (take.cents > 0) {
          helprFaultFeeCents = take.cents;
          // Q2165 (owner 2026-10-19): whole dollars first, then the debt off
          // in exact cents, so what is withheld is exactly what is booked.
          helperPayout = (roundPayoutDownCents(unroundedPayoutCents - (owesOnboardingFee ? onboardingFeeCents : 0)) - helprFaultFeeCents) / 100;
          payoutCents = roundPayoutDownCents(unroundedPayoutCents - (owesOnboardingFee ? onboardingFeeCents : 0)) - helprFaultFeeCents;
        }
        if (!claim.resumed && take.cents > 0) {
          const stamped = await stampClaimHelprFaultFee(supabaseAdmin, claim.claimId, {
            amountCents: payoutCents,
            metadata: {
              source: "scheduled_payout",
              ...payoutWithheldMetadata(unroundedPayoutCents, owesOnboardingFee ? onboardingFeeCents : 0, payoutCents, take.cents),
            },
          });
          if (!stamped.ok) {
            console.error(`[process-scheduled-payouts] could not record the Helpr-fault fee on claim ${claim.claimId} for job ${job.id}: ${stamped.message}`);
            await releaseClaimAndRestoreFaultFee(supabaseAdmin, claim.claimId, helperId, job.id, `helpr-fault fee stamp: ${stamped.message}`, "process-scheduled-payouts");
            helprFaultFeeCents = 0;
            await rollBackOnboardingFeeClaim();
            results.push({ job_id: job.id, status: "helpr_fault_fee_error", error: stamped.message });
            jobDefect(job.id, `helpr-fault fee stamp ${job.id}: ${stamped.message}`);
            continue;
          }
        }
      }

      // ── Step 5: Transfer to helper (charge is confirmed captured) ──
      try {
        const transferParams: any = {
          amount: payoutCents,
          currency: "usd",
          destination: helperProfile.stripe_account_id,
          // Group all charges/transfers for this job so Stripe Dashboard
          // reconciliation and reporting shows them together. Mirrors the
          // transfer_group set by release-payout for admin-triggered payouts;
          // without this, cron-path transfers appear unlinked in the dashboard.
          transfer_group: `job_${job.id}`,
          metadata: {
            job_id: job.id,
            helper_id: helperId,
            scheduled_payout: "true",
            // Audit trail: $2 (or configured) one-time account setup fee deducted from this transfer.
            // The platform retains the fee on its Stripe balance — no separate charge needed because
            // the gross was already captured at job funding and we're transferring the net.
            onboarding_fee_cents: owesOnboardingFee ? String(onboardingFeeCents) : "0",
            onboarding_fee_first_payout: owesOnboardingFee ? "true" : "false",
            // Q2082 (b): always written ("0" when none), never spread (Q343).
            helpr_fault_fee_cents: String(helprFaultFeeCents),
          },
        };

        // Link to source charge for clean reporting — use PI from Step 3.
        // Gift-card-funded jobs are funded from the platform's prepaid balance
        // (the donation was captured at donate time), so there is NO per-job
        // charge to link. Setting source_transaction here would cap the
        // transfer at that (nonexistent/zero) charge — so skip it for gift cards and
        // let the transfer draw from the platform balance.
        if (!isPifFunded && paymentIntentId) {
          try {
            const piForCharge = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] });
            if (piForCharge.latest_charge) {
              transferParams.source_transaction = typeof piForCharge.latest_charge === "string"
                ? piForCharge.latest_charge
                : piForCharge.latest_charge.id;
            }
          } catch (e) {
            console.warn("Could not link charge:", e);
          }
        }

        // Idempotency key prevents double-pay if the cron fires twice before
        // the first run's payment_status flip is visible (overlapping runs,
        // retry on timeout). Stripe returns the existing transfer on a
        // duplicate call with the same key instead of creating a new one.
        // Salt the key with the count of prior FAILED attempts: Stripe's
        // idempotency window (~24h) replays the ORIGINAL response for a key —
        // including a failed transfer. When transferFailed resets the job to
        // payout_pending for retry, an unsalted key would replay the same
        // failure, yet the code below would still flip the job "released" and
        // send a false "Payout sent!" notification. A fresh key per retry
        // makes the retry a real new transfer attempt. First attempt keeps
        // the legacy unsalted key so in-flight dedupe against older runs holds.
        // Group jobs add the helper id to the key: every roster member is a
        // DISTINCT transfer, so sharing one job-scoped key would make Stripe
        // return the first helper's transfer for all of them and only one
        // person would actually be paid. Single-helper jobs keep the exact
        // legacy key so in-flight dedupe against older runs still holds.
        const payoutKeyBase = job.is_group_job
          ? `scheduled-payout-${job.id}-${helperId}`
          : `scheduled-payout-${job.id}`;
        const idempotencyKey = failedCount > 0
          ? `${payoutKeyBase}-r${failedCount}`
          : payoutKeyBase;
        // Q2176: an adopted transfer already moved its own amount; the ledger settle and the dispute stamp
        // record what Stripe sent, never this run's recompute.
        if (adoptedTransferId && unrecorded.kind === "adopt") payoutCents = unrecorded.amountCents;
        const transfer = adoptedTransferId
          ? { id: adoptedTransferId }
          : await stripe.transfers.create(transferParams, {
            idempotencyKey,
          });
        console.log(`Payout: $${helperPayout.toFixed(2)} to helper ${helperId} for job ${job.id} (onboarding fee deducted: $${onboardingFeeDollars.toFixed(2)})`);

        // Write the payout_transfers ledger row immediately after the transfer
        // and BEFORE the payment_status flip. Without this, a crash between
        // stripe.transfers.create() and jobs.update() below leaves the job in
        // 'payout_pending' with no ledger row. On the next cron run,
        // release-payout's duplicate-transfer guard (which queries
        // payout_transfers) finds nothing and issues a second Stripe transfer
        // under a different idempotency key — doubling the payout.
        // Insert as "paid" immediately: Stripe marketplace transfers settle
        // synchronously on creation. The transfer.created webhook handler also
        // tries to flip this row from "pending" → "paid", but it can fire before
        // this insert executes, leaving the row stuck at "pending" forever with no
        // future event to fix it. Inserting as "paid" upfront eliminates that race.
        // Settle the claim taken before the call. Same reason it is stamped
        // "paid" straight away: Stripe marketplace transfers settle
        // synchronously, and the `transfer.created` webhook that would flip
        // pending → paid can fire before this UPDATE runs — a webhook that
        // finds nothing to update is a no-op no future event repairs.
        const settled = await settleClaim(supabaseAdmin, claim.claimId, {
          stripeTransferId: transfer.id,
          amountCents: payoutCents,
          platformFeeCents: ledgerCommissionCents,
          stripeAccountId: helperProfile.stripe_account_id,
          metadata: {
            source: "scheduled_payout",
            ...payoutWithheldMetadata(unroundedPayoutCents, owesOnboardingFee ? onboardingFeeCents : 0, payoutCents, helprFaultFeeCents),
          },
        });
        if (!settled.ok) {
          // The transfer succeeded in Stripe but the ledger does not say so —
          // a financial reconciliation gap requiring a human. The claim row
          // still exists and still holds the (job, helper) lock, so this
          // cannot become a double transfer; it just cannot resolve itself.
          console.error(
            `[process-scheduled-payouts] Ledger settle failed for job ${job.id} (transfer ${transfer.id}): ${settled.message}`,
          );
          jobDefect(job.id, `ledger settle ${job.id}: ${settled.message}`);
          await postSlackOpsAlert({
            kind: "payout_failed",
            seed: seedJobIds.has(job.id),
            severity: "critical",
            title: "Scheduled payout — transfer sent but payout_transfers ledger write FAILED",
            message: `A Stripe transfer succeeded for job ${job.id} but its payout_transfers claim row could not be stamped paid with the transfer id. The transfer exists in Stripe but the ledger does not record it — reconcile manually.`,
            fields: {
              "Job ID": job.id,
              "Transfer ID": transfer.id,
              "Amount": `$${helperPayout.toFixed(2)}`,
              "Helper ID": helperId,
              "Claim row": claim.claimId,
              "DB error": settled.message.slice(0, 200),
            },
          });
        }

        // On a group job, only the payout that completes the ROSTER may flip the
        // job to "released". The cron selects on payment_status = 'payout_pending',
        // so flipping after the first helper would drop the job out of the queue
        // and any roster member who still needed a retry would never be paid
        // again. Count paid ledger rows (this helper's row was just inserted
        // above) and hold the job open until every slot is settled.
        // On a group job, only the payout that completes the ROSTER may flip the
        // job to "released". The cron selects on payment_status = 'payout_pending',
        // so flipping after the first helper would drop the job out of the queue
        // and any roster member who still needed a retry would never be paid
        // again. crewReadyToRelease counts paid ledger rows (this helper's row
        // was just inserted above), refunds what no paid member is owed, and
        // holds the job open until every slot is settled.
        let allRosterPaid = true;
        let crewSettle: Awaited<ReturnType<typeof crewReadyToRelease>> | null = null;
        if (job.is_group_job && early) {
          // JOBS-3: an early member payout never refunds, closes a decision
          // or releases the job; the normal pass settles the crew once.
          allRosterPaid = false;
        } else if (job.is_group_job && crewSettled.has(job.id)) {
          // Settled (refund, flip, dispute close) earlier in THIS run: once.
          allRosterPaid = false;
        } else if (job.is_group_job) {
          crewSettle = await crewReadyToRelease({ job, paymentIntentId, isPifFunded, giftAppliedCents, capturedCents, stripeFeeCents, stripeFeeActual, jobTaxableCents, cardLegTestMode, stripe });
          // The decision is closed before the flip (review M4): a failed close
          // keeps the job payout_pending for the next run to retry.
          allRosterPaid = crewSettle.ready && await closeCrewDecision(job, crewSettle);
        }

        // The money is out. This write used to be a bare `.eq("id", job.id)`
        // with no `.select("id")` and no state precondition, which is two bugs
        // in one line:
        //
        //   1. a zero-row match returns `{ data: [], error: null }`, so a job
        //      whose payment_status had moved under us stayed in payout_pending
        //      forever while the run reported success and Stripe had paid;
        //   2. with no precondition it would happily overwrite a webhook-set
        //      'chargeback' with 'released' — paying out and then marking as
        //      settled a job the bank has already clawed back. That is the
        //      exact hazard auto-release-payment:195-198 documents and guards
        //      against on the escrow side, and this path had no such guard.
        //
        // Now it mirrors execute-dispute-split:879-885: explicit allowed
        // states, `.select("id")`, and a zero-row branch that alerts.
        // `helper_fee_percent` and `platform_fee_amount` are PER-HELPER values
        // on a row that a group job shares between N of them. This flip runs on
        // whichever roster member happened to settle last, so stamping them on a
        // group job wrote one arbitrary helper's tier rate onto everybody's job
        // — and `helperEarnings.ts` treats the frozen percent as the authority
        // on exactly those rows (`shares !== 1`), so an Elite helper's card
        // would quote a free-tier helper's 12% (or, worse, the reverse: a
        // displayed take-home HIGHER than the transfer, the one thing
        // `JobPrice.tsx` says must never happen). The truth is already per-helper
        // in `payout_transfers`; leave the shared row's escrow-time stamp alone
        // rather than overwriting it with a number that is right for one of N.
        const releaseFields: Record<string, unknown> = { payment_status: "released" };
        if (!job.is_group_job) {
          releaseFields.helper_fee_percent = jobHelperFeePercent;
          releaseFields.platform_fee_amount = jobHelprCommissionDollars(job, perHelperBudget, jobHelperFeePercent, urgentShare);
        }
        // The retry is not optional here. This exact write, on the sibling
        // path, came back `57014 canceling statement due to statement timeout`
        // and stranded a real $22.00 payout (TC-008) — not because the
        // statement was slow (~22ms measured) but because the project was
        // momentarily saturated and `authenticator` carries an 8s
        // statement_timeout. `flipJobToReleased` retries that class and that
        // class only; a zero-row match still alarms on the first attempt,
        // because it means a refund or chargeback moved the row and no amount
        // of retrying can or should change the answer.
        const flip: FlipResult = allRosterPaid
          ? await flipJobToReleased(supabaseAdmin, job.id, releaseFields)
          : { ok: true };
        // Q153: a closed dispute (decided + executed) whose transfer is sent
        // here must say so on its row. Normally unreachable — the job query
        // excludes disputed_at IS NOT NULL — but that marker has been cleared
        // by paths that never set it (see the holds comment above), and on
        // that job this cron IS the payer and the dispute would read $0.00. Stamp the transfer where nothing
        // is recorded (never over a stamp). Single-helper jobs only: a group
        // job's one dispute row cannot hold N transfers. Non-fatal, and AFTER the
        // flip so it never delays the critical write.
        if (!job.is_group_job) {
          const disputeStamp = await stampDisputePayout(supabaseAdmin, {
            jobId: job.id,
            transferId: transfer.id,
            helperCents: payoutCents, // exactly the transfer amount above
          });
          if (disputeStamp.outcome === "error") {
            console.error(
              `[process-scheduled-payouts] transfer ${transfer.id} paid job ${job.id} but its dispute row could not be stamped: ${disputeStamp.message}`,
            );
            jobDefect(job.id, `dispute stamp ${job.id}: ${disputeStamp.message}`);
          } else if (disputeStamp.outcome === "raced") {
            console.warn(
              `[process-scheduled-payouts] dispute ${disputeStamp.disputeId} was stamped by another writer first; its stamp was kept`,
            );
          }
        }

        if (!flip.ok) {
          const zeroRow = flip.zeroRow;
          // The Stripe transfer already succeeded — throwing here would wrongly
          // mark this job as transfer_failed. Log critically and alert ops so
          // the row can be reconciled by hand.
          console.error(
            `[process-scheduled-payouts] CRITICAL: transfer sent but jobs.update ${zeroRow ? "matched ZERO rows (payment_status left the releasable set — chargeback or refund?)" : `failed after ${flip.attempts} attempts`} for job ${job.id}:`,
            flip.message,
          );
          jobDefect(job.id,
            `job release flip ${job.id}: ${flip.message}`,
          );
          await postSlackOpsAlert({
            kind: "payout_failed",
            seed: seedJobIds.has(job.id),
            severity: "critical",
            title: "Payout status flip failed — manual fix required",
            message: zeroRow
              ? `Transfer sent to helper for job ${job.id} but \`payment_status\` was no longer in {payout_pending, released}, so the flip matched zero rows. The helper has been paid on a job that may have been charged back or refunded underneath this run. Reconcile immediately — do NOT simply set it to released.`
              : `Transfer sent to helper for job ${job.id} but \`payment_status\` could not be flipped to "released". Job is stuck in payout_pending — requires manual DB update.`,
            fields: {
              "Job ID": job.id,
              "Helpr ID": helperId,
              Amount: `$${helperPayout.toFixed(2)}`,
              Error: flip.message.slice(0, 200),
            },
            link: "https://www.louisianahelpr.com/admin?view=payouts",
          });
        }

        if (job.is_group_job && allRosterPaid && flip.ok && crewSettle) {
          crewSettled.add(job.id);
        }

        // Note: the onboarding-fee flag was already flipped atomically
        // above, before the transfer ran, so no follow-up write is needed
        // here. Leaving this comment as a marker for the prior pattern.

        const feeParts = [
          // Not on the giveaway: its setup fee came out of Louisiana Helpr's share, not the winner's $50.
          owesOnboardingFee && !isGiveawayFixedPayJob(job) ? `one-time $${onboardingFeeDollars.toFixed(2)} account setup fee deducted` : "",
          helprFaultFeeDeductedClause(helprFaultFeeCents),
        ].filter(Boolean);
        const feeNote = feeParts.length > 0 ? ` (${feeParts.join("; ")})` : "";
        // FTU-0547: ONE payout notice. When this run's flip released the job, the jobs trigger
        // (notify_on_payment_escrowed) already wrote "Payout released" with the amount for this Helpr; a second
        // "Payout sent" for the same money is the double release-payout removed for the same reason. The fee
        // clause, which only this run knows, goes onto that row instead. No trigger row (a crew member paid
        // before the last one, or the job was already released): "Payout sent" is the notice.
        const { data: releasedRows, error: releasedErr } = await supabaseAdmin
          .from("notifications")
          .select("id, message")
          .eq("user_id", helperId)
          .eq("job_id", job.id)
          .eq("title", "Payout released")
          .gte("created_at", runStartedIso)
          .order("created_at", { ascending: false })
          .limit(1);
        const triggerRow = !releasedErr && Array.isArray(releasedRows) && releasedRows.length > 0
          ? releasedRows[0] as { id: string; message: string | null }
          : null;
        if (triggerRow) {
          const msg = String(triggerRow.message ?? "");
          if (feeNote && msg.includes(" is on its way to your bank.")) {
            const { error: feeErr } = await supabaseAdmin
              .from("notifications")
              .update({ message: msg.replace(" is on its way to your bank.", ` is on its way to your bank${feeNote}.`) })
              .eq("id", triggerRow.id);
            if (feeErr) console.error(`[process-scheduled-payouts] fee clause not added to payout notice for job ${job.id}: ${feeErr.message}`);
          }
        } else await insertNotifications(supabaseAdmin, {
          user_id: helperId,
          job_id: job.id,
          // F202 (Part 3 audit 11-09): one plain title, no "!", and where the money is going.
          title: "Payout sent",
          message: `$${helprFaultFeeCents > 0 ? formatExactDollars(helperPayout) : formatPayoutDollars(helperPayout)} for "${job.title}" is on its way to your bank${feeNote}.`,
          // NOID-15: payouts sit under "Payments and tips" (financial_alerts) with payout setup
          // and released payouts, never also under "Job payments".
          type: "financial_alerts", link: "/profile?tab=earnings",
        });

        processed++;
        results.push({ job_id: job.id, status: "transferred", amount: helperPayout, onboarding_fee_deducted: onboardingFeeDollars });
      } catch (e) {
        console.error(`Payout failed for job ${job.id}:`, e);
        results.push({ job_id: job.id, status: "transfer_failed", error: (e as Error).message });
        jobDefect(job.id, `transfer failed ${job.id}: ${(e as Error).message}`);

        // Record the FAILED attempt on the claim row. Nothing in this function
        // ever wrote `status='failed'` — the only writer was the
        // transfer.failed webhook, which never fires when the CREATE call
        // itself throws. So `failedCount` stayed 0, the idempotency key stayed
        // unsalted, and Stripe replayed this same cached failure for ~24h,
        // making every retry a silent no-op for a day.
        const failed = await failClaim(supabaseAdmin, claim.claimId, (e as Error).message, {
          source: "scheduled_payout",
        });
        if (!failed.ok) {
          console.error(
            `CRITICAL: [process-scheduled-payouts] transfer failed for job ${job.id} AND the claim row could not be marked failed (${failed.message}); the next run resumes it against the same idempotency key.`,
          );
          jobDefect(job.id, `claim fail-mark ${job.id}: ${failed.message}`);
        }

        // Un-claim the onboarding fee if THIS job claimed it, and
        // Q2204: the Helpr-fault deduction too, ONLY on a definite Stripe
        // refusal (no transfer exists), as transferToHelper and
        // execute-dispute-split do. A timeout or 5xx may have created the
        // transfer with the fee held back: restored, the debt would read unpaid
        // and the next payout would take it again.
        await rollBackOnboardingFeeClaim({ transferMayExist: !isDefiniteStripeRefusal(e) });

        await tellHelprPayIsDelayed(supabaseAdmin, { helperId, job, why: "sending", source: "process-scheduled-payouts" });

        await postSlackOpsAlert({
          kind: "payout_failed",
          seed: seedJobIds.has(job.id),
          severity: "critical",
          title: "Scheduled payout failed",
          message: `Failed to transfer *$${helperPayout.toFixed(2)}* to helpr for job ${job.id}.`,
          fields: {
            "Job ID": job.id,
            "Helpr ID": helperId,
            Amount: `$${helperPayout.toFixed(2)}`,
            Error: (e as Error).message?.slice(0, 200),
          },
          link: "https://www.louisianahelpr.com/admin?view=payouts",
        });

        // Seed: the digest alert above and seedDefects carry it; the admins'
        // in-app inbox does not (docs/OPEN.md Q93). Unknown is_seed is REAL.
        const { ids: adminIds } = job.is_seed === true
          ? { ids: [] as string[] }
          : await loadAdminIds(supabaseAdmin, "process-scheduled-payouts.payoutFailed");
        {
          for (const adminId of adminIds) {
            await insertNotifications(supabaseAdmin, {
              user_id: adminId,
              job_id: job.id,
              title: "Scheduled payout failed",
              message: `Failed to pay $${helperPayout.toFixed(2)} to helpr for job ${job.id}. Error: ${(e as Error).message}`,
              type: "admin_alert", link: `/admin?view=jobs&job=${job.id}`,
            });
          }
        }
      }
    }

    // Q2497: a single-Helpr job stuck on any other exit of ours (a read, verify or
    // claim that failed) tells its Helpr too, once it is past its promised time
    // (tellHelprPayIsDelayed: 12 h grace, seed jobs skipped, once a day per job).
    // The failed transfer and the account Stripe won't pay are told where they happen.
    {
      const told = new Set<string>();
      for (const r of results as Array<{ job_id?: string; status?: string }>) {
        if (!r.job_id || !r.status || told.has(r.job_id) || !PAY_DELAY_SENDING_STATUSES.has(r.status)) continue;
        const job = payoutJobs.find((j) => j.id === r.job_id);
        if (!job || job.is_group_job === true || !job.helper_id) continue;
        told.add(r.job_id);
        await tellHelprPayIsDelayed(supabaseAdmin, { helperId: job.helper_id as string, job, why: "sending", source: "process-scheduled-payouts" });
      }
    }

    // Name the function in the body. `sweep_silent_cron_failures` only ingests
    // responses matching `content ~ '"fn"\s*:\s*"'`, and `sweep_cron_http_failures`
    // otherwise falls back to timestamp proximity — which guessed wrong three
    // times in four. Without this key a payout cron is invisible to both
    // watchers built to watch it.
    // ── Held money whose payout hold has been released (Q1222, Q1223) ──────
    // A payout hold keeps two payments back that nothing else re-drives: a
    // WON chargeback's re-payment (charge.dispute.closed does not recur) and
    // a tip paid while the Helpr was held (its transfer was reversed to the
    // platform). Both re-pay here, every run, through claim rows and fixed
    // idempotency keys, so a second run or a concurrent copy pays nothing
    // twice; a Helpr still on hold simply waits. Faults are defects; the rows
    // wait for the next run.
    const clawbackRedrive = await redriveHeldClawbackRepays({
      stripe,
      stripeForJob: redriveStripeFor,
      supabase: supabaseAdmin,
      logStep: (step, details) => console.log(`[process-scheduled-payouts] ${step}`, details ?? ""),
    });
    for (const d of clawbackRedrive.defects) defects.record(d);
    const tipRedrive = await redriveHeldTips(stripe, supabaseAdmin, redriveStripeFor);
    for (const d of tipRedrive.defects) defects.record(d);
    // Review of 9c498193ff #1: an instant cash-out's fee owed back (its payout
    // failed or the bank returned it) goes back here every hour, not only when
    // the Helpr next opens cash-out. Money goes back where it was taken, so the
    // Helpr's own mode ("refund": a test-looking account is never refused).
    // A test account's stuck fee is a seed defect: the digest, not a page.
    const feeRedrive = await redriveInstantFeeReturns(supabaseAdmin, async (helperId) => {
      const c = await stripes.clientForParties([helperId], "refund");
      return { stripe: c.stripe, seed: c.mode === "test" };
    });
    for (const d of feeRedrive.defects) defects.record(d);
    seedDefects.push(...feeRedrive.seedDefects);
    // OWN-8 (owner 2026-12-11): behind bank_transfer_fee (OFF): a balance of $100 or
    // more goes to the bank free, and a member's account is on manual payouts while
    // the switch is on for them. With the switch off for everyone and nothing ever
    // changed, this reads two tables and returns (_shared/bankTransferSweep.ts).
    const bankSweep = await sweepBankTransfers(supabaseAdmin, async (helperId) => {
      const c = await stripes.clientForParties([helperId], "payout");
      return { stripe: c.stripe, seed: c.mode === "test" };
    });
    for (const d of bankSweep.defects) defects.record(d);
    seedDefects.push(...bankSweep.seedDefects);
    const heldRedrive = {
      instant_fees_returned: feeRedrive.returned,
      instant_fees_kept: feeRedrive.kept,
      instant_fees_owed: feeRedrive.owed,
      clawback_disputes: clawbackRedrive.disputes,
      clawback_repaid_cents: clawbackRedrive.repaidCents,
      clawback_waiting: clawbackRedrive.waiting,
      tips_repaid: tipRedrive.repaid,
      tips_kept: tipRedrive.kept,
      tips_waiting: tipRedrive.waiting,
      bank_transfers_sent: bankSweep.sent,
      bank_schedules_manual: bankSweep.setManual,
      bank_schedules_daily: bankSweep.setDaily,
    };

    // Seed jobs' defects: reported in the body and to the digest, never paged
    // and never counted (Q91). Reachable on an `?include_seed=1` run, or by a test account's instant fee still owed.
    if (seedDefects.length) {
      await postSlackOpsAlert({
        kind: "payout_failed",
        severity: "critical",
        seed: true,
        title: `Scheduled payouts hit ${seedDefects.length} defect${seedDefects.length === 1 ? "" : "s"} on SEED jobs`,
        message: "Every job named here is is_seed (an ?include_seed=1 run). Digest only, it does not page. Real jobs are counted in `defects` as usual.",
        fields: { seed_defects: seedDefects.slice(0, 5).join(" | ").slice(0, 900) },
      });
    }

    return cronResult(
      "process-scheduled-payouts",
      { success: true, processed, results, seedDefects, heldRedrive },
      defects.defects,
      corsHeaders,
    );
  } catch (error) {
    console.error("[process-scheduled-payouts] fatal:", error);
    return cronError(
      "process-scheduled-payouts",
      `Internal server error: ${(error as Error).message}`,
      corsHeaders,
    );
  }
});
