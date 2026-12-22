// The flagged jobs an admin has reviewed (Mark Resolved), moved out of AdminJobs.tsx (component size ratchet).
// JOB-572: read from and written to the server (admin_job_flag_reviews through admin_set_job_flag_review, which writes
// the audit row), so every admin and every device sees the same Flagged count and Resolved tab. It used to live in this
// browser's localStorage only.
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { flaggedJobCountKey } from "@/components/admin/adminRailBadges";
import { rpcErrorMessage } from "@/components/admin/adminRpcErrorCopy";

export function useResolvedFlags() {
  const qc = useQueryClient();
  const [resolvedFlags, setResolvedFlags] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    void (async () => {
      const { data, error } = await supabase.from("admin_job_flag_reviews").select("job_id");
      if (!live) return;
      if (error) {
        // Not blank-and-silent: the admin is told the Resolved marks could not be read (every flag then shows).
        report(error, { severity: "warning", tags: { source: "AdminJobs.resolvedFlags" } });
        toast.error("Couldn’t load which flags were reviewed. Every flag shows until you refresh.");
        return;
      }
      setResolvedFlags(new Set((data ?? []).map((r) => r.job_id)));
    })();
    return () => { live = false; };
  }, []);

  const write = async (jobId: string, reviewed: boolean) => {
    const before = resolvedFlags;
    const next = new Set(resolvedFlags);
    if (reviewed) next.add(jobId); else next.delete(jobId);
    setResolvedFlags(next);
    const { error } = await supabase.rpc("admin_set_job_flag_review", { p_job_id: jobId, p_reviewed: reviewed });
    if (error) {
      report(error, { tags: { source: "AdminJobs.setFlagReview" }, context: { jobId, reviewed } });
      setResolvedFlags(before);
      toast.error(rpcErrorMessage("admin_set_job_flag_review", error)
        ?? (reviewed ? "Couldn’t mark that flag reviewed. Try again." : "Couldn’t re-open that flag. Try again."));
      return;
    }
    // JOB-582: the Jobs number in the rail is this same list, so it moves with the tap.
    void qc.invalidateQueries({ queryKey: flaggedJobCountKey });
  };

  const markFlagResolved = (jobId: string) => { void write(jobId, true); };
  const reopenFlag = (jobId: string) => { void write(jobId, false); };

  return { resolvedFlags, markFlagResolved, reopenFlag };
}
