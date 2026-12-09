/**
 * Fix queue 12-03, packet Q2-10 (Shops launch checks).
 *
 * SHO-199: an ordinary Shops order is a card hold, but its Stripe page said only "Pay $X". The page now says the card
 * is held and charged only if the shop accepts, in the order sheet's own words. Deposit orders and preorders keep theirs.
 * SHO-513: a $0 Stripe Tax answer on goods Louisiana taxes was charged untaxed and nobody was told. Ops now gets one
 * alert a day per Stripe mode, with the calculation id; food (where $0 can be right) is only logged.
 *
 * Runs the REAL shop-checkout source through the edge harness; Stripe and Supabase are doubled.
 *
 * @mutate supabase/functions/shop-checkout/index.ts |       ...(!depositPlan && !preorderLine ? { custom_text: | ...(false ? { custom_text:
 * @mutate supabase/functions/shop-checkout/index.ts |       ...(!depositPlan && !preorderLine ? { custom_text: | ...(!preorderLine ? { custom_text:
 * @mutate supabase/functions/shop-checkout/index.ts |     if (zero.taxed.length > 0) { |     if (false) {
 * @mutate supabase/functions/shop-checkout/index.ts |     if (zero.taxed.length > 0) { |     if (zero.other.length > 0) {
 * @mutate supabase/functions/shop-checkout/index.ts |         stripeTestMode: calcMode === "test", |         stripeTestMode: false,
 * @mutate supabase/functions/shop-checkout/index.ts |     expand: ["line_items"], |
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetEmailMocks } from "../edge/mocks/email";
import { resetSharedMocks, slackAlerts } from "../edge/mocks/shared";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { shopZeroTaxLines } from "../../../supabase/functions/_shared/shopTaxCodes";
import { ORDER_HOLD_TEXT } from "@/lib/shops/orders";

const BUYER = "0000000b-0000-4000-8000-000000000001";
const MAKER = "0000000b-0000-4000-8000-000000000002";
const SHOP = "0000000b-0000-4000-8000-0000000000cc";
const ORDER = "0000000b-0000-4000-8000-0000000000aa";
const ITEM = "0000000b-0000-4000-8000-0000000000bb";

/** A dozen kolaches (food) and a candle (made): $61.00 of items, $3.75 fee. */
const FOOD = { title: "Kolache dozen", kind: "home_food", tax_kind: null, unit_cents: 1800, quantity: 2, line_cents: 3600 };
const MADE = { title: "Fig candle", kind: "made", tax_kind: null, unit_cents: 2500, quantity: 1, line_cents: 2500 };

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  scenario.reads.test_accounts = { rows: [] };
});

