/**
 * The admin reports queue's Shops half (Shops H2, 20261105182210): read reported shops and items, take a reported
 * item down, hide a reported shop. Every call is an admin-only RPC; the server is the protection. Members file the
 * reports themselves through the shared ReportDialog (reported_type 'shop' / 'shop_item').
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { unwrapMutation } from "@/lib/mutationResult";
import { loadAdminRpcErrorCopy } from "@/lib/lifecycleErrors";
import { readHideOutcome, type HideOutcome } from "@/components/admin/adminReports/hideShopWords";

export type ReportedShop = {
  reported_id: string;
  /** Q1947: shop_talk_message is a message in a shop chat (owner_id is then the person who wrote it).
   * SHO-336: a custom request comes back twice, once per writer: status "buyer" (what was asked) and "shop" (the price note). */
  kind: "shop" | "shop_item" | "shop_talk_message" | "shop_custom_request";
  shop_id: string;
  owner_id: string;
  label: string;
  /** A shop: open, paused or hidden. An item: its status (live, rejected, ...). A chat message: who wrote it (buyer or shop). */
  status: string;
  shop_hidden: boolean;
  is_seed: boolean;
  /** Social pages (20261203192627): the shop's links (the reported shop's, for an item or a chat message too); null
   * when not set. Missing from an older server. Admins can't read the shops table, so this is the only way in. */
  instagram_url?: string | null;
  facebook_url?: string | null;
  tiktok_url?: string | null;
  /** SHO-454: what hiding the shop would do now: paid orders to refund, their total, and unpaid ones to cancel. */
  open_charged_count?: number;
  open_charged_cents?: number;
  waiting_count?: number;
};

type AdminCopy = NonNullable<Awaited<ReturnType<typeof loadAdminRpcErrorCopy>>>;

/** Throws the RPC's error with the admin copy's words for it (read at each call site with rpcErrorMessage). */
async function adminRpc<T>(res: { data: T; error: { message: string } | null },
  words: (admin: AdminCopy, e: { message: string }) => string | null): Promise<T> {
  if (!res.error) return res.data;
  const admin = await loadAdminRpcErrorCopy();
  const msg = admin ? words(admin, res.error) : null;
  try {
    unwrap(res);
  } catch (thrown) {
    const e = thrown as Error & { userMessage?: string };
    if (msg && Object.isExtensible(e)) e.userMessage = msg;
    throw e;
  }
  return res.data;
}

export async function fetchReportedShops(ids: string[]): Promise<ReportedShop[]> {
  if (!ids.length) return [];
  const res = await supabase.rpc("shops_admin_reported", { p_ids: ids });
  return ((await adminRpc(res, (a, e) => a.rpcErrorMessage("shops_admin_reported", e))) ?? []) as ReportedShop[];
}

/** The item comes off the shop with the admin's reason (the owner reads it); the report resolves. */
export async function takeDownShopItem(itemId: string, note: string, reportId: string): Promise<string> {
  const res = await supabase.rpc("shops_admin_take_down_item", { p_item_id: itemId, p_note: note, p_report_id: reportId });
  return (await adminRpc(res, (a, e) => a.rpcErrorMessage("shops_admin_take_down_item", e))) as string;
}

/** Hide a reported shop (its owner sees the reason), then resolve the report. Answers what the hide did (SHO-454). */
export async function hideReportedShop(shopId: string, reason: string, reportId: string): Promise<HideOutcome | null> {
  const res = await supabase.rpc("shops_admin_set_hidden", { p_shop_id: shopId, p_hidden: true, p_reason: reason });
  const did = readHideOutcome(await adminRpc(res, (a, e) => a.rpcErrorMessage("shops_admin_set_hidden", e)));
  // The shop is hidden either way; a report that didn't resolve stays in the queue for the next look.
  unwrapMutation(await supabase.from("reports").update({ status: "resolved" }).eq("id", reportId).select("id"),
    { action: "close this report", context: { reportId } });
  return did;
}

/** SHO-391: one line of a reported chat. Who wrote it is a side, never a name or id. */
export type ReportedTalkLine = { id: string; side: "buyer" | "shop"; body: string; created_at: string; reported: boolean; removed: boolean };

/** SHO-391: the reported message with up to five messages before and after it. */
export async function fetchReportedTalk(messageId: string): Promise<ReportedTalkLine[]> {
  const res = await supabase.rpc("shops_admin_talk_context", { p_message_id: messageId });
  return ((await adminRpc(res, (a, e) => a.rpcErrorMessage("shops_admin_talk_context", e))) ?? []) as unknown as ReportedTalkLine[];
}

/** SHO-391: take a reported message out of the chat for both sides, then resolve the report. */
export async function removeReportedTalkMessage(messageId: string, reportId: string): Promise<void> {
  const res = await supabase.rpc("shops_admin_remove_talk_message", { p_message_id: messageId, p_report_id: reportId });
  await adminRpc(res, (a, e) => a.rpcErrorMessage("shops_admin_remove_talk_message", e));
  unwrapMutation(await supabase.from("reports").update({ status: "resolved" }).eq("id", reportId).select("id"),
    { action: "close this report", context: { reportId } });
}

/**
 * Social pages (20261203192627): take one of a shop's links off, or all of them, with the admin's reason. The server
 * keeps a shop_link_removals row per link and tells the owner the reason. The report stays open: a link is a small
 * fix, and the admin may still hide the shop. Returns how many links came off.
 */
export async function clearShopLinks(shopId: string, kind: "instagram" | "facebook" | "tiktok" | "all", reason: string): Promise<number> {
  const res = await supabase.rpc("shops_admin_clear_links", { p_shop_id: shopId, p_kind: kind, p_reason: reason });
  return ((await adminRpc(res, (a, e) => a.rpcErrorMessage("shops_admin_clear_links", e))) ?? 0) as number;
}
