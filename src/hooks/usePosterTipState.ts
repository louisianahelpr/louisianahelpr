import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { autoTipDollarsEach, posterTipState } from "@/lib/autoTipForJob";
import { helperShareCount } from "@/lib/helperEarnings";

export type PosterTipAnswer = {
  state: "tipped" | "auto" | "ask";
  /** The automatic tip in dollars this Helpr gets (JOB-392: on a crew job, each member gets their own). */
  autoDollars: number | null;
};

/**
 * JOB-363: the poster's own tip state for (job, member): their tips rows for that pair (RLS: the tipper reads their
 * own tips) and the job's budget and completed_at, with their profile's automatic-tip settings. Null while loading or
 * when disabled (enabled = false). A failed read answers 'ask' (the surface's old behaviour: the tip is offered, never a claim that a
 * tip was sent).
 */
export function usePosterTipState(jobId: string, helperId: string | null | undefined, enabled = true): PosterTipAnswer | null {
  const { user, profile } = useCurrentUser();
  const uid = user?.id ?? null;
  const on = enabled && !!uid && !!helperId && !!jobId;
  const { data, isError } = useQuery({
    queryKey: ["poster-tip-state", jobId, helperId ?? null, uid],
    enabled: on,
    staleTime: 15_000,
    queryFn: async () => {
      const [tips, job] = await Promise.all([
        supabase.from("tips").select("source, payment_status").eq("job_id", jobId).eq("helper_id", helperId!).eq("tipper_id", uid!),
        supabase.from("jobs").select("budget, completed_at, is_group_job, helpers_needed").eq("id", jobId).maybeSingle(),
      ]);
      return {
        rows: (unwrap(tips) ?? []) as { source: string | null; payment_status: string | null }[],
        job: unwrap(job) as { budget: number | null; completed_at: string | null; is_group_job: boolean | null; helpers_needed: number | null } | null,
      };
    },
  });
  if (!enabled) return null;
  // No signed-in member or no member to tip: nothing to read, so the surface asks by hand as before.
  if (!on) return { state: "ask", autoDollars: null };
  // A failed read, a missing job row or no profile: the surface asks by hand as before (never claims a tip was sent).
  if (isError || (data && (!data.job || !profile))) return { state: "ask", autoDollars: null };
  if (!data || !data.job || !profile) return null;
  // A crew is the shared roster rule (is_group_job and more than one spot), the one release-payout splits by.
  const crew = helperShareCount(data.job);
  const state = posterTipState(data.rows, profile, data.job, Date.now(), crew);
  return { state, autoDollars: state === "auto" ? autoTipDollarsEach(profile, data.job.budget, crew) : null };
}
