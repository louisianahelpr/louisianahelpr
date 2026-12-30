import { Briefcase } from "lucide-react";
import { useNavigate } from "react-router-dom";
import AppPage from "@/components/AppPage";
import { LicensedJobState } from "@/components/jobs/LicensedJobStateLater";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { JobCardSkeleton } from "@/components/ui/skeletons/JobCardSkeleton";
import { useJobNeedsLicense } from "@/hooks/useJobNeedsLicense";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobs"; // registers the jobPage words t() reads here

/**
 * The job page when the member cannot see the job (moved out of JobPage.tsx, at its line cap): for licensed Helprs only
 * (JFI-26), posted but not paid yet (FTU-1757), or filled, expired or taken down.
 */
export function JobUnavailable({ jobId, userId, waitsOnPayment }: { jobId: string; userId: string; waitsOnPayment: boolean }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const license = useJobNeedsLicense(jobId, !waitsOnPayment, userId);
  return (
    <AppPage title={t("jobPage.title")} backTo="/jobs">
      {license.checking ? (
        <div role="status" aria-busy="true" aria-label={t("jobPage.loading")}><JobCardSkeleton /></div>
      ) : license.needs ? (
        <LicensedJobState needs={license.needs} signedIn />
      ) : (
        <EmptyState
          variant="inline"
          icon={Briefcase}
          title={t(waitsOnPayment ? "jobPage.notOpenYet" : "jobPage.unavailable")}
          body={t(waitsOnPayment ? "jobPage.notOpenYetBody" : "jobPage.unavailableBody")}
          action={<Button variant="outline" size="sm" className="rounded-full" onClick={() => navigate("/jobs")}>{t("jobPage.browseJobs")}</Button>}
        />
      )}
    </AppPage>
  );
}
