import { wordInLang } from "@/lib/i18n/inLang";

/**
 * Board 186 (wallet pay), owner decision 2026-10-21: no embedded wallet buttons before launch; the pay
 * button says, in one line, how the next (Stripe-hosted) page lets the poster pay, naming ONLY the wallets
 * that are live on the account.
 *
 * Measured 2026-10-21 (read-only Stripe API, live, default configuration pmc_1RQbBF…): apple_pay on, and
 * google_pay on (available true, value on) after an earlier read the same day had it off (Q2270, #3468).
 * Re-read 2026-11-20 (same read-only call, ease batch): pmc_1RQbBF… still apple_pay and google_pay available + on;
 * Declutter's hosted checkout (card, Link hidden) offers both, pinned by src/test/declutterCheckoutKeepsWallets.test.ts.
 * Change this list only with a fresh live read of that configuration; src/test/walletPayLine.test.ts pins
 * it so it cannot drift by accident.
 */
export const LIVE_WALLETS: readonly string[] = ["Apple Pay", "Google Pay"];

/**
 * "Next: pay by card, Apple Pay, Google Pay or bank on a secure page." JOB-112 (owner 12-22): bank is offered only when
 * the job is 7 or more days out, so every other job's line names no bank (`bank` false).
 */
export function payNextLine(wallets: readonly string[] = LIVE_WALLETS, bank = false): string {
  const ways = ["card", ...wallets];
  if (!bank) return `Next: pay by ${ways.length > 1 ? `${ways.slice(0, -1).join(", ")} or ` : ""}${ways[ways.length - 1]} on a secure page.`;
  return `Next: pay by ${ways.join(", ")} or bank on a secure page.`;
}

/**
 * JOB-118 (audit 12-03): a card-hold job more than 6 days out gets a setup-mode Checkout (create-payment's
 * "schedule" hold plan) that offers card and Link only, never bank, and always saves the card, which is held about
 * 4 days before the job. Its line names no bank and says the card is saved.
 */
function payNextSavedLine(wallets: readonly string[] = LIVE_WALLETS): string {
  const ways = ["card", ...wallets];
  return `Next: pay by ${ways.slice(0, -1).join(", ")} or ${ways[ways.length - 1]} on a secure page. Your card is saved now and held about 4 days before the job.`;
}

export function payNextSavedInLang(wallets: readonly string[] = LIVE_WALLETS): string {
  const card = wordInLang("postJob.m.card", "card");
  const ways = [card, ...wallets];
  return wordInLang("postJob.m.payNextSaved", payNextSavedLine(wallets), { ways: ways.slice(0, -1).join(", "), last: ways[ways.length - 1] });
}

/** payNextLine in the reader's language (audit 12-1 High #4): English word for word; Spanish names "tarjeta". */
export function payNextInLang(bank = false, wallets: readonly string[] = LIVE_WALLETS): string {
  const card = wordInLang("postJob.m.card", "card");
  const ways = [card, ...wallets];
  if (!bank) return wordInLang("postJob.m.payNextNoBank", payNextLine(wallets), { ways: ways.slice(0, -1).join(", "), last: ways[ways.length - 1] });
  return wordInLang("postJob.m.payNext", payNextLine(wallets, true), { ways: ways.join(", ") });
}
