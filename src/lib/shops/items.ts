/**
 * Shop items, client calls and the words the maker ticks (Shops slice 2,
 * migration 20261017061157_shops_items; docs/specs/local-shops-prep.md
 * L5-L22, L51, L52 and the dated D1-D11 defaults). Every write is a shops_*
 * RPC; each refuses server-side without the 'shops' switch, so this file is
 * never the protection. No orders, checkout or money here (S3).
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { wordInLang } from "@/lib/i18n/inLang";
import { rpcErrorMessage } from "./rpcErrorCopy";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { shopWords } from "./shopWords";
import { blobToBase64, cleanListingPhoto, LISTING_PHOTO_UPLOAD_TYPES } from "@/lib/declutter/photos";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { removeShopObjects } from "./storageCleanup";
import { checkShopPhotoBytes } from "./photoByteCheck";
import { SHOP_ITEM_TYPES, type ShopItemKind } from "../../../supabase/functions/declutter-ai-draft/shopItemSanitize";

export { SHOP_ITEM_TYPES, type ShopItemKind };

/** Item photos live in job-photos under <owner uid>/shop-items/<item id>/ (purged with the account). */
const ITEM_PHOTO_BUCKET = "job-photos";

export type ShopItemStatus = "draft" | "pending_review" | "live" | "withdrawn" | "rejected";

export const SHOP_ITEM_KIND_LABEL: Record<ShopItemKind, string> = {
  made: "Made by me",
  home_food: "Home-kitchen food",
  farm: "From my farm or yard",
  service: "A service I do",
  rental: "Something I rent out",
  digital: "Digital download",
};

export const SHOP_ITEM_TYPE_LABEL: Record<string, string> = {
  candles: "Candles",
  crafts: "Crafts",
  decor: "Decor",
  furniture: "Furniture",
  adult_clothing: "Clothing (adult)",
  art: "Art",
  // SHO-147 (20261217013748).
  jewelry: "Jewelry",
  accessories: "Bags and accessories",
  baked_goods: "Baked goods",
  candy: "Candy",
  cane_syrup: "Cane syrup",
  dried_mixes: "Dry mixes",
  honey: "Honey",
  jams_jellies: "Jams, jellies and preserves",
  pickles: "Pickles and acidified foods",
  sauces_syrups: "Sauces and syrups",
  spices: "Spices",
  eggs: "Eggs (own hens)",
  produce: "Fruit and vegetables (whole, uncut)",
  home_service: "Home services",
  trade_work: "Trade work",
  beauty_service: "Beauty and grooming",
  fitness_service: "Health and fitness",
  pet_care: "Pet care",
  lessons: "Lessons and classes",
  pro_service: "Professional services",
  outdoor_work: "Yard and outdoor work",
  event_service: "Events and parties",
  item_repair: "Repair of an item",
  fabric_cleaning: "Carpet or furniture cleaning",
  clothes_cleaning: "Laundry or dry cleaning",
  clothing_alterations: "Clothing alterations",
  equipment_rental: "Equipment and tools",
  party_rental: "Tables, chairs and tents",
  digital_coloring: "Coloring books and pages",
  digital_book: "E-books and guides",
  digital_printable: "Printables and planners",
  digital_pattern: "Patterns and templates",
  digital_art: "Digital art and prints",
};

/**
 * The confirmation each statement key stands for (L7, L9, L10, L12-L16;
 * R.S. 40:4.9). The server's shop_item_required_statements decides which a
 * kind needs; src/test/shopsItems.test.ts holds the two lists equal.
 */
