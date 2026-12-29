/**
 * Accepting your last waiting offer asks "Close your Wanted post?", and the question must stay until it is answered.
 * Buying draws the offers near the top while one waits on the buyer and lower down when none does, so the accept itself
 * moved the list; React built it again and the open question was gone with it, the post still matching (e2e-journeys
 * 52516102489, 2026-12-29). One key keeps it the same list in both places. declutterWantedCloseAfterAccept.test.tsx
 * mounts the list alone, where it never moves.
 *
 * @mutate src/components/declutter/DeclutterBuyingViews.tsx | {offers.has && offers.toAnswer && <OffersSection key="offers" | {offers.has && offers.toAnswer && <OffersSection key="first"
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const REPLY = {
  offer_id: "o4", item_id: "i1", item_title: "Blue enamel mug", my_side: "buyer", amount_cents: 1200, awaiting: "buyer",
  status: "open", respond_by: new Date(Date.now() + 47 * 3_600_000).toISOString(), counter_count: 1, current_price_cents: 1500,
  floor_price_cents: null, updated_at: "2026-10-31", from_wanted: true, open_wanted_id: "b0000000-0000-4000-8000-000000000001",
};
const state = vi.hoisted(() => ({ offers: [] as Record<string, unknown>[], reads: 0 }));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" } }) }));
vi.mock("./BuyingOrders", () => ({
  useBuyingTracker: () => ({ ready: true, views: new Map(), checkouts: 0, ended: [], counts: { needs_you: 0, in_progress: 0, done: 0, cancelled: 0 }, live: [], pickupsSettled: true, loading: false, failed: false }),
  bucketChips: () => [], EndedLine: () => null, pickupDayHeld: () => () => false,
}));
vi.mock("./DeclutterTradeViews", () => ({ CartView: () => null }));
vi.mock("./DeclutterTabParts", async (orig) => ({ ...(await orig<object>()), PaidOrders: () => null }));
vi.mock("./DeclutterHandoverViews", () => ({ PaidOrdersSection: () => null }));
vi.mock("./DeclutterPickupDayCard", () => ({ PickupDayCard: () => null }));
vi.mock("./DeclutterPaySettling", () => ({ usePaySettling: () => ({ settling: false }) }));
vi.mock("./DeclutterFreeClaim", () => ({ FreePauseLine: () => null, MyFreeAsks: () => null, useMyFreeAsks: () => ({ data: [] }) }));
vi.mock("./DeclutterWatching", () => ({ WatchingList: () => null }));
vi.mock("./DeclutterBundleRequests", () => ({ BundleRequestsSection: () => <p>bundle asks</p>, useBuyerBundleAskCount: () => 0 }));
vi.mock("./DeclutterTradeOffers", () => ({ TradeOffersSection: () => null }));
vi.mock("./useMyTrades", () => ({ useMyTrades: () => ({ isLoading: false, data: [] }) }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchItemHandovers: async () => null,
  fetchMyCart: async () => [],
  fetchMyOffers: async () => { state.reads++; return state.offers; },
  respondOffer: async () => { state.offers = [{ ...REPLY, status: "accepted", awaiting: "seller" }]; return "accepted"; },
}));

import { BuyingDash } from "./DeclutterBuyingViews";

const sheet = (id: string) => document.querySelector<HTMLElement>(`[data-confirm-sheet="${id}"]`);
const offersComeFirst = () => {
  // hidden: an open sheet takes the page behind it out of the accessibility tree.
  const list = screen.getByRole("region", { name: "Your offers", hidden: true });
  return !!(list.compareDocumentPosition(screen.getByText("bundle asks")) & Node.DOCUMENT_POSITION_FOLLOWING);
};

describe("Buying: accepting the last waiting offer", () => {
  beforeEach(() => { state.offers = [REPLY]; state.reads = 0; });

  it("the list moves down, and the question about the Wanted post stays open", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter><BuyingDash todo={null} /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(offersComeFirst()).toBe(true);
    await waitFor(() => expect(sheet("accept-offer")).not.toBeNull());
    fireEvent.click(within(sheet("accept-offer")!).getByRole("button", { name: "Accept" }));
    // The refreshed read is in and the list has moved below the other asks.
    await waitFor(() => { expect(state.reads).toBeGreaterThan(1); expect(offersComeFirst()).toBe(false); });
    await waitFor(() => expect(sheet("close-wanted-after-accept")).not.toBeNull());
    expect(within(sheet("close-wanted-after-accept")!).getByRole("button", { name: "Keep it open" })).toBeInTheDocument();
  });
});
