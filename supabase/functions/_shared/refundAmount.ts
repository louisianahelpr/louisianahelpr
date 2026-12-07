// refundAmount — THE one definition of how much of a charge a refund returns
// to the person who paid it, for every Stripe refund path in the edge runtime.
//
// OWNER DECISION, 2026-10-14: "if admin refunds we keep the fee also. we
// should never absorb any fee." Stripe keeps its processing fee on every
// captured charge and never returns it on a refund, so EVERY refund returns
// what was paid less that card fee (and less a first job's one-time $2 setup
// fee, which is "paid and done": Q1346/Q1674).
//
// TAX ON WHAT WE KEEP (owner pop-up 2026-10-18, Q2082 (a), "J3"): the sales
// tax that sits on a kept part (the card fee, a late-cancel fee paid to the
// Helpr, crew block fees, the setup fee) is kept from the refund too; we never
// pay it. Stripe Tax reverses a refund's tax in PROPORTION to what it returns
// (a Checkout charge's refund, and our flat-amount reversal of a recurring
// visit's Tax API transaction: Stripe docs "Partially refund a sale by a flat
// amount"), so the tax left collected on a charge is tax x kept / captured. A
// refund that keeps K therefore also keeps K x tax / (captured - tax): then
// the tax Stripe leaves collected is exactly the extra amount kept (proof in
// src/test/refundKeepsTaxOnKeptAmounts.test.ts). The rest of the tax comes
// back with the refund, as before.
//
// The ONE exception (same decision, asked twice, same answer): a refund caused
// by OUR OWN mistake goes back IN FULL, card fee included. Those call sites do
// not use this module; each carries an `own-mistake full refund (owner,
// 2026-10-14)` comment, and src/test/refundsKeepTheCardFee.test.ts holds every
// `stripe.refunds.create` in the edge functions to one or the other.
//
// Zero imports on purpose: the edge harness points at the real module, and the
// callers pass in the fee they read (`actualOrEstimatedFeeCents` from
// stripeFees.ts, which needs the PaymentIntent retrieved with
// `expand: ["latest_charge.balance_transaction"]`).

export interface RefundToPayerInput {
  /** What the charge captured, in cents (pi.amount_received). */
  capturedCents: number;
  /** Stripe's real fee on this charge (actualOrEstimatedFeeCents), in cents. */
  actualFeeCents: number;
  /**
   * The fee the payer was charged at checkout that this path keeps
   * (jobs.customer_fee_amount in cents), or 0. The card fee kept is the larger
   * of this and `actualFeeCents`, so the platform never keeps less than Stripe
   * took. A dispute path or an admin refund passes `cardCostFeeCents(job)`
   * here instead, which is never a legacy service fee.
   */
  customerFeeCents?: number;
  /** A first job's kept one-time setup fee (setupFeeKeptCents), in cents. */
  setupFeeCents?: number;
  /** Anything else this path keeps from the charge (a cancellation fee paid to the Helpr, crew block fees), in cents. */
  otherKeptCents?: number;
  /** What earlier refunds on this charge already returned, in cents. */
  alreadyRefundedCents?: number;
  /** A requested amount (an admin's partial refund), in cents; null/undefined = everything refundable. */
  requestedCents?: number | null;
  /**
   * The sales tax inside `capturedCents` (chargeTaxCents(pi)), in cents. The
   * tax on every kept part is kept too (owner, 2026-10-18, Q2082 (a)).
   * 0 / omitted = an untaxed charge, nothing extra kept.
   */
  taxCents?: number | null;
  /**
   * The part of `capturedCents` the tax was charged on, tax included, when it
   * is not the whole charge (a legacy recurring visit: its Stripe Tax
   * transaction holds the labor and its tax, not the card-cost fee). Only a
   * kept amount inside that part carries tax. Omitted = the whole capture.
   */
  taxBaseCents?: number | null;
  /**
   * The taxable price the tax was figured on, when the card took less of it (a gift-paid job taxed at the job
   * address: metadata.job_taxable_cents). The tax on a kept part is then kept x tax / this, the job's real rate,
   * not tax / (capture - tax), which over-kept tax on a gift-reduced card (review of ddfb06a83 #2).
   */
  taxableCents?: number | null;
}

