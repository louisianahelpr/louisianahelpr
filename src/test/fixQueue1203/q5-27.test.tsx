/**
 * Fix queue 1203 Q5-27 (Declutter: listing an item, the Sell screen). One test per finding, named with its id.
 * Already fixed before this packet (confirmed, not re-built): FTU-1254 (BackButton goes back through real in-app history
 * and uses backTo only as the fallback), V-234 + FTU-1791 (AppPage `narrow` puts the title row and the form in ONE
 * max-w-xl column; src/test/appPageNarrowColumn.test.tsx), FTU-1789 (the Help panel already links to the Help center).
 *
 * @mutate src/components/declutter/SellMoreWays.tsx | t(free ? "sf.moreSeveralFree" : "sf.moreSeveral") | t("sf.moreSeveral")
 * @mutate src/components/declutter/SellOneScreen.tsx |           {problemAt("photos")}\n          {/* "Sell it for me" | {false && problemAt("photos")}\n          {/* "Sell it for me"
 * @mutate src/components/declutter/DeclutterSellChooser.tsx | line={oneLine} /> | line={t("dsc.kept.oneLine")} />
 * @mutate src/lib/i18n/enSellForm.ts |   "sf.showItOff": "Photos", |   "sf.showItOff": "Show it off",
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/declutter/sellerAttested", () => ({ sellerAttestedKey: (u?: string) => ["declutter", "seller-attested", u], fetchSellerAttested: async () => false }));
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  places: [] as unknown[],
  row: null as unknown,
  windows: [] as { weekday: number; starts_local: string; ends_local: string }[],
  kept: { bunch: false, one: false, moving: false } as { bunch: boolean; one: boolean; moving: boolean; oneTitle?: string; onePhotos?: number; bunchItems?: number },
  disk: new Map<string, unknown>(),
}));
vi.mock("idb-keyval", () => ({
  get: async (k: string) => state.disk.get(k),
  set: async (k: string, v: unknown) => void state.disk.set(k, v),
  del: async (k: string) => void state.disk.delete(k),
  delMany: async (ks: string[]) => ks.forEach((k) => state.disk.delete(k)),
  keys: async () => [...state.disk.keys()],
  createStore: () => ({}),
}));
vi.mock("@/lib/declutter/mySetupFee", () => ({ fetchMySetupFee: async () => null }));
vi.mock("@/lib/declutter/photos", async (orig) => ({ ...(await orig<object>()), cleanListingPhoto: async (f: File) => f }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/hooks/useUserLocation", () => ({ useUserLocation: () => ({ status: "idle" }), getCachedUserLocation: () => null, deriveFallbackLocation: async () => null }));
vi.mock("@/lib/addressLookup", () => ({ lookUpAddress: async () => ({ status: "exact", lat: 30.45123, lng: -91.15456 }) }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/components/AppPage", () => ({ default: ({ title, children }: { title: string; children: React.ReactNode }) => <main><h1>{title}</h1>{children}</main> }));
vi.mock("./DeclutterPriceHint", () => ({ default: () => null }));
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => null }));
vi.mock("@/lib/declutter/porchDays", () => ({ fetchMyPorchDays: async () => null, saveMyPorchDays: async () => [], PORCH_DAYS_NOT_DEPLOYED: "not_deployed" }));
vi.mock("@/lib/declutter/bunchSaved", async (orig) => ({ ...(await orig<object>()), savedSellWork: async () => state.kept }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({
  ...(await orig<object>()),
  fetchMyPorchPlaces: async () => state.places,
  saveMyPorchPlace: async (p: Record<string, unknown>) => { state.calls.push("place"); state.savedPlaces.push(p); state.places = [{ ...p, id: "n", position: 1 }]; return "n"; },
}));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({
  ...(await orig<object>()),
  fetchSellerDefaults: async () => state.row,
  saveSellerDefaults: async (_u: string, d: unknown) => { state.calls.push("defaults"); state.rows.push(d); state.row = d; return true; },
}));
vi.mock("@/lib/declutter/api", () => ({
  fetchItem: async () => null,
  fetchMyItemPrivate: async () => null,
  fetchMyPickupWindows: async () => {
    if (state.windowsFail) throw new Error("network");
    return state.windows;
  },
  setPickupWindows: async (w: { weekday: number; starts: string; ends: string }[]) => {
    state.calls.push("windows");
    state.savedWindows.push(w);
    state.windows = w.map((x) => ({ weekday: x.weekday, starts_local: `${x.starts}:00`, ends_local: `${x.ends}:00` }));
    return w.length;
  },
  fetchPhotos: async () => state.photos,
  fetchHasAgreedSales: async () => false,
  photoPublicUrl: (p: string) => `https://cdn/${p}`, photoCardUrl: (p: string) => `https://cdn/${p}`, CARD_PHOTO_PX: 480,
  createDraft: async (_f: unknown, withId?: string) => { state.calls.push("createDraft"); return withId ?? NEW_ID; },
  stageListingPhoto: async (_u: string, id: string, f: File) => `u1/declutter/${id}/${f.name}`,
  dropStagedPhotos: async () => undefined,
  setDropPct: async (_id: string, pct: number) => pct,
  fetchItemDropState: async () => null,
  updateDraft: async () => "ok",
  setPorchOk: async () => true,
  setKeepUp: async () => true,
  setHandovers: async (_id: string, ways: string[]) => ways,
  fetchItemHandovers: async () => null,
  addPhotoSteadily: async (_u: string, _id: string, f: File) => { state.photos.push({ id: `p-${f.name}`, storage_path: f.name }); return "p"; },
  removePhoto: async () => undefined,
  requestAiDraft: async () => ({}),
  requestAiDraftFromPhotos: async () => DRAFT,
  requestAiCheck: async () => ({ checked: true, flagged: false }),
  requestAiCheckWithRetry: async () => ({ checked: true, flagged: false }),
  attestItem: async () => { state.calls.push("attest"); },
  publishItem: async () => { state.calls.push("publish"); return "live"; },
  setOfferRules: async () => undefined,
}));


import DeclutterSellPage from "@/pages/declutter/DeclutterSellPage";
import DeclutterSellChooser from "@/components/declutter/DeclutterSellChooser";
import { makeFreeValue } from "@/components/declutter/SellingSettingsRows";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";

function wrap(entry: string, ui: React.ReactElement, path = "/declutter/sell") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(featureSwitchBatchKey("u1"), { declutter: true });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes><Route path={path} element={ui} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const openSell = (entry: string) => wrap(entry, <DeclutterSellPage />);
const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  Object.assign(state, { places: [], row: null, windows: [], kept: { bunch: false, one: false, moving: false } });
  state.disk.clear();
});
afterEach(cleanup);

describe("Q5-27 Declutter sell screen", () => {
  it("DEC-332: back from a sign-up confirmed in another browser (nothing kept here) says where the listing is", async () => {
    openSell("/declutter/sell?resume=draft");
    const note = await screen.findByText(/saved where you started it/);
    expect(note.closest("[data-sell-resume-not-here]")).not.toBeNull();
    expect(document.querySelector("[data-sell-kept]")).toBeNull();
  });

  it("V-232: the photos step is headed Photos, says up to 12 once, and 'Your listing' does not repeat it", async () => {
    openSell("/declutter/sell");
    await screen.findByRole("heading", { name: "Photos" });
    expect(screen.queryByText("Show it off")).toBeNull();
    expect(screen.getByText("Add up to 12 photos. We'll fill in the title and details from them, and you can change anything.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/1 to 3 photos|Add photos and we'll fill this in/);
    expect(document.querySelector("[data-sell-summary-folded]")).not.toBeNull();
    expect(enSellForm["sf.showItOff"]).toBe("Photos");
    expect(esSellForm["sf.showItOff"]).toBe("Fotos");
    expect(esSellForm["sf.photosSubOne"]).toContain("hasta {max} fotos");
  });

  it("V-233 + FTU-1253: two clear rows sit under Post it, not above the form", async () => {
    openSell("/declutter/sell");
    const post = await screen.findByRole("button", { name: "Post it" });
    const several = document.querySelector("[data-sell-more-several]")!;
    const free = document.querySelector("[data-sell-more-free]")!;
    expect(several.textContent).toBe("Selling lots of things? List several at once");
    expect(several.getAttribute("href")).toBe("/declutter/sell?mode=bunch");
    expect(free.textContent).toBe("Giving it away? Post it for free");
    expect(free.getAttribute("href")).toBe("/declutter/sell?free=1");
    expect(follows(post, several)).toBe(true);
    expect(follows(document.querySelector('[data-sell-row="photos"]')!, several)).toBe(true);
    expect(esSellForm["sf.moreSeveral"]).toBeTruthy();
    expect(esSellForm["sf.moreFree"]).toBeTruthy();
    expect(enSellForm["sf.moreSeveral"]).toBeTruthy();
  });

  it("FTU-1253: a kept bunch adds its Continue row and keeps the several-at-once row", async () => {
    state.kept = { bunch: true, one: false, moving: false, bunchItems: 3 };
    openSell("/declutter/sell");
    await screen.findByRole("button", { name: "Post it" });
    await waitFor(() => expect(document.querySelector("[data-sell-continue-bunch]")).not.toBeNull());
    expect(document.querySelector("[data-sell-more-several]")).not.toBeNull();
    expect(document.querySelector("[data-sell-more-free]")).not.toBeNull();
  });

  it("V-235: the last row says what happens if it doesn't sell, never 'Make it free: Off'", async () => {
    expect(makeFreeValue(null)).toBe("Keep my price (never free)");
    expect(makeFreeValue(14)).toBe("Free after 14 days");
    expect(enListingParts["lp.sr.free"]).toBe("If it doesn't sell");
    expect(esListingParts["lp.sr.free"]).toBe("Si no se vende");
    expect(esListingParts["lp.sr.never"]).toBe("Mantener mi precio (nunca gratis)");
    expect(esListingParts["lp.sr.after"]).toBe("Gratis después de {n} días");
    expect(Object.values(enListingParts).some((v) => v === "Make it free")).toBe(false);
  });

  it("FTU-1790: the photo problem is printed right under the photos tile, before the Sell it for me card", async () => {
    openSell("/declutter/sell");
    fireEvent.click(await screen.findByRole("button", { name: "Post it" }));
    const problem = await screen.findByText("Add at least 1 photo.");
    expect(problem.closest("[data-problem-at]")?.getAttribute("data-problem-at")).toBe("photos");
    const forMe = await screen.findByTestId("sell-it-for-me-entry");
    expect(follows(problem, forMe)).toBe(true);
  });

  it("FTU-1259: the kept-work sheet names the kept title and counts", async () => {
    state.kept = { bunch: true, one: true, moving: false, oneTitle: "Oak desk", onePhotos: 3, bunchItems: 4 };
    wrap("/declutter/sell?mode=choose", <DeclutterSellChooser />);
    fireEvent.click(await screen.findByText("Continue where you left off"));
    const one = await waitFor(() => { const el = document.querySelector('[data-kept-choice="one"]'); if (!el) throw new Error("no sheet"); return el; });
    expect(one.textContent).toContain("Oak desk, 3 photos");
    expect(document.querySelector('[data-kept-choice="bunch"]')!.textContent).toContain("4 items");
    expect(enDeclSell["dsc.kept.untitled"]).toBe("Untitled");
    expect(esDeclSell["dsc.kept.untitled"]).toBe("Sin título");
    expect(esDeclSell["dsc.kept.items"]).toContain("{n}");
  });

  it("FTU-1259: savedSellWork reads the kept title and counts from the small records, never the photos", async () => {
    const actual = await vi.importActual<typeof import("@/lib/declutter/bunchSaved")>("@/lib/declutter/bunchSaved");
    const now = Date.now();
    state.disk.set("lh-sell-one-v1", { userId: "u1", savedAt: now, photos: [{ key: "a", name: "a.jpg", type: "image/jpeg" }, { key: "b", name: "b.jpg", type: "image/jpeg" }], form: { title: " Oak desk " } });
    state.disk.set("lh-bunch-v1", { userId: "u1", savedAt: now, photos: [], items: [{ key: "i1", photoKeys: [], title: "x" }, { key: "i2", photoKeys: [], title: "y" }] });
    const got = await actual.savedSellWork("u1", now, async () => new Map());
    expect(got).toMatchObject({ one: true, oneTitle: "Oak desk", onePhotos: 2, bunch: true, bunchItems: 2 });
  });
});
