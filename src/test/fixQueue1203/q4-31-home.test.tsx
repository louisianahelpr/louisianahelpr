/**
 * Fix queue 12-03, packet Q4-31: FTU-0082 (Home's money strip and payout ask ignored Declutter sales). Its own file:
 * useHomeMoney needs the earnings and spend reads mocked, which q4-31.test.tsx does not.
 *
 * @mutate src/pages/home/homeDashboard/homeMoney.ts |   if (salesOn && profile && sales && sales.cents > 0 && !salesQ.isError) { |   if (false) {
 * @mutate src/pages/home/HomeDashboard.tsx |   const money = useHomeMoney(user, { withSales: true }); |   const money = useHomeMoney(user);
 * @mutate src/pages/home/homeDashboard/homeMoney.ts |   const salesHold = salesOn && hasPaidSale(cartQ.data) && salesQ.data === undefined && !salesQ.isError; |   const salesHold = false;
 * @mutate src/pages/home/homeDashboard/homeSalesToSend.ts | cart ? salesBeforeHandoverNet(cart, all, shares, owed, openProblems) : null, | null,
 * @mutate src/pages/home/homeDashboard/homeSalesToSend.ts | cart ? salesBeforeHandoverNet(cart, all, shares, owed, openProblems) : null, | cart ? salesBeforeHandoverNet(cart, all, [], [], openProblems) : null,
 * @mutate src/pages/home/homeDashboard/homeSalesToSend.ts |   const shareRead: Promise<OrderManagerShare[]> = managerOn && sellerPaid ? | const shareRead: Promise<OrderManagerShare[]> = false ?
 * @mutate src/pages/home/homeDashboard/homeMoney.ts | ...(sales.afterHandoverCents ? { afterHandoverCents: sales.afterHandoverCents } : {}) | ...{}
 * @mutate src/lib/declutter/payoutWords.ts |   return (r.status === "pending" \|\| r.status === "failed") && r.amount_cents > 0 && (r.attempts ?? 0) < PAYOUT_TRIES; |   return r.amount_cents > 0;
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { blankComments } from "../helpers/blankNonCode";

const st = vi.hoisted(() => ({
  payouts: [
    { order_id: "o1", amount_cents: 4000, status: "pending", attempts: 0, executed_at: null, title: "Oak chair", items: ["Oak chair"] },
    { order_id: "o2", amount_cents: 2500, status: "succeeded", attempts: 1, executed_at: "2026-11-30T12:00:00Z", title: "Lamp", items: ["Lamp"] },
    { order_id: "o3", amount_cents: 900, status: "failed", attempts: 12, executed_at: null, title: "Blue mug", items: ["Blue mug"] },
  ] as unknown[],
  spend: undefined as unknown,
  salesHang: false,
  salesFail: false,
  cart: [] as unknown[],
  cartFail: false,
  owed: [] as unknown[],
  shares: [] as unknown[],
  manager: false,
}));

// W-MONEY3: no sale here has an open problem (moneyToComeIsOneFigure.test.ts has the ones that do).
vi.mock("@/lib/declutter/openProblemOrders", () => ({ fetchOpenProblemOrders: async () => [], openProblemOrdersKey: ["declutter", "problems", "open-orders"] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { stripe_account_id: null, subscription_tier: "free" }, isLoading: false }) }));
vi.mock("@/hooks/useProfileTabData", () => ({ useProfileEarnings: () => ({ data: { jobs: [] }, isError: false }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useFirstPayoutFeeKnown: () => true }));
vi.mock("@/components/profile/earningsTab/usePosterSpendData", () => ({ usePosterSpendData: () => ({ data: st.spend, isError: false }) }));
vi.mock("@/lib/declutter/salePayouts", () => ({ fetchMyEarnedSalePayouts: async () => {
  if (st.salesHang) return new Promise(() => {});
  if (st.salesFail) throw new Error("read failed");
  return st.payouts;
}, salePayoutsKey: (u: string) => ["declutter", "sale-payouts", u] }));
// DEC-293 review: Home adds the paid sales not handed over yet from the same reads You › Money uses.
vi.mock("@/lib/declutter/myReads", () => ({ fetchMyCart: async () => { if (st.cartFail) throw new Error("cart read failed"); return st.cart; } }));
vi.mock("@/components/money/payoutProblems", () => ({ fetchFeesOwed: async () => st.owed }));
vi.mock("@/lib/declutter/managerMode", async (orig) => ({ ...(await orig<Record<string, unknown>>()), fetchOrderManagerShares: async () => st.shares }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k === "declutter" || (k === "declutter_manager" && st.manager) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => null, usePayoutSetupPaused: () => false }));

import { useHomeMoney } from "@/pages/home/homeDashboard/homeMoney";
import { fetchMyCart } from "@/lib/declutter/myReads";
import { HomeMoneyTiles } from "@/pages/home/homeDashboard/HomeMoneyTiles";

const ROOT = resolve(__dirname, "../../..");
const USER = { id: "u1" } as Parameters<typeof useHomeMoney>[0];

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
}
/**
 * Home as it runs: useHomeSummary reads ["declutter","my-cart"] on the same page (or my_badge_reads seeds it), and
 * useHomeMoney only watches that key (Q4-31 review), so these cases fill it the way Home's own cart read does.
 */
