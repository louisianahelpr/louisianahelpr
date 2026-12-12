/**
 * Fix queue 1203 Q4-33 + Q4-64 (Declutter: listing an item, free items). One test per finding, named with its id.
 * The sell screen is the real one (DeclutterSellPage -> SellOneScreen -> useSellFlowState), with the device store in
 * memory and every Declutter API call recorded, as in src/test/guestSellDraftSurvivesSignup.test.tsx.
 *
 * @mutate src/components/declutter/SellOneScreen.tsx | onClick={() => setAskStartOver(true)}>{tr("sf.startOver")} | onClick={() => void s.keptWork.finish().then(onStartOver)}>{tr("sf.startOver")}
 * @mutate src/components/declutter/SellOneScreen.tsx |               stays={tr(s.keepUpWanted ? "lp.lifeKeepUp" : "lp.life")} |               stays={null}
 * @mutate src/components/declutter/FirstSalePickup.tsx | {tr("sf.fs.settingsAsk")}{" "} | {tr("sf.fs.defaults")}{" "}
 * @mutate src/components/declutter/SellOneScreen.tsx | hidePickup={!!(first.needs?.pickup \|\| first.needs?.times)} | hidePickup={!!(first.needs?.pickup && first.needs?.times)}
 * @mutate src/components/declutter/SellOneScreen.tsx | hideHead={!!(first.needs && anyNeeded(first.needs))} | hideHead={false}
 * @mutate src/components/declutter/SellOneScreen.tsx |   const folded = !filling && !s.isGuest && s.photoTotal === 0 && !s.keptWork.restored; |   const folded = false;
 * @mutate src/components/declutter/SellOneScreen.tsx |   // DEC-313: the size is not one of the owner's six, so it never blocks Post. Until it is answered it follows the |   if (!s.sizeKnown) out.push({ message: tr("sf.sizeProblem"), at: "size" }); //
 * @mutate src/components/declutter/SellOneScreen.tsx |         {s.isGuest && !askSignup && <p | {false && <p
 * @mutate src/components/declutter/SellOneScreen.tsx |     track("declutter_sell_post_tapped", { guest: s.isGuest }); |     void 0;
 * @mutate src/components/declutter/useSellFlowState.ts |           setHeld((h) => [...h, f]);\n        } catch | void 0;\n        } catch
 * @mutate src/components/declutter/FreeAskSheet.tsx |               <Button type="button" variant="outline" size="wrapSm" className="rounded-full" data-free-ask-question="" onClick={askAQuestion}> |               <Button type="button" hidden onClick={askAQuestion}>
 * @mutate src/components/declutter/FreeAskSheet.tsx |           {noTimes && !change && user ? ( |           {false ? (
 * @mutate src/components/declutter/FreeAskSheet.tsx |     void noteFreeNoTimes(item.id); |     void item.id;
 * @mutate src/components/declutter/useSellFlowState.ts |       track("declutter_sell_published", { status, free: form.free, edit: !!urlItemId, restored: !!keptWork.restored }); |       void status;
 * @mutate src/components/declutter/DeclutterSellChooser.tsx | const picked = (choice: "one" \| "bunch" \| "free") => () => track("declutter_sell_chooser_pick", { choice }); | const picked = (choice: "one" \| "bunch" \| "free") => () => void choice;
 * @mutate supabase/migrations/20261204004921_declutter_free_items_porch_and_banned_askers.sql |     IF public.declutter_active_strike_count(NEW.user_id) >= 3 THEN |     IF false THEN
 * @mutate supabase/migrations/20261204073355_declutter_free_no_times_tells_giver.sql |               WHERE public.declutter_seller_slot_open(it.seller_id, s.t)) THEN |               WHERE false) THEN
 * @mutate src/components/declutter/DeclutterBunchMovingSale.tsx |       {date && !moveDateProblem(date, today) && ( | {!date && <p>{t("lp.mv.noDate")}</p>}{date && !moveDateProblem(date, today) && (
 * @mutate supabase/migrations/20261212100000_ftud_free_notices_no_strike_cap_porch.sql |                               ELSE array_append(handovers, 'porch') END, |                               ELSE handovers END,
 * @mutate supabase/migrations/20261212100000_ftud_free_notices_no_strike_cap_porch.sql | Nothing was charged. Open it to ask for it.' | Nothing was charged. You can claim it.'
 * @mutate supabase/migrations/20261204004921_declutter_free_items_porch_and_banned_askers.sql |        AND NOT public.declutter_member_out(r.requester_id)\n     ORDER BY r.created_at; |      ORDER BY r.created_at;
 * @mutate supabase/migrations/20261209210000_q4_53_declutter_offers_bundles_recheck.sql |        SET status = 'withdrawn', closed_at = now()\n     WHERE status = 'open'\n       AND ((requester_id = NEW.blocker_id |        SET status = 'withdrawn', closed_at = now()\n     WHERE false\n       AND ((requester_id = NEW.blocker_id
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { join } from "node:path";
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
vi.mock("@/lib/declutter/handover", async (orig) => ({ ...(await orig<object>()), fetchItemPickupWindows: async () => [], fetchFreeAskWeekdays: async () => null }));
vi.mock("@/lib/declutter/porchDays", () => ({ fetchMyPorchDays: async () => null, saveMyPorchDays: async () => [], PORCH_DAYS_NOT_DEPLOYED: "not_deployed" }));
vi.mock("@/lib/declutter/moves", async (orig) => ({ ...(await orig<object>()), fetchMyMoveOutDate: async () => null, fetchMyMoveItems: async () => [], fetchMyMovingSale: async () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const deep = (path: string): unknown => new Proxy(() => {}, {
    get: (_t, k) => (k === "then" ? undefined : deep(`${path}.${String(k)}`)),
    apply: () => { h.calls.push(path); return deep(path); },
  });
  return { supabase: deep("supabase") };
});
// Q4-79 DEC-309: the strikes gate has its own test (q4-79.test.tsx); here it lets the sell screen through.
vi.mock("@/components/declutter/SellStrikesGate", () => ({ SellStrikesGate: ({ children }: { children?: unknown }) => children }));
vi.mock("@/lib/declutter/api", () => {
  const rec = <T,>(name: string, v: T) => async () => { h.calls.push(name); return v; };
  return {
    fetchItem: rec("fetchItem", null), fetchMyItemPrivate: rec("fetchMyItemPrivate", null), fetchMyPickupWindows: async () => { h.calls.push("fetchMyPickupWindows"); return h.windows; },
    fetchPhotos: rec("fetchPhotos", []), fetchHasAgreedSales: rec("fetchHasAgreedSales", false), fetchItemStatuses: rec("fetchItemStatuses", new Map()),
    photoPublicUrl: (p: string) => `https://cdn/${p}`, photoCardUrl: (p: string) => `https://cdn/${p}`, CARD_PHOTO_PX: 480,
    createDraft: rec("createDraft", "new-id"), setDropPct: rec("setDropPct", 5), fetchItemDropState: rec("fetchItemDropState", null),
    updateDraft: rec("updateDraft", "ok"), setKeepUp: rec("setKeepUp", true), setHandovers: rec("setHandovers", []), fetchItemHandovers: rec("fetchItemHandovers", null),
    stageListingPhoto: rec("stageListingPhoto", "path"), dropStagedPhotos: rec("dropStagedPhotos", undefined), addPhotoSteadily: rec("addPhotoSteadily", "p"),
    removePhoto: rec("removePhoto", undefined), requestAiDraft: rec("requestAiDraft", {}), requestAiDraftFromPhotos: async () => (h.aiFails ? Promise.reject(new Error("ai_unavailable")) : new Promise(() => {})),
    requestAiCheckWithRetry: rec("requestAiCheckWithRetry", null), setPickupWindows: rec("setPickupWindows", 1), attestItem: rec("attestItem", undefined),
    publishItem: rec("publishItem", "live"), setAutoFreeDays: rec("setAutoFreeDays", true), fetchKeepUp: rec("fetchKeepUp", null),
    fetchGuestSellerCard: rec("fetchGuestSellerCard", null), pickupsLabel: () => "", requestFreeAt: rec("requestFreeAt", "r1"),
    noteFreeNoTimes: async (id: string) => void h.calls.push(`noteFreeNoTimes:${id}`),
    fetchWatching: async () => new Set<string>(), setWatch: async (id: string, on: boolean) => { h.calls.push(`setWatch:${id}:${on}`); return "ok"; },
  };
});

import DeclutterSellPage from "@/pages/declutter/DeclutterSellPage";
import FreeAskSheet from "@/components/declutter/FreeAskSheet";
import { BunchMovingSale } from "@/components/declutter/DeclutterBunchMovingSale";
import type { DeclutterItem } from "@/lib/declutter/api";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";
import { SELL_ONE_KEY } from "@/lib/declutter/bunchSaved";
import { GUEST_SELL_RESUME_PATH } from "@/lib/guestSellDraft";
import { t } from "@/lib/i18n/language";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enDeclPayout } from "@/lib/i18n/enDeclPayout";
import { esDeclPayout } from "@/lib/i18n/esDeclPayout";
import { enFreeAsk } from "@/lib/i18n/enFreeAsk";
import { esFreeAsk } from "@/lib/i18n/esFreeAsk";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { newestFunction } from "../helpers/parityReaders";
import { blankSqlComments } from "../helpers/blankNonCode";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { pickCategoryAndCondition } from "../helpers/sellCategoryCondition";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

function wrap(children: React.ReactNode, entry = "/declutter/sell") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (h.user) qc.setQueryData(featureSwitchBatchKey(h.user.id), { declutter: true });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="*" element={children} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const open = (entry = "/declutter/sell") => wrap(<DeclutterSellPage />, entry);

const jpg = (name: string) => new File(["x"], name, { type: "image/jpeg" });
const addPhotos = (...names: string[]) => fireEvent.change(document.getElementById("sell-files")!, { target: { files: names.map(jpg) } });
const kept = () => h.disk.get(SELL_ONE_KEY) as { photos: { key: string }[] } | undefined;

/** A guest fills photos, a title and a price (no size), as the owner's six ask. */
async function guestFills() {
  open();
  await screen.findByRole("heading", { name: "Show it off" });
  addPhotos("a.jpg");
  fireEvent.click(screen.getByRole("button", { name: "Add title" }));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Oak rocking chair" } });
  fireEvent.click(screen.getByRole("button", { name: "Add price" }));
  fireEvent.change(document.getElementById("sell-price")!, { target: { value: "20" } });
  pickCategoryAndCondition();
  await waitFor(() => expect(kept()?.photos.length).toBe(1));
}

