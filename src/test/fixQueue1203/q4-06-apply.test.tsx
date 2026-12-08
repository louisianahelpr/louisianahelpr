/**
 * Fix queue 12-03, Q4-06 (Jobs: job page and applying), the apply path. One test per finding, named by its id.
 * (The rest of Q4-06 is in q4-06.test.tsx; this file mocks the apply flow's own modules.)
 *
 * Server proof for JOB-135: src/test/pglite/applyRefusesSuggestionTooSoon.pglite.mjs (red with LH_PROOF_REVERT=1).
 *
 * @mutate supabase/migrations/20261208001500_apply_refuses_suggestion_too_soon.sql |       RAISE EXCEPTION 'suggestion_too_soon' USING ERRCODE = '22023', |       RAISE NOTICE 'suggestion_too_soon' USING ERRCODE = '22023',
 * @mutate src/pages/home/useApplyFlow.ts | { ...prev, noteWithheld: true } | { ...prev, noteWithheld: false }
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";

const rpcMock = vi.fn();
let resolveReadback: ((flagged: boolean) => void) | null = null;
let readbacks = 0;

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => {
      rpcMock(...args);
      return Promise.resolve({ data: args[0] === "rpc_check_application_rate" ? { allowed: true } : "app-1", error: null });
    },
    from: () => ({
      select: (cols: string) => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: () => {
              if (cols !== "flagged_hidden") return Promise.resolve({ data: null, error: null });
              readbacks++;
              return new Promise((resolve) => {
                resolveReadback = (flagged) => resolve({ data: { flagged_hidden: flagged }, error: null });
              });
            },
          }),
          then: (r: (v: unknown) => void) => r({ count: 1, error: null }),
        }),
      }),
    }),
  },
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock("@/lib/toast", () => ({ errorToast: vi.fn() }));
vi.mock("@/hooks/useNotificationPermissionPrompt", () => ({ recordJobActionForPermissionPrompt: vi.fn() }));
vi.mock("@/hooks/useImpersonation", () => ({ assertWritable: () => true }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/lib/requireOnline", () => ({ requireOnline: () => true }));

import { useApplyFlow } from "@/pages/home/useApplyFlow";
import { resolveApplyErrorCopy } from "@/pages/home/applyErrorCopy";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";

const USER = { id: "helpr-1" } as unknown as Parameters<typeof useApplyFlow>[0]["user"];
const JOB = { id: "job-1", title: "Mow the yard", budget: 40 } as unknown as Parameters<typeof useApplyFlow>[0]["allJobs"][number];

function setup() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return renderHook(() => useApplyFlow({ user: USER, allJobs: [JOB] }), { wrapper });
}

describe("Q4-06 apply path", () => {
  beforeEach(() => {
    rpcMock.mockReset();
    resolveReadback = null;
    readbacks = 0;
  });

  it("JOB-145: 'Application sent' opens after the apply alone; no rate pre-check, no attempt record, the note readback updates the open pop-up", async () => {
    const { toast } = await import("sonner");
    vi.mocked(toast.dismiss).mockClear();
    const { result } = setup();
    act(() => { result.current.setApplyMessage("I have a mower and can come Saturday"); });
    act(() => { result.current.handleApplyConfirm("job-1"); });

    // The pop-up is open while the flagged_hidden readback is still in flight.
    await waitFor(() => expect(result.current.applicationSent?.jobId).toBe("job-1"));
    expect(readbacks).toBe(1);
    expect(resolveReadback).not.toBeNull();
    expect(result.current.applicationSent?.noteWithheld).toBe(false);
    expect(toast.dismiss).toHaveBeenCalledWith("apply-pending");

    // One server call before the pop-up, and it is the apply itself.
    expect(rpcMock.mock.calls.map((c) => c[0])).toEqual(["apply_to_job"]);

    // The server withheld the note: the open pop-up says so.
    await act(async () => { resolveReadback?.(true); });
    await waitFor(() => expect(result.current.applicationSent?.noteWithheld).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(rpcMock.mock.calls.map((c) => c[0])).toEqual(["apply_to_job"]);
  });

  it("JOB-135: apply refuses a suggested start under 2 hours away (the hire's own floor), and the Helpr is told why", () => {
    const def = effectiveDefs("supabase/migrations").get("apply_to_job_with_time");
    expect(def?.file).toBe("20261208001500_apply_refuses_suggestion_too_soon.sql");
    const body = blankSqlComments(def!.stmt);
    expect(body).toMatch(
      /IF \(\(p_suggested_date \+ COALESCE\(p_suggested_time, v_job\.start_time, '23:59'::time\)\) AT TIME ZONE 'America\/Chicago'\) < now\(\) \+ interval '2 hours' THEN\s+RAISE EXCEPTION 'suggestion_too_soon'/,
    );
    // The same floor the hire refuses with, read the same way.
    const hire = blankSqlComments(effectiveDefs("supabase/migrations").get("accept_application_at_suggested_time")!.stmt);
    expect(hire).toMatch(/\(v_date \+ COALESCE\(v_time, v_job\.start_time, '23:59'::time\)\) AT TIME ZONE 'America\/Chicago'\) < now\(\) \+ interval '2 hours'/);
    // Every older refusal is still there.
    for (const code of ["suggestion_not_allowed", "suggestion_date_invalid", "suggestion_same_as_job"]) {
      expect(body).toContain(`RAISE EXCEPTION '${code}'`);
    }
    expect(resolveApplyErrorCopy("suggestion_too_soon")).toBe("Pick a time at least 2 hours from now.");
    expect(RPC_ERROR_COPY.apply_to_job_with_time.suggestion_too_soon).toBe("Pick a time at least 2 hours from now.");
  });
});
