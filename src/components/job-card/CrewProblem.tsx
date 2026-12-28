import { lazy, Suspense, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { queryKeys } from "@/lib/queryKeys";
import { wordInLang } from "@/lib/i18n/inLang";

// The Dispute dialog's own chunk (ActivityDialogs loads the same one): only when someone taps.
const DisputeDialog = lazy(() => import("@/components/DisputeDialog").then((m) => ({ default: m.DisputeDialog })));

/**
 * JWO-23 (audit 2026-12-27): "Something's not right" on ONE crew member who finished their part. The line above it says
 * their part is approved on its own after 24 hours unless the poster reports a problem, and until this there was no
 * button for that before the whole crew was done. The report is the same one as the whole job's
 * (rpc_report_crew_member_problem opens it and names the member), so the crew's pay stays on hold until a person decides.
 * Used by the poster's roster (GroupJobHelpers), so the job page and the card in Posted both have it.
 */
export function CrewProblem({ jobId, member }: { jobId: string; member: { id: string; name: string } }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="rounded-full font-medium text-destructive-ink"
        data-crew-problem=""
        aria-label={wordInLang("jw.crewProblemAria", `Something's not right with ${member.name}'s work`, { name: member.name })}
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
      >
        {wordInLang("jw.crewProblem", "Something's not right")}
      </Button>
      {open && (
        <Suspense fallback={null}>
          <DisputeDialog
            jobId={jobId}
            side="poster"
            crewMember={member}
            open
            onClose={() => setOpen(false)}
            onDisputed={() => {
              // The job is on hold now: the job page's own reads, beside the activity lists the dialog refreshes itself.
              void queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
              void queryClient.invalidateQueries({ queryKey: ["job-page"] });
            }}
          />
        </Suspense>
      )}
    </>
  );
}
