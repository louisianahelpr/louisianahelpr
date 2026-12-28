/**
 * declutter-checkout — the Stripe step of a Declutter sale
 * (docs/specs/declutter-auctions.md rows 6, 13, 19-22, 38, 59-62; B30, B38,
 * B44, B45). Two actions:
 *
 *   pay          { seller_id, handover }  The BUYER checks out their cart lines
 *                for one seller. declutter_start_checkout runs AS THE BUYER
 *                (every rule is in SQL: cart, deadline, seller, handover) and
 *                freezes ONE order. This opens a Stripe Checkout page for
 *                exactly that order's total_cents (separate charges and
 *                transfers: no transfer_data, the money stays on the platform
 *                until slice 4's handover), records it with
 *                declutter_attach_checkout_session, and returns its URL. The
 *                buyer pays on Stripe's page; NOTHING here charges a card.
 *                  - Idempotent: the same order's open page is returned; one
 *                    Stripe idempotency key per order per minute, and the
 *                    database keeps the first page it was given.
 *                  - A superseded order's page is expired at once; a page that
 *                    timed out unpaid retires its order and a fresh one is made.
 *                  - Pages live 30 min (Stripe's minimum), so a page opened
 *                    before the checkout deadline is dead before the sweep's
 *                    1 h grace ends (B45).
 *   cancel_sale  { item_id }  The SELLER backs out of an accepted, unpaid sale
 *                (declutter_seller_cancel_sale AS THE SELLER: seller strike,
 *                row 19), then the page the buyer may have open is expired so
 *                the dead order cannot be paid (B45). A payment that still
 *                lands is refunded by the webhook (B40).
 *
 *   delivery_quote { seller_id, address }  Slice 5 (Helpr delivery, rows 29-30,
 *                38): the BUYER's drop-off address is geocoded HERE (never typed
 *                coordinates: the price is measured from this point), stored with
 *                declutter_set_delivery_dropoff (service only), and the price for
 *                the cart with that seller is returned from
 *                declutter_delivery_quote AS THE BUYER. Nothing is charged.
 *   pay with handover 'delivery' adds the frozen delivery fee as its own line.
 *   raise_pay  { order_id, raise_cents }  Q1929 (row 40): the BUYER raises the
 *                pay of a delivery no Helpr has taken. declutter_delivery_raise_start
 *                AS THE BUYER (every rule in SQL), then a second Stripe page for
 *                the raise + its card fee only, tied to the order (metadata
 *                kind declutter_raise, the order's transfer group). The webhook
 *                applies it only once it is paid.
 *
 *   delivery_tip { task_id, tip_cents, tip_attempt_id }  Q2453: the BUYER tips
 *                the Helpr of a delivery that is done. helpr_task_tip_start AS
 *                THE BUYER (every rule in SQL), then a Stripe page that follows
 *                the job tip (create-payment action "tip") EXACTLY: a
 *                destination charge to the Helpr's own account for
 *                tipChargeBreakdown's charge, application fee = the card fee,
 *                so the Helpr receives the whole tip (_shared/tipFees.ts); the
 *                same payout-account, payout-hold and ban-review refusals; the
 *                attempt id keys the page. The webhook marks it paid
 *                (metadata kind declutter_delivery_tip).
 *
 *   bump { item_id, days, bump_attempt_id }  VD-10 (owner 2026-12-11, "$1 a day or $5 for 7 days"): the SELLER
 *                pays to move their live listing to the top of Browse. declutter_bump_start AS THE SELLER decides the
 *                price from the days in SQL (1 -> $1, 7 -> $5; never the request's number), then a platform charge
 *                page for exactly that amount (nobody else is paid). Real money in live mode (owner 2026-12-11
 *                11:35 PM, "Yes, charge real money"); a test account pays in test mode. The webhook (metadata kind
 *                declutter_bump) marks it paid once and extends bumped_until (declutter_bump_paid).
 *
 *   seller_delivery_quote { seller_id, address? }  The seller delivers
 *                (20261027153244, switch 'declutter_seller_delivery'): with an
 *                address, it is geocoded HERE and stored exactly as for Helpr
 *                delivery; then declutter_seller_delivery_offer AS THE BUYER
 *                answers: available or why not, the seller's rate, the open
 *                times. Nothing is charged and no distance is returned.
 *   pay with handover 'seller_delivery', slot_start (an ISO time from the
 *                offer's slots) and handoff ('leave' | 'hand', the buyer's door
 *                choice): declutter_start_checkout holds the slot and freezes
 *                the rate; the rate is its own "Seller delivery" line.
 *
 *   remove_line { line_id }  DEC-129: the BUYER removes a cart line whose page
 *                they left open: the page is closed on Stripe, then
 *                declutter_remove_cart_item runs AS THE BUYER.
 *
 * Row 62: no switch check for pay/cancel_sale. Both only finish a sale that was
 * already agreed; starting anything new (offer, Buy, a card, a delivery) needs
 * the switch: delivery_quote checks it here, and declutter_start_checkout
 * refuses 'delivery' without it.
 * Stripe mode (owner 2026-10-12): test accounts on the TEST key, everyone else
 * live; a buyer and seller of different kinds cannot trade (409).
 */
import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import { refuseStaleTerms } from "../_shared/requireCurrentTerms.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { buildRedirectUrl, isNativeRequest } from "../_shared/appUrl.ts";
import { NONTAXABLE_TAX_CODE } from "../_shared/salesTax.ts";
import { threeDSecureOptions } from "../_shared/threeDSecure.ts";
import { requireFeature } from "../_shared/featureSwitch.ts";
import { insideStartWindow, paidCheckoutLines } from "../_shared/paidCheckoutLines.ts";
import { anyPagePaid, checkoutSurface, pageAnswer, pageServes, surfaceKeySuffix, surfaceRedirects } from "../_shared/embeddedCheckout.ts";
import { geocodeDropoff, plausibleAddress, type AppleMapsAccess } from "../_shared/geocodeDropoff.ts";
import { type RouteStore, routeInBackground, storeRoutedMiles } from "../_shared/appleRoutes.ts";
import { mapkitKeyFromEnv, signMapkitJwt } from "../_shared/mapkitJwt.ts";
import { postSlackOpsAlert } from "../_shared/slack-alerts.ts";
import { storedStripeCustomer, StripeCustomerUnavailable, withStoredWalletCustomer, withWalletCustomer } from "../_shared/stripeCustomer.ts";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { emailDeclutterGiftPaid } from "../_shared/declutterSellerEmail.ts";
import { declutterCheckoutLineName, declutterPurchaseLines } from "../_shared/declutterCheckoutName.ts";
import { TIP_MAX_CENTS, TIP_MIN_CENTS, TIP_PAYMENT_METHOD_TYPES, tipChargeBreakdown } from "../_shared/tipFees.ts";
import { checkIdentityHold, checkPayoutHold, PAYOUT_HELD_CODE } from "../_shared/payoutHold.ts";
import { noteDestinationChargeRefused } from "../_shared/livePayoutHold.ts";
import { loadBanReviewUsers } from "../_shared/banReview.ts";
import {
  sessionIdMode,
  stripeModeForParties,
  stripeModeRefusedResponse,
  StripeModeRefused,
  stripeSecretKeyFor,
} from "../_shared/stripeMode.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Stripe's minimum Checkout lifetime is 30 minutes; one more for clock skew. */
const PAGE_LIFETIME_S = 31 * 60;
const TRY_AGAIN = "We couldn't open the payment page just now. Please try again.";
/**
 * M4 (Declutter buy audit 11-08): shown above Pay on every Declutter order page, a first buy included (Stripe
 * custom_text), since the page saves the card (setup_future_usage). The "Card saved" notice says the same in the past tense
 * (declutter_save_card, 20261108202546). Guard: src/test/declutterNoticesEmail.test.ts.
 */
const CARD_SAVE_CONSENT =
  "We'll save this card so your next Declutter buy is quicker. It's only charged when you tap Pay, or for automatic tips or repeating jobs if you turn those on.";

type OrderRow = {
  order_id: string;
  items_cents: number;
  premium_cents: number;
  tax_cents: number;
  total_cents: number;
  superseded_session_id: string | null;
  checkout_session_id: string | null;
  /** Slice 5: the Helpr delivery fee frozen on the order (absent before slice 5 = 0). */
  delivery_cents?: number | null;
  /** Shipping S3 (20261101201500): the postage frozen from the buyer's quote (0 for every other way). */
  shipping_cents?: number | null;
};

/** An RPC refusal as the app's error code (the SQL message) + a status. */
function rpcRefusal(error: { message?: string; code?: string; hint?: string }): Response {
  const status = error.code === "P0002" || error.code === "PT404" ? 404 : error.code === "42501" ? 403 : error.code === "22023" ? 400 : 409;
  return json({ error: error.message ?? "refused", hint: error.hint ?? null }, status);
}

// deno-lint-ignore no-explicit-any
type Db = any;

/** Expire a Stripe page; an already-finished one is fine. Never throws. */
async function expirePage(stripe: Stripe, sessionId: string): Promise<void> {
  try {
    await stripe.checkout.sessions.expire(sessionId);
  } catch (e) {
    // Stripe refuses to expire a page that is already complete or expired:
    // either way it can no longer take a new payment. Logged, not fatal.
    console.log(JSON.stringify({ event: "declutter_page_expire_skipped", session: sessionId, detail: String(e).slice(0, 200) }));
  }
}

/**
 * After Stripe refused to expire an open page: it refuses a page that was paid meanwhile, but a 5xx, a rate limit or a
 * dropped connection throws too. So the page is read again, and the buyer is told "paid" only when it IS complete;
 * anything else is a try-again (lh-silent-failure review 11-27). A failed re-read throws (a 5xx), never "paid".
 */
async function refusedExpireAnswer(stripe: Stripe, sessionId: string, orderId: string, e: unknown): Promise<Response> {
  console.log(JSON.stringify({ event: "declutter_page_expire_refused", session: sessionId, detail: String(e).slice(0, 200) }));
  const again = await stripe.checkout.sessions.retrieve(sessionId);
  return again.status === "complete" ? json({ paid: true, order_id: orderId }) : json({ error: TRY_AGAIN }, 503);
}

/** B110: the pickups whose day and time the buyer may choose at checkout. */
const PICKUP_TIMED = ["porch", "pickup_home", "meetup"];

async function startCheckout(asBuyer: Db, sellerId: string, handover: string, slotStart: string | null, handoff: string | null,
  quoteId: string | null = null): Promise<{ row?: OrderRow; refusal?: Response }> {
  // p_slot_start and p_handoff for a seller delivery; p_slot_start alone for a pickup whose time the buyer chose at
  // checkout (B110, 20261101191500); p_quote_id for a shipped order (Shipping S3, 20261101201500: the buyer's stored
  // ship-rates quote; the RPC prices it, never this function). Every other call is the same call as before.
  const args = handover === "ship"
    ? { p_seller_id: sellerId, p_handover: handover, p_quote_id: quoteId }
    : handover === "seller_delivery"
    ? { p_seller_id: sellerId, p_handover: handover, p_slot_start: slotStart, p_handoff: handoff }
    : slotStart && PICKUP_TIMED.includes(handover)
      ? { p_seller_id: sellerId, p_handover: handover, p_slot_start: slotStart }
      : { p_seller_id: sellerId, p_handover: handover };
  const { data, error } = await asBuyer.rpc("declutter_start_checkout", args);
  if (error) return { refusal: rpcRefusal(error) };
  const row = (Array.isArray(data) ? data[0] : data) as OrderRow | undefined;
  if (!row?.order_id) return { refusal: json({ error: TRY_AGAIN }, 500) };
  return { row };
}

/**
 * Row 101: would declutter_start_checkout refuse porch for this buyer's cart
 * with this seller (an item whose seller turned porch off)? Asked only before
 * closing an open page to switch it TO porch, so a request the RPC refuses
 * does not cost the buyer their open page (lh-money-escrow review, porch
 * default #1). The RPC stays the protection; this is only the order of steps.
 * null = could not tell (the caller answers "try again").
 */
/**
 * B112 (B110 leftover 3): a changed pickup time is checked BEFORE the buyer's open page is closed, by the rule
 * declutter_start_checkout applies (20261101191500): ahead, inside the 7-day pickup deadline, and inside the order's
 * hours (declutter_checkout_pickup_end, read on the open order and its frozen place). Before this, the page was closed
 * first and the RPC then refused the new time, so an invalid pick cost the buyer that page. The RPC stays the
 * protection; this only keeps the page open when it would refuse. Null: the time passes.
 */
