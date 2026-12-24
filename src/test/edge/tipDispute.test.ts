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
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (cents <= 0) await moveRow(supabase, row, { status: "cancelled" }, row.updated_at); | if (false) void 0;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | else if (cents < (row.amount_cents ?? Infinity)) await moveRow( | else if (false) await moveRow(
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | await moveRow(supabase, row, { amount_cents: cents }, row.updated_at); | await moveRow(supabase, row, { amount_cents: cents });
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (row?.status === "repaying" \|\| row?.status === "owed") throw new Error(`tip ${tip.id} is mid-way ('${row.status}'); retry the refund`); | void 0;
 * @mutate supabase/functions/_shared/tipLeftToSend.ts | if (!charge \|\| typeof charge !== "object") throw | if (false) throw
 * @mutate supabase/functions/_shared/tipLeftToSend.ts | if (tipLeft >= tip.cents) return | if (false) return
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | const { send: cents, tipLeft } = await leftToSend(ctx, tip, row, piId); | const cents = row.amount_cents ?? 0, tipLeft = cents;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | told = Math.min(tipLeft, cents); | void tipLeft;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | { amount_cents: cents } : {}) }, seen); | { amount_cents: cents } : {}) });
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | nothingLeft = cents <= 0; | nothingLeft = false;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | "paid", fromRow) && !nothingLeft) { | "paid", fromRow)) {
 * @mutate supabase/functions/_shared/tipLeftToSend.ts | new Set([own, ... | new Set([...
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | transferIds: [row.transfer_id,  | transferIds: [
 * @mutate supabase/functions/_shared/tipLeftToSend.ts | (t.amount_reversed ?? 0) - feeOurs | (t.amount_reversed ?? 0)
 * @mutate supabase/functions/_shared/tipLeftToSend.ts | (charge.application_fee_amount ?? 0) - (fee?.amount_refunded ?? 0) | (charge.application_fee_amount ?? 0)
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | await moveRow(supabase, now, {}); | void now;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | \|\| await moveTip(supabase, tip, "disputed", "refunded"); | ;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (!moved && (tip.payment_status === "paid" \|\| tip.payment_status === "disputed")) throw | if (false) throw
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
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_tip", status: "succeeded", livemode: false, latest_charge: { id: "ch_tip", transfer: "tr_1" } });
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

  // Gaps 1-5 (round 4): never more to the Helpr than what refunds leave. 1580 charged for a 1500 tip; a refund uses up the 80 fee first.
  const paidCharge = (amount_refunded: number, over: Record<string, unknown> = {}) =>
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_tip", status: "succeeded", livemode: false, latest_charge: { id: "ch_tip", transfer: null, amount: 1580, amount_refunded, ...over } });
  const refund = (cents: number, full = false) => stripeMock.webhooks.constructEventAsync.mockResolvedValue({
    id: `evt_r_${cents}`, type: "charge.refunded",
    data: { object: { id: "ch_tip", payment_intent: "pi_tip", amount: 1580, amount_refunded: cents, refunded: full, livemode: false, refunds: { data: [{ id: "re_1", status: "succeeded", amount: cents }] } } },
  });
  const rowMoves = () => scenario.writes.filter((w) => w.table === "tip_hold_redrives" && w.op === "update");
  const T0 = "2026-12-20T10:00:00.000Z";

  it.each([
    ["400 of 1580 leaves 1180", 1500, 400, 1180],
    ["only the fee: the tip is whole", 1500, 80, undefined],
    ["a row that already says less is not raised (redelivery)", 1100, 400, undefined],
    ["the event is older than Stripe's own total: Stripe's total counts", 1500, 900, 680],
  ])("part refund of a tip waiting to be sent: %s", async (_why, was, refunded, lowered) => {
    const fn = await load();
    paidCharge(refunded); refund(Math.min(refunded, 400)); tip(); row({ status: "reversed", transfer_id: null, amount_cents: was, updated_at: T0 });
    expect((await post(fn)).status).toBe(200);
    expect(rowMoves().map((w) => (w.payload as Record<string, unknown>).amount_cents)).toEqual(lowered ? [lowered] : []);
    // Only over the row we read: a newer refund's lower number is never overwritten.
    if (lowered) expect(rowMoves()[0].filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ column: "status", value: "reversed" }), expect.objectContaining({ column: "updated_at", value: T0 })]));
    expect(writes("tips", "update")).toEqual([]);
  });

  it("a part refund when the Helpr already holds all that is left stops the re-send", async () => {
    const fn = await load();
    // The bank took 700 of 1500 back, so the Helpr still holds 800; 900 refunded leaves 680.
    paidCharge(900, { transfer: "tr_1", application_fee_amount: 80 }); refund(900); tip(); row({ status: "reversed", reversal_id: "trr_1", amount_cents: 700 });
    stripeMock.transfers.retrieve.mockResolvedValue({ id: "tr_1", amount: 1580, amount_reversed: 700 });
    expect((await post(fn)).status).toBe(200);
    expect(writes("tip_hold_redrives", "update")).toEqual([expect.objectContaining({ status: "cancelled" })]);
  });

  it.each(["owed", "repaying"])("a part refund while the tip is '%s' is retried by Stripe", async (status) => {
    const fn = await load();
    paidCharge(400); refund(400); tip(); row({ status, amount_cents: 1500 });
    expect((await post(fn)).status).toBe(500);
    expect(rowMoves()).toEqual([]);
  });

  it("a part refund that Stripe will not confirm is retried, never guessed", async () => {
    const fn = await load();
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_tip", status: "succeeded", livemode: false, latest_charge: null });
    refund(400); tip(); row({ status: "reversed", transfer_id: null, amount_cents: 1500 });
    expect((await post(fn)).status).toBe(500);
    expect(rowMoves()).toEqual([]);
  });

  it.each([
    ["taken back by a payout hold, then part refunded: less is sent", 1500, 400, 1500, 0, 1180, 1180],
    ["the whole transfer came back, our fee with it: the fee is theirs again", 1580, 400, 1580, 0, 1260, 1180],
    ["the fee we kept is not money the Helpr holds", 1500, 80, 1500, 0, undefined, 1500],
    ["the fee was given back to them, so they do hold it", 1500, 400, 1500, 80, 1100, 1100],
    ["only part was taken back: what they kept counts", 700, 500, 700, 0, 280, 280],
  ])("won after a part refund: %s", async (_why, stored, refunded, amount_reversed, feeBack, sent, told) => {
    const fn = await load();
    paidCharge(refunded, { transfer: "tr_1", application_fee_amount: 80, application_fee: { id: "fee_1", amount_refunded: feeBack } });
    stripeMock.transfers.retrieve.mockResolvedValue({ id: "tr_1", amount: 1580, amount_reversed });
    dispute("charge.dispute.closed", "won"); tip("disputed"); row({ reversal_id: "trr_1", amount_cents: stored, updated_at: T0 });
    expect((await post(fn)).status).toBe(200);
    const [move] = rowMoves();
    expect(move.payload).toMatchObject({ status: "reversed" });
    expect((move.payload as Record<string, unknown>).amount_cents).toBe(sent);
    // The Helpr is told what they get, not the tip as it once was.
    expect(JSON.stringify(writes("notifications", "insert"))).toContain(`$${(told / 100).toFixed(2)} tip`);
    // A refund that lands between the look at Stripe and this write touches the row, so the win is retried.
    expect(move.filters).toContainEqual(expect.objectContaining({ column: "updated_at", value: T0 }));
  });

  it.each([
    ["the re-sent tip came back whole", 700, 700, 280],
    ["200 of the re-sent tip is still with the Helpr", 500, 500, 80],
  ])("won after a part refund with a re-sent tip, both transfers count: %s", async (_why, stored, back, sent) => {
    const fn = await load();
    paidCharge(500, { transfer: "tr_1", application_fee_amount: 80 });
    stripeMock.transfers.retrieve.mockImplementation(async (id: string) =>
      id === "tr_1" ? { id, amount: 1580, amount_reversed: 700 } : { id, amount: 700, amount_reversed: back });
    dispute("charge.dispute.closed", "won"); tip("disputed"); row({ transfer_id: "tr_repay", reversal_id: "trr_2", amount_cents: stored });
    expect((await post(fn)).status).toBe(200);
    expect(rowMoves()[0].payload).toMatchObject({ status: "reversed", amount_cents: sent });
  });

  it("won, but Stripe already shows it refunded in full: nothing is sent and the Helpr is promised nothing", async () => {
    const fn = await load();
    paidCharge(1580); dispute("charge.dispute.closed", "won"); tip("disputed"); row({ transfer_id: null, amount_cents: 1500 });
    expect((await post(fn)).status).toBe(200);
    expect(rowMoves()).toEqual([]);
    expect(writes("notifications", "insert")).toEqual([]);
    expect(JSON.stringify(alerts())).toContain("nothing of it is left to send");
  });

  it("a part refund during the dispute touches the row, so a win that is mid-way starts again", async () => {
    const fn = await load();
    paidCharge(400); refund(400); tip("disputed"); row({ transfer_id: null, amount_cents: 1500 });
    expect((await post(fn)).status).toBe(200);
    expect(writes("tip_hold_redrives", "update")).toEqual([{ updated_at: expect.any(String) }]);
    expect(alerts().map((a) => a.severity)).toEqual(["info"]);
  });

  it("a full refund during the dispute marks the tip refunded, so a win never sends it", async () => {
    const fn = await load();
    scenario.writeOverrides = [{ table: "tips", op: "update", when: (_p, f) => f.some((x) => x.column === "payment_status" && x.value === "paid"), rows: [] }];
    paidCharge(1580); refund(1580, true); tip("disputed"); row({ transfer_id: null, amount_cents: 1500 });
    expect((await post(fn)).status).toBe(200);
    expect(scenario.writes.filter((w) => w.table === "tips").slice(-1)[0]).toMatchObject({
      payload: { payment_status: "refunded" }, filters: expect.arrayContaining([expect.objectContaining({ column: "payment_status", value: "disputed" })]) });
    expect(writes("tip_hold_redrives", "update")).toEqual([{ updated_at: expect.any(String) }]);
    expect(alerts()).toEqual([expect.objectContaining({ severity: "info", title: "A tip was refunded" })]);
  });

  it("a full refund whose tip moved under us is retried, not dropped", async () => {
    const fn = await load();
    scenario.writeSelectRows["tips:update"] = [];
    paidCharge(1580); refund(1580, true); tip("disputed"); row(null);
    expect((await post(fn)).status).toBe(500);
  });

  it("a second re-payment gets its own key, and both notices have Spanish", () => {
    expect(readFileSync("supabase/functions/_shared/heldTipRepay.ts", "utf8")).toContain('${takenBack ? `-${takenBack}` : ""}');
    for (const en of ["Your $15.00 tip from Sam was taken back", "You get your $15.00 tip from Sam back"]) expect(noticeInSpanish(en)).not.toBe(en);
  });
});
