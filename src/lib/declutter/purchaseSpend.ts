/**
 * A3-112 (audit 8, 11-01): Money > Spent read jobs, refunds, gift cards, tips and crew fees only, so what a member paid
 * for Declutter items showed only under Receipts. This is the buyer-side twin of A3-56 (salePayouts.ts for Earned).
 * The rows follow Receipts' rule for a paid order (orderReceipts in src/pages/profile/Receipts.tsx; parity guard in
 * src/test/declutterPurchasesSpent.test.tsx): a paid / handed-over / refunded order with paid_at; what the card was
 * charged (declutter_my_paid_cents, else total_cents). DBU-14: a refunded order counts what did not come back (a missed
 * pickup keeps the service fee); refunded to the last cent, or not known yet, it is $0 and says "Refunded".
 * Reads, all the buyer's own rows (RLS): declutter_orders, the order's cart lines (item_title, whatever their age), declutter_my_paid_cents and declutter_my_refunded_cents (a part refund is netted). No writes.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { fetchMyPaidCents } from "@/lib/declutter/paidCents";
import { fetchMyRefundedCents, netOfRefund } from "@/lib/declutter/refundedCents";
import { cardPartOf, extraPurchases, fetchCardExtras, keptOnCard, type CardExtras, type OrderGift } from "@/lib/declutter/cardExtras";

export interface PurchaseOrder { id: string; status: string; total_cents: number; paid_at: string | null }
export interface PurchaseRow { id: string; /** Where the row opens; an order's row opens the order. */ to?: string; title: string; ms: number; cents: number; refunded: boolean; /** "· $15.00 refunded" for a part refund (Receipts' words). */ note: string; /** A job boost: Spent lists it apart from the Declutter purchases. */ boost?: boolean }

const COUNTED = ["paid", "handed_over", "refunded"];

export function purchaseRows(
  orders: readonly PurchaseOrder[], titles: ReadonlyMap<string, string[]>, paid: ReadonlyMap<string, number> | null,
  /** What came back per order (declutter_my_refunded_cents); a part refund is netted. Null: not deployed. */
  refundedBack: ReadonlyMap<string, number> | null = null,
  /** MOQ-11: the gift card's part of an order, which never left the member's card. */
  gifts: ReadonlyMap<string, OrderGift> = new Map(),
): PurchaseRow[] {
  return orders
    .filter((o) => o.paid_at && COUNTED.includes(o.status))
    .map((o) => {
      const t = titles.get(o.id) ?? [];
      const title = t.length === 0 ? "Declutter purchase" : t.length === 1 ? t[0] : `${t[0]} and ${t.length - 1} more`;
      const refunded = o.status === "refunded";
      const back = refundedBack?.get(o.id);
      const part = cardPartOf(paid?.get(o.id) ?? o.total_cents, back, gifts.get(o.id));
      const net = netOfRefund(part.charged, part.refunded);
      const gone = refunded && !keptOnCard(part, back);
      return { id: o.id, title, ms: Date.parse(o.paid_at!), cents: gone ? 0 : net.cents, refunded, note: gone ? " · Refunded" : net.note };
    });
}

/** The bumps, raises, delivery tips and job boosts beside the orders: the rows Receipts lists for them. */
const extraRows = (extras: CardExtras): PurchaseRow[] =>
  extraPurchases(extras.rows).map((x) => ({ id: x.key, to: x.to, title: x.title, ms: x.ms, cents: x.cents, refunded: x.cents === 0, note: x.note, ...(x.kind === "job_boost" ? { boost: true } : {}) }));

/** The item names of each of these orders, in the order they were bought. Receipts reads the same (DBU-08). */
export async function fetchPurchaseTitles(userId: string, ids: readonly string[]): Promise<Map<string, string[]>> {
  if (ids.length === 0) return new Map();
  const lines = (unwrap(
    await supabase.from("declutter_cart_items").select("order_id, item_title, created_at")
      .eq("buyer_id", userId).in("order_id", [...ids]).order("created_at", { ascending: true }),
  ) ?? []) as { order_id: string | null; item_title: string | null }[];
  const titles = new Map<string, string[]>();
  for (const l of lines) {
    if (!l.order_id) continue;
    titles.set(l.order_id, [...(titles.get(l.order_id) ?? []), (l.item_title ?? "").trim() || "Declutter item"]);
  }
  return titles;
}

export async function fetchMyPurchases(userId: string): Promise<PurchaseRow[]> {
  const extras = await fetchCardExtras();
  const orders = (unwrap(
    await supabase.from("declutter_orders").select("id, status, total_cents, paid_at").eq("buyer_id", userId).not("paid_at", "is", null),
  ) ?? []) as PurchaseOrder[];
  const ids = orders.filter((o) => o.paid_at && COUNTED.includes(o.status)).map((o) => o.id);
  if (ids.length === 0) return extraRows(extras);
  const titles = await fetchPurchaseTitles(userId, ids);
  // A failed charge read throws (a failed load), never a row $2 under what Stripe charged; null = not deployed.
  const [paid, back] = await Promise.all([fetchMyPaidCents([...ids].sort()), fetchMyRefundedCents([...ids].sort())]);
  return [...purchaseRows(orders, titles, paid, back, extras.gifts), ...extraRows(extras)];
}

export const purchasesKey = (userId: string) => ["declutter", "my-purchases", userId] as const;
