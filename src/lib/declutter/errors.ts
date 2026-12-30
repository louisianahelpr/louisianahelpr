/**
 * Declutter: every refusal the server can give, in plain words
 * (docs/specs/declutter-auctions.md, "For slice 2 (screens)": the UI must map
 * each slice-1 code, plus the slice-2 ones, plus the contact-leak message).
 *
 * The server RAISEs the code as the error MESSAGE (e.g. 'photos_required');
 * the contact-leak trigger raises a sentence (check_violation, 23514) that is
 * already written for the member, so it is shown as it is.
 *
 * EXACT: src/test/declutterErrorCopy.test.ts reads every RAISE EXCEPTION code
 * in the declutter migrations and fails on one that has no line here, and on a
 * line here no migration raises.
 */
import { CONNECTION_TROUBLE_COPY, isNetworkFailure } from "@/lib/networkFailure";
import { isConfirmedOffline } from "@/lib/connectivity";
import type { MsgKey } from "@/lib/i18n/en";
import { getLang, t } from "@/lib/i18n/language";
import { safeInternalRedirect } from "@/lib/authRedirects";
import { wordInLang } from "@/lib/i18n/inLang";
import { toast } from "sonner";
import type { ErrorActionToast } from "@/lib/toastPolicy";

/**
 * F260q: the refusal in the member's language, by its CODE (de.<code>, esDeclErrors.ts rides es.ts only). English
 * readers, and a Spanish reader whose Spanish has not loaded yet, get the table's English (never a raw key).
 * Guard: src/test/declutterErrorsInSpanish.test.ts.
 */
/** FTUD-152: "Connection trouble" in the reader's language (fd.auth.connection), the English until Spanish loads. */
export function connectionTroubleInLang(): string {
  return wordInLang("fd.auth.connection", CONNECTION_TROUBLE_COPY);
}

function inLang(code: string, english: string): string {
  if (getLang() !== "es") return english;
  const key = `de.${code}`;
  const w = t(key as MsgKey);
  return w === key ? english : w;
}

