/**
 * Declutter client calls (docs/specs/declutter-auctions.md). Every write is a
 * declutter_* RPC (no client role can write a Declutter table); each one
 * refuses server-side without the 'declutter' switch, so this file is never
 * the protection. Errors are thrown as they come from Supabase; screens turn
 * them into plain words with declutterErrorMessage().
 */
import { groupFreeAsks, type FreeAskRow } from "@/lib/declutter/freeAsks";
import { uploadSteadily, PhotoUploadRefused, type UploadHooks } from "@/lib/declutter/steadyUpload";
import { isNetworkFailure } from "@/lib/networkFailure";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage, unwrap } from "@/lib/supabaseResult";
import { loadAdminRpcErrorCopy, rpcErrorMessage } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { wordInLang } from "@/lib/i18n/inLang";
import type { ShipOptions, ShipPreset } from "@/lib/declutter/shipOptions";
import { blobToBase64, cleanListingPhoto, listingPhotoPath, LISTING_PHOTO_UPLOAD_TYPES, stagedPhotoNonce } from "@/lib/declutter/photos";
import { AI_DRAFT_PHOTOS } from "@/lib/declutter/photoRules";
import { LANDING_CARD_PHOTO } from "@/lib/declutter/landingCardPhoto";
import { CARD_PHOTO_SMALL_PX, squarePhotoUrl } from "@/lib/declutter/photoSizes";
import { warmCardPhotos } from "@/lib/declutter/warmCardPhotos";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { isNativePlatform } from "@/lib/nativeInit";
import { offerPushAfterAction } from "@/hooks/useNotificationPermissionPrompt";
import { trackFunnel } from "@/lib/declutter/funnel";
import { track, AhaEvent } from "@/lib/analytics";
import { pickRequestedProfile, type SafeProfileIdRow } from "@/lib/safeProfiles";
import { takeMinePrefetch, takeMineQuestions } from "@/lib/declutter/minePrefetchTake";
import { readItems, type ItemRead } from "@/lib/declutter/myReads";
import { spendItemPrefetch, takeItemPhotosPrefetch, takeItemPrefetch, type BootRead } from "@/lib/declutter/itemPrefetchTake";
import { takeFirstScreenDropStates, takeFirstScreenItems, takeFirstScreenPhotos, takeFirstScreenWatching } from "@/lib/declutter/bootPrefetch";
import { takeGuestDropStates, takeGuestItems, takeGuestPhotos } from "@/lib/declutter/guestBootPrefetch";
import { checkoutPageFrom, type CheckoutPage } from "@/lib/payments/checkoutPage";
import { getLang } from "@/lib/i18n/currentLang";

/** Row 24 handover choices open at launch (row 63: Helpr delivery comes later). */
/** Slice 5 adds "delivery": a Helpr picks it up and brings it (rows 24, 29-30, 40-43). */
/** 20261027153244 adds "seller_delivery": the seller brings it at a time the buyer picks (switch declutter_seller_delivery). */
// Q2425 (20261027204500): "meetup" is a safe public spot an admin curated; the seller's address is never shared.
export type Handover = "pickup_home" | "porch" | "delivery" | "seller_delivery" | "meetup" | "ship";

export const DECLUTTER_PHOTO_BUCKET = "job-photos";

/**
 * A Declutter RPC's data, or a throw carrying the plain words for its refusal
 * (RPC_ERROR_COPY via rpcErrorMessage at each call site, the rpcErrorCopyCoverage
 * rule) on `userMessage`, the original error kept as `cause` for reporting.
 */
export function rpcData<T>(result: { data: T; error: { message: string } | null; status?: number }, words: (e: unknown) => string | null): T {
  if (!result.error) return result.data;
  // Owner 2026-11-20: no Declutter RPC asks for an ID check or the setup fee any more (20261120184430), so no refusal
  // here opens the ID sheet or the fee page.
  try {
    unwrap(result);
  } catch (thrown) {
    const e = thrown as Error & { userMessage?: string; designedRefusal?: boolean };
    let msg: string | null = null;
    try {
      msg = words(thrown);
    } catch {
      // The words lookup failed: the database's error still goes out, wordless, so the log names the real failure
      // (a TypeError from here once replaced it, error_logs 3332f98d).
    }
    // A code with copy is a designed refusal (rate limit, open limit, ...): the member reads the words, and
    // queryClient's cache hooks do not log it as a defect (Q1882). An unmapped error keeps being reported.
    // DEC-090: the code itself rides along too (the server raises it as the message), so a Spanish reader gets the
    // refusal in Spanish (declutterErrorMessage -> de.<code>) and not the English copy picked here.
    const code = typeof e.message === "string" ? e.message.trim() : "";
    if (msg && Object.isExtensible(e)) Object.assign(e, { userMessage: msg, designedRefusal: true, ...(/^[a-z][a-z0-9_]*$/.test(code) ? { designedCode: code } : {}) });
    throw e;
  }
  return result.data;
}

export type DeclutterStatus =
  | "draft" | "pending_review" | "live" | "paused" | "reserved" | "sold" | "completed"
  | "ended" | "withdrawn" | "rejected" | "removed"
  // Declutter audit 2 A2-5 (20261028192719): the seller sold it somewhere else; kept in their history.
  | "sold_elsewhere"
  // LEAD-LIST-FOR-SELLER (20261101034159): written by the seller's hired Helpr, waiting for the seller's approval.
  | "pending_seller_approval";

export type DeliverySize = "small" | "large" | "xl";

export interface DeclutterItem {
  id: string;
  seller_id: string;
  status: DeclutterStatus;
  title: string;
  description: string;
  category: string;
  condition_stars: number;
  delivery_size: DeliverySize;
  price_cents: number;
  current_price_cents: number;
  area_label: string;
  area_lat: number;
  area_lng: number;
  created_at: string;
  live_at: string | null;
  /** Row 101: porch pickup allowed (the default). False = meet at the seller's home only. */
  porch_ok: boolean;
  /** Smart offers (20261029162620): false = Buy only, the item page shows no "Make an offer". Absent = on (older fixtures, other reads). */
  accepts_offers?: boolean;
  /** Trades (20261106163703): the listing takes one of the buyer's own listings in trade ("Trades OK"). Absent = off. */
  accepts_trades?: boolean;
  /** VD-10 Bump (20261212044505): shows first in Browse and search while this is in the future. Absent/null = not bumped. */
  bumped_until?: string | null;
  /** The ways the seller ticked (20261028235247); read only on the seller's own list (fetchMyItems). */
  handovers?: SellerHandover[] | null;
}

export interface DeclutterPhoto {
  id: string;
  item_id: string;
  storage_path: string;
  position: number;
}

export interface DeclutterQuestion {
  id: string;
  item_id: string;
  question: string;
  answer: string | null;
  answered_at: string | null;
  created_at: string;
}

export interface DraftFields {
  title: string;
  description: string;
  category: string;
  conditionStars: number;
  deliverySize: DeliverySize;
  priceCents: number;
  floorPriceCents: number;
  areaLabel: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
}

/**
 * DEC-014: the entry's hand-over lists (a guest's REST read, GUEST_ITEMS_LIMIT in src/boot/guestDeclutterPrefetch.ts,
 * and declutter_guest_first_screen) stop at 500 rows. A list that long may be cut, so it is not used: the paged read
 * below gets every listing. Guard: src/test/declutterBrowsePaged.test.ts.
 */
export const HANDOVER_LIST_CAP = 500;
/** One declutter_browse page (the server's own ceiling is 250). */
export const BROWSE_PAGE_ROWS = 250;

type BrowsePage = { items: (DeclutterItem & { miles?: number | null })[]; total: number; more: boolean };

/** One page of public.declutter_browse (20261213073819), newest first, the member's own listings included. */
async function browsePage(offset: number): Promise<BrowsePage | "not_deployed"> {
  const res = await supabase.rpc("declutter_browse", { p_sort: "newest", p_offset: offset, p_limit: BROWSE_PAGE_ROWS, p_exclude_own: false, p_with_photos: false });
  if (res.error && isMissingRpcNamed(res.error, "declutter_browse")) return "not_deployed";
  // It raises no designed refusal (a read: the row policies decide), so no words: Browse's own load error shows.
  const page = rpcData(res, () => null) as unknown as BrowsePage | null;
  return page ?? { items: [], total: 0, more: false };
}

/** Live (and reserved) listings the switch lets this member read; RLS decides. Every one of them (DEC-014). */
export async function fetchLiveItems(): Promise<DeclutterItem[]> {
  // Started at boot on a cold /declutter (src/boot/declutterPrefetch.ts); taken once. Failed, old, not deployed yet, or
  // a list longer than the answer: ask as before. DEC-013 (20261204083859): the first answer leaves out the member's own
  // listings (owner 2026-11-25: they show under Selling), so a handed-over list has none; Browse and Free drop them anyway.
  const prefetched = await takeFirstScreenItems();
  if (prefetched) return prefetched as unknown as DeclutterItem[];
  // Q2705: a guest's cold /declutter asked this same read from the entry (src/boot/guestDeclutterPrefetch.ts). DEC-014:
  // only when it is shorter than its cap, so it is the whole list.
  const guest = await takeGuestItems();
  if (guest && guest.length < HANDOVER_LIST_CAP) return guest as DeclutterItem[];
  // DEC-014: the server pages (declutter_browse; the row policies decide, as the table read did). The first page says
  // how many there are; the rest are asked together.
  const first = await browsePage(0);
  if (first === "not_deployed") {
    // Before db-deploy puts declutter_browse on prod: the table read as before (newest 500).
    console.warn("[declutter] declutter_browse not deployed yet; Browse reads the newest 500");
    const rows = await readItems((cols) =>
      supabase.from("declutter_items").select(cols).in("status", ["live", "reserved"]).order("live_at", { ascending: false }).limit(HANDOVER_LIST_CAP),
    );
    return (rows ?? []) as DeclutterItem[];
  }
  const offsets: number[] = [];
  for (let at = BROWSE_PAGE_ROWS; first.more && at < first.total; at += BROWSE_PAGE_ROWS) offsets.push(at);
  const rest = await Promise.all(offsets.map((at) => browsePage(at)));
  const seen = new Set<string>();
  const out: DeclutterItem[] = [];
  for (const page of [first, ...rest]) {
    // The first page answered, so a later one cannot be missing; never show a silently shorter list.
    if (page === "not_deployed") throw new Error("declutter_browse page missing");
    for (const row of page.items) {
      // A listing that moved between pages while they were read shows once.
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      const item = { ...row };
      delete item.miles; // declutter_browse's own field, not a listing column
      out.push(item);
    }
  }
  // The order every reader of ["declutter", "live"] had: newest first (Browse sorts again for its own view).
  const at = (i: DeclutterItem) => (i.live_at ? Date.parse(i.live_at) : -Infinity);
  return out.sort((a, b) => at(b) - at(a));
}

/** A Browse map pin: the item's ROUGH AREA (owner 2026-10-28), never its pickup point. */
export interface DeclutterMapPin {
  lat: number;
  lng: number;
}

/**
 * The Browse map's pins, one per listed item (declutter_map_pins, 20261028151144): the item's public area point
 * (the 2-decimal cell) moved up to 300 m ON THE SERVER by a salted, stable offset; the server never even reads the
 * pickup point for it, so the seller's house never reaches the browser. The map
 * plots these and nothing else (never area_lat/area_lng). Before the RPC is deployed: no pins (an empty map), never
 * a fallback to another point.
 */
export async function fetchMapPins(itemIds: readonly string[]): Promise<Map<string, DeclutterMapPin>> {
  if (itemIds.length === 0) return new Map();
  // DEC-014: the pins of exactly the listings Browse holds (declutter_browse_pins, 20261213073819), any age. The older
  // declutter_map_pins() stopped at the newest 500; it answers only until db-deploy puts the new one on prod.
  const res = await supabase.rpc("declutter_browse_pins", { p_item_ids: [...itemIds] });
  if (res.error && isMissingRpcNamed(res.error, "declutter_browse_pins")) return fetchNewestMapPins();
  // The map shows one fixed "map failed" line with a Retry for any pin read error, so no code's words here.
  const rows = rpcData(res, () => null) ?? [];
  return new Map(rows.map((r) => [r.item_id, { lat: Number(r.pin_lat), lng: Number(r.pin_lng) }]));
}

/** The map's pins before declutter_browse_pins is on prod: the newest 500 (declutter_map_pins()). */
async function fetchNewestMapPins(): Promise<Map<string, DeclutterMapPin>> {
  const res = await supabase.rpc("declutter_map_pins");
  if (res.error && isMissingRpcNamed(res.error, "declutter_map_pins")) {
    console.warn("[declutter] declutter_map_pins not deployed yet; the map shows no pins");
    return new Map();
  }
  const rows = rpcData(res, (e) => rpcErrorMessage("declutter_map_pins", e)) ?? [];
  return new Map(rows.map((r) => [r.item_id, { lat: Number(r.pin_lat), lng: Number(r.pin_lng) }]));
}

/**
 * The item page's "More from this seller" row: the seller's other live (and
 * reserved) listings, newest first. The same table read as Browse, so RLS and
 * the 'declutter' switch decide exactly as they do there; no private field.
 */
export async function fetchSellerItems(sellerId: string, exceptItemId: string): Promise<DeclutterItem[]> {
  const rows = await readItems((cols) =>
    supabase
      .from("declutter_items")
      .select(cols)
      .eq("seller_id", sellerId)
      .in("status", ["live", "reserved"])
      .neq("id", exceptItemId)
      .order("live_at", { ascending: false })
      .limit(12),
  );
  return (rows ?? []) as DeclutterItem[];
}

/** Walk 3 (12-01): how many more of a seller's items one "Show more" on their profile loads. */
export const SELLER_ITEMS_MORE = 24;

/**
 * Walk 3 (12-01): the seller's listings AFTER fetchSellerItems' first 12, for the profile's "Selling now" row (it
 * stopped at 12 for a seller with 235). The same read and order, one page at a time.
 */
export async function fetchSellerItemsPage(sellerId: string, from: number): Promise<DeclutterItem[]> {
  const rows = await readItems((cols) =>
    supabase
      .from("declutter_items")
      .select(cols)
      .in("status", ["live", "reserved"])
      .eq("seller_id", sellerId)
      .order("live_at", { ascending: false })
      .range(from, from + SELLER_ITEMS_MORE - 1),
  );
  return (rows ?? []) as DeclutterItem[];
}

/**
 * Walk 3 (12-01): how many listings the profile's "Selling now" row holds in all (live and reserved, what
 * fetchSellerItems lists), asked only when its first page is full. A head count: no rows come back.
 */
