/**
 * Shops orders (Shops M1, migration 20261018164442_shops_orders_checkout;
 * docs/specs/local-shops-prep.md L17-L22, L37/F1, L41 + O2).
 *
 * Money moves only through the shop-checkout edge function (it runs the
 * shops_* order RPCs AS the member, then holds, captures or drops the card
 * hold at Stripe). Reads are the member's own rows under RLS (buyer or shop
 * owner), never the Stripe ids (column grants). Every refusal comes back as
 * its code; shopsErrorMessage turns it into plain words.
 */
import { assertNever } from "@/lib/assertNever";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { isNativePlatform } from "@/lib/nativeInit";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { report } from "@/lib/errorLogger";
import { rpcErrorMessage } from "./rpcErrorCopy";
import { noteContactRefusal } from "./errors";
import { louisianaNow } from "./louisianaClock";
import type { ShopHour } from "./api";
import type { HandoverMode } from "./handover";
// SHO-254: orderStatusLabel's one dictionary word (sho.closedByHelprShopPaid) is drawn only by ShopOrderCard, which
// imports enShopOrders; importing it here would put the order words on Home's lazy shop reads (homeLazyReadsStayLight).
import { getLang, t as tr } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { shopWords } from "./shopWords";

export type CancelPolicy = "until_24h_before_ready" | "until_accept" | "until_handover";

/** The three presets a shop picks from (O2). S2-030 (Shops audit 2): a rule whose cancel keeps the small card
 * processing cost is worded "Cancel for a refund until ...", never "Free to cancel"; only until_accept is free
 * (the card is only held).  `label`/`detail` are the words a buyer reads before paying; `shop` is
 * the shop's own settings words (S022, Shops audit 11-12: the picker spoke to the buyer, "your order"). The shop's
 * words follow S2-030 too (launch pass 1): only until_accept says "free", so a shop never promises a free cancel the
 * buyer then pays a card cost on. */
export const CANCEL_POLICY_TEXT: Record<CancelPolicy, { label: string; detail: string; shop: { label: string; hint: string } }> = {
  until_24h_before_ready: {
    label: "Cancel for a refund until 24 hours before the ready date",
    detail: "After the shop accepts, you can cancel for a refund of the price until 24 hours before the ready date. A small card processing cost isn't refunded.",
    shop: {
      label: "Refund until the day before the ready date (default)",
      hint: "After you accept, buyers can cancel and get the price back until 12:00 AM the day before their ready date. You aren't paid for an order cancelled in time. After that, a cancel gets no refund and you're still paid.",
    },
  },
  until_accept: {
    label: "Free to cancel until the shop accepts",
    detail: "Once the shop accepts, the order is final.",
    shop: {
      label: "Free cancel until you accept",
      hint: "Buyers can cancel for free until you accept. After you accept, a cancel gets no refund and you're still paid.",
    },
  },
  // Owner 2026-10-18 ~22:30Z (Q2155): free cancel closes when the ready date begins, or earlier when the shop
  // marks the order ready, never at pickup. What an early ready tap does is the SHOP's choice (owner 2026-10-19:
  // "LET THE SHOPS DECIDE THIS."): READY_TAP_CANCEL_TEXT, and cancelPolicyText for the buyer's exact words.
  until_handover: {
    label: "Cancel for a refund until your order is ready",
    detail: "After the shop accepts, you can cancel for a refund of the price until your ready date begins, or until the shop marks your order ready if its rule says so. A small card processing cost isn't refunded.",
    shop: {
      label: "Refund until the ready date",
      hint: "Once you accept, buyers can cancel and get the price back until 12:00 AM on their ready date. You aren't paid for an order cancelled in time. After that, a cancel gets no refund and you're still paid. Next, choose whether marking it ready ends refunds sooner.",
    },
  },
};
export const CANCEL_POLICIES = Object.keys(CANCEL_POLICY_TEXT) as CancelPolicy[];

/** What a shop's early "ready" tap does to the buyer's free cancel under 'until_handover' (shops.ready_tap_cancel,
 * frozen on each order; shop_order_free_cancel_until, 20261019015018). The shop picks; the default is
 * 'from_day_before'. `label`/`hint` are the shop's settings words, `buyer` what the buyer reads before paying. */
export type ReadyTapCancel = "ends_at_tap" | "from_day_before" | "never_shortens";
export const READY_TAP_CANCEL_TEXT: Record<ReadyTapCancel, { label: string; hint: string; buyer: string }> = {
  ends_at_tap: {
    label: "Marking it ready ends the refund time",
    hint: "Buyers can cancel for a refund until you mark the order ready, or until the ready date begins if that comes first.",
    buyer: "After the shop accepts, you can cancel for a refund of the price until your ready date begins. If the shop marks your order ready sooner, the refund ends then. A small card processing cost isn't refunded.",
  },
  from_day_before: {
    label: "Marking it ready counts from the day before (default)",
    hint: "If you mark an order ready early, buyers can still cancel for a refund until the day before the ready date begins.",
    buyer: "After the shop accepts, you can cancel for a refund of the price until your ready date begins. If the shop marks your order ready, the refund ends then, but never before the day before your ready date. A small card processing cost isn't refunded.",
  },
  never_shortens: {
    label: "Marking it ready never ends the refund time early",
    hint: "Buyers can cancel for a refund until the ready date begins, however early you mark the order ready.",
    buyer: "After the shop accepts, you can cancel for a refund of the price until your ready date begins, even if the shop marks your order ready sooner. A small card processing cost isn't refunded.",
  },
};
export const READY_TAP_CANCELS = Object.keys(READY_TAP_CANCEL_TEXT) as ReadyTapCancel[];
/** SHO-080: the two a shop can pick. ends_at_tap stays a stored value (old shops and orders) but ends the refund at
 * the same moment as from_day_before, because Mark ready is offered only from the day before the ready date. */
export const PICKABLE_READY_TAP_CANCELS: readonly ReadyTapCancel[] = ["from_day_before", "never_shortens"];

/** How paying works, in the words the order sheet and the shop's policies card both show (one source). */
/** S010 (Shops audit 11-12, lead 11-12 by the 10-25 rule and #20 "Words only"): a buyer total says in words that a
 * service fee is inside it, with no fee row, rate or number. */
export const SHOP_SERVICE_FEE_INCLUDED = "Includes a small Louisiana Helpr service fee.";

/** S036 (Shops audit 11-12): the setup fee this order's card really carried (outside total_cents), else 0. */
export function setupFeeChargedCents(o: Pick<ShopOrder, "setup_fee_cents" | "setup_fee_state">): number {
  return o.setup_fee_state === "claimed" ? Math.max(0, Number(o.setup_fee_cents ?? 0)) : 0;
}

/** What the buyer's card paid for this order: total_cents plus a charged setup fee (S036). */
export function buyerPaidCents(o: Pick<ShopOrder, "total_cents" | "setup_fee_cents" | "setup_fee_state">): number {
  return o.total_cents + setupFeeChargedCents(o);
}

// SSH-19 (20261228134844): the window ends when the shop closes on the ready date, if that comes first.
export const ORDER_HOLD_TEXT = "Your card is held, not charged. The shop has 24 hours to accept, or until it closes on your ready date if that's sooner. Your card is charged only if it does.";

