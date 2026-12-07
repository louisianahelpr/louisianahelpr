import { supabase } from "@/integrations/supabase/client";
import { functionInvokeError } from "@/lib/supabaseResult";
import type { StripePayout } from "./types";

/**
 * JOB-335 / FTU-1339: stripe-payouts' summary carries only the newest 20 payouts. The tax CSV and the 1099-K
 * figure read a whole year ({ year }, every page), and Payout history reads older pages ({ starting_after }).
 * A failure THROWS: a year's CSV built from part of the year is a wrong number on a tax document.
 */
export async function fetchPayoutsForYear(year: number): Promise<StripePayout[]> {
  const { data, error } = await supabase.functions.invoke<{ payouts?: StripePayout[] }>("stripe-payouts", { body: { year } });
  if (error) throw await functionInvokeError(error);
  return data?.payouts ?? [];
}

export async function fetchOlderPayouts(startingAfter: string): Promise<{ payouts: StripePayout[]; hasMore: boolean }> {
  const { data, error } = await supabase.functions.invoke<{ payouts?: StripePayout[]; has_more?: boolean }>("stripe-payouts", {
    body: { starting_after: startingAfter },
  });
  if (error) throw await functionInvokeError(error);
  return { payouts: data?.payouts ?? [], hasMore: data?.has_more === true };
}

/**
 * The newest-20 page may stop inside `year` (Stripe has more, and its oldest row still arrived that year), so a
 * year figure needs the whole-year read. Otherwise the page already holds every payout of that year.
 */
export function pageMayMissYear(payouts: Pick<StripePayout, "arrival_date">[] | undefined, hasMore: boolean | undefined, year: number): boolean {
  if (!hasMore || !payouts?.length) return false;
  const oldest = Math.min(...payouts.map((p) => p.arrival_date));
  return new Date(oldest * 1000).getFullYear() >= year;
}
