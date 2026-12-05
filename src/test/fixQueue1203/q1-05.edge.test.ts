/**
 * Fix queue 1203, packet Q1-05 (edge half): declutter-checkout's Pay after Back from Stripe.
 *
 * DEC-122 (deep audit 12-03; review 12-03): attaching a page stretches the hold to the page's end (the cart shows that
 * time), but declutter_start_checkout starts nothing after the line's hold + 10 min. The window is now fixed in SQL
 * (20261203181503: a line on the open order with a page passes it, so the RPC's idempotent return hands the same page
 * back with every check intact; src/test/pglite/fixQueueQ105Review.pglite.mjs). The edge no longer hands the page back
 * on its own. Before it closes a page to replace it (a page of the other kind, a gift order's remainder page), it asks
 * declutter_new_page_in_time; when no new page can start, the buyer keeps the page they have.
 *
 * DEC-123: a gift + card order's open page charges only what the gift left. After Back from Stripe the reserved gift no
 * longer shows, so the screen says the full price; a Pay without the gift reused the remainder page. That page is now
 * closed and its order retired (the trigger gives the gift back), and a new page charges the full amount.
 *
 * Review 2 (12-03): DEC-122's exception now reaches the RPC's idempotent return only, and the edge asks
 * declutter_new_page_in_time in the changed-way/time/spot/price branch too, before it closes the page. DEC-123: a gift
 * order's remainder page is handed back only to a Pay that sends the gift set aside on it (the checkout now offers it,
 * picked); in the last minutes a Pay by card only gets gift_set_aside_on_page, never a silent remainder page.
 *
 * Red before, each measured by running this file against the tree named:
 *   DEC-122  (28ea91030e, the first fix) the gift remainder page in the last window was closed and the order retired
 *            (no new_page_in_time ask); the other-kind embedded page too.
 *   DEC-123  (61f104da82) the gift order's remainder page (https://x/rest) was handed back for a Pay with no gift.
 *
 * @mutate supabase/functions/declutter-checkout/index.ts |     const sameSplit = giftOnOrder.cents === 0 ? !giftCardId : !!giftCardId && giftCardId === giftOnOrder.cardId; |     const sameSplit = !giftCardId;
 * @mutate supabase/functions/declutter-checkout/index.ts |       if (late.answer) { |       if (false) {
 * @mutate supabase/functions/declutter-checkout/index.ts |         if (giftOnOrder.cents > 0 && !giftCardId) return json({ error: "gift_set_aside_on_page", hint: null }, 409); |         void giftOnOrder;
 * @mutate supabase/functions/declutter-checkout/index.ts |   if (error.message !== "new_page_too_late") { |   if (false) {
 * @mutate supabase/functions/declutter-checkout/index.ts |       if (changedLate.answer) return changedLate.answer; |       void changedLate;
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { resetEmailMocks } from "../edge/mocks/email";

const BUYER = "0000000a-0000-4000-8000-000000000001";
const SELLER = "0000000a-0000-4000-8000-000000000002";
const ORDER = "0000000a-0000-4000-8000-0000000000aa";
const ORDER2 = "0000000a-0000-4000-8000-0000000000ab";
const GIFT = "0000000a-0000-4000-8000-0000000000c1";

function env() {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_declutter",
    STRIPE_TEST_SECRET_KEY: "sk_test_declutter",
    STRIPE_WEBHOOK_SECRET: "whsec_live",
  });
}
const json = async (res: Response): Promise<Record<string, any>> => JSON.parse(await res.text());
const rpcs = (name: string) => (scenario.rpcCalls ?? []).filter((c) => c.name === name);
/** A Stripe Checkout Session as retrieve() returns it (built, not a literal: its `status` is Stripe's). */
const page = (id: string, status: string, url?: string) => ({ id, status, url });
const payReq = (fn: EdgeHarness) => fn.request({ headers: { Authorization: "Bearer buyer-jwt" }, body: { action: "pay", seller_id: SELLER, handover: "porch" } });
const orderRow = (over: Record<string, unknown> = {}) => [{
  order_id: ORDER, items_cents: 3500, premium_cents: 245, tax_cents: 0, total_cents: 3745,
  superseded_session_id: null, checkout_session_id: null, ...over,
}];

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  scenario.reads.test_accounts = { rows: [] };
});

async function load() {
  env();
  scenario.authUser = { id: BUYER, email: "buyer@test.dev" };
  return loadEdgeFunction("declutter-checkout");
}

