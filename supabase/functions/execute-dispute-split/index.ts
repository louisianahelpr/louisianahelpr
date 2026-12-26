// seed-policy: pages for seed/E2E jobs too, on purpose. Every alert here is money
// that moved (or failed to move) in Stripe while the DB says otherwise, or a Stripe
// event that could not be settled: a platform failure whoever owns the job. The
// nightly money journeys on seed jobs are how this path is proven, so their failures
// are real signal (2026-09-22: "transfer failed" on seed jobs = the empty test
// balance, Q3). Seed-only noise is routed in the detectors, not here (docs/OPEN.md Q2).
// execute-dispute-split: make a recorded partial dispute split actually move
// money.
//
// `rpc_decide_dispute` writes `disputes.payout_split` — poster X% / helper Y% —
// and, until now, that was the end of it. The admin UI said so in as many
// words: "Recorded only — a partial split does not move money. Release or
// refund the escrow manually in Stripe after deciding." This function is the
// execution half of that decision.
//
// Three legs — the first two off the job's ORIGINAL PaymentIntent, the third
// off the gift card when one funded the job:
//   1. TRANSFER  — the helper's share of the budget, minus the platform
//                  commission, to their Connect account.
//   2. REFUND    — the poster's share of what was actually captured, minus
//                  Stripe's non-refundable processing cost.
//   3. GIFT      — the poster's share of whatever a gift card paid,
//                  minted back as a replacement gift by
//                  `restore_gift_card_for_job`. There is no charge to
//                  reverse on that money, so a Stripe refund cannot return
//                  it; the gift IS the money.
//
// The two legs are INDEPENDENTLY resumable. A run that transfers and then dies
// before refunding records the transfer id on the dispute and leaves
// execution_status='failed'; the retry sees a settled `payout_transfers` row,
// skips the transfer leg entirely, and issues only the refund. That property is
// the whole reason this is not a single all-or-nothing block.
//
// Invocation: an admin user JWT, or (board 141, Q2272) the service key from
// refund-request-sweep for a split the two parties AGREED: a person always
// decided it, an admin or both parties. The service door settles only a
// dispute public.refund_agreement_for_dispute proves (the other side's
// recorded agreement), checked before any write or Stripe call; everything
// else answers 403 and is left as it was. `verify_jwt = false` in config.toml
// (the sweep may hold the non-JWT sb_secret_ key): the admin check below
// verifies the JWT itself (auth.getUser), as every other money function does.
//
// Body: { dispute_id: string }
//
// Explicitly OUT OF SCOPE, guarded rather than silently skipped:
//   • GROUP JOBS — one escrow, N helpers. A partial split across a roster needs
//     per-helper shares and N transfers; that is a follow-up, and paying only
//     the lead helper would strand the rest of the roster's money.
//     (gift-card-funded jobs USED to be guarded here too, refused with "resolve
//     it with the full release or full refund action". That advice could not
//     work: a full refund also reverses a PaymentIntent, and a gift-funded job
//     has none — so the admin was told the money was recoverable when nothing
//     anywhere could recover it. Leg 3 below is that guard replaced with an
//     answer.)

import { disputeDecisionLink, READ_OUR_DECISION } from "../_shared/disputeDecisionNotice.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { isTestObjectUnderLiveKey, logTestObjectUnderLiveKey } from "../_shared/stripeAccountUsable.ts";
import { serve } from "../_shared/buildStamp.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
// Separate `import type` line on purpose: src/test/edge/harness.ts rewrites
// this exact form when it bundles the function for vitest.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeadersFull as corsHeaders } from "../_shared/cors.ts";
import { CLEAR_TEST_MODE_ACTION, TEST_MODE_CLEARED_MARKER, clearTestModeRecords } from "./clearTestModeRecords.ts";
import { getHelperFeePercent, jobHelprCommissionDollars, DEFAULT_TIER_FEE_PERCENT } from "../_shared/helperFees.ts";
import { flatFeePercentOf } from "../_shared/helprFlatFee.ts";
import { netUrgentFeeDollars, actualOrEstimatedFeeCents } from "../_shared/stripeFees.ts";
import { agreedRushRefundCents } from "../_shared/refundRush.ts";
import { setupFeeKeptCents, setupFeeKeptReason } from "../_shared/posterFees.ts";
import { cardCostFeeCents, chargeTaxableCents, checkoutChargeTaxCents, flatRefundTaxBaseCents, flatRefundTaxKeptCents, jobSiteTaxableCents, jobSiteTaxed, priceRefundWithTaxCents, refundToPayerCents } from "../_shared/refundAmount.ts";
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";
import { writeAdminAudit } from "../_shared/adminAuditLog.ts";
import { formatExactDollars, formatPayoutDollars, isKeyUsedForAnotherRequest, payoutWithheldMetadata, roundPayoutDownCents } from "../_shared/money.ts";
import { helprFaultFeeCapCents, helprFaultFeeDeductedClause, ledgerHelprFaultFeeCents, restoreHelprFaultFee, takeHelprFaultFee } from "../_shared/helprFaultFee.ts";
import { checkIdentityHold, checkPayoutHold, checkJobPayoutHold, PAYOUT_HELD_CODE, PAYOUT_HOLD_SPLIT_ERROR, PAYOUT_JOB_HOLD_SPLIT_ERROR } from "../_shared/payoutHold.ts";
import { holdUnlessPayable } from "../_shared/livePayoutHold.ts";
import { CONNECT_HOLD_SPLIT_ERROR, CONNECT_NOT_PAYABLE_CODE, CONNECT_REJECTED_CODE, STRIPE_PLATFORM_REJECTED_CODE } from "../_shared/livePayoutGate.ts";
import { refundNoticeProblem, sendRefundNotice } from "../_shared/refundNotice.ts";
import { jobMoneyMode, StripeModeRefused, stripeModeRefusedStatus, stripeSecretKeyFor } from "../_shared/stripeMode.ts";

/**
 * The client type these helpers accept.
 *
 * NOT `ReturnType<typeof createClient>`: `createClient` is overloaded, and
 * `ReturnType` resolves the LAST overload — `SupabaseClient<unknown, ...>`,
 * whose row and payload types collapse to `never`. `createClient(url, key)`
 * actually returns `SupabaseClient<any, "public", "public", any, any>`, so the
 * annotation rejected the only client it is ever called with, and every
 * `.insert()`/`.update()` inside these helpers was checked against `never`.
 */
// deno-lint-ignore no-explicit-any
type AdminClient = SupabaseClient<any>;

/** Job payment states from which a decided split may be executed for the FIRST time. */
const EXECUTABLE_PAYMENT_STATES = ["escrow", "payout_pending"] as const;

/**
 * Additional states a RESUME may start from.
 *
 * The transfer leg flips the job terminal — directly at the end of a completed
 * run, and also via the `transfer.created` webhook, which matches the 'paid'
 * ledger row this function writes and moves the job escrow → released within
 * milliseconds of `transfers.create` returning. So the moment the transfer
 * succeeds, the job is 'released' whether or not the refund leg finished.
 *
 * A split whose refund leg then failed therefore comes back to a job the
 * first-attempt gate would reject, and the poster's money would be stuck in
 * escrow with no path out of this function. These two states are accepted ONLY
 * when the dispute carries a prior claim (`execution_status` non-null), which is
 * exactly the "a previous attempt of THIS split already moved something"
 * signal — never for a first attempt, where a terminal job means the escrow was
 * settled by some other path and this split must not touch it.
 */
const RESUME_PAYMENT_STATES = ["released", "refunded"] as const;

/**
 * Q1764: a PostgREST `or` filter matching a dispute whose execution_error does
 * NOT carry Q1732's cleared marker (a NULL error passes). A second `.or()` on a
 * query is ANDed with the first (measured against prod PostgREST 2026-10-15:
 * jobs `or=(status...)&or=(payment_status...)` returned 6 = the SQL AND count).
 * The quoted value keeps the marker's spaces inside one term.
 */
const NOT_TEST_MODE_CLEARED = `execution_error.is.null,execution_error.not.like."${TEST_MODE_CLEARED_MARKER}*"`;
// Q1732's words for a cleared decision. Q1911: also what a split that lost to the clear in the race is told, at the
// step-6 claim and under the claim, instead of "may have already settled" / "superseded, re-decided".
const TEST_MODE_CLEARED_REFUSAL =
  "this decision's Stripe test-mode records were cleared, so it cannot be settled; press Clear test-mode records and re-open to re-open the dispute";

/** A dispute id must be a uuid — the column is `uuid`, and a malformed one
 *  otherwise reaches Postgres and comes back as an opaque 22P02 cast error. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Execution states that may be (re-)claimed.
 *
 * 'executing' is in this set ON PURPOSE. It is a progress marker, not a lock:
 * a run that died between the claim and the Stripe call would otherwise strand
 * the split behind a state nobody can clear, with the poster's money sitting in
 * escrow forever. The real anti-double-pay guards are the fail-closed ledger
 * reads (`payout_transfers` / `payment_refunds`) and the deterministic Stripe
 * idempotency keys derived from the dispute id — exactly the trade-off
 * create-payment's cancel_escrow makes with its re-claimable 'cancelling'.
 * 'executed' is terminal and is NOT here.
 */
