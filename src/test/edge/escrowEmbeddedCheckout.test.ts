/**
 * JOB-109 (owner 2026-11-27: checkout never leaves the site): a JOB payment (create-payment action "escrow") opens
 * Stripe's Embedded Checkout inside our own sheet on the website, for the people the `embedded_checkout` switch covers.
 *
 * Only the presentation may differ. For each of the four sessions the action can make (charged now, card held, card
 * saved for a later hold, the rest of a gift-paid job), on the REAL function (edge harness):
 *   1. Embedded and hosted carry the same parameters apart from ui_mode + return_url against success_url + cancel_url:
 *      amounts, fees, metadata, capture and saved-card settings, customer, API version. The key gains ":embedded".
 *   2. Switch off, a native request, no publishable key, or a client that never asked: the hosted page exactly.
 *   3. The page made before (either kind) is expired before the new one, so a job never has two payable pages.
 *   4. Pay in 4 stays hosted (Klarna and Afterpay leave for their own site, where a cancel must not land on
 *      payment-success).
 *
 * @mutate supabase/functions/create-payment/index.ts |     const surface = payInFour ? "hosted" as const : await | const surface = await
 * @mutate supabase/functions/create-payment/index.ts |     const embeddedReturnUrl = buildRedirectUrl(`/payment-success?job_id=${jobId}`, false); |     const embeddedReturnUrl = buildRedirectUrl(`/payment-success`, false);
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { buildFeeQuote } from "../../../supabase/functions/_shared/jobCheckout";

const POSTER = { id: "poster-1", email: "poster@test.com" };
const JOB = "11111111-1111-4111-8111-111111111111";
const PK = "pk_live_helprEscrowTest1";
const HOSTED_URL = "https://checkout.stripe.test/cs";
const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

interface Shape { name: string; hold: boolean; days: number; gift?: boolean; cardHold?: string }
const SHAPES: Shape[] = [
  { name: "charged now", hold: false, days: 2 },
  { name: "card held", hold: true, days: 2, cardHold: "hold" },
  { name: "card saved for a later hold", hold: true, days: 20, cardHold: "scheduled" },
  { name: "the rest of a gift-paid job", hold: false, days: 2, gift: true },
];

function seed(shape: Shape, opts: { switchOn?: boolean; key?: string; priorSession?: string } = {}) {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_escrow",
    ...(opts.key === "" ? {} : { STRIPE_PUBLISHABLE_KEY: PK }),
  });
  scenario.authUser = POSTER;
  stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_existing" }] });
  scenario.reads.jobs = {
    rows: [{ id: JOB, customer_id: POSTER.id, budget: 100, category: "yard_work", title: "Mow", status: "open",
      payment_status: "unpaid", date_needed: dayFromNow(shape.days), start_time: null, stripe_session_id: opts.priorSession ?? null }],
  };
  scenario.reads.platform_settings = { rows: [{ customer_fee_percent: 10, helper_fee_percent: 12, onboarding_fee_cents: 200 }] };
  scenario.reads.profiles = { rows: [{ onboarding_fee_paid: true }] };
  scenario.reads.job_quote_requests = { rows: [] };
  scenario.reads.gift_cards = { rows: [{ id: "gift-1", parent_credit_id: null, stripe_session_id: "cs_live_gift", recipient_id: POSTER.id }] };
  scenario.rpc.redeem_gift_card = { outcome: "needs_payment", difference_cents: 1500, applied_cents: 8500 };
  scenario.rpc.feature_enabled_for_user = (a?: unknown) => {
    const key = (a as { p_key?: string })?.p_key;
    return (key === "embedded_checkout" && opts.switchOn !== false) || (key === "card_hold_at_post" && shape.hold);
  };
  stripeMock.checkout.sessions.create.mockImplementation(async (p: { ui_mode?: string }) =>
    p.ui_mode === "embedded"
      ? { id: "cs_live_new", status: "open", ui_mode: "embedded", url: null, client_secret: "cs_live_new_secret_q" }
      : { id: "cs_live_new", status: "open", url: HOSTED_URL });
}

async function pay(shape: Shape, body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("create-payment", { reuseModule: true });
  const res = await fn.fetch(fn.request({
    headers: { Authorization: "Bearer test-jwt" },
    body: { action: "escrow", jobId: JOB, ...(shape.gift ? { giftCardId: "gift-1" } : {}), ...body },
  }));
  const [params, opts] = (stripeMock.checkout.sessions.create.mock.calls[0] ?? []) as [Record<string, any>, Record<string, any>];
  return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown>, params, opts };
}

/** Everything but how the page is shown and where it returns to. */
const money = ({ ui_mode: _u, return_url: _r, success_url: _s, cancel_url: _c, ...rest }: Record<string, any>) => rest;