/** The guest's listing, brought back signed in (a member with no pickup place or times: a first sale). */
async function memberResumes() {
  await guestFills();
  cleanup();
  h.user = { id: "u-new" };
  open(GUEST_SELL_RESUME_PATH);
  await screen.findByText("Your listing is here, ready to post.");
}

beforeEach(() => {
  h.disk.clear();
  h.calls.length = 0;
  h.events.length = 0;
  h.slow.clear();
  h.user = null;
  h.last = null;
  h.windows = [];
  h.aiFails = false;
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:preview-${++n}`);
  URL.revokeObjectURL = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe("Q4-33: listing an item", () => {
  it("DEC-316: Start over on a brought-back listing asks first; Keep my listing keeps every photo and word", async () => {
    await memberResumes();
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    const sheet = await waitFor(() => {
      const el = document.querySelector('[data-confirm-sheet="sell-start-over"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(sheet.textContent).toContain("Start over?");
    expect(sheet.textContent).toContain("Your photos and words for this listing are removed from this device.");
    // Nothing is gone yet.
    expect(kept()?.photos.length).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Keep my listing" }));
    // The sheet that was shown leaves (waiting on THAT node, so the wait cannot pass on a first paint).
    await waitFor(() => expect(sheet.isConnected).toBe(false));
    expect(document.querySelector('[data-confirm-sheet="sell-start-over"]')).toBeNull();
    expect(screen.getByText("Your listing is here, ready to post.")).toBeInTheDocument();
    expect(document.querySelector("[data-photo-count]")?.textContent).toContain("1 of 12");
    expect(kept()?.photos.length).toBe(1);
  });

  it("DEC-312: a first sale has no 'From your settings' head or Change, and its defaults line makes no price-drop promise", async () => {
    await memberResumes();
    await waitFor(() => expect(document.querySelector("[data-first-sale-defaults]")).not.toBeNull());
    expect(document.querySelector('[data-settings-row="pickup"]')).toBeNull();
    // Nothing saved: no head, and no Change link that leaves mid-listing.
    expect(document.querySelector("[data-selling-settings]")).toBeNull();
    expect(document.querySelector("[data-settings-change]")).toBeNull();
    // Price drops and Make it free read as what they start as.
    expect(document.querySelector('[data-settings-row="drops"]')?.textContent).toContain("Price drops start as");
    expect(document.querySelector('[data-settings-row="free"]')?.textContent).toContain("Make it free starts as");
    const defaults = document.querySelector("[data-first-sale-defaults]")?.textContent ?? "";
    expect(defaults).toBe("Change your selling settings any time in Declutter settings.");
    expect(defaults).not.toMatch(/5%|lowers/);
  });

  it("DEC-312: only the address missing (times saved): one Pickup block, which shows the saved times", async () => {
    h.windows = [{ weekday: 6, starts_local: "09:00:00", ends_local: "12:00:00" }];
    await memberResumes();
    await waitFor(() => expect(document.querySelector("[data-first-sale-address]")).not.toBeNull());
    expect(document.querySelector("[data-first-sale-times]")).toBeNull();
    expect(document.querySelector('[data-settings-row="pickup"]')).toBeNull();
    expect(document.querySelector("[data-settings-change]")).toBeNull();
    expect(document.querySelector("[data-first-sale-saved-times]")?.textContent).toMatch(/Buyers can come:.*Sat/);
  });

  it("DEC-312: only the times missing (address saved): one Pickup block, no head or Change", async () => {
    h.last = { itemId: "old", ways: ["porch"], areaLabel: "Mid-City", pickup: { address: "1 Main St, Baton Rouge", lat: 30.45, lng: -91.15 }, dropPct: null };
    await memberResumes();
    await waitFor(() => expect(document.querySelector("[data-first-sale-times]")).not.toBeNull());
    expect(document.querySelector("[data-first-sale-address]")).toBeNull();
    // The saved pickup the hidden row used to say shows in the one Pickup box instead.
    expect(document.querySelector("[data-first-sale-saved-pickup]")?.textContent).toContain("Porch");
    expect(document.querySelector('[data-settings-row="pickup"]')).toBeNull();
    expect(document.querySelector("[data-settings-change]")).toBeNull();
  });

  it("DEC-312 control: a seller with address and times saved keeps the Pickup row and the head with Change", async () => {
    h.windows = [{ weekday: 6, starts_local: "09:00:00", ends_local: "12:00:00" }];
    h.last = { itemId: "old", ways: ["porch"], areaLabel: "Mid-City", pickup: { address: "1 Main St, Baton Rouge", lat: 30.45, lng: -91.15 }, dropPct: null };
    await memberResumes();
    await waitFor(() => expect(document.querySelector('[data-settings-row="pickup"]')).not.toBeNull());
    expect(document.querySelector("[data-settings-change]")).not.toBeNull();
    expect(document.querySelector("[data-first-sale]")).toBeNull();
  });

  it("DEC-315: the one screen says how long the listing stays up", async () => {
    await memberResumes();
    const row = await waitFor(() => {
      const el = document.querySelector('[data-settings-row="stays"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(row.textContent).toContain("Stays up");
    expect(row.textContent).toContain(enListingParts["lp.lifeKeepUp"]);
  });

  it("DEC-320: before any photo a member sees the listing card folded; the first photo or 'Fill it in myself' opens it", async () => {
    h.user = { id: "u1" };
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    await screen.findByText("Add photos and we'll fill this in.");
    expect(document.querySelector("[data-sell-summary]")).toBeNull();
    expect(document.querySelector("[data-first-sale]")).toBeNull();
    expect(document.querySelector('[data-sell-row="tax"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fill it in myself" }));
    await waitFor(() => expect(document.querySelector("[data-sell-summary]")).not.toBeNull());
    expect(document.querySelector('[data-sell-row="tax"]')).not.toBeNull();
    cleanup();
    // The first photo opens it by itself.
    open();
    await screen.findByText("Add photos and we'll fill this in.");
    addPhotos("a.jpg");
    await waitFor(() => expect(document.querySelector("[data-sell-summary]")).not.toBeNull());
    // A guest (no AI) keeps it open from the start.
    cleanup();
    h.user = null;
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    expect(document.querySelector("[data-sell-summary]")).not.toBeNull();
  });

  it("V-227: a guest is told, above the button, that the photos and details are kept through sign-up", async () => {
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    const note = document.querySelector("[data-sell-guest-kept]");
    expect(note?.textContent).toBe("We'll keep your photos and details. Sign up takes about a minute. Then add your pickup address and times, and post.");
    const button = screen.getByRole("button", { name: "Sign up to post" });
    expect(note!.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("FTU-0883: a guest is not stopped for a size before sign-up (the owner's six only); a member still is", async () => {
    await guestFills();
    fireEvent.click(screen.getByRole("button", { name: "Sign up to post" }));
    await screen.findByRole("heading", { name: "Create your free account to post" });
    expect(screen.queryByText(enSellForm["sf.sizeProblem"])).toBeNull();
    // Signed in, the size no longer stops Post either (DEC-313, Q4-56): with nothing answering it (the writer runs on
    // the kept photos after sign-up, DEC-322, and here it fails) it follows the category and says it is our guess.
    cleanup();
    h.user = { id: "u-new" };
    h.aiFails = true;
    open(GUEST_SELL_RESUME_PATH);
    await screen.findByText("Your listing is here, ready to post.");
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    const marked = await screen.findAllByTestId("sell-form-problem");
    expect(marked.length).toBeGreaterThan(0);
    expect(marked.map((m) => m.getAttribute("data-problem-at"))).not.toContain("size");
    expect(document.querySelector('[data-summary-row="size"] [data-summary-value]')?.textContent).toMatch(/, our guess$/);
  });

  it("FTU-1238: each photo shows as soon as it is ready, not after the slowest one in the pick", async () => {
    let finish!: () => void;
    h.slow.set("slow.jpg", new Promise<void>((r) => { finish = r; }));
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    addPhotos("fast.jpg", "slow.jpg");
    await waitFor(() => expect(document.querySelector("[data-photo-count]")?.textContent).toContain("1 of 12"));
    await act(async () => { finish(); });
    await waitFor(() => expect(document.querySelector("[data-photo-count]")?.textContent).toContain("2 of 12"));
  });

  it("FTU-1232: the sell screen records its steps: opened, photos, Post tapped and blocked (row key only), sign-up shown", async () => {
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    fireEvent.click(screen.getByRole("button", { name: "Sign up to post" }));
    await screen.findAllByTestId("sell-form-problem");
    addPhotos("a.jpg");
    await waitFor(() => expect(kept()?.photos.length).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: "Add title" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Oak rocking chair" } });
    fireEvent.click(screen.getByRole("button", { name: "Add price" }));
    fireEvent.change(document.getElementById("sell-price")!, { target: { value: "20" } });
    pickCategoryAndCondition();
    fireEvent.click(screen.getByRole("button", { name: "Sign up to post" }));
    await screen.findByRole("heading", { name: "Create your free account to post" });
    const names = h.events.map((e) => e.event);
    for (const step of ["declutter_sell_opened", "declutter_sell_post_tapped", "declutter_sell_post_blocked", "declutter_sell_photo_added", "declutter_sell_guest_signup_shown"]) {
      expect(names).toContain(step);
    }
    expect(h.events.find((e) => e.event === "declutter_sell_post_blocked")?.props).toEqual({ at: "photos", guest: true });
    // Never a title, price or address in a step's props.
    expect(JSON.stringify(h.events)).not.toMatch(/Oak rocking|"20"/);
    // Every new step is registered with the analytics freshness list (the guard there holds it equal both ways).
    const fresh = read("scripts/lib/analyticsFreshness.mjs");
    const steps = [...read("src/components/declutter/SellOneScreen.tsx").matchAll(/track\("(declutter_sell_[a-z_]+)"/g)].map((m) => m[1]);
    expect(steps.length).toBeGreaterThan(7);
    for (const s of steps) expect(fresh).toContain(`${s}:`);
  });

  it("FTU-1232: the guest resume and the end of the funnel are recorded: a member's Post that goes up sends declutter_sell_published", async () => {
    await memberResumes();
    expect(h.events.map((e) => e.event)).toContain("declutter_sell_guest_resumed");
    cleanup();
    h.events.length = 0;
    h.disk.clear();
    h.windows = [{ weekday: 6, starts_local: "09:00:00", ends_local: "12:00:00" }];
    h.last = { itemId: "old", ways: ["porch"], areaLabel: "Mid-City", pickup: { address: "1 Main St, Baton Rouge", lat: 30.45, lng: -91.15 }, dropPct: null };
    h.aiFails = true;
    open();
    await screen.findByRole("heading", { name: "Show it off" });
    addPhotos("a.jpg");
    fireEvent.click(await screen.findByRole("button", { name: "Add title" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Oak rocking chair" } });
    fireEvent.click(screen.getByRole("button", { name: "Add price" }));
    fireEvent.change(document.getElementById("sell-price")!, { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Edit size" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Small (fits in a car)" }));
    pickCategoryAndCondition();
    fireEvent.click(document.getElementById("sell-tax")!);
    fireEvent.click(screen.getByRole("button", { name: "Post it" }));
    await waitFor(() => expect(h.events.map((e) => e.event)).toContain("declutter_sell_published"), { timeout: 4000 });
    expect(h.events.find((e) => e.event === "declutter_sell_published")?.props).toMatchObject({ status: "live", free: false, edit: false });
    expect(JSON.stringify(h.events)).not.toMatch(/Oak rocking|1 Main St/);
  });

  it("FTU-1232: the chooser records which way the seller picked", async () => {
    h.user = { id: "u1" };
    open("/declutter/sell?mode=choose");
    fireEvent.click(await screen.findByText("Give away free"));
    expect(h.events.find((e) => e.event === "declutter_sell_chooser_pick")?.props).toEqual({ choice: "free" });
    const fresh = read("scripts/lib/analyticsFreshness.mjs");
    for (const e of ["declutter_sell_published", "declutter_sell_guest_resumed", "declutter_sell_chooser_pick", "declutter_bunch_sorted", "declutter_bunch_listed"]) {
      expect(fresh).toContain(`${e}:`);
    }
  });
});

const ITEM = { id: "it1", title: "Box fan", area_label: "Mid-City" } as unknown as DeclutterItem;

describe("Q4-64: free items", () => {
  it("DEC-394 / FTU-0714: with no pickup times in the next week, the Ask sheet offers 'Ask Ann a question' instead of a dead end", async () => {
    h.user = { id: "u2" };
    const onClose = vi.fn();
    const box = document.createElement("textarea");
    box.id = "declutter-question";
    document.body.appendChild(box);
    // The item page closes the sheet on onClose (DeclutterFreeClaim's setAsking(false)).
    function Page() {
      const [isOpen, setOpen] = useState(true);
      return <FreeAskSheet item={ITEM} giverFirstName="Ann" open={isOpen} onClose={() => { onClose(); setOpen(false); }} />;
    }
    try {
      wrap(<Page />);
      await waitFor(() => expect(document.querySelector("[data-free-ask-no-times]")).not.toBeNull());
      expect(document.querySelector("[data-free-ask-no-times]")?.textContent).toBe("Ann has no pickup times in the next week. Save it and check back, or ask Ann a question.");
      // FTU-0714: the main action saves it (the item's heart), not a disabled "Pick a time".
      expect(screen.queryByRole("button", { name: "Pick a time to ask" })).toBeNull();
      expect(document.querySelector("[data-sheet-note]")).toBeNull();
      const ask = screen.getByRole("button", { name: "Ask Ann a question" });
      fireEvent.click(ask);
      expect(onClose).toHaveBeenCalled();
      await waitFor(() => expect(document.activeElement).toBe(box));
    } finally {
      box.remove();
    }
  });

  it("FTU-0714: with no pickup times, 'Save it' is the main action and saves the item to the asker's list", async () => {
    h.user = { id: "u2" };
    const onClose = vi.fn();
    wrap(<FreeAskSheet item={ITEM} giverFirstName="Ann" open onClose={onClose} />);
    const save = await screen.findByRole("button", { name: "Save it" });
    await waitFor(() => expect((save as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(h.calls).toContain("setWatch:it1:true"));
    // DEC-394 step 2: the giver is told (the server limits it to once a day per item: 20261204073355's PGlite proof).
    expect(h.calls.filter((c) => c === "noteFreeNoTimes:it1")).toHaveLength(1);
    expect(onClose).toHaveBeenCalled();
    expect(esFreeAsk["fask.saveIt"]).toBe("Guardarlo");
    expect(enFreeAsk["fask.noTimes"]).not.toMatch(/can't be asked/);
  });

  it("DEC-393: give-away words say people ask and the giver picks, never 'claim'", () => {
    expect(enSellForm["sf.freeNote"]).toBe("People nearby ask for it and pick a pickup time from your times. You pick who gets it, and they pick it up from your porch. No offers, no price drops, nothing charged.");
    expect(enSellForm["sf.freeNote"]).not.toMatch(/claim/i);
    expect(esSellForm["sf.freeNote"]).toMatch(/Usted escoge quién/);
    // Q4-56 (DEC-314): the chooser's card line is the dsc.freeLine key now.
    expect(read("src/components/declutter/DeclutterSellChooser.tsx")).toContain('title={t("dsc.free")} line={t("dsc.freeLine")}');
    expect(enDeclSell["dsc.freeLine"]).toBe("Neighbors ask, you pick who gets it.");
    expect(read("src/components/declutter/DeclutterSellChooser.tsx") + enDeclSell["dsc.freeLine"]).not.toContain("Someone nearby picks it up.");
    // The other give-away words that said "claim" (sf.ds.freeBody, lp.b.freeNote, decl.lwn.askFree), in both languages.
    expect(enSellForm["sf.ds.freeBody"]).toBe("Free: people ask, you pick who gets it. No offers or price drops.");
    expect(enListingParts["lp.b.freeNote"]).toBe("Free items: people nearby ask, you pick who gets it, and they pick it up from your porch. No offers, no price drops.");
    expect(enDeclutter["decl.lwn.askFree"]).toBe("Someone asks a question or asks for it");
    for (const v of [enSellForm["sf.ds.freeBody"], enListingParts["lp.b.freeNote"], enDeclutter["decl.lwn.askFree"]]) expect(v).not.toMatch(/claim/i);
    expect(esSellForm["sf.ds.freeBody"]).toMatch(/usted escoge/);
    expect(esListingParts["lp.b.freeNote"]).toMatch(/usted escoge/);
    expect(esDeclutter["decl.lwn.askFree"]).toBe("Alguien hace una pregunta o lo pide");
  });
});

// Behaviour on real Postgres: src/test/pglite/declutterFreeItemsPorchAndBannedAskers.pglite.mjs (3x replay, 4 mutants
// fail). This binds the NEWEST definitions (comments blanked) to the same rules, so a later restatement can't drop them.
/** The newest migration whose text creates `marker` (a trigger or a one-time backfill, which no function restates). */
function ddlMigration(marker: string): string {
  const dir = join(process.cwd(), "supabase/migrations");
  const hits = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => readFileSync(join(dir, f), "utf8").includes(marker));
  expect(hits.length, marker).toBeGreaterThan(0);
  return readFileSync(join(dir, hits[hits.length - 1]), "utf8");
}
describe("Q4-64: free items on the server (20261204004921)", () => {
  const flat = (x: string) => x.replace(/\s+/g, " ");
  it("DEC-387: the auto-free sweep gives a listing with no porch way the porch, as a new free listing has", () => {
    const fn = newestFunction("declutter_auto_free_due");
    // Q4-53 DEC-085 restated it (close_reason 'free' only); Q4-80 DEC-350 restated it again (paused days don't count);
    // FTUD-184 (M10) restated it once more (the seller's notice says porch pickup was turned on).
    expect(fn.file).toBe("20261212100000_ftud_free_notices_no_strike_cap_porch.sql");
    expect(flat(fn.body)).toContain("ELSE array_append(handovers, 'porch') END");
    expect(flat(fn.body)).toContain("porch_ok = CASE WHEN 'porch' = ANY (COALESCE(handovers, ARRAY['porch']::text[])) THEN porch_ok ELSE true END");
    expect(enListingParts["lp.afExplainer"]).toContain("you pick who gets it, and they pick it up from your porch");
    expect(enListingParts["lp.afExplainer"]).not.toMatch(/claim/);
  });
  it("DEC-393: the 'Now free' notice to an offer-maker says ask, never claim", () => {
    const body = newestFunction("declutter_auto_free_due").body;
    expect(body).toContain("Nothing was charged. Open it to ask for it.");
    expect(body).not.toMatch(/You can claim it/);
  });
  it("DEC-384: the giver's list leaves out askers who can't be picked, and a ban closes their open asks", () => {
    const list = newestFunction("declutter_free_requests_for_item");
    expect(list.file).toBe("20261204004921_declutter_free_items_porch_and_banned_askers.sql");
    expect(flat(list.body)).toContain("AND NOT public.declutter_member_out(r.requester_id)");
    const close = newestFunction("declutter_close_free_asks_on_ban");
    expect(flat(close.body)).toContain("UPDATE public.declutter_free_requests SET status = 'expired', closed_at = now() WHERE requester_id = NEW.user_id AND status = 'open';");
    // The trigger and the backfills are DDL, not functions: read from the migration that wrote them, found by its
    // content (Q4-53, 20261209210000, restated two other functions of that file, so the file is no longer theirs).
    const mig = ddlMigration("CREATE TRIGGER declutter_close_free_asks_on_ban");
    expect(mig).toContain("AFTER UPDATE OF ban_status ON public.profiles");
  });
  it("DEC-385: a block closes the open free asks between the two, either way round, so every count agrees with the item page", () => {
    const fn = newestFunction("declutter_close_offers_across_block");
    expect(fn.file).toBe("20261209210000_q4_53_declutter_offers_bundles_recheck.sql"); // Q4-53 DEC-091 / DEC-085 restated it: bundle asks close too, offers say 'blocked'
    const body = flat(fn.body);
    expect(body).toContain("UPDATE public.declutter_free_requests SET status = 'withdrawn', closed_at = now() WHERE status = 'open' AND ((requester_id = NEW.blocker_id AND seller_id = NEW.blocked_id) OR (requester_id = NEW.blocked_id AND seller_id = NEW.blocker_id));");
    // The offers it closed before are still closed (restated, not replaced).
    expect(body).toContain("UPDATE public.declutter_offers SET status = 'voided'");
    expect(body).toContain("UPDATE public.declutter_swap_offers SET status = 'voided'");
    expect(body).not.toMatch(/declutter_notify/);
  });
  it("DEC-384 / DEC-385 (review pass): the third strike closes asks, and backfills close the ones already out or blocked", () => {
    const strike = newestFunction("declutter_close_free_asks_on_strike");
    expect(flat(strike.body)).toContain("IF public.declutter_active_strike_count(NEW.user_id) >= 3 THEN UPDATE public.declutter_free_requests SET status = 'expired', closed_at = now() WHERE requester_id = NEW.user_id AND status = 'open';");
    const mig = flat(blankSqlComments(ddlMigration("CREATE TRIGGER declutter_close_free_asks_on_strike")));
    expect(mig).toContain("AFTER INSERT ON public.declutter_strikes FOR EACH ROW EXECUTE FUNCTION public.declutter_close_free_asks_on_strike();");
    expect(mig).toContain("UPDATE public.declutter_free_requests SET status = 'expired', closed_at = now() WHERE status = 'open' AND public.declutter_member_out(requester_id);");
    expect(mig).toContain("UPDATE public.declutter_free_requests r SET status = 'withdrawn', closed_at = now() WHERE r.status = 'open' AND EXISTS (SELECT 1 FROM public.user_blocks b WHERE (b.blocker_id = r.requester_id AND b.blocked_id = r.seller_id) OR (b.blocker_id = r.seller_id AND b.blocked_id = r.requester_id));");
  });
  it("DEC-394 step 2: the giver is told once a day per item, server-checked, never naming the asker (20261204073355)", () => {
    const fn = newestFunction("declutter_free_no_times_seen");
    expect(fn.file).toBe("20261204073355_declutter_free_no_times_tells_giver.sql");
    const body = flat(fn.body);
    expect(body).toContain("IF p_item_id IS NULL OR v_uid IS NULL THEN RETURN; END IF;");
    expect(body).toContain("WHERE public.declutter_seller_slot_open(it.seller_id, s.t)) THEN RETURN; END IF;");
    expect(body).toContain("ON CONFLICT DO NOTHING; IF NOT FOUND THEN RETURN; END IF;");
    expect(body).toContain("'Someone wants your free item'");
    expect(body).toContain("'/declutter/settings'");
    expect(body).not.toMatch(/\u2014/);
  });
});

describe("Q4-33 / Q4-64 copy (both languages, no em dashes)", () => {
  it("DEC-286 (words) / DEC-327 (no-date line): new strings exist in English and Spanish and read plainly", () => {
    expect(enDeclPayout["dpo.onceSetup"]).toBe("{gets} once you set up payouts.");
    expect(esDeclPayout["dpo.onceSetup"]).not.toMatch(/Ajustes/);
    const pairs: [Record<string, string>, Record<string, string>, string[]][] = [
      [enSellForm, esSellForm, ["sf.startOverBody", "sf.keepMyListing", "sf.gu.keepNote", "sf.fillIn", "sf.fillMyself", "sf.fs.defaultsPorch"]],
      [enFreeAsk, esFreeAsk, ["fask.askQuestion", "fask.askQuestionGiver"]],
      [enListingParts, esListingParts, ["lp.sr.stays", "lp.mv.noDate"]],
    ];
    for (const [en, es, keys] of pairs) {
      for (const k of keys) {
        expect(en[k], k).toBeTruthy();
        expect(es[k], k).toBeTruthy();
        expect(`${en[k]} ${es[k]}`).not.toMatch(/—|seamless|effortless/i);
      }
    }
    expect(t("lp.mv.noDate")).toBe("No date: these go up as regular listings.");
  });

  // FTUD-91 (12-11): the date is now required on the moving sale page, so the blank-date warning is gone.
  it("DEC-327 (part), FTUD-91: no blank-date warning; the date is the one required question", async () => {
    h.user = { id: "u3" };
    wrap(<BunchMovingSale userId="u3" date="" setDate={() => {}} today="2026-12-03" />);
    await screen.findByText("Move-out date");
    expect(screen.queryByText("No date: these go up as regular listings.")).toBeNull();
    expect(screen.queryByText("(optional)")).toBeNull();
    cleanup();
    wrap(<BunchMovingSale userId="u3" date="2026-12-20" setDate={() => {}} today="2026-12-03" />);
    await screen.findByText("Move-out date");
    expect(screen.queryByText("No date: these go up as regular listings.")).toBeNull();
  });
});
