import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { unwrap } from "@/lib/supabaseResult";
import { isNetworkFailure } from "@/lib/networkFailure";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { daysPastDue, jobDateMs, todayMs } from "@/lib/jobDate";

/**
 * JWO-03 (review of 8858d68e05): THE SERVER'S OWN CONFIRM DEADLINE for the reader's booked jobs. The card can work the
 * ordinary one out (confirmDeadlineMs), but not a time that was moved close to the start, or the extra hour after an
 * outage, so it said "or it's reposted" for jobs nobody was reposting. my_confirm_deadlines (20261228154117) answers
 * from job_confirm_rule, the rule the repost itself follows; confirmDeadlineMs takes it as `confirm_due_at`.
 */
type Waiting = {
  status?: string | null;
  is_group_job?: boolean | null;
  helper_confirmed_at?: string | null;
  helper_dayof_confirmed_at?: string | null;
  date_needed?: string | null;
};

/** Booked, close, and still waiting on the Helpr's confirm: the only jobs whose deadline the server is asked for. */
export function waitsOnConfirm(job: Waiting | null | undefined): boolean {
  if (!job || job.status !== "accepted" || job.is_group_job || !job.helper_confirmed_at || job.helper_dayof_confirmed_at) return false;
  const day = jobDateMs(job.date_needed);
  return day !== null && daysPastDue(job.date_needed) <= 1 && day - todayMs() <= 3 * 86_400_000;
}

/** Job id -> the moment its confirm is due (its start when nothing is reposted). Empty on any failure: the card's own rule stands. */
async function fetchMyConfirmDeadlines(): Promise<Map<string, string>> {
  const res = await supabase.rpc("my_confirm_deadlines");
  if (res.error) {
    // A dropped connection is thrown, so React Query retries it; anything else keeps the card's own arithmetic.
    if (isNetworkFailure(res.error)) unwrap(res);
    if (!isMissingRpcNamed(res.error, "my_confirm_deadlines")) report(res.error, { severity: "warning", tags: { source: "fetchMyConfirmDeadlines" } });
    return new Map();
  }
  return new Map((res.data ?? []).map((r) => [r.job_id, r.due_at]));
}

/** The job page's row, with the server's deadline on it while the job still waits on the confirm (no extra read otherwise). */
export async function withConfirmDue<J extends Waiting & { id: string }>(job: J): Promise<J> {
  const due = waitsOnConfirm(job) ? (await fetchMyConfirmDeadlines()).get(job.id) : undefined;
  return due ? { ...job, confirm_due_at: due } : job;
}

export function useConfirmDeadlines(userId: string | null | undefined, enabled: boolean): Map<string, string> | undefined {
  return useQuery({
    queryKey: ["activity", "confirmDeadlines", userId],
    enabled: !!userId && enabled,
    staleTime: 30_000,
    queryFn: fetchMyConfirmDeadlines,
  }).data;
}
