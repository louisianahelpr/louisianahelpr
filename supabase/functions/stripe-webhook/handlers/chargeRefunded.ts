// Seed alerts: every alert here is money that moved (or failed to move) in Stripe
// while the DB says otherwise, so a real job's alert pages. A seed job's alert
// carries `seed` (is_seed OR is_test_subject of either party, as 20261030150104
// does for admin alerts; a gift's donor in _giftCardRefund.ts): postSlackOpsAlert records it for the daily digest and it
// never pages or opens a ledger item, because test data never reaches the owner
// (owner 10-30, replacing the "pages for seed jobs too" policy that stood here).
// A nightly money journey's failures stay readable in that digest. A failed read
// of the flag counts as real: a page is never hidden because it could not be read.
import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { WebhookContext } from "../context.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";
import { anyIsTestSubject, isTestModeOrphan } from "./_testSubject.ts";
import { loadAdminIds } from "../../_shared/adminIds.ts";
import { formatExactDollars } from "../../_shared/money.ts";
import { caughtMessage } from "../../_shared/caughtMessage.ts";
import { disputeDecisionLink, READ_OUR_DECISION } from "../../_shared/disputeDecisionNotice.ts";
import { DEPARTED_GIFT_REFUND_KIND } from "../../_shared/departedGiftRefunds.ts";
import { alertPartialGiftRefund, revokeGiftCardForRefund } from "./_giftCardRefund.ts";
import { giftAtStake, payoutOnJob, restoreGiftForRefundedJob } from "./_giftCardRestore.ts";
import { reverseVisitTaxForRefund } from "./_visitTaxReversal.ts";
import { tipRefunded } from "./_tipDispute.ts";
import { recordBoostRefund } from "./_boostPayment.ts";
import { isDeclutterCharge, recordDeclutterHandRefunds } from "./declutterCheckout.ts";
import { pathAnnouncesRefund, paymentMethodFromCharge, refundNoticeProblem, releasedCentsAlreadyTold, sendRefundNotice } from "../../_shared/refundNotice.ts";

/**
 * Q1208 (3): when a full refund closes a decided dispute that gave the Helpr a
 * share, the job's gift card still comes back to the poster WHOLE (the restore
 * below runs on 'closed'), so the person deciding whether to pay the Helpr
 * must know the gift's share is not held either.
 */
const GIFT_GOES_BACK_WHOLE =
  "Any gift card that paid part of this job is given back in full to the person who posted it, so no share of the gift is held for the person who did the work either.";

/**
 * The payment states a FULL refund may move to 'refunded' (Q343): every state
 * in which the charge's money is still the platform's to return. NOT
 * 'released' (the Helpr was paid), 'chargeback' (the card network holds it) or
 * 'refunded' (already closed).
 */
const REFUND_CLOSABLE_PAYMENT_STATES = [
  "escrow", "payout_pending", "cancelling", "unpaid", "abandoned", "failed", "cancelled",
] as const;

/** What each answer of shop_record_hand_refund means for a person (no entry: nothing to check). */
const SHOP_HAND_REFUND_PAGES: Record<string, string> = {
  recorded_refund_held: "The order's own refund had not gone out: it is HELD (never sent on top of this). Settle or release it in admin > Payouts held for review.",
  recorded_other_order: "This refund id is already recorded on a DIFFERENT order's payment: nothing was changed. Check both orders.",
  closed_refunded: "The order is closed as refunded and the shop is not paid for it.",
  closed_partially_refunded: "Part of the payment was refunded: the order is closed as partly refunded and the shop's payout (if any) is held for review. Decide in admin > Payouts held for review.",
  recorded_row_already_settled: "The app's own refund for this order had ALREADY gone out: the buyer may have been refunded twice.",
  recorded_after_payout: "The shop's payout for this order had ALREADY been sent: what it was paid now comes out of its next pay (SHO-301).",
  recorded_not_charged: "The app never recorded this order's charge as captured: the order is held (no refund or payout goes out on its own). Check the order.",
  not_shops: "No Shops order has this payment, so nothing was recorded. Record it in admin > Shops orders > Record a refund made in Stripe.",
};

/**
 * charge.refunded on a Shops charge: every live refund the app did not make (no
 * kind "shop_refund") is recorded once with shop_record_hand_refund. Not yet
 * deployed (PGRST202): ops is paged to record it by hand in admin Shops orders.
 * Any other failure THROWS, so Stripe redelivers.
 */
async function recordShopHandRefunds(
  event: Stripe.Event,
  charge: Stripe.Charge,
  paymentIntentId: string | undefined,
  refunds: Stripe.Refund[],
  orderId: string | null,
  supabase: WebhookContext["supabase"],
  logStep: WebhookContext["logStep"],
  /** Always added to the page of a newly recorded refund (11-07: the rest's charge, whose tax is reversed by hand). */
  alwaysSay?: string,
  /** 11-07: the rest's charge pages under its own daily key, so its tax page is never swallowed by the deposit's. */
  keySuffix = "",
): Promise<void> {
  const hand = refunds.filter((r) => Boolean(r?.id) && r.status !== "failed" && r.status !== "canceled"
    && (r.metadata as Record<string, string> | null)?.kind !== "shop_refund");
  if (hand.length === 0) {
    logStep("Shops refund: recorded and announced by its own path", { chargeId: charge.id });
    return;
  }
  if (!paymentIntentId) throw new Error(`Shops charge ${charge.id} was refunded but names no PaymentIntent`);
  // The whole refund history of the charge goes on the page, so the person deciding sees every refund at once.
  const history = refunds.filter((x) => !!x?.id).map((x) => `${x.id} $${formatExactDollars(Number(x.amount ?? 0) / 100)} ${x.status}`
    + ((x.metadata as Record<string, string> | null)?.kind === "shop_refund" ? " (app)" : " (by hand)")).join("; ");
  let orderIsSeed: boolean | undefined;
  for (const r of hand) {
    const { data, error } = await supabase.rpc("shop_record_hand_refund", {
      p_payment_intent_id: paymentIntentId, p_stripe_refund_id: r.id, p_amount_cents: Number(r.amount ?? 0),
      p_livemode: event.livemode ? true : false, p_how: "webhook", p_admin: null, p_note: null,
    });
    let why: string | undefined;
    if (error) {
      if ((error as { code?: string }).code !== "PGRST202") throw new Error(`shop_record_hand_refund failed for ${r.id}: ${error.message}`);
      why = "The app could not record it yet. Record it in admin > Shops orders > Record a refund made in Stripe, so the shop is not paid for it.";
    } else {
      logStep("Shops refund made outside the app", { refund: r.id, result: data });
      why = SHOP_HAND_REFUND_PAGES[String(data)];
      if (alwaysSay && String(data) !== "already") why = `${why ?? ""} ${alwaysSay}`.trim();
    }
    if (why) {
      orderIsSeed ??= await shopOrderIsSeed(orderId, supabase, logStep);
      await postSlackOpsAlert({
        seed: orderIsSeed,
        // Once per order (rule A of the v2 review): the order is held as a whole; one page carries its history.
        kind: "money_at_risk", severity: "critical", oncePerDayKey: `shop-hand-refund-${orderId ?? paymentIntentId}${keySuffix}`,
        title: "Shops: a charge was refunded outside the app",
        message: `Refund ${r.id} ($${formatExactDollars(Number(r.amount ?? 0) / 100)}) on ${paymentIntentId} was made in Stripe, not by the app. ${why} Refunds on this charge: ${history}.`,
        fields: { Charge: charge.id, Order: orderId ?? "?", Outcome: error ? "not recorded" : String(data) },
      });
    }
  }
}

