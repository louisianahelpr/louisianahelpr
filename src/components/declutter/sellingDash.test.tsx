/**
 * The Selling tab, polished (owner 2026-10-28, walkthrough shots 06, 08, 15, 30 in
 * ~/.lh-shots/declutter-walk-1028/): the classes the walkthrough found, each checked on the rendered tab.
 *   1. ONE selected look in the filter row: a filled pill is always the pressed filter (a filled "Sell an item"
 *      ended the row and read as a second selected filter).
 *   2. No Explore "Search all sections" row on Selling. LEAD-DECL-SEARCHBAR (owner 2026-10-31, Deliver at 375): no
 *      such row on ANY Declutter tab; Deliver, Wanted and Free carry that search as Jobs' 40px icon right before the
 *      gear. Red on cb20b3f6b1: Deliver, Wanted and Free drew the full-width field under the tabs, and no icon.
 *   3. Every listing row: a thumbnail, ONE status line ("Not listed yet" + "Finish the listing to put it up for
 *      sale." read as two), its actions in one group (right-aligned from sm up).
 *   4. "Offers on your items" and "Sold: pickup and payout" empty: a designed empty state, not a bare sentence.
 *   5. "More ways to sell": one row (to the sell chooser, owner 2026-10-30) in a card, never a loose pill.
 *   6. The seller's settings (I can deliver, pickup times, bundle discount) in ONE area after the lists, never a
 *      card in among them.
 * The Declutter API module and the account hooks are stubbed (what each STATE renders), as in declutterTabs.test.tsx.
 *
 * @mutate src/components/ui/ToggleChip.tsx | : "border border-foreground/25 bg-background text-foreground", | : "btn-grad-primary",
 * @mutate src/components/declutter/DeclutterHomeView.tsx | title="Declutter" globalSearch={false} search={head.search} | title="Declutter" globalSearch={view === "deliver"} search={head.search}
 * LEAD-SEARCH-ALL-TABS (owner 2026-10-31): the icon is on Buying and Selling too, matching Jobs.
 * Owner 11-13: Selling's bar searches the seller's own listings in place (a field, never the Browse link).
 * @mutate src/components/declutter/DeclutterHomeView.tsx |   const sellingBar = view === "selling" |   const sellingBar = view === "never"
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx |   const list = searching ? all.filter((i) => matchesListingSearch(i, search)) : all; |   const list = all;
 * @mutate src/components/declutter/declutterSellingParts.tsx |   const hay = fold(`${item.title ?? ""} ${item.description ?? ""}`); |   const hay = fold(item.title ?? "");
 * @mutate src/components/declutter/DeclutterHomeView.tsx |   const sellingQ = mineSearch.tab === view ? mineSearch.q : ""; |   const sellingQ = mineSearch.q;
 * @mutate src/components/declutter/DeclutterHomeView.tsx | : <ExploreSearchEntry variant="icon" /> } | : <ExploreSearchEntry /> }
 * @mutate src/components/declutter/DeclutterHomeView.tsx | : <ExploreSearchEntry variant="icon" /> } | : undefined }
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | title="Declutter" subtitle={newcomer} globalSearch={false} | title="Declutter" subtitle={newcomer}
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx |                   <p data-listing-status={item.status} title={statusLine}\n |                   <p data-listing-status={item.status}>{sellerStatusLabel(item)}</p><p data-listing-status={item.status} title={statusLine}\n
 * @mutate src/components/declutter/DeclutterMineViews.tsx | pb-1 pl-3 pr-10 [mask-image:linear-gradient(to_right,#000_calc(100%-40px),transparent)] | pb-1 px-3
 * @mutate src/components/declutter/DeclutterMineViews.tsx | pb-1 pl-3 pr-10 [mask-image:linear-gradient(to_right,#000_calc(100%-40px),transparent)] | pb-1 pl-3 pr-3 [mask-image:linear-gradient(to_right,#000_calc(100%-40px),transparent)]
 * @mutate src/components/declutter/DeclutterMineViews.tsx | -mx-3 flex items-center gap-2 overflow-x-auto pb-1 | -mx-3 flex flex-wrap items-center gap-2 pb-1
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx |                 <ListingThumb row path={thumb} category={item.category} />\n |
 * @mutate src/components/declutter/DeclutterTabParts.tsx | data-seller-empty="">{children}</DeclutterEmptyCard> | data-plain="">{children}</DeclutterEmptyCard>
 * @mutate src/components/declutter/SellChooserEntry.tsx |       data-sell-chooser-entry=""\n      className="flex min-h-14 | data-sell-chooser-entry=""\n      className="rounded-full flex min-h-14
 * @mutate src/components/declutter/DeclutterHomeView.tsx |             <MyListingsView userId={userId} haulOn={haulOn} search={search} onClearSearch={onClearSearch} />\n |             <MyListingsView userId={userId} haulOn={haulOn} search={search} onClearSearch={onClearSearch} />\n            <SellingSettingsEntry />\n
 * @mutate src/components/declutter/DeclutterHomeView.tsx |           <SellingSettingsEntry />\n |
 * @mutate src/components/declutter/DeclutterHomeView.tsx | end={<>{browse?.end}<SectionSettingsButton settings={DECLUTTER_SETTINGS} /></>} | end={browse?.end}
 * @mutate src/components/declutter/DeclutterHomeView.tsx | end={<>{browse?.end}<SectionSettingsButton settings={DECLUTTER_SETTINGS} /></>} | end={<><SectionSettingsButton settings={DECLUTTER_SETTINGS} />{browse?.end}</>}
 * @mutate src/components/declutter/declutterSellingParts.tsx | path: "/declutter/settings" } as const; | path: "/declutter" } as const;
 * @mutate src/components/declutter/DeclutterMineViews.tsx |       {show("taken") && <TakenDownSection items={takenDown} ended={ended} userId={userId} />} |
 * @mutate src/components/declutter/DeclutterMineViews.tsx | .filter((i) => PAST_LISTING.has(i.status)).concat( | .filter((i) => i.status === "sold_elsewhere").concat(
 * @mutate src/components/declutter/declutterUi.tsx |   if (item.current_price_cents === 0 && item.status === "sold") return tr("decl.st.claimedWaiting"); |   void 0;
 * @mutate src/components/declutter/declutterUi.tsx |   if (item.current_price_cents === 0 && item.status === "reserved") return tr("decl.st.claimed"); |   void 0;
 * @mutate src/components/declutter/DeclutterItemView.tsx | title={t("decl.yourListing", { status: sellerStatusLabel(it, tradedFor.get(it.id) ?? null) })} | title={t("decl.yourListing", { status: t(`decl.st.${it.status}` as MsgKey) })}
 * @mutate src/components/declutter/declutterSellingParts.tsx |   const cents = SOLD.has(item.status) ? sold : item.status === "reserved" |   const cents = false ? sold : item.status === "reserved"
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx |                 <ListingPrice item={item} sold={sales.data?.get(item.id)?.cents} agreed= |                 <ListingPrice item={item} sold={item.current_price_cents} agreed=
 * @mutate src/components/declutter/declutterSellingParts.tsx |   if (cents === undefined) return null; |   if (cents === undefined) return <span data-listing-price="">{itemPriceLabel(item.current_price_cents)}</span>;
 * @mutate src/components/declutter/listingStatusLine.ts |   return paid ? `${base} · ${paid}` : base; |   return base;
 * @mutate src/components/declutter/useSoldPayouts.ts |     return orderId ? (payouts.data ?? []).find((p) => p.order_id === orderId) ?? null : null; |     return (payouts.data ?? [])[0] ?? null;
 * @mutate src/lib/declutter/soldPayout.ts |   if (saleCents === undefined \|\| saleCents === 0) return null; |   if (saleCents === undefined) return null;
 * @mutate src/lib/declutter/soldPayout.ts |       return payout.executed_at ? t("decl.pay.paidOn", { day: formatDay(payout.executed_at) }) : t("decl.pay.paid"); |       return t("decl.pay.paid");
 * @mutate src/components/declutter/DeclutterReopenListing.tsx |     mutationFn: (itemId: string) => reopenListing(itemId).then(() => itemId), |     mutationFn: async (itemId: string) => itemId,
 */
