/**
 * FTU-1356 / FTU-0674 / JOB-336: what the earnings statement lists besides jobs (sales, deliveries, cancellation pay,
 * tips, referral cash-outs), read by get_other_earnings_export (20261221205004). Pure math plus one read, so the CSV and the PDF add up the same way.
 */
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";

const OTHER_KINDS = ["sale", "delivery", "cancellation_fee", "crew_block_fee", "tip", "referral"] as const;
type OtherKind = (typeof OTHER_KINDS)[number];
export interface OtherEarning { kind: OtherKind; date_paid: string; title: string | null; amount: number }

/** null = the database does not have the read yet; the statement is then jobs only, and says so. Any other error throws. */
export async function fetchOtherEarnings(memberId: string, start: string, end: string): Promise<OtherEarning[] | null> {
  const result = await supabase.rpc("get_other_earnings_export", { _member_id: memberId, _start_date: start, _end_date: end });
  if (isMissingRpcNamed(result.error, "get_other_earnings_export")) return null;
  return (unwrap(result) ?? [])
    .filter((r) => (OTHER_KINDS as readonly string[]).includes(r.kind))
    .map((r) => ({ kind: r.kind as OtherKind, date_paid: r.date_paid, title: r.title, amount: Number(r.amount) }));
}

/** Summed in cents: no float drift in a tax file. */
export function sumDollars(amounts: number[]): number {
  return amounts.reduce((s, a) => s + Math.round(a * 100), 0) / 100;
}

/** The kinds that have rows, in statement order, each with its rows and subtotal. */
export function groupOtherEarnings(rows: OtherEarning[]) {
  return OTHER_KINDS.map((kind) => ({ kind, rows: rows.filter((r) => r.kind === kind) }))
    .filter((g) => g.rows.length > 0)
    .map((g) => ({ ...g, total: sumDollars(g.rows.map((r) => r.amount)) }));
}

/** JOB-336: the kinds Money > Earned adds itself. Tips and sales have their own figures there; a referral is not pay. */
const EARNED_KINDS: readonly OtherKind[] = ["delivery", "cancellation_fee", "crew_block_fee"];

/** Cancellation and delivery pay dated inside the range, in cents. A row's day counts from local midnight. */
export function otherEarnedCents(rows: readonly OtherEarning[], sinceMs: number | null): number {
  return rows.reduce((sum, r) => {
    if (!EARNED_KINDS.includes(r.kind)) return sum;
    if (sinceMs !== null && new Date(`${r.date_paid}T23:59:59`).getTime() < sinceMs) return sum;
    return sum + Math.round(r.amount * 100);
  }, 0);
}
