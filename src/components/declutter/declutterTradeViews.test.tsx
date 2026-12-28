/**
 * The Declutter screens added by slice 3 (docs/specs/declutter-auctions.md rows 13, 16-22,
 * 36, 38, 53, 56-59; B25-B38): what each STATE renders, in plain words. The
 * API module is stubbed; the backend proof is
 * src/test/pglite/declutterSlice3.pglite.mjs and scripts/declutter/race-accept.mjs.
 *
 * Owner 2026-10-19: Buy now and Make an offer always show; with no saved card an offer asks for a
 * card (AddCardStep) and comes back to itself (src/lib/declutter/afterCard.ts). Owner 11-07 (ONE Stripe page):
 * Buy now never asks for a card first; it holds the item and opens checkout, whose one pay page saves the card.
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |     run(action);\n  }; |     if (card.data) run(action);\n    else setNeedCard(action);\n  };
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |               rememberAfterCard(itemId, action, undefined, offerAmount);\n | \n
 * DA-11 (Declutter audit 2026-10-30): the amount first, the card at Send, and the typed amount survives the trip.
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |       setOpen(true);\n      return;\n    }\n    // Owner 11-07 | setNeedCard("offer");\n      return;\n    }\n    // Owner 11-07
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |     else setNeedCard("offer"); |     else send.mutate();
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx | offerAmount={action === "offer" ? amount.trim() : undefined} | offerAmount={undefined}
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx | useState(() => offerAmountFromState(location.state) ?? ""); | useState("");
 * @mutate src/components/declutter/handoverCopy.ts |   porch: "Porch pickup", |   porch: "Porch or safe place",
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx | useState(() => !!offerAmountFromState(location.state)); | useState(false);
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx | \|\| card.isLoading \|\| checkingCard} | }
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx | variant={needCard === "offer" ? "outline" : undefined} | variant={undefined}
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |     if (item.status === "live" && !underAge) { |     if (false) {
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx | useState<AfterCardAction \| null>(() => afterCardFromState(location.state)); | useState<AfterCardAction \| null>(() => null);
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |     refetchInterval: resume ? CARD_POLL_MS : false, |     refetchInterval: false,
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |       setNeedCard(resume === "offer" ? resume : null);\n      showPanel();\n    }, resume === "offer" ? CARD_WAIT_MS : CARD_SLOW_MS); |       showPanel();\n    }, resume === "offer" ? CARD_WAIT_MS : CARD_SLOW_MS);
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |   useEffect(() => { if (resume) showPanel(); }, [resume]); |   useEffect(() => {}, [resume]);
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |       setNeedCard(resume === "offer" ? resume : null);\n      showPanel(); |       setNeedCard(resume === "offer" ? resume : null);
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |         setCardSaved(true); |         setCardSaved(false);
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |       navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null }); |       void navigate;
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx | {offersOff && !myOffer && <p | <p className="text-ds-11">You're only charged when you buy.</p>{offersOff && !myOffer && <p
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |   if (underAge) { |   if (false) {
 * DB-5 (owner 2026-10-30): Buy now goes straight to that seller's checkout: no reserve sheet, never window.confirm.
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |     if (!buy.isPending) buy.mutate(); |     if (window.confirm("Buy?")) buy.mutate();
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |       navigate(checkoutLinkFor(item.seller_id)); |       void checkoutLinkFor;
 * @mutate src/lib/declutter/buyNowHold.ts |   return sellerId ? `/declutter?tab=buying&checkout=${encodeURIComponent(sellerId)}` : "/declutter?tab=buying"; |   return "/declutter?tab=buying";
 * @mutate src/components/declutter/DeclutterOffersSection.tsx | && o.floor_price_cents < o.current_price_cents && o.amount_cents < o.floor_price_cents; | && o.floor_price_cents < o.current_price_cents;
 * @mutate src/components/declutter/DeclutterOffersSection.tsx | disabled={act.isPending} onClick={() => setDeclining(true)} data-offer-say-no=""> | disabled={act.isPending} onClick={() => act.mutate({ action: "decline" })} data-offer-say-no="">
 * @mutate src/components/declutter/DeclutterOffersSection.tsx |   const wantedReply = o.from_wanted === true && o.my_side === "buyer"; |   const wantedReply = false;
 * @mutate src/components/declutter/DeclutterOffersSection.tsx | o.my_side === "buyer" && o.awaiting === "seller" && ( | o.my_side === "buyer" && (
 * @mutate src/components/declutter/DeclutterOffersSection.tsx | : wantedReply ? t("dof.theirPrice") : saverOffer ? t("dt5.so.cardTag") : t("dof.theirCounter")) | : saverOffer ? t("dt5.so.cardTag") : t("dof.theirCounter"))
 * @mutate src/components/declutter/DeclutterOffersSection.tsx | : wantedReply\n            ? t("dof.noReply" | : false\n            ? t("dof.noReply"
 * @mutate src/components/declutter/DeclutterTabHeads.tsx |   if (n === 0) return null; |   if (n === 0) return <p>You have 0 of 3 strikes.</p>;
 * Slice 3b (B39, B44, B45): the working Save a card / Pay buttons and the switch-off view.
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |               const url = await startCardSave(); |               const url = "https://example.invalid";
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |             const res = await startCheckoutPayment(sellerId, chosen, sellerDelivering ? slot : timedPickup ? pickupStart : null, sellerDelivering ? handoff : null,\n              sellerDelivering ? sdRate : delivering ? liveQuote?.delivery_cents ?? null : null, shipping ? shipQuote?.quote_id ?? null : null,\n              gift?.id ?? null, asksForEmbeddedCheckout(embeddedOn)); |             const res = await startCheckoutPayment(sellerId, "pickup_home");
 * Row 101 (porch is the default; a seller can turn it off per item).
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |   const chosen = picked && offered.includes(picked) ? picked : offered[0]; |   const chosen = picked ?? offered[0];
 * Slice 5 (Helpr delivery, rows 29-30): offered while Declutter is open, priced by the server.
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |   const ticked: Handover[] = deliveryOpen && wayAllowed(ways, "delivery", true) ? [...order, "delivery"] : order; |   const ticked: Handover[] = wayAllowed(ways, "delivery", true) ? [...order, "delivery"] : order;
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |         disabled={held \|\| opening \|\| !!tradeFirst \|\| !!discountWait \|\| offered.length === 0 \|\| (delivering && !liveQuote) \|\| (shipping && !shipQuote) \|\| (sellerDelivering && !sdReady) \|\| !meetupReady \|\| !placeReady \|\| !pickupTimeReady \|\| !!split?.cardPartTooSmall \|\| payOver} |         disabled={held \|\| opening \|\| !!tradeFirst \|\| !!discountWait \|\| offered.length === 0 \|\| (shipping && !shipQuote) \|\| (sellerDelivering && !sdReady) \|\| !meetupReady \|\| !placeReady \|\| !pickupTimeReady \|\| !!split?.cardPartTooSmall \|\| payOver}
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |     : delivering && liveQuote ? totalCents + liveQuote.delivery_cents : sdAmounts ? sdAmounts.totalCents : totalCents); |     : sdAmounts ? sdAmounts.totalCents : totalCents);
 * @mutate src/components/declutter/DeclutterTradeViews.tsx | porchOk={lines.every((l) => l.porch_ok !== false)} onBack= | porchOk={true} onBack=
 * @mutate src/components/declutter/DeclutterTradeViews.tsx |       <CartView hideEmpty />\n      <FinishBuyerOrders />\n      <SalesWaiting /> |       <FinishBuyerOrders />\n      <SalesWaiting />
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor, within, waitForElementToBeRemoved } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";

const state = {
  /** A3-53: each item's delivery_size (fetchCheckoutSize's read); none unless a test sets them. */
  sizes: {} as Record<string, string>,
  /** B110: the seller's pickup times for the checkout chips (none unless a test sets them). */
  pickupWindows: [] as { weekday: number; starts: string; ends: string }[],
  /** B112: declutter_checkout_porch_days for this checkout (null: not on the server). */
  porchDays: null as number[] | null,
  /** The seller's pickup places in the cart (none unless a test sets them). */
  sellerPlaces: [] as unknown[],
  underAge: false,
  handovers: null as string[] | null,
  card: null as unknown,
  /** NIGHT-BUYING0-5: the card read fails. */
  cardReadFails: false,
  /** NIGHT-BUYING0-6: declutter_buy_now refuses with this message (e.g. card_required). */
  buyRefusal: null as string | null,
  /** NIGHT-BUYING0-6 (owner 11-07: offers only): declutter_make_offer refuses with this message (e.g. card_required). */
  offerRefusal: null as string | null,
  bought: 0,
  /** When set, the next openExternalUrl comes straight back (the in-app browser sheet closing) with this card saved. */
  returnWithCard: null as unknown,
  strikes: 0,
  /** BUY-9: the buyer's newest drop-off (declutter_delivery_dropoffs, theirs only); null = none. */
  lastDropoff: null as string | null,
  lastDropoffReads: 0,
  /** BUY-9: the signed-in buyer (null = none, as every other case here reads it). */
  me: null as string | null,
  offers: [] as unknown[],
  cart: [] as unknown[],
  /** DEC-122 (Q1-05 review 3): how many times the cart was read (declutter_my_cart). */
  cartReads: 0,
  /** A2-8: cart lines the buyer removed (declutter_remove_cart_item). */
  removed: [] as string[],
  sent: [] as unknown[],
  paid: [] as unknown[],
  opened: [] as string[],
  deliveryOn: false,
  quotes: [] as unknown[],
  /** Q1930: the Helpr delivery price the server quotes, and the one it freezes on the order at Pay (null: the same). */
  quoteCents: 4000,
  serverDeliveryCents: null as number | null,
  /** Q1930: the delivery price each Pay carried (expected_delivery_cents). */
  payRates: [] as (number | null | undefined)[],
  /** Owner 2026-11-20: the setup fee a member still owes for Jobs, which a Declutter checkout never adds. */
  setupFeeCents: 0,
  /** declutter_seller_delivery (20261027153244), read on its own. */
  sellerDeliveryOn: false,
  sdOffer: null as unknown,
  /** Q2425: the safe meetup spots near this cart (declutter_meetup_spots_near) and the chosen spot ids. */
  spots: [] as { id: string; name: string; address: string; parish: string; kind: "police" | "store" | "other"; note: string | null; miles: number | null; chosen: boolean }[],
  chosenSpots: [] as string[],
  /** Q2427: the server's bundle preview (cents off this cart) and a seller's rule. */
  bundleOff: 0,
  bundleRule: null as number | null,
  previewCalls: 0,
  /** Q2462: who "Message the seller" opened a handover chat with (declutter_open_handover_talk). */
  talksOpened: [] as string[],
  /** D4-9: the answers respondOffer was called with. */
  responded: [] as string[],
  /** Shipping S3 (B131): declutter_shipping for this account, every item has a parcel, ship-rates' answer. */
  shipOn: false,
  canShip: true,
  shipQuotes: [] as unknown[],
  shipAsked: [] as unknown[],
  canShipReads: 0,
  /** Q2106 S5: the buyer's spendable gift cards (useSpendableGiftCards), the gift each Pay carried, and the answer. */
  gifts: [] as { id: string; amountCents: number; expiresAt: string | null; claimed: boolean }[],
  giftSent: [] as (string | null | undefined)[],
  /** DEC-123: gifts set aside on an open order (useSpendableGiftCards().setAside), and a refusal for a card-only Pay. */
  setAside: [] as { id: string; amountCents: number; expiresAt: string | null; claimed: boolean; orderId: string }[],
  cardOnlyRefusal: null as string | null,
  giftRefusal: null as string | null,
  giftCoversCents: 0,
  /** Phase W: embedded_checkout for this account, what each Pay asked for, and whether the server answers embedded. */
  embeddedOn: false,
  embeddedAsked: [] as (boolean | undefined)[],
  embeddedAnswer: false,
  noPage: false,
  sheetsClosed: 0,
};

// Q2471: the offer box asks declutter-ai-reply for a suggested amount; no suggestion here (the box works without it).
// H3 (audit 11-08): the buy funnel is fire-and-forget telemetry; this spec never reaches Supabase for it.
vi.mock("@/lib/declutter/funnel", () => ({ trackFunnel: () => {} }));
// Flow audit 11-23: the buyer steps now send analytics events too; keep them off the network.
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), track: () => {} }));
vi.mock("@/lib/declutter/aiReply", async (orig) => ({ ...(await orig<object>()), requestSuggestedOffer: async () => null }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: state.underAge }) }));
// FTU-1156: the switch-off view's buyer cards read the Buying tracker, which asks useFeatureStatus (refund requests off here).
vi.mock("@/hooks/useFeature", () => ({ useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false, failed: false, tryAgain: () => {} }), useFeature: (key: string) => (key === "declutter_seller_delivery" ? state.sellerDeliveryOn
  : key === "declutter_shipping" ? state.shipOn : key === "embedded_checkout" ? state.embeddedOn : state.deliveryOn) }));
// Phase W: the lazily loaded sheet that mounts Stripe's Embedded Checkout (Stripe.js never loads in jsdom).
vi.mock("@/components/payments/EmbeddedCheckoutSheet", () => ({
  default: ({ clientSecret, publishableKey, onClose }: { clientSecret: string; publishableKey: string; onClose: () => void }) => (
    <div data-testid="embedded-sheet" data-secret={clientSecret} data-key={publishableKey}>
      <button type="button" onClick={() => { state.sheetsClosed += 1; onClose(); }}>Close payment</button>
    </div>
  ),
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => state.setupFeeCents, useFirstPayoutFeeKnown: () => true }));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/sellerDelivery")>()),
  fetchSellerDeliveryOffer: async () => state.sdOffer,
  quoteSellerDelivery: async () => state.sdOffer,
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: state.me ? { id: state.me } : null, profile: null, isLoading: false }) }));
vi.mock("@/lib/declutter/lastDropoff", () => ({ fetchMyLastDropoff: async () => { state.lastDropoffReads += 1; return state.lastDropoff; } }));
vi.mock("@/lib/declutter/delivery", async (orig) => ({
  // The price-by-size list (owner 11-01) reads the real constants.
  ...(await orig<typeof import("@/lib/declutter/delivery")>()),
  fetchDeliveryQuote: async (sellerId: string, address: string) => {
    state.quotes.push({ sellerId, address });
    return { road_miles: 5, size: "large", delivery_cents: state.quoteCents, base_cents: state.quoteCents, per_mile_cents: 0, size_cents: 0, dropoff_area: "Baker, LA" };
  },
}));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
// The Deliver to box is the shared address search; with Apple search off it takes a typed address (no token fetch).
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "error" }));
// B110: the checkout's pickup-time chips read the seller's times (state.pickupWindows; none unless a case sets them).
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchItemPickupWindows: async () => state.pickupWindows,
}));
vi.mock("@/lib/declutter/bundle", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bundle")>()),
  fetchBundleRule: async () => state.bundleRule,
  fetchBundlePreview: async () => { state.previewCalls++; return state.bundleOff; },
}));
vi.mock("@/lib/declutter/meetup", () => ({
  fetchMeetupSpotsNear: async () => state.spots.map((sp) => ({ ...sp, chosen: state.chosenSpots.includes(sp.id) })),
  chooseMeetupSpot: async (_seller: string, spotId: string) => { state.chosenSpots = [spotId]; },
}));
/** BUY-15: the photos the cart's thumbnails read (declutter_item_photos), set per case. */
const cartPhotos: { id: string; item_id: string; storage_path: string; position: number }[] = [];
vi.mock("@/lib/declutter/api", () => ({
  // Audit 1030 DB-4: the ways the seller ticked (null = an older item: "with pickup").
  fetchItemHandovers: async () => state.handovers,
  fetchMyCard: async () => {
    if (state.cardReadFails) throw new Error("read failed");
    return state.card;
  },
  fetchMyActiveStrikes: async () => state.strikes,
  fetchMyActiveStrikeReasons: async () => [],
  fetchMyOffers: async () => state.offers,
  fetchMyCart: async () => { state.cartReads++; return state.cart; },
  // BUY-15: the cart's small photos (first photo per item).
  fetchPhotos: async (ids: string[]) => cartPhotos.filter((p) => ids.includes(p.item_id)),
  photoPublicUrl: (path: string) => `https://photos.test/${path}`, photoCardUrl: (path: string) => `https://photos.test/${path}`, CARD_PHOTO_PX: 480,
  makeOffer: async (itemId: string, cents: number) => {
    state.sent.push({ itemId, cents });
    if (state.offerRefusal) throw new Error(state.offerRefusal);
    return "o1";
  },
  respondOffer: async (_id: string, action: string) => { state.responded.push(action); return "declined"; },
  buyNow: async () => {
    state.bought++;
    if (state.buyRefusal) throw new Error(state.buyRefusal);
    return "l1";
  },
  sellerCancelSale: async () => 1,
  removeCartItem: async (lineId: string) => { state.removed.push(lineId); return "removed"; },
  startCardSave: async () => "https://checkout.stripe.test/setup",
  fetchItemsCanShip: async () => { state.canShipReads += 1; return state.canShip; },
  fetchShipRates: async (sellerId: string, shipTo: unknown) => { state.shipAsked.push({ sellerId, shipTo }); return state.shipQuotes; },
  startCheckoutPayment: async (sellerId: string, handover: string, slot?: string | null, handoff?: string | null, _rate?: number | null, quoteId?: string | null, giftCardId?: string | null, embedded?: boolean) => {
    state.giftSent.push(giftCardId);
    state.embeddedAsked.push(embedded);
    // Q2106 S5: the redeem's refusal sentence (declutter-checkout passes it as the error), or a gift that covers it all.
    if (giftCardId && state.giftRefusal) throw new Error(state.giftRefusal);
    if (!giftCardId && state.cardOnlyRefusal) throw new Error(state.cardOnlyRefusal);
    if (giftCardId && state.giftCoversCents > 0) return { page: null, paid: true, giftCents: state.giftCoversCents };
    if (handover === "delivery") {
      state.payRates.push(_rate);
      // declutter-checkout's delivery_rate_changed: the order froze a different price than the screen showed.
      if (state.serverDeliveryCents !== null && _rate !== state.serverDeliveryCents) throw new Error("delivery_rate_changed");
    }
    state.paid.push(handover === "ship" ? { sellerId, handover, quoteId } : handover === "seller_delivery" ? { sellerId, handover, slot, handoff } : slot ? { sellerId, handover, slot } : { sellerId, handover });
    if (state.noPage) return { page: null, paid: false, giftCents: 0 };
    if (state.embeddedAnswer) return { page: { kind: "embedded" as const, clientSecret: "cs_test_e_secret_1", publishableKey: "pk_test_1" }, paid: false, giftCents: 0 };
    return { page: { kind: "hosted" as const, url: "https://checkout.stripe.test/pay" }, paid: false, giftCents: 0 };
  },
}));
// Slice 4's paid-order cards have their own test (declutterHandoverViews.test.tsx).
vi.mock("./DeclutterHandoverViews", () => ({ PaidOrdersSection: () => null }));
// The cart reads the seller's porch places (D-NEW14); these sellers have none. Places are proved in porchPlacesUi.test.tsx.
vi.mock("@/lib/declutter/checkoutSize", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/checkoutSize")>();
  return { ...real, fetchCheckoutSize: async (ids: string[]) => real.largestDeliverySize(ids.map((id) => state.sizes[id])) };
});
vi.mock("@/lib/declutter/porchDays", async (orig) => ({ ...(await orig<object>()), fetchCheckoutPorchDays: async () => state.porchDays }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchSellerPorchPlaces: async () => state.sellerPlaces }));
vi.mock("@/lib/declutter/handoverTalk", () => ({
  openHandoverTalk: async (other: string) => { state.talksOpened.push(other); return "t1"; },
  fetchMyOpenHandoverTalks: async () => [],
}));
vi.mock("@/lib/openExternalUrl", () => ({
  openExternalUrl: async (url: string, onReturn?: () => void) => {
    state.opened.push(url);
    if (state.returnWithCard && onReturn) {
      state.card = state.returnWithCard;
      onReturn();
    }
  },
}));
vi.mock("@/hooks/useSpendableGiftCards", () => ({
  useSpendableGiftCards: () => ({ userId: "b1", ids: state.gifts.map((g) => g.id), cards: state.gifts, settled: true, setAside: state.setAside }),
}));
vi.mock("@/components/AppPage", () => ({ default: ({ title, children }: { title: string; children: React.ReactNode }) => <main><h1>{title}</h1>{children}</main> }));

import { CartView, FinishSalesView, OffersSection, StrikeCount, dollarsInputToCents } from "./DeclutterTradeViews";
import { OfferPanel } from "./DeclutterOfferPanel";
import { afterCardReturnState } from "@/lib/declutter/afterCard";
import { buyNowTotalCents, offerCentsFromBuyerTotal } from "@/lib/declutter/money";

/** The router's history state, shown so a test can see OfferPanel clear it. */
function RouterState() {
  const loc = useLocation();
  return (
    <>
      <output data-testid="router-state">{JSON.stringify(loc.state ?? null)}</output>
      <output data-testid="router-path">{loc.pathname + loc.search}</output>
    </>
  );
}

