/**
 * Fix queue 1203, packet Q4-32 (Declutter seller payouts), the screen and lib half.
 * The stripe-connect half (connect=success|refresh on every Account Link) is q4-32.edge.test.ts.
 *
 * FTU-0670 / DEC-291 / FTU-1346 / FTU-1447: the "back from Stripe" line sits at the top of Money (ConnectReturnBanner),
 *   says what happened in plain words, and its retry line names the real button.
 * DEC-292: a Declutter sale's "set up" fix scrolls Money to the payout account instead of linking to the page it is on.
 * DEC-276: a sale older than the cart's 30 days is not a link to Selling (it said "may belong to another account").
 * DEC-277: Selling's payout words read payoutWentOut, and name held and stopped payouts.
 * FTU-1447: a payout setup started from the job card or "You're hired" sends Stripe's return to Money, where that line is.
 * DEC-285: a status check that cleared a dead account comes back marked cleared, and the payout card says why.
 *
 * @mutate src/components/profile/EarningsTab.tsx |       <ConnectReturnBanner /> |
 * @mutate src/components/profile/earningsTab/DeclutterSalesEarned.tsx | <InlineTextButton onClick={onSetUp} | <InlineTextButton onClick={() => {}}
 * @mutate src/lib/declutter/salePayouts.ts |   return Number.isFinite(at) && at > nowMs - SELLING_CART_DAYS * 86_400_000; |   return Number.isFinite(at);
 * @mutate src/lib/declutter/salePayouts.ts |     if (l.created_at) newest.set(l.order_id, l.created_at); |
 * @mutate src/lib/declutter/soldPayout.ts |   if (payoutWentOut(payout.status)) { |   if (payout.status === "succeeded") {
 * @mutate src/lib/declutter/soldPayout.ts |     case "held_for_review":\n      return t("decl.pay.onHold"); |
 * @mutate src/lib/declutter/soldPayout.ts | (payout.attempts ?? 0) >= PAYOUT_TRIES) return t("decl.pay.stopped"); | (payout.attempts ?? 0) > 999) return t("decl.pay.stopped");
 * @mutate src/lib/declutter/soldPayout.ts | return t(wait.needsBank ? "decl.pay.needsBank" : "decl.pay.pending"); | return t("decl.pay.pending");
 * @mutate src/lib/declutter/soldPayout.ts | return t(wait.sellerSaid ? "decl.pay.after48" : "decl.pay.after24"); | return t("decl.pay.after24");
 * @mutate src/components/declutter/useSoldPayouts.ts |   const needsBank = !!profile && !setupPaused && !payoutAccountReady(profile); |   const needsBank = false;
 * @mutate src/components/declutter/useSoldPayouts.ts | (q.data?.seller_confirmed_at ? [q.data.order_id] : []) | ([] as string[])
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx | tradedFor.get(item.id) ?? null, waitOf(item.id)); | tradedFor.get(item.id) ?? null);
 * @mutate src/hooks/useStartPayoutSetup.ts | return_url: getMoneyReturnUrl(), | return_url: window.location.href,
 * @mutate src/components/AwardGateDialog.tsx | return_url: getMoneyReturnUrl(), collect | return_url: window.location.href, collect
 * @mutate src/lib/authRedirects.ts | const MONEY_PATH = "/profile?tab=earnings"; | const MONEY_PATH = "/jobs";
 * @mutate src/lib/payoutSetupQueries.ts | return { ...NO_PAYOUT_ACCOUNT, cleared: true }; | return NO_PAYOUT_ACCOUNT;
 * @mutate src/lib/payoutSetupQueries.ts |     if (status && !status.connected && clearedFor.has(viewerOf(ctx))) return { ...status, cleared: true }; |
 * @mutate src/lib/payoutSetupQueries.ts |         clearedFor.add(viewer); |
 * @mutate src/lib/payoutSetupQueries.ts |           old && !old.connected ? { ...old, cleared: true } : old); |           old);
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

const hooks = vi.hoisted(() => ({ ready: false, paused: false, declutter: false, profile: { stripe_account_id: null } as Record<string, unknown> }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: hooks.profile, isLoading: false }) }));
vi.mock("@/lib/payoutAccountReady", () => ({ payoutAccountReady: () => hooks.ready }));
vi.mock("@/hooks/usePayoutChecking", async (orig) => ({ ...(await orig<object>()), usePayoutChecking: () => false }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => hooks.paused, usePayoutSetupBlock: () => (hooks.paused ? "paused" : null) }));
vi.mock("@/lib/payoutAfterHireSwitch", () => ({ usePayoutAfterHireOn: () => true, payoutAfterHireOn: () => true }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => (k === "declutter" ? hooks.declutter : false) }));
const invokeMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invokeMock(...a) } } }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => undefined) }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: { PayoutSetupStarted: "payout_setup_started" } }));
vi.mock("@/lib/authRedirects", () => ({
  getPublicReturnUrl: () => "https://www.louisianahelpr.com/jobs",
  getMoneyReturnUrl: () => "https://www.louisianahelpr.com/profile?tab=earnings",
}));
const handoverMocks = vi.hoisted(() => ({ handover: vi.fn(), payouts: vi.fn() }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyHandover: (id: string) => handoverMocks.handover(id),
  fetchMyPayouts: (id: string) => handoverMocks.payouts(id),
}));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { ConnectReturnBanner } from "@/components/profile/earningsTab/ConnectReturnBanner";
import { DeclutterSalesEarned } from "@/components/profile/earningsTab/DeclutterSalesEarned";
import { saleOpensOnSelling, SELLING_CART_DAYS, type SalePayout } from "@/lib/declutter/salePayouts";
import { soldPayoutWords } from "@/lib/declutter/soldPayout";
import { PAYOUT_TRIES } from "@/lib/declutter/payoutWords";
import { fetchPayoutMethods, fetchPayoutStatus } from "@/lib/payoutSetupQueries";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useSoldPayouts } from "@/components/declutter/useSoldPayouts";
import type { DeclutterItem } from "@/lib/declutter/api";
import { queryKeys } from "@/lib/queryKeys";
import { HiredPayoutSetupDialog } from "@/components/payouts/HiredPayoutSetupDialog";
import { PayoutSetupJobNotice } from "@/components/payouts/PayoutSetupJobNotice";
import { AwardGateDialog } from "@/components/AwardGateDialog";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { t } from "@/lib/i18n/language";

const code = (p: string) => blankComments(readFileSync(p, "utf8"));
const NO_AI = /—|seamless|effortless|elevate|unlock|empower|journey/i;

beforeEach(() => {
  hooks.ready = false;
  hooks.paused = false;
  hooks.declutter = false;
  hooks.profile = { stripe_account_id: null };
  invokeMock.mockReset();
  invokeMock.mockResolvedValue({ data: { url: "https://connect.stripe.test/onboard" }, error: null });
});
afterEach(() => cleanup());

const onboardBodies = () => invokeMock.mock.calls.filter(([fn]) => fn === "stripe-connect").map(([, o]) => (o as { body: Record<string, unknown> }).body);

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
    expect(line).not.toMatch(/Add your bank/);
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

  it("FTU-1447: the job card and 'You're hired' send Stripe's return to Money, not the /jobs page they were opened on", async () => {
    render(<PayoutSetupJobNotice amountLabel="$40" />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Add your bank/ })); });
    cleanup();
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Add your bank/i })); });
    const urls = onboardBodies().map((b) => b.return_url);
    expect(urls).toEqual(["https://www.louisianahelpr.com/profile?tab=earnings", "https://www.louisianahelpr.com/profile?tab=earnings"]);
  });

  it("FTU-1447: the Helpr's accept-needs-setup dialog (AwardGateDialog) also sends Stripe's return to Money", async () => {
    render(<MemoryRouter><AwardGateDialog open onOpenChange={() => {}} reason="helper_payout_setup_incomplete" pendingMissing={["payout_setup"]} /></MemoryRouter>);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Add your bank/ })); });
    const bodies = onboardBodies();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toEqual(expect.objectContaining({ action: "onboard", return_url: "https://www.louisianahelpr.com/profile?tab=earnings" }));
  });

  // FTU-1465 (audit 12-25).
  // @mutate src/components/AwardGateDialog.tsx |     if (!pendingMissing && reason === "helper_unknown") { |     if (reason === null) {
  it("FTU-1465: when the account could not be checked, 'Open payout settings' opens them and starts nothing at Stripe", async () => {
    const Where = () => <output data-testid="at">{useLocation().pathname + useLocation().search}</output>;
    render(<MemoryRouter initialEntries={["/jobs"]}><AwardGateDialog open onOpenChange={() => {}} reason="helper_unknown" /><Where /></MemoryRouter>);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Open payout settings/ })); });
    expect(screen.getByTestId("at").textContent).toBe("/profile?tab=payment");
    expect(onboardBodies()).toHaveLength(0);
  });

  it("FTU-1447: getMoneyReturnUrl is Money on this site's own origin (web), and the NB-001 tagged site URL in the app", async () => {
    const real = await vi.importActual<typeof import("@/lib/authRedirects")>("@/lib/authRedirects");
    // eslint-disable-next-line no-restricted-syntax -- the expected value of a test assertion; it never leaves the device.
    expect(real.getMoneyReturnUrl()).toBe(`${window.location.origin}/profile?tab=earnings`);
    const loc = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...loc, protocol: "capacitor:", origin: "capacitor://localhost", pathname: "/jobs", search: "" } });
    try {
      const native = new URL(real.getMoneyReturnUrl());
      expect(native.origin).toBe("https://www.louisianahelpr.com");
      expect(native.pathname).toBe("/profile");
      expect(native.searchParams.get("tab")).toBe("earnings");
      expect(native.searchParams.get("native")).toBe("1");
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: loc });
    }
  });

  it("FTU-1447: an expired link (stripe-connect adds connect=refresh to that Money URL) shows the refresh line there and drops the param", () => {
    render(<MemoryRouter initialEntries={["/profile?tab=earnings&connect=refresh"]}><ConnectReturnBanner /><Where /></MemoryRouter>);
    expect(document.querySelector("[data-connect-return='refresh']")?.textContent).toBe(enMoneyPages["mny.back.refresh"]);
    expect(screen.getByTestId("where").textContent).toBe("?tab=earnings");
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
  it("DEC-277: a waiting payout with no bank on file says to add the bank, not 'once the sale is final'", () => {
    const p = { status: "pending" as const, executed_at: null, attempts: 0 };
    expect(soldPayoutWords("completed", 4000, p, day, false, { needsBank: true })).toBe("Add your bank to get this payout");
    expect(soldPayoutWords("completed", 4000, p, day, false, { needsBank: false })).toBe(t("decl.pay.pending"));
    // A failed or stopped payout keeps its own words; a free item still says nothing.
    expect(soldPayoutWords("completed", 4000, { ...p, attempts: PAYOUT_TRIES }, day, false, { needsBank: true })).toBe("Payout stopped. Message Support");
    expect(soldPayoutWords("completed", 0, p, day, false, { needsBank: true })).toBeNull();
  });
  it("DEC-277: a sale the seller marked handed over, with the buyer silent, reads about 48 hours, not 24", () => {
    expect(soldPayoutWords("sold", 4000, null, day, false, { sellerSaid: true })).toBe("Paid in about 48 hours if the buyer says nothing");
    expect(soldPayoutWords("sold", 4000, null, day, false, {})).toBe(t("decl.pay.after24"));
    // An open problem still wins: the money is held.
    expect(soldPayoutWords("sold", 4000, null, day, true, { sellerSaid: true })).toBe(t("decl.pay.held"));
    for (const k of ["decl.pay.needsBank", "decl.pay.after48"] as const) {
      expect(enDeclutter[k]).not.toMatch(NO_AI);
      expect(esDeclutter[k]).toBeTruthy();
      expect(esDeclutter[k]).not.toBe(enDeclutter[k]);
    }
  });
  it("DEC-277: Selling reads the bank and the seller's tap from the card's own sources, and passes them to the row", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    handoverMocks.payouts.mockResolvedValue([]);
    handoverMocks.handover.mockImplementation(async (id: string) => ({ order_id: id, seller_confirmed_at: id === "o-said" ? "2026-12-04T10:00:00Z" : null }));
    const items = [
      { id: "i-said", status: "sold", current_price_cents: 4000 },
      { id: "i-wait", status: "sold", current_price_cents: 4000 },
      { id: "i-free", status: "sold", current_price_cents: 0 },
    ] as DeclutterItem[];
    const sales = new Map([["i-said", { cents: 4000, orderId: "o-said" }], ["i-wait", { cents: 4000, orderId: "o-wait" }], ["i-free", { cents: 0, orderId: "o-free" }]]);
    hooks.profile = { stripe_account_id: null };
    hooks.ready = false;
    const { result } = renderHook(() => useSoldPayouts("u1", items, sales, true), { wrapper: wrap });
    await waitFor(() => expect(result.current.waitOf("i-said").sellerSaid).toBe(true));
    expect(result.current.waitOf("i-wait")).toEqual({ needsBank: true, sellerSaid: false });
    expect(handoverMocks.handover.mock.calls.map(([id]) => id).sort()).toEqual(["o-said", "o-wait"]);
    // A ready bank, or setup paused (nothing to add then), never says "Add your bank".
    hooks.ready = true;
    const ready = renderHook(() => useSoldPayouts("u1", items, sales, true), { wrapper: wrap });
    expect(ready.result.current.waitOf("i-wait").needsBank).toBe(false);
    hooks.ready = false;
    hooks.paused = true;
    const paused = renderHook(() => useSoldPayouts("u1", items, sales, true), { wrapper: wrap });
    expect(paused.result.current.waitOf("i-wait").needsBank).toBe(false);
    expect([code("src/components/declutter/DeclutterHomeView.tsx"), code("src/components/declutter/DeclutterMyListingsView.tsx")].join("\n")).toMatch(/listingNextStep\(item, [^;]*waitOf\(item\.id\)\);/);
    expect(code("src/components/declutter/listingStatusLine.ts")).toMatch(/soldPayoutWords\(item\.status, saleCents, payout, undefined, problemOpen, wait\)/);
  });
});

describe("DEC-285: the payout card says why setup is back after a clear", () => {
  it("DEC-285: the recoverable 409 comes back as no account, marked cleared; the card shows the sentence only then", () => {
    const q = code("src/lib/payoutSetupQueries.ts");
    expect(q).toMatch(/if \(await payoutAccountWasCleared\(err\)\) \{\s*clearedFor\.add\(viewerOf\(ctx\)\);\s*return \{ \.\.\.NO_PAYOUT_ACCOUNT, cleared: true \};/);
    expect(code("src/components/PayoutSetupForm.tsx")).toMatch(/\{status\?\.cleared && <p data-payout-cleared=""[^]*?wordInLang\("mny\.ps\.cleared"/);
    expect(enMoneyPages["mny.ps.cleared"]).toBe("Add your bank again to get paid. Your earlier payout account can no longer be used.");
    expect(esMoneyPages["mny.ps.cleared"]).not.toBe(enMoneyPages["mny.ps.cleared"]);
  });

  // The two reads run side by side; either can be the one stripe-connect answers with the clearing 409.
  const clearing409 = () => ({ context: new Response(JSON.stringify({ recoverable: true, error: "gone" }), { status: 409 }), message: "Edge Function returned a non-2xx status code" });
  const NO_ACCOUNT = { connected: false, details_submitted: false, payouts_enabled: false };
  const answer = (status: unknown, methods: unknown) => invokeMock.mockImplementation(async (_fn: string, o: { body: { action: string } }) =>
    (o.body.action === "status" ? status : methods));

  it("DEC-285: the methods read cleared it while the status read was still out: the status answer comes back marked cleared", async () => {
    const qc = new QueryClient();
    const viewer = "dec285-status-later";
    answer({ data: NO_ACCOUNT, error: null }, { data: null, error: clearing409() });
    expect(await fetchPayoutMethods({ queryKey: queryKeys.payoutSetup.methods(viewer), client: qc })).toEqual([]);
    expect(await fetchPayoutStatus({ queryKey: queryKeys.payoutSetup.status(viewer), client: qc })).toEqual({ ...NO_ACCOUNT, cleared: true });
  });

  it("DEC-285: the status answer was already cached when the methods read cleared it: the cached answer is marked cleared", async () => {
    const qc = new QueryClient();
    const viewer = "dec285-status-first";
    answer({ data: NO_ACCOUNT, error: null }, { data: null, error: clearing409() });
    const first = await fetchPayoutStatus({ queryKey: queryKeys.payoutSetup.status(viewer), client: qc });
    expect(first?.cleared).toBeUndefined();
    qc.setQueryData(queryKeys.payoutSetup.status(viewer), first);
    await fetchPayoutMethods({ queryKey: queryKeys.payoutSetup.methods(viewer), client: qc });
    expect(qc.getQueryData(queryKeys.payoutSetup.status(viewer))).toEqual({ ...NO_ACCOUNT, cleared: true });
  });

  it("DEC-285: no clear, no sentence: another viewer, or a connected account, is never marked", async () => {
    const qc = new QueryClient();
    answer({ data: NO_ACCOUNT, error: null }, { data: null, error: clearing409() });
    await fetchPayoutMethods({ queryKey: queryKeys.payoutSetup.methods("dec285-cleared"), client: qc });
    expect((await fetchPayoutStatus({ queryKey: queryKeys.payoutSetup.status("dec285-someone-else"), client: qc }))?.cleared).toBeUndefined();
    answer({ data: { ...NO_ACCOUNT, connected: true }, error: null }, { data: { methods: [] }, error: null });
    expect((await fetchPayoutStatus({ queryKey: queryKeys.payoutSetup.status("dec285-cleared"), client: qc }))?.cleared).toBeUndefined();
  });
});
