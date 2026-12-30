// seed-policy: pages for seed/E2E jobs too, on purpose. Every alert here is money
// that moved (or failed to move) in Stripe while the DB says otherwise, or a Stripe
// event that could not be settled: a platform failure whoever owns the job. The
// nightly money journeys on seed jobs are how this path is proven, so their failures
// are real signal (2026-09-22: "transfer failed" on seed jobs = the empty test
// balance, Q3). Seed-only noise is routed in the detectors, not here (docs/OPEN.md Q2).
import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { WebhookContext } from "../context.ts";
import { billSellerFaultDuplicate, ledgerDuplicateFundingRefund, refundDuplicateFunding } from "./refundDuplicateFunding.ts";
import { PRODUCT_TO_TIER, ONE_TIME_PRODUCTS } from "../constants.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";
import { TIER_FEE_PERCENT } from "../../_shared/helperFees.ts";
import { ONE_TIME_PASS_DAYS } from "../../_shared/proTiers.ts";
import { sendGiftCardEmail } from "../../_shared/giftCardEmail.ts";
import { giftEmailCrossesSeedBoundary } from "../../_shared/seedBoundary.ts";
import { settleOnboardingFee } from "./settleOnboardingFee.ts";
import { settleRecurringVisitCheckout } from "./settleRecurringVisitCheckout.ts";
import { subscriptionCurrentPeriodEndISO } from "../../_shared/stripeSubscriptionPeriod.ts";
import {
  type SubscriptionLinkage,
  oneTimePassLinkage,
  subscriptionLinkage,
} from "../../_shared/subscriptionLinkage.ts";
import { insertNotifications } from "../../_shared/insertNotifications.ts";
import { holdBackPaidTip, recordTipForNoBank } from "../../_shared/heldTipRepay.ts";
import { modeFromLivemode } from "../../_shared/stripeMode.ts";
import { effectiveSalesTaxRate, jobEscrowTaxableBaseCents, taxedZeroOnTaxableLouisianaLabor } from "../../_shared/salesTax.ts";
import { sessionJobTaxCents, JOB_TAX_CALC_KEY } from "../../_shared/jobTaxAddress.ts";
import { checkCheckoutCardFingerprint } from "./_checkoutCardFingerprint.ts";
import { recordWalletDefaultCard } from "./_walletDefaultCard.ts";
import { isDeclutterSession, settleDeclutterSession } from "./declutterCheckout.ts";
import { isWalletCardSession, saveWalletCard } from "./walletCard.ts";
import { isShopSession, settleShopSession } from "./shopCheckout.ts";
import { SHOP_BALANCE_KIND } from "../../_shared/shopBalance.ts";
import { isCardHoldSession, settleCardHoldCheckout } from "./cardHoldCheckout.ts";
import { memberDisplayName } from "../../_shared/memberDisplayName.ts";
import { pageGiftLeftSpentOnCardFunding } from "./_giftLeftSpentOnCardFunding.ts";
import { exactDollars } from "../../_shared/exactDollars.ts";
import { recordBoostPayment } from "./_boostPayment.ts";

export async function handleCheckoutSessionCompleted(
  event: Stripe.Event,
  ctx: WebhookContext,
): Promise<void> {
  await settleCheckoutSession(event, ctx);
  // Q1324: the card that paid is checked against banned people's cards, AFTER
  // the payment is recorded (it never throws; a check that cannot run pages).
  await checkCheckoutCardFingerprint(event, ctx);
  // Q2139: "Save card for next time" on a job makes that card the wallet's
  // default card (the off-session consent auto-tip reads). Never throws.
  await recordWalletDefaultCard(event, ctx);
}