/** The buyer's words for a shop's cancel rule, in the member's language (SHO-197). */
export function cancelPolicyText(policy: CancelPolicy, readyTap: ReadyTapCancel | null | undefined): { label: string; detail: string } {
  const { label, detail } = cancelPolicyEnglish(policy, readyTap);
  const rule = policy === "until_handover" ? readyTap ?? "from_day_before" : policy;
  return { label: shopWords(label), detail: wordInLang(`shw.cancel.${rule}`, detail) };
}

/** The preset, and under 'until_handover' the shop's ready-tap choice. */
function cancelPolicyEnglish(policy: CancelPolicy, readyTap: ReadyTapCancel | null | undefined): { label: string; detail: string } {
  if (policy !== "until_handover") return CANCEL_POLICY_TEXT[policy];
  const tap = readyTap ?? "from_day_before";
  return {
    label: tap === "never_shortens" ? "Cancel for a refund until your ready date"
      : tap === "ends_at_tap" ? "Cancel for a refund until the shop marks it ready" : CANCEL_POLICY_TEXT.until_handover.label,
    detail: READY_TAP_CANCEL_TEXT[tap].buyer,
  };
}

/** Midnight at the start of a `YYYY-MM-DD` day in Louisiana (America/Chicago, CST or CDT), as epoch ms; NaN for a bad date. */
export function louisianaMidnightMs(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  for (const offsetH of [6, 5]) {
    const t = Date.UTC(y, m - 1, d, offsetH);
    if (Number.isFinite(t) && louisianaNow(new Date(t)).hhmm === "00:00") return t;
  }
  return Number.NaN;
}

/** When the refund for cancelling ends under a date rule: the ready date's start in Louisiana, or 24 hours before it
 * (shop_order_free_cancel_until). NaN for a bad date. */
export function refundCutoffMs(
  order: Pick<ShopOrder, "cancel_policy" | "ready_date"> & { ready_tap_cancel?: ReadyTapCancel | null },
  readyAt?: string | null,
): number {
  // The ready date begins at midnight in Louisiana (shop_order_free_cancel_until), whatever the device's zone.
  const day = order.ready_date.split("T")[0] ?? "";
  const readyStart = louisianaMidnightMs(day);
  if (order.cancel_policy === "until_24h_before_ready") return readyStart - 24 * 3_600_000;
  // SHO-308: under until_handover the shop's ready tap can end the refund time early, exactly as the server reads it:
  // ends_at_tap at the tap; from_day_before at the tap, but never before the day before the ready date begins.
  const tap = readyAt ? Date.parse(readyAt) : Number.NaN;
  if (order.cancel_policy === "until_handover" && Number.isFinite(tap)) {
    const rule = order.ready_tap_cancel ?? "from_day_before";
    if (rule === "ends_at_tap") return Math.min(readyStart, tap);
    if (rule === "from_day_before") {
      const [y, m, d] = day.split("-").map(Number);
      const prev = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
      return Math.min(readyStart, Math.max(tap, louisianaMidnightMs(prev)));
    }
  }
  return readyStart;
}

/** S2-044 (Shops audit 2): the cancel line an order card shows the buyer, or null when there is none to show. An
 * accepted order only shows its rule while the window can still be open: under until_accept it closed at accept,
 * and under the date rules it closed once the cutoff passed (the ready date's start, or 24 hours before it). Then
 * the card says the time has ended instead of promising a cancel the dialog can't give. */
export function orderCancelLine(
  order: Pick<ShopOrder, "status" | "handed_over_at" | "preorder_item_id" | "cancel_policy" | "ready_tap_cancel" | "ready_date">,
  now: Date = new Date(),
  /** SHO-308: the shop's ready tap (shop_handovers.ready_at), which can end the refund time early. */
  readyAt?: string | null,
): string | null {
  if ((order.status !== "held" && order.status !== "accepted") || order.handed_over_at) return null;
  if (order.preorder_item_id) {
    // SHO-308: once the shop marks a preorder ready it can't be cancelled (BuyerCancelPreorder hides its button too).
    if (order.status === "accepted" && readyAt) return shopWords("The shop marked it ready, so it can't be cancelled any more.");
    return shopWords("You can cancel until the shop marks it ready.");
  }
  if (order.status === "accepted") {
    if (order.cancel_policy === "until_accept") return shopWords("The free-cancel time ended when the shop accepted.");
    const cutoff = refundCutoffMs(order, readyAt);
    if (Number.isFinite(cutoff) && now.getTime() >= cutoff) return shopWords("The cancel-for-a-refund time has ended.");
  }
  return `${cancelPolicyText(order.cancel_policy, order.ready_tap_cancel).label}.`;
}

type OrderStatus =
  | "awaiting_hold" | "held" | "accepted" | "declined" | "expired" | "cancelled" | "superseded" | "handed_over" | "refunded"
  | "partially_refunded";

interface OrderLine {
  id: string;
  item_id: string | null;
  title: string;
  kind: string;
  unit_cents: number;
  quantity: number;
  line_cents: number;
  /** H8 (b): carpet or furniture cleaning done at the buyer's place (frozen on the line). */
  at_buyer?: boolean;
}

export interface ShopOrder {
  id: string;
  buyer_id: string | null;
  seller_id: string | null;
  shop_id: string | null;
  status: OrderStatus;
  close_reason: string | null;
  ready_date: string;
  cancel_policy: CancelPolicy;
  /** 20261019015018: what an early ready tap does to free cancel, frozen when the order was asked for. */
  ready_tap_cancel: ReadyTapCancel;
  note: string;
  decline_reason: string | null;
  items_cents: number;
  premium_cents: number;
  tax_cents: number;
  total_cents: number;
  created_at: string;
  held_at: string | null;
  accept_by: string | null;
  accepted_at: string | null;
  captured_at: string | null;
  closed_at: string | null;
  /** Shops M2 (20261018211820): how this order is handed over, frozen when it was asked for. */
  handover_mode: "porch" | "in_person";
  /** Delivery (20261106180902): pickup, or the shop delivers for its own frozen fee (in total_cents). */
  /** Optional: a row read before the columns deploy has neither (a pickup, no fee). */
  fulfillment?: "pickup" | "shop_delivers" | "helpr_delivers";
  delivery_cents?: number;
  /** Helpr delivery (20261106194913): no Helpr took it, so the order became a pickup and the delivery came back. */
  helpr_unfilled_at?: string | null;
  handed_over_at: string | null;
  /** Custom orders (20261106212437/20261106221300): half when the shop accepts, the rest from the ready date. */
  payment_plan?: "full_hold" | "deposit_50";
  deposit_cents?: number | null;
  balance_cents?: number | null;
  balance_captured_at?: string | null;
  /** The saved card did not take the rest (or none was saved): the buyer pays it from the order. */
  balance_failed_at?: string | null;
  /** H4 (20261105181603): the one-time setup fee this order's page carried, OUTSIDE total_cents; charged only when
   * setup_fee_state is 'claimed'. Optional: an older row read has neither. */
  setup_fee_cents?: number;
  setup_fee_state?: string | null;
  /** Digital downloads (20261108185110): one download, no ready date, pickup or handover. */
  is_digital?: boolean;
  shop_order_lines: OrderLine[];
  /** Preorders (20261108184654): the item this order preorders (paid in full at order), and when its date was pushed. */
  preorder_item_id?: string | null;
  preorder_moved_at?: string | null;
  /** The shop's name (buyer list only); null once the shop is gone or hidden from the buyer. */
  shops?: { name: string } | null;
  /** SHO-295 (12-03): the order's one app refund (shop_refunds, read by column grant), so the card says what came
   * back and whether it went through. PostgREST hands a one-to-one embed back as an object; an array is read too. */
  shop_refunds?: ShopOrderRefund | ShopOrderRefund[] | null;
}