describe("Q1-05: Pay again after Back from Stripe", () => {
  it("DEC-122: Pay again with nothing changed goes through start_checkout and gets the same open page back", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_open", setup_fee_cents: 0 }] };
    scenario.reads.declutter_cart_items = { rows: [{ order_id: ORDER }] };
    scenario.rpc.declutter_start_checkout = orderRow({ checkout_session_id: "cs_live_open" });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_open", "open", "https://x/open"));
    const res = await fn.fetch(payReq(fn));
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ url: "https://x/open", order_id: ORDER });
    // Every check of the RPC's idempotent return ran (the edge hands nothing back on its own any more).
    expect(rpcs("declutter_start_checkout")).toHaveLength(1);
    expect(rpcs("declutter_new_page_in_time")).toHaveLength(0);
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("DEC-123 + DEC-122: in the last minutes a Pay with no gift on a gift order gets gift_set_aside_on_page, never the remainder page, and nothing is closed", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_rest", setup_fee_cents: 0, gift_cents: 2500, gift_card_id: GIFT }] };
    scenario.rpc.declutter_start_checkout = orderRow({ checkout_session_id: "cs_live_rest" });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_rest", "open", "https://x/rest"));
    scenario.rpcErrors = { declutter_new_page_in_time: { message: "new_page_too_late", code: "55000" } };
    const res = await fn.fetch(payReq(fn));
    expect(res.status).toBe(409);
    const body = await json(res);
    expect(body.error).toBe("gift_set_aside_on_page");
    expect(body.url).toBeUndefined();
    expect(rpcs("declutter_new_page_in_time")[0]?.args).toEqual({ p_buyer: BUYER, p_seller: SELLER });
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(rpcs("declutter_retire_order")).toHaveLength(0);
    expect(rpcs("redeem_gift_card_for_declutter_order")).toHaveLength(0);
  });

  it("DEC-123: on the website (embedded), the same: a Pay with no gift never gets the embedded remainder page", async () => {
    const fn = await load();
    setEnv({ STRIPE_PUBLISHABLE_KEY: "pk_live_helprTest1" });
    scenario.rpc.feature_enabled_for_user = (args: { p_key: string }) => args.p_key === "embedded_checkout";
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_emb", setup_fee_cents: 0, gift_cents: 2500, gift_card_id: GIFT }] };
    scenario.rpc.declutter_start_checkout = orderRow({ checkout_session_id: "cs_live_emb" });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_live_emb", status: "open", ui_mode: "embedded", url: null, client_secret: "cs_live_emb_secret_x" });
    scenario.rpcErrors = { declutter_new_page_in_time: { message: "new_page_too_late", code: "55000" } };
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer buyer-jwt" }, body: { action: "pay", seller_id: SELLER, handover: "porch", embedded: true } }));
    expect(res.status).toBe(409);
    expect((await json(res)).error).toBe("gift_set_aside_on_page");
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(rpcs("declutter_retire_order")).toHaveLength(0);
  });

  it("DEC-123: a Pay that sends the gift set aside on the order gets that same page back (the split the screen shows)", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_rest", setup_fee_cents: 0, gift_cents: 2500, gift_card_id: GIFT }] };
    scenario.rpc.declutter_start_checkout = orderRow({ checkout_session_id: "cs_live_rest" });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_rest", "open", "https://x/rest"));
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer buyer-jwt" }, body: { action: "pay", seller_id: SELLER, handover: "porch", gift_card_id: GIFT } }));
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ url: "https://x/rest", order_id: ORDER });
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    expect(rpcs("redeem_gift_card_for_declutter_order")).toHaveLength(0);
    expect(rpcs("declutter_retire_order")).toHaveLength(0);
  });

  it("DEC-122 review 2: a changed way in the last minutes keeps the open page (expire not called) and says why", async () => {
    const fn = await load();
    // The open order is a porch pickup with a page; the buyer went Back and picked pickup at the seller's home.
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_open", setup_fee_cents: 0, gift_cents: 0 }] };
    scenario.reads.declutter_cart_items = { rows: [] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_open", "open", "https://x/open"));
    scenario.rpcErrors = { declutter_new_page_in_time: { message: "new_page_too_late", code: "55000" } };
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer buyer-jwt" }, body: { action: "pay", seller_id: SELLER, handover: "pickup_home" } }));
    expect(res.status).toBe(409);
    expect((await json(res)).error).toBe("new_page_too_late");
    expect(rpcs("declutter_new_page_in_time")[0]?.args).toEqual({ p_buyer: BUYER, p_seller: SELLER });
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(rpcs("declutter_start_checkout")).toHaveLength(0);
  });

  it("DEC-122 review 2: a changed Helpr delivery price in the last minutes keeps the open page (expire not called)", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "delivery", stripe_checkout_session_id: "cs_live_open", delivery_cents: 900, setup_fee_cents: 0, gift_cents: 0 }] };
    scenario.reads.declutter_cart_items = { rows: [] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_open", "open", "https://x/open"));
    scenario.rpcErrors = { declutter_new_page_in_time: { message: "new_page_too_late", code: "55000" } };
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer buyer-jwt" },
      body: { action: "pay", seller_id: SELLER, handover: "delivery", expected_delivery_cents: 1200 } }));
    expect(res.status).toBe(409);
    expect((await json(res)).error).toBe("new_page_too_late");
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(rpcs("declutter_start_checkout")).toHaveLength(0);
  });

  it("DEC-122 review 2: a changed drop-off at the same price in the last minutes: the RPC refuses and the page is never closed", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "delivery", stripe_checkout_session_id: "cs_live_open", delivery_cents: 900, setup_fee_cents: 0, gift_cents: 0 }] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_open", "open", "https://x/open"));
    // declutter_start_checkout (20261203181503): a changed order with a line past its hold + 10 min.
    scenario.rpcErrors = { declutter_start_checkout: { message: "new_page_too_late", code: "55000" } };
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer buyer-jwt" },
      body: { action: "pay", seller_id: SELLER, handover: "delivery", expected_delivery_cents: 900 } }));
    expect(res.status).toBe(409);
    expect((await json(res)).error).toBe("new_page_too_late");
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("DEC-122 review 2: a changed way inside the window still closes the old page first, then replaces the order", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_open", setup_fee_cents: 0, gift_cents: 0 }] };
    scenario.reads.declutter_cart_items = { rows: [] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_open", "open", "https://x/open"));
    scenario.rpc.declutter_new_page_in_time = null;
    scenario.rpc.declutter_start_checkout = orderRow({ order_id: ORDER2, superseded_session_id: "cs_live_open" });
    scenario.rpc.declutter_attach_checkout_session = null;
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_new", url: "https://x/new", amount_total: 3745 });
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer buyer-jwt" }, body: { action: "pay", seller_id: SELLER, handover: "pickup_home" } }));
    expect((await json(res)).url).toBe("https://x/new");
    expect(stripeMock.checkout.sessions.expire).toHaveBeenCalledWith("cs_live_open");
  });

  it("DEC-122: in the last minutes an embedded page asked for from the app is not closed; the buyer is told why", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_emb", setup_fee_cents: 0, gift_cents: 0 }] };
    scenario.rpc.declutter_start_checkout = orderRow({ checkout_session_id: "cs_live_emb" });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_live_emb", status: "open", ui_mode: "embedded", client_secret: "cs_secret" });
    scenario.rpcErrors = { declutter_new_page_in_time: { message: "new_page_too_late", code: "55000" } };
    const res = await fn.fetch(payReq(fn));
    expect(res.status).toBe(409);
    expect((await json(res)).error).toBe("new_page_too_late");
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(rpcs("declutter_retire_order")).toHaveLength(0);
  });

  it("DEC-122: a window check that fails says try again and closes nothing", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_rest", setup_fee_cents: 0, gift_cents: 2500 }] };
    scenario.rpc.declutter_start_checkout = orderRow({ checkout_session_id: "cs_live_rest" });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_rest", "open", "https://x/rest"));
    scenario.rpcErrors = { declutter_new_page_in_time: { message: "boom", code: "XX000" } };
    const res = await fn.fetch(payReq(fn));
    expect(res.status).toBe(503);
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(rpcs("declutter_retire_order")).toHaveLength(0);
  });

  it("DEC-123: a gift order's remainder page is never handed back to a Pay with no gift; a full-price page replaces it", async () => {
    const fn = await load();
    // The open order: a $25 gift set aside, the page charges the $12.45 left.
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_rest", setup_fee_cents: 0, gift_cents: 2500 }],
      // Q4-45 (DEC-125): the fresh order that replaces it holds no gift (the retire gave it back).
      eqOverrides: [{ column: "id", value: ORDER2, result: { rows: [{ id: ORDER2, stripe_checkout_session_id: null, setup_fee_cents: 0, gift_cents: 0, gift_card_id: null }] } }] };
    scenario.reads.declutter_cart_items = { rows: [{ order_id: ORDER }] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_rest", "open", "https://x/rest"));
    let n = 0;
    scenario.rpc.declutter_start_checkout = () => (++n === 1 ? orderRow({ checkout_session_id: "cs_live_rest" }) : orderRow({ order_id: ORDER2 }));
    scenario.rpc.declutter_new_page_in_time = null; // inside the window: a new page can start
    scenario.rpc.declutter_retire_order = null;
    scenario.rpc.declutter_attach_checkout_session = null;
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_full", url: "https://x/full", amount_total: 3745 });
    const res = await fn.fetch(payReq(fn));
    const body = await json(res);
    expect(body.url).toBe("https://x/full");
    expect(stripeMock.checkout.sessions.expire).toHaveBeenCalledWith("cs_live_rest");
    expect(rpcs("declutter_retire_order")[0]?.args).toEqual({ p_order_id: ORDER, p_buyer: BUYER, p_session_id: "cs_live_rest" });
    const [params] = stripeMock.checkout.sessions.create.mock.calls[0];
    const sum = params.line_items.reduce((s: number, l: any) => s + l.price_data.unit_amount * l.quantity, 0);
    expect(sum).toBe(3745);
    expect(params.metadata.gift_cents).toBeUndefined();
    expect(rpcs("declutter_release_order_gift")).toHaveLength(0);
  });

  it("DEC-123: an order with no gift keeps its open page (the plain reuse is unchanged)", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_open", setup_fee_cents: 0, gift_cents: 0 }] };
    scenario.rpc.declutter_start_checkout = orderRow({ checkout_session_id: "cs_live_open" });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_open", "open", "https://x/open"));
    const body = await json(await fn.fetch(payReq(fn)));
    expect(body.url).toBe("https://x/open");
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(rpcs("declutter_retire_order")).toHaveLength(0);
  });
});
