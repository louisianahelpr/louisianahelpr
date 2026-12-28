/**
 * Shops: every refusal the server can give, in plain words
 * (docs/specs/local-shops-prep.md; migration 20261017061155_shops_profiles).
 *
 * The server RAISEs the code as the error MESSAGE (e.g. 'invalid_category');
 * the contact-leak trigger raises a sentence (check_violation, 23514) already
 * written for the member, so it is shown as it is.
 *
 * EXACT: src/test/shopsProfiles.test.ts reads every RAISE EXCEPTION code in the
 * shops migrations (slice 1, slice 2's 20261017061157_shops_items and M1's
 * 20261018164442_shops_orders_checkout) and
 * fails on one with no line here, and on a line here no shops migration raises.
 */
import { ListingPhotoError } from "@/lib/declutter/errors";
import { getLang, t } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import type { MsgKey } from "@/lib/i18n/en";

/**
 * The most a shop item may cost, in cents (owner 11-05, answer 5: raised for catering and big orders). The SQL holds
 * the same number (shops_check_item_fields and the shop_items / shop_order_lines CHECKs, 20261105191330_shops_caps);
 * src/test/shopsCaps.test.ts fails when they disagree.
 */
export const SHOP_ITEM_MAX_PRICE_CENTS = 500_000;
const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US")}`;

// No ID check for Shops (owner 2026-11-20; 20261120203904 drops the two refusals and the payout's ID wait), so
// nothing here opens the ID sheet. Guard: src/test/shopsNoIdCheck.test.ts.

