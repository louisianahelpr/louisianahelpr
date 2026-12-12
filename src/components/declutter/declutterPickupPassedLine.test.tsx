/**
 * Walk 3 DS3-3 (12-1): the seller's sold pickup / meetup card kept "Next: have it ready at the door" after the pickup
 * time had passed, and with the buyer's no-show report open. It now says what to do: answer the report by its
 * deadline, or tap one of the two buttons the card shows from that moment (Picked up / They didn't show).
 *
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx |   const reportedBy = row?.no_show_answer_by ?? null; |   const reportedBy = null as string \| null;
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx | if (!row?.no_show_reported_at && pickupTimeOver(booking)) return | if (false) return
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx |   const waitingSeller = o.side === "seller" && o.at === 1 && o.handover !== "porch" && !o.done; |   const waitingSeller = o.at === 1 && o.handover !== "porch" && !o.done;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { orderWhen } from "@/lib/declutter/timeLeft";

const state = vi.hoisted(() => ({ handover: {} as Record<string, unknown> }));
vi.mock("./useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ otherId: null, name: null, avatarUrl: null, first: null, who: "the buyer" }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
// DEC-289 (fix queue 12-03): the pre-handover "You get" reads the seller's open fee debts; none here.
vi.mock("@/components/money/payoutProblems", async (orig) => ({ ...(await orig<object>()), useFeesOwed: () => ({ data: [] }) }));
vi.mock("@/lib/declutter/orderPickupTimes", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/orderPickupTimes")>()), fetchOrderPickupTimes: async () => [] }));
vi.mock("@/lib/declutter/handover", () => ({
  fetchMyHandover: async () => ({ set_out_at: null, picked_up_at: null, confirmed_at: null, status: "waiting", ...state.handover }),
  handoverPhotoUrl: async () => null,
}));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" }, profile: { stripe_account_id: "acct_x", stripe_payouts_enabled: true }, isAdmin: false }) }));
vi.mock("./useMyPaidCents", () => ({ useMyPaidCents: () => new Map() }));

import { PickupStatus } from "./DeclutterPorchHandover";

const PAST = new Date(Date.now() - 2 * 3_600_000).toISOString();
const SOON = new Date(Date.now() + 2 * 3_600_000).toISOString();
const PASSED = "The pickup time passed. Tap Mark picked up if they came, or They didn't show.";

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}
const line = () => document.querySelector("[data-pickup-status]")?.textContent ?? "";

describe("DS3-3: the seller's pickup card stops saying 'have it ready' once the time has passed", () => {
  beforeEach(() => { state.handover = {}; });

  it("before the pickup time it still says to have it ready at the door", async () => {
    wrap(<PickupStatus orderId="o1" handover="pickup_home" side="seller" slot={SOON} itemsCents={3000} />);
    expect(await screen.findByText(/have it ready at the door/)).toBeInTheDocument();
    expect(line()).not.toContain(PASSED);
  });

  it("after the pickup time, with nothing marked, it points at the two buttons", async () => {
    wrap(<PickupStatus orderId="o1" handover="pickup_home" side="seller" slot={PAST} itemsCents={3000} />);
    expect(await screen.findByText(PASSED)).toBeInTheDocument();
    expect(line()).not.toContain("have it ready at the door");
  });

  it("a meetup whose time passed says the same", async () => {
    wrap(<PickupStatus orderId="o1" handover="meetup" side="seller" slot={PAST} itemsCents={3000} />);
    expect(await screen.findByText(PASSED)).toBeInTheDocument();
    expect(line()).not.toContain("Meet the buyer");
  });

  it("with the buyer's no-show report open it is the seller's deadline", async () => {
    const by = new Date(Date.now() + 20 * 3_600_000).toISOString();
    state.handover = { no_show_reported_at: PAST, no_show_answer_by: by };
    wrap(<PickupStatus orderId="o1" handover="pickup_home" side="seller" slot={PAST} itemsCents={3000} />);
    expect(await screen.findByText(`Next: answer the buyer's report by ${orderWhen(by)}`)).toBeInTheDocument();
    expect(line()).not.toContain("have it ready at the door");
    expect(line()).not.toContain(PASSED);
  });

  it("the buyer's card is unchanged after the time", async () => {
    wrap(<PickupStatus orderId="o1" handover="pickup_home" side="buyer" slot={PAST} itemsCents={3000} />);
    await screen.findByText(/· seller's home/);
    expect(line()).not.toContain(PASSED);
  });
});