export interface ShopOrderRefund {
  refund_cents: number;
  kept_cents: number;
  tax_kept_cents: number;
  status: "pending" | "succeeded" | "failed" | "held_for_review" | "settled_by_hand";
  executed_at: string | null;
  fee_policy: "keep_card_fee" | "full_shop_pays_fee" | "full_platform_absorbs";
  card_fee_cents: number;
}

export interface OrderTerms {
  cancel_policy: CancelPolicy;
  /** The shop's ready-tap choice (absent from a server older than 20261019015018: the default). */
  ready_tap_cancel?: ReadyTapCancel;
  paused: boolean;
  open_weekdays: number[];
  daily_order_cap: number | null;
  today: string;
  last_day: string;
  full_days: string[];
  /**
   * Q2793: the shop's hours for today have ended (Louisiana time), so today is no longer a ready date.
   * Set on the client from the shop's own hours (withClosedForToday); the server does not send it.
   */
  closed_for_today?: boolean;
}

const ORDER_COLUMNS =
  "id, buyer_id, seller_id, shop_id, status, close_reason, ready_date, cancel_policy, ready_tap_cancel, note, decline_reason, items_cents, " +
  "premium_cents, tax_cents, total_cents, created_at, held_at, accept_by, accepted_at, captured_at, closed_at, handover_mode, fulfillment, delivery_cents, helpr_unfilled_at, handed_over_at, " +
  "payment_plan, deposit_cents, balance_cents, balance_captured_at, balance_failed_at, preorder_item_id, preorder_moved_at, is_digital, setup_fee_cents, setup_fee_state, " +
  "shop_order_lines (id, item_id, title, kind, unit_cents, quantity, line_cents, at_buyer), " +
  // SHO-295 (12-03): every column here is in shop_refunds' authenticated column grant (20261019071055).
  "shop_refunds (refund_cents, kept_cents, tax_kept_cents, status, executed_at, fee_policy, card_fee_cents)";

/**
 * SHO-193 (12-03): an order that never reached the shop is not an order to show. Every refusal after the order froze
 * closes it as 'cancelled' / buyer_cancelled, and an abandoned Stripe page is swept to expired / page_unpaid, both with
 * no hold. The shop sees only orders that got a hold or were paid; the buyer also sees a hold that came back inside
 * shop_mark_order_held before held_at was set (its notice links here, with the S031 words for it).
 */
export const SHOP_SIDE_REACHED = "held_at.not.is.null,accepted_at.not.is.null";
export const BUYER_SIDE_REACHED = `${SHOP_SIDE_REACHED},close_reason.in.(day_full,amount_mismatch,order_closed)`;

/** The member's orders as a buyer (newest first); a page that was never paid is not an order to show. */
export async function fetchMyOrders(userId: string): Promise<ShopOrder[]> {
  const rows = unwrap(
    await supabase.from("shop_orders").select(`${ORDER_COLUMNS}, shops (name)`).eq("buyer_id", userId)
      .not("status", "in", "(awaiting_hold,superseded)").or(BUYER_SIDE_REACHED)
      .order("created_at", { ascending: false }).limit(100),
  );
  const orders = (rows ?? []) as unknown as ShopOrder[];
  // SELL-05: the embed above is null for a shop the member can't see any more (hidden, closed, its owner not in good
  // standing). They paid it, so its name comes from their own orders instead of "A shop".
  const nameless = orders.filter((o) => !o.shops?.name).map((o) => o.id);
  if (nameless.length === 0) return orders;
  const shops = await fetchMyOrderShops(nameless);
  return orders.map((o) => (o.shops?.name || !shops.has(o.id) ? o : { ...o, shops: { name: shops.get(o.id)!.name } }));
}

/** SELL-05: the shop behind each of the buyer's own orders. A failed read never hides the orders: they say "A shop". */
export interface OrderShop { name: string; hours: { weekday: number; opens: string; closes: string }[] }
export async function fetchMyOrderShops(orderIds: string[]): Promise<Map<string, OrderShop>> {
  const res = await supabase.rpc("shops_my_order_shops", { p_order_ids: orderIds.slice(0, 100) });
  // Not deployed yet (PGRST202), or the read failed: reported unless it is the first, and the screen keeps its stand-ins.
  if (res.error) {
    if (!isMissingRpcNamed(res.error, "shops_my_order_shops")) report(res.error, { severity: "warning", tags: { source: "shops.my_order_shops" } });
    return new Map();
  }
  return new Map((res.data ?? []).map((r) => [r.order_id, { name: r.shop_name, hours: (r.hours ?? []) as unknown as OrderShop["hours"] }]));
}

/**
 * SHO-004 (L91): whether the member has an order still to finish (held or accepted), as buyer or as shop. The
 * shop_orders read needs no Shops switch, so ShopsGate asks it once the switch has settled off.
 */
export async function fetchHasOpenShopOrder(userId: string): Promise<boolean> {
  const rows = unwrap(
    await supabase.from("shop_orders").select("id").or(`buyer_id.eq.${userId},seller_id.eq.${userId}`)
      .in("status", ["held", "accepted"]).limit(1),
  );
  return (rows ?? []).length > 0;
}

/**
 * SHO-062: how many of the shop's orders keep it from closing, the same statuses shops_close_my_shop refuses on
 * (awaiting_hold, held, accepted; newest 20261207112408). The owner reads their shop's orders (seller_id RLS), so this
 * is the server's own test, asked before "Close my shop" is offered.
 */
export async function fetchShopOpenOrderCount(shopId: string): Promise<number> {
  const res = await supabase.from("shop_orders").select("id", { count: "exact", head: true })
    .eq("shop_id", shopId).in("status", ["awaiting_hold", "held", "accepted"]);
  unwrap(res); // throws the read error (head: true has no rows; the count rides on the response)
  return res.count ?? 0;
}

/** The orders of the member's own shop (the dashboard), newest first. */
/**
 * S028 (Shops audit 11-12, dashboard CLS 0.63): the shop dashboard's OWN key for the full order rows. The nav badge's
 * one read (my_badge_reads, src/lib/badgeReads.ts) seeds ["shops", "shop-orders", uid] with SHORTER rows (no
 * fulfillment, delivery, deposit, digital, setup-fee or at_buyer columns) after the page's own reads; on the shared
 * key that overwrote the dashboard's cards (the delivery, deposit and payout lines vanished and the page jumped), and
 * within the 60 s staleTime a dashboard opened after Home showed the short rows with no read of its own. A child of
 * the old key, so every ["shops", "shop-orders"] / [..., uid] invalidation still refreshes it.
 */
export const shopDashboardOrdersKey = (uid: string | null) => ["shops", "shop-orders", uid, "full"] as const;

/**
 * SHO-230 (Shops deep audit 12-03): the open orders (waiting for an answer, or accepted and still to make) are read on
 * their own, never cut by the newest-100 window, so a bakery's Thanksgiving orders taken weeks ahead stay on "To do"
 * however many newer orders (closed ones included) came in since. The finished ones are the newest 100, as before.
 * OPEN_ORDERS_CAP is a safety bound far above any one shop's open orders (its daily cap times the 90-day window).
 */
const OPEN_ORDERS_CAP = 1000;
const CLOSED_ORDERS_SHOWN = 100;

