// seed-policy: pages for seed/E2E jobs too, on purpose. Every alert here is money
// that moved (or failed to move) in Stripe while the DB says otherwise, or a Stripe
// event that could not be settled: a platform failure whoever owns the job. The
// nightly money journeys on seed jobs are how this path is proven, so their failures
// are real signal (2026-09-22: "transfer failed" on seed jobs = the empty test
// balance, Q3). Seed-only noise is routed in the detectors, not here (docs/OPEN.md Q2).
import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { WebhookContext } from "../context.ts";
import { shopDigitalDisputeEvent } from "./_shopDigitalDispute.ts";
import { shopDisputeClosed } from "./_shopDispute.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";
import { loadAdminIds } from "../../_shared/adminIds.ts";
import {
  disputeStatusAsReadFilter,
  findInternalPayoutHold,
  holdReasons,
  isChargebackDisputeStatus,
  type InternalPayoutHold,
} from "./_chargebackHold.ts";
import { tipDisputeClosed } from "./_tipDispute.ts";
import { alertGiftDisputeClosed } from "./_giftCardRefund.ts";
import { finalizeLostClawback, notifyPayee, repayClawback, wasToldOnHold, type RepayResult } from "../../_shared/chargebackClawback.ts";
import { reverseVisitTaxForLostDispute } from "./_visitTaxReversal.ts";
import { recordLostDisputeTax } from "../../_shared/salesTaxAdjustment.ts";

