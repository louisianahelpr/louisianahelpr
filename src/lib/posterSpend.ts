import { posterPaidDollars, type PosterChargedJob } from "@/lib/posterJobCost";
import { tipChargeBreakdown } from "../../supabase/functions/_shared/tipFees";
import { stripeProcessingCostCents } from "../../supabase/functions/_shared/stripeFees";
import { cardCostFeeCents } from "@/lib/refundAmount";

/**
 * WHAT A POSTER REALLY SPENT on the jobs they posted: what left their card,
 * less what came back to it (owner, 2026-10-04: "Fix Spent first" — the Spent
 * total counted a $50 job that was closed with no payment; 2026-10-05, on the
 * screenshots: tips and cancellation fees COUNT, "everything that actually
 * left the poster's card").
 *
 * The Money tab's Spent total and its "Jobs you paid for" list are BOTH built
 * from spentRows() below, so the total is always the sum of the rows. One row
 * per job the poster has ever posted that kept any of their money (whatever its
 * status: money held in escrow on an open or in-progress job has left the card
 * too), with that job's tips in it; a paid tip whose job is not in the list gets
 * a row of its own.
 *
 * Read from the columns and ledgers the money path writes, never re-derived:
 *  - The job charge: posterPaidDollars() (posterJobCost.ts — budget +
 *    customer_fee_amount + urgent_fee + sales_tax_amount +
 *    onboarding_fee_amount, the line items create-payment bills), counted
 *    only when a card was actually charged:
 *    a Stripe PaymentIntent on the job AND a payment_status that means the
 *    money was collected. A job closed with no payment (payment_status
 *    'cancelled'/'unpaid'/'abandoned'/'failed', no PI) cost nothing.
 *  - A gift card: redeem_gift_card applies min(budget + urgent_fee, gift) to
 *    the job (plus the stamped service fee, customer_fee_amount, on a
 *    poster-fee job: poster_fee_flat_cents set, Q2263) and the card pays only
 *    the rest, so that much is not card spend.
 *    A job the gift covered in full has no PI and counts $0.
 *  - Refunds: the payment_refunds ledger (one row per Stripe refund; written
 *    by charge.refunded, create-payment, execute-dispute-split,
 *    void-cancelled-payments, process-scheduled-payouts, and checked against
 *    Stripe by money-reconciliation). A job's refunds are its rows whose
 *    PaymentIntent is the job's (or unrecorded); a tip's are the rows on the
 *    tip's PaymentIntent. Kept = charged − refunded. A partial refund shows what
 *    was kept; a full refund (a ledgered refund of the whole charge) STAYS as a
 *    $0 row marked refundedInFull (AUD31-55, lead decision 2026-10-31: "Refunded
 *    in full", $0 net, the total counts net so list and total agree).
 *  - A CANCELLED job: the same rule, charged − refunded. Both cancel doors
 *    refund the capture less what is kept and write a payment_refunds row:
 *    create-payment's cancel_escrow (less the non-refundable service fee) and
 *    void-cancelled-payments (less the cancellation fee and the service fee)
 *    both end 'refunded' (Q86: cancel_escrow ended 'cancelled' before
 *    2026-10-07, so older rows still carry that label). A 'cancelled' job
 *    whose PaymentIntent was never captured (void-cancelled-payments cancels
 *    the hold) has no refund row and no charged fee, and counts $0. On the old
 *    uncaptured-hold path void-cancelled-payments captured ONLY the fee (no
 *    refund row, cancellation_fee_status 'charged'): that job counts its
 *    cancellation_fee, capped at the charge (since Q1345 the cron stamps
 *    the cancellation fee it captured there; older rows carry the
 *    client-written figure), PLUS the crew block fees captured with it
 *    (Q1736: every crew_block_fees row but a void one, read through
 *    poster_crew_block_fee_cents, the sum the capture used).
 *  - A 'refunded' status with no ledger rows and no charged cancellation fee
 *    counts $0: the status is the stronger claim that the money went back.
 *  - A card chargeback: payment_status 'chargeback' counts $0 — the poster's
 *    bank has pulled the money back. If the platform wins the dispute,
 *    charge.dispute.closed restores the status and the job counts again.
 *  - Tips: a separate charge in `tips` (pending/paid/failed). Only 'paid'
 *    counts, at what the card was charged: the tip PLUS its card-processing
 *    fee (create-payment's tip action and auto-tip-charge bill
 *    tipChargeBreakdown(tip).chargeCents; tips.amount stores only the tip, so
 *    a $3 tip charged $3.40), less any refund ledgered on the tip's
 *    PaymentIntent. Manual tips get tips.stripe_payment_intent_id when their
 *    checkout completes (checkoutSessionCompleted, Q1344), so a refund or
 *    chargeback of one is matched like an auto tip's.
 *
 * Recurring visits are job rows of their own, so they count like any job.
 * The one-time account setup fee COUNTS (owner, 2026-10-12, Q1346), on the job
 * whose checkout kept it (jobs.onboarding_fee_amount, stamped by
 * stripe-webhook). Since Q1674 (owner, 2026-10-12) a cancel or refund keeps
 * it ("paid and done"), so charged - refunded includes it.
 * NOT HERE: job boosts are a purchase of their own (owner 2026-12-30: they
 * show in Receipts and Spent, src/lib/declutter/cardExtras.ts), as gift cards
 * are (src/lib/giftPurchases.ts). Subscriptions are still out.
 */