export const DECLUTTER_ERROR_COPY: Record<string, string> = {
  // The Free section (20261027170717).
  free_item_claim_it: "This item is free. Tap Ask for it.",
  // A2-8 (20261028221904): taking an item out of the cart.
  checkout_open: "You opened checkout for this. Close the payment page, then try again in a few minutes.",
  not_in_cart: "This item isn't in your cart any more.",
  not_free: "This item isn't free any more. Check its price.",
  free_claim_limit: "You have 3 free items asked for or waiting. Pick those up or take back an ask first.",
  // The Free change (Q2487, 20261030064021): asks, the giver's pick, the 30-day pause.
  free_paused: "You missed a free pickup, so you can't ask for free items for 30 days.",
  pickup_time_unavailable: "That pickup time isn't open any more. Pick one of the giver's pickup times in the next week.",
  request_not_found: "That ask isn't open any more.",
  request_not_open: "That person took back their ask. Pick someone else.",
  request_time_passed: "Their pickup time has passed. Pick someone else.",
  // FTUD-48 (20261212030000): a pick needs at least 2 hours before the asked time.
  request_time_too_soon: "Their pickup is less than 2 hours away, too soon to plan. Pick someone else, or wait for them to pick a later time.",
  // DEC-383 (20261210180000): a free pickup is called off only before its time; after that, a miss is a no-show.
  free_pickup_time_came: "The pickup time has come, so it can't be cancelled now. Message them on the order.",
  requester_unavailable: "That person can't take items right now. Pick someone else.",
  free_order: "These items are free. Choose a pickup and tap Confirm pickup.",
  not_free_order: "Some of these items have a price. Check out to pay for them.",
  checkout_page_open: "A payment page for this seller is still open. Close it, then try again in a few minutes.",
  feature_disabled: "Declutter isn't open for your account yet.",
  not_authenticated: "Please sign in again to continue.",
  account_restricted: "Your account is restricted, so Declutter is not available right now.",
  declutter_strikes_blocked:
    "You have 3 Declutter strikes, so Declutter is paused for you. It opens again when one of them expires.",
  under_18: "You must be 18 or older to buy or sell on Declutter.",
  // Owner 2026-11-20: Declutter asks no ID check and no setup fee, so it has no words for identity_required_to_* or
  // setup_fee_required_to_* any more (20261120184430 removed every server refusal).
  payout_setup_incomplete: "Add your bank first, so we can pay you when your item sells.",
  photos_required: "Add at least 1 photo of the item (up to 12).",
  attestation_required: "Tick the box under the four statements before you list this item.",
  attestation_incomplete: "The box under the four statements isn't ticked yet. Tick it to list this item.",
  pickup_windows_required: "Add at least one pickup time so buyers know when they can come.",
  invalid_pickup_windows: "Each pickup time needs a day, and a start time before its end time.",
  invalid_input: "Something in that request wasn't right. Try again.",
  price_above_listed: "Someone already has an offer or a lower price on it, so it can't go above the price you listed it at. You can pause it instead.",
  invalid_price: "The price must be between $1 and $1,000.",
  invalid_floor_price: "Your lowest price must be at least $1 and no more than your asking price.",
  invalid_location: "We couldn't find that pickup address. Check it and try again.",
  item_not_found: "This item isn't available.",
  item_not_a_draft: "This item has already been listed.",
  item_not_editable: "This item can't be changed now.",
  photo_not_uploaded: "That photo didn't finish uploading. Try adding it again.",
  photo_not_found: "That photo was already removed.",
  // DEC-330 (20261213071322): a reorder named photos that changed meanwhile.
  photos_changed: "The photos changed. Refresh and try again.",
  too_many_photos: "A listing can have up to 12 photos.",
  // DC-8 (20261030061927): a listing on sale keeps at least one photo.
  too_few_photos: "A listing needs at least one photo. Add the new one before you remove the last.",
  own_item: "This is your own item.",
  question_rate_limited: "You've asked a lot of questions today. Try again tomorrow.",
  question_not_found: "That question isn't available anymore.",
  sale_mode_unavailable: "Bidding isn't available yet. Items sell by offers for now.",
  area_looks_like_address: "Use your neighborhood or town for the area, not a street address.",
  not_admin: "Only our team can do that.",
  invalid_decision: "Choose approve or reject.",
  review_note_required: "Say why the listing isn't approved, so the seller knows what to fix.",
  review_note_too_long: "Keep the reason under 500 characters.",
  item_not_pending: "This listing was already reviewed.",
  own_listing: "Another admin has to review your own listing.",
  seller_not_eligible: "This seller can't sell right now (account restricted, strikes, age or payouts). Reject it instead.",
  ai_check_stale: "The listing changed while it was being checked. Try again.",
  // Slice 3: offers, Buy, checkout, strikes (20261014210518).
  card_required: "Save a card first. It's only charged when you buy, or for automatic tips or repeating jobs if you turn those on.",
  item_not_available: "Someone else got this item first.",
  invalid_offer_amount: "Offer less than the price. To pay the price, tap Buy now.",
  offer_too_low: "Offers must be at least half the current price.",
  offer_already_open: "You already have an offer on this item. Change it on this page or under Buying.",
  offer_rate_limited: "You can make 3 offers a day on one item. Try again tomorrow.",
  // Declutter top 5 #1 (owner 11-19, 20261120010630): the seller's offer to the people who saved a listing.
  no_savers: "Nobody who saved this can get an offer right now. They may already have one open.",
  saver_offer_rate_limited: "You can send one offer a day for each item. Try again tomorrow.",
  below_your_lowest: "That is below your lowest price. Pick a smaller discount or change your lowest price.",
  // Declutter top 5 #4 (20261120014036): the shop-wide sale.
  shop_sale_dates: "A sale starts within 2 weeks and runs up to 2 weeks. Check the dates.",
  sale_already_set: "You already have a sale set. End it first.",
  sale_not_found: "There is no sale to end.",
  // Declutter top 5 #5 (20261120015456): away mode.
  invalid_away_date: "Pick a day from tomorrow to 90 days out.",
  // DEC-157 (owner pick Q5 A, 20261215205013): away mode waits for the sales already made.
  finish_sales_first: "Hand over the sales you already made before you turn on away mode.",
  // DEC-430 (owner pick Q25b, 20261215211502): only a free listing is told to a Wanted post this way.
  item_not_free: "Only a free listing can be told about this way. Send an offer with a priced one.",
  not_away: "Your listings aren't paused.",
  // DEC-348 (fix queue 1203 Q4-80): I'm back refuses, keeping away mode, while the seller can't sell.
  away_seller_out: "You can't sell on Declutter right now, so your listings stay paused.",
  // DEC-361 (fix queue 1203 Q4-80, 20261211004000): an older listing with no lowest price and no pickup address saved.
  listing_no_pickup_spot: "This listing has no pickup address saved. Take it down and post it again to change its price.",
  // Review 11-19 #3: no price cut on top of a running shop sale.
  sale_running: "End your sale to lower prices.",
  invalid_action: "That can't be done to this offer.",
  offer_not_found: "That offer isn't available.",
  // DEC-114: a second Accept after the item went on hold says why it closed and that it can open again.
  offer_not_open: "This offer closed. If someone else is paying for the item now, it opens again if they don't pay.",
  not_your_turn: "Waiting for the other side to answer.",
  offer_expired: "This offer ran out of time.",
  other_side_unavailable: "The other side can't trade on Declutter right now, so this can't go ahead.",
  counter_same_amount: "That's the same amount. To agree to it, tap Accept.",
  // Smart offers (20261029162620): the seller turned offers off; Buy still works.
  offers_off: "This seller isn't taking offers. You can still buy it.",
  invalid_offer_rules: "Choose whether you take offers, and whether to answer them automatically.",
  // DEC-078 (20261203173255): auto answers need a lowest price below the price.
  floor_required: "Set a lowest price below your price first. Then we can answer offers for you.",
  price_changed: "The price changed. Check the new price and try again.",
  handover_unavailable: "Choose porch pickup, pickup at the seller's home, or Helpr delivery.",
  seller_tax_not_ready: "Checkout for this seller isn't available yet.",
  cart_empty: "Nothing from this seller is waiting for checkout.",
  // DEC-122 (20261203181503): a page can't be replaced in a hold's last minutes (declutter_new_page_in_time).
  new_page_too_late: "There isn't time left to open a new payment page. If checkout is open on another device, pay there.",
  // Shipping S3 (declutter_start_checkout, restated in 20261203181503): the buyer's shipping price.
  shipping_quote_needed: "Get a shipping price for your address first.",
  shipping_quote_stale: "That shipping price ran out. Get a new one for your address.",
  // OWN-10 live: declutter-checkout refuses a quote priced in the other payment mode.
  shipping_quote_mode_changed: "That shipping price needs a refresh. Get a new one for your address. Nothing was charged.",
  // Row 101 porch default (20261017055504).
  porch_unavailable: "The seller asked to meet at their home for this item, so porch pickup isn't available. Choose pickup at the seller's home.",
  // 20261028235247 (owner 2026-10-28): the ways the seller ticks for each item.
  handover_not_offered: "The seller doesn't offer that way for one of these items. Choose another way to get it.",
  // 20261028235249 (owner 2026-10-28, Q2462): the handover chat when no way the seller offers works.
  no_agreed_sale: "This chat is only for a buyer and seller with an item waiting in the buyer's cart.",
  talk_blocked: "You can't message this person.",
  handover_way_open: "Porch pickup works for these items. Choose it at checkout.",
  talk_recently_closed: "You already talked about this sale this week. Check out with a way the seller offers.",
  talk_not_found: "We couldn't find this chat. It may have ended.",
  talk_closed: "This chat has ended.",
  invalid_message: "Write a message of up to 1,000 characters.",
  message_rate_limited: "Slow down a little, then send again.",
  invalid_handovers: "Tick at least one way buyers can get it. A free item is picked up from your porch.",
  invalid_porch_choice: "Choose whether buyers can pick this item up from your porch.",
  // declutter_set_porch_days (20261029161347).
  invalid_porch_days: "Pick porch days from Sunday to Saturday.",
  // Porch places (D-NEW14, 20261030164712).
  invalid_porch_place: "Give the pickup address a name and fill in the full address.",
  porch_places_full: "You can save up to 5 pickup addresses.",
  // Place hours (LEAD-PLACE-TIMES, 20261031145652).
  invalid_place_hours: "Each pickup time must end at least 30 minutes after it starts.",
  porch_place_not_found: "We couldn't find that pickup address. It may have been removed.",
  porch_place_unavailable: "That pickup place isn't available. Pick another.",
  porch_place_needed: "Pick which of the seller's pickup places you'll use.",
  // declutter_set_drop_pct (owner 2026-10-28).
  invalid_drop_pct: "Pick a price drop of 5, 10, 15 or 20 percent, or turn price drops off.",
  order_not_payable: "This checkout is no longer open. Start checkout again.",
  no_sale_to_cancel: "There's no sale to cancel on this item.",
  sale_already_paid: "The buyer already paid. Contact support to cancel.",
  // Slice 4 (20261015042253): pickup, handover, porch, no-shows, problems, reviews, money queues.
  order_not_paid: "This sale isn't paid, so this can't be done.",
  problem_open: "A problem was reported on this sale. Our team will decide it before anyone is paid.",
  already_paid_out: "The seller was already paid for this sale.",
  invalid_slot: "Pick a time inside the seller's pickup times, before your 7-day pickup deadline.",
  reschedule_used: "You already moved this pickup once.",
  // Porch pickup day (20261028225038).
  invalid_day: "Pick one of the seller's pickup days, before your 7-day pickup deadline.",
  not_booked_yet: "The pickup time isn't booked yet. The buyer books it first.",
  not_a_porch_pickup: "This sale isn't a porch pickup.",
  photo_first: "Take the porch photo first, then add where it is.",
  note_too_long: "Keep the note to 200 letters.",
  invalid_tags: "One of those tags can't be used here. Pick again.",
  invalid_sale_name: "Name the sale in 3 to 60 letters.",
  invalid_reply_amount: "Your price has to be at most their Wanted price and at most your listing's price.",
  already_replied: "You already answered this Wanted post.",
  reply_rate_limited: "You can answer 10 Wanted posts a day. Try again tomorrow.",
  listing_has_open_offer: "That listing has an open offer. Answer with another listing, or after the offer closes.",
  wanted_busy: "This post has enough answers for today. Try again tomorrow.",
  sale_name_contact_info: "Keep phone numbers, emails and links out of the sale name.",
  invalid_sale_dates: "The sale has to start on or before your move-out date.",
  no_moving_sale: "Add your moving-sale items first.",
  before_pickup_time: "You can mark it picked up from the booked pickup time.",
  not_delivered_yet: "You can confirm you got it from the delivery day, or once the seller marks it delivered.",
  got_it_too_early: "You can tap \"I got it\" from an hour before the booked time.",
  // BUY-17 (owner 11-03, 20261103202118): a porch sale finishes only after the seller's porch photo.
  porch_photo_not_in: "You can say you have it once your pickup time starts, or once the seller posts the porch photo. If something is wrong, report a problem.",
  // DBU-09 (20261230002531): the buyer's own "It wasn't put out" is running, so "I have it" waits.
  not_put_out_reported: "You said it wasn't put out, so this sale waits for the seller's answer. If you have it now, message Support.",
  // B134, shipping (20261102023246 / 20261102025148): the label is not bought or the payment not taken yet.
  label_not_ready: "The label isn't ready yet. Try again in a few minutes.",
  not_a_door_pickup: "Only a pickup at the door is marked \"Picked up\" by the seller. For porch pickups the buyer confirms.",
  invalid_porch_time: "Pick a time after the booked pickup, on the same day.",
  invalid_method: "Something went wrong with the handover. Please try again.",
  // The handover table refuses a NEW code confirmation (20261018183715 trigger); the RPCs refuse it first.
  code_handover_removed: "Handovers no longer use a code. Update the app, then tap \"I got it\" when you have the item.",
  wrong_side: "Only the buyer taps \"I got it\", and only the seller taps \"Picked up\".",
  location_required: "Turn on location so we can confirm you're at the pickup address.",
  not_at_pickup: "Take the photo at the pickup address.",
  // Anti-lying #1 (20261028235709): the seller's "Picked up" photo at a safe meeting spot is taken at the spot.
  not_at_meetup: "Take the photo at the meeting spot.",
  // Anti-lying #2 (20261029002010): handover photos come from the camera at that moment.
  photo_too_old: "That photo was taken more than 10 minutes ago. Take a new one now with your camera.",
  // Audit 1a #4 (20261029201542): the seller puts it out on the buyer's booked day, never before.
  porch_day_not_yet: "Put it out on the day the buyer picked. You can post the porch photo from that day.",
  // DEC-171 (fix queue 1203 Q4-78, 20261211004102): and never after it.
  porch_day_over: "Your pickup day has passed. Pick another day with the buyer.",
  // DEC-171 (Q4-78 review, 20261211060000): the photo is already in, so there is no other day to pick: a retake is closed.
  porch_photo_closed: "Your pickup day has passed, so the porch photo can't be changed now.",
  // FTU-0850 (owner 2026-12-11, 20261211171158): a spot the map couldn't find is confirmed before the pickup is ready.
  pickup_spot_needed: "Confirm your pickup spot first. When you're at the address, open the sale and tap \"I'm at this address\".",
  spot_far_from_address: "You look far from this address. Try again when you're there.",
  already_picked_up: "The buyer already picked up this item.",
  seller_set_out: "The seller set the item out. If it isn't there, report a problem.",
  // Fix queue 12-03 Q1-06 (DEC-156, 20261203175522): the porch seller reports a missed pickup only after the porch photo.
  porch_photo_first: "Post the porch photo when you put it out. Without it the buyer couldn't pick it up.",
  seller_confirmed: "The seller says it was handed over. If you don't have it, report a problem.",
  already_confirmed: "You said it was handed over. If that's wrong, report a problem.",
  no_show_reported: "The buyer says you didn't show. Answer that report on this order.",
  no_show_not_reported: "The buyer hasn't reported anything on this order.",
  no_show_waiting: "A no-show report on this order is waiting for an answer, so the time can't move.",
  no_show_answer_late: "The 24 hours to answer are over.",
  // BUY-2 (20261031133938): the buyer's cancel after no Helpr took the delivery.
  pickup_booked: "You booked a pickup time, so this sale goes ahead. If something is wrong, report a problem.",
  not_a_no_helpr_order: "This sale can't be cancelled here.",
  // soldstates-5 (20261031134217): the seller's "The Helpr didn't come" and the Helpr's answer.
  not_a_helpr_delivery: "This sale isn't a Helpr delivery.",
  no_helpr_booked: "No Helpr is booked for this pickup now.",
  already_handed_over: "You said you handed it over to this Helpr. If something is wrong, report a problem.",
  already_answered: "You already answered. Louisiana Helpr looks at both sides and tells you what it decides.",
  no_return_needed: "The buyer says they never got it, so there is nothing to bring back.",
  drop_off_not_offered: "Your address stays private on this sale, so you pick it up from the buyer.",
  too_early: "You can report a no-show 15 minutes after the booked time, or for a porch pickup, once the pickup time you booked is over.",
  // 141d (20261026155251): a handed-over sale is final once its 24-hour window is over.
  sale_final: "The time to report a problem is over, so this sale is final.",
  invalid_reason: "Pick what went wrong.",
  note_required: "Tell us what happened (up to 1,000 characters).",
  not_authorized: "Only Louisiana Helpr staff can do this.",
  problem_not_found: "That problem report wasn't found.",
  problem_already_decided: "This problem was already decided.",
  // D2-3 (20261029225634): a second report is refused with where to add it; the other side adds theirs.
  problem_already_open: "A problem is already open on this sale. Add your side to it, with photos, and Louisiana Helpr reads both.",
  problem_already_reported: "You already reported a problem on this sale. Louisiana Helpr is looking at it and will tell you both what it decides.",
  problem_side_is_yours: "You reported this problem. Louisiana Helpr is looking at it.",
  // B100 (20261030134109): "Take back my report" until Louisiana Helpr decides.
  problem_has_return: "A return was agreed on this sale, so Louisiana Helpr decides it.",
  problem_has_refund_request: "The buyer's refund request went to Louisiana Helpr with your report, so it stays with them.",
  problem_taken_back: "You took back your report on this sale, so it can't be reported again.",
  too_many_problem_photos: "Add up to 3 photos.",
  // D2-14 (20261029231235): Louisiana Helpr's part refund is for an item the buyer keeps.
  part_refund_after_handover_only: "A part refund is for an item the buyer keeps. Before the handover, refund in full or pay the seller.",
  // LEAD-ADMIN-HELPR-FAULT (20261101000817): the Helpr's fault is one outcome only.
  helpr_fault_not_possible: "The Helpr's fault is a full refund, before the handover, on a delivery a Helpr took and never picked up.",
  not_handed_over: "Reviews open after the handover.",
  invalid_stars: "Pick 1 to 5 stars.",
  comment_too_long: "Keep your review under 1,000 characters.",
  already_reviewed: "You already reviewed this sale.",
  review_contact_info: "Reviews can't include phone numbers, emails or links.",
  // Q4-34 (20261208040000): DEC-497 the review window closes when reviews go public; DEC-498 a full refund undid the sale.
  review_window_closed: "Reviews close 14 days after the handover.",
  other_side_gone: "This member left Louisiana Helpr, so there is no one to review.",
  sale_refunded: "This sale was refunded in full, so it can't be reviewed.",
  refund_amount_unknown: "We couldn't work out this refund. Louisiana Helpr will sort it out.",
  refund_not_found: "That refund wasn't found.",
  // Board 141, Declutter side (20261026155251): a refund request after the handover.
  refund_before_handover: "You can ask for a refund once you have the item. Before that, report a problem.",
  refund_already_asked: "You already asked for a refund on this sale.",
  refund_window_over: "The 24 hours to ask for a refund are over, so this sale is final.",
  refund_already_answered: "This refund request was already answered.",
  // Declutter returns (20261030071818_declutter_returns.sql): the two free ways back.
  invalid_return_way: "Choose how the item comes back: the buyer brings it, or you pick it up.",
  invalid_return_day: "Pick a day in the next 7 days.",
  invalid_return_time: "Pick a time from now on, within the next 7 days.",
  not_a_drop_off: "This item isn't coming back by drop-off.",
  before_return_day: "You can drop it off from the day the seller picked.",
  not_a_collect: "The seller isn't picking this one up.",
  address_required: "Type the address (up to 300 characters).",
  address_not_found: "We couldn't find that address. Check the street number, street and town.",
  // FTUD-4 / FTUD-12 (20261212040000): Louisiana only, and ship only from outside it.
  pickup_address_not_in_louisiana: "Declutter pickup is in Louisiana only. Use an address in Louisiana.",
  ship_only_outside_louisiana: "Outside Louisiana, buyers can only get it by mail. Pick the box it ships in first.",
  ship_only_needs_box: "This listing is outside Louisiana, so it can only be shipped. Keep a box picked, or take it down.",
  delivery_outside_louisiana: "Delivery is in Louisiana only. Choose shipping or pickup instead.",
  refund_answer_late: "The 24 hours to answer are over, so Louisiana Helpr decides this one.",
  invalid_answer: "Pick an answer.",
  invalid_amount: "Offer an amount above $0 and below the item price. To give it all back, choose Refund in full.",
  part_refund_unavailable: "A part refund isn't possible on this sale. Refund it in full, or say no and Louisiana Helpr decides.",
  payout_already_sent: "The seller was already paid for this sale. Louisiana Helpr will sort it out.",
  // Service-only (declutter_refund_after_handover / declutter_rebook_payout); worded for the ops log.
  payout_missing: "This sale has no payout row to change.",
  already_refunded: "This sale was already refunded.",
  // Q2106 (20261105042758): declutter_record_refund refuses a refund it cannot tie to a payment; the RAISE rolls back.
  refund_payment_unknown: "This refund couldn't be matched to its payment, so nothing was charged or returned. Please contact us from Help so we can sort it out.",
  order_not_handed_over: "This sale isn't handed over yet.",
  // Service-only (the webhook records a refund's Stripe mode); worded for the ops log.
  invalid_mode: "That refund's payment mode is missing.",
  refund_mode_conflict: "That refund was already recorded in the other payment mode.",
  invalid_transfer: "The payout couldn't be recorded. Please try again.",
  invalid_payout: "The payout couldn't be worked out. Please try again.",
  payout_not_found: "That payout wasn't found.",
  // Wanted posts + fair-price hint (20261016053541).
  invalid_wanted_text: "Say what you want in 3 to 60 letters, like \"crib\" or \"oak dresser\". No links or phone numbers.",
  invalid_category: "Pick a category.",
  invalid_max_price: "Set your highest price in whole dollars, $1 to $1,000.",
  invalid_radius: "Pick how far you'd go: 5, 10, 25 or 50 miles.",
  wanted_rate_limited: "You can post up to 5 Wanted posts a day. Try again tomorrow.",
  wanted_open_limit: "You have 10 Wanted posts open. Close one to post another.",
  wanted_not_found: "That Wanted post isn't available.",
  // Audit 10-30 #8: a block from a Wanted post never cancels a job (declutter_block_wanted_poster).
  wanted_block_shared_job: "You have a job with this person, so nothing changed. To block them, open that job. You'll see any fee first.",
  own_post: "This is your own post, so you can't act on it here.",
  report_not_allowed: "You can't report this post.",
  report_not_for_post: "That report isn't about this post.",
  report_target_not_found: "We couldn't find that post. It may have been removed.",
  // Wanted photos (20261030064727).
  wanted_not_open: "That Wanted post has ended. Tap Post again on it, then add photos.",
  wanted_too_many_photos: "A Wanted post can have up to 3 photos.",
  // "I have this" (audit W6, 20261030064727): the listing itself must be inside the post's distance.
  listing_too_far: "That listing is farther away than this buyer will travel. Answer with a listing closer to them.",
  wanted_area_unknown: "We couldn't work out your area. Use your location, or add your ZIP code in your profile.",
  // Moving-out mode (20261016053625).
  invalid_move_out_date: "Pick a move-out date from today to 6 months from now.",
  invalid_items: "Something in that list didn't save. Check each item's name and price, then try again.",
  too_many_items: "Save 1 to 15 items at a time.",
  move_draft_limit: "You have 60 unfinished moving-sale items. List or delete some before you add more.",
  // Slice 5, Helpr delivery (20261017055505): delivery checkout, the Helpr's job, money queues.
  delivery_address_needed: "Enter the address to deliver to.",
  delivery_one_address: "These items are at different addresses, so they can't be delivered together. Choose pickup.",
  delivery_unavailable: "Helpr delivery isn't available for this order. Choose pickup.",
  delivery_order: "A Helpr is delivering this order and picks the pickup time.",
  delivery_not_done: "The Helpr hasn't picked the item up yet.",
  // BUY-39 (20261031082308): the buyer's I got it while the Helpr is still bringing it.
  delivery_on_the_way: "The Helpr is still bringing it. Tap I got it once it's dropped off.",
  invalid_address: "Enter the full drop-off address: street number, street, and town.",
  order_handover_frozen: "How you get this order can't be changed after checkout.",
  order_amounts_frozen: "The amounts of this order can't be changed after checkout.",
  no_delivery_fee: "This order has no delivery to refund.",
  not_a_delivery_in_transit: "Only a delivery the Helpr picked up can be decided as damaged in delivery.",
  delivery_decision_needed: "The Helpr has this item. Decide it as damaged in delivery, or pay the seller.",
  // AL-5 (20261029000048): "The report was false" goes against whoever reported it.
  false_report_mismatch: "A false report goes against the person who reported it: their side is at fault, and the decision goes the other way. A Helpr's report can't be marked false here.",
  task_not_found: "This delivery isn't available.",
  // Tips on deliveries (20261028014848, Q2453).
  invalid_tip: "Tips are $3 to $1,000.",
  tip_not_yet: "You can add a tip once the delivery is done.",
  tip_unavailable: "This delivery can't take a tip.",
  // BUY-43 (20261101051951): helpr_task_tip_start refuses it too now (declutter-checkout's own ID check answers the same code).
  tip_waits_on_identity: "This Helpr can receive tips once verified. Nothing was charged.",
  task_taken: "Another Helpr took this delivery, or it closed.",
  too_many_releases: "You backed out of or missed 3 deliveries this week. You can take new ones again in a few days.",
  too_many_taken: "Pick up one of your deliveries before you take another.",
  task_not_active: "This delivery isn't in progress.",
  own_task: "You can't deliver your own sale.",
  vehicle_too_small: "This item needs a truck (and a second person for extra large). Add your truck under Your vehicle.",
  invalid_vehicle: "A second person is only asked for with a truck.",
  vehicle_photo_required: "Add a photo of your truck.",
  not_picked_up_yet: "Take the \"Picked up\" photo first.",
  not_at_dropoff: "Take the photo at the drop-off address.",
  // Raise the delivery pay (20261021185418, Q1929).
  invalid_raise: "Raise the pay by whole dollars, at least $5.",
  delivery_not_waiting: "A Helpr already took this delivery, or it closed.",
  raise_too_late: "Less than an hour is left to find a Helpr, so the pay can't be raised now.",
  raise_limit: "The pay can be raised by up to $150 in all on one delivery.",
  raise_not_waiting: "That raise was replaced by a newer one. Try again.",
  raise_not_found: "That raise couldn't be found.",
  invalid_session: "That payment page couldn't be recorded.",
  raise_transfer_mismatch: "That raise was already paid to a Helpr with another transfer.",
  // Add a Helpr (20261017073146): the link is for the job just posted, before its checkout.
  job_already_funded: "This job is already paid for, so it can't be added to your Declutter purchase. It's in Posts.",
  // A10 (20261017073146): the seller-fault cancel's hand tool and the seller's fee debt (staff and server only).
  not_seller_fault: "This refund was not the seller's fault, so the setup job keeps the normal cancel rules.",
  order_gone: "This order no longer exists, so its setup jobs have to be settled by hand.",
  invalid_fee: "That amount isn't valid.",
  setup_job_not_cancelled: "The setup job could not be cancelled. Try again.",
  // Service-only (a source or the money cron); worded for the ops log.
  invalid_result: "That payout or refund result couldn't be recorded.",
  invalid_status: "That delivery can't be closed that way.",
  unknown_task_source: "That delivery's source isn't known.",
  // Haul-away (20261017070827): its words are in ./haulAwayErrors (loaded only with the haul-away code, Q178).
  // DEC-093 (20261209210000): accept or counter while an edited listing is re-checked.
  item_in_review: "This listing is being checked. Try again in a few minutes.",
};

