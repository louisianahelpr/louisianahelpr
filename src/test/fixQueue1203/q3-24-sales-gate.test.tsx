/**
 * Fix queue 12-03, packet Q3-24, review round (FTU-1345 / FTU-0668 / V-314, and V-310's Spanish).
 *
 * The brand-new card ("Money you earn on Louisiana Helpr shows here.") is decided from the member's sales reads
 * (Declutter sale payouts and the paid sales not handed over yet). Before this round neither arrival gate waited on
 * them, so a seller with no jobs and no Stripe account whose sales read landed after the gate saw the new-member card
 * ("Your earnings show up after your first job or sale.") and then watched it swap for the summary card: a layout
 * shift and a false sentence for someone who has sold. Pinned here: nothing in that slot draws until the sales reads
 * have answered, and a failed sales read is never "no sales".
 *
 * @mutate src/components/profile/EarningsTab.tsx | !ledgerPending && salesSettled,\n  ); | !ledgerPending,\n  );
 * @mutate src/components/profile/EarningsTab.tsx | streakState.settled && !ledgerPending && salesSettled); | streakState.settled && !ledgerPending);
 * @mutate src/components/profile/EarningsTab.tsx | {earnedFailed ? null : !salesSettled ? <EarningsSummaryBones /> : brandNew ? | {earnedFailed ? null : brandNew ?
 * @mutate src/components/profile/EarningsTab.tsx | tips.length === 0 && salesKnown && (salePayouts | tips.length === 0 && (salePayouts
 * @mutate src/components/profile/earningsTab/useEarningsData.ts | const salesSettled = !helperId \|\| (readSettled(sales) && readSettled(problems) && beforeHandover.settled); | const salesSettled = true;
 * @mutate src/components/profile/earningsTab/useSalesBeforeHandover.ts | return { settled: readSettled(cart) && readSettled(shares) && readSettled(owed), | return { settled: true,
 * @mutate src/components/profile/earningsTab/EarningsPageSkeleton.tsx |                     {wordInLang("mny.payNeedsHire", PAYOUT_SETUP_NEEDS_HIRE_COPY)} |                     {PAYOUT_SETUP_NEEDS_HIRE_COPY}
 * @mutate src/components/payouts/PayoutSetupPausedNotice.tsx | {wordInLang("mny.payNeedsHire", PAYOUT_SETUP_NEEDS_HIRE_COPY)} | {PAYOUT_SETUP_NEEDS_HIRE_COPY}
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useEffect, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { StripePayoutData } from "@/components/profile/earningsTab/types";

const g = vi.hoisted(() => ({
  block: "needs_hire" as "paused" | "needs_hire" | null,
  cart: null as null | { resolve: (v: unknown[]) => void; reject: (e: Error) => void },
  sales: null as null | { resolve: (v: unknown[]) => void },
}));

let profileRow: Record<string, unknown>;
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "helper-1" }, profile: profileRow, loading: false }),
}));
vi.mock("@/components/money/FeesOwedLine", () => ({ FeesOwedLine: () => null }));
vi.mock("@/components/money/PayoutFailedCard", () => ({ PayoutFailedCard: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/pages/home/homeDashboard/homeMoney", () => ({ useHomeMoney: () => ({ coming: null, held: null, pending: false }) }));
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
vi.mock("@/components/profile/earningsTab/OpenOnSpent", () => ({ OpenOnSpent: () => null }));
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({
  usePayoutSetupHireStatus: () => ({ allowed: false, settled: true }),
  usePayoutSetupHireAllowed: () => false,
}));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({
  usePayoutSetupPaused: () => g.block !== null,
  usePayoutSetupBlock: () => g.block,
}));
vi.mock("@/components/PaymentTab", () => ({
  PaymentTab: ({ onSettled }: { onSettled?: () => void }) => {
    useEffect(() => { onSettled?.(); }, [onSettled]);
    return <p>bank account section</p>;
  },
}));
vi.mock("@/lib/i18n/saveLanguage", () => ({ saveLanguage: async () => {} }));
vi.mock("@/hooks/usePayoutChecking", () => ({ usePayoutChecking: () => false }));
vi.mock("@/components/payouts/usePayoutAccountState", () => ({ usePayoutAccountState: () => null }));

let earningsData: Record<string, unknown>;
let realEarningsData = false;
vi.mock("@/components/profile/earningsTab/useEarningsData", async (orig) => {
  const actual = await orig<typeof import("@/components/profile/earningsTab/useEarningsData")>();
  return { ...actual, useEarningsData: (id: string) => (realEarningsData ? actual.useEarningsData(id) : earningsData) };
});

// The real hooks' reads, held until each test answers them.
vi.mock("@/lib/declutter/myReads", () => ({
  fetchMyCart: () => new Promise((resolve, reject) => { g.cart = { resolve, reject }; }),
}));
vi.mock("@/lib/declutter/salePayouts", async (orig) => {
  const actual = await orig<typeof import("@/lib/declutter/salePayouts")>();
  return { ...actual, fetchMyEarnedSalePayouts: () => new Promise((resolve) => { g.sales = { resolve }; }) };
});
vi.mock("@/lib/declutter/managerMode", async (orig) => {
  const actual = await orig<typeof import("@/lib/declutter/managerMode")>();
  return { ...actual, useOrderManagerShares: () => ({ data: undefined, isPending: true, fetchStatus: "idle" }) };
});
vi.mock("@/components/money/payoutProblems", async (orig) => {
  const actual = await orig<typeof import("@/components/money/payoutProblems")>();
  return { ...actual, useFeesOwed: () => ({ data: [], isPending: false, fetchStatus: "idle" }) };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: vi.fn(() => new Promise(() => {})) },
    from: () => ({ select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }) }) }),
  },
}));

import { EarningsTab } from "@/components/profile/EarningsTab";
import { useEarningsData } from "@/components/profile/earningsTab/useEarningsData";
import { readSettled } from "@/components/profile/earningsTab/useSalesBeforeHandover";
import { PayoutSetupPausedNotice } from "@/components/payouts/PayoutSetupPausedNotice";
import { EarningsPayoutSetupSkeleton } from "@/components/profile/earningsTab/EarningsPageSkeleton";
import { PAYOUT_SETUP_NEEDS_HIRE_COPY } from "@/lib/payoutSetupPaused";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

const notConnected: StripePayoutData = { connected: false, payouts_enabled: false, available: [], pending: [], payouts: [] };
const SOLD = { order_id: "o1", items_cents: 4000, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: 4000, status: "succeeded", executed_at: new Date().toISOString(), attempts: 0, title: "Oak chair", items: ["Oak chair"] };

function tab() {
  // FTU-1339 (train audit-highs-1215): EarningsTab's 1099-K banner reads the whole year with useQuery, so it needs a client.
  return (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/profile?tab=earnings"]}>
        <EarningsTab earningsJobs={[]} tips={[]} loading={false} onBack={() => {}} helperId="helper-1" helperName="Test Helpr" />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const newCard = () => document.querySelector("[data-money-new-member]");
const summary = () => screen.queryAllByText(/total earned/i)[0] ?? null;
// Every paint of the new-member card, so a draw-then-swap is caught even when it is gone by the next assertion.
let newCardEverDrew = false;
let observer: MutationObserver | null = null;

beforeEach(() => {
  profileRow = { subscription_tier: "free", subscription_expires_at: null, stripe_account_id: null };
  realEarningsData = false;
  g.block = "needs_hire";
  g.cart = null;
  g.sales = null;
  newCardEverDrew = false;
  observer = new MutationObserver(() => { if (newCard()) newCardEverDrew = true; });
  observer.observe(document.body, { childList: true, subtree: true });
  earningsData = {
    stripeData: notConnected, stripeLoading: false, stripeError: false, ledgerError: false, ledgerPending: false,
    payoutLedger: [], refreshing: false, handleRefresh: () => {}, salePayouts: undefined, salesError: false, refetchSales: () => {},
    salesBeforeHandover: null, salesSettled: false, salesKnown: false,
  };
});
afterEach(() => {
  observer?.disconnect();
  __resetLangForTests();
});

describe("Q3-24 review: the new-member card waits on the sales reads (FTU-1345 FTU-0668 V-314)", () => {
  it("a seller with no jobs and no Stripe account: nothing in the slot until the sales read lands, then the summary, never the new-member card", async () => {
    const { rerender } = render(tab());
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    expect(newCard()).toBeNull();
    expect(summary()).toBeNull();
    // The no-account body is still ONE hold (noAccountBodyReady waits on the sales reads), not a half-drawn page.
    expect(screen.queryByTestId("earnings-no-account-hold")).not.toBeNull();
    // The sale lands inside the cap.
    earningsData = { ...earningsData, salePayouts: [SOLD], salesSettled: true, salesKnown: true };
    await act(async () => { rerender(tab()); });
    await screen.findAllByText(/total earned/i);
    expect(newCard()).toBeNull();
    expect(newCardEverDrew).toBe(false);
  });

  it("a member with a payout account: the Earned half stays one skeleton (pageReady) until the sales reads answer", async () => {
    profileRow = { ...profileRow, stripe_account_id: "acct_1" };
    earningsData = { ...earningsData, stripeData: { ...notConnected, connected: true, payouts_enabled: true } };
    const { rerender } = render(tab());
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    expect(screen.queryByTestId("earnings-page-skeleton")).not.toBeNull();
    expect(summary()).toBeNull();
    earningsData = { ...earningsData, salePayouts: [SOLD], salesSettled: true, salesKnown: true };
    await act(async () => { rerender(tab()); });
    expect(screen.queryByTestId("earnings-page-skeleton")).toBeNull();
    expect(summary()).not.toBeNull();
  });

  it("past the gate's cap with the sales read still out, the card's bones hold the slot (no new-member card, no summary)", async () => {
    const { rerender } = render(tab());
    await screen.findByRole("tablist", { name: "Money sections" }, { timeout: 3000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(newCard()).toBeNull();
    expect(summary()).toBeNull();
    earningsData = { ...earningsData, salePayouts: [SOLD], salesSettled: true, salesKnown: true };
    await act(async () => { rerender(tab()); });
    expect(summary()).not.toBeNull();
    expect(newCardEverDrew).toBe(false);
  });

  it("no sales at all once both reads answer: the new-member card, in the same paint as the half", async () => {
    const { rerender } = render(tab());
    expect(newCard()).toBeNull();
    earningsData = { ...earningsData, salePayouts: [], salesSettled: true, salesKnown: true };
    await act(async () => { rerender(tab()); });
    expect(newCard()).not.toBeNull();
    expect(summary()).toBeNull();
    // Never claims nothing was spent (a member who has paid for a job may have no earnings yet); V-308 (audit 12-3) points
    // at Spent for that money instead.
    expect(newCard()!.textContent).toContain("Money you earn on Louisiana Helpr shows here.");
    expect(newCard()!.textContent).not.toMatch(/(?:no|nothing|haven.t|not) (?:yet )?(?:spent|spend)|\$0(?:\.00)? spent/i);
    expect(newCard()!.textContent).toContain("what you spend shows under Spent.");
  });

  it("a failed sales read is not 'no sales': the summary card (with the sales retry), never the new-member card", async () => {
    earningsData = { ...earningsData, salePayouts: undefined, salesError: true, salesSettled: true, salesKnown: false };
    render(tab());
    await screen.findAllByText(/total earned/i);
    expect(newCard()).toBeNull();
    expect(newCardEverDrew).toBe(false);
  });
});

describe("useEarningsData's salesSettled follows the real reads", () => {
  it("is false while the sale payouts or the cart are out, true once both answered; salesKnown false on a failed cart read", async () => {
    realEarningsData = true;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useEarningsData("helper-1"), { wrapper });
    await waitFor(() => expect(g.sales && g.cart).toBeTruthy());
    expect(result.current.salesSettled).toBe(false);
    await act(async () => { g.sales!.resolve([]); });
    expect(result.current.salesSettled).toBe(false);
    await act(async () => { g.cart!.reject(new Error("cart down")); });
    await waitFor(() => expect(result.current.salesSettled).toBe(true));
    expect(result.current.salesKnown).toBe(false);
    qc.clear();
  });

  it("readSettled: answered or never running is settled; in flight is not", () => {
    expect(readSettled({ isPending: false, fetchStatus: "idle" })).toBe(true);
    expect(readSettled({ isPending: true, fetchStatus: "idle" })).toBe(true);
    expect(readSettled({ isPending: true, fetchStatus: "fetching" })).toBe(false);
    expect(readSettled({ isPending: true, fetchStatus: "paused" })).toBe(false);
  });
});

describe("V-310: the not-hired-yet payout note is in Spanish too", () => {
  it("the notice and the payout-setup skeleton draw mny.payNeedsHire; the English stays the edge message", async () => {
    expect(enMoneyPages["mny.payNeedsHire"]).toBe(PAYOUT_SETUP_NEEDS_HIRE_COPY);
    expect(esMoneyPages["mny.payNeedsHire"]).toBe("Cuando lo contraten para un trabajo o venda algo, le vamos a pedir su cuenta de banco para que le paguen. Stripe, nuestra empresa de pagos, maneja los pagos.");
    const en = render(<PayoutSetupPausedNotice />);
    expect(en.container.textContent).toBe(PAYOUT_SETUP_NEEDS_HIRE_COPY);
    en.unmount();
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    const es = render(<><PayoutSetupPausedNotice /><EarningsPayoutSetupSkeleton /></>);
    expect(es.container.textContent).toContain(esMoneyPages["mny.payNeedsHire"]);
    expect(es.container.textContent!.split(esMoneyPages["mny.payNeedsHire"]).length - 1).toBe(2);
    expect(es.container.textContent).not.toContain(PAYOUT_SETUP_NEEDS_HIRE_COPY);
  });
});
