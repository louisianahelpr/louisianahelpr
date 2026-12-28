/**
 * Photo-first selling on ONE screen (owner 2026-10-19 photo first, as on Mercari / OfferUp; owner 2026-10-29 "ai
 * should always be doing most of the work for declutter listing"): a NEW listing is one screen, photos at the top,
 * Claude's listing as summary rows, the tax box and one "Post it". Before Post the photos wait on
 * the device (previews only, nothing uploaded); Post creates the draft and uploads them to it, then lists it.
 * The API is stubbed: this checks the order of calls, not the backend.
 *
 * @mutate src/components/declutter/useSellFlowState.ts | uploadHeld(id, waiting), form.free ? null : | null, form.free ? null :
 * @mutate src/components/declutter/useSellFlowState.ts |           setHeld((h) => [...h, f]);\n |           void f;\n
 * @mutate src/components/declutter/DeclutterSellPhotos.tsx |   const count = uploaded.length + held.length; |   const count = uploaded.length;
 * @mutate src/components/declutter/SellOneScreen.tsx |           <SellPhotos\n |           <span hidden />{false && <SellPhotos\n
 * @mutate src/components/declutter/DeclutterSellPhotos.tsx | ) : (coverHeld >= 0 ? i === coverHeld : uploaded.length === 0 && i === 0) && <CoverChip />} | ) : <CoverChip />}
 */
import { buyerPriceLabel } from "@/components/declutter/BuyerPrice";
import { describe, expect, it, vi, beforeEach } from "vitest";
// TICK-1: a seller who never confirmed the statements, so the box is asked (once: src/test/fixQueue1203/tick-1.test.tsx).
vi.mock("@/lib/declutter/sellerAttested", () => ({ sellerAttestedKey: (u?: string) => ["declutter", "seller-attested", u], fetchSellerAttested: async () => false }));
// FTU-1232: the sell screen records its steps; never sent from a unit test.
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DropSchedule } from "./DeclutterSellSteps";
import { SellHandoverChoices } from "./SellHandoverChoices";

const PLACE = { id: "pl", position: 1, label: "Home", address: "100 Main Street, Baton Rouge, LA 70802", area: "Mid-City, Baton Rouge", lat: 30.45, lng: -91.15, weekdays: [6] };
const savedRow = vi.hoisted(() => ({ value: null as unknown, places: [] as unknown[] }));
const NEW_ID = "0f0e0d0c-0b0a-4908-8706-0504030201ff";
const calls: string[] = [];
const aiCalls: string[][] = [];
const drafts: { priceCents: number; floorPriceCents: number }[] = [];
const drops: [string, number][] = [];
const DRAFT = {
  title: "Mid-century walnut dresser", description: "Six drawers, solid walnut, light scratches on top.",
  category: "furniture", deliverySize: "large", conditionStars: 4, flagged: false,
  // Owner 2026-10-29: Claude sets the starting price too.
  priceDollars: 45, priceReason: "Solid walnut with light wear, so it should sell fast.",
};
/** What the upload does: which photos fail, a hold to look at a slow Post, and what reached the draft. */
const upload = {
  failing: new Set<string>(),
  gate: null as Promise<void> | null,
  onDraft: [] as { id: string; storage_path: string }[],
};
/** LEAD-POST-SLOW (a): each photo's early upload, the id Post created with, and early objects Post didn't use. */
const early = { staged: [] as string[], attached: [] as string[], createdWith: [] as (string | undefined)[], dropped: [] as string[], serverId: null as string | null };
/** DSE-03: a photo named "slow*" is prepared once this lets go. */
const clean = { gate: null as Promise<void> | null };
/** LEAD-POST-SLOW: holds for the photo check and the tax tick, to see what Post does while each is still out. */
const post = { checkGate: null as Promise<void> | null, attestGate: null as Promise<void> | null, checksStarted: 0, attested: 0 };
/** Claude's answer: resolves at once unless a test holds it to look at the "writing" state. */
const aiAnswer = {
  fails: false,
  hold: false,
  release: null as null | (() => void),
  // Photo coach (owner 2026-10-29): a test may add a cover pick and a photo tip.
  extra: {} as { coverPhoto?: number; photoTip?: string; description?: string; title?: string; priceDollars?: number; noItem?: boolean },
  next(): Promise<typeof DRAFT> {
    const d = { ...DRAFT, ...this.extra };
    if (!this.hold) return Promise.resolve(d);
    return new Promise((res) => { this.release = () => res(d); });
  },
};

// The one-time setup in front of posting is proved in sellerSetup.test.tsx; here, the form behind it.
// Owner 11-11 ~3:25 PM: declutter_my_setup_fee not deployed in these specs (PGRST202): the client's own fee reading.
vi.mock("@/components/declutter/SellerSetup", () => ({ SellerSetupGate: ({ children }: { children: React.ReactNode }) => children }));
// Whether a photo can be prepared is a browser matter (jsdom has no canvas): "bad*" can't.
vi.mock("@/lib/declutter/photos", async (orig) => ({
  ...(await orig<object>()),
  cleanListingPhoto: async (f: File) => {
    if (f.name.startsWith("slow")) await clean.gate;
    if (f.name.startsWith("bad")) throw new (await import("@/lib/declutter/errors")).ListingPhotoError("We couldn't prepare this photo.");
    return f;
  },
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
// The payout prompt is its own component with its own test (declutterScreens); it asks Stripe.
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/hooks/useUserLocation", () => ({
  useUserLocation: () => ({ status: "idle" }),
  getCachedUserLocation: () => null,
  deriveFallbackLocation: async () => null,
}));
vi.mock("@/lib/addressLookup", () => ({ lookUpAddress: async () => ({ status: "exact", lat: 30.45, lng: -91.15 }) }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children, phoneHidesTitle, hidesTitle }: { title: string; children: React.ReactNode; phoneHidesTitle?: boolean; hidesTitle?: boolean }) => (
    <main>
      <h1 data-phone-hides-title={phoneHidesTitle ? "" : undefined} data-hides-title={hidesTitle ? "" : undefined}>{title}</h1>
      {children}
    </main>
  ),
}));
vi.mock("./DeclutterPriceHint", () => ({ default: () => null }));
// A first sale's address box (FirstSalePickup): no address list in jsdom, so the box is a plain field.
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
// No earlier listing: the form starts blank (the last-setup prefill has its own test, declutterSellLastSetup).
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => null }));
// No remembered listing choices saved (owner 2026-10-30): the app's defaults; the save at Post goes nowhere.
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/sellerDefaults")>()), fetchSellerDefaults: async () => savedRow.value, saveSellerDefaults: async () => true }));
// The seller's saved place, from the one-time setup: what a new listing uses (sellerSetup.test.tsx asks for it).
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => savedRow.places }));
// The porch weekday chips' read (SellPorchDays.tsx; its own test is sellPorchDays): none picked.
vi.mock("@/lib/declutter/porchDays", () => ({ fetchMyPorchDays: async () => null, saveMyPorchDays: async () => [], PORCH_DAYS_NOT_DEPLOYED: "not_deployed" }));
vi.mock("@/lib/declutter/api", () => ({
  fetchItem: async () => null,
  fetchMyItemPrivate: async () => null,
  // Times saved (the seller set up before): a first sale with none is sellOneQuickList.test.tsx.
  fetchMyPickupWindows: async () => [{ weekday: 6, starts_local: "09:00:00", ends_local: "12:00:00" }],
  fetchPhotos: async () => upload.onDraft,
  fetchHasAgreedSales: async () => false,
  photoPublicUrl: (p: string) => `https://cdn/${p}`, photoCardUrl: (p: string) => `https://cdn/${p}`, CARD_PHOTO_PX: 480,
  // Before 20261031160546 is live the server picks its own id (early.serverId); after it, the one the app chose.
  createDraft: async (f: { priceCents: number; floorPriceCents: number }, withId?: string) => {
    calls.push("createDraft");
    drafts.push(f);
    early.createdWith.push(withId);
    return early.serverId ?? withId ?? NEW_ID;
  },
  stageListingPhoto: async (_u: string, id: string, f: File) => { early.staged.push(`${id}:${f.name}`); return `u1/declutter/${id}/${f.name}`; },
  dropStagedPhotos: async (paths: string[]) => { early.dropped.push(...paths); },
  setDropPct: async (id: string, pct: number) => { drops.push([id, pct]); return pct; },
  fetchItemDropState: async () => null,
  updateDraft: async () => "ok",
  setPorchOk: async () => true,
  setKeepUp: async () => true,
  setHandovers: vi.fn(async (_id: string, ways: string[]) => ways),
  fetchItemHandovers: async () => null,
  addPhotoSteadily: async (_u: string, id: string, f: File, o?: { uploadedPath?: string }) => {
    await upload.gate;
    if (upload.failing.has(f.name)) throw new Error("photo_not_uploaded");
    calls.push(`addPhoto:${id}:${f.name}`);
    if (o?.uploadedPath) early.attached.push(o.uploadedPath);
    upload.onDraft.push({ id: `p-${f.name}`, storage_path: f.name });
    return "p";
  },
  removePhoto: async () => undefined,
  requestAiDraft: async () => ({}),
  // Owner 2026-10-28: a new listing's held photos go to Claude by themselves (SellAiDraft.tsx).
  requestAiDraftFromPhotos: (files: File[]) => { aiCalls.push(files.map((f) => f.name)); return aiAnswer.fails ? Promise.reject(new Error("ai_unavailable")) : aiAnswer.next(); },
  requestAiCheck: async () => ({ checked: true, flagged: false }),
  requestAiCheckWithRetry: async () => { post.checksStarted += 1; calls.push("check"); await post.checkGate; return { checked: true, flagged: false }; },
  setPickupWindows: async () => { calls.push("windows"); return 1; },
  attestItem: async () => { await post.attestGate; post.attested += 1; calls.push("attest"); },
  publishItem: async () => { calls.push("publish"); return "live"; },
  // LEAD-OFFERS-CHOICE part (2): offers off goes on the draft before it is up.
  setOfferRules: async (id: string, accepts: boolean, auto: boolean) => { calls.push(`offers:${id}:${accepts}:${auto}`); },
}));

