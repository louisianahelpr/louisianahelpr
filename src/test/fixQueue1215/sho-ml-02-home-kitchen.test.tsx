/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15). SHO-070 (client half): the home-kitchen yearly limit and the yearly
 * confirmation were only in the item editor and quote form, so a baker who only fills orders never saw the 80% warning
 * or a new year's confirmation. The Shop tab now carries a home-kitchen card for a shop with a live home-kitchen item.
 *
 * @mutate src/components/shops/ShopHomeKitchenCard.tsx |   const sellsHomeFood = (items.data ?? []).some((i) => i.kind === "home_food" && i.status === "live"); |   const sellsHomeFood = (items.data ?? []).length > 0;
 * @mutate src/components/shops/ShopHomeKitchenCard.tsx |       {!c.confirmed && ( |       {false && (
 * @mutate src/components/shops/ShopHomeKitchenCard.tsx |       ) : c.warn ? ( |       ) : false ? (
 * @mutate src/components/shops/ShopDashboardView.tsx |           <ShopHomeKitchenCard shopId={myId.data} /> |           {null}
 * @mutate src/components/shops/ShopHomeKitchenCard.tsx |   if (!c \|\| c.confirmed) return null; |   if (c) return null;
 * @mutate src/components/shops/ShopDashboardView.tsx |         {!paused && <ShopHomeKitchenPaused shopId={myId.data} onConfirm={toSettings} />} |         {null}
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const lib = vi.hoisted(() => ({ fetchShopItems: vi.fn(), fetchCottageStatus: vi.fn(), confirmCottageYear: vi.fn(async () => 2027) }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...lib }));
import ShopHomeKitchenCard, { ShopHomeKitchenPaused } from "@/components/shops/ShopHomeKitchenCard";

const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ShopHomeKitchenCard shopId="s1" /></QueryClientProvider>);
const status = (over = {}) => ({ year: 2027, cap_cents: 10_000_000, sales_cents: 8_200_000, warn: true, reached: false, confirmed: false, ...over });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("SHO-070: the home-kitchen card on the Shop tab", () => {
  it("a shop with a live home-kitchen item sees the year's sales, the 80% warning, and confirms the new year", async () => {
    lib.fetchShopItems.mockResolvedValue([{ id: "a", kind: "home_food", status: "live" }]);
    let confirmed = false;
    lib.fetchCottageStatus.mockImplementation(async () => status({ confirmed }));
    lib.confirmCottageYear.mockImplementation(async () => { confirmed = true; return 2027; });
    wrap();
    expect((await screen.findByTestId("shop-home-kitchen-sales")).textContent).toBe("Your home-kitchen sales in the app this year: $82,000 of $100,000.");
    expect(screen.getByText("You're close to this year's home-kitchen limit.")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Confirm for this year" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(button);
    await waitFor(() => expect(lib.confirmCottageYear).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Confirmed for 2027.")).toBeTruthy();
    expect(screen.queryByTestId("shop-home-kitchen-confirm")).toBeNull();
  });

  it("a shop with no live home-kitchen item sees nothing and the limit is not read", async () => {
    lib.fetchShopItems.mockResolvedValue([{ id: "a", kind: "made", status: "live" }, { id: "b", kind: "home_food", status: "draft" }]);
    wrap();
    await waitFor(() => expect(lib.fetchShopItems).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("shop-home-kitchen")).toBeNull();
    expect(lib.fetchCottageStatus).not.toHaveBeenCalled();
  });

  it("an unconfirmed kitchen is told at the top that new orders are paused, and one tap goes to the confirmation", async () => {
    lib.fetchShopItems.mockResolvedValue([{ id: "a", kind: "home_food", status: "live" }]);
    lib.fetchCottageStatus.mockResolvedValue(status());
    const go = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><ShopHomeKitchenPaused shopId="s1" onConfirm={go} /></QueryClientProvider>);
    expect(await screen.findByText("New home-kitchen orders are paused")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go to confirm" }));
    expect(go).toHaveBeenCalledTimes(1);
    client.setQueryData(["shops", "cottage"], status({ confirmed: true }));
    await waitFor(() => expect(client.getQueryData(["shops", "cottage"])).toMatchObject({ confirmed: true }));
    await waitFor(() => expect(document.body.textContent).toBe(""));
    expect(readFileSync("src/components/shops/ShopDashboardView.tsx", "utf8")).toContain("{!paused && <ShopHomeKitchenPaused shopId={myId.data} onConfirm={toSettings} />}");
  });

  it("the card sits in the dashboard's Shop settings", () => {
    expect(readFileSync("src/components/shops/ShopDashboardView.tsx", "utf8")).toContain("<ShopHomeKitchenCard shopId={myId.data} />");
  });
});
