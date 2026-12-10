import { useEffect, useRef } from "react";
import { takeLinkedApplicant } from "@/components/job-card/useManageDeepLink";

/** The DOM id each applicant's card (and desktop table row) carries, so a link can land on that one person. */
export const applicantAnchorId = (helperId: string): string => `applicant-${helperId}`;

/**
 * FTU-0476 (audit 12-03): the chat card's "Review Ana's application" opens this job's Applicants list on Ana, not at
 * the top of the list where the poster had to find her again. Shows enough of the list to hold her (it loads 10 at a
 * time), then scrolls her card into view once. Nothing happens when no link named anyone, or she is not on the list.
 */
export function useScrollToLinkedApplicant(
  jobId: string,
  rows: ReadonlyArray<{ app: { helper_id: string } }>,
  shown: number,
  setShown: (n: number) => void,
): void {
  const target = useRef<{ jobId: string; helperId: string | null } | null>(null);
  if (target.current?.jobId !== jobId) target.current = { jobId, helperId: takeLinkedApplicant(jobId) };
  useEffect(() => {
    const helperId = target.current?.helperId;
    if (!helperId) return;
    const i = rows.findIndex((r) => r.app.helper_id === helperId);
    if (i < 0) return;
    if (i >= shown) {
      setShown(i + 1);
      return;
    }
    const el = document.getElementById(applicantAnchorId(helperId));
    if (!el) return;
    target.current = { jobId, helperId: null };
    el.scrollIntoView({ block: "center" });
  }, [jobId, rows, shown, setShown]);
}
