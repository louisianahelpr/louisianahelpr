/**
 * Declutter's tabs (owner, 2026-10-18): Browse · Buying · Selling · Wanted · Deliver.
 * A re-organisation, not new features, so the guard is:
 *   1. every action the old tabs (My listings, Offers, Cart) offered is still
 *      reachable, on the side it belongs to (BEFORE_ACTIONS below is the old
 *      tabs' inventory, read from origin/main 89193a221 before the move);
 *   2. the old links (?view=mine|offers|cart, still in sent notifications and
 *      emails, for BOTH sides) open the tab that now holds what they pointed at,
 *      and the address is rewritten to the new tab;
 *   3. Buying and Selling carry a badge with what needs the member.
 * The Declutter API module and the account hooks are stubbed (what each STATE
 * renders); the paid-order cards are their own test (declutterHandoverViews.test.tsx)
 * and are stood in for here by one marker per order, so this file checks only
 * which tab each order lands on.
 *
 * @mutate src/components/declutter/DeclutterBuyingViews.tsx |   const only = asked && trk.counts[asked] > 0 ? asked : null; |   const only = asked;
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx |             <SectionActionPill className="mt-3" onClick={() => navigate(sectionByKey("declutter").add.path)}> |             <SectionActionPill className="mt-3 hidden" aria-hidden onClick={() => navigate(sectionByKey("declutter").add.path)}>
 * @mutate src/components/declutter/DeclutterHomeView.tsx | {view === "buying" ? <><BoughtWhatNext /><Suspense fallback={<DeclutterTabBones />}><BuyingDash todo={todo} /></Suspense></> | {view === "buying" ? <WantedView />
 * @mutate src/components/declutter/DeclutterMineViews.tsx |       {show("offers") && <OffersSection side="seller" onlyMyTurn={only === "offers"} quietWhenEmpty={!pricedLive \|\| only === null} />} |       {show("offers") && null}
 * @mutate src/components/declutter/DeclutterMineViews.tsx |   const show = (g: SellingGroup) => only === null \|\| only === g; |   const show = (_g: SellingGroup) => true;
 * @mutate src/components/sections/SectionTabs.tsx |   const options = [{ value: BROWSE as string, label: tr("tabs.browse") }, ...tabs.map( |   const options = [...tabs.map(
 * @mutate src/components/declutter/DeclutterHomeView.tsx |         ...(wantedOn ? [{ value: "wanted" as const, label: "Wanted", labelKey: "decl.tab.wanted" as const }] : []), |         ...[],
 * @mutate src/components/declutter/DeclutterHomeView.tsx |         ...(wantedOn ? [{ value: "wanted" as const, label: "Wanted", labelKey: "decl.tab.wanted" as const }] : []), |         ...[{ value: "wanted" as const, label: "Wanted", labelKey: "decl.tab.wanted" as const }],
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | {guestAlert}<WantedLink query={query} category={filters.category} guest={!member} /></>} | {guestAlert}</>}
 * @mutate src/components/declutter/DeclutterBrowseWanted.tsx |   if (!on && !guest) return null; |   if (on === undefined && !guest) return null;
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |                 <WantedLink query={query} category={filters.category} guest={!member} />\n              </div> |                 {null}\n              </div>
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |             title={zipSearch ? t("decl.empty.zip", { q }) : q ? t("decl.empty.search") : |             title={others.length === 0 ? "Opens soon" : zipSearch ? t("decl.empty.zip", { q }) : q ? t("decl.empty.search") :
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |                 {searched && ( |                 {false && (
 * Owner 2026-10-30: nothing for sale at all is a real empty state (Sell something, Post what you're looking for).
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | others.length === 0 ? (origin.status === "ready" ? t("decl.empty.none") | others.length === 0 ? (origin.status === "ready" ? "Opens soon"
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |               !searched && others.length === 0 ? <NothingForSaleActions guest={!member} /> : |               false ? <NothingForSaleActions guest={!member} /> :
 * @mutate src/components/declutter/DeclutterBrowseWanted.tsx | : wanted ? { label: t("decl.postWanted") | : true ? { label: t("decl.postWanted")
 * @mutate src/components/declutter/DeclutterTabParts.tsx |   const lines = (cart.data ?? []).filter((l) => l.my_side === side && (!scope \|\| !l.order_id \|\| scope(l.order_id))); |   const lines = (cart.data ?? []).filter((l) => !scope \|\| !l.order_id \|\| scope(l.order_id));
 * @mutate src/lib/declutter/tabs.ts |   if (view === "mine" \|\| view === "sales") return "selling"; |   if (view === "mine" \|\| view === "sales") return "buying";
 * @mutate src/lib/declutter/tabs.ts |   return sellerWaiting > 0 && buyerWaiting === 0 ? "selling" : "buying"; |   return "buying";
 * @mutate src/lib/declutter/tabs.ts |     selling: sellerOffers + salesOpen, |     selling: sellerOffers,
 * @mutate src/components/declutter/DeclutterHomeView.tsx |     if (!fromView \|\| !tabsReady) return; |     return;
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx | ) : !oneControl ? requestsPill : null} | ) : requestsPill}
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { declutterTodo, oldDeclutterView } from "@/lib/declutter/tabs";
import { deriveNeedsYouTodos } from "@/pages/home/homeDashboard/needsYouTodos";
import NeedsYouBridge from "@/components/NeedsYouBridge";

const SOON = new Date(Date.now() + 20 * 3_600_000).toISOString();

const state = {
  calls: [] as unknown[][],
  live: [] as unknown[],
  wantedOn: true,
  mine: [] as unknown[],
  offers: [] as unknown[],
  cart: [] as unknown[],
  bookings: [] as unknown[],
  questions: [] as { id: string; item_id: string; question: string; created_at: string }[],
  questionReads: 0,
  freeAsks: [] as unknown[],
  freeCounts: new Map<string, number>(),
};

// Seller delivery (20261027153244): its settings card and checkout offer read through these; answered here, never Supabase.
// Q2427: no bundle discount here (its own tests: declutterTradeViews, declutterBundleDiscount.test.ts).
// Audit 1028 D1-8: My listings listens for new notices (the shared realtime bus); no socket in a unit test.
// Q2268: the bundle-request reads (no request here).
// The Selling tab's "Your page" link reads the member's handle (its own test: src/test/yourPageLink.test.tsx).
// The tab row is the desktop website's since the Vinted header (owner 11-08): a phone opens Buying, Selling and the
// rest from the photo's "My Declutter" (src/test/declutterHeaderVinted.test.tsx). These tests read the row.
const screenMode = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => screenMode.desktop }));
// Desktop Browse opens its map by default; these tests never need it (no MapKit token read).
beforeEach(() => { localStorage.setItem("helpr.declutterMapVisible", "0"); screenMode.desktop = true; });
vi.mock("@/components/profile/YourPageLink", () => ({ YourPageLink: () => null }));
vi.mock("@/lib/declutter/moves", async (orig) => ({ ...(await orig<object>()), fetchMyMoveOutDate: async () => null })); // FTU-1200: no moving sale here
vi.mock("@/lib/declutter/bundleRequest", async (orig) => ({ ...(await orig<object>()), fetchBundleRequests: async () => [] }));
// The cards' save counts (none here): the F311 emoji test lists a live item.
vi.mock("@/lib/declutter/saveCounts", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/saveCounts")>()), fetchSaveCounts: async () => new Map<string, number>() }));
// Declutter trades slice 3: the trade cards' read (none here).
vi.mock("@/lib/declutter/tradesPrompt", async (orig) => ({ ...(await orig<object>()), fetchTradesPromptDue: async () => false })); // owner 11-08 card
vi.mock("@/lib/declutter/trades", async (orig) => ({ ...(await orig<object>()), fetchMyTrades: async () => [] }));
// DEC-563: Selling waits for "Listed for you" before it paints (capped at ARRIVAL_CAP_MS); answer it here, never over the network.
vi.mock("@/lib/declutter/listForSeller", async (orig) => ({ ...(await orig<object>()), fetchListedForMe: async () => [] }));
vi.mock("@/lib/declutter/strikes", async (orig) => ({ ...(await orig<object>()), fetchMyMissedCheckoutStrikeItems: async () => new Set<string>(), fetchMyEndedLineStrikes: async () => new Set<string>(), fetchMyListingsHidden: async () => false })); // FTU-1175; FTUD-172: the seller-hidden read
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} }));
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({ ...(await orig<object>()), fetchMyRefundTodos: async () => [] })); // F363 option b: the Needs you group reads it
vi.mock("@/lib/declutter/sellerTools", async (orig) => ({ ...(await orig<object>()), fetchSaverFloors: async () => new Map() })); // FTUD-15 (H3): saver floors per item
vi.mock("@/lib/declutter/bundle", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bundle")>()),
  fetchBundleRule: async () => null,
  fetchBundlePreview: async () => 0,
  // D-NEW12: Browse's "Bundle deal" read; no seller has one here.
  fetchBundleSellers: async () => new Set<string>(),
}));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/sellerDelivery")>();
  return {
    ...real,
    fetchMySellerDelivery: async () => ({ enabled: false, rate_cents: null, free_over_cents: null, radius_miles: 10, windows: [], days_off: [],
      items_off: [], rules: real.SELLER_DELIVERY_RULES }),
    fetchSellerDeliveryOffer: async () => ({ available: false, reason: "seller_not_delivering", rate_cents: null, base_rate_cents: null,
      free_over_cents: null, items_cents: null, radius_miles: null, dropoff_area: null, slot_minutes: 60, slots: [], held_slot: null }),
  };
});
// Manager mode (switch mocked on here): no grants, nothing waiting, no labels.
vi.mock("@/lib/declutter/managerMode", async (orig) => ({ ...(await orig<object>()), useManagerLabels: () => ({ data: undefined }), useOrderTalkHelper: () => ({ data: null }),
  fetchWaitingDrafts: async () => [], useMyManagerGrants: () => ({ data: [] }) }));
vi.mock("@/hooks/useFeature", () => ({
  // Every switch on except seller delivery, which this suite does not cover (its own tests do:
  // declutterTradeViews.test.tsx, src/test/declutterSellerDelivery.test.ts); porch reads "Porch pickup" either way (BUY-14).
  // 'declutter_wanted' follows state.wantedOn (the Wanted tab and Browse's "Can't find it?" link, owner 2026-10-28).
  useFeature: (key: string) => key !== "declutter_seller_delivery" && (key !== "declutter_wanted" || state.wantedOn),
  useFeatureStatus: (key: string) => ({ on: key !== "declutter_wanted" || state.wantedOn, settled: true }),
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
// The payout prompt is its own test (sellerPayoutPrompt.test.tsx); it reads prod-only hooks.
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
// Owner 11-11 (F363/F396): the tab badges read the Home To-do count, which App's NeedsYouBridge publishes. Here the
// bridge runs on the Home list's own rule (deriveNeedsYouTodos) over this file's cart and offers.
vi.mock("@/pages/home/homeDashboard/useNeedsYouTodos", () => ({
  useNeedsYouTodos: () => ({
    todos: deriveNeedsYouTodos({ postedJobs: [], pendingApplicantCounts: {}, appliedApps: [], shopOrders: [], backout: new Map(), declutterCart: state.cart as never, declutterOffers: state.offers as never }),
    loading: false,
  }),
}));
// Q2352: the cart's one-time setup fee answer (the live platform setting) is not this spec's subject: paid.
// Q2106: Pay's gift picker reads the buyer's gift cards; none here.
vi.mock("@/hooks/useSpendableGiftCards", () => ({ useSpendableGiftCards: () => ({ userId: "u1", ids: [], cards: [], settled: true }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
// The whole hook shape: Sell it for me (on Selling) reads explain + gatedProps too.
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/hooks/useUserLocation", () => ({
  useUserLocation: () => ({ status: "idle" }),
  getCachedUserLocation: () => null,
  deriveFallbackLocation: async () => null,
}));
// The tester-only "early preview" read (useSectionTabs) stubbed as not loaded (src/test/previewMark.test.tsx owns it).
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/components/sections/SectionScreen", () => ({
  // The section's tabs are the Explore header's second row (SectionScreen `tabs`, owner 2026-10-22).
  // Honours globalSearch like the real one (default on).
  SectionScreen: ({ title, children, tabs, globalSearch = true }: { title: string; children: React.ReactNode; tabs?: React.ReactNode; globalSearch?: boolean }) => (
    <main>
      <h1>{title}</h1>
      {tabs}
      {globalSearch && <div role="search" data-testid="explore-search-entry" />}
      {children}
    </main>
  ),
}));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children, titleActions }: { title: string; children: React.ReactNode; titleActions?: React.ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {titleActions}
      {children}
    </main>
  ),
}));
vi.mock("@/lib/declutter/haulAway", () => ({
  fetchHaulAwayState: async () => [],
  oneTripGroup: () => [],
  // Owner 2026-11-20: the opt-in read and filter (haul-away only when the seller asked); every row kept here.
  fetchHaulAwayOptIns: async () => new Set<string>(),
  offeredHaulAwayRows: <T,>(rows: T[]) => rows,
  haulJobToDelete: () => null,
  deleteNeverPaidHaulJob: async () => true,
  cancelHaulAway: async () => "live",
  HAUL_AWAY_CLIENT_ERROR_COPY: { haul_away_job_stuck: "stuck" },
}));
// The handover chat (#3730): Selling's "Agree a handover" reads the member's open chats; none here.
vi.mock("@/lib/declutter/handoverTalk", () => ({ fetchMyOpenHandoverTalks: async () => [], openHandoverTalk: async () => "t1" }));
// A1-B2 (b28): "You paid" reads the card charge per order (declutter_my_paid_cents); which tab an order lands on is
// what this file checks, so no figure is answered here.
vi.mock("@/lib/declutter/paidCents", () => ({ fetchMyPaidCents: async () => new Map() }));
// Q2630: what a refunded order sent back (none read here: the card keeps its plain words; its own test: buyingOrders "Q2630").
vi.mock("@/lib/declutter/refundedCents", async (orig) => ({ ...(await orig<object>()), fetchMyRefundedCents: async () => new Map() }));
// A3-53: checkout's delivery size read (none here; its own test: declutterTradeViews "A3-53").
vi.mock("@/lib/declutter/checkoutSize", async (orig) => ({ ...(await orig<object>()), fetchCheckoutSize: async () => null }));
// Checkout's porch days (none here).
vi.mock("@/lib/declutter/porchDays", async (orig) => ({ ...(await orig<object>()), fetchCheckoutPorchDays: async () => null }));
// One marker per paid order: which tab it lands on is what this file checks.
vi.mock("./DeclutterHandoverViews", () => ({
  PaidOrdersSection: ({ cart, heading, show }: { cart: { status: string; order_id: string | null; my_side: string }[]; heading?: React.ReactNode; show?: (id: string) => boolean }) => (
    <section>
      {heading}
      {cart.filter((l) => l.status === "paid" && l.order_id && (!show || show(l.order_id))).map((l) => <p key={l.order_id} data-paid-marker="">{`paid order ${l.order_id} as ${l.my_side}`}</p>)}
    </section>
  ),
}));
// Buying's tracker (BuyingOrders.tsx) reads each paid order's booking and handover row: none booked, nothing handed over.
// A3-18/19: the order row's pickup times (book_by, the checkout time); none here, so the old words stand.
vi.mock("@/lib/declutter/orderPickupTimes", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/orderPickupTimes")>()), fetchOrderPickupTimes: async () => [] }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyBookings: async () => state.bookings,
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, status: "paid", side: "buyer", confirmed_at: null, set_out_at: null, set_out_photo_path: null, picked_up_at: null }),
  // Audit 1b D2-2: no open problem on these orders (the cards' problem note has its own tests).
  fetchOpenProblems: async () => [],
  // B110: the checkout's pickup-time chips read the seller's times; none here (their own tests: checkoutPickupTime).
  fetchItemPickupWindows: async () => [],
}));
// Q2425: no safe meetup spot near these carts (its own tests: declutterTradeViews, declutterHandoverViews).
vi.mock("@/lib/declutter/meetup", () => ({ fetchMeetupSpotsNear: async () => [], fetchOrderMeetup: async () => null }));
// The cart reads the seller's porch places (D-NEW14); these sellers have none. Places are proved in porchPlacesUi.test.tsx.
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchSellerPorchPlaces: async () => [] }));
vi.mock("@/lib/declutter/api", () => ({
  fetchLiveItems: async () => state.live,
  fetchWatching: async () => new Set(),
  fetchWatchGone: async () => [],
  setWatch: async () => "ok",
  fetchMapPins: async () => new Map(),
  fetchMyItems: async () => state.mine,
  // Audit DC-9: unanswered questions on the seller's listings (only those asked for).
  fetchUnansweredQuestions: async (ids: string[]) => { state.questionReads++; return state.questions.filter((q) => ids.includes(q.item_id)); },
  // The "Your listing is live" sheet (ListedWhatNext) reads the item back.
  fetchItem: async (id: string) => state.mine.find((m) => (m as { id: string }).id === id) ?? null,
  fetchItemDropState: async () => null,
  fetchPhotos: async () => [],
  fetchDropStates: async () => new Map(),
  photoPublicUrl: (p: string) => `https://cdn/${p}`, photoCardUrl: (p: string) => `https://cdn/${p}`, CARD_PHOTO_PX: 480,
  withdrawItem: async () => undefined,
  fetchMyCard: async () => ({ brand: "visa", last4: "4242" }),
  fetchMyActiveStrikes: async () => 0,
  fetchMyOffers: async () => state.offers,
  fetchMyCart: async () => state.cart,
  makeOffer: async () => "o",
  respondOffer: async (...a: unknown[]) => { state.calls.push(["respond", ...a]); return "accepted"; },
  buyNow: async () => "l",
  sellerCancelSale: async (...a: unknown[]) => { state.calls.push(["cancel_sale", ...a]); return 1; },
  startCardSave: async () => "https://checkout.stripe.test/setup",
  startCheckoutPayment: async () => ({ url: "https://checkout.stripe.test/pay", paid: false }),
  fetchHasAgreedSales: async () => false,
  // Q2487: Buying shows the free-ask pause line and your open free asks; none here.
  fetchMyFreePause: async () => null,
  fetchMyFreeRequests: async () => state.freeAsks,
  fetchOpenFreeRequestCounts: async () => state.freeCounts,
}));

import DeclutterPage from "@/pages/declutter/DeclutterPage";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";
import { toast } from "sonner";
// LEAD-TOAST3: member confirmations are the bare toast(), which vi.spyOn cannot wrap; a callable mock that
// still shows the real toast (and keeps toast.success/error) lets a test read what was said.
vi.mock("sonner", async (importOriginal) => {
  const m = await importOriginal<typeof import("sonner")>();
  return { ...m, toast: Object.assign(vi.fn((...a: Parameters<typeof m.toast>) => m.toast(...a)), m.toast) };
});
// Q2428: no partner charity near and no donation receipts (the donate RPCs never reach prod from a test).
vi.mock("@/lib/declutter/donate", () => ({
  fetchDonationPartnersNear: vi.fn(async () => []),
  fetchMyDonations: vi.fn(async () => []),
  chooseDonation: vi.fn(async () => 0),
  donatePostJobPath: (p: string) => `${p}&donate=1`,
  oneDonationPartner: () => null,
}));

let where = "";
function Where() {
  const loc = useLocation();
  where = loc.pathname + loc.search;
  return null;
}

function at(path: string, routerState?: unknown) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(featureSwitchBatchKey("u1"), { declutter: true });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[routerState ? { pathname: path.split("?")[0], search: `?${path.split("?")[1]}`, state: routerState } : path]}>
        <Routes>
          <Route path="/declutter" element={<><NeedsYouBridge user={{ id: "u1" } as never} /><DeclutterPage /><Where /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const ITEM = {
  id: "i1", seller_id: "u1", status: "live", title: "Oak rocking chair", description: "", category: "furniture",
  condition_stars: 4, delivery_size: "large", price_cents: 4000, current_price_cents: 4000,
  area_label: "Mid-City", area_lat: 30.45, area_lng: -91.15, created_at: "2026-10-14", live_at: "2026-10-14", porch_ok: true,
};
const OFFER = {
  offer_id: "o1", item_id: "i1", item_title: "Oak rocking chair", my_side: "seller", amount_cents: 2500, awaiting: "seller",
  status: "open", respond_by: SOON, counter_count: 0, current_price_cents: 4000, floor_price_cents: null, updated_at: "2026-10-14",
};
const LINE = {
  line_id: "l1", item_id: "i5", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
  checkout_by: SOON, order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true,
};

/** A member who is on both sides of everything. */
function everything() {
  state.mine = [ITEM, { ...ITEM, id: "i2", status: "draft", title: "Desk" }];
  state.offers = [
    OFFER,
    { ...OFFER, offer_id: "o2", my_side: "buyer", awaiting: "seller", item_id: "i7", item_title: "Rug" },
    { ...OFFER, offer_id: "o3", my_side: "buyer", awaiting: "buyer", item_id: "i8", item_title: "Mirror", counter_count: 1 },
  ];
  state.cart = [
    LINE,
    { ...LINE, line_id: "l2", item_id: "i9", item_title: "Chair", my_side: "seller", seller_id: "u1" },
    { ...LINE, line_id: "l3", item_id: "i10", item_title: "Vase", status: "paid", order_id: "ord-bought", order_status: "paid", handover: "pickup_home" },
    { ...LINE, line_id: "l4", item_id: "i11", item_title: "Shelf", my_side: "seller", seller_id: "u1", status: "paid", order_id: "ord-sold", order_status: "paid", handover: "porch" },
  ];
}

