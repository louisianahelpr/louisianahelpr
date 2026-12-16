/**
 * Fix queue 1203, packet Q4-32, DEC-279 (the app side): a manager's paid shares (declutter_manager_payouts) never
 * appeared in Money > Earned, so the list and the Earned total left out money the manager was sent. Money > Earned now
 * reads the manager's share rows too (fetchMyEarnedSalePayouts), titles them "Your share of Dana's sale", and
 * salesEarnedIn counts a sent share like a sale payout. The sold card and the payout prompt keep reading the member's
 * own sales only (fetchMySalePayouts is unchanged). The email and the bell notice: q4-32.manager-share.edge.test.ts.
 *
 * @mutate src/lib/declutter/salePayouts.ts |   const [own, shares, shop] = await Promise.all([fetchMySalePayouts(userId), fetchMyManagerSharePayouts(userId), fetchMyShopPayouts()]); |   const [own, shares, shop] = await Promise.all([fetchMySalePayouts(userId), Promise.resolve([] as SalePayout[]), fetchMyShopPayouts()]);
 * @mutate src/lib/declutter/salePayouts.ts |     await supabase.from("declutter_manager_payouts").select("order_id, seller_id, amount_cents, status, executed_at").eq("manager_id", userId), |     await supabase.from("declutter_manager_payouts").select("order_id, seller_id, amount_cents, status, executed_at").eq("seller_id", userId),
 * @mutate src/components/profile/earningsTab/useEarningsData.ts | queryFn: () => fetchMyEarnedSalePayouts(helperId) | queryFn: () => fetchMySalePayouts(helperId)
 * @mutate src/components/profile/earningsTab/DeclutterSalesEarned.tsx | : r.share_of === undefined ? t("mny.sold", { title: r.title }) | : true ? t("mny.sold", { title: r.title })
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  grants: [] as Array<Record<string, unknown>>,
  grantsError: null as null | { message: string },
}));

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: { stripe_account_id: "acct_1" }, isLoading: false }) }));
vi.mock("@/lib/payoutAccountReady", () => ({ payoutAccountReady: () => true }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  // A tiny query double: select(...).eq(col, v)[.in(col, vs)][.order(...)] answers the table's rows that match.
  const query = (table: string) => {
    const filters: Array<(r: Record<string, unknown>) => boolean> = [];
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q; },
      in: (c: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[c])); return q; },
      order: () => q,
      then: (ok: (v: { data: unknown; error: null }) => unknown) =>
        Promise.resolve({ data: (db.tables[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null }).then(ok),
    };
    return q;
  };
  return {
    supabase: {
      from: (t: string) => query(t),
      rpc: async (name: string) => (name === "declutter_my_manager_grants"
        ? { data: db.grantsError ? null : db.grants, error: db.grantsError }
        : { data: null, error: { message: `unexpected rpc ${name}` } }),
    },
  };
});

import { fetchMyEarnedSalePayouts, fetchMySalePayouts, salesEarnedIn, type SalePayout } from "@/lib/declutter/salePayouts";
import { DeclutterSalesEarned } from "@/components/profile/earningsTab/DeclutterSalesEarned";
import { setLang, ensureLangLoaded } from "@/lib/i18n/language";
import "@/lib/i18n/esMoneyPages";

const ME = "00000000-0000-4000-8000-0000000000a1";
const SELLER = "00000000-0000-4000-8000-0000000000b2";

beforeEach(() => {
  setLang("en");
  db.grantsError = null;
  db.tables = {
    declutter_payouts: [
      { seller_id: ME, order_id: "o-own", items_cents: 4000, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: 4000, status: "succeeded", executed_at: "2026-12-01T15:00:00Z" },
    ],
    declutter_cart_items: [{ seller_id: ME, order_id: "o-own", item_title: "Oak chair", created_at: "2026-11-30T15:00:00Z" }],
    declutter_manager_payouts: [
      { manager_id: ME, seller_id: SELLER, order_id: "o-share", amount_cents: 800, status: "succeeded", executed_at: "2026-12-03T15:00:00Z" },
      { manager_id: ME, seller_id: SELLER, order_id: "o-zero", amount_cents: 0, status: "nothing_due", executed_at: null },
      // Someone else's share (RLS would hide it; the read must ask for the caller's own rows).
      { manager_id: SELLER, seller_id: ME, order_id: "o-not-mine", amount_cents: 999, status: "succeeded", executed_at: "2026-12-02T15:00:00Z" },
    ],
  };
  db.grants = [
    { role: "manager", seller_id: SELLER, seller_first_name: "Dana" },
    { role: "seller", seller_id: ME, seller_first_name: "Me" },
  ];
});

describe("DEC-279: a manager's paid shares are in Money > Earned", () => {
  it("DEC-279: the Earned rows hold the manager's sent share, named for the seller, newest first; nothing_due and others' rows stay out", async () => {
    const rows = await fetchMyEarnedSalePayouts(ME);
    expect(rows.map((r) => [r.order_id, r.amount_cents, r.share_of])).toEqual([
      ["o-share", 800, "Dana"],
      ["o-own", 4000, undefined],
    ]);
  });

  it("DEC-279: the Earned total counts the share like a sale payout ($40 sale + $8 share = $48, 2 payouts)", async () => {
    const rows = await fetchMyEarnedSalePayouts(ME);
    expect(salesEarnedIn(rows, null)).toEqual({ cents: 4800, count: 2 });
  });

  it("DEC-279: the sold card's read (fetchMySalePayouts) stays the member's own sales", async () => {
    expect((await fetchMySalePayouts(ME)).map((r) => r.order_id)).toEqual(["o-own"]);
  });

  it("DEC-279: a manager with no sales of their own still sees their share", async () => {
    db.tables.declutter_payouts = [];
    const rows = await fetchMyEarnedSalePayouts(ME);
    expect(rows.map((r) => r.order_id)).toEqual(["o-share"]);
    expect(salesEarnedIn(rows, null)).toEqual({ cents: 800, count: 1 });
  });

  it("DEC-279: when the seller's name is not readable the share still shows and counts", async () => {
    db.grantsError = { message: "boom" };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const rows = await fetchMyEarnedSalePayouts(ME);
    expect(rows.find((r) => r.order_id === "o-share")?.share_of).toBe("");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("DEC-279: the row reads \"Your share of Dana's sale\" (Spanish too), not \"Sold:\", and is not a link to Selling", async () => {
    const rows = await fetchMyEarnedSalePayouts(ME);
    const { unmount } = render(<MemoryRouter><DeclutterSalesEarned rows={rows} failed={false} onRetry={() => {}} onSetUp={() => {}} /></MemoryRouter>);
    expect(screen.getByText("Your share of Dana's sale")).toBeTruthy();
    expect(screen.queryByText(/^Sold: .*Dana/)).toBeNull();
    const share = document.querySelector('[data-sale-payout="o-share"]');
    expect(share?.querySelector("a")).toBeNull();
    unmount();
    setLang("es");
    await ensureLangLoaded();
    const noName = rows.map((r) => (r.order_id === "o-share" ? { ...r, share_of: "" } : r)) as SalePayout[];
    render(<MemoryRouter><DeclutterSalesEarned rows={noName} failed={false} onRetry={() => {}} onSetUp={() => {}} /></MemoryRouter>);
    expect(screen.getByText("Su parte de una venta")).toBeTruthy();
  });

  it("DEC-279: Money > Earned's query reads the shares (useEarningsData), under the sale payouts key so a refresh covers both", () => {
    const src = readFileSync("src/components/profile/earningsTab/useEarningsData.ts", "utf8");
    expect(src).toContain("queryFn: () => fetchMyEarnedSalePayouts(helperId)");
    expect(src).toContain("queryKey: earnedSalePayoutsKey(helperId)");
    const lib = readFileSync("src/lib/declutter/salePayouts.ts", "utf8");
    expect(lib).toMatch(/earnedSalePayoutsKey = \(userId: string\) => \[\.\.\.salePayoutsKey\(userId\), "with-shares"\]/);
  });
});
