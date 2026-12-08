/**
 * Declutter item page and card words that were English for a Spanish reader (design audit r2 #35): "incl. fee",
 * "Listed 1 week ago", "About 1 mi away", the "Protected:" line, "Member since ...", and the seller badges. The drawing
 * files read them through wordInLang (src/lib/i18n/inLang.ts), so the landing strip and Browse pay for no hook.
 * Spanish: esItemPage.ts.
 */
import { addEnglish } from "./enRegistry";

export const enItemPage = {
  "ip.protected": "You pay in the app, never in cash, and we hold the money until the sale is final. You get 24 hours after pickup to report a problem. If it isn't as described or the seller doesn't show, you get your money back.",
  "ip.protectedPorch": "No need to meet: the seller leaves it out for you. You pay in the app, never in cash, and we hold the money until the sale is final. You get 24 hours after pickup to report a problem. If it isn't as described or the seller doesn't show, you get your money back.",
  // Declutter top 5 #3 (owner 11-19, 20261120012729): "in demand" lines, real counts past a threshold only.
  "ip.demand.offers": "{n} offers this week",
  "ip.demand.saves": "{n} people saved this",
  "ip.demand.views": "{n} views today",
  "ip.demand.label": "In demand",
  // Declutter top 5 #4 (20261120014036): the seller's shop-wide sale, on a listing at its sale price.
  "ip.sale": "Sale: {pct}% off until {when}",
  "ip.away.about": "About {n} mi away",
  "ip.away.under1": "Less than 1 mi away",
  "ip.away.n": "{n} mi away",
  "ip.listed": "Listed {when}",
  "ip.ago.now": "just now",
  "ip.ago.min": "{n} min ago",
  "ip.ago.h": "{n} h ago",
  "ip.ago.yesterday": "yesterday",
  "ip.ago.days": "{n} days ago",
  "ip.ago.week": "1 week ago",
  "ip.ago.weeks": "{n} weeks ago",
  "ip.badge.listsOften": "Lists often",
  "ip.badge.onTime": "On-time handovers",
  "ip.badge.active": "Active today",
  // Owner 11-20 (item page polish #6): "Member since Mar 2025" on the seller card (member and guest).
  "ip.starsFrom": "stars from",
  "ip.reviewOne": "1 review",
  "ip.reviewMany": "{n} reviews",
  "ip.memberSince": "Member since {date}",
  // Owner 11-20 (item page polish #5): the one meta row under the condition chip.
  "ip.buyerProtection": "Buyer protection",
  "ip.porchPickup": "Porch pickup",
  "ip.breadcrumb": "Where this item is in Declutter",
  // Fix queue 1203 Q4-17 (FTU-0773, V-210, DEC-049, DEC-050, DEC-057, V-214).
  "ip.protectionHow": "How buyer protection works",
  "ip.photosFailed": "The photos didn't load.",
  "ip.photosFailedBody": "Check your signal and try again.",
  "ip.tryAgain": "Try again",
  "ip.listedAt": "Listed at {price}",
  "ip.soldFor": "Sold for {price}",
  "ip.paidPickupIn": "What you paid, your pickup and messages are in",
  "ip.newSeller": "New seller",
  "ip.finishListing": "Finish listing",
  "ip.reviewIt": "Review it",
  "ip.seeSale": "See the sale",
  "ip.helpPendingApproval": "Your Helpr listed this for you. Check it and approve it to put it up for sale.",
  "ip.heldListPrice": "List price ", // DEC-051 (Q4-44): read before the struck list price beside the held offer price
} as const;

addEnglish(enItemPage);
