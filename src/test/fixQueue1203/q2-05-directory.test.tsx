/**
 * Fix queue 1203, packet Q2-05: SHO-444 (deep audit Shops 14#10, folds 14#36 and the Recent orders part of 14#30).
 * An admin could not find a shop or an order, see hidden shops, show one again, or hide one without a member report,
 * and the "New Shops order" bell (/admin?view=shops) opened a screen that could not show the order.
 *
 * shops_admin_directory's behaviour (admin only, the last 50 real orders newest first, hidden shops with why / when /
 * who, search by name, owner, buyer and order id prefix, LIKE wildcards as plain text, test rows left out) runs
 * verbatim in src/test/pglite/shopsAdminDirectory.pglite.mjs (ALL PASS; 20 FAILED with NEW_MIGRATION=skip).
 *
 * @mutate src/components/admin/AdminShopsDirectory.tsx |   return { shops: withoutTestRows(d.shops ?? []), orders: withoutTestRows(d.orders ?? []) }; |   return { shops: d.shops ?? [], orders: d.orders ?? [] };
 * @mutate src/components/admin/AdminShopsDirectory.tsx | {o.shop_name ?? "A shop"} · {formatCents(o.total_cents)} · {adminOrderStatusWords(o)} | {o.shop_name ?? "A shop"} · {formatCents(o.total_cents)} · {o.status}
 * @mutate src/components/admin/AdminShopsDirectory.tsx |                     {s.status !== "hidden" && ( |                     {true && (
 * @mutate src/components/admin/AdminShopsHide.tsx |     mutationFn: () => setShopHidden(shopId, !hidden, note.trim()), |     mutationFn: () => setShopHidden(shopId, true, note.trim()),
 * @mutate src/components/admin/AdminShopsHide.tsx |   const tooShort = !hidden && note.trim().length < 3; |   const tooShort = false;
 * @mutate src/components/admin/adminReports/ShopReportPanel.tsx |         {shop && !shop.shop_hidden && ( |         {shop && (
 * @mutate src/components/admin/AdminShopsOrders.tsx |       {directory}\n\n |
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, functions: { invoke: vi.fn() }, from: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock("@/lib/nativeShare", () => ({ copyToClipboard: vi.fn(async () => true) }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/ui/BrandConfirmDialog", () => ({
  BrandConfirmDialog: ({ open, title, description, children, primaryLabel, primaryDisabled, onPrimary }: {
    open: boolean; title: string; description: ReactNode; children?: ReactNode; primaryLabel: string; primaryDisabled?: boolean;
    onPrimary: (e: { preventDefault: () => void }) => void;
  }) => (open ? (
    <div role="dialog" aria-label={title}>
      <p>{description}</p>
      {children}
      <button type="button" disabled={primaryDisabled} onClick={() => onPrimary({ preventDefault: () => {} })}>{primaryLabel}</button>
    </div>
  ) : null),
}));

import AdminShopsDirectory from "@/components/admin/AdminShopsDirectory";

const ORDER = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const SEED_ORDER = "0a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d";
const OPEN_ID = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const DIRECTORY = {
  shops: [
    { shop_id: "shop-1", shop_name: "Bayou Bakes", owner_name: "Olive Owner", status: "open", hidden_at: null, hidden_reason: null,
      hidden_by_name: null, active_strikes: 2, open_order_ids: [OPEN_ID], is_seed: false },
    { shop_id: "shop-2", shop_name: "Cajun Sweets", owner_name: "Paul Prejean", status: "hidden", hidden_at: "2026-12-05T16:10:00Z",
      hidden_reason: "Sold things it cannot sell", hidden_by_name: "Ada Admin", active_strikes: 0, open_order_ids: [], is_seed: false },
    { shop_id: "shop-3", shop_name: "Test Kitchen", owner_name: "Test", status: "open", hidden_at: null, hidden_reason: null,
      hidden_by_name: null, active_strikes: 0, open_order_ids: [], is_seed: true },
  ],
  orders: [
    { order_id: ORDER, shop_id: "shop-1", shop_name: "Bayou Bakes", buyer_name: "Tom Hebert", status: "held", captured_at: null,
      total_cents: 2139, ready_date: "2026-12-09", is_digital: false, created_at: "2026-12-07T15:00:00Z", shop_hidden: false,
      lines: [{ title: "Pralines", quantity: 2 }, { title: "King cake", quantity: 1 }], is_seed: false },
    { order_id: SEED_ORDER, shop_id: "shop-3", shop_name: "Test Kitchen", buyer_name: "Test", status: "held", captured_at: null,
      total_cents: 100, ready_date: null, is_digital: false, created_at: "2026-12-07T16:00:00Z", shop_hidden: false, lines: [], is_seed: true },
  ],
};

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><AdminShopsDirectory onRecord={vi.fn()} /></QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockImplementation(async (name: string) => {
    if (name === "shops_admin_directory") return { data: DIRECTORY, error: null };
    if (name === "shops_admin_set_hidden") return { data: true, error: null };
    return { data: null, error: null };
  });
});

describe("Q2-05 SHO-444: Admin > Shops can find a shop or an order, and show a hidden shop again", () => {
  it("SHO-444: Recent orders lists the last orders in words with the full id, so the 'New Shops order' bell lands on them", async () => {
    renderCard();
    expect(await screen.findByRole("heading", { name: "Recent orders" })).toBeTruthy();
    const rows = screen.getAllByTestId("admin-shops-directory-order");
    expect(rows).toHaveLength(1); // the test order is dropped
    expect(rows[0].textContent).toContain("Bayou Bakes · $21.39 · Waiting for the shop to answer (card held)");
    expect(rows[0].textContent).toContain("Bought by Tom Hebert: 2 × Pralines, King cake");
    expect(rows[0].textContent).toMatch(/ready Wed, Dec 9/);
    expect(within(rows[0]).getByTestId("admin-shops-order-id").textContent).toContain(`Order ${ORDER}`);
    expect(rpc).toHaveBeenCalledWith("shops_admin_directory", { p_search: "", p_hidden_only: false });
  });

  it("SHO-444: each shop shows its state, strikes and open order ids; a hidden shop says when, who and why, with no View shop", async () => {
    renderCard();
    const shops = await screen.findAllByTestId("admin-shops-directory-shop");
    expect(shops).toHaveLength(2); // the test shop is dropped
    expect(shops[0].textContent).toContain("Bayou Bakes · Open");
    expect(shops[0].textContent).toContain("Owner: Olive Owner · 2 active strikes");
    expect(within(shops[0]).getByTestId("admin-shops-order-id").textContent).toContain(OPEN_ID);
    expect(within(shops[0]).getByRole("link", { name: "View shop" }).getAttribute("href")).toBe("/shops/shop-1");
    expect(shops[1].textContent).toContain("Cajun Sweets · Hidden by an admin");
    expect(within(shops[1]).getByTestId("admin-shops-directory-hidden").textContent).toMatch(/^Hidden .*Dec 5.* by Ada Admin: Sold things it cannot sell$/);
    expect(within(shops[1]).queryByRole("link", { name: "View shop" })).toBeNull();
  });

  it("SHO-444: Show again un-hides through shops_admin_set_hidden(p_hidden false) with the admin's note", async () => {
    renderCard();
    const shops = await screen.findAllByTestId("admin-shops-directory-shop");
    fireEvent.click(within(shops[1]).getByRole("button", { name: "Show again" }));
    const dialog = screen.getByRole("dialog", { name: "Show Cajun Sweets again?" });
    expect(dialog.textContent).toContain("Orders refunded when it was hidden stay refunded.");
    fireEvent.change(within(dialog).getByLabelText("Note for other admins (optional)"), { target: { value: "Owner fixed the listing" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Show again" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("shops_admin_set_hidden", { p_shop_id: "shop-2", p_hidden: false, p_reason: "Owner fixed the listing" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The shop shows again. Its owner was told."));
  });

  it("SHO-444: Hide shop… works without a member report and needs a reason the owner reads", async () => {
    renderCard();
    const shops = await screen.findAllByTestId("admin-shops-directory-shop");
    fireEvent.click(within(shops[0]).getByRole("button", { name: "Hide shop…" }));
    const dialog = screen.getByRole("dialog", { name: "Hide Bayou Bakes?" });
    const go = within(dialog).getByRole("button", { name: "Hide shop" });
    expect((go as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Reason the owner reads"), { target: { value: "Selling raw milk" } });
    expect((go as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(go);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("shops_admin_set_hidden", { p_shop_id: "shop-1", p_hidden: true, p_reason: "Selling raw milk" }));
  });

  it("SHO-444: search and Hidden shops only go to shops_admin_directory", async () => {
    renderCard();
    await screen.findByRole("heading", { name: "Recent orders" });
    fireEvent.change(screen.getByLabelText("Shop, owner, buyer or order id"), { target: { value: `  ${ORDER}  ` } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("shops_admin_directory", { p_search: ORDER, p_hidden_only: false }));
    expect(await screen.findByRole("heading", { name: "Orders that match" })).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Hidden shops only"));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("shops_admin_directory", { p_search: ORDER, p_hidden_only: true }));
  });

  it("SHO-444: the Shops screen mounts the card, Problems and paperwork rows offer Hide shop…, a report hides View Shop for a hidden shop", () => {
    const src = (f: string) => blankComments(readFileSync(resolve(__dirname, "../../components/admin", f), "utf8"));
    const orders = src("AdminShopsOrders.tsx");
    expect(orders).toContain("const directory = <AdminShopsDirectory onRecord={recordFor} />;");
    expect(orders.match(/\{directory\}/g)?.length).toBe(2); // the full screen and the not-deployed one
    expect(orders).toContain("{p.shop_id && <ShopVisibilityButton shopId={p.shop_id} shopName={p.shop_name} hidden={false} />}");
    expect(src("ShopsPaperworkCard.tsx").match(/<ShopVisibilityButton /g)?.length).toBe(2);
    expect(src("adminReports/ShopReportPanel.tsx")).toMatch(/\{shop && !shop\.shop_hidden && \(\s*<Button size="sm" variant="outline" asChild>\s*<Link to=\{`\/shops\/\$\{shop\.shop_id\}`\}>View Shop<\/Link>/);
  });

  it("SHO-444: shops_admin_directory is admin only, read only, leaves test rows out and escapes LIKE wildcards", () => {
    const defs = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
    expect(defs.get("shops_admin_directory")?.file).toMatch(/_shops_admin_directory\.sql$/);
    const def = blankSqlComments(defs.get("shops_admin_directory")?.stmt ?? "").replace(/\s+/g, " ");
    expect(def).toMatch(/BEGIN IF v_uid IS NULL OR NOT public\.has_role\(v_uid, 'admin'\) THEN RAISE EXCEPTION 'admin_only'/);
    expect(def).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/);
    expect(def).toContain("WHERE NOT coalesce(s.is_seed, false)");
    expect(def).toContain("WHERE NOT coalesce(o.is_seed, false)");
    expect(def).toContain("replace(replace(replace(v_q, '\\', '\\\\'), '%', '\\%'), '_', '\\_')");
    expect(def).toMatch(/ORDER BY o\.created_at DESC, o\.id LIMIT 50/);
  });
});
