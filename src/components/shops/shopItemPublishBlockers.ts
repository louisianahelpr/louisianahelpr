/**
 * What a shop item draft still needs before Publish (Audit 11-10 F11), moved out of ShopItemEditor.tsx (componentSizeRatchet,
 * 12-15 lane ml-sho-04). ShopItemEditor re-exports it.
 */
import { plainAmount } from "@/lib/moneyInput";
import { wordInLang } from "@/lib/i18n/inLang";
import { SHOP_ITEM_MAX_PRICE_CENTS } from "@/lib/shops/errors";

/** How many confirmations are still unticked, in words (the item editor and, SMA-21, a custom order's price form). */
export const untickedWords = (n: number): string =>
  wordInLang(n === 1 ? "sed.ie.tick1" : "sed.ie.tick", `Tick ${n === 1 ? "the confirmation" : `the ${n} confirmations`} above.`, { n });

/** Audit 11-10 F11: each thing a draft still needs before Publish, in plain words (the server's own limits). */
export function publishBlockers(x: {
  photos: number; title: string; price: string; unticked: number; cottageNeedsTick: boolean; cottageUnknown: boolean;
  /** A download's file count (S041): 0 blocks Publish (files_required); undefined/null while unknown or not a download. */
  digitalFiles?: number | null;
  /** S2-005: files whose upload never finished its check; any one blocks Publish (files_required). */
  digitalWaiting?: number;
  /** SHO-130: this year's home-kitchen limit is reached, so a home-kitchen item can't publish (cottage_cap_reached). */
  cottageReached?: boolean;
}): string[] {
  const out: string[] = [];
  const less = 3 - x.photos;
  const more = x.photos - 12;
  if (x.photos < 3) out.push(wordInLang(less === 1 ? "sed.ie.addPhoto1" : "sed.ie.addPhotos", `Add ${less} more photo${less === 1 ? "" : "s"} (3 to 12).`, { n: less }));
  if (x.photos > 12) out.push(wordInLang(more === 1 ? "sed.ie.removePhoto1" : "sed.ie.removePhotos", `Remove ${more} photo${more === 1 ? "" : "s"} (3 to 12).`, { n: more }));
  const t = x.title.trim().length;
  if (t < 3 || t > 80) out.push(wordInLang("sed.ie.needTitle", "Give it a title of 3 to 80 characters."));
  // Read the price the way the save does (src/lib/moneyInput.ts), so "1,200" never blocks Publish.
  const price = plainAmount(x.price) ?? "";
  if (!/^\d+(\.\d{1,2})?$/.test(price) || Number(price) <= 0) out.push(wordInLang("sed.ie.needPrice", "Enter a price."));
  // S041: the server's own range (invalid_price), said here instead of a refusal toast after Publish.
  else if (Math.round(Number(price) * 100) < 100 || Math.round(Number(price) * 100) > SHOP_ITEM_MAX_PRICE_CENTS) {
    const max = `$${(SHOP_ITEM_MAX_PRICE_CENTS / 100).toLocaleString("en-US")}`;
    out.push(wordInLang("sed.ie.priceRange", `Set a price from $1 to ${max}.`, { max }));
  }
  if (x.digitalWaiting) out.push(wordInLang(x.digitalWaiting === 1 ? "sed.ie.fileWaiting1" : "sed.ie.fileWaiting", `${x.digitalWaiting === 1 ? "A file isn't" : `${x.digitalWaiting} files aren't`} checked yet. Tap Check it or remove ${x.digitalWaiting === 1 ? "it" : "them"} below.`, { n: x.digitalWaiting }));
  else if (x.digitalFiles === 0) out.push(wordInLang("sed.ie.needFiles", "Add 1 to 5 files for buyers to download."));
  if (x.unticked > 0) out.push(untickedWords(x.unticked));
  if (x.cottageNeedsTick) out.push(wordInLang("sed.ie.cottageTick", "Confirm this year's home-kitchen sales above."));
  if (x.cottageUnknown) out.push(wordInLang("sed.ie.cottageWait", "Wait for this year's home-kitchen limit to load."));
  if (x.cottageReached) out.push(wordInLang("sed.ie.capReachedBlocker", "Home-kitchen items can be listed again in January."));
  return out;
}