export const SHOP_ITEM_STATEMENTS: Record<string, string> = {
  made_by_me: "I made this myself.",
  new_not_used: "It is new, not used or second-hand (used things go in Declutter).",
  not_for_children: "It is not a toy or an item made for babies or children.",
  not_skin_product: "It is not soap, lotion, a balm or another skin product.",
  not_banned: "It is not on the list of things Shops cannot sell (alcohol, CBD or THC, vapes, raw milk, medicines, live animals, weapons).",
  made_in_my_home_kitchen: "I made it in my own home kitchen, and nobody I pay helps make it.",
  low_risk_no_meat_fish: "It is on Louisiana's home-kitchen list and has no meat, poultry, fish or seafood in it.",
  label_says_home_kitchen: "My package label says it was made in a home kitchen that is not licensed or inspected by the health department.",
  kitchen_rules: "My kitchen is clean, no pets are in it while I cook, and anything that spoils is kept at 45°F or colder.",
  no_cbd_or_alcohol: "It has no CBD, THC or alcohol in it.",
  sales_tax_registered: "I am registered to collect sales tax in my parish.",
  own_hens: "These eggs are from my own hens.",
  kept_cold: "I keep the eggs cold (45°F or colder) until pickup.",
  no_cracked_dirty: "I take out cracked or dirty eggs.",
  home_grown: "I grew it myself.",
  whole_uncut: "It is whole and uncut (cut or cooked produce needs a permit).",
  i_do_this_work: "I or my business do this work.",
  licensed_if_needed: "If Louisiana needs a licence for this work, I have it.",
  i_own_it: "I own what I rent out.",
  safe_to_use: "It is clean, works and is safe to use, and I show the renter how to use it.",
  not_inflatable: "It is not a bounce house or another inflatable (those need state inspection papers, coming later).",
  i_own_the_rights: "I made this, or I have the right to sell it (it is not copied from someone else's book, art or pattern).",
  file_matches_listing: "The files are what this listing describes, and they open.",
};

/**
 * Service types whose tax answer comes from the type (shop_item_subtypes.tax_kind, 20261105235833): the work Louisiana
 * taxes. Every other service type is untaxed labour, so a repair listed under a general type would go untaxed by
 * mistake: the editor shows SERVICE_TYPE_HINT under those (lead 11-05, after H8's money review).
 */
export const SHOP_TAXED_SERVICE_TYPES: readonly string[] = ["item_repair", "fabric_cleaning", "clothes_cleaning", "clothing_alterations"];
/**
 * SHO-355 (fix queue 12-03 Q1-24): the service types that hand a thing back to the buyer (a repaired item, cleaned or
 * altered clothes, a cleaned rug), so a delivery can carry it. Every other service (a haircut, a lesson, lawn care) has
 * nothing to deliver, and neither does work done at the buyer's place. shop-checkout applies the same rule
 * (service_no_delivery): on the frozen line a hand-back service is the one with a tax_kind.
 */
export const SHOP_HAND_BACK_SERVICE_TYPES: readonly string[] = ["item_repair", "clothes_cleaning", "clothing_alterations", "fabric_cleaning"];
/** True when this item can't be delivered: work at the buyer's place, or a service with nothing to hand back. */
export function hasNothingToDeliver(item: Pick<ShopItem, "kind" | "subtype" | "at_buyer">): boolean {
  return item.at_buyer === true || (item.kind === "service" && !SHOP_HAND_BACK_SERVICE_TYPES.includes(item.subtype));
}
const SERVICE_TYPE_HINT = "Fixing an item someone brings you? Choose Repair of an item.";
/** The hint under the Type picker, or null: only for a general (untaxed) service type. */
export function serviceTypeHint(kind: ShopItemKind, subtype: string): string | null {
  return kind === "service" && !SHOP_TAXED_SERVICE_TYPES.includes(subtype) ? SERVICE_TYPE_HINT : null;
}

/** The statements the maker ticks for this kind and type, in order. Mirrors shop_item_required_statements. */
export function requiredStatements(kind: ShopItemKind, subtype: string): string[] {
  if (kind === "made") return ["made_by_me", "new_not_used", "not_for_children", "not_skin_product", "not_banned"];
  if (kind === "home_food") {
    return ["made_in_my_home_kitchen", "low_risk_no_meat_fish", "label_says_home_kitchen", "kitchen_rules", "no_cbd_or_alcohol", "sales_tax_registered", "not_banned"];
  }
  if (kind === "service") return ["i_do_this_work", "licensed_if_needed", "not_banned"];
  if (kind === "rental") return ["i_own_it", "safe_to_use", "not_inflatable", "not_banned"];
  if (kind === "digital") return ["i_own_the_rights", "file_matches_listing", "not_banned"];
  if (subtype === "eggs") return ["own_hens", "kept_cold", "no_cracked_dirty", "not_banned"];
  return ["home_grown", "whole_uncut", "not_banned"];
}

