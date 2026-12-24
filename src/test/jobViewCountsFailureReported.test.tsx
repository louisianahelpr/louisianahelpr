/**
 * JOB-032: a get_job_view_counts failure (other than the RPC not existing) returned {} with no report, so every
 * posted job read "Seen by 0" and nothing was logged. It now reports a warning before falling back.
 *
 * @mutate src/pages/posts/postedJobs/useJobAnalytics.ts | report(error, { severity: "warning", tags: { source: "useJobAnalytics.viewCounts" } }); |
 */
import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const reportMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/errorLogger", () => ({ report: reportMock }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: async () => ({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }) },
}));

import { useJobAnalytics } from "@/pages/posts/postedJobs/useJobAnalytics";

describe("view-count read failure (JOB-032)", () => {
  it("is reported, not swallowed", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    renderHook(() => useJobAnalytics([{ id: "j1" } as any], { j1: 2 }), { wrapper });
    await waitFor(() => expect(reportMock).toHaveBeenCalledTimes(1));
    expect(reportMock.mock.calls[0][1]).toMatchObject({ severity: "warning", tags: { source: "useJobAnalytics.viewCounts" } });
  });
});
