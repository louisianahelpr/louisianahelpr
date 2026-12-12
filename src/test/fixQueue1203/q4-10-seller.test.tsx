/**
 * Fix queue 1203, packet Q4-10, DEC-165 (seller half, the second checker's fold): after the seller taps Picked up /
 * Handed over WITHOUT a photo, only seller_confirmed_at is set, so the seller's own tracker stayed at "booked" and kept
 * saying the pickup time passed. The seller's tap now moves their tracker at a door pickup or meetup.
 *
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx | (side === "seller" && handover !== "porch" && h.data?.seller_confirmed_at) | (false && h.data?.seller_confirmed_at)
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({ handover: {} as Record<string, unknown> }));
// DEC-289 (fix queue 12-03): the seller's open fee debts and manager shares are read for "You get"; none here.
vi.mock("@/components/money/payoutProblems", async (orig) => ({ ...(await orig<object>()), useFeesOwed: () => ({ data: [] }) }));
vi.mock("@/components/declutter/useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ otherId: null, name: null, avatarUrl: null, first: null, who: "the buyer" }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/lib/declutter/orderPickupTimes", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/orderPickupTimes")>()), fetchOrderPickupTimes: async () => [] }));
vi.mock("@/lib/declutter/handover", () => ({
  fetchMyHandover: async () => ({ set_out_at: null, picked_up_at: null, confirmed_at: null, status: "waiting", ...state.handover }),
  handoverPhotoUrl: async () => null,
}));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" }, profile: { stripe_account_id: "acct_x", stripe_payouts_enabled: true }, isAdmin: false }) }));
vi.mock("@/components/declutter/useMyPaidCents", () => ({ useMyPaidCents: () => new Map() }));

import { PickupStatus } from "@/components/declutter/DeclutterPorchHandover";

const PAST = new Date(Date.now() - 2 * 3_600_000).toISOString();
const PASSED = "The pickup time passed. Tap Mark picked up if they came, or They didn't show.";

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}
const line = () => document.querySelector("[data-pickup-status]")?.textContent ?? "";

describe("DEC-165: the seller's Picked up / Handed over moves their own tracker, photo or not", () => {
  beforeEach(() => { state.handover = {}; });

  it("DEC-165: door pickup, seller tapped Picked up with no photo: 'Picked up.', not 'the pickup time passed'", async () => {
    state.handover = { seller_confirmed_at: PAST };
    wrap(<PickupStatus orderId="o1" handover="pickup_home" side="seller" slot={PAST} itemsCents={3000} />);
    expect(await screen.findByText("Picked up.")).toBeInTheDocument();
    expect(line()).not.toContain(PASSED);
  });

  it("DEC-165: meetup, seller tapped Handed over with no photo: 'Met.'", async () => {
    state.handover = { seller_confirmed_at: PAST };
    wrap(<PickupStatus orderId="o1" handover="meetup" side="seller" slot={PAST} itemsCents={3000} />);
    expect(await screen.findByText("Met.")).toBeInTheDocument();
  });

  it("DEC-165: nothing tapped yet still points at the two buttons", async () => {
    wrap(<PickupStatus orderId="o1" handover="pickup_home" side="seller" slot={PAST} itemsCents={3000} />);
    expect(await screen.findByText(PASSED)).toBeInTheDocument();
  });
});
