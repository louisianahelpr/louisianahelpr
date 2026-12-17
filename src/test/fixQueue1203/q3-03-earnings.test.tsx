/**
 * Fix queue 12-3, packet Q3-03 (review 3), FTU-0590: when the earnings read fails, Money shows the error in place of
 * the parts built from that read, never next to them. Before this, the range summary ("$0.00 total earned"), the
 * week forecast, the month goal and the breakdown charts drew from earningsJobs = [] right under "Couldn't load your
 * earnings". The wallet (its own Stripe read) still shows.
 *
 * Lives in its own file because EarningsTab needs a different set of mocks than q3-03.test.tsx.
 *
 * @mutate src/components/profile/EarningsTab.tsx |   const earnedFailed = !!sectionError; |   const earnedFailed = false;
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useEffect } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "../helpers/blankNonCode";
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
vi.mock("@/components/EarningsExport", () => ({ EarningsExport: () => null }));
vi.mock("@/components/ProUpgradeSheet", () => ({ default: () => null }));
vi.mock("@/components/wallet/PayoutCelebration", () => ({ PayoutCelebration: () => null }));
vi.mock("@/components/profile/EarningsBreakdownCharts", () => ({ EarningsBreakdownCharts: () => <p>breakdown charts</p> }));
vi.mock("@/components/PaymentTab", () => ({
  PaymentTab: ({ onSettled }: { onSettled?: () => void }) => {
    useEffect(() => { onSettled?.(); }, [onSettled]);
    return <p>bank account section</p>;
  },
}));
vi.mock("@/components/profile/earningsTab/SpentSection", () => ({ SpentSection: () => <p>spent section</p> }));
// FTU-1367 (audit 12-16): Money's gift-card and referral balance row reads its own tables; not what this test covers.
vi.mock("@/components/profile/earningsTab/MoneyBalances", () => ({ MoneyBalances: () => null }));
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

const ERROR = "Couldn't load your earnings.";

function renderTab(failed: boolean, url = "/profile?tab=earnings") {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <EarningsTab
          earningsJobs={[]}
          tips={[]}
          loading={false}
          onBack={() => {}}
          helperId="helper-1"
          helperName="Test Helpr"
          sectionError={failed ? <p role="alert">{ERROR}</p> : undefined}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Q3-03 review 3, FTU-0590: a failed earnings read hides the earned figures built from it", () => {
  beforeEach(() => { window.localStorage.clear(); });
  afterEach(() => cleanup());

  it("control: with the read in, the empty summary and the insights row draw (so the case below is not vacuous)", async () => {
    renderTab(false);
    await screen.findByText("bank account section", undefined, { timeout: 3000 });
    const text = (document.body.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toMatch(/\$0\.00 ?total earned/i);
    expect(screen.getByRole("heading", { name: "Earned" })).toBeTruthy();
    expect(text).toContain("$245.00");
    expect(text).toContain("More insights");
  });

  it("with the read failed: the error, the wallet, no $0 earned figure, no forecast, goal or charts", async () => {
    renderTab(true);
    // The wallet has its own read and still shows; wait for the earned half to settle on it.
    expect(await screen.findByText(/\$245\.00/, undefined, { timeout: 3000 })).toBeTruthy();
    await screen.findByText("bank account section", undefined, { timeout: 3000 });
    const text = (document.body.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain(ERROR);
    expect(text).not.toMatch(/total earned/i);
    // The earned summary is gone. ("On its way $0.00" is the Coming tile, its own read, useHomeMoney.)
    expect(screen.queryByRole("heading", { name: "Earned" })).toBeNull();
    expect(text).not.toMatch(/\$0\.00 ?total earned/i);
    expect(text).not.toMatch(/earned so far/i);
    expect(text).not.toContain("breakdown charts");
    expect(text).not.toContain("More insights");
  });

  it("the week forecast and the month goal (reached through the summary's range switch, hidden above) are gated too", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../components/profile/EarningsTab.tsx"), "utf8"));
    expect(src).toContain('{!earnedFailed && range === "week" && (');
    expect(src).toContain('{!earnedFailed && range === "month" && (');
    expect(src).toContain("{!earnedFailed && <Suspense fallback={<HelprSpinner />}>");
  });
});
