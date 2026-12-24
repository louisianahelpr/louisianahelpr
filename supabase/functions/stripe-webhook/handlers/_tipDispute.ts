/**
 * JOB-379 (owner 2026-12-22: "A tip the bank takes back comes back from the Helpr"). A job tip is its own charge, sent
 * straight to the Helpr, so the job lookup in the dispute handlers never sees it: the platform lost the money and the
 * Helpr kept it.
 *
 * The record is the tip's tip_hold_redrives row, 'cancelled' (20261222200101):
 *   transfer_id set, reversal_id empty  -> still to be taken back (a redelivery finishes it)
 *   transfer_id set, reversal_id set    -> taken back
 *   transfer_id empty                   -> never sent (the Helpr had no bank), nothing to take back
 * amount_cents is what the re-drive would pay: the whole tip while it was never sent, else the cents taken back.
 * failure_reason 'tip_dispute_told:<dispute>' -> ops and the Helpr were told about that dispute.
 * A WON dispute puts the row back to 'reversed', and the hourly redriveHeldTips sends it again behind the same
 * bank, ID and payout-hold checks as any other waiting tip.
 *
 * A DELIVERY tip (public.helpr_task_tips) goes the same way. One `held` for a Helpr with no bank was charged to the
 * platform and leaves later in its own transfer, sent by declutter-money with the delivery pay, so the transfer to take
 * back is that one, and a tip not sent yet first leaves declutter-money's queue ('disputed'). If the bank then decides
 * for us it is paid from this row like the rest, never from that queue (`held` is cleared in the same write).
 */
// seed-policy: money that moved (or could not move) in Stripe pages for a seed tip too, like the rest of the disputes.
import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { WebhookContext } from "../context.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";
import { insertNotifications } from "../../_shared/insertNotifications.ts";
import { memberDisplayNameOf } from "../../_shared/memberDisplayName.ts";
import { caughtMessage } from "../../_shared/caughtMessage.ts";
import { modeFromLivemode } from "../../_shared/stripeMode.ts";

type Tip = { id: string; job_id: string | null; tipper_id: string | null; helper_id: string; payment_status: string; amount: number; delivery?: Delivery };
/** Only on a delivery tip. */
type Delivery = { task_id: string; held: boolean; payout_transfer_id: string | null };
type Row = { tip_id: string; status: string; transfer_id: string | null; reversal_id: string | null; repay_transfer_id: string | null; amount_cents?: number; failure_reason?: string | null; updated_at?: string | null };

const TOLD = "tip_dispute_told:";
/** A run that died before telling anyone is taken over after this long; sooner, it may still be telling. */
const TELLING_MS = 60_000;
const tipCents = (tip: Tip) => Math.round(Number(tip.amount) * 100);
const nowIso = () => new Date().toISOString();
const ROW_COLS = "tip_id, status, transfer_id, reversal_id, repay_transfer_id, amount_cents, failure_reason, updated_at";

/** The tip this payment paid for, or null. A failed read throws: Stripe sends the event again. */
async function tipOf(supabase: WebhookContext["supabase"], piId: string | null): Promise<Tip | null> {
  if (!piId) return null;
  const { data, error } = await supabase
    .from("tips")
    .select("id, job_id, tipper_id, helper_id, amount, payment_status")
    .eq("stripe_payment_intent_id", piId)
    .maybeSingle();
  if (error) throw new Error(`tip dispute: tip lookup failed: ${error.message}`);
  if (data) return data as Tip;
  const { data: d, error: dErr } = await supabase
    .from("helpr_task_tips")
    .select("id, task_id, tipper_id, helpr_id, tip_cents, payment_status, held, payout_transfer_id")
    .eq("stripe_payment_intent_id", piId)
    .maybeSingle();
  if (dErr) throw new Error(`tip dispute: delivery tip lookup failed: ${dErr.message}`);
  if (!d) return null;
  return {
    id: d.id, job_id: null, tipper_id: d.tipper_id, helper_id: d.helpr_id, amount: d.tip_cents / 100, payment_status: d.payment_status,
    delivery: { task_id: d.task_id, held: d.held === true, payout_transfer_id: d.payout_transfer_id ?? null },
  };
}

