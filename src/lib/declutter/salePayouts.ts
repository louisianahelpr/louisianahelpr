/**
 * A3-56 (audit 11-01): Money > Earned left out Declutter sales entirely (it read only payout_transfers, the job
 * payouts). A seller's sale payouts are declutter_payouts rows (fetchMyPayouts, the sold card's read; RLS: the
 * seller's own), named by the paid cart line's item_title (the seller reads their own lines). Not declutter_my_cart:
 * it stops at 30 days.
 *   - Earned counts a sale once its payout SUCCEEDED, on the day it was sent (executed_at), like a job payout, and a
 *     payout Louisiana Helpr SETTLED BY HAND at the amount actually paid (settled_by_hand_cents, Q2837; a row whose
 *     amount is not readable, or 0, is left out rather than guessed from amount_cents).
 *   - The rows say each payout's state in plain words.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { fetchMyPayouts, type MyPayout } from "@/lib/declutter/payoutReads";
import { payoutWentOut } from "@/lib/declutter/payoutWords";
import { t as tr } from "@/lib/i18n/language";
import { getLang } from "@/lib/i18n/currentLang";
import "@/lib/i18n/enMoneyPages";

/**
 * `line_at`: the newest cart line's created_at for the sale (DEC-276). Selling reads declutter_my_cart, which keeps a
 * paid line 30 days, so a row older than that cannot open its sale there (the link would say "We couldn't find that
 * order"). Optional so callers that build rows by hand need not pass it.
 *
 * `title` is the row's short English label ("Desk and 2 more", "Declutter sale"); `items` (Q4-31 review, DEC-293) is
 * every item title of the sale as the seller wrote it, blanks left out, for words that count or name items themselves.
 */
export type SalePayout = MyPayout & {
  title: string; line_at?: string | null; items?: string[];
  /**
   * DEC-279: set only on a manager's share of a sale they managed (declutter_manager_payouts): the seller's first name,
   * "" when it is not readable. Absent on the member's own sale payouts.
   */
  share_of?: string;
  /** SHO-262: a payout for an order to the member's shop (shop_payouts), not a Declutter sale. Never a link to Selling. */
  shop?: true;
};

/** The days declutter_my_cart keeps a closed line (c.created_at > now() - interval '30 days', 20261112054500). */
export const SELLING_CART_DAYS = 30;

/** DEC-276: the sale still shows on Selling (its newest cart line is inside the cart's 30 days), so its row can open it. */
export function saleOpensOnSelling(r: SalePayout, nowMs: number = Date.now()): boolean {
  if (!r.line_at) return false;
  const at = Date.parse(r.line_at);
  return Number.isFinite(at) && at > nowMs - SELLING_CART_DAYS * 86_400_000;
}

export async function fetchMySalePayouts(userId: string): Promise<SalePayout[]> {
  const payouts = await fetchMyPayouts(userId);
  if (payouts.length === 0) return [];
  const lines = unwrap(
    await supabase.from("declutter_cart_items").select("order_id, item_title, created_at")
      .eq("seller_id", userId).in("order_id", payouts.map((p) => p.order_id)).order("created_at", { ascending: true }),
  ) as { order_id: string | null; item_title: string | null; created_at?: string | null }[] | null;
  const titles = new Map<string, string[]>();
  const newest = new Map<string, string>();
  const named = new Map<string, string[]>();
  for (const l of lines ?? []) {
    if (!l.order_id) continue;
    // Ordered oldest first, so the last line seen is the newest (DEC-276).
    if (l.created_at) newest.set(l.order_id, l.created_at);
    const t = (l.item_title ?? "").trim();
    titles.set(l.order_id, [...(titles.get(l.order_id) ?? []), t || "Declutter item"]);
    if (t) named.set(l.order_id, [...(named.get(l.order_id) ?? []), t]);
  }
  return payouts
    .filter((p) => p.status !== "nothing_due")
    .map((p) => {
      const t = titles.get(p.order_id) ?? [];
      const title = t.length === 0 ? "Declutter sale" : t.length === 1 ? t[0] : `${t[0]} and ${t.length - 1} more`;
      return { ...p, title, line_at: newest.get(p.order_id) ?? null, items: named.get(p.order_id) ?? [] };
    })
    .sort((a, b) => Date.parse(b.executed_at ?? "9999") - Date.parse(a.executed_at ?? "9999"));
}

