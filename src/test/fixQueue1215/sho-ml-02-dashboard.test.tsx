/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15): the Shop tab (ShopDashboardView). One case per finding.
 * Red before: each @mutate below puts that line back as it was on origin/main 8f25f17911, measured by running this file.
 *
 * SHO-077: accepting the first order did not ask the payout-row answers again (60 s staleTime).
 * SHO-104 (12-16): the strikes read joins the dashboard gate.
 * @mutate src/components/shops/ShopDashboardView.tsx | !payoutSettled \|\| requestsFirstRead \|\| strikesFirstRead \|\| (orderIds | !payoutSettled \|\| (orderIds
 * SHO-239 (12-16): the accept dialog names the ready date and says "Your price", not a paid promise.
 * @mutate src/components/shops/ShopDashboardView.tsx | , date: readyDateText(accepting.ready_date) }), | , date: "the date" }),
 * @mutate src/components/shops/ShopDashboardView.tsx |         void qc.invalidateQueries({ queryKey: queryKeys.activity.payoutSetupHire(user.id) }); |         void 0;
 * SHO-084: the accept dialog never said where the money goes with no payout account; the row read "Finish setting up".
 * @mutate src/components/shops/ShopDashboardView.tsx |                 payoutsOff ? t("shb.dash.acceptPayoutSetup") : null, |                 null,
 * @mutate src/components/shops/ShopPayoutRow.tsx |       setupWords={{ lead: t("shb.payout.rowLead"), rest: t("shb.payout.rowRest"), action: t("shb.payout.rowAction") }} |
 * SHO-090: at the strike limit Accept stayed on and could only fail.
 * @mutate src/components/shops/ShopDashboardView.tsx |                       {!paused && !strikeBlocked && ( |                       {!paused && (
 * SHO-091: "you get {amount}" with no word of the setup fee or an owed card cost.
 * @mutate src/components/shops/ShopDashboardView.tsx |                 setupFeeDue ? t("shb.dash.welcomeSetupFee", { fee: `$${formatPriceExact(setupFeeCents / 100)}` }) : null, |                 null,
 * SHO-094: the Stripe status edge call ran for every owner, owed or not.
 * @mutate src/components/shops/ShopPayoutRow.tsx |   if (setupBlock !== null) return null;\n  return <ShopPayoutRowOffered setupPaused={setupBlock === "paused"} />; |   useStripeConnectStatus();\n  if (setupBlock !== null) return null;\n  return <ShopPayoutRowOffered setupPaused={setupBlock === "paused"} />;
 * SHO-098: "Needs you · 0" over an empty group.
 * @mutate src/components/shops/ShopDashboardView.tsx | count: n > 0 ? n : undefined }); | count: n });
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopOrder } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} })); // SHO-267: the Shops live refresh opens no channel here
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u2" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u2" }, profile: {}, isLoading: false }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
const hire = vi.hoisted(() => ({ allowed: false }));
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({
  usePayoutSetupHireAllowed: () => hire.allowed,
  usePayoutSetupHireStatus: () => ({ allowed: hire.allowed, settled: true }),
}));
const fee = vi.hoisted(() => ({ due: true }));
vi.mock("@/hooks/useSellerSetupFeeDue", () => ({ useSellerSetupFeeDue: () => ({ due: fee.due, cents: 200 }) }));
const connect = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/hooks/useStripeConnectStatus", () => ({
  useStripeConnectStatus: () => { connect.calls++; return { payoutPrompt: { kind: "setup" }, refetchStatus: () => undefined }; },
}));
const strikes = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock("@/lib/shops/strikes", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/strikes")>()), fetchMyShopStrikes: async () => strikes.rows }));
vi.mock("@/lib/shops/api", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/api")>()), fetchMyShopId: async () => "s1" }));
const orders = vi.hoisted(() => ({
  fetchShopOrders: vi.fn(), acceptOrder: vi.fn(), fetchShopOrderBuyerNames: vi.fn(async () => ({}) as Record<string, string>),
  fetchCancelPolicy: vi.fn(async () => "until_accept"), fetchReadyTapCancel: vi.fn(async () => "never_shortens"), fetchCustomOrders: vi.fn(async () => "off"),
}));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
vi.mock("@/lib/shops/customRequests", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/customRequests")>()), fetchMyCustomRequests: async () => [] }));
vi.mock("@/lib/shops/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/handover")>()),
  fetchHandoverMode: async () => "in_person", fetchHandovers: async () => new Map(), fetchMyShopPayouts: async () => [],
}));
vi.mock("./ShopDashboardProducts", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopDashboardProducts", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopSetupCard", () => ({ default: () => null, ShopSetupCard: () => null }));
vi.mock("@/components/shops/ShopDeliveryPicker", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopDailyCap", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopPauseRow", () => ({ default: () => null, ShopPauseRow: () => null }));

import ShopDashboardView from "@/components/shops/ShopDashboardView";
import { queryKeys } from "@/lib/queryKeys";

