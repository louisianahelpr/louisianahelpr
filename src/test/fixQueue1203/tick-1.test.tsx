/**
 * TICK-1 (owner 2026-12-11: "Every listing should not need to tick a box that's too much"). The four sales-tax
 * statements and their one checkbox are asked on a seller's FIRST listing. Once the server holds a confirmation from
 * them, no sell, edit, bunch, drafts or approval form shows the box again: one quiet line sits by the button, and the
 * record is still sent for every item. While the answer loads nothing flashes and Post works; a tap that finds no
 * record shows the box instead of posting.
 *
 * @mutate src/components/declutter/useTaxTick.ts |   const askBox = !!userId && | const askBox = true \|\| !!userId &&
 * @mutate src/components/declutter/useTaxTick.ts | (before.data === false && before.isFetchedAfterMount) | before.data !== true
 * @mutate src/components/declutter/useTaxTick.ts |       setMustAsk(true);\n      return false; |       return false;
 * @mutate src/components/declutter/DeclutterBunchListStep.tsx |           {tax.askBox ? (<> |           {true ? (<>
 * @mutate src/components/declutter/useSellFlowState.ts |         attestItem(id), | null,
 * @mutate src/lib/declutter/sellerAttested.ts | .eq("seller_id", userId) |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";

const ITEM_ID = "0f0e0d0c-0b0a-4908-8706-0504030201aa";
const st = vi.hoisted(() => ({
  /** What the server says: confirmed before, never, still loading, or the read fails. */
  before: false as boolean | "loading" | "fails",
  calls: [] as string[],
  photos: [] as { id: string; item_id: string; storage_path: string }[],
  published: [] as string[][],
  db: { filters: [] as string[], rows: [] as unknown[], error: null as unknown },
}));

