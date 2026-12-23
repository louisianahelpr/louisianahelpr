/**
 * JOB-379 (owner 2026-12-22: "A tip the bank takes back comes back from the Helpr"). A job tip is its own charge, sent
 * straight to the Helpr, so the job lookup in the dispute handlers never sees it: the platform lost the money and the
 * Helpr kept it.
 *
 * The record is the tip's tip_hold_redrives row, 'cancelled' (20261222200101):
 *   transfer_id set, reversal_id empty  -> still to be taken back (a redelivery finishes it)
 *   transfer_id set, reversal_id set    -> taken back
 *   transfer_id empty                   -> never sent (the Helpr had no bank), nothing to take back
 * A WON dispute puts the row back to 'reversed', and the hourly redriveHeldTips sends it again behind the same
 * bank, ID and payout-hold checks as any other waiting tip.
 */
// seed-policy: money that moved (or could not move) in Stripe pages for a seed tip too, like the rest of the disputes.
import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { WebhookContext } from "../context.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";
import { insertNotifications } from "../../_shared/insertNotifications.ts";
import { memberDisplayNameOf } from "../../_shared/memberDisplayName.ts";
import { caughtMessage } from "../../_shared/caughtMessage.ts";
import { modeFromLivemode } from "../../_shared/stripeMode.ts";

type Tip = { id: string; job_id: string | null; tipper_id: string | null; helper_id: string; payment_status: string; amount: number };
type Row = { tip_id: string; status: string; transfer_id: string | null; reversal_id: string | null; repay_transfer_id: string | null };

const nowIso = () => new Date().toISOString();
const ROW_COLS = "tip_id, status, transfer_id, reversal_id, repay_transfer_id";

/** The tip this payment paid for, or null. A failed read throws: Stripe sends the event again. */
async function tipOf(supabase: WebhookContext["supabase"], piId: string | null): Promise<Tip | null> {
  if (!piId) return null;
  const { data, error } = await supabase
    .from("tips")
    .select("id, job_id, tipper_id, helper_id, amount, payment_status")
    .eq("stripe_payment_intent_id", piId)
    .maybeSingle();
  if (error) throw new Error(`tip dispute: tip lookup failed: ${error.message}`);
  return (data as Tip | null) ?? null;
}

async function rowOf(supabase: WebhookContext["supabase"], tipId: string): Promise<Row | null> {
  const { data, error } = await supabase.from("tip_hold_redrives").select(ROW_COLS).eq("tip_id", tipId).maybeSingle();
  if (error) throw new Error(`tip ${tipId}: its hold row could not be read: ${error.message}`);
  return (data as Row | null) ?? null;
}

/** Compare-and-set one row; zero rows means another run moved it, so the event is retried from the new state. */
async function moveRow(supabase: WebhookContext["supabase"], row: Row, to: Record<string, unknown>): Promise<void> {
  const { data, error } = await supabase.from("tip_hold_redrives")
    .update({ ...to, updated_at: nowIso() })
    .eq("tip_id", row.tip_id).eq("status", row.status).select("tip_id");
  if (error || !data?.length) throw new Error(`tip ${row.tip_id}: its hold row did not move from '${row.status}': ${error?.message ?? "matched 0 rows"}`);
}

/**
 * Stop the tip from ever being paid (again), and leave the row naming the transfer to take back, if there is one.
 * Runs BEFORE the Stripe reversal, so the hourly re-drive can never pay while this is mid-way.
 */
