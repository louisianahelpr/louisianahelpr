import { ChevronRight } from "lucide-react";
import { JOB_ROW_CHEVRON } from "@/components/job/cardGeometry";

/**
 * V-102 (fix queue 12-03 Q4-35): a small muted chevron at a job row's right edge, so a row at rest (and on a phone)
 * reads as something to open. Its own file so JobCard stays under the 600-line component ratchet.
 */
export function JobRowChevron() {
  return (
    <span data-row-chevron="" aria-hidden="true" className={JOB_ROW_CHEVRON}>
      <ChevronRight className="w-4 h-4" />
    </span>
  );
}