export async function handleChargeDisputeClosed(
  event: Stripe.Event,
  { stripe, supabase, logStep }: WebhookContext,
): Promise<void> {
  // A Stripe chargeback reached its final state:
  //   "won"            → Stripe ruled for the platform; funds restored.
  //   "lost"           → Stripe ruled for the cardholder; funds gone.
  //   "warning_closed" → Early-fraud warning dismissed; no funds moved.
  //
  // On "won": notify admins to manually release the helper's blocked
  //   payout. We do NOT auto-release — a human should confirm the job
  //   was legitimate before paying the helper after a chargeback. When the
  //   one thing holding the job is a decided single-Helpr split that has not
  //   run, the payment state the decision left is restored so an admin can
  //   run it (Q449); any other hold keeps the job blocked for a person.
  // On "lost": record the final outcome for finance reconciliation.
  const closedDispute = event.data.object as Stripe.Dispute;
  const outcome = closedDispute.status; // "won" | "lost" | "warning_closed"
  logStep("Dispute closed", { id: closedDispute.id, status: outcome, amount: closedDispute.amount });

  let closedPiId: string | null =
    typeof closedDispute.payment_intent === "string"
      ? closedDispute.payment_intent
      : (closedDispute.payment_intent as any)?.id ?? null;

  if (!closedPiId) {
    try {
      const closedCharge = await stripe.charges.retrieve(closedDispute.charge as string);
      closedPiId =
        typeof closedCharge.payment_intent === "string"
          ? closedCharge.payment_intent
          : (closedCharge.payment_intent as any)?.id ?? null;
    } catch (e) {
      logStep("Could not retrieve charge for closed dispute", { error: String(e) });
    }
  }

  // A GIFT CARD donation's PaymentIntent never reaches `jobs`, so everything
  // below is blind to it. Report-only — see alertGiftDisputeClosed for why a
  // "won" dispute does not auto-restore the credit.
  await alertGiftDisputeClosed(supabase, closedPiId, outcome, logStep);

  // Shops digital downloads (20261108185110): a lost chargeback keeps the download stopped; a won one gives it back.
  const digitalEvent = ({ lost: "lost", won: "won" } as const)[closedDispute.status as "lost" | "won"];
  if (digitalEvent) await shopDigitalDisputeEvent(supabase, closedPiId, digitalEvent, logStep);
  // SHO-293: a Shops order's dispute outcome goes to ops with what to do (release a won order's held payout; decide a
  // lost one's transfer in Stripe).
  await shopDisputeClosed(supabase, closedPiId, closedDispute.id, outcome, logStep);

  // Q1724: a LOST chargeback returned the money with no refund event, so a
  // taxed recurring visit's Stripe Tax transaction is reversed here (the
  // charge.refunded path never runs for it). Never throws.
  // (Tested on closedDispute.status, the same value as `outcome`, so the
  // lost-branch guards that find `if (outcome === "lost")` still find the
  // job's own branch below.)
  if (closedDispute.status === "lost") {
    await reverseVisitTaxForLostDispute({ stripe, piId: closedPiId, dispute: closedDispute, logStep });
    // Q1918: a Checkout automatic_tax charge has no Tax API transaction to
    // reverse, and Stripe's Tax report keeps a lost dispute's tax as
    // collected; record the correction in our ledger. Never throws.
    await recordLostDisputeTax({ stripe, supabase, piId: closedPiId, dispute: closedDispute, logStep, alert: postSlackOpsAlert });
  }

  // JOB-379: a tip's dispute never touches a job. Won: the tip goes to the Helpr again.
  if (await tipDisputeClosed(closedDispute, closedPiId, { stripe, supabase, logStep })) return;

  const finalDisputeStatus =
    outcome === "won" ? "dispute_won"
    : outcome === "lost" ? "dispute_lost"
    : "warning_closed";

  // True when a dismissed inquiry restored the payment state but left a hold
  // the job carried on its own, so the closing alert does not claim an unblock.
  let heldAfterDismissal = false;
  // Set when this dispute had clawed back a paid Helpr payout (Q202) and a WON
  // outcome paid it back.
  let repaid: RepayResult | null = null;
  // Q449: the payment state a WON dispute restored on a job whose decided
  // single-Helpr split had not run, so the alerts say so.
  let wonRestoredTo: "escrow" | "payout_pending" | null = null;
  // The internal holds a WON dispute left in place, for the closing alert.
  let wonHoldReasons: string[] = [];
  // A WON dispute on a job held by anything a person must settle (an open
  // dispute, a crew decision, a reversed payout, a claim): it stays blocked.
  let wonNeedsHuman = false;

  if (closedPiId) {
    const { data: closedJob, error: closedJobErr } = await supabase
      .from("jobs")
      .select("id, customer_id, helper_id, title, payment_status, status, payout_scheduled_at, dispute_status, disputed_at, is_group_job")
      .eq("stripe_payment_intent_id", closedPiId)
      .maybeSingle();

    if (closedJobErr) {
      // A DB failure here means the dispute outcome cannot be recorded.
      // On a "won" dispute this is especially harmful: the Slack alert below
      // tells ops to release the blocked payout, but dispute_status stays
      // "stripe_chargeback" — which blocks release-payout indefinitely with
      // no further signal. Throw so the idempotency row is rolled back and
      // Stripe retries once the DB recovers.
      await postSlackOpsAlert({
        kind: outcome === "won" ? "dispute_won" : outcome === "lost" ? "dispute_lost" : "custom",
        severity: "critical",
        title: `Stripe dispute closed (${outcome}) — outcome NOT RECORDED (job lookup DB error)`,
        message: `Dispute ${closedDispute.id} closed as "${outcome}" but the job lookup failed with a DB error — dispute_status and dispute_resolved_at NOT updated. Stripe will retry this webhook. If retries exhaust, manually update the job row.`,
        fields: {
          "Dispute ID": closedDispute.id,
          "Payment Intent": closedPiId ?? "—",
          "Outcome": outcome,
          "DB error": closedJobErr.message.slice(0, 200),
        },
        link: `https://dashboard.stripe.com/disputes/${closedDispute.id}`,
      });
      throw new Error(`Job lookup failed for closed dispute PI ${closedPiId}: ${closedJobErr.message}`);
    }

    if (closedJob) {
      // The job's dispute markers are the card dispute's to rewrite only when
      // it placed them (see _chargebackHold.ts). An internal dispute_status —
      // 'resolved' on a decided dispute, 'reversal_hold', 'open', 'escalated' —
      // is never overwritten with a card-dispute outcome.
      const ownsMarkers = isChargebackDisputeStatus(closedJob.dispute_status);

      // A dismissed inquiry lifts the chargeback's block, and so does a WON
      // dispute when an internal hold still holds the job (Q449, below), so both
      // must first know about the holds that live OFF the job row. Read before
      // any write: on a read failure nothing has changed, and the throw lets
      // Stripe retry. (A won dispute used to only reword its admin notice on a
      // failed read; it now decides whether to restore the payment state from
      // this read, so it fails closed the same way.)
      let hold: InternalPayoutHold = {};
      if (outcome === "warning_closed" || outcome === "won") {
        hold = await findInternalPayoutHold(supabase, closedJob.id);
        if (hold.readError) {
          await postSlackOpsAlert({
            kind: "custom",
            severity: "critical",
            title: outcome === "won"
              ? "Stripe chargeback WON — HOLD CHECK FAILED, outcome not recorded yet"
              : "Stripe retrieval request dismissed — HOLD CHECK FAILED, job left blocked",
            message: `Dispute ${closedDispute.id} closed as "${outcome}", but the check for an unexecuted dispute split or a reversed payout on the job could not be read. Nothing was changed (the job stays payment_status='chargeback'). Stripe will retry this webhook.`,
            fields: {
              "Dispute ID": closedDispute.id,
              "Job ID": String(closedJob.id),
              "Read error": hold.readError.slice(0, 200),
            },
            link: `https://dashboard.stripe.com/disputes/${closedDispute.id}`,
            // Stripe retries this delivery for days; one page per job per day
            // is the signal, the rest are counted in the digest.
            oncePerDayKey: `dispute-closed-hold-read-failed:${closedJob.id}`,
          });
          throw new Error(
            `Hold check failed for ${outcome} dispute ${closedDispute.id} (job ${closedJob.id}): ${hold.readError}`,
          );
        }
      }
      // Every live hold on the job, from the row and the off-row reads. A
      // SETTLED internal status ('resolved' with no unexecuted split,
      // 'auto_resolved') is not a hold: release-payout pays those normally.
      const reasons = hold.readError ? [] : holdReasons(closedJob, hold);
      const held = reasons.length > 0;
      if (outcome === "won") wonHoldReasons = reasons;
      // Q449: the ONE hold a won chargeback lifts its block for. A decided
      // single-Helpr split that has not run, and nothing else: no open dispute
      // or 'disputed' job (the 72h auto-resolve sweep would settle that one,
      // and release-payout would then pay the Helpr in full with no person
      // involved), no crew decision (process-scheduled-payouts' fan-out would
      // run it), no settlement claim standing in for the decision (the id is
      // then "unknown"), no reversed payout, no other live internal status.
      // Each of those keeps the job 'chargeback' for a person to settle.
      // (lh-money-escrow review of the first draft, HIGH.)
      const decidedSplitOnly = !hold.readError &&
        hold.unsettledDisputeId != null && hold.unsettledDisputeId !== "unknown" &&
        hold.unsettledExecutionStatus !== "crew_fanout" &&
        closedJob.is_group_job !== true &&
        holdReasons(closedJob, { openDisputeId: hold.openDisputeId, reversedTransferId: hold.reversedTransferId }).length === 0;

      if (ownsMarkers) {
        // Compare-and-set on a card-dispute status: an internal dispute opened
        // since the read is not overwritten with this outcome.
        const { data: recorded, error: resolveUpdateErr } = await supabase
          .from("jobs")
          .update({
            dispute_status: finalDisputeStatus,
            dispute_resolved_at: new Date().toISOString(),
          })
          .eq("id", closedJob.id)
          .or(disputeStatusAsReadFilter(closedJob.dispute_status))
          .select("id");

        if (resolveUpdateErr) {
          // A dropped write leaves dispute_status stuck at "stripe_chargeback"
          // rather than "dispute_won"/"dispute_lost"/"warning_closed". On a won
          // dispute this is especially harmful: the Slack alert below tells ops
          // to release the helper's payout, but release-payout's dispute guard
          // only allows dispute_status ∈ {resolved, auto_resolved}. With
          // "stripe_chargeback" still set the payout remains permanently blocked
          // until a human repairs the row manually — with no signal that the
          // repair is even needed. Alert ops NOW (before throwing) so the
          // critical-severity page has full context, then throw so the
          // idempotency row is rolled back and Stripe retries.
          await postSlackOpsAlert({
            kind: outcome === "won" ? "dispute_won" : outcome === "lost" ? "dispute_lost" : "custom",
            severity: "critical",
            title: "Stripe dispute closed — OUTCOME NOT RECORDED (DB error)",
            message: `Dispute ${closedDispute.id} closed as "${outcome}" but the jobs.dispute_status update failed. The job's dispute state is still "${closedJob.dispute_status}". Stripe will retry this webhook.`,
            fields: {
              "Dispute ID": closedDispute.id,
              "Outcome": outcome,
              "Job ID": String(closedJob.id),
              "DB error": resolveUpdateErr.message.slice(0, 200),
            },
            link: `https://dashboard.stripe.com/disputes/${closedDispute.id}`,
          });
          throw new Error(`Failed to record dispute outcome "${outcome}" for job ${closedJob.id}: ${resolveUpdateErr.message}`);
        }
        if (!recorded || recorded.length === 0) {
          // Read as card-dispute-owned, matched nothing: an internal dispute took
          // the markers in between. Not overwriting it is correct; say so.
          await postSlackOpsAlert({
            kind: "custom",
            severity: "warning",
            title: "Stripe dispute closed — outcome not recorded (job dispute state changed)",
            message: `Dispute ${closedDispute.id} closed as "${outcome}", but the job's dispute_status changed from "${closedJob.dispute_status}" before the outcome was written, so it was left alone. Check the job's dispute state by hand.`,
            fields: { "Dispute ID": closedDispute.id, "Job ID": String(closedJob.id), "Outcome": outcome },
            link: `https://dashboard.stripe.com/disputes/${closedDispute.id}`,
          });
        }
      } else {
        logStep("Dispute closed on a job with an internal dispute_status — outcome not written over it", {
          jobId: closedJob.id,
          disputeStatus: closedJob.dispute_status,
          outcome,
        });
      }

      // ── Clawback settlement (Q202) ──
      // chargeDisputeCreated reversed the Helpr's transfer(s) when the job had
      // already been paid. WON: pay each reversed amount back (idempotent per
      // dispute + transfer), then return the job to 'released'. LOST: the
      // reversal stands; the rows are marked final. Both tell the payee.
      if (outcome === "won") {
        repaid = await repayClawback({ stripe, supabase, logStep }, closedDispute, { id: closedJob.id, title: closedJob.title });
        // Q1223: a held (or unreadable-hold) row is NOT paid yet: the job stays
        // 'chargeback' until process-scheduled-payouts re-pays it and returns it.
        // Q1291: so is a re-pay the platform balance could not fund yet.
        if (repaid.rows > 0 && repaid.failed.length === 0 && repaid.held.length === 0 && repaid.holdErrors.length === 0 && repaid.balanceShort.length === 0) {
          const { data: back, error: backErr } = await supabase
            .from("jobs")
            .update({ payment_status: "released" })
            .eq("id", closedJob.id)
            .eq("payment_status", "chargeback")
            .select("id");
          if (backErr) {
            await postSlackOpsAlert({
              kind: "dispute_won",
              severity: "critical",
              title: "Chargeback WON — Helpr re-paid, job NOT returned to released (DB error)",
              message: `Dispute ${closedDispute.id}: the Helpr was paid back, but the job could not be set back to payment_status='released'. Set it by hand; do NOT release another payout.`,
              fields: { "Dispute ID": closedDispute.id, "Job ID": String(closedJob.id), "DB error": backErr.message.slice(0, 200) },
              link: `https://dashboard.stripe.com/disputes/${closedDispute.id}`,
            });
          } else if (!back || back.length === 0) {
            logStep("Clawback repaid; job was not in 'chargeback' (left as is)", { jobId: closedJob.id });
          }
        } else if (repaid.rows === 0 && decidedSplitOnly && closedJob.payment_status === "chargeback") {
          // Q449: a WON chargeback on a job whose decided single-Helpr split
          // has not executed. The split runs only from escrow/payout_pending
          // (execute-dispute-split) and rpc_decide_dispute refuses a
          // 'chargeback' job, so leaving the chargeback's block in place after
          // the bank returned the money stranded the decision for good ("job
          // still on hold", forever). The block is the chargeback's own, so it
          // is lifted, back to the payment state the decision left
          // (preDecisionPaymentStatus), so an admin can Retry settlement.
          // Every marker of the decision is KEPT: disputed_at stays (stamped if
          // somehow empty), dispute_status is not this outcome's to write, and
          // the unexecuted split still refuses every automatic payout
          // (process-scheduled-payouts reads disputed_at and the disputes row,
          // release-payout and void-cancelled-payments the disputes row,
          // claim_dispute_settlement answers split_pending; auto-release-payment
          // never reads a decided job's status). With no hold, or any other
          // hold, the job stays 'chargeback' (below): a person confirms the job
          // before a Helpr is paid after a chargeback.
          //
          // Not this branch: a clawed-back released job (repaid.rows > 0) goes
          // back to 'released' above, and a read failure already threw.
          // A compare-and-set on everything the decision read: the block, the
          // job status and the dispute_status. A job that moved since the read
          // matches zero rows.
          const restored = preDecisionPaymentStatus(closedJob);
          const { data: back, error: backErr } = await supabase
            .from("jobs")
            .update({
              payment_status: restored,
              disputed_at: closedJob.disputed_at ?? new Date().toISOString(),
            })
            .eq("id", closedJob.id)
            .eq("status", closedJob.status)
            .eq("payment_status", "chargeback")
            .or(disputeStatusAsReadFilter(closedJob.dispute_status))
            .select("id");
          if (backErr) {
            // The outcome write above is a compare-and-set and the repay found
            // nothing, so a redelivery re-runs only this. Page, then throw.
            await postSlackOpsAlert({
              kind: "dispute_won",
              severity: "critical",
              title: "Chargeback WON — job's payment state NOT restored (DB error)",
              message: `Dispute ${closedDispute.id} was won on a job whose decided split has not run, but restoring payment_status '${restored}' failed, so the split cannot run yet. Stripe will retry this webhook; if retries exhaust, set payment_status='${restored}' by hand and LEAVE disputed_at as it is.`,
              fields: { "Dispute ID": closedDispute.id, "Job ID": String(closedJob.id), "DB error": backErr.message.slice(0, 200) },
              link: `https://dashboard.stripe.com/disputes/${closedDispute.id}`,
            });
            throw new Error(`Won-dispute payment-state restore failed for job ${closedJob.id}: ${backErr.message}`);
          }
          if (back && back.length > 0) {
            wonRestoredTo = restored;
            logStep("Chargeback won on a decided job — payment state restored, decision kept", {
              jobId: closedJob.id,
              restored,
              disputeId: closedDispute.id,
              internalDispute: hold.unsettledDisputeId,
            });
          } else {
            // Read as 'chargeback', matched nothing: payment_status, status or
            // dispute_status moved underneath. This webhook ACKs and will not
            // come back, so a human has to look.
            await postSlackOpsAlert({
              kind: "dispute_won",
              severity: "critical",
              title: "Chargeback WON — payment-state restore matched no row",
              message: `Dispute ${closedDispute.id} was won on a job read as payment_status='chargeback' whose decided split has not run, but restoring it to '${restored}' matched zero rows: payment_status, status or dispute_status changed underneath. Check the job by hand; a decided split cannot run on a 'chargeback' job.`,
              fields: {
                "Dispute ID": closedDispute.id,
                "Job ID": String(closedJob.id),
                "Intended payment_status": restored,
                "Read dispute_status": closedJob.dispute_status ?? "—",
              },
              link: `https://dashboard.stripe.com/disputes/${closedDispute.id}`,
            });
          }
        } else if (repaid.rows === 0 && held && closedJob.payment_status === "chargeback") {
          // Any OTHER hold (an open dispute or a 'disputed' job, a crew
          // decision, a settlement claim, a reversed payout): the job stays
          // blocked as 'chargeback', because each of those has an automatic
          // settler that lifting the block would switch back on. A person
          // settles it; the admin notice and the closing alert say so.
          wonNeedsHuman = true;
        }
      } else if (outcome === "lost") {
        // Q342: a decided dispute whose split never ran can never run now (the
        // job is 'chargeback' and the bank kept the money), so it is closed
        // here or handed to a human, never left pending. First, before any
        // other lost-branch write, so a throw retries it with nothing done.
        const decidedClose = await closeDecidedDisputeOnLostChargeback(
          { stripe, supabase, logStep },
          closedDispute,
          { id: closedJob.id, title: closedJob.title, customer_id: closedJob.customer_id, helper_id: closedJob.helper_id },
        );
        const lost = await finalizeLostClawback({ stripe, supabase, logStep }, closedDispute, { id: closedJob.id, title: closedJob.title });
        // ME-009: a payout that was held (never paid, so nothing to claw back)
        // used to end in silence. finalizeLostClawback tells a clawed-back payee.
        // Not when the decided-dispute close already told the Helpr how it ended.
        if (decidedClose !== "closed" && lost.rows === 0 && closedJob.helper_id && await wasToldOnHold(supabase, closedJob.helper_id, String(closedJob.id))) {
          await notifyPayee(
            supabase, closedJob.helper_id, String(closedJob.id),
            "Card dispute closed",
            `The bank decided the card dispute on "${closedJob.title ?? "a job"}" for the card holder and returned the payment, so there's no payment left to pay you from. Message Helpr support and we'll go over what happens next.`,
            closedDispute.id,
          );
        }
        // Helpr Guarantee (lh-money-escrow re-review note): the bank kept the money, so a guarantee request still
        // open on this job has nothing left to hold and would otherwise stay open for good (payment_status stays
        // 'chargeback', which the guarantee sweep leaves alone). Closed here, after the money steps; a failure is
        // logged and does not retry the webhook (nothing about money depends on it). PGRST202: not deployed yet.
        const { error: guaranteeErr } = await supabase.rpc("guarantee_close_on_lost_chargeback", { p_job_id: closedJob.id });
        if (guaranteeErr && guaranteeErr.code !== "PGRST202") {
          console.error(`[stripe-webhook] could not close the Helpr Guarantee request on job ${closedJob.id}: ${guaranteeErr.code} ${guaranteeErr.message}`);
          logStep("guarantee close on lost chargeback failed", { jobId: closedJob.id, code: guaranteeErr.code });
        }
      }

      if (outcome === "won" && repaid && repaid.rows > 0) {
        // The Helpr's clawed-back payout was paid back automatically above.
        const { ids: wonAdminIds } = await loadAdminIds(
          supabase,
          "stripe-webhook.chargeDisputeClosed.won",
        );
        // Worded from what actually happened per row, never assumed.
        const nothingTaken = repaid.neverTaken === repaid.rows;
        // Q1818: a crew dispute's rows can end differently (one refused, one
        // waiting on the balance or a hold). One wording for the whole dispute
        // told a person to pay by hand a row the re-drive would also pay
        // (paid twice), so a mixed outcome lists each row's own next step.
        const mixed = wonRowSteps(repaid);
        for (const adminId of wonAdminIds) {
          const { error: noticeErr } = await supabase.from("notifications").insert({
            user_id: adminId,
            job_id: closedJob.id,
            title: mixed
              ? "Chargeback WON — Helpr re-pays need different steps"
              : repaid.failed.length > 0
              ? "Chargeback WON — paying the Helpr back FAILED"
              : repaid.held.length + repaid.holdErrors.length > 0
              ? "Chargeback WON — Helpr re-pay waits on a payout hold"
              : repaid.balanceShort.length > 0
              ? "Chargeback WON — Helpr re-pay waits on the platform balance"
              : nothingTaken
              ? "Chargeback WON — nothing had been taken back"
              : "Chargeback WON — Helpr paid back automatically",
            message: `Stripe ruled in our favor on the $${(closedDispute.amount / 100).toFixed(2)} chargeback for "${closedJob.title}". ${mixed
              ? mixed
              : repaid.failed.length > 0
              ? "The payout taken back when it was filed could not be paid back to the Helpr. Pay it by hand from the Admin panel."
              : repaid.held.length + repaid.holdErrors.length > 0
              ? "The payout taken back when it was filed is paid back to the Helpr automatically once their payout hold is released (or Stripe says their payout account can be paid). Do NOT pay it by hand (it would be paid twice)."
              : repaid.balanceShort.length > 0
              ? "The platform balance was too low to pay back the payout taken when it was filed. Top up the platform balance; it is paid back to the Helpr automatically. Do NOT pay it by hand (it would be paid twice)."
              : nothingTaken
              ? "The Helpr's payout was never reversed (Stripe refused the clawback), so there is nothing to pay back. Nothing to release."
              : "The payout taken back when it was filed has been paid back to the Helpr. Nothing to release."}`,
            type: "payment",
            link: "/admin",
          });
          if (noticeErr) logStep("Won-dispute admin notice failed", { adminId, error: noticeErr.message });
        }
      } else if (outcome === "won") {
        // ME-009: tell the held Helpr it was won. "Asked to release" only when
        // nothing else holds the job — that is when admins are asked to.
        // (A failed hold read threw before any write, so `held` is the answer.)
        if (closedJob.helper_id && await wasToldOnHold(supabase, closedJob.helper_id, String(closedJob.id))) {
          await notifyPayee(
            supabase, closedJob.helper_id, String(closedJob.id),
            "Card dispute decided in our favor",
            !held
              ? `The card dispute on "${closedJob.title ?? "a job"}" was decided in our favor. Our team has been asked to release your payout for it.`
              : `The card dispute on "${closedJob.title ?? "a job"}" was decided in our favor, but a separate review of this job still holds your payout. Questions? Contact support.`,
            closedDispute.id,
          );
        }
        // Funds are back on the platform balance. Notify admins to
        // release the helper's payout that was blocked at dispute.created.
        // Admin uses admin_release_dispute (which sets payment_status =
        // "released") or manually sets dispute_status = "resolved" to
        // let release-payout through its dispute gate.
        // A held job (Q449) was put back in its pre-chargeback payment state
        // above, so its own hold can be settled now; the notice says how.
        const { ids: wonAdminIds } = await loadAdminIds(
          supabase,
          "stripe-webhook.chargeDisputeClosed.won",
        );
        // Q449: a restored decided split is the admin's to run now. A charge
        // whose card dispute was WON can still be refunded (measured in Stripe
        // test mode: re_3UNeuOKp2H4b7tEC0AswEqN4 succeeded after du_1UNeuSKp2H4b7tECYODoXm9E
        // was won), so the notice asks for no Stripe check first (Q1425).
        // Keyed on what actually happened (review LOW-a): a held job that was
        // not 'chargeback', or whose restore matched no row, is neither.
        const settleNow = wonRestoredTo
          ? ` Its payment state is back to ${wonRestoredTo}, so the decided split can run now: Retry settlement on the dispute.`
          : wonNeedsHuman
          ? " It stays blocked as 'chargeback', and no admin action can settle a 'chargeback' job: restore its payment state by hand (escrow, or payout_pending if a payout was scheduled), then settle that hold;"
          : " Settle that first;";
        for (const adminId of wonAdminIds) {
          const { error: noticeErr } = await supabase.from("notifications").insert({
            user_id: adminId,
            job_id: closedJob.id,
            title: held
              ? "Chargeback WON — job still on hold"
              : "Chargeback WON — release Helpr payout",
            message: `Stripe ruled in our favor on the $${(closedDispute.amount / 100).toFixed(2)} chargeback for "${closedJob.title}". Funds are restored. ${held
              ? `The job still has its own hold (${reasons.join("; ")}).${settleNow}${wonRestoredTo ? "" : " a full payout is not owed until it is."}`
              : "Please release the Helpr's payout from the Admin panel."}`,
            type: "payment",
            link: "/admin",
          });
          if (noticeErr) logStep("Chargeback-closed admin notice failed", { adminId, error: noticeErr.message });
        }
      } else if (outcome === "warning_closed") {
        // A retrieval request (card-network inquiry, no funds ever withdrawn) was
        // dismissed. chargeDisputeCreated blocks only a PAYABLE job — one in
        // escrow or payout_pending — by flipping it to payment_status =
        // "chargeback". Now that the inquiry is closed, put the job back in the
        // payment state it held BEFORE the block.
        //
        // It used to write payout_pending unconditionally. On a job whose work
        // was not done (escrow) that moved no money — process-scheduled-payouts
        // requires status = 'completed' and a payout_scheduled_at — but it left
        // the job where no sweep reads it: auto-release-payment only picks up
        // escrow, the payout cron only completed jobs. Stranded.
        //
        // disputed_at is cleared ONLY when the card dispute placed it and no
        // hold exists (OPEN.md HIGH, d7a04acb9; holdReasons in
        // _chargebackHold.ts: an unexecuted or open dispute, a reversed
        // transfer, status 'disputed', or a live internal dispute_status). It used to be cleared
        // unconditionally, and it is process-scheduled-payouts' only dispute
        // guard on the job row, so the dismissal lifted holds it never placed:
        //   - a decided dispute whose split has not executed was paid in FULL
        //     over the decided refund (rpc_decide_dispute leaves disputed_at);
        //   - a reversed payout ('reversal_hold') became re-payable.
        // Both holds are read from their own tables (the old created handler
        // overwrote the job's dispute_status on such jobs, so the row alone
        // cannot be trusted). When one exists disputed_at is KEPT — stamped if
        // somehow empty — and ops is paged. The payment_status block itself is
        // the chargeback's own and is restored, so the internal process
        // (execute-dispute-split needs escrow/payout_pending) can still run.
        //
        // Compare-and-set on payment_status = "chargeback" AND the dispute_status
        // the decision was made from. .select("id") makes the row count
        // observable: zero rows on a job we just read as "chargeback" means
        // something moved it underneath us, and that pages ops.
        const clearDisputedAt = ownsMarkers && !held;
        const restoredPaymentStatus = preChargebackPaymentStatus(closedJob);
        const { data: unblocked, error: unblockErr } = await supabase
          .from("jobs")
          .update({
            payment_status: restoredPaymentStatus,
            disputed_at: clearDisputedAt
              ? null
              : held
              ? (closedJob.disputed_at ?? new Date().toISOString())
              : (closedJob.disputed_at ?? null),
          })
          .eq("id", closedJob.id)
          .eq("payment_status", "chargeback")
          .or(disputeStatusAsReadFilter(closedJob.dispute_status))
          .select("id");

        if (unblockErr) {
          // The payout block set by chargeDisputeCreated is still in place. Both
          // payout paths filter this job out permanently with no further signal.
          // Alert ops NOW before throwing (the throw rolls back the idempotency
          // row and lets Stripe retry once the DB recovers).
          await postSlackOpsAlert({
            kind: "custom",
            severity: "critical",
            title: "Stripe retrieval request dismissed — payout UNBLOCK FAILED",
            message: `Dispute ${closedDispute.id} closed as "warning_closed" (retrieval request dismissed, no funds moved), but restoring the job to ${restoredPaymentStatus} failed. The job is still payment_status='chargeback'. Stripe will retry; if retries exhaust, manually set payment_status='${restoredPaymentStatus}'${clearDisputedAt ? " and disputed_at=NULL" : " and LEAVE disputed_at as it is"} on the job.`,
            fields: {
              "Dispute ID": closedDispute.id,
              "Job ID": String(closedJob.id),
              "DB error": unblockErr.message.slice(0, 200),
            },
            link: `https://dashboard.stripe.com/disputes/${closedDispute.id}`,
          });
          throw new Error(
            `Payout unblock failed for warning_closed dispute ${closedDispute.id} (job ${closedJob.id}): ${unblockErr.message}`,
          );
        }

        if (unblocked && unblocked.length > 0) {
          heldAfterDismissal = held;
          logStep("Retrieval request dismissed — payment state restored", {
            jobId: closedJob.id,
            restoredPaymentStatus,
            disputedAtCleared: clearDisputedAt,
            holdReasons: reasons,
            disputeId: closedDispute.id,
          });
          if (held) {
            // The chargeback's own block is lifted; the internal hold is not.
            await postSlackOpsAlert({
              kind: "money_at_risk",
              severity: "critical",
              title: "Stripe retrieval request dismissed on a job with an internal payout hold — hold KEPT",
              message: `Dispute ${closedDispute.id} closed as "warning_closed". The job was restored to ${restoredPaymentStatus}, but disputed_at was KEPT because ${reasons.join("; ")}. Settle that by hand; do not release a full payout over it. (auto-resolve-disputes does not read disputed_at: if the job is still 'disputed', check it will not auto-pay.)`,
              fields: {
                "Dispute ID": closedDispute.id,
                "Job ID": String(closedJob.id),
                "Job status": closedJob.status ?? "—",
                "Job dispute_status": closedJob.dispute_status ?? "—",
                "Unexecuted dispute": hold.unsettledDisputeId ?? "—",
                "Open dispute": hold.openDisputeId ?? "—",
                "Reversed transfer": hold.reversedTransferId ?? "—",
              },
              link: `https://dashboard.stripe.com/disputes/${closedDispute.id}`,
            });
          }
          // ME-009: the Helpr was told their payout was on hold; say how it ended.
          if (closedJob.helper_id && await wasToldOnHold(supabase, closedJob.helper_id, String(closedJob.id))) {
            await notifyPayee(
              supabase, closedJob.helper_id, String(closedJob.id),
              held ? "Bank question closed" : "Payout hold lifted",
              held
                ? `The bank's question about the payment for "${closedJob.title ?? "a job"}" was closed with no dispute, but a separate review of this job still holds your payout. Questions? Contact support.`
                : `The bank's question about the payment for "${closedJob.title ?? "a job"}" was closed with no dispute, so the hold on your payout is lifted and the job continues as normal.`,
              closedDispute.id,
            );
          }
          // Let admins know what the automatic restore did.
          const { ids: warnAdminIds } = await loadAdminIds(
            supabase,
            "stripe-webhook.chargeDisputeClosed.warningClosed",
          );
          for (const adminId of warnAdminIds) {
            const { error: noticeErr } = await supabase.from("notifications").insert({
              user_id: adminId,
              job_id: closedJob.id,
              title: held
                ? "Retrieval request closed — job still on hold"
                : restoredPaymentStatus === "payout_pending"
                ? "ℹ Retrieval request closed — payout auto-unblocked"
                : "ℹ Retrieval request closed — job back in escrow",
              message: `A card-network retrieval request for "${closedJob.title}" was dismissed with no chargeback. ${held
                ? `The job still has its own hold (${reasons.join("; ")}), which was left in place. Settle it from the Admin panel.`
                : restoredPaymentStatus === "payout_pending"
                ? "The Helpr's temporarily-blocked payout has been automatically unblocked and will proceed on the normal schedule."
                : "The job's funds are back in escrow and it continues as normal."}`,
              type: "info",
              link: "/admin",
            });
            if (noticeErr) logStep("Chargeback-closed admin notice failed", { adminId, error: noticeErr.message });
          }
        } else if (closedJob.payment_status === "chargeback") {
          // We read the job as blocked, the conditional write matched nothing:
          // another writer moved payment_status or dispute_status in between.
          // The job is in an unknown state that this webhook will not revisit
          // (it ACKs 200), so a human has to look.
          await postSlackOpsAlert({
            kind: "custom",
            severity: "critical",
            title: "Stripe retrieval request dismissed — unblock matched no row",
            message: `Dispute ${closedDispute.id} closed as "warning_closed". The job was read as payment_status='chargeback' but restoring it to ${restoredPaymentStatus} matched zero rows — payment_status or dispute_status changed underneath the webhook. Check the job's payment_status, dispute_status and disputed_at by hand; no sweep will pick it up if it is still blocked.`,
            fields: {
              "Dispute ID": closedDispute.id,
              "Job ID": String(closedJob.id),
              "Intended payment_status": restoredPaymentStatus,
              "Read dispute_status": closedJob.dispute_status ?? "—",
            },
            link: `https://dashboard.stripe.com/disputes/${closedDispute.id}`,
          });
        } else {
          // Job was not in "chargeback" state — it was already released when the
          // inquiry came in (shouldBlockPayout was false), so no payout was blocked.
          logStep("Retrieval request dismissed — job was not in chargeback state; no payout unblock needed", {
            jobId: closedJob.id,
            disputeId: closedDispute.id,
          });
        }
      }
    }
  }

  await postSlackOpsAlert({
    kind: outcome === "won" ? "dispute_won" : outcome === "lost" ? "dispute_lost" : "custom",
    // A won dispute on a job its own hold keeps blocked needs a person, and no
    // admin tool can settle a 'chargeback' job (rpc_decide_dispute refuses it,
    // Quick Release / Refund answer not_settleable), so it pages like the lost
    // close's needs_human: critical (Q449 review, LOW-b).
    severity: outcome === "won" ? (wonNeedsHuman ? "critical" : "info") : outcome === "lost" ? "critical" : "info",
    title:
      outcome === "won"
        ? wonNeedsHuman
          ? "Stripe chargeback WON on a job with its own hold — settle it by hand"
          : "✅ Stripe chargeback WON"
        : outcome === "lost"
        ? "❌ Stripe chargeback LOST"
        : "ℹ️ Stripe early-fraud warning closed",
    message:
      outcome === "won"
        ? repaid && repaid.rows > 0
          ? `Stripe ruled in our favor on a $${(closedDispute.amount / 100).toFixed(2)} chargeback. The Helpr's clawed-back payout was ${repaid.failed.length > 0 ? "NOT fully paid back (see the separate alert)" : repaid.held.length + repaid.holdErrors.length > 0 ? "not paid back yet: it waits on a payout hold (or a payout account Stripe won't pay) and is re-paid automatically (see the separate alert)" : repaid.balanceShort.length > 0 ? "not paid back yet: the platform balance was too low; top it up and it is re-paid automatically (see the separate alert)" : repaid.neverTaken === repaid.rows ? "never reversed, so nothing was owed back" : "paid back automatically"}.`
          : wonRestoredTo
          ? `Stripe ruled in our favor on a $${(closedDispute.amount / 100).toFixed(2)} chargeback. Funds restored. The job's decided split had not run; its payment state is back to ${wonRestoredTo} so an admin can Retry settlement. Do not release a full payout over it.`
          : wonNeedsHuman
          ? `Stripe ruled in our favor on a $${(closedDispute.amount / 100).toFixed(2)} chargeback. Funds restored. The job still has its own hold (${wonHoldReasons.join("; ")}), so it stays blocked as 'chargeback', which no admin action can settle: restore its payment state by hand (escrow, or payout_pending if a payout was scheduled), then settle that hold. Do not release a full payout over it.`
          : wonHoldReasons.length > 0
          ? `Stripe ruled in our favor on a $${(closedDispute.amount / 100).toFixed(2)} chargeback. Funds restored. The job still has its own hold (${wonHoldReasons.join("; ")}), which was kept. Do not release a full payout over it.`
          : `Stripe ruled in our favor on a $${(closedDispute.amount / 100).toFixed(2)} chargeback. Funds restored — release the helper's blocked payout manually via the Admin panel.`
        : outcome === "lost"
        ? `Stripe ruled against us on a $${(closedDispute.amount / 100).toFixed(2)} chargeback. Funds permanently withdrawn. Reconcile the loss.`
        : heldAfterDismissal
        ? `An early-fraud warning for $${(closedDispute.amount / 100).toFixed(2)} was dismissed without a chargeback. The job's own dispute or payout-reversal hold was kept in place.`
        : `An early-fraud warning for $${(closedDispute.amount / 100).toFixed(2)} was dismissed without a chargeback. Any previously-blocked helper payout has been automatically unblocked.`,
    fields: {
      "Dispute ID": closedDispute.id,
      "Payment Intent": closedPiId ?? "—",
      "Amount": `$${(closedDispute.amount / 100).toFixed(2)}`,
      "Outcome": outcome,
    },
    link: `https://dashboard.stripe.com/disputes/${closedDispute.id}`,
  });
}

