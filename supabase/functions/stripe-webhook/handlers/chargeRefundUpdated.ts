// seed-policy: pages for seed/E2E jobs too, on purpose: a refund that failed
// after the ledger booked it is money that did NOT move, whoever owns the job.
import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { WebhookContext } from "../context.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";
import { caughtMessage } from "../../_shared/caughtMessage.ts";
import { insertNotifications } from "../../_shared/insertNotifications.ts";
import { undoVisitTaxForFailedRefund } from "./_visitTaxReversal.ts";
import { DEPARTED_GIFT_REFUND_KIND, giftRefundNeedsTeam } from "../../_shared/departedGiftRefunds.ts";
import { handleDeclutterHandRefundFailed } from "./declutterCheckout.ts";

/**
 * charge.refund.updated (Q1325 (a); owner approved the subscription
 * 2026-10-05). A refund that is 'pending' when charge.refunded arrives is
 * booked in payment_refunds by chargeRefunded.ts (and by the paths that
 * create refunds); if Stripe later moves it to 'failed' or 'canceled', the
 * money never left: it is back on the platform balance, and the ledger (and,
 * for a full refund, the job's 'refunded' state) says otherwise.
 *
 * On a failed / canceled refund this handler:
 *   1. deletes that refund's payment_refunds row (the refund did not happen;
 *      the Spent page, the reconciler and the payout guards read that table).
 *      Zero rows is fine: never booked, or an earlier delivery removed it;
 *   2. reads the job by the refund's PaymentIntent and, when it still reads
 *      'refunded' / 'cancelled' / 'cancelling' while the charge is no longer
 *      fully refunded, pages CRITICAL: the job claims money went back that is
 *      still held (Q1355 (1)), and tells the poster in-app (Q1355 (6)). The job
 *      state is NOT rewritten here: which state it should return to (and
 *      whether to refund again) is a person's call, and every reader treats
 *      'refunded' as closed, so nothing can pay out over it meanwhile;
 *   3. a refund the ledger HAD booked also pages critical "NOT repaid" and
 *      tells the poster; one never booked pages a plain warning.
 * Every other status change (pending -> succeeded, requires_action) is a no-op.
 * Idempotent: the delete and the read are; the page is once a day per refund.
 */
