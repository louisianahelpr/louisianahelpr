import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { WebhookContext } from "../context.ts";
import { postSlackOpsAlert } from "../../_shared/slack-alerts.ts";
import { insertNotifications } from "../../_shared/insertNotifications.ts";

/**
 * Collect the one-time account setup fee EXACTLY once — the shared enforcement
 * of the "you'll never be charged twice" promise in the Terms.
 *
 * Extracted 2026-08-27 when `pay-onboarding-fee` became a third way to settle
 * the fee (alongside the first job post and the first payout). That page was removed
 * 2026-12-24; its past payments still settle here. The guarantee is
 * a race, not a check: several checkouts can each legitimately carry the $2 if
 * they were all created before the first one's webhook fired. So the flag flip
 * is a CONDITIONAL update that exactly one writer can win, and the losers get
 * their $2 back automatically. Duplicating that in a second call site would have
 * been duplicating the guarantee, which is how guarantees drift apart.
 *
 * Call this for any captured session whose metadata carries
 * `onboarding_fee_charged: "true"` — the standalone fee checkout stamps the same
 * keys as the first-job-post line item precisely so one implementation serves
 * both.
 *
 * `paymentIntentId` is what the refund is issued against. On the job-post path
 * that PI also holds the escrow, which is why the refund is partial and its
 * ledger row carries `job_id: null` — a per-job reconciliation must not
 * attribute a profile fee to that job.
 */
/**
 * Whether the job is seed/E2E data, so its ops alerts go to the daily digest
 * instead of paging (postSlackOpsAlert `seed`). A failed read counts as real:
 * a page is never hidden because the flag could not be read.
 */
async function jobIsSeed(
  jobId: string,
  { supabase, logStep }: Pick<WebhookContext, "supabase" | "logStep">,
): Promise<boolean> {
  const { data, error } = await supabase.from("jobs").select("is_seed").eq("id", jobId).maybeSingle();
  if (error) {
    logStep("WARNING: could not read the job's is_seed; its setup-fee alert pages as real", { jobId, error: error.message });
    return false;
  }
  return (data as { is_seed?: boolean } | null)?.is_seed === true;
}

/**
 * Q1346 (owner, 2026-10-12: the poster's Spent total and receipts count the
 * $2): record on the JOB the setup fee its checkout kept, so posterSpend /
 * posterJobCost can add it. Called only by the WINNER of the claim above (a
 * losing checkout's fee is refunded, so stamping it would count money that
 * came back). A payment from the retired pay-onboarding-fee page carries no job_id and
 * stamps nothing.
 *
 * Never throws: the fee is already collected and the claim already won, so a
 * failed stamp under-counts one figure on the poster's Money tab, nothing more.
 * It is logged and sent to ops so the row can be fixed by hand.
 */
async function stampJobSetupFee(
  session: Stripe.Checkout.Session,
  posterId: string,
  { supabase, logStep }: Pick<WebhookContext, "supabase" | "logStep">,
): Promise<void> {
  const meta = (session.metadata ?? {}) as { job_id?: string; onboarding_fee_cents?: string };
  const jobId = meta.job_id;
  if (!jobId) return;
  // No guessed figure: create-payment writes onboarding_fee_cents on every
  // session it bills the fee on (from the same variable as the line item). A
  // session without a readable amount is not stamped, and ops is told.
  const feeCents = Number.parseInt(meta.onboarding_fee_cents ?? "", 10);
  if (!Number.isFinite(feeCents) || feeCents <= 0) {
    logStep("WARNING: onboarding fee session with an unreadable fee amount; job not stamped", { sessionId: session.id, jobId });
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Setup fee not recorded on its job",
      message: "A first-post setup fee was collected but its session carried no readable onboarding_fee_cents, so jobs.onboarding_fee_amount was not written. Set it by hand from the Stripe line item.",
      fields: { job_id: jobId, session_id: session.id, onboarding_fee_cents: String(meta.onboarding_fee_cents ?? "") },
      seed: await jobIsSeed(jobId, { supabase, logStep }),
    });
    return;
  }
  const { data: stamped, error: stampErr } = await supabase
    .from("jobs")
    .update({ onboarding_fee_amount: feeCents / 100 })
    .eq("id", jobId)
    .eq("customer_id", posterId)
    .select("id");
  if (stampErr || !stamped || stamped.length === 0) {
    logStep("ERROR stamping the setup fee on the job", { jobId, sessionId: session.id, error: stampErr?.message ?? "matched 0 rows" });
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: "warning",
      title: "Setup fee not recorded on its job",
      message: "A first-post setup fee was collected but jobs.onboarding_fee_amount was not written, so the poster's Spent total is short by it. Set it by hand.",
      fields: { job_id: jobId, session_id: session.id, fee_cents: String(feeCents), db_error: stampErr?.message ?? "matched 0 rows" },
      seed: await jobIsSeed(jobId, { supabase, logStep }),
    });
  }
}