/** L7: the notice the app shows on every home-food item (R.S. 40:4.9 D(1)). */
export const HOME_KITCHEN_NOTICE =
  "Made in a home kitchen that is not licensed or inspected by the Louisiana Department of Health.";

/**
 * The same notice as ONE compact line on each item card (lead 2026-10-19:
 * keep it on every card, one short line so the grid stays short). It is the
 * mark the full statement at the top of the shop's Items names ("Items marked
 * home kitchen: made in a home kitchen that is not licensed or inspected...");
 * screen readers get the full HOME_KITCHEN_NOTICE on every card. Two words
 * because a card is ~85px of text at 320 ("Home kitchen, not inspected"
 * truncated to "Home kitche..." there and "...not ..." at 375, measured).
 */
export const HOME_KITCHEN_CARD_LINE = "Home kitchen";

interface ShopItemPhoto {
  id: string;
  /** SHO-047: the shop's own owner only; everyone else gets photo_ref (the signed ref shop-photo serves). */
  storage_path?: string;
  photo_ref?: string;
  position: number;
}

export interface ShopItem {
  id: string;
  kind: ShopItemKind;
  subtype: string;
  status: ShopItemStatus;
  title: string;
  description: string;
  price_cents: number;
  lead_time_days: number;
  stock_count: number | null;
  home_kitchen: boolean;
  /** SSH-08: home food the shop can't take orders for right now (the January pause or the yearly limit). */
  orders_closed?: boolean;
  /** H8 (b): the shop does this carpet or furniture cleaning at the buyer's place (shops_shop_items). */
  at_buyer?: boolean;
  photos: ShopItemPhoto[];
}

export interface ShopItemFields {
  kind: ShopItemKind;
  subtype: string;
  title: string;
  description: string;
  priceCents: number;
  leadTimeDays: number;
  stockCount: number | null;
}

export interface CottageStatus {
  year: number;
  cap_cents: number;
  sales_cents: number;
  warn: boolean;
  reached: boolean;
  confirmed: boolean;
}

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

export async function fetchShopItems(shopId: string): Promise<ShopItem[]> {
  const rows = rpcData(await supabase.rpc("shops_shop_items", { p_shop_id: shopId }), (e) => rpcErrorMessage("shops_shop_items", e));
  return (rows ?? []) as unknown as ShopItem[];
}

const itemArgs = (f: ShopItemFields) => ({
  p_kind: f.kind,
  p_subtype: f.subtype,
  p_title: f.title,
  p_description: f.description,
  p_price_cents: f.priceCents,
  p_lead_time_days: f.leadTimeDays,
  // The generated type says number; NULL (made to order) is what the RPC takes.
  p_stock_count: f.stockCount as number,
});

export async function createShopItem(f: ShopItemFields): Promise<string> {
  return rpcData(await supabase.rpc("shops_create_item", itemArgs(f)), (e) => rpcErrorMessage("shops_create_item", e)) as string;
}

/**
 * SHO-111: `expectedStock` is the stock count the form loaded (null: it had none). The server keeps a count an order
 * moved since then, and refuses a changed one (stock_changed), so a save never undoes an accepted order. Left out,
 * the server writes what is sent (the old behaviour).
 */
const expectedArg = (expectedStock: number | null | undefined) =>
  expectedStock === undefined ? {} : { p_expected_stock: expectedStock as number };

export async function updateShopItem(itemId: string, f: ShopItemFields, expectedStock?: number | null): Promise<string> {
  return rpcData(
    await supabase.rpc("shops_update_item", { p_item_id: itemId, ...itemArgs(f), ...expectedArg(expectedStock) }),
    (e) => rpcErrorMessage("shops_update_item", e),
  ) as string;
}

