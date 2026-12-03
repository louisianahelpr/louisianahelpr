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
export function ReportJobControl({ jobId, posterId, posterFirst, hired = false }: { jobId: string; posterId: string | null; posterFirst: string | null; hired?: boolean }) {
  const { t } = useLanguage();
  const [reportOpen, setReportOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const name = posterFirst ?? "the person who posted it";
  return (
    <>
      {/* FTU-0528 (audit 12-03): for the hired Helpr this flag reports the LISTING; a pay or work problem is the job
          card's Report a problem (a dispute), and the dialog says so with a link to that card. */}
      <IconActionButton ariaLabel={hired ? t("rep.listingAria") : "Report this job"} onClick={() => setReportOpen(true)} bare icon={<Flag className="w-4 h-4" />} />
      <Suspense fallback={null}>
        {reportOpen && (
          <ReportDialog
            open={reportOpen}
            onClose={() => setReportOpen(false)}
            reportedType="job"
            reportedId={jobId}
            alsoBlock={posterId ? { name, onBlock: () => setBlockOpen(true) } : undefined}
            note={hired ? { text: t("rep.hiredNote"), linkLabel: t("rep.hiredGo"), to: `/jobs?tab=working&job=${jobId}&open=1` } : undefined}
          />
        )}
        {blockOpen && posterId && (
          <BlockUserDialog open={blockOpen} onClose={() => setBlockOpen(false)} blockedUserId={posterId} blockedUserName={name} />
        )}
      </Suspense>
    </>
  );
}
