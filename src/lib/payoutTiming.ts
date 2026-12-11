/**
 * How long a STANDARD payout takes to land, stated once.
 *
 * WHY THIS EXISTS. Two screens described the same fact with two different
 * numbers: the old cash-out dialog said standard payouts "take 1–2 business days"
 * while PayoutHistory said they "land within 2 business days". Neither was
 * derived from anything, so nothing held them together — the same drift that
 * put "five strikes is a ban" in front of users for weeks, and the same reason
 * `escrowTiming` and `reliabilityLadder` exist.
 *
 * The ceiling, not a range. "1–2" reads as a promise the platform does not
 * control: the leg after Helpr releases the transfer belongs to Stripe and the
 * receiving bank, and a payout that lands on day 2 has to be the expected
 * outcome rather than the disappointing one.
 *
 * This is the only way out: every payout goes to the member's bank (owner
 * 2026-12-11). There is no faster paid option.
 */
export const STANDARD_PAYOUT_WINDOW_DAYS = 2;

/** "within 2 business days" — the fragment both surfaces interpolate. */
export const STANDARD_PAYOUT_WINDOW = `within ${STANDARD_PAYOUT_WINDOW_DAYS} business days`;
