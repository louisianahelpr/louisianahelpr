// Owner 2026-12-30 (question 1, SET-01): gift card money a deleted account still held goes back to whoever bought the card.
//
// purge_user_data queues each unspent card (public.departed_gift_refunds, 20261230155755). void-cancelled-payments, hourly,
// asks for the next ones here: claim_departed_gift_refunds closes each card and answers its unspent amount and the payment
// that bought it, then this refunds that much of that payment.
//
// ONCE: the claim is a row lock and a status, the Stripe key is fixed per row, and before every create Stripe's own list is
// read for a refund carrying this row's id, so a run that died after Stripe answered is finished and never repeated.
// NEVER GUESSED: a "no" from Stripe (too old, disputed, already refunded) goes to the team, once. An answer that is not a
// "no" (a timeout, a rate limit, a bad key) leaves the row claimed and the next run asks again.
// THE BUYER IS TOLD, once, like everyone else who gets money back (refundNotice.ts): the amount, and that it was left on a
// gift card they bought. Never whose card, or that anyone left.
import type Stripe from "https://esm.sh/stripe@18.5.0";
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { isDefinitiveStripeRefusal } from "../_shared/stripeRefusal.ts";
import { refundNoticeProblem, sendRefundNotice } from "../_shared/refundNotice.ts";
import { sessionIdMode, type StripeMode } from "../_shared/stripeMode.ts";

export const DEPARTED_GIFT_REFUND_KIND = "departed_gift_refund";
/** Tries with no clear answer before the team hears about it. It keeps trying after that. */
const TELL_AFTER_TRIES = 5;

// deno-lint-ignore no-explicit-any
type Db = any;
type Claimed = {
  id: string; gift_card_id: string; amount_cents: number; payment_intent_id: string | null; checkout_session_id: string | null; buyer_id: string | null; tries: number;
};
type StripeRefunds = Pick<Stripe, "refunds">;

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const alive = (r: { status?: string | null }) => r.status !== "failed" && r.status !== "canceled";

/** Every refund on this payment that carries this row's id. Throws on a failed or endless list: unknown is never "none". */
async function ourRefunds(stripe: StripeRefunds, paymentIntentId: string, rowId: string): Promise<Stripe.Refund[]> {
  const mine: Stripe.Refund[] = [];
  let after: string | undefined;
  for (let page = 0; page < 20; page++) {
    const list = await stripe.refunds.list({ payment_intent: paymentIntentId, limit: 100, ...(after ? { starting_after: after } : {}) });
    const rows = (list?.data ?? []) as Stripe.Refund[];
    mine.push(...rows.filter((r) => (r?.metadata as Record<string, string> | null)?.departed_gift_refund_id === rowId));
    if (!list?.has_more || rows.length === 0) return mine;
    after = rows[rows.length - 1].id;
  }
  throw new Error("more than 2,000 refunds listed; refusing to read a partial list");
}

/** The team is told before the row is closed, so a failed write is told again (once a day), never lost. */
export async function giftRefundNeedsTeam(
  db: Db,
  row: { id: string; gift_card_id?: string | null; amount_cents: number; payment_intent_id: string | null },
  why: string,
  seed: boolean,
  stripeRefundId: string | null = null,
): Promise<string> {
  await postSlackOpsAlert({
    kind: "money_at_risk",
    severity: "critical",
    title: "A deleted account's gift card money could not go back to its buyer",
    message: `${dollars(row.amount_cents)} was left on a gift card when its owner deleted their account. The bank would not take the refund: ${why}. The money is still in our balance and the card is closed. Pay the buyer back another way.`,
    fields: { "Payment Intent": row.payment_intent_id ?? "none on the card", "Gift card id": row.gift_card_id ?? "?", "Refund row": row.id },
    oncePerDayKey: `departed-gift-refund:${row.id}`,
    seed,
  });
  const { data, error } = await db.rpc("finish_departed_gift_refund", {
    p_id: row.id, p_outcome: "needs_team", p_stripe_refund_id: stripeRefundId, p_note: why.slice(0, 500),
  });
  if (error) throw new Error(`finish_departed_gift_refund(needs_team) failed for ${row.id}: ${error.message}`);
  return String(data);
}