export const SHOPS_ERROR_COPY: Record<string, string> = {
  // SHO-004 (12-07): Shops off for this member. Their open orders still finish, so the words never read as if the
  // order is gone.
  feature_disabled: "Shops is paused for now. Orders you already have still finish.",
  not_authenticated: "Please sign in again to continue.",
  account_restricted: "Your account is restricted, so Shops is not available right now.",
  under_18: "You must be 18 or older to have a shop.",
  shop_strikes_blocked:
    // SHO-315 / SHO-433: one strike wording: what stops (never "paused": that is the shop's own Pause) and when it ends.
    "You have 3 Shops strikes, so you can't order or sell in Shops until one ends. Each strike ends a year after it's given.",
  // SHO-064: no Shops RPC raises this any more (payout setup stopped gating a shop 2026-10-27; no ID check for Shops
  // since 2026-11-20), so no Shops table maps it; kept only for the coverage test reading 20261017061155's old raise.
  payout_setup_incomplete: "Add your bank in Settings to get paid for this sale.",
  invalid_name: "Give your shop a name of 2 to 60 characters.",
  about_too_long: "Keep the About section under 2,000 characters.",
  invalid_area: "Add your town or neighborhood (2 to 80 characters).",
  invalid_category: "Pick a category from the list.",
  invalid_location: "We couldn't place that area in Louisiana. Check the town and try again.",
  invalid_parishes: "Pick the parishes you serve from the list.",
  offers_required: "Choose at least one: a price list, custom requests, or both.",
  invalid_sos_number: "Check the Secretary of State number: letters, numbers and dashes only.",
  area_looks_like_address: "Use your town or neighborhood for the area, not a street address.",
  shop_not_found: "This shop isn't available.",
  // One neutral line for every write it is mapped to (item writes, FAQs and closing; lead 2026-10-19).
  shop_hidden: "This shop is hidden by Louisiana Helpr right now, so it can't be changed. Contact support.",
  invalid_hours: "Each time needs a day, and an opening time before its closing time.",
  invalid_faqs: "Each question needs 3 to 140 characters and an answer of up to 600, with at most 10 questions.",
  invalid_special: "A special needs a title of 3 to 80 characters and details of up to 300.",
  invalid_special_dates: "A special can start today or later and run up to 30 days.",
  invalid_paused: "Choose whether the shop is open or paused.",
  invalid_photo_kind: "Choose where the photo goes: logo, cover, or gallery.",
  photo_not_uploaded: "That photo didn't finish uploading. Try adding it again.",
  // Q1956: shop-photo-check read the file's own bytes and they are not a picture.
  photo_not_an_image: "That file isn't a photo. Choose a JPG, PNG or WebP picture.",
  too_many_photos: "A shop can have up to 12 gallery photos.",
  photo_already_attached: "That photo is already on your shop.",
  photo_not_found: "That photo was already removed.",
  // SHO-121: shops_reorder_item_photos, when another tab added or removed a photo since this one loaded.
  photos_changed: "The photos changed. Reload and try again.",
  own_shop: "This is your own shop.",
  invalid_follow: "Choose follow or unfollow.",
  not_admin: "Only an admin can do that.",
  hide_reason_required: "Say why the shop is hidden, so its owner knows what to fix.",
  invalid_hidden: "Choose hide or show.",
  // Slice 2: items (20261017061157_shops_items).
  // SHO-134: rentals sell now (owner 11-05) and no newest RPC raises this; kept only because an older migration still
  // names it (shopsProfiles.test.ts 6 is exact both ways), and no call site maps it any more (rpcErrorCopy.ts).
  rental_not_available: "Choose what kind of item this is from the list, then save again.",
  // SHO-134: six kinds exist; the list on screen names them.
  invalid_kind: "Choose what kind of item this is from the list.",
  invalid_subtype:
    "Pick a type from the list. Some things can't be sold in Shops yet: plate lunches and other foods that need a health permit, plants, children's items, and soap or lotion.",
  invalid_title: "Give the item a title of 3 to 80 characters.",
  description_too_long: "Keep the description under 2,000 characters.",
  invalid_price: `Set a price from $1 to ${dollars(SHOP_ITEM_MAX_PRICE_CENTS)}.`,
  invalid_lead_time: "Set how many days you need, from 0 (same day) to 60.",
  invalid_stock: "Type how many you have ready (0 to 9,999), or untick \"I have some ready now\" if you make each order.",
  item_not_found: "This item isn't available.",
  shop_not_selling: "Turn on 'Buy from your price list' for your shop first (Edit my shop, What buyers can do).",
  too_many_items: "A shop can list up to 100 items. Take one down to add another.",
  item_not_editable: "This item can't be changed any more.",
  invalid_daily_cap: "Set the most orders you take a day, from 1 to 200, or leave it blank.",
  attestation_incomplete: "Tick every statement for this kind of item.",
  item_not_a_draft: "This item is already listed or waiting for a review.",
  order_days_required: "Add the days your shop fills orders (your opening hours) first.",
  photos_required: "Add at least 3 photos (up to 12).",
  attestation_required: "Tick the statements for this item first.",
  cottage_confirmation_required: "Confirm this year's home-kitchen sales are under the state limit first.",
  cottage_cap_reached:
    "You've reached this year's limit for home-kitchen food sales, so new home-kitchen items can't be listed until January.",
  ai_check_stale: "The item changed while the photo check was running. Try again.",
  invalid_decision: "Choose approve or reject.",
  review_note_required: "Say why the item is not approved, so its owner knows what to fix.",
  review_note_too_long: "Keep the reason under 500 characters.",
  item_not_pending: "This item is no longer waiting for a review.",
  item_changed: "The owner changed this item after you opened it. Reload the list and review it again.",
  own_item: "Another admin must review your own item.",
  owner_not_eligible:
    "This shop can't sell right now (restricted, strikes, age, payouts, hidden, or at the home-food limit). Reject it instead.",
  // M1: orders and the card hold (20261018164442_shops_orders_checkout).
  shop_paused: "This shop is taking a break and isn't taking new orders right now.",
  invalid_order_lines: "Pick 1 to 20 items, each one once, with how many you want.",
  invalid_quantity: "Order 1 to 20 of each item.",
  item_unavailable: "An item in this order isn't listed any more. Take it out and try again.",
  out_of_stock: "There aren't enough of an item left for this order. Lower the number and try again.",
  // Variants (20261106165310): option lists and their combinations.
  variant_required: "Pick an option for each item that has them, then try again.",
  variant_not_available: "An option you picked isn't offered any more. Pick another and try again.",
  invalid_option_name: "Name each option list (like Size or Scent) in 1 to 30 characters, each with its own name.",
  invalid_option_value: "Keep each choice from 1 to 30 characters.",
  too_many_option_lists: "An item can have up to 3 option lists.",
  // S2-003 (20261112222000): a download sells at one price; options are for things made or handed over.
  // SHO-357 (20261206212945): options and a preorder on one item.
  options_on_preorder: "Turn off the preorder to add options.",
  options_not_for_downloads: "A download has one price. Remove its options first, or pick another kind.",
  too_many_option_values: "Each option list can have up to 10 choices.",
  too_many_variants: "An item can have up to 100 combinations.",
  // S2-009: the server says this for a price out of range, a stock that is not a whole number, or none offered.
  invalid_variants: "Check each combination: a price from $1, a whole-number stock (or empty), and at least one offered.",
  invalid_note: "Keep the note under 500 characters.",
  ready_date_too_soon: "That date is too soon. Pick a later day.",
  ready_date_too_far: "Pick a date in the next 90 days.",
  shop_closed_that_day: "The shop doesn't fill orders on that day. Pick another day.",
  day_full: "That day is full. Pick another day.",
  cottage_limit_reached:
    "This home kitchen has reached its yearly sales limit, so home-kitchen food can't be ordered or accepted this year.",
  // SHO-070: each January a home kitchen confirms its sales before it takes orders again.
  cottage_year_unconfirmed: "This home kitchen isn't taking home-food orders yet this year. Try again in a few days, or message the shop.",
  order_not_found: "This order isn't available.",
  // SHO-312: raised by accept/decline AND by a cancel the other side just beat (shop_lock_open_charged_order), so the
  // words fit both.
  order_not_open: "This order is already closed or answered. Refresh to see where it stands.",
  order_expired: "The time to accept this order has passed, so it dropped. Nothing was charged.",
  // SHO-191 (20261203155133): an order is never accepted, or called a no-show, for a day that is already over.
  ready_date_passed: "This order's ready date has passed. Decline it so the buyer's hold is released.",
  accepted_after_ready_date: "This order was accepted after its ready date, so it can't be a no-show. Cancel it so the buyer is refunded.",
  // SHO-260 (12-03): shops_report_no_show refuses once the shop tapped "Handed over".
  already_marked_handed_over: "You said you handed it over. If the buyer says they didn't get it, Louisiana Helpr decides.",
  order_accepted: "The shop already accepted this order, so its cancel policy applies.",
  buyer_unavailable: "This order can't be accepted any more. Decline it so the buyer's card hold is released.",
  // Q345: a block between the two since the order was sent (never says who blocked).
  applicant_blocked: "This order can't be accepted any more. Decline it so the buyer's card hold is released.",
  invalid_cancel_policy: "Pick one of the three cancel policies.",
  invalid_ready_tap_cancel: "Pick one of the three choices for marking an order ready early.",
  invalid_custom_orders: "Pick one of the choices for custom orders.",
  // Custom orders (20261106202917): a buyer's ask.
  custom_orders_off: "This shop isn't taking custom orders right now.",
  // The same code met by the shop owner sending a price (shops_quote_custom_request).
  custom_orders_off_shop: "Turn custom orders on, and your shop back on if it is paused, before you send a price.",
  // SHO-322 (20261203154755): a price the buyer could never pay is not sent.
  custom_orders_need_setup: "Add your pickup address and the days you fill orders on Edit shop before you send a price.",
  // SHO-323 (20261206213618): the first day the shop can have a custom order ready.
  invalid_ready_from: "Pick the first day you can have it ready, on one of your open days.",
  invalid_description: "Describe what you'd like in 1 to 1,000 characters.",
  invalid_wanted_date: "Pick a date from tomorrow to 6 months out.",
  too_many_custom_requests: "You already have 3 open requests with this shop, or sent a lot of requests today. Wait for an answer, withdraw one, or try again tomorrow.",
  under_18_to_order: "You must be 18 or older to order from Shops.",
  // Custom orders (20261106205852): the shop's price and the buyer's order of it.
  request_not_found: "This request is no longer here. Reload the page.",
  request_not_open: "This request has already been answered or closed.",
  quote_not_open: "This price is no longer open. Ask the shop again.",
  // SHO-326 (20261217022201): a second tap after the hold landed.
  quote_already_ordered: "You already ordered this price. It's in your orders.",
  deposit_orders_closed: "Half up front isn't open yet. Pick custom orders paid in full for now.",
  deposit_not_ready: "Paying half up front isn't open yet. Send the shop a new request and it will be paid in full.",
  // Custom orders, 50% deposit (20261106212437, 20261106215722).
  balance_not_paid: "The rest of this order is not paid yet, so it can't be handed over. We've asked the buyer to pay it.",
  nothing_owed: "Nothing more is owed on this order.",
  payment_plan_frozen: "An order keeps the payment plan it was placed under.",
  deposit_split_frozen: "An order keeps the deposit it was placed with.",
  ready_tap_cancel_frozen: "An order keeps the cancel rule it was placed under.",
  // M2 (20261018211820): the handover.
  invalid_handover_mode: "Pick how buyers get their orders: in person or left out.",
  order_not_charged_yet: "The buyer's card isn't charged yet. Try again in a few minutes.",
  problem_open: "The buyer reported a problem with this order. Louisiana Helpr looks at it before anyone is paid.",
  // H5 (20261105182903): the shop's "Handed over".
  porch_uses_photo: "This order is left out for pickup. Take the ready photo instead; it tells the buyer.",
  not_ready_date_yet: "You can mark it handed over from the ready date on.",
  handover_mode_frozen: "An order keeps the pickup way it was placed under.",
  invalid_method: "That action isn't available. Reload the page and try again.",
  invalid_transfer: "We couldn't send this payout just now. We'll try again.",
  payout_not_found: "This payout isn't available.",
  invalid_reason: "Keep the reason under 200 characters.",
  shop_has_open_orders: "Finish or decline your open orders before closing your shop.",
  // SHO-036 (20261207103734): a soft close waits for an open problem report or payout.
  shop_has_unsettled_orders: "A buyer's problem report or a payout is still open. You can close your shop once it is settled.",
  too_many_order_requests: "You've started a lot of orders in the last hour. Wait a while and try again.",
  // M1b part 2 (20261018210400): the private pickup address.
  invalid_pickup_address: "Enter the street and city where buyers pick up.",
  pickup_address_not_in_louisiana: "Enter a Louisiana ZIP code. Shops are for Louisiana pickups only.",
  pickup_address_missing: "This shop isn't taking orders yet. It still needs to add its pickup address.",
  // SHO-202: the buyer is told the shop was told (shops_mark_pickup_address_refused) and that nothing was charged.
  pickup_address_unusable: "This shop can't take orders right now. We've let the shop know. Nothing was charged.",
  // H8 (b): carpet or furniture cleaning done at the buyer's place (shop-checkout, 20261106164313).
  service_address_needed: "Add the address where the work will be done.",
  invalid_service_address: "Check the address: a street address, a city and a Louisiana ZIP code.",
  service_address_unusable: "We couldn't use that address for sales tax. Check it and try again.",
  service_at_buyer_alone: "Work done at your place is ordered on its own. Order the other items separately.",
  at_buyer_not_allowed: "Only a service can be done at the buyer's place.",
  // Delivery (20261106180902): the shop's own delivery.
  invalid_delivery: "Choose whether you deliver.",
  invalid_delivery_fee: "Make delivery free, or a whole-dollar fee from $5 to $150.",
  invalid_delivery_radius: "Deliver within 1 to 50 miles.",
  shop_does_not_deliver: "This shop doesn't deliver. Choose pickup.",
  delivery_too_far: "That address is farther than this shop delivers. Choose pickup or another address.",
  delivery_outside_louisiana: "Enter a Louisiana address. Shops deliver in Louisiana only.",
  at_buyer_no_delivery: "Work done at your place has nothing to deliver. Choose pickup.",
  // SHO-355 (fix queue 12-03 Q1-24): a haircut, lesson or lawn job has nothing to deliver (shop-checkout).
  service_no_delivery: "A service has nothing to deliver. Choose pickup, or order it on its own.",
  delivery_frozen: "This order's delivery can't change now. Start a new order to change it.",
  // Helpr delivery (20261106194913, 20261106223244): a Helpr delivers at Declutter's price for the road miles.
  shop_no_helpr_delivery: "This shop doesn't offer Helpr delivery. Choose pickup.",
  pickup_point_missing: "Save your pickup address first, so a Helpr knows where to pick up.",
  invalid_choice: "Choose on or off.",
  // The shop reports "the Helpr didn't come" (20261106211136).
  not_a_helpr_delivery: "A Helpr isn't delivering this order.",
  no_helpr_booked: "No Helpr is booked for this pickup now.",
  already_handed_over: "You said you handed it over to this Helpr. If something is wrong, report a problem.",
  too_early: "Wait 15 minutes after the pickup time, then tell us.",
  // Service steps: a member only meets these through shop-checkout, which answers "try again".
  invalid_payment: "We couldn't open the payment page just now. Please try again.",
  invalid_session: "We couldn't open the payment page just now. Please try again.",
  order_not_payable: "This order can't be paid any more. Start a new order.",
  order_not_accepted: "This order isn't accepted yet.",
  // M3 (20261019071055): refunds, cancels and strikes.
  invalid_expect: "Something changed. Reload the order and try again.",
  cancel_terms_changed: "The cancel terms for this order have changed. Look again before cancelling.",
  order_final: "This order was picked up and is final.",
  not_in_person: "A left-out order can't be a no-show; it finishes on its own after the ready date.",
  too_early_for_no_show: "You can report a no-show once the ready date is over.",
  // SMA-01 (20261228132711): marked ready after the ready day, the buyer first gets one full open day.
  no_show_needs_open_day: "The buyer was told late that it was ready, so they get one full day you're open to come. After that you can report a no-show.",
  // SMA-02 (20261228132712): once the shop said it handed the order over, neither side cancels it.
  shop_says_handed_over: "The shop says you have this order, so it can't be cancelled. If you don't have it, tap \"I didn't get it\" on the order.",
  handed_over_no_cancel: "You said you handed this order over, so it can't be cancelled. If something went wrong, contact support.",
  // S004 (Shops audit 11-12): a Helpr-delivered order is never the buyer's no-show.
  helpr_delivery_no_show: "A Helpr delivers this order, so it can't be a buyer no-show. If the Helpr didn't come, report it on the order.",
  // S002 (Shops audit 11-12): "I got it" waits for the ready day, a ready mark or the shop's handover.
  not_ready_yet: "You can confirm once it's ready.",
  // S015 (Shops audit 11-12): a Helpr-delivered order finishes on the drop-off.
  helpr_delivers_handover: "A Helpr delivers this order. It finishes when the buyer has it, so there is nothing to mark.",
  refunded_in_stripe: "This order was refunded by Louisiana Helpr, so it can't be changed here. Louisiana Helpr will tell you what happens next.",
  not_ready: "Mark the order ready first. A no-show can only be reported for an order you had ready.",
  refund_not_found: "We couldn't find that refund in Stripe for this order. Check the refund id (it starts with re_) and try again.",
  invalid_refund: "We couldn't send this refund just now. We'll try again.",
  // M4 admin tools (20261019071055).
  admin_only: "Only admins can do that.",
  invalid_side: "Pick the buyer or the shop.",
  strike_not_found: "That strike was already removed or has ended. Refresh the list.",
  member_gone: "That member's account is gone, so there is nobody to give a strike to.",
  strike_exists: "That side already has a strike for this order.",
  // A refund made by hand in Stripe, recorded by an admin (/code-review of shops-m3-v1 #1).
  invalid_stripe_ref: "Paste the Stripe refund id (it starts with re_).",
  invalid_amount: "Enter the amount refunded, at most what the buyer paid.",
  invalid_hand_refund: "Check the refund id and the amount, then try again.",
  ref_already_used: "That Stripe id is already recorded on another payout or refund. Check you have the right one.",
  // Settle a held Shops refund with a refund made in Stripe (admin, Payouts held for review; run-3 review).
  not_held_for_review: "This refund isn't held for review any more. Another admin may have handled it. Refresh the list.",
  hand_refund_short: "That Stripe refund is less than this refund owes. Once the buyer has the rest, use \"other:\" with the refund ids.",
  // SHO-421 (20261216121600): an admin's own order or strike (refund through shop-checkout's admin_refund).
  // SHO-301 (20261222200304): an admin gives part of the price back.
  part_refund_two_payments: "This order was paid in two parts, so give the money back in Stripe and record it here.",
  order_already_refunded: "This order was already refunded.",
  part_refund_decide_by_hand: "The bank or our team is already looking at the money for this order. Settle that first.",
  part_refund_wait_for_handover: "This order isn't finished yet. Use the full refund, or wait until the buyer has it.",
  part_refund_too_big: "That is more than can go back here. Pick a smaller amount. For the whole price of an order with no refund yet, use the full refund.",
  part_already_refunded: "Part of this order was already given back. Give back what is left with Refund part instead of a full refund.",
  own_case: "Another admin must decide this, because it is your own order or strike.",
  // Shops H1 (20261105185006): messages with a shop.
  talk_not_found: "This chat isn't available.",
  talk_closed: "This shop isn't on Helpr right now, so the chat is closed.",
  // SHO-399: one neutral line, like the closed chat (S2-026): a block is never named.
  talk_blocked: "You can't message in this chat right now.",
  // SHO-386 (20261206172128): Block from a shop chat when the two share a job (block_user_and_settle would settle it).
  talk_block_shared_job: "You have a job with this person, so nothing changed. To block them, open that job. You'll see any fee first.",
  invalid_message: "Write a message of up to 1,000 characters.",
  message_rate_limited: "Slow down a little, then send again.",
  // Shops H9 (20261105230819): reviews.
  not_handed_over: "Reviews open after the handover.",
  invalid_stars: "Choose 1 to 5 stars.",
  comment_too_long: "Keep the review to 1,000 characters.",
  review_contact_info: "Reviews can't include phone numbers, emails or links.",
  already_reviewed: "You already reviewed this order.",
  // SHO-354 (fix queue 12-03 Q1-24): a second "Report a problem" on the same download (shops_report_digital_problem).
  already_reported: "You already reported this. Louisiana Helpr is looking at it.",
  // SHO-428 (20261204071406): reviews close 30 days after the handover and while a problem with the order is open.
  review_window_closed: "Reviews for this order are closed. They close 30 days after the handover, and while a problem with the order is open.",
  // SHO-416 (20261206172033): a block between the two sides stops reviews.
  review_blocked: "You can't review each other because one of you blocked the other.",
  // Preorders (20261108184654): the shop's settings.
  preorder_running: "This item has open preorders. You can move the ready-by date once, or change the preorder after they're done.",
  preorder_kind: "Only things you make, home-kitchen food and farm items can be preordered.",
  preorder_options: "Items with options (like sizes) can't be preordered yet.",
  preorder_stock: "Turn off \"I have some ready now\" first. A preorder uses its own limit instead.",
  preorder_ready_by: "Pick a ready-by date from tomorrow to 120 days out.",
  preorder_goal: "A goal needs both a number (2 to 1,000) and a date.",
  preorder_goal_by: "Pick a goal date between today and the ready-by date.",
  preorder_cap: "Set a limit from 1 to 1,000, and at least the goal.",
  not_a_preorder: "This item has no running preorder.",
  preorder_already_moved: "The ready-by date can be moved only once.",
  preorder_too_late: "It's too late to move this date. Buyers whose orders aren't marked ready get refunded automatically.",
  preorder_push_range: "Move the date later, by 30 days at most.",
  // The shop's ready tap opens 14 days before ready-by (money review 11-08).
  preorder_not_ready_yet: "You can mark a preorder ready from 14 days before its ready-by date.",
  // SHO-080 (12-15): any other order's ready tap opens the day before its ready date (20261216191700).
  ready_too_early: "You can mark an order ready from the day before it's due.",
  // The buyer's preorder and its cancel.
  preorder_closed: "This preorder is closed.",
  preorder_full: "Not that many are left to preorder. Lower the number and try again.",
  preorder_use_preorder_checkout: "This item is a preorder. Order it on its own as a preorder.",
  preorder_ready: "The shop already marked this order ready, so it can't be cancelled.",
  use_preorder_cancel: "This is a preorder. Cancel it with Cancel preorder on the order.",
  // Digital downloads (20261108182917 + 20261108185110).
  already_bought: "You already bought this. It is in Shops > Orders.",
  digital_not_cancellable: "A download can't be cancelled. If the file is broken or not as described, report a problem on the order.",
  digital_no_pickup: "A download has no pickup to confirm.",
  downloads_not_open: "Digital downloads aren't open yet. Pick another kind.",
  digital_no_stock: "A download has no stock count and no wait.",
  service_no_stock: "A service is booked, not kept in stock, so it has no count to save.",
  // Fix queue 12-03 Q2-01 (20261206180247): SHO-110 a rental has no count; SHO-111 an order moved the count.
  rental_no_stock: "A rental comes back after each booking, so it has no count to save.",
  stock_changed: "An order changed your stock since you opened this. Reload to see it.",
  files_required: "Add 1 to 5 files for buyers to download.",
  file_type_not_allowed: "Upload a PDF, ZIP, PNG or JPG file.",
  file_too_big: "Each file can be up to 100 MB.",
  too_many_files: "An item can have up to 5 files.",
  last_file: "Add the new file first, then remove this one.",
  item_not_digital: "Files can only be added to a digital download.",
  file_not_found: "We couldn't find that file. Reload the page and try again.",
  not_digital: "That order isn't a download.",
  too_soon: "A download is paid out 72 hours after the sale.",
  // shop_digital_dispute_event (stripe-webhook only): never reaches a member.
  invalid_event: "Something went wrong. Please try again.",
  // SHO-255 (20261209061500): the problem's two sides (shops_add_problem_side, shops_withdraw_problem). These names are
  // the table's own, not raised codes (note_required means other things on other Shops calls); rpcErrorCopy points
  // each RPC's code at them, and SHOPS_ERROR_KEYS gives them Spanish.
  side_note_required: "Tell us your side, in under 1,000 characters.",
  problem_not_open: "This problem is already closed. Refresh to see the order.",
  problem_not_yours: "Louisiana Helpr opened this one, so our team decides it.",
  order_finish_failed: "Something went wrong finishing this order. Please try again.",
  not_live_yet: "This isn't ready yet. Try again in a few minutes.",
  // SHO-255 review (20261209091011): a report the buyer took back (shops_report_digital_problem, shops_report_not_received).
  // SHO-263 / SHO-300 / SHO-364 (20261222200302).
  no_show_reported: 'The shop says you missed this order. If you were there, tap "I was there".',
  no_show_answer_closed: "The 48 hours to answer are over. If you were there, contact support.",
  problem_window_closed: "The 24 hours to report a problem are over. Contact support and we will help.",
  withdrawn_report: "You took this report back, so it can't be sent again. To tell us more, contact support.",
};

