/**
 * JOB-583: the admin nav's numbers come from ONE read, admin_queue_counts(), on every page (it was 20+ reads). A count
 * the server could not read is unknown, never 0. A decision on any queue screen still refreshes the numbers. Money held
 * for a person has a badge of its own. SQL proof: src/test/pglite/adminQueueCounts.pglite.mjs.
 *
 * @mutate src/components/admin/adminRailBadges.ts |   const enabled = wanted && server.data === null; |   const enabled = wanted;
 */
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc, from: h.from } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));

import { adminBadgeFor, adminPendingTotal, countsFromServer, useAdminPendingCounts } from "@/components/admin/adminRailBadges";

const COUNTS = {
  stalled: 2, banreview: 1, credentials: 0, exceptions: 0, fraud: 3, idvreview: 1, disputes: 2, support: 4, reports: 5, payouts: 6, jobs: 8,
  declutter_problems: 1, declutter_flagged: 2, declutter_held: 3, declutter_ship_claims: 4, shops: 7,
};
const setup = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { qc, ...renderHook(() => useAdminPendingCounts(true), { wrapper }) };
};

describe("admin queue counts come from one read (JOB-583)", () => {
  beforeEach(() => {
    h.rpc.mockReset().mockResolvedValue({ data: COUNTS, error: null });
    h.from.mockReset();
  });

  it("asks the server once and nothing else", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.data.stalled).toBe(2));
    expect(h.rpc.mock.calls.map((c) => c[0])).toEqual(["admin_queue_counts"]);
    expect(h.from).not.toHaveBeenCalled();
    expect(result.current.isError).toBe(false);
    expect(result.current.data).toMatchObject({ payouts: 6, jobs: 8, declutter: 10, shops: 7, reports: 5 });
  });

  it("a decision on a queue screen reads the counts again, every time", async () => {
    const { qc, result } = setup();
    await waitFor(() => expect(result.current.data.stalled).toBe(2));
    for (const [i, queryKey] of [["admin-fraud-flags"], ["admin-fraud-flags"], ["admin-reports"], ["admin-reports"], ["admin-jobs", "flagged-count"]].entries()) {
      await act(async () => { await qc.invalidateQueries({ queryKey }); });
      await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(i + 2));
    }
  });

  it("a server without the function answers through the queues' own reads", async () => {
    h.rpc.mockImplementation(async (fn: string) => fn === "admin_queue_counts"
      ? { data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_queue_counts" } }
      : { data: [], error: null });
    setup();
    await waitFor(() => expect(h.rpc.mock.calls.length).toBeGreaterThan(3));
  });

  it("an unread count is unknown, not 0; a switched-off part is neither", () => {
    const all = { declutter: true, shipping: true, shops: true };
    const broken = countsFromServer({ ...COUNTS, payouts: null }, all);
    expect(broken.data.payouts).toBeUndefined();
    expect(broken.isError).toBe(true);
    const off = countsFromServer({ ...COUNTS, shops: null, declutter_ship_claims: null }, { declutter: false, shipping: false, shops: false });
    expect(off).toMatchObject({ isError: false, data: { shops: 0, declutter: 3 } });
  });

  it("held payouts have a badge and count in the Admin row", () => {
    expect(adminBadgeFor("payouts", {}, { payouts: 6 })).toBe(6);
    expect(adminBadgeFor("payouts", { payouts: 9 }, {})).toBeUndefined();
    expect(adminPendingTotal({ payouts: 6, stalled: 1 })).toBe(7);
  });
});
