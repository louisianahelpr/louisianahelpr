/**
 * Fix queue 12-03, Q4-26 (money: payouts, wallet, insights, wish list). One test per finding, named with its id.
 * The Money tab's own behaviour (scroll to the payout account, open on Spent) is in q4-26-money.test.tsx.
 *
 * @mutate src/content/giftWishList.ts | nameHelp: "Give it a name people will recognize, like “Sarah's Christmas wish list.”", | nameHelp: "Give it a name, like “Mom's Christmas List.”",
 * @mutate src/components/payouts/PayoutSetupJobNotice.tsx |               variant="outline" |               variant="default"
 * @mutate src/components/profile/earningsTab/WalletCard.tsx |           {onFinishSetup && ( |           {false && (
 * @mutate src/components/money/PayoutFailedCard.tsx |         to="/profile?tab=earnings&focus=bank" |         to="/profile?tab=earnings"
 * @mutate src/components/profile/MonthlyGoalCard.tsx |   if (thisMonthDollars !== undefined) monthlyMap[thisMonthKey] = thisMonthDollars; |
 * @mutate src/components/profile/EarningsForecastCard.tsx |   const earnedSoFar = earnedSoFarDollars ?? jobsEarned; |   const earnedSoFar = jobsEarned;
 * @mutate src/components/profile/EarningsForecastCard.tsx |     : earnedSoFarDollars + Math.max(0, jobsProjected - jobsEarned); |     : jobsProjected;
 * @mutate src/components/profile/EarningsBreakdownCharts.tsx |     if (salesTotal > 0) totals.set(SALES_BUCKET, (totals.get(SALES_BUCKET) ?? 0) + salesTotal); |
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

let profile: Record<string, unknown> | null = { stripe_account_id: null, stripe_payouts_enabled: false };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile, isLoading: false }) }));
vi.mock("@/lib/payoutAfterHireSwitch", () => ({ usePayoutAfterHireOn: () => true, payoutAfterHireOn: () => true }));
vi.mock("@/hooks/usePayoutChecking", async (orig) => ({ ...(await orig<object>()), usePayoutChecking: () => false }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/hooks/useStartPayoutSetup", () => ({ useStartPayoutSetup: () => ({ start: async () => {}, loading: false }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
let failures: { id: string; amount_cents: number; failure_code: string | null; failed_at: string }[] = [];
vi.mock("@/components/money/payoutProblems", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/money/payoutProblems")>()),
  useOpenPayoutFailures: () => ({ data: failures }),
}));
const forecastRows: { data: unknown[]; error: null } = { data: [], error: null };
vi.mock("@/integrations/supabase/client", () => {
  const builder: Record<string, unknown> = {};
  const chain = () => builder;
  builder.select = chain;
  builder.eq = chain;
  builder.in = chain;
  builder.gte = chain;
  builder.lte = () => Promise.resolve(forecastRows);
  return { supabase: { from: () => builder } };
});

import { WISH } from "@/content/giftWishList";
import { PayoutSetupJobNotice } from "@/components/payouts/PayoutSetupJobNotice";
import { WalletCard } from "@/components/profile/earningsTab/WalletCard";
import { PayoutFailedCard } from "@/components/money/PayoutFailedCard";
import { MonthlyGoalCard } from "@/components/profile/MonthlyGoalCard";
import { EarningsForecastCard } from "@/components/profile/EarningsForecastCard";
import { EarningsBreakdownCharts } from "@/components/profile/EarningsBreakdownCharts";
import type { SalePayout } from "@/lib/declutter/salePayouts";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import type { StripePayoutData } from "@/components/profile/earningsTab/types";

function withQuery(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  profile = { stripe_account_id: null, stripe_payouts_enabled: false };
  failures = [];
  forecastRows.data = [];
  window.localStorage.clear();
});

describe("Q4-26", () => {
  it("FTU-1028: the wish list name example is the member's own wish list, not a list for someone else", () => {
    expect(WISH.nameHelp).toBe("Give it a name people will recognize, like “Sarah's Christmas wish list.”");
    expect(WISH.nameHelp).not.toMatch(/Mom's/);
  });

  it("FTU-0534: Set up payouts on the job card is an outlined button, never a second glossy primary", () => {
    const { container } = render(<PayoutSetupJobNotice amountLabel="$40" />);
    const button = screen.getByRole("button", { name: /Set up payouts/ });
    expect(button.className).not.toMatch(/btn-grad-primary/);
    expect(button.className).toMatch(/border/);
    expect(container.querySelectorAll(".btn-grad-primary")).toHaveLength(0);
  });

  it("FTU-0672: the Wallet's not-enabled line says the payout card's words and has a Finish payout setup button", () => {
    const stripeData: StripePayoutData = { connected: true, payouts_enabled: false, available: [], pending: [], payouts: [] };
    const onFinishSetup = vi.fn();
    render(
      <WalletCard
        stripeData={stripeData}
        refreshing={false}
        availableTotal={0}
        pendingTotal={0}
        onRefresh={() => {}}
        onFinishSetup={onFinishSetup}
      />,
    );
    expect(screen.getByText(/One more step before payouts can run\./)).toBeTruthy();
    expect(screen.queryByText(/receiving funds/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Finish payout setup/ }));
    expect(onFinishSetup).toHaveBeenCalledTimes(1);
  });

  it("FTU-0671: Update payout method opens Money at the payout account (focus=bank)", () => {
    failures = [{ id: "f1", amount_cents: 4000, failure_code: "account_closed", failed_at: new Date().toISOString() }];
    render(withQuery(<PayoutFailedCard />));
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("/profile?tab=earnings&focus=bank");
  });

  it("FTU-1358: the monthly goal shows the Earned card's own month figure, in cents", () => {
    window.localStorage.setItem("helpr:earnings_goal", "500");
    // The job list alone would say $45 (a different bucket); the card is handed the summary's $45.60.
    render(<MonthlyGoalCard completedJobs={[{ created_at: new Date().toISOString(), netPayout: 45 }]} thisMonthDollars={45.6} />);
    expect(screen.getByText("$45.60")).toBeTruthy();
    expect(screen.getByText(/of \$500 goal/)).toBeTruthy();
  });

  it("FTU-1358: the week's Earned so far is the Earned card's own week figure, in cents", async () => {
    const row = { budget: 100, helpers_needed: null, is_group_job: false, helper_fee_percent: 10, urgent_fee: null, platform_fee_amount: null, helper_fee_flat_cents: null };
    forecastRows.data = [
      { ...row, status: "completed", payment_status: "released" },
      { ...row, status: "in_progress", payment_status: "escrow" },
    ];
    render(withQuery(<EarningsForecastCard helperId="u1" enabled feeFallbackPercent={10} earnedSoFarDollars={45.6} />));
    expect(await screen.findByText(/Earned so far · \$45\.60/)).toBeTruthy();
  });

  it("FTU-1358: with Declutter sales the projection is built on Earned so far and never reads below it", async () => {
    // One job lined up that takes home $40 ($50 at 20%), nothing completed.
    const row = { budget: 50, helpers_needed: null, is_group_job: false, helper_fee_percent: 20, urgent_fee: null, platform_fee_amount: null, helper_fee_flat_cents: null };
    forecastRows.data = [{ ...row, status: "accepted", payment_status: "escrow" }];
    // The summary says $50 earned this week (Declutter sales). Old card: "Projected $40" over "Earned so far · $50.00 · 100%".
    render(withQuery(<EarningsForecastCard helperId="u1" enabled feeFallbackPercent={20} earnedSoFarDollars={50} />));
    expect(await screen.findByText(/Earned so far · \$50\.00/)).toBeTruthy();
    // $50 earned + $40 still lined up = $90.
    expect(screen.getByLabelText("Projected $90.00 by Sunday")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(String(Math.round((50 / 90) * 100)));
  });

  it("FTU-1358: sales alone, nothing lined up, still show the card (no null on a $0 jobs projection)", async () => {
    forecastRows.data = [];
    render(withQuery(<EarningsForecastCard helperId="u1" enabled feeFallbackPercent={10} earnedSoFarDollars={25} />));
    expect(await screen.findByLabelText("Projected $25.00 by Sunday")).toBeTruthy();
  });

  it("FTU-0673: a seller's paid Declutter sales show in More insights and count toward the totals", () => {
    const paid = { order_id: "o1", title: "Oak rocking chair", status: "succeeded", amount_cents: 4000, executed_at: new Date().toISOString(), settled_by_hand_cents: null } as unknown as SalePayout;
    const waiting = { order_id: "o2", title: "Lamp", status: "pending", amount_cents: 1500, executed_at: null, settled_by_hand_cents: null } as unknown as SalePayout;
    render(<EarningsBreakdownCharts earningsJobs={[]} feeFallbackPercent={10} firstPayoutFee={0} ledger={[]} salePayouts={[paid, waiting]} />);
    expect(screen.queryByText(/Nothing to chart yet/)).toBeNull();
    const list = screen.getByRole("list", { name: "Take-home by job category" });
    expect(list.textContent).toContain("Declutter sales");
    // Only the sent payout counts ($40), never the one not sent yet.
    expect(list.textContent).toMatch(/Declutter sales\$40(\.00)?$/);
    expect(list.textContent).not.toContain("$55");
  });

  it("FTU-0673: a Spanish reader sees the sales bucket in Spanish", async () => {
    const paid = { order_id: "o1", title: "Oak rocking chair", status: "succeeded", amount_cents: 4000, executed_at: new Date().toISOString(), settled_by_hand_cents: null } as unknown as SalePayout;
    setLang("es");
    await ensureLangLoaded();
    try {
      render(<EarningsBreakdownCharts earningsJobs={[]} feeFallbackPercent={10} firstPayoutFee={0} ledger={[]} salePayouts={[paid]} />);
      const list = screen.getByRole("list", { name: "Lo que le queda por categoría de trabajo" });
      expect(list.textContent).toContain("Lo vendido en Declutter");
      expect(list.textContent).not.toContain("Declutter sales");
    } finally {
      __resetLangForTests();
    }
  });
});