vi.mock("@/integrations/supabase/client", () => {
  const q = {
    select: (c: string) => { st.db.filters.push(`select ${c}`); return q; },
    eq: (c: string, v: string) => { st.db.filters.push(`${c}=${v}`); return q; },
    limit: async () => ({ data: st.db.error ? null : st.db.rows, error: st.db.error }),
  };
  return { supabase: { from: (t: string) => { st.db.filters.push(`from ${t}`); return q; } } };
});
vi.mock("@/lib/declutter/sellerAttested", async (orig) => ({
  ...(await orig<object>()),
  fetchSellerAttested: () => (st.before === "loading" ? new Promise(() => {}) : st.before === "fails" ? Promise.reject(new Error("network")) : Promise.resolve(st.before)),
}));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
vi.mock("@/lib/declutter/photos", async (orig) => ({ ...(await orig<object>()), cleanListingPhoto: async (f: File) => f }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/hooks/useUserLocation", () => ({ useUserLocation: () => ({ status: "idle" }), getCachedUserLocation: () => null, deriveFallbackLocation: async () => null }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/lib/addressLookup", () => ({ lookUpAddress: async () => ({ status: "exact", lat: 30.45123, lng: -91.15456 }) }));
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/components/declutter/DeclutterPriceHint", () => ({ default: () => null }));
vi.mock("@/components/declutter/SellPorchDays", () => ({ SellPorchDays: () => null }));
vi.mock("@/components/AppPage", () => ({ default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main> }));
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => null }));
vi.mock("@/lib/declutter/porchDays", () => ({ fetchMyPorchDays: async () => null, saveMyPorchDays: async () => [], PORCH_DAYS_NOT_DEPLOYED: "not_deployed" }));
vi.mock("@/lib/declutter/bunchSaved", async (orig) => ({ ...(await orig<object>()), savedSellWork: async () => ({ bunch: false, one: false, moving: false }) }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({
  ...(await orig<object>()),
  fetchMyPorchPlaces: async () => [{ id: "pl", position: 1, label: "Home", address: "100 Main Street, Baton Rouge, LA 70802", area: "Baton Rouge", lat: 30.45, lng: -91.15, weekdays: [6] }],
  fetchSellerPorchPlaces: async () => [],
}));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({
  ...(await orig<object>()),
  fetchSellerDefaults: async () => ({ keepUp: true, drops: false, dropPct: 5, floorPct: 50, freeAfterDays: null, handovers: ["porch"], acceptsOffers: true, acceptsTrades: false }),
  saveSellerDefaults: async () => true,
}));
vi.mock("@/lib/declutter/managerMode", () => ({
  fetchWaitingDrafts: async () => [{ item_id: "m1", title: "Oak rocking chair", price_cents: 4000, submitted_at: "2026-12-10T10:00:00Z" }],
  useMyManagerGrants: () => ({ data: [{ role: "seller", status: "active", manager_first_name: "Dana" }] }),
  approveManagerDraft: async (id: string, a: object) => { st.calls.push(`manager-approve ${id} ${Object.values(a).every((v) => v === true)}`); return null; },
  sendManagerDraftBack: async () => "sent_back",
}));
vi.mock("@/lib/declutter/listForSeller", async (orig) => ({
  ...(await orig<object>()),
  fetchListedForMe: async () => [{ item_id: "l1", job_id: "j1", title: "Oak dresser", price_cents: 4000, floor_price_cents: 4000, helpr_first_name: "Dana", sent_at: null, photo_count: 1 }],
  approveListedForMe: async (ids: string[]) => { st.calls.push(`approve ${ids.join()}`); return ids.map((item_id) => ({ item_id, status: "live" })); },
}));
vi.mock("@/lib/declutter/moves", async (orig) => ({
  ...(await orig<object>()),
  publishMany: async (ids: string[]) => { st.published.push(ids); return ids.map((id) => ({ id, status: "live" })); },
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  photoPublicUrl: (p: string) => `https://cdn/${p}`,
  photoCardUrl: (p: string) => `https://cdn/${p}`,
  fetchItem: async () => ({ status: "live" }),
  fetchMyItemPrivate: async () => null,
  fetchMyItems: async () => [{ id: "d1", title: "Saved mirror", status: "draft", current_price_cents: 3000 }],
  fetchMyPickupWindows: async () => [{ weekday: 6, starts_local: "09:00:00", ends_local: "12:00:00" }],
  fetchPhotos: async (ids: string[]) => (ids[0] === "d1" ? [{ id: "pd", item_id: "d1", storage_path: "d.jpg" }] : st.photos),
  fetchHasAgreedSales: async () => false,
  fetchItemDropState: async () => null,
  fetchItemHandovers: async () => ["porch"],
  fetchItemStatuses: async () => new Map(),
  createDraft: async (_f: unknown, withId?: string) => { st.calls.push("createDraft"); return withId ?? "0f0e0d0c-0b0a-4908-8706-0504030201aa"; },
  updateDraft: async () => "ok",
  stageListingPhoto: async (_u: string, id: string, f: File) => `u1/declutter/${id}/${f.name}`,
  attachStagedPhotos: async (_u: string, _id: string, list: unknown[]) => { st.photos.push({ id: "p1", item_id: "x", storage_path: "a.jpg" }); return list.map(() => "p1"); },
  dropStagedPhotos: async () => undefined,
  addPhotoSteadily: async (_u: string, _id: string, f: File) => { st.photos.push({ id: `p-${f.name}`, item_id: "x", storage_path: f.name }); return "p"; },
  removePhoto: async () => undefined,
  setDropPct: async (_id: string, pct: number) => pct,
  setKeepUp: async () => true,
  setAutoFreeDays: async () => null,
  setOfferRules: async () => undefined,
  setHandovers: async (_id: string, w: string[]) => w,
  setPickupWindows: async () => 1,
  requestAiDraftFromPhotos: async () => ({
    title: "Mid-century walnut dresser", description: "Six drawers, solid walnut.", category: "furniture", deliverySize: "large",
    conditionStars: 4, flagged: false, priceDollars: 45, priceReason: "Solid walnut with light wear.",
  }),
  requestAiCheckWithRetry: async () => ({ checked: true, flagged: false }),
  attestItem: async (id: string) => { st.calls.push(`attest ${id}`); },
  publishItem: async (id: string) => { st.calls.push(`publish ${id}`); return "live"; },
  editListing: async (id: string) => { st.calls.push(`edit ${id}`); return "live"; },
}));

