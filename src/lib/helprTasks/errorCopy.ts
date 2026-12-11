/**
 * Words for every refusal the shared Helpr task RPCs (helpr_*, Declutter slice
 * 5, 20261017055505) can raise. They live here, not in RPC_ERROR_COPY
 * (src/lib/lifecycleErrors.ts), because that table is in the bundle every
 * signed-in page loads, and only the delivery screens call these RPCs: moving
 * them out kept /posts inside its critical-path budget (Q178, 2026-10-17).
 *
 * The words themselves are DECLUTTER_ERROR_COPY's, exact against the
 * migrations. src/test/rpcErrorCopyCoverage.test.ts checks this table with
 * RPC_ERROR_COPY: every code each helpr_* RPC can raise has a line here, and no
 * line names a code it no longer raises.
 */
import { DECLUTTER_ERROR_COPY as DC } from "@/lib/declutter/errors";
import type { MsgKey } from "@/lib/i18n/en";
import { getLang, t } from "@/lib/i18n/language";

// Shops Helpr delivery: SHOPS_ERROR_COPY's words (src/lib/shops/errors.ts), copied so the delivery screens' chunk
// does not load the Shops table.
const SHOP_ORDER_NOT_FOUND = "This order isn't available.";
const SHOP_ORDER_NOT_CHARGED_YET = "The buyer's card isn't charged yet. Try again in a few minutes.";
const SHOP_DELIVERY_MADE = "The delivery was already made, so its price doesn't come back.";

