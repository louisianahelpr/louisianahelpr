/**
 * Declutter item-page panels in English (F260q, owner 11-11 "Spanish everything"): deadlines ("19 hours left"), the
 * price-drop banner, the fair-price hint, Helpr delivery's price list and the trade offer. Importing this file
 * registers them with t() (enRegistry.ts). Spanish: esDeclPanels.ts. "Declutter" and "Helpr" stay as they are.
 */
import { addEnglish } from "./enRegistry";

export const enDeclPanels = {
  "dp.timeUp": "time is up",
  "dp.daysLeft": "{n} days left",
  "dp.hourLeft": "1 hour left",
  "dp.hoursLeft": "{n} hours left",
  "dp.minuteLeft": "1 minute left",
  "dp.minutesLeft": "{n} minutes left",
  "dp.byTime": "by {time}",
  "dp.deadlineBy": "(by {when})",

  "dp.dropThisEvening": "this evening at {time}",
  "dp.dropTomorrow": "tomorrow at {time}",
  "dp.dropDay": "{day} at {time}",
  "dp.nextDrop": "Price may drop to {price} {when}.",
  "dp.orOffer": "Or make an offer now",
  "dp.dropRuleMine": "Each evening it can drop {pct}%, rounded down to a whole dollar. It never goes below your lowest price, and may stop sooner.",
  "dp.dropRule": "Each evening it can drop {pct}%, rounded down to a whole dollar, until it reaches a price the seller chose.",

  "dp.hintGuide": "No nearby sales to compare yet. A garage-sale rule of thumb: used things usually sell for about a quarter to a third of what they cost new.",
  "dp.hintAria": "Recent sale prices",
  "dp.hintNearYou": "Most items like this sold for {range} near you",
  "dp.hintInArea": "Most items like this sold for {range} in this area",
  "dp.hintBasis": "Based on {n}+ Declutter sales of items in the same category and condition, within about 25 miles, in the last year.",

  // FTU-1297: the buyer's price list uses the Helpr's size words (decl.size.*), so both sides read the same three sizes.
  "dp.sizeSmall": "Small or medium (fits in a car)",
  "dp.sizeLarge": "Large (needs a truck)",
  "dp.sizeXl": "Extra large (truck and two people)",
  "dp.total": "Delivery: {price}",

  // Handover ways (handoverCopy.ts HANDOVER_TITLE / HANDOVER_WORDS, word for word; declutterPanelsInSpanish checks).
  "ho.title.porch": "Porch pickup",
  "ho.title.pickup_home": "Meet at the seller's home",
  "ho.title.seller_delivery": "Seller delivers",
  "ho.title.sellerHomeYou": "Pickup at your home",
  "ho.title.sellerDeliversYou": "You deliver",
  "ho.title.delivery": "Helpr delivery",
  "ho.title.meetup": "Meet at a safe spot",
  "ho.title.ship": "Ship it to me",
  "ho.words.porch": "The seller leaves it on their porch or another safe place, no need to meet. Address after you pay.",
  "ho.words.pickup_home": "Pick it up at the seller's door. Address after you pay.",
  "ho.words.seller_delivery": "The seller brings it to you at a time you pick.",
  "ho.words.delivery": "A local Helpr picks it up and leaves it at your door with a photo. You don't need to be home. You're told the day once a Helpr takes it.",
  "ho.words.meetup": "Meet at a public place: the seller's own spot, or a police safe exchange spot Louisiana Helpr checked. No home address is shared.",
  "ho.words.ship": "The seller mails it to your address anywhere in the US. You pay the postage shown.",

  // The item page's pickup block (ItemPickupBlock.tsx).
  "pb.delivery": "Delivery",
  "pb.meetup": "Meetup",
  "pb.pickup": "Pickup",
  "pb.noteFreeSeller": "they'll see your exact address only once you pick them",
  "pb.noteSeller": "buyers see your exact address only after they pay",
  "pb.noteFree": "You'll get the exact address if {giver} picks you.",
  "pb.theGiver": "the giver",
  "pb.noteBuyer": "exact address after you pay",
  "pb.or": "or",
  "pb.also": "also",
  "pb.pickSpot": "you pick the spot at checkout",
  "pb.noWays": "The seller hasn't said how buyers can get it yet.",
  "pb.placesError": "We couldn't load the pickup places.",
  "pb.timesError": "We couldn't load the pickup times.",

  // The Sell form's summary card (SellSummaryCard.tsx).
  "sell.field.title": "title",
  "sell.field.price": "price",
  "sell.field.category": "category",
  "sell.field.condition": "condition",
  "sell.field.size": "size",
  "sell.field.description": "details",
  "sell.addField.title": "Add a title",
  "sell.addField.price": "Add a price",
  "sell.addField.category": "Add a category",
  "sell.addField.condition": "Add a condition",
  "sell.addField.size": "Add a size",
  "sell.addField.description": "Add details",
  // The order tracker's step words (OrderSteps.tsx, the one reader): here, beside the panel words OrderSteps already
  // loads, so the bar never prints a raw key where enDeclBuy has not loaded (train 11-18).
  "dbuy.step.Paid": "Paid",
  "dbuy.step.Time booked": "Time booked",
  "dbuy.step.On the porch": "On the porch",
  "dbuy.step.Picked up": "Picked up",
  "dbuy.step.Done": "Done",
  "dbuy.step.Met": "Met",
  "dbuy.step.Delivered": "Delivered",
  "dbuy.step.Helpr found": "Helpr found",
  "dbuy.step.Packed": "Packed",
  "dbuy.step.Shipped": "Shipped",
  "dbuy.step.Trade": "Trade",
  "dbuy.step.Claimed": "Spoken for",
  "dbuy.step.Problem reported": "Problem reported",
  "dbuy.step.Refund asked": "Refund asked",
  "dbuy.step.Refund offered": "Refund offered",
  "drr.whatsWrong": "What's wrong?",
  "drr.tellNeeded": "Tell {who} what's wrong (needed)",
  "drr.notePlaceholder": "What's wrong with it? Photos help.",
  "drr.answerIn": "{who} has 24 hours to refund it all, offer part, or say no. If they don't answer, we decide.",
  "drr.heldLine": "{who} isn't paid for this sale until it's settled.",
  "drr.pickReason": "Pick what's wrong.",
  "drr.writeNote": "Write a few words so {who} knows what's wrong.",
  "drr.pickAnswer": "Pick your answer.",
  "drr.offerBelow": "Offer less than {price}. To give it all back, choose Refund in full.",
  "drr.enterAmount": "Enter an amount below {price}.",
  "drr.pickWayBack": "Pick how it comes back and when.",
  "drr.writeSide": "Write your side to send it.",
  "drr.sayWhatHappened": "Say what happened to send it.",
  "drr.fullAddress": "Type the full address.",
  "drr.decidedYou": "We decided to refund you.",
  "drr.decidedBuyer": "We decided to refund the buyer.",
  "drr.buyerSent": "{amount} was refunded.",
  "drr.buyerOnWay": "{amount} is on its way back to you.",
  "drr.buyerSlow": "Your {amount} refund is taking longer than usual. We're on it and will message you.",
  "drr.sellerGot": "The buyer got {amount} back.",
  "drr.sellerGetting": "The buyer is getting {amount} back.",
  "dbuy.step.Checking it": "Checking it",
  "dp.dropRuleBuyer": "Each evening it can drop about {pct}% until it reaches a price the seller chose.",
  "pb.words.porch": "The seller leaves it on their porch or another safe place. No need to meet.",
  // FTUD-3: shipping on the item page.
  "pb.words.ship": "Mailed to your address. You see the postage at checkout.",
  "pb.canShip": "Can ship",
  "pb.shipOnly": "This seller is outside Louisiana, so it can only be shipped.",
  "pb.words.pickup_home": "You pick it up at the seller's door.",
  // Fix queue 1203, Q4-44: DEC-060 (the ways read failed) and FTU-1053 (Helpr delivery on every paid item).
  "pb.waysError": "We couldn't load how you can get it.",
  "pb.deliveryPriced": "Helpr delivery: $5 to your door ($50 for large items)",
  "pb.waysToGet": "Ways to get it",
  // DEC-065: the seller's own delivery price and range on the item page, as checkout will charge it.
  "pb.sd.priced": "Seller delivers: {price} within {miles}",
  "pb.sd.free": "Seller delivers: free within {miles}",
  "pb.sd.freeOver": "Free on orders of {over} or more from this seller.",
  "pb.sd.oneMile": "1 mile",
  "pb.sd.miles": "{n} miles",
  // V-215 (owner 2026-12-11): the delivery price list, every row a whole price.
  "dp.how": "How delivery pricing works",
  "dp.note": "You pay once per checkout, to one door, at any distance. If any item is large or extra large, the whole delivery costs the large price.",
} as const;

addEnglish(enDeclPanels);

/**
 * DEC-230 (Q3-42): what a sale refunded in full says on each side's order card (REFUNDED_IN_FULL in
 * lib/declutter/refundRequests.ts, read by BuyingOrders and DeclutterPorchHandover, which load these panels' words
 * anyway). Here, not in enDeclRefund.ts, so Buying's first load does not fetch every refund panel's words for two lines
 * (Q178: /declutter?tab=buying 579 KB gz against 548 + 5%). en.ts spreads them into the whole English set; their
 * Spanish is in esDeclRefund.ts.
 */
export const enRefundedInFull = {
  "drf.inFull.buyer": "Refunded in full. It goes back the way you paid.",
  "drf.inFull.seller": "Refunded in full to the buyer. You get no payout for this sale.",
} as const;

addEnglish(enRefundedInFull);