/** payment_status values under which the job's charge was collected. */
export const CHARGED_PAYMENT_STATUSES = ["escrow", "payout_pending", "released", "refunded", "cancelling"] as const;

export interface PosterSpendJob extends PosterChargedJob {
  id: string;
  payment_status: string | null;
  stripe_payment_intent_id: string | null;
  /** Fee kept on a cancellation (client estimate; the server recomputes it when it moves money). */
  cancellation_fee?: number | null;
  /** 'charged' once void-cancelled-payments kept a cancellation fee. */
  cancellation_fee_status?: string | null;
  /** Set on a poster-fee job (jobs_poster_fee): redeem_gift_card's gift then also covers customer_fee_amount (Q2263). */
  poster_fee_flat_cents?: number | null;
}

export interface PosterRefundRow {
  job_id: string | null;
  amount_cents: number;
  stripe_payment_intent_id?: string | null;
  /** Which path wrote the refund (payment_refunds.source). */
  source?: string | null;
}

/** One of the poster's jobs and the crew block fees owed on it (poster_crew_block_fee_cents, Q1736). */
export interface PosterBlockFeeRow {
  job_id: string;
  fee_cents: number;
}

export interface PosterGiftRow {
  job_id: string | null;
  amount: number;
}

export interface PosterTipRow {
  id: string;
  job_id: string | null;
  amount: number;
  payment_status: string | null;
  stripe_payment_intent_id: string | null;
  created_at?: string | null;
}

const cents = (dollars: number) => Math.round(dollars * 100);

/** A refund on another PaymentIntent than the job's own (a tip's) is not this charge; the tip's refunds come off the tip. */
const refundIsForJobCharge = (r: PosterRefundRow, jobPi: ReadonlyMap<string, string | null>): boolean => {
  const own = r.job_id ? jobPi.get(r.job_id) : null;
  return !(r.stripe_payment_intent_id && own && r.stripe_payment_intent_id !== own);
};

/** What came back to the card for each job's own charge, in cents (payment_refunds). Home history and the year in review read it too (PRO-06). */
export function refundedCentsByJob(jobs: readonly { id: string; stripe_payment_intent_id: string | null }[], refunds: readonly PosterRefundRow[]): Map<string, number> {
  const jobPi = new Map(jobs.map((j) => [j.id, j.stripe_payment_intent_id]));
  const out = new Map<string, number>();
  for (const r of refunds) if (r.job_id && refundIsForJobCharge(r, jobPi)) out.set(r.job_id, (out.get(r.job_id) ?? 0) + (r.amount_cents ?? 0));
  return out;
}

