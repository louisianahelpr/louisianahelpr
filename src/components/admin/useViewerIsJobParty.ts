import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";

/**
 * JOB-564 (audit 12-03, fix queue Q1-14 review): an admin who is a job's poster, its Helpr or on its crew can't decide
 * it. The server refuses her (create-payment's four admin money actions, rpc_decide_dispute, and the status trigger in
 * 20261205172905), so Admin > Jobs and Admin > Disputes hide those buttons for her and say why.
 *
 * `true` once this viewer is known to be on the job, `false` when she isn't, `undefined` while it is being read.
 * The buttons stay until it is known (the server is the protection; this only saves her a refusal). A failed crew read
 * is reported and counts as not on the crew, for the same reason.
 */
export function useViewerIsJobParty(
  job: { id: string; customer_id?: string | null; helper_id?: string | null } | null,
): boolean | undefined {
  const [known, setKnown] = useState<{ jobId: string; party: boolean } | null>(null);
  const jobId = job?.id ?? null;
  const customerId = job?.customer_id ?? null;
  const helperId = job?.helper_id ?? null;
  useEffect(() => {
    if (!jobId) return;
    let gone = false;
    void (async () => {
      let party = false;
      try {
        const { data } = await supabase.auth.getSession();
        const me = data.session?.user?.id ?? null;
        if (me && (me === customerId || me === helperId)) party = true;
        else if (me) {
          const { data: rows, error } = await supabase
            .from("group_job_helpers")
            .select("helper_id")
            .eq("job_id", jobId)
            .eq("helper_id", me)
            .limit(1);
          if (error) report(error, { tags: { source: "admin.viewerIsJobParty" }, context: { jobId } });
          party = (rows ?? []).length > 0;
        }
      } catch (err) {
        report(err, { tags: { source: "admin.viewerIsJobParty" }, context: { jobId } });
      }
      if (!gone) setKnown({ jobId, party });
    })();
    return () => {
      gone = true;
    };
  }, [jobId, customerId, helperId]);
  if (!jobId) return false;
  return known?.jobId === jobId ? known.party : undefined;
}
