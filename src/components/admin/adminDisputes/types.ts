export interface DisputedJob {
  id: string;
  title: string;
  budget: number;
  status: string;
  dispute_reason: string | null;
  dispute_evidence_urls: string[];
  disputed_at: string | null;
  disputed_by: string | null;
  customer_id: string;
  helper_id: string | null;
  stripe_payment_intent_id: string | null;
  /** A session the split can still find a PaymentIntent through (Q235). */
  stripe_session_id?: string | null;
  /**
   * Everything below is what the split panel needs to quote a NET figure
   * rather than a gross one. The admin decides on a percentage; the parties
   * receive dollars, and the two are not the same number — the Helpr's share
   * arrives minus the platform commission, the poster's minus the processing
   * fee Stripe keeps on a refund. Deciding on a number neither side will ever
   * see is how a "fair" 50/50 becomes a complaint.
   */
  urgent_fee?: number | null;
  helper_fee_percent?: number | null;
  /** Roadmap F3 fee-model stamp: non-null = flat 5% + 70c job. */
  helper_fee_flat_cents?: number | null;
  platform_fee_amount?: number | null;
  is_group_job?: boolean | null;
  helpers_needed?: number | null;
  payment_status?: string | null;
  /** Poster-paid service fee — part of what Stripe actually captured. */
  customer_fee_amount?: number | null;
  platform_fee_percent?: number | null;
  /** Sales tax added on top of the charge, refundable pro rata. */
  sales_tax_amount?: number | null;
  /** Q368: a seed row, listed with a Test tag. */
  is_seed?: boolean | null;
  /** The Helpr's answer to the CURRENT dispute (Q1327). */
  dispute_helper_response?: string | null;
  /** JOB-580: what the app recorded on the day. */
  helper_on_the_way_at?: string | null;
  helper_arrived_at?: string | null;
  helper_arrival_verified_at?: string | null;
  poster_confirmed_arrival_at?: string | null;
  helper_completed_at?: string | null;
  proof_after_urls?: string[] | null;
}

/** Row in the formal `public.disputes` table — null when the dispute
 *  predates the migration and we're reading from jobs.dispute_*. */
export interface DisputeRecord {
  id: string;
  job_id: string;
  opener_id: string;
  reason: string;
  evidence_urls: string[];
  status: "open" | "decided" | "withdrawn" | "superseded";
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  decision_text: string | null;
  payout_split: { poster?: number; helper?: number } | null;
  /**
   * Settlement state for the recorded split, written by the
   * `execute-dispute-split` edge function. Absent (undefined) on any row read
   * before that migration deployed — the queue keeps rendering either way, so
   * treat "undefined" as "not attempted", not as an error.
   */
  execution_status?: "pending" | "executing" | "executed" | "failed" | "crew_fanout" | null;
  executed_at?: string | null;
  execution_transfer_id?: string | null;
  execution_refund_id?: string | null;
  /** What actually moved, in cents — reconciles against payout_transfers. */
  execution_helper_cents?: number | null;
  /** What actually went back to the poster, in cents — vs. payment_refunds. */
  execution_refund_cents?: number | null;
  execution_error?: string | null;
  /**
   * The Helpr's answer to THIS dispute, archived here by open_dispute_as when a
   * later dispute on the job starts (20261005064816); the current one lives on
   * jobs.dispute_helper_response. Absent when read with the fallback columns.
   */
  helper_response?: string | null;
  /** JOB-456: the poster's side on a dispute they did not file (rpc_answer_dispute). Absent with the fallback columns. */
  poster_answer?: string | null;
}

export type FilterTab = "open" | "decided";
export type AgeFilter = "all" | "0-24h" | "1-7d" | "7-30d" | ">30d";
export type PartyFilter = "all" | "poster" | "helper";
export type CategoryFilter = "all" | string;
