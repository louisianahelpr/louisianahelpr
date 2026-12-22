/**
 * SHO-328 + SHO-329: a CUSTOM order at checkout. A custom service the shop does at the buyer's place asks for the
 * buyer's address before anything freezes, keeps it for the order and is taxed there; custom goods can be delivered by
 * the shop or a Helpr and are taxed at the drop-off, exactly as an ordinary order.
 *
 * @mutate supabase/functions/shop-checkout/index.ts |     atHomeAsked = customAtHome; |
 * @mutate supabase/functions/shop-checkout/index.ts |     if (customAtHome && !serviceAddress) return json({ error: "service_address_needed" }, 400); |
 * @mutate supabase/functions/shop-checkout/index.ts |     if (customAtHome && delivery) return json({ error: "at_buyer_no_delivery" }, 409); |
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { resetStripeMock, stripeMock } from "./mocks/stripe";
import { resetEmailMocks } from "./mocks/email";

const BUYER = "0000000c-0000-4000-8000-000000000001";
const MAKER = "0000000c-0000-4000-8000-000000000002";
const SHOP = "0000000c-0000-4000-8000-0000000000cc";
const ORDER = "0000000c-0000-4000-8000-0000000000aa";
const REQ = "0000000c-0000-4000-8000-0000000000bb";
const DROP = { line1: "100 Main St", city: "Lafayette", postal_code: "70501" };

const rpcs = (name: string) => (scenario.rpcCalls ?? []).filter((c) => c.name === name);
async function body(res: Response): Promise<Record<string, unknown>> {
  return JSON.parse(await res.text()) as Record<string, unknown>;
}
const geocoder = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify([
  { lat: "30.2400", lon: "-92.0600", address: { house_number: "100", road: "Main St", city: "Lafayette", state: "Louisiana" } },
]), { status: 200 }));

async function load() {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_shops", STRIPE_TEST_SECRET_KEY: "sk_test_shops", STRIPE_WEBHOOK_SECRET: "whsec_live",
    CRON_SECRET: "cron-secret",
  });
  scenario.authUser = { id: BUYER, email: "buyer@test.dev", email_confirmed_at: "2026-10-01T00:00:00Z" };
  return loadEdgeFunction("shop-checkout");
}
type Fn = Awaited<ReturnType<typeof load>>;
const ask = (fn: Fn, over: Record<string, unknown> = {}) => fn.request({
  headers: { Authorization: "Bearer buyer-jwt" },
  body: { action: "order", shop_id: SHOP, custom_request_id: REQ, ready_date: "2026-10-30", note: "",
    terms: { cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before" }, ...over },
});
const helpr = { delivery: DROP, delivery_by: "helpr", delivery_cents: 1200 };

/** The order as frozen, with one line and the given fulfillment. */
function frozen(line: Record<string, unknown>, fulfillment: string, request: Record<string, unknown>) {
  scenario.rpc.shops_order_custom_quote = { order_id: ORDER, items_cents: 4000, premium_cents: 250, superseded_session_id: null };
  scenario.reads.shop_orders = { rows: [{
    id: ORDER, buyer_id: BUYER, seller_id: MAKER, status: "awaiting_hold", items_cents: 4000, premium_cents: 250,
    stripe_checkout_session_id: null, stripe_payment_intent_id: null, payment_livemode: null, captured_at: null,
    capture_attempts: 0, cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before",
    payment_plan: "full_hold", deposit_cents: null, fulfillment, delivery_cents: fulfillment === "pickup" ? 0 : 1200,
  }] };
  scenario.reads.shop_order_lines = { rows: [{ at_buyer: false, unit_cents: 4000, quantity: 1, line_cents: 4000, ...line }] };
  scenario.reads.shop_custom_requests = { rows: [{ id: REQ, buyer_id: BUYER, at_buyer: false, ...request }] };
  scenario.reads.stripe_customers = { rows: [] };
  scenario.rpc.shop_attach_checkout_session = null;
  scenario.rpc.shop_set_order_helpr_delivery = { order_id: ORDER, delivery_cents: 1200, delivery_miles: 4, total_cents: 5450 };
  scenario.rpc.shop_set_order_delivery = { order_id: ORDER, delivery_cents: 1200, delivery_miles: 4, total_cents: 5450 };
  scenario.reads.shop_pickup_addresses = { rows: [{
    line1: "705 W University Ave", line2: null, city: "Lafayette", state_code: "LA", postal_code: "70506",
    stripe_tax_location_id: null, stripe_tax_location_mode: null, updated_at: "2026-10-18T03:00:00.123456+00:00",
  }] };
  scenario.reads.shops = { rows: [{ owner_id: MAKER }] };
  stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_shop", tax_amount_exclusive: 0 });
  stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_shop", url: "https://checkout.stripe.test/shop", amount_subtotal: fulfillment === "pickup" ? 4250 : 5450 });
}
const CARPET_LINE = { title: "Custom order", kind: "service", tax_kind: "fabric_cleaning", at_buyer: true };
const CARPET_REQ = { subtype: "fabric_cleaning", at_buyer: true };
const CAKE_LINE = { title: "Custom order", kind: "home_food", tax_kind: null };
const CAKE_REQ = { subtype: "baked_goods" };
const WORK = { line1: "12 Oak St", city: "Broussard", postal_code: "70518" };
const taxedAt = () => (stripeMock.tax.calculations.create.mock.calls[0]?.[0] as
  { customer_details?: { address?: Record<string, string> } } | undefined)?.customer_details?.address;

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  scenario.reads.test_accounts = { rows: [] };
  geocoder.mockClear();
  vi.stubGlobal("fetch", geocoder);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("SHO-328: a custom service at the buyer's place", () => {
  it("no work address is refused before the order freezes", async () => {
    const fn = await load();
    frozen(CARPET_LINE, "pickup", CARPET_REQ);
    const res = await fn.fetch(ask(fn));
    expect(res.status).toBe(400);
    expect((await body(res)).error).toBe("service_address_needed");
    expect(rpcs("shops_order_custom_quote")).toHaveLength(0);
  });

  it("custom at-home fabric cleaning is taxed at the buyer's ZIP and the address is kept for the order", async () => {
    const fn = await load();
    frozen(CARPET_LINE, "pickup", CARPET_REQ);
    const res = await fn.fetch(ask(fn, { service_address: WORK }));
    expect(res.status).toBe(200);
    expect(rpcs("shops_order_custom_quote")).toHaveLength(1);
    expect(taxedAt()).toMatchObject({ line1: "12 Oak St", postal_code: "70518", state: "LA" });
    const saved = scenario.writes.filter((w) => w.table === "shop_order_service_addresses" && w.op === "insert");
    expect(saved).toHaveLength(1);
  });

  it("a shop with no pickup address can still take it", async () => {
    const fn = await load();
    frozen(CARPET_LINE, "pickup", CARPET_REQ);
    scenario.reads.shop_pickup_addresses = { rows: [] };
    const res = await fn.fetch(ask(fn, { service_address: WORK }));
    expect(res.status).toBe(200);
  });

  it("it takes no delivery", async () => {
    const fn = await load();
    frozen(CARPET_LINE, "shop_delivers", CARPET_REQ);
    const res = await fn.fetch(ask(fn, { delivery: DROP, service_address: WORK }));
    expect((await body(res)).error).toBe("at_buyer_no_delivery");
    expect(rpcs("shops_order_custom_quote")).toHaveLength(0);
  });

  it("a custom service that hands nothing back takes no delivery", async () => {
    const fn = await load();
    frozen({ title: "Custom order", kind: "service", tax_kind: null }, "shop_delivers", { subtype: "lessons" });
    scenario.reads.shop_item_subtypes = { rows: [{ slug: "lessons", kind: "service" }] };
    const res = await fn.fetch(ask(fn, { delivery: DROP }));
    expect(res.status).toBe(409);
    expect((await body(res)).error).toBe("service_no_delivery");
    expect(rpcs("shops_order_custom_quote")).toHaveLength(0);
  });
});