import { describe, expect, it, vi, beforeAll, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { blankComments } from "@/test/helpers/blankNonCode";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const reopenSpy = vi.hoisted(() => vi.fn(async (_id: string) => "draft"));
const withdrawSpy = vi.hoisted(() => vi.fn(async (_id: string) => undefined));
const state = {
  /** A3-78: declutter_my_handover per order (a no-show report's answer-by), and the refund request views. */
  handovers: {} as Record<string, Record<string, unknown>>,
  refunds: {} as Record<string, { request: Record<string, unknown> | null }>,
  mine: [] as unknown[],
  offers: [] as unknown[],
  cart: [] as unknown[],
  sales: new Map<string, { cents: number; orderId: string | null }>(),
  payouts: [] as unknown[],
  /** Audit 1b D2-2: open problems on the seller's orders. */
  problems: [] as unknown[],
  /** NIGHT-BUYINGopenpr-3: declutter_order_problem per order (the seller's side of each open report). */
  problemRows: {} as Record<string, unknown>,
  /** F359b: the giver's free listings people asked for. */
  freeAsks: [] as Array<{ item_id: string; title: string; asked: number; first_at: string }>,
  /** DEC-277: the seller's profile (payoutAccountReady reads it); no payout account unless a test sets one. */
  profile: {} as Record<string, unknown>,
};

// Q2268: the bundle-request reads (no request here).
// The Selling tab's "Your page" link reads the member's handle (its own test: src/test/yourPageLink.test.tsx).
// The tab row is the desktop website's since the Vinted header (owner 11-08): a phone opens Buying, Selling and the
// rest from the photo's "My Declutter" (src/test/declutterHeaderVinted.test.tsx). These tests read the row.
const screenMode = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/lib/declutter/strikes", async (orig) => ({ ...(await orig<object>()), fetchMyListingsHidden: async () => false })); // FTUD-172: the seller-hidden notice read
vi.mock("@/lib/declutter/sellerTools", async (orig) => ({ ...(await orig<object>()), fetchSaverFloors: async () => new Map() })); // FTUD-15 (H3): saver floors per item
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => screenMode.desktop }));
// Desktop Browse opens its map by default; these tests never need it (no MapKit token read).
beforeEach(() => { localStorage.setItem("helpr.declutterMapVisible", "0"); screenMode.desktop = true; });
vi.mock("@/components/profile/YourPageLink", () => ({ YourPageLink: () => null }));
vi.mock("@/lib/declutter/moves", async (orig) => ({ ...(await orig<object>()), fetchMyMoveOutDate: async () => null })); // FTU-1200: no moving sale here
vi.mock("@/lib/declutter/bundleRequest", async (orig) => ({ ...(await orig<object>()), fetchBundleRequests: async () => [] }));
// Declutter trades slice 3: the trade cards' read (none here).
vi.mock("@/lib/declutter/tradesPrompt", async (orig) => ({ ...(await orig<object>()), fetchTradesPromptDue: async () => false })); // owner 11-08 card
vi.mock("@/lib/declutter/trades", async (orig) => ({ ...(await orig<object>()), fetchMyTrades: async () => [] }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyPayouts: async () => state.payouts,
  fetchOpenProblems: async () => state.problems,
  fetchOrderProblem: async (id: string) => state.problemRows[id] ?? null,
  fetchMyHandover: async (id: string) => state.handovers[id] ?? { order_id: id, status: "paid", side: "seller", confirmed_at: null, set_out_at: null, set_out_photo_path: null, picked_up_at: null },
}));
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({
  ...(await orig<object>()),
  fetchMyRefundTodos: async () => [], // F363 option b: the Buying tracker reads it
  fetchRefundRequestView: async (id: string) => state.refunds[id] ?? { order_id: id, side: "seller", handed_over: true, can_ask: false, can_report: false, items_cents: 0, full_refund_cents: 0, delivery_kept_cents: 0, window_ends_at: null, request: null },
}));
// Q2629: a sale waiting for payment draws SalesWaiting, which lists open handover chats.
vi.mock("@/lib/declutter/handoverTalk", async (orig) => ({ ...(await orig<object>()), fetchMyOpenHandoverTalks: async () => [] }));
// Audit 1028 D1-8: My listings listens for new notices (the shared realtime bus); no socket in a unit test.
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} }));
vi.mock("@/lib/declutter/bundle", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bundle")>()),
  fetchBundleRule: async () => null,
  fetchBundlePreview: async () => 0,
}));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/sellerDelivery")>();
  return {
    ...real,
    fetchMySellerDelivery: async () => ({ enabled: false, rate_cents: null, free_over_cents: null, radius_miles: 10, windows: [], days_off: [],
      items_off: [], rules: real.SELLER_DELIVERY_RULES }),
  };
});
// Manager mode (switch mocked on here): no grants, nothing waiting, no labels.
vi.mock("@/lib/declutter/managerMode", async (orig) => ({ ...(await orig<object>()), useManagerLabels: () => ({ data: undefined }), useOrderTalkHelper: () => ({ data: null }),
  fetchWaitingDrafts: async () => [], useMyManagerGrants: () => ({ data: [] }) }));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: () => true,
  useFeatureStatus: () => ({ on: true, settled: true }),
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
// The payout prompt is its own test (sellerPayoutPrompt.test.tsx); it reads prod-only hooks.
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
// DEC-174: the seller's card fee still owed for a cancelled order (its own proof: src/test/fixQueue1203/q4-18-1208.test.tsx).
vi.mock("@/lib/declutter/orderFeeDebts", () => ({ fetchOrderFeeDebts: async () => new Map<string, number>() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: state.profile, isLoading: false }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/hooks/useUserLocation", () => ({
  useUserLocation: () => ({ status: "idle" }),
  getCachedUserLocation: () => null,
  deriveFallbackLocation: async () => null,
}));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/components/sections/SectionScreen", () => ({
  // The real SectionScreen draws Explore's "Search all sections" field when globalSearch is on (its default).
  SectionScreen: ({ title, children, tabs, search, globalSearch = true }: { title: string; children: React.ReactNode; tabs?: React.ReactNode; search?: React.ReactNode; globalSearch?: boolean }) => (
    <main>
      <h1>{title}</h1>
      {globalSearch && <button type="button">Search all sections</button>}
      {search}
      {tabs}
      {children}
    </main>
  ),
}));
// B68 (11-01): the put-back path's rows and spies; empty by default, so the other tests see no haul-away.
const haul = vi.hoisted(() => ({ rows: [] as unknown[], deleted: [] as string[], cancelled: [] as string[], emptyLoads: 0, plan: [] as boolean[] }));
vi.mock("@/lib/declutter/haulAway", () => ({
  fetchHaulAwayState: async () => haul.rows,
  oneTripGroup: () => [],
  oneTripLeftOver: () => 0, // FTUD-21 (b36239967f): ready items past one trip's 10
  // Owner 2026-11-20: the opt-in read and filter (haul-away only when the seller asked); every row kept here.
  fetchHaulAwayOptIns: async () => new Set<string>(),
  offeredHaulAwayRows: <T,>(rows: T[]) => rows,
  haulJobToDelete: (row: { job_id: string | null }) => row.job_id,
  deleteNeverPaidHaulJob: async (id: string) => { haul.deleted.push(id); return true; },
  cancelHaulAway: async (id: string) => { haul.cancelled.push(id); return "live"; },
  HAUL_AWAY_CLIENT_ERROR_COPY: { haul_away_job_stuck: "stuck" },
}));
// A prevented preload (Vite resolves the import with undefined) for the next `haul.emptyLoads` loads.
vi.mock("@/lib/loadModule", async (orig) => {
  const real = await orig<typeof import("@/lib/loadModule")>();
  return { ...real, loadModule: async <T,>(load: () => Promise<T>) => (haul.plan.length ? haul.plan.shift() : haul.emptyLoads > 0 && haul.emptyLoads--) ? null : real.loadModule(load) };
});
const toastErr = vi.hoisted(() => vi.fn());
vi.mock("sonner", async (orig) => {
  const real = await orig<typeof import("sonner")>();
  return { ...real, toast: Object.assign((...a: unknown[]) => (real.toast as unknown as (...x: unknown[]) => unknown)(...a), real.toast, { error: toastErr }) };
});
// The sale cards are their own tests; here each paid order the list would show is one marked row.
vi.mock("./DeclutterHandoverViews", () => ({
  // #50: the list's heading is drawn too (data-paid-heading), so a chip's list can be checked against its name.
  PaidOrdersSection: ({ cart, show, heading }: { cart: { order_id: string | null; status: string }[]; show?: (id: string) => boolean; heading?: React.ReactNode }) => (
    <><div data-paid-heading="">{heading}</div>
    <ul>{cart.filter((l) => l.status === "paid" && l.order_id && (!show || show(l.order_id))).map((l) => <li key={l.order_id} data-paid-order={l.order_id} />)}</ul></>
  ),
}));
vi.mock("./DeclutterDeliveryViews", () => ({ DeliverView: () => null }));
vi.mock("@/lib/declutter/meetup", () => ({ fetchMeetupSpotsNear: async () => [], fetchOrderMeetup: async () => null }));
vi.mock("@/lib/declutter/donate", () => ({
  fetchDonationPartnersNear: vi.fn(async () => []),
  fetchMyDonations: vi.fn(async () => []),
  chooseDonation: vi.fn(async () => 0),
  donatePostJobPath: (p: string) => `${p}&donate=1`,
  oneDonationPartner: () => null,
}));
vi.mock("@/lib/declutter/api", () => ({
  fetchWatchGone: async () => [],
  fetchLiveItems: async () => [],
  fetchMyFreePause: async () => null,
  fetchMapPins: async () => new Map(),
  fetchMyItems: async () => state.mine,
  fetchMySales: async () => state.sales,
  fetchPhotos: async () => [{ id: "p1", item_id: "i1", storage_path: "u1/i1/a.jpg", position: 0 }],
  fetchDropStates: async () => new Map(),
  photoPublicUrl: (p: string) => `https://unit-test.invalid/storage/v1/object/public/job-photos/${p}`, photoCardUrl: (p: string) => `https://unit-test.invalid/storage/v1/object/public/job-photos/${p}`, CARD_PHOTO_PX: 480,
  withdrawItem: withdrawSpy,
  fetchMyCard: async () => ({ brand: "visa", last4: "4242" }),
  fetchMyActiveStrikes: async () => 0,
  fetchMyOffers: async () => state.offers,
  fetchMyCart: async () => state.cart,
  fetchMyPickupWindows: async () => [{ weekday: 6, starts_local: "09:00:00", ends_local: "12:00:00" }],
  setPickupWindows: async () => 1,
  reopenListing: (id: string) => reopenSpy(id),
  respondOffer: async () => "declined",
  sellerCancelSale: async () => 1,
  startCheckoutPayment: async () => ({ url: "https://checkout.stripe.test/pay", paid: false }),
  fetchHasAgreedSales: async () => false,
  fetchFreeAsksToPick: async () => state.freeAsks,
  fetchOpenFreeRequestCounts: async () => new Map(state.freeAsks.map((f) => [f.item_id, f.asked])),
}));

import DeclutterPage from "@/pages/declutter/DeclutterPage";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";
import { statusHelp } from "./declutterUi";
import { isListingsRow } from "./myItemsQuery";
import { listingNextStep } from "./listingStatusLine";
import { nextStepWords } from "@/lib/nextStepWords";
import type { DeclutterItem } from "@/lib/declutter/api";

