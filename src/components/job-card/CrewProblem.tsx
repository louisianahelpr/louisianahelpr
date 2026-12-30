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
 *
 * JWO-05 (`notHere`): the same report about a member who only SAYS they came. A bare "I've arrived" blocks the no-show
 * report and the cancel, so the poster had no way out. It is not a no-show: no strike, nothing deleted, the member is
 * told and can answer, and our team decides their share (docs/JOB-STAGES.md).
 */
export function CrewProblem({ jobId, member, notHere = false }: { jobId: string; member: { id: string; name: string }; notHere?: boolean }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="rounded-full font-medium text-destructive-ink"
        data-crew-problem={notHere ? "not-here" : ""}
        aria-label={notHere
          ? wordInLang("jw.crewNotHereAria", `Report that ${member.name} isn't here`, { name: member.name })
          : wordInLang("jw.crewProblemAria", `Something's not right with ${member.name}'s work`, { name: member.name })}
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
      >
        {notHere ? wordInLang("jw.crewNotHere", "They're not here") : wordInLang("jw.crewProblem", "Something's not right")}
      </Button>
      {open && (
        <Suspense fallback={null}>
          <DisputeDialog
            jobId={jobId}
            side="poster"
            crewMember={{ ...member, notHere }}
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