/** shop-checkout's own answers (not RPC codes). */
const SHOP_CHECKOUT_COPY: Record<string, string> = {
  // M3: the shop changed its cancel terms after the buyer loaded them; the sheet reloads them.
  terms_changed: "The shop changed its order terms. Look again before paying.",
  // Record a refund made in Stripe: what Stripe says about the refund id (v2 rule B).
  refund_not_on_this_order: "That Stripe refund is not on this order's payment. Check the refund id and the order.",
  refund_amount_differs: "That Stripe refund is for a different amount. Enter the amount Stripe shows.",
  refund_not_live: "Stripe says that refund failed or was canceled, so no money went back.",
  refund_pending: "Stripe hasn't finished this refund yet. Wait until it shows Succeeded in Stripe, then settle it.",
  invalid_terms: "Something changed. Reload the shop and try again.",
  hold_lost: "The buyer's card could not be charged, so this order is cancelled. Don't make it; nothing was charged.",
  payment_unavailable: "Payments aren't available right now. Nothing was charged. Please try again in a few minutes.",
  invalid_action: "That action isn't available. Reload the page and try again.",
  // Custom orders (50% deposit): the buyer's page for the rest.
  nothing_owed: "Nothing more is owed on this order.",
  // Delivery (shop-checkout geocodes the drop-off address before the order freezes).
  invalid_address: "Enter the street, city and 5-digit ZIP code to deliver to.",
  address_not_found: "We couldn’t find that address. Check the street, city and ZIP code.",
  geocode_unavailable: "We couldn't look up that address just now. Nothing was charged. Try again in a minute.",
  // Helpr delivery (slice 2): the price the buyer saw must be the price charged.
  invalid_delivery_choice: "Choose pickup or a delivery, then look again at the price.",
  delivery_rate_changed: "The Helpr delivery price changed. Look at the new price, then send the order again. Nothing was charged.",
  // The pickup point a Helpr goes to, looked up when the shop saves its pickup address.
  address_changed: "Your pickup address changed while we looked it up. Save it again.",
  pickup_outside_louisiana: "We found that address outside Louisiana. Check the street, city and ZIP code.",
  // Digital downloads (20261108185110).
  digital_on_website: "Downloads are bought on louisianahelpr.com. Open the shop there to buy it.",
  invalid_billing_address: "Enter your billing street, city, two-letter state and 5-digit ZIP code.",
  billing_address_unusable: "We couldn't figure the sales tax for that address. Check the street, city, state and ZIP code.",
  // shop-digital's own answers (a download's files).
  upload_missing: "The upload didn't finish. Try adding the file again.",
  file_unreadable: "We couldn't read that file. Try adding it again.",
  picture_too_big: "A PNG or JPG can be up to 20 MB.",
  file_does_not_match_type: "That file isn't really the type its name says. Upload a real PDF, ZIP, PNG or JPG.",
  zip_unreadable: "We couldn't read that ZIP file. Make it again and upload it.",
  zip_empty: "That ZIP file is empty. Add the files to it and upload it again.",
  // SHO-373: shop-digital's own hint names the file; these words are for when it can't.
  zip_has_program: "That ZIP has a file we can't sell as a download inside: a program, web page, SVG or another ZIP. Take it out and upload the ZIP again.",
  file_not_allowed: "Upload a PDF, ZIP, PNG or JPG file up to 100 MB (20 MB for a PNG or JPG).",
};