export interface RefundToPayerResult {
  /** What to send to Stripe now, in cents (0 = send nothing). */
  refundCents: number;
  /** The card fee kept: max(customerFeeCents, actualFeeCents). */
  feeKeptCents: number;
  /** The setup fee kept. */
  setupKeptCents: number;
  /** Card fee + setup fee: what is never refundable on this charge. */
  nonRefundableCents: number;
  /** The sales tax on the kept parts (taxOnKeptCents), also kept: the refund notice names it. */
  taxKeptCents: number;
  /** The most this charge can ever return: captured less fee, setup, other kept amounts and the tax on them (before earlier refunds). */
  ceilingCents: number;
  /** What is still refundable after earlier refunds: ceiling less already refunded. */
  remainingCents: number;
}

function cents(n: number | null | undefined): number {
  const v = Math.round(Number(n ?? 0));
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * How much of a charge goes back to the payer. Never negative, never more than
 * what is still refundable, never the card fee.
 */
export function refundToPayerCents(i: RefundToPayerInput): RefundToPayerResult {
  const captured = cents(i.capturedCents);
  const feeKeptCents = Math.max(cents(i.customerFeeCents), cents(i.actualFeeCents));
  const setupKeptCents = cents(i.setupFeeCents);
  const nonRefundableCents = feeKeptCents + setupKeptCents;
  const keptCents = nonRefundableCents + cents(i.otherKeptCents);
  const taxBase = i.taxBaseCents == null ? captured : Math.min(captured, cents(i.taxBaseCents));
  const keptInBase = Math.max(0, keptCents - (captured - taxBase));
  const taxKeptCents = Math.min(Math.max(0, captured - keptCents), taxOnKeptCents({ keptCents: keptInBase, taxCents: i.taxCents ?? 0, capturedCents: taxBase, taxableCents: i.taxableCents }));
  const ceilingCents = Math.max(0, captured - keptCents - taxKeptCents);
  const remainingCents = Math.max(0, ceilingCents - cents(i.alreadyRefundedCents));
  const requested = i.requestedCents == null ? null : cents(i.requestedCents);
  const refundCents = requested == null ? remainingCents : Math.min(requested, remainingCents);
  return { refundCents, feeKeptCents, setupKeptCents, nonRefundableCents, taxKeptCents, ceilingCents, remainingCents };
}

/**
 * The sales tax on a kept part of a taxed charge (owner, 2026-10-18, Q2082
 * (a)): kept x tax / (captured - tax), rounded UP to the cent, so the tax
 * Stripe leaves collected on what we keep (tax x (kept + this) / captured) is
 * never more than this. 0 on an untaxed charge, a charge that kept nothing, or
 * a nonsense capture (tax >= captured). Never more than the tax itself.
 */
export function taxOnKeptCents(i: { keptCents: number; taxCents: number | null | undefined; capturedCents: number; taxableCents?: number | null }): number {
  const kept = cents(i.keptCents);
  const tax = cents(i.taxCents);
  const captured = cents(i.capturedCents);
  const taxable = cents(i.taxableCents);
  if (taxable > 0) return kept === 0 || tax === 0 ? 0 : Math.min(tax, Math.ceil((kept * tax) / taxable));
  if (kept === 0 || tax === 0 || captured <= tax) return 0;
  return Math.min(tax, Math.ceil((kept * tax) / (captured - tax)));
}

/**
 * JOB-455: the sales tax still kept after a FLAT refund of a taxed charge (an
 * agreed part refund, a Helpr Guarantee price refund). Stripe Tax spreads a
 * flat partial refund over the whole charge (Q1998, measured 2026-11-04: 40.00
 * of 109.00 reversed 3.30 of 9.00 tax), so the tax reversed is
 * round(tax x refund / captured) and the rest stays collected. 0 on an untaxed
 * charge or a nonsense capture; never more than the tax itself.
 */
export function flatRefundTaxKeptCents(taxCents: number | null | undefined, refundCents: number, capturedCents: number): number {
  const tax = cents(taxCents);
  const captured = cents(capturedCents);
  if (tax === 0 || captured === 0) return 0;
  const refund = Math.min(cents(refundCents), captured);
  return Math.max(0, tax - Math.round((tax * refund) / captured));
}

/**
 * JOB-455: the price the charge's sales tax was figured on, tax excluded:
 * metadata job_taxable_cents when the charge stamped it, else the capture less
 * the tax and the untaxed parts (a first job's setup fee: create-payment gives
 * it the non-taxable code; the labor, rush fee and service fee carry the
 * labor's code). 0 on a nonsense capture.
 */
export function chargeTaxableCents(i: { capturedCents: number; taxCents: number | null | undefined; untaxedCents: number; taxableCents?: number | null }): number {
  const taxable = cents(i.taxableCents);
  if (taxable > 0) return taxable;
  return Math.max(0, cents(i.capturedCents) - cents(i.taxCents) - cents(i.untaxedCents));
}

/**
 * JOB-455 (owner Q2082 (a): only the tax on KEPT parts is kept, the rest of the
 * tax comes back with the refund): a price-only refund (a Helpr Guarantee
 * claim) returns the price share plus the tax charged on it,
 * price + round(price x tax / taxable). The caller caps it at what the charge
 * can return. An untaxed charge, or one whose taxable price is unknown,
 * returns the price alone.
 */
export function priceRefundWithTaxCents(i: { priceCents: number; taxCents: number | null | undefined; taxableCents: number }): number {
  const price = cents(i.priceCents);
  const tax = cents(i.taxCents);
  const taxable = cents(i.taxableCents);
  if (price === 0 || tax === 0 || taxable === 0) return price;
  return price + Math.round((price * tax) / taxable);
}

/**
 * JOB-455: the amount Stripe spreads a flat refund's tax reversal over. A
 * Checkout (automatic_tax) charge: the whole capture (Q1998). A job-site (Tax
 * API) charge: its tax transaction's total, taxable + tax, which leaves out
 * the untaxed setup fee (stripe-webhook _visitTaxReversal reverses the refund
 * as a flat amount of that total). Never more than the capture.
 */
export function flatRefundTaxBaseCents(i: { metadata: Record<string, string> | null | undefined; capturedCents: number; taxCents: number | null | undefined; taxableCents: number }): number {
  const captured = cents(i.capturedCents);
  if (jobSiteTaxCents(i.metadata) === null) return captured;
  const base = cents(i.taxableCents) + cents(i.taxCents);
  return base > 0 ? Math.min(captured, base) : captured;
}

/**
 * The sales tax inside a PaymentIntent's charge, in cents, when it is known
 * without another Stripe read: the PI's own `amount_details.tax.total_tax_amount`
 * when it is above 0 (only API versions from 2025-10-29.clover return it; the
 * edge functions pin 2025-08-27.basil, whose AmountDetails has only `tip`,
 * read from stripe@18.5.0's types, lh-money-escrow review of 461a6b724 #2), else
 * `fallbackCents` (a recurring visit's stored tax_cents: a visit's tax is a Tax
 * API transaction, never on the PI), else 0. A Checkout charge is priced with
 * chargeTaxCentsFor below, which asks the Checkout Session.
 */
export function chargeTaxCents(
  pi: { amount_details?: unknown } | null | undefined,
  fallbackCents?: number | null,
): number {
  const t = (pi?.amount_details as { tax?: { total_tax_amount?: unknown } } | null | undefined)?.tax?.total_tax_amount;
  if (typeof t === "number" && Number.isFinite(t) && t > 0) return cents(t);
  return cents(fallbackCents);
}

/** metadata[job_taxable_cents] of a gift-paid job taxed at the job address (review of ddfb06a83 #2), or null. */
export function jobSiteTaxableCents(md: Record<string, string> | null | undefined): number | null {
  const raw = md?.job_taxable_cents;
  return jobSiteTaxCents(md) !== null && typeof raw === "string" && /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
}

/** JOB-455: whether a charge was taxed at the job address (a Stripe Tax API transaction, Q2083 b). */
export function jobSiteTaxed(md: Record<string, string> | null | undefined): boolean {
  return jobSiteTaxCents(md) !== null;
}

/** metadata[job_tax_cents] of a job taxed at the job address (Q2083 b), or null. */
function jobSiteTaxCents(md: Record<string, string> | null | undefined): number | null {
  const calc = md?.tax_calculation_id;
  const raw = md?.job_tax_cents;
  return typeof calc === "string" && calc.startsWith("taxcalc_") && typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : null;
}

/** The one Stripe read chargeTaxCentsFor needs, typed structurally (this module has no imports). */
export interface CheckoutSessionLister {
  checkout: {
    sessions: {
      list(p: { payment_intent: string; limit: number }): Promise<{ data?: Array<{ total_details?: { amount_tax?: number | null } | null; metadata?: Record<string, string> | null }> } | null | undefined>;
    };
  };
}

/**
 * The sales tax inside a Checkout charge, in cents: what the Checkout Session
 * that took it says it charged (`total_details.amount_tax`, the figure the
 * poster saw; a gift shortfall session prices its line untaxed, so it reads 0).
 * The PI's own figure wins when it is there (chargeTaxCents). No session, or a
 * read that fails, is 0: the refund then keeps no tax, the behaviour before
 * Q2082 (a), never more than the poster owes.
 */
export async function chargeTaxCentsFor(
  stripe: CheckoutSessionLister,
  pi: { id?: string | null; amount_details?: unknown; metadata?: Record<string, string> | null } | null | undefined,
): Promise<number> {
  const tax = await checkoutChargeTaxCents(stripe, pi);
  // A failed read keeps no tax (the old refund), never over-keeps the
  // poster's money; checkoutChargeTaxCents said so in the function log.
  return tax ?? 0;
}

/**
 * The Stripe Tax figure on a charge priced with automatic_tax (the legacy
 * path, and today's fallback when no job-site tax could be priced): 0 on a
 * charge taxed at the job address (its tax is read from job_tax_cents by
 * _shared/capturedEscrow.ts jobSiteTaxOnIntent), on an untaxed charge, and on
 * a failed Checkout Session read (logged). The payout caps take it off the
 * capture so the state's tax is never payout headroom; reading 0 leaves the
 * cap as it was before, never tighter than the capture.
 */
export async function automaticTaxCentsFor(
  stripe: CheckoutSessionLister,
  pi: { id?: string | null; amount_details?: unknown; metadata?: Record<string, string> | null } | null | undefined,
): Promise<number> {
  if (jobSiteTaxCents(pi?.metadata) !== null) return 0;
  const own = chargeTaxCents(pi);
  if (own > 0 || !pi?.id) return own;
  try {
    const page = await stripe.checkout.sessions.list({ payment_intent: pi.id, limit: 1 });
    const session = page?.data?.[0];
    if (jobSiteTaxCents(session?.metadata) !== null) return 0;
    return cents(session?.total_details?.amount_tax ?? 0);
  } catch (e) {
    console.warn(`[refundAmount] could not read the Checkout Session tax for ${pi.id}; the payout cap counts no tax`, e);
    return 0;
  }
}

/**
 * chargeTaxCentsFor, but a failed Checkout Session read is null, not 0: a
 * checker (money-reconciliation's under-refund ceiling) must call that job
 * unverified rather than grade it against a ceiling with no tax in it
 * (lh-money-escrow delta review of 2e397597d #2).
 */
export async function checkoutChargeTaxCents(
  stripe: CheckoutSessionLister,
  pi: { id?: string | null; amount_details?: unknown; metadata?: Record<string, string> | null } | null | undefined,
): Promise<number | null> {
  // Q2083 (b): a job taxed at the JOB ADDRESS charged its tax as its own
  // "Sales tax" line with automatic_tax off, so Stripe's tax fields read 0;
  // the figure create-payment charged rides on the PaymentIntent (and the
  // session) as job_tax_cents beside its taxcalc_ id. Read inline: this module
  // has no imports (same rule as _shared/jobTaxAddress.ts sessionJobTaxCents).
  const siteTax = jobSiteTaxCents(pi?.metadata);
  if (siteTax !== null) return siteTax;
  const own = chargeTaxCents(pi);
  if (own > 0 || !pi?.id) return own;
  try {
    const page = await stripe.checkout.sessions.list({ payment_intent: pi.id, limit: 1 });
    const session = page?.data?.[0];
    return jobSiteTaxCents(session?.metadata) ?? cents(session?.total_details?.amount_tax ?? 0);
  } catch (e) {
    console.warn(`[refundAmount] could not read the Checkout Session tax for ${pi.id}`, e);
    return null;
  }
}

/**
 * The fee a DISPUTE path or an ADMIN refund may keep besides Stripe's real
 * fee, in cents: only the CARD cost, never a service fee. Dispute paths: owner
 * rule via the lead, 2026-10-14 (a poster who WON a dispute is not charged a
 * legacy 12% service fee). Admin refunds (admin_refund_general): owner pop-up,
 * 2026-10-14 ~3 PM CT ("an admin full refund keeps ONLY the card fee, like
 * disputes, not the old 12%"). On a job priced after the no-service-fee change
 * (platform_fee_percent = 0, owner 2026-10-11) customer_fee_amount IS the card
 * cost the poster paid, so it counts; on a legacy job (platform_fee_percent > 0,
 * or unknown) it is a service fee and counts as 0, leaving Stripe's real fee as
 * what is kept. Example: a $100 legacy job with a $12 fee: the card fee
 * (~$3.55) is kept, not $12. A poster's own cancel (cancel_escrow) does NOT use
 * this: it uses posterCancelKeptFeeCents below.
 */
export function cardCostFeeCents(
  job: { customer_fee_amount?: number | string | null; platform_fee_percent?: number | string | null } | null | undefined,
): number {
  const pct = job?.platform_fee_percent;
  if (pct == null || pct === "" || Number(pct) !== 0) return 0;
  return cents(Math.round(Number(job?.customer_fee_amount ?? 0) * 100));
}

/**
 * The fee a POSTER's own cancel (create-payment cancel_escrow, the
 * void-cancelled-payments sweep) keeps besides Stripe's real fee, in cents.
 * Jobs poster-fee model (jobs.poster_fee_flat_cents set; owner-approved
 * wording 2026-10-18, Q2082 slice 4: "the poster gets back what they paid
 * (tax included) less the card-processing cost"): 0, so only Stripe's real
 * fee is kept and the rest of the 5% + 70c comes back. A gift-paid part of the
 * fee carries no card cost and comes back whole (restore_gift_card_for_job).
 * Every other job keeps the fee its poster paid at checkout, as it always has
 * (on a flat-model job that is 0; on a legacy job its card-cost service fee).
 */
export function posterCancelKeptFeeCents(
  job: { customer_fee_amount?: number | string | null; poster_fee_flat_cents?: number | string | null } | null | undefined,
): number {
  const stamp = job?.poster_fee_flat_cents;
  if (stamp != null && stamp !== "") return 0;
  return cents(Math.round(Number(job?.customer_fee_amount ?? 0) * 100));
}

/**
 * A crew's unfilled-spot refund (process-scheduled-payouts, owner MQ31(C)):
 * the fee comes back in proportion to the unfilled share, but never the card
 * fee (owner, 2026-10-14). What may come back is the fee the payer paid less
 * Stripe's real fee on the whole charge, capped at the pro-rata share. On a
 * job priced after 2026-10-11 the fee IS the card cost, so this is ~0.
 */
export function crewFeeShareReturnCents(i: { customerFeeCents: number; actualFeeCents: number; proRataCents: number }): number {
  return Math.min(cents(i.proRataCents), Math.max(0, cents(i.customerFeeCents) - cents(i.actualFeeCents)));
}

/**
 * What goes back to the payer when a fee WITHHELD from their cancellation
 * refund is released afterwards (Q1915: a crew member who deleted their
 * account): the withheld cents, plus the sales tax the cancellation refund kept
 * on them (taxOnKeptCents; 0 when none was kept), never more than the charge
 * still holds. Stripe's card fee is not in it: it stays kept.
 */
export function withheldFeeReturnCents(i: { withheldCents: number; keptTaxCents: number; capturedCents: number; refundedCents: number }): number {
  return Math.min(cents(i.withheldCents) + cents(i.keptTaxCents), Math.max(0, cents(i.capturedCents) - cents(i.refundedCents)));
}