/**
 * DEC-123: what the order's gift card pays toward it (cents 0 with none) and which gift that is; null when it cannot be
 * read (the caller says try again rather than guess). A missing row is not "no gift" either.
 */
async function orderGift(admin: Db, orderId: string): Promise<{ cents: number; cardId: string | null } | null> {
  const { data, error } = await admin.from("declutter_orders").select("gift_cents, gift_card_id").eq("id", orderId).maybeSingle();
  if (error || !data) {
    console.error(`[declutter-checkout] order ${orderId} gift read failed: ${error?.message ?? "no row"}`);
    return null;
  }
  const row = data as { gift_cents?: number | null; gift_card_id?: string | null };
  return { cents: Number(row.gift_cents ?? 0), cardId: row.gift_card_id ?? null };
}

/**
 * DEC-122 (review 2): declutter_start_checkout starts a NEW page only for lines inside their hold + 10 min (BUY-1). Asked
 * before a page is closed to be replaced, so a buyer is never left with no page. answer null: a new page can start; else
 * the answer to send, with tooLate true for new_page_too_late (a refusal) and false when the check itself failed (503).
 */
async function newPageTooLate(admin: Db, buyerId: string, sellerId: string): Promise<{ answer: Response | null; tooLate: boolean }> {
  const { error } = await admin.rpc("declutter_new_page_in_time", { p_buyer: buyerId, p_seller: sellerId });
  if (!error) return { answer: null, tooLate: false };
  if (error.message !== "new_page_too_late") {
    console.error(`[declutter-checkout] new page window check failed: ${error.message}`);
    return { answer: json({ error: TRY_AGAIN }, 503), tooLate: false };
  }
  return { answer: rpcRefusal(error), tooLate: true };
}

async function pickupTimeRefused(admin: Db, orderId: string, sellerId: string, handover: string, slotStart: string): Promise<Response | null> {
  const t = Date.parse(slotStart);
  const now = Date.now();
  if (!(t > now) || t + 30 * 60_000 > now + 7 * 86_400_000) {
    return json({ error: "invalid_slot", hint: "Pick a pickup time in the future, within the next 7 days." }, 400);
  }
  const { data: end, error } = await admin.rpc("declutter_checkout_pickup_end", {
    p_order_id: orderId, p_seller: sellerId, p_handover: handover, p_start: slotStart,
  });
  if (error) {
    console.error(`[declutter-checkout] pickup time pre-check failed: ${error.message}`);
    return json({ error: TRY_AGAIN }, 503);
  }
  if (!end) return json({ error: "invalid_slot", hint: "Pick a time inside the seller's pickup times." }, 400);
  return null;
}

/**
 * DEC-141: has the buyer's cart with this seller changed since the open order was made (a line added or gone)?
 * declutter_start_checkout replaces the order for different lines, so the open page must be closed FIRST, like a changed
 * time or spot: a payment on a page whose order was superseded first is refunded as buyer_restarted_checkout, which keeps
 * the card cost. Compares the paid-checkout lines now (in the cart, hold not over) with the lines the order carries.
 * null = could not tell.
 */
async function linesChangedSinceOrder(admin: Db, buyerId: string, sellerId: string, orderId: string): Promise<boolean | null> {
  const [now, onOrder] = await Promise.all([
    admin.from("declutter_cart_items").select("id, item_id, price_cents, source, checkout_by, created_at, order_id")
      .eq("buyer_id", buyerId).eq("seller_id", sellerId).eq("status", "in_cart").gt("checkout_by", new Date().toISOString()),
    admin.from("declutter_cart_items").select("id").eq("order_id", orderId).eq("status", "in_cart"),
  ]);
  if (now.error || onOrder.error) {
    console.error(`[declutter-checkout] cart lines read failed: ${(now.error ?? onOrder.error)!.message}`);
    return null;
  }
  // Same window rule as declutter_start_checkout's line list: a line off the order counts only inside its hold + 10 min.
  const current = insideStartWindow(
    paidCheckoutLines((now.data ?? []) as { id: string; item_id: string; price_cents: number; source: string | null; checkout_by: string | null; created_at: string; order_id: string | null }[]),
    orderId,
  ).map((l) => l.id).sort();
  const carried = ((onOrder.data ?? []) as { id: string }[]).map((l) => l.id).sort();
  return current.length !== carried.length || current.some((id, i) => id !== carried[i]);
}

async function porchRefused(admin: Db, buyerId: string, sellerId: string): Promise<boolean | null> {
  const { data: lines, error: linesErr } = await admin.from("declutter_cart_items").select("item_id, price_cents, source, checkout_by")
    .eq("buyer_id", buyerId).eq("seller_id", sellerId).eq("status", "in_cart");
  if (linesErr) {
    console.error(`[declutter-checkout] cart read failed: ${linesErr.message}`);
    return null;
  }
  // FTU-1761: the lines the paid checkout takes (a free claim has its own free card).
  const ids = paidCheckoutLines((lines ?? []) as { item_id: string; price_cents: number; source: string | null; checkout_by: string | null }[])
    .map((l) => l.item_id);
  if (ids.length === 0) return false;
  const { data: off, error: offErr } = await admin.from("declutter_items").select("id").in("id", ids).eq("porch_ok", false).limit(1);
  if (offErr) {
    console.error(`[declutter-checkout] porch read failed: ${offErr.message}`);
    return null;
  }
  return ((off ?? []) as unknown[]).length > 0;
}

/**
 * Owner 2026-10-28: would declutter_start_checkout refuse this way because an item in the buyer's cart with
 * this seller does not offer it (declutter_items.handovers; NULL = an older item, every way)? Asked only
 * before closing an open page to switch it, as porchRefused. null = could not tell. Before migration
 * 20261028235247 reaches prod the column is missing (42703): nothing is refused for it then.
 */
async function handoverNotOffered(admin: Db, buyerId: string, sellerId: string, handover: string): Promise<boolean | null> {
  // Shipping S3: 'ship' is not one of the ticked ways; the RPC checks every item has a parcel (ship_preset) instead.
  if (handover === "ship") return false;
  // The lines the RPC groups: in the cart and not past their checkout time (review nit 6).
  const { data: lines, error: linesErr } = await admin.from("declutter_cart_items").select("item_id, price_cents, source, checkout_by")
    .eq("buyer_id", buyerId).eq("seller_id", sellerId).eq("status", "in_cart").gt("checkout_by", new Date().toISOString());
  if (linesErr) {
    console.error(`[declutter-checkout] cart read failed: ${linesErr.message}`);
    return null;
  }
  // FTU-1761: the lines the paid checkout takes (a free claim has its own free card).
  const cart = paidCheckoutLines((lines ?? []) as { item_id: string; price_cents: number; source: string | null; checkout_by: string | null }[]);
  const ids = cart.map((l) => l.item_id);
  if (ids.length === 0) return false;
  const { data: items, error: itemsErr } = await admin.from("declutter_items").select("id, handovers, porch_ok, price_cents").in("id", ids);
  if (itemsErr) {
    if ((itemsErr as { code?: string }).code === "42703") return false;
    console.error(`[declutter-checkout] handovers read failed: ${itemsErr.message}`);
    return null;
  }
  const rows = (items ?? []) as { handovers: string[] | null; porch_ok: boolean | null; price_cents: number }[];
  if (!rows.some((i) => Array.isArray(i.handovers))) return false;
  // Paid only when every line and its item carry a price (as the SQL rule's all_paid).
  const allPaid = cart.every((l) => l.price_cents > 0) && rows.length > 0 && rows.every((i) => i.price_cents > 0);
  // An older line allows every way, but not porch when its porch is off (as the SQL rule).
  return handoverRefusedFor(rows.map((i) => (Array.isArray(i.handovers) ? i.handovers
    : i.porch_ok === false ? ["pickup_home", "seller_delivery", "meetup", "delivery"] : null)), handover, allPaid);
}

/**
 * declutter_handover_refused, the same rule (20261030045905): Helpr delivery is never refused for paid lines
 * (owner 2026-10-29, DC-4: buyers can always choose it); any other way must be one every line allows (NULL =
 * every way). No fallback to the seller's door (owner 2026-10-28, Q2462 #3730): when none works, the buyer and
 * seller talk it through in the app (declutter_open_handover_talk).
 */
function handoverRefusedFor(lineWays: (string[] | null)[], handover: string, allPaid: boolean): boolean {
  const ticked = lineWays.filter((w): w is string[] => Array.isArray(w));
  if (ticked.length === 0) return false;
  if (handover === "delivery" && allPaid) return false;
  const shared = ["porch", "pickup_home", "seller_delivery", "meetup", "delivery"].filter((w) => ticked.every((t) => t.includes(w)));
  return !shared.includes(handover);
}

