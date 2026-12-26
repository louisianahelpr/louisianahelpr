/**
 * Declutter trades (owner 10-31, OWNER-DECISIONS "Declutter trades"; server 20261106163703): a buyer offers ONE of
 * their own live listings for a seller's listing; the seller accepts or declines. Item for item, free. In the code it
 * is a "swap" (declutter_swap_offers) so it is never confused with the trade_* names that mean a sale; members read
 * "trade".
 *
 * The one client helper for it. Every RPC refusal is thrown with RPC_ERROR_COPY's words on `userMessage` (api.ts
 * rpcData), never dropped. Until 20261106163703 is on prod (42703 / PGRST204), reads answer "not open to
 * trades" and the switch says it can't be saved yet.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { assertNever } from "@/lib/assertNever";
import { rpcData } from "@/lib/declutter/api";
import { rpcErrorMessage } from "@/lib/declutter/tradeErrors";
// DEC-090: wordInLang keeps the English here, so the post form (tradesOnPost/bunch) does not pull enDeclSell in.
import { wordInLang as word } from "@/lib/i18n/inLang";

// "Open to trades" and what it means on or off are dictionary words now (F260q): enListingParts lp.ld.trades*.

/** The column is not on this database yet (a table read: PostgREST never answers it with PGRST202). */
const notDeployed = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42703" || e.code === "PGRST204") && /trade|swap/.test(e.message ?? "");

/** Whether one listing is open to trades (false before the column is live). */
export async function fetchAcceptsTrades(itemId: string): Promise<boolean> {
  const res = await supabase.from("declutter_items").select("accepts_trades").eq("id", itemId).maybeSingle();
  if (notDeployed(res.error)) return false;
  const row = unwrap(res) as { accepts_trades?: boolean } | null;
  return row?.accepts_trades === true;
}

/** The seller's own listing (draft, live or paused; never a free one): on or off. Off closes its open trade offers. */
export async function setTradeRules(itemId: string, on: boolean): Promise<void> {
  rpcData(
    await supabase.rpc("declutter_set_trade_rules", { p_item_id: itemId, p_accepts_trades: on }),
    (e) => rpcErrorMessage("declutter_set_trade_rules", e),
  );
}

/** The buyer offers their own live listing `offeredItemId` for `itemId`. Returns the trade offer's id. */
export async function offerSwap(itemId: string, offeredItemId: string): Promise<string> {
  return rpcData(
    await supabase.rpc("declutter_offer_swap", { p_item_id: itemId, p_offered_item_id: offeredItemId }),
    (e) => rpcErrorMessage("declutter_offer_swap", e),
  ) as string;
}

/** Which of the member's listings they can offer: live and priced (a free item is claimed, never traded). */
export function tradeableListings<T extends { id: string; status: string; current_price_cents: number }>(
  mine: readonly T[],
  excludeId?: string,
): T[] {
  return mine.filter((it) => it.status === "live" && it.current_price_cents > 0 && it.id !== excludeId);
}

/**
 * FTUD-44: whether a listing can be traded: a trade is only ever a porch or home pickup (the server's
 * declutter_item_free_pickup_ok). No ways saved (an older item) = every way. A ship-only or delivery-only listing can't.
 */
export function tradePickupReady(it: { handovers?: readonly string[] | null; porch_ok?: boolean | null }): boolean {
  const ways = it.handovers;
  if (ways === null || ways === undefined) return true;
  return ways.includes("pickup_home") || (ways.includes("porch") && it.porch_ok !== false);
}

export type SwapAction = "accept" | "decline" | "withdraw";

/** The seller accepts or declines; the buyer takes it back. Returns the new status. */
export async function respondSwap(swapId: string, action: SwapAction): Promise<string> {
  return rpcData(
    await supabase.rpc("declutter_respond_swap", { p_swap_id: swapId, p_action: action }),
    (e) => rpcErrorMessage("declutter_respond_swap", e),
  ) as string;
}

