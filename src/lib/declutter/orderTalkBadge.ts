/**
 * DEC-464: how many Declutter order chats have an unread message for the member, for the Messages badge
 * (useOrderTalksInBadge). Messages' Unread chip already counts them (useMessageSections), so the badge said nothing
 * while Messages said Unread · 1. Kept apart from orderTalk.ts so the badge, which every signed-in page mounts, does
 * not carry the Declutter error words or photo helpers.
 */
import { supabase } from "@/integrations/supabase/client";

/** Messages tells the badge each fresh unread order chat count, as a window event with detail { unread }. */
export const ORDER_TALKS_UNREAD_EVENT = "lh-order-talks-unread";

/** The caller's unread order chats (declutter_my_order_talks rows with unread true). Throws on a failed read. */
export async function fetchUnreadOrderTalkCount(): Promise<number> {
  const res = await supabase.rpc("declutter_my_order_talks");
  if (res.error) throw res.error;
  const rows: unknown = res.data;
  if (!Array.isArray(rows)) return 0;
  return rows.filter((r) => !!r && (r as { unread?: unknown }).unread === true).length;
}
