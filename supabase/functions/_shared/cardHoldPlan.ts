// cardHoldPlan — the PURE half of the card hold (Q2399): when a hold is
// placed, which Checkout options hold a card, and whether a saved card may be
// held or charged without the poster. No Deno, no network, no Stripe client, so
// the app's tests and the edge functions read the same numbers
// (_shared/cardHold.ts re-exports every name here).
import { jobLocalStartMs } from "./cancellationFee.ts";
import { isLaborTaxable } from "./salesTax.ts";
import { THREE_D_SECURE_MIN_CENTS } from "./threeDSecure.ts";

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
/**
 * A job starting within 6 days is held at posting: a card authorization made
 * with the poster present lasts 7 days on every brand (Stripe, "Place a hold
 * on a payment method", validity table), so the hold outlives the listing.
 */
const HOLD_AT_POST_WITHIN_MS = 6 * DAY_MS;
/**
 * A job further out saves the card and the hold is placed 4 days before the
 * start. The hold is then off-session, and Visa's off-session window is
 * 4 days 18 hours (same table), the shortest of the brands.
 */
export const PLACE_BEFORE_START_MS = 4 * DAY_MS;
/** An authorization this close to its capture_before is renewed (or the poster asked) by the sweep. */
export const RENEW_WITHIN_MS = 12 * HOUR_MS;
/**
 * JOB-110 / Q2444 (owner answer 1 on #3658): a hold that can only be renewed on
 * a Checkout page ($300 or more, or a taxed category) asks the poster this long
 * before it lapses, while the job stays listed.
 */
const RECONFIRM_WITHIN_MS = 2 * DAY_MS;
/**
 * Checkout takes payment_method_options[card|link].capture_method from this
 * API version (Stripe changelog 2025-09-30.clover, "capture method for
 * specific payment methods with the Checkout Sessions API"); the rest of the
 * code pins 2025-08-27.basil. Sent on the hold checkout's create call only.
 */
export const CARD_HOLD_CHECKOUT_API_VERSION = "2025-09-30.clover";
/**
 * A capture for LESS than a Checkout hold sends amount_details (below), whose
 * enforce_arithmetic_validation exists from this API version (Stripe changelog
 * 2026-01-28.clover). Sent on that one capture call only.
 */
export const CARD_HOLD_PARTIAL_CAPTURE_API_VERSION = "2026-01-28.clover";

/**
 * The capture when the $2 setup fee rides inside the hold but is not being
 * collected (claimed by another job or a payout). Checkout writes its line items
 * onto the PaymentIntent, and Stripe refuses a capture they do not add up to:
 * "The total value of amount_details (4200) does not match the amount to capture
 * (4000)" (measured on Stripe test, job 02a6e1b5, 2026-10-30). Stripe's rule
 * (Payment line items, "Update amount details during capture"): send updated line
 * items equal to the capture. A partial capture releases the rest; nothing is
 * refunded, so no second fee and no refund to reconcile.
 * Validation stays off for this call: on a taxed job Checkout's tax may also be on
 * the PaymentIntent, and a line that does not add up only keeps the line data from
 * the card networks; it must never stop a hire.
 */
export function partialCaptureParams(amountCents: number): {
  amount_to_capture: number;
  amount_details: { enforce_arithmetic_validation: false; line_items: Array<{ product_name: string; quantity: number; unit_cost: number }> };
} {
  return {
    amount_to_capture: amountCents,
    amount_details: {
      enforce_arithmetic_validation: false,
      line_items: [{ product_name: "Helpr job", quantity: 1, unit_cost: amountCents }],
    },
  };
}

/**
 * JOB-112 (owner 12-22): a bank payment takes up to 4 business days to arrive, and the job is not live until it does,
 * so bank is offered only when the job starts 7 or more days from now. A job with no date is never offered it.
 */
const BANK_PAY_MIN_LEAD_MS = 7 * DAY_MS;
export function bankPayAllowed(dateNeeded: string | null | undefined, startTime: string | null | undefined, nowMs: number = Date.now()): boolean {
  const start = dateNeeded && /^\d{4}-\d{2}-\d{2}/.test(dateNeeded) ? jobLocalStartMs(dateNeeded, startTime ?? null) : NaN;
  return Number.isFinite(start) && start - nowMs >= BANK_PAY_MIN_LEAD_MS;
}

/** The methods a job checkout may offer for this job's date: bank only when bankPayAllowed. */
export function methodsForJobDate<M extends string>(
  methods: readonly M[], dateNeeded: string | null | undefined, startTime: string | null | undefined, nowMs: number = Date.now(),
): M[] {
  const bank = bankPayAllowed(dateNeeded, startTime, nowMs);
  return methods.filter((m) => bank || m !== "us_bank_account");
}