/**
 * Q342: a LOST chargeback settles a decided-but-unexecuted internal dispute.
 *
 * rpc_decide_dispute leaves execution_status='pending' until
 * execute-dispute-split moves the money, and the split refuses a job in
 * 'chargeback'. Once the bank rules for the card holder the charge is gone, so
 * nothing could ever settle that record and it paged the unsettled detectors
 * forever. settle_dispute_by_chargeback closes it as executed with 0/0 and the
 * reason, but only when the bank took the WHOLE charge and nothing else is owed
 * or in flight; otherwise it answers 'needs_human' and ops is paged with the
 * decided split. A DB error throws so Stripe redelivers.
 */
async function closeDecidedDisputeOnLostChargeback(
  { stripe, supabase, logStep }: Pick<WebhookContext, "stripe" | "supabase" | "logStep">,
  dispute: Stripe.Dispute,
  job: { id: string; title: string | null; customer_id: string | null; helper_id: string | null },
): Promise<string> {
  // The charge's captured amount, from Stripe: the dispute object does not
  // carry it, and a partial chargeback leaves the rest of the escrow owed.
  let chargeCents: number | null = null;
  const chargeId = typeof dispute.charge === "string" ? dispute.charge : (dispute.charge as { id?: string } | null)?.id;
  if (chargeId) {
    try {
      const charge = await stripe.charges.retrieve(chargeId);
      chargeCents = charge.amount_captured ?? charge.amount ?? null;
    } catch (e) {
      // Throw, never guess (lh-money-escrow review L1): a null amount makes the
      // close answer needs_human, and this webhook would then ACK and never be
      // redelivered, leaving the dispute pending over a transient Stripe error.
      throw new Error(`Could not retrieve charge ${chargeId} for lost dispute ${dispute.id}: ${String(e)}`);
    }
  }
  const { data, error } = await supabase.rpc("settle_dispute_by_chargeback", {
    _job_id: job.id,
    _stripe_dispute_id: dispute.id,
    _disputed_cents: dispute.amount,
    _charge_cents: chargeCents,
  });
  if (error?.code === "PGRST202") {
    // The migration has not deployed yet: the old behaviour (left pending),
    // but said out loud instead of retried for days.
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "critical",
      title: "Chargeback LOST — decided-dispute close not deployed yet",
      message: `Dispute ${dispute.id} was lost. settle_dispute_by_chargeback is not deployed, so if this job has a decided dispute whose split never ran, close it by hand.`,
      fields: { "Dispute ID": dispute.id, "Job ID": String(job.id) },
      link: `https://dashboard.stripe.com/disputes/${dispute.id}`,
    });
    return "not_deployed";
  }
  if (error) {
    await postSlackOpsAlert({
      kind: "dispute_lost",
      severity: "critical",
      title: "Chargeback LOST — decided dispute NOT closed (DB error)",
      message: `Dispute ${dispute.id} was lost, but closing the job's decided-but-unexecuted dispute failed. Stripe will retry this webhook.`,
      fields: { "Dispute ID": dispute.id, "Job ID": String(job.id), "DB error": error.message.slice(0, 200) },
      link: `https://dashboard.stripe.com/disputes/${dispute.id}`,
      oncePerDayKey: `dispute-lost-close-failed:${job.id}`,
    });
    throw new Error(`settle_dispute_by_chargeback failed for job ${job.id}: ${error.message}`);
  }
  const res = (data ?? null) as
    | { outcome?: string; dispute_id?: string; reason?: string; payout_split?: { poster?: number; helper?: number } | null }
    | null;
  const outcome = res?.outcome;
  if (outcome === "no_unsettled_dispute") return outcome;
  const split = res?.payout_split
    ? `poster ${Math.round((res.payout_split.poster ?? 0) * 100)}% / Helpr ${Math.round((res.payout_split.helper ?? 0) * 100)}%`
    : "—";
  // A Slack post scrolls away; after the close the dispute reads 'executed'
  // and leaves every unsettled surface. So what a human still owes goes into
  // the admins' in-app notices too (lh-money-escrow review M2).
  const helperShare = res?.payout_split?.helper ?? 0;
  const noticeAdmins = async (title: string, message: string) => {
    const { ids } = await loadAdminIds(supabase, "stripe-webhook.chargeDisputeClosed.decidedDispute");
    for (const adminId of ids) {
      const { error: noticeErr } = await supabase.from("notifications").insert({
        user_id: adminId, job_id: job.id, title, message, type: "warning",
        link: `/admin?view=jobs&job=${job.id}`,
      });
      if (noticeErr) logStep("Decided-dispute admin notice failed", { adminId, error: noticeErr.message });
    }
  };
  if (outcome === "closed") {
    logStep("Lost chargeback closed a decided, unexecuted dispute", { jobId: job.id, disputeId: res?.dispute_id });
    if (helperShare > 0) {
      await noticeAdmins(
        "Chargeback lost — decided Helpr share unpaid",
        `The bank returned the whole charge for "${job.title ?? "a job"}" to the card holder, so its decided split (${split}) was closed with $0 moved. The decision gave the Helpr a share the platform no longer holds: decide whether to pay it.`,
      );
    }
    // Both parties were last told "the payment is still being processed".
    if (job.customer_id) {
      const { error: posterErr } = await supabase.from("notifications").insert({
        user_id: job.customer_id, job_id: job.id, type: "payment",
        title: "Dispute closed by your bank",
        message: `Your bank decided the card dispute on "${job.title ?? "your job"}" in your favor and returned the payment to your card, so this job's dispute is closed. Nothing else will be refunded here.`,
        link: `/posts?job=${job.id}`,
      });
      if (posterErr) logStep("Decided-dispute poster notice failed", { error: posterErr.message });
    }
    if (job.helper_id) {
      await notifyPayee(
        supabase, job.helper_id, String(job.id),
        "Dispute closed by the card holder's bank",
        `The card holder's bank returned the payment for "${job.title ?? "a job"}" to their card, so the decided split could not be paid and no payout was made for this job. Contact support about next steps.`,
        dispute.id,
      );
    }
    await postSlackOpsAlert({
      kind: "dispute_lost",
      severity: "warning",
      title: "Chargeback LOST on a decided dispute — dispute closed, nothing left to split",
      message: `Dispute ${dispute.id} was lost, so the card holder's bank returned the whole charge. The job's decided split (${split}) had not run and now never will: it is recorded as settled with $0 moved.${(res?.payout_split?.helper ?? 0) > 0 ? " The decision gave the Helpr a share that the platform no longer holds; decide by hand whether to pay it." : ""}`,
      fields: { "Dispute ID": dispute.id, "Job ID": String(job.id), "Internal dispute": res?.dispute_id ?? "—", "Decided split": split },
      link: `https://dashboard.stripe.com/disputes/${dispute.id}`,
    });
    return "closed";
  }
  // 'needs_human', or an answer this code does not know: page, never guess.
  await noticeAdmins(
    "Chargeback lost — settle the dispute by hand",
    `The bank ruled for the card holder on "${job.title ?? "a job"}", but its internal dispute could not be closed automatically: ${res?.reason ?? "unexpected answer"}.`,
  );
  await postSlackOpsAlert({
    kind: "money_at_risk",
    severity: "critical",
    title: "Chargeback LOST on a decided dispute — settle it by hand",
    message: `Dispute ${dispute.id} was lost on a job whose decided split (${split}) has not run, and it could not be closed automatically: ${res?.reason ?? `unexpected answer ${JSON.stringify(res)}`}. The split cannot run on a 'chargeback' job; reconcile against Stripe and close the dispute by hand.`,
    fields: { "Dispute ID": dispute.id, "Job ID": String(job.id), "Internal dispute": res?.dispute_id ?? "—", "Decided split": split },
    link: `https://dashboard.stripe.com/disputes/${dispute.id}`,
    oncePerDayKey: `dispute-lost-needs-human:${job.id}`,
  });
  return "needs_human";
}

