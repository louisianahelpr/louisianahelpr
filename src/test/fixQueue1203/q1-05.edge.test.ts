/**
 * Fix queue 1203, packet Q1-05 (edge half): declutter-checkout's Pay after Back from Stripe.
 *
 * DEC-122 (deep audit 12-03): attaching a page stretches the hold to the page's end (the cart shows that time), but
 * declutter_start_checkout starts nothing after the line's hold + 10 min. Pay again with nothing changed went on to
 * start_checkout, which refused it as cart_empty ("Nothing from this seller is waiting for checkout") for the last
 * ~16 minutes of a Buy now hold (and of a 24-hour accepted-offer hold, ending in a strike). The same open page is now
 * handed back first, while every cart line from this seller is still on that order.
 *
 * DEC-123: a gift + card order's open page charges only what the gift left. After Back from Stripe the reserved gift no
 * longer shows, so the screen says the full price; a Pay without the gift reused the remainder page. That page is now
 * closed and its order retired (the trigger gives the gift back), and a new page charges the full amount.
 *
 * Red before (origin/train/ftux-1203 61f104da82), each measured by running this file against that tree:
 *   DEC-122  the unchanged open page answered 409 cart_empty (start_checkout ran and refused).
 *   DEC-123  the gift order's remainder page (https://x/rest) was handed back for a Pay with no gift.
 *
 * @mutate supabase/functions/declutter-checkout/index.ts |       if (held.length > 0 && held.every((l) => l.order_id === open.id)) return json({ ...pageAnswer(page, surface), order_id: open.id }); |       void held;
 * @mutate supabase/functions/declutter-checkout/index.ts |       if (held.length > 0 && held.every((l) => l.order_id === open.id)) return | if (held.length > 0) return
 * @mutate supabase/functions/declutter-checkout/index.ts |     if (reuse && !giftCardId && giftOnOrder === 0) return json({ ...reuse, order_id: row!.order_id }); |     if (reuse && !giftCardId) return json({ ...reuse, order_id: row!.order_id });
 * @mutate supabase/functions/declutter-checkout/index.ts | if (page.status === "open" && !anyChanged && !giftCardId && Number(open.gift_cents ?? 0) === 0 && pageServes(page, surface)) { | if (page.status === "open" && !anyChanged && !giftCardId && pageServes(page, surface)) {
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
  it("DEC-122: the unchanged open page is handed back, even after start_checkout's window (no cart_empty)", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_open", setup_fee_cents: 0, gift_cents: 0 }] };
    // Both cart lines from this seller are on the open order (nothing added since the page was made).
    scenario.reads.declutter_cart_items = { rows: [{ order_id: ORDER }, { order_id: ORDER }] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_open", "open", "https://x/open"));
    // T0+45 on a Buy now: the line's hold + 10 min is over, so the RPC would refuse.
    scenario.rpcErrors = { declutter_start_checkout: { message: "cart_empty", code: "55000" } };
    const res = await fn.fetch(payReq(fn));
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ url: "https://x/open", order_id: ORDER });
    expect(rpcs("declutter_start_checkout")).toHaveLength(0);
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    const read = (scenario.readQueries ?? []).find((q) => q.table === "declutter_cart_items" && q.cols.includes("order_id"));
    expect(read?.filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ op: "eq", column: "buyer_id", value: BUYER }),
      expect.objectContaining({ op: "eq", column: "seller_id", value: SELLER }),
      expect.objectContaining({ op: "eq", column: "status", value: "in_cart" }),
    ]));
  });

  it("DEC-122: a line added since the page was made still goes through checkout (the order is remade with it)", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_open", setup_fee_cents: 0, gift_cents: 0 }] };
    scenario.reads.declutter_cart_items = { rows: [{ order_id: ORDER }, { order_id: null }] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_open", "open", "https://x/open"));
    scenario.rpc.declutter_start_checkout = orderRow({ order_id: ORDER2, superseded_session_id: "cs_live_open" });
    scenario.rpc.declutter_attach_checkout_session = null;
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_new", url: "https://x/new", amount_total: 3745 });
    const res = await fn.fetch(payReq(fn));
    expect(rpcs("declutter_start_checkout")).toHaveLength(1);
    expect((await json(res)).url).toBe("https://x/new");
  });

  it("DEC-122: a cart read that fails says try again and changes nothing", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_open", setup_fee_cents: 0, gift_cents: 0 }] };
    scenario.reads.declutter_cart_items = { error: { message: "boom", code: "XX000" } };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_open", "open", "https://x/open"));
    const res = await fn.fetch(payReq(fn));
    expect(res.status).toBe(503);
    expect(rpcs("declutter_start_checkout")).toHaveLength(0);
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
  });

  it("DEC-123: a gift order's remainder page is never handed back to a Pay with no gift; a full-price page replaces it", async () => {
    const fn = await load();
    // The open order: a $25 gift set aside, the page charges the $12.45 left.
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_rest", setup_fee_cents: 0, gift_cents: 2500 }] };
    scenario.reads.declutter_cart_items = { rows: [{ order_id: ORDER }] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_rest", "open", "https://x/rest"));
    let n = 0;
    scenario.rpc.declutter_start_checkout = () => (++n === 1 ? orderRow({ checkout_session_id: "cs_live_rest" }) : orderRow({ order_id: ORDER2 }));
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
  });

  it("DEC-123: an order with no gift keeps its open page (the plain reuse is unchanged)", async () => {
    const fn = await load();
    scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: "cs_live_open", setup_fee_cents: 0, gift_cents: 0 }] };
    // No cart lines read back: the early hand-back does not apply, so the RPC's own idempotent return is used.
    scenario.reads.declutter_cart_items = { rows: [] };
    scenario.rpc.declutter_start_checkout = orderRow({ checkout_session_id: "cs_live_open" });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(page("cs_live_open", "open", "https://x/open"));
    const body = await json(await fn.fetch(payReq(fn)));
    expect(body.url).toBe("https://x/open");
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(rpcs("declutter_retire_order")).toHaveLength(0);
  });
});
