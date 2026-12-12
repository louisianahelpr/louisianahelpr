/**
 * Declutter shipping words (ship.*): the shipped order's card (seller steps, buyer tracking) and the buyer's "Ship it
 * to me" picker. Importing this file registers them with t() (enRegistry.ts). Spanish: esDeclShip.ts. (DEC-607: these
 * two files were the last Declutter screens that printed English words from JSX in Spanish too.)
 */
import { addEnglish } from "./enRegistry";

export const enDeclShip = {
  "ship.loadingLabel": "Loading the label.",
  "ship.delivered": "Delivered. You get paid about 2 days later if nothing's wrong.",
  "ship.onItsWay": "On its way. {status}.",
  "ship.inTransit": "In transit",
  "ship.voided": "This sale was cancelled and the label no longer works. Don't ship it. Keep the item; the buyer gets their money back.",
  "ship.making": "Your shipping label is being made.",
  "ship.dropOff": "Drop it off at {carrier}",
  "ship.by": "by {day}",
  "ship.printPack": "Print the label and pack it",
  "ship.shipBy": "Ship by {day}",
  "ship.markedPacked": "Marked packed.",
  "ship.labelLoadFail": "We couldn't load the label.",
  "ship.tracking": "Tracking",
  "ship.printLabel": "Print label",
  "ship.noPrinter": "No printer? Save the label to your phone and print it at a library or the post office. Plain paper is fine.",
  "ship.packed": "Mark as packed",
  "ship.trackLoadFail": "We couldn't load the tracking.",
  "ship.trackingLater": "The tracking number shows here once the label is made.",
  "ship.carrierTracking": "{carrier} tracking",
  "ship.track": "Track",
  "ship.err.address_incomplete": "Fill in the street, city and ZIP.",
  "ship.err.us_only": "Shipping is for US addresses (the 50 states and DC).",
  "ship.err.zip5": "Enter a 5-digit ZIP.",
  "ship.err.not_shippable": "One of these items can't be shipped. Pick another way to get it.",
  "ship.err.parcel_too_big": "These items are too big to ship together. Pick another way to get it.",
  "ship.err.seller_zip_missing": "The seller hasn't set where it ships from yet. Pick another way to get it.",
  "ship.err.no_rates": "No shipping options for this address. Check it, or pick another way to get it.",
  "ship.err.nothing_to_ship": "Nothing from this seller is waiting for checkout.",
  "ship.day1": "about 1 day",
  "ship.dayN": "about {n} days",
  "ship.street": "Street address",
  "ship.street2": "Apt, suite (optional)",
  "ship.city": "City",
  "ship.zip": "ZIP",
  "ship.state": "State",
  "ship.gettingPrices": "Getting prices…",
  "ship.getPrices": "Get prices",
  "ship.shipping": "Shipping",
  "ship.holdsThirty": "Prices hold for 30 minutes.",
} as const;

addEnglish(enDeclShip);
