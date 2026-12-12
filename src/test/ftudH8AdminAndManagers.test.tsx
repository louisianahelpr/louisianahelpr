/**
 * FTUD-59 / 60 / 61 / 62 / 63 (first-time-user Declutter audit 12-11, admin side and managers). The SQL behind the
 * reads and the End write is proven in src/test/pglite/declutterAdminShippingAndManagersFtudH8.pglite.mjs.
 *   59: after a decision on a failed-check sale, the Problems card asks "Lift this seller's payout hold now?" and lifts
 *       it through admin_release_payout_hold; it says whether other sales still wait on a check.
 *   60: the Declutter rail number counts "Sales waiting on a check" (real accounts only, not those already in Problems).
 *   61: the claims card lists lost or damaged shipped orders with "Record claim" (fills the form), says where to file,
 *       how to send the money (with the seller's Stripe account link) and what to do for a deleted seller.
 *   62: Problems and Find an order show carrier, linked tracking, latest scan, ship-by and delivered; in-transit no
 *       longer reads "Paid, not handed over yet"; a Shipping trouble card lists stuck parcels.
 *   63: the member page has a Managers section with End; order rows show the manager and their share.
 *
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | if (isCheckProblem(row) && row.detail?.seller_id) onCheckDecided?.( | if (false) onCheckDecided?.(
 * @mutate src/components/admin/settings/DeclutterCheckHoldPrompt.tsx | unwrap(await supabase.rpc("admin_release_payout_hold", { p_helper_id: sellerId })); | void sellerId;
 * @mutate src/components/admin/adminRailBadges.ts | + (flagged.data ?? 0); | ;
 * @mutate src/components/admin/settings/DeclutterShippingClaimsCard.tsx | <Button variant="outline" size="sm" onClick={() => onPick(o.order_id)}>Record claim</Button> | <Button variant="outline" size="sm">Record claim</Button>
 * @mutate src/components/admin/settings/DeclutterShipmentFacts.tsx | <a href={uspsTrackingUrl(code)} | <a href=""
 * @mutate src/components/admin/settings/DeclutterOrderLookupCard.tsx | {shippedStatusWords(o.status, o.handover, x) ?? STATUS[o.status] ?? o.status} | {STATUS[o.status] ?? o.status}
 * @mutate src/components/admin/userDetail/ActionsTab.tsx |       <DeclutterManagers userId={viewProfile.user_id} /> |
 * @mutate src/components/admin/userDetail/DeclutterManagers.tsx |       await endManagerGrant(grantId, why); |       void why;
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

const state = {
  rpc: [] as [string, unknown][],
  answers: {} as Record<string, { data: unknown; error: unknown }>,
  holds: [] as { helper_id: string; reason: string }[],
  profiles: [] as Record<string, unknown>[],
};
vi.mock("@/components/admin/seedRows", async (orig) => ({ ...(await orig<typeof import("@/components/admin/seedRows")>()), withoutTestPeople: async <T,>(rows: T[]) => rows }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (fn: string, args: unknown) => {
      state.rpc.push([fn, args]);
      return state.answers[fn] ?? { data: [], error: null };
    },
    from: (table: string) => ({
      select: () => ({
        eq: async () => ({ data: table === "payout_holds" ? state.holds : [], error: null }),
        in: async () => ({ data: state.profiles, error: null }),
      }),
    }),
    functions: { invoke: async () => ({ data: { ok: true }, error: null }) },
  },
}));
const toast = vi.fn();
const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign((...a: unknown[]) => toast(...a), { error: (...a: unknown[]) => toastError(...a), success: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: (...a: unknown[]) => toast(...a) }));

import { CheckHoldPrompt } from "@/components/admin/settings/DeclutterCheckHoldPrompt";
import { DeclutterShippingClaimsCard } from "@/components/admin/settings/DeclutterShippingClaimsCard";
import { ManagerShare, ShipmentFacts, shippedStatusWords } from "@/components/admin/settings/DeclutterShipmentFacts";
import { DeclutterShippingTroubleCard } from "@/components/admin/settings/DeclutterShippingTroubleCard";
import { DeclutterManagers } from "@/components/admin/userDetail/DeclutterManagers";
import type { AdminOrderExtras } from "@/lib/declutter/adminShipping";

const code = (p: string) => blankComments(readFileSync(resolve(__dirname, "../..", p), "utf8"));
const wrap = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const ORDER = "aaaaaaaa-0000-4000-8000-0000000000aa";
beforeEach(() => {
  state.rpc = [];
  state.answers = {};
  state.holds = [];
  state.profiles = [];
  toast.mockReset();
  toastError.mockReset();
});

describe("FTUD-59: lifting a failed-check seller's hold after the decision", () => {
  it("asks to lift the hold, says it was the last sale, and lifts it", async () => {
    state.holds = [{ helper_id: "s1", reason: "Declutter: the automatic check flagged Lamp" }];
    state.answers.declutter_admin_flagged_sales = { data: [], error: null };
    state.answers.admin_release_payout_hold = { data: true, error: null };
    const done = vi.fn();
    wrap(<CheckHoldPrompt sellerId="s1" sellerName="Sam" onDone={done} />);
    expect(await screen.findByText("Lift Sam's payout hold now?")).toBeTruthy();
    expect(screen.getByText(/That was their last sale waiting on a check/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Lift the hold" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(state.rpc.some(([fn, a]) => fn === "admin_release_payout_hold" && (a as { p_helper_id: string }).p_helper_id === "s1")).toBe(true);
  });
  it("says how many other sales still wait, and keeps it on when asked", async () => {
    state.holds = [{ helper_id: "s1", reason: "x" }];
    state.answers.declutter_admin_flagged_sales = { data: [{ seller_id: "s1" }, { seller_id: "s1" }, { seller_id: "other" }], error: null };
    const done = vi.fn();
    wrap(<CheckHoldPrompt sellerId="s1" sellerName="Sam" onDone={done} />);
    expect(await screen.findByText(/They still have 2 sales waiting on a check/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep it on" }));
    expect(done).toHaveBeenCalled();
    expect(state.rpc.some(([fn]) => fn === "admin_release_payout_hold")).toBe(false);
  });
  it("the Problems card opens the prompt after any decision on a check problem", () => {
    const src = code("src/components/admin/settings/DeclutterProblemsCard.tsx");
    expect(src).toContain("if (isCheckProblem(row) && row.detail?.seller_id) onCheckDecided?.(");
    expect(src).toContain("<CheckHoldPrompt sellerId={holdAsk.sellerId}");
    expect(src).not.toContain("Lift it in Payouts, Other payout holds, once you're done.");
  });
});

describe("FTUD-60: the Declutter rail number counts sales waiting on a check", () => {
  it("reads the flagged sales (real accounts only) under the card's prefix and adds those not already in Problems", () => {
    const rail = code("src/components/admin/adminRailBadges.ts");
    const hook = rail.slice(rail.indexOf("function useDeclutterQueueCount("), rail.indexOf("function useShopsQueueCount("));
    expect(hook).toContain('queryKey: ["declutter", "admin-flagged-sales", "rail-count"]');
    expect(hook).toContain("m.fetchFlaggedSales(false)");
    expect(hook).toContain("filter((s) => !s.problem_open)");
    expect(hook).toContain("+ (flagged.data ?? 0);");
  });
});

describe("FTUD-61: the shipping claims card can be worked by a new admin", () => {
  it("lists lost or damaged orders, and Record claim fills the order id", async () => {
    state.answers.declutter_admin_claimable_orders = {
      data: [{ order_id: ORDER, items: "Oak lamp", seller_id: "s1", seller_name: "Sam", total_cents: 2400, refunded_at: "2026-12-01T12:00:00Z", problem_reason: "not_received", tracking_code: "9400111" }],
      error: null,
    };
    wrap(<DeclutterShippingClaimsCard />);
    expect(await screen.findByText("Oak lamp")).toBeTruthy();
    expect(screen.getByText(/Lost in the mail/)).toBeTruthy();
    expect(screen.getByText(/sign in to EasyPost at easypost.com/)).toBeTruthy();
    fireEvent.click(within(screen.getByTestId("ship-claimable-orders")).getByRole("button", { name: "Record claim" }));
    await waitFor(() => expect((screen.getByLabelText("Order id") as HTMLInputElement).value).toBe(ORDER));
  });
  it("says how to send it, links the seller's Stripe account, and what to do for a deleted seller", async () => {
    state.answers.declutter_admin_ship_claims_due = {
      data: [
        { claim_id: "c1", order_id: ORDER, seller_id: "s1", claim_ref: "CLM-1", seller_due_cents: 1850, created_at: "2026-11-03T12:00:00Z" },
        { claim_id: "c2", order_id: ORDER, seller_id: "gone", claim_ref: "CLM-2", seller_due_cents: 900, created_at: "2026-11-03T12:00:00Z" },
      ],
      error: null,
    };
    state.profiles = [{ user_id: "s1", full_name: "Dana Seller", stripe_account_id: "acct_123" }];
    wrap(<DeclutterShippingClaimsCard />);
    expect(await screen.findByText("How to send it")).toBeTruthy();
    const link = screen.getByText("Dana Seller's Stripe account").closest("a");
    expect(link?.getAttribute("href")).toBe("https://dashboard.stripe.com/connect/accounts/acct_123");
    expect(screen.getByText(/Send a transfer of \$18.50/)).toBeTruthy();
    expect(screen.getByText(/This seller deleted their account, so there's nowhere to send it/)).toBeTruthy();
  });
});

const X: AdminOrderExtras = {
  order_id: ORDER, service: "usps_ground_advantage", tracking_code: "9400111", tracking_status: "in_transit", label_state: "bought",
  accepted_at: "2026-12-02T12:00:00Z", delivered_at: null, last_update_at: "2026-12-03T12:00:00Z", ship_by: "2026-12-04T05:59:59Z",
  manager_id: "m1", manager_name: "Mona", manager_share_cents: 500,
};

describe("FTUD-62: tracking and delivery proof on admin screens", () => {
  it("shows carrier, linked tracking, the latest scan, ship-by and delivered", () => {
    render(<ShipmentFacts handover="ship" x={X} />);
    expect(screen.getByText("Carrier: USPS Ground Advantage")).toBeTruthy();
    expect(screen.getByText("9400111").closest("a")?.getAttribute("href")).toBe("https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111");
    expect(screen.getByText(/Latest scan: In the mail, updated/)).toBeTruthy();
    expect(screen.getByText(/Ship by:/)).toBeTruthy();
    expect(screen.getByText("Not delivered yet")).toBeTruthy();
  });
  it("an in-transit order no longer reads 'Paid, not handed over yet'", () => {
    expect(shippedStatusWords("paid", "ship", X)).toBe("Paid, in the mail");
    expect(shippedStatusWords("paid", "ship", { ...X, delivered_at: "2026-12-05T12:00:00Z" })).toBe("Paid, delivered by the carrier");
    expect(shippedStatusWords("paid", "porch", X)).toBeNull();
    const lookup = code("src/components/admin/settings/DeclutterOrderLookupCard.tsx");
    expect(lookup).toContain("<ShipmentFacts handover={o.handover} x={x} />");
    expect(lookup).toContain("{shippedStatusWords(o.status, o.handover, x) ?? STATUS[o.status] ?? o.status}");
    expect(code("src/components/admin/settings/DeclutterProblemsCard.tsx")).toContain('<ShipmentFacts handover={row.detail?.handover ?? ""} x={x} />');
  });
  it("the Shipping trouble card lists stuck parcels and sits on Admin > Declutter", async () => {
    state.answers.declutter_admin_shipping_trouble = {
      data: [{ order_id: ORDER, trouble: "ship_by_missed", since: "2026-12-04T05:59:59Z", items: "Oak lamp", seller_id: "s1", seller_name: "Sam", tracking_code: null, tracking_status: null }],
      error: null,
    };
    wrap(<DeclutterShippingTroubleCard />);
    expect(await screen.findByText("Not shipped by the ship-by time")).toBeTruthy();
    expect(screen.getByText(`Open order ${ORDER.slice(0, 8)}`).getAttribute("href")).toBe(`/admin?view=declutter&find=${ORDER}`);
    expect(code("src/components/admin/AdminDeclutter.tsx")).toContain("<DeclutterShippingTroubleCard includeTest={showTest} />");
  });
});

describe("FTUD-63: Declutter managers on admin screens", () => {
  it("order rows show the manager and their share", () => {
    const { container } = render(<ManagerShare x={X} />);
    expect(screen.getByText("Mona").closest("a")?.getAttribute("href")).toBe("/admin?view=people&user=m1");
    expect(container.textContent).toBe("Manager: Mona gets $5 of this sale.");
  });
  it("the member page lists grants and ends one with a reason", async () => {
    state.answers.declutter_admin_member_managers = {
      data: [{ grant_id: "g1", role: "managed_by", other_id: "m1", other_name: "Mona", status: "active", share_type: "percent", share_pct: 20, share_cents: null, since: "2026-12-01T12:00:00Z", ended_at: null }],
      error: null,
    };
    state.answers.declutter_admin_end_manager_grant = { data: "ended", error: null };
    wrap(<DeclutterManagers userId="u1" />);
    expect(await screen.findByText("Mona")).toBeTruthy();
    expect(screen.getByText(/Active · 20% of each sale · since/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    fireEvent.click(screen.getByRole("button", { name: "End it" }));
    expect(toastError).toHaveBeenCalledWith("Say why you're ending it first.");
    fireEvent.change(screen.getByLabelText("Why you're ending it"), { target: { value: "Kept the money" } });
    fireEvent.click(screen.getByRole("button", { name: "End it" }));
    await waitFor(() => expect(state.rpc.some(([fn, a]) => fn === "declutter_admin_end_manager_grant" && (a as { p_reason: string }).p_reason === "Kept the money")).toBe(true));
    expect(code("src/components/admin/userDetail/ActionsTab.tsx")).toContain("<DeclutterManagers userId={viewProfile.user_id} />");
  });
});
