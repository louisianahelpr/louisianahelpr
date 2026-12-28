/**
 * Q2585 (Auditor 1, audit 1102a): the made-up Declutter orders the admin stage preview draws
 * (/admin/preview/declutter). One sample per order stage, for either side. Nothing here is read from or written to the
 * server: declutterPreviewBackend.ts answers the real Buying / Selling views' reads from these rows.
 *
 * The ids are fixed fake UUIDs in the 0000...d0 range, so a sample row can never collide with a real one.
 */
import type { CartLine, DeclutterItem, Handover, MyOffer } from "@/lib/declutter/api";
import type { MyHandover, OpenProblem } from "@/lib/declutter/handover";
import type { HaulAwayRow } from "@/lib/declutter/haulAwayParam";
import type { MyDonation } from "@/lib/declutter/donate";

export type DeclutterPreviewSide = "buyer" | "seller";

export const DECLUTTER_PREVIEW_STAGES = [
  { key: "checkout", label: "In the cart (to pay)" },
  { key: "paid", label: "Paid, pickup not booked" },
  { key: "booked", label: "Pickup booked" },
  { key: "porch", label: "Porch pickup" },
  { key: "porch_late", label: "Porch: time over, no photo" },
  { key: "porch_set_out", label: "Porch: set out" },
  { key: "meetup", label: "Safe meeting spot" },
  { key: "seller_delivery", label: "Seller delivers" },
  { key: "helpr_delivery", label: "Helpr delivery" },
  { key: "handed_over", label: "Handed over" },
  { key: "refund", label: "Refunded" },
  { key: "problem", label: "Problem reported" },
  { key: "problem_seller", label: "Problem reported by the seller" },
  { key: "cancelled", label: "Ran out (cancelled)" },
  { key: "haul_away", label: "Haul-away" },
  { key: "donation", label: "Donation (charity chosen)" },
  { key: "donated", label: "Donated (receipt)" },
  // Audit 1102c P6 (Q2624): the stages the preview did not offer.
  { key: "offer_open", label: "Offer made (seller to answer)" },
  { key: "offer_countered", label: "Offer countered (buyer to answer)" },
  { key: "offer_accepted", label: "Offer accepted (to pay)" },
  { key: "cart_two", label: "Cart with 2 items" },
  { key: "refund_asked", label: "Refund asked" },
  { key: "refund_offered", label: "Refund: seller offered part" },
  { key: "no_show", label: "No-show reported" },
  { key: "delivered", label: "Seller marked delivered" },
  { key: "reviewed", label: "Review left" },
  // Q2624 rest (Builder 185): a free item asked for, the giver's pick, and a missed free pickup (the 30-day pause).
  { key: "free_asked", label: "Free item asked for (giver to pick)" },
  { key: "free_picked", label: "Free item picked (to confirm)" },
  { key: "free_missed", label: "Free pickup missed (paused)" },
  // Trades audit 11-08 #12: a trade from offer to its end (side "seller" owns the chair; side "buyer" offered the lamp).
  { key: "trade_offer_open", label: "Trade offered (seller to answer)" },
  { key: "trade_accepted", label: "Trade accepted (both choose a pickup)" },
  { key: "trade_one_checked_out", label: "Trade: one side chose its pickup" },
  { key: "trade_completed", label: "Trade done" },
  { key: "trade_lapsed", label: "Trade ended (a pickup wasn't chosen)" },
  { key: "trade_voided", label: "Trade offer closed (item gone)" },
] as const;

export type DeclutterPreviewStage = (typeof DECLUTTER_PREVIEW_STAGES)[number]["key"];

export function isDeclutterPreviewStage(v: string | null): v is DeclutterPreviewStage {
  return DECLUTTER_PREVIEW_STAGES.some((s) => s.key === v);
}

export interface DeclutterPreviewSample {
  stage: DeclutterPreviewStage;
  side: DeclutterPreviewSide;
  /** The signed-in admin, standing in as the member on this side. */
  userId: string;
  cart: CartLine[];
  offers: MyOffer[];
  items: DeclutterItem[];
  bookings: { order_id: string; slot_start: string; slot_end: string; porch_mode: string | null; porch_until: string | null }[];
  handovers: Record<string, MyHandover>;
  problems: OpenProblem[];
  paidCents: { order_id: string; paid_cents: number }[];
  haulAway: HaulAwayRow[];
  donations: MyDonation[];
  profiles: { id: string; first_name: string; last_name: string; avatar_url: string | null }[];
  /**
   * Audit 1102c P1: every other read RPC the views make on this stage, by name, with the answer the server would give
   * (null where the real answer is "nothing"). A read missing here is reported (declutterPreviewChecks.onUnlisted)
   * and fails declutterPreviewPage.test.tsx.
   */
  reads: Record<string, unknown>;
  /** Every other table the views read on this stage, with its rows ([] where the real answer is none). */
  tables: Record<string, unknown[]>;
}

