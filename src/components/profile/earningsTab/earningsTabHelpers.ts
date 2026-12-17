import type { PayoutLedgerRow, StripePayout } from "./types";
import { SALES_TAX_NOTE } from "@/lib/taxWords";
import { helperTakeHomeDollars, sumHelperTakeHomeDollars, type HelperEarningsJob } from "@/lib/helperEarnings";
import { type FlatFeeStamp, isGiveawayFixedPayJob } from "@/lib/helprFlatFee";

export const formatCents = (cents: number, currency = "usd") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);

// Builds the tax-prep CSV for a given year from the Stripe payout list.
// Returns the filtered rows (so the caller can toast the count / handle
// the empty case) and the assembled CSV string. Pure — no DOM/toast.
export const buildPayoutsCsv = (
  payouts: StripePayout[],
  year: number,
): { rows: StripePayout[]; csv: string } => {
  const rows = payouts.filter(
    (p) => new Date(p.arrival_date * 1000).getFullYear() === year
  );

  const escape = (val: string | number | null | undefined) => {
    const s = val == null ? "" : String(val);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const header = ["Arrival Date", "Description", "Status", "Method", "Currency", "Net Payout (USD)"];
  const csvLines = [header.join(",")];
  let total = 0;

  rows.forEach((p) => {
    const dollars = p.amount / 100;
    total += dollars;
    csvLines.push(
      [
        new Date(p.arrival_date * 1000).toISOString().slice(0, 10),
        escape(p.description ?? `Stripe Payout ${p.id}`),
        escape(p.status),
        escape(p.method),
        escape(p.currency.toUpperCase()),
        dollars.toFixed(2),
      ].join(",")
    );
  });

  csvLines.push("");
  csvLines.push(`Total Net Payouts,${total.toFixed(2)}`);
  csvLines.push(`Tax Year,${year}`);
  // FTU-1340: the same sales tax words as the earnings CSV, the PDF and Legal (src/lib/taxWords.ts).
  csvLines.push(`Note,${escape(`Net amounts paid to your bank (what you took home). ${SALES_TAX_NOTE}`)}`);

  return { rows, csv: csvLines.join("\n") };
};

// ─── DATE-RANGE SCOPING (the Money view's range toggle) ─────────────────
//
// The range toggle above the Money view used to gate two cards (the Sunday
// projection and the monthly goal) and NOTHING else — the headline total, the
// tips figure and the job count were always lifetime, so picking "This Year"
// changed literally nothing on screen and picking "This Week" still showed a
// lifetime total under a control labelled "This Week". A range control that
// does not range anything is worse than no control: it states a scope the
// numbers beneath it do not honour.
//
// These two helpers are what make the toggle honest. The bucketing rule is
// copied deliberately from PaymentTab's poster-spend toggle (removed with
// the one-page Earnings tab, Q1177) (completion
// timestamp, poster's confirmation first, helper's next, `created_at` for
// legacy rows that predate both) so the earned side and the spent side slice
// time the same way — otherwise "This Week" would mean two different weeks on
// one screen.

/** Inclusive lower bound (ms) for a range, or null for "everything". */
export const rangeStartMs = (
  range: "lifetime" | "week" | "month" | "year",
  now: Date = new Date(),
): number | null => {
  if (range === "lifetime") return null;
  if (range === "week") {
    // Week starts MONDAY, as PaymentTab's (removed) spend toggle did. Sunday
    // (getDay() === 0) belongs to the week that began six days earlier.
    const day = now.getDay();
    const start = new Date(now);
    start.setDate(now.getDate() + (day === 0 ? -6 : 1 - day));
    start.setHours(0, 0, 0, 0);
    return start.getTime();
  }
  if (range === "month") return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  return new Date(now.getFullYear(), 0, 1).getTime();
};

/** When a completed job actually completed. Poster confirmation is the
 *  terminal step, so it wins; the helper's mark is the fallback; `created_at`
 *  covers rows written before either column existed. */
const completedAtMs = (job: {
  poster_completed_at?: string | null;
  helper_completed_at?: string | null;
  created_at: string;
}): number =>
  new Date(job.poster_completed_at ?? job.helper_completed_at ?? job.created_at).getTime();

/** Filter completed jobs down to a range. `null` (lifetime) passes everything
 *  through untouched rather than re-deriving a timestamp per row. */
export const completedWithin = <
  T extends { poster_completed_at?: string | null; helper_completed_at?: string | null; created_at: string },
>(
  rows: T[],
  sinceMs: number | null,
): T[] => (sinceMs === null ? rows : rows.filter((j) => completedAtMs(j) >= sinceMs));

// ─── WHAT COUNTS AS THE HELPER'S MONEY ──────────────────────────────────────
//
// Reported 2026-09-06 by external QA: a helper finished a job, watched the
// poster approve it, opened the Money tab (then "Earnings & Payouts") and read "$0.00 · total earned
// · 0 jobs" — while My Jobs → Done showed the same job at $105 with its proof
// photos. The money was not lost; it was invisible.
//
// `jobs.status` alone cannot answer "is this mine?". A job is `completed` the
// moment the work is signed off, and stays `completed` through a refund and
// through a chargeback. `jobs.payment_status` is the half that says where the
// money went, and these three buckets are the whole vocabulary this screen
// needs. The CHECK constraint on the column (migration 20260824210000) admits
// ten values; `earningsPaymentState.test.ts` reads that migration and fails if
// any of them is left unclassified here, so a new state cannot quietly join
// the "earned" side by default.
//
//   escrow            funded by the poster, work not signed off.
//                     NOT the helper's money yet — it can still be refunded.
//   payout_pending    the poster approved. `auto-release-payment` set
//                     `payout_scheduled_at = now + PAYOUT_HOLD_HOURS` and the
//                     transfer has not fired. OWED, and for that whole window
//                     it sits on the PLATFORM balance — in neither Stripe
//                     bucket the wallet reads, which is exactly why it read
//                     $0.00 in both.
//   released          `release-payout` / `process-scheduled-payouts` created
//                     the Stripe transfer. In the helper's Stripe balance now.
//
// Everything else — unpaid, refunded, cancelled, abandoned, failed,
// chargeback, cancelling — is money that never arrived or went back. None of
// it is earnings, and `refunded`/`chargeback` are reachable on a `completed`
// job (a dispute resolved for the poster, or a card dispute after the fact),
// so the old `status === "completed"` test counted them.

/** Transfer fired: the money is in the helper's Stripe balance. */
const PAID_OUT_PAYMENT_STATUSES = ["released"] as const;

/** Approved and scheduled, but still on the platform's balance. */
export const AWAITING_TRANSFER_PAYMENT_STATUSES = ["payout_pending"] as const;

/** Money the helper has earned: committed to them, whether or not it moved. */
export const EARNED_PAYMENT_STATUSES: readonly string[] = [
  ...AWAITING_TRANSFER_PAYMENT_STATUSES,
  ...PAID_OUT_PAYMENT_STATUSES,
];

/** Money that never arrived, or went back to the poster. Never earnings. */
export const UNEARNED_PAYMENT_STATUSES: readonly string[] = [
  "unpaid",
  "escrow",
  "refunded",
  "cancelled",
  "abandoned",
  "failed",
  "chargeback",
  "cancelling",
  // Q2399: the poster's card is only authorized (held until the hire); nothing was collected.
  "held",
];

type MoneyJob = FlatFeeStamp & { status: string; payment_status?: string | null };

/**
 * Did this job earn the helper money?
 *
 * A NULL `payment_status` on a completed job is treated as earned. Prod holds
 * zero such rows today (every `completed` row is `payout_pending` or
 * `released`), so this branch is purely defensive about legacy history — and
 * the failure it guards against is removing money from a helper's own screen,
 * which is worse than the one it would prevent.
 */
export const isEarnedJob = (job: MoneyJob): boolean =>
  job.status === "completed" &&
  (job.payment_status == null || EARNED_PAYMENT_STATUSES.includes(job.payment_status));

/**
 * Earned, approved, and still waiting on the transfer — the state that has no
 * home in either Stripe balance and so must be stated by us or by nobody.
 */
export const isAwaitingTransfer = (job: MoneyJob): boolean =>
  job.status === "completed" &&
  !!job.payment_status &&
  AWAITING_TRANSFER_PAYMENT_STATUSES.includes(
    job.payment_status as (typeof AWAITING_TRANSFER_PAYMENT_STATUSES)[number],
  );

/**
 * F266a (owner 11-11 ~2:10 PM): the Money page's one stack, "On its way / Waiting for approval / Held in a dispute".
 * Definitions (decided by recommendation, DECISIONS-FOR-OWNER-1111.md "## Builder 3"), all over the Money tab's own
 * read (useProfileEarnings) and priced as comingToYou prices "On its way" (sumHelperTakeHomeDollars, the Helpr's
 * take-home), so the three cannot disagree with the rest of the page:
 *  - Held in a dispute: the poster's payment is still held (payment_status 'escrow') and the job is disputed
 *    (status 'disputed', or an active dispute not resolved yet: reviewWindow.ts's rule).
 *  - Waiting for approval: still held, not in a dispute, the Helpr marked it done (helper_completed_at) and the
 *    poster has not approved it (no poster_completed_at), on a job still under way (in_progress / pending_approval /
 *    accepted). A job sent back for changes (revision_requested) is the Helpr's move, so it is not counted.
 * The one-time setup fee comes off "On its way" (comingToYou); these two show the full take-home.
 */
type StackJob = MoneyJob & {
  helper_completed_at?: string | null;
  poster_completed_at?: string | null;
  has_active_dispute?: boolean | null;
  dispute_resolved_at?: string | null;
};
export const isHeldInDispute = (j: StackJob): boolean =>
  j.payment_status === "escrow" && (j.status === "disputed" || (j.has_active_dispute === true && !j.dispute_resolved_at));
const AWAITING_SIGN_OFF_JOB_STATUSES: readonly string[] = ["in_progress", "pending_approval", "accepted"];
export const isWaitingForApproval = (j: StackJob): boolean =>
  j.payment_status === "escrow" &&
  !isHeldInDispute(j) &&
  !!j.helper_completed_at &&
  !j.poster_completed_at &&
  AWAITING_SIGN_OFF_JOB_STATUSES.includes(j.status);
/**
 * FTU-1736 (audit 12-16): a Helpr hired and working saw "$0.00 · Nothing on its way yet" while the job card said their
 * pay was held. Held for a job in progress: the poster's payment is held, the Helpr is booked or at work and has not
 * marked it done yet (that is Waiting for approval), and there is no dispute. Display only; no money moves on it.
 */
export const isHeldInProgress = (j: StackJob): boolean =>
  j.payment_status === "escrow" &&
  !isHeldInDispute(j) &&
  !j.helper_completed_at &&
  !j.poster_completed_at &&
  AWAITING_SIGN_OFF_JOB_STATUSES.includes(j.status);
export function moneyStack(
  jobs: readonly (HelperEarningsJob & StackJob)[],
  feeFallbackPercent: number,
): { waitingCents: number; disputeCents: number; inProgressCents: number } {
  const cents = (set: readonly HelperEarningsJob[]) => Math.round(sumHelperTakeHomeDollars(set, feeFallbackPercent, 0) * 100);
  return {
    waitingCents: cents(jobs.filter(isWaitingForApproval)),
    disputeCents: cents(jobs.filter(isHeldInDispute)),
    inProgressCents: cents(jobs.filter(isHeldInProgress)),
  };
}

/**
 * The one-time setup fee (Q753) still to come out of a set of jobs: the fee
 * while any of them awaits its transfer (the server takes it from a payout
 * that has not happened), else 0. A set of settled rows never pays it again,
 * and the giveaway's payout never takes it (owner 2026-10-30).
 */
export const firstPayoutFeeDueFrom = (jobs: readonly MoneyJob[], firstPayoutFeeDollars: number): number =>
  jobs.some((j) => isAwaitingTransfer(j) && !isGiveawayFixedPayJob(j)) ? firstPayoutFeeDollars : 0;

/**
 * Q1272 (8) / Q1273: what a set of earned jobs is worth, where a job already
 * PAID OUT counts what was transferred (payout_transfers.amount_cents, the
 * Helpr's own live rows), not its computed take-home. The one transfer that
 * bore the one-time setup fee therefore reads the fee lower, so "total earned"
 * matches what landed; the rest are computed as before, losing the fee once
 * while it is still owed.
 */
export function earnedDollarsWithLedger(
  jobs: readonly (HelperEarningsJob & MoneyJob & { id: string })[],
  feeFallbackPercent: number,
  firstPayoutFeeDollars: number,
  ledger: LedgerRows,
): number {
  const { transferred } = transferredByJob(ledger);
  const rest = jobs.filter((j) => !transferred.has(j.id));
  const paidOut = jobs.reduce((s, j) => s + (transferred.get(j.id) ?? 0), 0) / 100;
  return paidOut + sumHelperTakeHomeDollars(rest, feeFallbackPercent, firstPayoutFeeDueFrom(rest, firstPayoutFeeDollars));
}

/**
 * Dollars that have really gone out: the transfer ledger alone, so a job still "Coming to you" counts for nothing
 * (JOBS2-40: "You've crossed $1,000" on an account whose page said "$909.00 Coming to you. Add your payout account").
 */
export function paidOutDollars(ledger: LedgerRows): number {
  let cents = 0;
  for (const kept of transferredByJob(ledger).transferred.values()) cents += kept;
  return cents / 100;
}

type LedgerRows = readonly (Pick<PayoutLedgerRow, "job_id" | "amount_cents" | "status"> & { metadata?: unknown })[] | null | undefined;

/**
 * The SAME per-job figures earnedDollarsWithLedger sums, for a breakdown that
 * must add up to it (Money > More insights, owner 2026-10-21: the category bars
 * summed to $804 while Earned said $802). Each job is what was transferred, or
 * its computed take-home; `feeOwed` is the one-time setup fee still coming off
 * (once), so sum(byJob) - feeOwed === earnedDollarsWithLedger.
 */
export function earnedByJob(
  jobs: readonly (HelperEarningsJob & MoneyJob & { id: string })[],
  feeFallbackPercent: number,
  firstPayoutFeeDollars: number,
  ledger: LedgerRows,
): { byJob: Map<string, number>; feeOwed: number } {
  const { transferred } = transferredByJob(ledger);
  const byJob = new Map<string, number>();
  for (const j of jobs) byJob.set(j.id, transferred.has(j.id) ? (transferred.get(j.id) ?? 0) / 100 : helperTakeHomeDollars(j, feeFallbackPercent));
  const rest = jobs.filter((j) => !transferred.has(j.id));
  const restSum = rest.reduce((s, j) => s + (byJob.get(j.id) ?? 0), 0);
  const due = firstPayoutFeeDueFrom(rest, firstPayoutFeeDollars);
  // The fee comes off at most what is still owed (netAfterFirstPayoutFee floors at 0).
  return { byJob, feeOwed: Math.min(due, Math.max(0, restSum)) };
}

function transferredByJob(ledger: LedgerRows): { transferred: Map<string, number> } {
  const transferred = new Map<string, number>();
  for (const t of ledger ?? []) {
    if (!t.job_id || t.status === "failed") continue;
    // A REVERSED row keeps what was not taken back: transferReversed stamps the
    // cumulative metadata.amount_reversed_cents (a crew pro-rata clawback is
    // partial). A won dispute's re-pay is its own paid row. (Second
    // lh-money-escrow review of Q1272: a reversed row used to fall back to
    // the full computed take-home.)
    const reversed = t.status === "reversed"
      ? Math.max(0, Number((t.metadata as { amount_reversed_cents?: number } | null)?.amount_reversed_cents ?? t.amount_cents ?? 0))
      : 0;
    const kept = Math.max(0, Number(t.amount_cents ?? 0) - reversed);
    transferred.set(t.job_id, (transferred.get(t.job_id) ?? 0) + kept);
  }
  return { transferred };
}

/**
 * COMING TO YOU: approved jobs whose transfer has not fired yet
 * (isAwaitingTransfer), at what will land: the Helpr's take-home, less the
 * one-time setup fee while it is still owed (Q753). The Money tab's "Approved —
 * reaches your wallet" line and Home's "Coming to you" tile both read this, so
 * they cannot disagree.
 *
 * `at` is the soonest `payout_scheduled_at` STILL AHEAD of `now` (when the
 * money reaches the Stripe wallet), never a passed one: a row stays
 * payout_pending past its date when the Helpr has no payout account or is on a
 * payout hold (process-scheduled-payouts), and "reaches your wallet Sat, Oct
 * 17" on the 20th is false (lh-money-escrow review, 2026-10-20). `overdue` says
 * some row's date has passed; `severalDates` that the rows arrive on more than
 * one day, so the date is the FIRST arrival, not all of it.
 */
export function comingToYou(
  jobs: readonly (HelperEarningsJob & MoneyJob & { payout_scheduled_at?: string | null })[],
  feeFallbackPercent: number,
  firstPayoutFeeDollars: number,
  now: number = Date.now(),
): { cents: number; at: string | null; overdue: boolean; severalDates: boolean } {
  const releasing = jobs.filter(isAwaitingTransfer);
  const cents = Math.round(
    sumHelperTakeHomeDollars(releasing, feeFallbackPercent, firstPayoutFeeDueFrom(releasing, firstPayoutFeeDollars)) * 100,
  );
  const dated = releasing.map((j) => j.payout_scheduled_at).filter((d): d is string => !!d && Number.isFinite(Date.parse(d)));
  const ahead = dated.filter((d) => Date.parse(d) > now).sort((x, y) => Date.parse(x) - Date.parse(y));
  const days = new Set(dated.map((d) => new Date(d).toDateString()));
  return { cents, at: ahead[0] ?? null, overdue: dated.length > ahead.length, severalDates: days.size > 1 || (dated.length > 0 && dated.length < releasing.length) };
}