async function stopTip(ctx: WebhookContext, tip: Tip, cents: number, piId: string): Promise<Row> {
  const { stripe, supabase } = ctx;
  const row = await rowOf(supabase, tip.id);
  if (row) {
    if (row.status === "cancelled") return row;
    // A run is moving this tip's money this minute: let it finish, Stripe sends the event again.
    if (row.status === "owed" || row.status === "repaying") throw new Error(`tip ${tip.id} is mid-way ('${row.status}'); retry the dispute`);
    const next: Row = row.status === "repaid"
      ? { ...row, status: "cancelled", transfer_id: row.repay_transfer_id, reversal_id: null, repay_transfer_id: null }
      : { ...row, status: "cancelled" };
    await moveRow(supabase, row, {
      status: "cancelled", transfer_id: next.transfer_id, reversal_id: next.reversal_id, repay_transfer_id: next.repay_transfer_id,
      // A won dispute sends back what this one takes, never more.
      ...(row.status === "repaid" ? { amount_cents: cents } : {}),
    });
    return next;
  }
  const pi = await stripe.paymentIntents.retrieve(piId, { expand: ["latest_charge"] });
  const sent = (pi.latest_charge as Stripe.Charge | null)?.transfer ?? null;
  const transferId = typeof sent === "string" ? sent : sent?.id ?? null;
  const { error } = await supabase.from("tip_hold_redrives").insert({
    tip_id: tip.id, helper_id: tip.helper_id, transfer_id: transferId, amount_cents: cents, status: "cancelled",
    held_for: transferId ? "payout_hold" : "no_bank", tip_source: "job", stripe_mode: modeFromLivemode(pi.livemode),
  });
  if (error) throw new Error(`tip ${tip.id}: the dispute was not recorded: ${error.message}`);
  return { tip_id: tip.id, status: "cancelled", transfer_id: transferId, reversal_id: null, repay_transfer_id: null };
}

/** Take the tip back from the Helpr once. False: Stripe refused for good and ops has been paged. */
async function takeBack({ stripe, supabase }: WebhookContext, tip: Tip, row: Row, cents: number, disputeId: string): Promise<boolean> {
  if (!row.transfer_id || row.reversal_id) return true;
  let reversalId: string | null = null;
  try {
    const list = await stripe.transfers.listReversals(row.transfer_id, { limit: 100 });
    reversalId = (list?.data ?? []).find((r) => r.metadata?.tip_id === tip.id)?.id ?? null;
    reversalId ??= (await stripe.transfers.createReversal(
      row.transfer_id,
      { amount: cents, metadata: { reason: "tip_dispute", tip_id: tip.id, dispute_id: disputeId } },
      { idempotencyKey: `tip-dispute-reverse-${tip.id}-${row.transfer_id}` },
    )).id;
  } catch (err) {
    const e = err as { type?: string; statusCode?: number; code?: string };
    // Only Stripe's plain "no" is final. Anything else is retried with the same key.
    if (e?.type !== "StripeInvalidRequestError" || e.code === "idempotency_key_in_use") throw err;
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "critical",
      title: "Tip chargeback: the tip could NOT be taken back from the Helpr",
      message: `The customer's bank took back tip ${tip.id} (${cents}c) and Stripe refused to reverse the Helpr's transfer ${row.transfer_id}: ${caughtMessage(err).slice(0, 300)}. Reverse it by hand in Stripe with metadata tip_id=${tip.id}.`,
      fields: { "Dispute ID": disputeId, tip_id: tip.id, helper_id: tip.helper_id, amount_cents: cents },
      oncePerDayKey: `tip-dispute-refused:${disputeId}`,
    });
    return false;
  }
  const { data, error } = await supabase.from("tip_hold_redrives")
    .update({ reversal_id: reversalId, failure_reason: "tip_dispute", updated_at: nowIso() })
    .eq("tip_id", tip.id).eq("status", "cancelled").select("tip_id");
  if (error || !data?.length) throw new Error(`tip ${tip.id} was taken back (${reversalId}) but not recorded: ${error?.message ?? "matched 0 rows"}`);
  return true;
}