const OTHER = "00000000-0000-4000-d000-000000000002";
const ITEM_ID = "00000000-0000-4000-d000-000000000010";
const ORDER_ID = "00000000-0000-4000-d000-000000000020";
const LINE_ID = "00000000-0000-4000-d000-000000000030";
const ITEM2_ID = "00000000-0000-4000-d000-000000000011";
const LINE2_ID = "00000000-0000-4000-d000-000000000031";
const OFFER_ID = "00000000-0000-4000-d000-000000000070";
const REFUND_ID = "00000000-0000-4000-d000-000000000080";
const FREE_ASK_ID = "00000000-0000-4000-d000-000000000090";
const TRADE_ID = "00000000-0000-4000-d000-0000000000a0";
const ORDER2_ID = "00000000-0000-4000-d000-000000000021";

const hoursFrom = (now: number, h: number) => new Date(now + h * 3_600_000).toISOString();

function item(sellerId: string, now: number, over: Partial<DeclutterItem> = {}): DeclutterItem {
  return {
    id: ITEM_ID, seller_id: sellerId, status: "live", title: "Oak rocking chair (sample)", description: "Solid oak, rocks smooth.",
    category: "furniture", condition_stars: 4, delivery_size: "small", price_cents: 4000, current_price_cents: 4000,
    area_label: "Mid-City, Baton Rouge", area_lat: 30.45, area_lng: -91.15, created_at: hoursFrom(now, -24 * 20),
    live_at: hoursFrom(now, -24 * 20), porch_ok: true, accepts_offers: true, handovers: ["porch", "meetup", "delivery"], ...over,
  };
}

function handover(side: DeclutterPreviewSide, over: Partial<MyHandover> = {}): MyHandover {
  return { order_id: ORDER_ID, status: "paid", side, confirmed_at: null, set_out_at: null, set_out_photo_path: null, picked_up_at: null, ...over };
}

/** declutter_refund_request_view for a handed-over order with no request (null crashed Details: it reads .handed_over). */
function noRefundAsked(side: DeclutterPreviewSide, now: number) {
  return { order_id: ORDER_ID, side, handed_over: true, can_drop_off: true, window_ends_at: hoursFrom(now, 19), can_ask: side === "buyer", can_report: side === "buyer",
    items_cents: 4000, full_refund_cents: 4100, delivery_kept_cents: 0, request: null };
}

const TASK_ID = "00000000-0000-4000-d000-000000000040";
const PROBLEM_ID = "00000000-0000-4000-d000-000000000050";
const WEEKDAYS = [1, 2, 3, 4, 5, 6];

/** The reads every stage answers the same way: the seller's pickup set-up and the buyer's account state. */
function baseReads(now: number): Record<string, unknown> {
  return {
    declutter_my_free_pause: null,
    declutter_bundle_rule: null,
    declutter_refund_request_view: null,
    declutter_order_problem: null,
    // Platform-wide settings, not Declutter's: null reads as "not known yet" (fees and build gate keep their defaults).
    get_public_platform_settings: null,
    declutter_checkout_porch_days: WEEKDAYS,
    declutter_item_pickup_windows: WEEKDAYS.map((weekday) => ({ weekday, starts: "09:00", ends: "18:00" })),
    // The paid buyer's "Pick a pickup time" (Builder 187): the order's windows, open until the base order's book-by.
    declutter_order_pickup_windows: WEEKDAYS.map((weekday) => ({ weekday, starts: "09:00", ends: "18:00", latest_pickup_at: hoursFrom(now, 46) })),
    declutter_seller_porch_places: [{ id: "00000000-0000-4000-d000-000000000060", label: "Front porch", area: "Mid-City, Baton Rouge", weekdays: WEEKDAYS, chosen: true, windows: null }],
    declutter_meetup_spots_near: [{ id: "00000000-0000-4000-d000-000000000061", name: "BRPD 1st District lobby (sample)", address: "3255 Choctaw Dr, Baton Rouge", parish: "East Baton Rouge", kind: "police", note: null, miles: 2.1, chosen: false }],
    declutter_seller_delivery_offer: { available: true, reason: null, rate_cents: 800, base_rate_cents: 800, free_over_cents: null, items_cents: 4000, radius_miles: 10, dropoff_area: "Mid-City, Baton Rouge", slot_minutes: 60, slots: [hoursFrom(now, 26), hoursFrom(now, 28)], held_slot: null },
    declutter_order_place: [{ label: null, area: "Mid-City, Baton Rouge", address: "1234 Sample St, Baton Rouge, LA 70806", lat: 30.45, lng: -91.15, weekdays: WEEKDAYS }],
    declutter_item_address: [{ pickup_address: "1234 Sample St, Baton Rouge, LA 70806", pickup_lat: 30.45, pickup_lng: -91.15 }],
    // FTU-0850: a house the map found, and nothing left to confirm.
    declutter_item_spot_set_by_seller: false,
    declutter_my_unconfirmed_spots: [],
    declutter_donation_partners_near: [{ id: "00000000-0000-4000-d000-000000000062", name: "St. Vincent de Paul (sample)", address: "220 St Vincent St, Baton Rouge", parish: "East Baton Rouge", takes: "Furniture, housewares", miles: 3.4, chosen: false }],
    declutter_seller_delivery_booking: null,
    // No sample buyer posted a moving job for the order, so no "your buyer has a Helpr booked" line.
    declutter_order_move_helpr_booked: false,
    helpr_task_view: null,
    declutter_delivery_raise_status: null,
  };
}

