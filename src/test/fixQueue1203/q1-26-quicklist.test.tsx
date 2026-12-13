/**
 * Fix queue 12-03, packet Q1-26, DEC-413 (the quick-list half): a listing made from "I have this" (List it now) said
 * nothing about the Wanted post, and Post sent the poster an offer by itself at the lower of their Wanted price and
 * the listing's price, under the seller's own lowest price too. Now the sell page says which post it answers (title
 * filled from the post), and after Post a live listing opens a confirm with the offer's price: nothing is sent until
 * Send, a price under the lowest price is warned, and "Don't send" sends nothing.
 *
 * The harness is sellOneQuickList.test.tsx's (real DeclutterSellPage, SellOneScreen, useSellFlowState, the AI draft
 * and the first-sale save); only the data layer is stubbed, and replyToWanted records what would be sent.
 *
 * @mutate src/components/declutter/useSellFlowState.ts |         if (out.kind === "ask" \|\| out.kind === "askLater") { |         if (out.kind === "ask" \|\| out.kind === "askLater") { void replyToWanted(answer.wantedId, id, out.cents);
 * @mutate src/components/declutter/SellOneScreen.tsx |         {s.answer && <WantedAnswerCard answer={s.answer} />} |
 * @mutate src/components/declutter/useSellFlowState.ts |   const [form, setForm] = useState<FormState>(() => (!urlItemId && startsFree(params) ? { ...EMPTY, free: true } : answerBlank)); |   const [form, setForm] = useState<FormState>(() => (!urlItemId && startsFree(params) ? { ...EMPTY, free: true } : EMPTY));
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// TICK-1: a seller who never confirmed the statements, so the box is asked (once: src/test/fixQueue1203/tick-1.test.tsx).
vi.mock("@/lib/declutter/sellerAttested", () => ({ sellerAttestedKey: (u?: string) => ["declutter", "seller-attested", u], fetchSellerAttested: async () => false }));
// FTU-1232: the sell screen records its steps; never sent from a unit test.
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const NEW_ID = "0f0e0d0c-0b0a-4908-8706-0504030201aa";
const PLACE = { id: "pl", position: 1, label: "Home", address: "100 Main Street, Baton Rouge, LA 70802", area: "Baton Rouge", lat: 30.45, lng: -91.15, weekdays: [6] };
const ROW = { keepUp: true, drops: true, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["porch"], acceptsOffers: true, acceptsTrades: false };
const WINDOW = { weekday: 6, starts_local: "09:00:00", ends_local: "12:00:00" };

const state = vi.hoisted(() => ({
  places: [] as unknown[],
  savedPlaces: [] as Record<string, unknown>[],
  row: null as unknown,
  rows: [] as unknown[],
  windows: [] as { weekday: number; starts_local: string; ends_local: string }[],
  savedWindows: [] as { weekday: number; starts: string; ends: string }[][],
  windowsFail: false,
  calls: [] as string[],
  photos: [] as { id: string; storage_path: string }[],
}));
const DRAFT = {
  title: "Mid-century walnut dresser", description: "Six drawers, solid walnut, light scratches on top.",
  category: "furniture", deliverySize: "large", conditionStars: 4, flagged: false,
  priceDollars: 45, priceReason: "Solid walnut with light wear, so it should sell fast.",
};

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
vi.mock("@/components/declutter/DeclutterPriceHint", () => ({ default: () => null }));
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => null }));
vi.mock("@/lib/declutter/porchDays", () => ({ fetchMyPorchDays: async () => null, saveMyPorchDays: async () => [], PORCH_DAYS_NOT_DEPLOYED: "not_deployed" }));
vi.mock("@/lib/declutter/bunchSaved", async (orig) => ({ ...(await orig<object>()), savedSellWork: async () => ({ bunch: false, one: false, moving: false }) }));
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

const sent = vi.hoisted(() => ({ replies: [] as [string, string, number][] }));
vi.mock("@/lib/declutter/wanted", async (orig) => ({
  ...(await orig<object>()),
  replyToWanted: async (w: string, i: string, c: number) => { sent.replies.push([w, i, c]); return "offer-1"; },
}));

import DeclutterSellPage from "@/pages/declutter/DeclutterSellPage";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";

function Landed() {
  const loc = useLocation();
  return <p data-testid="landed" data-search={loc.search}>Selling tab</p>;
}

function open(entry: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(featureSwitchBatchKey("u1"), { declutter: true });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/declutter/sell" element={<DeclutterSellPage />} />
          <Route path="/declutter" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const jpg = (name: string) => new File(["x"], name, { type: "image/jpeg" });

const W = "b0000000-0000-4000-8000-000000000001";
const ENTRY = `/declutter/sell?answer=${W}&max=6000&what=crib&who=${encodeURIComponent("Ann B.")}`;

beforeEach(() => {
  Object.assign(state, { places: [PLACE], savedPlaces: [], row: ROW, rows: [], windows: [WINDOW], savedWindows: [], windowsFail: false, calls: [], photos: [] });
  sent.replies = [];
  vi.spyOn(crypto, "randomUUID").mockReturnValue(NEW_ID as ReturnType<typeof crypto.randomUUID>);
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

/** A returning seller lists from the Wanted link: a photo (Claude writes it at $45), the tax box, Post it. */
async function postFromWanted() {
  open(ENTRY);
  await screen.findByRole("heading", { name: "Photos" });
  fireEvent.change(document.getElementById("sell-files")!, { target: { files: [jpg("a.jpg")] } });
  await screen.findByText("We wrote your listing. Check it before you post.");
  fireEvent.click(document.getElementById("sell-tax")!);
  fireEvent.click(screen.getByRole("button", { name: "Post it" }));
  await waitFor(() => expect(state.calls).toContain("publish"));
}