/**
 * Codes the APP or the declutter-ai-draft edge function raises (no migration
 * does). Kept apart so the two-way check against the migrations stays exact.
 */
export const DECLUTTER_CLIENT_ERROR_COPY: Record<string, string> = {
  // Trades audit 11-08 #8: Pay on a seller's card checkout while a trade line from them still waits for its pickup
  // choice. Raised by the trigger declutter_cart_items_swap_free_only (20261108195151, a trades migration, so outside
  // declutterErrorCopy.test.ts's DECLUTTER_FILES), it reaches the app only as declutter-checkout's refusal code.
  trade_checkout_first: "Choose your trade pickup first, then check out the rest.",
  // The address lookup (src/lib/addressLookup.ts): the lookup itself failed, so this is never about what was typed.
  address_lookup_unavailable: "We can't look up addresses just now. Your address may be fine, so try again in a minute.",
  // Found the area but not the house: AddressNeedsExactSpot under the address says what to do.
  address_not_exact: "We found your area, but not your house on the map. See the note under the address.",
  location_far_from_address: "You seem to be far from that address. Check the address, or try again when you're there.",
  // The buyer's read of a seller's pickup places missed its deadline (useSellerPorchPlaces).
  porch_places_slow: "The pickup places are taking too long to load. Check your connection and try again.",
  // DEC-123 (declutter-checkout): Pay by card only in a hold's last minutes while a gift card is set aside on the open page.
  gift_set_aside_on_page: "Your gift card is set aside on the payment page you already opened, and there isn't time to open a new one. Choose your gift card and tap Pay to finish.",
  // declutter-checkout (seller delivery, 20261027153244; Helpr delivery, Q1930): the price the screen showed changed.
  delivery_rate_changed: "The delivery price just changed. Check the new price, then tap Pay again.",
  ai_unavailable: "The photo tool isn't available right now. You can fill in the details yourself.",
  ai_photos_required: "Add at least one photo first, so the photo tool can see the item.",
  // The app's own timeout on the photo tool (AI_TIMEOUT_MS, api.ts).
  ai_timed_out: "The photo tool took too long. Try again, or fill in the details yourself.",
  // declutter-card / declutter-checkout (slice 3b) when no code came back.
  payment_unavailable: "The payment page isn't available right now. Please try again. Nothing was charged.",
  // The delivery price and address checks (delivery.ts, sellerDelivery.ts): no payment page is involved.
  delivery_check_unavailable: "We couldn't check delivery for that address. Please try again. Nothing was charged.",
  // declutter-ai-draft room mode (moving-out mode).
  room_photos_invalid: "Add 1 to 4 room photos. Use photos you took, not screenshots.",
  // setDropPct before 20261028160637 reaches prod (PGRST202): only the old 5% step exists.
  drop_pct_unavailable: "Choosing how much the price drops isn't ready yet. Pick 5% for now, or turn price drops off.",
  // declutter-ai-draft draft mode for a NEW listing (photos in the request, owner 2026-10-28).
  item_photos_invalid: "We couldn't read those photos. Use photos you took, not screenshots, or fill in the details yourself.",
  ai_rate_limited: "The photo tool needs a break. Try again a little later, or fill these in yourself.",
  // DEC-128: declutter-checkout's Stripe mode refusals (code stripe_mode_refused, keyed by reason), its 429, and
  // shipping_test_only, in Declutter words (they fell to "check your connection" before).
  stripe_mode_mixed_parties: "This item belongs to a real member and you're on a test account, so it can't be bought. Nothing was charged.",
  stripe_mode_fixture_email: "To pay, use a regular email address on your account. Test inboxes like Mailinator can't be used for payments. Nothing was charged.",
  stripe_mode_counterparty_refused: "This payment can't go through right now because of the other account on it. Nothing was charged.",
  stripe_mode_test_account_live_only: "This isn't available on a test account. Nothing was charged.",
  stripe_mode_unenrolled_seed: "Payments aren't available for this account right now. Nothing was charged.",
  stripe_mode_lookup_failed: "Payments aren't available right now. Try again in a few minutes. Nothing was charged.",
  stripe_mode_test_key_missing: "Test payments aren't set up right now. Nothing was charged.",
  stripe_mode_test_key_not_test: "Test payments aren't working right now. Try again later. Nothing was charged.",
  declutter_rate_limited: "Too many tries in a row. Wait a minute, then try again. Nothing was charged.",
  shipping_test_only: "Shipping isn't open yet. Pick another way to get it. Nothing was charged.",
  // DEC-128: declutter-card's try-again sentence (saving a card, not paying).
  card_page_unavailable: "The card page isn't available right now. Try again in a minute. Nothing was charged.",
  // declutter-checkout's delivery_quote (slice 5): the geocoder found no such address.
  geocode_unavailable: "We couldn't look up addresses just now. Try again in a minute.",
  photo_unavailable: "That photo couldn't load. Try again.",
  // declutter-checkout's raise_pay before its migration is deployed (PGRST202).
  raise_unavailable: "Raising the pay isn't available yet. Nothing was charged.",
  // declutter-checkout's delivery_tip (Q2453): the job tip's own refusals, word for word (create-payment action "tip").
  payment_review: "This payment can't go through right now. Please contact support.",
  tip_helpr_no_payout: "This Helpr hasn't added their bank yet and cannot receive tips at this time.",
  tip_helpr_held: "This Helpr can't receive tips right now. Please try again later.",
  tip_check_failed: "Couldn’t verify the Helpr’s payout account. Try again.",
  tip_not_sent: "Your tip couldn't be sent, so nothing was charged. Please try again later.",
  tip_already_paid: "This tip already went through. Thank you!",
  tip_page_closed: "That tip page closed. Close this and open it again to tip.",
  // VD-10: declutter-checkout's bump refusals and declutter_bump_start's.
  bump_website_only: "Bumps are available on the website for now.",
  bump_unavailable: "Bumps aren't ready yet. Try again later. Nothing was charged.",
  bump_already_paid: "That bump already went through.",
  bump_page_closed: "That payment page closed. Tap the bump again to open a new one.",
  bump_not_live: "Only a listing that is up for sale can be bumped.",
  invalid_bump_days: "Pick 1 day or 7 days.",
};