/** The tables every stage reads: the order row (its pickup times), its lines, and lists that are empty here. */
function baseTables(buyerId: string, sellerId: string, now: number, slot: { start: string | null; end: string | null } = { start: null, end: null }): Record<string, unknown[]> {
  return {
    declutter_orders: [{ id: ORDER_ID, buyer_id: buyerId, seller_id: sellerId, status: "paid", total_cents: 4270, paid_at: hoursFrom(now, -2), book_by: hoursFrom(now, 46), pickup_slot_start: slot.start, pickup_slot_end: slot.end }],
    declutter_cart_items: [{ order_id: ORDER_ID, item_id: ITEM_ID, item_title: "Oak rocking chair (sample)", created_at: hoursFrom(now, -3) }],
    declutter_order_meetups: [],
    declutter_free_requests: [],
    declutter_watchlist: [],
    declutter_item_photos: [],
    declutter_handover_talks: [],
    declutter_payouts: [],
    declutter_questions: [],
    // Trades (#12): no trade on the order stages.
    declutter_swap_offers: [],
  };
}

/**
 * SELL-01: declutter_my_cart's seller_state (and pickup_booked) on the seller's own paid lines, from the stage's own
 * bookings, handover rows and problems, so the preview's To do says what the real Selling tab would.
 */
function withSellerFacts(s: DeclutterPreviewSample): DeclutterPreviewSample {
  const sd = s.reads.declutter_seller_delivery_booking as { status?: string; delivered_at?: string | null } | null | undefined;
  return { ...s, cart: s.cart.map((l) => {
    if (l.my_side !== "seller" || !l.order_id || l.order_status !== "paid") return l;
    const h = s.handovers[l.order_id];
    const pickup = l.handover === "porch" || l.handover === "pickup_home" || l.handover === "meetup";
    return { ...l, pickup_booked: pickup ? s.bookings.some((b) => b.order_id === l.order_id && !!b.slot_start) : null, seller_state: {
      set_out_at: h?.set_out_at ?? null, picked_up_at: h?.picked_up_at ?? null, confirmed_at: h?.confirmed_at ?? null,
      seller_confirmed_at: h?.seller_confirmed_at ?? null, no_show_reported_at: h?.no_show_reported_at ?? null, no_show_answer_by: h?.no_show_answer_by ?? null,
      buyer_no_show_reported_at: h?.buyer_no_show_reported_at ?? null, needs_time: sd?.status === "needs_time", move_asked: false,
      delivered_at: sd?.delivered_at ?? null, shipped_at: null, problem_open: s.problems.some((p) => p.order_id === l.order_id),
    } };
  }) };
}

/** The sample for one stage, seen from one side, with the admin standing in as that side's member. */
export function declutterPreviewSample(stage: DeclutterPreviewStage, side: DeclutterPreviewSide, userId: string, now: number = Date.now()): DeclutterPreviewSample {
  return withSellerFacts(stageSample(stage, side, userId, now));
}

