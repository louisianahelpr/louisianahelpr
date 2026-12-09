/**
 * Shops client calls (docs/specs/local-shops-prep.md; migration
 * 20261017061155_shops_profiles). Every write is a shops_* RPC (no client role
 * can write a shop table); each one refuses server-side without the 'shops'
 * switch, so this file is never the protection. Screens turn errors into
 * plain words with shopsErrorMessage().
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { rpcErrorMessage } from "./rpcErrorCopy";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import type { CustomOrderMode } from "./orders";
import { cleanListingPhoto, LISTING_PHOTO_UPLOAD_TYPES } from "@/lib/declutter/photos";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { removeShopObjects } from "./storageCleanup";
import { checkShopPhotoBytes } from "./photoByteCheck";
import { squareCropLogo } from "./logoCrop";
import { SHOP_LINK_KINDS, type ShopLinkKind, type ShopLinks } from "./links";

/** Shop photos live in job-photos under <owner uid>/shops/ (purged with the account). */
const SHOP_PHOTO_BUCKET = "job-photos";

function rpcData<T>(result: { data: T; error: { message: string } | null }, words: (e: unknown) => string | null): T {
  if (!result.error) return result.data;
  try {
    unwrap(result);
  } catch (thrown) {
    const e = thrown as Error & { userMessage?: string };
    const msg = words(thrown);
    if (msg && Object.isExtensible(e)) e.userMessage = msg;
    throw e;
  }
  return result.data;
}

export interface ShopBadges {
  id_checked: boolean;
  licensed: boolean;
  insured: boolean;
  registered: boolean;
  permit: boolean;
}

export interface ShopHour {
  weekday: number;
  opens: string;
  closes: string;
}

export type ShopPhotoKind = "logo" | "cover" | "gallery";

interface ShopPhoto {
  id: string;
  kind: ShopPhotoKind;
  /** SHO-047 (20261209084126): the owner's own read only (a path starts with the owner's user id). Anyone else shows
   * the photo by id through the shop-photo function (publicPhotoUrl). */
  storage_path?: string;
  position: number;
}

export interface ShopPage {
  id: string;
  /** SHO-047 (20261209084126): the owner's own read only; null to anyone else. */
  owner_id?: string | null;
  name: string;
  about: string;
  category: string;
  /** SHO-156 (20261206213619): the category's words. Missing from an older server: read from the category list. */
  category_label?: string | null;
  parishes_served: string[];
  area_label: string;
  storefront: boolean;
  /** SHO-047 (20261209084126): the exact pin, the owner's own read only; null to anyone else. */
  pin_lat?: number | null;
  pin_lng?: number | null;
  offers_selling: boolean;
  offers_quotes: boolean;
  /** SHO-322 (20261203154755): buyers can ask for a custom order (switch on, a pickup address and an open day).
   * Missing from an older server: read as unknown. */
  takes_custom?: boolean;
  /** SHO-038 (12-03): the shop can take an order at all (it has a pickup address; the server refuses every order
   * without one). Missing from an older server: read as unknown, so the page behaves as before. */
  takes_orders?: boolean;
  paused: boolean;
  badges: ShopBadges;
  rating: number | null;
  review_count: number;
  follower_count: number;
  following: boolean;
  mine: boolean;
  sos_number: string | null;
  /** SHO-037 (20261206172709): where the owner's own number stands; null to anyone else, missing from an older server. */
  sos_status?: "waiting" | "registered" | "not_found" | null;
  hidden: boolean | null;
  hidden_reason: string | null;
  hours: ShopHour[];
  photos: ShopPhoto[];
  /** Social pages (20261203192627): the shop's Instagram, Facebook and TikTok links. null for a paused or hidden shop
   * a visitor reads (the owner always reads their own); missing from an older server. */
  links?: ShopLinks | null;
  created_at: string;
}

