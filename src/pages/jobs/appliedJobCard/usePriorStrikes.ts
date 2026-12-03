import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { countsTowardStrikes } from "./helperCancelCopy";

/**
 * JOB-431 / FTU-0531: the Helpr's strikes on file, read when a cancel dialog opens (the Helpr's own job_denial rows;
 * the Warnings tab reads the same table), counted the way apply_job_denial_consequence escalates. undefined until it
 * answers, or when the read fails: the dialog then says the whole ladder, which is still true.
 */
export function usePriorStrikes(open: boolean, userId: string): number | undefined {
  const [priorStrikes, setPriorStrikes] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void supabase
      .from("user_violations")
      .select("violation_type, action_taken")
      .eq("user_id", userId)
      .eq("violation_type", "job_denial")
      .then(({ data, error }) => {
        // A failed read keeps the full ladder sentence, which is still true; nothing to report to the Helpr.
        if (!live || error || !data) return;
        setPriorStrikes(data.filter(countsTowardStrikes).length);
      });
    return () => { live = false; };
  }, [open, userId]);
  return priorStrikes;
}