/**
 * Q1904: did a cancel already send this duplicate setup fee back? The job-post
 * checkout funds its job (payment_status 'escrow') and only later settles the
 * fee, so a cancel_escrow or void-cancelled-payments run in that gap refunds
 * everything the charge does not keep. The duplicate fee is not a kept part
 * (setupFeeKeptCents reads the job's onboarding_fee_amount, which only the
 * WINNING checkout stamps), so that refund already returned it; refunding it
 * again comes out of the card fee kept. Both conditions must read true: the
 * charge has a refund on it, and this session's job is in a cancel or refund
 * state on this payment. An admin's partial refund leaves the job in escrow, so
 * the fee is still refunded then. Any read that fails answers false: the
 * refund goes out as it always did (the narrow double return, never a fee not
 * returned), and the log says why.
 */
async function cancelAlreadyReturnedFee(
  session: Stripe.Checkout.Session,
  piId: string,
  { stripe, supabase, logStep }: Pick<WebhookContext, "stripe" | "supabase" | "logStep">,
): Promise<boolean> {
  const jobId = (session.metadata as { job_id?: string } | null)?.job_id;
  if (!jobId) return false;
  let refundedCents = 0;
  try {
    const pi = await stripe.paymentIntents.retrieve(piId, { expand: ["latest_charge"] });
    const charge = (pi as { latest_charge?: unknown } | null)?.latest_charge;
    refundedCents = Number(charge && typeof charge === "object" ? (charge as { amount_refunded?: number }).amount_refunded ?? 0 : 0);
  } catch (e) {
    // Fail toward the customer: an unreadable charge refunds the $2 as before (logged, not silent).
    logStep("WARNING: could not read the charge before the duplicate setup fee refund; refunding as usual", { piId, error: (e as Error).message });
    return false;
  }
  if (!(refundedCents > 0)) return false;
  const { data: job, error } = await supabase
    .from("jobs").select("stripe_payment_intent_id, payment_status").eq("id", jobId).maybeSingle();
  if (error || !job) {
    logStep("WARNING: could not read the job before the duplicate setup fee refund; refunding as usual", { jobId, error: error?.message ?? "no row" });
    return false;
  }
  const j = job as { payment_status?: string | null; stripe_payment_intent_id?: string | null };
  return j.stripe_payment_intent_id === piId && CANCELLED_PAYMENT_STATES.has(String(j.payment_status));
}

/** Job payment states a cancel or full refund leaves (create-payment cancel_escrow, void-cancelled-payments). */
const CANCELLED_PAYMENT_STATES: ReadonlySet<string> = new Set(["cancelling", "cancelled", "refunded"]);

