/**
 * Fix queue 12-03, packet Q4-112, DEC-089 / DEC-098: a seller who countered too low, or sent an offer to savers by
 * mistake, could not pull it back for 48 hours. Now a counter or reply that waits on the buyer has "Take back my price"
 * (declutter_respond_offer 'withdraw', which the server allows for the seller only on that turn), and an offer to several
 * savers has "Cancel this offer" (declutter_cancel_saver_offer). Proof of the server half:
 * src/test/pglite/q4112SellerTakesBack.pglite.mjs.
 *
 * @mutate src/components/declutter/DeclutterOffersSection.tsx |       {o.status === "open" && o.my_side === "seller" && o.awaiting === "buyer" && ( |       {false && o.status === "open" && o.my_side === "seller" && o.awaiting === "buyer" && (
 * @mutate src/components/declutter/DeclutterOffersSection.tsx |     mutationFn: () => cancelSaverOffer(first.item_id, first.amount_cents), |     mutationFn: () => cancelSaverOffer(first.item_id, 0),
 * @mutate src/lib/i18n/esOfferCards.ts |   "dof.sellerTakeBack": "Retirar mi precio", |   "dof.sellerTakeBack": "Take back my price",
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({ offers: [] as unknown[], respond: vi.fn(async () => "withdrawn"), cancel: vi.fn(async () => 2) }));

vi.mock("@/components/declutter/useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ otherId: null, name: null, avatarUrl: null, first: null, who: "the buyer" }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyOffers: async () => state.offers,
  fetchMyCart: async () => [],
  fetchItemHandovers: async () => [],
  respondOffer: (...a: unknown[]) => (state.respond as (...x: unknown[]) => Promise<string>)(...a),
  cancelSaverOffer: (...a: unknown[]) => (state.cancel as (...x: unknown[]) => Promise<number>)(...a),
}));
vi.mock("@/components/declutter/BuyerTotal", () => ({ BuyerTotal: () => null }));

import { OffersSection } from "@/components/declutter/DeclutterOffersSection";
import type { MyOffer } from "@/lib/declutter/api";
import { enDeclOffers } from "@/lib/i18n/enDeclOffers";
import { esDeclOffers } from "@/lib/i18n/esDeclOffers";
import { enOfferCards } from "@/lib/i18n/enOfferCards";
import { esOfferCards } from "@/lib/i18n/esOfferCards";

const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
function offer(over: Partial<MyOffer>): MyOffer {
  return {
    offer_id: "x", item_id: "i1", item_title: "Oak rocking chair", my_side: "seller", amount_cents: 2200, awaiting: "buyer",
    status: "open", respond_by: hours(47), counter_count: 0, current_price_cents: 3000, floor_price_cents: null, updated_at: "2026-12-10",
    ...over,
  } as MyOffer;
}
function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

beforeEach(() => { state.respond.mockClear(); state.cancel.mockClear(); });

describe("DEC-098: the seller takes back a counter that waits on the buyer", () => {
  it("DEC-098: a counter waiting on the buyer shows Take back my price, and confirming withdraws that offer", async () => {
    state.offers = [offer({ offer_id: "c1", counter_count: 1, amount_cents: 4000 })];
    wrap(<OffersSection side="seller" />);
    fireEvent.click(await screen.findByRole("button", { name: "Take back my price" }));
    const sheet = await screen.findByText(/your price of \$40(\.00)? ends and the buyer is told\. Nothing is charged\./);
    expect(sheet.textContent).toContain("Oak rocking chair");
    fireEvent.click(screen.getByRole("button", { name: "Take it back" }));
    await waitFor(() => expect(state.respond).toHaveBeenCalledWith("c1", "withdraw", null));
  });

  it("DEC-098: on the seller's own turn there is no take back (Say no is theirs), and the buyer's row keeps the buyer's wording", async () => {
    state.offers = [offer({ offer_id: "m1", awaiting: "seller", my_side: "seller", counter_count: 0, amount_cents: 900 })];
    const a = wrap(<OffersSection side="seller" />);
    await screen.findByText("Oak rocking chair");
    expect(screen.queryByRole("button", { name: "Take back my price" })).toBeNull();
    a.unmount();
    state.offers = [offer({ offer_id: "b1", my_side: "buyer", awaiting: "seller" })];
    wrap(<OffersSection side="buyer" />);
    expect(await screen.findByRole("button", { name: "Take back my offer" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Take back my price" })).toBeNull();
  });
});

describe("DEC-089: the seller cancels an offer sent to savers", () => {
  it("DEC-089: the group card has Cancel this offer, and confirming ends the send for that item and price", async () => {
    state.offers = [
      offer({ offer_id: "s1", buyer_display: "Ana B." }),
      offer({ offer_id: "s2", buyer_display: "Cole D." }),
      offer({ offer_id: "s3", buyer_display: "Eve F." }),
    ];
    wrap(<OffersSection side="seller" />);
    const card = (await screen.findByText("Your offer to 3 people who saved it")).closest("[data-saver-offer-group]") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Cancel this offer" }));
    await screen.findByText(/the \$22(\.00)? price ends for everyone who got it, and each of them is told\./);
    fireEvent.click(screen.getByRole("button", { name: "Cancel offer" }));
    await waitFor(() => expect(state.cancel).toHaveBeenCalledWith("i1", 2200));
  });
});

describe("Q4-112: every new word has Spanish", () => {
  it("DEC-089 DEC-098: the dof.* take-back keys exist in English and Spanish, none the same", () => {
    const keys = Object.keys({ ...enDeclOffers, ...enOfferCards }).filter((k) => /^dof\.(sellerTakeBack|swd|saverCancel|sc)/.test(k));
    expect(keys.length).toBeGreaterThanOrEqual(11);
    for (const k of keys) {
      const es = ({ ...esDeclOffers, ...esOfferCards } as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe(({ ...enDeclOffers, ...enOfferCards } as Record<string, string>)[k]);
    }
  });
});
