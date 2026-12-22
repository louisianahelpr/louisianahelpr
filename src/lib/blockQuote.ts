import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { report } from "@/lib/errorLogger";

/** One live job the block settled, as reported by the server. */
export interface SettledJob {
  job_id: string;
  title: string | null;
  /**
   * What the block does to this job (JOB-414, 20261221203030). Absent on an answer from an older database, where a
   * single job was always 'cancelled'.
   */
  action?: "cancelled" | "reopened" | "offer_closed" | "admin_review" | "member_left";
  /** The person blocking posted this job (absent on an older answer). */
  poster?: boolean;
  /** The block is a strike for the person blocking. */
  strike?: boolean;
  /** Dollars, on a cancelled job. */
  cancellation_fee?: number;
  fee_percent?: number;
  crew?: boolean;
  /** Dollars kept from a crew spot's share for the member's time. */
  block_fee?: number;
  /** Dollars owed to a crew member that our team settles by hand. */
  fee_owed_by_hand?: number;
}

/** A settled entry that cancelled its job (the only action before JOB-414). */
export const isCancelledEntry = (s: SettledJob): boolean => !s.action || s.action === "cancelled";

/**
 * What blocking this person would do to the jobs you share, worked out by the server from the settle itself
 * (block_quote runs block_user_and_settle and rolls it back). `null` = this database does not have it yet, so the
 * caller falls back to its own read. Throws nothing; a failed read is `"failed"` so the sheet can say it does not know.
 */
export async function readBlockQuote(blockedId: string): Promise<SettledJob[] | null | "failed"> {
  const { data, error } = await supabase.rpc("block_quote", { p_blocked: blockedId });
  if (error) {
    if (isMissingRpcNamed(error, "block_quote")) return null;
    report(error, { severity: "warning", tags: { source: "blockQuote.readBlockQuote" } });
    return "failed";
  }
  return (data as { settled?: SettledJob[] } | null)?.settled ?? [];
}