export const salePayoutsKey = (userId: string) => ["declutter", "sale-payouts", userId] as const;

/** DEC-279: Money > Earned's rows. Under salePayoutsKey, so whatever refreshes the sale payouts refreshes these too. */
export const earnedSalePayoutsKey = (userId: string) => [...salePayoutsKey(userId), "with-shares"] as const;

type ManagerPayoutRow = { order_id: string; seller_id: string | null; amount_cents: number; status: MyPayout["status"]; executed_at: string | null };

/**
 * DEC-279: a manager's paid shares (declutter_manager_payouts, RLS: the manager reads their own rows) were never in
 * Money > Earned, so the list and its total left out money the manager was sent. Each share is a row "Share of Dana's
 * sale", counted by salesEarnedIn like a sale payout. The manager cannot read the seller's cart lines, so the row names
 * the seller (declutter_my_manager_grants), not the items. Only Money > Earned reads these: the sold card and the payout
 * prompt stay about the member's own sales.
 */
async function fetchMyManagerSharePayouts(userId: string): Promise<SalePayout[]> {
  const rows = (unwrap(
    await supabase.from("declutter_manager_payouts").select("order_id, seller_id, amount_cents, status, executed_at").eq("manager_id", userId),
  ) ?? []) as ManagerPayoutRow[];
  const shares = rows.filter((r) => r.status !== "nothing_due");
  if (shares.length === 0) return [];
  const names = new Map<string, string>();
  const grants = await supabase.rpc("declutter_my_manager_grants");
  if (grants.error) {
    // Not silent: the rows still show and count, only the seller's name is left out.
    console.warn("[declutter] manager grants unreadable; share rows without the seller's name", rpcErrorMessage("declutter_my_manager_grants", grants.error) ?? grants.error);
  } else {
    for (const g of (grants.data ?? []) as { role?: string; seller_id?: string; seller_first_name?: string | null }[]) {
      if (g.role === "manager" && g.seller_id && (g.seller_first_name ?? "").trim()) names.set(g.seller_id, (g.seller_first_name ?? "").trim());
    }
  }
  return shares.map((r) => ({
    order_id: r.order_id, items_cents: 0, delivery_cents: 0, refunded_cents: 0, debt_cents: 0,
    amount_cents: r.amount_cents, status: r.status, executed_at: r.executed_at,
    title: "Share of a sale", line_at: null, items: [], share_of: (r.seller_id && names.get(r.seller_id)) || "",
  }));
}

type ShopPayoutRow = { order_id: string; items_cents: number; debt_cents: number; amount_cents: number; status: MyPayout["status"]; executed_at: string | null; setup_fee_cents?: number | null; attempts?: number };
type ShopPayoutLine = { order_id: string; title: string | null; quantity: number | null };

/**
 * SHO-262 (Shops deep audit 12-03): a shop owner's sent payouts (shop_payouts, RLS: the shop reads its own) never
 * showed in Money > Earned. Each is a row named by its order's lines ("2 × Pecan pralines", "Candle and 1 more"),
 * counted by salesEarnedIn like a sale payout. settled_by_hand_cents is not granted on shop_payouts, so a payout
 * settled by hand is left out of the total rather than guessed from amount_cents (the A3-56 / Q2837 rule).
 */
