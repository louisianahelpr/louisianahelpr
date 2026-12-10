import { formatPriceExact } from "@/lib/format";
import { wordInLang } from "@/lib/i18n/inLang";
import { posterCardCostFeeCents } from "@/lib/posterFees";
import { isPosterFeeJob, posterJobFeeCents, type PosterFeeStamp } from "@/lib/posterJobFee";
import { isFlatFeeJob, type FlatFeeStamp } from "@/lib/helprFlatFee";
import { THREE_D_SECURE_MIN_CENTS } from "../../supabase/functions/_shared/threeDSecure";

/**
 * A Repeats job's money words, written once for Post a job's Review (CheckoutBudgetLine) and the poster's posted
 * card (PostedJobSeriesControls), A2-C36 (audit 2026-10-29). The posted job's budget is per visit; the first visit
 * is the post's own payment and every later one is charged to the saved card by charge-recurring-visits
 * FUND_LEAD_DAYS = 3 days ahead. Never "charged now": under card_hold_at_post (on for everyone, 20261027185147) a
 * card is only held at posting and charged at the hire.
 */
const SERIES_LATER_VISITS_CHARGED = "each later visit is charged to your saved card about 3 days before it";

/**
 * JOBS-28 (Jobs audit 10-30): a taxable category's later visits are charged their Louisiana sales tax too
 * (charge-recurring-visits runs the same Stripe tax calculation for each visit when isLaborTaxable), and the line
 * said nothing about it. Untaxed categories keep the plain words.
 */
const SERIES_LATER_VISITS_CHARGED_TAXED = "each later visit, plus its sales tax, is charged to your saved card about 3 days before it";

/**
 * JOB-506 (audit 12-03): charge-recurring-visits never charges a visit off-session once its total (budget + fee +
 * tax) reaches THREE_D_SECURE_MIN_CENTS ($300). It parks the visit and asks the payer to tap Pay, so "charged to your
 * saved card" was not true at that size.
 */
const SERIES_LATER_VISITS_PAID_BY_HAND = "visits this size are paid one at a time: we'll ask you to tap Pay a few days before each one";

/** True when a visit of this total (dollars) is parked for the payer to pay by hand, never charged on its own. */
export function seriesVisitPaidByHand(visitTotal: number): boolean {
  return Number.isFinite(visitTotal) && Math.round(visitTotal * 100) >= THREE_D_SECURE_MIN_CENTS;
}

/** A series parent's money columns: the per-visit budget, what its first visit was charged, and its fee-model stamps. */
export type SeriesVisitMoneyJob = PosterFeeStamp & FlatFeeStamp & {
  budget?: number | string | null;
  customer_fee_amount?: number | string | null;
  sales_tax_amount?: number | string | null;
};

const stampedCents = (v: number | string | null | undefined): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.round(n * 100)) : null;
};

/**
 * FTU-0398 (review 12-03): what one later visit costs in all, in dollars, worked out the way charge-recurring-visits
 * does before it decides to park a visit (totalCents = budget + fee + tax). The fee and tax the post's own payment
 * stamped on the row (customer_fee_amount, sales_tax_amount) are read first: the cron re-runs the same calculation per
 * visit. A row with no stamp falls back to the cron's own fee rule (poster-fee model, flat model = 0, else the card
 * cost on budget + tax). An unstamped tax is not guessed (no parish rate here), so it counts as 0.
 */
export function seriesVisitTotal(job: SeriesVisitMoneyJob): number {
  const budgetCents = Math.round(Number(job.budget ?? 0) * 100);
  if (!Number.isFinite(budgetCents) || budgetCents <= 0) return 0;
  const taxCents = stampedCents(job.sales_tax_amount) ?? 0;
  const feeCents = stampedCents(job.customer_fee_amount) ??
    (isPosterFeeJob(job) ? posterJobFeeCents(budgetCents, job) : isFlatFeeJob(job) ? 0 : posterCardCostFeeCents(budgetCents, taxCents));
  return (budgetCents + feeCents + taxCents) / 100;
}

/** The later-visits clause for this job: with "plus its sales tax" only when the category's labor is taxed; the
 *  pay-by-hand words when the per-visit total (dollars) is $300 or more. */
export function seriesLaterVisitsCharged(taxable: boolean, visitTotal = 0): string {
  if (seriesVisitPaidByHand(visitTotal)) return wordInLang("jw.seriesPaidByHand", SERIES_LATER_VISITS_PAID_BY_HAND);
  // JOB-107 (review 12-09): a Spanish reader gets these in Spanish too; English readers keep the English above.
  return taxable
    ? wordInLang("postJob.co.seriesLaterTaxed", SERIES_LATER_VISITS_CHARGED_TAXED)
    : wordInLang("postJob.co.seriesLater", SERIES_LATER_VISITS_CHARGED);
}

/** "a visit · 4 visits": what follows the per-visit amount. */
export function seriesVisitsSuffix(visitCount: number): string {
  const english = `a visit · ${visitCount} visit${visitCount === 1 ? "" : "s"}`;
  return ` ${wordInLang(visitCount === 1 ? "postJob.co.seriesSuffixOne" : "postJob.co.seriesSuffix", english, { n: visitCount })}`;
}

/** "$40 a visit · 4 visits. Each later visit is charged to your saved card about 3 days before it."
 *  `visitTotal` is what one visit costs in all (budget, fee and tax), in dollars; it defaults to the budget. */
export function seriesMoneySentence(budget: number, visitCount: number, taxable = false, visitTotal = budget): string {
  const later = seriesLaterVisitsCharged(taxable, visitTotal);
  return `$${formatPriceExact(budget)}${seriesVisitsSuffix(visitCount)}. ${later.charAt(0).toUpperCase()}${later.slice(1)}.`;
}
