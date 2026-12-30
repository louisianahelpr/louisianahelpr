/**
 * Fix queue 1203 Q4-56 (Declutter: listing an item). One test per finding, named with its id. The sell screen is the
 * real one (DeclutterSellPage -> SellOneScreen -> useSellFlowState), with the same harness as q4-33.test.tsx.
 *
 * @mutate src/components/declutter/SellSummaryCard.tsx | const sizeRow = busy ? null : ( | const sizeRow = busy \|\| !sizePicked ? null : (
 * @mutate src/components/declutter/SellSummaryCard.tsx | ${sizePicked ? "" : t("sf.sizeGuess")} | ${""}
 * @mutate src/components/declutter/useSellFlowState.ts |     if (sizeKnown \|\| (urlItemId && loadedId !== urlItemId)) return; |     return;
 * @mutate src/components/declutter/useSellFlowState.ts | setSizePicked(back.sizePicked ?? back.sizeKnown === true); | setSizePicked(back.sizeKnown === true);
 * @mutate src/components/declutter/DeclutterSellChooser.tsx | title={t("dsc.bunch")} line={t("dsc.bunchLine")} | title="Several at once" line={t("dsc.bunchLine")}
 * @mutate src/components/declutter/DeclutterSellChooser.tsx | aria-label={t("dsc.title")}> | aria-label="Sell something">
 * @mutate src/components/declutter/DeclutterSellPhotos.tsx | aria-label={t("sf.ph.makeCoverAria", { n: uploaded.length + i + 1 })} | aria-label={`Make photo ${uploaded.length + i + 1} the cover`}
 * @mutate src/components/declutter/SellProgress.tsx | {t(STEP_WORDS[r.step])} | {STEP_WORDS[r.step] === "sf.pg.photos" ? "Uploading photos" : t(STEP_WORDS[r.step])}
 * @mutate src/components/declutter/SellProgress.tsx | {t("sf.pg.readingNow")} | Reading your photos…
 * @mutate src/components/declutter/SellerSetup.tsx | {save.isPending ? tr("dsu.saving") : tr("dsu.save")} | {save.isPending ? "Saving…" : "Save and continue"}
 * @mutate src/components/declutter/AddressNeedsExactSpot.tsx | <p className="font-semibold">{t("dsl.exactSpot.head")}</p> | <p className="font-semibold">We found your area, but not your house on the map.</p>
 * @mutate src/components/declutter/DeclutterMovingSaleDetails.tsx | {t("dms.name")} <span | Sale name <span
 * @mutate src/lib/declutter/movingSale.ts |   return wordInLang("dms.outOn", `Moving out ${date}. ${items}.`, { date, items }); |   return `Moving out ${date}. ${items}.`;
 * @mutate src/lib/declutter/moves.ts | return wordInLang("dms.rowPrice", "Give each item a price between $1 and $1,000."); | return "Give each item a price between $1 and $1,000.";
 * @mutate src/lib/declutter/photos.ts |   return wordInLang("dph.uncleanable", LISTING_PHOTO_UNCLEANABLE); |   return LISTING_PHOTO_UNCLEANABLE;
 * @mutate src/components/declutter/ListedForYouCard.tsx |                 {t("lfs.ap.notThis")} |                 Remove listing
 * @mutate src/components/declutter/ListedForYouCard.tsx | {rows.length === 1 ? t("lfs.ap.wroteOne", { who }) : t("lfs.ap.wroteN", { who, n: rows.length })} | {who} wrote these listings for you.
 * @mutate src/components/declutter/ManagerWaitingForOk.tsx | className="text-base font-semibold">{t("lfs.ap.title")}</h2> | className="text-base font-semibold">Waiting for your OK</h2>
 * @mutate src/components/declutter/ManagerWaitingForOk.tsx | placeholder={t("lfs.mw.notePh")} | placeholder="What to change"
 * @mutate src/components/declutter/DeclutterSellSteps.tsx |           {t("lfs.rv.edit")} |           Edit
 * @mutate src/components/declutter/sellForm.ts |   return wordInLang("dsu.noCity", NO_CITY_IN_ADDRESS); |   return NO_CITY_IN_ADDRESS;
 * @mutate src/components/declutter/useSavedPickup.ts | line: usable.length === 1 ? wordInLang("dsv.pickupAt", `Pickup at ${first.label}`, { place: first.label }) | line: usable.length === 1 ? `Pickup at ${first.label}`
 * @mutate src/components/declutter/useSellSaved.ts | notSaved: wordInLang("dsv.notSaved", NOT_SAVED), | notSaved: NOT_SAVED,
 * @mutate src/lib/declutter/api.ts | readonly userMessage = wordInLang("dsv.alreadyPosted", "Already posted. It's under Selling."); | readonly userMessage = "Already posted. It's under Selling.";
 * @mutate src/components/declutter/HelprListExplainSheet.tsx | ...HELPR_LIST_KEYS.map((k) => ({ title: t(k.title), line: t(k.line, PRICE_PARAMS) }))]; | ...HELPR_LIST_ROWS];
 * @mutate src/components/declutter/HelprListExplainSheet.tsx | {t("sf.hl.notNow")} | Not now
 * @mutate src/components/postjob/SellForMeBlanks.tsx | {t("sf.bl.missing")} | Answer this to continue.
 * @mutate src/components/postjob/SellForMeBlanks.tsx | placeholder={t("sf.bl.howMany")} | placeholder="About how many?"
 * @mutate src/components/postjob/SellForMeBlanks.tsx | {SIZE_CHOICE[j] ? t(SIZE_CHOICE[j]) : c} | {c}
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
  // FTU-1233: listings a Helpr wrote, and drafts a manager sent, waiting for the seller's OK.
  listed: [] as unknown[],
  // DEC-314: the device refuses to keep the work (private mode, a full phone).
  diskFails: false,
  waiting: [] as unknown[],
}));
vi.mock("@/lib/declutter/listForSeller", async (orig) => ({ ...(await orig<object>()), fetchListedForMe: async () => h.listed }));
vi.mock("@/lib/declutter/managerMode", async (orig) => ({
  ...(await orig<object>()),
  fetchWaitingDrafts: async () => h.waiting,
  useMyManagerGrants: () => ({ data: [{ role: "seller", status: "active", manager_first_name: "Rae" }] }),
}));

vi.mock("idb-keyval", () => ({
  get: async (k: string) => h.disk.get(k),
  set: async (k: string, v: unknown) => { if (h.diskFails) throw new Error("QuotaExceededError"); h.disk.set(k, v); },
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
import { SellerSetupGate } from "@/components/declutter/SellerSetup";
import { AddressNeedsExactSpot } from "@/components/declutter/AddressNeedsExactSpot";
import { MovingSaleDetails } from "@/components/declutter/DeclutterMovingSaleDetails";
import { movingSaleLine, movingSaleWhen } from "@/lib/declutter/movingSale";
import { moveRowProblem } from "@/lib/declutter/moves";
import { unusablePhotosNote } from "@/lib/declutter/unusablePhotos";
import { noCityInAddress, NO_CITY_IN_ADDRESS } from "@/components/declutter/sellForm";
import { pickupFromPlaces } from "@/components/declutter/useSavedPickup";
import { ListedForYouCard } from "@/components/declutter/ListedForYouCard";
import ManagerWaitingForOk from "@/components/declutter/ManagerWaitingForOk";
import { ReviewRow } from "@/components/declutter/DeclutterSellSteps";
import { enListForSeller } from "@/lib/i18n/enListForSeller";
import { esListForSeller } from "@/lib/i18n/esListForSeller";
import { enSuggest } from "@/lib/i18n/enSuggest";
import { esSuggest } from "@/lib/i18n/esSuggest";
import { HelprListExplainSheet, HELPR_LIST_ROWS } from "@/components/declutter/HelprListExplainSheet";
import { SellForMeBlanks, SellForMePriceSuggestion } from "@/components/postjob/SellForMeBlanks";
import { SELL_FOR_ME_BLANKS } from "@/lib/declutter/sellForMe";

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
  h.listed = [];
  h.waiting = [];
  h.diskFails = false;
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
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await waitFor(() => expect(rowValue("title")).toBe("Dining chair"));
    expect(rowValue("size")).toMatch(/^Large/);
    expect(rowValue("size")).toContain(", our guess");
    // FTU-1696: said in the closed More options row too, so it is in sight before anything is opened.
    expect(document.querySelector("[data-sell-more-summary]")?.textContent).toMatch(/Large.*, our guess$/);
    fireEvent.click(screen.getByRole("button", { name: /More options/ }));
    fireEvent.click(screen.getByRole("button", { name: "Edit size" }));
    const radios = await screen.findAllByRole("radio");
    const small = radios.find((r) => /^Small/.test(r.textContent ?? ""))!;
    fireEvent.click(small);
    // The seller's own pick is no longer a guess.
    await waitFor(() => expect(rowValue("size")).toMatch(/^Small/));
    expect(rowValue("size")).not.toContain("our guess");
  });

  it("FTU-1769: a kept listing reopened still marks the AI's size as our guess; the seller's own pick is not", async () => {
    h.user = { id: "u1" };
    h.aiDraft = { title: "Dining chair", description: "One wooden chair.", category: "furniture", deliverySize: "large", conditionStars: 4, flagged: false, priceDollars: 15 };
    const first = open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await waitFor(() => expect(rowValue("title")).toBe("Dining chair"));
    expect(rowValue("size")).toContain(", our guess");
    await waitFor(() => expect(JSON.stringify([...h.disk.values()], (_k, v) => (v instanceof Blob ? "blob" : v))).toContain('"sizeKnown":true'));
    first.unmount();
    // The AI never answers on the reopened screen: only the kept work speaks.
    h.aiDraft = null;
    open();
    await waitFor(() => expect(rowValue("title")).toBe("Dining chair"));
    expect(rowValue("size")).toMatch(/^Large/);
    expect(rowValue("size")).toContain(", our guess");
  });

  it("DEC-313: with no AI answer the size follows the category as our guess, and never holds up Post", async () => {
    h.user = { id: "u1" };
    h.aiFails = true;
    open();
    await screen.findByRole("heading", { name: "Photos" });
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
    await screen.findByText("Vender varios");
    expect(container.querySelector('[data-sell-chooser] section')?.getAttribute("aria-label")).toBe("Vender algo");
    for (const w of ["¿Qué le gustaría hacer?", "Un artículo", "Primero las fotos; nosotros escribimos el anuncio.", "Regalarlo", "Más formas"]) {
      expect(container.textContent, w).toContain(w);
    }
    for (const w of ["Sell something", "What would you like to do?", "One item", "Sell a bunch", "Give away free", "More ways", "Photos first"]) {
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

describe("Q4-56: the rest of selling reads in Spanish (DEC-314)", () => {
  const wrap = (ui: React.ReactNode) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
  };
  const spanish = async () => { setLang("es"); await ensureLangLoaded(); };

  it("DEC-314: the Set up selling screen reads in Spanish", async () => {
    h.user = { id: "u1" };
    await spanish();
    const { container } = wrap(<SellerSetupGate><p>form</p></SellerSetupGate>);
    // AppPage is mocked here (its title is checked in sellerSetup.test.tsx), so the screen's own words are read.
    await screen.findByText(esDeclSell["dsu.intro"]);
    for (const k of ["dsu.intro", "dsu.address", "dsu.addressPrivate", "dsu.when", "dsu.save"] as const) expect(container.textContent, k).toContain(esDeclSell[k]);
    expect(screen.getByPlaceholderText(esDeclSell["dad.placeholder"])).toBeTruthy();
    for (const w of ["Set up selling", "Pickup address", "When buyers can come", "Save and continue", "Buyers need to know"]) expect(container.textContent, w).not.toContain(w);
  });

  it("DEC-314: the exact-spot note and the moving sale's details read in Spanish", async () => {
    await spanish();
    const note = wrap(<AddressNeedsExactSpot typedAddress="1 Main St" inexact={{ address: "1 Main St" }} locating={false} shareMyLocation={async () => {}} />);
    expect(note.container.textContent).toContain(esDeclSell["dsl.exactSpot.head"]);
    expect(note.container.textContent).toContain(esDeclSell["dsl.exactSpot.btn"]);
    expect(note.container.textContent).not.toMatch(/We found your area|I'm at this address/);
    cleanup();
    const sale = wrap(<MovingSaleDetails userId="u1" moveOutOn="2026-12-20" today="2026-12-07" />);
    for (const k of ["dms.name", "dms.starts", "dms.publicNote", "dms.save"] as const) expect(sale.container.textContent, k).toContain(esDeclSell[k]);
    expect(sale.container.textContent).not.toMatch(/Sale name|Start date to show|Save sale details/);
  });

  it("DEC-314: the moving sale line, the row checks, the photo notes and the saved-work notes read in Spanish", async () => {
    await spanish();
    expect(movingSaleLine("2026-12-07", 1, "2026-12-07")).toBe("Se muda hoy. 1 artículo a la venta.");
    expect(movingSaleLine("2026-12-14", 12, "2026-12-07")).toMatch(/^Se muda el .+\. 12 artículos a la venta\.$/);
    expect(movingSaleWhen("2026-12-01", "2026-12-14", 3, "2026-12-07")).toContain("3 artículos a la venta");
    expect(moveRowProblem({ title: "Chair", price: "5000", floor: "" })).toBe(esDeclSell["dms.rowPrice"]);
    expect(unusablePhotosNote([{ name: "a.heic", error: new Error("x") }])).toMatch(/^Esta foto no se agregó \(a\.heic\):/);
    const realPhotos = await vi.importActual<typeof import("@/lib/declutter/photos")>("@/lib/declutter/photos");
    await expect(realPhotos.cleanListingPhoto(new File(["x"], "a.txt", { type: "text/plain" }))).rejects.toThrow(esDeclSell["dph.onlyPhotos"]);
    // Bytes that are not a picture cannot be cleaned: said in Spanish too.
    await expect(realPhotos.cleanListingPhoto(new File(["not a picture"], "a.jpg", { type: "image/jpeg" }))).rejects.toThrow(esDeclSell["dph.uncleanable"]);
    expect(noCityInAddress()).toBe(esDeclSell["dsu.noCity"]);
    expect(pickupFromPlaces([{ id: "p", label: "Casa", address: "1 Main St, Baton Rouge, LA", area: "Baton Rouge", lat: 30, lng: -91, position: 0, weekdays: [] }])?.line).toBe("Recogida en Casa");
    const { AlreadyPosted } = await vi.importActual<typeof import("@/lib/declutter/api")>("@/lib/declutter/api");
    expect(new AlreadyPosted("i1").userMessage).toBe(esDeclSell["dsv.alreadyPosted"]);
    // English readers keep the exact English.
    __resetLangForTests();
    expect(noCityInAddress()).toBe(NO_CITY_IN_ADDRESS);
    expect(movingSaleLine("2026-12-07", 2, "2026-12-07")).toBe("Moving out today. 2 items for sale.");
  });

  it("DEC-314: a listing this device could not keep says so in Spanish", async () => {
    h.diskFails = true;
    await spanish();
    open();
    await waitFor(() => expect(document.getElementById("sell-files")).not.toBeNull());
    addPhotos("a.jpg");
    await screen.findByText(esDeclSell["dsv.notSaved"], {}, { timeout: 4000 });
    expect(screen.queryByText(enDeclSell["dsv.notSaved"])).toBeNull();
  });

  it("DEC-314: every new selling word has a Spanish twin and reads plainly", () => {
    const keys = (Object.keys(enDeclSell) as (keyof typeof enDeclSell)[]).filter((k) => /^(dsu|dad|dms|dph|dsv)\./.test(k));
    expect(keys.length).toBeGreaterThan(60);
    for (const k of keys) {
      expect(esDeclSell[k], k).toBeTruthy();
      expect(esDeclSell[k], `${k} still English`).not.toBe(enDeclSell[k]);
      expect(enDeclSell[k], k).not.toMatch(/\u2014|!/);
      expect(esDeclSell[k], k).not.toMatch(/\u2014/);
    }
  });
});

describe("Q4-56: the approval cards and review rows read in Spanish (FTU-1233)", () => {
  const wrap = (ui: React.ReactNode) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
  };

  it("FTU-1233: a Helpr's listings waiting for the seller's OK read in Spanish", async () => {
    h.listed = [
      { item_id: "i1", job_id: "j1", title: "Mesa", price_cents: 2000, floor_price_cents: 2000, helpr_first_name: "Ana", sent_at: null },
      { item_id: "i2", job_id: "j1", title: "Silla", price_cents: 1000, floor_price_cents: 1000, helpr_first_name: "Ana", sent_at: null },
    ];
    setLang("es");
    await ensureLangLoaded();
    const { container } = wrap(<ListedForYouCard userId="u1" />);
    await screen.findByText("Mesa");
    // FTUD-353: "Quitar anuncio" sits behind the row's "..." button, whose name is in Spanish too.
    fireEvent.click(screen.getByRole("button", { name: "Más opciones para Mesa" }));
    for (const w of ["Ana escribió estos 2 anuncios por usted.", "Quitar anuncio", "Aprobar los 2"]) expect(container.textContent, w).toContain(w);
    for (const w of ["wrote these", "Remove listing", "Approve all"]) expect(container.textContent, w).not.toContain(w);
  });

  it("FTU-1233: a manager's drafts waiting for the seller's OK read in Spanish", async () => {
    h.waiting = [{ item_id: "i1", title: "Mesa", price_cents: 0, submitted_at: "2026-12-07T10:00:00Z" }];
    setLang("es");
    await ensureLangLoaded();
    const { container } = wrap(<ManagerWaitingForOk userId="u1" />);
    await screen.findByText("Mesa");
    expect(screen.getByRole("heading", { name: esListForSeller["lfs.ap.title"] })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: esListForSeller["lfs.mw.sendBack"] }));
    expect(screen.getByPlaceholderText(esListForSeller["lfs.mw.notePh"])).toBeTruthy();
    expect(container.textContent).toContain(esListForSeller["lfs.mw.nextTick"]);
    for (const w of ["Waiting for your OK", "Send back", "Approve", "Next:", "Free"]) expect(container.textContent, w).not.toContain(w);
  });

  it("FTU-1233: the review rows' Edit button reads in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    wrap(<ul><ReviewRow title="Fotos" body="2 fotos" onEdit={() => {}} /></ul>);
    expect(screen.getByRole("button", { name: "Editar fotos" }).textContent).toBe("Editar");
  });

  it("FTU-1233: every new approval word has a Spanish twin and reads plainly", () => {
    const keys = (Object.keys(enListForSeller) as (keyof typeof enListForSeller)[]).filter((k) => /^lfs\.(ap\.(notYet|approved|removed|removeFailed|yourHelpr|wrote|notThis|approve)|mw\.|rv\.)/.test(k));
    expect(keys.length).toBeGreaterThan(20);
    for (const k of keys) {
      expect(esListForSeller[k], k).toBeTruthy();
      expect(esListForSeller[k], `${k} still English`).not.toBe(enListForSeller[k]);
      expect(enListForSeller[k], k).not.toMatch(/\u2014|!/);
    }
    expect(esSuggest["sug.thanks"]).toBeTruthy();
    expect(esSuggest["sug.thanks"]).not.toBe(enSuggest["sug.thanks"]);
  });
});

describe("Q4-56: the Helpr-list-it sheet and the sell-for-me blanks read in Spanish (FTU-1233)", () => {
  const blanks = SELL_FOR_ME_BLANKS.map((b) => `${b.label}: ${b.placeholder}`).join("\n");
  const english = ["What the Helpr does", "What you do", "What you pay", "Who keeps the sale money", "What doesn't sell", "Not now", "Post the job"];

  it("FTU-1233: 'How hiring a local Helpr works' has no English row or button for a Spanish member", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<MemoryRouter><HelprListExplainSheet open onClose={() => {}} /></MemoryRouter>);
    const sheet = await waitFor(() => { const el = document.querySelector("[data-helpr-explain]"); expect(el).not.toBeNull(); return el!; });
    const titles = [...sheet.querySelectorAll("dt")].map((d) => d.textContent);
    expect(titles).toEqual(["sf.hl.whoTitle", "sf.hl.r1Title", "sf.hl.r2Title", "sf.hl.r3Title", "sf.hl.r4Title", "sf.hl.r5Title"].map((k) => esSellForm[k as keyof typeof esSellForm]));
    expect(sheet.textContent).toContain(esSellForm["sf.hl.r2Line"]);
    expect(screen.getByRole("button", { name: esSellForm["sf.hl.notNow"] })).toBeTruthy();
    expect(screen.getByRole("button", { name: esSellForm["sf.hl.postJob"] })).toBeTruthy();
    for (const w of english) expect(screen.queryByText(w), w).toBeNull();
    for (const r of HELPR_LIST_ROWS) expect(sheet.textContent, r.line).not.toContain(r.line);
  });

  it("FTU-1233: English readers keep the exact English rows and buttons", () => {
    render(<MemoryRouter><HelprListExplainSheet open onClose={() => {}} /></MemoryRouter>);
    for (const w of english) expect(screen.getAllByText(w).length, w).toBeGreaterThan(0);
    expect(HELPR_LIST_ROWS.map((r) => r.title)).toEqual(english.slice(0, 5));
  });

  it("FTU-1233: the sell-for-me blanks and price suggestion read in Spanish, and the answer stays the English line", async () => {
    setLang("es");
    await ensureLangLoaded();
    let desc = blanks;
    const { container } = render(<SellForMeBlanks description={desc} setDescription={(v) => { desc = v; }} refused />);
    expect(screen.getAllByText(esSellForm["sf.bl.missing"]).length).toBe(2);
    expect(screen.getByPlaceholderText(esSellForm["sf.bl.howMany"])).toBeTruthy();
    for (const k of ["sf.bl.countLabel", "sf.bl.sizeLabel", "sf.bl.small", "sf.bl.furniture", "sf.bl.mix"] as const) expect(container.textContent, k).toContain(esSellForm[k]);
    for (const w of ["Answer this to continue.", "How many items", "Rough size", "Small things", "Furniture", "A mix"]) expect(container.textContent, w).not.toContain(w);
    fireEvent.click(screen.getByRole("button", { name: esSellForm["sf.bl.furniture"] }));
    expect(desc).toContain("Rough size: Furniture");
    cleanup();
    const price = render(<SellForMePriceSuggestion description={"How many items: 12"} budget={0} onUse={() => {}} />);
    expect(price.container.textContent).toContain("Sugerido para unos 12 artículos");
    expect(screen.getByRole("region", { name: esSellForm["sf.bl.suggestedAria"] })).toBeTruthy();
    expect(price.container.textContent).toMatch(/Usar \$\d+/);
    expect(price.container.textContent).not.toMatch(/Suggested|About 10 minutes|Use \$/);
  });

  it("FTU-1233: every new sheet and blank word has a Spanish twin and reads plainly", () => {
    const keys = (Object.keys(enSellForm) as (keyof typeof enSellForm)[]).filter((k) => /^sf\.(hl\.(r\d|notNow|continue)|bl\.)/.test(k));
    expect(keys.length).toBeGreaterThan(20);
    for (const k of keys) {
      expect(esSellForm[k], k).toBeTruthy();
      expect(esSellForm[k], `${k} still English`).not.toBe(enSellForm[k]);
      expect(enSellForm[k], k).not.toMatch(/\u2014|!/);
      expect(esSellForm[k], k).not.toMatch(/\u2014/);
    }
  });
});
