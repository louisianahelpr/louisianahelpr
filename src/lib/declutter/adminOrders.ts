/**
 * DEC-570 (fix queue 12-03, Q1-05): the admin's Declutter order lookup (declutter_admin_orders, 20261207103238,
 * admin only). Search by a member's name or email, an item title, or the start of the order id. Null before the read
 * is on the server (PGRST202).
 */
import { supabase } from "@/integrations/supabase/client";
import { loadAdminRpcErrorCopy } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcData } from "@/lib/declutter/api";

export interface AdminDeclutterOrder {
  order_id: string;
  created_at: string;
  paid_at: string | null;
  status: string;
  handover: string;
  /** The item(s) as notices name them: "Crib", "Crib" and 2 more items. */
  items: string;
  buyer_id: string | null;
  buyer_name: string | null;
  seller_id: string | null;
  seller_name: string | null;
  total_cents: number;
  refunded_cents: number | null;
  refund_status: string | null;
  refunded_at: string | null;
  payout_status: string | null;
  payout_cents: number | null;
  payout_sent_at: string | null;
  payout_transfer_id: string | null;
  problem_status: string | null;
  problem_decision: string | null;
}

export async function searchDeclutterOrders(query: string, includeTest = false): Promise<AdminDeclutterOrder[] | null> {
  const res = await supabase.rpc("declutter_admin_orders", { p_query: query, p_include_test: includeTest });
  if (res.error && isMissingRpcNamed(res.error, "declutter_admin_orders")) return null;
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return (rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_orders", e) ?? null) ?? []) as AdminDeclutterOrder[];
}