/** Card cents the poster kept paying for one job's own charge (0 when nothing was spent). */
export function posterSpentCents(job: PosterSpendJob, refundedCents: number, giftDollars: number, blockFeeCents = 0): number {
  if (!job.stripe_payment_intent_id) return 0;
  // 'cancelled' with a PaymentIntent is either cancel_escrow's refunded capture
  // (a refund row; what was withheld is spent) or a hold that was never
  // captured (no refund row, no fee charged: nothing spent).
  const cancelledAfterCapture =
    job.payment_status === "cancelled" && (refundedCents > 0 || job.cancellation_fee_status === "charged");
  if (!cancelledAfterCapture && !(CHARGED_PAYMENT_STATUSES as readonly string[]).includes(job.payment_status ?? "")) return 0;
  // The most a gift paid on this job: redeem_gift_card's v_cost_cents (budget + urgent, plus the service fee on a
  // poster-fee job, Q2263).
  const posterFeeCents = job.poster_fee_flat_cents != null ? cents(job.customer_fee_amount ?? 0) : 0;
  const workCents = cents((job.budget ?? 0) + (job.urgent_fee ?? 0)) + posterFeeCents;
  const giftCents = Math.min(workCents, Math.max(0, cents(giftDollars)));
  const chargedCents = Math.max(0, cents(posterPaidDollars(job)) - giftCents);
  if (job.payment_status === "refunded" && refundedCents <= 0) {
    // Uncaptured-hold cancellation: only the fees were captured, nothing
    // refunded: the cancellation fee and the crew's block fees (Q1736).
    if (job.cancellation_fee_status === "charged") {
      return Math.min(chargedCents, Math.max(0, cents(job.cancellation_fee ?? 0)) + Math.max(0, Math.round(blockFeeCents) || 0));
    }
    return 0;
  }
  return Math.max(0, chargedCents - Math.max(0, refundedCents));
}

/** Card cents the poster kept paying for one tip (0 unless it was paid). */
export function tipSpentCents(tip: PosterTipRow, refundedCents: number): number {
  if (tip.payment_status !== "paid") return 0;
  const charged = tipChargeBreakdown(cents(tip.amount ?? 0)).chargeCents;
  return Math.max(0, charged - Math.max(0, refundedCents));
}

export interface SpentRow<J> {
  /** The job, or null for a paid tip whose job is not in the list. */
  job: J | null;
  /** That tip, when `job` is null. */
  tip: PosterTipRow | null;
  /** Everything kept for this row: the job's charge plus its tips. */
  cents: number;
  /** The tips part of `cents`. */
  tipCents: number;
  /**
   * AUD31-55: the tips themselves (what was given, without the card part that rides on a tip's charge), for the
   * row's "includes $X tip" words: a $20 tip read "includes $20.91 tip". Members never see a fee name or figure.
   */
  tipGivenCents: number;
  /** Refunds ledgered against the job's own charge (0 for a tip row). */
  refundedCents: number;
  /** True when an admin refund (admin_refund_general) is among them. */
  adminRefunded: boolean;
  /** AUD31-55: the job's own charge came back in full (a ledgered refund, nothing kept): the row stays at its net. */
  refundedInFull: boolean;
}

/**
 * The jobs the poster really paid for, each with the cents they kept paying
 * (charge + tips), in the input order, then any orphan tips. Rows that cost
 * nothing are left out, except a job whose charge was refunded in full (AUD31-55:
 * it stays, at $0), so the Spent list and the Spent total (the sum of these
 * rows) can never disagree.
 */
