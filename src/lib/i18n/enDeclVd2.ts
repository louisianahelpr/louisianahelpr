/**
 * Vinted vs Declutter part 2, items 1-5 (owner 12-12 "Build all 17"): what each condition means, the Sold band on
 * saved items, the offer sheet's daily limit, the order chat's safety line and the "How Declutter works" page.
 * Importing this file registers them with t() (enRegistry.ts). Spanish: esDeclVd2.ts.
 */
import { addEnglish } from "./enRegistry";

export const enDeclVd2 = {
  "vd2.condWhat.5": "Never used or used once or twice. No marks.",
  "vd2.condWhat.4": "Used a little. Small signs of use, works well.",
  "vd2.condWhat.3": "Used a lot. Scuffs or marks you can see, works well.",
  "vd2.condWhat.2": "Big marks, or something does not work right. The seller says what.",
  "vd2.condWhat.1": "Does not work. For fixing or for parts.",
  "vd2.condWhatTitle": "What each condition means",

  "vd2.ot.safety": "Keep chats and payments on Helpr. The seller is paid 24 hours after the handover, and either of you can report a problem from the order.",

  "vd2.hiw.title": "How Declutter works",
  "vd2.hiw.buyTitle": "Buying",
  "vd2.hiw.buy1Title": "Find it",
  "vd2.hiw.buy1": "Pay for it in the app, or make an offer.",
  "vd2.hiw.buy2Title": "Get it",
  "vd2.hiw.buy2": "Pick a time to pick it up, or have a local Helpr bring it.",
  "vd2.hiw.buy3Title": "Check it",
  "vd2.hiw.buy3": "You have 24 hours to look it over and tell us if something is wrong.",
  "vd2.hiw.sellTitle": "Selling",
  "vd2.hiw.step1Title": "List it",
  "vd2.hiw.step1": "Add photos, a title and a price. Listing is free.",
  "vd2.hiw.step2Title": "Hand it over",
  "vd2.hiw.step2": "Meet the buyer, let them pick it up, or a local Helpr delivers it.",
  "vd2.hiw.step3Title": "Get paid",
  "vd2.hiw.step3": "You’re paid about a day after the buyer says they got it, or two days after the handover if they don’t answer.",
  "vd2.hiw.sellerFee": "No seller fees. The seller pays $0 and keeps the whole item price. Bumping a listing to the top is optional and costs extra.",
  "vd2.hiw.buyerFee": "The buyer pays the item price plus a service fee of {pct}% of the item price plus {cents} cents, once per checkout. You see the total before you pay.",
  "vd2.hiw.protectTitle": "Buyer protection",
  "vd2.hiw.protect1": "You pay in the app. The seller is not paid at once.",
  "vd2.hiw.protect2": "After the handover you have 24 hours to check the item.",
  "vd2.hiw.protect3": "If something is wrong, tap \"Something wrong?\" on your order in those 24 hours and ask for a refund. The seller is not paid while you wait for an answer.",
  "vd2.hiw.more": "More questions? See",
  "vd2.hiw.help": "Help",
  "vd2.hiw.browse": "Browse Declutter",
  // VD2 item 2 (owner 12-12): saved items that sold or ended. Here, not in DeclOffers, since Watching loads on its own.
  "vd2.saved.sold": "Sold",
  "vd2.saved.ended": "No longer for sale",
  "vd2.saved.seeSimilar": "See similar",
  "vd2.saved.seeSimilarAria": "See items like {title}",
  // Vinted vs Declutter part 2 #17 (owner 12-12): the buyer's town, never the address. Not in enChatParts (item page, Q178).
  "cp.ot.buyerTown": "Buyer is in {town}",
} as const;

addEnglish(enDeclVd2);
