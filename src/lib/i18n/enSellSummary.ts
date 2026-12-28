/**
 * The words of the Sell form's summary card (sell.*), in English (F260q). Their own file, not enDeclPanels.ts: the item page's first load and Selling
 * show none of them (Q178, Builder 2 11-11). Importing this file registers them with t() (enRegistry.ts).
 * Spanish: esDeclPanels.ts.
 */
import { addEnglish } from "./enRegistry";

export const enSellSummary = {
  "sell.yourListing": "Your listing",
  "sell.writing": "We're writing it from your photos.",
  "sell.wrote": "Tap Edit on any line to change it.",
  "sell.checkEach": "Check each line, or tap Write my listing above.",
  "sell.addPhotos": "No photos yet? You can fill it in yourself.",
  "sell.filling": "We're filling this in…",
  "sell.done": "Done",
  "sell.add": "Add",
  "sell.edit": "Edit",
  "sell.title": "Title",
  "sell.titlePlaceholder": "e.g. Oak rocking chair",
  "sell.limit": " · That's the limit.",
  "sell.price": "Price",
  "sell.free": "Free",
  "sell.chargeForIt": "Charge for it",
  "sell.category": "Category",
  "sell.condition": "Condition",
  "sell.condClash": "Your title says it's used or worn. Like new means it looks unused. Pick the one that fits.",
  "sell.size": "Size",
  "sell.details": "Details",
  "sell.detailsPlaceholder": "Anything else buyers should know (optional)",
  // V-230: Details is the one optional row, and says so.
  "sell.detailsOptional": "Details (optional)",
} as const;

addEnglish(enSellSummary);
