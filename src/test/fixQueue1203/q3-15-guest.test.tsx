/**
 * Fix queue 12-03, packet Q3-15, FTU-0840 (FTU-1226): the sell screen's pitch is "we write the listing", but a guest's
 * photos are never sent (the AI draft needs an account), so a first-time visitor from Facebook typed every field and only
 * learned at "Sign up to post" what an account would have done for them. Now, after the guest's first photo, the
 * listing card offers it up front: "Create free account" (the listing is kept on the device and comes back after
 * sign-up with no title, so the writer starts by itself on the kept photos) or "Fill it in myself".
 *
 * The harness is guestSellDraftSurvivesSignup.test.tsx's (real DeclutterSellPage, SellOneScreen, useSellFlowState,
 * useSellSaved and the guest store); every Declutter API call and any Supabase client use is recorded.
 *
 * @mutate src/components/declutter/SellSummaryCard.tsx |   const offerWriter = s.isGuest && s.photoTotal > 0 && !form.title.trim() && !selfFill; |   const offerWriter = false;
 * @mutate src/components/declutter/SellSummaryCard.tsx |       {offerWriter ? <SellGuestAiOffer onCreate={s.finishAsGuest} | {offerWriter ? <SellGuestAiOffer onCreate={async () => {}}
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// FTU-1232: the sell screen records its steps; never sent from a unit test.
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  disk: new Map<string, unknown>(),
  calls: [] as string[],
  user: null as { id: string } | null,
}));

vi.mock("idb-keyval", () => ({
  get: async (k: string) => h.disk.get(k),
  set: async (k: string, v: unknown) => void h.disk.set(k, v),
  del: async (k: string) => void h.disk.delete(k),
  delMany: async (ks: string[]) => ks.forEach((k) => h.disk.delete(k)),
  keys: async () => [...h.disk.keys()],
  createStore: () => ({}),
}));
vi.mock("@/lib/declutter/photos", async (orig) => ({ ...(await orig<object>()), cleanListingPhoto: async (f: File) => f }));
// Signed out, every switch reads false (useFeature's contract); the guest gate reads Declutter as open to everyone.
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => !!h.user, useFeatureStatus: () => ({ on: !!h.user, settled: true }) }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: new Set(["declutter"]), settled: true, failed: false }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: h.user, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: h.user, profile: h.user ? {} : null, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/hooks/useUserLocation", () => ({ useUserLocation: () => ({ status: "idle" }), getCachedUserLocation: () => null, deriveFallbackLocation: async () => null }));
vi.mock("@/lib/geocode", () => ({ geocodeAddress: async () => { h.calls.push("geocode"); return { latitude: 30.45, longitude: -91.15 }; } }));
// The member's first-sale address box (after sign-up) loads Apple Maps search; not wanted here.
vi.mock("@/hooks/useMapKitJs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMapKitJs")>()),
  useMapKitJs: () => "missing-token" as const,
}));
vi.mock("@/components/AppPage",() => ({ default: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/declutter/DeclutterPriceHint", () => ({ default: () => null }));
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => { h.calls.push("fetchLastSetup"); return null; } }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({ ...(await orig<object>()), fetchSellerDefaults: async () => { h.calls.push("fetchSellerDefaults"); return null; }, saveSellerDefaults: async () => true }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => { h.calls.push("fetchMyPorchPlaces"); return []; } }));
vi.mock("@/lib/declutter/porchDays", () => ({ fetchMyPorchDays: async () => null, saveMyPorchDays: async () => [], PORCH_DAYS_NOT_DEPLOYED: "not_deployed" }));
// Any use of the Supabase client at all is recorded (a guest's sell screen must not touch it).
vi.mock("@/integrations/supabase/client", () => {
  const deep = (path: string): unknown => new Proxy(() => {}, {
    get: (_t, k) => (k === "then" ? undefined : deep(`${path}.${String(k)}`)),
    apply: () => { h.calls.push(path); return deep(path); },
  });
  return { supabase: deep("supabase") };
});
vi.mock("@/lib/declutter/api", () => {
  const rec = <T,>(name: string, v: T) => async () => { h.calls.push(name); return v; };
  return {
    fetchItem: rec("fetchItem", null), fetchMyItemPrivate: rec("fetchMyItemPrivate", null), fetchMyPickupWindows: rec("fetchMyPickupWindows", []),
    fetchPhotos: rec("fetchPhotos", []), fetchHasAgreedSales: rec("fetchHasAgreedSales", false), fetchItemStatuses: rec("fetchItemStatuses", new Map()),
    photoPublicUrl: (p: string) => `https://cdn/${p}`, photoCardUrl: (p: string) => `https://cdn/${p}`, CARD_PHOTO_PX: 480,
    createDraft: rec("createDraft", "new-id"), setDropPct: rec("setDropPct", 5), fetchItemDropState: rec("fetchItemDropState", null),
    updateDraft: rec("updateDraft", "ok"), setKeepUp: rec("setKeepUp", true), setHandovers: rec("setHandovers", []), fetchItemHandovers: rec("fetchItemHandovers", null),
    stageListingPhoto: rec("stageListingPhoto", "path"), dropStagedPhotos: rec("dropStagedPhotos", undefined), addPhotoSteadily: rec("addPhotoSteadily", "p"),
    removePhoto: rec("removePhoto", undefined), requestAiDraft: rec("requestAiDraft", {}),
    requestAiDraftFromPhotos: rec("requestAiDraftFromPhotos", { title: "Oak rocking chair", description: "Solid oak.", category: "furniture", deliverySize: "medium", conditionStars: 4, flagged: false, priceDollars: 25 }),
    requestAiCheckWithRetry: rec("requestAiCheckWithRetry", null), setPickupWindows: rec("setPickupWindows", 1), attestItem: rec("attestItem", undefined),
    publishItem: rec("publishItem", "live"), setAutoFreeDays: rec("setAutoFreeDays", true), fetchKeepUp: rec("fetchKeepUp", null),
    fetchGuestSellerCard: rec("fetchGuestSellerCard", null), pickupsLabel: () => "",
  };
});

import DeclutterSellPage from "@/pages/declutter/DeclutterSellPage";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";
import { safeStorage } from "@/lib/safeStorage";
import { GUEST_SELLER, SELL_ONE_KEY } from "@/lib/declutter/bunchSaved";
import { GUEST_SELL_RESUME_PATH, guestSellSignupUrl } from "@/lib/guestSellDraft";

const Where = () => {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
};

function open(entry = "/declutter/sell") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (h.user) qc.setQueryData(featureSwitchBatchKey(h.user.id), { declutter: true });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/declutter/sell" element={<DeclutterSellPage />} />
          <Route path="/signup" element={<Where />} />
          <Route path="/login" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const jpg = (name: string) => new File(["x"], name, { type: "image/jpeg" });
const addPhotos = (...names: string[]) => fireEvent.change(document.getElementById("sell-files")!, { target: { files: names.map(jpg) } });
const rowValue = (field: string) => document.querySelector(`[data-summary-row="${field}"] [data-summary-value]`)?.textContent ?? null;
type Kept = { userId: string; photos: { key: string }[]; form: { title: string; price: string } };
const kept = () => h.disk.get(SELL_ONE_KEY) as Kept | undefined;
const offer = () => document.querySelector("[data-sell-guest-ai-offer]");

beforeEach(() => {
  h.disk.clear();
  h.calls.length = 0;
  h.user = null;
  safeStorage.removeItem("helpr.signupRedirect");
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:preview-${++n}`);
  URL.revokeObjectURL = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe("Q3-15 FTU-0840", () => {
  it("FTU-0840 / FTU-1226: after a guest's first photo the writer is offered; Create free account keeps it and the listing is written after sign-up", async () => {
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    expect(offer()).toBeNull();
    addPhotos("a.jpg");
    await waitFor(() => expect(offer()).not.toBeNull());
    expect(offer()!.textContent).toContain("Create a free account and we'll write this listing from your photo. Your photos stay on this device.");
    expect(screen.queryByText(/Add your photos and sign up/)).toBeNull();
    await waitFor(() => expect(kept()?.photos.length).toBe(1));
    // Nothing was sent for the guest.
    expect(h.calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Create free account" }));
    expect((await screen.findByTestId("where")).textContent).toBe(guestSellSignupUrl());
    expect(kept()?.userId).toBe(GUEST_SELLER);
    expect(kept()?.form.title).toBe("");
    expect(h.calls).toEqual([]);

    // Back signed in: the kept photo is read by the writer by itself, and the listing is filled.
    cleanup();
    h.user = { id: "u-new" };
    open(GUEST_SELL_RESUME_PATH);
    await screen.findByText("Your listing is here, ready to post.");
    await waitFor(() => expect(h.calls).toContain("requestAiDraftFromPhotos"));
    await waitFor(() => expect(rowValue("title")).toBe("Oak rocking chair"));
    expect(offer()).toBeNull();
  });

  it("FTU-0840: Fill it in myself puts the offer away and opens the title box; a typed title never brings it back", async () => {
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    addPhotos("a.jpg");
    await waitFor(() => expect(offer()).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Fill it in myself" }));
    expect(offer()).toBeNull();
    // FTUD M4: once the guest fills it in themselves, the note stops promising "we'll write the rest".
    expect(screen.getByText("Fill in each line. You can post after a quick sign-up.")).toBeInTheDocument();
    expect(screen.queryByText(/We.ll write the rest/)).toBeNull();
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Oak chair" } });
    expect(offer()).toBeNull();
    expect(h.calls).toEqual([]);
  });
});