export const HELPR_TASK_RPC_ERROR_COPY = {
  helpr_my_tasks: {
    not_authenticated: DC.not_authenticated,
  },
  // 20261203193644 (FTU-1262): the caller's own delivery strike count on Deliver and the Back out sheet.
  helpr_my_delivery_strikes: {
    not_authenticated: DC.not_authenticated,
  },
  helpr_go_online: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_choice: "Something went wrong. Try again.",
    invalid_hours: "Choose 1 to 12 hours.",
    invalid_location: "We couldn't read your location. Try again, or go online from your saved area.",
    invalid_radius: "Choose 1 to 50 miles.",
    location_needed: "Add your area in your profile, or tap \"Nearest first\" to share your location, to go online.",
    not_authenticated: DC.not_authenticated,
    payout_setup_incomplete: DC.payout_setup_incomplete,
    under_18: DC.under_18,
  },
  helpr_route_suggestions: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    payout_setup_incomplete: DC.payout_setup_incomplete,
    task_not_found: DC.task_not_found,
    under_18: DC.under_18,
  },
  // 20261101184555: the delivery live map (the Helpr's position, shared while driving).
  helpr_share_position: {
    account_restricted: DC.account_restricted,
    bad_position: "We couldn't read your location. Try again.",
    not_authenticated: DC.not_authenticated,
  },
  helpr_stop_sharing: {
    not_authenticated: DC.not_authenticated,
  },
  helpr_my_route: {
    feature_disabled: DC.feature_disabled,
    invalid_location: DC.invalid_location,
    not_authenticated: DC.not_authenticated,
  },
  helpr_set_vehicle: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    invalid_vehicle: DC.invalid_vehicle,
    not_authenticated: DC.not_authenticated,
    vehicle_photo_required: DC.vehicle_photo_required,
    // Q2452 (20261028012406): a held delivery must still fit the vehicle saved.
    vehicle_in_use: "You have a delivery that needs this vehicle. Finish it or back out of it first.",
  },
  helpr_task_accept: {
    // Shops Helpr delivery (20261106194913): reached through a shop task's step (shop_complete_handover, shop_delivery_refund).
    delivery_made: SHOP_DELIVERY_MADE,
    order_not_charged_yet: SHOP_ORDER_NOT_CHARGED_YET,
    order_not_found: SHOP_ORDER_NOT_FOUND,
    refund_payment_unknown: DC.refund_payment_unknown,
    too_many_taken: DC.too_many_taken,
    too_many_releases: DC.too_many_releases,
    account_restricted: DC.account_restricted,
    already_paid_out: DC.already_paid_out,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    delivery_not_done: DC.delivery_not_done,
    feature_disabled: DC.feature_disabled,
    // ID once (20261020044552): taking a delivery is the Helpr's accept.
    // Never "go to Settings": Settings never starts the ID check (owner 11-20, src/test/noProactiveIdEntryPoints.test.ts).
    helper_identity_unverified: "Verify your ID with Stripe to take this delivery. It takes about 2 minutes, and you only do it once.",
    identity_required_to_deliver: "Verify your ID with Stripe to take this delivery. It takes about 2 minutes, and you only do it once.",
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    // FTU-0999: DC.invalid_slot is the buyer's words ("your 7-day pickup deadline"); this is the Helpr taking a delivery.
    invalid_slot: "That pickup time isn't open any more. Pick another of the seller's pickup times.",
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    no_delivery_fee: DC.no_delivery_fee,
    not_authenticated: DC.not_authenticated,
    order_not_paid: DC.order_not_paid,
    own_task: DC.own_task,
    payout_setup_incomplete: DC.payout_setup_incomplete,
    problem_open: DC.problem_open,
    refund_amount_unknown: DC.refund_amount_unknown,
    task_not_found: DC.task_not_found,
    task_taken: DC.task_taken,
    under_18: DC.under_18,
    unknown_task_source: DC.unknown_task_source,
    vehicle_too_small: DC.vehicle_too_small,
    // Q2452 (20261028012406): every delivery needs a car.
    vehicle_needs_car: "Add your car under Your vehicle to take deliveries.",
  },
  // DEC-207 (20261210130000): the buyer's review of the delivery Helpr after "I got it".
  helpr_task_review_open: {},
  helpr_task_leave_review: {
    account_restricted: DC.account_restricted,
    already_reviewed: "You already rated this delivery.",
    comment_too_long: DC.comment_too_long,
    feature_disabled: DC.feature_disabled,
    invalid_stars: DC.invalid_stars,
    not_authenticated: DC.not_authenticated,
    not_handed_over: "You can rate the delivery once you tap I got it.",
    review_contact_info: DC.review_contact_info,
    review_window_closed: "Ratings close 14 days after the delivery.",
    task_not_found: DC.task_not_found,
  },
  helpr_task_customer_confirm: {
    // Shops Helpr delivery (20261106194913): reached through a shop task's step (shop_complete_handover, shop_delivery_refund).
    delivery_made: SHOP_DELIVERY_MADE,
    order_not_charged_yet: SHOP_ORDER_NOT_CHARGED_YET,
    order_not_found: SHOP_ORDER_NOT_FOUND,
    refund_payment_unknown: DC.refund_payment_unknown,
    // BUY-36 (20261031231150): reached through the steps it runs (the close, the confirm, the debt take, the lock).
    item_going_back: "This item is going back to the seller.",
    account_restricted: DC.account_restricted,
    already_paid_out: DC.already_paid_out,
    delivery_not_done: DC.delivery_not_done,
    delivery_on_the_way: DC.delivery_on_the_way,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    no_delivery_fee: DC.no_delivery_fee,
    not_authenticated: DC.not_authenticated,
    order_not_paid: DC.order_not_paid,
    problem_open: DC.problem_open,
    refund_amount_unknown: DC.refund_amount_unknown,
    task_not_found: DC.task_not_found,
    unknown_task_source: DC.unknown_task_source,
  },
  helpr_task_delivered: {
    // Shops Helpr delivery (20261106194913): reached through a shop task's step (shop_complete_handover, shop_delivery_refund).
    delivery_made: SHOP_DELIVERY_MADE,
    order_not_charged_yet: SHOP_ORDER_NOT_CHARGED_YET,
    order_not_found: SHOP_ORDER_NOT_FOUND,
    refund_payment_unknown: DC.refund_payment_unknown,
    // BUY-36 (20261031231150): reached through the steps it runs (the close, the confirm, the debt take, the lock).
    delivery_on_hold: "You reported this delivery. Follow the steps on it.",
    account_restricted: DC.account_restricted,
    already_paid_out: DC.already_paid_out,
    delivery_not_done: DC.delivery_not_done,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    location_required: DC.location_required,
    no_delivery_fee: DC.no_delivery_fee,
    not_at_dropoff: DC.not_at_dropoff,
    not_authenticated: DC.not_authenticated,
    not_picked_up_yet: DC.not_picked_up_yet,
    order_not_paid: DC.order_not_paid,
    photo_not_uploaded: DC.photo_not_uploaded,
    photo_too_old: DC.photo_too_old,
    problem_open: DC.problem_open,
    refund_amount_unknown: DC.refund_amount_unknown,
    task_not_found: DC.task_not_found,
    unknown_task_source: DC.unknown_task_source,
  },
  // The Helpr's own pickup time at this seller, on the accept card (20261030152601): the same refusals.
  helpr_task_same_pickup_slot: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    payout_setup_incomplete: DC.payout_setup_incomplete,
    task_not_found: DC.task_not_found,
    under_18: DC.under_18,
  },
  // The seller's pickup windows for an open delivery (20261028232930): helpr_task_assert_helpr's refusals and the task.
  helpr_task_pickup_windows: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    payout_setup_incomplete: DC.payout_setup_incomplete,
    task_not_found: DC.task_not_found,
    under_18: DC.under_18,
  },
  helpr_task_picked_up: {
    // Shops Helpr delivery (20261106194913): reached through a shop task's step (shop_complete_handover, shop_delivery_refund).
    delivery_made: SHOP_DELIVERY_MADE,
    order_not_charged_yet: SHOP_ORDER_NOT_CHARGED_YET,
    order_not_found: SHOP_ORDER_NOT_FOUND,
    refund_payment_unknown: DC.refund_payment_unknown,
    account_restricted: DC.account_restricted,
    already_paid_out: DC.already_paid_out,
    delivery_not_done: DC.delivery_not_done,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    location_required: DC.location_required,
    no_delivery_fee: DC.no_delivery_fee,
    not_at_pickup: DC.not_at_pickup,
    not_authenticated: DC.not_authenticated,
    order_not_paid: DC.order_not_paid,
    photo_not_uploaded: DC.photo_not_uploaded,
    photo_too_old: DC.photo_too_old,
    problem_open: DC.problem_open,
    refund_amount_unknown: DC.refund_amount_unknown,
    task_not_active: DC.task_not_active,
    task_not_found: DC.task_not_found,
    // 20261030012018 (audit 1c #1): not before 30 minutes ahead of the pickup, unless the seller tapped Handed over.
    too_early: "You can mark it picked up 30 minutes before the pickup time, or once the seller taps Handed over.",
    unknown_task_source: DC.unknown_task_source,
  },
  // The seller's "Handed over" (20261030012018).
  helpr_task_cant_finish: {
    // BUY-36 (20261031231150): reached through the steps it runs (the close, the confirm, the debt take, the lock).
    item_not_found: DC.item_not_found,
    account_restricted: DC.account_restricted,
    already_reported: "You already reported this delivery. Follow the steps on it.",
    invalid_reason: DC.invalid_reason,
    not_authenticated: DC.not_authenticated,
    not_picked_up_yet: DC.not_picked_up_yet,
    note_required: DC.note_required,
    problem_open: DC.problem_open,
    task_not_found: DC.task_not_found,
  },
  helpr_task_buyer_fix: {
    // BUY-36 (20261031231150): reached through the steps it runs (the close, the confirm, the debt take, the lock).
    item_not_found: DC.item_not_found,
    account_restricted: DC.account_restricted,
    fix_too_far: "The new address has to be within 25 miles of the old one.",
    fix_too_late: "The 24 hours to fix this are over.",
    location_required: DC.location_required,
    not_authenticated: DC.not_authenticated,
    note_required: "Tell the Helpr what changed.",
    nothing_to_fix: "There's nothing to fix on this delivery now.",
    problem_open: DC.problem_open,
    task_not_found: DC.task_not_found,
  },
  helpr_task_buyer_choose: {
    // Shops Helpr delivery (20261106194913): reached through a shop task's step (shop_complete_handover, shop_delivery_refund).
    delivery_made: SHOP_DELIVERY_MADE,
    order_not_charged_yet: SHOP_ORDER_NOT_CHARGED_YET,
    order_not_found: SHOP_ORDER_NOT_FOUND,
    refund_payment_unknown: DC.refund_payment_unknown,
    // BUY-36 (20261031231150): reached through the steps it runs (the close, the confirm, the debt take, the lock).
    already_paid_out: DC.already_paid_out,
    delivery_not_done: DC.delivery_not_done,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    no_delivery_fee: DC.no_delivery_fee,
    order_not_paid: DC.order_not_paid,
    refund_amount_unknown: DC.refund_amount_unknown,
    unknown_task_source: DC.unknown_task_source,
    account_restricted: DC.account_restricted,
    invalid_choice: "Something went wrong. Try again.",
    not_authenticated: DC.not_authenticated,
    note_required: "Tell the Helpr where and when you can meet.",
    nothing_to_choose: "There's nothing to choose on this delivery now.",
    problem_open: DC.problem_open,
    task_not_found: DC.task_not_found,
    too_late_to_collect: "The item is already back with the seller.",
  },
  helpr_task_returned: {
    // BUY-36 (20261031231150): reached through the steps it runs (the close, the confirm, the debt take, the lock).
    item_not_found: DC.item_not_found,
    account_restricted: DC.account_restricted,
    location_required: DC.location_required,
    not_at_pickup: DC.not_at_pickup,
    not_authenticated: DC.not_authenticated,
    not_returning: "This delivery isn't going back to the seller.",
    photo_not_uploaded: DC.photo_not_uploaded,
    photo_too_old: DC.photo_too_old,
    problem_open: DC.problem_open,
    task_not_found: DC.task_not_found,
  },
  helpr_task_seller_return_answer: {
    // Shops Helpr delivery (20261106194913): reached through a shop task's step (shop_complete_handover, shop_delivery_refund).
    delivery_made: SHOP_DELIVERY_MADE,
    order_not_charged_yet: SHOP_ORDER_NOT_CHARGED_YET,
    order_not_found: SHOP_ORDER_NOT_FOUND,
    refund_payment_unknown: DC.refund_payment_unknown,
    // BUY-36 (20261031231150): reached through the steps it runs (the close, the confirm, the debt take, the lock).
    already_paid_out: DC.already_paid_out,
    delivery_not_done: DC.delivery_not_done,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    no_delivery_fee: DC.no_delivery_fee,
    order_not_paid: DC.order_not_paid,
    refund_amount_unknown: DC.refund_amount_unknown,
    unknown_task_source: DC.unknown_task_source,
    account_restricted: DC.account_restricted,
    invalid_input: DC.invalid_input,
    not_authenticated: DC.not_authenticated,
    not_returned: "The Helpr hasn't said it's back yet.",
    note_required: DC.note_required,
    problem_open: DC.problem_open,
    task_not_found: DC.task_not_found,
  },
  helpr_task_handed_over: {
    account_restricted: DC.account_restricted,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    problem_open: DC.problem_open,
    task_not_active: "This delivery has no Helpr on it right now.",
    task_not_found: DC.task_not_found,
  },
  // The seller's one move of a Helpr's pickup (BUY-42, 20261031095846).
  helpr_task_seller_move_pickup: {
    account_restricted: DC.account_restricted,
    already_moved: "You can move a Helpr's pickup once. Message the Helpr if this time still doesn't work.",
    feature_disabled: DC.feature_disabled,
    invalid_slot: "Pick a new time at least 2 hours away, inside your pickup times.",
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
    problem_open: DC.problem_open,
    task_not_active: "This delivery has no Helpr booked to pick it up right now.",
    task_not_found: DC.task_not_found,
    too_late: "The pickup time has started. Message the Helpr instead.",
  },
  helpr_task_pickup_no_show: {
    // Shops Helpr delivery (20261106194913): reached through a shop task's step (shop_complete_handover, shop_delivery_refund).
    delivery_made: SHOP_DELIVERY_MADE,
    order_not_charged_yet: SHOP_ORDER_NOT_CHARGED_YET,
    order_not_found: SHOP_ORDER_NOT_FOUND,
    refund_payment_unknown: DC.refund_payment_unknown,
    account_restricted: DC.account_restricted,
    location_required: DC.location_required,
    not_at_pickup: DC.not_at_pickup,
    photo_not_uploaded: DC.photo_not_uploaded,
    photo_too_old: DC.photo_too_old,
    already_paid_out: DC.already_paid_out,
    delivery_not_done: DC.delivery_not_done,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    no_delivery_fee: DC.no_delivery_fee,
    not_authenticated: DC.not_authenticated,
    order_not_paid: DC.order_not_paid,
    problem_open: DC.problem_open,
    refund_amount_unknown: DC.refund_amount_unknown,
    task_not_active: DC.task_not_active,
    task_not_found: DC.task_not_found,
    too_early: DC.too_early,
    unknown_task_source: DC.unknown_task_source,
  },
  helpr_task_release: {
    // Shops Helpr delivery (20261106194913): reached through a shop task's step (shop_complete_handover, shop_delivery_refund).
    delivery_made: SHOP_DELIVERY_MADE,
    order_not_charged_yet: SHOP_ORDER_NOT_CHARGED_YET,
    order_not_found: SHOP_ORDER_NOT_FOUND,
    refund_payment_unknown: DC.refund_payment_unknown,
    task_not_active: DC.task_not_active,
    account_restricted: DC.account_restricted,
    already_paid_out: DC.already_paid_out,
    // AUD31-9: the Helpr pressing Back out after the pickup (a stale page) has the item; the buyer picked up nothing.
    // The server's own hint (helpr_task_release, 20261031102758).
    already_picked_up: "You already have the item. Deliver it, or report a problem.",
    delivery_not_done: DC.delivery_not_done,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    no_delivery_fee: DC.no_delivery_fee,
    not_authenticated: DC.not_authenticated,
    order_not_paid: DC.order_not_paid,
    problem_open: DC.problem_open,
    refund_amount_unknown: DC.refund_amount_unknown,
    task_not_found: DC.task_not_found,
    unknown_task_source: DC.unknown_task_source,
  },
  helpr_task_view: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    payout_setup_incomplete: DC.payout_setup_incomplete,
    task_not_found: DC.task_not_found,
    under_18: DC.under_18,
  },
  // Q1929: the buyer's "Raise the pay" panel on a delivery (20261021185418). Read only from the
  // delivery screen, so its words live here with the other delivery-screen RPCs.
  declutter_delivery_raise_status: {
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_authenticated: DC.not_authenticated,
  },
  // Audit 1c D3-6: how many deliveries are open, for a Helpr with no car yet (20261030044539).
  helpr_tasks_open_count: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    not_authenticated: DC.not_authenticated,
    payout_setup_incomplete: DC.payout_setup_incomplete,
    under_18: DC.under_18,
  },
  helpr_tasks_open_near: {
    account_restricted: DC.account_restricted,
    declutter_strikes_blocked: DC.declutter_strikes_blocked,
    feature_disabled: DC.feature_disabled,
    invalid_location: DC.invalid_location,
    not_authenticated: DC.not_authenticated,
    payout_setup_incomplete: DC.payout_setup_incomplete,
    under_18: DC.under_18,
  },
} as const;

