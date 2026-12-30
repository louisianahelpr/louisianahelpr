/**
 * Class guard: EVERY refund keeps the card fee (owner, 2026-10-14: "if admin
 * refunds we keep the fee also. we should never absorb any fee"), EXCEPT a
 * refund caused by our own mistake, which goes back in full.
 *
 * The bug: create-payment admin_refund_general sent Stripe a full refund with
 * no amount (prod job b108a7ae, 2026-10-14: 2606 of a 2606 charge refunded, the
 * $1.06 card fee Stripe kept paid by the platform), while cancel_escrow on the
 * same kind of job kept it (4f9f4431: 2500 of 2606).
 *
 * Inventory from source (comments blanked): every `stripe.refunds.create(` in
 * supabase/functions, plus every caller of a pass-through wrapper. Each must be
 * classified in REFUND_SITES (EXACT both ways: a new site fails until it is
 * classified, a stale entry fails), and then:
 *
 *   keeps-fee    the `amount` sent to Stripe is derived (traced through the
 *                nearest preceding declarations) from the shared definition in
 *                supabase/functions/_shared/refundAmount.ts, AND its definition
 *                (the amount expression, then the right-hand side of the
 *                nearest declaration of each money identifier behind it, up to
 *                five hops) is PINNED exactly in AMOUNT_DEFS: "any identifier
 *                traces to the helper" alone
 *                accepted `capturedCents - generalSplit.setupKeptCents`, the
 *                pre-fix shape (lh-silent-failure review of 79e9a6bb5, #1);
 *   own-mistake  the call carries the comment "own-mistake full refund (owner,
 *                2026-10-14)" just above it, naming why it is our error;
 *   both         a call that sends either (a fee-withheld amount, or nothing
 *                for a full refund of our own error): both checks apply.
 *   sql-policy   the amount is DECIDED IN SQL, not TypeScript (Declutter,
 *                2026-10-15): the call sends exactly `<row>.refund_cents`, a
 *                column of a refund row the site reads through a named RPC, and
 *                the entry names the SQL function and migration that decide
 *                it (SQL_POLICIES). That migration must hold the NEWEST
 *                definition of the function and of each pinned table CHECK
 *                (a later restatement fails until it is reviewed and named),
 *                and the reason -> fee policy mapping, read from BOTH the
 *                table CHECK and the function's CASE, must equal the pinned
 *                map EXACTLY, both ways: a new reason fails until classified,
 *                and a reason moved to a full refund fails. Only our own
 *                mistakes refund the fee ('full_platform_absorbs'); a seller's
 *                fault refunds in full and the fee becomes the seller's debt;
 *                every other reason keeps the card fee or the buyer's fee.
 *   helpr-fault  Q2082 (b), owner 2026-10-18 ("J4"): an admin ruled the Helpr
 *                at fault, so the poster gets the card fee back too and it
 *                becomes the Helpr's debt. The amount is pinned like keeps-fee
 *                (zero card fee through the shared helper; owner 2026-10-18
 *                ~22:30Z: a first job's $2 setup fee is still KEPT, and when
 *                the Helpr's account is gone the ordinary fee-keeping
 *                generalSplit applies, since nobody can be billed),
 *                the ruling RPC (admin_rule_helpr_fault) must run BEFORE the
 *                call and the Helpr billing RPC (bill_helpr_fault_card_fee)
 *                AFTER it, in the same file: a full refund with no ruling, or
 *                one that never bills the Helpr, is the platform absorbing the
 *                fee.
 * @mutate supabase/functions/create-payment/index.ts |   const { data: billed, error: billErr } = await supabaseAdmin.rpc("bill_helpr_fault_card_fee", { |   const { data: billed, error: billErr } = await supabaseAdmin.rpc("noop", {
 * @mutate supabase/functions/create-payment/index.ts |   const { error: ruleErr } = await asAdmin.rpc("admin_rule_helpr_fault", { |   const { error: ruleErr } = await asAdmin.rpc("noop", {
 * @mutate supabase/functions/create-payment/index.ts |         disputeHelprFaultBill = await billHelprFaultCardFee( |         disputeHelprFaultBill = await Promise.resolve(
 * @mutate supabase/functions/create-payment/index.ts |         const ruled = await ruleHelprFaultFirst(authHeader, supabaseAdmin, jobId, disputeHelprFault); |         const ruled = { gone: false };
 * @mutate supabase/functions/create-payment/index.ts | setupFeeCents: setupFeeKeptCents(job), // the $2 stays on a disputed Helpr fault too | setupFeeCents: 0, // the $2 stays on a disputed Helpr fault too
 * @mutate supabase/functions/create-payment/index.ts |             amount: split.refundCents, |             amount: helprFaultSplit.refundCents + 1,
 * @mutate supabase/functions/create-payment/index.ts | setupFeeCents: setupFeeKeptCents(job), // the $2 stays on a Helpr fault too | setupFeeCents: 0, // the $2 stays on a Helpr fault too
 * @mutate supabase/functions/create-payment/index.ts | const split = helprFault && !helprFaultGone ? helprFaultSplit : generalSplit; | const split = helprFault ? helprFaultSplit : generalSplit;
 *
 * @mutate supabase/functions/create-payment/index.ts |             amount: generalSplit.refundCents, |             ...(isPartial ? { amount: requestedCents } : {}),
 * @mutate supabase/functions/create-payment/index.ts |             amount: generalSplit.refundCents, |             amount: capturedCents - generalSplit.setupKeptCents,
 * @mutate supabase/functions/create-payment/index.ts |           const refundAmount = cancelSplit.refundCents; |           const refundAmount = capturedCents - cancelSplit.setupKeptCents;
 * @mutate supabase/functions/execute-dispute-split/index.ts | refundableCents = posterBase.ceilingCents | refundableCents = capturedCents - posterBase.setupKeptCents
 * @mutate supabase/functions/process-scheduled-payouts/index.ts | const owedCents = unfilledCents - flatCardFeeKeptCents + feeReturnCents + taxReturnCents; | const owedCents = unfilledCents - flatCardFeeKeptCents + feeProRataCents + taxReturnCents;
 * @mutate supabase/functions/process-scheduled-payouts/index.ts |       const feeReturnCents = crewFeeShareReturnCents({ customerFeeCents: feeCents, actualFeeCents: feeHoldsCardFee ? crewStripeFeeCents : 0, proRataCents: feeProRataCents }); |       const feeReturnCents = feeProRataCents;
 * @mutate supabase/functions/stripe-webhook/handlers/settleOnboardingFee.ts |         // own-mistake full refund (owner, 2026-10-14): we charged the one-time |         // we charged the one-time
 * @mutate supabase/functions/_shared/cardHold.ts |   // own-mistake full refund (owner, 2026-10-14): the card was charged for a job |   // the card was charged for a job
 * @mutate supabase/functions/_shared/cardHold.ts |         // own-mistake full refund (owner, 2026-10-14): an instant booking charged |         // an instant booking charged
 * Q2082 (a), delta review of 2e397597d #1: a poster-fee visit's taxed fee line stays inside the tax base.
 * @mutate supabase/functions/charge-recurring-visits/index.ts | budgetCents + (posterFeeSeries ? feeCents : 0) + taxCents); | budgetCents + taxCents);
 * The three charge-recurring-visits own-mistake branches (owner pop-up, 2026-10-14 ~3 PM CT, confirmed each):
 * @mutate supabase/functions/charge-recurring-visits/index.ts | // own-mistake full refund (owner, 2026-10-14): this run charged | // this run charged
 * @mutate supabase/functions/charge-recurring-visits/index.ts | // own-mistake full refund (owner, 2026-10-14), as Q415 (e): the visit | // as Q415 (e): the visit
 * @mutate supabase/functions/charge-recurring-visits/index.ts | // own-mistake full refund (owner, 2026-10-14): everything goes back. | // everything goes back.
 * @mutate supabase/functions/charge-recurring-visits/index.ts |   const refundCents = Number.isFinite(captured)\n    ? refundToPayerCents({ capturedCents: captured, actualFeeCents: actualOrEstimatedFeeCents(pi, captured), taxCents: chargeTaxCents(pi, knownTaxCents), taxBaseCents: knownTaxBaseCents }).refundCents |   const refundCents = Number.isFinite(captured)\n    ? captured
 * The Declutter sql-policy sites (2026-10-15): (a) a no-fault reason moved to a full refund, in the function and
 * in the table CHECK; the keep-card-fee amount refunding the fee; (b) a new reason added unclassified; the sites
 * sending something other than the row's refund_cents.
 * @mutate supabase/migrations/20261031231150_helpr_delivery_cant_finish.sql |     fee_policy = CASE WHEN reason IN ('seller_backed_out', 'seller_out', 'seller_no_show', 'not_as_described', 'helpr_fault') THEN |     fee_policy = CASE WHEN reason IN ('seller_backed_out', 'seller_out', 'seller_no_show', 'not_as_described') THEN
 * @mutate supabase/migrations/20261105042758_declutter_gift_refund_rows.sql |   v_policy := CASE WHEN p_reason IN ('seller_backed_out', 'seller_out', 'seller_no_show', 'not_as_described', 'helpr_fault', 'ship_lost') THEN |   v_policy := CASE WHEN p_reason IN ('seller_backed_out', 'seller_out', 'seller_no_show', 'not_as_described', 'ship_lost') THEN
 * @mutate supabase/migrations/20261105042758_declutter_gift_refund_rows.sql |     IF p_reason = 'helpr_fault' THEN |     IF p_reason = 'helpr_fault_x' THEN
 * @mutate supabase/migrations/20261105042758_declutter_gift_refund_rows.sql | WHEN p_reason IN ('buyer_cancelled', 'buyer_restarted_checkout', 'admin_no_fault', 'refund_request_full') THEN 'keep_card_fee' | WHEN p_reason IN ('buyer_cancelled', 'buyer_restarted_checkout', 'refund_request_full') THEN 'keep_card_fee'
 * @mutate supabase/migrations/20261026155251_declutter_refund_requests.sql | WHEN reason IN ('buyer_no_show', 'admin_buyer_fault') THEN 'keep_buyer_fee' | WHEN reason IN ('buyer_no_show') THEN 'keep_buyer_fee'
 * @mutate supabase/migrations/20261026155251_declutter_refund_requests.sql | WHEN fee_policy = 'keep_card_fee' THEN paid_cents - card_fee_cents | WHEN fee_policy = 'keep_card_fee' THEN paid_cents
 * @mutate supabase/migrations/20261026155251_declutter_refund_requests.sql |     'refund_request_full', 'refund_request_part'));   -- 141d |     'refund_request_full', 'refund_request_part', 'buyer_changed_mind'));   -- 141d
 * @mutate supabase/functions/declutter-money/index.ts |           amount: r.refund_cents, |           amount: r.refund_cents + r.attempts,
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |         amount: refund.refund_cents, |         payment_intent: paymentIntentId,
 * lh-money-escrow review of ecf5c93a0 (request-changes): each of its green mutations, now red. Function bodies
 * (M1 fee zeroed for one reason, M8 kept fee shrunk, M4 a caller passing no fee, M9 a caller recording our-mistake,
 * M5 the fee estimate, note 1 the reader projection); table statements (M2 an UPDATE, M6 a trigger, an order
 * card-fee UPDATE); the site (M3 the fee handed to the SQL, M12 a second amount spread in).
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql | 'duplicate_payment', p_amount_cents, p_card_fee_cents)); | 'order_closed', p_amount_cents, 0));
 * @mutate supabase/migrations/20261105042758_declutter_gift_refund_rows.sql |     v_fee := least(v_fee, p_paid_cents - 1); |     v_fee := least(v_fee, p_paid_cents - 1);\n    IF p_reason = 'admin_no_fault' THEN v_fee := 0; END IF;
 * @mutate supabase/migrations/20261105042758_declutter_gift_refund_rows.sql |     v_kept := v_order.premium_cents; |     v_kept := v_order.premium_cents;\n    v_kept := 1;
 * @mutate supabase/migrations/20261211212901_declutter_shipping_live_labels.sql | v_fee_reason, o.total_cents - v_reserved - v_ship,\n    public.declutter_card_fee_left(o.card_fee_cents, o.total_cents, v_reserved)); | v_fee_reason, o.total_cents - v_reserved - v_ship,\n    0);
 * @mutate supabase/migrations/20261014224914_declutter_slice3b_payments.sql | round(greatest(p_amount_cents, 0) * 0.029)::integer + 30 | 0
 * @mutate supabase/migrations/20261105042758_declutter_gift_refund_rows.sql | r.refund_cents - r.gift_refund_cents, r.attempts, | r.paid_cents - r.gift_refund_cents, r.attempts,
 * @mutate supabase/migrations/20261015042253_declutter_slice4_handover_payout.sql | ALTER TABLE public.declutter_refunds ADD COLUMN IF NOT EXISTS payment_livemode boolean; | UPDATE public.declutter_refunds SET card_fee_cents = 0, refund_cents = paid_cents WHERE fee_policy = 'keep_card_fee';\nALTER TABLE public.declutter_refunds ADD COLUMN IF NOT EXISTS payment_livemode boolean;
 * @mutate supabase/migrations/20261015042253_declutter_slice4_handover_payout.sql | ALTER TABLE public.declutter_refunds ADD COLUMN IF NOT EXISTS payment_livemode boolean; | CREATE TRIGGER trg_zero_fee BEFORE INSERT ON public.declutter_refunds FOR EACH ROW EXECUTE FUNCTION public.declutter_zero_fee();\nALTER TABLE public.declutter_refunds ADD COLUMN IF NOT EXISTS payment_livemode boolean;
 * @mutate supabase/migrations/20261015042253_declutter_slice4_handover_payout.sql | ALTER TABLE public.declutter_refunds ADD COLUMN IF NOT EXISTS payment_livemode boolean; | UPDATE public.declutter_orders SET card_fee_cents = 0;\nALTER TABLE public.declutter_refunds ADD COLUMN IF NOT EXISTS payment_livemode boolean;
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |       p_paid_at: paidAt,\n      p_card_fee_cents: fee, |       p_paid_at: paidAt,\n      p_card_fee_cents: 0,
 * @mutate supabase/functions/declutter-money/index.ts |           amount: r.refund_cents, |           amount: r.refund_cents,\n          ...({ amount: 0 }),
 * Re-review of a701ff757 (N-F the fee's source, N-H / N-G the row changed before the chain ends, N-J an edge write):
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |     const bt = typeof charge === "object" && charge ? charge.balance_transaction : null; |     const bt = { fee: 0 } as { fee: number };
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |   const answer = data as MarkPaidAnswer \| null; |   const answer = data as MarkPaidAnswer \| null;\n  if (answer && answer.result === "refund") (answer as { refund_cents: number }).refund_cents = amount;
 * @mutate supabase/functions/declutter-money/index.ts |   for (const r of refunds) { |   refunds.forEach((x) => { (x as { refund_cents: number }).refund_cents += 100; });\n  for (const r of refunds) {
 * @mutate supabase/functions/declutter-money/index.ts |   for (const r of refunds) { |   await admin.from("declutter_orders").update({ status: "paid" }).eq("id", "x");\n  for (const r of refunds) {
 * Shops (lead, shops-m3 run 3: the same reader for every family whose amount SQL decides):
 * @mutate supabase/migrations/20261112220952_shops_preorder_buyer_cancel_full_refund.sql |     WHEN p_reason IN ('buyer_cancelled', 'problem_no_fault', 'unpaid_close_tax') THEN 'keep_card_fee' |     WHEN p_reason IN ('buyer_cancelled', 'problem_no_fault', 'unpaid_close_tax') THEN 'full_platform_absorbs'
 * @mutate supabase/migrations/20261112220952_shops_preorder_buyer_cancel_full_refund.sql |     WHEN p_reason = 'problem_our_mistake' THEN 'full_platform_absorbs' |     WHEN p_reason IN ('problem_our_mistake', 'shop_removed') THEN 'full_platform_absorbs'
 * @mutate supabase/migrations/20261019071055_shops_refunds_cancels_strikes.sql |   CONSTRAINT shop_refunds_policy CHECK (fee_policy = public.shop_refund_fee_policy(reason)), |   CONSTRAINT shop_refunds_policy CHECK (fee_policy IN ('keep_card_fee', 'full_shop_pays_fee', 'full_platform_absorbs')),
 * @mutate supabase/migrations/20261222200300_sho201_shop_fee_on_delivery.sql |     SELECT o.*, CASE WHEN o.policy = 'keep_card_fee' THEN o.fee ELSE 0 END AS kept, |     SELECT o.*, 0 AS kept,
 * @mutate supabase/migrations/20261019071055_shops_refunds_cancels_strikes.sql |     'buyer_cancelled', 'shop_cancelled', 'no_ready_photo', 'shop_removed', |     'buyer_cancelled', 'shop_cancelled', 'no_ready_photo', 'shop_removed', 'goodwill',
 * @mutate supabase/functions/_shared/shopRefunds.ts |           amount: row.refund_cents, |           amount: row.refund_cents + 30,
 * @mutate supabase/functions/declutter-money/index.ts |         const done = await sendShopRefund(stripe, admin, r); |         r.refund_cents = r.refund_cents + 30;\n        const done = await sendShopRefund(stripe, admin, r);
 * @mutate supabase/functions/shop-checkout/index.ts |     const outcome = await sendShopRefund(await stripeForOrder(admin, o, "refund"), admin, row); |     const outcome = await sendShopRefund(await stripeForOrder(admin, o, "refund"), admin, { ...row, refund_cents: row.refund_cents + 30 });
 */
import { describe, it, expect } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { join, relative } from "node:path";
import { createHash } from "node:crypto";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs, migrationFiles, parseDefs } from "./helpers/effectiveFunctionDefs";

const ROOT = process.cwd();
const FN = join(ROOT, "supabase/functions");
// withheldFeeReturnCents (Q1915): a released withheld fee plus its kept tax, never the card fee.
const HELPERS = ["refundToPayerCents(", "crewFeeShareReturnCents(", "refundLessStripeFeeCents(", "withheldFeeReturnCents(", "posterCancelSplit("];
const OWN_MISTAKE_MARK = "own-mistake full refund (owner, 2026-10-14)";

type Kind = "keeps-fee" | "own-mistake" | "both" | "pass-through" | "sql-policy" | "helpr-fault" | "gift-face-value";

/**
 * Where a sql-policy site's amount comes from: the RPC it calls, the SQL function that reads refund_cents off the
 * row, the exact `amount` it sends, the identifier holding the row, and the source chain from the RPC to the call
 * (whitespace-collapsed fragments, comments blanked, EXACT, in order; the last one declares `row`, and nothing
 * between it and the call may assign to `row`). The chain includes the card fee the site hands the SQL.
 */
interface SqlSite {
  decidedBy: keyof typeof SQL_POLICIES; rpc: string; reader: string; amount: string; row: string; chain: string[];
  /** Functions in the site's file that must be called exactly `count` times (the one call that hands the row on). */
  calls?: Record<string, number>;
  /** The refund table the reader returns refund_cents from (default declutter_refunds). */
  table?: string;
  /**
   * A site in a SHARED sender that takes its row as a parameter (Shops: _shared/shopRefunds.ts sendShopRefund):
   * the row is read in each caller instead. Each feeder reads it through `rpc` (whose body returns refund_cents
   * straight off `table`), declares it by the pinned `chain`, and hands it on unchanged by `call`, called exactly
   * `calls` times in that file. The site's own `chain` then starts at the parameter.
   */
  feeders?: Array<{ file: string; rpc: string; row: string; chain: string[]; call: string; calls: Record<string, number>; /** The feeder reads another table (default: the family's). */ table?: string }>;
  /**
   * Every line of the site's file that names refund_cents (comments blanked, whitespace-collapsed), in order.
   * EXACT: a write to the row's refund_cents anywhere in the file (before the chain, on an alias) adds a line
   * and fails until reviewed (lh-money-escrow re-review of a701ff757, item 2).
   */
  mentions: string[];
}

/**
 * Every refund site, keyed by file and a substring of its call text. EXACT.
 * own-mistake entries are the owner's exceptions (2026-10-14, asked twice):
 * our own errors are refunded in full, card fee included.
 */