function at(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(featureSwitchBatchKey("u1"), { declutter: true });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/declutter" element={<DeclutterPage />} />
          <Route path="/declutter/sell" element={<p>Sell page</p>} />
          <Route path="/declutter/settings" element={<p data-testid="where">/declutter/settings</p>} />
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
/**
 * Deep audit 11-22 #49 (lead Option A): a sold or completed item is its sale card, not a Your listings row too; a search
 * of the seller's own listings still lists it, with the row's own words. Each sold-row check below first proves the
 * row is gone without a search, then searches (every fixture carries "zz") to read the row.
 */
const tagged = <T extends object>(items: T[]) => items.map((i) => ({ ...i, description: "zz" }));
async function soldRowsOnlyInSearch(container: HTMLElement, soldTitles: string[]) {
  await screen.findByRole("heading", { name: /^Your listings/ });
  const rowTitles = () => Array.from(container.querySelectorAll("[data-listing-row]")).map((r) => r.textContent ?? "");
  for (const title of soldTitles) expect(rowTitles().some((r) => r.includes(title)), `${title} is not a row without a search`).toBe(false);
  const icon = screen.queryByRole("button", { name: "Search your listings" });
  if (icon) fireEvent.click(icon);
  fireEvent.change(screen.getByRole("searchbox", { name: "Search your listings" }), { target: { value: "zz" } });
  for (const title of soldTitles) await waitFor(() => expect(rowTitles().some((r) => r.includes(title)), `${title} is found by a search`).toBe(true));
}
/** One listing in each status a seller manages from this list. */
const EVERY_STATUS = [
  ITEM,
  { ...ITEM, id: "i2", status: "draft", title: "Desk" },
  { ...ITEM, id: "i3", status: "pending_review", title: "Lamp", category: "home_decor" },
  { ...ITEM, id: "i4", status: "paused", title: "Rug" },
  { ...ITEM, id: "i5", status: "rejected", title: "Mirror" },
];

// The tabs and the agreed-sales view are lazy since train 13 (B74/B77): load their code once up front, so a cold CI
// shard's first findBy never times out on a chunk import instead of the screen (#3938, Vitest shards 2 and 6).
beforeAll(async () => {
  await import("./DeclutterMineViews");
}, 30_000);

describe("Selling tab (owner 2026-10-28: make this more polished)", () => {
  beforeEach(() => {
    state.mine = EVERY_STATUS;
    state.offers = [];
    state.cart = [];
  });

  it("the filter row has one selected look: every filled pill is the pressed filter, and nothing else sits in the row", async () => {
    const { container } = at("/declutter?tab=selling");
    // 2026-11-20 (train 1120f CI): the first render of the file loads the Selling chunks cold; give it more than 1 s.
    await screen.findByRole("heading", { name: /^Your listings/ }, { timeout: 5000 });
    const row = container.querySelector("[data-status-chips]") as HTMLElement;
    const buttons = Array.from(row.querySelectorAll("button"));
    expect(buttons.length).toBeGreaterThan(3);
    for (const b of buttons) {
      // Every control in the row is a filter (it has a pressed state) ...
      expect(b.getAttribute("aria-pressed"), b.textContent ?? "").not.toBeNull();
      // ... and it wears the filled (selected) look only while pressed.
      expect(b.classList.contains("btn-grad-primary"), b.textContent ?? "").toBe(b.getAttribute("aria-pressed") === "true");
    }
    expect(buttons.filter((b) => b.getAttribute("aria-pressed") === "true")).toHaveLength(1);
    expect(within(row).queryByRole("button", { name: "Sell an item" })).toBeNull();
  });

  it("AUD31-4 (lead 10-31): the chip row stays one sideways-scrolling line and fades its right edge, so a chip cut at 375 reads as more to scroll; its end padding lets the last chip clear the fade", async () => {
    const { container } = at("/declutter?tab=selling");
    await screen.findByRole("heading", { name: /^Your listings/ });
    const row = container.querySelector("[data-status-chips]") as HTMLElement;
    const cls = row.className.split(/\s+/);
    expect(cls).toContain("overflow-x-auto");
    expect(cls).not.toContain("flex-wrap");
    const fade = cls.map((c) => /^\[mask-image:linear-gradient\(to_right,#000_calc\(100%-(\d+)px\),transparent\)\]$/.exec(c)).find(Boolean);
    expect(fade, "a right-edge fade on the chip row").toBeTruthy();
    const fadePx = Number(fade![1]);
    expect(fadePx).toBeGreaterThanOrEqual(24);
    const pr = cls.map((c) => /^pr-(\d+)$/.exec(c)).find(Boolean);
    expect(pr, "an end padding on the chip row").toBeTruthy();
    expect(Number(pr![1]) * 4, "end padding >= the fade, so the last chip scrolls clear of it").toBeGreaterThanOrEqual(fadePx);
  });

  it("no 'Search all sections' row on Selling", async () => {
    at("/declutter?tab=selling");
    await screen.findByRole("heading", { name: /^Your listings/ });
    expect(screen.queryByRole("button", { name: "Search all sections" })).toBeNull();
  });

  // LEAD-DECL-SEARCHBAR (owner 2026-10-31): the field (the mock's button) is on no tab; the search is the icon link
  // right before the gear. LEAD-SEARCH-ALL-TABS (owner 2026-10-31): on every tab, Buying and Selling included.
  // Owner 11-13: Selling's own field takes the icon's place there (the next describe).
  it.each([
    ["buying", true], ["deliver", true], ["wanted", true], ["free", true],
  ] as const)("the %s tab: no search bar, and the search icon by the gear: %s", async (tab, icon) => {
    const view = at(`/declutter?tab=${tab}`);
    const gear = await screen.findByTestId("section-settings");
    expect(screen.queryByRole("button", { name: "Search all sections" })).toBeNull();
    const link = screen.queryByRole("link", { name: "Search jobs and items" });
    if (!icon) expect(link).toBeNull();
    else {
      expect(link).toHaveAttribute("href", "/search");
      // Jobs' icon: a glyph only (no words), the 40px square, and the control right before the gear.
      expect((link?.textContent ?? "").trim()).toBe("");
      expect(link?.className).toContain("h-10 w-10");
      expect(link?.nextElementSibling).toBe(gear);
    }
    view.unmount();
  });

  it("every Declutter section screen turns the bar off (an inventory of the SectionScreen calls)", () => {
    const dir = join(process.cwd(), "src/components/declutter");
    const calls = readdirSync(dir).filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
      .flatMap((f) => [...blankComments(readFileSync(join(dir, f), "utf8")).matchAll(/<SectionScreen\b[^>]*section="declutter"[^>]*>/g)].map((m) => [f, m[0]] as const));
    expect(calls.length).toBeGreaterThan(2);
    for (const [f, call] of calls) expect(call, f).toContain("globalSearch={false}");
  });

  // B48 live check 2026-10-29: a porch + meetup listing read only "For sale · Porch pickup".
  // @mutate src/components/declutter/listingStatusLine.ts |   if (item.status === "live" && ways.length) return | if (false) return
  it("a live listing's line names every way the seller ticked, in checkout's order", async () => {
    state.mine = [{ ...ITEM, handovers: ["meetup", "porch"] }, { ...ITEM, id: "i9", title: "Old radio", handovers: null }];
    const { container } = at("/declutter?tab=selling");
    await screen.findByText("Old radio");
    const lines = Array.from(container.querySelectorAll("[data-listing-status]")).map((e) => e.textContent);
    expect(lines).toEqual(["For sale · Porch pickup · Meet at a safe spot", "For sale · Porch pickup"]);
  });

  // F359b (audit 11-10): a free listing's row said "For sale · Porch pickup".
  // @mutate src/components/declutter/listingStatusLine.ts | t(item.current_price_cents === 0 ? "decl.line.free" : "decl.line.forSale") | t("decl.line.forSale")
  it("F359b: a live free listing's line says Free, not For sale", async () => {
    state.mine = [{ ...ITEM, title: "Box of mason jars", current_price_cents: 0, handovers: ["porch"] }, { ...ITEM, id: "i9", title: "Old radio", current_price_cents: 0, handovers: null }];
    const { container } = at("/declutter?tab=selling");
    await screen.findByText("Old radio");
    const lines = Array.from(container.querySelectorAll("[data-listing-status]")).map((e) => e.textContent);
    expect(lines).toEqual(["Free · Porch pickup", "Free · Porch pickup"]);
  });

  // Next-step line (owner 2026-11-01: "people aren't told what to do next"): a row that waits on the seller (a draft,
  // a rejected listing) says "Next: …" in the shared NextStep words; a live, paused or checked one says where it stands.
  // @mutate src/components/declutter/listingStatusLine.ts |   rejected: "decl.move.rejected", |
  // @mutate src/components/declutter/DeclutterMyListingsView.tsx | : next.who === "you" ? "font-medium text-foreground" : "text-muted-foreground" | : "text-muted-foreground"
  // @mutate src/components/declutter/listingStatusLine.ts |   return drop ? t("decl.mayDrop") : nextStepWords(next); |   return drop ? t("decl.mayDrop") : next.text;
  it("Next-step line: a row that waits on the seller says 'Next: …'; the rest say where they stand", async () => {
    const { container } = at("/declutter?tab=selling");
    await screen.findByText("Mirror");
    const line = (title: string) => {
      const row = Array.from(container.querySelectorAll("[data-listing-row]")).find((r) => r.textContent!.includes(title))!;
      return row.querySelector("[data-listing-status]") as HTMLElement;
    };
    expect(line("Desk").textContent).toBe("Next: finish it to sell it");
    // Q4-65 FTU-1189: a rejected listing is in Selling history now, where its line says to open it for why.
    expect(nextStepWords(listingNextStep({ ...ITEM, status: "rejected" } as DeclutterItem))).toBe("Next: open it to see why it wasn't approved");
    expect(screen.getByText("Not approved. Open it to see why.")).toBeInTheDocument();
    for (const t of ["Desk"]) {
      expect(line(t).getAttribute("data-next-step"), t).toBe("you");
      expect(line(t).className, t).toMatch(/text-foreground/);
    }
    for (const t of ["Lamp", "Rug", ITEM.title]) {
      expect(line(t).getAttribute("data-next-step"), t).not.toBe("you");
      expect(line(t).textContent, t).not.toMatch(/^Next:/);
    }
    expect(line("Rug").textContent).toBe("Paused. Hidden from buyers.");
  });

  it("every listing row: a thumbnail, ONE status line, the actions in one group", async () => {
    const { container } = at("/declutter?tab=selling");
    await screen.findByText("Oak rocking chair");
    await screen.findByText("Mirror");
    const rows = Array.from(container.querySelectorAll("[data-listing-row]"));
    // Q4-65 FTU-1189: the rejected one (Mirror) is in Selling history, not a row.
    expect(rows.length).toBe(EVERY_STATUS.filter((i) => isListingsRow(i as DeclutterItem)).length);
    expect(rows.length).toBeGreaterThan(3);
    for (const r of rows) {
      expect(r.querySelectorAll("[data-listing-thumb]")).toHaveLength(1);
      expect(r.querySelectorAll("[data-listing-status]")).toHaveLength(1);
      expect(r.querySelectorAll("[data-listing-actions]")).toHaveLength(1);
      // The old second line (statusHelp) never comes back under the status.
      for (const st of ["draft", "pending_review", "rejected", "removed", "paused", "withdrawn"] as const) expect(r.textContent).not.toContain(statusHelp(st));
    }
    // A photo-less listing shows its category icon (the Browse card's placeholder), never a blank box.
    expect(rows[1].querySelector("[data-photo-placeholder]")).not.toBeNull();
    expect(rows[0].querySelector("img")).not.toBeNull();
  });

  // NIGHT-SELL-Sellinglist-3 (night audit, list-1440-03-chip-waiting.png): the "To be paid" chip with nothing waiting
  // showed only the chip row. It says so now, as "To answer" does; with the chip off, the list adds no line.
  // @mutate src/components/declutter/DeclutterMineViews.tsx | <SalesWaiting emptyNotice={only === "waiting"} /> | <SalesWaiting />
  it("an empty 'To be paid' chip says nothing is waiting, not a blank page (Sellinglist-3)", async () => {
    at("/declutter?tab=selling");
    await screen.findByRole("heading", { name: /^Your listings/ });
    expect(screen.queryByText("Nothing waiting to be paid right now")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Buyer paying/ }));
    expect(await screen.findByText("Nothing waiting to be paid right now")).toBeInTheDocument();
  });

  // FTU-1185 (fix queue 1203 Q4-47): the whole tab leaves both empty cards out; each chip still shows its designed one.
  it("the whole tab draws no empty 'Offers on your items' or 'Sold: pickup and payout' card; the To answer and To hand over chips say they are empty", async () => {
    at("/declutter?tab=selling");
    await screen.findByRole("heading", { name: /^Your listings/ });
    expect(screen.queryByRole("region", { name: "Offers on your items" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Sold: pickup and payout" })).toBeNull();
    // The To answer chip says it in words of its own ("Nothing to answer right now.").
    fireEvent.click(screen.getByRole("button", { name: /^To answer/ }));
    expect(await screen.findByText("Nothing to answer right now.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^To hand over/ }));
    const sold = await screen.findByRole("region", { name: "Sold: pickup and payout" });
    expect(sold.querySelector("[data-seller-empty]")).not.toBeNull();
    expect(within(sold).getByText("Nothing sold yet")).toBeInTheDocument();
  });

  // Area 06 L7 (11-18): a listing whose $36 offer was accepted showed its $40 list price while the buyer paid.
  // @mutate src/components/declutter/declutterSellingParts.tsx | item.status === "reserved" && agreed !== undefined ? agreed : item.current_price_cents | item.current_price_cents
  it("Area 06 L7: a reserved listing shows the agreed price, not its list price", async () => {
    state.mine = [{ ...ITEM, status: "reserved" }];
    state.cart = [{ line_id: "l-r", item_id: "i1", item_title: "Oak rocking chair", my_side: "seller", seller_id: "u1", price_cents: 3600, status: "in_cart",
      checkout_by: new Date(Date.now() + 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: 0, total_cents: null }];
    try {
      at("/declutter?tab=selling");
      // Q4-65 DEC-362: a reserved item is its "To be paid" card only; a search of the seller's own listings still draws it.
      await screen.findByRole("heading", { name: /^Your listings/ });
      expect(document.querySelector("[data-listing-price]")).toBeNull();
      const icon = screen.queryByRole("button", { name: "Search your listings" });
      if (icon) fireEvent.click(icon);
      fireEvent.change(screen.getByRole("searchbox", { name: "Search your listings" }), { target: { value: "Oak" } });
      await waitFor(() => expect(document.querySelector("[data-listing-price]")?.textContent).toBe("$36"));
      expect(document.querySelectorAll("[data-listing-row]").length).toBeGreaterThan(0);
    } finally {
      state.cart = [];
    }
  });

  // Q2667 (Builder 178, 11-02): the donation that took the seller's last item still shows its receipt on the empty card.
  // @mutate src/components/declutter/DeclutterMyListingsView.tsx |         {/* Q2667: a donation that took the last item still shows its receipt (HaulAwayCard, below, is not drawn here). */}\n        {haulOn && <DonationReceipts />}\n | 
  it("Q2667: a seller whose only item was donated sees the donation receipt under 'You haven't listed anything yet'", async () => {
    state.mine = [{ ...ITEM, status: "withdrawn" }];
    const { fetchMyDonations } = await import("@/lib/declutter/donate");
    // Every read answers the donation (not Once): a second read of the receipts (a refetch under CI load) answered []
    // and the region was gone before findByRole saw it. Back to the module default after this test.
    vi.mocked(fetchMyDonations).mockResolvedValue([{ item_id: "i1", item_title: "Oak rocking chair", partner_name: "St. Vincent de Paul",
      partner_address: "220 St Vincent St", chosen_at: "2026-10-30T15:00:00Z", donated_at: "2026-11-01T15:00:00Z", receipt: true }]);
    at("/declutter?tab=selling");
    const listings = await screen.findByRole("region", { name: "Your listings" });
    // Area 06 M15 (11-18): a seller with past listings is told "Nothing for sale right now", not "haven't listed anything".
    // @mutate src/components/declutter/DeclutterMyListingsView.tsx |     const returning = (mine.data ?? []).length > 0; |     const returning = false;
    expect(within(listings).getByText("Nothing for sale right now.")).toBeInTheDocument();
    try {
      const receipts = await within(listings).findByRole("region", { name: "Donation receipts" }, { timeout: 5000 });
      expect(within(receipts).getByText(/Your Helpr took it to St\. Vincent de Paul, 220 St Vincent St/)).toBeInTheDocument();
    } finally {
      vi.mocked(fetchMyDonations).mockImplementation(async () => []);
    }
  });

  // Q2639 (audit 1102c R14): with no listing left, "Your listings" was a solid card with a primary button and no icon,
  // beside the dashed, iconed "No offers yet" and "Nothing sold yet". It is the same DeclutterEmptyCard now, its one
  // action still the sell path; and a Selling history title wraps instead of being cut ("Oak rocking chair (sa…").
  // @mutate src/components/declutter/DeclutterMyListingsView.tsx | <DeclutterEmptyCard icon={Tags} title={t(returning ? "decl.sl.emptyNow" : "decl.sl.empty")} data-seller-empty="" | <DeclutterEmptyCard icon={Tags} title={t(returning ? "decl.sl.emptyNow" : "decl.sl.empty")}
  // @mutate src/components/declutter/DeclutterEmptyCard.tsx |         {action} |
  // @mutate src/components/declutter/DeclutterTakenDown.tsx | <p className="line-clamp-2 break-words text-ds-15 font-semibold text-muted-foreground" title={item.title}> | <p className="truncate text-ds-15 font-semibold text-muted-foreground" title={item.title}>
  // @mutate src/components/declutter/DeclutterEndedSales.tsx | <p className="line-clamp-2 break-words text-ds-15 font-semibold text-muted-foreground" title={l.item_title}> | <p className="truncate text-ds-15 font-semibold text-muted-foreground" title={l.item_title}>
  it("Q2639: an empty Your listings is the same empty card as the others, with the sell action", async () => {
    const long = "Oak rocking chair (sample) with the original cane seat";
    state.mine = [{ ...ITEM, status: "withdrawn", title: long }];
    state.cart = [{ line_id: "l-x1", item_id: "i-x1", item_title: `${long}, ran out`, my_side: "seller", seller_id: "u1", price_cents: 4000, status: "missed",
      checkout_by: new Date(Date.now() - 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: 0, total_cents: null, closed_at: new Date().toISOString() }];
    at("/declutter?tab=selling");
    const listings = await screen.findByRole("region", { name: "Your listings" });
    const card = listings.querySelector("[data-empty-card]") as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.hasAttribute("data-seller-empty")).toBe(true);
    // M5 (iOS audit 11-16): the shared EmptyState's compact card, no dashed edge of its own.
    expect(card.querySelector('[data-empty-state="compact"]')).not.toBeNull();
    expect(card.querySelector("svg")).not.toBeNull();
    expect(within(card).getByText("Nothing for sale right now.")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: /Sell an item|List an item|Sell/ }));
    expect(await screen.findByText("Sell page")).toBeInTheDocument();
  });

  it("Q2639: Selling history titles wrap to two lines, never a one-line cut", async () => {
    const long = "Oak rocking chair (sample) with the original cane seat";
    state.mine = [ITEM, { ...ITEM, id: "i9", status: "withdrawn", title: long }];
    state.cart = [{ line_id: "l-x1", item_id: "i-x1", item_title: `${long}, ran out`, my_side: "seller", seller_id: "u1", price_cents: 4000, status: "missed",
      checkout_by: new Date(Date.now() - 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: 0, total_cents: null, closed_at: new Date().toISOString() }];
    at("/declutter?tab=selling");
    const history = await screen.findByRole("region", { name: "Selling history" });
    const titles = Array.from(history.querySelectorAll("p")).filter((p) => p.textContent?.startsWith(long));
    expect(titles.length).toBe(2);
    for (const t of titles) {
      expect(t.className).not.toMatch(/\btruncate\b/);
      expect(t.className).toMatch(/\bline-clamp-2\b/);
    }
  });

  // Q2629 (audit 1102c R4): a sale waiting for the buyer to pay never sits over "Nothing sold yet".
  // @mutate src/components/declutter/DeclutterTabParts.tsx |     if (!buyer && lines.some((l) => l.status === "in_cart")) return null; |
  it("Q2629: a sale waiting for payment hides the Nothing sold yet card", async () => {
    state.cart = [{ line_id: "l-w1", item_id: "i-w1", item_title: "Oak rocking chair", my_side: "seller", seller_id: "u1", price_cents: 4000, status: "in_cart",
      checkout_by: new Date(Date.now() + 3_600_000).toISOString(), order_id: null, order_status: null, handover: "porch", premium_cents: 0, total_cents: 4000 }];
    at("/declutter?tab=selling");
    expect(await screen.findByText(/Waiting for the buyer to pay/)).toBeInTheDocument();
    // FTU-1185: the whole tab never draws the empty card now, so the To hand over chip (which does) is the check.
    fireEvent.click(screen.getByRole("button", { name: /^To hand over/ }));
    await screen.findByRole("button", { name: /^To hand over/, pressed: true });
    expect(screen.queryByText("Nothing sold yet")).toBeNull();
  });

  // AUD31-4: a sale to hand over comes first on the whole tab, above the offers and the listings; none: after them.
  // @mutate src/components/declutter/DeclutterMineViews.tsx |   const soldFirst = only === null && ((todo?.salesOpen ?? 0) + (todo?.salesDelivering ?? 0) > 0 \|\| reports.size > 0); |   const soldFirst = false;
  // Area 06 M1 (11-18): a Helpr delivery still to hand over comes first too.
  // @mutate src/components/declutter/DeclutterMineViews.tsx | ((todo?.salesOpen ?? 0) + (todo?.salesDelivering ?? 0) > 0 | ((todo?.salesOpen ?? 0) > 0
  it("AUD31-4: a sale to hand over sits above the offers and the listings; with none, the sold group stays below", async () => {
    state.mine = [ITEM];
    // FTU-1185 (fix queue 1203 Q4-47): the whole tab draws the offers section only while there is an offer, so one waits.
    state.offers = [{ offer_id: "of1", item_id: "i1", item_title: "Oak rocking chair", my_side: "seller", amount_cents: 3500, awaiting: "seller", status: "open",
      respond_by: new Date(Date.now() + 47 * 3_600_000).toISOString(), counter_count: 0, current_price_cents: 4000, floor_price_cents: 2500, updated_at: "2026-10-28" }];
    state.cart = [{ line_id: "l-o1", item_id: "i-o1", item_title: "Sale o1", my_side: "seller", seller_id: "u1", price_cents: 3000, status: "paid",
      checkout_by: "2026-10-27T12:00:00Z", order_id: "o1", order_status: "paid", handover: "seller_delivery", premium_cents: 0, total_cents: 3000 }];
    const first = at("/declutter?tab=selling");
    // The sale cards are mocked to one marked row each (PaidOrdersSection above).
    const sold = await waitFor(() => {
      const el = first.container.querySelector("[data-paid-order='o1']");
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    const offers = await screen.findByRole("region", { name: "Offers on your items" });
    expect(sold.compareDocumentPosition(offers) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    first.unmount();
    state.cart = [{ line_id: "l-d1", item_id: "i-d1", item_title: "Sale d1", my_side: "seller", seller_id: "u1", price_cents: 3000, status: "paid",
      checkout_by: "2026-10-27T12:00:00Z", order_id: "d1", order_status: "paid", handover: "delivery", premium_cents: 0, total_cents: 3000 }];
    const helpr = at("/declutter?tab=selling");
    const soldD = await waitFor(() => {
      const el = helpr.container.querySelector("[data-paid-order='d1']");
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    const offersD = await screen.findByRole("region", { name: "Offers on your items" });
    expect(soldD.compareDocumentPosition(offersD) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    helpr.unmount();
    // With no sale to hand over the sold group stays below the offers: a finished sale (handed over) is the sold group.
    state.cart = [{ line_id: "l-h1", item_id: "i-h1", item_title: "Sale h1", my_side: "seller", seller_id: "u1", price_cents: 3000, status: "paid",
      checkout_by: "2026-10-27T12:00:00Z", order_id: "h1", order_status: "handed_over", handover: "porch", premium_cents: 0, total_cents: 3000 }];
    const last = at("/declutter?tab=selling");
    const sold2 = await waitFor(() => {
      const el = last.container.querySelector("[data-paid-order='h1']");
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    const offers2 = await screen.findByRole("region", { name: "Offers on your items" });
    expect(sold2.compareDocumentPosition(offers2) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("'More ways to sell' is one row to the sell chooser, never a pill", async () => {
    at("/declutter?tab=selling");
    const more = await screen.findByRole("region", { name: "More ways to sell" });
    const entries = within(more).getAllByRole("link");
    expect(entries).toHaveLength(1);
    expect(entries[0].getAttribute("href")).toBe("/declutter/sell?mode=choose");
    for (const e of entries) {
      expect(e.className).not.toMatch(/rounded-full/);
      // A row says what it is and what it does: a title and a line under it.
      expect(e.querySelectorAll("span.block").length).toBeGreaterThanOrEqual(2);
    }
  });

  // Deep audit 11-22 #49: Shop sale, Away, Trades, Let a friend sell and the settings row are ONE Tools group, after
  // the lists, not five blocks down the tab.
  // @mutate src/components/declutter/DeclutterMineViews.tsx |           {settings}\n        </section>\n  ) : null; |         </section>\n  ) : null;\n  const looseSettings = only === null ? settings : null;
  // @mutate src/components/declutter/DeclutterMineViews.tsx |           <SectionHeading title={t("decl.mv.tools")} />\n |
  it("#49: the seller's tools are one Tools group after the lists", async () => {
    state.mine = [ITEM];
    const { container } = at("/declutter?tab=selling");
    const tools = await screen.findByRole("region", { name: "Tools" });
    expect(within(tools).getByRole("heading", { name: "Tools" })).toBeInTheDocument();
    expect(within(tools).getByRole("link", { name: /Declutter settings/ })).toBeInTheDocument();
    // FTU-1774 (fix queue 1203 Q4-47): one listing in, they sit behind the group's "Seller tools" row, opened in place.
    expect(tools.querySelector("[data-shop-tools]")).toBeNull();
    fireEvent.click(within(tools).getByRole("button", { name: /Seller tools/ }));
    // Shop sale and Away sit in the group (their own cards are tested in sellingHome / awayMode tests).
    expect(tools.querySelector("[data-shop-tools]")).not.toBeNull();
    expect(container.querySelectorAll("[data-shop-tools]")).toHaveLength(1);
    const listings = screen.getByRole("region", { name: "Your listings" });
    expect(listings.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("Selling has one row to Declutter settings after the lists; the settings cards are not on Selling any more", async () => {
    const { container } = at("/declutter?tab=selling");
    const row = await screen.findByRole("link", { name: /Declutter settings/ });
    expect(row).toHaveAttribute("href", "/declutter/settings");
    expect(screen.queryByRole("region", { name: "Bundle discount" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Pickup times" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Your delivery" })).toBeNull();
    expect(container.querySelectorAll("[data-bundle-card], [data-seller-delivery-card], [data-pickup-times-card]")).toHaveLength(0);
    // After every list: nothing of the lists follows the row.
    // FTU-1185 (fix queue 1203 Q4-47): the empty offers and sold cards are not on the whole tab any more.
    for (const name of ["Your listings", "More ways to sell"]) {
      const list = screen.getByRole("region", { name });
      expect(list.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it.each(["/declutter", "/declutter?tab=buying", "/declutter?tab=selling", "/declutter?tab=deliver", "/declutter?tab=free"])("%s: the gear is the LAST control in the tabs row and opens /declutter/settings", async (url) => {
    at(url);
    const gear = await screen.findByRole("button", { name: "Declutter settings" });
    const row = screen.getByTestId("section-tabs");
    const controls = Array.from(row.querySelectorAll("button:not([role='tab'])"));
    expect(controls.length).toBeGreaterThan(0);
    expect(controls[controls.length - 1]).toBe(gear);
    fireEvent.click(gear);
    await vi.waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/declutter/settings"));
  });
});

/**
 * Taken down (owner 2026-10-28, shots 48-49; deep audit SE-1): a listing the seller took down never vanishes with no
 * history. Every status a seller's listing can sit in shows somewhere on Selling (none silently filtered out), and a
 * taken-down one carries Relist (declutter_reopen_listing, 20261028180400; PGlite proof
 * src/test/pglite/declutterReopenListing.pglite.mjs).
 */
describe("Selling tab: Taken down, with Relist", () => {
  const TAKEN = { ...ITEM, id: "i9", status: "withdrawn", title: "Old radio", current_price_cents: 3500 };
  beforeEach(() => {
    state.offers = [];
    state.cart = [];
    reopenSpy.mockClear();
  });

  it("a taken-down listing shows under its own 'Taken down' chip and group, and Relist reopens it in the sell flow", async () => {
    state.mine = [ITEM, TAKEN];
    const { container } = at("/declutter?tab=selling");
    const group = await screen.findByRole("region", { name: "Selling history" });
    expect(within(group).getByText("Old radio")).toBeInTheDocument();
    const chip = container.querySelector('[data-status-box="taken"]') as HTMLElement;
    expect(chip).not.toBeNull();
    expect(chip.textContent).toContain("1");
    // Q2580 (audit 1102a): a quiet outline Relist beside the price, never a full primary on its own line per row.
    // @mutate src/components/declutter/DeclutterTakenDown.tsx | {item.status === "withdrawn" && <ReopenListingButton itemId={item.id} quiet />} | {item.status === "withdrawn" && <ReopenListingButton itemId={item.id} />}
    const relist = within(group).getByRole("button", { name: "List again with new photos" });
    expect(relist.className).not.toMatch(/btn-grad-primary/);
    expect(relist.closest("[data-taken-down-row]")!.querySelectorAll("button").length).toBe(1);
    expect(relist.parentElement!.textContent).toContain("$35");
    fireEvent.click(relist);
    await waitFor(() => expect(reopenSpy).toHaveBeenCalledWith("i9"));
    expect(await screen.findByText("Sell page")).toBeInTheDocument();
  });

  it("every status a seller's own listing can hold is shown on Selling (nothing vanishes)", async () => {
    // The statuses a seller's listing can sit in without a sale (sold / completed show as orders under Sold).
    const statuses = ["draft", "pending_review", "live", "paused", "reserved", "rejected", "withdrawn", "sold_elsewhere"] as const;
    state.mine = statuses.map((s, n) => ({ ...ITEM, id: `s${n}`, status: s, title: `Item ${s}` }));
    // Q4-65 DEC-362: a reserved item shows as its waiting card (its cart line), not as a row as well.
    state.cart = [{ line_id: "l-s4", item_id: "s4", item_title: "Item reserved", my_side: "seller", seller_id: "u1", price_cents: 3600, status: "in_cart",
      checkout_by: new Date(Date.now() + 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: 0, total_cents: null }];
    try {
      at("/declutter?tab=selling");
      expect(statuses.length).toBeGreaterThan(5);
      for (const s of statuses) expect((await screen.findAllByText(new RegExp(`^Item ${s}\\b`))).length).toBeGreaterThan(0);
    } finally {
      state.cart = [];
    }
  });

  // NIGHT-SELL-Sellinglist-2 (night audit 2026-10-30): "Listed · 7" opened 9 rows. The chip counted only on-sale statuses while
  // Your listings shows every row but the history ones (sold, completed and rejected too). The chip now counts the
  // rows it opens, from the one shared set.
  // @mutate src/components/declutter/DeclutterMineViews.tsx | .filter((i) => isListingsRow(i) && !isHauledAway(i, hauledIds)).length | .filter((i) => ["draft", "pending_review", "live", "paused", "reserved"].includes(i.status) && !isHauledAway(i, hauledIds)).length
  // Audit 11-10 F406: the chip says "Listings" (the list it opens), not "Listed" (read as still for sale).
  // @mutate src/lib/i18n/enDeclutter.ts | "decl.mv.listings": "Listings", | "decl.mv.listings": "Listed",
  // Deep audit 11-22 #49: sold and completed items are their sale cards, so they are neither rows nor counted here.
  // @mutate src/components/declutter/myItemsQuery.ts |   !PAST_LISTING.has(i.status) && (searching \|\| !ON_A_SALE_CARD.has(i.status)); |   !PAST_LISTING.has(i.status);
  // @mutate src/components/declutter/myItemsQuery.ts |   !PAST_LISTING.has(i.status) && (searching \|\| !ON_A_SALE_CARD.has(i.status)); |   !PAST_LISTING.has(i.status) && !ON_A_SALE_CARD.has(i.status);
  it("the Listings chip counts exactly the rows under Your listings (Sellinglist-2, F406)", async () => {
    const statuses = ["draft", "pending_review", "live", "paused", "reserved", "rejected", "sold", "completed", "withdrawn", "sold_elsewhere"] as const;
    state.mine = statuses.map((s, n) => ({ ...ITEM, id: `c${n}`, status: s, title: `Row ${s}` }));
    const { container } = at("/declutter?tab=selling");
    const listings = await screen.findByRole("region", { name: "Your listings" });
    await within(listings).findByText("Row draft");
    expect(within(listings).queryByText("Row sold")).toBeNull();
    // Q4-65: a reserved item is its waiting card (DEC-362) and a rejected one is history (FTU-1189), so neither is a row.
    expect(within(listings).queryByText("Row reserved")).toBeNull();
    expect(within(listings).queryByText("Row rejected")).toBeNull();
    expect(within(listings).queryByText("Row completed")).toBeNull();
    const rows = listings.querySelectorAll("[data-selling-list] > li").length;
    expect(rows).toBe(statuses.filter((st) => isListingsRow({ status: st })).length); // draft, pending_review, live, paused
    expect(rows).toBeGreaterThan(3);
    const chip = container.querySelector('[data-status-box="listings"]') as HTMLElement;
    expect(chip.textContent).toBe(`Listings · ${rows}`);
  });

  // NIGHT-SELL-Sellinglist-4 (night audit 2026-10-30, list-375-01-top.png): at 375 one listing's title was cut on one
  // line while View, See what buyers see and Manage wrapped to two rows. The title takes two lines and the row opens
  // the item (a draft's opens Finish listing). LEAD-ONE-PREVIEW (owner 2026-10-31): View and See what buyers see are
  // one button, Preview (the listing as buyers read it), on every listed row and at every width; a draft has none.
  // Polish audit 11-27 #11 (rows were ~250px with 5 controls): a live or paused row is ONE line of title (15px/600,
  // ellipsis), its status, and one control, a chevron that opens Manage, on the row's right at 375 too. Preview and
  // Share are rows inside Manage; the drop-the-price nudge is one line above the list.
  // Audit 12-1 #39 (Medium): the title wraps to two lines now (one line cut it to ~13 characters at 375).
  // @mutate src/components/declutter/DeclutterMyListingsView.tsx | <p className="line-clamp-2 break-words text-ds-15 font-semibold" title={item.title}> | <p className="truncate text-ds-15 font-semibold" title={item.title}>
  // @mutate src/components/declutter/DeclutterMyListingsView.tsx |           const oneControl = (item.status === "live" \|\| item.status === "paused") && !haulById.get(item.id); |           const oneControl = false;
  // @mutate src/components/declutter/DeclutterMyListingsView.tsx | to={item.status === "draft" ? `/declutter/sell?item=${item.id}` : `/declutter/item/${item.id}`} | to="/declutter"
  // @mutate src/components/declutter/DeclutterMyListingsView.tsx | <ListingThumb row path={thumb} | <ListingThumb path={thumb}
  // @mutate src/components/declutter/DeclutterMyListingsView.tsx | ${oneControl ? "min-w-0 truncate" : "line-clamp-2"} text-ds-13 | line-clamp-2 text-ds-13
  it("a listing row: a two-line title, the row opens the item, one Manage chevron on the right (polish audit 11-27 #11, audit 12-1 #39)", async () => {
    state.mine = [ITEM, { ...ITEM, id: "p1", status: "paused", title: "Paused desk" }, { ...ITEM, id: "d1", status: "draft", title: "Half-done lamp" }];
    const { container } = at("/declutter?tab=selling");
    await screen.findByText("Half-done lamp");
    const rows = Array.from(container.querySelectorAll("[data-listing-row]"));
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      const title = r.querySelector("[data-listing-open] p") as HTMLElement;
      expect(title.className.split(/\s+/)).toEqual(expect.arrayContaining(["line-clamp-2", "break-words", "text-ds-15", "font-semibold"]));
      expect(title.className).not.toMatch(/\btruncate\b/);
    }
    // Live and paused rows: one control, the chevron, beside the row (flex-row), never Preview or Share icon buttons.
    for (const r of rows.slice(0, 2)) {
      expect((r.firstElementChild as HTMLElement).className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "items-center"]));
      expect((r.firstElementChild as HTMLElement).className).not.toMatch(/\bflex-col\b/);
      expect(r.querySelectorAll("[data-listing-actions] button, [data-listing-actions] a")).toHaveLength(1);
      expect(r.querySelector("[data-listing-manage]")).not.toBeNull();
    }
    expect(container.querySelector("[data-listing-preview], [data-listing-share]")).toBeNull();
    // Polish audit 11-27 #11 (rest): a 56px thumbnail on every row; a live or paused row's status and views on ONE line
    // (the status truncates, never a 2-line clamp); the draft's "Next:" line keeps two lines.
    for (const r of rows) expect((r.querySelector("[data-listing-thumb]") as HTMLElement).className.split(/\s+/)).toEqual(expect.arrayContaining(["h-14", "w-14"]));
    for (const r of rows.slice(0, 2)) {
      const meta = r.querySelector("[data-listing-meta]") as HTMLElement;
      expect(meta.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "items-center"]));
      expect((meta.querySelector("[data-listing-status]") as HTMLElement).className.split(/\s+/)).toEqual(expect.arrayContaining(["truncate"]));
      expect((meta.querySelector("[data-listing-status]") as HTMLElement).className).not.toMatch(/line-clamp/);
    }
    expect((rows[2].querySelector("[data-listing-status]") as HTMLElement).className).toMatch(/\bline-clamp-2\b/);
    const open = (title: string) => (screen.getByText(title).closest("[data-listing-open]") as HTMLAnchorElement).getAttribute("href");
    // FTUD-272 (12-11): a live row opens Manage (as its ">" does), not the public page.
    expect(screen.getByText("Oak rocking chair").closest("[data-listing-open]")!.getAttribute("data-listing-open")).toBe("manage");
    expect(open("Oak rocking chair")).toBeNull();
    expect(open("Half-done lamp")).toBe("/declutter/sell?item=d1");
    expect(screen.queryByRole("link", { name: /^(?:View\b|See what buyers see)/ })).toBeNull();
  });

  // FTUD-272 + FTUD-278 (first-time-user audit 12-11): the row opens Manage, and says how long it has been listed.
  // @mutate src/components/declutter/DeclutterMyListingsView.tsx | manage={!picking && (item.status === "live" \|\| item.status === "paused") ? | manage={false ?
  // @mutate src/components/declutter/DeclutterMyListingsView.tsx | saves={saverOffers.saves?.get(item.id)} listedAt={item.status === "live" \|\| item.status === "paused" ? item.live_at : null} /> | />
  it("FTUD-272/278: tapping a live row opens Manage listing; live and paused rows say days listed, a draft does not", async () => {
    state.mine = [ITEM, { ...ITEM, id: "p1", status: "paused", title: "Paused desk" }, { ...ITEM, id: "d1", status: "draft", title: "Half-done lamp", live_at: null }];
    const { container } = at("/declutter?tab=selling");
    await screen.findByText("Half-done lamp");
    const rows = Array.from(container.querySelectorAll("[data-listing-row]"));
    for (const r of rows.slice(0, 2)) await waitFor(() => expect(r.textContent).toMatch(/Listed \d+ days ago/));
    expect(rows[2].textContent).not.toMatch(/Listed/);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByText("Oak rocking chair").closest("[data-listing-open]") as HTMLElement);
    expect(await screen.findByRole("dialog", {}, { timeout: 4000 })).toBeTruthy();
  });

  it("no 'Taken down' chip or group while nothing is taken down", async () => {
    state.mine = [ITEM];
    const { container } = at("/declutter?tab=selling");
    await screen.findByText("Oak rocking chair");
    expect(container.querySelector('[data-status-box="taken"]')).toBeNull();
    expect(screen.queryByRole("region", { name: "Selling history" })).toBeNull();
  });

  // A2-5 (audit 2 SE2-1): "Mark sold elsewhere" keeps the listing as 'sold_elsewhere'. It belongs in the seller's
  // history, reads "Sold elsewhere.", has no Relist (it was sold), and is off the live listings.
  // @mutate src/components/declutter/DeclutterMineViews.tsx | .filter((i) => PAST_LISTING.has(i.status)).concat( | .filter((i) => i.status === "withdrawn").concat(
  // @mutate src/components/declutter/DeclutterTakenDown.tsx | {item.status === "withdrawn" && <ReopenListingButton itemId={item.id} quiet />} | {true && <ReopenListingButton itemId={item.id} quiet />}
  // @mutate src/components/declutter/myItemsQuery.ts | new Set(["withdrawn", "sold_elsewhere", "removed", "rejected"]) | new Set(["withdrawn", "removed", "rejected"])
  it("a listing sold elsewhere is in Selling history, reads Sold elsewhere, has no Relist, and is off Your listings (A2-5)", async () => {
    const SOLD = { ...ITEM, id: "i8", status: "sold_elsewhere", title: "Brass lamp", current_price_cents: 2000 };
    state.mine = [ITEM, SOLD];
    const { container } = at("/declutter?tab=selling");
    const group = await screen.findByRole("region", { name: "Selling history" });
    const row = within(group).getByText("Brass lamp").closest("li") as HTMLElement;
    expect(within(row).getByText("Sold elsewhere.")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "List again with new photos" })).toBeNull();
    expect((container.querySelector('[data-status-box="taken"]') as HTMLElement).textContent).toContain("History");
    const listings = screen.getByRole("region", { name: "Your listings" });
    expect(within(listings).queryByText("Brass lamp")).toBeNull();
    expect(within(listings).getByText("Oak rocking chair")).toBeInTheDocument();
  });

  // FTUD-271 (first-time-user audit 12-11): history was always drawn in full and could not be cleared.
  // @mutate src/components/declutter/DeclutterTakenDown.tsx |   const shownItems = all ? items : items.slice(0, HISTORY_FIRST); |   const shownItems = items;
  // @mutate src/components/declutter/DeclutterTakenDown.tsx |   const items = allItems.filter((i) => !cleared.has(i.id)); |   const items = allItems;
  it("FTUD-271: Selling history shows 3 rows with See all, and Clear empties it (and stays cleared)", async () => {
    localStorage.removeItem("helpr_decl_hist_cleared_u1");
    const gone = [1, 2, 3, 4, 5].map((n) => ({ ...ITEM, id: `w${n}`, status: "withdrawn", title: `Gone thing ${n}` }));
    state.mine = [ITEM, ...gone];
    const first = at("/declutter?tab=selling");
    const group = await screen.findByRole("region", { name: "Selling history" });
    expect(group.querySelectorAll("[data-taken-down-row]")).toHaveLength(3);
    fireEvent.click(within(group).getByRole("button", { name: "See all (5)" }));
    expect(group.querySelectorAll("[data-taken-down-row]")).toHaveLength(5);
    fireEvent.click(within(group).getByRole("button", { name: "Clear" }));
    fireEvent.click(await screen.findByRole("button", { name: "Clear history" }));
    expect(screen.queryByRole("region", { name: "Selling history" })).toBeNull();
    first.unmount();
    // Cleared on this device for this account: a fresh visit stays clear, and a new row shows.
    state.mine = [ITEM, ...gone, { ...ITEM, id: "w6", status: "withdrawn", title: "Gone thing 6" }];
    at("/declutter?tab=selling");
    const again = await screen.findByRole("region", { name: "Selling history" });
    expect(Array.from(again.querySelectorAll("[data-taken-down-row]")).map((r) => r.textContent)).toEqual([expect.stringContaining("Gone thing 6")]);
    localStorage.removeItem("helpr_decl_hist_cleared_u1");
  });
});

/**
 * Audit 2, A2-20 (idea 3: a "Cancelled / Sold elsewhere / Deleted" history in Selling): a sale that ended without a
 * handover left the seller no record (the buyer keeps one on Buying). Every seller line that ended ('missed',
 * 'cancelled_by_seller'; with or without the order closed as 'refunded') is a row in Selling history saying what
 * happened, and counts in the History chip; a buyer's own ended line never shows on Selling.
 * @mutate src/components/declutter/DeclutterEndedSales.tsx | l.my_side === "seller" && (l.status === "missed" \|\| l.status === "cancelled_by_seller") | l.my_side === "seller" && l.status === "missed"
 * @mutate src/components/declutter/DeclutterMineViews.tsx |   const history = takenDown.length + ended.length; |   const history = takenDown.length;
 * @mutate src/components/declutter/DeclutterTakenDown.tsx |         <EndedSaleRows lines={shownEnded} />\n |
 * @mutate src/components/declutter/DeclutterTakenDown.tsx |   const total = items.length + ended.length; |   const total = items.length;
 * @mutate src/components/declutter/DeclutterEndedSales.tsx |   if (l.order_status === "refunded") { |   if (false) {
 * @mutate src/components/declutter/DeclutterEndedSales.tsx | free ? t("dsl.end.missedRefundFree") : t("dsl.end.missedRefund"); | free ? t("dsl.end.missedRefundFree") : t("dsl.end.missed");
 */
describe("Selling history: sales that ended without a handover (A2-20)", () => {
  beforeEach(() => {
    state.offers = [];
  });
  const seller = (over: Record<string, unknown>) => ({
    line_id: `l-${String(over.item_title)}`, item_id: "i1", my_side: "seller", seller_id: "u1", price_cents: 3200, checkout_by: "2026-10-27T12:00:00Z",
    order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true, ...over,
  });

  it("each kind of ended sale is a row with its own words; the chip counts them; a buyer's ended line is not here", async () => {
    state.mine = [ITEM];
    state.cart = [
      seller({ item_title: "Ran out", status: "missed" }),
      seller({ item_title: "Called off", status: "cancelled_by_seller" }),
      seller({ item_title: "No-show", status: "missed", order_id: "o1", order_status: "refunded" }),
      seller({ item_title: "Seller cancelled", status: "cancelled_by_seller", order_id: "o2", order_status: "refunded" }),
      seller({ item_title: "Free no-show", status: "missed", order_id: "o3", order_status: "refunded", price_cents: 0 }),
      seller({ item_title: "Free cancelled", status: "cancelled_by_seller", order_id: "o4", order_status: "refunded", price_cents: 0 }),
      seller({ item_title: "Free ran out", status: "missed", price_cents: 0 }),
      { ...seller({ item_title: "Bought by me", status: "missed" }), my_side: "buyer" },
    ];
    const WORDS: Record<string, string> = {
      "Ran out": "The buyer didn't check out in time. Nothing was charged.",
      "Called off": "You called off the sale. Nothing was charged.",
      // BUY-46: no cause the status can't prove ('missed' is every no-fault close, no Helpr in time included).
      "No-show": "Cancelled after the buyer paid. They were refunded, and your item is back on sale.",
      "Seller cancelled": "Cancelled on your side after the buyer paid. They were refunded.",
      "Free no-show": "The pickup was cancelled. Your item is back up.",
      "Free cancelled": "The pickup was cancelled on your side.",
      "Free ran out": "The person you picked didn't choose a pickup in 48 hours. It's back up.",
    };
    const { container } = at("/declutter?tab=selling");
    const group = await screen.findByRole("region", { name: "Selling history" });
    fireEvent.click(within(group).getByRole("button", { name: /^See all/ })); // FTUD-271: 3 rows until See all
    const rows = Array.from(group.querySelectorAll("[data-ended-sale-row]"));
    expect(rows.length).toBe(Object.keys(WORDS).length);
    expect(rows.length).toBeGreaterThan(6);
    for (const [title, words] of Object.entries(WORDS)) {
      const row = rows.find((r) => r.textContent?.includes(title))!;
      expect(row, title).toBeTruthy();
      expect(row.textContent, title).toContain(words);
      expect(row.textContent, title).not.toMatch(/fee/i);
    }
    expect(group.textContent).not.toContain("Bought by me");
    expect((container.querySelector('[data-status-box="taken"]') as HTMLElement).textContent).toContain(String(Object.keys(WORDS).length));
  });

  it("only an ended sale (nothing taken down): the History chip and section still show", async () => {
    state.mine = [ITEM];
    state.cart = [seller({ item_title: "Ran out", status: "missed" })];
    const { container } = at("/declutter?tab=selling");
    const group = await screen.findByRole("region", { name: "Selling history" });
    expect(within(group).getByText("Ran out")).toBeInTheDocument();
    expect(container.querySelector('[data-status-box="taken"]')).not.toBeNull();
  });
});

// #18 (lead 2026-10-28): "Take this item off sale?" was the browser's window.confirm (a grey system box). It is the
// shared in-app ConfirmSheet now; src/test/declutterNoBrowserConfirm.test.ts keeps it at zero for this file.
// @mutate src/components/declutter/DeclutterMyListingsView.tsx |                     onClick={() => setAsking(item)} |                     onClick={() => { if (window.confirm("Take this item off sale?")) takeDown.mutate(item.id); }}
describe("#18: taking a listing down asks in the app", () => {
  it("Take down opens the sheet; Not now changes nothing; Take down takes it down", async () => {
    withdrawSpy.mockClear();
    const confirmSpy = vi.spyOn(window, "confirm").mockImplementation(() => { throw new Error("window.confirm used"); });
    state.mine = [{ ...ITEM, id: "i7", status: "pending_review", title: "Wicker chair" }];
    state.offers = [];
    state.cart = [];
    at("/declutter?tab=selling");
    // D4-12: the row's button names its item.
    // @mutate src/components/declutter/DeclutterMyListingsView.tsx |                     aria-label={t(item.status === "draft" ? "decl.sl.deleteAria" : "decl.sl.takeDownAria", { title: item.title })} |                     aria-label="Take down"
    fireEvent.click(await screen.findByRole("button", { name: "Take down Wicker chair" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Take this item off sale?")).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("dialog")).toBeNull(); // the sheet closes on the press itself
    expect(withdrawSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Take down Wicker chair" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Take down" }));
    await waitFor(() => expect(withdrawSpy).toHaveBeenCalledWith("i7"));
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });
});

/**
 * Deep audit SE-4 (2026-10-28): a claimed FREE item read "Sold" on Selling before anyone picked it up. A free item is
 * claimed, never sold: declutter_claim_free reserves it, declutter_checkout_free moves it to 'sold' with nothing paid
 * (20261027170717), and only the handover makes it 'completed'. Every seller-facing status word comes from
 * sellerStatusLabel; a paid sale still reads "Sold".
 */
describe("Selling tab: a claimed free item is never 'Sold'", () => {
  beforeEach(() => {
    state.offers = [];
    state.cart = [];
  });

  it("free + reserved reads 'Spoken for', free + sold 'Spoken for · waiting for pickup', a paid sale 'Sold'", async () => {
    state.mine = tagged([
      { ...ITEM, id: "f1", status: "reserved", title: "Free lamp", current_price_cents: 0 },
      { ...ITEM, id: "f2", status: "sold", title: "Free chair", current_price_cents: 0 },
      { ...ITEM, id: "p1", status: "sold", title: "Paid desk", current_price_cents: 3200 },
    ]);
    const { container } = at("/declutter?tab=selling");
    await soldRowsOnlyInSearch(container, ["Free chair", "Paid desk"]);
    const line = (title: string) => {
      const row = Array.from(container.querySelectorAll("[data-listing-row]")).find((r) => r.textContent?.includes(title))!;
      return row.querySelector("[data-listing-status]")!.textContent;
    };
    expect(line("Free lamp")).toBe("Spoken for");
    expect(line("Free chair")).toBe("Spoken for · waiting for pickup");
    expect(line("Paid desk")).toBe("Sold");
  });

  it("no seller screen reads a listing's status word straight from the decl.st.* words (only sellerStatusLabel does)", () => {
    const dirs = ["src/components/declutter", "src/pages/declutter"];
    const files = dirs.flatMap((d) =>
      (readdirSync(join(process.cwd(), d), { recursive: true }) as string[])
        .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
        .map((f) => `${d}/${f}`),
    );
    expect(files.length).toBeGreaterThan(40);
    const offenders = files.filter(
      (f) => f !== "src/components/declutter/declutterUi.tsx" && /["'`]decl\.st\./.test(blankComments(readFileSync(join(process.cwd(), f), "utf8"))),
    );
    expect(offenders).toEqual([]);
  });
});

/**
 * Deep audit SE-5 (2026-10-28, shot 49b): "Blue enamel mug · Handed over · $40" on a mug that sold for $32. A sold
 * listing's row shows what it sold for (its paid cart line, fetchMySales), and no figure at all while that is
 * unknown, never the list price in its place. An unsold listing keeps its current price.
 */
describe("Selling tab: a sold listing shows what it sold for", () => {
  beforeEach(() => {
    state.offers = [];
    state.cart = [];
  });

  const price = (container: HTMLElement, title: string) => {
    const row = Array.from(container.querySelectorAll("[data-listing-row]")).find((r) => r.textContent?.includes(title))!;
    return row.querySelector("[data-listing-price]")?.textContent ?? null;
  };

  it("sold and handed over: the sold price; live: the current price", async () => {
    state.mine = tagged([
      { ...ITEM, id: "s1", status: "completed", title: "Blue enamel mug", price_cents: 4000, current_price_cents: 4000 },
      { ...ITEM, id: "s2", status: "sold", title: "Oak desk", price_cents: 9000, current_price_cents: 9000 },
      { ...ITEM, id: "s3", status: "live", title: "Floor lamp", price_cents: 2500, current_price_cents: 2000 },
    ]);
    state.sales = new Map([["s1", { cents: 3200, orderId: "o1" }], ["s2", { cents: 7500, orderId: "o2" }]]);
    const { container } = at("/declutter?tab=selling");
    await soldRowsOnlyInSearch(container, ["Blue enamel mug", "Oak desk"]);
    await waitFor(() => expect(price(container, "Blue enamel mug")).toBe("$32"));
    expect(price(container, "Oak desk")).toBe("$75");
    expect(price(container, "Floor lamp")).toBe("$20");
  });

  it("a sold listing whose sale price is unknown shows no figure, never its list price", async () => {
    state.mine = tagged([{ ...ITEM, id: "s1", status: "completed", title: "Blue enamel mug", price_cents: 4000, current_price_cents: 4000 }]);
    state.sales = new Map();
    const { container } = at("/declutter?tab=selling");
    await soldRowsOnlyInSearch(container, ["Blue enamel mug"]);
    await new Promise((r) => setTimeout(r, 50));
    expect(price(container, "Blue enamel mug")).toBeNull();
    expect(container.querySelector("[data-selling-list]")!.textContent).not.toContain("$40");
  });
});

/**
 * Deep audit #60 (2026-10-28, idea 6: "Show the sold price and payout status in Selling"): a sold listing's ONE status
 * line also says where its payout stands, from the seller's own payout row matched by the sale's order
 * (fetchMySales -> order id -> fetchMyPayouts), never a fee figure. A free (claimed) item has no payout words.
 */
describe("Selling tab: a sold listing says where its payout stands", () => {
  beforeEach(() => {
    state.offers = [];
    state.cart = [];
    state.profile = {};
  });

  const statusOf = (container: HTMLElement, title: string) => {
    const row = Array.from(container.querySelectorAll("[data-listing-row]")).find((r) => r.textContent?.includes(title))!;
    return row.querySelector("[data-listing-status]")!.textContent;
  };

  it("paid out (dated), payout pending, sold before the handover, a handed-over sale with no payout row yet, a free claim", async () => {
    // DEC-277: a seller whose bank is ready; a waiting payout then waits on the sale, not on setup.
    state.profile = { stripe_account_id: "acct_test", stripe_payouts_enabled: true };
    const PAID_AT = "2026-10-29T15:00:00Z";
    state.mine = tagged([
      { ...ITEM, id: "a1", status: "completed", title: "Blue enamel mug" },
      { ...ITEM, id: "a2", status: "completed", title: "Oak desk" },
      { ...ITEM, id: "a3", status: "sold", title: "Floor lamp" },
      { ...ITEM, id: "a4", status: "completed", title: "Rocking chair" },
      { ...ITEM, id: "a5", status: "sold", title: "Wicker basket", current_price_cents: 0 },
    ]);
    state.sales = new Map([
      ["a1", { cents: 3200, orderId: "o1" }], ["a2", { cents: 7500, orderId: "o2" }], ["a3", { cents: 2000, orderId: "o3" }],
      ["a4", { cents: 5000, orderId: "o4" }], ["a5", { cents: 0, orderId: "o5" }],
    ]);
    state.payouts = [
      { order_id: "o2", items_cents: 7500, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: 7500, status: "pending", executed_at: null },
      { order_id: "o1", items_cents: 3200, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: 3200, status: "succeeded", executed_at: PAID_AT },
    ];
    const day = new Date(PAID_AT).toLocaleDateString([], { month: "short", day: "numeric" }).replace(/ /g, "\u00a0");
    const { container } = at("/declutter?tab=selling");
    await soldRowsOnlyInSearch(container, ["Blue enamel mug", "Oak desk", "Floor lamp", "Rocking chair", "Wicker basket"]);
    await waitFor(() => expect(statusOf(container, "Blue enamel mug")).toBe(`Handed over · Paid out ${day}`));
    expect(statusOf(container, "Oak desk")).toBe("Handed over · Payout once the sale is final");
    expect(statusOf(container, "Floor lamp")).toBe("Sold · Paid 24 hours after the handover");
    expect(statusOf(container, "Rocking chair")).toBe("Handed over");
    expect(statusOf(container, "Wicker basket")).toBe("Spoken for · waiting for pickup");
    // Never a fee figure on the line.
    for (const t of ["Blue enamel mug", "Oak desk", "Floor lamp"]) expect(statusOf(container, t)).not.toMatch(/\$|fee/i);
  });

  // Audit 1b D2-2 (1b-s-order-afterprob-p1-1440): the row said "Sold · Paid 24 hours after the handover" while a
  // problem held the money. The row reads the order's open problem by the sale's order id.
  // @mutate src/components/declutter/DeclutterMyListingsView.tsx | listingNextStep(item, sales.data?.get(item.id)?.cents, payoutOf(item.id), problemOn(item.id), | listingNextStep(item, sales.data?.get(item.id)?.cents, payoutOf(item.id), false,
  it("an open problem: the sold row says the money is held; another sale's row is unchanged (D2-2)", async () => {
    state.mine = tagged([{ ...ITEM, id: "a3", status: "sold", title: "Floor lamp" }, { ...ITEM, id: "a6", status: "sold", title: "Side table" }]);
    state.sales = new Map([["a3", { cents: 2000, orderId: "o3" }], ["a6", { cents: 2500, orderId: "o6" }]]);
    state.payouts = [];
    state.problems = [{ id: "p1", order_id: "o3", reporter_side: "buyer", reason: "damaged" }];
    const { container } = at("/declutter?tab=selling");
    await soldRowsOnlyInSearch(container, ["Floor lamp", "Side table"]);
    await waitFor(() => expect(statusOf(container, "Floor lamp")).toBe("Sold · Held while Louisiana Helpr looks at a problem"));
    expect(statusOf(container, "Side table")).toBe("Sold · Paid 24 hours after the handover");
    state.problems = [];
  });

  // NIGHT-BUYINGopenpr-3 (lead 10-31): "To answer" was empty with a buyer's report waiting on the seller's side. It
  // now counts each sale whose report waits on the seller and lists those sale cards (a chip never counts what it hides).
  // @mutate src/components/declutter/DeclutterMineViews.tsx |   const toAnswer = (todo?.sellerOffers ?? 0) + questions.count + reports.size + bundleAsks + tradeAsks + freeAsks.length; |   const toAnswer = (todo?.sellerOffers ?? 0) + questions.count + bundleAsks + tradeAsks + freeAsks.length;
  // @mutate src/components/declutter/DeclutterMineViews.tsx |       {only === "offers" && reports.size > 0 && <PaidOrders side="seller" show={(id) => reports.has(id)} title={t("dsl.reportsTitle")} />}\n |
  // @mutate src/components/declutter/useSellerReportsToAnswer.ts |   return !!p && p.status === "open" && p.reporter_side !== "seller" && !p.other_side_note; |   return !!p && p.status === "open" && !p.other_side_note;
  // @mutate src/components/declutter/useSellerReportsToAnswer.ts |   return !!p && p.status === "open" && p.reporter_side !== "seller" && !p.other_side_note; |   return !!p && p.status === "open" && p.reporter_side !== "seller";
  it("openpr-3: a buyer's report waiting on the seller counts under To answer and lists that sale there, only that one", async () => {
    const sale = (id: string) => ({ line_id: `l-${id}`, item_id: `i-${id}`, item_title: `Sale ${id}`, my_side: "seller", seller_id: "u1", price_cents: 3000,
      status: "paid", checkout_by: "2026-10-27T12:00:00Z", order_id: id, order_status: "paid", handover: "porch", premium_cents: 0, total_cents: 3000, porch_ok: true });
    const open = (id: string, over: Record<string, unknown>) => ({ id: `p-${id}`, order_id: id, reporter_side: "buyer", reason: "damaged", note: "x",
      photo_paths: [], status: "open", created_at: "2026-10-30T12:00:00Z", other_side_note: null, ...over });
    state.mine = [ITEM];
    state.payouts = [];
    // o1: the buyer's report, no side from me yet (mine to answer). o2: I answered. o3: I reported it. o4: no problem.
    state.cart = ["o1", "o2", "o3", "o4"].map(sale);
    state.problems = ["o1", "o2", "o3"].map((id) => ({ id: `p-${id}`, order_id: id, reporter_side: id === "o3" ? "seller" : "buyer", reason: "damaged" }));
    state.problemRows = { o1: open("o1", {}), o2: open("o2", { other_side_note: "It left here fine." }), o3: open("o3", { reporter_side: "seller" }) };
    try {
      const { container } = at("/declutter?tab=selling");
      const chip = () => container.querySelector('[data-status-box="offers"]') as HTMLElement;
      await waitFor(() => expect(chip().textContent).toBe("To answer · 1"));
      fireEvent.click(chip());
      await waitFor(() => expect(Array.from(container.querySelectorAll("[data-paid-order]")).map((e) => e.getAttribute("data-paid-order"))).toEqual(["o1"]));
      expect(screen.queryByText("Nothing to answer right now.")).toBeNull();
    } finally {
      state.cart = [];
      state.problems = [];
      state.problemRows = {};
    }
  });

  // Deep audit 11-22 #50: "Pickups to do · 3" opened 5+ cards (a Helpr delivery, finished sales); "To answer · 2" was
  // headed "Sold: pickup and payout · 3 to hand over"; "All · 25" summed unlike things. Every chip now opens exactly
  // the cards it counts, headed after the chip, and All has no number.
  // @mutate src/components/declutter/DeclutterMineViews.tsx |     <PaidOrders side="seller" handOverOnly={only === "sold"} quietWhenEmpty={only === null} /> |     <PaidOrders side="seller" quietWhenEmpty={only === null} />
  // @mutate src/components/declutter/DeclutterTabParts.tsx |   const show = handOverOnly ? (id: string) => handOverIds.has(id) : showProp; |   const show = showProp;
  // @mutate src/components/declutter/DeclutterMineViews.tsx | show={(id) => reports.has(id)} title={t("dsl.reportsTitle")} /> | show={(id) => reports.has(id)} />
  // @mutate src/components/declutter/DeclutterMineViews.tsx |         {t("decl.mv.all")}\n |         {t("decl.mv.all")} · 9\n
  it("#50: To hand over opens exactly the sales it counts, each chip's list is headed after it, All has no number", async () => {
    const sale = (id: string, over: Record<string, unknown> = {}) => ({ line_id: `l-${id}`, item_id: `i-${id}`, item_title: `Sale ${id}`, my_side: "seller", seller_id: "u1",
      price_cents: 3000, status: "paid", checkout_by: "2026-10-27T12:00:00Z", order_id: id, order_status: "paid", handover: "porch", premium_cents: 0, total_cents: 3000, porch_ok: true, ...over });
    state.mine = [ITEM];
    state.payouts = [];
    // h1, h2: to hand over. d1: a Helpr delivery. f1: handed over. p1: on hold for the buyer's report (To answer).
    state.cart = [sale("h1"), sale("h2"), sale("d1", { handover: "delivery" }), sale("f1", { order_status: "handed_over" }), sale("p1")];
    state.problems = [{ id: "p-p1", order_id: "p1", reporter_side: "buyer", reason: "damaged" }];
    state.problemRows = { p1: { id: "p-p1", order_id: "p1", reporter_side: "buyer", reason: "damaged", note: "x", photo_paths: [], status: "open", created_at: "2026-10-30T12:00:00Z", other_side_note: null } };
    try {
      const { container } = at("/declutter?tab=selling");
      const chip = (k: string) => container.querySelector(`[data-status-box="${k}"]`) as HTMLElement;
      const cards = () => Array.from(container.querySelectorAll("[data-paid-order]")).map((e) => e.getAttribute("data-paid-order")).sort();
      await waitFor(() => expect(chip("sold").textContent).toBe("To hand over · 2"));
      const all = screen.getByRole("button", { name: /^All/ });
      expect(all.textContent).toBe("All");
      fireEvent.click(chip("sold"));
      await waitFor(() => expect(cards()).toEqual(["h1", "h2"]));
      expect(Number(/\d+/.exec(chip("sold").textContent ?? "")?.[0])).toBe(cards().length);
      expect(container.querySelector("[data-paid-heading]")?.textContent).toBe("To hand over");
      fireEvent.click(chip("offers"));
      await waitFor(() => expect(cards()).toEqual(["p1"]));
      expect(container.querySelector("[data-paid-heading]")?.textContent).toBe("Problem reports to answer");
    } finally {
      state.cart = [];
      state.problems = [];
      state.problemRows = {};
    }
  });

  // Final review of the 12-25 fixes: the one paid sale waits on somebody else, and the To hand over chip opened a blank screen.
  // @mutate src/components/declutter/DeclutterTabParts.tsx |   if (handOverOnly && toHandOver === 0 && | if (false &&
  it("To hand over with sales but none to hand over says so, never a blank screen", async () => {
    state.mine = [ITEM];
    state.payouts = [];
    state.cart = [{ line_id: "l-d1", item_id: "i-d1", item_title: "Sale d1", my_side: "seller", seller_id: "u1", price_cents: 3000, status: "paid",
      checkout_by: "2026-10-27T12:00:00Z", order_id: "d1", order_status: "paid", handover: "delivery", premium_cents: 0, total_cents: 3000, porch_ok: true }];
    try {
      const { container } = at("/declutter?tab=selling");
      await waitFor(() => expect(container.querySelector('[data-paid-order="d1"]')).toBeTruthy());
      fireEvent.click(container.querySelector('[data-status-box="sold"]') as HTMLElement);
      await waitFor(() => expect(screen.getByText("Nothing to hand over right now")).toBeInTheDocument());
      expect(container.querySelector('[data-paid-order="d1"]')).toBeNull();
    } finally {
      state.cart = [];
    }
  });

  // F359b (audit 11-10): a new ask on a free listing never reached "To answer" (the count stayed put, no card).
  // @mutate src/components/declutter/DeclutterMineViews.tsx | + bundleAsks + tradeAsks + freeAsks.length; | + bundleAsks + tradeAsks;
  // @mutate src/components/declutter/DeclutterMineViews.tsx |       {show("offers") && <FreeAsksToPick rows={freeAsks} />}\n |
  it("F359b: a free listing people asked for counts under To answer and lists there with Pick", async () => {
    state.mine = [{ ...ITEM, id: "f1", title: "Box of mason jars", current_price_cents: 0 }];
    state.freeAsks = [{ item_id: "f1", title: "Box of mason jars", asked: 2, first_at: "2026-11-10T12:00:00Z" }];
    try {
      const { container } = at("/declutter?tab=selling");
      const chip = () => container.querySelector('[data-status-box="offers"]') as HTMLElement;
      await waitFor(() => expect(chip().textContent).toBe("To answer · 1"));
      fireEvent.click(chip());
      const list = await waitFor(() => container.querySelector("[data-free-asks-to-pick]") as HTMLElement);
      expect(list).not.toBeNull();
      const link = within(list).getByRole("link", { name: /Box of mason jars/ });
      expect(link.getAttribute("href")).toBe("/declutter/item/f1#free-requests");
      expect(link.textContent).toContain("Free · 2 asked");
      expect(link.textContent).toContain("Pick");
      expect(screen.queryByText("Nothing to answer right now.")).toBeNull();
    } finally {
      state.freeAsks = [];
    }
  });

  // A3-78 (audit 11-01): a no-show report the seller must answer, and a refund request on a handed-over sale, count
  // under "To answer" too (the chip never counts what it hides, and never hides what waits on the seller).
  // @mutate src/components/declutter/useSellerReportsToAnswer.ts |   open.forEach((id, i) => { if (noShowAwaitsSeller(handovers[i]?.data)) out.add(id); }); |
  // @mutate src/components/declutter/useSellerReportsToAnswer.ts |   (refundsOn ? handed : []).forEach((id, i) => { if (refundAwaitsSeller(refunds[i]?.data)) out.add(id); }); |
  it("A3-78: a no-show report and a refund request waiting on the seller count under To answer", async () => {
    const sale = (id: string, order_status: string) => ({ line_id: `l-${id}`, item_id: `i-${id}`, item_title: `Sale ${id}`, my_side: "seller", seller_id: "u1", price_cents: 3000,
      status: "paid", checkout_by: "2026-10-27T12:00:00Z", order_id: id, order_status, handover: "porch", premium_cents: 0, total_cents: 3000, porch_ok: true });
    state.mine = [ITEM];
    state.payouts = [];
    // n1: a no-show report to answer. n2: none. r1: a refund request open. r2: a refund request with Louisiana Helpr.
    state.cart = [sale("n1", "paid"), sale("n2", "paid"), sale("r1", "handed_over"), sale("r2", "handed_over")];
    state.handovers = { n1: { order_id: "n1", status: "paid", side: "seller", confirmed_at: null, set_out_at: null, set_out_photo_path: null, picked_up_at: null, no_show_reported_at: "2026-11-01T15:00:00Z", no_show_answer_by: "2026-11-02T15:00:00Z" } };
    state.refunds = { r1: { request: { status: "open", answer_by: "2026-11-02T19:46:00Z" } }, r2: { request: { status: "to_admin" } } };
    try {
      const { container } = at("/declutter?tab=selling");
      const chip = () => container.querySelector('[data-status-box="offers"]') as HTMLElement;
      await waitFor(() => expect(chip().textContent).toBe("To answer · 2"));
    } finally {
      state.cart = [];
      state.handovers = {};
      state.refunds = {};
    }
  });

  it("every payout status has words; a free item or an unread sale has none", async () => {
    const { soldPayoutWords } = await import("@/lib/declutter/soldPayout");
    const day = () => "Oct 29";
    const statuses = ["succeeded", "pending", "failed", "nothing_due"] as const;
    expect(statuses.length).toBeGreaterThan(3);
    for (const st of statuses) expect(soldPayoutWords("completed", 3200, { status: st, executed_at: "2026-10-29T15:00:00Z" }, day), st).toBeTruthy();
    expect(soldPayoutWords("completed", 3200, { status: "succeeded", executed_at: "2026-10-29T15:00:00Z" }, day)).toBe("Paid out Oct 29");
    expect(soldPayoutWords("completed", 3200, { status: "failed", executed_at: null }, day)).toBe("Payout didn't go through yet");
    expect(soldPayoutWords("completed", 0, { status: "nothing_due", executed_at: null }, day)).toBeNull();
    expect(soldPayoutWords("sold", 0, null, day)).toBeNull();
    expect(soldPayoutWords("completed", undefined, null, day)).toBeNull();
  });

  // Audit 1b D2-2: the listing row said "Sold · Paid 24 hours after the handover" while a problem held the money.
  // @mutate src/lib/declutter/soldPayout.ts |   if (problemOpen && !(payout && payoutWentOut(payout.status))) return | if (false) return
  it("an open problem: the row says the money is held, until it was paid out (D2-2)", async () => {
    const { soldPayoutWords } = await import("@/lib/declutter/soldPayout");
    const day = () => "Oct 29";
    const held = "Held while Louisiana Helpr looks at a problem";
    expect(soldPayoutWords("sold", 3200, null, day, true)).toBe(held);
    expect(soldPayoutWords("completed", 3200, { status: "pending", executed_at: null }, day, true)).toBe(held);
    expect(soldPayoutWords("completed", 3200, { status: "succeeded", executed_at: "2026-10-29T15:00:00Z" }, day, true)).toBe("Paid out Oct 29");
    expect(soldPayoutWords("sold", 0, null, day, true)).toBeNull();
    expect(soldPayoutWords("sold", 3200, null, day)).toBe("Paid 24 hours after the handover");
  });
});

/**
 * B68 (review of b04c978c8f, 11-01): "Put back on sale" deletes the unpaid haul-away job, then puts the item back.
 * The haul-away code is loaded BEFORE the delete, so a load that comes back empty never leaves a deleted job with
 * the item still off sale: nothing is deleted, the wait fails (no reload follows here), and the seller is told.
 * @mutate src/components/declutter/useHaulRowActions.ts |       const lib = (await haulLib()) ?? (await untilReload());\n      await releaseHaulJob(row, lib);\n      return lib.cancelHaulAway(row.item_id); |       await releaseHaulJob(row, (await haulLib()) ?? (await untilReload()));\n      return ((await haulLib()) ?? (await untilReload())).cancelHaulAway(row.item_id);
 */
describe("haul-away put back during a prevented preload (B68)", () => {
  const ROW = { item_id: "i1", title: "Oak rocking chair", description: "", delivery_size: "large", item_status: "paused", state: "unpaid", eligible_at: null, job_id: "j1", job_hold: null };
  beforeEach(() => {
    state.mine = [{ ...ITEM, status: "paused" }];
    haul.rows = [ROW]; haul.deleted = []; haul.cancelled = []; haul.emptyLoads = 0; haul.plan = [];
    toastErr.mockClear();
  });

  it("normally deletes the job, then puts the item back", async () => {
    at("/declutter?tab=selling");
    fireEvent.click(await screen.findByRole("button", { name: "Put back on sale" }));
    await waitFor(() => expect(haul.cancelled).toEqual(["i1"]));
    expect(haul.deleted).toEqual(["j1"]);
  });

  it("the code comes back empty: nothing is deleted, and the seller is told (never a deleted job with the item off sale)", async () => {
    at("/declutter?tab=selling");
    const btn = await screen.findByRole("button", { name: "Put back on sale" });
    haul.emptyLoads = 1;
    fireEvent.click(btn);
    await waitFor(() => expect(toastErr).toHaveBeenCalled());
    expect(haul.deleted).toEqual([]);
    expect(haul.cancelled).toEqual([]);
  });

  it("a load coming back empty after the first one cannot strand a deleted job: every delete is followed by the put-back", async () => {
    at("/declutter?tab=selling");
    const btn = await screen.findByRole("button", { name: "Put back on sale" });
    haul.plan = [false, true];
    fireEvent.click(btn);
    await waitFor(() => expect(haul.deleted.length + toastErr.mock.calls.length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 50));
    expect(haul.cancelled).toEqual(haul.deleted.length ? ["i1"] : []);
  });
});

/**
 * Owner 11-13 (phone): "In declutter when I'm in the sell tab and go to search my listing it moved the tab to browse
 * but I'm trying to look in my items I'm selling." On Selling the bar is a field over the seller's OWN listings (every
 * status shown there, title and description): it stays on Selling, an empty result says so with Clear, and switching
 * tabs clears it. Red on c0757273e3: Selling's phone bar was a link to Browse, and the desktop had no field at all.
 */
describe("Selling's search finds the seller's own listings in place (owner 11-13)", () => {
  beforeEach(() => {
    state.mine = [...EVERY_STATUS, { ...ITEM, id: "i6", title: "Bookshelf", description: "Solid walnut, five shelves" }];
    state.offers = [];
    state.cart = [];
  });
  const rows = () => [...document.querySelectorAll("[data-listing-row] [data-listing-open] p[title]:not([data-listing-status])")].map((p) => p.getAttribute("title"));
  // Owner 11-21 (search is just the icon, every width): the magnifier opens the field; a tap on it, then the field.
  const field = () => {
    const icon = screen.queryByRole("button", { name: "Search your listings" });
    if (icon) fireEvent.click(icon);
    return screen.getByRole("searchbox", { name: "Search your listings" });
  };

  it.each([["phone", false], ["desktop", true]] as const)("%s: typing filters Your listings and never leaves Selling", async (_n, desktop) => {
    screenMode.desktop = desktop;
    try {
      const view = at("/declutter?tab=selling");
      await screen.findByRole("heading", { name: /^Your listings/ });
      const box = field();
      expect(rows()).toHaveLength(5); // Q4-65 FTU-1189: the rejected Mirror is in Selling history
      fireEvent.change(box, { target: { value: "rug" } });
      // Still Selling: its heading and rows, never Browse.
      expect(screen.getByRole("heading", { name: /^Your listings/ })).toBeInTheDocument();
      expect(rows()).toEqual(["Rug"]);
      // A draft matches too (every status on the list), and the description counts, accents and case ignored.
      fireEvent.change(box, { target: { value: "DESK" } });
      expect(rows()).toEqual(["Desk"]);
      fireEvent.change(box, { target: { value: "wálnut" } });
      expect(rows()).toEqual(["Bookshelf"]);
      view.unmount();
    } finally {
      screenMode.desktop = true;
    }
  });

  it("desktop: the search sits right before the gear, where the other tabs keep the search icon", async () => {
    at("/declutter?tab=selling");
    const gear = await screen.findByTestId("section-settings");
    expect(screen.queryByRole("link", { name: "Search all sections" })).toBeNull();
    // Closed it is the magnifier, open the field: either way in the slot right before the gear.
    expect(screen.getByRole("button", { name: "Search your listings" }).closest("[data-selling-search]")?.nextElementSibling).toBe(gear);
    expect(field().closest("[data-selling-search]")?.nextElementSibling).toBe(gear);
  });

  it("no match says so with Clear (never Browse); Clear brings every listing back", async () => {
    at("/declutter?tab=selling");
    await screen.findByRole("heading", { name: /^Your listings/ });
    fireEvent.change(field(), { target: { value: "zzz" } });
    expect(screen.getByText("No listings match \u201czzz\u201d")).toBeInTheDocument();
    expect(rows()).toHaveLength(0);
    fireEvent.click(document.querySelector("[data-selling-search-clear]") as HTMLElement);
    expect(rows()).toHaveLength(5); // Q4-65 FTU-1189: the rejected Mirror is in Selling history
    expect(field()).toHaveValue("");
  });

  // Deep audit 11-22 #53: "lamp" filtered Your listings to one row ~7,000 px down, under the to-dos, chips and sale
  // cards, so the search seemed to do nothing. While searching, only the listings show, with the count at the top.
  // @mutate src/components/declutter/DeclutterMineViews.tsx |   if (searching) return <div className="space-y-6" data-selling-searching="">{listings}</div>; |   void searching;
  // @mutate src/components/declutter/DeclutterHomeView.tsx |         searching={searching} |         searching={false}
  it("#53: while searching, the sales, offers, chips and promos step aside and the count shows first", async () => {
    state.cart = [{ line_id: "l-o1", item_id: "i-o1", item_title: "Sale o1", my_side: "seller", seller_id: "u1", price_cents: 3000, status: "paid",
      checkout_by: "2026-10-27T12:00:00Z", order_id: "o1", order_status: "paid", handover: "seller_delivery", premium_cents: 0, total_cents: 3000 }];
    const { container } = at("/declutter?tab=selling");
    await screen.findByRole("heading", { name: /^Your listings/ });
    await waitFor(() => expect(container.querySelector("[data-paid-order='o1']")).not.toBeNull());
    const before = ["[data-status-chips]", "[data-paid-order='o1']", "[data-sell-more]"].filter((q) => container.querySelector(q));
    expect(before.length).toBe(3);
    fireEvent.change(field(), { target: { value: "rug" } });
    expect(rows()).toEqual(["Rug"]);
    for (const q of ["[data-status-chips]", "[data-paid-order]", "[data-sell-more]", "[data-shop-tools]"]) expect(container.querySelector(q), q).toBeNull();
    expect(screen.queryByRole("region", { name: "Offers on your items" })).toBeNull();
    const count = container.querySelector("[data-selling-search-count]") as HTMLElement;
    expect(count.textContent).toBe("1 listing matches \u201crug\u201d");
    // The count is the first thing under the heading, before any row.
    expect(count.compareDocumentPosition(container.querySelector("[data-listing-row]")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(field(), { target: { value: "" } });
    await waitFor(() => expect(container.querySelector("[data-status-chips]")).not.toBeNull());
  });

  it("switching tabs clears the search (OWNER-DECISIONS 11-13)", async () => {
    at("/declutter?tab=selling");
    await screen.findByRole("heading", { name: /^Your listings/ });
    fireEvent.change(field(), { target: { value: "rug" } });
    expect(rows()).toEqual(["Rug"]);
    fireEvent.click(screen.getByRole("tab", { name: /^Buying/ }));
    expect(screen.queryByRole("searchbox", { name: "Search your listings" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /^Selling/ }));
    await screen.findByRole("heading", { name: /^Your listings/ });
    expect(field()).toHaveValue("");
    expect(rows()).toHaveLength(5); // Q4-65 FTU-1189: the rejected Mirror is in Selling history
  });
});
