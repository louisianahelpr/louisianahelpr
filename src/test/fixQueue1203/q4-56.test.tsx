/**
 * Fix queue 1203 Q4-56 (Declutter: listing an item). One test per finding, named with its id. The sell screen is the
 * real one (DeclutterSellPage -> SellOneScreen -> useSellFlowState), with the same harness as q4-33.test.tsx.
 *
 * @mutate src/components/declutter/SellSummaryCard.tsx | {!busy && ( | {!busy && sizePicked && (
 * @mutate src/components/declutter/SellSummaryCard.tsx | ${sizePicked ? "" : t("sf.sizeGuess")} | ${""}
 * @mutate src/components/declutter/useSellFlowState.ts |     if (urlItemId \|\| sizeKnown) return; |     return;
 * @mutate src/components/declutter/DeclutterSellChooser.tsx | title={t("dsc.bunch")} line={t("dsc.bunchLine")} | title="Several at once" line={t("dsc.bunchLine")}
 * @mutate src/components/declutter/DeclutterSellChooser.tsx | aria-label={t("dsc.title")}> | aria-label="Sell something">
 * @mutate src/components/declutter/DeclutterSellPhotos.tsx |                 {t("sf.ph.makeCover")} |                 Make cover
 * @mutate src/components/declutter/SellProgress.tsx | {t(STEP_WORDS[r.step])} | {STEP_WORDS[r.step] === "sf.pg.photos" ? "Uploading photos" : t(STEP_WORDS[r.step])}
 * @mutate src/components/declutter/SellProgress.tsx | {t("sf.pg.readingNow")} | Reading your photos…
 * @mutate src/components/declutter/sellForm.ts |   return category === "furniture" \|\| category === "appliances" ? "large" : "small"; |   return "small";
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  // Q4-56: the AI answers with this draft.
  aiDraft: null as unknown,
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
  return {
    fetchItem: rec("fetchItem", null), fetchMyItemPrivate: rec("fetchMyItemPrivate", null), fetchMyPickupWindows: async () => { h.calls.push("fetchMyPickupWindows"); return h.windows; },
    fetchPhotos: rec("fetchPhotos", []), fetchHasAgreedSales: rec("fetchHasAgreedSales", false), fetchItemStatuses: rec("fetchItemStatuses", new Map()),
    photoPublicUrl: (p: string) => `https://cdn/${p}`, photoCardUrl: (p: string) => `https://cdn/${p}`, CARD_PHOTO_PX: 480,
    createDraft: rec("createDraft", "new-id"), setDropPct: rec("setDropPct", 5), fetchItemDropState: rec("fetchItemDropState", null),
    updateDraft: rec("updateDraft", "ok"), setKeepUp: rec("setKeepUp", true), setHandovers: rec("setHandovers", []), fetchItemHandovers: rec("fetchItemHandovers", null),
    stageListingPhoto: rec("stageListingPhoto", "path"), dropStagedPhotos: rec("dropStagedPhotos", undefined), addPhotoSteadily: rec("addPhotoSteadily", "p"),
    removePhoto: rec("removePhoto", undefined), requestAiDraft: rec("requestAiDraft", {}), requestAiDraftFromPhotos: async () => (h.aiDraft ? h.aiDraft : h.aiFails ? Promise.reject(new Error("ai_unavailable")) : new Promise(() => {})),
    requestAiCheckWithRetry: rec("requestAiCheckWithRetry", null), setPickupWindows: rec("setPickupWindows", 1), attestItem: rec("attestItem", undefined),
    publishItem: rec("publishItem", "live"), setAutoFreeDays: rec("setAutoFreeDays", true), fetchKeepUp: rec("fetchKeepUp", null),
    fetchGuestSellerCard: rec("fetchGuestSellerCard", null), pickupsLabel: () => "", requestFreeAt: rec("requestFreeAt", "r1"),
    noteFreeNoTimes: async (id: string) => void h.calls.push(`noteFreeNoTimes:${id}`),
    fetchWatching: async () => new Set<string>(), setWatch: async (id: string, on: boolean) => { h.calls.push(`setWatch:${id}:${on}`); return "ok"; },
  };
});


import DeclutterSellPage from "@/pages/declutter/DeclutterSellPage";
import { SellPhotos } from "@/components/declutter/DeclutterSellPhotos";
import { ReadingPhotos, SellProgress } from "@/components/declutter/SellProgress";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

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
const addPhotos = (...names: string[]) => fireEvent.change(document.getElementById("sell-files")!, { target: { files: names.map(jpg) } });
const rowValue = (field: string) => document.querySelector(`[data-summary-row="${field}"] [data-summary-value]`)?.textContent ?? null;

beforeEach(() => {
  h.disk.clear();
  h.calls.length = 0;
  h.events.length = 0;
  h.slow.clear();
  h.user = null;
  h.last = null;
  h.windows = [];
  h.aiFails = false;
  h.aiDraft = null;
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:preview-${++n}`);
  URL.revokeObjectURL = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("Q4-56: listing an item", () => {
  it("DEC-321 / FTU-1769: the AI's size stays in sight, marked as our guess, with a way to change it", async () => {
    h.user = { id: "u1" };
    h.aiDraft = { title: "Dining chair", description: "One wooden chair.", category: "furniture", deliverySize: "large", conditionStars: 4, flagged: false, priceDollars: 15 };
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    addPhotos("a.jpg");
    await waitFor(() => expect(rowValue("title")).toBe("Dining chair"));
    expect(rowValue("size")).toMatch(/^Large/);
    expect(rowValue("size")).toContain(", our guess");
    fireEvent.click(screen.getByRole("button", { name: "Edit size" }));
    const radios = await screen.findAllByRole("radio");
    const small = radios.find((r) => /^Small/.test(r.textContent ?? ""))!;
    fireEvent.click(small);
    // The seller's own pick is no longer a guess.
    await waitFor(() => expect(rowValue("size")).toMatch(/^Small/));
    expect(rowValue("size")).not.toContain("our guess");
  });

  it("DEC-313: with no AI answer the size follows the category as our guess, and never holds up Post", async () => {
    h.user = { id: "u1" };
    h.aiFails = true;
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    addPhotos("a.jpg");
    await waitFor(() => expect(document.querySelector('[data-summary-row="size"]')).not.toBeNull());
    expect(rowValue("size")).toBe("Small (fits in a car), our guess");
    fireEvent.click(screen.getByRole("button", { name: "Add category" }));
    fireEvent.change(screen.getByLabelText("Search categories"), { target: { value: "furniture" } });
    await waitFor(() => expect(document.querySelector('[data-category-leaf="furniture"]')).not.toBeNull());
    fireEvent.click(document.querySelector('[data-category-leaf="furniture"]') as HTMLElement);
    await waitFor(() => expect(rowValue("size")).toBe("Large (needs a truck), our guess"));
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    const marked = await screen.findAllByTestId("sell-form-problem");
    expect(marked.length).toBeGreaterThan(0);
    expect(marked.map((m) => m.getAttribute("data-problem-at"))).not.toContain("size");
    expect(screen.queryByText(enSellForm["sf.sizeProblem"])).toBeNull();
  });

  it("DEC-321 / FTU-1769: the guess words exist in English and Spanish and read plainly", () => {
    expect(enSellForm["sf.sizeGuess"]).toBe(", our guess");
    expect(esSellForm["sf.sizeGuess"]).toBeTruthy();
    expect(esSellForm["sf.sizeGuess"]).not.toBe(enSellForm["sf.sizeGuess"]);
    expect(enSellForm["sf.sizeGuess"]).not.toMatch(/\u2014|!/);
  });

  it("DEC-314 / FTU-1233 / FTU-0849: the sell chooser reads in Spanish for a Spanish member", async () => {
    h.user = { id: "u1" };
    setLang("es");
    await ensureLangLoaded();
    const { container } = open("/declutter/sell?mode=choose");
    await screen.findByText("Varios a la vez");
    expect(container.querySelector('[data-sell-chooser] section')?.getAttribute("aria-label")).toBe("Vender algo");
    for (const w of ["¿Qué le gustaría hacer?", "Un artículo", "Primero las fotos; nosotros escribimos el anuncio.", "Regalarlo", "Más formas"]) {
      expect(container.textContent, w).toContain(w);
    }
    for (const w of ["Sell something", "What would you like to do?", "One item", "Several at once", "Give away free", "More ways", "Photos first"]) {
      expect(container.textContent, w).not.toContain(w);
    }
  });

  it("DEC-314 / FTU-1233 / FTU-0849: every chooser word has its Spanish twin", () => {
    const keys = (Object.keys(enDeclSell) as (keyof typeof enDeclSell)[]).filter((k) => /^dsc\.(title|ask|continue|one|oneLine|bunch|bunchLine|free|freeLine|moreWays|notNow|kept\.)/.test(k));
    expect(keys.length).toBeGreaterThan(15);
    for (const k of keys) {
      expect(esDeclSell[k], k).toBeTruthy();
      expect(esDeclSell[k], `${k} still English`).not.toBe(enDeclSell[k]);
      expect(enDeclSell[k], k).not.toMatch(/\u2014|!/);
    }
  });

  it("DEC-314 / FTU-1233: the photo tiles and the progress cards read in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    const tiles = render(<SellPhotos uploaded={[]} held={[jpg("a.jpg"), jpg("b.jpg")]} aiPanel={null} onFiles={() => {}} onRemoveUploaded={() => {}} onRemoveHeld={() => {}} uploading={0} onMakeCover={() => {}} />);
    expect(tiles.container.textContent).toContain("Portada");
    expect(tiles.container.textContent).toContain("Hacer portada");
    expect(screen.getByRole("group", { name: "Fotos" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Quitar la foto 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hacer la foto 2 la portada" })).toBeTruthy();
    expect(tiles.container.textContent).not.toMatch(/Cover|Make cover/);
    cleanup();
    const failed = render(<SellPhotos uploaded={[]} held={[jpg("a.jpg")]} heldFailed aiPanel={null} onFiles={() => {}} onRemoveUploaded={() => {}} onRemoveHeld={() => {}} uploading={0} />);
    expect(failed.container.textContent).toContain("No se subió");
    cleanup();
    const prog = render(<SellProgress title="x" rows={[{ name: "a", step: "photos" }, { name: "b", step: "checking" }, { name: "c", step: "live" }, { name: "d", step: "waiting" }]} />);
    for (const w of ["Subiendo fotos", "Revisando", "Publicado", "Esperando"]) expect(prog.container.textContent, w).toContain(w);
    cleanup();
    const reading = render(<ReadingPhotos adding={{ ready: 2, total: 5 }} sorting={{ done: 0, total: 3 }} found={0} />);
    for (const w of ["Leyendo sus fotos…", "Agregando fotos (2 de 5)", "Separando en artículos", "Escribiendo cada anuncio"]) expect(reading.container.textContent, w).toContain(w);
    expect(reading.container.textContent).not.toMatch(/Reading|Adding|Sorting|Writing/);
  });
});
