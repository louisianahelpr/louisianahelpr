/**
 * JOB-379 (owner 2026-12-22): "A tip the bank takes back comes back from the Helpr." Runs the real stripe-webhook.
 *
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts |   if (dispute.status === "won" && !refunded) { |   if (dispute.status === "won") {
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeCreated.ts | if (await tipDisputeOpened( | if (false && await tipDisputeOpened(
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | if (await tipDisputeClosed( | if (false && await tipDisputeClosed(
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts |   await tipRefunded(charge | void (charge
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (live?.status === "won") return true; | void live;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | const back = Math.min(cents, Number(dispute.amount) | const back = Math.max(cents, Number(dispute.amount)
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (row.failure_reason === `${TOLD}${dispute.id}`) { | if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | the page's own key keeps it to one.\n    if (live?.status === "lost") await | the page's own key keeps it to one.\n    if (false) await
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | open that transfer's reversals in Stripe first, and reverse by hand only what is still missing of the ${bankTook}c. | Reverse the other ${bankTook - here}c by hand in Stripe.
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | // A win that landed first closed the row ('kept'), and the retry then stops at "won": nobody else would notice.\n    await postSlackOpsAlert({ | void ({
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (!moved && (tip.payment_status === "paid" \|\| fresh)) { | if (!moved) {
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (!moved && (tip.payment_status === "paid" \|\| fresh)) { | if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | .update({ failure_reason: `${TOLD}${dispute.id}`, | .update({
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (row) row = await withHandReversal(ctx, row);\n    if (row?.status | if (row?.status
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | list.data.filter((r) => !r.source_refund) | list.data
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (!Array.isArray(list?.data) \|\| list.has_more) throw | if (false) throw
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | { amount: cents - already, | { amount: cents,
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts |     if (already < cents) { | {
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | reversal_id: reversalId, amount_cents: Math.max(cents, already), updated_at | reversal_id: reversalId, updated_at
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (await pageAfterLoss(ctx, tip, row, dispute)) return true; | void 0;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (row.status === "repaid") next.amount_cents = cents; | if (row.status === "repaid") void 0;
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
    dispute("charge.dispute.funds_withdrawn", "needs_response"); tip("disputed"); row({ reversal_id: "trr_1", failure_reason: "tip_dispute_told:dp_1" });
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

  // The Dashboard's own reversal: no metadata. source_refund marks one a refund made.
  const reversals = (data: unknown[], has_more = false) => stripeMock.transfers.listReversals.mockResolvedValue({ data, has_more });
  const byHand = (amount: number, over: Record<string, unknown> = {}) => ({ id: "trr_hand", amount, metadata: {}, source_refund: null, ...over });

  it("Stripe refused, a person reversed it, and we won: the Helpr is paid exactly what came back", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "won"); tip("paid"); row({ amount_cents: 1500 }); reversals([byHand(900), byHand(300, { id: "trr_hand2" })]);
    expect((await post(fn)).status).toBe(200);
    const [recorded, queued] = writes("tip_hold_redrives", "update");
    expect(recorded).toMatchObject({ reversal_id: "trr_hand", amount_cents: 1200 });
    expect(queued).toMatchObject({ status: "reversed" });
    expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
  });

  it("won with only a refund's reversal on the transfer: that money went to the customer, so nothing is sent", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "won"); tip("paid"); row({ amount_cents: 1500 }); reversals([byHand(1500, { source_refund: "re_1" })]);
    await post(fn);
    expect(writes("tip_hold_redrives", "update").map((w) => w.status)).toEqual(["kept"]);
    expect(JSON.stringify(alerts())).toContain("Do not reverse it by hand now");
  });

  it.each([
    ["does not answer", () => stripeMock.transfers.listReversals.mockRejectedValue(new Error("down"))],
    ["has more than one page", () => reversals([], true)],
    ["answers without a list", () => stripeMock.transfers.listReversals.mockResolvedValue({})],
    ["gives no amount", () => reversals([{ id: "trr_x" }])],
  ])("won, and Stripe %s about the reversals: nothing is decided and the event is retried", async (_why, broken) => {
    const fn = await load();
    dispute("charge.dispute.closed", "won"); tip("paid"); row({ amount_cents: 1500 }); broken();
    expect((await post(fn)).status).toBeGreaterThanOrEqual(500);
    expect(writes("tip_hold_redrives", "update")).toEqual([]);
    expect(writes("tips", "update")).toEqual([]);
  });

  it("a repeat event after a person reversed it, all or part: only the rest is taken", async () => {
    const fn = await load();
    dispute("charge.dispute.funds_withdrawn", "needs_response"); tip("paid"); row({ amount_cents: 1500 }); reversals([byHand(1500)]);
    await post(fn);
    expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
    expect(writes("tip_hold_redrives", "update")[0]).toMatchObject({ reversal_id: "trr_hand", amount_cents: 1500 });
    row({ amount_cents: 1500 }); reversals([byHand(600)]);
    await post(fn);
    expect(stripeMock.transfers.createReversal.mock.calls).toEqual([["tr_1", expect.objectContaining({ amount: 900 }), { idempotencyKey: "tip-dispute-reverse-tip-1-tr_1-after-600" }]]);
  });

  it("lost while the Helpr still has it: ops is told to reverse it; reversed by hand already: nothing to do", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "lost"); tip("paid"); row({ amount_cents: 1500 });
    await post(fn);
    expect(alerts().map((a) => a.title).filter((t) => /^Tip /.test(t))).toEqual(["Tip chargeback lost: the Helpr still has the tip"]);
    slackAlerts.length = 0; reversals([byHand(1500)]);
    await post(fn);
    expect(alerts().map((a) => a.title).filter((t) => /^Tip /.test(t))).toEqual(["Tip chargeback lost"]);
  });

  it("lost while our own take-back may still be retrying: ops is told to look at the reversals first, not to reverse a set amount", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "lost"); tip("paid"); row({ amount_cents: 1500 }); reversals([byHand(500)]);
    await post(fn);
    const page = (slackAlerts as Array<{ title: string; message: string }>).find((a) => a.title === "Tip chargeback lost: the Helpr still has the tip");
    expect(page?.message).toContain("only 500c came back from the Helpr's transfer tr_1 when we looked");
    expect(page?.message).toContain("open that transfer's reversals in Stripe first, and reverse by hand only what is still missing of the 1500c");
  });

  it("the run that told the Helpr died before its page about the loss: the retry pages, and tells nobody twice", async () => {
    const fn = await load();
    stripeMock.disputes.list.mockResolvedValue({ data: [{ id: "dp_1", status: "lost" }] });
    dispute("charge.dispute.created", "needs_response", { amount: 500 }); tip("disputed");
    row({ status: "cancelled", transfer_id: null, amount_cents: 1500, failure_reason: "tip_dispute_told:dp_1" });
    scenario.writeSelectRows["tips:update"] = [];
    expect((await post(fn)).status).toBe(200);
    expect(alerts().map((a) => a.title).filter((t) => /^Tip /.test(t))).toEqual(["Tip chargeback lost: the Helpr is still owed part of the tip"]);
    expect(writes("notifications", "insert")).toEqual([]);
  });

  it.each([
    ["a win closed the row first", { rows: [] }, "matched 0 rows"],
    ["the write failed", { error: { message: "db down" } }, "db down"],
  ])("taken back but not recorded (%s): ops is told which tip, transfer, reversal and cents, and the event is retried", async (_why, result, words) => {
    const fn = await load();
    dispute("charge.dispute.created", "needs_response"); tip(); row(null);
    scenario.writeOverrides = [{ table: "tip_hold_redrives", op: "update", when: (p) => "reversal_id" in p, ...result }];
    expect((await post(fn)).status).toBe(500);
    const page = (slackAlerts as Array<{ title: string }>).find((a) => a.title === "Tip chargeback: the tip was taken back but that was not recorded");
    expect(page).toMatchObject({
      severity: "critical", message: expect.stringContaining(words),
      fields: { tip_id: "tip-1", "Transfer ID": "tr_1", "Reversal ID": "trr_1", amount_cents: 1500 },
    });
  });

  it("a run that died before telling anyone is finished by the retry, once", async () => {
    const fn = await load();
    dispute("charge.dispute.created", "needs_response"); tip("disputed");
    row({ reversal_id: "trr_1", failure_reason: "tip_dispute", updated_at: new Date(Date.now() - 300_000).toISOString() });
    scenario.writeSelectRows["tips:update"] = [];
    expect((await post(fn)).status).toBe(200);
    expect(JSON.stringify(alerts())).toContain("Answer the dispute in Stripe");
    expect(writes("notifications", "insert").flat()).toHaveLength(1);
    expect(writes("tip_hold_redrives", "update")).toEqual([expect.objectContaining({ failure_reason: "tip_dispute_told:dp_1" })]);
  });

  it.each([
    ["the other event of the pair is telling them this second", "disputed", new Date().toISOString()],
    ["another run moved the tip after we read it", "paid", null],
  ])("%s: this one says nothing and is retried", async (_why, state, updated_at) => {
    const fn = await load();
    dispute("charge.dispute.funds_withdrawn", "needs_response"); tip(state); row({ reversal_id: "trr_1", updated_at });
    scenario.writeSelectRows["tips:update"] = [];
    expect((await post(fn)).status).toBeGreaterThanOrEqual(500);
    expect(writes("notifications", "insert")).toEqual([]);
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
