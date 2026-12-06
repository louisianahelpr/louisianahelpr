/**
 * Fix queue 1203, packet Q1-21, JOB-327 (same problem: FTU-1338): a started-but-unfinished payout setup put the only
 * "finish" button at the floor of the Earned half (under Receipts and More insights) while the Wallet at the top said
 * "finish setup". The connect card now stays at the top until Stripe turns payouts on; the floor block is for an
 * account whose payouts are on.
 *
 * @mutate src/components/profile/EarningsTab.tsx | const showConnect = stripeAnswered && (!stripeData?.connected \|\| !stripeData.payouts_enabled); | const showConnect = stripeAnswered && !stripeData?.connected;
 * @mutate src/components/profile/EarningsTab.tsx | {((stripeAnswered && stripeData?.connected && stripeData.payouts_enabled) \|\| stripeBones) && ( | {((stripeAnswered && stripeData?.connected) \|\| stripeBones) && (
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useEffect } from "react";
import type { StripePayoutData } from "@/components/profile/earningsTab/types";

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "helper-1" }, profile: { subscription_tier: "free", subscription_expires_at: null, stripe_account_id: "acct_1121" }, loading: false }),
}));
vi.mock("@/components/money/FeesOwedLine", () => ({ FeesOwedLine: () => null }));
vi.mock("@/components/money/PayoutFailedCard", () => ({ PayoutFailedCard: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/pages/home/homeDashboard/homeMoney", () => ({ useHomeMoney: () => ({ coming: null, held: null }) }));
vi.mock("@/hooks/useHelperMilestones", () => ({ useHelperMilestones: () => {} }));
vi.mock("@/components/profile/HelperStreakBadge", () => ({
  HelperStreakBadge: () => null,
  useHelperStreak: () => ({ settled: true, streak: 0 }),
  streakShows: () => false,
}));
vi.mock("@/components/EarningsExport", () => ({ EarningsExport: () => null }));
vi.mock("@/components/InstantPayoutDialog", () => ({ default: () => null }));
vi.mock("@/components/ProUpgradeSheet", () => ({ default: () => null }));
vi.mock("@/components/wallet/PayoutCelebration", () => ({ PayoutCelebration: () => null }));
vi.mock("@/components/profile/EarningsBreakdownCharts", () => ({ EarningsBreakdownCharts: () => null }));
vi.mock("@/components/profile/earningsTab/SpentSection", () => ({ SpentSection: () => null }));
vi.mock("@/components/profile/earningsTab/MoneyRecordRows", () => ({ MoneyRecordRows: () => <p data-testid="money-record-rows">Receipts</p> }));
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({
  usePayoutSetupHireStatus: () => ({ allowed: true, settled: true }),
  usePayoutSetupHireAllowed: () => true,
}));
vi.mock("@/components/PaymentTab", () => ({
  PaymentTab: ({ onSettled }: { onSettled?: () => void }) => {
    useEffect(() => { onSettled?.(); });
    return <p data-testid="payout-card">Complete Stripe verification</p>;
  },
}));
let stripeData: StripePayoutData;
vi.mock("@/components/profile/earningsTab/useEarningsData", () => ({
  useEarningsData: () => ({
    stripeData, stripeLoading: false, stripeError: false, ledgerError: false, ledgerPending: false,
    payoutLedger: [], refreshing: false, handleRefresh: () => {}, salePayouts: [], salesError: null, refetchSales: () => {},
  }),
}));
vi.mock("@/hooks/usePayoutChecking", () => ({ usePayoutChecking: () => false }));

import { EarningsTab } from "@/components/profile/EarningsTab";

const base = { connected: true, available: [], pending: [], payouts: [] };
async function renderTab() {
  render(
    <MemoryRouter initialEntries={["/profile?tab=earnings"]}>
      <EarningsTab earningsJobs={[]} tips={[]} loading={false} onBack={() => {}} helperId="helper-1" helperName="Test Helpr" />
    </MemoryRouter>,
  );
  await act(async () => {});
}
const before = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe("JOB-327 / FTU-1338: an unfinished payout setup keeps its button at the top of Money", () => {
  beforeEach(() => { stripeData = { ...base, payouts_enabled: false }; });

  it("JOB-327: a Stripe account with payouts off shows the payout card at the top, above Receipts, and not at the floor", async () => {
    await renderTab();
    const top = document.getElementById("earnings-bank-connect");
    expect(top, "the top slot is there").not.toBeNull();
    expect(top!.hidden).toBe(false);
    expect(top!.querySelector("[data-testid='payout-card']")).not.toBeNull();
    expect(document.getElementById("earnings-bank-account"), "no second payout card at the floor").toBeNull();
    expect(document.querySelectorAll("[data-testid='payout-card']")).toHaveLength(1);
    const receipts = document.querySelector("[data-testid='money-record-rows']");
    expect(receipts).not.toBeNull();
    expect(before(top!, receipts!)).toBe(true);
  });

  it("JOB-327: once Stripe turns payouts on, the payout account sits at the floor and the top slot is gone", async () => {
    stripeData = { ...base, payouts_enabled: true };
    await renderTab();
    expect(document.getElementById("earnings-bank-connect")).toBeNull();
    const floor = document.getElementById("earnings-bank-account");
    expect(floor).not.toBeNull();
    expect(floor!.querySelector("[data-testid='payout-card']")).not.toBeNull();
  });
});
