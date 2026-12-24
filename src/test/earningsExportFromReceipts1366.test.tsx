// @mutate src/components/profile/EarningsTab.tsx | next.delete("export"); |
// FTU-1366: Receipts' tax row links /profile?tab=earnings&export=1, which opens the earnings statement dialog once.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { useEffect } from "react";
import type { StripePayoutData } from "@/components/profile/earningsTab/types";

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    user: { id: "helper-1" },
    profile: { subscription_tier: "free", subscription_expires_at: null, stripe_account_id: "acct_1" },
    loading: false,
  }),
}));
vi.mock("@/components/money/FeesOwedLine", () => ({ FeesOwedLine: () => null }));
vi.mock("@/components/money/PayoutFailedCard", () => ({ PayoutFailedCard: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 2, useJobTakeHomeFeeDollars: () => 2 }));
vi.mock("@/pages/home/homeDashboard/homeMoney", () => ({ useHomeMoney: () => ({ coming: null, held: null }) }));
vi.mock("@/hooks/useHelperMilestones", () => ({ useHelperMilestones: () => {} }));
vi.mock("@/components/profile/HelperStreakBadge", () => ({
  HelperStreakBadge: () => null,
  useHelperStreak: () => ({ settled: true, streak: 0 }),
  streakShows: () => false,
}));
vi.mock("@/components/EarningsExport", () => ({ EarningsExport: ({ open }: { open: boolean }) => (open ? <p>export dialog open</p> : null) }));
vi.mock("@/components/ProUpgradeSheet", () => ({ default: () => null }));
vi.mock("@/components/wallet/PayoutCelebration", () => ({ PayoutCelebration: () => null }));
vi.mock("@/components/profile/EarningsBreakdownCharts", () => ({ EarningsBreakdownCharts: () => <p>breakdown charts</p> }));
vi.mock("@/components/PaymentTab", () => ({
  PaymentTab: ({ onSettled }: { onSettled?: () => void }) => {
    useEffect(() => { onSettled?.(); }, [onSettled]);
    return <p>bank account section</p>;
  },
}));
vi.mock("@/components/profile/earningsTab/MoneyBalances", () => ({ MoneyBalances: () => null }));
vi.mock("@/components/profile/earningsTab/SpentSection", () => ({ SpentSection: () => <p>spent section</p> }));
vi.mock("@/hooks/usePayoutChecking", () => ({ usePayoutChecking: () => false }));
vi.mock("@/components/payouts/usePayoutAccountState", () => ({ usePayoutAccountState: () => null }));

const stripeData: StripePayoutData = {
  connected: true,
  payouts_enabled: true,
  available: [{ amount: 24_500, currency: "usd" }],
  pending: [{ amount: 8_000, currency: "usd" }],
  payouts: [],
};
vi.mock("@/components/profile/earningsTab/useEarningsData", () => ({
  useEarningsData: () => ({
    stripeData,
    stripeLoading: false,
    stripeError: false,
    ledgerError: false,
    ledgerPending: false,
    payoutLedger: [],
    refreshing: false,
    handleRefresh: () => {},
    // The Declutter sales half of the hook (Q3-24 on the train gates the summary on it): answered, no sales.
    salePayouts: [],
    salesError: false,
    refetchSales: () => {},
    salesBeforeHandover: false,
    salesSettled: true,
    salesKnown: true,
  }),
}));

import { EarningsTab } from "@/components/profile/EarningsTab";


function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.search}</p>;
}

function renderTab(url: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <EarningsTab earningsJobs={[]} tips={[]} loading={false} onBack={() => {}} helperId="helper-1" helperName="Test Helpr" />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("FTU-1366: ?export=1 opens the earnings statement", () => {
  beforeEach(() => { window.localStorage.clear(); });
  afterEach(() => cleanup());

  it("opens the dialog and drops the param", async () => {
    renderTab("/profile?tab=earnings&export=1");
    expect(await screen.findByText("export dialog open", undefined, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("?tab=earnings");
  });

  it("control: without the param the dialog stays closed", async () => {
    renderTab("/profile?tab=earnings");
    await screen.findByText("bank account section", undefined, { timeout: 3000 });
    expect(screen.queryByText("export dialog open")).toBeNull();
  });
});
