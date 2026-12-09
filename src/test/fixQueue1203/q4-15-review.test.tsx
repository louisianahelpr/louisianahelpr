/**
 * Fix queue 12-03, Q4-15 review round: taking a delivery asks for notifications (FTU-1270), My Declutter names Saved
 * (FTU-1058), and a first sale with a saved place but no saved times says the times once (FTU-1229).
 *
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |       offerPushAfterAction("delivery"); |       void 0;
 * @mutate src/components/declutter/RouteSuggestions.tsx |       offerPushAfterAction("delivery"); |       void 0;
 * @mutate src/lib/pushAskWords.ts | "online", "delivery", "asked", | "online", "asked",
 * @mutate src/components/declutter/declutterMineItems.ts |     return l.value === "buying" && savedCount > 0 ? [row, | return false ? [row,
 * @mutate src/components/declutter/DeclutterHomeView.tsx | items: declutterMineItems(lists.map((l) => ({ ...l, label: tr(l.labelKey) })), savedCount, | items: declutterMineItems(lists.map((l) => ({ ...l, label: tr(l.labelKey) })), 0,
 * @mutate src/components/declutter/SellOneScreen.tsx | first.needs?.times ? [] : windows | windows
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({
  open: [] as unknown[],
  suggestions: [] as unknown[],
  accepts: [] as unknown[][],
}));

// DEC-200 (Q1-18): the Deliver screens read the one-time setup fee; none owed here.
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/components/DateTimeField", () => ({
  DateTimeField: ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => (
    <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/components/payouts/useHiredPayoutPrompt", () => ({ useHiredPayoutPrompt: () => ({ open: false, offer: async () => true, close: () => {} }) }));
vi.mock("@/components/busyAreas/BusyAreasCard", () => ({ BusyAreasCard: () => null }));
vi.mock("@/lib/declutter/position", () => ({ currentPosition: async () => ({ lat: 30.5, lng: -91.15 }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/lib/helprTasks/api", () => ({
  fetchMyDeliveryStrikes: async () => 0,
  fetchTaskView: async () => null,
  fetchOpenTasks: async () => state.open,
  fetchMyTasks: async () => [],
  fetchMyRoute: async () => ({ stops: [], miles: 0, drive_minutes: 0, finish_at: null }),
  fetchRouteSuggestions: async () => ({ suggestions: state.suggestions, reason: state.suggestions.length ? null : "none_near" }),
  fetchMyVehicle: async () => ({ has_car: true, has_truck: false, second_person: false, photo_path: null }),
  fetchOpenCount: async () => null,
  fetchTaskPickupWindows: async () => ({ windows: [{ weekday: 6, starts: "09:00", ends: "12:00" }], latestPickupAt: null }),
  taskPhotoUrl: async (p: string) => `https://signed.test/${p}`,
  idSheetOpened: () => false,
  acceptTask: async (...a: unknown[]) => {
    state.accepts.push(a);
    state.open = [];
    state.suggestions = [];
  },
  releaseTask: vi.fn(), markPickedUp: vi.fn(), markDelivered: vi.fn(), reportPickupNoShow: vi.fn(), confirmReceived: vi.fn(),
  saveVehicle: vi.fn(), uploadTaskPhoto: vi.fn(), uploadVehiclePhoto: vi.fn(),
}));
vi.mock("@/lib/helprTasks/online", () => ({ fetchOnlineStatus: async () => null, isOnline: () => false, setOnline: vi.fn() }));
vi.mock("@/lib/declutter/deliveryRaise", () => ({ fetchDeliveryRaiseStatus: async () => null, startDeliveryRaise: vi.fn() }));
vi.mock("@/lib/declutter/deliveryTip", () => ({ fetchMyPaidDeliveryTips: async () => [], fetchTipsOnMyDeliveries: async () => new Map(), startDeliveryTip: vi.fn() }));

import { DeliverView } from "@/components/declutter/DeclutterDeliveryViews";
import { RouteSuggestions } from "@/components/declutter/RouteSuggestions";
import { JOB_ACTION_EVENT } from "@/hooks/useNotificationPermissionPrompt";
import { pushAskWords } from "@/lib/pushAskWords";
import { esPushAsk } from "@/lib/i18n/esPushAsk";
import { declutterMineItems } from "@/components/declutter/declutterMineItems";
import MySectionSheet from "@/components/sections/MySectionSheet";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { pickupLines } from "@/components/declutter/SellingSettingsRows";
import { FIRST_SALE_WINDOWS } from "@/components/declutter/DeclutterPickupTimes";
import { blankComments } from "@/test/helpers/blankNonCode";

const OPEN = {
  task_id: "t1", size: "small", title: "Blue mug", pickup_area: "Downtown", dropoff_area: "Baker", trip_miles: 4,
  miles_to_pickup: 2, take_home_cents: 1600, latest_pickup_at: "2099-11-06T15:00:00Z", open_until: "2099-11-01T15:00:00Z",
};
const SUGGESTION = {
  task_id: "t2", title: "Oak chair", size: "large", pickup_area: "Mid-City", dropoff_area: "Zachary", trip_miles: 6,
  take_home_cents: 1800, extra_minutes: 9, extra_miles: 3, pickup_slot_start: "2099-11-06T15:00:00Z", latest_pickup_at: "2099-11-06T18:00:00Z",
};

function show(el: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
}
const code = (f: string) => blankComments(readFileSync(f, "utf8"));

let asks: unknown[] = [];
const listen = (e: Event) => asks.push((e as CustomEvent).detail?.context);
beforeEach(() => {
  state.open = [OPEN];
  state.suggestions = [];
  state.accepts = [];
  asks = [];
  sessionStorage.clear();
  window.addEventListener(JOB_ACTION_EVENT, listen);
});
afterEach(() => {
  window.removeEventListener(JOB_ACTION_EVENT, listen);
  cleanup();
});

describe("FTU-1270: taking a delivery asks for notifications", () => {
  it("FTU-1270: Accept delivery on an open delivery offers the 'delivery' ask once it is taken", async () => {
    show(<DeliverView />);
    await screen.findByText("Blue mug");
    fireEvent.click(screen.getByRole("button", { name: "Choose a pickup time" }));
    const group = await screen.findByRole("group", { name: /^Pickup time on / });
    fireEvent.click(group.querySelector("button") as HTMLButtonElement);
    expect(asks).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Accept delivery" }));
    await waitFor(() => expect(state.accepts).toHaveLength(1));
    await waitFor(() => expect(asks).toContain("delivery"));
  });

  it("FTU-1270: Add to my route on a delivery on your way offers the 'delivery' ask once it is taken", async () => {
    state.open = [];
    state.suggestions = [SUGGESTION];
    show(<RouteSuggestions />);
    fireEvent.click(await screen.findByRole("button", { name: "Add to my route" }));
    await waitFor(() => expect(state.accepts).toEqual([["t2", SUGGESTION.pickup_slot_start]]));
    await waitFor(() => expect(asks).toEqual(["delivery"]));
  });

  it("FTU-1270: the 'delivery' ask has its own words in English and Spanish", () => {
    expect(pushAskWords("delivery")).toEqual({
      title: "Want a ping about this delivery?",
      body: "We'll let you know if the pickup time changes or the seller messages you. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
    });
    expect(esPushAsk["pushAsk.delivery.title"]).toMatch(/^¿Quiere un aviso/);
    expect(esPushAsk["pushAsk.delivery.body"]).toContain("Ajustes");
  });
});

describe("FTU-1058: My Declutter names Saved", () => {
  const lists = [
    { value: "buying", label: "Buying", count: 2 },
    { value: "selling", label: "Selling", quiet: 3 },
    { value: "deliver", label: "Deliver" },
    { value: "free", label: "Free" },
  ];

  it("FTU-1058: the phone menu has Saved (n) under Buying, linking to the Saved list", () => {
    const items = declutterMineItems(lists, 4, (n) => enDeclutter["decl.mine.saved"].replace("{n}", String(n)));
    expect(items.map((i) => i.key)).toEqual(["buying", "saved", "selling", "deliver", "free"]);
    show(<MySectionSheet menu={{ title: "My Declutter", items }} open onOpenChange={() => {}} />);
    const saved = screen.getByRole("link", { name: "Saved (4)" });
    expect(saved.getAttribute("href")).toBe("/declutter?tab=buying#declutter-saved");
    expect(esDeclutter["decl.mine.saved"]).toBe("Guardados ({n})");
  });

  it("FTU-1058: with nothing saved the menu has no Saved row", () => {
    const items = declutterMineItems(lists, 0, (n) => `Saved (${n})`);
    expect(items.map((i) => i.key)).toEqual(["buying", "selling", "deliver", "free"]);
  });

  it("FTU-1058: Declutter's menu counts Saved from the hearts' read", () => {
    const src = code("src/components/declutter/DeclutterHomeView.tsx");
    expect(src).toContain('queryKey: ["declutter", "watching", user?.id ?? ""], queryFn: () => fetchWatching(user?.id ?? "")');
    expect(src).toContain('items: declutterMineItems(lists.map((l) => ({ ...l, label: tr(l.labelKey) })), savedCount, (n) => tr("decl.mine.saved", { n }))');
  });
});

describe("FTU-1229: a saved place but no saved times says the times once", () => {
  it("FTU-1229: the Pickup row keeps the place and leaves the starting times to the Pickup box", () => {
    const withTimes = pickupLines({ ways: ["porch"], places: [], areaLabel: "Mid-City", windows: FIRST_SALE_WINDOWS });
    expect(withTimes[0]).toMatch(/Mid-City · .*5:00/);
    const without = pickupLines({ ways: ["porch"], places: [], areaLabel: "Mid-City", windows: [] });
    expect(without).toEqual(["Porch · Mid-City"]);
    const sell = code("src/components/declutter/SellOneScreen.tsx");
    expect(sell).toContain("usePickupLines(savedWays, form.areaLabel, first.needs?.times ? [] : windows, !!user)");
  });
});
