// @mutate src/hooks/useContinueDays.ts | refetchInterval: CONTINUE_DAY_REFRESH_MS, |
/** JOB-278: an open card re-reads its job's continue day, so the other side's proposal or answer shows without a remount. */
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";

const fetchContinueDay = vi.fn(async () => null);
vi.mock("@/lib/continueDayReads", () => ({ fetchContinueDay: () => fetchContinueDay(), fetchContinueDays: async () => ({}) }));

const { useContinueDay, CONTINUE_DAY_REFRESH_MS } = await import("@/hooks/useContinueDays");

describe("JOB-278", () => {
  it("re-reads every CONTINUE_DAY_REFRESH_MS while enabled", async () => {
    vi.useFakeTimers();
    try {
      const client = new QueryClient();
      const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
      renderHook(() => useContinueDay("job-1", true), { wrapper });
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      const first = fetchContinueDay.mock.calls.length;
      expect(first).toBe(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(CONTINUE_DAY_REFRESH_MS + 10); });
      expect(fetchContinueDay.mock.calls.length).toBeGreaterThan(first);
    } finally {
      vi.useRealTimers();
    }
  });
  it("the job page's read refreshes on the same clock", () => {
    expect(readFileSync("src/pages/jobs/jobPage/useContinueDayActions.tsx", "utf8")).toContain("refetchInterval: CONTINUE_DAY_REFRESH_MS");
    expect(readFileSync("src/pages/jobs/jobPage/useContinueDayActions.tsx", "utf8")).toContain("const CONTINUE_DAY_REFRESH_MS = 20_000;");
    expect(CONTINUE_DAY_REFRESH_MS).toBe(20_000);
    expect(CONTINUE_DAY_REFRESH_MS).toBeLessThanOrEqual(30_000);
  });
});
