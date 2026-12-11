// OWN-8 (owner 2026-12-11): what sending money to the bank costs a member.
//
//   - $100.00 or more: free.
//   - Under $100.00: $2.25, or the member waits until the balance reaches $100.
//   - Same rule for Helprs and Declutter sellers. No instant option.
//
// Why: Stripe charges the platform $2 per connected account in any month that
// account receives a payout, plus 0.25% + 25c per payout (stripe.com/connect/pricing,
// read 2026-12-11). On a small payout that cost is a large share; at $100 it is
// $2.50, which Helpr covers.
//
// ONE source for the server (send-to-bank, the hourly free sweep) and the app
// (src/lib/bankTransferFee.ts re-exports it), so the fee shown before the member
// confirms is the fee the server takes. The server always recomputes it from the
// live balance; the app's copy is only for the words.
//
// Behind the `bank_transfer_fee` switch, OFF until the owner approves the Terms.

/** At or above this, a bank transfer is free. */
export const BANK_TRANSFER_FREE_FROM_CENTS = 10_000;
/** Below it, sending now costs this. */
export const BANK_TRANSFER_FEE_CENTS = 225;
/**
 * The least that may arrive in the bank on a paid send. Our choice, not a Stripe
 * limit (Stripe's US minimum payout is 1 cent, docs.stripe.com/payouts): a paid
 * send must leave the member at least $1.00 after the fee.
 */
const BANK_TRANSFER_MIN_NET_CENTS = 100;
/** The smallest balance a paid send accepts: the fee plus the least that arrives. */
const BANK_TRANSFER_MIN_GROSS_CENTS = BANK_TRANSFER_FEE_CENTS + BANK_TRANSFER_MIN_NET_CENTS;

/** The switch the whole feature sits behind. */
export const BANK_TRANSFER_FEE_SWITCH = "bank_transfer_fee";

export interface BankTransferQuote {
  /** The whole available balance, which is what a send moves. */
  grossCents: number;
  /** 0 at $100 or more, else BANK_TRANSFER_FEE_CENTS. */
  feeCents: number;
  /** What reaches the bank: gross minus fee. */
  netCents: number;
  /** Whether a send is possible at all. */
  sendable: boolean;
  /** Why not, when it is not. */
  reason: "ok" | "nothing_to_send" | "too_small";
}

/** The rule, in whole cents. A non-finite or negative balance sends nothing. */
export function quoteBankTransfer(availableCents: number): BankTransferQuote {
  const gross = Number.isFinite(availableCents) ? Math.max(0, Math.floor(availableCents)) : 0;
  if (gross <= 0) return { grossCents: 0, feeCents: 0, netCents: 0, sendable: false, reason: "nothing_to_send" };
  if (gross >= BANK_TRANSFER_FREE_FROM_CENTS) {
    return { grossCents: gross, feeCents: 0, netCents: gross, sendable: true, reason: "ok" };
  }
  if (gross < BANK_TRANSFER_MIN_GROSS_CENTS) {
    return { grossCents: gross, feeCents: BANK_TRANSFER_FEE_CENTS, netCents: 0, sendable: false, reason: "too_small" };
  }
  return { grossCents: gross, feeCents: BANK_TRANSFER_FEE_CENTS, netCents: gross - BANK_TRANSFER_FEE_CENTS, sendable: true, reason: "ok" };
}

/** "$2.25", "$100": whole dollars without cents, otherwise two places. */
export function bankTransferDollars(cents: number): string {
  const whole = cents % 100 === 0;
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}
