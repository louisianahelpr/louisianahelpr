/**
 * Fix queue 12-03, packet Q1-19 (edge half). FTU-0662: claim-gift-card refuses any account whose email is not the
 * gift's recipient_email, and the refusal was only a sentence, so the gift tab could do no more than a toast. It now
 * carries code "gift_email_mismatch", which useGiftClaimAndReturn turns into a card on the tab (q1-19.test.tsx).
 *
 * The REAL function through the edge harness.
 *
 * @mutate supabase/functions/claim-gift-card/index.ts |         code: "gift_email_mismatch",\n |
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetStripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

const MEMBER = "44444444-4444-4444-8444-444444444444";

async function claim(signedInAs: string) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_real_money",
  });
  scenario.authUser = { id: MEMBER, email: signedInAs };
  scenario.reads.ban_settlement_queue = { rows: [] };
  scenario.reads.gift_cards = {
    rows: [{ id: "gift_1", recipient_id: null, recipient_email: "friend@example.com", status: "sent", expires_at: null, payment_status: "paid", stripe_session_id: "cs_live_gift" }],
  };
  const fn = await loadEdgeFunction("claim-gift-card");
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer test-jwt" }, body: { claim_token: "tok" } }));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
const bound = () => scenario.writes.some((w) => w.table === "gift_cards" && w.op === "update");

describe("Q1-19 claim-gift-card (FTU-0662)", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });
  afterEach(() => resetEnv());

  it("FTU-0662: a claim from another email is refused with code gift_email_mismatch and nothing is bound", async () => {
    const { status, body } = await claim("someone.else@privaterelay.appleid.com");
    expect(status).toBe(403);
    expect(body).toMatchObject({ code: "gift_email_mismatch" });
    expect(String(body.error)).toMatch(/different email address/);
    expect(bound()).toBe(false);
  });

  it("FTU-0662: the recipient's own email (any case) still claims", async () => {
    const { status, body } = await claim("Friend@Example.com");
    expect(status).toBe(200);
    expect(body.code).toBeUndefined();
    expect(bound()).toBe(true);
  });
});
