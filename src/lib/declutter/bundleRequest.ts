/**
 * Q2268 bundle requests (migration 20261104103528, Board 161): a buyer asks ONE seller for several items in one
 * ask; the seller answers Accept all, Pick some or Decline within 48 hours; each accepted item lands in the
 * buyer's cart like an accepted offer (24 hours to pay, owner BUY-1 10-31), so the existing one checkout / one
 * pickup / one fee carry it from there. Nothing is charged here.
 *
 * Reads go to the two tables (RLS: only the buyer and the seller of a request read it). Before the migration is
 * on the server, a missing table or RPC reads as null and the screens show nothing (never an error).
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcData } from "@/lib/declutter/api";
import { rpcErrorMessage } from "@/lib/declutter/bundleErrors";
import { checkoutAmounts } from "@/lib/declutter/money";
import { getLang, t } from "@/lib/i18n/language";
import { assertNeverSafe } from "@/lib/assertNever";
import "@/lib/i18n/enDeclOffers";

type BundleRequestStatus = "open" | "answered" | "declined" | "expired" | "withdrawn";
type BundleItemOutcome = "accepted" | "not_picked" | "unavailable" | null;
/** DEC-097: what became of an accepted item's cart line (declutter_cart_items.status), via line_id. */
type BundleLineStatus = "in_cart" | "paid" | "missed" | "cancelled_by_seller" | "removed";

interface BundleRequestItem {
  item_id: string;
  price_cents: number;
  outcome: BundleItemOutcome;
  title: string | null;
  /** DEC-097: the accepted item's cart line, when there is one (optional: older reads and tests leave it out). */
  line_status?: BundleLineStatus | null;
  checkout_by?: string | null;
}

export interface BundleRequest {
  id: string;
  buyer_id: string;
  seller_id: string;
  status: BundleRequestStatus;
  respond_by: string;
  created_at: string;
  closed_at: string | null;
  items: BundleRequestItem[];
  /** DEC-092: the buyer as the seller's card names them ("Ann S."), seller side only; null across a block or ban. */
  buyer_display?: string | null;
}

/** The fewest and most items one ask may hold (the server's bundle_size bound). */
export const BUNDLE_MIN_ITEMS = 2;

/**
 * Vinted vs Declutter 12-11 #12: the bundle picker's top line. With the seller's "Buy 2+, get N% off", short of 2
 * picked it says how many more ("Add 1 more to get 10% off"); at 2 or more it names the deal. Null with no deal.
 */
export function bundleProgressWords(picked: number, percent: number | null): string | null {
  if (!percent || percent <= 0) return null;
  const need = BUNDLE_MIN_ITEMS - picked;
  if (need > 0) return t("dof.ba.addMore", { n: need, percent });
  return t("dof.ba.dealOn", { percent });
}
export const BUNDLE_MAX_ITEMS = 20;

type Row = Omit<BundleRequest, "items"> & {
  declutter_bundle_request_items: {
    item_id: string; price_cents: number; outcome: BundleItemOutcome; declutter_items: { title: string | null } | null;
    declutter_cart_items: { status: BundleLineStatus; checkout_by: string | null } | null;
  }[] | null;
};

