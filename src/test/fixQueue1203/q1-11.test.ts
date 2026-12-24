/**
 * Fix queue 12-03, packet Q1-11, the money-door findings, on the REAL function source through the edge harness
 * (Stripe and Supabase are doubles). The screen findings of this packet are in q1-11.test.tsx.
 *
 *   JOB-455  an agreed part refund and a Helpr Guarantee price refund on a TAXED charge settle on their own (Q1998
 *            was measured 2026-11-04: Stripe Tax prorates a flat partial refund itself); the receipt's kept tax is
 *            the charge's tax less Stripe's prorated share; an admin's "Retry settlement" of an agreement pays the
 *            EXACT amount agreed; a refusal that stays (a gift-funded part refund) tells each side once that our
 *            team is finishing it. Review of eeb961fd8e: a Guarantee refund returns the price share PLUS the tax on it
 *            (owner Q2082 (a): only tax on kept parts is kept), capped at what the charge can return; a passing 5xx
 *            refusal ("retry") sends no held notice; a job-site charge's kept tax is figured over its tax transaction.
 *
 * @mutate supabase/functions/execute-dispute-split/index.ts |   } else {\n    // JOB-455 (Q2298): an admin's "Retry settlement" | } else if (false) {\n    // JOB-455 (Q2298): an admin's "Retry settlement"
 * @mutate supabase/functions/execute-dispute-split/index.ts |     if (agreement && status < 500) await tellAgreedPartiesTeamFinishes(supabaseAdmin, agreement); |
 * @mutate supabase/functions/execute-dispute-split/index.ts |     if (agreement && status < 500) await | if (agreement) await
 * @mutate supabase/functions/execute-dispute-split/index.ts |       ? Math.max(0, Math.min(flatCeilingCents, priceRefundWithTaxCents({ |       ? Math.max(0, Math.max(refundableCents, priceRefundWithTaxCents({
 * @mutate supabase/functions/_shared/refundAmount.ts |   return price + Math.round((price * tax) / taxable); |   return price;
 * @mutate supabase/functions/_shared/refundAmount.ts |   if (jobSiteTaxCents(i.metadata) === null) return captured; |   return captured;
 * @mutate supabase/functions/execute-dispute-split/index.ts |     if (held !== "escrow" && held !== "payout_pending") return; |
 * @mutate supabase/functions/execute-dispute-split/index.ts |       if (visit === null) { |       if (false) {
 * @mutate supabase/functions/execute-dispute-split/index.ts |       flatTaxCents = visit.taxCents; |
 * @mutate supabase/functions/execute-dispute-split/index.ts |       if (visit.taxCents > 0) {\n        flatCeilingCents | if (false) {\n        flatCeilingCents
 * @mutate supabase/functions/execute-dispute-split/index.ts |     untaxedCents: jobSiteTaxed(piTaxMetadata) ? posterBase.setupKeptCents : 0, |     untaxedCents: posterBase.setupKeptCents,
 * @mutate supabase/functions/execute-dispute-split/index.ts |     const rows = parties.filter((id) => !already.has(id)).map((id) => ({ |     const rows = parties.map((id) => ({
 * @mutate supabase/functions/execute-dispute-split/index.ts |           ? flatRefundTaxKeptCents(flatTaxCents, refundCents, flatBaseCents) |           ? 0
 * @mutate supabase/functions/_shared/refundAmount.ts |   return Math.max(0, tax - Math.round((tax * refund) / captured)); |   return 0;
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "../edge/mocks/stripe";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { blankComments } from "../helpers/blankNonCode";
import { flatRefundTaxBaseCents, flatRefundTaxKeptCents, priceRefundWithTaxCents } from "../../../supabase/functions/_shared/refundAmount";

const ROOT = resolve(__dirname, "../../..");
const SERVICE_KEY = "service-key";
const DISPUTE = "11111111-1111-4111-8111-111111111111";
const JOB = "22222222-2222-4222-8222-222222222222";
const POSTER = "33333333-3333-4333-8333-333333333333";
const HELPR = "44444444-4444-4444-8444-444444444444";
const REQUEST = "55555555-5555-4555-8555-555555555555";
const ADMIN = { id: "77777777-7777-4777-8777-777777777777", email: "admin@test.com" };
const PROOF = {
  request_id: REQUEST, dispute_id: DISPUTE, job_id: JOB, poster_id: POSTER, helper_id: HELPR,
  amount_cents: 2000, budget_cents: 4000, answered_at: "2026-10-21T10:00:00Z",
};
const HELD_TITLE = "Our team is finishing this refund";

async function body(res: Response): Promise<Record<string, unknown>> {
  return JSON.parse(await res.text());
}

/** A decided-by-agreement $20-of-$40 dispute on a single-Helpr job in escrow (refundAgreementGuard's seed). */
function seedAgreed(split: { poster: number; helper: number } = { poster: 0.5, helper: 0.5 }) {
  scenario.authUser = null;
  scenario.reads.disputes = {
    rows: [{
      id: DISPUTE, job_id: JOB, status: "decided", decided_at: "2026-10-21T10:00:00Z",
      payout_split: split, decision_text: "Agreed by both: $20 of the $40 price back.",
      execution_status: "pending", execution_error: null, execution_transfer_id: null, execution_refund_id: null,
    }],
  };
  scenario.reads.jobs = {
    rows: [{
      id: JOB, title: "Assemble a bookshelf", status: "completed", payment_status: "escrow",
      helper_id: HELPR, customer_id: POSTER, budget: 40, urgent_fee: 0, helper_fee_percent: null,
      is_group_job: false, helpers_needed: null, stripe_payment_intent_id: "pi_1", stripe_session_id: null,
    }],
  };
  scenario.reads.gift_cards = { rows: [] };
  scenario.reads.platform_settings = { rows: [{ helper_fee_percent: 12 }] };
  scenario.reads.profiles = {
    rows: [{ stripe_account_id: "acct_helper", full_name: "Jolie Thibodeaux", subscription_tier: "free", subscription_expires_at: null }],
  };
  scenario.reads.payout_transfers = { rows: [] };
  scenario.reads.payment_refunds = { rows: [] };
  scenario.reads.notifications = { rows: [] };
  scenario.writeSelectRows.disputes = [{ id: DISPUTE }];
  scenario.writeSelectRows.jobs = [{ id: JOB }];
  scenario.rpc.refund_agreement_for_dispute = PROOF;
  stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_1", status: "succeeded", amount_received: 4400, latest_charge: "ch_1" });
  stripeMock.accounts.retrieve.mockResolvedValue({ id: "acct_helper", payouts_enabled: true, charges_enabled: true, capabilities: { transfers: "active" } });
  stripeMock.transfers.create.mockResolvedValue({ id: "tr_1", transfer_group: `job_${JOB}` });
  stripeMock.refunds.create.mockImplementation(async (p: { amount: number }) => ({ id: "re_1", amount: p.amount, currency: "usd" }));
}