/** The AI helper's own answers (the declutter-ai-draft edge function, target 'shop_item'): not RPC codes. */
const SHOP_ITEM_AI_COPY: Record<string, string> = {
  ai_unavailable: "Photo suggestions aren't available right now. You can fill in the details yourself.",
  ai_photos_required: "Add a photo first, then we can suggest the details.",
  ai_busy: "Photo suggestions are busy. Try again in a minute.",
  // S2-011 (Shops audit 2): the photo-draft function refused the photos (Declutter's words).
  item_photos_invalid: "We couldn't read those photos. Use photos you took, not screenshots, or fill in the details yourself.",
};

const GENERIC = "Couldn’t do that just now. Check your connection and try again.";

/**
 * SHO-191/192/322/108 (12-03 review, "every new string in English and Spanish"): the codes added or reworded in fix
 * queue 12-03 have Spanish words (enShopsBrowse / esShopsBrowse, shb.err.*). The rest of the table is still English
 * only. A message that is exactly one of these English lines is shown in the member's language; until the Spanish
 * arrives (or with no English dictionary loaded) it stays as written. Guard: src/test/fixQueue1203/q1-02.test.tsx.
 */
export const SHOPS_ERROR_KEYS = {
  order_expired: "shb.err.orderExpired",
  ready_date_passed: "shb.err.readyDatePassed",
  accepted_after_ready_date: "shb.err.acceptedAfterReadyDate",
  already_marked_handed_over: "shb.err.alreadyHandedOver",
  custom_orders_need_setup: "shb.err.customOrdersNeedSetup",
  invalid_ready_from: "shb.err.invalidReadyFrom",
  options_on_preorder: "shb.err.optionsOnPreorder",
  service_no_stock: "shb.err.serviceNoStock",
  rental_no_stock: "shb.err.rentalNoStock",
  stock_changed: "shb.err.stockChanged",
  review_window_closed: "shb.err.reviewWindowClosed",
  service_no_delivery: "shb.err.serviceNoDelivery",
  already_reported: "shb.err.alreadyReported",
  review_blocked: "shb.err.reviewBlocked",
  // SHO-386 (12-06): the shop chat's block refusal lives with the chat's words (enMessages / esMessages, msg.shop.*).
  talk_block_shared_job: "msg.shop.blockSharedJob",
  // SHO-392: the rest of the chat's refusals in the member's language too.
  talk_not_found: "msg.shop.errNotFound",
  talk_closed: "msg.shop.errClosed",
  talk_blocked: "msg.shop.errBlocked",
  invalid_message: "msg.shop.errInvalidMessage",
  message_rate_limited: "msg.shop.errRateLimited",
  feature_disabled: "shb.err.featurePaused",
  // SHO-255 (12-08): the problem's two sides.
  side_note_required: "shb.err.sideNoteRequired",
  problem_not_open: "shb.err.problemNotOpen",
  problem_not_yours: "shb.err.problemNotYours",
  order_finish_failed: "shb.err.finishFailed",
  not_live_yet: "shb.err.notLiveYet",
  // SHO-255 review (12-09).
  withdrawn_report: "shb.err.withdrawnReport",
} as const satisfies Record<string, MsgKey>;

