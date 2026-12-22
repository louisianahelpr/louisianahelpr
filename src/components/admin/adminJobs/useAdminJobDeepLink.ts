import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { JOB_READABLE_COLUMNS, readJobsAheadOfDb, readableJobRows } from "@/lib/jobColumns";
import type { Job } from "./types";

/**
 * Admin > Jobs `?job=<id>` (the admin search bar, Stuck Jobs, admin_activity notices, a report's Open in Jobs): open
 * that job once the list has loaded, then drop the param so Back doesn't re-open it. JOB-571: a job outside the loaded
 * list (older than the newest ADMIN_JOBS_LIMIT) is read by id, and a missing one says so instead of doing nothing.
 */
export function useAdminJobDeepLink(jobs: Job[], ready: boolean, openJob: (job: Job) => void) {
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const target = searchParams.get("job");
    if (!target || !ready) return;
    const clearParam = () => {
      const next = new URLSearchParams(searchParams);
      next.delete("job");
      setSearchParams(next, { replace: true });
    };
    const job = jobs.find((j) => j.id === target);
    if (job) {
      openJob(job);
      clearParam();
      return;
    }
    let live = true;
    void (async () => {
      const { data, error } = await readJobsAheadOfDb(`${JOB_READABLE_COLUMNS}, materials_note, date_window_end`, (columns) =>
        supabase.from("jobs").select(columns).eq("id", target).limit(1));
      if (!live) return;
      clearParam();
      const row = !error && data ? readableJobRows<Job>(data)[0] : undefined;
      if (row) openJob(row);
      else {
        if (error) report(error, { severity: "warning", tags: { source: "AdminJobs.deepLink" }, context: { jobId: target } });
        toast.error(error ? "Couldn’t open that job. Try again." : "That job could not be found.");
      }
    })();
    return () => { live = false; };
    // openJob is a fresh closure each render; the list, the param and readiness are what decide a re-run.
  }, [jobs, searchParams, ready]);
}