const CLAIMABLE_EXECUTION_STATES = ["pending", "executing", "failed"] as const;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey =
    (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "";
  const anonKey =
    (Deno.env.get("PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")) ?? "";

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

  // ── Auth: an admin JWT, or the service key for an AGREED refund ──────────
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader) return json({ error: "Missing authorization header" }, 401);

  // Board 141 (docs/OPEN.md Q2272; owner 2026-10-21: the money moves
  // AUTOMATICALLY when the other side agrees). The ONE non-admin door: the
  // service-only refund-request-sweep, by the exact service key. It settles a
  // dispute only when public.refund_agreement_for_dispute proves the other
  // side's recorded agreement (step 1b, before any write or Stripe call); a
  // decision an admin made is never settled through it, and it never runs
  // the test-mode clear. Guard: src/test/edge/refundAgreementGuard.test.ts.
  const serviceKeys = [Deno.env.get("SECRET_KEY"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")]
    .filter((k): k is string => typeof k === "string" && k.length > 0);
  const agreementCaller = serviceKeys.some((k) => sameSecret(authHeader, `Bearer ${k}`));

  // NULL on the agreement door: the ledger rows and the audit row then name no
  // admin, and the audit details name the two parties who agreed.
  let adminUserId: string | null = null;
  if (!agreementCaller) try {
    const supabaseUser = createClient(supabaseUrl, anonKey);
    const token = authHeader.replace("Bearer ", "");
    const { data: u, error: authErr } = await getUserTwoStep(supabaseUser, token);
    if (authErr) console.error("[execute-dispute-split] auth.getUser error:", authErr.message);
    if (!u?.user) throw new Error("not authenticated");

    const { data: hasAdmin, error: roleErr } = await supabaseAdmin.rpc("has_role", {
      _user_id: u.user.id,
      _role: "admin",
    });
    // Fail CLOSED on a failed role check: a dropped error here would treat
    // "we could not tell" as "not an admin" only by accident of hasAdmin being
    // undefined — say it out loud instead so a DB blip never reads as a
    // permissions verdict.
    if (roleErr) {
      console.error("[execute-dispute-split] has_role check failed:", roleErr.message);
      return json({ error: "could not verify admin role — retry" }, 503);
    }
    if (!hasAdmin) throw new Error("admin role required");
    adminUserId = u.user.id;
  } catch (e) {
    return json({ error: (e as Error).message }, 401);
  }

  let body: { dispute_id?: string; action?: string; reason?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid JSON body" }, 400);
  }
  const disputeId = body.dispute_id;
  if (!disputeId) return json({ error: "dispute_id required" }, 400);
  if (!UUID_RE.test(disputeId)) {
    // Caught here rather than at the DB: an `= 'not-a-uuid'` on a uuid column
    // raises 22P02, which the read below would report as "dispute lookup
    // failed — retry" and send an admin round in circles retrying a request
    // that can never succeed.
    return json({ error: "dispute_id must be a uuid" }, 400);
  }

  // Q1732 (owner, 2026-10-12): the admin button that un-sticks a decided
  // dispute whose Stripe TEST-mode refund or transfer is recorded in our
  // books. Its own branch: it checks every recorded id at Stripe, clears only
  // test-mode records (clear_test_mode_dispute_ledger) and supersedes as the
  // admin; it never runs the split and never calls markFailed.
  if (body.action !== undefined) {
    // An admin's button only: the agreement door runs the split and nothing else.
    if (agreementCaller || adminUserId === null) return json({ error: "this action needs an admin" }, 403);
    if (body.action !== CLEAR_TEST_MODE_ACTION) return json({ error: "unknown action" }, 400);
    const adminClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const out = await clearTestModeRecords({
      supabaseAdmin,
      adminClient,
      // ALWAYS the LIVE key, never a per-job mode: the whole check is "does the
      // LIVE key call this a test object". Under a test key every test id reads
      // back and the clear would answer "LIVE money" (money review of 389a4d210, #3a).
      stripe: new Stripe(stripeSecretKeyFor("live"), { apiVersion: "2025-08-27.basil" }),
      adminUserId,
      disputeId,
      reason: body.reason,
    });
    return json(out.body, out.status);
  }

  /**
   * Refuse this settlement AND leave a trace the database can be searched on.
   *
   * Every check between here and the execution claim used to `return json(...)`
   * straight to the browser: the admin saw a red toast, the tab was closed, and
   * `execution_status` stayed NULL — so a decided-but-unsettled dispute was
   * invisible to every query. The only record of a refusal was the toast the
   * admin had already dismissed. `markFailed` parks the dispute in the
   * re-claimable 'failed' state with the reason, which is exactly what the
   * admin queue's UNSETTLED badge and the Exception Queue now read.
   *
   * 'failed' is re-claimable by design (see CLAIMABLE_EXECUTION_STATES), so
   * recording a transient refusal here never blocks the retry it is telling
   * the admin to make.
   */
  const refuse = async (body: Record<string, unknown>, status: number): Promise<Response> => {
    await markFailed(
      supabaseAdmin,
      disputeId,
      typeof body.error === "string" ? body.error : `refused with status ${status}`,
    );
    // JOB-455: both sides were told an agreed refund is on its way. When it
    // cannot settle on its own (a 4xx refusal that waits for an admin), each
    // is told once that our team has it. A passing 5xx ("retry") is left to
    // the sweep's next run, which can settle it with no word to anyone.
    if (agreement && status < 500) await tellAgreedPartiesTeamFinishes(supabaseAdmin, agreement);
    return json(body, status);
  };


  // ── 1. The dispute must be decided, with a real recorded split ───────────
  const { data: dispute, error: disputeErr } = await supabaseAdmin
    .from("disputes")
    .select(
      "id, job_id, status, decided_at, payout_split, decision_text, execution_status, execution_error, execution_transfer_id, execution_refund_id",
    )
    .eq("id", disputeId)
    .maybeSingle();
  if (disputeErr) {
    console.error(`[execute-dispute-split] dispute read failed for ${disputeId}:`, disputeErr);
    return json({ error: "dispute lookup failed — retry" }, 500);
  }
  if (!dispute) return json({ error: "dispute not found" }, 404);

  // ── 1b. The agreement door moves money ONLY on a recorded agreement ──────
  // Asked before any refusal that writes (refuse() stamps the dispute) and
  // before any Stripe call: a dispute this door may not settle is left exactly
  // as it was. Fails CLOSED: an unreadable proof is a refusal.
  let agreement: RefundAgreementProof | null = null;
  if (agreementCaller) {
    const { data: proof, error: proofErr } = await supabaseAdmin.rpc("refund_agreement_for_dispute", {
      p_dispute_id: disputeId,
    });
    if (proofErr) {
      console.error(`[execute-dispute-split] agreement proof read failed for dispute ${disputeId}:`, proofErr);
      return json({ error: "could not verify the refund agreement — nothing was moved, retry" }, 503);
    }
    agreement = parseRefundAgreement(proof, disputeId);
    if (!agreement) {
      console.error(`[execute-dispute-split] REFUSING the service key on dispute ${disputeId}: no recorded refund agreement`);
      return json(
        { error: "no recorded agreement between the two parties for this dispute — nothing was moved", code: "no_recorded_agreement" },
        403,
      );
    }
  } else {
    // JOB-455 (Q2298): an admin's "Retry settlement" of a dispute the two
    // sides settled by agreement pays EXACTLY the amount agreed, not a share
    // of the capture. The same server proof the service door reads; none (a
    // decided dispute that was not an agreement, or a party on a hold) keeps
    // the admin's recorded split. Fails closed: an unreadable proof moves
    // nothing.
    const { data: proof, error: proofErr } = await supabaseAdmin.rpc("refund_agreement_for_dispute", {
      p_dispute_id: disputeId,
    });
    if (proofErr) {
      console.error(`[execute-dispute-split] agreement proof read failed for dispute ${disputeId} (admin path):`, proofErr);
      return json({ error: "could not read whether this dispute was settled by agreement — nothing was moved, retry" }, 503);
    }
    agreement = parseRefundAgreement(proof, disputeId);
  }
  // ── 1c. A dispute born of a Helpr Guarantee claim (owner 2026-10-27) ──────
  // refunds the poster's share of the JOB PRICE only; the fees are kept (a
  // Helpr never absorbs a fee, and the platform keeps its own). Read before
  // any write, fails CLOSED: an unreadable answer moves nothing. PGRST202
  // (the migration not deployed yet) means no claim can exist.
  let guaranteeClaim = false;
  {
    const { data: g, error: gErr } = await supabaseAdmin.rpc("guarantee_claim_for_dispute", { p_dispute_id: disputeId });
    if (gErr && gErr.code !== "PGRST202") {
      console.error(`[execute-dispute-split] guarantee claim read failed for dispute ${disputeId}:`, gErr);
      return json({ error: "could not read whether this dispute came from a Helpr Guarantee request — nothing was moved, retry" }, 503);
    }
    guaranteeClaim = !gErr && g !== null && g !== undefined;
  }
  if (dispute.status !== "decided") {
    return await refuse(
      { error: `dispute status is ${dispute.status}, expected decided`, dispute_status: dispute.status },
      409,
    );
  }
  // Q1732 (money review of 6b2434f20, #1): an admin cleared this decision's
  // Stripe test-mode records, so the fail-closed "money already moved" rows
  // and stamps are gone. It is never split again, only re-opened (the same
  // button supersedes it). Plain json, not refuse(): markFailed would
  // overwrite the marker this check reads.
  if ((dispute.execution_error ?? "").startsWith(TEST_MODE_CLEARED_MARKER)) {
    return json({ error: TEST_MODE_CLEARED_REFUSAL }, 409);
  }
  if (dispute.execution_status === "executed") {
    return json(
      {
        error: "this split has already been executed",
        stripe_transfer_id: dispute.execution_transfer_id,
        stripe_refund_id: dispute.execution_refund_id,
      },
      409,
    );
  }

  const shares = parseSplit(dispute.payout_split);
  if (!shares) {
    return await refuse({ error: "dispute has no usable payout_split recorded" }, 409);
  }
  const { helperShare, posterShare } = shares;

  // ── 2. The job must be a single-helper, escrow-funded job in a payable state
  const { data: job, error: jobErr } = await supabaseAdmin
    .from("jobs")
    .select(
      "id, title, status, payment_status, helper_id, customer_id, budget, urgent_fee, helper_fee_percent, helper_fee_flat_cents, is_group_job, helpers_needed, sales_tax_amount, sales_tax_rate, stripe_payment_intent_id, stripe_session_id, onboarding_fee_amount, customer_fee_amount, platform_fee_percent",
    )
    .eq("id", dispute.job_id)
    .maybeSingle();
  if (jobErr) {
    console.error(`[execute-dispute-split] job read failed for ${dispute.job_id}:`, jobErr);
    return await refuse({ error: "job lookup failed — retry" }, 500);
  }
  if (!job) return await refuse({ error: "job not found for this dispute" }, 404);
  // The agreement is between THIS job's poster and Helpr, re-read now.
  if (agreement && (agreement.jobId !== job.id || agreement.posterId !== job.customer_id || agreement.helperId !== job.helper_id)) {
    return await refuse({ error: "the recorded agreement does not match this job's poster and Helpr — nothing was moved" }, 409);
  }

  // Group jobs: refuse, loudly. One escrow funds N helpers, so a partial split
  // needs N transfers and a per-helper share. Executing the single-helper path
  // here would pay the lead their slice, flip the job terminal, and permanently
  // strand every other roster member's money on the platform balance.
  if (job.is_group_job) {
    return await refuse(
      {
        error:
          // NOT "the full release": as of 2026-09-01 `admin_release_dispute`
          // refuses a multi-member roster too (create-payment, the group guard
          // in that action), because it can only transfer to jobs.helper_id
          // and would strand the rest of the roster. Full refund is the only
          // automated close for a group dispute until the roster fan-out
          // exists; naming the release here would send an admin at a 409.
          // A crew is decided member by member with rpc_decide_crew_dispute
          // (20260927012240, Q728) and settled by process-scheduled-payouts'
          // fan-out; rpc_decide_dispute now refuses a crew before recording
          // anything, so this is reachable only for a decision recorded
          // before that migration.
          "group jobs are not settled by this split — decide each crew member (rpc_decide_crew_dispute; the payout run pays or refunds each frozen share), or resolve it with the full refund action.",
        is_group_job: true,
        helpers_needed: job.helpers_needed ?? null,
      },
      409,
    );
  }

  // A prior attempt of THIS split claimed the dispute (the 'executed' case
  // already returned above, so any non-null value here is an unfinished run).
  // That, and only that, widens the payment-state gate — see RESUME_PAYMENT_STATES.
  // 'pending' is what `rpc_decide_dispute` stamps the moment the decision is
  // recorded — it means "decided, never attempted", NOT "a prior run moved
  // something". Counting it as a resume would widen the payment-state gate to
  // RESUME_PAYMENT_STATES on a FIRST attempt, letting this function settle a
  // split against a job some other path had already released or refunded.
  const isResume =
    dispute.execution_status != null && dispute.execution_status !== "pending";
  const allowedPaymentStates: readonly string[] = isResume
    ? [...EXECUTABLE_PAYMENT_STATES, ...RESUME_PAYMENT_STATES]
    : EXECUTABLE_PAYMENT_STATES;

  if (!allowedPaymentStates.includes(job.payment_status)) {
    return await refuse(
      {
        error: `job payment_status is ${job.payment_status}, expected ${allowedPaymentStates.join(" or ")}`,
        payment_status: job.payment_status,
        is_resume: isResume,
      },
      409,
    );
  }
  if (helperShare > 0 && !job.helper_id) {
    return await refuse({ error: "split awards the Helpr a share but the job has no helper_id" }, 409);
  }
  if (posterShare > 0 && !job.customer_id) {
    return await refuse({ error: "split awards the poster a share but the job has no customer_id" }, 409);
  }

  // ── How was this escrow funded? ──────────────────────────────────────────
  // A job can be funded by a Stripe charge, by a gift card, or by
  // BOTH (a gift smaller than the cost is redeemed and the shortfall is
  // collected by Stripe). The gift half carries no PaymentIntent, so a Stripe
  // refund cannot return it — leg 3 mints it back instead.
  //
  // Fail closed on a read error: "we could not tell how this was funded" must
  // never become "assume the whole escrow is a chargeable PaymentIntent",
  // which would refund the poster Stripe money that the gift, not their card,
  // put there.
  const { data: giftCardRow, error: giftCardErr } = await supabaseAdmin
    .from("gift_cards")
    .select("id, status")
    .eq("job_id", job.id)
    .in("status", ["redeemed", "reserved"])
    .limit(1)
    .maybeSingle();
  if (giftCardErr) {
    console.error(`[execute-dispute-split] gift_cards read failed for job ${job.id}:`, giftCardErr);
    return await refuse({ error: "funding-source check failed — retry" }, 500);
  }

  // How many cents of this escrow the gift actually paid for. Computed by
  // `restore_gift_card_for_job` in dry-run mode rather than here, on purpose:
  // the applied figure is NOT the gift's face value (a gift bigger than the
  // job has its remainder minted as a separate child credit the recipient
  // already holds), and a second copy of that arithmetic on this side is
  // exactly the drift this file's commission comment warns about.
  let giftAppliedCents = 0;
  if (giftCardRow) {
    if ((giftCardRow as { status?: string }).status === "reserved") {
      // Reserved, not redeemed: the gift was earmarked for this job but the
      // shortfall was never paid, so this job cannot be in escrow off the
      // back of it. Something is inconsistent — refuse rather than guess.
      return await refuse(
        {
          error:
            "this job's gift card is still only reserved, so the escrow's funding cannot be reconciled — nothing was moved. Cancel the job instead; that returns the gift.",
        },
        409,
      );
    }
    const { data: giftPreview, error: giftPreviewErr } = await supabaseAdmin.rpc(
      "restore_gift_card_for_job",
      { p_job_id: job.id, p_share_bps: 10000, p_dry_run: true },
    );
    const preview = (giftPreview ?? null) as { outcome?: string; applied_cents?: number } | null;
    const previewOutcome = giftPreviewErr ? null : preview?.outcome;
    if (previewOutcome !== "would_restore" && previewOutcome !== "already_restored") {
      // A null `error` is not proof of an answer — only the outcomes the
      // function actually defines are. PGRST202 here means the migration
      // that defines it has not deployed yet; either way the gift half of
      // this escrow is unknowable, so nothing may move.
      const why = giftPreviewErr
        ? `${giftPreviewErr.message}${(giftPreviewErr as { code?: string }).code ? ` (${(giftPreviewErr as { code?: string }).code})` : ""}`
        : `unrecognised outcome ${JSON.stringify(preview)}`;
      console.error(
        `[execute-dispute-split] gift valuation failed for job ${job.id}: ${why}`,
      );
      return await refuse(
        { error: "could not value this job's gift card — nothing was moved, retry" },
        503,
      );
    }
    giftAppliedCents = Number(preview?.applied_cents ?? 0);
    if (!Number.isFinite(giftAppliedCents) || giftAppliedCents < 0) {
      return await refuse({ error: "this job's gift card has no usable applied amount — refused" }, 409);
    }
  }

  // Stripe mode (owner 2026-10-12): the split runs where the escrow sits (the
  // stored session's mode). A Helpr of the other mode, or a test-account admin
  // on live money, moves nothing; a full refund to the poster stays possible
  // through create-payment admin_refund_dispute, which needs only the payer.
  let stripeSecretKey: string;
  try {
    stripeSecretKey = stripeSecretKeyFor(await jobMoneyMode(supabaseAdmin, job.id, { kind: "payout", actorId: adminUserId }));
  } catch (modeErr) {
    if (!(modeErr instanceof StripeModeRefused)) throw modeErr;
    console.error(JSON.stringify({ event: "stripe_mode_refused", fn: "execute-dispute-split", reason: modeErr.reason, detail: modeErr.message, job_id: job.id }));
    return await refuse(
      { error: modeErr.publicMessage, code: "stripe_mode_refused", reason: modeErr.reason },
      stripeModeRefusedStatus(modeErr),
    );
  }
  const stripe = new Stripe(stripeSecretKey, { apiVersion: "2025-08-27.basil" });

  // ── 3. Re-verify the PaymentIntent against Stripe — never the DB row alone ─
  let paymentIntentId = job.stripe_payment_intent_id;
  if (!paymentIntentId && job.stripe_session_id) {
    try {
      const session = await stripe.checkout.sessions.retrieve(job.stripe_session_id, {
        expand: ["payment_intent"],
      });
      paymentIntentId = typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id;
      if (paymentIntentId) {
        // Backfill is a convenience, not a precondition — this run already has
        // the id in hand. Non-blocking, but never silently dropped: a failure
        // means the next path to need it pays for another session round-trip.
        const { error: backfillErr } = await supabaseAdmin
          .from("jobs")
          .update({ stripe_payment_intent_id: paymentIntentId })
          .eq("id", job.id);
        if (backfillErr) {
          console.error(
            `[execute-dispute-split] stripe_payment_intent_id backfill failed for job ${job.id}:`,
            backfillErr,
          );
        }
      }
    } catch (e) {
      // Both branches refuse (lh-money-escrow review of Q891, S1 and R1): a job
      // that opened a checkout may hold card money even when a gift was also
      // applied, so an unreadable session must never be split as gift-only.
      if (isTestObjectUnderLiveKey(e)) {
        logTestObjectUnderLiveKey("execute-dispute-split", { job_id: job.id, dispute_id: disputeId, object: "checkout.session", id: job.stripe_session_id });
        return await refuse(
          { error: "this job's checkout ran in Stripe test mode, so there is no real money behind it — split refused. No money was moved." },
          409,
        );
      }
      console.error(`[execute-dispute-split] could not retrieve session for job ${job.id}:`, e);
      return await refuse({ error: "could not read the checkout session — retry" }, 502);
    }
  }
  if (!paymentIntentId && giftAppliedCents === 0) {
    return await refuse({ error: "no payment intent on file — cannot verify or split the escrow" }, 409);
  }

  // A wholly gift-funded job legitimately has no PaymentIntent: `redeem_gift_card`
  // flips it straight to 'escrow' out of the prepaid platform balance without
  // ever opening a checkout. Everything Stripe-shaped below is therefore
  // conditional, and settles to zero when there is no charge — the same shape
  // release-payout uses for its gift card branch.
  let pi: Stripe.PaymentIntent | null = null;
  let capturedCents = 0;
  let escrowChargeId: string | null = null;
  if (paymentIntentId) {
    try {
      pi = await stripe.paymentIntents.retrieve(paymentIntentId, {
        expand: ["latest_charge.balance_transaction"],
      });
    } catch (e) {
      if (isTestObjectUnderLiveKey(e)) {
        logTestObjectUnderLiveKey("execute-dispute-split", { job_id: job.id, dispute_id: disputeId, object: "payment_intent", id: paymentIntentId });
        return await refuse(
          { error: "this escrow was paid in Stripe test mode, so there is no real money behind it — split refused. No money was moved." },
          409,
        );
      }
      console.error(`[execute-dispute-split] paymentIntents.retrieve failed for ${paymentIntentId}:`, e);
      return await refuse({ error: "could not verify the escrow charge — retry" }, 502);
    }
    if (pi.status !== "succeeded") {
      return await refuse(
        { error: `escrow charge not captured (PaymentIntent status: ${pi.status}) — split refused`, pi_status: pi.status },
        409,
      );
    }
    const received = pi.amount_received ?? pi.amount;
    if (!Number.isFinite(received) || (received as number) <= 0) {
      await postSlackOpsAlert({
        kind: "money_at_risk",
        severity: "warning",
        title: "Dispute split aborted — invalid captured amount",
        message:
          "execute-dispute-split could not compute a split: the PaymentIntent's captured amount was missing or non-positive. Nothing moved; the dispute is left unexecuted for manual review.",
        fields: { job_id: job.id, dispute_id: disputeId, payment_intent: paymentIntentId, captured_cents: String(received) },
      });
      return await refuse({ error: "escrow captured amount is missing or non-positive — split refused" }, 409);
    }
    capturedCents = received as number;
    escrowChargeId = typeof pi.latest_charge === "string"
      ? pi.latest_charge
      : pi.latest_charge?.id ?? null;
  }

  // The whole escrow, whatever paid for it. THE cap every leg is judged
  // against. On a gift-funded job the helper transfer has no
  // `source_transaction` (there is no charge to draw from), so Stripe cannot
  // enforce "never over-draw the escrow" server-side and this figure is the
  // only guard left standing.
  const escrowValueCents = capturedCents + giftAppliedCents;

  // Which charge — if any — the helper transfer may be drawn from.
  //
  // `source_transaction` makes Stripe enforce the escrow cap server-side, but
  // ONLY when that charge IS the escrow. On a MIXED job (a gift smaller than
  // the cost, with the shortfall collected by card) the PaymentIntent covers
  // just the shortfall, while the helper's leg is scaled off the whole budget
  // — so pinning the transfer to it asks Stripe to move more than the source
  // charge holds and `transfers.create` throws every time. That failure is
  // permanent: leg 1 returns before the poster's refund and the gift restore
  // ever run, so a retry reproduces it exactly and the escrow is stranded
  // with the dispute unexecutable.
  //
  // `release-payout` avoids this by skipping the whole PaymentIntent block for
  // any gift-card-funded job (index.ts:341) — it never refunds, so it never needs
  // `capturedCents`. This function does need it (the poster's cash leg draws
  // on the capture), so the charge is still retrieved; only its use as a
  // transfer SOURCE is withheld. `checkoutSessionCompleted.ts:617-619` states
  // the contract: a gift-funded job pays the helper from the platform balance,
  // never from the difference PI.
  //
  // When no gift contributed, the charge is the entire escrow and remains the
  // correct source — that path is unchanged.
  const transferSourceChargeId = giftAppliedCents > 0 ? null : escrowChargeId;

  // ── 4. Money math ────────────────────────────────────────────────────────
  //
  // Helper leg — the SAME shape release-payout uses, scaled by the split, so
  // that a 100/0 split settles to exactly what a full release would have paid:
  //
  //   helper budget share = budget × helperShare
  //   helper urgent share = netUrgentFee(urgent_fee) × helperShare
  //   platform commission = jobHelprCommissionDollars(job, helper budget share, pct, helper urgent share)
  //   helper payout       = budget share + urgent share − commission
  //
  // The commission comes from the ONE shared implementation
  // (`_shared/helperFees.ts`) — a local re-derivation is what put the two
  // payout paths a cent apart on 2,243 (budget, tier) pairs, and the parity
  // tests now fail on that drift. It applies to the helper's PORTION, not the
  // whole budget: the platform's cut of an award it only partly granted is
  // proportional to the award.
  //
  // Poster leg — a share of what was actually CAPTURED (budget + service fee +
  // tax + urgent fee), minus Stripe's 2.9%+$0.30, which Stripe keeps on a
  // refund. At a 0/100 split that is byte-for-byte what admin_refund_dispute
  // returns today, so the endpoints of this function and the endpoints of the
  // existing quick actions agree.
  //
  // The bases differ on purpose: a helper never earns the poster's service fee
  // or sales tax, but the poster paid them and gets their share back.
  const { data: feeSettings, error: feeSettingsErr } = await supabaseAdmin
    .from("platform_settings")
    .select("helper_fee_percent")
    .limit(1)
    .single();
  if (feeSettingsErr || feeSettings?.helper_fee_percent == null) {
    // Same rule as release-payout: refuse rather than settle money against a
    // platform_settings row we could not read at all. Kept as a config-sanity
    // assertion — the percent itself is no longer the fee fallback.
    console.error(`[execute-dispute-split] platform_settings read failed for job ${job.id}:`, feeSettingsErr);
    return await refuse({ error: "fee configuration unavailable — retry" }, 500);
  }
  // Fee fallback (profile-read failure only): frozen per-job rate, then the
  // FREE-tier rate. Identical chain to release-payout and
  // process-scheduled-payouts — every path that resolves a helper commission
  // must fall back to the same number, or the rate a helper is charged depends
  // on which path happened to settle their job. Derived from
  // DEFAULT_TIER_FEE_PERCENT, never a literal, so the ladder stays the single
  // source of truth. This used to fall back to
  // platform_settings.helper_fee_percent (10 in prod), which under-charged the
  // platform against a free helper's real 12%.
  // Roadmap F3: a flat-model job keeps its stamp; no tier read.
  const helperFeePercent = flatFeePercentOf(job) ?? await getHelperFeePercent(
    supabaseAdmin,
    job.helper_id,
    job.helper_fee_percent ?? DEFAULT_TIER_FEE_PERCENT,
  );

  const perHelperBudget = Number(job.budget);
  // Q2298 (owner, 2026-10-21): an agreed PART refund returns EXACTLY the
  // amount asked ("asking $20 refunds $20"), not that share of everything
  // charged. The poster gets amount_cents back; everything else is settled as
  // a release of the price less that amount would be: the Helpr's share is
  // the price less the amount and the rush fee less its refunded share, less their fee;
  // the card processing fee, service fee and sales tax stay with the kept part
  // as they do on any release. An agreed ALL refund keeps the admin full-refund
  // rule below (what was paid, less the card cost). Fails closed: a recorded
  // price that is not the job's price, more than the charge can return, or a
  // gift-funded job (how an exact amount divides between the card and the gift
  // is not decided) moves nothing; an admin settles it.
  // JOB-455: an admin's retry of a GIFT-funded agreed part keeps the admin's
  // recorded split, as before the admin path read the agreement (how an exact
  // amount divides between card and gift is not decided; the service door
  // refuses it below and leaves it to the admin).
  if (!agreementCaller && agreement !== null && giftAppliedCents > 0 && agreement.amountCents < agreement.budgetCents) {
    agreement = null;
  }
  const exactAgreed = agreement !== null && agreement.amountCents < agreement.budgetCents;
  if (exactAgreed && agreement !== null && agreement.budgetCents !== Math.round(perHelperBudget * 100)) {
    return await refuse({ error: "the agreed refund's price is not this job's price — nothing was moved; an admin settles it" }, 409);
  }
  if (exactAgreed && giftAppliedCents > 0) {
    return await refuse({ error: "an agreed part refund on a gift-funded job is settled by an admin (how the amount divides between the card and the gift is not decided) — nothing was moved" }, 409);
  }
  const helperBudgetShareDollars = exactAgreed && agreement !== null
    ? (agreement.budgetCents - agreement.amountCents) / 100
    : perHelperBudget * helperShare;
  // Owner 2026-10-21: an agreed part also returns the rush (urgent) fee in the
  // SAME share as the price (no cliff): $20 asked of a $40 job with a $10 rush
  // fee returns $20 + $5, and the Helpr keeps the other $5 of it
  // (_shared/refundRush.ts, the one rule the preview and the notice share).
  const rushCents = Math.round(netUrgentFeeDollars(job.urgent_fee) * 100);
  const rushBackCents = exactAgreed && agreement !== null
    ? agreedRushRefundCents(rushCents, agreement.amountCents, agreement.budgetCents)
    : 0;
  const helperUrgentShareDollars = exactAgreed
    ? (rushCents - rushBackCents) / 100
    : netUrgentFeeDollars(job.urgent_fee) * helperShare;
  const platformFeeDollars = jobHelprCommissionDollars(job, helperBudgetShareDollars, helperFeePercent, helperUrgentShareDollars);
  const helperPayoutDollars =
    helperBudgetShareDollars + helperUrgentShareDollars - platformFeeDollars;
  // Exact cents (FTU-0805). The poster's refund below is computed from its
  // own share, not as "the rest".
  const helperCents = roundPayoutDownCents(Math.max(0, Math.round(helperPayoutDollars * 100)));
  const platformFeeCents = Math.round(platformFeeDollars * 100);

  // Stripe's processing floor applies only to money Stripe actually processed.
  // The gift leg has none: create-gift-card-checkout already charged the DONOR that
  // cost when the gift was bought, so withholding it again here would take the
  // same cut twice out of one dollar.
  // Q1674 (owner, 2026-10-12): a first job's $2 setup fee is kept ("paid and
  // done"), so it is not part of what the poster's share is drawn from.
  // THE refund amount (owner, 2026-10-14: never absorb a fee), from
  // _shared/refundAmount.ts, exactly as admin_refund_dispute computes it: the
  // card cost only (Stripe's real fee, or customer_fee_amount on a job priced
  // with no service fee), never a legacy service fee from a poster who won.
  // A failed Checkout Session read is null here (lh-money-escrow review of
  // JOB-455 #1): the share paths keep no tax then, as before, but a flat
  // refund (an agreed part, a Guarantee price refund) is refused below, since
  // its amount now depends on the tax.
  const chargeTaxRead = await checkoutChargeTaxCents(stripe, pi);
  const chargeTaxCents = chargeTaxRead ?? 0;
  const posterBase = refundToPayerCents({
    capturedCents,
    actualFeeCents: pi ? actualOrEstimatedFeeCents(pi, capturedCents) : 0,
    customerFeeCents: pi ? cardCostFeeCents(job) : 0,
    setupFeeCents: pi ? setupFeeKeptCents(job) : 0,
    taxCents: chargeTaxCents,
    // Re-review of 04ea182985: a gift-reduced job-site charge keeps tax at the job's own rate.
    taxableCents: pi ? jobSiteTaxableCents(pi.metadata as Record<string, string> | null) : null,
  });
  const nonRefundableCents = posterBase.feeKeptCents;
  const refundableCents = posterBase.ceilingCents;
  // JOB-455: the price the charge's tax was figured on, and what Stripe
  // spreads a flat refund's tax reversal over (the whole capture, or a
  // job-site charge's tax transaction total). A Checkout (automatic_tax)
  // charge prorates over the whole capture, so its rate is tax / (capture -
  // tax) as in refundToPayerCents; a job-site charge's transaction leaves the
  // untaxed setup fee out (lh-money-escrow review of JOB-455 #5).
  const piTaxMetadata = pi ? (pi.metadata as Record<string, string> | null) : null;
  const chargeTaxedPriceCents = chargeTaxableCents({
    capturedCents,
    taxCents: chargeTaxCents,
    untaxedCents: jobSiteTaxed(piTaxMetadata) ? posterBase.setupKeptCents : 0,
    taxableCents: jobSiteTaxableCents(piTaxMetadata),
  });
  const flatTaxBaseCents = flatRefundTaxBaseCents({
    metadata: piTaxMetadata,
    capturedCents,
    taxCents: chargeTaxCents,
    taxableCents: chargeTaxedPriceCents,
  });
  // Helpr Guarantee: the poster's share of the job's PRICE, never more than
  // the charge can return (the same ceiling), and none of the rush or service
  // fee. A gift-funded charge is settled by an admin, as on the exact path:
  // how a price-only amount divides between card and gift is not decided.
  // A TAXED charge settles like any other (JOB-455): Q1998 was measured
  // 2026-11-04 (Stripe Tax reverses a flat partial refund of an automatic_tax
  // Checkout charge itself, prorated), and stripe-webhook _visitTaxReversal
  // reverses a job-site (Tax API) charge's tax for each refund. Owner Q2082
  // (a): only the tax on KEPT parts is kept, so the price share goes back
  // with the tax charged on it (priceRefundWithTaxCents), capped at what the
  // charge can return.
  const guaranteePriceOnly = guaranteeClaim && !exactAgreed && posterShare > 0;
  if (guaranteePriceOnly && giftAppliedCents > 0) {
    return await refuse({ error: "a Helpr Guarantee refund on a gift-funded job is settled by an admin — nothing was moved" }, 409);
  }
  // lh-money-escrow review of JOB-455 #1: a flat refund's amount depends on
  // the charge's tax, so an unread tax never counts as none. A failed
  // Checkout Session read is a passing 502 (the sweep or the admin retries).
  // A recurring visit (an off-session charge, metadata type recurring_visit)
  // has no Checkout Session: its tax is the visit job's own sales_tax_amount
  // (charge-recurring-visits writes it from Stripe's figure, with
  // sales_tax_rate over the base Stripe taxed). Re-review #1.
  let flatTaxCents = chargeTaxCents;
  let flatTaxedPriceCents = chargeTaxedPriceCents;
  let flatBaseCents = flatTaxBaseCents;
  // What a flat refund may return at most: the charge's own ceiling, or on a
  // taxed visit the ceiling figured with the visit's tax, so the tax on the
  // kept card fee is kept too (Q2082 (a); re-review #1 of the visit fix).
  let flatCeilingCents = refundableCents;
  if ((exactAgreed || guaranteePriceOnly) && pi) {
    if (chargeTaxRead === null) {
      return await refuse({ error: "could not read this charge's sales tax — nothing was moved, retry" }, 502);
    }
    if (piTaxMetadata?.type === "recurring_visit") {
      const visit = visitTaxCents(job);
      if (visit === null) {
        return await refuse({ error: "this visit's sales tax is not recorded — nothing was moved; an admin settles it" }, 409);
      }
      flatTaxCents = visit.taxCents;
      flatTaxedPriceCents = visit.taxableCents;
      flatBaseCents = visit.taxCents > 0 && visit.taxableCents > 0 ? Math.min(capturedCents, visit.taxableCents + visit.taxCents) : capturedCents;
      if (visit.taxCents > 0) {
        flatCeilingCents = Math.min(refundableCents, refundToPayerCents({
          capturedCents,
          actualFeeCents: actualOrEstimatedFeeCents(pi, capturedCents),
          customerFeeCents: cardCostFeeCents(job),
          setupFeeCents: setupFeeKeptCents(job),
          taxCents: visit.taxCents,
          taxBaseCents: flatBaseCents,
          // A visit is never gift-reduced: its own taxable price (0 = use the base).
          taxableCents: visit.taxableCents,
        }).ceilingCents);
      }
    }
  }
  const refundCents = exactAgreed && agreement !== null
    ? agreement.amountCents + rushBackCents
    : guaranteePriceOnly
      ? Math.max(0, Math.min(flatCeilingCents, priceRefundWithTaxCents({
        priceCents: Math.round(perHelperBudget * 100 * posterShare),
        taxCents: flatTaxCents,
        taxableCents: flatTaxedPriceCents,
      })))
      : Math.max(0, Math.round(refundableCents * posterShare));
  // JOB-455: a TAXED charge settles on the exact path too. Q1998 (measured
  // 2026-11-04): Stripe Tax reverses a flat partial refund of an automatic_tax
  // Checkout charge on its own, prorated, so the tax still kept is
  // flatRefundTaxKeptCents below (what the refund notice records).
  // flatCeilingCents is refundableCents, or lower on a taxed visit (never looser).
  if (exactAgreed && refundCents > flatCeilingCents) {
    return await refuse({ error: `the agreed refund (${refundCents}c) is more than this charge can return (${flatCeilingCents}c) — nothing was moved; an admin settles it` }, 409);
  }

  // Gift leg. Basis points, not dollars: the amount is computed inside
  // `restore_gift_card_for_job` from the applied value it alone knows, so the
  // formula lives in exactly one place. `Math.floor` mirrors that function's
  // integer division so this figure and the row it eventually writes agree to
  // the cent — and rounds toward the platform, never toward minting money.
  const giftShareBps = exactAgreed ? 0 : Math.min(10000, Math.max(0, Math.round(posterShare * 10000)));
  const giftRestoreCents = Math.floor((giftAppliedCents * giftShareBps) / 10000);

  if (helperCents === 0 && refundCents === 0 && giftRestoreCents === 0) {
    // Nothing to move — a degenerate split, or a capture entirely consumed by
    // the Stripe fee. Never a silent success: no ledger row would be written,
    // so this alert is the only durable trace.
    console.error(
      `[execute-dispute-split] nothing to move for dispute ${disputeId} ` +
        `(helperShare=${helperShare}, capturedCents=${capturedCents}, nonRefundableCents=${nonRefundableCents}).`,
    );
    await postSlackOpsAlert({
      kind: "custom",
      severity: "info",
      title: "Dispute split resolved with $0 moved",
      message:
        "A decided split computed to $0 for both sides. Nothing was transferred or refunded. Verify this was intended.",
      fields: {
        dispute_id: disputeId,
        job_id: job.id,
        helper_share: helperShare,
        captured_cents: capturedCents,
        gift_applied_cents: giftAppliedCents,
        non_refundable_cents: nonRefundableCents,
      },
    });
    return await refuse({ error: "this split computes to $0 for both sides — nothing to execute" }, 422);
  }

  // HARD CAP, the same one release-payout carries: never move more than the
  // escrow was actually funded with. `budget` is poster-writable while the job
  // is unpaid, so a raised budget must not become a transfer out of the
  // platform's own balance. `source_transaction` on the transfer below is the
  // second, independent guard — Stripe itself then refuses to over-draw the
  // charge — but a gift-funded job has no charge to draw from, so on that path
  // this assertion stands alone. The gift leg counts against the cap: it is
  // real value leaving the platform, just denominated in credit rather than
  // dollars.
  if (helperCents + refundCents + giftRestoreCents > escrowValueCents) {
    console.error(
      `[execute-dispute-split] REFUSING: helper ${helperCents}c + refund ${refundCents}c + gift ${giftRestoreCents}c exceeds escrow ${escrowValueCents}c (captured ${capturedCents}c + gift ${giftAppliedCents}c) (dispute ${disputeId}).`,
    );
    await postSlackOpsAlert({
      kind: "custom",
      severity: "critical",
      title: "Dispute split blocked — exceeds captured escrow",
      message:
        "A dispute split computed to more than the escrow was funded with. Nothing moved. The job's budget may have been altered after checkout.",
      fields: {
        dispute_id: disputeId,
        job_id: job.id,
        helper_cents: helperCents,
        refund_cents: refundCents,
        gift_restore_cents: giftRestoreCents,
        captured_cents: capturedCents,
        gift_applied_cents: giftAppliedCents,
        escrow_value_cents: escrowValueCents,
      },
    });
    return await refuse(
      {
        error: "split exceeds the captured escrow — refused",
        helper_cents: helperCents,
        refund_cents: refundCents,
        gift_restore_cents: giftRestoreCents,
        captured_cents: capturedCents,
        escrow_value_cents: escrowValueCents,
      },
      409,
    );
  }

  // ── 5. Ledger reads decide which legs are still outstanding ──────────────
  // Both reads fail CLOSED: a failed read is indistinguishable from "no prior
  // movement", and proceeding on that would double-pay once Stripe's
  // idempotency window (~24h) has expired.
  const { data: transferRows, error: transferReadErr } = await supabaseAdmin
    .from("payout_transfers")
    // amount_cents / platform_fee_cents are read, not just the status: when the
    // transfer leg is SKIPPED because a prior attempt settled it, the ledger is
    // the only truthful record of what moved. Recomputing here can disagree —
    // `getHelperFeePercent` resolves the helper's LIVE subscription tier, so a
    // tier change between attempts would make this run report (and stamp on the
    // dispute) a figure no transfer was ever made at.
    // `metadata` too: only a row THIS split wrote (metadata.dispute_id) is one
    // of its legs. Any other live row is money another path moved, and the
    // in-claim check at 6c refuses over it (lh-money-escrow round 3, H3).
    .select("id, stripe_transfer_id, status, amount_cents, platform_fee_cents, metadata")
    .eq("job_id", job.id);
  if (transferReadErr) {
    console.error(`[execute-dispute-split] payout_transfers read failed for job ${job.id}:`, transferReadErr);
    return await refuse({ error: "duplicate-transfer check failed — retry" }, 500);
  }
  // 'reversed' counts as settled: money DID move once and was clawed back, so
  // re-paying is an operator decision, not an automatic retry. Only 'failed'
  // (money never left) is safely re-payable, and it salts the idempotency key
  // below so Stripe issues a genuinely new attempt rather than replaying the
  // cached failure.
  // Typed explicitly (not inferred from `.find`) so the Stripe-recovery branch
  // below can synthesise a settled row without a cast through `undefined`.
  type SettledTransfer = {
    stripe_transfer_id: string | null;
    status: string | null;
    amount_cents: number | null;
    platform_fee_cents: number | null;
    // Q2167: carries helpr_fault_fee_cents (absent on a row recovered from Stripe).
    metadata?: unknown;
  };
  const isOwnRow = (r: { metadata?: unknown }) =>
    (r.metadata as { dispute_id?: unknown } | null | undefined)?.dispute_id === disputeId;
  let settledTransfer: SettledTransfer | undefined = (transferRows ?? []).find((r) =>
    ["pending", "paid", "reversed"].includes(r.status as string) && isOwnRow(r)
  );
  // Q2357: a CANCELED leg (transfer.canceled) is a failed attempt too: without counting it the retry reused
  // the first key and Stripe replayed the canceled transfer as if it had been sent.
  const failedTransferCount = (transferRows ?? []).filter((r) => r.status === "failed" || r.status === "canceled").length;

  // Q2357 (lh-money-escrow review must-fix): a leg the ledger records as failed or canceled moved no money.
  // The webhook re-opens the dispute for a re-run after such a transfer, so neither recovery source may adopt
  // it as paid (that marked the split executed again with the Helpr unpaid).
  const deadIds = new Set<string>(
    (transferRows ?? [])
      .filter((r) => (r.status === "failed" || r.status === "canceled") && isOwnRow(r) && r.stripe_transfer_id)
      .map((r) => r.stripe_transfer_id as string),
  );
  /** A Stripe transfer of this split whose money still stands: not failed, canceled or taken back in full. */
  const carriesThisSplit = (t: Stripe.Transfer) =>
    t?.metadata?.dispute_id === disputeId && !deadIds.has(t.id) &&
    !(Number(t.amount_reversed ?? 0) > 0 && Number(t.amount_reversed) >= Number(t.amount));

  // Last-resort cross-check for the TRANSFER leg, the exact mirror of the
  // refund heal below — and for the exact same reason.
  //
  // The idempotency key stops protecting anything after Stripe's ~24h replay
  // window, so "transfer succeeded → `payout_transfers` insert failed →
  // nobody retried for a day" would let this function issue a SECOND real
  // transfer to the Helpr. The refund leg already guards that case by asking
  // Stripe; the transfer leg was relying on the ledger alone, which is the one
  // record we have just proved can be missing.
  //
  // Two independent recovery sources, both already in hand and neither
  // dependent on the window:
  //   1. `dispute.execution_transfer_id` — `markFailed` records it precisely
  //      when the transfer settled but its ledger write did not (:895).
  //   2. Stripe's own transfer list for this job's `transfer_group`, matched
  //      on `metadata.dispute_id`, which every transfer here carries.
  // Kept off the first-attempt path, where there is nothing to find.
  if (!settledTransfer && isResume && helperCents > 0) {
    let recovered: string | null = null;
    // What Stripe says the recovered transfer carried (lh-money-escrow
    // re-review of b1730c932 #1): the healed ledger row records THAT, never a
    // re-computed amount.
    let recoveredStripeCents: number | null = null;
    try {
      const priorTransfers = await stripe.transfers.list({
        transfer_group: `job_${job.id}`,
        limit: 100,
      });
      const match = (priorTransfers?.data ?? []).find(carriesThisSplit);
      if (match) {
        recovered = match.id;
        recoveredStripeCents = Number.isFinite(Number(match.amount)) ? Number(match.amount) : null;
      }
    } catch (e) {
      // Fail CLOSED: an unverifiable transfer history is exactly the case
      // this check exists for, so never fall through to "nothing was paid".
      console.error(`[execute-dispute-split] transfers.list failed for job ${job.id}:`, e);
      return await refuse({ error: "could not verify prior transfers — retry" }, 502);
    }
    // The dispute row's own record is the second source. Only trusted when
    // Stripe confirms the object exists, so a stale or hand-edited value can
    // never make this function skip a payout that never happened.
    if (!recovered && dispute.execution_transfer_id && !deadIds.has(dispute.execution_transfer_id)) {
      try {
        const stamped = await stripe.transfers.retrieve(dispute.execution_transfer_id);
        if (stamped?.id) {
          recovered = stamped.id;
          recoveredStripeCents = Number.isFinite(Number(stamped.amount)) ? Number(stamped.amount) : null;
        }
      } catch (e) {
        if (isTestObjectUnderLiveKey(e)) {
          // A test-mode stamp means an earlier execution ran under the test
          // key. That run's money never moved, but its state is unknowable from
          // here, so a live transfer now could pay a leg the admin already
          // settled another way (lh-money-escrow review of Q891, must-fix).
          // Refuse and leave the decision to a person.
          logTestObjectUnderLiveKey("execute-dispute-split", { job_id: job.id, dispute_id: disputeId, object: "transfer", id: dispute.execution_transfer_id });
          return await refuse(
            { error: "a prior execution ran in Stripe test mode; nothing moved now, decide by hand (an admin clears the checked stamps with rpc_clear_test_mode_dispute_stamp and, for a refund stamp, rpc_clear_test_mode_dispute_refund_stamp, then supersedes; when the books already record a test-mode refund or transfer, the admin presses Clear test-mode records and re-open)" },
            409,
          );
        } else {
          console.error(
            `[execute-dispute-split] could not verify stamped transfer ${dispute.execution_transfer_id}:`,
            e,
          );
          return await refuse({ error: "could not verify prior transfers — retry" }, 502);
        }
      }
    }
    if (recovered) {
      // Q2082 (b), lh-money-escrow re-review of b1730c932 #1: the recovered
      // transfer carried the split less any Helpr-fault card fee the attempt
      // that sent it took, so the healed row records the amount STRIPE shows.
      // It never calls take_helpr_fault_fee: that could take NEW debt billed
      // since, book it as collected and withhold none of it.
      if (recoveredStripeCents == null) {
        console.error(`[execute-dispute-split] recovered transfer ${recovered} for dispute ${disputeId} has no readable amount; recording the split's share`);
      }
      const recoveredCents = recoveredStripeCents ?? helperCents;
      // Stamp the recovered leg on the dispute FIRST (round-5 review, LOW-4):
      // the ledger heal below is best-effort, and every later exit of this run
      // — a claim refusal, a refund failure — would otherwise leave the leg
      // recorded nowhere, so rpc_supersede_dispute_decision could read
      // "nothing moved". Scoped to a still-decided row; failure is logged.
      const { error: stampLegErr } = await supabaseAdmin
        .from("disputes")
        .update({ execution_transfer_id: recovered })
        .eq("id", disputeId)
        .eq("status", "decided");
      if (stampLegErr) {
        console.error(`[execute-dispute-split] could not stamp recovered transfer ${recovered} on dispute ${disputeId}:`, stampLegErr);
      }
      console.warn(
        `[execute-dispute-split] transfer ${recovered} for dispute ${disputeId} exists at Stripe but not in payout_transfers — treating the leg as settled and healing the ledger.`,
      );
      settledTransfer = {
        stripe_transfer_id: recovered,
        status: "paid",
        amount_cents: recoveredCents,
        platform_fee_cents: platformFeeCents,
      };
      // Heal the divergence we just proved. Best-effort: the leg is settled
      // either way, so a failed write must not block the rest of the split.
      const { error: healErr } = await supabaseAdmin.from("payout_transfers").upsert(
        {
          job_id: job.id,
          helper_id: job.helper_id,
          stripe_transfer_id: recovered,
          amount_cents: recoveredCents,
          platform_fee_cents: platformFeeCents,
          status: "paid",
          initiated_by: agreementCaller ? "system" : "admin",
          initiated_by_user_id: adminUserId,
          metadata: {
            source: "execute_dispute_split",
            dispute_id: disputeId,
            helper_share: helperShare,
            recovered_from_stripe: true,
          },
        },
        { onConflict: "stripe_transfer_id", ignoreDuplicates: true },
      );
      if (healErr) {
        console.error(
          `[execute-dispute-split] could not heal the payout_transfers row for ${recovered}:`,
          healErr,
        );
      }
    }
  }

  // Every refund on the job, whatever wrote it. The first draft filtered
  // source='dispute_split', which both hid a Quick Refund / cancellation refund
  // from this split and counted ANOTHER dispute's split refund as this one's
  // leg (round 3, H3). Only this dispute's own row settles the refund leg; the
  // rest are refused over at 6c.
  const { data: refundRows, error: refundReadErr } = await supabaseAdmin
    .from("payment_refunds")
    .select("id, stripe_refund_id, source, amount_cents, metadata")
    .eq("job_id", job.id);
  if (refundReadErr) {
    console.error(`[execute-dispute-split] payment_refunds read failed for job ${job.id}:`, refundReadErr);
    return await refuse({ error: "duplicate-refund check failed — retry" }, 500);
  }
  let settledRefund: { id: string | null; stripe_refund_id: string | null; source: string | null } | undefined =
    (refundRows ?? []).find((r) => r.source === "dispute_split" && isOwnRow(r));

  // Last-resort cross-check, ONLY on a resume with an empty refund ledger.
  //
  // Stripe replays a reused idempotency key for about 24 hours. Past that
  // window the key is meaningless, so the sequence "refund succeeded → ledger
  // write failed → nobody retried for a day" would let this function issue a
  // SECOND real refund. Ask Stripe directly instead: every refund this function
  // creates carries `metadata.dispute_id`, so one already out for this dispute
  // is recognisable no matter how long ago it was made. Kept off the first-
  // attempt path, where there is by definition nothing to find.
  if (!settledRefund && isResume && refundCents > 0 && paymentIntentId) {
    try {
      const priorRefunds = await stripe.refunds.list({ payment_intent: paymentIntentId, limit: 100 });
      // Q1355 (3): a failed or canceled refund moved no money; re-booking it
      // as this leg would close the split with the poster never repaid.
      const match = (priorRefunds?.data ?? []).find(
        (r: Stripe.Refund) => r?.metadata?.dispute_id === disputeId && r.status !== "failed" && r.status !== "canceled",
      );
      if (match) {
        console.warn(
          `[execute-dispute-split] refund ${match.id} for dispute ${disputeId} exists at Stripe but not in payment_refunds — treating the leg as settled and healing the ledger.`,
        );
        settledRefund = { id: null, stripe_refund_id: match.id, source: "dispute_split" };
        // Heal the divergence we just proved, so the next run answers from the
        // ledger instead of paying for another Stripe round-trip. Best-effort:
        // the leg is already settled either way, so a failed write must not
        // block the rest of the settlement.
        const { error: healErr } = await supabaseAdmin.from("payment_refunds").upsert(
          {
            job_id: job.id,
            customer_id: job.customer_id,
            stripe_refund_id: match.id,
            stripe_payment_intent_id: paymentIntentId,
            amount_cents: Math.round(Number(match.amount ?? 0)),
            currency: match.currency ?? "usd",
            is_partial: true,
            reason: "dispute split — poster's share (ledger row recovered from Stripe)",
            source: "dispute_split",
            initiated_by_user_id: adminUserId,
            metadata: { dispute_id: disputeId, recovered_from_stripe: true },
          },
          { onConflict: "stripe_refund_id", ignoreDuplicates: true },
        );
        if (healErr) {
          console.error(
            `[execute-dispute-split] could not heal the payment_refunds row for ${match.id}:`,
            healErr,
          );
        }
      }
    } catch (e) {
      // Fail CLOSED: an unverifiable refund history is exactly the case this
      // check exists for, so never fall through to "no prior refund".
      console.error(`[execute-dispute-split] refunds.list failed for ${paymentIntentId}:`, e);
      return await refuse({ error: "could not verify prior refunds — retry" }, 502);
    }
  }

  // A settled payout on a job whose split awards the Helpr NOTHING is a
  // contradiction: the money already left toward the Helpr, and refunding the
  // poster their "whole" share on top would pay the same escrow out twice. The
  // payment_status gate above normally makes this unreachable (a real payout
  // leaves the job 'released'), so reaching it means the DB and Stripe already
  // disagree — refuse and let a human look.
  if (settledTransfer && helperCents === 0) {
    console.error(
      `[execute-dispute-split] REFUSING dispute ${disputeId}: split awards the Helpr $0 but transfer ${settledTransfer.stripe_transfer_id} already settled on job ${job.id}.`,
    );
    await postSlackOpsAlert({
      kind: "payout_failed",
      severity: "critical",
      title: "Dispute split contradicts an already-settled payout",
      message:
        "A split awarding the Helpr nothing was run against a job that already has a settled payout transfer. Refunding the poster in full would pay the same escrow out twice. Nothing moved — reconcile by hand.",
      fields: {
        dispute_id: disputeId,
        job_id: job.id,
        existing_transfer_id: String(settledTransfer.stripe_transfer_id),
        transfer_status: String(settledTransfer.status),
      },
    });
    return await refuse(
      {
        error:
          "a payout for this job has already settled, so a split awarding the Helpr nothing cannot be executed — reconcile this one by hand",
        existing_transfer_id: settledTransfer.stripe_transfer_id,
      },
      409,
    );
  }

  // What the helper leg is actually worth, once the ledger has had its say. On
  // a first attempt these are this run's computed figures; on a resume that
  // skips a settled transfer they are the LEDGER's, which is the only record of
  // what really left. Everything downstream — the cap re-check, the job's
  // frozen fee, the dispute stamp, the notification, the response — reports
  // these, never the recomputed pair.
  const ledgerHelperCents = Number(settledTransfer?.amount_cents);
  const ledgerFeeCents = Number(settledTransfer?.platform_fee_cents);
  // `let`: on a first attempt the Helpr leg below sets it to what the
  // transfer actually carried, less a Helpr-fault card fee (Q2082 (b)).
  let movedHelperCents = settledTransfer && Number.isFinite(ledgerHelperCents)
    ? ledgerHelperCents
    : helperCents;
  // Q2167: the Helpr-fault card fee that leg kept back, for the Helpr's notice
  // (the ledger's on a resume; set by the Helpr leg below on a first attempt).
  let movedHelprFaultFeeCents = settledTransfer ? ledgerHelprFaultFeeCents(settledTransfer.metadata) : 0;
  const movedPlatformFeeCents = settledTransfer && Number.isFinite(ledgerFeeCents)
    ? ledgerFeeCents
    : platformFeeCents;

  // Re-assert the hard cap against what ACTUALLY moved. The check in section 4
  // ran on this run's arithmetic; if the ledger says a bigger transfer already
  // went out, the cap has to be judged on that number instead — otherwise a
  // resume could refund the poster on top of an over-sized prior payout.
  if (
    movedHelperCents !== helperCents &&
    movedHelperCents + refundCents + giftRestoreCents > escrowValueCents
  ) {
    console.error(
      `[execute-dispute-split] REFUSING resume of dispute ${disputeId}: settled transfer ${movedHelperCents}c + refund ${refundCents}c + gift ${giftRestoreCents}c exceeds escrow ${escrowValueCents}c.`,
    );
    await postSlackOpsAlert({
      kind: "payout_failed",
      severity: "critical",
      title: "Dispute split resume blocked — settled payout plus refund exceeds the capture",
      message:
        "A resumed split would have refunded the poster on top of an already-settled transfer that, combined, exceeds what the PaymentIntent captured. Nothing moved — reconcile by hand.",
      fields: {
        dispute_id: disputeId,
        job_id: job.id,
        settled_transfer_cents: movedHelperCents,
        refund_cents: refundCents,
        gift_restore_cents: giftRestoreCents,
        captured_cents: capturedCents,
        gift_applied_cents: giftAppliedCents,
        escrow_value_cents: escrowValueCents,
      },
    });
    return await refuse(
      {
        error: "the already-settled payout plus this refund exceeds the captured escrow — refused",
        settled_transfer_cents: movedHelperCents,
        refund_cents: refundCents,
      },
      409,
    );
  }

  // ── 6. Claim the execution BEFORE any Stripe call ────────────────────────
  // Pinned to the decided_at this run read (round-4 review): a decision that was
  // superseded and re-decided between the read and this claim is a different
  // decision, and this run's arithmetic belongs to the old one.
  let executionClaim = supabaseAdmin
    .from("disputes")
    .update({ execution_status: "executing", execution_started_at: new Date().toISOString() })
    .eq("id", disputeId)
    .eq("status", "decided");
  executionClaim = dispute.decided_at == null
    ? executionClaim.is("decided_at", null)
    : executionClaim.eq("decided_at", dispute.decided_at);
  const { data: claimed, error: claimErr } = await executionClaim
    .or(
      `execution_status.is.null,execution_status.in.(${CLAIMABLE_EXECUTION_STATES.join(",")})`,
    )
    // Q1764: an admin's Clear test-mode records may have committed since step
    // 1 read the row; a cleared decision is never split, only re-opened.
    .or(NOT_TEST_MODE_CLEARED)
    .select("id");
  if (claimErr) {
    console.error(`[execute-dispute-split] execution claim failed for dispute ${disputeId}:`, claimErr);
    return await refuse({ error: "could not claim this split for execution — retry" }, 500);
  }
  if (!claimed || claimed.length === 0) {
    // Q1911: the claim's NOT_TEST_MODE_CLEARED filter may be what refused it (a Clear test-mode records that committed
    // since step 1). Re-read the marker to pick the words; plain json, as at step 1, so the marker is never touched.
    const { data: after } = await supabaseAdmin.from("disputes").select("execution_error").eq("id", disputeId).maybeSingle();
    if (String(after?.execution_error ?? "").startsWith(TEST_MODE_CLEARED_MARKER)) {
      return json({ error: TEST_MODE_CLEARED_REFUSAL }, 409);
    }
    return await refuse(
      { error: "this split is no longer executable — it may have already settled" },
      409,
    );
  }

  // ── 6b. Claim the JOB's settlement, not just this dispute's execution ────
  //
  // Step 6 above is a real claim and it is enough for split-vs-split: exactly
  // one caller flips `execution_status` to 'executing'. What it cannot see is
  // `create-payment`'s admin path. Quick Release checks `jobs.status ===
  // 'disputed'`. Q344: this comment used to say rpc_decide_dispute leaves the
  // job disputed until this function flips it, so a Quick Release could run
  // beside this tick and pay the Helpr twice (its `dispute-release-<job>` key is
  // disjoint from this function's `dispute-split-*` keys, and the
  // `payout_transfers` read-then-write says nothing about the refund leg). That
  // premise is false: the decision moves the job to completed/cancelled at once,
  // so Quick Release's own gate refuses a decided job, and what this function
  // flips is the job's PAYMENT state. The shared claim below stays as the one
  // lock every settlement path takes, whatever the job status reads.
  //
  // `claim_dispute_settlement` is the one lock both functions share
  // (20260915034822). Action 'split' is neither 'release' nor 'refund', so
  // either admin action arriving now is refused with `held_by_split`, and this
  // function is refused if one of them got here first.
  const { data: settlementClaimRow, error: settlementClaimErr } = await supabaseAdmin.rpc(
    "claim_dispute_settlement",
    { _job_id: job.id, _action: "split", _admin_id: null },
  );
  // Fails CLOSED, with ONE exception: PGRST202 means the migration has not
  // deployed yet, and this function has always run without the lock. Refusing
  // there would strand every decided dispute until the migration lands, which
  // is a worse failure than the race it guards — and step 6's own claim still
  // covers split-vs-split in the meantime.
  const settlementClaimCode = (settlementClaimErr as { code?: string } | null)?.code;
  if (settlementClaimErr && settlementClaimCode !== "PGRST202") {
    console.error(`[execute-dispute-split] claim_dispute_settlement failed for job ${job.id}:`, settlementClaimErr);
    await markFailed(supabaseAdmin, disputeId, "could not take the job settlement lock");
    return json({ error: "could not take the settlement lock on this job — retry" }, 503);
  }
  const settlementVerdict = (settlementClaimRow as { verdict?: string } | null)?.verdict;
  const settlementClaim: { token: string | null } = {
    token: (settlementClaimRow as { token?: string } | null)?.token ?? null,
  };
  // `joined`: another run of THIS split holds the claim (two admins on "Retry
  // settlement", a double click). It used to be let through with no token and
  // moved money with no claim row of its own (lh-money-escrow round 3, M3). The
  // holder settles; the joiner moves nothing, writes nothing on the dispute the
  // holder owns, and pages nobody.
  if (settlementClaimErr == null && settlementVerdict === "joined") {
    // Step 6 above re-stamped 'executing' over whatever this dispute said. If
    // it said 'failed', put that back (round-5 review, LOW-3): the queue must
    // not show a run in progress that this caller never started, and the
    // failure reason is what the admin needs. Pinned to 'executing' so the
    // holder's own later write (executed / failed) always wins.
    if (dispute.execution_status === "failed") {
      const { error: restoreErr } = await supabaseAdmin
        .from("disputes")
        .update({ execution_status: "failed", execution_error: dispute.execution_error ?? null })
        .eq("id", disputeId)
        .eq("status", "decided")
        .eq("execution_status", "executing");
      if (restoreErr) console.error(`[execute-dispute-split] could not restore 'failed' on dispute ${disputeId}:`, restoreErr);
    }
    const retryAfter = (settlementClaimRow as { expires_at?: string } | null)?.expires_at ?? null;
    return json(
      {
        error: retryAfter
          ? `this split is already being executed — nothing more was done. Refresh to see the result; if it has not settled, retry after ${retryAfter}.`
          : "this split is already being executed — nothing more was done. Refresh to see the result; if it has not settled, retry in about ten minutes.",
        inProgress: true,
        retryAfter,
      },
      409,
    );
  }
  if (settlementClaimErr == null && settlementVerdict !== "claimed") {
    const verdictText = String(settlementVerdict ?? "");
    // Three different refusals, told apart, because each sends a person to do
    // something different (lh-money-escrow round 2: every one of them used to
    // say "an admin is settling the same job… retry once it finishes").
    //   held_by_*       a live settlement is moving this escrow — retry later.
    //   stuck_*         a DEAD holder may have moved money — reconcile first
    //                   (the claim function has paged ops with the clear step).
    //   not_disputed /  the job is not awaiting settlement, or its escrow is
    //   not_settleable  not held — nothing to retry until that is explained.
    const holder = verdictText.replace(/^held_by_|^stuck_/, "");
    const kind = verdictText.startsWith("held_by_") ? "held" : verdictText.startsWith("stuck_") ? "stuck" : "unsettleable";
    const holderLabel = holder === "sweep" ? "the 72h auto-resolve sweep" : holder === "split" ? "another split execution" : `an admin ${holder}`;
    const paymentStatus = (settlementClaimRow as { payment_status?: string } | null)?.payment_status ?? null;
    console.error(`[execute-dispute-split] refusing dispute ${disputeId}: job ${job.id} settlement claim answered ${verdictText}`);
    await markFailed(supabaseAdmin, disputeId, `job settlement claim refused: ${verdictText}`, {}, job.id, settlementClaim);
    await postSlackOpsAlert({
      kind: "money_at_risk",
      severity: kind === "held" ? "warning" : "critical",
      title: kind === "held"
        ? "Dispute split refused — the same job is being settled"
        : kind === "stuck"
          ? "Dispute split refused — an earlier settlement died part-way"
          : "Dispute split refused — the job is not awaiting settlement",
      message: kind === "held"
        ? `execute-dispute-split was asked to settle dispute ${disputeId} on job ${job.id}, but ${holderLabel} is already moving that escrow. Nothing was moved here; retry once that finishes.`
        : kind === "stuck"
          ? `execute-dispute-split was asked to settle dispute ${disputeId} on job ${job.id}, but ${holderLabel} took the settlement lock and never released it — it may have moved money. Nothing was moved here; reconcile against Stripe and clear the lock (see the stale-claim page) before retrying.`
          : `execute-dispute-split was asked to settle dispute ${disputeId} on job ${job.id}, but the claim answered ${verdictText}${paymentStatus ? ` (payment ${paymentStatus})` : ""}. Nothing was moved; find out what settled or froze this escrow before retrying.`,
      fields: { dispute_id: disputeId, job_id: job.id, verdict: verdictText },
    });
    return json(
      {
        error: kind === "held"
          ? `this job's escrow is being settled by ${holderLabel} — nothing was moved`
          : kind === "stuck"
            ? `an earlier settlement of this job died part-way and may have moved money — nothing was moved; reconcile first`
            : `this job is not awaiting settlement (${verdictText}) — nothing was moved`,
        heldBy: kind === "held" ? holder : null,
        verdict: verdictText,
      },
      409,
    );
  }

  // ── 6c. Money another path already moved — asked INSIDE the claim ────────
  //
  // lh-money-escrow round 3, H3. Everything above judged the legs by what THIS
  // split recorded. A job's escrow can also have been moved by a Quick
  // Release / Quick Refund whose flip failed, a cancellation refund, or a
  // refund with no ledger row at all — and the split then paid its own legs on
  // top. Read every leg any path moved, now that no other claimant can add
  // one, and refuse + page critical on any that is not this dispute's:
  //   • a live payout_transfers row without this dispute's metadata;
  //   • a payment_refunds row that is not this dispute's split refund;
  //   • Stripe `amount_refunded` above this split's own refunds (a refund that
  //     reached Stripe with no ledger row), attributed with refunds.list.
  // Fails CLOSED: an unreadable answer is a refusal, never "nothing moved".
  {
    // The DISPUTE first, under the claim (round-4 review): everything above was
    // decided from the row read at step 1. A supersede or re-decision that
    // committed since then means this run is executing a decision that no
    // longer stands. Nothing has moved yet, so refuse and hand the claim back;
    // markFailed is scoped to status 'decided' and leaves a changed row alone.
    const { data: nowDispute, error: nowDisputeErr } = await supabaseAdmin
      .from("disputes")
      .select("id, status, decided_at, payout_split, execution_status, execution_error")
      .eq("id", disputeId)
      .maybeSingle();
    if (nowDisputeErr || !nowDispute) {
      await markFailed(supabaseAdmin, disputeId, `could not re-read the dispute under the claim: ${nowDisputeErr?.message ?? "not found"}`, {}, job.id, settlementClaim);
      return json({ error: "could not re-read this dispute before moving money — nothing was moved, retry" }, 503);
    }
    const decisionChanged = nowDispute.status !== "decided" ||
      String(nowDispute.decided_at ?? "") !== String(dispute.decided_at ?? "") ||
      JSON.stringify(nowDispute.payout_split ?? null) !== JSON.stringify(dispute.payout_split ?? null) ||
      nowDispute.execution_status === "executed" ||
      // Q1764: test-mode records cleared since step 1 (markFailed keeps the marker).
      String(nowDispute.execution_error ?? "").startsWith(TEST_MODE_CLEARED_MARKER);
    if (decisionChanged) {
      console.error(`[execute-dispute-split] dispute ${disputeId} changed under the claim (status ${nowDispute.status}, execution ${nowDispute.execution_status}) — refusing`);
      await markFailed(supabaseAdmin, disputeId, "the decision changed while this split was starting", {}, job.id, settlementClaim);
      // Q1911: a clear that committed since step 1 is named as the clear, not as a re-decision.
      const cleared = `${nowDispute.execution_error ?? ""}`.startsWith(TEST_MODE_CLEARED_MARKER);
      return json(
        {
          error: cleared
            ? TEST_MODE_CLEARED_REFUSAL
            : "this decision changed while the split was starting (superseded, re-decided or already executed) — nothing was moved; refresh",
          decisionChanged: true,
        },
        409,
      );
    }

    const foreign: string[] = [];
    let ownRefundCents = 0;
    let checkFailed: string | null = null;

    const [{ data: liveTransfers, error: liveTransferErr }, { data: liveRefunds, error: liveRefundErr }] = await Promise.all([
      supabaseAdmin.from("payout_transfers").select("id, stripe_transfer_id, status, metadata").eq("job_id", job.id),
      supabaseAdmin.from("payment_refunds").select("id, stripe_refund_id, source, amount_cents, metadata").eq("job_id", job.id),
    ]);
    if (liveTransferErr || liveRefundErr) {
      checkFailed = `ledger read failed: ${(liveTransferErr ?? liveRefundErr)?.message}`;
    } else {
      for (const t of liveTransfers ?? []) {
        if (["pending", "paid", "reversed"].includes(t.status as string) && !isOwnRow(t)) {
          foreign.push(`payout transfer ${t.stripe_transfer_id ?? t.id} (${t.status}, ${(t.metadata as { source?: string } | null)?.source ?? "no source"})`);
        }
      }
      for (const r of liveRefunds ?? []) {
        if (r.source === "dispute_split" && isOwnRow(r)) ownRefundCents += Math.max(0, Number(r.amount_cents ?? 0));
        else foreign.push(`refund ${r.stripe_refund_id ?? r.id} (${r.source ?? "no source"})`);
      }
    }

    if (!checkFailed && paymentIntentId) {
      try {
        const fresh = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] });
        let charge = (fresh as { latest_charge?: unknown }).latest_charge as
          | { id?: string; amount_refunded?: number }
          | string
          | null
          | undefined;
        if (typeof charge === "string") charge = await stripe.charges.retrieve(charge);
        const refundedAtStripe = Number((charge as { amount_refunded?: number } | null | undefined)?.amount_refunded ?? 0);
        if (refundedAtStripe > ownRefundCents) {
          // Stripe holds more refunded money than this split's ledger rows.
          // Attribute it: this split's own refunds carry metadata.dispute_id
          // (one may be missing from the ledger, which the resume heals).
          const refunds = await stripe.refunds.list({ payment_intent: paymentIntentId, limit: 100 });
          let ownAtStripe = 0;
          for (const r of (refunds?.data ?? []) as Array<{ id: string; amount?: number; status?: string; metadata?: { dispute_id?: string } }>) {
            if (r.status === "failed" || r.status === "canceled") continue;
            if (r.metadata?.dispute_id === disputeId) ownAtStripe += Number(r.amount ?? 0);
            else foreign.push(`Stripe refund ${r.id} (no ledger row for this dispute)`);
          }
          if (refundedAtStripe > ownAtStripe && !foreign.some((f) => f.startsWith("Stripe refund") || f.startsWith("refund "))) {
            foreign.push(`Stripe shows ${refundedAtStripe}¢ refunded on the charge, ${ownAtStripe}¢ of it this split's`);
          }
        }
      } catch (e) {
        checkFailed = `Stripe refund check failed: ${(e as Error).message}`;
      }
    }

    // Transfers at Stripe in the job's group (every payout path tags
    // `job_<id>`) that are not this dispute's and that no ledger row records:
    // a Quick Release or payout whose ledger write failed. A ledger-recorded
    // one was already judged above. This split's own unrecorded transfer
    // (metadata.dispute_id) is the resume recovery's to adopt, not foreign.
    if (!checkFailed) {
      try {
        const ledgerIds = new Set((liveTransfers ?? []).map((t) => t.stripe_transfer_id));
        const grouped = await stripe.transfers.list({ transfer_group: `job_${job.id}`, limit: 100 });
        for (const t of (grouped?.data ?? []) as Array<{ id: string; amount?: number; amount_reversed?: number; metadata?: { dispute_id?: string } }>) {
          if (Number(t.amount ?? 0) - Number(t.amount_reversed ?? 0) <= 0) continue;
          if (t.metadata?.dispute_id === disputeId || ledgerIds.has(t.id)) continue;
          foreign.push(`Stripe transfer ${t.id} (no ledger row, not this dispute's)`);
        }
      } catch (e) {
        checkFailed = `Stripe transfer check failed: ${(e as Error).message}`;
      }
    }

    if (checkFailed) {
      console.error(`[execute-dispute-split] foreign-money check failed for dispute ${disputeId} (job ${job.id}): ${checkFailed}`);
      await markFailed(supabaseAdmin, disputeId, `could not verify what other paths moved: ${checkFailed}`, {}, job.id, settlementClaim);
      return json({ error: "could not verify whether another path already moved this escrow — nothing was moved, retry" }, 503);
    }
    if (foreign.length > 0) {
      console.error(`[execute-dispute-split] REFUSING dispute ${disputeId}: money already moved by another path on job ${job.id}: ${foreign.join("; ")}`);
      await postSlackOpsAlert({
        kind: "money_at_risk",
        severity: "critical",
        title: "Dispute split refused — money already moved by another path",
        message:
          `execute-dispute-split was asked to settle dispute ${disputeId} on job ${job.id}, but part of this escrow was already moved outside this split: ${foreign.join("; ")}. ` +
          "Nothing was moved by the split. Do not Retry settlement until the ledger matches Stripe; reconcile by hand (supersede the decision only if nothing moved).",
        fields: { dispute_id: disputeId, job_id: job.id, foreign: foreign.join("; ").slice(0, 500) },
      });
      await markFailed(supabaseAdmin, disputeId, `money already moved by another path: ${foreign.join("; ")}`, {}, job.id, settlementClaim);
      return json(
        {
          error: "part of this escrow was already moved outside this split — nothing was moved; reconcile before retrying",
          foreignMoney: foreign,
        },
        409,
      );
    }
  }

  // Stamp the settlement claim at each money step (round 3, M2), immediately
  // before the Stripe call. A claim only STICKS on its holder's death once
  // stamped; every refusal above left it unstamped, so a failed release there
  // expires instead of paging critical. No stamp, no money: false means the
  // claim is gone. The one tokenless case is the migration-lag window
  // (PGRST202) this function has always run through without the lock.
  const stampMoneyStep = async (): Promise<boolean> => {
    if (!settlementClaim.token) return settlementClaimCode === "PGRST202";
    const { data: stamped, error: stampErr } = await supabaseAdmin.rpc("stamp_dispute_settlement_claim", {
      _job_id: job.id,
      _token: settlementClaim.token,
    });
    if (stampErr) console.error(`[execute-dispute-split] stamp_dispute_settlement_claim failed for job ${job.id}:`, stampErr);
    return !stampErr && stamped === true;
  };
  const lostClaim = async (leg: string, settled: Parameters<typeof markFailed>[3] = {}) => {
    await markFailed(supabaseAdmin, disputeId, `settlement lock lost before the ${leg} — nothing moved on this leg`, settled, job.id, settlementClaim);
    return json({ error: `the settlement lock on this job was lost before the ${leg} — nothing was moved on it; retry` }, 409);
  };

  // ── 7. Leg one: transfer the helper's share ──────────────────────────────
  let transferId: string | null = settledTransfer?.stripe_transfer_id ?? null;
  if (helperCents > 0 && !settledTransfer) {
    const { data: helper, error: helperErr } = await supabaseAdmin
      .from("profiles")
      .select("stripe_account_id, full_name")
      .eq("user_id", job.helper_id)
      .maybeSingle();
    if (helperErr) {
      // A transient read must not masquerade as "helper never onboarded".
      console.error(`[execute-dispute-split] helper profile read failed for ${job.helper_id}:`, helperErr);
      await markFailed(supabaseAdmin, disputeId, "helper profile read failed", {}, job.id, settlementClaim);
      return json({ error: "Helpr profile read failed — retry" }, 500);
    }
    if (!helper?.stripe_account_id) {
      await markFailed(supabaseAdmin, disputeId, "helper has not completed Stripe Connect onboarding", {}, job.id, settlementClaim);
      return json(
        { error: "the Helpr has not finished setting up their payout account — nothing was moved" },
        409,
      );
    }

    // Payout hold (Q764). Refused before the settlement claim is stamped and
    // before any Stripe call, and before the refund leg: the whole split waits
    // and "Retry settlement" runs it once an admin releases the hold. Fails
    // closed on an unreadable hold.
    const hold = await checkPayoutHold(supabaseAdmin, job.helper_id);
    if (hold.kind === "error") {
      console.error(`[execute-dispute-split] payout hold check failed for ${job.helper_id}: ${hold.message}`);
      await markFailed(supabaseAdmin, disputeId, "payout hold check failed", {}, job.id, settlementClaim);
      return json({ error: "could not verify the Helpr's payout hold — nothing was moved, retry" }, 500);
    }
    if (hold.kind === "held") {
      await markFailed(supabaseAdmin, disputeId, PAYOUT_HOLD_SPLIT_ERROR, {}, job.id, settlementClaim);
      return json(
        { error: "the Helpr's payouts are on hold — release the hold in the Payout Queue, then retry the settlement. Nothing was moved.", code: PAYOUT_HELD_CODE },
        409,
      );
    }

    // Q1491: a JOB payout hold (an underfunded gift-card job). The split
    // transfers before its ledger row, so the claim trigger cannot stop it.
    // No payout without a verified ID: the whole split waits (owner 2026-10-30), read by
    // auto-resolve-disputes as a split a hold keeps on purpose; nothing has moved.
    const idHold = await checkIdentityHold(supabaseAdmin, job.helper_id);
    if (idHold.kind === "error") {
      await markFailed(supabaseAdmin, disputeId, "ID check read failed", {}, job.id, settlementClaim);
      return json({ error: "could not read the Helpr's ID check — nothing was moved, retry" }, 500);
    }
    if (idHold.kind === "waits") {
      await markFailed(supabaseAdmin, disputeId, PAYOUT_HOLD_SPLIT_ERROR, {}, job.id, settlementClaim);
      return json({ error: "the Helpr has not verified their ID yet, so this settlement waits. Nothing was moved.", code: PAYOUT_HELD_CODE }, 409);
    }
    const jobHold = await checkJobPayoutHold(supabaseAdmin, job.id);
    if (jobHold.kind === "error") {
      console.error(`[execute-dispute-split] job payout hold check failed for ${job.id}: ${jobHold.message}`);
      await markFailed(supabaseAdmin, disputeId, "job payout hold check failed", {}, job.id, settlementClaim);
      return json({ error: "could not verify this job's payout hold — nothing was moved, retry" }, 500);
    }
    if (jobHold.kind === "held") {
      // Its own error text: the Helpr has no hold in the Payout Queue, and
      // auto-resolve-disputes sets a job-held split aside by this prefix.
      await markFailed(supabaseAdmin, disputeId, PAYOUT_JOB_HOLD_SPLIT_ERROR, {}, job.id, settlementClaim);
      return json(
        { error: "this job's payout is on hold until it is reconciled (job_payout_holds) — release it, then retry the settlement. Nothing was moved.", code: PAYOUT_HELD_CODE },
        409,
      );
    }

    // Lead 2026-10-23 (Stripe rejected the platform and its connected
    // accounts): the ONE live gate every sender runs (_shared/livePayoutHold.ts).
    // Before it, this read payouts/charges only, so a REJECTED account whose
    // flags still read true was paid. Every hold is 409, nothing moved, the
    // dispute marked with what to fix (Q1251's unusable wording kept); ops
    // hear once a day per Helpr.
    const live = await holdUnlessPayable({
      stripe,
      supabaseAdmin,
      helperId: job.helper_id,
      accountId: helper.stripe_account_id,
      fn: "execute-dispute-split",
      what: "the dispute split's Helpr leg",
      then: "Nothing moved; the dispute is marked failed and can be retried.",
      fields: { job_id: job.id, dispute_id: disputeId },
    });
    if (live.held) {
      if (live.kind === "unusable") {
        await markFailed(supabaseAdmin, disputeId, `${CONNECT_HOLD_SPLIT_ERROR} (helper Connect account cannot be used; must be set up again)`, {}, job.id, settlementClaim);
        return json(
          { error: "the Helpr's payout account can't be used and must be set up again — nothing was moved", code: "connect_account_unusable" },
          409,
        );
      }
      if (live.kind === "cannot_verify") {
        await markFailed(supabaseAdmin, disputeId, "could not verify the Helpr's Connect account", {}, job.id, settlementClaim);
        return json({ error: "could not verify the Helpr's payout account — retry" }, 502);
      }
      const code = live.kind === "platform_rejected" ? STRIPE_PLATFORM_REJECTED_CODE
        : live.kind === "rejected" ? CONNECT_REJECTED_CODE : CONNECT_NOT_PAYABLE_CODE;
      await markFailed(
        supabaseAdmin,
        disputeId,
        `${CONNECT_HOLD_SPLIT_ERROR} (${live.kind === "platform_rejected" ? "Stripe refused the platform's account"
          : live.kind === "rejected" ? "helper Connect account was rejected by Stripe"
          : "helper Connect account is not fully active"})`,
        {},
        job.id,
        settlementClaim,
      );
      return json(
        {
          error: live.kind === "platform_rejected"
            ? "Stripe could not confirm the Helpr's payout account right now — nothing was moved"
            : live.kind === "rejected"
              ? "Stripe rejected the Helpr's payout account — nothing was moved"
              : "the Helpr's payout account is not fully active — nothing was moved",
          code,
          reason: live.reason,
        },
        409,
      );
    }

    // Q2082 (b), owner 2026-10-18 ("J4"): a card fee this Helpr owes from a
    // Helpr-at-fault refund comes out of this leg (what keeps it at $1 or
    // more; the rest waits for the next payout), once per job under the
    // payout_ref release-payout and process-scheduled-payouts use
    // (_shared/helprFaultFee.ts). Fails closed, before the claim is stamped.
    const unroundedHelperCents = Math.max(0, Math.round(helperPayoutDollars * 100));
    const helprFaultTake = await takeHelprFaultFee(supabaseAdmin, job.helper_id, job.id, helprFaultFeeCapCents(unroundedHelperCents));
    if (helprFaultTake.error !== undefined) {
      console.error(`[execute-dispute-split] Helpr-fault card fee read failed for job ${job.id}: ${helprFaultTake.error}`);
      await markFailed(supabaseAdmin, disputeId, "Helpr-fault card fee read failed", {}, job.id, settlementClaim);
      return json({ error: "could not read the Helpr's card-fee debt — nothing was moved, retry" }, 500);
    }
    const helprFaultFeeCents = helprFaultTake.cents;
    // Q2165 (owner 2026-10-19): the leg less the exact debt, so
    // what is withheld is exactly what is booked (no debt: helperCents).
    const helperTransferCents = roundPayoutDownCents(unroundedHelperCents) - helprFaultFeeCents;
    movedHelperCents = helperTransferCents;
    movedHelprFaultFeeCents = helprFaultFeeCents;
    // The exits below that move NO money give the withheld fee back.
    const restoreHelprFault = async () => {
      if (helprFaultFeeCents > 0) await restoreHelprFaultFee(supabaseAdmin, job.helper_id, job.id, "execute-dispute-split");
    };

    if (!(await stampMoneyStep())) {
      await restoreHelprFault();
      return await lostClaim("transfer");
    }

    const transferParams: Stripe.TransferCreateParams = {
      amount: helperTransferCents,
      currency: "usd",
      destination: helper.stripe_account_id,
      // Ties the transfer to the exact charge that funded it, so Stripe
      // enforces the "never over-draw the escrow" cap server-side even if
      // the assertion above is ever bypassed. Null on any gift-funded job
      // (pure OR mixed) — see `transferSourceChargeId` above; there the
      // `escrowValueCents` cap is the guard.
      ...(transferSourceChargeId ? { source_transaction: transferSourceChargeId } : {}),
      transfer_group: `job_${job.id}`,
      description: `Helpr dispute split for job ${job.id} — ${job.title}`,
      metadata: {
        job_id: job.id,
        dispute_id: disputeId,
        helper_id: job.helper_id ?? "",
        customer_id: job.customer_id ?? "",
        helper_share: String(helperShare),
        initiated_by: agreementCaller ? "system" : "admin",
        // As release-payout does: what this transfer withheld for a Helpr-fault card fee.
        helpr_fault_fee_cents: String(helprFaultFeeCents),
      },
    };
    // Deterministic in the dispute id, salted by prior FAILED attempts:
    // Stripe replays the original response (failure included) for a
    // reused key inside its ~24h window, so a genuine retry after a
    // failed transfer needs a fresh key to be a new attempt.
    //
    // WINDOW CAVEAT: past ~24h the key stops protecting anything, so this
    // is the WEAKER of the two transfer guards. The load-bearing one is
    // the fail-closed `payout_transfers` read above, which is permanent
    // and is why a lost ledger write is escalated as CRITICAL rather than
    // left for a retry to sort out.
    const transferKey = failedTransferCount > 0
      ? `dispute-split-tr-${disputeId}-r${failedTransferCount}`
      : `dispute-split-tr-${disputeId}`;

    let transfer: Stripe.Transfer;
    try {
      let key = transferKey;
      for (;;) {
        try {
          transfer = await stripe.transfers.create(transferParams, { idempotencyKey: key });
          break;
        } catch (refused) {
          // FTU-0805: this split was tried before under the same key with another
          // amount (it was in whole dollars, or the card fee withheld differed).
          // That earlier try may have paid, so ask Stripe: only when the job has
          // no transfer of this dispute is it sent, once, under a key that names
          // the amount. Anything unsure is refused below as before, claim kept.
          if (key !== transferKey || !isKeyUsedForAnotherRequest(refused)) throw refused;
          // A list that cannot be read is unsure too, never "nothing was paid".
          const earlier = await stripe.transfers.list({ transfer_group: `job_${job.id}`, limit: 100 }).catch(() => null);
          if (!earlier || earlier.has_more || earlier.data.some(carriesThisSplit)) throw refused;
          key = `${transferKey}-a${helperTransferCents}`;
        }
      }
    } catch (e) {
      const err = e as Error & { type?: string; code?: string; statusCode?: number };
      console.error("[execute-dispute-split] stripe.transfers.create failed:", {
        dispute_id: disputeId,
        job_id: job.id,
        message: err.message,
        stripe_type: err.type,
        stripe_code: err.code,
        stripe_status: err.statusCode,
      });
      // Hand the settlement claim back ONLY on a definite refusal (round-5
      // review, MEDIUM-1). A timeout, dropped connection, Stripe 5xx or
      // idempotency conflict may have created the transfer with no ledger row
      // and no stamped leg id; releasing then let rpc_supersede_dispute_decision
      // read "nothing moved". Kept, the stamped claim sticks for Quick Release /
      // Quick Refund / the sweep and pages; a split retry takes it over and
      // recovers its own transfer by metadata.
      // A definite refusal sent nothing: the withheld card fee goes back.
      if (isDefiniteStripeRefusal(err)) await restoreHelprFault();
      await markFailed(
        supabaseAdmin, disputeId, `transfer failed: ${err.message}`, {}, job.id,
        isDefiniteStripeRefusal(err) ? settlementClaim : null,
      );
      return json({ error: `Stripe transfer failed: ${err.message}` }, 502);
    }

    transferId = transfer.id;

    // Insert as "paid": marketplace transfers settle synchronously, and the
    // transfer.created webhook fires within milliseconds — if it lands before
    // this insert it finds no row, its UPDATE no-ops, and nothing ever re-fires
    // to fix a row left at "pending". Writing the terminal value up front makes
    // that webhook a harmless re-confirmation (its own guard allows paid→paid).
    const { error: ledgerErr } = await supabaseAdmin.from("payout_transfers").insert({
      job_id: job.id,
      helper_id: job.helper_id,
      stripe_transfer_id: transfer.id,
      stripe_account_id: helper.stripe_account_id,
      amount_cents: helperTransferCents,
      platform_fee_cents: platformFeeCents,
      status: "paid",
      paid_at: new Date().toISOString(),
      initiated_by: agreementCaller ? "system" : "admin",
      initiated_by_user_id: adminUserId,
      metadata: {
        source: "execute_dispute_split",
        dispute_id: disputeId,
        helper_share: helperShare,
        // Q1520: the cents rounded off (no onboarding fee on this path), and
        // Q2082 (b) the Helpr-fault card fee kept back (the export adds it back).
        ...payoutWithheldMetadata(unroundedHelperCents, 0, helperTransferCents, helprFaultFeeCents),
        transfer_group: transfer.transfer_group ?? null,
      },
    });
    if (ledgerErr) {
      console.error(
        `CRITICAL: [execute-dispute-split] transfer ${transfer.id} sent for job ${job.id} but the payout_transfers write failed:`,
        ledgerErr,
      );
      await postSlackOpsAlert({
        kind: "payout_failed",
        severity: "critical",
        title: "Dispute split transferred but the payout ledger write failed",
        message:
          "A dispute-split transfer left Stripe and its payout_transfers row was NOT written. The retry cannot see it, so re-running could double-pay. Reconcile by hand before retrying.",
        fields: { dispute_id: disputeId, job_id: job.id, transfer_id: transfer.id, amount_cents: helperTransferCents, db_error: ledgerErr.message },
      });
      await markFailed(supabaseAdmin, disputeId, `transfer ${transfer.id} sent but ledger write failed`, { transferId: transfer.id }, job.id, settlementClaim);
      return json(
        {
          error: "transfer sent but the ledger write failed — manual reconciliation needed before retrying",
          stripe_transfer_id: transfer.id,
        },
        500,
      );
    }
  }

  // ── 8. Leg two: refund the poster's share ────────────────────────────────
  let refundId: string | null = (settledRefund?.stripe_refund_id as string) ?? null;
  if (refundCents > 0 && !settledRefund) {
    if (!(await stampMoneyStep())) return await lostClaim("refund", { transferId, helperCents: movedHelperCents });

    let refund: Stripe.Refund;
    try {
      refund = await stripe.refunds.create(
        {
          payment_intent: paymentIntentId,
          amount: refundCents,
          // Stamped so this refund stays identifiable as THIS dispute's for as
          // long as it exists — that is what the `refunds.list` cross-check
          // above matches on when the ledger row is missing.
          metadata: { dispute_id: disputeId, job_id: job.id, poster_share: String(posterShare) },
        },
        {
          // Same ~24h window caveat as the transfer key: it makes a fast
          // double-click a no-op, and nothing more. The durable guards are the
          // fail-closed `payment_refunds` read and, past the window, the
          // metadata cross-check against Stripe's own refund list.
          idempotencyKey: `dispute-split-rf-${disputeId}`,
        },
      );
    } catch (e) {
      const err = e as Error;
      console.error(
        `[execute-dispute-split] stripe.refunds.create failed for dispute ${disputeId} (job ${job.id}):`,
        err.message,
      );
      // The transfer leg (if any) already succeeded and is recorded, so a retry
      // resumes here rather than re-paying the helper.
      // Same rule as the transfer leg: only a definite refusal frees the claim.
      await markFailed(
        supabaseAdmin, disputeId, `refund failed: ${err.message}`, { transferId, helperCents: movedHelperCents }, job.id,
        isDefiniteStripeRefusal(err) ? settlementClaim : null,
      );
      // Q1729: the Helpr's share already left the platform, so this dispute is
      // half-settled until someone retries the refund. The 502 reaches only the
      // admin who pressed the button; ops is paged so it cannot sit unnoticed.
      if (transferId) await pageRefundLegFailed(disputeId, job.id, transferId, refundCents, `refund failed: ${err.message}`);
      return json(
        {
          error: `the Helpr's share was settled but the poster refund failed: ${err.message}. Retry to finish the refund.`,
          stripe_transfer_id: transferId,
        },
        502,
      );
    }

    // Q1355 (3): inside the key's ~24h window Stripe REPLAYS the original
    // refund object, including one that has since failed. A failed or
    // canceled refund returned nothing to the poster: never booked as done.
    if (refund.status === "failed" || refund.status === "canceled") {
      console.error(`[execute-dispute-split] refund ${refund.id} for dispute ${disputeId} came back '${refund.status}' (${refund.failure_reason ?? "no reason"}); not booked`);
      await markFailed(
        supabaseAdmin, disputeId, `refund ${refund.id} is ${refund.status} at Stripe`, { transferId, helperCents: movedHelperCents }, job.id, settlementClaim,
      );
      if (transferId) await pageRefundLegFailed(disputeId, job.id, transferId, refundCents, `refund ${refund.id} is ${refund.status} at Stripe`);
      return json(
        {
          error: `the poster refund ${refund.id} is '${refund.status}' at Stripe, so the poster was NOT repaid. EITHER retry this settlement after 24 hours (Stripe replays the failed refund until then) OR refund them by hand in Stripe, never both: a hand refund carries no dispute id, so a later retry cannot see it.`,
          stripe_transfer_id: transferId,
        },
        502,
      );
    }

    refundId = refund.id;

    // Ledger, upserted on the Stripe refund id so a replayed refund (same
    // idempotency key → same id) updates one row rather than duplicating it.
    // Best-effort, exactly like every other refund path: the money is already
    // back with the poster, so this must not turn a successful refund into a
    // 500 — but a dropped row IS a real Stripe↔ledger divergence, so it goes to
    // ops rather than a Deno log nobody reads.
    const { error: refundLedgerErr } = await supabaseAdmin.from("payment_refunds").upsert(
      {
        job_id: job.id,
        customer_id: job.customer_id,
        stripe_refund_id: refund.id,
        stripe_payment_intent_id: paymentIntentId,
        amount_cents: Math.round(Number(refund.amount ?? refundCents)),
        currency: refund.currency ?? "usd",
        is_partial: true,
        reason: "dispute split — poster's share (minus non-refundable Stripe processing fee)",
        source: "dispute_split",
        initiated_by_user_id: adminUserId,
        metadata: { dispute_id: disputeId, poster_share: posterShare },
      },
      { onConflict: "stripe_refund_id", ignoreDuplicates: true },
    );
    if (refundLedgerErr) {
      console.error(
        `[execute-dispute-split] refund ledger write failed for refund ${refund.id} (job ${job.id}); refund succeeded, reconcile manually:`,
        refundLedgerErr,
      );
      await postSlackOpsAlert({
        kind: "money_at_risk",
        severity: "warning",
        title: "Dispute split refund ledger write failed",
        message: "A dispute-split refund succeeded but its payment_refunds row was not written. Reconcile manually.",
        fields: { dispute_id: disputeId, job_id: job.id, refund_id: refund.id, amount_cents: refundCents, db_error: refundLedgerErr.message },
      });
    }
  }

  // ── 8b. Leg three: give the poster back their share of the GIFT ──────────
  //
  // A gift card is money the poster never charged to a card, so
  // there is nothing for `stripe.refunds.create` to reverse. Their share comes
  // back as a replacement gift instead: same recipient, same donor, same card
  // art, `parent_credit_id` pointing at the gift that was spent and
  // `restored_from_job_id` at this job.
  //
  // IDEMPOTENCY lives in the database, not in a Stripe key. A partial unique
  // index on `restored_from_job_id` allows exactly one restoration per job
  // forever, so a re-run — an admin double-click, or a resume after the
  // refund leg failed — returns 'already_restored' and mints nothing. That is
  // strictly stronger than the ~24h window the two Stripe legs rely on.
  //
  // No `payment_refunds` row: that ledger's `stripe_refund_id` is UNIQUE NOT
  // NULL, and inventing a fake id to satisfy it would poison the one column
  // every reconciliation job joins on. The replacement credit, with its two
  // back-references, IS the ledger entry for this leg.
  let restoredCreditId: string | null = null;
  let restoredGiftCents = 0;
  if (giftRestoreCents > 0) {
    if (!(await stampMoneyStep())) {
      return await lostClaim("gift restore", { transferId, refundId, helperCents: movedHelperCents, refundCents });
    }
    const { data: restoreData, error: restoreErr } = await supabaseAdmin.rpc(
      "restore_gift_card_for_job",
      { p_job_id: job.id, p_share_bps: giftShareBps, p_dry_run: false },
    );
    const restored = (restoreData ?? null) as
      | { outcome?: string; credit_id?: string; recipient_id?: string; restore_cents?: number }
      | null;
    const restoreOutcome = restoreErr ? null : restored?.outcome;
    if (restoreOutcome !== "restored" && restoreOutcome !== "already_restored") {
      // A null `error` is not proof the gift came back. Both Stripe legs may
      // already have settled, so this is a half-finished split, not a clean
      // refusal — park it as resumable and page ops.
      const why = restoreErr
        ? `${restoreErr.message}${(restoreErr as { code?: string }).code ? ` (${(restoreErr as { code?: string }).code})` : ""}`
        : `unrecognised outcome ${JSON.stringify(restored)}`;
      console.error(
        `CRITICAL: [execute-dispute-split] dispute ${disputeId} settled its Stripe legs but the gift restore failed for job ${job.id}: ${why}`,
      );
      await postSlackOpsAlert({
        kind: "custom",
        severity: "critical",
        title: "Dispute split could not return the poster's gift card",
        message:
          "A dispute split moved its Stripe legs but could not mint the poster's replacement gift, so they are short by that amount. The split is left resumable — retry once the cause is cleared.",
        fields: {
          dispute_id: disputeId,
          job_id: job.id,
          gift_restore_cents: giftRestoreCents,
          transfer_id: transferId ?? "—",
          refund_id: refundId ?? "—",
          reason: why.slice(0, 200),
        },
      });
      await markFailed(supabaseAdmin, disputeId, `gift restore failed: ${why}`, {
        transferId,
        refundId,
        helperCents: movedHelperCents,
        refundCents,
      }, job.id, settlementClaim);
      return json(
        {
          error:
            "the Stripe legs settled but the poster's gift card could not be returned — retry to finish the split",
          stripe_transfer_id: transferId,
          stripe_refund_id: refundId,
        },
        500,
      );
    }
    restoredCreditId = restored?.credit_id ?? null;
    restoredGiftCents = Number(restored?.restore_cents ?? 0) || 0;
  }

  // What the poster actually gets back, in both currencies of this settlement.
  const posterReturnedCents = refundCents + restoredGiftCents;

  // ── 9. Settle: the job's payment state, then the dispute's ───────────────
  // 'released' whenever the helper was paid anything (money left escrow toward
  // the helper); 'refunded' only when the poster took the whole award. Both are
  // terminal, which is what keeps release-payout / process-scheduled-payouts
  // from ever picking this job up again. The `.in()` precondition mirrors the
  // webhook guards (R8/R9): a job an operator has since refunded or charged
  // back must never be walked forward by this write. 'released'/'refunded' stay
  // in the allowed set so a resumed run is a clean no-op rather than a failure.
  const finalPaymentStatus = movedHelperCents > 0 ? "released" : "refunded";
  const jobPatch: Record<string, unknown> = {
    payment_status: finalPaymentStatus,
    // The commission that was actually kept — the ledger's on a resume.
    platform_fee_amount: movedPlatformFeeCents / 100,
  };
  // Only freeze the rate when THIS run resolved it against a transfer it made.
  // On a resume the earlier attempt already froze the rate its transfer was
  // computed at; re-resolving the helper's LIVE tier here would overwrite that
  // with a percentage no money ever moved at.
  if (!settledTransfer) jobPatch.helper_fee_percent = helperFeePercent;

  const { data: settledJob, error: jobUpdateErr } = await supabaseAdmin
    .from("jobs")
    .update(jobPatch)
    .eq("id", job.id)
    .in("payment_status", [...EXECUTABLE_PAYMENT_STATES, ...RESUME_PAYMENT_STATES])
    .select("id");
  if (jobUpdateErr || !settledJob || settledJob.length === 0) {
    // The money is already out. A job stuck in escrow/payout_pending after a
    // real transfer is a live double-pay risk, so this is never swallowed.
    console.error(
      `CRITICAL: [execute-dispute-split] money moved for dispute ${disputeId} (transfer=${transferId}, refund=${refundId}) but jobs.update failed:`,
      jobUpdateErr,
    );
    await postSlackOpsAlert({
      kind: "payout_failed",
      severity: "critical",
      title: "Dispute split settled but the job state did not flip",
      message:
        "A dispute split moved money but jobs.payment_status was not advanced. The job may still look payable to the payout paths — reconcile immediately.",
      fields: {
        dispute_id: disputeId,
        job_id: job.id,
        transfer_id: transferId ?? "—",
        refund_id: refundId ?? "—",
        db_error: jobUpdateErr?.message ?? "zero rows matched the state precondition",
      },
    });
    await markFailed(supabaseAdmin, disputeId, "money moved but the job state did not flip", { transferId, refundId, helperCents: movedHelperCents, refundCents }, job.id, settlementClaim);
    return json(
      {
        error: "the split moved money but the job status update failed — manual reconciliation needed",
        stripe_transfer_id: transferId,
        stripe_refund_id: refundId,
      },
      500,
    );
  }

  const { error: disputeUpdateErr } = await supabaseAdmin
    .from("disputes")
    .update({
      execution_status: "executed",
      executed_at: new Date().toISOString(),
      execution_transfer_id: transferId,
      execution_refund_id: refundId,
      execution_helper_cents: movedHelperCents,
      // What the poster got back, counting a restored gift card.
      // On an ordinary Stripe job `restoredGiftCents` is 0 and this is the
      // refund figure exactly, as before — but on a gift-funded job recording
      // only the Stripe leg would tell the admin queue the poster received
      // nothing when they received their whole share.
      execution_refund_cents: posterReturnedCents,
      execution_error: null,
    })
    .eq("id", disputeId);

  // Settled. The job is terminal now so nothing could take the claim anyway,
  // but a lock table that keeps rows for finished work is how a lock table
  // turns into a mystery.
  await releaseClaim(supabaseAdmin, job.id, settlementClaim);

  if (disputeUpdateErr) {
    // The job is already terminal, so no double-pay is possible — but the
    // dispute is left claimable, and a retry would find both ledger legs
    // settled and skip straight back here. Log loudly; do not fail the request.
    console.error(
      `[execute-dispute-split] dispute ${disputeId} settled but its execution record was not written:`,
      disputeUpdateErr,
    );
  }

  // Q76: the decision itself is audited by rpc_decide_dispute; THIS row is
  // the money moving on it, by this admin. Non-fatal (the split is settled and
  // the job terminal), never silent — writeAdminAudit alerts on a lost row.
  await writeAdminAudit(supabaseAdmin, {
    adminId: adminUserId,
    // Board 141: the agreement door's own action name, with the two parties
    // whose recorded agreement it acted on.
    action: agreement ? "execute_refund_agreement" : "execute_dispute_split",
    targetType: "dispute",
    targetId: disputeId,
    details: {
      ...(agreement
        ? { refund_request_id: agreement.requestId, agreed_poster_id: agreement.posterId, agreed_helper_id: agreement.helperId, agreed_amount_cents: agreement.amountCents }
        : {}),
      job_id: job.id,
      helper_share: helperShare,
      poster_share: posterShare,
      helper_cents: movedHelperCents,
      refund_cents: refundCents,
      gift_restored_cents: restoredGiftCents,
      stripe_transfer_id: transferId,
      stripe_refund_id: refundId,
      resumed: isResume,
      reason: dispute.decision_text ?? null,
    },
    source: "execute-dispute-split",
  }, postSlackOpsAlert);

  // ── 10. Tell both sides what actually moved ──────────────────────────────
  // Amounts come from `moved*`, so a resume quotes the settled transfer rather
  // than this run's recomputation. Both inserts are non-blocking — the money is
  // out and the state is terminal — but the error is logged, never dropped: a
  // party who is never told is a support ticket, and the log is the only trace.
  const helperDollars = movedHelperCents / 100;
  const refundDollars = refundCents / 100;
  if (job.helper_id && movedHelperCents > 0) {
    const helperAmount = movedHelperCents % 100 !== 0 ? formatExactDollars(helperDollars) : formatPayoutDollars(helperDollars);
    // Q2167: a Helpr-fault card fee that came off this share is named.
    const faultClause = helprFaultFeeDeductedClause(movedHelprFaultFeeCents);
    const faultNote = faultClause ? ` (${faultClause})` : "";
    const { error: helperNoteErr } = await supabaseAdmin.from("notifications").insert({
      user_id: job.helper_id,
      job_id: job.id,
      // Board 141: an agreement is told as what it was, not a "dispute". It is
      // the Helpr's pay notice; the poster's refund notice is the one below.
      title: agreement ? "Settled as agreed: your share was sent" : "Dispute settled: your share was sent",
      // JOBS2-33 (Jobs audit 10-30): the dollars, never "a 50% share": the share is of the award, and the Helpr's
      // commission comes off it, so a percent never matched the money that arrives.
      message: agreement
        ? `What you agreed on "${job.title}" is settled. $${helperAmount} is on its way to your bank${faultNote}.`
        : `The dispute on "${job.title}" is settled. Your share, $${helperAmount}, is on its way to your bank${faultNote}.${READ_OUR_DECISION}`,
      type: "payment",
      // FTU-1663: a decision opens the case and its reason. An agreement has no decision of ours to read, so it
      // opens the earnings screen (`/earnings` and `/analytics` both redirect there).
      link: agreement ? "/profile?tab=earnings" : disputeDecisionLink(job.id),
    });
    if (helperNoteErr) {
      console.error(
        `[execute-dispute-split] helper notification insert failed for dispute ${disputeId}:`,
        helperNoteErr,
      );
    }
  } else if (job.helper_id && !agreement) {
    // JOBS2-33: a decision that sends the Helpr nothing told them nothing; it says so, in words.
    const { error: zeroNoteErr } = await supabaseAdmin.from("notifications").insert({
      user_id: job.helper_id,
      job_id: job.id,
      title: "Dispute settled",
      message: `The dispute on "${job.title}" is settled with no pay to you for this job.${READ_OUR_DECISION}`,
      type: "payment",
      link: disputeDecisionLink(job.id),
    });
    if (zeroNoteErr) {
      console.error(`[execute-dispute-split] helper notification insert failed for dispute ${disputeId}:`, zeroNoteErr);
    }
  }
  if (job.customer_id && posterReturnedCents > 0) {
    // Say where the money went back TO. A poster who paid with a gift and is
    // told it went "to your original payment method" will go looking for a
    // card refund that will never arrive.
    const posterHow = restoredGiftCents > 0 && refundCents > 0
      ? `$${formatExactDollars(refundDollars)} has been refunded to your original payment method and $${formatExactDollars(restoredGiftCents / 100)} is back as a gift you can use on another job.`
      : restoredGiftCents > 0
      ? `$${formatExactDollars(restoredGiftCents / 100)} is back as a gift you can use on another job.`
      : `$${formatExactDollars(refundDollars)} has been refunded to your original payment method.`;
    const settled = agreement
      ? `The refund you and your Helpr agreed on "${job.title}" is settled.`
      : `The dispute on "${job.title}" is settled.`;
    if (refundId && refundCents > 0) {
      // Q1714: THE refund notice (in the app and by email: amount, card,
      // reference, 5-10 business days), claimed on the refund's id. The
      // charge.refunded webhook leaves a refund carrying metadata.dispute_id
      // to this path, so the decision and the gift always reach the poster.
      const result = await sendRefundNotice(supabaseAdmin, {
        key: `refund:${refundId}`,
        kind: "refund",
        paymentIntentId: paymentIntentId ?? null,
        amountCents: refundCents,
        // What the CARD charge kept (second review of Q1714, N1): the Helpr's
        // share of it and the card processing fee, so refunded + kept is the
        // receipt's total. A gift's share is not on the card at all.
        keptCents: Math.max(0, capturedCents - refundCents),
        // Q2082 (a): the poster's share of the tax kept on the kept card fee.
        // JOB-455: a flat refund (an agreed part, a Helpr Guarantee price
        // refund) is prorated by Stripe Tax over the charge (a job-site
        // charge: over its tax transaction's total), so the tax kept is the
        // charge's tax less that prorated share.
        taxKeptCents: exactAgreed || guaranteePriceOnly
          ? flatRefundTaxKeptCents(flatTaxCents, refundCents, flatBaseCents)
          : Math.round(posterBase.taxKeptCents * posterShare),
        // The Helpr is named only when the decision gave them a share.
        // Q1674: a first job also keeps its one-time $2 setup fee; named last.
        // Owner 2026-10-25: no fee names; the Helpr's share and the one-time setup fee only.
        keptReason: setupFeeKeptReason(exactAgreed
          ? "the rest of what you paid, the Helpr's pay you agreed to"
          : movedHelperCents > 0
          ? (agreement ? "the Helpr's share you agreed to" : "the Helpr's share under the dispute decision")
          : null, setupFeeKeptCents(job)),
        keptUnnamed: true,
        recipientId: job.customer_id,
        jobId: job.id,
        extra: `${settled}${restoredGiftCents > 0 ? ` $${formatExactDollars(restoredGiftCents / 100)} is also back as a gift you can use on another job.` : ""}${agreement ? "" : READ_OUR_DECISION}`,
        ...(agreement ? {} : { link: disputeDecisionLink(job.id, refundId) }),
      });
      const problem = refundNoticeProblem(result);
      if (problem) {
        console.error(`[execute-dispute-split] refund notice for dispute ${disputeId}: ${problem}`);
        await postSlackOpsAlert({
          kind: "custom",
          severity: "warning",
          title: "Money went back to a poster who was not fully told",
          message: `Dispute ${disputeId} refund ${refundId} (job ${job.id}): ${problem}. Tell them by hand.`,
          fields: { dispute_id: disputeId, refund_id: refundId, status: result.status },
          oncePerDayKey: `refund-notice:refund:${refundId}`,
        });
      }
    } else {
      // Gift only: no card refund, so no refund notice; the gift is the news.
      const { error: posterNoteErr } = await supabaseAdmin.from("notifications").insert({
        user_id: job.customer_id,
        title: agreement ? "Settled as agreed: your gift is back" : "Dispute settled: your gift is back",
        message: `${settled} ${posterHow}${agreement ? "" : READ_OUR_DECISION}`,
        type: "payment",
        // The settled job. A resolved dispute leaves the job completed or
        // cancelled — either way not in the "Needs you" bucket /posts opens on.
        link: agreement ? `/posts?job=${job.id}` : disputeDecisionLink(job.id),
      });
      if (posterNoteErr) {
        console.error(
          `[execute-dispute-split] poster notification insert failed for dispute ${disputeId}:`,
          posterNoteErr,
        );
      }
    }
  } else if (job.customer_id && !agreement) {
    // Nothing went back, and nothing said so: the poster's only word was "a decision has been made", before the money
    // moved. The twin of the Helpr's $0 notice above; the outcome is told (and emailed) here, once.
    const { error: posterZeroErr } = await supabaseAdmin.from("notifications").insert({
      user_id: job.customer_id,
      job_id: job.id,
      title: "Dispute settled",
      message: `The dispute on "${job.title}" is settled with no refund to you for this job.${READ_OUR_DECISION}`,
      type: "payment",
      link: disputeDecisionLink(job.id),
    });
    if (posterZeroErr) {
      console.error(`[execute-dispute-split] poster notification insert failed for dispute ${disputeId}:`, posterZeroErr);
    }
  }

  return json({
    success: true,
    dispute_id: disputeId,
    job_id: job.id,
    helper_share: helperShare,
    poster_share: posterShare,
    // What MOVED, not what this run recomputed — see `movedHelperCents`.
    helper_cents: movedHelperCents,
    platform_fee_cents: movedPlatformFeeCents,
    refund_cents: refundCents,
    // The gift leg, reported separately so a caller can never mistake credit
    // for cash back on a card.
    gift_restored_cents: restoredGiftCents,
    gift_credit_id: restoredCreditId,
    poster_returned_cents: posterReturnedCents,
    stripe_transfer_id: transferId,
    stripe_refund_id: refundId,
    payment_status: finalPaymentStatus,
    resumed: isResume,
  });
});

