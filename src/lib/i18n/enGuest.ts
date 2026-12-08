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
  "g.trades": "Log in and list an item to offer a trade.",
  "g.want.offer": "Log in to see your offer",
  "g.want.order": "Log in to see your order",
  "g.want.sales": "Log in to see your sales",
  "g.want.post": "Log in to post what you want",
  "g.want.wanted": "Log in to see your Wanted posts",
  "g.want.wantedPost": "Log in to post what you’re looking for",
  "g.joinAria": "Join to buy or sell",
  "g.newHere": "New here?",
  // G1 (app audit 1123): guest Jobs on the web counts its list, as member Browse does.
  "g.openJobs": "{n} open jobs",
  "g.openJob": "1 open job",
  "g.guidesShort": "Guides", // audit 11-30 High #1: the phone header's gift guides link (480 to md)
  "g.askTitle": "Questions", // V-213: the guest item page's Questions and Report line
  "g.askBody": "Log in to ask the seller a question.",
  "g.askLogin": "Log in to ask",
  "g.reportLogin": "Report this listing", // V-213: the guest's Report line, which logs in first
  // Fix queue 12-03 Q3-23 (FTU-1131): the guest Jobs list's empty state.
  "g.notifyWorkLands": "Notify me when work lands",
  "g.declutterWhileYouWait": "Browse used items for sale (Declutter)", // FTU-0154 (Q3-39)
} as const;

addEnglish(enGuest);