/**
 * The transfer that carried a held delivery tip to the Helpr, or null when it has not been sent. Stripe is asked, so a
 * transfer made a moment ago and not yet recorded is found too; it is then recorded on the tip. A failed read throws.
 */
async function heldTipTransfer({ stripe, supabase }: WebhookContext, tip: Tip): Promise<string | null> {
  const d = tip.delivery;
  if (!d?.held) return null;
  if (d.payout_transfer_id) return d.payout_transfer_id;
  const { data: task, error } = await supabase.from("helpr_tasks").select("source_kind, source_id").eq("id", d.task_id).maybeSingle();
  // The group declutter-money sends in (helpr_task_payouts_due.transfer_group).
  const kind = task?.source_kind === "declutter_delivery" ? "declutter" : task?.source_kind === "shop_delivery" ? "shop" : null;
  if (error || !kind || !task?.source_id) throw new Error(`tip ${tip.id}: its delivery could not be read: ${error?.message ?? "no order"}`);
  const listed = await stripe.transfers.list({ transfer_group: `${kind}_order_${task.source_id}`, limit: 100 });
  const sent = listed.data.find((t) => t.metadata?.kind === "helpr_task_payout" && t.metadata?.tip_id === tip.id && !t.reversed);
  if (!sent) {
    if (listed.has_more) throw new Error(`tip ${tip.id}: more transfers than one page`);
    return null;
  }
  const { error: recErr } = await supabase.from("helpr_task_tips").update({ payout_transfer_id: sent.id, paid_out_at: nowIso() })
    .eq("id", tip.id).is("payout_transfer_id", null).select("id");
  if (recErr) throw new Error(`tip ${tip.id}: its transfer ${sent.id} was not recorded: ${recErr.message}`);
  d.payout_transfer_id = sent.id;
  return sent.id;
}

/** A held delivery tip we had down as never sent: if its transfer turned up since, the row names it. */
async function withLateTransfer(ctx: WebhookContext, tip: Tip, row: Row): Promise<Row> {
  if (row.status !== "cancelled" || row.transfer_id) return row;
  const sent = await heldTipTransfer(ctx, tip);
  if (!sent) return row;
  await moveRow(ctx.supabase, row, { transfer_id: sent, held_for: "payout_hold" });
  return { ...row, transfer_id: sent };
}

async function rowOf(supabase: WebhookContext["supabase"], tipId: string): Promise<Row | null> {
  const { data, error } = await supabase.from("tip_hold_redrives").select(ROW_COLS).eq("tip_id", tipId).maybeSingle();
  if (error) throw new Error(`tip ${tipId}: its hold row could not be read: ${error.message}`);
  return (data as Row | null) ?? null;
}

/**
 * Compare-and-set one row; zero rows means another run moved it, so the event is retried from the new state. `seen` also
 * pins the updated_at an amount was worked out from: every refund touches the row, so a stale amount is never written.
 */
async function moveRow(supabase: WebhookContext["supabase"], row: Row, to: Record<string, unknown>, seen?: string | null): Promise<void> {
  let q = supabase.from("tip_hold_redrives")
    .update({ ...to, updated_at: nowIso() })
    .eq("tip_id", row.tip_id).eq("status", row.status);
  if (seen) q = q.eq("updated_at", seen);
  const { data, error } = await q.select("tip_id");
  if (error || !data?.length) throw new Error(`tip ${row.tip_id}: its hold row did not move from '${row.status}': ${error?.message ?? "matched 0 rows"}`);
}

/**
 * What has come back of a transfer, whoever reversed it: a person in the Dashboard leaves no metadata, and the transfer
 * carries this one tip. A refund's own reversal went to the customer, so it is not counted. Unreadable throws: "nothing
 * came back" is only ever Stripe's answer, never ours.
 */
