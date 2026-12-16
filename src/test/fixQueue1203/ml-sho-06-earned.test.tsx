/**
 * Shops deep audit 12-03, lane 06, SHO-262: a shop owner's sent payouts (shop_payouts) never showed in Money > Earned.
 * fetchMyEarnedSalePayouts now reads them too (RLS: the shop's own), names each by its order lines, and salesEarnedIn
 * counts a sent one; a payout settled by hand is left out (settled_by_hand_cents is not granted on shop_payouts), and a
 * nothing_due row never shows. The list heading names both kinds and a shop row is never a link to Selling.
 *
 * @mutate src/lib/declutter/salePayouts.ts | fetchMyManagerSharePayouts(userId), fetchMyShopPayouts()]); | fetchMyManagerSharePayouts(userId), Promise.resolve([] as SalePayout[])]);
 * @mutate src/lib/declutter/salePayouts.ts |   if (shares.length === 0 && shop.length === 0) return own; |   if (shares.length === 0) return own;
 * @mutate src/components/profile/earningsTab/DeclutterSalesEarned.tsx | {r.shop ? t("mny.shopSold", { title: r.title }) : | {false ? t("mny.shopSold", { title: r.title }) :
 * @mutate src/components/profile/earningsTab/DeclutterSalesEarned.tsx | {rows.some((r) => r.shop) ? t("mny.salesWithShop") : t("mny.sales")} | {t("mny.sales")}
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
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

import { fetchMyEarnedSalePayouts, salesEarnedIn } from "@/lib/declutter/salePayouts";
import { DeclutterSalesEarned } from "@/components/profile/earningsTab/DeclutterSalesEarned";
import { setLang, ensureLangLoaded } from "@/lib/i18n/language";
import "@/lib/i18n/esMoneyPages";

const ME = "00000000-0000-4000-8000-0000000000a1";

beforeEach(() => {
  setLang("en");
  db.grantsError = null;
  db.grants = [];
  db.tables = {
    declutter_payouts: [
      { seller_id: ME, order_id: "o-own", items_cents: 4000, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: 4000, status: "succeeded", executed_at: "2026-12-01T15:00:00Z" },
    ],
    declutter_cart_items: [{ seller_id: ME, order_id: "o-own", item_title: "Oak chair", created_at: "2026-11-30T15:00:00Z" }],
    declutter_manager_payouts: [],
    // RLS hands back only the payouts of orders to the caller's own shop.
    shop_payouts: [
      { order_id: "s-1", items_cents: 2400, debt_cents: 0, amount_cents: 2400, status: "succeeded", executed_at: "2026-12-04T15:00:00Z", setup_fee_cents: 0 },
      { order_id: "s-2", items_cents: 1500, debt_cents: 0, amount_cents: 1500, status: "settled_by_hand", executed_at: "2026-12-02T15:00:00Z", setup_fee_cents: 0 },
      { order_id: "s-3", items_cents: 900, debt_cents: 900, amount_cents: 0, status: "nothing_due", executed_at: null, setup_fee_cents: 0 },
      { order_id: "s-4", items_cents: 3000, debt_cents: 0, amount_cents: 3000, status: "pending", executed_at: null, setup_fee_cents: 0 },
    ],
    shop_order_lines: [
      { order_id: "s-1", title: "Pecan pralines", quantity: 2 },
      { order_id: "s-2", title: "Candle", quantity: 1 },
      { order_id: "s-2", title: "Soap", quantity: 1 },
      { order_id: "s-4", title: "Cake", quantity: 1 },
    ],
  };
});

describe("SHO-262: a shop's payouts are in Money > Earned", () => {
  it("the rows hold the shop's payouts named by their lines; nothing_due stays out (not sent yet first, as before)", async () => {
    const rows = await fetchMyEarnedSalePayouts(ME);
    expect(rows.map((r) => [r.order_id, r.title, r.shop ?? false])).toEqual([
      ["s-4", "Cake", true],
      ["s-1", "2 × Pecan pralines", true],
      ["s-2", "Candle and 1 more", true],
      ["o-own", "Oak chair", false],
    ]);
  });

  it("the Earned total counts a sent shop payout ($40 sale + $24 shop order), never a hand-settled or unsent one", async () => {
    const rows = await fetchMyEarnedSalePayouts(ME);
    expect(salesEarnedIn(rows, null)).toEqual({ cents: 6400, count: 2 });
  });

  it("the list says 'Shop order:' and names both kinds in its heading (Spanish too); a shop row is not a link", async () => {
    const rows = await fetchMyEarnedSalePayouts(ME);
    const { unmount } = render(<MemoryRouter><DeclutterSalesEarned rows={rows} failed={false} onRetry={() => {}} onSetUp={() => {}} /></MemoryRouter>);
    expect(screen.getByText("Declutter and shop sales")).toBeTruthy();
    expect(screen.getByText("Shop order: 2 × Pecan pralines")).toBeTruthy();
    expect(document.querySelector('[data-sale-payout="s-1"] a')).toBeNull();
    unmount();
    setLang("es");
    await ensureLangLoaded();
    render(<MemoryRouter><DeclutterSalesEarned rows={rows} failed={false} onRetry={() => {}} onSetUp={() => {}} /></MemoryRouter>);
    expect(screen.getByText("Ventas de Declutter y de su tienda")).toBeTruthy();
    expect(screen.getByText("Pedido de su tienda: 2 × Pecan pralines")).toBeTruthy();
  });

  it("a member with no shop keeps the Declutter heading", async () => {
    db.tables.shop_payouts = [];
    const rows = await fetchMyEarnedSalePayouts(ME);
    render(<MemoryRouter><DeclutterSalesEarned rows={rows} failed={false} onRetry={() => {}} onSetUp={() => {}} /></MemoryRouter>);
    expect(screen.getByText("Declutter sales")).toBeTruthy();
  });
});
