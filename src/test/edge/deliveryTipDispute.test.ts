/**
 * JOB-379 for delivery tips (owner 2026-12-22: "A tip the bank takes back comes back from the Helpr."). The ordinary
 * tip is proven in tipDispute.test.ts; this is what a tip on a Declutter or shop delivery (helpr_task_tips) adds.
 * Runs the real stripe-webhook. The table and its two functions: src/test/pglite/deliveryTipChargebacks.pglite.mjs.
 *
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | .eq("stripe_payment_intent_id", piId)\n    .maybeSingle();\n  if (dErr) | .eq("stripe_payment_intent_id", "")\n    .maybeSingle().then(() => ({ data: null, error: null }));\n  if (dErr)
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | ?? await heldTipTransfer(ctx, tip);\n  // Never sent | ?? null;\n  // Never sent
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | row ? { held: false } : {}; | row ? {} : {};
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (row) row = await withLateTransfer(ctx, tip, row); | void 0;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (dispute.status === "lost" && tip.delivery?.held | if (false && tip.delivery?.held
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (left) await putBackInQueue(supabase, tip); | void left;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | transferId ? cents : owedUnsent(tip, charge); | cents;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | else if (!row.transfer_id) { | else if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | Math.min(row.amount_cents ?? tipCents(tip), owedUnsent( | (owedUnsent(
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | \|\| (!row.transfer_id && here < bankTook)) return false; | ) return false;
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | what is left to do.\n  if (live?.status === "lost") await | what is left to do.\n  if (false) await
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (listed.has_more) throw | if (false) throw
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | if (tip.delivery?.held && !row) waiting = | if (false) waiting =
 * @mutate supabase/functions/stripe-webhook/handlers/transferReversed.ts | transfer.metadata?.tip_id && await isHeldTipReversal( | false && await isHeldTipReversal(
 * @mutate supabase/functions/_shared/tipLeftToSend.ts | - (charge?.amount_refunded ?? 0) | - 0
 * @mutate supabase/functions/_shared/tipLeftToSend.ts | (charge?.amount ?? cents) - | cents -
 * @mutate supabase/functions/stripe-webhook/handlers/_tipDispute.ts | return Math.max(1, leftAfterRefunds( | return Math.max(0, leftAfterRefunds(
 * @mutate supabase/functions/_shared/tipLeftToSend.ts | return Math.min(cents, (charge?.amount | return Math.max(0, (charge?.amount
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { slackAlerts, resetSharedMocks } from "./mocks/shared";

async function load(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
  });
  return loadEdgeFunction("stripe-webhook");
}
const post = (fn: EdgeHarness) =>
  fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
const event = (type: string, object: Record<string, unknown>) =>
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({ id: `evt_${type}`, type, data: { object } });
const dispute = (type: string, status: string, over: Record<string, unknown> = {}) =>
  event(type, { id: "dp_1", status, amount: 1580, reason: "fraudulent", payment_intent: "pi_tip", charge: "ch_tip", ...over });
/** held: the Helpr had no bank, so it leaves later with the delivery pay. */
const tip = (over: Record<string, unknown> = {}) => {
  scenario.reads.tips = { rows: [] };
  scenario.reads.helpr_task_tips = { rows: [{ id: "tip-1", task_id: "task-1", tipper_id: "u-c", helpr_id: "u-h", tip_cents: 1500, payment_status: "paid", held: false, payout_transfer_id: null, ...over }] };
};
const row = (over: Record<string, unknown> | null) => {
  scenario.reads.tip_hold_redrives = { rows: over ? [{ tip_id: "tip-1", status: "cancelled", transfer_id: null, reversal_id: null, repay_transfer_id: null, ...over }] : [] };
};
const sentTip = (over: Record<string, unknown> = {}) => ({ id: "tr_tip", reversed: false, metadata: { kind: "helpr_task_payout", tip_id: "tip-1" }, ...over });
const listed = (data: unknown[], has_more = false) => stripeMock.transfers.list.mockResolvedValue({ data, has_more });
const writes = (table: string, op: string) => scenario.writes.filter((w) => w.table === table && w.op === op).map((w) => w.payload as Record<string, unknown>);
const states = () => writes("helpr_task_tips", "update").filter((w) => "payment_status" in w);
const said = () => writes("notifications", "insert").flat() as Array<Record<string, string>>;
const alerts = () => slackAlerts as Array<{ severity?: string; title: string; message?: string }>;

