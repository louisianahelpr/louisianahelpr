/**
 * Phase W (owner 2026-11-27: "checkout should never leave the app/site, like Vinted/Depop"; plan
 * ~/.lh-shots/in-app-pay-plan-1127.md, #13): the gift card checkout opens Stripe's Embedded Checkout inside our own
 * sheet on the WEBSITE, behind the `embedded_checkout` switch. The app and old builds keep `{ url }`.
 *
 * Money rules pinned here, on the REAL function (edge harness, real _shared/embeddedCheckout.ts):
 *   1. Switch off, a native request, or no publishable key for the mode: exactly today's hosted page and key.
 *   2. Website + switch on: ui_mode embedded + return_url, its own idempotency key, the same metadata and amount.
 *   3. One payable page per gift: an OPEN page of the other kind for the same donor + recipient + amount is closed
 *      BEFORE the new page is made; a refused close is re-read, "paid" only when it is complete.
 *   4. A replayed key answers with Stripe's SAVED body ("open", with the old url/secret) even after the page closed
 *      or was paid, so the page's LIVE status (a retrieve) decides: closed -> a new page keyed on it (at most
 *      MAX_PAGES_PER_REQUEST pages, then try again); paid -> "just paid"; never a dead page handed back.
 *   5. "Other kind" is read from ui_mode alone, so an embedded page whose retrieve carries no client secret is never
 *      closed by an embedded request.
 *
 * @mutate supabase/functions/_shared/embeddedCheckout.ts | if (page.status !== "open" \|\| !(isOtherKind(page, surface) \|\| alsoClose?.(page) === true)) continue; | continue;
 * @mutate supabase/functions/_shared/embeddedCheckout.ts |   return (session.ui_mode === "embedded") !== (surface === "embedded"); |   return !pageServes(session, surface);
 * @mutate supabase/functions/_shared/embeddedCheckout.ts |       if (again.status === "complete") return "paid"; |       if (again.status !== "nope") return "paid";
 * @mutate supabase/functions/_shared/embeddedCheckout.ts |       if (again.status === "expired") continue; |       if (again.status === "nope") continue;
 * @mutate supabase/functions/_shared/embeddedCheckout.ts |     if (live.status !== "expired") return { kind: "open", session }; |     if (live.status !== "nope") return { kind: "open", session };
 * @mutate supabase/functions/_shared/embeddedCheckout.ts |     if (live.status === "complete") return { kind: "paid" }; |     if (live.status === "nope") return { kind: "paid" };
 * @mutate supabase/functions/_shared/embeddedCheckout.ts | const MAX_PAGES_PER_REQUEST = 8; | const MAX_PAGES_PER_REQUEST = 9;
 * @mutate supabase/functions/create-gift-card-checkout/index.ts |     if (closed === "paid") return fail(409, JUST_PAID); |     if (closed === "nope") return fail(409, JUST_PAID);
 * @mutate supabase/functions/create-gift-card-checkout/index.ts | const answer = pageAnswer(session, surface); | const answer = pageAnswer(session, "hosted");
 * @mutate supabase/functions/create-gift-card-checkout/index.ts | }, buildRedirectUrl(`/profile?tab=gift_card&gift=success`, false)), | }, buildRedirectUrl(`/profile?tab=gift_card&gift=success`, true)),
 * @mutate supabase/functions/create-gift-card-checkout/index.ts | ${amountCents}${surfaceKeySuffix(surface)}${keyExtra} | ${amountCents}${keyExtra}
 * @mutate supabase/functions/create-gift-card-checkout/index.ts | if (pendingErr) { | if (pendingErr && false) {
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { createHash } from "node:crypto";

const BUYER = "33333333-3333-4333-8333-333333333333";
const RECIPIENT = "44444444-4444-4444-8444-444444444444";
const RECIPIENT_EMAIL = "real.person@example.com";
const PK = "pk_live_helprGiftTest1";
/** The hosted key (v4, Q2860): it carries a digest of the whole request, so a changed note or design never reuses a key. */
const hostedKey = (params: unknown) =>
  `gift-card:v4:${BUYER}:${createHash("sha256").update(JSON.stringify(params)).digest("hex").slice(0, 16)}:2500`;