export async function fetchShopOrders(userId: string): Promise<ShopOrder[]> {
  const mine = () => supabase.from("shop_orders").select(ORDER_COLUMNS).eq("seller_id", userId);
  const [open, closed] = await Promise.all([
    mine().in("status", ["held", "accepted"]).or(SHOP_SIDE_REACHED)
      .order("created_at", { ascending: false }).limit(OPEN_ORDERS_CAP),
    mine().not("status", "in", "(awaiting_hold,superseded,held,accepted)").or(SHOP_SIDE_REACHED)
      .order("created_at", { ascending: false }).limit(CLOSED_ORDERS_SHOWN),
  ]);
  const rows = [...((unwrap(open) ?? []) as unknown as ShopOrder[]), ...((unwrap(closed) ?? []) as unknown as ShopOrder[])];
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/**
 * Q2104: the buyer's first name for each of the shop's own orders (20261106170629). No entry for a pair that blocked
 * each other or a buyer who deleted their account; another shop's order is skipped by the server.
 */
/** shops_my_order_buyer_names' fallback for a buyer with no first name (English, from SQL). */
const SERVER_NO_NAME = "A shopper";

export async function fetchShopOrderBuyerNames(orderIds: string[]): Promise<Record<string, string>> {
  if (orderIds.length === 0) return {};
  // SMA-25: the server answers 100 at a time; asking only once left a busy shop's oldest open orders (the ones due
  // first) with no name.
  const groups = Array.from({ length: Math.ceil(orderIds.length / 100) }, (_, i) => orderIds.slice(i * 100, (i + 1) * 100));
  const rows = (await Promise.all(groups.map(async (ids) => unwrap(await supabase.rpc("shops_my_order_buyer_names", { p_order_ids: ids })) ?? []))).flat();
  // SHO-231: the server's stand-in for a buyer with no name ('A shopper', 20261106170629) reads in the member's language.
  return Object.fromEntries(rows.map((r) => [r.order_id, r.first_name === SERVER_NO_NAME ? tr("sho.aShopper") : r.first_name]));
}

/** The RPC's error with its plain-words copy (read at each call site) as userMessage. */
function rpcFail(error: { message: string }, words: string | null | undefined): never {
  throw Object.assign(new Error(error.message), error, words ? { userMessage: words } : {});
}

export async function fetchOrderTerms(shopId: string): Promise<OrderTerms> {
  const { data, error } = await supabase.rpc("shops_order_terms", { p_shop_id: shopId });
  if (error) rpcFail(error, rpcErrorMessage("shops_order_terms", error));
  return data as unknown as OrderTerms;
}

/** The cancel preset the member's own shop shows buyers (shops.cancel_policy, readable by column grant). */
/** SHO-106: one row's reading, shared by this fetch and the dashboard's one settings read (shopSettings.ts). */
export const cancelPolicyOf = (row: unknown): CancelPolicy => ((row as { cancel_policy?: CancelPolicy } | null)?.cancel_policy ?? "until_24h_before_ready");
export async function fetchCancelPolicy(shopId: string): Promise<CancelPolicy> {
  return cancelPolicyOf(unwrap(await supabase.from("shops").select("cancel_policy").eq("id", shopId).maybeSingle()));
}

export async function setCancelPolicy(policy: CancelPolicy): Promise<CancelPolicy> {
  const { data, error } = await supabase.rpc("shops_set_cancel_policy", { p_policy: policy });
  if (error) rpcFail(error, rpcErrorMessage("shops_set_cancel_policy", error));
  return data as CancelPolicy;
}

/** The member's own shop's ready-tap choice (shops.ready_tap_cancel, readable by column grant). */
export const readyTapCancelOf = (row: unknown): ReadyTapCancel => ((row as { ready_tap_cancel?: ReadyTapCancel } | null)?.ready_tap_cancel ?? "from_day_before");
export async function fetchReadyTapCancel(shopId: string): Promise<ReadyTapCancel> {
  return readyTapCancelOf(unwrap(await supabase.from("shops").select("ready_tap_cancel").eq("id", shopId).maybeSingle()));
}

/** Custom orders (20261106202917): whether buyers may ask this shop for something made to order, and how it is paid. */
export const CUSTOM_ORDER_MODES = ["off", "full_hold", "deposit_50"] as const;
export type CustomOrderMode = (typeof CUSTOM_ORDER_MODES)[number];
/**
 * What a shop can pick today. "Half up front" stays hidden while the server refuses it (deposit_not_ready, owner
 * 11-07 "Deposit orders stay off"; shops audit 11-08 #1). A shop already on it was moved to paid in full.
 */
export const PICKABLE_CUSTOM_ORDER_MODES: readonly CustomOrderMode[] = ["off", "full_hold"];
export const CUSTOM_ORDER_TEXT: Record<CustomOrderMode, { label: string; hint: string }> = {
  off: { label: "No custom orders", hint: "Buyers order only what you list." },
  full_hold: {
    label: "Custom orders, paid in full",
    hint: "Buyers can ask you for something made to order. When they order your price, their card is held, and it is charged in full when you accept.",
  },
  deposit_50: {
    label: "Custom orders, half up front",
    hint: "Buyers can ask you for something made to order. Half is charged when you accept and the rest on the ready date. If the rest doesn't go through, the buyer pays it before you hand the order over.",
  },
};

export function customOrdersOf(row: unknown): CustomOrderMode {
  const v = (row as { custom_orders?: string } | null)?.custom_orders;
  return (CUSTOM_ORDER_MODES as readonly string[]).includes(v ?? "") ? (v as CustomOrderMode) : "off";
}
export async function fetchCustomOrders(shopId: string): Promise<CustomOrderMode> {
  return customOrdersOf(unwrap(await supabase.from("shops").select("custom_orders").eq("id", shopId).maybeSingle()));
}

/** Sets it for the caller's OWN shop only (shops_set_custom_orders: WHERE owner_id = the caller). */
export async function setCustomOrders(mode: CustomOrderMode): Promise<CustomOrderMode> {
  const { data, error } = await supabase.rpc("shops_set_custom_orders", { p_mode: mode });
  if (error) rpcFail(error, rpcErrorMessage("shops_set_custom_orders", error));
  return data as CustomOrderMode;
}

/** Sets it for the caller's OWN shop only (shops_set_ready_tap_cancel: WHERE owner_id = the caller). */
export async function setReadyTapCancel(choice: ReadyTapCancel): Promise<ReadyTapCancel> {
  const { data, error } = await supabase.rpc("shops_set_ready_tap_cancel", { p_choice: choice });
  if (error) rpcFail(error, rpcErrorMessage("shops_set_ready_tap_cancel", error));
  return data as ReadyTapCancel;
}

/**
 * shop-checkout's answer, or its refusal CODE as the error message. The
 * function answers `{ error: "<code>", code, hint }` on a refusal (SHO-192: code and hint ride on the Error).
 */
async function invokeShopCheckout(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke("shop-checkout", { body: { ...body, native: isNativePlatform } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const parsed: { error?: unknown; code?: unknown; hint?: unknown } | null = ctx && typeof ctx.json === "function"
      ? await ctx.clone().json().catch((parseErr: unknown) => {
          // A body that is not JSON carries no code: the generic message.
          console.warn("[shops] shop-checkout error body was not JSON", parseErr);
          return null;
        })
      : null;
    // SHO-192 (12-03): keep the code and hint. Some refusals put a sentence written for people in `error` (the
    // stripe_mode_refused, an unconfirmed email, the rate limit, TRY_AGAIN); a code lookup can't read a sentence, so
    // the buyer saw "Check your connection". Such a sentence (no code, or a lowercase app code) is shown as it is.
    // A database code (SQLSTATE or PostgREST: duplicate key, timeout, missing function) carries the database's own
    // wording with table and function names, so it stays on the code lookup and reads the generic message.
    const text = typeof parsed?.error === "string" && parsed.error ? parsed.error : "payment_unavailable";
    const code = typeof parsed?.code === "string" && parsed.code ? parsed.code : undefined;
    const hint = typeof parsed?.hint === "string" && parsed.hint ? parsed.hint : undefined;
    const sentence = /\s/.test(text.trim());
    const dbCode = !!code && (/^[0-9A-Z]{5}$/.test(code) || /^PGRST/.test(code));
    // The order note's contact filter (check_violation): only this buyer-ordering path gets the buyer's words. The
    // same SQL sentence from a shop's price note or a Helpr's answer keeps its own words (shopsErrorMessage).
    // In the member's language (errors.ts noteContactRefusal). With no Shops dictionary loaded it is null: then no
    // userMessage, and shopsErrorMessage shows the SQL sentence.
    if (code === "23514" && / in the note\. Keep phone numbers/.test(text)) {
      const words = noteContactRefusal();
      throw Object.assign(new Error(text), { code, hint, ...(words ? { userMessage: words } : {}) });
    }
    const refusal = sentence && !dbCode
      ? Object.assign(new Error(code ?? text), { code, hint, userMessage: text })
      : Object.assign(new Error(text), { code, hint });
    throw refusal;
  }
  return (data ?? {}) as Record<string, unknown>;
}

/** shop-checkout's other actions (delivery.ts: the Helpr quote and the pickup point), with the same refusal codes. */
export const invokeShopCheckoutAction = invokeShopCheckout;

/** Ask for an order: the Stripe page's URL (a card HOLD; nothing is charged until the shop accepts). */
/** H8 (b): the buyer's service address as the order sheet sends it (Louisiana only; the server checks the same). */
export interface ServiceAddressInput { line1: string; city: string; postal_code: string }

/**
 * The terms the buyer read, as shop-checkout compares them (one copy for both order kinds). SHO-074 (12-15): with the
 * shop's handover rule the sheet showed (HandoverModeNote's own read), so a shop that switched to "left out" after the
 * buyer read "in person" is caught (terms_changed) before any payment page opens.
 */
type TermsRead = Pick<OrderTerms, "cancel_policy" | "ready_tap_cancel"> & { handover_mode?: HandoverMode | null };
function termsSent(terms: TermsRead) {
  return {
    cancel_policy: terms.cancel_policy, ready_tap_cancel: terms.ready_tap_cancel ?? "from_day_before",
    ...(terms.handover_mode === "porch" || terms.handover_mode === "in_person" ? { handover_mode: terms.handover_mode } : {}),
  };
}

export async function requestOrder(args: {
  shopId: string; lines: { item_id: string; variant_id?: string; quantity: number }[]; readyDate: string; note: string;
  /** The cancel terms the buyer read (shops_order_terms): shop-checkout answers terms_changed if the shop changed them since. */
  terms: TermsRead;
  /** H8 (b): where an at-home carpet or furniture cleaning is done (taxed there); sent only for such an order. */
  serviceAddress?: ServiceAddressInput | null;
  /** Shop delivers (20261106180902): the drop-off address; none for a pickup. */
  delivery?: { line1: string; line2?: string; city: string; postal_code: string } | null;
  /** Helpr delivery (slice 2): a Helpr delivers, at the price the buyer was shown (refused if it moved). */
  helprCents?: number | null;
  /** SHO-214: the shop's own delivery fee the buyer was shown (refused with delivery_rate_changed if the shop changed it). */
  shopDeliveryCents?: number | null;
  /** SHO-198 (12-03): told the new order's id (shop-checkout answers it), so the app can read it after the payment page. */
  onOrderId?: (orderId: string) => void;
}): Promise<string> {
  const data = await invokeShopCheckout({
    action: "order", shop_id: args.shopId, lines: args.lines, ready_date: args.readyDate, note: args.note,
    terms: termsSent(args.terms),
    ...(args.serviceAddress ? { service_address: args.serviceAddress } : {}),
    ...(args.delivery ? { delivery: args.delivery } : {}),
    ...(args.delivery && args.helprCents ? { delivery_by: "helpr", delivery_cents: args.helprCents }
      : args.delivery && Number.isInteger(args.shopDeliveryCents) ? { delivery_cents: args.shopDeliveryCents } : {}),
  });
  if (typeof data.url !== "string" || !data.url) throw new Error("payment_unavailable");
  if (typeof data.order_id === "string" && data.order_id) args.onOrderId?.(data.order_id);
  return data.url;
}

/**
 * SHO-198 (12-03): one of the buyer's own orders' status (RLS: the member's own rows), or null when there is no such
 * row. Read when the in-app payment page closes, to tell a paid order (held once the webhook lands) from a page the
 * buyer left without paying (still awaiting_hold).
 */
export async function fetchMyOrderStatus(orderId: string): Promise<string | null> {
  const row = unwrap(await supabase.from("shop_orders").select("status").eq("id", orderId).maybeSingle()) as { status?: string } | null;
  return typeof row?.status === "string" ? row.status : null;
}

/**
 * Custom orders (20261106205852): the buyer orders the shop's price. No lines: shops_order_custom_quote freezes the one
 * line at the quoted price; the rest (terms check, tax, the Stripe page) is the ordinary order path. The ready date is
 * from tomorrow (CUSTOM_ORDER_LEAD_DAYS) to 90 days out, on an open, not full day; the server checks the same.
 */
export const CUSTOM_ORDER_LEAD_DAYS = 1;
export async function requestCustomOrder(args: {
  requestId: string; shopId: string; readyDate: string; note: string;
  terms: TermsRead;
  /** SHO-328: where the work is done, when the shop's price is for work at the buyer's place. */
  serviceAddress?: ServiceAddressInput;
  /** SHO-329: the drop-off, with the Helpr price or the shop's own fee the buyer saw (as requestOrder sends them). */
  delivery?: { line1: string; line2?: string; city: string; postal_code: string } | null; helprCents?: number; shopDeliveryCents?: number;
}): Promise<string> {
  const data = await invokeShopCheckout({
    action: "order", shop_id: args.shopId, custom_request_id: args.requestId, ready_date: args.readyDate, note: args.note,
    terms: termsSent(args.terms),
    ...(args.serviceAddress ? { service_address: args.serviceAddress } : {}),
    ...(args.delivery ? { delivery: args.delivery } : {}),
    ...(args.delivery && args.helprCents
      ? { delivery_by: "helpr", delivery_cents: args.helprCents }
      : args.delivery && Number.isInteger(args.shopDeliveryCents) ? { delivery_cents: args.shopDeliveryCents } : {}),
  });
  if (typeof data.url !== "string" || !data.url) throw new Error("payment_unavailable");
  return data.url;
}

/** Custom orders (50% deposit): the shop's tap tries the rest on the saved card first. paid=false: the buyer must pay it. */
export async function chargeOrderRest(orderId: string): Promise<{ paid: boolean; waitingOnBuyer: boolean }> {
  const data = await invokeShopCheckout({ action: "charge_rest", order_id: orderId });
  return { paid: data.paid === true, waitingOnBuyer: data.waiting_on_buyer === true };
}

/**
 * Custom orders: the shop declines a request (or its own price), or the buyer withdraws theirs. Through shop-checkout
 * (close_request), never the RPC directly: it also closes the buyer's unpaid page for that price.
 */
export async function closeCustomRequest(requestId: string): Promise<void> {
  await invokeShopCheckout({ action: "close_request", request_id: requestId });
}

/** Custom orders (50% deposit): the buyer's page for the rest (the Stripe page's URL). */
export async function payOrderRest(orderId: string): Promise<string> {
  const data = await invokeShopCheckout({ action: "pay_balance", order_id: orderId });
  if (typeof data.url !== "string" || !data.url) throw new Error("payment_unavailable");
  return data.url;
}

/** The shop accepts: the hold is charged. charged=false means the charge finishes within minutes. */
export async function acceptOrder(orderId: string): Promise<{ charged: boolean }> {
  const data = await invokeShopCheckout({ action: "accept", order_id: orderId });
  return { charged: data.charged === true };
}

export async function declineOrder(orderId: string, reason: string): Promise<void> {
  await invokeShopCheckout({ action: "decline", order_id: orderId, reason: reason.trim() || null });
}

/** The buyer withdraws before the shop answers: the hold drops, nothing is kept. */
export async function cancelOrderRequest(orderId: string): Promise<void> {
  await invokeShopCheckout({ action: "cancel", order_id: orderId });
}

/** What a buyer's cancel of an accepted order would do now (shops_order_cancel_quote, 20261019071055). */
export interface CancelQuote {
  can_cancel: boolean;
  free?: boolean;
  free_until?: string | null;
  paid_cents?: number;
  refund_cents?: number;
  kept_cents?: number;
  /** The quote RPC is not on the server yet (PGRST202, deploy lag): no cancel is offered. */
  unavailable?: boolean;
}

export async function fetchCancelQuote(orderId: string): Promise<CancelQuote> {
  const { data, error } = await supabase.rpc("shops_order_cancel_quote", { p_order_id: orderId });
  // A brand-new RPC the database has not deployed yet (/code-review of shops-m3-v1 #8): say so, offer nothing.
  if (error && isMissingRpcNamed(error, "shops_order_cancel_quote")) return { can_cancel: false, unavailable: true };
  if (error) rpcFail(error, rpcErrorMessage("shops_order_cancel_quote", error));
  return (data ?? { can_cancel: false }) as unknown as CancelQuote;
}

/**
 * Shops M3: the buyer cancels an accepted order. `expect` is what the screen
 * showed ('free' or 'late'); if the window moved since, the server refuses
 * with cancel_terms_changed and nothing happens.
 */
export async function buyerCancelOrder(
  orderId: string,
  expect: "free" | "late",
): Promise<{ refundCents: number; deliveryRefundCents: number; held: boolean }> {
  const data = await invokeShopCheckout({ action: "buyer_cancel", order_id: orderId, expect });
  return {
    refundCents: typeof data.refund_cents === "number" ? data.refund_cents : 0,
    // SHO-309: a late cancel's Helpr delivery that comes back on its own.
    deliveryRefundCents: typeof data.delivery_refund_cents === "number" ? data.delivery_refund_cents : 0,
    // SHO-320: the refund waits for our team (an order paid in two charges), so it is not on its way yet.
    held: data.refund === "held",
  };
}

/** Shops M3 (L42): the shop cancels an accepted order: the buyer gets everything back, the shop pays the card fee + a strike. */
export async function shopCancelOrder(orderId: string, reason: string): Promise<void> {
  await invokeShopCheckout({ action: "shop_cancel", order_id: orderId, reason: reason.trim() || null });
}

/** Shops M3 (O3): the buyer did not come to an in-person pickup: a late cancel (the shop is paid) + a buyer strike. */
export async function reportNoShow(orderId: string): Promise<void> {
  await invokeShopCheckout({ action: "no_show", order_id: orderId });
}

export type AdminRefundReason = "problem_shop_fault" | "problem_no_fault" | "problem_our_mistake" | "shop_removed";

/** Shops M4: an admin refunds an order by reason (the SQL decides who carries the card fee). */
export async function adminRefundOrder(orderId: string, reason: AdminRefundReason, note: string): Promise<number> {
  const data = await invokeShopCheckout({ action: "admin_refund", order_id: orderId, reason, note: note.trim() });
  // SHO-468: the amount the SQL decided goes back to the buyer (0 when the answer carries none).
  return typeof data.refund_cents === "number" && data.refund_cents > 0 ? data.refund_cents : 0;
}

export type AdminPartReason = "damaged" | "missing" | "not_as_described" | "late" | "other";

/** SHO-301: an admin gives part of the item price back; the server adds its share of the fee and the tax. The same
 * `requestId` is the same refund, and so is the same amount from a form opened again (`already`), unless `onTopOf`
 * says how many refunds of that amount the admin saw and wants one more than. So a retry never pays twice. */
export async function adminRefundPart(
  orderId: string, itemsCents: number, reason: AdminPartReason, note: string, requestId: string, onTopOf?: number,
): Promise<{ refundCents: number; shopShareFrom: "payout" | "next_pay"; pending: boolean; already?: boolean }> {
  const data = await invokeShopCheckout({
    action: "admin_partial_refund", order_id: orderId, items_cents: itemsCents, reason, note, request_id: requestId,
    ...(onTopOf ? { on_top_of: onTopOf } : {}),
  });
  return {
    refundCents: typeof data.refund_cents === "number" ? data.refund_cents : 0,
    shopShareFrom: data.shop_share_from === "next_pay" ? "next_pay" : "payout",
    pending: data.refund === "pending",
    already: data.already === true,
  };
}

/**
 * Shops M3 (/code-review of shops-m3-v1 #1, v2 rule B): an admin records a refund made by hand
 * in the Stripe Dashboard. shop-checkout reads it from Stripe and records it only when it is a
 * live refund on this order's payment for exactly this amount. Answers the outcome.
 */
export async function adminRecordHandRefund(orderId: string, refundId: string, amountCents: number, note: string): Promise<string> {
  const data = await invokeShopCheckout({ action: "admin_record_hand_refund", order_id: orderId, refund_id: refundId, amount_cents: amountCents, note });
  return typeof data.result === "string" ? data.result : "";
}

/**
 * Settle a HELD Shops refund with a refund made in Stripe (admin, Payouts held for review;
 * /code-review of shops-m3 run 3). shop-checkout reads the refund from Stripe and settles the
 * row only when it is live, on the row's payment, and covers the whole refund it owes.
 */
export async function adminSettleHeldShopRefund(refundRowId: string, refundId: string, note: string): Promise<string> {
  const data = await invokeShopCheckout({ action: "admin_settle_held_refund", refund_row_id: refundRowId, refund_id: refundId, note });
  return typeof data.result === "string" ? data.result : "";
}

/** F1 (owner 2026-10-18): 5% of the items, rounded, + 70 cents; the same rule as the order's table CHECK. When the
 * shop itself delivers, the base is the items plus its delivery fee (SHO-201, owner 2026-12-22). */
export function buyerFeeCents(baseCents: number): number {
  return Math.round(baseCents * 0.05) + 70;
}

export { formatCents } from "./formatCents";

/** M3's endings of a charged order, in each side's words. */
const CLOSE_WORDS: Record<string, { buyer: string; shop: string }> = {
  buyer_cancelled_free: { buyer: "Cancelled by you (refunded, less a small card processing cost)", shop: "Cancelled by the buyer in time for a refund" },
  buyer_cancelled_late: { buyer: "Cancelled by you late (not refunded; the shop is paid)", shop: "Cancelled by the buyer late (you are paid)" },
  buyer_no_show: { buyer: "Missed pickup (not refunded; the shop is paid)", shop: "Buyer didn't show (you are paid)" },
  shop_cancelled: { buyer: "Cancelled by the shop (refunded in full)", shop: "Cancelled by you (buyer refunded in full)" },
  no_ready_photo: { buyer: "Refunded in full (the shop never marked it ready)", shop: "Refunded to the buyer (no ready photo)" },
  admin_refunded: { buyer: "Refunded by Louisiana Helpr", shop: "Refunded to the buyer by Louisiana Helpr" },
  // A refund Louisiana Helpr made by hand in Stripe (the shop is not paid until an admin decides).
  refunded_by_hand: { buyer: "Refunded by Louisiana Helpr", shop: "Refunded to the buyer by Louisiana Helpr" },
  // Preorders (20261108184654).
  preorder_cancelled: { buyer: "Preorder cancelled by you (refunded in full)", shop: "Preorder cancelled by the buyer" },
  preorder_date_moved: { buyer: "Preorder cancelled after the date moved (refunded in full)", shop: "Cancelled after you moved the date (buyer refunded in full)" },
  preorder_goal_missed: { buyer: "Preorder didn't reach its goal (refunded in full)", shop: "Goal not reached (buyer refunded in full)" },
  // SHO-245: shop_order_capture_failed closes the order when the card can't be charged; the shop must not make it.
  hold_lost: { buyer: "Cancelled: your card couldn't be charged (nothing charged)", shop: "Cancelled: the buyer's card couldn't be charged. Don't make it." },
  capture_gave_up: { buyer: "Cancelled: your card couldn't be charged (nothing charged)", shop: "Cancelled: the buyer's card couldn't be charged. Don't make it." },
  preorder_shop_late: { buyer: "Not ready in time (refunded in full)", shop: "Not marked ready in time (buyer refunded in full)" },
};

/**
 * SHO-269: a paid, accepted order's stage after accept, from its handover row (a problem first, then the shop's
 * "Handed over" / "Mark complete", then ready). null: still just accepted.
 */
function acceptedStageWords(
  o: Partial<Pick<ShopOrder, "handover_mode" | "fulfillment" | "helpr_unfilled_at" | "shop_order_lines">>,
  side: "buyer" | "shop",
  h: { ready_at: string | null; shop_confirmed_at?: string | null; problem_at: string | null },
): string | null {
  if (h.problem_at) return side === "buyer" ? "Problem reported. Money on hold" : "Buyer reported a problem. Money on hold";
  const service = (o.shop_order_lines ?? []).some((l) => l.kind === "service" || !!l.at_buyer);
  if (h.shop_confirmed_at) {
    if (side === "buyer") return service ? "The shop says it's done" : "The shop says you have it";
    return service ? "Marked done. Paid in 48 hours unless there's a problem" : "Handed over. Paid in 48 hours unless there's a problem";
  }
  if (h.ready_at && !service) {
    const delivery = o.fulfillment === "shop_delivers" || (o.fulfillment === "helpr_delivers" && !o.helpr_unfilled_at);
    if (delivery) return "Ready for delivery";
    if (side === "shop") return "Ready. Waiting for the buyer";
    return o.handover_mode === "porch" ? "Left out for you" : "Ready for pickup";
  }
  return null;
}

/** SHO-368: a download's shop is paid 72 hours after the sale (the capture), unless the buyer reports a problem. */
export const DIGITAL_PAYOUT_HOURS = 72;
export function digitalPayoutAt(capturedAt: string): Date {
  return new Date(Date.parse(capturedAt) + DIGITAL_PAYOUT_HOURS * 3_600_000);
}
/** "Dec 6" (or "6 dic"), Louisiana time. */
export function digitalPayoutDay(capturedAt: string): string {
  return digitalPayoutAt(capturedAt).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US",
    { month: "short", day: "numeric", timeZone: "America/Chicago" });
}

/** "Waiting for the shop", "Accepted", ... in the buyer's (or the shop's) words, in the member's language (SHO-197). */
export function orderStatusLabel(...args: Parameters<typeof orderStatusWords>): string {
  const [o, side] = args;
  // SHO-368: the shop's pill says the day it is paid, not "Paid out" before anything is.
  if (o.is_digital && o.status === "accepted" && o.captured_at && side === "shop") {
    const day = digitalPayoutDay(o.captured_at);
    return wordInLang("shw.soldPaidOn", `Sold · paid to you ${day}`, { day });
  }
  return shopWords(orderStatusWords(...args));
}

function orderStatusWords(
  o: Pick<ShopOrder, "status" | "close_reason" | "captured_at">
    & Partial<Pick<ShopOrder, "preorder_item_id" | "handover_mode" | "fulfillment" | "helpr_unfilled_at" | "shop_order_lines">> & { is_digital?: boolean },
  side: "buyer" | "shop" = "buyer",
  /** SHO-254: the handover's confirmed_how; 'admin' = Louisiana Helpr decided a problem report and paid the shop. */
  confirmedHow?: "buyer" | "auto" | "admin" | null,
  /** SHO-269: the open order's handover row, so the pill follows ready, "Handed over" and a reported problem. */
  stage?: { ready_at: string | null; shop_confirmed_at?: string | null; problem_at: string | null } | null,
): string {
  const closed = o.close_reason ? CLOSE_WORDS[o.close_reason] : undefined;
  // Digital downloads (20261108185110): paid means delivered; nothing is picked up.
  if (o.is_digital && o.status === "accepted") {
    if (!o.captured_at) return side === "buyer" ? "Paid (finishing your payment)" : "Sold (the payment is going through)";
    return side === "buyer" ? "Paid. Ready to download" : "Sold. Paid out 72 hours after the sale";
  }
  if (o.is_digital && o.status === "handed_over") return side === "buyer" ? "Paid. Yours to keep" : "Sold and paid out";
  if (closed && o.status === "partially_refunded") {
    return side === "buyer" ? "Partly refunded by Louisiana Helpr" : "Partly refunded to the buyer by Louisiana Helpr";
  }
  if (closed && (o.status === "refunded" || o.status === "cancelled")) return closed[side];
  switch (o.status) {
    // S2-037 (Shops audit 2): the shop reads its own words; "Waiting for the shop" read as if someone else was waiting on it.
    case "held": return side === "buyer" ? "Waiting for the shop (card held, not charged)" : "Waiting for your answer (card held, not charged)";
    case "accepted":
      if (o.preorder_item_id) return o.captured_at ? (side === "buyer" ? "Preorder, paid in full" : "Preorder, paid") : "Preorder (charging the card)";
      if (o.captured_at && stage) {
        const later = acceptedStageWords(o, side, stage);
        if (later) return later;
      }
      return o.captured_at ? "Accepted and paid" : side === "buyer" ? "Accepted (charging your card)" : "Accepted (charging the buyer's card)";
    case "declined": return "Declined (nothing charged)";
    // S031 (Shops audit 11-12): say why the order closed, not only "Closed".
    case "expired":
      if (o.close_reason === "no_answer") {
        return side === "buyer" ? "The shop didn't answer in time. Your card was never charged." : "Not answered in time (nothing charged)";
      }
      if (o.close_reason === "day_full") return "That day filled up (nothing charged)";
      if (o.close_reason === "amount_mismatch") return "The payment didn't go through (nothing charged)";
      return "Closed (nothing charged)";
    case "cancelled": return o.close_reason === "buyer_cancelled" ? "Withdrawn (nothing charged)" : "Cancelled (nothing charged)";
    case "handed_over":
      if (confirmedHow === "admin") return tr("sho.closedByHelprShopPaid");
      // SHO-280 (Shops audit 12-03): a haircut or a cleaning is done, a delivery delivered; only a pickup is picked up.
      if (o.shop_order_lines?.some((l) => l.kind === "service" || !!l.at_buyer)) return "Done";
      if (o.fulfillment === "shop_delivers" || (o.fulfillment === "helpr_delivers" && !o.helpr_unfilled_at)) return "Delivered";
      return "Picked up";
    case "refunded": return "Refunded";
    case "partially_refunded": return "Partly refunded";
    // Never listed (fetchMyOrders / fetchShopOrders leave them out); worded for completeness.
    case "awaiting_hold": return "Not sent (the payment page was not finished)";
    case "superseded": return "Replaced by a newer order";
    default: return assertNever(o.status, "shop order status");
  }
}

/** "23h 12m" / "12m" (Home's to-do format) left before `acceptBy`, or null once it has passed. */
function leftShort(acceptBy: string | null, now: number): string | null {
  if (!acceptBy) return null;
  const ms = new Date(acceptBy).getTime() - now;
  if (!(ms > 0)) return null;
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? tr("sho.left.hm", { h, m }) : tr("sho.left.m", { m });
}

/** Hours and minutes left to answer, in the member's language (SHO-231), or null once the window has passed. */
export function timeLeftText(acceptBy: string | null, now: number = Date.now()): string | null {
  const left = leftShort(acceptBy, now);
  return left === null ? null : tr("sho.left.toAnswer", { left });
}

/** The last 2 hours to answer a held order: the line turns to the alert ink and says the order drops (SHO-233). */
export const ANSWER_URGENT_MS = 2 * 3_600_000;

/**
 * SHO-233: the shop's deadline line, "Answer by Fri 9:12 AM · 23h 12m left" (Louisiana time, matching the reminders'
 * "by 9:12 AM"), with ", or it drops" in the last 2 hours. Null once the window has passed.
 */
export function answerByLine(acceptBy: string | null, now: number = Date.now()): { text: string; urgent: boolean } | null {
  const left = leftShort(acceptBy, now);
  if (left === null || !acceptBy) return null;
  const at = new Date(acceptBy);
  // SSH-11: the app's language. Written out, not shopLocale(): that file is in signed-in-deep, and Home loads this one.
  const when = at.toLocaleString(getLang() === "es" ? "es-US" : "en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" });
  const urgent = at.getTime() - now <= ANSWER_URGENT_MS;
  return { text: tr(urgent ? "sho.answerByUrgent" : "sho.answerBy", { when, left }), urgent };
}