export interface ShopCard {
  id: string;
  name: string;
  category: string;
  area_label: string;
  pin_lat: number;
  pin_lng: number;
  paused: boolean;
  miles: number | null;
  rating: number | null;
  review_count: number;
  badges: ShopBadges;
  /** SHO-047 (20261209084126): logo_path and cover_path come only on the member's own shop (a path starts with the
   * owner's user id); every card gets logo_id and cover_id, shown through the shop-photo function. The ids are missing
   * from an older server. */
  logo_path: string | null;
  logo_id?: string | null;
  cover_id?: string | null;
  /** SHO-011 (20261207124247): the card's cover, hours, category name and group come with the row, in one read. Missing
   * from an older server: the card then shows no cover and no hours. */
  cover_path?: string | null;
  hours?: ShopHour[];
  category_label?: string;
  group_slug?: string;
}

export interface ShopCategory {
  slug: string;
  group_slug: string;
  group_label: string;
  label: string;
  position: number;
}

export interface ShopFields {
  name: string;
  about: string;
  category: string;
  parishesServed: string[];
  areaLabel: string;
  storefront: boolean;
  pinLat: number;
  pinLng: number;
  offersSelling: boolean;
  offersQuotes: boolean;
  sosNumber: string;
}

export async function fetchShopCategories(): Promise<ShopCategory[]> {
  const rows = unwrap(
    await supabase.from("shop_categories").select("slug, group_slug, group_label, label, position").order("position", { ascending: true }),
  );
  return (rows ?? []) as ShopCategory[];
}

/** One Browse page: shops_browse returns at most 60 rows (LEAST(p_limit, 60)); S043 pages on with p_offset. */
export const SHOPS_BROWSE_PAGE = 60;
/** S043: how long Browse waits after the last key before it asks the server to search. */
export const SHOPS_SEARCH_WAIT_MS = 300;
/** query (S043): shops_browse matches every word in the shop's name, category, area or a live item's title. */
export async function browseShops(args: {
  lat: number | null;
  lng: number | null;
  category?: string | null;
  group?: string | null;
  offset?: number;
  query?: string;
}): Promise<ShopCard[]> {
  const rows = rpcData(
    await supabase.rpc("shops_browse", {
      p_lat: args.lat as number,
      p_lng: args.lng as number,
      ...(args.category ? { p_category: args.category } : {}),
      ...(args.group ? { p_group: args.group } : {}),
      p_limit: SHOPS_BROWSE_PAGE,
      ...(args.offset ? { p_offset: args.offset } : {}),
      ...(args.query?.trim() ? { p_query: args.query.trim().slice(0, 80) } : {}),
    }),
    (e) => rpcErrorMessage("shops_browse", e),
  );
  return (rows ?? []) as unknown as ShopCard[];
}

export async function fetchShop(shopId: string): Promise<ShopPage> {
  return rpcData(await supabase.rpc("shops_get_shop", { p_shop_id: shopId }), (e) => rpcErrorMessage("shops_get_shop", e)) as unknown as ShopPage;
}

export async function fetchMyShopId(): Promise<string | null> {
  return (rpcData(await supabase.rpc("shops_my_shop_id"), (e) => rpcErrorMessage("shops_my_shop_id", e)) as string | null) ?? null;
}

/**
 * SHO-004 (L91): the member's own shop id while Shops is switched off for them. shops_my_shop_id refuses then
 * (require_feature), but the shops row's read policy always lets an owner read their own row, so the dashboard can
 * still finish its open orders (ShopsGate allowOpenOrders, ShopDashboardView).
 */
export async function fetchOwnShopIdWhilePaused(userId: string): Promise<string | null> {
  // SHO-047 (20261209084126): members can no longer select or filter on shops.owner_id, so this asks
  // shops_own_open_shop_id (the caller's own open shop, no Shops switch check). The REST read below is only for a
  // database that does not have it yet (PGRST202), where it still works.
  const res = await supabase.rpc("shops_own_open_shop_id");
  if (!isMissingRpcNamed(res.error, "shops_own_open_shop_id")) {
    return (rpcData(res, (e) => rpcErrorMessage("shops_own_open_shop_id", e)) as string | null) ?? null;
  }
  // SHO-036: a closed shop (soft close, 20261207103734) is no shop.
  const row = unwrap(await supabase.from("shops").select("id").eq("owner_id", userId).is("closed_at", null).maybeSingle());
  return (row as { id?: string } | null)?.id ?? null;
}

