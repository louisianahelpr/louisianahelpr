/**
 * The checkout return's confirmation polling (PaymentSuccess; moved out for the component size limit).
 *
 * Stripe bounces the browser to `success_url` the instant checkout completes;
 * the webhook that flips `payment_status` off 'unpaid' lands a beat later. So
 * a row that still reads 'unpaid' is a RACE, not a failure — poll briefly
 * before admitting we can't confirm.
 *
 * A read ERROR is deliberately NOT retried on this timer: it tells us nothing
 * about the payment either way, so the honest move is to say so immediately
 * and hand the user a Try again button, rather than sit on a spinner.
 */
export const PENDING_POLL_ATTEMPTS = 4;
export const PENDING_POLL_INTERVAL_MS = 1_500;
// JOB-126 (audit 12-03): after the quick polls the page says so calmly and keeps checking (backing off to 30 s, ~5 min).
export const BACKGROUND_POLL_MAX_MS = 30_000;
export const BACKGROUND_POLL_ATTEMPTS = 14;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
