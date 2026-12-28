/**
 * VD-10 Bump (owner OK 2026-12-11, "$1 a day or $5 for 7 days"). The REAL edge sources through the harness (Stripe and
 * Supabase doubled: Stripe is LIVE on prod, nothing here reaches it). Who may bump what and the price live in SQL
 * (src/test/pglite/declutterListingBump.pglite.mjs); this file proves the money edges:
 *   - declutter-checkout bump: real money (owner 2026-12-11 11:35 PM, "Yes, charge real money"): a live-mode seller gets
 *     a LIVE-mode page and a test account a test-mode one; either way ONE platform page for exactly the amount SQL answered (never a number from the request), no transfer, card
 *     only, metadata kind declutter_bump, keyed by the attempt; an already-paid row opens nothing;
 *   - stripe-webhook: only a PAID bump page reaches declutter_bump_paid with the page and the amount Stripe charged; a
 *     page SQL refuses (wrong page, wrong amount, listing gone) pages staff to refund; a paid bump queues the receipt.
 *
 * @mutate supabase/functions/declutter-checkout/index.ts | body.platform === "ios" \|\| req.headers.get("Origin") === "capacitor://localhost" | body.platform === "ios"
 * @mutate supabase/functions/declutter-checkout/index.ts | body.platform === "ios" \|\| req.headers.get("Origin") === "capacitor://localhost" | req.headers.get("Origin") === "capacitor://localhost"
 * @mutate supabase/functions/declutter-checkout/index.ts |   const { data, error } = await asSeller.rpc("declutter_bump_start", |   if (mode !== "test") return json({ error: "bump_test_only" }, 409);\n  const { data, error } = await asSeller.rpc("declutter_bump_start",
 * @mutate supabase/functions/declutter-checkout/index.ts |         unit_amount: row.amount_cents, |         unit_amount: Number(body.cents ?? row.amount_cents),
 * @mutate supabase/functions/declutter-checkout/index.ts |   if (row.status === "paid") return json({ error: "bump_already_paid" }, 409); |
 * @mutate supabase/functions/declutter-checkout/index.ts |     if (body.action === "bump") return await bump(body, user, asMember, admin); |
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |   if (meta.kind === "declutter_bump") return settleBump(session, meta, ctx); |
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |   if (session.payment_status !== "paid") {\n    logStep("Declutter bump session completed unpaid" |   if (false) {\n    logStep("Declutter bump session completed unpaid"
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |   if (answer.result !== "paid" && answer.result !== "already") { |   if (false) {
 * @mutate supabase/functions/declutter-checkout/index.ts |         await pageStripe.checkout.sessions.expire(row.stripe_session_id); |         void 0;
 * @mutate supabase/functions/_shared/stripeMode.ts | "declutter_delivery_tip", "declutter_bump", | "declutter_delivery_tip",
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";
import { resetStripeMock, stripeMock } from "./mocks/stripe";
import { resetEmailMocks } from "./mocks/email";
import { isRoutedTestCheckout } from "../../../supabase/functions/_shared/stripeMode";

const SELLER = "0000000e-0000-4000-8000-000000000001";
const ITEM = "0000000e-0000-4000-8000-0000000000aa";
const BUMP = "0000000e-0000-4000-8000-0000000000bb";
const ATTEMPT = "0000000e-0000-4000-8000-0000000000cc";

function env() {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_declutter", STRIPE_TEST_SECRET_KEY: "sk_test_declutter", STRIPE_WEBHOOK_SECRET: "whsec_live",
  });
}
const rpcs = (name: string) => (scenario.rpcCalls ?? []).filter((c) => c.name === name);
const titles = () => (slackAlerts as Array<{ title?: unknown }>).map((a) => String(a.title));

/** The seller is an enrolled TEST account (test_accounts row AND profiles.is_seed), so Stripe mode is test. */
function enrolTestSeller() {
  scenario.reads.test_accounts = { rows: [{ user_id: SELLER }] };
  scenario.reads.profiles = {
    rows: [{ user_id: SELLER, email: "seller@test.dev", language: "en", is_seed: true }],
    selectOverrides: [{ includes: "user_id, is_seed", result: { rows: [{ user_id: SELLER, is_seed: true }] } }],
  };
}

beforeEach(() => {
  resetEnv(); resetStripeMock(); resetSupabaseMock(); resetSharedMocks(); resetEmailMocks();
  scenario.reads.test_accounts = { rows: [] };
  scenario.reads.ban_settlement_queue = { rows: [] };
  scenario.reads.payout_holds = { rows: [] };
});

