import type Stripe from "https://esm.sh/stripe@18.5.0";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";
import { formatExactDollars } from "../../_shared/money.ts";
import { caughtMessage } from "../../_shared/caughtMessage.ts";
import { anyIsTestSubject } from "./_testSubject.ts";
import { JOB_TAX_BACK_KEY } from "../../_shared/jobTaxAddress.ts";
import { SHOP_UNPAID_CLOSE_TAX_REV_KEY } from "../../_shared/shopBalance.ts";

/**
 * Whether the visit this PaymentIntent paid is test data: its series job is
 * is_seed, or its payer or Helpr is a test subject. Read only when an alert is
 * about to go. A failed read (or no visit row) counts as real, so a page is
 * never hidden because it could not be read.
 */
// deno-lint-ignore no-explicit-any
async function visitIsSeed(supabase: any, piId: string, logStep: (step: string, details?: unknown) => void): Promise<boolean> {
  const { data: visit, error } = await supabase
    .from("recurring_visit_payments")
    .select("parent_job_id, payer_id, helper_id")
    .eq("stripe_payment_intent_id", piId)
    .maybeSingle();
  if (error || !visit) {
    if (error) logStep("WARNING: could not read the visit payment; its alert pages as real", { piId, error: error.message });
    return false;
  }
  const { data: job, error: jobErr } = await supabase.from("jobs").select("is_seed").eq("id", visit.parent_job_id).maybeSingle();
  if (jobErr) logStep("WARNING: could not read the visit's job is_seed; checking its people only", { piId, error: jobErr.message });
  return job?.is_seed === true || await anyIsTestSubject(supabase, [visit.payer_id, visit.helper_id], logStep);
}

/**
 * Q1655 / Q1782 (2): a refunded recurring visit's sales tax comes off Stripe
 * Tax's filing reports, once per refunded cent.
 *
 * An off-session visit charge has no Checkout `automatic_tax`, so
 * charge-recurring-visits records its tax itself with
 * tax.transactions.createFromCalculation (ONE line: the visit's labor, tax
 * exclusive) and stamps the transaction's id on the PaymentIntent
 * (`metadata.tax_transaction_id`). Stripe reverses only Checkout /
 * automatic-tax refunds on its own; a Tax API transaction stays "collected"
 * until we reverse it.
 *
 * The rule (owner pop-up 2026-10-15 ~3:30 AM UTC; lead's ruling the same day):
 *   - tax is reversed only on money actually returned to the poster. Fees we
 *     keep (the card fee, a late-cancel fee paid to the Helpr, crew block
 *     fees) are never part of a refund (refundAmount.ts), so their share of
 *     the transaction stays collected and its tax stays paid;
 *   - EACH refund gets its own reversal, keyed on the refund id (reference
 *     `refund:<re_id>`, idempotency key `visit-tax-reversal:<re_id>`): a
 *     redelivery or retry finds the reversal already recorded on the
 *     PaymentIntent (`metadata.tax_rev_<re_id>`) or Stripe hands back the same
 *     one, while a second partial refund, or a refund re-issued after one
 *     failed, gets a reversal of its own;
 *   - a refund's taxed share = min(its amount, what is left of the
 *     transaction's labor + tax after the refunds before it). The cumulative
 *     reversal therefore never exceeds what was collected (Stripe refuses an
 *     over-reversal anyway);
 *   - a refund that returns the whole labor + tax while nothing has been
 *     reversed yet is a FULL reversal (mode full); every other share is a
 *     partial reversal by flat amount (Stripe spreads it over the labor and
 *     its tax by what is left on each);
 *   - a refund that later FAILS is undone by a full reversal of its own
 *     reversal transaction (Stripe docs, "Undo a partial refund"):
 *     undoVisitTaxForFailedRefund below, on charge.refund.updated.
 * Never throws: a reversal problem pages ops and the refund itself is still
 * settled by the rest of the handler.
 */

/** metadata.job_tax_cents of a PaymentIntent taxed at the job address (Q2083 b), else 0. */
function jobSiteTaxCents(md: Record<string, string>): number {
  const calc = md.tax_calculation_id;
  const raw = md.job_tax_cents;
  return typeof calc === "string" && calc.startsWith("taxcalc_") && typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : 0;
}

/** The PaymentIntent metadata key that records the Stripe Tax reversal made for one refund. */
function taxReversalMetadataKey(refundId: string): string {
  return `tax_rev_${refundId}`;
}

/** Stripe caps a metadata key at 40 characters. */
const METADATA_KEY_MAX = 40;

interface VisitTaxShare {
  refundId: string;
  /** What this refund reverses of the transaction (labor + tax), in cents. */
  shareCents: number;
  /** What the refunds before it reversed, in cents. */
  beforeCents: number;
}

/**
 * Each live refund's share of a visit's tax transaction, oldest refund first.
 * `refunds` is in Stripe's list order (newest first); a refund's `created`
 * decides the order when both carry it. Pure.
 */
