/**
 * OWN-8 (owner 2026-12-11): a bank transfer is free at $100 or more; under $100
 * it is $2.25, or the member waits. Behind bank_transfer_fee (OFF).
 *
 * What this proves, on the real function with a fake Stripe and database:
 *   - the switch: off means nothing is read or moved;
 *   - the amounts are the server's, from the live balance, and shown before a send;
 *   - the fee is taken once, keyed on the attempt, before the payout, and only under $100;
 *   - a payout that fails after the fee gives the fee back; a fee that cannot be
 *     taken sends nothing; a balance that moved since the quote sends nothing;
 *   - a second send while one is pending takes no fee;
 *   - sending needs the current Terms; quoting does not;
 *   - the payout is standard: there is no instant option.
 */
// @mutate supabase/functions/_shared/bankTransferFee.ts | export const BANK_TRANSFER_FREE_FROM_CENTS = 10_000; | export const BANK_TRANSFER_FREE_FROM_CENTS = 20_000;
// @mutate supabase/functions/_shared/bankTransferSend.ts | { stripeAccount, idempotencyKey: `bank-transfer-fee-${row.id}` }, | { stripeAccount },
// @mutate supabase/functions/_shared/bankTransferSend.ts |       ? await giveFeeBack(deps, row, stripeAccount, quote.feeCents, feeTransferId, msg, helperId)\n      : "none"; |       ? "none"\n      : "none";
// @mutate supabase/functions/_shared/bankTransferSend.ts |   if (args.confirmedGrossCents !== null && args.confirmedGrossCents !== quote.grossCents) { |   if (false) {
// @mutate supabase/functions/_shared/bankTransferSend.ts | unknown ? "pending" : "none"; | unknown ? await giveFeeBack(deps, row, stripeAccount, quote.feeCents, null, msg, helperId) : "none";
// @mutate supabase/functions/send-to-bank/index.ts |     if (!(await featureEnabledForUser(supabaseAdmin, BANK_TRANSFER_FEE_SWITCH, user))) { |     if (false) {
// @mutate supabase/functions/send-to-bank/index.ts |     const staleTerms = await refuseStaleTerms(supabaseAdmin, user, corsHeaders); |     const staleTerms = null;
// @mutate supabase/functions/_shared/bankTransferSend.ts |         method: "standard", |         method: "instant",
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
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
const balance = (cents: number) => stripeMock.balance.retrieve.mockResolvedValue({ available: [{ currency: "usd", amount: cents }] });
const rows = () => scenario.writes.filter((w) => w.table === "instant_payouts");
const stripeWrites = () =>
  stripeMock.transfers.create.mock.calls.length + stripeMock.payouts.create.mock.calls.length + stripeMock.transfers.createReversal.mock.calls.length;

beforeEach(async () => {
  resetEnv(); resetSupabaseMock(); resetSharedMocks(); resetStripeMock();
  setEnv({
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    SECRET_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_bank",
  });
  scenario.authUser = { id: "member-1", email: "m@example.com" };
  scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member" }] };
  scenario.reads.instant_payouts = { rows: [] };
  scenario.rpc.feature_enabled_for_user = true;
  scenario.rpc.terms_accepted_is_current = true;
  scenario.rpc.payout_waits_on_identity = false;
  scenario.writeSelectRows["instant_payouts:insert"] = [{ id: "bt-1", created_at: "2026-12-11T20:00:00Z" }];
  stripeMock.accounts.retrieve.mockImplementation(async (id?: string) => (id ? { id, payouts_enabled: true } : { id: "acct_platform" }));
  stripeMock.transfers.create.mockResolvedValue({ id: "tr_fee" });
  stripeMock.payouts.create.mockResolvedValue({ id: "po_1", arrival_date: 1_797_100_000 });
  stripeMock.transfers.createReversal.mockResolvedValue({ id: "trr_1" });
  fn = await loadEdgeFunction("send-to-bank");
});