/**
 * Whether the job's payment page really shows bank, for the words around it. Bank needs the 7 days, and with card holds
 * on, a far-out job under $300 and untaxed saves the card on a setup page that has no bank (create-payment's plan).
 */
export function bankPayShown(
  i: { cardHoldOn: boolean; dateNeeded: string | null | undefined; startTime: string | null | undefined; amountCents: number; category: string | null | undefined; taxKind?: string | null },
  nowMs: number = Date.now(),
): boolean {
  if (!bankPayAllowed(i.dateNeeded, i.startTime, nowMs)) return false;
  return !(i.cardHoldOn && holdPlanFor(i.dateNeeded, i.startTime, nowMs).kind === "schedule" && offSessionAllowed(i.amountCents, i.category, i.taxKind).ok);
}

export type HoldPlan = { kind: "hold_now" } | { kind: "schedule"; placeAt: Date };

/** Hold at posting, or save the card and hold it 4 days before the job's start (America/Chicago). */
export function holdPlanFor(dateNeeded: string | null | undefined, startTime: string | null | undefined, nowMs: number = Date.now()): HoldPlan {
  const start = dateNeeded ? jobLocalStartMs(dateNeeded, startTime ?? null) : NaN;
  if (!Number.isFinite(start) || start - nowMs <= HOLD_AT_POST_WITHIN_MS) return { kind: "hold_now" };
  return { kind: "schedule", placeAt: new Date(start - PLACE_BEFORE_START_MS) };
}

/**
 * Checkout's payment_method_options for a hold: card and Link are held; ACH
 * (us_bank_account) carries no capture_method because a bank debit cannot be
 * held (Stripe), so a poster paying by bank is charged at posting, as today.
 * The card is saved off-session too (lh-money-escrow review #6a): a hold that
 * nears its expiry is renewed on it, and a series charges later visits to it
 * (charge-recurring-visits seriesCard). `threeDS` is threeDSecureOptions(total)
 * (Q202: from $300 the hosted page runs 3D Secure).
 */
export function holdCheckoutPaymentMethodOptions(
  threeDS: { card?: Record<string, unknown> } | undefined,
): { card: Record<string, unknown>; link: { capture_method: "manual"; setup_future_usage: "off_session" } } {
  return {
    card: { ...(threeDS?.card ?? {}), capture_method: "manual", setup_future_usage: "off_session" },
    link: { capture_method: "manual", setup_future_usage: "off_session" },
  };
}

/**
 * May the hold (or the charge at the hire) on a SAVED card go through without
 * the poster? Not from $300 (Q210(b): a large charge is on-session, with 3D
 * Secure), and not on a taxed category: its sales tax is computed only by
 * Checkout from the poster's address, and a later refund reads the tax off the
 * Checkout Session (refundAmount.checkoutChargeTaxCents), which an off-session
 * payment has none of. Either way the poster confirms on a Checkout page.
 */
export function offSessionAllowed(
  amountCents: number,
  category: string | null | undefined,
  taxKind: string | null | undefined = null,
): { ok: true } | { ok: false; why: "large" | "taxed" } {
  if (!(amountCents < THREE_D_SECURE_MIN_CENTS)) return { ok: false, why: "large" };
  // A taxed job: a taxed category or the poster's taxed-kind answer (Q2083).
  if (isLaborTaxable(category ?? null, taxKind ?? null)) return { ok: false, why: "taxed" };
  return { ok: true };
}

/**
 * JOB-110: is this hold one the poster must confirm again on a Checkout page
 * now? Authorized, not renewable off-session, inside its last two days, and
 * the job's day is not over before the hold is (that hold needs no renewal).
 * Read by the sweep that asks, the Checkout it opens, and the job page button.
 */
export function reconfirmDue(
  hold: { state?: string | null; amount_cents?: number | null; capture_before?: string | null },
  job: { category?: string | null; tax_kind?: string | null; date_needed?: string | null },
  nowMs: number = Date.now(),
): boolean {
  if (hold.state !== "authorized" || !hold.capture_before) return false;
  const ends = Date.parse(hold.capture_before);
  if (!Number.isFinite(ends) || ends <= nowMs || ends - nowMs > RECONFIRM_WITHIN_MS) return false;
  if (offSessionAllowed(Number(hold.amount_cents), job.category, job.tax_kind).ok) return false;
  // The day after the job, UTC: later than the end of its day in Louisiana.
  const day = job.date_needed ? Date.parse(`${job.date_needed.slice(0, 10)}T00:00:00Z`) : NaN;
  return !(Number.isFinite(day) && day + DAY_MS + 6 * HOUR_MS <= ends);
}
