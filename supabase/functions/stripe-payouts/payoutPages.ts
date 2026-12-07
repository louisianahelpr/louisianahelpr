// JOB-335 / FTU-1339: the payouts list used to be Stripe's newest 20 only (`limit: 20`). Accounts are paid out
// daily, so that is about three weeks: the tax CSV for a year, the 1099-K year-to-date figure and Payout history
// all silently stopped there. Two more reads, on the caller's OWN connected account:
//   { year }            every payout that arrived in that calendar year, paged to the end (autoPagingToArray);
//   { starting_after }  the next 20 older than a payout the caller already has (Payout history's "Show older").
// ZERO imports (no Deno, no Stripe), so the app's tests read the real module.

/** One payout as the app reads it (stripe-payouts' PayoutSummary row). */
export interface PayoutRow {
  id: string;
  amount: number;
  currency: string;
  status: string;
  arrival_date: number;
  method: string;
  created: number;
  description: string | null;
}

export const toPayoutRow = (p: PayoutRow): PayoutRow => ({
  id: p.id,
  amount: p.amount,
  currency: p.currency,
  status: p.status,
  arrival_date: p.arrival_date,
  method: p.method,
  created: p.created,
  description: p.description ?? null,
});

/** A year the app may ask for: a whole number from 2020 to next year. */
export function isPayoutYear(v: unknown, now: Date = new Date()): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 2020 && v <= now.getUTCFullYear() + 1;
}

const DAY_S = 86_400;

/**
 * The arrival_date window for a calendar year, a day wider at each end: the app buckets payouts by the member's
 * LOCAL year (Louisiana is UTC-6/-5), so the edges are read and the app keeps only its own year.
 */
export function yearArrivalWindow(year: number): { gte: number; lt: number } {
  return { gte: Date.UTC(year, 0, 1) / 1000 - DAY_S, lt: Date.UTC(year + 1, 0, 1) / 1000 + DAY_S };
}

/** Safety stop: about 27 years of daily payouts. A real account never comes near it. */
export const YEAR_PAGE_LIMIT = 10_000;

type PayoutList = {
  autoPagingToArray: (opts: { limit: number }) => Promise<PayoutRow[]>;
};
type ListPayouts = (params: { arrival_date: { gte: number; lt: number }; limit: number }, opts: { stripeAccount: string }) => PayoutList;

/** Every payout that arrived in `year` on the connected account, all pages. */
export async function payoutsForYear(list: ListPayouts, accountId: string, year: number): Promise<PayoutRow[]> {
  const rows = await list({ arrival_date: yearArrivalWindow(year), limit: 100 }, { stripeAccount: accountId })
    .autoPagingToArray({ limit: YEAR_PAGE_LIMIT });
  return rows.map(toPayoutRow);
}
