import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { report } from "@/lib/errorLogger";

/** What taking this Helpr off the crew does right now, worked out by the server (JOB-503). */
export interface CrewRemoveQuote {
  /** Cents of their share that are theirs for their time. 0 = free. */
  feeCents: number;
  /** It counts as a late cancel for the person who posted the job. */
  strike: boolean;
}

/**
 * poster_remove_crew_member_quote (20261222200207) runs the removal itself and rolls it back, so the amount shown is
 * the amount charged. `null` = this database does not have it yet, where a removal is always free. A failed read is
 * `"failed"`, so the confirm step can say it does not know instead of promising it is free.
 */
export async function readCrewRemoveQuote(jobId: string, slotId: string): Promise<CrewRemoveQuote | null | "failed"> {
  const { data, error } = await supabase.rpc("poster_remove_crew_member_quote", { _job_id: jobId, _slot_id: slotId });
  if (error) {
    if (isMissingRpcNamed(error, "poster_remove_crew_member_quote")) return null;
    report(error, { severity: "warning", tags: { source: "crewRemoveQuote.readCrewRemoveQuote" } });
    return "failed";
  }
  const d = data as { fee_cents?: unknown; strike?: unknown } | null;
  if (typeof d?.fee_cents !== "number") {
    report(new Error("poster_remove_crew_member_quote returned no fee"), { severity: "warning", tags: { source: "crewRemoveQuote.readCrewRemoveQuote" } });
    return "failed";
  }
  return { feeCents: d.fee_cents, strike: d.strike === true };
}
