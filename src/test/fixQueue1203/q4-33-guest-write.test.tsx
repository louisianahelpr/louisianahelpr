/**
 * Fix queue 1203 Q4-33, DEC-322: a guest seller was promised the writer but had to hand-type the title, price and size
 * before "Sign up to post" would open sign-up. Now a guest with a photo goes straight to sign-up ("Sign up and we'll
 * write it" while nothing is typed), and back signed in the writer reads the kept photos, filling only what the guest
 * left empty; Post then marks what is still missing.
 *
 * The harness is q3-15-guest.test.tsx's (real DeclutterSellPage, SellOneScreen, useSellFlowState, useSellSaved).
 *
 * @mutate src/components/declutter/SellOneScreen.tsx |   if (s.isGuest && s.photoTotal >= 1) return out; |   void 0;
 * @mutate src/components/declutter/SellOneScreen.tsx | const guestCta = s.photoTotal >= 1 && !form.title.trim() && !guestSelfFill ? "sf.gu.ctaWrite" : "sf.gu.cta"; | const guestCta = "sf.gu.cta";
 * @mutate src/components/declutter/SellSummaryCard.tsx | {s.isGuest ? t(selfFill ? "sf.gu.selfNote" : "sf.gu.aiNote2") | {s.isGuest ? t(selfFill ? "sf.gu.selfNote" : "sf.gu.aiNote")
 * @mutate src/components/declutter/useSellFlowState.ts | setBroughtBack(back.form.title.trim() && !(wantsDraftResume(params) && !back.aiMemory) ? "written" : "unwritten"); | setBroughtBack(back.form.title.trim() ? "written" : "unwritten");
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
import { SELL_ONE_KEY } from "@/lib/declutter/bunchSaved";
import { GUEST_SELL_RESUME_PATH } from "@/lib/guestSellDraft";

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

const signupHead = () => screen.queryByRole("heading", { name: "Create your free account to post" });

describe("Q4-33 DEC-322", () => {
  it("DEC-322: a guest with only a photo taps 'Sign up and we'll write it' and goes to sign-up, with no title, price or size asked", async () => {
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    addPhotos("a.jpg");
    await waitFor(() => expect(kept()?.photos.length).toBe(1));
    expect(screen.queryByRole("button", { name: "Sign up to post" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign up and we'll write it" }));
    await waitFor(() => expect(signupHead()).not.toBeNull());
    expect(screen.queryAllByTestId("sell-form-problem")).toEqual([]);
    expect(screen.queryByText(/name of at least 3 characters|price between|Pick a size/)).toBeNull();
    // Nothing was sent for the guest.
    expect(h.calls).toEqual([]);
  });

  it("DEC-322 control: with no photo a guest is still asked for one first", async () => {
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    fireEvent.click(screen.getByRole("button", { name: "Sign up to post" }));
    const marked = await screen.findAllByTestId("sell-form-problem");
    expect(marked[0].getAttribute("data-problem-at")).toBe("photos");
    expect(signupHead()).toBeNull();
  });

  it("DEC-322: a guest who typed only a title signs up; back signed in, the writer fills the price and details and keeps their title", async () => {
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    addPhotos("a.jpg");
    await waitFor(() => expect(offer()).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Fill it in myself" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Grandma's oak chair" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign up to post" }));
    await waitFor(() => expect(signupHead()).not.toBeNull());
    await waitFor(() => expect(kept()?.form.title).toBe("Grandma's oak chair"));
    expect(h.calls).toEqual([]);

    cleanup();
    h.user = { id: "u-new" };
    open(GUEST_SELL_RESUME_PATH);
    await screen.findByText("Your listing is here, ready to post.");
    await waitFor(() => expect(h.calls).toContain("requestAiDraftFromPhotos"));
    await waitFor(() => expect(rowValue("price")).toMatch(/25/));
    expect(rowValue("title")).toBe("Grandma's oak chair");
    expect(rowValue("description")).toMatch(/Solid oak/);
  });

  it("DEC-322: a guest with a photo is never told to fill in the details by hand; the note says sign-up writes it", async () => {
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    addPhotos("a.jpg");
    await waitFor(() => expect(offer()).not.toBeNull());
    expect(screen.queryByText(/Fill in the details yourself/)).toBeNull();
    // FTUD-88 (12-11): once the guest picks "Fill it in myself", the note says that, not "we'll write it".
    fireEvent.click(screen.getByRole("button", { name: "Fill it in myself" }));
    expect(screen.queryByText(/Fill in the details yourself/)).toBeNull();
    expect(screen.getByText("Fill in each line. You can post after a quick sign-up.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Oak chair" } });
    expect(screen.queryByText(/Fill in the details yourself/)).toBeNull();
    expect(h.calls).toEqual([]);
  });

  it("DEC-322: the new guest note is in English and Spanish, plain, with no dash", async () => {
    const { enSellForm } = await import("@/lib/i18n/enSellForm");
    const { esSellForm } = await import("@/lib/i18n/esSellForm");
    const es = (esSellForm as Record<string, string>)["sf.gu.aiNote2"];
    expect(es).toBeTruthy();
    for (const w of [enSellForm["sf.gu.aiNote2"], es]) expect(w).not.toMatch(/[\u2013\u2014!]/);
  });

  it("DEC-322: the new button words are in English and Spanish, plain, with no dash", async () => {
    const { enSellForm } = await import("@/lib/i18n/enSellForm");
    const { esSellForm } = await import("@/lib/i18n/esSellForm");
    expect(enSellForm["sf.gu.ctaWrite"]).toBe("Sign up and we'll write it");
    expect((esSellForm as Record<string, string>)["sf.gu.ctaWrite"]).toBeTruthy();
    for (const w of [enSellForm["sf.gu.ctaWrite"], (esSellForm as Record<string, string>)["sf.gu.ctaWrite"]]) expect(w).not.toMatch(/[\u2013\u2014!]/);
  });
});