describe("the switch", () => {
  it("off: refused before anything is read or moved", async () => {
    scenario.rpc.feature_enabled_for_user = false;
    for (const body of [{ action: "quote" }, { action: "send", gross_cents: 5000 }]) {
      const res = await call(body);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("bank_transfer_off");
    }
    expect(stripeMock.balance.retrieve).not.toHaveBeenCalled();
    expect(stripeWrites()).toBe(0);
    expect(rows()).toEqual([]);
  });
});

describe("the quote: what a send would cost and deliver, before the member confirms", () => {
  it("under $100: $2.25, and the rest reaches the bank", async () => {
    balance(4_000);
    expect((await call({ action: "quote" })).body).toEqual({ gross_cents: 4_000, fee_cents: 225, net_cents: 3_775, sendable: true, reason: "ok" });
  });

  it("$100.00 exactly and above: free", async () => {
    balance(10_000);
    expect((await call({ action: "quote" })).body).toMatchObject({ fee_cents: 0, net_cents: 10_000, sendable: true });
    balance(9_999);
    expect((await call({ action: "quote" })).body).toMatchObject({ fee_cents: 225, net_cents: 9_774 });
  });

  it("too small to send with the fee: not sendable, nothing moved", async () => {
    balance(300);
    expect((await call({ action: "quote" })).body).toMatchObject({ sendable: false, reason: "too_small", net_cents: 0 });
    expect(stripeWrites()).toBe(0);
  });

  it("a quote needs no Terms acceptance and moves nothing", async () => {
    scenario.rpc.terms_accepted_is_current = false;
    balance(4_000);
    expect((await call({ action: "quote" })).status).toBe(200);
    expect(stripeWrites()).toBe(0);
    expect(rows()).toEqual([]);
  });
});

