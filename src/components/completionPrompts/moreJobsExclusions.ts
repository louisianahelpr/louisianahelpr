import { supabase } from "@/integrations/supabase/client";
import { safeStorage } from "@/lib/safeStorage";
import { unwrap } from "@/lib/supabaseResult";
import { getBlockedUserIds } from "@/lib/userBlocks";
import { isJobExcludedForViewer, type ViewerFeedExclusions } from "@/pages/home/viewerFeedExclusions";

/**
 * The Job done prompt's "More jobs" (CompletionPrompts, JOB-302) reads open_jobs_browse on /home, so it hides what
 * the Browse board hides for this viewer (src/test/dashboardSurfaceExclusionParity.test.ts): jobs the Helpr already
 * applied to, jobs from a poster blocked either way (the view itself does not filter blocks), and jobs swiped
 * "Not interested" (localStorage `helpr_dismissed_jobs`, as useDashboardSideQueries reads it). "Only saved jobs" is
 * the board's own toggle, so savedOnlyJobIds stays null (no restriction) here.
 *
 * Fails closed: a failed applied or block read throws, and the caller shows no suggestions rather than a job from
 * someone the Helpr blocked.
 */
async function moreJobsExclusions(userId: string, candidateIds: string[]): Promise<ViewerFeedExclusions> {
  const [applied, blockedUserIds] = await Promise.all([
    candidateIds.length === 0
      ? Promise.resolve([] as { job_id: string }[])
      : (async () => unwrap(await supabase.from("applications").select("job_id").eq("helper_id", userId).in("job_id", candidateIds)) ?? [])(),
    getBlockedUserIds(userId),
  ]);
  let dismissedJobIds = new Set<string>();
  try {
    const stored = safeStorage.getItem("helpr_dismissed_jobs");
    if (stored) dismissedJobIds = new Set(JSON.parse(stored) as string[]);
  } catch {
    // An unreadable local list hides nothing, as on the board.
  }
  return { appliedJobIds: new Set(applied.map((a) => a.job_id)), blockedUserIds, dismissedJobIds, savedOnlyJobIds: null };
}

/** The candidates the viewer would still see on Browse, at most `max`. */
export async function keepVisibleMoreJobs<T extends { id: string; customer_id?: string | null }>(
  userId: string,
  rows: T[],
  max: number,
): Promise<T[]> {
  const x = await moreJobsExclusions(userId, rows.map((r) => r.id));
  return rows.filter((r) => !isJobExcludedForViewer(r, x)).slice(0, max);
}
