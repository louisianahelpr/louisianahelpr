/**
 * Fix queue 12-03, packet Q1-24, SHO-355 (server half): shop-checkout refused a delivery only for at-home carpet
 * cleaning, so a lawn-care, haircut or lesson order went through with "Delivery" or "Helpr delivery" and the buyer paid
 * a delivery fee for nothing. Now any service that hands nothing back is refused with service_no_delivery, both in the
 * early check (before the order freezes, from shop_items) and on the frozen line (a service line with no tax_kind).
 * Repairs, laundry, alterations and rug cleaning hand a thing back, so they keep delivery.
 *
 * @mutate supabase/functions/shop-checkout/index.ts |     if (nothingToHandBack && delivery) return json({ error: "service_no_delivery" }, 409); |
 * @mutate supabase/functions/shop-checkout/index.ts |   if (lines.some((l) => l.kind === "service" && !l.tax_kind) && fulfillment !== "pickup") { |   if (false) {
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetEmailMocks } from "../edge/mocks/email";
import { SHOP_HAND_BACK_SERVICE_TYPES } from "@/lib/shops/items";

const BUYER = "0000000b-0000-4000-8000-000000000001";
const MAKER = "0000000b-0000-4000-8000-000000000002";
const SHOP = "0000000b-0000-4000-8000-0000000000cc";
const ORDER = "0000000b-0000-4000-8000-0000000000aa";
const ITEM = "0000000b-0000-4000-8000-0000000000bb";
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
  body: { action: "order", shop_id: SHOP, lines: [{ item_id: ITEM, quantity: 1 }], ready_date: "2026-10-30", note: "",
    terms: { cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before" }, ...over },
});
const helpr = { delivery: DROP, delivery_by: "helpr", delivery_cents: 1200 };

/** The order as frozen, with one line and the given fulfillment. */
function frozen(line: Record<string, unknown>, fulfillment: string, liveItem: Record<string, unknown>) {
  scenario.rpc.shops_request_order = { order_id: ORDER, items_cents: 4000, premium_cents: 250, superseded_session_id: null };
  scenario.reads.shop_orders = { rows: [{
    id: ORDER, buyer_id: BUYER, seller_id: MAKER, status: "awaiting_hold", items_cents: 4000, premium_cents: 250,
    stripe_checkout_session_id: null, stripe_payment_intent_id: null, payment_livemode: null, captured_at: null,
    capture_attempts: 0, cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before",
    payment_plan: "full_hold", deposit_cents: null, fulfillment, delivery_cents: fulfillment === "pickup" ? 0 : 1200,
  }] };
  scenario.reads.shop_order_lines = { rows: [{ at_buyer: false, unit_cents: 4000, quantity: 1, line_cents: 4000, ...line }] };
  scenario.reads.shop_items = { rows: [{ id: ITEM, at_buyer: false, ...liveItem }] };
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
const LAWN_LINE = { title: "Front yard mowing", kind: "service", tax_kind: null };
const LAWN_ITEM = { kind: "service", subtype: "outdoor_work" };
const REPAIR_LINE = { title: "Chair repair", kind: "service", tax_kind: "item_repair" };
const REPAIR_ITEM = { kind: "service", subtype: "item_repair" };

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

describe("SHO-355: shop-checkout refuses a delivery for a service that hands nothing back", () => {
  it("SHO-355: a lawn-care line with Helpr delivery is refused before the order freezes", async () => {
    const fn = await load();
    frozen(LAWN_LINE, "helpr_delivers", LAWN_ITEM);
    const res = await fn.fetch(ask(fn, helpr));
    expect(res.status).toBe(409);
    expect((await body(res)).error).toBe("service_no_delivery");
    expect(rpcs("shops_request_order")).toHaveLength(0);
    expect(rpcs("shop_set_order_helpr_delivery")).toHaveLength(0);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("SHO-355: a lawn-care line with the shop's own delivery is refused too", async () => {
    const fn = await load();
    frozen(LAWN_LINE, "shop_delivers", LAWN_ITEM);
    const res = await fn.fetch(ask(fn, { delivery: DROP }));
    expect(res.status).toBe(409);
    expect((await body(res)).error).toBe("service_no_delivery");
    expect(rpcs("shops_request_order")).toHaveLength(0);
  });

  it("SHO-355: the frozen line is the truth (the item changed to a lawn service after the early check)", async () => {
    const fn = await load();
    // The live item read still says a candle; the frozen line is a service with no tax_kind.
    frozen(LAWN_LINE, "helpr_delivers", { kind: "made", subtype: "candles" });
    const res = await fn.fetch(ask(fn, helpr));
    expect(res.status).toBe(409);
    expect((await body(res)).error).toBe("service_no_delivery");
    expect(rpcs("shops_cancel_order_request")).toHaveLength(1);
    // The closed order keeps no copy of the drop-off.
    expect(scenario.writes.filter((w) => w.table === "shop_order_delivery_addresses").map((w) => w.op)).toEqual(["delete"]);
    expect(stripeMock.tax.calculations.create).not.toHaveBeenCalled();
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("SHO-355: a repair hands the item back, so a Helpr delivery still opens the payment page", async () => {
    const fn = await load();
    frozen(REPAIR_LINE, "helpr_delivers", REPAIR_ITEM);
    const res = await fn.fetch(ask(fn, helpr));
    expect(res.status).toBe(200);
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
  });

  it("SHO-355: lawn care picked up (no delivery) still opens the payment page", async () => {
    const fn = await load();
    frozen(LAWN_LINE, "pickup", LAWN_ITEM);
    const res = await fn.fetch(ask(fn));
    expect(res.status).toBe(200);
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
  });

  it("SHO-355: the server's hand-back list is the client's list", () => {
    const src = readFileSync("supabase/functions/shop-checkout/index.ts", "utf8");
    const m = /const HAND_BACK_SERVICE_TYPES: readonly string\[\] = (\[[^\]]*\]);/.exec(src);
    expect(m).toBeTruthy();
    expect(JSON.parse((m as RegExpExecArray)[1])).toEqual([...SHOP_HAND_BACK_SERVICE_TYPES]);
  });
});

/**
 * SHO-353 (server half): shop-checkout counted a line as done at the buyer's place only for carpet or furniture
 * cleaning, so lawn care the shop does at the buyer's place was ordered with no address. Now any service with at_buyer
 * asks for the address before the order freezes, stores it for the order and figures the tax there.
 * @mutate supabase/functions/shop-checkout/index.ts | .some((r) => r.at_buyer && r.kind === "service"); | .some((r) => r.at_buyer && r.kind === "fabric_cleaning");
 */
describe("SHO-353: lawn care at the buyer's place needs and keeps the buyer's address", () => {
  const LAWN_AT_HOME_ITEM = { kind: "service", subtype: "outdoor_work", at_buyer: true };
  const LAWN_AT_HOME_LINE = { ...LAWN_LINE, at_buyer: true };
  const WORK = { line1: "12 Oak St", city: "Broussard", postal_code: "70518" };

  it("SHO-353: no work address is refused before the order freezes (service_address_needed)", async () => {
    const fn = await load();
    frozen(LAWN_AT_HOME_LINE, "pickup", LAWN_AT_HOME_ITEM);
    const res = await fn.fetch(ask(fn));
    expect(res.status).toBe(400);
    expect((await body(res)).error).toBe("service_address_needed");
    expect(rpcs("shops_request_order")).toHaveLength(0);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("SHO-353: with it, the address is kept for the order and the tax is figured there", async () => {
    const fn = await load();
    frozen(LAWN_AT_HOME_LINE, "pickup", LAWN_AT_HOME_ITEM);
    const res = await fn.fetch(ask(fn, { service_address: WORK }));
    expect(res.status).toBe(200);
    const saved = scenario.writes.filter((w) => w.table === "shop_order_service_addresses" && w.op === "insert");
    expect(saved).toHaveLength(1);
    expect(saved[0].payload).toMatchObject({ order_id: ORDER, buyer_id: BUYER, line1: "12 Oak St", city: "Broussard", postal_code: "70518" });
    const calc = stripeMock.tax.calculations.create.mock.calls[0]?.[0] as { customer_details?: { address?: Record<string, string> } } | undefined;
    expect(calc?.customer_details?.address).toMatchObject({ line1: "12 Oak St", postal_code: "70518", state: "LA" });
  });

  it("SHO-353: lawn care at the buyer's place still takes no delivery", async () => {
    const fn = await load();
    frozen(LAWN_AT_HOME_LINE, "shop_delivers", LAWN_AT_HOME_ITEM);
    const res = await fn.fetch(ask(fn, { delivery: DROP, service_address: WORK }));
    expect(res.status).toBe(409);
    expect(rpcs("shops_request_order")).toHaveLength(0);
  });
});