const held = (over: Partial<ShopOrder> = {}): ShopOrder => ({
  id: "o1", buyer_id: "u1", seller_id: "u2", shop_id: "s1", status: "held", close_reason: null, ready_date: "2026-12-23",
  cancel_policy: "until_accept", ready_tap_cancel: "from_day_before", note: "", decline_reason: null, items_cents: 2000, premium_cents: 170, tax_cents: 0,
  total_cents: 2170, created_at: "2026-12-15T10:00:00Z", held_at: "2026-12-15T10:00:00Z",
  accept_by: new Date(Date.now() + 5 * 3_600_000).toISOString(), accepted_at: null, captured_at: null, closed_at: null, handover_mode: "in_person", handed_over_at: null,
  fulfillment: "pickup",
  shop_order_lines: [{ id: "l1", item_id: "i1", title: "Candle", kind: "made", unit_cents: 1000, quantity: 2, line_cents: 2000 }],
  shops: { name: "Bayou Bakes" }, ...over,
} as ShopOrder);

let qc: QueryClient;
function renderDash() {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><ShopDashboardView /></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  hire.allowed = false;
  fee.due = true;
  connect.calls = 0;
  strikes.rows = [];
  orders.fetchShopOrders.mockResolvedValue([held()]);
  orders.acceptOrder.mockResolvedValue({ charged: true });
});

describe("the Shop tab, lane 02", () => {
  it("SHO-091 / SHO-084: the accept dialog says what is paid, the first-payout fee, an owed card cost and where to add payouts", async () => {
    renderDash();
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    const dialog = await screen.findByRole("alertdialog").catch(() => screen.findByRole("dialog"));
    const text = dialog.textContent ?? "";
    expect(text).toContain("Your price for it is $20.00.");
    // SHO-239 (12-16): the ready date is named, never "the date".
    expect(text).toContain("Only accept if you can have it ready by Wed, December 23.");
    expect(text).not.toMatch(/ready on the date|you're paid/);
    expect(text).toContain("A one-time $2 setup fee comes out of your first payout.");
    expect(text).toContain("If you owe a card cost from an earlier cancel, it comes out first.");
    expect(text).toContain("To get this money, add your payout account afterward.");
  });

  it("SHO-084: with payouts known to work, no payout line", async () => {
    hire.allowed = true;
    renderDash();
    qc.setQueryData(queryKeys.payoutSetup.status("u2"), { payouts_enabled: true });
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    const dialog = await screen.findByRole("alertdialog").catch(() => screen.findByRole("dialog"));
    expect(dialog.textContent).not.toContain("add your payout account");
  });

  it("SHO-077: accepting asks the payout-row answers again at once", async () => {
    renderDash();
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    const spy = vi.spyOn(qc, "invalidateQueries");
    fireEvent.click(await screen.findByRole("button", { name: "Accept and charge" }));
    await waitFor(() => expect(orders.acceptOrder).toHaveBeenCalledWith("o1"));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.activity.payoutSetupHire("u2") }));
    expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.payoutSetup.status("u2") });
  });

  it("SHO-090: at the strike limit Accept is not offered; Decline and one line are", async () => {
    strikes.rows = [1, 2, 3].map((i) => ({ id: `k${i}`, reason: "shop_cancelled", expires_at: "2027-01-10T00:00:00Z", member_note: null }));
    renderDash();
    expect(await screen.findByTestId("shop-strikes-held-order")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Decline" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("SHO-094 / SHO-084: no Stripe status read for an owner nobody owes; once owed, the row says money is waiting", async () => {
    const first = renderDash();
    await screen.findByRole("button", { name: "Accept" });
    expect(connect.calls).toBe(0);
    first.unmount();
    hire.allowed = true;
    renderDash();
    expect((await screen.findByText("Money from a sale is waiting.")).closest("button")?.textContent).toMatch(/Add your payout account so we can send it\..*Add/);
    expect(connect.calls).toBeGreaterThan(0);
  });

  it("SHO-098: an empty group's head has no '· 0'", async () => {
    orders.fetchShopOrders.mockResolvedValue([]);
    renderDash();
    const head = await screen.findByRole("heading", { name: /^Needs you/ }).catch(() => null);
    const heads = head ? [head] : (await screen.findAllByRole("heading")).filter((h) => h.hasAttribute("data-shop-section-head"));
    expect(heads.length).toBeGreaterThan(0);
    for (const h of heads) expect(h.textContent).not.toMatch(/·\s*0$/);
    void within;
  });
});

describe("SHO-104 (12-16): the strikes note paints with the orders", () => {
  it("while the strikes read is out, the dashboard keeps its loading frame; then the note and the orders come together", async () => {
    let release: (rows: unknown[]) => void = () => {};
    strikes.rows = [{ id: "k1", reason: "shop_cancelled", expires_at: "2027-01-10T00:00:00Z", member_note: null }];
    const gate = new Promise<unknown[]>((r) => { release = r; });
    const lib = await import("@/lib/shops/strikes");
    const spy = vi.spyOn(lib, "fetchMyShopStrikes").mockImplementation(() => gate as never);
    renderDash();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("shop-order-card")).toBeNull();
    expect(screen.queryByTestId("shop-my-strikes")).toBeNull();
    release(strikes.rows);
    expect(await screen.findByTestId("shop-my-strikes")).toBeTruthy();
    expect(screen.getAllByTestId("shop-order-card").length).toBeGreaterThan(0);
    spy.mockRestore();
  });
});