// The running total counts what each refund's share SHOULD have reversed, not
// what Stripe actually holds: a reversal that failed (paged), was undone, or was
// made by hand is not read back. That only matters once refunds pass the
// transaction's total; Stripe refuses an over-reversal (which pages), and an
// under-reversal overpays tax. Prod had 0 recurring_visit_payments rows when
// this shipped (2026-10-15), so no hand or legacy reversals exist.
function visitTaxShares(
  refunds: ReadonlyArray<{ id: string; amount?: number | null; created?: number | null }>,
  txTotalCents: number,
): VisitTaxShare[] {
  const oldestFirst = refunds
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const ca = typeof a.r.created === "number" ? a.r.created : null;
      const cb = typeof b.r.created === "number" ? b.r.created : null;
      if (ca !== null && cb !== null && ca !== cb) return ca - cb;
      // Stripe lists newest first, so a later index is an older refund.
      return b.i - a.i;
    })
    .map(({ r }) => r);
  const total = Math.max(0, Math.round(Number(txTotalCents) || 0));
  let before = 0;
  return oldestFirst.map((r) => {
    const amount = Math.max(0, Math.round(Number(r.amount ?? 0) || 0));
    const shareCents = Math.min(amount, Math.max(0, total - before));
    const row = { refundId: r.id, shareCents, beforeCents: before };
    before += shareCents;
    return row;
  });
}

/**
 * Stripe refused a reversal because its reference is already used, so that
 * refund's reversal exists. Matched on the error's structure (an invalid
 * request about the reference) AND its text. Stripe TEST mode (Q1912, runs
 * 41870316864 + 41871055112) answers a reused reference with 400
 * invalid_request_error, param reference, "You have already created a tax
 * transaction ... with the reference '...'. `reference` must be unique across
 * all tax transactions." Any other refusal (an over-reversal, param
 * flat_amount; a fully reversed original, param original_transaction; an
 * idempotency conflict; a network error) is a failure and is paged, never
 * read as done.
 */
function referenceTaken(e: unknown): boolean {
  const err = (e ?? {}) as { type?: string; rawType?: string; param?: string };
  const invalidRequest = err.type === "StripeInvalidRequestError" || err.rawType === "invalid_request_error";
  const msg = caughtMessage(e);
  const aboutReference = err.param === "reference" || /reference/i.test(msg);
  return invalidRequest && aboutReference && /(already|exists|unique|duplicate)/i.test(msg);
}

/**
 * What a person must do after reversing a refund's tax by hand, so the next
 * charge.refunded event on the charge (a later refund lists this one again)
 * does not reverse the same share a second time.
 */
function handInstruction(piId: string, refundId: string): string {
  return `Use reference refund:${refundId}, then set metadata.${taxReversalMetadataKey(refundId)}=<that reversal's id> on PaymentIntent ${piId}, or the next refund event on this charge reverses it again`;
}

function listRefunds(refunds: ReadonlyArray<{ id: string; amount?: number | null }>): string {
  return refunds.map((r) => `${r.id} ($${formatExactDollars(Number(r.amount ?? 0) / 100)})`).join(", ");
}

/**
 * SHO-297 / Q2111 layer (2) (fix queue 12-03 Q2-02): the exact share of a Shops order's tax transaction (items + buyer
 * fee + their tax) that each app refund returns, keyed by refund id. A Shops card charge also carries the untaxed shop
 * delivery, so sizing a refund by its card amount (min(amount, what is left)) reversed the whole transaction on a
 * keep-card-fee refund of a delivered order, and the tax on the kept card fee was reported as not collected while we
 * kept it (worked example: refund 2756 of a 2865 charge against a 2365 transaction reversed all 2365). The shop_refunds
 * row says exactly what came back of the taxed part: (taxed_base_cents - kept_cents) + (tax_cents - tax_kept_cents)
 * (2256 on the example). Only rows with taxed_base_cents (20261118060158 on) are exact. An older row, a hand refund
 * or a failed read is not exact: on a charge that carries a delivery or a setup fee (more than the transaction) its
 * share is sized pro rata (amount x transaction / charge, rounded down), otherwise by its amount. A failed read pages.
 */
async function shopRefundExactShares(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  refunds: ReadonlyArray<Stripe.Refund>,
  chargeId: string,
  logStep: (step: string, details?: unknown) => void,
): Promise<Map<string, number>> {
  const exact = new Map<string, number>();
  const byRow = new Map<string, Stripe.Refund>();
  for (const r of refunds) {
    const md = (r.metadata ?? {}) as Record<string, string>;
    if (md.kind === "shop_refund" && typeof md.shop_refund_id === "string" && md.shop_refund_id && !md.shop_delivery_refund_id) {
      byRow.set(md.shop_refund_id, r);
    }
    // SHO-301: a part refund is items, their fee and their tax only (no delivery, no setup fee): all of it is its share.
    if (md.kind === "shop_refund" && md.shop_refund_part_id) exact.set(r.id, Math.max(0, Math.round(Number(r.amount ?? 0) || 0)));
  }
  if (byRow.size === 0) return exact;
  const { data, error } = await supabase
    .from("shop_refunds")
    .select("id, taxed_base_cents, kept_cents, tax_cents, tax_kept_cents")
    .in("id", [...byRow.keys()]);
  if (error) {
    logStep("WARNING: could not read the Shops refund rows; their tax share is sized pro rata or by amount", { chargeId, error: error.message });
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Shops refund: tax reversal not exact (refund row unreadable)",
      message: `Charge ${chargeId}'s Shops refund rows could not be read (${error.message}), so each refund's Stripe Tax reversal was not sized from its row. On a charge with a delivery or a setup fee, the share was sized pro rata (amount x transaction / charge, rounded down); otherwise by its amount. Either can differ from the exact share by a few cents. Compare each reversal with (taxed_base_cents - kept_cents) + (tax_cents - tax_kept_cents) of its shop_refunds row.`,
      fields: { Charge: chargeId, "Refund rows": [...byRow.keys()].join(", ") },
      oncePerDayKey: `shop-refund-tax-share:${chargeId}`,
    });
    return exact;
  }
  for (const row of (data ?? []) as Array<{ id: string; taxed_base_cents: number | null; kept_cents: number; tax_cents: number; tax_kept_cents: number }>) {
    const r = byRow.get(row.id);
    if (!r || row.taxed_base_cents == null) continue;
    const share = (Number(row.taxed_base_cents) - Number(row.kept_cents)) + (Number(row.tax_cents) - Number(row.tax_kept_cents));
    if (!Number.isFinite(share) || share < 0) continue;
    // Never more than the refund itself returned.
    exact.set(r.id, Math.min(share, Math.max(0, Math.round(Number(r.amount ?? 0) || 0))));
  }
  return exact;
}

