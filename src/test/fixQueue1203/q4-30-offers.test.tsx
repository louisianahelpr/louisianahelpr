/**
 * Fix queue 12-03 Q4-30, DEC-428: the seller's answer to a Wanted shows in Selling as their answer to a Wanted, never
 * as a stray offer on the item. (Naming the poster on that card, "To Jane D.", is the owner's call and is not built.)
 *
 * @mutate src/components/declutter/DeclutterOffersSection.tsx |   const wantedAnswer = o.from_wanted === true && o.my_side === "seller"; |   const wantedAnswer = false;
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MyOffer } from "@/lib/declutter/api";

const offers: MyOffer[] = [];
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyOffers: async () => offers,
  fetchMyCart: async () => [],
  fetchItemHandovers: async () => null,
}));

const { OffersSection } = await import("@/components/declutter/DeclutterOffersSection");

const BASE: MyOffer = {
  offer_id: "o1", item_id: "i1", item_title: "Wooden crib", my_side: "seller", amount_cents: 3000, awaiting: "buyer",
  status: "open", respond_by: "2032-12-05T12:00:00Z", counter_count: 1, current_price_cents: 3500, floor_price_cents: null,
  updated_at: "2026-12-03T12:00:00Z", from_wanted: true, open_wanted_id: null, buyer_display: null,
};

const show = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/declutter?tab=selling"]}><OffersSection side="seller" /></MemoryRouter>
  </QueryClientProvider>,
);

describe("DEC-428: a seller's answer to a Wanted in Selling", () => {
  it("DEC-428 the seller's card is tagged as their answer to a Wanted; a plain offer is not", async () => {
    offers.length = 0;
    offers.push(BASE, { ...BASE, offer_id: "o2", item_title: "Rocking chair", from_wanted: false, buyer_display: "Ann S.", awaiting: "seller", counter_count: 0 });
    const { container } = show();
    await screen.findByText("Wooden crib");
    const tags = [...container.querySelectorAll("[data-wanted-answer]")];
    expect(tags).toHaveLength(1);
    expect(tags[0].textContent).toBe("Your answer to a Wanted");
    expect(tags[0].closest("[data-offer-row]")?.textContent).toContain("Wooden crib");
    // The buyer's own tag stays the buyer's.
    expect(container.querySelector("[data-wanted-reply]")).toBeNull();
  });
});