/** Compare-and-set the tip's own state. True only for the one run that moved it, so everyone is told once. */
async function moveTip(supabase: WebhookContext["supabase"], tipId: string, from: string, to: string): Promise<boolean> {
  const { data, error } = await supabase.from("tips").update({ payment_status: to })
    .eq("id", tipId).eq("payment_status", from).select("id");
  if (error) throw new Error(`tip ${tipId} did not move to '${to}': ${error.message}`);
  return (data?.length ?? 0) > 0;
}

async function tellHelpr(supabase: WebhookContext["supabase"], tip: Tip, words: (who: string, amount: string) => { title: string; message: string }): Promise<void> {
  const who = await memberDisplayNameOf(supabase, tip.tipper_id, tip.helper_id, "Someone");
  const notice = words(who, `$${Number(tip.amount).toFixed(2)}`);
  await insertNotifications(supabase, {
    user_id: tip.helper_id,
    ...(tip.job_id ? { job_id: tip.job_id } : {}),
    title: notice.title, message: notice.message, type: "financial_alerts", link: "/profile?tab=payment",
  });
}

/** The customer's bank took a tip back. True when this payment was a tip (the job path must not run). */
export async function tipDisputeOpened(dispute: Stripe.Dispute, piId: string | null, ctx: WebhookContext): Promise<boolean> {
  const { stripe, supabase, logStep } = ctx;
  const tip = await tipOf(supabase, piId);
  if (!tip || !piId) return false;
  // An inquiry takes no money. If the bank escalates it, funds_withdrawn comes here.
  if (String(dispute.status).startsWith("warning_")) {
    logStep("Tip dispute is an inquiry: the tip stays with the Helpr", { tip: tip.id, dispute: dispute.id });
    return true;
  }
  // A late redelivery of an event for a dispute we have since won must not take the tip a second time.
  const live = (await stripe.disputes.list({ payment_intent: piId, limit: 10 })).data.find((d) => d.id === dispute.id);
  if (live?.status === "won") return true;
  if (tip.payment_status !== "paid" && tip.payment_status !== "disputed") {
    await postSlackOpsAlert({
      kind: "money_at_risk", severity: "warning",
      title: "Tip chargeback on a tip that is not marked paid",
      message: `Dispute ${dispute.id} is about tip ${tip.id}, which is '${tip.payment_status}'. Nothing was taken from the Helpr. Check the payment in Stripe.`,
      fields: { "Dispute ID": dispute.id, tip_id: tip.id }, oncePerDayKey: `tip-dispute-state:${dispute.id}`,
    });
    return true;
  }
  const cents = Math.round(Number(tip.amount) * 100);
  // A dispute of part of the charge takes back no more than the bank did.
  const back = Math.min(cents, Number(dispute.amount) || cents);
  const row = await stopTip(ctx, tip, back, piId);
  if (!(await takeBack(ctx, tip, row, back, dispute.id))) return true;
  if (!(await moveTip(supabase, tip.id, "paid", "disputed"))) return true;
  await postSlackOpsAlert({
    kind: "money_at_risk", severity: "warning",
    title: "Tip chargeback: the tip was taken back from the Helpr",
    message: `The customer's bank took back tip ${tip.id}. ${row.transfer_id ? "The Helpr's transfer was reversed." : "It had not been sent to the Helpr yet."} Answer the dispute in Stripe; if we win, the tip is sent to the Helpr again by itself.`,
    fields: { "Dispute ID": dispute.id, Reason: dispute.reason, tip_id: tip.id, helper_id: tip.helper_id, amount_cents: back },
  });
  await tellHelpr(supabase, tip, (who, amount) => ({
    title: `Your ${amount} tip from ${who} was taken back`,
    // A tip still waiting for their bank details was never in their balance, so it cannot have come out of it.
    message: row.transfer_id
      ? "The bank took the payment back, so the tip came out of your balance. If the bank decides it was fair, we send it to you again."
      : "The bank took the payment back before we sent you the tip, so nothing came out of your balance. If the bank decides it was fair, we send you the tip.",
  }));
  return true;
}

