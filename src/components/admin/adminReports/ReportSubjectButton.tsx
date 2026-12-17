/**
 * The first button on a report row (split out of AdminReports.tsx, componentSizeRatchet, posting audit 10-30 #8).
 * `reported_id` is a JOB id for job reports, and this button sent every one of them to /user/<job-id>, a profile page
 * that 404s (seen on the live queue 2026-09-07: "Deleted job, Spam or scam" offered "View Profile"). So it routes by
 * subject and is disabled when the subject is gone. A review or message report carries that row's id, not a person's,
 * so it has no profile to open. A Wanted report opens its poster: the post itself reads in WantedReportPanel.
 * DEC-573: "View Listing" opens the listing as an admin sees it (AdminListingDialog), whatever its status; the member
 * item page read a paused, held, hidden or taken-down listing as not found.
 */
import { useState } from "react";
import { Briefcase, ExternalLink } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { LISTING_REPORT } from "./reportedListings";
import type { Report } from "./reportType";
import { memberProfilePath } from "@/lib/profileLink/memberProfilePath";
import { AdminListingDialog } from "./AdminListingDialog";

export function ReportSubjectButton({ report }: { report: Report }) {
  return (
    <>
      <SubjectButton report={report} />
      {/* JOB-567: Remove Job, Refund and Override live in Admin > Jobs; this opens the reported job there. */}
      {report.related_job_id && <OpenInJobsButton jobId={report.related_job_id} />}
    </>
  );
}

/** Admin > Jobs opened on one job (AdminJobs reads ?job= and fetches it by id when it is not in the list). */
export const adminJobLink = (jobId: string) => `/admin?view=jobs&job=${encodeURIComponent(jobId)}`;

function OpenInJobsButton({ jobId }: { jobId: string }) {
  const navigate = useNavigate();
  return (
    <Button size="sm" variant="outline" onClick={() => navigate(adminJobLink(jobId))}>
      <Briefcase className="w-3.5 h-3.5 mr-1" /> Open in Jobs
    </Button>
  );
}

function SubjectButton({ report }: { report: Report }) {
  const navigate = useNavigate();
  if (report.reported_type === "job") {
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={!report.reported_job_exists}
        title={!report.reported_job_exists ? "This job no longer exists" : undefined}
        onClick={() => navigate(`/jobs/${report.reported_id}`)}
      >
        <ExternalLink className="w-3.5 h-3.5 mr-1" /> View Job
      </Button>
    );
  }
  if (report.reported_type === LISTING_REPORT) return <ViewListingButton itemId={report.reported_id} />;
  if (report.reported_type === "review" || report.reported_type === "message") return null;
  // A deleted poster or an unreadable post leaves no person to open, and reported_id is a post id, never a profile.
  if (report.reported_type === "declutter_wanted" && !report.subject_user_id) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={report.reported_exists === false}
      title={report.reported_exists === false ? "This account no longer exists" : undefined}
      onClick={() => navigate(memberProfilePath(report.subject_user_id ?? report.reported_id))}
    >
      <ExternalLink className="w-3.5 h-3.5 mr-1" /> View Profile
    </Button>
  );
}

function ViewListingButton({ itemId }: { itemId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <ExternalLink className="w-3.5 h-3.5 mr-1" /> View Listing
      </Button>
      <AdminListingDialog itemId={itemId} open={open} onOpenChange={setOpen} />
    </>
  );
}