/**
 * FTU-0975: helpr_task_accept's own ID refusal (helper_identity_unverified, 20261104175521): the delivery Helpr's ID
 * moment, the same one identity_required_to_deliver names. acceptTask (./api.ts) opens the ID sheet on either.
 */
export function isDeliverIdRefusal(error: unknown): boolean {
  const code = (error as { message?: unknown } | null)?.message;
  return typeof code === "string" && code.trim() === "helper_identity_unverified";
}

export type HelprTaskRpc = keyof typeof HELPR_TASK_RPC_ERROR_COPY;

/**
 * FTU-0999: lines written for this table (not DC's) that have Spanish, by "<rpc>.<code>", keyed in enDeclSell /
 * esDeclSell (es.ts carries them). DEC-207 (Q4-11 review): helpr_task_leave_review's DC lines are named here too, by
 * their de.<code> key (enDeclErrors / esDeclErrors): leaveHelprReview's error carries the words but no designedCode,
 * so declutterErrorMessage would otherwise show a Spanish buyer the English. A Spanish reader gets the Spanish; English readers, and a Spanish reader whose
 * Spanish has not loaded yet, get the table's English.
 */
const SPANISH_KEY: Partial<Record<string, MsgKey>> = {
  "helpr_task_accept.invalid_slot": "ddv.err.invalidSlot",
  "helpr_task_leave_review.already_reviewed": "ddw.hr.errAlready",
  "helpr_task_leave_review.not_handed_over": "ddw.hr.errNotYet",
  "helpr_task_leave_review.review_window_closed": "ddw.hr.errClosed",
  "helpr_task_leave_review.account_restricted": "de.account_restricted",
  "helpr_task_leave_review.comment_too_long": "de.comment_too_long",
  "helpr_task_leave_review.feature_disabled": "de.feature_disabled",
  "helpr_task_leave_review.invalid_stars": "de.invalid_stars",
  "helpr_task_leave_review.not_authenticated": "de.not_authenticated",
  "helpr_task_leave_review.review_contact_info": "de.review_contact_info",
  "helpr_task_leave_review.task_not_found": "de.task_not_found",
};

function inLang(rpc: HelprTaskRpc, code: string, english: string): string {
  const key = getLang() === "es" ? SPANISH_KEY[`${rpc}.${code}`] : undefined;
  if (!key) return english;
  const w = t(key);
  return w === key ? english : w;
}

/**
 * The helpr_* twin of lifecycleErrors' rpcErrorMessage, with the same name so
 * the coverage check's call-site rule (every .rpc("helpr_x") reads its copy
 * through rpcErrorMessage) holds unchanged: the first code of the RPC's table
 * that appears as a whole word in the error message, mapped to its words.
 */
export function rpcErrorMessage(rpc: HelprTaskRpc, error: unknown): string | null {
  const m = typeof error === "string" ? error : (error as { message?: unknown } | null)?.message;
  const raw = typeof m === "string" ? m : "";
  if (!raw) return null;
  const table = HELPR_TASK_RPC_ERROR_COPY[rpc] as Record<string, string>;
  for (const code of Object.keys(table)) {
    if (new RegExp(`(^|[^a-z0-9_])${code}($|[^a-z0-9_])`).test(raw)) return inLang(rpc, code, table[code]);
  }
  return null;
}