/** Every live refund on the charge is an onboarding-fee correction (no refund of the order itself). */
function isOnboardingCorrectionOnly(live: Stripe.Refund[], ordinary: Stripe.Refund[]): boolean {
  return live.length > 0 && ordinary.length === 0;
}

/** What the charge captured; charge.amount stays the authorized amount after a partial capture. 0 or absent: the amount. */
function capturedCentsOf(charge: Pick<Stripe.Charge, "amount"> & { amount_captured?: number | null }): number {
  const captured = Number(charge.amount_captured ?? 0);
  return captured > 0 ? captured : charge.amount;
}

/** Whether a Shops order is test data (is_seed, or a test buyer or seller), read only when an alert is about to go. A failed read counts as real. */
async function shopOrderIsSeed(
  orderId: string | null,
  supabase: WebhookContext["supabase"],
  logStep: WebhookContext["logStep"],
): Promise<boolean> {
  if (!orderId) return false;
  const { data, error } = await supabase.from("shop_orders").select("is_seed, buyer_id, seller_id").eq("id", orderId).maybeSingle();
  if (error) {
    logStep("WARNING: could not read the order's is_seed; its alert pages as real", { orderId, error: error.message });
    return false;
  }
  const order = data as { is_seed?: boolean; buyer_id?: string | null; seller_id?: string | null } | null;
  return order?.is_seed === true || await anyIsTestSubject(supabase, [order?.buyer_id, order?.seller_id], logStep);
}

