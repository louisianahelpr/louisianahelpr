/**
 * Q2860 (payments builder 3, 11-29; function_logs 04:15:54Z and 04:16:01Z): create-gift-card-checkout's
 * idempotency key (v3, since #4917) named only donor + recipient + amount (+ surface), while the gift's note, occasion
 * and card design ride in the Checkout Session's metadata. Stripe REFUSES a reused key whose params differ
 * (idempotency_error), so a donor who changed the note or the design for the same recipient and amount within 24 h
 * got a 500 "Something went wrong starting your gift."
 *
 * Pinned here on the REAL function with a Stripe double that behaves like Stripe's idempotency layer (same key + same
 * params -> the saved session; same key + other params -> idempotency_error; new key -> a new session):
 *   1. Changing the note, occasion or design for the same recipient and amount opens a NEW page (no 500), carrying
 *      the new details, and the old OPEN page of the same gift is closed first (it can no longer be reused).
 *   2. An identical retry (double tap) still collapses onto the SAME page and closes nothing.
 *   3. The key is v4 and carries a digest of the whole request params.
 *
 * @mutate supabase/functions/create-gift-card-checkout/index.ts | ${user.id}:${paramsDigest}:${amountCents} | ${user.id}:${amountCents}
 * @mutate supabase/functions/create-gift-card-checkout/index.ts |       detailsChanged); |       undefined);
 * @mutate supabase/functions/create-gift-card-checkout/index.ts | page.metadata != null && Object.entries | page.metadata == null && Object.entries
 * @mutate supabase/functions/_shared/embeddedCheckout.ts | \|\| alsoClose?.(page) === true)) continue; | )) continue;
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";

const BUYER = "33333333-3333-4333-8333-333333333333";
const RECIPIENT = "44444444-4444-4444-8444-444444444444";
const RECIPIENT_EMAIL = "real.person@example.com";

type Saved = { params: string; session: { id: string; status: string; url: string; metadata: Record<string, string> } };

/** Stripe's idempotency layer, in miniature, plus each session's live status. */
let byKey: Map<string, Saved>;
let byId: Map<string, Saved["session"]>;
let made = 0;

function world(pending: string[] = []) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_real_money",
    STRIPE_TEST_SECRET_KEY: "sk_test_sandbox",
  });
  scenario.authUser = { id: BUYER, email: "buyer@example.com" };
  scenario.rpc.feature_enabled_for_user = false;
  scenario.reads.profiles = {
    rows: [{ user_id: RECIPIENT }],
    eqOverrides: [{ column: "email", value: RECIPIENT_EMAIL, result: { rows: [{ user_id: RECIPIENT }] } }],
  };
  setPending(pending);
  stripeMock.checkout.sessions.create.mockImplementation(async (params: Record<string, any>, opts: { idempotencyKey: string }) => {
    const json = JSON.stringify(params);
    const hit = byKey.get(opts.idempotencyKey);
    if (hit) {
      if (hit.params !== json) {
        throw Object.assign(new Error("Keys for idempotent requests can only be used with the same parameters they were first used with."), {
          type: "StripeIdempotencyError", code: "idempotency_error", statusCode: 400,
        });
      }
      return { ...hit.session, status: "open" }; // Stripe replays the SAVED body
    }
    made += 1;
    // Like Stripe, an empty metadata value is not kept.
    const session = { id: `cs_live_gift${made}`, status: "open", url: `https://checkout.stripe.test/gift${made}`,
      metadata: Object.fromEntries(Object.entries(params.metadata as Record<string, string>).filter(([, v]) => v !== "")) };
    byKey.set(opts.idempotencyKey, { params: json, session });
    byId.set(session.id, session);
    return { ...session };
  });
  stripeMock.checkout.sessions.retrieve.mockImplementation(async (id: string) => ({ ...byId.get(id) }));
  stripeMock.checkout.sessions.expire.mockImplementation(async (id: string) => {
    const s = byId.get(id);
    if (s) s.status = "expired";
    return { id, status: "expired" };
  });
}

/** What the open-page lookup reads (this donor's pending gifts of this recipient and amount). */
function setPending(ids: string[]) {
  scenario.reads.gift_cards = {
    rows: [{ id: "gift_1" }],
    selectOverrides: [{ includes: "stripe_session_id", result: { rows: ids.map((id) => ({ stripe_session_id: id })) } }],
  };
}

async function buy(body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("create-gift-card-checkout");
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer jwt" }, body: { amount: 25, recipient_email: RECIPIENT_EMAIL, ...body } }));
  return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown> };
}

const created = () => stripeMock.checkout.sessions.create.mock.calls as Array<[Record<string, any>, { idempotencyKey: string }]>;
const digest = (params: unknown) => createHash("sha256").update(JSON.stringify(params)).digest("hex").slice(0, 16);

describe("create-gift-card-checkout: changing the note or design never reuses a key with other params", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
    byKey = new Map();
    byId = new Map();
    made = 0;
  });
  afterEach(() => resetEnv());

  for (const [field, first, second] of [
    ["message", "Happy birthday!", "Merry Christmas!"],
    ["design_id", "classic", "plaid"],
    ["occasion", "birthday", "christmas"],
  ] as const) {
    it(`same recipient + amount, a different ${field}: a new page with the new ${field}, the old one closed, no 500`, async () => {
      world();
      const one = await buy({ [field]: first });
      expect(one.status).toBe(200);
      expect(one.body).toEqual({ url: "https://checkout.stripe.test/gift1" });
      setPending(["cs_live_gift1"]);

      const two = await buy({ [field]: second });
      expect(two.status).toBe(200);
      expect(two.body).toEqual({ url: "https://checkout.stripe.test/gift2" });
      const [params] = created()[created().length - 1];
      expect(params.metadata[field]).toBe(second);
      // The superseded page of the same gift can no longer be paid.
      expect(stripeMock.checkout.sessions.expire.mock.calls.map((c: unknown[]) => c[0])).toEqual(["cs_live_gift1"]);
      expect(byId.get("cs_live_gift1")?.status).toBe("expired");
    });
  }

  it("an empty note (which Stripe does not keep) is not a change: a retry reuses the page; adding a note closes it", async () => {
    world();
    const one = await buy({ message: "" });
    setPending(["cs_live_gift1"]);
    const again = await buy({ message: "" });
    expect(again.body).toEqual(one.body);
    expect(made).toBe(1);
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    const noted = await buy({ message: "Love you!" });
    expect(noted.status).toBe(200);
    expect(noted.body).toEqual({ url: "https://checkout.stripe.test/gift2" });
    expect(stripeMock.checkout.sessions.expire.mock.calls.map((c: unknown[]) => c[0])).toEqual(["cs_live_gift1"]);
  });

  it("an identical retry (double tap) collapses onto the SAME page and closes nothing", async () => {
    world();
    const one = await buy({ message: "Happy birthday!", design_id: "classic" });
    setPending(["cs_live_gift1"]);
    const two = await buy({ message: "Happy birthday!", design_id: "classic" });
    expect(one.status).toBe(200);
    expect(two.status).toBe(200);
    expect(two.body).toEqual(one.body);
    expect(made).toBe(1);
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(created()[0][1].idempotencyKey).toBe(created()[1][1].idempotencyKey);
  });

  it("the key is v4 and carries a digest of the whole request", async () => {
    world();
    const res = await buy({ message: "Happy birthday!" });
    expect(res.status).toBe(200);
    const [params, opts] = created()[0];
    expect(opts.idempotencyKey).toBe(`gift-card:v4:${BUYER}:${digest(params)}:2500`);
  });
});
