// seed-policy: pages for seed/E2E jobs too, on purpose. Every alert here is money
// that moved (or failed to move) in Stripe while the DB says otherwise, or a Stripe
// event that could not be settled: a platform failure whoever owns the job. The
// nightly money journeys on seed jobs are how this path is proven, so their failures
// are real signal (2026-09-22: "transfer failed" on seed jobs = the empty test
// balance, Q3). Seed-only noise is routed in the detectors, not here (docs/OPEN.md Q2).
import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { WebhookContext } from "../context.ts";
import { isSingleHelprFeeTransfer, settleCancellationFeeTransfer } from "./_cancellationFeeLedger.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";
import { clawbackForTransfer } from "../../_shared/chargebackClawback.ts";
import { isHeldTipReversal } from "../../_shared/heldTipRepay.ts";
import { holdDeclutterTransfer } from "./_declutterTransfer.ts";
import { tellHelprPayoutReversed } from "./_payoutReversedNotice.ts";

export async function handleTransferReversed(
  event: Stripe.Event,
  { supabase, logStep }: WebhookContext,
): Promise<void> {
  // A previously-settled transfer was reversed (manual reversal,
  // dispute, fraud, etc.). Mirror that in the ledger so finance
  // reconciliation matches Stripe's view.
  const transfer = event.data.object as Stripe.Transfer;
  logStep("Transfer REVERSED", { id: transfer.id, amount: transfer.amount });

  // A single-Helpr cancellation fee is not a job payout (LOW-2): mark its own
  // ledger row reversed and page. There is no job to freeze (its escrow was
  // already refunded) and no payout_transfers row to move.
  if (isSingleHelprFeeTransfer(transfer)) {
    const rowId = await settleCancellationFeeTransfer(transfer, "reversed", { supabase, logStep });
    if (rowId) {
      await postSlackOpsAlert({
        kind: "payout_reversed",
        severity: "critical",
        title: "Helpr cancellation-fee transfer reversed",
        message: `Stripe transfer ${transfer.id} (a Helpr's cancellation fee) was reversed. The fee ledger row is marked reversed; the Helpr no longer holds this fee.`,
        fields: {
          "Transfer ID": transfer.id,
          "Amount reversed": `$${((transfer.amount_reversed ?? transfer.amount) / 100).toFixed(2)}`,
          "Job": String((transfer.metadata ?? {}).job_id ?? "—"),
        },
      });
    }
    return;
  }

  // OUR OWN reversal of a delivery tip the customer's bank took back (_tipDispute.ts). Its transfer names the delivery's
  // payout row, so the hold below would freeze the Helpr's whole delivery pay. A failed lookup answers false and holds.
  if (transfer.metadata?.kind === "helpr_task_payout" && transfer.metadata?.tip_id && await isHeldTipReversal(supabase, transfer.id)) {
    logStep("Transfer reversed by a delivery tip's chargeback", { transferId: transfer.id });
    return;
  }

  // DEC-283: a Declutter, Shops or delivery Helpr payout has no payout_transfers row. Hold its own row for review.
  if (await holdDeclutterTransfer(transfer, "reversed", { supabase, logStep })) return;

  // Q805 (3): HOW MUCH came back. transfer.reversed fires for a PARTIAL
  // reversal too (a pro-rata clawback takes a share of each crew member's
  // transfer, Q210(g)), and the row read just 'reversed', as if the whole
  // payout had been taken back. The status stays 'reversed' on purpose: every
  // payout guard (release-payout, process-scheduled-payouts,
  // execute-dispute-split, payoutClaim, money-reconciliation) reads it as
  // "money moved and came back, a person settles it", and a partial reversal
  // is exactly that. What the row did not say is the amount: Stripe's
  // cumulative amount_reversed and whether the reversal is full now go in its
  // metadata (merged: a jsonb write replaces the whole object).
  const amountReversedCents = Math.max(0, Math.round(Number(transfer.amount_reversed ?? transfer.amount) || 0));
  const fullyReversed = transfer.reversed === true || amountReversedCents >= Number(transfer.amount ?? 0);
  const { data: currentRow, error: currentErr } = await supabase
    .from("payout_transfers")
    .select("metadata")
    .eq("stripe_transfer_id", transfer.id)
    .maybeSingle();
  if (currentErr) {
    // Nothing changed yet: fail so Stripe redelivers.
    throw new Error(`payout_transfers read failed for reversed transfer ${transfer.id}: ${currentErr.message}`);
  }
  const priorMetadata = ((currentRow as { metadata?: unknown } | null)?.metadata ?? {}) as Record<string, unknown>;
  // Q1340: amount_reversed is cumulative, so it only grows. A late, older
  // delivery carries a smaller figure and must not lower what is recorded.
  const priorReversedCents = Math.max(0, Math.round(Number(priorMetadata.amount_reversed_cents) || 0));
  const recordedReversedCents = Math.max(priorReversedCents, amountReversedCents);
  const recordedFullyReversed = fullyReversed || priorMetadata.fully_reversed === true;

  const { data: reversedLedger, error: ledgerUpdateErr } = await supabase
    .from("payout_transfers")
    .update({
      status: "reversed",
      reversed_at: new Date().toISOString(),
      metadata: { ...priorMetadata, amount_reversed_cents: recordedReversedCents, fully_reversed: recordedFullyReversed },
    })
    .eq("stripe_transfer_id", transfer.id)
    .select("job_id, helper_id")
    .maybeSingle();

  if (ledgerUpdateErr) {
    // Without a successful ledger flip the freeze block below is never entered
    // (reversedLedger is null on error), so the job stays "released" with no
    // hard-block markers and the Slack alert fires at "warning" severity rather
    // than "critical". Alert ops NOW before throwing so the critical-severity
    // page has full context, then throw so the idempotency row is rolled back
    // and Stripe retries once the DB recovers.
    await postSlackOpsAlert({
      kind: "payout_reversed",
      severity: "critical",
      title: "Helpr payout reversed — LEDGER UPDATE FAILED, job NOT frozen",
      message: `Stripe transfer ${transfer.id} was reversed but the payout_transfers status flip to 'reversed' failed (DB error). The job freeze was skipped — the job may remain in 'released' state. Stripe will retry this webhook.`,
      fields: {
        "Transfer ID": transfer.id,
        "Amount": `$${(transfer.amount / 100).toFixed(2)}`,
        "Destination": String(transfer.destination ?? "—"),
        "DB error": ledgerUpdateErr.message.slice(0, 200),
      },
    });
    throw new Error(`payout_transfers status flip failed for reversed transfer ${transfer.id}: ${ledgerUpdateErr.message}`);
  }

  // OUR OWN reversal: a card-dispute clawback (Q202, _shared/chargebackClawback.ts).
  // chargeDisputeCreated already moved the job to payment_status='chargeback'
  // before reversing, and the chargeback_clawbacks row is the record a won
  // dispute pays back from, so there is nothing to freeze and nothing for ops
  // to investigate. The ledger flip above still happened (it mirrors Stripe).
  // A failed lookup falls through to the ordinary, more cautious path.
  const ours = await clawbackForTransfer(supabase, transfer.id);
  if (ours.error) {
    logStep("Clawback lookup failed on transfer.reversed; treating as an unexplained reversal", { error: ours.error });
  } else if (ours.disputeId) {
    logStep("Transfer reversed by a card-dispute clawback — no freeze", { transferId: transfer.id, disputeId: ours.disputeId });
    await postSlackOpsAlert({
      kind: "payout_reversed",
      severity: "info",
      title: "Helpr payout reversed for a card dispute (automatic clawback)",
      message: `Stripe transfer ${transfer.id} was reversed by the clawback for card dispute ${ours.disputeId}. A won dispute pays it back automatically.`,
      fields: {
        "Amount reversed": `$${((transfer.amount_reversed ?? transfer.amount) / 100).toFixed(2)}`,
        "Dispute ID": ours.disputeId,
        ...(reversedLedger?.job_id ? { "Job": String(reversedLedger.job_id) } : {}),
      },
      link: `https://dashboard.stripe.com/disputes/${ours.disputeId}`,
    });
    return;
  }

  // OUR OWN reversal: a tip paid while its Helpr was on a payout hold (Q1222,
  // _shared/heldTipRepay.ts). A tip is no job payout (it has no
  // payout_transfers row), the tip_hold_redrives row is the record it is
  // re-paid from, and nothing is frozen or investigated. A failed lookup
  // answers false and falls through to the ordinary, more cautious path.
  if (await isHeldTipReversal(supabase, transfer.id)) {
    logStep("Transfer reversed by a held-tip hold-back (Q1222) — re-paid after the hold", { transferId: transfer.id });
    return;
  }

  // transfer.created optimistically flipped the job to "released". A reversal
  // clawed those funds BACK out of the helper's account, so "released" is now a
  // false terminal state. Unlike a *failed* transfer (money never left, safe to
  // auto-retry), a reversal means money DID move and was pulled back — blindly
  // re-queuing to "payout_pending" would let process-scheduled-payouts pay the
  // helper a SECOND time (its dedupe guard only skips on pending/paid ledger
  // rows, and this row is now "reversed"). So we reset to "payout_pending" for
  // visibility but also stamp disputed_at AND set dispute_status to a hard-block
  // value. disputed_at alone is NOT enough: if this job previously had a dispute
  // that closed as resolved/auto_resolved, release-payout's guard allows payout
  // when dispute_status ∈ {resolved, auto_resolved} — the stale closed status
  // would let a re-run pay the helper a second time. 'reversal_hold' is in no
  // allow-list, so both payout paths freeze until an operator reconciles
  // manually. Scope to a currently-"released" job so we never regress one an
  // operator has already refunded / charged back.
  let freezeFailed = false;
  let zeroRowFreeze = false;
  if (reversedLedger?.job_id) {
    // This write is the freeze — it MUST NOT be fire-and-forget. If it fails,
    // the job stays "released" with no hard-block markers and the next payout
    // run could pay the helper a SECOND time on money that was already clawed
    // back. Check the error and escalate the ops alert so a human reconciles
    // manually rather than trusting a silent success.
    // `.select("id")`: a zero-row match returns a null error (Q244), so
    // without it a job that was not 'released' read as frozen.
    const { data: frozenRows, error: freezeErr } = await supabase
      .from("jobs")
      .update({
        payment_status: "payout_pending",
        disputed_at: new Date().toISOString(),
        dispute_status: "reversal_hold",
      })
      .eq("id", reversedLedger.job_id)
      .eq("payment_status", "released")
      .select("id");
    if (freezeErr) {
      freezeFailed = true;
      console.error(
        `[transferReversed] FREEZE FAILED for job ${reversedLedger.job_id} after transfer ${transfer.id} reversal — job may still be re-payable:`,
        freezeErr,
      );
      // Alert ops immediately with full context BEFORE throwing below, so the
      // critical page has the job/amount details. The outer catch fires its own
      // generic "webhook processing error" alert and rolls back the idempotency
      // row → Stripe retries → freeze re-runs once the DB recovers.
      await postSlackOpsAlert({
        kind: "payout_reversed",
        severity: "critical",
        title: "Helpr payout reversed — FREEZE FAILED, double-pay risk",
        message: `Stripe transfer ${transfer.id} was reversed but the job freeze write FAILED — the job may still be re-payable by the payout cron. Manually set the job to payout_pending / dispute_status='reversal_hold' NOW. Stripe will retry this webhook.`,
        fields: {
          "Transfer ID": transfer.id,
          "Amount": `$${(transfer.amount / 100).toFixed(2)}`,
          "Destination": String(transfer.destination ?? "—"),
          "Job": String(reversedLedger.job_id),
          "DB error": freezeErr.message.slice(0, 200),
        },
      });
    } else if ((frozenRows?.length ?? 0) === 0) {
      // Zero rows: the job was not 'released', so it got NO reversal_hold
      // marker. If it sits in 'payout_pending' a payout run could pay the
      // clawed-back money again. Retrying cannot change the match, so page
      // instead of throwing, and skip the routine warning below.
      zeroRowFreeze = true;
      await postSlackOpsAlert({
        kind: "payout_reversed",
        severity: "critical",
        title: "Helpr payout reversed — freeze matched ZERO rows, job NOT frozen",
        message: `Stripe transfer ${transfer.id} was reversed, but job ${reversedLedger.job_id} was not in 'released', so the freeze matched zero rows and no reversal_hold was set. Read the job's payment_status NOW; if it is payable, set dispute_status='reversal_hold' before the next payout run.`,
        fields: {
          "Transfer ID": transfer.id,
          "Amount": `$${(transfer.amount / 100).toFixed(2)}`,
          "Destination": String(transfer.destination ?? "—"),
          "Job": String(reversedLedger.job_id),
        },
        oncePerDayKey: `transfer-reversed-freeze-zero-rows:${reversedLedger.job_id}`,
      });
    } else {
      logStep("Reversed transfer — job frozen (payout_pending + disputed_at) for manual reconciliation", {
        jobId: reversedLedger.job_id,
      });
      // JOB-312: the Helpr hears why their pay is held (Slack alone told no one).
      const reversedHelperId = (reversedLedger as { helper_id?: string | null }).helper_id;
      const told = await tellHelprPayoutReversed(supabase, {
        helperId: reversedHelperId,
        jobId: reversedLedger.job_id,
        amountCents: amountReversedCents,
      });
      if (!told) logStep("Reversed transfer — Helpr notice NOT written", { jobId: reversedLedger.job_id });
    }
  }

  // If the freeze succeeded (or there was no job_id), emit the standard ops alert.
  // When the freeze failed we already fired a critical alert above; skip the
  // duplicate here and throw instead so the outer handler rolls back the
  // idempotency row and returns 500 — letting Stripe retry and re-run the freeze
  // once the DB recovers.
  if (zeroRowFreeze) {
    return;
  }
  if (!freezeFailed) {
    await postSlackOpsAlert({
      kind: "payout_reversed",
      severity: "warning",
      title: "Helpr payout reversed",
      message: `Stripe transfer ${transfer.id} was reversed. Investigate and reconcile.`,
      fields: {
        "Amount": `$${(transfer.amount / 100).toFixed(2)}`,
        "Destination": String(transfer.destination ?? "—"),
        ...(reversedLedger?.job_id ? { "Job": String(reversedLedger.job_id) } : {}),
      },
    });
  } else {
    // freezeFailed is only set inside `if (reversedLedger?.job_id)`, so
    // job_id is always present here. Throw so the outer handler returns 500
    // and Stripe retries once the DB recovers.
    throw new Error(
      `Job freeze failed after reversed transfer ${transfer.id} (job ${reversedLedger?.job_id}) — see Slack alert for DB error details`,
    );
  }
}