/** SHO-237: waiting orders soonest deadline first; accepted orders soonest ready date first (then oldest order). */
export function byAnswerDeadline(a: Pick<ShopOrder, "accept_by" | "created_at">, b: Pick<ShopOrder, "accept_by" | "created_at">): number {
  const at = (o: Pick<ShopOrder, "accept_by">) => (o.accept_by ? new Date(o.accept_by).getTime() : Number.POSITIVE_INFINITY);
  return at(a) - at(b) || a.created_at.localeCompare(b.created_at);
}
export function byReadyDate(a: Pick<ShopOrder, "ready_date" | "created_at">, b: Pick<ShopOrder, "ready_date" | "created_at">): number {
  return a.ready_date.localeCompare(b.ready_date) || a.created_at.localeCompare(b.created_at);
}

const DAY_MS = 86_400_000;
const isoToUtc = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const utcToIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** `YYYY-MM-DD` plus whole days (calendar days, no time zone drift). */
function addDaysIso(iso: string, days: number): string {
  return utcToIso(isoToUtc(iso) + days * DAY_MS);
}

/**
 * The earliest ready date: the shop's today + the longest lead time chosen (shops_request_order), and never
 * today once the shop has closed for the day (Q2793, owner rule by recommendation 11-18: a same-day order
 * after closing time waits for the next open day).
 */