/**
 * A listing photo refused before upload (src/lib/declutter/photos.ts). Its
 * message is plain words this app wrote for the member, so
 * declutterErrorMessage shows it as it is.
 */
export class ListingPhotoError extends Error {}

// FTUD-285: a server-side failure is ours, not the member's signal (a real connection drop has its own words below).
const GENERIC = "That didn’t work on our end. Try again in a minute.";

/**
 * FTUD-288: a table check that failed, by the constraint's name (Postgres names an inline column check
 * <table>_<column>_check), so the member hears which detail to fix instead of a line about the title every time.
 */
const CHECK_COPY: ReadonlyArray<readonly [RegExp, string, string]> = [
  [/_title_check$/, "check_title", "Check the title. It needs 3 to 80 characters."],
  [/_floor_cap$/, "check_floor", "Check the lowest price. It needs to be $1 to $1,000."],
  [/_price_cap$|_price_cents_check$/, "check_price", "Check the price. It needs to be $1 to $1,000."],
  [/_description_check$/, "check_description", "Check the description. It can be up to 2,000 characters."],
  [/_category_check$/, "check_category", "Pick a category for the item."],
  [/_condition_stars_check$/, "check_condition", "Pick the item's condition."],
];

/** The constraint name in a check_violation ('... violates check constraint "<name>"'), or null. */
function checkName(message: string): string | null {
  return /violates check constraint "([^"]+)"/.exec(message)?.[1] ?? null;
}