import DeclutterSellPage from "@/pages/declutter/DeclutterSellPage";
import { BunchDraftsSection } from "@/components/declutter/BunchDraftsSection";
import { BunchListStep } from "@/components/declutter/DeclutterBunchListStep";
import { DeclutterEditListing } from "@/components/declutter/DeclutterEditListing";
import { ListedForYouCard } from "@/components/declutter/ListedForYouCard";
import ManagerWaitingForOk from "@/components/declutter/ManagerWaitingForOk";
import { useTaxTick } from "@/components/declutter/useTaxTick";
import { blankItem } from "@/lib/declutter/bunch";
import { sellerAttestedKey } from "@/lib/declutter/sellerAttested";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";

const LINE = "By posting, you're saying it's yours from your own household, you don't sell as a business, and you'll keep it until it's handed over.";
const EDIT_ITEM = {
  id: "i1", seller_id: "u1", status: "live", title: "Oak rocking chair", description: "Solid.", category: "furniture", condition_stars: 4, delivery_size: "large",
  price_cents: 4000, current_price_cents: 4000, area_label: "Mid-City", area_lat: 30.45, area_lng: -91.15, created_at: "2026-10-20", live_at: "2026-10-20", porch_ok: true,
};

/** Every time a statements box is drawn, even for one frame. */
let flashes = 0;
let watcher: MutationObserver;
const box = () => document.querySelector("[data-tax-statements]");
const line = () => document.querySelector("[data-tax-by-posting]")?.textContent ?? null;
const settle = () => new Promise((r) => setTimeout(r, 30));

