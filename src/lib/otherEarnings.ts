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

/** JOB-394: this member's paid tips by job, in dollars, for the statement's Tip column (the same tips as its tip lines). */
const TIPS_PAGE = 1000;
export async function fetchTipsByJob(memberId: string, start: string, end: string): Promise<Map<string, number>> {
  // The server caps how much one read returns, so this goes page by page: a short tax file would be a wrong one.
  const rows: { job_id: string; amount: number; created_at: string }[] = [];
  for (let from = 0; ; from += TIPS_PAGE) {
    const { data, error } = await supabase.from("tips").select("job_id, amount, created_at").eq("helper_id", memberId).eq("payment_status", "paid")
      .order("created_at").order("id").range(from, from + TIPS_PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data ?? []).length < TIPS_PAGE) break;
  }
  const byJob = new Map<string, number>();
  for (const r of rows) {
    // Only tips paid in the chosen dates (Louisiana days), so the column agrees with the range on the page.
    const day = new Date(r.created_at).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    if (day < start || day > end) continue;
    byJob.set(r.job_id, sumDollars([byJob.get(r.job_id) ?? 0, Number(r.amount)]));
  }
  return byJob;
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
