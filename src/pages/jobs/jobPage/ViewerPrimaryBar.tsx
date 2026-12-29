/**
 * The job page's one button for anyone who is not the poster or the hired Helpr (Apply, View application, Open in
 * Jobs, Browse jobs), in the same sticky bar as the other rows (JP2). Out of JobPage.tsx for its 600-line cap.
 */
import { wordInLang } from "@/lib/i18n/inLang";
import { Button } from "@/components/ui/button";
import { StickyActionBar } from "@/components/ui/StickyActionBar";
import { MessagePosterBack } from "@/pages/jobs/appliedJobCard/MessagePosterBack";

export type ViewerPrimary = { label: string; go: () => void; gated?: { "aria-disabled"?: true; "data-age-gated"?: string } };

/** The poster of a job the viewer is waiting on: "Message <name>" sits over the button once they wrote first (JOB-161). */
export type WaitingOn = { jobId: string; posterId: string; viewerId: string; posterFirst: string | null };

export function ViewerPrimaryBar({ primary, waitingOn }: { primary: ViewerPrimary; waitingOn?: WaitingOn | null }) {
  return (
    <StickyActionBar label={wordInLang("jw.page.actions", "Job actions")} data-job-bar="viewer" spacer={false}>
      {waitingOn && <MessagePosterBack as="button" {...waitingOn} />}
      <Button variant="primary" size="lg" className="w-full rounded-full text-ds-16" onClick={primary.go} {...(primary.gated ?? {})}>
        {primary.label}
      </Button>
    </StickyActionBar>
  );
}