/**
 * SHO-192 (12-03): the order note's contact filter in the buyer's words and language (the SQL sentence reads
 * "Off-platform payment intent detected in the note..."). Set as userMessage only on the buyer's order path
 * (invokeShopCheckout in orders.ts); a shop's price note or a Helpr's answer keeps the SQL sentence. null when the
 * Shops dictionary is not loaded (t() hands back the key): the caller then keeps the SQL sentence, never a raw key.
 */
export function noteContactRefusal(): string | null {
  const key: MsgKey = "shb.ord.noteContactRefusal";
  const words = t(key);
  return words && words !== key ? words : null;
}

/**
 * Social pages (20261203192627, 12-03): the shop text and FAQ refusals end in one of these English tails, after the
 * server's reason ("Social media handle detected in the about."). The tail is shown in the member's language; the
 * reason stays as the server wrote it. With no Shops dictionary loaded the whole sentence stays as written.
 */
const SOCIAL_PAGES_TAILS: ReadonlyArray<readonly [string, MsgKey]> = [
  [" Keep phone numbers, emails, websites and social accounts out of your shop's text. Add your social pages under Social pages instead.", "shb.err.shopTextSocialPages"],
  [" Keep phone numbers, emails, websites and social accounts off your questions and answers. Add your social pages under Social pages instead.", "shb.err.faqSocialPages"],
];