async function pay(body: Record<string, unknown>, user: { id: string; email?: string }, asBuyer: Db, admin: Db) {
  const sellerId = typeof body.seller_id === "string" ? body.seller_id : "";
  const handover = typeof body.handover === "string" ? body.handover : "";
  if (!UUID_RE.test(sellerId)) return json({ error: "item_not_found" }, 404);
  // Seller delivery: the chosen slot, an ISO time; the RPC checks it is one of the open ones.
  // B110: a porch / door / meetup pickup may carry the time the buyer chose (optional: an older app sends none);
  // the RPC checks it is ahead, within 7 days and inside the seller's hours.
  const slotStart = handover === "seller_delivery" || PICKUP_TIMED.includes(handover) ? isoTime(body.slot_start) : null;
  if (handover === "seller_delivery" && !slotStart) return json({ error: "slot_unavailable" }, 400);
  // The buyer's door choice (owner 2026-10-22): "leave" it at the door, or "hand" it to me.
  const handoff = handover === "seller_delivery" && (body.handoff === "leave" || body.handoff === "hand") ? body.handoff : null;
  if (handover === "seller_delivery" && !handoff) return json({ error: "invalid_handoff" }, 400);
  // The delivery price the buyer's screen showed (owner 2026-10-27: it may be "Free"). When the
  // order's frozen rate differs (the seller changed it meanwhile), no page is made: the app asks
  // again (lh-money-escrow review of the free-delivery change #2). Optional: an older app sends none.
  // Q1930 (lead re-review 11-04): a Helpr delivery too, since its price can move between the quote and Pay when Apple's
  // routed miles land in the background (the quote answers at once with the estimate).
  const expectedRate = (handover === "seller_delivery" || handover === "delivery") && typeof body.expected_delivery_cents === "number"
    && Number.isInteger(body.expected_delivery_cents) && body.expected_delivery_cents >= 0 ? body.expected_delivery_cents : null;
  const native = isNativeRequest(body);
  // Q1930 (lead final review 11-04): an app that sends no expected price for a Helpr delivery (every build before this)
  // is held to the price its buyer was last SHOWN (declutter_delivery_quotes_shown, written by the quote).
  const shownCheck = handover === "delivery" && expectedRate === null;
  let shownRate: number | null = null;
  if (shownCheck) {
    const { data: shown, error: shownErr } = await admin.from("declutter_delivery_quotes_shown")
      .select("delivery_cents").eq("buyer_id", user.id).eq("seller_id", sellerId).maybeSingle();
    if (shownErr) {
      console.error(`[declutter-checkout] shown delivery price read failed: ${shownErr.message}`);
      return json({ error: TRY_AGAIN }, 503);
    }
    const c = Number((shown as { delivery_cents?: unknown } | null)?.delivery_cents);
    shownRate = shown && Number.isInteger(c) ? c : null;
  }
  /** The delivery price the buyer saw: the app's, else (Helpr delivery, older app) the one the quote showed. */
  const seenRate = expectedRate ?? shownRate;
  // Shipping S3 (Q2259): the buyer's own ship-rates quote, by id only (the RPC checks it is theirs, fresh and for
  // these lines, and takes the price from it).
  const quoteId = handover === "ship" && typeof body.quote_id === "string" && UUID_RE.test(body.quote_id) ? body.quote_id : null;
  if (handover === "ship" && !quoteId) return json({ error: "shipping_quote_needed" }, 400);
  // Q2106: ONE gift card the buyer picked pays first (the jobs shape); the card page charges only what is left.
  const giftCardId = typeof body.gift_card_id === "string" && UUID_RE.test(body.gift_card_id) ? body.gift_card_id : null;
  /** The order's open page this request closed so the gift can take the order (redeem's p_retired_session). */
  let retiredSession: string | null = null;

  const mode = await stripeModeForParties(admin, [user.id, sellerId], { caller: user.id });
  // CHANGED (OWN-10 live, 2026-12-11; was shipping_test_only for any live pair): a shipped order is paid in the mode
  // its quote was priced in, never another (money review fix 8): the label worker buys the label on that mode's
  // EasyPost key and captures on that mode's Stripe client, so a test quote can never ride a live payment or the
  // reverse. A quote whose mode is not this order's mode (a member added to or taken off test_accounts between the
  // quote and the checkout) is refused; the buyer gets fresh prices.
  if (handover === "ship" && quoteId) {
    const { data: q, error: qErr } = await admin.from("shipping_quotes").select("label_mode")
      .eq("id", quoteId).eq("buyer_id", user.id).maybeSingle();
    if (qErr) {
      console.error(`[declutter-checkout] shipping quote mode read failed: ${qErr.message}`);
      return json({ error: TRY_AGAIN }, 503);
    }
    // A missing quote is left to the RPC (it refuses a quote that is not the buyer's, fresh and for these lines).
    if (q && (q as { label_mode?: unknown }).label_mode !== mode) return json({ error: "shipping_quote_mode_changed" }, 409);
  }
  const stripe = new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" });
  // Phase W (owner 11-27): the website mounts Stripe's form in our own sheet (embedded) when it asks and the
  // embedded_checkout switch is on; the app and old builds keep the hosted page ({url}). Same session either way.
  const surface = await checkoutSurface(admin, user, body, mode);
  /** A stored page runs in the mode its id was minted in (lh-money-escrow review 3b #9). */
  const stripeOf = (sessionId: string): Stripe => {
    const m = sessionIdMode(sessionId);
    return m && m !== mode ? new Stripe(stripeSecretKeyFor(m), { apiVersion: "2025-08-27.basil" }) : stripe;
  };

  // Before anything can replace the buyer's open order, look at its page
  // (lh-money-escrow review 3b #2): already paid -> say so and replace nothing
  // (the webhook records it); still open -> close it first, so the old page
  // can never be paid next to the new one. A page that cannot be closed
  // stays the buyer's page.
  const { data: openOrder, error: openErr } = await admin.from("declutter_orders")
    .select("id, handover, stripe_checkout_session_id, delivery_cents, bundle_discount_cents, pickup_slot_start, setup_fee_cents, shipping_quote_id")
    .eq("buyer_id", user.id).eq("seller_id", sellerId).eq("status", "awaiting_payment").maybeSingle();
  if (openErr) {
    console.error(`[declutter-checkout] open order read failed: ${openErr.message}`);
    return json({ error: TRY_AGAIN }, 503);
  }
  const open = openOrder as { id: string; handover: string; stripe_checkout_session_id: string | null; delivery_cents?: number | null;
    bundle_discount_cents?: number | null; pickup_slot_start?: string | null; setup_fee_cents?: number | null; shipping_quote_id?: string | null } | null;
  // lh-money-escrow review #4: a seller delivery whose TIME changed replaces the open order
  // too, so its page is closed first exactly as for a changed handover.
  let slotChanged = false;
  if (open && handover === "seller_delivery" && open.handover === "seller_delivery") {
    const { data: held, error: heldErr } = await admin.from("declutter_seller_deliveries")
      .select("slot_start").eq("order_id", open.id).maybeSingle();
    if (heldErr) {
      console.error(`[declutter-checkout] held slot read failed: ${heldErr.message}`);
      return json({ error: TRY_AGAIN }, 503);
    }
    const heldAt = (held as { slot_start?: string | null } | null)?.slot_start;
    slotChanged = !heldAt || Date.parse(heldAt) !== Date.parse(slotStart!)
      // Review note 3: a different delivery price (the seller changed it, or the cart crossed the
      // free-delivery amount) replaces the order too, so its open page is closed first.
      || (expectedRate !== null && Number(open.delivery_cents ?? 0) !== expectedRate);
  }
  // Q2425 (lh-authz-rls review #2): a meetup whose SPOT changed replaces the open order too, so its page is
  // closed first, exactly as for a changed seller-delivery time (the order's frozen spot vs the buyer's pick now).
  let spotChanged = false;
  if (open && handover === "meetup" && open.handover === "meetup") {
    const [frozen, picked] = await Promise.all([
      admin.from("declutter_order_meetups").select("spot_id").eq("order_id", open.id).maybeSingle(),
      admin.from("declutter_meetup_choices").select("spot_id").eq("buyer_id", user.id).eq("seller_id", sellerId).maybeSingle(),
    ]);
    if (frozen.error || picked.error) {
      console.error(`[declutter-checkout] meetup spot read failed: ${(frozen.error ?? picked.error)!.message}`);
      return json({ error: TRY_AGAIN }, 503);
    }
    const frozenSpot = (frozen.data as { spot_id?: string | null } | null)?.spot_id ?? null;
    const pickedSpot = (picked.data as { spot_id?: string | null } | null)?.spot_id ?? null;
    spotChanged = frozenSpot !== pickedSpot;
  }
  // Q1930: a Helpr delivery whose price the screen now shows differs from the open order's (routed miles landed, the
  // cart or the drop-off changed) replaces the open order too, so its page is closed first.
  const deliveryChanged = !!open && handover === "delivery" && open.handover === "delivery"
    && seenRate !== null && Number(open.delivery_cents ?? 0) !== seenRate;
  // B110: a pickup whose chosen TIME changed replaces the open order too, so its page is closed first.
  const pickupChanged = !!open && PICKUP_TIMED.includes(handover) && open.handover === handover
    && (open.pickup_slot_start ? Date.parse(open.pickup_slot_start) : null) !== (slotStart ? Date.parse(slotStart) : null);
  // Shipping S3: a new quote (a new price or address) replaces the open order too, so its page is closed first.
  const quoteChanged = !!open && handover === "ship" && open.handover === "ship" && (open.shipping_quote_id ?? null) !== quoteId;
  if (open?.stripe_checkout_session_id) {
    const page = await stripeOf(open.stripe_checkout_session_id).checkout.sessions.retrieve(open.stripe_checkout_session_id);
    if (page.status === "complete") return json({ paid: true, order_id: open.id });
    // Q2427 (lead ruling 2): the SELLER changed or removed their bundle discount while the buyer's page is open,
    // so the order's frozen discount is not the one checkout gives now. Close that page FIRST, exactly as for a
    // changed time or spot: a payment on it is then the old order, paid as the buyer saw it, never a superseded
    // order the webhook refunds as the buyer's own restart (which keeps the card fee). The preview reads the
    // buyer's cart from this seller now, through the same computation checkout runs; when that cart is not the
    // order's lines any more, checkout replaces the order anyway, so closing first is never worse. Read only for
    // an open page, after the retrieve (follow-up review notes 4-5: a paid page is answered first, and the gap
    // to checkout is as short as the slot and spot checks').
    let bundleChanged = false;
    let linesChanged = false;
    if (page.status === "open") {
      const { data: off, error: offErr } = await asBuyer.rpc("declutter_bundle_preview", { p_seller_id: sellerId });
      if (offErr) {
        console.error(`[declutter-checkout] bundle preview failed: ${offErr.message}`);
        return json({ error: TRY_AGAIN }, 503);
      }
      bundleChanged = Number(off ?? 0) !== Number(open.bundle_discount_cents ?? 0);
      // DEC-141: a line added to (or gone from) the cart replaces the order too; close the page first.
      const changed = await linesChangedSinceOrder(admin, user.id, sellerId, open.id);
      if (changed === null) return json({ error: TRY_AGAIN }, 503);
      linesChanged = changed;
    }
    // Q2403: the one-time setup fee the order froze is no longer the one checkout charges now, so
    // declutter_start_checkout replaces the order. Close the page FIRST, as for a changed time, spot or bundle: a payment
    // on it is then the old order, never a superseded one the webhook refunds as the buyer's own restart
    // (buyer_restarted_checkout keeps the card fee). Owner 2026-11-20: a Declutter checkout never carries the fee
    // (declutter_start_checkout freezes 0), so only an open order made before that, with a fee, is replaced.
    const feeChanged = page.status === "open" && Number(open.setup_fee_cents ?? 0) !== 0;
    if (page.status === "open" && (linesChanged || open.handover !== handover || slotChanged || spotChanged || bundleChanged || pickupChanged || feeChanged || quoteChanged || deliveryChanged)) {
      // Owner 2026-10-28: a way the seller did not tick must not cost the buyer their open page either
      // (declutter_start_checkout refuses it: handover_not_offered; the RPC stays the protection).
      const notOffered = await handoverNotOffered(admin, user.id, sellerId, handover);
      if (notOffered === null) return json({ error: TRY_AGAIN }, 503);
      if (notOffered) return json({ error: "handover_not_offered" }, 400);
      if (pickupChanged && slotStart) {
        const refused = await pickupTimeRefused(admin, open.id, sellerId, handover, slotStart);
        if (refused) return refused;
      }
      if (handover === "porch") {
        const refused = await porchRefused(admin, user.id, sellerId);
        if (refused === null) return json({ error: TRY_AGAIN }, 503);
        if (refused) return json({ error: "porch_unavailable" }, 400);
      }
      if (handover === "delivery") {
        // Slice 5: a delivery the RPC would refuse (no address yet, items at two
        // addresses) must not cost the buyer their open page. The RPC stays the protection.
        const { error: quoteErr } = await asBuyer.rpc("declutter_delivery_quote", { p_seller_id: sellerId });
        if (quoteErr) return rpcRefusal(quoteErr);
      }
      if (handover === "seller_delivery") {
        // The same for a seller delivery: a refused offer or a time no longer open
        // must not cost the buyer their open page. The RPC stays the protection.
        const refused = await sellerDeliveryRefused(asBuyer, sellerId, slotStart!);
        if (refused) return refused;
      }
      if (handover === "meetup") {
        // Q2425: a meetup with no spot chosen (or none near any more) must not cost the buyer their open page
        // either. The RPC stays the protection (declutter_start_checkout: meetup_spot_needed).
        const { data: spots, error: spotsErr } = await asBuyer.rpc("declutter_meetup_spots_near", { p_seller_id: sellerId });
        if (spotsErr) return rpcRefusal(spotsErr);
        const chosen = Array.isArray(spots) && spots.some((s: { chosen?: boolean }) => s.chosen === true);
        if (!chosen) return json({ error: "meetup_spot_needed" }, 400);
      }
      // DEC-122 (review 2): a changed way, time, spot, price, bundle or quote replaces the order with a NEW page, and
      // declutter_start_checkout refuses that past a line's hold + 10 min (new_page_too_late). Asked before the page is
      // closed, so the buyer keeps the page they have (the old choices) and is told why.
      const changedLate = await newPageTooLate(admin, user.id, sellerId);
      if (changedLate.answer) return changedLate.answer;
      try {
        await stripeOf(open.stripe_checkout_session_id).checkout.sessions.expire(open.stripe_checkout_session_id);
      } catch (e) {
        // Paid in the meantime (Stripe refuses to expire a complete page), or a Stripe error: re-read decides.
        return await refusedExpireAnswer(stripeOf(open.stripe_checkout_session_id), open.stripe_checkout_session_id, open.id, e);
      }
    }
  }

  let { row, refusal } = await startCheckout(asBuyer, sellerId, handover, slotStart, handoff, quoteId);
  if (refusal) return refusal;

  if (row!.superseded_session_id) await expirePage(stripeOf(row!.superseded_session_id), row!.superseded_session_id);
  if (row!.checkout_session_id) {
    const existing = await stripeOf(row!.checkout_session_id).checkout.sessions.retrieve(row!.checkout_session_id);
    // Reused only when it can actually be shown: an embedded page whose mode has no key any more is closed and made
    // again below like a page of the other kind (lh-money-escrow + lh-silent-failure review 11-27).
    const reuse = pageServes(existing, surface) ? pageAnswer(existing, surface) : null;
    // DEC-123 (deep audit 12-03): an order with a gift card set aside has a page that charges only what the gift left.
    // That page is handed back only to a Pay that shows the same split: no gift on the order and none sent, or the gift
    // set aside on it sent again (the checkout offers it, picked, after Back from Stripe). A Pay without the gift is
    // never handed the remainder page: it is closed and the order retired below (the trigger gives the gift back), and
    // a new page charges the full amount the screen shows.
    const giftOnOrder = await orderGift(admin, row!.order_id);
    if (giftOnOrder === null) return json({ error: TRY_AGAIN }, 503);
    const sameSplit = giftOnOrder.cents === 0 ? !giftCardId : !!giftCardId && giftCardId === giftOnOrder.cardId;
    if (reuse && sameSplit) return json({ ...reuse, order_id: row!.order_id });
    if (existing.status === "complete") return json({ paid: true, order_id: row!.order_id });
    const pageOpen = existing.status === "open";
    if (pageOpen) {
      // DEC-122 (deep audit 12-03): declutter_start_checkout hands back the open order's page even after the line's
      // hold + 10 min, but no NEW page starts past that window. So before a page is closed to be replaced (a page of the
      // other kind, a gift order's remainder page, a gift added), ask whether a new page can still start; if not, the
      // buyer keeps the page they have.
      const late = await newPageTooLate(admin, user.id, sellerId);
      if (late.answer && !late.tooLate) return late.answer;
      if (late.answer) {
        // A hosted page opens on any device (the website takes {url} as well as an embedded page), but only when it
        // charges what the screen shows (the same split, DEC-123).
        const hosted = sameSplit && existing.ui_mode !== "embedded" ? pageAnswer(existing, "hosted") : null;
        if (hosted) return json({ ...hosted, order_id: row!.order_id });
        // DEC-123: the gift is set aside on the page the buyer already has; a Pay by card only cannot get a new page now.
        if (giftOnOrder.cents > 0 && !giftCardId) return json({ error: "gift_set_aside_on_page", hint: null }, 409);
        return late.answer;
      }
    }
    if (existing.status === "open" && giftCardId) {
      // Q2106: the buyer now pays with a gift card. Close the open page FIRST (a page Stripe refuses to close was
      // paid meanwhile), then the gift takes this same order and the remainder gets a new page below.
      try {
        await stripeOf(row!.checkout_session_id).checkout.sessions.expire(row!.checkout_session_id);
      } catch (e) {
        // Paid in the meantime, or a Stripe error: re-read decides (the gift is not redeemed either way).
        return await refusedExpireAnswer(stripeOf(row!.checkout_session_id), row!.checkout_session_id, row!.order_id, e);
      }
      retiredSession = row!.checkout_session_id;
    } else {
    if (existing.status === "open") {
      // Phase W: an open page of the OTHER kind (the buyer opened Pay on the website after the app, or the other way
      // round). Close it FIRST, as for a changed time or spot, so it can never be paid next to the new one; a page
      // Stripe refuses to close was paid meanwhile.
      try {
        await stripeOf(row!.checkout_session_id).checkout.sessions.expire(row!.checkout_session_id);
      } catch (e) {
        // Paid in the meantime, or a Stripe error: re-read decides.
        return await refusedExpireAnswer(stripeOf(row!.checkout_session_id), row!.checkout_session_id, row!.order_id, e);
      }
    }
    // Timed out unpaid (or just closed above): retire this order, then make a fresh one.
    const { error: retireErr } = await admin.rpc("declutter_retire_order", {
      p_order_id: row!.order_id, p_buyer: user.id, p_session_id: row!.checkout_session_id,
    });
    if (retireErr) {
      console.error(`[declutter-checkout] retire failed: ${retireErr.message}`);
      return json({ error: TRY_AGAIN }, 503);
    }
    ({ row, refusal } = await startCheckout(asBuyer, sellerId, handover, slotStart, handoff, quoteId));
    if (refusal) return refusal;
    }
  }
  const order = row!;
  if (!giftCardId && !order.checkout_session_id) {
    // DEC-125 (deep audit 12-03): a gift set aside by an earlier Pay whose page never got made (Stripe threw after the
    // redeem) is still on this order. A Pay without the gift charges the full amount, so the gift goes back first;
    // otherwise declutter_mark_order_paid sees amount + gift_cents != total and refunds the charge (amount_mismatch).
    const held = await orderGift(admin, order.order_id);
    if (held === null) return json({ error: TRY_AGAIN }, 503);
    if (held.cents > 0) {
      const { data: released, error: releaseErr } = await admin.rpc("declutter_release_order_gift", {
        p_order_id: order.order_id, p_buyer: user.id,
      });
      if (releaseErr || released !== true) {
        console.error(`[declutter-checkout] order ${order.order_id} gift release failed: ${releaseErr?.message ?? "not released"}`);
        return json({ error: TRY_AGAIN }, 503);
      }
    }
  }
  if (expectedRate !== null && Number(order.delivery_cents ?? 0) !== expectedRate) {
    // The order is left open with no page (its hold lapses; the next checkout replaces it).
    return json({ error: "delivery_rate_changed", delivery_cents: Number(order.delivery_cents ?? 0) }, 409);
  }
  if (shownCheck && (shownRate === null || Number(order.delivery_cents ?? 0) !== shownRate)) {
    // Q1930: an older app's Helpr delivery whose price moved since its quote (routed miles landed), or with no quote
    // shown on record: no page; the buyer prices it again (Get price) and the next Pay is held to that.
    return json({ error: "delivery_rate_changed", delivery_cents: Number(order.delivery_cents ?? 0) }, 409);
  }
  // Slice 5: the delivery fee frozen on the order (0 unless handover is 'delivery'
  // or 'seller_delivery', the seller's rate). A seller delivery may be FREE
  // (owner 2026-10-27: a $0 rate, or the order reached the seller's free-delivery
  // amount), so for it 0 is a real answer; a Helpr delivery always costs, and no
  // other handover carries a delivery charge.
  const deliveryCents = Number(order.delivery_cents ?? 0);
  const deliveryShapeOk = handover === "delivery" ? deliveryCents > 0
    : handover === "seller_delivery" ? Number.isInteger(deliveryCents) && deliveryCents >= 0
    : deliveryCents === 0;
  // Shipping S3: postage only on a shipped order, and always there (the RPC took it from the quote).
  const shippingCents = Number(order.shipping_cents ?? 0);
  const shippingShapeOk = handover === "ship" ? Number.isInteger(shippingCents) && shippingCents > 0 : shippingCents === 0;
  if (!deliveryShapeOk || !shippingShapeOk
      || order.items_cents + order.premium_cents + order.tax_cents + deliveryCents + shippingCents !== order.total_cents
      || order.total_cents <= 0) {
    console.error(`[declutter-checkout] order ${order.order_id} amounts do not add up`);
    return json({ error: TRY_AGAIN }, 500);
  }
  // Q2352 (owner 2026-10-22, terms #9): the one-time account setup fee the
  // order froze (declutter_start_checkout, 0 when the account paid it). It is
  // charged on this page but sits OUTSIDE total_cents, so no refund of the
  // sale returns it; declutter_mark_order_paid checks the payment against
  // total + this. 42703 (no such column) only while the migration is still
  // deploying: then start_checkout froze none either, and 0 is the truth.
  const { data: feeRow, error: feeErr } = await admin.from("declutter_orders").select("setup_fee_cents")
    .eq("id", order.order_id).maybeSingle();
  if (feeErr && feeErr.code !== "42703") {
    console.error(`[declutter-checkout] setup fee read failed: ${feeErr.message}`);
    return json({ error: TRY_AGAIN }, 503);
  }
  // lh-silent-failure review of the Q2352 rebase #1: no order row is never read as "no fee".
  if (!feeErr && !feeRow) {
    console.error(`[declutter-checkout] order ${order.order_id} not found for its setup fee`);
    return json({ error: TRY_AGAIN }, 503);
  }
  if (feeErr) console.warn(`[declutter-checkout] setup_fee_cents not deployed yet (42703); charging no setup fee for order ${order.order_id}`);
  const setupFeeCents = feeErr ? 0 : Number((feeRow as { setup_fee_cents?: number | null } | null)?.setup_fee_cents ?? 0);
  if (!Number.isInteger(setupFeeCents) || setupFeeCents < 0) {
    console.error(`[declutter-checkout] order ${order.order_id} setup fee is not a whole amount`);
    return json({ error: TRY_AGAIN }, 500);
  }
  const fullChargeCents = order.total_cents + setupFeeCents;
  // Q2106: the gift pays first, in one transaction (redeem_gift_card_for_declutter_order, 20261105030604): covered in
  // full -> the order is paid now and no page opens; otherwise the gift is set aside and the page charges the rest.
  let chargeCents = fullChargeCents;
  let giftCents = 0;
  if (giftCardId) {
    // Lead 11-04 9:1x PM (money): the gift pays tax-free lines only. Every Declutter line is NONTAXABLE today and the
    // page below refuses tax_cents != 0, but a gift that covers the whole order returns before that check. So it is
    // refused here, BEFORE the redeem. THE TAX SLICE (B33) MUST REVISIT THIS: the remainder line is NONTAXABLE too.
    if (order.tax_cents !== 0 && giftCardId) {
      console.error(`[declutter-checkout] order ${order.order_id} carries tax; a gift card cannot pay it before the tax slice`);
      return json({ error: TRY_AGAIN }, 500);
    }
    const { data: redeemed, error: redeemErr } = await admin.rpc("redeem_gift_card_for_declutter_order", {
      p_credit_id: giftCardId, p_order_id: order.order_id, p_user_id: user.id, p_retired_session: retiredSession,
    });
    if (redeemErr) {
      // The refusals are sentences for the buyer (P0001), or not-yours / not-found (42501 / PT404, Q2390).
      if (redeemErr.code === "P0001" || redeemErr.code === "42501" || redeemErr.code === "PT404" || redeemErr.code === "P0002") return rpcRefusal(redeemErr);
      console.error(`[declutter-checkout] gift redeem failed: ${redeemErr.message}`);
      return json({ error: TRY_AGAIN }, 503);
    }
    const r = redeemed as { outcome?: string; difference_cents?: number; applied_cents?: number } | null;
    if (r?.outcome === "settled") {
      // DEC-126: no Stripe page means no checkout.session.completed, so the buyer's receipt and the seller's "You sold"
      // email are sent here, once (a second redeem of this order is refused). Never throws: the order is paid.
      await emailDeclutterGiftPaid(admin, order.order_id, user.id, Number(r.applied_cents ?? 0),
        (step, detail) => console.log(`[declutter-checkout] ${step}`, JSON.stringify(detail ?? {})));
      return json({ paid: true, order_id: order.order_id, gift_cents: Number(r.applied_cents ?? 0) });
    }
    const rest = Number(r?.difference_cents);
    const applied = Number(r?.applied_cents);
    if (r?.outcome !== "needs_payment" || !Number.isInteger(rest) || !Number.isInteger(applied) || rest < 50
        || applied <= 0 || rest + applied !== fullChargeCents) {
      console.error(`[declutter-checkout] order ${order.order_id} gift answer does not add up: ${JSON.stringify(r)}`);
      return json({ error: TRY_AGAIN }, 500);
    }
    chargeCents = rest;
    giftCents = applied;
  }

  const meta = {
    kind: "declutter_order",
    order_id: order.order_id,
    buyer_id: user.id,
    // The banned-card check (Q1324) reads the payer from payer_id.
    payer_id: user.id,
    seller_id: sellerId,
    // Q2352: what the page charges beyond the sale (the webhook's receipt names it).
    setup_fee_cents: String(setupFeeCents),
    // Q2106: what the buyer's gift card paid toward this order (the page charges the rest).
    ...(giftCents > 0 ? { gift_cents: String(giftCents) } : {}),
    // Shipping S3: a shipped order's page is a card HOLD (money review fix 2); the webhook records the hold and the
    // label worker captures only after the label is bought (a failed label releases the hold at no cost).
    ...(handover === "ship" ? { ship: "1" } : {}),
  };
  // Casual sellers' sales are exempt (row 54 (1)); a business-like seller is
  // refused at checkout until the tax slice (B33), so no tax line exists yet.
  if (order.tax_cents !== 0) {
    console.error(`[declutter-checkout] order ${order.order_id} carries tax before the tax slice`);
    return json({ error: TRY_AGAIN }, 500);
  }
  // Owner 2026-12-12 (pop-up, FTU-1083; replaces the 10-25 one-line page, issue #3672): the page shows the item
  // price and the service fee as two lines, like the app. The same cents the order froze, split only
  // (declutterPurchaseLines), so the page still totals exactly the order and the total check below is unchanged.
  // Audit 1a #15 (2026-10-29): that line carries the item's own title (or the first
  // title + how many more), never a generic label, so every page names what is
  // being bought. A failed title read is logged and falls back to the generic name:
  // the label never blocks a payment, and the amounts are untouched either way.
  const { data: titleRows, error: titleErr } = await admin.from("declutter_cart_items")
    .select("declutter_items(title)").eq("order_id", order.order_id);
  if (titleErr) console.error(`[declutter-checkout] order ${order.order_id} item titles not read: ${titleErr.message}`);
  const purchaseName = declutterCheckoutLineName(
    ((titleRows ?? []) as { declutter_items: { title?: string | null } | null }[]).map((r) => r.declutter_items?.title),
  );
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = declutterPurchaseLines(order.items_cents, order.premium_cents, purchaseName)
    .map((l) => ({ quantity: 1, price_data: { currency: "usd", unit_amount: l.cents,
      product_data: { name: l.name, tax_code: NONTAXABLE_TAX_CODE } } }));
  if (deliveryCents > 0) {
    // $5, or $50 with a large item, at any distance (owner 2026-12-11): computed and frozen in SQL.
    // Seller delivery: the seller's flat rate, frozen in SQL (20261027153244).
    lineItems.push({ quantity: 1, price_data: { currency: "usd", unit_amount: deliveryCents,
      product_data: { name: handover === "seller_delivery" ? "Seller delivery" : "Helpr delivery", tax_code: NONTAXABLE_TAX_CODE } } });
  }
  if (shippingCents > 0) {
    // The postage the buyer picked (ship-rates quote), the exact rate the label is bought at.
    lineItems.push({ quantity: 1, price_data: { currency: "usd", unit_amount: shippingCents,
      product_data: { name: "Shipping", tax_code: NONTAXABLE_TAX_CODE } } });
  }
  if (giftCents > 0) {
    // Q2106: a gift card is not a Checkout discount, so the page charges what is left as ONE line (the app shows the
    // split: the price, the gift card, the card).
    lineItems.splice(0, lineItems.length, { quantity: 1, price_data: { currency: "usd", unit_amount: chargeCents,
      product_data: { name: purchaseName, description: "What is left after your gift card", tax_code: NONTAXABLE_TAX_CODE } } });
  } else if (setupFeeCents > 0) {
    lineItems.push({ quantity: 1, price_data: { currency: "usd", unit_amount: setupFeeCents,
      product_data: { name: "One-time account setup fee", tax_code: NONTAXABLE_TAX_CODE } } });
  }
  // now + 31 min, never less (lh-money-escrow review 3b #11); taps in the same
  // second share one page through the idempotency key, and a second page from
  // another second is expired when it loses the attach below.
  const expiresAt = Math.floor(Date.now() / 1000) + PAGE_LIFETIME_S;
  // One wallet, ONE page (owner 11-07, replacing the 10-28 two-page choice): the buyer's ONE wallet customer in this
  // mode (stored, else their old Jobs customer adopted by its exact tag, else made and claimed; never found by email),
  // so the page shows a card already saved and SAVES the card it is paid with (setup_future_usage below):
  // stripe-webhook stores it with declutter_save_card, so a later offer has it. Buy now no longer needs a card first.
  // A wallet that cannot be read or made stops here rather than opening a page on a guessed customer.
  // Q2140: a stored customer Stripe no longer has is replaced once and the page retried (":new-wallet" key).
  // M4 (Declutter buy audit 11-08): every order page saves the card it is paid with (setup_future_usage below), so
  // every page, a first buy included, says so above Pay, in the words the "Card saved" notice repeats
  // (declutter_save_card). Shown on every page, not only the first: the wallet is read through withWalletCustomer,
  // never declutter_buyer_cards here (oneWalletStripeCustomer), and the line is true on each page.
  const consentText = { custom_text: { submit: { message: CARD_SAVE_CONSENT } } };
  let session: Stripe.Checkout.Session;
  try {
    session = await withWalletCustomer(admin, stripe, user, mode, (payer, walletRetry) => stripe.checkout.sessions.create(
    {
      mode: "payment",
      payment_method_types: ["card"],
      // Link hidden (audit 2026-10-28 #22): card-only still pre-ticked Link and asked for a phone.
      wallet_options: { link: { display: "never" } },
      line_items: lineItems,
      customer: payer,
      // Owner 11-07: a card saved on the card page (allow_redisplay 'limited') or an earlier pay page shows here too.
      saved_payment_method_options: { allow_redisplay_filters: ["always", "limited", "unspecified"] },
      client_reference_id: order.order_id,
      metadata: meta,
      payment_intent_data: { metadata: meta, transfer_group: `declutter_order_${order.order_id}`,
        // Owner 11-07: the one page also saves the card for later offers (charged off the page).
        setup_future_usage: "off_session" as const,
        ...(handover === "ship" ? { capture_method: "manual" as const } : {}) },
      // Q202: 3D Secure from $300 up (card-fraud disputes move to the issuer).
      payment_method_options: threeDSecureOptions(chargeCents),
      ...consentText,
      expires_at: expiresAt,
      // B48 live check 2026-10-29: the return names the order just paid, so "What happens next" opens for it even
      // when the buyer has other paid orders in their handover (BoughtWhatNext, justPaidOrder).
      // H3 (audit 11-08): back=1 on the cancel page lets the app record a return from Stripe's page that did not pay
      // (funnel). Embedded (phase W): the return page is the same success page; closing our sheet is the way back.
      ...surfaceRedirects(surface, {
        success_url: buildRedirectUrl(`/declutter?view=cart&paid=1&order=${order.order_id}`, native),
        cancel_url: buildRedirectUrl("/declutter?view=cart&back=1", native),
      }, buildRedirectUrl(`/declutter?view=cart&paid=1&order=${order.order_id}`, false)),
    },
    { idempotencyKey: `declutter-order-${order.order_id}-${expiresAt}${surfaceKeySuffix(surface)}${walletRetry ? ":new-wallet" : ""}` },
    ), { adoptTagged: true });
  } catch (e) {
    if (!(e instanceof StripeCustomerUnavailable)) throw e;
    console.error(`[declutter-checkout] ${caughtMessage(e)}`);
    return json({ error: TRY_AGAIN }, 503);
  }
  if (session.amount_total !== chargeCents) {
    await expirePage(stripe, session.id);
    console.error(`[declutter-checkout] Stripe total ${session.amount_total} != order total ${chargeCents}`);
    return json({ error: TRY_AGAIN }, 500);
  }
  const { error: attachErr } = await admin.rpc("declutter_attach_checkout_session", {
    p_order_id: order.order_id, p_session_id: session.id,
  });
  if (attachErr) {
    // Another tap attached its page first: keep that one, retire ours.
    await expirePage(stripe, session.id);
    const { data: kept } = await admin.from("declutter_orders").select("stripe_checkout_session_id, status")
      .eq("id", order.order_id).maybeSingle();
    const keptId = (kept as { stripe_checkout_session_id?: string | null; status?: string } | null);
    if (keptId?.status === "awaiting_payment" && keptId.stripe_checkout_session_id) {
      const other = await stripeOf(keptId.stripe_checkout_session_id).checkout.sessions.retrieve(keptId.stripe_checkout_session_id);
      const kept = pageServes(other, surface) ? pageAnswer(other, surface) : null;
      if (kept) return json({ ...kept, order_id: order.order_id });
    }
    return json({ error: TRY_AGAIN }, 409);
  }
  const answer = pageAnswer(session, surface);
  if (!answer) {
    // A page with neither a url nor (embedded) a client secret and its mode's key can take no payment: close it.
    await expirePage(stripe, session.id);
    console.error(`[declutter-checkout] session ${session.id} came back without a ${surface} page`);
    return json({ error: TRY_AGAIN }, 500);
  }
  return json({ ...answer, order_id: order.order_id });
}

