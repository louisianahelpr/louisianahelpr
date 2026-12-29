/**
 * Fix queue 12-03, packet Q4-31 review (DEC-293): You › Money's "On its way" tile and Home use ONE account rule.
 * EarningsTab built the sales tile with payoutAccountReady (payouts enabled), Home with "a Stripe account exists", so a
 * seller whose new bank Stripe was still checking read "Kept for you until you add your bank" on Money (and the
 * tile opened the payout setup) while Home said "It goes out once the sale is final". Its own file: EarningsTab needs
 * the page's own reads mocked.
 *
 * @mutate src/components/profile/EarningsTab.tsx | withSalesComing(money, salePayouts ?? [], !!profile?.stripe_account_id, salesBeforeHandover ?? null, openProblemOrders) | withSalesComing(money, salePayouts ?? [], payoutAccountReady(profile), salesBeforeHandover ?? null, openProblemOrders)
 */
import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useEffect } from "react";
import type { StripePayoutData } from "@/components/profile/earningsTab/types";

let profileRow: Record<string, unknown> = {};
// FTU-1367: the balances row has its own reads (src/test/moneyBalancesFtu1367.test.tsx); not this file's subject.
vi.mock("@/components/profile/earningsTab/MoneyBalances", () => ({ MoneyBalances: () => null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "helper-1" }, profile: profileRow, loading: false }) }));
vi.mock("@/components/money/FeesOwedLine", () => ({ FeesOwedLine: () => null }));
vi.mock("@/components/money/PayoutFailedCard", () => ({ PayoutFailedCard: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
// No job pay: the tile is built from the sales alone (withSalesComing's own account argument).
vi.mock("@/pages/home/homeDashboard/homeMoney", () => ({ useHomeMoney: () => ({ coming: null, held: null }) }));
vi.mock("@/hooks/useHelperMilestones", () => ({ useHelperMilestones: () => {} }));
vi.mock("@/components/profile/HelperStreakBadge", () => ({
  HelperStreakBadge: () => null,
  useHelperStreak: () => ({ settled: true, streak: 0 }),
  streakShows: () => false,
}));
vi.mock("@/components/EarningsExport", () => ({ EarningsExport: () => null }));
vi.mock("@/components/wallet/PayoutCelebration", () => ({ PayoutCelebration: () => null }));
vi.mock("@/components/profile/EarningsBreakdownCharts", () => ({ EarningsBreakdownCharts: () => null }));
vi.mock("@/components/profile/earningsTab/SpentSection", () => ({ SpentSection: () => <p>spent section</p> }));
vi.mock("@/components/profile/earningsTab/DeclutterSalesEarned", () => ({ DeclutterSalesEarned: () => null }));
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({ usePayoutSetupHireStatus: () => ({ allowed: true, settled: true }), usePayoutSetupHireAllowed: () => true }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => null, usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/usePayoutChecking", () => ({ usePayoutChecking: () => true }));
// Q1-21 (FTU-1338 / JOB-324): the wallet line reads the payout card's state. The account this test describes: details
// sent, nothing due, payouts off while Stripe checks the bank (the real payoutAccountState of that answer).
vi.mock("@/components/payouts/usePayoutAccountState", async () => {
  const { payoutAccountState } = await vi.importActual<typeof import("@/components/payouts/payoutAccountState")>("@/components/payouts/payoutAccountState");
  return {
    usePayoutAccountState: (enabled: boolean) => (enabled
      ? payoutAccountState({ connected: true, details_submitted: true, payouts_enabled: false, transfers_status: "inactive", requirements: [], disabled_reason: null })
      : null),
  };
});
vi.mock("@/components/PaymentTab", () => ({
  PaymentTab: ({ onSettled }: { onSettled?: () => void }) => {
    useEffect(() => { onSettled?.(); }, [onSettled]);
    return <p>bank account section</p>;
  },
}));

const stripeData: StripePayoutData = { connected: true, payouts_enabled: false, available: [], pending: [], payouts: [] };
const PENDING_SALE = { order_id: "o1", items_cents: 4000, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: 4000, status: "pending", executed_at: null, attempts: 0, title: "Oak chair", items: ["Oak chair"] };
let earningsData: Record<string, unknown> = {};
// Q3-24 review: both sales reads answered (EarningsTab holds its gates on them).
vi.mock("@/components/profile/earningsTab/useEarningsData", () => ({ useEarningsData: () => ({ salesSettled: true, salesKnown: true, openProblemOrders: [], ...earningsData }) }));

import { EarningsTab } from "@/components/profile/EarningsTab";

function renderTab() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/profile?tab=earnings"]}>
        <EarningsTab earningsJobs={[]} tips={[]} loading={false} onBack={() => {}} helperId="helper-1" helperName="Test Helpr" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("fix queue 12-03 Q4-31 review (You › Money)", () => {
  it("DEC-293: a seller who finished Stripe while the bank is checked is not told on Money to add a payout account", async () => {
    earningsData = {
      stripeData, stripeLoading: false, stripeError: false, ledgerError: false, ledgerPending: false, payoutLedger: [], refreshing: false,
      handleRefresh: () => {}, salePayouts: [PENDING_SALE], salesError: false, refetchSales: () => {}, salesBeforeHandover: null,
    };
    profileRow = { subscription_tier: "free", subscription_expires_at: null, stripe_account_id: "acct_1", stripe_payouts_enabled: false };
    const a = renderTab();
    // Home's caption for the same account (useHomeMoney: hasPayoutAccount = a Stripe account exists).
    expect(await screen.findByText("From Oak chair. It goes out once the sale is final.")).toBeTruthy();
    expect(screen.getByText("$40.00")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/add a payout account/i);
    a.unmount();
    // No Stripe account at all: the tile still says the money is kept until there is one (unchanged).
    profileRow = { subscription_tier: "free", subscription_expires_at: null, stripe_account_id: null, stripe_payouts_enabled: false };
    renderTab();
    expect(await screen.findByText("From Oak chair. Kept for you until you add your bank.")).toBeTruthy();
  });
});
