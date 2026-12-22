import { shopPhotoBase } from "@/lib/shopPhotoBase";

/**
 * SHO-020 (20261209083627): a Shops Browse card's photo, by the signed ref shops_browse answers (logo_ref, cover_ref),
 * through the shop-photo edge function. Never a storage path: a shop photo's path starts with the owner's user id.
 * "square": a width x width crop (the round logo, a search row's thumb); "wide": the card's 2:1 cover.
 */
export function shopBrowsePhotoUrl(ref: string, width: number, shape: "square" | "wide"): string {
  return `${shopPhotoBase()}?r=${encodeURIComponent(ref)}&w=${width}&${shape === "square" ? "sq" : "wide"}=1`;
}
