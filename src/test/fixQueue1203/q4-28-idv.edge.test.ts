/**
 * Fix queue 1203, packet Q4-28 (edge half), FTU-0746 (same problem FTU-1458).
 *
 * Back from Stripe before the processing/verified webhook lands, the profile still says 'pending'. Tapping Continue
 * used to claim an attempt, hit attempt_limit_reached, and the stranded-pending branch moved a check Stripe already
 * had to manual review ("with our team") and queued an admin review. Now a stored session Stripe is processing (or
 * has verified) answers { processing: true } before any claim and writes nothing.
 *
 * Runs the REAL function source through the edge harness; Stripe and Supabase are doubled.
 *
 * @mutate supabase/functions/stripe-idv-start/index.ts |         if (profile.idv_status === "pending" && existing.status === "processing") { |         if (false) {
 * @mutate supabase/functions/stripe-idv-start/index.ts |         if (profile.idv_status === "pending" && existing.status === "verified" && existing.metadata?.user_id === user.id) { |         if (false) {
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

  it("FTU-0746: Stripe says verified but the webhook was lost (profile 'pending'): the profile is written verified, answer alreadyVerified", async () => {
    stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({ id: "vs_sent", status: "verified", url: null, metadata: { user_id: "user-1" } });
    scenario.writeSelectRows.profiles = [{ user_id: "user-1" }];
    const { status, body } = await startAgain();
    expect(status).toBe(200);
    expect(body).toEqual({ alreadyVerified: true });
    const writes = profileWrites();
    expect(writes).toHaveLength(1);
    expect(writes[0].op).toBe("update");
    expect(writes[0].payload).toEqual({ idv_status: "verified", idv_failure_reason: null });
    // Only this member's row, and only while it still says 'pending' (never over a webhook's newer answer).
    expect(writes[0].filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ column: "user_id", value: "user-1" }),
      expect.objectContaining({ column: "idv_status", value: "pending" }),
    ]));
    expect((scenario.rpcCalls ?? []).map((c) => c.name)).not.toContain("claim_idv_attempt");
    expect(stripeMock.identity.verificationSessions.create).not.toHaveBeenCalled();
  });

  it("FTU-0746: verified at Stripe but the webhook already moved the row (0 rows): answer processing so the sheet re-reads", async () => {
    stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({ id: "vs_sent", status: "verified", url: null, metadata: { user_id: "user-1" } });
    scenario.writeSelectRows.profiles = [];
    const { body } = await startAgain();
    expect(body).toEqual({ processing: true });
    expect((scenario.rpcCalls ?? []).map((c) => c.name)).not.toContain("claim_idv_attempt");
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
