/**
 * Audit 12-1 #6 (round 2 review): the seller-delivery order panel, RENDERED in Spanish with a booked time, a time
 * change waiting and the new-time picker open, has no English day, time or door words left. Round 2's first test
 * only grepped the source for literals, so "Entrega Sat, Oct 25, 2:00 PM" and "Leave it at my door (lo eligió el
 * comprador)" passed it.
 *
 * @mutate src/lib/declutter/sellerDelivery.ts |   const loc = getLang() === "es" ? "es-US" : "en-US"; |   const loc = "en-US";
 * @mutate src/components/declutter/SellerDeliveryOrder.tsx | >{t(HANDOFF_TITLE[h])}</ChoicePill> | >{h === "leave" ? "Leave it at my door" : "Hand it to me"}</ChoicePill>
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import type { SellerDeliveryBooking } from "@/lib/declutter/sellerDelivery";

// Saturday Oct 26 2030 and the days after, 2:00 PM Louisiana time (CDT, far from a clock change).
const SLOT = "2030-10-26T19:00:00Z";
const PROPOSED = "2030-10-27T19:00:00Z";
const OPEN = ["2030-10-28T19:00:00Z", "2030-10-28T20:00:00Z", "2030-10-29T19:00:00Z"];

const state = { booking: null as SellerDeliveryBooking | null };
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/handover", () => ({
  fetchMyHandover: async () => ({ no_show_reported_at: null }),
  confirmHandover: async () => {},
  uploadHandoverPhoto: async () => "p.jpg",
  handoverPhotoUrl: async () => null,
}));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/sellerDelivery")>()),
  fetchSellerDeliveryBooking: async () => state.booking,
  fetchDeliveryOpenTimes: async () => ({ slots: OPEN, slot_minutes: 60 }),
}));
vi.mock("@/lib/declutter/orderPickupTimes", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/orderPickupTimes")>()),
  fetchOrderPickupTimes: async () => [],
}));
import { SellerDeliveryOrderPanel } from "@/components/declutter/SellerDeliveryOrder";
import { slotLabel } from "@/lib/declutter/sellerDelivery";

const BASE: SellerDeliveryBooking = {
  order_id: "o", side: "seller", order_status: "paid", status: "booked", slot_start: SLOT, slot_end: "2030-10-26T20:00:00Z",
  delivery_cents: 2000, dropoff_area: "Mid-City", handoff: "leave", dropoff_address: null, proposed_start: PROPOSED, proposed_by: "buyer",
  proposals_left: 1, delivered_at: null, delivered_photo_path: null, confirmed_at: null, not_delivered_from: "2030-10-26T20:15:00Z",
};

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><SellerDeliveryOrderPanel orderId="o" userId="u1" onProblem={() => {}} /></QueryClientProvider>);
}

const ENGLISH_DAY = /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun|Oct)\b/;
const ENGLISH_CLOCK = /\d\s?[AP]M\b/;
const ENGLISH_DOOR = ["Leave it at my door", "Hand it to me"];

describe("seller-delivery panel in Spanish: no English day, time or door words (audit 12-1 #6, round 2)", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  it("English keeps its words (the guard reads a real panel)", async () => {
    state.booking = { ...BASE };
    const { container } = show();
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a new time" }));
    await screen.findByRole("radiogroup", { name: "New delivery day" });
    const text = container.textContent ?? "";
    expect(text).toContain("Leave it at my door");
    expect(text).toMatch(ENGLISH_DAY);
    expect(text).toMatch(ENGLISH_CLOCK);
    expect(slotLabel(SLOT, 60)).toBe("Sat, Oct 26, 2:00 PM – 3:00 PM");
  });

  it("Spanish, seller side with the buyer's time change and the picker open", async () => {
    setLang("es");
    await ensureLangLoaded();
    state.booking = { ...BASE };
    const { container } = show();
    fireEvent.click(await screen.findByRole("button", { name: "Pedir otra hora" }));
    await screen.findByRole("radiogroup", { name: "Nuevo día de entrega" });
    const text = container.textContent ?? "";
    expect(text).toContain("Entrega sáb");
    expect(text).toContain("El comprador pidió cambiarla al dom");
    expect(text).toContain("Déjelo en mi puerta (lo eligió el comprador)");
    expect(text).not.toMatch(ENGLISH_DAY);
    expect(text).not.toMatch(ENGLISH_CLOCK);
    for (const w of ENGLISH_DOOR) expect(text, w).not.toContain(w);
    // Paired proposal buttons stay short (12 characters or fewer).
    for (const name of ["Aceptar hora", "Dejar igual"]) expect(screen.getByRole("button", { name }).textContent!.length).toBeLessThanOrEqual(12);
  });

  it("Spanish, buyer side: the door chips", async () => {
    setLang("es");
    await ensureLangLoaded();
    state.booking = { ...BASE, side: "buyer", proposed_start: null, proposed_by: null };
    const { container } = show();
    await screen.findByRole("radiogroup");
    const text = container.textContent ?? "";
    expect(text).toContain("Déjelo en mi puerta");
    expect(text).toContain("Entréguemelo en mano");
    for (const w of ENGLISH_DOOR) expect(text, w).not.toContain(w);
    expect(text).not.toMatch(ENGLISH_DAY);
  });
});
