/**
 * money-reconciliation: a paid tip the platform still holds, with no waiting row (JOB-389).
 *
 * THE GAP. A tip for a Helpr with no working bank is charged with no transfer destination, and its
 * tip_hold_redrives row is what later sends it. auto-tip-charge marks the tip paid first and writes that row second.
 * A run stopped in between left the customer charged, the Helpr unpaid, and nothing to say so.
 *
 * Runs the REAL function source through the edge harness, Stripe mocked.
 *
 * RED WITH THE CHECK REMOVED (each mutation turns a named test red):
 * @mutate supabase/functions/money-reconciliation/index.ts | checks.heldTipNotRecorded.add({ | void ({
 * @mutate supabase/functions/money-reconciliation/index.ts | if (pi.status !== "succeeded" \|\| pi.transfer_data?.destination) return; | if (pi.status !== "succeeded") return;
 * @mutate supabase/functions/money-reconciliation/index.ts | if (charge?.refunded) return; |
 * @mutate supabase/functions/money-reconciliation/index.ts | if (recorded.has(t.id)) continue; |
 * @mutate supabase/functions/money-reconciliation/index.ts | tipFailures.push(`${tip.id}: ${(e as { message?: string })?.message ?? String(e)}`); | void 0;
 * @mutate supabase/functions/money-reconciliation/index.ts | caps.push(`held-tip check: ${waitingCap}`); | void 0;
 * @mutate supabase/functions/money-reconciliation/index.ts | of refunded_to_customer that came out of the tip and not the card fee the customer paid on top; | of refunded_to_customer;
 * @mutate supabase/functions/money-reconciliation/index.ts | refundedCents: charge?.amount_refunded ?? 0 | refundedCents: 0
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { testModeUnderLiveKey } from "../helpers/testModeUnderLiveKey";

const CRON_SECRET = "cron-secret";
const CHECK = "held_tip_not_recorded";

const tip = (over: Record<string, unknown> = {}) => ({
  id: "tip-1", job_id: "job-1", helper_id: "helper-1", amount: 12.5, payment_status: "paid",
  stripe_payment_intent_id: "pi_tip", created_at: new Date(Date.now() - 86_400_000).toISOString(), ...over,
});
const pi = (over: Record<string, unknown> = {}) => ({
  id: "pi_tip", status: "succeeded", amount: 1250, transfer_data: null, latest_charge: { id: "ch_tip", refunded: false }, ...over,
});

function seed(tips = [tip()], waiting: Array<Record<string, unknown>> = []) {
  for (const t of ["jobs", "payout_transfers", "disputes", "profiles", "gift_cards", "payment_refunds"]) scenario.reads[t] = { rows: [] };
  scenario.reads.tips = { rows: tips };
  scenario.reads.tip_hold_redrives = { rows: waiting };
}

async function run() {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", STRIPE_SECRET_KEY: "sk_test_x", CRON_SECRET });
  const fn = await loadEdgeFunction("money-reconciliation");
  const res = await fn.fetch(fn.request({ url: "https://edge.test/fn", headers: { Authorization: `Bearer ${CRON_SECRET}` } }));
  return { res, b: JSON.parse(await res.text()) as Record<string, any> };
}
const finding = (b: Record<string, any>) => (b.findings as any[]).find((f) => f.check === CHECK);

describe("money-reconciliation: a held tip with no waiting row (JOB-389)", () => {
  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
  });

  it("pages CRITICAL when the charge stayed on the platform and nothing will send it", async () => {
    seed();
    stripeMock.paymentIntents.retrieve.mockResolvedValue(pi());
    const { res, b } = await run();
    expect(finding(b)).toMatchObject({ severity: "critical", count: 1 });
    expect(finding(b).sample[0]).toMatchObject({ tip_id: "tip-1", helper_id: "helper-1", payment_intent: "pi_tip" });
    expect(b.checks_run).toContain(CHECK);
    expect(b.scanned.stripe_tip_payment_intents).toBe(1);
    expect(res.status).toBe(500);
    expect(slackAlerts.some((a: any) => JSON.stringify(a.fields ?? {}).includes(CHECK))).toBe(true);
  });

  it("says how much the customer already got back, so a part refunded tip is not sent in full", async () => {
    seed();
    stripeMock.paymentIntents.retrieve.mockResolvedValue(pi({ latest_charge: { id: "ch_tip", refunded: false, amount_refunded: 500 } }));
    const { b } = await run();
    expect(finding(b).sample[0]).toMatchObject({ amount: 12.5, refunded_to_customer: 5 });
  });

  it("the repair steps say a refund of the card fee is not taken off the Helpr's tip", async () => {
    seed();
    stripeMock.paymentIntents.retrieve.mockResolvedValue(pi());
    const { b } = await run();
    expect(JSON.stringify(finding(b))).toContain(
      "any part of refunded_to_customer that came out of the tip and not the card fee the customer paid on top",
    );
  });

  it("stays silent once the waiting row exists", async () => {
    seed([tip()], [{ tip_id: "tip-1", helper_id: "helper-1", status: "repaid", transfer_id: "tr_1", amount_cents: 1250, created_at: tip().created_at }]);
    stripeMock.paymentIntents.retrieve.mockResolvedValue(pi());
    const { b } = await run();
    expect(b.scanned.stripe_tip_payment_intents).toBe(1);
    expect(finding(b)).toBeUndefined();
  });

  it("stays silent when the charge went straight to the Helpr, was refunded, or never succeeded", async () => {
    for (const over of [
      { transfer_data: { destination: "acct_1" } },
      { latest_charge: { id: "ch_tip", refunded: true } },
      { status: "processing" },
    ]) {
      resetSupabaseMock();
      resetSharedMocks();
      resetStripeMock();
      seed();
      stripeMock.paymentIntents.retrieve.mockResolvedValue(pi(over));
      const { b } = await run();
      expect(b.scanned.stripe_tip_payment_intents, JSON.stringify(over)).toBe(1);
      expect(finding(b), JSON.stringify(over)).toBeUndefined();
    }
  });

  it("says so when Stripe could not be read, instead of passing clean", async () => {
    seed();
    stripeMock.paymentIntents.retrieve.mockRejectedValue(new Error("stripe is down"));
    const { b } = await run();
    expect(finding(b)).toBeUndefined();
    expect(JSON.stringify(b)).toContain("held-tip check incomplete: 1 of 1 read(s) failed");
  });

  it("says so when only part of the waiting rows came back, and does not page a guess", async () => {
    seed();
    scenario.reads.tip_hold_redrives = { rows: [], count: 5 };
    stripeMock.paymentIntents.retrieve.mockResolvedValue(pi());
    const { b } = await run();
    expect(finding(b)).toBeUndefined();
    expect(JSON.stringify(b)).toContain("held-tip check: tip_hold_redrives (held tips)");
  });

  it("skips a test-mode tip the live key cannot read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    seed();
    stripeMock.paymentIntents.retrieve.mockRejectedValue(testModeUnderLiveKey("payment_intent", "pi_tip"));
    const { b } = await run();
    expect(finding(b)).toBeUndefined();
    expect(JSON.stringify(b)).not.toContain("held-tip check incomplete");
  });
});
