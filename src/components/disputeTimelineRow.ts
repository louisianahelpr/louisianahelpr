/** The `disputes` row DisputeTimelineDialog reads (moved out of that god component on 2026-12-03). */
export interface DisputeRow {
  id: string;
  job_id: string;
  opener_id: string | null;
  reason: string;
  evidence_urls: string[];
  status: "open" | "decided" | "withdrawn" | "superseded";
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  /** JOB-478: 'agreement' when both sides agreed a refund (decided_by is null then, and no one "filed" it). */
  decided_via?: string | null;
  decision_text: string | null;
  payout_split: { poster?: number; helper?: number } | null;
  /** What the split ACTUALLY settled at, once execute-dispute-split ran. */
  execution_status: string | null;
  execution_helper_cents: number | null;
  execution_refund_cents: number | null;
  /** Why a settlement closed without moving money (e.g. a lost card chargeback, Q342). */
  execution_error?: string | null;
  /** JOB-456: the poster's side on a dispute they did not file (rpc_answer_dispute, server-owned). */
  poster_answer?: string | null;
}