/** The bank decided. True when this payment was a tip. */
export async function tipDisputeClosed(dispute: Stripe.Dispute, piId: string | null, ctx: WebhookContext): Promise<boolean> {
  const { supabase, logStep } = ctx;
  const tip = await tipOf(supabase, piId);
  if (!tip) return false;
  logStep("Tip dispute closed", { tip: tip.id, dispute: dispute.id, status: dispute.status });
  // A tip already refunded to the customer is never sent, won or not: they have their money back.
  const refunded = tip.payment_status === "refunded";
  if (dispute.status === "won" && !refunded) {
    const row = await rowOf(supabase, tip.id);
    if (row?.status === "cancelled") {
      // Taken back, or never sent: the hourly re-drive sends it. A transfer Stripe refused to reverse is still theirs.
      const owedAgain = !row.transfer_id || !!row.reversal_id;
      await moveRow(supabase, row, owedAgain ? { status: "reversed", first_repay_attempt_at: null } : { status: "kept" });
    }
    if (await moveTip(supabase, tip.id, "disputed", "paid")) {
      await tellHelpr(supabase, tip, (who, amount) => ({
        // A tip that was never sent cannot come "back" (the opening notice said nothing left their balance).
        title: row && !row.transfer_id ? `You still get your ${amount} tip from ${who}` : `You get your ${amount} tip from ${who} back`,
        message: row && !row.transfer_id
          ? "The bank decided the payment was fair, so we will send you the tip."
          : "The bank decided the payment was fair, so we are sending the tip to you again.",
      }));
    }
  }
  if (dispute.status === "won" || dispute.status === "lost") {
    await postSlackOpsAlert({
      kind: dispute.status === "won" ? "dispute_won" : "dispute_lost", severity: "info",
      title: `Tip chargeback ${dispute.status}`,
      message: refunded ? `Tip ${tip.id} was already refunded to the customer, so it is not sent to the Helpr. Nothing to do.` : dispute.status === "won" ? `Tip ${tip.id} goes back to the Helpr by itself. Nothing to do.` : `Tip ${tip.id} stays taken back. Nothing to do.`,
      fields: { "Dispute ID": dispute.id, tip_id: tip.id },
    });
  }
  return true;
}

/**
 * A tip payment refunded by hand in Stripe. Recorded, and a tip still waiting for a bank is never sent. Taking back a
 * tip already sent is the Dashboard's "reverse transfer" choice, so ops is told to check it.
 */
export async function tipRefunded(charge: Stripe.Charge, piId: string | null, full: boolean, ctx: WebhookContext): Promise<void> {
  const { supabase, logStep } = ctx;
  const tip = await tipOf(supabase, piId);
  if (!tip) return;
  logStep("Tip payment refunded", { tip: tip.id, charge: charge.id, full });
  let waiting = false;
  if (full) {
    const row = await rowOf(supabase, tip.id);
    if (row?.status === "repaying" || row?.status === "owed") throw new Error(`tip ${tip.id} is mid-way ('${row.status}'); retry the refund`);
    if (row?.status === "reversed") {
      await moveRow(supabase, row, { status: "cancelled" });
      waiting = true;
    }
    if (!(await moveTip(supabase, tip.id, "paid", "refunded")) && !waiting) return;
  }
  await postSlackOpsAlert({
    kind: "custom", severity: waiting ? "info" : "warning",
    title: full ? "A tip was refunded" : "Part of a tip was refunded",
    message: waiting
      ? `Tip ${tip.id} was refunded while it waited for the Helpr's bank. It will not be sent. Nothing to do.`
      : `Tip ${tip.id} was refunded in Stripe. Check that the Helpr's transfer was reversed too (refund with "reverse transfer"), or the platform paid for it.`,
    fields: { tip_id: tip.id, helper_id: tip.helper_id, "Charge ID": charge.id },
    oncePerDayKey: `tip-refunded:${charge.id}:${charge.amount_refunded}`,
  });
}
