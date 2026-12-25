/**
 * JOB-109: a boost (create-boost-payment) opens Stripe's Embedded Checkout inside our own sheet on the website, for
 * the people the `embedded_checkout` switch covers. Only the presentation may differ. On the REAL function:
 *   1. Embedded and hosted carry the same parameters apart from ui_mode + return_url against success_url + cancel_url.
 *   2. Switch off, native, no publishable key: the hosted page, with none of the extra Stripe reads.
 *   3. A boost keeps no page pointer, so an open page of the OTHER kind for the same job is found in Stripe and closed
 *      before a new one is made; pages for other jobs or other purchases are left alone.
 *
 * @mutate supabase/functions/create-boost-payment/index.ts |     if (closed !== "go") return { kind: closed }; |
 * @mutate supabase/functions/create-boost-payment/index.ts | page.metadata?.kind === "job_boost" && page.metadata?.job_id === job_id | page.metadata?.kind === "job_boost"
 * @mutate supabase/functions/create-boost-payment/index.ts |           unit_amount: unitAmount, |           unit_amount: surface === "embedded" ? unitAmount + 1 : unitAmount,
 * @mutate supabase/functions/_shared/embeddedCheckout.ts |   return publishableKeyFor(mode) !== null && (await |   return publishableKeyFor(mode) !== null \|\| (await
 */
import { describe, it, expect, afterEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { BOOST_FEE_CENTS } from "../../../supabase/functions/_shared/productPrices";

const JOB = "11111111-1111-4111-8111-111111111111";
const PK = "pk_live_helprBoostTest1";
const HOSTED_URL = "https://checkout.stripe.test/boost";
type Page = { id: string; status: string; ui_mode?: string; metadata: Record<string, string> };
const page = (id: string, ui_mode: string | undefined, job_id = JOB, kind = "job_boost"): Page => ({ id, status: "open", ui_mode, metadata: { kind, job_id } });

function seed(opts: { switchOn?: boolean; key?: boolean; open?: Page[] } = {}) {
  resetEnv(); resetStripeMock(); resetSupabaseMock(); resetSharedMocks();
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_boost", ...(opts.key === false ? {} : { STRIPE_PUBLISHABLE_KEY: PK }),
  });
  scenario.authUser = { id: "poster-1", email: "poster@test.dev" };
  scenario.reads.jobs = { rows: [{ id: JOB, customer_id: "poster-1", title: "Mow", status: "open", boost_expires_at: null, payment_status: "escrow", date_needed: null, date_window_end: null, start_time: null, expires_at: null }] };
  scenario.reads.profiles = { rows: [{ subscription_tier: "free", subscription_expires_at: null }] };
  scenario.rpc.feature_enabled_for_user = (a?: unknown) => (a as { p_key?: string })?.p_key === "embedded_checkout" && opts.switchOn !== false;
  const pages = new Map<string, Page>((opts.open ?? []).map((p) => [p.id, { ...p }]));
  const s = stripeMock.checkout.sessions;
  s.list.mockImplementation(async () => ({ data: [...pages.values()].filter((p) => p.status === "open") }));
  s.retrieve.mockImplementation(async (id: string) => pages.get(id));
  s.expire.mockImplementation(async (id: string) => { pages.get(id)!.status = "expired"; });
  s.create.mockImplementation(async (p: { ui_mode?: string; metadata: Record<string, string> }) => {
    const id = `cs_live_new${s.create.mock.calls.length}`;
    pages.set(id, { id, status: "open", ui_mode: p.ui_mode, metadata: p.metadata });
    return p.ui_mode === "embedded"
      ? { id, status: "open", ui_mode: "embedded", url: null, client_secret: `${id}_secret_q` }
      : { id, status: "open", url: HOSTED_URL };
  });
  return pages;
}

async function boost(body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("create-boost-payment", { reuseModule: true });
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer user-jwt" }, body: { job_id: JOB, ...body } }));
  const [params, opts] = (stripeMock.checkout.sessions.create.mock.calls[0] ?? []) as [Record<string, any>, Record<string, any>];
  return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown>, params, opts };
}
const money = ({ ui_mode: _u, return_url: _r, success_url: _s, cancel_url: _c, ...rest }: Record<string, any>) => rest;
const ASK = { embedded: true, native: false };

