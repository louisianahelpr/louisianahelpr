/**
 * DEC-503 (fix queue 12-03, Q4-34): the Declutter review sheet, its quick tags, the seller card's tags and pickups, and
 * the profile's Declutter reviews were English only. dcr.* lives in its own file so these words load only with those
 * screens. Importing this file registers them with t() (enRegistry.ts). Spanish: esDeclReview.ts.
 * Also DEC-504 / DEC-505 / DEC-497 / FTU-0822 / FTU-1157 (the sheet's refund note, star words and dates).
 */
import { addEnglish } from "./enRegistry";

export const enDeclReview = {
  "dcr.leave": "Leave a review",
  "dcr.howBuying": "How was buying from {who}?",
  "dcr.howSelling": "How was selling to {who}?",
  "dcr.gone": "This member left Louisiana Helpr, so there is no one to review.",
  "dcr.howGetting": "How was getting this from {who}?",
  "dcr.howGiving": "How was giving this to {who}?",
  "dcr.profile.tagCount": "{n} said {tag}",
  "dcr.profile.tagCount1": "1 said {tag}",
  "dcr.profile.seeMore": "See more",
  "dcr.theSeller": "the seller",
  "dcr.theBuyer": "the buyer",
  "dcr.stars": "Stars",
  "dcr.tapStar": "Tap a star. 1 is poor, 5 is great.",
  "dcr.star.1": "Poor",
  "dcr.star.2": "Not great",
  "dcr.star.3": "OK",
  "dcr.star.4": "Good",
  "dcr.star.5": "Great",
  "dcr.tapFirst": "Tap a star first.",
  "dcr.tags": "Quick tags",
  "dcr.words": "A few words",
  "dcr.optional": "(optional)",
  "dcr.placeholder": "Shown on their profile",
  "dcr.send": "Send review",
  "dcr.cantChange": "Once you send it, you can't change it. It shows on {who}'s profile when they review you too, or on {date}.",
  "dcr.cantChangeNoDate": "Once you send it, you can't change it. It shows on {who}'s profile when they review you too, or 14 days after the handover.",
  "dcr.sent": "Review sent. It shows on {date}, or sooner if {who} reviews you too.",
  "dcr.sentNoDate": "Review sent. It shows once {who} reviews you too, or 14 days after the handover.",
  "dcr.up": "Your review is up.",
  "dcr.thanks": "Thanks for the review.",
  "dcr.thanksNoTags": "Thanks for the review. Your tags couldn't be saved yet.",
  "dcr.closed": "Reviews close 14 days after the handover.",
  "dcr.stillChecking": "Still checking it? You can ask for a refund until {when}, even after a review.",
  "dcr.wrongWithIt": "Something wrong with it? You can ask {who} for a refund until {when}. Do that first. You can still review after.",
  "dcr.askRefund": "Ask for a refund",
  "dcr.tag.as_described": "As described",
  "dcr.tag.easy_pickup": "Easy pickup",
  "dcr.tag.friendly": "Friendly",
  "dcr.tag.fair_price": "Fair price",
  "dcr.tag.on_time": "Showed up on time",
  "dcr.tag.paid_fast": "Paid fast",
  "dcr.tag.easy_to_deal": "Easy to deal with",
  "dcr.tag.picked_up_as_planned": "Picked up as planned",
  "dcr.tag.clear_messages": "Clear messages",
  "dcr.pickups.one": "1 pickup",
  "dcr.pickups.many": "{n} pickups",
  // FTUD-281: the reviewee's one public reply to a Declutter review.
  "dcr.profile.sellerReplied": "Their reply",
  "dcr.replyOnceNote": "You can reply once, in public. It shows under the review and can't be changed.",
  "dcr.replyAlready": "You already replied to this review.",
  "dcr.profile.title": "Declutter reviews · {n}",
  "dcr.profile.fromBuyers": "From buyers",
  "dcr.profile.fromSellers": "From sellers",
  "dcr.profile.loadFailed": "We couldn't load their Declutter sales and reviews.",
  "dcr.profile.sold": "{n} sold",
  "dcr.profile.report": "Report",
  "dcr.profile.stars": "{n} stars",
  "dcr.profile.star1": "1 star",
  "dcr.profile.review1": "1 review",
  "dcr.profile.reviews": "{n} reviews",
  "dcr.profile.starsFrom": "stars from",
  "dcr.profile.noneYet": "No Declutter reviews yet",
  // DEC-501 (Q4-34): the block sheet names each sale waiting at checkout between the two, and what the block does to it.
  "dcr.block.sellerWaiting": "\"{title}\" is waiting for {name} to pay. Blocking cancels that sale, and it counts as a Declutter strike for you.",
  "dcr.block.buyerWaiting": "\"{title}\" comes out of your cart. No strike.",
  // DEC-501 review: a free claim is waiting to be picked up, not paid for, and it is not a sale.
  "dcr.block.sellerWaitingFree": "\"{title}\" is waiting for {name} to pick it up. Blocking cancels it, and it counts as a Declutter strike for you.",
} as const;

addEnglish(enDeclReview);