// DEC-309 (Q4-79): the strikes gate in front of every sell route has its own test (src/test/fixQueue1203/q4-79.test.tsx).
vi.mock("@/components/declutter/SellStrikesGate", () => ({ SellStrikesGate: ({ children }: { children?: unknown }) => children }));
import DeclutterSellPage from "@/pages/declutter/DeclutterSellPage";
import * as api from "@/lib/declutter/api";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";
import { enSellForm } from "@/lib/i18n/enSellForm";

/** A settings row's value in the listing summary (owner 2026-11-01): "drops", "free" or "pickup". */
const settingsValue = (id: string) => document.querySelector(`[data-settings-row="${id}"] [data-settings-value]`)?.textContent ?? null;

/** Where Post lands: the address and the router state the "Your listing is live" sheet reads. */
function SellingTabProbe() {
  const loc = useLocation();
  return <p data-testid="landed" data-search={loc.search} data-state={JSON.stringify(loc.state)}>Selling tab</p>;
}

function open(entry = "/declutter/sell") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(featureSwitchBatchKey("u1"), { declutter: true });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/declutter/sell" element={<DeclutterSellPage />} />
          <Route path="/declutter" element={<SellingTabProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const jpg = (name: string) => new File(["x"], name, { type: "image/jpeg" });
const addPhotos = (...names: string[]) => fireEvent.change(document.getElementById("sell-files")!, { target: { files: names.map(jpg) } });
const rowValue = (field: string) => document.querySelector(`[data-summary-row="${field}"] [data-summary-value]`)?.textContent ?? null;

/** The tax box: all Post needs besides the photos and Claude's listing (the rest comes from the seller's settings). */
function fillWaysAndTax() {
  fireEvent.click(document.getElementById("sell-tax")!);
}

describe("photo-first selling, one screen", () => {
  beforeEach(() => {
    savedRow.value = null;
    savedRow.places = [PLACE];
    calls.length = 0;
    upload.failing = new Set();
    upload.gate = null;
    upload.onDraft.length = 0;
    aiCalls.length = 0;
    drafts.length = 0;
    drops.length = 0;
    aiAnswer.fails = false;
    aiAnswer.hold = false;
    aiAnswer.release = null;
    aiAnswer.extra = {};
    post.checkGate = null;
    post.attestGate = null;
    post.checksStarted = 0;
    post.attested = 0;
    early.staged.length = 0;
    early.attached.length = 0;
    early.createdWith.length = 0;
    early.dropped.length = 0;
    early.serverId = null;
    // The id the app picks for a new listing at its first photo (LEAD-POST-SLOW (a)).
    vi.spyOn(crypto, "randomUUID").mockReturnValue(NEW_ID as ReturnType<typeof crypto.randomUUID>);
    let n = 0;
    URL.createObjectURL = vi.fn(() => `blob:preview-${++n}`);
    URL.revokeObjectURL = vi.fn();
  });

  /**
   * DSE-03: Post tapped while photos were still being prepared listed the item with the ready ones and dropped the rest
   * without a word. It now waits for them, says so, and posts them all.
   * @mutate src/components/declutter/SellOneScreen.tsx |     if (uploading > 0) {\n      setTried(false);\n      setPostWhenWritten("photos");\n      return;\n    } |
   * @mutate src/components/declutter/useSellFlowState.ts |       setUploading((n) => n + list.length); // a second pick | setUploading(list.length); // a second pick
   */
  it("DSE-03: Post waits for photos still being added, then posts every one of them", async () => {
    let release = () => {};
    clean.gate = new Promise<void>((r) => { release = r; });
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    fireEvent.click(screen.getByRole("button", { name: "Edit price" }));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "40" } });
    fillWaysAndTax();
    addPhotos("slow1.jpg", "slow2.jpg");
    addPhotos("slow3.jpg");
    await screen.findByText("Adding 3…");
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    expect(await screen.findByText("Adding 3 more photos, then we post it.")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 30));
    expect(calls).toEqual([]);
    release();
    await waitFor(() => expect(calls).toContain("publish"));
    expect(calls.filter((c) => c.startsWith("addPhoto")).map((c) => c.split(":")[2]).sort()).toEqual(["a.jpg", "slow1.jpg", "slow2.jpg", "slow3.jpg"]);
  });

  // Owner 2026-10-29: a new listing is ONE screen. No step walk ("Continue", "1 of 5"); the summary rows and one Post.
  // @mutate src/components/declutter/SellOneScreen.tsx |           {s.publishing ? (s.postStep ?? tr("sf.postingShort")) : settingUp ? tr("sf.fs.saving") : s.isGuest ? tr(guestCta) : tr("sf.postIt")} |           {s.publishing ? (s.postStep ?? tr("sf.postingShort")) : settingUp ? tr("sf.fs.saving") : s.isGuest ? tr(guestCta) : "Continue"}
  // @mutate src/components/declutter/SellSummaryCard.tsx | <Row {...row("size")} title={t("sell.size")} value={sizeValue} | <Row {...row("size")} field="title" title={t("sell.size")} value={sizeValue}
  it("a NEW listing is one screen: photos, the summary rows, the tax box and Post it; no step walk, and no settings on it (owner 2026-10-30)", async () => {
    open();
    expect(await screen.findByRole("heading", { name: "Photos" })).toBeInTheDocument();
    // DEC-320: before any photo the listing card is folded; "Fill it in myself" opens it.
    fireEvent.click(screen.getByRole("button", { name: "Fill it in myself" }));
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(screen.queryByText(/\b\d of 5\b/)).toBeNull();
    expect(screen.getByRole("button", { name: "Post it" })).toBeInTheDocument();
    const rows = [...document.querySelectorAll("[data-summary-row]")].map((r) => r.getAttribute("data-summary-row"));
    expect(rows).toEqual(["title", "price", "category", "condition", "description", "size"]);
    // DEC-313 (Q4-56): size is not one of the owner's six. FTUD-223: with no photo and no category nothing was guessed,
    // so the row asks for it; once a photo or category is in it follows the category as our guess (tests below).
    expect(rowValue("size")).toBe("Add a size");
    expect(screen.queryByRole("heading", { name: "How buyers get it" })).toBeNull();
    expect(screen.queryByLabelText("Pickup address")).toBeNull();
    // FTU-1696: offers and trades wait in the closed "More options" row, so no switch is in sight; opened, those two are
    // the only ones on the screen.
    expect(screen.queryAllByRole("switch")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /^More options/ }));
    expect(screen.queryAllByRole("switch").map((s) => s.id)).toEqual(["sell-offers", "sell-trades"]);
    expect(document.querySelector("[data-auto-free]")).toBeNull();
    expect(document.querySelector("[data-selling-settings]")).not.toBeNull();
    expect(document.querySelector("[data-sell-tax]")).not.toBeNull();
    // Once the photo tool answers, the size row stays in sight as our guess (DEC-321 / FTU-1769, Q4-56: it was hidden
    // and a chair posted as "needs a truck"), since it sets the delivery price.
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    expect([...document.querySelectorAll("[data-summary-row]")].map((r) => r.getAttribute("data-summary-row"))).toEqual(["title", "price", "category", "condition", "description", "size"]);
    expect(rowValue("size")).toMatch(/, our guess$/);
  });

  // DA-5 (Declutter audit 2026-10-30): a free listing's private address said "Only the buyer who pays sees it".
  // @mutate src/components/declutter/SellFormParts.tsx | : (form.free ? t("sf.wy.privFree") : | : (false ? t("sf.wy.privFree") :
  it("DA-5: the private pickup address names who sees it: the buyer who pays, or (free) the person who gets it", async () => {
    // The words now live on a saved draft (a new listing has no address box).
    const src = readFileSync(join(process.cwd(), "src/components/declutter/SellFormParts.tsx"), "utf8");
    // F260q: the words are in enSellForm; the free branch reads the person who gets it, the paid one the buyer who pays.
    expect(src).toContain('(form.free ? t("sf.wy.privFree") : t("sf.wy.priv"))');
    expect(enSellForm["sf.wy.privFree"]).toBe("Private. Only the person who gets it sees it.");
    expect(enSellForm["sf.wy.priv"]).toBe("Private. Only the buyer who pays sees it.");
  });

  // LEAD-OFFERS-CHOICE part (2) (owner 2026-10-31): the Price row's own Accept offers starts from the saved default,
  // and OFF is saved on the draft before it is listed. On (the server's default) sends nothing.
  // @mutate src/components/declutter/useSellerDefaultsPrefill.ts |     setOffersWanted?.(row ? row.acceptsOffers : SELLER_DEFAULTS.acceptsOffers); |     void row;
  // @mutate src/components/declutter/useSellFlowState.ts |         !offersWanted && !form.free && (!urlItemId \|\| item.data?.accepts_offers !== false) | false
  // @mutate src/components/declutter/SellFormParts.tsx | onCheckedChange={(v) => setOffersWanted(v === true)} | onCheckedChange={() => {}}
  // @mutate src/components/declutter/useSellerDefaultsPrefill.ts |       acceptsOffers: offersWanted ?? saved.data?.acceptsOffers ?? SELLER_DEFAULTS.acceptsOffers, |       acceptsOffers: saved.data?.acceptsOffers ?? SELLER_DEFAULTS.acceptsOffers,
  it("Accept offers starts from the saved default; off is saved on the draft before it is listed, and remembered", async () => {
    savedRow.value = { keepUp: false, drops: false, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["porch"], acceptsOffers: false };
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg", "b.jpg", "c.jpg");
    expect(await screen.findByText("We wrote your listing. Check it before you post.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit price" }));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: /More options/ })); // FTU-1696
    const offers = await screen.findByRole("switch", { name: /Accept offers/ });
    await waitFor(() => expect(offers).toHaveAttribute("aria-checked", "false"));
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await waitFor(() => expect(calls).toContain("publish"));
    expect(calls.indexOf(`offers:${NEW_ID}:false:false`)).toBeGreaterThan(-1);
    expect(calls.indexOf(`offers:${NEW_ID}:false:false`)).toBeLessThan(calls.indexOf("publish"));
  });

  it("Accept offers turned on in the form sends nothing (the server's default) and is what is remembered", async () => {
    savedRow.value = { keepUp: false, drops: false, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["porch"], acceptsOffers: false };
    const defaults = await import("@/lib/declutter/sellerDefaults");
    const save = vi.spyOn(defaults, "saveSellerDefaults");
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg", "b.jpg", "c.jpg");
    expect(await screen.findByText("We wrote your listing. Check it before you post.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit price" }));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: /More options/ })); // FTU-1696
    const offers = await screen.findByRole("switch", { name: /Accept offers/ });
    await waitFor(() => expect(offers).toHaveAttribute("aria-checked", "false"));
    fireEvent.click(offers);
    expect(offers).toHaveAttribute("aria-checked", "true");
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await waitFor(() => expect(calls).toContain("publish"));
    expect(calls.some((c) => c.startsWith("offers:"))).toBe(false);
    await waitFor(() => expect(save).toHaveBeenCalledWith("u1", expect.objectContaining({ acceptsOffers: true })));
    save.mockRestore();
  });

  it("held photos wait on the device; Post creates the draft, uploads them, saves the price choice, then lists it", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    expect(document.querySelector("[data-add-photos]")).not.toBeNull();
    addPhotos("a.jpg", "b.jpg", "c.jpg");
    expect(await screen.findByText(/^3 of 12/)).toBeInTheDocument();
    expect(document.querySelectorAll("[data-held-photo]")).toHaveLength(3);
    // Board 31a: the first photo, and only the first, is marked as the cover.
    const covers = document.querySelectorAll("[data-cover-chip]");
    expect(covers).toHaveLength(1);
    expect(covers[0].closest("[data-held-photo]")).toBe(document.querySelectorAll("[data-held-photo]")[0]);
    expect(await screen.findByText("We wrote your listing. Check it before you post.")).toBeInTheDocument();
    expect(calls).toEqual([]); // no draft yet: the photos go up into the folder of the id Post will create

    fireEvent.click(screen.getByRole("button", { name: "Edit price" }));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "40" } });
    // FTUD-85 (owner fix list 12-11): a first listing starts with drops OFF (was ON from 2026-10-30); the seller turns
    // them on with a plain yes/no.
    // @mutate src/lib/declutter/sellerDefaults.ts | { keepUp: true, drops: false, dropPct: 5, | { keepUp: true, drops: true, dropPct: 5,
    await waitFor(() => expect(settingsValue("drops")).toBe("Off"));
    // The seller says yes: then the lowest price starts at half the asking price, and the step is what's stored.
    fireEvent.click(screen.getByRole("switch", { name: "Lower the price each night if it doesn't sell" }));
    await waitFor(() => expect(settingsValue("drops")).toBe("Your price drops 5% each evening it doesn't sell, never below $20"));
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await waitFor(() =>
      expect(calls).toEqual(["createDraft", `addPhoto:${NEW_ID}:a.jpg`, `addPhoto:${NEW_ID}:b.jpg`, `addPhoto:${NEW_ID}:c.jpg`, "attest", "publish", "check"]),
    );
    // The seller's choice is what the server stores: their lowest price and their step.
    // @mutate src/components/declutter/useSellFlowState.ts | form.free ? null : setDropPct(id, choice.dropPct)]); | null]);
    expect(drafts).toEqual([expect.objectContaining({ priceCents: 4000, floorPriceCents: 2000 })]);
    expect(drops).toEqual([[NEW_ID, 5]]);
  });

  // LEAD-POST-SLOW (a), owner 2026-10-31 ("nothing slow for users, under 2 s"): photos go up the moment they are added,
  // into the folder of the id the app picked; Post creates the draft with that id and only attaches them.
  // @mutate src/components/declutter/useSellFlowState.ts |           stage([[f, cleaned]]); |           void cleaned;
  // @mutate src/components/declutter/useSellFlowState.ts |       const id = await createDraft(fields, wanted ?? undefined); |       const id = await createDraft(fields);
  it("photos upload when added, not on Post; Post creates the draft with their id and only attaches them", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg", "b.jpg");
    await waitFor(() => expect(early.staged).toEqual([`${NEW_ID}:a.jpg`, `${NEW_ID}:b.jpg`]));
    expect(calls).toEqual([]);
    await screen.findByText("We wrote your listing. Check it before you post.");
    fireEvent.click(screen.getByRole("button", { name: "Edit price" }));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "40" } });
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await waitFor(() => expect(calls).toContain("publish"));
    expect(early.createdWith).toEqual([NEW_ID]);
    // Attached from where they already are, in the seller's order; nothing uploaded twice, nothing thrown away.
    expect(early.attached).toEqual([`u1/declutter/${NEW_ID}/a.jpg`, `u1/declutter/${NEW_ID}/b.jpg`]);
    expect(early.staged).toHaveLength(2);
    expect(early.dropped).toEqual([]);
  });

  it("a photo taken out before Post, or a server that picked another id, never leaves an early upload attached", async () => {
    early.serverId = "11111111-2222-4333-8444-555555555555";
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg", "b.jpg");
    await waitFor(() => expect(early.staged).toHaveLength(2));
    fireEvent.click(await screen.findByRole("button", { name: "Remove photo 1" }));
    await screen.findByText("We wrote your listing. Check it before you post.");
    fireEvent.click(screen.getByRole("button", { name: "Edit price" }));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "40" } });
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await waitFor(() => expect(calls).toContain("publish"));
    // The old server's id: b.jpg is uploaded again into the right folder, and both early objects are removed.
    expect(calls).toContain(`addPhoto:${early.serverId}:b.jpg`);
    expect(early.attached).toEqual([]);
    await waitFor(() => expect(early.dropped.sort()).toEqual([`u1/declutter/${NEW_ID}/a.jpg`, `u1/declutter/${NEW_ID}/b.jpg`]));
  });

  // Board 31b: the drop strip follows the real rule (the seller's step, down to a whole dollar, never below the lowest).
  // @mutate src/components/declutter/DeclutterSellSteps.tsx |     cur = Math.max(floorCents, dropStepCents(cur, pct)); |     cur = Math.max(floorCents, Math.floor(cur * 0.9));
  it("the drop strip on a saved draft follows the real rule", () => {
    render(<DropSchedule priceCents={4000} floorCents={3000} pct={10} />);
    const strip = document.querySelector("[data-drop-schedule]")!;
    expect([...strip.querySelectorAll("ol li")].map((li) => li.textContent)).toEqual(["$36", "$32", "$30"]);
    expect(strip.textContent).toMatch(/10% less each evening/);
    expect(strip.textContent).toMatch(/may stop sooner/);
  });

  // Audit posting 1030 #3: Post lands on the new address, carrying what the sheet reads.
  // @mutate src/components/declutter/useSellFlowState.ts | navigate("/declutter?tab=selling", { state | navigate("/declutter?view=selling", { state
  it("Post lands on ?tab=selling with the listing in router state, so \"Your listing is live\" opens", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    const landed = await screen.findByTestId("landed");
    expect(landed).toHaveAttribute("data-search", "?tab=selling");
    expect(JSON.parse(landed.getAttribute("data-state")!)).toEqual({ justListed: { itemId: NEW_ID, status: "live" } });
  });

  // Audit posting 1030 #2: a failed photo was thrown away and the listing went live without it.
  // @mutate src/components/declutter/useSellFlowState.ts |       if (failedPhotos.current > 0) return; |       void failedPhotos;
  // @mutate src/components/declutter/useSellFlowState.ts |     setHeld((h) => [...h.filter((f) => !up.has(f)), ...failed.filter((f) => !h.includes(f))]); |     setHeld([]);
  // @mutate src/components/declutter/SellOneScreen.tsx | onClick={() => void s.onPublish({ withoutFailed: true })} | onClick={() => void s.onPublish()}
  describe("a photo that fails at Post", () => {
    async function postWithAFailure() {
      upload.failing = new Set(["b.jpg", "d.jpg"]);
      open();
      await screen.findByRole("heading", { name: "Photos" });
      addPhotos("a.jpg", "b.jpg", "c.jpg", "d.jpg");
      await screen.findByText("We wrote your listing. Check it before you post.");
      fillWaysAndTax();
      fireEvent.click(screen.getByRole("button", { name: "Post it" }));
      return screen.findByText(/2 photos didn't upload/);
    }

    it("stays on screen, marked, and nothing is published", async () => {
      await postWithAFailure();
      expect(calls).not.toContain("publish");
      expect(document.querySelectorAll("[data-photo-failed]")).toHaveLength(2);
      expect(document.querySelector("[data-photo-count]")?.textContent).toContain("4 of 12");
      expect(screen.queryByTestId("landed")).toBeNull();
    });

    it("Try again sends only the failed ones, then publishes", async () => {
      await postWithAFailure();
      upload.failing = new Set();
      calls.length = 0;
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await screen.findByTestId("landed");
      expect(calls).toEqual([`addPhoto:${NEW_ID}:b.jpg`, `addPhoto:${NEW_ID}:d.jpg`, "attest", "publish", "check"]);
    });

    it("Post with 2 photos is the seller's choice: it publishes what went up and drops the rest", async () => {
      await postWithAFailure();
      calls.length = 0;
      fireEvent.click(await screen.findByRole("button", { name: "Post with 2 photos" }));
      await screen.findByTestId("landed");
      expect(calls).toEqual(["attest", "publish", "check"]);
    });

    it("with none up, Post with is not offered", async () => {
      upload.failing = new Set(["a.jpg"]);
      open();
      await screen.findByRole("heading", { name: "Photos" });
      addPhotos("a.jpg");
      await screen.findByText("We wrote your listing. Check it before you post.");
      fillWaysAndTax();
      fireEvent.click(screen.getByRole("button", { name: "Post it" }));
      await screen.findByText(/1 photo didn't upload/);
      expect(screen.queryByRole("button", { name: /^Post with/ })).toBeNull();
    });
  });

  // Audit posting 1030 #6: Write it again wiped what the seller had corrected.
  // @mutate src/components/declutter/SellAiDraft.tsx |   const theirs = AI_KEYS.filter((k) => before.theirs.includes(k) \|\| current[k] !== before.base[k]); |   const theirs = AI_KEYS.filter((k) => before.theirs.includes(k) && current[k] !== before.base[k]);
  it("Write it again keeps what the seller changed and fills the rest", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My grandmother's dresser" } });
    fireEvent.click(screen.getByRole("button", { name: "Done title" }));
    aiAnswer.extra = { description: "Rewritten words." };
    fireEvent.click(screen.getByRole("button", { name: "Write it again" }));
    await waitFor(() => expect(rowValue("description")).toBe("Rewritten words."));
    expect(rowValue("title")).toBe("My grandmother's dresser");
    // And again: still theirs.
    fireEvent.click(screen.getByRole("button", { name: "Write it again" }));
    await waitFor(() => expect(aiCalls).toHaveLength(3));
    await screen.findByRole("button", { name: "Write it again" });
    expect(rowValue("title")).toBe("My grandmother's dresser");
  });

  // Audit 11-10 F326 (High): a title and price typed BEFORE the first photo were overwritten by the writer's answer.
  // @mutate src/components/declutter/SellAiDraft.tsx |     if (!memory.current) memory.current = { base: aiFieldsOf(blank ?? formRef.current), theirs: [] }; |     if (!memory.current) memory.current = { base: aiFieldsOf(formRef.current), theirs: [] };
  it("F326: what the seller typed before the first photo stays; the writer fills the rest", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    // DEC-320: before any photo the listing card is folded; "Fill it in myself" opens it.
    fireEvent.click(screen.getByRole("button", { name: "Fill it in myself" }));
    fireEvent.click(screen.getByRole("button", { name: "Add title" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "TEST - please ignore" } });
    fireEvent.click(screen.getByRole("button", { name: "Done title" }));
    fireEvent.click(screen.getByRole("button", { name: "Add price" }));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: "Done price" }));
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    expect(rowValue("title")).toBe("TEST - please ignore");
    expect(rowValue("price")).toBe("$15");
    expect(rowValue("description")).toBe(DRAFT.description);
    // Audit 11-10 F330: Details is regular weight, the short rows stay semibold.
    const value = (field: string) => document.querySelector(`[data-summary-row="${field}"] [data-summary-value]`)!;
    expect(value("description").className).not.toMatch(/\bfont-semibold\b/);
    expect(value("title").className).toMatch(/\bfont-semibold\b/);
  });

  // F326: with no item in the photo the writer's advice went into the title, details and price, ready to post.
  // @mutate src/components/declutter/SellAiDraft.tsx | const noItemDraft = (d: AiDraft): boolean => d.noItem === true \|\| WRITER_WARNING_RE.test(d.title); | const noItemDraft = (d: AiDraft): boolean => false;
  it.each([
    ["the function says no item", { noItem: true, title: "No item seen", description: "", priceDollars: 1 }],
    ["an older function wrote its advice into the title", { title: "Item photo unclear - please retake photos", description: "The photo shows only a uniform gray, grainy surface.", priceDollars: 5 }],
  ])("F326: %s: nothing is filled in and the photos get one message", async (_name, extra) => {
    aiAnswer.extra = extra;
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We couldn't see an item in this photo. Try another photo in good light.");
    expect(screen.queryByText("We wrote your listing. Check it before you post.")).toBeNull();
    expect(document.querySelector('[data-summary-row="title"]')!.textContent).not.toMatch(/unclear|No item seen/);
    expect(document.querySelector('[data-summary-row="price"]')!.textContent).not.toMatch(/\$5\b|\$1\b/);
    expect(document.querySelector('[data-summary-row="description"]')!.textContent).not.toMatch(/uniform gray/);
    // The next photo is read again, and a real item fills the form.
    aiAnswer.extra = {};
    addPhotos("b.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    expect(rowValue("title")).toBe(DRAFT.title);
  });

  // Audit posting 1030 #7: tapping Post while the AI wrote said "Give the item a name".
  // @mutate src/components/declutter/SellOneScreen.tsx |     if (writing) {\n      setTried(false); |     if (false) {\n      setTried(false);
  // @mutate src/components/declutter/SellOneScreen.tsx |   const writing = s.ai.state.status === "busy"; |   const writing = false;
  // FTU-0838 (fix queue 12-03 Q3-07): it no longer posts by itself; the seller checks what was written and taps Post it again.
  it("Post while the AI is writing says so; when it finishes the seller checks it and taps Post it again", async () => {
    aiAnswer.hold = true;
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We're writing your listing…");
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    expect(await screen.findByText("Still writing your listing. Check it when it's done, then post.")).toBeInTheDocument();
    expect(screen.queryByTestId("sell-form-problem")).toBeNull();
    expect(calls).toEqual([]);
    aiAnswer.release!();
    await screen.findByText("We wrote it. Check the title and price, then tap Post it.");
    expect(calls).not.toContain("publish");
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await screen.findByTestId("landed");
    expect(calls).toContain("publish");
  });

  it("Post while the AI is writing still says what is really missing, and Don't post yet stops it", async () => {
    aiAnswer.hold = true;
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We're writing your listing…");
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    expect((await screen.findByTestId("sell-form-problem")).textContent).not.toMatch(/name of at least/);
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    fireEvent.click(await screen.findByRole("button", { name: "Don't post yet" }));
    aiAnswer.release!();
    await screen.findByText("We wrote your listing. Check it before you post.");
    expect(calls).not.toContain("publish");
  });

  // Audit posting 1030 #8: Edit opened the row and left the cursor elsewhere.
  // @mutate src/components/declutter/SellSummaryCard.tsx | [role=radio][aria-checked=true]")?.focus(); | [role=radio][aria-checked=true]");
  // @mutate src/components/declutter/SellSummaryCard.tsx | <p onClick={instead ? undefined : onToggle} | <p
  // Audit 11-10 F329: the open Title row read "Title" twice (the row header and a label over the box), and a long
  // pasted title was cut at 80 characters with no word.
  // @mutate src/components/declutter/SellSummaryCard.tsx | aria-labelledby="sell-row-title-title" maxLength={80} | aria-label="Title" maxLength={80}
  // @mutate src/components/declutter/SellSummaryCard.tsx | {form.title.length}/80{form.title.length >= 80 ? t("sell.limit") : ""} | {form.title.length}/80
  it("F329: the open Title row names the box once, and counts the characters, red at the 80 limit", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    // DEC-320: before any photo the listing card is folded; "Fill it in myself" opens it.
    fireEvent.click(screen.getByRole("button", { name: "Fill it in myself" }));
    fireEvent.click(screen.getByRole("button", { name: /^(Add|Edit) title$/ }));
    const box = screen.getByLabelText("Title");
    expect(box.id).toBe("sell-title");
    // Named BY the row's own heading (one name, in the member's language), not a second hard-coded label.
    expect(box.getAttribute("aria-labelledby")).toBe("sell-row-title-title");
    expect(screen.getAllByText("Title")).toHaveLength(1);
    expect(document.querySelector("[data-title-count]")?.textContent).toBe("0/80");
    fireEvent.change(box, { target: { value: "Oak rocking chair" } });
    const count = document.querySelector("[data-title-count]")!;
    expect(count.textContent).toBe("17/80");
    expect(count.className).not.toContain("text-destructive");
    fireEvent.change(box, { target: { value: "x".repeat(80) } });
    expect(count.textContent).toBe("80/80 · That's the limit.");
    expect(count.className).toContain("text-destructive");
  });

  // Design audit r2 #14: the open row's Done sits on the label row, centred, its 44px tap area pulled into the row.
  // @mutate src/components/declutter/SellSummaryCard.tsx | <div className={`flex gap-3 ${open ? "items-center" : "items-start"}`} data-sell-row-head=""> | <div className="flex items-start gap-3" data-sell-row-head="">
  // @mutate src/components/declutter/SellSummaryCard.tsx | ${open ? " -my-3" : ""}`}> | `}>
  it("r2 #14: an open row's Done is on the label row, centred, and adds no height of its own", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    // DEC-320: before any photo the listing card is folded; "Fill it in myself" opens it.
    fireEvent.click(screen.getByRole("button", { name: "Fill it in myself" }));
    const rows = document.querySelectorAll("[data-sell-row-head]");
    expect(rows.length).toBeGreaterThan(3);
    fireEvent.click(screen.getByRole("button", { name: /^(Add|Edit) title$/ }));
    const done = screen.getByRole("button", { name: "Done title" });
    const head = done.closest("[data-sell-row-head]")!;
    expect(head.querySelector("#sell-row-title-title")).not.toBeNull();
    expect(head.className).toContain("items-center");
    expect(done.className).toContain("-my-3");
    // A closed row keeps the two-line top alignment (label over value).
    const closed = screen.getByRole("button", { name: /^(Add|Edit) price$/ });
    expect(closed.closest("[data-sell-row-head]")!.className).toContain("items-start");
    expect(closed.className).not.toContain("-my-3");
  });

  it("opening a row puts the cursor in it, and tapping the value opens it too", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Title"));
    fireEvent.click(screen.getByRole("button", { name: "Done title" }));
    fireEvent.click(document.querySelector('[data-summary-row="description"] [data-summary-value]')!);
    expect(document.activeElement).toBe(document.getElementById("sell-desc"));
  });

  // Audit posting 1030 #9: the AI changed the cover silently and the seller couldn't change it back.
  // @mutate src/components/declutter/useSellFlowState.ts |     setCoverUndo(was[0] ?? null); |     void was;
  // @mutate src/components/declutter/useSellFlowState.ts |     if (coverChosen.current) return; |     void coverChosen;
  // @mutate src/components/declutter/DeclutterSellPhotos.tsx | onClick={() => onMakeCover(i)} | onClick={() => {}}
  it("the seller can make any photo the cover, and undo the AI's pick; after that the AI leaves it alone", async () => {
    aiAnswer.extra = { coverPhoto: 1 };
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg", "b.jpg", "c.jpg");
    await screen.findByText("We picked the best photo for the cover.");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.queryByText("We picked the best photo for the cover.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Make photo 3 the cover" }));
    fireEvent.click(screen.getByRole("button", { name: "Write it again" }));
    await waitFor(() => expect(aiCalls).toHaveLength(2));
    await screen.findByText("We wrote your listing. Check it before you post.");
    expect(screen.queryByText("We picked the best photo for the cover.")).toBeNull();
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await screen.findByTestId("landed");
    expect(calls.filter((c) => c.startsWith("addPhoto")).map((c) => c.split(":")[2])).toEqual(["c.jpg", "a.jpg", "b.jpg"]);
  });

  // POST-S9 (audit posting 1030 #9): photos could not be reordered. A held photo drags onto another's place; the new
  // order is the order they go up in at Post, and the AI's cover pick leaves it alone.
  // @mutate src/components/declutter/SellOneScreen.tsx |             onReorderHeld={s.reorderHeld}\n |
  // @mutate src/components/declutter/useSellFlowState.ts |     setHeld((h) => moveTo(h, from, to)); |     void from; void to;
  // @mutate src/components/declutter/DeclutterSellPhotos.tsx |             {...reorder.handlers(i)}> |             >
  // @mutate src/components/declutter/useSellFlowState.ts |     coverChosen.current = true;\n    setCoverUndo(null);\n    setHeld((h) => moveTo(h, from, to)); |     setHeld((h) => moveTo(h, from, to));
  it("POST-S9: dragging photo 3 onto photo 1 makes it the cover, the AI leaves the order alone, and Post uploads in it", async () => {
    aiAnswer.extra = { coverPhoto: 1 };
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg", "b.jpg", "c.jpg");
    // The AI moved b.jpg to the front: b, a, c.
    await screen.findByText("We picked the best photo for the cover.");
    const tiles = () => [...document.querySelectorAll<HTMLElement>("[data-held-index]")];
    const restore = document.elementFromPoint;
    document.elementFromPoint = () => tiles()[0];
    try {
      fireEvent.pointerDown(tiles()[2], { button: 0, pointerType: "mouse", clientX: 200, clientY: 10, pointerId: 1 });
      fireEvent.pointerMove(tiles()[2], { pointerType: "mouse", clientX: 20, clientY: 10, pointerId: 1 });
      expect(tiles()[0].hasAttribute("data-photo-drop")).toBe(true);
      fireEvent.pointerUp(tiles()[2], { pointerType: "mouse", clientX: 20, clientY: 10, pointerId: 1 });
    } finally {
      document.elementFromPoint = restore;
    }
    expect(tiles()[0].querySelector("[data-cover-chip]")).not.toBeNull();
    // The seller's order stands: the AI's note goes, and writing again does not move the cover back.
    expect(screen.queryByText("We picked the best photo for the cover.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Write it again" }));
    await waitFor(() => expect(aiCalls).toHaveLength(2));
    await screen.findByText("We wrote your listing. Check it before you post.");
    expect(screen.queryByText("We picked the best photo for the cover.")).toBeNull();
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await screen.findByTestId("landed");
    expect(calls.filter((c) => c.startsWith("addPhoto")).map((c) => c.split(":")[2])).toEqual(["c.jpg", "b.jpg", "a.jpg"]);
  });

  // Audit posting 1030 #12, #13: a giveaway talked about selling and offered a price.
  // @mutate src/components/declutter/SellOneScreen.tsx | title={tr(form.free ? "sf.giveItAway" : "sf.sellAnItem")} | title={tr("sf.sellAnItem")}
  // @mutate src/components/declutter/SellOneScreen.tsx | : "sf.sellAnItem")} onBack={goBack} narrow> | : "sf.sellAnItem")} onBack={goBack} phoneHidesTitle narrow>
  // @mutate src/components/declutter/SellSummaryCard.tsx | : field === "description" ? "text-foreground" : "font-semibold text-foreground"} | : "font-semibold text-foreground"}
  // @mutate src/components/declutter/SellSummaryCard.tsx | instead={form.free ? { label: t("sell.chargeForIt"), onClick: () => { set("free", false); setOpen(() => "price"); } } : undefined} | instead={undefined}
  // @mutate src/components/declutter/SellOneScreen.tsx | {!itemId && !form.free && ai.state.status !== "done" && !s.keptWork.restored && <SellItForMeEntry />} | {<SellItForMeEntry />}
  // Design audit r2 #12: a phone showed only back + help over "Show it off"; the app bar names the page.
  // Train 11-18: on the one screen area 06b L12 hid the title; deep audit 11-22 #12 (owner rule: the back arrow sits
  // beside the title, never alone) paints it again at every width, as a giveaway always did (F341).
  // @mutate src/components/declutter/SellOneScreen.tsx | : "sf.sellAnItem")} onBack={goBack} narrow> | : "sf.sellAnItem")} onBack={goBack} phoneHidesTitle hidesTitle narrow>
  it("r2 #12: a saved draft keeps its \"Sell an item\" title on a phone (a new listing too: 11-22 #12)", async () => {
    const first = open();
    const title = await screen.findByRole("heading", { name: "Sell an item", level: 1 });
    expect(title.hasAttribute("data-hides-title")).toBe(false);
    expect(title.hasAttribute("data-phone-hides-title")).toBe(false);
    first.unmount();
    open("/declutter/sell?item=d1");
    const stepTitle = await screen.findByRole("heading", { name: "Sell an item", level: 1 });
    expect(stepTitle.hasAttribute("data-phone-hides-title")).toBe(false);
  });

  it("Free: the words are a giveaway's, no price is suggested, and Edit price is Charge for it", async () => {
    open("/declutter/sell?free=1");
    const title = await screen.findByRole("heading", { name: "Give it away" });
    // Audit 11-10 F341: on a phone the giveaway still says what it is.
    expect(title.hasAttribute("data-phone-hides-title")).toBe(false);
    expect(title.hasAttribute("data-hides-title")).toBe(false);
    expect(screen.queryByText("Photos that sell")).toBeNull();
    expect(screen.queryByText(/Sell it for me/)).toBeNull();
    expect(screen.getByText("Good photos")).toBeInTheDocument();
    // Polish audit 11-27 #62: the tips are one grey 13px paragraph, not a bordered card with a 15px heading.
    // @mutate src/components/declutter/DeclutterSellPhotos.tsx |         <p className="text-ds-13 text-muted-foreground" data-photo-tips=""> |         <p className="rounded-[20px] border border-border bg-card p-4 text-ds-14 text-muted-foreground" data-photo-tips="">
    const tips = document.querySelector("[data-photo-tips]") as HTMLElement;
    expect(tips.tagName).toBe("P");
    expect(tips.className).toMatch(/\btext-ds-13\b/);
    expect(tips.className).not.toMatch(/\bborder\b|\bbg-card\b/);
    expect(tips.textContent).toMatch(/^Good photos: Daylight/);
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    expect(document.querySelector("[data-ai-price]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit price" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Charge for it" }));
    expect(document.activeElement).toBe(document.querySelector('[data-summary-row="price"] input'));
  });

  // Area 06b L12 (design audit 11-18) hid "Sell an item" so the step's "Show it off" was the one painted heading, which
  // left the back arrow alone on its own row. Deep audit 11-22 #12: "<- Sell an item" beside the arrow at every width,
  // like "<- Give it away", with the step head under it.
  // @mutate src/components/declutter/SellOneScreen.tsx | : "sf.sellAnItem")} onBack={goBack} narrow> | : "sf.sellAnItem")} onBack={goBack} hidesTitle={!form.free} narrow>
  it("11-22 #12: Sell an item is painted beside the back arrow at every width, Show it off under it", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    const h1 = screen.getByRole("heading", { level: 1, name: "Sell an item" });
    expect(h1.hasAttribute("data-hides-title")).toBe(false);
    expect(h1.hasAttribute("data-phone-hides-title")).toBe(false);
  });

  // Audit posting 1030 #19: Post reported one problem per tap.
  // @mutate src/components/declutter/SellOneScreen.tsx |     const here = tried ? problems.find((p) => p.at === at) : null; |     const here = tried && bad?.at === at ? bad : null;
  it("Post marks every problem at once and scrolls to the first", async () => {
    aiAnswer.extra = {};
    open();
    await screen.findByRole("heading", { name: "Photos" });
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    const shown = (await screen.findAllByTestId("sell-form-problem")).map((p) => p.getAttribute("data-problem-at"));
    expect(shown).toEqual(expect.arrayContaining(["photos", "title", "price", "tax"]));
  });

  // Audit posting 1030 #18: no preview before posting.
  // @mutate src/components/declutter/BuyerPreviewCard.tsx | {buyerPriceLabel(cents, t("sf.buyersSeeFree"))} | {cents === 0 ? "Free" : `$${cents / 100}`}
  // @mutate src/components/declutter/SellOneScreen.tsx |         <BuyerPreview s={s} />\n |         {null}\n
  it("a preview as a buyer sits above Post, once there is a photo and a title", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    expect(document.querySelector("[data-sell-preview]")).toBeNull();
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    const preview = document.querySelector("[data-sell-preview]")!;
    expect(preview.textContent).toContain(DRAFT.title);
    // Audit 12-1 #35: the buyer's one price, fee included ($45 item), never the seller's "$45".
    expect(preview.textContent).toContain(buyerPriceLabel(4500));
    expect(preview.textContent).not.toMatch(/\$45(?![.\d])/);
    // F328 (owner 11-11): the sell form shows "You get $Y" only, so the preview carries no buyers-pay
    // ("incl. fee") figure (it replaced audit 1110 F333's line). The form's "You get" line waits for the setup-fee
    // answer, so it is proven in src/test/sellYouGetIsThePayout.test.tsx, not here.
    expect(preview.textContent).not.toMatch(/incl\. fee/);
  });

  // Audit posting 1030 #4: a photo that looked fine was lost at Post, with the AI panel taking the blame.
  // @mutate src/components/declutter/useSellFlowState.ts |           const cleaned = await cleanListingPhoto(f); |           const cleaned = f;
  it("a photo this device can't prepare is said when it is added, by name, and isn't counted", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg", "bad.heic");
    await screen.findByText("We wrote your listing. Check it before you post.");
    expect(document.querySelector("[data-photo-count]")?.textContent).toContain("1 of 12");
    expect(document.querySelector("[data-photo-refused]")?.textContent).toMatch(/bad\.heic/);
    expect(aiCalls).toEqual([["a.jpg"]]);
  });

  // Audit posting 1030 #5: a slow Post said only "Posting…".
  // @mutate src/components/declutter/useSellFlowState.ts |       setPostStep({ key: early ? "sf.ps.adding" : "sf.ps.uploading", n: i + 1, total: list.length }); |       void early;
  it("a slow Post says which photo it is on", async () => {
    let release = () => {};
    upload.gate = new Promise<void>((r) => { release = r; });
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg", "b.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    // Already up since they were added (LEAD-POST-SLOW (a)): Post only attaches them.
    expect(await screen.findByRole("button", { name: "Adding photo 1 of 2" })).toBeDisabled();
    // Owner 2026-11-01: a clear in-progress view while it goes up, with the listing's step.
    // @mutate src/components/declutter/SellOneScreen.tsx |         {s.publishing && <SellProgress | {false && <SellProgress
    const progress = document.querySelector("[data-sell-progress]") as HTMLElement;
    expect(progress.querySelector("[data-progress-row]")?.getAttribute("data-progress-row")).toBe("photos");
    expect(progress).toHaveTextContent("Adding photo 1 of 2. Keep this page open.");
    release();
    await screen.findByTestId("landed");
  });

  it("a slow Post that must still upload a photo says so (the server picked another id)", async () => {
    early.serverId = "11111111-2222-4333-8444-555555555555";
    let release = () => {};
    upload.gate = new Promise<void>((r) => { release = r; });
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg", "b.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    expect(await screen.findByRole("button", { name: "Uploading photo 1 of 2" })).toBeDisabled();
    release();
    await screen.findByTestId("landed");
  });

  it("price drops off in settings: the lowest price is saved as the price and the step as 0, so it never drops", async () => {
    savedRow.value = { keepUp: true, drops: false, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["porch"], acceptsOffers: true };
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    fireEvent.click(screen.getByRole("button", { name: "Edit price" }));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "40" } });
    await waitFor(() => expect(settingsValue("drops")).toBe("Off"));
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    // @mutate src/components/declutter/sellForm.ts |   if (!f.drops \|\| priceTooLowForDrops(f.price)) return { floorCents: price, dropPct: 0 }; |   if (priceTooLowForDrops(f.price)) return { floorCents: price, dropPct: 0 };
    await waitFor(() => expect(drops).toEqual([[NEW_ID, 0]]));
    expect(drafts).toEqual([expect.objectContaining({ priceCents: 4000, floorPriceCents: 4000 })]);
  });

  it("Post will not go until what is missing is there, and says what only once it is tapped", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    // Audit #45: nothing is printed under the live Post until it is tapped.
    // @mutate src/components/declutter/SellOneScreen.tsx |     const here = tried ? problems.find((p) => p.at === at) : null; |     const here = problems.find((p) => p.at === at);
    expect(screen.queryByTestId("sell-form-problem")).toBeNull();
    // @mutate src/components/declutter/SellOneScreen.tsx |     if (bad) { |     if (false) {
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    expect(screen.getAllByTestId("sell-form-problem")[0]).toHaveTextContent("Add at least 1 photo.");
    expect(calls).toEqual([]);
  });

  // Audit DC-2: each blocker is said IN its own row; by the button only a short pointer.
  // @mutate src/components/declutter/SellSummaryCard.tsx |       {open && !instead && children}\n      {problem} |       {open && !instead && children}
  // @mutate src/components/declutter/SellOneScreen.tsx | price: problemAt("price"), | price: null,
  it("what blocks Post is said in the row that needs it, not only by the button (DC-2)", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Edit price" }));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    expect(screen.getByRole("alert").closest('[data-summary-row="price"]')).not.toBeNull();
    expect(screen.getAllByTestId("sell-form-problem")).toHaveLength(1);
    expect(screen.getByTestId("sell-form-pointer")).toHaveTextContent("Fix what's marked above, then post.");
    expect(calls).toEqual([]);
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "ab" } });
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    expect(screen.getByRole("alert").closest('[data-summary-row="title"]')).not.toBeNull();
    expect(calls).toEqual([]);
  });

  it("no saved address: Post says so in the screen's own Pickup box (ease batch 11-20; was the settings row)", async () => {
    savedRow.places = [];
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    fireEvent.click(document.getElementById("sell-tax")!);
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    expect(screen.getByRole("alert").closest('[data-sell-row="pickup"]')).not.toBeNull();
    expect(calls).toEqual([]);
  });

  it("the photo tool failed: Size shows our guess and never holds up Post; the seller's pick is what posts (DEC-313)", async () => {
    aiAnswer.fails = true;
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await waitFor(() => expect(aiCalls).toHaveLength(1));
    await waitFor(() => expect(document.querySelector('[data-summary-row="size"]')).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Add title" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Blue couch" } });
    fireEvent.click(screen.getByRole("button", { name: "Add price" }));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "40" } });
    fireEvent.click(document.getElementById("sell-tax")!);
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    // Post waits for the category and condition (FTU-0839), never for the size.
    await screen.findAllByTestId("sell-form-problem");
    expect(screen.queryByText("Pick a size, so buyers know what it takes to move it.")).toBeNull();
    expect(screen.getAllByTestId("sell-form-problem").map((m) => m.getAttribute("data-problem-at"))).not.toContain("size");
    expect(calls).toEqual([]);
    const row = document.querySelector('[data-summary-row="size"]') as HTMLElement;
    expect(rowValue("size")).toBe("Small (fits in a car), our guess");
    if (!within(row).queryAllByRole("radio").length) {
      fireEvent.click(screen.getByRole("button", { name: /More options/ })); // FTU-1696
      fireEvent.click(screen.getByRole("button", { name: "Edit size" }));
    }
    fireEvent.click(within(row).getByRole("radio", { name: /Large/ }));
    expect(rowValue("size")).toBe("Large (needs a truck)");
    // FTU-0839 (Q3-07): with no AI answer the condition is asked too (the category "Other" is kept by picking it).
    fireEvent.click(screen.getByRole("button", { name: "Add condition" }));
    fireEvent.click(within(document.querySelector('[data-summary-row="condition"]') as HTMLElement).getByRole("radio", { name: /Used, some wear/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add category" }));
    fireEvent.change(screen.getByLabelText("Search categories"), { target: { value: "other" } });
    fireEvent.click(document.querySelector('[data-summary-row="category"] [data-category-leaf="other"]') as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await waitFor(() => expect(calls).toContain("publish"));
    expect(drafts[0]).toEqual(expect.objectContaining({ deliverySize: "large" }));
    // A new listing uses the saved pickup times: Post never writes over them.
    expect(calls).not.toContain("windows");
  });

  // A give-away is not held up by its size either (DEC-313, Q4-56; was a Size nudge naming the person picking it up,
  // audit 1110 F340). The class: no size nudge, in either wording.
  // @mutate src/components/declutter/SellOneScreen.tsx |   // DEC-313: the size is not one of the owner's six, so it never blocks Post. Until it is answered it follows the |   if (!s.sizeKnown) out.push({ message: tr(s.form.free ? "sf.sizeProblemFree" : "sf.sizeProblem"), at: "size" }); //
  it("the photo tool failed on a give-away: no Size nudge holds it up (DEC-313)", async () => {
    aiAnswer.fails = true;
    open("/declutter/sell?free=1");
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await waitFor(() => expect(aiCalls).toHaveLength(1));
    await waitFor(() => expect(document.querySelector('[data-summary-row="size"]')).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Add title" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Blue couch" } });
    fireEvent.click(document.getElementById("sell-tax")!);
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await screen.findAllByTestId("sell-form-problem");
    expect(screen.queryByText(/^Pick a size/)).toBeNull();
    expect(screen.getAllByTestId("sell-form-problem").map((m) => m.getAttribute("data-problem-at"))).not.toContain("size");
    expect(calls).toEqual([]);
  });

  // Audit DC-1: the one-screen form still said "these go up when you save on step 4" and "change anything on the
  // next steps" (there are no steps). The class: nothing on the one screen talks about steps.
  // @mutate src/components/declutter/SellOneScreen.tsx | <SellAiDraftPanel state={ai.state} onRun={() => void ai.run()} oneScreen free={form.free} onSkip={ai.skip} /> | <SellAiDraftPanel state={ai.state} onRun={() => void ai.run()} free={form.free} onSkip={ai.skip} />
  // @mutate src/lib/i18n/enSellForm.ts | "sf.photoCount": "{n} of {max} photos", | "sf.photoCount": "{n} of {max} photos · these go up when you save on step 4",
  // Area 06 L13 (11-18): "2 of 12 photos. Hold and drag to reorder."
  // @mutate src/lib/i18n/enSellForm.ts | "sf.dragReorder": ". Hold and drag to reorder.", | "sf.dragReorder": ". Hold and drag to reorder on step 2.",
  it("the one screen never talks about steps (DC-1)", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg", "b.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    // FTU-1250 (fix queue 12-03): the title and the summary line say it; no third "check it" line on the one screen.
    expect(screen.queryByText("Check it below and change anything.")).toBeNull();
    // Design audit r2 #15: the count line is "2 of 12 photos" (plus the drag hint, area 06 L13), nothing about when they go up.
    expect(document.querySelector("[data-photo-count]")?.textContent).toMatch(/^2 of 12 photos(\. Hold and drag to reorder\.)?$/);
    const words = document.body.textContent ?? "";
    expect(words.length).toBeGreaterThan(200);
    expect(words).not.toMatch(/\bsteps?\b|step \d|next steps/i);
  });

  it("a held photo can be taken out before Post, and never goes up", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg", "b.jpg");
    // FTU-1238: each photo shows as it is ready, so both are in before one is taken out.
    await screen.findByText(/^2 of 12/);
    fireEvent.click(await screen.findByRole("button", { name: "Remove photo 1" }));
    expect(document.querySelectorAll("[data-held-photo]")).toHaveLength(1);
    expect(screen.getByText(/^1 of 12/)).toBeInTheDocument();
  });

  // Owner 2026-10-28: "claude did not help with the listing so idk how to get it to do the listing for me".
  // @mutate src/components/declutter/useSellFlowState.ts | autoStart: !urlItemId && held.length > 0 | autoStart: false
  // @mutate src/components/declutter/useSellFlowState.ts | : held.length > 0 ? withCoverFile(held, (f) => requestAiDraftFromPhotos(f, hintAt)) : null), | : null),
  // @mutate src/components/declutter/SellAiDraft.tsx |         setForm(() => merged.form); |         void merged;
  // @mutate src/components/declutter/SellAiDraft.tsx |     price: typeof d.priceDollars === "number" && d.priceDollars >= 1 ? String(d.priceDollars) : current.price, |     price: current.price,
  // @mutate src/components/declutter/SellAiDraft.tsx |           <AiPriceLine draft={d} /> |
  it("a NEW listing: Claude writes it by itself once the first photos are added, fills the rows, and can write it again", async () => {
    aiAnswer.hold = true;
    open();
    await screen.findByRole("heading", { name: "Photos" });
    // Before any photo there is nothing for Claude to read.
    expect(document.querySelector("[data-ai-draft]")).toBeNull();
    addPhotos("a.jpg", "b.jpg");
    // It runs by itself, with the photos still on the device, and says so.
    expect(await screen.findByText("We're writing your listing…")).toBeInTheDocument();
    expect(aiCalls).toEqual([["a.jpg", "b.jpg"]]);
    expect(calls).toEqual([]); // nothing created or uploaded for it
    aiAnswer.release!();
    expect(await screen.findByText("We wrote your listing. Check it before you post.")).toBeInTheDocument();
    // Audit posting 1030 #17: said once, in the rows below, not twice.
    // @mutate src/components/declutter/SellAiDraft.tsx |         {!oneScreen && <div className="space-y-1"> |         {<div className="space-y-1">
    expect(document.querySelector("[data-ai-title]")).toBeNull();
    expect(document.querySelectorAll("[data-ai-price]")).toHaveLength(1);
    expect(document.querySelector("[data-ai-price]")).toHaveTextContent(`Suggested price: $45 · ${DRAFT.priceReason}`);
    // Audit posting 1030 #10: a photo added afterwards is read too, by itself, from every photo now held.
    // @mutate src/components/declutter/SellAiDraft.tsx |     if (photosAdded > readPhotos.current && readPhotos.current < AI_DRAFT_PHOTOS) void run(false); |     void readPhotos;
    aiAnswer.hold = false;
    addPhotos("c.jpg");
    await screen.findByText(/^3 of 12/);
    await waitFor(() => expect(aiCalls).toEqual([["a.jpg", "b.jpg"], ["a.jpg", "b.jpg", "c.jpg"]]));
    await screen.findByText("We wrote your listing. Check it before you post.");
    // Past what the AI reads (4 photos), it isn't asked again.
    addPhotos("d.jpg");
    await waitFor(() => expect(aiCalls).toHaveLength(3));
    await screen.findByText("We wrote your listing. Check it before you post.");
    addPhotos("e.jpg");
    await screen.findByText(/^5 of 12/);
    expect(aiCalls).toHaveLength(3);
    // What Claude wrote shows as the summary rows, each the seller's to edit in place.
    expect(rowValue("title")).toBe(DRAFT.title);
    expect(rowValue("description")).toBe(DRAFT.description);
    // VD-1 (owner 12-11): the photo tool's category is a guess until the seller picks or confirms one.
    expect(rowValue("category")).toBe("Furniture, our guess");
    expect(rowValue("condition")).toBe("Lightly used");
    expect(rowValue("price")).toBe("$45");
    fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
    expect(screen.getByLabelText("Title")).toHaveValue(DRAFT.title);
    // Claude's price fills the price box; the seller can change it.
    fireEvent.click(screen.getByRole("button", { name: "Edit price" }));
    expect(screen.getByLabelText("Price")).toHaveValue("45");
  });

  // Photo coach (owner 2026-10-29): Claude's best cover goes first, and its one photo tip shows under the photos.
  // @mutate src/components/declutter/SellAiDraft.tsx |   if (!cover \|\| held[0] === cover \|\| !held.includes(cover)) return held; |   return held;
  // @mutate src/components/declutter/SellAiDraft.tsx |     return typeof d.coverPhoto === "number" ? { ...d, coverFile: files[d.coverPhoto] } : d; |     return d;
  // @mutate src/components/declutter/SellAiDraft.tsx |       onDraft?.(d); |       void onDraft;
  // @mutate src/components/declutter/SellAiDraft.tsx |         {d.photoTip && ( |         {false && (
  it("Claude's cover pick moves that photo first, and its tip shows", async () => {
    aiAnswer.extra = { coverPhoto: 1, photoTip: "A photo of the label" };
    // Previews named after their file, so the order is readable.
    URL.createObjectURL = vi.fn((f: Blob) => `blob:${(f as File).name}`);
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg", "b.jpg", "c.jpg");
    expect(await screen.findByText("We wrote your listing. Check it before you post.")).toBeInTheDocument();
    expect(document.querySelector("[data-ai-photo-tip]")).toHaveTextContent("One more photo would help: A photo of the label");
    // b.jpg is the cover now, marked as such.
    const held = () => [...document.querySelectorAll("[data-held-photo] img")].map((i) => i.getAttribute("src"));
    await waitFor(() => expect(held()).toEqual(["blob:b.jpg", "blob:a.jpg", "blob:c.jpg"]));
    expect(document.querySelectorAll("[data-held-photo]")[0].querySelector("[data-cover-chip]")).not.toBeNull();
  });

  it("what the seller typed while Claude was writing is kept", async () => {
    aiAnswer.hold = true;
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We're writing your listing…");
    expect(rowValue("title")).toBe("We're filling this in…");
    fireEvent.click(screen.getByRole("button", { name: "Add title" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Grandma's dresser" } });
    aiAnswer.release!();
    await waitFor(() => expect(rowValue("description")).toBe(DRAFT.description));
    expect(screen.getByLabelText("Title")).toHaveValue("Grandma's dresser");
  });

  // Owner 2026-10-28: "pick up at my door. remove that. they need the option to click which they will do, porch pick up,
  // they deliver, safe meeting spot. whatever other options we have".
  // @mutate src/components/declutter/useSellFlowState.ts | Promise.allSettled([setHandovers(id, savedWays), | Promise.allSettled([null,
  // @mutate src/components/declutter/SellOneScreen.tsx |   if (member && s.savedWays.length === 0 && !out.some((p) => p.at === waysAt)) out.push( |   if (false) out.push(
  // DC-4 (owner 2026-10-29): buyers can always choose Helpr delivery, so it is said plainly, never offered as a tick.
  // @mutate src/components/declutter/SellHandoverChoices.tsx | (Object.keys(HANDOVER_CHOICE) as SellerHandover[]).filter((w) => w !== "delivery"); | (Object.keys(HANDOVER_CHOICE) as SellerHandover[]);
  // @mutate src/components/declutter/SellHandoverChoices.tsx |       {!free && <p className="text-ds-13 text-muted-foreground" data-helpr-delivery-always="">{t("lp.helprAlways")}</p>} |
  it("the ways come from the seller's settings, and the choices never offer door pickup or a Helpr delivery tick", async () => {
    vi.mocked(api.setHandovers).mockClear();
    savedRow.value = { keepUp: true, drops: true, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["delivery"], acceptsOffers: true };
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    fillWaysAndTax();
    // None usable: it will not post, and says where to fix it.
    await waitFor(() => expect(document.querySelector("[data-selling-settings]")).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    expect(screen.getByTestId("sell-form-problem")).toHaveTextContent("Choose a way buyers can get it in Settings.");
    expect(calls).toEqual([]);
    cleanup();
    savedRow.value = { keepUp: true, drops: true, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["meetup"], acceptsOffers: true };
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    fillWaysAndTax();
    await waitFor(() => expect(settingsValue("pickup")).toContain("Safe meeting spot"));
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await waitFor(() => expect(api.setHandovers).toHaveBeenCalledWith(NEW_ID, ["meetup"]));
    cleanup();
    render(<QueryClientProvider client={new QueryClient()}><SellHandoverChoices ways={["porch"]} setWays={() => {}} free={false} sellerDeliveryOpen /></QueryClientProvider>);
    expect([...document.querySelectorAll("[data-handover-tile]")].map((t) => t.getAttribute("data-handover-tile"))).toEqual(["porch", "seller_delivery", "meetup"]);
    expect(screen.queryByRole("checkbox", { name: "Helpr delivery" })).toBeNull();
    expect(document.querySelector("[data-helpr-delivery-always]")?.textContent).toBe(
      "Buyers can also choose Helpr delivery: a local Helpr picks it up from you and brings it to them, and the buyer pays for it.");
    expect(screen.queryByText(/Pickup at your door/)).toBeNull();
  });
  // LEAD-POST-SLOW (owner 2026-10-31: "Post it does nothing, or posts only after a very long delay"; "nothing slow
  // for users, under 2 s"). Prod, measured from the request log of the owner's own Post (c87b7de4): 5.8 s from the
  // draft to live, 3.9 s of it the photo check that publish waited for. Post now publishes at once and asks for the
  // check right after (20261031152545: a flag takes the listing down and tells the seller).
  // @mutate src/components/declutter/useSellFlowState.ts |       const status = await publishItem(id); |       await requestAiCheckWithRetry(id);\n      const status = await publishItem(id);
  it("LEAD-POST-SLOW: Post lands on Selling while the photo check is still out, and the check is asked after publish", async () => {
    let releaseCheck = () => {};
    post.checkGate = new Promise<void>((r) => { releaseCheck = r; });
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    fillWaysAndTax();
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await screen.findByTestId("landed");
    // The check is asked only once the listing is up.
    expect(calls.slice(-3)).toEqual(["attest", "publish", "check"]);
    releaseCheck();
  });

  // The owner's second Post on 10-31 never reached the server (no declutter_create_item in the request log between
  // 14:40:30 and 14:41:47Z): a tap that stops on the device must say why right by the button, in the row's own words.
  // @mutate src/lib/i18n/enSellForm.ts | "Not posted yet: {problem} Fix | "Fix
  it("LEAD-POST-SLOW: a Post that stops on the device names what stops it, right by the button", async () => {
    open();
    await screen.findByRole("heading", { name: "Photos" });
    addPhotos("a.jpg");
    await screen.findByText("We wrote your listing. Check it before you post.");
    // Everything but the tax tick.
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    expect(screen.getByTestId("sell-form-pointer")).toHaveTextContent("Not posted yet: Tick the box about this item before you list it.");
    expect(calls).toEqual([]);
  });
});
