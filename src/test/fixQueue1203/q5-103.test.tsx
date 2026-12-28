/**
 * Fix queue 1203 Q5-103 (Shops custom requests). Split off the Q5-106 branch on review 12-05.
 *
 * SQL behaviour is proved in PGlite (red on NEW_MIGRATION=skip):
 *   src/test/pglite/shopsCustomRequestNameReopen.pglite.mjs SHO-334, SHO-350 (20261221212003)
 * This file pins the screens and the wiring around them. SHO-336 (Report on request cards) is not built here.
 *
 * @mutate src/components/shops/ShopCustomRequestsList.tsx |       {side === "buyer" && r.status === "quoted" && r.reopened && ( |       {false && (
 * @mutate src/components/shops/ShopMyOrdersView.tsx |       ) : orders.isLoading \|\| requestsFirstRead \|\| !user ? ( |       ) : orders.isLoading \|\| !user ? (
 * @mutate src/components/shops/ShopDashboardView.tsx |   const requestsFirstRead = requests.isLoading && requests.errorUpdateCount === 0; |   const requestsFirstRead = requests.isLoading;
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({ requests: [] as unknown[] }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/shops/api", async (orig) => ({ ...(await orig<object>()), fetchShop: async () => ({ id: "s1", paused: false }) }));
vi.mock("@/lib/shops/customRequests", () => ({ fetchMyCustomRequests: async () => state.requests }));

import ShopCustomRequestsList from "@/components/shops/ShopCustomRequestsList";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";

const read = (p: string) => readFileSync(p, "utf8");
const MIG = "supabase/migrations/";
function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}
const req = (over: Record<string, unknown>) => ({
  id: "q", shop_id: "s1", shop_name: "Bayou Bakes", role: "shop", description: "A birthday cake", wanted_date: null,
  payment_plan: "full_hold", status: "requested", quote_cents: null, quote_note: null, quoted_at: null, expires_at: null,
  created_at: "2026-11-10T15:00:00Z", ...over,
});

describe("SHO-334 / SHO-346 / SHO-412 / SHO-338 / SHO-350: the custom request card", () => {
  it("SHO-334: the shop sees the buyer's first name, falling back to A buyer's request", async () => {
    state.requests = [req({ id: "a", buyer_first_name: "Ann", description: "Ann ask" }), req({ id: "b", buyer_first_name: null, description: "No name ask", created_at: "2026-11-11T15:00:00Z" })];
    wrap(<ShopCustomRequestsList side="shop" />);
    expect(await screen.findByText("Ann's request")).toBeInTheDocument();
    expect(screen.getByText("A buyer's request")).toBeInTheDocument();
    expect(esShopsBrowse["shb.cr.fromBuyer"]).toBe("Solicitud de {name}");
    expect(read(MIG + "20261221212003_shops_custom_request_name_and_reopened.sql")).toContain("public.declutter_names_hidden(s.owner_id, r.buyer_id) THEN NULL");
  });
  it("SHO-346 / SHO-412: status pill, deadline on its own line, Message in the action row with the same pill shape", async () => {
    state.requests = [req({ id: "a" })];
    wrap(<ShopCustomRequestsList side="shop" />);
    const card = (await screen.findByText("A birthday cake")).closest("li") as HTMLElement;
    expect(within(card).getByTestId("shop-order-status").textContent).toBe("New request");
    expect(within(card).getByText("Answer by November 17")).toBeInTheDocument();
    const send = within(card).getByRole("button", { name: "Send a price" });
    const msg = within(card).getByRole("button", { name: "Message the buyer" });
    const row = send.parentElement as HTMLElement;
    expect(row.contains(msg)).toBe(true);
    const buttons = within(row).getAllByRole("button");
    expect(buttons.length).toBeGreaterThan(1);
    for (const b of buttons) expect(b.className).toContain("rounded-full");
  });
  it("SHO-338: a priced request is turned down, not withdrawn, and the dialog says so", async () => {
    state.requests = [req({ id: "a", role: "buyer", status: "quoted", quote_cents: 4000, quoted_at: "2026-11-10T15:00:00Z", expires_at: "2026-11-17T15:00:00Z" })];
    wrap(<ShopCustomRequestsList side="buyer" />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn down price" }));
    expect(await screen.findByText("Turn down this price?")).toBeInTheDocument();
    expect(screen.getByText(/You won't be able to order this price\. The shop is told\./)).toBeInTheDocument();
    expect(screen.queryByText(/The shop won't send a price for it/)).toBeNull();
  });
  it("SHO-338: the shop takes back a price it sent", async () => {
    state.requests = [req({ id: "a", status: "quoted", quote_cents: 4000, quoted_at: "2026-11-10T15:00:00Z", expires_at: "2026-11-17T15:00:00Z" })];
    wrap(<ShopCustomRequestsList side="shop" />);
    fireEvent.click(await screen.findByRole("button", { name: "Take back price" }));
    expect(await screen.findByText("Take back your price?")).toBeInTheDocument();
    expect(screen.getByText("The buyer is told they can't order it. This can't be undone.")).toBeInTheDocument();
  });
  it("SHO-350: a reopened price says the last order didn't go through", async () => {
    state.requests = [req({ id: "a", role: "buyer", status: "quoted", quote_cents: 4000, quoted_at: "2026-11-10T15:00:00Z", expires_at: "2026-11-17T15:00:00Z", reopened: true })];
    wrap(<ShopCustomRequestsList side="buyer" />);
    expect((await screen.findByTestId("shop-custom-request-reopened")).textContent).toBe(enShopsBrowse["shb.req.reopened"]);
  });
});

describe("SHO-347: requests never pop in above the orders", () => {
  it("SHO-347 My orders and the Shop dashboard wait for the custom requests before the first paint", () => {
    const mine = read("src/components/shops/ShopMyOrdersView.tsx");
    expect(mine).toMatch(/const requests = useQuery\(\{\s*queryKey: \["shops", "custom-requests"\],\s*queryFn: fetchMyCustomRequests,\s*enabled: !!user\?\.id && !paused/);
    expect(mine).toContain(") : orders.isLoading || requestsFirstRead || !user ? (");
    const dash = read("src/components/shops/ShopDashboardView.tsx");
    expect(dash).toContain("(orders.isLoading || !payoutSettled || strikesFirstRead || (orderIds.length > 0 && buyerNames.isLoading) || requestsFirstRead)");
    // Review 12-04: a failed read never holds the page (the list below refetches on mount; waiting again looped).
    // Behaviour: src/components/shops/shopOrderScreens.test.tsx, whose requests read fails, renders the dashboard.
    expect(dash).toContain("const requestsFirstRead = requests.isLoading && requests.errorUpdateCount === 0;");
  });
});

describe("SHO-349: custom-order wording is current", () => {
  it("SHO-349 settings sub-line and Edit shop hint", () => {
    expect(enShopsBrowse["shb.set.customSub"]).toBe("Let buyers ask you for something made to order. Requests show under Needs you; answer each within 7 days with a price or a no.");
    expect(esShopsBrowse["shb.set.customSub"]).toContain("Le necesitan");
    // Ported 12-15: the Edit shop hint now lives in ShopOffersFields (shb.edit.quotesServicesHint) and no longer points
    // at a "how they pay" choice the picker doesn't offer (only off or paid in full).
    expect(enShopsBrowse["shb.edit.quotesServicesHint"]).toContain("and you send a price");
    expect(enShopsBrowse["shb.edit.quotesServicesHint"]).not.toMatch(/how they pay/i);
    expect(esShopsBrowse["shb.edit.quotesServicesHint"]).not.toMatch(/cómo pagan/);
  });
});
