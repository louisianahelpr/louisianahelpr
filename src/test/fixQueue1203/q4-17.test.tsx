/**
 * Fix queue 12-03, packet Q4-17 (Declutter item page, DeclutterItemView). One test per finding, each named by its id.
 * The item page renders for real; its reads and the heavy child panels are stubbed, so each test checks what one state
 * draws. V-214's guest and member seller cards render for real with their reads stubbed.
 *
 * @mutate src/components/declutter/DeclutterItemView.tsx | offers={!!user && it.accepts_offers !== false && it.status === "live"} guest={!user} listingDown | offers={!!user && it.accepts_offers !== false} guest={!user} listingDown
 * @mutate src/components/declutter/DeclutterItemView.tsx |       {forSale && !(isSeller && it.status === "live") && ( |       {!(isSeller && it.status === "live") && (
 * @mutate src/components/declutter/DeclutterItemView.tsx |             {photos.isError ? ( |             {false ? (
 * @mutate src/components/declutter/DeclutterItemView.tsx |     : it.status === "draft" ? { to: `/declutter/sell?item=${it.id}`, label: "ip.finishListing" } |     : it.status === "draft" ? null
 * @mutate src/components/declutter/DeclutterItemView.tsx |                 {soldCents !== null ? ( |                 {false ? (
 * @mutate src/components/declutter/DeclutterItemView.tsx |                 {it.current_price_cents > 0 && isSeller && forSale && ( |                 {it.current_price_cents > 0 && isSeller && (
 * @mutate src/components/declutter/DeclutterItemView.tsx |             showAddressNote={forSale && !boughtByMe && | showAddressNote={!boughtByMe &&
 * @mutate src/components/declutter/DeclutterItemView.tsx |           {!free && user && !boughtByMe && <PriceHint |           {!free && user && <PriceHint
 * @mutate src/components/declutter/DeclutterItemView.tsx |     placeholderData: () => seedItemFromBrowse(qc, itemId) }); |     });
 * @mutate src/components/declutter/DeclutterItemView.tsx |                 <Link to="/help#faq-declutter" data-item-protection-how="" | <Link to="/help" data-item-protection-how=""
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |     if (askSignal === 0 \|\| offersOff \|\| item.status !== "live" \|\| underAge) return; |     if (askSignal === 0 \|\| offersOff) return;
 * @mutate src/components/declutter/DeclutterGuest.tsx |         {avatarInitials(c.name)} |         {c.name.charAt(0).toUpperCase()}
 * @mutate src/components/declutter/DeclutterSellerCard.tsx |             {noun === "seller" && reviews === 0 && !stats.isError && | {false && reviews === 0 && !stats.isError &&
 * @mutate src/components/declutter/DeclutterSellerCard.tsx | reviews === 0 && !stats.isError && !pickups.isLoading | reviews === 0 && !pickups.isLoading
 * @mutate src/components/declutter/DeclutterItemView.tsx | trades={!free && it.accepts_trades === true} footer={deliveredLine} /> | trades={!free && it.accepts_trades === true} />
 * @mutate src/components/declutter/DeclutterItemView.tsx |           {canAct && !user && !signedOutOwner && <DeclutterGuestAskReport />} |           {false && <DeclutterGuestAskReport />}
 * @mutate src/components/declutter/DeclutterGuest.tsx | })}&reason=report`; | })}`;
 */
import { REPORT_BACK_PARAM } from "@/lib/declutter/reportBack";
import { gatedPageNotice } from "@/pages/auth/loginNotice";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { en } from "@/lib/i18n/en";
import { esItemPage } from "@/lib/i18n/esItemPage";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { esGuest } from "@/lib/i18n/esGuest";