export async function setShopItemStock(itemId: string, stockCount: number | null, leadTimeDays: number, expectedStock?: number | null): Promise<void> {
  rpcData(
    await supabase.rpc("shops_set_item_stock", {
      p_item_id: itemId, p_stock_count: stockCount as number, p_lead_time_days: leadTimeDays, ...expectedArg(expectedStock),
    }),
    (e) => rpcErrorMessage("shops_set_item_stock", e),
  );
}

/** H8 (b): the owner's answer to "Where do you do this work?" for a carpet or furniture cleaning item. */
export async function setShopItemAtBuyer(itemId: string, atBuyer: boolean): Promise<void> {
  rpcData(
    await supabase.rpc("shops_set_item_at_buyer", { p_item_id: itemId, p_at_buyer: atBuyer }),
    (e) => rpcErrorMessage("shops_set_item_at_buyer", e),
  );
}

/** The shop's daily order limit (L22), or null when none is set. */
export async function fetchDailyOrderCap(shopId: string): Promise<number | null> {
  const row = unwrap(await supabase.from("shops").select("daily_order_cap").eq("id", shopId).maybeSingle());
  return (row as { daily_order_cap: number | null } | null)?.daily_order_cap ?? null;
}

export async function setDailyOrderCap(cap: number | null): Promise<void> {
  rpcData(await supabase.rpc("shops_set_daily_order_cap", { p_cap: cap as number }), (e) => rpcErrorMessage("shops_set_daily_order_cap", e));
}

export async function attestShopItem(itemId: string, statements: string[]): Promise<void> {
  rpcData(await supabase.rpc("shops_attest_item", { p_item_id: itemId, p_statements: statements }), (e) => rpcErrorMessage("shops_attest_item", e));
}

export async function publishShopItem(itemId: string): Promise<"pending_review" | "live"> {
  return rpcData(await supabase.rpc("shops_publish_item", { p_item_id: itemId }), (e) => rpcErrorMessage("shops_publish_item", e)) as "pending_review" | "live";
}

/**
 * The owner's own item's review. SHO-112 (20261206180247): why a held item waits: the word check's sentence, whether a
 * photo waits for a person, and the end of the 30-day check after a rejection (null when none is ahead).
 */
export interface MyItemReview {
  review_note: string | null;
  /** shops_my_item_review returns these two as well (its Returns row in integrations/supabase/types.ts). */
  ai_checked?: boolean;
  attested?: boolean;
  ai_flagged: boolean;
  text_flagged: boolean;
  text_flag_reason?: string | null;
  photo_flagged?: boolean;
  hold_until?: string | null;
}

export async function fetchMyItemReview(itemId: string): Promise<MyItemReview | null> {
  const rows = rpcData(await supabase.rpc("shops_my_item_review", { p_item_id: itemId }), (e) => rpcErrorMessage("shops_my_item_review", e));
  return ((rows ?? []) as MyItemReview[])[0] ?? null;
}

export async function fetchCottageStatus(): Promise<CottageStatus> {
  return rpcData(await supabase.rpc("shops_my_cottage_status"), (e) => rpcErrorMessage("shops_my_cottage_status", e)) as unknown as CottageStatus;
}

export async function confirmCottageYear(): Promise<number> {
  return rpcData(await supabase.rpc("shops_confirm_cottage_year"), (e) => rpcErrorMessage("shops_confirm_cottage_year", e)) as number;
}

