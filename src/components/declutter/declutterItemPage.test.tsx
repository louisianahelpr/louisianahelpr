/**
 * The photo-first Declutter item page (owner, 2026-10-19: Facebook Marketplace /
 * OfferUp / Mercari): the swipeable gallery with dots and a full-screen viewer,
 * the category tint when there is no photo, the seller card (stars only with
 * reviews, "Joined <month year>", no invented response time), Share with the
 * item's own link, and the phone's buy bar while the in-page buttons are off
 * screen. The API is stubbed: these check what each state renders.
 *
 * @mutate src/components/declutter/DeclutterGallery.tsx |   if (urls.length === 0) { |   if (false) {
 * @mutate src/components/declutter/DeclutterItemView.tsx |   const boughtByMe = !ownListing && !forSale; |   const boughtByMe = false;
 * @mutate src/components/declutter/DeclutterItemView.tsx | readTimes={forSale} | readTimes={true}
 *   DA-6 (Declutter audit 2026-10-30): the buyer's own sold item says "You bought this." / "You claimed this." with
 *   Buying, asks no item pickup times (that read answers only while it is for sale) and no "shared after you pay".
 * @mutate src/components/declutter/DeclutterGallery.tsx |               onClick={() => setOpen(i)} |               onClick={() => undefined}
 * @mutate src/components/declutter/DeclutterGallery.tsx |             if (el.clientWidth > 0) setAt(Math.round(el.scrollLeft / el.clientWidth)); |             void el;
 * @mutate src/components/declutter/DeclutterSellerCard.tsx |             {reviews > 0 && (\n              <span data-seller-rating | {true && (\n              <span data-seller-rating
 * @mutate src/components/declutter/DeclutterSellerCard.tsx |             {joined && <span className="block text-ds-11 text-muted-foreground">{joined}</span>} |
 * F359d (owner 11-11): "12 pickups" on the member and guest seller cards; none at 0.
 * @mutate src/components/declutter/DeclutterSellerCard.tsx |             {pickupCount > 0 && <span data-seller-pickups | {false && <span data-seller-pickups
 * @mutate src/components/declutter/DeclutterSellerCard.tsx |             {pickupCount > 0 && <span data-seller-pickups | {pickupCount >= 0 && <span data-seller-pickups
 * @mutate src/components/declutter/DeclutterGuest.tsx |         {c.pickups > 0 && <span data-guest-seller-pickups | {false && <span data-guest-seller-pickups
 * @mutate src/lib/declutter/browseReads.ts | count: count > 0 ? count : 0, pickups: pickupCount(row.pickup_count), | count: count > 0 ? count : 0, pickups: 0,
 * @mutate src/components/declutter/DeclutterShareCard.tsx |   void shareNative({ title: it.title, text: shareText(it), url: listingLink(it.id) }); |   void shareNative({ title: it.title, text: shareText(it), url: getPublicOrigin() });
 * @mutate src/components/ui/StickyActionBar.tsx | className="fixed inset-x-0 bottom-0 z-40 border-t | className="inset-x-0 bottom-0 z-40 border-t
 * @mutate src/components/ui/StickyActionBar.tsx |   useDockYield(active && phone); |   void phone;
 * @mutate src/lib/personCard.ts |   const row = pickRequestedProfile(rows, sellerId) | const row = rows[0]
 * @mutate src/components/declutter/DeclutterItemView.tsx |       phoneHidesTitle\n |
 * @mutate src/components/PageHeader.tsx | phoneHidesTitle ? " max-sm:sr-only" : ""} | phoneHidesTitle ? "" : ""}
 * @mutate src/components/AppPage.tsx | rightSlot={titleActions} phoneHidesTitle={phoneHidesTitle} hidesTitle={hidesTitle} | rightSlot={titleActions} hidesTitle={hidesTitle}
 * DA-9 (Declutter audit 2026-10-30): back, share and heart stay pinned on the item page while it scrolls.
 * @mutate src/components/declutter/DeclutterItemView.tsx |       stickyHeader\n      // Owner 11-14 |       // Owner 11-14
 * @mutate src/components/AppPage.tsx | data-own-title-row={stickyHeader ? "" : undefined} | data-own-title-row={undefined}
 * @mutate src/components/AppPage.tsx | hidesTitle={hidesTitle} sticky={stickyHeader} wrapTitle={wrapTitle} desktopHidden={desktopHidesHeader} hideBack={guestFrame && topLevelForGuests} /> | hidesTitle={hidesTitle} wrapTitle={wrapTitle} desktopHidden={desktopHidesHeader} hideBack={guestFrame && topLevelForGuests} />
 * @mutate src/components/profile/ProfileTabHeader.tsx | "sticky-title-row sticky top-[calc(-1*var(--shell-gap))] z-40 -mx-3 px-3 -mb-[var(--section-gap)]" | "sticky-title-row -mx-3 px-3 -mb-[var(--section-gap)]"
 * @mutate src/components/PageHeader.tsx |             {stickyTitle && phoneHidesTitle && ( |             {false && (
 * @mutate src/components/profile/ProfileTabHeader.tsx |         phoneHidesTitle={phoneHidesTitle}\n |
 * @mutate src/lib/declutter/api.ts |       .select(cols)\n      .eq("seller_id", sellerId) |       .select(cols)\n      .neq("seller_id", "")
 * @mutate src/lib/declutter/api.ts |       .neq("seller_id", sellerId) |       .neq("seller_id", "")
 * @mutate src/components/declutter/DeclutterItemRows.tsx | (rows ?? []).filter((r) => r.seller_id !== viewerId) | (rows ?? [])
 * @mutate src/components/declutter/DeclutterItemRows.tsx |       {moreRows.length > 0 && <Row |       {<Row
 * @mutate src/components/declutter/DeclutterItemView.tsx |       {!isSeller && (\n        <div id="declutter-more-from-seller" |       {(\n        <div id="declutter-more-from-seller"
 * @mutate src/components/declutter/DeclutterItemView.tsx |             {drop && ( | {false && (
 * @mutate src/components/declutter/DeclutterItemView.tsx | lowestCents={drop.lowestCents} at={drop.at} pct={drop.pct} mine={isSeller} | lowestCents={drop.lowestCents} at={drop.at} pct={drop.pct}
 * @mutate src/components/declutter/DeclutterItemView.tsx | const drop = planned && !(sellerState && sellerStateStopsDrops(sellerState, it.current_price_cents)) ? planned : null; | const drop = planned;
 * @mutate src/components/declutter/DeclutterItemView.tsx |   const planned = dropState.data ? nextPriceDrop({ ...it, ...dropState.data }) : null; |   const planned = { at: new Date(), lowestCents: it.current_price_cents - 200, pct: 5 };
 * @mutate src/components/declutter/DeclutterBundleRow.tsx | (r) => r.status === "live" && r.seller_id !== viewerId | (r) => r.seller_id !== viewerId
 * @mutate src/components/declutter/DeclutterBundleRow.tsx |   const full = (more.data?.length ?? 0) >= 12; |   const full = false;
 * @mutate src/components/declutter/DeclutterBundleRow.tsx |   if (!enabled \|\| buyable.length === 0 \|\| card.isLoading) return null; |   if (!enabled \|\| card.isLoading) return null;
 * @mutate src/components/declutter/DeclutterItemView.tsx |   const isSeller = ownListing && !preview; |   const isSeller = ownListing;
 * Tester 5, 10-30: pressing Buy now in the preview showed nothing, because toast.info renders nothing in the app.
 * Audit 11-10 F359f: the owner's item page shows the open trade offer for it with Accept / Decline.
 * @mutate src/components/declutter/DeclutterItemView.tsx |           {isSeller && user && it.status === "live" && it.accepts_trades === true && <Suspense fallback={null}><ItemTradeOffers itemId={it.id} userId={user.id} /></Suspense>}\n |
 * @mutate src/components/declutter/DeclutterTradeOffers.tsx | (t) => t.status === "open" && t.item?.id === itemId | (t) => t.status === "open"
 * @mutate src/components/declutter/DeclutterItemView.tsx |   const noteOwnListing = () => setPreviewPressed(true); |   const noteOwnListing = () => toast.info(wordInLang("ip.previewNote", "This is your listing. Buyers can press this; you can't buy your own."));
 * @mutate src/components/declutter/DeclutterItemView.tsx |               onClickCapture={(e) => { e.preventDefault(); e.stopPropagation(); noteOwnListing(); }} |               onClickCapture={() => noteOwnListing()}
 */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = {
  manageReads: 0,
  soldReads: 0,
  watchCalls: [] as [string, boolean][],
  categoryReads: [] as string[],
  buys: 0,
  item: null as unknown,
  /** Deep audit 11-22 #19: the item read fails (a server hiccup), as opposed to an item that is gone. */
  itemFails: false,
  photos: [] as unknown[],
  rating: { avg: 4.8, count: 12 } as { avg: number; count: number } | null,
  /** F359d: the seller's completed pickups (declutter_seller_pickup_count). */
  pickups: 7,
  seller: { name: "Dana Robichaux", avatarUrl: null, joinedAt: "2025-03-10T12:00:00Z" } as unknown,
  tags: [] as string[][],
  safeRows: [] as unknown[],
  more: [] as unknown[],
  similar: [] as unknown[],
  liveCount: null as number | null,
  newest: [] as unknown[],
  sold: null as { title: string; photo_id: string | null; category?: string | null } | null,
  questions: [] as unknown[],
  tableRows: [] as unknown[],
  drop: null as unknown,
  manage: null as unknown,
  reads: 0,
  geo: { status: "idle" } as unknown,
  handovers: null as string[] | null,
  /** Audit 11-10 F359f: the member's trade offers (both sides read the same mock). */
  trades: [] as unknown[],
};
const calls: [string, unknown[]][] = [];
const GUEST_CARD: { display_name: string; avg_rating: number | null; review_count: number; id_checked: boolean; pickup_count?: number; handle?: string | null; member_since?: string | null } = { display_name: "Dana R.", avg_rating: 4.5, review_count: 2, id_checked: true, pickup_count: 12 };
const guestCard = { row: { ...GUEST_CARD } };
// A PostgREST builder that records each call and resolves to state.tableRows.
const builder: object = new Proxy({}, {
  get: (_t, k) =>
    k === "then"
      ? (res: (v: unknown) => void) => res({ data: state.tableRows, error: null })
      : (...a: unknown[]) => { calls.push([String(k), a]); return builder; },
});
const shared: unknown[] = [];

