/**
 * Words for every refusal the shops_* RPCs (Shops slices 1 and 2,
 * 20261017061155 and 20261017061157, and M1's 20261018164442) can raise. They live here, not in
 * RPC_ERROR_COPY (src/lib/lifecycleErrors.ts), because that table is in the
 * bundle every signed-in page loads, and only the Shops screens call these
 * RPCs: keeping them out holds /posts inside its critical-path budget
 * (2026-10-17), as src/lib/helprTasks/errorCopy.ts does for the Helpr tasks.
 *
 * The words themselves are SHOPS_ERROR_COPY's (src/lib/shops/errors.ts),
 * exact against the migrations. src/test/rpcErrorCopyCoverage.test.ts checks
 * this table with RPC_ERROR_COPY: every code each shops_* RPC can raise has a
 * line here, and no line names a code it no longer raises.
 */
import { SHOPS_ERROR_COPY as SC } from "./errors";

/**
 * SHO-251: the refusals a Helpr delivery's "I got it" can now give, in English. The same words are the English of
 * shb.pickupErr.* (enShopsBrowse.ts), which carry the Spanish; src/test/fixQueue1203/q1-04.test.tsx holds them equal.
 */
export const SHOPS_PICKUP_DELIVERY_COPY = {
  delivery_not_done: "The Helpr hasn't picked up your order yet.",
  delivery_on_the_way: "The Helpr is still bringing it. Tap I got it once it's dropped off.",
  item_going_back: "The Helpr is taking your order back to the shop.",
  invalid_status: "Your delivery just changed. Refresh the page to see where it is.",
} as const;

/**
 * Social pages (20261203192627, 12-03): the link box refusals in English. The same words are the English of
 * shb.social.err.* (enShopsBrowse.ts), which carry the Spanish the edit form shows under the box;
 * src/components/shops/ShopSocialPagesFields.test.tsx holds them equal.
 */
export const SHOP_LINK_ERROR_COPY = {
  link_bad_instagram: "That doesn't look like an Instagram profile.",
  link_bad_facebook: "That doesn't look like a Facebook profile.",
  link_bad_tiktok: "That doesn't look like a TikTok profile.",
  link_https_only: "Use the full https:// link.",
  link_shortener: "Short links like bit.ly can't be used. Paste the full link.",
  link_hub: "Link pages like Linktree can't be used. Paste your own profile link.",
  link_has_phone: "Links can't have phone numbers or emails in them.",
  link_has_email: "Links can't have phone numbers or emails in them.",
  link_too_long: "Keep links under 200 characters.",
} as const;

