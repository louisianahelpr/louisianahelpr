/**
 * The orders of mine with an OPEN problem, for the money-to-come sums (W-MONEY3, review of 14e417770e). A problem holds
 * the money: declutter_report_problem and declutter_refund_request_to_admin leave the payout row 'pending' and the run
 * skips it, and a paid order can have one before its handover too. So Home, You › Money and Declutter Selling leave these
 * orders out. RLS returns only orders I am a side of (an admin sees them all: only membership is asked).
 * Throws when the read fails: a caller shows no figure rather than one that counts held money.
 * Its own small module: handover.ts pulls the RPC words, which the Money route does not carry (payoutReads.ts).
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";

export const openProblemOrdersKey = ["declutter", "problems", "open-orders"] as const;

export async function fetchOpenProblemOrders(): Promise<string[]> {
  const rows = unwrap(await supabase.from("declutter_problems").select("order_id").eq("status", "open"));
  return ((rows ?? []) as { order_id: string }[]).map((r) => r.order_id);
}