export function spentRows<J extends PosterSpendJob>(
  jobs: readonly J[],
  refunds: readonly PosterRefundRow[],
  gifts: readonly PosterGiftRow[],
  tips: readonly PosterTipRow[] = [],
  blockFees: readonly PosterBlockFeeRow[] = [],
): SpentRow<J>[] {
  const blockFeeByJob = new Map<string, number>();
  for (const b of blockFees) if (b.job_id) blockFeeByJob.set(b.job_id, (blockFeeByJob.get(b.job_id) ?? 0) + (Number(b.fee_cents) || 0));
  const refundedByPi = new Map<string, number>();
  for (const r of refunds) {
    if (r.stripe_payment_intent_id) refundedByPi.set(r.stripe_payment_intent_id, (refundedByPi.get(r.stripe_payment_intent_id) ?? 0) + (r.amount_cents ?? 0));
  }
  const jobPi = new Map(jobs.map((j) => [j.id, j.stripe_payment_intent_id]));
  const refundedByJob = refundedCentsByJob(jobs, refunds);
  const adminRefundedJobs = new Set<string>();
  for (const r of refunds) if (r.job_id && r.source === "admin_refund_general" && refundIsForJobCharge(r, jobPi)) adminRefundedJobs.add(r.job_id);
  const giftByJob = new Map<string, number>();
  for (const g of gifts) if (g.job_id) giftByJob.set(g.job_id, (giftByJob.get(g.job_id) ?? 0) + (g.amount ?? 0));
  const tipCentsByJob = new Map<string, number>();
  const tipGivenByJob = new Map<string, number>();
  const orphanTips: { tip: PosterTipRow; cents: number; given: number }[] = [];
  const jobIds = new Set(jobs.map((j) => j.id));
  for (const t of tips) {
    const c = tipSpentCents(t, t.stripe_payment_intent_id ? refundedByPi.get(t.stripe_payment_intent_id) ?? 0 : 0);
    if (c <= 0) continue;
    const given = Math.min(c, Math.max(0, cents(t.amount ?? 0)));
    if (t.job_id && jobIds.has(t.job_id)) {
      tipCentsByJob.set(t.job_id, (tipCentsByJob.get(t.job_id) ?? 0) + c);
      tipGivenByJob.set(t.job_id, (tipGivenByJob.get(t.job_id) ?? 0) + given);
    } else orphanTips.push({ tip: t, cents: c, given });
  }
  const rows: SpentRow<J>[] = [];
  for (const job of jobs) {
    const tipCents = tipCentsByJob.get(job.id) ?? 0;
    const refundedCents = refundedByJob.get(job.id) ?? 0;
    const kept = posterSpentCents(job, refundedCents, giftByJob.get(job.id) ?? 0, blockFeeByJob.get(job.id) ?? 0);
    const c = kept + tipCents;
    // AUD31-55: charged (a PaymentIntent under a collected or cancelled status) and the refunds ledgered against it
    // took back the whole charge. A chargeback, a voided hold or a 'refunded' status with no refund row is not this.
    const refundedInFull = kept === 0 && refundedCents > 0 && !!job.stripe_payment_intent_id &&
      ((CHARGED_PAYMENT_STATUSES as readonly string[]).includes(job.payment_status ?? "") || job.payment_status === "cancelled");
    if (c > 0 || refundedInFull) rows.push({ job, tip: null, cents: c, tipCents, tipGivenCents: tipGivenByJob.get(job.id) ?? 0, refundedCents, adminRefunded: adminRefundedJobs.has(job.id), refundedInFull });
  }
  for (const o of orphanTips) rows.push({ job: null, tip: o.tip, cents: o.cents, tipCents: o.cents, tipGivenCents: o.given, refundedCents: 0, adminRefunded: false, refundedInFull: false });
  return rows;
}

/** The Spent total: the sum of spentRows(), in cents. */
export const spentTotalCents = (rows: readonly { cents: number }[]) => rows.reduce((s, r) => s + r.cents, 0);

/**
 * The receipt line for a job that carried the one-time setup fee (owner,
 * 2026-10-12, Q1674: kept on a cancel or refund, "paid and done"). Read from
 * the MONEY, not the status (lh-money-escrow review): no refund = the charge
 * includes it; a refund that left at least the fee on the charge = it was
 * kept; a refund that took it back too (before Q1674) = no line. Empty for
 * every job with no fee.
 */
