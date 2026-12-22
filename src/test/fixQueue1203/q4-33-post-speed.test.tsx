/**
 * Fix queue 1203 Q4-33, DEC-319 (speed): Post on the one-item sell screen sent 5 + one-per-photo server calls one after
 * another (9 for 4 photos), so it could not finish under the owner's 2 s. Now the photos already up are attached in ONE
 * call (declutter_add_item_photos, 20261208031747) and the ways, the photos and the price step go side by side: the
 * longest chain of waits is 4 (draft, then ways + photos + step, then the settings group, then publish).
 *
 * The screen is the real one (DeclutterSellPage -> SellOneScreen -> useSellFlowState); every server call takes a few
 * ms and records how deep in the chain of waits it was sent. Server behaviour: src/test/pglite/declutterAddItemPhotosOneCall.pglite.mjs.
 *
 * @mutate src/components/declutter/useSellFlowState.ts |     const lead = id === newItemId.current ? await stagedLead(list) : []; |     const lead: [File, string][] = [];
 * @mutate src/components/declutter/useSellFlowState.ts |       if (up.has(f) \|\| failed.includes(f)) continue; |       if (failed.includes(f)) continue;
 * @mutate src/components/declutter/useSellFlowState.ts | const steps = await Promise.allSettled([setHandovers(id, savedWays), uploadHeld(id, waiting), form.free ? null : setDropPct(id, choice.dropPct)]); | const steps = [{ status: "fulfilled" as const, value: await setHandovers(id, savedWays) }, { status: "fulfilled" as const, value: await uploadHeld(id, waiting) }, { status: "fulfilled" as const, value: form.free ? null : await setDropPct(id, choice.dropPct) }];
 * @mutate src/components/declutter/useSellFlowState.ts |     if (failed.length > 0) await reread; |     await reread;
 * @mutate src/lib/declutter/sellerSetupSave.ts |           await setPickupWindows(windows); |           await new Promise((r) => setTimeout(r, 50));\n          await setPickupWindows(windows);
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  disk: new Map<string, unknown>(),
  calls: [] as string[],
  events: [] as { event: string; props: Record<string, unknown> }[],
  user: null as { id: string } | null,
  // The last listing's setup (an address and ways from a listing posted before, with no usual times saved).
  last: null as unknown,
  // FTU-1238: a photo whose cleaning has not finished yet (a big HEIC on an iPhone).
  slow: new Map<string, Promise<void>>(),
  // DEC-312: the member's saved pickup times (fetchMyPickupWindows rows).
  windows: [] as { weekday: number; starts_local: string; ends_local: string }[],
  // FTU-1232: the AI answers with an error, so a member fills the listing in by hand.
  aiFails: false,
  // DEC-319: each server call's place in the chain of waits (1 = first; calls sent side by side share a number).
  doneMax: 0,
  depths: [] as [string, number][],
  attached: [] as string[][],
  batchRefused: false,
}));

vi.mock("idb-keyval", () => ({
  get: async (k: string) => h.disk.get(k),
  set: async (k: string, v: unknown) => void h.disk.set(k, v),
  del: async (k: string) => void h.disk.delete(k),
  delMany: async (ks: string[]) => ks.forEach((k) => h.disk.delete(k)),
  keys: async () => [...h.disk.keys()],
  createStore: () => ({}),
}));
vi.mock("@/lib/analytics", async (orig) => ({
  ...(await orig<object>()),
  track: (event: string, props: Record<string, unknown> = {}) => void h.events.push({ event, props }),
}));
vi.mock("@/lib/declutter/photos", async (orig) => ({
  ...(await orig<object>()),
  cleanListingPhoto: async (f: File) => { await h.slow.get(f.name); return f; },
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => !!h.user, useFeatureStatus: () => ({ on: !!h.user, settled: true }) }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: new Set(["declutter"]), settled: true, failed: false }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: h.user, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: h.user, profile: h.user ? {} : null, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/hooks/useUserLocation", () => ({ useUserLocation: () => ({ status: "idle" }), getCachedUserLocation: () => null, deriveFallbackLocation: async () => null }));
vi.mock("@/lib/geocode", () => ({ geocodeAddress: async () => ({ latitude: 30.45, longitude: -91.15 }) }));
vi.mock("@/hooks/useMapKitJs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMapKitJs")>()),
  useMapKitJs: () => "missing-token" as const,
}));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/declutter/DeclutterPriceHint", () => ({ default: () => null }));
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => h.last }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({ ...(await orig<object>()), fetchSellerDefaults: async () => null, saveSellerDefaults: async () => true }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [], fetchItemPickupPlaces: async () => [] }));
vi.mock("@/lib/declutter/handover", async (orig) => ({ ...(await orig<object>()), fetchItemPickupWindows: async () => [] }));
vi.mock("@/lib/declutter/porchDays", () => ({ fetchMyPorchDays: async () => null, saveMyPorchDays: async () => [], PORCH_DAYS_NOT_DEPLOYED: "not_deployed" }));
vi.mock("@/lib/declutter/moves", async (orig) => ({ ...(await orig<object>()), fetchMyMoveOutDate: async () => null, fetchMyMoveItems: async () => [], fetchMyMovingSale: async () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const deep = (path: string): unknown => new Proxy(() => {}, {
    get: (_t, k) => (k === "then" ? undefined : deep(`${path}.${String(k)}`)),
    apply: () => { h.calls.push(path); return deep(path); },
  });
  return { supabase: deep("supabase") };
});
vi.mock("@/lib/declutter/api", () => {
  const rec = <T,>(name: string, v: T) => async () => { h.calls.push(name); return v; };
  // DEC-319: a server call takes a few ms. Its depth is one more than the deepest call already answered when it was
  // sent, so calls sent side by side share a depth and a call that waited for another is one deeper.
  const timed = <T,>(name: string, v: (...a: never[]) => T) => async (...a: never[]) => {
    const depth = h.doneMax + 1;
    h.depths.push([name, depth]);
    h.calls.push(name);
    await new Promise((r) => setTimeout(r, 5));
    h.doneMax = Math.max(h.doneMax, depth);
    return v(...a);
  };
  return {
    fetchItem: rec("fetchItem", null), fetchMyItemPrivate: rec("fetchMyItemPrivate", null), fetchMyPickupWindows: async () => { h.calls.push("fetchMyPickupWindows"); return h.windows; },
    fetchPhotos: timed("fetchPhotos", () => []), fetchHasAgreedSales: rec("fetchHasAgreedSales", false), fetchItemStatuses: rec("fetchItemStatuses", new Map()),
    photoPublicUrl: (p: string) => `https://cdn/${p}`, photoCardUrl: (p: string) => `https://cdn/${p}`, CARD_PHOTO_PX: 480,
    createDraft: timed("createDraft", (_f: unknown, withId?: string) => withId ?? "new-id"), setDropPct: timed("setDropPct", () => 5), fetchItemDropState: rec("fetchItemDropState", null),
    updateDraft: timed("updateDraft", () => "ok"), setKeepUp: timed("setKeepUp", () => true), setHandovers: timed("setHandovers", () => []), fetchItemHandovers: rec("fetchItemHandovers", null),
    stageListingPhoto: async (_u: string, id: string, f: File) => `u1/declutter/${id}/${f.name}`, dropStagedPhotos: rec("dropStagedPhotos", undefined),
    addPhotoSteadily: timed("addPhotoSteadily", () => "p"),
    attachStagedPhotos: timed("attachStagedPhotos", (_id: string, paths: string[]) => { h.attached.push(paths); return h.batchRefused ? null : paths.map((_, i) => `ph-${i}`); }),
    removePhoto: rec("removePhoto", undefined), requestAiDraft: rec("requestAiDraft", {}), requestAiDraftFromPhotos: async () => Promise.reject(new Error("ai_unavailable")),
    requestAiCheckWithRetry: rec("requestAiCheckWithRetry", null), setPickupWindows: timed("setPickupWindows", () => 1), attestItem: timed("attestItem", () => undefined),
    publishItem: timed("publishItem", () => "live"), setAutoFreeDays: timed("setAutoFreeDays", () => true), fetchKeepUp: rec("fetchKeepUp", null),
    fetchGuestSellerCard: rec("fetchGuestSellerCard", null), pickupsLabel: () => "",
  };
});

import DeclutterSellPage from "@/pages/declutter/DeclutterSellPage";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";
import { pickCategoryAndCondition } from "../helpers/sellCategoryCondition";
import { saveSellerSetup } from "@/lib/declutter/sellerSetupSave";

function open(entry = "/declutter/sell") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (h.user) qc.setQueryData(featureSwitchBatchKey(h.user.id), { declutter: true });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="*" element={<DeclutterSellPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const jpg = (name: string) => new File(["x"], name, { type: "image/jpeg" });

beforeEach(() => {
  h.disk.clear();
  h.calls.length = 0;
  h.events.length = 0;
  h.slow.clear();
  h.depths.length = 0;
  h.attached.length = 0;
  h.doneMax = 0;
  h.batchRefused = false;
  h.user = { id: "u1" };
  // A seller who set up before: a saved place and times, so Post is not a first sale.
  h.windows = [{ weekday: 6, starts_local: "09:00:00", ends_local: "12:00:00" }];
  h.last = { itemId: "old", ways: ["porch"], areaLabel: "Mid-City", pickup: { address: "1 Main St, Baton Rouge", lat: 30.45, lng: -91.15 }, dropPct: null };
  h.aiFails = true;
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:preview-${++n}`);
  URL.revokeObjectURL = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

/** A member fills a 4-photo listing by hand and taps Post it; resolves once it went up. */
async function postFourPhotos() {
  open();
  await screen.findByRole("heading", { name: "Photos" });
  fireEvent.change(document.getElementById("sell-files")!, { target: { files: ["a.jpg", "b.jpg", "c.jpg", "d.jpg"].map(jpg) } });
  await waitFor(() => expect(document.querySelector("[data-photo-count]")?.textContent).toContain("4 of 12"));
  fireEvent.click(await screen.findByRole("button", { name: "Add title" }));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Oak rocking chair" } });
  fireEvent.click(screen.getByRole("button", { name: "Add price" }));
  fireEvent.change(document.getElementById("sell-price")!, { target: { value: "20" } });
  fireEvent.click(screen.getByRole("button", { name: /More options/ })); // FTU-1696
  fireEvent.click(screen.getByRole("button", { name: "Edit size" })); // DEC-321: the size row shows our guess, so it is Edit
  fireEvent.click(await screen.findByRole("radio", { name: "Small (fits in a car)" }));
  pickCategoryAndCondition();
  fireEvent.click(document.getElementById("sell-tax")!);
  // Only Post's own calls are counted.
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  h.depths.length = 0;
  h.doneMax = 0;
  fireEvent.click(screen.getByRole("button", { name: "Post it" }));
  await waitFor(() => expect(h.calls).toContain("publishItem"), { timeout: 4000 });
}

