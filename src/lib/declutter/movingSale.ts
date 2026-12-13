/**
 * A seller's moving sale as OTHER members see it (docs/specs/declutter-moving-out.md),
 * for the banner on /user/:id. Its own module so the profile page does not
 * pull moving-out mode's whole flow (moves.ts) into the signed-in shared chunk
 * every signed-in page loads (Q178 critical-path budget).
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import type { MoveItem } from "@/lib/declutter/moves";
import { daysBetween, formatMoveDate } from "@/lib/declutter/moveDates";
import { getLang } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";

export { louisianaToday } from "@/lib/declutter/moveDates";

const MOVE_ITEM_COLUMNS = "id, status, title, current_price_cents, area_label, category";

/**
 * The banner's line, plain words, with the exact move-out date (owner
 * 2026-10-17). declutter_seller_moving_sale returns nothing once the date has
 * passed, so there is never a "moved out" line.
 */
export function movingSaleLine(moveOutOn: string, count: number, today: string, more = false): string {
  const items = itemsForSale(count, more);
  const left = daysBetween(today, moveOutOn);
  if (left <= 0) return wordInLang("dms.outToday", `Moving out today. ${items}.`, { items });
  if (left === 1) return wordInLang("dms.outTomorrow", `Moving out tomorrow. ${items}.`, { items });
  const spanish = getLang() === "es";
  const date = formatMoveDate(moveOutOn, spanish);
  return wordInLang("dms.outOn", `Moving out ${date}. ${items}.`, { date, items });
}

/** "12 items for sale" in the reader's language (DEC-314: a Spanish member got the English). */
function itemsForSale(count: number, more: boolean): string {
  if (more) return wordInLang("dms.itemsMore", `${count}+ items for sale`, { n: count });
  return count === 1 ? wordInLang("dms.itemsOne", `${count} item for sale`, { n: count }) : wordInLang("dms.itemsN", `${count} items for sale`, { n: count });
}

/**
 * DEC-311 follow-up (lead 12-13): a GUEST's line, never the move-out date (to a stranger it is the day the house will
 * be empty). "Starts Jan 3 · 3 items for sale" while the start is ahead, else "3 items for sale".
 */
export function guestMovingSaleLine(startsOn: string | null, count: number, today: string): string {
  const items = itemsForSale(count, false);
  if (!startsOn || startsOn <= today) return items;
  const date = shortMoveDate(startsOn);
  return wordInLang("dms.guestStarts", `Starts ${date} · ${items}`, { date, items });
}

/** "Oct 30 – Nov 1 · 2 items for sale" once the seller set a start date (Q2269); else movingSaleLine. */
export function movingSaleWhen(startsOn: string | null, moveOutOn: string, count: number, today: string, more = false): string {
  if (!startsOn) return movingSaleLine(moveOutOn, count, today, more);
  const date = shortMoveDate(moveOutOn);
  const items = itemsForSale(count, more);
  return wordInLang("dms.through", `Moving sale through ${date} (move-out day) · ${items}`, { date, items });
}

/** "Dec 12" in the reader's language. */
function shortMoveDate(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return new Intl.DateTimeFormat(getLang() === "es" ? "es-US" : "en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, day)));
}

/** FTUD-96: the tag on an item in a moving sale, "Moving sale · ends Dec 12", in the reader's language. */
export function movingSaleEndsTag(moveOutOn: string): string {
  const date = shortMoveDate(moveOutOn);
  return wordInLang("ip.movingSaleEnds", `Moving sale · ends ${date}`, { date });
}

/** DEC-564: what "Share sale" says: the sale's own name, then when it ends. */
export function movingSaleShareText(saleName: string | null, moveOutOn: string): string {
  const name = saleName ?? wordInLang("dms.title", "Moving sale");
  const date = shortMoveDate(moveOutOn);
  return wordInLang("dms.shareThrough", `${name}: moving sale through ${date} on Louisiana Helpr`, { name, date });
}

/** Is this item in a moving sale? Signed-in members only: guests have no grant on the column (measured on prod 10-30). */
export async function fetchItemInMovingSale(itemId: string): Promise<boolean> {
  const row = unwrap(await supabase.from("declutter_items").select("in_moving_sale").eq("id", itemId).maybeSingle()) as { in_moving_sale: boolean } | null;
  return row?.in_moving_sale ?? false;
}

const MOVING_SALE_READ_LIMIT = 100;

export interface SellerMovingSale {
  /** The move-out date, YYYY-MM-DD. */
  moveOutOn: string;
  /** Q2269: the seller's name for the sale and its start (YYYY-MM-DD); null when not set or not deployed. */
  saleName: string | null;
  startsOn: string | null;
  items: MoveItem[];
  more: boolean;
}

/** A seller's moving sale as other members see it, or null (none, ended, hidden, blocked). */
export async function fetchSellerMovingSale(sellerId: string): Promise<SellerMovingSale | null> {
  const { data, error } = await supabase.rpc("declutter_seller_moving_sale", { p_seller_id: sellerId });
  if (error) {
    const e = Object.assign(new Error(error.message), error) as Error & { userMessage?: string };
    const words = rpcErrorMessage("declutter_seller_moving_sale", error);
    if (words) e.userMessage = words;
    throw e;
  }
  const sale = ((data ?? []) as { move_out_on: string; sale_name?: string | null; sale_starts_on?: string | null }[])[0];
  if (!sale) return null;
  const rows = (unwrap(
    await supabase
      .from("declutter_items")
      .select(MOVE_ITEM_COLUMNS)
      .eq("seller_id", sellerId)
      .eq("in_moving_sale", true)
      .in("status", ["live", "reserved"])
      .order("live_at", { ascending: false })
      .limit(MOVING_SALE_READ_LIMIT + 1),
  ) ?? []) as MoveItem[];
  if (rows.length === 0) return null;
  return { moveOutOn: sale.move_out_on, saleName: sale.sale_name ?? null, startsOn: sale.sale_starts_on ?? null, items: rows.slice(0, MOVING_SALE_READ_LIMIT), more: rows.length > MOVING_SALE_READ_LIMIT };
}

/** DEC-311: one item of a moving sale as a guest sees it (no area, no category: only what the card draws). */
interface PublicMovingSaleItem { id: string; title: string; current_price_cents: number; status: string; category?: string | null; photo_path: string | null }
/** No move-out date: a guest is never told it (lead 12-13). */
interface PublicMovingSale { saleName: string | null; startsOn: string | null; items: PublicMovingSaleItem[] }

/**
 * DEC-311: the moving sale on a member's public page, for a GUEST (declutter_public_moving_sale, anon only; a member
 * reads fetchSellerMovingSale). null when there is none, it has ended, or the read is not deployed yet.
 */
export async function fetchPublicMovingSale(handle: string): Promise<PublicMovingSale | null> {
  const r = await supabase.rpc("declutter_public_moving_sale", { p_handle: handle });
  if (r.error && isMissingRpcNamed(r.error, "declutter_public_moving_sale")) return null;
  // move_out_on is read only to drop it: an older deployment of the read still sent it.
  const s = unwrap(r) as { move_out_on?: string; sale_name: string | null; sale_starts_on: string | null; items: PublicMovingSaleItem[] } | null;
  if (!s || !Array.isArray(s.items) || s.items.length === 0) return null;
  return { saleName: s.sale_name ?? null, startsOn: s.sale_starts_on ?? null, items: s.items };
}
