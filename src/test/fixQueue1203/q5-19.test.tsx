/**
 * Fix queue 12-11, packet Q5-19: FTU-1296 Accept stays off when the Helpr can't take another delivery.
 *
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx | notPickedUp >= 2 | notPickedUp >= 3
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx | disabled={blocked} onClick={() => setPicking(true)} | onClick={() => setPicking(true)}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  vehicle: null as null | { has_car: boolean; has_truck: boolean; second_person: boolean; photo_path: string | null },
  open: [] as unknown[],
  mine: [] as unknown[],
  counts: null as null | { pickup_area: string; open_count: number }[],
  strikes: 0,
  reason: null as string | null,
}));

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/components/payouts/useHiredPayoutPrompt", () => ({ useHiredPayoutPrompt: () => ({ open: false, offer: async () => true, close: () => {} }) }));
vi.mock("@/components/busyAreas/BusyAreasCard", () => ({ BusyAreasCard: () => <section aria-label="Busy right now" /> }));
vi.mock("@/lib/declutter/position", () => ({ currentPosition: async () => ({ lat: 30.5, lng: -91.15 }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/lib/helprTasks/api", () => ({
  fetchMyDeliveryStrikes: async () => state.strikes,
  fetchTaskView: async () => null,
  fetchOpenTasks: async () => state.open,
  fetchMyTasks: async () => state.mine,
  fetchMyRoute: async () => ({ stops: [], miles: 0, drive_minutes: 0, finish_at: null }),
  fetchRouteSuggestions: async () => ({ suggestions: [], reason: state.reason }),
  fetchMyVehicle: async () => state.vehicle,
  fetchOpenCount: async () => state.counts,
  fetchTaskPickupWindows: async () => ({ windows: [], latestPickupAt: null }),
  taskPhotoUrl: async (p: string) => `https://signed.test/${p}`,
  acceptTask: vi.fn(), releaseTask: vi.fn(), markPickedUp: vi.fn(), markDelivered: vi.fn(), reportPickupNoShow: vi.fn(), confirmReceived: vi.fn(),
  saveVehicle: async (hasCar: boolean, hasTruck: boolean, second: boolean, photo: string | null) => {
    state.vehicle = { has_car: hasCar, has_truck: hasTruck, second_person: second, photo_path: photo };
  },
  uploadTaskPhoto: vi.fn(), uploadVehiclePhoto: vi.fn(),
}));
vi.mock("@/lib/helprTasks/online", () => ({ fetchOnlineStatus: async () => null, isOnline: () => false, setOnline: vi.fn() }));
vi.mock("@/lib/declutter/deliveryRaise", () => ({ fetchDeliveryRaiseStatus: async () => null, startDeliveryRaise: vi.fn() }));
vi.mock("@/lib/declutter/deliveryTip", () => ({ fetchMyPaidDeliveryTips: async () => [], fetchTipsOnMyDeliveries: async () => new Map(), startDeliveryTip: vi.fn() }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "none", zipOnFile: false } }) }));

import { DeliverView } from "@/components/declutter/DeclutterDeliveryViews";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const CAR = { has_car: true, has_truck: false, second_person: false, photo_path: null };
const OPEN = {
  task_id: "t1", size: "small", title: "Blue mug", pickup_area: "Downtown", dropoff_area: "Baker", trip_miles: 4,
  miles_to_pickup: 2, take_home_cents: 1600, latest_pickup_at: "2099-11-06T15:00:00Z", open_until: "2099-11-01T15:00:00Z",
};
const MINE = (n: number) => Array.from({ length: n }, (_, k) => ({ task_id: `m${k}`, title: `Item ${k}`, size: "small", status: "accepted", payout_status: null, end_reason: null, take_home_cents: 1200, amount_cents: null, ended_at: null, pickup_slot_start: "2099-11-06T15:00:00Z" }));

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><DeliverView /></QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  state.vehicle = null; state.open = []; state.mine = []; state.counts = null; state.strikes = 0; state.reason = null;
  Element.prototype.scrollIntoView = vi.fn();
});

const CHOOSE = /Choose a pickup time/i;

describe("Q5-19 FTU-1296", () => {
  it("FTU-1296: two deliveries not picked up: one notice above the list and the cards can't be started", async () => {
    state.vehicle = CAR; state.open = [OPEN]; state.mine = MINE(2);
    show();
    expect(await screen.findByText("Pick up one of your deliveries before you take another.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: CHOOSE })).toBeDisabled();
  });

  it("FTU-1296: one in hand: no notice, the card works", async () => {
    state.vehicle = CAR; state.open = [OPEN]; state.mine = MINE(1);
    show();
    expect(await screen.findByRole("button", { name: CHOOSE })).toBeEnabled();
    expect(document.querySelector("[data-take-blocked]")).toBeNull();
  });

  it("FTU-1296: the server's too_many_releases answer shows its words and blocks the cards", async () => {
    state.vehicle = CAR; state.open = [OPEN]; state.reason = "too_many_releases";
    show();
    expect(await screen.findByText(en["ddw.sug.tooManyReleases"])).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: CHOOSE })).toBeDisabled();
  });

  it("FTU-1296: both languages have the notice", () => {
    expect(en["ddw.q519.tooManyTaken"]).toBe("Pick up one of your deliveries before you take another.");
    expect(es["ddw.q519.tooManyTaken"]).toBeTruthy();
  });
});
