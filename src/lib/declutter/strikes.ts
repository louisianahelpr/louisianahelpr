import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";

/**
 * When each active Declutter strike goes away (rows 7, 16, 17: not removed, not expired), soonest first. THE one
 * strikes read: Declutter's "You have N of 3 strikes" (fetchMyActiveStrikes, below) and the account's Warnings and
 * strikes tab (deep audit 1122 #136: it said "Good standing, no warnings or violations on record" to a member
 * Declutter counted at 1 of 3) both count these rows.
 */
export async function fetchMyActiveStrikeEnds(userId: string): Promise<string[]> {
  const rows = unwrap(
    await supabase
      .from("declutter_strikes")
      .select("id, expires_at")
      .eq("user_id", userId)
      .is("removed_at", null)
      .gt("expires_at", new Date().toISOString()),
  ) as { expires_at: string | null }[] | null;
  return (rows ?? []).map((r) => r.expires_at ?? "").sort();
}

/**
 * DEC-506 (Q4-34): the day Declutter opens again for a member at 3 or more strikes: when they are back under 3, the
 * end date at index n-3 of the end dates sorted soonest first (fetchMyActiveStrikeEnds' order). Null under 3.
 */
export function declutterReopensOn(endsSoonestFirst: readonly string[]): string | null {
  const n = endsSoonestFirst.length;
  return n >= 3 ? endsSoonestFirst[n - 3] || null : null;
}

/** Active Declutter strikes (rows 7, 16, 17): not removed, not expired. The count of fetchMyActiveStrikeEnds. */
export async function fetchMyActiveStrikes(userId: string): Promise<number> {
  return (await fetchMyActiveStrikeEnds(userId)).length;
}

/** Deep audit 11-22 #40: why each active strike was given and when it goes away (read only when "Why?" is tapped). */
export type StrikeReasonRow = {
  reason: string; expires_at: string; item_title: string | null;
  /** DEC-492: the strike's id (for its one appeal), when it was appealed, and what an admin decided ('kept' here). */
  id?: string; appealed_at?: string | null; appeal_decision?: "kept" | "removed" | null;
};
/** FTUD-168: each reason also names its item (declutter_strikes.item_id -> declutter_items.title); null when unreadable. */
export async function fetchMyActiveStrikeReasons(userId: string): Promise<StrikeReasonRow[]> {
  const rows = unwrap(
    await supabase
      .from("declutter_strikes")
      .select("id, reason, expires_at, appealed_at, appeal_decision, item:declutter_items(title)")
      .eq("user_id", userId)
      .is("removed_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("given_at", { ascending: true }),
  );
  type Row = { id: string; reason: string; expires_at: string; appealed_at: string | null; appeal_decision: "kept" | "removed" | null;
    item?: { title: string | null } | { title: string | null }[] | null };
  return ((rows ?? []) as Row[]).map((r) => {
    const item = Array.isArray(r.item) ? r.item[0] : r.item;
    return { id: r.id, reason: r.reason, expires_at: r.expires_at, item_title: item?.title?.trim() || null,
      appealed_at: r.appealed_at ?? null, appeal_decision: r.appeal_decision ?? null };
  });
}

/**
 * FTU-1175: which of these cart lines gave this member a missed-checkout strike (not removed), so an ended line can
 * say the miss counted. Keyed by cart line, not item: the sweep strikes only an accepted-offer line, and a Buy now or
 * free line on the same item also ends as 'missed' with no strike. declutter_give_strike saves the line in
 * cart_line_id. Read only while an ended line ran out.
 */
export async function fetchMyMissedCheckoutStrikeItems(userId: string, lineIds: string[]): Promise<Set<string>> {
  if (lineIds.length === 0) return new Set();
  const rows = unwrap(
    await supabase
      .from("declutter_strikes")
      .select("cart_line_id")
      .eq("user_id", userId)
      .eq("reason", "missed_checkout")
      .is("removed_at", null)
      .in("cart_line_id", lineIds),
  ) as { cart_line_id: string | null }[] | null;
  return new Set((rows ?? []).map((r) => r.cart_line_id).filter((id): id is string => !!id));
}

/**
 * DEC-174 (fix queue Q4-18): which ended lines counted as a strike for this member. FTU-1175's missed checkout (above,
 * keyed by its own line) and a paid order that declutter_close_paid_order closed as the buyer's no-show: that close
 * moves every paid line of the order to 'missed', refunds the order ('refunded') and gives ONE 'not_picked_up' strike,
 * saved against the order's first line, so every line of that order is struck when any of them carries it. Other
 * closes that also leave 'missed' lines (admin_no_fault, buyer_cancelled, helpr_fault, delivery_never_booked,
 * trade_lapsed, ship_lost) give no strike, so the line's status alone never says so. Read only while an ended line
 * was missed.
 */
type EndedStrikeLine = { line_id: string; status: string; order_id: string | null; order_status: string | null };
export async function fetchMyEndedLineStrikes(userId: string, lines: readonly EndedStrikeLine[]): Promise<Set<string>> {
  const missed = lines.filter((l) => l.status === "missed");
  if (missed.length === 0) return new Set();
  const paidClosed = (l: EndedStrikeLine) => !!l.order_id && l.order_status === "refunded";
  const rows = unwrap(
    await supabase
      .from("declutter_strikes")
      .select("cart_line_id, reason")
      .eq("user_id", userId)
      .in("reason", ["missed_checkout", "not_picked_up"])
      .is("removed_at", null)
      .in("cart_line_id", missed.map((l) => l.line_id).sort()),
  ) as { cart_line_id: string | null; reason: string }[] | null;
  const byLine = new Map(missed.map((l) => [l.line_id, l]));
  const struck = new Set<string>();
  const noShowOrders = new Set<string>();
  for (const r of rows ?? []) {
    const line = r.cart_line_id ? byLine.get(r.cart_line_id) : undefined;
    if (!line) continue;
    if (r.reason === "missed_checkout" && !paidClosed(line)) struck.add(line.line_id);
    if (r.reason === "not_picked_up" && paidClosed(line)) noShowOrders.add(line.order_id as string);
  }
  for (const l of missed) if (paidClosed(l) && noShowOrders.has(l.order_id as string)) struck.add(l.line_id);
  return struck;
}

/**
 * FTUD-326: the Help answer on Declutter strikes and "Not approved", by the question's own name (helpCenterContent's
 * `anchor`), never its place: at q10 it opened "Do I need an ID?" for everyone who sees the shipping questions (SELL-10).
 * src/test/ftudFreeModerationCopy.test.tsx checks it still points there.
 */
export const DECLUTTER_STRIKES_HELP_HREF = "/help#faq-declutter-strikes";

/**
 * FTUD-172: whether any of this seller's live or reserved listings is hidden from buyers by the server
 * (declutter_items.seller_hidden, which the seller can read on their own rows; 20261021142959).
 */
export async function fetchMyListingsHidden(userId: string): Promise<boolean> {
  const rows = unwrap(
    await supabase
      .from("declutter_items")
      .select("id")
      .eq("seller_id", userId)
      .eq("seller_hidden", true)
      .in("status", ["live", "reserved"])
      .limit(1),
  ) as { id: string }[] | null;
  return (rows ?? []).length > 0;
}
