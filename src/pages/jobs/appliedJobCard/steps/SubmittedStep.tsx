import { CheckCircle2, MessageSquare } from "lucide-react";
import { CardSubPanel } from "@/components/ui/CardSubPanel";
import { APPROVAL_WINDOW_HOURS, STANDARD_PAYOUT_PHRASE, hoursToMs, payoutDayLabel } from "../../../../../supabase/functions/_shared/escrowTiming";
import { CountdownRows } from "@/components/job-card/CountdownRows";
import { JobStepCard } from "@/components/job-card/JobStepCard";
import { JobStepPrimaryButton } from "@/components/job-card/JobActionRow";
import { wordInLang } from "@/lib/i18n/inLang";
import { posterFirstName } from "@/lib/deletedPerson";
import { STANDARD_PAYOUT_WINDOW } from "@/lib/payoutTiming";
import { useNavigate } from "react-router-dom";
import type { HelperStepProps } from "./stepContract";

/**
 * STEP 4 — the helper has marked the job done.
 *
 * There is no ask and no primary: the next move belongs to the poster. So the
 * card is the tracker, a notice, and Message — and the notice is a
 * {@link CardSubPanel}, which is the shape the "Marked complete" box was
 * hand-drawing (a primary-tinted header strip with an icon and a padded body).
 *
 * Approval is NOT payment: the payout is sent STANDARD_PAYOUT_PHRASE, and once
 * it is scheduled the card names the DAY (payout_scheduled_at, payoutDayLabel).
 * Nothing releases on a timer (owner 2026-10-23): past APPROVAL_WINDOW_HOURS
 * without an answer, Helpr support steps in. Every figure comes from
 * escrowTiming, which the crons read too.
 */
export function SubmittedStep({
  app,
  job,
  tracker,
  messageChip,
  reportChip,
  posterInstantRelease,
}: HelperStepProps & { posterInstantRelease: boolean }) {
  const fullyComplete = !!job.poster_completed_at;
  const payDay = payoutDayLabel(job.payout_scheduled_at);
  const navigate = useNavigate();
  // FTU-0550: while the poster decides, messaging them is the useful move, so
  // it is the row's primary (as ConfirmedSection does), not a chip inside More.
  const posterFirst = posterFirstName(app.posterName) || null;
  const messagePoster = () =>
    navigate(job.customer_id ? `/messages?jobId=${app.job_id}&userId=${job.customer_id}` : "/messages");

  const notice = fullyComplete ? (
    <div className="rounded-ds-sm bg-primary/10 border border-primary/20 px-3 py-2">
      <div className="flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
        <span className="text-ds-13 font-medium text-primary">Job complete</span>
      </div>
      {job.payment_status === "released" ? (
        <p className="text-ds-12 text-muted-foreground pt-1">
          Payout sent. It reaches your bank {STANDARD_PAYOUT_WINDOW}.
        </p>
      ) : (
        <p className="text-ds-12 text-muted-foreground pt-1">
          {/* JOB-306: the bank leg, so a Helpr doesn't expect cash on the send day (payoutTiming STANDARD_PAYOUT_WINDOW). */}
          {payDay
            ? <>Approved. Your pay is sent {payDay} and reaches your bank {STANDARD_PAYOUT_WINDOW}.</>
            : <>Approved. Your pay is sent {STANDARD_PAYOUT_PHRASE} and reaches your bank {STANDARD_PAYOUT_WINDOW}.</>}
        </p>
      )}
    </div>
  ) : job.revision_requested_at ? (
    /* A revision has been asked for on this job at some point and the poster
       has not closed it out — "Waiting for the poster to approve" would be the
       wrong sentence. Same guard the notice carried before the split. */
    null
  ) : (
    /* JOB-306: name the person, in readable type (was "Waiting for the person who posted this job to:" in 11 px). */
    <CardSubPanel icon={CheckCircle2} title={posterFirst ? `Waiting on ${posterFirst}` : "Waiting on the person who posted it"} tone="primary">
      <div className="space-y-1">
        <p className="text-ds-13 text-muted-foreground">
          {posterFirst ?? "They"} {posterFirst ? "checks" : "check"} the work and {posterFirst ? "taps" : "tap"} Approve and release, or {posterFirst ? "asks" : "ask"} you for a fix.
        </p>
        {/* FTU-1754: the card's top line already names the deadline ("has
            until ... to check it"), so one sentence here and one live clock,
            not a second countdown. The open card keeps its clock (owner
            2026-10-01: every deadline shows, collapsed AND expanded, on both
            tabs; src/test/statusLineCopyAndDeadlines.test.tsx): the collapsed
            strip that carries it is not drawn while the card is open. No clock
            when the poster releases instantly (owner 2026-08-24). */}
        {job.helper_completed_at && !posterInstantRelease && (
          <CountdownRows
            variant="bare"
            clocks={[{
              id: "auto_complete",
              at: new Date(new Date(job.helper_completed_at).getTime() + hoursToMs(APPROVAL_WINDOW_HOURS)),
              text: "left for them to check it",
              expiredText: "Their time to check it passed. Helpr support is stepping in.",
            }]}
          />
        )}
        <p className="text-ds-12 text-muted-foreground pt-1">
          {posterInstantRelease
            ? `They approve instantly. Your payout is sent ${STANDARD_PAYOUT_PHRASE}.`
            : `If they don't answer by then, Helpr support steps in. Your pay stays held safely and is sent ${STANDARD_PAYOUT_PHRASE}.`}
        </p>
      </div>
    </CardSubPanel>
  );

  return (
    <JobStepCard
      side="helper"
      step="submitted"
      header={tracker}
      notice={notice}
      /* CHIP ORDER IS PINNED AT BOTH ENDS (owner, 2026-09-19): "report a
         problem always all the way on the left" (superseded 2026-09-27: Report a Problem now lives inside More — MORE_ONLY_CHIP_KEYS in JobStepCard), and "before and after photos
         should be to the left of the primary buttons". The primary is already
         far right (V2/V3), so the row reads:
           Report a Problem · …middle… · Before/After photo · [green primary]
         The ends are also what the overflow control may never take — see
         `allocateJobStepRow`. */
      primary={
        <JobStepPrimaryButton
          icon={MessageSquare}
          label={posterFirst ? wordInLang("jw.messageName", `Message ${posterFirst}`, { name: posterFirst }) : wordInLang("jw.messagePoster", "Message the person who posted it")}
          onClick={messagePoster}
        />
      }
      primaryChipKey="message"
      actions={[reportChip, messageChip]}
    />
  );
}