function env(extra: Record<string, string> = {}) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_real_money",
    STRIPE_TEST_SECRET_KEY: "sk_test_sandbox",
    ...extra,
  });
}

/** A live buyer gifting a real account; `pending` is what the open-page lookup reads. */
function setup(opts: { switchOn: boolean; pending?: Array<{ stripe_session_id: string | null }>; pendingError?: boolean }) {
  stripeMock.checkout.sessions.retrieve.mockImplementation(async (id: string) => ({ id, status: live[id] ?? "open", url: "https://checkout.stripe.test/h" }));
  scenario.authUser = { id: BUYER, email: "buyer@example.com" };
  scenario.rpc.feature_enabled_for_user = (a: { p_key: string }) => opts.switchOn && a.p_key === "embedded_checkout";
  scenario.reads.profiles = {
    rows: [{ user_id: RECIPIENT }],
    eqOverrides: [{ column: "email", value: RECIPIENT_EMAIL, result: { rows: [{ user_id: RECIPIENT }] } }],
  };
  scenario.reads.gift_cards = {
    rows: [{ id: "gift_1" }],
    selectOverrides: [{
      includes: "stripe_session_id",
      result: opts.pendingError ? { error: { message: "boom" } } : { rows: opts.pending ?? [] },
    }],
  };
}

async function buy(body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("create-gift-card-checkout");
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer jwt" }, body: { amount: 25, recipient_email: RECIPIENT_EMAIL, ...body } }));
  return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown> };
}

/** The LIVE status of each session id (what checkout.sessions.retrieve answers); anything unnamed is open. */
let live: Record<string, string> = {};

const created = () => stripeMock.checkout.sessions.create.mock.calls as Array<[Record<string, any>, { idempotencyKey: string }]>;