/** PostgREST before the tables exist: 42P01 (undefined table) or PGRST205 (not in the schema cache). */
function tableMissing(error: { code?: string } | null): boolean {
  return !!error && (error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST200");
}

/**
 * The signed-in member's bundle requests on one side, newest first: as the seller only the open ones (what is
 * left to answer); as the buyer the last 7 days (so an answer, a no or an expiry is still told). Null before the
 * migration is on the server.
 */
export async function fetchBundleRequests(side: "buyer" | "seller", userId: string): Promise<BundleRequest[] | null> {
  let q = supabase
    .from("declutter_bundle_requests")
    .select("id,buyer_id,seller_id,status,respond_by,created_at,closed_at,declutter_bundle_request_items(item_id,price_cents,outcome,declutter_items(title),declutter_cart_items(status,checkout_by))")
    .eq(side === "seller" ? "seller_id" : "buyer_id", userId)
    .order("created_at", { ascending: false })
    .limit(20);
  q = side === "seller"
    ? q.eq("status", "open").gt("respond_by", new Date().toISOString())
    : q.gt("created_at", new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString());
  const [res, names] = await Promise.all([q, side === "seller" ? fetchBundleBuyerNames() : Promise.resolve(new Map<string, string>())]);
  if (tableMissing(res.error)) return null;
  const data = unwrap(res);
  return ((data ?? []) as unknown as Row[]).map(({ declutter_bundle_request_items: lines, ...r }) => ({
    ...r,
    buyer_display: names.get(r.id) ?? null,
    items: (lines ?? [])
      .map((l) => ({
        item_id: l.item_id, price_cents: l.price_cents, outcome: l.outcome, title: l.declutter_items?.title ?? null,
        line_status: l.declutter_cart_items?.status ?? null, checkout_by: l.declutter_cart_items?.checkout_by ?? null,
      }))
      .sort((a, b) => b.price_cents - a.price_cents || a.item_id.localeCompare(b.item_id)),
  }));
}

/**
 * DEC-092: request id -> "Ann S." for the caller's own open asks as seller (declutter_my_bundle_buyer_names). Empty
 * before the function is deployed (the card then says "A buyer", as before); any other failure is thrown.
 */
async function fetchBundleBuyerNames(): Promise<Map<string, string>> {
  const res = await supabase.rpc("declutter_my_bundle_buyer_names");
  if (res.error && isMissingRpcNamed(res.error, "declutter_my_bundle_buyer_names")) return new Map();
  const rows = (unwrap(res) ?? []) as { request_id: string; buyer_display: string | null }[];
  const out = new Map<string, string>();
  for (const r of rows) if (typeof r.buyer_display === "string" && r.buyer_display.trim() !== "") out.set(r.request_id, r.buyer_display.trim());
  return out;
}

/** The buyer's ask: 2 to 20 live items of one seller, at today's prices. Returns the request id. */
export async function requestBundle(itemIds: string[]): Promise<string> {
  return rpcData(
    await supabase.rpc("declutter_request_bundle", { p_item_ids: itemIds }),
    (e) => rpcErrorMessage("declutter_request_bundle", e),
  ) as string;
}

/**
 * The seller's answer: `null` = Accept all, a non-empty list = Pick some, `[]` = Decline.
 * Returns how many items went to the buyer's cart (an item sold meanwhile is never charged).
 */
export async function answerBundle(requestId: string, acceptItemIds: string[] | null): Promise<number> {
  return rpcData(
    await supabase.rpc("declutter_answer_bundle", { p_request_id: requestId, p_accept_item_ids: acceptItemIds }),
    (e) => rpcErrorMessage("declutter_answer_bundle", e),
  ) as number;
}

/** The buyer takes an open ask back. */
export async function withdrawBundle(requestId: string): Promise<void> {
  rpcData(await supabase.rpc("declutter_withdraw_bundle", { p_request_id: requestId }), (e) => rpcErrorMessage("declutter_withdraw_bundle", e));
}

/** True when the server does not have the ask yet (the button then says nothing and stays hidden). */
export function bundleAskMissing(error: unknown): boolean {
  return isMissingRpcNamed(error, "declutter_request_bundle");
}

/** "$12.00" total of the asked prices. */
export function bundleTotalCents(items: { price_cents: number }[]): number {
  return items.reduce((n, i) => n + i.price_cents, 0);
}

/**
 * DEC-092: what checking out these prices together costs the buyer: one checkout total with the buyer fee once
 * (checkoutAmounts, the rule declutter_start_checkout freezes), the same figure family as each item's own price.
 */
export function bundleCheckoutTotalCents(pricesCents: number[]): number {
  return checkoutAmounts(pricesCents).totalCents;
}

/**
 * FTUD-83: the ask and the seller's Accept show prices before the seller's bundle discount (the exact discount is the
 * server's: each line N% off, never below the item's lowest price, worked out at checkout). With 2 or more items and a
 * discount on, they say so, so neither side thinks the shown total is what checkout charges.
 */
export function bundleBeforeDiscountWords(percent: number | null | undefined, itemCount: number): string {
  return percent && percent > 0 && itemCount >= BUNDLE_MIN_ITEMS ? t("dof.bq.beforeDiscount", { pct: percent }) : "";
}

/** FTUD-84: the bundle asks a seller accepted while the buyer had no card (answer -1), remembered on this device. */
const WAIT_CARD_KEY = "lh:bundle-wait-card";
export function bundleWaitsOnCard(requestId: string): boolean {
  try { return (JSON.parse(localStorage.getItem(WAIT_CARD_KEY) ?? "[]") as string[]).includes(requestId); }
  catch {
    // storage off or unreadable: the line just does not show after a reload
    return false;
  }
}
export function rememberBundleWaitsOnCard(requestId: string): void {
  try {
    const ids = (JSON.parse(localStorage.getItem(WAIT_CARD_KEY) ?? "[]") as string[]).filter((x) => x !== requestId);
    localStorage.setItem(WAIT_CARD_KEY, JSON.stringify([...ids.slice(-49), requestId]));
  } catch { /* storage off: the line still shows until this screen closes */ }
}

/** DEC-097: the small word beside an item on the buyer's card, from its outcome and its cart line. */
export function bundleItemChip(i: BundleRequestItem): string | null {
  if (!i.outcome) return null;
  // DEC-091: paused, taken down or blocked closes an item too, so the chip never claims it sold.
  if (i.outcome === "unavailable") return t("dof.bq.chipGone");
  if (i.outcome === "not_picked") return t("dof.bq.chipNotPicked");
  if (i.line_status === "paid") return t("dof.br.chipPaid");
  if (i.line_status === "missed") return t("dof.br.chipBack");
  // The seller backed out (their strike, not the buyer's), so the chip never reads like the buyer missed paying.
  if (i.line_status === "cancelled_by_seller") return t("dof.br.chipSellerCanceled");
  if (i.line_status === "removed") return t("dof.br.chipRemoved");
  return t("dof.bq.chipInCart");
}

/** The buyer's status line for one request (both sides read the same facts; only the buyer reads closed ones). */
export function buyerStatusWords(r: BundleRequest): string {
  const n = r.items.length;
  const accepted = r.items.filter((i) => i.outcome === "accepted").length;
  const gone = r.items.filter((i) => i.outcome === "unavailable").length;
  switch (r.status) {
    case "open":
      return new Date(r.respond_by).getTime() <= Date.now()
        ? t("dof.bq.noAnswer")
        : t("dof.bq.waiting", { when: whenWords(r.respond_by) });
    case "answered": {
      // DEC-097: the line follows the cart lines, so it never says "pay within 24 hours" after paying or lapsing.
      const lines = r.items.filter((i) => i.outcome === "accepted");
      const inCart = lines.filter((i) => !i.line_status || i.line_status === "in_cart");
      if (inCart.length === 0 && lines.some((i) => i.line_status === "paid")) return t("dof.br.paid", { a: accepted, n });
      // The buyer took every accepted line out themselves: no strike, so it never says they missed paying.
      if (inCart.length === 0 && lines.length > 0 && lines.every((i) => i.line_status === "removed")) return t("dof.br.removed", { a: accepted, n });
      // Only lines the buyer let lapse count as missed; a seller cancel is the seller's strike.
      if (inCart.length === 0 && lines.some((i) => i.line_status === "missed")) return t("dof.br.missed", { a: accepted, n });
      if (inCart.length === 0 && lines.some((i) => i.line_status === "cancelled_by_seller")) return t("dof.br.sellerCanceled", { a: accepted, n });
      const by = inCart.map((i) => i.checkout_by).filter((x): x is string => !!x).sort()[0];
      const head = gone > 0 ? t("dof.br.acceptedHeadGone", { a: accepted, n, g: gone }) : t("dof.br.acceptedHead", { a: accepted, n });
      return `${head} ${by ? t("dof.br.payBy", { when: whenWords(by) }) : t("dof.br.payWithin")}`;
    }
    case "declined":
      return gone > 0 && accepted === 0 && r.items.every((i) => i.outcome !== "not_picked")
        ? t("dof.bq.gone")
        : t("dof.bq.saidNo");
    case "expired":
      return t("dof.bq.noAnswer");
    case "withdrawn":
      return t("dof.bq.withdrawn");
    default:
      // A new request status is a build error here; at runtime an unknown one shows no line, as before.
      return assertNeverSafe(r.status, "", "buyerStatusWords bundle request status");
  }
}

/** "Thu 3:15 PM", Louisiana time ("jue, 3:15 p.m." in Spanish, DEC-090). */
export function whenWords(iso: string): string {
  return new Date(iso).toLocaleString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
}