async function cameBack(stripe: WebhookContext["stripe"], transferId: string): Promise<{ id: string; cents: number } | null> {
  const list = await stripe.transfers.listReversals(transferId, { limit: 100 });
  if (!Array.isArray(list?.data) || list.has_more) throw new Error(`transfer ${transferId}: its reversals could not be read`);
  const ours = list.data.filter((r) => !r.source_refund);
  if (!ours.length) return null;
  const cents = ours.reduce((sum, r) => sum + r.amount, 0);
  if (!(cents > 0)) throw new Error(`transfer ${transferId}: its reversals have no amount`);
  return { id: ours[0].id, cents };
}

/** A transfer we have down as not taken back: if a person reversed it since, the row says so and for how much. */
async function withHandReversal({ stripe, supabase }: WebhookContext, row: Row): Promise<Row> {
  if (row.status !== "cancelled" || !row.transfer_id || row.reversal_id) return row;
  const back = await cameBack(stripe, row.transfer_id);
  if (!back) return row;
  await moveRow(supabase, row, { reversal_id: back.id, amount_cents: back.cents });
  return { ...row, reversal_id: back.id, amount_cents: back.cents };
}

/**
 * What refunds leave of the tip. The charge is the tip plus the card fee and nothing else (tipFees.ts), so a refund uses up
 * the fee first and only the rest comes off the tip. No charge size: the fee is not known, so all of it comes off the tip.
 */
function leftAfterRefunds(tip: Tip, charge: Stripe.Charge | null): number {
  const cents = tipCents(tip);
  return Math.min(cents, (charge?.amount ?? cents) - (charge?.amount_refunded ?? 0));
}

/**
 * What a tip we never sent still owes the Helpr: all of it (even when the bank took only part of the payment), less what
 * refunds took from it. The row cannot hold 0, so 1c stands for a payment refunded in full.
 */
function owedUnsent(tip: Tip, charge: Stripe.Charge | null): number {
  return Math.max(1, leftAfterRefunds(tip, charge));
}

/**
 * The most a row may still send: never over its own amount, nor over what refunds leave of the tip once what the Helpr
 * already holds is counted. Read from Stripe now (its refund total, not an event's), so late or repeated events cannot
 * subtract twice. Unreadable throws, and Stripe sends the event again. 0 or less: nothing may be sent.
 */
async function leftToSend({ stripe }: WebhookContext, tip: Tip, row: Row, piId: string): Promise<number> {
  const pi = await stripe.paymentIntents.retrieve(piId, { expand: ["latest_charge.application_fee"] });
  const charge = pi.latest_charge as Stripe.Charge | null;
  if (!charge || typeof charge !== "object") throw new Error(`tip ${tip.id}: its charge could not be read`);
  const stored = row.amount_cents ?? tipCents(tip);
  let left = leftAfterRefunds(tip, charge);
  if (left >= tipCents(tip)) return stored;
  const own = typeof charge.transfer === "string" ? charge.transfer : charge.transfer?.id ?? null;
  for (const id of new Set([own, row.transfer_id, tip.delivery?.payout_transfer_id])) {
    if (!id) continue;
    const t = await stripe.transfers.retrieve(id);
    if (typeof t?.amount !== "number") throw new Error(`tip ${tip.id}: transfer ${id} could not be read`);
    // The charge's own transfer carries the card fee too, and Stripe hands that part back to us.
    const fee = charge.application_fee as Stripe.ApplicationFee | null;
    const feeOurs = id === own ? (charge.application_fee_amount ?? 0) - (fee?.amount_refunded ?? 0) : 0;
    left -= Math.max(0, t.amount - (t.amount_reversed ?? 0) - feeOurs);
  }
  return Math.min(stored, left);
}

/**
 * Stop the tip from ever being paid (again), and leave the row naming the transfer to take back, if there is one.
 * Runs BEFORE the Stripe reversal, so the hourly re-drive can never pay while this is mid-way.
 */