export function itemPhotoUrl(path: string): string {
  return supabase.storage.from(ITEM_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
}

/**
 * Remove storage objects the server detached. The rows are already gone; an
 * object left behind is unattached (the owner's delete policy, a retry, or
 * the account deletion removes it, <uid>/shop-items/), but it stays public
 * by URL until then, so a short count is reported (removeShopObjects).
 */
async function removeObjects(paths: string[]): Promise<void> {
  await removeShopObjects(ITEM_PHOTO_BUCKET, paths, "item photo objects");
}

/**
 * Clean (re-encode, no location metadata: Declutter's cleanListingPhoto),
 * upload and attach one photo to a DRAFT item. The object is uploaded first
 * (the server attaches only an object that exists and is the owner's, in this
 * item's folder); when the attach is refused the object is deleted again.
 */
export async function addShopItemPhoto(ownerId: string, itemId: string, file: File): Promise<string> {
  const cleaned = await cleanListingPhoto(file);
  if (!LISTING_PHOTO_UPLOAD_TYPES.includes(cleaned.type)) throw new Error("photo_not_uploaded");
  const nonce = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
  const safe = nonce.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 60) || "photo";
  const path = `${ownerId}/shop-items/${itemId}/${safe}.jpg`;
  const bucket = supabase.storage.from(ITEM_PHOTO_BUCKET);
  const { error: upErr } = await bucket.upload(path, cleaned, {
    contentType: "image/jpeg",
    upsert: false,
    // A fresh random name per upload: the object never changes (Q655).
    cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL,
  });
  if (upErr) throw new Error("photo_not_uploaded");
  // Q1956: the server reads the photo's own bytes before the attach takes it.
  await checkShopPhotoBytes(ITEM_PHOTO_BUCKET, path);
  const { data, error } = await supabase.rpc("shops_add_item_photo", { p_item_id: itemId, p_storage_path: path });
  if (error) {
    // Counted and reported like a detach (lh-silent-failure re-review).
    await removeShopObjects(ITEM_PHOTO_BUCKET, [path], "refused item photo upload");
    const words = rpcErrorMessage("shops_add_item_photo", error);
    throw Object.assign(new Error(error.message), error, words ? { userMessage: words } : {});
  }
  return data as string;
}

export async function removeShopItemPhoto(photoId: string): Promise<void> {
  const path = rpcData(await supabase.rpc("shops_remove_item_photo", { p_photo_id: photoId }), (e) => rpcErrorMessage("shops_remove_item_photo", e));
  await removeObjects(path ? [path as string] : []);
}

/** SHO-121: the item's photos in this order (every one of them, each once); the first is the cover. */
export async function reorderShopItemPhotos(itemId: string, photoIds: string[]): Promise<void> {
  rpcData(await supabase.rpc("shops_reorder_item_photos", { p_item_id: itemId, p_photo_ids: photoIds }), (e) => rpcErrorMessage("shops_reorder_item_photos", e));
}

export async function withdrawShopItem(itemId: string): Promise<void> {
  const paths = rpcData(await supabase.rpc("shops_withdraw_item", { p_item_id: itemId }), (e) => rpcErrorMessage("shops_withdraw_item", e));
  await removeObjects((paths ?? []) as string[]);
}

/** SHO-120: an item the owner took down, kept whole so it can be listed again. */
export interface TakenDownItem {
  id: string;
  title: string;
  cover_path: string | null;
}

/** SHO-120: the caller's own taken-down items. None on a server without the RPC yet: the list says nothing then. */
export async function fetchTakenDownItems(): Promise<TakenDownItem[]> {
  const res = await supabase.rpc("shops_my_taken_down_items");
  if (res.error && isMissingRpcNamed(res.error, "shops_my_taken_down_items")) return [];
  return (rpcData(res, (e) => rpcErrorMessage("shops_my_taken_down_items", e)) ?? []) as unknown as TakenDownItem[];
}

/** SHO-120: a taken-down item back as a draft; Publish checks it again as it checks a new one. */
export async function relistShopItem(itemId: string): Promise<void> {
  rpcData(await supabase.rpc("shops_relist_item", { p_item_id: itemId }), (e) => rpcErrorMessage("shops_relist_item", e));
}

/** SHO-120: how many of the owner's open orders name this item (0 on a server without the RPC yet). */
export async function fetchItemOpenOrders(itemId: string): Promise<number> {
  const res = await supabase.rpc("shops_item_open_orders", { p_item_id: itemId });
  if (res.error && isMissingRpcNamed(res.error, "shops_item_open_orders")) return 0;
  return Number(rpcData(res, (e) => rpcErrorMessage("shops_item_open_orders", e)) ?? 0);
}

/** AI help from the item's photos (L51): the shared declutter-ai-draft edge function, target 'shop_item'. */
export interface ShopItemAiDraft {
  title: string;
  description: string;
  kind: ShopItemKind;
  subtype: string;
  flagged: boolean;
}

