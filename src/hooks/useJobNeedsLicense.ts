import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";

/**
 * JFI-26: why a job's link shows nothing. 2 = it is open, and for Helprs with a checked license; 3 = license and
 * insurance; null = it really is closed, gone or not ours to say (get_open_job_license_need). `checking` holds the page's
 * "isn't open" words back until the answer is in.
 */
export function useJobNeedsLicense(jobId: string | undefined, enabled: boolean, viewerId: string | null): { needs: 2 | 3 | null; checking: boolean } {
  const q = useQuery({
    queryKey: ["job-needs-license", jobId, viewerId],
    enabled: enabled && !!jobId,
    staleTime: 60_000,
    queryFn: async (): Promise<2 | 3 | null> => {
      const res = await supabase.rpc("get_open_job_license_need", { p_job_id: jobId! });
      // Not deployed yet: the page says what it said before.
      if (isMissingRpcNamed(res.error, "get_open_job_license_need")) return null;
      const n = unwrap(res);
      return n === 2 || n === 3 ? n : null;
    },
  });
  return { needs: q.data ?? null, checking: enabled && !!jobId && q.isLoading };
}
