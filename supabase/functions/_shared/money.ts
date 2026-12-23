/**
 * Money formatting for notification copy, mirroring `src/lib/format.ts`.
 *
 * Edge functions run on Deno and cannot import from `src/`, but the rule they
 * have to obey is the same one the app obeys: a figure that is a PAYOUT to
 * someone reads the exact cents that land ("$83.60", or "$83" when there are
 * none), never a rounded figure (owner, 2026-12-22, FTU-0805).
 *
 * Use `formatPayoutDollars` for take-home / net / payout copy shown to a user.
 * Leave `.toFixed(2)` in place for internal ops + Slack alerts and for
 * breakdown fragments that have to visibly add up (a fee-deduction note) —
 * the same split `formatPriceExact` covers on the client.
 */
export function formatPayoutDollars(amount: number): string {
  if (!Number.isFinite(amount)) return "0";
  // Through the transfer's own rule, so the words and the transfer agree to
  // the cent and float noise (122.99999999999999) reads "$123".
  return formatExactDollars(roundPayoutDownCents(amount * 100) / 100);
}

/**
 * EXACT-cents dollars for money that is NOT a Helpr payout: a refund to the
 * poster's card, a restored gift balance, a referral-credit cash-out (whose
 * transfer is exact). Mirrors `formatPriceExact` in `src/lib/format.ts`:
 * "$41.87", or "$41" when there are no cents.
 */