/** FTUD-288: the words for a check_violation: the named check's own line, else a plain "look over each field". */
function checkViolationWords(message: string): string {
  const name = checkName(message);
  for (const [re, code, english] of CHECK_COPY) if (name && re.test(name)) return inLang(code, english);
  return inLang("check", "One of the details isn’t allowed. Look over each field and try again.");
}

/**
 * FTUD-287: "Please sign in again" carries a Sign in button that comes back to this same page after sign-in (a
 * half-made listing and the bag are saved on the account, so they are there again). Only a same-site path.
 */
export function signInAgainUrl(path: string | null | undefined): string {
  const safe = safeInternalRedirect(path ?? null);
  return safe ? `/login?redirect=${encodeURIComponent(safe)}` : "/login";
}

/** The toast action for the sign-in-again refusal, in either language; null for every other message. */
function signInAgainAction(message: unknown) {
  if (typeof message !== "string") return null;
  const english = DECLUTTER_ERROR_COPY.not_authenticated;
  const words = new Set([english, inLang("not_authenticated", english)]);
  if (!words.has(message)) return null;
  return {
    // A button label, not a refusal: read by its key directly (the toast inventory sweeps inLang lines as sentences).
    label: wordInLang("de.sign_in_button", "Sign in"),
    onClick: () => {
      if (typeof window === "undefined") return;
      window.location.assign(signInAgainUrl(window.location.pathname + window.location.search));
    },
  };
}
type ErrorToastAction = { label: string; onClick: () => void };
/** FTUD-287: resolvers that give a failure toast its own button by its words ("sign in again" -> Sign in). */
const errorActions: Array<(message: unknown) => ErrorToastAction | null> = [];