export async function reverseVisitTaxForRefund(args: {
  stripe: Stripe;
  piId: string | null | undefined;
  charge: Stripe.Charge;
  /** The charge's LIVE, non-correction refunds, in Stripe's list order (newest first). */
  refunds: Stripe.Refund[];
  /**
   * Whether Stripe listed ANY refund on the charge (failed and canceled ones
   * included). Listed but none live = every refund failed: no money went
   * back, so nothing is reversed and nobody is told to reverse it.
   */
  listedAnyRefund: boolean;
  /** Service-role client; read only to mark a test visit's alert as seed (Q1997). */
  // deno-lint-ignore no-explicit-any
  supabase: any;
  logStep: (step: string, details?: unknown) => void;
}): Promise<"none" | "reversed" | "failed_paged"> {
  const { stripe, piId, charge, refunds, listedAnyRefund, supabase, logStep } = args;
  if (!piId) return "none";
  let txId: string | undefined;
  let piMeta: Record<string, string> = {};
  try {
    const pi = await stripe.paymentIntents.retrieve(piId);
    // A copy: the recorded reversals are added to it as this run makes them.
    piMeta = { ...((pi?.metadata ?? {}) as Record<string, string>) };
    txId = piMeta.tax_transaction_id || undefined;
  } catch (e) {
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Refund: could not check for a recurring-visit tax transaction",
      message: `Charge ${charge.id} was refunded, but its PaymentIntent ${piId} could not be read to see whether it carries a Stripe Tax transaction to reverse (${caughtMessage(e)}). Check the PaymentIntent's metadata.tax_transaction_id by hand. If it is set, each live refund (${listRefunds(refunds) || "none listed"}) whose metadata.tax_rev_<refund id> is missing needs its share reversed in Stripe Tax with reference refund:<refund id>, then metadata.tax_rev_<refund id>=<that reversal's id> set on the PaymentIntent, or the next refund event on this charge reverses it again.`,
      fields: { "Payment Intent": piId, Charge: charge.id },
      oncePerDayKey: `visit-tax-lookup:${charge.id}`,
    });
    return "failed_paged";
  }
  if (!txId) return "none";

  if (refunds.length === 0) {
    // Every listed refund failed or was canceled (a stale delivery, Q1355
    // (2)): no money went back, so there is nothing to reverse
    // (lh-silent-failure + lh-money-escrow reviews of 994f077b2).
    if (listedAnyRefund) {
      logStep("Recurring-visit tax: every refund on the charge failed; nothing to reverse", { txId, chargeId: charge.id });
      return "none";
    }
    // The event says money went back but Stripe listed no refund at all to
    // key a reversal on: a person decides.
    if (Number(charge.amount_refunded ?? 0) <= 0) return "none";
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Taxed recurring visit refunded: reverse its sales tax by hand",
      message: `Charge ${charge.id} (Stripe Tax transaction ${txId}) reads $${formatExactDollars(Number(charge.amount_refunded ?? 0) / 100)} refunded, but no live refund was listed to key a reversal on. Reverse the refunded share in Stripe Tax (Transactions > ${txId} > Reverse, partial) so it is not reported as collected.`,
      fields: { "Tax transaction": txId, Charge: charge.id, "Payment Intent": piId },
      oncePerDayKey: `visit-tax-unlisted:${charge.id}`,
    });
    return "failed_paged";
  }

  // Review of 2ecaceaf84 (lh-money-escrow, Q2716 left part): a cancelled hold's fee capture that kept only part of
  // its job-site tax has had the released rest's tax reversed already (tax_rev_uncaptured, _jobTaxCommit.ts). The
  // shares below are figured on the transaction as committed, so a refund of that capture would also reverse tax
  // that was already reversed (tax under-reported). Never figured here: each refund not yet reversed pages for a
  // person, who reverses only the kept tax that refund returns.
  // Shops custom orders slice 2b: an order that closed with the rest unpaid had its WHOLE transaction reversed
  // (shopBalance.ts settleUnpaidCloseTax, stamped before the deposit-tax refund is queued). Nothing is left to
  // reverse, so no refund on that charge reverses again (a second reversal would be refused, or under-report).
  if (piMeta[SHOP_UNPAID_CLOSE_TAX_REV_KEY]) {
    logStep("Shops order's tax was reversed in full when it closed unpaid; nothing more to reverse", { txId, piId });
    return "reversed";
  }
  if (piMeta.tax_rev_uncaptured) {
    const pending = refunds.filter((r) => !piMeta[taxReversalMetadataKey(r.id)]);
    if (pending.length === 0) return "reversed";
    logStep("Job-site tax: refund of a capture whose released tax was already reversed; paged", { txId, piId, refunds: pending.map((r) => r.id) });
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Refund of a partly taxed fee capture: reverse its sales tax by hand",
      message: `Charge ${charge.id} was refunded (refunds not yet reversed: ${listRefunds(pending)}). Its PaymentIntent ${piId} is a cancelled job's fee capture that kept only part of its job-site sales tax; the tax on the released rest was already reversed (${piMeta.tax_rev_uncaptured}) from Stripe Tax transaction ${txId}. Reverse by hand only the share of the KEPT tax each refund returns (never a share of the whole transaction). ${handInstruction(piId, pending[0].id)}.`,
      fields: { "Tax transaction": txId, Charge: charge.id, "Payment Intent": piId, "Released-tax reversal": piMeta.tax_rev_uncaptured },
      oncePerDayKey: `job-site-tax-uncaptured-refund:${charge.id}`,
      seed: await visitIsSeed(supabase, piId, logStep),
    });
    return "failed_paged";
  }

  // What the transaction recorded: its labor and the tax on it, plus a
  // poster-fee visit's taxed service_fee line (Q2082), every line summed.
  // Read from Stripe Tax itself, the record being reversed.
  // Q1828 (the one part of sec-a-1017-13 that Q1782 (2) lacked): an INCLUSIVE
  // line's amount already holds its tax (Stripe Tax API: "If tax_behavior=
  // inclusive, then this amount includes taxes"), so its amount_tax is not
  // added again. charge-recurring-visits writes exclusive lines today; this
  // keeps a later inclusive one from inflating the total, which would turn a
  // full refund's reversal into a partial one.
  let txTotalCents = 0;
  try {
    const items = await stripe.tax.transactions.listLineItems(txId, { limit: 100 });
    for (const li of (items?.data ?? []) as Array<{ amount?: number | null; amount_tax?: number | null; tax_behavior?: string | null }>) {
      txTotalCents += Math.abs(Number(li.amount ?? 0)) + (li.tax_behavior === "inclusive" ? 0 : Math.abs(Number(li.amount_tax ?? 0)));
    }
    if (items?.has_more) throw new Error("more than 100 line items listed; refusing to read a partial total");
  } catch (e) {
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Taxed recurring visit refunded: its sales tax was NOT reversed",
      message: `Charge ${charge.id} was refunded, but Stripe Tax transaction ${txId}'s line items could not be read (${caughtMessage(e)}), so the refunded share could not be worked out. Live refunds: ${listRefunds(refunds)}. For each one whose metadata.tax_rev_<refund id> is missing on PaymentIntent ${piId}, reverse its share (at most what is left of the labor and tax) by hand in Stripe Tax, with reference refund:<refund id>, then set metadata.tax_rev_<refund id>=<that reversal's id> on the PaymentIntent, or the next refund event on this charge reverses it again.`,
      fields: { "Tax transaction": txId, Charge: charge.id, "Payment Intent": piId },
      oncePerDayKey: `visit-tax-lines:${charge.id}`,
    });
    return "failed_paged";
  }
  if (!(txTotalCents > 0)) {
    // Q1997: a live refund returned money on a charge whose Stripe Tax
    // transaction lists no lines (or only zero amounts). Nothing can be
    // reversed from it, yet the tax on the refunded money may still be
    // reported as collected: a person looks, never a log line alone.
    logStep("Recurring-visit tax transaction records nothing to reverse; paged", { txId, chargeId: charge.id });
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Taxed recurring visit refunded: its tax transaction lists nothing to reverse",
      message: `Charge ${charge.id} was refunded (live refunds: ${listRefunds(refunds)}), but Stripe Tax transaction ${txId} lists no line items with an amount, so no share of it could be reversed. Open the transaction in Stripe Tax (Transactions > ${txId}): if it does report tax collected on this visit, reverse the refunded share by hand with reference refund:<refund id>, then set metadata.tax_rev_<refund id>=<that reversal's id> on PaymentIntent ${piId}.`,
      fields: { "Tax transaction": txId, Charge: charge.id, "Payment Intent": piId },
      oncePerDayKey: `visit-tax-empty:${charge.id}`,
      seed: await visitIsSeed(supabase, piId, logStep),
    });
    return "failed_paged";
  }

  // Review fix (lh-money-escrow on ddfb06a83 #2 / aa8869511 #3): a job taxed
  // at the job address and paid partly or wholly by a gift card commits a
  // transaction for its FULL taxable price (labor + tax), while the card took
  // only the shortfall and the tax (or the tax alone). Sharing a refund out by
  // its card amount reversed a $20 card refund as $20 of a $110 transaction,
  // leaving most of the tax reported as collected. On such a charge (the
  // transaction is larger than the card charge) each refund is scaled to the
  // part of the transaction it stands for: its tax share (amount x tax / card
  // charge) plus the labor that tax was charged on, so a refund of the whole
  // card charge is a full reversal. A card-only job is unchanged.
  const chargeCents = Math.max(0, Math.round(Number(charge.amount ?? 0) || 0));
  const giftReduced = jobSiteTaxCents(piMeta) > 0 && chargeCents > 0 && txTotalCents > chargeCents;
  // Q2717: a cancel refund that stamped the job-site tax it returns (JOB_TAX_BACK_KEY) is reversed EXACTLY:
  // tax-back x (taxable + tax) / tax, the labor that tax was charged on plus the tax. Scaling the refund by
  // txTotal / card instead over-reported the kept tax by about 39c to a few dollars per cancelled gift job.
  // An unstamped refund (an admin's, an older one) keeps the proportional share, unless the charge already has a
  // stamped refund: then the stamped one has reversed exactly what the gift's return stood for, and scaling a later
  // refund by txTotal / card would reverse the tax still due on what is kept (lh-money-escrow review of fa77e8fed2:
  // a 5250c crew share reversed 10023c, $2.27 of tax under-reported). It then reverses its own amount only, the
  // labor + tax that money stands for. Stamped reversals round DOWN, so rounding never under-reports.
  const siteTax = jobSiteTaxCents(piMeta);
  const stampedTaxBack = (r: Stripe.Refund): number | null => {
    const raw = (r.metadata ?? {})[JOB_TAX_BACK_KEY];
    return typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : null;
  };
  const anyStamped = siteTax > 0 && refunds.some((r) => stampedTaxBack(r) !== null);
  // SHO-297: a Shops app refund is sized by its own row (the taxed part it returned), never the untaxed delivery.
  // Any other refund on a Shops charge that carries untaxed money (delivery, the setup fee) beyond the transaction (a
  // refund made in the Stripe Dashboard, an older row with no taxed base) returns that money pro rata with the rest, so
  // its share is its amount x transaction / charge, rounded DOWN (rounding never under-reports). A whole-charge refund
  // still reverses the whole transaction.
  const shopExact = await shopRefundExactShares(supabase, refunds, charge.id, logStep);
  const shopUntaxed = piMeta.kind === "shop_order" && chargeCents > txTotalCents;
  const sized = refunds.map((r) => {
    if (shopExact.has(r.id)) return { ...r, amount: shopExact.get(r.id)! };
    const md = (r.metadata ?? {}) as Record<string, string>;
    if (!shopUntaxed || md.shop_delivery_refund_id) return r;
    const amount = Math.max(0, Math.round(Number(r.amount ?? 0) || 0));
    return { ...r, amount: amount >= chargeCents ? txTotalCents : Math.floor((amount * txTotalCents) / chargeCents) };
  });
  if (shopExact.size > 0 || shopUntaxed) {
    logStep("Shops refunds sized to the taxed part", { txId, exact: Object.fromEntries(shopExact), chargeCents, txTotalCents });
  }
  const shareInputs = giftReduced
    ? refunds.map((r) => {
      const back = stampedTaxBack(r);
      const amount = Math.max(0, Number(r.amount ?? 0));
      return {
        ...r,
        amount: back !== null && siteTax > 0
          ? Math.floor((Math.min(back, siteTax) * txTotalCents) / siteTax)
          : anyStamped
          ? Math.round(amount)
          : Math.round((amount * txTotalCents) / chargeCents),
      };
    })
    : sized;
  if (giftReduced) logStep("Job-site tax on a gift-reduced charge: refunds scaled to the transaction", { txId, chargeCents, txTotalCents });

  let outcome: "none" | "reversed" | "failed_paged" = "none";
  for (const { refundId, shareCents, beforeCents } of visitTaxShares(shareInputs, txTotalCents)) {
    const metaKey = taxReversalMetadataKey(refundId);
    if (piMeta[metaKey]) {
      // A redelivery, or a later refund's event listing this one again.
      logStep("Recurring-visit tax already reversed for this refund", { txId, refundId, reversal: piMeta[metaKey] });
      if (outcome === "none") outcome = "reversed";
      continue;
    }
    if (shareCents <= 0) {
      logStep("Recurring-visit tax: nothing left to reverse for this refund", { txId, refundId, beforeCents, txTotalCents });
      continue;
    }
    const full = beforeCents === 0 && shareCents >= txTotalCents;
    const reference = `refund:${refundId}`;
    let reversalId: string | null = null;
    try {
      // Q1912 (Stripe TEST, 2026-11-04, Actions runs 41870316864 + 41871055112): a mode-full reversal can never be
      // undone ("You cannot reverse the transaction ... because it's a full reversal of an earlier transaction") and
      // leaves the original unreversable ("... because it has been fully reversed"), so a refund that later FAILS
      // could not have its reversal undone and a re-issued refund could not be reversed again. A whole-total refund
      // is therefore a PARTIAL flat reversal of the whole total: Stripe accepts its undo (a full reversal of that
      // reversal) and a second partial on the original afterwards.
      const rev = await stripe.tax.transactions.createReversal(
        { mode: "partial", flat_amount: -(full ? txTotalCents : shareCents), original_transaction: txId, reference, metadata: { refund_id: refundId, charge_id: charge.id } },
        { idempotencyKey: `visit-tax-reversal:${refundId}` },
      );
      reversalId = (rev as { id?: string } | null)?.id ?? null;
      logStep("Recurring-visit tax reversed for a refund", { txId, refundId, mode: "partial", whole: full, shareCents, reversalId });
      if (outcome === "none") outcome = "reversed";
    } catch (e) {
      const msg = caughtMessage(e);
      if (referenceTaken(e)) {
        // A redelivery after Stripe's idempotency window: this refund's
        // reversal exists, which is the outcome wanted. It is not recorded on
        // the PaymentIntent, so a later failure of this refund pages instead
        // of undoing it automatically.
        logStep("Recurring-visit tax already reversed for this refund (reference taken)", { txId, refundId });
        if (outcome === "none") outcome = "reversed";
        continue;
      }
      await postSlackOpsAlert({
        kind: "money_at_risk",
        severity: "warning",
        title: "Refunded recurring visit: sales tax NOT reversed in Stripe Tax",
        message: `Refund ${refundId} on charge ${charge.id} returned $${formatExactDollars(shareCents / 100)} of the visit's $${formatExactDollars(txTotalCents / 100)} labor and tax, but reversing Stripe Tax transaction ${txId} for it failed (${msg}). First look in Stripe Tax for a reversal with reference ${reference} (another delivery may be making it: an "idempotency key in use" error means exactly that); only if there is none, reverse $${formatExactDollars((full ? txTotalCents : shareCents) / 100)} by hand (Stripe Tax > Transactions > ${txId} > Reverse, partial, never full: a full reversal can never be undone) so it is not reported as collected. ${handInstruction(piId, refundId)}.`,
        fields: { "Tax transaction": txId, Refund: refundId, Charge: charge.id, "Payment Intent": piId },
        oncePerDayKey: `visit-tax-reversal:${refundId}`,
      });
      outcome = "failed_paged";
      continue;
    }
    // Record which reversal this refund made, so a redelivery skips it and a
    // later failure of the refund can undo exactly this one.
    if (reversalId && metaKey.length <= METADATA_KEY_MAX) {
      try {
        await stripe.paymentIntents.update(piId, { metadata: { [metaKey]: reversalId } });
        piMeta[metaKey] = reversalId;
      } catch (e) {
        await postSlackOpsAlert({
          kind: "money_at_risk",
          severity: "warning",
          title: "Visit tax reversed, but the reversal was not recorded on its payment",
          message: `Refund ${refundId}'s sales tax was reversed in Stripe Tax (${reversalId}), but recording it on PaymentIntent ${piId} failed (${caughtMessage(e)}). Nothing is reversed twice (the reference refund:${refundId} is taken), but if this refund later fails, its reversal is not undone automatically: set metadata.${metaKey}=${reversalId} on the PaymentIntent by hand.`,
          fields: { "Tax reversal": reversalId, Refund: refundId, "Payment Intent": piId },
          oncePerDayKey: `visit-tax-stamp:${refundId}`,
        });
      }
    } else {
      // Unreachable in practice (Stripe returns an id; a re_/pyr_ key is ~35
      // characters), but a reversal whose record is lost is said out loud.
      await postSlackOpsAlert({
        kind: "money_at_risk",
        severity: "warning",
        title: "Visit tax reversed, but the reversal was not recorded on its payment",
        message: `Refund ${refundId}'s sales tax was reversed in Stripe Tax (${reversalId ?? "no id returned"}), but it could not be recorded on PaymentIntent ${piId} (${reversalId ? `metadata key ${metaKey} is longer than ${METADATA_KEY_MAX} characters` : "Stripe returned no reversal id"}). If this refund later fails, undo that reversal by hand (fully reverse it in Stripe Tax).`,
        fields: { "Tax reversal": reversalId ?? "—", Refund: refundId, "Payment Intent": piId },
        oncePerDayKey: `visit-tax-stamp:${refundId}`,
      });
    }
  }
  return outcome;
}

