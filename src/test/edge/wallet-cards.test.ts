/**
 * JOB-108: Settings > Payment methods lists the member's own cards, and lets them pick, add and remove one. Runs the
 * REAL wallet-cards and stripe-webhook sources; Stripe and Supabase are doubled.
 *
 * @mutate supabase/functions/wallet-cards/index.ts |     if (card.type !== "card" \|\| cardOwner(card) !== customerId) return gone(); |     if (card.type !== "card") return gone();
 * @mutate supabase/functions/wallet-cards/index.ts |     if ((holds.data ?? []).length > 0) { |     if (false) {
 * @mutate supabase/functions/wallet-cards/index.ts |     if ((owed.data ?? []).length > 0) { |     if (false) {
 * @mutate supabase/functions/wallet-cards/index.ts |       if (charges === id) { |       if (false) {
 * @mutate supabase/functions/wallet-cards/index.ts |     if (series.error) throw |     if (false) throw
 * @mutate supabase/functions/wallet-cards/index.ts |     if (paysMembership) { |     if (false) {
 * @mutate supabase/functions/wallet-cards/index.ts |       if (others.data.some((pm) => pm.id !== id)) { |       if (false) {
 * @mutate supabase/functions/_shared/walletCards.ts |     metadata: { [WALLET_CHOSEN_AT]: String(chosenAt) }, |     metadata: {},
 * @mutate supabase/functions/stripe-webhook/handlers/walletCard.ts |   if (walletChosenAt(current as Stripe.Customer) > savedAt) { |   if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/walletCard.ts |   if (!member \|\| session.client_reference_id !== member) { |   if (!member) {
 */
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { resetStripeMock, stripeMock } from "./mocks/stripe";
import { enAccount } from "@/lib/i18n/enAccount";

const MEMBER = "11111111-2222-4333-8444-555555555555";
const pm = (id: string, over: Record<string, unknown> = {}) => ({
  id, type: "card", customer: "cus_wallet", created: 1_760_000_100,
  card: { brand: "visa", last4: id.slice(-4), exp_month: 4, exp_year: 2030 }, ...over,
});
const writesTo = (table: string) => scenario.writes.filter((w) => w.table === table);

beforeEach(() => {
  resetSupabaseMock();
  resetSharedMocks();
  resetStripeMock();
  resetEnv();
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_wallet", STRIPE_TEST_SECRET_KEY: "sk_test_wallet", STRIPE_WEBHOOK_SECRET: "whsec_live",
  });
  scenario.authUser = { id: MEMBER, email: "member@example.com" };
  scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_wallet" }] };
  stripeMock.customers.retrieve.mockResolvedValue({ id: "cus_wallet", metadata: {}, invoice_settings: { default_payment_method: "pm_aa1111" } });
  stripeMock.customers.update.mockResolvedValue({ id: "cus_wallet" });
  stripeMock.paymentMethods.list.mockResolvedValue({ data: [pm("pm_bb2222"), pm("pm_aa1111")] });
  stripeMock.paymentMethods.retrieve.mockImplementation(async (id: string) => pm(id));
  stripeMock.paymentMethods.detach.mockResolvedValue({});
  stripeMock.subscriptions.list.mockResolvedValue({ data: [] });
});

async function call(body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("wallet-cards");
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer member-jwt" }, body }));
  return { status: res.status, body: await res.json() };
}

