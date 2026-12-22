/**
 * S2-016 (Shops audit 2, 11-12): how many shop chats have an unread message for the member, for the Messages badge
 * (useShopTalksInBadge) and Messages' chips. Kept apart from talk.ts so the badge, which every signed-in page mounts, does not carry the
 * Shops error words table. Read only while the member has the shops switch (shops_my_talks refuses without it).
 * Its query key sits UNDER MY_SHOP_TALKS_KEY, so every place that refreshes the shop chat list (sending, opening and
 * reading a chat) refreshes the badge too.
 */
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { loadModule } from "@/lib/loadModule";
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
}

/**
 * Throws on a failed read (the badge then keeps what it had). SHO-405: Messages passes its query client, so its count
 * comes from the chat list's own cached read (MY_SHOP_TALKS_KEY) and the page makes ONE shops_my_talks call, not two.
 */
export async function fetchShopTalkSummary(qc?: QueryClient): Promise<ShopTalkSummary> {
  const talk = qc ? await loadModule(() => import("./talk")) : null;
  if (qc && talk) {
    return summarizeShopTalks(await qc.fetchQuery({ queryKey: talk.MY_SHOP_TALKS_KEY, queryFn: talk.fetchMyShopTalks, staleTime: 30_000 }));
  }
  const res = await supabase.rpc("shops_my_talks");
  if (res.error) {
    // The Shops words load only on a failed read, so the badge every signed-in page mounts carries no error table;
    // unwrap() then throws with those words, the code and the HTTP status kept.
    const { rpcErrorMessage } = await import("./rpcErrorCopy");
    const words = rpcErrorMessage("shops_my_talks", res.error);
    return summarizeShopTalks(unwrap({ ...res, error: words ? { ...res.error, message: words } : res.error }) as unknown);
  }
  return summarizeShopTalks(unwrap(res) as unknown);
}

/**
 * SHO-405: only the unread count, for the badge on every page: one number from the badge RPC, never the chat list.
 * The list is read only while the count is not deployed yet.
 */
export async function fetchShopTalksUnread(): Promise<number> {
  const res = await supabase.rpc("my_badge_reads", { p_keys: ["shop_talks_unread"] });
  if (res.error && !isMissingRpcNamed(res.error, "my_badge_reads")) throw res.error;
  const rows = res.error ? null : (res.data as { shop_talks_unread?: { unread?: unknown }[] | null } | null)?.shop_talks_unread;
  const n = Array.isArray(rows) ? rows[0]?.unread : undefined;
  return typeof n === "number" ? n : (await fetchShopTalkSummary()).unread;
}

export function summarizeShopTalks(rows: unknown): ShopTalkSummary {
  if (!Array.isArray(rows)) return { total: 0, unread: 0 };
  return { total: rows.length, unread: rows.filter((r) => !!r && (r as { unread?: unknown }).unread === true).length };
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