/**
 * JOB-455 (re-review #1): a recurring visit's sales tax, from the visit job's
 * own row: sales_tax_amount (dollars, Stripe's figure) and the price it was
 * figured on, tax / sales_tax_rate (the labor, plus the poster fee on a
 * poster-fee series). A recorded 0 is an untaxed visit. null = not recorded.
 * An unusable rate gives taxable 0, which refunds the price alone (never more).
 */
function visitTaxCents(job: { sales_tax_amount?: number | string | null; sales_tax_rate?: number | string | null }): { taxCents: number; taxableCents: number } | null {
  if (job.sales_tax_amount === null || job.sales_tax_amount === undefined || job.sales_tax_amount === "") return null;
  const tax = Math.round(Number(job.sales_tax_amount) * 100);
  if (!Number.isFinite(tax) || tax < 0) return null;
  if (tax === 0) return { taxCents: 0, taxableCents: 0 };
  const rate = Number(job.sales_tax_rate ?? 0);
  const taxable = Number.isFinite(rate) && rate > 0 && rate <= 1 ? Math.round(tax / rate) : 0;
  return { taxCents: tax, taxableCents: taxable };
}

/** JOB-455: the one notice each side of an agreed refund gets when it cannot settle on its own. */
const AGREED_REFUND_HELD_TITLE = "Our team is finishing this refund";
const AGREED_REFUND_HELD_MESSAGE = "Our team is finishing this refund. The payment stays on hold until then.";