/**
 * Apple Maps for the drop-off lookup (Q2413): Nominatim answers 403 to this server, so the
 * MapKit key the app's maps already use signs a 5-minute developer token per lookup.
 * null when the key is not set: the lookup then asks Nominatim alone, as before.
 */
function appleMapsAccess(): AppleMapsAccess | null {
  const key = mapkitKeyFromEnv((name) => Deno.env.get(name));
  return key ? { developerToken: () => signMapkitJwt(key, 300) } : null;
}

/** EdgeRuntime.waitUntil, bound, when the runtime offers it. */
function edgeWaitUntil(): ((p: Promise<unknown>) => void) | undefined {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  return rt?.waitUntil?.bind(rt);
}

/** Q1930: once a day, Apple's routing is down; delivery quotes keep the 1.3x estimate meanwhile. */
function routeOutageAlert(detail: string, status: number | null): Promise<unknown> {
  return postSlackOpsAlert({
    kind: "custom", severity: "warning", oncePerDayKey: "declutter-route-miles-unavailable",
    title: "Declutter delivery: Apple Maps routing is not answering",
    message: `Road miles could not be routed (${detail}). Delivery quotes use the straight line x 1.3 estimate until Apple answers; routing pauses 10 minutes after each miss.`,
    fields: { Status: status ?? "no answer" },
  });
}