function stageSample(stage: DeclutterPreviewStage, side: DeclutterPreviewSide, userId: string, now: number): DeclutterPreviewSample {
  const sellerId = side === "seller" ? userId : OTHER;
  const buyerId = side === "buyer" ? userId : OTHER;
  const line = (over: Partial<CartLine>): CartLine => ({
    line_id: LINE_ID, item_id: ITEM_ID, item_title: "Oak rocking chair (sample)", my_side: side, seller_id: sellerId, price_cents: 4000,
    status: "paid", checkout_by: hoursFrom(now, 20), order_id: ORDER_ID, order_status: "paid", handover: "pickup_home",
    premium_cents: null, total_cents: 4270, porch_ok: true, handovers: ["porch", "meetup", "delivery"], delivery_cents: 0,
    delivery_task_id: null, source: "buy", closed_at: null, ...over,
  });
  const paid = (h: Handover, over: Partial<CartLine> = {}) => line({ handover: h, ...over });
  const otherFirst = side === "seller" ? "Dana" : "Marie";
  const base: DeclutterPreviewSample = {
    stage, side, userId, cart: [], offers: [], items: side === "seller" ? [item(sellerId, now, { status: "sold" })] : [],
    bookings: [], handovers: {}, problems: [], paidCents: [{ order_id: ORDER_ID, paid_cents: 4270 }], haulAway: [], donations: [],
    profiles: [{ id: OTHER, first_name: otherFirst, last_name: "Sample", avatar_url: null }],
    // DEC-172 (20261208010200): the order card names the other party through declutter_order_other_first_name.
    reads: { ...baseReads(now), declutter_order_other_first_name: otherFirst }, tables: baseTables(buyerId, sellerId, now),
  };
  const withReads = (smp: DeclutterPreviewSample, reads: Record<string, unknown>, tables: Record<string, unknown[]> = {}): DeclutterPreviewSample =>
    ({ ...smp, reads: { ...smp.reads, ...reads }, tables: { ...smp.tables, ...tables } });
  switch (stage) {
    case "checkout":
      return { ...base, cart: [line({ status: "in_cart", order_id: null, order_status: null, handover: null, total_cents: null })], items: side === "seller" ? [item(sellerId, now, { status: "reserved" })] : [], paidCents: [] };
    case "paid":
      return { ...base, cart: [paid("pickup_home")], handovers: { [ORDER_ID]: handover(side) } };
    case "booked":
      return withReads({ ...base, cart: [paid("pickup_home")], handovers: { [ORDER_ID]: handover(side) },
        bookings: [{ order_id: ORDER_ID, slot_start: hoursFrom(now, 26), slot_end: hoursFrom(now, 27), porch_mode: null, porch_until: null }] },
        {}, { declutter_orders: baseTables(buyerId, sellerId, now, { start: hoursFrom(now, 26), end: hoursFrom(now, 27) }).declutter_orders });
    case "porch":
      return withReads({ ...base, cart: [paid("porch")], handovers: { [ORDER_ID]: handover(side) },
        bookings: [{ order_id: ORDER_ID, slot_start: hoursFrom(now, 26), slot_end: hoursFrom(now, 30), porch_mode: "day", porch_until: hoursFrom(now, 30) }] },
        {}, { declutter_orders: baseTables(buyerId, sellerId, now, { start: hoursFrom(now, 26), end: hoursFrom(now, 30) }).declutter_orders });
    case "porch_late":
      return withReads({ ...base, cart: [paid("porch")], handovers: { [ORDER_ID]: handover(side) },
        bookings: [{ order_id: ORDER_ID, slot_start: hoursFrom(now, -50), slot_end: hoursFrom(now, -49.5), porch_mode: null, porch_until: null }] },
        {}, { declutter_orders: baseTables(buyerId, sellerId, now, { start: hoursFrom(now, -50), end: hoursFrom(now, -48) }).declutter_orders });
    case "porch_set_out":
      return withReads({ ...base, cart: [paid("porch")], handovers: { [ORDER_ID]: handover(side, { set_out_at: hoursFrom(now, -1), set_out_note: "On the left of the steps." }) },
        bookings: [{ order_id: ORDER_ID, slot_start: hoursFrom(now, -2), slot_end: hoursFrom(now, 3), porch_mode: "day", porch_until: hoursFrom(now, 3) }] },
        {}, { declutter_orders: baseTables(buyerId, sellerId, now, { start: hoursFrom(now, -2), end: hoursFrom(now, 3) }).declutter_orders });
    case "meetup":
      return withReads({ ...base, cart: [paid("meetup")], handovers: { [ORDER_ID]: handover(side) },
        bookings: [{ order_id: ORDER_ID, slot_start: hoursFrom(now, 26), slot_end: hoursFrom(now, 27), porch_mode: null, porch_until: null }] },
        {}, {
          declutter_orders: baseTables(buyerId, sellerId, now, { start: hoursFrom(now, 26), end: hoursFrom(now, 27) }).declutter_orders,
          declutter_order_meetups: [{ order_id: ORDER_ID, spot_name: "BRPD 1st District lobby (sample)", spot_address: "3255 Choctaw Dr, Baton Rouge", spot_lat: 30.47, spot_lng: -91.14, buyer_here_at: null, seller_here_at: null }],
        });
    case "seller_delivery":
      return withReads({ ...base, cart: [paid("seller_delivery", { delivery_cents: 800, total_cents: 5070 })], handovers: { [ORDER_ID]: handover(side) } }, {
        declutter_seller_delivery_booking: {
          order_id: ORDER_ID, side, order_status: "paid", status: "booked", slot_start: hoursFrom(now, 26), slot_end: hoursFrom(now, 27), delivery_cents: 800,
          dropoff_area: "Mid-City, Baton Rouge", handoff: "hand", dropoff_address: "1500 Sample Ave, Baton Rouge, LA 70806", proposed_start: null, proposed_by: null,
          proposals_left: 2, delivered_at: null, delivered_photo_path: null, confirmed_at: null, not_delivered_from: null,
        },
      });
    case "helpr_delivery":
      return withReads({ ...base, cart: [paid("delivery", { delivery_cents: 900, total_cents: 5170, delivery_task_id: TASK_ID })], handovers: { [ORDER_ID]: handover(side) } }, {
        helpr_task_view: {
          task_id: TASK_ID, source_kind: "declutter_order", source_id: ORDER_ID, role: side === "buyer" ? "customer" : "pickup_contact", status: "accepted", size: "small", title: "Oak rocking chair (sample)",
          pickup_area: "Mid-City, Baton Rouge", dropoff_area: "Garden District, Baton Rouge", trip_miles: 3.2, take_home_cents: null, pay_cents: 900, fee_cents: null,
          open_until: hoursFrom(now, 20), latest_pickup_at: hoursFrom(now, 30), pickup_slot_start: hoursFrom(now, 26), accepted_at: hoursFrom(now, -1), picked_up_at: null,
          delivered_at: null, confirmed_at: null, confirmed_by: null, helpr_first_name: "Jordan", pickup_address: null, pickup_lat: null, pickup_lng: null,
          dropoff_address: null, dropoff_lat: null, dropoff_lng: null, pickup_photo_path: null, dropoff_photo_path: null, handed_over_at: null, problem_open: false,
        },
        declutter_delivery_raise_status: { order_id: ORDER_ID, task_status: "accepted", open_until: hoursFrom(now, 20), delivery_cents: 900, raised_cents: 0, can_raise: false, room_cents: 0, raises: [] },
        // No no-show report on an accepted delivery (src/lib/declutter/noHelpr.ts reads null as none).
        helpr_task_no_show_report: null,
      }, {
        // The Helpr has not tapped Start: no live position yet (DeliveryLiveMap shows nothing).
        helpr_task_live_positions: [],
      });
    case "handed_over":
      return withReads({ ...base, cart: [paid("pickup_home", { order_status: "handed_over" })],
        handovers: { [ORDER_ID]: handover(side, { status: "handed_over", confirmed_at: hoursFrom(now, -3), confirmed_by: "buyer", picked_up_at: hoursFrom(now, -3) }) } },
        { declutter_refund_request_view: noRefundAsked(side, now), declutter_i_reviewed: false });
    case "refund":
      // Q2630: a refunded order says how much came back (declutter_my_refunded_cents): here the whole $42.70.
      return withReads({ ...base, cart: [paid("pickup_home", { order_status: "refunded", closed_at: hoursFrom(now, -5) })], handovers: { [ORDER_ID]: handover(side) } },
        { declutter_my_refunded_cents: [{ order_id: ORDER_ID, refunded_cents: 4270 }] });
    case "problem_seller":
      // Audit 1102c P5 (Q2623): a problem the SELLER reported (the old sample always said the buyer did).
      return withReads({ ...base, cart: [paid("pickup_home")], handovers: { [ORDER_ID]: handover(side) },
        problems: [{ id: PROBLEM_ID, order_id: ORDER_ID, reporter_side: "seller", reason: "other" }] }, {
        declutter_order_problem: { id: PROBLEM_ID, reporter_side: "seller", reason: "other", note: "The buyer asked me to bring it to them instead (sample).", photo_paths: [], status: "open", created_at: hoursFrom(now, -2), other_side_note: null, other_side_photo_paths: [], other_side_at: null },
      });
    case "problem":
      return withReads({ ...base, cart: [paid("pickup_home")], handovers: { [ORDER_ID]: handover(side) },
        problems: [{ id: PROBLEM_ID, order_id: ORDER_ID, reporter_side: "buyer", reason: "not_as_described" }] }, {
        declutter_order_problem: { id: PROBLEM_ID, reporter_side: "buyer", reason: "not_as_described", note: "The back leg is cracked (sample).", photo_paths: [], status: "open", created_at: hoursFrom(now, -2), other_side_note: null, other_side_photo_paths: [], other_side_at: null },
      });
    case "cancelled":
      // Audit 1102c P5 (Q2623): the checkout ran out, so the item goes back up for sale: it stays live for the seller.
      return { ...base, cart: [line({ status: "missed", order_id: null, order_status: null, handover: null, total_cents: null, closed_at: hoursFrom(now, -6) })],
        items: side === "seller" ? [item(sellerId, now)] : [], paidCents: [] };
    case "haul_away":
      return { ...base, cart: [], paidCents: [], items: side === "seller" ? [item(sellerId, now, { delivery_size: "large" })] : [],
        haulAway: side === "seller" ? [{ item_id: ITEM_ID, title: "Oak rocking chair (sample)", description: "Solid oak.", delivery_size: "large", item_status: "live",
          state: "eligible", eligible_at: hoursFrom(now, -24), job_id: null, pickup_group: "g1", photo_paths: [], job_hold: null }] : [] };
    case "donation":
      // Audit 1102c P5 (Q2623): a charity is chosen while the item is live (20261027222743 refuses other states), on
      // the haul-away card; the old sample had the item withdrawn and no haul-away row, so nothing about it drew.
      return withReads({ ...base, cart: [], paidCents: [], items: side === "seller" ? [item(sellerId, now, { delivery_size: "large" })] : [],
        haulAway: side === "seller" ? [{ item_id: ITEM_ID, title: "Oak rocking chair (sample)", description: "Solid oak.", delivery_size: "large", item_status: "live",
          state: "eligible", eligible_at: hoursFrom(now, -24), job_id: null, pickup_group: "g1", photo_paths: [], job_hold: null }] : [],
        donations: side === "seller" ? [{ item_id: ITEM_ID, item_title: "Oak rocking chair (sample)", partner_name: "St. Vincent de Paul (sample)",
          partner_address: "220 St Vincent St, Baton Rouge", chosen_at: hoursFrom(now, -30), donated_at: null, receipt: false }] : [] }, {
        declutter_donation_partners_near: [{ id: "00000000-0000-4000-d000-000000000062", name: "St. Vincent de Paul (sample)", address: "220 St Vincent St, Baton Rouge", parish: "East Baton Rouge", takes: "Furniture, housewares", miles: 3.4, chosen: true }],
      });
    case "offer_open":
    case "offer_countered":
    case "offer_accepted": {
      // Audit 1102c P6 (Q2624): an offer under the asking price, then the seller's counter, then accepted (in the cart to pay).
      const countered = stage !== "offer_open";
      const offer: MyOffer = {
        offer_id: OFFER_ID, item_id: ITEM_ID, item_title: "Oak rocking chair (sample)", my_side: side, amount_cents: countered ? 3600 : 3200,
        awaiting: stage === "offer_countered" ? "buyer" : "seller", status: stage === "offer_accepted" ? "accepted" : "open",
        respond_by: hoursFrom(now, 20), counter_count: countered ? 1 : 0, current_price_cents: 4000,
        floor_price_cents: side === "seller" ? 3000 : null, updated_at: hoursFrom(now, -1),
      };
      if (stage !== "offer_accepted") {
        return { ...base, offers: [offer], paidCents: [], items: side === "seller" ? [item(sellerId, now)] : [] };
      }
      return { ...base, offers: [offer], paidCents: [], items: side === "seller" ? [item(sellerId, now, { status: "reserved" })] : [],
        cart: [line({ status: "in_cart", price_cents: 3600, order_id: null, order_status: null, handover: null, total_cents: null, source: "offer" })] };
    }
    case "cart_two":
      // Audit 1102c P6 (Q2624): two items from one seller in the cart (one checkout, one handover). No bundle discount set.
      return withReads({ ...base, paidCents: [],
        items: side === "seller" ? [item(sellerId, now, { status: "reserved" }), item(sellerId, now, { id: ITEM2_ID, title: "Brass floor lamp (sample)", status: "reserved", price_cents: 1500, current_price_cents: 1500 })] : [],
        cart: [line({ status: "in_cart", order_id: null, order_status: null, handover: null, total_cents: null }),
          line({ line_id: LINE2_ID, item_id: ITEM2_ID, item_title: "Brass floor lamp (sample)", price_cents: 1500, status: "in_cart", order_id: null, order_status: null, handover: null, total_cents: null })] },
        { declutter_bundle_preview: 0 });
    case "refund_asked":
    case "refund_offered": {
      // Audit 1102c P6 (Q2624): after the handover the buyer asks for a refund; then the seller offers part of it back.
      const offered = stage === "refund_offered";
      return withReads({ ...base, cart: [paid("pickup_home", { order_status: "handed_over" })],
        handovers: { [ORDER_ID]: handover(side, { status: "handed_over", confirmed_at: hoursFrom(now, -5), confirmed_by: "buyer", picked_up_at: hoursFrom(now, -5) }) } }, {
        declutter_i_reviewed: false,
        declutter_refund_request_view: {
          order_id: ORDER_ID, side, handed_over: true, can_drop_off: true, window_ends_at: hoursFrom(now, 19), can_ask: false, can_report: false,
          items_cents: 4000, full_refund_cents: 4100, delivery_kept_cents: 0,
          request: {
            id: REFUND_ID, status: offered ? "offered" : "open", reason: "damaged", note: "One rocker is cracked (sample).", answer_by: hoursFrom(now, 22),
            offer_cents: offered ? 2000 : null, offer_answer_by: offered ? hoursFrom(now, 23) : null, declined_at: null, return_by: null, returned_at: null,
            report_until: null, refund_cents: null, refund_status: null, created_at: hoursFrom(now, -2), photo_paths: [],
          },
        },
      });
    }
    case "no_show":
      // Audit 1102c P6 (Q2624): the pickup time passed, the buyer reported that the seller didn't show; the seller has 24 hours to answer.
      return withReads({ ...base, cart: [paid("pickup_home")],
        handovers: { [ORDER_ID]: handover(side, { no_show_reported_at: hoursFrom(now, -1), no_show_answer_by: hoursFrom(now, 23) }) },
        bookings: [{ order_id: ORDER_ID, slot_start: hoursFrom(now, -3), slot_end: hoursFrom(now, -2), porch_mode: null, porch_until: null }] },
        {}, { declutter_orders: baseTables(buyerId, sellerId, now, { start: hoursFrom(now, -3), end: hoursFrom(now, -2) }).declutter_orders });
    case "delivered":
      // Audit 1102c P6 (Q2624): the seller delivered and marked it, with a photo; the buyer's "I got it" is next.
      return withReads({ ...base, cart: [paid("seller_delivery", { delivery_cents: 800, total_cents: 5070 })], handovers: { [ORDER_ID]: handover(side) } }, {
        declutter_seller_delivery_booking: {
          order_id: ORDER_ID, side, order_status: "paid", status: "booked", slot_start: hoursFrom(now, -2), slot_end: hoursFrom(now, -1), delivery_cents: 800,
          dropoff_area: "Mid-City, Baton Rouge", handoff: "hand", dropoff_address: "1500 Sample Ave, Baton Rouge, LA 70806", proposed_start: null, proposed_by: null,
          proposals_left: 2, delivered_at: hoursFrom(now, -1), delivered_photo_path: "sample/delivered.jpg", confirmed_at: null, not_delivered_from: null,
        },
      });
    case "reviewed":
      // Audit 1102c P6 (Q2624): handed over, and this side has left its review.
      return withReads({ ...base, cart: [paid("pickup_home", { order_status: "handed_over" })],
        handovers: { [ORDER_ID]: handover(side, { status: "handed_over", confirmed_at: hoursFrom(now, -26), confirmed_by: "buyer", picked_up_at: hoursFrom(now, -26) }) } },
        { declutter_i_reviewed: true, declutter_both_reviewed: false, declutter_refund_request_view: noRefundAsked(side, now) });
    case "free_asked":
    case "free_picked":
    case "free_missed": {
      // Q2624 rest (Builder 185): a FREE listing (price 0; porch or the giver's door only, 20261027170717). Asked: the
      // asker waits on the giver's pick, and the giver's listing shows "Requests (1)". Picked: the asker has it in the
      // cart to confirm (no payment page), and it is reserved for the giver. Missed: the picked asker let it run out,
      // so free asks are paused for 30 days and the item is back up for the giver.
      const freeItem = (over: Partial<DeclutterItem> = {}) =>
        item(sellerId, now, { price_cents: 0, current_price_cents: 0, accepts_offers: false, handovers: ["porch"], ...over });
      const freeLine = (over: Partial<CartLine>) => line({ price_cents: 0, order_id: null, order_status: null, handover: null, total_cents: null,
        handovers: ["porch"], ...over });
      const ask = { id: FREE_ASK_ID, item_id: ITEM_ID, seller_id: sellerId, requester_id: buyerId, status: "open", created_at: hoursFrom(now, -3),
        declutter_items: { title: "Oak rocking chair (sample)" } };
      const freeBase: DeclutterPreviewSample = { ...base, paidCents: [] };
      if (stage === "free_asked") {
        return withReads({ ...freeBase, items: side === "seller" ? [freeItem()] : [] }, {
          declutter_free_requests_for_item: [{ request_id: FREE_ASK_ID, requester_id: buyerId, display_name: "Marie S.", avg_rating: 4.8, review_count: 6,
            created_at: hoursFrom(now, -3), pickup_at: hoursFrom(now, 26) }],
        }, { declutter_free_requests: [ask] });
      }
      if (stage === "free_picked") {
        return { ...freeBase, items: side === "seller" ? [freeItem({ status: "reserved" })] : [], cart: [freeLine({ status: "in_cart" })] };
      }
      return withReads({ ...freeBase, items: side === "seller" ? [freeItem()] : [],
        cart: [freeLine({ status: "missed", closed_at: hoursFrom(now, -6) })] },
        { declutter_my_free_pause: side === "buyer" ? hoursFrom(now, 24 * 29) : null });
    }
    case "trade_offer_open":
    case "trade_accepted":
    case "trade_one_checked_out":
    case "trade_completed":
    case "trade_lapsed":
    case "trade_voided":
      return tradeSample(stage, base, sellerId, now);
    case "donated":
      // The donation job is done: the receipt (the item, the date, the charity; never a value).
      return { ...base, cart: [], paidCents: [], items: side === "seller" ? [item(sellerId, now, { status: "withdrawn" })] : [],
        donations: side === "seller" ? [{ item_id: ITEM_ID, item_title: "Oak rocking chair (sample)", partner_name: "St. Vincent de Paul (sample)",
          partner_address: "220 St Vincent St, Baton Rouge", chosen_at: hoursFrom(now, -72), donated_at: hoursFrom(now, -20), receipt: true }] : [] };
  }
}