export function formatExactDollars(amount: number): string {
  if (!Number.isFinite(amount)) return "0";
  const cents = Math.round(amount * 100);
  const hasFraction = cents % 100 !== 0;
  return (cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

/**
 * THE Helpr payout amount rule (owner, 2026-12-22, FTU-0805: "Helprs are paid
 * exact cents"): every transfer to a Helpr is what they earned, to the cent.
 * $41.87 owed is 4187 cents transferred, and the platform keeps nothing over.
 * It replaces the whole-dollar rule of 2026-09-27 (Q236); the name stays so
 * every caller, its tests and the SQL twin (helpr_payout_round_down_cents)
 * keep one name for one rule.
 *
 * A Helpr-at-fault card-fee debt (owner, 2026-10-19, Q2165) comes off after
 * it, in exact cents (`roundPayoutDownCents(x) - helprFaultFeeCents`).
 *
 * This is the ONE place that rule lives. Every `stripe.transfers.create` that
 * pays a Helpr for a job (release-payout, process-scheduled-payouts, the
 * dispute split, the admin Quick Release, cancellation-fee payouts) sets its
 * `amount` through it — `src/test/helprPayoutRoundedDown.test.ts` fails CI on
 * one that does not.
 *
 * Integer cents out: the input is rounded to a whole cent, so float noise
 * (4186.9999…) costs nobody a cent. Zero and
 * negative inputs come back as-is (never raised), so a caller's existing
 * `<= 0` refusal still fires.
 */
export function roundPayoutDownCents(cents: number): number {
  if (!Number.isFinite(cents)) return 0;
  return Math.round(cents);
}

/** One hour: the bucket a retried transfer's idempotency key is salted with. */
const RETRY_KEY_BUCKET_MS = 60 * 60 * 1000;

/**
 * The Stripe idempotency key for a fee transfer, salted on a RETRY (Q1381).
 *
 * Stripe keeps a request's result for about 24 h and replays it for the same
 * key, failures included. A transfer that failed once (no payout account yet,
 * a restricted account) and is retried under its fixed key gets the saved
 * failure back, so the member cannot be paid until the key expires.
 * process-scheduled-payouts salts its key with the failure count for this
 * reason. The fee ledgers have no attempt counter, so a retry (a row already
 * marked 'failed') is salted with the UTC hour instead: every hourly retry is
 * a real new attempt, while two RETRIES inside the same hour share one key
 * (Stripe dedupes them). A first attempt keeps the unsalted key.
 *
 * A row is marked 'failed' (and so salted next time) ONLY after a definite
 * refusal (isDefiniteStripeRefusal): Stripe answered and no transfer exists.
 * A timeout, a dropped connection or a 5xx may have created the transfer, so
 * such a row keeps its status and the next attempt, even later in the same
 * run, reuses the SAME key and Stripe dedupes it (lh-money-escrow review of
 * Q1381: a Part A first attempt that timed out was retried by Part F seconds
 * later under the salted key). Beyond that, double pay is stopped where it
 * always was: the row is skipped once 'paid', and the job's transfer group is
 * listed (fail closed) before paying. That list is also why a key Stripe
 * already used for another amount (isKeyUsedForAnotherRequest) may mark the row
 * failed: the next attempt finds the earlier transfer, or sends under a new key.
 */
export function feeTransferIdempotencyKey(base: string, isRetry: boolean, nowMs: number = Date.now()): string {
  return isRetry ? `${base}-h${Math.floor(nowMs / RETRY_KEY_BUCKET_MS)}` : base;
}

/**
 * Did Stripe DEFINITELY refuse the request (it answered, and nothing was
 * created)? Same list as create-payment's transferToHelper. A timeout, a
 * dropped connection, a 5xx or an idempotency error may have created the
 * object, so they are not definite (Q1381 review).
 */
export function isDefiniteStripeRefusal(err: unknown): boolean {
  const type = String((err as { type?: unknown } | null)?.type ?? "");
  return [
    "StripeInvalidRequestError",
    "StripeCardError",
    "StripePermissionError",
    "StripeAuthenticationError",
  ].includes(type);
}

/**
 * Did Stripe refuse because this idempotency key was first used for a DIFFERENT
 * request? That happens when a transfer was tried before its amount was priced
 * another way (whole dollars, then exact cents: FTU-0805) and is tried again
 * inside Stripe's ~24 h. This request made nothing, but the EARLIER one may
 * have, so the caller must look for its transfer in Stripe before it sends
 * under another key. Only Stripe's 400 counts: a 409 (the key is in use right
 * now) means the first request is still running, which nobody can look up yet.
 */
export function isKeyUsedForAnotherRequest(err: unknown): boolean {
  const e = err as { type?: unknown; code?: unknown; statusCode?: unknown } | null;
  return e?.type === "StripeIdempotencyError" && e.statusCode === 400 && e.code !== "idempotency_key_in_use";
}

/**
 * What a payout WITHHELD and never sent, for the ledger row's metadata
 * (Q1520): the one-time onboarding fee taken from a first payout, and the
 * sub-dollar remainder of the old whole-dollar rounding (0 on every payout
 * made in exact cents, FTU-0805; older rows keep theirs). The
 * earnings export (get_helper_earnings_export) adds both to the row's fee,
 * so its gross is everything the Helpr earned, not only what was sent.
 */
export function payoutWithheldMetadata(
  unroundedPayoutCents: number,
  onboardingFeeCents: number,
  paidCents: number,
  helprFaultFeeCents = 0,
): { onboarding_fee_cents: number; rounding_remainder_cents: number; helpr_fault_fee_cents?: number } {
  const onboarding = Math.max(0, Math.round(onboardingFeeCents));
  // Q2082 (b): the Helpr-fault card fee taken from this payout is its own
  // line, never counted as rounding (written only when one was taken).
  const fault = Math.max(0, Math.round(helprFaultFeeCents));
  return {
    onboarding_fee_cents: onboarding,
    rounding_remainder_cents: Math.max(0, Math.round(unroundedPayoutCents) - onboarding - fault - Math.round(paidCents)),
    ...(fault > 0 ? { helpr_fault_fee_cents: fault } : {}),
  };
}

/**
 * Q1806: the charge a fee transfer may name as its `source_transaction`, or
 * undefined. Stripe: a linked transfer must not exceed its source charge, and
 * the SUM of the transfers linked to one charge must not exceed it either. A
 * job paid partly by gift has a card charge smaller than the fee it owes; a
 * transfer that does not fit is sent unlinked, from the platform balance the
 * gift paid into (the caller keeps that much from the gift first).
 *
 * `pi` is the job's PaymentIntent; `prior` the transfers already in the job's
 * transfer group (gross amounts, reversed ones included: a reversal never
 * makes room); `alsoLinkedCents` what this run already linked that `prior`
 * does not list.
 */
export function sourceChargeFor(
  pi: { amount?: number | null; amount_received?: number | null; latest_charge?: unknown } | null | undefined,
  amountCents: number,
  prior: ReadonlyArray<{ amount?: number | null; source_transaction?: unknown }> = [],
  alsoLinkedCents = 0,
): string | undefined {
  const lc = pi?.latest_charge;
  if (!lc) return undefined;
  const charge = typeof lc === "string"
    ? null
    : (lc as { id?: string; amount?: number | null; amount_captured?: number | null; amount_refunded?: number | null });
  const chargeId = typeof lc === "string" ? lc : charge?.id;
  if (!chargeId) return undefined;
  // What the charge actually captured: the smallest figure Stripe reports
  // (the PaymentIntent's own amount only when it reports nothing else).
  const num = (xs: Array<number | null | undefined>) =>
    xs.filter((n) => n !== null && n !== undefined).map((n) => Number(n)).filter((n) => Number.isFinite(n) && n >= 0);
  let figures = num([pi?.amount_received, charge?.amount_captured, charge?.amount]);
  if (figures.length === 0) figures = num([pi?.amount]);
  if (figures.length === 0) return undefined;
  // Review nit: a refunded part of the charge is not counted as room either.
  const chargeCents = Math.min(...figures) - Math.max(0, Math.round(Number(charge?.amount_refunded ?? 0)));
  const linked = prior
    .filter((t) => {
      const src = t.source_transaction;
      const id = typeof src === "string" ? src : (src as { id?: string } | null | undefined)?.id;
      return id === chargeId;
    })
    .reduce((s, t) => s + Math.max(0, Math.round(Number(t.amount ?? 0))), 0);
  const total = linked + Math.max(0, Math.round(alsoLinkedCents)) + Math.max(0, Math.round(amountCents));
  return total <= chargeCents ? chargeId : undefined;
}