export function setupFeeReceiptNote(
  job: PosterChargedJob & { onboarding_fee_amount?: number | null; dispute_status?: string | null; platform_fee_percent?: number | string | null },
  refundedCents: number,
  adminRefunded = false,
): string {
  const feeCents = cents(Number(job.onboarding_fee_amount ?? 0));
  if (!Number.isFinite(feeCents) || feeCents <= 0) return "";
  const amount = `$${(feeCents / 100).toFixed(2)}`;
  if (!(refundedCents > 0)) return ` · includes ${amount} one-time account setup fee`;
  // What every refund path keeps BESIDES the setup fee: a cancel keeps the
  // service fee (floored at Stripe's cost), a dispute refund only Stripe's
  // cost. The fee was kept when what stayed on the card covers both; the two
  // real first jobs refunded before Q1674 kept only the service fee, so they
  // get no line (lh-money-escrow review).
  const chargedCents = cents(posterPaidDollars(job));
  const stripeCents = stripeProcessingCostCents(chargedCents);
  // An admin's full refund keeps the CARD fee as well as the setup fee (owner,
  // 2026-10-14: "if admin refunds we keep the fee also"; it used to keep only
  // the setup fee, owner 2026-10-12, Q1674 review N2). The card fee it keeps is
  // max(cardCostFeeCents(job), Stripe's real fee) (create-payment
  // admin_refund_general, _shared/refundAmount.ts); the client cannot read
  // Stripe's real fee, so it counts the part it can know: the card cost the
  // poster paid on a no-service-fee job (platform_fee_percent 0), and nothing
  // on a legacy 12% job (owner pop-up 2026-10-14: an admin refund never keeps
  // the old 12%). No admin refund on prod predates this with a setup fee
  // (measured 2026-10-14: 11 admin_refund_general rows, all is_seed, none on a
  // job with onboarding_fee_amount).
  const otherKeptCents = adminRefunded ? cardCostFeeCents(job) : job.dispute_status ? stripeCents : Math.max(cents(job.customer_fee_amount ?? 0), stripeCents);
  return chargedCents - refundedCents + 1 >= feeCents + otherKeptCents ? ` · ${amount} one-time account setup fee kept (not refundable)` : "";
}

/**
 * HELD FOR YOU (spec v2 §5.3, board 51): money the poster paid that waits on
 * THEIR confirmation. A hired job (accepted, in progress, or sent back for a
 * revision) whose charge sits in escrow. A disputed job's money waits on the
 * dispute, an open job's on a hire or a cancel, so neither counts.
 */
const HELD_UNTIL_CONFIRM_STATUSES = ["accepted", "in_progress", "revision_requested"] as const;

/**
 * What the card was charged for each such job (board 29: "$103.04 held until
 * the job is done"), read off spentRows(): the job's own charge less refunds
 * and gift-card cover. A tip is its own charge, paid straight to the Helpr, so
 * it is never held. The one-time setup fee is not held either: it is kept the
 * moment checkout completes and no cancel, refund or dispute returns it
 * (Q1674), so nothing about it waits on the poster (lead, 2026-10-20, on the
 * lh-money-escrow review). Jobs that held nothing on the card are not counted.
 */
export function heldForYou<J extends PosterSpendJob & { status: string }>(rows: readonly SpentRow<J>[]): { cents: number; jobs: number } {
  let cents = 0;
  let jobs = 0;
  for (const { held } of heldRows(rows)) {
    cents += held;
    jobs += 1;
  }
  return { cents, jobs };
}

/** The held jobs themselves, each with the cents held for it (heldForYou's own rule, one place). */
export function heldRows<J extends PosterSpendJob & { status: string }>(rows: readonly SpentRow<J>[]): { job: J; held: number }[] {
  const out: { job: J; held: number }[] = [];
  for (const r of rows) {
    if (!r.job || r.job.payment_status !== "escrow") continue;
    if (!(HELD_UNTIL_CONFIRM_STATUSES as readonly string[]).includes(r.job.status)) continue;
    const setupFeeCents = Math.max(0, Math.round(Number(r.job.onboarding_fee_amount ?? 0) * 100) || 0);
    const held = r.cents - r.tipCents - setupFeeCents;
    if (held > 0) out.push({ job: r.job, held });
  }
  return out;
}