describe("wallet-cards", () => {
  it("lists the member's cards, the automatic one first and the one a job is holding marked", async () => {
    scenario.reads.job_card_holds = { rows: [{ payment_method_id: "pm_bb2222" }] };
    const { status, body } = await call({ action: "list" });
    expect(status).toBe(200);
    expect(body.cards).toEqual([
      { id: "pm_aa1111", brand: "visa", last4: "1111", exp_month: 4, exp_year: 2030, is_default: true, in_use: false },
      { id: "pm_bb2222", brand: "visa", last4: "2222", exp_month: 4, exp_year: 2030, is_default: false, in_use: true },
    ]);
  });

  it("a member with no Stripe customer has no cards, not an error", async () => {
    scenario.reads.stripe_customers = { rows: [] };
    expect(await call({ action: "list" })).toEqual({ status: 200, body: { cards: [] } });
    expect(stripeMock.paymentMethods.list).not.toHaveBeenCalled();
  });

  it("choosing a card makes it the default, stamps when, and moves waiting holds to it", async () => {
    const { status } = await call({ action: "default", payment_method: "pm_bb2222" });
    expect(status).toBe(200);
    const [customer, patch] = stripeMock.customers.update.mock.calls[0];
    expect(customer).toBe("cus_wallet");
    expect(patch.invoice_settings).toEqual({ default_payment_method: "pm_bb2222" });
    expect(Number(patch.metadata.wallet_chosen_at)).toBeGreaterThan(1_760_000_000);
    expect(writesTo("job_card_holds")).toHaveLength(2);
    expect(stripeMock.paymentIntents.create).not.toHaveBeenCalled();
  });

  it("a card on someone else's customer is not found, and nothing changes", async () => {
    stripeMock.paymentMethods.retrieve.mockResolvedValue(pm("pm_zz9999", { customer: "cus_someone_else" }));
    for (const action of ["default", "remove"]) {
      expect(await call({ action, payment_method: "pm_zz9999" })).toEqual({ status: 404, body: { error: enAccount["acct.cards.why.gone"] } });
    }
    expect(stripeMock.customers.update).not.toHaveBeenCalled();
    expect(stripeMock.paymentMethods.detach).not.toHaveBeenCalled();
    expect(writesTo("declutter_buyer_cards")).toHaveLength(0);
  });

  it("removes a card nothing is waiting on, our copy of it included", async () => {
    expect(await call({ action: "remove", payment_method: "pm_bb2222" })).toEqual({ status: 200, body: { ok: true } });
    expect(stripeMock.paymentMethods.detach).toHaveBeenCalledWith("pm_bb2222");
    expect(writesTo("declutter_buyer_cards")).toHaveLength(1);
  });

  it("the last card can go even though it is the automatic one", async () => {
    stripeMock.paymentMethods.list.mockResolvedValue({ data: [pm("pm_aa1111")] });
    expect((await call({ action: "remove", payment_method: "pm_aa1111" })).status).toBe(200);
    expect(stripeMock.paymentMethods.detach).toHaveBeenCalledWith("pm_aa1111");
  });

  it.each([
    ["job", "pm_bb2222", () => { scenario.reads.job_card_holds = { rows: [{ job_id: "job-1" }] }; }],
    ["shop", "pm_bb2222", () => { scenario.reads.shop_orders = { rows: [{ id: "order-1" }] }; }],
    ["series", "pm_bb2222", () => {
      scenario.reads.jobs = { rows: [{ id: "job-1", stripe_payment_intent_id: "pi_1" }] };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_1", payment_method: "pm_bb2222", created: 1_760_000_000 });
    }],
    ["member", "pm_bb2222", () => { stripeMock.subscriptions.list.mockResolvedValue({ data: [{ status: "active", default_payment_method: "pm_bb2222" }] }); }],
    ["default", "pm_aa1111", () => {}],
  ] as const)("refuses to remove a card still in use, with the reason (%s)", async (why, id, arrange) => {
    arrange();
    expect(await call({ action: "remove", payment_method: id })).toEqual({ status: 409, body: { error: enAccount[`acct.cards.why.${why}`] } });
    expect(stripeMock.paymentMethods.detach).not.toHaveBeenCalled();
  });

  it("a repeating job that already moved to a card chosen later lets the old card go", async () => {
    scenario.reads.jobs = { rows: [{ id: "job-1", stripe_payment_intent_id: "pi_1" }] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_1", payment_method: "pm_bb2222", created: 1_760_000_000 });
    stripeMock.customers.retrieve.mockResolvedValue({ id: "cus_wallet", metadata: { wallet_chosen_at: "1760000500" }, invoice_settings: { default_payment_method: "pm_aa1111" } });
    expect((await call({ action: "remove", payment_method: "pm_bb2222" })).status).toBe(200);
  });

  it("a membership waiting on a payment still holds its card", async () => {
    for (const status of ["incomplete", "paused"]) {
      stripeMock.subscriptions.list.mockResolvedValue({ data: [{ status, default_payment_method: "pm_bb2222" }] });
      expect((await call({ action: "remove", payment_method: "pm_bb2222" })).body).toEqual({ error: enAccount["acct.cards.why.member"] });
    }
    expect(stripeMock.paymentMethods.detach).not.toHaveBeenCalled();
  });

  it("a repeating job whose payment Stripe no longer has lets the card go; any other Stripe error does not", async () => {
    scenario.reads.jobs = { rows: [{ id: "job-1", stripe_payment_intent_id: "pi_1" }] };
    stripeMock.paymentIntents.retrieve.mockRejectedValue(Object.assign(new Error("down"), { code: "api_error" }));
    expect((await call({ action: "remove", payment_method: "pm_bb2222" })).status).toBe(500);
    expect(stripeMock.paymentMethods.detach).not.toHaveBeenCalled();
    stripeMock.paymentIntents.retrieve.mockRejectedValue(Object.assign(new Error("No such payment_intent"), { code: "resource_missing" }));
    expect((await call({ action: "remove", payment_method: "pm_bb2222" })).status).toBe(200);
  });

  it("a check that could not be read never counts as free to remove", async () => {
    scenario.reads.jobs = { rows: [], error: { message: "timeout" } };
    expect((await call({ action: "remove", payment_method: "pm_bb2222" })).status).toBe(500);
    expect(stripeMock.paymentMethods.detach).not.toHaveBeenCalled();
  });

  it("adding opens Stripe's card page on the member's own customer; nothing is charged", async () => {
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_1", url: "https://checkout.stripe.com/c/1" });
    expect(await call({ action: "add" })).toEqual({ status: 200, body: { url: "https://checkout.stripe.com/c/1" } });
    expect(stripeMock.checkout.sessions.create.mock.calls[0][0]).toMatchObject({
      mode: "setup", customer: "cus_wallet", client_reference_id: MEMBER, metadata: { kind: "wallet_card", user_id: MEMBER },
    });
  });

  it("every refusal sentence has its Spanish twin's English key, word for word", () => {
    const src = readFileSync("supabase/functions/wallet-cards/index.ts", "utf8");
    const reasons = Object.entries(enAccount).filter(([k]) => k.startsWith("acct.cards.why."));
    expect(reasons).toHaveLength(8);
    for (const [k, v] of reasons) expect(src, k).toContain(`"${v}"`);
  });
});

describe("a card added on Stripe's page (webhook)", () => {
  async function deliver(session: Record<string, unknown> = {}) {
    const fn = await loadEdgeFunction("stripe-webhook");
    stripeMock.setupIntents.retrieve.mockResolvedValue({ id: "seti_1", status: "succeeded", payment_method: pm("pm_cc3333") });
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: "evt_1", type: "checkout.session.completed", livemode: true, created: 1_760_000_200,
      data: { object: { id: "cs_1", mode: "setup", setup_intent: "seti_1", client_reference_id: MEMBER, metadata: { kind: "wallet_card", user_id: MEMBER }, ...session } },
    });
    return fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=x" } }));
  }

  it("becomes the card for automatic payments", async () => {
    expect((await deliver()).status).toBe(200);
    expect(stripeMock.customers.update).toHaveBeenCalledWith("cus_wallet", {
      invoice_settings: { default_payment_method: "pm_cc3333" }, metadata: { wallet_chosen_at: "1760000100" },
    });
  });

  it("a late delivery never undoes a card the member picked since", async () => {
    stripeMock.customers.retrieve.mockResolvedValue({ id: "cus_wallet", metadata: { wallet_chosen_at: "1760000900" } });
    expect((await deliver()).status).toBe(200);
    expect(stripeMock.customers.update).not.toHaveBeenCalled();
  });

  it("a session that names two different members is ignored", async () => {
    expect((await deliver({ client_reference_id: "someone-else" })).status).toBe(200);
    expect(stripeMock.customers.update).not.toHaveBeenCalled();
  });
});
