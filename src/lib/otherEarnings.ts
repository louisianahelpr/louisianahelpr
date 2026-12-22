import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";

/**
 * JOB-336: money that reached the Helpr's balance and is not a job payout (get_helper_other_earnings): tips,
 * cancellation fees, crew block fees and Declutter delivery pay. PAID rows only, on Louisiana days. The earnings
 * statement lists every kind; Money > Earned adds every kind but tips, which have their own figure there.
 */
export type OtherEarningKind = "tip" | "cancellation_fee" | "crew_block_fee" | "delivery_pay";

export interface OtherEarningRow {
  kind: OtherEarningKind;
  source_id: string;
  job_id: string | null;
  date_completed: string;
  job_title: string | null;
  category: string | null;
  parish: string | null;
  gross_budget: number;
  platform_fee: number;
  net_payout: number;
}

/** Null when the function is not deployed yet: the caller decides what that means. Any other failure throws. */
export async function fetchOtherEarnings(helperId: string, start: string, end: string): Promise<OtherEarningRow[] | null> {
  const { data, error } = await supabase.rpc("get_helper_other_earnings", { _helper_id: helperId, _start_date: start, _end_date: end });
  if (error) {
    if (isMissingRpcNamed(error, "get_helper_other_earnings")) return null;
    throw error;
  }
  return (data ?? []) as OtherEarningRow[];
}

/** Fees and delivery pay (never tips) dated inside the range, in cents. A row's day counts from local midnight. */
export function otherEarnedCents(rows: readonly OtherEarningRow[], sinceMs: number | null): number {
  return rows.reduce((sum, r) => {
    if (r.kind === "tip") return sum;
    if (sinceMs !== null && new Date(`${r.date_completed}T23:59:59`).getTime() < sinceMs) return sum;
    return sum + Math.round(Number(r.net_payout) * 100);
  }, 0);
}
