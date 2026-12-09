/**
 * Declutter's offer box in English (F260q, owner 11-11 "Spanish everything"): the amount chips, the bill, the help
 * line, the add-a-card step (DeclutterOfferPanel.tsx). Money meaning must match esOffer.ts exactly. Importing this file
 * registers the words with t() (enRegistry.ts).
 */
import { addEnglish } from "./enRegistry";

export const enOffer = {
  "offer.cardNotSaved": "No card was saved, so nothing happened yet.",
  "offer.addCard": "Add a card",
  "offer.cardStepTitle": "To send your offer, add a card first.",
  "offer.cardStepBody": "We save your card now; you're only charged if the seller says yes and you check out. Then you send your offer.",
  "offer.opening": "Opening…",
  "offer.notNow": "Not now",
  "offer.enterAmount": "Enter an amount, like 25 or 25.50.",
  "offer.lessThanPrice": "Offer less than the price. To pay the price, tap Buy now.",
  "offer.atLeast": "Offers must be at least {min}.",
  "offer.cardSaved": "Card saved. Now send your offer.",
  "offer.quickAmounts": "Quick offer amounts",
  "offer.chipAria": "{pct}% off, an offer of {total}",
  "offer.pctOff": "{pct}% off",
  "offer.custom": "Custom",
  "offer.customPlaceholder": "Custom amount, at least {min}",
  "offer.youPayIfYes": "You pay if the seller says yes",
  "offer.inclFee": "incl. fee",
  "offer.help": "The seller has 48 hours to accept, say no or answer with another price. If they accept, it's held for you for 24 hours: check out in that time or it goes back up and you get a strike (3 strikes pause Declutter for you). Not ready? Tap Remove in your cart, no strike. Nothing is charged until you pay.",
  "offer.send": "Send offer",
  "offer.close": "Cancel",
  "offer.cardCheckFailed": "We couldn't check your saved card.",
  "offer.checkingCard": "Checking for your card…",
  "offer.atMost": "That's the most you'd pay {phrase}. It can only go down: if the price drops, or if you check out more from this seller at the same time.",
  "osw.title": "Offer sent",
  "osw.lead": "Your card isn't charged unless the seller accepts and you check out.",
  "osw.youOffered": "You offered",
  "osw.48h": "The seller has 48 hours to answer",
  "osw.answer": "The seller accepts, says no or answers with another price",
  "osw.letKnow": "We'll let you know. Your offer is in Declutter › Buying.",
  "osw.ifAccepts": "If the seller accepts",
  "osw.checkout": "You have 24 hours to check out (or it's a strike):",
  "osw.meet": "Meet at the safe spot",
  "osw.delivered": "Get it delivered",
  "osw.pickup": "Pick it up",
  "osw.thenPaid": "Then the seller is paid",
  "osw.gotIt": "Got it",
  "osw.keepBrowsing": "Keep browsing",
  "osw.acceptedTitle": "Accepted right away",
  "osw.acceptedLead": "Check out by {when} or it goes back up and you get a strike.",
  "osw.acceptedStep": "The seller accepted right away",
  "osw.checkoutBy": "Check out by {when}",
  "osw.checkoutHow": "Choose pickup or delivery, then pay. Your card is charged when you pay.",
  "osw.goCheckout": "Go to checkout",
  "osw.counterTitle": "The seller answered",
  "osw.counterLead": "They'll take",
  "osw.counterStep": "The seller's price:",
  "osw.counterDetail": "Accept it, say no or send a different price within 48 hours.",
  "osw.ifYouAccept": "If you accept",
  "osw.answerIt": "Answer it",
  // FTU-1050 (fix queue Q3-05): removing an accepted item from the cart is never a strike.
  "osw.removeNoStrike": "Not ready? Remove it from your cart, no strike.",
} as const;

addEnglish(enOffer);
