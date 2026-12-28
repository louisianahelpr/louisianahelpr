/**
 * Fix queue 1203, packet Q5-144 (Money: tips, payouts, the Money page, tax export, wish-list copy). One test per
 * finding, named by its id; the copy-only findings FTU-0697 and FTU-1035 share one.
 *
 * Red before: each test was run against origin/train/ftux-1203 (0893cdc7d2) and failed there.
 * FTU-0435 (Pay off under $3, the limit line) and FTU-1455 / FTU-1745 (Set up payouts as an outline chip) were fixed on
 * the train by Q4-03 (JOB-387) and Q4-26 (FTU-0534), so they have no test here.
 *
 * @mutate src/components/TipCostBreakdown.tsx |   const dollarPresets = jobPriceDollars && jobPriceDollars > 0 && jobPriceDollars < 30 ? [3, 5, 10] : [5, 10, 20]; |   const dollarPresets = [5, 10, 20];
 * @mutate src/components/job-card/PaymentProblemNotice.tsx |       {problem === "failed" && posterJobId ? ( |       {false ? (
 * @mutate src/components/money/MoneyHelp.tsx |       {tooShort && question.trim().length > 0 && ( |       {false && (
 * @mutate src/components/profile/earningsTab/EarningsSummaryCard.tsx |   const sellerOnly = hasSales && jobCount === 0 && tipCount === 0; |   const sellerOnly = false;
 * @mutate src/components/profile/earningsTab/WalletCard.tsx |         {pendingTotal > 0 && ( |         {true && (
 * @mutate src/components/profile/earningsTab/EarningsSummaryCard.tsx |         {range === "week" && weekProjectionShown && <p data-range-caption="week" | {range === "week" && <p data-range-caption="week"
 * @mutate src/components/profile/EarningsForecastCard.tsx |   const shown = enabled && !isError && !isLoading && !!data && weekFigures(data, firstPayoutFee, earnedSoFarDollars).projectedTotal > 0; |   const shown = enabled;
 * @mutate src/components/profile/earningsTab/EarningsToolsMenu.tsx |         {hasExportable && (\n          <DropdownMenuItem onSelect={onExportPdf} | {true && (\n          <DropdownMenuItem onSelect={onExportPdf}
 * @mutate src/components/profile/earningsTab/EarningsToolsMenu.tsx |         {hasExportable && (csvYears && csvYears.length > 0 | {true && (csvYears && csvYears.length > 0
 * @mutate supabase/functions/_shared/payDelayNotice.ts | Your pay is kept for you. Tap to fix your payout account.` | Your pay is kept for you. Profile → Payments shows what's needed.`
 * @mutate src/components/money/FeesOwedLine.tsx |     d.kind === "fault" && d.jobTitle ? t("mny.rc.owedFaultJob", { title: d.jobTitle }) |     false ? ""
 * @mutate src/components/profile/EarningsTab.tsx | import { useMembershipsOn } from "@/hooks/useMembershipsOn"; | import { useMembershipsOn } from "@/hooks/useMembershipsOn"; import InstantPayoutDialog from "@/components/InstantPayoutDialog";
 * @mutate src/components/profile/earningsTab/WalletCard.tsx |   onRefresh: () => void; |   onRefresh: () => void; canUseInstantPayout: boolean;
 * @mutate src/components/profile/earningsTab/SpentSection.tsx | to={p.to ?? `/declutter?tab=buying&order=${encodeURIComponent(p.id)}`} | to="/declutter?view=cart"
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { render as rtlRender, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

const invoke = vi.fn();
// FTU-0702: the week projection card's jobs read (from().select().eq().in().gte().lte()), answered with `forecastRows`.
let forecastRows: Record<string, unknown>[] = [];
const forecastChain = (): Record<string, unknown> => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "gte", "lte"]) chain[m] = () => chain;
  chain.then = (ok: (r: unknown) => unknown) => Promise.resolve({ data: forecastRows, error: null }).then(ok);
  return chain;
};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) }, from: () => forecastChain() },
}));
vi.mock("@/hooks/useFirstPayoutFee", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/hooks/useFirstPayoutFee")>();
  return { ...real, useFirstPayoutFeeDollars: () => 0 };
});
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
import { EarningsToolsMenu, TaxDownloadLink } from "@/components/profile/earningsTab/EarningsToolsMenu";
import { EarningsForecastCard } from "@/components/profile/EarningsForecastCard";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { WISH } from "@/content/giftWishList";
import { FeesOwedLine } from "@/components/money/FeesOwedLine";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { useState } from "react";
import type { EarningsRange } from "@/components/profile/earningsTab/EarningsRangeToggle";
import { payDelayMessage } from "../../../supabase/functions/_shared/payDelayNotice";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";

const withQuery = (ui: ReactElement) =>
  rtlRender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const presetLabels = () => [...document.querySelectorAll('[role="group"][aria-label="Tip amount"] button')].map((b) => b.textContent);

beforeEach(() => { invoke.mockReset(); takesTips = null; owedRows = []; forecastRows = []; });

describe("Q5-144", () => {
  it("FTU-0697 FTU-1035: plain sentence-case export words, 'Member' not 'Helper', and 'Remove it' for one gift", () => {
    const exp = src("src/components/EarningsExport.tsx");
    for (const s of ['>{t("mny.x.exRange")}</label>', '>{t("mny.x.exYtd")}<', '>{t("mny.x.exMonth")}<', '>{t("mny.x.exCustom")}<', "`${escape(t(\"mny.x.csvName\"))},${escape(helperName)}`",
      "`${escape(t(\"mny.x.csvNote\"))},${escape(`${SALES_TAX_NOTE} ${other ? t(\"mny.x.tipsListed\") : t(\"mny.x.csvNoTips\")}`)}`"]) {
      expect(exp).toContain(s);
    }
    // FTU-1369 (Q3-24) moved the dialog's words into enMoneyPages; the same sentence-case English, word for word.
    expect([enMoneyPages["mny.x.exRange"], enMoneyPages["mny.x.exYtd"], enMoneyPages["mny.x.exMonth"], enMoneyPages["mny.x.exCustom"]])
      .toEqual(["Date range", "This year so far", "One month", "Custom dates"]);
    expect(exp).not.toMatch(/Date Range|Year-to-Date|Specific Month|Custom Range|Helper,|Helper: |"Note,Parish tax/);
    // The PDF header: the full name, sentence case, no em dash.
    // Q4-71 review (JOB-345) moved the file's words into enMoneyPages too: the same English, word for word.
    expect(exp).toContain('doc.text(t("mny.x.pdfTitle"), 40, 50);');
    expect([enMoneyPages["mny.x.pdfTitle"], enMoneyPages["mny.x.csvName"], enMoneyPages["mny.x.pdfName"], enMoneyPages["mny.x.csvNoTips"]])
      .toEqual(["Louisiana Helpr: Earnings statement", "Member", "Member: {name}", "Net payout does not include tips."]);
    expect(exp).not.toContain("Earnings Statement");
    expect(Object.values(enMoneyPages).join("\n")).not.toMatch(/Earnings Statement|^Helper$|Helper: /m);
    expect(WISH.clearMissing(1)).toBe("Remove it");
    expect(WISH.clearMissing(3)).toBe("Remove them");
    expect(WISH.sharedMissingGifts(1)).toBe("1 gift on this list isn't available anymore.");
    expect(src("src/pages/info/giftGuides/GiftGuideSharedList.tsx")).not.toContain("WISH.missing(");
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
    // Part 1 landed on the train with Q4-26 (FTU-1347): the button opens Money on the payout account (focus=bank).
    expect(src("src/components/money/PayoutFailedCard.tsx")).toContain('to="/profile?tab=earnings&focus=bank"');
    expect(src("src/components/profile/earningsTab/useMoneyOpenView.ts")).toContain('searchParams.get("focus") === "bank"');
    const payouts = src("supabase/functions/process-scheduled-payouts/index.ts");
    expect(payouts).toContain("isn't set up yet. Tap to add your bank so we can send it.`");
    expect(payouts).not.toContain("Add it in Profile → Payments.");
    expect(readFileSync("supabase/functions/_shared/noticeEs.ts", "utf8")).toContain("isn\\'t set up yet. Tap to add your bank so we can send it.'");
    // Rows already saved with the old wording still come out in Spanish (the old shape stays next to the new one).
    expect(noticeInSpanish('$12 from "Mow" is ready, but your payout account isn\'t set up yet. Add it in Profile → Payments.')).toBe('$12 de "Mow" ya están listos, pero su cuenta de pagos todavía no está configurada. Agréguela en Perfil → Pagos.');
    expect(noticeInSpanish('$12 from "Mow" is ready, but your payout account isn\'t set up yet. Tap to add your bank so we can send it.')).toBe('$12 de "Mow" ya están listos, pero su cuenta de pagos todavía no está configurada. Toque aquí para agregar su banco y se lo enviamos.');
    // The pay-delay notice (payDelayNotice.ts) uses the app's own words too, not the "Profile → Payments" path.
    const delay = readFileSync("supabase/functions/_shared/payDelayNotice.ts", "utf8");
    expect(delay).not.toContain("Profile → Payments");
    expect(payDelayMessage("Mow", "account")).toBe('Your pay for "Mow" is delayed because your payout account can\'t receive money right now. Your pay is kept for you. Tap to fix your payout account.');
    expect(noticeInSpanish(payDelayMessage("Mow", "account"))).toBe('Su pago por "Mow" se retrasó porque su cuenta de pagos no puede recibir dinero ahora. Le guardamos su pago. Toque aquí para arreglar su cuenta de pagos.');
    expect(noticeInSpanish(payDelayMessage("Mow", "sending"))).toContain('Su pago por "Mow" se retrasó porque no pudimos enviarlo.');
    expect(noticeInSpanish("Your pay is delayed")).toBe("Su pago se retrasó");
    // Part 3: the owed line names the job the ruling was on (job title read with the debt), on Money and Receipts.
    expect(src("src/components/money/payoutProblems.ts")).toContain('.select("id, job_id, card_fee_remaining_cents, jobs(title)")');
    owedRows = [{ id: "a", kind: "fault", cents: 310, jobTitle: "Move a couch" }, { id: "b", kind: "fault", cents: 90, jobTitle: null }];
    const owed = rtlRender(<FeesOwedLine />);
    expect(owed.container.textContent).toContain('Card cost from "Move a couch", after our team\'s decision');
    // No readable title: the old general line, never an empty quote.
    expect(owed.container.textContent).toContain("Card cost from one of your jobs, after our team's decision");
    expect(owed.container.textContent).not.toContain('""');
    owed.unmount();
    expect(src("src/pages/profile/Receipts.tsx")).toContain('d.kind === "fault" && d.jobTitle\n                        ? t("mny.rc.owedFaultJob", { title: d.jobTitle })');
    expect(esMoneyPages["mny.rc.owedFaultJob"]).toContain('"{title}"');
  });

  it("FTU-0702: Week points to the projection only when that card draws, Month says to set a goal below, Lifetime and Year say nothing", async () => {
    function Card({ shown }: { shown: boolean }) {
      const [range, setRange] = useState<EarningsRange>("lifetime");
      return <EarningsSummaryCard loading={false} range={range} onRangeChange={setRange} earnedDollars={40} jobCount={2} saleCount={0}
        tipsDollars={0} tipCount={0} inProgressCount={0} weekProjectionShown={shown} />;
    }
    const caption = () => document.querySelector("[data-range-caption]")?.textContent ?? null;
    // Nothing booked this week: the projection card draws nothing, so Week says nothing about it.
    const none = rtlRender(<Card shown={false} />);
    fireEvent.click(screen.getByRole("radio", { name: "This week" }));
    expect(caption()).toBeNull();
    none.unmount();
    rtlRender(<Card shown />);
    expect(caption()).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "This week" }));
    expect(caption()).toBe("Your projected pay for this week is below.");
    expect(caption()).not.toMatch(/Includes/);
    fireEvent.click(screen.getByRole("radio", { name: "This month" }));
    expect(caption()).toBe("Set a monthly goal below");
    fireEvent.click(screen.getByRole("radio", { name: /This year/ }));
    expect(caption()).toBeNull();
    expect(esMoneyPages["mny.r.weekProjectionBelow"]).toBe("Su pago estimado de esta semana está abajo.");
    expect(esMoneyPages["mny.r.monthCaption"]).toBeTruthy();
    // The projection card says whether it drew: false with nothing this week, true with a job lined up.
    const seen: boolean[] = [];
    const onShown = (v: boolean) => { seen.push(v); };
    const empty = withQuery(<EarningsForecastCard helperId="h1" enabled feeFallbackPercent={10} onShownChange={onShown} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain(true);
    empty.unmount();
    seen.length = 0;
    forecastRows = [{ budget: 100, helpers_needed: 1, is_group_job: false, platform_fee_amount: null, helper_fee_percent: 10,
      helper_fee_flat_cents: null, payment_status: "held", urgent_fee: null, status: "accepted" }];
    const booked = withQuery(<EarningsForecastCard helperId="h2" enabled feeFallbackPercent={10} onShownChange={onShown} />);
    await waitFor(() => expect(seen[seen.length - 1]).toBe(true));
    expect(booked.container.textContent).toContain("By Sunday");
    // Leaving Week unmounts the card: the caption flag goes back to false.
    booked.unmount();
    expect(seen[seen.length - 1]).toBe(false);
    // Off (no profile yet): never drawn.
    seen.length = 0;
    withQuery(<EarningsForecastCard helperId="h3" enabled={false} feeFallbackPercent={10} onShownChange={onShown} />);
    expect(seen).toEqual([false]);
    expect(src("src/components/profile/EarningsTab.tsx")).toContain("weekProjectionShown={weekProjectionShown}");
    expect(src("src/components/profile/EarningsTab.tsx")).toContain("onShownChange={setWeekProjectionShown}");
  });

  it("FTU-1374: the setup fee, forecast and goal amounts use two decimals (formatCents)", () => {
    expect(src("src/components/profile/EarningsTab.tsx")).toContain('t("mny.feeDue", { amount: formatCents(Math.round(feeDue * 100)) })');
    expect(src("src/components/profile/EarningsForecastCard.tsx")).toContain("const formatUsd = (n: number) => formatCents(");
    const goal = src("src/components/profile/MonthlyGoalCard.tsx");
    expect(goal).toContain("? <>{formatCents(Math.floor(thisMonthEarnings * 100 + 1e-6))}</> : earnedShown(thisMonthEarnings)");
    expect(goal).toContain("`Goal reached! ${formatCents(Math.floor((thisMonthEarnings - goal) * 100 + 1e-6))} over`");
    expect(goal).toContain("`${formatCents(Math.round((goal - thisMonthEarnings) * 100))} to go`");
  });

  it("FTU-1378: a seller with no jobs sees no '0 jobs', no empty tips column, and no $0.00 clearing column", () => {
    const seller = rtlRender(
      <EarningsSummaryCard loading={false} range="lifetime" onRangeChange={() => {}} earnedDollars={40} jobCount={0} saleCount={1}
        tipsDollars={0} tipCount={0} inProgressCount={0} hasSales />,
    );
    expect(seller.container.textContent).not.toMatch(/0 jobs/);
    expect(seller.container.textContent).toMatch(/1 sale/);
    expect(seller.container.textContent).not.toMatch(/in tips/);
    seller.unmount();
    const helpr = rtlRender(
      <EarningsSummaryCard loading={false} range="lifetime" onRangeChange={() => {}} earnedDollars={40} jobCount={2} saleCount={0}
        tipsDollars={0} tipCount={0} inProgressCount={0} />,
    );
    expect(helpr.container.textContent).toMatch(/2 jobs/);
    // The tips column stays for a Helpr with jobs; at 0 tips its caption is "No tips yet" (Q3-24, FTU-0668).
    expect(helpr.container.textContent).toMatch(/Tips\$0\.00No tips yet/);
    helpr.unmount();
    const data: StripePayoutData = { connected: true, payouts_enabled: true, available: [], pending: [], instant_available: [], payouts: [] };
    const wallet = (pendingTotal: number) => rtlRender(
      <WalletCard stripeData={data} refreshing={false} availableTotal={4_000} pendingTotal={pendingTotal} onRefresh={() => {}} />,
    );
    const zero = wallet(0);
    expect(zero.container.querySelector("[data-wallet-pending]")).toBeNull();
    zero.unmount();
    wallet(1_500);
    expect(document.querySelector("[data-wallet-pending]")?.textContent).toContain("$15.00");
  });

  it("FTU-0688: the money tools button is a download icon named 'Money tools', its words in both languages", () => {
    rtlRender(<EarningsToolsMenu onExportPdf={() => {}} onExportCsv={() => {}} onNavigatePayment={() => {}} hasExportable />);
    const btn = screen.getByRole("button", { name: "Money tools" });
    expect(btn.querySelector(".lucide-download")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Earnings settings" })).toBeNull();
    const menu = src("src/components/profile/earningsTab/EarningsToolsMenu.tsx");
    expect(menu).not.toMatch(/Export for taxes|Export payouts CSV|Print \/ save as PDF|> Payout settings/);
    for (const k of ["mny.tools.label", "mny.tools.taxPdf", "mny.tools.csv", "mny.tools.print", "mny.tools.payout"] as const) expect(esMoneyPages[k]).toBeTruthy();
  });

  it("FTU-1377: a member with nothing to download sees no download items; the tax note has its own download link", async () => {
    const onTax = vi.fn();
    const open = async () => {
      await act(async () => { fireEvent.keyDown(screen.getByRole("button", { name: "Money tools" }), { key: "Enter" }); });
    };
    const fresh = rtlRender(<EarningsToolsMenu onExportPdf={() => {}} onExportCsv={() => {}} onNavigatePayment={() => {}} hasExportable={false} />);
    await open();
    expect(screen.getByRole("menuitem", { name: /Payout settings/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Tax statement/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /Bank payouts/ })).toBeNull();
    fresh.unmount();
    rtlRender(<EarningsToolsMenu onExportPdf={() => {}} onExportCsv={() => {}} onNavigatePayment={() => {}} hasExportable />);
    await open();
    expect(screen.getByRole("menuitem", { name: /Tax statement \(PDF or CSV\)/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Bank payouts list \(CSV\)/ })).toBeTruthy();
    const tab = src("src/components/profile/EarningsTab.tsx");
    expect(tab).toContain("const hasExportable = completedJobs.length > 0 || tips.length > 0 || (salePayouts?.length ?? 0) > 0 || (stripeData?.payouts?.length ?? 0) > 0 || otherEarnings.length > 0;");
    expect(tab).toContain("hasExportable={hasExportable}");
    // Right under the tax note (MoneyTaxNote since Q3-24 V-311, which still ends on its IRS link), only with something to download.
    expect(tab.indexOf("<MoneyTaxNote />")).toBeGreaterThan(0);
    const afterNote = tab.slice(tab.indexOf("<MoneyTaxNote />"));
    expect(afterNote).toMatch(/^<MoneyTaxNote \/>(?:\s|\{\s*\})*\{hasExportable && <TaxDownloadLink onClick=\{\(\) => setExportDialogOpen\(true\)\} \/>\}/);
    const link = rtlRender(<TaxDownloadLink onClick={onTax} />);
    fireEvent.click(screen.getByRole("button", { name: "Download for taxes" }));
    expect(onTax).toHaveBeenCalledTimes(1);
    link.unmount();
    expect(enMoneyPages["mny.taxDownload"]).toBe("Download for taxes");
    expect(esMoneyPages["mny.taxDownload"]).toBe("Descargar para impuestos");
  });

  it("FTU-0699: Declutter purchase rows and receipts open that order on Buying", () => {
    expect(src("src/components/profile/earningsTab/SpentSection.tsx")).toContain("to={p.to ?? `/declutter?tab=buying&order=${encodeURIComponent(p.id)}`}");
    const receipts = src("src/pages/profile/Receipts.tsx");
    expect(receipts).toContain("detailLink: { to: `/declutter?tab=buying&order=${encodeURIComponent(o.id)}`, label: \"See the order\" }");
    expect(receipts).not.toContain('"/declutter?view=buying"');
  });

  it("FTU-1376: the retired instant cash-out code no longer ships in the Money page", () => {
    const tab = src("src/components/profile/EarningsTab.tsx");
    for (const gone of ["InstantPayoutDialog", "InstantPayoutUpgradeSheet", "canUseInstantPayout", "instantOffered", "setUpgradeOpen", "setPayoutDialogOpen"]) {
      expect(tab, gone).not.toContain(gone);
    }
    const wallet = src("src/components/profile/earningsTab/WalletCard.tsx");
    for (const gone of ["canUseInstantPayout", "instantOffered", "onUpgrade", "onCashOut", "TIER_PERKS", "instantPayoutFee", "mny.w.instant", "mny.w.subscribe", "mny.w.ready"]) {
      expect(wallet, gone).not.toContain(gone);
    }
    // Control: the files read are the live ones (the wallet still mounts and still draws its balance line).
    expect(tab).toContain("<WalletCard");
    expect(wallet).toContain("availableLine(stripeData, new Date(), openPayoutFailure, bankTransfers)"); // Q3-20 FTU-1344 added the failure flag
  });
});