describe("a delivery tip's chargeback (JOB-379)", () => {
  beforeEach(() => {
    resetEnv(); resetStripeMock(); resetSupabaseMock(); resetSharedMocks();
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_tip", status: "succeeded", livemode: false, latest_charge: { id: "ch_tip", transfer: null } });
    stripeMock.transfers.createReversal.mockResolvedValue({ id: "trr_1" });
    listed([]);
    scenario.reads.helpr_tasks = { rows: [{ source_kind: "declutter_delivery", source_id: "order-1" }] };
    scenario.writeSelectRows["helpr_task_tips:update"] = [{ id: "tip-1" }];
    scenario.writeSelectRows["tip_hold_redrives:update"] = [{ tip_id: "tip-1" }];
  });

  it("one already in the Helpr's bank is taken back once, recorded, and the Helpr is told", async () => {
    const fn = await load();
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_tip", status: "succeeded", livemode: false, latest_charge: { id: "ch_tip", transfer: "tr_dest" } });
    dispute("charge.dispute.created", "needs_response"); tip(); row(null);
    expect((await post(fn)).status).toBe(200);
    expect(stripeMock.transfers.createReversal.mock.calls).toEqual([["tr_dest", expect.objectContaining({ amount: 1500 }), { idempotencyKey: "tip-dispute-reverse-tip-1-tr_dest" }]]);
    expect(writes("tip_hold_redrives", "insert")[0]).toMatchObject({ tip_id: "tip-1", helper_id: "u-h", tip_source: "delivery", transfer_id: "tr_dest", amount_cents: 1500 });
    expect(states()).toEqual([{ payment_status: "disputed" }]);
    expect(writes("tips", "update")).toEqual([]);
    expect(said()).toEqual([expect.objectContaining({ user_id: "u-h", link: "/declutter?view=deliver", message: expect.stringContaining("came out of your balance") })]);
  });

  it("one that left with the delivery pay is taken back from that transfer", async () => {
    const fn = await load();
    dispute("charge.dispute.created", "needs_response"); tip({ held: true, payout_transfer_id: "tr_tip" }); row(null);
    await post(fn);
    expect(stripeMock.transfers.createReversal.mock.calls[0][0]).toBe("tr_tip");
    expect(states()).toEqual([{ payment_status: "disputed" }]);
  });

  it("one not sent yet leaves the queue first, and nothing is reversed", async () => {
    const fn = await load();
    dispute("charge.dispute.created", "needs_response"); tip({ held: true }); row(null);
    let stateWhenAsked: unknown[] = [];
    stripeMock.transfers.list.mockImplementation(async () => { stateWhenAsked = states(); return { data: [], has_more: false }; });
    expect((await post(fn)).status).toBe(200);
    expect(stripeMock.transfers.list).toHaveBeenCalledWith(expect.objectContaining({ transfer_group: "declutter_order_order-1" }));
    expect(stateWhenAsked).toEqual([{ payment_status: "disputed" }]);
    expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
    expect(writes("tip_hold_redrives", "insert")[0]).toMatchObject({ status: "cancelled", transfer_id: null, held_for: "no_bank", tip_source: "delivery" });
    expect(said()[0].message).toContain("nothing came out of your balance");
  });

  it("one sent a moment ago and not recorded yet is found in Stripe, recorded and taken back", async () => {
    const fn = await load();
    scenario.reads.helpr_tasks = { rows: [{ source_kind: "shop_delivery", source_id: "order-9" }] };
    dispute("charge.dispute.created", "needs_response"); tip({ held: true }); row(null);
    listed([sentTip({ id: "tr_other", metadata: { kind: "helpr_task_payout", tip_id: "tip-2" } }), sentTip()]);
    await post(fn);
    expect(stripeMock.transfers.list).toHaveBeenCalledWith(expect.objectContaining({ transfer_group: "shop_order_order-9" }));
    expect(writes("helpr_task_tips", "update")).toContainEqual(expect.objectContaining({ payout_transfer_id: "tr_tip" }));
    expect(stripeMock.transfers.createReversal.mock.calls.map((c) => c[0])).toEqual(["tr_tip"]);
  });

  it.each([
    ["Stripe does not answer", () => stripeMock.transfers.list.mockRejectedValue(new Error("down"))],
    ["there are more transfers than one page", () => listed([], true)],
  ])("%s: nothing is decided, the tip goes back as it was and the event is retried", async (_why, broken) => {
    const fn = await load();
    dispute("charge.dispute.created", "needs_response"); tip({ held: true }); row(null); broken();
    expect((await post(fn)).status).toBeGreaterThanOrEqual(500);
    expect(states()).toEqual([{ payment_status: "disputed" }, { payment_status: "paid" }]);
    expect(writes("tip_hold_redrives", "insert")).toEqual([]);
    expect(said()).toEqual([]);
  });

  it("won, never sent: it is paid from its hold row and never from the delivery-pay queue too", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "won"); tip({ held: true, payment_status: "disputed" }); row({});
    expect((await post(fn)).status).toBe(200);
    expect(writes("tip_hold_redrives", "update")).toEqual([expect.objectContaining({ status: "reversed" })]);
    // held:false in the SAME write: the queue asks for held AND paid.
    expect(states()).toEqual([{ payment_status: "paid", held: false }]);
    expect(said()[0].message).toContain("we will send you the tip");
  });

  it("won, but it had left in the same moment as the dispute: the Helpr has it, so it is not sent again", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "won"); tip({ held: true, payment_status: "disputed" }); row({}); listed([sentTip()]);
    await post(fn);
    expect(writes("tip_hold_redrives", "update").map((w) => w.status).filter(Boolean)).toEqual(["kept"]);
    expect(states()).toEqual([{ payment_status: "paid" }]);
  });

  it("won after we took it back: it is lined up to be sent again", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "won"); tip({ held: true, payout_transfer_id: "tr_tip", payment_status: "disputed" }); row({ transfer_id: "tr_tip", reversal_id: "trr_1" });
    await post(fn);
    expect(writes("tip_hold_redrives", "update")[0]).toMatchObject({ status: "reversed" });
    expect(states()).toEqual([{ payment_status: "paid" }]);
  });

  it("lost: one that had left in the same moment as the dispute still comes back; one never sent stays put", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "lost"); tip({ held: true, payment_status: "disputed" }); row({});
    await post(fn);
    expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
    listed([sentTip()]);
    await post(fn);
    expect(stripeMock.transfers.createReversal.mock.calls.map((c) => c[0])).toEqual(["tr_tip"]);
    expect(states()).toEqual([]);
  });

  // The sales-tax step of the same event pages too; these are the tip's own.
  const tipAlerts = () => alerts().filter((a) => a.title.startsWith("Tip "));
  const titles = () => tipAlerts().map((a) => a.title);

  it("part of it disputed before it was sent: the row holds the whole tip, so a win pays all of it", async () => {
    const fn = await load();
    dispute("charge.dispute.created", "needs_response", { amount: 500 }); tip({ held: true }); row(null);
    await post(fn);
    expect(writes("tip_hold_redrives", "insert")[0]).toMatchObject({ transfer_id: null, amount_cents: 1500 });
  });

  it("part of it refunded before it was sent, then disputed: a win pays only what the refund left, and the refund uses up the fee first", async () => {
    const fn = await load();
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_tip", status: "succeeded", livemode: false, latest_charge: { id: "ch_tip", transfer: null, amount: 1580, amount_refunded: 400 } });
    // 1580 charged for a 1500 tip, 400 refunded: the bank can take at most the other 1180.
    dispute("charge.dispute.created", "needs_response", { amount: 1180 }); tip({ held: true }); row(null);
    expect((await post(fn)).status).toBe(200);
    const kept = writes("tip_hold_redrives", "insert")[0];
    expect(kept).toMatchObject({ transfer_id: null, amount_cents: 1180 });
    const before = writes("tip_hold_redrives", "update").length;
    dispute("charge.dispute.closed", "won", { amount: 1180 }); tip({ held: true, payment_status: "disputed" }); row(kept);
    expect((await post(fn)).status).toBe(200);
    const after = writes("tip_hold_redrives", "update").slice(before);
    expect(after).toContainEqual(expect.objectContaining({ status: "reversed" }));
    expect(after.some((w) => "amount_cents" in w)).toBe(false);
    // Lost instead: the Helpr never had it, so nobody is told to reverse anything.
    // Also when the event names the whole payment, more than what was left of the tip.
    slackAlerts.length = 0;
    dispute("charge.dispute.closed", "lost", { amount: 1580 });
    await post(fn);
    expect(titles()).toEqual(["Tip chargeback lost"]);
  });

  it.each([
    ["nothing was refunded: the tip, never the fee on top", { amount: 1580, amount_refunded: 0 }, 1500],
    ["only the fee was refunded: the tip is whole", { amount: 1580, amount_refunded: 80 }, 1500],
    ["all but the fee was refunded: 80c is left", { amount: 1580, amount_refunded: 1500 }, 80],
    ["all of it was refunded: the 1c a row must hold", { amount: 1580, amount_refunded: 1580 }, 1],
    ["the charge does not say its size: the fee is unknown, so the refund comes off the tip", { amount_refunded: 400 }, 1100],
  ])("disputed before it was sent; %s", async (_why, charge, owed) => {
    const fn = await load();
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_tip", status: "succeeded", livemode: false, latest_charge: { id: "ch_tip", transfer: null, ...charge } });
    dispute("charge.dispute.created", "needs_response", { amount: 80 }); tip({ held: true }); row(null);
    expect((await post(fn)).status).toBe(200);
    expect(writes("tip_hold_redrives", "insert")[0]).toMatchObject({ amount_cents: owed });
  });

  it.each([
    ["part refunded: the row drops to what is left", 1500, 400, 1180],
    ["a row that already says less is never raised", 700, 0, 700],
  ])("a tip already waiting for a bank is disputed; %s", async (_why, was, amount_refunded, owed) => {
    const fn = await load();
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_tip", status: "succeeded", livemode: false, latest_charge: { id: "ch_tip", transfer: null, amount: 1580, amount_refunded } });
    dispute("charge.dispute.created", "needs_response", { amount: 1180 }); tip(); row({ status: "reversed", amount_cents: was });
    expect((await post(fn)).status).toBe(200);
    const [stop] = writes("tip_hold_redrives", "update");
    expect(stop.status).toBe("cancelled");
    expect(stop.amount_cents ?? was).toBe(owed);
  });

  it("part of it disputed, never sent, and lost: ops is told to send the rest by hand; all of it disputed: nothing to do", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "lost", { amount: 500 }); tip({ held: true, payment_status: "disputed" }); row({ amount_cents: 1500 });
    await post(fn);
    expect(tipAlerts()).toEqual([expect.objectContaining({ severity: "critical", title: "Tip chargeback lost: the Helpr is still owed part of the tip", message: expect.stringContaining("other 1000c") })]);
    slackAlerts.length = 0;
    dispute("charge.dispute.closed", "lost");
    await post(fn);
    expect(titles()).toEqual(["Tip chargeback lost"]);
  });

  it("the loss arrives before the opening event: the opening event names the rest", async () => {
    const fn = await load();
    dispute("charge.dispute.closed", "lost", { amount: 500 }); tip(); row(null);
    await post(fn);
    expect(JSON.stringify(alerts())).toContain("opening event takes it back");
    slackAlerts.length = 0;
    stripeMock.disputes.list.mockResolvedValue({ data: [{ id: "dp_1", status: "lost" }] });
    dispute("charge.dispute.created", "needs_response", { amount: 500 }); tip({ held: true }); row(null);
    await post(fn);
    expect(titles()).toContain("Tip chargeback lost: the Helpr is still owed part of the tip");
  });

  it("part of it disputed, and it had left after all: the row drops to the cents really taken", async () => {
    const fn = await load();
    dispute("charge.dispute.funds_withdrawn", "needs_response", { amount: 500 }); tip({ held: true, payment_status: "disputed" });
    row({ amount_cents: 1500, failure_reason: "tip_dispute_told:dp_1" }); listed([sentTip()]);
    expect((await post(fn)).status).toBe(200);
    expect(stripeMock.transfers.createReversal.mock.calls[0][1].amount).toBe(500);
    expect(writes("tip_hold_redrives", "update").filter((w) => "reversal_id" in w)).toEqual([expect.objectContaining({ reversal_id: "trr_1", amount_cents: 500 })]);
    // Already told: the marker is not wiped and nobody hears twice.
    expect(writes("tip_hold_redrives", "update").some((w) => "failure_reason" in w)).toBe(false);
    expect(said()).toEqual([]);
  });

  it("refunded by hand before it was sent: recorded, and ops is told there is nothing to do", async () => {
    const fn = await load();
    event("charge.refunded", { id: "ch_tip", payment_intent: "pi_tip", amount: 1580, amount_refunded: 1580, refunded: true });
    tip({ held: true }); row(null);
    await post(fn);
    expect(states()).toEqual([{ payment_status: "refunded" }]);
    expect(alerts().find((a) => a.title === "A tip was refunded")).toMatchObject({ severity: "info", message: expect.stringContaining("before it was sent") });
    // Not known reads as sent: a person checks.
    slackAlerts.length = 0;
    stripeMock.transfers.list.mockRejectedValue(new Error("down"));
    await post(fn);
    expect(alerts().find((a) => a.title === "A tip was refunded")?.severity).toBe("warning");
  });

  it("our own reversal of the tip does not freeze the Helpr's whole delivery pay; anyone else's still does", async () => {
    const fn = await load();
    const reversed = { id: "tr_tip", amount: 1500, amount_reversed: 1500, reversed: true, metadata: { kind: "helpr_task_payout", payout_id: "8b0f0a52-6c1e-4f0b-9d8e-2a7c1f3e5d90", task_id: "task-1", tip_id: "tip-1" }, reversals: { data: [] } };
    event("transfer.reversed", reversed); row({ transfer_id: "tr_tip" });
    scenario.writeSelectRows["helpr_task_payouts:update"] = [{ id: "pay-1" }];
    await post(fn);
    expect(writes("helpr_task_payouts", "update")).toEqual([]);
    row(null);
    await post(fn);
    expect(writes("helpr_task_payouts", "update")).toContainEqual(expect.objectContaining({ status: "held_for_review" }));
  });
});
