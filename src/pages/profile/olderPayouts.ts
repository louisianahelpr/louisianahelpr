/**
 * FTUD-273 (first-time-user audit 12-11): payout history stopped at Stripe's last 20. "Show older payouts" reads the
 * next page from stripe-payouts (`{ payouts_after: <last id> }`), which lists only the caller's own account.
 */
import { supabase } from "@/integrations/supabase/client";
import { functionInvokeError } from "@/lib/supabaseResult";
import type { StripePayout } from "@/components/profile/earningsTab/types";

export interface PayoutPage { payouts: StripePayout[]; has_more: boolean }

export async function fetchOlderPayouts(after: string): Promise<PayoutPage> {
  const { data, error } = await supabase.functions.invoke<PayoutPage>("stripe-payouts", { body: { payouts_after: after } });
  if (error) throw await functionInvokeError(error);
  if (!data || !Array.isArray(data.payouts)) throw new Error("empty payout page");
  return { payouts: data.payouts, has_more: !!data.has_more };
}
