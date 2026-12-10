/**
 * Fix queue 1203, packet Q4-28 (edge half), FTU-0746 (same problem FTU-1458).
 *
 * Back from Stripe before the processing/verified webhook lands, the profile still says 'pending'. Tapping Continue
 * used to claim an attempt, hit attempt_limit_reached, and the stranded-pending branch moved a check Stripe already
 * had to manual review ("with our team") and queued an admin review. Now a stored session Stripe is processing (or
 * has verified, for this member) answers { processing: true } before any claim and writes nothing. Only the webhook may
 * write 'verified': it runs the ban/fingerprint check, the confidence threshold and sends the "ID check done" notice.
 *
 * Runs the REAL function source through the edge harness; Stripe and Supabase are doubled.
 *
 * @mutate supabase/functions/stripe-idv-start/index.ts |           (existing.status === "processing" \|\| (existing.status === "verified" && existing.metadata?.user_id === user.id)) |           (false \|\| (existing.status === "verified" && existing.metadata?.user_id === user.id))
 * @mutate supabase/functions/stripe-idv-start/index.ts |           (existing.status === "processing" \|\| (existing.status === "verified" && existing.metadata?.user_id === user.id)) |           (existing.status === "processing")
 * @mutate supabase/functions/stripe-idv-start/index.ts |           (existing.status === "processing" \|\| (existing.status === "verified" && existing.metadata?.user_id === user.id)) |           (existing.status === "processing" \|\| existing.status === "verified")
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc123",
  });
  scenario.authUser = { id: "user-1", email: "helpr@test.com" };
  scenario.reads.profiles = { rows: [{ idv_status: "pending", idv_session_id: "vs_sent", full_name: "Dana R" }] };
  // What the claim answers once the one attempt is spent: the path that used to move the check to manual review.
  scenario.rpc.claim_idv_attempt = { claimed: false, reason: "attempt_limit_reached" };
});

async function startAgain(): Promise<{ status: number; body: Record<string, unknown> }> {
  const fn = await loadEdgeFunction("stripe-idv-start");
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer test-jwt" }, body: { return_path: "/jobs" } }));
  return { status: res.status, body: JSON.parse(await res.text()) };
}

const profileWrites = () => scenario.writes.filter((w) => w.table === "profiles");

describe("FTU-0746 / FTU-1458: Continue right after submitting at Stripe", () => {
  it("FTU-0746: a stored session Stripe calls processing answers processing, with no claim and no move to review", async () => {
    stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({ id: "vs_sent", status: "processing", url: null, metadata: { user_id: "user-1" } });
    const { status, body } = await startAgain();
    expect(status).toBe(200);
    expect(body).toEqual({ processing: true });
    expect((scenario.rpcCalls ?? []).map((c) => c.name)).not.toContain("claim_idv_attempt");
    expect(profileWrites()).toEqual([]);
    expect(stripeMock.identity.verificationSessions.create).not.toHaveBeenCalled();
  });

  it("FTU-0746: Stripe says verified but the webhook has not landed (profile 'pending'): answer processing, write nothing, no claim", async () => {
    stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({ id: "vs_sent", status: "verified", url: null, metadata: { user_id: "user-1" } });
    scenario.writeSelectRows.profiles = [{ user_id: "user-1" }];
    const { status, body } = await startAgain();
    expect(status).toBe(200);
    expect(body).toEqual({ processing: true });
    // Never 'verified' from here: that would skip the webhook's ban, fingerprint and threshold checks.
    expect(profileWrites()).toEqual([]);
    expect((scenario.rpcCalls ?? []).map((c) => c.name)).not.toContain("claim_idv_attempt");
    expect(stripeMock.identity.verificationSessions.create).not.toHaveBeenCalled();
  });

  it("FTU-0746: a verified session naming someone else is never recorded for this member; it takes the old path to a person", async () => {
    stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({ id: "vs_sent", status: "verified", url: null, metadata: { user_id: "someone-else" } });
    const { body } = await startAgain();
    expect(body.alreadyVerified).toBeUndefined();
    expect(profileWrites().some((w) => (w.payload as { idv_status?: string }).idv_status === "verified")).toBe(false);
    expect((scenario.rpcCalls ?? []).map((c) => c.name)).toContain("claim_idv_attempt");
  });

  it("FTU-0746: a session that was never submitted (canceled at Stripe) still takes the old path, so the guard is narrow", async () => {
    stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({ id: "vs_sent", status: "canceled", url: null, metadata: { user_id: "user-1" } });
    const { body } = await startAgain();
    expect(body.processing).toBeUndefined();
    expect((scenario.rpcCalls ?? []).map((c) => c.name)).toContain("claim_idv_attempt");
  });
});