export async function saveMyShop(f: ShopFields): Promise<string> {
  return rpcData(
    await supabase.rpc("shops_save_my_shop", {
      p_name: f.name,
      p_about: f.about,
      p_category: f.category,
      p_parishes_served: f.parishesServed,
      p_area_label: f.areaLabel,
      p_storefront: f.storefront,
      p_pin_lat: f.pinLat,
      p_pin_lng: f.pinLng,
      p_offers_selling: f.offersSelling,
      p_offers_quotes: f.offersQuotes,
      p_sos_number: f.sosNumber,
    }),
    (e) => rpcErrorMessage("shops_save_my_shop", e),
  ) as string;
}

/**
 * SHO-048 (deep audit 12-03, migration 20261206204014): the shop's fields, its open hours and (when the box changed)
 * the custom-orders switch in ONE call, shops_save_my_shop_all, so they save together or not at all. `customOrders`
 * null leaves the switch as it is. A database that has not deployed it yet (PGRST202, migrations land on merge) gets
 * the three calls it had before.
 */
export async function saveMyShopAll(f: ShopFields, hours: ShopHour[], customOrders: CustomOrderMode | null): Promise<string> {
  const p_hours = hours.map((h) => ({ weekday: h.weekday, opens: h.opens, closes: h.closes }));
  const res = await supabase.rpc("shops_save_my_shop_all", {
    p_name: f.name,
    p_about: f.about,
    p_category: f.category,
    p_parishes_served: f.parishesServed,
    p_area_label: f.areaLabel,
    p_storefront: f.storefront,
    p_pin_lat: f.pinLat,
    p_pin_lng: f.pinLng,
    p_offers_selling: f.offersSelling,
    p_offers_quotes: f.offersQuotes,
    p_sos_number: f.sosNumber,
    p_hours,
    ...(customOrders ? { p_custom_orders: customOrders } : {}),
  });
  if (res.error && isMissingRpcNamed(res.error, "shops_save_my_shop_all")) {
    const id = await saveMyShop(f);
    await setShopHours(hours);
    if (customOrders) {
      const { setCustomOrders } = await import("./orders");
      await setCustomOrders(customOrders);
    }
    return id;
  }
  return rpcData(res, (e) => rpcErrorMessage("shops_save_my_shop_all", e)) as string;
}

/**
 * Social pages (20261203192627): save the shop's three links in one write (shops_set_my_links). The server checks each
 * box again (shop_link_normalize) and stores the canonical https link, or null for an empty box. A refused box comes
 * back with its code as the message and the box in DETAIL: the thrown error carries both as linkCode and linkKind,
 * so the edit form shows the refusal under that box.
 */
export async function setMyShopLinks(links: Record<ShopLinkKind, string>): Promise<ShopLinks> {
  const res = await supabase.rpc("shops_set_my_links", {
    p_instagram: links.instagram,
    p_facebook: links.facebook,
    p_tiktok: links.tiktok,
  });
  if (res.error) {
    const detail = (res.error as { details?: unknown }).details;
    const kind = SHOP_LINK_KINDS.find((k) => k === detail);
    const code = res.error.message.trim();
    try {
      rpcData(res, (e) => rpcErrorMessage("shops_set_my_links", e));
    } catch (thrown) {
      if (kind && /^link_[a-z_]+$/.test(code) && Object.isExtensible(thrown)) {
        Object.assign(thrown as object, { linkKind: kind, linkCode: code });
      }
      throw thrown;
    }
  }
  return res.data as unknown as ShopLinks;
}

export async function setShopHours(hours: ShopHour[]): Promise<number> {
  return rpcData(await supabase.rpc("shops_set_hours", { p_hours: hours.map((h) => ({ weekday: h.weekday, opens: h.opens, closes: h.closes })) }), (e) => rpcErrorMessage("shops_set_hours", e)) as number;
}

