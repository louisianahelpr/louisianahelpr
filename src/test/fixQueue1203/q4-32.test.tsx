/**
 * Fix queue 1203, packets Q4-32 (Declutter seller payouts) and Q4-71 (Jobs payouts), the screen and lib half.
 * The stripe-connect half (connect=success|refresh on every Account Link) is q4-32.edge.test.ts.
 *
 * FTU-0670 / DEC-291 / FTU-1346 / FTU-1447: the "back from Stripe" line sits at the top of Money (ConnectReturnBanner),
 *   says what happened in plain words, and its retry line names the real button.
 * DEC-292: a Declutter sale's "set up" fix scrolls Money to the payout account instead of linking to the page it is on.
 * DEC-276: a sale older than the cart's 30 days is not a link to Selling (it said "may belong to another account").
 * DEC-277: Selling's payout words read payoutWentOut, and name held and stopped payouts.
 * JOB-343 (FTU-0674, FTU-1356): the earnings export has "Last year", opens on it in tax season, sentence-case labels.
 * JOB-341: payout timing says the real two steps, from the escrowTiming / payoutTiming numbers.
 * JOB-340 / FTU-0683: the after-hire payout buttons run the Face ID check and offer the registered-business choice.
 * DEC-285: a status check that cleared a dead account comes back marked cleared, and the payout card says why.
 *
 * @mutate src/components/profile/EarningsTab.tsx |       <ConnectReturnBanner /> |
 * @mutate src/components/profile/earningsTab/DeclutterSalesEarned.tsx | <InlineTextButton onClick={onSetUp} | <InlineTextButton onClick={() => {}}
 * @mutate src/lib/declutter/salePayouts.ts |   return Number.isFinite(at) && at > nowMs - SELLING_CART_DAYS * 86_400_000; |   return Number.isFinite(at);
 * @mutate src/lib/declutter/salePayouts.ts |     if (l.created_at) newest.set(l.order_id, l.created_at); |
 * @mutate src/lib/declutter/soldPayout.ts |   if (payoutWentOut(payout.status)) { |   if (payout.status === "succeeded") {
 * @mutate src/lib/declutter/soldPayout.ts |     case "held_for_review":\n      return t("decl.pay.onHold"); |
 * @mutate src/lib/declutter/soldPayout.ts | (payout.attempts ?? 0) >= PAYOUT_TRIES) return t("decl.pay.stopped"); | (payout.attempts ?? 0) > 999) return t("decl.pay.stopped");
 * @mutate src/components/EarningsExport.tsx |   return m < 3 \|\| (m === 3 && now.getDate() <= 15) ? "lastYear" : "ytd"; |   return "ytd";
 * @mutate src/lib/i18n/inLang.ts |   if (getLang() !== "es") return en; |   if (getLang() !== "es") return english;
 * @mutate src/hooks/useStartPayoutSetup.ts |     if (!ok) return;\n    setLoading(true); |     setLoading(true);
 * @mutate src/hooks/useStartPayoutSetup.ts | collect: "eventually_due", ...business }, | collect: "eventually_due" },
 * @mutate src/lib/payoutSetupQueries.ts | return { ...NO_PAYOUT_ACCOUNT, cleared: true }; | return NO_PAYOUT_ACCOUNT;
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

const hooks = vi.hoisted(() => ({ ready: false, paused: false, bio: true, profile: { stripe_account_id: null } as Record<string, unknown> }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: hooks.profile, isLoading: false }) }));
vi.mock("@/lib/payoutAccountReady", () => ({ payoutAccountReady: () => hooks.ready }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => hooks.paused, usePayoutSetupBlock: () => (hooks.paused ? "paused" : null) }));
vi.mock("@/lib/payoutAfterHireSwitch", () => ({ usePayoutAfterHireOn: () => true, payoutAfterHireOn: () => true }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: vi.fn(async () => hooks.bio) }));
const invokeMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invokeMock(...a) } } }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => undefined) }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: { PayoutSetupStarted: "payout_setup_started" } }));
vi.mock("@/lib/authRedirects", () => ({ getPublicReturnUrl: () => "https://www.louisianahelpr.com/jobs" }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { ConnectReturnBanner } from "@/components/profile/earningsTab/ConnectReturnBanner";
import { DeclutterSalesEarned } from "@/components/profile/earningsTab/DeclutterSalesEarned";
import { saleOpensOnSelling, SELLING_CART_DAYS, type SalePayout } from "@/lib/declutter/salePayouts";
import { soldPayoutWords } from "@/lib/declutter/soldPayout";
import { PAYOUT_TRIES } from "@/lib/declutter/payoutWords";
import { defaultExportRange, lastYearRange } from "@/components/EarningsExport";
import { wordInLang } from "@/lib/i18n/inLang";
import { PAYOUT_START_POINTS, PAYOUT_TIMING_VARS } from "@/components/payouts/payoutSourcesLine";
import { HiredPayoutSetupDialog } from "@/components/payouts/HiredPayoutSetupDialog";
import { PayoutSetupJobNotice } from "@/components/payouts/PayoutSetupJobNotice";
import { useStartPayoutSetup } from "@/hooks/useStartPayoutSetup";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { enMoneyTiles } from "@/lib/i18n/enMoneyTiles";
import { esMoneyTiles } from "@/lib/i18n/esMoneyTiles";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { t } from "@/lib/i18n/language";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../supabase/functions/_shared/escrowTiming";
import { STANDARD_PAYOUT_WINDOW_DAYS } from "@/lib/payoutTiming";

const code = (p: string) => blankComments(readFileSync(p, "utf8"));
const NO_AI = /—|seamless|effortless|elevate|unlock|empower|journey/i;

beforeEach(() => {
  hooks.ready = false;
  hooks.paused = false;
  hooks.bio = true;
  hooks.profile = { stripe_account_id: null };
  invokeMock.mockReset();
  invokeMock.mockResolvedValue({ data: { url: "https://connect.stripe.test/onboard" }, error: null });
});
afterEach(() => cleanup());

function Where() {
  const loc = useLocation();
  return <span data-testid="where">{loc.search}</span>;
}

describe("FTU-0670 / DEC-291 / FTU-1346 / FTU-1447: back from Stripe", () => {
  it("FTU-0670 DEC-291: ?connect=success says Stripe is checking the bank, once, and drops the param", () => {
    render(<MemoryRouter initialEntries={["/profile?tab=earnings&connect=success"]}><ConnectReturnBanner /><Where /></MemoryRouter>);
    const line = document.querySelector("[data-connect-return='success']");
    expect(line?.textContent).toBe("Welcome back. Stripe is checking your bank. Money you're owed goes out as soon as it's ready.");
    expect(screen.getByTestId("where").textContent).toBe("?tab=earnings");
  });

  it("FTU-0670 FTU-1346 FTU-1447: ?connect=refresh names the button that is really there", () => {
    render(<MemoryRouter initialEntries={["/profile?tab=earnings&connect=refresh"]}><ConnectReturnBanner /></MemoryRouter>);
    const line = document.querySelector("[data-connect-return='refresh']")?.textContent ?? "";
    expect(line).toContain(enMoneyPages["mny.ps.completeVerify"]);
    expect(line).not.toMatch(/Set up payouts/);
  });

  it("FTU-0670: no param, no line; the line is in both languages and reads plain", () => {
    const { container } = render(<MemoryRouter initialEntries={["/profile?tab=earnings"]}><ConnectReturnBanner /></MemoryRouter>);
    expect(container.textContent).toBe("");
    for (const k of ["mny.back.success", "mny.back.refresh"] as const) {
      expect(enMoneyPages[k]).not.toMatch(NO_AI);
      expect(esMoneyPages[k]).toBeTruthy();
      expect(esMoneyPages[k]).not.toBe(enMoneyPages[k]);
    }
  });

  it("FTU-0670: the line sits at the top of Money, above the tiles, and PaymentTab (the page floor once connected) no longer draws it", () => {
    const tab = code("src/components/profile/EarningsTab.tsx");
    const banner = tab.indexOf("<ConnectReturnBanner />");
    expect(banner).toBeGreaterThan(0);
    expect(banner).toBeLessThan(tab.indexOf("<HomeMoneyTiles"));
    expect(code("src/components/PaymentTab.tsx")).not.toMatch(/connect|Welcome back/);
  });
});

const sale = (over: Partial<SalePayout>): SalePayout => ({
  order_id: "o1", title: "Oak chair", status: "pending", amount_cents: 4000, executed_at: null, items_cents: 4000,
  delivery_cents: 0, refunded_cents: 0, debt_cents: 0, line_at: new Date().toISOString(), ...over,
});

describe("DEC-292: the sale row's fix scrolls to the payout account", () => {
  it("DEC-292: a waiting sale's 'Add my bank' and a failed sale's 'Check my payout account' call onSetUp, never a link to the same page", () => {
    const onSetUp = vi.fn();
    render(<MemoryRouter><DeclutterSalesEarned rows={[sale({ order_id: "o1" }), sale({ order_id: "o2", status: "failed" })]} failed={false} onRetry={() => {}} onSetUp={onSetUp} /></MemoryRouter>);
    expect(document.querySelector("a[href='/profile?tab=payment']")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add my bank" }));
    fireEvent.click(screen.getByRole("button", { name: "Check my payout account" }));
    expect(onSetUp).toHaveBeenCalledTimes(2);
    expect(code("src/components/profile/EarningsTab.tsx")).toContain("onSetUp={scrollToPayoutAccount}");
  });
});

describe("DEC-276: an Earned row older than the cart's 30 days does not open Selling", () => {
  it("DEC-276: inside 30 days the row links to its sale; past it, or with no cart line, the row is plain text", () => {
    const now = Date.parse("2026-12-03T12:00:00Z");
    const day = 86_400_000;
    expect(SELLING_CART_DAYS).toBe(30);
    expect(saleOpensOnSelling(sale({ line_at: new Date(now - 29 * day).toISOString() }), now)).toBe(true);
    expect(saleOpensOnSelling(sale({ line_at: new Date(now - 31 * day).toISOString() }), now)).toBe(false);
    expect(saleOpensOnSelling(sale({ line_at: null }), now)).toBe(false);

    hooks.ready = true;
    render(<MemoryRouter><DeclutterSalesEarned rows={[
      sale({ order_id: "new", status: "succeeded", executed_at: "2026-11-20T12:00:00Z" }),
      sale({ order_id: "old", status: "succeeded", executed_at: "2026-09-01T12:00:00Z", line_at: "2026-08-29T12:00:00Z" }),
    ]} failed={false} onRetry={() => {}} onSetUp={() => {}} /></MemoryRouter>);
    const links = [...document.querySelectorAll("[data-sale-payout-link]")].map((a) => a.getAttribute("href"));
    expect(links).toEqual(["/declutter?tab=selling&order=new"]);
    expect(document.querySelector("[data-sale-payout='old'] [data-sale-payout-title]")?.textContent).toBe("Sold: Oak chair");
  });

  it("DEC-276: fetchMySalePayouts keeps the newest cart line's date on the row", () => {
    const src = code("src/lib/declutter/salePayouts.ts");
    expect(src).toContain("line_at: newest.get(p.order_id) ?? null");
    expect(src).toContain("if (l.created_at) newest.set(l.order_id, l.created_at);");
  });
});

describe("DEC-277: Selling's payout words", () => {
  const day = () => "Nov 7";
  it("DEC-277: a sale paid by hand reads 'Paid out', even with an open problem", () => {
    const p = { status: "settled_by_hand" as const, executed_at: "2026-11-07T12:00:00Z" };
    expect(soldPayoutWords("completed", 4000, p, day)).toBe(t("decl.pay.paidOn", { day: "Nov 7" }));
    expect(soldPayoutWords("completed", 4000, p, day, true)).toBe(t("decl.pay.paidOn", { day: "Nov 7" }));
  });
  it("DEC-277: held for review reads 'Payout on hold'; past the last try reads 'Payout stopped'", () => {
    expect(soldPayoutWords("completed", 4000, { status: "held_for_review", executed_at: null }, day)).toBe("Payout on hold");
    expect(soldPayoutWords("completed", 4000, { status: "failed", executed_at: null, attempts: PAYOUT_TRIES }, day)).toBe("Payout stopped. Message Support");
    expect(soldPayoutWords("completed", 4000, { status: "pending", executed_at: null, attempts: PAYOUT_TRIES }, day)).toBe("Payout stopped. Message Support");
    expect(soldPayoutWords("completed", 4000, { status: "failed", executed_at: null, attempts: PAYOUT_TRIES - 1 }, day)).toBe(t("decl.pay.failed"));
    expect(esDeclutter["decl.pay.onHold"]).not.toBe(enDeclutter["decl.pay.onHold"]);
    expect(esDeclutter["decl.pay.stopped"]).not.toBe(enDeclutter["decl.pay.stopped"]);
  });
});

describe("JOB-343 / FTU-0674 / FTU-1356: the earnings export's range", () => {
  it("JOB-343: from Jan 1 to Apr 15 it opens on last year, after that on this year so far", () => {
    expect(defaultExportRange(new Date(2027, 0, 1))).toBe("lastYear");
    expect(defaultExportRange(new Date(2027, 3, 15))).toBe("lastYear");
    expect(defaultExportRange(new Date(2027, 3, 16))).toBe("ytd");
    expect(defaultExportRange(new Date(2026, 11, 3))).toBe("ytd");
    expect(lastYearRange(new Date(2027, 1, 10))).toEqual({ start: "2026-01-01", end: "2026-12-31", label: "2026" });
  });
  it("JOB-343: the choices are sentence case and 'Last year' comes first", () => {
    const src = code("src/components/EarningsExport.tsx");
    const items = [...src.matchAll(/<SelectItem value="(\w+)">([^<]+)<\/SelectItem>/g)].map((m) => [m[1], m[2]]);
    expect(items).toEqual([["lastYear", "{`Last year (${new Date().getFullYear() - 1})`}"], ["ytd", "Year to date"], ["month", "A month"], ["custom", "Pick dates"]]);
    expect(src).toContain(">Date range</label>");
    expect(src).not.toMatch(/Year-to-Date|Specific Month|Custom Range|Date Range/);
  });
});

describe("JOB-341: payout timing says the real two steps", () => {
  it("JOB-341: the setup line and the payout account line say Stripe balance after N days, then the bank within M business days", () => {
    const pt3 = PAYOUT_START_POINTS.find(([k]) => k === "mny.ps.pt3")!;
    expect(wordInLang(pt3[0], pt3[1], PAYOUT_TIMING_VARS)).toBe(
      `Paid ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after the job is approved. Your bank shows it within ${STANDARD_PAYOUT_WINDOW_DAYS} business days.`);
    expect(wordInLang("mny.ps.autoRun", enMoneyPages["mny.ps.autoRun"], PAYOUT_TIMING_VARS)).toBe(
      `Your pay reaches your Stripe balance ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after a job is approved, and Stripe sends it to your default bank within ${STANDARD_PAYOUT_WINDOW_DAYS} business days. Nothing to press.`);
    expect(t("mt.reaches", { day: "Fri, Oct 23", window: STANDARD_PAYOUT_WINDOW_DAYS })).toBe("In your Stripe balance Fri, Oct 23, then your bank within 2 business days");
    expect(code("src/components/PayoutSetupForm.tsx")).toContain("wordInLang(key, english, PAYOUT_TIMING_VARS)");
  });
  it("JOB-341: each changed line has a Spanish twin with the same blanks", () => {
    const blanks = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
    for (const k of ["mny.ps.pt3", "mny.ps.autoRun"] as const) expect(blanks(esMoneyPages[k])).toEqual(blanks(enMoneyPages[k]));
    for (const k of ["mt.reaches", "mt.firstReaches"] as const) expect(blanks(esMoneyTiles[k])).toEqual(blanks(enMoneyTiles[k]));
    expect(enMoneyPages["mny.ps.pt3"]).not.toMatch(/regular payout schedule/);
  });
});

const onboardBodies = () => invokeMock.mock.calls.filter(([fn]) => fn === "stripe-connect").map(([, o]) => (o as { body: Record<string, unknown> }).body);

describe("JOB-340 / FTU-0683: the after-hire payout buttons", () => {
  it("JOB-340 FTU-0683: 'You're hired' offers the business choice and sends a company account with its legal name", async () => {
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /registered business/i }));
    fireEvent.change(screen.getByLabelText("Business legal name"), { target: { value: "  Dana's Bakery LLC " } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Finish payout setup/i })); });
    expect(onboardBodies()).toEqual([expect.objectContaining({ action: "onboard", business_type: "company", company_name: "Dana's Bakery LLC" })]);
  });

  it("JOB-340: a ticked box with no name starts nothing and says why", async () => {
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /registered business/i }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Finish payout setup/i })); });
    expect(invokeMock).not.toHaveBeenCalled();
    expect(document.querySelector("[data-payout-business-error]")?.textContent).toBe(enMoneyPages["mny.ps.bizNameNeeded"]);
  });

  it("JOB-340: the job card's button runs the same Face ID check; a failed check starts nothing", async () => {
    hooks.bio = false;
    render(<PayoutSetupJobNotice amountLabel="$40" />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Set up payouts/ })); });
    expect(invokeMock).not.toHaveBeenCalled();
    hooks.bio = true;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Set up payouts/ })); });
    expect(onboardBodies()).toEqual([expect.objectContaining({ action: "onboard" })]);
    expect(onboardBodies()[0].business_type).toBeUndefined();
  });

  it("JOB-340: useStartPayoutSetup itself refuses when the Face ID check says no (a direct caller cannot skip it)", async () => {
    hooks.bio = false;
    const { result } = renderHook(() => useStartPayoutSetup("test"));
    await act(async () => { await result.current.start({ business_type: "company", company_name: "Dana's Bakery LLC" }); });
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("FTU-0683: once an account exists the choice is not offered (an account keeps its type)", () => {
    hooks.profile = { stripe_account_id: "acct_1", stripe_payouts_enabled: false };
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    expect(screen.queryByRole("checkbox", { name: /registered business/i })).toBeNull();
  });
});

describe("DEC-285: the payout card says why setup is back after a clear", () => {
  it("DEC-285: the recoverable 409 comes back as no account, marked cleared; the card shows the sentence only then", () => {
    const q = code("src/lib/payoutSetupQueries.ts");
    expect(q).toContain("if (await payoutAccountWasCleared(err)) return { ...NO_PAYOUT_ACCOUNT, cleared: true };");
    expect(code("src/components/PayoutSetupForm.tsx")).toMatch(/\{status\?\.cleared && <p data-payout-cleared=""[^]*?wordInLang\("mny\.ps\.cleared"/);
    expect(enMoneyPages["mny.ps.cleared"]).toBe("Set up payouts again to get paid. Your earlier payout account can no longer be used.");
    expect(esMoneyPages["mny.ps.cleared"]).not.toBe(enMoneyPages["mny.ps.cleared"]);
  });
});