describe("declutter-checkout: bump", () => {
  async function call(body: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
    env();
    scenario.authUser = { id: SELLER, email: "seller@test.dev" };
    const fn = await loadEdgeFunction("declutter-checkout");
    return fn.fetch(fn.request({ headers: { Authorization: "Bearer seller-jwt", ...headers },
      body: { action: "bump", item_id: ITEM, days: 7, bump_attempt_id: ATTEMPT, ...body } }));
  }
  function ready(row: Record<string, unknown> = {}) {
    enrolTestSeller();
    scenario.rpc.feature_enabled_for_user = true;
    scenario.rpc.declutter_bump_start = [{ bump_id: BUMP, amount_cents: 500, days: 7, title: "Oak dresser", status: "pending", stripe_session_id: null, ...row }];
    scenario.rpc.declutter_bump_attach = true;
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_test_bump", url: "https://checkout.stripe.test/bump" });
  }

  it("a live-mode seller is charged for real: a LIVE-mode page for SQL's amount (owner 12-11, no test-only block)", async () => {
    ready();
    scenario.reads.test_accounts = { rows: [] };
    scenario.reads.profiles = { rows: [] };
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_bump", url: "https://checkout.stripe.test/bump" });
    scenario.rpc.declutter_bump_attach = true;
    const res = await call();
    expect(res.status).toBe(200);
    expect(rpcs("declutter_bump_start")).toHaveLength(1);
    expect(stripeMock.__keys).toContain("sk_live_declutter");
    expect(stripeMock.__keys).not.toContain("sk_test_declutter");
    const [params] = stripeMock.checkout.sessions.create.mock.calls[0];
    expect(params.line_items[0].price_data.unit_amount).toBe(500);
    expect(rpcs("declutter_bump_attach")[0]?.args).toEqual({ p_bump_id: BUMP, p_session_id: "cs_live_bump" });
  });

  // Roadmap F5 (Apple's rules): paid boosts sell on the website only. The live update already on phones shows the button
  // and sends no `platform`, so the app's own origin is refused too.
  it("the iPhone app is refused before any row or page, and the website is not (IOS-04, MON-01)", async () => {
    ready();
    for (const [body, headers] of [
      [{ platform: "ios" }, {}],
      [{}, { Origin: "capacitor://localhost" }],
    ] as Array<[Record<string, unknown>, Record<string, string>]>) {
      const res = await call(body, headers);
      expect(res.status).toBe(403);
      expect(JSON.parse(await res.text()).error).toBe("bump_website_only");
    }
    expect(rpcs("declutter_bump_start")).toHaveLength(0);
    expect(stripeMock.checkout.sessions.create.mock.calls).toHaveLength(0);
    expect((await call({ platform: "web" }, { Origin: "https://www.louisianahelpr.com" })).status).toBe(200);
  });

  it("one platform page for exactly SQL's amount, card only, kind declutter_bump, keyed by the attempt", async () => {
    ready();
    const res = await call({ cents: 1 });
    expect(res.status).toBe(200);
    expect(JSON.parse(await res.text()).url).toBe("https://checkout.stripe.test/bump");
    expect(rpcs("declutter_bump_start")[0]?.args).toEqual({ p_item_id: ITEM, p_days: 7, p_attempt_id: ATTEMPT });
    const [params, opts] = stripeMock.checkout.sessions.create.mock.calls[0];
    expect(params.mode).toBe("payment");
    expect(params.line_items).toHaveLength(1);
    expect(params.line_items[0].price_data.unit_amount).toBe(500);
    expect(params.line_items[0].price_data.product_data.name).toBe("Bump, 7 days");
    expect(params.payment_method_types).toEqual(["card"]);
    expect(params.payment_intent_data.transfer_data).toBeUndefined();
    expect(params.payment_intent_data.application_fee_amount).toBeUndefined();
    expect(params.metadata).toMatchObject({ kind: "declutter_bump", bump_id: BUMP, item_id: ITEM, seller_id: SELLER, days: "7", amount_cents: "500" });
    expect(String(opts?.idempotencyKey)).toContain(`declutter-bump-${BUMP}-c500`);
    expect(rpcs("declutter_bump_attach")[0]?.args).toEqual({ p_bump_id: BUMP, p_session_id: "cs_test_bump" });
    expect(isRoutedTestCheckout({ id: "cs_test_bump", mode: "payment", metadata: params.metadata })).toBe(true);
  });

  // Review of 2026-12-28: the row was drawn again after paying (a new attempt id) and Stripe's notice had not landed yet.
  // @mutate supabase/functions/declutter-checkout/index.ts |   if (await anyPagePaid(stripe.checkout.sessions, pageIds(bumpRows), mode)) return json({ error: "bump_already_paid" }, 409); |
  // @mutate supabase/functions/declutter-checkout/index.ts |     .not("stripe_session_id", "is", null) // as the tip's read\n |
  // @mutate supabase/functions/declutter-checkout/index.ts |     .is("paid_at", null) // paid but never applied |     // paid but never applied
  // @mutate supabase/functions/declutter-checkout/index.ts |   if (bumpRowsErr) { |   if (false) {
  it("a new attempt for a bump paid moments ago, not recorded yet: already paid, no second page; an unpaid one opens a page", async () => {
    ready();
    scenario.reads.declutter_bumps = { rows: [{ stripe_session_id: "cs_test_first" }] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_test_first", status: "complete" });
    const res = await call();
    expect(res.status).toBe(409);
    expect(JSON.parse(await res.text()).error).toBe("bump_already_paid");
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    const read = scenario.readQueries.find((r) => r.table === "declutter_bumps")!;
    expect(read.filters.filter((f) => f.op === "eq").map((f) => [f.column, f.value])).toEqual([["item_id", ITEM], ["seller_id", SELLER], ["days", 7], ["status", "pending"]]);
    expect(read.filters, "refused tries can push the paid page out of the five").toContainEqual({ op: "not", column: "stripe_session_id", value: null, operator: "is" });
    expect(read.filters, "a bump paid after the item sold still says 'already went through' once it is relisted").toContainEqual({ op: "is", column: "paid_at", value: null });

    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_test_first", status: "expired" });
    expect((await call()).status).toBe(200);
    scenario.reads.declutter_bumps = { error: { message: "boom" } };
    stripeMock.checkout.sessions.create.mockClear();
    expect((await call()).status, "opened a page on a guess").toBe(503);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("an open page of the other kind is closed before a new attempt can open one (no two payable pages)", async () => {
    ready({ stripe_session_id: "cs_test_old" });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_test_old", status: "open", ui_mode: "embedded", client_secret: "cs_test_old_secret" });
    const res = await call();
    expect(res.status).toBe(409);
    expect(JSON.parse(await res.text()).error).toBe("bump_page_closed");
    expect(stripeMock.checkout.sessions.expire).toHaveBeenCalledWith("cs_test_old");
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("an already-paid row opens nothing", async () => {
    ready({ status: "paid" });
    const res = await call();
    expect(res.status).toBe(409);
    expect(JSON.parse(await res.text()).error).toBe("bump_already_paid");
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });
});

describe("stripe-webhook: a bump page completed", () => {
  async function deliver(session: Record<string, unknown> = {}, answer: unknown = { result: "paid", bumped_until: "2026-12-19T12:00:00Z", item_id: ITEM, seller_id: SELLER }) {
    env();
    const fn = await loadEdgeFunction("stripe-webhook");
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      // The settle step is the same in both modes; the TEST endpoint's own gate (isRoutedTestCheckout) is asserted above.
      id: "evt_bump_1", type: "checkout.session.completed", livemode: true, created: 1_760_000_000,
      data: { object: {
        id: "cs_live_bump", mode: "payment", payment_status: "paid", payment_intent: "pi_bump", amount_total: 500,
        metadata: { kind: "declutter_bump", bump_id: BUMP, item_id: ITEM, seller_id: SELLER, days: "7", amount_cents: "500" },
        ...session,
      } },
    });
    scenario.rpc.declutter_bump_paid = answer;
    scenario.reads.profiles = { rows: [{ user_id: SELLER, email: "seller@test.dev", language: "en" }] };
    scenario.reads.declutter_items = { rows: [{ id: ITEM, title: "Oak dresser" }] };
    return fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=x" } }));
  }

  it("a PAID page reaches declutter_bump_paid with the page and what Stripe charged; nothing else is touched", async () => {
    const res = await deliver();
    expect(res.status).toBe(200);
    expect(rpcs("declutter_bump_paid")[0]?.args).toEqual({ p_bump_id: BUMP, p_session_id: "cs_live_bump", p_amount_cents: 500 });
    expect(rpcs("declutter_mark_order_paid")).toHaveLength(0);
    expect(slackAlerts).toHaveLength(0);
  });

  it("an UNPAID completion changes nothing", async () => {
    await deliver({ payment_status: "unpaid" });
    expect(rpcs("declutter_bump_paid")).toHaveLength(0);
  });

  const notes = () => scenario.writes.filter((w) => w.table === "declutter_bumps");
  it("a page SQL refuses pages staff to refund", async () => {
    await deliver({}, { result: "amount_mismatch" });
    expect(titles().some((t) => /bump paid but not applied/.test(t))).toBe(true);
    expect(notes()).toHaveLength(0);
  });

  // Review of 2026-12-28: the row stayed "waiting for payment", so once the item was relisted a new bump was refused as
  // "already went through" for 24 hours, though it had given no time.
  // @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |   if (answer.result === "item_gone") { |   if (false) {
  it("paid after the item sold or came down: its row says the day it was paid, and staff are still asked to refund", async () => {
    await deliver({}, { result: "item_gone" });
    expect(notes()).toHaveLength(1);
    expect(notes()[0].payload).toEqual({ paid_at: expect.any(String) });
    expect(notes()[0].filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ op: "eq", column: "id", value: BUMP }), expect.objectContaining({ op: "eq", column: "stripe_session_id", value: "cs_live_bump" }),
      expect.objectContaining({ op: "eq", column: "status", value: "pending" }),
    ]));
    expect(titles().filter((t) => /bump paid but not applied/.test(t))).toHaveLength(1);
    // The note failing never costs the refund alert.
    scenario.writeErrors.declutter_bumps = { message: "boom" };
    await deliver({}, { result: "item_gone" });
    expect(titles().filter((t) => /bump paid but not applied/.test(t))).toHaveLength(2);
  });
});
