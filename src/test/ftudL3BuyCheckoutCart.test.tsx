/**
 * FTUD L3 (Declutter first-time-user findings, 12-11): buy, checkout and cart polish.
 * 233 porch payout timing, 315 the cart's price column label, 316 tips name the bundle discount, 317 Pay stays off
 * while settling, 318 the ran-out line gives a next step, 319 a failed gift read offers Try again, 320 "Su pago".
 * (234, 235, 236, 237, 313, 314 are pinned where their screens are already tested: declutterHandoverViews,
 * declutterCheckoutSummary / declutterTradeViews, feesAndSafetyPages, declutterGuestOrderLink.)
 *
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |             : chosen === "porch" ? t("dbuy.co.paidPorch") |             : false ? t("dbuy.co.paidPorch")
 * @mutate src/components/declutter/DeclutterPaySettling.tsx |     settling: !settled && !(gaveUp && sellerId === null), |     settling: !settled && !(slow && sellerId === null),
 * @mutate src/components/declutter/DeclutterGiftPicker.tsx |   if (readFailed && gifts.length === 0) { |   if (false) {
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";

const cart = vi.hoisted(() => ({ lines: [] as unknown[] }));
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<object>()), fetchMyCart: async () => cart.lines }));
vi.mock("@/lib/declutter/stripeReturn", () => ({ trackStripeReturn: () => {} }));

import { usePaySettling, SETTLE_GIVE_UP_MS } from "@/components/declutter/DeclutterPaySettling";
import { DeclutterGiftPicker } from "@/components/declutter/DeclutterGiftPicker";
import { cartPriceColumnLabel } from "@/components/declutter/DeclutterCartWords";

const src = (f: string) => readFileSync(f, "utf8");

afterEach(() => vi.useRealTimers());

describe("FTUD L3: buy, checkout and cart polish", () => {
  it("233: a porch checkout says the seller is paid about 48 hours after the pickup time and the porch photo (EN + ES; SELL-03)", () => {
    expect(enDeclBuy["dbuy.co.paidPorch"]).toMatch(/about 48 hours after your pickup time and the porch photo\.$/);
    expect(enDeclBuy["dbuy.co.paidPorch"]).not.toMatch(/a day/);
    expect(esDeclPanels["dbuy.co.paidPorch"]).toMatch(/unas 48 horas después de su hora de recogida y la foto del porche\.$/);
    expect([src("src/components/declutter/DeclutterTradeViews.tsx"), src("src/components/declutter/DeclutterPayForSeller.tsx")].join("\n")).toContain(': chosen === "porch" ? t("dbuy.co.paidPorch")');
  });

  it("315: the cart's price column is labeled: one item with its fee, or the seller's prices (EN + ES)", () => {
    expect(cartPriceColumnLabel(1)).toBe("Price with fee");
    expect(cartPriceColumnLabel(2)).toBe("Seller's price");
    expect(esDeclPanels["dbuy.cart.colSeller"]).toBe("Precio del vendedor");
    expect([src("src/components/declutter/DeclutterTradeViews.tsx"), src("src/components/declutter/DeclutterPayForSeller.tsx")].join("\n")).toContain("data-cart-price-col=\"\">{cartPriceColumnLabel(lines.length)}");
  });

  it("316: the item and service fee tips say the seller keeps the price after any bundle discount (EN + ES)", () => {
    expect(Object.keys(enDeclBuy).filter((k) => k.startsWith("dbuy.tip.")).length).toBeGreaterThan(11);
    for (const k of ["dbuy.tip.items", "dbuy.tip.serviceFee", "dbuy.tip.serviceFeeSellerDelivery", "dbuy.tip.serviceFeeShip"] as const) {
      expect(enDeclBuy[k], k).toMatch(/after any bundle discount\.$/);
      expect(esDeclPanels[k], k).toMatch(/después de cualquier descuento por paquete\.$/);
    }
  });

  it("318: the time-to-pay-ran-out line says what happens and what to do (EN + ES)", () => {
    expect(enDeclBuy["dbuy.co.payTimeOver"]).toBe("The time to pay for this ran out, so Pay is off. The item goes back up for sale soon. Still want it? Buy it again from its page once it's back.");
    expect(esDeclPanels["dbuy.co.payTimeOver"]).toMatch(/¿Todavía lo quiere\?/);
  });

  it("320: the Spanish one-item checkout heading is \"Su pago\", not the verb \"Pagar\"", () => {
    expect(esDeclPanels["dbuy.card.paidOne"]).toBe("Su pago");
  });

  it("319: a failed gift card read is said, with Try again; no failure, no line", () => {
    const retry = vi.fn();
    const { unmount } = render(<DeclutterGiftPicker gifts={[]} value={null} onChange={() => {}} split={null} error={null} readFailed={retry} />);
    expect(document.querySelector("[data-gift-read-failed]")?.textContent).toBe("We couldn't check your gift cards. Try again");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
    unmount();
    render(<DeclutterGiftPicker gifts={[]} value={null} onChange={() => {}} split={null} error={null} />);
    expect(document.querySelector("[data-gift-read-failed]")).toBeNull();
    expect(esDeclPanels["dbuy.gift.readFailed"]).toBe("No pudimos revisar sus tarjetas de regalo.");
  });

  it("317: back from paying with the checkout unknown, Pay stays off past the slow mark (\"Don't pay again\"), until the give-up", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    sessionStorage.clear();
    // Another seller's unpaid line keeps the cart from ever looking settled for an unknown checkout.
    cart.lines = [{ line_id: "l1", my_side: "buyer", status: "in_cart", seller_id: "s9", price_cents: 500,
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString() }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}><MemoryRouter initialEntries={["/declutter?tab=buying&paid=1"]}>{children}</MemoryRouter></QueryClientProvider>
    );
    const { result } = renderHook(() => usePaySettling(), { wrapper });
    expect(result.current.settling).toBe(true);
    expect(result.current.sellerId).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000); });
    expect(result.current.slow).toBe(true);
    expect(result.current.settling).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(SETTLE_GIVE_UP_MS); });
    expect(result.current.settling).toBe(false);
  });
});