const st = vi.hoisted(() => ({
  user: { id: "buyer" } as { id: string } | null,
  item: null as Record<string, unknown> | null,
  itemHangs: false,
  photos: [] as unknown[],
  photosFail: false,
  photoReads: 0,
  sales: new Map<string, { cents: number; orderId: string | null }>(),
  questionProps: null as Record<string, unknown> | null,
  pickupProps: null as Record<string, unknown> | null,
  priceHint: 0,
  guestCard: null as unknown,
  rating: { avg: 0, count: 0 },
  ratingFails: false,
  pickups: 0,
}));

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: st.user, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: st.user, isReady: true }) }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "idle" } }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), track: vi.fn() }));
vi.mock("@/lib/declutter/itemViews", () => ({ recordItemView: () => undefined }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchItem: () => (st.itemHangs ? new Promise(() => undefined) : Promise.resolve(st.item)),
  fetchPhotos: () => { st.photoReads++; return st.photosFail ? Promise.reject(new Error("network")) : Promise.resolve(st.photos); },
  fetchWatching: async () => new Set<string>(),
  fetchMyCart: async () => [], // DEC-051 (Q4-44): the header price reads the viewer's hold on a reserved item
  fetchItemDropState: async () => null,
  fetchManageState: async () => null,
  // ItemTotalPickupNote (Q3-18 V-211) reads the ways on the same key ItemPickupBlock does; that block is stubbed here.
  fetchItemHandovers: async () => ["porch"],
  fetchMyItemReview: async () => null,
  fetchMySales: async () => st.sales,
  fetchGuestSellerCard: async () => st.guestCard,
  fetchSellerCard: async () => ({ name: "Courtney Broussard", avatarUrl: null, joinedAt: "2026-10-01T12:00:00Z" }),
  fetchSellerPickupCount: async () => st.pickups,
  fetchSellerRating: () => (st.ratingFails ? Promise.reject(new Error("network")) : Promise.resolve(st.rating)),
  fetchSellerReviewTags: async () => [],
  photoPublicUrl: (p: string) => `https://x/${p}`,
}));
// The heavy child panels: stubs that show which props the page passed.
// VD2 item 9: the seller card now reads the seller's account checks; none here, so the card is unchanged.
vi.mock("@/lib/declutter/sellerChecks", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/sellerChecks")>()),
  fetchSellerChecks: async () => null,
}));
vi.mock("@/components/declutter/DeclutterOfferPanel", () => ({ OfferPanel: () => <div data-offer-panel="" /> }));
vi.mock("@/components/declutter/DeclutterQuestions", () => ({
  DeclutterQuestions: (p: Record<string, unknown>) => { st.questionProps = p; return <div data-questions="" />; },
}));
vi.mock("@/components/declutter/ItemPickupBlock", () => ({
  ItemPickupBlock: (p: Record<string, unknown>) => { st.pickupProps = p; return <div data-pickup="" />; },
}));
vi.mock("@/components/declutter/DeclutterPriceHint", () => ({ default: () => { st.priceHint++; return <div data-price-hint="" />; } }));
vi.mock("@/components/declutter/DemandLine", () => ({ DemandLine: () => null }));
vi.mock("@/components/declutter/DeclutterItemRows", () => ({ DeclutterItemRows: () => null, NewestItemsRow: () => null, SoldItemCard: () => null }));
vi.mock("@/components/declutter/DeclutterBundleRow", () => ({ BundleLine: () => null, BundleSaveBox: () => null, useBundleSummary: () => null }));
vi.mock("@/components/declutter/DeclutterMovingSaleNote", () => ({ DeclutterMovingSaleNote: () => null }));
vi.mock("@/components/declutter/DeclutterReportListing", () => ({ DeclutterReportListing: () => null }));
vi.mock("@/components/declutter/SellerTrustBadges", () => ({ SellerTrustBadges: () => null }));
vi.mock("@/components/declutter/ItemViewsCount", () => ({ ItemViewsCount: () => null }));
vi.mock("@/components/declutter/useMyTrades", () => ({ useTradedFor: () => new Map(), useMyTrades: () => ({ data: [] }) }));
vi.mock("@/components/declutter/DeclutterOfferTrade", () => ({ OfferTradeButton: () => null }));
vi.mock("@/components/declutter/DeclutterTradeOffers", () => ({ ItemTradeOffers: () => null }));
vi.mock("@/components/declutter/DeclutterReopenListing", () => ({ PutBackOnSaleButton: () => null, ReopenListingButton: () => null }));
vi.mock("@/components/declutter/useEndedPutBack", () => ({ useEndedPutBack: () => ({ data: undefined }) }));
vi.mock("@/components/declutter/DeclutterManageListing", () => ({ SellerListingPanel: () => <div data-manage="" /> }));
// The item page's member seller card is stubbed; V-214 renders the real one through the import below.
vi.mock("@/components/declutter/DeclutterSellerCard", () => ({ DeclutterSellerCard: () => <div data-seller-card-stub="" /> }));
vi.mock("@/components/declutter/DeliveryPriceList", () => ({ DeliveryPriceList: () => null }));

import ItemView from "@/components/declutter/DeclutterItemView";
import { seedItemFromBrowse, seedPhotosFromBrowse } from "@/components/declutter/itemSeedFromBrowse";
import { DeclutterGuestSeller } from "@/components/declutter/DeclutterGuest";