export function registerErrorToastAction(resolve: (message: unknown) => ErrorToastAction | null): void {
  if (!errorActions.includes(resolve)) errorActions.push(resolve);
  // A test that mocks sonner without toast has nothing to hook.
  if (toast) (toast as ErrorActionToast).addAction = withErrorAction;
}

/** A failure toast's options with a registered button added; a toast that brings its own action is left as it is. */
export function withErrorAction(message: unknown, given?: unknown): unknown {
  if (typeof given === "object" && given !== null && (given as { action?: unknown }).action) return given;
  for (const resolve of errorActions) {
    const action = resolve(message);
    if (action) return { ...(typeof given === "object" && given !== null ? given : {}), action };
  }
  return given;
}
registerErrorToastAction(signInAgainAction);

/** Audit 1d D4-14: the device is offline (the browser says so). Any typed text stays where it was. */
export const DECLUTTER_OFFLINE_COPY = "You’re offline. Try again when you’re back online.";

/** True once offline is CONFIRMED (src/lib/connectivity.ts): navigator.onLine=false alone is only a hint (owner, 10-31). */
function deviceOffline(): boolean {
  return isConfirmedOffline();
}

/** DEC-090 (Q4-30 review): English words a Declutter add-on's table uses -> their Spanish key (dbe.*, dte.*). */
const DESIGNED_KEYS = new Map<string, string>();

