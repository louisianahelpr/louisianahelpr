/**
 * Fix queue 12-03, Q4-26: the Money tab (EarningsTab) itself.
 *  - FTU-1347 / FTU-0671: links to the payout account (?tab=payment, ?focus=bank, #payout-account) scroll to it, on
 *    arrival and on a later navigation inside the tab, instead of leaving the member at the top of Money.
 *  - FTU-0671: an open bank payout failure shows its card on Money too, above the tiles.
 *  - FTU-1371: with no ?view, a member who only spends opens on Spent.
 *
 * @mutate src/components/profile/earningsTab/useMoneyOpenView.ts |     bankScrolledFor.current = location.key; |     return;
 * @mutate src/components/profile/EarningsTab.tsx |       <PayoutFailedCard onOpenChange={setOpenFailure} /> |       {null}
 * @mutate src/components/profile/earningsTab/OpenOnSpent.tsx |     onDecide(!earnedAny && spentRows( |     onDecide(false && spentRows(
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { useEffect, type ReactNode } from "react";
import type { Job, StripePayoutData } from "@/components/profile/earningsTab/types";
import type { HomeMoney } from "@/pages/home/homeDashboard/homeMoney";

// FTU-1367: the balances row has its own reads (src/test/moneyBalancesFtu1367.test.tsx); not this file's subject.
vi.mock("@/components/profile/earningsTab/MoneyBalances", () => ({ MoneyBalances: () => null }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "helper-1" }, profile: { subscription_tier: "free", subscription_expires_at: null, stripe_account_id: "acct_1" }, loading: false }),
}));
vi.mock("@/components/money/FeesOwedLine", () => ({ FeesOwedLine: () => null }));
let failures: { id: string; amount_cents: number; failure_code: string | null; failed_at: string }[] = [];
vi.mock("@/components/money/payoutProblems", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/money/payoutProblems")>()),
  useOpenPayoutFailures: () => ({ data: failures }),
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
// Q4-31 (DEC-287): EarningsTab asks whether Stripe is checking a sale payout's bank; this test renders without a QueryClient.
vi.mock("@/hooks/usePayoutChecking", () => ({ usePayoutChecking: () => false }));
// Q1-21 (FTU-1338 / JOB-324): the wallet line reads the payout card's state; null keeps its old words, as while loading.
vi.mock("@/components/payouts/usePayoutAccountState", () => ({ usePayoutAccountState: () => null }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
let money: HomeMoney = { coming: null, held: null, pending: false, failed: false };
vi.mock("@/pages/home/homeDashboard/homeMoney", () => ({ useHomeMoney: () => money }));
const noSpend = { jobs: [], refunds: [], gifts: [], tips: [], blockFees: [] };
let spendData: Record<string, unknown[]> = noSpend;
vi.mock("@/components/profile/earningsTab/usePosterSpendData", () => ({ usePosterSpendData: () => ({ data: spendData, isError: false }) }));
vi.mock("@/hooks/useHelperMilestones", () => ({ useHelperMilestones: () => {} }));
vi.mock("@/components/profile/HelperStreakBadge", () => ({
  HelperStreakBadge: () => null,
  useHelperStreak: () => ({ settled: true, streak: 0 }),
  streakShows: () => false,
}));
vi.mock("@/components/EarningsExport", () => ({ EarningsExport: () => null }));
vi.mock("@/components/wallet/PayoutCelebration", () => ({ PayoutCelebration: () => null }));
vi.mock("@/components/profile/EarningsBreakdownCharts", () => ({ EarningsBreakdownCharts: () => null }));
vi.mock("@/components/PaymentTab", () => ({
  PaymentTab: ({ onSettled }: { onSettled?: () => void }) => {
    useEffect(() => { onSettled?.(); }, [onSettled]);
    return <p>bank account section</p>;
  },
}));
vi.mock("@/components/profile/earningsTab/SpentSection", () => ({ SpentSection: () => <p>spent section</p> }));
vi.mock("@/components/profile/earningsTab/MoneyRecordRows", () => ({ MoneyRecordRows: () => null }));

const stripeData: StripePayoutData = { connected: true, payouts_enabled: true, available: [], pending: [], payouts: [] };
let earningsData: Record<string, unknown>;
// Q3-24 review: both sales reads answered (EarningsTab holds its gates on them).
vi.mock("@/components/profile/earningsTab/useEarningsData", () => ({ useEarningsData: () => ({ salesSettled: true, salesKnown: true, ...earningsData }) }));

import { EarningsTab } from "@/components/profile/EarningsTab";

const doneJob = {
  id: "job-a", title: "Fence repair", location: "Baton Rouge", status: "completed", payment_status: "released", budget: 100,
  platform_fee_amount: 10, helper_fee_percent: 10, is_group_job: false, helpers_needed: 1, urgent_fee: 0, payout_scheduled_at: null,
  date_needed: new Date().toISOString(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  helper_completed_at: new Date().toISOString(), poster_completed_at: new Date().toISOString(),
} as unknown as Job;

function GoTo({ to }: { to: string }) {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(to)}>go</button>;
}

function renderTab(url: string, earningsJobs: Job[] = [doneJob], extra: ReactNode = null) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        {extra}
        <EarningsTab earningsJobs={earningsJobs} tips={[]} loading={false} onBack={() => {}} helperId="helper-1" helperName="Test Helpr" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const scrolled: string[] = [];
beforeEach(() => {
  scrolled.length = 0;
  failures = [];
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.id); } as typeof Element.prototype.scrollIntoView;
  money = { coming: null, held: null, pending: false, failed: false };
  spendData = noSpend;
  earningsData = {
    stripeData, stripeLoading: false, stripeError: false, ledgerError: false, ledgerPending: false,
    payoutLedger: [], refreshing: false, handleRefresh: () => {}, salePayouts: [], salesError: false, refetchSales: () => {},
  };
});

const settle = async () => { await screen.findByText("bank account section", undefined, { timeout: 3000 }); await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };

describe("Q4-26 Money tab", () => {
  it("FTU-1347: ?tab=payment (Payout settings, Check your bank details, Set up payouts) scrolls to the payout account", async () => {
    renderTab("/profile?tab=payment");
    await settle();
    expect(scrolled).toContain("earnings-bank-account");
  });

  it("FTU-0671: ?focus=bank (Update payout method) scrolls to the payout account", async () => {
    renderTab("/profile?tab=earnings&focus=bank");
    await settle();
    expect(scrolled).toContain("earnings-bank-account");
  });

  it("FTU-0671: an open payout failure shows its card on Money, above the tiles", async () => {
    failures = [{ id: "f1", amount_cents: 8480, failure_code: "account_closed", failed_at: new Date().toISOString() }];
    const { container } = renderTab("/profile?tab=earnings");
    await settle();
    const card = container.querySelector("[data-payout-failed-card]");
    const tiles = container.querySelector('[data-home-money="money"]');
    expect(card).not.toBeNull();
    expect(tiles).not.toBeNull();
    expect(card!.compareDocumentPosition(tiles!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card!.textContent).toContain("$84.80");
  });

  it("FTU-0671: with no open payout failure Money shows no failure card", async () => {
    const { container } = renderTab("/profile?tab=earnings");
    await settle();
    expect(container.querySelector("[data-payout-failed-card]")).toBeNull();
  });

  it("FTU-1347: a link to the payout account from inside Money (already on the tab) still scrolls there", async () => {
    renderTab("/profile?tab=earnings", [doneJob], <GoTo to="/profile?tab=payment" />);
    await settle();
    expect(scrolled).toEqual([]); // a plain open stays at the top
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "go" })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(scrolled).toContain("earnings-bank-account");
  });

  it("FTU-1371: a member who only spends opens on Spent", async () => {
    spendData = { ...noSpend, tips: [{ id: "t1", job_id: "j1", amount: 5, payment_status: "paid", stripe_payment_intent_id: "pi_1", created_at: new Date().toISOString() }] };
    renderTab("/profile?tab=earnings", []);
    expect(await screen.findByText("spent section")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Spent" }).getAttribute("aria-selected")).toBe("true");
  });

  it("FTU-1371: a member who earned (or asked for Earned by tapping) stays on Earned", async () => {
    spendData = { ...noSpend, tips: [{ id: "t1", job_id: "j1", amount: 5, payment_status: "paid", stripe_payment_intent_id: "pi_1", created_at: new Date().toISOString() }] };
    renderTab("/profile?tab=earnings", [doneJob]);
    await settle();
    expect(screen.getByRole("tab", { name: "Earned" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText("spent section")).toBeNull();
  });
});