/**
 * AUD31-55: a row whose job's own charge was partly refunded says how much came back (" · $25.00 refunded"); one
 * refunded in full says so (" · Refunded in full", its figure is the $0 net).
 */
export function refundedReceiptNote(r: Pick<SpentRow<unknown>, "job" | "refundedCents"> & { refundedInFull?: boolean }): string {
  if (r.job && r.refundedInFull) return " · Refunded in full";
  return r.job && r.refundedCents > 0 ? ` · $${(r.refundedCents / 100).toFixed(2)} refunded` : "";
}

/**
 * FTU-0666: a job receipt with no refund showed only its total ("Total $57.00") while the Spent row said "includes
 * $5.00 tip · includes $2.00 one-time setup fee". Its lines: Job (the rest of the charge: the price with any included
 * service fee folded in, never named, owner 2026-10-25), Tax (sales_tax_amount), Tip (the tips part of the row, as
 * jobRefundLines labels it) and One-time account setup fee (onboarding_fee_amount). They add up to r.cents, the card
 * charge, to the cent. Undefined when there is nothing to break down, when a refund has its own lines
 * (jobRefundLines), or when the parts do not fit the charge (a gift card covered part of it): the total alone then.
 */
/**
 * MOQ-10 (audit 12-27): a tip's own charge carries its card cost, so the line (what the card paid, $3.40) is not the
 * tip that was given ($3.00, which the row above says). The words say why; no fee figure is named (AUD31-55).
 */
const tipLine = (r: { tipCents: number; tipGivenCents?: number }) =>
  ({ label: r.tipGivenCents !== undefined && r.tipGivenCents < r.tipCents ? "Tip, with its card cost" : "Tip", cents: Math.max(0, r.tipCents) });

export function jobReceiptLines(r: {
  job: { sales_tax_amount?: number | null; onboarding_fee_amount?: number | null } | null;
  cents: number;
  tipCents: number;
  tipGivenCents?: number;
  refundedCents: number;
}): { label: string; cents: number }[] | undefined {
  if (!r.job || r.refundedCents > 0 || r.cents <= 0) return undefined;
  const part = (v: number | null | undefined) => Math.max(0, cents(Number(v ?? 0)) || 0);
  const tax = part(r.job.sales_tax_amount);
  const fee = part(r.job.onboarding_fee_amount);
  const tip = Math.max(0, r.tipCents);
  if (tax === 0 && fee === 0 && tip === 0) return undefined;
  const jobPart = r.cents - tip - tax - fee;
  if (jobPart <= 0) return undefined;
  const lines = [{ label: "Job", cents: jobPart }];
  if (tax > 0) lines.push({ label: "Tax", cents: tax });
  if (tip > 0) lines.push(tipLine(r));
  if (fee > 0) lines.push({ label: "One-time account setup fee", cents: fee });
  return lines;
}

/**
 * F089 (owner UI audit 2026-11-09, data): a part-refunded job showed "Cancelled · $100.00 refunded" and a bare rust
 * "$12.00", which read as a $12 charge with no reason. Measured on prod: job 5d43debf charged $112.00 (price + the
 * pre-F3 service fee), expired with nobody hired, and void-cancelled-payments refunded $100.00, so $12.00 is what the
 * card kept. The figure stays (no amount changes); it is captioned "You paid" and opens to Charged / Refunded / Tip /
 * You paid, with the owner-approved line (2026-11-09) "Card processing cost isn't refunded." when nothing was ruled
 * the poster's fault (no cancellation fee). Guard: src/test/helpDisputeRuleOneVoice.test.ts + the Receipts test.
 */
export function jobRefundLines(r: { cents: number; refundedCents: number; tipCents: number; tipGivenCents?: number }): { label: string; cents: number }[] | undefined {
  if (r.refundedCents <= 0 || r.cents <= 0) return undefined;
  const jobKept = r.cents - r.tipCents;
  const lines = [
    { label: "Charged", cents: jobKept + r.refundedCents },
    { label: "Refunded", cents: -r.refundedCents },
  ];
  if (r.tipCents > 0) lines.push(tipLine(r));
  return lines;
}
