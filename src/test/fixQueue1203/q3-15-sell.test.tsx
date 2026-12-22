/**
 * Fix queue 12-03, packet Q3-15, DEC-304 (FTU-1224): the one sell screen's only control for the pickup place and the ways
 * is "Change" in "From your settings", which leaves for Declutter settings with the listing kept on the device. Back on
 * the screen, the kept listing put back its OLD ways, address, area and point; the keptFor re-apply refreshed drops,
 * keep-up, free-after, offers and trades but never the ways or the place, so Post sent the old ones while the Pickup
 * row showed the new place. Now Settings win: the saved ways and the saved pickup place as they are now.
 *
 * The harness is declutterSellSaved.test.tsx's (real DeclutterSellPage, useSellFlowState, useSellSaved, the seller
 * defaults and saved-pickup reads); only the data layer is stubbed, and Post records what it sent.
 *
 * @mutate src/components/declutter/useSellerDefaultsPrefill.ts |     if (row.handovers.length > 0) setWays(() => row.handovers.slice()); |
 * @mutate src/components/declutter/useSellFlowState.ts |     if (urlItemId ? form.pickupAddress.trim() !== "" : !fromPlaces) return;\n    setForm((f) => ({ ...f, areaLabel: p.areaLabel, pickupAddress: p.address })); |     if (urlItemId ? form.pickupAddress.trim() !== "" : !fromPlaces) return;\n    void setForm;
 * @mutate src/components/declutter/useSellFlowState.ts |   useSavedPickup((urlItemId ? loadedId === urlItemId : broughtBack !== "no" && !createdId) ? user?.id : undefined, | useSavedPickup(undefined,
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// TICK-1: a seller who never confirmed the statements, so the box is asked (once: src/test/fixQueue1203/tick-1.test.tsx).
vi.mock("@/lib/declutter/sellerAttested", () => ({ sellerAttestedKey: (u?: string) => ["declutter", "seller-attested", u], fetchSellerAttested: async () => false }));
// FTU-1232: the sell screen records its steps; never sent from a unit test.
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const NEW_ID = "0f0e0d0c-0b0a-4908-8706-0504030201ff";
const h = vi.hoisted(() => ({
  disk: new Map<string, unknown>(),
  calls: [] as string[],
  aiCalls: 0,
  onDraft: [] as { id: string; storage_path: string }[],
  publishFails: false,
  // LEAD-RESUME-REPOSTS: Post's create answers "already posted" (the app's id is the seller's live listing).
  alreadyPosted: false,
  draftRow: { id: "", status: "draft" } as { id: string; status: string } | null,
  // LEAD-BUNCH-DROPS-IGNORED: the seller's saved Settings row, and what Post saved.
  defaults: null as unknown,
  drops: [] as number[],
  floors: [] as [number, number][],
  // Q3-15 DEC-304: the saved pickup places (Settings), what Post set as the ways, and what the draft was created with.
  places: [] as unknown[],
  ways: [] as string[][],
  created: [] as { areaLabel: string; pickupAddress: string }[],
}));

// Owner 11-11: the sell form's "You get" reads declutter_my_setup_fee; not deployed in these specs (the client's own reading).
vi.mock("idb-keyval", () => ({
  get: async (k: string) => h.disk.get(k),
  set: async (k: string, v: unknown) => void h.disk.set(k, v),
  del: async (k: string) => void h.disk.delete(k),
  delMany: async (ks: string[]) => ks.forEach((k) => h.disk.delete(k)),
  keys: async () => [...h.disk.keys()],
  createStore: () => ({}),
}));
// Whether a photo can be prepared is a browser matter (jsdom has no canvas): "bad*" can't.
vi.mock("@/lib/declutter/photos", async (orig) => ({
  ...(await orig<object>()),
  cleanListingPhoto: async (f: File) => {
    if (f.name.startsWith("bad")) throw new (await import("@/lib/declutter/errors")).ListingPhotoError("We couldn't prepare this photo.");
    return f;
  },
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/hooks/useUserLocation", () => ({ useUserLocation: () => ({ status: "idle" }), getCachedUserLocation: () => null, deriveFallbackLocation: async () => null }));
vi.mock("@/lib/geocode", () => ({ geocodeAddress: async () => ({ latitude: 30.45, longitude: -91.15 }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/declutter/DeclutterPriceHint", () => ({ default: () => null }));
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => null }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({ ...(await orig<object>()), fetchSellerDefaults: async () => h.defaults, saveSellerDefaults: async () => true }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => h.places }));
// The one-time setup in front of posting is proved in sellerSetup.test.tsx; here, the form behind it.
vi.mock("@/components/declutter/SellerSetup", () => ({ SellerSetupGate: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/lib/declutter/porchDays", () => ({ fetchMyPorchDays: async () => null, saveMyPorchDays: async () => [], PORCH_DAYS_NOT_DEPLOYED: "not_deployed" }));
vi.mock("@/lib/declutter/api", () => ({
  fetchItem: async () => h.draftRow,
  fetchMyItemPrivate: async () => null,
  fetchMyPickupWindows: async () => [],
  fetchPhotos: async () => h.onDraft,
  fetchHasAgreedSales: async () => false,
  photoPublicUrl: (p: string) => `https://cdn/${p}`, photoCardUrl: (p: string) => `https://cdn/${p}`, CARD_PHOTO_PX: 480,
  createDraft: async (f: { priceCents: number; floorPriceCents: number; areaLabel: string; pickupAddress: string }) => { h.calls.push("createDraft"); h.created.push({ areaLabel: f.areaLabel, pickupAddress: f.pickupAddress });
    if (h.alreadyPosted) throw Object.assign(new Error("already_posted"), { itemId: "live-1", userMessage: "Already posted. It's under Selling." }); h.floors.push([f.priceCents, f.floorPriceCents]); return NEW_ID; },
  setDropPct: async (_id: string, pct: number) => { h.drops.push(pct); return pct; },
  fetchItemDropState: async () => null,
  updateDraft: async () => { h.calls.push("updateDraft"); return "ok"; },
  setPorchOk: async () => true,
  setKeepUp: async () => true,
  setHandovers: async (_id: string, ways: string[]) => { h.ways.push(ways); return ways; },
  fetchItemHandovers: async () => null,
  addPhotoSteadily: async (_u: string, _id: string, f: File) => { h.onDraft.push({ id: `p-${f.name}`, storage_path: f.name }); return "p"; },
  removePhoto: async () => undefined,
  requestAiDraft: async () => ({}),
  requestAiDraftFromPhotos: async () => {
    h.aiCalls += 1;
    return { title: "Walnut dresser", description: "Six drawers.", category: "furniture", deliverySize: "large", conditionStars: 4, flagged: false, priceDollars: 45 };
  },
  requestAiCheckWithRetry: async () => ({ checked: true, flagged: false }),
  setPickupWindows: async () => 1,
  attestItem: async () => {},
  publishItem: async () => {
    if (h.publishFails) throw new Error("declutter_not_ready");
    h.calls.push("publish");
    return "live";
  },
}));

import DeclutterSellPage from "@/pages/declutter/DeclutterSellPage";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";


function open(entry = "/declutter/sell") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(featureSwitchBatchKey("u1"), { declutter: true });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/declutter/sell" element={<DeclutterSellPage />} />
          <Route path="/declutter" element={<p>Selling tab</p>} />
          <Route path="/declutter/item/:id" element={<p>Item page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const jpg = (name: string) => new File(["x"], name, { type: "image/jpeg" });
const addPhotos = (...names: string[]) => fireEvent.change(document.getElementById("sell-files")!, { target: { files: names.map(jpg) } });
const savedMeta = () => h.disk.get("lh-sell-one-v1") as { form: { title: string }; createdId: string | null } | undefined;

async function startAndEdit() {
  open();
  await screen.findByRole("heading", { name: "Photos" });
  addPhotos("a.jpg", "b.jpg");
  await screen.findByText("We wrote your listing. Check it before you post.");
  fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Grandma's dresser" } });
  await waitFor(() => expect(savedMeta()?.form.title).toBe("Grandma's dresser"));
}

const OLD_PLACE = { id: "pl", position: 1, label: "Home", address: "100 Main Street, Baton Rouge, LA 70802", area: "Mid-City, Baton Rouge", lat: 30.45, lng: -91.15, weekdays: [6] };
const NEW_PLACE = { id: "pl2", position: 1, label: "Shop", address: "500 Oak Avenue, Denham Springs, LA 70726", area: "Denham Springs", lat: 30.48, lng: -90.95, weekdays: [6] };
const row = (handovers: string[]) => ({ keepUp: true, drops: true, dropPct: 5, floorPct: 78, freeAfterDays: null, handovers, acceptsOffers: true });

describe("Q3-15 DEC-304", () => {
  beforeEach(() => {
    h.disk.clear();
    h.calls.length = 0;
    h.onDraft.length = 0;
    h.aiCalls = 0;
    h.publishFails = false;
    h.alreadyPosted = false;
    h.draftRow = { id: NEW_ID, status: "draft" };
    h.drops.length = 0;
    h.floors.length = 0;
    h.ways.length = 0;
    h.created.length = 0;
    let n = 0;
    URL.createObjectURL = vi.fn(() => `blob:preview-${++n}`);
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(cleanup);

  it("DEC-304 / FTU-1224: after Change in Settings, the kept listing posts with the new ways and the new pickup place", async () => {
    h.defaults = row(["porch"]);
    h.places = [OLD_PLACE];
    await startAndEdit();
    await waitFor(() => expect((h.disk.get("lh-sell-one-v1") as { form: { pickupAddress: string } } | undefined)?.form.pickupAddress).toBe(OLD_PLACE.address));
    cleanup();
    // Settings: porch pickup off, door pickup on, and a new pickup place. Then back to the kept listing.
    h.defaults = row(["pickup_home"]);
    h.places = [NEW_PLACE];
    open();
    await screen.findByText("We kept your listing from last time.");
    // The kept work is saved again with what Settings say now, before Post is tapped.
    await waitFor(() => expect((h.disk.get("lh-sell-one-v1") as { form: { pickupAddress: string }; ways: string[] }).form.pickupAddress).toBe(NEW_PLACE.address));
    await waitFor(() => expect((h.disk.get("lh-sell-one-v1") as { ways: string[] }).ways).toEqual(["pickup_home"]));
    fireEvent.click(document.getElementById("sell-tax")!);
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await screen.findByText("Selling tab");
    expect(h.ways).toEqual([["pickup_home"]]);
    expect(h.created).toEqual([{ areaLabel: NEW_PLACE.area, pickupAddress: NEW_PLACE.address }]);
  });
});
