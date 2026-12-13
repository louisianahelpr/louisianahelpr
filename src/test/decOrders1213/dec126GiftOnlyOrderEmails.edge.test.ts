/**
 * DEC-126 (Declutter deep audit 12-03): an order a gift card paid in full sent no receipt email to the buyer and no
 * "You sold" email to the seller. Those go out from stripe-webhook on checkout.session.completed, which never comes for
 * a gift-only order (no Stripe page). declutter-checkout now sends both, once, right after the redeem answers
 * 'settled' (_shared/declutterSellerEmail.ts emailDeclutterGiftPaid). The funnel 'paid' step (DEC-593, in the redeem
 * RPC) and the client's "What next" sheet (DeclutterPayForSeller navigates to ?paid=1&order=) were already on main.
 *
 * Red before: on origin/main e43f57f6f9 the settled Pay queued no email (queuedEmails was []).
 *
 * @mutate supabase/functions/declutter-checkout/index.ts |       await emailDeclutterGiftPaid(admin, order.order_id, user.id, Number(r.applied_cents ?? 0), |       void (admin, order.order_id, user.id, Number(r.applied_cents ?? 0),
 * @mutate supabase/functions/_shared/declutterSellerEmail.ts |     await emailSeller(db, o.seller_id, orderId, "sold", o.items_cents, log, o.handover === "seller_delivery" ? o.delivery_cents : 0); |     void o;
 * @mutate supabase/functions/_shared/declutterSellerEmail.ts |       const result = await queueEmail(db, { to, subject, templateName: "declutter_receipt", html, text }); |       const result = { ok: true } as { ok: boolean; error?: unknown }; void html; void text;
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { emailRenders, queuedEmails, resetEmailMocks } from "../edge/mocks/email";

const BUYER = "0000000a-0000-4000-8000-000000000001";
const SELLER = "0000000a-0000-4000-8000-000000000002";
const ORDER = "0000000a-0000-4000-8000-0000000000aa";
const GIFT = "0000000a-0000-4000-8000-0000000000c1";

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  scenario.reads.test_accounts = { rows: [] };
});

async function load() {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_declutter",
    STRIPE_TEST_SECRET_KEY: "sk_test_declutter",
    STRIPE_WEBHOOK_SECRET: "whsec_live",
  });
  scenario.authUser = { id: BUYER, email: "buyer@test.dev" };
  return loadEdgeFunction("declutter-checkout");
}
const giftPay = (fn: EdgeHarness) => fn.request({
  headers: { Authorization: "Bearer buyer-jwt" },
  body: { action: "pay", seller_id: SELLER, handover: "porch", gift_card_id: GIFT },
});
const rpcs = (name: string) => (scenario.rpcCalls ?? []).filter((c) => c.name === name);

function giftCoversAll() {
  scenario.rpc.declutter_start_checkout = [{
    order_id: ORDER, items_cents: 3500, premium_cents: 245, tax_cents: 0, total_cents: 3745,
    superseded_session_id: null, checkout_session_id: null,
  }];
  scenario.rpc.redeem_gift_card_for_declutter_order = { outcome: "settled", applied_cents: 3745, leftover_cents: 0, paid: { result: "paid" } };
  scenario.rpc.declutter_order_items_named = '"Lamp"';
  scenario.rpc.declutter_paid_next_step = "Pick it up from the porch.";
  scenario.reads.declutter_orders = { rows: [{
    id: ORDER, seller_id: SELLER, buyer_id: BUYER, handover: "porch", items_cents: 3500, premium_cents: 245,
    delivery_cents: 0, shipping_cents: 0, bundle_discount_cents: 0, setup_fee_cents: 0, setup_fee_state: "not_charged",
    gift_cents: 0, gift_card_id: null, stripe_checkout_session_id: null,
  }] };
  scenario.reads.profiles = {
    rows: [{ email: "buyer@test.dev", user_id: BUYER, full_name: "Bea Buyer" }],
    eqOverrides: [{ column: "user_id", value: SELLER, result: { rows: [{ email: "seller@test.dev", user_id: SELLER, full_name: "Sam Seller" }] } }],
  };
}

describe("DEC-126: a gift-card-only Declutter order emails the buyer's receipt and the seller's \"You sold\"", () => {
  it("queues exactly one receipt to the buyer and one sold email to the seller, with no Stripe page", async () => {
    const fn = await load();
    giftCoversAll();
    const res = await fn.fetch(giftPay(fn));
    expect(res.status).toBe(200);
    expect(JSON.parse(await res.text())).toMatchObject({ paid: true, order_id: ORDER, gift_cents: 3745 });
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    expect(rpcs("redeem_gift_card_for_declutter_order")).toHaveLength(1);
    expect(queuedEmails.map((e) => [e.templateName, e.to])).toEqual([
      ["declutter_receipt", "buyer@test.dev"],
      ["declutter_sold", "seller@test.dev"],
    ]);
    const receipt = (emailRenders as Array<{ props?: Record<string, unknown> }>).find((r) => r.props?.title === "Your Declutter receipt");
    expect(String(receipt?.props?.message)).toMatch(/^You paid \$37\.45 with your gift card for your Declutter order\. Nothing was charged to your card\./);
    expect(String(receipt?.props?.message)).toContain("Pick it up from the porch.");
    expect(emailRenders.length).toBeGreaterThan(1);
  });

  it("a redeem that needs a card page sends no email here (the webhook sends them once the card pays)", async () => {
    const fn = await load();
    giftCoversAll();
    scenario.rpc.redeem_gift_card_for_declutter_order = { outcome: "needs_payment", difference_cents: 1745, applied_cents: 2000, leftover_cents: 0 };
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_rest", url: "https://x/rest", amount_total: 1745 });
    await fn.fetch(giftPay(fn));
    expect(queuedEmails).toEqual([]);
  });
});
