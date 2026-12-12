/**
 * Fix queue 12-03, packet Q4-79, DEC-305 on the one-item screen. Each time a kept new listing was brought back (a
 * reload, the phone restarting the tab) the screen picked a NEW item id and sent every photo again into a new public
 * folder, and nothing ever deleted the old copies. The id and each photo's copy are now kept with the work
 * (SellOneWork.newItemId + staged) and reused: a photo goes up once however often the screen opens, and Post attaches
 * those copies. The server sweep for copies already left behind is proved in q4-79-sweep.test.ts.
 *
 * Harness: declutterSellSaved.test.tsx's (an in-memory idb-keyval, the API stubbed).
 *
 * @mutate src/components/declutter/useSellFlowState.ts |       if (keptId) newItemId.current = keptId; |       void keptId;
 * @mutate src/components/declutter/useSellFlowState.ts |         if (!path) continue;\n        staged.current.set(f, Promise.resolve(path)); |         if (path) continue;\n        staged.current.set(f, Promise.resolve(path));
 * @mutate src/components/declutter/useSellFlowState.ts |         if (path && staged.current.get(original) === early) keepStaged(original, path); |         void path;
 * @mutate src/components/declutter/useSellFlowState.ts |         back.held.filter((f) => !keptPath(f)).map((f) => |         back.held.map((f) =>
 * @mutate src/components/declutter/useSellFlowState.ts |         return path && path.split("/")[2] === keptId && keptCopyFresh(path) ? path : undefined; |         return path && path.split("/")[2] === keptId ? path : undefined;
 * @mutate src/components/declutter/useSellSaved.ts |     snapshot: { ...work, staged, photos }, |     snapshot: { ...work, photos },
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
  staged: [] as string[],
  attached: [] as string[][],
  dropped: [] as string[],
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
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [{ id: "pl", position: 1, label: "Home", address: "100 Main Street, Baton Rouge, LA 70802", area: "Mid-City, Baton Rouge", lat: 30.45, lng: -91.15, weekdays: [6] }] }));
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
  // The server makes the draft with the id the app picked (20261031160546).
  createDraft: async (_f: unknown, withId?: string) => { h.calls.push("createDraft"); return withId ?? NEW_ID; },
  setDropPct: async (_id: string, pct: number) => { h.drops.push(pct); return pct; },
  fetchItemDropState: async () => null,
  updateDraft: async () => { h.calls.push("updateDraft"); return "ok"; },
  setPorchOk: async () => true,
  setKeepUp: async () => true,
  setHandovers: async (_id: string, ways: string[]) => ways,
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
  // DEC-305: the early copies. Each call is one new public object in the listing's folder.
  stageListingPhoto: async (seller: string, id: string, f: File) => { h.staged.push(`${seller}/declutter/${id}/s${Date.now().toString(36)}-${f.name}-${h.staged.length}.jpg`); return h.staged[h.staged.length - 1]; },
  attachStagedPhotos: async (id: string, paths: string[]) => { h.attached.push([id, ...paths]); return paths.map((p) => { h.onDraft.push({ id: `p-${p}`, storage_path: p }); return `p-${p}`; }); },
  dropStagedPhotos: async (paths: string[]) => void h.dropped.push(...paths),
  publishItem: async () => {
    if (h.publishFails) throw new Error("declutter_not_ready");
    h.calls.push("publish");
    return "live";
  },
}));

// DEC-309 (Q4-79): the strikes gate in front of every sell route has its own test (src/test/fixQueue1203/q4-79.test.tsx).
vi.mock("@/components/declutter/SellStrikesGate", () => ({ SellStrikesGate: ({ children }: { children?: unknown }) => children }));
import DeclutterSellPage from "@/pages/declutter/DeclutterSellPage";
import { KEPT_COPY_MAX_AGE_MS, stagedPhotoNonce } from "@/lib/declutter/photos";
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
const savedMeta = () => h.disk.get("lh-sell-one-v1") as { newItemId?: string | null; staged?: Record<string, string> } | undefined;

describe("Q4-79 DEC-305: the one-item screen sends each photo once", () => {
  beforeEach(() => {
    h.disk.clear();
    h.calls.length = 0;
    h.onDraft.length = 0;
    h.aiCalls = 0;
    h.draftRow = { id: NEW_ID, status: "draft" };
    h.staged.length = 0;
    h.attached.length = 0;
    h.dropped.length = 0;
    let n = 0;
    URL.createObjectURL = vi.fn(() => `blob:preview-${++n}`);
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(cleanup);

  it("DEC-305: mounted, then brought back twice: each photo goes up once, into one folder, and Post attaches those copies", async () => {
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    addPhotos("a.jpg", "b.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    // Both copies are up and kept with the work, under the one id they went up with.
    await waitFor(() => expect(Object.keys(savedMeta()?.staged ?? {})).toHaveLength(2));
    expect(h.staged).toHaveLength(2);
    const keptId = savedMeta()!.newItemId!;
    expect(keptId).toMatch(/^[0-9a-f-]{36}$/);
    expect(Object.values(savedMeta()!.staged!).sort()).toEqual([...h.staged].sort());

    for (let n = 0; n < 2; n++) {
      cleanup();
      open();
      await screen.findByText("We kept your listing from last time.");
      expect(document.querySelector("[data-photo-count]")?.textContent).toContain("2 of 12");
      await new Promise((r) => setTimeout(r, 300));
      expect(savedMeta()?.newItemId).toBe(keptId);
    }
    expect(h.staged).toHaveLength(2);

    // Post makes the draft with the kept id and attaches the copies already up; nothing is sent or dropped.
    fireEvent.click(document.getElementById("sell-tax")!);
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await screen.findByText("Selling tab");
    expect(h.attached).toEqual([[keptId, ...h.staged]]);
    expect(h.staged).toHaveLength(2);
    expect(h.dropped).toEqual([]);
  });

  it("DEC-305: work kept before the fix (no id, no copies) still sends its photos once when it comes back", async () => {
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    addPhotos("a.jpg");
    await waitFor(() => expect(Object.keys(savedMeta()?.staged ?? {})).toHaveLength(1));
    const older: Record<string, unknown> = { ...savedMeta() };
    delete older.newItemId;
    delete older.staged;
    h.disk.set("lh-sell-one-v1", older);
    cleanup();
    h.staged.length = 0;
    open();
    await screen.findByText("We kept your listing from last time.");
    await waitFor(() => expect(h.staged).toHaveLength(1));
    await waitFor(() => expect(Object.keys(savedMeta()?.staged ?? {})).toHaveLength(1));
    cleanup();
    open();
    await screen.findByText("We kept your listing from last time.");
    await new Promise((r) => setTimeout(r, 300));
    expect(h.staged).toHaveLength(1);
  });

  it("DEC-305: a kept copy past its age (the server sweep removes unattached copies after 24 h) is sent again, not attached", async () => {
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    addPhotos("a.jpg");
    await waitFor(() => expect(Object.keys(savedMeta()?.staged ?? {})).toHaveLength(1));
    const meta = savedMeta()!;
    const [key, path] = Object.entries(meta.staged!)[0];
    const old = path.replace(/\/s[0-9a-z]+-/, `/${stagedPhotoNonce(Date.now() - KEPT_COPY_MAX_AGE_MS - 60_000)}-`);
    h.disk.set("lh-sell-one-v1", { ...meta, staged: { [key]: old } });
    cleanup();
    open();
    await screen.findByText("We kept your listing from last time.");
    await waitFor(() => expect(h.staged).toHaveLength(2));
    await waitFor(() => expect(Object.values(savedMeta()?.staged ?? {})).toEqual([h.staged[1]]));
  });
});
