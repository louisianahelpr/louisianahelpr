// money-reconciliation — the alarm for money rows that disagree with reality.
//
// ═══════════════════════════════════════════════════════════════════════════
// THIS FUNCTION IS STRICTLY READ-ONLY. It reports; it NEVER "fixes" money.
// Every Supabase call below is a `.select()`. No insert, no update, no upsert,
// no RPC with side effects. The ONLY Stripe calls are
// reads: `paymentIntents.retrieve` (docs/OPEN.md Q50: the DB's word that a
// cancelled job's money went back is checked against Stripe's own), the fee
// transfer reads, and for Shops (_shared/shopReconcile.ts, SHO-518) and
// Declutter (_shared/declutterReconcile.ts, BDQ-07) also `transfers.retrieve`,
// `refunds.retrieve` and `checkout.sessions.retrieve` — never a create,
// capture, cancel or refund. If a future edit adds a write to
// this file, that edit is wrong: a reconciler that repairs its own findings
// can no longer be trusted to report them, and an automated money-mutator is
// exactly the thing nobody should build without a human in the loop.
// ═══════════════════════════════════════════════════════════════════════════
//
// WHY THIS EXISTS
// ---------------
// A poster who blocked their helper mid-job had the job cancelled with
// `cancellation_fee: 0` written from the CLIENT. The escrow itself settled
// correctly, because `void-cancelled-payments` RECOMPUTES the fee via
// `computeCancellationFee()` rather than reading the stored column (F-MONEY-32).
// But the persisted row then disagreed with the money that actually moved — and
// that stored lie is what feeds the fee pill the helper sees, the admin
// late-cancel revenue figures, and the helper's reliability record.
//
// Nothing surfaced the discrepancy. It was found by reading code. The escrow
// being right is precisely why nothing caught it: the ledger and the display
// layer had drifted apart with no alarm between them. This is that alarm.
//
// It re-derives each terminal state from the SAME shared modules the settlement
// paths use — `cancellationFee.ts`, `helperFees.ts` — so a rule change in one
// place cannot leave the reconciler asserting last month's ladder.
//
// SEED SCOPE
// ----------
// `jobs.is_seed` marks fixture / E2E rows. They are settled by test harnesses
// and replay scripts, not by the real money paths, so they drift constantly and
// legitimately. Alerting on them would train everyone to ignore this alarm
// inside a week. Default scope is therefore `is_seed = false`. Pass
// `?include_seed=1` for a manual run that also scans fixtures — useful for
// proving the checks actually fire, since (as of 2026-08-25) every prod job
// that has ever touched Stripe is a seed row. Hits on seed jobs are returned
// as `seed_findings` and go to the daily digest (postSlackOpsAlert `seed`);
// they never page and never fail the run (docs/OPEN.md Q90).

import { isTestObjectUnderLiveKey, logTestObjectUnderLiveKey } from "../_shared/stripeAccountUsable.ts";
import { TEST_ID_TABLES, classifyTestIdRow, testIdColumns, testIdMarker, testIdOrFilter, testIdRefs, type Row as TestIdRow } from "../_shared/stripeTestIdScan.ts";
import { serve } from "../_shared/buildStamp.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { boundedFetch } from "../_shared/boundedFetch.ts";
import { corsHeadersFull as corsHeaders } from "../_shared/cors.ts";
import { computeCancellationFee, helperIsCommitted, hoursUntilJob } from "../_shared/cancellationFee.ts";
import { crewCancellationFee, type CrewFeeShareRow } from "../_shared/crewShares.ts";
import { helperCommissionDollars, feePercentForTier, jobHelprCommissionDollars } from "../_shared/helperFees.ts";
import { isFlatFeeJob, isGiveawayFixedPayJob } from "../_shared/helprFlatFee.ts";
import { APPROVAL_WINDOW_HOURS } from "../_shared/escrowTiming.ts";
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";
import { cronError, cronResult } from "../_shared/cron-result.ts";
import { scanAll, scanAllIn, scanDefect } from "../_shared/paginate.ts";
import { actualOrEstimatedFeeCents } from "../_shared/stripeFees.ts";
import { setupFeeKeptCents } from "../_shared/posterFees.ts";
import { checkoutChargeTaxCents, jobSiteTaxableCents, posterCancelKeptFeeCents, taxOnKeptCents } from "../_shared/refundAmount.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { reconcileShops } from "../_shared/shopReconcile.ts";
import { reconcileDeclutter } from "../_shared/declutterReconcile.ts";
import { checkIdentityHold, loadJobPayoutHolds, loadPayoutHolds } from "../_shared/payoutHold.ts";

/** Offending ids reported per check. A bad day must not emit a 10MB payload. */
const MAX_IDS_PER_CHECK = 10;
/*
 * THERE IS NO `SCAN_LIMIT` ANY MORE, AND ITS REMOVAL IS THE POINT.
 *
 * IT USED TO BE `.limit(5000)` PLUS `if (rows.length >= 5000) caps.push(...)`,
 * AND THAT ALARM COULD NEVER FIRE.
 *
 * PostgREST enforces `db-max-rows = 1000` on this project, and an explicit
 * `.limit()` above the cap does not raise it. Measured against prod on
 * 2026-09-01: `notifications?select=id&limit=5000` against a 1,619-row table
 * returned `content-range: 0-999/*` — exactly 1000 rows. So every scan below
 * read at most a FIFTH of what it asked for, `rows.length` topped out at 1000,
 * `1000 >= 5000` was false every single time, and this reconciler reported
 * "clean, no caps hit" while auditing a fifth of the money. A reconciler that
 * silently scans a subset is worse than no reconciler: it is an assertion of
 * correctness over data it never looked at.
 *
 * The scans are now paged (`scanAll`, which walks `.range()` past the cap) and
 * the truncation check is against the SERVER'S OWN exact count rather than a
 * client-side limit the platform is free to override. The only ceiling left is
 * `MAX_PAGES × PAGE_SIZE` inside that helper, and reaching it is reported as a
 * defect rather than accepted. Nothing here declares a limit of its own,
 * because a limit is the thing that lied.
 */
/** Money compares are on dollars; tolerate half a cent of float noise. */
const EPSILON = 0.005;
/**
 * How long the settlement crons are allowed to take before an unsettled
 * terminal job counts as a real finding.
 *
 * `void-cancelled-payments` runs hourly (:10) and `auto-release-payment` every
 * 30 minutes, so a job that just flipped terminal legitimately sits in escrow
 * for up to an hour before anything moves it. Without this grace,
 * `escrow_on_terminal_job` fired `critical` on every normal cancellation — and
 * a critical that fires on normal operation is how people learn to ignore the
 * alarm, which defeats the point of having one. Two hours = cron cadence plus
 * slack; a genuinely stuck job is still reported on the next daily run.
 *
 * This mirrors the grace the sibling `cancellation_fee_status_incoherent`
 * check already gives itself (it only grades jobs whose escrow has actually
 * been settled) — same idea, expressed in time because this check's whole
 * subject is the un-settled state.
 */
const SETTLE_WINDOW_HOURS = 2;
/** Q1222/Q1223: held money whose Helpr is clear and still unpaid this long after its last touch was dropped. */
const HELD_REDRIVE_STUCK_HOURS = 24;
/**
 * Q1294: held money the re-drive has NEVER tried (no first-attempt stamp) is
 * measured from when it became owed, over a longer limit: a dead sweep, a hold
 * read failing every run, or a row that fails before its claim stamp never
 * writes that stamp, and "no stamp, not stuck" made exactly that invisible.
 */
const HELD_NEVER_TRIED_HOURS = 72;
const SETTLE_WINDOW_MS = SETTLE_WINDOW_HOURS * 60 * 60 * 1000;

/**
 * How long a job may legitimately sit in `payout_pending` past its scheduled
 * payout time before it counts as stranded.
 *
 * auto-release-payment sets `payout_scheduled_at = now + 24h` and then fires
 * the payout from its own Phase 2, which runs every 30 minutes. So a job that
 * has been due for hours has not been "waiting"; something failed and said
 * nothing. Six hours is generous against a Stripe outage or a batch of retries
 * while still catching a stranded payout on the same day it strands.
 */
const PAYOUT_WINDOW_HOURS = 6;
const PAYOUT_WINDOW_MS = PAYOUT_WINDOW_HOURS * 60 * 60 * 1000;
/**
 * How long a job may sit at payment_status 'cancelling' before it is a
 * stranded cancel (docs/OPEN.md Q456). cancel_escrow holds that claim only for
 * its own Stripe round-trips and the gift restore, seconds in practice; it is
 * left behind only when a later step failed (gift restore, the final flip, a
 * claim that could not be put back). Nothing retries it and the alert those
 * paths post fires once, so without this check a stuck cancel is forgotten the
 * moment the Slack message scrolls away.
 */
const CANCELLING_WINDOW_MINUTES = 60;
/** A stranded 'cancelling' row held by CMP-4's automatic instant-book refund (job_refund_claims 'instant_book_refund'). */
const INSTANT_BOOK_REFUND_STRANDED_NOTE =
  "Automatic instant-book refund in progress (card-hold-sweep retries it). Do NOT set payment_status back to 'escrow': the job is cancelled, so void-cancelled-payments would refund it again. Check Stripe for the refund before touching anything.";
const CANCELLING_WINDOW_MS = CANCELLING_WINDOW_MINUTES * 60 * 1000;

/**
 * Stripe-side comparison window (docs/OPEN.md Q50). Every run asks Stripe about
 * each settled job's PaymentIntent, one `retrieve` per job, so the set has to be
 * bounded. 30 days: a disagreement is reported on every daily run for a month
 * before the job ages out, and an uncaptured card hold expires at Stripe after
 * 7 days anyway. The per-run ceiling is a safety valve, not a sample: hitting it
 * is reported as a truncated scan (a defect), never silently accepted.
 */
const STRIPE_LOOKBACK_DAYS = 30;
const STRIPE_LOOKBACK_MS = STRIPE_LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
// The cancellation-fee Stripe listing (LOW-2) has its own budget and cap;
// hitting either is a scan cap (a defect), never a quiet sample.
const FEE_LEDGER_STRIPE_BUDGET_MS = 15_000;
const MAX_FEE_LEDGER_STRIPE_TRANSFERS = 5_000;
const MAX_STRIPE_READS = 300;
const STRIPE_READ_CONCURRENCY = 10;
/**
 * Wall-clock budget for the Stripe phase. The cron calls this function through
 * pg_net with `timeout_milliseconds := 30000` (cron.job 51, read live
 * 2026-09-23), and a timed-out call is what the cron watchers see.
 *
 * MEASURED on prod 2026-09-23 (?include_seed=1, function_edge_logs
 * execution_time_ms): 79 PaymentIntent reads at concurrency 10 took the WHOLE
 * run 2,246 ms (2,368 ms on a second run); the same run without Stripe reads
 * took 648 ms. So 300 reads projects to roughly 8 s, well inside 30 s.
 *
 * ALSO MEASURED: the Edge runtime keeps running after the caller hangs up. A
 * call with pg_net timeout_milliseconds := 400 timed out at 401 ms
 * (net._http_response 595), and the function still finished at 2,368 ms and
 * recorded its critical alert in ops_alert_ledger (last_seen 07:54:12.52Z).
 * A slow run therefore does not lose the Slack/ledger alert, only the HTTP
 * status the cron watchers read.
 *
 * The budget keeps that status too: past it the phase stops, and the jobs it
 * did not reach are reported as a truncated scan (a defect, 500), never
 * silently dropped. 20 s leaves 10 s for the DB scans before and the alert
 * after, both measured well under 1 s.
 */
const STRIPE_PHASE_BUDGET_MS = 20_000;
/**
 * Q1974: the funded-jobs phase (escrow / payout_pending vs Stripe) has its own
 * cap and budget, so a slow settled phase never starves it and it never eats
 * the settled phase's time. Hitting either is a scan cap (a defect), never a
 * quiet sample. Funded jobs are few (they leave escrow within days), so 300
 * reads at concurrency 10 is roughly 1 s by the 2026-09-23 measurement above.
 */
const MAX_FUNDED_STRIPE_READS = 300;
const FUNDED_STRIPE_PHASE_BUDGET_MS = 8_000;
/** JOB-389: the tips phase has its own cap and budget, for the same reason. */
const MAX_TIP_STRIPE_READS = 300;
const TIP_STRIPE_PHASE_BUDGET_MS = 5_000;
/** Stripe PaymentIntent states that mean no money is held or arriving. */
const FAILED_PI_STATUSES = new Set(["requires_payment_method", "canceled"]);

type Severity = "critical" | "warning" | "info";

/** Q2367: days a Helpr's "done" may wait on a poster, with no open escalation, before the reminder. */
const REVIEWED_APPROVAL_DAYS = 7;

interface Finding {
  check: string;
  severity: Severity;
  /** One line a human can act on without opening the code. */
  detail: string;
  count: number;
  /** Capped sample. `truncated` says whether more exist. */
  sample: unknown[];
  truncated: boolean;
}

/** Collects hits for one check and caps the sample at emit time. */
class Check {
  private hits: unknown[] = [];
  constructor(
    readonly name: string,
    readonly severity: Severity,
    readonly detail: string,
  ) {}
  add(hit: unknown) {
    this.hits.push(hit);
  }
  get count() {
    return this.hits.length;
  }
  /** The finding over the hits `keep` accepts (all of them by default). */
  finding(keep: (hit: unknown) => boolean = () => true): Finding | null {
    const hits = this.hits.filter(keep);
    if (!hits.length) return null;
    return {
      check: this.name,
      severity: this.severity,
      detail: this.detail,
      count: hits.length,
      sample: hits.slice(0, MAX_IDS_PER_CHECK),
      truncated: hits.length > MAX_IDS_PER_CHECK,
    };
  }
}

/** Epoch ms for a nullable timestamp column, or null when unusable. */
const ts = (v: unknown): number | null => {
  if (!v) return null;
  const n = new Date(v as string).getTime();
  return Number.isFinite(n) ? n : null;
};

/** The later of two nullable timestamps, or null when neither is usable. */
const latest = (a: unknown, b: unknown): number | null => {
  const x = ts(a), y = ts(b);
  if (x === null) return y;
  if (y === null) return x;
  return Math.max(x, y);
};

