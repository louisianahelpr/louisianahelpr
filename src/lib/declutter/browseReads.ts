/**
 * Declutter's list and card reads: the listings, their photos and drop columns, the hearts, and a photo's address.
 * Split out of api.ts (SPQ-02, SPQ-03, DEC-606, 2026-12-30): Browse, Search, a public profile and the job page use only
 * these, and in one file each downloaded the selling, checkout and admin calls too (about 14 KB compressed). api.ts
 * still exports every name here, so import from "@/lib/declutter/api" as before; the bundler follows the re-export to
 * this file. Nothing here may import api.ts (a circle). Guard: src/test/coldPagesStayLight.test.ts.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { LANDING_CARD_PHOTO } from "@/lib/declutter/landingCardPhoto";
import { wordInLang } from "@/lib/i18n/inLang";
import { track, AhaEvent } from "@/lib/analytics";
import { readItems, type ItemRead } from "@/lib/declutter/myReads";
import { spendItemPrefetch, takeItemPhotosPrefetch, type BootRead } from "@/lib/declutter/itemPrefetchTake";
import { takeFirstScreenDropStates, takeFirstScreenItems, takeFirstScreenPhotos, takeFirstScreenWatching } from "@/lib/declutter/bootPrefetch";
import { takeGuestDropStates, takeGuestItems, takeGuestPhotos } from "@/lib/declutter/guestBootPrefetch";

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

/** The ways a seller can tick on step 4 (owner 2026-10-28; pickup at the door is no longer one of them). */
export type SellerHandover = "porch" | "seller_delivery" | "meetup" | "delivery";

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
export async function readDropColumns(run: (columns: string) => PromiseLike<ItemRead>, extra = ""): Promise<unknown> {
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
 * BUY-52: the live listings whose price dropped from over `maxDollars` since `since` (a saved search's "N new" counts
 * them; saved_search_new_counts and this read share declutter_dropped_into_budget). Before that function is on the
 * server (PGRST202 / 42883) the answer is none, so Browse marks by live_at alone, as it did.
 */
export async function fetchDroppedIntoBudget(since: string, maxDollars: number): Promise<Set<string>> {
  const res = await supabase.rpc("declutter_dropped_into_budget", { p_since: since, p_max_budget: maxDollars });
  if (res.error && (isMissingRpcNamed(res.error, "declutter_dropped_into_budget") || res.error.code === "42883")) return new Set();
  return new Set((unwrap(res) ?? []) as string[]);
}

/** The signed-in member, asked only when a boot hand-over exists (itemPrefetchTake.ts). */
export const sessionUserId = async () => (await supabase.auth.getSession()).data.session?.user.id;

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

export async function fetchWatching(userId: string): Promise<Set<string>> {
  const prefetched = await takeFirstScreenWatching(userId);
  if (prefetched) return new Set(prefetched);
  const rows = unwrap(await supabase.from("declutter_watchlist").select("item_id").eq("user_id", userId));
  return new Set((rows ?? []).map((r: { item_id: string }) => r.item_id));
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

export async function setWatch(itemId: string, watch: boolean): Promise<string> {
  const r = rpcData(await supabase.rpc("declutter_set_watch", { p_item_id: itemId, p_watch: watch }), (e) => rpcErrorMessage("declutter_set_watch", e)) as string;
  track(AhaEvent.DeclutterSaved, { item_id: itemId, on: watch }); // flow audit 11-23 (A2)
  return r;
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

/** Row 62: has the member a sale in flight (so the cart opens even with the switch off)? */
export async function fetchHasAgreedSales(): Promise<boolean> {
  // It raises nothing of its own (no switch gate, row 62): a failure is the generic message.
  return rpcData(await supabase.rpc("declutter_has_agreed_sales"), () => null) === true;
}