export function earliestReadyDate(terms: Pick<OrderTerms, "today" | "closed_for_today">, leadDays: number): string {
  return addDaysIso(terms.today, Math.max(terms.closed_for_today ? 1 : 0, leadDays));
}

/**
 * Q2793: true when the shop's hours for its today have all ended, in Louisiana time. A day with no hours is
 * already greyed out as closed, and a stale `today` (the device crossed midnight since the terms loaded) is left
 * to the server's own check.
 */
export function shopClosedForToday(hours: readonly ShopHour[], today: string, now: Date = new Date()): boolean {
  const { weekday, hhmm } = louisianaNow(now);
  if (new Date(isoToUtc(today)).getUTCDay() !== weekday) return false;
  const todays = hours.filter((h) => h.weekday === weekday);
  return todays.length > 0 && todays.every((h) => h.closes.slice(0, 5) <= hhmm);
}

/** The terms with closed_for_today filled from the shop's hours (the order sheet passes the shop page's hours). */
export function withClosedForToday<T extends Pick<OrderTerms, "today">>(terms: T, hours: readonly ShopHour[] | undefined, now: Date = new Date()): T & { closed_for_today: boolean } {
  return { ...terms, closed_for_today: hours ? shopClosedForToday(hours, terms.today, now) : false };
}

