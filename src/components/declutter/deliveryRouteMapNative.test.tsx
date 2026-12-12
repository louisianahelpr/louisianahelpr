/**
 * FTU-1276 (fix queue 12-03 Q4-23 review): inside the App Store app the route map reads location through
 * @capacitor/geolocation (FTU-1011). A Helpr who refuses location there must see the button go back to
 * "Start driving", never keep "Stop sharing" while nothing is shared. The web path is in q4-23.test.tsx.
 *
 * @mutate src/components/declutter/DeliveryRouteMap.tsx | { setLocError(denied); setTracking(false); }\n              else | { setLocError(denied); }\n              else
 * @mutate src/components/declutter/DeliveryRouteMap.tsx |           if (!cancelled) { setLocError(denied); setTracking(false); } |           if (!cancelled) { setLocError(denied); }
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { RouteStop } from "@/lib/helprTasks/api";

type WatchCb = (p: { coords: { latitude: number; longitude: number } } | null, err?: { message?: string }) => void;
const geo = vi.hoisted(() => ({
  mode: "deniedCallback" as "deniedCallback" | "throws" | "timeout",
  cleared: [] as string[],
  shared: 0,
}));

vi.mock("@/lib/nativeInit", async (orig) => ({ ...(await orig<typeof import("@/lib/nativeInit")>()), isNativePlatform: true }));
vi.mock("@capacitor/geolocation", () => ({
  Geolocation: {
    watchPosition: async (_opts: unknown, cb: WatchCb) => {
      if (geo.mode === "throws") throw new Error("Location permission was denied");
      setTimeout(() => cb(null, { message: geo.mode === "timeout" ? "Timeout expired" : "Location permission was denied" }), 0);
      return "w1";
    },
    clearWatch: async ({ id }: { id: string }) => { geo.cleared.push(id); },
  },
}));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "ready" }));
vi.mock("@/lib/helprTasks/api", () => ({
  shareMyPosition: async () => { geo.shared++; return 1; },
  stopSharingPosition: async () => {},
}));

import DeliveryRouteMap from "./DeliveryRouteMap";

const stop: RouteStop = {
  seq: 1, task_id: "t1", kind: "pickup", status: "accepted", title: "Lamp", size: "small", area: "New Iberia",
  address: "1 Main St", address_shows_at: null, lat: 30, lng: -91.8, place: "seller", items: [], slot_start: null,
  slot_end: null, arrive_at: new Date().toISOString(), late: false, leg_miles: 1,
};

beforeEach(() => {
  geo.cleared = []; geo.shared = 0;
  (window as unknown as { mapkit: unknown }).mapkit = {
    Coordinate: class { constructor(public latitude: number, public longitude: number) {} },
    Map: class { addAnnotations() {} removeAnnotations() {} addAnnotation() {} addOverlays() {} removeOverlays() {} showItems() {} },
    MarkerAnnotation: class { constructor(public coordinate: unknown) {} },
    Style: class {},
  };
});

const start = async () => {
  render(<DeliveryRouteMap stops={[stop]} />);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Start driving" })); });
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
};

describe("FTU-1276: the app's route map after a location refusal", () => {
  it("a refusal in the watch callback puts the button back to Start driving and says why", async () => {
    geo.mode = "deniedCallback";
    await start();
    expect(screen.getByRole("button", { name: "Start driving" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("button", { name: "Stop sharing" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toBeTruthy();
    expect(geo.cleared).toEqual(["w1"]);
    expect(geo.shared).toBe(0);
  });

  it("a refusal thrown by the plugin (the catch) puts the button back to Start driving", async () => {
    geo.mode = "throws";
    await start();
    expect(screen.getByRole("button", { name: "Start driving" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop sharing" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toBeTruthy();
  });

  it("a fix that only timed out keeps sharing on (it is not a refusal)", async () => {
    geo.mode = "timeout";
    await start();
    expect(screen.getByRole("button", { name: "Stop sharing" })).toBeTruthy();
  });
});