/**
 * FTUD-164: the offered item also brings its first photo, condition and pickup area, and the seller's item its area,
 * so the seller can judge an offer (what it looks like, how worn, how far to fetch it) without leaving the card.
 * Optional: older fixtures and reads leave them out.
 */
type TradeItem = {
  id: string;
  title: string;
  current_price_cents: number;
  /** DEC-367: the seller's own listing paused keeps its trade offers open, but Accept needs it live. */
  status?: string | null;
  condition_stars?: number | null;
  area_label?: string | null;
  area_lat?: number | null;
  area_lng?: number | null;
  photos?: { storage_path: string; position: number }[] | null;
};
type TradeLine = { status: string; order_id: string | null } | null;

/** One trade offer as a side reads it (RLS: the two sides read their own rows). */
export interface MyTrade {
  id: string;
  status: "open" | "accepted" | "declined" | "expired" | "withdrawn" | "voided" | "lapsed" | "completed";
  respond_by: string;
  created_at: string;
  my_side: "buyer" | "seller";
  /** The seller's listing. */
  item: TradeItem | null;
  /** The buyer's listing offered for it. */
  offered: TradeItem | null;
  /** Once accepted: this member's own $0 line for the item they get ('in_cart' until they check out, then 'paid'). */
  my_line_status: string | null;
  /** FTUD-165: the other side's $0 line, so one timeline shows both pickups. Absent in older fixtures. */
  their_line_status?: string | null;
  /**
   * Trades audit 11-08 #10: the ONE order chat both sides use for this trade (no new chat): the checked-out $0 order of
   * the wanted item's line, else of the offered item's line. Both members are the two sides of both orders, so either
   * reads and writes it (declutter_order_talk_view). Null until a side has checked out.
   */
  talk_order_id: string | null;
  /**
   * F356 follow-up (owner 11-11): on the SELLER's side only, the trader as first name + last initial ("Ann S."), from
   * declutter_my_trade_buyer_names (20261112004253). Null on the buyer's side, for a blank name, or before deploy.
   */
  buyer_display: string | null;
}

const TRADE_COLUMNS =
  "id, status, respond_by, created_at, item:declutter_items!declutter_swap_offers_item_id_fkey(id, title, current_price_cents, status, area_lat, area_lng), offered:declutter_items!declutter_swap_offers_offered_item_id_fkey(id, title, current_price_cents, condition_stars, area_label, area_lat, area_lng, photos:declutter_item_photos(storage_path, position)), buyer_line:declutter_cart_items!declutter_swap_offers_buyer_line_id_fkey(status, order_id), seller_line:declutter_cart_items!declutter_swap_offers_seller_line_id_fkey(status, order_id)";

type TradeRow = Omit<MyTrade, "my_side" | "my_line_status" | "talk_order_id" | "buyer_display"> & { buyer_line: TradeLine; seller_line: TradeLine };

/** A checked-out line's order (its chat), or null. */
const checkedOutOrder = (l: TradeLine) => (l && l.status === "paid" && l.order_id ? l.order_id : null);

/**
 * Selling (side "seller"): the open trade offers to answer and the accepted ones, plus (FTUD-166) every trade from the
 * last 7 days whatever became of it, the same history Buying has, so a finished trade no longer vanishes. Buying (side
 * "buyer"): the member's trade offers from the last 7 days. Before 20261106163703 is on prod: none.
 */