async function stopTip(ctx: WebhookContext, tip: Tip, cents: number, piId: string): Promise<Row> {
  const { stripe, supabase } = ctx;
  const row = await rowOf(supabase, tip.id);
  if (row) {
    if (row.status === "cancelled") return await withLateTransfer(ctx, tip, row);
    // A run is moving this tip's money this minute: let it finish, Stripe sends the event again.
    if (row.status === "owed" || row.status === "repaying") throw new Error(`tip ${tip.id} is mid-way ('${row.status}'); retry the dispute`);
    const next: Row = row.status === "repaid"
      ? { ...row, status: "cancelled", transfer_id: row.repay_transfer_id, reversal_id: null, repay_transfer_id: null }
      : { ...row, status: "cancelled" };
    // A won dispute sends back what this one takes, never more.
    if (row.status === "repaid") next.amount_cents = cents;
    // A tip still waiting to be sent does not hear of a part refund, so its row can say too much.
    else if (!row.transfer_id) {
      const { latest_charge } = await stripe.paymentIntents.retrieve(piId, { expand: ["latest_charge"] });
      next.amount_cents = Math.min(row.amount_cents ?? tipCents(tip), owedUnsent(tip, latest_charge as Stripe.Charge | null));
    }
    next.updated_at = null; // This run moved it, so no other run is telling anyone.
    await moveRow(supabase, row, {
      status: "cancelled", transfer_id: next.transfer_id, reversal_id: next.reversal_id, repay_transfer_id: next.repay_transfer_id,
      ...(next.amount_cents === row.amount_cents ? {} : { amount_cents: next.amount_cents }),
    });
    return next;
  }
  const pi = await stripe.paymentIntents.retrieve(piId, { expand: ["latest_charge"] });
  const charge = pi.latest_charge as Stripe.Charge | null;
  const sent = charge?.transfer ?? null;
  const transferId = (typeof sent === "string" ? sent : sent?.id ?? null) ?? await heldTipTransfer(ctx, tip);
  // Never sent: owed by the tip, not by the part the bank took.
  const owedCents = transferId ? cents : owedUnsent(tip, charge);
  const { error } = await supabase.from("tip_hold_redrives").insert({
    tip_id: tip.id, helper_id: tip.helper_id, transfer_id: transferId, amount_cents: owedCents, status: "cancelled",
    held_for: transferId ? "payout_hold" : "no_bank", tip_source: tip.delivery ? "delivery" : "job", stripe_mode: modeFromLivemode(pi.livemode),
  });
  if (error) throw new Error(`tip ${tip.id}: the dispute was not recorded: ${error.message}`);
  return { tip_id: tip.id, status: "cancelled", transfer_id: transferId, reversal_id: null, repay_transfer_id: null, amount_cents: owedCents };
}

/**
 * Take the tip back from the Helpr once, counting what already came back. The row then holds the cents really taken, so
 * a won dispute never sends more. False: Stripe refused for good and ops has been paged.
 */
async function takeBack({ stripe, supabase }: WebhookContext, tip: Tip, row: Row, cents: number, disputeId: string): Promise<boolean> {
  if (!row.transfer_id || row.reversal_id) return true;
  let already = 0;
  let reversalId: string | null = null;
  try {
    const before = await cameBack(stripe, row.transfer_id);
    already = before?.cents ?? 0;
    reversalId = before?.id ?? null;
    if (already < cents) {
      reversalId = (await stripe.transfers.createReversal(
        row.transfer_id,
        { amount: cents - already, metadata: { reason: "tip_dispute", tip_id: tip.id, dispute_id: disputeId } },
        { idempotencyKey: `tip-dispute-reverse-${tip.id}-${row.transfer_id}${already ? `-after-${already}` : ""}` },
      )).id;
    }
  } catch (err) {
    const e = err as { type?: string; statusCode?: number; code?: string };
    // Only Stripe's plain "no" is final. Anything else is retried with the same key.
    if (e?.type !== "StripeInvalidRequestError" || e.code === "idempotency_key_in_use") throw err;
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "critical",
      title: "Tip chargeback: the tip could NOT be taken back from the Helpr",
      message: `The customer's bank took back tip ${tip.id} (${cents}c, of which ${already}c already came back) and Stripe refused to reverse the Helpr's transfer ${row.transfer_id}: ${caughtMessage(err).slice(0, 300)}. Reverse ${cents - already}c of it by hand in Stripe. If we win the dispute after that, the Helpr is paid back by itself.`,
      fields: { "Dispute ID": disputeId, tip_id: tip.id, helper_id: tip.helper_id, amount_cents: cents },
      oncePerDayKey: `tip-dispute-refused:${disputeId}`,
    });
    return false;
  }
  const { data, error } = await supabase.from("tip_hold_redrives")
    .update({
      reversal_id: reversalId, amount_cents: Math.max(cents, already), updated_at: nowIso(),
      ...(row.failure_reason?.startsWith(TOLD) ? {} : { failure_reason: "tip_dispute" }),
    })
    .eq("tip_id", tip.id).eq("status", "cancelled").select("tip_id");
  if (error || !data?.length) {
    const why = error?.message ?? "matched 0 rows";
    // A win that landed first closed the row ('kept'), and the retry then stops at "won": nobody else would notice.
    await postSlackOpsAlert({
      kind: "money_at_risk", severity: "critical",
      title: "Tip chargeback: the tip was taken back but that was not recorded",
      message: `${Math.max(cents, already)}c of tip ${tip.id} came back from the Helpr's transfer ${row.transfer_id} (reversal ${reversalId}), but its hold row was not updated: ${why.slice(0, 200)}. Stripe sends the event again and that normally finishes it. Check the dispute and the tip's tip_hold_redrives row: if we won and the row has no reversal_id, send the Helpr those cents by hand.`,
      fields: { "Dispute ID": disputeId, tip_id: tip.id, helper_id: tip.helper_id, "Transfer ID": row.transfer_id, "Reversal ID": reversalId, amount_cents: Math.max(cents, already) },
      oncePerDayKey: `tip-dispute-unrecorded:${disputeId}`,
    });
    throw new Error(`tip ${tip.id} was taken back (${reversalId}) but not recorded: ${why}`);
  }
  row.reversal_id = reversalId;
  row.amount_cents = Math.max(cents, already);
  return true;
}

