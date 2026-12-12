/**
 * FTUD-152: the English side of esDeclTableErrors.ts, so the two dictionaries carry the same keys (src/lib/i18n/i18n.test.ts).
 * The tables that draw these words (haulAwayErrors.ts dha.*, meetupErrors.ts dmt.*, donateErrors.ts ddn.*, aiReply.ts dar.*,
 * referralEarnings.ts ref.src.*, wanted.ts dwt.*, and the pickup/profile/share screens' dpk.*) read them through wordInLang
 * with their own English as the fallback, so an English reader sees the same words either way: these are those words.
 * Importing this file registers them with t() (enRegistry.ts); no screen needs to.
 */
import { addEnglish } from "./enRegistry";

export const enDeclTableErrors = {
  "dha.haul_away_too_many": "One haul-away can take up to 10 items.",
  "dha.haul_away_job_not_found": "That job isn't open any more. Post the haul-away again.",
  "dha.haul_away_job_taken": "That job is already hauling other items. Post a new one.",
  "dha.haul_away_addresses_differ": "These items are at different pickup addresses. Book one haul-away per address.",
  "dha.haul_away_already_booked": "A Helpr is already booked to haul this away. To change that, cancel the job first.",
  "dha.haul_away_in_sale": "A buyer is getting this item, so it can't be hauled away.",
  "dha.haul_away_too_soon": "Give it a little longer. An item can be hauled away 14 days after it went up for sale.",
  "dha.haul_away_not_unsold": "Only an item that's for sale or off sale without selling can be hauled away. If it's paused, relist it first.",
  "dha.haul_away_not_found": "There's no haul-away to cancel on this item.",
  "dha.haul_away_checkout_open": "A checkout for this haul-away is still open. Pay there, or try again in an hour when it runs out.",
  "dha.haul_away_job_open": "The unpaid haul-away job is still open. Try again in a moment.",
  "dha.haul_away_job_stuck": "This haul-away's card payment didn't go through. Try again tomorrow and it will come off.",
  "dmt.meetup_spot_needed": "Pick a safe meeting spot near the seller.",
  "dmt.meetup_spot_unavailable": "That spot isn't available for these items. Pick another.",
  "dmt.not_a_meetup": "This order isn't a meetup that's waiting.",
  "dmt.too_early_to_check_in": "You can check in from an hour before the meeting time.",
  "dmt.invalid_meetup_spot": "Give the spot a name and pick its address from the list (a public place in Louisiana).",
  "dmt.invalid_meetup_times": "Each time needs a day and at least 30 minutes.",
  "dmt.too_many_meetup_spots": "You can save up to 10 safe meeting spots.",
  "dmt.meetup_spot_not_found": "That spot no longer exists. Refresh the list.",
  "dmt.not_booked_yet": "Book a time to meet first.",
  "dpk.times": "Pickup times",
  "dpk.timesErr": "We couldn't load the pickup times.",
  "dpk.placesErr": "We couldn't load the pickup places.",
  "dpk.place": "Pickup place",
  "dpk.places": "Pickup places",
  "dwt.whatLength": "Say what you want in 3 to 60 letters, like \"crib\" or \"oak dresser\".",
  "dwt.refusedChar": "Take out the \"{c}\". Use letters and numbers only. No links, phone numbers or emails.",
  "dwt.link": "Leave out web addresses, or put a space after the dot.",
  "dwt.phone": "Leave out phone numbers.",
  "dwt.category": "Pick a category.",
  "dwt.maxPrice": "Set your highest price in whole dollars, $1 to $1,000.",
  "dwt.radius": "Pick how far you'd go.",
  "dpk.reviewsLabel": "Declutter reviews",
  "dpk.linkPreview": "Preview of the link",
  "ref.src.fromReferring": "From your referrals",
  "ref.src.fromBeingReferred": "From being referred",
  "ref.src.other": "Other credits",
  "dar.ai_unavailable": "A suggested reply isn't available right now. You can write your own.",
  "dar.ai_timed_out": "The suggestion took too long. You can write your own.",
  "dar.question_not_found": "This question was already answered or removed.",
  "dar.rate_limited": "Too many suggestions for now. Wait a few minutes, or write your own.",
  "dar.account_restricted": "Your account can't answer questions right now.",
  "dar.declutter_strikes_blocked": "Your account can't answer questions right now.",
  "dar.under_18": "You need to be 18 or older to sell on Declutter.",
  "dar.feature_disabled": "A suggested reply isn't available right now. You can write your own.",
  "dar.not_authenticated": "Sign in again to get a suggested reply.",
  "ddn.donation_partner_unavailable": "That charity isn't taking items near you right now. Pick another one.",
  "ddn.donation_locked": "A haul-away job is already posted for this item, with its charity. To change the charity, take the job back first.",
  "ddn.donation_already_done": "This item was already donated.",
} as const;

addEnglish(enDeclTableErrors);