describe("DEC-413: a listing made from a Wanted post asks before it sends an offer", () => {
  it("DEC-413: the sell page says which post it answers, and starts the title from it", async () => {
    open(ENTRY);
    const card = await waitFor(() => { const el = document.querySelector("[data-sell-wanted-answer]"); expect(el).not.toBeNull(); return el!; });
    expect(card.textContent).toContain("Answering Ann B.'s Wanted: crib, up to $60");
    expect(card.textContent).toContain("After you post, we'll ask before sending them an offer.");
    fireEvent.click(await screen.findByRole("button", { name: "Fill it in myself" }));
    await waitFor(() => expect(document.querySelector('[data-summary-row="title"] [data-summary-value]')?.textContent).toBe("crib"));
  });

  it("DEC-413: Post sends nothing; the confirm shows the price, warns under the lowest price, and Send sends that price", async () => {
    await postFromWanted();
    const sheet = await waitFor(() => { const el = document.querySelector('[data-confirm-sheet="sell-wanted-answer"]'); expect(el).not.toBeNull(); return el as HTMLElement; });
    // Nothing went to the poster at Post.
    expect(sent.replies).toEqual([]);
    expect(screen.queryByTestId("landed")).toBeNull();
    expect(sheet.textContent).toContain("Send Ann B. an offer?");
    const price = document.getElementById("sell-wanted-answer-price") as HTMLInputElement;
    // The lower of their $60 and the listing's $45.
    expect(price.value).toBe("45");
    expect(sheet.textContent).toContain("Up to $45, the lower of their Wanted price and your price.");
    expect(document.querySelector("[data-wanted-answer-under-floor]")).toBeNull();
    // The listing's lowest price is half of $45 (saved 50%): $23. $20 is under it, and the confirm says so.
    fireEvent.change(price, { target: { value: "20" } });
    expect(document.querySelector("[data-wanted-answer-under-floor]")?.textContent).toBe("That's under your lowest price of $23. Only send it if you're OK selling for that.");
    // Over the limit can't be sent.
    fireEvent.change(price, { target: { value: "50" } });
    expect((screen.getByRole("button", { name: "Send offer" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(price, { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Send at $40" }));
    await waitFor(() => expect(sent.replies).toEqual([[W, NEW_ID, 4000]]));
    await waitFor(() => expect(screen.getByTestId("landed").getAttribute("data-search")).toBe("?view=wanted"));
  });

  it("DEC-413: Don't send leaves the listing up and sends nothing", async () => {
    await postFromWanted();
    await waitFor(() => expect(document.querySelector('[data-confirm-sheet="sell-wanted-answer"]')).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Don't send" }));
    await waitFor(() => expect(screen.getByTestId("landed").getAttribute("data-search")).toBe("?tab=selling"));
    expect(sent.replies).toEqual([]);
  });
});
