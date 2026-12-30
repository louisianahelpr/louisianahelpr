import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { WebhookContext } from "../context.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";

type Ctx = Pick<WebhookContext, "supabase" | "logStep">;

/**
 * Owner 2026-12-30 (question 27): a paid job boost is written down (job_boost_payments, 20261230150343), so Receipts and
 * Spent can show it. Runs after the boost is on the job, from what Stripe says was paid (tax included). One row per
 * Checkout Session: a redelivery changes nothing. A failed write THROWS, so Stripe redelivers and the row lands then;
 * the boost itself is already on, and a redelivery only starts its 24 hours again.
 */
export async function recordBoostPayment(session: Stripe.Checkout.Session, jobId: string, { supabase, logStep }: Ctx): Promise<void> {
  const amountCents = Number(session.amount_total ?? 0);
  if (session.payment_status !== "paid" || !(amountCents > 0)) {
    logStep("Boost page carried no payment; nothing to put on Receipts", { sessionId: session.id, status: session.payment_status, amountCents });
    return;
  }
  const paymentIntentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;
  const payerId = (session.metadata as Record<string, string> | null)?.customer_id ?? null;
  const { error } = await supabase.from("job_boost_payments").upsert(
    { payer_id: payerId, job_id: jobId, amount_cents: amountCents, stripe_session_id: session.id, stripe_payment_intent_id: paymentIntentId },
    { onConflict: "stripe_session_id", ignoreDuplicates: true },
  );
  if (!error) return;
  await postSlackOpsAlert({
    kind: "custom",
    severity: "warning",
    title: "Job boost paid, but it is not on the member's receipts",
    message: "The boost is on the job. Its receipt row (job_boost_payments) could not be written. Stripe will send this again and it is retried then.",
    fields: { session_id: session.id, job_id: jobId, amount_cents: String(amountCents), db_error: error.message },
    oncePerDayKey: `boost-receipt-${session.id}`,
  });
  throw new Error(`job_boost_payments write failed for session ${session.id}: ${error.message}`);
}

/** What came back of a boost, from every live refund on its charge. A failed write THROWS, so Stripe redelivers. */
export async function recordBoostRefund(paymentIntentId: string, refundedCents: number, { supabase, logStep }: Ctx): Promise<void> {
  const { data, error } = await supabase
    .from("job_boost_payments")
    .update({ returned_cents: Math.max(0, refundedCents) })
    .eq("stripe_payment_intent_id", paymentIntentId)
    .select("id");
  if (error) throw new Error(`job_boost_payments refund write failed for ${paymentIntentId}: ${error.message}`);
  // No row: a boost paid before boosts were written down has no receipt to correct.
  if ((data ?? []).length === 0) logStep("Boost refund: no boost payment on record", { pi: paymentIntentId, refundedCents });
}
