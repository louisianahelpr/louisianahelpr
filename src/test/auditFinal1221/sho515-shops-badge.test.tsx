import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * SHO-515: the owner learns a Shops case is waiting from the Admin menu itself. The Shops row counted problems, held
 * items and paperwork, but a refund that gave up and a payout on hold were only seen by opening the page.
 *
 * @mutate src/components/admin/adminRailBadges.ts | + (data?.refunds ?? []).filter((r) => notSeed(r) && refundNeedsAdmin(r)).length | + 0
 * @mutate src/components/admin/adminRailBadges.ts | + (data?.payouts ?? []).filter((p) => notSeed(p) && payoutNeedsAdmin(p)).length | + 0
 * @mutate src/components/admin/shopsQueueNeeds.ts | r.attempts >= REFUND_MAX_TRIES | r.attempts >= 99
 */
const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));

import { useShopsQueueCount } from "@/components/admin/adminRailBadges";
import { payoutNeedsAdmin, refundNeedsAdmin } from "@/components/admin/shopsQueueNeeds";

const wrap = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);
const queue = {
  problems: [{ is_seed: false }, { is_seed: true }],
  refunds: [
    { status: "failed", attempts: 2, is_seed: false },
    { status: "failed", attempts: 12, is_seed: false },
    { status: "held_for_review", attempts: 0, is_seed: false },
    { status: "held_for_review", attempts: 0, is_seed: true },
  ],
  payouts: [
    { status: "pending", attempts: 0, on_hold: false, is_seed: false },
    { status: "pending", attempts: 0, on_hold: true, is_seed: false },
    { status: "failed", attempts: 3, on_hold: false, is_seed: true },
  ],
};
beforeEach(() => {
  rpc.mockImplementation(async (n: string) => ({
    data: n === "shops_admin_queue" ? queue : n === "shops_admin_paperwork" ? { permits: [], registrations: [] } : [],
    error: null,
  }));
});

describe("SHO-515: the Shops row counts every case a person has to decide", () => {
  it("adds refunds that gave up and payouts on hold, never test rows or ones still retrying", async () => {
    const { result } = renderHook(() => useShopsQueueCount(true), { wrapper: wrap });
    // 1 problem + 2 refunds + 1 payout.
    await waitFor(() => expect(result.current.data).toBe(4));
  });
  it("uses the same rule the cards use, so the number matches the rows", () => {
    expect(refundNeedsAdmin({ status: "failed", attempts: 11 })).toBe(false);
    expect(refundNeedsAdmin({ status: "failed", attempts: 12 })).toBe(true);
    expect(payoutNeedsAdmin({ status: "failed", attempts: 2, on_hold: false })).toBe(false);
    expect(payoutNeedsAdmin({ status: "failed", attempts: 3, on_hold: false })).toBe(true);
    expect(readFileSync("src/components/admin/AdminShopsOrders.tsx", "utf8")).toContain("shopsQueueNeeds");
  });
});