export async function handleChargeRefunded(
  event: Stripe.Event,
  { stripe, supabase, logStep }: WebhookContext,
): Promise<void> {
  const charge = event.data.object as Stripe.Charge;
  const refundPiId = typeof charge.payment_intent === "string"
    ? charge.payment_intent
    : (charge.payment_intent as any)?.id;
  logStep("Charge refunded", {
    chargeId: charge.id,
    pi: refundPiId,
    amount: charge.amount,
    amountRefunded: charge.amount_refunded,
  });

  // Q1193: a webhook's Charge is the minimal form and never carries `refunds`
  // (a Charge dropped it in API version 2022-11-15, and webhook objects are not
  // expanded), so reading charge.refunds left latestRefund undefined on every
  // current-version delivery: no payment_refunds ledger row, and an
  // onboarding-fee correction never recognised. The refunds are listed from
  // Stripe instead, ONCE per delivery (the decided-dispute close below reuses
  // the same list). A failed list throws before anything is written, so Stripe
  // redelivers: a silent skip would misread a correction as an ordinary refund.
  let listed: Promise<Stripe.Refund[]> | null = null;
  const listChargeRefunds = (): Promise<Stripe.Refund[]> => {
    listed ??= (async () => {
      try {
        // Q1261 (7): every live refund counts (the Q450 close and the
        // ledger), so the list is read to its end, not just its first 100.
        const all: Stripe.Refund[] = [];
        let startingAfter: string | undefined;
        for (let page = 0; page < 20; page++) {
          const list = await stripe.refunds.list({ charge: charge.id, limit: 100, ...(startingAfter ? { starting_after: startingAfter } : {}) });
          const rows = (list?.data ?? []) as Stripe.Refund[];
          all.push(...rows);
          if (!list?.has_more || rows.length === 0) return all;
          startingAfter = rows[rows.length - 1].id;
        }
        throw new Error("more than 2,000 refunds listed; refusing to read a partial list");
      } catch (e) {
        throw new Error(`Could not list the refunds on charge ${charge.id}: ${String(e)}`);
      }
    })();
    return listed;
  };
  // The onboarding-fee correction refund is created with
  // metadata.reason = "duplicate_onboarding_fee" on the Refund object itself,
  // NOT on the parent Charge. An event that does carry refunds (an older API
  // version) is used as it is.
  //
  // Q1300: the event does not say WHICH refund it is about, so every LIVE
  // refund on the charge is considered (failed / canceled ones moved no
  // money). Reading only the newest (list[0]) left the first of two refunds
  // made close together with no payment_refunds row, and, when the newer one
  // was an onboarding-fee correction, read an ordinary refund as a correction.
  // Each ordinary refund gets its own ledger row (upsert on stripe_refund_id,
  // so a refund another path or an earlier delivery recorded is skipped); the
  // charge counts as a correction only when EVERY live refund on it is one.
  // Q1325: an embedded list carries at most 10 refunds; when it says there are
  // more, the whole list is read from Stripe.
  const allRefunds: Stripe.Refund[] = charge.refunds?.data && !charge.refunds.has_more
    ? charge.refunds.data
    : await listChargeRefunds();
  const isCorrection = (r: Stripe.Refund) =>
    (r?.metadata as Record<string, string> | null)?.reason === "duplicate_onboarding_fee";
  const liveRefunds = allRefunds.filter((r) => !!r?.id && r.status !== "failed" && r.status !== "canceled");
  const ordinaryRefunds = liveRefunds.filter((r) => !isCorrection(r));
  // Declutter (slice 3b): its refunds are made, recorded (declutter_refunds)
  // and announced by its own webhook path; a Declutter charge is not a job, so
  // nothing below applies (no job ledger row, no second generic notice;
  // lh-money-escrow review 3b #3).
  if (allRefunds.length > 0 && allRefunds.every((r) => (r?.metadata as Record<string, string> | null)?.kind === "declutter_refund")) {
    logStep("Declutter refund: recorded and announced by its own path", { chargeId: charge.id });
    return;
  }
  // Owner 2026-12-30: a deleted account's unspent gift card money, sent back by void-cancelled-payments and recorded in
  // departed_gift_refunds. Its card is already closed, so nothing below applies: the revoke would page about it, and the
  // part-refund page would ask a person to decide what is decided. Any other refund on the charge takes the normal path.
  if (allRefunds.length > 0 && allRefunds.every((r) => (r?.metadata as Record<string, string> | null)?.kind === DEPARTED_GIFT_REFUND_KIND)) {
    logStep("Deleted account's gift card refund: recorded by its own path", { chargeId: charge.id });
    return;
  }
  // Custom orders slice 2b: the rest of a deposit order paid when the order no longer owed it (a second payment, or
  // the order closed) is refunded in full by _shared/shopBalance.ts. That payment was never recorded on the order and
  // carries no tax transaction, so nothing below applies (no job, no shop refund row, no tax reversal).
  if ((((charge as { metadata?: Record<string, string> | null }).metadata ?? {}) as Record<string, string>).kind === "shop_balance"
      && allRefunds.every((r) => (r?.metadata as Record<string, string> | null)?.kind === "shop_balance_refund")) {
    logStep("Shop rest payment refunded (not owed); nothing to record", { chargeId: charge.id });
    return;
  }
  // 11-07 (option B, 20261107162454): any OTHER refund of the rest's charge was made by hand (the app never refunds a
  // two-charge order itself). It is recorded against the order like a hand refund of the deposit (shop_record_hand_refund
  // finds the order by the rest's PaymentIntent), which holds the order, and it never goes down the jobs path. The rest's
  // charge carries no Stripe Tax transaction, so its tax share is NOT reversed here: the page says so.
  if ((((charge as { metadata?: Record<string, string> | null }).metadata ?? {}) as Record<string, string>).kind === "shop_balance") {
    const restMeta = ((charge as { metadata?: Record<string, string> | null }).metadata ?? {}) as Record<string, string>;
    await recordShopHandRefunds(event, charge, refundPiId,
      allRefunds.filter((r) => (r?.metadata as Record<string, string> | null)?.kind !== "shop_balance_refund"),
      restMeta.order_id ?? null, supabase, logStep,
      "This was the REST of a 50% deposit order (its second charge). Its sales-tax share was NOT reversed: reverse that share in Stripe Tax on the order's transaction (the deposit PaymentIntent's metadata.tax_transaction_id).",
      "-rest");
    return;
  }
  // Shops (M3, 20261019071055): its refunds are decided, recorded (shop_refunds)
  // and announced by their own RPCs; a Shops charge is not a job.
  // H6: a Shops order taxed at its pickup address (shop-checkout) has a Stripe Tax transaction the webhook
  // committed at capture, which Stripe never reverses on its own; each live refund reverses its share, keyed on
  // the refund id, exactly as a job's or a visit's (an order from before H6 carries no transaction: nothing).
  const isShopCharge = (allRefunds.length > 0 && allRefunds.every((r) => (r?.metadata as Record<string, string> | null)?.kind === "shop_refund"))
    || (((charge as { metadata?: Record<string, string> | null }).metadata ?? {}) as Record<string, string>).kind === "shop_order"
    || allRefunds.some((r) => (r?.metadata as Record<string, string> | null)?.kind === "shop_refund");
  // Helpr delivery (20261106194913): a delivery-only refund (metadata.shop_delivery_refund_id) gives back the
  // delivery line, which is NOT taxed (shop-checkout sends it nontaxable), so it reverses no tax; a reversal sized on
  // it would cut the tax still owed on the items (money review BLOCK on 85549dc06a). Only the order's own refunds
  // and hand refunds reverse their share; when every live refund is a delivery refund, nothing is called and nobody
  // is paged (a charge with NO live refund listed still goes in, for its "every refund failed" / unlisted page).
  const taxRefunds = ordinaryRefunds.filter((r) => !(r?.metadata as Record<string, string> | null)?.shop_delivery_refund_id);
  if (isShopCharge && !isOnboardingCorrectionOnly(liveRefunds, ordinaryRefunds)
      && (taxRefunds.length > 0 || ordinaryRefunds.length === 0)) {
    await reverseVisitTaxForRefund({
      stripe, piId: refundPiId, charge, refunds: taxRefunds, listedAnyRefund: allRefunds.length > 0, supabase, logStep,
    });
  }
  if (allRefunds.length > 0 && allRefunds.every((r) => (r?.metadata as Record<string, string> | null)?.kind === "shop_refund")) {
    logStep("Shops refund: recorded and announced by its own path", { chargeId: charge.id });
    return;
  }
  // A Shops charge refunded any other way (by hand in the Dashboard) is never
  // sent down the jobs path. Each such refund is RECORDED against the order
  // (shop_record_hand_refund, /code-review of shops-m3-v1 #1): an unsent app
  // refund it covers is settled, an order not yet refunded closes, and the
  // shop's payout is held, so no clock pays the shop for it.
  const chargeMeta = ((charge as { metadata?: Record<string, string> | null }).metadata ?? {}) as Record<string, string>;
  if (chargeMeta.kind === "shop_order"
      || allRefunds.some((r) => (r?.metadata as Record<string, string> | null)?.kind === "shop_refund")) {
    await recordShopHandRefunds(event, charge, refundPiId, allRefunds, chargeMeta.order_id ?? null, supabase, logStep);
    return;
  }
  // A refund made by hand (Stripe Dashboard) on a Declutter charge carries no
  // kind: it is recorded against the order, never sent down the jobs path
  // (lh-money-escrow should-fix (b)).
  if (isDeclutterCharge(charge, allRefunds)) {
    await recordDeclutterHandRefunds(event, charge, refundPiId, allRefunds, { stripe, supabase, logStep });
    return;
  }
  // Only a FULL refund flips the job to "refunded". A partial refund (e.g. a
  // one-off duplicate-onboarding-fee correction, or a partial-dispute payout)
  // leaves the bulk of escrow in place, so marking the whole job refunded would
  // strand held funds in a wrong terminal state. Reconcile on the actual amounts.
  // Q1355 (2): from the LIVE refunds Stripe lists now, not the event's
  // charge.amount_refunded, which is a snapshot: a redelivery after an earlier
  // refund failed still read "full" and closed a job whose money is still held.
  // A list with no refunds at all cannot be the stale case (that list holds
  // the failed refund); only then does the event's own figure stand in.
  const liveRefundedCents = allRefunds.length > 0
    ? liveRefunds.reduce((sum, r) => sum + Number(r.amount ?? 0), 0)
    : Number(charge.amount_refunded ?? 0);
  // What was CAPTURED, not charge.amount: a hold captured without its $2 setup fee
  // (Q2399) keeps the authorized amount there, and refunding all of it is a full refund.
  const isFullRefund = liveRefundedCents >= capturedCentsOf(charge);
  const isOnboardingFeeCorrection = liveRefunds.length > 0 && ordinaryRefunds.length === 0;
  // Newest first (Stripe's list order): on a FULL refund this is the refund
  // that completed the charge (is_partial false); the others were partial.
  const latestRefund: Stripe.Refund | undefined = ordinaryRefunds[0];
  // Q1714: one sentence the refund notice adds for the newest refund (the gift
  // card a full refund gave back), set below where that is decided.
  let noticeExtra: string | null = null;
  // The job this refund is about is seed data: read below where the job is, and
  // every alert in this handler carries it (see the note at the top).
  let subjectIsSeed = false;

  // Q2725 / Q2726 (live alerts 11-04): a TEST-mode refund of a payment that names a job that is not ours (a Stripe
  // TEST script's payment) has no job to update, no ledger row to write and nobody to tell. Booking it wrote a
  // payment_refunds row with no job and no member, which the hourly untold-refund sweep then paged about every hour.
  // Only when no job of ours carries this payment (a failed read counts as ours).
  const { data: piJob, error: piJobErr } = event.livemode === false && refundPiId
    ? await supabase.from("jobs").select("id").eq("stripe_payment_intent_id", refundPiId).maybeSingle()
    : { data: null, error: null };
  if (event.livemode === false && refundPiId && !piJob && !piJobErr) {
    let testJobId: string | null = chargeMeta.job_id ?? null;
    if (!testJobId) {
      try {
        testJobId = ((await stripe.paymentIntents.retrieve(refundPiId))?.metadata ?? {}).job_id ?? null;
      } catch (e) {
        // Not fatal and never hidden: with no job_id read, the refund takes the normal path below (and pages if untold).
        logStep("WARN: test-mode PaymentIntent read failed; the refund is handled as ours", { pi: refundPiId, error: caughtMessage(e) });
      }
    }
    if (await isTestModeOrphan(supabase, event.livemode, testJobId, logStep)) {
      logStep("Test-mode refund of a payment that is not one of ours: nothing to record or tell", { pi: refundPiId, job_id: testJobId });
      return;
    }
  }

  // A boost refunded by hand is recorded on the boost (Receipts and Spent). The rest below still runs.
  if (chargeMeta.kind === "job_boost" && refundPiId) await recordBoostRefund(refundPiId, liveRefundedCents, { supabase, logStep });

  // JOB-379: a tip refunded by hand is recorded on the tip. The ledger row and the customer's own refund notice still run below.
  await tipRefunded(charge, refundPiId ?? null, isFullRefund, { stripe, supabase, logStep });

  // Q1655 / Q1782 (2): a taxed recurring visit's Stripe Tax transaction is
  // reversed once per live refund, keyed on the refund id, by the share of the
  // labor and tax that refund returned. Never throws.
  if (!isOnboardingFeeCorrection) {
    await reverseVisitTaxForRefund({ stripe, piId: refundPiId, charge, refunds: ordinaryRefunds, listedAnyRefund: allRefunds.length > 0, supabase, logStep });
  }

  // A GIFT CARD donation's PaymentIntent never reaches `jobs`, so the lookup
  // below cannot see it and this handler used to no-op on a refunded gift,
  // leaving the credit `payment_status = 'paid'` and fully spendable. Revoke
  // the unspent value first; `revokeGiftCardForRefund` returns `no_gift` for an
  // ordinary job escrow PI, which is every other event that reaches here.
  if (!isOnboardingFeeCorrection) {
    if (isFullRefund) {
      await revokeGiftCardForRefund(supabase, refundPiId, "refund", logStep);
    } else {
      // Partial refunds are not auto-revoked (all-or-nothing walk), but they
      // must not be silent either — see alertPartialGiftRefund.
      await alertPartialGiftRefund(supabase, refundPiId, liveRefundedCents, logStep);
    }
  }

  if (refundPiId && isFullRefund && !isOnboardingFeeCorrection) {
    const { data: refundedJob, error: jobLookupErr } = await supabase
      .from("jobs")
      .select("id, customer_id, helper_id, title, payment_status, is_seed")
      .eq("stripe_payment_intent_id", refundPiId)
      .maybeSingle();

    if (jobLookupErr) {
      // Throw so the outer handler rolls back the idempotency row and returns
      // 500 — letting Stripe retry once the DB recovers. A silent early return
      // here would mark the event as processed (200 OK) even though the job's
      // payment_status was never updated, permanently stranding it.
      throw new Error(`Job lookup failed for refund PI ${refundPiId}: ${jobLookupErr.message}`);
    }

    if (refundedJob) {
      subjectIsSeed = (refundedJob as { is_seed?: boolean | null }).is_seed === true
        || await anyIsTestSubject(supabase, [refundedJob.customer_id, refundedJob.helper_id], logStep);
      // Q343: a COMPARE-AND-SET on the states a full refund may close. It was
      // matched on id alone, so it overwrote whatever the job said:
      //   - 'released': the Helpr was already paid. Writing 'refunded' hides
      //     that the platform paid twice (Helpr + card holder) from every
      //     reader, and the clawback/won paths key on 'released';
      //   - 'chargeback': the card network holds this money, not a refund;
      //     overwriting it lifts the chargeback's own payout block.
      // Neither is ever overwritten now: ops is paged instead. 'refunded'
      // already is a redelivery or another path's own write (no-op). Zero
      // rows on a closable state means another writer moved it since the
      // read: paged, never silent. The ledger row and the card holder's notice
      // below still run, because the refund did happen in Stripe.
      const priorStatus = (refundedJob as { payment_status?: string | null }).payment_status ?? null;
      const closable = (REFUND_CLOSABLE_PAYMENT_STATES as readonly string[]).includes(priorStatus ?? "");
      let updateErr: { message: string } | null = null;
      // Whether the job ends this webhook 'refunded' (this flip, another
      // path's own flip, or a redelivery): the Q450 close below needs it.
      let nowRefunded = priorStatus === "refunded";
      // Q454: one sentence for the card holder's notice when this event gave
      // their gift card back.
      let giftSentence = "";
      if (closable) {
        const { data: flipped, error: flipErr } = await supabase
          .from("jobs")
          .update({ payment_status: "refunded" })
          .eq("id", refundedJob.id)
          .in("payment_status", [...REFUND_CLOSABLE_PAYMENT_STATES])
          .select("id");
        updateErr = flipErr;
        // Zero rows: re-read. The refund path's OWN flip to 'refunded'
        // (cancel_escrow, a 100/0 split) can land between the read and this
        // write; that is the same answer, not an alarm (money review L2).
        let nowStatus: string | null = null;
        if (!flipErr && (!flipped || flipped.length === 0)) {
          const { data: again, error: againErr } = await supabase
            .from("jobs").select("payment_status").eq("id", refundedJob.id).maybeSingle();
          if (againErr) throw new Error(`Re-read of job ${refundedJob.id} after a zero-row refund flip failed: ${againErr.message}`);
          nowStatus = (again as { payment_status?: string | null } | null)?.payment_status ?? null;
        }
        if (!flipErr && ((flipped?.length ?? 0) > 0 || nowStatus === "refunded")) nowRefunded = true;
        if (!flipErr && (!flipped || flipped.length === 0) && nowStatus !== "refunded") {
          await postSlackOpsAlert({
            seed: subjectIsSeed,
            kind: "money_at_risk",
            severity: "critical",
            title: "Full refund — job not marked refunded (payment state changed underneath)",
            message: `Charge ${charge.id} was fully refunded, but job ${refundedJob.id} left '${priorStatus}' before it could be marked refunded. Check its payment_status against Stripe by hand.`,
            fields: { "Job ID": String(refundedJob.id), "Read payment_status": priorStatus ?? "—", "Payment Intent": refundPiId },
          });
        }
      } else if (priorStatus !== "refunded") {
        // Q1924: payment_status never becomes 'refunded' here, so trg_declutter_haul_away_job_refunded never puts a
        // Declutter haul-away job's items back on sale. The page names them, so ops relist them by hand. A failed
        // read says so in the page (never silent); the page itself always goes out.
        const haulAway = await haulAwayItemsLine(supabase, String(refundedJob.id));
        await postSlackOpsAlert({
          seed: subjectIsSeed,
          kind: "money_at_risk",
          severity: "critical",
          title: `Full refund on a job in '${priorStatus ?? "null"}' — payment_status left as is`,
          message: `Charge ${charge.id} was fully refunded in Stripe, but job ${refundedJob.id} is payment_status='${priorStatus ?? "null"}', which a refund must not overwrite${priorStatus === "released" ? " (the Helpr was already paid: the platform has now paid twice)" : ""}. Reconcile it by hand.${haulAway}`,
          fields: { "Job ID": String(refundedJob.id), "payment_status": priorStatus ?? "—", "Payment Intent": refundPiId },
        });
      }
      if (updateErr) {
        // Same fail-closed contract as the lookup: a dropped update here would
        // leave the job in its pre-refund state (e.g. "escrow") while Stripe
        // has already returned the funds — a money↔state divergence that can
        // only be detected by manual reconciliation. Throw so Stripe retries.
        throw new Error(`Failed to mark job ${refundedJob.id} as refunded: ${updateErr.message}`);
      }

      // Q450: a full refund made OUTSIDE the split (the Stripe Dashboard) on a
      // job whose dispute is decided but whose split never ran. The split runs
      // only from escrow/payout_pending, so the decision could never execute
      // and stayed 'pending' forever. Closed here, before the ledger row and
      // the notice, so a throw (Stripe redelivers) repeats nothing visible.
      if (nowRefunded) {
        const decided = await closeDecidedDisputeOnExternalRefund(
          { supabase, logStep },
          charge,
          listChargeRefunds,
          {
            id: String(refundedJob.id),
            title: (refundedJob as { title?: string | null }).title ?? null,
            helper_id: (refundedJob as { helper_id?: string | null }).helper_id ?? null,
            is_seed: subjectIsSeed,
          },
        );
        // Q454: the job is refunded in full, so the gift card that paid part of
        // it comes back whole (on a partly gift-funded job this PaymentIntent
        // was only the shortfall). NOT while a decided dispute owns the escrow
        // (its decision splits the gift: the close above paged a person, or the
        // split restores its own share), and NOT when a payout already moved
        // out of this escrow (a person decides; review MEDIUM). Before the
        // ledger row and the notice, so a throw (Stripe redelivers) repeats
        // nothing visible; the restore is idempotent.
        // Q1208 (1): only when a gift is still at stake on this job; a
        // card-only job's refund after a reversed payout paged about a gift
        // that never was.
        const stake = (decided === "no_unsettled_dispute" || decided === "closed")
          ? await giftAtStake(supabase, String(refundedJob.id))
          : { atStake: false };
        if (stake.readError) {
          throw new Error(`Gift read failed before the gift restore on refunded job ${refundedJob.id}: ${stake.readError}`);
        }
        // Review of Q1208: no gift at stake is no reason to stay quiet about a
        // payout that is out (or about to be) while the card was refunded in
        // full: the Q1211 double-outflow race. Quiet only for a reversed row.
        if (!stake.atStake && (decided === "no_unsettled_dispute" || decided === "closed")) {
          const livePayout = await payoutOnJob(supabase, String(refundedJob.id));
          if (livePayout.readError) {
            throw new Error(`Payout read failed after the full refund of job ${refundedJob.id}: ${livePayout.readError}`);
          }
          if (livePayout.liveTransferId) {
            await postSlackOpsAlert({
              seed: subjectIsSeed,
              kind: "money_at_risk",
              severity: "critical",
              title: "Full refund on a job whose payout already moved",
              message: `Charge ${charge.id} refunded job ${refundedJob.id} in full, but payout transfer ${livePayout.liveTransferId} (pending or paid) moved or is moving money out of this escrow toward a Helpr: the escrow went out twice. Reconcile the payout against the refund by hand.`,
              fields: { "Job ID": String(refundedJob.id), "Payment Intent": refundPiId, "Transfer": livePayout.liveTransferId },
              oncePerDayKey: `refund-payout-exists:${refundedJob.id}`,
            });
          }
        }
        if (stake.atStake) {
          const payout = await payoutOnJob(supabase, String(refundedJob.id));
          if (payout.readError) {
            throw new Error(`Payout read failed before the gift restore on refunded job ${refundedJob.id}: ${payout.readError}`);
          }
          if (payout.transferId) {
            await postSlackOpsAlert({
              seed: subjectIsSeed,
              kind: "money_at_risk",
              severity: "critical",
              title: "Full refund on a job with a payout transfer — gift card NOT returned",
              message: `Charge ${charge.id} refunded job ${refundedJob.id} in full, but payout transfer ${payout.transferId} already moved money out of this escrow toward a Helpr, so any gift card that paid part of the job was NOT given back automatically. Reconcile the payout against the refund, then restore the gift by hand if it is owed.`,
              fields: { "Job ID": String(refundedJob.id), "Payment Intent": refundPiId, "Transfer": payout.transferId },
              oncePerDayKey: `refund-gift-payout-exists:${refundedJob.id}`,
            });
          } else {
            const giftBack = await restoreGiftForRefundedJob(supabase, String(refundedJob.id));
            if (!giftBack.ok) {
              await postSlackOpsAlert({
                seed: subjectIsSeed,
                kind: "money_at_risk",
                severity: "critical",
                title: "Full refund — the poster's gift card was NOT returned",
                message: `Charge ${charge.id} refunded job ${refundedJob.id} in full, but the gift card that paid part of it could not be given back. Stripe will retry this webhook; if retries exhaust, restore the gift by hand (restore_gift_card_for_job for this job).`,
                fields: { "Job ID": String(refundedJob.id), "Payment Intent": refundPiId, "Reason": giftBack.reason.slice(0, 200) },
                oncePerDayKey: `refund-gift-restore-failed:${refundedJob.id}`,
              });
              throw new Error(`Gift restore failed for refunded job ${refundedJob.id}: ${giftBack.reason}`);
            }
            if (giftBack.outcome === "restored" || giftBack.outcome === "unreserved") {
              logStep("Full refund returned the job's gift card", { jobId: refundedJob.id, outcome: giftBack.outcome });
            }
            // Announced only when THIS call minted a gift that can be spent
            // (a revoked donation's replacement cannot).
            if (giftBack.outcome === "restored" && giftBack.spendable && giftBack.restoreCents > 0) {
              giftSentence = ` The $${formatExactDollars(giftBack.restoreCents / 100)} your gift card paid is back as a gift you can use on another job.`;
            }
          }
        }
      }

      // Write payment_refunds ledger row. Refunds issued from the Stripe Dashboard
      // (not via void-cancelled-payments / admin functions that write their own row)
      // would otherwise leave no queryable record in our DB. Upsert on stripe_refund_id
      // is idempotent — if another code path already wrote the row, ignoreDuplicates
      // skips the insert without error.
      if (latestRefund?.id) {
        // Q1300: one row per ordinary live refund, not only the newest.
        for (const r of ordinaryRefunds) {
          const { error: ledgerErr } = await supabase
            .from("payment_refunds")
            .upsert(
              {
                job_id: refundedJob.id,
                customer_id: refundedJob.customer_id,
                stripe_refund_id: r.id,
                stripe_payment_intent_id: refundPiId,
                // Each refund's own amount, not the charge's running total: on a
                // charge refunded in steps the total would count the earlier
                // refunds twice (lh-money-escrow review of Q1193, must-fix 2).
                amount_cents: r.amount,
                currency: charge.currency,
                is_partial: r.id !== latestRefund.id,
                reason: r.reason ?? null,
                source: "stripe_dashboard",
              },
              { onConflict: "stripe_refund_id", ignoreDuplicates: true },
            );
          if (ledgerErr) {
            await postSlackOpsAlert({
              seed: subjectIsSeed,
              kind: "money_at_risk",
              severity: "warning",
              title: "payment_refunds ledger write failed (charge.refunded)",
              message: `Could not write refund ledger row for job ${refundedJob.id}.`,
              fields: {
                "Job ID": refundedJob.id,
                "Stripe Refund ID": r.id,
                "Error": ledgerErr.message,
              },
            });
            throw new Error(`charge.refunded payment_refunds upsert failed: ${ledgerErr.message}`);
          }
        }
      } else {
        logStep("WARN: no refund object on charge — payment_refunds row skipped", {
          chargeId: charge.id,
          pi: refundPiId,
        });
      }

      // Q1714: the card holder's notice is sent below for EVERY refund, full
      // or partial (it was this "Refund processed" row, full refunds only,
      // in-app only). The gift sentence rides on it.
      noticeExtra = giftSentence.trim() || null;

      logStep("Job marked as refunded", { jobId: refundedJob.id });
    }
  } else if (refundPiId) {
    // Partial refund or an onboarding-fee correction — intentionally NOT flipping
    // the job to refunded. Logged (not silent) so partial-refund reconciliation
    // is auditable rather than a mystery no-op.
    logStep("Refund not full — job status left unchanged", {
      pi: refundPiId,
      isFullRefund,
      isOnboardingFeeCorrection,
    });

    // Write a payment_refunds ledger row for partial Dashboard refunds.
    // Onboarding-fee corrections are excluded: checkoutSessionCompleted already
    // writes their ledger row at refund time, so writing one here would be a
    // duplicate (even though upsert ignores it, the intent is different enough
    // to keep the two paths separate and explicit).
    // Without this block, any admin-issued partial refund is invisible in
    // payment_refunds, creating a Stripe↔DB gap that breaks finance reconciliation
    // and leaves the audit trail unprovable.
    if (!isOnboardingFeeCorrection && latestRefund?.id) {
      // A MISSING job is fine — partial refunds can exist without a matching job
      // (e.g. direct PI refunds from the Dashboard). job_id and customer_id are
      // nullable on payment_refunds for exactly this case.
      let partialJobId: string | null = null;
      let partialCustomerId: string | null = null;
      const { data: partialJob, error: partialJobErr } = await supabase
        .from("jobs")
        .select("id, customer_id, helper_id, is_seed")
        .eq("stripe_payment_intent_id", refundPiId)
        .maybeSingle();
      // A failed READ is not "no matching job": writing the ledger row with no
      // job_id would hide this refund from every per-job rule that reads
      // payment_refunds (auto_tip_job_state, 20261019043709). Throw so Stripe
      // redelivers the event (lead re-review of wip/reds-1019-9, 2026-10-19).
      if (partialJobErr) {
        throw new Error(`charge.refunded: job lookup for partial refund ${refundPiId} failed: ${partialJobErr.message}`);
      }
      if (partialJob) {
        partialJobId = partialJob.id;
        partialCustomerId = partialJob.customer_id;
        subjectIsSeed = (partialJob as { is_seed?: boolean | null }).is_seed === true
          || await anyIsTestSubject(supabase, [partialJob.customer_id, (partialJob as { helper_id?: string | null }).helper_id], logStep);
      }

      // Q1300: one row per ordinary live refund, not only the newest.
      for (const r of ordinaryRefunds) {
        const { error: partialLedgerErr } = await supabase
          .from("payment_refunds")
          .upsert(
            {
              job_id: partialJobId,
              customer_id: partialCustomerId,
              stripe_refund_id: r.id,
              stripe_payment_intent_id: refundPiId,
              amount_cents: r.amount,
              currency: charge.currency,
              is_partial: true,
              reason: r.reason ?? null,
              source: "stripe_dashboard",
            },
            { onConflict: "stripe_refund_id", ignoreDuplicates: true },
          );
        if (partialLedgerErr) {
          await postSlackOpsAlert({
            seed: subjectIsSeed,
            kind: "money_at_risk",
            severity: "warning",
            title: "Partial refund ledger write failed (charge.refunded)",
            message: `Could not write payment_refunds row for partial refund ${r.id}.`,
            fields: {
              "Stripe Refund ID": r.id,
              "Payment Intent": refundPiId,
              ...(partialJobId ? { "Job ID": partialJobId } : {}),
              "Error": partialLedgerErr.message,
            },
          });
          throw new Error(`charge.refunded partial payment_refunds upsert failed: ${partialLedgerErr.message}`);
        }
      }
      logStep("Partial refund ledger rows written", { refundIds: ordinaryRefunds.map((r) => r.id), pi: refundPiId });
    }
  }

  // Q1714 (owner report 2026-10-12: a $100.00 partial refund on "Mow & Weed
  // Eat Yard" reached the card and nobody was told). EVERY refund the platform
  // makes raises this event, whichever path made it, so this is where the
  // person who paid is told: once per live refund (refund_notices dedupes a
  // redelivery and any path that told them itself), in the app and by email,
  // with the amount, the card, the reference and what was kept. An
  // onboarding-fee correction has its own notice (settleOnboardingFee).
  if (!isOnboardingFeeCorrection && ordinaryRefunds.length > 0) {
    const method = paymentMethodFromCharge(charge);
    // What was CAPTURED, not authorised: a hold captured in part released the
    // rest, which was never "kept" (review of Q1714 #10).
    const capturedCents = Number((charge as { amount_captured?: number | null }).amount_captured ?? charge.amount ?? 0);
    const keptCents = Math.max(0, capturedCents - liveRefundedCents);
    const chargeMeta = ((charge as { metadata?: Record<string, string> | null }).metadata ?? {}) as Record<string, string>;
    let piMeta: Promise<Record<string, string> | null> | null = null;
    const loadMetadata = () => (piMeta ??= (async () => {
      if (!refundPiId) return chargeMeta;
      try {
        const pi = await stripe.paymentIntents.retrieve(refundPiId);
        return { ...((pi?.metadata ?? {}) as Record<string, string>), ...chargeMeta };
      } catch (e) {
        // Not fatal: the notice falls back to the charge's own metadata, and
        // a refund nobody can be told about pages ops below.
        logStep("WARN: PaymentIntent read for the refund notice failed", { pi: refundPiId, error: caughtMessage(e) });
        return chargeMeta;
      }
    })());
    // A refund made long before this event (a later refund on the same charge)
    // is not announced now, days late: only refunds from the last 72 hours.
    const since = Number((event as { created?: number }).created ?? Math.floor(Date.now() / 1000)) - 72 * 3600;
    const releaseTold = await releasedCentsAlreadyTold(supabase, refundPiId ?? null);
    // Refunds a PATH made and wrote to the ledger: that path tells the person
    // itself, right after its ledger row, with the amounts it computed. The
    // webhook answers 200 and leaves them to it; the hourly untold-refund
    // sweep (void-cancelled-payments) is the safety net for a path that
    // stopped first. Not deferring through Stripe's retries: a re-run repeats
    // this whole event (third review of Q1714).
    // Q1819: the duplicate-funding refund is ledgered by its path but NOT
    // announced by it: this webhook tells the payer, as before the ledger row.
    const { data: pathRows, error: pathRowsErr } = await supabase.from("payment_refunds")
      .select("stripe_refund_id, source").in("stripe_refund_id", ordinaryRefunds.map((r) => r.id))
      .not("source", "in", "(stripe_dashboard,duplicate_funding)");
    if (pathRowsErr) logStep("WARN: path ledger read for the refund notice failed; sending from here", { error: pathRowsErr.message });
    const madeByAPath = new Set(((pathRows ?? []) as Array<{ stripe_refund_id: string }>).map((x) => x.stripe_refund_id));
    for (const r of ordinaryRefunds) {
      if (typeof r.created === "number" && r.created < since) {
        logStep("Refund notice skipped: refund older than 72h", { refund: r.id, created: r.created });
        continue;
      }
      const md = (r.metadata ?? null) as Record<string, string> | null;
      // A hold captured in part released the rest, already announced as a
      // release; should Stripe also list that as a Refund, it is the same
      // money: same amount, no metadata of ours, made with the release.
      if (
        releaseTold && Number(r.amount ?? 0) === releaseTold.cents && Object.keys(md ?? {}).length === 0 &&
        typeof r.created === "number" && Math.abs(r.created - releaseTold.createdS) < 600
      ) {
        logStep("Refund notice skipped: the released hold's notice already told them", { refund: r.id });
        continue;
      }
      if (pathAnnouncesRefund(md) || madeByAPath.has(r.id)) {
        logStep("Refund notice left to the path that made it", { refund: r.id });
        continue;
      }
      const result = await sendRefundNotice(supabase, {
        key: `refund:${r.id}`,
        kind: "refund",
        paymentIntentId: refundPiId ?? null,
        amountCents: Number(r.amount ?? 0),
        keptCents,
        metadata: (r.metadata ?? null) as Record<string, string> | null,
        method,
        extra: r.id === latestRefund?.id ? noticeExtra : null,
        loadMetadata,
        // Q1761: sandbox money is told only to a test account.
        testMode: event.livemode === false,
      });
      // in_flight: another sender is writing it now. duplicate / dropped:
      // done. failed: nothing was written and the claim was given back; it is
      // paged below and the hourly untold-refund sweep sends it.
      const problem = refundNoticeProblem(result);
      if (problem) {
        await postSlackOpsAlert({
          seed: subjectIsSeed,
          kind: "custom",
          severity: "warning",
          title: "Refund made, but the card holder was not fully told",
          message: `Refund ${r.id} ($${formatExactDollars(Number(r.amount ?? 0) / 100)}) on ${refundPiId ?? charge.id} went back: ${problem}. Tell them by hand.`,
          fields: { "Refund": r.id, "Payment Intent": refundPiId ?? "—", "Status": result.status },
          oncePerDayKey: `refund-notice:${r.id}`,
        });
      }
      logStep("Refund notice", { refund: r.id, status: result.status, emailed: result.emailed ?? false, error: result.error });
    }
  }
}