const REFUND_SITES: Array<{ file: string; key: string; kind: Kind; why: string; sql?: SqlSite }> = [
  { file: "supabase/functions/create-payment/index.ts", key: "cancel-escrow-", kind: "keeps-fee", why: "poster/admin cancel of a funded job" },
  { file: "supabase/functions/create-payment/index.ts", key: "refund-dispute-", kind: "keeps-fee", why: "Quick Refund of a dispute (card cost only)" },
  { file: "supabase/functions/create-payment/index.ts", key: "refund-general-", kind: "keeps-fee", why: "admin refund, full or partial" },
  { file: "supabase/functions/create-payment/index.ts", key: "refund-helpr-fault-", kind: "helpr-fault", why: "admin ruled the Helpr at fault: the card fee back (billed to the Helpr), a first job's $2 kept (Q2082 (b))" },
  { file: "supabase/functions/create-payment/index.ts", key: "helpr-fault-dispute-refund-", kind: "helpr-fault", why: "the same ruling from the dispute tools (Quick Refund of a disputed no-show / backout, Q2082 (b))" },
  { file: "supabase/functions/execute-dispute-split/index.ts", key: "poster_share", kind: "keeps-fee", why: "the poster's leg of a dispute split" },
  // A10 (owner, 2026-10-17): a Declutter setup job cancelled because the seller backed out comes back in full
  // (card fee included, the seller owes it); every other cancellation keeps the fee.
  { file: "supabase/functions/void-cancelled-payments/index.ts", key: "cancel-refund-", kind: "both", why: "cancelled job settlement; full for a seller-fault Declutter setup job (A10) and for a card our own capture-then-refused-hire race charged with nobody hired (Q2447)" },
  // Q1915 (owner 2026-10-21): a deleted crew member's late-cancel share, withheld when the job settled, goes back to
  // the person who posted it (plus the sales tax the cancel refund kept on it). The card fee stays kept.
  { file: "supabase/functions/void-cancelled-payments/index.ts", key: "crew-share-returned-", kind: "keeps-fee", why: "a deleted crew member's withheld fee share back to the person who posted the job (Q1915)" },
  { file: "supabase/functions/process-scheduled-payouts/index.ts", key: "crew-dispute-refund-", kind: "keeps-fee", why: "crew unfilled spots / crew dispute" },
  // Owner 2026-12-30 (question 1): only what is left of the card's FACE VALUE goes back. The buyer paid the face value plus a
  // one-time handling fee (giftCardHandlingFeeCents), and that fee is never part of it (checkGiftFaceValue).
  { file: "supabase/functions/_shared/departedGiftRefunds.ts", key: "departed-gift-refund-", kind: "gift-face-value", why: "a deleted account's unspent gift card money back to whoever bought the card" },
  { file: "supabase/functions/charge-recurring-visits/index.ts", key: "refunds.create(params, opts)", kind: "pass-through", why: "createRefundOnce: callers checked below" },
  {
    // Shops M3 (20261019071055): the shared sender sends exactly a shop_refunds row's refund_cents. The amount is
    // decided in SQL (shop_refund_amounts by reason, held by the shop_refunds CHECKs); the row comes from
    // shop-checkout's tap (shop_refund_to_send) and declutter-money's retry (shop_refunds_due).
    // Helpr delivery (20261106194913, money review owed): the same sender also sends a shop_delivery_refunds row
    // (table "delivery", shop_delivery_refunds_due): the delivery price alone, in full, when no Helpr took it or the
    // order closed before the pickup (Declutter's own-mistake delivery refund, row 40, registered below for Declutter).
    file: "supabase/functions/_shared/shopRefunds.ts", key: "payment_intent: row.payment_intent_id", kind: "sql-policy",
    why: "Shops refund row, sent by the tap or the retry",
    sql: {
      decidedBy: "shop_refund_amounts", rpc: "shop_refunds_due", reader: "shop_refunds_due", table: "shop_refunds",
      amount: "row.refund_cents", row: "row",
      chain: ["export async function sendShopRefund(stripe: Stripe, admin: Db, row: ShopRefundRow, table: ShopRefundTable = \"order\"): Promise<ShopRefundOutcome> {"],
      feeders: [
        {
          file: "supabase/functions/shop-checkout/index.ts", rpc: "shop_refund_to_send", row: "row",
          chain: [
            "const { data, error } = await admin.rpc(\"shop_refund_to_send\", { p_refund_id: refundId });",
            "const row = ((data ?? []) as ShopRefundRow[])[0];",
          ],
          call: "sendShopRefund(await stripeForOrder(admin, o, \"refund\"), admin, row)", calls: { sendShopRefund: 2 },
        },
        {
          file: "supabase/functions/declutter-money/index.ts", rpc: "shop_refunds_due", row: "r",
          chain: [
            "const dueRefunds = await admin.rpc(\"shop_refunds_due\", { p_limit: BATCH });",
            "for (const r of (dueRefunds.data ?? []) as ShopRefundRow[]) {",
          ],
          call: "sendShopRefund(stripe, admin, r)", calls: { sendShopRefund: 3 },
        },
        {
          // Helpr delivery (20261106194913): the delivery price alone, refund_cents = the order's frozen delivery_cents
          // (shop_delivery_refund), sent in full (own-mistake, as Declutter's row 40 delivery refund).
          file: "supabase/functions/declutter-money/index.ts", rpc: "shop_delivery_refunds_due", row: "r", table: "shop_delivery_refunds",
          chain: [
            "const dueDelivery = await admin.rpc(\"shop_delivery_refunds_due\", { p_limit: BATCH });",
            "for (const r of (dueDelivery.error ? [] : (dueDelivery.data ?? [])) as ShopRefundRow[]) {",
          ],
          call: "sendShopRefund(stripe, admin, r, \"delivery\")", calls: { sendShopRefund: 3 },
        },
        {
          // SHO-301 (20261222200304): part of the price an admin gave back, exactly a shop_refund_parts row's refund_cents
          // (shop_refund_part_amounts); the shop side pays Stripe's fee, as every shop-pays refund does.
          // shop-checkout sends the same row (as jsonb from shops_admin_refund_part) the moment the admin presses; counted there.
          file: "supabase/functions/declutter-money/index.ts", rpc: "shop_refund_parts_due", row: "r", table: "shop_refund_parts",
          chain: [
            "const dueParts = await admin.rpc(\"shop_refund_parts_due\", { p_limit: BATCH });",
            "for (const r of (dueParts.error ? [] : (dueParts.data ?? [])) as ShopRefundRow[]) {",
          ],
          call: "sendShopRefund(stripe, admin, r, \"part\")", calls: { sendShopRefund: 3 },
        },
      ],
      mentions: [
        "refund_cents: number;",
        "if (!Number.isInteger(row.refund_cents) || row.refund_cents <= 0) {",
        "amount: row.refund_cents,",
        "fields: { Refund: row.refund_id, Order: row.order_id, Cents: String(row.refund_cents) },",
      ],
    },
  },
  { file: "supabase/functions/charge-recurring-visits/index.ts", key: "visitRefundKey(stripe, intent.id)", kind: "own-mistake", why: "a second charge for one visit (our double charge; owner pop-up 2026-10-14 ~3 PM CT)" },
  { file: "supabase/functions/stripe-webhook/handlers/settleOnboardingFee.ts", key: "ONBOARDING_FEE_CENTS", kind: "own-mistake", why: "the $2 setup fee charged twice" },
  // Q2352 (owner 2026-10-22, terms #9: charged ONCE per account): a Declutter order that carried the setup fee
  // after the account had paid it elsewhere first sends exactly that fee back (declutter_claim_setup_fee: refund_due).
  { file: "supabase/functions/stripe-webhook/handlers/declutterCheckout.ts", key: "payment_intent: feeIntentId", kind: "own-mistake", why: "the $2 setup fee charged a second time on a Declutter order (Q2352)" },
  { file: "supabase/functions/stripe-webhook/handlers/refundDuplicateFunding.ts", key: "duplicate-funding-refund:", kind: "own-mistake", why: "a second payment for an already-funded job" },
  { file: "supabase/functions/_shared/cardHold.ts", key: "card-hold-nobody-refund-", kind: "own-mistake", why: "Q2399: a held card captured for a job that closed with nobody hired (a capture racing the close); the hold model charges only at a hire" },
  { file: "supabase/functions/_shared/cardHold.ts", key: "instant-book-refund-", kind: "own-mistake", why: "CMP-4 (lead 2026-11-01): an instant booking charged whose hire was then refused; the job is closed for review and refunded in full (instantBookRefund.ts)" },
  { file: "supabase/functions/stripe-webhook/handlers/settleRecurringVisitCheckout.ts", key: "recurring-visit-refund:", kind: "own-mistake", why: "a visit checkout we could not settle" },
  // Shops custom orders slice 2b (20261106215722, money review owed): the rest of a deposit order paid when the order
  // no longer owed it (a second payment, or one that landed after the order closed): shop_balance_paid answers
  // 'refund' and the payment goes back in full (a payment we could not use, as Q1929).
  { file: "supabase/functions/_shared/shopBalance.ts", key: "shop-balance-refund-", kind: "own-mistake", why: "the rest of a Shops deposit order paid twice, or paid after the order closed (shop_balance_paid answered refund)" },
  {
    file: "supabase/functions/declutter-money/index.ts", key: "payment_intent: r.payment_intent_id", kind: "sql-policy",
    why: "Declutter refund queue: a refund row the webhook did not finish",
    sql: {
      decidedBy: "declutter_record_refund", rpc: "declutter_refunds_due", reader: "declutter_refunds_due",
      amount: "r.refund_cents", row: "r",
      chain: [
        "const [refundsRes, payoutsRes, helprRes, deliveryRes] = await Promise.all([ admin.rpc(\"declutter_refunds_due\", { p_limit: BATCH }),",
        "const refunds = (refundsRes.data ?? []) as RefundDue[];",
        "for (const r of refunds) {",
      ],
      mentions: [
        // Payout readiness: the eight skipRow lines pass refund_cents to noteWaiting for the wait record and the ops
        // page (an amount shown, never sent); skipRow defers the row and moves no money.
        "refund_cents: number;",
        "refund_cents: number;",
        // Q1929: the raise-refund row's type (its own charge, step 4b; never a declutter_refunds row).
        "refund_cents: number;",
        // Q2106 S3b: the row total (card part + gift share) shown on a wait record (skipRow: never sent), and the
        // queue's card part (decided in declutter_refunds_due) read for the gift-only branch.
        "const rowTotal = r.refund_cents + Math.max(0, Number(r.gift_refund_cents ?? 0));",
        "const cardCents = Math.max(0, r.refund_cents);",
        "amount: r.refund_cents,",
        "message: `Stripe answered ${refund.status} for refund row ${r.refund_id} (${dollars(r.refund_cents)}, order ${r.order_id ?? \"none\"}). ${r.attempts + 1 >= 12 ? \"That was the last try: refund it by hand.\" : \"It will be retried with back-off.\"}`,",
        // Q2106 S3b step 4 part 2: the delivery queue's card part (decided in declutter_delivery_refunds_due) read for
        // the gift-only branch; the wait records show the row total (dTotal, never sent).
        "const dCard = Math.max(0, d.refund_cents);",
        "payment_intent_id: piId, refund_cents: d.refund_cents, attempts: d.attempts, livemode: null,",
        "amount: d.refund_cents,",
        "message: `Stripe answered ${dRefund.status} for ${part} refund ${d.delivery_refund_id} (${dollars(d.refund_cents)}, order ${d.order_id}). ${d.attempts + 1 >= 12 ? \"That was the last try: refund it by hand.\" : \"It will be retried with back-off.\"}`,",
        // DEC-270 / FTU-0815 (Q3-42): the buyer's refund email also gets the order id, for its title (the items) and
        // its link to that order; the amount it states is unchanged.
        "await tellBuyerRefunded(admin, d.buyer_id, d.refund_cents, dGift, d.order_id);",
        // Q1929, step 4b: a raise refund's page text, the mode resolver's input, the amount it sends (the raise row's
        // refund_cents, decided in SQL) and the buyer's email. None writes a refund_cents.
        "`Raise ${x.raise_id} (${dollars(x.refund_cents)} to the buyer of order ${x.order_id}, payment ${x.payment_intent_id}) was not refunded: ${stuck}. Refund it by hand in Stripe; the refund settles the raise.`);",
        "payment_intent_id: x.payment_intent_id, refund_cents: x.refund_cents, attempts: x.attempts, livemode: x.livemode,",
        "amount: x.refund_cents,",
        "message: `Stripe answered ${xRefund.status} for raise refund ${x.raise_id} (${dollars(x.refund_cents)}, order ${x.order_id}). ${x.attempts + 1 >= 12 ? \"That was the last try: refund it by hand.\" : \"It will be retried with back-off.\"}`,",
        "await tellBuyerRefunded(admin, x.buyer_id, x.refund_cents, 0, x.order_id);",
      ],
    },
  },
  // Slice 5 (owner row 40, 2026-10-14): no Helpr took the delivery in 48 h, or an admin paid the seller on a
  // delivery that never happened: the DELIVERY FEE alone goes back in full (the buyer did nothing wrong; the
  // service we sold did not happen). Amount = declutter_delivery_refunds.refund_cents = the order's frozen
  // delivery_cents (declutter_delivery_refund, 20261017055505).
  { file: "supabase/functions/declutter-money/index.ts", key: "payment_intent: piId", kind: "own-mistake", why: "Helpr delivery fee back: no Helpr in 48 h (row 40) or the delivery never happened" },
  // Q1929 (owner 2026-10-21: build the raise): a delivery-pay RAISE is its own charge. It goes back in full when
  // the delivery we sold did not happen (no Helpr, damage, a cancel that was not the buyer's) or our system took a
  // payment it could not use (the delivery stopped waiting, a replaced page, a wrong amount). A sale cancelled for
  // the buyer's own reason keeps the raise's card fee: decided in SQL (declutter_delivery_raises_on_task_close,
  // CHECK declutter_delivery_raises_refund_amount, 20261021185418; proven by declutterDeliveryRaise.pglite.mjs).
  { file: "supabase/functions/declutter-money/index.ts", key: "payment_intent: x.payment_intent_id", kind: "own-mistake", why: "delivery-pay raise back on its own charge: the delivery never had a Helpr, or a payment we could not use (Q1929)" },
  {
    file: "supabase/functions/stripe-webhook/handlers/declutterCheckout.ts", key: "payment_intent: paymentIntentId", kind: "sql-policy",
    why: "Declutter payment the order could not take (declutter_mark_order_paid answered refund)",
    sql: {
      decidedBy: "declutter_record_refund", rpc: "declutter_mark_order_paid", reader: "declutter_refund_answer",
      amount: "refund.refund_cents", row: "refund",
      chain: [
        // The card fee handed to the SQL: Stripe's own balance-transaction fee, else null (the SQL estimates it),
        // from the retrieve call on (re-review item 1).
        "const pi = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: [\"latest_charge.balance_transaction\"] });",
        "const charge = pi.latest_charge as Stripe.Charge | string | null;",
        "const bt = typeof charge === \"object\" && charge ? charge.balance_transaction : null;",
        "const fee = typeof bt === \"object\" && bt ? bt.fee : null;",
        "fee: typeof fee === \"number\" && Number.isInteger(fee) && fee >= 0 ? fee : null,",
        "const amount = session.amount_total;",
        "const facts = await chargeFacts(stripe, paymentIntentId, logStep); const fee = facts.fee;",
        // Q2307: an order a party has left is refunded by declutter_refund_party_gone (order_closed, the platform carries
        // the fee), any other order is decided by declutter_mark_order_paid; both answer through declutter_refund_answer.
        "const { data, error } = partyGone ? await supabase.rpc(\"declutter_refund_party_gone\", { p_order_id: orderId, p_payment_intent_id: paymentIntentId, p_amount_cents: amount, p_card_fee_cents: fee, }) : await supabase.rpc(\"declutter_mark_order_paid\", { p_order_id: orderId, p_payment_intent_id: paymentIntentId, p_amount_cents: amount, p_paid_at: paidAt, p_card_fee_cents: fee, });",
        "const answer = data as MarkPaidAnswer | null;",
        "const refunded = await executeRefund(ctx, paymentIntentId, answer, orderId);",
        "refund: Extract<MarkPaidAnswer, { result: \"refund\" }>,",
      ],
      calls: { executeRefund: 1, chargeFacts: 1 },
      mentions: [
        "result: \"refund\"; refund_id: string; reason: string; fee_policy: string; refund_cents: number; refund_status: string;",
        // Fix queue 1203 Q4-10 DEC-468: the refund email's words in English and Spanish; the amount is still answer.refund_cents.
        "en: `${dollars(answer.refund_cents)} is on its way back to your card. Card refunds usually show up in 5 to 10 business days.`,",
        "es: `${dollars(answer.refund_cents)} va de regreso a su tarjeta. Los reembolsos a tarjeta suelen aparecer en 5 a 10 días hábiles.`,",
        "amount: refund.refund_cents,",
        "message: `Refund ${refund.refund_id} (${refund.reason}, ${dollars(refund.refund_cents)}) for order ${orderId} could not be created; the webhook asks Stripe to redeliver.`,",
      ],
    },
  },
];

const MIGRATIONS = join(ROOT, "supabase/migrations");

// Q2704: the SQL checks replay ~1,800 migrations (2026-11-03); read, blank and replay each once per run (the coverage run hit
// the 60 s timeout re-reading them for every policy, constraint and site). Lazy, so a vacuity mutation is still read.
let effDefsMemo: ReturnType<typeof effectiveDefs> | null = null;
const effDefs = () => (effDefsMemo ??= effectiveDefs(MIGRATIONS));
let migFilesMemo: string[] | null = null;
const migFiles = () => (migFilesMemo ??= migrationFiles(MIGRATIONS));
const migRawMemo = new Map<string, string>();
const migRaw = (file: string) => {
  let t = migRawMemo.get(file);
  if (t === undefined) migRawMemo.set(file, (t = readFileSync(join(MIGRATIONS, file), "utf8")));
  return t;
};
const migCodeMemo = new Map<string, string>();
const migCode = (file: string) => {
  let t = migCodeMemo.get(file);
  if (t === undefined) migCodeMemo.set(file, (t = blankSqlComments(migRaw(file))));
  return t;
};

/**
 * Every place app or edge code (supabase/functions and src, tests and the generated types excluded) touches the
 * Declutter money tables or a card fee directly: each `.from("declutter_refunds" | "declutter_orders")` call
 * up to its `;`, and each line naming card_fee_cents / p_card_fee_cents. EXACT, in file order. The service key
 * bypasses RLS, so an edge `.update({ card_fee_cents: 0 })` would let a refund return the fee with every SQL pin
 * still green (lh-money-escrow re-review of a701ff757, item 3). Today they are reads and the one pinned fee.
 */
const TS_MONEY_TOUCHES: string[] = [
  // Shops M4: the admin Shops orders screen's row TYPE names the order's recorded card fee (shown, never written).
  "src/components/admin/AdminShopsOrders.tsx: card_fee_cents: number | null; handover_mode: string; problem_at: string; problem_note: string; ready_at: string | null; is_seed: boolean;",
  // Q2170: the admin "Bill the Helpr" button READS whether the ruling is billed yet (no write; the bill is server-side).
  'src/components/admin/helprFault/BillHelprFaultButton.tsx: .select("card_fee_cents")',
  "src/components/admin/helprFault/BillHelprFaultButton.tsx: if (live) setUnbilled({ jobId, value: !error && !!data && data.card_fee_cents == null });",
  // FTUD-120 (money review 12-12): the buyer's no-Helpr cancel sheet SHOWS what they paid for the item as
  // refund_cents + card_fee_cents, the two sums declutter_no_helpr_choice returns (v_paid - v_fee and v_fee, so the sum is
  // v_paid); shown, never written. The refund itself is still the server's, keeping the card fee.
  'src/components/declutter/DeclutterNoHelpr.tsx: {t("dnh.sheetBody", { refund: formatPrice(c.refund_cents), paid: formatPrice(c.refund_cents + c.card_fee_cents), delivery: formatPrice(c.delivery_refunded_cents) })}',
  // FTU-0167 (fix queue 12-03 Q3-08): Browse's newcomer line COUNTS the member's own Declutter orders (head-only, id) to
  // tell whether they have used the section; no money column, no write.
  'src/components/sections/sectionUsed.ts: .from("declutter_orders").select("id", head).eq("buyer_id", userId), ])',
  // Q2-02 SHO-295: the Shops order card's refund line READS the recorded refund's fee policy and card fee to say the shop
  // paid the card fee (shown, never written; the amounts are shop_refund_amounts').
  'src/components/shops/ShopOrderRefundLine.tsx: words = r.fee_policy === "full_shop_pays_fee" && r.card_fee_cents > 0',
  'src/components/shops/ShopOrderRefundLine.tsx: ? t("sho.refund.shopFee", { fee: formatCents(r.card_fee_cents) })',
  // Q1929: the buyer's raise panel row TYPE names each raise's card fee (shown, never written).
  "src/lib/declutter/deliveryRaise.ts: card_fee_cents: number;",
  // BUY-2: the buyer's no-Helpr choice row TYPE names the card fee declutter_no_helpr_choice reports (read only, never written;
  // members see only "You get $X back", membersSeeNoFeeWords).
  "src/lib/declutter/noHelpr.ts: card_fee_cents: number;",
  // DEC-174 (Q4-18): the seller's cancelled note READS the order's refund ids to find the card fee still owed for it
  // (declutter_seller_fee_debts by refund_id, the seller's own). No money column of the refund, no write.
  'src/lib/declutter/orderFeeDebts.ts: .from("declutter_refunds").select("id, order_id").in("order_id", [...orderIds])) ?? []) as { id: string',
  // A3-18/19 (20261101230519): READS the order's book_by and the window chosen at checkout (column grants), the ONE
  // source of the cards' "by <date>" and chosen time; no money column, no write.
  'src/lib/declutter/orderPickupTimes.ts: .from("declutter_orders").select("id, book_by, pickup_slot_start, pickup_slot_end").in("id", orderIds)',
  // A3-112 Money > Spent (Builder 151 read it): READS the buyer's own paid orders' id, status, total and date (the
  // Receipts rule); no fee column, no write.
  'src/lib/declutter/purchaseSpend.ts: .from("declutter_orders").select("id, status, total_cents, paid_at").eq("buyer_id", userId).not("paid_at", "is", null), ) ?? []) as PurchaseOrder[]',
  // Declutter reviews (Builder 3c s3): READS the order's two parties to name who is being reviewed; no money column, no write.
  'src/lib/declutter/reviews.ts: .from("declutter_orders").select("buyer_id, seller_id").eq("id", orderId).maybeSingle(), ) as { buyer_id: string | null',
  // Q2-02 SHO-295: the Shops order row TYPE names the refund's recorded card fee, and ORDER_COLUMNS embeds the order's
  // shop_refunds rows read-only (RLS: the order's two parties) so both sides see what was refunded; no write.
  "src/lib/shops/orders.ts: card_fee_cents: number;",
  'src/lib/shops/orders.ts: "shop_refunds (refund_cents, kept_cents, tax_kept_cents, status, executed_at, fee_policy, card_fee_cents)";',
  // FTU-0070 (fix queue 12-03 Q3-05): Get started's buying step COUNTS the member's own paid Declutter orders (head-only,
  // id) to tick itself; no money column, no write.
  'src/pages/home/homeDashboard/GetStartedGuide.tsx: .from("declutter_orders").select("id", head).eq("buyer_id", id).not("paid_at", "is", null)) > 0 : false',
  // Vinted vs Declutter part 2 #6 (Help starts from your orders): READS the member's own last 3 paid orders (id, paid_at;
  // RLS own rows) to link each to Report a problem; no amount or fee column, no write.
  'src/pages/info/helpCenter/HelpRecentOrders.tsx: .from("declutter_orders").select("id, paid_at").eq("buyer_id", userId).not("paid_at", "is", null) .order("paid_at", { ascending: false }).limit(3), ) ?? []) as { id: string }[]',
  // Board 177 Receipts: READS the buyer's own paid orders (total and date) to list what left their card; no fee column, no write.
  // DB-13 (audit 2026-10-30): also the order's item, delivery, shipping and tax amounts for the receipt's lines; still no fee column.
  'src/pages/profile/Receipts.tsx: .from("declutter_orders") .select("id, status, total_cents, paid_at, items_cents, premium_cents, delivery_cents, shipping_cents, tax_cents") .eq("buyer_id", uid!) .not("paid_at", "is", null), ) ?? []) as PaidOrderRow[], })',
  // Q2171 (b94-fee-debt-blocks-delete): the .or() filter findFeeDebtOwed READS job_helpr_fault_rulings with (select id) to block
  // self-delete while a fault ruling's card fee is unpriced or unpaid; no write, refund or fee change.
  'supabase/functions/_shared/accountPurge.ts: export const FEE_DEBT_RULING_FILTER = "card_fee_cents.is.null,card_fee_remaining_cents.gt.0";',
  // F179 (11-09): the Declutter receipt email READS the order's recorded lines to show them; it writes nothing.
  'supabase/functions/_shared/declutterSellerEmail.ts: .from("declutter_orders") .select("handover, items_cents, bundle_discount_cents, premium_cents, delivery_cents, shipping_cents, pickup_slot_start, pickup_slot_end") .eq("id", orderId).maybeSingle()',
  // Q3-38 (FTU-0572): the "You sold" email reads how the item goes and the booked slot; a read, no money column.
  'supabase/functions/_shared/declutterSellerEmail.ts: .from("declutter_orders").select("handover, pickup_slot_start, pickup_slot_end").eq("id", orderId).maybeSingle()',
  // DEC-126 (12-13): the gift-card-only receipt and "You sold" emails READ the order's seller, handover, amounts and
  // setup-fee state to word them; a read, it writes nothing and decides no refund or fee.
  'supabase/functions/_shared/declutterSellerEmail.ts: .from("declutter_orders") .select("seller_id, handover, items_cents, delivery_cents, setup_fee_cents, setup_fee_state").eq("id", orderId).maybeSingle()',
  // Q2245 (owner MASTER-LIST 10-21): the card fee a lapsed series Helpr owes for a visit refunded to the poster
  // IN FULL (bill_helpr_card_fee_debt, once per visit payment); a Helpr debt, never a refund amount or fee change.
  'supabase/functions/_shared/helprFaultFee.ts: p_card_fee_cents: cents,',
  // Q2259 S3/S6 (shipping, testers only): the label worker moves a ship order's card hold state (ship_capture held ->
  // captured/lost) only from 'held', READS paid ship orders whose hold is still held (to capture after the label), and
  // READS one order's status/hold/PaymentIntent for a shipment. No amount, fee or refund column is read or written;
  // a lost hold closes through declutter_ship_hold_released (no charge, no refund row).
  'supabase/functions/_shared/shipLabelRun.ts: .from("declutter_orders").update({ ship_capture: st }) .eq("id", orderId).eq("ship_capture", "held").select("id")',
  'supabase/functions/_shared/shipLabelRun.ts: .from("declutter_orders") .select("id, status, ship_capture, stripe_payment_intent_id") .eq("status", "paid").eq("handover", "ship").eq("ship_capture", "held").limit(50)',
  'supabase/functions/_shared/shipLabelRun.ts: .from("declutter_orders") .select("status, ship_capture, stripe_payment_intent_id").eq("id", s.declutter_order_id).maybeSingle()',
  // Shops M1: the card fee Stripe kept at capture, recorded on the order (no refund here).
  // Shops custom orders 2b (money review owed): the card fee Stripe kept on the rest's own payment, recorded on the
  // order as balance_card_fee_cents by shop_balance_paid (no refund here).
  'supabase/functions/_shared/shopBalance.ts: p_order_id: orderId, p_payment_intent_id: pi.id, p_card_fee_cents: feeOf(pi),',
  'supabase/functions/_shared/shopHolds.ts: const { error } = await admin.rpc("shop_order_captured", { p_order_id: orderId, p_card_fee_cents: fee });',
  // Q2170: admin_bill_helpr_fault READS the ruling's card fee (already billed?) and audits what it billed; the
  // only write is bill_helpr_fault_card_fee below (once per ruling), never a card_fee_cents update.
  'supabase/functions/create-payment/index.ts: .from("job_helpr_fault_rulings").select("helper_id, card_fee_cents").eq("job_id", jobId).maybeSingle();',
  "supabase/functions/create-payment/index.ts: if (ruling.card_fee_cents != null) {",
  "supabase/functions/create-payment/index.ts: return reply({ success: true, alreadyBilled: true, helprFault: { cardFeeBilledCents: ruling.card_fee_cents, billFailed: false, helprGone } }, 200);",
  "supabase/functions/create-payment/index.ts: details: { helper_id: ruling.helper_id, stripe_refund_id: faultRefund.id, card_fee_cents: cardFeeCents, card_fee_billed_cents: bill.billedCents, bill_failed: bill.failed },",
  // Q2082 (b): the card fee a Helpr at fault is billed (bill_helpr_fault_card_fee), and its page if that fails.
  'supabase/functions/create-payment/index.ts: p_card_fee_cents: Math.max(0, Math.round(cardFeeCents ?? 0)),',
  'supabase/functions/create-payment/index.ts: fields: { job_id: jobId, helper_id: helperId, card_fee_cents: String(cardFeeCents ?? "") },',
  // Q2403 (builder 144): READS the open order's frozen setup fee too, to close its page first when the fee changed; no write.
  // Q2259 S3 (ship checkout): also READS the order's shipping_quote_id to price the shipping line from the frozen quote;
  // no fee column, no write.
  // Fix queue 1203 Q1-05 (DEC-123): orderGift READS the order's gift_cents and gift_card_id (reads only).
  'supabase/functions/declutter-checkout/index.ts: .from("declutter_orders").select("gift_cents, gift_card_id").eq("id", orderId).maybeSingle()',
  'supabase/functions/declutter-checkout/index.ts: .from("declutter_orders") .select("id, handover, stripe_checkout_session_id, delivery_cents, bundle_discount_cents, pickup_slot_start, setup_fee_cents, shipping_quote_id") .eq("buyer_id", user.id).eq("seller_id", sellerId).eq("status", "awaiting_payment").maybeSingle()',
  // Q2352: READS the setup fee the order froze, to put it on its own Stripe line; no refund, no write.
  'supabase/functions/declutter-checkout/index.ts: .from("declutter_orders").select("setup_fee_cents") .eq("id", order.order_id).maybeSingle()',
  'supabase/functions/declutter-checkout/index.ts: .from("declutter_orders").select("stripe_checkout_session_id, status") .eq("id", order.order_id).maybeSingle()',
  // Q1929 raise_pay: the raise row's card fee (decided by declutter_delivery_raise_start in SQL) is checked to add up
  // and sent with the raise as ONE Stripe line the BUYER pays (raise_cents + card_fee_cents = total_cents, checked
  // above; issue #3672, members never see a fee line); the order is READ for its two parties. No refund, no write.
  "supabase/functions/declutter-checkout/index.ts: type RaiseRow = { raise_id: string; raise_cents: number; card_fee_cents: number; total_cents: number; superseded_session_id: string | null };",
  'supabase/functions/declutter-checkout/index.ts: .from("declutter_orders") .select("buyer_id, seller_id").eq("id", orderId).maybeSingle()',
  "supabase/functions/declutter-checkout/index.ts: if (!raise?.raise_id || raise.raise_cents !== raiseCents || raise.raise_cents + raise.card_fee_cents !== raise.total_cents) {",
  'supabase/functions/declutter-checkout/index.ts: { quantity: 1, price_data: { currency: "usd", unit_amount: raise.raise_cents + raise.card_fee_cents,',
  // DEC-129 (Q4-10) remove_line: READS the cart line's order status and its open page id, to close that Stripe page
  // before the buyer's own declutter_remove_cart_item runs. No money column, no refund, no fee, no write here.
  'supabase/functions/declutter-checkout/index.ts: .from("declutter_orders") .select("status, stripe_checkout_session_id").eq("id", orderId).maybeSingle()',
  // Q1934: the seller payout READS whether the order's damaged-in-delivery refund already went (then it is sent from
  // the platform balance, no source_transaction). No money column, no write.
  'supabase/functions/declutter-money/index.ts: .from("declutter_refunds").select("id") .eq("order_id", p.order_id).eq("reason", "delivery_damage").eq("status", "succeeded").limit(1)',
  // DEC-281/282 (Q4-32): a card dispute READS which Declutter orders the disputed payment intent paid, to hold their
  // payouts. It selects only the order ids; no money column, no write, no refund amount.
  'supabase/functions/stripe-webhook/handlers/_declutterDispute.ts: .from("declutter_orders").select("id").eq("stripe_payment_intent_id", piId)',
  // Q1929 settleRaise: READS the order's buyer to check the raise page's payer. No money column, no write.
  'supabase/functions/stripe-webhook/handlers/declutterCheckout.ts: .from("declutter_orders").select("buyer_id").eq("id", meta.order_id).maybeSingle()',
  'supabase/functions/stripe-webhook/handlers/declutterCheckout.ts: .from("declutter_orders").select("buyer_id, seller_id, handover, items_cents, delivery_cents").eq("id", orderId).maybeSingle()',
  // Q2307: the same Stripe fee handed to declutter_refund_party_gone (an order a party has left), then to mark_order_paid.
  "supabase/functions/stripe-webhook/handlers/declutterCheckout.ts: p_card_fee_cents: fee,",
  "supabase/functions/stripe-webhook/handlers/declutterCheckout.ts: p_card_fee_cents: fee,",
  // Q2352 rebase reviews: the receipt reads whether the claim won (read only); a hand refund of exactly a fee owed
  // back is found (read only) and recorded through declutter_setup_fee_refunded, never as a refund of the sale.
  'supabase/functions/stripe-webhook/handlers/declutterCheckout.ts: .from("declutter_orders").select("setup_fee_state").eq("id", orderId).maybeSingle()',
  // Q2352: reads the setup fee owed back (state refund_due); writes nothing, the refund is recorded by RPC.
  'supabase/functions/stripe-webhook/handlers/declutterCheckout.ts: .from("declutter_orders") .select("setup_fee_cents, setup_fee_state, stripe_payment_intent_id").eq("id", orderId).maybeSingle()',
  // Q2106 S3b: a READ of the row's gift share; a row with one is left to declutter-money (gift restored first, card part only).
  'supabase/functions/stripe-webhook/handlers/declutterCheckout.ts: .from("declutter_refunds") .select("gift_refund_cents").eq("id", refund.refund_id).maybeSingle()',
  'supabase/functions/stripe-webhook/handlers/declutterCheckout.ts: .from("declutter_orders") .select("id, setup_fee_cents").eq("stripe_payment_intent_id", paymentIntentId).eq("setup_fee_state", "refund_due").maybeSingle()',
  // Q1940 (a) (builder 144; lh-money-escrow approve 11-01, ~/.lh-shots/verdicts/b144.txt): a late payment on a seller-fault Declutter setup job, refunded in full as a duplicate
  // funding; the card fee Stripe kept (from the retrieved PaymentIntent) goes to the seller's debt, never into a refund.
  "supabase/functions/stripe-webhook/handlers/refundDuplicateFunding.ts: p_card_fee_cents: cardFeeCents,",
  // A10: the card fee Stripe kept on a seller-fault setup job's charge, billed to the seller after the full refund.
  "supabase/functions/void-cancelled-payments/index.ts: p_card_fee_cents: cardFeeCents,",
  // Q1940 (b) (builder 140; lh-money-escrow approve 11-01, ~/.lh-shots/verdicts/b140.txt): the same bill on the "already been refunded" catch, before settling; the
  // card fee Stripe kept (from the retrieved PaymentIntent) goes to the seller's debt, never into a refund amount.
  "supabase/functions/void-cancelled-payments/index.ts: p_card_fee_cents: cardFeeCents,",
];