/**
 * JOB-455: tell the poster and the Helpr of an agreed refund, ONCE per job,
 * that our team is finishing it. The sweep hands an agreement out up to three
 * times and an admin may retry, so a party who already has this notice for
 * the job is skipped. Never throws: the refusal itself is already recorded.
 */
async function tellAgreedPartiesTeamFinishes(admin: AdminClient, agreement: RefundAgreementProof): Promise<void> {
  try {
    // lh-money-escrow review of JOB-455 #3: never say the payment is on hold
    // when it already moved (a retry that lost the race to a settlement, a job
    // already refunded or released). Unreadable = no notice.
    const { data: jobRow, error: jobErr } = await admin
      .from("jobs")
      .select("payment_status")
      .eq("id", agreement.jobId)
      .maybeSingle();
    if (jobErr) {
      console.error(`[execute-dispute-split] could not read job ${agreement.jobId} before the held-refund notice:`, jobErr);
      return;
    }
    const held = (jobRow as { payment_status?: string | null } | null)?.payment_status;
    if (held !== "escrow" && held !== "payout_pending") return;
    const parties = [agreement.posterId, agreement.helperId];
    const { data: sent, error: readErr } = await admin
      .from("notifications")
      .select("user_id")
      .eq("job_id", agreement.jobId)
      .eq("title", AGREED_REFUND_HELD_TITLE)
      .in("user_id", parties);
    if (readErr) {
      console.error(`[execute-dispute-split] could not read earlier held-refund notices for job ${agreement.jobId}:`, readErr);
      return;
    }
    const already = new Set(((sent ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));
    const rows = parties.filter((id) => !already.has(id)).map((id) => ({
      user_id: id,
      job_id: agreement.jobId,
      title: AGREED_REFUND_HELD_TITLE,
      message: AGREED_REFUND_HELD_MESSAGE,
      type: "payment",
      link: `/jobs/${agreement.jobId}`,
    }));
    if (rows.length === 0) return;
    const { error } = await admin.from("notifications").insert(rows);
    if (error) console.error(`[execute-dispute-split] held-refund notice insert failed for job ${agreement.jobId}:`, error);
  } catch (e) {
    console.error(`[execute-dispute-split] held-refund notice failed for job ${agreement.jobId}:`, e);
  }
}

/**
 * Board 141 (Q2272): the other side's RECORDED agreement, as
 * public.refund_agreement_for_dispute returns it (20261021102943). Every field
 * is required and must be well-formed, and it must name the dispute asked
 * about; anything else is "no agreement" (fail closed).
 */
interface RefundAgreementProof {
  requestId: string;
  disputeId: string;
  jobId: string;
  posterId: string;
  helperId: string;
  amountCents: number;
  budgetCents: number;
}

/**
 * Is `given` exactly `expected`, compared in time that does not depend on
 * where they first differ (the gateway's JWT check is off for this function,
 * so the service door's key compare is the whole gate; lh-money-escrow and
 * lh-authz-rls review notes).
 */
function sameSecret(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i];
  return diff === 0;
}