export async function setShopPaused(paused: boolean): Promise<boolean> {
  return rpcData(await supabase.rpc("shops_set_paused", { p_paused: paused }), (e) => rpcErrorMessage("shops_set_paused", e)) as boolean;
}

export async function setShopFollow(shopId: string, follow: boolean): Promise<boolean> {
  return rpcData(await supabase.rpc("shops_set_follow", { p_shop_id: shopId, p_follow: follow }), (e) => rpcErrorMessage("shops_set_follow", e)) as boolean;
}

export function shopPhotoUrl(path: string): string {
  return supabase.storage.from(SHOP_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
}

/**
 * SHO-016: a shop photo at the size a card draws it (Storage's image transform, WebP where the browser takes it), never
 * the original (up to 1920 px, 350-560 KB each on Declutter's like photos). Same crop and quality as photoCardUrl.
 */
export function shopCardPhotoUrl(path: string, width: number, height: number): string {
  return supabase.storage
    .from(SHOP_PHOTO_BUCKET)
    .getPublicUrl(path, { transform: { width, height, resize: "cover", quality: 55 } }).data.publicUrl;
}

/** `<owner uid>/shops/<nonce>.jpg`: the folder the server's attach check and the account purge both read. */
function shopPhotoPath(ownerId: string, nonce: string): string {
  const safe = nonce.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 60) || "photo";
  return `${ownerId}/shops/${safe}.jpg`;
}

/**
 * Remove storage objects the server detached. The rows are already gone; a
 * failed or short object delete leaves an unattached object, public by URL,
 * that the owner's account deletion still removes (<uid>/shops/), so it is
 * counted and reported (removeShopObjects; lh-silent-failure re-review).
 */
async function removeObjects(paths: string[]): Promise<void> {
  await removeShopObjects(SHOP_PHOTO_BUCKET, paths, "photo objects");
}

/**
 * Clean (re-encode, no location metadata), upload and attach one photo. The
 * object is uploaded first (the server attaches only an object that exists
 * and is the owner's); when the attach is refused the object is deleted again.
 */
export async function addShopPhoto(ownerId: string, kind: ShopPhotoKind, file: File): Promise<void> {
  // The logo is the shop's avatar everywhere: square-cropped once, before cleaning (SH12).
  const cleaned = await cleanListingPhoto(kind === "logo" ? await squareCropLogo(file) : file);
  if (!LISTING_PHOTO_UPLOAD_TYPES.includes(cleaned.type)) throw new Error("photo_not_uploaded");
  const nonce = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
  const path = shopPhotoPath(ownerId, nonce);
  const bucket = supabase.storage.from(SHOP_PHOTO_BUCKET);
  const { error: upErr } = await bucket.upload(path, cleaned, {
    contentType: "image/jpeg",
    upsert: false,
    // A fresh random name per upload: the object never changes (Q655).
    cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL,
  });
  if (upErr) throw new Error("photo_not_uploaded");
  // Q1956: the server reads the photo's own bytes before the attach takes it.
  await checkShopPhotoBytes(SHOP_PHOTO_BUCKET, path);
  const { data, error } = await supabase.rpc("shops_attach_photo", { p_kind: kind, p_storage_path: path });
  if (error) {
    await removeShopObjects(SHOP_PHOTO_BUCKET, [path], "refused photo upload");
    const words = rpcErrorMessage("shops_attach_photo", error);
    throw Object.assign(new Error(error.message), error, words ? { userMessage: words } : {});
  }
  const replaced = (data as { replaced_path?: string | null } | null)?.replaced_path;
  if (replaced) await removeObjects([replaced]);
}

export async function removeShopPhoto(photoId: string): Promise<void> {
  const path = rpcData(await supabase.rpc("shops_remove_photo", { p_photo_id: photoId }), (e) => rpcErrorMessage("shops_remove_photo", e));
  await removeObjects(path ? [path as string] : []);
}

export async function closeMyShop(): Promise<void> {
  const paths = rpcData(await supabase.rpc("shops_close_my_shop"), (e) => rpcErrorMessage("shops_close_my_shop", e));
  await removeObjects((paths ?? []) as string[]);
}
