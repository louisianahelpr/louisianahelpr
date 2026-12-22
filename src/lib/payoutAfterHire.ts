/**
 * Payout setup after the hire (owner decision 2026-10-25; copy approved by the
 * lead 2026-10-25 with "a few minutes", never a promised time: Stripe's review
 * can take longer). Behind the hidden switch `payout_after_hire` (migration
 * 20261025162003, created testers): the accept goes through at once and the
 * Helpr's pay is held until their payout account is ready.
 *
 * One sentence set, for whoever was hired: never addressed to Helprs or
 * posters only. The reminder notices and emails use the same words
 * (supabase/functions/_shared/payoutSetupReminder.ts; the guard
 * src/test/payoutAfterHire.test.ts keeps them equal).
 */
export const HIRED_PAYOUT_TITLE = "You're hired. Set up payouts to get paid.";
export const HIRED_PAYOUT_BODY =
  "The job is yours. Set up payouts with Stripe (your details and your bank, a few minutes, once) so your pay can reach you. Your pay for this job is held safely until then.";
/** While payout setup is paused for everyone (switch payout_setup off). */
export const HIRED_PAYOUT_PAUSED_TITLE = "You're hired.";
export const HIRED_PAYOUT_PAUSED_BODY = "The job is yours. Your pay for this job is held safely until your payout account is ready.";
export const FINISH_PAYOUT_SETUP_LABEL = "Finish payout setup";

/**
 * A3-29 (audit 11-01): the job card's next step, on the shared next-step line: "Next: Set up payouts · your $40 is
 * paid after the job, once your bank is added". No deadline: the money waits. Its one button is SET_UP_PAYOUTS_LABEL.
 */
export function jobPayoutNextStep(amountLabel: string | null, started = false): { who: "you"; text: string; by: string } {
  // FTU-0339: "Finish" only once a Stripe account exists; and the by-line no longer reads as if adding the bank pays
  // the money out (it is also held until the job is done and approved).
  return { who: "you", text: payoutSetupLabel(started), by: `your ${amountLabel ?? "pay"} is paid after the job, once your bank is added` };
}

/** FTU-0339: "Set up payouts" until a Stripe account exists (stripe_account_id), "Finish payout setup" after. */
export function payoutSetupLabel(started: boolean): string {
  return started ? FINISH_PAYOUT_SETUP_LABEL : SET_UP_PAYOUTS_LABEL;
}
export const SET_UP_PAYOUTS_LABEL = "Set up payouts";
/** FTU-1437: the member finished Stripe and Stripe is checking the bank (the English of mny.hp.checking*). */
export const PAYOUT_CHECKING_LINE = "Stripe is checking your bank. There's nothing you need to do.";
export const PAYOUT_CHECKING_HELD = "Your {amount} is held safely until it's done.";

export { payoutAccountReady } from "./payoutAccountReady";