async function settleCheckoutSession(
  event: Stripe.Event,
  { stripe, supabase, logStep }: WebhookContext,
): Promise<void> {
  const session = event.data.object as Stripe.Checkout.Session;
  // Declutter (slice 3b): a saved card or a paid order. Shares nothing with
  // the job / Pro / gift branches below, which match by email and job id.
  if (isDeclutterSession(session)) {
    await settleDeclutterSession(event, session, { stripe, supabase, logStep });
    return;
  }
  // JOB-108: a card added in Settings > Payment methods. Nothing is charged.
  if (isWalletCardSession(session)) {
    await saveWalletCard(event, session, { stripe, supabase, logStep });
    return;
  }
  // Shops M1: a card HOLD for a shop order (capture_method=manual). Nothing is
  // charged here; the maker's acceptance captures it (shop-checkout).
  if (isShopSession(session)) {
    await settleShopSession(event, session, { stripe, supabase, logStep });
    return;
  }
  // Custom orders slice 2b: the buyer's pay-the-rest page. Its payment is recorded from payment_intent.succeeded
  // (the same path as the off-session charge), never down the job path below.
  if ((session.metadata as Record<string, string> | null)?.kind === SHOP_BALANCE_KIND) {
    logStep("Shop rest-of-order page completed; recorded on payment_intent.succeeded", { id: session.id });
    return;
  }
  // Q2399: a job checkout that HELD the card (card_hold_at_post). A bank
  // payment on it cannot be held and returns false: the job path below
  // settles it exactly as today.
  if (isCardHoldSession(session) && await settleCardHoldCheckout(session, { stripe, supabase, logStep })) {
    return;
  }
  // Q210(b): a $300+ recurring visit paid on-session. Settled before the
  // email/tier logic below, which it shares nothing with and must not depend on.
  if ((session.metadata as Record<string, string> | null)?.kind === "recurring_visit") {
    await settleRecurringVisitCheckout(session, { stripe, supabase, logStep });
    return;
  }
  const customerEmail = session.customer_email || session.customer_details?.email;
  if (!customerEmail) { logStep("No email on checkout session"); return; }

  let tier: string | null = null;
  let isOneTimePass = false;
  let subscriptionEnd: string | null = null;
  // The Stripe objects that paid for this tier. Written alongside the grant so
  // the membership can be reconciled against Stripe afterwards — before this,
  // the only join back was the customer's email, which is not unique in
  // `profiles` and which one person can hold several Stripe customers on.
  let linkage: SubscriptionLinkage | null = null;

  if (session.mode === "subscription") {
    const subscriptionId = session.subscription as string;
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    const productId = subscription.items.data[0]?.price.product as string;
    // Product map first; `create-pro-checkout` also stamps the tier onto the
    // session metadata, and that fallback is what stops an unmapped product id
    // from silently granting NOTHING (the `if (tier)` block below is skipped
    // entirely when tier is null — a paid checkout with no entitlement and no
    // alert). Test-mode Basic and Pro products were exactly in that state.
    tier = PRODUCT_TO_TIER[productId] || null;
    if (!tier) {
      const metaTier = (session.metadata as Record<string, string> | null)?.tier;
      // DERIVED from the tier table, not hand-listed. This was
      // ["basic","pro","elite"] — the safety net below PRODUCT_TO_TIER, and it
      // had the same hole it exists to cover: a Plus checkout whose product id
      // was unmapped would fall through BOTH, and the handler would skip the
      // grant entirely. Paid, no entitlement. Taking the members from
      // TIER_FEE_PERCENT means the net always covers every sellable tier.
      // `free` is excluded because nobody checks out for it.
      const SELLABLE_TIERS = Object.keys(TIER_FEE_PERCENT).filter((t) => t !== "free");
      if (metaTier && SELLABLE_TIERS.includes(metaTier)) tier = metaTier;
      // Loud either way: an unmapped product means PRODUCT_TO_TIER is stale and
      // the next product added will hit the same hole without the metadata net.
      await postSlackOpsAlert({
        kind: "custom",
        severity: "critical",
        title: "Subscription checkout — product id not in PRODUCT_TO_TIER",
        message: tier
          ? "Recovered the tier from session metadata, but _shared/productTiers.ts is missing this product id — add it."
          : "No tier could be resolved. The customer was charged and received NO entitlement. Reconcile manually.",
        fields: { product_id: productId ?? "(missing)", session_id: session.id, recovered_tier: tier ?? "(none)" },
      });
    }
    // NOT `subscription.current_period_end` — that property does not exist on
    // the pinned 2025-08-27.basil API version, and reading it threw
    // `RangeError: Invalid time value`, 500-ing this handler on every recurring
    // membership purchase. See _shared/stripeSubscriptionPeriod.ts.
    subscriptionEnd = subscriptionCurrentPeriodEndISO(subscription);
    // Cycle comes from the PRICE Stripe actually created, falling back to the
    // cycle the checkout was asked for. `create-pro-checkout` stamps
    // metadata.billing_cycle, but that is the request; the price is the fact.
    linkage = subscriptionLinkage(subscription, (session.metadata as Record<string, string> | null)?.billing_cycle);
    if (!subscriptionEnd) {
      // Grant anyway — the customer paid, and denying access is the worse
      // failure — but page ops, because a tier with no expiry is one the
      // expire-subscriptions sweep can never clear (it filters on
      // `subscription_expires_at IS NOT NULL`).
      await postSlackOpsAlert({
        kind: "custom",
        severity: "critical",
        title: "Subscription — no period end on the Stripe subscription",
        message: "Could not read a current period end from any subscription item, so the tier is being granted with NO expiry. It will never lapse on its own. Reconcile manually.",
        fields: { subscription_id: subscriptionId, session_id: session.id, tier: tier ?? "(none)" },
      });
    }
  } else if (session.mode === "payment") {
    // One-time payment — check session metadata first, then line items
    tier = (session.metadata as any)?.tier || null;
    let matchedProductId: string | null = null;

    if (!tier) {
      try {
        const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 1 });
        const productId = lineItems.data[0]?.price?.product as string;
        if (productId) {
          tier = PRODUCT_TO_TIER[productId] || null;
          matchedProductId = productId;
        }
      } catch (e) {
        logStep("Could not retrieve line items", { error: String(e) });
        // Lane-2 review 11-30: with no metadata.tier, the line item is the only thing that says "membership". This
        // cannot throw (job, tip and gift checkouts share this lookup and must still settle), so a session that
        // carries no job / tip / kind marker, the only kind a membership is, pages ops instead of passing silently:
        // if it was a membership, the customer paid and got no tier.
        const meta = (session.metadata ?? {}) as Record<string, string | undefined>;
        if (!meta.job_id && !meta.type && !meta.kind) {
          await postSlackOpsAlert({
            kind: "custom",
            severity: "critical",
            title: "Checkout — membership check failed, no tier granted",
            message: "A one-time checkout with no tier in its metadata completed, and Stripe's line-item lookup failed, so we could not tell whether it was a membership. No tier was granted. If it was a membership purchase, grant it by hand.",
            fields: { session_id: session.id, customer: String(session.customer ?? "(none)"), amount_total: String(session.amount_total ?? "(unknown)"), error: String(e).slice(0, 200) },
          });
        }
      }
    }

    // Check if this is a one-time pass product
    let passLookupFailed = false;
    if (!matchedProductId && tier) {
      // Try to find the product from line items
      try {
        const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 1 });
        matchedProductId = lineItems.data[0]?.price?.product as string || null;
      } catch (e) {
        passLookupFailed = true;
        logStep("Could not retrieve line items for one-time pass check", { error: String(e) });
      }
    }

    if (matchedProductId && ONE_TIME_PRODUCTS.has(matchedProductId)) {
      isOneTimePass = true;
    }

    // Also check billing_cycle metadata from create-pro-checkout
    if ((session.metadata as any)?.billing_cycle === "one_time") {
      isOneTimePass = true;
    }

    // Q2865: with metadata.tier set, the line item (or billing_cycle above) is the only thing that tells a 30-day
    // pass from a permanent grant. If the lookup failed and nothing else says "pass", granting now would write a tier
    // with no subscription_expires_at, which expire-subscriptions never clears. Throw instead: the router rolls back
    // the dedupe row and answers 500, so Stripe redelivers and the grant happens once the lookup works.
    if (tier && !isOneTimePass && passLookupFailed) {
      throw new Error(
        `checkout ${session.id}: could not read the line item that tells a one-time pass from a permanent tier; not granting, Stripe will redeliver`,
      );
    }

    if (isOneTimePass) {
      // The pass window, shared with the Apple path so the two stores cannot
      // sell the same pass for different lengths.
      subscriptionEnd = new Date(Date.now() + ONE_TIME_PASS_DAYS * 24 * 60 * 60 * 1000).toISOString();
      // Recording the cycle is what keeps a pass out of the reconciler's
      // "tier with no live Stripe subscription" bucket — a pass legitimately
      // has no subscription object, and without this marker every pass buyer
      // would look like drift. It is also what stops the Membership card
      // telling a 30-day pass holder that their membership renews.
      linkage = oneTimePassLinkage(session.customer);
    }
  }

  logStep("Checkout completed", { email: customerEmail, tier, mode: session.mode, isOneTimePass });

  if (tier) {
    // Q1797 (lh-silent-failure review of 1980d8554): a Stripe grant records
    // that Stripe is the authority. Without it a former Apple member who
    // subscribes on the web kept subscription_source 'apple', so Manage sent
    // them to Apple (which has no record) and reconciliation skipped them.
    const updateData: any = { subscription_tier: tier, subscription_source: "stripe" };
    if (subscriptionEnd) {
      updateData.subscription_expires_at = subscriptionEnd;
    }
    // Spread whole, not field-by-field: every key is a projection of the Stripe
    // object, so a redelivery of this event recomputes identical values and the
    // UPDATE is a byte-identical no-op. Stripe retries; this has to tolerate it.
    if (linkage) Object.assign(updateData, linkage);

    // Grant by user_id whenever we have it. `profiles.email` has NO unique
    // constraint, so `.eq("email", …)` could update several rows (case variant,
    // stale unconfirmed signup) and hand a paid tier to the wrong account from
    // one payment. create-pro-checkout now stamps client_reference_id +
    // metadata.user_id; the email path remains only for legacy sessions created
    // before that change, and is logged so the fallback is visible.
    const buyerUserId =
      session.client_reference_id || (session.metadata as any)?.user_id || null;

    if (!buyerUserId) {
      logStep("No user_id on session — falling back to email match", { email: customerEmail });
    }

    // `.select("user_id")` is retained from the upstream fix so the 0-row branch
    // below can still detect a payment that granted nothing — that check matters
    // MORE on the email fallback path, which is exactly where a mismatch happens.
    const updateQuery = supabase.from("profiles").update(updateData);
    const { data: updatedProfiles, error } = buyerUserId
      ? await updateQuery.eq("user_id", buyerUserId).select("user_id")
      : await updateQuery.eq("email", customerEmail).select("user_id");

    if (error) {
      logStep("ERROR updating profile", { error: error.message });
      // Throw so the outer handler rolls back the idempotency row and returns
      // 500 — letting Stripe redeliver once the DB recovers. A silent 200 here
      // permanently loses the entitlement: customer.subscription.updated is a
      // fallback for recurring subscriptions, but one-time passes only fire
      // checkout.session.completed, so there is no second chance.
      await postSlackOpsAlert({
        kind: "custom",
        severity: "critical",
        title: "Subscription — tier not applied after payment captured",
        message: "A subscription checkout captured but the profiles UPDATE (subscription_tier) failed. Stripe will retry; if the issue persists, reconcile manually.",
        fields: {
          session_id: session.id,
          email: customerEmail ?? "(missing)",
          tier: tier ?? "(missing)",
          db_error: error.message,
        },
      });
      throw new Error(`Failed to apply subscription tier '${tier}' for ${customerEmail}: ${error.message}`);
    } else if (!updatedProfiles || updatedProfiles.length === 0) {
      // UPDATE succeeded but matched 0 rows: the Stripe customer email has no
      // matching profile. The user was charged but received no entitlement.
      // customer.subscription.updated also resolves by email, so it will hit
      // the same 0-row result — retrying won't help; ops must reconcile.
      logStep("WARNING: tier update matched 0 profiles — email mismatch", { email: customerEmail, tier });
      await postSlackOpsAlert({
        kind: "custom",
        severity: "critical",
        title: "Subscription tier not granted — no matching profile",
        message: "A customer's checkout completed but no profile matched their Stripe email. They were charged but have no access. Reconcile manually.",
        fields: { email: customerEmail ?? "(missing)", tier: String(tier), session_id: session.id },
      });
    } else {
      logStep("Profile updated with tier", { email: customerEmail, tier, expires: subscriptionEnd });
    }
  }

  // Handle tip checkout completion
  const sessionType = (session.metadata as any)?.type;
  if (sessionType === "tip") {
    const tipJobId = (session.metadata as any)?.job_id;
    const tipperId = (session.metadata as any)?.tipper_id;
    const tipHelperId = (session.metadata as any)?.helper_id;
    if (tipJobId && tipperId) {
      // Idempotency: the notify must fire once per tip, not once per webhook
      // delivery. The UPDATE only matches a still-'pending' row, so a
      // re-delivery flips 0 rows — `.select()` lets us see that and skip the
      // duplicate notification. Without this gate a retried delivery would
      // re-notify the helper of a tip they were already told about.
      const { data: flippedTip, error: tipError } = await supabase
        .from("tips")
        .update({ payment_status: "paid" })
        .eq("job_id", tipJobId)
        .eq("tipper_id", tipperId)
        .eq("stripe_session_id", session.id)
        .eq("payment_status", "pending")
        .select("id");
      if (tipError) {
        logStep("ERROR updating tip status", { error: tipError.message });
        // A captured tip charge whose row never flips to 'paid' leaves the
        // helper unpaid AND un-notified — a money↔ledger divergence, not a
        // benign log line. Await the alert and throw so the outer handler
        // rolls back the idempotency row and returns 500, letting Stripe
        // retry once the DB recovers. A silent return here permanently drops
        // the tip (same mistake that existed in customerSubscriptionUpdated).
        await postSlackOpsAlert({
          kind: "custom",
          severity: "critical",
          title: "Tip payment — status flip failed",
          message: "A tip checkout captured but the tips row was not marked paid, so the helper wasn't notified. Stripe will retry.",
          fields: {
            session_id: session.id,
            job_id: String(tipJobId),
            tipper_id: String(tipperId),
            helper_id: tipHelperId ? String(tipHelperId) : "(missing)",
            db_error: tipError.message,
          },
        });
        throw new Error(`Tip status flip failed for job ${tipJobId}: ${tipError.message}`);
      }
      // Q1344: stamp the tip's PaymentIntent, so a refund or chargeback of it
      // (payment_refunds / disputes are keyed by PaymentIntent) can be matched
      // to the tip and taken off the poster's Spent total (src/lib/posterSpend.ts).
      // Runs on every delivery so a redelivery fills a row an earlier one left
      // unstamped; zero rows is legitimate (already stamped), so no
      // unwrapMutation. A failed write throws and Stripe redelivers.
      const paidTipPi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
      if (paidTipPi) {
        const { error: tipPiErr } = await supabase
          .from("tips")
          .update({ stripe_payment_intent_id: paidTipPi })
          .eq("stripe_session_id", session.id)
          .is("stripe_payment_intent_id", null);
        if (tipPiErr) throw new Error(`Tip PaymentIntent stamp failed for session ${session.id}: ${tipPiErr.message}`);
      }
      // Q1222: a tip is a destination charge, so Stripe already moved it to the
      // Helpr. If the Helpr is on a payout hold now (the Checkout was opened
      // before the hold), the transfer is reversed back to the platform and the
      // tip is re-paid by process-scheduled-payouts once the hold is released.
      // Tips are final (Q781): the poster is never refunded. Runs on EVERY
      // delivery (idempotent), so a redelivery finishes a reversal a failed one
      // began. An unreadable hold or a transient fault throws (Stripe redelivers).
      let heldBack = false;
      if (tipHelperId) {
        const tipPi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
        const { data: tipRows, error: tipReadErr } = await supabase
          .from("tips")
          .select("id, amount")
          .eq("stripe_session_id", session.id)
          .limit(1);
        if (tipReadErr) throw new Error(`Tip read failed for session ${session.id}: ${tipReadErr.message}`);
        const tipId = (tipRows ?? [])[0]?.id as string | undefined;
        // JOB-389: charged to the platform because the Helpr had no working bank. There is no transfer to pull back;
        // the tip is recorded as waiting and sent once they add one.
        if ((session.metadata as { held?: string } | null)?.held === "1") {
          if (!tipId) throw new Error(`Waiting tip for session ${session.id} has no tips row`);
          await recordTipForNoBank(supabase, {
            tipId,
            helperId: String(tipHelperId),
            amountCents: Math.round(Number((tipRows ?? [])[0]?.amount ?? 0) * 100),
            mode: modeFromLivemode(session.livemode),
          });
          logStep("Tip waits for the Helpr's bank", { tipId });
        } else if (tipId && tipPi) {
          const back = await holdBackPaidTip(stripe, supabase, {
            tipId, helperId: String(tipHelperId), paymentIntentId: tipPi, jobId: String(tipJobId), tipperId: String(tipperId),
          });
          // Not `back.kind === …`: the Q343 metadata guard reads any `kind ===` here as session metadata.
          const holdBackKind: string = back.kind;
          // "kept": the hold lifted before the pull-back; heldTipRepay told the Helpr itself.
          heldBack = holdBackKind === "held_back" || holdBackKind === "kept";
          if (heldBack) logStep("Tip for a Helpr on a payout hold held back", { tipId, reversal: (back as { reversalId: string }).reversalId });
        }
      }
      if (heldBack) {
        // The Helpr is told when the re-pay lands, not now.
      } else if (flippedTip && flippedTip.length > 0) {
        // Q2329: the Helpr's notice is trg_notify_helper_tip's ("<Name> tipped you $X"), written by the flip above;
        // this handler used to add a second one. One producer per event.
        logStep("Tip marked as paid", { jobId: tipJobId, tipper: tipperId });
      } else {
        logStep("Tip already paid (duplicate delivery) — skipping notify", { jobId: tipJobId, tipper: tipperId });
      }
    }
  }

  // Handle boost checkout completion — flip the boost flags now
  // that payment captured. Created from create-boost-payment.
  const kind = (session.metadata as any)?.kind;
  // Every metadata.kind a checkout writer sets (create-boost-payment,
  // create-bgc-payment, create-gift-card-checkout, the retired
  // pay-onboarding-fee, and create-payment action "recurring_visit", settled at the top). A paid
  // session carrying any other kind matches no branch below and would be
  // skipped silently — money in, nothing delivered. Alert instead.
  const KNOWN_CHECKOUT_KINDS = new Set(["job_boost", "onboarding_fee", "background_check", "gift_card_purchase", "recurring_visit"]);
  if (typeof kind === "string" && kind !== "" && !KNOWN_CHECKOUT_KINDS.has(kind)) {
    logStep("ERROR: checkout session with unknown metadata.kind — no handler", { kind, sessionId: session.id });
    await postSlackOpsAlert({
      kind: "custom",
      severity: "critical",
      title: "Stripe checkout completed with an unknown kind",
      message: "A checkout session completed with a metadata.kind no webhook branch handles, so nothing was delivered for it. Reconcile manually.",
      fields: {
        session_id: session.id,
        kind,
        amount_total: String(session.amount_total ?? "(unknown)"),
      },
    });
  }
  if (kind === "job_boost") {
    const boostJobId = (session.metadata as any)?.job_id;
    const durationHours = parseInt((session.metadata as any)?.duration_hours || "24", 10);
    if (boostJobId) {
      const now = new Date();
      const expires = new Date(now.getTime() + durationHours * 60 * 60 * 1000);
      // `.select("id")` + a zero-row branch, exactly like the escrow twin below.
      // A null error does NOT mean the write happened, and this is the one boost
      // path where the user actually PAID — both free paths in
      // create-boost-payment already carry this guard.
      //
      // The zero-row case is reachable, not theoretical: create-boost-payment
      // gates only on `status = 'open'` and never stamps `stripe_session_id`,
      // so 20260903055308's delete guard — which keys on that column — does not
      // cover a boost checkout at all. The poster can delete the job (RLS still
      // allows it at unpaid+no-session or abandoned) while the Stripe page is
      // open, and an admin delete bypasses RLS entirely. Without this branch the
      // UPDATE matched zero rows, returned `error: null`, fell through to the
      // `else` and logged "Boost applied" — then the webhook 200-ACKed, which
      // COMMITS the idempotency row, so Stripe's redelivery dedupe-skips and the
      // paid boost is lost permanently with no alert.
      const { data: boostedRows, error: boostError } = await supabase
        .from("jobs")
        .update({
          boosted_at: now.toISOString(),
          boost_expires_at: expires.toISOString(),
          boost_auto_extended: false,
        })
        .eq("id", boostJobId)
        .select("id");
      if (boostError || !boostedRows || boostedRows.length === 0) {
        logStep("ERROR applying boost", {
          error: boostError?.message ?? "matched 0 rows — job deleted mid-checkout",
        });
        // Throw so the outer handler rolls back the idempotency row and returns
        // 500 — letting Stripe redeliver once the DB recovers. A silent 200 here
        // permanently loses the boost: the user paid but it never activates with
        // no retry path. The re-delivered UPDATE is idempotent (sets the same
        // timestamps) so it is safe to retry. A retry cannot fix the job-deleted
        // case, and that is deliberate and matches the escrow handler: the point
        // is that the charge stays visibly unreconciled instead of silently
        // disappearing, so someone refunds it.
        await postSlackOpsAlert({
          kind: "custom",
          severity: "critical",
          title: boostError
            ? "Job boost — activation failed after payment captured"
            : "Job boost — THE JOB IS GONE and the payment was captured",
          message: boostError
            ? "A boost checkout captured but the jobs UPDATE (boosted_at/boost_expires_at) failed. Stripe will retry."
            : "A boost checkout captured but the job row no longer exists, so the boost can never be applied. Refund the charge — Stripe will keep retrying until someone does.",
          fields: {
            session_id: session.id,
            job_id: String(boostJobId),
            duration_hours: String(durationHours),
            db_error: boostError?.message ?? "matched 0 rows",
          },
        });
        throw new Error(
          `Boost activation failed for job ${boostJobId}: ${boostError?.message ?? "matched 0 rows"}`,
        );
      } else {
        logStep("Boost applied", { jobId: boostJobId, expires: expires.toISOString() });
        await recordBoostPayment(session, String(boostJobId), { supabase, logStep });
      }
    }
  }

  // Standalone account-setup-fee checkout (from pay-onboarding-fee, removed
  // 2026-12-24; kept so a past payment's event still settles). It has no
  // job and no escrow, so it never reaches the job-scoped settlement below —
  // hence its own branch, calling the same claim-or-refund.
  if (kind === "onboarding_fee") {
    const feePiId = typeof session.payment_intent === "string"
      ? session.payment_intent
      : (session.payment_intent as any)?.id;
    if (!feePiId) {
      logStep("WARNING: onboarding_fee checkout with no payment_intent", { sessionId: session.id });
    } else {
      await settleOnboardingFee(session, feePiId, { stripe, supabase, logStep });
    }
    return;
  }

  // Handle paid background-check completion — payment captured, so kick
  // off the screening through the existing verification engine. The
  // helper's public badge flips to "verified" via the
  // sync_credential_from_check() trigger once the vendor/admin marks the
  // check passed. Created from create-bgc-payment.
  if (kind === "background_check") {
    const bgcUserId = (session.metadata as any)?.user_id;
    if (!bgcUserId) {
      logStep("WARNING: background_check checkout with no user_id");
    } else {
      // Idempotency: a webhook re-delivery must not create a SECOND credential
      // row, check run, and "started" notification. A helper can only have one
      // background check in flight, so an already-'submitted' credential means
      // this delivery is a duplicate — skip the side-effects. Fail OPEN on a
      // read error (proceed with the insert): a duplicate credential an admin
      // can dedupe is far less harmful than silently dropping a paid check that
      // then never runs.
      const { data: existingBgc, error: existingBgcErr } = await supabase
        .from("helper_credentials")
        .select("id")
        .eq("user_id", bgcUserId)
        .eq("credential_type", "background_check")
        .eq("status", "submitted")
        .limit(1)
        .maybeSingle();
      if (existingBgcErr) {
        logStep("WARNING: bgc idempotency check failed — proceeding (fail open)", { error: existingBgcErr.message, userId: bgcUserId });
      }
      if (existingBgc) {
        logStep("Background check already submitted (duplicate delivery) — skipping", { userId: bgcUserId });
      } else {
        // Mark the public profile flag as pending so the helper (and
        // viewers) see "in progress" immediately after payment.
        const { error: pendErr } = await supabase
          .from("profiles")
          .update({ background_check_status: "pending" })
          .eq("user_id", bgcUserId);
        if (pendErr) logStep("ERROR setting bgc pending", { error: pendErr.message });

        // Record the credential attempt + a check run for the admin queue.
        const { data: cred, error: credErr } = await supabase
          .from("helper_credentials")
          .insert({
            user_id: bgcUserId,
            credential_type: "background_check",
            status: "submitted",
          })
          .select("id")
          .single();
        if (credErr) {
          logStep("ERROR creating bgc credential", { error: credErr.message });
          // The helper PAID for a background check but no credential row was
          // written, so the screening is never queued for the admin/vendor and
          // the badge never clears — paid service, no delivery. Alert ops.
          await postSlackOpsAlert({
            kind: "custom",
            severity: "critical",
            title: "Background check — credential not recorded",
            message: "A helper's background-check payment captured but the helper_credentials row failed to write, so the check was never queued. Reconcile manually.",
            fields: { session_id: session.id, user_id: String(bgcUserId), db_error: credErr.message },
          });
          // Throw so the outer handler rolls back the idempotency row and returns
          // 500 — letting Stripe retry once the DB recovers. A silent 200 here
          // commits the dedupe row permanently: the paid check is never queued
          // and the user never receives the confirmation notification (moved into
          // the success path below). The retry re-enters the else branch because
          // existingBgc finds nothing (the INSERT failed), and re-attempts the
          // credential creation cleanly.
          throw new Error(`Background check credential insert failed for user ${bgcUserId}: ${credErr.message}`);
        } else if (cred) {
          const { error: checkErr } = await supabase
            .from("verification_checks")
            .insert({
              credential_id: cred.id,
              user_id: bgcUserId,
              vendor: "manual",
              check_type: "background",
              status: "initiated",
            });
          if (checkErr) {
            logStep("ERROR creating bgc check", { error: checkErr.message });
            // Credential row exists but the check run didn't — the admin queue
            // won't surface it, so the paid screening stalls silently. Alert ops.
            // Don't throw: a retry would see existingBgc (status='submitted') and
            // skip the else branch, so there is no clean Stripe-retry path here.
            // Ops must manually create the verification_checks row.
            await postSlackOpsAlert({
              kind: "custom",
              severity: "critical",
              title: "Background check — check run not created",
              message: "A background-check credential was recorded but its verification_checks run failed to write, so it won't appear in the admin queue. Reconcile manually.",
              fields: { session_id: session.id, user_id: String(bgcUserId), credential_id: String(cred.id), db_error: checkErr.message },
            });
          }

          // Notify only on confirmed credential creation. Previously this ran
          // unconditionally so the user received "Background check started" even
          // when the credential INSERT had just failed and we threw above.
          await insertNotifications(supabase, {
            user_id: bgcUserId,
            title: "Background check started",
            message:
              "Thanks! Your payment went through and your background check is in progress. We'll add your Background-Checked badge as soon as it clears.",
            // `verified` — this is a credential/verification event about the
            // reader's own account, and it is the type the notification centre
            // already draws a shield for. `success` mapped it to `work_status`
            // ("Helpr status update"), so muting job progress muted it.
            type: "verified",
            link: "/profile",
          });
          logStep("Background check initiated", { userId: bgcUserId });
        }
      }
    }
  }

  // Handle a directed gift card — the donor's card just captured, so
  // MINT the prepaid credit now. The webhook (service-role) is the only path
  // that MINTS a gift_card from nothing; the client mint path was removed so
  // a recipient can never fabricate or inflate a credit. (This said "the ONLY
  // writer of gift_cards" until 2026-09-10 — five other writers MUTATE
  // existing rows: claim-gift-card, checkoutSessionExpired, and the
  // redeem/restore RPCs plus the deletion anonymisers. The security clause
  // still holds — those RPCs are revoked from anon and authenticated — but
  // "the ONLY writer" is what would stop the next auditor enumerating them.) Everything needed to mint rides in the
  // session metadata set by create-gift-card-checkout.
  if (kind === "gift_card_purchase") {
    const donorId = (session.metadata as any)?.donor_id as string | undefined;
    // The recipient is another member (or a friend by email): "First L.", never the donor's last name (Q2292).
    const donorName = memberDisplayName((session.metadata as any)?.donor_name as string | undefined, "Someone");
    const recipientEmail = ((session.metadata as any)?.recipient_email as string | undefined)?.trim().toLowerCase();
    const amountCents = parseInt((session.metadata as any)?.amount_cents || "0", 10);
    const giftCategory = ((session.metadata as any)?.category as string | undefined) || "Any";
    const giftMessage = ((session.metadata as any)?.message as string | undefined) || null;
    // Presentation only: which occasion the sender picked and which card art
    // they chose. Empty string → null so an older client that never sends
    // these doesn't write "" and make "no occasion" look like a real choice.
    const giftOccasion = ((session.metadata as any)?.occasion as string | undefined) || null;
    const giftDesignId = ((session.metadata as any)?.design_id as string | undefined) || null;
    const giftCardPiId = typeof session.payment_intent === "string"
      ? session.payment_intent
      : (session.payment_intent as any)?.id;

    if (!donorId || !recipientEmail || !Number.isFinite(amountCents) || amountCents <= 0) {
      logStep("WARNING: gift_card_purchase checkout missing required metadata", {
        donorId, recipientEmail, amountCents,
      });
      // A captured donation charge that can't be minted (bad/missing metadata)
      // is money in with no credit out — a real ledger divergence. Alert ops
      // instead of only logging, or the gift silently vanishes.
      await postSlackOpsAlert({
        kind: "custom",
        severity: "critical",
        title: "Gift card donation — unmintable (bad metadata)",
        message: "A donor's gift charge captured but the session metadata was missing/invalid, so no credit could be minted. Reconcile manually.",
        fields: {
          session_id: session.id,
          donor_id: donorId ?? "(missing)",
          recipient_email: recipientEmail ?? "(missing)",
          amount_cents: String(amountCents),
        },
      });
    } else {
      // Idempotency: a webhook re-delivery must not double-mint. The credit is
      // keyed to this checkout session, so skip if one already exists. A FAILED
      // read here must fail closed — falling through to the insert on a transient
      // DB error would double-mint on the retried delivery (money from nothing).
      const { data: existing, error: existErr } = await supabase
        .from("gift_cards")
        .select("id, payment_status")
        .eq("stripe_session_id", session.id)
        .maybeSingle();
      if (existErr) {
        logStep("ERROR checking existing gift card — aborting mint (fail closed)", { error: existErr.message, sessionId: session.id });
        // Await the alert before throwing: the outer handler rolls back the
        // idempotency row and returns 500, which triggers Stripe's retry schedule.
        // A plain `return` would commit the row (200 OK) so Stripe never retries
        // and the donor's captured charge permanently loses its credit — money in,
        // no gift out. Throwing is the only path that lets Stripe re-deliver.
        await postSlackOpsAlert({
          kind: "custom",
          severity: "critical",
          title: "Gift card mint — idempotency check failed",
          message: "Couldn't verify whether this gift was already minted, so the mint was skipped to avoid a double-credit. Returning 500 so Stripe retries; if it keeps failing, reconcile manually.",
          fields: { session_id: session.id, donor_id: donorId, recipient_email: recipientEmail, db_error: existErr.message },
        });
        throw new Error(`gift_cards idempotency check failed for session ${session.id}: ${existErr.message}`);
      }

      // A row for this session now exists BEFORE payment: create-gift-card-checkout
      // pre-registers it payment_status='pending' so a lost webhook leaves
      // something queryable. So "a row exists" is no longer the same question as
      // "this gift was already minted" — only payment_status='paid' means minted.
      // A 'pending' row is the pre-registration waiting to be completed.
      if (existing && existing.payment_status === "paid") {
        logStep("gift_card_purchase already minted for session — skipping", { sessionId: session.id });
      } else {
        // Resolve the recipient's account if the named email already belongs to
        // a Helpr user. Otherwise recipient_id stays null and the credit is
        // claimed via the emailed token when they sign up / sign in.
        //
        // SECURITY: only auto-bind to an account whose email is CONFIRMED.
        // profiles.email is trigger-seeded from auth.users.email at signup —
        // which exists even for an UNCONFIRMED signup — so binding on the
        // profile match alone lets an attacker who knows the target address
        // pre-register it (unconfirmed) and have a directed gift auto-attach to
        // their account, bypassing the claim flow's email-ownership check. By
        // requiring email_confirmed_at we prove the account owns the address;
        // an unconfirmed match falls through to recipient_id=null and must go
        // through claim-gift-card (which matches the caller's confirmed JWT
        // email), so nothing is lost — just no instant in-app bind.
        const { data: recipientProfile, error: profileErr } = await supabase
          .from("profiles")
          .select("user_id")
          .eq("email", recipientEmail)
          .maybeSingle();
        if (profileErr) {
          // Fails safe (no match → unbound → claimable via token), but never
          // drop the error silently — log it so a transient lookup outage that
          // suppresses the instant in-app bind is visible.
          logStep("WARNING: recipient profile lookup failed — leaving unbound (claim required)", { recipientEmail, error: profileErr.message });
        }
        const candidateId = (recipientProfile?.user_id as string | undefined) ?? null;
        let recipientId: string | null = null;
        if (candidateId) {
          const { data: authUser, error: authErr } = await supabase.auth.admin.getUserById(candidateId);
          if (authErr) {
            // Can't verify ownership → fail closed on the auto-bind (don't risk
            // binding to an unconfirmed impostor). The gift still mints; the
            // real recipient claims it via the emailed token.
            logStep("WARNING: couldn't verify recipient email confirmation — leaving unbound", { candidateId, error: authErr.message });
          } else if (authUser?.user?.email_confirmed_at) {
            recipientId = candidateId;
          } else {
            logStep("gift_card_purchase: matched profile email is unconfirmed — not auto-binding (claim required)", { recipientEmail });
          }
        }

        // 32 bytes of CSPRNG entropy → the claim link's bearer token.
        const tokenBytes = new Uint8Array(32);
        crypto.getRandomValues(tokenBytes);
        const claimToken = Array.from(tokenBytes, (b) => b.toString(16).padStart(2, "0")).join("");

        const mintRow = {
          donor_id: donorId,
          recipient_id: recipientId,
          recipient_email: recipientEmail,
          amount: amountCents / 100,
          status: "sent",
          payment_status: "paid",
          category: giftCategory,
          message: giftMessage,
          occasion: giftOccasion,
          design_id: giftDesignId,
          claim_token: claimToken,
          stripe_session_id: session.id,
          stripe_payment_intent_id: giftCardPiId ?? null,
        };

        // UPSERT keyed on stripe_session_id: complete the pre-registered pending
        // row if one is there, insert if it is not. Written as update-or-insert
        // rather than PostgREST's .upsert({ onConflict: "stripe_session_id" })
        // ON PURPOSE. gift_cards_stripe_session_id_unique_idx is a PARTIAL index
        // — `CREATE UNIQUE INDEX ... (stripe_session_id) WHERE (stripe_session_id
        // IS NOT NULL)` — and Postgres will only infer a partial index when the
        // conflict target repeats its predicate. Verified against prod: a plain
        // `ON CONFLICT (stripe_session_id)` against this table fails outright
        // with "there is no unique or exclusion constraint matching the ON
        // CONFLICT specification", and only `ON CONFLICT (stripe_session_id)
        // WHERE stripe_session_id IS NOT NULL` succeeds — a predicate PostgREST
        // cannot emit. So the ON CONFLICT form would not merely be slower here,
        // it would throw on every gift. This form leaves that unique index as
        // the real double-mint guard: the insert branch still collides on it.
        const { data: minted, error: mintErr } = existing
          ? await supabase
            .from("gift_cards")
            .update(mintRow)
            .eq("id", existing.id)
            // Only a row still 'pending' may be completed. If a concurrent
            // delivery already flipped it to 'paid', this matches zero rows and
            // we must NOT re-notify or re-email.
            .eq("payment_status", "pending")
            .select("id, expires_at")
          : await supabase.from("gift_cards").insert(mintRow).select("id, expires_at");

        if (mintErr) {
          logStep("ERROR minting gift card", { error: mintErr.message, sessionId: session.id });
          // A captured charge with no credit row is a real money↔ledger divergence.
          // Await the alert before throwing so ops is paged even if the function
          // terminates quickly. The throw propagates to the outer webhook handler,
          // which rolls back the idempotency row and returns 500 — Stripe retries
          // once the DB recovers, the idempotency check finds no dedupe row, the
          // existing-credit check finds no row, and the mint re-runs cleanly.
          // Without the throw Stripe 200-ACKs and the gift is permanently undelivered
          // (same failure mode that existErr guards against above).
          await postSlackOpsAlert({
            kind: "custom",
            severity: "critical",
            title: "Gift card mint failed — Stripe will retry",
            message: "A donor's gift charge captured but the gift_cards row was not written. Returning 500 so Stripe retries; if retries exhaust, reconcile manually.",
            fields: {
              session_id: session.id,
              donor_id: donorId,
              recipient_email: recipientEmail,
              amount_cents: String(amountCents),
              db_error: mintErr.message,
            },
          });
          throw new Error(`gift_cards insert failed for session ${session.id}: ${mintErr.message}`);
        } else if (!minted || minted.length === 0) {
          // A null `error` is not a write. Zero rows on the update branch means
          // the pre-registered row was completed by a concurrent delivery
          // between our read and our write — the gift IS minted, just not by us,
          // so the notification and the claim email have already gone out. The
          // one thing we must not do is send them twice.
          logStep("gift_card_purchase: pending row completed by a concurrent delivery — skipping notify/email", { sessionId: session.id });
        } else {
          logStep("Gift card minted", { sessionId: session.id, recipientEmail, amountCents });

          // In-app notify an already-registered recipient right away.
          if (recipientId) {
            await insertNotifications(supabase, {
              user_id: recipientId,
              // FTU-1348 / FTU-0569: "gift card", the full brand name, no "!".
              title: "You received a Louisiana Helpr gift card",
              message: `${donorName} sent you a ${exactDollars(amountCents)} gift card to use on any job. Tap to claim it.`,
              type: "payment",
              // `&user=` names the SUBJECT, the donor (Q139): the Q137 seed
              // boundary reads it, so a seed donor never notifies a real
              // recipient. Nothing on /profile reads `user`. `show=received` opens
              // the cards sent to the viewer, not the send-a-gift form above them.
              link: `/profile?tab=gift_card&show=received&user=${donorId}`,
            });
          }

          // Email the named address — the claim link both onboards a
          // brand-new recipient and doubles as a receipt for a registered one —
          // UNLESS the donor is a seed (test) account and the recipient is not
          // (Q139: test data never notifies a real person). The gift itself is
          // minted either way; only the email is withheld.
          // F497 (audit 11-10): the email states the credit's term. MON-1123-01: expires_at is always NULL
          // (no default, trg_gift_cards_never_expire, migration 20261123090716), so the email says it never expires.
          const expiresAt = (minted[0] as { expires_at?: string | null }).expires_at ?? null;
          const seedGate = await giftEmailCrossesSeedBoundary(supabase, donorId, recipientId);
          if (seedGate.checkFailed) {
            // Fails closed, and loudly: a withheld gift email to a REAL
            // recipient must be re-sent by hand once the check answers again.
            await postSlackOpsAlert({
              kind: "custom",
              severity: "critical",
              title: "Gift card email withheld: the seed-boundary check failed",
              message: "The gift was minted but its email was NOT sent, because the seed-boundary check could not answer (it fails closed). Re-send it by hand if the donor is a real account.",
              fields: { session_id: session.id, donor_id: donorId, recipient_email: recipientEmail, error: seedGate.checkFailed },
            });
          } else if (seedGate.crosses) {
            logStep("gift_card_purchase: seed donor, real recipient — email not sent (Q137)", { sessionId: session.id, donorId });
          } else {
            const emailed = await sendGiftCardEmail(supabase, {
              recipientEmail,
              donorName,
              amountCents,
              message: giftMessage,
              claimToken,
              expiresAt,
              // FTU-1350: the card the sender picked shows in the email too.
              occasion: giftOccasion,
              designId: giftDesignId,
            });
            if (!emailed) logStep("WARNING: gift card email not sent", { recipientEmail, sessionId: session.id });
          }
        }
      }
    }
  }

  // Gift card — partial (difference) payment completed. The recipient's
  // gift was RESERVED against this job (create-payment's gift card branch); their
  // card just covered the shortfall, so consume the reservation now. Idempotent:
  // the UPDATE only matches a still-'reserved' row, so a webhook re-delivery is
  // a no-op. The generic job block below sets payment_status → "escrow" and
  // stores the difference PI, which is all the payout path needs (it detects
  // gift card funding via this redeemed credit and pays the helper from the platform
  // balance, not from the difference PI).
  const giftCardId = (session.metadata as any)?.gift_card_id as string | undefined;
  // Q1419: whether THIS delivery consumed the reserved gift, so the
  // duplicate-funding branch below can put it back if the job turns out to be
  // funded already (the gift must not stay spent on a job it did not pay for).
  let giftConsumedHere = false;
  // Q1981: set when the zero-row consume below found the job already funded by
  // ANOTHER PaymentIntent, so it neither re-claimed the gift nor paged. If the
  // escrow write then funds the job after all (the other payment failed in
  // between), the underfunded page and hold run there instead.
  let giftSkippedFundedElsewhere: { status: string; jobId: string | null } | null = null;
  // Q1876 follow-up (lh-money-escrow re-review of 2cd90f553, #1): a bank checkout D1
  // whose first delivery consumed the gift and then threw is retried by
  // Stripe for days. If D1's debit bounced meanwhile, return_bounced_gift_card
  // gave the gift back and the poster may have reserved it again for a new
  // checkout D2; D1's retry would then spend D2's reservation on a payment
  // that failed. So a BANK checkout that is no longer the job's current one
  // (another session is stamped, or none is: the bounce or an expiry cleared
  // it) asks Stripe whether its payment failed, and if it did, leaves the
  // reservation alone AND stops: a checkout whose payment failed has nothing
  // to write to the job. Stamping its dead PaymentIntent on the job would
  // hide a newer bank checkout's PaymentIntent from paymentIntentSucceeded
  // (which finds the job by it), or send a funded job to the duplicate-funding
  // refund of a PaymentIntent with no charge (review of b837455eb, #1). A CARD checkout (session paid) is never skipped:
  // its money is captured, and a stale-but-paid D1 must still consume the
  // gift it was priced against (the Q1417 race; the duplicate-funding branch
  // below puts the gift back if the job turns out to be funded already).
  let staleBouncedCheckout = false;
  let staleJobHasSession = true;
  const staleJobId = (session.metadata as any)?.job_id as string | undefined;
  // Q1980 (lh-money-escrow@b837455eb#1): EVERY job checkout, not only a gift
  // shortfall: a plain bank checkout D1 retried after its debit bounced and the
  // poster opened D2 stamped D1's dead PaymentIntent over D2's. Same scope as
  // the job write below (not a tip, not a boost).
  if (staleJobId && session.payment_status !== "paid" && sessionType !== "tip" && kind !== "job_boost") {
    const { data: currentJob, error: currentJobErr } = await supabase
      .from("jobs")
      .select("stripe_session_id, payment_status")
      .eq("id", staleJobId)
      .maybeSingle();
    if (currentJobErr) {
      throw new Error(`jobs read failed before a gift consume for session ${session.id}: ${currentJobErr.message}`);
    }
    const cj = currentJob as { stripe_session_id?: string | null; payment_status?: string | null } | null;
    // No session on the job counts as not current too: the failed-payment
    // check below is the real gate (review of b837455eb, #3).
    const notCurrent = !!cj && cj.stripe_session_id !== session.id;
    staleJobHasSession = !!cj?.stripe_session_id;
    const sessionPi = typeof session.payment_intent === "string"
      ? session.payment_intent
      : (session.payment_intent as any)?.id as string | undefined;
    if (notCurrent && sessionPi) {
      // A Stripe error throws: the retry asks again rather than guessing.
      const sessionPiRow = await stripe.paymentIntents.retrieve(sessionPi);
      staleBouncedCheckout = sessionPiRow?.status === "requires_payment_method" || sessionPiRow?.status === "canceled";
    }
  }
  if (giftCardId && staleBouncedCheckout) {
    logStep("Completion of a bank checkout whose payment failed and that is no longer the job's current one — nothing recorded, gift left as it is", {
      giftCardId, sessionId: session.id, jobId: staleJobId ?? null,
    });
    // Review of b837455eb (#2): if the first delivery threw before its
    // consume, the gift is still 'reserved' on this job, the bounce's return
    // answered not_consumed, and nothing else frees it if the poster walks
    // away. Say so when no newer checkout holds it (best-effort read: the
    // skip itself is already decided).
    const { data: heldGift, error: heldGiftErr } = await supabase
      .from("gift_cards")
      .select("status, job_id")
      .eq("id", giftCardId)
      .maybeSingle();
    if (heldGiftErr) {
      logStep("WARN: could not read the gift after skipping a failed bank checkout — no page sent", { giftCardId, error: heldGiftErr.message });
    }
    const hg = heldGift as { status?: string | null; job_id?: string | null } | null;
    if (!staleJobHasSession && hg?.status === "reserved" && hg.job_id === staleJobId) {
      await postSlackOpsAlert({
        kind: "custom",
        severity: "warning",
        title: "Gift card still reserved on a job whose bank payment failed",
        message: "A bank checkout's payment failed and its completion was redelivered after a newer checkout took over (or none is open). The gift was never consumed and is still reserved on this job. If the poster does not pay again, un-reserve it (status 'sent', job_id NULL) so they can use it.",
        fields: { session_id: session.id, gift_card_id: giftCardId, job_id: staleJobId ?? null },
        oncePerDayKey: `gift-reserved-bounced:${giftCardId}`,
      });
    }
    return;
  } else if (staleBouncedCheckout) {
    // Q1980: no gift, same rule: a checkout whose payment failed and that is
    // no longer the job's current one writes nothing to the job.
    logStep("Completion of a bank checkout whose payment failed and that is no longer the job's current one — nothing recorded", {
      sessionId: session.id, jobId: staleJobId ?? null,
    });
    return;
  } else if (giftCardId) {
    const consumeJobId = (session.metadata as any)?.job_id as string | undefined;
    let consumeQ = supabase
      .from("gift_cards")
      .update({ status: "redeemed", redeemed_at: new Date().toISOString() })
      .eq("id", giftCardId)
      .eq("status", "reserved");
    // Q1417 review nit: a gift reserved for ANOTHER job is never consumed by
    // this job's difference payment (redeem_gift_card stamps job_id on reserve).
    if (consumeJobId) consumeQ = consumeQ.eq("job_id", consumeJobId);
    const { data: consumed, error: consumeErr } = await consumeQ
      // …and still FUNDED. `revoke_gift_card_for_refund` revokes reserved rows
      // (nothing has moved for them yet) by setting payment_status='refunded'
      // and leaving `status` alone. A shortfall Checkout Session lives ~24h, so
      // a chargeback can land while the recipient is mid-payment; without this
      // the reservation would still be consumed, the job would flip to escrow,
      // and release-payout would pay the helper from the platform balance —
      // silently, because the revocation had already reported success.
      // The zero-row branch below is the correct outcome when that happens.
      .eq("payment_status", "paid")
      .select("id")
      .maybeSingle();
    if (consumeErr) {
      logStep("ERROR consuming reserved gift card", { error: consumeErr.message, giftCardId });
      // Await the alert before throwing so it fires reliably; the throw rolls
      // back the idempotency row and returns 500, letting Stripe retry once
      // the DB recovers. A plain return here commits the dedupe row — the
      // credit stays 'reserved' forever (unusable on another job) with no
      // retry path, and the shortfall charge has no matching redeemed record.
      await postSlackOpsAlert({
        kind: "custom",
        severity: "critical",
        title: "Gift card difference payment — credit not consumed",
        message: "A recipient paid the shortfall on a reserved gift but gift_cards was not flipped to redeemed. Stripe will retry; if it persists, reconcile manually.",
        fields: { session_id: session.id, gift_card_id: giftCardId, db_error: consumeErr.message },
      });
      throw new Error(`gift_cards status flip failed for session ${session.id}: ${consumeErr.message}`);
    } else if (!consumed) {
      // Q1417 (lh-money-escrow review, 2026-10-06): zero rows is NOT always a
      // redelivery. On a shortfall re-tap create-payment expires the old
      // difference session D1 and re-reserves the gift; if D1's expiry webhook
      // lands mid-request it can find the job unpaid with no session stamped
      // and un-reserve the gift to 'sent' before D2 is stamped. Paying D2 then
      // matched nothing here, the job still went to escrow below, and the gift
      // stayed spendable: the platform funded the gift part twice. So read the
      // gift: already redeemed on THIS job is the harmless redelivery; still
      // spendable and free (or tied to this job) is reclaimed for this job;
      // anything else means the job is funded by the difference alone, which
      // ops must see.
      const giftJobId = (session.metadata as any)?.job_id as string | undefined;
      const { data: gift, error: giftReadErr } = await supabase
        .from("gift_cards")
        .select("id, status, job_id, payment_status")
        .eq("id", giftCardId)
        .maybeSingle();
      if (giftReadErr) {
        throw new Error(`gift_cards read failed after a zero-row consume for session ${session.id}: ${giftReadErr.message}`);
      }
      const g = gift as { status?: string; job_id?: string | null; payment_status?: string } | null;
      if (g?.status === "redeemed" && giftJobId && g.job_id === giftJobId) {
        logStep("Reserved gift card already consumed for this job — skipping", { giftCardId });
      } else {
        let reclaimed = false;
        let bouncedRedelivery = false;
        const reclaimable =
          !!giftJobId &&
          (g?.status === "sent" || g?.status === "available") &&
          g?.payment_status === "paid" &&
          (g.job_id == null || g.job_id === giftJobId);
        // Q1876 (lh-money-escrow review of 6b06413c7, #5): only the job's OWN
        // current checkout may re-claim. A bank-debit bounce returns the gift
        // to 'sent' (return_bounced_gift_card) and clears the job's session; a
        // late redelivery of that bounced session's completion would otherwise
        // find the gift spendable and spend it again on a job nobody funded.
        let sessionIsJobs = false;
        // Q1981 (lh-money-escrow review of 4ec0dea84, #3): a redelivery of a
        // DUPLICATE checkout whose first delivery consumed the gift, was
        // refunded, put the gift back to 'sent' and then failed its ledger
        // write. The job is funded by another PaymentIntent and this payment
        // is refunded below (duplicate-funding branch), so the gift is not
        // this job's to re-claim and the job is not underfunded: re-claiming
        // re-spent it (a spurious Q1417 page) and the else branch paged a
        // false CRITICAL and held a funded job's payout.
        let fundedElsewhere = false;
        if (giftJobId) {
          const { data: jobRow, error: jobReadErr } = await supabase
            .from("jobs")
            .select("stripe_session_id, payment_status, stripe_payment_intent_id")
            .eq("id", giftJobId)
            .maybeSingle();
          if (jobReadErr) {
            throw new Error(`jobs read failed before a gift re-claim for session ${session.id}: ${jobReadErr.message}`);
          }
          const jr = jobRow as { stripe_session_id?: string | null; payment_status?: string | null; stripe_payment_intent_id?: string | null } | null;
          const thisPi = typeof session.payment_intent === "string"
            ? session.payment_intent
            : (session.payment_intent as any)?.id as string | undefined;
          // Funded: a status the escrow write below would NOT overwrite
          // (its filter takes null, unpaid, failed and abandoned only).
          fundedElsewhere = !!jr?.stripe_payment_intent_id && !!thisPi &&
            jr.stripe_payment_intent_id !== thisPi &&
            jr.payment_status != null && !["unpaid", "failed", "abandoned"].includes(jr.payment_status);
          if (reclaimable) {
            sessionIsJobs = !fundedElsewhere && jr?.stripe_session_id === session.id;
            bouncedRedelivery = !sessionIsJobs && jr?.payment_status === "failed";
          }
        }
        if (reclaimable && sessionIsJobs) {
          const { data: reclaimRow, error: reclaimErr } = await supabase
            .from("gift_cards")
            .update({ status: "redeemed", redeemed_at: new Date().toISOString(), job_id: giftJobId })
            .eq("id", giftCardId)
            .in("status", ["sent", "available"])
            .eq("payment_status", "paid")
            .or(`job_id.is.null,job_id.eq.${giftJobId}`)
            .select("id")
            .maybeSingle();
          if (reclaimErr) {
            throw new Error(`gift_cards reclaim failed for session ${session.id}: ${reclaimErr.message}`);
          }
          reclaimed = !!reclaimRow;
        }
        if (reclaimed) {
          giftConsumedHere = true;
          logStep("Gift card un-reserved mid-checkout was re-claimed for this job", { giftCardId, sessionId: session.id });
          await postSlackOpsAlert({
            kind: "custom",
            severity: "warning",
            title: "Gift card re-claimed on a difference payment (Q1417 race)",
            message: "The shortfall was paid after the gift had been un-reserved by an expired checkout. The gift was re-claimed for this job, so nothing was spent twice. No action needed unless this repeats.",
            fields: { session_id: session.id, gift_card_id: giftCardId, job_id: giftJobId ?? null },
          });
        } else if (bouncedRedelivery) {
          logStep("Completion of a bounced bank checkout redelivered — its gift was returned; not re-claimed", {
            giftCardId, sessionId: session.id, giftJobId: giftJobId ?? null,
          });
        } else if (fundedElsewhere) {
          giftSkippedFundedElsewhere = { status: g?.status ?? "missing", jobId: g?.job_id ?? null };
          logStep("Gift not consumed: the job is already funded by another payment, so this one is refunded below", {
            giftCardId, sessionId: session.id, giftStatus: g?.status ?? "missing", giftJobId: g?.job_id ?? null,
          });
        } else {
          logStep("ERROR: difference paid but the gift could not be consumed — job funded by the difference only", {
            giftCardId, sessionId: session.id, giftStatus: g?.status ?? "missing", giftJobId: g?.job_id ?? null,
          });
          // Q1491 (lh-money-escrow review of Q1417 #2): the job still goes to
          // escrow below, so hold its payout until an admin reconciles it:
          // refuse_payout_claim_while_held refuses every payout claim on a job
          // in job_payout_holds. Fail closed: a hold that did not land throws,
          // so Stripe retries rather than the job paying out unreconciled.
          if (giftJobId) {
            // No .select(): zero rows is legitimate here (ignoreDuplicates:
            // a redelivery finds the hold already placed), and the error is
            // checked; the trigger reads the row, not this write's answer.
            const { error: holdErr } = await supabase
              .from("job_payout_holds")
              .upsert(
                { job_id: giftJobId, reason: `Q1491: gift card difference payment ${session.id} — gift ${giftCardId} was not reserved for this job (${g?.status ?? "missing"})` },
                { onConflict: "job_id", ignoreDuplicates: true },
              );
            if (holdErr) {
              await postSlackOpsAlert({
                kind: "custom",
                severity: "critical",
                title: "Gift card difference payment — job underfunded, payout hold FAILED",
                message: "The job is funded by the difference alone and its payout hold could not be written. Stripe will retry this event.",
                fields: { session_id: session.id, gift_card_id: giftCardId, job_id: giftJobId, db_error: holdErr.message },
              });
              throw new Error(`job_payout_holds insert failed for session ${session.id}: ${holdErr.message}`);
            }
          }
          await postSlackOpsAlert({
            kind: "custom",
            severity: "critical",
            title: "Gift card difference payment — job underfunded",
            message: giftJobId
              ? "A recipient paid the shortfall but the gift it was meant to sit beside was not reserved for this job any more (spent elsewhere, revoked or missing). The job is funded by the difference alone, and its payout is ON HOLD (job_payout_holds). Reconcile, then release it in the SQL editor: select public.admin_release_job_payout_hold('<job_id>');"
              : "A recipient paid the shortfall but the gift it was meant to sit beside was not reserved for this job any more (spent elsewhere, revoked or missing). The session names no job, so the difference payment is unapplied (no job was funded and nothing can pay out): refund it or apply it by hand.",
            fields: {
              session_id: session.id,
              gift_card_id: giftCardId,
              job_id: giftJobId ?? null,
              gift_status: g?.status ?? "missing",
              gift_payment_status: g?.payment_status ?? null,
              gift_job_id: g?.job_id ?? null,
            },
          });
        }
      }
    } else {
      giftConsumedHere = true;
      logStep("Reserved gift card consumed on difference payment", { giftCardId, sessionId: session.id });
    }
  }

  // Store payment intent ID on the job.
  // Skip for tip and job_boost checkouts — they embed job_id in metadata
  // for their own handlers above, but their Stripe payment intents must NOT
  // overwrite the job's escrow PI or flip payment_status to "escrow".
  const jobId = (session.metadata as any)?.job_id;
  const piId = typeof session.payment_intent === "string"
    ? session.payment_intent
    : (session.payment_intent as any)?.id;

  if (jobId && piId && sessionType !== "tip" && kind !== "job_boost") {
    // ME-046: only move the job to "escrow" when Stripe has actually captured the
    // money. For async payment methods (ACH / US bank account) session.payment_status
    // is "unpaid" here — the bank debit is initiated but not yet settled. Setting
    // "escrow" unconditionally broke ACH: the failure handler's state precondition
    // (.or("payment_status.is.null,payment_status.eq.unpaid")) cannot revert a job
    // already in "escrow", so a bounced ACH left the job permanently stuck in
    // "escrow" with no captured funds, and any payout attempt would drain the
    // platform balance. paymentIntentSucceeded sets "escrow" when the PI eventually
    // succeeds (days later for ACH); paymentIntentPaymentFailed handles the bounce.
    const isAsyncPayment = session.payment_status !== "paid";
    const updateData: any = {
      stripe_payment_intent_id: piId,
      // Sync (card/Link): capture escrow status immediately.
      // Async (ACH): money is not captured yet — leave payment_status alone until
      // payment_intent.succeeded confirms capture. Do NOT clear stripe_session_id
      // here: void-cancelled-payments treats a null session_id on an unpaid open
      // job as "no checkout session ever started" and marks it abandoned within
      // 1h — killing a live ACH job mid-debit-settlement.
      // paymentIntentPaymentFailed instead checks the session status from Stripe
      // directly: if session.status !== "open", the poster cannot retry on the
      // same page and is notified immediately.
      ...(!isAsyncPayment ? { payment_status: "escrow" } : {}),
    };
    // Q343: a `metadata.repay === "true"` branch used to flip the job straight
    // to payout_pending here. No checkout creator ever wrote that key (0 of the
    // 8 checkout.sessions.create calls in supabase/functions), so it was dead;
    // and a live one would schedule a payout from a webhook alone. Removed;
    // src/test/checkoutMetadataKeysAreWritten.test.ts fails if this handler
    // branches on a metadata key no creator writes.

    // Race-safe tax recording: the payment_intent.succeeded handler also writes
    // sales_tax_amount, but Stripe does not guarantee delivery order — if
    // payment_intent.succeeded fires FIRST it finds no job (stripe_payment_intent_id
    // not set yet), 200-ACKs, and the dedupe row is committed permanently, so tax
    // is never retried. Recording tax here ensures at least one of the two handlers
    // captures it regardless of delivery order. Errors are non-fatal: a Stripe API
    // hiccup only delays tax recording until payment_intent.succeeded fires (if it
    // fires after this event, which is the common case).
    try {
      // Q2152 (lh-money-escrow review of 461a6b724 #2): the PaymentIntent's
      // amount_details.tax is not returned by the pinned API version
      // (2025-08-27.basil: AmountDetails has only `tip`, stripe@18.5.0's types;
      // it went GA in 2025-10-29.clover), so this used to write nothing and the
      // insert-time ESTIMATE stood. The Checkout Session in hand carries the tax
      // the page charged (total_details.amount_tax): that is Stripe's figure.
      // The PI field stays a fallback for a newer API version. A gift
      // difference session prices its one line non-taxable on purpose
      // (create-payment; docs/OPEN.md Q441), so its $0 is not the job's tax and
      // the estimate stays, as before.
      let taxPi: Stripe.PaymentIntent | null = null;
      try {
        taxPi = await stripe.paymentIntents.retrieve(piId);
      } catch (piErr) {
        logStep("WARN: PI retrieve failed in checkout handler — tax read from the session only", { piId, error: String(piErr) });
      }
      // Q2083 (b): a job taxed at the job address carries its tax as its own
      // line (automatic_tax off): sessionJobTaxCents reads that figure.
      // Q1728: a gift shortfall taxed at the job site (its own "Sales tax" line, owner 11-03 "charge the tax
      // on the card") carries the job's whole tax, so it is recorded like any other taxed job.
      const jobSiteTaxed = String((session.metadata as any)?.[JOB_TAX_CALC_KEY] ?? "").startsWith("taxcalc_");
      const sessionTaxForJob = (session.metadata as any)?.gift_card_id && !jobSiteTaxed ? undefined : (sessionJobTaxCents(session as any) ?? undefined);
      const piTaxCents = (taxPi?.amount_details as any)?.tax?.total_tax_amount;
      // `> 0` here would never let a genuine $0 clear the estimate written at
      // insert time — and $0 is the normal outcome, since only assembly labor
      // is taxable. Write whenever Stripe HAS a number; skip only when the
      // field is absent, which means "no information", not "zero".
      const taxCents = typeof sessionTaxForJob === "number" ? sessionTaxForJob : piTaxCents;
      if (typeof taxCents === "number") {
        updateData.sales_tax_amount = taxCents / 100;

        // ...and the RATE, derived from what Stripe actually charged rather
        // than from our own parish table.
        //
        // `sales_tax_amount` has been Stripe-sourced here for a while, but
        // `sales_tax_rate` was still the ESTIMATE written at insert time from
        // `parish_tax_rates` — so a job could carry Stripe's real amount beside
        // our guessed rate, and rate x budget would not reconcile to the
        // amount. That table is also where the DeSoto/LaSalle spelling mismatch
        // lived, which resolved to a rate of 0 for seven ZIP codes.
        //
        // The effective rate is the only honest one: tax over the base it was
        // charged on: the LABOR line, plus the "Service fee" line on a
        // poster-fee job in a taxable category (it carries the labor's tax
        // code; every other fee ships as txcd_00000000), per
        // jobEscrowTaxableBaseCents. Stored as a FRACTION
        // (effectiveSalesTaxRate): the CHECK ck_jobs_sales_tax_rate_range
        // admits 0..1, and the percent this wrote would have failed this very
        // escrow update on the first taxed job.
        const { data: jobRow } = await supabase
          .from("jobs")
          .select("budget, category, tax_kind, customer_fee_amount, poster_fee_flat_cents, is_urgent, urgent_fee")
          .eq("id", jobId)
          .maybeSingle();
        // The fee THIS charge carried (its PaymentIntent's service_fee_cents,
        // written by create-payment) wins over the row's, which a re-mint at
        // another price may have changed since (lh-money-escrow review of the
        // pre-flip items, #2). A PaymentIntent without it reads the row.
        const piFeeRaw = String((taxPi?.metadata as Record<string, string> | undefined)?.service_fee_cents ?? "");
        const taxedRow = jobRow && /^\d+$/.test(piFeeRaw)
          ? { ...jobRow, customer_fee_amount: Number(piFeeRaw) / 100 }
          : jobRow;
        const taxableBaseCents = jobEscrowTaxableBaseCents(taxedRow);
        if (taxableBaseCents > 0) {
          updateData.sales_tax_rate = effectiveSalesTaxRate(taxCents, taxableBaseCents);
        } else if (taxCents === 0) {
          // A genuine zero with no base to divide by — an exempt category.
          updateData.sales_tax_rate = 0;
        }
      }
    } catch (taxErr) {
      logStep("WARN: tax recording failed in checkout handler — payment_intent.succeeded will record tax", {
        piId,
        error: String(taxErr),
      });
    }

    // ME-043: a TAXABLE category billed to a Louisiana address that Stripe
    // taxed at $0 is either an exempt answer we did not expect or Stripe Tax
    // with no Louisiana registration in this mode. Until this, both looked
    // exactly like the correct $0 on every exempt job, so a missing
    // registration would have gone unseen. Read from the SESSION's own tax
    // total (what the Checkout page showed), not the PaymentIntent's
    // amount_details, which Checkout is not known to fill. A gift-card
    // shortfall session prices its one line non-taxable on purpose
    // (create-payment), so it is not this signal; that path is its own open
    // question (docs/OPEN.md Q441). Seed jobs go to the digest. Never throws:
    // the read returns its error and postSlackOpsAlert swallows its own.
    const sessionTaxCents = sessionJobTaxCents(session as any) ?? undefined;
    // Q1728: a gift shortfall taxed at the job site is a taxed job like any other, so its $0 is the signal too.
    const isGiftShortfall = Boolean((session.metadata as any)?.gift_card_id) && !String((session.metadata as any)?.[JOB_TAX_CALC_KEY] ?? "").startsWith("taxcalc_");
    if (typeof sessionTaxCents === "number" && sessionTaxCents === 0 && !isGiftShortfall) {
      const { data: taxJob } = await supabase
        .from("jobs")
        .select("budget, category, tax_kind, is_seed")
        .eq("id", jobId)
        .maybeSingle();
      // Q2083 (b): a job taxed at the job address was priced in Louisiana by construction.
      const billingState = String((session.metadata as any)?.[JOB_TAX_CALC_KEY] ?? "").startsWith("taxcalc_")
        ? "LA"
        : session.customer_details?.address?.state ?? null;
      const taxJobBudgetCents = Math.round(Number(taxJob?.budget ?? 0) * 100);
      // A taxed category, or the poster's taxed-kind answer (Q2083, owner Option 1).
      if (taxedZeroOnTaxableLouisianaLabor(sessionTaxCents, taxJobBudgetCents, taxJob?.category, billingState, taxJob?.tax_kind)) {
        await postSlackOpsAlert({
          kind: "custom",
          severity: "warning",
          title: "Taxable job charged $0 Louisiana sales tax",
          message: "Stripe Tax returned $0 on a taxable labor line billed to a Louisiana address. Check Stripe Tax > Registrations for Louisiana in this mode (docs/OPEN.md Q441).",
          fields: { job_id: jobId, category: taxJob?.category ?? "(none)", tax_kind: taxJob?.tax_kind ?? "(none)", session_id: session.id, livemode: String(session.livemode) },
          oncePerDayKey: `taxable-zero-tax:${session.livemode ? "live" : "test"}`,
          seed: taxJob?.is_seed === true,
        });
      }
    }

    // `.select("id")` and the zero-row check are the whole point, and their
    // absence was a live money-loss path.
    //
    // A poster may DELETE their own job while it is `payment_status='unpaid'`,
    // which is NOT the moneyless state — it is the money-IN-FLIGHT state.
    // create-payment stamps `stripe_session_id` and deliberately leaves the
    // status `unpaid`; only this handler flips it to `escrow`. So a job can be
    // gone by the time Stripe calls back, and then:
    //
    //   UPDATE ... WHERE id = <deleted>  ->  { data: [], error: null }
    //
    // which took the SUCCESS branch: logged "Stored payment_intent and escrow
    // status on job", fanned out helper matches, committed the idempotency row
    // and 200-ACKed, so Stripe never retried. The Slack alert hangs off
    // `jobError`, so nothing fired. Money captured, no local record.
    //
    // Neither recovery path covers it: paymentIntentSucceeded looks the job up
    // by `stripe_payment_intent_id`, which this write is what sets; and
    // money-reconciliation makes zero Stripe calls — every check starts from a
    // `jobs` row, so a deleted job is invisible to it by construction.
    //
    // create-payment's own escrow write already carries this guard, with a
    // comment saying exactly why. The write that marks the job FUNDED did not.
    //
    // Q1419: only an UNFUNDED job is marked funded (or this same payment again:
    // a redelivery stays idempotent). The escrow checkout captures at once, so
    // a second completed checkout on a job already funded another way (a gift,
    // an earlier card checkout) is a real second charge; written by id alone it
    // silently replaced the job's PaymentIntent. That one is refunded below.
    const { data: jobUpdated, error: jobError } = await supabase
      .from("jobs")
      .update(updateData)
      .eq("id", jobId)
      // A redelivery of this same payment re-writes only while the job is
      // still escrow on it: never walks a paid-out or refunded job back.
      .or(`payment_status.is.null,payment_status.in.(unpaid,failed,abandoned),and(stripe_payment_intent_id.eq.${piId},payment_status.eq.escrow)`)
      // A closed job is never funded (create-payment's stampSession guard,
      // mirrored): a late payment on one is refunded below instead of becoming
      // escrow nothing pays out.
      .not("status", "in", "(completed,cancelled)")
      .select("id");
    if (!jobError && (!jobUpdated || jobUpdated.length === 0)) {
      const { data: funded, error: fundedErr } = await supabase
        .from("jobs")
        .select("id, status, payment_status, stripe_payment_intent_id, customer_id")
        .eq("id", jobId)
        .maybeSingle();
      if (!fundedErr && funded && funded.stripe_payment_intent_id === piId) {
        // This payment already funded the job, which has moved on since (paid
        // out, refunded): a late redelivery, not a second charge.
        logStep("Payment already applied to this job; redelivery ignored", { jobId, pi: piId, jobPaymentStatus: funded.payment_status });
        return;
      }
      if (!fundedErr && funded) {
        const dupRefund = await refundDuplicateFunding(stripe, piId);
        let giftRestored: boolean | null = null;
        // Q1829: a REDELIVERY after a restore that errored. Its consume step
        // found the gift already 'redeemed' on this job and skipped, so
        // giftConsumedHere is false, yet THIS checkout may be the one that
        // spent it. The evidence is the payment that DID fund the job: a gift
        // checkout carries gift_card_id in its PaymentIntent metadata
        // (create-payment). Only a funding PaymentIntent that provably funded
        // THIS job (succeeded, metadata.job_id is this job) and was not priced
        // with this gift means the only checkout that can have spent the gift
        // here is this one, so it is put back. Anything else keeps it spent:
        // no funding PaymentIntent (a gift-only funding), one priced with this
        // gift, or a STALE one left on the row by a bounced bank payment that
        // a gift then funded in full (review of 4ec0dea84 #1: the column is
        // not cleared on a bounce, so its existence alone is no evidence). A
        // Stripe read error throws, so Stripe redelivers (the refund above is
        // keyed, nothing is refunded twice); an intent Stripe cannot find
        // (404, or a test object under the live key) keeps the gift spent and
        // says so in the alert below.
        let spentByThisRedelivery = false;
        let giftKeptWhy: string | null = null;
        if (giftCardId && !giftConsumedHere) {
          const fundingPi = (funded as { stripe_payment_intent_id?: string | null }).stripe_payment_intent_id ?? null;
          if (fundingPi) {
            const { data: giftNow, error: giftNowErr } = await supabase
              .from("gift_cards").select("status, job_id").eq("id", giftCardId).maybeSingle();
            if (giftNowErr) {
              throw new Error(`gift ${giftCardId} read failed before a duplicate-funding restore on job ${jobId}: ${giftNowErr.message}`);
            }
            const gn = giftNow as { status?: string; job_id?: string | null } | null;
            if (gn?.status === "redeemed" && gn.job_id === jobId) {
              let fundingRow: Stripe.PaymentIntent | null = null;
              try {
                fundingRow = await stripe.paymentIntents.retrieve(fundingPi);
              } catch (e) {
                // A test-mode object under the live key answers 404 resource_missing too.
                const missing = (e as { statusCode?: number })?.statusCode === 404 || (e as { code?: string })?.code === "resource_missing";
                if (!missing) throw e;
                giftKeptWhy = `the job's payment ${fundingPi} cannot be read from Stripe (not found: deleted, another account, or a test-mode object); the gift was kept spent, check it by hand`;
              }
              if (fundingRow) {
                const fundingMeta = (fundingRow.metadata ?? {}) as Record<string, string>;
                const fundedThisJob = fundingRow.status === "succeeded" && fundingMeta.job_id === jobId;
                spentByThisRedelivery = fundedThisJob && (fundingMeta.gift_card_id ?? null) !== giftCardId;
                if (!fundedThisJob) {
                  giftKeptWhy = `the job's payment ${fundingPi} is ${fundingRow.status} and may not be what funded it; the gift was kept spent, check it by hand`;
                }
              }
            }
          }
        }
        if (giftCardId && (giftConsumedHere || spentByThisRedelivery)) {
          const { data: restored, error: restoreErr } = await supabase
            .from("gift_cards")
            .update({ status: "sent", job_id: null, redeemed_at: null })
            .eq("id", giftCardId)
            .eq("status", "redeemed")
            .eq("job_id", jobId)
            .select("id");
          if (restoreErr) {
            // The refund is keyed, so the retry this throw causes refunds
            // nothing twice and tries the restore again.
            throw new Error(`gift ${giftCardId} not restored after a duplicate-funding refund on job ${jobId}: ${restoreErr.message}`);
          }
          giftRestored = (restored ?? []).length > 0;
        }
        // Q1902 (a) (lh-money-escrow review of 7133adc73, #3): the Q1491 hold above is written BEFORE this
        // escrow write learns the job was funded another way. This payment is refunded in full, so a hold
        // THIS session placed ("underfunded by this difference payment") is wrong and would block the job's
        // legitimate payout. Lift only a hold whose reason names this session (a redelivery finds it too,
        // where an insert-only flag would not); a hold for any other reason stays. Throws on error, so
        // Stripe redelivers (the refund is keyed and the gift restore is guarded).
        const { data: holdNow, error: holdNowErr } = await supabase
          .from("job_payout_holds").select("job_id, reason").eq("job_id", jobId).maybeSingle();
        if (holdNowErr && !["42P01", "PGRST205"].includes(String((holdNowErr as { code?: string }).code ?? ""))) {
          throw new Error(`job_payout_holds read failed after a duplicate-funding refund on job ${jobId}: ${holdNowErr.message}`);
        }
        const heldReason = (holdNow as { reason?: string | null } | null)?.reason ?? null;
        let holdLifted = false;
        if (heldReason && heldReason.startsWith(`Q1491: gift card difference payment ${session.id} `)) {
          const { error: liftErr } = await supabase
            .from("job_payout_holds").delete().eq("job_id", jobId).eq("reason", heldReason);
          if (liftErr) {
            throw new Error(`job_payout_holds not lifted after a duplicate-funding refund on job ${jobId}: ${liftErr.message}`);
          }
          holdLifted = true;
        }
        // Q1940 (a): on a Declutter setup job cancelled for the seller's fault, the card fee Stripe kept on this
        // refunded payment is the seller's debt (A10). Throws on failure, so Stripe redelivers (all of the above is
        // keyed or guarded); before the ledger below, so the retry still writes it.
        const sellerFeeBilledCents = await billSellerFaultDuplicate(stripe, supabase, { jobId, pi: piId });
        logStep("Job already funded; this checkout's payment refunded in full", {
          jobId, pi: piId, jobPaymentStatus: funded.payment_status, jobPi: funded.stripe_payment_intent_id,
        });
        await postSlackOpsAlert({
          kind: "custom",
          severity: "critical",
          title: "Escrow funding — a second payment on an already-funded job was refunded",
          message: "A checkout completed for a job that was already funded another way (a gift, an earlier checkout) or is closed. The job was left as it was and this payment was refunded in full. Find how a second checkout was open (Q1419, Q975 race 15).",
          fields: {
            session_id: session.id, job_id: jobId, payment_intent: piId,
            job_status: String(funded.status), job_payment_status: String(funded.payment_status),
            job_payment_intent: String(funded.stripe_payment_intent_id ?? "none"),
            gift_card: giftCardId ?? "none",
            seller_fee_billed_cents: String(sellerFeeBilledCents),
            payout_hold_lifted: holdLifted ? "yes (this payment's underfunded hold, Q1902)" : "no",
            gift_restored: giftKeptWhy ?? (giftRestored === null ? "not consumed by this payment" : giftRestored ? "yes" : "NO: restore matched nothing, check the gift by hand"),
          },
        });
        // Q1819: ledgered LAST (lh-money-escrow re-review of dfae918ae): a
        // write error throws so Stripe redelivers, and by then the gift above
        // is already restored, so the retry cannot skip its restore.
        await ledgerDuplicateFundingRefund(supabase, dupRefund, {
          jobId, customerId: (funded as { customer_id?: string | null }).customer_id ?? null, pi: piId, sessionId: session.id,
        });
        return;
      }
      // Gone (or unreadable): the existing branch below says so and retries.
    }
    if (jobError || !jobUpdated || jobUpdated.length === 0) {
      logStep("ERROR storing PI on job", {
        error: jobError?.message ?? "matched 0 rows — job deleted mid-checkout",
      });
      // The payment is CAPTURED but the job never got marked funded/escrow —
      // a money↔state divergence (funds held, job looks unpaid). Throw so
      // the outer handler rolls back the idempotency row and returns 500,
      // letting Stripe retry once the DB recovers. Matches the tip/boost/
      // subscription error paths in this same handler.
      await postSlackOpsAlert({
        kind: "custom",
        severity: "critical",
        title: jobError
          ? "Escrow funding — job not marked funded after capture"
          : "Escrow funding — THE JOB IS GONE and the payment was captured",
        message: jobError
          ? "A checkout was captured but the jobs UPDATE (payment_status→escrow) failed. Stripe will retry once the DB recovers."
          : "A checkout was captured and the job row no longer exists — deleted while its checkout was open. Stripe holds the money and nothing local references it. This will NOT self-heal: paymentIntentSucceeded looks the job up by stripe_payment_intent_id, which this write is what sets, and money-reconciliation makes no Stripe calls. Refund from the Stripe dashboard using the session id below.",
        fields: {
          session_id: session.id,
          job_id: jobId,
          payment_intent: piId,
          db_error: jobError?.message ?? "matched 0 rows — job deleted mid-checkout",
        },
      });
      throw new Error(
        `Escrow update failed for job ${jobId} (PI ${piId}): ${
          jobError?.message ?? "matched 0 rows — job deleted mid-checkout"
        }`,
      );
    } else {
      if (giftSkippedFundedElsewhere) {
        // Q1981: the job read above saw it funded by another payment, but the
        // escrow write funded it with THIS one after all (that payment failed
        // in between), so it is funded by the difference alone: the Q1491
        // hold and page. A hold that did not land throws: the retry finds the
        // job on this PaymentIntent and holds it on the normal path.
        const { error: lateHoldErr } = await supabase
          .from("job_payout_holds")
          .upsert(
            { job_id: jobId, reason: `Q1491: gift card difference payment ${session.id} — gift ${giftCardId} was not reserved for this job (${giftSkippedFundedElsewhere.status})` },
            { onConflict: "job_id", ignoreDuplicates: true },
          );
        await postSlackOpsAlert({
          kind: "custom",
          severity: "critical",
          title: lateHoldErr
            ? "Gift card difference payment — job underfunded, payout hold FAILED"
            : "Gift card difference payment — job underfunded",
          message: "A recipient paid the shortfall, the job's other payment failed meanwhile, and the gift was not consumed for this job. The job is funded by the difference alone" +
            (lateHoldErr ? "; its payout hold could not be written and Stripe will retry this event." : ", and its payout is ON HOLD (job_payout_holds). Reconcile, then release it in the SQL editor: select public.admin_release_job_payout_hold('<job_id>');"),
          fields: { session_id: session.id, gift_card_id: giftCardId ?? null, job_id: jobId, gift_status: giftSkippedFundedElsewhere.status, gift_job_id: giftSkippedFundedElsewhere.jobId },
        });
        if (lateHoldErr) {
          throw new Error(`late job_payout_holds write failed for session ${session.id}: ${lateHoldErr.message}`);
        }
      }
      logStep(
        isAsyncPayment
          ? "Stored payment_intent on job; awaiting async payment settlement (escrow set by paymentIntentSucceeded)"
          : "Stored payment_intent and escrow status on job",
        { jobId, pi: piId },
      );
      // Q1983: a card payment just funded a job that was not funded; a gift an earlier, never-funded checkout
      // left 'redeemed' on it paid for nothing. Ops is paged to give it back (never throws).
      if (!isAsyncPayment) {
        await pageGiftLeftSpentOnCardFunding(supabase, {
          jobId,
          sessionId: session.id,
          consumedGiftId: ((session.metadata as any)?.gift_card_id as string | undefined) ?? null,
          logStep,
        });
      }

      // Fan out the helper match — but ONLY for synchronous (already-captured)
      // payments. For async payments (ACH) the job is still unpaid and browse
      // requires payment_status IN ('escrow','payout_pending','released') —
      // notifying helpers now would advertise a job they cannot see.
      // paymentIntentSucceeded triggers instant-job-match when the ACH settles.
      //
      // It used to run in the browser (PostJob's useJobSubmit) the instant
      // create-payment handed back a Checkout URL — i.e. BEFORE the poster had
      // even opened Stripe. Since migration 20260831010000 all three browse
      // surfaces require payment_status IN ('escrow','payout_pending',
      // 'released'), so those pushes advertised a job every one of those
      // surfaces refused to return: up to 20 helpers told about work they could
      // not see, and nothing at all if the poster then abandoned checkout.
      // instant-job-match now enforces that same funded predicate itself, so
      // the pre-funding call could only ever no-op — the trigger had to move to
      // the point where the predicate becomes true.
      //
      // Best-effort by design. A match fan-out must never fail a captured
      // payment — the job is funded and discoverable through browse regardless,
      // so a failure here costs reach, not correctness. Logged, never thrown.
      if (!isAsyncPayment) {
        try {
          // The Authorization header is set EXPLICITLY. supabase-js (2.117) sends
          // an sb_secret_ key only as `apikey`, never as a Bearer, and
          // instant-job-match only trusts `Authorization: Bearer <secret>`:
          // measured on prod, every post-funding call from 2026-10-08 17:48Z
          // to 2026-10-09 12:16Z came back 401 "Authentication required", so
          // no funded job ever pushed to a nearby Helpr. Same shape as
          // stripe-idv-webhook's call to send-account-status-email.
          const { error: matchError } = await supabase.functions.invoke("instant-job-match", {
            body: { jobId },
            headers: {
              Authorization: `Bearer ${(Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))!}`,
            },
          });
          if (matchError) {
            logStep("WARN: instant-job-match failed after funding", { jobId, error: matchError.message });
          } else {
            logStep("Triggered instant-job-match after funding", { jobId });
          }
        } catch (matchErr) {
          logStep("WARN: instant-job-match threw after funding", { jobId, error: String(matchErr) });
        }
      }
    }

    // Collect the one-time setup fee this session carried, exactly once.
    // Claim-or-refund lives in settleOnboardingFee so the retired standalone
    // `pay-onboarding-fee` checkout's past payments share one implementation of the
    // "never charged twice" guarantee rather than a second copy of it.
    // Q1975: a bank (ACH) checkout completes "unpaid": the debit has only
    // started and can still bounce days later. Marking the setup fee paid now
    // left it marked paid after a failed debit, so the member was never asked
    // again. paymentIntentSucceeded settles it when the debit actually lands
    // (settleDeferredSetupFee). Only an explicit "unpaid" defers.
    if ((session.metadata as any)?.onboarding_fee_charged === "true") {
      if (session.payment_status === "unpaid") {
        logStep("Setup fee deferred until the bank payment settles", { sessionId: session.id, jobId });
      } else {
        await settleOnboardingFee(session, piId, { stripe, supabase, logStep });
      }
    }
  } else if (jobId) {
    logStep("WARNING: checkout completed for job but no payment_intent on session", { jobId });
  }
}

