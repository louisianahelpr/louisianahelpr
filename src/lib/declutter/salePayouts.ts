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
export type SalePayout = MyPayout & { title: string; line_at?: string | null; items?: string[] };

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
      ? tr("mny.salePaidOn", { date: new Date(r.executed_at).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "short", day: "numeric" }) })
      : tr("mny.salePaid");
  }
  if (r.status === "failed") return tr("mny.saleFailed");
  if (r.status === "held_for_review") return tr("mny.saleOnHold");
  return tr("mny.saleNotSent");
}
