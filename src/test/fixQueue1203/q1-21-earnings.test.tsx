/**
 * Fix queue 1203, packet Q1-21, JOB-327 (same problem: FTU-1338): a started-but-unfinished payout setup put the only
 * "finish" button at the floor of the Earned half (under Receipts and More insights) while the Wallet at the top said
 * "finish setup". The connect card now stays at the top until Stripe turns payouts on; the floor block is for an
 * account whose payouts are on.
 *
 * @mutate src/components/profile/EarningsTab.tsx | const showConnect = stripeAnswered && (!stripeData?.connected \|\| !stripeData.payouts_enabled); | const showConnect = stripeAnswered && !stripeData?.connected;
 * @mutate src/components/profile/EarningsTab.tsx | {((stripeAnswered && stripeData?.connected && stripeData.payouts_enabled) \|\| (stripeBones && payoutsOnHint)) && ( | {((stripeAnswered && stripeData?.connected) \|\| (stripeBones && payoutsOnHint)) && (
 *
 * Review of the first pass (JOB-327 / FTU-1338): for that member the top slot stayed hidden with no bones until
 * PaymentTab settled, so the wallet, the switch and the records painted first and the payout card then pushed them all
 * down. Account holders now get bones in the top slot (also while Stripe answers, when the profile's last answer says
 * payouts are off), and the floor holds bones only when that last answer says payouts are on.
 * @mutate src/components/profile/EarningsTab.tsx | {hasStripeAccount && topSlot && !connectSettled && <EarningsPayoutAccountBones />} | {false && <EarningsPayoutAccountBones />}
 * @mutate src/components/profile/EarningsTab.tsx | const topSlot = showConnect \|\| (stripeBones && !payoutsOnHint); | const topSlot = showConnect;
 * @mutate src/components/profile/EarningsTab.tsx | \|\| (stripeBones && payoutsOnHint)) && ( | \|\| stripeBones) && (
 *
 * FTU-1338 / JOB-324 review: the wallet's red "One more step before payouts can run. Finish payout setup" sat right under
 * "Checking your bank" or "Stripe is reviewing your account". It now follows the payout card's state.
 * @mutate src/components/profile/earningsTab/WalletCard.tsx | {!stripeData.payouts_enabled && accountState?.checking ? ( | {false ? (
 * @mutate src/components/profile/earningsTab/WalletCard.tsx | {t(accountState?.closedByStripe ? "mny.w.closedStep" : "mny.w.notEnabledStep")} | {t("mny.w.notEnabledStep")}
 * @mutate src/components/profile/EarningsTab.tsx |           accountState={walletAcct} | 
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useEffect } from "react";
import type { StripePayoutData } from "@/components/profile/earningsTab/types";
import { payoutAccountState, type PayoutAccountState } from "@/components/payouts/payoutAccountState";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";

let profile: Record<string, unknown> = {};
// FTU-1367: the balances row has its own reads (src/test/moneyBalancesFtu1367.test.tsx); not this file's subject.
vi.mock("@/components/profile/earningsTab/MoneyBalances", () => ({ MoneyBalances: () => null }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "helper-1" }, profile, loading: false }),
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
vi.mock("@/components/wallet/PayoutCelebration", () => ({ PayoutCelebration: () => null }));
vi.mock("@/components/profile/EarningsBreakdownCharts", () => ({ EarningsBreakdownCharts: () => null }));
vi.mock("@/components/profile/earningsTab/SpentSection", () => ({ SpentSection: () => null }));
vi.mock("@/components/profile/earningsTab/MoneyRecordRows", () => ({ MoneyRecordRows: () => <p data-testid="money-record-rows">Receipts</p> }));
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({
  usePayoutSetupHireStatus: () => ({ allowed: true, settled: true }),
  usePayoutSetupHireAllowed: () => true,
}));
let paymentSettles = true;
vi.mock("@/components/PaymentTab", () => ({
  PaymentTab: ({ onSettled }: { onSettled?: () => void }) => {
    useEffect(() => { if (paymentSettles) onSettled?.(); });
    return <p data-testid="payout-card">Complete Stripe verification</p>;
  },
}));
let stripeData: StripePayoutData | undefined;
let stripeLoading = false;
vi.mock("@/components/profile/earningsTab/useEarningsData", () => ({
  useEarningsData: () => ({
    stripeData, stripeLoading, stripeError: false, ledgerError: false, ledgerPending: false, salesSettled: true, salesKnown: true,
    payoutLedger: [], refreshing: false, handleRefresh: () => {}, salePayouts: [], salesError: null, refetchSales: () => {},
  }),
}));
vi.mock("@/hooks/usePayoutChecking", () => ({ usePayoutChecking: () => false }));
// The payout card's state, from the same cached stripe-connect status query PayoutSetupForm reads.
let acctState: PayoutAccountState | null = null;
const acctEnabled: boolean[] = [];
vi.mock("@/components/payouts/usePayoutAccountState", () => ({
  usePayoutAccountState: (enabled: boolean) => { acctEnabled.push(enabled); return enabled ? acctState : null; },
}));

import { EarningsTab } from "@/components/profile/EarningsTab";

const base = { connected: true, available: [], pending: [], payouts: [] };
async function renderTab() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/profile?tab=earnings"]}>
        <EarningsTab earningsJobs={[]} tips={[]} loading={false} onBack={() => {}} helperId="helper-1" helperName="Test Helpr" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await act(async () => {});
}
const before = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

const ACCOUNT = { subscription_tier: "free", subscription_expires_at: null, stripe_account_id: "acct_1121", stripe_payouts_enabled: false };
beforeEach(() => {
  profile = { ...ACCOUNT };
  stripeData = { ...base, payouts_enabled: false };
  stripeLoading = false;
  paymentSettles = true;
  acctState = null;
  acctEnabled.length = 0;
});

describe("JOB-327 / FTU-1338: an unfinished payout setup keeps its button at the top of Money", () => {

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

describe("JOB-327 / FTU-1338 review: the top slot is never an empty hidden div while the payout card loads", () => {
  const bones = () => document.querySelector("[data-testid='earnings-payout-account-bones']");
  const receipts = () => document.querySelector("[data-testid='money-record-rows']");

  it("JOB-327: account with payouts off, PaymentTab not settled yet: bones hold the top slot, above Receipts", async () => {
    paymentSettles = false;
    await renderTab();
    const top = document.getElementById("earnings-bank-connect");
    expect(top, "PaymentTab stays mounted so its reads run").not.toBeNull();
    expect(top!.hidden).toBe(true);
    expect(bones(), "bones fill the slot the card will take").not.toBeNull();
    expect(before(bones()!, receipts()!)).toBe(true);
    expect(document.getElementById("earnings-bank-account")).toBeNull();
  });

  it("JOB-327: once PaymentTab settles, the card replaces the bones in one swap", async () => {
    await renderTab();
    expect(document.getElementById("earnings-bank-connect")!.hidden).toBe(false);
    expect(bones()).toBeNull();
  });

  it("JOB-327: while Stripe answers, an account whose last answer was payouts off gets bones at the top, none at the floor", async () => {
    stripeLoading = true;
    stripeData = undefined;
    paymentSettles = false;
    await renderTab();
    expect(bones()).not.toBeNull();
    expect(before(bones()!, receipts()!)).toBe(true);
    expect(document.getElementById("earnings-bank-account"), "no second payout block at the floor").toBeNull();
  });

  it("JOB-327: while Stripe answers, an account whose last answer was payouts on keeps its bones at the floor, none at the top", async () => {
    stripeLoading = true;
    stripeData = undefined;
    profile = { ...ACCOUNT, stripe_payouts_enabled: true };
    await renderTab();
    expect(bones()).toBeNull();
    expect(document.getElementById("earnings-bank-connect")).toBeNull();
    expect(document.getElementById("earnings-bank-account")).not.toBeNull();
  });

  it("a member with no Stripe account keeps the connect card's own bones (unchanged)", async () => {
    profile = { ...ACCOUNT, stripe_account_id: null };
    stripeData = { ...base, connected: false, payouts_enabled: false };
    paymentSettles = false;
    await renderTab();
    expect(bones()).toBeNull();
  });
});

describe("FTU-1338 / JOB-324 review: the wallet's line follows the payout card's state", () => {
  const S = (extra: Record<string, unknown>) => payoutAccountState({ connected: true, details_submitted: true, payouts_enabled: false, transfers_status: "inactive", requirements: [], ...extra } as Parameters<typeof payoutAccountState>[0]);
  const line = () => document.querySelector("[data-wallet-not-enabled]");
  const finish = () => document.querySelector("[data-wallet-finish-setup]");
  const RED = "text-[hsl(var(--destructive-ink))]";

  it("asks the card's state when the wallet's line can show (payouts off)", async () => {
    await renderTab();
    expect(acctEnabled).toContain(true);
  });

  it("does not ask the card's state once payouts are on (no line to draw)", async () => {
    stripeData = { ...base, payouts_enabled: true };
    await renderTab();
    expect(acctEnabled.length).toBeGreaterThan(0);
    expect(acctEnabled.every((e) => e === false)).toBe(true);
  });

  it("FTU-1338: Stripe checking the bank: a quiet line that says there is nothing to do, and no Finish button", async () => {
    acctState = S({ disabled_reason: null });
    expect(acctState.checking && !acctState.underReview).toBe(true);
    await renderTab();
    expect(line()!.textContent).toBe("Stripe is checking your bank. Nothing to do for now.");
    expect(line()!.className).not.toContain(RED);
    expect(finish()).toBeNull();
  });

  it("JOB-324: under review: a quiet line, and no Finish button", async () => {
    acctState = S({ disabled_reason: "under_review" });
    expect(acctState.underReview).toBe(true);
    await renderTab();
    expect(line()!.textContent).toBe("Stripe is reviewing your account. Nothing to do for now.");
    expect(line()!.className).not.toContain(RED);
    expect(finish()).toBeNull();
  });

  it("JOB-324: closed by Stripe: the red line says so and keeps the button to the card", async () => {
    acctState = S({ disabled_reason: "rejected.fraud" });
    expect(acctState.closedByStripe).toBe(true);
    await renderTab();
    expect(line()!.textContent).toContain("Stripe closed this payout account.");
    expect(line()!.className).toContain(RED);
    expect(finish()).not.toBeNull();
  });

  it("needs more info: the red One more step line and its Finish button stay", async () => {
    acctState = S({ details_submitted: false, requirements: ["external_account"] });
    expect(acctState.needsMoreInfo).toBe(true);
    await renderTab();
    expect(line()!.textContent).toContain("One more step before payouts can run.");
    expect(line()!.className).toContain(RED);
    expect(finish()).not.toBeNull();
  });

  it("card state not in yet: the line stays as before (red, with the button)", async () => {
    await renderTab();
    expect(line()!.textContent).toContain("One more step before payouts can run.");
    expect(finish()).not.toBeNull();
  });

  it("the new words are in English and Spanish, Spanish is not the English, no em dash or exclamation", () => {
    const KEYS = ["mny.w.checkingWait", "mny.w.reviewWait", "mny.w.closedStep"] as const;
    expect(KEYS.length).toBeGreaterThan(2);
    const en = enMoneyPages as Record<string, string>;
    const es = esMoneyPages as Record<string, string>;
    for (const k of KEYS) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
      for (const w of [en[k], es[k]]) expect(w, k).not.toMatch(/—|!|seamless|effortless|unlock|journey/i);
    }
  });
});
