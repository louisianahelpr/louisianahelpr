import { useState } from "react";
import { Clock } from "lucide-react";
import { JobStepCard } from "@/components/job-card/JobStepCard";
import { JobActionChip } from "@/components/job-card/JobActionRow";
import { RunningLateSheet } from "@/components/job-card/RunningLateSheet";
import { DirectionsButton } from "../DirectionsButton";
import { JobPetCareSheet } from "@/pages/jobs/JobPetCareSheet";
import type { HelperStepProps } from "./stepContract";

/**
 * STEP 1 — confirmed / on the way. The helper has not arrived yet.
 *
 * Nothing is being asked of them and there is nothing to complete, so the card
 * is exactly the tracker and the three peer controls. Directions is a peer of
 * Message here and disappears at arrival (they are already there), which is
 * what makes the next step a 2-up rather than a 3-up with a hole in it.
 *
 * The third control depends on the rail (owner, 2026-09-14, VN-18): before
 * "I'm on my way" it is Cancel job; once they are on the way the back-out is
 * gone and Report a Problem takes the slot. The container passes at most one.
 *
 * ONE ROW (owner, 2026-09-14, VN-21): the tracker's own next step ("I've
 * Arrived") is the row's primary — it portals in from JobTracking — and these
 * chips sit beside it. With four buttons at 375 the shell drops the chips to
 * icon-only; this step does not decide that.
 */
export function EnRouteStep({ app, job, userId, tracker, messageChip, exitChip, reportChip, sosChip, abortedNotice }: HelperStepProps) {
  const showDirections = !!job.location?.trim();
  // FTU-0517 (audit 12-03): "Running late" stayed on ConfirmedSection only, so it went away the moment the Helpr
  // tapped "I'm on my way", which is when traffic happens. Same chip and sheet, until they arrive.
  const [lateOpen, setLateOpen] = useState(false);
  const canSayLate = !!job.customer_id && !job.helper_arrived_at;
  return (
    <>
    <JobStepCard
      side="helper"
      step="en_route"
      header={tracker}
      /* JOB-258: the pet's care sheet stays on the card from "I'm on my way" through working. Pets attach only to a
         pet-care job (PetPicker), so other jobs skip the read. */
      notice={job.category === "pet_care" ? <JobPetCareSheet jobId={app.job_id} /> : undefined}
      /* CHIP ORDER IS PINNED AT BOTH ENDS (owner, 2026-09-19): "report a
         problem always all the way on the left" (superseded 2026-09-27: Report a Problem now lives inside More — MORE_ONLY_CHIP_KEYS in JobStepCard), and "before and after photos
         should be to the left of the primary buttons". The primary is already
         far right (V2/V3), so the row reads:
           Report a Problem · …middle… · Before/After photo · [green primary]
         The ends are also what the overflow control may never take — see
         `allocateJobStepRow`. */
      // JOB-265: SOS from "I'm on my way" (sosOffered); it lives in More beside Report a problem.
      actions={[
        reportChip,
        sosChip,
        canSayLate ? <JobActionChip key="late" icon={Clock} label="Running late" tone="neutral" onClick={() => setLateOpen(true)} /> : null,
        showDirections ? <DirectionsButton key="directions" location={job.location} /> : null,
        messageChip,
        exitChip,
      ]}
      escape={abortedNotice}
    />
    {canSayLate && job.customer_id && (
      <RunningLateSheet open={lateOpen} onOpenChange={setLateOpen} jobId={job.id} posterId={job.customer_id} posterName={app.posterName ?? ""} userId={userId} />
    )}
    </>
  );
}