/**
 * Refund amounts decided in SQL, pinned. `migration` must hold the NEWEST
 * definition of the function and of every constraint below; each `text` is the
 * whitespace-collapsed body (comments blanked) and is EXACT.
 *
 * Declutter (slices 3b + 4, owner 2026-10-14 and rows 19/60/95): the reason
 * decides the fee policy and the policy decides the amount, in a table CHECK
 * and again in declutter_record_refund. Fee outcome per policy:
 *   full_platform_absorbs  our own mistake: everything goes back (the ONLY full refund we pay for);
 *   full_seller_pays_fee   the seller's fault: everything goes back, and the card fee Stripe kept
 *                          becomes a declutter_seller_fee_debts row taken from the seller's payouts;
 *   keep_card_fee          refund = paid - the card fee;
 *   keep_buyer_fee         refund = paid - the buyer's fee (premium_cents, 5% + 70c under F1).
 * Proven by the PGlite proofs listed (every reason and policy named there).
 */
/**
 * One refund family whose amount SQL decides (Declutter, Shops): read the same way for each, so "we never absorb a
 * fee" is machine-checked per family, not per copy of a reader (lead, shops-m3 run 3).
 */
interface SqlPolicy {
  /** The migration holding the NEWEST definition of the decider, every policy source and the reason CHECK. */
  migration: string;
  /** When the decider FUNCTION was restated later than the constraints (a notice-only change), its newest file. The
   * function's policy CASE is still read and must equal the pinned map; the constraints stay pinned to `migration`. */
  functionMigration?: string;
  proofs: string[];
  /** The table CHECK listing the reasons a refund row may carry: exactly the classified reasons. */
  reasonCheck: string;
  /** Every place the reason -> fee policy map is decided, each read as a plain CASE (subject IN (...) THEN '...'). */
  policySources: Array<{ where: string; kind: "constraint" | "function"; name: string; pattern: RegExp; subject: string; /** Its own newest file, when neither migration nor functionMigration holds it. */ migration?: string }>;
  reasons: Record<string, string>;
  /** Our own mistakes, the only reasons the platform refunds the fee on (owner, 2026-10-14). EXACT. */
  ownMistakes: string[];
  constraints: Array<{ name: string; file: string; text: string }>;
  /** Which SQL functions decide, feed or can change this family's refund amount (all pinned in `functions`). */
  touches: (text: string) => boolean;
  /** A trigger on this table runs a function that is pinned too. */
  triggerTable: string;
  /** Tables whose top-level statements are pinned in `statements` (only: just those naming it). */
  pinnedTables: Array<{ table: string; only?: RegExp }>;
  functions: Record<string, string>;
  statements: Record<string, string[]>;
  /** Fragments (whitespace-collapsed, comments blanked) each named function's newest body must contain. */
  bodies: Record<string, string[]>;
}

