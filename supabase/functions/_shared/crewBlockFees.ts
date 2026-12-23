/**
 * Q1390 (owner 2026-10-07, decision (a)): a poster who blocks a COMMITTED crew
 * member close to the start owes that member a cancellation fee on their share
 * (poster_cancel_job's crew ladder). block_user_and_settle records it in
 * public.crew_block_fees and closes that spot (nobody is hired into it again);
 * the fee is paid HERE, from the job's own escrow, when the job settles:
 *   - process-scheduled-payouts, before the crew's unfilled shares are
 *     refunded (the fee comes out of the closed spot's share), and
 *   - void-cancelled-payments, when the job is cancelled instead (the fee is
 *     withheld from the poster's refund like the rest of the crew's fees).
 * Both callers withhold every row that is not 'void' from the poster's refund
 * and never wait on it (lh-money-escrow review): a fee that cannot go now (a
 * payout hold, no payout account) is retried every run by
 * void-cancelled-payments Part F once the job has settled.
 *
 * Exactly once: the Stripe idempotency key is the ledger row's id, Stripe's
 * transfer group for the job is listed first (a transfer already out repairs
 * the ledger instead of paying again), and the ledger flip is guarded on the
 * row not already being 'paid'.
 */
import type Stripe from "https://esm.sh/stripe@18.5.0";
import { readHelperFeePercentStrict, DEFAULT_TIER_FEE_PERCENT } from "../_shared/helperFees.ts";
import { flatFeePercentOf, helprFlatFeeCents, isFlatFeeJob } from "../_shared/helprFlatFee.ts";
import { checkIdentityHold, checkJobPayoutHold, checkPayoutHold, type JobPayoutHoldCheck } from "../_shared/payoutHold.ts";
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";
import { insertNotifications } from "../_shared/insertNotifications.ts";
import { feeTransferIdempotencyKey, formatPayoutDollars, isDefiniteStripeRefusal, isKeyUsedForAnotherRequest, roundPayoutDownCents, sourceChargeFor } from "../_shared/money.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { holdUnlessPayable } from "../_shared/livePayoutHold.ts";
import type { LivePayoutGate } from "../_shared/livePayoutGate.ts";
import { noteHeldReason } from "../_shared/heldReason.ts";
// The read-only half (row shape, read, cents, the admin refund refusal) lives
// in crewBlockFeeRead.ts, so a reader that never pays does not import this
// shared-guarded payer (Q231, decidedDisputeEscrowOnlyMovedBySplit).
import { type CrewBlockFeeRow } from "../_shared/crewBlockFeeRead.ts";

const CREW_BLOCK_FEE_TRANSFER_TYPE = "crew_block_fee";

// deno-lint-ignore no-explicit-any
type Db = any;

/**
 * Pay every unpaid row. `allPaid` is true only when no row is left 'owed' or
 * 'failed'. `chargeId` links each transfer to the job's charge (null for a
 * gift-funded job, which pays from the platform balance).
 */