/**
 * The payment_status a chargeback-blocked job held before
 * charge.dispute.created flipped it to "chargeback".
 *
 * The block only ever applies to escrow or payout_pending, so the answer is one
 * of those two. It is derived, not recorded (no schema change, and it also
 * answers for jobs blocked before this fix shipped):
 *
 *   - a scheduled payout means payout_pending. Every edge writer that moves a
 *     job from escrow to payout_pending (auto-release-payment, create-payment's
 *     two-sided release, the re-pay checkout, auto-resolve-disputes) stamps
 *     payout_scheduled_at in the same write, and nothing moves a job from
 *     payout_pending back to escrow;
 *   - a completed job with no schedule means payout_pending. This covers a
 *     payout the transfer-failure handlers re-queued on a job released by
 *     hand. It is NOT exact for a completed + escrow job (rpc_decide_dispute
 *     leaves one), but no money moves wrongly: process-scheduled-payouts skips
 *     a null payout_scheduled_at, and execute-dispute-split and the admin
 *     payout batches treat escrow and payout_pending alike on a completed job;
 *   - otherwise the work was not done and the money was still in escrow.
 *
 * Deliberately NOT keyed on poster_completed_at + helper_completed_at: the
 * auto-release path completes a job 24h after the helper marks done with the
 * poster stamp still null, so a stamps rule would restore that completed job
 * to escrow — which auto-release-payment does not read either.
 */
