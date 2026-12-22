import { useEffect, useState } from "react";
import { Bookmark } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { User as SupaUser } from "@supabase/supabase-js";
import { queryKeys } from "@/lib/queryKeys";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import "@/lib/i18n/enJobCard";
import { IconActionButton } from "@/components/dashboard/IconActionButton";
import { JobPetsLine } from "@/components/jobs/JobPetsLine";
import { openCrewSpots } from "@/components/job-card/JobHelprsChip";
import { listingDeadline } from "@/lib/listingDeadline";
import { timeLeftInLang } from "@/lib/timeLeftInLang";
import { useSaveJob } from "@/pages/home/useSaveJob";
import { FactRow } from "./jobFacts";
import { fetchSavedJobIds } from "./savedJobIds";
import type { JobPageRow } from "./useJobPage";

/**
 * FTU-0359 (fix queue 12-03): shared links and emails land on /jobs/:id, but the page showed only When / Where / Visits
 * while the job sheet (Browse, notifications) also says when the listing closes, how many crew spots are open, who can
 * apply, and that it's urgent, and has a Save bookmark. These rows and the Save button bring the page level with it for
 * someone looking at an open job (never the poster or the hired Helpr). Kept out of JobPage.tsx (at the 600-line cap).
 */
export function OpenJobFacts({ job }: { job: JobPageRow }) {
  const { t } = useLanguage();
  if (job.status !== "open") return null;
  // The sheet's rule (A3-94): the start or the listing's close, whichever is first.
  const deadline = listingDeadline(job);
  const crew = job.is_group_job && (job.helpers_needed ?? 0) > 1;
  const open = job.is_group_job && crew ? openCrewSpots(job.helpers_needed, job.crew_spots_open) : null;
  const tier = job.credential_tier ?? 0;
  return (
    <>
      {deadline && (
        <FactRow label={deadline.startsFirst ? t("jw.page.startsRow") : t("jw.page.closesRow")} data-job-closes="">{timeLeftInLang(deadline.at)}</FactRow>
      )}
      {job.is_group_job && crew && (
        <FactRow label={t("jw.page.helprsRow")} data-job-spots="">
          {open == null ? t("jw.page.helprsNeeded", { n: job.helpers_needed ?? 0 }) : t(open === 1 ? "jw.page.spotOpen" : "jw.page.spotsOpen", { n: open })}
        </FactRow>
      )}
      <JobPetsLine job={job} signedIn>
        {(pets) => <FactRow label={t("jobCard.petsRow")} data-job-pets="">{pets}</FactRow>}
      </JobPetsLine>
      {tier > 0 && (
        <FactRow label={t("jw.page.whoCanApply")} data-job-credential="">{tier === 2 ? t("jw.page.licensedPros") : t("jw.page.licensedInsured")}</FactRow>
      )}
      {job.is_urgent && <FactRow label={t("jw.page.urgentRow")} data-job-urgent="">{t("jw.page.urgentValue")}</FactRow>}
    </>
  );
}

/** FTU-0359: the sheet's Save bookmark on the page, the same saved list and toggle (useSaveJob) Browse uses. */
export function SaveJobControl({ jobId, userId }: { jobId: string; userId: string }) {
  const { t } = useLanguage();
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(() => new Set());
  const saved = useQuery({
    queryKey: queryKeys.dashboard.savedJobs(userId),
    queryFn: () => fetchSavedJobIds(userId),
    staleTime: 60 * 1000,
  });
  useEffect(() => {
    if (saved.data) setSavedJobIds(new Set(saved.data));
  }, [saved.data]);
  const { handleToggleSave } = useSaveJob({ user: { id: userId } as SupaUser, savedJobIds, setSavedJobIds });
  const isSaved = savedJobIds.has(jobId);
  return (
    <IconActionButton
      ariaLabel={isSaved ? t("jw.page.unsaveJob") : t("jw.page.saveJob")}
      ariaPressed={isSaved}
      pressed={isSaved}
      pressedColor="hsl(var(--primary))"
      onClick={() => handleToggleSave(jobId, !isSaved)}
      bare
      icon={<Bookmark className={`w-4 h-4 ${isSaved ? "fill-primary" : ""}`} />}
    />
  );
}