function parseRefundAgreement(raw: unknown, disputeId: string): RefundAgreementProof | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const id = (v: unknown) => (typeof v === "string" && UUID_RE.test(v) ? v : null);
  const cents = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
  const out = {
    requestId: id(o.request_id),
    disputeId: id(o.dispute_id),
    jobId: id(o.job_id),
    posterId: id(o.poster_id),
    helperId: id(o.helper_id),
    amountCents: cents(o.amount_cents),
    budgetCents: cents(o.budget_cents),
  };
  if (Object.values(out).some((v) => v === null)) return null;
  if (out.disputeId !== disputeId || out.posterId === out.helperId) return null;
  if ((out.amountCents as number) > (out.budgetCents as number)) return null;
  return out as RefundAgreementProof;
}

/**
 * Normalise a recorded `payout_split` into a { helperShare, posterShare } pair
 * of 0..1 fractions.
 *
 * `rpc_decide_dispute` stores fractions, but it also ACCEPTS 0–100 percents and
 * normalises them, so historical rows can hold either form — this mirrors that
 * tolerance rather than trusting one shape. Returns null for anything that
 * isn't a usable split: a missing object, non-numeric shares, negatives, or a
 * pair that doesn't add up to the whole award (which would silently leave money
 * stranded in escrow or over-draw it).
 */