async function refundOne(db: Db, clientFor: (mode: StripeMode) => StripeRefunds, row: Claimed): Promise<"sent" | "needs_team"> {
  const mode = sessionIdMode(row.checkout_session_id);
  if (!row.payment_intent_id || !mode) {
    await giftRefundNeedsTeam(db, row, "the card names no payment to refund", mode === "test");
    return "needs_team";
  }
  const stripe = clientFor(mode);
  const before = await ourRefunds(stripe, row.payment_intent_id, row.id);
  let refund = before.find(alive) ?? before[0];
  if (!refund) {
    try {
      refund = await stripe.refunds.create({
        payment_intent: row.payment_intent_id,
        amount: row.amount_cents,
        reason: "requested_by_customer",
        metadata: { kind: DEPARTED_GIFT_REFUND_KIND, departed_gift_refund_id: row.id, gift_card_id: row.gift_card_id },
      }, { idempotencyKey: `departed-gift-refund-${row.id}` });
    } catch (e) {
      const status = (e as { statusCode?: unknown } | null)?.statusCode;
      // 401 and 403 are about our key, not about this card: the next run asks again.
      if (!isDefinitiveStripeRefusal(e) || status === 401 || status === 403) throw e;
      await giftRefundNeedsTeam(db, row, caughtMessage(e), mode === "test");
      return "needs_team";
    }
  }
  if (!alive(refund)) {
    await giftRefundNeedsTeam(db, row, `${refund.status}: ${refund.failure_reason ?? "no reason given"}`, mode === "test", refund.id);
    return "needs_team";
  }
  if (row.buyer_id) {
    const told = await sendRefundNotice(db, {
      key: `refund:${refund.id}`, kind: "refund", paymentIntentId: row.payment_intent_id, amountCents: row.amount_cents,
      recipientId: row.buyer_id, jobByPayment: false, link: "/profile?tab=gift_card", testMode: mode === "test",
      extra: "It was left unused on a gift card you bought.",
    });
    // Not written at all: the row stays claimed, and the next run finds this same refund and tells them then.
    if (told.status === "failed") throw new Error(`refund ${refund.id} was made; the buyer's notice failed: ${told.error ?? "unknown"}`);
    const problem = refundNoticeProblem(told);
    if (problem) console.error(`[departedGiftRefunds] ${row.id}: ${problem}`);
  }
  const { error } = await db.rpc("finish_departed_gift_refund", { p_id: row.id, p_outcome: "sent", p_stripe_refund_id: refund.id, p_note: null });
  // The money went. The row stays claimed and the next run finds this refund on Stripe's list and closes it.
  if (error) throw new Error(`refund ${refund.id} was made but not recorded: ${error.message}`);
  return "sent";
}

export async function sendDepartedGiftRefunds(
  db: Db,
  clientFor: (mode: StripeMode) => StripeRefunds,
): Promise<{ sent: number; needsTeam: number; problems: string[] }> {
  const out = { sent: 0, needsTeam: 0, problems: [] as string[] };
  const { data, error } = await db.rpc("claim_departed_gift_refunds", { p_limit: 20 });
  if (error) {
    // The function can deploy a moment before its migration: nothing is queued yet then.
    if (error.code !== "PGRST202") out.problems.push(`claim: ${error.message}`);
    return out;
  }
  for (const row of (Array.isArray(data) ? data : []) as Claimed[]) {
    try {
      const outcome = await refundOne(db, clientFor, row);
      if (outcome === "sent") out.sent++;
      else out.needsTeam++;
    } catch (e) {
      // Not a "no": the row stays claimed, the run reports it (a defect of void-cancelled-payments) and the next one asks again.
      console.error(`[departedGiftRefunds] ${row.id}:`, caughtMessage(e));
      out.problems.push(`${row.id}: ${caughtMessage(e)}`);
      if (row.tries >= TELL_AFTER_TRIES) {
        await postSlackOpsAlert({
          kind: "money_at_risk",
          severity: "critical",
          title: "A deleted account's gift card refund has no answer yet",
          message: `${dollars(row.amount_cents)} from a deleted account's gift card is not settled after ${row.tries} tries: ${caughtMessage(e).slice(0, 200)}. It keeps trying every hour.`,
          fields: { "Payment Intent": row.payment_intent_id ?? "none", "Refund row": row.id },
          oncePerDayKey: `departed-gift-refund-wait:${row.id}`,
          seed: sessionIdMode(row.checkout_session_id) === "test",
        });
      }
    }
  }
  return out;
}