export async function payCrewBlockFees(
  /** `settled`: the job's refund has already gone (the void-cancelled sweep). */
  deps: {
    stripe: Stripe; admin: Db; fn: string; settled?: boolean;
    /**
     * Q1806: the job's PaymentIntent. When given, `chargeId` is linked only
     * while the transfers on it still fit in the charge (sourceChargeFor);
     * one that does not goes from the platform balance.
     */
    linkPi?: Parameters<typeof sourceChargeFor>[0];
    /** Q2440: the run's one-live-read-per-account map (holdUnlessPayable's cache). */
    liveGates?: Map<string, Promise<LivePayoutGate>>;
  },
  job: { id: string; title?: string | null; helper_fee_percent?: number | string | null; helper_fee_flat_cents?: number | string | null },
  rows: CrewBlockFeeRow[],
  chargeId: string | null,
): Promise<{ allPaid: boolean; problems: string[] }> {
  const { stripe, admin, fn } = deps;
  const problems: string[] = [];
  const unpaid = rows.filter((r) => r.status === "owed" || r.status === "failed");
  if (unpaid.length === 0) return { allPaid: true, problems };

  const feeGroup = `job_${job.id}`;
  let prior: Map<string, string>;
  let groupTransfers: Stripe.Transfer[] = [];
  let linkedThisRun = 0;
  try {
    const listed = await stripe.transfers.list({ transfer_group: feeGroup, limit: 100 });
    if (listed.has_more) throw new Error("more than 100 transfers in the group; the list is not complete");
    groupTransfers = listed.data ?? [];
    prior = new Map(
      listed.data
        .filter((t) => t.metadata?.type === CREW_BLOCK_FEE_TRANSFER_TYPE && !t.reversed && t.metadata?.block_fee_id)
        .map((t) => [String(t.metadata.block_fee_id), t.id]),
    );
  } catch (e) {
    // Fail CLOSED: without the list, any transfer may be a second one.
    problems.push(`crew block fee dedupe list ${job.id}: ${caughtMessage(e)}`);
    return { allPaid: false, problems };
  }

  const mark = async (row: CrewBlockFeeRow, patch: Record<string, unknown>, stage: string) => {
    const { data, error } = await admin
      .from("crew_block_fees")
      .update(patch)
      .eq("id", row.id)
      .neq("status", "paid")
      .select("id");
    if (error || !data || data.length === 0) {
      const why = error?.message ?? "zero rows";
      problems.push(`crew block fee ledger ${row.id} ${stage}: ${why}`);
      await postSlackOpsAlert({
        kind: "money_at_risk",
        severity: "critical",
        title: "Crew block-fee ledger out of step with Stripe",
        message: `A crew block fee for job ${job.id} ${stage}, but crew_block_fees was not updated. Stripe's transfer group still stops a second payment; reconcile the row by hand.`,
        fields: { job_id: job.id, block_fee_id: row.id, stage, db_error: why.slice(0, 200), fn },
      });
      return false;
    }
    // The caller prices the refund from these rows after this returns.
    Object.assign(row, patch);
    return true;
  };

  let allPaid = true;
  // Q1491 (lh-money-escrow review of the rebuild, #2): a JOB payout hold (an
  // underfunded gift-card job) pays nobody, block fees included: with no
  // charge to link, a block fee would otherwise go out of the platform balance
  // unbounded by what the poster paid. Read once per job, on the first fee
  // that would move money.
  let jobHold: JobPayoutHoldCheck | null = null;
  for (const row of unpaid) {
    const feeDollars = Number(row.fee_cents) / 100;
    if (!row.helper_id) {
      // The member deleted their account: nobody to pay. The fee is not
      // withheld from the poster (void rows are left out of crewBlockFeeCents).
      if (!(await mark(row, { status: "void", failure_reason: "member account deleted" }, "was voided (member account deleted)"))) allPaid = false;
      await postSlackOpsAlert({
        kind: "payout_failed",
        severity: "warning",
        title: "Crew block fee has no recipient",
        message: deps.settled
          ? "A crew member owed a block fee deleted their account before it was paid, after the job settled with the fee withheld from the poster's refund. Refund the poster that amount by hand."
          : "A crew member owed a block fee deleted their account before it was paid. The fee is no longer withheld; the poster's refund includes it.",
        fields: { job_id: job.id, block_fee_id: row.id, amount: feeDollars, fn },
      });
      continue;
    }
    const existing = prior.get(row.id);
    if (existing) {
      const ok = await mark(row, { status: "paid", stripe_transfer_id: existing, paid_at: new Date().toISOString(), failure_reason: null }, "was already paid in Stripe");
      if (!ok) allPaid = false;
      continue;
    }
    const hold = await checkPayoutHold(admin, row.helper_id);
    if (hold.kind === "error") {
      problems.push(`crew block fee hold check ${row.id}: ${hold.message}`);
      allPaid = false;
      continue;
    }
    if (hold.kind === "held") {
      // An outcome, not a defect: the job waits until the hold is released.
      allPaid = false;
      continue;
    }
    // No payout without a verified ID (owner 2026-10-30): an outcome too, retried next run.
    const idHold = await checkIdentityHold(admin, row.helper_id);
    if (idHold.kind === "error") problems.push(`crew block fee ID check ${row.id}: ${idHold.message}`);
    if (idHold.kind !== "clear") {
      allPaid = false;
      continue;
    }
    jobHold ??= await checkJobPayoutHold(admin, job.id);
    if (jobHold.kind === "error") {
      problems.push(`crew block fee job payout hold check ${row.id}: ${jobHold.message}`);
      allPaid = false;
      continue;
    }
    if (jobHold.kind === "held") {
      // An outcome, like the Helpr hold: retried every run once it is released.
      allPaid = false;
      continue;
    }
    const frozen = job.helper_fee_percent === null || job.helper_fee_percent === undefined ? NaN : Number(job.helper_fee_percent);
    // Roadmap F3: a flat-model job keeps its stamp; no tier read.
    const flatPct = flatFeePercentOf(job);
    const feeRead = flatPct !== null
      ? { ok: true as const, percent: flatPct }
      : await readHelperFeePercentStrict(admin, row.helper_id, Number.isFinite(frozen) ? frozen : DEFAULT_TIER_FEE_PERCENT);
    if (!feeRead.ok) {
      problems.push(`crew block fee tier read ${row.id}: ${feeRead.error}`);
      allPaid = false;
      continue;
    }
    // A flat-model job (F3): 5% + 70c on what this member receives.
    const platformCut = isFlatFeeJob(job)
      ? helprFlatFeeCents(Math.round(feeDollars * 100), job) / 100
      : Math.round(feeDollars * (feeRead.percent / 100) * 100) / 100;
    // Exact cents (FTU-0805).
    const payoutCents = roundPayoutDownCents(Math.round((feeDollars - platformCut) * 100));
    const { data: prof, error: profErr } = await admin
      .from("profiles")
      .select("stripe_account_id")
      .eq("user_id", row.helper_id)
      .maybeSingle();
    if (profErr || !prof?.stripe_account_id || !(payoutCents > 0)) {
      const why = profErr ? `profile read failed: ${profErr.message}` : !prof?.stripe_account_id ? "no payout account" : "nothing left after commission";
      allPaid = false;
      if (row.status === "failed") continue; // paged once already; retried every run
      problems.push(`crew block fee ${row.id}: ${why}`);
      await mark(row, { status: "failed", failure_reason: why.slice(0, 200) }, `could not be paid (${why})`);
      await postSlackOpsAlert({
        kind: "payout_failed",
        severity: "warning",
        title: "Crew block fee not paid",
        message: "A crew member's block fee could not be sent. The job keeps its escrow and the next run retries; fix the cause or pay it by hand.",
        fields: { job_id: job.id, block_fee_id: row.id, helper_id: row.helper_id, amount: payoutCents / 100, reason: why.slice(0, 200), fn },
      });
      continue;
    }
    // Lead 2026-10-23 (Stripe rejected the platform and its connected accounts): no transfer unless
    // Stripe says the member's account is payable (_shared/livePayoutHold.ts).
    // An outcome like the payout hold above: not paid, retried every run.
    const live = await holdUnlessPayable({
      stripe,
      supabaseAdmin: admin,
      helperId: row.helper_id,
      accountId: prof.stripe_account_id,
      fn,
      what: "a crew block fee",
      then: "The job keeps its escrow and the next run retries.",
      fields: { job_id: job.id, block_fee_id: row.id, amount: payoutCents / 100 },
      cache: deps.liveGates,
    });
    if (live.held) {
      allPaid = false;
      if (live.defect) problems.push(`crew block fee ${row.id}: ${live.defect}`);
      // Q2440: the row says why it waits (the single Helpr's fee row does).
      const noted = await noteHeldReason(admin, "crew_block_fees", row.id, live.kind);
      if (noted) problems.push(`crew block fee ${row.id}: held, but its reason was not written: ${noted}`);
      continue;
    }
    try {
      const params: Record<string, unknown> = {
        amount: payoutCents,
        currency: "usd",
        destination: prof.stripe_account_id,
        transfer_group: feeGroup,
        metadata: { job_id: job.id, helper_id: row.helper_id, block_fee_id: row.id, type: CREW_BLOCK_FEE_TRANSFER_TYPE, platform_cut: platformCut },
      };
      const link = chargeId && (deps.linkPi === undefined || sourceChargeFor(deps.linkPi, payoutCents, groupTransfers, linkedThisRun) === chargeId)
        ? chargeId
        : null;
      // Counted before the call: a transfer whose outcome is unknown may exist.
      if (link) {
        params.source_transaction = link;
        linkedThisRun += payoutCents;
      }
      const transfer = await stripe.transfers.create(params as unknown as Stripe.TransferCreateParams, {
        // Q1381: a retry of a failed row is a new attempt, not Stripe's replay of the failure.
        idempotencyKey: feeTransferIdempotencyKey(`crew-block-fee-${row.id}`, row.status === "failed"),
      });
      const ok = await mark(row, { status: "paid", stripe_transfer_id: transfer.id, paid_at: new Date().toISOString(), failure_reason: null }, `was paid (${transfer.id})`);
      if (!ok) allPaid = false;
      await insertNotifications(admin, {
        user_id: row.helper_id,
        job_id: job.id,
        // Owner 2026-10-25: the amount they get, never a fee name or rate.
        title: "Payment for a cancelled job",
        message: `You received $${formatPayoutDollars(payoutCents / 100)} for "${job.title ?? "a job"}", which was cancelled.`,
        type: "payment",
        link: "/profile?tab=earnings",
      });
    } catch (e) {
      allPaid = false;
      const msg = caughtMessage(e).slice(0, 200);
      if (isKeyUsedForAnotherRequest(e)) {
        // FTU-0805: tried before under this key with another amount. Marked
        // failed so the next attempt takes a new key, after the transfer list
        // above has looked for the first one (found = the row is repaired).
        problems.push(`crew block fee transfer ${row.id}: its Stripe key was used for another amount; the next run looks for that transfer, then sends under a new key`);
        if (row.status !== "failed") await mark(row, { status: "failed", failure_reason: msg }, "needs a new Stripe key");
        continue;
      }
      if (!isDefiniteStripeRefusal(e)) {
        // Q1381 review: the transfer may exist. The row keeps its status, so
        // the next attempt (Part F later in this run included) reuses this
        // same key and Stripe dedupes it.
        problems.push(`crew block fee transfer ${row.id}: outcome unknown (${msg.slice(0, 160)}); retried under the same key`);
        continue;
      }
      if (row.status === "failed") continue;
      problems.push(`crew block fee transfer ${row.id}: ${msg}`);
      await mark(row, { status: "failed", failure_reason: msg }, `transfer failed (${msg.slice(0, 80)})`);
      await postSlackOpsAlert({
        kind: "payout_failed",
        severity: "warning",
        title: "Crew block fee transfer failed",
        message: "A crew member's block fee transfer failed. The job keeps its escrow and the next run retries.",
        fields: { job_id: job.id, block_fee_id: row.id, helper_id: row.helper_id, amount: payoutCents / 100, error: msg, fn },
      });
    }
  }
  return { allPaid, problems };
}