/** A taxed charge: $40 price + $4.00 card cost + $4.00 tax, the tax on the PaymentIntent itself. */
function taxedCharge() {
  stripeMock.paymentIntents.retrieve.mockResolvedValue({
    id: "pi_1", status: "succeeded", amount_received: 4800, latest_charge: "ch_1",
    amount_details: { tax: { total_tax_amount: 400 } },
  });
}

async function split(as: "service" | "admin" = "service") {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, STRIPE_SECRET_KEY: "sk_test_abc" });
  if (as === "admin") {
    scenario.authUser = ADMIN;
    scenario.rpc.has_role = true;
  }
  const fn = await loadEdgeFunction("execute-dispute-split");
  return fn.fetch(fn.request({
    headers: { Authorization: as === "admin" ? "Bearer admin-jwt" : `Bearer ${SERVICE_KEY}` },
    body: { dispute_id: DISPUTE },
  }));
}

const refundAmount = () => (stripeMock.refunds.create.mock.calls[0]?.[0] as { amount: number } | undefined)?.amount;
const moneyCalls = () => stripeMock.transfers.create.mock.calls.length + stripeMock.refunds.create.mock.calls.length;
const heldNotices = () =>
  scenario.writes
    .filter((w) => w.table === "notifications" && w.op === "insert")
    .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Array<Record<string, unknown>>)
    .filter((r) => r.title === HELD_TITLE);

