/**
 * FTU-0776 (fix queue 12-03 Q3-43): the last English words on the Declutter checkout and item screens for a Spanish
 * reader: checkout's "Seller delivers" picker, the Deliver to box, the item page's loading frames and the photo
 * gallery's labels. The drawing files read them through wordInLang (src/lib/i18n/inLang.ts) with the English beside
 * each key, so no screen loads this file and the checkout pays for no extra chunk. Spanish: esCheckoutLang.ts.
 */
import { addEnglish } from "./enRegistry";

export const enCheckoutLang = {
  "dck.sd.leaveWords": "The seller leaves it and takes a photo. You don't need to be home.",
  "dck.sd.handWords": "The seller hands it to you at the door, so be home at that time.",
  "dck.sd.noTimesOpen": "No delivery times open",
  "dck.sd.check": "Check",
  "dck.sd.failedTail": "Delivery can't be booked until the address checks out. Try again, or choose another way to get it.",
  "dck.sd.deliveringTo": "Delivering to",
  "dck.sd.seesAfterPay": "The seller sees this address only after you pay.",
  "dck.sd.addressNeeded": "Type the full address and tap Check to see the delivery times. The seller sees it only after you pay.",
  "dck.sd.outOfRange": "The seller doesn't deliver that far. Choose another way to get it, or try another address.",
  "dck.sd.noTimes": "No delivery times are open in the next two weeks. Choose another way to get it.",
  "dck.sd.pickDay": "Pick a day",
  "dck.sd.pickTime": "Pick a time",
  "dck.sd.dayAria": "Delivery day",
  "dck.sd.timeAria": "Delivery time",
  "dck.sd.slotHeld": "Delivery {slot}. We hold this time while you pay.",
  "dck.sd.laTime": "Times are Louisiana time.",
  "dck.sd.orderIs": "Your order is {items}, so delivery is {rate}.",
  "dck.sd.free": "free",
  "dck.addr.placeholder": "Delivery address",
  "dck.sk.loadingItems": "Loading items",
  "dck.sk.item": "Item",
  "dck.sk.loadingItem": "Loading the item",
  "dck.sk.loadingForm": "Loading the form",
  "dck.sk.notFoundTitle": "Not found — Helpr",
  "dck.sk.declutterTitle": "Declutter — Helpr",
  "dck.sk.loadingSettings": "Loading your settings",
  "dck.sk.loadingListings": "Loading your listings",
  "dck.gal.photosOf": "Photos of {title}",
  "dck.gal.openPhoto": "Open photo {n} of {total} full screen",
  // FTUD-289: the embedded payment sheet (EmbeddedCheckoutSheet.tsx).
  "dck.ec.title": "Pay securely",
  "dck.ec.body": "Your card is handled by Stripe. You stay on Louisiana Helpr.",
  "dck.ec.loadFail": "We couldn't load the payment form.",
  "dck.ec.notCharged": "You have not been charged.",
  "dck.ec.useHosted": "Pay on Stripe's page",
  "dck.ec.hostedFail": "We couldn't open Stripe's page. Try again.",
} as const;

addEnglish(enCheckoutLang);
