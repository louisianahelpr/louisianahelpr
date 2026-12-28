/**
 * Phase W (owner 2026-11-27: "checkout should never leave the app/site, like Vinted/Depop"; plan
 * ~/.lh-shots/in-app-pay-plan-1127.md, #8): the JOB tip (create-payment action "tip") opens Stripe's Embedded Checkout
 * inside our own sheet on the WEBSITE, behind the `embedded_checkout` switch. The app and old builds keep `{ url }`.
 *
 * Pinned on the REAL function (edge harness, real _shared/embeddedCheckout.ts):
 *   1. Switch off, a native request, or no publishable key: exactly today's hosted page, key and return pages.
 *   2. Website + switch on: ui_mode embedded + return_url, its own key, the same destination charge and fee.
 *   3. One payable page per tip: an OPEN page of the other kind for the same tipper + job + Helpr + amount is closed
 *      BEFORE the new page (newest five pending rows); a refused close that turns out paid answers { paid: true }
 *      (200, good news, not an error); the lookup failing fails closed (503, no page).
 *   4. A replayed key's saved body ("open") is checked against the LIVE status: closed -> a new page keyed on it,
 *      paid -> { paid: true } and no ledger row; the ledger row names the page actually handed out.
 *
 * @mutate supabase/functions/create-payment/index.ts |         }, buildRedirectUrl(`/posts?tipped=${jobId}&tip_to=${helperId}`, false)), |         }, buildRedirectUrl(`/posts?tipped=${jobId}&tip_to=${helperId}`, true)),
 * @mutate supabase/functions/create-payment/index.ts | -${tipAttemptId}${tipWaitsForBank ? "-held" : ""}${surfaceKeySuffix(surface)}${keyExtra} | -${tipAttemptId}${tipWaitsForBank ? "-held" : ""}${keyExtra}
 * @mutate supabase/functions/create-payment/index.ts |       if (closedTipPages === "paid") return | if (closedTipPages === "nope") return
 * @mutate supabase/functions/create-payment/index.ts |       if (pendingTipsErr) { |       if (pendingTipsErr && false) {
 * @mutate supabase/functions/create-payment/index.ts |       if (tipPageOutcome === "paid") return | if (tipPageOutcome === "nope") return
 * @mutate supabase/functions/create-payment/index.ts |       const tipAnswer = pageAnswer(session, surface); |       const tipAnswer = pageAnswer(session, "hosted");
 * @mutate supabase/functions/create-payment/index.ts |         .eq("helper_id", helperId)\n        .eq("amount", tipCents / 100) |         .eq("amount", tipCents / 100)
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock, PAYABLE_CONNECT_ACCOUNT } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";

const POSTER = { id: "poster-1", email: "poster@test.com" };
const HELPER = "helper-1";
const ATTEMPT = "0b6f6a8e-9a51-4c43-9d5e-3f1b7a6c2d10";
const PK = "pk_live_helprTipTest1";
const HOSTED_KEY = `tip-job-1-${POSTER.id}-1500-c1576-${ATTEMPT}`;

let live: Record<string, string> = {};

function setup(opts: { switchOn: boolean; key?: string; pending?: Array<{ stripe_session_id: string | null }>; pendingError?: boolean }) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_tip",
    ...(opts.key === "" ? {} : { STRIPE_PUBLISHABLE_KEY: opts.key ?? PK }),
  });
  scenario.authUser = POSTER;
  stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_existing" }] });
  scenario.rpc.feature_enabled_for_user = (a: { p_key: string }) => opts.switchOn && a.p_key === "embedded_checkout";
  scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER, status: "completed", title: "Mow lawn" }] };
  scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
  scenario.reads.tips = {
    rows: [],
    selectOverrides: [{
      includes: "stripe_session_id",
      result: opts.pendingError ? { error: { message: "boom" } } : { rows: opts.pending ?? [] },
    }],
  };
  stripeMock.checkout.sessions.retrieve.mockImplementation(async (id: string) => ({ id, status: live[id] ?? "open", url: "https://checkout.stripe.test/h" }));
}

async function tip(body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("create-payment", { reuseModule: true });
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer test-jwt" }, body: { action: "tip", jobId: "job-1", amount: 15, tipAttemptId: ATTEMPT, ...body } }));
  return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown> };
}

const created = () => stripeMock.checkout.sessions.create.mock.calls as Array<[Record<string, any>, { idempotencyKey: string }]>;
const tipInserts = () => scenario.writes.filter((w) => w.table === "tips" && w.op === "insert");

describe("create-payment tip: phase W embedded page on the website", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    resetSupabaseMock();
    resetSharedMocks();
    live = {};
  });
  afterEach(() => resetEnv());

  it("switch off, native, or no live key: exactly today's hosted page, key and return pages", async () => {
    for (const c of [
      { switchOn: false, native: false, key: PK },
      { switchOn: true, native: true, key: PK },
      { switchOn: true, native: false, key: "" },
    ]) {
      resetSupabaseMock();
      resetStripeMock();
      stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
      setup({ switchOn: c.switchOn, key: c.key });
      stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_tip", status: "open", url: "https://checkout.stripe.test/tip" });
      const res = await tip({ embedded: true, native: c.native });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ url: "https://checkout.stripe.test/tip" });
      const [params, opts] = created()[0];
      expect(params.ui_mode).toBeUndefined();
      expect(params.return_url).toBeUndefined();
      // JOB-366 (fix queue 12-03 Q1-14): the return names the job and the Helpr (useTipReturn reads them).
      expect(params.success_url).toContain(`/posts?tipped=job-1&tip_to=${HELPER}`);
      expect(opts).toEqual({ idempotencyKey: HOSTED_KEY });
    }
  });

  // Review of 2026-12-28: the tip prompt was opened again after paying (a new attempt id) before Stripe's notice landed.
  // @mutate supabase/functions/create-payment/index.ts |       if (closedTipPages === "paid") return new Response(JSON.stringify({ paid: true, recent: true }), |       if (closedTipPages === "paid") return new Response(JSON.stringify({ paid: true }),
  // @mutate supabase/functions/create-payment/index.ts |         undefined, body.confirmAnother !== true); |         undefined, false);
  // @mutate supabase/functions/create-payment/index.ts |         undefined, body.confirmAnother !== true); |         undefined, true);
  it("the same tip paid moments ago, not recorded yet: said as paid, no second page; 'add another' opens one", async () => {
    setup({ switchOn: false, pending: [{ stripe_session_id: "cs_live_first" }] });
    live = { cs_live_first: "complete" };
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_tip", status: "open", url: "https://checkout.stripe.test/tip" });
    const res = await tip({ native: true, tipAttemptId: "0b6f6a8e-9a51-4c43-9d5e-3f1b7a6c2d11" });
    // recent: the app says a tip went through moments ago and asks, instead of saying a second one did.
    expect(res).toEqual({ status: 200, body: { paid: true, recent: true } });
    expect(created()).toHaveLength(0);
    expect(tipInserts()).toHaveLength(0);
    expect((await tip({ native: true, confirmAnother: true })).body).toEqual({ url: "https://checkout.stripe.test/tip" });
  });

  it("website + switch on: an embedded page on the same destination charge, its own key", async () => {
    setup({ switchOn: true });
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_tip", status: "open", ui_mode: "embedded", url: null, client_secret: "cs_live_tip_secret_q" });
    const res = await tip({ embedded: true, native: false });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ client_secret: "cs_live_tip_secret_q", publishable_key: PK });
    const [params, opts] = created()[0];
    expect(params.ui_mode).toBe("embedded");
    expect(params.return_url).toBe(`https://www.louisianahelpr.com/posts?tipped=job-1&tip_to=${HELPER}`);
    expect(params.success_url).toBeUndefined();
    expect(params.cancel_url).toBeUndefined();
    expect(opts).toEqual({ idempotencyKey: `${HOSTED_KEY}:embedded` });
    expect(params.payment_intent_data.transfer_data.destination).toBe("acct_helper");
    expect(params.payment_intent_data.application_fee_amount).toBe(76);
    expect(params.line_items[0].price_data.unit_amount).toBe(1576);
    expect((tipInserts()[0]?.payload as Record<string, unknown>)?.stripe_session_id).toBe("cs_live_tip");
  });

  it("an OPEN hosted page for the same tip is closed BEFORE the embedded page is made", async () => {
    setup({ switchOn: true, pending: [{ stripe_session_id: "cs_live_hosted" }, { stripe_session_id: "cs_test_other_mode" }] });
    const order: string[] = [];
    stripeMock.checkout.sessions.expire.mockImplementation(async (id: string) => { order.push(`expire:${id}`); return { id, status: "expired" }; });
    stripeMock.checkout.sessions.create.mockImplementation(async () => {
      order.push("create");
      return { id: "cs_live_tip", status: "open", ui_mode: "embedded", url: null, client_secret: "cs_live_tip_secret_q" };
    });
    const res = await tip({ embedded: true, native: false });
    expect(res.status).toBe(200);
    expect(order).toEqual(["expire:cs_live_hosted", "create"]);
    expect(stripeMock.checkout.sessions.retrieve.mock.calls.map((c: unknown[]) => c[0])).toEqual(["cs_live_hosted", "cs_live_tip"]);
    // The open-page lookup (by amount). JOB-363's automatic-tip read on the same table comes first and names no amount.
    const q = scenario.readQueries.find((r) => r.table === "tips" && r.filters.some((f) => f.column === "amount"));
    expect(q?.filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ op: "eq", column: "job_id", value: "job-1" }),
      expect.objectContaining({ op: "eq", column: "tipper_id", value: POSTER.id }),
      expect.objectContaining({ op: "eq", column: "helper_id", value: HELPER }),
      expect.objectContaining({ op: "eq", column: "amount", value: 15 }),
      expect.objectContaining({ op: "eq", column: "payment_status", value: "pending" }),
      expect.objectContaining({ op: "gte", column: "created_at" }),
    ]));
    expect(q?.limit).toBe(5);
  });

  it("a refused close that turns out paid is said as paid; no new page", async () => {
    setup({ switchOn: true, pending: [{ stripe_session_id: "cs_live_hosted" }] });
    stripeMock.checkout.sessions.retrieve
      .mockResolvedValueOnce({ id: "cs_live_hosted", status: "open", url: "https://checkout.stripe.test/h" })
      .mockResolvedValueOnce({ id: "cs_live_hosted", status: "complete", url: "https://checkout.stripe.test/h" });
    stripeMock.checkout.sessions.expire.mockRejectedValue(new Error("refused"));
    const res = await tip({ embedded: true, native: false });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ paid: true, recent: true });
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("the open-page lookup failing fails closed: no page", async () => {
    setup({ switchOn: true, pendingError: true });
    const res = await tip({ embedded: true, native: false });
    expect(res.status).toBe(503);
    expect(String(res.body.error)).toMatch(/could not start the tip/i);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("a replayed key whose page is CLOSED gets a new page keyed on it; the ledger names the new page", async () => {
    setup({ switchOn: false });
    live = { cs_live_old: "expired" };
    stripeMock.checkout.sessions.create
      .mockResolvedValueOnce({ id: "cs_live_old", status: "open", url: "https://checkout.stripe.test/old" })
      .mockResolvedValueOnce({ id: "cs_live_new", status: "open", url: "https://checkout.stripe.test/new" });
    const res = await tip({ native: true });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ url: "https://checkout.stripe.test/new" });
    expect(created().map((c) => c[1].idempotencyKey)).toEqual([HOSTED_KEY, `${HOSTED_KEY}:after:cs_live_old`]);
    expect(tipInserts().map((w) => (w.payload as Record<string, unknown>).stripe_session_id)).toEqual(["cs_live_new"]);
  });

  it("a replayed page that was already PAID is said as paid, never shown again, no ledger row", async () => {
    setup({ switchOn: true });
    live = { cs_live_tip: "complete" };
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_tip", status: "open", ui_mode: "embedded", url: null, client_secret: "cs_live_tip_secret_q" });
    const res = await tip({ embedded: true, native: false });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ paid: true });
    expect(tipInserts()).toHaveLength(0);
  });

  it("a page that cannot be shown on this surface is closed and never handed out", async () => {
    setup({ switchOn: true });
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_tip", status: "open", url: "https://checkout.stripe.test/tip" });
    const res = await tip({ embedded: true, native: false });
    expect(String(res.body.error)).toMatch(/could not start the tip/i);
    expect(stripeMock.checkout.sessions.expire.mock.calls.map((c: unknown[]) => c[0])).toEqual(["cs_live_tip"]);
  });
});