type TradeStage = Extract<DeclutterPreviewStage, `trade_${string}`>;
type TradeLineState = "none" | "in_cart" | "paid" | "handed_over" | "missed";

/**
 * Trades audit 11-08 #12: one trade, the seller's chair for the buyer's lamp. Each side gets the other's item as a $0
 * cart line (source "swap"); the trade row (declutter_swap_offers, as fetchMyTrades reads it) carries both lines.
 * buyer_line: the trade buyer gets the chair (ORDER_ID once checked out); seller_line: the seller gets the lamp (ORDER2_ID).
 * The cart carries only the chair's line, from the side shown (an admin stands in on ONE side: adminDeclutterPreviewIsInert).
 */
function tradeSample(stage: TradeStage, base: DeclutterPreviewSample, sellerId: string, now: number): DeclutterPreviewSample {
  const side = base.side;
  const [status, buyerGets, sellerGets]: [string, TradeLineState, TradeLineState] =
    stage === "trade_offer_open" ? ["open", "none", "none"]
      : stage === "trade_accepted" ? ["accepted", "in_cart", "in_cart"]
        : stage === "trade_one_checked_out" ? ["accepted", "paid", "in_cart"]
          : stage === "trade_completed" ? ["completed", "handed_over", "handed_over"]
            : stage === "trade_lapsed" ? ["lapsed", "missed", "missed"]
              : ["voided", "none", "none"];
  const chair = { id: ITEM_ID, title: "Oak rocking chair (sample)", current_price_cents: 4000 };
  const lamp = { id: ITEM2_ID, title: "Brass floor lamp (sample)", current_price_cents: 3500 };
  const lineRef = (st: TradeLineState, orderId: string) =>
    st === "none" ? null : { status: st === "handed_over" ? "paid" : st, order_id: st === "paid" || st === "handed_over" ? orderId : null };
  const trade = { id: TRADE_ID, status, respond_by: hoursFrom(now, 30), created_at: hoursFrom(now, -18), item: chair, offered: lamp,
    buyer_line: lineRef(buyerGets, ORDER_ID), seller_line: lineRef(sellerGets, ORDER2_ID) };
  const other = side === "seller" ? base.profiles[0].id : sellerId;
  // The chair's $0 line (the trade buyer gets it), seen from the side shown, like every stage: the buyer's cart line,
  // or the seller's "Traded, they're choosing a pickup" / sale to hand over. The lamp's line lives on the trade row.
  const st = buyerGets;
  const done = st === "paid" || st === "handed_over";
  const cart: CartLine[] = st === "none" ? [] : [{
    line_id: LINE_ID, item_id: chair.id, item_title: chair.title, my_side: side, seller_id: sellerId,
    price_cents: 0, status: st === "handed_over" ? "paid" : st, checkout_by: hoursFrom(now, 30),
    order_id: done ? ORDER_ID : null, order_status: st === "paid" ? "paid" : st === "handed_over" ? "handed_over" : null,
    handover: done ? "porch" : null, premium_cents: null, total_cents: done ? 0 : null,
    porch_ok: true, handovers: ["porch"], delivery_cents: 0, delivery_task_id: null, source: "swap",
    closed_at: st === "missed" ? hoursFrom(now, -2) : null,
  }];
  const paidOrders = cart.filter((l) => l.order_id);
  const myItem = side === "seller"
    ? item(sellerId, now, { accepts_trades: true, handovers: ["porch"], status: st === "in_cart" ? "reserved" : done ? "sold" : "live" })
    : item(base.userId, now, { id: ITEM2_ID, title: lamp.title, price_cents: 3500, current_price_cents: 3500, handovers: ["porch"],
      status: sellerGets === "in_cart" ? "reserved" : sellerGets === "handed_over" ? "sold" : "live" });
  const orderRow = (l: CartLine) => ({ id: l.order_id, buyer_id: side === "buyer" ? base.userId : other, seller_id: sellerId,
    status: l.order_status, total_cents: 0, paid_at: hoursFrom(now, -3), book_by: hoursFrom(now, 45), pickup_slot_start: null, pickup_slot_end: null });
  return {
    ...base, cart, offers: [], items: [myItem],
    paidCents: paidOrders.map((l) => ({ order_id: l.order_id as string, paid_cents: 0 })),
    handovers: Object.fromEntries(paidOrders.map((l) => [l.order_id as string, { order_id: l.order_id as string, status: l.order_status as string,
      side: l.my_side, confirmed_at: l.order_status === "handed_over" ? hoursFrom(now, -1) : null, set_out_at: null, set_out_photo_path: null,
      picked_up_at: l.order_status === "handed_over" ? hoursFrom(now, -1) : null }])) as Record<string, MyHandover>,
    reads: { ...base.reads, ...(buyerGets === "handed_over" ? { declutter_i_reviewed: false, declutter_both_reviewed: false } : {}) },
    tables: { ...base.tables, declutter_swap_offers: [trade], declutter_orders: paidOrders.map(orderRow),
      declutter_cart_items: cart.map((l) => ({ order_id: l.order_id, item_id: l.item_id, item_title: l.item_title, created_at: hoursFrom(now, -18) })) },
  };
}
