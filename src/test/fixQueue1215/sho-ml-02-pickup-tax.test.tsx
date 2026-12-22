/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15). SHO-076: saving the pickup address again did nothing about a "needs
 * fixing" note; the next buyer found out whether Stripe could tax it. Now the save asks shop-checkout
 * 'check_pickup_tax' (edge side proven in src/test/edge/shop-checkout.test.ts) and the section says the answer.
 *
 * @mutate src/components/shops/ShopPickupAddressSection.tsx |        else if (ok) showSaved(t("sed.pk.taxOk")); |        else void ok;
 * @mutate src/components/shops/ShopPickupAddressSection.tsx |        if (ok === "limit") showSaved(t("sed.pk.taxLater")); |        if (ok === "limit") void ok;
 * @mutate src/lib/shops/delivery.ts |   const data = await invokeShopCheckoutAction({ action: "check_pickup_tax" }); |   const data = { accepted: true } as Record<string, unknown>;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
const pk = vi.hoisted(() => ({
  fetchMyPickupAddress: vi.fn(), fetchMyPickupAddressProblem: vi.fn(async () => null as string | null), saveMyPickupAddress: vi.fn(async () => undefined),
}));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/pickupAddress")>()), ...pk }));
import ShopPickupAddressSection from "@/components/shops/ShopPickupAddressSection";

const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ShopPickupAddressSection /></QueryClientProvider>);
const actions = () => invoke.mock.calls.filter((c) => c[0] === "shop-checkout").map((c) => (c[1] as { body: { action: string } }).body.action);
beforeEach(() => {
  pk.fetchMyPickupAddress.mockResolvedValue({ line1: "705 W University Ave", line2: null, city: "Lafayette", state: "LA", postal_code: "70506" });
});
afterEach(() => { cleanup(); invoke.mockReset(); });

describe("SHO-076: a saved pickup address is checked for sales tax at once", () => {
  it("accepted: the section says Stripe can figure tax there, and the problem note is read again", async () => {
    invoke.mockImplementation(async (_fn: string, { body }: { body: { action: string } }) =>
      ({ data: body.action === "pickup_point" ? { saved: true } : { accepted: true }, error: null }));
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: "Save pickup address" }));
    expect((await screen.findByTestId("shop-pickup-saved")).textContent).toBe("Saved. Stripe can figure sales tax for this address.");
    expect(actions()).toEqual(["pickup_point", "check_pickup_tax"]);
    await waitFor(() => expect(pk.fetchMyPickupAddressProblem.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it("past 5 checks in a day: the address is saved, the section says the next order checks it, and never that Stripe can", async () => {
    invoke.mockImplementation(async (_fn: string, { body }: { body: { action: string } }) =>
      ({ data: body.action === "pickup_point" ? { saved: true } : { accepted: null, daily_limit: true }, error: null }));
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: "Save pickup address" }));
    expect((await screen.findByText("Saved. We already checked your address 5 times today, so sales tax is checked at your next order.")).textContent).toBeTruthy();
    expect(screen.queryByText("Saved. Stripe can figure sales tax for this address.")).toBeNull();
  });

  it("refused: no 'Stripe can' line; the red note comes from the problem read", async () => {
    invoke.mockImplementation(async (_fn: string, { body }: { body: { action: string } }) =>
      ({ data: body.action === "pickup_point" ? { saved: true } : { accepted: false }, error: null }));
    pk.fetchMyPickupAddressProblem.mockResolvedValue(null).mockResolvedValue("2026-12-15T00:00:00Z");
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: "Save pickup address" }));
    await waitFor(() => expect(actions()).toContain("check_pickup_tax"));
    expect(await screen.findByTestId("pickup-address-refused")).toBeTruthy();
    expect(screen.queryByText("Saved. Stripe can figure sales tax for this address.")).toBeNull();
  });
});