const money = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Fail loud on missing config rather than letting createClient throw a
    // context-free "Internal Server Error" outside the try block.
    const cronSecret = Deno.env.get("CRON_SECRET");
    const serviceRoleKey = Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const missing: string[] = [];
    if (!supabaseUrl) missing.push("SUPABASE_URL");
    if (!serviceRoleKey) missing.push("SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY");
    if (missing.length) throw new Error(`Missing required env vars: ${missing.join(", ")}`);

    const authHeader = req.headers.get("Authorization");
    if (
      !authHeader ||
      ((!cronSecret || authHeader !== `Bearer ${cronSecret}`) && authHeader !== `Bearer ${serviceRoleKey}`)
    ) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }

    const admin = createClient(supabaseUrl!, serviceRoleKey!, { global: { fetch: boundedFetch() } });
    const includeSeed = new URL(req.url).searchParams.get("include_seed") === "1";
    // The ONE place this monitor reads payout holds (Q764 stranded exemption,
    // Q1241 held cancellation fees): one site, so the payoutPathsHonourHold
    // registration that removes it removes every read.
    const readPayoutHolds = (ids: ReadonlyArray<string | null | undefined>) => loadPayoutHolds(admin, ids);

    // Every check is declared up front so a clean run still reports which
    // invariants were actually evaluated — "0 findings" is only meaningful
    // alongside the list of things that were looked at.
    const checks = {
      // SHO-518: Shops orders, payouts and refunds against Stripe. Warnings: posted once and counted in the daily digest.
      shopChargeMismatch: new Check("shop_order_charge_disagrees_with_stripe", "warning",
        "A Shops order is recorded as paid, but Stripe has no succeeded charge for that amount."),
      shopPayoutMismatch: new Check("shop_payout_disagrees_with_stripe", "warning",
        "A Shops payout is marked sent, but its Stripe transfer is missing or is for a different amount."),
      shopRefundMismatch: new Check("shop_refund_disagrees_with_stripe", "warning",
        "A Shops refund is marked sent, but its Stripe refund is missing, failed, or is for a different amount."),
      shopPayoutMissing: new Check("shop_handed_over_without_payout", "warning",
        "A Shops order was handed over more than 48 hours ago and has no payout row, so the shop will never be paid."),
      declutterChargeMismatch: new Check("declutter_charge_disagrees_with_stripe", "warning",
        "A Declutter order, raised delivery pay or Bump is recorded as paid, but Stripe has no succeeded charge for that amount."),
      declutterPayoutMismatch: new Check("declutter_payout_disagrees_with_stripe", "warning",
        "A Declutter payout (seller, manager's share or delivery Helpr) is marked sent, but its Stripe transfer is missing or is for a different amount."),
      declutterRefundMismatch: new Check("declutter_refund_disagrees_with_stripe", "warning",
        "A Declutter refund is marked sent, but its Stripe refund is missing, failed, or is for a different amount."),
      declutterPayoutMissing: new Check("declutter_handed_over_without_payout", "warning",
        "A Declutter sale was handed over more than 48 hours ago and has no payout row, so the seller will never be paid."),
      // Q2173: take_helpr_fault_fee books a deduction before the transfer, and
      // restore_helpr_fault_fee only runs on a payout's in-run exits. A Quick
      // Refund after an unclear Stripe failure, a stuck claim on a job later
      // refunded, or a transfer clawed back leave the rows: the debt reads
      // collected while no payout withheld it.
      helprFaultDeductionNotWithheld: new Check(
        "helpr_fault_deduction_not_withheld",
        "warning",
        `A Helpr card-fee deduction (job_helpr_fault_fee_deductions for an at-fault ruling, or helpr_card_fee_debt_deductions for a lapsed series visit, Q2245; payout_ref job_payout_<job>) is more than ${SETTLE_WINDOW_HOURS}h old, but no settled payout_transfers row for that job carries helpr_fault_fee_cents > 0: the debt reads collected while nothing was withheld. Check the job's transfer at Stripe; if none went out (or it was reversed), run restore_helpr_fault_fee(the Helpr's id, the job id) as the service role (it gives back both kinds), or put the cents back on the ruling or debt by hand.`,
      ),
      // ── Gift-card credit ──────────────────────────────────────────────
      // This file used to say gift_cards needed no reconciliation because it
      // carries no cached balance, so "asserting on them would be theatre".
      // That was true while the table was empty and stopped being true the
      // moment the feature shipped. The two assertions below are not balance
      // checks — they are the signatures of specific, known-possible defects.
      giftRevokedChildSpendable: new Check(
        "gift_revoked_donation_has_spendable_child",
        "critical",
        "A gift_cards row is payment_status='paid' while an ancestor of the same donation is 'refunded'. Spendable credit derived from money that already went back to the donor — the re-mint class closed in 20260922165121. A hit here means either that fix regressed or a row was written by hand.",
      ),
      giftSpentRevokedUnpaged: new Check(
        "gift_revoked_after_being_spent",
        "warning",
        "A redeemed gift_cards row is payment_status='refunded' — the donation was reversed AFTER it had funded a job, so the platform absorbed that value from its own balance. Not an error (we deliberately never claw back from the Helpr), but it is a real loss and should be reconciled against Stripe.",
      ),
      // Q1212: the refund paths return the gift AFTER the job's terminal flip;
      // a restore that failed (or was refused) paged once and nothing
      // re-reported it.
      giftNotReturned: new Check(
        "gift_not_returned_after_refund",
        "critical",
        `A redeemed gift card funded a job that is now cancelled/refunded (settled more than ${SETTLE_WINDOW_HOURS}h ago), and no replacement gift was minted for it (no gift_cards.restored_from_job_id), no payout to the Helpr is live, and no decided dispute is still waiting to execute: the poster is owed their gift back. Run restore_gift_card_for_job for the job (it is idempotent), or return it by hand.`,
      ),
      // Q1876 follow-up: a gift consumed by a checkout whose bank payment then failed,
      // still 'redeemed' after the return path had its chance.
      giftSpentOnFailedPayment: new Check(
        "gift_spent_on_failed_payment",
        "critical",
        `A redeemed gift card is spent on a job that holds no money: payment_status 'failed', 'unpaid' or 'abandoned' with no checkout session, unchanged for more than ${SETTLE_WINDOW_HOURS}h (a bank debit bounced after the checkout consumed the gift, and its return was held or the poster's retry moved the job off 'failed'), no replacement gift was minted for the job and no settled payout to the Helpr exists. The poster is owed the gift back. While the job is 'failed' with no open checkout, run return_bounced_gift_card(p_job_id, p_gift_card_id) as the service role (it refuses a job with ANY payout_transfers row, outcome paid_out). Otherwise return it by hand: status 'sent', job_id NULL, redeemed_at NULL (expires_at stays NULL: gift cards never expire, MON-1123-01). A hand return sends no notice (a later Stripe retry answers not_consumed), so tell the poster their gift is back.`,
      ),
      // Q1222/Q1223 (review): money a payout hold kept back is re-driven by
      // process-scheduled-payouts. A row a person must settle, or one whose
      // Helpr is clear but that is still not re-paid a day later, was dropped.
      heldMoneyNotRedriven: new Check(
        "held_money_not_redriven",
        "critical",
        `Money a payout hold kept back is not moving: a tip_hold_redrives row Stripe refused ('failed' re-pay or 'not_reversed'), or a held tip / won-chargeback re-pay (chargeback_clawbacks.held_repay_owed_at) whose Helpr is no longer on hold and that is still unpaid ${HELD_REDRIVE_STUCK_HOURS}h after the re-drive first tried it (an 'owed' tip: ${HELD_REDRIVE_STUCK_HOURS}h after it was paid) (no payout account, a short balance, or a dead sweep). Read the row's failure_reason. A refused tip row is paid by hand and marked repaid with that transfer id. A row whose failure_reason starts with 'balance_insufficient:' waits on the platform balance (Q1291): top the balance up and do NOT pay it by hand (the re-drive would pay it again).`,
      ),
      // JOB-389: a tip for a Helpr with no working bank is charged to the platform, and only its tip_hold_redrives row
      // ever sends it. auto-tip-charge writes that row after it marks the tip paid; stopping in between left the
      // customer charged and the Helpr unpaid with nothing to say so.
      heldTipNotRecorded: new Check(
        "held_tip_not_recorded",
        "critical",
        `A paid tip's charge at Stripe sent nothing to the Helpr (no transfer destination, not refunded in full), and the tip has no tip_hold_redrives row, so nothing will ever send it: the customer was charged and the Helpr is owed the tip. Add the waiting row for this tips.id (held_for 'no_bank', status 'reversed', no transfer_id, amount_cents = the tip less any part of refunded_to_customer that came out of the tip and not the card fee the customer paid on top; add no row when nothing of the tip is left, tip_source 'job', stripe_mode of the charge); process-scheduled-payouts then sends it once the Helpr has a bank. Check Stripe first that no transfer was already made by hand.`,
      ),
      cancellationFee: new Check(
        "cancellation_fee_mismatch",
        "critical",
        "Stored jobs.cancellation_fee disagrees with computeCancellationFee() — the row lies to the Helpr's fee pill, admin revenue, and reliability record even though escrow settled correctly.",
      ),
      lateFlag: new Check(
        "late_cancellation_flag_wrong",
        "warning",
        "jobs.late_cancellation disagrees with the <24h tier derived from date_needed + cancelled_at.",
      ),
      feeStatus: new Check(
        "cancellation_fee_status_incoherent",
        "warning",
        "cancellation_fee_status says 'charged' with a zero owed fee, or a non-zero owed fee settled with no charged status.",
      ),
      platformFee: new Check(
        "platform_fee_self_inconsistent",
        "critical",
        "jobs.platform_fee_amount != helperCommissionDollars(per-helper budget, jobs.helper_fee_percent). release-payout writes both together, so they can never legitimately disagree.",
      ),
      // REWRITTEN 2026-09-07. This check used to compare jobs.helper_fee_percent
      // against the helper's tier ladder and call any difference a defect. That
      // was wrong, and it was wrong in the direction that cries wolf: it fired
      // on 12 jobs including every healthy subscriber job.
      //
      // Its own detail text asserted that a hit "means the helper's subscription
      // discount was not applied to their commission." It does not. The frozen
      // column is NOT what settles a payout. All six money paths —
      // release-payout, process-scheduled-payouts, auto-release-payment,
      // execute-dispute-split, charge-recurring-visits, void-cancelled-payments
      // — resolve the fee through getHelperFeePercent (_shared/helperFees.ts),
      // which reads the helper's LIVE subscription_tier and expiry.
      // jobs.helper_fee_percent is stamped from a GLOBAL platform_settings value
      // at escrow time, before any helper is attached, and is only ever consulted
      // as a fallback when that profile read fails. So the column disagreeing
      // with the ladder is the NORMAL, expected state of every subscriber job.
      //
      // What is actually worth alarming on is a settled payout whose recorded
      // commission does not match what the live tier would have charged — that,
      // and only that, means a discount was really not applied. Graded against
      // payout_transfers.platform_fee_cents, so it needs money to have moved.
      tierDrift: new Check(
        "helper_fee_percent_not_applied_at_payout",
        "critical",
        "A SETTLED payout_transfer recorded a commission that differs from what the Helpr's LIVE subscription tier would charge — the discount was not applied to money that actually moved. Graded against the transfer ledger, never against jobs.helper_fee_percent, which is a global escrow-time stamp and is expected to differ from the ladder.",
      ),
      // A crew has no lead (Q407): each member is paid their own frozen share
      // (group_job_helpers.share_cents) with their own transfer (money review
      // LOW-13).
      crewTransfersExceedEscrow: new Check(
        "crew_transfers_exceed_escrow",
        "critical",
        "The settled payout transfers of a group job (payout + commission) add up to more than its budget plus urgent fee — the crew was paid more than the escrow held.",
      ),
      crewMemberUnpaid: new Check(
        "crew_member_unpaid_on_released_job",
        "critical",
        "A group job is payment_status='released' but a hired member on its roster has no settled payout transfer — the job left the payout queue with that member unpaid.",
      ),
      releasedNoTransfer: new Check(
        "released_without_payout_transfer",
        "critical",
        "Job marked payment_status='released' with no payout_transfers ledger row — money supposedly left, with no record of where.",
      ),
      // The mirror of releasedNoTransfer, and the class check for the
      // refund-over-payout double outflow: a refund that landed on a job whose
      // Helpr was already paid. The budget then leaves the platform twice — once
      // to the Helpr (never clawed back), once back to the poster — and
      // 'refunded' is treated as "settled" everywhere else, so nothing but this
      // check ever sees it. Fires for any job whose payment_status is 'refunded'
      // while a LIVE (paid / pending-with-id, i.e. isSettledTransfer)
      // payout_transfers row exists for it.
      refundedWithLivePayout: new Check(
        "refunded_with_live_payout",
        "critical",
        "Job marked payment_status='refunded' while a live (paid / pending-with-id) payout_transfers row still exists and was not reversed — the poster was refunded while the Helpr keeps the payout, so the platform paid the budget twice.",
      ),
      transferFeeMismatch: new Check(
        "transfer_platform_fee_mismatch",
        "critical",
        "payout_transfers.platform_fee_cents disagrees with jobs.platform_fee_amount for the same job.",
      ),
      escrowTerminal: new Check(
        "escrow_on_terminal_job",
        "critical",
        `payment_status='escrow' on a cancelled/completed job more than ${SETTLE_WINDOW_HOURS}h after it ended (and, for completed jobs, past the ${APPROVAL_WINDOW_HOURS}h approval window) — the settlement cron should have moved these and did not.`,
      ),
      // Q2367: an admin's "Mark reviewed" closes the approval escalation, and
      // file_approval_escalation does not re-open a stall that began before
      // the close, so a live escrow job the Helpr marked done and the poster
      // never approved is watched by nothing. A person decided, so it is low
      // severity: a reminder, never a page.
      reviewedApprovalStillHeld: new Check(
        "reviewed_approval_still_held",
        "info",
        `A live job (not cancelled or completed, no active dispute) still holds escrow more than ${REVIEWED_APPROVAL_DAYS} days after the Helpr marked it done, the poster never approved, and no approval escalation is open (an admin marked it reviewed, or none was filed). Nothing else re-checks it. If an admin marked it reviewed, approve it for the poster (Admin -> Stuck Jobs -> Waiting on the poster's approval -> Including reviewed). Otherwise ask the poster and Helpr.`,
      ),
      feeNoHelper: new Check(
        "cancellation_fee_without_helper",
        "critical",
        "Non-zero cancellation_fee with no COMMITTED Helpr (helper_id IS NULL, or helper_confirmed_at IS NULL so the offer was never accepted). The ladder charges 0% when nobody was committed, so this fee is owed to no one.",
      ),
      disputeNoRow: new Check(
        "dispute_flag_without_row",
        "warning",
        "jobs.has_active_dispute = true with no matching row in disputes — escrow can be frozen by a dispute that does not exist.",
      ),
      // The inverse, and the one that was ACTUALLY happening. Until the
      // trg_sync_has_active_dispute trigger landed, rpc_open_dispute set
      // status='disputed' + dispute_status='open' and NOTHING ever wrote the
      // flag — so disputeNoRow above keyed on a value that was always false
      // and could never fire: a dead check that read as a passing one. This
      // catches the live dispute the flag failed to record, which is what
      // silently un-gated can_review_job.
      disputeFlagMissing: new Check(
        "dispute_state_without_flag",
        "critical",
        "A job is in a live dispute (status='disputed', or dispute_status open/escalated/stripe_chargeback/reversal_hold) but has_active_dispute = false — the review gate and every other reader of the flag see an undisputed job.",
      ),
      payoutStranded: new Check(
        "payout_pending_stranded",
        "critical",
        `payment_status='payout_pending' more than ${PAYOUT_WINDOW_HOURS}h past payout_scheduled_at — the Helpr was told they would be paid and nothing has moved. This is the END STATE of an unguarded release write (a zero-row flip after the transfer went out) and of a payout that failed with nothing recorded, and until now NOTHING detected it: this reconciler only looked at 'escrow'.`,
      ),
      cancellingStranded: new Check(
        "cancelling_stranded",
        "critical",
        `payment_status='cancelling' for more than ${CANCELLING_WINDOW_MINUTES} min — cancel_escrow claimed the job, then a later step (gift restore, the final flip to cancelled, or putting the claim back) failed. Nothing retries it (Q456): the job is out of browse and cannot be hired (not funded), but the poster's money or gift may already be back, or not. Re-run cancel_escrow for it (a repeat does not refund twice; the gift restore is idempotent) or finish the cancel by hand. A row whose claimed_by is admin_refund_general was claimed by a full admin refund (Q1290) whose Stripe refund failed ambiguously: check Stripe for the refund, and leave payment_status 'cancelling' meanwhile (set back to 'payout_pending', the hourly payout run could pay the Helpr first); if the refund did not go out, refund the charge in the Stripe Dashboard less the card fee; once it is there, set payment_status to 'refunded' (and status 'cancelled', unless the job is 'completed': a finished job stays completed). claimed_by 'unrecorded' means the holder is unknown: check Stripe first either way. A row whose claimed_by is instant_book_refund is an instant booking charged with nobody hired (CMP-4, instant_book_captured_not_hired): its refund is AUTOMATIC (card-hold-sweep retries it every run; a definite Stripe refusal pages once on its own). Do NOT set payment_status back to 'escrow': the job is cancelled, so void-cancelled-payments would then refund the same charge a second time. Check Stripe for the refund; if it went out and the job still reads 'cancelling', leave it for the sweep (instant_book_refund_finished closes it once). A crew job whose blocked members are still owed block fees (crew_block_fees, any row but void) is refused by cancel_escrow (Q2133): check Stripe for a refund, set payment_status back to 'escrow' by hand if none went out, then cancel the job so the sweep keeps the fee.`,
      ),
      // ── The DB's settled state vs Stripe's (docs/OPEN.md Q50) ──────────
      // Every check above grades the DB against itself. A job the DB says is
      // settled — payment_status 'cancelled' or 'refunded' — was only ever
      // TRUSTED to have had its money returned. These ask Stripe.
      stripeHoldLive: new Check(
        "stripe_money_live_on_settled_job",
        "critical",
        "The DB says this job's payment is settled (payment_status 'cancelled'/'refunded'), but Stripe's PaymentIntent is still requires_capture (a live card hold) or processing (money still arriving). Nothing will release or refund it: the settlement paths only select jobs still in 'escrow'.",
      ),
      // Q1974: the other direction. The DB says the job is FUNDED, and Stripe
      // says the payment failed or was voided. The webhook that flips such a
      // job to 'failed' (payment_intent.payment_failed / canceled) can be
      // missed, and then nothing else looks: every payout path trusts
      // payment_status.
      stripeFundedPiFailed: new Check(
        "stripe_payment_failed_on_funded_job",
        "critical",
        "The DB says this job is funded (payment_status 'escrow' or 'payout_pending'), but Stripe's PaymentIntent is requires_payment_method (the payment failed, e.g. a bounced bank debit or a declined capture) or canceled (the card hold expired or was voided). The webhook that should have marked it failed was missed. A payout from this job would pay the Helpr money the platform never collected. Hold the payout, look at the PaymentIntent in Stripe, then set payment_status to 'failed' by hand (the poster must pay again) or re-collect.",
      ),
      stripeUnderRefunded: new Check(
        "stripe_charge_not_refunded_on_cancelled_job",
        "critical",
        "A cancelled, undisputed job's charge is captured at Stripe and the platform kept more than the cancellation fee plus the non-refundable service fee (floored at Stripe's real processing cost) plus a first job's kept $2 setup fee (Q1674) — the same ceiling void-cancelled-payments and cancel_escrow refund against. The poster was not given back money the DB says they were.",
      ),
      stripeRefundShort: new Check(
        "stripe_refund_recorded_not_at_stripe",
        "critical",
        "The payment_refunds ledger records MORE refunded on this job than Stripe's charge shows (amount_refunded). The DB, and the poster's screen, say money went back that Stripe never sent (or a refund later failed) — the poster is owed the difference.",
      ),
      stripeRefundUntracked: new Check(
        "stripe_refund_untracked",
        "warning",
        "Stripe refunded MORE on this job's charge than its payment_refunds ledger rows record — a refund moved with no ledger row (a dashboard refund, or a write that failed after the Stripe call). The poster has the money; the books do not.",
      ),
      stripeChargeShape: new Check(
        "stripe_charge_not_the_payment",
        "warning",
        "The PaymentIntent's latest_charge did not capture what the PaymentIntent received (amount_received). This reconciler assumes one charge carries a PaymentIntent's money; here another charge does, so its captured/refunded figures would be partial. Not graded — look at the PaymentIntent's charges in Stripe.",
      ),
      stripePiMissing: new Check(
        "stripe_payment_intent_not_found",
        "warning",
        "jobs.stripe_payment_intent_id names a PaymentIntent the configured Stripe key cannot see (resource_missing). Either the id is wrong or it belongs to the other key mode (test vs live) — so this job's money cannot be reconciled at all.",
      ),
      // Q1220: the Q891 quiet skip is right for a seed job; on a REAL job it
      // hid a stuck payment.
      stripeTestObjectOnRealJob: new Check(
        "stripe_test_object_on_real_job",
        "warning",
        "A REAL (non-seed) job's stripe_payment_intent_id is a Stripe TEST-mode object, so the live key cannot read it and there is no real money behind it. Every money path skips the job, so it is stuck: decide by hand whether it was ever really paid, then fix its payment fields.",
      ),
      // Q1909: the database-side sibling of stripeTestObjectOnRealJob. That one only sees the PaymentIntents this run
      // asks Stripe about; this one reads every money table for a TEST-mode id on a real row (_shared/stripeTestIdScan.ts).
      stripeTestIdOnRealRow: new Check(
        "stripe_test_id_on_real_row",
        "warning",
        "A REAL (non-seed) row in jobs, recurring_visit_payments, payment_refunds, payout_transfers, gift_cards or tips holds a Stripe TEST-mode id (a cs_test_ Checkout Session, or any Stripe id on a row written before Stripe went live on 2026-09-27). The test-mode webhook lets an event that names no one through on the belief that only test rows hold test ids, and refund notices fall back to gift_cards and tips for a recipient, so a sandbox event could reach a real person. Decide by hand where the id came from and clear or correct it; nothing pays or refunds from here.",
      ),
      // ── The single-Helpr cancellation-fee ledger (LOW-2) ───────────────
      // void-cancelled-payments sends a cancelled job's fee to its Helpr as a
      // Stripe transfer (metadata.type = "cancellation_fee") and records it in
      // cancellation_fee_transfers — deliberately NOT payout_transfers, so
      // refundedWithLivePayout and transferFeeMismatch above never see it.
      // Before this ledger the transfer left no row at all. These four make
      // the ledger and Stripe agree in BOTH directions.
      feeLedgerMissingRow: new Check(
        "cancellation_fee_charged_without_ledger_row",
        "critical",
        `A cancelled job's fee is marked charged (cancellation_fee_status='charged', a committed Helpr, settled more than ${SETTLE_WINDOW_HOURS}h ago) but cancellation_fee_transfers has no row for it — the Helpr's share was never claimed, so nothing will send it.`,
      ),
      feeLedgerUnpaid: new Check(
        "cancellation_fee_transfer_not_paid",
        "warning",
        `A cancellation_fee_transfers row has been 'pending' or 'failed' for more than ${SETTLE_WINDOW_HOURS}h — the Helpr is still owed their cancellation fee. void-cancelled-payments retries it hourly; read failure_reason.`,
      ),
      feeRowNoStripe: new Check(
        "cancellation_fee_row_without_stripe_transfer",
        "critical",
        `A cancellation_fee_transfers row records a Stripe transfer (status paid/reversed, or a transfer id) that Stripe's cancellation_fee transfers from the last ${STRIPE_LOOKBACK_DAYS}d do not contain — the ledger says a Helpr was paid that Stripe never paid.`,
      ),
      feeStripeNoRow: new Check(
        "cancellation_fee_stripe_transfer_without_row",
        "critical",
        `A Stripe transfer with metadata.type='cancellation_fee' in the last ${STRIPE_LOOKBACK_DAYS}d has no ledger row recording it (cancellation_fee_transfers, or crew_cancellation_fee_shares for a crew share) — money left the platform that the books do not show.`,
      ),
      feeStripeAmount: new Check(
        "cancellation_fee_transfer_amount_mismatch",
        "critical",
        "A cancellation-fee Stripe transfer's amount differs from its cancellation_fee_transfers.helper_amount — the Helpr was paid a different sum than the ledger (and the poster's fee split) says.",
      ),
      // ── The crew block-fee ledger (Q1390) ─────────────────────────────
      // A poster who blocks a committed crew member close to the start owes
      // that member a fee from the job's escrow (crew_block_fees, written by
      // block_user_and_settle). process-scheduled-payouts and
      // void-cancelled-payments pay it BEFORE they settle the job, so an
      // unpaid row on a settled job means the member was skipped.
      crewBlockFeeUnpaid: new Check(
        "crew_block_fee_unpaid_on_settled_job",
        "warning",
        `A crew_block_fees row is still owed or failed more than ${SETTLE_WINDOW_HOURS}h after its job's payment settled (released, refunded or cancelled). The fee was withheld from the poster's refund and void-cancelled-payments retries it every hour, so the member is still waiting: read failure_reason (a payout hold, no payout account) and pay it or clear the cause.`,
      ),
      crewBlockFeeStripeNoRow: new Check(
        "crew_block_fee_stripe_transfer_without_row",
        "critical",
        `A Stripe transfer with metadata.type='crew_block_fee' in the last ${STRIPE_LOOKBACK_DAYS}d names no crew_block_fees row that records it — money left the platform that the books do not show.`,
      ),
      // `time_credit_balance_drift` was retired with the table it graded.
      // `public.time_credits` was dropped by migration 20260901035602 (its RLS
      // let any signed-in user mint their own credits, and nothing in the app
      // ever minted or spent them). Leaving the check here would have this
      // reconciler read a table that no longer exists on every run — it
      // degrades rather than crashes, but it would then push a
      // "time-credit check skipped" note into every single result, forever,
      // which is how a reconciler's output stops being read.
    };

    const notes: string[] = [];
    const caps: string[] = [];

    // ── Load jobs ────────────────────────────────────────────────────────────
    // Never drop a Supabase `error`: a swallowed failure here would report
    // "all clean" while having scanned nothing, which is worse than no alarm.
    // The column list MUST stay one unbroken string literal. postgrest-js parses
    // the select at the TYPE level to build the row shape, and it can only do
    // that from a literal: `"a, b" + "c, d"` widens to plain `string`, the parser
    // gives up and every row becomes `GenericStringError`, so `job.budget`,
    // `job.helper_id` and the other 20 columns below are all type errors. Written
    // as a `+` concatenation this one query produced 70 of the 120 errors the
    // edge typecheck first reported. Same characters, same query — a template
    // literal or a `+` chain would put it straight back.
    const jobScan = await scanAll<Record<string, unknown>>("jobs", (countOpt) => {
      const q = admin
        .from("jobs")
        .select(
          "id, is_seed, status, payment_status, budget, urgent_fee, date_needed, start_time, cancelled_at, helper_id, helper_confirmed_at, cancellation_fee, cancellation_fee_status, late_cancellation, platform_fee_amount, helper_fee_percent, helper_fee_flat_cents, poster_fee_flat_cents, is_group_job, helpers_needed, has_active_dispute, dispute_status, poster_completed_at, helper_completed_at, payout_scheduled_at, updated_at, stripe_payment_intent_id, stripe_session_id, customer_fee_amount, onboarding_fee_amount",
          countOpt,
        )
        // Paging without an ORDER BY is sampling, not paging: the cap and the
        // offset both apply after the sort, and with no sort there is no
        // stable one. `id` is the primary key.
        .order("id", { ascending: true });
      return includeSeed ? q : q.eq("is_seed", false);
    });
    if (jobScan.error) throw new Error(`jobs read failed: ${jobScan.error.message}`);
    const jobsCap = scanDefect("jobs", jobScan);
    if (jobsCap) caps.push(jobsCap);

    const jobRows = jobScan.rows;
    const jobById = new Map(jobRows.map((j) => [j.id as string, j]));

    // A crew has no lead (Q407, 20260925154606): a cancelled group job's fee
    // is the sum of its crew_cancellation_fee_shares rows, each re-priced from
    // the job's own fields exactly as void-cancelled-payments settles it. A
    // row that does not match its recomputation makes the expectation NaN, so
    // the stored fee is always flagged against it.
    const cancelledCrewIds = jobRows
      .filter((j) => j.status === "cancelled" && j.is_group_job === true)
      .map((j) => j.id as string);
    const crewSharesByJob = new Map<string, CrewFeeShareRow[]>();
    if (cancelledCrewIds.length > 0) {
      const { data: shareRows, error: shareErr } = await admin
        .from("crew_cancellation_fee_shares")
        .select("job_id, helper_id, committed, share_basis_cents, share_amount, status")
        .in("job_id", cancelledCrewIds);
      // Before 20260925154606 deploys the ledger does not exist, and no crew
      // cancelled without a lead can exist either (the backfill is in the same
      // migration): "no table" is "no shares". Any other error fails the run.
      const missingTable = !!shareErr && (shareErr.code === "42P01" || shareErr.code === "PGRST205");
      if (shareErr && !missingTable) throw new Error(`crew_cancellation_fee_shares read failed: ${shareErr.message}`);
      for (const r of (shareRows ?? []) as Array<CrewFeeShareRow & { job_id: string }>) {
        const list = crewSharesByJob.get(r.job_id) ?? [];
        list.push(r);
        crewSharesByJob.set(r.job_id, list);
      }
    }
    // Owner 2026-10-30: poster_cancel_job records $0, not late, when the hired Helpr had not verified
    // their ID, and writes job_cancel_id_waivers in the same transaction. That row is the only thing that
    // explains a 0 below the ladder: the Helpr may verify later, and any other 0 is still a real mismatch.
    // A crew needs none: its shares carry their own committed flag. Q1415 (e): the same row (reason 'payee_frozen')
    // explains a 0 for a confirmed Helpr who was banned or under an open ban review at the cancel.
    const waiverCandidates = jobRows
      .filter((j) => j.status === "cancelled" && j.is_group_job !== true && !!j.helper_id && money(j.cancellation_fee) <= EPSILON)
      .map((j) => j.id as string);
    const idWaivedJobs = new Set<string>();
    if (waiverCandidates.length > 0) {
      const { data: waiverRows, error: waiverErr } = await admin
        .from("job_cancel_id_waivers")
        .select("job_id")
        .in("job_id", waiverCandidates);
      // Before the migration deploys the table does not exist, and no such cancel can exist either.
      const noWaiverTable = !!waiverErr && (waiverErr.code === "42P01" || waiverErr.code === "PGRST205");
      if (waiverErr && !noWaiverTable) throw new Error(`job_cancel_id_waivers read failed: ${waiverErr.message}`);
      for (const r of (waiverRows ?? []) as Array<{ job_id: string }>) idWaivedJobs.add(r.job_id);
    }
    /** What this cancelled job's fee must be: the single ladder, or the crew's re-priced ledger. */
    const expectedCancellationFee = (job: Record<string, unknown>): number => {
      if (idWaivedJobs.has(job.id as string)) return 0;
      if (job.is_group_job === true) {
        const priced = crewCancellationFee(
          {
            budget: money(job.budget),
            date_needed: job.date_needed as string | null,
            start_time: job.start_time as string | null,
            cancelled_at: job.cancelled_at as string | null,
          },
          crewSharesByJob.get(job.id as string) ?? [],
        );
        return priced.mismatch ? Number.NaN : priced.total;
      }
      return computeCancellationFee({
        budget: money(job.budget),
        date_needed: job.date_needed as string | null,
        // Required by CancellationFeeJob: without it the recomputation
        // silently falls back to the midnight anchor and would 'confirm'
        // the very overcharge this reconciliation exists to catch.
        start_time: job.start_time as string | null,
        cancelled_at: job.cancelled_at as string | null,
        helper_id: job.helper_id as string | null,
        // Required by CancellationFeeJob since 2026-09-08: a Helpr who was
        // offered the job but never accepted is not committed, and the fee
        // ladder no longer charges for them. Omitting it here would make the
        // reconciliation flag every correctly-zeroed row as a mismatch.
        helper_confirmed_at: job.helper_confirmed_at as string | null,
      });
    };

    // Q2000 (owner, 2026-10-17, option A): a late-cancelled single-Helpr job
    // paid partly by gift and partly by card, whose gift can never pay its part
    // of the fee (the donation behind it was refunded or charged back, or the
    // gift was already given back), is settled by void-cancelled-payments with
    // the fee CAPPED at what the card covered, and stamped with that fee. Its
    // stored fee is below the ladder on purpose. Accepted only when the job
    // carries such a gift AND the fee ledger agrees with the stamp (a zero fee
    // has no row); anything else still reports. An unreadable lookup accepts
    // nothing (fails closed).
    const cappedFeeJobs = new Set<string>();
    {
      const candidates = jobRows.filter((job) =>
        job.status === "cancelled" && job.is_group_job !== true && !!job.stripe_payment_intent_id &&
        (job.payment_status === "refunded") &&
        money(job.cancellation_fee) + EPSILON < expectedCancellationFee(job)
      ).map((job) => job.id as string);
      if (candidates.length) {
        const [{ data: capGifts, error: capGiftErr }, { data: capFees, error: capFeeErr }] = await Promise.all([
          admin.from("gift_cards").select("job_id, restored_from_job_id, status, payment_status, amount")
            .or(`job_id.in.(${candidates.join(",")}),restored_from_job_id.in.(${candidates.join(",")})`),
          admin.from("cancellation_fee_transfers").select("job_id, fee_amount").in("job_id", candidates),
        ]);
        if (capGiftErr || capFeeErr) {
          notes.push(`capped cancellation fees not checked, none accepted: ${(capGiftErr ?? capFeeErr)!.message}`);
        } else {
          for (const id of candidates) {
            const gifts = ((capGifts ?? []) as Array<{ job_id: string | null; restored_from_job_id: string | null; status: string | null; payment_status: string | null; amount: number | string | null }>);
            const stored = money(jobById.get(id)?.cancellation_fee);
            const spent = gifts.filter((g) => g.job_id === id && g.status === "redeemed");
            const replacement = gifts.filter((g) => g.restored_from_job_id === id);
            // Review of 8354ebb0e #2: a replacement gift alone is every normal
            // partial restore. It explains a capped fee only when the restore
            // gave the gift back WHOLE (it kept nothing toward the fee). A cap
            // that also used a kept part of the gift is rare and still reports,
            // for a person to check (fails closed).
            const keptOfGift = spent.length === 1 && replacement.length === 1
              ? money(spent[0].amount) - money(replacement[0].amount)
              : null;
            const giftGone = spent.some((g) => g.payment_status !== "paid") ||
              (keptOfGift !== null && Math.abs(keptOfGift) <= EPSILON);
            if (!giftGone) continue;
            const rows = ((capFees ?? []) as Array<{ job_id: string; fee_amount: number | string | null }>).filter((r) => r.job_id === id);
            const ledgerAgrees = stored <= EPSILON
              ? rows.length === 0
              : rows.length === 1 && Math.abs(money(rows[0].fee_amount) - stored) <= EPSILON;
            if (ledgerAgrees) cappedFeeJobs.add(id);
          }
          if (cappedFeeJobs.size) notes.push(`cancellation fees capped at the card (Q2000, gift uncollectable): ${[...cappedFeeJobs].join(", ")}`);
        }
      }
    }

    // ── Cancelled-job checks ─────────────────────────────────────────────────
    for (const job of jobRows) {
      if (job.status !== "cancelled") continue;
      // A dispute decided for the poster (rpc_decide_dispute) sets 'cancelled'
      // with dispute_status 'resolved' and never stamps cancelled_at. The
      // decision governs its money, not the cancellation ladder: read as a
      // cancellation it "owes" a 50% fee and pages critical (Q336).
      if (job.dispute_status === "resolved" && !job.cancelled_at) continue;

      // Q1971: a job cancelled because its bank payment failed
      // (cancel_job_after_failed_bank_payment, payment_status 'failed') holds
      // no money, so it owes no fee and its late flag has no truth: nobody
      // chose to cancel. Recomputing the ladder would page every one of them.
      const noMoneyArrived = job.payment_status === "failed";
      // Recompute from the SAME module void-cancelled-payments settles with.
      const storedFee = money(job.cancellation_fee);
      // Q2000: a fee capped at the card (above) is what was owed.
      const expectedFee = noMoneyArrived ? 0 : cappedFeeJobs.has(job.id as string) ? storedFee : expectedCancellationFee(job);

      if (!(Math.abs(storedFee - expectedFee) <= EPSILON)) {
        checks.cancellationFee.add({
          job_id: job.id,
          stored_fee: storedFee,
          expected_fee: expectedFee,
          budget: money(job.budget),
          has_helper: !!job.helper_id,
        });
      }

      // late_cancellation is the <24h tier. Only derivable when a helper was
      // assigned and the schedule is known; otherwise the flag has no defined
      // truth and is skipped rather than guessed at.
      // CHANGED 2026-09-08: gated on commitment, not assignment. A merely
      // offered Helpr is charged 0%, so late_cancellation is written false and
      // an assignment-based expectation here would flag every one of those.
      if (!noMoneyArrived && helperIsCommitted({ helper_id: job.helper_id as string | null, helper_confirmed_at: job.helper_confirmed_at as string | null }) && job.date_needed) {
        const hrs = hoursUntilJob(
          job.date_needed as string,
          job.cancelled_at as string | null,
          job.start_time as string | null,
        );
        const expectedLate = hrs < 24 && !idWaivedJobs.has(job.id as string);
        if (!!job.late_cancellation !== expectedLate) {
          checks.lateFlag.add({
            job_id: job.id,
            stored: !!job.late_cancellation,
            expected: expectedLate,
            hours_until_job: Math.round(hrs * 100) / 100,
          });
        }
      }

      // Status coherence — only on jobs whose escrow has actually been settled
      // by the cron. A freshly cancelled job still in escrow has not been
      // charged yet, so a null status there is correct, not a finding.
      const settled = job.payment_status === "refunded" || job.payment_status === "cancelled";
      if (settled) {
        const charged = job.cancellation_fee_status === "charged";
        if (charged && expectedFee <= 0) {
          checks.feeStatus.add({ job_id: job.id, status: job.cancellation_fee_status, expected_fee: expectedFee });
        } else if (!charged && expectedFee > 0) {
          checks.feeStatus.add({
            job_id: job.id,
            status: job.cancellation_fee_status,
            expected_fee: expectedFee,
            note: "fee owed but never marked charged",
          });
        }
      }

      if (storedFee > 0 && !helperIsCommitted({ helper_id: job.helper_id as string | null, helper_confirmed_at: job.helper_confirmed_at as string | null })) {
        checks.feeNoHelper.add({ job_id: job.id, cancellation_fee: storedFee });
      }
    }

    // ── The single-Helpr cancellation-fee ledger (LOW-2) ─────────────────────
    // Read in full (scanAll) and compared against the jobs above here, and
    // against Stripe's own cancellation_fee transfers further down. A short or
    // failed read skips every fee-ledger check with a note (a degraded run),
    // because a partial ledger would MANUFACTURE "no row" criticals. The table
    // ships in the same commit as this check, so a missing table is a defect,
    // not "no rows": no 42P01 tolerance.
    type FeeLedgerRow = {
      id: string;
      job_id: string;
      helper_id: string | null;
      status: string;
      stripe_transfer_id: string | null;
      helper_amount: number | string | null;
      created_at: string | null;
      updated_at: string | null;
      /** Q2356: this fee's transfers Stripe reported failed or canceled (no money left for them). */
      failed_transfer_ids?: string[] | null;
    };
    // Hits are held until the end so a hit on an is_seed job outside the
    // default scan can be routed like every other seed hit (see Emit).
    const feeHits: Array<{ check: Check; hit: Record<string, unknown> }> = [];
    /** Q1241: a held Helpr's waiting cancellation-fee rows (reported, never warned). */
    const heldFeeRows: Array<{ job_id: string; fee_transfer_id: string; helper_id: string }> = [];
    const feeScan = await scanAll<FeeLedgerRow>("cancellation_fee_transfers", (countOpt) =>
      admin
        .from("cancellation_fee_transfers")
        .select("id, job_id, helper_id, status, stripe_transfer_id, helper_amount, created_at, updated_at, failed_transfer_ids", countOpt)
        .order("id", { ascending: true }),
    );
    const feeLedgerDefect = feeScan.error
      ? `cancellation_fee_transfers read failed: ${feeScan.error.message}`
      : scanDefect("cancellation_fee_transfers", feeScan);
    const feeRows: FeeLedgerRow[] = feeLedgerDefect ? [] : feeScan.rows;
    if (feeLedgerDefect) {
      notes.push(`cancellation-fee ledger checks skipped: ${feeLedgerDefect}`);
    } else {
      const feeNowMs = Date.now();
      const rowByPair = new Set(feeRows.map((r) => `${r.job_id}:${r.helper_id ?? ""}`));
      for (const job of jobRows) {
        if (job.status !== "cancelled") continue;
        if (!job.cancelled_at && job.dispute_status === "resolved") continue;
        // A crew without a lead is paid through crew_cancellation_fee_shares.
        if (!job.helper_id) continue;
        if (job.cancellation_fee_status !== "charged") continue;
        // void-cancelled-payments sends nothing (and claims no row) for a
        // zero fee.
        if (money(job.cancellation_fee) <= 0) continue;
        if (job.payment_status !== "refunded" && job.payment_status !== "cancelled") continue;
        // void-cancelled-payments claims the row BEFORE it marks the job
        // charged, so a settled, charged job with no row is a claim that
        // failed. The grace only absorbs clock skew between the two writes.
        const settledAt = latest(job.updated_at, job.cancelled_at);
        if (settledAt !== null && feeNowMs - settledAt < SETTLE_WINDOW_MS) continue;
        if (rowByPair.has(`${job.id}:${job.helper_id}`)) continue;
        feeHits.push({
          check: checks.feeLedgerMissingRow,
          hit: { job_id: job.id, helper_id: job.helper_id, cancellation_fee: money(job.cancellation_fee) },
        });
      }
      // Q1241: void-cancelled-payments claims a fee row 'pending' BEFORE it
      // checks the payout hold, so a held Helpr's fee waits there ON PURPOSE
      // for the length of the hold (it is sent on the first run after the
      // release). Reported in `cancellation_fee_held`, never warned. Only an
      // UNSENT claim (pending, no transfer id) is exempt: a failed transfer, or
      // money sent but never stamped, still reports for a held Helpr (review
      // of Q1241). FAIL
      // CLOSED: an unreadable hold exempts nothing and degrades the run.
      const waitingFeeRows = feeRows.filter((r) => r.status === "pending" || r.status === "failed");
      let feeHolds: ReadonlyMap<string, unknown> = new Map<string, unknown>();
      if (waitingFeeRows.length) {
        const helperIds = [...new Set(waitingFeeRows.map((r) => r.helper_id).filter((h): h is string => !!h))];
        const feeHoldLookup = await readPayoutHolds(helperIds);
        if (feeHoldLookup.ok) feeHolds = feeHoldLookup.holds;
        else notes.push(`payout hold read failed, no held cancellation fee exempted: ${feeHoldLookup.message}`);
      }
      for (const r of feeRows) {
        if (r.status !== "pending" && r.status !== "failed") continue;
        const since = latest(r.updated_at, r.created_at);
        if (since !== null && feeNowMs - since < SETTLE_WINDOW_MS) continue;
        if (r.status === "pending" && !r.stripe_transfer_id && r.helper_id && feeHolds.has(r.helper_id)) {
          heldFeeRows.push({ job_id: r.job_id, fee_transfer_id: r.id, helper_id: r.helper_id });
          continue;
        }
        feeHits.push({
          check: checks.feeLedgerUnpaid,
          hit: { job_id: r.job_id, fee_transfer_id: r.id, status: r.status, stripe_transfer_id: r.stripe_transfer_id, helper_amount: money(r.helper_amount) },
        });
      }
    }

    // ── Crew block fees (Q1390) ──────────────────────────────────────────────
    // Read whole (one row per spot a block closed; small). Before the
    // migration deploys there is no table and so no fee.
    const blockFeeCentsByJob = new Map<string, number>();
    {
      const { data: bfRows, error: bfErr } = await admin
        .from("crew_block_fees")
        .select("id, job_id, helper_id, fee_cents, status, created_at");
      const bfMissing = !!bfErr && (bfErr.code === "42P01" || bfErr.code === "PGRST205");
      if (bfErr && !bfMissing) {
        notes.push(`crew block-fee checks skipped: crew_block_fees read failed (${bfErr.message})`);
      } else {
        const rows = (bfRows ?? []) as Array<{ id: string; job_id: string; helper_id: string | null; fee_cents: number; status: string; created_at: string | null }>;
        for (const r of rows) {
          if (r.status === "paid") blockFeeCentsByJob.set(r.job_id, (blockFeeCentsByJob.get(r.job_id) ?? 0) + Number(r.fee_cents ?? 0));
        }
        const unpaid = rows.filter((r) => r.status === "owed" || r.status === "failed");
        if (unpaid.length > 0) {
          const ids = [...new Set(unpaid.map((r) => r.job_id))];
          const { data: bfJobs, error: bfJobErr } = await admin.from("jobs").select("id, payment_status, updated_at").in("id", ids);
          if (bfJobErr) {
            notes.push(`crew block-fee settled-job check skipped: jobs read failed (${bfJobErr.message})`);
          } else {
            // Settled more than the window ago. jobs.updated_at is the last
            // write, normally the settlement flip; a later write (a review, a
            // tip) only delays the report, never invents one (lh-money-escrow
            // review, nit 4). The hourly sweep has had its chances by then.
            const settled = new Set(
              ((bfJobs ?? []) as Array<{ id: string; payment_status: string | null; updated_at: string | null }>)
                .filter((j) => j.payment_status === "released" || j.payment_status === "refunded" || j.payment_status === "cancelled")
                .filter((j) => {
                  const at = ts(j.updated_at);
                  return at === null || Date.now() - at >= SETTLE_WINDOW_MS;
                })
                .map((j) => j.id),
            );
            for (const r of unpaid) {
              if (!settled.has(r.job_id)) continue;
              checks.crewBlockFeeUnpaid.add({ job_id: r.job_id, block_fee_id: r.id, helper_id: r.helper_id, status: r.status, fee_cents: r.fee_cents });
            }
          }
        }
      }
    }

    // ── Impossible escrow states ─────────────────────────────────────────────
    const nowMs = Date.now();
    for (const job of jobRows) {
      if (job.payment_status !== "escrow") continue;
      if (job.status !== "cancelled" && job.status !== "completed") continue;

      // When did this job become terminal? That is the clock the settlement
      // cron runs against, so it is the clock the grace is measured from.
      const terminalAt = job.status === "cancelled"
        ? ts(job.cancelled_at)
        // A completed job legitimately holds escrow through the auto-complete
        // window (one party marked it done, the other still has APPROVAL_WINDOW_HOURS
        // to confirm or dispute) before auto-release-payment touches it.
        : latest(job.poster_completed_at, job.helper_completed_at);
      // Fall back to updated_at rather than skipping: an unknown timestamp must
      // not become a silent exemption.
      const base = terminalAt ?? ts(job.updated_at) ?? 0;
      const graceMs = SETTLE_WINDOW_MS +
        (job.status === "completed" ? APPROVAL_WINDOW_HOURS * 60 * 60 * 1000 : 0);

      if (nowMs - base <= graceMs) continue;

      checks.escrowTerminal.add({
        job_id: job.id,
        status: job.status,
        terminal_at: terminalAt === null ? null : new Date(base).toISOString(),
        hours_stuck: Math.round(((nowMs - base) / 3_600_000) * 100) / 100,
      });
    }

    // ── Q2367: a reviewed approval stall that still holds escrow ─────────────
    {
      const stalled = jobRows.filter((job) =>
        job.payment_status === "escrow" &&
        job.status !== "cancelled" && job.status !== "completed" &&
        job.has_active_dispute !== true &&
        job.poster_completed_at == null &&
        ts(job.helper_completed_at) !== null &&
        nowMs - (ts(job.helper_completed_at) ?? nowMs) > REVIEWED_APPROVAL_DAYS * 86_400_000);
      if (stalled.length > 0) {
        const { data: openRows, error: openErr } = await admin
          .from("job_approval_escalations")
          .select("job_id")
          .in("job_id", stalled.map((j) => String(j.id)))
          .is("resolved_at", null);
        if (openErr) {
          // Never a silent pass: the check did not run, and the run says so.
          notes.push(`job_approval_escalations read failed, reviewed_approval_still_held not evaluated: ${openErr.message}`);
        } else {
          const open = new Set(((openRows ?? []) as Array<{ job_id: string }>).map((r) => r.job_id));
          for (const job of stalled) {
            if (open.has(String(job.id))) continue;
            checks.reviewedApprovalStillHeld.add({
              job_id: job.id,
              status: job.status,
              helper_completed_at: job.helper_completed_at,
              days_waiting: Math.round(((nowMs - (ts(job.helper_completed_at) ?? nowMs)) / 86_400_000) * 10) / 10,
            });
          }
        }
      }
    }

    // ── Payouts that were promised and never moved ───────────────────────────
    // This whole reconciler used to skip anything not in 'escrow' (`if
    // (job.payment_status !== "escrow") continue`), which left the single most
    // expensive terminal state unwatched. A job reaches `payout_pending` only
    // after auto-release-payment has told the helper "you will be paid in 24
    // hours", so a job stuck there is a promise the platform made and did not
    // keep — and it is exactly where an unguarded release write leaves a job
    // whose transfer already went out, and where a payout that failed with
    // nothing recorded leaves one whose transfer never did. Neither had an
    // alarm.
    //
    // PAYOUT HOLDS (Q764). An admin's hold (public.payout_holds) keeps a
    // Helpr's due jobs in payout_pending ON PURPOSE: every payout path refuses
    // them until the hold is released. Those jobs are not stranded, so they are
    // reported in `payout_pending_held` (body only, no page) instead of here.
    // A crew job is held when every member still UNPAID is held (its release
    // waits for every member; Q1240: one held member used to exempt the whole
    // job). FAIL CLOSED: if the holds or the roster cannot be read, nothing is
    // exempted and the run is degraded, so it keeps paging.
    //
    // ── Payout ledger ────────────────────────────────────────────────────────
    // Read HERE, above the hold exemption below, because that exemption needs
    // to know which crew members were already paid (Q1240).
    type TransferRow = {
      job_id: string;
      helper_id?: string | null;
      amount_cents: number | null;
      platform_fee_cents: number | null;
      status: string | null;
      stripe_transfer_id: string | null;
      metadata?: { onboarding_fee_cents?: unknown } | null;
    };
    const transferScan = await scanAll<TransferRow>("payout_transfers", (countOpt) =>
      admin
        .from("payout_transfers")
        .select("job_id, helper_id, amount_cents, platform_fee_cents, status, stripe_transfer_id, metadata", countOpt)
        .order("id", { ascending: true }),
    );
    if (transferScan.error) throw new Error(`payout_transfers read failed: ${transferScan.error.message}`);
    // A TRUNCATED payout ledger does not hide findings here — it MANUFACTURES
    // them. `paidJobIds` is built from whatever came back, so every `released`
    // job whose transfer row fell outside a short read is reported as
    // `released_without_payout_transfer`: "money supposedly left, with no
    // record of where." That is a CRITICAL, and a critical that fires because a
    // scan came up short is how an alarm gets muted. `transferFeeMismatch` has
    // the same exposure for the same reason.
    //
    // So both ledger checks degrade to "skipped", exactly as the dispute
    // cross-check below already does. Skipping is recorded in `notes`, which
    // feeds the defect count and the degraded Slack alert, so the skip is
    // louder than the false criticals would have been — and honest.
    const transferCap = scanDefect("payout_transfers", transferScan);
    const transfers = transferScan.rows;

    // Only rows where money actually moved count as "this job was paid".
    //
    // This used to be `status !== 'reversed'`, an allow-everything-else test
    // that was correct only because 'failed' rows never existed — nothing in
    // the payout set ever wrote one. They do now (the claim protocol in
    // _shared/payoutClaim.ts records every failed attempt), and so do 'pending'
    // CLAIM rows written moments before a transfer that may never happen. Under
    // the old test both would have counted as payment, and
    // `released_without_payout_transfer` — a critical check — would have gone
    // quiet on exactly the jobs it exists to catch.
    // Money is out, and stayed out, iff the row is 'paid' — or 'pending' with a
    // REAL Stripe transfer id, which is the brief window between
    // transfers.create returning and the row being stamped paid.
    //
    // 'reversed' and 'reversal_cleared' both mean money was clawed back, so
    // neither counts. A 'pending' row with a NULL id is a CLAIM taken moments
    // before a transfer that may never happen, and 'failed'/'canceled' are
    // attempts that moved nothing.
    const isSettledTransfer = (t: { status: unknown; stripe_transfer_id?: unknown }) =>
      String(t.status) === "paid" ||
      (String(t.status) === "pending" && t.stripe_transfer_id != null);

    // Each job's members whose payout settled. On a TRUNCATED ledger nobody
    // counts as paid, so a crew is exempted only when every member is held:
    // fail closed toward paging.
    const paidMembersByJob = new Map<string, Set<string>>();
    if (!transferCap) {
      for (const t of transfers) {
        if (!t.helper_id || !isSettledTransfer(t)) continue;
        const set = paidMembersByJob.get(t.job_id) ?? new Set<string>();
        set.add(t.helper_id);
        paidMembersByJob.set(t.job_id, set);
      }
    }

    // Q2173: a deduction no settled payout withheld. Job-scoped (seed policy follows
    // `jobById`); skipped on a truncated ledger, which would manufacture hits.
    // Q2245 (d): take_helpr_fault_fee books a lapsed series visit's card-fee debt
    // in helpr_card_fee_debt_deductions under the same payout_ref, read the same way.
    for (const dedTable of ["job_helpr_fault_fee_deductions", "helpr_card_fee_debt_deductions"] as const) {
      const dedScan = await scanAll<{ id: string; payout_ref: string; deducted_cents: number; created_at: string }>(
        dedTable,
        (countOpt) =>
          admin
            .from(dedTable)
            .select("id, payout_ref, deducted_cents, created_at", countOpt)
            .order("id", { ascending: true }),
      );
      const dedCap = scanDefect(dedTable, dedScan);
      if (dedCap || transferCap) {
        notes.push(`Helpr-fault deduction check skipped (${dedTable}): ${dedCap ?? transferCap}`);
      } else {
        const withheldJobs = new Set(
          transfers
            .filter((t) => isSettledTransfer(t) && money((t.metadata as { helpr_fault_fee_cents?: unknown } | null)?.helpr_fault_fee_cents) > 0)
            .map((t) => t.job_id),
        );
        const settledBefore = Date.now() - SETTLE_WINDOW_MS;
        for (const d of dedScan.rows) {
          const jobId = String(d.payout_ref ?? "").replace(/^job_payout_/, "");
          if (!jobById.has(jobId) || withheldJobs.has(jobId)) continue;
          const at = ts(d.created_at);
          if (at !== null && at > settledBefore) continue;
          checks.helprFaultDeductionNotWithheld.add({ job_id: jobId, deduction_id: d.id, deducted_cents: d.deducted_cents, deduction_table: dedTable });
        }
      }
    }

    const pendingRows = jobRows.filter((j) => j.payment_status === "payout_pending");
    const heldPayoutJobs: Array<{ job_id: string; helper_ids: string[]; job_hold?: true }> = [];
    const heldJobIds = new Set<string>();
    if (pendingRows.length) {
      const membersByJob = new Map<string, string[]>();
      for (const j of pendingRows) if (j.helper_id) membersByJob.set(j.id as string, [j.helper_id as string]);
      const crewPending = pendingRows.filter((j) => j.is_group_job === true).map((j) => j.id as string);
      let rosterOk = true;
      if (crewPending.length) {
        const pendingRoster = await scanAllIn<Record<string, unknown>>(
          "group_job_helpers",
          crewPending,
          (chunk, countOpt) =>
            admin
              .from("group_job_helpers")
              .select("id, job_id, helper_id", countOpt)
              .order("id", { ascending: true })
              .in("job_id", chunk),
        );
        const rosterCap = pendingRoster.error
          ? `group_job_helpers read failed (${pendingRoster.error.message})`
          : scanDefect("group_job_helpers", pendingRoster);
        if (rosterCap) {
          rosterOk = false;
          notes.push(`payout hold exemption skipped for crew jobs: ${rosterCap}`);
        } else {
          for (const r of pendingRoster.rows) {
            if (!r.helper_id) continue;
            const list = membersByJob.get(r.job_id as string) ?? [];
            list.push(r.helper_id as string);
            membersByJob.set(r.job_id as string, list);
          }
        }
      }
      const holdLookup = await readPayoutHolds([...membersByJob.values()].flat());
      if (!holdLookup.ok) {
        notes.push(`payout hold read failed, no held payout exempted: ${holdLookup.message}`);
      } else {
        for (const [jobId, members] of membersByJob) {
          const isCrew = crewPending.includes(jobId);
          if (isCrew && !rosterOk) continue;
          // Exempt only when EVERY member still owed is held (Q1240): one held
          // member must not hide an unheld one whose leg is stuck, and a job
          // whose members were all paid but never flipped is not "held".
          const held = members.filter((m) => holdLookup.holds.has(m));
          const paid = paidMembersByJob.get(jobId);
          const unpaid = members.filter((m) => !paid?.has(m));
          const unpaidHeld = unpaid.filter((m) => holdLookup.holds.has(m));
          if (unpaidHeld.length > 0 && unpaidHeld.length === unpaid.length) {
            heldJobIds.add(jobId);
            heldPayoutJobs.push({ job_id: jobId, helper_ids: [...new Set(held)] });
          }
        }
      }
      // Q1902 (b) (lh-money-escrow review of 7133adc73, #3): a JOB payout hold
      // (public.job_payout_holds, Q1491: an underfunded gift difference payment)
      // keeps the job in payout_pending ON PURPOSE too: the payout_transfers claim
      // trigger refuses it until an admin releases it. Reported as held
      // (job_hold: true), never as stranded. FAIL CLOSED: an unreadable table
      // exempts nothing and the run is degraded, so it keeps paging.
      const jobHoldLookup = await loadJobPayoutHolds(admin, pendingRows.map((j) => j.id as string));
      if (!jobHoldLookup.ok) {
        notes.push(`job payout hold read failed, no job-held payout exempted: ${jobHoldLookup.message}`);
      } else {
        for (const jobId of jobHoldLookup.jobs) {
          if (heldJobIds.has(jobId)) continue;
          heldJobIds.add(jobId);
          heldPayoutJobs.push({ job_id: jobId, helper_ids: [], job_hold: true });
        }
      }
    }
    for (const job of jobRows) {
      if (job.payment_status !== "payout_pending") continue;
      if (heldJobIds.has(job.id as string)) continue;
      // Keyed on the SCHEDULED time, not on when the row was last touched: the
      // schedule is the promise, and `updated_at` moves for unrelated reasons.
      // A row with no schedule at all is still graded (falling back to
      // updated_at) rather than exempted — an unknown timestamp must not become
      // a silent pass, which is the same rule the escrow check above follows.
      const dueAt = ts(job.payout_scheduled_at) ?? ts(job.updated_at) ?? 0;
      if (nowMs - dueAt <= PAYOUT_WINDOW_MS) continue;
      checks.payoutStranded.add({
        job_id: job.id,
        budget: money(job.budget),
        payout_scheduled_at: job.payout_scheduled_at ?? null,
        hours_overdue: Math.round(((nowMs - dueAt) / 3_600_000) * 100) / 100,
      });
    }

    // ── Cancels that claimed the job and never finished (Q456) ───────────────
    // Keyed on updated_at: the claim write is the last touch a stranded cancel
    // gets, and an unrelated later write only delays the alarm, never hides it.
    // Q1323: job_refund_claims names the claim's holder (cancel_escrow or a
    // full admin refund); the page no longer guesses it from helper_id.
    const strandedCancelling = jobRows.filter((job) =>
      job.payment_status === "cancelling" && nowMs - (ts(job.updated_at) ?? 0) > CANCELLING_WINDOW_MS);
    const holderByJob = new Map<string, string>();
    if (strandedCancelling.length > 0) {
      const { data: claimRows, error: claimErr } = await admin
        .from("job_refund_claims")
        .select("job_id, claimed_by")
        .in("job_id", strandedCancelling.map((j) => String(j.id)));
      // Before 20261005064908 deploys the table does not exist: every holder reads "unrecorded".
      const claimTableMissing = !!claimErr && (claimErr.code === "42P01" || claimErr.code === "PGRST205");
      if (claimErr && !claimTableMissing) notes.push(`job_refund_claims read failed, stranded claims show holder unrecorded: ${claimErr.message}`);
      for (const r of (claimRows ?? []) as Array<{ job_id: string; claimed_by: string }>) holderByJob.set(r.job_id, r.claimed_by);
    }
    for (const job of strandedCancelling) {
      const claimedAt = ts(job.updated_at) ?? 0;
      checks.cancellingStranded.add({
        job_id: job.id,
        status: job.status,
        budget: money(job.budget),
        hours_stuck: Math.round(((nowMs - claimedAt) / 3_600_000) * 100) / 100,
        claimed_by: holderByJob.get(String(job.id)) ?? "unrecorded",
        // CMP-4 money review (2026-11-01): the automatic instant-book refund's claim says so on the row itself, so
        // nobody "finishes" it by setting escrow back (void-cancelled would refund the cancelled job again).
        ...(holderByJob.get(String(job.id)) === "instant_book_refund" ? { what_to_do: INSTANT_BOOK_REFUND_STRANDED_NOTE } : {}),
      });
    }

    // ── Released / paying-out jobs ───────────────────────────────────────────
    const payoutJobs = jobRows.filter(
      (j) => j.payment_status === "released" || j.payment_status === "payout_pending",
    );

    // Each payout-stage crew's hired members and their frozen shares (Q407).
    const crewJobIds = payoutJobs.filter((j) => j.is_group_job === true).map((j) => j.id as string);
    const crewShareBy = new Map<string, Map<string, number | null>>();
    let crewRosterRead = true;
    if (crewJobIds.length) {
      let rosterScan = await scanAllIn<Record<string, unknown>>(
        "group_job_helpers",
        crewJobIds,
        (chunk, countOpt) =>
          admin
            .from("group_job_helpers")
            .select("id, job_id, helper_id, share_cents", countOpt)
            .order("id", { ascending: true })
            .in("job_id", chunk),
      );
      // Before 20260925154606 there are no frozen shares: read the roster
      // without them (the per-member tier check then has nothing to grade).
      if (rosterScan.error && ((rosterScan.error as { code?: string }).code === "42703" || /column [^ ]*(share_cents|slot_no)[^ ]* does not exist/i.test(rosterScan.error.message))) {
        rosterScan = await scanAllIn<Record<string, unknown>>(
          "group_job_helpers",
          crewJobIds,
          (chunk, countOpt) =>
            admin
              .from("group_job_helpers")
              .select("id, job_id, helper_id", countOpt)
              .order("id", { ascending: true })
              .in("job_id", chunk),
        );
      }
      const rosterCap = rosterScan.error ? `group_job_helpers read failed (${rosterScan.error.message})` : scanDefect("group_job_helpers", rosterScan);
      if (rosterCap) {
        crewRosterRead = false;
        notes.push(`crew payout checks skipped: ${rosterCap}`);
      } else {
        for (const r of rosterScan.rows) {
          if (!r.helper_id) continue;
          const m = crewShareBy.get(r.job_id as string) ?? new Map<string, number | null>();
          m.set(r.helper_id as string, r.share_cents == null ? null : Number(r.share_cents));
          crewShareBy.set(r.job_id as string, m);
        }
      }
    }

    for (const job of payoutJobs) {
      // A crew's job-level platform_fee_amount is an escrow-time stamp for no
      // one in particular (process-scheduled-payouts deliberately leaves it on a
      // group job); each member's commission is graded per transfer below.
      if (job.is_group_job === true) continue;
      const pct = job.helper_fee_percent === null || job.helper_fee_percent === undefined
        ? null
        : Number(job.helper_fee_percent);
      if (pct === null || !Number.isFinite(pct)) continue;

      // release-payout divides the budget across helpers on a group job before
      // taking commission, so the reconciler must divide the same way.
      const helpers = job.is_group_job ? Math.max(1, Number(job.helpers_needed ?? 1)) : 1;
      const perHelperBudget = money(job.budget) / helpers;
      // The job's own fee model (F3): flat 5% + 70c on budget + urgent bonus
      // when stamped, the tier commission on the budget otherwise. Graded the
      // way release-payout computes it, or every flat job would page.
      const expected = jobHelprCommissionDollars(job, perHelperBudget, pct, money(job.urgent_fee) / helpers);
      const stored = money(job.platform_fee_amount);
      if (Math.abs(stored - expected) > EPSILON) {
        checks.platformFee.add({
          job_id: job.id,
          stored_platform_fee: stored,
          expected_platform_fee: expected,
          helper_fee_percent: pct,
          per_helper_budget: perHelperBudget,
        });
      }
    }

    // Tier-ladder cross-check (informational). Batched profile read.
    const payoutHelperIds = [
      ...new Set([
        ...payoutJobs.map((j) => j.helper_id).filter((v): v is string => !!v),
        ...[...crewShareBy.values()].flatMap((m) => [...m.keys()]),
      ]),
    ];
    // helper_id -> the rate that Helpr's LIVE tier charges (crew members).
    const liveLadderByHelper = new Map<string, { ladder: number; tier: string }>();
    // job_id -> the commission rate the helper's LIVE tier would charge.
    // Graded against the payout ledger once it is read; see tierDrift.
    const liveFeeByJob = new Map<string, { ladder: number; tier: string }>();
    if (payoutHelperIds.length) {
      // `.in(...)` is capped like every other read — a 3,000-id IN list returns
      // 1000 rows with no complaint — and a long enough list blows the URL
      // length first. `scanAllIn` chunks the ids AND pages each chunk, so a
      // silently short profile read can no longer turn into "no tier drift".
      const profScan = await scanAllIn<Record<string, unknown>>(
        "profiles",
        payoutHelperIds,
        (chunk, countOpt) =>
          admin
            .from("profiles")
            .select("user_id, subscription_tier, subscription_expires_at", countOpt)
            .order("user_id", { ascending: true })
            .in("user_id", chunk),
      );
      if (profScan.error) {
        // Do NOT swallow. This check degrades; the rest of the run stands.
        notes.push(`tier cross-check skipped: profiles read failed (${profScan.error.message})`);
      } else {
        const profCap = scanDefect("profiles", profScan);
        if (profCap) caps.push(profCap);
        // Resolve the LIVE rate per job, exactly as getHelperFeePercent would
        // at payout time (tier + expiry, expiry handled the same way). The
        // comparison itself cannot happen here: it needs the payout ledger,
        // which is read further down, so it is deferred to liveFeeByJob.
        const tierBy = new Map(profScan.rows.map((p) => [p.user_id as string, p]));
        for (const [uid, prof] of tierBy) {
          const expired = prof.subscription_expires_at
            ? new Date(prof.subscription_expires_at as string).getTime() < Date.now()
            : false;
          liveLadderByHelper.set(uid, {
            ladder: feePercentForTier(expired ? "free" : (prof.subscription_tier as string | null)),
            tier: expired ? "expired→free" : ((prof.subscription_tier as string | null) ?? "free"),
          });
        }
        for (const job of payoutJobs) {
          const prof = job.helper_id ? tierBy.get(job.helper_id as string) : null;
          if (!prof) continue;
          const expired = prof.subscription_expires_at
            ? new Date(prof.subscription_expires_at as string).getTime() < Date.now()
            : false;
          liveFeeByJob.set(job.id as string, {
            ladder: feePercentForTier(expired ? "free" : (prof.subscription_tier as string | null)),
            tier: expired ? "expired→free" : ((prof.subscription_tier as string | null) ?? "free"),
          });
        }
      }
    }

    // ── Payout ledger: read above, before the payout hold exemption (Q1240) ──
    if (transferCap) {
      notes.push(`payout-ledger checks skipped: ${transferCap}`);
    } else {
    const paidJobIds = new Set(
      transfers.filter(isSettledTransfer).map((t) => t.job_id as string),
    );
    for (const job of jobRows) {
      if (job.payment_status === "released" && !paidJobIds.has(job.id as string)) {
        checks.releasedNoTransfer.add({ job_id: job.id, budget: money(job.budget) });
      }
      // The inverse divergence: a 'refunded' job that STILL carries a live
      // payout means the refund walked over a settled payout with no reversal —
      // the double outflow. `paidJobIds` is exactly the settled (paid /
      // pending-with-id) set, so a 'refunded' job in it is the hole.
      if (job.payment_status === "refunded" && paidJobIds.has(job.id as string)) {
        checks.refundedWithLivePayout.add({ job_id: job.id, budget: money(job.budget) });
      }
    }

    // ── A crew, member by member (Q407, money review LOW-13) ─────────────────
    if (crewRosterRead) {
      const settledByJob = new Map<string, TransferRow[]>();
      for (const t of transfers) {
        if (!isSettledTransfer(t)) continue;
        const list = settledByJob.get(t.job_id) ?? [];
        list.push(t);
        settledByJob.set(t.job_id, list);
      }
      for (const job of payoutJobs) {
        if (job.is_group_job !== true) continue;
        const settled = settledByJob.get(job.id as string) ?? [];
        const grossCents = settled.reduce((a, t) => a + Number(t.amount_cents ?? 0) + Number(t.platform_fee_cents ?? 0), 0);
        const escrowCents = Math.round((money(job.budget) + money(job.urgent_fee)) * 100);
        if (grossCents > escrowCents) {
          checks.crewTransfersExceedEscrow.add({ job_id: job.id, transfers_cents: grossCents, escrow_cents: escrowCents });
        }
        const members = crewShareBy.get(job.id as string);
        if (job.payment_status === "released" && members) {
          const paid = new Set(settled.map((t) => t.helper_id).filter((v): v is string => !!v));
          for (const helperId of members.keys()) {
            if (!paid.has(helperId)) checks.crewMemberUnpaid.add({ job_id: job.id, helper_id: helperId });
          }
        }
        // Each member's commission against THEIR live tier over THEIR share.
        for (const t of settled) {
          const share = t.helper_id ? members?.get(t.helper_id) : undefined;
          const live = t.helper_id ? liveLadderByHelper.get(t.helper_id) : undefined;
          if (share == null) continue;
          // A flat-model crew (F3) reads no tier: each member pays 5% + 70c on
          // their share plus their part of the urgent bonus. The bonus is split
          // by largest remainder at payout (process-scheduled-payouts), so a
          // member's bonus share can sit a cent off urgent/N and move the 5%
          // by at most a cent: graded within 1 cent.
          if (isFlatFeeJob(job)) {
            const helpersN = Math.max(1, Number(job.helpers_needed ?? 1));
            const flatExpectedCents = Math.round(jobHelprCommissionDollars(job, share / 100, 0, money(job.urgent_fee) / helpersN) * 100);
            const flatStoredCents = Math.round(Number(t.platform_fee_cents ?? 0));
            if (Math.abs(flatExpectedCents - flatStoredCents) > 1) {
              checks.tierDrift.add({
                job_id: t.job_id,
                helper_id: t.helper_id,
                tier: "flat",
                live_tier_percent: null,
                expected_commission_cents: flatExpectedCents,
                transfer_commission_cents: flatStoredCents,
              });
            }
            continue;
          }
          if (!live) continue;
          const expectedCents = Math.round(helperCommissionDollars(share / 100, live.ladder) * 100);
          const storedCents = Math.round(Number(t.platform_fee_cents ?? 0));
          if (expectedCents !== storedCents) {
            checks.tierDrift.add({
              job_id: t.job_id,
              helper_id: t.helper_id,
              tier: live.tier,
              live_tier_percent: live.ladder,
              expected_commission_cents: expectedCents,
              transfer_commission_cents: storedCents,
            });
          }
        }
      }
    }

    for (const t of transfers) {
      const job = jobById.get(t.job_id as string);
      // A transfer whose job is outside this scan's scope (e.g. a seed job on a
      // non-seed run) is not a finding — it simply wasn't audited here.
      if (!job) continue;
      // A crew is graded member by member above.
      if (job.is_group_job === true) continue;
      // Only settled rows carry a real commission to compare. A 'failed' attempt
      // records 0 and a 'pending' claim records an estimate; grading either
      // against jobs.platform_fee_amount would manufacture a critical finding
      // out of a row that never moved money.
      if (!isSettledTransfer(t)) continue;
      // Owner 2026-10-30: the giveaway's row says the $10 Louisiana Helpr keeps; a
      // winner's setup fee is booked out of it on the ledger row as its own line.
      const leftoverSetupFeeCents = isGiveawayFixedPayJob(job)
        ? Math.max(0, Math.round(Number(t.metadata?.onboarding_fee_cents ?? 0)))
        : 0;
      const expectedCents = Math.round(money(job.platform_fee_amount) * 100) - leftoverSetupFeeCents;
      const storedCents = Math.round(Number(t.platform_fee_cents ?? 0));
      if (expectedCents !== storedCents) {
        checks.transferFeeMismatch.add({
          job_id: t.job_id,
          transfer_platform_fee_cents: storedCents,
          job_platform_fee_cents: expectedCents,
          transfer_amount_cents: Number(t.amount_cents ?? 0),
        });
      }

      // Did the helper's live tier actually reach the money? Recompute the
      // commission from the LIVE ladder over the same per-helper budget
      // release-payout uses, and compare it to what the settled transfer
      // recorded. A mismatch is a discount that genuinely was not applied.
      // A flat-model job (F3) reads no tier at payout, so a tier that differs
      // from the transfer is not drift; transferFeeMismatch above already
      // grades its commission against the job's own stamp.
      const live = isFlatFeeJob(job) ? undefined : liveFeeByJob.get(t.job_id as string);
      if (live) {
        const helpers = job.is_group_job ? Math.max(1, Number(job.helpers_needed ?? 1)) : 1;
        const liveCents = Math.round(
          helperCommissionDollars(money(job.budget) / helpers, live.ladder) * 100,
        );
        if (liveCents !== storedCents) {
          checks.tierDrift.add({
            job_id: t.job_id,
            tier: live.tier,
            live_tier_percent: live.ladder,
            expected_commission_cents: liveCents,
            transfer_commission_cents: storedCents,
          });
        }
      }
    }
    } // end payout-ledger checks

    // ── Dispute flag vs dispute rows ─────────────────────────────────────────
    const flaggedJobIds = jobRows.filter((j) => j.has_active_dispute === true).map((j) => j.id as string);
    if (flaggedJobIds.length) {
      const disputeScan = await scanAllIn<Record<string, unknown>>(
        "disputes",
        flaggedJobIds,
        (chunk, countOpt) =>
          admin
            .from("disputes")
            .select("job_id", countOpt)
            .order("id", { ascending: true })
            .in("job_id", chunk),
      );
      // A TRUNCATED dispute read makes flagged jobs look like they have NO
      // dispute row, and `dispute_flag_without_row` is a CRITICAL. So an
      // incomplete read here does not merely hide findings, it MANUFACTURES
      // them — and a critical that fires because a scan came up short is how
      // people learn to ignore an alarm. Both failures therefore degrade the
      // check to "skipped" rather than grading a partial set.
      const disputeCap = scanDefect("disputes", disputeScan);
      if (disputeCap) {
        // `notes` only, not `caps` as well — both feed the defect list below
        // and a skipped check should be one defect, not two.
        notes.push(`dispute cross-check skipped: ${disputeCap}`);
      } else {
        const withDispute = new Set(disputeScan.rows.map((d) => d.job_id as string));
        for (const id of flaggedJobIds) {
          if (!withDispute.has(id)) checks.disputeNoRow.add({ job_id: id });
        }
      }
    }

    // Inverse direction. Mirrors trg_sync_has_active_dispute's predicate
    // exactly, so a finding here means the derived flag stopped being derived
    // (trigger dropped, disabled, or renamed out of its post-escalation sort
    // slot) — not that some individual write path forgot to set it.
    for (const job of jobRows) {
      const ds = (job.dispute_status ?? null) as string | null;
      const settled = ds === "resolved" || ds === "auto_resolved";
      const live = !settled && (job.status === "disputed" || ds !== null);
      if (live && job.has_active_dispute !== true) {
        checks.disputeFlagMissing.add({
          job_id: job.id,
          status: job.status,
          dispute_status: ds,
        });
      }
    }

    // ── Credit conservation ──────────────────────────────────────────────────
    // `time_credits` was the only credit table carrying a denormalized running
    // balance that could disagree with its own ledger, and migration
    // 20260901035602 dropped it. `referral_credits` still has no cached balance
    // and no `profiles` mirror, so there is no second copy to drift.
    //
    // `gift_cards` DOES need asserting, and this file used to say it did not.
    // Not for a balance — for the derived-value tree. A donation mints children
    // (`parent_credit_id`): `redeem_gift_card` mints the leftover when a gift is
    // bigger than the job it funds, and `restore_gift_card_for_job` mints a
    // replacement when a gift-funded job is cancelled. When the donation behind
    // that tree is refunded or charged back, every unspent node must be
    // 'refunded' too. A node still reading 'paid' under a 'refunded' ancestor is
    // spendable money conjured out of a reversal.
    {
      type GiftRow = {
        id: string;
        parent_credit_id: string | null;
        payment_status: string | null;
        status: string | null;
        amount: number | null;
        job_id: string | null;
        restored_from_job_id?: string | null;
      };
      // Paged with a verified total (review of Q1212): a single read is
      // silently capped at db-max-rows, and a short gift ledger MANUFACTURES a
      // critical gift_not_returned_after_refund (the replacement row fell off
      // the page), as a short payout ledger does above.
      const giftScan = await scanAll<GiftRow>("gift_cards", (countOpt) =>
        admin
          .from("gift_cards")
          .select("id, parent_credit_id, payment_status, status, amount, job_id, restored_from_job_id", countOpt)
          .order("id", { ascending: true }),
      );

      // Never swallow this. A dropped error here reads as "no gift defects",
      // which is exactly the false all-clear this function exists to prevent.
      if (giftScan.error) {
        throw new Error(`money-reconciliation: gift_cards read failed: ${giftScan.error.message}`);
      }
      const giftCap = scanDefect("gift_cards", giftScan);
      if (giftCap) notes.push(`gift-card checks skipped: ${giftCap}`);

      const gifts: GiftRow[] = giftCap ? [] : giftScan.rows;
      const byId = new Map(gifts.map((g) => [g.id, g]));

      /** Walk to the root, bounded, so a cyclic parent chain cannot hang the run. */
      const hasRefundedAncestor = (row: typeof gifts[number]): boolean => {
        const seen = new Set<string>([row.id]);
        let cur = row.parent_credit_id ? byId.get(row.parent_credit_id) : undefined;
        while (cur && !seen.has(cur.id)) {
          if (cur.payment_status === "refunded") return true;
          seen.add(cur.id);
          cur = cur.parent_credit_id ? byId.get(cur.parent_credit_id) : undefined;
        }
        return false;
      };

      for (const g of gifts) {
        if (g.payment_status === "paid" && hasRefundedAncestor(g)) {
          checks.giftRevokedChildSpendable.add({
            gift_card_id: g.id,
            parent_credit_id: g.parent_credit_id,
            status: g.status,
            amount: money(g.amount ?? 0),
          });
        }
        if (g.payment_status === "refunded" && g.status === "redeemed") {
          checks.giftSpentRevokedUnpaged.add({
            gift_card_id: g.id,
            job_id: g.job_id,
            amount: money(g.amount ?? 0),
          });
        }
      }

      // ── Q1212: a gift still owed back after its job was refunded ──────────
      // The refund paths (create-payment's admin refunds, charge.refunded,
      // cancel_escrow) return the gift AFTER the job's terminal flip. A restore
      // that failed, or was refused because a payout had moved, paged once;
      // this re-reports it every run until it is returned. Exempt: a
      // replacement already minted for the job (restored_from_job_id), a live
      // payout (the gift funded work that was paid), and a decided dispute
      // whose split has not executed (the split returns the gift's share).
      // Both exemptions need a complete read: a truncated ledger or an
      // unreadable dispute skips the check (degraded), never guesses.
      const nowGift = Date.now();
      const jobById = new Map(jobRows.map((j) => [j.id as string, j]));
      const owedCandidates = gifts.filter((g) => {
        if (g.status !== "redeemed" || !g.job_id) return false;
        const job = jobById.get(g.job_id);
        // A finished job an admin refunded in full stays 'completed' with its payment 'refunded'.
        if (!job || (job.status !== "cancelled" && !(job.status === "completed" && job.payment_status === "refunded"))) return false;
        if (job.payment_status !== "refunded" && job.payment_status !== "cancelled") return false;
        const settledAt = latest(job.updated_at, job.cancelled_at);
        return settledAt === null || nowGift - settledAt >= SETTLE_WINDOW_MS;
      });
      if (owedCandidates.length) {
        const candidateJobIds = [...new Set(owedCandidates.map((g) => g.job_id as string))];
        const splitScan = await scanAllIn<{ job_id: string; status: string | null; execution_status: string | null }>(
          "disputes",
          candidateJobIds,
          (chunk, countOpt) =>
            admin
              .from("disputes")
              .select("job_id, status, execution_status", countOpt)
              .order("id", { ascending: true })
              .eq("status", "decided")
              .in("job_id", chunk),
        );
        const splitCap = splitScan.error
          ? `disputes read failed (${splitScan.error.message})`
          : scanDefect("disputes", splitScan);
        if (transferCap || splitCap) {
          notes.push(`gift-not-returned check skipped: ${transferCap ?? splitCap}`);
        } else {
          const restoredJobIds = new Set(gifts.map((g) => g.restored_from_job_id).filter((x): x is string => !!x));
          const giftPaidJobIds = new Set(transfers.filter(isSettledTransfer).map((t) => t.job_id));
          const undecidedSplitJobIds = new Set(
            splitScan.rows.filter((d) => d.status === "decided" && d.execution_status !== "executed").map((d) => d.job_id),
          );
          for (const g of owedCandidates) {
            if (!g.job_id) continue;
            if (restoredJobIds.has(g.job_id)) continue;
            if (giftPaidJobIds.has(g.job_id)) continue;
            if (undecidedSplitJobIds.has(g.job_id)) continue;
            checks.giftNotReturned.add({
              gift_card_id: g.id,
              job_id: g.job_id,
              amount: money(g.amount ?? 0),
            });
          }
        }
      }

      // ── Q1876 follow-up: a gift still spent on a job that holds no money ──
      // A gift-shortfall checkout consumes the gift at completion; when the
      // bank (ACH) debit then bounces, paymentIntentPaymentFailed marks the job
      // 'failed' and returns the gift (Q1876). Its held outcomes (a refusal,
      // the RPC not deployed yet, Stripe's retries running out) page Slack once
      // a day at most and then nothing re-reports it. Worse, the poster's
      // retry moves the job off 'failed': a new checkout stamps it 'unpaid',
      // and when that checkout expires the session is cleared (or the abandon
      // sweep marks it 'abandoned'), and the Q1876 retry only returns a gift
      // while the job is 'failed'. So the stuck shape is a 'redeemed' gift on
      // a job that is failed/unpaid/abandoned with NO checkout session. A
      // bank checkout that completed and is still settling keeps its session
      // (ME-046), so it is not matched; a fully gift-funded job goes straight
      // to escrow. Reported every run until the gift is returned. Exempt: a
      // replacement already minted for the job (restored_from_job_id) and a
      // live payout. A truncated payout ledger skips the check (degraded).
      const UNFUNDED_PAYMENT_STATES = new Set(["failed", "unpaid", "abandoned"]);
      const failedGiftCandidates = gifts.filter((g) => {
        if (g.status !== "redeemed" || !g.job_id) return false;
        const job = jobById.get(g.job_id);
        if (!job || !UNFUNDED_PAYMENT_STATES.has(String(job.payment_status ?? "unpaid")) || job.stripe_session_id) return false;
        const failedAt = latest(job.updated_at, null);
        return failedAt === null || nowGift - failedAt >= SETTLE_WINDOW_MS;
      });
      if (failedGiftCandidates.length) {
        if (transferCap) {
          notes.push(`gift-on-failed-payment check skipped: ${transferCap}`);
        } else {
          const failedRestoredJobIds = new Set(gifts.map((g) => g.restored_from_job_id).filter((x): x is string => !!x));
          const failedGiftPaidJobIds = new Set(transfers.filter(isSettledTransfer).map((t) => t.job_id));
          for (const g of failedGiftCandidates) {
            if (!g.job_id) continue;
            if (failedRestoredJobIds.has(g.job_id)) continue;
            if (failedGiftPaidJobIds.has(g.job_id)) continue;
            checks.giftSpentOnFailedPayment.add({
              gift_card_id: g.id,
              job_id: g.job_id,
              amount: money(g.amount ?? 0),
            });
          }
        }
      }
    }

    // ── Held money re-drive (Q1222/Q1223) ────────────────────────────────────
    // Before 20261004220059 is deployed the table / column does not exist:
    // that is a note, never a crash.
    {
      const missing = (code?: string) => code === "42P01" || code === "PGRST205" || code === "42703";
      const stuckBefore = Date.now() - HELD_REDRIVE_STUCK_HOURS * 3_600_000;
      const tipRes = await admin
        .from("tip_hold_redrives")
        .select("tip_id, helper_id, status, amount_cents, failure_reason, created_at, updated_at, first_repay_attempt_at")
        .in("status", ["owed", "reversed", "repaying", "failed", "not_reversed"])
        .limit(1000);
      const clawRes = await admin
        .from("chargeback_clawbacks")
        .select("id, dispute_id, helper_id, status, reversed_cents, failure_reason, updated_at, held_repay_owed_at, held_repay_first_attempt_at")
        .not("held_repay_owed_at", "is", null)
        .limit(1000);
      for (const [name, res] of [["tip_hold_redrives", tipRes], ["chargeback_clawbacks.held_repay_owed_at", clawRes]] as const) {
        if (res.error && !missing((res.error as { code?: string }).code)) {
          throw new Error(`money-reconciliation: ${name} read failed: ${res.error.message}`);
        }
        if (res.error) notes.push(`held-money re-drive check skipped for ${name}: not deployed yet`);
      }
      type TipRow = { tip_id: string; helper_id: string; status: string; amount_cents: number; failure_reason: string | null; created_at: string | null; updated_at?: string | null; first_repay_attempt_at: string | null };
      type ClawRow = { id: string; dispute_id: string; helper_id: string | null; status: string; reversed_cents: number; failure_reason: string | null; updated_at?: string | null; held_repay_owed_at: string | null; held_repay_first_attempt_at: string | null };
      const tipRows = (tipRes.error ? [] : tipRes.data ?? []) as TipRow[];
      const clawRows = (clawRes.error ? [] : clawRes.data ?? []) as ClawRow[];
      if (tipRows.length || clawRows.length) {
        const holdRead = await readPayoutHolds([...tipRows.map((r) => r.helper_id), ...clawRows.map((r) => r.helper_id)]);
        if (!holdRead.ok) {
          notes.push(`held-money re-drive check skipped: payout hold read failed (${holdRead.message})`);
        } else {
          // Measured from a stamp no hourly attempt moves (second review of
          // Q1222/Q1223: updated_at is touched every run, so it never aged):
          // an 'owed' tip from created_at (it settles in minutes), a re-pay
          // from the re-drive's FIRST attempt with the Helpr clear. No stamp
          // yet means no attempt yet: not stuck.
          const stale = (at: string | null) => { const t = ts(at); return t !== null && t < stuckBefore; };
          // Q1294: never tried at all, measured from when it became owed.
          const neverTriedBefore = Date.now() - HELD_NEVER_TRIED_HOURS * 3_600_000;
          // From the LATER of when it became owed and its last write (a
          // reversal, a hold change), so a row is not flagged the moment a long
          // hold lifts, before the re-drive's first chance (review of Q1294).
          const staleUntried = (owedAt: string | null, touchedAt?: string | null) => {
            const t = Math.max(ts(owedAt) ?? -Infinity, ts(touchedAt ?? null) ?? -Infinity);
            return Number.isFinite(t) && t < neverTriedBefore;
          };
          for (const r of tipRows) {
            const refused = r.status === "failed" || r.status === "not_reversed";
            const stuck = !refused && (r.status === "owed"
              ? stale(r.created_at)
              : !holdRead.holds.has(r.helper_id) &&
                (r.first_repay_attempt_at ? stale(r.first_repay_attempt_at) : staleUntried(r.created_at, r.updated_at)));
            // Owner 2026-10-30: a tip waiting on the Helpr's ID is waiting on purpose (heldTipRepay), only while
            // they still have not verified. Verified, or an unreadable answer, reports as any other stuck tip.
            if (stuck && r.failure_reason === "identity_not_verified" && r.status === "reversed" &&
              (await checkIdentityHold(admin, r.helper_id)).kind === "waits") continue;
            // JOB-389: a tip saved for a Helpr with no working bank waits on purpose, only while that is still true.
            if (stuck && r.failure_reason === "no_payout_account" && r.status === "reversed") {
              const { data: bank, error: bankErr } = await admin
                .from("profiles").select("stripe_account_id, stripe_payouts_enabled").eq("user_id", r.helper_id).maybeSingle();
              if (!bankErr && (!bank?.stripe_account_id || bank.stripe_payouts_enabled === false)) continue;
            }
            if (refused || stuck) {
              checks.heldMoneyNotRedriven.add({ tip_id: r.tip_id, status: r.status, amount: money(r.amount_cents / 100), reason: r.failure_reason });
            }
          }
          for (const r of clawRows) {
            if (r.status === "repaid") continue;
            if (r.helper_id && holdRead.holds.has(r.helper_id)) continue;
            if (!(r.held_repay_first_attempt_at ? stale(r.held_repay_first_attempt_at) : staleUntried(r.held_repay_owed_at, r.updated_at))) continue;
            checks.heldMoneyNotRedriven.add({ clawback_id: r.id, dispute_id: r.dispute_id, status: r.status, amount: money(r.reversed_cents / 100), reason: r.failure_reason });
          }
        }
      }
    }

    // ── Paid tips the platform still holds, with no waiting row (JOB-389) ────
    // Our tips row does not say where the charge went, so Stripe is asked. The waiting rows are read AFTER Stripe, so a
    // tip being recorded during this run is not reported. A seed tip's charge is a test-mode object, which the live key
    // cannot read: skipped here (stripe_test_id_on_real_row covers a real row holding one). READ-ONLY.
    let tipStripeReads = 0;
    {
      type PaidTip = { id: string; job_id: string | null; helper_id: string | null; amount: number | string | null; stripe_payment_intent_id: string | null; created_at: string | null };
      const paidTipScan = await scanAll<PaidTip>("tips", (countOpt) =>
        admin
          .from("tips")
          .select("id, job_id, helper_id, amount, stripe_payment_intent_id, created_at", countOpt)
          .eq("payment_status", "paid")
          .not("stripe_payment_intent_id", "is", null)
          .gte("created_at", new Date(nowMs - STRIPE_LOOKBACK_MS).toISOString())
          .order("id", { ascending: true }));
      const paidTipCap = scanDefect("tips", paidTipScan);
      if (paidTipCap) caps.push(`held-tip check: ${paidTipCap}`);
      const paidTips = paidTipScan.rows.sort((a, b) => (ts(b.created_at) ?? 0) - (ts(a.created_at) ?? 0));
      const tipStripeKey = Deno.env.get("STRIPE_SECRET_KEY");
      if (paidTips.length && !tipStripeKey) {
        notes.push(`held-tip check skipped: STRIPE_SECRET_KEY not set (${paidTips.length} paid tip(s) unchecked)`);
      } else if (paidTips.length && tipStripeKey) {
        if (paidTips.length > MAX_TIP_STRIPE_READS) {
          caps.push(`held-tip check: ${paidTips.length} paid tips in the last ${STRIPE_LOOKBACK_DAYS}d, only the newest ${MAX_TIP_STRIPE_READS} checked`);
        }
        const tipBatch = paidTips.slice(0, MAX_TIP_STRIPE_READS);
        const tipStripe = new Stripe(tipStripeKey, { apiVersion: "2025-08-27.basil" });
        const tipFailures: string[] = [];
        const platformHeld: Array<PaidTip & { refundedCents: number }> = [];
        const inspectTip = async (tip: PaidTip) => {
          const piId = tip.stripe_payment_intent_id as string;
          try {
            const pi = await tipStripe.paymentIntents.retrieve(piId, { expand: ["latest_charge"] });
            tipStripeReads++;
            if (typeof pi?.status !== "string") {
              tipFailures.push(`${tip.id}: PaymentIntent ${piId} came back with no status`);
              return;
            }
            if (pi.status !== "succeeded" || pi.transfer_data?.destination) return;
            const charge = pi.latest_charge && typeof pi.latest_charge === "object" ? pi.latest_charge as Stripe.Charge : null;
            if (charge?.refunded) return;
            platformHeld.push({ ...tip, refundedCents: charge?.amount_refunded ?? 0 });
          } catch (e) {
            if (isTestObjectUnderLiveKey(e)) {
              logTestObjectUnderLiveKey("money-reconciliation", { tip_id: tip.id, object: "payment_intent", id: piId, phase: "tips" });
              return;
            }
            tipFailures.push(`${tip.id}: ${(e as { message?: string })?.message ?? String(e)}`);
          }
        };
        const tipStartedMs = Date.now();
        for (let i = 0; i < tipBatch.length; i += STRIPE_READ_CONCURRENCY) {
          if (Date.now() - tipStartedMs > TIP_STRIPE_PHASE_BUDGET_MS) {
            caps.push(`held-tip check stopped at its ${Math.round(TIP_STRIPE_PHASE_BUDGET_MS / 1000)}s budget: ${i} of ${tipBatch.length} checked`);
            break;
          }
          await Promise.all(tipBatch.slice(i, i + STRIPE_READ_CONCURRENCY).map(inspectTip));
        }
        if (tipFailures.length) {
          notes.push(`held-tip check incomplete: ${tipFailures.length} of ${tipBatch.length} read(s) failed (${tipFailures.slice(0, 3).join(" | ")})`);
        }
        if (platformHeld.length) {
          const waitingScan = await scanAllIn<{ tip_id: string }>("tip_hold_redrives (held tips)", platformHeld.map((t) => t.id), (chunk, countOpt) =>
            admin.from("tip_hold_redrives").select("tip_id", countOpt).order("tip_id", { ascending: true }).in("tip_id", chunk));
          const waitingCap = scanDefect("tip_hold_redrives (held tips)", waitingScan);
          if (waitingCap) {
            // A short read cannot say which rows are missing: a degraded run, neither a guess nor a clean pass.
            caps.push(`held-tip check: ${waitingCap}`);
          } else {
            const recorded = new Set(waitingScan.rows.map((r) => r.tip_id));
            for (const t of platformHeld) {
              if (recorded.has(t.id)) continue;
              checks.heldTipNotRecorded.add({
                tip_id: t.id, job_id: t.job_id, helper_id: t.helper_id,
                amount: money(Number(t.amount ?? 0)), refunded_to_customer: money(t.refundedCents / 100), payment_intent: t.stripe_payment_intent_id,
              });
            }
          }
        }
      }
    }

    // ── Settled jobs vs Stripe (docs/OPEN.md Q50) ────────────────────────────
    // WHY: on 2026-09-23 the DB showed 79 cancelled jobs with a PaymentIntent,
    // every one payment_status 'cancelled'/'refunded' — "no live holds". That
    // was the DB grading itself. A one-off read of Stripe that day agreed (0
    // requires_capture, all 79 captured then refunded, each refund equal to its
    // payment_refunds row), but nothing would have noticed the day they did
    // not: void-cancelled-payments and cancel_escrow only select jobs still in
    // 'escrow', so a job flipped settled while its money stayed at Stripe is
    // never looked at again. This is the standing comparison.
    //
    // seed-policy: follows the run's seed scope (`jobRows` is is_seed = false unless
    // ?include_seed=1). READ-ONLY: paymentIntents.retrieve and nothing else.
    const settledWithPi = jobRows
      .filter((j) =>
        (j.payment_status === "cancelled" || j.payment_status === "refunded") &&
        typeof j.stripe_payment_intent_id === "string" && j.stripe_payment_intent_id !== ""
      )
      .map((j) => ({ job: j, at: ts(j.cancelled_at) ?? ts(j.updated_at) ?? 0 }))
      // An unknown timestamp sorts oldest but is NOT exempted by the window:
      // "we cannot tell when" must not become a silent pass.
      .filter(({ at }) => at === 0 || nowMs - at <= STRIPE_LOOKBACK_MS)
      .sort((a, b) => b.at - a.at);
    let stripeReads = 0;
    if (settledWithPi.length) {
      const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
      if (!stripeKey) {
        notes.push(`stripe comparison skipped: STRIPE_SECRET_KEY not set (${settledWithPi.length} settled job(s) unchecked)`);
      } else {
        if (settledWithPi.length > MAX_STRIPE_READS) {
          caps.push(`stripe comparison: ${settledWithPi.length} settled jobs in the last ${STRIPE_LOOKBACK_DAYS}d, only the newest ${MAX_STRIPE_READS} checked`);
        }
        const batch = settledWithPi.slice(0, MAX_STRIPE_READS).map((x) => x.job);

        // The refund ledger for exactly these jobs. A short or failed read would
        // MANUFACTURE ledger mismatches, so either one skips that check only.
        const refundScan = await scanAllIn<{ job_id: string; amount_cents: number | null }>(
          "payment_refunds",
          batch.map((j) => j.id as string),
          (chunk, countOpt) =>
            admin
              .from("payment_refunds")
              .select("job_id, amount_cents", countOpt)
              .order("id", { ascending: true })
              .in("job_id", chunk),
        );
        const refundCap = scanDefect("payment_refunds", refundScan);
        let ledgerCents: Map<string, number> | null = null;
        if (refundCap) {
          notes.push(`stripe refund-ledger check skipped: ${refundCap}`);
        } else {
          ledgerCents = new Map();
          for (const r of refundScan.rows) {
            ledgerCents.set(r.job_id, (ledgerCents.get(r.job_id) ?? 0) + Math.round(Number(r.amount_cents ?? 0)));
          }
        }

        // Which of these jobs had their refund DECIDED by a dispute split. Not
        // `jobs.dispute_status`: rpc_withdraw_dispute (20260908024937) stamps
        // dispute_status='resolved' permanently on a WITHDRAWN dispute, and
        // poster_cancel_job then cancels such a job normally, so "any
        // dispute_status" exempted ordinary cancellations from the ceiling
        // (lh-money-escrow review, 2026-09-23). Only the disputes row knows —
        // the same ambiguity _shared/unsettledDispute.ts and
        // stripe-webhook/handlers/_chargebackHold.ts document. A decided split
        // that has not EXECUTED did not move this money, so it is graded.
        // A failed/short read falls back to the old, wider exemption (skip any
        // job with a dispute_status) and says so: a missing row would
        // otherwise grade a real split against the ladder and page falsely.
        const splitScan = await scanAllIn<{ job_id: string; status: string | null; execution_status: string | null }>(
          "disputes",
          batch.map((j) => j.id as string),
          (chunk, countOpt) =>
            admin
              .from("disputes")
              .select("job_id, status, execution_status", countOpt)
              .order("id", { ascending: true })
              .eq("status", "decided")
              .in("job_id", chunk),
        );
        const splitCap = scanDefect("disputes", splitScan);
        let decidedBySplit: Set<string> | null = null;
        if (splitCap) {
          notes.push(`stripe under-refund check: dispute-split lookup failed (${splitCap}); every job with a dispute_status was skipped`);
        } else {
          decidedBySplit = new Set(
            splitScan.rows
              .filter((d) => d.status === "decided" && d.execution_status === "executed")
              .map((d) => d.job_id),
          );
        }

        const stripe = new Stripe(stripeKey, { apiVersion: "2025-08-27.basil" });
        const failures: string[] = [];
        const inspect = async (job: Record<string, unknown>) => {
          const piId = job.stripe_payment_intent_id as string;
          let pi: Stripe.PaymentIntent;
          try {
            pi = await stripe.paymentIntents.retrieve(piId, { expand: ["latest_charge.balance_transaction"] });
            stripeReads++;
          } catch (e) {
            const err = e as { statusCode?: number; code?: string; message?: string };
            // BEFORE the 404 test: a test-mode id under the live key answers
            // 404 resource_missing too, and is not a missing PaymentIntent.
            if (isTestObjectUnderLiveKey(e)) {
              logTestObjectUnderLiveKey("money-reconciliation", { job_id: job.id, object: "payment_intent", id: piId });
              // Q1220: quiet for a seed job only; a real job's hit is a finding.
              if (job.is_seed !== true) checks.stripeTestObjectOnRealJob.add({ job_id: job.id, payment_intent: piId });
              return;
            }
            if (err?.statusCode === 404 || err?.code === "resource_missing") {
              checks.stripePiMissing.add({ job_id: job.id, payment_intent: piId });
            } else {
              failures.push(`${job.id}: ${err?.message ?? String(e)}`);
            }
            return;
          }
          const base = { job_id: job.id, payment_intent: piId, db_payment_status: job.payment_status, stripe_status: pi.status };

          if (pi.status === "requires_capture" || pi.status === "processing") {
            checks.stripeHoldLive.add({ ...base, amount_capturable: pi.amount_capturable, amount: pi.amount });
            return;
          }
          if (pi.status !== "succeeded") return; // canceled / never paid: nothing is held.

          const charge = (pi.latest_charge && typeof pi.latest_charge === "object")
            ? pi.latest_charge as Stripe.Charge
            : null;
          if (!charge) {
            failures.push(`${job.id}: PaymentIntent ${piId} succeeded but its charge was not returned`);
            return;
          }
          // ONE CHARGE PER PAYMENTINTENT is assumed below. A PaymentIntent
          // that succeeds has exactly one successful charge (failed attempts
          // before it move no money), and `latest_charge` is that charge. Not
          // listed with charges.list: that would double the Stripe reads this
          // phase is budgeted on. Instead the assumption is CHECKED — the
          // charge must have captured what the PaymentIntent received — and a
          // PaymentIntent where it did not is a finding, not graded on partial
          // numbers.
          const capturedCents = Math.round(Number(charge.amount_captured ?? 0));
          const receivedCents = Math.round(Number(pi.amount_received ?? 0));
          const refundedCents = Math.round(Number(charge.amount_refunded ?? 0));
          if (capturedCents !== receivedCents) {
            checks.stripeChargeShape.add({
              ...base,
              latest_charge: charge.id,
              amount_received_cents: receivedCents,
              latest_charge_captured_cents: capturedCents,
            });
            return;
          }

          if (ledgerCents) {
            const ledgerRefunded = ledgerCents.get(job.id as string) ?? 0;
            const ledgerBase = {
              ...base,
              stripe_refunded_cents: refundedCents,
              ledger_refunded_cents: ledgerRefunded,
              difference_cents: Math.abs(refundedCents - ledgerRefunded),
            };
            // The DB says more went back than Stripe sent: the poster is owed it.
            if (refundedCents < ledgerRefunded) {
              checks.stripeRefundShort.add({ ...ledgerBase, direction: "ledger_more_than_stripe" });
            }
            // Stripe sent a refund the books never recorded.
            if (refundedCents > ledgerRefunded) {
              checks.stripeRefundUntracked.add({ ...ledgerBase, direction: "stripe_more_than_ledger" });
            }
          }

          // The retention ceiling only has one defined truth on a plain
          // cancellation. A job whose refund an executed dispute split decided
          // settles by the admin's split, and a 'refunded' job that was never
          // cancelled is a dispute/admin refund — neither is graded against
          // the cancellation ladder. A WITHDRAWN dispute is not a split: see
          // decidedBySplit above.
          if (job.status !== "cancelled") return;
          if (decidedBySplit === null ? job.dispute_status != null : decidedBySplit.has(job.id as string)) return;
          const feeCents = Math.round(expectedCancellationFee(job) * 100);
          // Q2082 (b): a poster's cancel of a poster-fee job keeps Stripe's
          // real card fee only, never the 5% + 70c (the same rule
          // cancel_escrow and void-cancelled-payments refund by), so its
          // ceiling must not allow the margin either.
          const nonRefundableCents = Math.max(
            posterCancelKeptFeeCents(job as { customer_fee_amount?: number | string | null; poster_fee_flat_cents?: number | string | null }),
            actualOrEstimatedFeeCents(pi, capturedCents),
          );
          // Q1390: a cancelled crew also keeps the block fees it paid out.
          // Q1674 (owner, 2026-10-12): a first job keeps its $2 setup fee.
          const keptBeforeTaxCents = feeCents + nonRefundableCents + (blockFeeCentsByJob.get(job.id as string) ?? 0)
            + setupFeeKeptCents(job as { onboarding_fee_amount?: number | string | null });
          // Q2082 (a), owner 2026-10-18: the sales tax on what is kept is kept
          // too (refundToPayerCents taxKeptCents), so the ceiling allows it.
          // A failed tax read leaves this job unverified, never graded against
          // a ceiling with no tax in it (a false critical page).
          const chargeTax = await checkoutChargeTaxCents(stripe, pi);
          if (chargeTax === null) {
            failures.push(`${job.id}: its Checkout Session's tax could not be read`);
            return;
          }
          const maxRetainedCents = keptBeforeTaxCents
            + taxOnKeptCents({ keptCents: keptBeforeTaxCents, taxCents: chargeTax, capturedCents, taxableCents: jobSiteTaxableCents(pi.metadata as Record<string, string> | null) });
          const retainedCents = capturedCents - refundedCents;
          // One cent of slack for the two roundings above.
          if (retainedCents > maxRetainedCents + 1) {
            checks.stripeUnderRefunded.add({
              ...base,
              captured_cents: capturedCents,
              refunded_cents: refundedCents,
              retained_cents: retainedCents,
              max_retained_cents: maxRetainedCents,
            });
          }
        };
        const stripeStartedMs = Date.now();
        let reached = 0;
        for (let i = 0; i < batch.length; i += STRIPE_READ_CONCURRENCY) {
          if (Date.now() - stripeStartedMs > STRIPE_PHASE_BUDGET_MS) {
            // Truncation is a defect (caps -> 500), never a quiet sample.
            caps.push(
              `stripe comparison stopped at its ${Math.round(STRIPE_PHASE_BUDGET_MS / 1000)}s budget: ${reached} of ${batch.length} checked`,
            );
            break;
          }
          const slice = batch.slice(i, i + STRIPE_READ_CONCURRENCY);
          await Promise.all(slice.map(inspect));
          reached += slice.length;
        }
        if (failures.length) {
          // A job Stripe could not be asked about is unverified, not clean.
          notes.push(`stripe comparison incomplete: ${failures.length} of ${batch.length} read(s) failed (${failures.slice(0, 3).join(" | ")})`);
        }
      }
    }

    // ── Funded jobs vs Stripe (docs/OPEN.md Q1974) ───────────────────────────
    // The settled phase above only asks Stripe about jobs the DB says are
    // settled, and returns early on a PaymentIntent that is not succeeded. A
    // job still in escrow / payout_pending whose PaymentIntent FAILED (a bank
    // debit that bounced, a capture refused, a hold that expired) is flipped
    // to 'failed' only by the webhook; if that event is missed the job stays
    // "funded" and a payout run would pay the Helpr from money never collected.
    //
    // seed-policy: follows the run's seed scope (`jobRows` is is_seed = false unless
    // ?include_seed=1). READ-ONLY: paymentIntents.retrieve and nothing else.
    const fundedWithPi = jobRows
      .filter((j) =>
        (j.payment_status === "escrow" || j.payment_status === "payout_pending") &&
        typeof j.stripe_payment_intent_id === "string" && j.stripe_payment_intent_id !== ""
      )
      .map((j) => ({ job: j, at: ts(j.updated_at) ?? 0 }))
      .sort((a, b) => b.at - a.at)
      .map((x) => x.job);
    let fundedStripeReads = 0;
    if (fundedWithPi.length) {
      const fundedKey = Deno.env.get("STRIPE_SECRET_KEY");
      if (!fundedKey) {
        notes.push(`funded-job stripe check skipped: STRIPE_SECRET_KEY not set (${fundedWithPi.length} funded job(s) unchecked)`);
      } else {
        if (fundedWithPi.length > MAX_FUNDED_STRIPE_READS) {
          caps.push(`funded-job stripe check: ${fundedWithPi.length} funded jobs, only the newest ${MAX_FUNDED_STRIPE_READS} checked`);
        }
        const fundedBatch = fundedWithPi.slice(0, MAX_FUNDED_STRIPE_READS);
        const fundedStripe = new Stripe(fundedKey, { apiVersion: "2025-08-27.basil" });
        const fundedFailures: string[] = [];
        const inspectFunded = async (job: Record<string, unknown>) => {
          const piId = job.stripe_payment_intent_id as string;
          let pi: Stripe.PaymentIntent;
          try {
            pi = await fundedStripe.paymentIntents.retrieve(piId);
            fundedStripeReads++;
          } catch (e) {
            const err = e as { statusCode?: number; code?: string; message?: string };
            // BEFORE the 404 test, as in the settled phase.
            if (isTestObjectUnderLiveKey(e)) {
              logTestObjectUnderLiveKey("money-reconciliation", { job_id: job.id, object: "payment_intent", id: piId, phase: "funded" });
              if (job.is_seed !== true) checks.stripeTestObjectOnRealJob.add({ job_id: job.id, payment_intent: piId, phase: "funded" });
              return;
            }
            if (err?.statusCode === 404 || err?.code === "resource_missing") {
              checks.stripePiMissing.add({ job_id: job.id, payment_intent: piId, phase: "funded" });
            } else {
              fundedFailures.push(`${job.id}: ${err?.message ?? String(e)}`);
            }
            return;
          }
          const piStatus = (pi as { status?: unknown } | null)?.status;
          if (typeof piStatus !== "string") {
            // An answer with no status is unverified, never "not failed".
            fundedFailures.push(`${job.id}: PaymentIntent ${piId} came back with no status`);
            return;
          }
          if (FAILED_PI_STATUSES.has(piStatus)) {
            checks.stripeFundedPiFailed.add({
              job_id: job.id,
              payment_intent: piId,
              db_payment_status: job.payment_status,
              stripe_status: piStatus,
              amount: pi.amount,
            });
          }
        };
        const fundedStartedMs = Date.now();
        let fundedReached = 0;
        for (let i = 0; i < fundedBatch.length; i += STRIPE_READ_CONCURRENCY) {
          if (Date.now() - fundedStartedMs > FUNDED_STRIPE_PHASE_BUDGET_MS) {
            caps.push(
              `funded-job stripe check stopped at its ${Math.round(FUNDED_STRIPE_PHASE_BUDGET_MS / 1000)}s budget: ${fundedReached} of ${fundedBatch.length} checked`,
            );
            break;
          }
          const slice = fundedBatch.slice(i, i + STRIPE_READ_CONCURRENCY);
          await Promise.all(slice.map(inspectFunded));
          fundedReached += slice.length;
        }
        if (fundedFailures.length) {
          notes.push(`funded-job stripe check incomplete: ${fundedFailures.length} of ${fundedBatch.length} read(s) failed (${fundedFailures.slice(0, 3).join(" | ")})`);
        }
      }
    }

    // ── Cancellation-fee transfers, two-way against Stripe (LOW-2) ──────────
    // Stripe is the other side of the fee ledger: every transfer
    // void-cancelled-payments sent with metadata.type = "cancellation_fee" must
    // have its ledger row (single Helpr: cancellation_fee_transfers; crew:
    // crew_cancellation_fee_shares), and every ledger row that records a
    // transfer must find it in Stripe. Independent of the settled-job phase
    // above, which only runs when a settled job carries a PaymentIntent.
    //
    // refundedWithLivePayout and transferFeeMismatch deliberately stay on
    // payout_transfers: a fee transfer is not a job payout, it moves no escrow
    // and carries no platform-fee split of the job price, so neither check has
    // anything to say about it. These five checks are its whole coverage.
    let stripeFeeTransfersListed = 0;
    if (!feeLedgerDefect) {
      const feeStripeKey = Deno.env.get("STRIPE_SECRET_KEY");
      if (!feeStripeKey) {
        notes.push("cancellation-fee Stripe comparison skipped: STRIPE_SECRET_KEY not set");
      } else {
        const feeStripe = new Stripe(feeStripeKey, { apiVersion: "2025-08-27.basil" });
        const sinceSec = Math.floor((Date.now() - STRIPE_LOOKBACK_MS) / 1000);
        const listed: Stripe.Transfer[] = [];
        let complete = false;
        let listError: string | null = null;
        const listStartedMs = Date.now();
        let startingAfter: string | undefined;
        try {
          for (;;) {
            if (Date.now() - listStartedMs > FEE_LEDGER_STRIPE_BUDGET_MS) {
              caps.push(
                `cancellation-fee Stripe listing stopped at its ${Math.round(FEE_LEDGER_STRIPE_BUDGET_MS / 1000)}s budget after ${listed.length} transfers`,
              );
              break;
            }
            if (listed.length >= MAX_FEE_LEDGER_STRIPE_TRANSFERS) {
              caps.push(`cancellation-fee Stripe listing stopped at its ${MAX_FEE_LEDGER_STRIPE_TRANSFERS}-transfer cap`);
              break;
            }
            const page = await feeStripe.transfers.list({
              created: { gte: sinceSec },
              limit: 100,
              ...(startingAfter ? { starting_after: startingAfter } : {}),
            });
            const data = page?.data ?? [];
            listed.push(...data);
            if (!page?.has_more || data.length === 0) {
              complete = true;
              break;
            }
            startingAfter = data[data.length - 1].id;
          }
        } catch (err) {
          listError = err instanceof Error ? err.message : String(err);
          // Unverified, not clean.
          notes.push(`cancellation-fee Stripe comparison incomplete: transfers.list failed (${listError})`);
        }
        const feeTransfers = listed.filter(
          (t) => ((t.metadata ?? {}) as Record<string, string>).type === "cancellation_fee",
        );
        stripeFeeTransfersListed = feeTransfers.length;

        // Q1390: a crew block-fee transfer must name a crew_block_fees row
        // that records it (or has not stamped it yet).
        const blockFeeTransfers = listed.filter(
          (t) => ((t.metadata ?? {}) as Record<string, string>).type === "crew_block_fee",
        );
        if (blockFeeTransfers.length > 0) {
          const bfIds = [...new Set(blockFeeTransfers.map((t) => ((t.metadata ?? {}) as Record<string, string>).block_fee_id).filter((v): v is string => !!v))];
          const { data: bfRows, error: bfReadErr } = bfIds.length
            ? await admin.from("crew_block_fees").select("id, stripe_transfer_id").in("id", bfIds)
            : { data: [], error: null };
          if (bfReadErr) {
            notes.push(`crew block-fee Stripe comparison incomplete: crew_block_fees read failed (${bfReadErr.message})`);
          } else {
            const byId = new Map(((bfRows ?? []) as Array<{ id: string; stripe_transfer_id: string | null }>).map((r) => [r.id, r]));
            for (const t of blockFeeTransfers) {
              const md = (t.metadata ?? {}) as Record<string, string>;
              const row = md.block_fee_id ? byId.get(md.block_fee_id) : undefined;
              if (row && (row.stripe_transfer_id === null || row.stripe_transfer_id === t.id)) continue;
              checks.crewBlockFeeStripeNoRow.add({ stripe_transfer_id: t.id, job_id: md.job_id ?? null, block_fee_id: md.block_fee_id ?? null, amount_cents: t.amount });
            }
          }
        }

        // Stripe -> ledger.
        const rowByTransfer = new Map(
          feeRows.filter((r) => r.stripe_transfer_id).map((r) => [r.stripe_transfer_id as string, r]),
        );
        const rowById = new Map(feeRows.map((r) => [r.id, r]));
        const rowByPairFull = new Map(feeRows.map((r) => [`${r.job_id}:${r.helper_id ?? ""}`, r]));
        const shareIds = [
          ...new Set(
            feeTransfers
              .map((t) => ((t.metadata ?? {}) as Record<string, string>).share_id)
              .filter((v): v is string => typeof v === "string" && v.length > 0),
          ),
        ];
        const shareById = new Map<string, { id: string; stripe_transfer_id: string | null; failed_transfer_ids?: string[] | null }>();
        let shareReadFailed = false;
        for (let i = 0; i < shareIds.length; i += 200) {
          const { data: shares, error: sErr } = await admin
            .from("crew_cancellation_fee_shares")
            .select("id, stripe_transfer_id, failed_transfer_ids")
            .in("id", shareIds.slice(i, i + 200));
          if (sErr) {
            shareReadFailed = true;
            notes.push(`cancellation-fee crew share lookup failed: ${sErr.message}`);
            break;
          }
          for (const sh of (shares ?? []) as Array<{ id: string; stripe_transfer_id: string | null; failed_transfer_ids?: string[] | null }>) {
            shareById.set(sh.id, sh);
          }
        }
        const shareTransferIds = new Set(
          [...shareById.values()].map((sh) => sh.stripe_transfer_id).filter((v): v is string => !!v),
        );
        // Q2356 (review should-fix 3): a transfer a fee row or share remembers as failed or canceled moved no
        // money, so it is accounted for (it is not "money the books don't show"), after the retry paid a new one.
        const failedFeeIds = new Set<string>([
          ...feeRows.flatMap((r) => r.failed_transfer_ids ?? []),
          ...[...shareById.values()].flatMap((sh) => sh.failed_transfer_ids ?? []),
        ]);
        for (const t of feeTransfers) {
          if (failedFeeIds.has(t.id)) continue;
          const md = (t.metadata ?? {}) as Record<string, string>;
          const base = {
            job_id: md.job_id ?? null,
            helper_id: md.helper_id ?? null,
            stripe_transfer_id: t.id,
            amount_cents: t.amount,
          };
          if (md.share_id) {
            if (shareReadFailed) continue;
            const sh = shareById.get(md.share_id);
            const matched =
              shareTransferIds.has(t.id) ||
              (sh !== undefined && (sh.stripe_transfer_id === null || sh.stripe_transfer_id === t.id));
            if (!matched) {
              feeHits.push({ check: checks.feeStripeNoRow, hit: { ...base, share_id: md.share_id } });
            }
            continue;
          }
          let row = rowByTransfer.get(t.id);
          if (!row && md.fee_transfer_id) {
            const byId = rowById.get(md.fee_transfer_id);
            if (byId && (byId.stripe_transfer_id === null || byId.stripe_transfer_id === t.id)) row = byId;
          }
          if (!row && !md.fee_transfer_id && md.job_id && md.helper_id) {
            // A transfer sent before the ledger existed carries no row id.
            const byPair = rowByPairFull.get(`${md.job_id}:${md.helper_id}`);
            if (byPair && (byPair.stripe_transfer_id === null || byPair.stripe_transfer_id === t.id)) row = byPair;
          }
          if (!row) {
            feeHits.push({
              check: checks.feeStripeNoRow,
              hit: { ...base, fee_transfer_id: md.fee_transfer_id ?? null },
            });
            continue;
          }
          const ledgerCents = Math.round(money(row.helper_amount) * 100);
          if (t.amount !== ledgerCents) {
            feeHits.push({
              check: checks.feeStripeAmount,
              hit: { ...base, job_id: row.job_id, fee_transfer_id: row.id, ledger_cents: ledgerCents },
            });
          }
        }

        // Ledger -> Stripe. Only on a complete listing: a short one would
        // invent "missing in Stripe" for every row past where it stopped.
        if (complete) {
          const listedIds = new Set(listed.map((t) => t.id));
          const lookbackStartMs = Date.now() - STRIPE_LOOKBACK_MS;
          for (const r of feeRows) {
            if (!r.stripe_transfer_id) continue;
            const createdMs = ts(r.created_at);
            // A row older than the listing window is outside what was asked.
            if (createdMs === null || createdMs < lookbackStartMs) continue;
            if (listedIds.has(r.stripe_transfer_id)) continue;
            feeHits.push({
              check: checks.feeRowNoStripe,
              hit: { job_id: r.job_id, fee_transfer_id: r.id, status: r.status, stripe_transfer_id: r.stripe_transfer_id },
            });
          }
        }
      }
    }

    // Route the fee-ledger hits. A ledger row or a Stripe transfer can name a
    // job the default scan did not load (is_seed, or deleted). A seed job's hit
    // is dropped on the default run, exactly as no other check sees a seed job
    // there; a job that no longer exists is still real money, and pages.
    if (feeHits.length) {
      const unknownIds = [
        ...new Set(
          feeHits
            .map((h) => (h.hit as { job_id?: unknown }).job_id)
            .filter((id): id is string => typeof id === "string" && !jobById.has(id)),
        ),
      ];
      const seedOutside = new Set<string>();
      for (let i = 0; i < unknownIds.length; i += 200) {
        const { data: seedRows, error: seedErr } = await admin
          .from("jobs")
          .select("is_seed, id")
          .in("id", unknownIds.slice(i, i + 200));
        if (seedErr) {
          // Unknown => real: a page on a fixture beats silence on money.
          notes.push(`cancellation-fee seed lookup failed (${seedErr.message}); hits reported as real`);
          break;
        }
        for (const j of (seedRows ?? []) as Array<{ id: string; is_seed: boolean | null }>) {
          if (j.is_seed === true) seedOutside.add(j.id);
        }
      }
      for (const { check, hit } of feeHits) {
        const id = (hit as { job_id?: unknown }).job_id;
        if (!includeSeed && typeof id === "string" && seedOutside.has(id)) continue;
        check.add(hit);
      }
    }

    // ── Q1909: a Stripe TEST-mode id on a real row (read only) ──────────────
    // Each table is narrowed server-side to rows that can carry a marker; the shared classifier decides. Seed rows are
    // skipped (this check is seed-scoped on every run), orphans (no job left, no person) are counted, never reported.
    // A failed read is a degraded run (caps); a failed seed lookup reports every hit as real.
    let stripeTestIdOrphans = 0;
    let stripeTestIdRowsRead = 0;
    {
      const marked: Array<{ t: (typeof TEST_ID_TABLES)[number]; row: TestIdRow; marker: { marker: string; column: string } }> = [];
      for (const t of TEST_ID_TABLES) {
        const scan = await scanAll<TestIdRow>(`${t.table} (test ids)`, (countOpt) =>
          admin.from(t.table).select(testIdColumns(t), countOpt).or(testIdOrFilter(t)).order("id", { ascending: true }),
        );
        const cap = scanDefect(`${t.table} (test ids)`, scan);
        if (cap) {
          caps.push(`stripe test-id check: ${cap}`);
          continue;
        }
        stripeTestIdRowsRead += scan.rows.length;
        for (const row of scan.rows) {
          const marker = testIdMarker(row, t);
          if (marker) marked.push({ t, row, marker });
        }
      }
      const jobIds = new Set<string>();
      const people = new Set<string>();
      for (const { t, row } of marked) {
        if (t.table === "jobs") continue;
        const refs = testIdRefs(row, t);
        if (refs.job) jobIds.add(refs.job);
        for (const p of refs.people) people.add(p);
      }
      for (const { t, row } of marked) if (t.table === "jobs") for (const p of testIdRefs(row, t).people) people.add(p);
      const ctx = { jobs: new Map<string, { is_seed: boolean | null }>(), seedPeople: new Set<string>(), lookupFailed: false };
      const lookupFail = (what: string, message: string) => {
        ctx.lookupFailed = true;
        notes.push(`stripe test-id check: ${what} seed lookup failed (${message}); every hit reported as real`);
      };
      if (jobIds.size) {
        const js = await scanAllIn<{ id: string; is_seed: boolean | null }>("jobs (test-id seed)", [...jobIds], (chunk, countOpt) =>
          admin.from("jobs").select("id, is_seed", countOpt).order("id", { ascending: true }).in("id", chunk));
        const jcap = scanDefect("jobs (test-id seed)", js);
        if (jcap) lookupFail("jobs", jcap);
        else for (const j of js.rows) ctx.jobs.set(j.id, { is_seed: j.is_seed });
      }
      if (people.size) {
        const ps = await scanAllIn<{ user_id: string; is_seed: boolean | null }>("profiles (test-id seed)", [...people], (chunk, countOpt) =>
          admin.from("profiles").select("user_id, is_seed", countOpt).order("user_id", { ascending: true }).in("user_id", chunk));
        const pcap = scanDefect("profiles (test-id seed)", ps);
        if (pcap) lookupFail("profiles", pcap);
        else for (const p of ps.rows) if (p.is_seed === true) ctx.seedPeople.add(p.user_id);
        const ta = await scanAllIn<{ user_id: string }>("test_accounts (test-id seed)", [...people], (chunk, countOpt) =>
          admin.from("test_accounts").select("user_id", countOpt).order("user_id", { ascending: true }).in("user_id", chunk));
        const tcap = scanDefect("test_accounts (test-id seed)", ta);
        if (tcap) lookupFail("test_accounts", tcap);
        else for (const r of ta.rows) ctx.seedPeople.add(r.user_id);
      }
      for (const { t, row, marker } of marked) {
        const kind = classifyTestIdRow(row, t, ctx);
        if (kind === "orphan") stripeTestIdOrphans++;
        if (kind !== "real") continue;
        const refs = testIdRefs(row, t);
        // No job_id key: a row's seed-ness is decided above (its job AND its people), not by isSeedHit's job set.
        checks.stripeTestIdOnRealRow.add({ table: t.table, row_id: row.id, row_job: t.table === "jobs" ? row.id : refs.job, marker: marker.marker, column: marker.column });
      }
    }

    // ── Shops (SHO-518) ──────────────────────────────────────────────────────
    const shopStripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    const shops = await reconcileShops(
      admin,
      shopStripeKey ? new Stripe(shopStripeKey, { apiVersion: "2025-08-27.basil" }) : null,
      { includeSeed, nowMs: Date.now() },
    );
    for (const h of shops.chargeMismatch) checks.shopChargeMismatch.add(h);
    for (const h of shops.payoutMismatch) checks.shopPayoutMismatch.add(h);
    for (const h of shops.refundMismatch) checks.shopRefundMismatch.add(h);
    for (const h of shops.payoutMissing) checks.shopPayoutMissing.add(h);
    notes.push(...shops.notes);
    caps.push(...shops.caps);

    // ── Declutter (BDQ-07) ───────────────────────────────────────────────────
    const declutter = await reconcileDeclutter(
      admin,
      shopStripeKey ? new Stripe(shopStripeKey, { apiVersion: "2025-08-27.basil" }) : null,
      { includeSeed, nowMs: Date.now() },
    );
    for (const h of declutter.chargeMismatch) checks.declutterChargeMismatch.add(h);
    for (const h of declutter.payoutMismatch) checks.declutterPayoutMismatch.add(h);
    for (const h of declutter.refundMismatch) checks.declutterRefundMismatch.add(h);
    for (const h of declutter.payoutMissing) checks.declutterPayoutMissing.add(h);
    notes.push(...declutter.notes);
    caps.push(...declutter.caps);

    // ── Emit ─────────────────────────────────────────────────────────────────
    //
    // A NON-2xx STATUS FROM THIS FUNCTION IS BY DESIGN, NOT A CRASH.
    // When `defects > 0` the run returns HTTP 500 with a full findings body, so
    // that a defect is loud in cron_run_log.status_code and in any uptime check
    // watching this endpoint. A 500 here means "the reconciler ran fine and
    // found something", and the body is the report — read `defectReasons` and
    // `findings` before concluding anything failed.
    //
    // This is written down because it has already been misread once: a 500 on
    // 2026-09-07 04:55Z was reported up the chain as "money-reconciliation
    // crashes daily". It does not. That was the only non-200 in the log — the
    // three runs before it returned 200 clean — and it fired because a lane had
    // bulk-loaded seed fixtures into prod (79 jobs scanned against 4 the day
    // before), every one of which was torn down afterwards. If you are looking
    // at a 500 here, compare `scanned.jobs` against the previous run before
    // believing anything about the money.
    //
    // SEED FINDINGS DO NOT PAGE (docs/OPEN.md Q90). A `?include_seed=1` run
    // (manual, to prove the checks fire) used to post every hit to
    // #ops-alerts at `critical` and fail the run with a 500: 2026-09-23
    // ~07:54Z it opened ops_alert_ledger c974c7b3 for 17 discrepancies, every
    // one on an is_seed job. A hit is SEED when the job it names is is_seed;
    // those go to `seed_findings`, to the daily digest (postSlackOpsAlert
    // `seed: true`), and never count as a defect. Everything else (a real
    // job's hit, or a hit that names no job, e.g. the gift-card tree) pages
    // exactly as before. On the default run `jobRows` holds no seed job, so
    // nothing here changes what the nightly cron reports.
    const seedJobIds = new Set(
      jobRows.filter((j) => j.is_seed === true).map((j) => j.id as string),
    );
    const isSeedHit = (hit: unknown): boolean => {
      // A gift-card hit is NEVER seed by association: gift_cards has no
      // is_seed of its own, and a REAL card redeemed against a seed job (real
      // accounts do hold fixture jobs) is real money the platform lost — it must
      // page. Only job-scoped hits inherit their job's seed-ness; unknown => real.
      // (Review of a7522133e, 2026-09-23.)
      if ((hit as { gift_card_id?: unknown } | null)?.gift_card_id != null) return false;
      // A Shops hit carries its own order's is_seed (SHO-518).
      if ((hit as { shop_order_id?: unknown } | null)?.shop_order_id != null) {
        return (hit as { is_seed?: unknown }).is_seed === true;
      }
      // A Declutter hit carries its own row's (BDQ-07).
      if ((hit as { declutter_row_id?: unknown } | null)?.declutter_row_id != null) return (hit as { is_seed?: boolean }).is_seed === true;
      const id = (hit as { job_id?: unknown } | null)?.job_id;
      return typeof id === "string" && seedJobIds.has(id);
    };
    const findings = Object.values(checks)
      .map((c) => c.finding((h) => !isSeedHit(h)))
      .filter((f): f is Finding => f !== null);
    const seedFindings = Object.values(checks)
      .map((c) => c.finding(isSeedHit))
      .filter((f): f is Finding => f !== null);

    const summary = {
      // NOT named `ok`: cronResult owns that key and gives it a narrower
      // meaning (no DEFECTS, i.e. nothing critical and no degraded check).
      // `clean` is this reconciler's own, broader claim: no findings at all,
      // warnings included.
      clean: findings.length === 0,
      scope: includeSeed ? "all jobs (seed included)" : "real jobs only (is_seed = false)",
      scanned: {
        jobs: jobRows.length,
        payout_transfers: transfers.length,
        // `time_credits` was reported here until migration 20260901035602
        // dropped the table. Both the count and its server_total are gone
        // rather than pinned at 0: a zero would read as "scanned it, found
        // nothing", which is a different and untrue claim.
        // What the SERVER says exists for the same filters. Printed next to
        // what was read so "we scanned everything" is a comparison a human can
        // check at a glance rather than a claim to be taken on faith.
        server_totals: {
          jobs: jobScan.total,
          payout_transfers: transferScan.total,
          cancellation_fee_transfers: feeScan.total,
        },
        cancellation_fee_transfers: feeRows.length,
        // Stripe transfers tagged type=cancellation_fee in the lookback window.
        stripe_fee_transfers_listed: stripeFeeTransfersListed,
        pages: jobScan.pages + transferScan.pages + feeScan.pages,
        // PaymentIntents actually retrieved from Stripe this run (Q50). Next to
        // the settled-job count so "no Stripe findings" can be read against how
        // many were really asked about.
        stripe_payment_intents: stripeReads,
        stripe_funded_payment_intents: fundedStripeReads,
        stripe_tip_payment_intents: tipStripeReads,
        // Q1909: rows read by the test-id check, and the marked ones that name no job left and no person (not reported).
        stripe_test_id_rows: stripeTestIdRowsRead,
        stripe_test_id_orphans: stripeTestIdOrphans,
        settled_jobs_with_payment_intent: settledWithPi.length,
        shops: shops.scanned,
        declutter: declutter.scanned,
      },
      checks_run: Object.values(checks).map((c) => c.name),
      findings,
      // Q764: payout_pending jobs an admin's payout hold is keeping there on
      // purpose. Excluded from payout_pending_stranded; reported, never paged.
      payout_pending_held: heldPayoutJobs,
      // Q1241: a held Helpr's cancellation fee waits on purpose; reported, never warned.
      cancellation_fee_held: heldFeeRows,
      // Hits on is_seed jobs (only possible with ?include_seed=1). Reported,
      // sent to the digest, never paged and never a defect; see above.
      seed_findings: seedFindings,
      notes,
      scan_caps: caps,
      run_at: new Date().toISOString(),
    };

    const worst: Severity | null = findings.some((f) => f.severity === "critical")
      ? "critical"
      : findings.some((f) => f.severity === "warning")
        ? "warning"
        : findings.length
          ? "info"
          : null;

    // SILENT WHEN CLEAN. That is the entire point — an alarm that speaks every
    // night is an alarm nobody reads. A degraded run (a check that could not
    // run at all) does speak, because a silent reconciler that scanned nothing
    // is indistinguishable from a healthy one.
    const findingFields = (list: Finding[]): Record<string, string | number> => {
      const fields: Record<string, string | number> = {
        scope: summary.scope,
        jobs_scanned: jobRows.length,
      };
      for (const f of list) {
        fields[f.check] = `${f.count}${f.truncated ? "+" : ""} — ${f.sample
          .map((s) => (s as { job_id?: string; time_credit_id?: string }).job_id ??
            (s as { time_credit_id?: string }).time_credit_id ??
            (s as { row_id?: string }).row_id ?? "?")
          .join(", ")}`;
      }
      return fields;
    };
    if (seedFindings.length) {
      const seedWorst: Severity = seedFindings.some((f) => f.severity === "critical")
        ? "critical"
        : seedFindings.some((f) => f.severity === "warning") ? "warning" : "info";
      await postSlackOpsAlert({
        kind: "money_at_risk",
        severity: seedWorst,
        seed: true,
        title: `Money reconciliation found ${seedFindings.length} discrepanc${seedFindings.length === 1 ? "y" : "ies"} on SEED jobs`,
        message:
          "Every job named here is is_seed (a ?include_seed=1 run). Digest only, it does not page. Real jobs are reported separately.",
        fields: findingFields(seedFindings),
      });
    }
    if (worst) {
      const fields = findingFields(findings);
      await postSlackOpsAlert({
        kind: "money_at_risk",
        severity: worst,
        title: `Money reconciliation found ${findings.length} discrepanc${findings.length === 1 ? "y" : "ies"}`,
        message:
          "Persisted money rows disagree with what the settlement logic derives. This function is read-only — nothing has been corrected. Investigate before the numbers reach a helper's payout, the admin revenue view, or a reliability score.",
        fields,
      });
    } else if (notes.length || caps.length) {
      // A truncated scan belongs here and not in the silent branch. "No
      // findings over an unknown fraction of the money" is not a clean run, and
      // the old `caps` could never reach this line because the condition that
      // produced it — `rows.length >= 5000` against a server that returns 1000
      // — was unsatisfiable.
      await postSlackOpsAlert({
        kind: "money_at_risk",
        severity: "warning",
        title: "Money reconciliation ran degraded",
        message: "No discrepancies found, but one or more checks could not run or could not read every row — a clean result here is not trustworthy.",
        fields: {
          notes: notes.join(" | ") || "none",
          truncated_scans: caps.join(" | ") || "none",
          scope: summary.scope,
        },
      });
    } else {
      console.log(`[money-reconciliation] clean — ${jobRows.length} jobs, ${summary.checks_run.length} checks`);
    }

    // ── Answer the watchers, not just Slack ──────────────────────────────────
    // Two defects were hiding in the old `new Response(...)`:
    //
    // 1. NO `fn` KEY. `sweep_silent_cron_failures` only ingests responses whose
    //    body matches `content ~ '"fn"\s*:\s*"'`, so this function had ZERO
    //    rows in `cron_run_log` despite running daily since 2026-08-28 —
    //    invisible to the watcher built alongside it. `sweep_cron_http_failures`
    //    would likewise have had to guess its name from timestamp proximity.
    //
    // 2. ALWAYS 200. A run that found `critical` discrepancies answered exactly
    //    like a clean one. Slack carried the news and nothing else did, so a
    //    Slack outage or a muted channel erased the finding entirely.
    //
    // `cronResult` fixes both. Defects are the CRITICAL findings plus any
    // degraded note (a check that could not run) — a critical discrepancy is
    // positive evidence that money rows disagree with reality, which is exactly
    // what the convention says should page. Warnings deliberately do NOT count:
    // they are already in Slack and in this body, and a watcher that pages on
    // them is a watcher people mute — the failure mode this file exists to fix.
    const criticalFindings = findings.filter((f) => f.severity === "critical");
    //
    // A TRUNCATED SCAN is a defect too, and it did not used to be one — `caps`
    // was collected and printed and never counted, which was survivable only
    // because the condition that filled it could not occur. Now that the check
    // is against the server's own exact count it can, and a reconciler that
    // read part of the money and reported `ok: true` is the exact failure this
    // function exists to prevent in the data it audits.
    const defectReasons = [
      ...criticalFindings.map((f) => `${f.check}: ${f.count}${f.truncated ? "+" : ""}`),
      ...notes.map((n) => `degraded — ${n}`),
      ...caps.map((c) => `truncated scan — ${c}`),
    ];
    return cronResult(
      "money-reconciliation",
      summary,
      { count: defectReasons.length, reasons: defectReasons },
      corsHeaders,
    );
  } catch (err) {
    const message = caughtMessage(err);
    console.error("[money-reconciliation] run failed:", message);
    // A reconciler that dies quietly is the same failure mode it was built to
    // fix, so the crash itself pages ops.
    await postSlackOpsAlert({
      kind: "custom",
      severity: "critical",
      title: "Money reconciliation failed to run",
      message: "The nightly money reconciliation errored. No money invariants were checked on this run.",
      fields: { error: message },
    });
    return cronError("money-reconciliation", message, corsHeaders);
  }
});
