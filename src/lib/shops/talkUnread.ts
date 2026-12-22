/**
 * S2-016 (Shops audit 2, 11-12): how many shop chats have an unread message for the member, for the Messages badge
 * (useShopTalksInBadge) and Messages' chips. Kept apart from talk.ts so the badge, which every signed-in page mounts, does not carry the
 * Shops error words table. SHO-400: counted by the server
 * over every chat (shops_my_talks_summary), not over the newest 50 the list shows.
 * Its query key sits UNDER MY_SHOP_TALKS_KEY, so every place that refreshes the shop chat list (sending, opening and
 * reading a chat) refreshes the badge too.
 */
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";

/** Messages' query (its chips and "Unread · n"); under MY_SHOP_TALKS_KEY, so reading or sending a chat refreshes it. */
export const SHOP_TALKS_SUMMARY_KEY = ["shops", "my-talks", "summary"] as const;

/** Messages tells the badge (useShopTalksInBadge) each fresh unread count, as a window event with detail { unread }. */
export const SHOP_TALKS_UNREAD_EVENT = "lh-shop-talks-unread";

export interface ShopTalkSummary {
  /** The member's shop chats, both sides. */
  total: number;
  /** Those whose last message from the other side is unread. */
  unread: number;
  /** The chats of the member's own shop, and how many of those are unread (the dashboard's Messages row). */
  shop_total: number;
  shop_unread: number;
}

/** Throws on a failed read (the badge then keeps what it had). */
export async function fetchShopTalkSummary(): Promise<ShopTalkSummary> {
  const res = await supabase.rpc("shops_my_talks_summary");
  if (res.error) {
    // The Shops words load only on a failed read, so the badge every signed-in page mounts carries no error table;
    // unwrap() then throws with those words, the code and the HTTP status kept.
    const { rpcErrorMessage } = await import("./rpcErrorCopy");
    const words = rpcErrorMessage("shops_my_talks_summary", res.error);
    return shopTalkSummary(unwrap({ ...res, error: words ? { ...res.error, message: words } : res.error }) as unknown);
  }
  return shopTalkSummary(unwrap(res) as unknown);
}

/**
 * SHO-405: only the unread count, for the badge on every page: one number from the badge RPC, never the chat list.
 * The per-chat count is read only while the badge section is not deployed yet.
 */
export async function fetchShopTalksUnread(): Promise<number> {
  const res = await supabase.rpc("my_badge_reads", { p_keys: ["shop_talks_unread"] });
  if (res.error && !isMissingRpcNamed(res.error, "my_badge_reads")) throw res.error;
  const rows = res.error ? null : (res.data as { shop_talks_unread?: { unread?: unknown }[] | null } | null)?.shop_talks_unread;
  const n = Array.isArray(rows) ? rows[0]?.unread : undefined;
  return typeof n === "number" ? n : (await fetchShopTalkSummary()).unread;
}

export function shopTalkSummary(row: unknown): ShopTalkSummary {
  const r = (row ?? {}) as Record<string, unknown>;
  const n = (k: string) => (typeof r[k] === "number" ? (r[k] as number) : 0);
  return { total: n("total"), unread: n("unread"), shop_total: n("shop_total"), shop_unread: n("shop_unread") };
}

/**
 * SHO-388: tell the Messages badge a fresh unread count after a shop chat is read anywhere (the shop page, the
 * dashboard, My orders), not only inside Messages. Skipped while Messages' own summary query is mounted (it already
 * re-reads on the same invalidation and tells the badge), so a read on /messages costs no extra request.
 */
export async function refreshShopTalksBadge(messagesSummaryMounted: boolean): Promise<void> {
  if (messagesSummaryMounted) return;
  const unread = await fetchShopTalksUnread();
  window.dispatchEvent(new CustomEvent(SHOP_TALKS_UNREAD_EVENT, { detail: { unread } }));
}