/**
 * Q1730 / Q1782 (2): a refund whose tax was reversed (above, on
 * charge.refunded) later FAILED or was canceled. The money stayed with the
 * platform, so the tax on it is collected after all: the refund's own
 * reversal is undone by a FULL reversal of that reversal transaction (Stripe
 * docs, "Undo a partial refund"; tax transactions cannot be edited or
 * voided), keyed on the failed refund (reference `refund-failed:<re_id>`,
 * idempotency key `visit-tax-reversal-undo:<re_id>`), so a redelivery cannot
 * undo twice. A refund issued again later is reversed under its own id.
 * When no reversal is recorded for the refund on the PaymentIntent, a taxed
 * visit is paged for a person to check. Never throws.
 */
export async function undoVisitTaxForFailedRefund(args: {
  stripe: Stripe;
  piId: string | null | undefined;
  chargeId: string | null | undefined;
  refundId: string;
  refundStatus: string;
  amountCents: number;
  logStep: (step: string, details?: unknown) => void;
}): Promise<"none" | "undone" | "paged"> {
  const { stripe, piId, chargeId, refundId, refundStatus, amountCents, logStep } = args;
  if (!piId) return "none";
  let txId: string | undefined;
  let reversalId: string | undefined;
  try {
    const pi = await stripe.paymentIntents.retrieve(piId);
    const meta = (pi?.metadata ?? {}) as Record<string, string>;
    txId = meta.tax_transaction_id || undefined;
    reversalId = meta[taxReversalMetadataKey(refundId)] || undefined;
  } catch (e) {
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Failed refund: could not check for a recurring-visit tax reversal",
      message: `Refund ${refundId} turned '${refundStatus}', but its PaymentIntent ${piId} could not be read to see whether it carries a Stripe Tax transaction (${caughtMessage(e)}). If metadata.tax_transaction_id is set, check Stripe Tax for a reversal with reference refund:${refundId} and, if there is one, fully reverse it.`,
      fields: { Refund: refundId, "Payment Intent": piId, Charge: chargeId ?? "—" },
      oncePerDayKey: `visit-tax-refund-failed-lookup:${refundId}`,
    });
    return "paged";
  }
  if (!txId && !reversalId) return "none";

  if (!reversalId) {
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Failed refund on a taxed recurring visit: check its sales tax reversal",
      message: `Refund ${refundId} ($${formatExactDollars(amountCents / 100)}) on ${chargeId ?? piId} turned '${refundStatus}': the money stayed with the platform, so the visit's tax on it is collected after all. No Stripe Tax reversal is recorded for this refund on PaymentIntent ${piId} (none was made, or it was made but not recorded). In Stripe Tax, look for a reversal of ${txId} with reference refund:${refundId}; if there is one, fully reverse THAT reversal transaction.`,
      fields: { "Tax transaction": txId ?? "—", Refund: refundId, Charge: chargeId ?? "—", "Payment Intent": piId },
      oncePerDayKey: `visit-tax-refund-failed:${refundId}`,
    });
    return "paged";
  }

  try {
    await stripe.tax.transactions.createReversal(
      { mode: "full", original_transaction: reversalId, reference: `refund-failed:${refundId}`, metadata: { refund_id: refundId, undoes: reversalId } },
      { idempotencyKey: `visit-tax-reversal-undo:${refundId}` },
    );
    logStep("Recurring-visit tax reversal undone for a failed refund", { refundId, reversalId });
    return "undone";
  } catch (e) {
    const msg = caughtMessage(e);
    if (referenceTaken(e)) {
      logStep("Recurring-visit tax reversal already undone for this refund", { refundId, reversalId });
      return "undone";
    }
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Failed refund on a taxed recurring visit: its tax reversal was NOT undone",
      message: `Refund ${refundId} ($${formatExactDollars(amountCents / 100)}) turned '${refundStatus}', so the money stayed with the platform, but undoing its Stripe Tax reversal ${reversalId} failed (${msg}). Fully reverse ${reversalId} by hand in Stripe Tax so the tax is reported as collected.`,
      fields: { "Tax reversal": reversalId, "Tax transaction": txId ?? "—", Refund: refundId, "Payment Intent": piId },
      oncePerDayKey: `visit-tax-refund-failed:${refundId}`,
    });
    return "paged";
  }
}