async function deliveryQuote(body: Record<string, unknown>, user: { id: string }, asBuyer: Db, admin: Db) {
  const sellerId = typeof body.seller_id === "string" ? body.seller_id : "";
  if (!UUID_RE.test(sellerId) || sellerId === user.id) return json({ error: "item_not_found" }, 404);
  const address = plausibleAddress(body.address);
  if (!address) return json({ error: "invalid_address" }, 400);
  // New work for a Helpr: the switch, from the verified user, never the body.
  const off = await requireFeature(admin, "declutter", user, corsHeaders);
  if (off) return off;
  const point = await geocodeDropoff(address, fetch, appleMapsAccess());
  if ("miss" in point) {
    if (point.miss === "not_found") return json({ error: "address_not_found" }, 422);
    // The geocoder itself is down or refusing us: never "check your address".
    console.error(JSON.stringify({ event: "dropoff_geocode_unavailable", status: point.status, detail: point.detail }));
    await postSlackOpsAlert({
      kind: "custom", severity: "warning", oncePerDayKey: "declutter-dropoff-geocode-unavailable",
      title: "Declutter delivery: the address lookup is not answering",
      message: `Neither Apple Maps nor Nominatim could answer a drop-off lookup (${point.detail}). Buyers are told to try again in a minute; delivery quotes fail until it answers.`,
      fields: { Status: point.status ?? "no answer" },
    }).catch((e) => console.error(JSON.stringify({ event: "dropoff_geocode_alert_failed", detail: String(e).slice(0, 200) })));
    return json({ error: "geocode_unavailable" }, 503);
  }
  const { error: setErr } = await admin.rpc("declutter_set_delivery_dropoff", {
    p_buyer: user.id, p_seller: sellerId, p_address: address, p_area_label: point.areaLabel, p_lat: point.lat, p_lng: point.lng,
  });
  if (setErr) return rpcRefusal(setErr);
  const quotedAt = new Date().toISOString();
  const { data: quote, error: quoteErr } = await asBuyer.rpc("declutter_delivery_quote", { p_seller_id: sellerId });
  // Q1930: AFTER the quote is read, route each pair it measures with Apple in the background and store it, so the next
  // quote and the checkout re-quote read road miles instead of the 1.3x estimate (a change between quote and checkout
  // is the existing delivery_rate_changed refusal). Never awaited: the buyer never waits for Apple.
  routeInBackground(() => storeRoutedMiles(admin as unknown as RouteStore, user.id, sellerId, appleMapsAccess(), routeOutageAlert),
    edgeWaitUntil());
  if (quoteErr) return rpcRefusal(quoteErr);
  // Q1930 (lead final review 11-04): remember the price THIS buyer was shown for this seller's cart, so a checkout from
  // an app that sends no expected price (every build before this) is held to it. A failed write is logged: that
  // checkout then finds no shown price and is asked to price again (delivery_rate_changed), never charged unseen.
  const shownCents = Number((quote as { delivery_cents?: unknown } | null)?.delivery_cents);
  if (Number.isInteger(shownCents) && shownCents >= 0) {
    // Never over a newer quote's price (declutter_record_quote_shown keeps the later quoted_at).
    const { error: shownErr } = await admin.rpc("declutter_record_quote_shown",
      { p_buyer: user.id, p_seller: sellerId, p_cents: shownCents, p_at: quotedAt });
    if (shownErr) console.error(JSON.stringify({ event: "delivery_quote_shown_store_failed", detail: String(shownErr.message).slice(0, 200) }));
  }
  return json({ quote });
}

type RaiseRow = { raise_id: string; raise_cents: number; card_fee_cents: number; total_cents: number; superseded_session_id: string | null };

/**
 * Q1929 (spec row 40): the BUYER raises the pay of a delivery no Helpr has
 * taken yet. A second Stripe page tied to the order, for the raise and its
 * card fee only (the buyer pays the card cost of this charge). Nothing changes
 * until Stripe says PAID: the webhook (declutterCheckout.ts, kind
 * declutter_raise) applies it, or refunds it if the delivery stopped waiting.
 * The buyer's open raise page, if any, is closed first; a page that already
 * went through is reported as paid and replaces nothing.
 */