describe("create-payment escrow: embedded page on the website (JOB-109)", () => {
  beforeEach(() => resetEnv());
  afterEach(() => resetEnv());

  it.each(SHAPES)("$name: embedded carries exactly the hosted session's money and metadata", async (shape) => {
    seed(shape);
    const hosted = await pay(shape, {});
    seed(shape);
    const embedded = await pay(shape, { embedded: true, native: false });

    expect(hosted.status).toBe(200);
    expect(hosted.body).toEqual({ url: HOSTED_URL, ...(shape.cardHold ? { cardHold: shape.cardHold } : {}) });
    expect(hosted.params.ui_mode).toBeUndefined();
    expect(hosted.params.success_url).toContain(`/payment-success?job_id=${JOB}`);
    expect(hosted.params.cancel_url).toBeTruthy();

    expect(embedded.status).toBe(200);
    expect(embedded.body).toEqual({
      client_secret: "cs_live_new_secret_q", publishable_key: PK, ...(shape.cardHold ? { cardHold: shape.cardHold } : {}),
    });
    expect(embedded.params.ui_mode).toBe("embedded");
    expect(embedded.params.return_url).toBe(`https://www.louisianahelpr.com/payment-success?job_id=${JOB}`);
    expect(embedded.params).not.toHaveProperty("success_url");
    expect(embedded.params).not.toHaveProperty("cancel_url");

    // Not two empty objects: the session names the job, and an amount or the amount to hold later.
    expect(JSON.stringify(money(hosted.params))).toContain(JOB);
    expect(hosted.params.line_items?.[0]?.price_data?.unit_amount ?? Number(hosted.params.metadata?.hold_amount_cents)).toBeGreaterThan(0);
    expect(money(embedded.params)).toEqual(money(hosted.params));

    const { idempotencyKey: hostedKey, ...hostedOpts } = hosted.opts;
    const { idempotencyKey: embeddedKey, ...embeddedOpts } = embedded.opts;
    expect(embeddedOpts).toEqual(hostedOpts);
    expect(hostedKey).not.toContain("embedded");
    expect(embeddedKey.replace(":embedded", "")).toBe(hostedKey);
    expect(embeddedKey).not.toBe(hostedKey);
  });

  it.each(SHAPES)("$name: switch off, native, no publishable key or not asked: the hosted page", async (shape) => {
    seed(shape);
    const base = await pay(shape, {});
    for (const c of [
      { seedOpts: { switchOn: false }, body: { embedded: true, native: false } },
      { seedOpts: { key: "" }, body: { embedded: true, native: false } },
      { seedOpts: {}, body: { native: false } },
    ]) {
      seed(shape, c.seedOpts);
      const res = await pay(shape, c.body);
      expect(res.body).toEqual(base.body);
      expect(res.params).toEqual(base.params);
      expect(res.opts).toEqual(base.opts);
    }
    // Native has its own return pages; an app that asks still gets what an app that does not ask gets.
    seed(shape);
    const app = await pay(shape, { native: true });
    seed(shape);
    const appAsking = await pay(shape, { native: true, embedded: true });
    expect(appAsking.params).toEqual(app.params);
    expect(appAsking.opts).toEqual(app.opts);
    expect(appAsking.body).toEqual(app.body);
  });

  it.each([{ embedded: true }, {}])("the job's earlier open page is expired before the new one is made (%o)", async (body) => {
    const shape = SHAPES[0];
    seed(shape, { priorSession: "cs_live_before" });
    const order: string[] = [];
    stripeMock.checkout.sessions.retrieve.mockImplementation(async (id: string) => ({ id, status: "open", payment_status: "unpaid" }));
    stripeMock.checkout.sessions.expire.mockImplementation(async (id: string) => { order.push(`expire:${id}`); return { id, status: "expired" }; });
    const make = stripeMock.checkout.sessions.create.getMockImplementation() as (...a: unknown[]) => Promise<{ id: string }>;
    stripeMock.checkout.sessions.create.mockImplementation(async (...a: unknown[]) => { order.push("create"); return make(...a); });
    const res = await pay(shape, body);
    expect(res.status).toBe(200);
    expect(order).toEqual(["expire:cs_live_before", "create"]);
  });

  it("a paid job is never given a second page", async () => {
    const shape = SHAPES[0];
    seed(shape, { priorSession: "cs_live_before" });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_live_before", status: "complete", payment_status: "paid" });
    const res = await pay(shape, { embedded: true });
    expect(res.body.error).toBeTruthy();
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("an embedded page with no client secret is refused, never answered as an empty page", async () => {
    const shape = SHAPES[0];
    seed(shape);
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_new", status: "open", url: HOSTED_URL });
    const res = await pay(shape, { embedded: true });
    expect(String(res.body.error)).toMatch(/could not open the payment form/i);
    expect(res.body.url).toBeUndefined();
  });

  it("Pay in 4 stays on the hosted page", async () => {
    const shape = SHAPES[0];
    seed(shape);
    // Pay in 4 exists only on the poster-fee model, with a quote that matches it.
    scenario.rpc.feature_enabled_for_user = (a?: unknown) => ["embedded_checkout", "jobs_poster_fee"].includes(String((a as { p_key?: string })?.p_key));
    const res = await pay(shape, { embedded: true, payInFour: true, feeQuote: buildFeeQuote({ switchOn: true, jobPriceCents: 10_000, payInFour: true }) });
    expect(res.params.payment_method_types).toContain("klarna");
    expect(res.params.ui_mode).toBeUndefined();
    expect(res.body.client_secret).toBeUndefined();
    expect(res.body.url).toBe(HOSTED_URL);
  });
});
