import { wordInLang } from "@/lib/i18n/inLang";
import { lazy, Suspense, useState } from "react";
import { Flag } from "lucide-react";
import { IconActionButton } from "@/components/dashboard/IconActionButton";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enReport";

const ReportDialog = lazy(() => import("@/components/ReportDialog"));
const BlockUserDialog = lazy(() => import("@/components/BlockUserDialog").then((m) => ({ default: m.BlockUserDialog })));

/**
 * F260j (audit 11-10): the job page had no Report or Block, only Help, so someone looking at a bad post had to go
 * back to the list to flag it. A flag icon beside Share opens the same Report sheet the job sheet uses (reportedType
 * "job"), with "Also block <name>" when the poster is still on the job; that hands over to the Block sheet.
 * Kept out of JobPage.tsx (near the 600-line cap).
 */
/** The job fields that decide whether the Helpr's job card shows Report a problem. */
export type ReportProblemJobState = {
  status: string | null;
  helper_on_the_way_at?: string | null;
  disputed_at?: string | null;
  has_active_dispute?: boolean | null;
  poster_completed_at?: string | null;
};

/**
 * FTU-0528 (review 12-03): the job card's Report a problem chip only exists from On my way onward, and never on a
 * disputed, completed or poster-approved job (ActiveJobSection `showReport`). The dialog points at that chip only
 * when it is really there; otherwise it would send the Helpr to a button that isn't on the card.
 */
export function cardShowsReportProblem(job: ReportProblemJobState | null | undefined): boolean {
  if (!job) return false;
  return job.status === "in_progress" && !!job.helper_on_the_way_at && !job.has_active_dispute && !job.poster_completed_at;
}

export function ReportJobControl({ jobId, posterId, posterFirst, hired = false, job }: { jobId: string; posterId: string | null; posterFirst: string | null; hired?: boolean; job?: ReportProblemJobState | null }) {
  const { t } = useLanguage();
  const [reportOpen, setReportOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const name = posterFirst ?? "the person who posted it";
  const label = hired ? t("rep.listingAria") : wordInLang("jw.reportJobAria", "Report this job");
  return (
    <>
      {/* FTU-0528 (audit 12-03): for the hired Helpr this flag reports the LISTING; a pay or work problem is the job
          card's Report a problem (a dispute), and the dialog says so with a link to that card. */}
      {/* V-115 (visual audit 12-03): the bare flag beside Share read as save or bookmark; it says what it does on hover. */}
      <IconActionButton ariaLabel={label} title={label} onClick={() => setReportOpen(true)} bare icon={<Flag className="w-4 h-4" />} />
      <Suspense fallback={null}>
        {reportOpen && (
          <ReportDialog
            open={reportOpen}
            onClose={() => setReportOpen(false)}
            reportedType="job"
            reportedId={jobId}
            alsoBlock={posterId ? { name, onBlock: () => setBlockOpen(true) } : undefined}
            note={hired && cardShowsReportProblem(job) ? { text: t("rep.hiredNote"), linkLabel: t("rep.hiredGo"), to: `/jobs?tab=working&job=${jobId}&open=1` } : undefined}
          />
        )}
        {blockOpen && posterId && (
          <BlockUserDialog open={blockOpen} onClose={() => setBlockOpen(false)} blockedUserId={posterId} blockedUserName={name} />
        )}
      </Suspense>
    </>
  );
}
