/**
 * Fix queue 1203, packet Q5-144 (Money: tips, payouts, the Money page, tax export, wish-list copy). One test per
 * finding, named by its id; the copy-only findings FTU-0697 and FTU-1035 share one.
 *
 * Red before: each test was run against origin/train/ftux-1203 (0893cdc7d2) and failed there.
 *
 * @mutate src/components/TipCostBreakdown.tsx |   const dollarPresets = jobPriceDollars && jobPriceDollars > 0 && jobPriceDollars < 30 ? [3, 5, 10] : [5, 10, 20]; |   const dollarPresets = [5, 10, 20];
 * @mutate src/components/TipCostBreakdown.tsx |       {other && (\n        <p id="tip-other-range" | {false && (\n        <p id="tip-other-range"
 * @mutate src/components/CompletionPrompts.tsx | disabled={saving \|\| !tipValid}> | disabled={saving \|\| customTip === undefined \|\| customTip <= 0}>
 * @mutate src/components/job-card/PaymentProblemNotice.tsx |       {problem === "failed" && posterJobId ? ( |       {false ? (
 * @mutate src/components/money/MoneyHelp.tsx |       {tooShort && question.trim().length > 0 && ( |       {false && (
 * @mutate src/components/profile/earningsTab/EarningsSummaryCard.tsx |   const sellerOnly = saleCount > 0 && jobCount === 0; |   const sellerOnly = false;
 * @mutate src/components/profile/earningsTab/WalletCard.tsx |         {pendingTotal > 0 && ( |         {true && (
 * @mutate src/components/profile/earningsTab/EarningsSummaryCard.tsx |         {range === "week" && <p data-range-caption="week" | {false && <p data-range-caption="week"
 * @mutate src/components/money/FeesOwedLine.tsx |     d.kind === "fault" && d.jobTitle ? t("mny.rc.owedFaultJob", { title: d.jobTitle }) : r.label; |     r.label;
 * @mutate src/components/profile/earningsTab/SpentSection.tsx | to={`/declutter?tab=buying&order=${encodeURIComponent(p.id)}`} | to="/declutter?view=cart"
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { render as rtlRender, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(), hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
let takesTips: boolean | null = null;
vi.mock("@/hooks/useHelprTakesTips", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/hooks/useHelprTakesTips")>();
  return { ...real, useHelprTakesTips: () => takesTips, useTipWaitsOnId: () => true };
});
vi.mock("@/pages/info/SupportAi", () => ({ askSupportAiOutcome: vi.fn() }));
let owedRows: { id: string; kind: "fault" | "seller"; cents: number; jobTitle?: string | null }[] = [];
vi.mock("@/components/money/payoutProblems", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/money/payoutProblems")>();
  return { ...real, useFeesOwed: () => ({ data: owedRows }) };
});

import { TipDialog } from "@/components/TipDialog";
import { TipPicker } from "@/components/TipCostBreakdown";
import { tipsNotReadyLine } from "@/hooks/useHelprTakesTips";
import { PaymentProblemNotice } from "@/components/job-card/PaymentProblemNotice";
import { MoneyHelp } from "@/components/money/MoneyHelp";
import { EarningsSummaryCard } from "@/components/profile/earningsTab/EarningsSummaryCard";
import { WalletCard } from "@/components/profile/earningsTab/WalletCard";
import type { StripePayoutData } from "@/components/profile/earningsTab/types";
import { EarningsToolsMenu } from "@/components/profile/earningsTab/EarningsToolsMenu";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { WISH } from "@/content/giftWishList";
import { FeesOwedLine } from "@/components/money/FeesOwedLine";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { useState } from "react";
import type { EarningsRange } from "@/components/profile/earningsTab/EarningsRangeToggle";

const withQuery = (ui: ReactElement) =>
  rtlRender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const presetLabels = () => [...document.querySelectorAll('[role="group"][aria-label="Tip amount"] button')].map((b) => b.textContent);

beforeEach(() => { invoke.mockReset(); takesTips = null; owedRows = []; });

describe("Q5-144", () => {
  it("FTU-0697 FTU-1035: plain sentence-case export words, 'Name' not 'Helper', and 'Remove it' for one gift", () => {
    const exp = src("src/components/EarningsExport.tsx");
    for (const s of ['>Date range</label>', '>This year so far<', '>One month<', '>Custom dates<', "`Name,${escape(helperName)}`",
      '"Note,Louisiana Helpr collects and pays the parish sales tax on taxable jobs for you. Net payout does not include tips."']) {
      expect(exp).toContain(s);
    }
    expect(exp).not.toMatch(/Date Range|Year-to-Date|Specific Month|Custom Range|Helper,|Helper: |"Note,Parish tax/);
    // The PDF header: the full name, sentence case, no em dash.
    expect(exp).toContain('doc.text("Louisiana Helpr earnings statement", 40, 50);');
    expect(exp).not.toContain("Earnings Statement");
    expect(WISH.clearMissing(1)).toBe("Remove it");
    expect(WISH.clearMissing(3)).toBe("Remove them");
    expect(WISH.sharedMissingGifts(1)).toBe("1 gift on this list isn't available anymore.");
    expect(src("src/pages/info/giftGuides/GiftGuideSharedList.tsx")).not.toContain("WISH.missing(");
  });

  it("FTU-0435: Other shows the $3 to $1,000 range, and Pay stays off below $3", () => {
    withQuery(<TipDialog jobId="job-1" open onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Other" }));
    expect(document.querySelector("[data-tip-range]")?.textContent).toBe("From $3 to $1,000.");
    fireEvent.change(screen.getByLabelText("Tip amount in dollars"), { target: { value: "2" } });
    const pay = screen.getByRole("button", { name: /^Pay \$/ }) as HTMLButtonElement;
    expect(pay.disabled).toBe(true);
    fireEvent.click(pay);
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Tip amount in dollars"), { target: { value: "3" } });
    expect((screen.getByRole("button", { name: /^Pay \$/ }) as HTMLButtonElement).disabled).toBe(false);
    // The Job done screen's tip sheet uses the same rule.
    expect(src("src/components/CompletionPrompts.tsx")).toContain("disabled={saving || !tipValid}>");
  });

  it("FTU-0436: a $15 job offers $3 / $5 / $10, never a preset bigger than the job; no price keeps $5 / $10 / $20", () => {
    const one = rtlRender(<TipPicker jobPriceDollars={15} valueDollars={undefined} onChange={() => {}} />);
    expect(presetLabels()).toEqual(["$3", "$5", "$10", "Other"]);
    one.unmount();
    const two = rtlRender(<TipPicker jobPriceDollars={null} valueDollars={undefined} onChange={() => {}} />);
    expect(presetLabels()).toEqual(["$5", "$10", "$20", "Other"]);
    two.unmount();
    rtlRender(<TipPicker jobPriceDollars={100} valueDollars={undefined} onChange={() => {}} />);
    expect(presetLabels()).toEqual(["10%$10.00", "15%$15.00", "20%$20.00", "Other"]);
  });

  it("FTU-0445: when the Helpr can't take a tip the sheet does not ask 'Add a tip?', and the line names the ID check", () => {
    takesTips = false;
    withQuery(<TipDialog jobId="job-1" helperName="Andre B." open onClose={() => {}} />);
    expect(screen.getByRole("heading", { name: "Tips aren't open for Andre yet" })).toBeTruthy();
    expect(screen.queryByText(/Add a tip/)).toBeNull();
    expect(tipsNotReadyLine("Andre B.", true)).toBe("Tips open once Andre finishes their ID check. The Tip button comes back here when they do.");
  });

  // Review FTU-0445: the hero and the ID-check line come from the en/es money dictionaries, not hard-coded English.
  it("FTU-0445: a Spanish reader gets the tip hero and the ID-check line in Spanish", async () => {
    try {
      setLang("es");
      await ensureLangLoaded();
      takesTips = false;
      withQuery(<TipDialog jobId="job-1" helperName="Andre B." open onClose={() => {}} />);
      expect(screen.getByRole("heading", { name: "Las propinas para Andre aún no están abiertas" })).toBeTruthy();
      expect(tipsNotReadyLine("Andre B.", true)).toBe(esMoneyPages["mny.tip.waitsOnId"].replace("{name}", "Andre"));
      expect(tipsNotReadyLine(null, true)).toContain("cuando este Helpr termine");
    } finally {
      setLang("en");
    }
  });

  it("FTU-0414: a declined payment gives the poster 'Pay again'; a chargeback gives Helpr support", () => {
    const a = rtlRender(<MemoryRouter><PaymentProblemNotice job={{ payment_status: "failed", status: "open" }} posterJobId="j 1" /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Pay again" }).getAttribute("href")).toBe("/post-job?rebook=j%201");
    a.unmount();
    const b = rtlRender(<MemoryRouter><PaymentProblemNotice job={{ payment_status: "chargeback", status: "completed" }} posterJobId="j1" /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Helpr support" }).getAttribute("href")).toBe("/support");
    b.unmount();
    // The Helpr's card (no posterJobId) keeps the same words and gets no poster action.
    rtlRender(<MemoryRouter><PaymentProblemNotice job={{ payment_status: "failed", status: "open" }} /></MemoryRouter>);
    expect(screen.queryByRole("link")).toBeNull();
    expect(src("src/pages/posts/PostedJobCard.tsx")).toContain("<PaymentProblemNotice job={job} posterJobId={job.id} />");
  });

  it("FTU-1384: a too-short question says why Ask is off, and the box uses the ds type tokens", () => {
    rtlRender(<MemoryRouter><MoneyHelp /></MemoryRouter>);
    fireEvent.click(document.querySelector("[data-money-help-open]")!);
    expect(document.querySelector("[data-money-help-too-short]")).toBeNull();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "payout?" } });
    expect(document.querySelector("[data-money-help-too-short]")?.textContent).toBe("Type a few more words (at least 10 letters).");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "when do I get paid?" } });
    expect(document.querySelector("[data-money-help-too-short]")).toBeNull();
    expect(src("src/components/money/MoneyHelp.tsx")).not.toMatch(/\btext-(sm|xs)\b/);
    expect(esMoneyPages["mny.h.tooShort"]).toBeTruthy();
  });

  it("FTU-0557: the failed-payout button opens the payout account, and the no-account notice says to tap", () => {
    expect(src("src/components/money/PayoutFailedCard.tsx")).toContain('to="/profile?tab=earnings&focus=payout"');
    const tab = src("src/components/profile/EarningsTab.tsx");
    expect(tab).toContain('searchParams.get("focus") === "payout"');
    expect(tab).toMatch(/focusedPayoutRef\.current = true;\s*scrollToPayoutAccount\(\);/);
    const payouts = src("supabase/functions/process-scheduled-payouts/index.ts");
    expect(payouts).toContain("isn't set up yet. Tap to add your bank so we can send it.`");
    expect(payouts).not.toContain("Add it in Profile → Payments.");
    expect(readFileSync("supabase/functions/_shared/noticeEs.ts", "utf8")).toContain("isn\\'t set up yet. Tap to add your bank so we can send it.'");
    // Part 3: the owed line names the job the ruling was on (job title read with the debt), on Money and Receipts.
    expect(src("src/components/money/payoutProblems.ts")).toContain('.select("id, card_fee_remaining_cents, jobs(title)")');
    owedRows = [{ id: "a", kind: "fault", cents: 310, jobTitle: "Move a couch" }, { id: "b", kind: "fault", cents: 90, jobTitle: null }];
    const owed = rtlRender(<FeesOwedLine />);
    expect(owed.container.textContent).toContain('Card cost owed after a ruling on "Move a couch"');
    // No readable title: the old general line, never an empty quote.
    expect(owed.container.textContent).toContain("Card cost owed after a ruling on one of your jobs");
    expect(owed.container.textContent).not.toContain('""');
    owed.unmount();
    expect(src("src/pages/profile/Receipts.tsx")).toContain('d.kind === "fault" && d.jobTitle\n                        ? t("mny.rc.owedFaultJob", { title: d.jobTitle })');
    expect(esMoneyPages["mny.rc.owedFaultJob"]).toContain('"{title}"');
  });

  it("FTU-0702: Week says it adds this week's projection, Month says to set a goal below, Lifetime and Year say nothing", () => {
    function Card() {
      const [range, setRange] = useState<EarningsRange>("lifetime");
      return <EarningsSummaryCard loading={false} range={range} onRangeChange={setRange} earnedDollars={40} jobCount={2} saleCount={0}
        tipsDollars={0} tipCount={0} inProgressCount={0} />;
    }
    rtlRender(<Card />);
    const caption = () => document.querySelector("[data-range-caption]")?.textContent ?? null;
    expect(caption()).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "This week" }));
    expect(caption()).toBe("Includes this week's projection");
    fireEvent.click(screen.getByRole("radio", { name: "This month" }));
    expect(caption()).toBe("Set a monthly goal below");
    fireEvent.click(screen.getByRole("radio", { name: /This year/ }));
    expect(caption()).toBeNull();
    expect(enMoneyPages["mny.r.weekCaption"]).toBe("Includes this week's projection");
    expect(esMoneyPages["mny.r.weekCaption"]).toBeTruthy();
    expect(esMoneyPages["mny.r.monthCaption"]).toBeTruthy();
  });

  it("FTU-1455: the hired card's Set up payouts is the outline pill, not a second solid primary", () => {
    const notice = src("src/components/payouts/PayoutSetupJobNotice.tsx");
    expect(notice).not.toContain("JobStepPrimaryButton");
    expect(notice).toMatch(/<Button type="button" variant="outline" className="w-full" onClick=\{\(\) => void start\(\)\} disabled=\{loading\} data-payout-setup-button/);
  });

  it("FTU-1374: the setup fee, forecast and goal amounts use two decimals (formatCents)", () => {
    expect(src("src/components/profile/EarningsTab.tsx")).toContain('t("mny.feeDue", { amount: formatCents(Math.round(feeDue * 100)) })');
    expect(src("src/components/profile/EarningsForecastCard.tsx")).toContain("const formatUsd = (n: number) => formatCents(");
    const goal = src("src/components/profile/MonthlyGoalCard.tsx");
    expect(goal).toContain("{formatCents(Math.floor(thisMonthEarnings * 100 + 1e-6))}");
    expect(goal).toContain("`${formatCents(Math.round((goal - thisMonthEarnings) * 100))} to go`");
  });

  it("FTU-1378: a seller with no jobs sees no '0 jobs', no empty tips column, and no $0.00 clearing column", () => {
    const seller = rtlRender(
      <EarningsSummaryCard loading={false} range="lifetime" onRangeChange={() => {}} earnedDollars={40} jobCount={0} saleCount={1}
        tipsDollars={0} tipCount={0} inProgressCount={0} />,
    );
    expect(seller.container.textContent).not.toMatch(/0 jobs/);
    expect(seller.container.textContent).toMatch(/1 sale/);
    expect(seller.container.querySelector("[data-earned-tips]")).toBeNull();
    seller.unmount();
    const helpr = rtlRender(
      <EarningsSummaryCard loading={false} range="lifetime" onRangeChange={() => {}} earnedDollars={40} jobCount={2} saleCount={0}
        tipsDollars={0} tipCount={0} inProgressCount={0} />,
    );
    expect(helpr.container.textContent).toMatch(/2 jobs/);
    expect(helpr.container.querySelector("[data-earned-tips]")).not.toBeNull();
    helpr.unmount();
    const data: StripePayoutData = { connected: true, payouts_enabled: true, available: [], pending: [], instant_available: [], payouts: [] };
    const wallet = (pendingTotal: number) => rtlRender(
      <WalletCard stripeData={data} refreshing={false} availableTotal={4_000} pendingTotal={pendingTotal} canUseInstantPayout={false}
        instantOffered={false} onRefresh={() => {}} onCashOut={() => {}} onUpgrade={() => {}} />,
    );
    const zero = wallet(0);
    expect(zero.container.querySelector("[data-wallet-pending]")).toBeNull();
    zero.unmount();
    wallet(1_500);
    expect(document.querySelector("[data-wallet-pending]")?.textContent).toContain("$15.00");
  });

  it("FTU-0688: the money tools button is a download icon named 'Money tools', its words in both languages", () => {
    rtlRender(<EarningsToolsMenu onExportPdf={() => {}} onExportCsv={() => {}} onNavigatePayment={() => {}} />);
    const btn = screen.getByRole("button", { name: "Money tools" });
    expect(btn.querySelector(".lucide-download")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Earnings settings" })).toBeNull();
    const menu = src("src/components/profile/earningsTab/EarningsToolsMenu.tsx");
    expect(menu).not.toMatch(/Export for taxes|Export payouts CSV|Print \/ save as PDF|> Payout settings/);
    for (const k of ["mny.tools.label", "mny.tools.taxPdf", "mny.tools.csv", "mny.tools.print", "mny.tools.payout"] as const) expect(esMoneyPages[k]).toBeTruthy();
  });

  it("FTU-0699: Declutter purchase rows and receipts open that order on Buying", () => {
    expect(src("src/components/profile/earningsTab/SpentSection.tsx")).toContain("to={`/declutter?tab=buying&order=${encodeURIComponent(p.id)}`}");
    const receipts = src("src/pages/profile/Receipts.tsx");
    expect(receipts).toContain("detailLink: { to: `/declutter?tab=buying&order=${encodeURIComponent(o.id)}`, label: \"See the order\" }");
    expect(receipts).not.toContain('"/declutter?view=buying"');
  });
});
