/**
 * Fix queue 12-11, packet Q5-18: Declutter Deliver tab (DEC-223, FTU-1001, FTU-1005, FTU-1007, FTU-1281, FTU-1285,
 * FTU-1286, FTU-1292, FTU-1293) and the list's V-208 / V-209. V-035 is confirmed already fixed on the train.
 *
 * @mutate src/components/declutter/deliveryEndLine.ts |   if (t.status === "cancelled") return tl("ddw.q518.endCancelled"); |   if (false) return tl("ddw.q518.endCancelled");
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx | {explainerFolded === true ? <DeliverExplainer collapsed /> : intro} | {setUp ? <DeliverExplainer collapsed /> : intro}
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx | {inHand && showMine && yourDeliveries} | {yourDeliveries}
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx | {!inHand && showMine && yourDeliveries} | {!inHand && yourDeliveries}
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx | <Link to="/profile?tab=payment" className="underline font-semibold" data-pay-failed-link=""> | <Link to="/profile" className="underline font-semibold" data-pay-failed-link="">
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx | variant="primary" size="md" className="w-full sm:w-auto" | variant="primary" size="md" className="w-full"
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

const state = vi.hoisted(() => ({
  vehicle: null as null | { has_car: boolean; has_truck: boolean; second_person: boolean; photo_path: string | null },
  open: [] as unknown[],
  mine: [] as unknown[],
  counts: null as null | { pickup_area: string; open_count: number }[],
  strikes: 0,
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
  fetchRouteSuggestions: async () => ({ suggestions: [], reason: "none_near" }),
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
import { myTaskEndLine } from "@/components/declutter/deliveryEndLine";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const src = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../..", p), "utf8"));
const CAR = { has_car: true, has_truck: false, second_person: false, photo_path: null };
const OPEN = {
  task_id: "t1", size: "small", title: "Blue mug", pickup_area: "Downtown", dropoff_area: "Baker", trip_miles: 4,
  miles_to_pickup: 2, take_home_cents: 1600, latest_pickup_at: "2099-11-06T15:00:00Z", open_until: "2099-11-01T15:00:00Z",
};
const DONE = { task_id: "m1", title: "Old lamp", size: "small", status: "confirmed", payout_status: "failed", end_reason: null, take_home_cents: 1200, amount_cents: 1200, ended_at: null };

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><DeliverView /></QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  state.vehicle = null; state.open = []; state.mine = []; state.counts = null; state.strikes = 0;
  Element.prototype.scrollIntoView = vi.fn();
});

describe("Q5-18 end lines", () => {
  it("FTU-1285: a cancelled delivery says it was cancelled and that there is no pay; any other end says no pay", () => {
    const base = { payout_status: null, end_reason: null } as const;
    expect(myTaskEndLine({ ...base, status: "cancelled" }, () => "")).toBe(en["ddw.q518.endCancelled"]);
    expect(en["ddw.q518.endCancelled"]).toMatch(/don't need to go/);
    expect(myTaskEndLine({ ...base, status: "unfilled" }, () => "")).toBe("Closed. No pay.");
    expect(es["ddw.q518.endCancelled"]).toBeTruthy();
    expect(es["ddw.q518.endClosedNoPay"]).toBeTruthy();
  });
});

describe("Q5-18 Deliver tab", () => {
  it("FTU-1286: a pay that didn't go through links to the payout settings", async () => {
    state.vehicle = CAR; state.mine = [DONE];
    show();
    const link = await screen.findByRole("link", { name: "Check payouts" });
    expect(link.getAttribute("href")).toBe("/profile?tab=payment");
  });

  it("FTU-1293: no empty Your deliveries card; with busy areas the empty list explains itself", async () => {
    state.vehicle = CAR; state.counts = [{ pickup_area: "Downtown, Baton Rouge", open_count: 2 }];
    show();
    expect(await screen.findByText(/None you can take right now/)).toBeInTheDocument();
    expect(screen.queryByText("You haven't taken a delivery yet")).toBeNull();
  });

  it("FTU-1293: a Helpr with a strike and no deliveries in hand still sees the strike line, and no empty card", async () => {
    state.vehicle = CAR; state.strikes = 1;
    show();
    expect(await screen.findByText(/You have 1 delivery strike/)).toBeInTheDocument();
    expect(screen.queryByText("You haven't taken a delivery yet")).toBeNull();
  });

  it("FTU-1293 note: with a truck saved, the busy-areas line does not say some need a truck", async () => {
    state.vehicle = { ...CAR, has_truck: true }; state.counts = [{ pickup_area: "Downtown, Baton Rouge", open_count: 2 }];
    show();
    expect(await screen.findByText(/None you can take right now/)).toBeInTheDocument();
    expect(screen.queryByText(/need a truck/)).toBeNull();
    expect(en["ddw.q518.noneBusyFar"]).toBeTruthy(); expect(es["ddw.q518.noneBusyFar"]).toBeTruthy();
  });

  it("FTU-1005: damaged-delivery words and the not-your-fault refund line", () => {
    expect(en["ddw.v.failedBuyer"]).toMatch(/^Our team found the item was damaged during delivery\./);
    expect(en["ddv.q11.nobodysFault"]).toMatch(/^You get back what you paid/);
  });

  it("FTU-1001: the truck refusal's toast carries a way to Your vehicle", () => {
    expect(src("src/components/declutter/DeliverOpenTaskRow.tsx")).toContain('code === "vehicle_too_small"');
  });

  it("FTU-1292: saving the first car does not fold the explainer", async () => {
    show();
    fireEvent.click(await screen.findByRole("checkbox", { name: "I have a car, SUV or minivan" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Vehicle saved.")).toBeInTheDocument();
    await screen.findByRole("switch", { name: "Online for deliveries" });
    // OWN-5 / FTUD-115: the explainer's pay line is now the flat-pay one (the per-mile "5-mile trip" example is gone).
    expect(screen.getByText(/The pay is the same for a short trip or a long one\./)).toBeInTheDocument();
  });

  it("FTU-1001: the no-car hint carries a way to Your vehicle", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Go to Your vehicle" }));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(document.getElementById("your-vehicle")).not.toBeNull();
  });

  it("FTU-1007 / FTU-1281: open cards sit in a grid and the buttons are full width only on a phone", async () => {
    state.vehicle = CAR; state.open = [OPEN];
    show();
    await screen.findByText("Blue mug");
    const list = document.querySelector("[data-open-list]")!;
    expect(list.className).toMatch(/sm:grid-cols-2/);
    await waitFor(() => expect(screen.getByRole("button", { name: "Choose a pickup time" }).className).toMatch(/sm:w-auto/));
    expect(src("src/components/declutter/DeliverOpenTaskRow.tsx")).toContain('variant="primary" size="md" className="w-full sm:w-auto"');
  });

  it("FTU-1005: the delivered line gives the report-by day and says the sale then finishes on its own", () => {
    expect(en["ddw.v.buyerDelivered"]).toContain("report a problem by {by}. After that the sale finishes on its own.");
    expect(es["ddw.v.buyerDelivered"]).toContain("{by}");
  });
});

describe("Q5-18 words and list", () => {
  it("DEC-223: every key the Deliver cards use is in English and Spanish", () => {
    const read: string[] = [];
    for (const f of ["DeclutterDeliveryViews.tsx", "DeliverOpenTaskRow.tsx", "GoOnlineCard.tsx"]) {
      for (const m of src(`src/components/declutter/${f}`).matchAll(/\b(?:tr|tl)\("([a-zA-Z0-9.]+)"/g)) {
        read.push(m[1]);
        expect(en, m[1]).toHaveProperty([m[1]]);
        expect(es, m[1]).toHaveProperty([m[1]]);
      }
    }
    expect(read.length).toBeGreaterThan(135);
  });

  it("V-035: the App Store link sits under Get the app, not under Follow", () => {
    const f = src("src/components/Footer.tsx");
    expect(f.indexOf("<Apple ")).toBeGreaterThan(-1);
    expect(f.indexOf("<Apple ")).toBeLessThan(f.indexOf('"footer.follow"'));
    expect(f.indexOf('"footer.getApp"')).toBeLessThan(f.indexOf("<Apple "));
  });

  it("V-208: the banner on the used-items list says why it is there", () => {
    const g = src("src/components/GiftGuidesPromo.tsx");
    expect(g).toContain('where === "declutter"');
    expect(en["yp.giftGuidesAsk"]).toBe("Shopping for gifts?");
    expect(en["yp.giftGuidesAskLine"]).toBe("See our holiday gift guides");
    expect(es["yp.giftGuidesAsk"]).toBeTruthy();
  });

  it("V-209: the condition and distance line is 13px and darker than muted grey", () => {
    const c = src("src/components/declutter/DeclutterItemCard.tsx");
    expect(c).toMatch(/data-card-place="" className="hidden min-w-0 text-ds-13 text-foreground\/80 lg:flex"/);
  });
});