const TRADE_HISTORY_DAYS = 7;
export async function fetchMyTrades(side: "buyer" | "seller", userId: string): Promise<MyTrade[]> {
  const base = supabase.from("declutter_swap_offers").select(TRADE_COLUMNS).eq(side === "seller" ? "seller_id" : "buyer_id", userId);
  const since = new Date(Date.now() - TRADE_HISTORY_DAYS * 86_400_000).toISOString();
  const res = side === "seller"
    ? await base.or(`status.in.(open,accepted),created_at.gte.${since}`).order("created_at", { ascending: false }).limit(50)
    : await base.gte("created_at", since).order("created_at", { ascending: false }).limit(50);
  if (res.error && (res.error.code === "PGRST205" || res.error.code === "PGRST200" || res.error.code === "42P01")) return [];
  const rows = (unwrap(res) ?? []) as unknown as TradeRow[];
  const names = side === "seller" && rows.length > 0 ? await fetchTradeBuyerNames() : new Map<string, string>();
  return rows.map(({ buyer_line, seller_line, ...r }) => ({
    ...r,
    my_side: side,
    buyer_display: names.get(r.id) ?? null, // names is empty on the buyer's side (never read there)
    my_line_status: (side === "seller" ? seller_line : buyer_line)?.status ?? null,
    their_line_status: (side === "seller" ? buyer_line : seller_line)?.status ?? null,
    talk_order_id: r.status === "accepted" || r.status === "completed" ? checkedOutOrder(buyer_line) ?? checkedOutOrder(seller_line) : null,
  }));
}

/**
 * F356 follow-up: trade id -> "Ann S." for the caller's own trades as seller (declutter_my_trade_buyer_names). Empty
 * before the function is deployed (the cards then name nobody, as before); any other failure is the transport's: thrown.
 */
async function fetchTradeBuyerNames(): Promise<Map<string, string>> {
  const res = await supabase.rpc("declutter_my_trade_buyer_names");
  if (res.error && isMissingRpcNamed(res.error, "declutter_my_trade_buyer_names")) return new Map();
  const rows = (unwrap(res) ?? []) as { swap_id: string; buyer_display: string | null }[];
  const out = new Map<string, string>();
  for (const r of rows) if (typeof r.buyer_display === "string" && r.buyer_display.trim() !== "") out.set(r.swap_id, r.buyer_display.trim());
  return out;
}

/** What became of a closed trade offer, in one line. */
export function tradeStatusWords(t: Pick<MyTrade, "status" | "my_side">): string {
  switch (t.status) {
    case "accepted": return word("dsl.ts.accepted", "Accepted. Each of you picks up the other's item, free.");
    case "completed": return word("dsl.ts.completed", "Done. You both have your items.");
    case "declined": return word("dsl.ts.declined", "Declined. Nothing changed hands.");
    case "expired": return t.my_side === "buyer" ? word("dsl.ts.expiredBuyer", "The seller didn't answer in 48 hours.") : word("dsl.ts.expiredSeller", "You didn't answer in 48 hours.");
    case "withdrawn": return word("dsl.ts.withdrawn", "Taken back.");
    case "voided": return word("dsl.ts.voided", "Closed: one of the items is no longer available.");
    case "lapsed": return word("dsl.ts.lapsed", "Ended: the trade didn't finish, so it closed. Nothing was charged.");
    case "open": return ""; // still open: the card shows its buttons, not a closing line
    default: return assertNever(t.status);
  }
}

/**
 * Lead 11-08 (trade wording on the order card and the listing row): for each accepted or finished trade, the viewer's
 * OWN listing's id -> the title of the item they get for it ("Traded for <item>", "Your trade: <item>"). The seller's
 * own listing is the trade's item and they get the offered one; the buyer's own listing is the offered one.
 */
export function tradedForMyItems(trades: readonly Pick<MyTrade, "status" | "my_side" | "item" | "offered">[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of trades) {
    if (t.status !== "accepted" && t.status !== "completed") continue;
    const mine = t.my_side === "seller" ? t.item : t.offered;
    const theirs = t.my_side === "seller" ? t.offered : t.item;
    if (mine?.id && theirs?.title) out.set(mine.id, theirs.title);
  }
  return out;
}

/** SELL-08: the other way round, for the card of the item the viewer GOT: that item's id -> their own item's title. */
export function gaveForTheirItems(trades: readonly Pick<MyTrade, "status" | "my_side" | "item" | "offered">[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of trades) {
    if (t.status !== "accepted" && t.status !== "completed") continue;
    const [gave, got] = t.my_side === "seller" ? [t.item, t.offered] : [t.offered, t.item];
    if (got?.id && gave?.title) out.set(got.id, gave.title);
  }
  return out;
}