/** An add-on's error table (bundleErrors.ts, tradeErrors.ts) names the key for each of its English refusals. */
export function addDesignedKeys(pairs: ReadonlyArray<readonly [english: string, key: string]>): void {
  for (const [english, key] of pairs) DESIGNED_KEYS.set(english, key);
}

/**
 * DEC-090: the words rpcData put on an error (userMessage) in the reader's language. rpcData keeps the refusal's code
 * as designedCode; a Spanish reader gets de.<code> when it exists, everyone else the call site's English words.
 */
export function designedWords(e: { userMessage?: unknown; designedCode?: unknown } | null | undefined): string | null {
  if (typeof e?.userMessage !== "string" || !e.userMessage) return null;
  // DEC-090 (Q4-30 review): words a call site's own table picked (bundles, trades) have their own Spanish key, found by
  // the exact English, so a refusal reworded for one RPC (the seller's "The buyer has no card saved") keeps its meaning.
  const own = getLang() === "es" ? DESIGNED_KEYS.get(e.userMessage) : undefined;
  if (own) {
    const w = t(own as MsgKey);
    if (w !== own) return w;
  }
  return typeof e.designedCode === "string" && e.designedCode ? inLang(e.designedCode, e.userMessage) : e.userMessage;
}

/**
 * FTUD-152: the server's own refusal sentences (the contact-leak trigger, the community-rules filter) in Spanish for
 * a Spanish reader. The server writes "<reason> in the <where>. Keep contact details …"; each known part is re-written
 * and anything unknown stays as the server wrote it.
 */