describe("a send", () => {
  it("under $100: the fee once, from the member's account, keyed on the attempt, then a STANDARD payout of the rest", async () => {
    balance(4_000);
    const res = await call({ action: "send", gross_cents: 4_000 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ sent: true, gross_cents: 4_000, fee_cents: 225, net_cents: 3_775 });
    expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
    const [feeArgs, feeOpts] = stripeMock.transfers.create.mock.calls[0];
    expect(feeArgs).toMatchObject({ amount: 225, currency: "usd", destination: "acct_platform", metadata: { instant_payout_id: "bt-1" } });
    expect(feeOpts).toEqual({ stripeAccount: "acct_member", idempotencyKey: "bank-transfer-fee-bt-1" });
    expect(stripeMock.payouts.create).toHaveBeenCalledTimes(1);
    const [poArgs, poOpts] = stripeMock.payouts.create.mock.calls[0];
    expect(poArgs).toMatchObject({ amount: 3_775, currency: "usd", method: "standard" });
    expect(poOpts).toEqual({ stripeAccount: "acct_member", idempotencyKey: "bank-transfer-payout-bt-1" });
    // The fee went before the payout.
    expect(stripeMock.transfers.create.mock.invocationCallOrder[0]).toBeLessThan(stripeMock.payouts.create.mock.invocationCallOrder[0]);
    expect(rows()[0].payload).toMatchObject({ kind: "bank", gross_amount: 40, fee_amount: 2.25, net_amount: 37.75, status: "pending", fee_state: "attempting" });
    expect(rows().some((w) => (w.payload as Record<string, unknown>).status === "completed" && (w.payload as Record<string, unknown>).fee_state === "kept")).toBe(true);
  });

  it("$100 or more: no fee at all, the whole balance goes", async () => {
    balance(12_345);
    const res = await call({ action: "send", gross_cents: 12_345 });
    expect(res.body).toMatchObject({ sent: true, fee_cents: 0, net_cents: 12_345 });
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(stripeMock.payouts.create.mock.calls[0][0]).toMatchObject({ amount: 12_345, method: "standard" });
    expect(rows()[0].payload).toMatchObject({ fee_amount: 0, fee_state: "none" });
  });

  it("the balance moved since the quote: nothing is recorded or moved", async () => {
    balance(6_000);
    const res = await call({ action: "send", gross_cents: 5_000 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("balance_changed");
    expect(stripeWrites()).toBe(0);
    expect(rows()).toEqual([]);
  });

  it("a send with no confirmed amount is refused", async () => {
    balance(6_000);
    expect((await call({ action: "send" })).body.code).toBe("balance_changed");
    expect(stripeWrites()).toBe(0);
  });

  it("the payout fails after the fee: the fee goes straight back, once, and the member is told", async () => {
    balance(4_000);
    stripeMock.payouts.create.mockRejectedValue(Object.assign(new Error("bank closed"), { type: "StripeInvalidRequestError", statusCode: 400 }));
    stripeMock.payouts.list.mockResolvedValue({ data: [] });
    stripeMock.transfers.listReversals.mockResolvedValue({ data: [] });
    stripeMock.transfers.retrieve.mockResolvedValue({ id: "tr_fee", amount: 225, amount_reversed: 0 });
    const res = await call({ action: "send", gross_cents: 4_000 });
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({ code: "send_failed", fee: "returned" });
    expect(stripeMock.transfers.createReversal).toHaveBeenCalledTimes(1);
    expect(stripeMock.transfers.createReversal.mock.calls[0][0]).toBe("tr_fee");
    expect(stripeMock.transfers.createReversal.mock.calls[0][2]).toEqual({ stripeAccount: "acct_member", idempotencyKey: "instant-payout-fee-return-bt-1" });
    expect(rows().some((w) => (w.payload as Record<string, unknown>).fee_state === "returned")).toBe(true);
  });

  it("the fee is refused by Stripe: no payout is made", async () => {
    balance(4_000);
    stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("insufficient funds"), { type: "StripeInvalidRequestError", statusCode: 400 }));
    const res = await call({ action: "send", gross_cents: 4_000 });
    expect(res.status).toBe(502);
    expect(stripeMock.payouts.create).not.toHaveBeenCalled();
    expect(rows().some((w) => (w.payload as Record<string, unknown>).fee_state === "not_taken")).toBe(true);
  });

  it("the fee call's result is unknown: nothing is sent, nothing is looked up now, the hourly run returns it", async () => {
    balance(4_000);
    stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("socket hang up"), { type: "StripeConnectionError" }));
    const res = await call({ action: "send", gross_cents: 4_000 });
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({ code: "send_failed", fee: "pending" });
    expect(stripeMock.payouts.create).not.toHaveBeenCalled();
    expect(stripeMock.transfers.list).not.toHaveBeenCalled();
    expect(rows().some((w) => (w.payload as Record<string, unknown>).fee_state === "not_taken")).toBe(false);
    expect(rows().some((w) => (w.payload as Record<string, unknown>).fee_state === "attempting" && (w.payload as Record<string, unknown>).status === "failed")).toBe(true);
  });

  it("a second send while one is pending: refused by the database, no fee", async () => {
    balance(4_000);
    scenario.writeOverrides = [{ table: "instant_payouts", op: "insert", when: () => true, error: { message: "duplicate key", code: "23505" } }];
    const res = await call({ action: "send", gross_cents: 4_000 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("already_sending");
    expect(stripeWrites()).toBe(0);
  });

  it("a send needs the current Terms", async () => {
    scenario.rpc.terms_accepted_is_current = false;
    balance(4_000);
    const res = await call({ action: "send", gross_cents: 4_000 });
    expect(res.status).toBe(403);
    expect(stripeWrites()).toBe(0);
    expect(rows()).toEqual([]);
  });

  it("a held member is sent nothing", async () => {
    scenario.reads.payout_holds = { rows: [{ helper_id: "member-1", reason: "review", denied_at: null, released_at: null }] };
    balance(4_000);
    const res = await call({ action: "send", gross_cents: 4_000 });
    expect(res.status).toBe(409);
    expect(stripeWrites()).toBe(0);
  });

  it("an account Stripe cannot pay out to yet: no fee is taken", async () => {
    stripeMock.accounts.retrieve.mockImplementation(async (id?: string) => (id ? { id, payouts_enabled: false } : { id: "acct_platform" }));
    balance(4_000);
    const res = await call({ action: "send", gross_cents: 4_000 });
    expect(res.body.code).toBe("payouts_not_enabled");
    expect(stripeWrites()).toBe(0);
  });
});