/** Compare-and-set the tip's own state. True only for the one run that moved it, so everyone is told once. */
async function moveTip(supabase: WebhookContext["supabase"], tip: Tip, from: string, to: string, over: Record<string, unknown> = {}): Promise<boolean> {
  const { data, error } = await supabase.from(tip.delivery ? "helpr_task_tips" : "tips").update({ payment_status: to, ...over })
    .eq("id", tip.id).eq("payment_status", from).select("id");
  if (error) throw new Error(`tip ${tip.id} did not move to '${to}': ${error.message}`);
  return (data?.length ?? 0) > 0;
}

async function tellHelpr(supabase: WebhookContext["supabase"], tip: Tip, words: (who: string, amount: string) => { title: string; message: string }): Promise<void> {
  const who = await memberDisplayNameOf(supabase, tip.tipper_id, tip.helper_id, "Someone");
  const notice = words(who, `$${Number(tip.amount).toFixed(2)}`);
  await insertNotifications(supabase, {
    user_id: tip.helper_id,
    ...(tip.job_id ? { job_id: tip.job_id } : {}),
    title: notice.title, message: notice.message, type: "financial_alerts", link: tip.delivery ? "/declutter?view=deliver" : "/profile?tab=payment",
  });
}

/**
 * Undo the first step of a dispute that failed half way, so the retry starts clean and tells the Helpr. Only a tip the
 * delivery-pay queue cannot then send twice goes back: one already sent, or one with no hold row yet. The first error
 * is the one thrown.
 */
async function putBackInQueue(supabase: WebhookContext["supabase"], tip: Tip): Promise<void> {
  try {
    if (tip.delivery?.payout_transfer_id || !(await rowOf(supabase, tip.id))) await moveTip(supabase, tip, "disputed", "paid");
  } catch (err) {
    // It stays 'disputed', which never pays. The retry finishes the money side and tells the Helpr.
    console.error(`[stripe-webhook] tip ${tip.id} was not put back: ${caughtMessage(err)}`);
  }
}