async function raisePay(body: Record<string, unknown>, user: { id: string; email?: string }, asBuyer: Db, admin: Db) {
  const orderId = typeof body.order_id === "string" ? body.order_id : "";
  const raiseCents = typeof body.raise_cents === "number" && Number.isInteger(body.raise_cents) ? body.raise_cents : NaN;
  if (!UUID_RE.test(orderId)) return json({ error: "item_not_found" }, 404);
  if (!Number.isFinite(raiseCents)) return json({ error: "invalid_raise" }, 400);
  // New money toward a Helpr: the switch, from the verified user, never the body.
  const switchOff = await requireFeature(admin, "declutter", user, corsHeaders);
  if (switchOff) return switchOff;
  const { data: orderRow, error: orderErr } = await admin.from("declutter_orders")
    .select("buyer_id, seller_id").eq("id", orderId).maybeSingle();
  if (orderErr) {
    console.error(`[declutter-checkout] raise order read failed: ${orderErr.message}`);
    return json({ error: TRY_AGAIN }, 503);
  }
  const parties = orderRow as { buyer_id: string | null; seller_id: string | null } | null;
  // Anyone but the buyer: the same answer as an unknown order (the RPC says so too).
  if (!parties || parties.buyer_id !== user.id) return json({ error: "item_not_found" }, 404);
  const mode = await stripeModeForParties(admin, [user.id, parties.seller_id], { caller: user.id });
  const stripe = new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" });

  // The open raise page first: already paid -> say so and replace nothing (the webhook applies it).
  // It is CLOSED only after the SQL accepted the new raise (lh-authz-rls review #4): a refused
  // request never costs the buyer the page they have open.
  const { data: openRaise, error: openErr } = await admin.from("declutter_delivery_raises")
    .select("id, stripe_checkout_session_id").eq("order_id", orderId).eq("status", "awaiting_payment").maybeSingle();
  if (openErr) {
    console.error(`[declutter-checkout] open raise read failed: ${openErr.message}`);
    return json({ error: TRY_AGAIN }, 503);
  }
  const openPage = (openRaise as { stripe_checkout_session_id: string | null } | null)?.stripe_checkout_session_id ?? null;
  if (openPage) {
    const m = sessionIdMode(openPage);
    const pageStripe = m && m !== mode ? new Stripe(stripeSecretKeyFor(m), { apiVersion: "2025-08-27.basil" }) : stripe;
    const page = await pageStripe.checkout.sessions.retrieve(openPage);
    if (page.status === "complete") return json({ paid: true, order_id: orderId });
  }

  const { data, error } = await asBuyer.rpc("declutter_delivery_raise_start", { p_order_id: orderId, p_raise_cents: raiseCents });
  // This function can deploy before its migration (20261021185418): say it is not available yet, never "try again".
  if (error?.code === "PGRST202") return json({ error: "raise_unavailable" }, 503);
  if (error) return rpcRefusal(error);
  const raise = (Array.isArray(data) ? data[0] : data) as RaiseRow | undefined;
  if (!raise?.raise_id || raise.raise_cents !== raiseCents || raise.raise_cents + raise.card_fee_cents !== raise.total_cents) {
    console.error(`[declutter-checkout] raise for order ${orderId} came back without its amounts`);
    return json({ error: TRY_AGAIN }, 500);
  }
  if (raise.superseded_session_id) {
    // The page this raise replaced is closed now; one paid in the meantime is refunded in full by the webhook
    // (its row is 'superseded': page_replaced).
    const m = sessionIdMode(raise.superseded_session_id);
    if (m) await expirePage(new Stripe(stripeSecretKeyFor(m), { apiVersion: "2025-08-27.basil" }), raise.superseded_session_id);
  }

  let payerCustomer: string | undefined;
  try {
    payerCustomer = (await storedStripeCustomer(admin, user.id, mode)) ?? undefined;
  } catch (e) {
    console.error(`[declutter-checkout] ${caughtMessage(e)}`);
    return json({ error: TRY_AGAIN }, 503);
  }
  // Phase W: the website's Stripe form inside our own sheet (each raise is a new page, so nothing to reconcile).
  const surface = await checkoutSurface(admin, user, body, mode);
  const meta = {
    kind: "declutter_raise",
    raise_id: raise.raise_id,
    order_id: orderId,
    buyer_id: user.id,
    // The banned-card check (Q1324) reads the payer from payer_id.
    payer_id: parties.buyer_id,
    seller_id: parties.seller_id ?? "",
  };
  const expiresAt = Math.floor(Date.now() / 1000) + PAGE_LIFETIME_S;
  // Q2140: a stored customer Stripe no longer has is replaced once and the page retried (":new-wallet" key).
  const session = await withStoredWalletCustomer(admin, stripe, user, mode, payerCustomer, (payer, walletRetry) => stripe.checkout.sessions.create(
    {
      mode: "payment",
      payment_method_types: ["card"],
      wallet_options: { link: { display: "never" } },
      // One line, the raise and its card cost together (owner 2026-10-25, issue #3672: no fee
      // line a member reads); the cents are the raise row's own and the total check is unchanged.
      line_items: [
        { quantity: 1, price_data: { currency: "usd", unit_amount: raise.raise_cents + raise.card_fee_cents,
          product_data: { name: "Raise the delivery pay", tax_code: NONTAXABLE_TAX_CODE } } },
      ],
      ...(payer ? { customer: payer } : { customer_email: user.email ?? undefined }),
      client_reference_id: orderId,
      metadata: meta,
      // The order's own transfer group: the Helpr's payout draws the raise from this charge.
      payment_intent_data: { metadata: meta, transfer_group: `declutter_order_${orderId}` },
      payment_method_options: threeDSecureOptions(raise.total_cents),
      expires_at: expiresAt,
      ...surfaceRedirects(surface, {
        success_url: buildRedirectUrl("/declutter?view=cart&raised=1", isNativeRequest(body)),
        cancel_url: buildRedirectUrl("/declutter?view=cart", isNativeRequest(body)),
      }, buildRedirectUrl("/declutter?view=cart&raised=1", false)),
    },
    // Q2861: the app's return pages differ from the website's, so the key names which one asked (":app"); Stripe refuses
    // a reused key whose params differ. Each call starts a NEW raise row (declutter_delivery_raise_start inserts), so
    // this key is not reused across calls today; the suffix keeps that true if the row is ever reused.
    { idempotencyKey: `declutter-raise-${raise.raise_id}${surfaceKeySuffix(surface)}${isNativeRequest(body) ? ":app" : ""}${walletRetry ? ":new-wallet" : ""}` },
  ));
  if (session.amount_total !== raise.total_cents) {
    await expirePage(stripe, session.id);
    console.error(`[declutter-checkout] Stripe total ${session.amount_total} != raise total ${raise.total_cents}`);
    return json({ error: TRY_AGAIN }, 500);
  }
  const { error: attachErr } = await admin.rpc("declutter_delivery_raise_attach", { p_raise_id: raise.raise_id, p_session_id: session.id });
  if (attachErr) {
    // Another tap replaced this raise first: its page is the buyer's, ours is closed.
    await expirePage(stripe, session.id);
    return json({ error: TRY_AGAIN }, 409);
  }
  const answer = pageAnswer(session, surface);
  if (!answer) {
    await expirePage(stripe, session.id);
    console.error(`[declutter-checkout] raise session ${session.id} came back without a ${surface} page`);
    return json({ error: TRY_AGAIN }, 500);
  }
  return json({ ...answer, order_id: orderId, raise_id: raise.raise_id });
}

type TipStart = { tip_id: string; helpr_id: string | null; tip_cents: number; title: string; payment_status: string; stripe_session_id: string | null; held?: boolean };

/**
 * Q2453: the BUYER tips the Helpr of a delivery that is done. The money is the job tip's
 * (create-payment action "tip"), line for line: the Helpr receives the whole tip, the card fee
 * is added on top for the buyer inside ONE line (owner 2026-10-25: no fee line), the platform
 * keeps only that fee (application_fee_amount), card and Link only, 3D Secure from $300.
 */