const ID = "11136d8c-5248-49ec-b944-77728e6701ea";
const ITEM = {
  id: ID, seller_id: "seller", status: "live", title: "oak rocking chair", description: "Sturdy.", category: "furniture",
  condition_stars: 4, delivery_size: "small", price_cents: 2500, current_price_cents: 2500, area_label: "Mid City",
  area_lat: 30.45, area_lng: -91.15, created_at: "2026-11-01T00:00:00Z", live_at: "2026-11-01T00:00:00Z",
  porch_ok: true, accepts_offers: true, accepts_trades: false,
};
const PHOTO = { id: "p1", item_id: ID, storage_path: `${ID}/a.jpg`, position: 0 };

function open(qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/declutter/item/${ID}`]}>
        <ItemView itemId={ID} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const title = () => screen.findByText("Oak Rocking Chair", { selector: "h2" });
const SRC = (rel: string) => blankComments(readFileSync(resolve(__dirname, "../../..", rel), "utf8"));

beforeEach(() => {
  cleanup();
  st.user = { id: "buyer" };
  st.item = { ...ITEM };
  st.itemHangs = false;
  st.photos = [PHOTO];
  st.photosFail = false;
  st.photoReads = 0;
  st.sales = new Map();
  st.questionProps = null;
  st.pickupProps = null;
  st.priceHint = 0;
  st.guestCard = null;
  st.pickups = 0;
  st.rating = { avg: 0, count: 0 };
  st.ratingFails = false;
});

describe("fix queue 1203 Q4-17: Declutter item page", () => {
  it("FTU-0773 FTU-1052 V-210: Buyer protection reads as a toggle (chevron) and explains held money, the 24 hours and the refund, with a Help link", async () => {
    open();
    const toggle = await screen.findByRole("button", { name: "Buyer protection" });
    expect(toggle.querySelector("[data-item-protection-chevron]")).not.toBeNull();
    fireEvent.click(toggle);
    const words = screen.getByText(/never in cash/).closest("[data-item-protected-detail]")?.textContent ?? "";
    expect(words).toMatch(/hold the money until the sale is final/);
    expect(words).toMatch(/24 hours after pickup to report a problem/);
    expect(words).toMatch(/[Yy]ou get your money back/);
    expect(words).not.toMatch(/^Protected:/);
    expect(screen.getByRole("link", { name: "How buyer protection works" }).getAttribute("href")).toBe("/help#faq-declutter");
    // Spanish has every new word too.
    expect(esItemPage["ip.protected"]).toMatch(/nunca en efectivo/);
    expect(esItemPage["ip.protectionHow"]).toBeTruthy();
  });

  it("DEC-046: a reserved item gives the Questions box no 'Make an offer' (offers off), and OfferPanel's ask is live-only", async () => {
    st.item = { ...ITEM, status: "reserved" };
    open();
    await title();
    expect(st.questionProps?.offers).toBe(false);
    cleanup();
    st.item = { ...ITEM };
    open();
    await title();
    expect(st.questionProps?.offers).toBe(true);
    const panel = SRC("src/components/declutter/DeclutterOfferPanel.tsx");
    expect(panel.length).toBeGreaterThan(20000);
    expect(panel).toMatch(/if \(askSignal === 0 \|\| offersOff \|\| item\.status !== "live" \|\| underAge\) return;/);
  });

  it("DEC-047: header Share shows only on a listing others can open", async () => {
    // A buyer's bought (sold) item: no Share.
    st.item = { ...ITEM, status: "sold" };
    open();
    await title();
    expect(screen.queryByRole("button", { name: "Share this item" })).toBeNull();
    // The seller's paused and withdrawn listings: no Share.
    for (const status of ["paused", "withdrawn"]) {
      cleanup();
      st.user = { id: "seller" };
      st.item = { ...ITEM, status };
      open();
      await title();
      expect(screen.queryByRole("button", { name: "Share this item" }), status).toBeNull();
    }
    // A buyer on a live listing still has it.
    cleanup();
    st.user = { id: "buyer" };
    st.item = { ...ITEM };
    open();
    await title();
    expect(screen.getByRole("button", { name: "Share this item" })).toBeTruthy();
  });

  it("DEC-049: a failed photo read says so with Try again, never the empty-gallery placeholder", async () => {
    st.photosFail = true;
    open();
    await title();
    expect(document.querySelector("[data-gallery-empty]")).toBeNull();
    expect(screen.getByText("The photos didn't load.")).toBeTruthy();
    const before = st.photoReads;
    st.photosFail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(st.photoReads).toBe(before + 1));
    // The photo itself arriving is what the wait is for; the error line is gone with it.
    await waitFor(() => {
      expect(document.querySelector("[data-gallery-track]")).not.toBeNull();
      expect(screen.queryByText("The photos didn't load.")).toBeNull();
    });
  });

  it("DEC-050: the seller's own draft, waiting-approval, reserved and sold pages each have a next step; sold shows what it sold for", async () => {
    st.user = { id: "seller" };
    const cases: [string, string, string][] = [
      ["draft", "Finish listing", `/declutter/sell?item=${ID}`],
      ["pending_seller_approval", "Review it", "/declutter?tab=selling"],
      ["reserved", "See the sale", "/declutter?tab=selling"],
      ["sold", "See the sale", "/declutter?tab=selling"],
    ];
    for (const [status, label, href] of cases) {
      cleanup();
      st.item = { ...ITEM, status };
      st.sales = new Map([[ID, { cents: 2000, orderId: "o1" }]]);
      open();
      await title();
      const link = screen.getByRole("link", { name: label });
      expect(link.getAttribute("href"), status).toBe(href);
      if (status === "pending_seller_approval") expect(screen.getByText(/Your Helpr listed this for you/)).toBeTruthy();
      if (status === "sold") expect(await screen.findByText("Sold for $20")).toBeTruthy();
    }
  });

  it("DEC-057: sold and bought pages drop the forward-looking price and address words", async () => {
    // Seller's sold listing: no "Buyers pay ... with the fee", no "address after they pay" note.
    st.user = { id: "seller" };
    st.item = { ...ITEM, status: "sold" };
    open();
    await title();
    expect(document.querySelector("[data-item-buyers-pay]")).toBeNull();
    expect(st.pickupProps?.showAddressNote).toBe(false);
    // The paying buyer's bought item: list price muted, no protection toggle, no price hint, Buying notice.
    cleanup();
    st.user = { id: "buyer" };
    st.priceHint = 0;
    open();
    await title();
    expect(screen.getByText("Listed at $26.95")).toBeTruthy();
    expect(document.querySelector("[data-item-base-price]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Buyer protection" })).toBeNull();
    expect(st.priceHint).toBe(0);
    expect(screen.getByText(/What you paid, your pickup and messages are in/)).toBeTruthy();
    // The seller's live listing still says who pays the total.
    cleanup();
    st.user = { id: "seller" };
    st.item = { ...ITEM };
    open();
    await title();
    expect(document.querySelector("[data-item-buyers-pay]")).not.toBeNull();
  });

  it("DEC-059: the delivery size row is labeled 'Delivery size' and reads 'Small (fits in a car)', in English and Spanish", async () => {
    open();
    await title();
    expect(screen.getByText("Delivery size")).toBeTruthy();
    expect(screen.getByText("Small (fits in a car)")).toBeTruthy();
    expect(screen.queryByText(/Small: fits/)).toBeNull();
    expect(en["decl.size.large"]).toBe("Large (needs a truck)");
    expect(en["decl.size.xl"]).toBe("Extra large (truck and two people)");
    expect(esDeclutter["decl.item.size"]).toBe("Tamaño para entrega");
    expect(esDeclutter["decl.size.small"]).toBe("Pequeño (cabe en un carro)");
  });

  it("DEC-061: opening an item Browse already holds paints at once, with no skeleton while the fresh read runs", async () => {
    st.itemHangs = true;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["declutter", "live"], [{ ...ITEM, id: "other" }, { ...ITEM }]);
    qc.setQueryData(["declutter", "photos", `other,${ID}`], [{ ...PHOTO, id: "p0", item_id: "other" }, PHOTO]);
    expect(seedItemFromBrowse(qc, ID)?.title).toBe("oak rocking chair");
    expect(seedPhotosFromBrowse(qc, ID)).toEqual([PHOTO]);
    // A row missing the item columns, or an item Browse never asked photos for, seeds nothing.
    const thin = new QueryClient();
    thin.setQueryData(["declutter", "live"], [{ id: ID, title: "x" }]);
    expect(seedItemFromBrowse(thin, ID)).toBeUndefined();
    expect(seedPhotosFromBrowse(thin, ID)).toBeUndefined();
    open(qc);
    expect(await title()).toBeTruthy();
  });

  it("V-214: a seller with no reviews or pickups reads 'New seller'; the guest card uses initials like the member card", async () => {
    st.guestCard = { name: "Courtney B.", avg: null, count: 0, pickups: 0, handle: null, memberSince: null, idChecked: false };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><DeclutterGuestSeller itemId={ID} /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("New seller")).toBeTruthy();
    expect(screen.getByText("CB")).toBeTruthy();
    cleanup();
    st.guestCard = { name: "Courtney B.", avg: 4.9, count: 12, pickups: 18, handle: null, memberSince: null, idChecked: false };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><DeclutterGuestSeller itemId={ID} /></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText("Courtney B.");
    expect(screen.queryByText("New seller")).toBeNull();
    // The member card has the same line, Declutter sellers only, and never on a failed rating read.
    const { DeclutterSellerCard } = await vi.importActual<typeof import("@/components/declutter/DeclutterSellerCard")>(
      "@/components/declutter/DeclutterSellerCard",
    );
    const member = async () => {
      cleanup();
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter><DeclutterSellerCard sellerId="seller" /></MemoryRouter>
        </QueryClientProvider>,
      );
      await screen.findByText("Courtney B.");
      // The name shows once the rating read settles; one more tick lets the pickup read settle too.
      await new Promise((r) => setTimeout(r, 0));
    };
    st.rating = { avg: 0, count: 0 };
    st.pickups = 0;
    await member();
    expect(await screen.findByText("New seller")).toBeTruthy();
    st.ratingFails = true;
    await member();
    expect(screen.queryByText("New seller")).toBeNull();
    st.ratingFails = false;
    st.rating = { avg: 4.9, count: 12 };
    await member();
    await screen.findByText(/12 reviews/);
    expect(screen.queryByText("New seller")).toBeNull();
    expect(esItemPage["ip.newSeller"]).toBe("Vendedor nuevo");
  });

  it("V-213: a guest sees the delivery prices, the pickup hours, the questions read-only, and separate ask and Report logins", async () => {
    st.user = null;
    open();
    await title();
    expect(screen.getByText(/^Want it delivered\? A local driver can bring it to you for \$5\.$/)).toBeTruthy();
    // Pickup hours: the pickup block reads the places and times for a guest too (the guest reads, 20261204054627).
    expect(st.pickupProps).toMatchObject({ guest: true, readTimes: true });
    // The questions and answers, read-only: the guest read, no ask box, no offer line.
    expect(st.questionProps).toMatchObject({ guest: true, canAsk: false, isSeller: false, offers: false, itemId: ID });
    // FTUD-160: Join free first (back to the Questions list), Log in second, and the public line up front.
    const toQuestions = encodeURIComponent(`/declutter/item/${ID}#declutter-questions`);
    const join = screen.getByRole("link", { name: "Join free to ask" });
    expect(join.getAttribute("href")).toBe(`/signup?redirect=${toQuestions}`);
    const ask = screen.getByRole("link", { name: "Log in" });
    expect(ask.getAttribute("href")).toBe(`/login?redirect=${toQuestions}`);
    expect(screen.getByText("Join free to ask the seller. Questions and answers are public.")).toBeTruthy();
    // Report is its own visible link on its own line, not words inside the ask sentence.
    const report = screen.getByRole("link", { name: "Report this listing" });
    expect(report.hasAttribute("data-guest-report-login")).toBe(true);
    // NEW-12 (audit 12-25): it said "Log in to see this item", and came back to the plain item.
    const to = new URL(report.getAttribute("href")!, "https://x.invalid");
    const backToReport = to.searchParams.get("redirect")!;
    expect(new URL(backToReport, "https://x.invalid").searchParams.has(REPORT_BACK_PARAM)).toBe(true);
    expect(backToReport.startsWith(`/declutter/item/${ID}?`)).toBe(true);
    expect(gatedPageNotice(backToReport, to.searchParams.get("reason"))).toBe("Log in to report this listing.");
    expect(report.closest("[data-guest-ask-report]")).toBeNull();
    // No second "Questions" heading: the read-only list's heading sits above the ask part.
    expect(screen.queryByRole("heading", { name: "Questions" })).toBeNull();
    // A member still gets the real Questions box and Report, not the guest lines.
    cleanup();
    st.user = { id: "buyer" };
    st.questionProps = null;
    open();
    await title();
    expect(screen.queryByRole("link", { name: "Join free to ask" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Report this listing" })).toBeNull();
    expect(st.questionProps).toMatchObject({ canAsk: true });
    // open() re-renders and the mock sets questionProps again; the cast undoes TS narrowing it to the null set above.
    expect((st.questionProps as Record<string, unknown> | null)?.guest).toBe(false);
    expect(st.pickupProps).toMatchObject({ guest: false, readTimes: true });
    expect(esGuest["g.askBody"]).toBe("Únase gratis para preguntarle al vendedor. Las preguntas y respuestas son públicas.");
    expect(esGuest["g.askSignUp"]).toBe("Únase gratis para preguntar");
    expect(esGuest["g.reportLogin"]).toBe("Reportar este anuncio");
    expect(esGuest["g.askLogin"]).toBeTruthy();
  });

});
