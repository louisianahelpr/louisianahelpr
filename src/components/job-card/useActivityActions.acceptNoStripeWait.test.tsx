// JOB-184 (12-16 audit lane job-04): see the describe below.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const UNFUNDED = { code: "23514", message: "not funded" };
const { toastError, written, rpcNames } = vi.hoisted(() => ({
  toastError: vi.fn(),
  // Every .update()/.upsert()/.insert() payload, by table: a refusal must not write the job itself (Q1187).
  written: [] as { table: string; payload: unknown }[],
  rpcNames: [] as string[],
}));
const rpcResult = { current: { data: null as unknown, error: null as unknown } };

function chain(table: string, result: unknown) {
  const self: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "or", "in", "neq", "order", "limit", "maybeSingle", "single"]) {
    self[m] = () => self;
  }
  for (const m of ["update", "upsert", "insert"]) {
    self[m] = (payload: unknown) => { written.push({ table, payload }); return self; };
  }
  self.then = (resolve: (v: unknown) => void) => resolve(result);
  return self;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: async () => ({ data: null, error: null }) },
    from: (table: string) => chain(table, { data: null, error: UNFUNDED }),
    rpc: async (name: string) => { rpcNames.push(name); return rpcResult.current; },
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: toastError, success: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(), hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/lib/successMoment", () => ({ fireSuccessMoment: vi.fn(), SUCCESS_MOMENT_LIFETIME_MS: 0 }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));
vi.mock("@/lib/notifications", () => ({ createNotification: vi.fn(), notifyJobParty: vi.fn() }));
vi.mock("@/lib/pushPermissionNudge", () => ({ usePushPermissionNudge: () => vi.fn() }));
vi.mock("@/hooks/useStripeConnectCheck", () => ({
  useStripeConnectCheck: () => ({ checkHelperAwardEligibility: async () => { rpcNames.push("stripe-status"); return { ok: true }; } }),
}));
vi.mock("./activityActions/useOptimisticJobCache", () => ({
  useOptimisticJobCache: () => ({ optimisticallyPatchJob: () => undefined, rollbackActivity: vi.fn() }),
}));
vi.mock("./activityActions/useApplicantsState", () => ({
  useApplicantsState: () => ({
    selectedJob: null, setSelectedJob: vi.fn(),
    applications: [], setApplications: vi.fn(),
    applicationsLoading: false, applicationsError: null,
    inlineApplicants: {}, setInlineApplicants: vi.fn(),
    loadingApplicants: {}, applicantErrors: {},
    loadApplications: vi.fn(), loadInlineApplicants: vi.fn(),
  }),
}));

import { useActivityActions } from "./useActivityActions";
import type { Application } from "@/components/job-card/activityConstants";

type Args = Parameters<typeof useActivityActions>[0];
const USER = { id: "user-1" } as unknown as Args["user"];
void UNFUNDED;

/**
 * JOB-184 (Jobs deep audit 12-03): the Accept tap waited on a live Stripe status read (stripe-connect, an edge cold
 * start plus a Stripe call) whose answer the accept never used. The accept RPC now goes first; the read runs after
 * it answers, before the payout prompt, and never on a refused accept.
 *
 * @mutate src/components/job-card/activityActions/useOfferHandlers.ts |       if (!acceptError) {\n        await checkHelperAwardEligibility(); |       await checkHelperAwardEligibility();\n      if (!acceptError) {
 */
describe("JOB-184: Accept never waits on Stripe before the accept", () => {
  beforeEach(() => {
    toastError.mockReset();
    rpcResult.current = { data: null, error: null };
    written.length = 0;
    rpcNames.length = 0;
  });
  const run = async (app: Application) => {
    const { result } = renderHook(() =>
      useActivityActions({ user: USER, postedJobs: [], appliedApps: [], refresh: vi.fn(async () => undefined), setStatusFilter: vi.fn() }),
    );
    await act(async () => { await result.current.handleHelperResponse(app, true); });
  };
  it("an application accept calls accept_job_offer first, then syncs Stripe", async () => {
    rpcResult.current = { data: { state: "accepted" }, error: null };
    await run({ id: "app-1", job_id: "job-1", helper_id: "user-1" } as unknown as Application);
    expect(rpcNames.slice(0, 2)).toEqual(["accept_job_offer", "stripe-status"]);
  });
  it("a refused accept never calls Stripe", async () => {
    rpcResult.current = { data: null, error: { code: "40P01", message: "deadlock detected" } };
    await run({ id: "app-1", job_id: "job-1", helper_id: "user-1" } as unknown as Application);
    expect(rpcNames).toEqual(["accept_job_offer"]);
  });
  it("a direct offer accept calls respond_to_direct_offer first, then syncs Stripe", async () => {
    rpcResult.current = { data: { action: "accepted" }, error: null };
    await run({ id: "direct-job-2", job_id: "job-2", helper_id: "user-1" } as unknown as Application);
    expect(rpcNames.slice(0, 2)).toEqual(["respond_to_direct_offer", "stripe-status"]);
  });
});
