/**
 * JOB-379 (owner 2026-12-22): "A tip the bank takes back comes back from the Helpr." Runs the real stripe-webhook.
 *
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts |   if (dispute.status === "won" && !refunded) { |   if (dispute.status === "won") {
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeCreated.ts | if (await tipDisputeOpened( | if (false && await tipDisputeOpened(
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | if (await tipDisputeClosed( | if (false && await tipDisputeClosed(
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts |   await tipRefunded(charge | void (charge
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (live?.status === "won") return true; | void live;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | const back = Math.min(cents, Number(dispute.amount) | const back = Math.max(cents, Number(dispute.amount)
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (!left && !(await moveTip(supabase, tip, "paid", "disputed"))) return true; | if (!left) await moveTip(supabase, tip, "paid", "disputed");
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | ? { amount_cents: cents } : {} | ? {} : {}
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | !!row.reversal_id; | true;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | const owedAgain = !row.transfer_id | const owedAgain = false && !row.transfer_id
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | message: row.transfer_id | message: true
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | title: row && !row.transfer_id | title: false
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | message: row && !row.transfer_id | message: false
 * @mutate supabase/functions/_shared/heldTipRepay.ts | ${takenBack ? `-${takenBack}` : ""} | ${""}
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { slackAlerts, resetSharedMocks } from "./mocks/shared";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";

async function load(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
  });
  return loadEdgeFunction("stripe-webhook");
}
const post = (fn: EdgeHarness) =>
  fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
const dispute = (type: string, status: string, over: Record<string, unknown> = {}) =>
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({
    id: `evt_${type}_${status}`, type,
    data: { object: { id: "dp_1", status, amount: 1500, reason: "fraudulent", payment_intent: "pi_tip", charge: "ch_tip", ...over } },
  });
const tip = (payment_status = "paid") => {
  scenario.reads.tips = { rows: [{ id: "tip-1", job_id: "job-1", tipper_id: "u-c", helper_id: "u-h", amount: 15, payment_status, stripe_payment_intent_id: "pi_tip" }] };
};
const row = (over: Record<string, unknown> | null) => {
  scenario.reads.tip_hold_redrives = { rows: over ? [{ tip_id: "tip-1", status: "cancelled", transfer_id: "tr_1", reversal_id: null, repay_transfer_id: null, ...over }] : [] };
};
const writes = (table: string, op: string) => scenario.writes.filter((w) => w.table === table && w.op === op).map((w) => w.payload as Record<string, unknown>);
/** The one write a tip gets when its state changes. */
const tipTo = (payment_status: string) => [{ payment_status }];
const alerts = () => slackAlerts as Array<{ severity?: string; title: string }>;