/**
 * SHO-052: the shop text refusal (reject_contact_leak_in_shop) says "<reason> in the <name|about|area>. ...", machine
 * words ("Website link detected in the about."). This names the field and the problem as a member would, then the
 * one way on. English is the second argument of each word; Spanish comes from the dictionary (shb.leak.*).
 */
const LEAK_FIELD: Record<string, readonly [string, string]> = {
  name: ["shb.leak.name", "Your shop name"],
  about: ["shb.leak.about", "Your About"],
  area: ["shb.leak.area", "Your town or neighborhood"],
};
const LEAK_REASON: Record<string, readonly [string, string]> = {
  "Phone number detected": ["shb.leak.phone", "has a phone number in it"],
  "Email address detected": ["shb.leak.email", "has an email address in it"],
  "Website link detected": ["shb.leak.website", "has a website in it"],
  "Social media handle detected": ["shb.leak.social", "names a social media account"],
  "Social media account mentioned": ["shb.leak.social", "names a social media account"],
  "Off-platform payment service mentioned": ["shb.leak.payApp", "names a payment app like Venmo or Cash App"],
  "Off-platform payment intent detected": ["shb.leak.payOutside", "asks buyers to pay or reach you outside the app (like \"cash only\" or \"text me\")"],
};
const LEAK_HEAD = /^(.+) in the (name|about|area)\. /;

