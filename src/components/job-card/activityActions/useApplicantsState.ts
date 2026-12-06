import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { User as SupaUser } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { readApplicationRows, readableApplicationRows } from "@/lib/applicationColumns";
import { fetchRatingStats } from "@/lib/reviewStats";
import { toast } from "sonner";
import { hapticError } from "@/lib/haptics";
import { report } from "@/lib/errorLogger";
import type { Job, EnrichedApplication } from "@/components/job-card/activityConstants";
import { applicantSignalHelperIds, prefetchApplicantSignals } from "@/pages/posts/postedJobs/useApplicantSignals";

/**
 * Applicant loading + enrichment state for the Activity page, extracted
 * verbatim from useActivityActions. Owns the dialog list (`applications`),
 * the inline per-job map (`inlineApplicants`) and their loading/error
 * flags, plus the shared `fetchApplicants` enrichment pipeline.
 *
 * `setApplications`/`setInlineApplicants` are returned so sibling handlers
 * (declineApplication, confirmAcceptWithDeadline) can patch the same lists.
 */
export function useApplicantsState(user: SupaUser | null) {
  const queryClient = useQueryClient();
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [applications, setApplications] = useState<EnrichedApplication[]>([]);
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [applicationsError, setApplicationsError] = useState(false);
  const [inlineApplicants, setInlineApplicants] = useState<Record<string, EnrichedApplication[]>>({});
  const [loadingApplicants, setLoadingApplicants] = useState<Record<string, boolean>>({});
  const [applicantErrors, setApplicantErrors] = useState<Record<string, boolean>>({});

  const fetchApplicants = async (jobId: string): Promise<EnrichedApplication[]> => {
    // NO client-side block filter (Q341). The poster's SELECT policy on
    // `applications` ("Job owners can view applications for their jobs",
    // 20260924020956) already excludes any applicant the poster is blocked
    // with, in either direction — so this list, "Applicants (N)", the "Needs
    // you" bucket and the nav badge all read ONE definition and cannot
    // disagree. This used to also fetch user_blocks (via a lazy import of
    // lib/userBlocks, which alone cost a chunk round trip — Q239) and filter
    // here, while the counters did not: the panel said "Still no
    // applications" under a card saying "Applicants (1)".
    // The readable columns, not "*": flag_reason is withheld from clients (Q1232).
    // Through readApplicationRows: it retries without a column the database
    // does not have yet (42703) when the web ships ahead of db-deploy (Q1206).
    const { data: appsData, error: appsError } = await readApplicationRows((columns) => supabase.from("applications").select(columns).eq("job_id", jobId));
    if (appsError) throw appsError;
    const apps = readableApplicationRows(appsData);
    if (apps && apps.length > 0) {
      const helperIds = apps.map((a) => a.helper_id);
      // The panel's ranking signals (5 RPCs) need only the helper ids, so they
      // start NOW, in parallel with the profiles read below — not after this
      // function returns and the panel mounts, which made them a fourth
      // round trip on every open (Q239, 2.52s tap-to-rows at 3G).
      prefetchApplicantSignals(queryClient, applicantSignalHelperIds(apps), jobId);
      const [profilesRes, reviewStatsMap, availabilityRes] = await Promise.all([
        supabase.rpc("get_safe_profiles", { user_ids: helperIds }),
        fetchRatingStats(helperIds),
        // "Available now" field — `available_until` is a new column the
        // generated types don't include yet, so the query builder is cast
        // to a minimal shape that accepts the select string and returns the
        // row we read. Errors are ignored so the panel never blocks on a
        // not-yet-deployed migration.
        (supabase.from("profiles") as unknown as {
          select: (cols: string) => {
            in: (col: string, vals: string[]) => Promise<{
              data: Array<{ user_id: string; available_until: string | null }> | null;
              error: unknown;
            }>;
          };
        }).select("user_id, available_until").in("user_id", helperIds),
      ]);
      // Map helper_id → available_until for O(1) merge below.
      const availabilityMap = new Map<string, string | null>();
      if (availabilityRes?.data) {
        for (const row of availabilityRes.data as Array<{ user_id: string; available_until: string | null }>) {
          availabilityMap.set(row.user_id, row.available_until);
        }
      }
      const enriched = apps.map((app) => {
        const prof = profilesRes.data?.find((p) => p.user_id === app.helper_id) || null;
        const stats = reviewStatsMap.get(app.helper_id);
        const available_until = availabilityMap.get(app.helper_id) ?? null;
        return {
          ...app,
          profiles: prof ? { ...prof, available_until } : null,
          reviewCount: stats?.count ?? 0,
          avgRating: stats?.avg ?? 0,
        };
      });
      // NO tier sort here any more, deliberately.
      //
      // This function used to end with a descending `tierOrder()` sort —
      // elite 3, pro 2, basic 1, everyone else 0 — under a comment calling it
      // the Priority Placement perk. It never reached a poster's screen. Both
      // consumers of this array (ApplicantsPanel via useApplicantComparison,
      // and the inline per-job list) re-sort it by `scoreApplicant()`, so the
      // tier order was overwritten before the first render: the perk was
      // computed, then discarded, on every load, for every paying helper.
      //
      // Ordering now has exactly ONE owner — `useApplicantComparison`, which
      // ranks on `rankScore` = quality + a bounded tier boost capped below the
      // smallest quality increment (applicantScoring.ts explains the bound and
      // why a poster's list must not let money outrank merit). Re-adding a
      // sort here would not "reinforce" that; it would be silently thrown away
      // again, which is exactly how this shipped broken the first time.
      //
      // Applicants come back in application order (the `applications` select's
      // natural order), which the ranking sort — stable, like every V8 sort —
      // preserves within a tie.
      return enriched;
    }
    return [];
  };

  const markApplicationsViewed = (jobId: string) => {
    // `supabase.rpc(...)` returns a Postgrest builder (a thenable), so it is wrapped before being left unawaited.
    void Promise.resolve(supabase.rpc("mark_applications_viewed", { p_job_id: jobId })).then(
      ({ error }) => {
        if (error) report(error, { severity: "warning", tags: { area: "activity", op: "markApplicationsViewed" }, context: { jobId } });
      },
      (err: unknown) => report(err, { severity: "warning", tags: { area: "activity", op: "markApplicationsViewed" }, context: { jobId } }),
    );
  };

  const loadApplications = async (job: Job) => {
    setSelectedJob(job);
    setApplicationsLoading(true);
    setApplicationsError(false);
    setApplications([]);
    try {
      const enriched = await fetchApplicants(job.id);
      setApplications(enriched);
      // JOB-129 (12-03): the poster opening the list is what "seen" means. This was only in the inline loader,
      // which nothing calls, so poster_viewed_at was never written: no "Seen" chip, no "your application was
      // seen" notice. Not awaited: the list never waits on it, and a failure is reported, not dropped.
      if (enriched.length > 0) markApplicationsViewed(job.id);
    } catch {
      // A failed fetch must not read as "no applicants" — tell the truth.
      setApplicationsError(true);
      hapticError();
      toast.error("Couldn't pull up applicants right now — give it a second and try again?");
    } finally {
      setApplicationsLoading(false);
    }
  };

  const loadInlineApplicants = useCallback(async (jobId: string) => {
    // Clear any prior error and start loading (supports retry by always re-fetching).
    setApplicantErrors(prev => ({ ...prev, [jobId]: false }));
    setLoadingApplicants(prev => ({ ...prev, [jobId]: true }));
    try {
      const enriched = await fetchApplicants(jobId);
      setInlineApplicants(prev => ({ ...prev, [jobId]: enriched }));
      // Fire-and-forget — mark pending applications as viewed by the poster.
      // PGRST202-safe: if the migration isn't deployed yet, this silently does nothing.
      if (enriched.length > 0) {
        // `supabase.rpc(...)` returns a Postgrest builder — a thenable, not a
        // real Promise — so it is wrapped before being left unawaited.
        void Promise.resolve(
          supabase.rpc("mark_applications_viewed", { p_job_id: jobId }),
        ).then(() => {});
      }
    } catch {
      setApplicantErrors(prev => ({ ...prev, [jobId]: true }));
      hapticError();
      toast.error("Couldn't pull up applicants right now — give it a second and try again?");
    } finally {
      setLoadingApplicants(prev => ({ ...prev, [jobId]: false }));
    }
  }, [user]);

  return {
    // state
    selectedJob, setSelectedJob,
    applications, setApplications,
    applicationsLoading,
    applicationsError,
    inlineApplicants, setInlineApplicants,
    loadingApplicants,
    applicantErrors,
    // handlers
    fetchApplicants,
    loadApplications,
    loadInlineApplicants,
  };
}
