import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
// The shared listing (Q1142): supabase/functions is outside src/, so it passes
// through to the real readdirSync.
import { readdirSync } from "./helpers/trackedFiles";

/**
 * Q1878: NOTHING CANCELS A JOB'S PAYMENTINTENT BEHIND THE POSTER'S BACK.
 *
 * stripe-webhook has no payment_intent.canceled handler. That is safe only
 * while a job's PaymentIntent reaches `canceled` in exactly two ways:
 *   - create-payment, re-minting a checkout whose 3D Secure challenge was
 *     abandoned: the poster is in the app, tapping "Finish paying", and gets
 *     the new checkout;
 *   - void-cancelled-payments, releasing the hold of a job that is already
 *     cancelled (it tells the poster, Q1714).
 * Stripe's own ACH failures (debit returned, microdeposit timeout or too many
 * attempts) move the PaymentIntent to requires_payment_method and send
 * payment_intent.payment_failed, which paymentIntentPaymentFailed handles
 * (Stripe docs, ACH Direct Debit "PaymentIntent events" and microdeposit
 * error table, read 2026-10-17). A PaymentIntent canceled by a person in the
 * Stripe Dashboard is the remaining case and is not app behaviour.
 *
 * So every `paymentIntents.cancel(` call under supabase/functions (comments
 * blanked) must be one of the sites below, exactly. A new one fails here: give
 * it a reason, or add the payment_intent.canceled handler Q1878 described.
 *
 * @mutate supabase/functions/_shared/shopHolds.ts |       await stripe.paymentIntents.cancel(piId, {}, { idempotencyKey: `shop-release-${row.order_id}` }); |       await stripe.paymentIntents.cancel(piId, {}, { idempotencyKey: `shop-release-${row.order_id}` }); await stripe.paymentIntents.cancel(piId);
 * @mutate supabase/functions/create-payment/index.ts |               await stripe.paymentIntents.cancel(priorPi.id); |               await stripe.paymentIntents.cancel(priorPi.id); await stripe.paymentIntents.cancel(priorPi.id);
 */

const FN_ROOT = resolve(__dirname, "../../supabase/functions");

// @two-way src/test/paymentIntentCancelSites.test.ts:no longer cancels a PaymentIntent; drop it
const KNOWN_CANCEL_SITES: Record<string, { count: number; reason: string }> = {
  "create-payment/index.ts": { count: 1, reason: "abandoned 3D Secure challenge, cancelled while the poster re-mints the checkout in the app" },
  "void-cancelled-payments/index.ts": { count: 1, reason: "releases the uncaptured hold of a job that is already cancelled, and tells the poster" },
  "stripe-webhook/handlers/paymentIntentPaymentFailed.ts": { count: 1, reason: "cancelDeadBankPayment (lane-b-money-1): cancels a PaymentIntent only when Stripe's LIVE state is requires_payment_method AND its Checkout Session is complete, i.e. a bank debit that already failed and can never be paid again; no money was taken or held, and every path that calls it has already told the poster the payment failed (this handler's failed-payment notice)" },
  // Q2399 card hold at post (20261027185146): each cancels an AUTHORIZATION that was never charged.
  "_shared/cardHold.ts": { count: 2, reason: "failHold drops a hold that failed or needs the poster and tells them to pay again (notifyPosterOnce failed / needs_action); releaseCardHold cancels the hold of a job that closed with nobody hired and tells the poster \"Your card was not charged\" (notifyPosterOnce released; a missed notice is retried by card-hold-sweep)" },
  "card-hold-sweep/index.ts": { count: 3, reason: "cancels authorizations that are not the job's money and were never charged: a hold superseded because the poster paid another way, the old authorization a renewal replaced, and one Stripe placed that no row recorded; the poster is not told because nothing about their payment changed (the job's money is the other payment or the new hold)" },
  "stripe-webhook/handlers/cardHoldCheckout.ts": { count: 2, reason: "cancels a duplicate hold-mode authorization when the job already holds another; and swapReconfirmedHold's release, when the poster confirms the card again: it cancels the new authorization if the hold had already moved on (hired, released or closed), else the old one the new one replaced. Neither was ever charged and nothing about the poster's payment changed, so nothing to tell" },
  // Shipping S6 (testers only; test-mode Stripe until the owner turns shipping on): each releases a Declutter ship
  // order's card HOLD that was never captured.
  "_shared/shipLabelRun.ts": { count: 1, reason: "the label worker's release (shipLabelWorker releaseHold): a label that cannot be bought releases the buyer's uncaptured hold (only when Stripe's live state is requires_capture), then declutter_ship_hold_released closes the order and tells both sides (\"Order cancelled: no charge\")" },
  "stripe-webhook/handlers/declutterCheckout.ts": { count: 1, reason: "a ship-order hold the order does not take (closed, wrong amount, a second page) is released at no cost and ops are alerted; nothing was charged and the buyer's order state is what declutter_mark_order_paid already answered" },
  "_shared/shopHolds.ts": { count: 1, reason: "Shops M1 (20261018164442): releases the uncaptured card hold of a Shops order that already ended unpaid (declined, not answered in 24 h, day full, amounts off, withdrawn or superseded by the buyer); the SQL that closed the order told the buyer \"the hold on your card is released\" (or the buyer did it themselves); the one silent case is shop_mark_order_held's order_missing (a paid page with no order row), where there is no order to report on" },
};

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...tsFiles(p));
    else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}

describe("Q1878: every PaymentIntent cancel site is known", () => {
  const counts = new Map<string, number>();
  for (const file of tsFiles(FN_ROOT)) {
    const code = blankComments(readFileSync(file, "utf8"));
    const n = [...code.matchAll(/\.paymentIntents\.cancel\s*\(/g)].length;
    if (n > 0) counts.set(file.slice(FN_ROOT.length + 1), n);
  }

  it("the scan sees the edge functions", () => {
    expect(existsSync(join(FN_ROOT, "stripe-webhook/index.ts"))).toBe(true);
    expect(counts.size).toBeGreaterThan(0);
  });

  it("each cancel call is one of the known sites, and each known site still cancels exactly as listed", () => {
    const wrong: string[] = [];
    for (const [file, n] of counts) {
      const known = KNOWN_CANCEL_SITES[file];
      if (!known) wrong.push(`${file}: ${n} new paymentIntents.cancel call(s); say why the poster is told, or handle payment_intent.canceled (Q1878)`);
      else if (known.count !== n) wrong.push(`${file}: ${n} cancel call(s), listed ${known.count}`);
    }
    for (const file of Object.keys(KNOWN_CANCEL_SITES)) {
      if (!counts.has(file)) wrong.push(`${file}: no longer cancels a PaymentIntent; drop it`);
    }
    expect(wrong).toEqual([]);
  });

  it("the webhook still has no payment_intent.canceled handler (add one, then drop this check)", () => {
    const hook = blankComments(readFileSync(join(FN_ROOT, "stripe-webhook/index.ts"), "utf8"));
    expect(hook).toContain('"payment_intent.payment_failed"');
    expect(hook).not.toContain('"payment_intent.canceled"');
  });
});