/** The field a shop text refusal is about ("name", "about", "area"), or null when the sentence names none. */
export function shopContactLeakField(message: string): "name" | "about" | "area" | null {
  const m = LEAK_HEAD.exec(message);
  return m ? (m[2] as "name" | "about" | "area") : null;
}

/** SHO-052: the shop text refusal in a member's words, or null when the sentence is not one we know. @public (errors.test.ts calls it directly) */
export function shopContactLeakWords(message: string): string | null {
  const m = LEAK_HEAD.exec(message);
  const field = m ? LEAK_FIELD[m[2]] : undefined;
  const reason = m ? LEAK_REASON[m[1]] : undefined;
  if (!field || !reason) return null;
  const takeOut = wordInLang("shb.leak.takeOut", "Take it out: buyers message you and pay in the app.");
  const social = wordInLang("shb.leak.socialPages", "Add your social pages under Social pages instead");
  return `${wordInLang(field[0], field[1])} ${wordInLang(reason[0], reason[1])}. ${takeOut} ${social}.`;
}

function socialPagesRefusal(message: string): string {
  const plain = shopContactLeakWords(message);
  if (plain) return plain;
  for (const [tail, key] of SOCIAL_PAGES_TAILS) {
    if (!message.endsWith(tail)) continue;
    // The dictionary's tail copy is whole sentences that end in "." (en and es), so it owns the toast's ending.
    const copy = t(key);
    return copy && copy !== key ? `${message.slice(0, -tail.length)} ${copy}` : message;
  }
  return message;
}

function inMemberLanguage(text: string): string {
  for (const [code, key] of Object.entries(SHOPS_ERROR_KEYS)) {
    if (SHOPS_ERROR_COPY[code] !== text) continue;
    const words = t(key);
    return words && words !== key ? words : text;
  }
  // SHO-197: the order's refusals in Spanish, by code (she.*, esShopWords). Codes can share a sentence: the first one
  // with Spanish wins. A code with none keeps its English.
  if (getLang() !== "es") return text;
  if (text === GENERIC) return wordInLang("she.generic", text);
  // SHO-049: the photo helper's answers on Add an item too.
  for (const [code, english] of [...Object.entries(SHOPS_ERROR_COPY), ...Object.entries(SHOP_CHECKOUT_COPY), ...Object.entries(SHOP_ITEM_AI_COPY)]) {
    if (english !== text) continue;
    // The item price cap is the constant's, never a typed figure (Q210(e)): "she.invalid_price" reads it as {max}.
    const words = wordInLang(`she.${code}`, text, code === "invalid_price" ? { max: dollars(SHOP_ITEM_MAX_PRICE_CENTS) } : undefined);
    if (words !== text) return words;
  }
  return text;
}

