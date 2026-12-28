import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * GRO-03: of the Helprs a new job was sent to, how many are within 30 miles of it (get_job_match_reach_near,
 * 20261228114924). Asked only once some were reached. Null until known, and on any failure (the switch off, the function
 * not deployed yet): the page then says how many it was sent to and nothing about near.
 */
export function useJobReachNear(jobId: string | null | undefined, reach: number | null): number | null {
  const [near, setNear] = useState<number | null>(null);
  const ask = !!jobId && !!reach && reach > 0;
  useEffect(() => {
    if (!ask) return;
    let live = true;
    void (async () => {
      try {
        const { data, error } = await supabase.rpc("get_job_match_reach_near", { p_job_id: jobId! });
        if (live && !error && typeof data === "number") setNear(data);
      } catch { /* A nice-to-have: unknown says nothing about near, never a guess. */ }
    })();
    return () => { live = false; };
  }, [ask, jobId]);
  // The two counts are read a moment apart while alerts go out: never "3 of 2".
  return ask && near !== null ? Math.min(near, reach!) : null;
}