describe("fix queue 12-03 Q1-11 (money doors)", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });

  it("JOB-455 an agreed part refund on a TAXED charge settles on its own: exactly $20 back, the Helpr paid", async () => {
    seedAgreed();
    taxedCharge();
    const res = await split();
    expect(res.status).toBe(200);
    expect((await body(res)).success).toBe(true);
    expect(refundAmount()).toBe(2000);
    // $20 kept price less 12% = $17.60, paid to the cent (FTU-0805).
    expect((stripeMock.transfers.create.mock.calls[0][0] as { amount: number }).amount).toBe(1760);
    expect(heldNotices()).toHaveLength(0);
  });

  it("JOB-455 a Helpr Guarantee price refund on a TAXED charge settles on its own: the $40 price AND its tax back, fees kept", async () => {
    seedAgreed({ poster: 1, helper: 0 });
    scenario.rpc.refund_agreement_for_dispute = null;
    scenario.rpc.guarantee_claim_for_dispute = { id: "g-1", status: "disputed" };
    taxedCharge();
    const res = await split("admin");
    expect(res.status).toBe(200);
    // Owner Q2082 (a): only the tax on KEPT parts is kept. $4.00 tax on a $44.00 taxed price (4800 - 400, no setup
    // fee) is 9.09%, so the $40 price share carries 364c of it: 4364c back, never the price alone.
    expect(refundAmount()).toBe(4000 + 364);
  });

  it("JOB-455 a first job's untaxed setup fee: a Checkout charge prorates over the whole capture, a job-site one leaves it out", async () => {
    // $40 price + $4.00 tax + $2.00 setup fee = $50. Checkout (automatic_tax): Stripe prorates over the whole capture,
    // so the rate is 400 / (5000 - 400) and the price share carries 348c. Job-site (Tax API): the transaction holds
    // the price and its tax only, so the rate is 400 / 4400 and it carries 364c.
    for (const [metadata, back] of [[undefined, 4000 + 348], [{ tax_calculation_id: "taxcalc_1", job_tax_cents: "400" }, 4000 + 364]] as const) {
      resetStripeMock();
      resetSupabaseMock();
      seedAgreed({ poster: 1, helper: 0 });
      scenario.rpc.refund_agreement_for_dispute = null;
      scenario.rpc.guarantee_claim_for_dispute = { id: "g-1", status: "disputed" };
      (scenario.reads.jobs.rows as Array<Record<string, unknown>>)[0].onboarding_fee_amount = 2;
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_1", status: "succeeded", amount_received: 5000, latest_charge: "ch_1",
        ...(metadata ? { metadata } : { amount_details: { tax: { total_tax_amount: 400 } } }),
      });
      const res = await split("admin");
      expect(res.status).toBe(200);
      expect(refundAmount()).toBe(back);
    }
  });

  it("JOB-455 the Guarantee refund's price + tax never passes what the charge can return", async () => {
    seedAgreed({ poster: 1, helper: 0 });
    scenario.rpc.refund_agreement_for_dispute = null;
    scenario.rpc.guarantee_claim_for_dispute = { id: "g-1", status: "disputed" };
    // A $8.00 card cost kept (a job priced with no service fee): the charge can return 4800 - 800 - the tax on the
    // kept 800 (ceil(800 x 400 / 4400) = 73) = 3927c, less than the 4364c price + tax.
    Object.assign((scenario.reads.jobs.rows as Array<Record<string, unknown>>)[0], { customer_fee_amount: 8, platform_fee_percent: 0 });
    taxedCharge();
    const res = await split("admin");
    expect(res.status).toBe(200);
    expect(refundAmount()).toBe(4800 - 800 - 73);
  });

  it("JOB-455 a Guarantee refund whose tax cannot be read moves nothing (a passing 502), never the price alone", async () => {
    seedAgreed({ poster: 1, helper: 0 });
    scenario.rpc.refund_agreement_for_dispute = null;
    scenario.rpc.guarantee_claim_for_dispute = { id: "g-1", status: "disputed" };
    stripeMock.checkout.sessions.list.mockRejectedValue(new Error("stripe down"));
    const res = await split("admin");
    expect(res.status).toBe(502);
    expect(moneyCalls()).toBe(0);
  });

  /** A recurring visit (an off-session charge: no Checkout Session, no recurring_visit_payments row under $300). */
  function seedVisitGuarantee(job: Record<string, unknown>, amountReceived: number) {
    seedAgreed({ poster: 1, helper: 0 });
    scenario.rpc.refund_agreement_for_dispute = null;
    scenario.rpc.guarantee_claim_for_dispute = { id: "g-1", status: "disputed" };
    Object.assign((scenario.reads.jobs.rows as Array<Record<string, unknown>>)[0], job);
    stripeMock.paymentIntents.retrieve.mockResolvedValue({
      id: "pi_1", status: "succeeded", amount_received: amountReceived, latest_charge: "ch_1", metadata: { type: "recurring_visit" },
    });
  }

  it("JOB-455 a Guarantee refund on a TAXED recurring visit returns the price and its tax, read from the visit job", async () => {
    // $40 visit + $2.70 card cost + $4.27 tax = $46.97. The tax is the visit job's sales_tax_amount, over the labor
    // (sales_tax_rate 0.10675): 4000 + 427 back, capped at what the charge can return (4697 - the 270 card cost).
    seedVisitGuarantee({ sales_tax_amount: 4.27, sales_tax_rate: 0.10675, customer_fee_amount: 2.7, platform_fee_percent: 0 }, 4697);
    const res = await split("admin");
    expect(res.status).toBe(200);
    expect(refundAmount()).toBe(4427);
  });

  it("JOB-455 a taxed flat-model visit (no card-cost line): price + tax capped so the tax on the kept card fee stays kept", async () => {
    // $40 visit + $4.27 tax = $44.27, Stripe's fee estimate kept (158c). The visit's own ceiling keeps the tax on that
    // fee too: ceil(158 x 427 / 4000) = 17c, so 4427 - 158 - 17 = 4252c back, not the 4269c a 0-tax ceiling allows.
    seedVisitGuarantee({ sales_tax_amount: 4.27, sales_tax_rate: 0.10675 }, 4427);
    const res = await split("admin");
    expect(res.status).toBe(200);
    expect(refundAmount()).toBe(4252);
  });

  it("JOB-455 an agreed part on a taxed visit above the visit's own ceiling moves nothing", async () => {
    // A $4 visit + 43c tax = 443c. The visit ceiling keeps the tax on the kept card fee: 443 - 43 (fee estimate,
    // 2.9% + 30c) - ceil(43 x 43 / 400) = 5 = 395c. Agreed 399c of the 400c price is more than that: refused.
    seedAgreed();
    scenario.rpc.refund_agreement_for_dispute = { ...PROOF, amount_cents: 399, budget_cents: 400 };
    Object.assign((scenario.reads.jobs.rows as Array<Record<string, unknown>>)[0], { budget: 4, sales_tax_amount: 0.43, sales_tax_rate: 0.1075 });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({
      id: "pi_1", status: "succeeded", amount_received: 443, latest_charge: "ch_1", metadata: { type: "recurring_visit" },
    });
    const res = await split();
    expect(res.status).toBe(409);
    expect(String((await body(res)).error)).toContain("(395c)");
    expect(moneyCalls()).toBe(0);
  });

  it("JOB-455 a taxed visit with an unusable rate returns the price alone, never more", async () => {
    seedVisitGuarantee({ sales_tax_amount: 4.27, sales_tax_rate: 0 }, 4427);
    const res = await split("admin");
    expect(res.status).toBe(200);
    expect(refundAmount()).toBe(4000);
  });

  it("JOB-455 an untaxed recurring visit's Guarantee refund still settles: the price back", async () => {
    seedVisitGuarantee({ sales_tax_amount: 0, sales_tax_rate: 0 }, 4400);
    const res = await split("admin");
    expect(res.status).toBe(200);
    expect(refundAmount()).toBe(4000);
  });

  it("JOB-455 a recurring visit whose tax is not recorded waits for an admin: nothing moves", async () => {
    seedVisitGuarantee({ sales_tax_amount: null }, 4400);
    const res = await split("admin");
    expect(res.status).toBe(409);
    expect(moneyCalls()).toBe(0);
  });

  it("JOB-455 a refusal on a job whose money already moved says nothing about a hold", async () => {
    seedAgreed();
    (scenario.reads.jobs.rows as Array<Record<string, unknown>>)[0].payment_status = "refunded";
    const res = await split();
    expect(res.status).toBe(409);
    expect(moneyCalls()).toBe(0);
    expect(heldNotices()).toHaveLength(0);
  });

  it("JOB-455 a passing 5xx refusal of an agreement (the checkout session could not be read) sends no held notice", async () => {
    seedAgreed();
    Object.assign((scenario.reads.jobs.rows as Array<Record<string, unknown>>)[0], { stripe_payment_intent_id: null, stripe_session_id: "cs_1" });
    stripeMock.checkout.sessions.retrieve.mockRejectedValue(new Error("stripe down"));
    const res = await split();
    expect(res.status).toBe(502);
    expect(moneyCalls()).toBe(0);
    expect(heldNotices()).toHaveLength(0);
  });

  it("JOB-455 an admin's Retry settlement of an agreement pays EXACTLY the amount agreed, not a share of the capture", async () => {
    // The owner's example: $20 of a $40 job with a $10 rush fee refunds $25 ($20 + half the rush fee). The share
    // rule (refundable x 0.5 of a $55 capture) would send about $27 instead.
    seedAgreed();
    (scenario.reads.jobs.rows as Array<Record<string, unknown>>)[0].urgent_fee = 10;
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_1", status: "succeeded", amount_received: 5500, latest_charge: "ch_1" });
    const res = await split("admin");
    expect(res.status).toBe(200);
    expect(refundAmount()).toBe(2500);
    expect((stripeMock.transfers.create.mock.calls[0][0] as { amount: number }).amount).toBe(2260);
    expect(scenario.rpcCalls?.some((c) => c.name === "refund_agreement_for_dispute")).toBe(true);
  });

  it("JOB-455 an admin path that cannot read whether the dispute was an agreement moves nothing", async () => {
    seedAgreed();
    scenario.rpcErrors = { refund_agreement_for_dispute: { message: "db down" } };
    const res = await split("admin");
    expect(res.status).toBe(503);
    expect(moneyCalls()).toBe(0);
  });

  it("JOB-455 a refusal that stays (a gift-funded agreed part) tells the poster and the Helpr once that our team has it", async () => {
    seedAgreed();
    scenario.reads.gift_cards = {
      rows: [{ id: "gc-1", job_id: JOB, status: "redeemed" }],
    };
    scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 1000 };
    const res = await split();
    expect(res.status).toBe(409);
    expect(moneyCalls()).toBe(0);
    const sent = heldNotices();
    expect(sent.map((r) => r.user_id).sort()).toEqual([POSTER, HELPR].sort());
    expect(sent).toHaveLength(2);
    for (const r of sent) {
      expect(r.message).toBe("Our team is finishing this refund. The payment stays on hold until then.");
      expect(r.job_id).toBe(JOB);
      expect(String(r.message)).not.toMatch(/—|!/);
    }
  });

  it("JOB-455 the sweep's next attempt does not tell them again", async () => {
    seedAgreed();
    scenario.reads.gift_cards = {
      rows: [{ id: "gc-1", job_id: JOB, status: "redeemed" }],
    };
    scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 1000 };
    scenario.reads.notifications = {
      rows: [{ user_id: POSTER, job_id: JOB, title: HELD_TITLE }, { user_id: HELPR, job_id: JOB, title: HELD_TITLE }],
    };
    const res = await split();
    expect(res.status).toBe(409);
    expect(heldNotices()).toHaveLength(0);
  });

  it("JOB-455 the receipt's kept tax after a flat refund is the tax less Stripe's prorated share (the Q1998 probe's numbers)", () => {
    // Q1998 probe, 2026-11-04: 40.00 refunded of a 109.00 charge with 9.00 tax; Stripe Tax reversed 3.30.
    expect(flatRefundTaxKeptCents(900, 4000, 10900)).toBe(900 - 330);
    expect(flatRefundTaxKeptCents(400, 2000, 4800)).toBe(400 - 167);
    expect(flatRefundTaxKeptCents(0, 2000, 4800)).toBe(0);
    expect(flatRefundTaxKeptCents(400, 9999, 4800)).toBe(0);
    // A job-site (Tax API) charge: Stripe reverses over its tax transaction (taxable + tax), not the untaxed setup fee.
    const site = { tax_calculation_id: "taxcalc_1", job_tax_cents: "400" };
    expect(flatRefundTaxBaseCents({ metadata: site, capturedCents: 5000, taxCents: 400, taxableCents: 4400 })).toBe(4800);
    expect(flatRefundTaxBaseCents({ metadata: null, capturedCents: 5000, taxCents: 400, taxableCents: 4400 })).toBe(5000);
    expect(flatRefundTaxBaseCents({ metadata: site, capturedCents: 4000, taxCents: 400, taxableCents: 4400 })).toBe(4000);
    // The Guarantee's price + its tax, at the charge's own rate.
    expect(priceRefundWithTaxCents({ priceCents: 4000, taxCents: 400, taxableCents: 4000 })).toBe(4400);
    expect(priceRefundWithTaxCents({ priceCents: 2000, taxCents: 400, taxableCents: 4400 })).toBe(2182);
    expect(priceRefundWithTaxCents({ priceCents: 2000, taxCents: 0, taxableCents: 4400 })).toBe(2000);
    expect(priceRefundWithTaxCents({ priceCents: 2000, taxCents: 400, taxableCents: 0 })).toBe(2000);
    const src = blankComments(readFileSync(resolve(ROOT, "supabase/functions/execute-dispute-split/index.ts"), "utf8"));
    expect(src).toContain("taxKeptCents: exactAgreed || guaranteePriceOnly\n          ? flatRefundTaxKeptCents(flatTaxCents, refundCents, flatBaseCents)");
    expect(src).not.toMatch(/until Q1998/);
  });
});