export const SHOPS_RPC_ERROR_COPY = {
  // Social pages (20261203192627): the owner saves the shop's Instagram, Facebook and TikTok links.
  shops_set_my_links: {
    ...SHOP_LINK_ERROR_COPY,
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    // A box name the app never sends (the three boxes are fixed in src/lib/shops/api.ts).
    invalid_link_kind: "Couldn't save your social pages just now. Refresh the page and try again.",
    not_authenticated: SC.not_authenticated,
    shop_hidden: SC.shop_hidden,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  // Digital downloads (20261108185110): the buyer reports a broken or not-as-described file.
  shops_report_digital_problem: {
    account_restricted: SC.account_restricted,
    // SHO-354 (20261206165330): one report per order.
    already_reported: SC.already_reported,
    feature_disabled: SC.feature_disabled,
    invalid_note: "Say what is wrong with the file, in under 500 characters.",
    invalid_reason: "Choose what is wrong with the file.",
    not_authenticated: SC.not_authenticated,
    order_not_found: SC.order_not_found,
    order_not_open: "A problem with a download can be reported in the 72 hours after you buy it. After that, contact support.",
    // SHO-255 review (20261209091011): the buyer took a report back on this order.
    withdrawn_report: SC.withdrawn_report,
  },
  // Shops H1 (20261105185006): messages with a shop.
  shops_open_talk: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    own_shop: SC.own_shop,
    shop_not_found: SC.shop_not_found,
    talk_blocked: SC.talk_blocked,
  },
  // Shops H9 (20261105230819): reviews and the shop's rating.
  shops_leave_review: {
    account_restricted: SC.account_restricted,
    already_reviewed: SC.already_reviewed,
    comment_too_long: SC.comment_too_long,
    feature_disabled: SC.feature_disabled,
    invalid_stars: SC.invalid_stars,
    not_authenticated: SC.not_authenticated,
    not_handed_over: SC.not_handed_over,
    order_not_found: SC.order_not_found,
    review_contact_info: SC.review_contact_info,
    // SHO-428 (20261204071406): reviews close 30 days after the handover and while a problem with the order is open.
    review_window_closed: SC.review_window_closed,
    // SHO-416 (20261206172033): a block between the two sides stops reviews.
    review_blocked: SC.review_blocked,
  },
  shops_shop_reviews: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
  },
  // SHO-415 (20261206172427): the shop-side reviews about the caller, read on You > Reviews.
  shops_reviews_about_me: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
  },
  shops_my_order_review: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    order_not_found: SC.order_not_found,
  },
  // Q1947 (20261105225245): the chat from an order's card, either side.
  shops_open_order_talk: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    order_not_found: SC.order_not_found,
    own_shop: SC.own_shop,
    talk_blocked: SC.talk_blocked,
    talk_closed: SC.talk_closed,
  },
  // S2-018 (Shops audit 2, 20261112223654): the chat from a custom request's card, either side.
  shops_open_request_talk: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    request_not_found: SC.request_not_found,
    own_shop: SC.own_shop,
    talk_blocked: SC.talk_blocked,
    talk_closed: SC.talk_closed,
  },
  shops_talk_view: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    talk_not_found: SC.talk_not_found,
  },
  shops_talk_page: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    talk_not_found: SC.talk_not_found,
  },
  shops_send_talk_message: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_message: SC.invalid_message,
    message_rate_limited: SC.message_rate_limited,
    not_authenticated: SC.not_authenticated,
    talk_blocked: SC.talk_blocked,
    talk_closed: SC.talk_closed,
    talk_not_found: SC.talk_not_found,
  },
  shops_talk_context: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    talk_not_found: SC.talk_not_found,
  },
  shops_my_talks_summary: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
  },
  shops_my_talks: {
    invalid_side: "Something went wrong with that list. Refresh and try again.",
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
  },
  shops_mark_talk_read: {
    feature_disabled: SC.feature_disabled,
    talk_not_found: SC.talk_not_found,
  },
  // SHO-386 (20261206172128): Block from a shop chat, either side.
  shops_block_talk_other: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    talk_block_shared_job: SC.talk_block_shared_job,
    talk_not_found: SC.talk_not_found,
  },
  shops_add_item_photo: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    item_not_editable: SC.item_not_editable,
    item_not_found: SC.item_not_found,
    not_authenticated: SC.not_authenticated,
    photo_already_attached: SC.photo_already_attached,
    photo_not_uploaded: SC.photo_not_uploaded,
    shop_hidden: SC.shop_hidden,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    too_many_photos: "An item can have up to 12 photos.", // S2-010: not the gallery's words
    under_18: SC.under_18,
  },
  shops_admin_pending_items: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    not_admin: SC.not_admin,
  },
  shops_admin_review_item: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_decision: SC.invalid_decision,
    item_changed: SC.item_changed,
    item_not_pending: SC.item_not_pending,
    not_admin: SC.not_admin,
    own_item: SC.own_item,
    owner_not_eligible: SC.owner_not_eligible,
    review_note_required: SC.review_note_required,
    review_note_too_long: SC.review_note_too_long,
  },
  shops_attest_item: {
    account_restricted: SC.account_restricted,
    attestation_incomplete: SC.attestation_incomplete,
    feature_disabled: SC.feature_disabled,
    item_not_editable: SC.item_not_editable,
    item_not_found: SC.item_not_found,
    not_authenticated: SC.not_authenticated,
    shop_hidden: SC.shop_hidden,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  shops_confirm_cottage_year: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  shops_create_item: {
    account_restricted: SC.account_restricted,
    description_too_long: SC.description_too_long,
    downloads_not_open: SC.downloads_not_open,
    digital_no_stock: SC.digital_no_stock,
    feature_disabled: SC.feature_disabled,
    invalid_kind: SC.invalid_kind,
    invalid_lead_time: SC.invalid_lead_time,
    invalid_price: SC.invalid_price,
    invalid_stock: SC.invalid_stock,
    invalid_subtype: SC.invalid_subtype,
    invalid_title: SC.invalid_title,
    not_authenticated: SC.not_authenticated,

    service_no_stock: SC.service_no_stock,
    rental_no_stock: SC.rental_no_stock,
    shop_hidden: SC.shop_hidden,
    shop_not_found: SC.shop_not_found,
    shop_not_selling: SC.shop_not_selling,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    too_many_items: SC.too_many_items,
    under_18: SC.under_18,
  },
  shops_my_cottage_status: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
  },
  shops_my_item_review: {
    feature_disabled: SC.feature_disabled,
    item_not_found: SC.item_not_found,
  },
  shops_publish_item: {
    account_restricted: SC.account_restricted,
    attestation_required: SC.attestation_required,
    cottage_cap_reached: SC.cottage_cap_reached,
    cottage_confirmation_required: SC.cottage_confirmation_required,
    feature_disabled: SC.feature_disabled,
    files_required: SC.files_required,
    invalid_kind: SC.invalid_kind,
    item_not_a_draft: SC.item_not_a_draft,
    item_not_found: SC.item_not_found,
    not_authenticated: SC.not_authenticated,
    order_days_required: SC.order_days_required,
    photos_required: SC.photos_required,
    shop_hidden: SC.shop_hidden,
    shop_not_selling: SC.shop_not_selling,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  // Raises nothing: every refusal is the same NULL (20261019042744).
  shops_public_shop: {},
  shops_remove_item_photo: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    item_not_editable: SC.item_not_editable,
    item_not_found: SC.item_not_found,
    not_authenticated: SC.not_authenticated,
    photo_not_found: SC.photo_not_found,
    // S009: a live item keeps the 3 photos publishing asks for.
    photos_required: "A live item keeps at least 3 photos. Add another one first, then remove this one.",
    shop_hidden: SC.shop_hidden,
  },
  // SHO-121 (20261216121300): put an item's photos in order; the first is the cover.
  shops_reorder_item_photos: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    item_not_editable: SC.item_not_editable,
    item_not_found: SC.item_not_found,
    not_authenticated: SC.not_authenticated,
    photos_changed: SC.photos_changed,
    shop_hidden: SC.shop_hidden,
  },
  shops_set_daily_order_cap: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_daily_cap: SC.invalid_daily_cap,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  // Shops variants (20261106165310).
  shops_set_item_variants: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_option_name: SC.invalid_option_name,
    invalid_option_value: SC.invalid_option_value,
    invalid_price: SC.invalid_price,
    invalid_stock: SC.invalid_stock,
    invalid_variants: SC.invalid_variants,
    item_not_editable: SC.item_not_editable,
    item_not_found: SC.item_not_found,
    not_authenticated: SC.not_authenticated,
    options_not_for_downloads: SC.options_not_for_downloads,
    options_on_preorder: SC.options_on_preorder,
    rental_no_stock: SC.rental_no_stock,
    shop_hidden: SC.shop_hidden,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    stock_changed: SC.stock_changed,
    too_many_option_lists: SC.too_many_option_lists,
    too_many_option_values: SC.too_many_option_values,
    too_many_variants: SC.too_many_variants,
    under_18: SC.under_18,
  },
  shops_item_variants: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
  },
  shops_set_item_at_buyer: {
    account_restricted: SC.account_restricted,
    at_buyer_not_allowed: SC.at_buyer_not_allowed,
    feature_disabled: SC.feature_disabled,
    item_not_editable: SC.item_not_editable,
    item_not_found: SC.item_not_found,
    not_authenticated: SC.not_authenticated,
    shop_hidden: SC.shop_hidden,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  shops_set_item_stock: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_lead_time: SC.invalid_lead_time,
    invalid_stock: SC.invalid_stock,
    item_not_editable: SC.item_not_editable,
    item_not_found: SC.item_not_found,
    not_authenticated: SC.not_authenticated,
    service_no_stock: SC.service_no_stock,
    rental_no_stock: SC.rental_no_stock,
    stock_changed: SC.stock_changed,
    shop_hidden: SC.shop_hidden,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  shops_shop_faqs: {},
  shops_shop_special: {},
  shops_shop_policies: {},
  shops_shop_items: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
  },
  shops_update_item: {
    account_restricted: SC.account_restricted,
    description_too_long: SC.description_too_long,
    feature_disabled: SC.feature_disabled,
    downloads_not_open: SC.downloads_not_open,
    digital_no_stock: SC.digital_no_stock,
    invalid_kind: SC.invalid_kind,
    invalid_lead_time: SC.invalid_lead_time,
    invalid_price: SC.invalid_price,
    invalid_stock: SC.invalid_stock,
    invalid_subtype: SC.invalid_subtype,
    invalid_title: SC.invalid_title,
    item_not_editable: SC.item_not_editable,
    item_not_found: SC.item_not_found,
    not_authenticated: SC.not_authenticated,
    options_not_for_downloads: SC.options_not_for_downloads,

    service_no_stock: SC.service_no_stock,
    rental_no_stock: SC.rental_no_stock,
    stock_changed: SC.stock_changed,
    shop_hidden: SC.shop_hidden,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  shops_my_taken_down_items: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
  },
  shops_item_open_orders: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
  },
  shops_relist_item: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    item_not_editable: SC.item_not_editable,
    item_not_found: SC.item_not_found,
    not_authenticated: SC.not_authenticated,
    shop_hidden: SC.shop_hidden,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  shops_withdraw_item: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    item_not_editable: SC.item_not_editable,
    item_not_found: SC.item_not_found,
    not_authenticated: SC.not_authenticated,
  },
  shops_attach_photo: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_photo_kind: SC.invalid_photo_kind,
    not_authenticated: SC.not_authenticated,
    photo_already_attached: SC.photo_already_attached,
    photo_not_uploaded: SC.photo_not_uploaded,
    shop_hidden: SC.shop_hidden,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    too_many_photos: SC.too_many_photos,
    under_18: SC.under_18,
  },
  shops_browse: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
  },
  shops_close_my_shop: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    shop_has_open_orders: SC.shop_has_open_orders,
    shop_has_unsettled_orders: SC.shop_has_unsettled_orders,
    shop_hidden: SC.shop_hidden,
    shop_not_found: SC.shop_not_found,
  },
  shops_get_shop: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
  },
  shops_my_shop_id: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
  },
  shops_own_shop_id: {
    not_authenticated: SC.not_authenticated,
  },
  shops_remove_photo: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    photo_not_found: SC.photo_not_found,
  },
  shops_save_my_shop: {
    about_too_long: SC.about_too_long,
    account_restricted: SC.account_restricted,
    area_looks_like_address: SC.area_looks_like_address,
    feature_disabled: SC.feature_disabled,
    invalid_area: SC.invalid_area,
    invalid_category: SC.invalid_category,
    invalid_location: SC.invalid_location,
    invalid_name: SC.invalid_name,
    invalid_parishes: SC.invalid_parishes,
    invalid_sos_number: SC.invalid_sos_number,
    not_authenticated: SC.not_authenticated,
    offers_required: SC.offers_required,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  // SHO-048 (20261206204014): shops_save_my_shop + shops_set_hours + shops_set_custom_orders in one call; their refusals.
  shops_save_my_shop_all: {
    about_too_long: SC.about_too_long,
    account_restricted: SC.account_restricted,
    area_looks_like_address: SC.area_looks_like_address,
    deposit_orders_closed: SC.deposit_orders_closed,
    feature_disabled: SC.feature_disabled,
    invalid_area: SC.invalid_area,
    invalid_category: SC.invalid_category,
    invalid_custom_orders: SC.invalid_custom_orders,
    invalid_hours: SC.invalid_hours,
    invalid_location: SC.invalid_location,
    invalid_name: SC.invalid_name,
    invalid_parishes: SC.invalid_parishes,
    invalid_sos_number: SC.invalid_sos_number,
    not_authenticated: SC.not_authenticated,
    offers_required: SC.offers_required,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  shops_set_follow: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_follow: SC.invalid_follow,
    not_authenticated: SC.not_authenticated,
    own_shop: SC.own_shop,
    shop_not_found: SC.shop_not_found,
  },
  shops_set_hours: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_hours: SC.invalid_hours,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  shops_remove_my_special: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    shop_hidden: SC.shop_hidden,
    shop_not_found: SC.shop_not_found,
  },
  shops_set_my_faqs: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_faqs: SC.invalid_faqs,
    not_authenticated: SC.not_authenticated,
    shop_hidden: SC.shop_hidden,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  shops_set_my_special: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_special: SC.invalid_special,
    invalid_special_dates: SC.invalid_special_dates,
    not_authenticated: SC.not_authenticated,
    shop_hidden: SC.shop_hidden,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  shops_set_paused: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_paused: SC.invalid_paused,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
  },
  // M1 (20261018164442): the two order RPCs the screens call directly; the
  // others run inside shop-checkout and come back as its codes.
  shops_order_terms: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
  },
  shops_save_my_pickup_address: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_pickup_address: SC.invalid_pickup_address,
    not_authenticated: SC.not_authenticated,
    pickup_address_not_in_louisiana: SC.pickup_address_not_in_louisiana,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  // Q1952 (20261110195956): the shop sends a food permit or inflatable registration for "Permit on file".
  shops_submit_permit: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_permit_document: "Upload a clear photo or PDF of the permit, then send it again.",
    invalid_permit_expiry: "Enter the date the permit expires. It can't be in the past or more than 5 years away.",
    invalid_permit_kind: "Choose a food permit or an inflatable registration.",
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  shops_my_permits: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
  },
  shops_my_pickup_address_problem: {
    feature_disabled: SC.feature_disabled,
  },
  shops_set_cancel_policy: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_cancel_policy: SC.invalid_cancel_policy,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  // 20261019015018: what an early ready tap does to free cancel (the shop's choice).
  shops_set_ready_tap_cancel: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_ready_tap_cancel: SC.invalid_ready_tap_cancel,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  // Custom orders (20261106202917): a buyer's ask (ShopCustomRequestSheet).
  shops_send_custom_request: {
    account_restricted: SC.account_restricted,
    custom_orders_off: SC.custom_orders_off,
    feature_disabled: SC.feature_disabled,
    invalid_description: SC.invalid_description,
    invalid_wanted_date: SC.invalid_wanted_date,
    not_authenticated: SC.not_authenticated,
    own_shop: SC.own_shop,
    shop_not_found: SC.shop_not_found,
    shop_paused: SC.shop_paused,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    too_many_custom_requests: SC.too_many_custom_requests,
    under_18: SC.under_18_to_order,
  },
  // Custom orders (20261106205852): the shop's price (ShopCustomQuoteForm).
  shops_quote_custom_request: {
    account_restricted: SC.account_restricted,
    attestation_incomplete: SC.attestation_incomplete,
    cottage_cap_reached: SC.cottage_cap_reached,
    cottage_confirmation_required: SC.cottage_confirmation_required,
    custom_orders_off: SC.custom_orders_off_shop,
    custom_orders_need_setup: SC.custom_orders_need_setup,
    feature_disabled: SC.feature_disabled,
    invalid_note: SC.invalid_note,
    invalid_price: SC.invalid_price,
    invalid_ready_from: SC.invalid_ready_from,
    invalid_subtype: SC.invalid_subtype,
    not_authenticated: SC.not_authenticated,
    request_not_found: SC.request_not_found,
    request_not_open: SC.request_not_open,
    shop_hidden: SC.shop_hidden,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  // Custom orders (20261106202917): each side's list of requests (ShopCustomRequestsList).
  shops_my_custom_requests: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
  },
  // Custom orders (20261106202917): the shop's setting.
  shops_set_custom_orders: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_custom_orders: SC.invalid_custom_orders,
    deposit_orders_closed: SC.deposit_orders_closed,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  // M2 (20261018211820): the handover and the shop's handover choice.
  // Delivery (20261106180902): the shop's own delivery offer, and one order's drop-off address.
  shops_set_delivery: {
    // Reached through shops_assert_owner_eligible.
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_delivery: SC.invalid_delivery,
    invalid_delivery_fee: SC.invalid_delivery_fee,
    invalid_delivery_radius: SC.invalid_delivery_radius,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
  },
  shops_order_delivery_address: {
    not_authenticated: SC.not_authenticated,
  },
  // SHO-246: the town (and miles) of a held order, for its shop (20261216120500).
  shops_held_order_where: {
    not_authenticated: SC.not_authenticated,
  },
  // The order's Helpr task, for the shop owner or the buyer (20261107164311).
  shops_order_helpr_task: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    order_not_found: SC.order_not_found,
  },
  // The shop reports "the Helpr didn't come" (20261106211136).
  shop_report_helpr_no_show: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    order_not_found: SC.order_not_found,
    not_a_helpr_delivery: SC.not_a_helpr_delivery,
    problem_open: SC.problem_open,
    no_helpr_booked: SC.no_helpr_booked,
    already_handed_over: SC.already_handed_over,
    too_early: SC.too_early,
  },
  // Helpr delivery (20261106194913): the shop turns it on (needs a looked-up pickup point) or off.
  // SHO-093 (20261216191530): a read that raises nothing of its own (a STABLE sql function); no shop words.
  shops_helpr_delivery_ready: {},
  shops_set_helpr_delivery: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_choice: SC.invalid_choice,
    not_authenticated: SC.not_authenticated,
    pickup_point_missing: SC.pickup_point_missing,
    shop_not_found: SC.shop_not_found,
  },
  shops_set_handover_mode: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    invalid_handover_mode: SC.invalid_handover_mode,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
    shop_strikes_blocked: SC.shop_strikes_blocked,
    under_18: SC.under_18,
  },
  shops_mark_ready: {
    account_restricted: SC.account_restricted,
    not_authenticated: SC.not_authenticated,
    order_not_charged_yet: SC.order_not_charged_yet,
    order_not_found: SC.order_not_found,
    photo_not_uploaded: SC.photo_not_uploaded,
    problem_open: SC.problem_open,
  },
  // H5 (20261105182903): the shop says it handed the order over; the buyer has 48 hours.
  shops_mark_handed_over: {
    account_restricted: SC.account_restricted,
    helpr_delivers_handover: SC.helpr_delivers_handover,
    not_authenticated: SC.not_authenticated,
    not_ready_date_yet: SC.not_ready_date_yet,
    order_not_charged_yet: SC.order_not_charged_yet,
    order_not_found: SC.order_not_found,
    porch_uses_photo: SC.porch_uses_photo,
    problem_open: SC.problem_open,
  },
  shops_confirm_pickup: {
    account_restricted: SC.account_restricted,
    digital_no_pickup: SC.digital_no_pickup,
    invalid_method: SC.invalid_method,
    // declutter_consume_fee_debt's guard (a NULL seller): an accepted order always keeps its seller.
    invalid_payout: SC.order_finish_failed,
    not_authenticated: SC.not_authenticated,
    order_not_charged_yet: SC.order_not_charged_yet,
    order_not_found: SC.order_not_found,
    problem_open: SC.problem_open,
    // A download's 'buyer' finish is refused first (digital_no_pickup), so the 72-hour check never answers here.
    too_soon: SC.digital_no_pickup,
    // S002 (20261112073633): "I got it" waits for the ready day, a ready mark or the shop's handover.
    not_ready_yet: SC.not_ready_yet,
    // SHO-251 (20261203155644): a Helpr delivery's "I got it" goes through the task (helpr_task_customer_confirm).
    // The first three show in Spanish too (shb.pickupErr.*, confirmPickup in handover.ts reads them by these words).
    delivery_not_done: SHOPS_PICKUP_DELIVERY_COPY.delivery_not_done,
    delivery_on_the_way: SHOPS_PICKUP_DELIVERY_COPY.delivery_on_the_way,
    item_going_back: SHOPS_PICKUP_DELIVERY_COPY.item_going_back,
    invalid_status: SHOPS_PICKUP_DELIVERY_COPY.invalid_status,
    // The task is found by this order and its customer is the buyer, so this is the order's own "not found".
    task_not_found: SC.order_not_found,
    // shop_delivery_refund on the collecting path: a Helpr delivery always has a price, so only an uncharged card is left.
    no_delivery_fee: "Your card isn't charged yet. Try again in a few minutes.",
  },
  // SHO-255 (20261209061500): the shop's side of an open problem.
  shops_add_problem_side: {
    account_restricted: SC.account_restricted,
    not_authenticated: SC.not_authenticated,
    order_not_found: SC.order_not_found,
    note_required: SC.side_note_required,
    photo_not_uploaded: SC.photo_not_uploaded,
    problem_not_open: SC.problem_not_open,
  },
  // SHO-255 (20261209061500): the buyer takes the report back, then it runs their own "I got it" (shops_confirm_pickup),
  // so every refusal of that tap reaches here too, with the same words.
  shops_withdraw_problem: {
    account_restricted: SC.account_restricted,
    digital_no_pickup: SC.digital_no_pickup,
    invalid_method: SC.invalid_method,
    invalid_payout: SC.order_finish_failed,
    not_authenticated: SC.not_authenticated,
    order_not_charged_yet: SC.order_not_charged_yet,
    order_not_found: SC.order_not_found,
    problem_open: SC.problem_open,
    too_soon: SC.digital_no_pickup,
    not_ready_yet: SC.not_ready_yet,
    // delivery_not_done, delivery_on_the_way, item_going_back, invalid_status: the Helpr delivery's own words.
    ...SHOPS_PICKUP_DELIVERY_COPY,
    task_not_found: SC.order_not_found,
    no_delivery_fee: "Your card isn't charged yet. Try again in a few minutes.",
    problem_not_open: SC.problem_not_open,
    problem_not_yours: SC.problem_not_yours,
  },
  // M3 (20261019071055): what a buyer's cancel would do now (read only).
  shops_order_cancel_quote: {
    not_authenticated: SC.not_authenticated,
    order_not_found: SC.order_not_found,
  },
  // SHO-300 / SHO-364: the buyer's "I was there" on a reported no-show.
  shops_contest_no_show: {
    account_restricted: SC.account_restricted,
    invalid_note: "Say what happened, in under 400 characters.",
    no_show_answer_closed: SC.no_show_answer_closed,
    not_authenticated: SC.not_authenticated,
    order_not_found: SC.order_not_found,
    order_not_open: SC.order_not_open,
    photo_not_uploaded: SC.photo_not_uploaded,
    withdrawn_report: SC.withdrawn_report,
  },
  // SHO-263: "Something's wrong" in the 24 hours after "I got it".
  shops_report_problem_after_handover: {
    account_restricted: SC.account_restricted,
    invalid_note: "Say what happened, in under 500 characters.",
    not_authenticated: SC.not_authenticated,
    order_not_found: SC.order_not_found,
    order_not_open: SC.order_not_open,
    photo_not_uploaded: SC.photo_not_uploaded,
    problem_window_closed: SC.problem_window_closed,
    withdrawn_report: SC.withdrawn_report,
  },
  shops_report_not_received: {
    account_restricted: SC.account_restricted,
    invalid_note: "Say what happened, in under 500 characters.",
    not_authenticated: SC.not_authenticated,
    order_not_found: SC.order_not_found,
    order_not_open: "You can report an order from its ready date until you tap \"I got it\" or it finishes on its own.",
    // S018 (20261112090512): the optional photo is not the caller's own upload for this order.
    photo_not_uploaded: SC.photo_not_uploaded,
    // SHO-255 review (20261209091011): the buyer took a report back on this order.
    withdrawn_report: SC.withdrawn_report,
  },
  // SSH-02 (20261228134634): the buyer has the order and something is wrong with it, while the 48 hours run.
  shops_report_wrong: {
    account_restricted: SC.account_restricted,
    invalid_note: "Say what happened, in under 500 characters.",
    not_authenticated: SC.not_authenticated,
    order_not_found: SC.order_not_found,
    order_not_open: "The time to report a problem here is over. Contact support and we will help.",
    photo_not_uploaded: SC.photo_not_uploaded,
    withdrawn_report: SC.withdrawn_report,
  },
  // Preorders (20261108184654): the shop's settings and its one date push, and the product page's read.
  shops_set_item_preorder: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    item_not_found: SC.item_not_found,
    not_authenticated: SC.not_authenticated,
    preorder_cap: SC.preorder_cap,
    preorder_goal_by: SC.preorder_goal_by,
    preorder_goal: SC.preorder_goal,
    preorder_kind: SC.preorder_kind,
    preorder_options: SC.preorder_options,
    preorder_ready_by: SC.preorder_ready_by,
    preorder_running: SC.preorder_running,
    preorder_stock: SC.preorder_stock,
  },
  shops_push_preorder_date: {
    account_restricted: SC.account_restricted,
    feature_disabled: SC.feature_disabled,
    item_not_found: SC.item_not_found,
    not_a_preorder: SC.not_a_preorder,
    not_authenticated: SC.not_authenticated,
    preorder_already_moved: SC.preorder_already_moved,
    preorder_push_range: SC.preorder_push_range,
    preorder_too_late: SC.preorder_too_late,
  },
  shops_item_preorders: {
    feature_disabled: SC.feature_disabled,
    not_authenticated: SC.not_authenticated,
    shop_not_found: SC.shop_not_found,
  },
} as const;

export type ShopsRpc = keyof typeof SHOPS_RPC_ERROR_COPY;

/**
 * The shops_* twin of lifecycleErrors' rpcErrorMessage, with the same name so
 * the coverage check's call-site rule (every .rpc("shops_x") reads its copy
 * through rpcErrorMessage) holds unchanged: the first code of the RPC's table
 * that appears as a whole word in the error message, mapped to its words.
 */
export function rpcErrorMessage(rpc: ShopsRpc, error: unknown): string | null {
  const m = typeof error === "string" ? error : (error as { message?: unknown } | null)?.message;
  const raw = typeof m === "string" ? m : "";
  if (!raw) return null;
  const table = SHOPS_RPC_ERROR_COPY[rpc] as Record<string, string>;
  for (const code of Object.keys(table)) {
    if (new RegExp(`(^|[^a-z0-9_])${code}($|[^a-z0-9_])`).test(raw)) return table[code];
  }
  return null;
}
