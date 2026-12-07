/**
 * Fix queue 12-03, packet Q4-112, DEC-095 (Declutter deep audit 12-03): an offer sent to the people who saved an item
 * put one identical "your price · Waiting on the buyer to answer" card per saver on Selling, and the saver was told to
 * "Answer the seller's $X counteroffer" (and "this counter ends" on Say no) though they never made an offer.
 *
 * @mutate src/components/declutter/DeclutterOffersSection.tsx |             if (group[0].offer_id !== o.offer_id) return null; |             if (group[0].offer_id === "") return null;
 * @mutate src/components/declutter/DeclutterOffersSection.tsx |             const group = seller && sentToSavers(o) ? | const group = false && sentToSavers(o) ?
 * @mutate src/lib/declutter/declutterTodos.ts |           : o.counter_count === 0 && o.from_wanted !== true |           : false
 * @mutate src/components/declutter/DeclutterOffersSection.tsx |             : saverOffer\n              ? t("dof.noSaverOffer" |             : false\n              ? t("dof.noSaverOffer"
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({ offers: [] as unknown[] }));

vi.mock("@/components/declutter/useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ otherId: null, name: null, avatarUrl: null, first: null, who: "the buyer" }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyOffers: async () => state.offers,
  fetchMyCart: async () => [],
  fetchItemHandovers: async () => [],
  respondOffer: async () => "declined",
}));
vi.mock("@/components/declutter/BuyerTotal", () => ({ BuyerTotal: () => null }));

import { OffersSection } from "@/components/declutter/DeclutterOffersSection";
import { declutterTodos } from "@/lib/declutter/declutterTodos";
import type { MyOffer } from "@/lib/declutter/api";

const NOW = Date.now();
const hours = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
function offer(over: Partial<MyOffer>): MyOffer {
  return {
    offer_id: "x", item_id: "i1", item_title: "Oak rocking chair", my_side: "seller", amount_cents: 2200, awaiting: "buyer",
    status: "open", respond_by: hours(47), counter_count: 0, current_price_cents: 3000, floor_price_cents: null, updated_at: "2026-12-03",
    ...over,
  } as MyOffer;
}
function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

describe("DEC-095: an offer to savers is one card, and it is an offer, never a counter", () => {
  it("DEC-095: three saver rows of one send show as ONE card with the count, beside the seller's real offer", async () => {
    state.offers = [
      offer({ offer_id: "s1", buyer_display: "Ana B.", respond_by: hours(47) }),
      offer({ offer_id: "s2", buyer_display: "Cole D.", respond_by: hours(20) }),
      offer({ offer_id: "s3", buyer_display: "Eve F.", respond_by: hours(30) }),
      offer({ offer_id: "s4", status: "declined", buyer_display: "Gus H." }),
      // A real offer from a buyer (waits on the seller): its own card.
      offer({ offer_id: "b1", item_id: "i2", item_title: "Brass lamp", awaiting: "seller", amount_cents: 900, current_price_cents: 1200, buyer_display: "Ivy J." }),
    ];
    wrap(<OffersSection side="seller" />);
    const card = await screen.findByText("Your offer to 3 people who saved it");
    const group = card.closest("[data-saver-offer-group]") as HTMLElement;
    expect(group.getAttribute("data-saver-offer-count")).toBe("3");
    expect(within(group).getByText("1 said no")).toBeTruthy();
    expect(within(group).getByText(/Ana B\., Cole D\., Eve F\./)).toBeTruthy();
    // The soonest of the three deadlines (20 h), not the first row's 47.
    expect(group.textContent).toMatch(/19 h|20 h|19 hours|20 hours/);
    // One group card + the buyer's offer: no per-saver cards.
    expect(document.querySelectorAll("[data-offer-row]").length).toBe(1);
    expect(document.querySelectorAll("[data-saver-offer-group]").length).toBe(1);
  });

  it("DEC-095: a single saver row stays an ordinary card", async () => {
    state.offers = [offer({ offer_id: "s1", buyer_display: "Ana B." })];
    wrap(<OffersSection side="seller" />);
    await screen.findByText("Oak rocking chair");
    expect(document.querySelectorAll("[data-saver-offer-group]").length).toBe(0);
    expect(document.querySelectorAll("[data-offer-row]").length).toBe(1);
  });

  it("DEC-095: the saver's Home to-do says offer, not counteroffer; a real counter keeps 'counteroffer'", () => {
    const saver = offer({ offer_id: "v1", my_side: "buyer", awaiting: "buyer", counter_count: 0 });
    const counter = offer({ offer_id: "c1", my_side: "buyer", awaiting: "buyer", counter_count: 1 });
    const titles = declutterTodos([], [saver, counter], NOW).map((r) => r.item.title);
    // DEC-083 (Q1-17): the buyer's rows name the price they would pay, $22 + 5% + 70c = $23.80, as the Buying card does.
    expect(titles).toContain("Answer the seller's $23.80 offer");
    expect(titles).toContain("Answer the seller's $23.80 counteroffer");
  });

  it("DEC-095: the saver's Say no says the seller's offer ends, not 'this counter ends'", async () => {
    state.offers = [offer({ offer_id: "v1", my_side: "buyer", awaiting: "buyer", counter_count: 0 })];
    wrap(<OffersSection side="buyer" />);
    await screen.findByText("Oak rocking chair");
    fireEvent.click(screen.getByRole("button", { name: /say no/i }));
    const sheet = await screen.findByText(/the seller's offer ends\. Nothing is charged\./);
    expect(sheet.textContent).toBe("\"Oak rocking chair\": the seller's offer ends. Nothing is charged.");
    expect(document.body.textContent).not.toMatch(/this counter ends/);
  });
});
