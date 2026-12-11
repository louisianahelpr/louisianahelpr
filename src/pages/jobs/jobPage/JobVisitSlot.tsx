/**
 * Job visits on the job page (owner 2026-12-09): the panel is its own lazy chunk, loaded only on an open job and never
 * part of the first paint (owner rule: pages under 2 s). Out of JobPage.tsx for its 600-line cap.
 */
import { lazy, Suspense } from "react";
import type { JobVisitPanelProps } from "@/components/jobs/jobVisits/JobVisitPanel";

const JobVisitPanel = lazy(() => import("@/components/jobs/jobVisits/JobVisitPanel"));

export function JobVisitSlot({ show, ...props }: JobVisitPanelProps & { show: boolean }) {
  if (!show) return null;
  return (
    <Suspense fallback={null}>
      <JobVisitPanel {...props} />
    </Suspense>
  );
}
