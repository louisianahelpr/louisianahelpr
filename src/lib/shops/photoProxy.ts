/**
 * A shop photo by id, through the shop-photo edge function. It serves the image only while the shop is link-visible
 * and never says the storage path, which starts with the owner's user id. SHO-047 (20261209084126): a member who is
 * not the owner gets photo ids only (shops_get_shop, shops_shop_items, shops_browse), so every screen they see draws
 * from here, as the public link page does. No other imports, so a screen that is not Shops (search) can use it.
 *
 * `square` asks a width x width crop (the function's sq=1), for a round logo or a search thumbnail.
 */
export function shopPhotoProxyUrl(photoId: string, kind: "shop" | "item", width = 640, square = false): string {
  const base = String(import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/$/, "");
  return `${base}/functions/v1/shop-photo?id=${encodeURIComponent(photoId)}&kind=${kind}&w=${width}${square ? "&sq=1" : ""}`;
}