/**
 * Q1724: a chargeback the platform LOST returns the money to the card holder
 * through charge.dispute.closed (status lost), with no refund and so no
 * charge.refunded event: reverseVisitTaxForRefund never runs, and a taxed
 * recurring visit's Stripe Tax transaction stayed reported as collected.
 *
 * A dispute that took the WHOLE charge (nothing refunded before it) is
 * reversed in full, keyed on the dispute (reference + idempotency key), so a
 * redelivery cannot reverse twice and a refund's own reference (refund:<re_id>)
 * is never reused. The charge is read for what was refunded BEFORE the dispute
 * (lh-money-escrow review of 5f292defa, #2): fully refunded means the refund
 * path already reversed it (nothing to do); partly refunded means a partial
 * reversal may already exist and a full one would reverse that share twice, so
 * it is paged. A dispute of part of the charge is paged too. Never throws.
 */
export async function reverseVisitTaxForLostDispute(args: {
  stripe: Stripe;
  piId: string | null | undefined;
  dispute: Stripe.Dispute;
  logStep: (step: string, details?: unknown) => void;
}): Promise<"none" | "reversed" | "partial_paged" | "failed_paged"> {
  const { stripe, piId, dispute, logStep } = args;
  if (!piId) {
    // The handler could not find the dispute's PaymentIntent (charge read
    // failed): whether it was a taxed visit is unknown, so it is paged, not
    // dropped (lh-silent-failure review of 5f292defa, #5).
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Lost chargeback: could not check for a recurring-visit tax transaction",
      message: `Dispute ${dispute.id} was lost, but its PaymentIntent could not be found, so whether it carries a Stripe Tax transaction to reverse is unknown. Check the charge's PaymentIntent metadata.tax_transaction_id by hand.`,
      fields: { Dispute: dispute.id, Charge: String(dispute.charge ?? "—") },
      oncePerDayKey: `visit-tax-dispute-nopi:${dispute.id}`,
    });
    return "failed_paged";
  }
  let txId: string | undefined;
  let chargedCents = 0;
  let priorReversalKeys: string[] = [];
  try {
    const pi = await stripe.paymentIntents.retrieve(piId);
    const meta = (pi?.metadata as Record<string, string> | null) ?? {};
    txId = meta.tax_transaction_id || undefined;
    chargedCents = Number(pi?.amount_received ?? pi?.amount ?? 0);
    // Q1918 (lead, reviewer follow-up 11-04): every reversal this code records on the PaymentIntent is a tax_rev_<key>
    // (a refund's share, an uncaptured rest, or one later undone). A mode-full reversal over a transaction that already
    // has a reversal is unmeasured at Stripe, so that case is paged up front instead of guessed.
    priorReversalKeys = Object.keys(meta).filter((k) => k.startsWith("tax_rev_") && String(meta[k] ?? "") !== "");
  } catch (e) {
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Lost chargeback: could not check for a recurring-visit tax transaction",
      message: `Dispute ${dispute.id} was lost, but its PaymentIntent ${piId} could not be read to see whether it carries a Stripe Tax transaction to reverse (${caughtMessage(e)}). Check the PaymentIntent's metadata.tax_transaction_id by hand.`,
      fields: { Dispute: dispute.id, "Payment Intent": piId },
      oncePerDayKey: `visit-tax-dispute-lookup:${dispute.id}`,
    });
    return "failed_paged";
  }
  if (!txId) return "none";

  // What was refunded before the dispute: the PaymentIntent's amount_received
  // never goes down, so the charge itself is read.
  let refundedCents = 0;
  const chargeId = typeof dispute.charge === "string" ? dispute.charge : (dispute.charge as { id?: string } | null)?.id;
  try {
    const ch = chargeId ? await stripe.charges.retrieve(chargeId) : null;
    refundedCents = Number(ch?.amount_refunded ?? 0);
  } catch (e) {
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Lost chargeback on a taxed recurring visit: reverse its sales tax by hand",
      message: `Dispute ${dispute.id} was lost on a taxed visit (Stripe Tax transaction ${txId}), but its charge could not be read to see what was already refunded (${caughtMessage(e)}). Reverse what is still reported as collected in Stripe Tax by hand.`,
      fields: { "Tax transaction": txId, Dispute: dispute.id, "Payment Intent": piId },
      oncePerDayKey: `visit-tax-dispute-charge:${dispute.id}`,
    });
    return "failed_paged";
  }
  if (chargedCents > 0 && refundedCents >= chargedCents) {
    logStep("Lost chargeback on a fully refunded visit: its tax was reversed by the refund", { txId, disputeId: dispute.id });
    return "none";
  }

  const disputedCents = Number(dispute.amount ?? 0);
  if (!(chargedCents > 0) || refundedCents > 0 || disputedCents < chargedCents) {
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Lost chargeback on a taxed recurring visit: reverse its sales tax by hand",
      message: `Dispute ${dispute.id} was lost for ${formatExactDollars(disputedCents / 100)} of a ${formatExactDollars(chargedCents / 100)} charge (${formatExactDollars(refundedCents / 100)} refunded before it; Stripe Tax transaction ${txId}). Reverse the taxed share not already reversed in Stripe Tax (Transactions > ${txId} > Reverse, partial) so it is not reported as collected.`,
      fields: { "Tax transaction": txId, Dispute: dispute.id, "Payment Intent": piId },
      oncePerDayKey: `visit-tax-dispute-partial:${dispute.id}`,
    });
    return "partial_paged";
  }

  if (priorReversalKeys.length > 0) {
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Lost chargeback on a taxed recurring visit: reverse its sales tax by hand",
      message: `Dispute ${dispute.id} was lost for the whole $${formatExactDollars(chargedCents / 100)} charge, but Stripe Tax transaction ${txId} already has a reversal recorded on PaymentIntent ${piId} (${priorReversalKeys.join(", ")}; one may since have been undone). It was NOT reversed automatically. In Stripe Tax (Transactions > ${txId}) reverse what is still reported as collected, partial, with reference dispute:${dispute.id}.`,
      fields: { "Tax transaction": txId, Dispute: dispute.id, "Payment Intent": piId },
      oncePerDayKey: `visit-tax-dispute-prior:${dispute.id}`,
    });
    return "partial_paged";
  }

  try {
    await stripe.tax.transactions.createReversal(
      { mode: "full", original_transaction: txId, reference: `dispute:${dispute.id}` },
      { idempotencyKey: `visit-tax-reversal-dispute:${dispute.id}` },
    );
    logStep("Recurring-visit tax reversed for a lost chargeback", { txId, disputeId: dispute.id });
    return "reversed";
  } catch (e) {
    const msg = caughtMessage(e);
    if (/reference/i.test(msg) && /(already|exists|unique)/i.test(msg)) {
      logStep("Recurring-visit tax already reversed for this dispute", { txId, disputeId: dispute.id });
      return "reversed";
    }
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Lost chargeback on a recurring visit: sales tax NOT reversed in Stripe Tax",
      message: `Dispute ${dispute.id} was lost, but reversing Stripe Tax transaction ${txId} failed (${msg}). Reverse it by hand (Stripe Tax > Transactions) so the tax is not reported as collected.`,
      fields: { "Tax transaction": txId, Dispute: dispute.id, "Payment Intent": piId },
    });
    return "failed_paged";
  }
}