function parseSplit(
  raw: unknown,
): { helperShare: number; posterShare: number } | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  let helper = Number(obj.helper);
  let poster = Number(obj.poster);
  if (!Number.isFinite(helper) || !Number.isFinite(poster)) return null;
  if (helper > 1 || poster > 1) {
    helper = helper / 100;
    poster = poster / 100;
  }
  if (helper < 0 || poster < 0) return null;
  // Tolerance covers the float noise of a /100 normalisation, nothing wider.
  if (Math.abs(helper + poster - 1) > 0.005) return null;
  return { helperShare: helper, posterShare: poster };
}

/**
 * Park the dispute in a re-claimable 'failed' state with the reason, recording
 * whichever leg already settled so a retry resumes instead of restarting.
 * Never throws — it runs on paths that are already returning an error, and
 * losing the error text must not lose the error.
 *
 * The `neq('executed')` is load-bearing, not defensive noise. 'executing' is
 * deliberately re-claimable, so two admins clicking at once can both get past
 * the claim; if the loser's failure write lands after the winner's success
 * write, an unguarded UPDATE would relabel a fully settled dispute
 * "Settlement failed" in the admin queue — which reads as an invitation to
 * refund the poster a second time by hand. A settled dispute is terminal and
 * nothing may walk it back.
 */
