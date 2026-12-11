/**
 * The buyer's pickup-place picker and the order's pickup place in English (F260q): DeclutterPorchPlaces.tsx. One panel's
 * words, imported by that panel only, so they are inlined into its chunk (Q178); it rides with the item page's buy,
 * trade and free-claim screens and the order views, which load different dictionaries. Spanish: esPorchPlaces.ts.
 */
import { addEnglish } from "./enRegistry";

export const enPorchPlaces = {
  "ppk.loadErr": "We couldn't load the pickup places.",
  "ppk.loadOneErr": "We couldn't load the pickup place.",
  "ppk.loading": "Loading them…",
  "ppk.helprPicks": "Where the Helpr picks it up",
  "ppk.place": "Pickup place",
  "ppk.pick": "Pick a pickup place",
  "ppk.afterPay": "You get the exact address after you pay.",
  "ppk.afterConfirm": "You get the exact address once you confirm.",
  "ppk.orderPlace": "Pickup place:",
  // Fix queue 12-03 Q1-06 (DEC-159): a door-pickup seller with more than one place sees the one the buyer picked.
  "ppk.doorPlace": "The buyer comes to:",
  // FTU-0850 (owner 2026-12-11): post from anywhere, confirm the spot before the first pickup.
  "ppk.spot.head": "Confirm your pickup spot",
  "ppk.spot.sale": "The map couldn't find {address}. When you're there, tap the button. Your buyer gets the address and this spot for directions, and you can mark the item ready.",
  "ppk.spot.place": "The map couldn't find this house. When you're there, tap the button. A buyer who pays gets the address and this spot for directions. A delivery Helpr gets them when they take the job.",
  "ppk.spot.btn": "I'm at this address",
  "ppk.spot.btnAria": "I'm at this address, use my location",
  "ppk.spot.finding": "Finding you…",
  "ppk.spot.done": "Got it. Your pickup spot is confirmed.",
  "ppk.spot.return": "The map couldn't find {address}. When you're there, tap the button. Then we can check the item came back to the right place.",
} as const;

addEnglish(enPorchPlaces);
