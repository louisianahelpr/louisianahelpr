/**
 * DEC-569 (fix queue 12-03, Q1-05): Admin > Declutter "Sales waiting on a check". A sold listing whose check flagged
 * it (or never finished) holds the seller's payouts. These are the card's read and its two admin writes
 * (20261207102543, admin only, audited in SQL):
 *   fetchFlaggedSales        the waiting sales. Null before the read is on the server (PGRST202).
 *   flaggedSaleLooksFine     approves the listing and lifts the check's hold when it was the seller's last one.
 *   flaggedSaleToProblem     opens a problem on the order, so the Problems card refunds the buyer.
 */
import { supabase } from "@/integrations/supabase/client";
import { loadAdminRpcErrorCopy } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcData } from "@/lib/declutter/api";
import { report } from "@/lib/errorLogger";

export interface FlaggedSale {
  item_id: string;
  order_id: string;
  title: string;
  photo_path: string | null;
  flag: string;
  flagged_at: string | null;
  order_status: string;
  total_cents: number | null;
  paid_at: string | null;
  buyer_name: string | null;
  seller_id: string;
  seller_name: string | null;
  seller_on_hold: boolean;
  problem_open: boolean;
}

export async function fetchFlaggedSales(includeTest = false): Promise<FlaggedSale[] | null> {
  const res = await supabase.rpc("declutter_admin_flagged_sales", { p_include_test: includeTest });
  if (res.error && isMissingRpcNamed(res.error, "declutter_admin_flagged_sales")) return null;
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return (rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_flagged_sales", e) ?? null) ?? []) as FlaggedSale[];
}

export interface LooksFineResult {
  result: "cleared" | "not_waiting";
  released: boolean;
  seller_id: string;
  still_on_hold?: boolean;
}

export async function flaggedSaleLooksFine(itemId: string): Promise<LooksFineResult> {
  const res = await supabase.rpc("declutter_admin_flagged_sale_looks_fine", { p_item_id: itemId });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_flagged_sale_looks_fine", e) ?? null) as unknown as LooksFineResult;
}

export async function flaggedSaleToProblem(itemId: string): Promise<string> {
  const res = await supabase.rpc("declutter_admin_flagged_sale_to_problem", { p_item_id: itemId });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_flagged_sale_to_problem", e) ?? null) as string;
}

/**
 * After a lifted hold, tell Stripe to switch the seller's automatic payouts back on (the same edge call every Release
 * makes, usePayoutHolds). False when Stripe did not confirm: the 10-minute payout-freeze-sync sweep retries it.
 */
export async function syncStripeAfterRelease(sellerId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.functions.invoke("payout-hold-stripe-sync", { body: { helper_id: sellerId } });
    const ok = !error && (data as { ok?: unknown } | null)?.ok === true;
    if (!ok) report(error ?? new Error("payout-hold-stripe-sync did not confirm"), { tags: { source: "DeclutterFlaggedSalesCard.sync" } });
    return ok;
  } catch (err: unknown) {
    report(err, { tags: { source: "DeclutterFlaggedSalesCard.sync" } });
    return false;
  }
}