describe("SHO-329: custom goods can be delivered", () => {
  it("the shop delivers: the delivery is set on the order and it is taxed at the drop-off", async () => {
    const fn = await load();
    frozen(CAKE_LINE, "shop_delivers", CAKE_REQ);
    scenario.reads.shop_item_subtypes = { rows: [{ slug: "baked_goods", kind: "home_food" }] };
    const res = await fn.fetch(ask(fn, { delivery: DROP, delivery_cents: 1200 }));
    expect(res.status).toBe(200);
    expect(rpcs("shop_set_order_delivery")).toHaveLength(1);
    expect(rpcs("shop_set_order_delivery")[0]?.args).toMatchObject({ p_order_id: ORDER, p_line1: "100 Main St", p_postal_code: "70501" });
    expect(taxedAt()).toMatchObject({ line1: "100 Main St", postal_code: "70501" });
  });

  it("a Helpr delivers: the shown price rides along", async () => {
    const fn = await load();
    frozen(CAKE_LINE, "helpr_delivers", CAKE_REQ);
    scenario.reads.shop_item_subtypes = { rows: [{ slug: "baked_goods", kind: "home_food" }] };
    const res = await fn.fetch(ask(fn, helpr));
    expect(res.status).toBe(200);
    expect(rpcs("shop_set_order_helpr_delivery")).toHaveLength(1);
  });
});