async function deliveryTip(body: Record<string, unknown>, user: { id: string; email?: string }, asBuyer: Db, admin: Db) {
  const taskId = typeof body.task_id === "string" ? body.task_id : "";
  if (!UUID_RE.test(taskId)) return json({ error: "task_not_found" }, 404);
  // The prompt's own id (one per opening): it keys the page, so a retry of one prompt is one page.
  const attemptId = typeof body.tip_attempt_id === "string" && UUID_RE.test(body.tip_attempt_id) ? body.tip_attempt_id : "";
  const tipCents = typeof body.tip_cents === "number" && Number.isInteger(body.tip_cents) ? body.tip_cents : NaN;
  if (!attemptId || !(tipCents >= TIP_MIN_CENTS && tipCents <= TIP_MAX_CENTS)) return json({ error: "invalid_tip" }, 400);
  const tipSwitchOff = await requireFeature(admin, "declutter", user, corsHeaders);
  if (tipSwitchOff) return tipSwitchOff;
  const { data, error } = await asBuyer.rpc("helpr_task_tip_start", { p_task_id: taskId, p_tip_cents: tipCents, p_attempt_id: attemptId });
  if (error?.code === "PGRST202") return json({ error: "tip_unavailable" }, 503);
  if (error) return rpcRefusal(error);
  const tip = (Array.isArray(data) ? data[0] : data) as TipStart | undefined;
  if (!tip?.tip_id || !tip.helpr_id || tip.tip_cents !== tipCents) {
    console.error(`[declutter-checkout] tip for task ${taskId} came back without its row`);
    return json({ error: TRY_AGAIN }, 500);
  }
  if (tip.payment_status === "paid") return json({ error: "tip_already_paid" }, 409);
  const helprId = tip.helpr_id;
  // Q1324, as a job tip: the payer under a ban review is told to contact support; a Helpr under
  // review gets the payout-hold reply, so the buyer never learns a review exists. Fails closed.
  const review = await loadBanReviewUsers(admin, [user.id, helprId]);
  if (!review.ok) throw new Error(`ban review read failed: ${review.message}`);
  if (review.users.has(user.id)) return json({ error: "payment_review" }, 403);
  // The Helpr's own Stripe account (a destination charge pays them directly). A read error fails:
  // it must never be taken for "no account".
  const { data: helpr, error: helprErr } = await admin.from("profiles").select("stripe_account_id").eq("user_id", helprId).maybeSingle();
  if (helprErr) {
    console.error(`[declutter-checkout] tip: Helpr profile read failed for ${helprId}: ${helprErr.message}`);
    return json({ error: "tip_check_failed" }, 500);
  }
  const account = (helpr as { stripe_account_id?: string | null } | null)?.stripe_account_id ?? null;
  // Owner #3706: a Helpr with no payout account still gets the tip; the SQL marked the row held and
  // it is paid with their held delivery pay. A row NOT held needs the account (a destination charge).
  const held = tip.held === true;
  if (!held && !account) {
    return json({ error: "tip_helpr_no_payout" }, 400);
  }
  const hold = await checkPayoutHold(admin, helprId);
  if (hold.kind === "error") {
    console.error(`[declutter-checkout] tip: payout hold check failed for ${helprId}: ${hold.message}`);
    return json({ error: "tip_check_failed" }, 500);
  }
  if (hold.kind === "held" || review.users.has(helprId)) {
    return json({ error: "tip_helpr_held", code: PAYOUT_HELD_CODE }, 409);
  }
  // Owner 2026-10-30: no tip until the Helpr has verified their ID: no page opens and no money is taken. The unpaid row
  // start wrote is harmless (it holds nothing). FALSE while the identity_check switch is off. Fails closed.
  const tipIdHold = await checkIdentityHold(admin, helprId);
  if (tipIdHold.kind === "error") {
    console.error(`[declutter-checkout] tip: ID check read failed for ${helprId}: ${tipIdHold.message}`);
    return json({ error: "tip_check_failed" }, 500);
  }
  if (tipIdHold.kind === "waits") return json({ error: "tip_waits_on_identity" }, 409);
  const mode = await stripeModeForParties(admin, [user.id, helprId], { caller: user.id });
  const stripe = new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" });
  // Phase W (owner 11-27): the website's Stripe form inside our own sheet; the app keeps the hosted page.
  const surface = await checkoutSurface(admin, user, body, mode);
  // A row that already has a page (a retry after Stripe's key window): that page, never a second one.
  if (tip.stripe_session_id) {
    const pageMode = sessionIdMode(tip.stripe_session_id);
    const pageStripe = pageMode && pageMode !== mode ? new Stripe(stripeSecretKeyFor(pageMode), { apiVersion: "2025-08-27.basil" }) : stripe;
    let prior: Stripe.Checkout.Session | null = null;
    try {
      prior = await pageStripe.checkout.sessions.retrieve(tip.stripe_session_id);
    } catch (e) {
      console.error(`[declutter-checkout] tip ${tip.tip_id}: prior page read failed: ${caughtMessage(e)}`);
      return json({ error: TRY_AGAIN }, 500);
    }
    if (prior.status === "open") {
      const again = pageServes(prior, surface) ? pageAnswer(prior, surface) : null;
      if (again) return json({ ...again, tip_id: tip.tip_id });
      // Phase W: an open page of the other kind (the switch changed mid-attempt). A tip row keeps ONE page, so this
      // attempt cannot get a new one: close it, so it can never be paid beside the next attempt's, and ask for a new
      // attempt (the prompt opened again is a new tip row). A refused close is re-read: paid only when complete.
      try {
        await pageStripe.checkout.sessions.expire(tip.stripe_session_id);
      } catch (e) {
        // Paid meanwhile, or a Stripe error: logged, and a re-read decides.
        console.log(JSON.stringify({ event: "declutter_tip_page_expire_refused", session: tip.stripe_session_id, detail: String(e).slice(0, 200) }));
        const reread = await pageStripe.checkout.sessions.retrieve(tip.stripe_session_id);
        if (reread.status === "complete") return json({ error: "tip_already_paid" }, 409);
        return json({ error: TRY_AGAIN }, 503);
      }
      return json({ error: "tip_page_closed" }, 409);
    }
    if (prior.status === "complete") return json({ error: "tip_already_paid" }, 409);
    return json({ error: "tip_page_closed" }, 409);
  }
  // A new attempt (the panel was drawn again): a tip on this delivery paid moments ago and not recorded yet is THE tip.
  // Any amount: once it is recorded the app offers no second one.
  const { data: tipRows, error: tipRowsErr } = await admin.from("helpr_task_tips").select("stripe_session_id")
    .eq("task_id", taskId).eq("tipper_id", user.id).eq("payment_status", "pending").gte("created_at", lastDayIso())
    .not("stripe_session_id", "is", null) // a refused try leaves a row with no page: it must not push the paid one out of the five
    .order("created_at", { ascending: false }).limit(5);
  if (tipRowsErr) {
    console.error(`[declutter-checkout] tip: earlier tips read failed for task ${taskId}: ${tipRowsErr.message}`);
    return json({ error: "tip_check_failed" }, 500);
  }
  if (await anyPagePaid(stripe.checkout.sessions, pageIds(tipRows), mode)) return json({ error: "tip_already_paid" }, 409);
  const q = tipChargeBreakdown(tipCents);
  let payerCustomer: string | undefined;
  try {
    payerCustomer = (await storedStripeCustomer(admin, user.id, mode)) ?? undefined;
  } catch (e) {
    // The page asks for the email instead: the stored customer only pre-fills it.
    console.error(`[declutter-checkout] tip: stored customer read failed: ${caughtMessage(e)}`);
  }
  let session: Stripe.Checkout.Session;
  try {
    // Q2140: a stored customer Stripe no longer has is replaced once and the page retried (":new-wallet" key).
    session = await withStoredWalletCustomer(admin, stripe, user, mode, payerCustomer, (payer, walletRetry) => stripe.checkout.sessions.create({
      ...(payer ? { customer: payer } : { customer_email: user.email }),
      mode: "payment",
      line_items: [{
        quantity: 1,
        price_data: {
          currency: "usd",
          tax_behavior: "exclusive",
          // Owner 2026-10-25: the tipper sees only the total they pay, no card-fee line; the
          // application fee below still keeps exactly the fee, so the Helpr's transfer is the tip.
          product_data: { name: `Tip — ${tip.title}`, description: `Your Helpr receives your whole $${(q.tipCents / 100).toFixed(2)} tip.`, tax_code: NONTAXABLE_TAX_CODE },
          unit_amount: q.chargeCents,
        },
      }],
      // Card (incl. Apple/Google Pay) and Link only: the fee recovers the CARD rate (Q383).
      payment_method_types: TIP_PAYMENT_METHOD_TYPES,
      adaptive_pricing: { enabled: false },
      payment_method_options: threeDSecureOptions(q.chargeCents),
      payment_intent_data: {
        // Held (owner #3706): charged on the platform; declutter-money transfers exactly the tip from this
        // charge with the delivery pay. Otherwise the job tip's destination charge: the Helpr gets
        // charge - application fee = the tip at once.
        ...(held ? {} : { transfer_data: { destination: account as string }, application_fee_amount: q.feeCents }),
        // tipper_id: a refund or dispute notice finds who paid (refundNotice reads md.tipper_id; lh-money-escrow review #3).
        metadata: { kind: "declutter_delivery_tip", tip_id: tip.tip_id, tipper_id: user.id, held: held ? "1" : "0", tip_cents: String(q.tipCents), fee_cents: String(q.feeCents), helper_cents: String(q.helperCents) },
      },
      metadata: { kind: "declutter_delivery_tip", tip_id: tip.tip_id, task_id: taskId, tipper_id: user.id, helpr_id: helprId, tip_cents: String(q.tipCents), charge_cents: String(q.chargeCents) },
      ...surfaceRedirects(surface, {
        success_url: buildRedirectUrl("/declutter?view=cart&tipped=1", isNativeRequest(body)),
        cancel_url: buildRedirectUrl("/declutter?view=cart", isNativeRequest(body)),
      }, buildRedirectUrl("/declutter?view=cart&tipped=1", false)),
      // Q2861: ":app" when the app asked (its return pages differ from the website's; Stripe refuses a reused key whose
      // params differ). Only that flag, not a digest of the whole request: an attach-failed retry must replay THIS page,
      // never open a second payable tip page beside it (the row would keep only one).
    }, { idempotencyKey: `delivery-tip-${tip.tip_id}-c${q.chargeCents}${surfaceKeySuffix(surface)}${isNativeRequest(body) ? ":app" : ""}${walletRetry ? ":new-wallet" : ""}` }));
  } catch (tipErr) {
    const refused = await noteDestinationChargeRefused(tipErr, {
      fn: "declutter-checkout", what: "A delivery tip checkout", helperId: helprId, fields: { task_id: taskId, tip_cents: tipCents, held: held ? "yes" : "no" },
    });
    // Stripe refused the Helpr's account before any money moved; the ops alert is sent (once a day).
    if (refused) return json({ error: "tip_not_sent" }, 409);
    throw tipErr;
  }
  const { data: attached, error: attachErr } = await admin.rpc("helpr_task_tip_attach", { p_tip_id: tip.tip_id, p_session_id: session.id });
  if (attachErr) {
    // Not recorded yet: the page stays open, and a retry replays this same page (the Stripe key) and
    // records it (lh-money-escrow review nit 5: expiring it here would hand the retry a dead page).
    console.error(`[declutter-checkout] tip ${tip.tip_id}: page not recorded: ${attachErr.message}`);
    return json({ error: TRY_AGAIN }, 500);
  }
  if (attached !== true) {
    // The row kept another page: this one must not stay payable.
    console.error(`[declutter-checkout] tip ${tip.tip_id}: the row holds another page`);
    await expirePage(stripe, session.id);
    return json({ error: TRY_AGAIN }, 409);
  }
  const answer = pageAnswer(session, surface);
  if (!answer) {
    // Recorded on the row but not showable: closed, and the next attempt is a new tip (tip_page_closed on a retry).
    await expirePage(stripe, session.id);
    console.error(`[declutter-checkout] tip ${tip.tip_id}: session ${session.id} came back without a ${surface} page`);
    return json({ error: TRY_AGAIN }, 500);
  }
  return json({ ...answer, tip_id: tip.tip_id });
}

/** A Checkout page lives at most 24 hours, so an older unpaid row has nothing left to ask Stripe about. */
const lastDayIso = () => new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
const pageIds = (rows: unknown) => ((rows ?? []) as Array<{ stripe_session_id?: string | null }>).map((r) => r.stripe_session_id);

type BumpStart = { bump_id: string; amount_cents: number; days: number; title: string; status: string; stripe_session_id: string | null };

/** VD-10: the seller bumps their own live listing (see the header). The amount is SQL's, never the request's. */
async function bump(body: Record<string, unknown>, user: { id: string; email?: string }, asSeller: Db, admin: Db) {
  const itemId = typeof body.item_id === "string" && UUID_RE.test(body.item_id) ? body.item_id : "";
  if (!itemId) return json({ error: "item_not_found" }, 404);
  const days = body.days === 1 || body.days === 7 ? body.days : null;
  const attemptId = typeof body.bump_attempt_id === "string" && UUID_RE.test(body.bump_attempt_id) ? body.bump_attempt_id : "";
  if (days === null || !attemptId) return json({ error: "invalid_bump_days" }, 400);
  // The Stripe mode is the caller's own (a test account pays in test mode, everyone else in live). Bumps charge real
  // money (owner 2026-12-11 11:35 PM, "Yes, charge real money"); the amount is still SQL's, never the request's.
  const mode = await stripeModeForParties(admin, [user.id], { caller: user.id });
  const { data, error } = await asSeller.rpc("declutter_bump_start", { p_item_id: itemId, p_days: days, p_attempt_id: attemptId });
  if (error?.code === "PGRST202") return json({ error: "bump_unavailable" }, 503);
  if (error) return rpcRefusal(error);
  const row = (Array.isArray(data) ? data[0] : data) as BumpStart | undefined;
  if (!row?.bump_id || !Number.isInteger(row.amount_cents) || row.amount_cents <= 0 || row.days !== days) {
    console.error(`[declutter-checkout] bump for item ${itemId} came back without its row`);
    return json({ error: TRY_AGAIN }, 500);
  }
  if (row.status === "paid") return json({ error: "bump_already_paid" }, 409);
  const stripe = new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" });
  const surface = await checkoutSurface(admin, user, body, mode);
  if (row.stripe_session_id) {
    // A retry of the same tap: that page while it is open, never a second one. Read in the page's own mode.
    const pageMode = sessionIdMode(row.stripe_session_id);
    const pageStripe = pageMode && pageMode !== mode ? new Stripe(stripeSecretKeyFor(pageMode), { apiVersion: "2025-08-27.basil" }) : stripe;
    let prior: Stripe.Checkout.Session;
    try {
      prior = await pageStripe.checkout.sessions.retrieve(row.stripe_session_id);
    } catch (e) {
      console.error(`[declutter-checkout] bump ${row.bump_id}: prior page read failed: ${caughtMessage(e)}`);
      return json({ error: TRY_AGAIN }, 500);
    }
    if (prior.status === "complete") return json({ error: "bump_already_paid" }, 409);
    if (prior.status === "open") {
      const again = pageServes(prior, surface) ? pageAnswer(prior, surface) : null;
      if (again) return json({ ...again, bump_id: row.bump_id });
      // An open page of the other kind (lh-money-escrow review #1): closed first, so it can never be paid beside the
      // next attempt's page. A refused close is read again: paid only when complete.
      try {
        await pageStripe.checkout.sessions.expire(row.stripe_session_id);
      } catch (e) {
        // Paid meanwhile, or a Stripe error: logged, and a re-read decides (as the delivery tip).
        console.log(JSON.stringify({ event: "declutter_bump_page_expire_refused", session: row.stripe_session_id, detail: String(e).slice(0, 200) }));
        const reread = await pageStripe.checkout.sessions.retrieve(row.stripe_session_id);
        if (reread.status === "complete") return json({ error: "bump_already_paid" }, 409);
        return json({ error: TRY_AGAIN }, 503);
      }
    }
    return json({ error: "bump_page_closed" }, 409);
  }
  // A new attempt: the same bump paid moments ago and not recorded yet is this one, not a second (once it is recorded,
  // another bump is the seller's own choice and adds time).
  const { data: bumpRows, error: bumpRowsErr } = await admin.from("declutter_bumps").select("stripe_session_id")
    .eq("item_id", itemId).eq("seller_id", user.id).eq("days", row.days).eq("status", "pending").gte("created_at", lastDayIso())
    .not("stripe_session_id", "is", null) // as the tip's read
    .is("paid_at", null) // paid but never applied (the item had sold or come down; staff refund it): the webhook says so
    .order("created_at", { ascending: false }).limit(5);
  if (bumpRowsErr) {
    console.error(`[declutter-checkout] bump: earlier bumps read failed for item ${itemId}: ${bumpRowsErr.message}`);
    return json({ error: TRY_AGAIN }, 503);
  }
  if (await anyPagePaid(stripe.checkout.sessions, pageIds(bumpRows), mode)) return json({ error: "bump_already_paid" }, 409);
  let bumpPayer: string | undefined;
  try {
    bumpPayer = (await storedStripeCustomer(admin, user.id, mode)) ?? undefined;
  } catch (e) {
    // The page asks for the email instead: the stored customer only pre-fills it.
    console.error(`[declutter-checkout] bump: stored customer read failed: ${caughtMessage(e)}`);
  }
  const meta = { kind: "declutter_bump", bump_id: row.bump_id, item_id: itemId, seller_id: user.id, days: String(row.days), amount_cents: String(row.amount_cents) };
  const session = await withStoredWalletCustomer(admin, stripe, user, mode, bumpPayer, (payer, walletRetry) => stripe.checkout.sessions.create({
    ...(payer ? { customer: payer } : { customer_email: user.email }),
    mode: "payment",
    // Card only, so Stripe's Link wallet stays off this page as on the other card-only Declutter pages.
    wallet_options: { link: { display: "never" } },
    line_items: [{
      quantity: 1,
      price_data: {
        currency: "usd",
        tax_behavior: "exclusive",
        // Advertising placement, not taxed (the job boost's tax code).
        product_data: { name: row.days === 1 ? "Bump, 1 day" : "Bump, 7 days", description: `Moves "${row.title}" to the top of Declutter.`, tax_code: NONTAXABLE_TAX_CODE },
        unit_amount: row.amount_cents,
      },
    }],
    // Card (Apple Pay and Google Pay ride on card) only, as the job boost (Q2084).
    payment_method_types: ["card"],
    adaptive_pricing: { enabled: false },
    // The repo's one 3D Secure rule (threeDSecureOnLargeCharges): a $1 or $5 bump is far below it, so this is "automatic".
    payment_method_options: threeDSecureOptions(row.amount_cents),
    payment_intent_data: { metadata: meta },
    metadata: meta,
    ...surfaceRedirects(surface, {
      success_url: buildRedirectUrl("/declutter?view=selling&bumped=1", isNativeRequest(body)),
      cancel_url: buildRedirectUrl("/declutter?view=selling", isNativeRequest(body)),
    }, buildRedirectUrl("/declutter?view=selling&bumped=1", false)),
  }, { idempotencyKey: `declutter-bump-${row.bump_id}-c${row.amount_cents}${surfaceKeySuffix(surface)}${isNativeRequest(body) ? ":app" : ""}${walletRetry ? ":new-wallet" : ""}` }));
  const { data: attached, error: attachErr } = await admin.rpc("declutter_bump_attach", { p_bump_id: row.bump_id, p_session_id: session.id });
  if (attachErr) {
    // Not recorded: the page stays open and a retry of this tap replays it (same key) and records it.
    console.error(`[declutter-checkout] bump ${row.bump_id}: page not recorded: ${attachErr.message}`);
    return json({ error: TRY_AGAIN }, 500);
  }
  if (attached !== true) {
    // The row holds another page: this one must not stay payable.
    await expirePage(stripe, session.id);
    return json({ error: TRY_AGAIN }, 409);
  }
  const answer = pageAnswer(session, surface);
  if (!answer) {
    await expirePage(stripe, session.id);
    return json({ error: TRY_AGAIN }, 500);
  }
  return json({ ...answer, bump_id: row.bump_id });
}