/**
 * Execution states of a decided dispute whose money has not moved: a single
 * Helpr split not yet run (null / pending / executing / failed), or a crew
 * decision (20260927012240) that process-scheduled-payouts' per-member fan-out
 * settles. The crew one is never CLOSED here (settle_dispute_by_external_refund
 * does not read it), but it is read: the fan-out selects only payout_pending
 * jobs, so a fully refunded crew job would leave its decided members owed with
 * no signal (lh-money-escrow review, MEDIUM), and it is handed to a person.
 */
const UNEXECUTED_DECISION_FILTER = "execution_status.is.null,execution_status.in.(pending,executing,failed,crew_fanout)";

/**
 * Q450: a FULL refund made outside execute-dispute-split settles a
 * decided-but-unexecuted dispute.
 *
 * rpc_decide_dispute leaves execution_status 'pending' until the split moves
 * the money, and the split's first attempt runs only from escrow /
 * payout_pending; a resume refuses over a refund it did not make. So a full
 * refund from the Stripe Dashboard (this handler flips the job 'refunded')
 * left the decision with nothing to split and no terminal state, paging the
 * unsettled-dispute detectors forever.
 *
 * Keyed on WHO refunded: every refund execute-dispute-split creates carries
 * metadata.dispute_id, and its own 100/0 split also fires charge.refunded, so
 * a refund with that metadata is the split's to close (closing it here would
 * race its claim). Only when every live refund on the charge came from
 * outside the split does settle_dispute_by_external_refund close the record,
 * and only when nothing else is owed or moved (it answers needs_human for a
 * partial refund, a gift card, money a split already moved, a dead claim;
 * 'busy' for a run in flight, which throws so Stripe redelivers once it ends).
 * A DB or Stripe read failure throws too, before anything is written.
 */