// BUY-16: `guest.on` signs the visitor out (useFeature is false signed out, as the real hook); `guest.open` is the
// landing's features_open_to_everyone answer (null = still loading).
const guest = { on: false, open: ["declutter"] as string[] | null };
// Q2784: this file covers a guest page inside AppShell (what the native app draws). On the web a guest now gets the public frame
// instead (useGuestPublicFrame), covered by src/test/guestPagesWearPublicFrame.test.tsx.
vi.mock("@/hooks/useGuestPublicFrame", () => ({ useGuestPublicFrame: () => false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => !guest.on, useFeatureStatus: () => ({ on: !guest.on, settled: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: guest.on ? null : { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: guest.on ? null : { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/components/landing/useSectionsOpen", async () => ({
  ...(await vi.importActual<object>("@/components/landing/useSectionsOpen")),
  useSectionsOpen: () => (guest.open === null ? { open: null, settled: false } : { open: new Set(guest.open), settled: true }),
}));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/hooks/useUserLocation", () => ({
  useUserLocation: () => state.geo,
  getCachedUserLocation: () => null,
  deriveFallbackLocation: async () => null,
}));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, tabTitle, children, titleActions, phoneHidesTitle, hidesTitle, stickyHeader, desktopHidesHeader }: { title: string; tabTitle?: string; children: React.ReactNode; titleActions?: React.ReactNode; phoneHidesTitle?: boolean; hidesTitle?: boolean; stickyHeader?: boolean; desktopHidesHeader?: boolean }) => (
    <main data-tab-title={tabTitle} data-sticky-header={stickyHeader ? "" : undefined} data-desktop-hides-header={desktopHidesHeader ? "" : undefined}>
      <h1 data-phone-hides-title={phoneHidesTitle ? "" : undefined} data-hides-title={hidesTitle ? "" : undefined}>{title}</h1>
      {titleActions}
      {children}
    </main>
  ),
}));
vi.mock("@/lib/nativeShare", () => ({ shareNative: async (c: unknown) => { shared.push(c); return "shared"; } }));
// 2026-11-20 (train 1120f): the item page now tracks share taps (Declutter boost, listingShare.trackShareClick); CI caught
// a batched analytics_events flush landing in a later test as a refused network call. Events are not under test here.
vi.mock("@/lib/analytics", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/analytics")>()), track: vi.fn() }));
vi.mock("@/lib/authRedirects", async () => ({
  ...(await vi.importActual<object>("@/lib/authRedirects")),
  getPublicOrigin: () => "https://www.louisianahelpr.com",
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    // The pickup-times, pickup-places and bundle reads answer their own shapes: no windows, no places (so the usual
    // times are the item's pickup times, ItemHandoverTimes), no discountable items. Without its own answer the places
    // read got the seller-card rows an earlier case left in state.safeRows, and DA-6 lost its pickup-times read.
    rpc: async (fn: string) => {
      calls.push(["rpc", [fn]]);
      return fn === "declutter_item_pickup_windows" || fn === "declutter_item_pickup_places" || fn === "declutter_bundle_applies"
        ? { data: [], error: null }
        // Q4-81 DEC-388: the free Ask panel reads the member's free-ask pause; not paused here.
        : fn === "declutter_my_free_pause"
          ? { data: null, error: null }
        : fn === "declutter_guest_seller_first_name"
          ? { data: "Dana", error: null }
          : fn === "declutter_guest_seller_card"
            // F227/F319: the server's four fields, exactly (20261111205821).
            ? { data: [guestCard.row], error: null }
            : { data: state.safeRows, error: null };
    },
    from: (t: string) => { calls.push(["from", [t]]); return builder; },
  },
}));
vi.mock("@/lib/declutter/api", async () => {
  const real = await vi.importActual<typeof import("@/lib/declutter/api")>("@/lib/declutter/api");
  return {
    ...real,
    fetchSellerCardReal: real.fetchSellerCard,
    fetchSellerItemsReal: real.fetchSellerItems,
    fetchSimilarItemsReal: real.fetchSimilarItems,
    fetchSellerItems: async () => state.more,
    fetchSimilarItems: async () => state.similar,
    fetchCategoryItems: async (category: string) => { state.categoryReads.push(category); return state.similar; },
    fetchSellerLiveCount: async () => state.liveCount,
    fetchNewestItems: async () => state.newest,
    fetchSoldItemCard: async () => { state.soldReads++; return state.sold; },
    fetchItem: async () => { if (state.itemFails) throw new Error("upstream 503"); return state.item; },
    fetchItemHandovers: async () => state.handovers,
    fetchItemDropState: async () => { state.reads++; return state.drop; },
    fetchManageState: async () => { state.reads++; state.manageReads++; return state.manage; },
    fetchPhotos: async () => state.photos,
    fetchQuestions: async () => state.questions,
    fetchWatching: async () => new Set(),
    fetchMyItemReview: async () => null,
    fetchSellerRating: async () => state.rating,
    fetchSellerPickupCount: async () => state.pickups,
    fetchSellerCard: async () => state.seller,
    fetchSellerReviewTags: async () => state.tags,
    fetchMyCard: async () => null,
    fetchFreePickedForItem: async () => ({ first: "Eli", chooseBy: "2026-12-12T16:00:00Z" }),
    photoPublicUrl: (p: string) => `https://unit-test.invalid/storage/v1/object/public/job-photos/${p}`, photoCardUrl: (p: string) => `https://unit-test.invalid/storage/v1/object/public/job-photos/${p}`, CARD_PHOTO_PX: 480,
    setWatch: async (id: string, on: boolean) => { state.watchCalls.push([id, on]); return "watching"; },
    askQuestion: async () => "q",
    answerQuestion: async () => "a",
    makeOffer: async () => "o",
    buyNow: async () => { state.buys++; return "l"; },
    startCardSave: async () => "https://stripe",
  };
});
vi.mock("@/lib/declutter/trades", async () => ({
  ...(await vi.importActual<typeof import("@/lib/declutter/trades")>("@/lib/declutter/trades")),
  fetchMyTrades: async () => state.trades,
}));
vi.mock("./DeclutterPriceHint", () => ({ default: () => null }));

import DeclutterItemPage from "@/pages/declutter/DeclutterItemPage";
import PageHeader from "@/components/PageHeader";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";
import * as api from "@/lib/declutter/api";

const ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const ITEM = {
  id: ID, seller_id: "u2", status: "live", title: "Oak rocking chair", description: "Solid oak.",
  category: "furniture", condition_stars: 4, delivery_size: "large", price_cents: 4000, current_price_cents: 4000,
  area_label: "Mid-City, Baton Rouge", area_lat: 30.45, area_lng: -91.15, created_at: "2026-10-14", live_at: null, porch_ok: true,
};