async function markFailed(
  admin: AdminClient,
  disputeId: string,
  reason: string,
  settled: { transferId?: string | null; refundId?: string | null; helperCents?: number; refundCents?: number } = {},
  // The job's cross-function settlement claim (20260915034822), when this
  // failure happened after step 6b took it. Released HERE because every
  // post-claim failure path funnels through this function — so a split that
  // dies mid-flight hands the escrow straight back to the admin buttons
  // instead of locking them out until the claim's TTL.
  //
  // By TOKEN: a caller that merely `joined` an existing claim holds no token
  // and frees nothing, or its cleanup would delete a claim somebody else's
  // live Stripe call is standing on.
  claimJobId?: string | null,
  claim?: { token: string | null } | null,
): Promise<void> {
  if (claimJobId) await releaseClaim(admin, claimJobId, claim);
  try {
    const patch: Record<string, unknown> = {
      execution_status: "failed",
      execution_error: reason.slice(0, 500),
    };
    if (settled.transferId) patch.execution_transfer_id = settled.transferId;
    if (settled.refundId) patch.execution_refund_id = settled.refundId;
    if (settled.helperCents != null) patch.execution_helper_cents = settled.helperCents;
    if (settled.refundCents != null) patch.execution_refund_cents = settled.refundCents;
    const { data: marked, error } = await admin
      .from("disputes")
      .update(patch)
      .eq("id", disputeId)
      // Only a DECIDED row (round-4 review): a refusal on a dispute that is
      // open, withdrawn or superseded must not stamp 'failed' onto it — that
      // row's settlement state is not this run's to write.
      .eq("status", "decided")
      // NOT `.neq("execution_status", "executed")`. PostgREST renders that as
      // SQL `<>`, and `NULL <> 'executed'` is NULL, not true — so a dispute
      // whose execution_status is still NULL (every dispute decided before the
      // RPC learned to stamp 'pending') matched ZERO ROWS and the failure was
      // never recorded. That is precisely the pre-claim path this function now
      // routes every refusal through, so the guard has to admit NULL.
      .or("execution_status.is.null,execution_status.neq.executed")
      // Q1764: never over Q1732's cleared marker. The Clear test-mode records
      // button reads it to re-open the dispute; overwritten, the button found
      // "nothing to clear" and supersede had to be pressed again.
      .or(NOT_TEST_MODE_CLEARED)
      .select("id");
    if (error) {
      // Not fatal — the caller is already returning the real error — but a
      // dispute left in 'executing' with no reason recorded is a run nobody can
      // diagnose, so it must never vanish silently (Q1729: paged, not only logged).
      console.error(`[execute-dispute-split] could not record failure on dispute ${disputeId}:`, error);
      await postSlackOpsAlert({
        kind: "money_at_risk",
        severity: "warning",
        title: "Dispute split failure not recorded",
        message: "execute-dispute-split failed and could not stamp the failure on the dispute, so the admin queue may not show it as failed. Check the dispute by hand.",
        fields: { dispute_id: disputeId, reason: reason.slice(0, 300), db_error: error.message },
        oncePerDayKey: `dispute-split-failure-unrecorded:${disputeId}`,
      });
    } else if (!marked || marked.length === 0) {
      // Zero rows is legitimate: the dispute is no longer 'decided' (superseded,
      // withdrawn) or another run already executed it, and neither may be
      // relabelled. Logged so a failure that recorded nothing is diagnosable.
      console.warn(`[execute-dispute-split] failure not stamped on dispute ${disputeId} (no decided, unexecuted row matched): ${reason.slice(0, 200)}`);
    }
  } catch (e) {
    console.error(`[execute-dispute-split] markFailed threw for dispute ${disputeId}:`, e);
  }
}

