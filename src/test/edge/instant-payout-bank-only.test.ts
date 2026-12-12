/**
 * Bank only (owner 2026-12-11): every payout goes to the member's bank.
 * An old app build can still call instant-payout, so the function answers every
 * call with one kind sentence, in the { error, code } shape that build's
 * cash-out dialog already shows, and moves, reads and charges nothing.
 *
 * Money already in motion stays safe: a fee owed back from a past attempt
 * (Jobs audit 54a, review of 9c498193ff) still goes back on this call, once,
 * and the hourly run returns it too (instantFeeHourlyReturn.test.ts).
 */
// @mutate supabase/functions/instant-payout/index.ts |     // Every call, "quote", "execute" or anything else | const { stripe } = await stripeFor(); await stripe.payouts.create({ amount: 9700, currency: "usd", method: "instant" }, { stripeAccount: profile.stripe_account_id });\n    // Every call, "quote", "execute" or anything else
// @mutate supabase/functions/instant-payout/index.ts | "Payouts go to your bank now. They take a few business days." | "Instant cash-out isn't available right now."
// @mutate supabase/functions/instant-payout/index.ts | const unsettled = await settleUnreturnedInstantFees(stripeFor, supabaseAdmin, user.id, profile.stripe_account_id); | const unsettled = { kind: "clear" } as { kind: string; feeCents?: number };
// @mutate supabase/functions/_shared/instantPayoutFeeReturn.ts | if (sent && sent.status !== "failed" && sent.status !== "canceled") { | if (false) {
// @mutate supabase/functions/_shared/instantPayoutFeeReturn.ts | const prior = (reversals?.data ?? []).find((r) => r.metadata?.instant_payout_id === row.id); | const prior = undefined as { id: string } \| undefined;
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";
import { stripeMock, resetStripeMock } from "./mocks/stripe";

let fn: EdgeHarness;

const call = async (body: Record<string, unknown>) => {
  const res = await fn.fetch(fn.request({
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer caller.jwt.sig" },
    body,
  }));
  return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown> };
};

const owedRow = (over: Record<string, unknown> = {}) => ({
  id: "ip-0", created_at: "2026-10-31T00:00:00Z", fee_amount: 3, fee_state: "taken", fee_transfer_id: "tr_old",
  status: "failed", error_message: null, ...over,
});
const instantWrites = () => scenario.writes.filter((w) => w.table === "instant_payouts");
const firstInstantWrite = () => instantWrites()[0]?.payload as Record<string, unknown> | undefined;
const BANK_ONLY = "Payouts go to your bank now. They take a few business days.";

beforeEach(async () => {
  resetEnv(); resetSupabaseMock(); resetSharedMocks(); resetStripeMock();
  setEnv({
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    SECRET_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_instant",
  });
  scenario.authUser = { id: "helper-1", email: "h@example.com" };
  // The strongest caller: a top-plan member, memberships on, money ready to go.
  scenario.reads.profiles = {
    rows: [{ stripe_account_id: "acct_helper", full_name: "H", subscription_tier: "elite", subscription_expires_at: null }],
  };
  scenario.rpc.feature_enabled_for_user = true;
  scenario.reads.instant_payouts = { rows: [] };
  stripeMock.balance.retrieve.mockResolvedValue({ instant_available: [{ currency: "usd", amount: 10_000 }] });
  stripeMock.transfers.createReversal.mockResolvedValue({ id: "trr_1" });
  fn = await loadEdgeFunction("instant-payout");
});

describe("instant-payout refuses every call, whoever asks", () => {
  for (const body of [{ action: "quote" }, { action: "execute" }, {}, { action: "anything" }]) {
    it(`${JSON.stringify(body)}: the bank-only sentence, and nothing read, written or charged`, async () => {
      const res = await call(body);
      expect(res.status).toBe(403);
      // `error` is what an old build's dialog prints; can_retry false keeps its "Try again" off.
      expect(res.body).toEqual({ error: BANK_ONLY, code: "instant_payout_off", can_retry: false });
      expect(stripeMock.balance.retrieve).not.toHaveBeenCalled();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.payouts.create).not.toHaveBeenCalled();
      expect(instantWrites()).toEqual([]);
      expect(scenario.writes.filter((w) => w.table === "notifications")).toEqual([]);
    });
  }

  it("an unreadable instant_payouts table does not claim a fee is on its way", async () => {
    scenario.reads.instant_payouts = { error: { message: "boom" } };
    expect((await call({ action: "quote" })).body.error).toBe(BANK_ONLY);
  });
});