describe("a tip's chargeback (JOB-379)", () => {
  beforeEach(() => {
    resetEnv(); resetStripeMock(); resetSupabaseMock(); resetSharedMocks();
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_tip", livemode: false, latest_charge: { id: "ch_tip", transfer: "tr_1" } });
    stripeMock.transfers.createReversal.mockResolvedValue({ id: "trr_1" });
    scenario.writeSelectRows["tips:update"] = [{ id: "tip-1" }];
    scenario.writeSelectRows["tip_hold_redrives:update"] = [{ tip_id: "tip-1" }];
  });

  it("takes the tip back from the Helpr once, records it, tells the Helpr, and leaves the job alone", async () => {
    const fn = await load();
    dispute("charge.dispute.created", "needs_response"); tip(); row(null);
    expect((await post(fn)).status).toBe(200);
    expect(writes("tip_hold_redrives", "insert")[0]).toMatchObject({ tip_id: "tip-1", transfer_id: "tr_1", status: "cancelled", amount_cents: 1500 });
    expect(stripeMock.transfers.createReversal).toHaveBeenCalledTimes(1);
    expect(stripeMock.transfers.createReversal).toHaveBeenCalledWith("tr_1",
      expect.objectContaining({ amount: 1500 }), { idempotencyKey: "tip-dispute-reverse-tip-1-tr_1" });
    expect(writes("tips", "update")).toEqual(tipTo("disputed"));
    expect(writes("notifications", "insert").flat()).toContainEqual(expect.objectContaining({ user_id: "u-h", type: "financial_alerts", message: expect.stringContaining("so the tip came out of your balance") }));
    expect(writes("jobs", "update")).toEqual([]);
  });

  it("a partial dispute takes back no more than the bank did", async () => {
    const fn = await load();
    dispute("charge.dispute.created", "needs_response", { amount: 500 }); tip(); row(null);
    await post(fn);
    expect(stripeMock.transfers.createReversal.mock.calls[0][1].amount).toBe(500);
  });

  it("a redelivery finds the reversal, does not reverse again and tells nobody twice", async () => {
    const fn = await load();
    dispute("charge.dispute.funds_withdrawn", "needs_response"); tip("disputed"); row({ reversal_id: "trr_1" });
    scenario.writeSelectRows["tips:update"] = [];
    expect((await post(fn)).status).toBe(200);
    expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
    expect(writes("notifications", "insert")).toEqual([]);
  });

  it("a tip waiting for a bank has no transfer: it is stopped, nothing is reversed", async () => {
    const fn = await load();
    dispute("charge.dispute.created", "needs_response"); tip(); row({ status: "reversed", transfer_id: null });
    await post(fn);
    expect(writes("tip_hold_redrives", "update")[0]).toMatchObject({ status: "cancelled" });
    expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
    expect(writes("tips", "update")).toEqual(tipTo("disputed"));
    // It was never in their balance, so the notice must not say it came out of it.
    const said = String((writes("notifications", "insert").flat()[0] as { message?: string }).message);
    expect(said).toContain("nothing came out of your balance");
    expect(noticeInSpanish(said)).toContain("no se descontó nada de su saldo");
  });

  it("a tip sent a second time is taken back from its NEW transfer", async () => {
    const fn = await load();
    dispute("charge.dispute.created", "needs_response", { amount: 500 }); tip();
    row({ status: "repaid", reversal_id: "trr_old", repay_transfer_id: "tr_2" });
    await post(fn);
    expect(stripeMock.transfers.createReversal.mock.calls[0][0]).toBe("tr_2");
    // Only 500c came back, so only 500c can be sent again if we win.
    expect(writes("tip_hold_redrives", "update")[0]).toMatchObject({ status: "cancelled", amount_cents: 500 });
  });

  it("an inquiry, and a late replay of a dispute we won, take nothing", async () => {
    const fn = await load();
    dispute("charge.dispute.created", "warning_needs_response"); tip(); row(null);
    await post(fn);
    dispute("charge.dispute.created", "needs_response");
    stripeMock.disputes.list.mockResolvedValue({ data: [{ id: "dp_1", status: "won" }] });
    await post(fn);
    expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
    expect(writes("tips", "update")).toEqual([]);
  });

  it("Stripe refusing for good pages a person and leaves the tip 'paid'; anything else is retried", async () => {
    const fn = await load();
    dispute("charge.dispute.created", "needs_response"); tip(); row(null);
    stripeMock.transfers.createReversal.mockRejectedValueOnce(Object.assign(new Error("no"), { type: "StripeInvalidRequestError" }));
    expect((await post(fn)).status).toBe(200);
    expect(alerts().find((a) => /could NOT be taken back/.test(a.title))?.severity).toBe("critical");
    expect(writes("tips", "update")).toEqual([]);
    stripeMock.transfers.createReversal.mockRejectedValueOnce(Object.assign(new Error("down"), { type: "StripeAPIError" }));
    expect((await post(fn)).status).toBeGreaterThanOrEqual(500);
  });

  it("won: the tip is lined up to be sent again and the Helpr hears it; lost: it stays taken back", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "won"); tip("disputed"); row({ reversal_id: "trr_1" });
    expect((await post(fn)).status).toBe(200);
    expect(writes("tip_hold_redrives", "update")[0]).toMatchObject({ status: "reversed" });
    expect(writes("tips", "update")).toEqual([{ payment_status: "paid" }]);
    expect(writes("notifications", "insert").flat()).toHaveLength(1);
    scenario.writes.length = 0;
    dispute("charge.dispute.closed", "lost");
    await post(fn);
    expect(writes("tips", "update")).toEqual([]);
    expect(writes("jobs", "update")).toEqual([]);
  });

  it("won: a tip never sent waits for the bank again; one Stripe would not take back is not sent twice", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "won"); tip("disputed"); row({ transfer_id: null });
    await post(fn);
    expect(writes("tip_hold_redrives", "update")[0]).toMatchObject({ status: "reversed" });
    const told = writes("notifications", "insert").flat()[0] as { title: string; message: string };
    expect(told.title).toMatch(/^You still get your \$15\.00 tip from /);
    expect(told.message).toBe("The bank decided the payment was fair, so we will send you the tip.");
    for (const en of ["You still get your $15.00 tip from Sam", told.message]) expect(noticeInSpanish(en)).not.toBe(en);
    scenario.writes.length = 0;
    tip("paid"); row({ transfer_id: "tr_1", reversal_id: null });
    await post(fn);
    expect(writes("tip_hold_redrives", "update")[0]).toMatchObject({ status: "kept" });
  });

  it("a tip refunded by hand while it waited is marked refunded and never sent", async () => {
    const fn = await load();
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: "evt_r", type: "charge.refunded",
      data: { object: { id: "ch_tip", payment_intent: "pi_tip", amount: 1500, amount_refunded: 1500, refunded: true, livemode: false, refunds: { data: [{ id: "re_1", status: "succeeded", amount: 1500 }] } } },
    });
    tip(); row({ status: "reversed", transfer_id: null });
    expect((await post(fn)).status).toBe(200);
    expect(writes("tip_hold_redrives", "update")[0]).toMatchObject({ status: "cancelled" });
    expect(writes("tips", "update")).toEqual([{ payment_status: "refunded" }]);
  });

  it("a refunded tip whose dispute is then won is still never sent", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "won"); tip("refunded"); row({ transfer_id: null });
    expect((await post(fn)).status).toBe(200);
    expect(writes("tip_hold_redrives", "update")).toEqual([]);
    expect(writes("tips", "update")).toEqual([]);
    expect(JSON.stringify(alerts())).toContain("already refunded to the customer");
  });

  it("a second re-payment gets its own key, and both notices have Spanish", () => {
    expect(readFileSync("supabase/functions/_shared/heldTipRepay.ts", "utf8")).toContain('${takenBack ? `-${takenBack}` : ""}');
    for (const en of ["Your $15.00 tip from Sam was taken back", "You get your $15.00 tip from Sam back"]) expect(noticeInSpanish(en)).not.toBe(en);
  });
});