/**
 * Q1729: the poster's refund leg failed AFTER the Helpr's transfer went out.
 * The dispute is half-settled (the Helpr paid, the poster not repaid) until an
 * admin retries, so ops is paged rather than relying on the admin's 502 alone.
 */
async function pageRefundLegFailed(
  disputeId: string,
  jobId: string,
  transferId: string,
  refundCents: number,
  why: string,
): Promise<void> {
  await postSlackOpsAlert({
    kind: "money_at_risk",
    severity: "critical",
    title: "Dispute split: Helpr paid, poster refund failed",
    message: "The Helpr's share of a dispute split was transferred but the poster's refund failed. Retry the settlement from the admin dispute page (or refund by hand in Stripe, never both).",
    fields: { dispute_id: disputeId, job_id: jobId, transfer_id: transferId, refund_cents: refundCents, error: why.slice(0, 300) },
    // An admin retrying a refund that keeps failing pages once a day, not per press.
    oncePerDayKey: `dispute-split-refund-leg:${disputeId}`,
  });
}

/**
 * Did Stripe DEFINITELY refuse (so no object exists)? The same list
 * create-payment's transferToHelper uses, minus StripeIdempotencyError: that
 * one means a request with the same key already reached Stripe (round-5
 * review). Anything else — a connection error, a timeout, a 5xx, a rate limit —
 * may have created the object.
 */
function isDefiniteStripeRefusal(e: unknown): boolean {
  const type = String((e as { type?: string } | null)?.type ?? "");
  return ["StripeInvalidRequestError", "StripeCardError", "StripePermissionError", "StripeAuthenticationError"].includes(type);
}

/**
 * Hand the job's settlement claim back by TOKEN, retried once (round 3, M2): a
 * claim left behind by one failed RPC blocks the admin buttons until it
 * expires. A tokenless caller owns nothing and frees nothing.
 */
async function releaseClaim(admin: AdminClient, jobId: string, claim?: { token: string | null } | null): Promise<void> {
  if (!claim?.token) return;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { error } = await admin.rpc("release_dispute_settlement_claim", { _job_id: jobId, _token: claim.token });
    if (!error) return;
    console.error(`[execute-dispute-split] could not release the settlement claim on job ${jobId} (attempt ${attempt}):`, error);
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
