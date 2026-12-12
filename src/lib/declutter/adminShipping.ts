/**
 * FTUD-61 / FTUD-62 / FTUD-63 (first-time-user Declutter audit 12-11): the admin reads behind tracking on Problems and
 * Find an order, the Shipping trouble list, the claims card's order list and the Managers section on a member's page
 * (20261212024256, admin only). Each read is null before it is on the server (PGRST202), so a screen shows what it
 * showed before.
 */
import { supabase } from "@/integrations/supabase/client";
import { loadAdminRpcErrorCopy } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcData } from "@/lib/declutter/api";

export interface AdminOrderExtras {
  order_id: string;
  service: string | null;
  tracking_code: string | null;
  tracking_status: string | null;
  label_state: string | null;
  accepted_at: string | null;
  delivered_at: string | null;
  last_update_at: string | null;
  ship_by: string | null;
  manager_id: string | null;
  manager_name: string | null;
  manager_share_cents: number | null;
}
export interface ShippingTrouble {
  order_id: string;
  trouble: "label_failed" | "ship_by_missed" | "no_scan" | string;
  since: string;
  items: string;
  seller_id: string | null;
  seller_name: string | null;
  tracking_code: string | null;
  tracking_status: string | null;
}
export interface ClaimableOrder {
  order_id: string;
  items: string;
  seller_id: string | null;
  seller_name: string | null;
  total_cents: number;
  refunded_at: string | null;
  problem_reason: string | null;
  tracking_code: string | null;
}
export interface MemberManagerGrant {
  grant_id: string;
  role: "manages" | "managed_by" | string;
  other_id: string;
  other_name: string;
  status: string;
  share_type: string;
  share_pct: number | null;
  share_cents: number | null;
  since: string;
  ended_at: string | null;
}

type AdminRpc = "declutter_admin_order_extras" | "declutter_admin_shipping_trouble" | "declutter_admin_claimable_orders"
  | "declutter_admin_member_managers" | "declutter_admin_end_manager_grant";

/** Each not-deployed check names its RPC literally (missingRpcIsNamed). */
const NOT_DEPLOYED: Record<AdminRpc, (e: unknown) => boolean> = {
  declutter_admin_order_extras: (e) => isMissingRpcNamed(e, "declutter_admin_order_extras"),
  declutter_admin_shipping_trouble: (e) => isMissingRpcNamed(e, "declutter_admin_shipping_trouble"),
  declutter_admin_claimable_orders: (e) => isMissingRpcNamed(e, "declutter_admin_claimable_orders"),
  declutter_admin_member_managers: (e) => isMissingRpcNamed(e, "declutter_admin_member_managers"),
  declutter_admin_end_manager_grant: (e) => isMissingRpcNamed(e, "declutter_admin_end_manager_grant"),
};

type AdminCopy = NonNullable<Awaited<ReturnType<typeof loadAdminRpcErrorCopy>>>;
/** Each caller names its RPC literally in `words` too, so rpcErrorCopyCoverage sees every call site read its copy. */
async function read<T>(name: AdminRpc, res: { data: unknown; error: { message: string } | null },
  words: (admin: AdminCopy, e: unknown) => string | null): Promise<T[] | null> {
  if (res.error && NOT_DEPLOYED[name](res.error)) return null;
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return (rpcData(res, (e) => (admin ? words(admin, e) : null)) ?? []) as T[];
}

export async function fetchOrderExtras(orderIds: string[]): Promise<Record<string, AdminOrderExtras> | null> {
  const ids = [...new Set(orderIds)].slice(0, 200);
  if (ids.length === 0) return {};
  const rows = await read<AdminOrderExtras>("declutter_admin_order_extras", await supabase.rpc("declutter_admin_order_extras", { p_order_ids: ids }),
    (admin, e) => admin.rpcErrorMessage("declutter_admin_order_extras", e));
  if (rows === null) return null;
  return Object.fromEntries(rows.map((r) => [r.order_id, r]));
}

export async function fetchShippingTrouble(includeTest = false): Promise<ShippingTrouble[] | null> {
  return read<ShippingTrouble>("declutter_admin_shipping_trouble", await supabase.rpc("declutter_admin_shipping_trouble", { p_include_test: includeTest }),
    (admin, e) => admin.rpcErrorMessage("declutter_admin_shipping_trouble", e));
}

export async function fetchClaimableOrders(includeTest = false): Promise<ClaimableOrder[] | null> {
  return read<ClaimableOrder>("declutter_admin_claimable_orders", await supabase.rpc("declutter_admin_claimable_orders", { p_include_test: includeTest }),
    (admin, e) => admin.rpcErrorMessage("declutter_admin_claimable_orders", e));
}

export async function fetchMemberManagers(userId: string): Promise<MemberManagerGrant[] | null> {
  return read<MemberManagerGrant>("declutter_admin_member_managers", await supabase.rpc("declutter_admin_member_managers", { p_user_id: userId }),
    (admin, e) => admin.rpcErrorMessage("declutter_admin_member_managers", e));
}

export async function endManagerGrant(grantId: string, reason: string): Promise<string> {
  const res = await supabase.rpc("declutter_admin_end_manager_grant", { p_grant_id: grantId, p_reason: reason });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_end_manager_grant", e) ?? null) as string;
}

const TRACK_WORDS: Record<string, string> = {
  pre_transit: "Label made, not scanned by the carrier yet",
  in_transit: "In the mail",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  available_for_pickup: "Waiting at the post office",
  return_to_sender: "Going back to the seller",
  failure: "The carrier reported a problem",
  unknown: "No word from the carrier",
};
export const trackingWords = (status: string | null | undefined) => (status ? TRACK_WORDS[status] ?? status : "No scan yet");

/** USPS's public tracking page for a code (every Declutter label is USPS). */
export const uspsTrackingUrl = (code: string) => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(code)}`;

export const TROUBLE_WORDS: Record<string, string> = {
  label_failed: "The shipping label couldn't be made",
  ship_by_missed: "Not shipped by the ship-by time",
  no_scan: "No tracking update for 5 days",
};

export const SERVICE_WORDS: Record<string, string> = {
  usps_ground_advantage: "USPS Ground Advantage",
  usps_priority: "USPS Priority Mail",
};