describe("create-boost-payment: embedded page on the website (JOB-109)", () => {
  afterEach(() => resetEnv());

  it("embedded carries exactly the hosted session's money and metadata", async () => {
    seed();
    const hosted = await boost({});
    seed();
    const embedded = await boost(ASK);
    expect(hosted.status).toBe(200);
    expect(hosted.body).toEqual({ url: HOSTED_URL });
    expect(hosted.params.ui_mode).toBeUndefined();
    expect(hosted.params.cancel_url).toContain(`/home?boost_cancelled=${JOB}`);
    expect(embedded.body).toEqual({ client_secret: "cs_live_new1_secret_q", publishable_key: PK });
    expect(embedded.params.ui_mode).toBe("embedded");
    expect(embedded.params.return_url).toBe(`https://www.louisianahelpr.com/home?boosted=${JOB}`);
    expect(embedded.params).not.toHaveProperty("success_url");
    expect(embedded.params).not.toHaveProperty("cancel_url");
    expect(hosted.params.line_items[0].price_data.unit_amount).toBe(BOOST_FEE_CENTS);
    expect(hosted.params.payment_intent_data.metadata).toMatchObject({ kind: "job_boost", job_id: JOB });
    expect(money(embedded.params)).toEqual(money(hosted.params));
    expect(embedded.opts.idempotencyKey).toMatch(/:embedded$/);
    expect(hosted.opts.idempotencyKey).not.toContain("embedded");
  });

  it("switch off, native or no publishable key: the hosted page", async () => {
    seed({ switchOn: false });
    const today = await boost({});
    for (const c of [
      { opts: { switchOn: false }, body: ASK },
      { opts: { key: false }, body: ASK },
    ]) {
      seed(c.opts);
      const r = await boost(c.body);
      expect(r).toEqual(today);
      // Exactly the calls made before embedded pages existed.
      expect(stripeMock.checkout.sessions.list).not.toHaveBeenCalled();
      expect(stripeMock.checkout.sessions.retrieve).not.toHaveBeenCalled();
    }
    seed();
    const native = await boost({ embedded: true, native: true });
    expect(native.body).toEqual({ url: HOSTED_URL });
    expect(native.params).not.toHaveProperty("ui_mode");
  });

  it.each([
    { name: "embedded closes the hosted page", body: ASK, other: undefined, same: "embedded" },
    { name: "hosted (the sheet's fallback) closes the embedded page", body: {}, other: "embedded", same: undefined },
  ])("$name for this job only", async ({ body, other, same }) => {
    seed({ open: [
      page("cs_live_other", other), page("cs_live_same", same),
      page("cs_live_otherjob", other, "22222222-2222-4222-8222-222222222222"), page("cs_live_tip", other, JOB, "tip"),
    ] });
    expect((await boost(body)).status).toBe(200);
    expect(stripeMock.checkout.sessions.expire.mock.calls.map((c) => c[0])).toEqual(["cs_live_other"]);
    expect(stripeMock.checkout.sessions.expire.mock.invocationCallOrder[0])
      .toBeLessThan(stripeMock.checkout.sessions.create.mock.invocationCallOrder[0]);
  });

  it.each([
    { now: "complete", status: 409 },
    { now: "open", status: 503 },
  ])("Stripe refuses to close the other page, which is $now: $status and no second page", async ({ now, status }) => {
    const pages = seed({ open: [page("cs_live_other", undefined)] });
    stripeMock.checkout.sessions.expire.mockImplementation(async () => { pages.get("cs_live_other")!.status = now; throw new Error("refused"); });
    const r = await boost(ASK);
    expect(r.status).toBe(status);
    expect(typeof r.body.error).toBe("string");
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("a key that replays a closed page makes a new one instead of handing out a dead page", async () => {
    const pages = seed({ open: [] });
    const make = stripeMock.checkout.sessions.create.getMockImplementation() as (...a: unknown[]) => Promise<{ id: string }>;
    stripeMock.checkout.sessions.create.mockImplementationOnce(async (p: unknown) => {
      const made = await make(p);
      pages.get(made.id)!.status = "expired";
      return made;
    });
    const r = await boost(ASK);
    expect(r.body.client_secret).toBe("cs_live_new2_secret_q");
    expect(stripeMock.checkout.sessions.create.mock.calls[1][1].idempotencyKey).toMatch(/:embedded:after:cs_live_new1$/);
  });
});