export async function settleOnboardingFee(
  session: Stripe.Checkout.Session,
  paymentIntentId: string,
  { stripe, supabase, logStep }: WebhookContext,
): Promise<void> {
  const piId = paymentIntentId;
  const posterId = (session.metadata as { customer_id?: string } | null)?.customer_id;
  if (!posterId) {
    logStep("WARNING: onboarding fee session with no customer_id", { sessionId: session.id });
  }
  if (posterId) {
    const { data: flipped, error: feeErr } = await supabase
      .from("profiles")
      .update({ onboarding_fee_paid: true, onboarding_fee_charged_at: new Date().toISOString() })
      .eq("user_id", posterId)
      .eq("onboarding_fee_paid", false)
      .select("user_id");

    if (feeErr) {
      logStep("ERROR atomic flip onboarding fee", { error: feeErr.message });
      // Q2352 (lh-money-escrow review #4): the standalone fee page is now on a member's first Declutter listing,
      // so a paid fee the flag did not record keeps their listing refused and the next payment would win the
      // claim. Paged, never only logged: a person sets the flag (or refunds) by hand.
      await postSlackOpsAlert({
        kind: "stripe_webhook_error",
        severity: "critical",
        title: "Setup fee paid but not recorded on the account: set it by hand",
        message: `Checkout ${session.id} collected the one-time setup fee, but marking profiles.onboarding_fee_paid failed (${feeErr.message}). Set it for the member by hand, or they may be asked to pay again.`,
        fields: { Member: posterId, Session: session.id },
      });
    } else if (flipped && flipped.length > 0) {
      logStep("Onboarding fee marked paid for poster", { posterId });
      await stampJobSetupFee(session, posterId, { supabase, logStep });
    } else {
      // Flag was already true — duplicate fee charged. Auto-refund $2.
      // Stripe idempotency key keyed on session.id so webhook
      // re-deliveries don't create multiple refunds for the same
      // duplicate charge.
      if (await cancelAlreadyReturnedFee(session, piId, { stripe, supabase, logStep })) {
        // Q1904: a cancel in the seconds before this ran already refunded the charge, $2 included.
        logStep("Duplicate setup fee not refunded again: the cancel's refund already returned it", { posterId, sessionId: session.id, piId });
        return;
      }
      try {
        const ONBOARDING_FEE_CENTS = parseInt((session.metadata as any)?.onboarding_fee_cents || "200", 10);
        // own-mistake full refund (owner, 2026-10-14): we charged the one-time
        // setup fee a second time, so the duplicate $2 goes back in full; the
        // card fee rule (_shared/refundAmount.ts) does not apply to our errors.
        const refund = await stripe.refunds.create(
          {
            payment_intent: piId,
            amount: ONBOARDING_FEE_CENTS,
            reason: "requested_by_customer",
            metadata: {
              reason: "duplicate_onboarding_fee",
              session_id: session.id,
              user_id: posterId,
            },
          },
          { idempotencyKey: `dup-onboarding-fee-${session.id}` },
        );
        // Ledger the refund (best-effort). is_partial: this only refunds
        // the $2 fee off a PI that also holds the job escrow, so it is not
        // a full-PI refund. job_id is null — this is a profile/onboarding
        // fee, not a job's escrow, so a per-job reconciliation query must
        // NOT attribute it to the job on this session.
        const { error: refundLedgerErr } = await supabase.from("payment_refunds").upsert({
          job_id: null,
          customer_id: posterId,
          stripe_refund_id: refund.id,
          stripe_payment_intent_id: piId,
          amount_cents: Math.round(Number(refund.amount ?? ONBOARDING_FEE_CENTS)),
          currency: refund.currency ?? "usd",
          is_partial: true,
          reason: "duplicate onboarding fee",
          source: "duplicate_onboarding_fee",
          initiated_by_user_id: null,
        }, { onConflict: "stripe_refund_id", ignoreDuplicates: true });
        if (refundLedgerErr) {
          logStep("ERROR ledgering duplicate onboarding fee refund", {
            error: refundLedgerErr.message,
            refundId: refund.id,
            sessionId: session.id,
          });
          // The refund already left Stripe, so we never throw — but a dropped
          // ledger row is a real Stripe↔ledger divergence a human must
          // reconcile, so surface it to ops rather than leaving it in a log.
          await postSlackOpsAlert({
            kind: "money_at_risk",
            severity: "warning",
            title: "Refund ledger write failed",
            message: "A Stripe refund succeeded but its payment_refunds row was not written. Reconcile manually.",
            fields: {
              refund_id: refund.id,
              session_id: session.id,
              source: "duplicate_onboarding_fee",
              db_error: refundLedgerErr.message,
            },
          });
        }
        await insertNotifications(supabase, {
          user_id: posterId,
          type: "payment",
          title: "Duplicate fee refunded",
          message:
            "We caught a duplicate $2 onboarding fee on your account and refunded it. The fee is one-time only, so you won't see it again.",
          // The refund shows on Earnings & Payouts; the landing tab doesn't
          // mention money at all.
          link: "/profile?tab=earnings",
          read: false,
        });
        logStep("Refunded duplicate onboarding fee", {
          posterId,
          sessionId: session.id,
          refundId: refund.id,
        });
      } catch (refundErr) {
        logStep("ERROR refunding duplicate onboarding fee", {
          error: (refundErr as Error).message,
          posterId,
          sessionId: session.id,
        });
        // Q2352 (lh-money-escrow review #4): a fee charged twice that was not sent back is money we owe.
        await postSlackOpsAlert({
          kind: "stripe_webhook_error",
          severity: "critical",
          title: "Duplicate setup fee NOT refunded: refund it by hand",
          message: `Checkout ${session.id} charged the one-time setup fee to a member who had already paid it, and the automatic refund failed (${(refundErr as Error).message}). Refund it by hand.`,
          fields: { Member: posterId, Session: session.id },
        });
      }
    }
  }
}
