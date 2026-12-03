/**
 * Fix queue 12-03, packet Q1-12: the edge halves of FTU-1436 / FTU-1701. A poster whose first offer was refused for
 * the ID check verified, then read "Your ID check is done. You're all set." with a link to Home, and took it that the
 * offer went out; it never did. stripe-idv-start now keeps why the check opened ("post", the offer refusal) and the
 * page to go back to; stripe-idv-webhook's verified notice says the offer wasn't sent and links back there.
 *
 * @mutate supabase/functions/stripe-idv-start/index.ts |         reason: offerReason,\n |         \n
 * @mutate supabase/functions/stripe-idv-webhook/index.ts |         const forOffer = md.reason === "post"; |         const forOffer = false;
 * @mutate supabase/functions/stripe-idv-webhook/index.ts |           link: forOffer && offerBack ? offerBack : "/home", |           link: "/home",
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "../edge/mocks/stripe";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
});

async function startWith(body: Record<string, unknown>) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc123",
  });
  const fn = await loadEdgeFunction("stripe-idv-start");
  scenario.authUser = { id: "poster-1", email: "poster@test.com" };
  scenario.reads.profiles = { rows: [{ idv_status: null, idv_session_id: null, full_name: "Pat P" }] };
  scenario.rpc.claim_idv_attempt = { claimed: true, reason: null, attempt: 1, max_attempts: 3 };
  stripeMock.identity.verificationSessions.create.mockResolvedValue({ id: "vs_1", url: "https://verify.stripe.com/vs_1" });
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer test-jwt" }, body }));
  expect(res.status).toBe(200);
  return stripeMock.identity.verificationSessions.create.mock.calls[0][0] as { metadata: Record<string, string> };
}

async function verifiedWith(metadata: Record<string, string>) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc",
    STRIPE_IDV_WEBHOOK_SECRET: "whsec_idv",
  });
  const fn = await loadEdgeFunction("stripe-idv-webhook");
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({
    id: "evt_q112",
    type: "identity.verification_session.verified",
    data: { object: { id: "vs_1", metadata: { user_id: "poster-1", ...metadata } } },
  });
  stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({
    id: "vs_1",
    verified_outputs: { first_name: "Pat", last_name: "P", dob: { year: 1990, month: 1, day: 2 } },
    last_verification_report: { document: {}, selfie: {} },
  });
  scenario.rpc.identity_fingerprint = "a".repeat(64);
  scenario.rpc.enforce_retained_ban = { banned: false };
  scenario.rpc.flag_possible_ban_evasion_by_identity = { flagged: false };
  scenario.writeSelectRows.profiles = [{ user_id: "poster-1" }];
  const res = await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
  expect(res.status).toBe(200);
  const n = scenario.writes.find((w) => w.table === "notifications");
  return n?.payload as { message: string; link: string };
}

describe("Q1-12 edge: FTU-1436 / FTU-1701", () => {
  it("FTU-1436: stripe-idv-start keeps the offer reason and the page to go back to (only the known word)", async () => {
    const md = await startWith({ return_path: "/jobs?tab=posted", reason: "post" });
    expect(md.metadata).toMatchObject({ user_id: "poster-1", reason: "post", return_path: "/jobs?tab=posted" });
    resetStripeMock();
    resetSupabaseMock();
    const other = await startWith({ return_path: "//evil.example", reason: "<script>" });
    expect(other.metadata.reason).toBe("");
    expect(other.metadata.return_path).toBe("/home");
  });

  it("FTU-1436: the verified notice after a refused offer says it wasn't sent and links back; any other reason keeps the old words", async () => {
    const offer = await verifiedWith({ reason: "post", return_path: "/jobs?tab=posted" });
    expect(offer.message).toBe("Your ID is verified. Your offer wasn't sent yet, so go back and send it now.");
    expect(offer.link).toBe("/jobs?tab=posted");
    resetStripeMock();
    resetSupabaseMock();
    const other = await verifiedWith({ reason: "", return_path: "/jobs/abc" });
    expect(other.message).toBe("Your ID check is done. You're all set.");
    expect(other.link).toBe("/home");
    resetStripeMock();
    resetSupabaseMock();
    const badPath = await verifiedWith({ reason: "post", return_path: "https://evil.example" });
    expect(badPath.link).toBe("/home");
  });
});