function useHomeWithCart(opts?: { withSales?: boolean }) {
  useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart });
  return useHomeMoney(USER, opts);
}

describe("fix queue 12-03 Q4-31 (Home)", () => {
  it("FTU-0082: a seller's unsent sale payout joins Home's Coming to you and the payout ask; sent or given-up ones do not", async () => {
    const { result } = renderHook(() => useHomeWithCart({ withSales: true }), { wrapper });
    await waitFor(() => expect(result.current.coming).not.toBeNull());
    const c = result.current.coming!;
    expect(c.cents).toBe(4000);
    expect(c.hasPayoutAccount).toBe(false);
    expect(c.sales?.titles).toEqual(["Oak chair"]);
    expect(c.sales?.count).toBe(1);
    // The tile names the sale and the plain state.
    render(<HomeMoneyTiles money={result.current} placement="main" />, { wrapper });
    expect(screen.getByText("$40.00")).toBeTruthy();
    expect(screen.getByText("From Oak chair. Kept for you until you add your bank.")).toBeTruthy();
    // Home's Needs you ask is built from money.coming without an account, so Home must ask for the sales.
    const home = blankComments(readFileSync(resolve(ROOT, "src/pages/home/HomeDashboard.tsx"), "utf8"));
    expect(home).toContain("useHomeMoney(user, { withSales: true })");
    expect(home).toContain("money.coming && !money.coming.hasPayoutAccount");
  });

  it("FTU-0082: without withSales (You › Money adds its own sales count) nothing is counted twice", async () => {
    const { result } = renderHook(() => useHomeMoney(USER), { wrapper });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.coming).toBeNull();
  });

  it("FTU-0082: a seller's Home stays pending until the sales read answers; a member with no sale is never held by it; a failed sales read does not hold it", async () => {
    st.spend = { jobs: [], refunds: [], gifts: [], tips: [], blockFees: [] };
    const sold = { line_id: "l7", item_id: "i7", item_title: "Pine dresser", my_side: "seller", seller_id: "u1", price_cents: 6000, status: "paid",
      checkout_by: "2026-11-28", order_id: "o7", order_status: "handed_over", handover: "porch", premium_cents: null, total_cents: null, porch_ok: true };
    try {
      st.salesHang = true;
      st.cart = [sold];
      const a = renderHook(() => useHomeWithCart({ withSales: true }), { wrapper });
      await new Promise((r) => setTimeout(r, 50));
      expect(a.result.current.pending).toBe(true);
      a.unmount();
      // Q4-31 review: no paid sale of their own in the cart (a buyer, or someone who never sold): the hanging sales read
      // does not hold Home's Next up and money strip.
      st.cart = [{ ...sold, my_side: "buyer", seller_id: "s9" }];
      const n = renderHook(() => useHomeWithCart({ withSales: true }), { wrapper });
      await waitFor(() => expect(n.result.current.pending).toBe(false));
      n.unmount();
      st.cart = [sold];
      // Without withSales the sales read never runs and never holds Home.
      const b = renderHook(() => useHomeWithCart(), { wrapper });
      await waitFor(() => expect(b.result.current.pending).toBe(false));
      b.unmount();
      st.salesHang = false;
      st.salesFail = true;
      const c = renderHook(() => useHomeWithCart({ withSales: true }), { wrapper });
      await waitFor(() => expect(c.result.current.pending).toBe(false));
      expect(c.result.current.coming).toBeNull();
    } finally {
      st.spend = undefined;
      st.salesHang = false;
      st.salesFail = false;
      st.cart = [];
    }
  });

  it("Q4-31 review (DEC-293): Home counts sales, not items: two unsent payouts read '2 sales'", async () => {
    const before = st.payouts;
    st.payouts = [
      { order_id: "o1", amount_cents: 4000, status: "pending", attempts: 0, executed_at: null, title: "Desk and 1 more", items: ["Desk", "Lamp"] },
      { order_id: "o4", amount_cents: 1000, status: "pending", attempts: 0, executed_at: null, title: "Rug", items: ["Rug"] },
    ];
    try {
      const { result } = renderHook(() => useHomeWithCart({ withSales: true }), { wrapper });
      await waitFor(() => expect(result.current.coming?.cents).toBe(5000));
      expect(result.current.coming?.sales).toMatchObject({ count: 2, titles: ["Desk", "Lamp", "Rug"] });
      render(<HomeMoneyTiles money={result.current} placement="main" />, { wrapper });
      expect(screen.getByText("From 2 sales. Kept for you until you add your bank.")).toBeTruthy();
    } finally {
      st.payouts = before;
    }
  });
  it("DEC-293 review: a paid sale not handed over yet (no payout row) shows on Home too, at the figure You › Money shows", async () => {
    const before = st.payouts;
    const sold = { line_id: "l7", item_id: "i7", item_title: "Pine dresser", my_side: "seller", seller_id: "u1", price_cents: 6000, status: "paid",
      checkout_by: "2026-11-28", order_id: "o7", order_status: "paid", handover: "porch", premium_cents: null, total_cents: null, porch_ok: true };
    st.payouts = [];
    st.cart = [sold];
    try {
      const a = renderHook(() => useHomeWithCart({ withSales: true }), { wrapper });
      await waitFor(() => expect(a.result.current.coming?.cents).toBe(6000));
      expect(a.result.current.coming?.sales).toEqual({ cents: 6000, count: 1, titles: ["Pine dresser"], afterHandoverCents: 6000 });
      // You › Money's own sum over the same rows (withSalesComing over salesBeforeHandoverNet) says the same.
      const { withSalesComing, salesBeforeHandoverNet } = await import("@/components/profile/earningsTab/salesComing");
      const money = withSalesComing({ coming: null, held: null }, [], false, salesBeforeHandoverNet([sold] as never, [], [], [], []), []);
      expect(money.coming?.cents).toBe(6000);
      const r = render(<HomeMoneyTiles money={a.result.current} placement="main" />, { wrapper });
      expect(screen.getByText("$60.00")).toBeTruthy();
      // MOQ-07 (audit 12-27): no bank AND no handover yet: both, never only "until you add your bank".
      expect(screen.getByText("From Pine dresser. Add your bank now. It goes out after the handover.")).toBeTruthy();
      r.unmount();
      a.unmount();
      // Less an open $5 card-fee debt and a manager's 10% share, as the handover pays it.
      st.owed = [{ id: "d1", kind: "seller", cents: 500 }];
      st.manager = true;
      st.shares = [{ order_id: "o7", seller_id: "u1", manager_id: "m1", share_type: "percent", share_pct: 10, share_cents: null, paid_cents: null, payout_status: null }];
      const b = renderHook(() => useHomeWithCart({ withSales: true }), { wrapper });
      await waitFor(() => expect(b.result.current.coming?.cents).toBe(4900));
      b.unmount();
      // A payout row beside it: both counted, two sales.
      st.owed = []; st.manager = false; st.shares = [];
      st.payouts = [{ order_id: "o1", amount_cents: 4000, status: "pending", attempts: 0, executed_at: null, title: "Oak chair", items: ["Oak chair"] }];
      const c = renderHook(() => useHomeWithCart({ withSales: true }), { wrapper });
      await waitFor(() => expect(c.result.current.coming?.cents).toBe(10000));
      expect(c.result.current.coming?.sales).toMatchObject({ count: 2, afterHandoverCents: 6000 });
      c.unmount();
      // A failed cart read adds no pre-handover money (as on Money) but keeps the payout rows.
      st.cartFail = true;
      const d = renderHook(() => useHomeWithCart({ withSales: true }), { wrapper });
      await waitFor(() => expect(d.result.current.coming?.cents).toBe(4000));
      d.unmount();
    } finally {
      st.payouts = before;
      st.cart = []; st.cartFail = false; st.owed = []; st.shares = []; st.manager = false;
    }
  });

  it("DEC-293 review: Home's pre-handover read stays off Home's first paint (lazy imports only)", () => {
    // Land #5157 (Q178): the sale read itself (fetchSalesToSend) moved to homeSalesToSend.ts, which homeMoney.ts loads
    // lazily too; each module is read on its own file, and homeMoney must never import that file statically.
    const money = blankComments(readFileSync(resolve(ROOT, "src/pages/home/homeDashboard/homeMoney.ts"), "utf8"));
    const sales = blankComments(readFileSync(resolve(ROOT, "src/pages/home/homeDashboard/homeSalesToSend.ts"), "utf8"));
    expect(money).toContain(`import("./homeSalesToSend")`);
    expect(money).not.toMatch(/^import (?!type )[^\n]*from "\.\/homeSalesToSend"/m);
    const where: Record<string, string> = {
      "@/lib/declutter/myReads": money,
      "@/components/profile/earningsTab/salesComing": sales,
      "@/components/money/payoutProblems": sales,
      "@/lib/declutter/managerMode": sales,
    };
    expect((`${money}\n${sales}`.match(/\bimport\("/g) ?? []).length).toBeGreaterThan(5);
    for (const [m, code] of Object.entries(where)) {
      expect(code).toContain(`import("${m}")`);
      for (const file of [money, sales]) expect(file).not.toMatch(new RegExp(`^import (?!type )[^\\n]*from "${m.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}"`, "m"));
    }
  });
});
