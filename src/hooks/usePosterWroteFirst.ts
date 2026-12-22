import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { queryKeys } from "@/lib/queryKeys";

/**
 * JOB-161: has the person who posted this job written to this applicant? The rule itself is the server's
 * (can_message_in_job: an applicant may write only after the poster has, while their application is live), so this
 * only decides whether to SHOW the way back to that thread. Off until every id is known.
 */
export function usePosterWroteFirst(o: { jobId?: string | null; posterId?: string | null; viewerId?: string | null; enabled: boolean }): boolean {
  const { jobId, posterId, viewerId } = o;
  const q = useQuery({
    queryKey: queryKeys.messages.posterWroteFirst(viewerId, jobId, posterId),
    enabled: o.enabled && !!jobId && !!posterId && !!viewerId,
    queryFn: async () => {
      const rows = unwrap(await supabase.from("messages").select("id")
        .eq("job_id", jobId!).eq("sender_id", posterId!).eq("receiver_id", viewerId!).limit(1));
      return (rows ?? []).length > 0;
    },
  });
  return q.data === true;
}

/** The thread with the poster about this job: the same deep link every job Message uses. */
export function posterThreadPath(jobId: string, posterId: string): string {
  return `/messages?jobId=${encodeURIComponent(jobId)}&userId=${encodeURIComponent(posterId)}`;
}