export async function handleChargeRefundUpdated(
  event: Stripe.Event,
  { stripe, supabase, logStep }: WebhookContext,
): Promise<void> {
  const refund = event.data.object as Stripe.Refund;
  logStep("Charge refund updated", { refundId: refund.id, status: refund.status });
  if (refund.status !== "failed" && refund.status !== "canceled") return;

  // Declutter (slice 4): its refunds live in declutter_refunds, not the job
  // ledger. The row Stripe took is reopened (failed, due now) so declutter-money
  // sends a NEW refund under a new key; only the refund the row recorded does
  // that (declutter_refund_reversed). A Declutter charge is not a job: nothing
  // below applies.
  const meta = (refund.metadata ?? {}) as Record<string, string>;
  // Owner 2026-12-30: a deleted account's gift card refund the bank refused after Stripe took it. The team is told, and the
  // card reads paid again (finish_departed_gift_refund). A second delivery answers 'already'.
  if (meta.kind === DEPARTED_GIFT_REFUND_KIND && meta.departed_gift_refund_id) {
    await giftRefundNeedsTeam(supabase, {
      id: meta.departed_gift_refund_id, gift_card_id: meta.gift_card_id ?? null, amount_cents: Number(refund.amount ?? 0),
      payment_intent_id: typeof refund.payment_intent === "string" ? refund.payment_intent : refund.payment_intent?.id ?? null,
    }, `${refund.status}: ${refund.failure_reason ?? "no reason given"}`, event.livemode === false, refund.id);
    return;
  }
  // Shops (M3, 20261019071055): its refunds live in shop_refunds. The row that
  // recorded this refund is reopened (failed, due now) so declutter-money sends
  // a new one under a new key (shop_refund_reversed); a Shops charge is not a
  // job, so nothing below applies.
  // Helpr delivery (20261106194913): a Shops delivery-only refund (shop_delivery_refunds) reversed no tax when it was
  // made (chargeRefunded's taxRefunds), so there is no reversal to undo; its row reopens (failed, due now, a new key)
  // as Declutter's delivery refund does (shop_delivery_refund_reversed).
  if (meta.kind === "shop_refund" && meta.shop_delivery_refund_id) {
    const { data: reopened, error: sdErr } = await supabase.rpc("shop_delivery_refund_reversed", {
      p_id: meta.shop_delivery_refund_id,
      p_stripe_refund_id: refund.id,
      p_why: `${refund.status}: ${refund.failure_reason ?? "no reason given"}`,
    });
    if (sdErr) throw new Error(`shop_delivery_refund_reversed failed for ${refund.status} refund ${refund.id}: ${sdErr.message}`);
    const lastTry = reopened === "gave_up";
    await postSlackOpsAlert({
      kind: "stripe_webhook_error",
      severity: reopened === "reopened" || lastTry ? "critical" : "warning",
      oncePerDayKey: `shop-delivery-refund-reversed-${refund.id}`,
      title: lastTry ? "Shops delivery refund failed after Stripe took it: GAVE UP, refund it by hand"
        : reopened === "reopened" ? "Shops delivery refund failed after Stripe took it: retrying" : "Shops delivery refund failed (row not reopened)",
      message: `Stripe moved delivery refund ${refund.id} ($${(Number(refund.amount ?? 0) / 100).toFixed(2)}) to ${refund.status} (${refund.failure_reason ?? "no reason given"}). ${lastTry ? "The buyer has NOT been repaid and that was the last try. Refund it by hand." : reopened === "reopened" ? "The buyer has NOT been repaid; declutter-money sends a new refund within 10 minutes." : "The row did not record this refund: nothing changed."}`,
      fields: { "Delivery refund row": meta.shop_delivery_refund_id, Order: meta.order_id ?? "?" },
    });
    return;
  }
  // SHO-301 (20261222200304): part of the price (shop_refund_parts). Its tax share stands no more, then the row reopens.
  if (meta.kind === "shop_refund" && meta.shop_refund_part_id) {
    await undoVisitTaxForFailedRefund({
      stripe, piId: typeof refund.payment_intent === "string" ? refund.payment_intent : refund.payment_intent?.id ?? null,
      chargeId: typeof refund.charge === "string" ? refund.charge : refund.charge?.id ?? null,
      refundId: refund.id, refundStatus: String(refund.status), amountCents: Number(refund.amount ?? 0), logStep,
    });
    const { data: reopened, error: spErr } = await supabase.rpc("shop_refund_part_reversed", {
      p_id: meta.shop_refund_part_id,
      p_stripe_refund_id: refund.id,
      p_why: `${refund.status}: ${refund.failure_reason ?? "no reason given"}`,
    });
    if (spErr) throw new Error(`shop_refund_part_reversed failed for ${refund.status} refund ${refund.id}: ${spErr.message}`);
    const lastTry = reopened === "gave_up";
    await postSlackOpsAlert({
      kind: "stripe_webhook_error",
      severity: reopened === "reopened" || lastTry ? "critical" : "warning",
      oncePerDayKey: `shop-part-refund-reversed-${refund.id}`,
      title: lastTry ? "Shops part refund failed after Stripe took it: GAVE UP, refund it by hand"
        : reopened === "reopened" ? "Shops part refund failed after Stripe took it: retrying" : "Shops part refund failed (row not reopened)",
      message: `Stripe moved part refund ${refund.id} ($${(Number(refund.amount ?? 0) / 100).toFixed(2)}) to ${refund.status} (${refund.failure_reason ?? "no reason given"}). ${lastTry ? "The buyer has NOT been repaid and that was the last try. Refund it by hand." : reopened === "reopened" ? "The buyer has NOT been repaid; declutter-money sends a new refund within 10 minutes." : "The row did not record this refund: nothing changed."}`,
      fields: { "Part refund row": meta.shop_refund_part_id, Order: meta.order_id ?? "?" },
    });
    return;
  }
  if (meta.kind === "shop_refund" && meta.shop_refund_id) {
    // H6: the share of the order's pickup-address tax this refund reversed (charge.refunded) stands no more: the
    // money stayed. Undone before the row reopens (a re-sent refund then reverses its own share). Never throws.
    await undoVisitTaxForFailedRefund({
      stripe, piId: typeof refund.payment_intent === "string" ? refund.payment_intent : refund.payment_intent?.id ?? null,
      chargeId: typeof refund.charge === "string" ? refund.charge : refund.charge?.id ?? null,
      refundId: refund.id, refundStatus: String(refund.status), amountCents: Number(refund.amount ?? 0), logStep,
    });
    // SHO-294 (12-03): the row reopens for ONE fresh run of tries; a second failure, or a card Stripe says can never
    // take a refund, holds it for a person (held_for_review) and tells the buyer (shop_refund_reopen_or_hold).
    const { data: outcome, error: sErr } = await supabase.rpc("shop_refund_reopen_or_hold", {
      p_refund_id: meta.shop_refund_id, p_stripe_refund_id: refund.id,
      p_why: `${refund.status}: ${refund.failure_reason ?? "no reason given"}`,
    });
    if (sErr) throw new Error(`shop_refund_reopen_or_hold failed for ${refund.status} refund ${refund.id}: ${sErr.message}`);
    const held = outcome === "held";
    await postSlackOpsAlert({
      kind: "stripe_webhook_error", severity: held ? "critical" : "warning", oncePerDayKey: `shop-refund-reversed-${refund.id}`,
      title: held ? `Shops refund ${refund.status} again: HELD, refund it another way` : `Shops refund ${refund.status}`,
      message: held
        ? `Stripe moved Shops refund ${refund.id} ($${(Number(refund.amount ?? 0) / 100).toFixed(2)}) to ${refund.status} (${refund.failure_reason ?? "no reason given"}). The buyer has NOT been repaid and no more tries are sent: the row is Held for review. Settle it by hand from the admin held list; the buyer was told.`
        : outcome === "reopened"
        ? "Stripe failed a Shops refund after it was recorded; the row is reopened and declutter-money sends a new one."
        : "Stripe failed a Shops refund that no row recorded as sent; check the order.",
      fields: { Refund: refund.id, ShopRefund: meta.shop_refund_id, Order: meta.order_id ?? "?" },
    });
    return;
  }
  if (meta.kind === "declutter_refund" && meta.raise_id) {
    // Q1929: a delivery-pay raise refunded on its own charge (declutter_delivery_raises); the same rule.
    const { data: reopened, error: rErr } = await supabase.rpc("declutter_delivery_raise_refund_reversed", {
      p_raise_id: meta.raise_id,
      p_stripe_refund_id: refund.id,
      p_why: `${refund.status}: ${refund.failure_reason ?? "no reason given"}`,
    });
    if (rErr) throw new Error(`declutter_delivery_raise_refund_reversed failed for ${refund.status} refund ${refund.id}: ${rErr.message}`);
    const lastTry = reopened === "gave_up";
    await postSlackOpsAlert({
      kind: "stripe_webhook_error",
      severity: reopened === "reopened" || lastTry ? "critical" : "warning",
      title: lastTry ? "Declutter delivery-raise refund failed after Stripe took it: GAVE UP, refund it by hand"
        : reopened === "reopened" ? "Declutter delivery-raise refund failed after Stripe took it: retrying" : "Declutter delivery-raise refund failed (row not reopened)",
      message: `Stripe moved delivery-raise refund ${refund.id} ($${(Number(refund.amount ?? 0) / 100).toFixed(2)}) to ${refund.status} (${refund.failure_reason ?? "no reason given"}). ${lastTry ? "The buyer has NOT been repaid and that was the last try. Refund it by hand." : reopened === "reopened" ? "The buyer has NOT been repaid; declutter-money sends a new refund within 10 minutes." : "The row did not record this refund: nothing changed."}`,
      fields: { "Raise row": meta.raise_id, "Order": meta.order_id || "none" },
    });
    return;
  }
  if (meta.kind === "declutter_refund" && meta.delivery_refund_id) {
    // Slice 5: a delivery fee refunded on its own (row 40) lives in
    // declutter_delivery_refunds; the same rule, its own row.
    const { data: reopened, error: dErr } = await supabase.rpc("declutter_delivery_refund_reversed", {
      p_id: meta.delivery_refund_id,
      p_stripe_refund_id: refund.id,
      p_why: `${refund.status}: ${refund.failure_reason ?? "no reason given"}`,
    });
    if (dErr) throw new Error(`declutter_delivery_refund_reversed failed for ${refund.status} refund ${refund.id}: ${dErr.message}`);
    const lastTry = reopened === "gave_up";
    await postSlackOpsAlert({
      kind: "stripe_webhook_error",
      severity: reopened === "reopened" || lastTry ? "critical" : "warning",
      title: lastTry ? "Declutter delivery-fee refund failed after Stripe took it: GAVE UP, refund it by hand"
        : reopened === "reopened" ? "Declutter delivery-fee refund failed after Stripe took it: retrying" : "Declutter delivery-fee refund failed (row not reopened)",
      message: `Stripe moved delivery-fee refund ${refund.id} ($${(Number(refund.amount ?? 0) / 100).toFixed(2)}) to ${refund.status} (${refund.failure_reason ?? "no reason given"}). ${lastTry ? "The buyer has NOT been repaid and that was the last try. Refund it by hand." : reopened === "reopened" ? "The buyer has NOT been repaid; declutter-money sends a new refund within 10 minutes." : "The row did not record this refund: nothing changed."}`,
      fields: { "Delivery refund row": meta.delivery_refund_id, "Order": meta.order_id || "none" },
    });
    return;
  }
  if (meta.kind === "declutter_refund" && meta.setup_fee_order_id) {
    // Q2352: the one-time setup fee sent back on its own (settleSetupFee) failed after Stripe took it. The order
    // owes it again (refund_due, no longer a known refund) and a person sends it: nothing retries it on its own.
    const { data: reopened, error: sErr } = await supabase.rpc("declutter_setup_fee_refund_reversed", {
      p_order_id: meta.setup_fee_order_id,
      p_stripe_refund_id: refund.id,
    });
    if (sErr) throw new Error(`declutter_setup_fee_refund_reversed failed for ${refund.status} refund ${refund.id}: ${sErr.message}`);
    await postSlackOpsAlert({
      kind: "stripe_webhook_error",
      severity: reopened === "reopened" ? "critical" : "warning",
      title: reopened === "reopened" ? "Declutter setup fee refund failed after Stripe took it: refund it by hand" : "Declutter setup fee refund failed (order not reopened)",
      message: `Stripe moved setup-fee refund ${refund.id} ($${(Number(refund.amount ?? 0) / 100).toFixed(2)}) to ${refund.status} (${refund.failure_reason ?? "no reason given"}). ${reopened === "reopened" ? "The buyer had already paid the fee elsewhere and has NOT been repaid: refund exactly this amount by hand in the Stripe Dashboard; the webhook records a hand refund of exactly the fee on the order, so the seller is still paid." : "The order did not record this refund: nothing changed."}`,
      fields: { Order: meta.setup_fee_order_id },
    });
    return;
  }
  if (meta.kind === "declutter_refund") {
    if (!meta.refund_id) throw new Error(`Declutter refund ${refund.id} turned ${refund.status} without its refund_id`);
    const { data: reopened, error: dErr } = await supabase.rpc("declutter_refund_reversed", {
      p_refund_id: meta.refund_id,
      p_stripe_refund_id: refund.id,
      p_why: `${refund.status}: ${refund.failure_reason ?? "no reason given"}`,
    });
    if (dErr) throw new Error(`declutter_refund_reversed failed for ${refund.status} refund ${refund.id}: ${dErr.message}`);
    // 'gave_up': the reversal was the row's 12th try, so declutter-money will NOT send another
    // (lh-money-escrow re-review should-fix 1): a person refunds it by hand.
    const gaveUp = reopened === "gave_up";
    const notRepaid = reopened === "reopened" || gaveUp;
    await postSlackOpsAlert({
      kind: "stripe_webhook_error",
      severity: notRepaid ? "critical" : "warning",
      title: gaveUp ? "Declutter refund failed after Stripe took it: GAVE UP, refund it by hand"
        : reopened === "reopened" ? "Declutter refund failed after Stripe took it: retrying" : "Declutter refund failed (row not reopened)",
      message: `Stripe moved Declutter refund ${refund.id} ($${(Number(refund.amount ?? 0) / 100).toFixed(2)}) to ${refund.status} (${refund.failure_reason ?? "no reason given"}). ${gaveUp ? "The buyer has NOT been repaid and that was the refund row's last try: no new refund will be sent. Refund it by hand." : reopened === "reopened" ? "The buyer has NOT been repaid; declutter-money sends a new refund within 10 minutes." : "The refund row did not record this refund (an older attempt, or already reopened): nothing changed."}`,
      fields: { "Refund row": meta.refund_id, "Order": meta.order_id || "none" },
    });
    return;
  }

  // A Declutter refund made by hand in the Dashboard carries no kind: if we recorded it, its row reopens.
  if (await handleDeclutterHandRefundFailed(refund, { supabase })) return;

  // A Shops refund made by hand that we recorded (shop_hand_refunds): it stops counting, the order stays
  // closed and its payout held, and a person is paged (the buyer is NOT repaid). Not deployed yet
  // (PGRST202) or not a Shops hand refund: the jobs path below runs as before.
  {
    const { data: shopHand, error: shErr } = await supabase.rpc("shop_hand_refund_failed", { p_stripe_refund_id: refund.id });
    if (shErr && (shErr as { code?: string }).code !== "PGRST202") {
      throw new Error(`shop_hand_refund_failed failed for ${refund.id}: ${shErr.message}`);
    }
    if (!shErr && (shopHand === "marked_failed" || shopHand === "reopened_held" || shopHand === "already")) {
      // H6: a failed hand refund's tax reversal is undone too (the same rule as the app's own Shops refunds).
      await undoVisitTaxForFailedRefund({
        stripe, piId: typeof refund.payment_intent === "string" ? refund.payment_intent : refund.payment_intent?.id ?? null,
        chargeId: typeof refund.charge === "string" ? refund.charge : refund.charge?.id ?? null,
        refundId: refund.id, refundStatus: String(refund.status), amountCents: Number(refund.amount ?? 0), logStep,
      });
      if (shopHand === "marked_failed" || shopHand === "reopened_held") {
        await postSlackOpsAlert({
          kind: "money_at_risk", severity: "critical", oncePerDayKey: `shop-hand-refund-failed-${refund.id}`,
          title: "Shops refund made by hand FAILED",
          // Rule A of the v2 review: nothing sends on its own; the order stays held. A refund row an admin had
          // settled with this refund is held for review again (/code-review of shops-m3 run 3 #2b).
          message: `Stripe moved hand refund ${refund.id} to ${refund.status} (${refund.failure_reason ?? "no reason given"}). The buyer has NOT been repaid. `
            + (shopHand === "reopened_held"
              ? "The app refund an admin had settled with it is held for review again (nothing goes out on its own): decide it in admin > Payouts held for review."
              : "The order stays held (no refund or payout goes out on its own): refund it again by hand and record it in admin > Shops orders, or release the held refund in admin > Payouts held for review."),
          fields: { Refund: refund.id, Outcome: String(shopHand) },
        });
      }
      return;
    }
  }

  const { data: removed, error: delErr } = await supabase
    .from("payment_refunds")
    .delete()
    .eq("stripe_refund_id", refund.id)
    .select("id, job_id");
  if (delErr) {
    // Nothing changed yet: fail so Stripe redelivers.
    throw new Error(`payment_refunds delete failed for ${refund.status} refund ${refund.id}: ${delErr.message}`);
  }

  const piId = typeof refund.payment_intent === "string" ? refund.payment_intent : refund.payment_intent?.id ?? null;
  const chargeId = typeof refund.charge === "string" ? refund.charge : refund.charge?.id ?? null;
  // Q1730 / Q1782 (2): a recurring visit's sales tax reversed for this refund
  // must not stand once the refund failed: its own reversal is undone (or ops
  // is paged when none is recorded). Never throws.
  await undoVisitTaxForFailedRefund({
    stripe, piId, chargeId, refundId: refund.id, refundStatus: String(refund.status), amountCents: Number(refund.amount ?? 0), logStep,
  });
  type JobRow = { id: string; status?: string | null; payment_status?: string | null; customer_id?: string | null; title?: string | null };
  let job: JobRow | null = null;
  if (piId) {
    // jobs.stripe_payment_intent_id is unique (20261007035201, Q1355 (4)), so
    // maybeSingle cannot error on a second match.
    const { data, error } = await supabase
      .from("jobs").select("id, status, payment_status, customer_id, title").eq("stripe_payment_intent_id", piId).maybeSingle();
    if (error) throw new Error(`Job lookup failed for ${refund.status} refund ${refund.id}: ${error.message}`);
    job = (data as JobRow | null) ?? null;
  }

  // Q809 (2): a recurring visit payment settled 'refunded' on this refund was
  // NOT repaid. Paged for a person, and the payer told; never put back to
  // 'paid' automatically (lh-money-escrow review: a 'paid' row inside the
  // due window is funding the main loop would book a visit on).
  let visitNotRepaid: { id: string; payer_id: string | null; visit_date: string | null } | null = null;
  if (piId) {
    const { data: vp, error: vpErr } = await supabase
      .from("recurring_visit_payments")
      .select("id, payer_id, visit_date")
      .eq("stripe_payment_intent_id", piId)
      .eq("status", "refunded")
      .limit(1);
    if (vpErr) throw new Error(`recurring_visit_payments read failed for ${refund.status} refund ${refund.id}: ${vpErr.message}`);
    visitNotRepaid = ((vp ?? []) as Array<{ id: string; payer_id: string | null; visit_date: string | null }>)[0] ?? null;
  }

  // Q1355 (1): cancel_escrow closes a job 'cancelled' and a refund in flight
  // holds it 'cancelling', not only 'refunded': in all three the poster was
  // told their money went back.
  const settledAsRefunded = ["refunded", "cancelled", "cancelling"].includes(String(job?.payment_status ?? ""));
  // Is the charge still fully refunded once this refund dropped out?
  let stillFull: boolean | null = null;
  if (settledAsRefunded && chargeId) {
    try {
      const charge = await stripe.charges.retrieve(chargeId);
      // Against what was captured: a hold captured without its $2 setup fee keeps the authorized amount in charge.amount.
      const captured = Number(charge.amount_captured ?? 0);
      stillFull = Number(charge.amount_refunded ?? 0) >= (captured > 0 ? captured : Number(charge.amount ?? 0));
    } catch (e) {
      throw new Error(`Could not read charge ${chargeId} after refund ${refund.id} turned ${refund.status}: ${caughtMessage(e)}`);
    }
  }

  const removedNow = (removed ?? []).length > 0;
  const amount = `$${(Number(refund.amount ?? 0) / 100).toFixed(2)}`;
  const fields: Record<string, string> = {
    "Refund ID": refund.id,
    "Status": String(refund.status),
    "Failure reason": String(refund.failure_reason ?? "—"),
    "Amount": amount,
    "Payment Intent": piId ?? "—",
    "Job ID": job?.id ?? "—",
    "Job state": job ? `${job.status ?? "?"}/${job.payment_status ?? "?"}` : "—",
    // Q1355 (5): on a redelivery the first delivery already removed it.
    "Ledger row": removedNow ? "removed now" : "not present (never booked, or removed by an earlier delivery)",
    "Recurring visit payment": visitNotRepaid ? `${visitNotRepaid.id} (visit ${visitNotRepaid.visit_date ?? "?"}) reads 'refunded' but was NOT repaid: refund it by hand` : "—",
  };
  const why = refund.failure_reason ?? "no reason given";
  // Q1355 (1): NOT repaid whenever the books or the job said it was.
  const notRepaid = (settledAsRefunded && stillFull === false) || removedNow || !!visitNotRepaid;

  // Q1355 (6): the poster was told "refunded"; correct it in-app, once per
  // refund (this event is delivered once per status change).
  const payerToTell = job?.customer_id ?? visitNotRepaid?.payer_id ?? null;
  if (notRepaid && payerToTell) {
    await insertNotifications(supabase, {
      user_id: payerToTell,
      ...(job ? { job_id: job.id } : {}),
      title: "A refund didn't go through",
      message: `The ${amount} refund for "${job?.title ?? (visitNotRepaid?.visit_date ? `your visit on ${visitNotRepaid.visit_date}` : "your job")}" was not completed by the bank, so the money has not reached you yet. Our team has been alerted and will send it to you again; you don't need to do anything.`,
      type: "payment",
      link: "/profile?tab=earnings&view=spent",
    });
  }

  if (settledAsRefunded && stillFull === false) {
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "critical",
      title: "Refund FAILED after the job was marked refunded",
      message: `Refund ${refund.id} (${amount}) turned '${refund.status}' (${why}): the money is back on the platform balance, but job ${job!.id} still reads payment_status '${job!.payment_status}'. The card holder has NOT been repaid. Refund again (another method if the card is gone) or set the job's payment state by hand; nothing pays out over it meanwhile.`,
      fields,
      oncePerDayKey: `refund-failed:${refund.id}`,
    });
    return;
  }
  if (notRepaid) {
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "critical",
      title: "A booked refund FAILED: the card holder was NOT repaid",
      message: `Refund ${refund.id} (${amount}) turned '${refund.status}' (${why}). The books had recorded it as money returned${removedNow ? " (its payment_refunds row is now removed)" : ""}${visitNotRepaid ? ` (recurring visit payment ${visitNotRepaid.id} still reads 'refunded')` : ""}; the money is back on the platform balance. The card holder has NOT been repaid: refund them by hand from the Stripe Dashboard. Nothing re-sends it automatically.`,
      fields,
      oncePerDayKey: `refund-failed:${refund.id}`,
    });
    return;
  }
  // Never booked and no job closed on it: nobody was told it went back.
  await postSlackOpsAlert({
    kind: "custom",
    severity: "warning",
    title: "A refund failed (it had not been booked)",
    message: `Refund ${refund.id} (${amount}) turned '${refund.status}' (${why}). No ledger row recorded it and no job was closed on it; the money is back on the platform balance. Refund again if it is still owed.`,
    fields,
    oncePerDayKey: `refund-failed:${refund.id}`,
  });
}
