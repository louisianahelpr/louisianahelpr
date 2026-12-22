/**
 * The guest's way in (design audit r2 #37: "Log in / Join free / Sign up to buy..." were English in Spanish): the
 * public header (Navbar) and Declutter's guest buttons and cards (DeclutterGuest.tsx). Drawn through wordInLang, so the
 * guest bundle needs no hook. Spanish: esGuest.ts.
 */
import { addEnglish } from "./enRegistry";

export const enGuest = {
  "g.signedOut": "You’ve been signed out. Log in again to manage this listing.",
  "g.askItem": "Ask for this item",
  "g.buyOrOffer": "Buy or make an offer",
  "g.buyItem": "Buy this item",
  "g.makeOffer": "Make offer",
  "g.buyNow": "Buy now",
  "g.signUpAsk": "Sign up to ask for it",
  // Exec review 12-07 E10: a guest on a free item (DeclutterGuestFreeHow).
  "g.freeHow": "Free to ask. {giver} picks who gets it, so it’s not first come, first served.",
  "g.theGiver": "The giver",
  // DEC-056: a guest on a paid item (DeclutterGuestBuyHow). True to decl.pay.after24 and the 24-hour refund window.
  "g.buyHow.head": "How buying works",
  "g.buyHow.offer": "Buy it now, or make an offer the seller can say yes to.",
  "g.buyHow.buy": "Tap Buy now to get it at this price.",
  "g.buyHow.pay": "You pay in the app, never in cash. The seller is paid 24 hours after you have it.",
  "g.buyHow.wrong": "Something wrong when you get it? You have 24 hours to ask for a refund.",
  "g.trades": "Swap one of your things for this, no money. Sign up and list an item to offer a trade.",
  "g.want.offer": "Log in to see your offer",
  "g.want.order": "Log in to see your order",
  "g.want.buying": "Log in to see what you’re buying", // FTUD-237: the Buying tab
  "g.want.sales": "Log in to see your sales",
  "g.want.post": "Log in to post what you want",
  "g.want.wanted": "Log in to see your Wanted posts",
  "g.want.wantedPost": "Looking for something? Join free to post what you want",
  // FTU-0785: "Sold by" can read as already sold; a guest sees the item is for sale.
  "g.sellerLabel": "Seller",
  "g.joinAria": "Join to buy or sell",
  "g.newHere": "New here?",
  // G1 (app audit 1123): guest Jobs on the web counts its list, as member Browse does.
  "g.openJobs": "{n} open jobs",
  "g.openJob": "1 open job",
  "g.guidesShort": "Guides", // audit 11-30 High #1: the phone header's gift guides link (480 to md)
  "g.askTitle": "Questions", // V-213: the guest item page's Questions and Report line
  "g.askBody": "Join free to ask the seller. Questions and answers are public.",
  "g.askSignUp": "Join free to ask",
  "g.askLogin": "Log in",
  "g.reportLogin": "Report this listing", // V-213: the guest's Report line, which logs in first
  // Fix queue 12-03 Q3-23 (FTU-1131): the guest Jobs list's empty state.
  "g.howItWorks": "How it works",
  "g.notifyWorkLands": "Get job alerts",
  "g.declutterWhileYouWait": "Browse used items for sale (Declutter)", // FTU-0154 (Q3-39)
  "g.want.deliver": "Log in to see your deliveries", // DEC-012 (Q4-44): a signed-out ?tab=deliver / ?view=deliver link
  // DEC-054 (Q4-44): a guest on a reserved item (someone is checking out), the members' words plus the way in.
  "g.reservedTitle": "Someone is buying this item.",
  "g.reservedBody": "If they don’t check out in time, it goes back up for sale. Sign up free to save it and hear if it does.",
  "g.reservedSignUp": "Sign up free",
  // DEC-054 follow-up (Q4-44): the same guest card on a free item the giver picked someone for (members: free.pickedSomeone).
  "g.reservedFreeTitle": "The giver picked someone for this item.",
  "g.reservedFreeBody": "If they don’t choose a pickup in time, it’s free again. Sign up free to save it and hear if it does.",
  // V-052 (fix queue 12-3 Q3-04): the short link to the 25 Days giveaway, Dec 1 to 25 (public top bar and Home's gift strip).
  "g.giveawayShort": "25 Days",
  // V-204 (fix queue 1203, Q4-62): a guest who followed a Wanted link.
  "g.q462.wantedHead": "What neighbors are looking for",
  "g.q462.wantedMembers": "Wanted posts are only for members, so you need to log in to see them.",
  "g.q462.forSaleHead": "For sale near you",
} as const;

addEnglish(enGuest);