async function fetchMyShopPayouts(): Promise<SalePayout[]> {
  const rows = ((unwrap(
    // RLS: only the payouts of orders to the caller's own shop (its one policy, 20261018211820); no admin policy.
    await supabase.from("shop_payouts").select("order_id, items_cents, debt_cents, amount_cents, status, executed_at, setup_fee_cents, attempts"),
  ) ?? []) as unknown as ShopPayoutRow[]).filter((r) => r.status !== "nothing_due");
  if (rows.length === 0) return [];
  const lines = (unwrap(
    await supabase.from("shop_order_lines").select("order_id, title, quantity").in("order_id", rows.map((r) => r.order_id)),
  ) ?? []) as ShopPayoutLine[];
  const byOrder = new Map<string, ShopPayoutLine[]>();
  for (const l of lines) byOrder.set(l.order_id, [...(byOrder.get(l.order_id) ?? []), l]);
  return rows.map((r) => {
    const ls = byOrder.get(r.order_id) ?? [];
    const first = ls[0];
    const name = (first?.title ?? "").trim() || "Shop order";
    const title = ls.length === 0 ? "Shop order" : ls.length > 1 ? `${name} and ${ls.length - 1} more` : (first?.quantity ?? 1) > 1 ? `${first?.quantity} × ${name}` : name;
    return {
      order_id: r.order_id, items_cents: r.items_cents, delivery_cents: 0, refunded_cents: 0, debt_cents: r.debt_cents,
      amount_cents: r.amount_cents, status: r.status, executed_at: r.executed_at, setup_fee_cents: r.setup_fee_cents ?? undefined, attempts: r.attempts,
      title, line_at: null, items: ls.map((l) => (l.title ?? "").trim()).filter(Boolean), shop: true as const,
    };
  });
}

/** DEC-279: the member's own sale payouts and their manager shares, newest sent first (Money > Earned). SHO-262: and their shop's payouts. */
export async function fetchMyEarnedSalePayouts(userId: string): Promise<SalePayout[]> {
  const [own, shares, shop] = await Promise.all([fetchMySalePayouts(userId), fetchMyManagerSharePayouts(userId), fetchMyShopPayouts()]);
  if (shares.length === 0 && shop.length === 0) return own;
  return [...own, ...shares, ...shop].sort((a, b) => Date.parse(b.executed_at ?? "9999") - Date.parse(a.executed_at ?? "9999"));
}

/**
 * DEC-297: the figure a payout row prints, the same one salesEarnedIn adds: what staff paid by hand when the row was
 * settled that way (it can differ from amount_cents, Q2837), else the payout's own amount.
 */
export function salePayoutCents(r: SalePayout): number {
  const byHand = (r.status === "succeeded" || r.status === "settled_by_hand") && typeof r.settled_by_hand_cents === "number";
  return byHand ? (r.settled_by_hand_cents as number) : r.amount_cents;
}

/** The sales Earned counts for a range: payouts sent on or after `sinceMs` (null = all time). */
export function salesEarnedIn(rows: SalePayout[], sinceMs: number | null): { cents: number; count: number } {
  const inRange = (r: SalePayout) => Boolean(r.executed_at) && (sinceMs === null || Date.parse(r.executed_at as string) >= sinceMs);
  let cents = 0;
  let count = 0;
  for (const r of rows) {
    if (!inRange(r)) continue;
    if (r.status === "succeeded") {
      // A hand-settle that named a Stripe transfer is 'succeeded' with the amount staff paid stored too (review note 4).
      cents += typeof r.settled_by_hand_cents === "number" ? r.settled_by_hand_cents : r.amount_cents;
      count += 1;
    } else if (r.status === "settled_by_hand" && typeof r.settled_by_hand_cents === "number" && r.settled_by_hand_cents > 0) {
      // Q2837: the exact amount paid by hand, never amount_cents (the two can differ).
      cents += r.settled_by_hand_cents;
      count += 1;
    }
  }
  return { cents, count };
}

/**
 * "Paid Oct 29" / "Not sent yet" / "On hold" / "Didn't go through".
 * Deep audit 11-22 #51: a payout Louisiana Helpr settled by hand said "Not sent yet" here while the sale card said
 * "paid on Nov 7". Both read payoutWentOut now.
 * Audit 11-30 High #8: in the member's language (enMoneyPages / esMoneyPages), the date in their locale.
 */
export function salePayoutWords(r: SalePayout): string {
  if (payoutWentOut(r.status)) {
    return r.executed_at
      ? tr("mny.salePaidOn", { date: new Date(r.executed_at).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" }) })
      : tr("mny.salePaid");
  }
  if (r.status === "failed") return tr("mny.saleFailed");
  if (r.status === "held_for_review") return tr("mny.saleOnHold");
  return tr("mny.saleNotSent");
}