function show(el: React.ReactNode, entry: string | { pathname: string; state: unknown } = "/declutter/item/i1") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        {el}
        <RouterState />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const ITEM = {
  id: "i1", seller_id: "s1", status: "live" as const, title: "Oak rocking chair", description: "", category: "furniture",
  condition_stars: 4, delivery_size: "large" as const, price_cents: 4000, current_price_cents: 4000,
  area_label: "Mid-City", area_lat: 30.45, area_lng: -91.15, created_at: "2026-10-14", live_at: "2026-10-14", porch_ok: true,
};
const OFFER = {
  offer_id: "o1", item_id: "i1", item_title: "Oak rocking chair", my_side: "seller", amount_cents: 2500, awaiting: "seller",
  status: "open", respond_by: new Date(Date.now() + 47 * 3_600_000).toISOString(), counter_count: 0, current_price_cents: 4000,
  floor_price_cents: 3000, updated_at: "2026-10-14",
};

describe("Declutter slice 3 screens", () => {
  beforeEach(() => {
    state.sizes = {};
    state.embeddedOn = false;
    state.embeddedAsked = [];
    state.embeddedAnswer = false;
    state.noPage = false;
    state.sheetsClosed = 0;
    state.pickupWindows = [];
    state.porchDays = null;
    state.sellerPlaces = [];
    state.underAge = false;
    state.responded = [];
    state.setupFeeCents = 0;
    state.shipOn = false;
    state.canShip = true;
    state.shipQuotes = [];
    state.shipAsked = [];
    state.canShipReads = 0;
    state.card = null;
    state.cardReadFails = false;
    state.buyRefusal = null;
    state.offerRefusal = null;
    state.bought = 0;
    state.returnWithCard = null;
    sessionStorage.clear();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    state.strikes = 0;
    state.lastDropoff = null;
    state.lastDropoffReads = 0;
    state.me = null;
    state.offers = [];
    state.cart = [];
    state.cartReads = 0;
    state.sent = [];
    state.paid = [];
    state.opened = [];
    state.deliveryOn = false;
    state.quotes = [];
    state.quoteCents = 4000;
    state.serverDeliveryCents = null;
    state.payRates = [];
    state.sellerDeliveryOn = false;
    state.sdOffer = null;
    state.spots = [];
    state.chosenSpots = [];
    state.bundleOff = 0;
    state.bundleRule = null;
    state.previewCalls = 0;
  });

  // Q2564 (Auditor 1, audit 1102a): at 375 the card step and the offer box opened below the delivery table, behind
  // the dock. They open right under the buttons, before the panel's footer, and are brought into view.
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx |       </div>\n      {footer}\n      {myOffer && <div data-your-offer=""> |       </div>\n      {myOffer && <div data-your-offer="">
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx |     if (stepOpen) stepArea.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" }); |     void stepOpen;
  it("the offer box and its card step open right under the buttons, above the footer, and scroll into view (Q2564)", async () => {
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); };
    try {
      show(<OfferPanel item={ITEM} userId="u1" footer={<div data-testid="panel-footer">Helpr delivery table</div>} />);
      const offer = await screen.findByRole("button", { name: "Make offer" });
      await waitFor(() => expect(offer).toBeEnabled());
      fireEvent.click(offer);
      const box = await screen.findByLabelText("Your offer");
      const foot = screen.getByTestId("panel-footer");
      expect(box.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const area = box.closest("[data-offer-step-area]");
      expect(area).not.toBeNull();
      await waitFor(() => expect(scrolled).toContain(area));
      fireEvent.change(box, { target: { value: "32.20" } });
      await waitFor(() => expect(screen.getByRole("button", { name: "Send offer" })).toBeEnabled());
      fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
      const step = await screen.findByText("To send your offer, add a card first.");
      expect(step.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(step.closest("[data-offer-step-area]")).toBe(area);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("owner 11-07, no saved card: Buy now and Make an offer still show; Buy goes straight to checkout, no card page first", async () => {
    show(<OfferPanel item={ITEM} userId="u1" />);
    const buy = await screen.findByRole("button", { name: "Buy now" });
    expect(screen.getByRole("button", { name: "Make offer" })).toBeInTheDocument();
    // LEAD-ITEM-PAGE-LAYOUT (owner 2026-10-31): neither line under the buttons, and no box in their place.
    // @mutate src/components/declutter/DeclutterOfferPanel.tsx | {myOffer && <div data-your-offer=""><YourOfferBox offer={myOffer} onChange={() => setOpen(true)} /></div>} | {myOffer && <div data-your-offer=""><YourOfferBox offer={myOffer} onChange={() => setOpen(true)} /></div>}<p className="text-ds-11 text-muted-foreground">You see one total before you pay. The seller keeps the whole price.</p>
    expect(screen.queryByText("You're only charged when you buy.")).toBeNull();
    expect(screen.queryByText("You see one total before you pay. The seller keeps the whole price.")).toBeNull();
    expect(screen.queryByText("Save a card to buy or make offers.")).toBeNull();
    // The Buy button never waits on the card read (owner 11-07: the card is not needed to buy).
    // @mutate src/components/declutter/DeclutterOfferPanel.tsx |           disabled={buy.isPending}\n          onClick={() => tap("buy")} |           disabled={buy.isPending \|\| !card.data}\n          onClick={() => tap("buy")}
    expect(buy).toBeEnabled();
    fireEvent.click(buy);
    // One tap holds the item and opens that seller's checkout, whose ONE pay page saves the card (the 10-28 card page
    // first is gone: the owner's dad saved a card there and thought he had bought).
    await waitFor(() => expect(state.bought).toBe(1));
    await waitFor(() => expect(screen.getByTestId("router-path")).toHaveTextContent("/declutter?tab=buying&checkout=s1"));
    expect(screen.queryByText(/add a card/i)).toBeNull();
    expect(state.opened).toEqual([]);
    expect(sessionStorage.getItem("declutter.afterCard")).toBeNull();
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it("DA-11, no saved card: Make an offer opens the amount box first; the card is asked for at Send and the amount stays", async () => {
    show(<OfferPanel item={ITEM} userId="u1" />);
    const offer = await screen.findByRole("button", { name: "Make offer" });
    await waitFor(() => expect(offer).toBeEnabled());
    fireEvent.click(offer);
    const input = await screen.findByLabelText("Your offer");
    expect(screen.queryByText(/add a card first\./)).toBeNull();
    fireEvent.change(input, { target: { value: "32.20" } });
    // What they would pay shows before any card is asked for.
    expect(document.querySelector("[data-offer-bill]")?.textContent).toMatch(/You pay if the seller says yes\$32\.20/);
    await waitFor(() => expect(screen.getByRole("button", { name: "Send offer" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    expect(await screen.findByText(/Then you send your offer\./)).toBeInTheDocument();
    // Q2573 (audit 1102a): the step names what it is for, never "to finish" on the first tap.
    // @mutate src/lib/i18n/enOffer.ts | "offer.cardStepTitle": "To send your offer, add a card first.", | "offer.cardStepTitle": "Add a card to finish.",
    expect(screen.getByText("To send your offer, add a card first.")).toBeInTheDocument();
    // Owner 11-07: an offer is charged only if the seller says yes; the step says so.
    // @mutate src/lib/i18n/enOffer.ts | you're only charged if the seller says yes and you check out. | you're only charged when you check out.
    expect(screen.getByText("We save your card now; you're only charged if the seller says yes and you check out. Then you send your offer.")).toBeInTheDocument();
    expect(screen.getAllByText(/only charged/)).toHaveLength(1);
    // Nothing went to the server, the amount is still there, and "Add a card" is the one primary.
    expect(state.sent).toEqual([]);
    expect(screen.getByLabelText("Your offer")).toHaveValue("32.20");
    expect(document.querySelectorAll("[aria-label='Buy or make an offer'] button.btn-grad-primary:not([role=radio])").length).toBe(1);
    // Not now only closes the card step.
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText(/add a card first\./)).toBeNull();
    expect(screen.getByLabelText("Your offer")).toHaveValue("32.20");
    // The trip to Stripe's page remembers the amount for the way back.
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add a card" }));
    await waitFor(() => expect(state.opened).toHaveLength(1));
    expect(JSON.parse(sessionStorage.getItem("declutter.afterCard") ?? "{}")).toMatchObject({ itemId: "i1", action: "offer", offerAmount: "32.20" });
    expect(state.sent).toEqual([]);
  });

  it("DA-11, in the app (the sheet closes with the card saved): the amount is still there and Send sends it", async () => {
    state.returnWithCard = { brand: "visa", last4: "4242" };
    show(<OfferPanel item={ITEM} userId="u1" />);
    const offer = await screen.findByRole("button", { name: "Make offer" });
    await waitFor(() => expect(offer).toBeEnabled());
    fireEvent.click(offer);
    fireEvent.change(await screen.findByLabelText("Your offer"), { target: { value: "32.20" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Send offer" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add a card" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Send offer" })).toBeEnabled();
      expect(screen.queryByText(/add a card first\./)).toBeNull();
      expect(screen.queryByText("Checking for your card…")).toBeNull();
    });
    // Never sent on its own: the member's own press sends it.
    expect(state.sent).toEqual([]);
    expect(screen.getByLabelText("Your offer")).toHaveValue("32.20");
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await waitFor(() => expect(state.sent).toEqual([{ itemId: "i1", cents: 3000 }]));
  });

  it("DA-11, back on the web with the typed amount: Send waits for the card read, then the box is ready", async () => {
    show(<OfferPanel item={ITEM} userId="u1" />, { pathname: "/declutter/item/i1", state: { afterCard: "offer", offerAmount: "32.20" } });
    expect(await screen.findByText("Checking for your card…")).toBeInTheDocument();
    expect(screen.getByLabelText("Your offer")).toHaveValue("32.20");
    expect(screen.getByRole("button", { name: "Send offer" })).toBeDisabled();
    state.card = { brand: "visa", last4: "4242" };
    await waitFor(() => expect(screen.getByRole("button", { name: "Send offer" })).toBeEnabled(), { timeout: 4_000 });
    expect(state.sent).toEqual([]);
    await waitFor(() => expect(screen.getByTestId("router-state")).toHaveTextContent("null"));
  });

  it("owner 11-07 in the app, no saved card: Buy goes straight to that seller's checkout, no card sheet (DB-5)", async () => {
    show(<OfferPanel item={ITEM} userId="u1" />);
    const buy = await screen.findByRole("button", { name: "Buy now" });
    await waitFor(() => expect(buy).toBeEnabled());
    fireEvent.click(buy);
    await waitFor(() => expect(state.bought).toBe(1));
    expect(state.opened).toEqual([]);
    // No reserve sheet and no strike warning in between (owner 2026-10-30): the next screen is the checkout.
    await waitFor(() => expect(screen.getByTestId("router-path")).toHaveTextContent("/declutter?tab=buying&checkout=s1"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/Reserve it/)).toBeNull();
    expect(screen.queryByText(/strike/i)).toBeNull();
    expect(window.confirm).not.toHaveBeenCalled();
    expect(screen.queryByText(/add a card first\./)).toBeNull();
  });

  it("DB-5: with a saved card, one tap on Buy now holds the item and opens that seller's checkout", async () => {
    state.card = { brand: "visa", last4: "4242" };
    show(<OfferPanel item={ITEM} userId="u1" />);
    const buy = await screen.findByRole("button", { name: "Buy now" });
    await waitFor(() => expect(buy).toBeEnabled());
    fireEvent.click(buy);
    await waitFor(() => expect(screen.getByTestId("router-path")).toHaveTextContent("/declutter?tab=buying&checkout=s1"));
    expect(state.bought).toBe(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it("back from Stripe's page on the web (router state, set by /declutter?card=saved): the offer box opens and the state is cleared", async () => {
    state.card = { brand: "visa", last4: "4242" };
    show(<OfferPanel item={ITEM} userId="u1" />, { pathname: "/declutter/item/i1", state: { afterCard: "offer" } });
    expect(await screen.findByLabelText("Your offer")).toBeInTheDocument();
    // A reload or Back never replays it.
    await waitFor(() => expect(screen.getByTestId("router-state")).toHaveTextContent("null"));
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it("board 67: the offer box shows what the buyer pays if the seller says yes, from the real fee rule (5% + 70c)", async () => {
    state.card = { brand: "visa", last4: "4242" };
    show(<OfferPanel item={ITEM} userId="u1" />, { pathname: "/declutter/item/i1", state: { afterCard: "offer" } });
    fireEvent.change(await screen.findByLabelText("Your offer"), { target: { value: "32.20" } });
    // Audit 11-30 #6: the box takes the fee-included figure; $32.20 is a $30 item price + round($30 x 5%) + 70c
    // (checkoutAmounts, the rule declutter_start_checkout charges), and the bill says the same $32.20.
    // @mutate src/components/declutter/DeclutterOfferPanel.tsx | <BuyerTotal priceCents={cents} /><span | {formatPrice(cents)}<span
    // @mutate src/components/declutter/DeclutterOfferPanel.tsx | data-offer-incl-fee="">{t("offer.inclFee")}</span> | data-offer-incl-fee=""></span>
    const bill = document.querySelector("[data-offer-bill]")!;
    // No pre-fee "Your offer $30" row over a $32.20 box (one price, fee included).
    expect(bill.textContent).not.toMatch(/\$30(?!\.)|\$30\.00/);
    // Owner 11-07 (Vinted review, Declutter only): the buyer's total says it includes the fee; no rate or fee figure.
    expect(bill.textContent).not.toMatch(/%|¢|\$2\.20/i);
    expect(bill.textContent).toMatch(/You pay if the seller says yes\$32\.20incl\. fee/);
    // Under half the price: no bill, the rule instead.
    fireEvent.change(screen.getByLabelText("Your offer"), { target: { value: "5" } });
    expect(document.querySelector("[data-offer-bill]")).toBeNull();
  });

  it("a link with ?after_card=buy does nothing by itself: only the router state resumes", async () => {
    state.card = { brand: "visa", last4: "4242" };
    show(<OfferPanel item={ITEM} userId="u1" />, "/declutter/item/i1?after_card=buy");
    await waitFor(() => expect(screen.getByRole("button", { name: "Buy now" })).toBeEnabled());
    expect(window.confirm).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Your offer")).toBeNull();
  });

  it("back before Stripe's webhook filed the card: it keeps looking, then Buy goes on to that seller's checkout (DB-5)", async () => {
    show(<OfferPanel item={ITEM} userId="u1" />, { pathname: "/declutter/item/i1", state: { afterCard: "buy" } });
    expect(await screen.findByText("Checking for your card…")).toBeInTheDocument();
    expect(screen.queryByText(/add a card first\./)).toBeNull();
    expect(state.bought).toBe(0);
    state.card = { brand: "visa", last4: "4242" };
    // The Buy now the member started carries on: the hold, then the checkout (Pay is still its own press there).
    await waitFor(() => expect(state.bought).toBe(1), { timeout: 4_000 });
    await waitFor(() => expect(screen.getByTestId("router-path")).toHaveTextContent("/declutter?tab=buying&checkout=s1"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.confirm).not.toHaveBeenCalled();
    expect(screen.queryByText("Checking for your card…")).toBeNull();
  });

  it("back with no card after the wait (closed Stripe's page): the card step shows again for the same action", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      show(<OfferPanel item={ITEM} userId="u1" />, { pathname: "/declutter/item/i1", state: { afterCard: "offer" } });
      expect(await screen.findByText("Checking for your card…")).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(60_001);
      });
      expect(await screen.findByText(/Then you send your offer\./)).toBeInTheDocument();
      expect(screen.queryByText("Checking for your card…")).toBeNull();
      expect(window.confirm).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  // NIGHT-BUYING0-2 (audit 1030 night) is gone with the card step for Buy (owner 11-07): an old "buy" card trip whose
  // card never arrives opens no card step, and the next tap on Buy now goes on to the server.
  it("owner 11-07: an old Buy card trip with no card after the wait opens no card step; Buy now still goes on", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      show(<OfferPanel item={ITEM} userId="u1" />, { pathname: "/declutter/item/i1", state: { afterCard: "buy" } });
      expect(await screen.findByText("Checking for your card…")).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(10_001);
      });
      expect(screen.queryByText("Checking for your card…")).toBeNull();
      expect(screen.queryByRole("button", { name: "Add a card" })).toBeNull();
      fireEvent.click(screen.getAllByRole("button", { name: "Buy now" })[0]);
      await waitFor(() => expect(state.bought).toBe(1));
    } finally {
      vi.useRealTimers();
    }
  });

  // NIGHT-BUYING0-5: with the card read failing, Buy now still goes to the server (owner 11-07: it needs no card).
  it("0-5: a failed card read never blocks Buy now; no card step opens for a buy", async () => {
    state.cardReadFails = true;
    show(<OfferPanel item={ITEM} userId="u1" />);
    expect(await screen.findByText("We couldn't check your saved card.")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Buy now" })[0]);
    await waitFor(() => expect(state.bought).toBe(1));
    expect(screen.queryByRole("button", { name: "Add a card" })).toBeNull();
  });

  // NIGHT-BUYING0-6: the server's card_required on an OFFER (the read failed, so Send went to the server) opens the card step.
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx |     onError: (err) => { rereadIfItemChanged(err); if (!askCardIfRefused(err)) toast.error(declutterErrorMessage(err)); }, |     onError: (err) => toast.error(declutterErrorMessage(err)),
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx |   const showCardStep = !!needCard && !resume && (!card.isError \|\| serverNoCard); |   const showCardStep = !!needCard && !resume && !card.isError;
  it("0-6: an offer the server refuses for want of a card opens the card step, even with the card read failing", async () => {
    state.cardReadFails = true;
    state.offerRefusal = "card_required";
    show(<OfferPanel item={ITEM} userId="u1" />);
    expect(await screen.findByText("We couldn't check your saved card.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Make offer" }));
    fireEvent.change(await screen.findByLabelText("Your offer"), { target: { value: "32.20" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Send offer" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await waitFor(() => expect(state.sent).toEqual([{ itemId: "i1", cents: 3000 }]));
    expect(await screen.findByRole("button", { name: "Add a card" })).toBeInTheDocument();
    expect(screen.getByText("To send your offer, add a card first.")).toBeInTheDocument();
  });

  // NIGHT-BUYING0-7: cancelling on the card page came back with no words and the buy dropped.
  // @mutate src/lib/declutter/afterCard.ts |   return { cardCancelled: next.action, ...amount }; |   return next.offerAmount ? amount : null;
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx |       note={cardCancelled === action ? t(CARD_NOT_SAVED) : undefined} |       note={undefined}
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx |     if (!cardCancelled \|\| cardCancelled === "buy") return; |     if (!cardCancelled) return;
  it("0-7: back from the card page with none saved, the offer's card step opens again and says so; a buy opens nothing", async () => {
    show(<OfferPanel item={ITEM} userId="u1" />, { pathname: "/declutter/item/i1", state: afterCardReturnState(false, { action: "offer", offerAmount: "32.20" }) });
    expect(await screen.findByText("No card was saved, so nothing happened yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a card" })).toBeInTheDocument();
    expect(state.sent).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText("No card was saved, so nothing happened yet.")).toBeNull();
  });
  it("owner 11-07: an old Buy card trip cancelled on the card page opens no card step", async () => {
    show(<OfferPanel item={ITEM} userId="u1" />, { pathname: "/declutter/item/i1", state: afterCardReturnState(false, { action: "buy" }) });
    expect(await screen.findByRole("button", { name: "Buy now" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("router-state")).toHaveTextContent("null"));
    expect(screen.queryByText("No card was saved, so nothing happened yet.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add a card" })).toBeNull();
    // No hidden card step either: Buy now stays the one filled primary (a waiting "buy" step would turn it to outline).
    expect(document.querySelector("[aria-label='Buy or make an offer'] [data-buy-label]")?.closest("button")).toHaveClass("btn-grad-primary");
    expect(state.bought).toBe(0);
  });

  // NIGHT-BUYING0-1 (audit 1030 night, d-375-30-checking.png): back from the card page the panel sat below a phone's
  // screen ("Checking for your card…" at y 990 of 812, the card step at y 962 after the wait). It is brought into view.
  it("back from the card page: the panel is scrolled into view while checking, and again when the card step returns", async () => {
    const seen: Element[] = [];
    const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) { seen.push(this); });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      show(<OfferPanel item={ITEM} userId="u1" />, { pathname: "/declutter/item/i1", state: { afterCard: "offer", offerAmount: "32.20" } });
      expect(await screen.findByText("Checking for your card…")).toBeInTheDocument();
      const panelEl = screen.getByRole("region", { name: "Buy or make an offer" });
      await waitFor(() => expect(seen).toContain(panelEl));
      const before = seen.filter((e) => e === panelEl).length;
      await act(async () => {
        vi.advanceTimersByTime(60_001);
      });
      expect(await screen.findByRole("button", { name: "Add a card" })).toBeInTheDocument();
      expect(seen.filter((e) => e === panelEl).length).toBeGreaterThan(before);
    } finally {
      vi.useRealTimers();
      spy.mockRestore();
    }
  });

  // NIGHT-BUYING0-3 (audit 1030 night, e-375-41-offer-back.png): back with a card for an offer, the typed offer waited
  // off screen, unsent, with nothing saying so.
  it("back with a card for an offer: the panel comes into view and says the offer still needs Send", async () => {
    const seen: Element[] = [];
    const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) { seen.push(this); });
    try {
      show(<OfferPanel item={ITEM} userId="u1" />, { pathname: "/declutter/item/i1", state: { afterCard: "offer", offerAmount: "32.20" } });
      expect(await screen.findByText("Checking for your card…")).toBeInTheDocument();
      expect(screen.queryByText("Card saved. Now send your offer.")).toBeNull();
      state.card = { brand: "visa", last4: "4242" };
      expect(await screen.findByText("Card saved. Now send your offer.", {}, { timeout: 4_000 })).toBeInTheDocument();
      expect(seen).toContain(screen.getByRole("region", { name: "Buy or make an offer" }));
      expect(screen.getByLabelText("Your offer")).toHaveValue("32.20");
      expect(state.sent).toEqual([]);
      fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
      await waitFor(() => expect(state.sent).toEqual([{ itemId: "i1", cents: 3000 }]));
    } finally {
      spy.mockRestore();
    }
  });

  it("no 'Card saved' line on a plain Make an offer (no trip to the card page)", async () => {
    state.card = { brand: "visa", last4: "4242" };
    show(<OfferPanel item={ITEM} userId="u1" />);
    const offer = await screen.findByRole("button", { name: "Make offer" });
    await waitFor(() => expect(offer).toBeEnabled());
    fireEvent.click(offer);
    expect(await screen.findByLabelText("Your offer")).toBeInTheDocument();
    expect(screen.queryByText("Card saved. Now send your offer.")).toBeNull();
  });

  it("under 18: buying is a plain block (row 53)", async () => {
    state.underAge = true;
    state.card = { brand: "visa", last4: "4242" };
    show(<OfferPanel item={ITEM} userId="u1" />);
    expect(await screen.findByText("You must be 18 or older to buy on Declutter.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Buy now/ })).toBeNull();
  });

  it("with a card: Buy at the price and an offer of at least half (rows 57-58)", async () => {
    state.card = { brand: "visa", last4: "4242" };
    show(<OfferPanel item={ITEM} userId="u1" />);
    expect(await screen.findByRole("button", { name: "Buy now" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Make offer" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Make offer" }));
    const input = screen.getByLabelText("Your offer");
    // Audit 11-30 #6: the floor is said fee-included: half of $40 is a $20 item price, $21.70 with the fee.
    fireEvent.change(input, { target: { value: "21.69" } });
    expect(screen.getByText("Offers must be at least $21.70.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send offer" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "26.95" } });
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await waitFor(() => expect(state.sent).toEqual([{ itemId: "i1", cents: 2500 }]));
  });

  // Audit 11-30 #6 (High): on a $25 item the page shows $26.95 (fee included, owner 11-27), but the offer box took the
  // pre-fee price: offers of 25 and 26.95 were refused as "not less than the price", the 10%-off tile showed $24.33 and
  // filled 22.50, and the placeholder said "at least $12.50". Now the box, tiles, floor and errors are fee-included and
  // the item price is worked out only when sending (offerCentsFromBuyerTotal, the inverse of the fee rule).
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx |   const cents = typed === null ? null : offerCentsFromBuyerTotal(typed); |   const cents = typed;
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx | onClick={() => setAmount(buyerTotalInputDollars(chip))}> | onClick={() => setAmount(String(chip / 100))}>
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx | placeholder={t("offer.customPlaceholder", { min: oneItemTotalDollars(minCents) })} | placeholder={t("offer.customPlaceholder", { min: `$${(minCents / 100).toFixed(2)}` })}
  // @mutate src/components/declutter/DeclutterOfferPanel.tsx | : cents < minCents ? t("offer.atLeast", { min: oneItemTotalDollars(minCents) }) | : cents < minCents ? t("offer.atLeast", { min: `$${minCents / 100}` })
  it("audit 11-30 #6: the offer box works in the fee-included price the page shows ($25 item = $26.95)", async () => {
    state.card = { brand: "visa", last4: "4242" };
    show(<OfferPanel item={{ ...ITEM, price_cents: 2500, current_price_cents: 2500 }} userId="u1" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Make offer" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Make offer" }));
    const input = screen.getByLabelText("Your offer") as HTMLInputElement;
    // Half of $25 is a $12.50 item price: $12.50 + 63c + 70c = $13.83 with the fee.
    expect(input.placeholder).toBe("Custom amount, at least $13.83");
    // The 10% tile says $24.33 and fills $24.33 (a $22.50 offer).
    fireEvent.click(screen.getByRole("radio", { name: "An offer of $24.33" }));
    expect(input.value).toBe("24.33");
    expect(screen.getByRole("radio", { name: "An offer of $24.33" })).toHaveAttribute("aria-checked", "true");
    // The page's own price is not an offer.
    fireEvent.change(input, { target: { value: "26.95" } });
    expect(screen.getByText("Offer less than the price. To pay the price, tap Buy now.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send offer" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "13.82" } });
    expect(screen.getByText("Offers must be at least $13.83.")).toBeInTheDocument();
    // $25 fee-included is taken; the bill says the buyer pays $25.00, and a $23.14 item price is sent ($23.14 + $1.16 + 70c).
    fireEvent.change(input, { target: { value: "25" } });
    expect(document.querySelector("[data-offer-bill]")?.textContent).toMatch(/You pay if the seller says yes\$25incl/);
    await waitFor(() => expect(screen.getByRole("button", { name: "Send offer" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await waitFor(() => expect(state.sent).toEqual([{ itemId: "i1", cents: 2314 }]));
  });

  it("audit 11-30 #6: offerCentsFromBuyerTotal is the inverse of the fee rule, never over what was typed", () => {
    let checked = 0;
    for (let total = 0; total <= 20_000; total += 7) {
      const p = offerCentsFromBuyerTotal(total);
      if (total >= 70) expect(buyNowTotalCents(p)).toBeLessThanOrEqual(total);
      expect(buyNowTotalCents(p + 1)).toBeGreaterThan(total);
      checked++;
    }
    for (const price of [100, 999, 2500, 4000, 12_345]) expect(offerCentsFromBuyerTotal(buyNowTotalCents(price))).toBe(price);
    expect(checked).toBeGreaterThan(2000);
  });

  it("a reserved item says someone is buying it", async () => {
    state.card = { brand: "visa", last4: "4242" };
    show(<OfferPanel item={{ ...ITEM, status: "reserved" }} userId="u1" />);
    expect(await screen.findByText("Someone is buying this item.")).toBeInTheDocument();
  });

  it("seller's inbox: accept / answer with a price / say no, and the under-floor note only the seller sees", async () => {
    state.offers = [
      OFFER,
      { ...OFFER, offer_id: "o3", amount_cents: 3500, item_title: "Desk" },
      { ...OFFER, offer_id: "o2", my_side: "buyer", awaiting: "seller", floor_price_cents: null, item_title: "Lamp" },
    ];
    // Selling holds the offers on your items, Buying the ones you sent (tabs, 2026-10-18).
    show(<><OffersSection side="seller" /><OffersSection side="buyer" /></>);
    expect(await screen.findByRole("heading", { name: /^Offers on your items\s*· 2 to answer$/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your offers" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Accept" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Answer with a price" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Say no" })).toHaveLength(2);
    expect(screen.getByText(/under your lowest price \(\$30\)/)).toBeInTheDocument();
    // The shared next-step line (owner 11-01): the seller's two to answer say "Next: answer their offer"; the buyer's waits.
    // @mutate src/components/declutter/DeclutterOffersSection.tsx |             ? { who: "you", text: t("dof.answerOffer"), by: deadlineWords(o.respond_by) } |             ? { who: "info", text: "Your turn to answer.", by: deadlineWords(o.respond_by) }
    expect(screen.getByText("Waiting on the seller to answer")).toBeInTheDocument();
    expect(screen.getAllByText("Next: answer their offer")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Take back my offer" })).toBeInTheDocument();
    expect(screen.getAllByText(/under your lowest price/)).toHaveLength(1);
  });

  // Audit 1d D4-3 (2026-10-29, shot 1d-wmatch-1440-p2-1440.png): a seller's answer to the buyer's Wanted post read
  // "$12 their counter · Your turn to answer" with "Take back my offer", for an offer the buyer never made.
  it("a Wanted reply says so in Buying: no 'their counter', no 'Take back my offer'; an ordinary counter is unchanged", async () => {
    const counter = { ...OFFER, offer_id: "o5", my_side: "buyer", awaiting: "buyer", counter_count: 1, floor_price_cents: null, item_title: "Lamp" };
    state.offers = [{ ...counter, offer_id: "o4", item_title: "Blue enamel mug", amount_cents: 1200, from_wanted: true }, counter];
    show(<OffersSection side="buyer" />);
    const rows = await screen.findAllByRole("listitem");
    const reply = rows.find((r) => r.textContent?.includes("Blue enamel mug"))!;
    const plain = rows.find((r) => r.textContent?.includes("Lamp"))!;
    expect(within(reply).getByText("Reply to your Wanted")).toBeInTheDocument();
    expect(within(reply).getByText("their price")).toBeInTheDocument();
    expect(within(reply).queryByText("their counter")).toBeNull();
    expect(within(reply).queryByRole("button", { name: "Take back my offer" })).toBeNull();
    expect(within(reply).getByRole("button", { name: "Say no" })).toBeInTheDocument();
    expect(within(plain).queryByText("Reply to your Wanted")).toBeNull();
    expect(within(plain).getByText("their counter")).toBeInTheDocument();
    // Audit 1110 F357: an ordinary counter the buyer must answer has Say no; Take back my offer no longer doubles it.
    expect(within(plain).getByRole("button", { name: "Say no" })).toBeInTheDocument();
    expect(within(plain).queryByRole("button", { name: "Take back my offer" })).toBeNull();
  });

  // Audit 1110 F357: after a counter the buyer saw both "Say no" and "Take back my offer", which did nearly the same
  // thing. One at a time: Take back while waiting on the seller, Say no when there is a counter to answer.
  // @mutate src/components/declutter/DeclutterOffersSection.tsx |       {o.status === "open" && o.my_side === "buyer" && o.awaiting === "seller" && ( |       {o.status === "open" && o.my_side === "buyer" && !(wantedReply && o.awaiting === "buyer") && (
  it("a buyer's card shows one of Take back my offer (seller's turn) or Say no (buyer's turn), never both", async () => {
    state.offers = [
      { ...OFFER, offer_id: "o6", my_side: "buyer", awaiting: "seller", floor_price_cents: null, item_title: "Lamp" },
      { ...OFFER, offer_id: "o7", my_side: "buyer", awaiting: "buyer", counter_count: 1, floor_price_cents: null, item_title: "Oak chair" },
    ];
    show(<OffersSection side="buyer" />);
    const rows = await screen.findAllByRole("listitem");
    const waiting = rows.find((r) => r.textContent?.includes("Lamp"))!;
    const countered = rows.find((r) => r.textContent?.includes("Oak chair"))!;
    expect(within(waiting).getByRole("button", { name: "Take back my offer" })).toBeInTheDocument();
    expect(within(waiting).queryByRole("button", { name: "Say no" })).toBeNull();
    expect(within(countered).getByRole("button", { name: "Say no" })).toBeInTheDocument();
    expect(within(countered).queryByRole("button", { name: "Take back my offer" })).toBeNull();
  });

  // B11's read of D4-3 (2026-10-30): the Say no sheet said "this counter ends" on a card that says "Reply to your Wanted".
  it("Say no on a Wanted reply says the reply ends; an ordinary counter's sheet is unchanged", async () => {
    const counter = { ...OFFER, offer_id: "o5", my_side: "buyer", awaiting: "buyer", counter_count: 1, floor_price_cents: null, item_title: "Lamp" };
    state.offers = [{ ...counter, offer_id: "o4", item_title: "Blue enamel mug", amount_cents: 1200, from_wanted: true }, counter];
    show(<OffersSection side="buyer" />);
    const rows = await screen.findAllByRole("listitem");
    const openSheet = async (title: string) => {
      fireEvent.click(within(rows.find((r) => r.textContent?.includes(title))!).getByRole("button", { name: "Say no" }));
      return waitFor(() => {
        const sheet = document.querySelector<HTMLElement>('[data-confirm-sheet="decline-offer"]');
        expect(sheet?.textContent).toContain(title);
        return sheet!;
      });
    };
    const reply = await openSheet("Blue enamel mug");
    expect(reply.textContent).toContain("this reply ends, and the seller is told you said no. Nothing is charged.");
    expect(reply.textContent).not.toContain("counter");
    fireEvent.click(within(reply).getByRole("button", { name: "Not now" }));
    const plain = await openSheet("Lamp");
    expect(plain.textContent).toContain("this counter ends. Nothing is charged.");
  });

  // Audit 1d D4-9 (2026-10-29): "Say no" ended the offer at one tap with no "are you sure".
  it("Say no asks first; nothing is sent until the member confirms, and Not now sends nothing", async () => {
    state.offers = [OFFER];
    show(<OffersSection side="seller" />);
    const declineSheet = () => document.querySelector<HTMLElement>('[data-confirm-sheet="decline-offer"]');
    fireEvent.click(await screen.findByRole("button", { name: "Say no" }));
    await waitFor(() => expect(declineSheet()).not.toBeNull());
    const sheet = declineSheet()!;
    expect(sheet.textContent).toContain("Say no to $25?");
    expect(sheet.textContent).toContain("the buyer is told you said no");
    expect(state.responded).toEqual([]);
    fireEvent.click(within(sheet).getByRole("button", { name: "Not now" }));
    await waitFor(() => {
      expect(declineSheet()).toBeNull();
      expect(screen.getByRole("button", { name: "Say no" })).toBeInTheDocument();
    });
    expect(state.responded).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Say no" }));
    await waitFor(() => expect(declineSheet()).not.toBeNull());
    fireEvent.click(within(declineSheet()!).getByRole("button", { name: "Say no" }));
    await waitFor(() => expect(state.responded).toEqual(["decline"]));
  });

  // Audit 1a #7 (prod 2026-10-29): a $30 listing with no lowest price stores $30 there, so a $20 offer AND the seller's
  // own $25 counter both read "This is under your lowest price ($30)". The note is for a buyer's amount waiting on the
  // seller, under a lowest price the seller set below the price.
  // @mutate src/components/declutter/DeclutterOffersSection.tsx |   const underFloor = o.my_side === "seller" && myTurn && o.floor_price_cents !== null | const underFloor = o.my_side === "seller" && o.floor_price_cents !== null
  // @mutate src/components/declutter/DeclutterOffersSection.tsx | null && o.floor_price_cents < o.current_price_cents && o.amount_cents | null && o.amount_cents
  it("audit 1a #7: no under-floor note when no lowest price was set, nor on the seller's own counter", async () => {
    state.offers = [
      { ...OFFER, offer_id: "n1", amount_cents: 2000, current_price_cents: 3000, floor_price_cents: 3000, item_title: "No floor lamp" },
      { ...OFFER, offer_id: "c1", amount_cents: 2500, awaiting: "buyer", current_price_cents: 4000, floor_price_cents: 3000, item_title: "Countered desk" },
      { ...OFFER, offer_id: "f1", amount_cents: 2000, current_price_cents: 4000, floor_price_cents: 3000, item_title: "Floor chair" },
    ];
    show(<OffersSection side="seller" />);
    expect(await screen.findByText("Floor chair")).toBeInTheDocument();
    const notes = screen.getAllByText(/under your lowest price/);
    expect(notes).toHaveLength(1);
    expect(notes[0].closest("[data-offer-row]")).toHaveTextContent("Floor chair");
  });

  it("board 160: a buyer's declined or expired offer says nothing was charged and links the item; never 'Offer again'", async () => {
    state.offers = [
      { ...OFFER, offer_id: "d1", my_side: "buyer", status: "declined", floor_price_cents: null, item_title: "Porch swing" },
      { ...OFFER, offer_id: "e1", my_side: "buyer", status: "expired", floor_price_cents: null, item_title: "Rug" },
      { ...OFFER, offer_id: "s9", status: "declined", item_title: "Desk" },
    ];
    show(<><OffersSection side="seller" /><OffersSection side="buyer" /></>);
    // @mutate src/components/declutter/DeclutterOffersSection.tsx | {o.my_side === "buyer" && (o.status === "declined" \|\| o.status === "expired") && ( | {false && (
    // Audit 11-10 F360d: the buyer's closed offers fold too; open the fold to read them.
    fireEvent.click(within(await screen.findByRole("region", { name: "Your offers" })).getByRole("button", { name: "Show 2 closed offers from the last 30 days" }));
    const ended = await screen.findAllByText(/^Nothing was charged\./);
    expect(ended).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "See the item" })[0].getAttribute("href")).toBe(`/declutter/item/${OFFER.item_id}`);
    expect(screen.queryByText(/Offer again/)).toBeNull();
  });

  // Deep audit #30 (2026-10-28, shot 125): "Offers on your items" kept every closed offer (Declined, Taken back,
  // Accepted) above the live ones. The seller sees the open offers; the closed ones fold under one dated button.
  // @mutate src/components/declutter/DeclutterOffersSection.tsx |   const closed = mine.filter(folds); |   const closed = mine.filter(() => false);
  // @mutate src/components/declutter/DeclutterOffersSection.tsx |       ) : shown.length === 0 ? ( |       ) : false ? (
  // @mutate src/components/declutter/DeclutterOffersSection.tsx |           {closedOpen && <ul className="space-y-3" data-closed-offers=""> |           {true && <ul className="space-y-3" data-closed-offers="">
  it("deep audit #30: the seller sees open offers; closed ones fold under one button, and open again on tap", async () => {
    const CLOSED = ["declined", "withdrawn", "accepted", "expired", "voided"] as const;
    state.offers = [
      { ...OFFER, offer_id: "open1", item_title: "Oak desk" },
      ...CLOSED.map((st, n) => ({ ...OFFER, offer_id: `c${n}`, status: st, item_title: `Closed ${st}` })),
      // A buyer's own closed offer is in "Your offers" (folded there too since F360d, not in the seller's fold).
      { ...OFFER, offer_id: "b1", my_side: "buyer", status: "declined", floor_price_cents: null, item_title: "Porch swing" },
    ];
    show(<><OffersSection side="seller" /><OffersSection side="buyer" /></>);
    const selling = await screen.findByRole("region", { name: "Offers on your items" });
    expect(within(selling).getByText("Oak desk")).toBeInTheDocument();
    for (const st of CLOSED) expect(within(selling).queryByText(`Closed ${st}`), st).toBeNull();
    const toggle = within(selling).getByRole("button", { name: `Show ${CLOSED.length} closed offers from the last 30 days` });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    // Polish 12-2 #155: the fold was a 19px-tall tap target (InlineTextButton's min-h-0); it is 44px tall now.
    // @mutate src/components/declutter/DeclutterOffersSection.tsx | className="inline-flex min-h-11 items-center gap-0.5 | className="inline-flex items-center gap-0.5
    expect(toggle).toHaveAttribute("data-closed-offers-toggle");
    expect(toggle.className).toMatch(/\bmin-h-11\b/);
    fireEvent.click(toggle);
    for (const st of CLOSED) expect(within(selling).getByText(`Closed ${st}`), st).toBeInTheDocument();
    expect(within(selling).getByRole("button", { name: "Hide closed offers" })).toHaveAttribute("aria-expanded", "true");
    const yours = screen.getByRole("region", { name: "Your offers" });
    fireEvent.click(within(yours).getByRole("button", { name: "Show 1 closed offer from the last 30 days" }));
    expect(within(yours).getByText("Porch swing")).toBeInTheDocument();
  });

  // Design audit 11-17 #19: with only closed offers, the fold's link row is the whole answer ("No open offers." went).
  it("deep audit #30: only closed offers left: the fold alone, never the first-time empty state", async () => {
    state.offers = [{ ...OFFER, offer_id: "c1", status: "declined", item_title: "Old lamp" }];
    show(<OffersSection side="seller" />);
    expect(await screen.findByRole("button", { name: "Show 1 closed offer from the last 30 days" })).toBeInTheDocument();
    expect(screen.queryByText("No open offers.")).toBeNull();
    expect(screen.queryByText("No offers yet")).toBeNull();
    expect(screen.queryByText("Old lamp")).toBeNull();
  });

  it("boards 68-70: an offer card's money lines use what accepting really charges, least(offer, price now)", async () => {
    state.offers = [
      // The seller dropped the price to $22 below the buyer's $25 offer: accepting sells for $22.
      { ...OFFER, offer_id: "s1", current_price_cents: 2200, floor_price_cents: 1000, item_title: "Desk" },
      // The seller countered $30 to this buyer: their price $30, fee $2.20, $32.20 with pickup.
      { ...OFFER, offer_id: "b1", my_side: "buyer", awaiting: "buyer", amount_cents: 3000, floor_price_cents: null, item_title: "Lamp", counter_count: 1 },
    ];
    show(<><OffersSection side="seller" /><OffersSection side="buyer" /></>);
    // @mutate src/components/declutter/DeclutterOffersSection.tsx |   const takeCents = Math.min(o.amount_cents, o.current_price_cents); |   const takeCents = o.amount_cents;
    expect((await screen.findByText(/If you accept and the buyer pays/)).textContent).toMatch(/you keep the whole \$22\./);
    expect(screen.getByText("their offer")).toBeInTheDocument();
    expect(screen.getByText("their counter")).toBeInTheDocument();
    const bill = document.querySelector("[data-offer-bill]")!;
    // Audit 11-30 #38: no pre-fee "Their price $30" row over the buyer's $32.20 (one price, fee included).
    // @mutate src/components/declutter/DeclutterOffersSection.tsx |           <div className="flex items-baseline justify-between gap-3"><dt className="font-bold"> |           <div className="flex justify-between gap-3"><dt>Their price</dt><dd>$30</dd></div><div className="flex items-baseline justify-between gap-3"><dt className="font-bold">
    expect(bill.textContent).not.toMatch(/Their price|\$30(?!\.)/);
    // The buyer's card says the seller's $30 counter as $32.20, the figure they would pay; "Listed at" the same way.
    // @mutate src/components/declutter/DeclutterOffersSection.tsx | {shownFor(o.my_side, o.amount_cents)}</p> | {formatPrice(o.amount_cents)}</p>
    // @mutate src/components/declutter/DeclutterOffersSection.tsx | { price: shownFor(o.my_side, o.current_price_cents) } | { price: formatPrice(o.current_price_cents) }
    const lamp = screen.getByText("Lamp").closest("li")!;
    expect(lamp.textContent).toContain("Listed at $42.70");
    expect(lamp.textContent).toMatch(/\$32\.20their counter/);
    // The seller's card keeps item prices (what the seller keeps).
    const desk = screen.getByText("Desk").closest("li")!;
    expect(desk.textContent).toContain("Listed at $22");
    expect(desk.textContent).toMatch(/\$25their offer/);
    expect(bill.textContent).not.toMatch(/fee|%|¢|\$2\.20/i);
    expect(bill.textContent).toMatch(/You pay with pickup\$32\.20/);
  });

  // Audit 1030 DB-4: the counter said "You pay with pickup" on an item the seller offers no pickup for.
  // @mutate src/components/declutter/DeclutterOffersSection.tsx | t("dof.youPay", { phrase: totalPhrase(noDeliveryWay(ways.data)) }) | t("dof.youPay", { phrase: "with pickup" })
  // @mutate src/components/declutter/DeclutterOffersSection.tsx | queryFn: () => fetchItemHandovers(o.item_id), enabled: myTurn | queryFn: () => fetchItemHandovers(o.item_id), enabled: false && myTurn
  it("DB-4: the counter's total names the way the seller offers", async () => {
    for (const [ways, words] of [[["meetup", "seller_delivery"], "at a safe meetup"], [["delivery"], "before delivery"], [["porch"], "with porch pickup"]] as const) {
      state.handovers = [...ways];
      state.offers = [{ ...OFFER, offer_id: "b1", my_side: "buyer", awaiting: "buyer", amount_cents: 3000, floor_price_cents: null, item_title: "Lamp", counter_count: 1 }];
      const { unmount } = show(<OffersSection side="buyer" />);
      await waitFor(() => expect(document.querySelector("[data-offer-bill]")?.textContent).toContain(`You pay ${words}`));
      expect(document.querySelector("[data-offer-bill]")?.textContent).not.toMatch(/with pickup/);
      unmount();
    }
    state.handovers = null;
  });

  // Audit 1030 DB-15: accepting a counter asked "Buy it for $28?" with no total; the sheet now says what the buyer pays
  // with pickup, the bill's own figure (BuyerTotal on least(offer, price now)).
  // @mutate src/components/declutter/DeclutterOffersSection.tsx | {t("dof.buyA", { title: o.item_title })}<BuyerTotal priceCents={takeCents} />{t("dof.buyB" | {t("dof.buyA", { title: o.item_title })}{t("dof.buyB"
  it("DB-15: the buyer's accept sheet says the total with pickup", async () => {
    state.offers = [{ ...OFFER, offer_id: "b1", my_side: "buyer", awaiting: "buyer", amount_cents: 3000, floor_price_cents: null, item_title: "Lamp", counter_count: 1 }];
    show(<OffersSection side="buyer" />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    const sheet = await screen.findByText(/you pay at most/);
    expect(sheet.textContent).toBe('"Lamp": you pay at most $32.20 with pickup. You\'ll have 24 hours to check out and pay, or you get a strike. Nothing is charged until you do.');
  });

  // NIGHT-SELL-offers,sale-1 (audit 10-30 night, High): after a price drop to $40 a $48 offer's Accept asked "Sell it for
  // $48?" while the card said "you keep the whole $40"; declutter_respond_offer sells at least(offer, price now).
  // @mutate src/components/declutter/DeclutterOffersSection.tsx | t("dof.sellFor", { price: formatPrice(takeCents) }) | t("dof.sellFor", { price: formatPrice(o.amount_cents) })
  // @mutate src/components/declutter/DeclutterOffersSection.tsx | t("dof.buyFor", { price: oneItemTotalDollars(takeCents) }) | t("dof.buyFor", { price: oneItemTotalDollars(o.amount_cents) })
  // @mutate src/components/declutter/DeclutterOffersSection.tsx | ${takeCents < o.amount_cents ? t("dof.aboveNow", { offer: formatPrice(o.amount_cents), price: formatPrice(takeCents) }) : ""} |
  it("NIGHT-SELL-offers,sale-1: Accept on an offer above a dropped price names the price it sells at", async () => {
    state.offers = [{ ...OFFER, amount_cents: 4800, current_price_cents: 4000, floor_price_cents: null }];
    const seller = show(<OffersSection side="seller" />);
    expect(await screen.findByText(/you keep the whole/)).toHaveTextContent("you keep the whole $40.");
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    let sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("Sell it for $40?");
    expect(sheet).not.toHaveTextContent("Sell it for $48?");
    expect(sheet).toHaveTextContent("Their $48 offer is above your price now, so it sells at $40.");
    seller.unmount();
    state.offers = [{ ...OFFER, offer_id: "b1", my_side: "buyer", awaiting: "buyer", amount_cents: 4800, current_price_cents: 4000, floor_price_cents: null, counter_count: 1 }];
    const buyer = show(<OffersSection side="buyer" />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    sheet = await screen.findByRole("dialog");
    // Audit 11-30 #38: the buyer's sheet names the fee-included figure ($40 + $2 + 70c).
    expect(sheet).toHaveTextContent("Buy it for $42.70?");
    buyer.unmount();
    // An offer under the price: as before, no extra words.
    state.offers = [{ ...OFFER, amount_cents: 2500, current_price_cents: 4000, floor_price_cents: null }];
    show(<OffersSection side="seller" />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("Sell it for $25?");
    expect(sheet).not.toHaveTextContent(/above your price/);
  });

  // Owner 2026-11-20: a Declutter purchase never carries the one-time setup fee (Q2352's first-purchase $2 is removed),
  // even for a member who still owes it for Jobs. Audit 1a #6 / owner 11-07: every line is shown and they add up.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |     : delivering && liveQuote ? totalCents + liveQuote.delivery_cents : sdAmounts ? sdAmounts.totalCents : totalCents); |     : (delivering && liveQuote ? totalCents + liveQuote.delivery_cents : sdAmounts ? sdAmounts.totalCents : totalCents) + 200);
  it("owner 11-20: no setup fee line or amount for a member who owes it, and the lines add up to the Total", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", price_cents: 400 }];
    state.setupFeeCents = 200;
    show(<CartView />);
    expect(await screen.findByText("One checkout for 2 items")).toBeInTheDocument();
    const bill = document.querySelector("[data-checkout-breakdown]")!;
    expect(bill.textContent).toMatch(/Total\$8\.05/);
    // BUY-34: a <dl> holds only its rows (axe definition-list); the notes sit beside it.
    expect(bill.querySelector("dl")?.querySelector("p")).toBeNull();
    expect(bill.querySelector("dl dd")).not.toBeNull();
    const rows = Array.from(bill.querySelectorAll("dt")).map((dt) => dt.textContent ?? "");
    expect(rows).toEqual(["Seller's price (2 items)", "Service fee", "Pickup", "Total"]);
    const cents = (k: string) => Math.round(Number((bill.querySelector(`[data-summary-line="${k}"] dd`)?.textContent ?? "").replace(/[^0-9.]/g, "") || "0") * 100);
    expect(cents("service-fee")).toBe(105);
    expect(cents("items") + cents("service-fee")).toBe(cents("total"));
    expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeInTheDocument();
    expect(bill.textContent).not.toMatch(/setup fee/i);
    state.setupFeeCents = 0;
  });

  // Owner 11-07 ~5:10 PM (replaces #20 "Words only" for Declutter): the service fee is its own line, with its amount.
  // @mutate src/components/declutter/DeclutterCheckoutSummary.tsx | value={exact(serviceFeeCents)} | value={exact(0)}
  it("owner 11-07: the service fee is its own line: 5% + 70c on a $3 item is $0.85", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
    state.cart = [line];
    show(<CartView />);
    await screen.findByRole("button", { name: /^Pay \$/ });
    expect(document.querySelector('[data-summary-line="service-fee"]')?.textContent).toBe("Service fee$0.85");
    expect(screen.getByRole("button", { name: "About Service fee" })).toBeInTheDocument();
    expect(document.querySelector("[data-service-fee-words]")).toBeNull();
  });

  // A2-8 (audit 2 B2-4): a buyer could not take an item out of the cart. Each line has Remove; it asks in the app first.
  // @mutate src/components/declutter/DeclutterTradeViews.tsx |                     <RemoveFromCart line={l} sellerId={l.seller_id} | {false && <RemoveFromCart line={l} sellerId={l.seller_id}
  // @mutate src/components/declutter/DeclutterCartRemove.tsx |     mutationFn: () => removeCartItem(line.line_id), |     mutationFn: async () => "removed" as const,
  // FTUD-314 (2026-12-11): taking one of 2 paid items out says the bundle discount goes too; with 3 it stays, so no such line.
  // @mutate src/components/declutter/DeclutterCartRemove.tsx | const dropsBundle = !trade && !!sellerId && paidCount === 2 | const dropsBundle = false
  it("FTUD-314: removing one of 2 items from a bundle seller says the bundle discount goes away", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
    state.bundleRule = 10;
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", price_cents: 400 }];
    const first = show(<CartView />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Rug from your cart" }));
    expect(await within(await screen.findByRole("dialog")).findByText(/Nothing is charged, and you get no strike\. Your 10% bundle discount on the other item goes away too\./)).toBeInTheDocument();
    first.unmount();
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug" }, { ...line, line_id: "l3", item_id: "i3", item_title: "Vase" }];
    show(<CartView />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Rug from your cart" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText(/goes back on sale for everyone/)).toBeInTheDocument();
    expect(sheet.textContent).not.toMatch(/bundle discount/);
  });

  it("A2-8: each cart line has Remove; Keep it changes nothing, Remove takes that line out", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", price_cents: 400 }];
    state.removed = [];
    show(<CartView />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Rug from your cart" }));
    const sheet = await screen.findByRole("dialog");
    // @mutate src/lib/i18n/enDeclBuy.ts | "dbuy.rm.body": "“{title}” goes back on sale | "dbuy.rm.body": "&quot;{title}&quot; goes back on sale
    // @mutate src/components/declutter/DeclutterCartRemove.tsx |         testId="declutter-remove-cart-line" plain onConfirm |         testId="declutter-remove-cart-line" onConfirm
    expect(sheet.querySelector('[data-sheet-note="plain"]')).not.toBeNull(); // area 05 #21: no warning tint
    expect(within(sheet).getByText(/“Rug” goes back on sale for everyone\. Nothing is charged, and you get no strike\./)).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("dialog")).toBeNull(); // the sheet closes on the press itself
    expect(state.removed).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Rug from your cart" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(state.removed).toEqual(["l2"]));
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it("lead 2026-10-28: a reserved line says \"Reserved for you, not paid yet\" with the time left; the bundle hint only when the seller has one", async () => {
    // @mutate src/components/declutter/DeclutterReserveSheet.tsx |         {allFree ? t("dbuy.reserved") : noStrike \|\| mixed ? "" : t("dbuy.reservedUnpaid")} |         {allFree ? t("dbuy.reserved") : noStrike \|\| mixed ? "" : t("dbuy.reserved")}
    // Next-step line (owner 2026-11-01): the hold opens with the buyer's move and its deadline.
    // @mutate src/components/declutter/DeclutterReserveSheet.tsx |       <NextStep value={cartNextStep(allFree, timeLeft)} /> |       <NextStep value={null} />
    // @mutate src/components/declutter/DeclutterReserveSheet.tsx | allFree ? t("dbuy.next.free") : t("dbuy.next.pay"), by: timeLeft \|\| null | allFree ? t("dbuy.next.free") : t("dbuy.next.pay"), by: null
    // @mutate src/components/declutter/DeclutterReserveSheet.tsx |         {!allFree && rule.data && lines.filter( |         {!allFree && lines.filter(
    // @mutate src/components/declutter/DeclutterReserveSheet.tsx |             <Link to={memberProfilePath(sellerId, { from: PROFILE_FROM_DECLUTTER })} data-cart-bundle-more="" |             <Link to="/declutter" data-cart-bundle-more=""
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20.5 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
    state.cart = [line];
    const first = show(<CartView />);
    await waitFor(() => expect(document.querySelector("[data-cart-hold]")).not.toBeNull());
    const hold = document.querySelector("[data-cart-hold]") as HTMLElement;
    expect(hold.querySelector("[data-next-step]")?.getAttribute("data-next-step")).toBe("you");
    expect(hold.textContent).toMatch(/^Next: choose how you get it, then pay · 20 hours left/);
    expect(hold.textContent).toMatch(/Reserved for you, not paid yet\. Check out by /);
    expect(hold.textContent).toMatch(/Check out by .+\. If you don't, you get a Declutter strike and the item goes back up for sale\. 3 strikes pause buying and selling until one goes away\.$/);
    expect(hold.textContent).not.toMatch(/bundle/i);
    first.unmount();
    state.bundleRule = 10;
    const second = show(<CartView />);
    await waitFor(() => expect(document.querySelector("[data-cart-hold]")?.textContent).toMatch(/Buy 2 or more, get 10% off\. Add 1 more from this seller\. See their other items$/));
    // BUY-12: the hint links to the seller's other items (their profile's "Selling now").
    expect(screen.getByRole("link", { name: "See their other items" })).toHaveAttribute("href", "/user/s2?from=declutter");
    second.unmount();
    // FTUD-313: two paid lines from the seller: the discount already applies, so no hint.
    // @mutate src/components/declutter/DeclutterReserveSheet.tsx | && l.source !== "swap").length < 2 ? | && l.source !== "swap").length < 99 ?
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug" }];
    show(<CartView />);
    await waitFor(() => expect(document.querySelector("[data-cart-hold]")).not.toBeNull());
    expect(document.querySelector("[data-cart-hold]")?.textContent).not.toMatch(/get 10% off/);
    expect(document.querySelector("[data-cart-bundle-more]")).toBeNull();
  });

  // Audit 11-10 F350 (High): a buyer with a trade AND a priced line from one seller got two cards, and Pay on the
  // priced one failed every time (declutter_start_checkout links the trade line in; the swap_free_only trigger refuses
  // it, trade_checkout_first) with only a toast. Pay is off and says why, with a jump to the trade card.
  // @mutate src/components/declutter/DeclutterTradeViews.tsx | const tradeWaiting = !trade && tradeSellers.has(sellerId) ? | const tradeWaiting = false ?
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx | disabled={held \|\| opening \|\| !!tradeFirst \|\| | disabled={held \|\| opening \|\|
  // @mutate src/components/declutter/DeclutterTradeViews.tsx | data-checkout-kind={trade ? "trade" : "paid"} | data-checkout-kind="paid"
  it("F350: the paid card of a seller whose trade still waits has Pay off, says why, and jumps to the trade", async () => {
    const seen: string[] = [];
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: HTMLElement) { seen.push(`${this.dataset.checkoutSeller}:${this.dataset.checkoutKind}`); };
    try {
      const by = new Date(Date.now() + 20 * 3_600_000).toISOString();
      const base = { my_side: "buyer", seller_id: "s2", status: "in_cart", checkout_by: by, order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
      state.cart = [
        { ...base, line_id: "l1", item_id: "i1", item_title: "Camping lantern", price_cents: 0, source: "swap" },
        { ...base, line_id: "l2", item_id: "i2", item_title: "Lamp", price_cents: 300, source: "buy" },
      ];
      show(<CartView />);
      const pay = await screen.findByRole("button", { name: /^Pay \$/ });
      expect(pay).toBeDisabled();
      const why = document.querySelector("[data-pay-waits-on]") as HTMLElement;
      expect(why.textContent).toContain("First choose how you'll get your trade (Camping lantern) below, then pay here.");
      expect(document.querySelectorAll("[data-checkout-kind=\"trade\"]")).toHaveLength(1);
      fireEvent.click(screen.getByRole("button", { name: "Go to my trade" }));
      expect(seen).toEqual(["s2:trade"]);
    } finally {
      Element.prototype.scrollIntoView = orig;
    }
  });

  // DEC-122 (fix queue 1203 Q1-05 review): no new payment page starts after a line's hold + 10 min unless its order already
  // has one, so the cart's time and Pay follow declutter_my_cart.pay_until (20261203181503), never the stretched hold.
  // @mutate src/components/declutter/DeclutterTradeViews.tsx | ? soonest : payUntilOf(lines); | ? soonest : soonest;
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx | !!split?.cardPartTooSmall \|\| payOver} | !!split?.cardPartTooSmall}
  // @mutate src/components/declutter/payWindow.ts |   return Number.isFinite(at) && at <= now; |   return false;
  // @mutate src/components/declutter/payWindow.ts |     const iso = l.pay_until ?? l.checkout_by; |     const iso = l.checkout_by;
  it("DEC-122: the cart's time is pay_until, and Pay turns off with plain words the moment it passes", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20.5 * 3_600_000).toISOString(), pay_until: new Date(Date.now() + 2.5 * 3_600_000).toISOString(),
      order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, source: "offer" };
    state.cart = [line];
    const first = show(<CartView />);
    await waitFor(() => expect(document.querySelector("[data-cart-hold]")).not.toBeNull());
    expect(document.querySelector("[data-cart-hold]")?.textContent).toContain("2 hours left");
    expect(document.querySelector("[data-cart-hold]")?.textContent).not.toContain("20 hours left");
    first.unmount();
    // Pay can still be pressed for a moment, then the time runs out with the screen open.
    state.cart = [{ ...line, pay_until: new Date(Date.now() + 1500).toISOString() }];
    show(<CartView />);
    const pay = await screen.findByRole("button", { name: /^Pay \$/ });
    await waitFor(() => expect(pay).toBeEnabled());
    expect(document.querySelector("[data-pay-waits-on]")).toBeNull();
    await waitFor(() => expect(document.querySelector("[data-pay-waits-on]")?.textContent).toBe("The time to pay for this ran out, so Pay is off. The item goes back up for sale soon. Still want it? Buy it again from its page once it's back."),
      { timeout: 4000 });
    expect(pay).toBeDisabled();
  });

  // DEC-122 (fix queue 1203 Q1-05 review 3): one seller, two lines with different times. When line A's pay time ends with
  // the cart open, A leaves the checkout and Pay stays on for line B (declutter_start_checkout leaves A out); the cart
  // re-renders at that moment and is read again, instead of Pay going dead until a refocus.
  // @mutate src/components/declutter/payWindow.ts |   return open.length > 0 ? open : [...lines]; |   return [...lines];
  // @mutate src/components/declutter/payWindow.ts |   useTickAt(lineTimes, onTick); |   useTickAt([], onTick);
  // @mutate src/components/declutter/payWindow.ts |       onTickRef.current?.(); |       void 0;
  it("DEC-122: a line whose pay time ends leaves its seller's checkout and Pay stays on for the line left", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 60_000).toISOString(), pay_until: new Date(Date.now() + 1500).toISOString(),
      order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, source: "buy" };
    const later = new Date(Date.now() + 24 * 3_600_000).toISOString();
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", price_cents: 400, checkout_by: later, pay_until: later, source: "offer" }];
    show(<CartView />);
    const pay = await screen.findByRole("button", { name: /^Pay \$/ });
    await waitFor(() => expect(pay).toBeEnabled());
    expect([...document.querySelectorAll("[data-cart-line]")].map((li) => li.getAttribute("data-cart-item"))).toEqual(["i1", "i2"]);
    const before = pay.textContent;
    const reads = state.cartReads;
    await waitFor(() => expect([...document.querySelectorAll("[data-cart-line]")].map((li) => li.getAttribute("data-cart-item"))).toEqual(["i2"]),
      { timeout: 4000 });
    await waitFor(() => expect(state.cartReads).toBeGreaterThan(reads));
    const after = await screen.findByRole("button", { name: /^Pay \$/ });
    await waitFor(() => expect(after).toBeEnabled());
    expect(after.textContent).not.toBe(before);
    expect(document.querySelector("[data-pay-waits-on]")?.textContent ?? "").not.toContain("The time to pay for this ran out");
  });

  // DEC-122 review 3: line A on an open payment page (pay_until = its hold) next to line B added later. When A's hold
  // ends with the cart open, A drops out at once and Pay comes back for B (start_checkout no longer sees A).
  it("DEC-122: a line whose hold ends with the cart open leaves it then, and Pay works for the other line", async () => {
    const soon = new Date(Date.now() + 1500).toISOString();
    const later = new Date(Date.now() + 24 * 3_600_000).toISOString();
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: soon, pay_until: soon, order_id: "o1", order_status: "awaiting_payment", handover: "pickup", premium_cents: null, total_cents: null, source: "buy" };
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", price_cents: 400, checkout_by: later, pay_until: later, order_id: null, order_status: null, handover: null }];
    show(<CartView />);
    await screen.findByRole("button", { name: /^Pay \$/ });
    expect(document.querySelectorAll("[data-cart-line]")).toHaveLength(2);
    await waitFor(() => expect([...document.querySelectorAll("[data-cart-line]")].map((li) => li.getAttribute("data-cart-item"))).toEqual(["i2"]),
      { timeout: 4000 });
    const pay = await screen.findByRole("button", { name: /^Pay \$/ });
    await waitFor(() => expect(pay).toBeEnabled());
    expect(document.querySelector("[data-pay-waits-on]")?.textContent ?? "").not.toContain("The time to pay for this ran out");
  });

  // DB-5 (owner 2026-10-30): a Buy now line (source "buy") is no strike; a checkout holding an accepted offer keeps it.
  // Audit 11-10 F351 (High): the Buy now hold is "Held for you until …. Not ready? Remove it anytime, no strike."
  // @mutate src/components/declutter/DeclutterReserveSheet.tsx |           : noStrike ? t("dbuy.heldUntil", { by }) |           : false ? t("dbuy.heldUntil", { by })
  // @mutate src/components/declutter/DeclutterReserveSheet.tsx | : noStrike \|\| mixed ? "" : t("dbuy.reservedUnpaid") | : t("dbuy.reservedUnpaid")
  // @mutate src/lib/declutter/buyNowHold.ts |   return lines.length > 0 && lines.every((l) => l.price_cents === 0 \|\| l.source === "buy"); |   return lines.length > 0;
  // @mutate src/components/declutter/DeclutterTradeViews.tsx | allFree={allFree} lines={lines} timeLeft= | allFree={allFree} lines={[]} timeLeft=
  it("DB-5: a Buy now checkout says No strike; one with an accepted offer still warns of the strike", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20.5 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null,
      total_cents: null, source: "buy" };
    state.cart = [line];
    const first = show(<CartView />);
    await waitFor(() => expect(document.querySelector("[data-cart-hold]")).not.toBeNull());
    const hold = document.querySelector("[data-cart-hold]") as HTMLElement;
    expect(hold.textContent).toMatch(/Held for you until .+\. Not ready\? Remove it anytime, no strike\.$/);
    expect(hold.textContent).not.toMatch(/you get a strike|goes back up|Reserved for you, not paid yet/);
    first.unmount();
    // DEC-142: the Buy now line has no strike at its own deadline; only the offer line does.
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", source: "offer" }];
    show(<CartView />);
    await waitFor(() => expect(document.querySelector("[data-cart-hold]")?.textContent).toMatch(/Lamp is held for you until .+\. Not ready\? Remove it anytime, no strike\. Check out Rug by .+\. If you don't, you get a strike and it goes back up for sale\. 3 strikes pause buying and selling until one goes away\.$/));
  });

  // DB-5: Buy now lands on /declutter?tab=buying&checkout=<seller>; that seller's checkout is scrolled into view.
  // @mutate src/components/declutter/DeclutterReserveSheet.tsx |   const focused = params.get("checkout") === sellerId; |   const focused = params.get("checkout") !== null;
  // @mutate src/components/declutter/DeclutterReserveSheet.tsx |     if (focused) ref.current |     if (false) ref.current
  it("DB-5: ?checkout=<seller> scrolls to that seller's checkout, not another's", async () => {
    const seen: string[] = [];
    const had = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: HTMLElement) { seen.push(this.dataset.checkoutSeller ?? ""); };
    try {
      const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
        checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null,
        total_cents: null, source: "buy" };
      state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", seller_id: "s3" }];
      show(<CartView />, "/declutter?tab=buying&checkout=s3");
      await waitFor(() => expect(seen).toEqual(["s3"]));
      expect(document.querySelectorAll("[data-checkout-seller]")).toHaveLength(2);
    } finally {
      Element.prototype.scrollIntoView = had;
    }
  });

  it("cart: one checkout per seller, the items, the service fee line (owner 11-07), delivery later, and a Pay button for the total (rows 22, 24, 38)", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", price_cents: 400 }];
    show(<CartView />);
    expect(await screen.findByText("One checkout for 2 items")).toBeInTheDocument();
    expect(screen.getByText("$7.00")).toBeInTheDocument();
    expect(screen.getByText("$1.05")).toBeInTheDocument();
    expect(screen.getByText("$8.05")).toBeInTheDocument();
    // Board 30: the breakdown ends in the Total = the real checkout total, the seller keeps the whole item price,
    // and no vendor is named (spec §1.7).
    // @mutate src/components/declutter/DeclutterCheckoutSummary.tsx |           {exact(payCents)} |           {exact(itemsCents)}
    const bill = document.querySelector("[data-checkout-breakdown]")!;
    expect(bill.textContent).toMatch(/Total\$8\.05/);
    // Q2352: an account that already paid the setup fee is never shown it.
    expect(document.querySelector("[data-checkout-setup-fee]")).toBeNull();
    // Board 161: two items, one checkout, ONE service fee. Owner 11-07 ~5:10 PM (Vinted review, Declutter only): every
    // line shown, the service fee named "Service fee" with its amount, pickup Free, then the Total. FTUD-235: no
    // "Sales tax $0.00" row (no sales tax is charged on Declutter).
    // @mutate src/components/declutter/DeclutterCheckoutSummary.tsx |       {taxCents > 0 && <Line | {taxCents >= 0 && <Line
    expect(bill.textContent).toMatch(/^Seller's price \(2 items\)\$7\.00Service fee\$1\.05PickupFreeTotal\$8\.05$/);
    // Lead 2026-10-28: the card says it once, the heading the checkout, the line what the items share.
    // @mutate src/lib/i18n/enDeclBuy.ts | "dbuy.card.paidShared": "From the same seller: one pickup, one payment.", | "dbuy.card.paidShared": "One checkout, one pickup, one payment.",
    expect(screen.getByText("From the same seller: one pickup, one payment.")).toBeInTheDocument();
    const card = screen.getByRole("region", { name: "Checkout 1" });
    expect((card.textContent ?? "").match(/checkout/gi)?.length ?? 0).toBeLessThanOrEqual(2);
    const note = document.querySelector("[data-checkout-note]")!;
    // The real payout rule (declutter_handover_sweep, read live 2026-10-20): handover done, or 24 h after the slot
    // unless a problem is open.
    // Area 05 #7 (11-18): the plainer words, the same rule.
    // @mutate src/lib/i18n/enDeclBuy.ts | If you don't tap it, they're paid about 48 hours after the seller says you have it." | Then the seller is paid once you have your items."
    // FTUD-233 / SELL-03: porch (the first way) finishes 24 h after the later of the pickup time and the porch photo, and
    // the sale is final (paid) 24 h after that: about 48 hours.
    expect(note.textContent).toMatch(/The seller gets the full \$7\. After you tap I got it, you have 24 hours to report a problem\. Then the seller is paid\. If you don't tap it, they're paid about 48 hours after your pickup time and the porch photo\./); // SELL-03: 24 h to finish + 24 h final
    // DBU-11 review: once it is out the server refuses the buyer another day, so the porch promise says until when.
    // @mutate src/components/declutter/DeclutterPayForSeller.tsx | chosen === "porch" ? "dbuy.co.noCancelMovePorch" : | chosen === "never" ? "dbuy.co.noCancelMovePorch" :
    expect(note.textContent).toContain("After you pay you can't cancel, but you can move the pickup once, before it's put out.");
    // Owner: no codes or QR for Declutter pickup.
    expect(document.body.textContent).not.toMatch(/\bcode\b|QR/i);
    // Never the false promise the money review found (the sweep can pay the seller with no buyer step).
    expect(document.body.textContent).not.toMatch(/until you have your items/);
    expect(document.body.textContent).not.toMatch(/Stripe/);
    // Declutter is not open for this member (the switch reads false): no Helpr delivery to choose.
    expect(screen.queryByLabelText(/Helpr delivery/)).toBeNull();
    expect(screen.queryByText(/next test round/)).toBeNull();
    // Row 101: porch is listed first and already chosen; no tap needed.
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(["porch", "pickup_home"]);
    expect(screen.getByLabelText(/Porch pickup/)).toBeChecked();
    // Pay waits for the seller's porch places to answer (D-NEW14).
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $8.05" }));
    await waitFor(() => expect(state.paid).toEqual([{ sellerId: "s2", handover: "porch" }]));
    expect(state.opened).toEqual(["https://checkout.stripe.test/pay"]);
  });

  // Q2709 packet 17 (lead 11-04): Pay moved onto the shared Button; a second tap while the pay request is out must not
  // start a second checkout. Pay turns off ("Opening…") the moment it is tapped.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx | disabled={held \|\| opening \|\| !!tradeFirst \|\| !!discountWait \|\| offered.length === 0 | disabled={held \|\| !!tradeFirst \|\| !!discountWait \|\| offered.length === 0
  it("a double tap on Pay starts one checkout, not two", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", price_cents: 400 }];
    show(<CartView />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    const pay = screen.getByRole("button", { name: "Pay $8.05" });
    fireEvent.click(pay);
    fireEvent.click(pay);
    expect(pay).toBeDisabled();
    await waitFor(() => expect(state.opened).toEqual(["https://checkout.stripe.test/pay"]));
    expect(state.paid).toEqual([{ sellerId: "s2", handover: "porch" }]);
  });

  // Phase W (owner 11-27: "checkout should never leave the app/site"): with the switch on, the website asks for an
  // embedded page; an embedded answer opens our own sheet (never openExternalUrl), and closing it unpaid frees Pay.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |               gift?.id ?? null, asksForEmbeddedCheckout(embeddedOn)); |               gift?.id ?? null, false);
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |     {checkoutPage.sheet} |     {null}
  it("phase W: Pay asks for an embedded page while the switch is on, and an embedded answer opens our own sheet", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", price_cents: 400 }];
    state.embeddedOn = true;
    state.embeddedAnswer = true;
    show(<CartView />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $8.05" }));
    const sheet = await screen.findByTestId("embedded-sheet");
    expect(sheet.getAttribute("data-secret")).toBe("cs_test_e_secret_1");
    expect(sheet.getAttribute("data-key")).toBe("pk_test_1");
    expect(state.embeddedAsked).toEqual([true]);
    expect(state.opened).toEqual([]);
    expect(screen.getByRole("button", { name: "Opening…" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Close payment" }));
    expect(state.sheetsClosed).toBe(1);
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    expect(screen.queryByTestId("embedded-sheet")).toBeNull();
  });

  // lh-silent-failure review 11-27: an answer with neither paid nor a page we can show is an error, never "paid".
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |             if (res.paid) { |             if (res.paid \|\| !res.page) {
  it("phase W: an answer with no page and not paid says the payment page could not open, never 'already paid'", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", price_cents: 400 }];
    state.noPage = true;
    const { toast } = await import("sonner");
    show(<CartView />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $8.05" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The payment page isn't available right now. Please try again. Nothing was charged."));
    expect(toast).not.toHaveBeenCalledWith("This order is already paid.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
  });

  it("phase W: with the switch off, Pay asks for nothing new and the hosted page opens as before", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", price_cents: 400 }];
    show(<CartView />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $8.05" }));
    await waitFor(() => expect(state.opened).toEqual(["https://checkout.stripe.test/pay"]));
    expect(state.embeddedAsked).toEqual([false]);
    expect(screen.queryByTestId("embedded-sheet")).toBeNull();
  });

  // Owner 2026-11-01 (checkout screenshot): the seller's pickup places sat after Helpr delivery in a box of their own.
  // They go UNDER the chosen way that uses them: porch pickup (the default), a door pickup or Helpr delivery.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |               {needsPlace && ( |               {false && (
  it("the pickup places sit under Porch pickup, inside its option, while it is chosen", async () => {
    state.sellerPlaces = [
      { id: "p1", label: null, area: "New Iberia", weekdays: [6], chosen: false },
      { id: "p2", label: null, area: "Delcambre", weekdays: [0], chosen: false },
    ];
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [line];
    show(<CartView />);
    await screen.findAllByRole("radio");
    expect(screen.getByLabelText(/Porch pickup/)).toBeChecked();
    const porch = document.querySelector('[data-handover-option="porch"]') as HTMLElement;
    await waitFor(() => expect(within(porch).getByText(/New Iberia/)).toBeInTheDocument());
    expect(within(porch).getByText(/Delcambre/)).toBeInTheDocument();
    expect(document.querySelectorAll("[data-places-under]")).toHaveLength(1);
    // A door pickup is at the chosen place too (LEAD-PLACE-TIMES): they move under that way instead.
    fireEvent.click(screen.getByLabelText(/Meet at the seller's home/));
    await waitFor(() => {
      expect(porch.querySelector("[data-places-under]")).toBeNull();
      expect(document.querySelector('[data-handover-option="pickup_home"] [data-places-under]')).toBeInTheDocument();
    });
  });

  it("B110: porch pickup picks a 2-hour window before paying; Pay waits on it and checkout sends it", async () => {
    // Every day 9 AM-5 PM: the chips are the porch windows, and a door pickup switches to 30-minute times.
    state.pickupWindows = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "09:00", ends: "17:00" }));
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [line];
    show(<CartView />);
    await screen.findAllByRole("radio");
    const porch = document.querySelector('[data-handover-option="porch"]') as HTMLElement;
    await waitFor(() => expect(within(porch).getByText("When you'll pick it up")).toBeInTheDocument());
    const times = within(porch).getByRole("radiogroup", { name: /Pickup time on/ });
    expect(within(times).getAllByRole("radio").every((b) => /^\d{1,2}(:\d\d)?( [AP]M)?–\d{1,2}(:\d\d)? [AP]M$/.test(b.textContent ?? ""))).toBe(true);
    const pay = screen.getByRole("button", { name: /^Pay / });
    expect(pay).toBeDisabled();
    expect(screen.getByText("Choose a pickup day and time above to pay.")).toBeInTheDocument();
    fireEvent.click(within(times).getAllByRole("radio")[0]);
    await waitFor(() => expect(pay).toBeEnabled());
    fireEvent.click(pay);
    await waitFor(() => expect(state.paid).toHaveLength(1));
    expect(state.paid[0]).toMatchObject({ sellerId: "s2", handover: "porch" });
    expect(typeof (state.paid[0] as { slot?: string }).slot).toBe("string");
    // A door pickup: exact half-hour times, nested under that option.
    fireEvent.click(screen.getByLabelText(/Meet at the seller's home/));
    const home = document.querySelector('[data-handover-option="pickup_home"]') as HTMLElement;
    await waitFor(() => expect(within(home).getByText("When you'll pick it up")).toBeInTheDocument());
    expect(within(within(home).getByRole("radiogroup", { name: /Pickup time on/ })).getAllByRole("radio")[0].textContent).toMatch(/^\d{1,2}:\d\d [AP]M$/);
  });

  // F361/F352 (audit 11-10): the phone's sticky Pay box floated over the porch choices and the bill while it still
  // said "Choose a pickup day and time above to pay." While Pay waits it stays in place; it sticks once it can be pressed.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx | className={`${payWaitsOn ? "" : "max-lg:sticky | className={`${"" ? "" : "max-lg:sticky
  it("F361: the phone Pay box does not float over the choices while Pay still waits on one", async () => {
    state.pickupWindows = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "09:00", ends: "17:00" }));
    state.cart = [{ line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true }];
    show(<CartView />);
    await screen.findAllByRole("radio");
    const porch = document.querySelector('[data-handover-option="porch"]') as HTMLElement;
    await waitFor(() => expect(within(porch).getByText("When you'll pick it up")).toBeInTheDocument());
    const pay = screen.getByRole("button", { name: /^Pay / });
    const bar = document.querySelector("[data-pay-bar]") as HTMLElement;
    expect(bar.contains(pay)).toBe(true);
    expect(screen.getByText("Choose a pickup day and time above to pay.")).toBeInTheDocument();
    expect(bar.className.split(/\s+/)).not.toContain("max-lg:sticky");
    // DEC-218: not pinned yet, so the page is not marked and the Online chip may show.
    expect(document.documentElement.dataset.ownBottomBar).toBeUndefined();
    fireEvent.click(within(within(porch).getByRole("radiogroup", { name: /Pickup time on/ })).getAllByRole("radio")[0]);
    await waitFor(() => expect(pay).toBeEnabled());
    expect(bar.className.split(/\s+/)).toEqual(expect.arrayContaining(["max-lg:sticky", "max-lg:bottom-0"]));
  });

  // B112 (B110 leftover 2): a porch pickup with no place of its own offers only the seller's porch days, so Pay never
  // carries a day the server refuses ("Pick a time inside the seller's pickup times"). A door pickup keeps every day.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |     : porchNoPlace ? onPorchDays(sellerTimes.data ?? [], porchDays.data) : (sellerTimes.data ?? [])) |     : (sellerTimes.data ?? []))
  // @mutate src/lib/declutter/porchDays.ts |   return days ? windows.filter((w) => days.includes(w.weekday)) : [...windows]; |   return [...windows];
  it("B112: porch chips keep to the seller's porch days when no porch place is chosen", async () => {
    state.pickupWindows = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "09:00", ends: "17:00" }));
    state.porchDays = [6];
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [line];
    show(<CartView />);
    await screen.findAllByRole("radio");
    const porch = document.querySelector('[data-handover-option="porch"]') as HTMLElement;
    await waitFor(() => expect(within(porch).getByRole("radiogroup", { name: "Pickup day" })).toBeInTheDocument());
    const dayChips = () => within(within(porch).getByRole("radiogroup", { name: "Pickup day" })).getAllByRole("radio").map((b) => b.textContent ?? "");
    await waitFor(() => expect(dayChips().every((d) => d.startsWith("Sat"))).toBe(true));
    expect(dayChips().length).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText(/Meet at the seller's home/));
    const home = document.querySelector('[data-handover-option="pickup_home"]') as HTMLElement;
    await waitFor(() => expect(within(home).getByRole("radiogroup", { name: "Pickup day" })).toBeInTheDocument());
    expect(within(within(home).getByRole("radiogroup", { name: "Pickup day" })).getAllByRole("radio").length).toBeGreaterThan(3);
  });

  // A3-53 (audit 11-01): the delivery price list marks the size this checkout is priced at BEFORE any quote: the
  // largest of its items, as the server prices it (xl, else large, else small).
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |                   <DeliveryPriceList quote={liveQuote} size={checkoutSize.data ?? null} /> |                   <DeliveryPriceList quote={liveQuote} />
  // @mutate src/lib/declutter/checkoutSize.ts |   if (sizes.includes("xl")) return "xl"; |   if (false) return "xl";
  it("A3-53: before any quote, the delivery list marks the checkout's largest size", async () => {
    state.deliveryOn = true;
    const at = new Date(Date.now() + 20 * 3_600_000).toISOString();
    const base = { my_side: "buyer", seller_id: "s2", status: "in_cart", checkout_by: at, order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [{ ...base, line_id: "l1", item_id: "i1", item_title: "Lamp", price_cents: 300 }, { ...base, line_id: "l2", item_id: "i2", item_title: "Wardrobe", price_cents: 900 }];
    state.sizes = { i1: "small", i2: "xl" };
    show(<CartView />);
    fireEvent.click(await screen.findByLabelText(/Helpr delivery/));
    await waitFor(() => expect(document.querySelector("[data-delivery-size][aria-current='true']")?.getAttribute("data-delivery-size")).toBe("xl"));
    expect(document.querySelectorAll("[data-delivery-size][aria-current='true']").length).toBe(1);
    expect(document.querySelector("[data-delivery-total]")).toBeNull();
    state.deliveryOn = false;
  });

  it("FTUD-64: the Helpr delivery card shows the flat $5 or $50 at once, before any address", async () => {
    state.deliveryOn = true;
    const at = new Date(Date.now() + 20 * 3_600_000).toISOString();
    const base = { my_side: "buyer", seller_id: "s2", status: "in_cart", checkout_by: at, order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [{ ...base, line_id: "l1", item_id: "i1", item_title: "Lamp", price_cents: 300 }, { ...base, line_id: "l2", item_id: "i2", item_title: "Wardrobe", price_cents: 900 }];
    state.sizes = { i1: "small", i2: "xl" };
    show(<CartView />);
    // @mutate src/components/declutter/DeclutterPayForSeller.tsx | : checkoutSize.data ? <span data-delivery-flat-price=""> | : false ? <span data-delivery-flat-price="">
    await waitFor(() => expect(document.querySelector("[data-handover-option='delivery'] [data-delivery-flat-price]")?.textContent).toBe("$50"));
    expect(document.querySelector("[data-handover-option='delivery']")!.textContent).not.toMatch(/Get a price/);
    expect(state.quotes).toEqual([]);
    state.deliveryOn = false;
  });

  it("slice 5: Helpr delivery is offered, priced by the server for the typed address, and Pay carries the delivery fee", async () => {
    state.deliveryOn = true;
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [line];
    show(<CartView />);
    const radios = await screen.findAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(["porch", "pickup_home", "delivery"]);
    expect(screen.getByLabelText(/Porch pickup/)).toBeChecked();
    fireEvent.click(screen.getByLabelText(/Helpr delivery/));
    // No price yet: Pay waits for the server's quote.
    // @mutate src/components/declutter/DeclutterPayForSeller.tsx | : opening ? t("dbuy.co.opening") : delivering && !liveQuote ? t("dbuy.co.deliveryFirst") | : opening ? t("dbuy.co.opening") : false ? t("dbuy.co.deliveryFirst")
    expect(screen.getByRole("button", { name: "Add your address first" })).toBeDisabled(); // area 05 #19
    // ...and the bill says the total is not complete yet (money review #4).
    // @mutate src/components/declutter/DeclutterCheckoutSummary.tsx |           {unpriced && <span | {false && <span
    expect(document.querySelector("[data-checkout-breakdown]")!.textContent).toMatch(/Total\$3\.85\+ delivery/);
    fireEvent.change(screen.getByLabelText(/Deliver to/), { target: { value: "900 Far Rd, Baker, LA" } });
    fireEvent.click(screen.getByRole("button", { name: "Use this address" }));
    // Owner 2026-11-01: the price list by size, then the priced total under it (DeliveryPriceList).
    expect(await screen.findByText(/^Delivery: \$40$/)).toBeInTheDocument();
    // The quote joins the bill as its own line: $3 item + $0.85 service fee + $40 delivery, $43.85 in all.
    // @mutate src/components/declutter/DeclutterPayForSeller.tsx |         wayCents={delivering ? liveQuote?.delivery_cents ?? null : | wayCents={delivering ? null :
    const bill = document.querySelector("[data-checkout-breakdown]")!;
    expect(bill.textContent).toMatch(/Service fee\$0\.85Helpr delivery\$40\.00/);
    expect(bill.textContent).toMatch(/Total\$43\.85/);
    expect(state.quotes).toEqual([{ sellerId: "s2", address: "900 Far Rd, Baker, LA" }]);
    fireEvent.click(screen.getByRole("button", { name: "Pay $43.85" }));
    await waitFor(() => expect(state.paid).toEqual([{ sellerId: "s2", handover: "delivery" }]));
    state.deliveryOn = false;
  });

  // Q1930 (lead re-review 11-04): the price frozen at Pay can differ
  //  from the one shown, up or down. Pay carries the shown price; the server refuses a different one
  // (delivery_rate_changed) and the screen prices it again before the buyer taps Pay again.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |               if (delivering && (err as { message?: string } \| null)?.message === "delivery_rate_changed") priceIt.mutate(undefined); | ;
  for (const [dir, now, pay] of [["higher", 5200, "Pay $55.85"], ["lower", 3000, "Pay $33.85"]] as const) {
    it(`Q1930: a Helpr delivery price that moved ${dir} since the quote is refused at Pay, priced again, then paid at the new price`, async () => {
      state.deliveryOn = true;
      const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
        checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
      state.cart = [line];
      show(<CartView />);
      fireEvent.click(await screen.findByLabelText(/Helpr delivery/));
      fireEvent.change(screen.getByLabelText(/Deliver to/), { target: { value: "900 Far Rd, Baker, LA" } });
      fireEvent.click(screen.getByRole("button", { name: "Use this address" }));
      await screen.findByRole("button", { name: "Pay $43.85" });
      // The server now prices it differently (a larger size, a new price).
      state.serverDeliveryCents = now;
      state.quoteCents = now;
      fireEvent.click(screen.getByRole("button", { name: "Pay $43.85" }));
      expect(await screen.findByRole("button", { name: pay })).toBeInTheDocument();
      expect(state.payRates).toEqual([4000]);
      expect(state.quotes).toHaveLength(2);
      expect(state.paid).toEqual([]);
      fireEvent.click(screen.getByRole("button", { name: pay }));
      await waitFor(() => expect(state.paid).toEqual([{ sellerId: "s2", handover: "delivery" }]));
      expect(state.payRates).toEqual([4000, now]);
      state.deliveryOn = false;
    });
  }

  // BUY-9 (buying audit 10-30 #9): "Deliver to" was typed from nothing on every order. The buyer's newest drop-off
  // (their own rows only) fills it once; it is asked only when a way that delivers is chosen, and never over typing.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |     if (!addressTouched && lastDropoff.data && address === "") setAddress(lastDropoff.data); |     void 0;
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |     enabled: !!me?.id && (delivering \|\| sellerDelivering), staleTime: 5 * 60_000 }); |     enabled: !!me?.id, staleTime: 5 * 60_000 });
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx | onTyped={(a) => { setAddressTouched(true); setAddress(a); setQuote(null); }}\n                    onPicked | onTyped={(a) => { setAddress(a); setQuote(null); }}\n                    onPicked
  it("BUY-9: Helpr delivery's Deliver to starts with the buyer's last drop-off, read only once delivery is chosen", async () => {
    state.deliveryOn = true;
    state.lastDropoff = "12 Oak St, Baton Rouge, LA";
    state.me = "b1";
    state.cart = [{ line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true }];
    show(<CartView />);
    expect(await screen.findByLabelText(/Porch pickup/)).toBeChecked();
    await new Promise((r) => setTimeout(r, 50));
    expect(state.lastDropoffReads).toBe(0);
    fireEvent.click(screen.getByLabelText(/Helpr delivery/));
    await waitFor(() => expect((screen.getByLabelText(/^Deliver to/) as HTMLInputElement).value).toBe("12 Oak St, Baton Rouge, LA"));
    fireEvent.click(screen.getByRole("button", { name: "Use this address" }));
    await waitFor(() => expect(state.quotes).toEqual([{ sellerId: "s2", address: "12 Oak St, Baton Rouge, LA" }]));
    state.deliveryOn = false;
  });

  it("BUY-9: what the buyer types is never replaced, even emptied", async () => {
    state.deliveryOn = true;
    state.lastDropoff = "12 Oak St, Baton Rouge, LA";
    state.me = "b1";
    state.cart = [{ line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true }];
    show(<CartView />);
    fireEvent.click(await screen.findByLabelText(/Helpr delivery/));
    const box = () => screen.getByLabelText(/^Deliver to/) as HTMLInputElement;
    await waitFor(() => expect(box().value).toBe("12 Oak St, Baton Rouge, LA"));
    fireEvent.change(box(), { target: { value: "" } });
    await new Promise((r) => setTimeout(r, 50));
    expect(box().value).toBe("");
    state.deliveryOn = false;
  });

  // Owner 2026-10-28: checkout offers only the ways the seller ticked for EVERY item in it (20261028235247;
  // the server refuses the rest with handover_not_offered).
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |     ...(sdState !== "hidden" ? ["seller_delivery" as const] : [])] as Handover[]).filter((h) => wayAllowed(ways, h)); |     ...(sdState !== "hidden" ? ["seller_delivery" as const] : [])] as Handover[]);
  // DC-4 (owner 2026-10-29): Helpr delivery is offered on a paid checkout whatever was ticked.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |   const ticked: Handover[] = deliveryOpen && wayAllowed(ways, "delivery", true) ? [...order, "delivery"] : order; |   const ticked: Handover[] = deliveryOpen && wayAllowed(ways, "delivery") ? [...order, "delivery"] : order;
  // @mutate src/lib/declutter/handovers.ts |   return (paid && way === "delivery") \|\| ways === null \|\| ways.includes(way); |   return ways === null \|\| ways.includes(way);
  it("the seller's ticked ways: only those every item allows are offered (Helpr delivery always), and none shared says so", async () => {
    state.deliveryOn = true;
    const base = { my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart", checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(),
      order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [{ ...base, line_id: "l1", item_id: "i1", item_title: "Lamp", handovers: ["porch", "delivery"] }];
    const first = show(<CartView />);
    let radios = await screen.findAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(["porch", "delivery"]);
    first.unmount();
    // DC-4: a porch-only listing still offers Helpr delivery (the buyer can always choose it for what they buy).
    state.cart = [{ ...base, line_id: "l1", item_id: "i1", item_title: "Lamp", handovers: ["porch"] }];
    const porchOnly = show(<CartView />);
    radios = await screen.findAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(["porch", "delivery"]);
    porchOnly.unmount();
    // Two items: only the ways both allow.
    state.cart = [
      { ...base, line_id: "l1", item_id: "i1", item_title: "Lamp", handovers: ["porch", "delivery"] },
      { ...base, line_id: "l2", item_id: "i2", item_title: "Rug", handovers: ["delivery"], porch_ok: false },
    ];
    const second = show(<CartView />);
    radios = await screen.findAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(["delivery"]);
    second.unmount();
    // Nothing shared: no fallback to the seller's door (owner 2026-10-28, Q2462 #3730): no way, no Pay, and
    // "Message the seller" opens the handover chat (?talk=<id>). Only while Helpr delivery itself is not open to
    // this buyer (its switch): when it is, it is always shared (DC-4).
    state.deliveryOn = false;
    // @mutate src/lib/declutter/handovers.ts |   return sets.reduce((acc, s) => acc.filter((w) => s.includes(w)));\n} |   const shared = sets.reduce((acc, s) => acc.filter((w) => s.includes(w)));\n  return shared.length > 0 ? shared : null;\n}
    // @mutate src/components/declutter/DeclutterPayForSeller.tsx |         {offered.length === 0 && <NoWayWorks sellerId={sellerId} />} |
    state.cart = [
      { ...base, line_id: "l1", item_id: "i1", item_title: "Lamp", handovers: ["porch"] },
      { ...base, line_id: "l2", item_id: "i2", item_title: "Rug", handovers: ["delivery"], porch_ok: false },
    ];
    const third = show(<CartView />);
    fireEvent.click(await screen.findByRole("button", { name: "Message the seller" }));
    await waitFor(() => expect(state.talksOpened).toEqual(["s2"]));
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /^Pay/ })).toBeDisabled();
    third.unmount();
    // Only a way not open to this buyer (a meetup with no spot near) and no porch: the same, never the home.
    state.talksOpened = [];
    state.cart = [{ ...base, line_id: "l1", item_id: "i1", item_title: "Lamp", handovers: ["meetup"], porch_ok: false }];
    show(<CartView />);
    expect(await screen.findByRole("button", { name: "Message the seller" })).toBeInTheDocument();
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(document.querySelector("[data-home-fallback]")).toBeNull();
    state.deliveryOn = false;
  });

  it("Q2425: a safe meetup spot is offered only when one is near; Pay waits for a spot; checkout sends 'meetup'", async () => {
    state.deliveryOn = true;
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [line];
    state.spots = [
      { id: "sp1", name: "BRPD Safe Exchange Zone", address: "9000 Airline Hwy, Baton Rouge", parish: "East Baton Rouge", kind: "police", note: "Lit lot, cameras", miles: 0.9, chosen: false },
      { id: "sp2", name: "Busy grocery lot", address: "1 Main St, Baton Rouge", parish: "East Baton Rouge", kind: "store", note: null, miles: 2.4, chosen: false },
    ];
    show(<CartView />);
    await waitFor(async () => expect((await screen.findAllByRole("radio")).map((r) => (r as HTMLInputElement).value)).toEqual(["porch", "pickup_home", "meetup", "delivery"]));
    fireEvent.click(screen.getByLabelText(/Meet at a safe spot/));
    expect(screen.getByText("BRPD Safe Exchange Zone")).toBeInTheDocument();
    // @mutate src/components/declutter/DeclutterPayForSeller.tsx |   const meetupReady = !meetingUp \|\| spotsNear.some((s) => s.chosen); |   const meetupReady = true;
    expect(screen.getByRole("button", { name: "Pay $3.85" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/BRPD Safe Exchange Zone/));
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $3.85" })).toBeEnabled());
    expect(state.chosenSpots).toEqual(["sp1"]);
    fireEvent.click(screen.getByRole("button", { name: "Pay $3.85" }));
    await waitFor(() => expect(state.paid).toEqual([{ sellerId: "s2", handover: "meetup" }]));
    state.deliveryOn = false;
  });

  // Audit 1030 DB-15: a seller who allows only a safe spot and Helpr delivery. The spots load after the first render,
  // when Helpr delivery was the only way, and useState(offered[0]) froze it as the pick (Pay disabled until a quote).
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |   const chosen = picked && offered.includes(picked) ? picked : offered[0]; |   const [frozen] = useState(offered[0]); const chosen = picked && offered.includes(picked) ? picked : frozen;
  it("DB-15: nothing the buyer tapped is preselected from before the ways loaded; the first way offered once they have", async () => {
    state.deliveryOn = true;
    state.cart = [{ line_id: "l1", item_id: "i1", item_title: "Mug", my_side: "buyer", seller_id: "s2", price_cents: 2800, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null,
      total_cents: null, porch_ok: false, handovers: ["meetup", "delivery"] }];
    state.spots = [{ id: "sp1", name: "BRPD Safe Exchange Zone", address: "9000 Airline Hwy, Baton Rouge", parish: "East Baton Rouge", kind: "police", note: null, miles: 0.9, chosen: false }];
    show(<CartView />);
    const ways = async () => (await screen.findAllByRole("radio")).map((r) => r as HTMLInputElement).filter((r) => r.name.startsWith("handover-")).map((r) => r.value);
    await waitFor(async () => expect(await ways()).toEqual(["meetup", "delivery"]));
    await waitFor(() => expect((screen.getByLabelText(/Meet at a safe spot/) as HTMLInputElement).checked).toBe(true));
    expect((screen.getByLabelText(/Helpr delivery/) as HTMLInputElement).checked).toBe(false);
    // A tap is kept.
    fireEvent.click(screen.getByLabelText(/Helpr delivery/));
    expect((screen.getByLabelText(/Helpr delivery/) as HTMLInputElement).checked).toBe(true);
    // A tapped way the cart no longer offers falls back to the first way offered now: the spots go, after a meetup tap.
    fireEvent.click(screen.getByLabelText(/Meet at a safe spot/));
    state.spots = [];
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await waitFor(async () => expect(await ways()).toEqual(["delivery"]));
    expect((screen.getByLabelText(/Helpr delivery/) as HTMLInputElement).checked).toBe(true);
    focusManager.setFocused(undefined);
    state.deliveryOn = false;
  });

  it("Q2427: two paid items with a bundle discount: the bill shows it and the total is after it; the seller keeps the discounted price", async () => {
    const mk = (id: string, price: number) => ({ line_id: id, item_id: `i-${id}`, item_title: `Lamp ${id}`, my_side: "buyer", seller_id: "s2", price_cents: price,
      status: "in_cart", checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null,
      premium_cents: null, total_cents: null, porch_ok: true });
    state.cart = [mk("l1", 4000), mk("l2", 2500)];
    state.bundleOff = 650;
    show(<CartView />);
    // @mutate src/components/declutter/useBundleDiscount.ts | totalCents: checkoutAmounts([itemsCents - discountCents]).totalCents | totalCents: checkoutAmounts([itemsCents]).totalCents
    const bill = await screen.findByText("Bundle discount");
    const rows = bill.closest("[data-checkout-breakdown]")!.textContent!;
    expect(rows).toMatch(/Seller's price \(2 items\)\$65\.00/);
    expect(rows).toMatch(/Bundle discount−\$6\.50/);
    // $58.50 after the discount, plus the fee on $58.50 (5% + 70¢ = $3.63): $62.13.
    expect(rows).toMatch(/Service fee\$3\.63/);
    expect(rows).toMatch(/Total\$62\.13/);
    expect(document.querySelector("[data-checkout-note]")!.textContent).toMatch(/gets the full \$58\.50/);
  });

  it("Q2427: one paid item: no preview asked, no discount row", async () => {
    state.cart = [{ line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 4000, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true }];
    state.bundleOff = 650;
    show(<CartView />);
    await screen.findByRole("button", { name: /^Pay / });
    // @mutate src/components/declutter/useBundleDiscount.ts |     enabled: paidCount >= 2,\n  });\n  const discountCents | enabled: true,\n  });\n  const discountCents
    await new Promise((r) => setTimeout(r, 50));
    expect(state.previewCalls).toBe(0);
    expect(screen.queryByText("Bundle discount")).toBeNull();
  });

  it("Q2425: no spot near, no meetup choice", async () => {
    state.deliveryOn = true;
    state.cart = [{ line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true }];
    show(<CartView />);
    const radios = await screen.findAllByRole("radio");
    // @mutate src/components/declutter/DeclutterPayForSeller.tsx | ...(spotsNear.length > 0 ? ["meetup" as const] : []), | "meetup" as const,
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(["porch", "pickup_home", "delivery"]);
    state.deliveryOn = false;
  });

  it("seller delivery (20261027153244): after pickup at the home, with the seller's rate, a time and the door choice; the total counts the rate, no fee line", async () => {
    state.sellerDeliveryOn = true;
    const slots = ["2026-11-03T15:00:00.000Z", "2026-11-03T16:00:00.000Z", "2026-11-04T15:00:00.000Z"];
    state.sdOffer = { available: true, reason: null, rate_cents: 2000, radius_miles: 10, dropoff_area: "Mid-City", slot_minutes: 60, slots, held_slot: null };
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [line];
    show(<CartView />);
    await screen.findByLabelText(/Seller delivers/);
    const radios = screen.getAllByRole("radio").filter((r) => r.tagName === "INPUT");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(["porch", "pickup_home", "seller_delivery"]);
    // BUY-14: "Porch pickup" as on the item page, its line names the other safe place.
    expect(screen.getByLabelText(/^Porch pickup/)).toBeChecked();
    expect(screen.getByText(/porch or another safe place/)).toBeInTheDocument();
    expect(screen.queryByText("Porch or safe place")).toBeNull();
    fireEvent.click(screen.getByLabelText(/Seller delivers/));
    // DB-9: the address is typed and checked in this checkout first (see the DB-9 tests below).
    fireEvent.change(screen.getByLabelText(/^Deliver to/), { target: { value: "12 Oak St, Baton Rouge" } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    // Pay waits for a time AND the door choice.
    fireEvent.click((await screen.findAllByRole("radio", { name: /AM|PM/ }))[0]);
    // $3 item + $20 rate: the server's premium is 5% of $23 + 70c = $1.85: the Service fee line (owner 11-07), $24.85 in all.
    expect(screen.getByRole("button", { name: "Pay $24.85" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /Leave it at my door/ }));
    const bill = document.querySelector("[data-checkout-breakdown]")!;
    expect(bill.textContent).toMatch(/^Seller's price\$3\.00Service fee\$1\.85Seller delivery\$20\.00Total\$24\.85$/);
    fireEvent.click(screen.getByRole("button", { name: "Pay $24.85" }));
    await waitFor(() => expect(state.paid).toEqual([{ sellerId: "s2", handover: "seller_delivery", slot: slots[0], handoff: "leave" }]));
  });

  // Shipping S3 checkout (B131, Q2259): "Ship it to me" only while declutter_shipping is on and every item has a parcel;
  // the buyer's Louisiana address gets ship-rates' options (cheapest pre-picked); You pay = items + f1_ship fee + postage;
  // Pay sends the picked quote's id.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |     enabled: shipOn && itemIds.length > 0, staleTime: 60_000 }); |     enabled: itemIds.length > 0, staleTime: 60_000 });
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |   if (shipOn && canShip.data === true) ticked.push("ship"); |   if (shipOn) ticked.push("ship");
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |   const payCents = (shipRate !== null ? netItemsCents + buyerFeeCentsShip(netItemsCents, shipRate) + shipRate | const payCents = (shipRate !== null ? netItemsCents + shipRate
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx | sellerDelivering ? sdRate : delivering ? liveQuote?.delivery_cents ?? null : null, shipping ? shipQuote?.quote_id ?? null : null,\n              gift?.id ?? null, asksForEmbeddedCheckout(embeddedOn)); | sellerDelivering ? sdRate : null,\n              gift?.id ?? null, asksForEmbeddedCheckout(embeddedOn));
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx | (delivering && !liveQuote) \|\| (shipping && !shipQuote) \|\| | (delivering && !liveQuote) \|\|
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |           : shipping ? t("dbuy.co.paidOnShip") |           : false ? t("dbuy.co.paidOnShip")
  // @mutate src/components/declutter/ShipToMe.tsx |       onPick(q.find((x) => x.preselected) ?? q[0] ?? null); |       onPick(null);
  // @mutate src/components/declutter/ShipToMe.tsx |     if (quotes.length > 0 \|\| picked) { setQuotes([]); onPick(null); } |     if (false) { setQuotes([]); onPick(null); }
  it("Shipping: Ship it to me shows only when on and shippable, prices the address, totals items + fee + postage, and pays with the quote", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 2000, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: 170, total_cents: 2170, porch_ok: true };
    state.cart = [line];
    // Switch off: no ship way at all.
    const off = show(<CartView />);
    await screen.findByLabelText(/^Porch pickup/);
    expect(screen.queryByLabelText(/Ship it to me/)).toBeNull();
    expect(state.canShipReads).toBe(0); // switch off: the items are not even asked
    off.unmount();
    // On, but an item without a parcel: still none.
    state.shipOn = true;
    state.canShip = false;
    const noParcel = show(<CartView />);
    await screen.findByLabelText(/^Porch pickup/);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByLabelText(/Ship it to me/)).toBeNull();
    noParcel.unmount();
    state.canShip = true;
    state.shipQuotes = [
      { quote_id: "11111111-1111-4111-8111-111111111111", service: "usps_ground_advantage", rate_cents: 733, delivery_days: 3, preselected: true },
      { quote_id: "22222222-2222-4222-8222-222222222222", service: "ups_ground", rate_cents: 1105, delivery_days: 2, preselected: false },
    ];
    show(<CartView />);
    fireEvent.click(await screen.findByLabelText(/Ship it to me/));
    expect(screen.getByText("Get shipping prices above to pay.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Get shipping prices first" })).toBeDisabled(); // area 05 #19
    fireEvent.change(screen.getByLabelText("Street address"), { target: { value: "12 Oak St" } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Baton Rouge" } });
    fireEvent.change(screen.getByLabelText("ZIP"), { target: { value: "70801" } });
    fireEvent.click(screen.getByRole("button", { name: "Get prices" }));
    expect(await screen.findByText("USPS Ground Advantage")).toBeInTheDocument();
    expect(screen.getByText("UPS Ground")).toBeInTheDocument();
    expect(state.shipAsked).toEqual([{ sellerId: "s2", shipTo: { street1: "12 Oak St", city: "Baton Rouge", state: "LA", zip: "70801" } }]);
    // $20 item + $7.33 postage: fee 5% of $27.33 = $1.37 (rounded) + 70c = $2.07; You pay $29.40.
    const bill = document.querySelector("[data-checkout-breakdown]")!;
    expect(bill.textContent).toMatch(/Service fee\$2\.07Shipping\$7\.33/);
    expect(bill.textContent).toMatch(/Total\$29\.40/);
    expect(document.querySelector("[data-checkout-note]")!.textContent).toMatch(/about 48 hours after the carrier delivers it/);
    fireEvent.click(screen.getByRole("radio", { name: /UPS Ground/ }));
    // $20 + $11.05: fee 5% of $31.05 = $1.55 + 70c = $2.25; You pay $33.30.
    expect(bill.textContent).toMatch(/Total\$33\.30/);
    // A changed address drops the old prices.
    fireEvent.change(screen.getByLabelText("ZIP"), { target: { value: "70802" } });
    expect(screen.queryByText("UPS Ground")).toBeNull();
    expect(screen.getByRole("button", { name: "Get shipping prices first" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Get prices" }));
    await screen.findByText("UPS Ground");
    fireEvent.click(screen.getByRole("button", { name: "Pay $29.40" }));
    await waitFor(() => expect(state.paid).toEqual([{ sellerId: "s2", handover: "ship", quoteId: "11111111-1111-4111-8111-111111111111" }]));
  });

  // Audit 2026-10-30 DB-9: the server keeps the last drop-off per buyer and seller (the Helpr delivery box writes the
  // same row). The box opened empty with Pay on and the order went to an address the buyer never saw here.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx | && !!handoff && sdChecked !== null; | && !!handoff;
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |       {!held && !opening && payWaitsOn && ( |       {false && (
  // @mutate src/components/declutter/SellerDeliveryChoice.tsx |       {state === "pick" && shownDay && checked !== null && ( |       {state === "pick" && shownDay && (
  // @mutate src/components/declutter/SellerDeliveryChoice.tsx |     onSuccess: (o, typed) => { onSlot(null); setDay(null); onOffer(o); onChecked(typed); }, |     onSuccess: (o) => { onSlot(null); setDay(null); onOffer(o); },
  it("DB-9: a stored drop-off is never used silently: the buyer types and checks the full address here, sees it, and only then can pay", async () => {
    state.sellerDeliveryOn = true;
    const slots = ["2026-11-03T15:00:00.000Z", "2026-11-03T16:00:00.000Z"];
    // The server already holds an address for this pair (from an earlier check or the Helpr delivery box).
    state.sdOffer = { available: true, reason: null, rate_cents: 2000, radius_miles: 10, dropoff_area: "Mid-City", slot_minutes: 60, slots, held_slot: null };
    state.cart = [{ line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true }];
    show(<CartView />);
    fireEvent.click(await screen.findByLabelText(/Seller delivers/));
    const input = screen.getByLabelText(/^Deliver to/) as HTMLInputElement;
    expect(input.value).toBe("");
    // No times, no "Deliver to: Mid-City" label, and Pay is off while the box is empty.
    expect(screen.queryByRole("radiogroup", { name: "Delivery time" })).toBeNull();
    expect(screen.queryByText(/Mid-City/)).toBeNull();
    expect(document.querySelector("[data-sd-address-needed]")).toHaveTextContent("Type the full address and tap Check");
    expect(screen.getByRole("button", { name: /^Pay / })).toBeDisabled();
    // BUY-8: a grey Pay says why, right above it.
    expect(document.querySelector("[data-pay-waits-on]")).toHaveTextContent("Finish the delivery choices above to pay.");
    fireEvent.change(input, { target: { value: "12 Oak St, Baton Rouge" } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    // The full address, written out, before the times.
    expect(await screen.findByText("12 Oak St, Baton Rouge")).toBeInTheDocument();
    expect(document.querySelector("[data-sd-deliver-to]")).toHaveTextContent("Delivering to 12 Oak St, Baton Rouge. The seller sees this address only after you pay.");
    fireEvent.click((await screen.findAllByRole("radio", { name: /AM|PM/ }))[0]);
    fireEvent.click(screen.getByRole("radio", { name: /Leave it at my door/ }));
    expect(screen.getByRole("button", { name: /^Pay / })).toBeEnabled();
    expect(document.querySelector("[data-pay-waits-on]")).toBeNull();
    // Editing the address takes the check back: the times go and Pay is off until it is checked again.
    fireEvent.change(input, { target: { value: "14 Oak St, Baton Rouge" } });
    expect(document.querySelector("[data-sd-deliver-to]")).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Delivery time" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Pay / })).toBeDisabled();
  });

  // @mutate src/components/declutter/DeclutterPayForSeller.tsx | setQuotedFor(itemsTotalCents); setSdChecked(null); }, | setQuotedFor(itemsTotalCents); },
  it("DB-9: pricing Helpr delivery to another address (it replaces the stored drop-off) makes seller delivery check its address again", async () => {
    state.sellerDeliveryOn = true;
    state.deliveryOn = true;
    const slots = ["2026-11-03T15:00:00.000Z"];
    state.sdOffer = { available: true, reason: null, rate_cents: 2000, radius_miles: 10, dropoff_area: "Mid-City", slot_minutes: 60, slots, held_slot: null };
    state.cart = [{ line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true }];
    show(<CartView />);
    fireEvent.click(await screen.findByLabelText(/Seller delivers/));
    fireEvent.change(screen.getByLabelText(/^Deliver to/), { target: { value: "12 Oak St, Baton Rouge" } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("12 Oak St, Baton Rouge")).toBeInTheDocument();
    // The Helpr delivery box stores a different address on the server.
    fireEvent.click(screen.getByLabelText(/Helpr delivery/));
    fireEvent.change(screen.getByLabelText(/^Deliver to/), { target: { value: "900 Far Rd, Baker" } });
    fireEvent.click(screen.getByRole("button", { name: "Use this address" }));
    await waitFor(() => expect(state.quotes).toEqual([{ sellerId: "s2", address: "900 Far Rd, Baker" }]));
    fireEvent.click(screen.getByLabelText(/Seller delivers/));
    await waitFor(() => expect(document.querySelector("[data-sd-address-needed]")).not.toBeNull());
    expect(document.querySelector("[data-sd-deliver-to]")).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Delivery time" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Pay / })).toBeDisabled();
    state.deliveryOn = false;
  });

  it("seller delivery: no open times shows the rate's place as 'No delivery times open'; a stored out-of-range address hides it", async () => {
    state.sellerDeliveryOn = true;
    state.sdOffer = { available: false, reason: "no_times", rate_cents: 2000, radius_miles: 10, dropoff_area: null, slot_minutes: 60, slots: [], held_slot: null };
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [line];
    const first = show(<CartView />);
    expect(await screen.findByText("No delivery times open")).toBeInTheDocument();
    first.unmount();
    state.sdOffer = { ...(state.sdOffer as object), reason: "out_of_range" };
    show(<CartView />);
    await screen.findByLabelText(/^Porch pickup/);
    expect(screen.queryByLabelText(/Seller delivers/)).toBeNull();
  });

  it("slice 5: changing the address drops the old price until it is priced again", async () => {
    state.deliveryOn = true;
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [line];
    show(<CartView />);
    fireEvent.click(await screen.findByLabelText(/Helpr delivery/));
    fireEvent.change(screen.getByLabelText(/Deliver to/), { target: { value: "900 Far Rd, Baker, LA" } });
    fireEvent.click(screen.getByRole("button", { name: "Use this address" }));
    await screen.findByRole("button", { name: "Pay $43.85" });
    fireEvent.change(screen.getByLabelText(/Deliver to/), { target: { value: "12 Other St, Zachary, LA" } });
    expect(screen.getByRole("button", { name: "Add your address first" })).toBeDisabled(); // area 05 #19
    state.deliveryOn = false;
  });

  it("row 101: the buyer can still choose to meet at the seller's home", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [line];
    show(<CartView />);
    fireEvent.click(await screen.findByLabelText(/Meet at the seller's home/));
    fireEvent.click(screen.getByRole("button", { name: "Pay $3.85" }));
    await waitFor(() => expect(state.paid).toEqual([{ sellerId: "s2", handover: "pickup_home" }]));
  });

  it("row 101: a porch-off item joining the cart while porch is chosen moves the choice to the seller's home", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [line];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter><CartView /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByLabelText(/Porch pickup/)).toBeChecked();
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Mirror", price_cents: 400, porch_ok: false }];
    await qc.invalidateQueries();
    // FTUD-79: with 2 paid lines Pay waits for the bundle discount read, then can be pressed.
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $8.05" }));
    await waitFor(() => expect(state.paid).toEqual([{ sellerId: "s2", handover: "pickup_home" }]));
  });

  it("row 101: one item with porch off means only pickup at the seller's home is offered", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true };
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Mirror", price_cents: 400, porch_ok: false }];
    show(<CartView />);
    expect(await screen.findByText(/asked buyers to meet at their home for this order/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Porch pickup/)).toBeNull();
    expect(screen.getByLabelText(/Meet at the seller's home/)).toBeChecked();
    // LEAD-PLACE-TIMES (20261031164337): a door pickup reads the seller's places too, so Pay waits for that read.
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $8.05" }));
    await waitFor(() => expect(state.paid).toEqual([{ sellerId: "s2", handover: "pickup_home" }]));
  });

  it("switch off with a sale agreed: the cart and the member's sales, nothing new (row 62)", async () => {
    const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
      checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
    state.cart = [line, { ...line, line_id: "l9", item_id: "i9", item_title: "Chair", my_side: "seller", seller_id: "me" }];
    show(<FinishSalesView />);
    expect(await screen.findByText("Declutter is closed for now.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Pay $3.85" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel sale" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Buy now|Make an offer|Sell an item/ })).toBeNull();
    // Area 06 M6 (11-18): the strike-giving cancel confirms with the red commit, as Delete does.
    // @mutate src/components/declutter/DeclutterSalesWaiting.tsx | pending={cancel.isPending} destructive | pending={cancel.isPending}
    fireEvent.click(screen.getByRole("button", { name: "Cancel sale" }));
    expect((await screen.findAllByRole("button", { name: "Cancel sale" })).some((b) => b.hasAttribute("data-confirm-destructive"))).toBe(true);
  });

  it("strike count reads 'You have N of 3 strikes' and is absent at 0", async () => {
    state.strikes = 2;
    const { unmount } = show(<StrikeCount userId="u1" />);
    expect(await screen.findByText("You have 2 of 3 Declutter strikes.")).toBeInTheDocument();
    unmount();
    state.strikes = 0;
    show(<StrikeCount userId="u1" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/of 3 strikes/)).toBeNull();
  });

  // Design audit 11-17 #2: off Selling the strikes are one line (the full card at 3, when Declutter is paused).
  it("strike count off Selling is one line under 3 strikes, the full card at 3", async () => {
    state.strikes = 2;
    const { container, unmount } = show(<StrikeCount userId="u1" full={false} />);
    expect(await screen.findByText("You have 2 of 3 Declutter strikes.")).toBeInTheDocument();
    expect(container.querySelector("[data-strike-line]")).not.toBeNull();
    expect(screen.queryByText(/goes away 1 year/)).toBeNull();
    unmount();
    state.strikes = 3;
    const again = show(<StrikeCount userId="u1" full={false} />);
    expect(await screen.findByText(/Declutter is paused for you/)).toBeInTheDocument();
    expect(again.container.querySelector("[data-strike-line]")).toBeNull();
  });

  it("parses dollar amounts strictly", () => {
    expect(dollarsInputToCents("25")).toBe(2500);
    expect(dollarsInputToCents("$25.5")).toBe(2550);
    expect(dollarsInputToCents("25.555")).toBeNull();
    expect(dollarsInputToCents("0")).toBeNull();
    expect(dollarsInputToCents("abc")).toBeNull();
  });
});

// B-1 (deep audit 2026-10-28, CRITICAL): back from the payment page (?paid=1) the cart showed the unpaid checkout and a
// live Pay for 10+ s while the order was already paid: a buyer could pay twice. Now "Payment received" shows at once,
// the paid checkout's Pay is off until the cart (read again, every 2 s) shows it paid, and another seller's stays usable.
// @mutate src/components/declutter/DeclutterPayForSeller.tsx |         disabled={held \|\| opening \|\| | disabled={opening \|\|
// @mutate src/components/declutter/DeclutterTradeViews.tsx |       <PaySettlingNotice s={settling} holdBy={ |       <PaySettlingNotice s={{ ...settling, settling: false, back: false }} holdBy={
// @mutate src/components/declutter/DeclutterPayForSeller.tsx |           rememberPaying(sellerId);\n |
// @mutate src/components/declutter/DeclutterPaySettling.tsx |       returnedAt !== null && !settledBy(q.state.data, q.state.dataUpdatedAt, returnedAt, sellerId) ? SETTLE_POLL_MS : false, |       false,
// @mutate src/components/declutter/DeclutterPaySettling.tsx |     settling: !settled && !(gaveUp && sellerId === null), |     settling: false,
describe("B-1: the return from the payment page never offers Pay again for what was just paid", () => {
  const soon = () => new Date(Date.now() + 20 * 3_600_000).toISOString();
  const lamp = () => ({ line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
    checkout_by: soon(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null });
  const rug = () => ({ ...lamp(), line_id: "l9", item_id: "i9", item_title: "Rug", seller_id: "s3" });
  const group = (n: number) => screen.getByRole("region", { name: `Checkout ${n}` });
  beforeEach(() => {
    sessionStorage.clear();
    state.paid = [];
    state.opened = [];
    state.cart = [lamp(), rug()];
  });

  it("the checkout just paid says Payment received and holds its Pay until the cart shows it paid; another seller's Pay stays", async () => {
    // The Pay tap remembers which checkout it was.
    const before = show(<CartView />, "/declutter?tab=buying");
    fireEvent.click(await within(await screen.findByRole("region", { name: "Checkout 1" })).findByRole("button", { name: /^Pay / }));
    await waitFor(() => expect(state.opened.length).toBe(1));
    before.unmount();

    // Back from Stripe: the webhook has not landed yet, so the server still has the lamp in the cart.
    show(<CartView />, "/declutter?tab=buying&paid=1");
    expect(await screen.findByText("Payment received.")).toBeInTheDocument();
    // Another seller's Pay comes on once the checkout's reads are in; only then is the held one judged (before that,
    // a still-loading read also kept it off, so `held` itself was never tested).
    await waitFor(() => expect(within(group(2)).getByRole("button", { name: /^Pay / })).toBeEnabled());
    const held = within(group(1)).getByRole("button", { name: "Confirming your payment…" });
    expect(held).toBeDisabled();
    fireEvent.click(held);
    await new Promise((r) => setTimeout(r, 20));
    expect(state.opened.length).toBe(1); // only the first Pay's page; the held one opened nothing

    // The webhook lands: the next read (polled, no reload) shows the lamp paid, and the notice goes.
    state.cart = [{ ...lamp(), status: "paid", order_id: "ord1", order_status: "paid", handover: "porch", total_cents: 385 }, rug()];
    // It was on screen (asserted above), so this waits for the polled read to clear it, never for a first empty paint.
    await waitForElementToBeRemoved(() => screen.queryByText("Payment received."), { timeout: 5000 });
    expect(screen.queryByRole("button", { name: "Confirming your payment…" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Pay / }).length).toBe(1);
  });

  it("when which checkout was paid is unknown, every Pay waits", async () => {
    show(<CartView />, "/declutter?tab=buying&paid=1");
    expect(await screen.findByText("Payment received.")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: "Confirming your payment…" });
    expect(buttons.length).toBe(2);
    for (const b of buttons) expect(b).toBeDisabled();
    expect(screen.queryByRole("button", { name: /^Pay / })).toBeNull();
  });

  it("no ?paid=1: nothing is held", async () => {
    show(<CartView />, "/declutter?tab=buying");
    expect((await screen.findAllByRole("button", { name: /^Pay / })).length).toBe(2);
    expect(screen.queryByText("Payment received.")).toBeNull();
  });
});

// BUY-15 (buying audit 10-30): checkout at 1440 was one stretched column (Pay 1110 px wide, no side summary, no
// thumbnail). From lg the choices and the bill with Pay are two columns; each cart line shows its item's photo.
// NIGHT-BUYINGpresse-3: the line's title link was 20 px tall on a phone; it is a 44 px tap now.
// jsdom has no layout: the case pins the structure the lg grid lays out (the 375/1440 look is in the commit).
// @mutate src/components/declutter/DeclutterPayForSeller.tsx | lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] | lg:block
// @mutate src/components/declutter/DeclutterPayForSeller.tsx |       </fieldset>\n    </div>\n    {/* max-lg:contents: | {/* max-lg:contents:
// Owner 11-07 (Vinted review): on a phone Pay is sticky at the bottom, within the whole checkout (the summary column
// has no box of its own there), above the floating dock; from lg it sits in the right column.
// @mutate src/components/declutter/DeclutterPayForSeller.tsx | min-w-0 space-y-3 max-lg:contents lg:sticky lg:top-4 | min-w-0 space-y-3 lg:sticky lg:top-4
// @mutate src/components/declutter/DeclutterPayForSeller.tsx | max-lg:sticky max-lg:bottom-0 max-lg:z-20 | max-lg:bottom-3 max-lg:z-20
// @mutate src/components/declutter/DeclutterTradeViews.tsx |                     <CartThumb path={l.item_id ? cover.get(l.item_id) : undefined} />\n |
// @mutate src/components/declutter/CartThumb.tsx |       {path && stage !== "failed" && <img | {false && <img
// @mutate src/components/declutter/DeclutterTradeViews.tsx | className="flex min-h-11 min-w-0 items-center" title={l.item_title}> | className="line-clamp-2" title={l.item_title}>
describe("BUY-15: checkout is two columns from lg, and each cart line shows its photo", () => {
  const line = { line_id: "l1", item_id: "i1", item_title: "Oak rocking chair", my_side: "buyer", seller_id: "s2", price_cents: 4000, status: "in_cart",
    checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
  it("the ways to get it sit in the left column and the bill with Pay in the right one", async () => {
    cartPhotos.length = 0;
    state.cart = [line];
    show(<CartView />, "/declutter?tab=buying");
    const pay = await screen.findByRole("button", { name: /^Pay \$/ });
    const columns = document.querySelector("[data-checkout-columns]")!;
    expect(columns.className).toMatch(/\blg:grid\b/);
    expect(columns.className).toMatch(/lg:grid-cols-\[minmax\(0,1fr\)_minmax\(0,22rem\)\]/);
    const choices = columns.querySelector(":scope > [data-checkout-choices]")!;
    const summary = columns.querySelector(":scope > [data-checkout-summary]")!;
    expect(choices).not.toBeNull();
    expect(summary).not.toBeNull();
    expect(choices.querySelector("fieldset")).not.toBeNull();
    expect(choices.contains(pay)).toBe(false);
    expect(summary.contains(pay)).toBe(true);
    expect(summary.querySelector("[data-checkout-breakdown]")).not.toBeNull();
    expect(summary.querySelector("[data-checkout-note]")).not.toBeNull();
    // A phone keeps the old order: the choices come before the bill and Pay.
    expect(choices.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Owner 11-07: the phone's Pay bar is sticky above the dock, and its column lets it stick through the whole checkout.
    const bar = summary.querySelector("[data-pay-bar]")!;
    expect(bar.contains(pay)).toBe(true);
    expect(bar.className.split(/\s+/)).toEqual(expect.arrayContaining(["max-lg:sticky", "max-lg:bottom-0"]));
    expect(summary.className.split(/\s+/)).toContain("max-lg:contents");
    expect(document.querySelectorAll("[data-pay-bar] button")).toHaveLength(1);
  });
  // Walk 3 (12-1) DB3-1: the bar added the dock's height (--bottom-nav-h, unset on a signed-in phone, so 96 px) on top
  // of the page scroller's own bottom padding (AppShell, 112 px measured), so Pay floated 208 px above the screen bottom,
  // over the pickup choices (measured in Chromium and WebKit at 375/390). The scroller's padding alone clears the dock.
  // jsdom has no layout: the case pins that the bar adds no dock offset of its own.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx | max-lg:sticky max-lg:bottom-0 max-lg:z-20 | max-lg:sticky max-lg:bottom-[calc(var(--safe-area-bottom,0px)+var(--bottom-nav-h,96px))] max-lg:z-20
  it("DB3-1: the phone Pay bar sticks to the bottom of the page area and adds no second dock offset", async () => {
    cartPhotos.length = 0;
    state.cart = [line];
    show(<CartView />, "/declutter?tab=buying");
    const pay = await screen.findByRole("button", { name: /^Pay \$/ });
    const bar = document.querySelector("[data-pay-bar]") as HTMLElement;
    expect(bar.contains(pay)).toBe(true);
    const classes = bar.className.split(/\s+/);
    expect(classes).toContain("max-lg:sticky");
    expect(classes).toContain("max-lg:bottom-0");
    expect(classes.filter((c) => /bottom-nav-h|safe-area/.test(c))).toEqual([]);
    expect(classes.filter((c) => /^max-lg:bottom-/.test(c))).toEqual(["max-lg:bottom-0"]);
  });
  // DEC-218 (review): on plain /declutter?tab=buying (no ?checkout=) the pinned Pay bar marks the page, so the floating
  // "Online for deliveries" chip (DeliveryOnlinePill) stays off it; the mark goes when Pay waits again or the cart closes.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |   useOwnBottomBar(!payWaitsOn); |   useOwnBottomBar(false);
  it("DEC-218: the pinned Pay bar on ?tab=buying marks the page as having its own bottom bar", async () => {
    cartPhotos.length = 0;
    state.cart = [line];
    const view = show(<CartView />, "/declutter?tab=buying");
    await screen.findByRole("button", { name: /^Pay \$/ });
    expect((document.querySelector("[data-pay-bar]") as HTMLElement).className.split(/\s+/)).toContain("max-lg:sticky");
    expect(document.documentElement.dataset.ownBottomBar).toBe("");
    view.unmount();
    expect(document.documentElement.dataset.ownBottomBar).toBeUndefined();
  });
  // Q2633 (audit 1102c R8; owner rule: no line under the buttons): Pay is the last thing in the bill, and the seller's
  // payout promise is neutral, never the rust warning box.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |       <p className="text-ds-13 text-muted-foreground" data-checkout-note=""> |       <p className="rounded-xl bg-[hsl(var(--burnt-sienna)/0.10)] px-3 py-2 text-ds-13 text-[hsl(var(--sienna-ink))]" data-checkout-note="">
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |           the Add a Helpr offer is on the paid order card (DeclutterAddHelpr), so it no longer sits under Pay. */} |           the Add a Helpr offer is on the paid order card (DeclutterAddHelpr), so it no longer sits under Pay. */}<p>You pay on a secure payment page.</p>
  it("Q2633: nothing sits under Pay, and the seller's payout line is not in a warning tone", async () => {
    state.cart = [line];
    show(<CartView />, "/declutter?tab=buying");
    const pay = await screen.findByRole("button", { name: /^Pay \$/ });
    const summary = document.querySelector("[data-checkout-summary]")!;
    const after = Array.from(summary.querySelectorAll("*")).filter((el) => pay.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && !pay.contains(el));
    expect(after.map((el) => el.textContent)).toEqual([]);
    const note = summary.querySelector("[data-checkout-note]")!;
    expect(note.textContent).toMatch(/The seller gets the full \$40/);
    expect(note.className).not.toMatch(/sienna|destructive|warning/);
  });
  // Q2636 (audit 1102c R11): the row cut the title to "Oak rocking cha…" on one line to fit "$40 Remove", though it has
  // room for two. The title now wraps to two lines (line-clamp-2), never a one-line cut.
  // @mutate src/components/declutter/DeclutterTradeViews.tsx | className="flex min-h-11 min-w-0 items-center" title={l.item_title}><span className="line-clamp-2 break-words"> | className="flex min-h-11 min-w-0 items-center truncate" title={l.item_title}><span className="truncate">
  // @mutate src/components/declutter/DeclutterTradeViews.tsx |                       <span className="line-clamp-2 min-w-0 break-words" title={l.item_title}>{l.item_title}</span> |                       <span className="truncate" title={l.item_title}>{l.item_title}</span>
  // @mutate src/components/declutter/DeclutterTradeViews.tsx | data-cart-line="" data-cart-item={l.item_id ?? undefined}> | data-cart-line="">
  it("Q2636: a cart line's title wraps to two lines, never cut to one", async () => {
    const long = "Solid oak rocking chair with the original cane seat";
    state.cart = [{ ...line, item_title: long }, { ...line, line_id: "l2", item_id: null, item_title: `${long} (gone)` }];
    show(<CartView />, "/declutter?tab=buying");
    await waitFor(() => expect(document.querySelectorAll("[data-cart-line]")).toHaveLength(2));
    for (const row of Array.from(document.querySelectorAll("[data-cart-line]"))) {
      const title = Array.from(row.querySelectorAll("a, span")).filter((el) => el.textContent?.startsWith(long));
      expect(title.length).toBeGreaterThan(0);
      for (const el of title) expect(el.className).not.toMatch(/\btruncate\b/);
      expect(title.some((el) => /\bline-clamp-2\b/.test(el.className))).toBe(true);
    }
    // F360c: each line names its item for the trade card's "Go to my trade in the cart" (declutterTradeCards).
    expect(document.querySelector(`[data-cart-item="${line.item_id}"]`)?.closest("[data-checkout-seller]")).toBeInstanceOf(HTMLElement);
  });
  // Q2637 (audit 1102c R12, measured 11-02 at 1440): the bill box showed no top edge. Not a clip (every clipping parent
  // starts above it): it was bg-card, and index.css's T2 rule (`:where(.bg-card)`, border-color transparent !important)
  // left a white box on the white checkout card with only a soft shadow; the chosen way's 2px primary border was
  // transparent the same way. Both keep the card colour without the bg-card class, so their borders draw.
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx | rounded-2xl border border-border bg-[hsl(var(--card))] p-4 text-ds-14" data-checkout-breakdown | rounded-2xl border border-border bg-card p-4 text-ds-14" data-checkout-breakdown
  // @mutate src/components/declutter/DeclutterPayForSeller.tsx | items-start gap-3 rounded-2xl border bg-[hsl(var(--card))] px-4 py-3.5 | items-start gap-3 rounded-2xl border bg-card px-4 py-3.5
  it("Q2637: the bill box and the ways to get it are not bg-card, so their borders draw", async () => {
    state.cart = [line];
    show(<CartView />, "/declutter?tab=buying");
    await screen.findByRole("button", { name: /^Pay \$/ });
    // The premise: T2 still blanks every .bg-card border.
    const css = readFileSync(resolve(__dirname, "../../index.css"), "utf8");
    expect(css).toMatch(/:where\(\.bg-card\)[^{]*\{[^}]*border-color:\s*transparent\s*!important/);
    const bill = document.querySelector("[data-checkout-breakdown]") as HTMLElement;
    const ways = Array.from(document.querySelectorAll("[data-handover-option] > label")) as HTMLElement[];
    expect(ways.length).toBeGreaterThan(0);
    for (const el of [bill, ...ways]) {
      expect(el.classList.contains("bg-card"), el.className).toBe(false);
      expect(el.className).toMatch(/\bborder-(border|primary)\b/);
    }
    expect(ways.some((el) => el.classList.contains("border-primary"))).toBe(true);
  });
  it("each line shows its first photo (a grey square when it has none) and its title is a 44 px tap", async () => {
    cartPhotos.length = 0;
    cartPhotos.push({ id: "p2", item_id: "i1", storage_path: "s2/i1/b.jpg", position: 1 }, { id: "p1", item_id: "i1", storage_path: "s2/i1/a.jpg", position: 0 });
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Blue coffee mug", price_cents: 500 }];
    show(<CartView />, "/declutter?tab=buying");
    await waitFor(() => expect(document.querySelectorAll("[data-cart-thumb] img").length).toBe(1));
    const rows = Array.from(document.querySelectorAll("[data-cart-line]"));
    expect(rows).toHaveLength(2);
    // fetchPhotos returns them by position in real life; firstPhotos keeps the first one it is given.
    expect(rows[0].querySelector("[data-cart-thumb] img")?.getAttribute("src")).toBe("https://photos.test/s2/i1/b.jpg");
    expect(rows[1].querySelector("[data-cart-thumb]")).not.toBeNull();
    expect(rows[1].querySelector("[data-cart-thumb] img")).toBeNull();
    const link = within(rows[1] as HTMLElement).getByRole("link", { name: "Blue coffee mug" });
    expect(link.getAttribute("href")).toBe("/declutter/item/i2");
    expect(link.className).toMatch(/\bmin-h-11\b/);
    cartPhotos.length = 0;
  });
});

/**
 * Q2106 S5: the buyer's own gift card at Declutter checkout. Only gifts the server takes are offered (claimed by the
 * buyer), the split is shown before Pay, Pay carries the gift and the card part, and a refusal is shown in its words.
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |               gift?.id ?? null, asksForEmbeddedCheckout(embeddedOn)); |               null, asksForEmbeddedCheckout(embeddedOn));
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx | split?.onCardCents === 0 ? t("dbuy.co.payGift") : t("dbuy.co.pay", { amount: exact(payButtonCents(split, payCents)) }) | t("dbuy.co.pay", { amount: exact(payCents) })
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx | !pickupTimeReady \|\| !!split?.cardPartTooSmall \|\| payOver} | !pickupTimeReady \|\| payOver}
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |             if (giftWords) { |             if (false) {
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx | setGiftRefused((r) => ({ ...r, [gift.id]: giftWords })); setGiftPick(null); | void 0;
 * @mutate src/components/declutter/DeclutterGiftPicker.tsx |   return !words.startsWith("A card payment for this order is already open"); |   return true;
 * @mutate src/components/declutter/DeclutterGiftPicker.tsx | return cards.filter((c) => c.claimed && c.amountCents > 0 && | return cards.filter((c) => c.amountCents > 0 &&
 */
describe("Q2106 S5: paying with a gift card", () => {
  const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
    checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null };
  const gift = (id: string, amountCents: number, claimed = true) => ({ id, amountCents, expiresAt: null, claimed });
  beforeEach(() => {
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", price_cents: 400 }];
    state.paid = [];
    state.opened = [];
    state.sellerPlaces = [];
    state.setupFeeCents = 0;
    state.gifts = [];
    state.giftSent = [];
    state.giftRefusal = null;
    state.giftCoversCents = 0;
    state.setAside = [];
    state.cardOnlyRefusal = null;
    sessionStorage.clear();
  });

  it("no gift card: no gift choice, and Pay carries none", async () => {
    show(<CartView />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    expect(screen.queryByRole("radiogroup", { name: "Gift card" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pay $8.05" }));
    await waitFor(() => expect(state.opened).toEqual(["https://checkout.stripe.test/pay"]));
    expect(state.giftSent).toEqual([null]);
  });

  // @mutate src/components/declutter/DeclutterPayForSeller.tsx |         gift={split && !split.cardPartTooSmall ? split : null} /> |         gift={null} />
  it("offers only the buyer's claimed gifts, shows the split, and pays the card part with the gift", async () => {
    state.gifts = [gift("g1", 500), gift("g-email-only", 2000, false)];
    show(<CartView />);
    const group = await screen.findByRole("radiogroup", { name: "Gift card" });
    expect(within(group).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Use my $5 gift card", "Pay by card only"]);
    // FTU-0789: the buyer's gift is applied until they choose "Pay by card only".
    expect(within(group).getByRole("radio", { name: "Use my $5 gift card" })).toBeChecked();
    expect(within(group).getByRole("radio", { name: "Pay by card only" })).not.toBeChecked();
    fireEvent.click(within(group).getByRole("radio", { name: "Use my $5 gift card" }));
    expect(screen.getByText("$5 from your gift card, $3.05 on your card.")).toBeTruthy();
    // Lead money review 11-07: the summary takes the gift's part off and ends with what goes on the card.
    expect(document.querySelector('[data-summary-line="gift"]')?.textContent).toBe("Gift card−$5.00");
    expect(document.querySelector('[data-summary-line="pay-by-card"]')?.textContent).toBe("Pay by card$3.05");
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $3.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $3.05" }));
    await waitFor(() => expect(state.opened).toEqual(["https://checkout.stripe.test/pay"]));
    expect(state.giftSent).toEqual(["g1"]);
  });

  it("a gift that covers it all: Pay with gift card, no card page, the leftover stays the buyer's", async () => {
    state.gifts = [gift("g2", 2000)];
    state.giftCoversCents = 805;
    show(<CartView />);
    fireEvent.click(await screen.findByRole("radio", { name: "Use my $20 gift card" }));
    expect(screen.getByText("Your gift card covers it all. The $11.95 left on it stays yours.")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay with gift card" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay with gift card" }));
    const { toast } = await import("sonner");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Paid with your gift card."));
    expect(state.giftSent).toEqual(["g2"]);
    expect(state.opened).toEqual([]);
  });

  it("a card part under $0.50: says so and Pay waits for another choice", async () => {
    state.gifts = [gift("g3", 780)];
    show(<CartView />);
    fireEvent.click(await screen.findByRole("radio", { name: "Use my $7.80 gift card" }));
    expect(screen.getByText(/Your gift card covers all but \$0\.25, and a card payment has to be at least \$0\.50\./)).toBeTruthy();
    // FTUD-80: the button shows the full total, never "Pay $0.25" beside an $8.05 bill; it waits for another choice.
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeDisabled());
    expect(screen.queryByRole("button", { name: "Pay $0.25" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Pay by card only" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
  });

  it.each([
    "This gift has expired",
    "This gift is set aside for something else",
    "This gift has not been funded yet",
    "Your gift covers all but $0.25 of this order, and a card payment has to be at least $0.50. Add or remove an item so the gift covers all of it, or leaves at least $0.50 to pay by card.",
  ])("the server's refusal is shown under the gift choice: %s", async (refusal) => {
    state.gifts = [gift("g4", 500)];
    state.giftRefusal = refusal;
    show(<CartView />);
    fireEvent.click(await screen.findByRole("radio", { name: "Use my $5 gift card" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $3.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $3.05" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(refusal);
    expect(state.opened).toEqual([]);
    // Lead 12:36 AM: the refused gift is no longer a choice; the checkout is back to card only at the full amount.
    expect(screen.queryByRole("radio", { name: "Use my $5 gift card" })).toBeNull();
    expect(screen.getByRole("radio", { name: "Pay by card only" })).toBeChecked();
    const gone = document.querySelector('[data-gift-unavailable="g4"]');
    expect(gone?.getAttribute("aria-disabled")).toBe("true");
    expect(gone?.textContent).toContain(refusal);
    expect(screen.queryByText(/from your gift card/)).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $8.05" }));
    await waitFor(() => expect(state.opened).toEqual(["https://checkout.stripe.test/pay"]));
    expect(state.giftSent).toEqual(["g4", null]);
  });

  it("a card page already open is not the gift's fault: the gift stays a choice", async () => {
    state.gifts = [gift("g5", 500)];
    state.giftRefusal = "A card payment for this order is already open. Finish it or wait a moment, then use the gift.";
    show(<CartView />);
    fireEvent.click(await screen.findByRole("radio", { name: "Use my $5 gift card" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $3.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $3.05" }));
    expect((await screen.findByRole("alert")).textContent).toBe(state.giftRefusal);
    expect(screen.getByRole("radio", { name: "Use my $5 gift card" })).toBeChecked();
  });
});

/**
 * DEC-123 (fix queue 1203 Q1-05 review 2): after Back from Stripe, a gift set aside on the open order no longer counted
 * as spendable, so the screen said the full price while the order's page charged only what the gift left. It is now
 * offered first, picked, under a line that says it is set aside; the split matches that page and Pay sends the gift.
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |   const giftPick = giftChoice === undefined ? setAside?.id ?? (totalWhole ? soonestUsableGift(gifts, giftRefused, payCents)?.id : null) ?? null : giftChoice; |   const giftPick = giftChoice ?? null;
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |   const gifts = setAside ? [setAside, ...giftsForCheckout(spendable.cards)] : giftsForCheckout(spendable.cards); |   const gifts = giftsForCheckout(spendable.cards);
 * @mutate src/components/declutter/DeclutterPayForSeller.tsx |               setGiftPick(undefined); |               void 0;
 * @mutate src/components/declutter/DeclutterGiftPicker.tsx |       {setAside && ( |       {false && setAside && (
 */
describe("DEC-123: a gift set aside on the open order", () => {
  const line = { line_id: "l1", item_id: "i1", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 300, status: "in_cart",
    checkout_by: new Date(Date.now() + 20 * 3_600_000).toISOString(), order_id: "o1", order_status: "awaiting_payment", handover: "porch",
    premium_cents: null, total_cents: null };
  const setAside = (orderId: string) => ({ id: "g9", amountCents: 500, expiresAt: null, claimed: true, orderId });
  beforeEach(() => {
    state.cart = [line, { ...line, line_id: "l2", item_id: "i2", item_title: "Rug", price_cents: 400 }];
    state.paid = [];
    state.opened = [];
    state.sellerPlaces = [];
    state.setupFeeCents = 0;
    state.gifts = [];
    state.giftSent = [];
    state.giftRefusal = null;
    state.giftCoversCents = 0;
    state.setAside = [];
    state.cardOnlyRefusal = null;
    sessionStorage.clear();
  });

  it("is offered first and picked, says it is set aside, shows the split the open page charges, and Pay sends it", async () => {
    state.setAside = [setAside("o1")];
    show(<CartView />);
    const group = await screen.findByRole("radiogroup", { name: "Gift card" });
    expect(document.querySelector('[data-gift-set-aside="g9"]')?.textContent)
      .toBe("Your $5 gift card is set aside for this order. Tap Pay to finish, or choose Pay by card only.");
    expect(within(group).getByRole("radio", { name: "Use my $5 gift card" })).toBeChecked();
    expect(screen.getByText("$5 from your gift card, $3.05 on your card.")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $3.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $3.05" }));
    await waitFor(() => expect(state.opened).toEqual(["https://checkout.stripe.test/pay"]));
    expect(state.giftSent).toEqual(["g9"]);
  });

  it("the buyer can still choose card only, and the full price shows", async () => {
    state.setAside = [setAside("o1")];
    show(<CartView />);
    fireEvent.click(await screen.findByRole("radio", { name: "Pay by card only" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $8.05" }));
    await waitFor(() => expect(state.opened).toEqual(["https://checkout.stripe.test/pay"]));
    expect(state.giftSent).toEqual([null]);
  });

  it("a gift set aside on another order is not offered here", async () => {
    state.setAside = [setAside("o-other")];
    show(<CartView />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    expect(screen.queryByRole("radiogroup", { name: "Gift card" })).toBeNull();
    expect(document.querySelector("[data-gift-set-aside]")).toBeNull();
  });

  it("card only refused in the last minutes (gift_set_aside_on_page): the words say so and the gift is picked again", async () => {
    state.setAside = [setAside("o1")];
    state.cardOnlyRefusal = "gift_set_aside_on_page";
    show(<CartView />);
    fireEvent.click(await screen.findByRole("radio", { name: "Pay by card only" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Pay $8.05" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pay $8.05" }));
    const { toast } = await import("sonner");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      "Your gift card is set aside on the payment page you already opened, and there isn't time to open a new one. Choose your gift card and tap Pay to finish."));
    await waitFor(() => expect(screen.getByRole("radio", { name: "Use my $5 gift card" })).toBeChecked());
    expect(screen.getByRole("button", { name: "Pay $3.05" })).toBeTruthy();
  });
});
