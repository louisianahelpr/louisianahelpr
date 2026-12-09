/**
 * JOB-134 (deep audit 12-03): does this job take applications right now? The server's answer, mirrored:
 * open_jobs_browse, apply_to_job and enforce_application_job_state all admit an open job AND a crew job that is
 * underway (status 'accepted') with a free spot (crew_spots_open > 0). The client used to test status === 'open'
 * only, so a crew job's re-listed spot was open to apply on Browse but read "no longer available" on its own page
 * and in Quick Apply. Used by viewerState, JobPage and QuickApplyHandler.
 */
export function takesApplications(job: {
  status?: string | null;
  is_group_job?: boolean | null;
  crew_spots_open?: number | null;
}): boolean {
  if (job.status === "open") return true;
  return job.status === "accepted" && !!job.is_group_job && (job.crew_spots_open ?? 0) > 0;
}
