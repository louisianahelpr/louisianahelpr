/**
 * DEC-222 (Declutter deep audit 12-03): the Deliver explainer and the card being booked say that the first delivery
 * asks for a one-time Stripe ID check (and the bank account for the pay), so Accept never opens the ID sheet out of
 * nowhere. A verified member is not told again.
 *
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |           <IdOnceNote /> |
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |   if (!me \|\| identityView(me.idv_status) === "verified") return null; |   if (!me) return null;
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |   if (!useIdentityCheckOnStore()) return null; |   void useIdentityCheckOnStore();
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  open: [] as unknown[],
  mine: [] as unknown[],
  windowReads: [] as string[],
  calls: [] as unknown[][],
  toasts: [] as { msg: string; opts?: { action?: { label: string } } }[],
}));

// DEC-200 (Q1-18): the Deliver screens read the one-time setup fee; none owed here.
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/components/DateTimeField", () => ({
  DateTimeField: ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => (
    <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: (msg: string, opts?: { action?: { label: string } }) => { state.toasts.push({ msg, opts }); }, error: vi.fn() }),
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/components/payouts/useHiredPayoutPrompt", () => ({ useHiredPayoutPrompt: () => ({ open: false, offer: async () => true, close: () => {} }) }));
vi.mock("@/components/busyAreas/BusyAreasCard", () => ({ BusyAreasCard: () => null }));
vi.mock("@/lib/declutter/position", () => ({ currentPosition: async () => ({ lat: 30.5, lng: -91.15 }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/lib/helprTasks/api", () => ({
  // FTU-1262 (fix queue 12-03 Q1-07): the Helpr's own delivery strike count (helpr_my_delivery_strikes).
  fetchMyDeliveryStrikes: async () => 0,
  fetchTaskView: async () => null,
  fetchOpenTasks: async () => state.open,
  fetchMyTasks: async () => state.mine,
  fetchMyRoute: async () => ({ stops: [], miles: 0, drive_minutes: 0, finish_at: null }),
  fetchRouteSuggestions: async () => ({ suggestions: [], reason: "none_near" }),
  fetchMyVehicle: async () => ({ has_car: true, has_truck: false, second_person: false, photo_path: null }),
  fetchOpenCount: async () => null,
  fetchTaskPickupWindows: async (taskId: string) => {
    state.windowReads.push(taskId);
    return { windows: [{ weekday: 6, starts: "09:00", ends: "12:00" }], latestPickupAt: null };
  },
  taskPhotoUrl: async (p: string) => `https://signed.test/${p}`,
  acceptTask: async (...a: unknown[]) => {
    state.calls.push(["accept", ...a]);
    // The server took it: it leaves the open list.
    state.open = [];
  },
  releaseTask: vi.fn(), markPickedUp: vi.fn(), markDelivered: vi.fn(), reportPickupNoShow: vi.fn(), confirmReceived: vi.fn(),
  saveVehicle: async (...a: unknown[]) => { state.calls.push(["vehicle", ...a]); },
  uploadTaskPhoto: vi.fn(), uploadVehiclePhoto: vi.fn(),
}));
vi.mock("@/lib/helprTasks/online", () => ({ fetchOnlineStatus: async () => null, isOnline: () => false, setOnline: vi.fn() }));
vi.mock("@/lib/declutter/deliveryRaise", () => ({ fetchDeliveryRaiseStatus: async () => null, startDeliveryRaise: vi.fn() }));
vi.mock("@/lib/declutter/deliveryTip", () => ({ fetchMyPaidDeliveryTips: async () => [], fetchTipsOnMyDeliveries: async () => new Map(), startDeliveryTip: vi.fn() }));

import { DeliverView } from "./DeclutterDeliveryViews";

const idv = vi.hoisted(() => ({ status: null as string | null, switchOn: true }));
vi.mock("@/lib/identityCheckSwitch", async (orig) => ({
  ...(await orig<typeof import("@/lib/identityCheckSwitch")>()),
  useIdentityCheckOnStore: () => idv.switchOn,
}));
vi.mock("@/lib/identityCheck", async (orig) => ({
  ...(await orig<typeof import("@/lib/identityCheck")>()),
  useMyIdentityProfile: () => ({ idv_status: idv.status, is_seed: false }),
}));

import { DeliverView } from "./DeclutterDeliveryViews";
import { t as tl } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeliverId";

const OPEN = {
  task_id: "t1", size: "small", title: "Blue mug", pickup_area: "Downtown", dropoff_area: "Baker", trip_miles: 4,
  miles_to_pickup: 2, take_home_cents: 1600, latest_pickup_at: "2099-11-06T15:00:00Z", open_until: "2099-11-01T15:00:00Z",
};

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><DeliverView /></QueryClientProvider>);
}

beforeEach(() => {
  state.open = [OPEN];
  state.mine = [];
  state.windowReads = [];
  state.calls = [];
  state.toasts = [];
  idv.status = null;
  idv.switchOn = true;
});

const NOTE = "Before your first delivery, you verify your ID once with Stripe (about 2 minutes).";

describe("DEC-222: the one-time ID check is said before Accept", () => {
  it("the explainer names the ID check (switch on) and the bank account (always)", () => {
    expect(tl("ddv.q4.howBodyId")).toContain("Stripe checks it once, with a selfie, when you take your first delivery (about 2 minutes), and you add the bank account your pay goes to.");
    expect(tl("ddv.howBody")).toContain("Before your first payout, you add the bank account your pay goes to.");
    expect(tl("ddv.howBody")).not.toMatch(/\bID\b/);
  });

  it("a member not verified yet sees the note while picking a time; nothing before they start picking", async () => {
    show();
    await screen.findByText("Blue mug");
    expect(screen.queryByText(NOTE)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Choose a pickup time" }));
    await screen.findByRole("group", { name: /^Pickup time on / });
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
  });

  it("with the identity_check switch off, Accept asks for no ID, so nothing is said", async () => {
    idv.switchOn = false;
    show();
    await screen.findByText("Blue mug");
    fireEvent.click(screen.getByRole("button", { name: "Choose a pickup time" }));
    await screen.findByRole("group", { name: /^Pickup time on / });
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("a verified member is not told again", async () => {
    idv.status = "verified";
    show();
    await screen.findByText("Blue mug");
    fireEvent.click(screen.getByRole("button", { name: "Choose a pickup time" }));
    await screen.findByRole("group", { name: /^Pickup time on / });
    // The ID status is read synchronously in this mock, so its absence is final once the times show.
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
