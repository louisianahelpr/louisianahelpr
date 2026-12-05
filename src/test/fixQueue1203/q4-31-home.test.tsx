/**
 * Fix queue 12-03, packet Q4-31: FTU-0082 (Home's money strip and payout ask ignored Declutter sales). Its own file:
 * useHomeMoney needs the earnings and spend reads mocked, which q4-31.test.tsx does not.
 *
 * @mutate src/pages/home/homeDashboard/homeMoney.ts |   if (opts.withSales && profile && sales && sales.cents > 0 && !salesQ.isError) { |   if (false) {
 * @mutate src/pages/home/HomeDashboard.tsx |   const money = useHomeMoney(user, { withSales: true }); |   const money = useHomeMoney(user);
 * @mutate src/lib/declutter/payoutWords.ts |   return (r.status === "pending" \|\| r.status === "failed") && r.amount_cents > 0 && (r.attempts ?? 0) < PAYOUT_TRIES; |   return r.amount_cents > 0;
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { blankComments } from "../helpers/blankNonCode";

const st = vi.hoisted(() => ({
  payouts: [
    { order_id: "o1", amount_cents: 4000, status: "pending", attempts: 0, executed_at: null, title: "Oak chair" },
    { order_id: "o2", amount_cents: 2500, status: "succeeded", attempts: 1, executed_at: "2026-11-30T12:00:00Z", title: "Lamp" },
    { order_id: "o3", amount_cents: 900, status: "failed", attempts: 12, executed_at: null, title: "Blue mug" },
  ] as unknown[],
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { stripe_account_id: null, subscription_tier: "free" }, isLoading: false }) }));
vi.mock("@/hooks/useProfileTabData", () => ({ useProfileEarnings: () => ({ data: { jobs: [] }, isError: false }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useFirstPayoutFeeKnown: () => true }));
vi.mock("@/components/profile/earningsTab/usePosterSpendData", () => ({ usePosterSpendData: () => ({ data: undefined, isError: false }) }));
vi.mock("@/lib/declutter/salePayouts", () => ({ fetchMySalePayouts: async () => st.payouts, salePayoutsKey: (u: string) => ["declutter", "sale-payouts", u] }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => null, usePayoutSetupPaused: () => false }));

import { useHomeMoney } from "@/pages/home/homeDashboard/homeMoney";
import { HomeMoneyTiles } from "@/pages/home/homeDashboard/HomeMoneyTiles";

const ROOT = resolve(__dirname, "../../..");
const USER = { id: "u1" } as Parameters<typeof useHomeMoney>[0];

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
}

describe("fix queue 12-03 Q4-31 (Home)", () => {
  it("FTU-0082: a seller's unsent sale payout joins Home's Coming to you and the payout ask; sent or given-up ones do not", async () => {
    const { result } = renderHook(() => useHomeMoney(USER, { withSales: true }), { wrapper });
    await waitFor(() => expect(result.current.coming).not.toBeNull());
    const c = result.current.coming!;
    expect(c.cents).toBe(4000);
    expect(c.hasPayoutAccount).toBe(false);
    expect(c.sales?.titles).toEqual(["Oak chair"]);
    // The tile names the sale and the plain state.
    render(<HomeMoneyTiles money={result.current} placement="main" />, { wrapper });
    expect(screen.getByText("$40.00")).toBeTruthy();
    expect(screen.getByText("From Oak chair. Kept for you until you add a payout account.")).toBeTruthy();
    // Home's Needs you ask is built from money.coming without an account, so Home must ask for the sales.
    const home = blankComments(readFileSync(resolve(ROOT, "src/pages/home/HomeDashboard.tsx"), "utf8"));
    expect(home).toContain("useHomeMoney(user, { withSales: true })");
    expect(home).toContain("money.coming && !money.coming.hasPayoutAccount");
  });

  it("FTU-0082: without withSales (You › Money adds its own sales count) nothing is counted twice", async () => {
    const { result } = renderHook(() => useHomeMoney(USER), { wrapper });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.coming).toBeNull();
  });
});
