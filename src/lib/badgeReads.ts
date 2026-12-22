/**
 * THE NAV BADGE'S ONE READ (Blockers 7, 2026-11-03, lead PASS; "Nothing slow for users"). The To-do badge
 * (NeedsYouBridge, on every signed-in page after the page's own reads) used to make six reads on every page load:
 * declutter_my_cart, declutter_my_offers, declutter_my_refund_todos, declutter_free_requests, backout_notices and
 * shop_orders. public.my_badge_reads(p_keys) (migration 20261103111254) returns all six in one request, and this
 * seeds each section into the SAME React Query key its screens already read, so every screen and badge stays as it was.
 *
 * - p_keys: the sections whose feature switch is on for the member, plus shop_orders always (never an id). SHO-004
 *   review 2 (useNeedsYouTodos): a shop's own held or accepted orders still need it while Shops is paused.
 * - A section the server could not read comes back null: it is NOT seeded, and the caller makes that section's old
 *   single call (the badge never goes blank because one section broke).
 * - The RPC not deployed yet (PGRST202): returns null, and the caller makes all six old calls.
 * - The same read carries the "Online for deliveries" pill's row ('delivery_online', migration 20261106053703),
 *   handed to the pill through src/lib/helprTasks/onlineHandoff.ts; anything but an array hands over "could not read",
 *   and the pill makes its own old read.
 * - SHO-405: 'shop_talks_unread' (20261221210906) is the Messages badge's count of unread shop chats, handed over
 *   through src/lib/shops/unreadHandoff.ts, never seeded into a query.
 * Proof: src/test/pglite/myBadgeReads.pglite.mjs. Guards: src/test/badgeReadsOneRequest.test.ts,
 * src/test/onlinePillTakesBadgeRow.test.tsx.
 */
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { backoutNoticesKey } from "@/lib/backoutNotices";
import { groupFreeAsks } from "@/lib/declutter/freeAsks";
import { handOnlineFromBadge } from "@/lib/helprTasks/onlineHandoff";
import type { OnlineStatus } from "@/lib/helprTasks/online";
import { handShopUnreadFromBadge } from "@/lib/shops/unreadHandoff";

/** DEC-465: the key the badge read seeds the seller's asks into (useNeedsYouTodos reads it). */
export const sellerAsksKey = (uid: string): readonly unknown[] => ["declutter", "seller-asks", uid];

/** SHO-241: the key the badge read seeds a shop's waiting custom requests into (useNeedsYouTodos reads it). */
export const shopRequestsKey = (uid: string): readonly unknown[] => ["shops", "requests-awaiting", uid];

/** SHO-482: the key the badge read seeds the member's other Shops steps into (useNeedsYouTodos reads it). */
export const shopStepsKey = (uid: string): readonly unknown[] => ["shops", "steps-awaiting", uid];

/**
 * DEC-465: "seller_asks" is a seller's questions, trade offers, bundle asks and buyer reports waiting (no old single
 * call). SHO-241: "shop_requests" is a shop's custom requests waiting for its answer (no old single call either).
 * SHO-482: "shop_steps" is a price to order, the rest of a deposit order to pay, and a ready photo to post.
 */
export type BadgeSection = "cart" | "offers" | "refund_todos" | "free_asks" | "backout" | "shop_orders" | "seller_asks" | "shop_requests" | "shop_steps" | "schedule_asks";

/** What one badge read can be asked for: the to-do sections, and the count handed to the Messages badge (SHO-405). */
export type BadgeAsk = BadgeSection | "shop_talks_unread";

/** The React Query key each section is seeded into: the key its screens and the old single call use. */
export function badgeSectionKey(section: BadgeSection, uid: string): readonly unknown[] {
  switch (section) {
    case "cart":
      return ["declutter", "my-cart"];
    case "offers":
      return ["declutter", "my-offers"];
    case "refund_todos":
      return ["declutter", "my-refund-todos"];
    case "free_asks":
      return ["declutter", "free-asks-to-pick", uid];
    case "backout":
      return backoutNoticesKey(uid);
    case "shop_orders":
      return ["shops", "shop-orders", uid];
    case "seller_asks":
      return sellerAsksKey(uid);
    case "schedule_asks":
      // JOB-206: the job ids the Posted / Working lists read (useActivityData).
      return ["activity", "scheduleAsks", uid];
    case "shop_requests":
      return shopRequestsKey(uid);
    case "shop_steps":
      return shopStepsKey(uid);
  }
}

/** SHO-405: the count in a badge answer, or null when the server did not send it (an older function, or a failed part). */
function shopUnreadOf(data: unknown): number | null {
  const rows = (data as { shop_talks_unread?: unknown } | null)?.shop_talks_unread;
  const n = Array.isArray(rows) ? (rows[0] as { unread?: unknown } | undefined)?.unread : undefined;
  return typeof n === "number" ? n : null;
}

/** Which sections the server answered (true) or could not read (false). null = the RPC is not deployed yet. */
export type BadgeAnswered = Partial<Record<BadgeSection, boolean>>;

/**
 * One request for the asked sections; seeds every answered one into its key. Returns which sections answered, or
 * null when the RPC is not deployed (the caller then falls back to every old call). Any other error throws, so
 * React Query retries it like the old reads, and the sections fall back meanwhile.
 */
export async function fetchBadgeReads(qc: QueryClient, uid: string, asks: BadgeAsk[]): Promise<BadgeAnswered | null> {
  if (asks.length === 0) return {};
  const sections = asks.filter((s): s is BadgeSection => s !== "shop_talks_unread");
  const res = await supabase.rpc("my_badge_reads", { p_keys: [...asks, "delivery_online"] });
  if (res.error) {
    handOnlineFromBadge(uid, false);
    handShopUnreadFromBadge(uid, null);
    if (isMissingRpcNamed(res.error, "my_badge_reads")) return null;
    throw res.error;
  }
  const data = (res.data ?? {}) as Partial<Record<BadgeAsk | "delivery_online", unknown[] | null>>;
  // The pill's own row: [row] or [] (never went online). Not an array = the server could not read it.
  const online = data.delivery_online;
  handOnlineFromBadge(uid, Array.isArray(online) ? ((online[0] ?? null) as OnlineStatus | null) : false);
  handShopUnreadFromBadge(uid, shopUnreadOf(data));
  const answered: BadgeAnswered = {};
  for (const s of sections) {
    const rows = data[s];
    if (!Array.isArray(rows)) {
      answered[s] = false;
      continue;
    }
    const value = s === "free_asks" ? groupFreeAsks(rows as Parameters<typeof groupFreeAsks>[0]) : rows;
    qc.setQueryData(badgeSectionKey(s, uid), value);
    answered[s] = true;
  }
  return answered;
}