function open(search = "", id = ID) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(featureSwitchBatchKey("u1"), { declutter: true });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/declutter/item/${id}${search}`]}>
        <Routes>
          <Route path="/declutter/item/:id" element={<DeclutterItemPage />} />
          <Route path="/login" element={<p>LOGIN WALL</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the photo-first Declutter item page", () => {
  beforeEach(() => {
    state.item = { ...ITEM };
    state.questions = [];
    state.handovers = null;
    guest.on = false;
    guest.open = ["declutter"];
    state.geo = { status: "idle" };
    state.photos = [];
    state.rating = { avg: 4.8, count: 12 };
    state.pickups = 7;
    state.seller = { name: "Dana Robichaux", avatarUrl: null, joinedAt: "2025-03-10T12:00:00Z" };
    state.tags = [];
    shared.length = 0;
    state.more = [];
    state.similar = [];
    state.liveCount = null;
    state.newest = [];
    state.sold = null;
    state.drop = null;
    state.manage = null;
    state.trades = [];
    calls.length = 0;
    guestCard.row = { ...GUEST_CARD };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  // Owner 11-11 F229: a protection line under a paid price, naming porch pickup only where the listing offers it.
  // Owner 11-20 #5: the words sit behind "Buyer protection" in the one meta row, opened by a tap.
  // Final review 12-26: Google and a link preview read "<item> in <town>" (api/share.ts), then the tab dropped the town.
  // @mutate src/components/declutter/DeclutterItemView.tsx | tabTitle={it.area_label?.trim() ? | tabTitle={false ?
  it("the browser tab names the town, in the server's words, and the heading does not", async () => {
    const { unmount } = open();
    const heading = (await waitFor(() => { const h = document.querySelector("[data-item-title]"); expect(h).not.toBeNull(); return h!; })).textContent!;
    // AppPage puts it in the tab with " — Helpr" after it (pageTitlesEndInHelpr.test.ts).
    expect(document.querySelector("main")!.getAttribute("data-tab-title")).toBe(`${heading} in Mid-City, Baton Rouge`);
    expect(heading).not.toContain("Baton Rouge");
    expect(readFileSync("api/share.ts", "utf8")).toContain('title: `${title}${town ? ` in ${town}` : ""} — Helpr`');
    unmount();
  });

  // @mutate src/components/declutter/DeclutterItemView.tsx | {it.current_price_cents > 0 && !isSeller && !boughtByMe && (\n                <li data-item-protected=""> | {false && (\n                <li data-item-protected="">
  // @mutate src/components/declutter/DeclutterItemView.tsx | onClick={() => setProtectionOpen((o) => !o)} | onClick={() => undefined}
  // @mutate src/components/declutter/DeclutterItemView.tsx | <p>{t("ip.protected2")}</p> | <p />
  // @mutate src/components/declutter/DeclutterItemView.tsx | <p data-item-protected-line="" className="text-ds-13 text-muted-foreground">{t("ip.protectedShort")}</p> | null
  it("F229 / FTUD-251: a paid listing says what protects the buyer in two short lines; none on a free item", async () => {
    const { unmount } = open();
    const toggle = await screen.findByRole("button", { name: "Buyer protection" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle.closest("[data-item-meta]")).not.toBeNull();
    expect(screen.queryByText(/never in cash/)).toBeNull();
    // Vinted vs Declutter 12-11 #8: the one-line protection words show by default, up by the price (not under Buy).
    expect(screen.getByText("Pay in the app. If it isn't as described, you get your money back.")).toHaveAttribute("data-item-protected-line");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const box = document.querySelector("[data-item-protected-detail]")!;
    expect([...box.querySelectorAll("p")].map((p) => p.textContent)).toEqual([
      "Pay in the app, never in cash. We hold the money until the sale is final.",
      "You get 24 hours after pickup to report a problem. Not as described, or no seller? You get your money back.",
    ]);
    expect(box.textContent).not.toMatch(/No need to meet/);
    unmount();
    state.item = { ...ITEM, price_cents: 0, current_price_cents: 0 };
    open();
    await screen.findByText("Oak Rocking Chair", { selector: "h2" });
    expect(screen.queryByText(/never in cash/)).toBeNull();
    expect(document.querySelector("[data-item-protected-line]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Buyer protection" })).toBeNull();
  });

  it("three photos: one full-width track, a counter and dots that follow the swipe, and a tap opens the full-screen viewer", async () => {
    state.photos = [0, 1, 2].map((i) => ({ id: `p${i}`, item_id: ID, storage_path: `a/${i}.jpg`, position: i }));
    open();
    const track = await screen.findByRole("group", { name: "Photos of Oak Rocking Chair" });
    expect(within(track).getAllByRole("img")).toHaveLength(3);
    expect(screen.getByText("1/3")).toBeInTheDocument();
    expect(document.querySelectorAll("[data-gallery-dots] > button")).toHaveLength(3);
    // A swipe to the second photo moves the counter and the active dot.
    Object.defineProperty(track, "clientWidth", { configurable: true, value: 300 });
    track.scrollLeft = 300;
    fireEvent.scroll(track);
    expect(screen.getByText("2/3")).toBeInTheDocument();
    expect(document.querySelectorAll("[data-gallery-dots] > button")[1]).toHaveAttribute("data-dot-active");
    // F060 (UI audit 11-09): each dot is a button that shows its photo (the way back to photo 1 with a mouse).
    // @mutate src/components/declutter/DeclutterGallery.tsx |  onClick={() => go(i)} /> |  />
    const dots = document.querySelector("[data-gallery-dots]") as HTMLElement;
    fireEvent.click(within(dots).getByRole("button", { name: "Show photo 1 of 3" }));
    expect(screen.getByText("1/3")).toBeInTheDocument();
    expect(within(dots).getByRole("button", { name: "Show photo 1 of 3" })).toHaveAttribute("aria-current", "true");
    fireEvent.click(within(dots).getByRole("button", { name: "Show photo 2 of 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Open photo 2 of 3 full screen" }));
    expect(await screen.findByRole("dialog", { name: "Photo viewer" })).toBeInTheDocument();
  });

  // D5 (Cowork audit 2026-10-20; HELPR-DESIGN-SPEC): an item's condition is a
  // word chip, never stars. Stars only ever mean a person's rating. The class:
  // no star icon and no "N stars" text in the price-and-condition block, and no
  // screen in src writes a condition as "N stars".
  // @mutate src/components/declutter/DeclutterItemView.tsx | <ConditionChip stars={it.condition_stars} /> | <span aria-label="4 of 5 stars"><svg className="lucide-star" /></span>
  // Audit #47 (2026-10-21): each fact once, one heading style. The condition is the chip only (no Details row
  // repeating it); owner mockup 11-01: the title is painted once at every width, in the item column beside Save and
  // Share, and the header's h1 is for screen readers only (hidesTitle); Questions is a sentence-case head.
  // @mutate src/components/declutter/DeclutterItemView.tsx |       hidesTitle\n |
  // @mutate src/components/PageHeader.tsx | ${hidesTitle ? " sr-only" : phoneHidesTitle | ${hidesTitle ? "" : phoneHidesTitle
  // @mutate src/components/declutter/DeclutterQuestions.tsx | <h2 id="declutter-questions" className="text-base font-semibold"> | <h2 id="declutter-questions" className="text-ds-13 font-semibold uppercase tracking-wider text-muted-foreground">
  it("audit #47: the condition is said once, the title once per width, and Questions is a sentence-case head", async () => {
    open();
    await screen.findByRole("region", { name: "Price and condition" });
    expect(screen.getAllByText(/Lightly used/).length).toBe(1);
    const title = document.querySelector("[aria-label='Price and condition'] h2")!;
    expect(title.textContent).toBe("Oak Rocking Chair");
    expect(title.className.split(/\s+/)).not.toContain("lg:sr-only");
    expect(title.parentElement!.querySelector("[data-item-save-share]")).not.toBeNull();
    // The header's h1 is not painted at any width (the page paints the title once, here).
    expect(document.querySelector("h1")).toHaveAttribute("data-hides-title");
    const q = await screen.findByRole("heading", { name: /^Questions/ });
    expect(q.className.split(/\s+/)).not.toContain("uppercase");
  });

  it("A3-48 + V-215 (owner 2026-12-11): one line with this item's delivery price, the list behind a link with its size marked, never an all-in total; never on a free item or your own", async () => {
    // @mutate src/components/declutter/DeclutterItemView.tsx | askSignal={offerAsk} footer={deliveredLine} /> | askSignal={offerAsk} />
    // @mutate src/components/declutter/DeclutterOfferPanel.tsx |       {footer}\n |
    // @mutate src/components/declutter/DeliveryEstimateLine.tsx |         <DeliveryPriceList quote={null} size={size} /> |         <DeliveryPriceList quote={null} />
    // @mutate src/components/declutter/DeliveryPriceList.tsx |           const mine = (quote?.size ?? size) === r.size; |           const mine = quote?.size === r.size;
    // A $40 large chair: "for $50" (its own delivery price), not "$70.20" (which was Buy now
    // plus the delivery floor).
    const first = open();
    const line = await waitFor(() => {
      const el = document.querySelector("[data-item-delivered]");
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    // Owner mockup 11-01: the line sits under the two buttons, inside their card.
    expect(line.querySelector("p")?.textContent).toBe("Want it delivered? Ask for a local Helpr at checkout, $50.");
    const rows = [...line.querySelectorAll("[data-delivery-size]")].map((r) => r.textContent);
    expect(rows).toEqual([
      "Small or medium (fits in a car)$5",
      "Large (needs a truck)$50",
      "Extra large (truck and two people)$50",
    ]);
    expect(line.querySelector("[aria-current='true']")?.getAttribute("data-delivery-size")).toBe("large");
    expect(line.textContent).not.toContain("$70.20");
    expect(line.closest("[aria-label='Buy or make an offer']")).not.toBeNull();
    expect(line.textContent).not.toMatch(/fee|%|¢/i);
    first.unmount();
    state.item = { ...ITEM, price_cents: 0, current_price_cents: 0 };
    const second = open();
    await screen.findByRole("region", { name: "Price and condition" });
    expect(document.querySelector("[data-item-delivered]")).toBeNull();
    second.unmount();
    state.item = { ...ITEM, seller_id: "u1" };
    open();
    await screen.findByRole("region", { name: "Price and condition" });
    expect(document.querySelector("[data-item-delivered]")).toBeNull();
  });

  // Audit DC-7: the seller's own item page used the buyer's words ("after you pay") and said "About 52 mi away".
  // @mutate src/components/declutter/DeclutterItemView.tsx |   const away = ownListing ? null : milesLabel( |   const away = milesLabel(
  // @mutate src/components/declutter/DeclutterItemView.tsx |             isSeller={isSeller}\n            showAddressNote | isSeller={false}\n            showAddressNote
  it("the seller's own page: no distance, and owner words about the address (DC-7)", async () => {
    state.geo = { status: "ready", lat: 30.0, lng: -90.0, approximate: false };
    const buyer = open();
    await screen.findByRole("region", { name: "Price and condition" });
    expect(document.querySelector("[data-item-where]")?.textContent).toMatch(/mi away/);
    // DEC-060 (Q4-44): the pickup block draws once the ways are read.
    await waitFor(() => expect(document.querySelector("[data-item-address-note]")?.textContent).toBe("Exact address after you pay"));
    buyer.unmount();
    state.item = { ...ITEM, seller_id: "u1" };
    open();
    await screen.findByRole("region", { name: "Price and condition" });
    expect(document.querySelector("[data-item-where]")?.textContent).not.toMatch(/mi away|miles?/);
    await waitFor(() => expect(document.querySelector("[data-item-address-note]")?.textContent).toBe("Buyers see your exact address only after they pay"));
    expect(document.body.textContent).not.toMatch(/after you pay/);
    state.geo = { status: "idle" };
  });

  // Audit 11-10 F359d: the giver of a free item reads who sees the address in giver words, not "buyers ... picked".
  // @mutate src/components/declutter/ItemPickupBlock.tsx | free ? t("pb.noteFreeSeller") : t("pb.noteSeller") | free ? t("pb.noteSeller") : t("pb.noteSeller")
  it("F359d: the giver's own free item says they'll see the address once you pick them", async () => {
    state.item = { ...ITEM, seller_id: "u1", price_cents: 0, current_price_cents: 0 };
    open();
    await waitFor(() => expect(document.querySelector("[data-item-address-note]")?.textContent).toBe("They'll see your exact address only once you pick them"));
  });

  // FTU-1763 review (fix queue 1203 Q4-80): once the giver picked someone (the item is 'reserved', no time booked yet),
  // the page says who and until when they can choose a time, and drops "they'll see your exact address only once you
  // pick them", which no longer fits.
  // @mutate src/components/declutter/DeclutterItemView.tsx | showAddressNote={forSale && !boughtByMe && !(isSeller && free && it.status !== "live")} | showAddressNote={forSale && !boughtByMe}
  // @mutate src/components/declutter/DeclutterItemView.tsx | (it.status === "sold" \|\| it.status === "reserved") && <Suspense | it.status === "sold" && <Suspense
  it("FTU-1763: the giver's reserved free item names who they picked and hides the before-the-pick address note", async () => {
    // The choose-by time is fixed (Sat 12/12 10 AM CT); pin "now" two days before it so the line keeps its date form
    // instead of turning into "Today" at midnight on 12/12. Only Date is faked: findBy/waitFor keep real timers.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
    state.item = { ...ITEM, seller_id: "u1", price_cents: 0, current_price_cents: 0, status: "reserved" };
    // The time is Sat Dec 12: pin "today" so the label never reads "Tomorrow" on Fri Dec 11 (DEC-405 one style).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T18:00:00Z"));
    try {
    open();
    expect(await screen.findByText("You picked Eli.")).toBeInTheDocument();
    expect(document.querySelector("[data-free-picked-choose-by]")?.textContent).toMatch(/^Eli has until Sat,? Dec 12, 10 AM to choose a pickup time\.$/);
    } finally { vi.useRealTimers(); }
    expect(screen.getByRole("link", { name: "See it in Selling" }).getAttribute("href")).toBe("/declutter?tab=selling&status=waiting");
    await waitFor(() => expect(document.querySelector("[data-item-pickup-block] [data-pickup-ways] li")).not.toBeNull());
    expect(document.querySelector("[data-item-address-note]")).toBeNull();
    expect(document.body.textContent).not.toMatch(/only once you pick them/);
  });

  // Deep audit #23: a free item is claimed, never offered on; its page must not end with "Make an offer".
  // @mutate src/components/declutter/DeclutterItemView.tsx | canAsk={!!user && canAct && !preview} preview={preview} free={free} onMakeOffer={ | canAsk={!!user && canAct && !preview} preview={preview} onMakeOffer={
  it("a free item's page never says 'Make an offer'; a priced one keeps the line", async () => {
    state.item = { ...ITEM, price_cents: 0, current_price_cents: 0 };
    const free = open();
    await screen.findByRole("region", { name: "Price and condition" });
    expect(await screen.findByText(/Public: everyone sees your question and the answer/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Make (an )?offer/);
    free.unmount();
    state.item = { ...ITEM };
    open();
    expect((await screen.findByText(/Want to make a deal\?/)).textContent).toMatch(/Want to make a deal\? Make offer\.$/);
  });

  // App audit 11-23 DB3: an offers-off listing said "The seller isn't taking offers" in the panel, then "Want to make a
  // deal? Make an offer." under Questions. An offers-off listing never mentions offers (AUD31-68).
  // @mutate src/components/declutter/DeclutterQuestions.tsx | {free \|\| !offers ? null : onMakeOffer | {free ? null : onMakeOffer
  // @mutate src/components/declutter/DeclutterItemView.tsx |  offers={!!user && it.accepts_offers !== false && it.status === "live"} guest={!user} listingDown= |  guest={!user} listingDown=
  it("DB3: an offers-off listing's Questions hint never says Make an offer", async () => {
    state.item = { ...ITEM, accepts_offers: false };
    open();
    expect(await screen.findByText(/Public: everyone sees your question and the answer/)).toBeInTheDocument();
    expect(document.querySelector("[data-question-make-offer]")).toBeNull();
    expect(screen.queryByText(/Want to make a deal\?/)).toBeNull();
  });

  // AUD31-15: the hint's "Make an offer" was plain words; it opens the offer box, as the panel's own button does.
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx |     if (askSignal === 0 \|\| offersOff \|\| item.status !== "live" \|\| underAge) return; |     return;
  // @mutate src/components/declutter/DeclutterItemView.tsx | onMakeOffer={() => setOfferAsk((n) => n + 1)} | onMakeOffer={() => undefined}
  it("the Questions hint's Make an offer opens the offer box", async () => {
    state.item = { ...ITEM };
    const { container } = open();
    const hint = await waitFor(() => {
      const b = container.querySelector<HTMLButtonElement>("[data-question-make-offer]");
      expect(b).not.toBeNull();
      return b!;
    });
    const panelButton = () => within(screen.getByRole("region", { name: "Buy or make an offer" })).getByRole("button", { name: "Make offer" });
    await waitFor(() => expect(panelButton()).toBeEnabled());
    expect(panelButton()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(hint);
    await waitFor(() => expect(panelButton()).toHaveAttribute("aria-expanded", "true"));
  });

  it("one filled button on a buyer's item page: Buy now (Ask is an outline beside its question box)", async () => {
    // @mutate src/components/declutter/DeclutterQuestions.tsx | <Button type="submit" variant="outline" className="h-auto shrink-0" | <Button type="submit" className="h-auto shrink-0"
    // Counted by the filled class inside the page (jsdom draws no CSS; the 375/1440 WebKit shots measured the same:
    // ~/.lh-shots/declutter-audit-1028/measure-*.json "primaries"). Owner pick 1 (11-08): the sticky bar is the one place
    // Buy now shows (in the page at this width, fixed on a phone), never a second copy.
    state.item = { ...ITEM };
    const { container } = open();
    await screen.findByRole("button", { name: /^Buy now/ });
    await screen.findByRole("button", { name: "Ask" });
    const filled = [...container.querySelectorAll("button.btn-grad-primary, a.btn-grad-primary")].map((b) => (b.textContent ?? "").trim());
    expect(filled.length, JSON.stringify(filled)).toBe(1);
    expect(filled[0]).toBe("Buy now");
  });

  // Owner 11-07 (lead: no new messaging path; Declutter has no messaging before a sale): asking the seller focuses the
  // public Questions box on the same page. Owner pick 1 (11-08): that Message button moved to the seller row.
  // @mutate src/components/declutter/DeclutterItemView.tsx |     box?.focus({ preventScroll: true }); |     void box;
  // @mutate src/components/declutter/DeclutterSellerCard.tsx |   return <div data-seller-row="" className="flex items-center gap-2">{link}{action}</div>; |   return link;
  it("owner pick 1 (11-08): Message sits on the seller row and focuses the public Questions box", async () => {
    state.item = { ...ITEM };
    open();
    const ask = await screen.findByRole("button", { name: "Ask the seller a question" });
    expect(ask.closest("[data-seller-row]")).not.toBeNull();
    // FTU-0471 FTU-0771 FTU-1051 FTU-1764 (Q3-44): a sighted buyer sees a question bubble and the word "Ask", never a
    // bare chat bubble that reads as a private message.
    expect(ask.textContent).toBe("Ask");
    expect(ask.querySelector("svg.lucide-message-circle-question")).not.toBeNull();
    expect(ask.querySelector("svg.lucide-message-circle")).toBeNull();
    expect(ask.closest("a")).toBeNull();
    expect(ask.closest("[data-declutter-buybar]")).toBeNull();
    await screen.findByRole("button", { name: "Ask" });
    fireEvent.click(ask);
    expect(document.activeElement?.id).toBe("declutter-question");
  });

  it("D5: the condition is a word chip ('Lightly used'), never stars", async () => {
    open();
    const block = await screen.findByRole("region", { name: "Price and condition" });
    const chip = block.querySelector("[data-condition-chip]");
    expect(chip?.textContent).toBe("Condition: Lightly used");
    expect(block.querySelector("svg.lucide-star")).toBeNull();
    expect(block.textContent).not.toMatch(/\bstars?\b/i);
    const { readFileSync } = await import("node:fs");
    const { walkSource, readSource } = await import("@/test/helpers/walkSource");
    const { blankComments } = await import("@/test/helpers/blankNonCode");
    const { join, resolve } = await import("node:path");
    const files = walkSource([join(resolve(__dirname, "..", "..", ".."), "src")]).filter((f) => /\.tsx$/.test(f) && !/\.test\.tsx$/.test(f));
    expect(files.length).toBeGreaterThan(500);
    const starred = files.filter((f) => /\}\s*stars:|\$\{\w+\} stars:|\bConditionStars\b/.test(blankComments(readSource(f) ?? readFileSync(f, "utf8"))));
    expect(starred).toEqual([]);
  });

  it("no photos: the category tint, never a blank box, and no dots", async () => {
    open();
    await screen.findByRole("heading", { name: "Oak Rocking Chair", level: 2 });
    expect(document.querySelector("[data-gallery-empty] [data-photo-placeholder]")).not.toBeNull();
    expect(document.querySelector("[data-gallery-dots]")).toBeNull();
  });

  it("Q2265 seller card: what buyers said most, from visible reviews; nothing when no review has a tag", async () => {
    // @mutate src/components/declutter/DeclutterSellerCard.tsx | {top.length > 0 && ( | {false && (
    state.tags = [["as_described", "easy_pickup"], ["as_described"], []];
    const { unmount } = open();
    await waitFor(() => expect(document.querySelector("[data-seller-tags]")?.textContent).toBe("2 said As described · 1 said Easy pickup"));
    unmount();
    state.tags = [[], []];
    open();
    expect(await screen.findByText("Dana R.")).toBeInTheDocument();
    expect(document.querySelector("[data-seller-tags]")).toBeNull();
  });

  it("seller card: First L., stars and Member since (owner 11-20); a seller with no reviews shows no stars and no 'No reviews yet'", async () => {
    const { unmount } = open();
    expect(await screen.findByText("Dana R.")).toBeInTheDocument();
    expect(screen.getByText("Member since Mar 2025")).toBeInTheDocument();
    expect(document.querySelector("[data-seller-rating]")?.textContent).toContain("12 reviews");
    expect(screen.getByRole("link", { name: /^See the seller,\s*Dana R\./ })).toHaveAttribute("href", "/user/u2?from=declutter");
    // F359d (owner 11-11): the completed pickup count, words and number only.
    expect((await vi.waitFor(() => document.querySelector("[data-seller-pickups]")!))?.textContent).toBe("7 handovers");
    unmount();
    state.rating = { avg: 0, count: 0 };
    state.pickups = 0;
    open();
    expect(await screen.findByText("Dana R.")).toBeInTheDocument();
    expect(document.querySelector("[data-seller-rating]")).toBeNull();
    // No pickups yet: no line at all (never "0 pickups").
    expect(document.querySelector("[data-seller-pickups]")).toBeNull();
    expect(screen.queryByText(/^\d+ (pickups?|handovers?)$/)).toBeNull();
    expect(screen.queryByText(/No reviews yet/)).toBeNull();
    // Messages open after checkout: the one pre-purchase ask button (named "Ask the seller a question" since DEC-075, Q3-44) (owner pick 1, 11-08) is a button that
    // opens the PUBLIC Questions box, never a link into private messages.
    expect(screen.getAllByRole("button", { name: /message|ask the seller/i }).map((b) => b.getAttribute("aria-label"))).toEqual(["Ask the seller a question"]);
    expect(screen.queryByRole("link", { name: /message/i })).toBeNull();
  });

  it("the seller card's read never shows another person's row (get_safe_profiles also answers profile ids)", async () => {
    const real = (api as unknown as { fetchSellerCardReal: typeof api.fetchSellerCard }).fetchSellerCardReal;
    state.safeRows = [{ user_id: "someone-else", profile_id: "u2", full_name: "Wrong Person", avatar_url: null, created_at: null }];
    expect(await real("u2")).toBeNull();
    state.safeRows = [{ user_id: "u2", profile_id: "x", full_name: "Dana Robichaux", avatar_url: "https://a/b.jpg", created_at: "2025-03-10T12:00:00Z" }];
    expect(await real("u2")).toEqual({ name: "Dana Robichaux", avatarUrl: "https://a/b.jpg", joinedAt: "2025-03-10T12:00:00Z" });
  });

  it("Share sends the item's own link, title and price", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Share this item" }));
    await waitFor(() => expect(shared).toHaveLength(1));
    expect(shared[0]).toMatchObject({ title: "Oak rocking chair", url: `https://www.louisianahelpr.com/declutter/item/${ID}` });
    // Audit 11-30 #42 (owner 11-30): the share text carries the buyer's ONE price, fee included ($42.70 for a $40 item).
    expect((shared[0] as { text: string }).text).toContain("$42.70");
  });

  // Owner pick 1 (11-08): on a phone Make offer and Buy now ride in ONE bar fixed on the bottom edge, from the first
  // screen (no inline copy above it, no wait for the buttons to scroll away), and the dock steps aside.
  // @mutate src/components/ui/StickyActionBar.tsx |   useDockYield(active && phone); |   useDockYield(false);
  // @mutate src/components/ui/StickyActionBar.tsx |   if (!phone) { |   if (true) {
  it("phone: Make offer and Buy now ride in one bar on the bottom edge from the first screen, and the dock steps aside", async () => {
    const real = window.matchMedia;
    window.matchMedia = ((query: string) => ({ ...real(query), matches: query.includes("max-width: 639px") })) as typeof window.matchMedia;
    try {
      const { container } = open();
      const bar = await waitFor(() => {
        const el = document.body.querySelector("[data-declutter-buybar]") as HTMLElement | null;
        expect(el).not.toBeNull();
        return el as HTMLElement;
      });
      expect(bar.className).toContain("bottom-0");
      expect(bar.className).toContain("fixed");
      // Portaled to <body>: outside the page, so no transformed ancestor places it.
      expect(container.contains(bar)).toBe(false);
      await waitFor(() => expect(document.documentElement.classList.contains("dock-yield")).toBe(true));
      expect(within(bar).getByRole("button", { name: "Buy now" })).toBeInTheDocument();
      expect(within(bar).getByRole("button", { name: "Make offer" })).toBeInTheDocument();
      // ONE set of buttons: none left in the page.
      expect(screen.getAllByRole("button", { name: "Buy now" })).toHaveLength(1);
    } finally {
      window.matchMedia = real;
    }
  });
  // Q2560 (Auditor 1, audit 1102a) + M3 (iOS audit 11-16): a free item's Ask for it rides in the SAME bar as a paid
  // item's buttons, from the first screen, on every phone height. It used to appear only once the in-page button left
  // the screen, so a 17 Pro kept the dock over the card's "nothing is charged" line while an SE got the bar.
  // @mutate src/components/declutter/DeclutterFreeClaim.tsx |       <StickyActionBar label={t("free.askAria")} data-declutter-askbar="" spacer={false}> |       <StickyActionBar label={t("free.askAria")} data-declutter-askbar="" spacer={false} active={false}>
  it("phone: a free item's Ask for it rides in the bottom bar from the first screen, with the IntersectionObserver saying it is on screen (M3)", async () => {
    // The in-page button's spot is fully on screen (the 17 Pro case): the bar must still be the one place it is drawn.
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private cb: (e: { isIntersecting: boolean; intersectionRatio: number }[]) => void) {}
        observe() { this.cb([{ isIntersecting: true, intersectionRatio: 1 }]); }
        disconnect() {}
      },
    );
    const real = window.matchMedia;
    window.matchMedia = ((query: string) => ({ ...real(query), matches: query.includes("max-width: 639px") })) as typeof window.matchMedia;
    state.item = { ...ITEM, price_cents: 0, current_price_cents: 0 };
    try {
      const { container } = open();
      const bar = await waitFor(() => {
        const el = document.body.querySelector("[data-declutter-askbar]") as HTMLElement | null;
        expect(el).not.toBeNull();
        return el as HTMLElement;
      });
      expect(bar.className).toContain("fixed");
      expect(bar.className).toContain("bottom-0");
      expect(container.contains(bar)).toBe(false);
      expect(within(bar).getByRole("button", { name: "Ask for it" })).toBeInTheDocument();
      // ONE Ask for it: none left in the page under the dock.
      expect(screen.getAllByRole("button", { name: "Ask for it" })).toHaveLength(1);
      await waitFor(() => expect(document.documentElement.classList.contains("dock-yield")).toBe(true));
      // The card's caption stays in the page, above the page's bottom clearance.
      expect(container.querySelector("[data-free-ask-note]")).not.toBeNull();
      expect(document.body.querySelector("[data-declutter-buybar]")).toBeNull();
    } finally {
      window.matchMedia = real;
    }
  });

  it("More from this seller and Similar items: rows of the Browse card, never the member's own items, an empty row left out", async () => {
    const row = (n: number, extra: object) => ({ ...ITEM, id: `0f0e0d0c-0b0a-4908-8706-0504030201${String(n).padStart(2, "0")}`, title: `Thing ${n}`, ...extra });
    state.more = [row(1, {}), row(2, {})];
    state.similar = [row(3, { seller_id: "u3" }), row(4, { seller_id: "u1", title: "My own lamp" })];
    const { unmount } = open();
    const more = await screen.findByRole("region", { name: "More from this seller" });
    expect(within(more).getAllByRole("link")).toHaveLength(2);
    expect(more.querySelectorAll("[data-item-card]")).toHaveLength(2);
    // Q2572 (audit 1102a): the cards snap to their start, so the scroller's snap line (scroll-padding) must equal its
    // padding, or the first card snaps off the page gutter (x 8 at 375). jsdom draws no layout: the two classes are read.
    // @mutate src/components/declutter/DeclutterItemRows.tsx | flex snap-x scroll-px-3 gap-3 | flex snap-x gap-3
    for (const scroller of document.querySelectorAll("[data-item-row-scroller]")) {
      const cls = scroller.className.split(/\s+/);
      if (cls.includes("snap-x")) expect(cls).toEqual(expect.arrayContaining(["px-3", "scroll-px-3"]));
    }
    expect(document.querySelectorAll("[data-item-row-scroller]").length).toBeGreaterThan(1);
    const similar = screen.getByRole("region", { name: "More from this category" });
    expect(within(similar).getByText("Thing 3")).toBeInTheDocument();
    expect(screen.queryByText("My own lamp")).toBeNull();
    unmount();
    state.more = [];
    open();
    await screen.findByRole("region", { name: "More from this category" });
    expect(screen.queryByRole("region", { name: "More from this seller" })).toBeNull();
  });

  // Q2579 (audit 1102a): on the seller's own TAKEN-DOWN listing an unanswered question asked for an answer ("waiting for
  // your answer" + a primary Answer) though no buyer can see the listing. It says "relist it to answer", no button;
  // the same question on the live listing still asks.
  // @mutate src/components/declutter/DeclutterItemView.tsx | listingDown={it.status === "withdrawn"} closed= | closed=
  // @mutate src/components/declutter/DeclutterQuestions.tsx | onAnswer={isSeller && !listingDown && !closed ? () => setAnswering(q) : null} | onAnswer={isSeller && !closed ? () => setAnswering(q) : null}
  it("Q2579: the seller's own taken-down listing never asks them to answer a question", async () => {
    const asked = { id: "q9", item_id: ITEM.id, question: "Is it still here?", answer: null, created_at: new Date().toISOString(), answered_at: null };
    state.questions = [asked];
    state.item = { ...ITEM, seller_id: "u1", status: "withdrawn" };
    const { unmount } = open();
    expect(await screen.findByText(/· relist it to answer$/)).toBeInTheDocument();
    expect(screen.queryByText(/waiting for your answer/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();
    unmount();
    state.item = { ...ITEM, seller_id: "u1", status: "live" };
    open();
    expect(await screen.findByText(/· waiting for your answer$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Answer" })).toBeInTheDocument();
  });

  it("the seller's own item page shows no rows", async () => {
    state.item = { ...ITEM, seller_id: "u1" };
    state.more = [{ ...ITEM, id: "x", seller_id: "u9", title: "Other thing" }];
    state.similar = [{ ...ITEM, id: "y", seller_id: "u9", title: "Similar thing" }];
    open();
    await screen.findByRole("heading", { name: "Oak Rocking Chair", level: 2 });
    // Give the row reads time to land (they would within a tick) before saying they are absent.
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByRole("status", { name: "Loading more items" })).toBeNull();
    expect(screen.queryByText("Other thing")).toBeNull();
    expect(screen.queryByText("Similar thing")).toBeNull();
  });

  it("the row reads: this seller's other live items, and other sellers' live items in the same category", async () => {
    const r = api as unknown as Record<string, (...a: string[]) => Promise<unknown>>;
    await r.fetchSellerItemsReal("u2", ID);
    expect(calls).toEqual(expect.arrayContaining([["from", ["declutter_items"]], ["eq", ["seller_id", "u2"]], ["in", ["status", ["live", "reserved"]]], ["neq", ["id", ID]]]));
    calls.length = 0;
    await r.fetchSimilarItemsReal("furniture", ID, "u2");
    expect(calls).toEqual(expect.arrayContaining([["eq", ["category", "furniture"]], ["in", ["status", ["live", "reserved"]]], ["neq", ["id", ID]], ["neq", ["seller_id", "u2"]]]));
  });
  it("phone header: back + share + heart only (the h1 stays for screen readers), the full title under the price", async () => {
    open();
    expect((await screen.findAllByRole("heading", { name: "Oak Rocking Chair", level: 1 }))[0]).toHaveAttribute("data-phone-hides-title");
    expect(screen.getByRole("heading", { name: "Oak Rocking Chair", level: 2 })).toBeInTheDocument();
  });

  it("PageHeader / ProfileTabHeader: phoneHidesTitle hides the h1 below sm only; without it nothing changes", () => {
    const { unmount } = render(<MemoryRouter><ProfileTabHeader title="A long item title" backTo="/declutter" phoneHidesTitle /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "A long item title" }).className).toMatch(/(^|\s)max-sm:sr-only(\s|$)/);
    unmount();
    render(<MemoryRouter><PageHeader title="Plain title" /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Plain title" }).className).not.toMatch(/sr-only/);
    cleanup();
    // Owner mockup 11-01: hidesTitle keeps the h1 for screen readers at EVERY width.
    render(<MemoryRouter><ProfileTabHeader title="Item title" backTo="/declutter" phoneHidesTitle hidesTitle /></MemoryRouter>);
    const h = screen.getByRole("heading", { name: "Item title" }).className.split(/\s+/);
    expect(h).toContain("sr-only");
    expect(h).not.toContain("max-sm:sr-only");
  });

  it("DA-9: the item page asks for a pinned title row, so back, share and heart stay on screen as it scrolls", async () => {
    open();
    await screen.findAllByRole("heading", { name: "Oak Rocking Chair", level: 1 });
    expect(screen.getByRole("main")).toHaveAttribute("data-sticky-header");
  });

  it("DA-9: the real AppPage's stickyHeader pins the row (back + actions + the scrolled title) and turns off the title-only bar", async () => {
    const { default: RealAppPage } = await vi.importActual<typeof import("@/components/AppPage")>("@/components/AppPage");
    const actions = <button type="button" aria-label="Save this item">h</button>;
    const { container, unmount } = render(<MemoryRouter><RealAppPage title="Blue mug" phoneHidesTitle stickyHeader titleActions={actions}><p>body</p></RealAppPage></MemoryRouter>);
    const scroller = container.querySelector("[data-app-page-scroll]");
    expect(scroller).toHaveAttribute("data-own-title-row");
    const row = container.querySelector(".sticky-title-row");
    expect(row?.className).toMatch(/(^|\s)sticky(\s|$)/);
    expect(row?.className).toMatch(/(^|\s)top-\[calc\(-1\*var\(--shell-gap\)\)\](\s|$)/);
    // The row's parent is the page body (everything below), so the row can stick past the header.
    expect(row?.parentElement?.contains(screen.getByText("body"))).toBe(true);
    expect(within(row as HTMLElement).getByRole("button", { name: "Go back" })).toBeInTheDocument();
    expect(within(row as HTMLElement).getByRole("button", { name: "Save this item" })).toBeInTheDocument();
    const name = row?.querySelector(".sticky-title-row-name");
    expect(name?.textContent).toBe("Blue mug");
    expect(name).toHaveAttribute("aria-hidden", "true");
    // AUD31-15: a long title takes two lines on the pinned row, never "Oak rocking ..." at 375.
    // @mutate src/components/PageHeader.tsx | sticky-title-row-name min-w-0 flex-1 line-clamp-2 break-words | sticky-title-row-name min-w-0 flex-1 truncate
    expect(name?.className).toMatch(/(^|\s)line-clamp-2(\s|$)/);
    expect(name?.className).not.toMatch(/(^|\s)truncate(\s|$)/);
    unmount();
    // Without it, every other AppPage is exactly as before.
    const plain = render(<MemoryRouter><RealAppPage title="Earnings"><p>body</p></RealAppPage></MemoryRouter>);
    expect(plain.container.querySelector("[data-own-title-row]")).toBeNull();
    expect(plain.container.querySelector(".sticky-title-row")).toBeNull();
    expect(plain.container.querySelector(".sticky-title-row-name")).toBeNull();
  });

  it("the real AppPage passes phoneHidesTitle down to the header", async () => {
    const { default: RealAppPage } = await vi.importActual<typeof import("@/components/AppPage")>("@/components/AppPage");
    render(<MemoryRouter><RealAppPage title="Real page title" phoneHidesTitle><p>body</p></RealAppPage></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Real page title" }).className).toMatch(/(^|\s)max-sm:sr-only(\s|$)/);
  });
  // Board 4 (2026-10-20): the price-drop line only from the real nightly rule
  // (src/lib/declutter/priceDrop.ts), and only "could ... as low as": the
  // seller's stop is private, so the page never promises a drop.
  it("board 4: an offers listing shows when it could next drop and how low; a fixed-price one shows nothing", async () => {
    // Live a minute ago: not yet eligible at the last run, so no "at its stop" doubt.
    state.item = { ...ITEM, current_price_cents: 3800, live_at: new Date(Date.now() - 60_000).toISOString() };
    state.drop = { sale_mode: "offers", last_price_drop_on: null };
    const first = open();
    // A row from before 20261028160637 (no drop_pct) keeps 5%, now to a whole dollar: $38 -> $36, which a buyer reads
    // fee included (DEC-043): $36 + $1.80 + 70c = $38.50.
    const banner = await screen.findByText(/Price may drop to \$38\.50 (this evening|tomorrow) at \d{1,2}:07 PM/);
    expect(banner.closest("[data-price-drop]")).not.toBeNull();
    expect(screen.queryByText(/Drops to/)).toBeNull();
    expect(screen.getByText(/can drop about 5% until it reaches a price the seller chose/)).toBeInTheDocument();
    first.unmount();
    // Owner 2026-10-28: the seller's own step is what the buyer is told.
    state.drop = { sale_mode: "offers", last_price_drop_on: null, drop_pct: 20 };
    const twenty = open();
    expect(await screen.findByText(/Price may drop to \$32\.20 (this evening|tomorrow)/)).toBeInTheDocument();
    expect(screen.getByText(/can drop about 20%/)).toBeInTheDocument();
    twenty.unmount();
    // Drops off: no line at all.
    state.drop = { sale_mode: "offers", last_price_drop_on: null, drop_pct: 0 };
    const offOpen = open();
    await screen.findByRole("heading", { name: "Oak Rocking Chair", level: 2 });
    expect(document.querySelector("[data-price-drop]")).toBeNull();
    offOpen.unmount();
    state.drop = { sale_mode: "fixed", last_price_drop_on: null };
    open();
    await screen.findByRole("heading", { name: "Oak Rocking Chair", level: 2 });
    expect(document.querySelector("[data-price-drop]")).toBeNull();
  });

  // Lead (2026-10-20): the seller reads about their own rule, never "the seller chose"; once they stop the drops
  // (board 158) their page stops saying "Could drop".
  it("seller: the drop line speaks to the seller, and hides once they stopped the drops", async () => {
    state.item = { ...ITEM, seller_id: "u1", current_price_cents: 3800, live_at: new Date(Date.now() - 60_000).toISOString() };
    state.drop = { sale_mode: "offers", last_price_drop_on: null };
    state.manage = { floor_price_cents: 3000, drops_stopped: false };
    const first = open();
    expect(await screen.findByText(/never goes below your lowest price/)).toBeInTheDocument();
    expect(screen.queryByText(/the seller chose/)).toBeNull();
    first.unmount();
    state.manage = { floor_price_cents: 3000, drops_stopped: true };
    state.reads = 0;
    open();
    await screen.findByText("Your listing is for sale");
    // All three reads (the drop rule, the seller's own stop, and the seller panel's drop-state read that DEC-073
    // added in Q5-09, 91e179da90) have landed before absence is judged.
    await waitFor(() => expect(state.reads).toBe(3));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(document.querySelector("[data-price-drop]")).toBeNull();
  });

  it("F359f: the owner's page shows the open trade offer for this listing with Accept / Decline; one for another listing does not show", async () => {
    state.item = { ...ITEM, seller_id: "u1", accepts_trades: true, live_at: new Date(Date.now() - 60_000).toISOString() };
    const trade = (id: string, itemId: string, offered: string) => ({ id, status: "open", respond_by: new Date(Date.now() + 47 * 3_600_000).toISOString(),
      created_at: "2026-11-10T00:00:00Z", item: { id: itemId, title: "Oak rocking chair", current_price_cents: 4000 },
      offered: { id: `o-${id}`, title: offered, current_price_cents: 2500 }, my_side: "seller", my_line_status: null, talk_order_id: null });
    state.trades = [trade("t-other", "elsewhere", "Desk lamp"), trade("t1", ID, "Bluetooth speaker")];
    open();
    await screen.findByText("Your listing is for sale");
    const card = await waitFor(() => {
      const el = document.querySelector('[data-trade-card="t1"]') as HTMLElement | null;
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(card.textContent).toContain("Trade offer");
    expect(card.textContent).toContain("Bluetooth speaker");
    expect(within(card).getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Say no" })).toBeInTheDocument();
    expect(document.querySelector('[data-trade-card="t-other"]')).toBeNull();
    expect(screen.queryByText("Desk lamp")).toBeNull();
  });

  it("seller: a lowest price at the price can't drop, so nothing is said about drops (owner 2026-10-30)", async () => {
    state.item = { ...ITEM, seller_id: "u1", current_price_cents: 3800, live_at: new Date(Date.now() - 60_000).toISOString() };
    state.drop = { sale_mode: "offers", last_price_drop_on: null, drop_pct: 5 };
    state.manage = { floor_price_cents: 3800, drops_stopped: false };
    state.reads = 0;
    open();
    await screen.findByText("Your listing is for sale");
    // The drop rule, the seller's stop and the seller panel's drop-state read (DEC-073, 91e179da90).
    await waitFor(() => expect(state.reads).toBe(3));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(document.querySelector("[data-price-drop]")).toBeNull();
  });

  it("See what buyers see: no seller controls or private reads, the buyer's words, and actions only say whose listing it is", async () => {
    state.item = { ...ITEM, seller_id: "u1", current_price_cents: 3800, title: "Oak dresser", live_at: new Date(Date.now() - 60_000).toISOString() };
    state.drop = { sale_mode: "offers", last_price_drop_on: null, drop_pct: 5 };
    state.manage = { floor_price_cents: 1234, drops_stopped: false };
    state.reads = 0;
    state.manageReads = 0;
    state.buys = 0;
    const first = open("?preview=buyer");
    await screen.findByText("This is what buyers see");
    // The way back is a 44px outline button, not a 16px text link (audit 1110 F333).
    const back = screen.getByRole("link", { name: "Back to your listing" });
    expect(back.className).toMatch(/\bh-11\b/);
    expect(back.className).not.toMatch(/\bunderline\b/);
    // Polish audit 11-27 #124: the banner is the page's first row, before the photos, one line (no notice card).
    // @mutate src/components/declutter/DeclutterItemView.tsx |       {preview && (\n        <div data-item-preview="" | {false && (\n        <div data-item-preview=""
    const banner = document.querySelector("[data-item-preview]") as HTMLElement;
    expect(banner?.contains(back)).toBe(true);
    const gallery = document.querySelector("[data-item-gallery-column]") as HTMLElement;
    expect(banner.compareDocumentPosition(gallery) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(banner.querySelector("[data-notice], [role=note]")).toBeNull();
    // The buyer's words and the buyer's actions.
    expect(document.querySelector("[data-item-address-note]")?.textContent).toBe("Exact address after you pay");
    expect(await screen.findByText(/until it reaches a price the seller chose/)).toBeInTheDocument();
    const buy = (await screen.findAllByRole("button", { name: /Buy now/ }))[0];
    // No seller panel, and the seller's private lowest price is never read or shown.
    expect(screen.queryByText("Your listing is for sale")).toBeNull();
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(state.manageReads).toBe(0);
    expect(document.body.textContent).not.toContain("$12.34");
    expect(document.body.textContent).not.toContain("1 Main St");
    // Pressing Buy only says whose listing it is: nothing reaches the checkout.
    fireEvent.click(buy);
    // After the click has had time to reach a checkout (vacuity 11-07: read at once, a click that got through still read 0).
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(state.buys).toBe(0);
    // Nor does it start the buy (its card step): the capture stops the click before the button's own handler.
    expect(document.querySelector("[data-card-step-title]")).toBeNull();
    // On the page itself: toast.info renders nothing in the app (toastPolicy), so a spy on it proved nothing.
    expect((await screen.findByText(/^This is your listing\./)).closest("[data-preview-note]")).toBeTruthy();
    // LEAD-PREVIEW-ASK (owner 2026-10-31): the Ask box shows, greyed out, saying how it works; nothing can be sent.
    // @mutate src/components/declutter/DeclutterItemView.tsx | canAsk={!!user && canAct && !preview} preview={preview} free={free} onMakeOffer={ | canAsk={!!user && canAct && !preview} free={free} onMakeOffer={
    const askBox = (await screen.findByText("Buyers ask here. You'll get a notice and answer from this page.")).closest("[data-preview-ask]")!;
    expect(askBox).toBeTruthy();
    expect(askBox.querySelector("input")).toBeDisabled();
    expect(within(askBox as HTMLElement).getByRole("button", { name: "Ask" })).toBeDisabled();
    // Not the seller: the same link is the ordinary page.
    first.unmount();
    state.item = { ...ITEM, seller_id: "someone-else", current_price_cents: 3800, live_at: new Date(Date.now() - 60_000).toISOString() };
    open("?preview=buyer");
    await screen.findAllByRole("button", { name: /Buy now/ });
    expect(screen.queryByText("This is what buyers see")).toBeNull();
  });

  // Board 4: "N more from <first name>. One pickup, one fee." is true because
  // declutter_start_checkout groups every cart line from one seller into one
  // order and charges declutter_buyer_fee_cents once. Only items that can still
  // be bought (live) count; none, no row.
  it("board 4: the bundle row counts the seller's other LIVE items by first name; only reserved ones, no row", async () => {
    state.more = [
      { ...ITEM, id: "a1", title: "Side table", status: "live" },
      { ...ITEM, id: "a2", title: "Lamp", status: "live" },
      { ...ITEM, id: "a3", title: "Rug", status: "reserved" },
    ];
    const first = open();
    // Owner mockup 11-01: folded into the seller card, one line.
    const row = await screen.findByText(/^2 more items · check out together, one pickup$/);
    expect(row).toHaveAttribute("data-bundle-line");
    expect(row.closest("[data-seller-card]")).not.toBeNull();
    first.unmount();
    // A full page of 12 (the read's limit) may hide more: "11+", never a short count.
    state.more = Array.from({ length: 12 }, (_, i) => ({ ...ITEM, id: `b${i}`, title: `Thing ${i}`, status: i === 0 ? "reserved" : "live" }));
    const full = open();
    expect(await screen.findByText(/^11\+ more items · /)).toBeInTheDocument();
    full.unmount();
    // F120 (UI audit 11-09): with the seller's real count in, the card says it ("254 more items"), never "12+".
    // @mutate src/components/declutter/DeclutterBundleRow.tsx |   return { count: counted ? total.data! : buyable.length, capped, firstName, |   return { count: buyable.length, capped: full, firstName,
    state.liveCount = 254;
    const counted = open();
    expect(await screen.findByText(/^254 more items · /)).toBeInTheDocument();
    counted.unmount();
    state.more = [{ ...ITEM, id: "a3", title: "Rug", status: "reserved" }];
    open();
    await screen.findByRole("heading", { name: "Oak Rocking Chair", level: 2 });
    await screen.findByText("More from this seller");
    expect(document.querySelector("[data-bundle-line]")).toBeNull();
  });

  // Audit BUY-3: on an item the seller offers only delivered, "Buy now · $42.70 total" was a figure nobody can pay
  // (the line above said "Or from $X delivered") and the bundle row promised "one pickup".
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx |   if (way !== "none") return | if (true) return
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx |         addCents={deliveryPriceCents([size])} |         addCents={0}
  // @mutate src/components/declutter/DeclutterBundleRow.tsx |   const pickup = noDeliveryWay(ways.data) !== "none"; |   const pickup = true;
  it("BUY-3: a delivery-only item's Buy now names the least it costs delivered, and the bundle row promises no pickup", async () => {
    const { buyNowTotalCents } = await import("@/lib/declutter/money");
    const { deliveryPriceCents } = await import("@/lib/declutter/delivery");
    const { formatPrice } = await import("@/lib/declutter/distance");
    const delivered = formatPrice(buyNowTotalCents(4000) + deliveryPriceCents(["large"]));
    expect(delivered).not.toBe("$42.70");
    state.item = { ...ITEM, live_at: new Date(Date.now() - 60_000).toISOString() };
    state.more = [{ ...ITEM, id: "a1", title: "Side table", status: "live" }];
    state.handovers = ["delivery"];
    const first = open();
    expect((await screen.findAllByRole("button", { name: `Buy now · from ${delivered} delivered` })).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /\$42\.70 total/ })).toBeNull();
    // A3-48: the page's delivery block is the size list (this large item marked), not a second total.
    expect(document.querySelector("[data-item-delivered] [aria-current='true']")?.getAttribute("data-delivery-size")).toBe("large");
    const row = await screen.findByText(/^1 more item · check out together, one payment$/);
    expect(row.textContent).not.toMatch(/pickup/);
    first.unmount();
    // A seller who offers the porch too: the pickup total and "one pickup" as before.
    state.handovers = ["porch", "delivery"];
    open();
    expect((await screen.findAllByRole("button", { name: "Buy now" })).length).toBeGreaterThan(0);
    expect(await screen.findByText(/^1 more item · check out together, one pickup$/)).toBeInTheDocument();
  });

  // BUY-16 (audit 10-30, High; owner 10-30: guests see item pages, sign up to buy or offer, no seller full name).
  // @mutate src/components/declutter/declutterUi.tsx |   if (!user) return <DeclutterGuestGate skeleton={skeleton}>{children}</DeclutterGuestGate>; |
  // @mutate src/components/declutter/DeclutterItemView.tsx |     {canAct && !user && !signedOutOwner && <DeclutterGuestJoin free={free} offers={it.accepts_offers !== false} reserved={it.status === "reserved"} trades={!free && it.accepts_trades === true} footer={deliveredLine} />} |
  // @mutate src/components/declutter/DeclutterItemView.tsx | <DeclutterGuestJoin free={free} offers={it.accepts_offers !== false} reserved={it.status === "reserved"} trades={!free && it.accepts_trades === true} footer={deliveredLine} /> | <DeclutterGuestJoin free={free} reserved={it.status === "reserved"} trades={!free && it.accepts_trades === true} footer={deliveredLine} />
  // @mutate src/components/declutter/DeclutterGuest.tsx |         {!free && offers && ( |         {!free && (
  // @mutate src/components/declutter/DeclutterGuest.tsx |             <GuestBrand />\n          </div>\n        )} |           </div>\n        )}
  // @mutate src/components/declutter/DeclutterItemView.tsx |           {!isSeller && user && (\n            <DeclutterSellerCard |           {!isSeller && (\n            <DeclutterSellerCard
  // @mutate src/components/declutter/DeclutterGuest.tsx |   if (failed \|\| open?.has("declutter")) return <><DeclutterGuestTopBar />{children}</>; |   return <><DeclutterGuestTopBar />{children}</>;
  // @mutate src/components/declutter/DeclutterItemView.tsx |           {!user && <DeclutterGuestSeller itemId={it.id} free={free} />} |
  // @mutate src/lib/declutter/browseReads.ts |   const res = await supabase.rpc("declutter_guest_seller_card", { p_item_id: itemId }); |   const res = await supabase.rpc("get_safe_profiles", { user_ids: [itemId] });
  // F227/F319 (owner 11-11): the guest card is "Dana R." and the rating, and nothing else (no photo, no link).
  // Polish audit 11-27 #128 (owner 11-20: Declutter has no ID check): no "ID checked" badge, even when the server says so.
  // @mutate src/components/declutter/DeclutterGuest.tsx |         {since && <span data-guest-seller-since="" | <span data-guest-seller-id="">ID checked</span>{since && <span data-guest-seller-since=""
  // @mutate src/components/declutter/DeclutterGuest.tsx |         {c.avg !== null && c.count > 0 && ( |         {false && (
  // @mutate src/components/declutter/DeclutterGuest.tsx |         <span className="block truncate font-semibold">{c.name}</span> |         <a href="/u/x" className="block truncate font-semibold">{c.name}</a>
  it("BUY-16 + owner pick 1 (11-08): a guest sees the REAL Make offer / Buy now, each going to sign up and back; only the small guest seller card (F227); the wall while Declutter isn't open", async () => {
    guest.on = true;
    state.item = { ...ITEM, live_at: new Date(Date.now() - 60_000).toISOString() };
    const first = open();
    expect(await screen.findByRole("heading", { name: "Oak Rocking Chair", level: 2 })).toBeInTheDocument();
    // Owner 11-27 ("One price, fee included"): a buyer reads the total with the fee in it ($40 -> $42.70).
    expect(document.querySelector("[data-item-base-price]")?.textContent).toBe("$42.70");
    const join = document.querySelector("[data-guest-join]") as HTMLElement;
    // Polish audit 11-27 #5: no second sign-up line under the buttons.
    expect(join).not.toHaveTextContent("Signing up is free");
    const back = encodeURIComponent(`/declutter/item/${ID}`);
    // The real pair, in the member's order (Make offer, then the one filled Buy now), each to sign up and back here.
    // @mutate src/components/declutter/DeclutterGuest.tsx |           <Link to={signup} data-guest-buy="" onClick= |           <Link to="/signup" data-guest-buy="" onClick=
    const pair = join.querySelector("[data-guest-buttons]")!;
    expect(Array.from(pair.querySelectorAll("a")).map((a) => a.textContent)).toEqual(["Make offer", "Buy now"]);
    // DEC-109 (5de17214d1): Make offer comes back from sign-up with the offer box open (?do=offer); Buy now comes back plain.
    const [offerLink, buyLink] = Array.from(pair.querySelectorAll("a"));
    expect(offerLink).toHaveAttribute("href", `/signup?redirect=${encodeURIComponent(`/declutter/item/${ID}?do=offer`)}`);
    expect(buyLink).toHaveAttribute("href", `/signup?redirect=${back}`);
    expect(within(join).getByRole("link", { name: "Log in" })).toHaveAttribute("href", `/login?redirect=${back}&reason=buy`); // FTU-0161
    // No member action runs for a guest: these are links to sign up, never the Buy now button that holds the item.
    expect(screen.queryByRole("button", { name: /Buy now/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save this item" })).toBeNull();
    // AUD31-67: the guest has the brand and a way to the rest of Louisiana Helpr.
    expect(within(join).getByRole("link", { name: "Helpr home" })).toHaveAttribute("href", "/");
    // F227/F319 (owner 11-11, narrow exception to BUY-16): the small guest card from declutter_guest_seller_card,
    // exactly "Dana R." and the rating (no ID badge, #128). Never the member card, its photo, join date or profile link, and no
    // member-only read (get_safe_profiles, get_public_profile_stats) for a guest.
    const seller = await screen.findByText("Dana R.");
    const guestCard = seller.closest("[data-guest-seller]") as HTMLElement;
    expect(guestCard).not.toBeNull();
    // F359d: "12 pickups" (declutter_guest_seller_card.pickup_count, 20261112002528), a count and nothing else.
    expect(guestCard.textContent).toBe("DRSellerDana R.4.5 stars from · 2 reviews12 handovers");
    expect(guestCard.querySelector("[data-guest-seller-pickups]")?.textContent).toBe("12 handovers");
    expect(guestCard.querySelector("[data-guest-seller-rating]")?.textContent).toBe("4.5 stars from · 2 reviews");
    expect(guestCard.querySelector("[data-guest-seller-id]")).toBeNull();
    expect(guestCard).not.toHaveTextContent(/ID checked/);
    expect(guestCard.querySelectorAll("a, img, button")).toHaveLength(0);
    expect(guestCard.closest("a")).toBeNull();
    expect(document.querySelector("[data-seller-card]")).toBeNull();
    expect(screen.queryByText(/Robichaux/)).toBeNull();
    expect(screen.queryByText(/^Joined /)).toBeNull();
    expect(screen.queryByRole("link", { name: /See the seller/ })).toBeNull();
    const rpcs = calls.filter(([k]) => k === "rpc").map(([, a]) => a[0]);
    expect(rpcs).toContain("declutter_guest_seller_card");
    expect(rpcs).not.toContain("get_safe_profiles");
    expect(rpcs).not.toContain("get_public_profile_stats");
    expect(screen.queryByText("LOGIN WALL")).toBeNull();
    first.unmount();
    // AUD31-68: a Buy-now-only listing (accepts_offers false) asks a guest to sign up to buy it, never to make an offer.
    state.item = { ...ITEM, live_at: new Date(Date.now() - 60_000).toISOString(), accepts_offers: false };
    const noOffers = open();
    await screen.findByRole("heading", { name: "Oak Rocking Chair", level: 2 });
    const joinNoOffers = document.querySelector("[data-guest-join]") as HTMLElement;
    expect(within(joinNoOffers).getByRole("link", { name: "Buy now" })).toBeInTheDocument();
    expect(joinNoOffers.textContent).not.toMatch(/offer/i);
    expect(joinNoOffers).toHaveAttribute("aria-label", "Buy this item");
    noOffers.unmount();
    // Declutter not open to everyone: the login wall, as before.
    guest.open = [];
    open();
    expect(await screen.findByText("LOGIN WALL")).toBeInTheDocument();
  });

  // Deep audit 11-22 #19: a failed load said "No longer available" with no Try again; a buyer from a Facebook link
  // during a short hiccup was told the item was gone. A failed read says it couldn't load, with Try again that reads
  // again; an item that is really gone keeps "No longer available".
  // @mutate src/components/declutter/DeclutterItemView.tsx | detail={declutterErrorMessage(item.error)} onRetry={() => void item.refetch()} | detail={declutterErrorMessage(item.error)} onRetry={undefined}
  it("#19: a failed load says we couldn't load it, with Try again; never No longer available", async () => {
    state.item = { ...ITEM };
    state.itemFails = true;
    try {
      open();
      expect(await screen.findByText("We couldn't load this item.")).toBeInTheDocument();
      expect(screen.queryByText("No longer available.")).toBeNull();
      // DEC-071: the reason shows (declutterErrorMessage). FTUD-285 (d0679724a0): a server-side failure (here a 503) is
      // ours, so it no longer blames the member's connection.
      expect(screen.getByText("That didn’t work on our end. Try again in a minute.")).toBeInTheDocument();
      expect(screen.queryByText(/Check your connection/)).toBeNull();
      state.itemFails = false;
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      // Wait for the item itself (the data), then assert the error is gone (waitForEmptyIsVacuous).
      expect((await screen.findAllByText(/Oak Rocking Chair|Oak rocking chair/)).length).toBeGreaterThan(0);
      expect(screen.queryByText("We couldn't load this item.")).toBeNull();
    } finally {
      state.itemFails = false;
    }
  });

  // F061 (UI audit 11-09): a sold or taken-down item was a notice, one button and a blank page.
  // @mutate src/components/declutter/DeclutterSkeletons.tsx |       {more}\n    </AppPage> |     </AppPage>
  it("F061: a sold or taken-down item shows the notice, the way on, and a row of what is new (never the member's own)", async () => {
    state.item = null;
    state.newest = [
      { ...ITEM, id: "0f0e0d0c-0b0a-4908-8706-050403020191", title: "Desk lamp", seller_id: "u3" },
      { ...ITEM, id: "0f0e0d0c-0b0a-4908-8706-050403020192", title: "My own rug", seller_id: "u1" },
    ];
    open();
    // FTUD-139: not sold (withdrawn, removed, ...) says it was taken down.
    expect(await screen.findByText("This was taken down.")).toBeInTheDocument();
    expect(screen.getByText("It's not for sale anymore.")).toBeInTheDocument();
    const row = await screen.findByRole("region", { name: "New on Declutter" });
    // L008: a card is named by its own text (title and price), not an aria-label.
    expect(within(row).getAllByRole("link").map((a) => a.textContent)).toEqual([expect.stringMatching(/Desk Lamp.*\$42\.70/)]);
    // Not sold (withdrawn, removed, ...): nothing of the listing.
    expect(document.querySelector("[data-sold-item]")).toBeNull();
  });

  // Audit 11-10 F316: /declutter/item/abc said "No longer available. It sold..." and asked the sold-card RPC with
  // "abc" (a 400 from the database). A malformed id asks the server for nothing and says the link is broken.
  // @mutate src/components/declutter/DeclutterItemView.tsx |   if (!validId) return <DeclutterItemUnavailable notFound more={<Suspense fallback={null}><NewestItemsRow viewerId={user?.id ?? null} /></Suspense>} />;\n | \n
  it("F316: a mistyped item link says the link may be broken, titles the tab Item not found, and reads nothing", async () => {
    state.item = null;
    state.sold = { title: "Oak rocking chair", photo_id: null };
    state.soldReads = 0;
    open("", "abc");
    expect(await screen.findByText("We couldn't find that item.")).toBeInTheDocument();
    expect(screen.getByText("The link may be broken.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/It sold or is no longer on Declutter/);
    expect(document.title).toBe("Not found — Helpr");
    await act(async () => { await Promise.resolve(); });
    expect(state.soldReads).toBe(0);
    expect(document.querySelector("[data-sold-item]")).toBeNull();
  });

  // F061 (lead rule 11-09): a SOLD item shows its cover greyed, its title and "Sold" (declutter_sold_item_card).
  // @mutate src/components/declutter/DeclutterItemView.tsx |       top={<Suspense fallback={null}><SoldItemCard itemId={itemId} /></Suspense>} |       top={null}
  it("F061: a sold item shows its greyed cover, its title and Sold above the notice", async () => {
    state.item = null;
    state.sold = { title: "Oak rocking chair", photo_id: "11111111-2222-4333-8444-555555555555" };
    open();
    const sold = await screen.findByRole("region", { name: "Oak rocking chair, sold" });
    expect(within(sold).getByText("Sold")).toBeInTheDocument();
    const img = within(sold).getByRole("img", { name: "Oak rocking chair" });
    expect(img.getAttribute("src")).toMatch(/\/functions\/v1\/shop-photo\?id=11111111-2222-4333-8444-555555555555&kind=declutter&w=240&sq=1$/);
    expect(img.className).toMatch(/\bgrayscale\b/);
  });

  // FTUD-139 (12-11): an old link to a sold item said only "No longer available" and showed random new items. It says
  // it sold, shows other items from the same category, and offers "See more <category>".
  // @mutate src/components/declutter/DeclutterItemView.tsx |       more={<Suspense fallback={null}>{sold?.category ? <SimilarToGoneRow | more={<Suspense fallback={null}>{false ? <SimilarToGoneRow
  // @mutate src/components/declutter/DeclutterItemView.tsx | sold ? wordInLang("ip.gone.soldTitle", "This sold.") | false ? wordInLang("ip.gone.soldTitle", "This sold.")
  it("FTUD-139: a sold item says it sold, shows Similar items from its category and See more <category>", async () => {
    state.item = null;
    state.categoryReads = [];
    state.sold = { title: "Oak rocking chair", photo_id: null, category: "furniture" };
    state.similar = [
      { ...ITEM, id: "0f0e0d0c-0b0a-4908-8706-050403020193", title: "Pine bench", seller_id: "u3" },
      { ...ITEM, id: "0f0e0d0c-0b0a-4908-8706-050403020194", title: "My own stool", seller_id: "u1" },
    ];
    state.newest = [{ ...ITEM, id: "0f0e0d0c-0b0a-4908-8706-050403020195", title: "Random lamp", seller_id: "u3" }];
    open();
    expect(await screen.findByText("This sold.")).toBeInTheDocument();
    expect(screen.getByText("Someone bought it. Here are similar things for sale.")).toBeInTheDocument();
    const row = await screen.findByRole("region", { name: "More from this category" });
    expect(within(row).getAllByRole("link").map((a) => a.textContent)).toEqual([expect.stringMatching(/Pine Bench/)]);
    expect(state.categoryReads).toEqual(["furniture"]);
    expect(screen.queryByRole("region", { name: "New on Declutter" })).toBeNull();
    const more = screen.getByRole("link", { name: "See more Furniture" });
    expect(more.getAttribute("href")).toBe("/declutter?cat=furniture");
  });

  // FTUD-66 (12-11): a guest on the item page (most arrive from Facebook) had no heart. It opens sign-up and comes back
  // with ?save=1, which saves the item once even when the stored pending save is missing (the confirm email opened in
  // Safari), then drops the param.
  // @mutate src/components/declutter/DeclutterItemView.tsx |       {canAct && !user && ( |       {false && (
  // @mutate src/components/declutter/DeclutterItemView.tsx |   const saveFromLink = wantsSave && !!user && !!item.data && !ownListing ? itemId : null; |   const saveFromLink = null;
  // @mutate src/lib/declutter/guestSave.ts |   return guestSaveHref(`/declutter/item/${itemId}?save=1`); |   return guestSaveHref("/declutter");
  it("FTUD-66: a guest's heart on the item page opens sign-up and comes back here with save=1", async () => {
    guest.on = true;
    open();
    const heart = await screen.findByRole("link", { name: "Save this item" });
    expect(heart.getAttribute("href")).toBe(`/signup?reason=save_item&redirect=${encodeURIComponent(`/declutter/item/${ID}?save=1`)}`);
  });

  it("FTUD-66: back as a member with save=1, the item is saved once and the param is dropped", async () => {
    state.watchCalls = [];
    open("?save=1");
    await vi.waitFor(() => expect(state.watchCalls).toEqual([[ID, true]]));
    await act(async () => { await Promise.resolve(); });
    expect(state.watchCalls).toEqual([[ID, true]]);
  });

  // F049 (UI audit 11-09): a free item said "Sold by Lexi" and "Exact address if the giver picks you".
  // @mutate src/components/declutter/DeclutterGuest.tsx | {free ? wordInLang("ip.givenBy", "Given by") : gw("g.sellerLabel")} | {gw("g.sellerLabel")}
  // @mutate src/components/declutter/ItemPickupBlock.tsx | t("pb.noteFree", { giver: giver ?? t("pb.theGiver") }) | "exact address if the giver picks you"
  it("F049: a guest on a free item reads 'Given by Dana R.' and 'You'll get the exact address if Dana picks you.'", async () => {
    guest.on = true;
    state.handovers = ["porch"];
    state.item = { ...ITEM, price_cents: 0, current_price_cents: 0, live_at: new Date(Date.now() - 60_000).toISOString() };
    // A seller with no public review and no ID check: the name alone, no stars, no badge (F227: never a false claim).
    guestCard.row = { display_name: "Dana R.", avg_rating: null, review_count: 0, id_checked: false };
    open();
    const seller = await screen.findByText("Dana R.");
    expect(seller.closest("[data-guest-seller]")?.textContent).toBe("DRGiven byDana R.");
    await vi.waitFor(() => expect(document.querySelector("[data-item-address-note]")?.textContent).toBe("You'll get the exact address if Dana picks you."));
    expect(document.body.textContent).not.toMatch(/Sold by|giver picks you/);
  });

  it("DA-6: the buyer's own sold item says You bought this (free: You claimed this), with Buying, and asks no item pickup times", async () => {
    const rpcSpy = vi.fn();
    const { supabase } = await import("@/integrations/supabase/client");
    const realRpc = supabase.rpc;
    (supabase as { rpc: unknown }).rpc = async (fn: string, ...rest: unknown[]) => { rpcSpy(fn); return (realRpc as (f: string, ...r: unknown[]) => unknown)(fn, ...rest); };
    try {
      state.item = { ...ITEM, status: "sold" };
      const sold = open();
      expect(await screen.findByText("You bought this.")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Buying" })).toHaveAttribute("href", "/declutter?tab=buying");
      expect(document.body.textContent).not.toMatch(/exact address after you pay/);
      expect(screen.queryByRole("button", { name: "Buy now" })).toBeNull();
      expect(rpcSpy.mock.calls.map((c) => c[0])).not.toContain("declutter_item_pickup_windows");
      sold.unmount();
      state.item = { ...ITEM, status: "completed", price_cents: 0, current_price_cents: 0 };
      const claimed = open();
      expect(await screen.findByText("This free item is yours.")).toBeInTheDocument();
      claimed.unmount();
      // Still for sale: no such line, and the pickup times are asked for.
      rpcSpy.mockClear();
      state.item = { ...ITEM };
      open();
      await screen.findByRole("heading", { name: "Oak Rocking Chair", level: 2 });
      expect(screen.queryByText("You bought this.")).toBeNull();
      await waitFor(() => expect(rpcSpy.mock.calls.map((c) => c[0])).toContain("declutter_item_pickup_windows"));
    } finally {
      (supabase as { rpc: unknown }).rpc = realRpc;
    }
  });
  // Owner 11-20 (Declutter item page polish, items 1, 2, 3, 6, 7; #4, the price, was not approved and is untouched).
  describe("owner 11-20 item page polish", () => {
    // #1: from lg the lone back row is gone; a breadcrumb sits above the title, each part a link; a phone keeps back.
    // @mutate src/components/declutter/DeclutterItemView.tsx |       desktopHidesHeader\n |
    // @mutate src/components/profile/ProfileTabHeader.tsx | ${desktopHidden ? " lg:hidden" : ""} | ${desktopHidden ? "" : ""}
    // @mutate src/components/declutter/DeclutterItemView.tsx | <Link to={`/declutter?cat=${encodeURIComponent(it.category)}`} data-item-breadcrumb-category="" | <Link to="/declutter" data-item-breadcrumb-category=""
    it("#1: a '← Declutter · Furniture' breadcrumb from lg, the page's own h1 there, and no desktop back row", async () => {
      open();
      const nav = await screen.findByRole("navigation", { name: "Where this item is in Declutter" });
      expect(nav.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "lg:flex"]));
      expect(within(nav).getByRole("link", { name: "Declutter" })).toHaveAttribute("href", "/declutter");
      expect(within(nav).getByRole("link", { name: "Furniture" })).toHaveAttribute("href", "/declutter?cat=furniture");
      expect(nav.querySelector("svg")).not.toBeNull();
      // The breadcrumb leads the title block, above the title.
      const title = document.querySelector("[data-item-title]")!;
      expect(nav.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // The desktop h1 is for screen readers, and only from lg (the header's h1 serves a phone).
      const h1 = document.querySelector("[data-item-desktop-h1]")!;
      expect(h1.tagName).toBe("H1");
      expect(h1.textContent).toBe("Oak Rocking Chair");
      expect(h1.className.split(/\s+/)).toEqual(expect.arrayContaining(["sr-only", "max-lg:hidden"]));
      expect(screen.getByRole("main")).toHaveAttribute("data-desktop-hides-header");
      cleanup();
      // The real header row: hidden from lg only when asked; the phone keeps its pinned back arrow.
      const asked = render(<MemoryRouter><ProfileTabHeader title="Item" backTo="/declutter" sticky desktopHidden /></MemoryRouter>);
      const row = asked.container.firstElementChild!;
      expect(row.className.split(/\s+/)).toContain("lg:hidden");
      expect(row.className.split(/\s+/)).toContain("sticky");
      expect(screen.getByRole("button", { name: /back/i })).toBeInTheDocument();
      asked.unmount();
      const plain = render(<MemoryRouter><ProfileTabHeader title="Item" backTo="/declutter" /></MemoryRouter>);
      expect(plain.container.firstElementChild!.className.split(/\s+/)).not.toContain("lg:hidden");
    });

    // #2: the gallery column is the sticky one on a computer; the details column scrolls.
    // @mutate src/components/declutter/DeclutterItemView.tsx | <div className="lg:sticky lg:top-4 lg:self-start [[data-guest-public-frame]_&]:lg:top-[84px]" data-item-gallery-column=""> | <div data-item-gallery-column="">
    it("#2: the gallery column is sticky from lg and the details column is not", async () => {
      open();
      await screen.findByRole("heading", { name: "Oak Rocking Chair", level: 2 });
      const gallery = document.querySelector("[data-item-gallery-column]")!;
      expect(gallery.className.split(/\s+/)).toEqual(expect.arrayContaining(["lg:sticky", "lg:self-start"]));
      expect(gallery.querySelector("[data-item-photo-bleed]")).not.toBeNull();
      expect(document.querySelector("[data-item-column]")!.className).not.toMatch(/sticky/);
    });

    // #2: thumbnails under the photo from lg (each a small square crop), tapping one shows its photo; dots below lg.
    // @mutate src/components/declutter/DeclutterGallery.tsx |             <PhotoThumbButton key={url} current={i === at} aria-label={wordInLang("ip.showPhotoOf", `Show photo ${i + 1} of ${urls.length}`, { n: i + 1, total: urls.length })} onClick={() => go(i)}> |             <PhotoThumbButton key={url} current={i === at} aria-label={wordInLang("ip.showPhotoOf", `Show photo ${i + 1} of ${urls.length}`, { n: i + 1, total: urls.length })}>
    // @mutate src/components/declutter/DeclutterGallery.tsx | <div className={`flex justify-center ${item ? "lg:hidden" : ""}`} data-gallery-dots=""> | <div className="flex justify-center" data-gallery-dots="">
    it("#2: a row of thumbnails from lg replaces the dots; tapping one switches the photo", async () => {
      state.photos = [0, 1, 2].map((i) => ({ id: `p${i}`, item_id: ID, storage_path: `a/${i}.jpg`, position: i }));
      open();
      await screen.findByRole("group", { name: "Photos of Oak Rocking Chair" });
      const thumbs = document.querySelector("[data-gallery-thumbs]") as HTMLElement;
      expect(thumbs.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "lg:flex"]));
      expect(document.querySelector("[data-gallery-dots]")!.className.split(/\s+/)).toContain("lg:hidden");
      const buttons = within(thumbs).getAllByRole("button");
      expect(buttons).toHaveLength(3);
      const img = buttons[1].querySelector("img")!;
      expect(img.getAttribute("src")).toContain("/render/image/public/job-photos/a/1.jpg?width=160&height=160&resize=cover");
      expect(img).toHaveAttribute("loading", "lazy");
      expect(buttons[0]).toHaveAttribute("aria-current", "true");
      fireEvent.click(buttons[2]);
      expect(screen.getByText("3/3")).toBeInTheDocument();
      expect(buttons[2]).toHaveAttribute("aria-current", "true");
      expect(buttons[0]).not.toHaveAttribute("aria-current");
    });

    // #3: a photo whose shape is not the 4:3 frame (a tall one) sits on its own blurred, darkened copy, not grey bars.
    // @mutate src/components/declutter/DeclutterGallery.tsx |     const off = w > 0 && h > 0 && Math.abs(w / h - frame) / frame > 0.03; |     const off = false;
    // @mutate src/components/declutter/DeclutterGallery.tsx |                 onLoad={measure(url)}\n |
    it("#3: a portrait photo gets the blurred backdrop from sm (shown whole); a 4:3 photo gets none", async () => {
      state.photos = [0, 1].map((i) => ({ id: `p${i}`, item_id: ID, storage_path: `a/${i}.jpg`, position: i }));
      open();
      const track = await screen.findByRole("group", { name: "Photos of Oak Rocking Chair" });
      const [tall, wide] = within(track).getAllByRole("img") as HTMLImageElement[];
      Object.defineProperty(tall, "naturalWidth", { configurable: true, value: 600 });
      Object.defineProperty(tall, "naturalHeight", { configurable: true, value: 900 });
      Object.defineProperty(wide, "naturalWidth", { configurable: true, value: 800 });
      Object.defineProperty(wide, "naturalHeight", { configurable: true, value: 600 });
      fireEvent.load(tall);
      fireEvent.load(wide);
      const slides = track.querySelectorAll(":scope > button");
      expect(slides[0]).toHaveAttribute("data-photo-backdrop");
      const backdrop = slides[0].querySelector("[data-gallery-backdrop]") as HTMLElement;
      expect(backdrop).toHaveAttribute("aria-hidden");
      expect(backdrop.style.backgroundImage).toContain("unit-test.invalid");
      expect(backdrop.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "sm:block", "blur-2xl", "bg-cover"]));
      // The photo itself is still shown whole from sm, over the backdrop.
      expect(tall.className.split(/\s+/)).toEqual(expect.arrayContaining(["sm:object-contain", "relative", "sm:bg-transparent"]));
      expect(slides[1]).not.toHaveAttribute("data-photo-backdrop");
      expect(slides[1].querySelector("[data-gallery-backdrop]")).toBeNull();
    });

    // #6: the signed-out card opens the seller's public page when they have one, and says Member since.
    // @mutate src/components/declutter/DeclutterGuest.tsx |   if (!c.handle) return <div data-guest-seller="" className={box}>{body}</div>; |   return <div data-guest-seller="" className={box}>{body}</div>;
    // @mutate src/components/declutter/DeclutterGuest.tsx |   const since = c.handle ? memberSinceLabel(c.memberSince) : null; |   const since = null;
    // @mutate src/lib/declutter/browseReads.ts |     handle: typeof row.handle === "string" && row.handle.trim() !== "" ? row.handle.trim() : null, |     handle: null,
    it("#6: a guest's seller card links to /u/<handle> and says Member since when the seller has a public page", async () => {
      guest.on = true;
      guestCard.row = { ...GUEST_CARD, handle: "dana-r", member_since: "2025-03-10T12:00:00Z" } as typeof guestCard.row;
      open();
      const seller = await screen.findByText("Dana R.");
      const card = seller.closest("[data-guest-seller]") as HTMLElement;
      expect(card.tagName).toBe("A");
      expect(card).toHaveAttribute("href", "/u/dana-r");
      expect(card.querySelector("[data-guest-seller-since]")?.textContent).toBe("Member since Mar 2025");
      expect(card.querySelector("[data-guest-seller-rating]")?.textContent).toBe("4.5 stars from · 2 reviews");
      // Still no photo and no member card for a guest.
      expect(card.querySelectorAll("img")).toHaveLength(0);
      expect(document.querySelector("[data-seller-card]")).toBeNull();
    });

    // #7: the title shows in smart title case; the stored title (share text) is the seller's own.
    // @mutate src/components/declutter/DeclutterItemView.tsx |   const shownTitle = displayTitle(it.title); |   const shownTitle = it.title;
    it("#7: 'Vintage duck touch Lamp' shows as 'Vintage Duck Touch Lamp'; brand casing and the shared title stay", async () => {
      state.item = { ...ITEM, title: "Vintage duck touch Lamp" };
      open();
      expect(await screen.findByRole("heading", { name: "Vintage Duck Touch Lamp", level: 2 })).toBeInTheDocument();
      cleanup();
      state.item = { ...ITEM, title: "iPhone dock from OK Lighting" };
      open();
      expect(await screen.findByRole("heading", { name: "iPhone Dock from OK Lighting", level: 2 })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Share this item" }));
      await waitFor(() => expect(shared[shared.length - 1]).toMatchObject({ title: "iPhone dock from OK Lighting" }));
    });
  });
});

// Fix queue 1203, packet Q1-16 (Declutter deep audit 12-03, item page). Unit-level proofs: src/test/fixQueue1203/q1-16.test.tsx.
describe("fix queue Q1-16: the item page for guests and buyers", () => {
  beforeEach(() => {
    state.item = { ...ITEM, live_at: new Date(Date.now() - 60_000).toISOString() };
    state.questions = [];
    state.handovers = null;
    guest.on = false;
    guest.open = ["declutter"];
    state.geo = { status: "idle" };
    state.photos = [];
    state.more = [];
    state.similar = [];
    state.drop = null;
    state.manage = null;
    state.trades = [];
    calls.length = 0;
    guestCard.row = { ...GUEST_CARD };
  });

  // DEC-042: "Bundle and save" > "See <name>'s items" scrolls to #declutter-more-from-seller. That id lived only on the
  // loaded "More from this seller" row, so before the rows loaded the tap found nothing. Now the rows' mount carries it
  // from the first paint, for a member and a guest, and never on the seller's own listing.
  it("DEC-042: the bundle box's scroll target is on the page before the rows have loaded", async () => {
    const first = open();
    await screen.findByRole("heading", { name: "Oak Rocking Chair", level: 2 });
    expect(document.querySelector("[data-item-rows]")).toBeNull();
    const target = document.getElementById("declutter-more-from-seller");
    expect(target).not.toBeNull();
    expect(target!.className.split(/\s+/)).toContain("scroll-mt-20");
    // The button's own handler finds a real element to scroll to.
    const scrolled: Element[] = [];
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); };
    try {
      document.getElementById("declutter-more-from-seller")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } finally {
      Element.prototype.scrollIntoView = before;
    }
    expect(scrolled).toEqual([target]);
    first.unmount();
    guest.on = true;
    const asGuest = open();
    await screen.findByRole("heading", { name: "Oak Rocking Chair", level: 2 });
    expect(document.getElementById("declutter-more-from-seller")).not.toBeNull();
    asGuest.unmount();
    guest.on = false;
    state.item = { ...ITEM, seller_id: "u1" };
    open();
    await screen.findByRole("region", { name: "Price and condition" });
    expect(document.getElementById("declutter-more-from-seller")).toBeNull();
  });

  // DEC-045: Helpr delivery is always allowed on a paid item (DC-4), and the only place the page said so was the
  // members' offer card. A guest now reads the same line and sizes under their sign-up buttons; a free item says nothing.
  it("DEC-045: a guest is told a local Helpr can deliver a paid item, with the prices by size", async () => {
    guest.on = true;
    const first = open();
    const line = await waitFor(() => {
      const el = document.querySelector("[data-guest-join] [data-item-delivered]");
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(line.querySelector("p")?.textContent).toBe("Want it delivered? Ask for a local Helpr at checkout, $50.");
    expect(line.querySelector("[aria-current='true']")?.getAttribute("data-delivery-size")).toBe("large");
    first.unmount();
    state.item = { ...ITEM, price_cents: 0, current_price_cents: 0, live_at: new Date(Date.now() - 60_000).toISOString() };
    open();
    await screen.findByRole("heading", { name: "Oak Rocking Chair", level: 2 });
    expect(document.querySelector("[data-item-delivered]")).toBeNull();
  });
});