describe("a past attempt's owed fee still goes back on this call", () => {
  it("returned once, on the Helpr's own account, under the attempt's fixed key", async () => {
    scenario.reads.instant_payouts = { rows: [owedRow()] };
    const res = await call({ action: "execute" });
    expect(stripeMock.transfers.createReversal).toHaveBeenCalledTimes(1);
    const [tid, , opts] = stripeMock.transfers.createReversal.mock.calls[0];
    expect(tid).toBe("tr_old");
    expect(opts).toEqual({ stripeAccount: "acct_helper", idempotencyKey: "instant-payout-fee-return-ip-0" });
    expect(firstInstantWrite()).toMatchObject({ fee_state: "returned", fee_reversal_id: "trr_1" });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe(BANK_ONLY);
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(stripeMock.payouts.create).not.toHaveBeenCalled();
  });

  it("the fee could not go back: a person is paged and the answer says it is on its way", async () => {
    scenario.reads.instant_payouts = { rows: [owedRow()] };
    stripeMock.transfers.createReversal.mockRejectedValue(new Error("stripe is down"));
    const res = await call({ action: "quote" });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe(`${BANK_ONLY} The fee from your last instant payout is on its way back to you.`);
    const page = (slackAlerts as Array<{ title: string; severity: string; seed?: boolean }>).find((a) => a.title === "Instant-payout fee could not be returned");
    expect(page?.severity).toBe("critical");
    expect(page?.seed).toBe(false);
  });

  // Review of 9c498193ff #4: a test account's money alerts are seed alerts (the digest), never a page.
  // @mutate supabase/functions/instant-payout/index.ts |         client = { stripe: new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" }), seed: mode === "test" }; |         client = { stripe: new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" }), seed: false };
  it("a test account's stuck fee is a seed alert", async () => {
    setEnv({ STRIPE_TEST_SECRET_KEY: "sk_test_tst" });
    scenario.reads.profiles = { rows: [{ user_id: "helper-1", is_seed: true, stripe_account_id: "acct_helper" }] };
    scenario.reads.test_accounts = { rows: [{ user_id: "helper-1" }] };
    scenario.reads.instant_payouts = { rows: [owedRow()] };
    stripeMock.transfers.createReversal.mockRejectedValue(new Error("stripe is down"));
    await call({ action: "quote" });
    const pages = (slackAlerts as Array<{ title: string; seed?: boolean }>).filter((a) => a.title === "Instant-payout fee could not be returned");
    expect(pages).toHaveLength(1);
    expect(pages[0].seed).toBe(true);
  });

  it("the payout went out after all (a stranded row): the fee was earned, nothing goes back", async () => {
    scenario.reads.instant_payouts = { rows: [owedRow()] };
    stripeMock.payouts.list.mockResolvedValue({ data: [{ id: "po_old", status: "paid", metadata: { instant_payout_id: "ip-0" } }] });
    await call({ action: "quote" });
    expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
    // Review of 9c498193ff #5: the row says the payout went, and which one.
    expect(firstInstantWrite()).toMatchObject({ fee_state: "kept", status: "completed", stripe_payout_id: "po_old" });
  });

  // Review of 9c498193ff #2: a reversal made by hand in the dashboard carries no
  // metadata; Stripe refuses a second reversal of a fully reversed transfer.
  // @mutate supabase/functions/_shared/instantPayoutFeeReturn.ts |     if (amount > 0 && (transfer?.amount_reversed ?? 0) >= amount) { |     if (false) {
  it("a reversal made by hand is adopted from Stripe's amount_reversed, never made again", async () => {
    scenario.reads.instant_payouts = { rows: [owedRow()] };
    stripeMock.transfers.listReversals.mockResolvedValue({ data: [{ id: "trr_hand", metadata: {} }] });
    stripeMock.transfers.retrieve.mockResolvedValue({ id: "tr_old", amount: 300, amount_reversed: 300 });
    await call({ action: "quote" });
    expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
    expect(firstInstantWrite()).toMatchObject({ fee_state: "returned", fee_reversal_id: "trr_hand" });
  });

  it("a part reversal by hand is not the whole fee: the rest goes back", async () => {
    scenario.reads.instant_payouts = { rows: [owedRow()] };
    stripeMock.transfers.retrieve.mockResolvedValue({ id: "tr_old", amount: 300, amount_reversed: 100 });
    await call({ action: "quote" });
    expect(stripeMock.transfers.createReversal).toHaveBeenCalledTimes(1);
  });

  it("a reversal Stripe already holds is adopted, never made twice", async () => {
    scenario.reads.instant_payouts = { rows: [owedRow()] };
    stripeMock.transfers.listReversals.mockResolvedValue({ data: [{ id: "trr_old", metadata: { instant_payout_id: "ip-0" } }] });
    await call({ action: "quote" });
    expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
    expect(firstInstantWrite()).toMatchObject({ fee_state: "returned", fee_reversal_id: "trr_old" });
  });

  it("the row was stranded before the fee id was saved: the transfer is found by its attempt id", async () => {
    scenario.reads.instant_payouts = { rows: [owedRow({ fee_state: "attempting", fee_transfer_id: null })] };
    stripeMock.transfers.list.mockResolvedValue({ data: [{ id: "tr_found", metadata: { instant_payout_id: "ip-0" } }] });
    await call({ action: "quote" });
    expect(stripeMock.transfers.createReversal.mock.calls[0][0]).toBe("tr_found");
  });
});
