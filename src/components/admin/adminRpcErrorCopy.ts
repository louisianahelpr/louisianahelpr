/**
 * WORDS FOR THE CODES ADMIN-ONLY RPCs RAISE — the admin console's half of
 * RPC_ERROR_COPY (src/lib/lifecycleErrors.ts).
 *
 * An RPC belongs here when its definition refuses anyone without the admin role
 * (`has_role(..., 'admin')`); src/test/rpcErrorCopyCoverage.test.ts derives that
 * set from the migrations and fails if one of them is mapped in the shared
 * table instead, or if an RPC here is not admin-gated. The split is for bytes:
 * the shared table rides in a chunk every signed-in first screen downloads, and
 * this one is imported statically only by src/components/admin/ (lazy chunks)
 * and fetched on demand everywhere else (loadAdminRpcErrorCopy).
 *
 * It lives under src/components/admin/, not src/lib/, on purpose: a src/lib
 * module that two chunks import is captured into the signed-in-shared chunk
 * (vite.config.ts codeSplitting), which would put it straight back on every
 * signed-in first screen.
 *
 * Same rules as the shared table: per RPC, every code the RPC raises, plain
 * words, never addressed to one role. `rpcErrorMessage` here reads BOTH
 * tables, so an admin file imports it from this module only; the coverage
 * guard counts reads by that name.
 */
import { DECLUTTER_ERROR_COPY as DC } from "@/lib/declutter/errors";
import { RENTALS_ERROR_COPY as RC } from "@/lib/rentals/errorCopy";
import { codeNamedIn, type MappedRpc } from "@/lib/lifecycleErrors";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";

const SPONSOR_NA = "Only an admin can manage 25 Days sponsors.";
const SPONSOR_FD = "The 25 Days page is switched off. Turn on sponsor_25days in Admin, Settings, Hidden Feature Switches (Testers is enough to set up).";

