import type { ReactNode } from "react";
import type { ReadableJobRow } from "@/lib/jobColumns";

// The earnings tab is fed by useProfileEarnings, which names its columns:
// jobs.offered_to_helper_id is not client-selectable (20260915045110).
export type Job = ReadableJobRow;

export interface PayoutLedgerRow {
  id: string;
  job_id: string;
  amount_cents: number;
  platform_fee_cents: number;
  status: "pending" | "paid" | "failed" | "canceled" | "reversed" | "reversal_cleared";
  created_at: string;
  paid_at: string | null;
  failed_at: string | null;
  failure_reason: string | null;
  stripe_transfer_id: string | null;
  jobs: { title?: string } | null;
  /** transferReversed's amount_reversed_cents / fully_reversed (Q805 (3)). */
  metadata?: unknown;
}

/** A paid tip to this member. `id` and `tipper_id` feed the "Tips by job" lines (JOB-394). */
export interface EarnedTip { id?: string; amount: number; job_id: string; created_at: string; tipper_id?: string | null }

export interface EarningsTabProps {
  earningsJobs: Job[];
  tips: EarnedTip[];
  loading: boolean;
  onBack: () => void;
  helperId: string;
  helperName: string;
  /** Q2708: true once every part of the open half is in (the page under it may draw then without a shift). */
  onSettled?: (settled: boolean) => void;
  /** FTU-1393 (Q3-03): a failed earnings read's error, drawn under the title (it sat above the back button). */
  sectionError?: ReactNode;
}

export interface StripePayout {
  id: string;
  amount: number;
  currency: string;
  status: string;
  arrival_date: number;
  method: string;
  created: number;
  description: string | null;
}

export interface StripePayoutData {
  connected: boolean;
  payouts_enabled: boolean;
  available: { amount: number; currency: string }[];
  pending: { amount: number; currency: string }[];
  instant_available?: { amount: number; currency: string }[];
  payouts: StripePayout[];
  /** FTUD-273: Stripe has older payouts than these (stripe-payouts `{ payouts_after }` reads the next page). */
  payouts_has_more?: boolean;
}
