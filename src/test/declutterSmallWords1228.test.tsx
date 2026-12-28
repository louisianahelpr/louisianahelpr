/**
 * Small Declutter fixes of 2026-12-28.
 *   DBU-07: on phones the checkout card has no inside space, so its outline (a box-shadow on every .bg-card) must go too.
 *   DBU-13: a pickup date reads the same in Spanish everywhere on the card, and "p.m." keeps its last dot.
 *   DSE-17: the seller's own sale card speaks to the seller ("Pickup at your home", "You deliver").
 *
 * @mutate src/components/declutter/DeclutterTradeViews.tsx | max-lg:!shadow-none | max-lg:shadow-sm
 * @mutate src/lib/declutter/orderPickupTimes.ts | return getLang() === "es" ? (pm ? "p.m." : "a.m.") : pm ? "PM" : "AM"; | return pm ? "PM" : "AM";
 * @mutate src/components/declutter/OrderCardHead.tsx | "ho.title.sellerHomeYou" : "ho.title.pickup_home" | "ho.title.pickup_home" : "ho.title.pickup_home"
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/components/declutter/useMyTrades", () => ({ useTradeOtherItems: () => ({ gets: new Map(), gave: new Map() }) }));
import { OrderCardHead } from "@/components/declutter/OrderCardHead";
import { buyerNextStep } from "@/components/declutter/BuyingOrders";
import { bookByWords, clockOnlyWords, pickupWhenWords } from "@/lib/declutter/orderPickupTimes";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";

const START = "2026-12-29T20:00:00Z", END = "2026-12-29T22:00:00Z"; // Tue Dec 29, 2 to 4 PM in Louisiana

afterEach(() => setLang("en"));
const spanish = async () => { setLang("es"); await ensureLangLoaded(); };

describe("Declutter words and looks, 2026-12-28", () => {
  it("DBU-07: the phone checkout card drops its outline with its padding", () => {
    const line = readFileSync("src/components/declutter/DeclutterTradeViews.tsx", "utf8").split("\n").find((l: string) => l.includes("max-lg:p-0") && l.includes("bg-card"));
    expect(line).toContain("max-lg:!shadow-none");
  });

  it("DBU-13: one Spanish date, and no dot cut off", async () => {
    expect(pickupWhenWords(START, END, true)).toBe("Tue 12/29, 2–4 PM");
    await spanish();
    expect(pickupWhenWords(START, END, true)).toBe("mar, 29 de dic, 2–4 p.m.");
    expect(pickupWhenWords(START, null, false)).toBe("mar, 29 de dic, 2:00 p.m.");
    expect(clockOnlyWords(START, END)).toBe("2–4 p.m.");
    expect(bookByWords(START)).toMatch(/mar, 29 de dic, 2:00 p\.\s?m\./);
    const step = buyerNextStep({ handover: "porch", side: "buyer", booked: true, out: true, done: false }, null, null, null, null, { chosen: null, by: null }, null, null, START);
    expect(step.by).toMatch(/p\.\s?m\.$/);
    for (const f of ["src/components/declutter/BuyingOrders.tsx", "src/lib/declutter/deliveryHeadStep.ts", "src/components/declutter/DeclutterReserveSheet.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src.length, f).toBeGreaterThan(500);
      expect(src, f).not.toContain('.replace(/\\.$/, "")');
    }
  });

  it.each([["seller", "pickup_home", "Pickup at your home"], ["seller", "seller_delivery", "You deliver"], ["buyer", "pickup_home", "Meet at the seller's home"], ["buyer", "seller_delivery", "Seller delivers"]] as const)(
    "DSE-17: the %s's card names %s as %s", (side, handover, words) => {
      const order = { orderId: "o1", side, handover, status: "paid", lines: [{ line_id: "l", item_id: "i", item_title: "Chair", price_cents: 4000, source: "buy" }] };
      render(<QueryClientProvider client={new QueryClient()}><OrderCardHead order={order as never} userId="u1" /></QueryClientProvider>);
      expect(document.querySelector("[data-order-head]")?.textContent).toContain(words);
    });
});
