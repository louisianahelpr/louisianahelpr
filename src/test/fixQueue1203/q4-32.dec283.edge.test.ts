/**
 * Fix queue 1203, packet Q4-32, DEC-283: a Declutter seller payout or a manager's share that Stripe reverses, fails or
 * cancels. Runs the REAL stripe-webhook source through the edge harness; Stripe and Supabase are doubled (Stripe is
 * LIVE on prod: nothing here reaches it).
 *
 * Before: transferReversed / transferFailed / transferCanceled only updated payout_transfers (job payouts), so the
 * Declutter row stayed 'succeeded' (sale card "paid", Earned counted it), the payee heard nothing, and ops got a
 * generic "Helpr payout" page with no order. Now the row is held for review (held_notified_at cleared, so the next
 * payout run's payout_held_check tells the payee and pages daily) and ops is paged with the order and its group.
 * @mutate supabase/functions/stripe-webhook/handlers/transferReversed.ts |   if (await holdDeclutterTransfer(transfer, "reversed", { supabase, logStep })) return; |
 * @mutate supabase/functions/stripe-webhook/handlers/transferFailed.ts |   if (await holdDeclutterTransfer(transfer, "failed", { supabase, logStep })) return; |
 * @mutate supabase/functions/stripe-webhook/handlers/transferCanceled.ts |   if (await holdDeclutterTransfer(transfer, "canceled", { supabase, logStep })) return; |
 * @mutate supabase/functions/stripe-webhook/handlers/_declutterTransfer.ts |   if (kind === "declutter_manager_payout") return "declutter_manager"; |
 * @mutate supabase/functions/stripe-webhook/handlers/_declutterTransfer.ts |     .eq("status", "succeeded") |
 * @mutate supabase/functions/stripe-webhook/handlers/_declutterTransfer.ts | held_notified_at: null | held_notified_at: new Date().toISOString()
 * @mutate supabase/functions/stripe-webhook/handlers/_declutterTransfer.ts |   if (kind === "shop_payout") return "shop"; |
 * @mutate supabase/functions/stripe-webhook/handlers/_declutterTransfer.ts |   if (kind === "helpr_task_payout") return "helpr_task"; |
 * @mutate supabase/functions/stripe-webhook/handlers/_declutterTransfer.ts |   if (kind === "shop" && meta.leg === "rest") return { column: "rest_transfer_id", value: transfer.id }; |
 * @mutate supabase/functions/stripe-webhook/handlers/_declutterTransfer.ts | Do not release it: the payout run would find this same transfer and record it as paid again, with no money sent. | Decide it on the admin money page: release to send it again, or settle it by hand.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks, slackAlerts } from "../edge/mocks/shared";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetEmailMocks } from "../edge/mocks/email";

const ORDER = "0000000e-0000-4000-8000-0000000000aa";
const PAYOUT = "0000000e-0000-4000-8000-0000000000cc";
const MPAYOUT = "0000000e-0000-4000-8000-0000000000dd";
const SPAYOUT = "0000000e-0000-4000-8000-0000000000ee";
const HPAYOUT = "0000000e-0000-4000-8000-0000000000ff";
const SHOP_ORDER = "0000000e-0000-4000-8000-0000000000ab";
const TASK = "0000000e-0000-4000-8000-0000000000ac";
const SETTLE = "Settle it by hand: a release would read this transfer as paid again.";

type Alert = { severity?: string; title?: string; message?: string; fields?: Record<string, unknown> };
const alerts = () => slackAlerts as Alert[];
const updates = (table: string) => scenario.writes.filter((w) => w.table === table && w.op === "update");

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  scenario.reads.test_accounts = { rows: [] };
  scenario.reads.payout_transfers = { rows: [] };
  scenario.reads.cancellation_fee_payouts = { rows: [] };
  scenario.reads.chargeback_clawbacks = { rows: [] };
});

async function transferWebhook(type: string, transfer: Record<string, unknown>) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
  });
  const fn = await loadEdgeFunction("stripe-webhook");
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({
    id: `evt_dec283_${type}_${String(transfer.id)}`, type, data: { object: transfer },
  });
  const res = await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
  return res.status;
}

const sellerTransfer = (o: Record<string, unknown> = {}) => ({
  id: "tr_decl_seller", amount: 2800, amount_reversed: 2800, reversed: true, destination: "acct_seller",
  metadata: { kind: "declutter_payout", payout_id: PAYOUT, order_id: ORDER }, ...o,
});
const managerTransfer = (o: Record<string, unknown> = {}) => ({
  id: "tr_decl_manager", amount: 400, amount_reversed: 400, reversed: true, destination: "acct_manager",
  metadata: { kind: "declutter_manager_payout", payout_id: MPAYOUT, order_id: ORDER }, ...o,
});

describe("DEC-283: transfer reversed, failed or canceled webhooks hold the Declutter payout", () => {
  it("DEC-283: a reversed seller transfer holds the paid declutter_payouts row for review and pages ops with the order", async () => {
    scenario.writeSelectRows.declutter_payouts = [{ id: PAYOUT, order_id: ORDER, amount_cents: 2800 }];
    expect(await transferWebhook("transfer.reversed", sellerTransfer())).toBe(200);
    const w = updates("declutter_payouts");
    expect(w).toHaveLength(1);
    expect(w[0].payload).toMatchObject({ status: "held_for_review", held_notified_at: null });
    expect(String((w[0].payload as Record<string, unknown>).review_reason)).toBe(`transfer reversed $28.00 (Stripe tr_decl_seller). ${SETTLE}`);
    expect(w[0].filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ column: "stripe_transfer_id", value: "tr_decl_seller" }),
      expect.objectContaining({ column: "status", value: "succeeded" }),
    ]));
    expect(updates("payout_transfers")).toHaveLength(0);
    const page = alerts().find((a) => a.title === "Declutter payout reversed");
    expect(page?.severity).toBe("critical");
    expect(page?.message).toContain(`order ${ORDER}`);
    expect(page?.fields?.Group).toBe(`declutter_order_${ORDER}`);
    expect(alerts().some((a) => a.title === "Helpr payout reversed")).toBe(false);
  });

  it("DEC-283: a partly reversed manager share holds declutter_manager_payouts with the amount that came back", async () => {
    scenario.writeSelectRows.declutter_manager_payouts = [{ id: MPAYOUT, order_id: ORDER, amount_cents: 400 }];
    expect(await transferWebhook("transfer.reversed", managerTransfer({ amount_reversed: 150, reversed: false }))).toBe(200);
    const w = updates("declutter_manager_payouts");
    expect(w).toHaveLength(1);
    expect(w[0].payload).toMatchObject({ status: "held_for_review", review_reason: `transfer reversed $1.50 (Stripe tr_decl_manager). ${SETTLE}` });
    expect(updates("declutter_payouts")).toHaveLength(0);
    expect(updates("payout_transfers")).toHaveLength(0);
  });

  it("DEC-283: a failed seller transfer is held the same way and never touches payout_transfers", async () => {
    scenario.writeSelectRows.declutter_payouts = [{ id: PAYOUT, order_id: ORDER, amount_cents: 2800 }];
    expect(await transferWebhook("transfer.failed", sellerTransfer({ reversed: false, amount_reversed: 0 }))).toBe(200);
    expect(updates("declutter_payouts")[0]?.payload).toMatchObject({ status: "held_for_review", review_reason: `transfer failed $28.00 (Stripe tr_decl_seller). ${SETTLE}` });
    expect(updates("payout_transfers")).toHaveLength(0);
    expect(alerts().find((a) => a.title === "Declutter payout failed")?.severity).toBe("critical");
  });

  it("DEC-283: a canceled manager transfer is held the same way", async () => {
    scenario.writeSelectRows.declutter_manager_payouts = [{ id: MPAYOUT, order_id: ORDER, amount_cents: 400 }];
    expect(await transferWebhook("transfer.canceled", managerTransfer({ reversed: false, amount_reversed: 0 }))).toBe(200);
    expect(updates("declutter_manager_payouts")[0]?.payload).toMatchObject({ status: "held_for_review", review_reason: `transfer canceled $4.00 (Stripe tr_decl_manager). ${SETTLE}` });
    expect(updates("payout_transfers")).toHaveLength(0);
  });

  it("DEC-283: a redelivery (no paid row left to hold) changes nothing else and sends a warning, not a page", async () => {
    scenario.writeSelectRows.declutter_payouts = [];
    expect(await transferWebhook("transfer.reversed", sellerTransfer())).toBe(200);
    expect(updates("payout_transfers")).toHaveLength(0);
    expect(alerts().find((a) => a.title === "Declutter payout reversed: no paid row to hold")?.severity).toBe("warning");
    expect(alerts().some((a) => a.title === "Declutter payout reversed")).toBe(false);
  });

  it("DEC-283: a failed hold write pages critical and returns an error so Stripe redelivers", async () => {
    scenario.writeErrors.declutter_payouts = { message: "boom" };
    expect(await transferWebhook("transfer.reversed", sellerTransfer())).not.toBe(200);
    expect(alerts().find((a) => (a.title ?? "").startsWith("Declutter payout reversed: HOLD FAILED"))?.severity).toBe("critical");
  });

  it("DEC-283: a job payout transfer still goes to payout_transfers, untouched by the Declutter branch", async () => {
    expect(await transferWebhook("transfer.reversed", { id: "tr_job", amount: 5000, amount_reversed: 5000, reversed: true, destination: "acct_h", metadata: { job_id: "job-1" } })).toBe(200);
    expect(updates("payout_transfers")).toHaveLength(1);
    expect(updates("declutter_payouts")).toHaveLength(0);
    expect(updates("declutter_manager_payouts")).toHaveLength(0);
  });
});

const shopTransfer = (o: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) => ({
  id: "tr_shop_dep", amount: 5000, amount_reversed: 5000, reversed: true, destination: "acct_shop",
  transfer_group: `shop_order_${SHOP_ORDER}`,
  metadata: { kind: "shop_payout", payout_id: SPAYOUT, order_id: SHOP_ORDER, ...meta }, ...o,
});
const taskTransfer = (o: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) => ({
  id: "tr_task_pay", amount: 1200, amount_reversed: 1200, reversed: true, destination: "acct_helpr",
  transfer_group: "helpr_task_grp_1",
  metadata: { kind: "helpr_task_payout", payout_id: HPAYOUT, task_id: TASK, source_id: "src-1", ...meta }, ...o,
});
const notReversed = { reversed: false, amount_reversed: 0 };

describe("DEC-283: Shops and delivery Helpr payouts are held the same way", () => {
  for (const [type, end, extra] of [
    ["transfer.reversed", "reversed", {}], ["transfer.failed", "failed", notReversed], ["transfer.canceled", "canceled", notReversed],
  ] as const) {
    it(`DEC-283: a ${end} shop payout transfer holds the paid shop_payouts row by its deposit transfer and pages ops with the order`, async () => {
      scenario.writeSelectRows.shop_payouts = [{ id: SPAYOUT, amount_cents: 5000 }];
      expect(await transferWebhook(type, shopTransfer(extra))).toBe(200);
      const w = updates("shop_payouts");
      expect(w).toHaveLength(1);
      expect(w[0].payload).toMatchObject({ status: "held_for_review", held_notified_at: null, review_reason: `transfer ${end} $50.00 (Stripe tr_shop_dep). ${SETTLE}` });
      expect(w[0].filters).toEqual(expect.arrayContaining([
        expect.objectContaining({ column: "stripe_transfer_id", value: "tr_shop_dep" }),
        expect.objectContaining({ column: "status", value: "succeeded" }),
      ]));
      expect(updates("payout_transfers")).toHaveLength(0);
      const page = alerts().find((a) => a.title === `Shops payout ${end}`);
      expect(page?.severity).toBe("critical");
      expect(page?.message).toContain(`order ${SHOP_ORDER}`);
      expect(page?.message).toContain("Do not release it");
      expect(page?.message).not.toContain("release to send it again");
      expect(page?.fields?.Group).toBe(`shop_order_${SHOP_ORDER}`);
      expect(alerts().some((a) => (a.title ?? "").startsWith("Helpr payout"))).toBe(false);
    });

    it(`DEC-283: a ${end} delivery Helpr payout transfer holds the paid helpr_task_payouts row and pages ops with the task`, async () => {
      scenario.writeSelectRows.helpr_task_payouts = [{ id: HPAYOUT, amount_cents: 1200 }];
      expect(await transferWebhook(type, taskTransfer(extra))).toBe(200);
      const w = updates("helpr_task_payouts");
      expect(w).toHaveLength(1);
      expect(w[0].payload).toMatchObject({ status: "held_for_review", held_notified_at: null, review_reason: `transfer ${end} $12.00 (Stripe tr_task_pay). ${SETTLE}` });
      expect(w[0].filters).toEqual(expect.arrayContaining([
        expect.objectContaining({ column: "stripe_transfer_id", value: "tr_task_pay" }),
        expect.objectContaining({ column: "status", value: "succeeded" }),
      ]));
      expect(updates("payout_transfers")).toHaveLength(0);
      const page = alerts().find((a) => a.title === `Delivery Helpr payout ${end}`);
      expect(page?.severity).toBe("critical");
      expect(page?.message).toContain(`task ${TASK}`);
      expect(page?.fields?.Task).toBe(TASK);
      expect(page?.fields?.Group).toBe("helpr_task_grp_1");
    });
  }

  it("DEC-283: a reversed shop rest leg is matched on rest_transfer_id, not the deposit leg's column", async () => {
    scenario.writeSelectRows.shop_payouts = [{ id: SPAYOUT, amount_cents: 5000 }];
    expect(await transferWebhook("transfer.reversed", shopTransfer({ id: "tr_shop_rest", amount: 2000, amount_reversed: 2000 }, { leg: "rest" }))).toBe(200);
    const w = updates("shop_payouts");
    expect(w).toHaveLength(1);
    expect(w[0].filters).toEqual(expect.arrayContaining([expect.objectContaining({ column: "rest_transfer_id", value: "tr_shop_rest" })]));
    expect(w[0].filters).not.toEqual(expect.arrayContaining([expect.objectContaining({ column: "stripe_transfer_id" })]));
    expect(alerts().find((a) => a.title === "Shops payout reversed")?.fields?.Leg).toBe("rest");
  });

  it("DEC-283: a reversed raise part of a delivery payout holds its row by the payout id in its metadata", async () => {
    scenario.writeSelectRows.helpr_task_payouts = [{ id: HPAYOUT, amount_cents: 1200 }];
    expect(await transferWebhook("transfer.reversed", taskTransfer({ id: "tr_task_raise", amount: 500, amount_reversed: 500 }, { raise_id: "raise-1" }))).toBe(200);
    const w = updates("helpr_task_payouts");
    expect(w).toHaveLength(1);
    expect(w[0].filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ column: "id", value: HPAYOUT }),
      expect.objectContaining({ column: "status", value: "succeeded" }),
    ]));
  });

  it("DEC-283: a raise part whose metadata names no payout row pages ops and writes nothing", async () => {
    expect(await transferWebhook("transfer.reversed", taskTransfer({ id: "tr_task_raise", amount: 500, amount_reversed: 500 }, { raise_id: "raise-1", payout_id: "" }))).toBe(200);
    expect(updates("helpr_task_payouts")).toHaveLength(0);
    expect(updates("payout_transfers")).toHaveLength(0);
    expect(alerts().find((a) => a.title === "Delivery Helpr payout reversed: payout row unknown")?.severity).toBe("critical");
  });

  it("DEC-283: the Declutter page says settle by hand, never release to send it again (release would re-read the old transfer as paid)", async () => {
    scenario.writeSelectRows.declutter_payouts = [{ id: PAYOUT, amount_cents: 2800 }];
    expect(await transferWebhook("transfer.reversed", sellerTransfer())).toBe(200);
    const page = alerts().find((a) => a.title === "Declutter payout reversed");
    expect(page?.message).toContain("Settle it by hand");
    expect(page?.message).toContain("Do not release it");
    expect(page?.message).not.toContain("release to send it again");
  });
});
