/**
 * FTU-0378: an apply on a job that isn't in the loaded feed (a notification, ?quickApply=) read the job from
 * public.jobs, which RLS refuses to anyone not on the job, so the "Application sent" pop-up lost its title and pay.
 * It reads open_jobs_browse now, the view QuickApplyHandler opened the sheet from.
 *
 * @mutate src/pages/home/useApplyFlow.ts | supabase.from("open_jobs_browse").select(columns).eq("id", confirmApplyJobId) | supabase.from("jobs").select(columns).eq("id", confirmApplyJobId)
 */
import { describe, it, expect, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const tables: string[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(),
    from: (table: string) => {
      tables.push(table);
      const row = table === "open_jobs_browse" ? { id: "job-9", title: "Rake leaves", budget: 40, status: "open" } : null;
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) };
    },
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }) }));
vi.mock("@/lib/toast", () => ({ errorToast: vi.fn() }));
vi.mock("@/hooks/useNotificationPermissionPrompt", () => ({ recordJobActionForPermissionPrompt: vi.fn() }));
vi.mock("@/hooks/useImpersonation", () => ({ assertWritable: () => true }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/lib/requireOnline", () => ({ requireOnline: () => true }));

import { useApplyFlow } from "./useApplyFlow";

const USER = { id: "helper-1" } as unknown as Parameters<typeof useApplyFlow>[0]["user"];

describe("FTU-0378: an out-of-feed apply reads the job from the browse view", () => {
  it("the confirm job has its title and pay, read from open_jobs_browse, never public.jobs", async () => {
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
    );
    const { result } = renderHook(() => useApplyFlow({ user: USER, allJobs: [] }), { wrapper });
    act(() => { result.current.setConfirmApplyJobId("job-9"); });
    await waitFor(() => expect(result.current.confirmApplyJob?.title).toBe("Rake leaves"));
    expect(Number(result.current.confirmApplyJob?.budget)).toBe(40);
    expect(tables).toContain("open_jobs_browse");
    expect(tables).not.toContain("jobs");
  });
});
