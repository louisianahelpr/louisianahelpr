/**
 * Fix queue 1203, packet Q4-45 (edge half): DEC-125.
 *
 * A gift set aside by an earlier Pay whose card page was never made (Stripe threw after the redeem) stayed on the order
 * (gift_cents > 0, no page). The next Pay without the gift charged the full amount with no gift_cents in the metadata,
 * and declutter_mark_order_paid then refunded it as amount_mismatch. Now declutter-checkout gives that gift back first
 * (declutter_release_order_gift, 20261205190716; PGlite src/test/pglite/q4-45ReleaseOrderGift.pglite.mjs) and only
 * then makes the full-price page; a failed release makes no page.
 *
 * @mutate supabase/functions/declutter-checkout/index.ts |   if (!giftCardId && !order.checkout_session_id) { |   if (false) {
 * @mutate supabase/functions/declutter-checkout/index.ts |       if (releaseErr \|\| released !== true) { |       if (false) {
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
const GIFT = "0000000a-0000-4000-8000-0000000000c1";

const json = async (res: Response): Promise<Record<string, any>> => JSON.parse(await res.text());
const rpcs = (name: string) => (scenario.rpcCalls ?? []).filter((c) => c.name === name);
const payReq = (fn: EdgeHarness) => fn.request({ headers: { Authorization: "Bearer buyer-jwt" }, body: { action: "pay", seller_id: SELLER, handover: "porch" } });
const orderRow = () => [{
  order_id: ORDER, items_cents: 3500, premium_cents: 245, tax_cents: 0, total_cents: 3745,
  superseded_session_id: null, checkout_session_id: null,
}];

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  scenario.reads.test_accounts = { rows: [] };
});

async function load(giftCents: number) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_declutter",
    STRIPE_TEST_SECRET_KEY: "sk_test_declutter",
    STRIPE_WEBHOOK_SECRET: "whsec_live",
  });
  scenario.authUser = { id: BUYER, email: "buyer@test.dev" };
  // The order an earlier Pay left: the gift set aside on it, no page attached.
  scenario.reads.declutter_orders = { rows: [{ id: ORDER, handover: "porch", stripe_checkout_session_id: null, setup_fee_cents: 0,
    gift_cents: giftCents, gift_card_id: giftCents > 0 ? GIFT : null }] };
  scenario.rpc.declutter_start_checkout = orderRow();
  scenario.rpc.declutter_attach_checkout_session = null;
  stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_full", url: "https://x/full", amount_total: 3745 });
  return loadEdgeFunction("declutter-checkout");
}

describe("DEC-125: a gift held on an order with no page goes back before a Pay without it", () => {
  it("DEC-125 the gift is released first, then the page charges the full amount with no gift in its metadata", async () => {
    const fn = await load(2500);
    scenario.rpc.declutter_release_order_gift = true;
    const res = await fn.fetch(payReq(fn));
    expect(res.status).toBe(200);
    expect((await json(res)).url).toBe("https://x/full");
    expect(rpcs("declutter_release_order_gift").map((c) => c.args)).toEqual([{ p_order_id: ORDER, p_buyer: BUYER }]);
    const [params] = stripeMock.checkout.sessions.create.mock.calls[0];
    const sum = params.line_items.reduce((s: number, l: any) => s + l.price_data.unit_amount * l.quantity, 0);
    expect(sum).toBe(3745);
    expect(params.metadata.gift_cents).toBeUndefined();
    expect(rpcs("redeem_gift_card_for_declutter_order")).toHaveLength(0);
  });

  it("DEC-125 a release that does not happen makes no page and says try again", async () => {
    const fn = await load(2500);
    scenario.rpc.declutter_release_order_gift = false;
    const res = await fn.fetch(payReq(fn));
    expect(res.status).toBe(503);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("DEC-125 an order with no gift held asks nothing extra", async () => {
    const fn = await load(0);
    const res = await fn.fetch(payReq(fn));
    expect((await json(res)).url).toBe("https://x/full");
    expect(rpcs("declutter_release_order_gift")).toHaveLength(0);
  });
});