async function closeDecidedDisputeOnExternalRefund(
  { supabase, logStep }: Pick<WebhookContext, "supabase" | "logStep">,
  charge: Stripe.Charge,
  listChargeRefunds: () => Promise<Stripe.Refund[]>,
  job: { id: string; title: string | null; helper_id: string | null; is_seed: boolean },
): Promise<string> {
  // Cheap, and first: most refunded jobs have no decided dispute, and they
  // must not pay for a Stripe round trip.
  const { data: waiting, error: waitErr } = await supabase
    .from("disputes")
    .select("id, execution_status")
    .eq("job_id", job.id)
    .eq("status", "decided")
    .or(UNEXECUTED_DECISION_FILTER)
    .limit(5);
  if (waitErr) {
    throw new Error(`Decided-dispute read failed for refunded job ${job.id}: ${waitErr.message}`);
  }
  const decisions = (waiting ?? []) as Array<{ id: string; execution_status: string | null }>;
  if (decisions.length === 0) return "no_unsettled_dispute";
  const crew = decisions.find((d) => d.execution_status === "crew_fanout");
  const decidedId = (crew ?? decisions[0]).id;

  const noticeAdmins = async (title: string, message: string) => {
    // A seed job's decision reaches no admin's bell (its alert goes to the digest).
    if (job.is_seed) return;
    const { ids } = await loadAdminIds(supabase, "stripe-webhook.chargeRefunded.decidedDispute");
    for (const adminId of ids) {
      const { error: noticeErr } = await supabase.from("notifications").insert({
        user_id: adminId, job_id: job.id, title, message, type: "warning",
        link: `/admin?view=jobs&job=${job.id}`,
      });
      if (noticeErr) logStep("Decided-dispute admin notice failed", { adminId, error: noticeErr.message });
    }
  };
  const handBack = async (reason: string, split: string) => {
    await noticeAdmins(
      "Full refund on a decided dispute — settle it by hand",
      `The payment for "${job.title ?? "a job"}" was refunded in full while its decided split (${split}) had not run, and the dispute could not be closed automatically: ${reason}.`,
    );
    await postSlackOpsAlert({
      seed: job.is_seed,
      kind: "money_at_risk",
      severity: "critical",
      title: "Full refund on a decided dispute — settle it by hand",
      message: `Charge ${charge.id} was refunded in full on a job whose decided split (${split}) has not run, and the dispute could not be closed automatically: ${reason}. The split cannot run on a refunded job; reconcile against Stripe and close the dispute by hand.`,
      fields: { "Charge": charge.id, "Job ID": job.id, "Internal dispute": decidedId, "Decided split": split },
      oncePerDayKey: `refund-decided-needs-human:${job.id}`,
    });
  };

  if (crew) {
    // A crew decision is settled member by member by process-scheduled-payouts'
    // fan-out, which reads only payout_pending jobs: on a refunded job it never
    // runs, and the members the decision paid were told their share was coming.
    // Never closed automatically (the members' owed shares are a person's
    // call); handed to one, before any Stripe read.
    await handBack(
      "it is a crew decision, settled member by member by the payout fan-out, which never runs on a refunded job; the members it pays are still owed",
      "a crew decision",
    );
    return "needs_human";
  }

  // Whose refunds made the charge whole. Read from Stripe: a webhook carries
  // the Charge in its minimal form, and `refunds` is not included on current
  // API versions (2022-11-15 stopped expanding it).
  // (The same list the handler read for its own ledger row: one Stripe call.)
  const refunds = await listChargeRefunds();
  const live = refunds.filter((r) => r.status !== "failed" && r.status !== "canceled");
  const splitOf = (r: Stripe.Refund) => String((r.metadata as Record<string, string> | null)?.dispute_id ?? "");
  const bySplit = live.filter((r) => splitOf(r) !== "");
  const outside = live.filter((r) => splitOf(r) === "");

  if (bySplit.length > 0) {
    if (outside.length === 0 && bySplit.every((r) => splitOf(r) === decidedId)) {
      // The split's own refund (a 100/0 split): it records its own settlement.
      logStep("Full refund is the decided split's own; the split closes its dispute", { jobId: job.id, disputeId: decidedId });
      return "split_refund";
    }
    await handBack(
      outside.length > 0
        ? "the charge carries both the split's refund and a refund made outside it"
        : "the charge carries another dispute's split refund",
      "—",
    );
    return "needs_human";
  }

  const { data, error } = await supabase.rpc("settle_dispute_by_external_refund", {
    _job_id: job.id,
    _stripe_charge_id: charge.id,
    _refunded_cents: charge.amount_refunded,
    _charge_cents: capturedCentsOf(charge),
  });
  if (error?.code === "PGRST202") {
    // Not deployed yet: the old behaviour (left pending), said out loud.
    await postSlackOpsAlert({
      seed: job.is_seed,
      kind: "money_at_risk",
      severity: "critical",
      title: "Full refund on a decided dispute — close not deployed yet",
      message: `Charge ${charge.id} was refunded in full on a job whose decided split has not run. settle_dispute_by_external_refund is not deployed, so close dispute ${decidedId} by hand.`,
      fields: { "Charge": charge.id, "Job ID": job.id, "Internal dispute": decidedId },
    });
    return "not_deployed";
  }
  if (error) {
    await postSlackOpsAlert({
      seed: job.is_seed,
      kind: "money_at_risk",
      severity: "critical",
      title: "Full refund on a decided dispute — dispute NOT closed (DB error)",
      message: `Charge ${charge.id} was refunded in full, but closing the job's decided-but-unexecuted dispute failed. Stripe will retry this webhook.`,
      fields: { "Charge": charge.id, "Job ID": job.id, "DB error": error.message.slice(0, 200) },
      oncePerDayKey: `refund-decided-close-failed:${job.id}`,
    });
    throw new Error(`settle_dispute_by_external_refund failed for job ${job.id}: ${error.message}`);
  }
  const res = (data ?? null) as
    | { outcome?: string; dispute_id?: string; reason?: string; payout_split?: { poster?: number; helper?: number } | null }
    | null;
  const outcome = res?.outcome;
  if (outcome === "no_unsettled_dispute") return outcome;
  if (outcome === "busy") {
    // A split run or a settlement claim is live this minute. Nothing was
    // written; the redelivery finds it finished (or dead, which then pages).
    throw new Error(`Decided dispute on job ${job.id} is being settled right now; retry the full-refund close later`);
  }
  const split = res?.payout_split
    ? `poster ${Math.round((res.payout_split.poster ?? 0) * 100)}% / Helpr ${Math.round((res.payout_split.helper ?? 0) * 100)}%`
    : "—";
  if (outcome === "closed") {
    const helperShare = res?.payout_split?.helper ?? 0;
    logStep("Full refund closed a decided, unexecuted dispute", { jobId: job.id, disputeId: res?.dispute_id });
    if (helperShare > 0) {
      await noticeAdmins(
        "Full refund on a decided dispute — decided Helpr share unpaid",
        `The payment for "${job.title ?? "a job"}" was refunded in full, so its decided split (${split}) was closed with nothing paid to the Helpr. The decision gave the Helpr a share the platform no longer holds: decide whether to pay it. ${GIFT_GOES_BACK_WHOLE}`,
      );
    }
    if (job.helper_id) {
      // Its own insert, not the clawback's notifyPayee: that one pages a
      // failed notice as a card-dispute clawback, which this is not.
      const { error: helperNoteErr } = await supabase.from("notifications").insert({
        user_id: job.helper_id,
        job_id: job.id,
        // A share of $0 hears the same words the split would have sent.
        title: helperShare > 0 ? "Dispute closed: the payment was refunded" : "Dispute settled",
        message: helperShare > 0
          ? `The payment for "${job.title ?? "a job"}" was refunded in full to the card holder, so the decided split could not be paid and no payout was made for this job. Contact support about next steps.`
          : `The dispute on "${job.title ?? "a job"}" is settled with no pay to you for this job.${READ_OUR_DECISION}`,
        type: "payment",
        link: helperShare > 0 ? `/jobs?job=${job.id}` : disputeDecisionLink(job.id),
      });
      if (helperNoteErr) {
        await postSlackOpsAlert({
          seed: job.is_seed,
          kind: "money_at_risk",
          severity: "warning",
          title: "Full refund on a decided dispute — Helpr notice NOT sent",
          message: `Charge ${charge.id} closed the decided dispute on job ${job.id}, but the in-app notice telling the Helpr how it ended failed to insert. Tell them by hand.`,
          fields: { "Charge": charge.id, "Job ID": job.id, "User": job.helper_id, "DB error": helperNoteErr.message.slice(0, 200) },
          oncePerDayKey: `refund-decided-helper-notice:${job.id}`,
        });
      }
    }
    await postSlackOpsAlert({
      seed: job.is_seed,
      kind: "money_at_risk",
      // A decided Helpr share the platform no longer holds is money a person
      // must decide on: critical then (review LOW-7), a warning otherwise.
      severity: helperShare > 0 ? "critical" : "warning",
      title: "Full refund on a decided dispute — dispute closed, nothing left to split",
      message: `Charge ${charge.id} was refunded in full outside the split, so the job's decided split (${split}) had not run and now never will: it is recorded as settled with the refund as the poster's share.${helperShare > 0 ? ` The decision gave the Helpr a share that the platform no longer holds; decide by hand whether to pay it. ${GIFT_GOES_BACK_WHOLE}` : ""}`,
      fields: { "Charge": charge.id, "Job ID": job.id, "Internal dispute": res?.dispute_id ?? "—", "Decided split": split },
    });
    return "closed";
  }
  // 'needs_human', or an answer this code does not know: page, never guess.
  await handBack(res?.reason ?? `unexpected answer ${JSON.stringify(res)}`, split);
  return "needs_human";
}

/**
 * Q1924: the sentence a "payment_status left as is" page adds for a Declutter haul-away job: its items are still off
 * sale (the relist trigger fires only on 'refunded'), so ops put them back by hand. "" for any other job; a failed
 * read is said in the page. An absent table (before the haul-away migration) is no haul-away.
 */
async function haulAwayItemsLine(supabase: WebhookContext["supabase"], jobId: string): Promise<string> {
  const { data, error } = await supabase.from("declutter_haul_aways").select("item_id").eq("job_id", jobId).limit(50);
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") return "";
    return ` Could not check whether this is a Declutter haul-away job (${error.message}): if it is, put its items back on sale by hand.`;
  }
  const ids = ((data ?? []) as Array<{ item_id: string }>).map((r) => r.item_id);
  if (ids.length === 0) return "";
  return ` This is a Declutter haul-away job: its ${ids.length === 1 ? "item is" : `${ids.length} items are`} still off sale. Put ${ids.length === 1 ? "it" : "them"} back on sale by hand (declutter item ${ids.join(", ")}).`;
}