export async function fetchSellerListedCount(sellerId: string): Promise<number> {
  const result = await supabase
    .from("declutter_items")
    .select("id", { count: "exact", head: true })
    .eq("seller_id", sellerId)
    .in("status", ["live", "reserved"]);
  unwrap(result);
  return result.count ?? 0;
}

/**
 * F061 (lead rule 11-09): a SOLD item's title and cover photo id (declutter_sold_item_card, 20261109194234), for its
 * page's greyed "Sold" card. Null for every other item (withdrawn, removed, rejected, hidden: nothing of it is shown),
 * and before the function is on prod.
 */
export async function fetchSoldItemCard(itemId: string): Promise<{ title: string; photo_id: string | null; category: string | null } | null> {
  const res = await supabase.rpc("declutter_sold_item_card", { p_item_id: itemId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_sold_item_card")) return null;
  // The function raises no codes (20261109194234), so it has no RPC_ERROR_COPY entry and no words to look up: a
  // failed read throws the database's own error. If it ever raises one, rpcErrorCopyCoverage asks for copy and wiring.
  const card = rpcData(res as never, () => null) as { title?: unknown; photo_id?: unknown; category?: unknown } | null;
  if (!card || typeof card.title !== "string") return null;
  // FTUD-139 (20261212020643): the category key, for the Similar items row under a sold item.
  return { title: card.title, photo_id: typeof card.photo_id === "string" ? card.photo_id : null, category: typeof card.category === "string" ? card.category : null };
}

/** FTUD-139: items for sale in one category (never `exceptItemId`), newest first, for the row under a sold item. */
export async function fetchCategoryItems(category: string, exceptItemId: string, limit = 12): Promise<DeclutterItem[]> {
  const rows = await readItems((cols) =>
    supabase
      .from("declutter_items")
      .select(cols)
      .eq("category", category)
      .in("status", ["live", "reserved"])
      .neq("id", exceptItemId)
      .order("live_at", { ascending: false })
      .limit(limit),
  );
  return (rows ?? []) as DeclutterItem[];
}

/**
 * F061 (UI audit 11-09): the newest listings for sale, for the row under a sold or taken-down item's page (the item
 * itself can no longer be read: declutter_item_link_visible answers live and reserved items only).
 */
export async function fetchNewestItems(limit = 12): Promise<DeclutterItem[]> {
  const rows = await readItems((cols) =>
    supabase
      .from("declutter_items")
      .select(cols)
      .eq("status", "live")
      .order("live_at", { ascending: false })
      .limit(limit),
  );
  return (rows ?? []) as DeclutterItem[];
}

/**
 * F120 (UI audit 11-09): how many OTHER live listings this seller has, for the seller card's "254 more items" when
 * the row above holds its 12 (it said "12+" for a seller with 255). A head count: no rows come back.
 */
export async function fetchSellerLiveCount(sellerId: string, exceptItemId: string): Promise<number> {
  const result = await supabase
    .from("declutter_items")
    .select("id", { count: "exact", head: true })
    .eq("seller_id", sellerId)
    .eq("status", "live")
    .neq("id", exceptItemId);
  // A HEAD read has no body: unwrap() checks the error (and carries its HTTP status to the retry policy), the count
  // is read off the result after it (useDashboardJobsCount's pattern).
  unwrap(result);
  return result.count ?? 0;
}

/**
 * The item page's "Similar items" row: other sellers' live listings in the
 * same category, newest first (this seller's own are in the row above).
 */
export async function fetchSimilarItems(category: string, exceptItemId: string, sellerId: string): Promise<DeclutterItem[]> {
  const rows = await readItems((cols) =>
    supabase
      .from("declutter_items")
      .select(cols)
      .eq("category", category)
      .in("status", ["live", "reserved"])
      .neq("id", exceptItemId)
      .neq("seller_id", sellerId)
      .order("live_at", { ascending: false })
      .limit(12),
  );
  return (rows ?? []) as DeclutterItem[];
}

export { fetchMyItems } from "@/lib/declutter/myReads";

/** These items' statuses now (RLS: the seller's own). An id with no row is gone: taken down, or never there. */
export async function fetchItemStatuses(itemIds: string[]): Promise<Map<string, string>> {
  const rows = unwrap(await supabase.from("declutter_items").select("id, status").in("id", itemIds));
  return new Map((rows ?? []).map((r) => [r.id, r.status]));
}

/** One of the seller's sales: what the item sold for and its order (deep audit #60 reads the order's payout). */
export interface MySale {
  cents: number;
  orderId: string | null;
}

/**
 * What each of the seller's sold items sold for (deep audit SE-5, 2026-10-28: Selling showed the $40 list price on
 * a mug that sold for $32), and its order: the paid cart line's price and order_id, by item id; the newest paid line
 * wins. RLS lets each side read its own lines ("declutter cart: the two sides read"). Not declutter_my_cart: it stops
 * at 30 days.
 */
export async function fetchMySales(userId: string): Promise<Map<string, MySale>> {
  const rows = unwrap(
    await supabase
      .from("declutter_cart_items")
      .select("item_id, price_cents, order_id")
      .eq("seller_id", userId)
      .eq("status", "paid")
      .order("closed_at", { ascending: false }),
  ) as { item_id: string | null; price_cents: number; order_id: string | null }[] | null;
  const sales = new Map<string, MySale>();
  for (const r of rows ?? []) if (r.item_id && !sales.has(r.item_id)) sales.set(r.item_id, { cents: r.price_cents, orderId: r.order_id });
  return sales;
}

/** The signed-in member, asked only when a boot hand-over exists (itemPrefetchTake.ts). */
const sessionUserId = async () => (await supabase.auth.getSession()).data.session?.user.id;

export async function fetchItem(itemId: string, read: BootRead = {}): Promise<DeclutterItem | null> {
  // B100 (Q2708): a cold item page asked for this row at boot (src/boot/declutterItemPrefetch.ts); taken once.
  if (read.handOver !== false) {
    const prefetched = await takeItemPrefetch(itemId, sessionUserId);
    if (prefetched !== undefined) return prefetched as DeclutterItem | null;
  }
  // FTU-1762: asking the server spends the boot answer, so no later read is handed that older copy.
  spendItemPrefetch(itemId, "item");
  const row = await readItems((cols) => supabase.from("declutter_items").select(cols).eq("id", itemId).maybeSingle());
  return (row ?? null) as DeclutterItem | null;
}

/**
 * The columns the price-drop rule reads (src/lib/declutter/priceDrop.ts), read
 * apart from ITEM_COLUMNS so Browse's reads are untouched. RLS decides; null
 * when the member can't read the item.
 */
export async function fetchItemDropState(itemId: string): Promise<DropStateRow | null> {
  const row = await readDropColumns((cols) => supabase.from("declutter_items").select(cols).eq("id", itemId).maybeSingle());
  return (row ?? null) as DropStateRow | null;
}

/** The price-drop columns a buyer may read; drop_pct is the seller's step (20261028160637). */
export type DropStateRow = { sale_mode: string | null; last_price_drop_on: string | null; drop_pct?: number | null; drops_stopped?: boolean | null };
const DROP_COLUMNS = "sale_mode, last_price_drop_on, drop_pct, drops_stopped";
const DROP_COLUMNS_BEFORE_STOPPED = "sale_mode, last_price_drop_on, drop_pct";
const DROP_COLUMNS_BEFORE_PCT = "sale_mode, last_price_drop_on";

/**
 * The drop columns, with drop_pct. Before 20261028160637 reaches prod the read
 * is refused with 42703 naming drop_pct: read again without it (every listing
 * then had the 5% step, which priceDrop.ts reads for an absent column). Every
 * other refusal is thrown. Remove once the migration is live on prod. The same for
 * drops_stopped before 20261031020705: read without it, and a stopped listing shows
 * its line until the next sweep, as it did before that column.
 */
async function readDropColumns(run: (columns: string) => PromiseLike<ItemRead>, extra = ""): Promise<unknown> {
  const first = await run(extra + DROP_COLUMNS);
  if (first.error?.code === "42703" && first.error.message.includes("drops_stopped")) return readDropColumnsBeforeStopped(run, extra);
  if (first.error?.code === "42703" && first.error.message.includes("drop_pct")) return unwrap(await run(extra + DROP_COLUMNS_BEFORE_PCT));
  return unwrap(first);
}

async function readDropColumnsBeforeStopped(run: (columns: string) => PromiseLike<ItemRead>, extra: string): Promise<unknown> {
  const second = await run(extra + DROP_COLUMNS_BEFORE_STOPPED);
  if (second.error?.code === "42703" && second.error.message.includes("drop_pct")) return unwrap(await run(extra + DROP_COLUMNS_BEFORE_PCT));
  return unwrap(second);
}

/** Owner 2026-10-28: the seller's nightly drop, 0 (off), 5, 10, 15 or 20 percent (declutter_set_drop_pct). */
export async function setDropPct(itemId: string, pct: number): Promise<number> {
  const res = await supabase.rpc("declutter_set_drop_pct", { p_item_id: itemId, p_pct: pct });
  // Before 20261028160637 reaches prod (PGRST202) every listing drops 5%: a 5% choice is already true, and
  // "off" is kept by the lowest price being the price; any other step cannot be honoured yet, so say so.
  if (res.error && isMissingRpcNamed(res.error, "declutter_set_drop_pct")) {
    if (pct === 0 || pct === 5) return pct;
    throw new Error("drop_pct_unavailable");
  }
  return rpcData(res, (e) => rpcErrorMessage("declutter_set_drop_pct", e)) as number;
}

/**
 * DEC-014: Browse's per-item reads send every id in the URL (`id=in.(...)`, ~37 characters each). Past the old 500-row
 * cap that URL would keep growing with the listings, so the ids go in batches of ID_BATCH, read together.
 */
export const ID_BATCH = 150;
async function inBatches<T>(ids: readonly string[], read: (batch: string[]) => Promise<T[] | null>): Promise<T[]> {
  const batches: string[][] = [];
  for (let at = 0; at < ids.length; at += ID_BATCH) batches.push(ids.slice(at, at + ID_BATCH));
  return (await Promise.all(batches.map(read))).flatMap((rows) => rows ?? []);
}

/**
 * Browse's batch of the same two columns (board 25's "May drop tonight" tag and
 * the "Price drops" filter), one read for every card; RLS decides as above.
 */
export async function fetchDropStates(itemIds: string[]): Promise<Map<string, DropStateRow>> {
  const out = new Map<string, DropStateRow>();
  if (itemIds.length === 0) return out;
  // Q2705 (11-07): a guest preview carries the drop columns of its items (declutter_guest_preview).
  const prefetched = (await takeFirstScreenDropStates(itemIds)) ?? ((await takeGuestDropStates(itemIds)) as (DropStateRow & { id: string })[] | null);
  const rows = prefetched ?? await inBatches(itemIds, async (batch) =>
    (await readDropColumns((cols) => supabase.from("declutter_items").select(cols).in("id", batch), "id, ")) as (DropStateRow & { id: string })[] | null);
  for (const r of rows ?? []) out.set(r.id, { sale_mode: r.sale_mode, last_price_drop_on: r.last_price_drop_on, drop_pct: r.drop_pct, drops_stopped: r.drops_stopped });
  return out;
}

/**
 * A3-109: the ways each listing's seller ticked (declutter_items.handovers; null = an older item that ticked none), read
 * only while Browse's "How you get it" filter asks for meet up or seller delivery. RLS decides; an id it hides is absent.
 */
export async function fetchItemWays(itemIds: string[]): Promise<Map<string, string[] | null>> {
  const out = new Map<string, string[] | null>();
  if (itemIds.length === 0) return out;
  const rows = await inBatches(itemIds, async (batch) =>
    unwrap(await supabase.from("declutter_items").select("id, handovers").in("id", batch)) as { id: string; handovers: string[] | null }[] | null);
  for (const r of rows) out.set(r.id, r.handovers ?? null);
  return out;
}

/**
 * FTUD-3: which of these listings can be shipped (the seller picked a box: declutter_items.ship_preset), for Browse's
 * "Can ship" card line and its Ships filter. Read only while declutter_shipping is on. RLS decides; an id it hides is
 * absent. A read that fails throws (unwrap), and Browse then shows no "Can ship" and filters nothing in.
 */
export async function fetchItemShips(itemIds: string[]): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const rows = await inBatches(itemIds, async (batch) =>
    unwrap(await supabase.from("declutter_items").select("id").in("id", batch).not("ship_preset", "is", null)) as { id: string }[] | null);
  return new Set(rows.map((r) => r.id));
}

/**
 * FTUD-3 / US ship only: one listing's box and whether shipping is its ONLY way (posted from outside Louisiana,
 * 20261212040000). Null when the read is refused (a guest before that migration gave anon these columns) or the item is
 * hidden: the item page then says nothing about shipping, never a guess.
 */
export async function fetchItemShip(itemId: string): Promise<{ box: string | null; shipOnly: boolean } | null> {
  const r = await supabase.from("declutter_items").select("ship_preset, ship_only").eq("id", itemId).maybeSingle();
  if (r.error) {
    // Before the migration (no ship_only column, anon without the grant) the line is left out; said in the console.
    console.warn("[declutter] item shipping read refused:", r.error.message);
    return null;
  }
  const row = r.data as { ship_preset: string | null; ship_only: boolean | null } | null;
  return row ? { box: row.ship_preset, shipOnly: row.ship_only === true } : null;
}

/**
 * BUY-52: the live listings whose price dropped from over `maxDollars` since `since` (a saved search's "N new" counts
 * them; saved_search_new_counts and this read share declutter_dropped_into_budget). Before that function is on the
 * server (PGRST202 / 42883) the answer is none, so Browse marks by live_at alone, as it did.
 */
export async function fetchDroppedIntoBudget(since: string, maxDollars: number): Promise<Set<string>> {
  const res = await supabase.rpc("declutter_dropped_into_budget", { p_since: since, p_max_budget: maxDollars });
  if (res.error && (isMissingRpcNamed(res.error, "declutter_dropped_into_budget") || res.error.code === "42883")) return new Set();
  return new Set((unwrap(res) ?? []) as string[]);
}

export async function fetchPhotos(itemIds: string[], read: BootRead = {}): Promise<DeclutterPhoto[]> {
  if (itemIds.length === 0) return [];
  const prefetched = await takeFirstScreenPhotos(itemIds);
  if (prefetched) return prefetched as DeclutterPhoto[];
  const guest = await takeGuestPhotos(itemIds); // Q2705: the guest list's photo rows, asked from the entry
  if (guest) return guest as DeclutterPhoto[];
  const bootItem = itemIds.length === 1 && read.handOver !== false ? await takeItemPhotosPrefetch(itemIds[0], sessionUserId) : undefined;
  if (bootItem) return bootItem as DeclutterPhoto[];
  // FTU-1762: as fetchItem, asking the server spends the boot photo rows.
  if (itemIds.length === 1) spendItemPrefetch(itemIds[0], "photos");
  // DEC-014: in batches; each batch by position, and a card's cover is its own lowest position (firstPhotos).
  return inBatches(itemIds, async (batch) => unwrap(
    await supabase
      .from("declutter_item_photos")
      .select("id, item_id, storage_path, position")
      .in("item_id", batch)
      .order("position", { ascending: true }),
  ) as DeclutterPhoto[] | null);
}

/**
 * Q2278: an item's questions, never who asked them (the page says "Asked by a neighbor"). Read through
 * declutter_item_questions (20261021122157, SECURITY INVOKER: the table's row policy decides, as before). Until that
 * migration is on prod (PGRST202 naming it), the same rows come from the table read, still without asker_id: members
 * keep a grant on every other column once the asker column is withheld (ready/declutter-narrow-floor2).
 */
export async function fetchQuestions(itemId: string): Promise<DeclutterQuestion[]> {
  const res = await supabase.rpc("declutter_item_questions", { p_item_id: itemId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_item_questions")) {
    console.warn("[declutter] declutter_item_questions not deployed yet; reading the questions table");
    const rows = unwrap(
      await supabase
        .from("declutter_questions")
        .select("id, item_id, question, answer, answered_at, created_at")
        .eq("item_id", itemId)
        .order("created_at", { ascending: true }),
    );
    return (rows ?? []) as DeclutterQuestion[];
  }
  return (rpcData(res, (e) => rpcErrorMessage("declutter_item_questions", e)) ?? []) as DeclutterQuestion[];
}

/**
 * V-213: a guest's read-only questions and answers on an item a guest may open, through
 * declutter_guest_item_questions (20261204054627, anon only): the same columns as declutter_item_questions, never the
 * asker, never a removed question.
 */
export async function fetchGuestQuestions(itemId: string): Promise<DeclutterQuestion[]> {
  const res = await supabase.rpc("declutter_guest_item_questions", { p_item_id: itemId });
  // Raises nothing of its own (an item a guest may not open answers zero rows), so a failure is the transport's.
  return (rpcData(res, () => null) ?? []) as DeclutterQuestion[];
}

/**
 * AUD31-15: which of this item's questions the caller asked, so the page can say "Your question" on them. Read through
 * declutter_my_question_ids (20261031183631, SECURITY DEFINER): it answers only the caller's own question ids, so who
 * asked any other question stays hidden (Q2278). Until that migration is on prod (PGRST202 naming it), none are marked.
 */
export async function fetchMyQuestionIds(itemId: string): Promise<Set<string>> {
  const res = await supabase.rpc("declutter_my_question_ids", { p_item_id: itemId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_my_question_ids")) {
    console.warn("[declutter] declutter_my_question_ids not deployed yet; no question is marked as yours");
    return new Set();
  }
  return new Set((rpcData(res, (e) => rpcErrorMessage("declutter_my_question_ids", e)) ?? []) as string[]);
}

/**
 * Audit DC-9: the questions still waiting for the seller's answer on these listings (the seller's own, from
 * myItemsQuery), oldest first, for Selling's "To answer". The table read keeps asker_id out (members have no grant
 * on it); its row policy hides removed questions.
 */
const signedInUserIdForQuestions = async () => (await supabase.auth.getSession()).data.session?.user.id;

export async function fetchUnansweredQuestions(itemIds: string[]): Promise<Pick<DeclutterQuestion, "id" | "item_id" | "question" | "created_at">[]> {
  if (!itemIds.length) return [];
  // B82: started at boot on a cold /declutter (src/boot/declutterMinePrefetch.ts) for these same listings; taken once.
  const prefetched = await takeMineQuestions(itemIds, signedInUserIdForQuestions);
  if (prefetched) return prefetched as Pick<DeclutterQuestion, "id" | "item_id" | "question" | "created_at">[];
  const rows = unwrap(
    await supabase
      .from("declutter_questions")
      .select("id, item_id, question, created_at")
      .in("item_id", itemIds)
      .is("answer", null)
      .is("removed_at", null)
      .order("created_at", { ascending: true }),
  );
  return (rows ?? []) as Pick<DeclutterQuestion, "id" | "item_id" | "question" | "created_at">[];
}

export async function fetchWatching(userId: string): Promise<Set<string>> {
  const prefetched = await takeFirstScreenWatching(userId);
  if (prefetched) return new Set(prefetched);
  const rows = unwrap(await supabase.from("declutter_watchlist").select("item_id").eq("user_id", userId));
  return new Set((rows ?? []).map((r: { item_id: string }) => r.item_id));
}

export async function fetchMyPickupWindows(userId: string) {
  const rows = unwrap(
    await supabase
      .from("declutter_pickup_windows")
      .select("weekday, starts_local, ends_local")
      .eq("seller_id", userId)
      .order("weekday", { ascending: true }),
  );
  return (rows ?? []) as { weekday: number; starts_local: string; ends_local: string }[];
}

export function photoPublicUrl(path: string): string {
  return supabase.storage.from(DECLUTTER_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
}

/**
 * A Browse card's photo is shown at most ~250 CSS px wide (162 at 375); 480 px covers it at 2x-3x (owner 10-31:
 * "When you're scrolling on declutter it takes the pictures awhile to load").
 */
export const CARD_PHOTO_PX = 480;

/**
 * THE CARD-SIZED PHOTO (owner 10-31, via the lead): a small square thumbnail from Supabase's image transform
 * (storage/v1/render/image/public, WebP when the browser accepts it), never the full-size original. Measured
 * 2026-10-31 on 12 live listing photos (GET only): originals 356-560 KB each, these 16-54 KB. The transform answered
 * 200 that day (it 403'd on 2026-08-31, src/lib/imageUrl.ts), so a card falls back to photoPublicUrl when it fails.
 * The item page shows its own resized photo (src/lib/declutter/pagePhoto.ts), its viewer the original. Guard:
 * src/test/declutterCardsLoadThumbnails.test.tsx.
 * Quality 55, not 70 (lead 11-08, guest /declutter LCP 2,060 ms live against the 2 s rule, the first card photo): the
 * 340 square of the two first-row live photos measured 18.1 + 11.3 KB WebP at 70 and 15.2 + 8.9 KB at 55 (curl, the
 * same day), with no difference to see at card size. Every copy of the card URL (squarePhotoUrl, declutterPrefetch.ts,
 * declutterFirstPhotos.mjs, index.html's guest script) asks for the same quality, so one download serves them all.
 */
export function photoCardUrl(path: string): string {
  return supabase.storage
    .from(DECLUTTER_PHOTO_BUCKET)
    .getPublicUrl(path, { transform: { width: CARD_PHOTO_PX, height: CARD_PHOTO_PX, resize: "cover", quality: 55 } }).data.publicUrl;
}

/** D017 (11-10): the landing card's 640x800 thumbnail (LANDING_CARD_PHOTO); Browse keeps photoCardUrl's square. */
export function photoLandingCardUrl(path: string): string {
  return supabase.storage
    .from(DECLUTTER_PHOTO_BUCKET)
    .getPublicUrl(path, { transform: { ...LANDING_CARD_PHOTO, resize: "cover", quality: 55 } }).data.publicUrl;
}

/** The seller's shared star rating (the jobs' public aggregate, row 45). */
export async function fetchSellerRating(sellerId: string): Promise<{ avg: number; count: number } | null> {
  const rows = unwrap(await supabase.rpc("get_public_profile_stats", { p_user_ids: [sellerId] })) ?? [];
  const row = (rows as { user_id: string; avg_rating: number | null; review_count: number | null }[]).find((r) => r.user_id === sellerId);
  return row ? { avg: Number(row.avg_rating ?? 0), count: row.review_count ?? 0 } : null;
}

/**
 * Q2265: the quick tags buyers gave this seller, from their VISIBLE reviews only (declutter_visible_reviews: the
 * blind rule and the seed switch apply server-side; blocks do not filter reviews). Before migration 20261021023530 the rows carry no
 * tags, so nothing shows.
 */
export async function fetchSellerReviewTags(sellerId: string): Promise<string[][]> {
  const rows = (unwrap(await supabase.rpc("declutter_visible_reviews", { p_user_id: sellerId })) ?? []) as { reviewer_side: string; tags?: string[] | null }[];
  return rows.filter((r) => r.reviewer_side === "buyer").map((r) => r.tags ?? []);
}

/** What the item page's seller card shows: public fields only (get_safe_profiles, granted to every member). */
export interface SellerCard {
  name: string | null;
  avatarUrl: string | null;
  joinedAt: string | null;
}

/**
 * The seller card's name, photo and join date. Re-matched by user_id
 * (pickRequestedProfile): get_safe_profiles also answers profile ids, so a
 * row for a different person is never shown as this seller.
 */
export async function fetchSellerCard(sellerId: string): Promise<SellerCard | null> {
  const rows = (unwrap(await supabase.rpc("get_safe_profiles", { user_ids: [sellerId] })) ?? []) as SafeProfileIdRow[];
  const row = pickRequestedProfile(rows, sellerId) as (SafeProfileIdRow & { full_name?: string | null; avatar_url?: string | null; created_at?: string | null }) | null;
  return row ? { name: row.full_name ?? null, avatarUrl: row.avatar_url ?? null, joinedAt: row.created_at ?? null } : null;
}

/**
 * BUY-16: a guest's seller line, the seller's FIRST name only (owner 10-30: "no seller full name"), from
 * declutter_guest_seller_first_name (20261031062900). Null when the server gives none (not a guest-readable listing, no
 * name on the profile) or before it is deployed (the page then shows no seller line, as before).
 */
export async function fetchGuestSellerFirstName(itemId: string): Promise<string | null> {
  const res = await supabase.rpc("declutter_guest_seller_first_name", { p_item_id: itemId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_guest_seller_first_name")) return null;
  // The function raises nothing of its own (it answers NULL instead), so a failure is the transport's: thrown as is.
  const name = unwrap(res);
  return typeof name === "string" && name.trim() !== "" ? name.trim() : null;
}

/** F227/F319: what a guest's seller card shows. Name, rating, pickups and public page; no photo, id, link or contact. */
export interface GuestSellerCard {
  /** "Ann S." (member_display_name on the server): first name + last initial, never the full name. */
  name: string;
  /** The public star average, null while the seller has no public review. */
  avg: number | null;
  count: number;
  /** F359d: completed handovers (20261112002528); 0 before that migration is deployed. A count only. */
  pickups: number;
  /** Item page polish (owner 11-20, 20261120185250): the seller's public /u handle, null with no public page (or before
   *  that migration is deployed). The guest card links there only when it has one. */
  handle: string | null;
  /** That public page's own "member since" (ISO), null with no public page. */
  memberSince: string | null;
}

/**
 * F227/F319 (owner 11-11): a guest's small seller card from declutter_guest_seller_card (20261111205821): "Ann S.",
 * the rating and pickups (no ID badge: Declutter has no ID check, owner 11-20), only for a listing a guest can read. Null when the server gives no row, or
 * before the function is deployed (the page then shows no seller card, as before BUY-16's first-name line).
 */
export async function fetchGuestSellerCard(itemId: string): Promise<GuestSellerCard | null> {
  const res = await supabase.rpc("declutter_guest_seller_card", { p_item_id: itemId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_guest_seller_card")) return null;
  // The function raises nothing of its own (no row instead), so a failure is the transport's: thrown as is.
  const rows = (unwrap(res) ?? []) as { display_name: string | null; avg_rating: number | string | null; review_count: number | null; pickup_count?: number | null; handle?: string | null; member_since?: string | null }[];
  const row = rows[0];
  const name = typeof row?.display_name === "string" ? row.display_name.trim() : "";
  if (!row || name === "") return null;
  const count = Number(row.review_count ?? 0);
  const avg = row.avg_rating == null ? null : Number(row.avg_rating);
  return { name, avg: count > 0 && avg !== null && Number.isFinite(avg) ? avg : null, count: count > 0 ? count : 0, pickups: pickupCount(row.pickup_count),
    handle: typeof row.handle === "string" && row.handle.trim() !== "" ? row.handle.trim() : null,
    memberSince: typeof row.member_since === "string" && row.member_since !== "" ? row.member_since : null };
}

/** A whole number of pickups at or above 0; anything else (missing, NULL, not a number) is 0, which shows nothing. */
function pickupCount(n: unknown): number {
  const v = Number(n ?? 0);
  return Number.isInteger(v) && v > 0 ? v : 0;
}

/**
 * F359d (owner 11-11): the seller's completed pickup COUNT for the member seller card, from
 * declutter_seller_pickup_count (20261112002528): handed-over orders, no test data, never the seller's own second
 * account. 0 when the server gives none (a test or not-public seller) or before the function is deployed.
 */
export async function fetchSellerPickupCount(sellerId: string): Promise<number> {
  const res = await supabase.rpc("declutter_seller_pickup_count", { p_seller_id: sellerId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_seller_pickup_count")) return 0;
  return pickupCount(unwrap(res));
}

/** "1 handover" / "12 handovers". DEC-058 (owner pick Q11 A, 12-15): the count includes shipped and delivered orders,
 * so it never says "pickups". */
export function pickupsLabel(n: number): string {
  // DEC-503 (Q4-34): in the reader's language; the English is written here so this module loads no word table.
  return n === 1 ? wordInLang("dcr.pickups.one", "1 handover") : wordInLang("dcr.pickups.many", `${n} handovers`, { n });
}

/**
 * SS-5 (Watching under Buying): the hearted items the member can still read. An item RLS no longer shows (sold to
 * someone else, taken down) is left out; the caller counts those from fetchWatching's ids.
 */
export async function fetchWatchedItems(ids: readonly string[]): Promise<DeclutterItem[]> {
  if (ids.length === 0) return [];
  const rows = await readItems((cols) => supabase.from("declutter_items").select(cols).in("id", [...ids]));
  return (rows ?? []) as DeclutterItem[];
}

/** DEC-020: saved items the member can no longer open, with a title (when it is safe to show) and why. */
export type GoneWatch = { item_id: string; title: string | null; reason: "sold" | "gone" };
export async function fetchWatchGone(): Promise<GoneWatch[]> {
  const rows = rpcData(await supabase.rpc("declutter_my_watch_gone"), (e) => rpcErrorMessage("declutter_my_watch_gone", e)) as GoneWatch[] | null;
  return rows ?? [];
}

export async function setWatch(itemId: string, watch: boolean): Promise<string> {
  const r = rpcData(await supabase.rpc("declutter_set_watch", { p_item_id: itemId, p_watch: watch }), (e) => rpcErrorMessage("declutter_set_watch", e)) as string;
  track(AhaEvent.DeclutterSaved, { item_id: itemId, on: watch }); // flow audit 11-23 (A2)
  return r;
}

export async function askQuestion(itemId: string, question: string): Promise<string> {
  const id = rpcData(await supabase.rpc("declutter_ask_question", { p_item_id: itemId, p_question: question }), (e) => rpcErrorMessage("declutter_ask_question", e)) as string;
  // PUSH-REACH: the seller's answer to a question is what the asker waits for; the website's push ask.
  offerPushAfterAction("asked"); // FTU-1573: its own words, not the jobs ones
  return id;
}

export async function answerQuestion(questionId: string, answer: string): Promise<string> {
  return rpcData(await supabase.rpc("declutter_answer_question", { p_question_id: questionId, p_answer: answer }), (e) => rpcErrorMessage("declutter_answer_question", e)) as string;
}

const draftArgs = (f: DraftFields) => ({
  p_title: f.title,
  p_description: f.description,
  p_category: f.category,
  p_condition_stars: f.conditionStars,
  p_delivery_size: f.deliverySize,
  p_price_cents: f.priceCents,
  p_floor_price_cents: f.floorPriceCents,
  p_area_label: f.areaLabel,
  p_pickup_address: f.pickupAddress,
  p_pickup_lat: f.pickupLat,
  p_pickup_lng: f.pickupLng,
});

/**
 * A new draft. `withId` is the id the app picked when the first photo was added, so those photos were already uploaded
 * into its folder (LEAD-POST-SLOW (a), migration 20261031160546). Before that migration reaches prod (PGRST202) the
 * draft gets a fresh id instead; the caller compares and uploads the photos again into the right folder.
 */
export async function createDraft(f: DraftFields, withId?: string): Promise<string> {
  const id = await createDraftRow(f, withId);
  track(AhaEvent.DeclutterPostStarted, { item_id: id }); // flow audit 11-23 (A3): the first save of a new listing
  return id;
}

async function createDraftRow(f: DraftFields, withId?: string): Promise<string> {
  if (withId) {
    const res = await supabase.rpc("declutter_create_item_with_id", { p_item_id: withId, ...draftArgs(f) });
    // The id already made: a first Post whose answer was lost made this seller's draft with it. Review of 62f90f3368
    // (4): that draft is reused (its fields saved again), never a second draft with the photos uploaded twice. A
    // draft row reads back only for its own seller (the declutter_items read policy), so a row that reads back as a
    // draft is the caller's own; anything else gets a fresh id below.
    const taken = !!res.error && /item_id_taken/.test(res.error.message ?? "");
    const mine = taken ? await readMyItem(withId) : null;
    if (mine === "draft") {
      await updateDraft(withId, f);
      return withId;
    }
    // LEAD-RESUME-REPOSTS (owner 2026-10-31, prod duplicates of c87b7de4 / 019dd0b3): the id is the caller's own item and
    // it is already past draft (posted). A fresh id here made a second copy of it; it is never made again.
    if (mine) throw new AlreadyPosted(withId);
    // Before 20261031160546 (PGRST202), or an id taken by a row that is not the caller's: a fresh id.
    const retry = res.error && (isMissingRpcNamed(res.error, "declutter_create_item_with_id") || /item_id_taken/.test(res.error.message ?? ""));
    if (!retry) {
      return rpcData(res, (e) => rpcErrorMessage("declutter_create_item_with_id", e)) as string;
    }
  }
  return rpcData(await supabase.rpc("declutter_create_item", draftArgs(f)), (e) => rpcErrorMessage("declutter_create_item", e)) as string;
}

/**
 * LEAD-RESUME-REPOSTS: Post with an id that is already the seller's posted item. Never a second copy: the screen says
 * "Already posted" and opens it (itemId).
 */
export class AlreadyPosted extends Error {
  readonly userMessage = wordInLang("dsv.alreadyPosted", "Already posted. It's under Selling.");
  constructor(readonly itemId: string) {
    super("already_posted");
  }
}

/**
 * The caller's own item with this id: its status, or null when it is really not the caller's (no row, or another
 * seller's). A draft reads back only for its own seller (the declutter_items read policy); a posted item reads for
 * everyone, so the seller is compared too.
 * A failed read THROWS (lead review, 10-31): null there meant a fresh id, and when the run's status read had failed too
 * nothing else knew the id was already posted, so the item was posted twice. Not knowing stops this item; Try again asks
 * again with the same id.
 */
const CANT_CHECK = "We couldn't check whether this item is already posted. Try again.";
export async function readMyItem(itemId: string): Promise<string | null> {
  const r = await supabase.from("declutter_items").select("id, status, seller_id").eq("id", itemId).maybeSingle();
  if (r.error) throw Object.assign(new Error(`item_read_failed: ${r.error.message}`), { userMessage: CANT_CHECK });
  const row = r.data as { status?: string; seller_id?: string } | null;
  if (!row?.status) return null;
  if (row.status === "draft") return "draft";
  const me = (await supabase.auth.getSession()).data.session?.user.id;
  // Who is signed in can't be read: whether a posted row is theirs is unknown, so the same as a failed read.
  if (!me) throw Object.assign(new Error("item_read_failed: no session"), { userMessage: CANT_CHECK });
  return row.seller_id === me ? row.status : null;
}

export async function updateDraft(itemId: string, f: DraftFields): Promise<string> {
  return rpcData(await supabase.rpc("declutter_update_draft", { p_item_id: itemId, ...draftArgs(f) }), (e) => rpcErrorMessage("declutter_update_draft", e)) as string;
}

/** The ways a seller can tick on step 4 (owner 2026-10-28; pickup at the door is no longer one of them). */

export type SellerHandover = "porch" | "seller_delivery" | "meetup" | "delivery";

/**
 * Owner 2026-10-28: the ways buyers can get this draft (declutter_set_handovers; also sets porch_ok). Before
 * migration 20261028235247 reaches prod (PGRST202) only porch can be recorded, so it falls back to setPorchOk.
 */
export async function setHandovers(itemId: string, ways: SellerHandover[]): Promise<SellerHandover[]> {
  const res = await supabase.rpc("declutter_set_handovers", { p_item_id: itemId, p_handovers: ways });
  if (res.error && isMissingRpcNamed(res.error, "declutter_set_handovers")) {
    await setPorchOk(itemId, ways.includes("porch"));
    return ways;
  }
  return rpcData(res, (e) => rpcErrorMessage("declutter_set_handovers", e)) as SellerHandover[];
}

/** A draft's saved ways (null = none recorded, an older item). Before 20261028235247 (42703): null. */
export async function fetchItemHandovers(itemId: string): Promise<SellerHandover[] | null> {
  const r = await supabase.from("declutter_items").select("handovers").eq("id", itemId).maybeSingle();
  if (r.error?.code === "42703") return null;
  const row = unwrap(r) as { handovers: SellerHandover[] | null } | null;
  return row?.handovers ?? null;
}

/** DEC-065: the seller's own delivery terms for one listing (rate, 0 = free; range; free-over amount), for the item
 *  page's "Seller delivers" row. null when there are none to show, or the read is not deployed yet. Never an address. */
export interface SellerDeliveryTerms { rate_cents: number; radius_miles: number; free_over_cents: number | null }
export async function fetchItemSellerDeliveryTerms(itemId: string): Promise<SellerDeliveryTerms | null> {
  const r = await supabase.rpc("declutter_item_seller_delivery_terms", { p_item_id: itemId });
  if (r.error && isMissingRpcNamed(r.error, "declutter_item_seller_delivery_terms")) return null;
  // Raises nothing of its own (a listing the caller may not see answers zero rows), so a failure is the transport's.
  const rows = rpcData(r, () => null) as SellerDeliveryTerms[] | null;
  return rows?.[0] ?? null;
}

/** Row 101: may buyers pick this draft up from the porch? On by default; the server refuses porch checkout when off. */
async function setPorchOk(itemId: string, porchOk: boolean): Promise<boolean> {
  return rpcData(
    await supabase.rpc("declutter_set_porch_ok", { p_item_id: itemId, p_porch_ok: porchOk }),
    (e) => rpcErrorMessage("declutter_set_porch_ok", e),
  ) as boolean;
}

/**
 * Clean, upload and attach one photo. The object is uploaded first (the
 * server only attaches an object that exists and is the seller's); when the
 * attach is refused the object is deleted again, best effort, and the
 * refusal is thrown.
 */
/**
 * What Sell a bunch lists with: the listing's copy, a little smaller than the single form's, because many go up one
 * after another on whatever signal the seller has.
 */
const BUNCH_UPLOAD_SIZE = 1600;
const BUNCH_UPLOAD_QUALITY = 0.78;

/**
 * Every listing photo goes up here, on any connection: the photo is made ready once, then each step is tried again by
 * itself with backoff, and never stores or attaches it twice (lib/declutter/steadyUpload.ts). Throws once it is out of
 * tries. The copy is Sell a bunch's unless the caller asks for the one-item form's (FULL_LISTING_COPY).
 */
export async function addPhotoSteadily(
  sellerId: string,
  itemId: string,
  file: File,
  options: UploadHooks & { size?: number; quality?: number; uploadedPath?: string } = {},
): Promise<string> {
  const { size = BUNCH_UPLOAD_SIZE, quality = BUNCH_UPLOAD_QUALITY, uploadedPath, ...hooks } = options;
  // Already in this item's folder (stageListingPhoto, when it was added): only the attach is left.
  const cleaned = uploadedPath ? null : await cleanListingPhoto(file, size, quality);
  if (cleaned && !LISTING_PHOTO_UPLOAD_TYPES.includes(cleaned.type)) throw new Error("photo_not_uploaded");
  const path = uploadedPath ?? listingPhotoPath(sellerId, itemId, photoNonce());
  const bucket = supabase.storage.from(DECLUTTER_PHOTO_BUCKET);
  return uploadSteadily({
    store: async (again) => {
      if (!cleaned) return;
      const { error } = await bucket.upload(path, cleaned, { contentType: "image/jpeg", upsert: false, cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL });
      if (!error) return;
      // The first try landed and only its answer was lost.
      if (again && /already exists|duplicate/i.test(error.message)) return;
      const status = (error as { status?: unknown }).status;
      if (typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 429) throw new PhotoUploadRefused("photo_not_uploaded");
      throw new Error("photo_not_uploaded");
    },
    attach: async () => {
      const { data, error } = await supabase.rpc("declutter_add_item_photo", { p_item_id: itemId, p_storage_path: path });
      if (!error) return data as string;
      // Dropped on the wire: we don't know yet, so the file stays and the next try asks first.
      if (isNetworkFailure(error)) throw new Error(error.message);
      const { error: rmErr } = await bucket.remove([path]);
      if (rmErr) console.warn("[declutter] could not remove a refused photo upload", rmErr.message);
      const words = rpcErrorMessage("declutter_add_item_photo", error);
      throw Object.assign(new PhotoUploadRefused(error.message), error, words ? { userMessage: words } : {});
    },
    findAttached: async () => {
      const { data, error } = await supabase.from("declutter_item_photos").select("id").eq("item_id", itemId).eq("storage_path", path).maybeSingle();
      if (error) throw new Error(error.message);
      return data?.id ?? null;
    },
  }, hooks);
}

/** DEC-319: set once the server says declutter_add_item_photos is not there yet (PGRST202); not asked again this session. */
let addPhotosNotDeployed = false;

/**
 * DEC-319 (fix queue 1203 Q4-33): a NEW listing's photos already up since they were added (stageListingPhoto) are
 * attached to its draft in ONE call (declutter_add_item_photos, 20261208031747: in order, all or none, a path already
 * attached is not attached again), not one declutter_add_item_photo call each.
 *
 * Returns the photo ids in order; null when the one-photo path (addPhotoSteadily) must do it instead: any refusal
 * (that path keeps each photo's own refusal and words) or while the function is not on the server yet. A dropped
 * answer is asked once more (safe, since nothing is attached twice); dropped again, it throws, the photos stay held and
 * the next Post asks again.
 */
export async function attachStagedPhotos(itemId: string, paths: string[]): Promise<string[] | null> {
  if (addPhotosNotDeployed) return null;
  for (let attempt = 0; ; attempt++) {
    const { data, error } = await supabase.rpc("declutter_add_item_photos", { p_item_id: itemId, p_paths: paths });
    if (!error) return data ?? [];
    if (isNetworkFailure(error)) {
      if (attempt === 0) continue;
      throw Object.assign(new Error(error.message), { network: true as const });
    }
    if (isMissingRpcNamed(error, "declutter_add_item_photos")) addPhotosNotDeployed = true;
    else console.warn("[declutter] attaching the photos in one call was refused; attaching them one by one", error.message);
    return null;
  }
}

const photoNonce = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()));

/**
 * LEAD-POST-SLOW (a): a NEW listing's photo goes up the moment it is added, into the folder of the id the app picked
 * for it (createDraft(fields, withId)). Only the object is stored; Post attaches it (addPhotoSteadily with
 * `uploadedPath`). `cleaned` is cleanListingPhoto's copy at the one-item form's size. null when it could not go up now: Post then uploads it the usual way, with its retries.
 */
export async function stageListingPhoto(sellerId: string, itemId: string, cleaned: File): Promise<string | null> {
  try {
    if (!LISTING_PHOTO_UPLOAD_TYPES.includes(cleaned.type)) return null;
    // DEC-305: the name carries when it went up, so a copy kept on the device is reused only while it is still there.
    const path = listingPhotoPath(sellerId, itemId, stagedPhotoNonce());
    const { error } = await supabase.storage
      .from(DECLUTTER_PHOTO_BUCKET)
      .upload(path, cleaned, { contentType: "image/jpeg", upsert: false, cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL });
    if (error) {
      console.warn("[declutter] early photo upload failed; it goes up at Post", error.message);
      return null;
    }
    return path;
  } catch (err) {
    // Not silent: the photo stays held and Post uploads it (or says why it can't).
    console.warn("[declutter] early photo upload failed; it goes up at Post", err);
    return null;
  }
}

/**
 * LEAD-BUNCH-34-SLOW: Sell a bunch's early upload of one sorted item's photo, at the copy Sell a bunch lists with, into
 * the folder of the id that item will be created with (declutter_create_item_with_id), so List only attaches it. Null
 * when it can't go now: listing then cleans and uploads it as before.
 */
export async function stageBunchPhoto(sellerId: string, itemId: string, file: File): Promise<string | null> {
  try {
    return await stageListingPhoto(sellerId, itemId, await cleanListingPhoto(file, BUNCH_UPLOAD_SIZE, BUNCH_UPLOAD_QUALITY));
  } catch (err) {
    // Not silent: the photo goes up at listing instead (addPhotoSteadily), and says why if it can't.
    console.warn("[declutter] early bunch photo upload failed; it goes up at listing", err);
    return null;
  }
}

/** Early uploads Post did not use (the photo was removed first): best effort, as removeObjects. */
export async function dropStagedPhotos(paths: string[]): Promise<void> {
  await removeObjects(paths);
}

/** Remove storage objects the server detached (photo removed, listing withdrawn). */
async function removeObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(DECLUTTER_PHOTO_BUCKET).remove(paths);
  // The rows are already gone; a failed object delete leaves an unattached
  // object the seller's account deletion (or a retry) still removes (B4/B5).
  if (error) console.warn("[declutter] photo objects not removed", error.message);
  await purgeQueuedPhotos();
}

/**
 * B63: a photo a Helpr uploaded for the seller sits in the HELPR's folder, so the remove above is refused there (and
 * Storage reports that refusal as success). The server queued every detached photo's object; this asks it to remove
 * the caller's own queued ones now (the 15-minute cron is the backstop). Best effort: the change already happened.
 */
export async function purgeQueuedPhotos(): Promise<void> {
  try {
    const { error } = await supabase.functions.invoke("declutter-photo-purge", { body: {} });
    if (error) console.warn("[declutter] queued photo objects not removed yet", await functionErrorMessage(error, "no reason given"));
  } catch (e) {
    // Logged, never thrown: the seller's change went through and the cron removes the objects within 15 minutes.
    console.warn("[declutter] queued photo objects not removed yet", e instanceof Error ? e.message : String(e));
  }
}

/** DEC-330: the seller's own draft or live listing gets its uploaded photos in this order (the first is the cover).
 *  Every one of the item's photos, each once; the server refuses anything else ('photos_changed'). */
export async function setPhotoOrder(itemId: string, photoIds: string[]): Promise<void> {
  rpcData(await supabase.rpc("declutter_set_photo_order", { p_item_id: itemId, p_photo_ids: photoIds }), (e) => rpcErrorMessage("declutter_set_photo_order", e));
}

export async function removePhoto(photoId: string): Promise<void> {
  const path = rpcData(await supabase.rpc("declutter_remove_item_photo", { p_photo_id: photoId }), (e) => rpcErrorMessage("declutter_remove_item_photo", e));
  await removeObjects(path ? [path as string] : []);
}

/** A2-8: take a line out of the cart (the buyer's own, still in the cart). The item goes back on sale; no strike. */
export async function removeCartItem(lineId: string): Promise<"removed" | "already"> {
  const first = await supabase.rpc("declutter_remove_cart_item", { p_line_id: lineId });
  // DEC-129: a payment page the buyer opened and left stays open on Stripe for 31 minutes, and the RPC refuses while it
  // can be paid. declutter-checkout's remove_line closes that page on Stripe, then removes the line as the buyer.
  if (first.error?.message !== "checkout_open") {
    return rpcData(first, (e) => rpcErrorMessage("declutter_remove_cart_item", e)) as "removed" | "already";
  }
  const { data, error } = await supabase.functions.invoke("declutter-checkout", { body: { action: "remove_line", line_id: lineId } });
  if (error) throw new Error(await functionErrorMessage(error, "checkout_open"));
  const body = data as { result?: unknown; paid?: unknown } | null;
  // Paid on that page meanwhile: the line is no longer the buyer's to remove.
  if (body?.paid === true) throw new Error("not_in_cart");
  if (body?.result === "removed" || body?.result === "already") return body.result;
  throw new Error("checkout_open");
}

export async function withdrawItem(itemId: string): Promise<void> {
  const paths = rpcData(await supabase.rpc("declutter_withdraw_item", { p_item_id: itemId }), (e) => rpcErrorMessage("declutter_withdraw_item", e));
  await removeObjects((paths ?? []) as string[]);
}

/** "Mark sold elsewhere" (A2-5): off sale like a withdraw, but the listing is kept as 'sold_elsewhere'. Owner 12-10: its photos STAY (the profile's Sold grid shows them); the server returns no path, so nothing is removed here. */
export async function markSoldElsewhere(itemId: string): Promise<void> {
  const paths = rpcData(await supabase.rpc("declutter_mark_sold_elsewhere", { p_item_id: itemId }), (e) => rpcErrorMessage("declutter_mark_sold_elsewhere", e));
  await removeObjects((paths ?? []) as string[]);
}

/**
 * Board 158: what the Manage sheet shows (the seller's floor; whether THEY
 * stopped the drops). "not_deployed" while migration 20261020064354 has not
 * reached prod: the sheet then offers only what already works (take it down).
 */
export async function fetchManageState(
  itemId: string,
): Promise<{ floor_price_cents: number; drops_stopped: boolean } | null | "not_deployed"> {
  const res = await supabase.rpc("declutter_listing_manage_state", { p_item_id: itemId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_listing_manage_state")) return "not_deployed";
  const rows = rpcData(res, (e) => rpcErrorMessage("declutter_listing_manage_state", e));
  return (rows ?? [])[0] ?? null;
}

/** Board 158: a live or paused listing's price and lowest price. Returns the new price. */
export async function setListingPrice(itemId: string, priceCents: number, floorCents: number): Promise<number> {
  return rpcData(
    await supabase.rpc("declutter_set_listing_price", { p_item_id: itemId, p_price_cents: priceCents, p_floor_price_cents: floorCents }),
    (e) => rpcErrorMessage("declutter_set_listing_price", e),
  ) as number;
}

/**
 * DEC-350 (fix queue 1203 Q4-80, 20261211003000): seconds the seller's listing spent paused since it went live.
 * declutter_auto_free_due counts "free after N days" from live_at plus this, so the Manage sheet counts the same.
 * 0 before that migration reaches prod (42703: no such column).
 */
export async function fetchPausedSeconds(itemId: string): Promise<number> {
  const r = await supabase.from("declutter_items").select("paused_seconds").eq("id", itemId).maybeSingle();
  if (r.error?.code === "42703") return 0;
  const row = unwrap(r) as { paused_seconds: number | null } | null;
  return row?.paused_seconds ?? 0;
}

/** Board 158: stop (false) or restart (true) the nightly price drops. */
export async function setListingDrops(itemId: string, on: boolean): Promise<boolean> {
  return rpcData(await supabase.rpc("declutter_set_listing_drops", { p_item_id: itemId, p_on: on }), (e) => rpcErrorMessage("declutter_set_listing_drops", e)) as boolean;
}

/**
 * "If it doesn't sell, make it free after __ days" (Q2430, made a day count by OWN-FREE): the seller's own
 * listing; null = Never (the default). The evening sweep does it; these read and set the choice
 * (migration 20261030030408). "not_deployed" before that migration reaches prod (PGRST202).
 */
export async function fetchAutoFreeDays(itemId: string): Promise<number | null | "not_deployed"> {
  const r = await supabase.rpc("declutter_auto_free_days_state", { p_item_id: itemId });
  if (isMissingRpcNamed(r.error, "declutter_auto_free_days_state")) return "not_deployed";
  return rpcData(r, (e) => rpcErrorMessage("declutter_auto_free_days_state", e)) as number | null;
}

export async function setAutoFreeDays(itemId: string, days: number | null): Promise<number | null> {
  // The generated Args type has no null (Postgres arguments are all nullable); null is Never.
  const r = await supabase.rpc("declutter_set_auto_free_days", { p_item_id: itemId, p_days: days as number });
  return rpcData(r, (e) => rpcErrorMessage("declutter_set_auto_free_days", e)) as number | null;
}

/**
 * Shipping (Q2259, docs/specs/shipping-draft.md sections 6 and 8): the box a small listing ships in, the seller's own
 * listing only, behind the declutter_shipping switch (20261103201144). "not_deployed" before the migration reaches
 * prod (PGRST202).
 */
export async function fetchShipOptions(itemId: string): Promise<ShipOptions | "not_deployed"> {
  const r = await supabase.rpc("declutter_ship_options_state", { p_item_id: itemId });
  if (isMissingRpcNamed(r.error, "declutter_ship_options_state")) return "not_deployed";
  return rpcData(r, (e) => rpcErrorMessage("declutter_ship_options_state", e)) as unknown as ShipOptions;
}

/** Turning shipping on needs the seller's "nothing restricted" tick (section 8); a null preset turns it off. */
export async function setShipOptions(itemId: string, preset: ShipPreset | null, nothingRestricted: boolean): Promise<ShipOptions> {
  return rpcData(
    // The generated Args type has no null (Postgres arguments are all nullable); null turns shipping off.
    await supabase.rpc("declutter_set_ship_options", { p_item_id: itemId, p_preset: preset as string, p_nothing_restricted: nothingRestricted }),
    (e) => rpcErrorMessage("declutter_set_ship_options", e),
  ) as unknown as ShipOptions;
}

/**
 * "Keep it up until it sells" (owner 2026-10-29): the seller's own listing renews every 30 days with no cap and no
 * notices (migration 20261029154323). "not_deployed" before that migration reaches prod (PGRST202).
 */
export async function fetchKeepUp(itemId: string): Promise<boolean | "not_deployed"> {
  const r = await supabase.rpc("declutter_keep_up_state", { p_item_id: itemId });
  if (isMissingRpcNamed(r.error, "declutter_keep_up_state")) return "not_deployed";
  return rpcData(r, (e) => rpcErrorMessage("declutter_keep_up_state", e)) as boolean;
}

/** DEC-372: when the listing's current round ends and which round it is (relist_count counts the rounds already used). */
export async function fetchKeepUpRound(itemId: string): Promise<{ listedUntil: string; round: number } | null> {
  const r = await supabase.from("declutter_items").select("listed_until, relist_count").eq("id", itemId).maybeSingle();
  if (r.error || !r.data?.listed_until) return null;
  return { listedUntil: r.data.listed_until, round: Math.min(4, (r.data.relist_count ?? 0) + 1) };
}

export async function setKeepUp(itemId: string, on: boolean): Promise<boolean> {
  return rpcData(await supabase.rpc("declutter_set_keep_up", { p_item_id: itemId, p_on: on }), (e) => rpcErrorMessage("declutter_set_keep_up", e)) as boolean;
}

/**
 * "If it doesn't sell, offer me a haul-away" (owner 2026-11-20): off by default; only a listing with it on gets the
 * 14-day haul-away notice and the haul-away card on My listings (migration 20261120152652). null = haul-away is not
 * open for this member (nothing to choose); "not_deployed" before the migration reaches prod (PGRST202).
 */
export async function fetchHaulAwayOptIn(itemId: string): Promise<boolean | null | "not_deployed"> {
  const r = await supabase.rpc("declutter_haul_away_opt_in_state", { p_item_id: itemId });
  if (isMissingRpcNamed(r.error, "declutter_haul_away_opt_in_state")) return "not_deployed";
  return rpcData(r, (e) => rpcErrorMessage("declutter_haul_away_opt_in_state", e)) as boolean | null;
}

export async function setHaulAwayOptIn(itemId: string, on: boolean): Promise<boolean> {
  return rpcData(await supabase.rpc("declutter_set_haul_away_opt_in", { p_item_id: itemId, p_on: on }), (e) => rpcErrorMessage("declutter_set_haul_away_opt_in", e)) as boolean;
}

/** Board 158: hide a live listing from buyers (photos and saves kept; open offers close). */
export async function pauseListing(itemId: string): Promise<string> {
  return rpcData(await supabase.rpc("declutter_pause_listing", { p_item_id: itemId }), (e) => rpcErrorMessage("declutter_pause_listing", e)) as string;
}

/**
 * Board 158: put a paused listing back on sale. DEC-518 review: also an ended one fetchMyEndedPutBack lists; with no
 * photo it comes back as a draft ("draft"), to finish in the sell form.
 */
export async function relistListing(itemId: string): Promise<string> {
  return rpcData(await supabase.rpc("declutter_relist_listing", { p_item_id: itemId }), (e) => rpcErrorMessage("declutter_relist_listing", e)) as string;
}

export interface ListingEdit {
  title: string;
  description: string;
  category: string;
  conditionStars: number;
  deliverySize: DeliverySize;
  handovers: SellerHandover[];
}

/**
 * Audit 1028 D1-1: edit a live listing (20261029205908). The server decides from what changed: a new title,
 * description or category returns "pending_review" (hidden until approved, open offers closed); anything else
 * "live". The four tax confirmations go with every edit (the one checkbox the screen asks for).
 */
export async function editListing(itemId: string, f: ListingEdit): Promise<"live" | "pending_review"> {
  return rpcData(
    await supabase.rpc("declutter_edit_listing", {
      p_item_id: itemId,
      p_title: f.title,
      p_description: f.description,
      p_category: f.category,
      p_condition_stars: f.conditionStars,
      p_delivery_size: f.deliverySize,
      p_handovers: f.handovers,
      p_bought_for_personal_use: true,
      p_not_in_the_business: true,
      p_not_a_frequent_seller: true,
      p_keeps_item_until_handover: true,
    }), (e) => rpcErrorMessage("declutter_edit_listing", e)) as "live" | "pending_review";
}

/** A taken-down listing back to a draft (20261028180400): its words and price are kept, its photos were deleted at take-down. */
export async function reopenListing(itemId: string): Promise<string> {
  return rpcData(await supabase.rpc("declutter_reopen_listing", { p_item_id: itemId }), (e) => rpcErrorMessage("declutter_reopen_listing", e)) as string;
}

export async function attestItem(itemId: string): Promise<void> {
  rpcData(
    await supabase.rpc("declutter_attest_item", {
      p_item_id: itemId,
      p_bought_for_personal_use: true,
      p_not_in_the_business: true,
      p_not_a_frequent_seller: true,
      p_keeps_item_until_handover: true,
    }), (e) => rpcErrorMessage("declutter_attest_item", e));
}

// A type alias (not an interface) so it is assignable to the RPC's Json arg without a cast.
export type PickupWindow = {
  weekday: number;
  starts: string;
  ends: string;
};

export async function setPickupWindows(windows: PickupWindow[]): Promise<number> {
  return rpcData(await supabase.rpc("declutter_set_pickup_windows", { p_windows: windows }), (e) => rpcErrorMessage("declutter_set_pickup_windows", e)) as number;
}

export async function publishItem(itemId: string): Promise<"pending_review" | "live"> {
  track(AhaEvent.DeclutterPostSubmitted, { item_id: itemId }); // flow audit 11-23 (A3)
  const status = rpcData(await supabase.rpc("declutter_publish_item", { p_item_id: itemId }), (e) => rpcErrorMessage("declutter_publish_item", e)) as "pending_review" | "live";
  // PUSH-REACH: a listing that went up is when a seller wants to hear from buyers; the website's push ask, worded for
  // listing (owner 11-20: "Want a ping when someone makes an offer?").
  offerPushAfterAction("listed");
  if (status === "live") track(AhaEvent.DeclutterPostLive, { item_id: itemId });
  // declutter-speed-1124: ask for the new listing's card photos once now, so the first buyer gets them from the CDN
  // (0.13-0.15 s) instead of waiting for the transform (0.49-0.83 s). Not awaited; src/lib/declutter/warmCardPhotos.ts.
  void warmListingCardPhotos(itemId);
  return status;
}

/** The listing's first photo at every card size /declutter and the landing page draw it (warmCardPhotos.ts). */
export async function warmListingCardPhotos(itemId: string): Promise<number> {
  try {
    const rows = unwrap(
      await supabase.from("declutter_item_photos").select("storage_path").eq("item_id", itemId).order("position", { ascending: true }).limit(1),
    ) as { storage_path: string }[] | null;
    const path = rows?.[0]?.storage_path;
    if (!path) return 0;
    return warmCardPhotos([squarePhotoUrl(photoPublicUrl(path), CARD_PHOTO_SMALL_PX), photoCardUrl(path), photoLandingCardUrl(path)]);
  } catch (e) {
    // Only a speed-up: a photo not warmed is made on the first visit, as before. Said in the console, never to the seller.
    console.warn("[declutter] could not warm the new listing's card photos", e);
    return 0;
  }
}

export async function fetchMyItemPrivate(itemId: string) {
  const rows = rpcData(await supabase.rpc("declutter_seller_item_private", { p_item_id: itemId }), (e) => rpcErrorMessage("declutter_seller_item_private", e));
  return (rows ?? [])[0] ?? null;
}

export async function fetchMyItemReview(itemId: string) {
  const rows = rpcData(await supabase.rpc("declutter_my_item_review", { p_item_id: itemId }), (e) => rpcErrorMessage("declutter_my_item_review", e));
  return (rows ?? [])[0] ?? null;
}

/** AI draft from the item's uploaded photos (edge function declutter-ai-draft). */
export interface AiDraft {
  title: string;
  description: string;
  category: string;
  /** VD-1 (owner 12-11): the 2-3 categories the seller confirms one of, best first (starts with `category`). Absent from an older function. */
  categories?: string[] | null;
  deliverySize: DeliverySize;
  conditionStars: number;
  flagged: boolean;
  /** FTUD-170: why the photo tool flagged it, in a few words (null or absent when not flagged, or from an older function). */
  flagReason?: string | null;
  /**
   * Owner 2026-10-29: Claude's suggested starting price in whole dollars, clamped to our own sold
   * prices when the fair-price hint has a range; null (or absent, from an older function) = none.
   */
  priceDollars?: number | null;
  /** One plain line on why that price (never a retail claim: the server drops one). */
  priceReason?: string | null;
  /** Photo coach (owner 2026-10-29): which photo sent (0-based) makes the best cover, or null. */
  coverPhoto?: number | null;
  /** At most one "one more photo would help" tip, or null. */
  photoTip?: string | null;
  /** Audit 11-10 F326: the photos showed no sellable item; the form fills nothing from this answer. Absent from an older function. */
  noItem?: boolean | null;
  /** VD-4: the mailing box Claude would pick (null = none) and the piece count; absent from an older function. */
  shipBox?: "envelope" | "small_box" | "medium_box" | "large_box" | null;
  pieces?: number | null;
}

/** Where the fair-price hint looks, sent so the server can ground Claude's price in our sold prices. */
export type AiHintPoint = { lat: number; lng: number } | null;

/**
 * How long the app waits for the photo tool (draft or banned-item check)
 * before it gives up and says so. The edge function's model calls alone can
 * take ~51.5 s (a 25 s call, a short pause, one 25 s retry on a busy answer),
 * plus its reads, photo downloads and a cold start, so this is a minute: a
 * bound on a hung connection, not a race with a slow answer. A check that
 * times out is handled like any failed check (the listing goes to review).
 */
export const AI_TIMEOUT_MS = 60_000;

async function invokeAi(itemId: string, mode: "draft" | "check", at: AiHintPoint = null): Promise<unknown> {
  return invokeAiBody(at ? { itemId, mode, at } : { itemId, mode });
}

/** One call to the photo tool; `timeoutMs` is longer for Sell a bunch's grouping (lib/declutter/bunch.ts). */
export async function invokeAiBody(body: Record<string, unknown>, timeoutMs = AI_TIMEOUT_MS): Promise<unknown> {
  // FTUD-159: the reader's language, so a Spanish seller's draft is written in Spanish (draftLanguage.ts).
  const sent = getLang() === "es" ? { ...body, lang: "es" } : body;
  const { data, error } = await supabase.functions.invoke("declutter-ai-draft", { body: sent, timeout: timeoutMs });
  if (error) {
    // The client timeout aborted the request: before the answer's headers
    // (FunctionsFetchError around an AbortError) or while its body was read
    // (the AbortError itself).
    const aborted = (error as { name?: unknown }).name === "AbortError" || (error as { context?: { name?: unknown } }).context?.name === "AbortError";
    if (aborted) throw new Error("ai_timed_out");
    // FunctionsHttpError keeps the JSON body on its context.
    const ctx = (error as { context?: Response }).context;
    // Our limit answers 429 in words and the model's limit as ai_unavailable: either way, say to wait.
    if (ctx?.status === 429) throw new Error("ai_rate_limited");
    const body: { error?: unknown } | null = ctx && typeof ctx.json === "function"
      ? await ctx.json().catch((parseErr: unknown) => {
          // A body that is not JSON carries no code: fall through to ai_unavailable.
          console.warn("[declutter] AI error body was not JSON", parseErr);
          return null;
        })
      : null;
    const code = typeof body?.error === "string" ? body.error : "";
    throw new Error(code || "ai_unavailable");
  }
  return data;
}

/** Suggestions from the photos for the seller to edit (row 32). Saves nothing. */
export async function requestAiDraft(itemId: string, at: AiHintPoint = null): Promise<AiDraft> {
  return (await invokeAi(itemId, "draft", at)) as AiDraft;
}

/** How many of a new listing's photos Claude looks at (the edge function's draft mode reads 4 too). */
export { AI_DRAFT_PHOTOS };

/**
 * Owner 2026-10-28: Claude writes a NEW listing from the photos still on the
 * device (no draft exists before step 4). Each photo is cleaned (no location
 * data) and sent once, smaller, in the request; it is never uploaded or kept.
 * Saves nothing.
 */
export async function requestAiDraftFromPhotos(files: File[], at: AiHintPoint = null): Promise<AiDraft> {
  const list = files.slice(0, AI_DRAFT_PHOTOS);
  if (list.length === 0) throw new Error("ai_photos_required");
  const photos: string[] = [];
  for (const f of list) photos.push(await blobToBase64(await cleanListingPhoto(f, 1280, 0.75)));
  return (await invokeAiBody(at ? { mode: "draft", photos, at } : { mode: "draft", photos })) as AiDraft;
}

/**
 * The banned-item check of the SAVED listing (row 34), recorded server-side.
 * Run right before publishing; if it fails the listing still publishes, to
 * an admin's review (the server's fail-safe), so the caller may ignore it.
 */
export async function requestAiCheck(itemId: string): Promise<{ checked: boolean; flagged: boolean }> {
  return (await invokeAi(itemId, "check")) as { checked: boolean; flagged: boolean };
}

/**
 * How a posted listing's check is retried (owner 10-31, 9:15 PM: 27 of a Sell a bunch post were held by the 15-minute
 * fail-safe with no check recorded). The edge logs showed the checks answered 429 (busy) and the old helper asked again
 * AT ONCE, twice, so every try landed in the same full minute. Now: up to 4 tries, waiting 5 s, 20 s, then 60 s
 * between them, so a busy minute has passed before the next try. The edge function also gives checks their own limit
 * (supabase/functions/declutter-ai-draft/checkLimits.ts). Guard: src/test/declutterCheckHasItsOwnLimit.test.ts.
 */
export const CHECK_RETRY_WAITS_MS: readonly number[] = [5_000, 20_000, 60_000];

/**
 * The check, retried before giving up (lead 2026-10-30, item B): a listing whose check never comes back is held for an
 * admin (the server's fail-safe), so retries keep a passing blip or a busy minute from holding it. Resolves null when
 * every try failed; the caller then publishes or saves as usual and the server holds it. `tries` lets a screen the
 * seller is waiting on (Edit) ask twice only.
 */
export async function requestAiCheckWithRetry(
  itemId: string,
  { tries = CHECK_RETRY_WAITS_MS.length + 1, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) }: { tries?: number; wait?: (ms: number) => Promise<void> } = {},
): Promise<{ checked: boolean; flagged: boolean } | null> {
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      return await requestAiCheck(itemId);
    } catch (err) {
      // Not silent: said in the console, and the server holds the listing for an admin (the screen says so).
      console.warn(`[declutter] photo check try ${attempt} of ${tries} failed`, err);
      if (attempt < tries) await wait(CHECK_RETRY_WAITS_MS[Math.min(attempt - 1, CHECK_RETRY_WAITS_MS.length - 1)]);
    }
  }
  return null;
}

/**
 * Admin queue (row 33, B8). Test accounts' listings are left out (20261028022715)
 * unless `includeTest`: the card's "Show test listings" switch, so an admin can
 * approve a test listing in the UI. `p_include_test` is the server half
 * (builder 1, 20261028 admin pending test); the switch is off by default, and
 * off (false) is the server's default.
 */
// Admin-only copy is fetched only on a refusal (lifecycleErrors.ts, loadAdminRpcErrorCopy).
export async function fetchPendingForAdmin(includeTest = false) {
  const res = await supabase.rpc("declutter_admin_pending_items", { p_include_test: includeTest });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_pending_items", e) ?? null) ?? [];
}

export async function reviewListing(itemId: string, approve: boolean, note: string | null): Promise<string> {
  const res = await supabase.rpc("declutter_admin_review_item", { p_item_id: itemId, p_approve: approve, p_note: note ?? "" });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_review_item", e) ?? null) as string;
}

/**
 * Item B (owner 2026-10-29, 20261030071816): an admin takes a reported listing down. The server closes its open
 * offers (buyers told), tells the seller the reason, resolves the report and logs the report id.
 */
export async function takeDownListing(itemId: string, note: string, reportId: string | null): Promise<string> {
  const res = await supabase.rpc("declutter_admin_take_down_item", { p_item_id: itemId, p_note: note, p_report_id: reportId ?? undefined });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_take_down_item", e) ?? null) as string;
}

/**
 * DEC-572: stop a reported listing's sale once a buyer reserved or paid for it (declutter_admin_stop_sale). Answers
 * 'removed' (not paid: the listing came down, the buyer was not charged) or 'problem_opened' (paid: the money stays held
 * and the order is on the Problems card).
 */
export async function stopListingSale(itemId: string, note: string, reportId: string | null): Promise<"removed" | "problem_opened"> {
  const res = await supabase.rpc("declutter_admin_stop_sale", { p_item_id: itemId, p_note: note, p_report_id: reportId ?? undefined });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_stop_sale", e) ?? null) as "removed" | "problem_opened";
}

/** Audit 10-30 #8: the same for a Wanted post (20261030225143). The poster reads the reason. */
export async function takeDownWanted(wantedId: string, note: string, reportId: string): Promise<string> {
  const res = await supabase.rpc("declutter_admin_take_down_wanted", { p_wanted_id: wantedId, p_note: note, p_report_id: reportId });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_take_down_wanted", e) ?? null) as string;
}

export type ReportedQuestion = {
  question_id: string; item_id: string; item_title: string; asker_id: string; seller_id: string;
  question: string; answer: string | null; removed: boolean; is_seed: boolean;
};

/** B48 (owner decision 10-31): the questions behind question and answer reports, read as admin. */
export async function fetchReportedQuestions(questionIds: string[]): Promise<ReportedQuestion[]> {
  if (!questionIds.length) return [];
  const res = await supabase.rpc("declutter_admin_reported_questions", { p_question_ids: questionIds });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return (rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_reported_questions", e) ?? null) ?? []) as ReportedQuestion[];
}

/** B48 (owner decision 10-31, App Store 1.2): an admin removes a reported question, or only its answer; the report resolves. */
export async function removeReportedQuestion(questionId: string, part: "question" | "answer", reportId: string, note = ""): Promise<string> {
  // DEC-575: the admin's reason; the server sends it to the asker (question) or the seller (answer).
  const res = await supabase.rpc("declutter_admin_remove_question", { p_question_id: questionId, p_part: part, p_note: note, p_report_id: reportId });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_remove_question", e) ?? null) as string;
}

export type ReportedReview = {
  review_id: string; reviewer_id: string | null; reviewee_id: string | null; reviewer_side: string;
  stars: number; comment: string | null; removed: boolean; is_seed: boolean;
  /** SHO-473: a Shops review only (shops_admin_reported_reviews, 20261217022409): the shop it is about. */
  shop_id?: string | null; shop_name?: string | null;
};

/** A3-75 (audit 11-01): the Declutter reviews behind review reports, read as admin (members can't read the table). */
export async function fetchReportedReviews(reviewIds: string[]): Promise<ReportedReview[]> {
  if (!reviewIds.length) return [];
  const res = await supabase.rpc("declutter_admin_reported_reviews", { p_review_ids: reviewIds });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return (rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_reported_reviews", e) ?? null) ?? []) as ReportedReview[];
}

/** A3-75: an admin removes a reported Declutter review (members stop seeing it; it leaves the rating); the report resolves. */
export async function removeReportedReview(reviewId: string, reportId: string, note = ""): Promise<string> {
  // DEC-575: the admin's reason; the server sends it to the reviewer.
  const res = await supabase.rpc("declutter_admin_remove_review", { p_review_id: reviewId, p_note: note, p_report_id: reportId });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_remove_review", e) ?? null) as string;
}

/** Audit 10-30 #8: a held Wanted photo an admin looked at and found fine: members see it now. */
export async function releaseWantedPhotos(wantedId: string, reportId: string): Promise<string> {
  const res = await supabase.rpc("declutter_admin_release_wanted_photos", { p_wanted_id: wantedId, p_report_id: reportId });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_release_wanted_photos", e) ?? null) as string;
}

export type ReportedWanted = { wanted_id: string; what: string; poster_id: string; status: string; removed: boolean; is_seed: boolean; photo_paths: string[]; photos_held: string[] };

/** The reports queue's read of reported Wanted posts, whatever their status (admin only, 20261030225143). */
export async function fetchReportedWanted(wantedIds: string[]): Promise<ReportedWanted[]> {
  if (!wantedIds.length) return [];
  const res = await supabase.rpc("declutter_admin_reported_wanted", { p_wanted_ids: wantedIds });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return (rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_reported_wanted", e) ?? null) ?? []) as ReportedWanted[];
}

export type ReportedListing = { item_id: string; title: string; seller_id: string; status: DeclutterStatus; is_seed: boolean };

/** The reports queue's names for reported listings, whatever their status (admin only, 20261030071816). */
export async function fetchReportedListings(itemIds: string[]): Promise<ReportedListing[]> {
  if (!itemIds.length) return [];
  const res = await supabase.rpc("declutter_admin_reported_items", { p_item_ids: itemIds });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return (rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_reported_items", e) ?? null) ?? []) as ReportedListing[];
}

/* ------------------------------------------------------------------------ *
 * Slice 3: offers, Buy, cart, strikes (20261014210518; spec rows 13, 20-22,
 * 36, 38, 56-59, build decisions B25-B37). Nothing here charges a card.
 * ------------------------------------------------------------------------ */

type OfferAction = "accept" | "decline" | "counter" | "withdraw";

export interface MyOffer {
  offer_id: string;
  item_id: string;
  item_title: string;
  my_side: "buyer" | "seller";
  amount_cents: number;
  awaiting: "buyer" | "seller";
  status: "open" | "accepted" | "declined" | "expired" | "withdrawn" | "voided";
  respond_by: string;
  counter_count: number;
  current_price_cents: number;
  /** The seller's own hidden floor; always null on the buyer's rows (B26). */
  floor_price_cents: number | null;
  updated_at: string;
  /** Audit 1d D4-3 (20261030134231): a seller's answer to the buyer's Wanted post, not an offer the buyer made.
   *  Absent before that migration is on prod (read as false). */
  from_wanted?: boolean;
  /** BUY-29 (20261031095146): on the poster's own row only, the id of the still-open Wanted post this offer answers,
   *  so the card can ask to close it after an accept. Null otherwise; absent before that migration is on prod. */
  open_wanted_id?: string | null;
  /** F356 (20261111223500, owner 11-11): on the SELLER's row, the buyer as first name + last initial ("Ann S.").
   *  Null on the buyer's own row and on a reply to a Wanted post; absent before that migration is on prod. */
  buyer_display?: string | null;
  /** DEC-085 (20261209210000): why a voided offer closed; null for older rows and before that migration is on prod. */
  close_reason?: "hold" | "own_hold" | "sold" | "paused" | "taken_down" | "came_down" | "blocked" | "free" | null;
  /** DEC-101 (20261211120000): the item's offers switch. False = the seller turned offers off, so the buyer's card hides
   *  "Answer with a price". Absent before that migration is on prod (read as on). */
  accepts_offers?: boolean;
}

/** FTU-1150: the facts behind "does this paid order wait on its buyer" (declutter_my_cart buyer_state). */
export interface BuyerState {
  set_out_at: string | null;
  picked_up_at: string | null;
  confirmed_at: string | null;
  seller_confirmed_at: string | null;
  /** The buyer said the seller didn't show; the report is waiting. */
  no_show_reported_at: string | null;
  /** The seller said the buyer missed it: the buyer answers by this time. */
  buyer_no_show_answer_by: string | null;
  /** The seller's own delivery: a time to pick, a new time to answer, dropped off, late from. */
  needs_time: boolean;
  move_asked: boolean;
  delivered_at: string | null;
  late_from: string | null;
}

export interface CartLine {
  line_id: string;
  /** Null on a settled sale whose seller deleted their account (the listing went with them; Q2307). */
  item_id: string | null;
  item_title: string;
  my_side: "buyer" | "seller";
  /** Null on a settled sale whose seller deleted their account (read with the shared deleted-person label; Q2307). */
  seller_id: string | null;
  price_cents: number;
  status: "in_cart" | "paid" | "missed" | "cancelled_by_seller" | "removed"; // removed: A2-8, the buyer took it out (20261028221904)
  checkout_by: string;
  order_id: string | null;
  order_status: string | null;
  handover: string | null;
  premium_cents: number | null;
  total_cents: number | null;
  /** Row 101: the item allows porch pickup. */
  porch_ok: boolean;
  /** Owner 2026-10-28 (20261028235247): the ways the seller ticked; null = an older item (every way). Absent before deploy. */
  handovers?: Handover[] | null;
  /** Slice 5: the order's frozen Helpr delivery fee (0 for a pickup; kept after a no-Helpr fallback). */
  delivery_cents?: number | null;
  /** Slice 5: the order's Helpr task (read with helpr_task_view), null for a pickup. */
  delivery_task_id?: string | null;
  /**
   * DB-5 (20261030064929): how the line got here. "buy" = Buy now or a free claim (no strike when its 48 hours run
   * out), "offer" = an accepted offer (a strike), "swap" = one side of an accepted trade (20261108195151; no strike, no
   * money). Absent before that deploy: read as "may carry a strike".
   */
  source?: "buy" | "offer" | "swap" | null;
  /** DC-18 (20261030131715): when an ended line ended (null while in the cart). Absent before that deploy. */
  closed_at?: string | null;
  /** F372 (20261112054500): the item's first photo (storage path); null once it is gone. Absent before that deploy. */
  photo_path?: string | null;
  /**
   * DEC-122 (20261203181503): until when Pay works for this line (the hold on an open order with a page, else the hold
   * + 10 min, or the hold if that ends first); null once it left the cart. Absent before that deploy: read checkout_by.
   */
  pay_until?: string | null;
  /**
   * DEC-475 (20261211030100): a paid pickup, porch or meetup order has its time booked. Null for any other line (no
   * paid order, or a delivery or shipped one); absent before that deploy (read as unknown: the old to-do).
   */
  pickup_booked?: boolean | null;
  /** DEC-475: the time the buyer must book the pickup by (declutter_orders.book_by); same lines as pickup_booked. */
  book_by?: string | null;
  /** DEC-475: the booked pickup time (declutter_bookings.slot_start); same lines as pickup_booked. */
  pickup_at?: string | null;
  /** FTU-1150 (20261221204001): whose move the buyer's paid order is on; null on any other line, absent before that deploy. */
  buyer_state?: BuyerState | null;
  /**
   * FTUD-13 (20261212030000): the seller as "Ann S." on the buyer's own lines, so each checkout card says who it pays.
   * Null on the seller's side, across a block or ban, and for a deleted seller; absent before that deploy.
   */
  seller_name?: string | null;
}

export async function makeOffer(itemId: string, amountCents: number): Promise<string> {
  const offerId = rpcData(await supabase.rpc("declutter_make_offer", { p_item_id: itemId, p_amount_cents: amountCents }), (e) => rpcErrorMessage("declutter_make_offer", e)) as string;
  track(AhaEvent.DeclutterOfferSent, { item_id: itemId }); // flow audit 11-23 (A2)
  // PUSH-REACH: the seller's answer is what the buyer waits for; the website's push ask.
  offerPushAfterAction("offered"); // FTU-1573: its own words, not the jobs ones
  return offerId;
}

/**
 * Smart offers (20261029162620, owner 2026-10-29): the seller's own live or paused item. Off = Buy only; auto
 * accepts offers at or above the item's lowest price (floor_price_cents, set with declutter_set_listing_price) and
 * counters lower ones at it. Auto is saved off whenever offers are off.
 */
export async function setOfferRules(itemId: string, acceptsOffers: boolean, autoOffers: boolean): Promise<void> {
  rpcData(
    await supabase.rpc("declutter_set_offer_rules", { p_item_id: itemId, p_accepts_offers: acceptsOffers, p_auto_offers: autoOffers }),
    (e) => rpcErrorMessage("declutter_set_offer_rules", e),
  );
}

export async function respondOffer(offerId: string, action: OfferAction, amountCents: number | null = null): Promise<string> {
  return rpcData(
    await supabase.rpc("declutter_respond_offer", { p_offer_id: offerId, p_action: action, p_amount_cents: amountCents }),
    (e) => rpcErrorMessage("declutter_respond_offer", e),
  ) as string;
}

/**
 * Q4-112 (DEC-089, DEC-098): the seller ends their own open offers to savers on one item at one price (20261211050000).
 * Each saver is told once. Returns how many ended.
 */
export async function cancelSaverOffer(itemId: string, amountCents: number): Promise<number> {
  return rpcData(
    await supabase.rpc("declutter_cancel_saver_offer", { p_item_id: itemId, p_amount_cents: amountCents }),
    (e) => rpcErrorMessage("declutter_cancel_saver_offer", e),
  ) as number;
}

/** Buy at the price the member SAW; the server refuses if it is higher now. */
/**
 * The Free change (Q2487, owner 2026-10-29): ASK for a free item. The item stays up; the giver picks who gets it,
 * and only that person then has 48 hours to choose a pickup. At most 3 at a time (asks + free items waiting).
 * Returns the ask's id. (declutter_claim_free, which installed app builds still call, now asks the same way.)
 */
export async function requestFree(itemId: string): Promise<string> {
  const id = rpcData(
    await supabase.rpc("declutter_request_free", { p_item_id: itemId }),
    // The pause refusal carries its end date in the hint ("You can ask for free items again on November 29.").
    (e) => {
      const r = e as { message?: unknown; hint?: unknown } | null;
      return r?.message === "free_paused" && typeof r.hint === "string" && r.hint ? r.hint : rpcErrorMessage("declutter_request_free", e);
    },
  ) as string;
  // PUSH-REACH: being picked for a free item starts a 48-hour pickup clock; the website's push ask.
  offerPushAfterAction("freeAsk"); // FTU-1573: its own words, not the jobs ones
  return id;
}

/**
 * Owner 11-01 (Mockup 3): ask for a free item WITH the pickup time picked from the giver's saved times
 * (declutter_request_free_at, 20261101174857). The server refuses a time outside the giver's hours or in the past.
 */
/**
 * DEC-394 step 2: the asker's "Ask for it" sheet found no open pickup time this week. The server re-checks that and tells
 * the giver, at most once a day per item (20261204073355). Never blocks the sheet: a refusal or an older server is said
 * in the console only, since the asker's own choices (Save it, Ask a question) don't depend on it.
 */
export async function noteFreeNoTimes(itemId: string): Promise<void> {
  const { error } = await supabase.rpc("declutter_free_no_times_seen", { p_item_id: itemId });
  if (error && !isMissingRpcNamed(error, "declutter_free_no_times_seen")) {
    console.warn("[free ask] giver not told about no times:", error.message);
  }
}

export async function requestFreeAt(itemId: string, pickupAt: string): Promise<string> {
  const id = rpcData(
    await supabase.rpc("declutter_request_free_at", { p_item_id: itemId, p_pickup_at: pickupAt }),
    (e) => {
      const r = e as { message?: unknown; hint?: unknown } | null;
      return (r?.message === "free_paused" || r?.message === "pickup_time_unavailable") && typeof r.hint === "string" && r.hint
        ? r.hint : rpcErrorMessage("declutter_request_free_at", e);
    },
  ) as string;
  // PUSH-REACH: the giver's pick (with the time already chosen) is what the asker waits for; the website's push ask.
  offerPushAfterAction("freeAsk"); // FTU-1573: its own words, not the jobs ones
  return id;
}

/** Take back the member's own ask. */
export async function withdrawFreeRequest(requestId: string): Promise<void> {
  rpcData(
    await supabase.rpc("declutter_withdraw_free_request", { p_request_id: requestId }),
    (e) => rpcErrorMessage("declutter_withdraw_free_request", e),
  );
}

/** pickup_at: the time the asker chose (20261101174857); null for an older ask. */
export type MyFreeRequest = { id: string; item_id: string; status: string; created_at: string; pickup_at?: string | null; declutter_items?: { title: string; category?: string | null } | null };

/** The member's own open asks, with each item's title (RLS: the asker or the giver reads a row). */
export async function fetchMyFreeRequests(userId: string): Promise<MyFreeRequest[]> {
  return (unwrap(
    // declutter_items!inner: an ask whose item the caller may not read (a test item, hidden by the items read policy's
    // seed rule, 20261020033623) is left out, as the offers and cart lists leave it out (owner 2026-11-01).
    await supabase.from("declutter_free_requests").select("id, item_id, status, created_at, pickup_at, declutter_items!inner(title, category)")
      .eq("requester_id", userId).eq("status", "open").order("created_at", { ascending: true }),
  ) ?? []) as MyFreeRequest[];
}

/** Owner request 11-05 (src/lib/declutter/itemViews.ts): report one view of an item; a guest sends its device id. */
export async function sendItemViewRpc(itemId: string, deviceId: string | null): Promise<void> {
  await supabase.rpc("declutter_record_item_view", { p_item_id: itemId, ...(deviceId ? { p_device_id: deviceId } : {}) });
}

/** Owner request 11-05: how many people saw each of the caller's own items (item id -> people). */
export async function fetchMyItemViewCounts(): Promise<Map<string, number>> {
  const rows = (unwrap(await supabase.rpc("declutter_my_item_view_counts")) ?? []) as { item_id: string; views: number }[];
  return new Map(rows.map((r) => [r.item_id, r.views]));
}

/** The giver's open asks per free listing (RLS lets the giver read the rows), for the Selling list's "Requests (n)". */
export async function fetchOpenFreeRequestCounts(userId: string): Promise<Map<string, number>> {
  const rows = (unwrap(
    await supabase.from("declutter_free_requests").select("item_id").eq("seller_id", userId).eq("status", "open"),
  ) ?? []) as { item_id: string }[];
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.item_id, (out.get(r.item_id) ?? 0) + 1);
  return out;
}

/** A3-81: one of the giver's free listings with people waiting on their pick (title, how many asked, the first ask). */
export type FreeAskToPick = {
  item_id: string; title: string; asked: number; first_at: string;
  /** FTU-1300: the soonest pickup time still ahead among the open asks (an ask ends at its pickup time); absent if none. */
  first_pickup_at?: string;
};

/**
 * A3-81: the giver's free listings that people asked for, for Home's "Pick who gets <item>" (RLS lets the giver read
 * the rows; the same read as fetchOpenFreeRequestCounts, with each item's title). Oldest first ask first.
 */
export async function fetchFreeAsksToPick(userId: string): Promise<FreeAskToPick[]> {
  const rows = (unwrap(
    await supabase.from("declutter_free_requests").select("item_id, created_at, pickup_at, declutter_items!inner(title)")
      .eq("seller_id", userId).eq("status", "open").order("created_at", { ascending: true }),
  ) ?? []) as unknown as FreeAskRow[];
  return groupFreeAsks(rows);
}

export { fetchMyRefundTodos } from "@/lib/declutter/refundRequests";

export type FreeRequester = {
  request_id: string; requester_id: string; display_name: string; avg_rating: number | null; review_count: number | null; created_at: string;
  /** The pickup time the asker picked (20261101174857); null for an ask made before, or from an older app build. */
  pickup_at?: string | null;
  /** F359d: how many Declutter pickups the asker completed as a buyer (20261112053500); null across a block or ban, for a test asker, or before deploy. */
  pickup_count?: number | null;
};

/** The giver's list of who asked for one of their free items, oldest first. */
export async function fetchFreeRequestsForItem(itemId: string): Promise<FreeRequester[]> {
  return (rpcData(
    await supabase.rpc("declutter_free_requests_for_item", { p_item_id: itemId }),
    (e) => rpcErrorMessage("declutter_free_requests_for_item", e),
  ) ?? []) as FreeRequester[];
}

/**
 * FTU-1763 (fix queue 1203 Q4-80 review): the giver's own free item, 'reserved' after a pick with no booked time: the
 * picked person's first name (null across a block or a ban, or for a gone account) and when their 48 hours to choose a
 * pickup end (declutter_free_picked_for_item, 20261211005000). Null when nobody is waiting, and before the read is on
 * the server (PGRST202). A failed read throws.
 */
export async function fetchFreePickedForItem(itemId: string): Promise<{ first: string | null; chooseBy: string } | null> {
  const res = await supabase.rpc("declutter_free_picked_for_item", { p_item_id: itemId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_free_picked_for_item")) return null;
  const row = ((unwrap(res) ?? []) as { first_name: string | null; choose_by: string }[])[0];
  if (!row) return null;
  return { first: typeof row.first_name === "string" && row.first_name.trim() !== "" ? row.first_name.trim() : null, chooseBy: row.choose_by };
}

/** The giver picks one person; everyone else who asked is told. Returns the picked person's cart line id. */
export async function pickFreeRequest(requestId: string): Promise<string> {
  return rpcData(
    await supabase.rpc("declutter_pick_free_request", { p_request_id: requestId }),
    (e) => rpcErrorMessage("declutter_pick_free_request", e),
  ) as string;
}

/** The member's 30-day pause on free items after a missed free pickup: its end, or null. */
export async function fetchMyFreePause(): Promise<string | null> {
  return (rpcData(
    await supabase.rpc("declutter_my_free_pause"),
    // A plain SELECT of the member's own row: it raises nothing, so it has no RPC_ERROR_COPY entry (like declutter_has_agreed_sales).
    () => null,
  ) ?? null) as string | null;
}

/**
 * Finish a cart with one seller whose items are ALL free: no payment page, nothing charged; the order is
 * set at once and goes to the handover (pickup at the seller's home or from the porch). Returns the order id.
 */
export async function checkoutFree(sellerId: string, handover: "pickup_home" | "porch"): Promise<string> {
  track(AhaEvent.DeclutterCheckoutStarted, { kind: "free", handover }); // flow audit 11-23 (A2)
  const order = rpcData(
    await supabase.rpc("declutter_checkout_free", { p_seller_id: sellerId, p_handover: handover }),
    (e) => rpcErrorMessage("declutter_checkout_free", e),
  ) as string;
  track(AhaEvent.DeclutterCheckoutCompleted, { via: "free" });
  return order;
}

export async function buyNow(itemId: string, seenPriceCents: number): Promise<string> {
  trackFunnel("buy_now_tap", { itemId }); // H3 (audit 11-08)
  const held = rpcData(
    await supabase.rpc("declutter_buy_now", { p_item_id: itemId, p_expected_price_cents: seenPriceCents }),
    (e) => rpcErrorMessage("declutter_buy_now", e),
  ) as string;
  track(AhaEvent.DeclutterCartAdded, { item_id: itemId, via: "buy_now" }); // flow audit 11-23 (A2): held into the cart
  // PUSH-REACH: pickup and the seller's messages follow a buy; the website's push ask.
  offerPushAfterAction("bought"); // FTU-1573: its own words, not the jobs ones
  return held;
}

/**
 * A Declutter edge function's answer, or its refusal CODE as the error message
 * (declutterErrorMessage maps the code to plain words). The functions answer
 * `{ error: "<code>" }` on a refusal.
 */
export async function invokeDeclutter(fn: "declutter-card" | "declutter-checkout" | "ship-rates", body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke(fn, { body: { ...body, native: isNativePlatform } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const parsed: { error?: unknown; code?: unknown; reason?: unknown } | null = ctx && typeof ctx.json === "function"
      ? await ctx.clone().json().catch((parseErr: unknown) => {
          // A body that is not JSON carries no code: fall through to the generic message.
          console.warn(`[declutter] ${fn} error body was not JSON`, parseErr);
          return null;
        })
      : null;
    // DEC-128: a Stripe mode refusal carries Jobs-worded sentences in `error`; its reason picks Declutter words.
    if (parsed?.code === "stripe_mode_refused" && typeof parsed.reason === "string") throw new Error(`stripe_mode_${parsed.reason}`);
    if (ctx?.status === 429) throw new Error("declutter_rate_limited");
    const code = typeof parsed?.error === "string" && parsed.error ? parsed.error : "payment_unavailable";
    // DEC-128: the payment functions' own "Please try again." sentence is not a code: it reads as payment_unavailable
    // (try again, nothing was charged). ship-rates keeps its sentence: ShipToMe shows it as is.
    // declutter-card's sentence is about the card page, so it gets card-page words.
    if (fn !== "ship-rates" && /\s/.test(code) && code.endsWith(".")) throw new Error(fn === "declutter-card" ? "card_page_unavailable" : "payment_unavailable");
    throw new Error(code);
  }
  return (data ?? {}) as Record<string, unknown>;
}

/** Stripe's card-saving page (row 36; nothing is charged). Returns its URL. */
export async function startCardSave(): Promise<string> {
  const data = await invokeDeclutter("declutter-card", {});
  if (typeof data.url !== "string") throw new Error("payment_unavailable");
  return data.url;
}

/** Shipping S2: one postage option for the buyer's address (ship-rates; stored 30 min, checkout takes only its id). */
export interface ShipQuote {
  quote_id: string;
  service: "usps_ground_advantage" | "usps_priority" | "ups_ground";
  rate_cents: number;
  delivery_days: number | null;
  preselected: boolean;
}
export interface ShipTo { street1: string; street2?: string; city: string; state: string; zip: string }

/** ship-rates: up to 3 options for this seller's cart lines to this US address (50 states + DC), cheapest first. */
export async function fetchShipRates(sellerId: string, shipTo: ShipTo): Promise<ShipQuote[]> {
  const data = await invokeDeclutter("ship-rates", { seller_id: sellerId, ship_to: shipTo });
  return Array.isArray(data.quotes) ? (data.quotes as ShipQuote[]) : [];
}

/**
 * True when every item has a parcel ("Ship it": declutter_items.ship_preset) and the seller may ship now (S6 2e: no
 * shipping debt owed, declutter_seller_can_ship, the order trigger's own rule). The server checks both again.
 */
export async function fetchItemsCanShip(itemIds: string[], sellerId: string): Promise<boolean> {
  if (itemIds.length === 0) return false;
  const rows = unwrap(await supabase.from("declutter_items").select("id, ship_preset").in("id", itemIds)) as { id: string; ship_preset: string | null }[] | null;
  if (!rows || rows.length !== itemIds.length || !rows.every((r) => !!r.ship_preset)) return false;
  const res = await supabase.rpc("declutter_seller_can_ship", { p_seller_id: sellerId });
  // Before 20261102054848 reaches prod the read is missing: offer it, and the order trigger still refuses (handover_not_offered).
  if (res.error && isMissingRpcNamed(res.error, "declutter_seller_can_ship")) return true;
  return rpcData(res, (e) => rpcErrorMessage("declutter_seller_can_ship", e)) === true;
}

/** Check out one seller's cart lines (row 38): the Stripe page's URL, or paid=true when it already went through. */
export async function startCheckoutPayment(sellerId: string, handover: Handover, slotStart?: string | null, handoff?: "leave" | "hand" | null,
  expectedDeliveryCents?: number | null, quoteId?: string | null, giftCardId?: string | null,
  embedded = false): Promise<{ page: CheckoutPage | null; paid: boolean; giftCents: number; orderId?: string | null }> {
  // A seller delivery carries the picked time (held while the payment page is open), the buyer's door choice
  // and the delivery price the screen showed ("Free" = 0): a different frozen price stops before Stripe.
  track(AhaEvent.DeclutterCheckoutStarted, { kind: "pay", handover }); // flow audit 11-23 (A2)
  const data = await invokeDeclutter("declutter-checkout", {
    action: "pay", seller_id: sellerId, handover,
    ...(handover === "seller_delivery"
      ? { slot_start: slotStart ?? null, handoff: handoff ?? null,
          ...(typeof expectedDeliveryCents === "number" ? { expected_delivery_cents: expectedDeliveryCents } : {}) }
      // B110: a porch / door / meetup pickup carries the day and time the buyer chose before paying (none: they book after).
      : (handover === "porch" || handover === "pickup_home" || handover === "meetup") && slotStart ? { slot_start: slotStart }
        // Shipping S3: a shipped order carries only the quote the buyer picked (the server reads its price and address).
        : handover === "ship" ? { quote_id: quoteId ?? null }
        // Q1930: a Helpr delivery carries the price the screen showed: a different price stops before Stripe
        // (delivery_rate_changed), since routed road miles can land between the quote and Pay.
        : handover === "delivery" && typeof expectedDeliveryCents === "number" ? { expected_delivery_cents: expectedDeliveryCents }
        : {}),
    // Q2106 S5: the buyer's own gift card pays first (declutter-checkout redeems it); the page charges the rest, and a
    // gift that covers it all answers paid:true with no page.
    ...(giftCardId ? { gift_card_id: giftCardId } : {}),
    // Phase W (owner 11-27): the website asks for Stripe's form inside our own sheet; the server may still answer
    // with the hosted page (checkoutPage.ts), and the app never asks (asksForEmbeddedCheckout).
    ...(embedded ? { embedded: true } : {}),
  });
  const page = data.paid === true ? null : checkoutPageFrom(data);
  // An embedded answer the client cannot mount (a key of the other Stripe mode) is a failure to open, never "paid".
  if (!page && data.paid !== true && typeof data.client_secret === "string") throw new Error("payment_unavailable");
  // H3 (audit 11-08): Stripe's page is about to open for this order.
  if (page) trackFunnel("checkout_opened", { orderId: typeof data.order_id === "string" ? data.order_id : null });
  if (data.paid === true) track(AhaEvent.DeclutterCheckoutCompleted, { via: "gift_card" });
  return { page, paid: data.paid === true, orderId: typeof data.order_id === "string" ? data.order_id : null,
    giftCents: typeof data.gift_cents === "number" && Number.isInteger(data.gift_cents) ? data.gift_cents : 0 };
}

/**
 * The seller backs out of an accepted, unpaid sale. Gives the seller a strike
 * (row 19). Through declutter-checkout, which also closes the buyer's open
 * payment page (B45) so the cancelled sale cannot be paid.
 */
export async function sellerCancelSale(itemId: string): Promise<number> {
  const data = await invokeDeclutter("declutter-checkout", { action: "cancel_sale", item_id: itemId });
  return typeof data.strikes === "number" ? data.strikes : 0;
}

/** Row 62: has the member a sale in flight (so the cart opens even with the switch off)? */
export async function fetchHasAgreedSales(): Promise<boolean> {
  // It raises nothing of its own (no switch gate, row 62): a failure is the generic message.
  return rpcData(await supabase.rpc("declutter_has_agreed_sales"), () => null) === true;
}

/** The signed-in member's id (the session supabase-js holds), for the boot hand-over's same-member check. */
const signedInUserId = async () => (await supabase.auth.getSession()).data.session?.user.id;

export async function fetchMyOffers(): Promise<MyOffer[]> {
  const prefetched = await takeMinePrefetch("offers", signedInUserId);
  if (prefetched) return prefetched as MyOffer[];
  return (rpcData(await supabase.rpc("declutter_my_offers"), (e) => rpcErrorMessage("declutter_my_offers", e)) ?? []) as MyOffer[];
}

/**
 * FTUD-135: the buyer's own last price on an offer (their first offer, or their last counter), read from the offer's
 * events (both sides may read them, 20261014210518). The counter card shows it next to the seller's counter, so the
 * buyer sees "You offered $27" beside "their counter". Null when there is none (or it was pruned).
 */
export async function fetchMyLastOfferCents(offerId: string): Promise<number | null> {
  const row = unwrap(await supabase.from("declutter_offer_events").select("amount_cents")
    .eq("offer_id", offerId).eq("actor_side", "buyer").in("action", ["offer", "counter"]).not("amount_cents", "is", null)
    .order("created_at", { ascending: false }).limit(1).maybeSingle()) as { amount_cents: number | null } | null;
  return row?.amount_cents ?? null;
}

export { fetchMyCart } from "@/lib/declutter/myReads";

/** Brand + last 4 of the member's saved card (row 36), or null. Never the Stripe ids. */
export async function fetchMyCard(userId: string): Promise<{ brand: string | null; last4: string | null } | null> {
  const row = unwrap(await supabase.from("declutter_buyer_cards").select("brand, last4").eq("user_id", userId).maybeSingle());
  return (row ?? null) as { brand: string | null; last4: string | null } | null;
}

/** Active Declutter strikes, and when each goes away: the one strikes read lives in strikes.ts (small, so the Warnings tab can read it). */
export { fetchMyActiveStrikeEnds, fetchMyActiveStrikeReasons, fetchMyActiveStrikes } from "@/lib/declutter/strikes";

/**
 * Declutter top 5 (owner 11-19): Selling's seller-tool reads go through this module, the one every Selling test
 * stands in for, so a screen test never reaches the network for them. The code lives in sellerTools.ts.
 */
export { fetchMyAway, fetchItemInMySale, fetchMyShopSale, fetchSaverOfferState, fetchSellerAwayUntil, fetchSellingHome } from "@/lib/declutter/sellerTools";