/** Places one order and answers what the Stripe page was opened with. */
async function order(opts: { calc: Record<string, unknown>; plan?: string; preorder?: boolean; lines?: Array<typeof FOOD> }) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_shops", STRIPE_TEST_SECRET_KEY: "sk_test_shops",
  });
  const lines = opts.lines ?? [FOOD, MADE];
  const items = lines.reduce((a, l) => a + l.line_cents, 0);
  scenario.authUser = { id: BUYER, email: "buyer@test.dev", email_confirmed_at: "2026-10-01T00:00:00Z" };
  const fn = await loadEdgeFunction("shop-checkout");
  scenario.rpc[opts.preorder ? "shops_request_preorder" : "shops_request_order"] = { order_id: ORDER, items_cents: items, premium_cents: 375, superseded_session_id: null };
  scenario.reads.shop_orders = { rows: [{
    id: ORDER, buyer_id: BUYER, seller_id: MAKER, status: "awaiting_hold", items_cents: items, premium_cents: 375,
    stripe_checkout_session_id: null, stripe_payment_intent_id: null, payment_livemode: null, captured_at: null,
    capture_attempts: 0, cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before",
    payment_plan: opts.plan ?? "full_hold", deposit_cents: null,
  }] };
  scenario.reads.shop_order_lines = { rows: lines };
  scenario.reads.shop_items = { rows: [{ id: ITEM, subtype: "candles", at_buyer: false }] };
  scenario.reads.stripe_customers = { rows: [] };
  scenario.rpc.shop_attach_checkout_session = null;
  scenario.reads.shop_pickup_addresses = { rows: [{
    line1: "705 W University Ave", line2: null, city: "Lafayette", state_code: "LA", postal_code: "70506",
    stripe_tax_location_id: null, stripe_tax_location_mode: null, updated_at: "2026-10-18T03:00:00.123456+00:00",
  }] };
  scenario.reads.shops = { rows: [{ owner_id: MAKER }] };
  const tax = Number(opts.calc.tax_amount_exclusive ?? 0);
  stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_shop", livemode: true, tax_amount_exclusive: 0, ...opts.calc });
  stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_shop", url: "https://checkout.stripe.test/shop", amount_subtotal: items + 375 + tax });
  const res = await fn.fetch(fn.request({
    headers: { Authorization: "Bearer buyer-jwt" },
    body: { action: "order", shop_id: SHOP, ...(opts.preorder ? { preorder: true } : {}), lines: [{ item_id: ITEM, quantity: 1 }], ready_date: "2026-10-30", note: "",
      terms: { cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before" } },
  }));
  return { res, page: stripeMock.checkout.sessions.create.mock.calls[0]?.[0] };
}
/** Stripe's answer, with each order line's own tax. */
const taxed = (...amounts: number[]) => ({
  tax_amount_exclusive: amounts.reduce((a, b) => a + b, 0),
  line_items: { data: amounts.map((amount_tax, i) => ({ reference: `line_${i + 1}`, amount_tax })) },
});

describe("SHO-199: the Stripe page of a held order", () => {
  it("SHO-199: an ordinary order's page says the card is held, in the order sheet's own words", async () => {
    const { res, page } = await order({ calc: taxed(72, 225) });
    expect(res.status).toBe(200);
    expect(page.payment_intent_data.capture_method).toBe("manual");
    expect(page.custom_text?.submit?.message).toBe(ORDER_HOLD_TEXT);
    expect(ORDER_HOLD_TEXT).toMatch(/held, not charged/);
  });

  it("SHO-199: a deposit order keeps its own words", async () => {
    const { page } = await order({ calc: taxed(72, 225), plan: "deposit_50" });
    expect(page.custom_text?.submit?.message).toMatch(/^Half is charged when the shop accepts/);
  });

  it("SHO-199: a preorder, charged at once, never says the card is only held", async () => {
    const { res, page } = await order({ calc: taxed(225), preorder: true, lines: [MADE] });
    expect(res.status).toBe(200);
    expect(page.custom_text?.submit?.message).toMatch(/^This is a preorder. You're charged now/);
  });
});

describe("SHO-513: a $0 tax answer on goods Louisiana taxes", () => {
  it("SHO-513: alerts ops once a day with the calculation id, and the order still goes through", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { res } = await order({ calc: taxed(0, 0) });
    expect(res.status).toBe(200);
    expect(slackAlerts).toHaveLength(1);
    expect(slackAlerts[0]).toMatchObject({
      oncePerDayKey: "shop-taxable-zero-tax:live", severity: "warning", stripeTestMode: false,
      fields: { Order: ORDER, Calculation: "taxcalc_shop", Lines: "made" },
    });
    expect(warn.mock.calls.map((c) => String(c[0])).find((m) => m.includes("shop_zero_tax"))).toContain("taxcalc_shop");
    warn.mockRestore();
  });

  it("SHO-513: a made item at $0 is caught even when the food beside it was taxed", async () => {
    await order({ calc: taxed(72, 0) });
    expect(slackAlerts).toHaveLength(1);
    expect(stripeMock.tax.calculations.create.mock.calls[0][0].expand).toEqual(["line_items"]);
  });

  it("SHO-513: with no per-line answer, a $0 total still alerts", async () => {
    await order({ calc: { tax_amount_exclusive: 0 } });
    expect(slackAlerts).toHaveLength(1);
  });

  it.each([
    ["food at $0 is only logged", taxed(0), [FOOD], true],
    ["a taxed order says nothing", taxed(72, 225), [FOOD, MADE], false],
  ])("SHO-513: %s", async (_name, calc, lines, logged) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { res } = await order({ calc, lines });
    expect(res.status).toBe(200);
    expect(slackAlerts).toHaveLength(0);
    expect(warn.mock.calls.some((c) => String(c[0]).includes("shop_zero_tax"))).toBe(logged);
    warn.mockRestore();
  });

  it("SHO-513: a Stripe test-mode order never pages the owner", async () => {
    await order({ calc: { ...taxed(0, 0), livemode: false } });
    expect(slackAlerts).toHaveLength(1);
    expect(slackAlerts[0]).toMatchObject({ oncePerDayKey: "shop-taxable-zero-tax:test", stripeTestMode: true });
  });

  it("SHO-513: which lines count", () => {
    const line = (kind: string, tax_kind: string | null = null) => ({ kind, tax_kind, line_cents: 1000 });
    const at = (l: ReturnType<typeof line>, state = "LA") => shopZeroTaxLines([l], state, 0, [0]);
    expect(at(line("made")).taxed).toEqual(["made"]);
    expect(at(line("rental")).taxed).toEqual(["rental"]);
    expect(at(line("service", "item_repair")).taxed).toEqual(["service"]);
    // Labor Louisiana does not tax is $0 by design: not even logged.
    expect(at(line("service"))).toEqual({ taxed: [], other: [] });
    expect(at(line("farm"))).toEqual({ taxed: [], other: ["farm"] });
    expect(at(line("digital", "digital_book"))).toEqual({ taxed: [], other: ["digital"] });
    // Outside Louisiana (a download's billing address) $0 is normal.
    expect(at(line("digital", "digital_book"), "TX")).toEqual({ taxed: [], other: [] });
    expect(shopZeroTaxLines([line("made")], "LA", 90, [90])).toEqual({ taxed: [], other: [] });
    expect(shopZeroTaxLines([line("made")], "LA", 90, [])).toEqual({ taxed: [], other: [] });
  });
});
