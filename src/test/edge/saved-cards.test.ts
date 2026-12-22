/**
 * V-322: Settings > Payment methods lists a member's own saved cards and removes one. Runs the REAL saved-cards
 * source; Stripe and Supabase are doubled.
 *
 * @mutate supabase/functions/saved-cards/index.ts |     if (owner !== customerId) return | if (owner === "never") return
 * @mutate supabase/functions/saved-cards/index.ts |   if ((holds.data ?? []).length > 0) return true; |
 * @mutate supabase/functions/saved-cards/index.ts |   if (holds.error) throw new Error(`job_card_holds read failed: ${holds.error.message}`); |
 * @mutate supabase/functions/saved-cards/index.ts |   if ((orders.data ?? []).length > 0) return true; |
 * @mutate supabase/functions/saved-cards/index.ts |       if (idOf(pi.payment_method) === cardId) return true; |
 * @mutate supabase/functions/saved-cards/index.ts |       if ((e as { code?: unknown } \| null)?.code !== "resource_missing") throw e; |
 * @mutate supabase/functions/saved-cards/index.ts |   if (liveSubs.some((s) => idOf(s.default_payment_method) === cardId)) return true; |
 * @mutate supabase/functions/saved-cards/index.ts |     if (!customer.deleted && idOf(customer.invoice_settings?.default_payment_method) === cardId) return true; |
 * @mutate supabase/functions/saved-cards/index.ts |     if (clearError) throw new Error(`declutter_buyer_cards delete failed: ${clearError.message}`); |
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "./harness";
import { resetEnv, setEnv } from "./mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { resetStripeMock, stripeMock } from "./mocks/stripe";

const MEMBER = "11111111-2222-4333-8444-555555555555";
const WALLET = "cus_wallet";
const CARD = "pm_mine1";

async function call(body: Record<string, unknown>) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_x", STRIPE_TEST_SECRET_KEY: "sk_test_x",
  });
  const fn = await loadEdgeFunction("saved-cards");
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer user-jwt" }, body }));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
const remove = (id = CARD) => call({ action: "remove", card_id: id });

describe("saved-cards", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    resetEnv();
    scenario.authUser = { id: MEMBER, email: "member@test.dev" };
    scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: WALLET }] };
    stripeMock.paymentMethods.list.mockResolvedValue({
      data: [{ id: CARD, customer: WALLET, card: { brand: "visa", last4: "4242", exp_month: 4, exp_year: 2030, fingerprint: "secret_fp" }, billing_details: { name: "Private" } }],
    });
    stripeMock.paymentMethods.retrieve.mockResolvedValue({ id: CARD, customer: WALLET });
    stripeMock.paymentMethods.detach.mockResolvedValue({ id: CARD });
    stripeMock.subscriptions.list.mockResolvedValue({ data: [] });
  });

  it("lists the stored wallet's cards with only what the page shows, never looked up by email", async () => {
    const r = await call({ action: "list" });
    expect(r.body).toEqual({ cards: [{ id: CARD, brand: "visa", last4: "4242", exp_month: 4, exp_year: 2030 }] });
    expect(stripeMock.paymentMethods.list).toHaveBeenCalledWith(expect.objectContaining({ customer: WALLET, type: "card" }));
    expect(stripeMock.customers.list).not.toHaveBeenCalled();
  });

  it("no wallet yet is an empty list, with no Stripe call", async () => {
    scenario.reads.stripe_customers = { rows: [] };
    expect((await call({ action: "list" })).body).toEqual({ cards: [] });
    expect(stripeMock.paymentMethods.list).not.toHaveBeenCalled();
  });

  it("removes a free card: Declutter's copy for this member and card, then Stripe", async () => {
    const r = await remove();
    expect(r).toEqual({ status: 200, body: { removed: true } });
    expect(stripeMock.paymentMethods.detach).toHaveBeenCalledWith(CARD);
    const del = (scenario.writes ?? []).find((w) => w.table === "declutter_buyer_cards");
    expect(del?.filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ op: "eq", column: "user_id", value: MEMBER }),
      expect.objectContaining({ op: "eq", column: "payment_method_id", value: CARD }),
    ]));
  });

  it("another member's card is 'not found' and is never detached", async () => {
    stripeMock.paymentMethods.retrieve.mockResolvedValue({ id: CARD, customer: "cus_someone_else" });
    expect(await remove()).toEqual({ status: 404, body: { error: "card_not_found" } });
    expect(stripeMock.paymentMethods.detach).not.toHaveBeenCalled();
  });

  it("a malformed card id never reaches Stripe", async () => {
    expect((await remove("pm_x/../cus_1")).status).toBe(400);
    expect(stripeMock.paymentMethods.retrieve).not.toHaveBeenCalled();
  });

  const busy: Array<[string, () => void]> = [
    ["an open job card hold", () => { scenario.reads.job_card_holds = { rows: [{ job_id: "j1" }] }; }],
    ["the unpaid half of a custom order", () => { scenario.reads.shop_orders = { rows: [{ id: "o1" }] }; }],
    ["a repeating job", () => {
      scenario.reads.jobs = { rows: [{ id: "j2", stripe_payment_intent_id: "pi_1" }] };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_1", payment_method: CARD });
    }],
    ["a membership with this card", () => { stripeMock.subscriptions.list.mockResolvedValue({ data: [{ id: "s", status: "active", default_payment_method: CARD }] }); }],
    ["a membership billed to the default card", () => {
      stripeMock.subscriptions.list.mockResolvedValue({ data: [{ id: "s", status: "past_due", default_payment_method: null }] });
      stripeMock.customers.retrieve.mockResolvedValue({ id: WALLET, invoice_settings: { default_payment_method: CARD } });
    }],
  ];
  it.each(busy)("a card needed by %s is refused and kept", async (_n, arrange) => {
    arrange();
    expect(await remove()).toEqual({ status: 409, body: { error: "card_in_use" } });
    expect(stripeMock.paymentMethods.detach).not.toHaveBeenCalled();
  });

  const unknown: Array<[string, () => void]> = [
    ["the card-hold read fails", () => { scenario.reads.job_card_holds = { error: { message: "timeout" } }; }],
    ["a repeating job's payment cannot be read", () => {
      scenario.reads.jobs = { rows: [{ id: "j2", stripe_payment_intent_id: "pi_1" }] };
      stripeMock.paymentIntents.retrieve.mockRejectedValue(Object.assign(new Error("down"), { code: "api_error" }));
    }],
  ];
  it.each(unknown)("when %s, nothing is removed", async (_n, arrange) => {
    arrange();
    const r = await remove();
    expect(r).toEqual({ status: 500, body: { error: "cards_unavailable" } });
    expect(stripeMock.paymentMethods.detach).not.toHaveBeenCalled();
  });

  it("a failed clean-up of Declutter's copy leaves the card on Stripe, so the tap can be repeated", async () => {
    scenario.writeErrors.declutter_buyer_cards = { message: "timeout" };
    expect((await remove()).status).toBe(500);
    expect(stripeMock.paymentMethods.detach).not.toHaveBeenCalled();
  });
});