const LEAK_REASON_ES: Record<string, string> = {
  "Email address detected": "Hay un correo electrónico",
  "Phone number detected": "Hay un número de teléfono",
  "Off-platform payment intent detected": "Hay una forma de pagar fuera de la app",
  "Off-platform payment service mentioned": "Se nombra un servicio de pago fuera de la app",
};
const LEAK_WHERE_ES: Record<string, string> = {
  about: "la sección Acerca de", answer: "la respuesta", area: "la zona", availability: "la disponibilidad",
  description: "la descripción", name: "el nombre", note: "la nota", question: "la pregunta", title: "el título",
};
export function serverRefusalInLang(message: string): string {
  if (getLang() !== "es") return message;
  if (message === "That message breaks our community rules. Please reword it.") return "Ese mensaje no cumple las reglas de la comunidad. Escríbalo de otra forma.";
  const m = /^(.+?) in (the message|what you want|the (\w+))\. Keep contact details and payment (out of the chat; agree the handover here|out of the chat|off the listing; questions, payment and pickup happen in the app|out; offers, payment and pickup happen in the app)\.$/.exec(message);
  if (!m) return message;
  const reason = LEAK_REASON_ES[m[1]];
  const where = m[2] === "the message" ? "el mensaje" : m[2] === "what you want" ? "lo que busca" : LEAK_WHERE_ES[m[3] ?? ""];
  if (!reason || !where) return message;
  const tail: Record<string, string> = {
    "out of the chat; agree the handover here": "No ponga datos de contacto ni de pago en el chat; acuerden la entrega aquí",
    "out of the chat": "No ponga datos de contacto ni de pago en el chat",
    "off the listing; questions, payment and pickup happen in the app": "No ponga datos de contacto ni de pago en el anuncio; las preguntas, el pago y la recogida se hacen en la app",
    "out; offers, payment and pickup happen in the app": "No ponga datos de contacto ni de pago; las ofertas, el pago y la recogida se hacen en la app",
  };
  return `${reason} en ${where}. ${tail[m[4]]}.`;
}

/** The plain-words message for any error a Declutter call threw or returned. */
export function declutterErrorMessage(err: unknown): string {
  if (!err) return inLang("generic", GENERIC);
  if (err instanceof ListingPhotoError && err.message) return err.message;
  const e = err as { message?: unknown; code?: unknown; userMessage?: unknown; designedCode?: unknown };
  // Set by src/lib/declutter/api.ts from RPC_ERROR_COPY at the call site (DEC-090: in Spanish by its code).
  const designed = designedWords(e);
  if (designed) return designed;
  const message = typeof e.message === "string" ? e.message.trim() : typeof err === "string" ? err.trim() : "";
  if (message && Object.prototype.hasOwnProperty.call(DECLUTTER_ERROR_COPY, message)) {
    return inLang(message, DECLUTTER_ERROR_COPY[message]);
  }
  if (message && Object.prototype.hasOwnProperty.call(DECLUTTER_CLIENT_ERROR_COPY, message)) {
    return inLang(message, DECLUTTER_CLIENT_ERROR_COPY[message]);
  }
  // D4-14: a call that never reached the server (offline, signal lost) says so, never "Something went wrong".
  if (deviceOffline()) return inLang("offline", DECLUTTER_OFFLINE_COPY);
  if (isNetworkFailure(err)) return connectionTroubleInLang();
  // The contact-leak filter (check_violation) speaks to the member already.
  // Other check_violations are table constraints written for developers.
  // NOID-20: the Declutter chats' objectionable-words refusal speaks to the member too (20261030144615, 20261103203202).
  // FTUD-41/42: on a question or an answer, the refusal is said in plain words picked by its reason, in the app language.
  if (e.code === "23514") { const leak = questionLeakWords(message); if (leak) return leak; }
  if (e.code === "23514" && /Keep contact details and payment (off the listing|out)|breaks our community rules/.test(message)) return serverRefusalInLang(message);
  if (e.code === "23514") return checkViolationWords(message);
  return inLang("generic", GENERIC);
}

/**
 * FTUD-41/42 (first-time-user audit 12-11): reject_contact_leak_in_declutter() raises "<reason> in the <where>. Keep
 * contact details and payment off the listing; ..." on a question too. That read like a machine accusation ("Phone
 * number detected", "Off-platform payment intent detected"), said "listing" about a question, and was English only.
 * On a question or an answer the words are now picked by the reason: contact details get "they can't go in questions,
 * message the seller once you buy"; payment ("cash only?", "Venmo?") gets how paying works, "You pay in the app with a
 * card". The server stays the authority; only the words change.
 */
const QUESTION_LEAK = /^(Phone number detected|Email address detected|Off-platform payment service mentioned|Off-platform payment intent detected) in the (question|answer)\./;

export function questionLeakWords(message: string): string | null {
  const m = QUESTION_LEAK.exec(message);
  if (!m) return null;
  const pay = m[1].startsWith("Off-platform");
  const answer = m[2] === "answer";
  // wordInLang, not t(): this module is on every Declutter screen, and enQuestions (the words' table) rides only with
  // the questions list (i18nDictionariesRideWithTheirScreens; critical-path budget).
  if (pay) return answer ? wordInLang("dq.leak.payAnswer", "Buyers pay in the app with a card. You can't take cash or Venmo here.")
    : wordInLang("dq.leak.payAsk", "You pay in the app with a card when you buy. The seller can't take cash or Venmo here.");
  return answer ? wordInLang("dq.leak.contactAnswer", "Phone numbers and emails can't go in answers, since everyone can see them. Once someone buys, you can message them privately.")
    : wordInLang("dq.leak.contactAsk", "Phone numbers and emails can't go in questions, since everyone can see them. Once you buy, you can message the seller privately.");
}