describe("create-gift-card-checkout: phase W embedded page on the website", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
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
      env(c.key ? { STRIPE_PUBLISHABLE_KEY: c.key } : {});
      setup({ switchOn: c.switchOn });
      stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_gift", status: "open", url: "https://checkout.stripe.test/gift" });
      const res = await buy({ embedded: true, native: c.native });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ url: "https://checkout.stripe.test/gift" });
      const [params, opts] = created()[0];
      expect(params.ui_mode).toBeUndefined();
      expect(params.return_url).toBeUndefined();
      expect(params.success_url).toContain("/profile?tab=gift_card&gift=success");
      expect(params.cancel_url).toContain("gift=cancelled");
      expect(opts).toEqual({ idempotencyKey: hostedKey(params) });
    }
  });

  it("website + switch on: an embedded page on the same gift session, its own key, the session mode's key", async () => {
    env({ STRIPE_PUBLISHABLE_KEY: PK });
    setup({ switchOn: true });
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_gift", status: "open", ui_mode: "embedded", url: null, client_secret: "cs_live_gift_secret_q" });
    const res = await buy({ embedded: true, native: false });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ client_secret: "cs_live_gift_secret_q", publishable_key: PK });
    const [params, opts] = created()[0];
    expect(params.ui_mode).toBe("embedded");
    expect(params.return_url).toBe("https://www.louisianahelpr.com/profile?tab=gift_card&gift=success");
    expect(params.success_url).toBeUndefined();
    expect(params.cancel_url).toBeUndefined();
    expect(opts).toEqual({ idempotencyKey: `${hostedKey(params)}:embedded` });
    // Same money: amount + the $1-capped handling fee, same metadata kind.
    expect(params.line_items[0].price_data.unit_amount).toBe(2600);
    expect(params.metadata.kind).toBe("gift_card_purchase");
    expect(params.payment_intent_data.metadata.amount_cents).toBe("2500");
    // Pre-registered like every gift page.
    const write = scenario.writes.find((w) => w.table === "gift_cards");
    expect((write?.payload as Record<string, unknown>)?.stripe_session_id).toBe("cs_live_gift");
  });

  it("an OPEN hosted page for the same gift is closed BEFORE the embedded page is made", async () => {
    env({ STRIPE_PUBLISHABLE_KEY: PK });
    setup({ switchOn: true, pending: [{ stripe_session_id: "cs_live_hosted" }, { stripe_session_id: "cs_test_other_mode" }, { stripe_session_id: null }] });
    const order: string[] = [];
    stripeMock.checkout.sessions.retrieve.mockImplementation(async (id: string) => ({ id, status: "open", url: "https://checkout.stripe.test/h" }));
    stripeMock.checkout.sessions.expire.mockImplementation(async (id: string) => { order.push(`expire:${id}`); return { id, status: "expired" }; });
    stripeMock.checkout.sessions.create.mockImplementation(async () => {
      order.push("create");
      return { id: "cs_live_gift", status: "open", ui_mode: "embedded", url: null, client_secret: "cs_live_gift_secret_q" };
    });
    const res = await buy({ embedded: true, native: false });
    expect(res.status).toBe(200);
    expect(order).toEqual(["expire:cs_live_hosted", "create"]);
    // A page of the other Stripe mode is never read with this key.
    // (then the new page's own live read).
    expect(stripeMock.checkout.sessions.retrieve.mock.calls.map((c: unknown[]) => c[0])).toEqual(["cs_live_hosted", "cs_live_gift"]);
    // The lookup is this donor's pending gift of this recipient and amount.
    const q = scenario.readQueries.find((r) => r.table === "gift_cards");
    expect(q?.filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ op: "eq", column: "donor_id", value: BUYER }),
      expect.objectContaining({ op: "eq", column: "recipient_email", value: RECIPIENT_EMAIL }),
      expect.objectContaining({ op: "eq", column: "amount", value: 25 }),
      expect.objectContaining({ op: "eq", column: "payment_status", value: "pending" }),
      expect.objectContaining({ op: "gte", column: "created_at" }),
    ]));
  });

  it("an open page of the SAME kind is left alone (the idempotency key reuses it)", async () => {
    env({ STRIPE_PUBLISHABLE_KEY: PK });
    setup({ switchOn: false, pending: [{ stripe_session_id: "cs_live_hosted" }] });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_live_hosted", status: "open", url: "https://checkout.stripe.test/h" });
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_hosted", status: "open", url: "https://checkout.stripe.test/h" });
    const res = await buy({ embedded: true, native: false });
    expect(res.body).toEqual({ url: "https://checkout.stripe.test/h" });
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
  });

  it("a refused close is re-read: paid only when complete, closed meanwhile goes on, anything else try again", async () => {
    for (const [reread, status, msg] of [["complete", 409, /just paid/], ["open", 503, /try again/i], ["expired", 200, null]] as const) {
      resetSupabaseMock();
      resetStripeMock();
      env({ STRIPE_PUBLISHABLE_KEY: PK });
      setup({ switchOn: true, pending: [{ stripe_session_id: "cs_live_hosted" }] });
      stripeMock.checkout.sessions.retrieve
        .mockResolvedValueOnce({ id: "cs_live_hosted", status: "open", url: "https://checkout.stripe.test/h" })
        .mockResolvedValueOnce({ id: "cs_live_hosted", status: reread, url: "https://checkout.stripe.test/h" });
      stripeMock.checkout.sessions.expire.mockRejectedValue(new Error("refused"));
      stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_gift", status: "open", ui_mode: "embedded", url: null, client_secret: "cs_live_gift_secret_q" });
      const res = await buy({ embedded: true, native: false });
      expect(res.status).toBe(status);
      if (msg) {
        expect(String(res.body.error)).toMatch(msg);
        expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
      } else {
        expect(res.body.client_secret).toBe("cs_live_gift_secret_q");
      }
    }
  });

  it("the open-page lookup failing fails closed: no page, nothing charged", async () => {
    env({ STRIPE_PUBLISHABLE_KEY: PK });
    setup({ switchOn: true, pendingError: true });
    const res = await buy({ embedded: true, native: false });
    expect(res.status).toBe(503);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("a key that replays a CLOSED page (Stripe's saved body still says open) makes a new page keyed on it", async () => {
    env({ STRIPE_PUBLISHABLE_KEY: PK });
    setup({ switchOn: false });
    live = { cs_live_old: "expired" };
    stripeMock.checkout.sessions.create
      .mockResolvedValueOnce({ id: "cs_live_old", status: "open", url: "https://checkout.stripe.test/old" })
      .mockResolvedValueOnce({ id: "cs_live_new", status: "open", url: "https://checkout.stripe.test/new" });
    const res = await buy({ native: true });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ url: "https://checkout.stripe.test/new" });
    expect(created().map((c) => c[1].idempotencyKey)).toEqual([hostedKey(created()[0][0]), `${hostedKey(created()[0][0])}:after:cs_live_old`]);
    const write = scenario.writes.find((w) => w.table === "gift_cards");
    expect((write?.payload as Record<string, unknown>)?.stripe_session_id).toBe("cs_live_new");
  });

  it("closed pages in a row: at most MAX_PAGES_PER_REQUEST pages, then try again, never a dead page", async () => {
    env({ STRIPE_PUBLISHABLE_KEY: PK });
    setup({ switchOn: false });
    const ids = "abcdefghij".split("");
    live = Object.fromEntries(ids.map((id) => [`cs_live_${id}`, "expired"]));
    for (const id of ids) {
      stripeMock.checkout.sessions.create.mockResolvedValueOnce({ id: `cs_live_${id}`, status: "open", url: `https://checkout.stripe.test/${id}` });
    }
    const res = await buy({ native: true });
    expect(res.status).toBe(503);
    expect(created().map((c) => c[1].idempotencyKey)).toEqual([hostedKey(created()[0][0]), ...ids.slice(0, 7).map((id) => `${hostedKey(created()[0][0])}:after:cs_live_${id}`)]);
    expect(scenario.writes.filter((w) => w.table === "gift_cards")).toHaveLength(0);
  });

  it("an open EMBEDDED page is never closed by an embedded request, even when its retrieve carries no client secret", async () => {
    env({ STRIPE_PUBLISHABLE_KEY: PK });
    setup({ switchOn: true, pending: [{ stripe_session_id: "cs_live_emb" }] });
    stripeMock.checkout.sessions.retrieve.mockImplementation(async (id: string) => ({ id, status: "open", ui_mode: "embedded", url: null }));
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_emb", status: "open", ui_mode: "embedded", url: null, client_secret: "cs_live_emb_secret_q" });
    const res = await buy({ embedded: true, native: false });
    expect(res.status).toBe(200);
    expect(res.body.client_secret).toBe("cs_live_emb_secret_q");
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
  });

  it("a replayed page that was already PAID is said as paid on either surface, never shown again", async () => {
    for (const native of [false, true]) {
      resetSupabaseMock();
      resetStripeMock();
      env({ STRIPE_PUBLISHABLE_KEY: PK });
      setup({ switchOn: true });
      live = { cs_live_gift: "complete" };
      stripeMock.checkout.sessions.create.mockResolvedValue(native
        ? { id: "cs_live_gift", status: "open", url: "https://checkout.stripe.test/gift" }
        : { id: "cs_live_gift", status: "open", ui_mode: "embedded", url: null, client_secret: "cs_live_gift_secret_q" });
      const res = await buy({ embedded: true, native });
      expect(res.status).toBe(409);
      expect(String(res.body.error)).toMatch(/just paid/);
    }
  });

  it("a page that cannot be shown on this surface is closed and never handed out", async () => {
    env({ STRIPE_PUBLISHABLE_KEY: PK });
    setup({ switchOn: true });
    // Embedded asked and granted, but the page came back hosted-shaped (no client secret).
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_gift", status: "open", url: "https://checkout.stripe.test/gift" });
    const res = await buy({ embedded: true, native: false });
    expect(res.status).toBe(500);
    expect(stripeMock.checkout.sessions.expire.mock.calls.map((c: unknown[]) => c[0])).toEqual(["cs_live_gift"]);
  });
});