/** A dispute of part of the charge takes back no more than the bank did. */
function centsTheBankTook(tip: Tip, dispute: Stripe.Dispute): number {
  const cents = tipCents(tip);
  const back = Math.min(cents, Number(dispute.amount) || cents);
  return back;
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
  const back = centsTheBankTook(tip, dispute);
  // A held delivery tip leaves the delivery-pay queue BEFORE Stripe is asked whether it was sent, so it cannot be sent
  // after we looked. Anything that then fails puts it back, and Stripe sends the event again.
  const queued = tip.delivery?.held === true && !tip.delivery.payout_transfer_id;
  const left = queued && await moveTip(supabase, tip, "paid", "disputed");
  let row: Row;
  try {
    row = await stopTip(ctx, tip, back, piId);
    if (!(await takeBack(ctx, tip, row, back, dispute.id))) {
      if (left) await moveTip(supabase, tip, "disputed", "paid");
      return true;
    }
  } catch (err) {
    if (left) await putBackInQueue(supabase, tip);
    throw err;
  }
  const moved = left || await moveTip(supabase, tip, "paid", "disputed");
  // Told once per dispute, from the row: a run that died after the tip moved is finished by the retry.
  if (row.failure_reason === `${TOLD}${dispute.id}`) {
    // The run that told them can have died before its page about the loss; the page's own key keeps it to one.
    if (live?.status === "lost") await pageAfterLoss(ctx, tip, row, dispute);
    return true;
  }
  const fresh = !!row.updated_at && Date.now() - Date.parse(row.updated_at) < TELLING_MS;
  if (!moved && (tip.payment_status === "paid" || fresh)) {
    throw new Error(`tip ${tip.id}: another run may be telling the Helpr; retry the dispute`);
  }
  await postSlackOpsAlert({
    kind: "money_at_risk", severity: "warning",
    title: "Tip chargeback: the tip was taken back from the Helpr",
    message: `The customer's bank took back tip ${tip.id}. ${row.transfer_id ? "The Helpr's transfer was reversed." : "It had not been sent to the Helpr yet."} Answer the dispute in Stripe; if we win, the tip is sent to the Helpr again by itself.`,
    fields: { "Dispute ID": dispute.id, Reason: dispute.reason, tip_id: tip.id, helper_id: tip.helper_id, amount_cents: back },
    oncePerDayKey: `tip-dispute-taken:${dispute.id}`,
  });
  await tellHelpr(supabase, tip, (who, amount) => ({
    title: `Your ${amount} tip from ${who} was taken back`,
    // A tip still waiting for their bank details was never in their balance, so it cannot have come out of it.
    message: row.transfer_id
      ? "The bank took the payment back, so the tip came out of your balance. If the bank decides it was fair, we send it to you again."
      : "The bank took the payment back before we sent you the tip, so nothing came out of your balance. If the bank decides it was fair, we send you the tip.",
  }));
  const { error: toldErr } = await supabase.from("tip_hold_redrives")
    .update({ failure_reason: `${TOLD}${dispute.id}`, updated_at: nowIso() }).eq("tip_id", tip.id).eq("status", "cancelled").select("tip_id");
  // Not thrown: a retry would tell them twice for certain.
  if (toldErr) console.error(`[stripe-webhook] tip ${tip.id}: telling the Helpr was not recorded: ${toldErr.message}`);
  // The loss can reach us first; then this is the event that knows what is left to do.
  if (live?.status === "lost") await pageAfterLoss(ctx, tip, row, dispute);
  return true;
}

/** What a lost dispute leaves for a person to do. True when ops was paged. Money is never sent by itself after a loss. */
async function pageAfterLoss(ctx: WebhookContext, tip: Tip, known: Row | null, dispute: Stripe.Dispute): Promise<boolean> {
  let row = known ?? await rowOf(ctx.supabase, tip.id);
  if (row) row = await withHandReversal(ctx, row);
  if (row?.status !== "cancelled") return false;
  const bankTook = centsTheBankTook(tip, dispute);
  const here = !row.transfer_id || row.reversal_id ? row.amount_cents ?? bankTook : 0;
  // Never sent and less than the bank took: part was refunded, so the Helpr has nothing to give back.
  if (here === bankTook || (!row.transfer_id && here < bankTook)) return false;
  const owed = here > bankTook;
  await postSlackOpsAlert({
    kind: "money_at_risk", severity: "critical",
    title: owed ? "Tip chargeback lost: the Helpr is still owed part of the tip" : "Tip chargeback lost: the Helpr still has the tip",
    message: owed
      ? `The bank took only ${bankTook}c of tip ${tip.id}. The other ${here - bankTook}c is still ours and belongs to the Helpr. Check it was not refunded to the customer, then send it by hand.`
      : `The bank kept ${bankTook}c of tip ${tip.id} and only ${here}c came back from the Helpr's transfer ${row.transfer_id} when we looked. Our own take-back may still be retrying: open that transfer's reversals in Stripe first, and reverse by hand only what is still missing of the ${bankTook}c.`,
    fields: { "Dispute ID": dispute.id, tip_id: tip.id, helper_id: tip.helper_id, amount_cents: Math.abs(here - bankTook) },
    oncePerDayKey: `tip-dispute-lost-by-hand:${dispute.id}`,
  });
  return true;
}

