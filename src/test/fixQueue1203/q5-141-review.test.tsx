/**
 * Fix queue 1203 Q5-141, reviewer follow-ups:
 * FTU-0829 / FTU-1170: a booked door pickup's next-step line names the way as checkout does ("seller's home"), not
 * "at the door".
 * FTU-0837: the seller's card (PickupStatus) says "Checking it", not "Done", while the buyer's 24 hours run.
 *
 * @mutate src/components/declutter/BuyingOrders.tsx | return info(t("dbuy.nx.doorChosenHome", { chosen })); | return info(t("dbuy.nx.doorChosen", { chosen }));
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx |   const checkUntil = useBuyerCheckWindow(orderId, h.data?.status === "handed_over"); |   const checkUntil = null as string \| null;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({ handover: {} as Record<string, unknown> }));
// DEC-289 (fix queue 12-03): the seller's open fee debts and manager shares are read for "You get"; none here.
vi.mock("@/components/money/payoutProblems", async (orig) => ({ ...(await orig<object>()), useFeesOwed: () => ({ data: [] }) }));
vi.mock("@/components/declutter/useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ otherId: null, name: null, avatarUrl: null, first: null, who: "the buyer" }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/lib/declutter/orderPickupTimes", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/orderPickupTimes")>()), fetchOrderPickupTimes: async () => [] }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyHandover: async () => ({ set_out_at: null, picked_up_at: null, confirmed_at: null, status: "waiting", ...state.handover }),
  handoverPhotoUrl: async () => null,
}));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" }, profile: { stripe_account_id: "acct_x", stripe_payouts_enabled: true }, isAdmin: false }) }));
vi.mock("@/components/declutter/useMyPaidCents", () => ({ useMyPaidCents: () => new Map() }));

import { PickupStatus } from "@/components/declutter/DeclutterPorchHandover";
import { buyerNextStep } from "@/components/declutter/BuyingOrders";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}
const bar = () => document.querySelector("[data-order-steps]")?.textContent ?? "";

describe("FTU-0829 FTU-1170: a booked door pickup's next-step line uses the checkout name", () => {
  const facts = { handover: "pickup_home" as const, side: "buyer" as const, booked: true, done: false };
  it("says seller's home, never at the door", () => {
    const v = buyerNextStep(facts, "Sat 10 AM", null, null, null, { chosen: "Sat 10 AM", by: null });
    expect(v.text).toBe("Pickup Sat 10 AM · seller's home");
    expect(v.text).not.toContain("at the door");
    expect(es["dbuy.nx.doorChosenHome"]).toBe("Recogida {chosen} · casa del vendedor");
    expect(en["ho.title.pickup_home"]).toBe("Meet at the seller's home");
  });
});

describe("FTU-0837: the seller's pickup card says Checking it during the buyer's 24 hours", () => {
  beforeEach(() => { state.handover = {}; });

  it("handed over an hour ago: Checking it, not Done", async () => {
    state.handover = { status: "handed_over", confirmed_at: new Date(Date.now() - 3_600_000).toISOString(), picked_up_at: new Date(Date.now() - 3_600_000).toISOString() };
    wrap(<PickupStatus orderId="o1" handover="pickup_home" side="seller" slot={null} itemsCents={3000} />);
    expect(await screen.findByText("Checking it")).toBeInTheDocument();
    expect(bar()).not.toContain("Done");
  });

  it("handed over two days ago: Done", async () => {
    const old = new Date(Date.now() - 48 * 3_600_000).toISOString();
    state.handover = { status: "handed_over", confirmed_at: old, picked_up_at: old };
    wrap(<PickupStatus orderId="o2" handover="pickup_home" side="seller" slot={null} itemsCents={3000} />);
    expect(await screen.findByText("Done")).toBeInTheDocument();
    expect(bar()).not.toContain("Checking it");
  });
});