function preChargebackPaymentStatus(job: {
  status?: string | null;
  payout_scheduled_at?: string | null;
}): "escrow" | "payout_pending" {
  return job.payout_scheduled_at || job.status === "completed" ? "payout_pending" : "escrow";
}

/**
 * Q449: the payment_status a job held when its dispute was DECIDED, for a
 * decided single-Helpr split a won chargeback hands back to its admin.
 *
 * rpc_decide_dispute moves the job to completed (or cancelled) and never
 * touches payment_status or payout_scheduled_at (live definition read in the
 * lh-money-escrow review, 2026-10-03), so the escrow the decision decides is
 * exactly what it was: 'payout_pending' only when a payout had already been
 * scheduled, else 'escrow'. Deliberately NOT preChargebackPaymentStatus: its
 * "a completed job means payout_pending" rule would write payout_pending with
 * no schedule on a decided job, which no payer reads but money-reconciliation's
 * payout_pending_stranded check would page as a Helpr told they would be paid.
 * execute-dispute-split runs from either state.
 */
function preDecisionPaymentStatus(job: {
  payout_scheduled_at?: string | null;
}): "escrow" | "payout_pending" {
  return job.payout_scheduled_at ? "payout_pending" : "escrow";
}

/**
 * Q1818: when a won dispute's clawback rows ended in DIFFERENT ways, one line
 * per kind naming its payouts (original transfer ids), so only the refused
 * ones are paid by hand. null when every row ended the same way (the single
 * wording above already says it right).
 *
 * Every kind counts, not only the unpaid ones (lh-money-escrow review of
 * ea5fe0719): a refused row next to a row paid back now, or one whose money
 * was never taken, used to get the single "Pay it by hand" wording with no
 * ids, so an admin could pay both rows (the paid one twice). A hold that
 * could not be READ is its own kind (it is re-paid once the hold reads clear,
 * not "once released"). And a refused row on a multi-row dispute always names
 * its ids: a row an earlier delivery already paid back counts in no kind here.
 */