const SQL_POLICIES: Record<"declutter_record_refund" | "shop_refund_amounts", SqlPolicy> = {
  declutter_record_refund: {
    // Board 141, Declutter side (20261026155251_declutter_refund_requests.sql): the reason list, the reason -> policy CHECK and
    // declutter_record_refund restated with two reasons; nothing else in them changed.
    // D2-6 (20261029232103, lh-money-escrow approve 2026-10-29): declutter_record_refund restated with a seller notice
    // only; its v_policy CASE is read again below and must still equal the pinned map.
    // BUY-30 (20261031105148): restated verbatim again; only that notice's words (it names the item) and link change.
    // BUY-36 (20261031231150, lh-money-escrow via the lead 10-31): the reason CHECK, the reason -> policy CHECK and
    // declutter_record_refund restated with ONE new reason, helpr_fault (the Helpr's fault in a delivery they could not
    // finish): everything goes back and the card fee becomes a debt on the at-fault Helpr, not the seller. Nothing
    // else in them changed (record_refund three-way merged from 20261031105148).
    // Q2259 shipping lost sweep (20261103203204, B61, lead PASS lh-money-escrow 11-03): the reason CHECK, the policy CHECK and
    // declutter_record_refund restated verbatim (prod md5) with ONE new reason, ship_lost -> full_seller_pays_fee
    // (decision 5: lost in the mail = the seller; everything back, the card fee and the spent label are the seller's debt).
    // Q2106 S3b (20261105042758, Builder 3, lead review owed): declutter_record_refund restated from 20261103203204 with
    // the gift share: the card fee is estimated on the CARD part only (a gift-only payment has none), what is kept comes
    // out of the card part first, and a gift-only order's refund row has no payment intent. Reasons, the v_policy CASE
    // and the CHECKs on reason/policy/amount are unchanged (still 20261103203204's); the table gains gift_refund_cents
    // and two CHECKs (functionMigration below).
    migration: "20261103203204_shipping_lost_sweep.sql",
    // A3-72 (20261102031000, lead 11-01 9:05 PM; kept by the A3 reconcile, builder 166): the reason CHECK adds
    // 'delivery_never_booked' and the reason -> policy CHECK is restated unchanged beside it (the new reason takes its
    // ELSE, full_platform_absorbs).
    // Q2259 S6 2d (20261102051521, shipping, testers only; for verdict): declutter_record_refund restated; only the
    // keep_buyer_fee whole-order amount check adds a ship order's shipping minus declutter_shipping_reserved_cents. The
    // v_policy CASE is byte-for-byte unchanged (read again below); the constraints stay in 20261031231150.
    // Q2404 (20261102061022): declutter_record_refund restated verbatim from 20261031231150 plus one block: for
    // full_seller_pays_fee and keep_card_fee, a charge that also carried the setup fee bills only the sale's share of the
    // card fee (fee * total / (total + setup fee)). Reasons, policies and the CHECKs are unchanged.
    // Q2556 (20261102080936): restated verbatim from 20261102061022; only an out seller's refused payment
    // (seller_out on a payment the order never took) skips record_refund's own notice. Amounts, policies, reasons unchanged.
    functionMigration: "20261105042758_declutter_gift_refund_rows.sql",
    proofs: ["src/test/pglite/declutterSellerDeliveryBookBy.pglite.mjs", "src/test/pglite/a3StackReconcile.pglite.mjs", "src/test/pglite/declutterCardFeeSetupShare.pglite.mjs", "src/test/pglite/declutterSellerOutAfterPayment.pglite.mjs", "src/test/pglite/helprDeliveryCantFinish.pglite.mjs", "src/test/pglite/declutterSlice3b.pglite.mjs", "src/test/pglite/declutterSlice4.pglite.mjs", "src/test/pglite/declutterDelivery.pglite.mjs",
      "src/test/pglite/declutterSellerOutPaysFee.pglite.mjs", "src/test/pglite/declutterRefundRequests.pglite.mjs", "src/test/pglite/shippingLostSweep.pglite.mjs",
      "src/test/pglite/declutterGiftRefundRows.pglite.mjs", "src/test/pglite/declutterGiftRecordRefund.pglite.mjs"],
    reasonCheck: "declutter_refunds_reason_check",
    policySources: [
      { where: "declutter_refunds_policy", kind: "constraint", name: "declutter_refunds_policy", pattern: /^fee_policy\s*=\s*(CASE\b.*\bEND)$/i, subject: "reason" },
      { where: "declutter_record_refund v_policy", kind: "function", name: "declutter_record_refund", pattern: /v_policy\s*:=\s*(CASE\b.*?\bEND)\s*;/i, subject: "p_reason" },
    ],
    reasons: {
      superseded: "full_platform_absorbs",
      order_closed: "full_platform_absorbs",
      amount_mismatch: "full_platform_absorbs",
      duplicate_payment: "full_platform_absorbs",
      order_missing: "full_platform_absorbs",
      sold_elsewhere: "full_platform_absorbs",
      seller_backed_out: "full_seller_pays_fee",
      // Owner answer 7 (2026-10-17): the buyer paid as the seller could no longer sell (20261017060455).
      seller_out: "full_seller_pays_fee",
      seller_no_show: "full_seller_pays_fee",
      not_as_described: "full_seller_pays_fee",
      buyer_cancelled: "keep_card_fee",
      buyer_restarted_checkout: "keep_card_fee",
      admin_no_fault: "keep_card_fee",
      buyer_no_show: "keep_buyer_fee",
      admin_buyer_fault: "keep_buyer_fee",
      // Row 43 (owner 2026-10-14): damaged in a Helpr delivery = the buyer gets everything back and
      // Louisiana Helpr absorbs it (the seller is still paid, the Helpr is not).
      delivery_damage: "full_platform_absorbs",
      // Board 141, Declutter side (owner 2026-10-22 #3): the seller refunds in full after the handover =
      // everything back EXCEPT the card fee (the buyer's fee included).
      refund_request_full: "keep_card_fee",
      // Owner 2026-10-21: a part refund is EXACTLY the amount the seller offered, below the item price, out of the
      // seller's payout. No card fee is refunded or kept on it (CHECK: card_fee_cents = 0, refund < paid); the
      // platform keeps the buyer's fee, which covers the card fee on the payment (B48).
      refund_request_part: "agreed_part",
      // BUY-36 (owner 10-30, "Helpr's fault, Helpr bears it"): a delivery the Helpr could not finish through their own
      // fault = everything back, delivery included, and the card fee Stripe kept is a declutter_seller_fee_debts row
      // on the HELPR (declutter_record_refund: v_seller := the task's helpr_id), taken from their next payout.
      helpr_fault: "full_seller_pays_fee",
      // A3-72 (lead 11-01 5:34 PM + 9:05 PM): a seller delivery that lost its time when the payment landed (the slot went
      // to another buyer meanwhile) and has none 7 days on: the order is closed and the buyer's FULL payment refunded;
      // the platform absorbs the card fee (no seller debt, no strike): neither side set a time, our checkout let the
      // slot go while the payment was in flight.
      delivery_never_booked: "full_platform_absorbs",
      // Q2259 (20261103203204, lead PASS 11-03): a parcel the carrier took and never delivered in 10 days. Everything back;
      // the card fee Stripe kept is the seller's debt (decision 5), and the spent label too (declutter_ship_no_fault_label).
      ship_lost: "full_seller_pays_fee",
    } as Record<string, "full_platform_absorbs" | "full_seller_pays_fee" | "keep_card_fee" | "keep_buyer_fee" | "agreed_part">,
    /** Our own mistakes, the only reasons the platform refunds the fee on (owner, 2026-10-14). EXACT. */
    ownMistakes: ["superseded", "order_closed", "amount_mismatch", "duplicate_payment", "order_missing", "sold_elsewhere",
      // Row 43: the platform absorbs damage in a delivery it arranged (owner decision, not a guess).
      "delivery_damage",
      // A3-72 (lead decision 11-01 9:05 PM, not a guess): the slot was sold while the payment was in flight.
      "delivery_never_booked"],
    constraints: [
      {
        name: "declutter_refunds_fee_policy_check",
        file: "20261026155251_declutter_refund_requests.sql",
        text: "fee_policy IN ('full_platform_absorbs', 'full_seller_pays_fee', 'keep_card_fee', 'keep_buyer_fee', 'agreed_part')",
      },
      {
        name: "declutter_refunds_amount",
        file: "20261026155251_declutter_refund_requests.sql",
        text: "refund_cents = CASE WHEN fee_policy = 'keep_card_fee' THEN paid_cents - card_fee_cents WHEN fee_policy = 'keep_buyer_fee' THEN paid_cents - kept_cents WHEN fee_policy = 'agreed_part' THEN refund_cents ELSE paid_cents END AND refund_cents > 0 AND kept_cents >= 0 AND (fee_policy = 'keep_buyer_fee' OR kept_cents = 0) AND (fee_policy <> 'keep_buyer_fee' OR kept_cents > 0) AND (fee_policy <> 'agreed_part' OR (refund_cents < paid_cents AND card_fee_cents = 0))",
      },
      // The buyer's fee keep_buyer_fee keeps (F1: 5% + 70c, at least 70c). Shipping S1 (2026-10-20,
      // reviewed: still keeps the fee): f1/premium15 pinned to shipping = 0, and f1_ship = 5% of
      // (items + shipping) + 70c, so a shipped order's kept fee also covers its card fee.
      // Seller delivery (20261027153244, reviewed 2026-10-27 by lh-money-escrow: still keeps the fee): f1_seller_delivery
      // = 5% of (items + the seller's rate) + 70c, so its kept fee covers the card fee on the rate too; a FREE delivery
      // (rate 0) is the plain f1 fee on the items.
      // Q2419 the Free section (20261027170717, reviewed 2026-10-27: still keeps the fee): one arm added, fee_rule
      // 'free' with premium 0, which declutter_orders_free ties to paid_with 'free' AND every amount 0 AND no Stripe
      // payment, so a free order has nothing a refund could return; every card arm is unchanged.
      {
        name: "declutter_orders_premium_rule",
        file: "20261027170717_declutter_free_section.sql",
        text: "(fee_rule = 'f1' AND shipping_cents = 0 AND premium_cents = round(items_cents * 0.05)::integer + 70) OR (fee_rule = 'f1_ship' AND shipping_cents > 0 AND premium_cents = round((items_cents + shipping_cents) * 0.05)::integer + 70) OR (fee_rule = 'f1_seller_delivery' AND shipping_cents = 0 AND handover = 'seller_delivery' AND premium_cents = round((items_cents + delivery_cents) * 0.05)::integer + 70) OR (fee_rule = 'free' AND premium_cents = 0) OR (fee_rule = 'premium15' AND shipping_cents = 0 AND premium_cents = greatest(round(items_cents * 0.15)::integer, 100))",
      },
      { name: "declutter_orders_premium_cents_check", file: "20261027170717_declutter_free_section.sql", text: "premium_cents >= 70 OR paid_with = 'free'" },
    ],
    /**
     * EVERY SQL function that decides, feeds or can change a Declutter refund amount (refundMoneyFunctions():
     * names declutter_refunds, declutter_record_refund, declutter_card_fee_estimate, or card_fee_cents together
     * with declutter_orders, or runs as a trigger on declutter_refunds), pinned to its newest migration and the
     * sha256 (first 16 hex) of its comment-blanked, whitespace-collapsed definition. EXACT both ways: a new
     * caller, a changed reason or fee argument, a changed reader projection or fee estimate fails until it is
     * reviewed and re-pinned (lh-money-escrow review of ecf5c93a0, must-fix 1, 3, 4; note 1).
     */
    functions: {
      // A2-14 (20261028223738): only the "Louisiana Helpr decided" notices added; the refund it records is unchanged.
      // 20261028232338: only the buyer's "Enjoy your item" is not sent on this path; the refund it records is unchanged.
      // 20261031184929 (AUD31-34): only the Helpr's and the buyer's notice words name the item; the refund is unchanged.
      // Q2390 p40 (20261103230126): restated with its not-found as PT404 only (ERRCODE only); no refund logic changed.
      declutter_admin_decide_delivery_damage: "20261110202142_notice_titles_by_outcome_plain_words.sql 037f5f077837f222", // F503 (11-10): the two decision notice titles only; the refund rows are unchanged
      declutter_card_fee_estimate: "20261014224914_declutter_slice3b_payments.sql c3eec727dc09fe3e",
      // Q2419 (20261027170717), reviewed: a FREE order (paid_with 'free', $0, no payment) closes with the strike rules
      // and records NO refund; every card order runs the unchanged body below it. declutter_checkout_free records none.
      // LEAD-ADMIN-HELPR-FAULT (20261101000817, for verdict): restated from its effective body (170717 with 172503's notice
      // rewrites); only the buyer's refund notice for 'helpr_fault' added ("All $X ... delivery included"). Reasons,
      // the amount it passes to declutter_record_refund (total - reserved, the order's card fee) and the task branches unchanged.
      // Q1935 (20261102040952, builder 140; lh-money-escrow + lh-authz-rls approve 11-01, ~/.lh-shots/verdicts/b140.txt): restated verbatim; only the fee it passes changes, to the
      // order's card fee prorated to what is refunded (declutter_card_fee_left: fee x (total - reserved) / total), so a
      // seller's debt or a kept fee no longer carries card cost on a delivery fee already given back or paid to the Helpr.
      // Q1928 gap 3 (20261102063343, lead PASS pending): restated from Shipping S6 2d (label hold) with Q1935's prorated
      // fee restored; buyer_no_show / admin_no_fault become seller_out (full_seller_pays_fee) while the seller is out.
      // A3 reconcile (20261102084222, builder 166, lead verdict pending): 20261102063343 verbatim plus A3-72's two notice
      // lines on 'delivery_never_booked' (from 20261102031000, which 063343 dropped). Amount, fee, reasons unchanged.
      // Q2259 lost sweep (20261103203204, lead PASS 11-03): verbatim (prod md5 58bfd657); only ship_lost joins v_seller_fault.
      // Q2106 S3b step 5 (Builder 3, LEAD REVIEW owed): restated verbatim in 20261105052751; the one change wraps the
      // buyer notice's text in declutter_refund_notice_names_gift (text only, no amount or fee). Was 20261103203204 3457a20c7372f9ed.
      // Q?giftclose (20261118002340, Builder giftclose 11-17, lh-money-escrow review): verbatim; only the order_not_paid
      // guard lets a gift-only order (no payment intent, gift_cents > 0) through. Reasons, amounts and fees unchanged
      // (declutter_record_refund decides them). Was 20261105052751 d65267b1f839dcb6.
      // Fix queue 12-03 Q1-06 (20261203175522, DEC-381): verbatim; only the FREE branch (which records no refund) writes
      // the 30-day free pause and its notice on a missed booked free pickup (a free claim never booked gets none). The
      // paid path, reasons, amounts and fees are unchanged. Was 20261118002340 f24e03784deb8cc2.
      declutter_close_paid_order: "20261211212901_declutter_shipping_live_labels.sql d83331fb1e2cf772", // OWN-10 live (2026-12-11): only the live label now goes to the void pass; every refund it records is unchanged (reviewed: diff vs 20261210231722)
      // Q2106 S3b step 5 (20261105052751): reads one refund row's gift share and total to word the buyer notice; it
      // records no refund, changes no amount, card fee or policy, and moves no money.
      declutter_refund_notice_names_gift: "20261105052751_declutter_gift_delivery_refunds.sql e2a84c5dc0583fe1",
      // #26 (20261028204431): only the "It's yours" notice line changed; it still records no refund.
      // #37 (20261028223036): only the "Free item claimed" link changed; it still records no refund.
      // #3730 (20261028235247, lh-money-escrow approved via the lead 2026-10-29): only the handover_not_offered refusal
      // added, before any order or page; it still records no refund.
      // D-NEW14 porch places (20261030164712, lh-money-escrow approved via the lead 2026-10-29): only the porch_place_needed
      // refusal (before any order) and the frozen-place INSERT added; it still records no refund.
      // LEAD-PLACE-TIMES (20261031164337). Reviewed 2026-10-31: the place read also runs for pickup_home; still $0 and records no refund.
      // LEAD-B49-REBUILD (20261031211922, Builder 28, for verdict): only the free-claim gate call added, before any order;
      // it raises or returns, and still records no refund.
      // Q2390 p39 (20261103224955): restated with its not-found as PT404 only (ERRCODE only); no refund logic changed.
      // Trades fixes (20261108195151, Builder 3, lh-money-escrow verdict owed): an all-trade checkout skips the fee half
      // of the free-claim gate (keeps the ID check); priced lines beside a trade line stay in the cart; trade notice words.
      // Still $0, paid_with free, and still records no refund. Was 20261103224955 9c02ae4e05056074.
      // Lander l135: the two trade pickup notices pass declutter_pickups instead of payment (declutterNoticeKinds);
      // notice kind only, no refund logic changed. Was f158cbe68eca2a71.
      declutter_checkout_free: "20261211060200_ftu1761_free_card_checkout_and_pricing.sql 9efe0221095cd102", // FTU-1761 (12-11, reviewed by the Dec 11 lander): $0 order beside the paid card's open order; supersedes only a free-line order with no payment page; records no refund. Was 20261120184430 (only the ID / fee gate call removed)
      // Q1929 (20261021185418), reviewed: a delivery-pay raise is its OWN charge and never a declutter_refunds row.
      // _start writes an unpaid raise row (its card fee is the buyer's to pay, grossed up); _status reads the
      // buyer's own raises; the close trigger moves applied raises to refunding: everything paid, except a sale
      // cancelled for a buyer-side reason (declutter_raise_card_fee_kept_reasons(): buyer_cancelled,
      // buyer_restarted_checkout, buyer_no_show, admin_buyer_fault; OWNER 2026-10-21), where the raise's card fee
      // is kept (refund = paid - card fee, held by CHECK declutter_delivery_raises_refund_amount). A seller-fault
      // close refunds everything and books the card fee as the seller's fee debt (raise_id source, row 60's rule):
      // never absorbed except our own mistake. Re-pinned 2026-10-21 (shell-declutter-4) after that change, and again
      // for the money review's fixes: _status now also returns refund_cents (what really goes back); the trigger logs a
      // cron defect when a seller-fault close has no seller left to bill. No refund amount changed.
      // None records or changes an order refund. Q2390 p27 (2026-11-03): _status re-pinned to its ERRCODE-only restatement
      // (P0002 -> PT404); its refund_cents expression is byte-identical.
      declutter_delivery_raise_start: "20261103173728_q2390_haul_price_withdraw_guarantee_raise_refund_admin_delivery_cart_shops_rent_not_found_is_404.sql 9bdb89483d8d1563",
      declutter_delivery_raise_status: "20261103124851_money_free_switch_handovers_shop_item_not_found_is_404.sql d9016e40cf3f2e04",
      declutter_delivery_raises_on_task_close: "20261021185418_declutter_delivery_raise_pay.sql adc539c67564a84c",
      declutter_hand_refund_failed: "20261017055500_declutter_refund_hand_settle.sql df3bdc676a1d434c",
      // Q2259 S6 (20261101221604, shipping, testers only), reviewed: a ship order's card hold was RELEASED (never captured),
      // so a pending/failed refund row for its PaymentIntent is settled by hand at 0 cents ('settled_by_hand'): nothing was
      // charged, so nothing goes back and no card fee exists to keep. Refuses any non-ship order and a paid order still on
      // that PaymentIntent; replay 'already'. It records no refund and sends no amount.
      declutter_ship_hold_refund_released: "20261101221604_shipping_hold_refund_row.sql f5cc722c854edabf",
      // Q2259 S6 2c (20261102045553, shipping, testers only), reviewed: READS declutter_refunds only to ask whether the
      // order was refunded on the seller; on a rejected label void it books the spent label as the seller's fee debt
      // (ship_void_rejected, once per shipment). It records no refund and changes no refund amount or card fee.
      // Q2259 S6 2f (20261102055653, for verdict): restated verbatim; only 'admin_no_fault' joins its reason list (a rejected
      // void after a no-fault refund is the seller's, decision 6). Still records no refund and changes no amount or fee.
      // Re-pinned (Lander 36, train 1, 11-02): only its notice link moved to ?tab=selling (declutterNoticeLinksOneFormat).
      // Q2259 seller-fault label debt (20261103211330, for verdict): restated verbatim (prod md5 1e5a85b6); only 'seller_out'
      // joins its reason list (admin_no_fault while the seller is out). Still records no refund and changes no amount or fee.
      declutter_ship_void_rejected_debt: "20261103211330_shipping_seller_fault_label_debt.sql 86c7e473428977ae",
      // Q2259 S6 2f (20261102055653, shipping, testers only; for verdict): AFTER INSERT trigger on declutter_refunds; for an
      // 'admin_no_fault' refund of a ship order it READS the refund row's reason and order only, then books a spent label
      // as the seller's fee debt (ship_label / ship_void_rejected, once per shipment) or asks for a test label's void. It
      // records no refund and changes no refund amount, card fee or policy.
      // Re-pinned (Lander 36, train 1, 11-02): only its two notice links moved to ?tab=selling.
      // Q2259 lost sweep (20261103203204, lead PASS 11-03): verbatim (prod md5 01518c41); it also acts on ship_lost.
      // Q2259 seller-fault label debt (20261103211330, for verdict): verbatim; it also acts on not_as_described,
      // seller_no_show, seller_backed_out and seller_out (spec 5.3: a spent label is the seller's). Same reads and writes.
      declutter_ship_no_fault_label: "20261211212901_declutter_shipping_live_labels.sql 42f5bf5cec8afa52",
      // Q2259 claim payout (20261103210119, lead PASS 11-03 lh-money-escrow): an admin records a carrier claim on a REFUNDED
      // ship order; it READS declutter_refunds only to find that order's card-cost debts and pays the order's open seller
      // debts from the claim. It records no refund and changes no refund amount, card fee or policy.
      // 20261103213005 (lead 11-03): also on a handed_over order with a not_as_described refund, and it pays that order's
      // return label debt too. Still records no refund and changes no refund amount, card fee or policy.
      declutter_admin_record_ship_claim: "20261103213005_shipping_claim_on_damaged_after_handover.sql 13649681709643c1",
      // Q2259 return label (20261103212046, for verdict): the admin's request READS declutter_refunds only to check the
      // order was refunded as not_as_described; the worker's record books the return label's cost as ONE seller debt
      // (ship_label, source_ref = the return row). Neither records a refund nor changes a refund amount, card fee or policy.
      // Owner 11-03 (claim rest sent by an admin by hand; 20261103214253, for verdict): marks a seller_due claim
      // seller_paid once; it records no refund and changes no refund amount, card fee or policy, and moves no money.
      declutter_admin_mark_ship_claim_sent: "20261103214253_shipping_claim_sent_by_hand.sql fea0a84d96e69772",
      declutter_admin_request_return_label: "20261211212901_declutter_shipping_live_labels.sql 8cd19fb35fd8b1b0",
      declutter_ship_return_label_bought: "20261103212046_shipping_return_label.sql cad5519a0e8d1f81",
      // Q2259 S6 2d (20261102051521, shipping, testers only; for verdict): the shipping a buyer-fault close held back goes
      // back once the label is VOIDED: one declutter_delivery_refunds row ('ship_void_refunded', refund_cents = the order's
      // shipping_cents, order_id UNIQUE), only when the order's refund row is buyer-fault and left the shipping out
      // (paid_cents <= total - shipping). Shipping carries no card fee of its own: the order's fee policy was applied by the
      // main refund. It records no declutter_refunds row and changes no fee.
      // Q2106 S3b step 4 part 2 (Builder 3, LEAD REVIEW owed): restated in 20261105052751; the shipping row now carries its
      // gift share (declutter_refund_gift_split), a gift-only order (NULL payment intent) gets it too, and the notice names
      // the gift balance. refund_cents is still the order's shipping_cents. Was 20261102051521 3921227f48272635.
      declutter_ship_refund_after_void: "20261105052751_declutter_gift_delivery_refunds.sql 594e7807019697ff",
      // Owner answer 7 (20261017060455): the three seller-out paths record
      // 'seller_out' (full refund, the card fee is the seller's debt) instead of order_closed / sold_elsewhere.
      // Board 158 (20261020064354): the same body, a 'paused' listing sells like a 'live' one (two status
      // lists only; diffed line by line by lander42, TRAIN25); the refund reasons and fee are unchanged.
      // Board 141 (20261026155251_declutter_refund_requests.sql): one line, a replayed paid event for a HANDED-OVER sale answers already_paid
      // (it used to fall through to a full 'order_closed' refund of that same payment). No reason or fee changed.
      // 20261028171944 (notice copy, lead 2026-10-28): only the four notice lines changed, diffed against prod's
      // prosrc: prices through declutter_price_text, "Buyer paid" links ?view=selling. No reason, amount or fee changed.
      // #26 (20261028204431): only the two "Payment received" lines changed (the next step from
      // declutter_paid_next_step). No reason, amount or fee changed.
      // A3-8 (20261028210552): only the "Payment received" / "Buyer paid" lines name the item. No reason, amount or fee changed.
      // BUY-1 (20261101030040, lead 10-31, for lh-money-escrow): a payment that lands on a released hold (paid in time,
      // recorded after the sweep put the item back on sale) is refunded IN FULL as 'order_closed' (full_platform_absorbs)
      // or 'seller_out' when being out is the sole blocker, instead of the sale being brought back. No other reason,
      // amount or fee changed.
      // B110 (20261101191500, for lh-money-escrow): after the order is PAID, a pickup time chosen at checkout is booked
      // and named in the seller's "Buyer paid" line. No reason, amount, fee or refund path changed.
      // Q1926 (20261103095253, for lh-money-escrow via the lead): on a late in-time payment a SELLER who blocked the buyer
      // now reads 'seller_backed_out' (full refund, the seller pays the card fee) instead of 'order_closed' (we paid it),
      // when the items alone would still let the sale stand. The buyer's refund amount is unchanged (every cent).
      // Q1926 buyer half (20261103173111, owner 2026-11-03, for lh-money-escrow via the lead): on a late in-time payment a
      // BUYER who blocked the seller now reads 'buyer_cancelled' (keep_card_fee: refund less the card fee) instead of
      // 'order_closed' (we paid it), after seller_backed_out and seller_out, as on an open checkout; the buyer's notice
      // no longer says "every cent" then. No other reason, amount or fee changed.
      // Part 3 F197/F198/F193 (20261109224952, Builder 6, 11-09): notice wording only, md5 == LIVE before; no amount (PGlite S1).
      // Q3-38 / FTU-0814 (20261207234000, fix queue 12-03 review): notice wording only. The seller's "Buyer paid" line says
      // "You're paid 24 hours after the handover."; the body is otherwise the 20261109224952 one byte for byte
      // (src/test/pglite/q338PaidNotice24Hours.pglite.mjs compares prosrc). No reason, amount, fee or refund path changed.
      // DEC-135 (20261208002317, fix queue 1203 Q4-10): notice wording only. One assignment before the notices adds a next
      // step to the seller's "Buyer paid" words (v_pickup); the body is otherwise 20261207234000 byte for byte
      // (src/test/pglite/declutterSellerPaidNextStep.pglite.mjs compares prosrc). No reason, amount, fee or refund path changed.
      // DEC-135 review (20261208003100, fix queue 1203 Q4-10): notice wording only. Two declarations and the seller's
      // "Buyer paid" call (names the buyer unless declutter_names_hidden; a seller with payouts not on reads an add-your-bank
      // line and the link opens /profile?tab=payment). The body is otherwise 20261208002317 byte for byte (the PGlite proof's
      // part 2 rebuilds it). No reason, amount, fee or refund path changed.
      // DEC-135 second review (20261208003200, fix queue 1203 Q4-10): notice wording only. The add-your-bank sentence ends
      // "so nothing holds up your payout." instead of promising the money right after the handover; the body is otherwise
      // 20261208003100 byte for byte (the PGlite proof's part 3 compares prosrc). No reason, amount, fee or refund path changed.
      // DEC-148 (Q5-16, money review 12-12): the late-pay notice says "strike removed" only when the UPDATE removed one (GET DIAGNOSTICS); the refund reason and amount are unchanged, and the buyer_cancelled words still say the card cost is not refunded.
      declutter_mark_order_paid: "20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql f631dab6107c94ae",
      // Owner 11-01 (B103, 20261101181129; lh-money-escrow via the lead): the giver's pick turns the asked time into a
      // paid FREE order ($0, card_fee_cents = 0, no payment) with its booking; it records no refund and moves no money.
      // A3-57 (20261102011547, Builder 125; re-pinned by Builder 151 after a line diff against 20261101181129): ONE
      // refusal added before any write (request_time_passed when the ask's own pickup time has passed); the free order,
      // its $0 amounts and card_fee_cents 0 are verbatim. Still records no refund and moves no money.
      // Q2390 p39 (20261103224955): restated with its not-found as PT404 only (ERRCODE only); no refund logic changed.
      // FTUD-48 / Q5-31 (money review 12-12): free items only (nothing charged): a 2-hour lead check, the order pickup window, notice words and links; no refund or fee change.
      declutter_pick_free_request: "20261212050000_ftud_h7_free_pick_lead_listing_lifecycle.sql 6e7431084ac632a6", // FTU-1761 (12-03 Q3-19): the $0 free order is made already paid and a pending checkout no longer blocks booking the asked time; records no refund. Q4-53 DEC-085 (12-09): only close_reason 'hold' on the offers it closes; still no refund
      // A3-112 (20261102033426, read by Builder 151): STABLE read of the CALLER's own orders (buyer_id = auth.uid(), at
      // most 200): sums what came back (succeeded declutter_refunds not settled by hand + live hand refunds + succeeded
      // delivery refunds) on the order's own payment. Writes nothing; decides no amount or fee.
      // Fix queue 1203 Q4-10 DEC-137 (20261203191951): restated with ONE more read-only branch, the caller's own EXPIRED order
      // with no payment intent, summing its pending/succeeded/settled-by-hand declutter_refunds (a payment recorded after
      // the order closed). Still writes nothing; decides no amount or fee. PGlite: declutterRefundedCentsLatePay.pglite.mjs.
      declutter_my_refunded_cents: "20261209171446_q4_46_declutter_refund_reads_and_notices.sql c8a0c32530d0c094", // DEC-233 (fix queue 12-03 Q4-46): a read; also counts a gift-only order's refund; records none
      // Vinted vs Declutter part 2 #17 (20261212054844, reviewed at the land of #5262): the buyer's town for the top of the
      // SELLER's new order chat. STABLE (no write allowed), SELECTs only: declutter_refunds and declutter_hand_refunds are
      // read in an EXISTS solely to HIDE the town once any refund is pending or done; it returns text, never an amount,
      // records no refund and decides no fee.
      // Review N1 (20261228140800): only where the town is read from changed (job_place_label). Still a read; no refund, amount or fee.
      declutter_order_buyer_town: "20261228140800_alerts_say_the_town_never_the_street.sql d8702f27f09fbc46",
      // Q1928 gap 1 (20261102065446, lead PASS 067e16c1a5): the admin's read of a member's Declutter fee debts (names
      // declutter_refunds only to label each debt's reason) and the admin waiver, which clears a debt's REMAINING
      // amount under consume_fee_debt's lock. Neither records a refund nor decides a refund amount or fee.
      declutter_admin_fee_debts: "20261102065446_declutter_fee_debt_waiver.sql b69b106b1c9b719e",
      // DEC-570 (fix queue 12-03 Q1-05, 20261207103238), reviewed at the land of #5169: admin-only, STABLE, read only. It
      // reads declutter_refunds for the order lookup's "Refunded $X, sent" line (sum, newest status, date) and records no refund.
      declutter_admin_orders: "20261207103238_declutter_admin_order_lookup.sql f93095cfda7a8aaf",
      // DEC-569 (fix queue 12-03 Q1-05, 20261207102543), reviewed at the land of #5169: admin-only. It opens a system
      // declutter_problems row on a flagged sale and sends both sides a notice of type 'declutter_refunds'; it records no
      // refund and moves no money. Any refund comes later from the problem's decision, whose functions are pinned above.
      declutter_admin_flagged_sale_to_problem: "20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql fd70a6d7abf0eef2",
      // DEC-572 (20261213071933): admin-only. An unpaid sale: the cart line goes and its awaiting_payment order closes
      // 'not_payable' (record_ai_check's rule: a late payment is refunded in full, the card fee ours). A paid sale: a
      // system declutter_problems row opens and both sides get a 'declutter_refunds' notice. It records no refund and
      // moves no money; any refund comes later from the problem's decision, pinned above.
      declutter_admin_stop_sale: "20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql 03500b1ddc8cf2f6",
      // DEC-492 (20261215195441): admin-only strike tools. They name 'declutter_refunds' only as the member's NOTICE KIND
      // (the same group as "You got a Declutter strike"); they mark a declutter_strikes row and record no refund.
      declutter_admin_decide_strike_appeal: "20261215195441_dec492_declutter_strike_appeals_and_admin_tools.sql be4b754002d31ce5",
      declutter_admin_remove_strike: "20261215195441_dec492_declutter_strike_appeals_and_admin_tools.sql 19a95e77bd62d44b",
      // DEC-502 (20261215213036): moves kept strikes back and names 'declutter_refunds' only as the notice kind; no refund.
      declutter_restore_retained_strikes_by_keys: "20261215213036_dec502_strikes_survive_deletion_by_phone_card_bank.sql a54c49d5148b3094",
      declutter_admin_waive_fee_debt: "20261103150842_q2390_returns_withdraw_fee_waiver_visit_lease_not_found_is_404.sql 0db1c3eb1c78c2de",
      // A3-85 (20261102002011) / 20261102034632 (read by Builder 151): the text-message queue and its kind map name
      // 'declutter_refunds' only as a NOTICE KIND (which refund-request reminders count as "needs you"). They write
      // sms_messages status/due_at only; no refund row, amount or fee.
      // S016 (20261112075428, Shops audit 11-12): one more needs-you step (shop_order) dropped at claim when answered; no refund, amount or fee.
      // SHO-474 (20261206172242, fix queue Q1-27, read 12-6): the step_done check also covers the stored type 'shops_orders',
      // and the claim returns the fixed link '/shops/dashboard' for a Shops needs-you text; no refund, amount or fee.
      // JOB-609 (fix queue 12-03 Q4-61, 20261209214118): a job reminder text follows that reminder's own switch; no refund, amount or fee.
      sms_claim_due: "20261211030000_q4_98_declutter_checkout_texts_open_the_step.sql 22d35a986c115b12", // MNO-11 (20261228084053, read 12-28 once the parser could see it): a cancelled job that starts within 12 hours is texted at night; no money code. HOM-03 (20261228140254): an emergency at a rental is texted at any hour; no money code. SET-08 (20261228053333): the switch a text follows is read by title too; no money code. MSG-10 (20261226052721, audit 12-25): the poster's failed-payment text joins money_problem outside the daily cap; still sends texts only. Q4-98 (DEC-456 DEC-457): texts the checkout reminders and links the member's own tab; sends texts only, records no refund. DEC-242 (fix queue 12-03 Q4-46): texts the return and no-show answer reminders; no refund
      // 20261108200000 (Jobs audit 11-08, lander read): only adds work_status / job_updates to two SMS kind rows; no amount or fee.
      // JOB-610 (fix queue 12-03 Q4-61, 20261209214119): the 'Running late' notice texts as starting_soon; no refund, amount or fee.
      sms_kind_for: "20261221203040_jobs_deadline_reminders.sql 9668388bef383cb8", // GRO-02 b (20261230003153, one line added, diffed against 54895902e50eca1e): "This job closed" is never a text; records no refund. HOM-03 (20261228140254): names the rental emergency text; records no refund. MSG-10, MSG-11 (20261226052717, 20261226052721): a kind for the poster's failed payment and one reworded cancel title; still names a text, records no refund. JOB-462/172/296 (12-21): texts the Jobs deadline reminders and the notice that starts each clock; sends texts only, records no refund, amount or fee. Jobs train 12-16 (lander read): merges JOB-174/248/250/632 SMS kinds and "Still on for today?"; no refund. JOB-632 (12-16): texts the day-before confirm asks as confirm_day; no refund. Q4-98 (DEC-456): files the four checkout reminder titles as needs-you texts; no refund. DEC-242 (fix queue 12-03 Q4-46): texts the return and no-show answer reminders; no refund
      // A3-85 (20261102002011, read by Builder 151): deadline reminders for an open offer or refund request; reads the
      // request's answer-by times, writes needs_you_reminder_sends and sends a notice of kind 'declutter_refunds'. No
      // refund row, amount or fee is read or written.
      // Part 3 F197/F198/F193 (20261109224952, Builder 6, 11-09): notice wording only, md5 == LIVE before; no amount (PGlite S1).
      // S016 (20261112075428): one more reminder branch (the shop's answer to a waiting Shops order); no refund, amount or fee.
      // SHO-492 (20261217023052, lane sho-07 12-16): the shop_order reminder now carries its order as declutter_ref; notice
      // bookkeeping only, no refund, amount or fee.
      sweep_needs_you_reminders: "20261221210904_shops_notices_name_and_open_the_order.sql a493bbed8406714f", // SHO-488/489 (12-21): notice words name the order and its link opens it; diffed against the last definition, no refund, amount or fee change. Before: // DEC-242 / DEC-461 (fix queue 12-03 Q4-46): no-show and return reminders, refs on each notice; still no refund
      // Not a refund path: it only NAMES the notice kind 'declutter_refunds' (20261028162048 / 20261028171944), so
      // the touches() test matches it. It maps a notice title to a push switch and records nothing.
      // 20261029194046 restates it verbatim plus two smart-offer titles under declutter_offers; still records nothing.
      // 20261030170443 (Q2488, lead lh-authz-rls approve "no money") adds the declutter_questions kind; still records nothing.
      // Re-pinned (Lander 36, train 1, 11-02): 20261102103524 restates it with four shipping titles added to its lists; a title-to-kind map, no amount.
      // Re-pinned (Lander 68, batch 7 fold, 11-04): 20261104123305 (Q2268, lead PASS) restates it with the bundle request titles added to its lists; a title-to-kind map, no amount.
      // Re-pinned (lead train 11-10): 20261111000957 reconciles F503/F508's title lists with the three shops_* kinds and the /shops link map; still a title/link-to-kind map, no amount.
      // Re-pinned (land-a-r2, land #5144, 12-04): 20261203234500 restates 20261111000957 verbatim plus two titles ('No pickup time was open'
      // under declutter_sales, 'You missed your free pickup' under declutter_pickups), checked by a line diff; still a title-to-kind map, no amount.
      // Re-pinned (Q4-31 DEC-294, 12-06): 20261206124327 restates 20261203234500 verbatim plus two titles ('Your payout was sent'
      // under declutter_sales, 'Someone wants your free item' under declutter_listings), checked by a line diff; still a
      // title-to-kind map, no amount.
      // Re-pinned (Q3-22 review FTU-0813, 12-07): 20261207200500 restates 20261206124327 verbatim plus two titles
      // ('Meeting booked', 'Meeting time changed' under declutter_pickups), checked by a line diff; still a title-to-kind
      // map, no amount.
      // Re-pinned (land #5223, 12-09): 20261209120008 restates 20261207200500 verbatim plus four titles ('Offer accepted
      // for you', 'Offer declined for you' under declutter_offers; 'Offer on your Wanted post' under declutter_wanted;
      // 'A problem was reported on your purchase' under declutter_refunds, the kind its 'warning' fallback already
      // gave), checked by a line diff; still a title-to-kind map, no amount.
      // 20261212065642 (money review 12-12): + notice titles mapped to their kinds; no money.
      declutter_notice_type: "20261212065642_declutter_notice_type_late_pay_and_answer_reminder_titles.sql 4b91be26ca402d1a",
      // Q5-23 (20261211220100, money review 12-12): a seller's own unpaid fee debts, with the sale's item names read through
      // declutter_refunds (a read, auth.uid() only); no write.
      declutter_my_fee_debts: "20261211220100_q5_23_my_fee_debts_name_the_sale.sql 0aea4ce2e33f2983",
      // FTUD H8 (20261212024256, money review 12-12): the admin shipping-claim list reads when an order was refunded and
      // whether a not_as_described refund exists (admin only, a read); no write.
      declutter_admin_claimable_orders: "20261212024256_ftud_h8_admin_shipping_and_managers.sql 1b1d3ccbfe684a6f",
      // Q2307 (20261021204947), reviewed: a payment on an order a party has left is refunded in full as 'order_closed'
      // (full_platform_absorbs: nobody at the table did anything wrong); a replay answers the same refund row, and the
      // payment that already paid a settled order answers already_paid (money re-review R1).
      declutter_refund_party_gone: "20261021204947_declutter_sales_outlive_a_deleted_party.sql 59570f1f27aa5011",
      declutter_money_rows_seed: "20261014224914_declutter_slice3b_payments.sql eb41800cf45bee87",
      declutter_order_refunds_recorded_cents: "20261105052751_declutter_gift_delivery_refunds.sql ebc0a582ab60db79", // step 4 part 2: a delivery row counts only its card part too (was 20261105042758 90540399b9fd2851). Q2106 S3b (Builder 3, LEAD REVIEW owed): a refund row counts only its CARD part (refund_cents - gift_refund_cents) as gone back on the charge; the gift share went to the gift balance. Was 20261026154738 22359b307c0f6993
      declutter_record_hand_refund: "20261017055500_declutter_refund_hand_settle.sql e91bafe49bc1f340",
      // Board 141: + refund_request_full (keep_card_fee) and refund_request_part (agreed_part, which this function
      // refuses with refund_amount_unknown: only declutter_refund_after_handover writes it, with the offered amount).
      // D2-6 (20261029232103, lh-money-escrow approve 2026-10-29): restated verbatim from 20261026155251 plus one seller notice when a NEW debt row is inserted; reasons, policies, amounts and the debt row unchanged.
      // BUY-30 (20261031105148): restated verbatim from 20261029232103; only the debt notice names the item and links ?tab=selling. Reasons, policies, amounts and the debt row unchanged.
      // BUY-36 (20261031231150): + helpr_fault (full_seller_pays_fee), whose debt row is on the task's Helpr.
      // Q2404 (20261102061022): verbatim + the setup-fee share of the card fee for the two policies that bill someone;
      // Q1928 gap 2: the debt row says when its fee was estimated (fee_estimated). Amounts and policies otherwise unchanged.
      // Based on Shipping S6 2d (20261102051521, wip/b126-ship): its keep_buyer_fee shipping hunks are kept; lands after it.
      // Q2556 (20261102080936): restated verbatim from 20261102061022; only the seller notice skips a seller_out refund
      // of a payment the order never took (mark_order_paid tells that seller). Amounts, policies and the debt row unchanged.
      // Q2259 lost sweep (20261103203204, lead PASS 11-03): verbatim (prod md5 ffe25aeb); only ship_lost joins full_seller_pays_fee.
      // Q2106 S3b (20261105042758): the gift share; the card fee on the card part only (see migration above).
      declutter_record_refund: "20261105042758_declutter_gift_refund_rows.sql 7a1149d2482fbbb0",
      // Q2838 (20261130030445, lh-money-escrow reviewed): read-only of refunds. referral_member_has_completed_job only stops a
      // fully refunded handed-over order from qualifying a referral; the AFTER INSERT trigger on declutter_refunds takes the
      // referral credit back (referral_unsettle_for). Neither records a refund nor reads or changes its amount, fee or policy.
      // PRO-03 (audit 12-27, 20261228063349): + a finished crew job counts for each person on it, except one whose share a
      // dispute refunded (it reads crew_dispute_member_outcomes.member_outcome). The Declutter refund read is word for
      // word the same; it records no refund and reads or changes no amount, fee or policy.
      referral_member_has_completed_job: "20261228063349_crew_members_earn_the_referral_bonus.sql 5d3cf7e437645a68",
      referral_bonus_reverse_on_declutter_refund: "20261130030445_referral_bonus_reversed_on_refund.sql 8a0d959a79d8d4fd",
      // Q4-34 (20261208040000, DEC-497 DEC-498 DEC-499; lander land5202 reviewed 12-07): read-only of refunds. Each one only
      // asks whether an agreed refund request's refund reached declutter_full_refund_cents (a sale refunded in full), to
      // leave that sale out of a review (leave_review raises sale_refunded), the visible reviews, the star rating, N sold and
      // the On-time handovers badge, and /u's same numbers. None records a refund or reads or changes its amount, fee or
      // policy; the only write is leave_review's INSERT into declutter_reviews.
      // FTUD-280 / DEC-511 (money review 12-12): + other_side_gone refusal and offered-tags check; no money.
      declutter_leave_review: "20261212020404_ftud_280_281_with_q5_39_reviews.sql e796f5bf10d9a6a2",
      // FTUD-281 (money review 12-12): + mine and response_text columns (a read); no money.
      declutter_visible_reviews: "20261212020404_ftud_280_281_with_q5_39_reviews.sql 213a753a63c9b40e",
      // Owner 12-10 (20261210211744): N sold adds the items marked sold elsewhere, and declutter_seller_sold_items lists
      // the same rows on the profile. Both read refunds only as above (a sale refunded in full is left out); neither
      // records a refund or reads or changes its amount, fee or policy; neither writes anything.
      declutter_seller_sold_count: "20261210211744_declutter_sold_items_on_profile.sql f9a97c70a82ad4ec",
      declutter_seller_sold_items: "20261210211744_declutter_sold_items_on_profile.sql bcfaea86e0a17743",
      declutter_seller_on_time_handovers: "20261208040000_declutter_reviews_badges_close_and_notify.sql f845c0ab236fd435",
      // DEC-207 (20261210130000): the star rating also counts the buyer's public review of the delivery Helpr. Reviewed:
      // a read of helpr_task_reviews and helpr_tasks only; it records no refund and reads no amount, fee or policy.
      // JOB-397 (20261217110740): + the star histogram columns, counted over the same visible reviews; the refunded-in-full
      // read is unchanged, it records no refund and reads no amount, fee or policy.
      get_public_profile_stats: "20261217110740_profile_star_histogram.sql ed5671f47e4d14c8",
      // PRO-04 / PRO-10 (audit 12-27, 20261228063351): crew jobs count and expired badges come off; the "N sold" refund
      // read is unchanged, it records no refund and reads or changes no amount, fee or policy.
      public_profile_by_handle: "20261228063351_public_page_counts_crews_and_live_badges.sql a6a80e9d92dcf45d",
      // Q4-34 part 2 (20261209150000, DEC-496; reviewed 12-09): read-only of refunds, the same "refunded in full" test as
      // leave_review, to send no review ask for a sale refunded in full. Its only writes are the two *_review_asked_at
      // stamps on declutter_orders and the notice; no refund, amount, fee or payout is read or written.
      declutter_review_reminders: "20261209150000_declutter_review_asks_and_block_ends_waiting_sales.sql 0a81d3263f0961af",
      // B100 (20261030134109): take back a problem report. Records no refund: it only marks the problem and the buyer's own
      // to_admin refund request 'withdrawn'; no amount, fee or payout is read or written.
      // T9 (20261031004529): taking back the buyer's no-show report also clears it, so the sweep can't refund on it; verdict owed.
      // LEAD-TAKENBACK-LINK (20261031103443): restated verbatim; only the "taken back" notice link reads ?tab=. Still records no refund.
      // Q2390 p36 (20261103221614): restated with its two not-found raises as PT404 only (ERRCODE only); still records no refund.
      // Part 3 F197/F198/F193 (20261109224952, Builder 6, 11-09): notice wording only, md5 == LIVE before; no amount (PGlite S1).
      // Q5-16 (money review 12-12): only the admin notice link changes; no refund change.
      // DEC-175 (20261215210440): a seller taking back a problem also ends the buyer's no-show clock; no refund path changed.
      declutter_withdraw_problem: "20261215210440_dec175_buyer_answers_seller_no_show.sql 9a4b56c98099350c",
      // T9 (20261031004529): names declutter_refunds only as its notice kind, since the notice moved to that switch; records no refund and moves no money (the seller's answer becomes an open problem, which holds the money).
      // Q2390 p37 (20261103222939): restated with its not-found as PT404 only (ERRCODE only); still records no refund.
      // Q5-16 (money review 12-12): only the admin notice links change ("/admin" -> "/admin?view=declutter"); no refund change.
      declutter_answer_no_show: "20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql 7c5e7884df70f632",
      // DEC-175 (20261215210440): the buyer's answer opens a problem and names 'declutter_refunds' only as a notice kind; no refund.
      declutter_answer_buyer_no_show: "20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql 5f6304cc56e4bfc8", // F508 (11-10): one notice title shortened; the refund call is unchanged
      // BUY-2 (20261031133938, owner 10-31; money verdict owed): the buyer's cancel after no Helpr took the delivery. Its
      // only refund is declutter_close_paid_order(o.id, 'buyer_cancelled'), already pinned (keep_card_fee: the buyer bears
      // the card fee, as the owner chose); it refuses once a pickup is booked or a problem is open, and a replay answers already.
      // Q2390 p28 (2026-11-03): re-pinned to its ERRCODE-only restatement (P0002 -> PT404); the close call is byte-identical.
      declutter_cancel_after_no_helpr: "20261103130123_money_card_rent_seller_delivery_setup_fee_not_found_is_404.sql 6946268ff71c97c2",
      // BUY-2 (20261031133938): STABLE read for the buyer's own order; shows keep_card_fee's sum (paid minus the card fee,
      // at least 1 cent back) and the delivery coming back. Writes nothing.
      declutter_no_helpr_choice: "20261031133938_declutter_no_helpr_buyer_refund.sql 7fc7a17d711295b0",
      // soldstates-5 (20261031134217, owner 10-31; verdict owed): the Helpr's answer to the seller's "The Helpr didn't
      // come". Names declutter_refunds only as its notice kind; opens a problem (which holds the money) and records no refund.
      // Q2390 p37 (20261103222939): restated with its not-found as PT404 only (ERRCODE only); no refund logic changed.
      // Q5-16 (money review 12-12): only the admin notice link changes; no refund change.
      declutter_helpr_answer_no_show: "20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql 3fe99b39fe3cc9b9",
      // T9 (20261031004529): names declutter_refunds only as a notice kind on the 60-day hold; its own refunds all go through declutter_close_paid_order with reasons already pinned (buyer_no_show, seller_no_show), and it writes no amount or fee.
      // 20261031181404 (Builder 16): restated verbatim but for the (d) delivery-reminder loop, which now locks its order and
      // re-reads the booking so its notice names the item; that loop records no refund. Every refund path above unchanged.
      // 20261102031228 (Builder 135, Q2465): verbatim but for the (d) loop's two "Delivery coming up" sends, now
      // declutter_notify_strict; that loop records no refund. Every refund path unchanged.
      // A3 reconcile (20261102084222, builder 166, lead verdict pending): 20261102031228 verbatim plus A3-72's loop (b2)
      // (a needs_time seller delivery past book_by closes as delivery_never_booked = full_platform_absorbs, no strike),
      // which 031228 dropped. Every other loop unchanged.
      // Part 3 F197/F198/F193 (20261109224952, Builder 6, 11-09): notice wording only, md5 == LIVE before; no amount (PGlite S1).
      // Seed rows (20261117041858): 20261109224952 verbatim plus `AND o2.is_seed IS NOT TRUE` in every candidate query; no
      // refund reason, amount or fee changed (a seed order is simply never swept).
      // Fix queue 12-03 Q1-06 (20261203191532, DEC-158; money review owed): 20261117041858 verbatim but for step (b): an
      // unbooked order whose seller had no pickup time open between payment and book_by (declutter_order_had_open_slot)
      // closes through declutter_close_paid_order as admin_no_fault (keep_card_fee, already pinned) with no strike, in
      // place of buyer_no_show (keep_buyer_fee). It records no refund itself. Was 20261117041858 f74db8e876ba297e.
      // Q5-16 (money review 12-12): only the 60-day admin notice link changes; no refund change.
      // DEC-175 (20261215210440): a new loop (g) closes the seller's unanswered "missed it again" through the same
      // declutter_close_paid_order('buyer_no_show', ...) call the one tap made; the auto-pay and nudges wait while it runs.
      declutter_handover_sweep: "20261228061203_dbu09_porch_reminders_say_a_step_that_works.sql f91b7ccc8e72abfa", // 2026-12-28: the 60-day words of a free order only; every refund path unchanged. DEC-482: each row clears the notice order first; every refund path unchanged (Q5-16 before it)
      // Board 141: the ONE refund after the handover. Full = declutter_record_refund (keep_card_fee for the seller's
      // refund; the admin's fault reasons keep their policy) on the payment minus a delivery fee a Helpr earned (B69);
      // part = EXACTLY the offered amount (agreed_part, below the item price, card_fee_cents 0). Refuses a payout
      // already tried, marked or sent; rebooks the seller's payout before returning.
      // Seller delivery (20261027153244, reviewed 2026-10-27 by lh-money-escrow): the same refunds and fee policies;
      // only the seller's payout rebook changes (a full refund also undoes a seller delivery's rate for the seller).
      // D2-5 (20261029224147, lh-money-escrow approve 2026-10-29): notice words only (the card-network sentence on a keep_card_fee refund, the order chat instead of Messages), from the body 20261027172503 left; amounts, fee policies and the payout rebook unchanged.
      // BUY-25 (lead 10-30): never got it is reason seller_no_show (full_seller_pays_fee: the seller owes the card fee), already pinned; verdict owed.
      // Q1935 (20261102040952, builder 140; lh-money-escrow + lh-authz-rls approve 11-01, ~/.lh-shots/verdicts/b140.txt): restated verbatim; only the fee passed to declutter_record_refund
      // is prorated to v_paid (total - reserved) by declutter_card_fee_left. Reasons, amounts and the part refund unchanged.
      // Q1928 gap 3 (20261102063343): restated from Shipping S6 2g with Q1935's prorated fee restored; admin_no_fault
      // becomes seller_out while the seller is out.
      // Part 3 F197/F198/F193 (20261109224952, Builder 6, 11-09): notice wording only, md5 == LIVE before; no amount (PGlite S1).
      // Q?giftclose (20261118002340, Builder giftclose 11-17, lh-money-escrow review): a gift-only order is let through,
      // its refund row found by order, the agreed part's gift share recorded (refund_cents and card_fee_cents 0 unchanged),
      // the notice wrapped. Reasons, amounts and fees unchanged. Was 20261109224952 db947dc71890c32e.
      // DEC-238 (20261215195408, owner Q16 pick A 12-15): restated verbatim but the admin branch's notices (no give-back
      // sentence; "the seller has the item back" when it is). Reasons, amounts, fee policies and the rebook unchanged.
      // Was 20261118002340 49a6aa32782e543e.
      declutter_refund_after_handover: "20261215195408_declutter_admin_refund_uses_return_steps.sql 60c9940b14514e81",
      // Board 141 (lh-money-escrow review should-fix 1): the seller payout queue now also waits while an agreed part
      // refund on the order's payment is pending or failed; it reads declutter_refunds' status only, no amount.
      // Q2106 S2 (20261105032500, Builder 3 11-04, WIP: lead money review owed): restated verbatim, plus o.gift_cents in
      // the returned row. It still records no refund and reads no amount but the order's own gift share.
      // Money review 11-11 (20261111211749, Builder 1, lh-money-escrow): restated verbatim plus one wait: a refund on the
      // order's own payment held for review (not delivery_damage) holds the payout. Reads declutter_refunds' status only.
      declutter_payouts_due: "20261111211749_declutter_payout_waits_for_held_refund.sql 4b5b891fd69f5c69",
      // Board 141: reads what a full refund would return (keep_card_fee's own formula, for the screen); writes nothing.
      declutter_full_refund_cents: "20261222200400_v622_not_as_described_full_refund.sql 6909cff19445c121", // Owner 2026-12-22 (V-622): a request for not_as_described shows all the buyer paid, what declutter_refund_after_handover('not_as_described') sends, the seller owing the card cost; records none. Was 20261209171446 b7264ad70cbcd95e: DEC-234 (fix queue 12-03 Q4-46): the shown amount now equals declutter_record_refund's keep_card_fee result; records none
      // Board 141: a party's view of the refund request; reads the settled refund row's amount and status only.
      // D2-5 (20261029224147): + admin_decided (the request ended with an admin decision); still reads the settled refund row's amount and status only.
      // D2-3 (20261029225634): + the request's photo_paths; still reads the settled refund row's amount and status only.
      // Returns (20261030071818) add the return fields (way, day, time, collect address, drop-off time); still no write.
      // A3-74 (20261102041000): + the seller's side (note, photos), the problem id and its decide_by; still reads the settled refund row's amount and status only.
      // Q2390 packet 13 (20261103061500): restated ERRCODE-only (not-found answers 404); still reads the settled refund row's amount and status only.
      // DBU-10 / DBU-15 (20261228061409), reviewed 2026-12-28: words and one display amount in this read, and the notices' money
      // sentence in the four problem functions above. No refund is recorded or figured differently.
      declutter_refund_request_view: "20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql 1c947dcb6a7ec5b1",
      // D2-3 (20261029225634, lh-authz-rls approve 2026-10-29): the other side's words and photos on an open problem; names declutter_refunds only as its notice kind; records no refund and moves no money.
      // Q2390 p35 (20261103220428): restated with its not-found as PT404 only (ERRCODE only); no refund logic changed.
      // Q5-16 (money review 12-12): only the admin notice link changes; no refund change.
      // DEC-236 (20261213072439): a Helpr/system problem's buyer side goes in buyer_side_*, and a Helpr reporter's notice
      // opens Deliver; it still records no refund and moves no money.
      declutter_problem_add_side: "20261213072439_dec236_declutter_problem_buyer_side.sql 1d750b53407c2762",
      // Returns (20261030071818, builder 80; restated 20261030164712, Q2486: the distance reads the order's pickup points): names declutter_refunds only as its notice kind; records no refund and moves no money (the drop-off photo and time only).
      // Q2390 p35 (20261103220428): restated with its not-found as PT404 only (ERRCODE only, lead PASS); no refund logic changed.
      // FTU-0850 (20261211171158): within 40 km while the seller's spot is unconfirmed, marked return_spot_unchecked, and the seller's
      // notice says the spot wasn't checked; still records no refund and moves no money.
      declutter_return_dropped_off: "20261211171158_declutter_rough_pickup_spot.sql 2e42489b4f108f84",
      // Returns (20261030071818, builder 80): names declutter_refunds only as its notice kind; records no refund and moves no money (the collect address only).
      declutter_set_return_address: "20261103141808_q2390_invite_setup_fee_no_show_faqs_return_offer_not_found_is_404.sql dba08d6d41188c3e",
      declutter_refund_answer: "20261015042253_declutter_slice4_handover_payout.sql bf344cb7353cb326",
      // Payout readiness (20261019070737): writes only a row still in the automatic path (status pending / failed),
      // never one an admin holds for review or settled by hand; the amount (refund_cents) is untouched, so the fee
      // policy recorded by declutter_record_refund stands.
      declutter_refund_executed: "20261103111244_money_webhooks_not_found_is_404.sql 36405fe18e499cd5", // Q2390 p25: ERRCODE-only restatement (md5-verified); records Stripe's answer, writes no amount
      declutter_refund_gave_up_check: "20261103223546_declutter_gave_up_alert_names_debt_clear.sql 4fa1a7c0f3691a2f", // Q1927: alert copy only (says how to clear the seller's debt); records no refund, writes no amount
      declutter_refund_paid_order: "20261103162420_q2390_handover_paid_refund_shop_cancel_photo_no_show_decline_not_found_is_404.sql 810723fc4faaf603",
      declutter_refund_reversed: "20261017055500_declutter_refund_hand_settle.sql df1710d5a746e90b",
      declutter_refund_set_mode: "20261103103000_refund_mode_rent_waive_payout_deny_repair_cancel_not_found_is_404.sql 119efbd586cdbdc1", // Q2390 p24: ERRCODE-only restatement (md5-verified); stamps the Stripe mode, writes no amount
      // Payout readiness (20261019070737): a deferred pending refund waits for next_attempt_at, and a delivery_damage
      // refund also counts a seller payout settled by hand as paid; the projected refund_cents is unchanged.
      declutter_refunds_due: "20261105042758_declutter_gift_refund_rows.sql c3521457cdad8f73", // Q2106 S3b (Builder 3, LEAD REVIEW owed): refund_cents is the CARD part (r.refund_cents - r.gift_refund_cents, decided here in SQL) and gift_refund_cents is restored to the gift balance first; the fee policy is decided in declutter_record_refund (unchanged by this queue). Before: Q1934 only WHEN a delivery_damage row is due
      // Reads which order a refund belongs to and tells the seller the debt booked for it; writes no amount.
      declutter_seller_out_fee_notice: "20261017060455_declutter_seller_out_pays_fee.sql b469d8dcc79e1b10",
      // A10 (owner, 2026-10-17): the trigger on a seller-fault refund cancels the buyer's setup job (no fee) and
      // marks it; it records no refund and changes no refund amount.
      // Q4-49 DEC-527 (read in full 12-11): the trigger on any other refund that ends an order tells the buyer their setup
      // job is still booked (one notice, failures logged); it records no refund and changes no refund, fee or job.
      declutter_refund_tells_setup_booked: "20261209180500_declutter_addons_q4_49.sql 7393127d39223a0e",
      declutter_refund_cancels_setup_jobs: "20261017073146_declutter_add_a_helpr.sql ac0eabd46005cf1d",
      // A10: the trigger's (and the admin hand tool's) body: reads the refund row, cancels and marks setup jobs.
      // Q1938 follow-up (20261103215616, Builder 71): only the Helpr notice changes (paid for their time or neutral); no refund amount.
      // Part 3 F199 (20261109211412, Builder 6, 11-09): the buyer's notice title and words only ("Setup job cancelled";
      // "except the one-time account setup fee"); body otherwise byte-equal to LIVE, no refund amount (PGlite wording proof).
      declutter_apply_seller_fault: "20261109211412_notices_plain_back_office_words.sql e892e6bb8bbd0c82",
      // Q1939 (20261102035736, builder 140; lh-money-escrow approve 11-01, ~/.lh-shots/verdicts/b140.txt): reads seller-fault refund rows (fee_policy, reason, order) to
      // re-run the unchanged declutter_apply_seller_fault on setup jobs the trigger missed; records no refund, no amount.
      declutter_seller_fault_sweep: "20261102035736_declutter_seller_fault_sweep.sql 229723c76c70ea79",
      // A10: adds the setup job's card fee to the seller's debt for that refund, once; never a refund amount.
      // Q1937 (20261027174633): capped at the order total across the order's linked jobs; still no refund amount.
      // + 20261027172503 (hide-fees) rewrites its notice literals only (lander re-pin, both reviewed).
      // Q1938 (20261103214533, Builder 71): adds the seller-fault Helpr late-cancel fee to the same debt row,
      // under the same caps; it still decides no refund amount (the buyer's full refund is void-cancelled-payments').
      declutter_setup_job_fee_debt: "20261103214533_declutter_seller_fault_pays_helpr.sql e3fac1112e34e309",
      // Shops M1: records the card fee Stripe kept when a held order is captured (or the 2.9% + 30c estimate),
      // for a later refund to keep; it records no refund and decides no refund amount.
      // SHO-485 (20261217025000, lane sho-07 12-16): only the buyer's capture words name a gift balance's part; the
      // amounts, the recorded card fee and every refund path are unchanged.
      shop_order_captured: "20261221210904_shops_notices_name_and_open_the_order.sql ec54f688523b9c76", // SHO-488/489 (12-21): notice words name the order and its link opens it; diffed against the last definition, no refund, amount or fee change. Before: // (train) SHO-244 next-step words merged into the SHO-485 notice: words only, no refund change. SHO-257 (20261206193851, fix queue 12-03 Q2-04): when the Helpr task cannot open after the capture, the order becomes a pickup and the delivery price goes back through shop_delivery_refund(o.id, 'no_helpr'), the existing no-Helpr refund of the whole delivery price (owner row 40, as shop_delivery_on_task_event 'unfilled'); the card-fee UPDATE is unchanged and the order's own refund is untouched. 20261204084657 (land #5157 review 12-06): restated byte for byte but one notice word ("Shops > Orders"), the fee math unchanged; S053 (20261112095500, lh-money-escrow PASS-with-notes on 80006657a1): the recorded card fee is the sale share of Stripe fee x paid / (paid + setup fee), capped at paid; still no refund. Shops H4 setup fee (lh-money-escrow PASS on 0a306f59cb): the card fee it records is Stripe's estimate on total + the one-time setup fee, capped at the order total; it records no refund. Helpr delivery (20261106194913, money review owed): it also opens the Helpr task; still no refund. Digital downloads (20261108185110, reviewed 11-08): the card-fee UPDATE is unchanged and runs before the digital branch, which only sends the two notices and returns; still no refund
      // Payout readiness (20261019070737, lander33 pin for the lead's review). None of these decides or changes a refund
      // amount; each touches declutter_refunds only by status / time / review columns:
      // the admin page's list of held rows (a read; shows refund_cents as recorded).
      // Restated in 20261019112103 (shops-m3 run 3) with kind 'shop_refund' added: lists a held Shops refund too.
      // ADM-09 (12-28): the admin money screens' list of paid sales; it reads refunds and kept_cents as recorded, writes nothing.
      // 2026-12-28 (reviews): + delivery refunds, Stripe Dashboard refunds and the setup fee, each counted once; still only a read.
      admin_declutter_money: "20261228101748_admin_declutter_money_lines.sql f5e952c22745c49c",
      // Q1931 (builder 144, 20261102043754; lead approve 11-01, ~/.lh-shots/verdicts/b144.txt): + a Declutter delivery payout / delivery-fee refund that used its 12 tries
      // ('failed', flagged gave_up), listed as recorded (refund_cents shown, still a read).
      // Q1931 raise refunds (builder 148, 20261102054153): + a delivery pay-raise refund that used its 12 tries
      // ('refunding', refund_attempts >= 12; kind 'raise_refund', gave_up), listed with refund_cents as recorded (a read).
      // Builder 187 (11-02, PR #3990): moved to 20261102150413_declutter_manager_admin_held_after_gave_up.sql: the newest train body (20261102054153) + the manager's 'declutter_manager' kind.
      // DEC-301 (20261211220200, money review 12-12): + read-only order_id and item names for a held Declutter payout; no amount, status or refund change.
      admin_payouts_held_for_review: "20261228093308_given_up_sale_refunds_are_held.sql 1b60f839423d34d9", // 2026-12-28 (review, edited in place before it shipped): a gift part comes off the amount shown only when it went back; still a read. ADM-15 (20261228093308): + a Declutter sale refund past its 12 tries, its card part as recorded; still a read. Before: // SHO-307 (20261221210907): card-only orders are unchanged; a gift order's card part leaves its gift share out, and what is kept comes out of the card part. Before: // SHO-441 (fix queue 12-03): + gave-up shop payouts and Shops refunds (failed, attempts >= 12), refund_cents as recorded; a read-only list
      // puts a held refund back to 'pending' with its recorded refund_cents (the fee kept at record time is kept).
      // 20261019112103: + a held Shops refund / payout, refused while a refund made in Stripe stands (refunded_in_stripe)
      // or when the queue would not send it; a released Shops row starts its tries at 0. No amount changes.
      admin_payout_release: "20261101234732_declutter_manager_payout_admin_held.sql 89dda45e22ecebf0",
      // records how a held refund was settled outside the app (Stripe re_/pyr_ id or "other:") and the amount the admin
      // says moved (settled_by_hand_cents, payout_settlements, the hand-refund ledger); it sends no money and never
      // changes refund_cents, so no new fee is returned by the app (owner: hand-settled = no new money movement).
      // A Stripe id (re_ or pyr_) makes the refund 'succeeded' only for at least refund_cents (settle_amount_short:
      // a short refund never closes the row); only "other:" ends 'settled_by_hand'.
      // 20261019112103: + a held Shops refund, by "other:" only (a Stripe id goes through shop-checkout, checked with
      // Stripe: stripe_check_required) and only for its whole refund_cents (settle_amount_differs); settle_amount_short kept.
      // Q1931 (builder 144, 20261102043754; lead approve 11-01, ~/.lh-shots/verdicts/b144.txt): + settles a gave-up ('failed', attempts >= 12) Helpr delivery payout or
      // delivery-fee refund the same way (same id / amount checks; refund_cents never changed, no money sent).
      // Q1931 raise refunds (builder 148, 20261102054153): + records a gave-up raise refund sent in Stripe: a re_/pyr_ id
      // only, for EXACTLY refund_cents (settle_amount_differs), whose amount the raise CHECK _refund_amount already fixed
      // by reason (the card fee kept on delivery_cancelled_buyer); refund_cents never changed, no money sent.
      // Builder 187 (11-02, PR #3990): moved to 20261102150413_declutter_manager_admin_held_after_gave_up.sql: the newest train body (20261102054153) + the manager's 'declutter_manager' kind.
      admin_payout_settle_by_hand: "20261228093308_given_up_sale_refunds_are_held.sql ba1e159ade56a9d3", // 2026-12-28 (second review, edited in place): a delivery refund also takes the Dashboard refund the webhook wrote down for its own payment, once, and only for at least its card part; no refund_cents or fee_policy is written. First review: it owes the gift part until that went back, takes the Dashboard refund the webhook already put on this row, and a Stripe id can't close it while the gift part is owed; no refund_cents or fee_policy is written. ADM-15 (20261228093308): that given-up sale refund settles too, against its card part (refund_cents less the gift share); the amount and fee policy were decided when it was recorded and don't change here. Before: // SHO-307 (20261221210907): card-only orders are unchanged; a gift order's card part leaves its gift share out, and what is kept comes out of the card part. Before: // SHO-441: a gave-up shop payout / Shops refund settles too; a Shops refund still only for its whole refund_cents. DEC-294 (20261203231748): restated verbatim plus one payee notice after the UPDATEs; the refund lines are unchanged
      // Manager mode phase 2b (20261101233256 / 20261101234732, B120, lead PASS 266e149865): the admin tools, defer,
      // hold-for-review, prune and the held check take the kind 'declutter_manager' (the manager's share row). The
      // manager branches touch only declutter_manager_payouts; the declutter_refunds lines are unchanged.
      // the manager's payout queue: reads declutter_refunds only to wait while a part refund is pending; no amount.
      // Q2106 S2(d) (20261105032500, Builder 3 11-04 night): restated verbatim plus o.gift_cents in the output; the
      // declutter_refunds read (wait while a part refund is pending) is unchanged; no amount.
      // Money review 11-11 (20261111211749): the same held-refund wait as the seller's queue; no amount.
      // DEC-274 review (20261203170617): a seller row staff settled by hand no longer blocks the manager's share; the
      // declutter_refunds reads are unchanged; no amount.
      declutter_manager_payouts_due: "20261203175351_manager_share_waits_unless_gave_up.sql b71fdb00240fddd8",
      // pushes next_attempt_at of a pending / failed row; no try used, no amount.
      payout_defer: "20261101233256_declutter_manager_payout_kind.sql 0e08cb79f90f76e5",
      // pages ops and tells the payee once per held row; writes only held_notified_at.
      // 20261019112103: + held Shops refunds on the ops ledger (the buyer is not told: refunded in Stripe already).
      payout_held_check: "20261101234732_declutter_manager_payout_admin_held.sql 0b96f15b3cffcc74",
      // Shops M3: the ONE refund formula for a Shops order (quote, write and CHECKs read it): keep_card_fee keeps the
      // card fee and its tax for buyer_cancelled / problem_no_fault; full otherwise (the shop is billed the fee as debt
      // for its own faults; the platform carries it only for problem_our_mistake).
      shop_refund_amounts: "20261222200300_sho201_shop_fee_on_delivery.sql c2b0a9f3f858bc48", // SHO-201/SHO-321 (owner 12-22): the 5% sits on the shop's own delivery too, and that delivery fee goes back on a late cancel with no trip made; the card fee rule is unchanged. Before: SHO-307 (20261221210907): card-only orders are unchanged; a gift order's card part leaves its gift share out, and what is kept comes out of the card part. Before: // Q2111 (20261118060158, pass 2 11-18): tax kept on items + fee, never the delivery; fee policy per reason unchanged. Before that: S035 (20261112082518, lh-money-escrow): + the setup fee back on full_shop_pays_fee / full_platform_absorbs when the charge carried it (never keep_card_fee). Before that: Helpr delivery (money review owed): the delivery already refunded or earned by the Helpr is left out, the card fee prorated (declutter_card_fee_left). Custom orders slice 2a (20261106212437, money review owed): "paid" is the deposit while a deposit order's rest is unpaid; the fee policy per reason is unchanged. 11-07 (20261107162454, money review change 1): once the rest is paid the card fee is BOTH charges' fees (more kept, never less)
      // the payout run holds a pending / failed row for review (status + reason); no amount.
      payout_hold_for_review: "20261101233256_declutter_manager_payout_kind.sql a620256e1b71a72e",
      // deletes wait / send-mark bookkeeping rows of ended payouts; reads declutter_refunds status only.
      payout_payee_waits_prune: "20261101233256_declutter_manager_payout_kind.sql 817cd73b40cd51be",
    } as Record<string, string>,
    /**
     * Every top-level statement (outside a function body) that names declutter_refunds (table, ALTER, policy,
     * trigger, rule, DML), and every one on declutter_orders that names card_fee_cents (PINNED_TABLES).
     * "<table> <migration>" -> sha256 (first 16 hex) of each statement, in order. EXACT: a new UPDATE, trigger,
     * policy or constraint change fails until reviewed (must-fix 2).
     */
    statements: {
      // Board 141: the reason, fee policy, policy and amount CHECKs swapped in one DO block (agreed_part added, every
      // other arm unchanged), and declutter_refund_requests.refund_id referencing a refund row (no amount).
      // BUY-36: the reason CHECK and the reason -> policy CHECK swapped to add 'helpr_fault' (full_seller_pays_fee).
      // A3-72: the reason CHECK adds 'delivery_never_booked'; the policy CHECK statements hash the same as 20261031231150's.
      // Q2259 lost sweep (lead PASS 11-03): the reason CHECK and the policy CHECK each add ship_lost.
      // Q2106 S3b: gift_refund_cents, its 0..refund CHECK, the payment intent nullable only for an all-gift row, one such
      // row per order. No amount, fee or policy CHECK changes.
      // Q2838 (20261130030445): an AFTER INSERT trigger that takes back a referral credit; the refund row is already written.
      // Q4-49 DEC-527: AFTER INSERT ... WHEN fee_policy <> 'full_seller_pays_fee' -> declutter_refund_tells_setup_booked
      // (a notice only; the refund row is already written and never changed).
      "declutter_refunds 20261209180500_declutter_addons_q4_49.sql": ["5b634c84644c4357"],
      "declutter_refunds 20261130030445_referral_bonus_reversed_on_refund.sql": ["aa98f4aaa9478965"],
      "declutter_refunds 20261105042758_declutter_gift_refund_rows.sql": ["01a4c9b634c92a93","81bb8bb4a3ee795a","ae954ccab6a92c38","d7f39ce10abc7070","86cf365eaf9d155b","2983c1cd97534153"],
      "declutter_refunds 20261103203204_shipping_lost_sweep.sql": ["1192c0e245b11665", "586eca928b6d3894", "afb94a44f9fb4011", "95c01ec626194161"],
      "declutter_refunds 20261102031000_declutter_seller_delivery_book_by.sql": ["1192c0e245b11665", "ee6fde0ace2bcc93", "afb94a44f9fb4011", "a6c1e85c039a7127"],
      "declutter_refunds 20261031231150_helpr_delivery_cant_finish.sql": ["1192c0e245b11665", "dafbb2cea83bdc81", "afb94a44f9fb4011", "a6c1e85c039a7127"],
      "declutter_refunds 20261026155251_declutter_refund_requests.sql": ["1192c0e245b11665", "7b90a5dbd6a21681", "4cf2e4567f6437bd", "2c0ac85e85bd01e6", "afb94a44f9fb4011", "7af5606b0b938d68", "9eb0bd77676aa5f0", "d2e483aa293ef495"],
      "declutter_refunds 20261014224914_declutter_slice3b_payments.sql": ["4bff57b818038dfb", "501086bd450ecad3", "3dac3faed7ee24b1", "f5f2155930f94544"],
      "declutter_orders 20261014224914_declutter_slice3b_payments.sql": ["09890255c7e1c936", "594addefda2af9a3"],
      // Q2419: declutter_orders_free (a free order is $0 everywhere, card fee 0, no Stripe session or payment).
      "declutter_orders 20261027170717_declutter_free_section.sql": ["2422b43339382e42"],
      "declutter_refunds 20261017055500_declutter_refund_hand_settle.sql": ["ae2d271f25de116b"],
      "declutter_refunds 20261017055505_declutter_helpr_delivery.sql": ["1192c0e245b11665", "aa722c4315c803d9", "afb94a44f9fb4011", "97fe1330f0f7f13d"],
      // Owner answer 7: the reason CHECK and the reason -> policy CHECK swapped to add 'seller_out' (seller pays);
      // slice 5's delivery_damage kept.
      "declutter_refunds 20261017060455_declutter_seller_out_pays_fee.sql": ["1192c0e245b11665", "47702b9f63c08805", "afb94a44f9fb4011", "12bd66289bce9d64"],
      // A10: AFTER INSERT ... WHEN fee_policy = 'full_seller_pays_fee' -> declutter_refund_cancels_setup_jobs.
      "declutter_refunds 20261017073146_declutter_add_a_helpr.sql": ["fcfe90bf2d9d7b5b"],
      // Q2259 S6 2f: AFTER INSERT -> declutter_ship_no_fault_label (books the spent label of an admin_no_fault ship refund as
      // a seller debt; never changes the refund row or its fee).
      "declutter_refunds 20261102055653_shipping_admin_no_fault_label_debt.sql": ["1f800dd3a4f13113"],
      // Payout readiness: the status CHECK swapped to add held_for_review / settled_by_hand (DROP + ADD in one DO block)
      // and the review / settled-by-hand / held_notified_at columns; none touches refund_cents, card_fee_cents or fee_policy.
      "declutter_refunds 20261019070737_payout_waits_for_payee_setup.sql": ["8e751398a6ae0f95","c964f08d0e8c041d","064bf163b9bea4fa","af87ef16f6190cb0"],
      "declutter_refunds 20261015042253_declutter_slice4_handover_payout.sql": ["997e0a466b670952", "1192c0e245b11665", "2fd39357580a2cf8", "4cf2e4567f6437bd", "7ba23fa882b28f10", "afb94a44f9fb4011", "97fe1330f0f7f13d", "9eb0bd77676aa5f0", "c63b7d95e91cc6a9", "6ca67d8b1161e8fe", "50ba5fd871e1f2c0", "acc8636c50c78d27"],
    } as Record<string, string[]>,
    touches: (text) => /\bdeclutter_refunds\b/i.test(text)
      || /\bdeclutter_record_refund\s*\(/i.test(text)
      || /\bdeclutter_card_fee_estimate\s*\(/i.test(text)
      || (/\bcard_fee_cents\b/i.test(text) && /\bdeclutter_orders\b/i.test(text)),
    triggerTable: "declutter_refunds",
    pinnedTables: [
      { table: "declutter_refunds" },
      { table: "declutter_orders", only: /\bcard_fee_cents\b/i },
    ],
    /** Fragments of declutter_record_refund's body, whitespace-collapsed, that decide the fee and the amount. */
    bodies: { declutter_record_refund: [
      "v_fee := CASE WHEN v_card_paid <= 0 THEN 0 ELSE least(v_card_paid, greatest(0, COALESCE(p_card_fee_cents, public.declutter_card_fee_estimate(v_card_paid)))) END;",
      "IF v_policy = 'keep_card_fee' THEN v_fee := least(v_fee, p_paid_cents - 1);",
      "v_kept := v_order.premium_cents;",
      "CASE WHEN v_policy = 'keep_card_fee' THEN p_paid_cents - v_fee WHEN v_policy = 'keep_buyer_fee' THEN p_paid_cents - v_kept ELSE p_paid_cents END",
      "IF v_policy = 'full_seller_pays_fee' AND v_fee > 0 THEN",
      // Q2404: the sale's share of a charge that also carried the setup fee.
      "v_fee := round(v_fee::numeric * v_order.total_cents / (v_order.total_cents + v_order.setup_fee_cents))::integer;",
      "INSERT INTO public.declutter_seller_fee_debts (seller_id, refund_id, amount_cents, remaining_cents, fee_estimated) VALUES (v_seller, v_id, v_fee, v_fee, p_card_fee_cents IS NULL)",
    ] },
  },
  /**
   * Shops (M3, 20261019071055; owner 2026-10-14 and 2026-10-18): the reason decides the fee policy in ONE function
   * (shop_refund_fee_policy) that the table CHECK and shop_refund_amounts both call. Fee outcome per policy:
   *   full_platform_absorbs  our own mistake (problem_our_mistake): everything back, the ONLY one we pay for;
   *   full_shop_pays_fee     the shop's fault or removal: everything back, the card fee becomes the shop's
   *                          declutter_seller_fee_debts row (shop_refund_id), taken from its payouts;
   *   keep_card_fee          the buyer's free cancel / nobody's fault: refund = paid - the card fee - the tax on it.
   * Proven by src/test/pglite/shopsRefunds.pglite.mjs (every reason and policy named there).
   */
  shop_refund_amounts: {
    // Custom orders slice 2b (20261106221300, money review owed): + unpaid_close_tax (keep_card_fee), the reason check
    // restated there. Preorders (20261108184654, money review owed): + the three preorder reasons, all full_shop_pays_fee.
    // S2-019 (20261112220952, owner-approved preorder rule): + preorder_buyer_cancelled, full_shop_pays_fee (the buyer's
    // own preorder cancel before ready gets every cent; the shop carries the card fee as seller fee debt).
    migration: "20261112220952_shops_preorder_buyer_cancel_full_refund.sql",
    // Helpr delivery (money review owed): restated to leave out the delivery already refunded or earned.
    // Custom orders slice 2a (money review owed): restated so "paid" is the deposit while a deposit order's rest is unpaid.
    // 11-07 (20261107162454): both charges' card fees once a deposit order's rest is paid.
    // S035 (20261112082518): + the one-time setup fee back when the refund is not the buyer's doing (keep_card_fee unchanged).
    // Q2111 (20261118060158): the tax kept on the kept fee is read on items + buyer fee, never the delivery.
    // SHO-307 (20261221210907): the card fee is on what the card paid (all of it without a gift).
    functionMigration: "20261222200300_sho201_shop_fee_on_delivery.sql",
    proofs: ["src/test/pglite/shopsRefunds.pglite.mjs", "src/test/pglite/shopsHelprDelivery.pglite.mjs", "src/test/pglite/shopsCustomBalanceEdge.pglite.mjs", "src/test/pglite/shopsCustomTwoCharge.pglite.mjs", "src/test/pglite/shopsPreorders.pglite.mjs", "src/test/pglite/shopsPreorderBuyerCancelFull.pglite.mjs"],
    reasonCheck: "shop_refunds_reason_check",
    policySources: [
      { where: "shop_refund_fee_policy", kind: "function", name: "shop_refund_fee_policy", pattern: /\bSELECT\s+(CASE\b.*?\bEND)\s*;/i, subject: "p_reason",
        migration: "20261112220952_shops_preorder_buyer_cancel_full_refund.sql" },
    ],
    reasons: {
      buyer_cancelled: "keep_card_fee",
      problem_no_fault: "keep_card_fee",
      // The deposit's tax back on a close with the rest unpaid (the buyer's own close): the card fee stays kept.
      unpaid_close_tax: "keep_card_fee",
      shop_cancelled: "full_shop_pays_fee",
      no_ready_photo: "full_shop_pays_fee",
      shop_removed: "full_shop_pays_fee",
      problem_shop_fault: "full_shop_pays_fee",
      // Preorders (20261108184654): the buyer gets every cent back; the card fee is the shop's (its lateness, its pushed
      // date, or the goal it set and missed).
      preorder_shop_late: "full_shop_pays_fee",
      preorder_date_moved: "full_shop_pays_fee",
      preorder_goal_missed: "full_shop_pays_fee",
      // S2-019: the buyer's own preorder cancel before ready (owner: "buyer still gets every cent"; the shop pays the fee).
      preorder_buyer_cancelled: "full_shop_pays_fee",
      problem_our_mistake: "full_platform_absorbs",
    },
    ownMistakes: ["problem_our_mistake"],
    constraints: [
      // The table's policy IS the one function (no second copy of the map).
      { name: "shop_refunds_policy", file: "20261019071055_shops_refunds_cancels_strikes.sql", text: "fee_policy = public.shop_refund_fee_policy(reason)" },
      { name: "shop_refunds_fee_policy_check", file: "20261019071055_shops_refunds_cancels_strikes.sql", text: "fee_policy IN ('keep_card_fee', 'full_shop_pays_fee', 'full_platform_absorbs')" },
      { name: "shop_refunds_kept", file: "20261019071055_shops_refunds_cancels_strikes.sql", text: "kept_cents = CASE WHEN fee_policy = 'keep_card_fee' THEN card_fee_cents ELSE 0 END" },
      { name: "shop_refunds_tax_kept", file: "20261118060158_shops_refund_tax_on_taxed_base.sql", text: "tax_kept_cents = CASE WHEN taxed_base_cents IS NULL THEN public.shop_refund_tax_kept(kept_cents, tax_cents, paid_cents) ELSE public.shop_refund_tax_kept_on_base(kept_cents, tax_cents, taxed_base_cents) END" }, // Q2111 11-18: the base when the row has one
      { name: "shop_refunds_amount", file: "20261112082518_shops_setup_fee_refund.sql", text: "refund_cents = paid_cents - kept_cents - tax_kept_cents + setup_fee_refund_cents AND refund_cents > 0" }, // S035: + the setup fee back (0 on keep_card_fee: shop_refunds_setup_fee_refund)
      { name: "shop_refunds_settled_in_full", file: "20261221210907_shops_refund_gift_share.sql", text: "settled_by_hand_cents IS NULL OR settled_by_hand_cents = refund_cents - gift_refund_cents" }, // SHO-307: the card part of what the row owes,
    ],
    touches: (text) => /\bshop_refunds\b/i.test(text)
      || /\bshop_refund_amounts\s*\(/i.test(text)
      || /\bshop_refund_fee_policy\s*\(/i.test(text)
      || /\bshop_refund_tax_kept\s*\(/i.test(text)
      || (/\bcard_fee_cents\b/i.test(text) && /\bshop_orders\b/i.test(text)),
    triggerTable: "shop_refunds",
    pinnedTables: [
      { table: "shop_refunds" },
      { table: "shop_orders", only: /\bcard_fee_cents\b/i },
    ],
    // Every function that reads or writes a Shops refund row, its amount or its status, read and pinned (run 3, the lead's
    // /code-review of shops-m3): amounts come only from shop_refund_amounts (held by the shop_refunds CHECKs); the
    // held-for-review admin tools move status and record what moved, never change refund_cents.
    functions: {
      admin_payout_release: "20261101234732_declutter_manager_payout_admin_held.sql 89dda45e22ecebf0",
      // Q1931 (builder 144): restated to also settle / list gave-up Declutter delivery rows; Shops branches unchanged.
      // Q1931 raise refunds (builder 148, 20261102054153): + the 'raise_refund' kind; Shops branches unchanged.
      // Manager mode phase 2b (20261101234732): release and the held check take 'declutter_manager'; list and settle: 20261102150413_declutter_manager_admin_held_after_gave_up.sql (Builder 187).
      admin_payout_settle_by_hand: "20261228093308_given_up_sale_refunds_are_held.sql ba1e159ade56a9d3", // 2026-12-28 (second review, edited in place): a delivery refund also takes the Dashboard refund the webhook wrote down for its own payment, once, and only for at least its card part; no refund_cents or fee_policy is written. First review: it owes the gift part until that went back, takes the Dashboard refund the webhook already put on this row, and a Stripe id can't close it while the gift part is owed; no refund_cents or fee_policy is written. ADM-15 (20261228093308): that given-up sale refund settles too, against its card part (refund_cents less the gift share); the amount and fee policy were decided when it was recorded and don't change here. Before: // SHO-307 (20261221210907): card-only orders are unchanged; a gift order's card part leaves its gift share out, and what is kept comes out of the card part. Before: // SHO-441: a gave-up shop payout / Shops refund settles too; a Shops refund still only for its whole refund_cents. DEC-294 (20261203231748): restated verbatim plus one payee notice after the UPDATEs; the refund lines are unchanged
      // DEC-301 (20261211220200, money review 12-12): + read-only order_id and item names for a held Declutter payout; no amount, status or refund change.
      admin_payouts_held_for_review: "20261228093308_given_up_sale_refunds_are_held.sql 1b60f839423d34d9", // 2026-12-28 (review, edited in place before it shipped): a gift part comes off the amount shown only when it went back; still a read. ADM-15 (20261228093308): + a Declutter sale refund past its 12 tries, its card part as recorded; still a read. Before: // SHO-307 (20261221210907): card-only orders are unchanged; a gift order's card part leaves its gift share out, and what is kept comes out of the card part. Before: // SHO-441 (fix queue 12-03): + gave-up shop payouts and Shops refunds (failed, attempts >= 12), refund_cents as recorded; a read-only list
      payout_held_check: "20261101234732_declutter_manager_payout_admin_held.sql 0b96f15b3cffcc74",
      // SHO-481 (20261217024427, lane sho-07 12-16): Download my data now READS shop_refunds / shop_hand_refunds for the
      // member's own orders (Stripe ids and staff notes dropped); it records, changes and decides no refund or fee.
      // SHO-502 (20261221210909): + a read-only shop_specials section (the shop's own special); no refund or fee.
      // Re-pinned 2026-12-26 (SEC-13, 20261226052635 adds three read-only sections to the export; it still records no refund).
      // Re-pinned 2026-12-28 (JWO-23, 20261228154153 adds the crew_dispute_sides section: the member's own side and the reports they filed; read only, no refund).
      // Re-pinned 2026-12-28 (20261229014615 adds the missed_return_words section: what the member wrote about a missed return; read only, no refund).
      export_my_data: "20261217024427_export_my_data_shops_money_and_details.sql b899b0cb32f11257", // 2026-12-30 HOM-32 and HOM-10 (20261230171103, 20261230171104): read only, adds a tenant's kept rent record and their own lease signatures, records no refund. 2026-12-30 question 27 (20261230181838): read only, adds the job boosts the member paid for, records no refund. 2026-12-28 HOM-23 (20261228141836): read only, a landlord's chats with their tenants join the home_talks sections. 2026-12-22 V-324: read only, adds the saved_addresses section, records no refund
      shop_hand_refund_failed: "20261222200304_sho301_part_refunds.sql c6a145e8cc3783b9", // SHO-301 (owner 12-22, admin part refund): a part refund's money joins the recorded total and its debt; the whole-refund amounts are unchanged. Before: 
      shop_hold_order_for_hand_refund: "20261019071055_shops_refunds_cancels_strikes.sql 1e75907ab8fb3269",
      shop_money_rows_seed: "20261018211820_shops_handover_payout.sql 55e7c11ee19013d2",
      // SHO-485 (20261217025000, lane sho-07 12-16): only the buyer's capture words name a gift balance's part; the
      // amounts, the recorded card fee and every refund path are unchanged.
      shop_order_captured: "20261221210904_shops_notices_name_and_open_the_order.sql ec54f688523b9c76", // SHO-488/489 (12-21): notice words name the order and its link opens it; diffed against the last definition, no refund, amount or fee change. Before: // (train) SHO-244 next-step words merged into the SHO-485 notice: words only, no refund change. SHO-257 (20261206193851, fix queue 12-03 Q2-04): when the Helpr task cannot open after the capture, the order becomes a pickup and the delivery price goes back through shop_delivery_refund(o.id, 'no_helpr'), the existing no-Helpr refund of the whole delivery price (owner row 40, as shop_delivery_on_task_event 'unfilled'); the card-fee UPDATE is unchanged and the order's own refund is untouched. 20261204084657 (land #5157 review 12-06): restated byte for byte but one notice word ("Shops > Orders"), the fee math unchanged; S053 (20261112095500, lh-money-escrow PASS-with-notes on 80006657a1): the recorded card fee is the sale share of Stripe fee x paid / (paid + setup fee), capped at paid; still no refund. Shops H4 setup fee (lh-money-escrow PASS on 0a306f59cb): the card fee it records is Stripe's estimate on total + the one-time setup fee, capped at the order total; it records no refund. Helpr delivery (20261106194913, money review owed): it also opens the Helpr task; still no refund. Digital downloads (20261108185110, reviewed 11-08): the card-fee UPDATE is unchanged and runs before the digital branch, which only sends the two notices and returns; still no refund
      // 11-07 (20261107162454, option B): the order is found by the rest's PaymentIntent too; records a hand refund, no amount.
      shop_record_hand_refund: "20261222200304_sho301_part_refunds.sql 480f151280d3e830", // SHO-301 (owner 12-22, admin part refund): a part refund's money joins the recorded total and its debt; the whole-refund amounts are unchanged. Before: SHO-307 (20261221210907): card-only orders are unchanged; a gift order's card part leaves its gift share out, and what is kept comes out of the card part. Before: // SHO-488/489 (12-21): notice words name the order and its link opens it; diffed against the last definition, no refund, amount or fee change. Before: // ml-sho-04 12-16 SHO-310: also tells the buyer of a closed hand refund (notice only). Before: SHO-448 (fix queue Q4-20): only v_full counts the setup fee the charge carried; it records a refund Stripe already made and sets no amount, so no fee rule changes
      // 11-07 (20261107162454, option B): a two-charge order's refund row is held for a person (status + reason only; the
      // amount is shop_refund_amounts', unchanged), and releasing it to the queue is refused.
      shop_refunds_two_charge_hold: "20261107162454_shops_custom_two_charge_payout.sql 746e06a19382376b",
      shop_orders_two_charge_hold_refunds: "20261107162454_shops_custom_two_charge_payout.sql 4efec5d23992ab63",
      shop_refund_amounts: "20261222200300_sho201_shop_fee_on_delivery.sql c2b0a9f3f858bc48", // SHO-201/SHO-321 (owner 12-22): the 5% sits on the shop's own delivery too, and that delivery fee goes back on a late cancel with no trip made; the card fee rule is unchanged. Before: SHO-307 (20261221210907): card-only orders are unchanged; a gift order's card part leaves its gift share out, and what is kept comes out of the card part. Before: // Q2111 (20261118060158, pass 2 11-18): tax kept on items + fee, never the delivery; fee policy per reason unchanged. Before that: S035 (20261112082518, lh-money-escrow): + the setup fee back on full_shop_pays_fee / full_platform_absorbs when the charge carried it (never keep_card_fee). Before that: Helpr delivery (money review owed): the delivery already refunded or earned by the Helpr is left out, the card fee prorated (declutter_card_fee_left). Custom orders slice 2a (20261106212437, money review owed): "paid" is the deposit while a deposit order's rest is unpaid; the fee policy per reason is unchanged. 11-07 (20261107162454, money review change 1): once the rest is paid the card fee is BOTH charges' fees (more kept, never less)
      shop_refund_executed: "20261103111244_money_webhooks_not_found_is_404.sql e33914e554c0bfea", // Q2390 p25: ERRCODE-only restatement (md5-verified); records Stripe's answer, writes no amount
      // SHO-301: no whole refund after a part (this trigger only refuses), and which orders a part refund can touch.
      shop_refund_not_after_part: "20261223110909_round4_gaps_part_refund_repeat_and_rest.sql 89dc60b0cf2d2b84", // SHO-301 (12-23): only the hint text changed; still refuses a whole refund after a part
      shop_refund_part_block: "20261222200304_sho301_part_refunds.sql cb25fd54951b03ce",
      shop_refund_fee_policy: "20261112220952_shops_preorder_buyer_cancel_full_refund.sql 65c6d12ecddcccb2", // S2-019: + preorder_buyer_cancelled under full_shop_pays_fee (PGlite shopsPreorderBuyerCancelFull). Before: orders 2b: + unpaid_close_tax under keep_card_fee. Preorders (money review owed): + preorder_shop_late / preorder_date_moved / preorder_goal_missed under full_shop_pays_fee; every other reason unchanged
      // Preorders (money review owed): goal missed / 7 days late -> shop_write_refund under full_shop_pays_fee, each order under its lock.
      // Part 3 F197/F198/F193 (20261109224952, Builder 6, 11-09): notice wording only, md5 == LIVE before; no amount (PGlite S1).
      // SHO-356 (20261206212945, fix queue 12-03 Q2-07; lh-money-escrow review owed): the refund loops are unchanged; the
      // new last block only clears an ended item's preorder settings, never while one of its orders is open.
      shop_preorder_sweep: "20261228132712_shops_preorder_handed_over_is_not_late.sql a89bd03592c37e70", // SMA-02 (12-28; money review passed): the shop's "Handed over" stops the refund, as "ready" does; no reason, amount or fee change. Before: SHO-488/489 (12-21): notice words name the order and its link opens it; diffed against the last definition, no refund, amount or fee change. Before:
      // Preorders: the buyer's cancel -> buyer_cancelled (keep_card_fee); preorder_goal_missed / preorder_shop_late / preorder_date_moved (the shop pays) after the sweep's own trigger or a push (money review 11-08).
      // S2-019 (20261112220952): the buyer's own cancel files preorder_buyer_cancelled (full refund, the shop pays the card fee).
      shops_cancel_preorder: "20261228132712_shops_preorder_handed_over_is_not_late.sql 388897287068f0f7", // SMA-02 (12-28; money review owed): refused once the shop says it handed the order over; no amount or fee change. Before: SHO-488/489 (12-21): notice words name the order and its link opens it; diffed against the last definition, no refund, amount or fee change. Before: // + the shop notice names the card cost (money review should-fix 1)
      // Custom orders 2b (money review owed): writes the deposit's tax back as the order's unpaid_close_tax row (keep_card_fee, card fee 0: the
      // deposit's whole card fee is already kept), once, after Stripe Tax's full reversal.
      // 11-07 (20261107170121, money review owed): + the deposit's half of a shop-delivers order's delivery (LEAD 11-07); still
      // keep_card_fee with card fee 0 and nothing kept (the deposit's card fee is already kept).
      shop_lapse_tax_done: "20261107170121_shops_custom_balance_buyer_pays.sql b9b0df1cfc175a8c",
      // Q2-02 SHO-294 (20261206184543, money review 12-06: status, reversals, review_reason and review_held_at only, never
      // refund_cents or any amount): a refund Stripe fails a second time, or on a card that can't take refunds, is held for a
      // person instead of reopened forever. shop_refund_reversed (was 20261019071055 df880e58ddff9ccd) now only calls this
      // one and touches no refund row itself, so it is no longer read here.
      shop_refund_reopen_or_hold: "20261221210907_shops_refund_gift_share.sql 7c4aa684be820b97", // SHO-307 (20261221210907): card-only orders are unchanged; a gift order's card part leaves its gift share out, and what is kept comes out of the card part. Before: // SHO-488/489 (12-21): notice words name the order and its link opens it; diffed against the last definition, no refund, amount or fee change. Before:
      // 20261030150104 (lead lh-authz-rls approve "refunds ... unchanged"): only the admin alert skips test accounts.
      // Preorders (20261108184654): only "AND so.preorder_item_id IS NULL" added to the scan; refunds unchanged.
      shop_refund_sweep: "20261228134634_shops_order_clocks_say_what_happens.sql 5d2733dc4d3111ef", // SMA-17 (12-28; money review passed): only when it runs: the start of ready day + 4 in Louisiana, so a clock change never moves it by an hour; same rows, refund, amount and strike. Before: SMA-23 (12-28; money review owed): only the shop's notice says the item is not back in stock; no refund, amount or fee change. Before: SHO-488/489 (12-21): notice words name the order and its link opens it; diffed against the last definition, no refund, amount or fee change. Before: // 11-12 S010 leftover (lh-money-escrow PASS-with-notes): only the shop notice words changed; refund via shop_write_refund unchanged
      shop_refund_tax_kept: "20261019071055_shops_refunds_cancels_strikes.sql 55fb2a820bce5eca",
      shop_refund_to_send: "20261221210907_shops_refund_gift_share.sql f38bde4e8dbe85d0", // SHO-307 (20261221210907): card-only orders are unchanged; a gift order's card part leaves its gift share out, and what is kept comes out of the card part. Before:
      shop_refunds_due: "20261221210907_shops_refund_gift_share.sql 7899e9040568eb59", // SHO-307 (20261221210907): card-only orders are unchanged; a gift order's card part leaves its gift share out, and what is kept comes out of the card part. Before:
      // S035 (20261112082518): writes setup_fee_refund_cents and puts the account's fee back when it is refunded; the card-fee debt is unchanged.
      // Q2111 (20261118060158): also writes taxed_base_cents.
      shop_write_refund: "20261118060158_shops_refund_tax_on_taxed_base.sql 29b18b00589a5fd0",
      // S001 (20261112074135, lh-money-escrow PASS-with-notes): hiding a shop refunds every charged open order IN FULL as
      // 'shop_removed' (full_shop_pays_fee: the shop pays the card fee) through shop_write_refund; it decides no amount.
      // SHO-454 (20261221210830): the reports queue's read adds up what a hide would send back (shop_refund_amounts, 'shop_removed'); it writes nothing.
      shops_admin_reported: "20261221210830_sho334_sho336_sho454_hide_counts_request_report.sql 680f0add8c0291eb",
      // SHO-454: only the answer changed (jsonb with the counts); every refund line is the same.
      shops_admin_set_hidden: "20261221210830_sho334_sho336_sho454_hide_counts_request_report.sql c40fc3edb184aa55", // 12-22 train (SHO-454): returns what the hide did as jsonb and the notices link the order; every refund line is unchanged. SHO-041 (fix queue 12-03 Q2-06, 20261206204013): restated byte for byte but the owner notice on every hide and on Show again (v_was_hidden); the refund lines are unchanged (PGlite shopsHideTellsOwner: the order step still refunds and declines)
      shops_admin_queue: "20261217022307_shops_admin_queue_test_subjects.sql 0e3a8dcfeeecdbd1", // SHO-461 (ml-1216 sho-06): only is_seed widened with is_test_subject on each list of the read-only STABLE queue; records no refund (before: 20261209061500 defa374275e9f7dd), // SHO-255 (fix queue Q1-25): only the shop's side columns and the two Helpr problem_source labels added to the read-only STABLE queue; records no refund (before: 20261208005306 8a4d6260df879bfe), // SHO-447/453/372 (fix queue Q4-20): open refunds only, names, problem_source, a download's files; still the read-only STABLE queue (before: 20261206203140 20d06be5e7f78046, SHO-445), // SHO-445 (fix queue 12-03 Q2-05): only the problem's buyer name, lines and is_digital added to the read-only STABLE queue (before: SHO-464's names and waits); records no refund
      // SHO-298 (fix queue 12-03 Q2-05): a read-only STABLE admin preview of shop_refund_amounts' refund_cents for the three dialog reasons; records and sends no refund.
      shops_admin_refund_preview: "20261206202338_shops_admin_refund_preview.sql e84cb3b2c6c75829",
      shops_admin_record_hand_refund: "20261208005306_shops_admin_queue_links_refunds_files.sql 2604c567caa2a28e", // SHO-448 (fix queue Q4-20): the cap is the whole charge (total + the setup fee it carried); records a Stripe refund, sets no amount
      // Part 3 F197/F198/F193 (20261109224952, Builder 6, 11-09): notice wording only, md5 == LIVE before; no amount (PGlite S1).
      // SHO-421 (12-15): only the own_case refusal was added; every refund amount path is byte-identical.
      shops_admin_refund_order: "20261221210904_shops_notices_name_and_open_the_order.sql fdd57b6f585c79f2", // SHO-488/489 (12-21): notice words name the order and its link opens it; diffed against the last definition, no refund, amount or fee change. Before:
      shops_admin_settle_held_refund: "20261221210907_shops_refund_gift_share.sql 9cd5abf4e1853864", // SHO-307 (20261221210907): card-only orders are unchanged; a gift order's card part leaves its gift share out, and what is kept comes out of the card part. Before: // SHO-441: also a gave-up refund (failed, attempts >= 12); still at least the whole refund_cents
      // Part 3 F197/F198/F193 (20261109224952, Builder 6, 11-09): notice wording only, md5 == LIVE before; no amount (PGlite S1).
      shops_buyer_cancel_order: "20261228134634_shops_order_clocks_say_what_happens.sql b6d2591942a66c22", // SMA-23 (12-28; money review owed): only the late cancel's shop notice says the item is not back in stock; no refund, amount or fee change. Before: SHO-263/300: only the no-show and problem windows moved, the refund amount call is unchanged, and two notices no longer name a fee (wording only) Before: SHO-201/SHO-321 (owner 12-22): the 5% sits on the shop's own delivery too, and that delivery fee goes back on a late cancel with no trip made; the card fee rule is unchanged. Before: SHO-488/489 (12-21): notice words name the order and its link opens it; diffed against the last definition, no refund, amount or fee change. Before: // ml-sho-04 12-16: the ban refusal kept (SHO-311 reverted in the landing train), notice words, delivery_refund_cents read-back (no amount changes). Before 11-18 pass 2: 11-18 pass 2: four notice strings say refund time (wording only). Before: Q2390 11-04: ERRCODE P0002 -> PT404 only
      shops_order_cancel_quote: "20261222200301_sho321_shop_delivery_fee_back.sql 00d7b9bc356667d2", // SHO-201/SHO-321 (owner 12-22): the 5% sits on the shop's own delivery too, and that delivery fee goes back on a late cancel with no trip made; the card fee rule is unchanged. Before: Q2390 p22 read-only quote; Helpr delivery (20261106194913, money review owed): a late cancel quotes the delivery no Helpr picked up coming back
      shop_order_gift_refunded_cents: "20261221210907_shops_refund_gift_share.sql 01b0ad7aa0443cdf", // SHO-307: a read-only sum of one order's gift shares; records no refund
      shop_refund_restore_gift: "20261221210907_shops_refund_gift_share.sql 03ab89f785e896cf", // SHO-307: AFTER INSERT: puts that part back on the buyer's gift balance, once
      shop_refund_split_gift: "20261221210907_shops_refund_gift_share.sql 792d9b2c30effd23", // SHO-307: BEFORE INSERT: names the gift's part of the refund the row already holds, never changes refund_cents or kept_cents
      shop_order_refunds_recorded_cents: "20261222200304_sho301_part_refunds.sql ac36e9307be78f96", // SHO-301 (owner 12-22, admin part refund): a part refund's money joins the recorded total and its debt; the whole-refund amounts are unchanged. Before: SHO-307 (20261221210907): card-only orders are unchanged; a gift order's card part leaves its gift share out, and what is kept comes out of the card part. Before: // Helpr delivery money review: a read-only sum of the Stripe-confirmed delivery and order refunds on the charge, so a payout from it reads it whole; records no refund
      shops_shop_cancel_order: "20261228132712_shops_preorder_handed_over_is_not_late.sql 67b935eb0d8551f8", // SMA-02 (12-28; money review owed): refused once the shop says it handed the order over; no amount or fee change. Before: SHO-488/489 (12-21): notice words name the order and its link opens it; diffed against the last definition, no refund, amount or fee change. Before: // 11-12 S010 leftover (lh-money-escrow PASS-with-notes): only the shop notice words changed; refund via shop_write_refund unchanged
    },
    statements: {
      "shop_orders 20261018164442_shops_orders_checkout.sql": ["c270fbd5dcbf5fcd"],
      "shop_refunds 20261019071055_shops_refunds_cancels_strikes.sql": ["75ac5d08aa20b56e", "3b8b9ce1c7e3e63c", "a5b2dee5e1716c6e", "e11df43619a2b9ad"],
      // Custom orders 2b: the reason check restated with unpaid_close_tax (its fee policy is the one function's).
      "shop_refunds 20261106221300_shops_custom_balance_edge.sql": ["f816e6c9fcdfc078", "1c8b11ccbbdb5465"],
      // 11-07 option B: the hold trigger (status only, never an amount).
      "shop_refunds 20261107162454_shops_custom_two_charge_payout.sql": ["3bf5c5b4f495a505"],
      // Preorders: the reason check restated with the three preorder reasons (their fee policy is the one function's).
      "shop_refunds 20261108184654_shops_preorders.sql": ["f816e6c9fcdfc078", "6b9b9fc692b9413b"],
      // S035: the setup-fee column, its CHECK (0 on keep_card_fee) and the amount CHECK restated with it.
      // S2-019: the reason check restated with preorder_buyer_cancelled (its fee policy is the one function's).
      "shop_refunds 20261112220952_shops_preorder_buyer_cancel_full_refund.sql": ["f816e6c9fcdfc078", "2f92b9bd67fe141a"],
      "shop_refunds 20261112082518_shops_setup_fee_refund.sql": ["d838aa9dd7062ad9", "06d12bf1c0a366c1", "511ff99ac8b7eaee", "56b26d17a3ee08b8", "8660e79976dde420"],
      // Q2111: the taxed_base_cents column, its bounds CHECK, and the tax-kept CHECK reading it (no fee rule changes).
      "shop_refunds 20261118060158_shops_refund_tax_on_taxed_base.sql": ["501b5e5c58a71e13", "0a1a29b184c61ac1", "adc46e78f951cf08", "531a040e03c210ac", "782a69b4fa29a981"],
      // SHO-307: the gift_refund_cents column and its bounds; the "succeeded" and "settled in full" CHECKs read the card part (no fee rule changes).
      "shop_refunds 20261222200304_sho301_part_refunds.sql": ["e628413f2ff87c85"],
      "shop_refunds 20261221210907_shops_refund_gift_share.sql": ["290da21d995e6126", "9133d3bf1f0a9935", "8e80c13288205e13", "1d7413536377e641", "ab0a6622dbbca0f2", "6c0bcc4d3bf1e08e", "ab0fba5e231ce20e", "a632ddf75b04c056", "9c133b463236edbd"],
    },
    bodies: {
      shop_refund_amounts: [
        "least(p.card_paid, COALESCE(p.card_fee_cents, public.declutter_card_fee_estimate(p.card_paid))),",
        "p.paid, p.reserved) AS fee,",
        "public.shop_refund_fee_policy(p_reason) AS policy",
        "CASE WHEN o.policy = 'keep_card_fee' THEN o.fee ELSE 0 END AS kept",
        "k.total_cents - k.kept - k.tax_kept + k.fee_back",
        "ELSE public.shop_refund_tax_kept_on_base(k.kept, k.tax_cents, k.taxed_base) END AS tax_kept",
      ],
      // The one writer of a Shops refund row reads the amounts from shop_refund_amounts and bills the shop's fee.
      shop_write_refund: [
        "SELECT * INTO a FROM public.shop_refund_amounts(o.id, p_reason);",
        "IF a.fee_policy = 'full_shop_pays_fee' AND a.card_fee_cents > 0 AND o.seller_id IS NOT NULL THEN INSERT INTO public.declutter_seller_fee_debts (seller_id, shop_refund_id, amount_cents, remaining_cents) VALUES (o.seller_id, r.id, a.card_fee_cents, a.card_fee_cents)",
      ],
    },
  },
};

/** Callers of the pass-through wrapper (charge-recurring-visits createRefundOnce), in source order. EXACT. */
const WRAPPER = { file: "supabase/functions/charge-recurring-visits/index.ts", name: "createRefundOnce" };
const WRAPPER_CALLERS: Array<{ kind: Exclude<Kind, "pass-through" | "sql-policy" | "gift-face-value">; why: string }> = [
  { kind: "keeps-fee", why: "stale-visit sweep, series ended or date changed hands" },
  // Owner pop-up 2026-10-14 ~3 PM CT confirmed both full-refund branches below as our own mistakes.
  { kind: "own-mistake", why: "stale-visit sweep, paid and never booked for no party reason (Q415 (e))" },
  { kind: "both", why: "mid-run: fee withheld when the series ended / date changed hands, full when the insert simply failed" },
];

/**
 * The pinned definition of each keeps-fee amount, whitespace-collapsed: the
 * `amount:` expression itself when it is not a bare identifier, else the
 * right-hand side of that identifier's nearest preceding declaration or
 * assignment. EXACT: changing how a refund amount is computed fails here until
 * the new expression is reviewed and pinned. Keyed by REFUND_SITES key, or
 * `createRefundOnce#<n>` for the wrapper's callers.
 */
const AMOUNT_DEFS: Record<string, string[]> = {
  "cancel-escrow-": [
    "refundAmount",
    "refundAmount = cancelSplit.refundCents",
    "cancelSplit = refundToPayerCents({ capturedCents, actualFeeCents: actualOrEstimatedFeeCents(pi, capturedCents), customerFeeCents: serviceFeeCents, setupFeeCents, alreadyRefundedCents, taxCents: await chargeTaxCentsFor(stripe, pi), taxableCents: jobSiteTaxableCents(pi.metadata as Record<string, string> | null), })",
  ],
  "refund-dispute-": [
    "refundAmount",
    "refundAmount = disputeSplit.refundCents",
    "disputeSplit = refundToPayerCents({ capturedCents, actualFeeCents: actualOrEstimatedFeeCents(pi, capturedCents), customerFeeCents: cardCostFeeCents(job), setupFeeCents: setupFeeKeptCents(job), alreadyRefundedCents: disputeOtherRefundedCents, taxCents: disputeTaxCents, taxableCents: jobSiteTaxableCents(pi.metadata as Record<string, string> | null), })",
  ],
  "refund-helpr-fault-": [
    "split.refundCents",
    "split = helprFault && !helprFaultGone ? helprFaultSplit : generalSplit",
    "helprFaultSplit = refundToPayerCents({ capturedCents, actualFeeCents: 0, customerFeeCents: 0, setupFeeCents: setupFeeKeptCents(job), alreadyRefundedCents: generalAlreadyRefundedCents, requestedCents: null, taxCents: generalTaxCents, taxableCents: jobSiteTaxableCents(pi.metadata as Record<string, string> | null), })",
    "generalSplit = refundToPayerCents({ capturedCents, actualFeeCents: actualOrEstimatedFeeCents(pi, capturedCents), customerFeeCents: cardCostFeeCents(job), setupFeeCents: setupFeeKeptCents(job), alreadyRefundedCents: generalAlreadyRefundedCents, requestedCents: isPartial ? requestedCents : null, taxCents: generalTaxCents, taxableCents: jobSiteTaxableCents(pi.metadata as Record<string, string> | null), })",
  ],
  "helpr-fault-dispute-refund-": [
    "helprFaultDisputeRefundCents",
    "helprFaultDisputeRefundCents = helprFaultDisputeSplit.refundCents",
    "helprFaultDisputeSplit = refundToPayerCents({ capturedCents, actualFeeCents: 0, customerFeeCents: 0, setupFeeCents: setupFeeKeptCents(job), alreadyRefundedCents: disputeOtherRefundedCents, taxCents: disputeTaxCents, taxableCents: jobSiteTaxableCents(pi.metadata as Record<string, string> | null), })",
  ],
  "refund-general-": [
    "generalSplit.refundCents",
    "generalSplit = refundToPayerCents({ capturedCents, actualFeeCents: actualOrEstimatedFeeCents(pi, capturedCents), customerFeeCents: cardCostFeeCents(job), setupFeeCents: setupFeeKeptCents(job), alreadyRefundedCents: generalAlreadyRefundedCents, requestedCents: isPartial ? requestedCents : null, taxCents: generalTaxCents, taxableCents: jobSiteTaxableCents(pi.metadata as Record<string, string> | null), })",
  ],
  // Q2298 (owner, 2026-10-21): an agreed PART refund is EXACTLY the amount
  // asked (agreement.amountCents). It still keeps the card fee: the split
  // refuses one above refundableCents (posterBase.ceilingCents, the charge
  // less its kept card fee), so the card fee is never what comes back.
  // Owner 2026-10-21: plus the same share of the rush fee (rushBackCents); the
  // same refundableCents ceiling still refuses anything over it.
  // Helpr Guarantee (owner 2026-10-27): a dispute born of a guarantee request
  // refunds the poster's share of the job PRICE, capped by the same
  // refundableCents ceiling (Math.min), so the card fee still never comes back.
  "poster_share": [
    "refundCents",
    "refundCents = exactAgreed && agreement !== null ? agreement.amountCents + rushBackCents : guaranteePriceOnly ? Math.max(0, Math.min(flatCeilingCents, priceRefundWithTaxCents({ priceCents: Math.round(perHelperBudget * 100 * posterShare), taxCents: flatTaxCents, taxableCents: flatTaxedPriceCents, }))) : Math.max(0, Math.round(refundableCents * posterShare))",
    "rushBackCents = exactAgreed && agreement !== null ? agreedRushRefundCents(rushCents, agreement.amountCents, agreement.budgetCents) : 0",
    "flatCeilingCents = Math.min(refundableCents, refundToPayerCents({ capturedCents, actualFeeCents: actualOrEstimatedFeeCents(pi, capturedCents), customerFeeCents: cardCostFeeCents(job), setupFeeCents: setupFeeKeptCents(job), taxCents: visit.taxCents, taxBaseCents: flatBaseCents, taxableCents: visit.taxableCents, }).ceilingCents)",
    "flatTaxCents = visit.taxCents",
    "flatTaxedPriceCents = visit.taxableCents",
    "refundableCents = posterBase.ceilingCents",
    "rushCents = Math.round(netUrgentFeeDollars(job.urgent_fee) * 100)",
    "posterBase = refundToPayerCents({ capturedCents, actualFeeCents: pi ? actualOrEstimatedFeeCents(pi, capturedCents) : 0, customerFeeCents: pi ? cardCostFeeCents(job) : 0, setupFeeCents: pi ? setupFeeKeptCents(job) : 0, taxCents: chargeTaxCents, taxableCents: pi ? jobSiteTaxableCents(pi.metadata as Record<string, string> | null) : null, })",
  ],
  "crew-dispute-refund-": [
    "refundCents",
    "refundCents = Math.min(cardOwedCents, chargeLeftCents)",
    "cardOwedCents = Math.max(0, owedCents - giftRestoredCents)",
    "chargeLeftCents = a.isPifFunded ? Math.min(capturedCents, Math.max(0, capturedCents + a.giftAppliedCents - a.paidCents - giftRestoredCents - blockFeeCents)) : Math.max(0, a.capturedCents - a.paidCents - blockFeeCents)",
    "owedCents = unfilledCents - flatCardFeeKeptCents + feeReturnCents + taxReturnCents",
    "giftRestoredCents = Math.max(0, Math.round(Number(restore?.restore_cents ?? 0)))",
    "capturedCents = a.capturedCents",
    "blockFeeCents = Math.min(a.blockFeeCents, unpaidBudgetCents)",
    "unfilledCents = unpaidBudgetCents - blockFeeCents + Math.max(0, urgentCents - paidUrgent)",
    // Roadmap F3 (lh-money-escrow review N2, 2026-10-15): a flat-fee crew job
    // has no poster fee line to hold Stripe's fee, so the unfilled share of
    // the card fee is kept out of the refund here.
    "flatCardFeeKeptCents = isFlatFeeJob(job) && a.capturedCents > 0 && budgetCents > 0 ? Math.min(unfilledCents, Math.floor((crewStripeFeeCents * (unpaidBudgetCents - blockFeeCents)) / budgetCents)) : 0",
    "feeReturnCents = crewFeeShareReturnCents({ customerFeeCents: feeCents, actualFeeCents: feeHoldsCardFee ? crewStripeFeeCents : 0, proRataCents: feeProRataCents })",
    // Q2148 (1) (owner 'J3', Builder 151): the tax on the card fee this refund keeps is kept too (taxOnKeptCents
    // inside crewTaxKeptAt); the card fee itself is kept exactly as before.
    "taxReturnCents = taxShareCents - crewTaxKeptCents",
    "unpaidBudgetCents = Math.max(0, budgetCents - paidBudget)",
    "urgentCents = Math.round(Number(job.urgent_fee ?? 0) * 100)",
    "budgetCents = Math.round(Number(job.budget ?? 0) * 100)",
    "crewStripeFeeCents = a.stripeFeeCents ?? stripeProcessingCostCents(a.capturedCents)",
    "taxShareCents = budgetCents > 0 ? Math.floor((taxCents * unpaidBudgetCents) / budgetCents) : 0",
    "crewTaxKeptCents = Math.min(taxShareCents, crewTaxKeptAt(crewStripeFeeCents))",
  ],
  "cancel-refund-": [
    // Boards 66/172 slice 2: through posterCancelSplit, the split the poster's cancel quote shows (its own
    // refundToPayerCents call is pinned in "posterCancelSplit keeps the card fee" below).
    // Review fix of aa8869511 #3: a tax-only card charge gives the split no fee room (capturedCents) and returns
    // its whole tax (siteTaxBackCents); the gift keeps the card fee (cardGiftKeptCents), so the fee stays kept.
    "refundAmount",
    "refundAmount = siteTaxOnCardCents > 0 ? voidSplit.refundCents + siteTaxBackCents - siteTaxOnGiftKeptCents : voidSplit.refundCents > 0 || refundedAtStripe ? voidSplit.refundCents : capturedCents - Math.round(cancellationFee * 100) - blockFeeCents - nonRefundableCents - voidSplit.taxKeptCents",
    // Q2718 (lead 2026-11-04, lh-money-escrow approve): the tax is split off ANY job-site charge whose non-tax part
    // misses the kept fees; the gift keeps the rest (cardGiftKeptCents) and the tax on all kept stays out.
    "siteTaxOnCardCents = piSiteTaxCents > 0 && chargeCapturedCents - piSiteTaxCents < keptOfCard + feeOwedCents + crewBlockFeeCents(blockFeeRows) ? Math.min(chargeCapturedCents, piSiteTaxCents) : 0",
    "voidSplit = capturedSplit.split",
    "siteTaxBackCents = Math.max(0, siteTaxOnCardCents - Math.max(0, chargeRefundedOnCardCents))",
    // Q2728: the tax on all kept is figured whole; only what is still on the card is kept (a shortfall pages).
    "siteTaxOnGiftKeptCents = Math.min(siteTaxBackCents, siteTaxOnAllKeptCents)",
    "capturedCents = chargeCapturedCents - siteTaxOnCardCents",
    "blockFeeCents = crewBlockFeeCents(blockFeeRows)",
    "nonRefundableCents = voidSplit.nonRefundableCents",
    "piSiteTaxCents = String(piTaxMd.tax_calculation_id ?? \"\").startsWith(\"taxcalc_\") && /^\\d+$/.test(String(piTaxMd.job_tax_cents ?? \"\")) ? Number(piTaxMd.job_tax_cents) : 0",
    "chargeCapturedCents = pi.amount_received ?? pi.amount",
    "feeOwedCents = Math.round(cancellationFee * 100)",
    "capturedSplit = posterCancelSplit({ job, sellerFault, platformFault: raceChargedNobodyHired, noShowFullRefund, cancellationFeeCents: Math.round(cancellationFee * 100), blockFeeCents, charge: { state: \"captured\", capturedCents, actualFeeCents: actualOrEstimatedFeeCents(pi, chargeCapturedCents), alreadyRefundedCents: chargeRefundedCents, taxCents: siteTaxOnCardCents > 0 ? 0 : await chargeTaxCentsFor(stripe, pi), taxableCents: jobSiteTaxableCents(pi.metadata as Record<string, string> | null), }, })",
    "chargeRefundedOnCardCents = Number( (pi.latest_charge && typeof pi.latest_charge === \"object\" ? (pi.latest_charge as { amount_refunded?: number }).amount_refunded : 0) ?? 0, )",
    "siteTaxOnAllKeptCents = siteTaxOnCardCents > 0 ? taxOnKeptCents({ keptCents: Math.max(0, capturedCents - Math.max(0, chargeRefundedCents) - voidSplit.refundCents) + cardGiftKeptCents, taxCents: piSiteTaxCents, capturedCents: chargeCapturedCents, taxableCents: jobSiteTaxableCents(pi.metadata as Record<string, string> | null), }) : 0",
    "chargeRefundedCents = siteTaxOnCardCents > 0 ? Math.max(0, chargeRefundedOnCardCents - siteTaxOnCardCents) : chargeRefundedOnCardCents",
    // Re-review of 49a8653d81 (B): the tax on what the gift kept stays out of the tax refund.
    "cardGiftKeptCents = cardGift ? Math.min(cardGift.cents, Math.max(0, nonRefundableCents + feeOwedCents + blockFeeCents - (capturedCents - Math.max(0, chargeRefundedCents)))) : 0",
  ],
  // Q1915: a deleted crew member's withheld share plus the tax the cancel refund kept on it; the card fee stays kept.
  "crew-share-returned-": [
    "shareRefundCents",
    "shareRefundCents = withheldFeeReturnCents({ withheldCents: cents, keptTaxCents, capturedCents, refundedCents: Math.round(Number(charge?.amount_refunded ?? 0)), })",
  ],
  "createRefundOnce#0": [
    "owedCents",
    "owedCents = withholdFee ? lessFeeCents : amountCents",
    // Q2148 (5) (Builder 151): the tax base is sweepTaxBaseCents (the whole charge on a poster-fee series, else labor + tax);
    // the card fee is still kept by refundToPayerCents, only the tax on it changes.
    "lessFeeCents = Number.isFinite(amountCents) ? refundToPayerCents({ capturedCents: amountCents, taxCents: chargeTaxCents(piObj, Number(row.tax_cents ?? 0)), taxBaseCents: sweepTaxBaseCents, actualFeeCents: actualOrEstimatedFeeCents(piObj, amountCents) }).refundCents : Number.NaN",
    "amountCents = Number(row.amount_cents)",
  ],
  "createRefundOnce#2": [
    "split.refundCents",
    "split = await refundLessStripeFeeCents(stripe, intent, capturedCents, taxCents, budgetCents + (posterFeeSeries ? feeCents : 0) + taxCents)",
  ],
};

const norm = (t: string) => t.replace(/\s+/g, " ").trim();

/** The nearest preceding declaration or assignment of `id` before `at`: its right-hand side and position. */
function declOf(code: string, id: string, at: number): { text: string; at: number } | null {
  const decl = new RegExp(`(?:\\b(?:const|let)\\s+${id}\\b[^=]*=|(?<![.\\w$])${id}\\s*=(?!=))`, "g");
  let best = -1;
  for (const d of code.slice(0, at).matchAll(decl)) best = d.index ?? best;
  if (best < 0) return null;
  const start = code.indexOf("=", best) + 1;
  let end = code.indexOf(";", start);
  if (end < 0 || end > at) end = at;
  return { text: code.slice(start, end), at: best };
}

/**
 * The definition AMOUNT_DEFS pins for an amount expression at `at`: the
 * expression, then (breadth first, up to three hops) the right-hand side of
 * the nearest declaration of every money identifier it uses (named *Cents,
 * *Split, *Base or split), up to five hops. A right-hand side
 * that calls a shared refund helper is pinned whole (its arguments included)
 * and not followed further. One hop was not enough: `refundableCents` behind
 * the dispute split's `Math.round(refundableCents * posterShare)` could be
 * re-defined unseen (lh-silent-failure re-review of 9a52981da).
 */
function amountDefinition(code: string, expr: string, at: number): string[] {
  const parts: string[] = [norm(expr)];
  const seen = new Set<string>();
  let frontier: Array<{ text: string; at: number }> = [{ text: expr, at }];
  for (let depth = 0; depth < 5 && frontier.length > 0; depth++) {
    const next: Array<{ text: string; at: number }> = [];
    for (const f of frontier) {
      if (depth > 0 && HELPERS.some((h) => f.text.includes(h))) continue;
      for (const m of f.text.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)/g)) {
        const id = m[1];
        if (KEYWORDS.has(id) || seen.has(id)) continue;
        // An object key (`{ capturedCents: ...`) is not a use.
        const idx = m.index ?? 0;
        if (/^\s*:(?!:)/.test(f.text.slice(idx + id.length)) && /[{,]\s*$/.test(f.text.slice(0, idx))) continue;
        // Past the amount itself, only money amounts are followed: in these
        // functions every one is named *Cents (or is a refundToPayerCents
        // result, *Split / *Base / split). Flags and Stripe objects are left
        // to the edge tests.
        if (depth > 0 && !/(?:Cents|Split|Base)$|^split$/.test(id)) continue;
        seen.add(id);
        const def = declOf(code, id, f.at);
        if (!def) continue;
        parts.push(`${id} = ${norm(def.text)}`);
        next.push(def);
      }
    }
    frontier = next;
  }
  return parts;
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

/** The text of a call from its opening paren to the matching close. */
function callText(code: string, openIdx: number): string {
  let depth = 0;
  for (let i = openIdx; i < code.length; i++) {
    if (code[i] === "(") depth++;
    else if (code[i] === ")") {
      depth--;
      if (depth === 0) return code.slice(openIdx, i + 1);
    }
  }
  return code.slice(openIdx);
}

const KEYWORDS = new Set(["const", "let", "await", "Math", "Number", "String", "true", "false", "null", "undefined", "typeof", "new", "async", "return"]);

/**
 * Does the value of `expr` (an expression at `at`) come from a shared refund
 * helper? Follows each root identifier to its nearest preceding declaration or
 * assignment, breadth first, a few hops deep.
 */
function tracesToHelper(code: string, expr: string, at: number): boolean {
  const seen = new Set<string>();
  let frontier: Array<{ text: string; at: number }> = [{ text: expr, at }];
  for (let depth = 0; depth < 7 && frontier.length > 0; depth++) {
    const next: Array<{ text: string; at: number }> = [];
    for (const f of frontier) {
      if (HELPERS.some((h) => f.text.includes(h))) return true;
      for (const m of f.text.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)/g)) {
        const id = m[1];
        if (KEYWORDS.has(id) || seen.has(id)) continue;
        seen.add(id);
        const decl = new RegExp(`(?:\\b(?:const|let)\\s+${id}\\b[^=]*=|(?<![.\\w$])${id}(?:\\.amount)?\\s*=(?!=))`, "g");
        let best = -1;
        for (const d of code.slice(0, f.at).matchAll(decl)) best = d.index ?? best;
        if (best < 0) continue;
        const start = code.indexOf("=", best) + 1;
        let end = code.indexOf(";", start);
        if (end < 0 || end > f.at) end = f.at;
        next.push({ text: code.slice(start, end), at: best });
      }
    }
    frontier = next;
  }
  return false;
}

function amountExpr(call: string): string | null {
  const m = call.match(/\bamount:\s*([^,}\n]+)/);
  return m ? m[1].trim() : null;
}

function hasOwnMistakeComment(raw: string, at: number): boolean {
  const before = raw.slice(0, at).split("\n").slice(-9).join("\n");
  return before.includes(OWN_MISTAKE_MARK);
}

interface Found { file: string; at: number; call: string }

function refundSites(): Found[] {
  const found: Found[] = [];
  for (const abs of walk(FN)) {
    const code = blankComments(readFileSync(abs, "utf8"));
    for (const m of code.matchAll(/\bstripe\.refunds\.create\(/g)) {
      const open = (m.index ?? 0) + m[0].length - 1;
      found.push({ file: relative(ROOT, abs), at: m.index ?? 0, call: "refunds.create" + callText(code, open) });
    }
  }
  return found;
}

const sha16 = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 16);

/** See SqlPolicy.functions. name -> "file sha16", plus the text for a readable failure. */
function refundMoneyFunctions(p: SqlPolicy): Map<string, { pin: string; text: string }> {
  const triggerFns = new Set<string>();
  for (const file of migFiles()) {
    const code = migCode(file);
    const trig = new RegExp(String.raw`\bcreate\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\b[^;]*?\bon\s+(?:only\s+)?(?:public\.)?"?${p.triggerTable}"?\s[^;]*?\bexecute\s+(?:function|procedure)\s+(?:public\.)?"?(\w+)"?`, "gi");
    for (const m of code.matchAll(trig)) triggerFns.add(m[1].toLowerCase());
  }
  const out = new Map<string, { pin: string; text: string }>();
  for (const [name, def] of effDefs()) {
    const text = norm(blankSqlComments(def.stmt));
    if (triggerFns.has(name) || p.touches(text)) out.set(name, { pin: `${def.file} ${sha16(text)}`, text });
  }
  return out;
}

const tableStmt = (table: string) => new RegExp(String.raw`\b(?:insert\s+into|update|delete\s+from|merge\s+into|alter\s+table(?:\s+if\s+exists)?|truncate(?:\s+table)?|drop\s+table(?:\s+if\s+exists)?|create\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\b[^;]*?\bon|create\s+policy\b[^;]*?\bon|alter\s+policy\b[^;]*?\bon|create\s+(?:or\s+replace\s+)?rule\b[^;]*?\bon|create\s+table(?:\s+if\s+not\s+exists)?)\s+(?:only\s+)?(?:public\.)?"?${table}"?(?![\w])`, "gi");

/**
 * See SqlPolicy.statements: "<table> <migration>" -> each statement, in order. The pinned tables are every one on
 * the refund table, and those on its order table that name card_fee_cents (the fee every keep_card_fee refund keeps
 * is read from there).
 */
function refundTableStatements(pinnedTables: SqlPolicy["pinnedTables"]): Record<string, Array<{ pin: string; text: string }>> {
  const out: Record<string, Array<{ pin: string; text: string }>> = {};
  for (const file of migFiles()) {
    const sql = migRaw(file);
    const code = migCode(file);
    let bodiesMemo: number[][] | null = null;
    const bodiesOf = () => (bodiesMemo ??= parseDefs(sql).map((d) => [d.index, d.index + d.stmt.length]));
    for (const { table, only } of pinnedTables) {
      for (const m of code.matchAll(tableStmt(table))) {
        const bodies = bodiesOf();
        const at = m.index ?? 0;
        if (bodies.some(([a, b]) => at >= a && at < b)) continue;
        const end = code.indexOf(";", at);
        const text = norm(code.slice(at, end < 0 ? code.length : end));
        if (only && !only.test(text)) continue;
        (out[`${table} ${file}`] ??= []).push({ pin: sha16(text), text });
      }
    }
  }
  return out;
}

/** The balanced `( ... )` starting at `open`, without the outer parens. */
function parenBody(code: string, open: number): string {
  return callText(code, open).slice(1, -1);
}

/**
 * The NEWEST definition of a named CHECK constraint across every migration, in
 * order (comments blanked; `ADD CONSTRAINT name CHECK (...)` or an inline
 * `CONSTRAINT name CHECK (...)`, the name quoted or not); a later
 * `DROP CONSTRAINT name` or `RENAME CONSTRAINT name` with no re-add leaves null.
 */
const newestConstraintMemo = new Map<string, { file: string; text: string } | null>();
function newestConstraint(name: string): { file: string; text: string } | null {
  if (!newestConstraintMemo.has(name)) newestConstraintMemo.set(name, newestConstraintUncached(name));
  return newestConstraintMemo.get(name) ?? null;
}
function newestConstraintUncached(name: string): { file: string; text: string } | null {
  let out: { file: string; text: string } | null = null;
  for (const file of migFiles()) {
    const code = migCode(file);
    const events: Array<{ at: number; text: string | null }> = [];
    for (const m of code.matchAll(new RegExp(`\\bconstraint\\s+"?${name}"?\\s+check\\s*\\(`, "gi"))) {
      events.push({ at: m.index ?? 0, text: norm(parenBody(code, (m.index ?? 0) + m[0].length - 1)) });
    }
    // A drop, or a rename away (quoted or not), leaves no constraint of that name.
    for (const m of code.matchAll(new RegExp(`\\b(?:drop\\s+constraint\\s+(?:if\\s+exists\\s+)?|rename\\s+constraint\\s+)"?${name}"?(?![\\w])`, "gi"))) {
      events.push({ at: m.index ?? 0, text: null });
    }
    for (const e of events.sort((a, b) => a.at - b.at)) out = e.text === null ? null : { file, text: e.text };
  }
  return out;
}

/**
 * `<subject> -> value` arms of a `CASE WHEN subject IN (...) THEN '..' ... ELSE '..' END`.
 * Anything else inside the CASE (a LIKE, a nested CASE, a second subject) is unreadable: null.
 */
function readCase(caseText: string, subject: string): { arms: Array<{ values: string[]; result: string }>; otherwise: string } | null {
  const body = caseText.replace(/^\s*CASE\b/i, "").replace(/\bEND\s*$/i, "");
  const arms: Array<{ values: string[]; result: string }> = [];
  const arm = new RegExp(`\\bWHEN\\s+${subject}\\s+(?:IN\\s*\\(([^()]*)\\)|=\\s*'(\\w+)')\\s+THEN\\s+'(\\w+)'`, "gi");
  let rest = body;
  for (const m of body.matchAll(arm)) {
    const values = m[1] !== undefined ? [...m[1].matchAll(/'(\w+)'/g)].map((v) => v[1]) : [m[2]];
    arms.push({ values, result: m[3] });
    rest = rest.replace(m[0], "");
  }
  const els = rest.match(/^\s*ELSE\s+'(\w+)'\s*$/i);
  if (els) return { arms, otherwise: els[1] };
  // No ELSE: an unlisted reason gets NULL, which a NOT NULL fee_policy refuses (nothing is decided for it).
  return arms.length > 0 && /^\s*$/.test(rest) ? { arms, otherwise: "NULL (refused)" } : null;
}

/** reason -> policy for every reason, as a CASE decides it. */
function evalCase(c: NonNullable<ReturnType<typeof readCase>>, reasons: string[]): Record<string, string> {
  return Object.fromEntries(reasons.map((r) => [r, c.arms.find((a) => a.values.includes(r))?.result ?? c.otherwise]));
}

/** Problems with the SQL that decides a sql-policy site's amount. */
function checkSqlPolicy(name: keyof typeof SQL_POLICIES): string[] {
  const p = SQL_POLICIES[name];
  const problems: string[] = [];
  const def = effDefs().get(name);
  if (!def) return [`${name}: no migration defines it`];
  if (def.file !== (p.functionMigration ?? p.migration)) {
    problems.push(`${name} is now defined by ${def.file}, not the pinned ${p.functionMigration ?? p.migration}: review that every reason still keeps the fee except our own mistakes, then pin it`);
  }
  const defs = effDefs();
  for (const [fn, frags] of Object.entries(p.bodies)) {
    const fnDef = defs.get(fn);
    const fnBody = fnDef ? norm(blankSqlComments(fnDef.stmt)) : "";
    if (!fnDef) problems.push(`${fn}: no migration defines it`);
    for (const frag of frags) if (fnDef && !fnBody.includes(frag)) problems.push(`${fn}: the body no longer contains "${frag}"`);
  }

  const pinned = Object.keys(p.reasons).sort();
  // The reasons a refund row may carry (the table CHECK): exactly the classified ones.
  const reasonCheck = newestConstraint(p.reasonCheck);
  if (!reasonCheck) problems.push(`${p.reasonCheck}: no migration leaves it in place`);
  else {
    if (reasonCheck.file !== p.migration) problems.push(`${p.reasonCheck} is now defined by ${reasonCheck.file}, not ${p.migration}`);
    const listed = [...reasonCheck.text.matchAll(/'(\w+)'/g)].map((m) => m[1]).sort();
    if (JSON.stringify(listed) !== JSON.stringify(pinned)) {
      problems.push(`${p.reasonCheck} allows ${JSON.stringify(listed)}, classified ${JSON.stringify(pinned)}: classify each new reason in SQL_POLICIES (does it keep the card fee?)`);
    }
  }
  // reason -> policy, from every place it is decided (a table CHECK, a function), each exactly the pinned map.
  for (const src of p.policySources) {
    let text: string | undefined;
    let file: string | undefined;
    if (src.kind === "constraint") {
      const c = newestConstraint(src.name);
      text = c?.text.match(src.pattern)?.[1];
      file = c?.file;
    } else {
      const d = defs.get(src.name);
      text = d ? norm(blankSqlComments(d.stmt)).match(src.pattern)?.[1] : undefined;
      file = d?.file;
    }
    const want = src.migration ?? (src.kind === "function" ? (p.functionMigration ?? p.migration) : p.migration);
    if (file !== want) problems.push(`${src.where} is now defined by ${file ?? "nothing"}, not ${want}`);
    const c = text ? readCase(text, src.subject) : null;
    if (!c) {
      problems.push(`${src.where}: the reason -> fee policy CASE cannot be read (${text ?? "missing"})`);
      continue;
    }
    const got = evalCase(c, [...new Set([...pinned, ...c.arms.flatMap((a) => a.values)])].sort());
    if (JSON.stringify(got) !== JSON.stringify(Object.fromEntries(pinned.map((r) => [r, p.reasons[r]])))) {
      problems.push(`${src.where} maps ${JSON.stringify(got)}, pinned ${JSON.stringify(p.reasons)}: a reason that is not our own mistake must keep the fee`);
    }
  }
  // Only our own mistakes refund the fee at our cost.
  const absorbs = pinned.filter((r) => p.reasons[r] === "full_platform_absorbs");
  if (JSON.stringify(absorbs) !== JSON.stringify([...p.ownMistakes].sort())) {
    problems.push(`full_platform_absorbs is used for ${JSON.stringify(absorbs)}, our own mistakes are ${JSON.stringify(p.ownMistakes)}`);
  }
  for (const c of p.constraints) {
    const got = newestConstraint(c.name);
    if (!got || got.file !== c.file || got.text !== c.text) {
      problems.push(`${c.name}: newest is ${JSON.stringify(got)}, pinned ${JSON.stringify({ file: c.file, text: c.text })}: review that it keeps the fee, then pin it`);
    }
  }
  // Every function that decides, feeds or can change the amount, and every statement on the table: exactly pinned.
  const fns = refundMoneyFunctions(p);
  const gotFns = Object.fromEntries([...fns].map(([n, f]) => [n, f.pin]).sort());
  for (const n of new Set([...Object.keys(gotFns), ...Object.keys(p.functions)])) {
    if (gotFns[n] !== p.functions[n]) {
      problems.push(`[${name}] ${n}: is ${JSON.stringify(gotFns[n] ?? "gone")}, pinned ${JSON.stringify(p.functions[n] ?? "not classified")}: review that every refund it can record keeps the fee except our own mistakes, then pin it. Its definition: ${fns.get(n)?.text.slice(0, 3000) ?? "-"}`);
    }
  }
  const stmts = refundTableStatements(p.pinnedTables);
  for (const f of new Set([...Object.keys(stmts), ...Object.keys(p.statements)])) {
    const got = (stmts[f] ?? []).map((x) => x.pin);
    if (JSON.stringify(got) !== JSON.stringify(p.statements[f] ?? [])) {
      problems.push(`[${name}] ${f}: pinned statements are ${JSON.stringify(got)}, pinned ${JSON.stringify(p.statements[f] ?? [])}: review each (does it let a refund return the fee?), then pin. They read: ${JSON.stringify((stmts[f] ?? []).map((x) => x.text.slice(0, 400)))}`);
    }
  }
  // The proofs exist and name every reason and policy.
  const proofText = p.proofs.map((f) => {
    try {
      return blankComments(readFileSync(join(ROOT, f), "utf8"));
    } catch {
      problems.push(`${f}: the PGlite proof is missing`);
      return "";
    }
  }).join("\n");
  for (const w of [...pinned, ...new Set(Object.values(p.reasons))]) {
    if (!new RegExp(`\\b${w}\\b`).test(proofText)) problems.push(`no PGlite proof (${p.proofs.join(", ")}) exercises ${w}`);
  }
  return problems;
}

function walkCode(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "node_modules" || name === "test" || name === "__tests__") continue;
      out.push(...walkCode(p));
    } else if (/\.(?:tsx?|mjs|js)$/.test(name) && !/\.(?:test|spec)\.[a-z]+$/.test(name)) out.push(p);
  }
  return out;
}

