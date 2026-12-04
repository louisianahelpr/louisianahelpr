import { lazy, Suspense } from "react";

// Moved out of JobListPage.tsx (god-component ratchet, 2026-12-03).
// Dialogs mount only on a user action, so lazy-loading keeps their subtrees
// out of the initial chunk entirely (the offer pop-ups: ActivityOfferDialogs).
// Same "Report" surface Browse uses (Dashboard.tsx) — a Done-tab job on
// My Posts gets the identical dialog, reportedType="job".
const ReportDialog = lazy(() => import("@/components/ReportDialog"));

export function JobReportDialog({ jobId, onClose }: { jobId: string; onClose: () => void }) {
  return (
    <Suspense fallback={null}>
      <ReportDialog open={!!jobId} onClose={onClose} reportedType="job" reportedId={jobId} />
    </Suspense>
  );
}