/** The bank decided. True when this payment was a tip. */
export async function tipDisputeClosed(dispute: Stripe.Dispute, piId: string | null, ctx: WebhookContext): Promise<boolean> {
  const { supabase, logStep } = ctx;
  const tip = await tipOf(supabase, piId);
  if (!tip || !piId) return false;
  logStep("Tip dispute closed", { tip: tip.id, dispute: dispute.id, status: dispute.status });
  // A tip already refunded to the customer is never sent, won or not: they have their money back.
  const refunded = tip.payment_status === "refunded";
  let row: Row | null = null;
  let nothingLeft = false;
  if (dispute.status === "won" && !refunded) {
    row = await rowOf(supabase, tip.id);
    if (row) row = await withLateTransfer(ctx, tip, row);
    if (row) row = await withHandReversal(ctx, row);
    if (row?.status === "cancelled") {
      // Taken back (by us or by hand), or never sent: the hourly re-drive sends it. A transfer nobody reversed is still theirs.
      const owedAgain = !row.transfer_id || !!row.reversal_id;
      if (owedAgain) {
        // Part refunds since the row was written come off now. The row is read again BEFORE Stripe, for moveRow's pin.
        const seen = (await rowOf(supabase, tip.id))?.updated_at;
        const cents = await leftToSend(ctx, tip, row, piId);
        nothingLeft = cents <= 0;
        // The row then stays 'cancelled', which never pays.
        if (!nothingLeft) {
          await moveRow(supabase, row, { status: "reversed", first_repay_attempt_at: null, ...(cents < (row.amount_cents ?? Infinity) ? { amount_cents: cents } : {}) }, seen);
          row = { ...row, status: "reversed", amount_cents: cents };
        }
      } else {
        await moveRow(supabase, row, { status: "kept" });
        row = { ...row, status: "kept" };
      }
    }
    // Paid from its hold row from here on, so it must not go back into the delivery-pay queue as well.
    const fromRow = tip.delivery?.held && !tip.delivery.payout_transfer_id && row ? { held: false } : {};
    if (await moveTip(supabase, tip, "disputed", "paid", fromRow) && !nothingLeft) {
      await tellHelpr(supabase, tip, (who, amount) => ({
        // A tip that was never sent cannot come "back" (the opening notice said nothing left their balance).
        title: row && !row.transfer_id ? `You still get your ${amount} tip from ${who}` : `You get your ${amount} tip from ${who} back`,
        message: row && !row.transfer_id
          ? "The bank decided the payment was fair, so we will send you the tip."
          : "The bank decided the payment was fair, so we are sending the tip to you again.",
      }));
    }
  }
  if (dispute.status === "lost" && tip.delivery?.held && tip.payment_status === "disputed") {
    // Its transfer may have left in the same moment as the dispute: then it still comes back.
    const back = centsTheBankTook(tip, dispute);
    row = await stopTip(ctx, tip, back, piId);
    if (!(await takeBack(ctx, tip, row, back, dispute.id))) return true;
  }
  if (dispute.status === "lost" && !refunded) {
    row ??= await rowOf(supabase, tip.id);
    if (await pageAfterLoss(ctx, tip, row, dispute)) return true;
  }
  if (dispute.status === "won" || dispute.status === "lost") {
    await postSlackOpsAlert({
      kind: dispute.status === "won" ? "dispute_won" : "dispute_lost", severity: "info",
      title: `Tip chargeback ${dispute.status}`,
      message: refunded ? `Tip ${tip.id} was already refunded to the customer, so it is not sent to the Helpr. Nothing to do.`
        : nothingLeft ? `Refunds already used up what the Helpr was owed for tip ${tip.id}, so nothing of it is left to send. Nothing to do.`
        : row?.status === "kept" ? `The Helpr still has tip ${tip.id}: transfer ${row.transfer_id} was never reversed. Do not reverse it by hand now.`
        : !row ? `Nothing was taken from the Helpr for tip ${tip.id} yet.${dispute.status === "lost" ? " The dispute's opening event takes it back when it arrives." : " Nothing to do."}`
        : dispute.status === "won" ? `Tip ${tip.id} goes back to the Helpr by itself. Nothing to do.` : `Tip ${tip.id} stays taken back. Nothing to do.`,
      fields: { "Dispute ID": dispute.id, tip_id: tip.id },
    });
  }
  return true;
}

