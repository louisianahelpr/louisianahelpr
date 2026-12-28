/**
 * SSH-07 (audit 2026-12-27): what this member's card paid shops, for Money > Receipts and Money > Spent. Neither knew
 * Shops, while Help sends people to Receipts for every charge and refund. All the buyer's own rows (RLS on shop_orders):
 *   charged  = the order's total and the one-time setup fee it carried; with half paid now, that half until the rest is.
 *   refunded = the order's one refund (shop_refunds), any part given back later (shops_my_order_refund_parts), and the
 *              delivery money given back on its own: no Helpr took it, no trip was made, or it was cancelled late
 *              (shops_my_card_extras, 20261228155928).
 *   gift     = what a gift card paid of it. It never left the member's card, so it comes off both, as in Declutter
 *              (cardPartOf).
 * An order the card was only held for (captured_at is null) was never paid, so it is not here. No writes.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { cardPartOf, type OrderGift } from "@/lib/declutter/cardExtras";

export interface PaidShopOrder {
  id: string;
  status: string;
  captured_at: string | null;
  items_cents: number;
  premium_cents: number;
  delivery_cents: number | null;
  tax_cents: number;
  total_cents: number;
  payment_plan?: string | null;
  deposit_cents?: number | null;
  balance_captured_at?: string | null;
  setup_fee_cents?: number | null;
  setup_fee_state?: string | null;
  fulfillment?: string | null;
  helpr_unfilled_at?: string | null;
  handed_over_at?: string | null;
  shop_order_lines: { title: string }[] | null;
  shop_refunds?: { refund_cents: number } | { refund_cents: number }[] | null;
}

export interface ShopPurchase {
  id: string;
  titles: string[];
  ms: number;
  /** What the order cost in all, the sum of its lines. A gift card's part of it (`gift`) never left the member's card. */
  chargedCents: number;
  /** What came back to the card, or is on its way back; never more than the card was charged. */
  refundedCents: number;
  /** What the card paid less what came back to it: the figure both screens show and Spent adds up. */
  cents: number;
  /** Everything came back, to the card and any gift card. */
  refunded: boolean;
  gift?: OrderGift;
  /** The receipt's lines; they add up to chargedCents. Empty while only half of a custom order is paid. */
  lines: { label: string; cents: number }[];
}

const COLUMNS =
  "id, status, captured_at, items_cents, premium_cents, delivery_cents, tax_cents, total_cents, payment_plan, deposit_cents, balance_captured_at, " +
  "setup_fee_cents, setup_fee_state, fulfillment, helpr_unfilled_at, handed_over_at, shop_order_lines (title), shop_refunds (refund_cents)";

export interface ShopCardExtra extends OrderGift { deliveryBackCents: number }

export function shopPurchases(
  orders: readonly PaidShopOrder[],
  parts: ReadonlyMap<string, number> = new Map(),
  /** The gift part and the delivery money given back, per order that has either. Null: not on the server yet. */
  extras: ReadonlyMap<string, ShopCardExtra> | null = null,
): ShopPurchase[] {
  return orders.filter((o) => o.captured_at).map((o) => {
    const setup = o.setup_fee_state === "claimed" ? Math.max(0, o.setup_fee_cents ?? 0) : 0;
    const halfOnly = o.payment_plan === "deposit_50" && !o.balance_captured_at;
    const chargedCents = (halfOnly ? o.deposit_cents ?? 0 : o.total_cents) + setup;
    const refund = Array.isArray(o.shop_refunds) ? o.shop_refunds[0] : o.shop_refunds;
    const extra = extras?.get(o.id);
    // Before that read is on the server, only an untaken Helpr delivery is known to have come back.
    const deliveryBack = extras ? extra?.deliveryBackCents ?? 0 : o.fulfillment === "helpr_delivers" && o.helpr_unfilled_at ? o.delivery_cents ?? 0 : 0;
    const backCents = Math.min(chargedCents, Math.max(0, refund?.refund_cents ?? 0) + (parts.get(o.id) ?? 0) + deliveryBack);
    const gift = extra && extra.giftCents > 0 ? { giftCents: extra.giftCents, giftBackCents: extra.giftBackCents } : undefined;
    const card = cardPartOf(chargedCents, backCents, gift);
    const refundedCents = Math.min(card.charged, card.refunded ?? 0);
    const lines = [
      // Shops never shows its fee as a number (S010, the order card's own words); the line says it is in there.
      { label: "Items, with a small service fee", cents: o.items_cents + o.premium_cents },
      { label: "Delivery", cents: o.delivery_cents ?? 0 },
      { label: "Tax", cents: o.tax_cents },
      { label: "One-time account setup fee", cents: setup },
    ].filter((l) => l.cents > 0);
    const adds = lines.reduce((s, l) => s + l.cents, 0) === chargedCents;
    return {
      id: o.id,
      titles: (o.shop_order_lines ?? []).map((l) => l.title),
      ms: Date.parse(o.captured_at!),
      chargedCents,
      refundedCents,
      cents: card.charged - refundedCents,
      refunded: backCents >= chargedCents,
      gift,
      lines: !halfOnly && adds ? lines : [],
    };
  });
}

export const shopPurchasesKey = (userId: string | undefined) => ["shops", "my-purchases", userId ?? null] as const;

export async function fetchMyShopPurchases(userId: string): Promise<ShopPurchase[]> {
  const orders = (unwrap(
    await supabase.from("shop_orders").select(COLUMNS).eq("buyer_id", userId).not("captured_at", "is", null)
      .order("captured_at", { ascending: false }).limit(1000),
  ) ?? []) as unknown as PaidShopOrder[];
  if (orders.length === 0) return [];
  // A part goes back only on a finished order, so only those are asked about. A failed read is a failed load, never a
  // receipt that forgets a refund.
  const done = orders.filter((o) => o.handed_over_at).map((o) => o.id);
  const parts = new Map<string, number>();
  await Promise.all(done.map(async (id) => {
    const res = await supabase.rpc("shops_my_order_refund_parts", { p_order_id: id });
    if (res.error && isMissingRpcNamed(res.error, "shops_my_order_refund_parts")) return;
    const rows = (unwrap(res) ?? []) as { refund_cents: number | null }[];
    parts.set(id, rows.reduce((s, r) => s + (r.refund_cents ?? 0), 0));
  }));
  return shopPurchases(orders, parts, await fetchShopCardExtras());
}

/** Null before the function is on the server; any other failure throws (a failed load, never a wrong figure). */
async function fetchShopCardExtras(): Promise<Map<string, ShopCardExtra> | null> {
  const res = await supabase.rpc("shops_my_card_extras");
  if (res.error && isMissingRpcNamed(res.error, "shops_my_card_extras")) return null;
  const rows = (unwrap(res) ?? []) as { order_id: string; gift_cents: number; gift_back_cents: number; delivery_back_cents: number }[];
  return new Map(rows.map((r) => [r.order_id, { giftCents: r.gift_cents, giftBackCents: r.gift_back_cents, deliveryBackCents: r.delivery_back_cents }]));
}