/** See TS_MONEY_TOUCHES. */
function tsMoneyTouches(): string[] {
  const out: string[] = [];
  for (const abs of [...walkCode(FN), ...walkCode(join(ROOT, "src"))].sort()) {
    const file = relative(ROOT, abs);
    if (file === "src/integrations/supabase/types.ts") continue;
    const code = blankComments(readFileSync(abs, "utf8"));
    const hits: Array<{ at: number; text: string }> = [];
    for (const m of code.matchAll(/\.from\(\s*["'`]declutter_(?:refunds|orders)["'`]\s*\)/g)) {
      const at = m.index ?? 0;
      const end = code.indexOf(";", at);
      hits.push({ at, text: norm(code.slice(at, end < 0 ? code.length : end)) });
    }
    for (const m of code.matchAll(/\b(?:p_)?card_fee_cents\b/g)) {
      const at = m.index ?? 0;
      const start = code.lastIndexOf("\n", at) + 1;
      const end = code.indexOf("\n", at);
      hits.push({ at, text: norm(code.slice(start, end < 0 ? code.length : end)) });
    }
    out.push(...hits.sort((a, b) => a.at - b.at).map((h) => `${file}: ${h.text}`));
  }
  return out;
}

/** Is `row` (or one of its fields) assigned, redeclared or destructured in `between`? */
function rowTouched(between: string, rowName: string): boolean {
  const row = rowName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![.\\w$])${row}(?:\\.\\w+|\\[[^\\]]*\\])?\\s*(?:[-+*/]|\\?\\?|\\|\\||&&)?=(?![=>])|\\b(?:const|let|var)\\s+${row}\\b|[{,]\\s*${row}\\s*[,}=]|Object\\.assign\\(\\s*${row}\\b`).test(between);
}

/** A sql-policy site sends the row's refund_cents, read through the named RPC. */
/**
 * A gift card refund keeps the handling fee: it sends exactly the claimed row's amount_cents, which the claim sets to the
 * card's own amount (its face value left), while the buyer was charged that amount PLUS the fee.
 */
// @mutate supabase/functions/_shared/departedGiftRefunds.ts |         amount: row.amount_cents, |         amount: row.amount_cents + 100,
function checkGiftFaceValue(file: string, argExpr: string | null): string[] {
  const problems: string[] = [];
  if (argExpr !== "row.amount_cents") problems.push(`${file}: must send exactly row.amount_cents (sends ${argExpr ?? "no amount: a full refund"})`);
  const code = norm(blankComments(readFileSync(join(ROOT, file), "utf8")));
  if (!code.includes('await db.rpc("claim_departed_gift_refunds", { p_limit: 20 });')) problems.push(`${file}: does not read its rows from claim_departed_gift_refunds`);
  if (/amount_cents\s*(=[^=]|\+=|-=)/.test(code)) problems.push(`${file}: writes amount_cents: review it`);
  const claim = norm(blankSqlComments(effDefs().get("claim_departed_gift_refunds")?.stmt ?? ""));
  if (!claim.includes("d.amount_cents := round(v_gift.amount * 100)::int;")) problems.push("claim_departed_gift_refunds: the amount is no longer the card's own");
  const buy = norm(blankComments(readFileSync(join(ROOT, "supabase/functions/create-gift-card-checkout/index.ts"), "utf8")));
  if (!buy.includes("const chargeCents = amountCents + feeCents;")) problems.push("create-gift-card-checkout: the fee is no longer charged on top of the card's amount");
  return problems;
}

function checkSqlSite(file: string, call: string, argExpr: string | null, sql: SqlSite | undefined): string[] {
  if (!sql) return [`${file}: a sql-policy entry must name the SQL that decides it (sql: { decidedBy, rpc, reader })`];
  const problems: string[] = [];
  if (argExpr !== sql.amount || !/\.refund_cents$/.test(sql.amount)) {
    problems.push(`${file}: ${call.slice(0, 80)} must send exactly ${sql.amount}, the refund row's refund_cents (sends ${argExpr ?? "no amount: a full refund"})`);
  }
  // One amount, and nothing spread in that could carry another (review note 2).
  if ((call.match(/\bamount\s*:/g) ?? []).length !== 1 || call.includes("...")) {
    problems.push(`${file}: ${call.slice(0, 80)} must carry exactly one \`amount:\` and no spread`);
  }
  const code = blankComments(readFileSync(join(ROOT, file), "utf8"));
  // A shared sender takes its row as a parameter; each feeder reads it (checked below).
  if (!sql.feeders && !code.includes(`.rpc("${sql.rpc}"`)) problems.push(`${file}: does not read its refund row through ${sql.rpc}`);
  // The chain from the RPC to the call, in order; the row is not reassigned after it is declared.
  const flat = norm(code);
  let pos = 0;
  for (const frag of sql.chain) {
    const at = flat.indexOf(frag, pos);
    if (at < 0) {
      problems.push(`${file}: the refund row's source chain no longer reads "${frag}" (after the previous link): review where the amount and card fee come from, then pin it`);
      return problems;
    }
    pos = at + frag.length;
  }
  const callAt = flat.indexOf(norm(call), pos);
  if (callAt < 0) problems.push(`${file}: the refund call does not follow its pinned source chain`);
  else {
    if (rowTouched(flat.slice(pos, callAt), sql.row)) {
      problems.push(`${file}: ${sql.row} is reassigned or shadowed between its pinned declaration and the refund call`);
    }
  }
  const mentions = code.split("\n").filter((l) => /\brefund_cents\b/.test(l)).map(norm);
  if (JSON.stringify(mentions) !== JSON.stringify(sql.mentions)) {
    problems.push(`${file}: the lines naming refund_cents are ${JSON.stringify(mentions, null, 2)}, pinned ${JSON.stringify(sql.mentions, null, 2)}: a write to the row's refund_cents (on any alias) must be reviewed, then pinned`);
  }
  for (const [fn, n] of Object.entries(sql.calls ?? {})) {
    const count = [...code.matchAll(new RegExp(`(?<!function\\s)\\b${fn}\\(`, "g"))].length;
    if (count !== n) problems.push(`${file}: ${fn} is called ${count} times, pinned ${n}: a second caller could hand it another row`);
  }
  const defs = effDefs();
  const table = sql.table ?? "declutter_refunds";
  const readsRow = (fn: string, t: string = table) => {
    const d = defs.get(fn);
    const b = d ? norm(blankSqlComments(d.stmt)) : "";
    return /\br\.refund_cents\b/.test(b) && new RegExp(`FROM public\\.${t} r\\b`).test(b);
  };
  if (!readsRow(sql.reader)) problems.push(`${sql.reader}: does not return refund_cents straight off the ${table} row`);
  // A shared sender's callers: each reads the row through its RPC (straight off the table) and hands it on unchanged.
  for (const f of sql.feeders ?? []) {
    const fcode = blankComments(readFileSync(join(ROOT, f.file), "utf8"));
    const fflat = norm(fcode);
    if (!fcode.includes(`.rpc("${f.rpc}"`)) problems.push(`${f.file}: does not read the refund row through ${f.rpc}`);
    if (!readsRow(f.rpc, f.table ?? table)) problems.push(`${f.rpc}: does not return refund_cents straight off the ${f.table ?? table} row`);
    let fpos = 0;
    let lost = false;
    for (const frag of f.chain) {
      const at = fflat.indexOf(frag, fpos);
      if (at < 0) {
        problems.push(`${f.file}: the refund row's source chain no longer reads "${frag}" (after the previous link): review where the row comes from, then pin it`);
        lost = true;
        break;
      }
      fpos = at + frag.length;
    }
    if (!lost) {
      const at = fflat.indexOf(norm(f.call), fpos);
      if (at < 0) problems.push(`${f.file}: ${f.call} does not follow its pinned source chain`);
      else if (rowTouched(fflat.slice(fpos, at), f.row)) problems.push(`${f.file}: ${f.row} is reassigned or shadowed between its pinned declaration and ${f.call}`);
    }
    for (const [fn, n] of Object.entries(f.calls)) {
      const count = [...fcode.matchAll(new RegExp(`(?<!function\\s)\\b${fn}\\(`, "g"))].length;
      if (count !== n) problems.push(`${f.file}: ${fn} is called ${count} times, pinned ${n}: a second caller could hand it another row`);
    }
  }
  if (sql.rpc !== sql.reader) {
    const rpcBody = norm(blankSqlComments(defs.get(sql.rpc)?.stmt ?? ""));
    if (!rpcBody.includes(`${sql.reader}(`) || /'refund_cents'/.test(rpcBody)) {
      problems.push(`${sql.rpc}: its refund answer is not built by ${sql.reader} alone`);
    }
  }
  return problems;
}

function check(file: string, at: number, call: string, kind: Exclude<Kind, "pass-through" | "sql-policy" | "gift-face-value">, argExpr: string | null, defKey: string): string[] {
  const raw = readFileSync(join(ROOT, file), "utf8");
  const code = blankComments(raw);
  const problems: string[] = [];
  if (kind === "helpr-fault") {
    // The ruling (ruleHelprFaultFirst, which calls admin_rule_helpr_fault as
    // the admin) BEFORE the refund in the same action, the bill
    // (billHelprFaultCardFee -> bill_helpr_fault_card_fee) AFTER it, before
    // the next action starts; and the two shared helpers really call the RPCs.
    const actionStart = code.lastIndexOf('if (action === "', at);
    const nextAction = code.indexOf('if (action === "', at);
    const ruled = code.lastIndexOf("await ruleHelprFaultFirst(", at);
    const billed = code.indexOf("await billHelprFaultCardFee(", at);
    if (ruled < 0 || ruled < actionStart) problems.push(`${file}: ${call.slice(0, 60)} refunds a Helpr fault with no admin_rule_helpr_fault ruling (ruleHelprFaultFirst) before it`);
    if (billed < 0 || (nextAction > 0 && billed > nextAction)) problems.push(`${file}: ${call.slice(0, 60)} refunds a Helpr fault but never bills the Helpr (billHelprFaultCardFee) after it`);
    const fnBody = (name: string) => {
      const i = code.indexOf(`async function ${name}(`);
      return i < 0 ? "" : code.slice(i, code.indexOf("\n}\n", i));
    };
    if (!/await asAdmin\.rpc\("admin_rule_helpr_fault"/.test(fnBody("ruleHelprFaultFirst"))) problems.push(`${file}: ruleHelprFaultFirst does not call admin_rule_helpr_fault as the admin`);
    if (!/await supabaseAdmin\.rpc\("bill_helpr_fault_card_fee"/.test(fnBody("billHelprFaultCardFee"))) problems.push(`${file}: billHelprFaultCardFee does not call bill_helpr_fault_card_fee`);
  }
  if (kind === "keeps-fee" || kind === "both" || kind === "helpr-fault") {
    if (!argExpr) problems.push(`${file}: ${call.slice(0, 80)} sends no amount (a full refund) but must keep the card fee`);
    else {
      if (!tracesToHelper(code, argExpr, at)) {
        problems.push(`${file}: the amount "${argExpr}" of ${call.slice(0, 60)} does not come from _shared/refundAmount.ts`);
      }
      const def = amountDefinition(code, argExpr, at);
      if (JSON.stringify(AMOUNT_DEFS[defKey]) !== JSON.stringify(def)) {
        problems.push(`${file}: the amount of ${defKey} is defined as ${JSON.stringify(def, null, 2)}, pinned as ${JSON.stringify(AMOUNT_DEFS[defKey], null, 2)}: review that it keeps the card fee, then pin it`);
      }
    }
    if (!/from\s+["'](?:\.\.\/)+_shared\/refundAmount\.ts["']/.test(code)) problems.push(`${file}: does not import _shared/refundAmount.ts`);
  }
  if (kind === "own-mistake" || kind === "both") {
    if (!hasOwnMistakeComment(raw, at)) problems.push(`${file}: ${call.slice(0, 60)} is a full refund without the "${OWN_MISTAKE_MARK}" comment`);
  }
  return problems;
}

describe("every refund keeps the card fee, except our own mistakes (owner, 2026-10-14)", () => {
  const sites = refundSites();

  it("the inventory is read from source and every site is classified, both ways", () => {
    expect(sites.length).toBeGreaterThan(8);
    const unmatched = sites.filter((s) => REFUND_SITES.filter((e) => e.file === s.file && s.call.includes(e.key)).length !== 1);
    expect(unmatched.map((s) => `${s.file}: ${s.call.slice(0, 100)}`), "classify each new refund site in REFUND_SITES").toEqual([]);
    const stale = REFUND_SITES.filter((e) => sites.filter((s) => s.file === e.file && s.call.includes(e.key)).length !== 1);
    expect(stale.map((e) => `${e.file} ${e.key}`), "stale REFUND_SITES entry: remove it").toEqual([]);
    // 5 since slice 5: the Helpr delivery fee given back on its own (owner row 40).
    // 8 since Q2399 (2026-10-25): a held card captured for a job that closed with nobody hired (_shared/cardHold.ts).
    // 9 since CMP-4 (2026-11-01): an instant booking charged whose hire was then refused (_shared/cardHold.ts).
    // 10 since Shops custom orders 2b (2026-11-06): the rest of a deposit order paid when it was no longer owed.
    expect(REFUND_SITES.filter((e) => e.kind === "own-mistake").length).toBe(10);
  });

  // Boards 66/172 slice 2: posterCancelSplit (the sweep's refund and the poster's quote) is a HELPER above only
  // because its captured split IS refundToPayerCents, keeping the card fee and the poster's kept fee.
  // @mutate supabase/functions/_shared/posterCancelSplit.ts |     customerFeeCents: fullSeriesRefund \|\| noCardFee ? 0 : serviceFeeCents, |     customerFeeCents: 0,
  it("posterCancelSplit keeps the card fee through refundToPayerCents", () => {
    const src = blankComments(readFileSync(join(FN, "_shared/posterCancelSplit.ts"), "utf8")).replace(/\s+/g, " ");
    expect(src).toMatch(/from "\.\/refundAmount\.ts"/);
    expect(src).toContain("const split = refundToPayerCents({ capturedCents: c.capturedCents, actualFeeCents: noCardFee ? 0 : c.actualFeeCents, customerFeeCents: fullSeriesRefund || noCardFee ? 0 : serviceFeeCents, setupFeeCents: i.noShowFullRefund === true ? 0 : setupFeeKeptCents(i.job), otherKeptCents: feesCents, alreadyRefundedCents: c.alreadyRefundedCents, taxCents: c.taxCents, taxableCents: c.taxableCents, });");
    expect(src).toContain("const serviceFeeCents = posterCancelKeptFeeCents(i.job);");
    expect(src).toContain("backCents: split.refundCents,");
  });

  it("each refund either keeps the card fee through the shared helper or is a named own-mistake full refund", () => {
    const problems: string[] = [];
    for (const s of sites) {
      const entry = REFUND_SITES.find((e) => e.file === s.file && s.call.includes(e.key));
      if (!entry || entry.kind === "pass-through") continue;
      if (entry.kind === "sql-policy") {
        problems.push(...checkSqlSite(s.file, s.call, amountExpr(s.call), entry.sql));
        continue;
      }
      if (entry.kind === "gift-face-value") {
        problems.push(...checkGiftFaceValue(s.file, amountExpr(s.call)));
        continue;
      }
      problems.push(...check(s.file, s.at, s.call, entry.kind, amountExpr(s.call), entry.key));
    }
    expect(problems).toEqual([]);
  });

  it("an amount decided in SQL keeps the fee for every reason but our own mistakes, read from the newest migration", () => {
    const named = [...new Set(REFUND_SITES.filter((e) => e.kind === "sql-policy").map((e) => e.sql?.decidedBy))];
    expect(named.length).toBeGreaterThan(0);
    expect(named.sort()).toEqual(Object.keys(SQL_POLICIES).sort());
    expect(Object.keys(SQL_POLICIES.declutter_record_refund.reasons).length).toBeGreaterThan(10);
    const problems = (Object.keys(SQL_POLICIES) as Array<keyof typeof SQL_POLICIES>).flatMap((n) => checkSqlPolicy(n));
    expect(problems).toEqual([]);
  }, 60_000); // it replays every SQL refund policy from the newest migrations: ~10s alone locally, 31s on a loaded CI shard after Shops M3 added its refund sites (PR #3425 shard 4); 18.1 s -> 1.1 s locally once Q2704 read and replayed each migration once

  it("app and edge code touch the Declutter money tables and the card fee only where pinned", () => {
    const got = tsMoneyTouches();
    expect(got.length).toBeGreaterThan(3);
    expect(got, "review each new write (could it let a Declutter refund return the fee?), then pin it in TS_MONEY_TOUCHES").toEqual(TS_MONEY_TOUCHES);
  });

  it("the CASE reader reads only plain arms, and a new reason falls to the ELSE", () => {
    const c = readCase("CASE WHEN reason IN ('a', 'b') THEN 'keep' WHEN reason = 'c' THEN 'seller' ELSE 'full' END", "reason");
    expect(c && evalCase(c, ["a", "b", "c", "d"])).toEqual({ a: "keep", b: "keep", c: "seller", d: "full" });
    expect(readCase("CASE WHEN reason LIKE 'a%' THEN 'keep' ELSE 'full' END", "reason")).toBeNull();
  });

  it("AMOUNT_DEFS pins exactly the keeps-fee sites, no more", () => {
    const keys = [
      ...REFUND_SITES.filter((e) => e.kind === "keeps-fee" || e.kind === "both" || e.kind === "helpr-fault").map((e) => e.key),
      ...WRAPPER_CALLERS.map((c, i) => (c.kind === "keeps-fee" || c.kind === "both" ? `${WRAPPER.name}#${i}` : null)).filter(Boolean),
    ];
    expect(keys.length).toBeGreaterThan(5);
    expect(Object.keys(AMOUNT_DEFS).sort()).toEqual([...keys].sort());
  });

  it("the pass-through wrapper's callers are each classified and checked", () => {
    const raw = readFileSync(join(ROOT, WRAPPER.file), "utf8");
    const code = blankComments(raw);
    const calls = [...code.matchAll(new RegExp(`(?<!function\\s)\\b${WRAPPER.name}\\(`, "g"))];
    expect(calls.length, "classify each createRefundOnce caller in WRAPPER_CALLERS").toBe(WRAPPER_CALLERS.length);
    const problems: string[] = [];
    calls.forEach((m, i) => {
      const at = m.index ?? 0;
      const call = callText(code, at + m[0].length - 1);
      const params = call.match(/^\(\s*stripe\s*,\s*([A-Za-z_$][\w$]*)/)?.[1] ?? null;
      // The amount on the params object: its own nearest `amount:` / `.amount =`.
      const before = code.slice(0, at);
      const objAssign = [...before.matchAll(new RegExp(`\\b${params}\\s*=\\s*\\{[^;]*?\\bamount:\\s*([^,}\\n]+)`, "g"))].pop();
      const propAssign = [...before.matchAll(new RegExp(`\\b${params}\\.amount\\s*=\\s*([^;\\n]+)`, "g"))].pop();
      const pick = [objAssign, propAssign].filter(Boolean).sort((a, b) => (b!.index ?? 0) - (a!.index ?? 0))[0];
      problems.push(...check(WRAPPER.file, at, `${WRAPPER.name}${call}`, WRAPPER_CALLERS[i].kind, pick ? pick[1].trim() : null, `${WRAPPER.name}#${i}`));
    });
    // The wrapper's own fee path: refundLessStripeFeeCents computes through the shared helper.
    const body = code.slice(code.indexOf("async function refundLessStripeFeeCents("));
    expect(body.slice(0, body.indexOf("\n}\n")).includes("refundToPayerCents(")).toBe(true);
    expect(problems).toEqual([]);
  });
});
