/**
 * saved-cards (FTU-1716): a member sees and removes their own saved cards. Detaching a card cannot be undone, so the
 * cases that matter are the refusals: someone else's card, a card still promised to a payment, a read that failed.
 */
// @mutate supabase/functions/saved-cards/index.ts |     if (owner !== customerId) return json({ error: "card_not_found" }, 404); |
// @mutate supabase/functions/saved-cards/index.ts |     if (use) return json({ error: "card_in_use", use }, 409); |
// @mutate supabase/functions/saved-cards/index.ts |   if (holds.error) throw new Error(`card holds read failed: ${holds.error.message}`); |
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { stripeMock, resetStripeMock } from "./mocks/stripe";

const MEMBER = "11111111-2222-4333-8444-555555555555";
const CUSTOMER = "cus_mine";

let fn: EdgeHarness;
const ask = async (body: Record<string, unknown>) => {
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer user-jwt" }, body }));
  return { status: res.status, body: await res.json() as Record<string, unknown> };
};
const remove = (id = "pm_1") => ask({ action: "remove", payment_method_id: id });

beforeEach(async () => {
  resetSupabaseMock();
  resetSharedMocks();
  resetStripeMock();
  resetEnv();
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", STRIPE_SECRET_KEY: "sk_test_cards" });
  scenario.authUser = { id: MEMBER, email: "member@test.dev" };
  scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: CUSTOMER }] };
  for (const table of ["job_card_holds", "shop_orders", "jobs"]) scenario.reads[table] = { rows: [] };
  stripeMock.paymentMethods.list.mockResolvedValue({
    data: [{ id: "pm_1", customer: CUSTOMER, card: { brand: "visa", last4: "4242", exp_month: 4, exp_year: 2030, fingerprint: "secret" } }],
  });
  stripeMock.paymentMethods.retrieve.mockResolvedValue({ id: "pm_1", customer: CUSTOMER });
  stripeMock.subscriptions.list.mockResolvedValue({ data: [] });
  fn = await loadEdgeFunction("saved-cards");
});

describe("saved-cards: list", () => {
  it("answers brand, last 4 and expiry of the member's own customer, nothing more", async () => {
    expect(await ask({ action: "list" })).toEqual({
      status: 200, body: { cards: [{ id: "pm_1", brand: "visa", last4: "4242", exp_month: 4, exp_year: 2030 }] },
    });
    expect(stripeMock.paymentMethods.list).toHaveBeenCalledWith(expect.objectContaining({ customer: CUSTOMER }));
  });

  it("a member who never paid has no cards, and no customer is looked up by email or created", async () => {
    scenario.reads.stripe_customers = { rows: [] };
    expect(await ask({ action: "list" })).toEqual({ status: 200, body: { cards: [] } });
    expect(stripeMock.customers.list).not.toHaveBeenCalled();
    expect(stripeMock.customers.create).not.toHaveBeenCalled();
  });

  it("signed out is 401 and an unknown action is 400", async () => {
    expect((await ask({ action: "charge" })).status).toBe(400);
    scenario.authUser = null;
    expect((await ask({ action: "list" })).status).toBe(401);
  });
});

describe("saved-cards: remove", () => {
  it("detaches a card nothing needs, and drops Declutter's own copy of it", async () => {
    expect(await remove()).toEqual({ status: 200, body: { removed: true } });
    expect(stripeMock.paymentMethods.detach).toHaveBeenCalledWith("pm_1");
    const gone = scenario.writes.find((w) => w.table === "declutter_buyer_cards");
    expect(gone?.op).toBe("delete");
    expect(gone?.filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ column: "user_id", value: MEMBER }), expect.objectContaining({ column: "payment_method_id", value: "pm_1" }),
    ]));
  });

  it("another person's card reads as not found and is never detached", async () => {
    stripeMock.paymentMethods.retrieve.mockResolvedValue({ id: "pm_1", customer: "cus_someone_else" });
    expect(await remove()).toEqual({ status: 404, body: { error: "card_not_found" } });
    expect((await remove("not-a-card")).status).toBe(404);
    expect(stripeMock.paymentMethods.detach).not.toHaveBeenCalled();
  });

  const uses: Array<[string, () => void]> = [
    ["job", () => { scenario.reads.job_card_holds = { rows: [{ job_id: "j1" }] }; }],
    ["shop_order", () => { scenario.reads.shop_orders = { rows: [{ id: "o1" }] }; }],
    ["series", () => {
      scenario.reads.jobs = { rows: [{ id: "j1", stripe_payment_intent_id: "pi_1" }] };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_1", payment_method: "pm_1" });
    }],
    ["membership", () => { stripeMock.subscriptions.list.mockResolvedValue({ data: [{ id: "sub_1", status: "past_due", default_payment_method: "pm_1" }] }); }],
  ];
  it.each(uses)("a card still promised to a %s stays, and says so", async (use, arrange) => {
    arrange();
    expect(await remove()).toEqual({ status: 409, body: { error: "card_in_use", use } });
    expect(stripeMock.paymentMethods.detach).not.toHaveBeenCalled();
  });

  it("a check that could not be read never counts as free to remove", async () => {
    scenario.reads.job_card_holds = { rows: [], error: { message: "timeout" } };
    expect((await remove()).status).toBe(503);
    expect(stripeMock.paymentMethods.detach).not.toHaveBeenCalled();
  });
});
