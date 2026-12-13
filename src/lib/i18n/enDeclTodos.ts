/**
 * Design audit area 02 #4 (11-18): the Declutter to-do rows on Home and the Buying "Needs you" group
 * (src/lib/declutter/declutterTodos.ts). That file carries each English line itself and reads these keys only for a
 * Spanish reader (wordInLang), so nothing on the /declutter path imports this table: it is here for the key type and
 * the en/es parity check. Spanish: esDeclTodos.ts.
 */
export const enDeclTodos = {
  "dt.selling": "Selling",
  "dt.buying": "Buying",
  "dt.by": "by {when}",
  "dt.problemTitle": "Add your side: the seller reported a problem with {item}",
  "dt.problemMeta": "Buying · the seller reported a problem",
  "dt.addSide": "Add your side",
  "dt.more": "{title} + {n} more",
  "dt.yourOrder": "your order",
  "dt.refundReq": "Answer a refund request",
  "dt.refundOffer": "Answer the seller's refund offer",
  "dt.answerReq": "Answer request",
  "dt.answerOffer": "Answer offer",
  "dt.offer": "Answer a {amount} offer",
  "dt.counter": "Answer the seller's {amount} counteroffer",
  "dt.checkoutOne": "Check out {item}",
  "dt.checkoutN": "Check out {n} items",
  "dt.checkout": "Check out",
  "dt.handOver": "Hand over {item}",
  "dt.pickUp": "Pick up {item}",
  "dt.handOverMeta": "Selling · sold, waiting for the handover",
  "dt.pickUpMeta": "You paid · open the order for the pickup time and place",
  "dt.openSale": "Open sale",
  "dt.openOrder": "Open order",
  "dt.pickWho": "Pick who gets {item}",
  "dt.freeAsked": "Free · {n} asked",
  "dt.pick": "Pick",
  // DEC-095: the seller's offer to the people who saved an item is an offer, never a counter (the saver made none).
  "dt.saverOffer": "Answer the seller's {amount} offer",
  // DEC-243: a return that waits on the member (declutter_my_refund_todos 'returning').
  "dt.returnSeller": "Get the item back and confirm it",
  "dt.returnBuyer": "Finish your part of the return",
  "dt.openReturn": "Open return",
  "dt.freePickOne": "Choose a pickup for {item}",
  "dt.freePickN": "Choose a pickup for {n} items",
  "dt.freePickTrade": "Choose a pickup for your trade: {item}",
  "dt.freeMeta": "Buying · free · {by}",
  "dt.freePick": "Choose pickup",
  "dt.bookTime": "Choose a pickup time for {item}",
  "dt.bookTimeAction": "Choose time",
  "dt.paidBy": "Buying · paid · {by}",
  "dt.paid": "Buying · paid",
  // DEC-465: the seller's questions, trade offers, bundle asks and buyer reports.
  "dt.yourItem": "your item",
  "dt.question": "Answer a question about {item}",
  "dt.answer": "Answer",
  "dt.trade": "Answer a trade offer for {item}",
  "dt.bundle": "Answer a bundle request ({n} items)",
  "dt.reportSide": "Add your side: the buyer reported a problem with {item}",
  "dt.reportMeta": "Selling · the buyer reported a problem",
} as const;
