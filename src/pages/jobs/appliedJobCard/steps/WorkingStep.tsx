import { JobStepCard } from "@/components/job-card/JobStepCard";
import { HelperPhotoAsk } from "./HelperPhotoAsk";
import { PayoutPrimary, PayoutUnlockNote, SellForMeDoneNote } from "./PayoutPrimary";
import { ListForSellerPanel } from "./ListForSellerPanel";
import { JobPetCareSheet } from "@/pages/jobs/JobPetCareSheet";
import type { HelperStepProps } from "./stepContract";
import { useHelprSetDay } from "./useHelprSetDay";

/**
 * STEP 3 — working.
 *
 * There is no back-out chip by rule (Cancel job exists only before "I'm On My
 * Way" — owner, 2026-09-14, VN-18), so the row is Message plus Report a
 * Problem, side by side (owner, 2026-09-14, VN-19 — reverses the earlier
 * "quiet link below the row"). Report a Problem exists at exactly the
 * complement of Cancel job — removing a control must not remove the path.
 *
 * The ask is the AFTER photo, not the before one: see HelperPhotoAsk.
 *
 * ONE ROW (owner, 2026-09-14, VN-21): the photo ask stays above; the row is
 * the tracker's "Mark it done" (the primary) with Message and Report a
 * Problem beside it. PayoutPrimary — the same label — renders only when the
 * tracker offers no CTA, so the card never shows the pair twice.
 */
export function WorkingStep({
  app,
  job,
  tracker,
  messageChip,
  reportChip,
  sosChip,
  abortedNotice,
  initialTracking,
  payout,
}: HelperStepProps & {
  payout: {
    hasPhotos: boolean;
    busy: boolean;
    tooEarly: boolean;
    minutesLeft: number;
    onComplete: () => void;
  };
}) {
  // FTU-0533: "Not finished? Set a day" in the card's More, as on the job page (null until work has started).
  const setDay = useHelprSetDay({ job, posterName: app.posterName, initialTracking });
  return (
    <JobStepCard
      side="helper"
      step="working"
      header={tracker}
      notice={
        <>
          <PayoutUnlockNote hasPhotos={payout.hasPhotos} tooEarly={payout.tooEarly} minutesLeft={payout.minutesLeft} />
          <SellForMeDoneNote job={job} />
          {!payout.tooEarly && setDay.hint}
          {/* JOB-258: the pet's care sheet stays while the sitter is with the animal. Pets attach only to a pet-care
              job (PetPicker), so other jobs skip the read. */}
          {job.category === "pet_care" && <JobPetCareSheet jobId={app.job_id} />}
          {/* The owed photo is the primary (owner, 2026-10-08: photo first). */}
          <HelperPhotoAsk jobId={app.job_id} job={job} step="working" mode="primary" />
          {/* LEAD-LIST-FOR-SELLER: a Have a Helpr list it job's listings, written on the seller's account. */}
          <ListForSellerPanel jobId={app.job_id} job={job} posterName={app.posterName} />
        </>
      }
      primary={<PayoutPrimary {...payout} />}
      /* THE PHOTO CAPTURE IS A CHIP IN THE ROW, not a panel above it
         (owner, 2026-09-19: "before and after buttons should also be on the
         same lines as the other buttons"). It renders nothing once the
         photo this step asks for exists, and nothing at all on a job the
         poster marked as needing no photos — so the row is 3-up or 4-up,
         never a hole. It LEADS the chips: it is the thing being asked for. */
      /* CHIP ORDER IS PINNED AT BOTH ENDS (owner, 2026-09-19): "report a
         problem always all the way on the left" (superseded 2026-09-27: Report a Problem now lives inside More — MORE_ONLY_CHIP_KEYS in JobStepCard), and "before and after photos
         should be to the left of the primary buttons". The primary is already
         far right (V2/V3), so the row reads:
           Report a Problem · …middle… · Before/After photo · [green primary]
         The ends are also what the overflow control may never take — see
         `allocateJobStepRow`. */
      // Owner, 2026-09-24: at phone width Message stays in the row and
      // Report a Problem + SOS go into More, drawn to its left.
      soloChipKey="message"
      actions={[reportChip, sosChip, messageChip, setDay.chip, <HelperPhotoAsk key="photo" jobId={app.job_id} job={job} step="working" />]}
      escape={abortedNotice}
      dialogs={setDay.sheet}
    />
  );
}
