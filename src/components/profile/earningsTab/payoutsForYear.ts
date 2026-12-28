/**
 * FTU-1339: the payouts CSV and the 1099-K year-to-date total were built from stripe-payouts' first page (the last 20
 * payouts, about a month on a daily schedule), so a tax year's "Total Net Payouts" left out everything older.
 * `{ payouts_year }` reads every payout of the caller's own account in that year (the function pages through Stripe).
 * `complete: false` means Stripe had more than the function reads in one call: never shown as a whole-year total.
 */
import { supabase } from "@/integrations/supabase/client";
import { functionInvokeError } from "@/lib/supabaseResult";
import { bankDayYear } from "@/lib/bankDays";
import type { StripePayout } from "@/components/profile/earningsTab/types";

export interface PayoutYear { year: number; payouts: StripePayout[]; complete: boolean }

export async function fetchPayoutsForYear(year: number): Promise<PayoutYear> {
  const { data, error } = await supabase.functions.invoke<PayoutYear>("stripe-payouts", { body: { payouts_year: year } });
  if (error) throw await functionInvokeError(error);
  if (!data || !Array.isArray(data.payouts)) throw new Error("empty payout year");
  return { year, payouts: data.payouts, complete: data.complete === true };
}

/**
 * True when the first page alone already holds every payout of `year` (Stripe said there is nothing older, or the
 * oldest payout on the page arrived before that year began): no second read is needed.
 */
export function pageCoversYear(payouts: { arrival_date: number }[] | undefined, hasMore: boolean | undefined, year: number): boolean {
  if (!hasMore) return true;
  const list = payouts ?? [];
  if (list.length === 0) return false;
  const oldest = Math.min(...list.map((p) => p.arrival_date));
  return bankDayYear(oldest) < year;
}