/**
 * SHO-157: shops_get_shop's "no such shop" (PT404 shop_not_found), or a malformed id the server could not read as a
 * uuid (22P02): the only errors that mean the link is dead. Anything else (offline, timeout, 5xx) gets Try again.
 */
export function isShopNotFound(err: unknown): boolean {
  const e = err as { message?: unknown; code?: unknown } | null;
  if (e?.code === "PT404" || e?.code === "22P02") return true;
  return typeof e?.message === "string" && /(^|[^a-z0-9_])shop_not_found($|[^a-z0-9_])/.test(e.message);
}

const SHOP_CHAT_LEAK: ReadonlyArray<readonly [RegExp, MsgKey, string]> = [
  [/^Phone number/, "msg.shop.leakPhone", "Take the phone number out to send this. Keeping the chat in the app keeps your order protected."],
  [/^Email address/, "msg.shop.leakEmail", "Take the email address out to send this. Keeping the chat in the app keeps your order protected."],
  [/^Off-platform payment/, "msg.shop.leakPay", "Shop orders are paid through Louisiana Helpr checkout, so the chat can't arrange another way to pay. Take that part out to send."],
];
/** SHO-394: the shop chat filter's reason (contact_leak_reason) as one plain line; null for a reason with none. @public (ml-sho-10-talk.test.tsx calls it directly) */
export function shopChatLeakWords(reason: string): string | null {
  for (const [re, key, english] of SHOP_CHAT_LEAK) {
    if (!re.test(reason)) continue;
    const words = t(key);
    return words && words !== key ? words : english;
  }
  return null;
}

/** The plain-words message for any error a Shops call threw or returned. */
export function shopsErrorMessage(err: unknown): string {
  return inMemberLanguage(shopsErrorWords(err));
}

/**
 * SHO-229 (deep audit 12-03): Accept's refusals in the SHOP's words. The table above speaks to the buyer ("Lower the
 * number", "Pick another day"), which a shop can't do to someone else's order; these say what the shop can do.
 */
const SHOP_ACCEPT_KEYS: Record<string, MsgKey> = {
  out_of_stock: "shb.err.acceptOutOfStock",
  day_full: "shb.err.acceptDayFull",
  cottage_limit_reached: "shb.err.acceptCottageLimit",
};

export function shopAcceptErrorMessage(err: unknown): string {
  const message = typeof (err as { message?: unknown } | null)?.message === "string" ? (err as { message: string }).message.trim() : "";
  const key = Object.prototype.hasOwnProperty.call(SHOP_ACCEPT_KEYS, message) ? SHOP_ACCEPT_KEYS[message] : undefined;
  if (key) {
    const words = t(key);
    if (words && words !== key) return words;
  }
  return shopsErrorMessage(err);
}

/**
 * SHO-247: refusals that mean the order already moved on (answered, dropped or gone). A dialog open on it closes, since
 * tapping again can only fail the same way; anything the member can fix (a reason with contact details) keeps it open.
 */
const ORDER_MOVED_ON = new Set(["order_not_open", "order_not_found", "order_expired", "order_accepted", "ready_date_passed"]);
export function orderMovedOn(err: unknown): boolean {
  const e = err as { message?: unknown; code?: unknown } | null;
  return [e?.message, e?.code].some((v) => typeof v === "string" && ORDER_MOVED_ON.has(v.trim()));
}

function shopsErrorWords(err: unknown): string {
  if (!err) return GENERIC;
  // Thrown by cleanListingPhoto (shop and item photos alike) in plain words
  // already, as declutterErrorMessage reads it (lh-silent-failure re-review).
  if (err instanceof ListingPhotoError && err.message) return err.message;
  const e = err as { message?: unknown; code?: unknown; userMessage?: unknown };
  // Set by src/lib/shops/api.ts from RPC_ERROR_COPY at the call site.
  if (typeof e.userMessage === "string" && e.userMessage) return e.userMessage;
  const message = typeof e.message === "string" ? e.message.trim() : typeof err === "string" ? err.trim() : "";
  if (message && Object.prototype.hasOwnProperty.call(SHOPS_ERROR_COPY, message)) return SHOPS_ERROR_COPY[message];
  if (message && Object.prototype.hasOwnProperty.call(SHOP_ITEM_AI_COPY, message)) return SHOP_ITEM_AI_COPY[message];
  if (message && Object.prototype.hasOwnProperty.call(SHOP_CHECKOUT_COPY, message)) return SHOP_CHECKOUT_COPY[message];
  // The contact-leak filters (check_violation; reject_contact_leak_in_shop and
  // _in_shop_item, 20261017061157) speak to the member already.
  // SHO-296 (12-03): whatever code rides on it (a refusal from shop-checkout may carry none), the sentence is the
  // member's own words, never "Check your connection".
  // SHO-394: the chat's refusal ("Off-platform payment intent detected in the message. ... contact details in
  // Shops.") in plain words by its reason, the same words the sheet shows live under the box while typing.
  const chat = /^(.+) in the message\. Keep phone numbers, emails and payment out of the chat; /.exec(message);
  if (chat && /does not allow contact details in Shops\.$/.test(message)) return shopChatLeakWords(chat[1]) ?? message;
  if (/does not allow contact details in Shops\.$/.test(message)) return message;
  // Social pages (20261203192627, 12-03): the shop text and FAQ refusals now point at the Social pages box.
  if (e.code === "23514" && / Add your social pages under Social pages instead\.$/.test(message)) return socialPagesRefusal(message);
  if (e.code === "23514") return "Check the details: each field must be filled in.";
  return GENERIC;
}