function wonRowSteps(repaid: RepayResult): string | null {
  const byHand = repaid.failed.map((f) => f.transferId);
  const onHold = repaid.held;
  const holdUnread = repaid.holdErrors.map((h) => h.transferId);
  const onBalance = repaid.balanceShort;
  const paidNow = repaid.repaidNowCents > 0;
  const kinds = [byHand.length, onHold.length, holdUnread.length, onBalance.length, paidNow ? 1 : 0, repaid.neverTaken]
    .filter((n) => n > 0).length;
  if (kinds < 2 && !(byHand.length > 0 && repaid.rows > 1)) return null;
  const parts: string[] = [];
  if (byHand.length) parts.push(`Pay ONLY these by hand from the Admin panel (Stripe refused): ${byHand.join(", ")}.`);
  if (onHold.length) parts.push(`Paid automatically once the Helpr's payout hold is released, do NOT pay by hand: ${onHold.join(", ")}.`);
  if (holdUnread.length) parts.push(`Paid automatically once the Helpr's payout hold can be read (the read failed), do NOT pay by hand: ${holdUnread.join(", ")}.`);
  if (onBalance.length) parts.push(`Paid automatically once the platform balance is topped up, do NOT pay by hand: ${onBalance.join(", ")}.`);
  if (paidNow) parts.push(`$${(repaid.repaidNowCents / 100).toFixed(2)} was paid back automatically, do NOT pay it again.`);
  if (repaid.neverTaken > 0) parts.push(`${repaid.neverTaken} payout(s) were never taken back: nothing to pay.`);
  return `The payouts taken back when it was filed ended differently: ${parts.join(" ")}`;
}