/** S2-013 (Shops audit 2): a price as the owner's price box shows it: "18" or "18.50", never "18.5". */
export function priceBoxText(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

/** S2-006 (Shops audit 2): a suggestion fills only what the owner left empty, and changes kind and type only when the
 * owner has not picked them (Declutter's F326 rule). Applied to the form as it is when the answer lands, so words
 * typed while "Looking…" showed are kept. `filled` is false when nothing changed. */
export function mergeShopItemSuggestion<F extends { kind: ShopItemKind; subtype: string; title: string; description: string }>(
  form: F, s: ShopItemAiDraft, kindPicked: boolean,
): { form: F; filled: boolean; kindChanged: boolean } {
  const next = { ...form };
  if (!form.title.trim() && s.title.trim()) next.title = s.title;
  if (!form.description.trim() && s.description.trim()) next.description = s.description;
  if (!kindPicked) { next.kind = s.kind; next.subtype = s.subtype; }
  const kindChanged = next.kind !== form.kind || next.subtype !== form.subtype;
  const filled = kindChanged || next.title !== form.title || next.description !== form.description;
  return { form: next, filled, kindChanged };
}

async function invokeAi(itemId: string, mode: "draft" | "check"): Promise<unknown> {
  return invokeAiBody({ itemId, mode, target: "shop_item" });
}

async function invokeAiBody(body: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase.functions.invoke("declutter-ai-draft", { body });
  if (error) {
    // FunctionsHttpError keeps the JSON body on its context.
    const ctx = (error as { context?: Response }).context;
    const body: { error?: unknown } | null = ctx && typeof ctx.json === "function"
      ? await ctx.json().catch((parseErr: unknown) => {
          // A body that is not JSON carries no code: fall through to ai_unavailable.
          console.warn("[shops] AI error body was not JSON", parseErr);
          return null;
        })
      : null;
    // The rate limiter answers 429 with a sentence, not a code (review nit 8).
    if (ctx?.status === 429) throw new Error("ai_busy");
    const code = typeof body?.error === "string" ? body.error : "";
    throw new Error(code || "ai_unavailable");
  }
  return data;
}

/** Suggestions from the photos for the maker to edit. Saves nothing. */
export async function requestShopItemAiDraft(itemId: string): Promise<ShopItemAiDraft> {
  return (await invokeAi(itemId, "draft")) as ShopItemAiDraft;
}

/** How many of a new item's photos the AI looks at (the edge function's draft mode reads 4, as Declutter's). */
const SHOP_AI_DRAFT_PHOTOS = 4;

/**
 * S054 (Shops audit 11-12): suggestions for a NEW item from photos still on the maker's device (Declutter's
 * requestAiDraftFromPhotos for target 'shop_item'). Each photo is cleaned (no location data) and sent once, smaller,
 * in the request; never uploaded or kept by this call. Saves nothing.
 */
export async function requestShopItemAiDraftFromPhotos(files: File[]): Promise<ShopItemAiDraft> {
  const list = files.slice(0, SHOP_AI_DRAFT_PHOTOS);
  if (list.length === 0) throw new Error("ai_photos_required");
  const photos: string[] = [];
  for (const f of list) photos.push(await blobToBase64(await cleanListingPhoto(f, 1280, 0.75)));
  return (await invokeAiBody({ mode: "draft", target: "shop_item", photos })) as ShopItemAiDraft;
}

/**
 * The banned-item check of the SAVED item, recorded server-side. Run right
 * before publishing; if it fails the item still publishes, to an admin's
 * review (the server's fail-safe), so the caller may ignore a failure.
 */
export async function requestShopItemAiCheck(itemId: string): Promise<{ checked: boolean; flagged: boolean }> {
  return (await invokeAi(itemId, "check")) as { checked: boolean; flagged: boolean };
}

/** Admin queue (L52). */
export interface PendingShopItem {
  item_id: string;
  shop_id: string;
  shop_name: string;
  owner_id: string;
  kind: ShopItemKind;
  subtype: string;
  title: string;
  description: string;
  price_cents: number;
  /**
   * When the owner sent this version for review. Passed back unchanged (the
   * server's own string, never through a Date, which drops microseconds) so
   * the decision covers what the admin saw (lh-authz-rls re-review N1).
   */
  submitted_at: string | null;
  ai_checked_at: string | null;
  ai_flag_reason: string | null;
  text_flag_reason: string | null;
  approved_items: number;
  photo_paths: string[];
  /**
   * The owner's latest admin rejection in the last 30 days (null: none). While
   * it is set, every item the owner publishes waits here (the 30-day hold,
   * owner decision 2026-10-17), so the admin sees why and what was refused.
   */
  owner_last_rejected_at: string | null;
  owner_last_rejection_note: string | null;
  /** S007: a test item, test shop or test owner. Admin screens drop these (withoutTestRows). */
  is_seed: boolean | null;
  /**
   * SHO-446 (20261203210504): why it waits, from the same facts shops_publish_item held it on. Null for an older row
   * the server could not place.
   */
  hold_reason: ShopItemHoldReason | null;
  /**
   * SHO-117 (20261208005306): the option lists and the combinations a buyer can pick, with their prices, so an approval
   * covers the words and prices the admin saw. Absent on an older server.
   */
  option_names?: string[] | null;
  variants?: { values: string[]; price_cents: number }[] | null;
}

export type ShopItemHoldReason = "ai_flag" | "text_flag" | "resent_after_rejection" | "recent_rejection" | "ai_not_run";

export async function fetchPendingShopItems(): Promise<PendingShopItem[]> {
  return (rpcData(await supabase.rpc("shops_admin_pending_items"), (e) => rpcErrorMessage("shops_admin_pending_items", e)) ?? []) as unknown as PendingShopItem[];
}

export async function reviewShopItem(itemId: string, submittedAt: string | null, approve: boolean, note: string | null): Promise<string> {
  return rpcData(
    await supabase.rpc("shops_admin_review_item", {
      p_item_id: itemId,
      p_approve: approve,
      p_note: note ?? "",
      // The submission the admin saw; the server refuses another (item_changed).
      p_submitted_at: submittedAt as string,
    }),
    (e) => rpcErrorMessage("shops_admin_review_item", e),
  ) as string;
}

/** "$18", "$18.50" or "$5,000" (S027: en-US thousands separator). */
export function formatItemPrice(cents: number): string {
  const dollars = cents / 100;
  const digits = Number.isInteger(dollars) ? 0 : 2;
  return `$${dollars.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** "Ready now (6 left)", "Sold out", "Ready in 2 days", "Ready the same day".
 * SHO-367: by kind: a download is "Instant download", a service is booked ("Book 2 days ahead", "Book for any open
 * day"), and a rental with a count is "3 to rent". */
export function readinessLabel(item: Pick<ShopItem, "stock_count" | "lead_time_days"> & { kind?: ShopItem["kind"] | string | null; orders_closed?: boolean }): string {
  if (item.orders_closed) return wordInLang("shw.ready.foodClosed", "Not taking home-food orders right now");
  if (item.kind === "digital") return wordInLang("shw.ready.download", "Instant download");
  if (item.kind === "service") {
    const d = item.lead_time_days;
    if (!d) return wordInLang("shw.ready.bookAny", "Book for any open day");
    return wordInLang(d === 1 ? "shw.ready.bookDay" : "shw.ready.bookDays", `Book ${d} ${d === 1 ? "day" : "days"} ahead`, { n: d });
  }
  if (item.kind === "rental" && item.stock_count != null && item.stock_count > 0) {
    return wordInLang("shw.ready.toRent", `${item.stock_count} to rent`, { n: item.stock_count });
  }
  const left = item.stock_count;
  if (left != null) return left > 0 ? wordInLang("shw.ready.now", `Ready now (${left} left)`, { n: left }) : shopWords("Sold out for now");
  const n = item.lead_time_days;
  if (n === 0) return shopWords("Ready the same day");
  return wordInLang(n === 1 ? "shw.ready.inDay" : "shw.ready.inDays", `Ready in ${n} ${n === 1 ? "day" : "days"}`, { n });
}