/**
 * The old tabs' actions (origin/main 89193a221): My listings (View, Finish
 * listing, Delete, Take down, Moving out), Offers (Accept, Answer with a
 * price, Say no, Take back my offer, the seller's "Your sales": Cancel sale),
 * Cart (Pay, the handover choice, every paid order of both sides).
 */
const BEFORE_ACTIONS = {
  selling: [
    // Polish audit 11-27 #11: Preview (and Share) are rows in the Manage sheet, opened by the row's "Manage <title>".
    { role: "button", name: /^Finish listing\b/ },
    { role: "button", name: /^Delete\b/ },
    // Board 158: a live listing's "Take down" lives in its Manage sheet (Delete listing / Mark sold elsewhere).
    // D4-12: the row's button names its item.
    // @mutate src/components/declutter/DeclutterMyListingsView.tsx | aria-label={t("decl.sl.manageAria", { title: item.title })} | aria-label="Manage"
    { role: "button", name: /^Manage .+/ },
    // Moving out sale (with Sell a bunch and Sell it for me) is a choice in the sell chooser now, reached from this one
    // row (owner 2026-10-30; src/components/declutter/declutterSellChooser.test.tsx).
    { role: "link", name: /More ways to sell/ },
    { role: "button", name: "Cancel sale" },
  ],
  buying: [
    { role: "button", name: "Pay $3.85" },
    { role: "radio", name: /Porch pickup/ },
    { role: "radio", name: /Meet at the seller's home/ },
    { role: "button", name: "Take back my offer" },
  ],
} as const;

const tab = (name: RegExp) => screen.getByRole("tab", { name });

describe("Declutter tabs: Browse · Buying · Selling · Wanted · Deliver", () => {
  beforeEach(() => {
    state.live = [];
    state.calls = [];
    state.wantedOn = true;
    state.mine = [];
    state.offers = [];
    state.cart = [];
    state.bookings = [];
    state.questions = [];
    state.freeAsks = [];
    state.freeCounts = new Map();
    state.questionReads = 0;
    where = "";
  });

  it("owner 10-19 + 10-28 + 10-30: Browse | Buying | Selling | Deliver | Wanted | Free, one word each, Browse leftmost and the default", async () => {
    at("/declutter");
    // The file's first render pays the cold lazy imports (the Browse view chunk and its entry); on a loaded CI shard
    // that ran past findByRole's default 1 s (PR #4585 Vitest shard 4/6, 11-15) while it passes locally in 41/41.
    await screen.findByRole("tablist", { name: "Declutter view" }, { timeout: 10_000 });
    const tabs = screen.getAllByRole("tab");
    // Deliver is a tab again (owner 2026-10-28: Helprs couldn't find it under Selling); Wanted (owner 2026-10-28, "Both");
    // Free next to Wanted (OWN-FREE, owner via the lead 2026-10-30).
    // (Desktop: Browse carries its quiet count, "Browse0".)
    expect(tabs.map((t) => t.textContent?.replace(/\d+$/, ""))).toEqual(["Browse", "Buying", "Selling", "Deliver for pay", "Wanted", "Free"]);
    // One word each, except Deliver for pay (owner 2026-12-12, pop-up: the tab says it pays).
    for (const t of tabs) if (!t.textContent?.startsWith("Deliver for pay")) expect(t.textContent).toMatch(/^\S+$/);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs.length).toBeGreaterThan(2);
  });

  it("lead 10-28: Accept and Cancel sale ask in an in-app sheet, never window.confirm; nothing runs until its button", async () => {
    // @mutate src/components/declutter/DeclutterOffersSection.tsx |             onClick={() => setAccepting(true)} |             onClick={() => act.mutate({ action: "accept" })}
    // @mutate src/components/declutter/DeclutterSalesWaiting.tsx |                     onClick={() => l.item_id && setAsking({ itemId: l.item_id, kind })}\n                  > |                   onClick={() => { if (l.item_id) cancel.mutate({ itemId: l.item_id, kind }); }}\n                  >
    const confirmSpy = vi.spyOn(window, "confirm");
    everything();
    at("/declutter?tab=selling");
    // 5 s, not the 1 s default: the Selling tab mounts several lazy sections first, and on a loaded CI shard the region
    // arrived after 1 s (shard 4 of runs 41494619699 and 41503903061, same code green on reruns).
    const onMine = await screen.findByRole("region", { name: "Offers on your items" }, { timeout: 5000 });
    fireEvent.click(within(onMine).getByRole("button", { name: "Accept" }));
    let sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("Sell it for $25?");
    expect(sheet).toHaveTextContent("every other offer on it closes, and the buyer gets 24 hours to pay.");
    expect(state.calls).toEqual([]);
    fireEvent.click(within(sheet).getByRole("button", { name: "Accept" }));
    await vi.waitFor(() => expect(state.calls).toEqual([["respond", "o1", "accept", null]]));
    await vi.waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); expect(screen.getByRole("button", { name: "Cancel sale" })).toBeEnabled(); });
    fireEvent.click(screen.getByRole("button", { name: "Cancel sale" }));
    sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("Cancel this sale?");
    expect(sheet).toHaveTextContent("You'll get a Declutter strike");
    fireEvent.click(within(sheet).getByRole("button", { name: "Keep the sale" }));
    await vi.waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); expect(screen.getByRole("button", { name: "Cancel sale" })).toBeEnabled(); });
    expect(state.calls).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel sale" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel sale" }));
    await vi.waitFor(() => expect(state.calls[1]).toEqual(["cancel_sale", "i9"]));
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it("owner 10-28: no Wanted tab and no \"Can't find it?\" link while 'declutter_wanted' is off; ?tab=wanted opens Browse", async () => {
    state.wantedOn = false;
    at("/declutter?tab=wanted");
    await screen.findByRole("tablist", { name: "Declutter view" });
    expect(screen.getAllByRole("tab").map((t) => t.textContent?.replace(/\d+$/, ""))).toEqual(["Browse", "Buying", "Selling", "Deliver for pay", "Free"]);
    expect(tab(/^Browse/)).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("Nothing for sale on Declutter yet.")).toBeInTheDocument();
    expect(screen.queryByTestId("declutter-wanted-link")).toBeNull();
    expect(screen.queryByText(/Wanted/)).toBeNull();
    // The empty state's pills: Sell an item only, never a link to a Wanted tab that is not there.
    expect(screen.getByRole("link", { name: "Sell an item" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Post what you're looking for" })).toBeNull();
  });

  it("owner 10-28: with 'declutter_wanted' off, a search that finds nothing has no \"Can't find it?\" link either", async () => {
    state.wantedOn = false;
    at("/declutter?q=sofa");
    expect(await screen.findByText("Nothing matches that search.")).toBeInTheDocument();
    expect(screen.getByTestId("declutter-clear-search")).toBeInTheDocument();
    expect(screen.queryByTestId("declutter-wanted-link")).toBeNull();
  });

  // Audit 1110 F311: a zip code in the search box is a location question, answered with the way to Distance.
  // @mutate src/components/declutter/DeclutterBrowseView.tsx |   const zipSearch = /^\d{5}$/.test(q); |   const zipSearch = false;
  // FTU-0717 (Q4-93): the ZIP itself is offered as where to look ("Show items near 70808"); the lookup and what it
  // does are covered in src/test/fixQueue1203/q4-93.test.tsx.
  it("searching a zip code offers to show items near that ZIP", async () => {
    at("/declutter?q=70808");
    expect(await screen.findByText("Looking for items near 70808?")).toBeInTheDocument();
    expect(screen.getByText("Search looks at the words in a listing. Use this ZIP code to see items near it.")).toBeInTheDocument();
    expect(screen.queryByText("Nothing matches that search.")).toBeNull();
    expect(screen.getByTestId("declutter-zip-near")).toHaveTextContent("Show items near 70808");
  });

  // Audit 11-10 F310: "lamb" found nothing while "lamp" had items; a one-typo search is offered the one that finds them.
  // @mutate src/components/declutter/DeclutterBrowseView.tsx |                 {nearFinds && ( |                 {false && (
  // @mutate src/lib/declutter/searchMatch.ts |     const near = [...vocab].find((v) => v.length >= 4 && oneEditApart(w, v))\n | const near = [...vocab].find((v) => v.length >= 4 && v === w)\n
  it("a one-letter typo that finds nothing offers the search that would", async () => {
    state.live = [{ ...ITEM, id: "e2", seller_id: "s9", title: "Brass Floor Lamp" }];
    at("/declutter?q=lamb");
    expect(await screen.findByText("Nothing matches that search.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Search for lamp instead" }));
    expect(await screen.findByText("Brass Floor Lamp")).toBeInTheDocument();
  });

  it("a search with no near word offers nothing (no guess)", async () => {
    state.live = [{ ...ITEM, id: "e3", seller_id: "s9", title: "Brass Floor Lamp" }];
    at("/declutter?q=sofa");
    expect(await screen.findByText("Nothing matches that search.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Search for .* instead$/ })).toBeNull();
  });

  // Audit 1110 F311: an emoji alone has no words to match, so every item shows; the list says so.
  // @mutate src/components/declutter/DeclutterBrowseView.tsx |   const wordlessSearch = q !== "" && searchWords(query).length === 0; |   const wordlessSearch = false;
  it("searching only an emoji shows every item with a 'Search with words' line", async () => {
    state.live = [{ ...ITEM, id: "e1", seller_id: "s9", title: "Brass Floor Lamp" }];
    at(`/declutter?q=${encodeURIComponent("🪑")}`);
    expect(await screen.findByText("Brass Floor Lamp")).toBeInTheDocument();
    expect(screen.getByText(/Search with words, like chair/)).toHaveAttribute("data-search-wordless");
    expect(screen.queryByText("Nothing matches that search.")).toBeNull();
  });

  // OWN-FREE (owner via the lead, 2026-10-30): a Free tab next to Wanted, for everyone (the Free section has no
  // switch of its own), listing the live free items by Browse's own read and "Free" rule; the member's own show too,
  // marked "Yours" (owner 2026-11-16, as on Browse).
  // @mutate src/components/declutter/DeclutterHomeView.tsx |         { value: "free", label: "Free", labelKey: "decl.tab.free" },\n |
  // @mutate src/components/declutter/DeclutterHomeView.tsx |               : view === "free" ? <FreeView userId={user.id} /> |               : view === "free" ? <WantedView />
  // @mutate src/components/declutter/DeclutterFreeView.tsx | const FREE_ONLY = { ...NO_FILTERS, freeOnly: true }; | const FREE_ONLY = { ...NO_FILTERS };
  // @mutate src/components/declutter/DeclutterFreeView.tsx | const theirs = (items.data ?? []).filter((i) => i.seller_id !== userId); | const theirs = items.data ?? [];
  // @mutate src/components/declutter/DeclutterHomeView.tsx | const MINE_TABS_FREE = [...MINE_TABS, "free"] as const; | const MINE_TABS_FREE = [...MINE_TABS] as const;
  it("the Free tab lists the live free items, never your own (owner 11-25, #40), and says so when there are none", async () => {
    state.live = [
      { ...ITEM, id: "f1", seller_id: "s9", title: "Free Bookshelf", price_cents: 0, current_price_cents: 0 },
      { ...ITEM, id: "f2", seller_id: "s9", title: "Brass Floor Lamp" },
      { ...ITEM, id: "f3", seller_id: "u1", title: "My Own Free Crib", price_cents: 0, current_price_cents: 0 },
    ];
    const first = at("/declutter?tab=free");
    expect(await screen.findByText("Free Bookshelf")).toBeInTheDocument();
    expect(tab(/^Free/)).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("Brass Floor Lamp")).toBeNull();
    expect(screen.queryByText("My Own Free Crib")).toBeNull();
    expect(screen.getByText("Free Bookshelf").closest("li")?.querySelector("[data-card-mine]")).toBeNull();
    expect(screen.getByTestId("declutter-free-list").querySelectorAll("li").length).toBe(1);
    first.unmount();
    // Wanted off: Free is still a tab.
    state.wantedOn = false;
    state.live = [{ ...ITEM, id: "f2", seller_id: "s9", title: "Brass Floor Lamp" }];
    at("/declutter?tab=free");
    expect(await screen.findByText("Nothing free right now.")).toBeInTheDocument();
    expect(tab(/^Free/)).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("Brass Floor Lamp")).toBeNull();
  });

  it("lead 10-28 (shot 04): a search that finds nothing says so, never \"Opens soon\", with Show all items and the Wanted link", async () => {
    // Nothing listed at all (an early-preview section) AND a search in the address: the search's answer wins.
    at("/declutter?q=sofa");
    expect(await screen.findByText("Nothing matches that search.")).toBeInTheDocument();
    expect(screen.queryByText("Opens soon")).toBeNull();
    expect(screen.queryByText("Nothing for sale on Declutter yet.")).toBeNull();
    expect(screen.getByTestId("declutter-wanted-link")).toBeInTheDocument();
    const clear = screen.getByTestId("declutter-clear-search");
    expect(clear).toHaveTextContent("Show all items");
    fireEvent.click(clear);
    expect(await screen.findByText("Nothing for sale on Declutter yet.")).toBeInTheDocument();
    expect(screen.queryByTestId("declutter-clear-search")).toBeNull();
  });

  // A3-99 (audit 7, 11-01): the link under an empty search carries the words into the open Wanted form.
  // @mutate src/components/declutter/DeclutterBrowseWanted.tsx |   const to = what \|\| category ? wantedAskHref(what, category) : WANTED_POST_PATH; // DEC-451 |   const to = "/declutter?tab=wanted";
  // @mutate src/components/declutter/DeclutterBrowseWanted.tsx | {what ? t("decl.askFor", { what }) : t("decl.postWanted")} | Post what you're looking for
  // @mutate src/components/declutter/DeclutterBrowseView.tsx |                 <WantedLink query={query} category={filters.category} guest={!member} />\n |                 <WantedLink guest={!member} />\n
  it("A3-99: under a search that found nothing, the link reads Ask for “treadmill” and opens the form with the words", async () => {
    at("/declutter?q=Treadmill");
    expect(await screen.findByText("Nothing matches that search.")).toBeInTheDocument();
    const link = screen.getByTestId("declutter-wanted-link");
    expect(link).toHaveTextContent("Can't find it? Ask for “Treadmill”");
    expect(link).toHaveAttribute("href", "/declutter?tab=wanted&post=1&what=Treadmill");
  });

  it("owner 10-28: Browse's \"Can't find it? Post what you're looking for\" opens the Wanted tab, under the list and in the no-results state", async () => {
    // Nothing for sale at all (owner 2026-10-30): the empty state's own pill, "Post what you're looking for", beside
    // "Sell something", and no "Opens soon".
    const empty = at("/declutter");
    expect(await screen.findByText("Nothing for sale on Declutter yet.")).toBeInTheDocument();
    expect(screen.queryByText("Opens soon")).toBeNull();
    // Owner 11-02 (1.0.4): one line, the same shape as Jobs' ("New jobs show up here as people post them.").
    expect(screen.getByText("New items show up here as people list them.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Post what you're looking for" })).toHaveAttribute("href", "/declutter?tab=wanted&post=1"); // DEC-451
    expect(screen.getByRole("link", { name: "Sell an item" })).toHaveAttribute("href", "/declutter/sell");
    empty.unmount();
    // A list: the link closes the end card under the cards.
    state.live = [{ ...ITEM, id: "i40", seller_id: "s9", title: "Brass Floor Lamp" }];
    at("/declutter");
    expect(await screen.findByText("Brass Floor Lamp")).toBeInTheDocument();
    const link = within(screen.getByTestId("browse-end-card")).getByTestId("declutter-wanted-link");
    fireEvent.click(link);
    expect(await screen.findByRole("heading", { name: "Your Wanted posts" })).toBeInTheDocument();
    expect(tab(/^Wanted/)).toHaveAttribute("aria-selected", "true");
    // DEC-451: the link opens the form (post=1); the tab then drops the flag once the form is open.
    await waitFor(() => expect(where).toBe("/declutter?tab=wanted"));
    // The way back: the Browse tab, right there in the same row.
    fireEvent.click(tab(/^Browse/));
    expect(await screen.findByText("Brass Floor Lamp")).toBeInTheDocument();
    expect(where).toBe("/declutter");
  });

  it("owner 10-19: a status box shows only its list (highlighted); tapping it again shows every list", async () => {
    everything();
    const { container } = at("/declutter?tab=selling");
    expect(await screen.findByRole("heading", { name: /^Your listings/ })).toBeInTheDocument();
    const offers = () => container.querySelector('[data-status-box="offers"]') as HTMLElement;
    expect(offers()).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(offers());
    expect(await screen.findByRole("region", { name: "Offers on your items" })).toBeInTheDocument();
    expect(offers()).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("heading", { name: /^Your listings/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Waiting for the buyer to pay" })).toBeNull();
    expect(where).toContain("status=offers");
    fireEvent.click(offers());
    expect(await screen.findByRole("heading", { name: /^Your listings/ })).toBeInTheDocument();
    expect(offers()).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("heading", { name: "Waiting for the buyer to pay" })).toBeInTheDocument();
  });

  // DA-3 + DA-4 (Declutter audit 2026-10-30, shots da-seller-claimed-mid-wk375, da-claim-after-wk375): a FREE item
  // someone claimed read as a sale on both sides ("Waiting for the buyer to pay", "Cancel sale", "To be paid",
  // "Sold: pickup and payout"; the claimer's "Your cart · 1 to check out" over a "Checkout" card). Free lines now use
  // give-away words; a paid line beside them keeps the sale words (the class: every waiting kind on both tabs).
  // @mutate src/components/declutter/DeclutterSalesWaiting.tsx |     ["free", waiting.filter((l) => l.price_cents === 0 && l.source !== "swap")], |     ["paid", waiting.filter((l) => l.price_cents === 0 && l.source !== "swap")],
  // @mutate src/components/declutter/DeclutterSalesWaiting.tsx |   return free === waiting.length ? t("dsl.sw.claimed") : t("dsl.sw.waiting"); |   return t("dsl.sw.toBePaid");
  // @mutate src/components/declutter/DeclutterTabParts.tsx | sold.every((l) => l.price_cents === 0) ? t("dsl.givenTitle") | false ? t("dsl.givenTitle")
  // @mutate src/components/declutter/DeclutterCartWords.tsx |   return claimsOnly ? { title: t("dbuy.cart.claimed"), todoWords: t("dbuy.cart.toChoose") } : | return false ? { title: t("dbuy.cart.claimed"), todoWords: t("dbuy.cart.toChoose") } :
  // @mutate src/components/declutter/DeclutterCartWords.tsx |   if (allFree) { |   if (false) {
  // @mutate src/lib/i18n/enDeclSellTabs.ts |   "dsl.sw.free.body": "No strike for a free item. |   "dsl.sw.free.body": "You'll get a Declutter strike. No strike for a free item.
  // @mutate src/components/declutter/DeclutterSalesWaiting.tsx | toast(kind === "paid" ? | toast(kind !== "never" ?
  it("DA-3/DA-4: a free claim reads as a give-away on Selling and on Buying, never as a sale", async () => {
    const FREE = { ...LINE, price_cents: 0, porch_ok: true };
    state.mine = [ITEM];
    state.offers = [];
    state.cart = [
      { ...FREE, line_id: "f1", item_id: "if1", item_title: "Free mug", my_side: "seller", seller_id: "u1" },
      { ...FREE, line_id: "f2", item_id: "if2", item_title: "Free rug", my_side: "seller", seller_id: "u1", status: "paid", order_id: "ord-given", order_status: "paid", handover: "porch" },
      { ...FREE, line_id: "f3", item_id: "if3", item_title: "Free vase", my_side: "buyer", seller_id: "s2" },
    ];
    const { container, unmount } = at("/declutter?tab=selling");
    const claimed = await screen.findByRole("region", { name: "Spoken for, they're choosing a pickup" });
    expect(within(claimed).getByText(/They're choosing how to pick it up/)).toBeInTheDocument();
    expect(within(claimed).getByRole("button", { name: "Cancel this pickup" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Waiting for the buyer to pay" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel sale" })).toBeNull();
    expect(container.querySelector('[data-status-box="waiting"]')?.textContent ?? "").toMatch(/^Spoken for/);
    expect(screen.getByRole("heading", { name: /^Given away: pickup/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /^Sold: pickup and payout/ })).toBeNull();
    fireEvent.click(within(claimed).getByRole("button", { name: "Cancel this pickup" }));
    const sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("Cancel this pickup?");
    expect(within(sheet).getByRole("button", { name: "Keep the pickup" })).toBeInTheDocument();
    // B100 (owner 2026-10-30, 20261030132149): cancelling a free claim gives no strike and the item goes back up.
    expect(sheet).toHaveTextContent("No strike for a free item.");
    expect(sheet).toHaveTextContent("it goes back up so others can ask for it.");
    expect(sheet).not.toHaveTextContent(/Declutter strike|comes down/);
    const said = vi.mocked(toast);
    said.mockClear();
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel this pickup" }));
    await vi.waitFor(() => expect(state.calls).toContainEqual(["cancel_sale", "if1"]));
    await vi.waitFor(() => expect(said).toHaveBeenCalledWith("Pickup cancelled. It's back up."));
    unmount();

    // A paid sale waiting beside the free claim keeps the sale words; the chip names both.
    state.cart = [...state.cart, { ...LINE, line_id: "p1", item_id: "ip1", item_title: "Paid lamp", my_side: "seller", seller_id: "u1" }];
    const both = at("/declutter?tab=selling");
    expect(await screen.findByRole("region", { name: "Waiting for the buyer to pay" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Spoken for, they're choosing a pickup" })).toBeInTheDocument();
    expect(both.container.querySelector('[data-status-box="waiting"]')?.textContent ?? "").toMatch(/^Waiting/);
    both.unmount();

    // The claimer: no cart, no checkout.
    state.cart = state.cart.filter((l) => (l as { line_id: string }).line_id === "f3");
    at("/declutter?view=buying");
    expect(await screen.findByRole("heading", { name: /^Yours for free/ })).toHaveTextContent("to choose a pickup");
    expect(screen.getByRole("heading", { name: "Choose how you'll get it" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /^Your cart/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Checkout" })).toBeNull();
  });

  it("Buying: the cart, the offers you sent and your purchases, every old action still there", async () => {
    everything();
    at("/declutter?view=buying");
    expect(await screen.findByRole("heading", { name: /^Your cart/ })).toBeInTheDocument();
    // LEAD-DECL-SEARCHBAR (2026-10-31): no "Search all sections" bar; LEAD-SEARCH-ALL-TABS (owner 2026-10-31): the
    // search is the icon by the gear on Buying too, matching Jobs (the icon and its place: sellingDash.test.tsx).
    expect(screen.getByRole("link", { name: "Search jobs and items" })).toHaveAttribute("href", "/search");
    for (const a of BEFORE_ACTIONS.buying) expect(screen.getAllByRole(a.role, { name: a.name }).length).toBeGreaterThan(0);
    const sent = screen.getByRole("region", { name: "Your offers" });
    // A seller's counter waits on the buyer: Accept / Answer with a price / Say no, here.
    expect(within(sent).getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(within(sent).getByRole("button", { name: "Answer with a price" })).toBeInTheDocument();
    expect(within(sent).getByRole("button", { name: "Say no" })).toBeInTheDocument();
    expect(screen.getByText("paid order ord-bought as buyer")).toBeInTheDocument();
    // Nothing of the seller's side.
    expect(screen.queryByText("paid order ord-sold as seller")).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel sale" })).toBeNull();
    expect(screen.queryByRole("heading", { name: /^Offers on your items/ })).toBeNull();
  });

  // Lead 2026-10-28 (Buying, calmer; shot round2/buying-paid-375-light.png): "Your cart is empty." and "You haven't
  // made any offers." sat above a purchase. Under "All" an empty list is left out; with nothing at all the tab says so
  // ONCE; a chosen chip still shows its own list's empty state.
  // @mutate src/components/declutter/DeclutterBuyingViews.tsx |   const showCart = trk.ready && (only === null \|\| only === "needs_you") && (trk.checkouts > 0 \|\| settling.settling); |   const showCart = trk.ready;
  // @mutate src/components/declutter/DeclutterBuyingViews.tsx |       {trk.ready && !orders && offers.has === false && !settling.settling && freeAsks.data?.length === 0 && !buyerTrades.isLoading | {false && !buyerTrades.isLoading
  it("lead 10-28: Buying shows no empty list beside a purchase, and one empty state when there is nothing at all", async () => {
    state.cart = [{ ...LINE, line_id: "l3", item_id: "i10", item_title: "Vase", status: "paid", order_id: "ord-bought", order_status: "paid", handover: "pickup_home" }];
    // ?status=done with nothing done (a group that just emptied): every order shows, never a blank tab.
    const first = at("/declutter?tab=buying&status=done");
    expect(await screen.findByText("paid order ord-bought as buyer")).toBeInTheDocument();
    expect(screen.queryByText("Your cart is empty.")).toBeNull();
    expect(screen.queryByRole("region", { name: "Your cart" })).toBeNull();
    expect(screen.queryByText("You haven't made any offers.")).toBeNull();
    expect(screen.queryByText("Nothing bought yet.")).toBeNull();
    first.unmount();

    state.cart = [];
    const second = at("/declutter?tab=buying");
    expect(await screen.findByText("Nothing bought yet.")).toBeInTheDocument();
    expect(screen.queryByText("Your cart is empty.")).toBeNull();
    expect(screen.queryByText("You haven't made any offers.")).toBeNull();
    expect(screen.queryByText(/^Nothing bought yet\. After you pay/)).toBeNull();
    // Exactly one empty state on the tab.
    expect(screen.getAllByText(/^Nothing bought yet\.$|cart is empty|haven't made any offers|^Nothing bought yet\. After/).length).toBe(1);
    second.unmount();

    // Owner 10-28 tracker: a chip shows only when it holds orders, so an old or stale ?status= (the retired "cart" chip,
    // or a group that just emptied) shows the one empty state, never a blank tab.
    at("/declutter?tab=buying&status=cart");
    expect(await screen.findByText("Nothing bought yet.")).toBeInTheDocument();
    expect(screen.queryByText("Your cart is empty.")).toBeNull();
  });

  // Builder 187 (seen by Builder 185 in the stage preview; the same views run in the app): a member whose only Buying
  // was an open free ask read "Nothing bought yet. When a seller accepts your offer..." above "Free items you asked
  // for", and a live free listing nobody had asked for showed a "Requests (0)" button.
  // @mutate src/components/declutter/DeclutterBuyingViews.tsx | && !settling.settling && freeAsks.data?.length === 0 && !buyerTrades.isLoading | && !settling.settling && !buyerTrades.isLoading
  // @mutate src/components/declutter/DeclutterMyListingsView.tsx | const requestsPill = asks > 0 ? ( | const requestsPill = item.current_price_cents === 0 ? (
  it("Q2693 Q2694: an open free ask is not 'Nothing bought yet', and a free listing shows Requests only once someone asked", async () => {
    state.freeAsks = [{ id: "fr1", item_id: "i9", status: "open", created_at: "2026-11-01", declutter_items: { title: "Free lamp" } }];
    const buying = at("/declutter?tab=buying");
    const asks = await screen.findByRole("region", { name: "Free items you asked for" });
    expect(within(asks).getByText("You asked for Free lamp")).toBeInTheDocument();
    await new Promise((res) => setTimeout(res, 20));
    expect(screen.queryByText("Nothing bought yet.")).toBeNull();
    buying.unmount();

    const free = [{ ...ITEM, id: "i1", title: "Free chair", price_cents: 0, current_price_cents: 0 }, { ...ITEM, id: "i2", title: "Free desk", price_cents: 0, current_price_cents: 0 }];
    expect(free.length).toBeGreaterThan(1);
    state.mine = free;
    state.freeCounts = new Map([["i2", 2]]);
    at("/declutter?tab=selling");
    await screen.findAllByText("Free chair");
    expect(await screen.findByRole("link", { name: "Who asked (2)" })).toHaveAttribute("href", "/declutter/item/i2#free-requests");
    expect(screen.queryByRole("link", { name: /^Requests \(0\)/ })).toBeNull();
    expect(document.querySelectorAll("[data-free-request-count]").length).toBe(1);
    // Audit 12-1 #54: the pill has its own line under the title, never in the row's right-hand actions beside it.
    const pill = document.querySelector("[data-free-request-count]") as HTMLElement;
    expect(pill.closest("[data-free-request-line]")).not.toBeNull();
    expect(pill.closest("[data-listing-actions]")).toBeNull();
  });

  // Owner 2026-10-28: "buyers and sellers need a very organized way to keep track of all their purchases". Buying is an
  // order tracker like Jobs > Posted. The class: the chips are exactly the ORDER_BUCKETS groups that hold orders, in
  // that order, and each chip's count is exactly how many orders (a checkout, a paid order, one that ended) it shows.
  // Offers are their own group and never a chip.
  // @mutate src/components/declutter/BuyingOrders.tsx |   counts.needs_you = homeRows.length; |   counts.needs_you = checkouts;
  // @mutate src/components/declutter/BuyingOrders.tsx |     const bucket: OrderBucket = needsYouOrders.has(o.orderId) ? "needs_you" : | const bucket: OrderBucket = false ? "needs_you" :
  // @mutate src/components/declutter/BuyingOrders.tsx |   counts.cancelled += ended.length; |   counts.cancelled += 0;
  // @mutate src/components/declutter/BuyingOrders.tsx |   return ORDER_BUCKETS.filter((b) => counts[b.key] > 0).map( |   return ORDER_BUCKETS.map(
  // @mutate src/components/declutter/DeclutterBuyingViews.tsx | scope={(id) => !refunded(id)} show={(id) => only === null \|\| trk.views.get(id)?.bucket === only} /> | scope={(id) => !refunded(id)} />
  // Audit DB-6 (2026-10-30): a seller's counter to answer sat under every order, below the fold. It now comes before
  // the orders; offers that wait on the seller stay below them.
  // @mutate src/components/declutter/DeclutterBuyingViews.tsx |       {offers.has && offers.toAnswer && <OffersSection side="buyer" only={only} />}\n |
  // @mutate src/components/declutter/DeclutterBuyingViews.tsx |     toAnswer: mine.some((o) => o.status === "open" && o.awaiting === "buyer"), |     toAnswer: false,
  it("DB-6: a counter to answer puts Your offers above the orders; offers waiting on the seller stay below", async () => {
    const paid = { ...LINE, line_id: "p1", item_id: "p1", item_title: "Desk", status: "paid", order_id: "o-done", order_status: "handed_over", handover: "porch" };
    const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    for (const [awaiting, offersFirst] of [["buyer", true], ["seller", false]] as const) {
      state.offers = [{ ...OFFER, my_side: "buyer", awaiting, item_id: "i7", item_title: "Rug" }];
      state.cart = [paid];
      const { unmount } = at("/declutter?tab=buying");
      const order = await screen.findByText("paid order o-done as buyer");
      const offers = await screen.findByRole("region", { name: "Your offers" });
      expect([awaiting, before(offers, order)]).toEqual([awaiting, offersFirst]);
      expect(screen.getAllByRole("region", { name: "Your offers" })).toHaveLength(1);
      unmount();
    }
  });

  it("owner 10-28: Buying is an order tracker: one chip per group that holds orders, each count = the orders it shows", async () => {
    const LATER = new Date(Date.now() + 48 * 3_600_000).toISOString();
    state.offers = [{ ...OFFER, my_side: "buyer", awaiting: "seller", item_id: "i7", item_title: "Rug" }];
    state.cart = [
      LINE, // a checkout to pay: Needs you
      { ...LINE, line_id: "p1", item_id: "p1", item_title: "Porch lamp", status: "paid", order_id: "o-porch", order_status: "paid", handover: "porch" }, // pick a day: Needs you
      { ...LINE, line_id: "p2", item_id: "p2", item_title: "Desk", status: "paid", order_id: "o-booked", order_status: "paid", handover: "pickup_home" }, // booked: Needs you (owner 11-11, option b: a Home To-do row)
      { ...LINE, line_id: "p3", item_id: "p3", item_title: "Sofa", status: "paid", order_id: "o-helpr", order_status: "paid", handover: "delivery" }, // finding a Helpr: Waiting
      { ...LINE, line_id: "p4", item_id: "p4", item_title: "Mug", status: "paid", order_id: "o-done", order_status: "handed_over", handover: "porch" }, // Done
      { ...LINE, line_id: "p5", item_id: "p5", item_title: "Vase", status: "paid", order_id: "o-refunded", order_status: "refunded", handover: "pickup_home" }, // Cancelled
      { ...LINE, line_id: "p6", item_id: "p6", item_title: "Rake", status: "missed" }, // ended unpaid: Cancelled
      { ...LINE, line_id: "s1", item_id: "s1", item_title: "Shelf", my_side: "seller", seller_id: "u1", status: "paid", order_id: "ord-sold", order_status: "paid", handover: "porch" },
    ];
    state.bookings = [{ order_id: "o-booked", slot_start: LATER, slot_end: LATER, porch_mode: null, porch_until: null }];
    const { container } = at("/declutter?tab=buying");
    await screen.findByText("paid order o-porch as buyer");
    // Owner 11-11 (F363, option b): Needs you is exactly the Home To-do list's Buying rows (the checkout, the porch
    // order, the booked pickup), so it counts 3 and nothing is Upcoming; the chip, its cards and the badge agree.
    const want: [string, string, number][] = [["needs_you", "Needs you", 3], ["waiting", "Waiting", 1], ["done", "Done", 1], ["cancelled", "Cancelled", 2]];
    await vi.waitFor(() => {
      const boxes = Array.from(container.querySelectorAll("[data-status-box]")) as HTMLElement[];
      expect(boxes.map((b) => [b.getAttribute("data-status-box"), b.querySelector("[data-chip-label]")?.textContent, Number(b.getAttribute("data-count"))])).toEqual(want);
    });
    expect(container.querySelector("[data-status-all]")?.getAttribute("data-count")).toBe("7");
    // The guard the owner asked for: the Needs you chip equals the Home To-do Buying count for the same fixture.
    const home = deriveNeedsYouTodos({ postedJobs: [], pendingApplicantCounts: {}, appliedApps: [], shopOrders: [], backout: new Map(), declutterCart: state.cart as never, declutterOffers: state.offers as never })
      .filter((x) => x.section === "declutter" && x.to.includes("tab=buying")).length;
    expect(Number(container.querySelector('[data-status-box="needs_you"]')?.getAttribute("data-count"))).toBe(home);
    expect(tab(/^Buying/)).toHaveAccessibleName(new RegExp(String(home)));
    // Offers are their own group, never a chip.
    expect(screen.getByRole("region", { name: "Your offers" })).toBeInTheDocument();
    const shown = () =>
      container.querySelectorAll("[data-paid-marker]").length + container.querySelectorAll('section[aria-label^="Checkout"]').length + container.querySelectorAll("[data-ended-line]").length;
    expect(shown()).toBe(7);
    expect(screen.queryByText("paid order ord-sold as seller")).toBeNull();
    let checked = 0;
    for (const [key, , n] of want) {
      fireEvent.click(container.querySelector(`[data-status-box="${key}"]`) as HTMLElement);
      await vi.waitFor(() => expect(where).toContain(`status=${key}`));
      await vi.waitFor(() => expect(shown(), key).toBe(n));
      checked++;
    }
    expect(checked).toBeGreaterThan(3);
    // Cancelled shows the refunded order and the checkout that ran out, and says nothing was charged for it.
    expect(screen.getByText("paid order o-refunded as buyer")).toBeInTheDocument();
    expect(screen.getByText(/The time to check out ran out\. Nothing was charged\./)).toBeInTheDocument();
  });

  // Q2630 (audit 1102c R5): a paid order refunded in full sat under Your orders as if still in progress. It is filed
  // under Ended now, beside the checkouts that ran out, and drawn once.
  // @mutate src/components/declutter/DeclutterBuyingViews.tsx | scope={(id) => !refunded(id)} show= | show=
  // @mutate src/components/declutter/DeclutterBuyingViews.tsx |           {endedOrders > 0 && <PaidOrders side="buyer" views={trk.views} scope={refunded} ended />} |
  // @mutate src/components/declutter/DeclutterTabParts.tsx | (l) => l.my_side === side && (!scope \|\| !l.order_id \|\| scope(l.order_id)) | (l) => l.my_side === side
  it("Q2630: a refunded order is filed under Ended, not under Your orders", async () => {
    state.cart = [
      { ...LINE, line_id: "p2", item_id: "p2", item_title: "Desk", status: "paid", order_id: "o-live", order_status: "paid", handover: "pickup_home" },
      { ...LINE, line_id: "p5", item_id: "p5", item_title: "Vase", status: "paid", order_id: "o-refunded", order_status: "refunded", handover: "pickup_home" },
    ];
    at("/declutter?tab=buying");
    const ended = await screen.findByRole("region", { name: "Ended" });
    expect(within(ended).getByText("paid order o-refunded as buyer")).toBeInTheDocument();
    expect(within(ended).queryByText("paid order o-live as buyer")).toBeNull();
    const yours = screen.getByRole("heading", { name: "Your orders" }).closest("section") as HTMLElement;
    expect(within(yours).getByText("paid order o-live as buyer")).toBeInTheDocument();
    expect(within(yours).queryByText("paid order o-refunded as buyer")).toBeNull();
    expect(screen.getAllByText("paid order o-refunded as buyer")).toHaveLength(1);
  });

  // Q2569 (audit 1102a): a buyer with only ended orders saw "All · 2" "Cancelled · 2" (the chip repeating All) and
  // no way back to shopping. One group: no chips; nothing active: "Find something in Browse" under Ended.
  // @mutate src/components/declutter/DeclutterBuyingViews.tsx | {chips.length > 1 && <StatusBoxes | {orders && <StatusBoxes
  // @mutate src/components/declutter/DeclutterBuyingViews.tsx |           {nothingActive && ( |           {false && (
  it("Q2569: only ended orders: no chip that repeats All, and a way back to Browse", async () => {
    state.cart = [
      { ...LINE, line_id: "e1", item_id: "e1", item_title: "Rake", status: "missed" },
      { ...LINE, line_id: "e2", item_id: "e2", item_title: "Hoe", status: "missed" },
    ];
    const { container, unmount } = at("/declutter?tab=buying");
    const ended = await screen.findByRole("region", { name: "Ended" });
    expect(ended.querySelectorAll("[data-ended-line]").length).toBe(2);
    expect(container.querySelector("[data-status-box]")).toBeNull();
    expect(container.querySelector("[data-status-all]")).toBeNull();
    // Design audit 11-17 #33: "Nothing in progress." and the centred button come before the Ended list.
    const empty = container.querySelector("[data-buying-nothing-active]") as HTMLElement;
    expect(empty.textContent).toContain("Nothing in progress.");
    expect(within(empty).getByRole("link", { name: "Find something in Browse" })).toHaveAttribute("href", "/declutter");
    expect(empty.compareDocumentPosition(ended) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    // A live order beside them: the chips are back (two groups) and no Browse pointer.
    state.cart = [...state.cart, { ...LINE, line_id: "p2", item_id: "p2", item_title: "Desk", status: "paid", order_id: "o-x", order_status: "paid", handover: "pickup_home" }];
    const again = at("/declutter?tab=buying");
    await screen.findByText("paid order o-x as buyer");
    await vi.waitFor(() => expect(again.container.querySelectorAll("[data-status-box]").length).toBeGreaterThan(1));
    expect(screen.queryByRole("link", { name: "Find something in Browse" })).toBeNull();
  });

  it("Selling: your listings, the offers on your items, sales waiting to be paid and paid sales, every old action still there", async () => {
    everything();
    at("/declutter?view=selling");
    expect(await screen.findByRole("heading", { name: /^Your listings/ })).toBeInTheDocument();
    // Owner 11-13: Selling's search finds the seller's own listings (sellingDash.test.tsx); owner 11-21 (search is just the
    // icon): its magnifier opens that field.
    expect(screen.getByRole("button", { name: "Search your listings" })).toBeInTheDocument();
    for (const a of BEFORE_ACTIONS.selling) expect(screen.getAllByRole(a.role, { name: a.name }).length).toBeGreaterThan(0);
    const onMine = screen.getByRole("region", { name: "Offers on your items" });
    expect(within(onMine).getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(within(onMine).getByRole("button", { name: "Answer with a price" })).toBeInTheDocument();
    expect(within(onMine).getByRole("button", { name: "Say no" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Waiting for the buyer to pay" })).toBeInTheDocument();
    expect(screen.getByText("paid order ord-sold as seller")).toBeInTheDocument();
    // Nothing of the buyer's side.
    expect(screen.queryByText("paid order ord-bought as buyer")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Pay / })).toBeNull();
    expect(screen.queryByRole("button", { name: "Take back my offer" })).toBeNull();
  });

  it("badges: Buying and Selling say how many things need the member", async () => {
    everything();
    at("/declutter");
    await screen.findByRole("tablist", { name: "Declutter view" });
    // Buying: a cart line to check out, a counter to answer and a purchase to pick up. Selling: an offer and a sale to hand over.
    expect(tab(/^Buying/)).toHaveAccessibleName(/3/);
    expect(tab(/^Selling/)).toHaveAccessibleName(/2/);
  });

  // Audit DC-9 (lead 2026-10-30) made the Selling badge count questions too. Owner 11-11 (F363/F396): every Declutter
  // badge is the Home To-do count, which has no question rows, so the badge stays at the offer and the sale ("To
  // answer" still lists the question). The tab row still waits for the questions read (no late re-wrap).
  // @mutate src/components/declutter/SellerQuestionsToAnswer.tsx |     enabled: mine.isSuccess && ids.length > 0, |     enabled: mine.isSuccess,
  it("DC-9 / owner 11-11: the Selling badge is the To-do count (no questions); the read is made only with a listing on sale", async () => {
    everything();
    state.questions = [{ id: "q1", item_id: "i1", question: "Is it sturdy?", created_at: "2026-10-29" }];
    const first = at("/declutter");
    await screen.findByRole("tablist", { name: "Declutter view" });
    // An offer and a sale to hand over: the Home To-do's Selling rows.
    expect(tab(/^Selling/)).toHaveAccessibleName(/2/);
    expect(state.questionReads).toBe(1);
    first.unmount();
    // Nothing on sale: no question read at all.
    state.questionReads = 0;
    state.mine = [{ ...ITEM, status: "draft" }];
    at("/declutter");
    await screen.findByRole("tablist", { name: "Declutter view" });
    expect(state.questionReads).toBe(0);
  });

  it("no badge when nothing needs the member", async () => {
    at("/declutter");
    await screen.findByRole("tablist", { name: "Declutter view" });
    expect(tab(/^Buying/).textContent).toBe("Buying");
    expect(tab(/^Selling/).textContent).toBe("Selling");
  });

  // Audit posting 1030 #11: on a phone the Selling tab had no way to sell.
  // @mutate src/components/declutter/TabletSellRow.tsx | <Link to={SELL_ONE_PATH}>{t("decl.hv.sellOne")}</Link> | <span>{t("decl.hv.sellOne")}</span>
  // @mutate src/components/declutter/TabletSellRow.tsx | underline-offset-2">{t("decl.hv.otherWays")}</Link> | underline-offset-2"></Link>
  it("Selling offers Sell an item straight to the photo screen and one line to the other ways", async () => {
    state.mine = [ITEM];
    at("/declutter?tab=selling");
    await screen.findByRole("heading", { name: /^Your listings/ });
    const row = await waitFor(() => { const r = document.querySelector("[data-selling-sell]"); expect(r).not.toBeNull(); return r as HTMLElement; });
    expect(within(row).getByRole("link", { name: "Sell an item" })).toHaveAttribute("href", "/declutter/sell");
    // Lead 12-11 (land/ftud-1211): the train's second link stays on the row, over FTUD-357's one-link row.
    expect(within(row).getByRole("link", { name: "Sell a bunch, give away, or a moving sale?" })).toHaveAttribute("href", "/declutter/sell?mode=choose");
  });

  // FTUD-357: with nothing listed, the empty card carries Sell an item, so the tablet row does not repeat it.
  // @mutate src/components/declutter/TabletSellRow.tsx |   if (!mine.data \|\| !mine.data.some((i) => isListingsRow(i))) return null; |   if (!mine.data) return null;
  it("a seller with nothing listed sees Sell an item once, on the empty card", async () => {
    state.mine = [];
    at("/declutter?tab=selling");
    await waitFor(() => expect(document.querySelector("[data-seller-empty]")).not.toBeNull());
    expect(document.querySelector("[data-selling-sell]")).toBeNull();
  });

  // LEAD-SELLING-NO-SELL-BTN-PHONE (owner 2026-10-31): on a phone the + covers it, so the row is off below sm (640px)
  // and the filter chips move up; from sm to the desktop header (lg, 900px) it shows; the header has its own from lg.
  // @mutate src/components/declutter/TabletSellRow.tsx | <div className="hidden items-center gap-3 sm:flex lg:hidden" data-selling-sell=""> | <div className="flex items-center gap-3 lg:hidden" data-selling-sell="">
  it("the Sell an item row is not on a phone, only from sm until the desktop header", async () => {
    state.mine = [ITEM];
    at("/declutter?tab=selling");
    await screen.findByRole("heading", { name: /^Your listings/ });
    const cls = (document.querySelector("[data-selling-sell]") as HTMLElement).className.split(/\s+/);
    expect(cls).toEqual(expect.arrayContaining(["hidden", "sm:flex", "lg:hidden"]));
    expect(cls).not.toContain("flex");
  });

  it("old link ?view=mine opens Selling and the address becomes ?tab=selling", async () => {
    state.mine = [ITEM];
    at("/declutter?view=mine");
    expect(await screen.findByRole("heading", { name: /^Your listings/ })).toBeInTheDocument();
    expect(tab(/^Selling/)).toHaveAttribute("aria-selected", "true");
    await vi.waitFor(() => expect(where).toBe("/declutter?tab=selling"));
  });

  // Audit posting 1030 #3: the address rewrite threw away the router state, so the sheet never opened after a real Post.
  // @mutate src/components/declutter/DeclutterHomeView.tsx |     }, { replace: true, state: location.state }); |     }, { replace: true });
  it("an old ?view= link keeps its router state through the rewrite, so \"Your listing is live\" stays open", async () => {
    state.mine = [ITEM];
    at("/declutter?view=selling", { justListed: { itemId: "i1", status: "live" } });
    await vi.waitFor(() => expect(where).toBe("/declutter?tab=selling"));
    expect(await screen.findByRole("heading", { name: "Your listing is live" })).toBeInTheDocument();
  });

  it("old link ?view=cart sent to a seller (the buyer paid) opens Selling, keeping its other params", async () => {
    state.cart = [{ ...LINE, my_side: "seller", seller_id: "u1", status: "paid", order_id: "ord-sold", order_status: "paid", handover: "porch" }];
    at("/declutter?view=cart&paid=1");
    expect(await screen.findByText("paid order ord-sold as seller")).toBeInTheDocument();
    expect(tab(/^Selling/)).toHaveAttribute("aria-selected", "true");
    await vi.waitFor(() => expect(where).toBe("/declutter?paid=1&tab=selling"));
  });

  it("old link ?view=cart sent to a buyer opens Buying", async () => {
    state.cart = [LINE];
    at("/declutter?view=cart");
    expect(await screen.findByRole("button", { name: "Pay $3.85" })).toBeInTheDocument();
    await vi.waitFor(() => expect(where).toBe("/declutter?tab=buying"));
  });

  it("old link ?view=offers opens Selling for a new offer, and Buying when only a counter waits on the buyer", async () => {
    state.offers = [OFFER];
    const first = at("/declutter?view=offers");
    expect(await screen.findByRole("region", { name: "Offers on your items" })).toBeInTheDocument();
    await vi.waitFor(() => expect(where).toBe("/declutter?tab=selling"));
    first.unmount();
    state.offers = [{ ...OFFER, my_side: "buyer", awaiting: "buyer" }];
    at("/declutter?view=offers");
    expect(await screen.findByRole("region", { name: "Your offers" })).toBeInTheDocument();
    await vi.waitFor(() => expect(where).toBe("/declutter?tab=buying"));
  });

  // FTUD-360: an old ?view=offers link opens one side; a line under it points to the other side's offers.
  // @mutate src/components/declutter/DeclutterHomeView.tsx | <><OrdersUpdating /><OldOffersLinkHint side={view} /></> | <OrdersUpdating />
  it("old link ?view=offers says where the other side's offers are, with one tap there, and only on that visit", async () => {
    state.offers = [OFFER];
    const first = at("/declutter?view=offers");
    await screen.findByRole("region", { name: "Offers on your items" });
    expect(screen.getByText("Looking for offers you made on someone's item?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See them in Buying" }));
    await vi.waitFor(() => expect(where).toBe("/declutter?tab=buying"));
    expect(tab(/^Buying/)).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("Looking for offers you made on someone's item?")).toBeNull();
    expect(screen.queryByText("Looking for offers on your own items?")).toBeNull();
    first.unmount();
    state.offers = [{ ...OFFER, my_side: "buyer", awaiting: "buyer" }];
    const second = at("/declutter?view=offers");
    await screen.findByRole("region", { name: "Your offers" });
    expect(screen.getByRole("button", { name: "See them in Selling" })).toBeInTheDocument();
    second.unmount();
    at("/declutter?tab=selling");
    await screen.findByRole("heading", { name: /^Your listings/ });
    expect(document.querySelector("[data-old-offers-hint]")).toBeNull();
  });

  // D2 (Cowork audit 2026-10-20): the Buying "Offers" box read 0 above a listed
  // offer (it counted only offers waiting for the buyer's answer). The class:
  // a status box either counts exactly the rows its list shows, or its label
  // says it counts what needs you (To pay / To answer / Pick up / Pickups to do / To be paid).
  // Buying's chips are the order tracker's (owner 10-28): its count rule is the tracker test above.
  it.each([
    ["selling", "Offers on your items", { ...OFFER, my_side: "seller", awaiting: "buyer" }],
  ] as const)("D2: %s: a box never shows a count its list contradicts", async (side, region, offer) => {
    // FTU-1205: a seller with an offer on her item always has that listing (the chips show only over a list that holds something).
    state.mine = [ITEM];
    state.offers = [offer];
    const { container } = at(`/declutter?tab=${side}`);
    const list = await screen.findByRole("region", { name: region });
    const rows = list.querySelectorAll("li").length;
    expect(rows).toBe(1);
    const boxes = Array.from(container.querySelectorAll("[data-status-box]")) as HTMLElement[];
    expect(boxes.length).toBeGreaterThan(2);
    const box = container.querySelector('[data-status-box="offers"]') as HTMLElement;
    const count = Number(/\d+/.exec(box.textContent ?? "")?.[0]);
    const label = (box.textContent ?? "").replace(/\d+/, "").trim();
    const needsYouLabel = /^(To |Pick up|Hand over|Pickups to do)/.test(label);
    expect(count === rows || needsYouLabel, `box "${label}" shows ${count} above ${rows} listed`).toBe(true);
  });

  // Audit DC-9: "To answer" left out unanswered questions and showed buyer-turn offers and the settings. It counts
  // and shows the seller-turn offers AND the unanswered questions on listings on sale, and nothing else.
  // @mutate src/components/declutter/DeclutterMineViews.tsx |   const toAnswer = (todo?.sellerOffers ?? 0) + questions.count + reports.size + bundleAsks + tradeAsks + freeAsks.length; |   const toAnswer = (todo?.sellerOffers ?? 0) + reports.size + bundleAsks + tradeAsks + freeAsks.length;
  // @mutate src/components/declutter/DeclutterMineViews.tsx |       {show("offers") && <QuestionsToAnswer userId={userId} />} |
  // @mutate src/components/declutter/DeclutterOffersSection.tsx |   const myTurn = (o: MyOffer) => offerLive(o) && o.awaiting === side; |   const myTurn = (o: MyOffer) => offerLive(o);
  // @mutate src/components/declutter/DeclutterMineViews.tsx |   const tools = only === null ? ( |   const tools = true ? (
  // @mutate src/components/declutter/SellerQuestionsToAnswer.tsx | const ASKABLE = new Set(["live", "paused", "reserved"]); | const ASKABLE = new Set(["live", "paused", "reserved", "draft", "sold"]);
  // AUD31-28 (audit 2026-10-31): the Answer row opens the item at its questions, not at the top.
  // @mutate src/components/declutter/SellerQuestionsToAnswer.tsx | <Link to={`/declutter/item/${r.item_id}#declutter-questions`} | <Link to={`/declutter/item/${r.item_id}`}
  it("DC-9: To answer counts and shows the offers waiting on the seller and the unanswered questions, nothing else", async () => {
    state.mine = [ITEM, { ...ITEM, id: "i2", title: "Desk" }, { ...ITEM, id: "i3", status: "draft", title: "Draft lamp" }];
    state.offers = [OFFER, { ...OFFER, offer_id: "o9", item_id: "i2", item_title: "Desk", awaiting: "buyer" }];
    state.questions = [
      { id: "q1", item_id: "i2", question: "Does the desk come apart?", created_at: "2026-10-29" },
      // Only listings on sale (live or paused) count; a draft is not on sale.
      { id: "q2", item_id: "i3", question: "Still have it?", created_at: "2026-10-29" },
    ];
    const { container } = at("/declutter?tab=selling&status=offers");
    const qs = await screen.findByRole("region", { name: "Questions to answer" });
    expect(within(qs).getByText("Does the desk come apart?")).toBeInTheDocument();
    expect(within(qs).getByRole("link", { name: /Does the desk come apart/ })).toHaveAttribute("href", "/declutter/item/i2#declutter-questions");
    expect(within(qs).queryByText("Still have it?")).toBeNull();
    const box = container.querySelector('[data-status-box="offers"]') as HTMLElement;
    await vi.waitFor(() => expect(box.textContent).toBe("To answer · 2"));
    const offers = screen.getByRole("region", { name: "Offers on your items" });
    expect(offers.querySelectorAll("li")).toHaveLength(1);
    expect(within(offers).queryByText("Desk")).toBeNull(); // the buyer's turn: not here
    expect(container.querySelector("[data-selling-settings]")).toBeNull();
    // All: the settings and every open offer are back.
    fireEvent.click(screen.getByRole("button", { name: /^All/ }));
    expect(await screen.findByRole("link", { name: /Declutter settings/ })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Offers on your items" }).querySelectorAll("li").length).toBeGreaterThan(1);
  });

  it("DC-9: To answer with nothing waiting says so once", async () => {
    state.mine = [ITEM];
    state.offers = [{ ...OFFER, awaiting: "buyer" }];
    at("/declutter?tab=selling&status=offers");
    expect(await screen.findByText("Nothing to answer right now.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Offers on your items" })).toBeNull();
  });

  // D3 (Cowork audit 2026-10-20): the empty Selling list said 'Tap "Sell an
  // item" to start.' with no such button on the screen. The class: an empty
  // state that names an action offers that action, right there.
  it("D3: an empty Selling list offers 'Sell an item' as a button in the list itself", async () => {
    state.mine = [];
    at("/declutter?tab=selling");
    const region = await screen.findByRole("region", { name: "Your listings" });
    const btn = within(region).getByRole("button", { name: "Sell an item" });
    expect(btn).toBeVisible();
    // Whatever the empty state tells you to tap is on screen.
    for (const m of (region.textContent ?? "").matchAll(/Tap "([^"]+)"/g)) {
      expect(within(region).getByRole("button", { name: m[1] })).toBeInTheDocument();
    }
  });

  // Q2562 (Auditor 1 audit 1102a; lead 11-02: every Declutter tab uses Browse's gap under the tab row). Selling started
  // 24px lower than Buying/Wanted/Deliver: its root was space-y-6 and its first rendered child (the Sell an item row)
  // is display:none on a phone and on desktop, which still gave the next child its top margin. And Buying/Wanted
  // started 4px under the rule while Browse's first line sits 12px into its 44px Miles from row. jsdom draws no
  // layout, so the guard reads the two causes: (1) every tab but Browse sits in the one tab body that carries pt-3;
  // (2) nowhere in a tab does a space-y parent start with a base-hidden child (the stray margin).
  // Vacuity 11-07: since the page link leads Selling (owner 11-04), space-y-6 alone no longer starts with a hidden child,
  // so the old mutant was equivalent; this one puts the defect back as it was (a space-y root led by a hidden row).
  // @mutate src/components/declutter/DeclutterHomeView.tsx |     <div className="flex flex-col gap-6">\n      {/* Owner 2026-11-04: the seller's page link |     <div className="space-y-6">\n      <div className="hidden" />\n      {/* Owner 2026-11-04: the seller's page link
  // @mutate src/components/declutter/DeclutterHomeView.tsx | <div data-declutter-tab-body="" className="flex flex-1 flex-col gap-4 pt-3"> | <div data-declutter-tab-body="" className="flex flex-1 flex-col gap-4 pt-1">
  it("Q2562: every tab but Browse starts at Browse's line under the tabs, and no hidden first child pushes one lower", async () => {
    state.mine = [ITEM];
    const ready: Record<string, () => Promise<unknown>> = {
      buying: () => screen.findByText("Nothing bought yet."),
      selling: () => screen.findByRole("heading", { name: /^Your listings/ }),
      wanted: () => waitFor(() => expect(document.querySelector("[data-wanted-hub]")).not.toBeNull()),
      free: () => screen.findByText("Nothing free right now."),
    };
    let checked = 0;
    for (const [tab, settle] of Object.entries(ready)) {
      const r = at(`/declutter?tab=${tab}`);
      await settle();
      const body = document.querySelector<HTMLElement>("[data-declutter-tab-body]");
      expect(body, tab).not.toBeNull();
      expect(body!.className.split(/\s+/), tab).toEqual(expect.arrayContaining(["pt-3", "flex-1"]));
      for (const el of [body!, ...Array.from(body!.querySelectorAll<HTMLElement>("*"))]) {
        if (!/(^|\s)space-y-\d/.test(el.getAttribute("class") ?? "")) continue;
        checked++;
        const first = el.firstElementChild;
        expect(first && (first.getAttribute("class") ?? "").split(/\s+/).includes("hidden"), `${tab}: a space-y parent starts with a hidden child`).toBeFalsy();
      }
      r.unmount();
    }
    // Inventory floor: the walk really read space-y parents (Selling alone has several).
    expect(checked).toBeGreaterThan(3);
    // Browse draws its own section screen (its first row carries the 12px), so it has no tab body.
    const b = at("/declutter");
    await screen.findByRole("tablist", { name: "Declutter view" });
    expect(document.querySelector("[data-declutter-tab-body]")).toBeNull();
    b.unmount();
  });

  it("every old view value maps to one of the new tabs (none falls back to Browse)", () => {
    const todo = declutterTodo([], []);
    for (const v of ["mine", "offers", "cart"] as const) {
      expect(["buying", "selling"]).toContain(oldDeclutterView(v, todo));
      expect(["buying", "selling"]).toContain(oldDeclutterView(v, null));
    }
  });

  it("the counts: an expired cart line, a delivery order and a handed-over order need nothing", () => {
    const past = new Date(Date.now() - 1000).toISOString();
    const t = declutterTodo(
      [
        { ...LINE, checkout_by: past },
        { ...LINE, line_id: "x", status: "paid", order_id: "d1", order_status: "paid", handover: "delivery" },
        { ...LINE, line_id: "y", status: "paid", order_id: "h1", order_status: "handed_over", handover: "porch" },
        { ...LINE, line_id: "z", status: "paid", order_id: "p1", order_status: "paid", handover: "porch" },
        { ...LINE, line_id: "z2", status: "paid", order_id: "p1", order_status: "paid", handover: "porch" },
      ] as never,
      [{ ...OFFER, status: "declined" }, { ...OFFER, offer_id: "w", awaiting: "buyer" }] as never,
    );
    expect(t).toMatchObject({ toPay: 0, purchasesOpen: 1, sellerOffers: 0, buying: 1, selling: 0 });
  });

  // Audit 11-10 F363 (Medium): the Buying badge counted cart LINES (8) while Home's to-dos and the dock counted
  // checkouts, one per seller (7). One rule now: openCheckouts, read by both.
  // @mutate src/lib/declutter/tabs.ts |   const toPay = openCheckouts(cart, now).size; |   const toPay = cart.filter((l) => l.my_side === "buyer" && l.status === "in_cart" && new Date(l.checkout_by).getTime() > now).length;
  // @mutate src/lib/declutter/declutterTodos.ts |   for (const [k, lines] of openCheckouts(cart, now)) { |   for (const [k, lines] of cart.filter((l) => l.my_side === "buyer" && l.status === "in_cart").map((l) => [l.seller_id ?? l.line_id, [l]] as const)) {
  it("F363: two cart items from one seller are one checkout on the Buying badge and one to-do on Home", () => {
    const cart = [
      { ...LINE, line_id: "a", seller_id: "s1" },
      { ...LINE, line_id: "b", seller_id: "s1", item_title: "Chair" },
      { ...LINE, line_id: "c", seller_id: "s2", item_title: "Rug" },
    ] as never;
    const t = declutterTodo(cart, []);
    expect(t).toMatchObject({ toPay: 2, buying: 2 });
    const todos = deriveNeedsYouTodos({ postedJobs: [], pendingApplicantCounts: {}, appliedApps: [], shopOrders: [], backout: new Map(), declutterCart: cart as never }).filter((x) => x.id.startsWith("dc-"));
    expect(todos.length).toBe(t.toPay);
    expect(todos.map((x) => x.title).sort()).toEqual(["Check out 2 items", "Check out Rug"]);
  });

  // Audit 2026-10-28 #37 (SE2-4): the seller's Helpr notices ("A Helpr will pick it up", "Helpr pickup
  // booked", "Picked up") link the old ?view=cart, which opened the BUYER's tab for a seller whose only
  // open sale is a Helpr delivery; the buyer's "Your item is on its way" opened Selling for a member
  // who also had a porch sale open.
  // @mutate src/lib/declutter/tabs.ts |   const sellerWaiting = todo ? todo.salesOpen + todo.salesAwaitingPayment + todo.salesDelivering : 0; |   const sellerWaiting = todo ? todo.salesOpen + todo.salesAwaitingPayment : 0;
  // @mutate src/lib/declutter/tabs.ts |   const buyerWaiting = todo ? todo.toPay + todo.purchasesOpen + todo.purchasesDelivering : 0; |   const buyerWaiting = todo ? todo.toPay + todo.purchasesOpen : 0;
  it("an old ?view=cart link opens the side whose Helpr delivery is under way (#37)", () => {
    const delivering = (side: "buyer" | "seller", id: string) =>
      ({ ...LINE, line_id: id, my_side: side, status: "paid", order_id: id, order_status: "paid", handover: "delivery" });
    const sellerOnly = declutterTodo([delivering("seller", "d1")] as never, []);
    expect(sellerOnly).toMatchObject({ salesDelivering: 1, purchasesDelivering: 0, selling: 0 });
    expect(oldDeclutterView("cart", sellerOnly)).toBe("selling");
    const porchSale = { ...LINE, line_id: "p1", my_side: "seller", status: "paid", order_id: "p1", order_status: "paid", handover: "porch" };
    const buyerDelivery = declutterTodo([delivering("buyer", "d2"), porchSale] as never, []);
    expect(buyerDelivery).toMatchObject({ purchasesDelivering: 1, salesOpen: 1, buying: 0 });
    // Both sides have something: the link's usual side (Buying), not the seller's porch sale.
    expect(oldDeclutterView("cart", buyerDelivery)).toBe("buying");
    // A handed-over delivery is history: it decides nothing.
    const done = declutterTodo([{ ...delivering("seller", "d3"), order_status: "handed_over" }] as never, []);
    expect(done.salesDelivering).toBe(0);
  });
});

// @mutate src/components/declutter/DeclutterHomeView.tsx |         { value: "deliver", label: "Deliver for pay", labelKey: "decl.tab.deliver" },\n |