/**
 * A tip payment refunded by hand in Stripe. Recorded; a tip still waiting to be sent is lowered to what the refund leaves,
 * or never sent when that is nothing. One under dispute is worked out again if we win. Taking back a tip already sent is the Dashboard's "reverse transfer" choice, so ops is told to check it.
 */
export async function tipRefunded(charge: Stripe.Charge, piId: string | null, full: boolean, ctx: WebhookContext): Promise<void> {
  const { supabase, logStep } = ctx;
  const tip = await tipOf(supabase, piId);
  if (!tip || !piId) return;
  logStep("Tip payment refunded", { tip: tip.id, charge: charge.id, full });
  let waiting = false;
  const row = await rowOf(supabase, tip.id);
  // Its money is moving this minute: Stripe sends the event again, and then the row says where it went.
  if (row?.status === "repaying" || row?.status === "owed") throw new Error(`tip ${tip.id} is mid-way ('${row.status}'); retry the refund`);
  if (row?.status === "reversed") {
    const cents = full ? 0 : await leftToSend(ctx, tip, row, piId);
    if (cents <= 0) await moveRow(supabase, row, { status: "cancelled" }, row.updated_at);
    else if (cents < (row.amount_cents ?? Infinity)) await moveRow(supabase, row, { amount_cents: cents }, row.updated_at);
    waiting = true;
  } else if (row?.status === "cancelled") {
    // Only touched: a win that read Stripe before this refund then misses its pin and starts again.
    const now = await withLateTransfer(ctx, tip, row);
    await moveRow(supabase, now, {});
    waiting = !now.transfer_id || (!!now.reversal_id && (now.amount_cents ?? 0) >= tipCents(tip));
  }
  if (full) {
    // From 'disputed' too, or a win would send a refunded tip.
    const moved = await moveTip(supabase, tip, "paid", "refunded") || await moveTip(supabase, tip, "disputed", "refunded");
    if (!moved && (tip.payment_status === "paid" || tip.payment_status === "disputed")) throw new Error(`tip ${tip.id} moved while it was refunded; retry the refund`);
    if (!moved && row?.status !== "reversed") return;
    // A held delivery tip is out of the delivery-pay queue now. Was it sent? Not known reads as sent: ops is asked to check.
    if (tip.delivery?.held && !row) waiting = !(await heldTipTransfer(ctx, tip).catch(() => "unknown"));
  }
  await postSlackOpsAlert({
    kind: "custom", severity: waiting ? "info" : "warning",
    title: full ? "A tip was refunded" : "Part of a tip was refunded",
    message: waiting
      ? full ? `Tip ${tip.id} was refunded before it was sent to the Helpr. It will not be sent. Nothing to do.`
        : `Part of tip ${tip.id} was refunded while the Helpr did not have it. They are only ever sent what the refund leaves. Nothing to do.`
      : `Tip ${tip.id} was refunded in Stripe. Check that the Helpr's transfer was reversed too (refund with "reverse transfer"), or the platform paid for it.`,
    fields: { tip_id: tip.id, helper_id: tip.helper_id, "Charge ID": charge.id },
    oncePerDayKey: `tip-refunded:${charge.id}:${charge.amount_refunded}`,
  });
}