export const ADMIN_RPC_ERROR_COPY = {
  // OwnerAlertsCard: Mark Handled on an app problem (ADM-07, 20261228093311).
  admin_alert_handled: {
    admin_only: "Only admins can clear an app problem.",
  },
  // CrewDecision (Disputes): each Helpr's share, paid or sent back (JWO-23, 20261228154153).
  rpc_decide_crew_dispute: {
    crew_decision_member_left_out: "Choose Pay or Refund for every Helpr on this crew. Nothing was decided.",
    crew_dispute_all_refunded: "Every share goes back, so this is a full refund. Use Quick: Refund Poster.",
    crew_dispute_unknown_member: "This crew changed while you were deciding. Check it again.",
    crew_dispute_no_members: "Nobody is on this crew. Use Quick: Refund Poster.",
    crew_dispute_member_already_paid: "The poster already confirmed one of these parts, so that share can't be sent back. Check the crew again.",
    crew_dispute_money_moved: "Money already moved on this job, so it has to be settled by hand. Nothing was decided.",
    crew_dispute_escrow_not_held: "This job's payment is no longer held, so there is nothing to decide.",
    crew_share_not_frozen: "One Helpr has no share on file. Use Quick: Refund Poster, or settle it by hand.",
    dispute_settlement_in_progress: "This job's payment is being settled right now. Refresh in a few minutes.",
    dispute_job_not_disputed: "This dispute is no longer open. Refresh the list.",
    admin_is_party: "You are on this job, so another admin has to decide it.",
    not_a_crew_job: "This job has one Helpr. Decide it with the split.",
  },
  // UserAuditLog (admin).
  admin_reverse_violation: {
    not_authorized: "You don't have permission to reverse this.",
    violation_not_found: "That strike no longer exists — it may already have been reversed. Refresh the log.",
  },
  // AdminBanEvasionReview — Q1324 ban settlement reviews and name matches.
  admin_ban_settlement_reviews: {
    admin_only: "Only admins can see ban settlement reviews.",
  },
  admin_confirm_ban_settlement: {
    admin_only: "Only admins can confirm a ban.",
    no_open_review: "This account has no open review any more. Another admin may have decided it. Refresh the list.",
  },
  admin_resolve_ban_evasion_match: {
    admin_only: "Only admins can mark a name match checked.",
  },
  // AdminPayoutBatches — the server-side payout hold (Q764).
  admin_set_payout_hold: {
    admin_only: "Only admins can hold payouts.",
    helper_required: "Pick the Helpr whose payouts to hold.",
    reason_required: "Add a reason for the hold. Other admins see it.",
  },
  // AdminGrowthLinks: which Helpr's Book me link brought each new poster (B59, 20261030013347).
  admin_booking_sources: {
    admin_only: "Only admins can see who brings customers.",
  },
  // Shops M4 (20261019071055): the Shops orders queue.
  shops_admin_queue: {
    admin_only: "Only admins can see the Shops queue.",
  },
  // SHO-298 (20261206202338): what each refund choice sends back, shown in the Refund dialog.
  shops_admin_refund_preview: {
    admin_only: "Only admins can see refund amounts.",
    order_not_found: "This order isn't available any more. Refresh the list.",
  },
  // SHO-301 (20261222200304): the live amounts in "Refund part…".
  shops_admin_refund_part_preview: {
    admin_only: "Only admins can see refund amounts.",
    order_not_found: "This order isn't available any more. Refresh the list.",
  },
  // SHO-444 (20261207121604): Find a shop or order, and the Recent orders list.
  shops_admin_directory: {
    admin_only: "Only admins can look up shops and orders.",
  },
  shops_admin_pay_shop: {
    admin_only: "Only admins can decide a Shops order.",
    // SHO-421: never the admin's own order or strike.
    own_case: "Another admin must decide this, because it is your own order or strike.",
    invalid_note: "Add a note of up to 500 characters. Other admins see it.",
    invalid_method: "That action isn't available. Reload and try again.",
    invalid_payout: "Something went wrong paying the shop. Reload and try again.",
    order_final: "This order was already picked up and is final.",
    order_not_charged_yet: "The buyer's card isn't charged yet. Try again in a few minutes.",
    order_not_found: "This order isn't available any more. Refresh the list.",
    order_not_open: "This order is already closed. Refresh the list.",
    problem_open: "A problem is open on this order.",
    refunded_in_stripe: "This order was refunded in Stripe. Decide its held refund or payout in Payouts held for review.",
    // SHO-251 (20261203155644): paying the shop on a Helpr delivery also settles the Helpr's task.
    delivery_not_done: "The Helpr hasn't picked this order up yet, so it can't be paid this way. Refresh the list.",
    invalid_status: "The Helpr's delivery changed just now. Refresh the list.",
    delivery_made: "The Helpr already picked this order up, so the delivery price doesn't come back. Refresh the list.",
    no_delivery_fee: "This order has no charged delivery price to give back. Refresh the list.",
  },
  // Shops H2 (20261105182210): the reports queue's read of reported shops and items, and taking a reported item down.
  shops_admin_reported: {
    feature_disabled: "Shops isn't on for your account, so its reports can't be read.",
    not_admin: "Only an admin can do that.",
  },
  shops_admin_take_down_item: {
    account_restricted: "Your account is restricted, so this can't be done right now.",
    feature_disabled: "Shops isn't on for your account, so its items can't be taken down.",
    not_admin: "Only an admin can do that.",
    review_note_required: "Say why the item came down, so its owner knows what to fix.",
    review_note_too_long: "Keep the reason under 500 characters.",
    item_not_found: "This item is already down. Refresh the reports list.",
    own_item: "Another admin must act on your own item.",
    report_not_for_item: "That report is about something else. Refresh the reports list.",
  },
  // Social pages (20261203192627): the reports queue takes one or all of a shop's links off, with a reason.
  shops_admin_clear_links: {
    account_restricted: "Your account is restricted, so this can't be done right now.",
    feature_disabled: "Shops isn't on for your account, so shop links can't be removed.",
    not_admin: "Only an admin can do that.",
    invalid_link_kind: "Choose which link to remove.",
    link_reason_required: "Say why the link came off, so the owner knows what to fix.",
    shop_not_found: "This shop is gone. Refresh the reports list.",
    own_shop: "Another admin must act on your own shop.",
  },
  // SHO-391: a reported shop chat message, read with the lines around it and removed.
  shops_admin_talk_context: {
    not_admin: "Only an admin can do that.",
    account_restricted: "Your account is restricted, so this can't be done right now.",
    message_not_reported: "This message is gone, or its report is. Refresh the reports list.",
  },
  shops_admin_remove_talk_message: {
    not_admin: "Only an admin can do that.",
    account_restricted: "Your account is restricted, so this can't be done right now.",
    message_not_reported: "This message is gone, or its report is. Refresh the reports list.",
  },
  shops_admin_set_hidden: {
    account_restricted: "Your account is restricted, so this can't be done right now.",
    feature_disabled: "Shops isn't on for your account, so shops can't be hidden.",
    not_admin: "Only an admin can do that.",
    invalid_hidden: "Choose hide or show.",
    hide_reason_required: "Say why the shop is hidden, so its owner knows what to fix.",
    shop_not_found: "This shop is gone. Refresh the reports list.",
    own_shop: "Another admin must act on your own shop.",
    // S001 (20261112074135): hiding refunds every open order, so one that can't be refunded yet stops the hide.
    order_not_charged_yet: "An order at this shop is still being charged. Try again in a few minutes.",
    refunded_in_stripe: "An order at this shop was refunded in Stripe by hand. Settle it in Admin > Shops orders, then hide the shop.",
    // The lock's other codes can't answer here (the hide only locks accepted orders with problems allowed).
    order_final: "An order changed while hiding. Try again.",
    order_not_open: "An order changed while hiding. Try again.",
    order_not_found: "An order changed while hiding. Try again.",
    problem_open: "An order changed while hiding. Try again.",
    digital_not_cancellable: "An order changed while hiding. Try again.",
  },
  // Q1952 (20261110195956): the Shops paperwork queue (permits and Secretary of State numbers).
  shops_admin_paperwork: {
    account_restricted: "Your account is restricted, so this can't be done right now.",
    feature_disabled: "Shops isn't on for your account, so its paperwork can't be read.",
    not_admin: "Only an admin can do that.",
  },
  shops_admin_review_permit: {
    account_restricted: "Your account is restricted, so this can't be done right now.",
    feature_disabled: "Shops isn't on for your account, so permits can't be checked.",
    not_admin: "Only an admin can do that.",
    invalid_decision: "Choose Approve or Turn down.",
    reject_reason_required: "Say why the permit can't be checked, so the shop knows what to send.",
    permit_not_found: "This permit is gone. Refresh the list.",
    own_shop: "Another admin must act on your own shop.",
    permit_already_reviewed: "This permit was already checked. Refresh the list.",
    // SHO-426 (20261204072233): an expired permit can't be approved.
    permit_expired: "This permit has already expired. Turn it down so the shop sends the new one.",
  },
  shops_admin_check_registration: {
    account_restricted: "Your account is restricted, so this can't be done right now.",
    feature_disabled: "Shops isn't on for your account, so registrations can't be checked.",
    not_admin: "Only an admin can do that.",
    shop_not_found: "This shop is gone or no longer has a number. Refresh the list.",
    own_shop: "Another admin must act on your own shop.",
  },
  shops_admin_remove_strike: {
    admin_only: "Only admins can remove a Shops strike.",
    // SHO-421: never the admin's own order or strike.
    own_case: "Another admin must decide this, because it is your own order or strike.",
    invalid_note: "Add a note of up to 500 characters. Other admins see it.",
    strike_not_found: "That strike was already removed or has ended. Refresh the list.",
  },
  shops_admin_give_strike: {
    admin_only: "Only admins can give a Shops strike.",
    // SHO-421: never the admin's own order or strike.
    own_case: "Another admin must decide this, because it is your own order or strike.",
    invalid_note: "Add a note of up to 500 characters. Other admins see it.",
    invalid_side: "Pick the buyer or the shop.",
    member_gone: "That member's account is gone, so there is nobody to give a strike to.",
    order_not_found: "This order isn't available any more. Refresh the list.",
    strike_exists: "That side already has a strike for this order.",
  },
  admin_deny_payout_hold: {
    admin_only: "Only admins can deny a payout.",
    no_payout_hold: "This Helpr is no longer on hold. Another admin may have released it, so refresh the queue.",
    reason_required: "Add a reason for the denial.",
  },
  admin_release_payout_hold: {
    admin_only: "Only admins can release a payout hold.",
    // Q1415 (d): the review decides the money; a hold release cannot pre-empt it.
    ban_review_open: "This Helpr is under an open ban review, so their payouts stay held until it's decided. Lifting the review in the Ban review queue releases the hold; confirming the ban keeps it.",
  },
  // Admin home → App sign-ins this week card (owner 2026-11-20, 20261120150247).
  admin_app_signins_week: {
    admin_only: "Only admins can see app sign-ins.",
  },
  // AdminAnalytics → Sign-up leads card (Q1587, 20261012030524).
  admin_list_signup_leads: {
    admin_only: "Only admins can see sign-up leads.",
  },
  // The "Louisiana Helpr Team" thread (20261011161100): the admin's message
  // (AdminMessageUserDialog, and a reply typed in the thread, sendHandlers.ts).
  admin_send_team_message: {
    admin_only: "Only admins can send this. Check your admin role.",
    cannot_message_self: "You can't message your own account.",
    empty_message: "Write a message first.",
    message_too_long: "That message is too long. Messages are limited to 4,000 characters.",
    user_not_found: "That account no longer exists.",
  },
  // Hidden feature switches (20261012031120): Admin -> Settings card.
  admin_list_feature_switches: {
    not_authorized: "Only admins can see the feature switches. Check your admin role.",
  },
  admin_set_feature_switch: {
    invalid_audience: "That isn't a switch setting. Choose Off, Testers only or Everyone.",
    not_authorized: "Only admins can change a feature switch. Check your admin role.",
    unknown_switch: "That switch no longer exists. Refresh the list.",
  },
  // AdminDisputes — closing a decided dispute whose job has no payment on file
  // (Q235, 20260923205812). Admin-facing.
  rpc_settle_dispute_without_payment: {
    settle_note_required: "Write why there's no payment to move. It's the only record of this close.",
    dispute_not_decided: "This dispute hasn't been decided yet, so there's no settlement to close.",
    dispute_already_settled: "This dispute's settlement is already closed. Refresh to see it.",
    dispute_settlement_in_progress: "A settlement run holds this dispute right now. Refresh in a few minutes.",
    dispute_has_payment: "This job has a payment on file, so the split has to move it. Use Retry settlement.",
    // 20260924013122: payment_status says money moved, or a transfer / refund /
    // restored gift exists for the job.
    dispute_payment_not_unfunded: "This job's payment record says money moved, so it can't be closed as unpaid. Reconcile it against Stripe.",
    dispute_money_moved: "A transfer, refund or restored gift exists for this job, so it can't be closed as unpaid. Reconcile it against Stripe.",
    admin_is_party: "You're a party to this job, so another admin has to close its settlement.",
  },
  // AdminDisputes — closing a decided dispute on a Stripe TEST-mode payment
  // between test accounts as a test (Q1769, 20261015061949). Admin-facing.
  rpc_close_test_mode_dispute: {
    settle_note_required: "Write how you know this was a test. It's the only record of this close.",
    dispute_not_decided: "This dispute hasn't been decided yet, so there's no settlement to close.",
    dispute_already_settled: "This dispute's settlement is already closed. Refresh to see it.",
    dispute_crew_fanout: "A crew decision is settled by the payout run, so it can't be closed here.",
    dispute_settlement_in_progress: "A settlement run holds this dispute right now. Refresh in a few minutes.",
    dispute_not_test_mode: "This job wasn't paid in Stripe test mode, so it's a real dispute. Use Retry settlement.",
    dispute_not_test_accounts: "A real account is on this job, so it's a real dispute. Only a job between test accounts can be closed as a test.",
    dispute_has_live_gift: "A gift card paid toward this job, and gift cards are real money. Use Retry settlement.",
    dispute_payment_settled: "This job's payment record says it was already settled, so there's nothing to close. Refresh to see it.",
    dispute_money_moved: "Test-mode refund or transfer records exist for this job. Press Clear test-mode records and re-open first.",
    admin_is_party: "You're a party to this job, so another admin has to close its settlement.",
  },
  // AdminJobs — an admin ends a recurring series as the platform (Q417 (c),
  // rpc_admin_end_recurring_series, 20261012194707). Admin-facing.
  rpc_admin_end_recurring_series: {
    end_series_needs_reason: "Write why the platform is ending this series (10 characters or more). It goes in the audit log.",
    job_not_found: "This job no longer exists. Refresh and check.",
    admin_is_party: "You're a party to this series, so another admin has to end it.",
    not_a_series: "This job isn't part of a recurring series, so there's no series to end.",
  },
  // Declutter (DECLUTTER_ERROR_COPY, src/lib/declutter/errors.ts), slice 4 (20261015042253).
  // Q2425 safe meetup spots (20261027204500).
  admin_declutter_save_meetup_spot: {
    admin_only: "Only an admin can add or edit meetup spots.",
    meetup_spot_invalid: "Fill in the parish, name and address, pick a type, and put the map point in Louisiana.",
    meetup_spot_not_found: "That spot no longer exists. Refresh the list.",
  },
  // Q1928 gap 1 (20261102065446): a member's open Declutter amounts owed, and clearing one.
  declutter_admin_fee_debts: {
    admin_only: "Only an admin can see what a member owes.",
  },
  declutter_admin_waive_fee_debt: {
    admin_only: "Only an admin can clear an amount owed.",
    debt_not_found: "That amount no longer exists. Refresh the list.",
    invalid_note: "Say why you're clearing it, in under 500 characters.",
    nothing_owed: "This amount was already paid back from a payout. Refresh the list.",
  },
  // Shipping claims sent by hand and return labels (20261103210119, 20261103214253, 20261103212046).
  declutter_admin_ship_claims_due: {
    admin_only: "Only an admin can see the shipping claims to send.",
    feature_disabled: DC.feature_disabled,
  },
  declutter_admin_record_ship_claim: {
    admin_only: "Only an admin can record a shipping claim.",
    feature_disabled: DC.feature_disabled,
    invalid_claim_ref: "Enter the claim number from EasyPost or the carrier.",
    invalid_note: "Say what the claim was for, in under 500 characters.",
    invalid_amount: "Enter the amount the claim paid, above $0.",
    claim_ref_used: "This claim number is already recorded on another order or amount.",
    not_a_shipped_order: "A shipping claim is only for an order that was shipped.",
    order_not_refunded: "Record a claim after the order is refunded as lost or broken in the mail.",
    claim_too_large: "Claims on this order can't add up to more than the buyer paid.",
    item_not_found: "There's no order with that id. Check the order id.",
  },
  declutter_admin_mark_ship_claim_sent: {
    admin_only: "Only an admin can mark a claim sent.",
    feature_disabled: DC.feature_disabled,
    invalid_sent_ref: "Say how you sent it: the transfer id or check number.",
    claim_not_found: "That claim no longer exists. Refresh the list.",
    claim_already_sent: "This claim was already marked sent with another reference.",
    nothing_due: "This claim paid only what the seller owed; nothing is due to them.",
  },
  declutter_admin_request_return_label: {
    admin_only: "Only an admin can ask for a return label.",
    feature_disabled: DC.feature_disabled,
    invalid_note: "Say why the item should come back, in under 500 characters.",
    not_a_shipped_order: "A return label is only for an order that was shipped.",
    return_not_allowed: "A return label is only for an order refunded as damaged or not as described.",
    not_delivered: "The package was never delivered, so there is nothing to send back.",
    // OWN-10 live (20261211212901): return_label_test_only is retired; a label with no known mode is refused instead.
    return_label_unknown_mode: "The outbound label has no known mode. Arrange this return by hand.",
    item_not_found: "There's no order with that id. Check the order id.",
  },
  // Q2428 partner charities (20261027222743).
  admin_declutter_save_donation_partner: {
    admin_only: "Only an admin can add or edit partner charities.",
    donation_partner_invalid: "Fill in the parish, name and address, and put the map point in Louisiana.",
    donation_partner_not_found: "That partner no longer exists. Refresh the list.",
  },
  declutter_admin_decide_problem: {
    refund_payment_unknown: DC.refund_payment_unknown,
    account_restricted: DC.account_restricted,
    already_paid_out: DC.already_paid_out,
    already_refunded: DC.already_refunded,
    delivery_decision_needed: DC.delivery_decision_needed,
    delivery_not_done: DC.delivery_not_done,
    false_report_mismatch: DC.false_report_mismatch,
    invalid_amount: DC.invalid_amount,
    invalid_decision: DC.invalid_decision,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_reason: DC.invalid_reason,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    no_delivery_fee: DC.no_delivery_fee,
    not_authorized: DC.not_authorized,
    order_not_handed_over: DC.order_not_handed_over,
    order_not_paid: DC.order_not_paid,
    // D2-14 (20261029231235).
    part_refund_after_handover_only: DC.part_refund_after_handover_only,
    part_refund_unavailable: DC.part_refund_unavailable,
    // LEAD-ADMIN-HELPR-FAULT (20261101000817).
    helpr_fault_not_possible: DC.helpr_fault_not_possible,
    payout_already_sent: DC.payout_already_sent,
    payout_missing: DC.payout_missing,
    problem_already_decided: DC.problem_already_decided,
    problem_not_found: DC.problem_not_found,
    problem_open: DC.problem_open,
    refund_amount_unknown: DC.refund_amount_unknown,
  },
  declutter_admin_decide_stuck_delivery: {
    refund_payment_unknown: DC.refund_payment_unknown,
    // BUY-36 (20261031231150): reached through the steps it runs (the close, the confirm, the debt take, the lock).
    already_paid_out: DC.already_paid_out,
    delivery_not_done: DC.delivery_not_done,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    order_not_paid: DC.order_not_paid,
    problem_open: DC.problem_open,
    refund_amount_unknown: DC.refund_amount_unknown,
    account_restricted: DC.account_restricted,
    invalid_decision: DC.invalid_decision,
    not_a_delivery_in_transit: DC.not_a_delivery_in_transit,
    not_authorized: DC.not_authorized,
    problem_already_decided: DC.problem_already_decided,
    problem_not_found: DC.problem_not_found,
  },
  // JOB-562 (fix queue 12-03 Q1-01, 20261206143054): Admin > Jobs Remove Job / Manual Override > Cancel. The same words
  // as the jp.adminCancel* dictionary lines adminCancelJob shows in the admin's language (enJobPoster / esJobPoster).
  admin_cancel_job: {
    use_refund_poster: "This job's money has been paid or is about to be, so it can't be cancelled here. Use Refund Poster.",
    job_changed: "Someone changed this job while you were looking, so it wasn't cancelled. Reload the list to see where it is now.",
    already_cancelled: "This job is already cancelled. Reload the list.",
    job_not_found: "That job isn't there anymore. Reload the list.",
    reason_required: "Say why first. It goes to the poster.",
    admin_is_party: "You're part of this job, so another admin has to cancel it. Nothing was changed.",
    decide_in_disputes: "This job is in a dispute. Decide it in Disputes.",
  },
  // JOB-572 (20261217110030): Admin > Jobs Mark Resolved / Re-open on a flagged job.
  admin_set_job_flag_review: {
    admin_only: "Only an admin can review job flags.",
    job_not_found: "That job isn't there anymore. Reload the list.",
  },
  // JOB-577 (20261217110810): Admin > Payouts, Job payout holds.
  admin_job_payout_holds: { admin_only: "Only an admin can see job payout holds." },
  admin_release_job_payout_hold: { admin_only: "Only an admin can release a job payout hold." },
  // JOB-579 (20261217110800): User detail > Actions, Lift restriction.
  admin_lift_helper_restriction: {
    admin_only: "Only an admin can lift a restriction.",
    restriction_not_found: "This account has no active restriction. It may have just ended. Reload.",
  },
  // DEC-492 (20261215195441): strike appeals and removing a Declutter strike.
  declutter_admin_strike_appeals: { not_admin: DC.not_admin },
  declutter_admin_member_strikes: { not_admin: DC.not_admin },
  declutter_admin_decide_strike_appeal: {
    not_admin: DC.not_admin,
    account_restricted: DC.account_restricted,
    invalid_decision: "Choose keep or remove.",
    note_required: "Say why, in under 1,000 characters. The member reads it.",
    strike_not_found: "That appeal no longer exists. Refresh the list.",
    not_authorized: "This is your own strike, so another admin has to decide it. Nothing was changed.",
    appeal_already_decided: "Another admin already decided this appeal. Refresh the list.",
  },
  declutter_admin_remove_strike: {
    not_admin: DC.not_admin,
    account_restricted: DC.account_restricted,
    note_required: "Say why, in under 1,000 characters. The member reads it.",
    strike_not_found: "That strike no longer exists. Refresh the list.",
    not_authorized: "This is your own strike, so another admin has to remove it. Nothing was changed.",
  },
  // DEC-569 (fix queue 12-03 Q1-05, 20261207102543): Admin > Declutter "Sales waiting on a check".
  declutter_admin_flagged_sales: { not_admin: DC.not_admin },
  declutter_admin_flagged_sale_looks_fine: {
    not_admin: DC.not_admin,
    account_restricted: DC.account_restricted,
    item_not_found: DC.item_not_found,
    not_authorized: "You're part of this sale, so another admin has to decide it. Nothing was changed.",
    problem_open: "This order has an open problem. Decide it in Problems.",
    // Reached through admin_release_payout_hold, when this was the seller's last sale waiting on a check.
    admin_only: "Only admins can release a payout hold.",
    ban_review_open: "This seller is under an open ban review, so their payouts stay held until it's decided. Nothing was changed. Decide the review in the Ban review queue first.",
  },
  declutter_admin_flagged_sale_to_problem: {
    not_admin: DC.not_admin,
    account_restricted: DC.account_restricted,
    item_not_found: DC.item_not_found,
    not_authorized: "You're part of this sale, so another admin has to decide it. Nothing was changed.",
    not_waiting: "This sale isn't waiting on a check anymore. Refresh the list.",
  },
  // FTUD-61/62/63 (20261212024256): tracking and managers on admin screens, the Shipping trouble list, claimable orders.
  declutter_admin_order_extras: { not_admin: DC.not_admin },
  declutter_admin_shipping_trouble: { not_admin: DC.not_admin },
  declutter_admin_claimable_orders: { not_admin: DC.not_admin },
  declutter_admin_member_managers: { not_admin: DC.not_admin },
  declutter_admin_end_manager_grant: {
    not_admin: DC.not_admin,
    account_restricted: DC.account_restricted,
    invalid_note: "Say why you're ending it first, in under 500 characters.",
    not_found: "That manager arrangement is gone. Refresh the page.",
    not_authorized: "You're one of the two people in this, so another admin has to end it. Nothing was changed.",
  },
  // DEC-570 (fix queue 12-03 Q1-05, 20261207103238): Admin > Declutter "Find an order".
  declutter_admin_orders: { not_admin: DC.not_admin },
  // DEC-204 (fix queue Q4-02, 20261207034903): "Send it to another Helpr" after a Helpr's "the seller wasn't there".
  declutter_admin_redeliver_problem: {
    account_restricted: DC.account_restricted,
    invalid_decision: "Choose the seller's fault or nobody's. A strike needs the seller's fault.",
    not_authorized: DC.not_authorized,
    problem_already_decided: DC.problem_already_decided,
    problem_not_found: DC.problem_not_found,
    redeliver_not_possible: "Only a Helpr's \"the seller wasn't there\" report, on a paid delivery not picked up yet, can go to another Helpr.",
    too_late_to_redeliver: "The pickup deadline is too close for another Helpr. Refund the buyer instead.",
    // Reached through the steps it runs (the lock, the strike, the in-place task reopen).
    task_not_active: "This delivery changed while you were deciding. Refresh the list.",
    item_not_found: DC.item_not_found,
  },
  declutter_admin_decide_delivery_damage: {
    refund_payment_unknown: DC.refund_payment_unknown,
    account_restricted: DC.account_restricted,
    delivery_not_done: DC.delivery_not_done,
    invalid_method: DC.invalid_method,
    invalid_payout: DC.invalid_payout,
    invalid_status: DC.invalid_status,
    item_not_found: DC.item_not_found,
    no_delivery_fee: DC.no_delivery_fee,
    not_a_delivery_in_transit: DC.not_a_delivery_in_transit,
    not_authorized: DC.not_authorized,
    order_not_paid: DC.order_not_paid,
    problem_already_decided: DC.problem_already_decided,
    problem_not_found: DC.problem_not_found,
    problem_open: DC.problem_open,
    refund_amount_unknown: DC.refund_amount_unknown,
  },
  // Declutter's admin queue (row 33, B8): DeclutterReviewCard via src/lib/declutter/api.ts.
  declutter_admin_pending_items: {
    feature_disabled: DC.feature_disabled,
    not_admin: DC.not_admin,
  },
  // The admin problem card's one read (A2-13): DeclutterProblemsCard via src/lib/declutter/handover.ts.
  declutter_admin_open_problems: { not_admin: DC.not_admin },
  // DEC-160 (fix queue 12-03 Q1-06 review): Admin > Declutter "Waiting orders" (DeclutterWaitingOrdersCard via src/lib/declutter/adminProblemCase.ts).
  declutter_admin_waiting_orders: { not_admin: DC.not_admin },
  // AL-6 (owner 2026-10-28): the problem card's chat and questions (DeclutterProblemTalk via src/lib/declutter/adminProblemCase.ts).
  declutter_admin_problem_talk: { not_admin: DC.not_admin, problem_not_found: DC.problem_not_found },
  // AL-4 (owner 2026-10-28): the problem card's order steps and Helpr photos (DeclutterProblemCase).
  declutter_admin_problem_case: { not_admin: DC.not_admin, problem_not_found: DC.problem_not_found },
  declutter_admin_review_item: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    invalid_decision: DC.invalid_decision,
    item_not_pending: DC.item_not_pending,
    not_admin: DC.not_admin,
    own_listing: DC.own_listing,
    review_note_required: DC.review_note_required,
    review_note_too_long: DC.review_note_too_long,
    seller_not_eligible: DC.seller_not_eligible,
  },
  // Item B (owner 2026-10-29): a reported listing, taken down from the reports queue (DeclutterTakeDown).
  // DEC-572: a reported listing a buyer reserved or paid for (DeclutterStopSale).
  declutter_admin_stop_sale: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    not_admin: DC.not_admin,
    not_authorized: "Another admin has to decide a sale you're part of.",
    own_listing: "Another admin has to decide on your own listing.",
    report_not_for_item: "That report is about something else. Refresh the reports list.",
    review_note_required: "Say why the sale is stopped. The seller reads it if the listing comes down.",
    review_note_too_long: DC.review_note_too_long,
    sale_not_stoppable: "This sale is past the point it can be stopped here. Refresh the reports list.",
  },
  declutter_admin_take_down_item: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    item_not_found: DC.item_not_found,
    item_not_removable: "This listing has a buyer now, so it can't be taken down here. Use Stop this sale instead.",
    not_admin: DC.not_admin,
    own_listing: "Another admin has to decide on your own listing.",
    report_not_for_item: "That report is about something else. Refresh the reports list.",
    review_note_required: "Say why it's taken down. The seller reads it.",
    review_note_too_long: DC.review_note_too_long,
  },
  // The reports queue names a reported listing whatever its status (AdminReports via src/lib/declutter/api.ts).
  declutter_admin_reported_items: { feature_disabled: DC.feature_disabled, not_admin: DC.not_admin },
  // Audit 10-30 #8: a reported or held Wanted post, from the reports queue (WantedReportPanel).
  declutter_admin_reported_wanted: { feature_disabled: DC.feature_disabled, not_admin: DC.not_admin },
  declutter_admin_take_down_wanted: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    not_admin: DC.not_admin,
    own_post: "Another admin has to decide on your own post.",
    report_not_for_post: "That report is about something else. Refresh the reports list.",
    review_note_required: "Say why it's taken down. The poster reads it.",
    review_note_too_long: DC.review_note_too_long,
    wanted_not_found: DC.wanted_not_found,
  },
  declutter_admin_release_wanted_photos: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    not_admin: DC.not_admin,
    own_post: "Another admin has to decide on your own post.",
    report_not_for_post: "That report is about something else. Refresh the reports list.",
    wanted_not_found: DC.wanted_not_found,
  },
  // B48 (owner decision 10-31): a reported Declutter question or answer, from the reports queue (ReportedCopy).
  declutter_admin_reported_questions: { feature_disabled: DC.feature_disabled, not_admin: DC.not_admin },
  declutter_admin_remove_question: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    invalid_part: "Something went wrong. Refresh the reports list.",
    not_admin: DC.not_admin,
    own_question: "Another admin has to decide on a question you asked or a listing you sell.",
    question_not_found: "That question or answer is already gone. Refresh the reports list.",
    report_not_for_question: "That report is about something else. Refresh the reports list.",
    review_note_too_long: DC.review_note_too_long,
  },
  // A3-75 (audit 11-01): a reported Declutter review, from the reports queue (ReportedCopy).
  declutter_admin_reported_reviews: { feature_disabled: DC.feature_disabled, not_admin: DC.not_admin },
  declutter_admin_remove_review: {
    account_restricted: DC.account_restricted,
    feature_disabled: DC.feature_disabled,
    not_admin: DC.not_admin,
    own_review: "Another admin has to decide on a review you wrote or one about you.",
    review_not_found: "That review is already gone. Refresh the reports list.",
    report_not_for_review: "That report is about something else. Refresh the reports list.",
    review_note_too_long: DC.review_note_too_long,
  },
  // Q1948 (L46): a reported Shops review, from the reports queue (ReportedCopy).
  shops_admin_reported_reviews: { not_admin: DC.not_admin },
  shops_admin_remove_review: {
    account_restricted: DC.account_restricted,
    not_admin: DC.not_admin,
    own_review: "Another admin has to decide on a review you wrote or one about you.",
    review_not_found: "That review is already gone. Refresh the reports list.",
    report_not_for_review: "That report is about something else. Refresh the reports list.",
    review_note_too_long: DC.review_note_too_long,
  },
  // "Suggest a category" review (I1, migration 20261015051141): CategorySuggestionsCard.
  admin_list_category_suggestions: {
    feature_disabled: "Category suggestions are switched off for your account.",
    invalid_status: "That list doesn't exist.",
    not_authorized: "Only admins can see category suggestions.",
  },
  admin_review_category_suggestion: {
    already_reviewed: "Someone already decided this suggestion.",
    feature_disabled: "Category suggestions are switched off for your account.",
    invalid_arguments: "Something went wrong. Please try again.",
    not_authorized: "Only admins can decide category suggestions.",
    note_too_long: "Keep the note under 300 characters.",
    unknown_suggestion: "That suggestion no longer exists.",
  },
  // SHO-457 (20261208005306): "Added" on an approved suggestion.
  admin_mark_category_suggestion_added: {
    already_reviewed: "Only an approved suggestion can be marked added. Refresh the list.",
    feature_disabled: "Category suggestions are switched off for your account.",
    invalid_arguments: "Something went wrong. Please try again.",
    not_authorized: "Only admins can mark a suggestion added.",
    unknown_suggestion: "That suggestion no longer exists.",
  },
  // Rentals S1 ownership review (20261017205605): RentalsOwnershipCard.
  rentals_admin_review_property: {
    account_restricted: RC.account_restricted,
    decision_required: RC.decision_required,
    feature_disabled: RC.feature_disabled,
    not_authorized: RC.not_authorized,
    not_pending_review: RC.not_pending_review,
    reason_required: "Add a reason. The landlord will see it.",
  },
  rentals_admin_review_landlord_id: {
    account_restricted: RC.account_restricted,
    decision_required: RC.decision_required,
    feature_disabled: RC.feature_disabled,
    not_authorized: "Only an admin can do that, and never for their own ID.",
    not_pending_review: "This ID isn't waiting for a review.",
    profile_not_found: RC.profile_not_found,
    reason_required: "Add a reason. The landlord will see it.",
    review_changed: "The landlord sent a new photo since you opened this. Refresh and look again.",
  },
  // Held-for-review payouts and refunds (admin money page, 20261019070737).
  // SMS alerts status (20261021193738): SmsStatusCard.
  admin_sms_status: {
    admin_only: "Only admins can see the text alert log.",
  },
  admin_payouts_held_for_review: {
    admin_only: "Only admins can see payouts held for review.",
  },
  admin_payout_release: {
    admin_only: "Only admins can release a held payout.",
    invalid_kind: "That isn't a payout or refund this page knows. Refresh and try again.",
    invalid_note: "Add a short note saying why it can go back to automatic.",
    not_held_for_review: "This row isn't held for review any more. Another admin may have handled it. Refresh the list.",
    confirm_no_transfer_required: "Tick the box once you have checked Stripe and found no transfer or refund for this row made outside the app.",
    refunded_in_stripe: "A refund made in Stripe stands on this order, so this stays held. Mark it settled by hand once you have decided.",
    shop_payout_not_due: "The shop isn't paid for this order automatically (a problem is open, or it wasn't handed over). Mark it settled by hand instead.",
    // SHO-320: a refund of an order paid in two charges is only ever made by hand (20261107162454, option B).
    two_charge_refund_by_hand: "This order was paid in two charges. Refund it in Stripe from both payments, then Mark settled by hand with both refund ids in the note.",
  },
  admin_payout_settle_by_hand: {
    admin_only: "Only admins can mark a payout settled by hand.",
    invalid_kind: "That isn't a payout or refund this page knows. Refresh and try again.",
    invalid_note: "Add a short note saying how it was settled.",
    invalid_amount: "Enter the amount it was settled for.",
    invalid_stripe_ref: "Give the Stripe id it was settled with (tr_... or po_... for a payout, re_... for a refund), or \"other: how it was paid\".",
    not_held_for_review: "This row isn't held for review any more. Another admin may have handled it. Refresh the list.",
    ref_already_used: "That Stripe id is already recorded on another payout or refund. Check you have the right one.",
    settle_amount_short: "That's less than this refund owes. Refund the rest in Stripe first, then record the full amount.",
    settle_gift_part_owed: "Part of this was a gift card and hasn't gone back yet. Settle the whole amount with \"other: ...\" and say how both parts were paid.",
    settle_amount_differs: "This refund is settled only for its whole amount. Enter the full amount shown.",
    stripe_refund_required: "A pay-raise refund goes back to the buyer's card. Refund it in Stripe, then paste the re_... id.",
    stripe_check_required: "A Shops refund settled with a Stripe refund id is checked with Stripe first. Paste the re_... id in the Stripe id box, or use \"other:\".",
  },
  // Homes take-down and lift (20261019062540): HomesListingsCard.
  rentals_admin_remove_listing: {
    not_authorized: "Only an admin can take a listing down.",
    account_restricted: RC.account_restricted,
    reason_required: "Write the reason (5 to 500 characters). The owner sees it.",
    listing_not_found: "That listing is gone. Refresh the list.",
    listing_not_live: "Only a live or paused listing can be taken down. Refresh the list.",
  },
  rentals_admin_lift_takedown: {
    not_authorized: "Only an admin can lift a take-down.",
    account_restricted: RC.account_restricted,
    reason_required: "Write a note (5 to 500 characters) saying why it is lifted.",
    listing_not_found: "That take-down was already lifted. Refresh the list.",
    photos_purging: "Its photos are being deleted right now (30 days after the take-down). Try again in 15 minutes; any photo already gone must be added again by the owner.",
  },
  // Owner 2026-10-23: the approval queue's "Mark reviewed" (20261023143240).
  resolve_approval_escalation: {
    not_authorized: "Only an admin can close a job waiting on approval.",
  },
  // 25 Days of Louisiana Giveaways admin (/admin/sponsors, 20261109162829).
  sponsor_admin_overview: { not_authorized: SPONSOR_NA, feature_disabled: SPONSOR_FD },
  sponsor_admin_set_status: { not_authorized: SPONSOR_NA, feature_disabled: SPONSOR_FD, not_found: "That sponsor is gone. Refresh the page." },
  sponsor_admin_move_day: { not_authorized: SPONSOR_NA, feature_disabled: SPONSOR_FD, not_found: "That sponsor is gone. Refresh the page.", invalid_day: "Pick a day from December 1 to 25." },
  sponsor_admin_set_wall: { not_authorized: SPONSOR_NA, feature_disabled: SPONSOR_FD, not_found: "That sponsor is gone. Refresh the page." },
  sponsor_admin_add_invite: { not_authorized: SPONSOR_NA, feature_disabled: SPONSOR_FD },
  sponsor_admin_delete_invite: { not_authorized: SPONSOR_NA, feature_disabled: SPONSOR_FD, not_found: "That link was already deleted. Refresh the page." },
  sponsor_admin_add_signup: { not_authorized: SPONSOR_NA, feature_disabled: SPONSOR_FD },
  sponsor_admin_save_settings: { not_authorized: SPONSOR_NA, feature_disabled: SPONSOR_FD },
  sponsor_admin_save_testimonial: { not_authorized: SPONSOR_NA, feature_disabled: SPONSOR_FD, not_found: "That testimonial was deleted. Refresh the page." },
  sponsor_admin_delete_testimonial: { not_authorized: SPONSOR_NA, feature_disabled: SPONSOR_FD, not_found: "That testimonial was already deleted. Refresh the page." },
  // Gift lists' links to create (20261121221514).
  admin_wish_link_requests: { not_authorized: "Only an admin can see the wish list links." },
  admin_wish_link_request_fill: {
    not_authorized: "Only an admin can add our link.",
    invalid_url: "Paste a full link that starts with https://.",
    not_found: "That gift is gone. Refresh the page.",
  },
  admin_wish_link_request_dismiss: {
    not_authorized: "Only an admin can dismiss a gift.",
    not_found: "That gift is gone. Refresh the page.",
  },
} satisfies Record<string, Record<string, string>>;

export type AdminMappedRpc = keyof typeof ADMIN_RPC_ERROR_COPY;
type AnyMappedRpc = MappedRpc | AdminMappedRpc;

function codesFor(rpc: AnyMappedRpc): Record<string, string> {
  return (rpc in ADMIN_RPC_ERROR_COPY
    ? ADMIN_RPC_ERROR_COPY[rpc as AdminMappedRpc]
    : RPC_ERROR_COPY[rpc as MappedRpc]) as Record<string, string>;
}

/** The code `rpc` refused with, when either table has words for it; `null` otherwise (a caller that words it itself). */
export function rpcErrorCode(rpc: AnyMappedRpc, error: unknown): string | null {
  return codeNamedIn(codesFor(rpc), error);
}

/** Human copy for an error `rpc` returned (either table), or `null` so the caller keeps its fallback. */
export function rpcErrorMessage(rpc: AnyMappedRpc, error: unknown): string | null {
  const code = codeNamedIn(codesFor(rpc), error);
  return code ? codesFor(rpc)[code] : null;
}
