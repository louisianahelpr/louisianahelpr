/**
 * Owner 2026-12-30 (question 27): stripe-webhook writes a paid job boost down (job_boost_payments), so Receipts and
 * Spent can show it, and what came back when one is refunded. The real function source, Stripe and Supabase doubled.
 *
 * @mutate supabase/functions/stripe-webhook/handlers/checkoutSessionCompleted.ts |         await recordBoostPayment(session, String(boostJobId), { supabase, logStep });\n |
 * @mutate supabase/functions/stripe-webhook/handlers/_boostPayment.ts |   if (session.payment_status !== "paid" \|\| !(amountCents > 0)) { |   if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/_boostPayment.ts |   if (!error) return;\n |   return;\n
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts |   if (chargeMeta.kind === "job_boost" && refundPiId) await recordBoostRefund( |   if (false) await recordBoostRefund(
 * @mutate supabase/functions/stripe-webhook/handlers/_boostPayment.ts |   if (error) throw new Error(`job_boost_payments refund write failed |   if (false) throw new Error(`job_boost_payments refund write failed
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { slackAlerts, resetSharedMocks } from "./mocks/shared";

async function deliver(type: string, object: Record<string, unknown>) {
  const fn = await loadEdgeFunction("stripe-webhook");
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({ id: `evt_${type}`, type, data: { object } });
  return fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
}
const page = (extra: Record<string, unknown> = {}) => ({
  id: "cs_boost_1", mode: "payment", payment_status: "paid", amount_total: 300, payment_intent: "pi_boost_1", customer_email: "poster@test.com",
  metadata: { kind: "job_boost", job_id: "job-1", customer_id: "poster-1", duration_hours: "24" }, ...extra,
});
const boostWrites = () => scenario.writes.filter((w) => w.table === "job_boost_payments");
const charge = (amount: number, metadata: Record<string, string>) => ({
  id: "ch_1", payment_intent: "pi_boost_1", amount: 300, amount_captured: 300, amount_refunded: amount, currency: "usd", metadata,
  refunds: { data: [{ id: "re_1", amount, status: "succeeded", metadata: {} }], has_more: false },
});

describe("a paid job boost is on the member's receipts", () => {
  beforeEach(() => {
    resetEnv(); resetStripeMock(); resetSupabaseMock(); resetSharedMocks();
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_test_secret" });
    scenario.writeSelectRows = { jobs: [{ id: "job-1" }], job_boost_payments: [{ id: "bp-1" }] };
  });

  it("the boost goes on the job, then who paid, for which job, and what Stripe took", async () => {
    const res = await deliver("checkout.session.completed", page());
    expect(res.status).toBe(200);
    const order = scenario.writes.filter((w) => w.table === "jobs" || w.table === "job_boost_payments").map((w) => w.table);
    expect(order).toEqual(["jobs", "job_boost_payments"]);
    expect(boostWrites()[0].payload).toEqual({ payer_id: "poster-1", job_id: "job-1", amount_cents: 300, stripe_session_id: "cs_boost_1", stripe_payment_intent_id: "pi_boost_1" });
  });

  it("a page nobody paid writes no receipt", async () => {
    await deliver("checkout.session.completed", page({ payment_status: "unpaid" }));
    await deliver("checkout.session.completed", page({ amount_total: 0 }));
    expect(boostWrites()).toEqual([]);
  });

  it("a receipt that can't be written is paged and sent again, never lost in silence", async () => {
    scenario.writeErrors = { job_boost_payments: { message: "db down" } };
    const res = await deliver("checkout.session.completed", page());
    expect(res.status).toBe(500);
    expect(slackAlerts.some((a) => JSON.stringify(a).includes("not on the member's receipts"))).toBe(true);
  });

  it("a refund of a boost is written on it, in part or in full; a job's refund never touches it; a failed write is sent again", async () => {
    await deliver("charge.refunded", charge(100, { kind: "job_boost", job_id: "job-1" }));
    await deliver("charge.refunded", charge(300, { kind: "job_boost", job_id: "job-1" }));
    expect(boostWrites().map((w) => w.payload)).toEqual([{ returned_cents: 100 }, { returned_cents: 300 }]);
    await deliver("charge.refunded", charge(300, { job_id: "job-1" }));
    expect(boostWrites()).toHaveLength(2);
    scenario.writeErrors = { job_boost_payments: { message: "db down" } };
    expect((await deliver("charge.refunded", charge(300, { kind: "job_boost", job_id: "job-1" }))).status).toBe(500);
  });
});