export type ReadyDateProblem = "too_soon" | "too_far" | "closed" | "full";

/**
 * Why a ready date would be refused, in the server's order (ready_date_too_soon,
 * ready_date_too_far, shop_closed_that_day, day_full), or null when it is fine.
 * The calendar greys out every day this returns a reason for.
 */
export function readyDateProblem(
  iso: string,
  terms: Pick<OrderTerms, "today" | "last_day" | "open_weekdays" | "full_days" | "closed_for_today">,
  leadDays: number,
): ReadyDateProblem | null {
  if (iso < earliestReadyDate(terms, leadDays)) return "too_soon";
  if (iso > terms.last_day) return "too_far";
  if (!terms.open_weekdays.includes(new Date(isoToUtc(iso)).getUTCDay())) return "closed";
  if (terms.full_days.includes(iso)) return "full";
  return null;
}

/** The first date the shop can fill this order on (SHO-323: on or after `from`, when given), or null when none in its window. */
export function firstOpenReadyDate(
  terms: Pick<OrderTerms, "today" | "last_day" | "open_weekdays" | "full_days" | "closed_for_today">,
  leadDays: number,
  from: string | null = null,
): string | null {
  const earliest = earliestReadyDate(terms, leadDays);
  for (let d = from && from > earliest ? from : earliest; d <= terms.last_day; d = addDaysIso(d, 1)) {
    if (readyDateProblem(d, terms, leadDays) === null) return d;
  }
  return null;
}

/** Digital downloads (20261108185110): the Stripe page for one download, priced at the buyer's billing address. */
export async function requestDigitalPurchase(itemId: string, billing: { line1: string; city: string; state: string; postal_code: string }): Promise<string> {
  const data = await invokeShopCheckout({ action: "buy_digital", item_id: itemId, billing });
  const url = typeof data.url === "string" ? data.url : "";
  if (!url) throw new Error("payment_unavailable");
  return url;
}