describe("Q4-33 DEC-319", () => {
  it("DEC-319: a 4-photo Post waits on at most 4 server calls in a row, the photos attached in one call, in order", async () => {
    await postFourPhotos();
    expect(h.attached).toHaveLength(1);
    expect(h.attached[0].map((p) => p.split("/").pop())).toEqual(["a.jpg", "b.jpg", "c.jpg", "d.jpg"]);
    expect(h.calls.filter((c) => c === "addPhotoSteadily")).toEqual([]);
    const at = Object.fromEntries(h.depths);
    // The ways, the photos and the price step are sent together, right after the draft.
    expect(at.setHandovers).toBe(at.createDraft + 1);
    expect(at.attachStagedPhotos).toBe(at.createDraft + 1);
    expect(at.setDropPct).toBe(at.createDraft + 1);
    // Every call Post waits on before the listing is up, the photo list's re-read included; reads after it went up
    // are not waited for.
    const before = h.depths.slice(0, h.depths.findIndex(([n]) => n === "publishItem") + 1).map(([, d]) => d);
    expect(Math.max(...before)).toBe(at.publishItem);
    expect(at.publishItem).toBeLessThanOrEqual(4);
  });

  it("DEC-319: when the one call is refused (or not on the server yet) each photo is still attached, one by one, in order", async () => {
    h.batchRefused = true;
    await postFourPhotos();
    expect(h.attached).toHaveLength(1);
    expect(h.calls.filter((c) => c === "addPhotoSteadily")).toHaveLength(4);
  });

  it("DEC-319: a first sale saves its settings and its times side by side", async () => {
    let inFlight = 0;
    let most = 0;
    const slow = async () => { inFlight++; most = Math.max(most, inFlight); await new Promise((r) => setTimeout(r, 5)); inFlight--; };
    const sd = await import("@/lib/declutter/sellerDefaults");
    const api = await import("@/lib/declutter/api");
    // Q4-33 review: the Post tests above end with a "remember these choices" save for user u1 that is not waited for
    // (void prefs.rememberChoices), and under load it lands after these spies go in. This test uses its own user and
    // counts (and times) only its own saves, so a late save from an earlier test can never change the result.
    const me = "setup-u";
    const spyD = vi.spyOn(sd, "saveSellerDefaults").mockImplementation(async (id: string) => { if (id === me) await slow(); return true; });
    const spyW = vi.spyOn(api, "setPickupWindows").mockImplementation(async () => { await slow(); return 1; });
    try {
      const qc = new QueryClient();
      await saveSellerSetup({ userId: me, needs: { pickup: false, times: true, defaults: true }, address: "", area: "", locate: async () => ({ lat: 0, lng: 0 }), windows: h.windows.map((w) => ({ weekday: w.weekday, start: "09:00", end: "12:00" })) as never, savedWindows: [], qc });
      expect(spyD.mock.calls.filter(([id]) => id === me)).toHaveLength(1);
      expect(spyW).toHaveBeenCalledTimes(1);
      expect(most).toBe(2);
    } finally {
      spyD.mockRestore();
      spyW.mockRestore();
    }
  });
});
