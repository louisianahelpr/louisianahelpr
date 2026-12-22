/**
 * Fix queue 12-03, packet Q3-24 (Money: payments, payouts, gift cards).
 *
 * @mutate src/components/profile/earningsTab/SpentSection.tsx |           {t("mny.s.cardsKept")}{" "} |           {t("mny.s.cards")}{" "}
 * @mutate src/pages/home/homeDashboard/HomeMoneyTiles.tsx |   const nothingCaption = placement === "money" ? t("mt.nothingHeading") : t("mt.nothingYet"); |   const nothingCaption = t("mt.nothingYet");
 * @mutate src/lib/payoutSetupPaused.ts | we'll ask for your bank account so you can get paid. Stripe, our payment company, handles the payments."; | we'll set up payouts.";
 * @mutate src/components/profile/EarningsTab.tsx | : brandNew ? <MoneyNewMemberCard /> : <EarningsSummaryCard | : false ? <MoneyNewMemberCard /> : <EarningsSummaryCard
 * @mutate src/components/profile/earningsTab/EarningsSummaryCard.tsx | {tipCount === 0 ? t("mny.noTips") : tipCount === 1 | {tipCount === 1
 * @mutate src/components/job-card/PaymentHeldDialog.tsx |           label: wordInLang("jp.wn.dayBefore", "The day before: confirm it's still on"), |           label: "The job day",
 * @mutate src/components/payouts/HiredPayoutSetupDialog.tsx |   const setupPaused = usePayoutSetupPaused() && block !== "needs_hire"; |   const setupPaused = usePayoutSetupPaused();
 * @mutate src/pages/home/homeDashboard/HomeMoneyTiles.tsx | placement === "money" && c && c.cents > 0 && c.hasPayoutAccount | placement !== "never" && c && c.cents > 0 && c.hasPayoutAccount
 * @mutate src/components/payouts/useHiredPayoutPrompt.ts |       if (payouts) await queryClient\n        .fetchQuery |       if (payouts) void queryClient\n        .fetchQuery
 * @mutate src/components/payouts/useHiredPayoutPrompt.ts | staleTime: 0, retry: false | staleTime: 60_000, retry: false
 * @mutate src/components/dashboard/applyConfirmDialog/ApplyBody.tsx | <ApplyPayoutSetupNote /> | <PayoutSetupPausedNotice compact className="text-ds-11" />
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen, within, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

const h = vi.hoisted(() => ({
  block: null as "paused" | "needs_hire" | null,
  calls: [] as string[],
  release: null as null | (() => void),
}));

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({
  usePayoutSetupPaused: () => h.block !== null,
  usePayoutSetupBlock: () => h.block,
}));
// FTU-0324 review: the dialog's button waits only while the hire answer is unsettled (the case the render test below
// pins); the settled-after-an-error case runs the real hook in q3-24-hire-error.test.tsx.
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({
  usePayoutSetupHireAllowed: () => h.block === null,
  usePayoutSetupHireStatus: () => ({ allowed: h.block === null, settled: false }),
}));
vi.mock("@/hooks/useStartPayoutSetup", () => ({ useStartPayoutSetup: () => ({ start: vi.fn(), loading: false }) }));
vi.mock("@/lib/payoutAfterHireSwitch", () => ({ usePayoutAfterHireOn: () => true, payoutAfterHireOn: () => true }));
vi.mock("@/lib/queryClient", () => ({
  queryClient: {
    fetchQuery: vi.fn((opts: { queryKey: unknown; staleTime?: number; retry?: boolean }) => {
      h.calls.push(`fetchQuery:${JSON.stringify({ queryKey: opts.queryKey, staleTime: opts.staleTime, retry: opts.retry })}`);
      return new Promise<boolean>((resolve) => { h.release = () => resolve(true); });
    }),
  },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(async () => ({ data: true, error: null })),
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            h.calls.push("profile");
            return { data: { stripe_account_id: null, stripe_payouts_enabled: false, is_seed: false }, error: null };
          },
        }),
      }),
    }),
  },
}));

import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { enMoneyTiles } from "@/lib/i18n/enMoneyTiles";
import { esMoneyTiles } from "@/lib/i18n/esMoneyTiles";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import { esJobPoster } from "@/lib/i18n/esJobPoster";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { HomeMoneyTiles } from "@/pages/home/homeDashboard/HomeMoneyTiles";
import { PAYOUT_SETUP_NEEDS_HIRE_COPY } from "@/lib/payoutSetupPaused";
import { MoneyTaxNote } from "@/components/profile/earningsTab/MoneyTaxNote";
import { MoneyNewMemberCard } from "@/components/profile/earningsTab/MoneyNewMemberCard";
import { EarningsSummaryCard } from "@/components/profile/earningsTab/EarningsSummaryCard";
import { PaymentHeldDialog } from "@/components/job-card/PaymentHeldDialog";
import { HiredPayoutSetupDialog } from "@/components/payouts/HiredPayoutSetupDialog";
import { useHiredPayoutPrompt } from "@/components/payouts/useHiredPayoutPrompt";
import { ApplyPayoutSetupNote } from "@/components/payouts/ApplyPayoutSetupNote";
import { HIRED_PAYOUT_TITLE, SET_UP_PAYOUTS_LABEL } from "@/lib/payoutAfterHire";
import { renderHook } from "@testing-library/react";

const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const AI_WORDS = /—|seamless|effortless|elevate|unlock|empower|journey|Whether you're/i;

beforeEach(() => {
  h.block = null;
  h.calls = [];
  h.release = null;
});

describe("Q3-24 money pages", () => {
  it("FTU-0667 FTU-1355: Spent no longer says cards are 'managed at checkout'; it says Stripe keeps them and links the saved cards to change or remove one", () => {
    const spent = src("src/components/profile/earningsTab/SpentSection.tsx");
    expect(spent).not.toContain('t("mny.s.cards")');
    expect(spent).toContain('{t("mny.s.cardsKept")}{" "}');
    expect(spent).toMatch(/<Link to="\/profile\?tab=settings&cards=1"[^>]*>\{t\("mny\.s\.cardsHelp"\)\}<\/Link>\./);
    expect(enMoneyPages["mny.s.cardsKept"]).toBe("Cards you pay with are kept by Stripe, our payment company, for your next checkout. We never see the full number. To change or remove a saved card,");
    expect(enMoneyPages["mny.s.cardsHelp"]).toBe("open your payment methods");
    expect(esMoneyPages["mny.s.cardsKept"]).toMatch(/^Stripe, nuestra empresa de pagos, guarda las tarjetas/);
    expect(esMoneyPages["mny.s.cardsHelp"]).toBe("abra sus métodos de pago");
    for (const w of [enMoneyPages["mny.s.cardsKept"], esMoneyPages["mny.s.cardsKept"]]) expect(w).not.toMatch(/managed|at checkout\.|gestion/i);
  });

  it("V-309: on You > Money the top tile says 'Heading to your bank', and 'Nothing heading to your bank yet' when empty; Home keeps 'Coming to you'", () => {
    const money = render(<MemoryRouter><HomeMoneyTiles money={{ coming: null, held: null, pending: false }} placement="money" /></MemoryRouter>).container;
    const tile = money.querySelector('[data-money-tile="coming"]');
    expect(tile?.textContent).toContain("Heading to your bank");
    expect(tile?.textContent).toContain("Nothing heading to your bank yet");
    expect(tile?.textContent).not.toMatch(/On its way|Nothing on its way/);
    const COMING = { cents: 12_500, at: null, overdue: false, severalDates: false, hasPayoutAccount: true };
    const home = render(<MemoryRouter><HomeMoneyTiles money={{ coming: COMING, held: null, pending: false }} placement="main" /></MemoryRouter>).container;
    expect(home.textContent).toContain("Coming to you");
    expect(esMoneyTiles["mt.headingToBank"]).toBe("Va a su banco");
    expect(esMoneyTiles["mt.nothingHeading"]).toBe("Todavía no hay nada yendo a su banco");
    expect(enMoneyTiles["mt.headingToBank"]).toBe("Heading to your bank");
    // Review: the wallet's "how you get paid" line names the tile in quotes, in an order that never contradicts itself
    // (first the tile, then here, then the bank), in both languages and in the skeleton's ghost of it.
    expect(src("src/components/profile/earningsTab/WalletCard.tsx")).toContain('t("mny.w.howPaid3", {');
    expect(enMoneyPages["mny.w.howPaid3"]).toBe('How you get paid: approved job pay first shows under "Heading to your bank" at the top. {n} days after approval it moves here, then goes to your bank on its own, usually within {bankDays} business days.');
    expect(esMoneyPages["mny.w.howPaid3"]).toBe('Cómo le pagan: el pago de un trabajo aprobado primero aparece arriba en "Va a su banco". {n} días después de la aprobación pasa aquí y luego va a su banco por sí solo, por lo general en {bankDays} días hábiles.');
    for (const w of [enMoneyPages["mny.w.howPaid3"], esMoneyPages["mny.w.howPaid3"], enMoneyTiles["mt.headingNote"], esMoneyTiles["mt.headingNote"]]) {
      expect(w).not.toMatch(AI_WORDS);
      expect(w).not.toMatch(/comes here|llega aquí/);
    }
    expect(src("src/components/profile/earningsTab/EarningsPageSkeleton.tsx")).toContain('How you get paid: approved job pay first shows under "Heading to your bank" at the top. ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after approval it moves here,');
  });

  it("V-309 review: a You > Money tile of job pay says what the money is; Home, sales and no-account tiles do not", () => {
    const JOBS = { cents: 12_500, at: null, overdue: false, severalDates: false, hasPayoutAccount: true };
    const note = (money: Parameters<typeof HomeMoneyTiles>[0]["money"], placement: "money" | "main") =>
      render(<MemoryRouter><HomeMoneyTiles money={money} placement={placement} /></MemoryRouter>).container.querySelector('[data-money-tile="coming"] [data-money-note]')?.textContent ?? null;
    expect(note({ coming: JOBS, held: null, pending: false }, "money")).toBe("Money from finished jobs, on its way to your bank account.");
    expect(esMoneyTiles["mt.headingNote"]).toBe("Dinero de trabajos terminados, en camino a su cuenta de banco.");
    expect(note({ coming: JOBS, held: null, pending: false }, "main")).toBeNull();
    expect(note({ coming: { ...JOBS, hasPayoutAccount: false }, held: null, pending: false }, "money")).toBeNull();
    expect(note({ coming: { ...JOBS, sales: { cents: 12_500, count: 1, titles: ["Lamp"] } }, held: null, pending: false }, "money")).toBeNull();
    expect(note({ coming: null, held: null, pending: false }, "money")).toBeNull();
  });

  it("V-310: the not-hired-yet payout note says what happens (bank account when hired or selling) and who handles it; the server's 403 says the same", () => {
    expect(PAYOUT_SETUP_NEEDS_HIRE_COPY).toBe("When you're hired for a job or sell something, we'll ask for your bank account so you can get paid. Stripe, our payment company, handles the payments.");
    expect(PAYOUT_SETUP_NEEDS_HIRE_COPY).not.toMatch(/payouts?\b/i);
    expect(readFileSync("supabase/functions/_shared/payoutSetupHire.ts", "utf8")).toContain(`const PAYOUT_SETUP_NEEDS_HIRE_MESSAGE = "${PAYOUT_SETUP_NEEDS_HIRE_COPY}";`);
    // Review: the same sentence in Spanish, drawn through wordInLang by the notice and the payout-setup skeleton.
    expect(enMoneyPages["mny.payNeedsHire"]).toBe(PAYOUT_SETUP_NEEDS_HIRE_COPY);
    expect(esMoneyPages["mny.payNeedsHire"]).toBe("Cuando lo contraten para un trabajo o venda algo, le vamos a pedir su cuenta de banco para que le paguen. Stripe, nuestra empresa de pagos, maneja los pagos.");
    expect(src("src/components/payouts/PayoutSetupPausedNotice.tsx")).toContain('{wordInLang("mny.payNeedsHire", PAYOUT_SETUP_NEEDS_HIRE_COPY)}');
    expect(src("src/components/profile/earningsTab/EarningsPageSkeleton.tsx")).toContain('{wordInLang("mny.payNeedsHire", PAYOUT_SETUP_NEEDS_HIRE_COPY)}');
  });

  it("V-311: the tax note is two body-size lines capped at a readable measure, Stripe introduced, no '(IRS)', and an underlined 'Learn more on IRS.gov' link", () => {
    const { container } = render(<MoneyTaxNote />);
    const note = container.querySelector("[data-money-tax-note]") as HTMLElement;
    // A text measure, not a page one: a Profile tab sets no page measure of its own (onePageColumn.test.ts).
    expect(note.className.split(/\s+/)).toEqual(expect.arrayContaining(["text-ds-14", "max-w-prose"]));
    expect(note.querySelectorAll("p")).toHaveLength(2);
    expect(note.textContent).toContain("Taxes: Stripe, the company that handles our payments, sends you a 1099-K tax form if you earn over the IRS limit in a year.");
    expect(note.textContent).toContain("Either way, money you earn here counts as income on your taxes.");
    expect(note.textContent).not.toContain("(IRS)");
    const link = screen.getByRole("link", { name: "Learn more on IRS.gov" });
    expect(link.getAttribute("href")).toBe("https://www.irs.gov/businesses/understanding-your-form-1099-k");
    expect(link.className.split(/\s+/)).toContain("underline");
    for (const k of ["mny.taxLead2", "mny.taxBody2", "mny.taxBody3", "mny.learnMoreIrs"] as const) {
      expect(esMoneyPages[k]).toBeTruthy();
      expect(enMoneyPages[k]).not.toMatch(AI_WORDS);
    }
    expect(src("src/components/profile/EarningsTab.tsx")).toContain("<MoneyTaxNote />");
  });

  it("FTU-1345 FTU-0668 V-314: a brand-new member's Earned half is one card with what the page is for, Find work, Sell something and See fees", () => {
    render(<MemoryRouter><MoneyNewMemberCard /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Money you earn on Louisiana Helpr shows here." })).toBeTruthy();
    expect(screen.getByText("Your earnings show up after your first job or sale.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Find work near you" }).getAttribute("href")).toBe("/jobs?tab=browse");
    expect(screen.getByRole("link", { name: "Sell something" }).getAttribute("href")).toBe("/declutter/sell");
    expect(screen.getByRole("link", { name: "See fees" }).getAttribute("href")).toBe("/fees");
    // Decided from data (no rows, tips, sales or Stripe account), inside the Earned half's own gate (pageReady).
    const tab = src("src/components/profile/EarningsTab.tsx");
    expect(tab).toContain("const brandNew = earningsJobs.length === 0 && tips.length === 0 && salesKnown && (salePayouts?.length ?? 0) === 0 && !salesBeforeHandover && !hasStripeAccount && otherEarnings.length === 0;");
    expect(tab).toContain("{earnedFailed ? null : !salesSettled ? <EarningsSummaryBones /> : brandNew ? <MoneyNewMemberCard /> : <EarningsSummaryCard");
    // The render proof (sales read pending, then landing) is q3-24-sales-gate.test.tsx.
    const gate = tab.indexOf('{view === "earned" && pageReady && (');
    expect(gate).toBeGreaterThan(0);
    expect(tab.indexOf("<MoneyNewMemberCard />")).toBeGreaterThan(gate);
    expect(tab).not.toMatch(/role\s*===|isPoster|isHelpr/);
    for (const k of ["mny.new.title", "mny.new.body", "mny.new.findWork", "mny.new.sell", "mny.new.fees", "mny.noTips"] as const) {
      expect(esMoneyPages[k]).toBeTruthy();
      expect(enMoneyPages[k]).not.toMatch(AI_WORDS);
    }
    // FTU-0668: "$0.00 in tips · 0 tips" says nothing twice; at 0 the caption is "No tips yet".
    const card = render(<MemoryRouter><EarningsSummaryCard loading={false} range="lifetime" onRangeChange={() => {}} earnedDollars={40} jobCount={1} saleCount={0} tipsDollars={0} tipCount={0} inProgressCount={0} /></MemoryRouter>);
    expect(card.container.textContent).toContain("No tips yet");
    expect(card.container.textContent).not.toContain("0 tips");
  });

  it("FTU-0248: the 'Offer sent' sheet previews the day-before 'still on' confirm and the 'arrived' confirm before approving", () => {
    render(<PaymentHeldDialog side="poster" who={{ name: "Hallie Guidry", dateNeeded: "2026-10-31" }} onClose={() => {}} />);
    const steps = within(screen.getByTestId("what-next-sheet")).getAllByRole("listitem");
    expect(steps).toHaveLength(5);
    expect(steps[1].textContent).toContain("Hallie accepts");
    expect(steps[2].textContent).toContain("The day before: confirm it's still on");
    expect(steps[2].textContent).toContain("It shows on your job card the day before");
    expect(steps[3].textContent).toContain("Sat, Oct 31: confirm Hallie arrived");
    expect(steps[3].textContent).toContain("You'll see when Hallie is on the way");
    expect(steps[4].textContent).toContain("Approve the work");
    expect(steps[4].textContent).toContain("Then Hallie is paid");
    for (const k of ["jp.wn.yourHelpr", "jp.wn.dayBefore", "jp.wn.dayBeforeDetail", "jp.wn.arrived", "jp.wn.arrivedOn", "jp.wn.otw", "jp.wn.approve"] as const) {
      expect(esJobPoster[k]).toBeTruthy();
      expect(enJobPoster[k]).not.toMatch(AI_WORDS);
    }
  });

  it("FTU-0324 FTU-0366: the hired pop-up never opens in its 'not hired yet' state, and the prompt re-asks the hire answer before opening", async () => {
    h.block = "needs_hire"; // the cached / loading answer right after the accept
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    expect(screen.getByText(HIRED_PAYOUT_TITLE)).toBeTruthy();
    expect(screen.queryByText(PAYOUT_SETUP_NEEDS_HIRE_COPY)).toBeNull();
    expect(screen.queryByRole("button", { name: "OK" })).toBeNull();
    const primary = screen.getByRole("button", { name: new RegExp(SET_UP_PAYOUTS_LABEL, "i") });
    expect(primary.hasAttribute("disabled")).toBe(true);
    expect(primary.getAttribute("aria-busy")).toBe("true");

    const { result } = renderHook(() => useHiredPayoutPrompt());
    let done: Promise<boolean> = Promise.resolve(false);
    await act(async () => { done = result.current.offer("u1"); await new Promise((r) => setTimeout(r, 0)); });
    // It re-asks the server (fresh, never the 60 s cache) and waits for the answer before opening.
    expect(await Promise.race([done, Promise.resolve("pending")])).toBe("pending");
    expect(h.calls).toEqual(["profile", `fetchQuery:${JSON.stringify({ queryKey: ["activity", "payoutSetupHire", "u1"], staleTime: 0, retry: false })}`]);
    expect(result.current.open).toBe(false);
    await act(async () => { h.release?.(); expect(await done).toBe(true); });
    expect(result.current.open).toBe(true);
  });

  it("FTU-0366: the apply step's payout note is about accepting a first job, not 'your first sale'", () => {
    h.block = "needs_hire";
    const { container, rerender } = render(<ApplyPayoutSetupNote />);
    expect(container.textContent).toBe("When you accept your first job, you'll set up where to get paid.");
    expect(container.textContent).not.toMatch(/sale|ID/);
    expect(esJobsHelpr["jh.ap.payoutLater"]).toBeTruthy();
    expect(enJobsHelpr["jh.ap.payoutLater"]).toBe("When you accept your first job, you'll set up where to get paid.");
    h.block = "paused";
    rerender(<ApplyPayoutSetupNote />);
    expect(container.textContent).toBe("");
    expect(src("src/components/dashboard/applyConfirmDialog/ApplyBody.tsx")).toContain("{payoutSetupPausedHere && online && <ApplyPayoutSetupNote />}");
  });
});