function mount(ui: ReactNode, at = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(featureSwitchBatchKey("u1"), { declutter: true });
  render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter></QueryClientProvider>);
  return qc;
}
function Drafts() {
  const tax = useTaxTick("u1");
  return <BunchDraftsSection userId="u1" exclude={new Set()} busy={false} onBusy={() => {}} tax={tax} listStepShown={false} onPricedOffered={() => {}} />;
}
/** The one-item screen with a photo in and the listing written, ready for Post. */
async function sellScreen(search = "") {
  const qc = mount(
    <Routes>
      <Route path="/declutter/sell" element={<DeclutterSellPage />} />
      <Route path="/declutter" element={<p data-testid="landed">Selling</p>} />
    </Routes>, `/declutter/sell${search}`);
  await waitFor(() => expect(document.getElementById("sell-files")).not.toBeNull());
  fireEvent.change(document.getElementById("sell-files")!, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
  await screen.findByText("We wrote your listing. Check it before you post.");
  return qc;
}
const post = () => fireEvent.click(screen.getByRole("button", { name: "Post it" }));

beforeEach(() => {
  Object.assign(st, { before: false, calls: [], photos: [], published: [], db: { filters: [], rows: [], error: null } });
  vi.spyOn(crypto, "randomUUID").mockReturnValue(ITEM_ID as ReturnType<typeof crypto.randomUUID>);
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
  flashes = 0;
  watcher = new MutationObserver(() => { if (box()) flashes += 1; });
  watcher.observe(document.body, { childList: true, subtree: true });
});
afterEach(() => { watcher.disconnect(); cleanup(); });

describe("TICK-1: selling one item", () => {
  it("TICK-1: a first listing asks: Post sends nothing until the box is ticked, then the record goes up with it", async () => {
    await sellScreen();
    await waitFor(() => expect(document.getElementById("sell-tax")).not.toBeNull());
    expect(line()).toBeNull();
    post();
    expect((await screen.findByTestId("sell-form-problem")).textContent).toBe("Tick the box about this item before you list it.");
    expect(st.calls).toEqual([]);
    fireEvent.click(document.getElementById("sell-tax")!);
    post();
    await screen.findByTestId("landed", {}, { timeout: 3000 });
    expect(st.calls).toContain(`attest ${ITEM_ID}`);
  });

  it("TICK-1: a second listing has no box, the line by Post, and the record is still sent before it goes live", async () => {
    st.before = true;
    await sellScreen();
    expect(line()).toBe(LINE);
    post();
    await screen.findByTestId("landed", {}, { timeout: 3000 });
    expect(st.calls.filter((c) => c === `attest ${ITEM_ID}`)).toHaveLength(1);
    expect(st.calls.indexOf(`attest ${ITEM_ID}`)).toBeLessThan(st.calls.indexOf(`publish ${ITEM_ID}`));
    expect(flashes).toBe(0);
  });

  it("TICK-1: giving something away follows the same rule", async () => {
    st.before = true;
    await sellScreen("?free=1");
    expect(line()).toBe(LINE);
    expect(flashes).toBe(0);
  });

  it("TICK-1: while the answer loads there is no box and Post works; a tap reads it, and a first listing is asked", async () => {
    st.before = "loading";
    await sellScreen();
    await settle();
    expect(flashes).toBe(0);
    expect((screen.getByRole("button", { name: "Post it" }) as HTMLButtonElement).disabled).toBe(false);
    st.before = false;
    post();
    await waitFor(() => expect(document.getElementById("sell-tax")).not.toBeNull());
    expect((await screen.findByTestId("sell-form-problem")).textContent).toBe("Tick the box about this item before you list it.");
    expect(st.calls).toEqual([]);
  });

  it("TICK-1: a tap while it loads goes straight up for a seller who confirmed before", async () => {
    st.before = "loading";
    await sellScreen();
    st.before = true;
    post();
    await screen.findByTestId("landed", {}, { timeout: 3000 });
    expect(st.calls).toContain(`attest ${ITEM_ID}`);
    expect(flashes).toBe(0);
  });

  it("TICK-1: when it can't be read, the box is asked, never skipped", async () => {
    st.before = "fails";
    await sellScreen();
    await waitFor(() => expect(document.getElementById("sell-tax")).not.toBeNull());
  });

  it("TICK-1: when a tap can't read it, nothing posts and the box is asked", async () => {
    st.before = "loading";
    await sellScreen();
    st.before = "fails";
    post();
    await waitFor(() => expect(document.getElementById("sell-tax")).not.toBeNull());
    expect(st.calls).toEqual([]);
  });
});

describe("TICK-1: every other form", () => {
  it("TICK-1: the last step of Sell a bunch (and moving out) drops the box and its heading, and shows the line", () => {
    const step = (askBox: boolean) => (
      <BunchListStep step={3} items={[blankItem(["p1"])]} pricedDraftsOffered={false} readyCount={1}
        savedSetup={{ hasSettings: true, pickup: { areaLabel: "Lafayette" } } as never}
        savedWindows={{ isSuccess: true, isError: false, data: [] } as never} savedWays={["porch"]}
        windows={[{ weekday: 6, starts: "09:00", ends: "12:00" }]} setWindows={() => {}}
        choices={{ choices: { keepUp: true, drops: false, dropPct: 5, floorPct: 50, freeAfterDays: null }, set: () => {}, remember: () => {} } as never}
        ways={["porch"]} setWays={() => {}} sellerDeliveryOpen={false} problem={null} blocked={false} listing={false} photoProgress={null} onList={() => {}}
        tax={{ attested: false, setAttested: () => {}, askBox, checking: false, confirm: async () => !askBox }} />
    );
    mount(step(false));
    expect(box()).toBeNull();
    expect(line()).toBe(LINE);
    expect(document.body.textContent).not.toContain("Confirm about these items");
    cleanup();
    mount(step(true));
    expect(document.getElementById("bunch-tax")).not.toBeNull();
    expect(line()).toBeNull();
  });

  it("TICK-1: an edit has no box for a seller who confirmed before; the line is by Save and Save works", async () => {
    st.before = true;
    st.photos = [{ id: "p1", item_id: "i1", storage_path: "a.jpg" }];
    const done = vi.fn();
    mount(<DeclutterEditListing item={EDIT_ITEM as never} onDone={done} />);
    await screen.findByRole("button", { name: "Remove photo 1" });
    expect(line()).toBe(LINE);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(st.calls).toEqual(["edit i1"]);
    expect(flashes).toBe(0);
  });

  it("TICK-1: saved drafts list with no box and no words about a tick", async () => {
    st.before = true;
    mount(<Drafts />);
    const go = await screen.findByRole("button", { name: "List all my drafts" });
    await waitFor(() => expect((go as HTMLButtonElement).disabled).toBe(false));
    expect(line()).toBe(LINE);
    expect(document.body.textContent).not.toMatch(/\btick\b/i);
    fireEvent.click(go);
    await waitFor(() => expect(st.published).toEqual([["d1"]]));
    expect(flashes).toBe(0);
  });

  it("TICK-1: saved drafts still ask a first-time seller", async () => {
    mount(<Drafts />);
    await waitFor(() => expect(document.getElementById("bunch-drafts-tax")).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "List all my drafts" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Tick the box under the four statements before you list your drafts.");
    expect(st.published).toEqual([]);
  });

  it.each([
    ["a hired Helpr's listing", () => <ListedForYouCard userId="u1" />, "Oak dresser", "approve l1", "listed-for-you-tax"],
    ["a manager's draft", () => <ManagerWaitingForOk userId="u1" />, "Oak rocking chair", "manager-approve m1 true", "manager-waiting-tax"],
  ])("TICK-1: %s asks an owner who never confirmed, and never one who has", async (_name, card, title, sent, id) => {
    mount(card());
    await screen.findByText(title);
    await waitFor(() => expect(document.getElementById(id)).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await settle();
    expect(st.calls).toEqual([]);
    cleanup();

    flashes = 0;
    st.before = true;
    mount(card());
    await screen.findByText(title);
    const approve = screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement;
    await waitFor(() => expect(approve.disabled).toBe(false));
    expect(line()).toBe(LINE);
    fireEvent.click(approve);
    await waitFor(() => expect(st.calls).toEqual([sent]));
    expect(flashes).toBe(0);
  });

  it("TICK-1: a no kept from an earlier screen is read again before the box shows", async () => {
    st.before = "loading";
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
    qc.setQueryData(sellerAttestedKey("u1"), false);
    render(<QueryClientProvider client={qc}><MemoryRouter><Drafts /></MemoryRouter></QueryClientProvider>);
    await screen.findByRole("button", { name: "List all my drafts" });
    await settle();
    expect(flashes).toBe(0);
  });
});

describe("TICK-1: where the answer comes from, and the words", () => {
  it("TICK-1: it is the seller's own rows on the server, and a failed read is an error, not a no", async () => {
    const real = await vi.importActual<typeof import("@/lib/declutter/sellerAttested")>("@/lib/declutter/sellerAttested");
    expect(await real.fetchSellerAttested("u1")).toBe(false);
    expect(st.db.filters).toEqual(["from declutter_tax_attestations", "select item_id", "seller_id=u1"]);
    st.db.rows = [{ item_id: "i1" }];
    expect(await real.fetchSellerAttested("u1")).toBe(true);
    st.db.error = { message: "down" };
    // unwrap() throws the read's error as an Error carrying its message (queryReadsThrowThroughUnwrap).
    await expect(real.fetchSellerAttested("u1")).rejects.toMatchObject({ message: "down" });
  });

  it("TICK-1: the line reads in English and Spanish with no em dash", () => {
    expect(enDeclutter["decl.tax.byPosting"]).toBe(LINE);
    expect(esDeclutter["decl.tax.byPosting"]).toMatch(/^Al publicar, usted confirma/);
    expect(LINE + esDeclutter["decl.tax.byPosting"]).not.toContain("—");
  });
});