/** An ISO time string the database can read, or null. */
function isoTime(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 40 || Number.isNaN(Date.parse(v))) return null;
  return new Date(v).toISOString();
}

/**
 * Would declutter_start_checkout refuse this seller delivery (offer not
 * available, or the time no longer open)? Asked only before closing an open
 * page to switch it to seller delivery. null = it would go ahead.
 */
async function sellerDeliveryRefused(asBuyer: Db, sellerId: string, slotStart: string): Promise<Response | null> {
  const { data, error } = await asBuyer.rpc("declutter_seller_delivery_offer", { p_seller_id: sellerId });
  if (error) return rpcRefusal(error);
  const offer = data as { available?: boolean; reason?: string | null; slots?: string[] } | null;
  if (!offer?.available) return json({ error: "seller_delivery_unavailable", reason: offer?.reason ?? null }, 400);
  const want = Date.parse(slotStart);
  if (!(offer.slots ?? []).some((s) => Date.parse(s) === want)) return json({ error: "slot_unavailable" }, 400);
  return null;
}

async function sellerDeliveryQuote(body: Record<string, unknown>, user: { id: string }, asBuyer: Db, admin: Db) {
  const sellerId = typeof body.seller_id === "string" ? body.seller_id : "";
  if (!UUID_RE.test(sellerId) || sellerId === user.id) return json({ error: "item_not_found" }, 404);
  // New work for the seller: the switch, from the verified user, never the body.
  const off = await requireFeature(admin, "declutter_seller_delivery", user, corsHeaders);
  if (off) return off;
  const declutterOff = await requireFeature(admin, "declutter", user, corsHeaders);
  if (declutterOff) return declutterOff;
  // lh-authz-rls review #3: the buyer's own cart with this seller first (the offer RPC's
  // cart and seller checks), so no address is geocoded or stored against an arbitrary id.
  const { error: cartErr } = await asBuyer.rpc("declutter_seller_delivery_offer", { p_seller_id: sellerId });
  if (cartErr) return rpcRefusal(cartErr);
  if (body.address !== undefined && body.address !== null && body.address !== "") {
    const address = plausibleAddress(body.address);
    if (!address) return json({ error: "invalid_address" }, 400);
    const point = await geocodeDropoff(address);
    if ("miss" in point) {
      if (point.miss === "not_found") return json({ error: "address_not_found" }, 422);
      console.error(JSON.stringify({ event: "dropoff_geocode_unavailable", status: point.status, detail: point.detail }));
      await postSlackOpsAlert({
        kind: "custom", severity: "warning", oncePerDayKey: "declutter-dropoff-geocode-unavailable",
        title: "Declutter delivery: the address lookup is not answering",
        message: `Nominatim could not answer a drop-off lookup (${point.detail}). Buyers are told to try again in a minute; delivery quotes fail until it answers.`,
        fields: { Status: point.status ?? "no answer" },
      }).catch((e) => console.error(JSON.stringify({ event: "dropoff_geocode_alert_failed", detail: String(e).slice(0, 200) })));
      return json({ error: "geocode_unavailable" }, 503);
    }
    const { error: setErr } = await admin.rpc("declutter_set_delivery_dropoff", {
      p_buyer: user.id, p_seller: sellerId, p_address: address, p_area_label: point.areaLabel, p_lat: point.lat, p_lng: point.lng,
    });
    // A seller id that is no member (foreign key) answers like any unknown seller.
    if (setErr) return setErr.code === "23503" ? json({ error: "item_not_found" }, 404) : rpcRefusal(setErr);
  }
  const { data: offer, error: offerErr } = await asBuyer.rpc("declutter_seller_delivery_offer", { p_seller_id: sellerId });
  if (offerErr) return rpcRefusal(offerErr);
  return json({ offer });
}

async function cancelSale(body: Record<string, unknown>, user: { id: string }, asSeller: Db, admin: Db) {
  const itemId = typeof body.item_id === "string" ? body.item_id : "";
  if (!UUID_RE.test(itemId)) return json({ error: "item_not_found" }, 404);
  const { data: strikes, error } = await asSeller.rpc("declutter_seller_cancel_sale", { p_item_id: itemId });
  if (error) return rpcRefusal(error);
  const { data: sessionId, error: readErr } = await admin.rpc("declutter_cancelled_sale_session", {
    p_item_id: itemId, p_seller: user.id,
  });
  if (readErr) {
    // The sale IS cancelled; the page dies within 30 min on its own and a
    // payment on it is refunded in full by the webhook.
    console.error(`[declutter-checkout] cancelled-sale page read failed: ${readErr.message}`);
  } else if (typeof sessionId === "string" && sessionId) {
    const mode = sessionIdMode(sessionId);
    if (mode) await expirePage(new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" }), sessionId);
  }
  return json({ strikes });
}

/**
 * DEC-129: "Remove" on a cart line whose payment page the buyer opened and then left. declutter_remove_cart_item refuses
 * (checkout_open) while a page can still be paid, and Stripe keeps a page open 31 minutes after the buyer backs out,
 * so the line promised "Remove it anytime" stayed stuck. The app calls this only after that refusal: the order's page
 * is closed on Stripe first, the order is told its page is closed (declutter_checkout_page_closed, service only), and
 * the remove runs AS THE BUYER under every SQL rule. A page paid meanwhile answers paid; a page Stripe would not close
 * and that is still open answers try again, and nothing is removed.
 */
async function removeLine(body: Record<string, unknown>, user: { id: string }, asBuyer: Db, admin: Db) {
  const lineId = typeof body.line_id === "string" ? body.line_id : "";
  if (!UUID_RE.test(lineId)) return json({ error: "item_not_found" }, 404);
  const { data: line, error: lineErr } = await admin.from("declutter_cart_items")
    .select("order_id").eq("id", lineId).eq("buyer_id", user.id).maybeSingle();
  if (lineErr) throw new Error(`cart line read failed: ${lineErr.message}`);
  if (!line) return json({ error: "item_not_found" }, 404);
  const orderId = (line as { order_id: string | null }).order_id;
  if (orderId) {
    const { data: order, error: orderErr } = await admin.from("declutter_orders")
      .select("status, stripe_checkout_session_id").eq("id", orderId).maybeSingle();
    if (orderErr) throw new Error(`order read failed: ${orderErr.message}`);
    const o = order as { status: string; stripe_checkout_session_id: string | null } | null;
    const sessionId = o?.status === "awaiting_payment" ? o.stripe_checkout_session_id : null;
    if (sessionId) {
      const mode = sessionIdMode(sessionId);
      if (!mode) return json({ error: TRY_AGAIN }, 503);
      const stripe = new Stripe(stripeSecretKeyFor(mode), { apiVersion: "2025-08-27.basil" });
      try {
        await stripe.checkout.sessions.expire(sessionId);
      } catch (e) {
        // Stripe refuses a page that was paid meanwhile or already timed out, and a 5xx throws too: read it again.
        console.log(JSON.stringify({ event: "declutter_page_expire_refused", session: sessionId, detail: String(e).slice(0, 200) }));
        const again = await stripe.checkout.sessions.retrieve(sessionId);
        if (again.status === "complete") return json({ paid: true, order_id: orderId });
        if (again.status !== "expired") return json({ error: TRY_AGAIN }, 503);
      }
      const { error: closeErr } = await admin.rpc("declutter_checkout_page_closed", { p_order_id: orderId, p_session_id: sessionId });
      if (closeErr) throw new Error(`page closed write failed: ${closeErr.message}`);
    }
  }
  const { data: result, error } = await asBuyer.rpc("declutter_remove_cart_item", { p_line_id: lineId });
  if (error) return rpcRefusal(error);
  return json({ result });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const rl = await checkRateLimit(req, { windowMs: 60_000, maxRequests: 10, keyPrefix: "declutter-checkout" });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader) return json({ error: "not_authenticated" }, 401);
  // The member's own client: the RPCs run as them, under every SQL rule.
  const asMember = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: authData, error: authError } = await getUserTwoStep(asMember, authHeader);
  const user = authData?.user;
  if (authError || !user) return json({ error: "not_authenticated" }, 401);
  const unconfirmed = refuseUnconfirmedEmail(user, corsHeaders);
  if (unconfirmed) return unconfirmed;
  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
  );

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    // Paid boosts are not sold inside the iPhone app (roadmap F5, Apple's rules), as create-boost-payment refuses job
    // boosts. `platform` is what the app sends now; the live update already on phones shows the button and sends none,
    // so the iPhone app's own origin counts too. First, so nobody agrees to new Terms only to be refused.
    if (body.action === "bump" && (body.platform === "ios" || req.headers.get("Origin") === "capacitor://localhost")) {
      return json({ error: "bump_website_only" }, 403);
    }
    // Paying for an item, raising a pay offer, tipping and paying for a Bump are commitments: the
    // caller must have accepted the current Terms (_shared/requireCurrentTerms.ts).
    if (body.action === "pay" || body.action === "raise_pay" || body.action === "delivery_tip" || body.action === "bump") {
      const staleTerms = await refuseStaleTerms(admin, user, corsHeaders);
      if (staleTerms) return staleTerms;
    }
    if (body.action === "pay") return await pay(body, user, asMember, admin);
    if (body.action === "cancel_sale") return await cancelSale(body, user, asMember, admin);
    if (body.action === "delivery_quote") return await deliveryQuote(body, user, asMember, admin);
    if (body.action === "raise_pay") return await raisePay(body, user, asMember, admin);
    if (body.action === "seller_delivery_quote") return await sellerDeliveryQuote(body, user, asMember, admin);
    if (body.action === "delivery_tip") return await deliveryTip(body, user, asMember, admin);
    if (body.action === "remove_line") return await removeLine(body, user, asMember, admin);
    if (body.action === "bump") return await bump(body, user, asMember, admin);
    return json({ error: "invalid_action" }, 400);
  } catch (error) {
    if (error instanceof StripeModeRefused) return stripeModeRefusedResponse(error, corsHeaders);
    console.error("[declutter-checkout] error:", error);
    return json({ error: TRY_AGAIN }, 500);
  }
});
