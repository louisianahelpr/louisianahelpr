import { useEffect, useState } from "react";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { JobActionChip, JobStepPrimaryButton } from "@/components/job-card/JobActionRow";
import { JobStepCard } from "@/components/job-card/JobStepCard";
import { countsTowardStrikes, helperCancelCallout, helperCancelToast } from "./helperCancelCopy";
import { wordInLang } from "@/lib/i18n/inLang";
import { MessageSquare, CalendarX2, CalendarClock, Clock } from "lucide-react";
import { RunningLateSheet } from "@/components/job-card/RunningLateSheet";
import { ScheduleChangeAskDialog, usePendingScheduleChange } from "@/components/schedule/ScheduleChangeControl";
import { scheduleChangeAllowed } from "@/components/series/JobSeriesCardControls";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { hapticError } from "@/lib/haptics";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { posterFirstName } from "@/lib/deletedPerson";
import { hasJobStarted, todayLocalISO } from "@/lib/dateUtils";
import { CountdownRows, jobStartTarget } from "@/components/job-card/CountdownRows";
import { confirmationOpensClock } from "@/components/job-card/confirmationOpensClock";
import { DirectionsButton } from "./DirectionsButton";
import { JobPetCareSheet } from "@/pages/jobs/JobPetCareSheet";
import { HelperTrackerPanel } from "./HelperTrackerPanel";
import type { TrackingData } from "@/components/JobTracking";
import type { AppliedApp, Job } from "../../../components/job-card/activityConstants";

interface ConfirmedSectionProps {
  app: AppliedApp;
  job: Job;
  userId: string;
  initialTracking?: TrackingData | null;
  navigate: (to: string) => void;
}

/** Confirmed: show tracking + message */
export function ConfirmedSection({ app, job, userId, initialTracking, navigate }: ConfirmedSectionProps) {
  const [cancelOpen, setCancelOpen] = useState(false);
  // JOB-431 / FTU-0531: which strike this cancel would be. Read when the sheet opens (the Helpr's own rows; the
  // Warnings tab reads the same table). Until it answers, or if the read fails, the callout says the whole ladder.
  const [priorStrikes, setPriorStrikes] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!cancelOpen) return;
    let live = true;
    void supabase
      .from("user_violations")
      .select("violation_type, action_taken")
      .eq("user_id", userId)
      .eq("violation_type", "job_denial")
      .then(({ data, error }) => {
        // A failed read keeps the full ladder sentence, which is still true; nothing to report to the Helpr.
        if (!live || error || !data) return;
        setPriorStrikes(data.filter(countsTowardStrikes).length);
      });
    return () => { live = false; };
  }, [cancelOpen, userId]);
  // "Ask for a new date or time" sits under More on the Helpr's card (owner,
  // 2026-10-08), the same form the poster's row opens; only once accepted.
  const [askOpen, setAskOpen] = useState(false);
  // Board 187: on the day, until the Helpr has arrived, a one-tap "Running late" message to the poster.
  const [lateOpen, setLateOpen] = useState(false);
  const canSayLate = !!job.customer_id && job.date_needed?.slice(0, 10) === todayLocalISO() && !job.helper_arrived_at;
  const canAsk = scheduleChangeAllowed(job, userId, "helper");
  const { data: pendingChange } = usePendingScheduleChange(job.id, canAsk);
  const askedOfMe = !!pendingChange && pendingChange.responder_id === userId;
  const askedByMe = !!pendingChange && pendingChange.requested_by === userId;
  const [cancelling, setCancelling] = useState(false);

  // helper_cancel_booking refuses once the scheduled start has passed
  // (job_already_started: now >= date_needed + COALESCE(start_time,'00:00') in
  // America/Chicago). Offering the chip in that window is a dead-end tap routed
  // to "contact support" — the exact ghosting the sanctioned exit exists to
  // prevent. auto-start-due-jobs runs every 15 min, so status stays 'accepted'
  // (this card keeps rendering) for up to 15 min AFTER start; a null-start
  // flexible job is "started" from midnight. Gate the chip on the SAME clock the
  // RPC uses — hasJobStarted → jobLocalStartMs defaults a null start to 00:00,
  // matching the RPC's COALESCE(...,'00:00'). Server guard still stands for
  // direct calls / stale tabs. Past start, the in-progress abort exit is the
  // right affordance, not cancel.
  const startPassed = hasJobStarted(job.date_needed, job.start_time);
  const confirmOpens = confirmationOpensClock(job.date_needed, job.status, false, undefined, job.start_time ?? null);

  // The sanctioned exit (owner, 2026-08-24): cancelling a committed booking
  // reopens the job and counts a reliability strike on the shared ladder
  // (2 warnings → 7-day suspension → 7-day restriction pending admin review).
  // The dialog states that
  // BEFORE the tap — the consequence is the point, not a surprise.
  const handleCancelBooking = async () => {
    setCancelling(true);
    const { data, error } = await supabase.rpc("helper_cancel_booking", {
      p_job_id: app.job_id,
    });
    setCancelling(false);
    if (error) {
      hapticError();
      toast.error(
        rpcErrorMessage("helper_cancel_booking", error) ?? "We couldn't cancel this job — please try again.",
      );
      return;
    }
    hapticError(); // a strike is not a success moment
    const action = (data as { action?: string } | null)?.action;
    if (action === "pending_ban_review" || action === "permanent_ban") {
      // Fourth strike. As of 20260829010000 this is `pending_ban_review` — a
      // REVERSIBLE 7-day restriction while an admin decides. Mirror the decline
      // path (useOfferHandlers): not a toast — hard-load the banned screen so
      // the restricted session is torn down rather than left live behind
      // /jobs. The retired "permanent_ban" string is still handled for the
      // window between this code shipping and the migration reaching prod.
      window.location.assign("/account-banned");
      return;
    }
    toast.warning(
      helperCancelToast(action),
    );
    setCancelOpen(false);
    // The job left this list; the realtime jobs subscription refetches, but
    // navigating home is the honest immediate state.
    navigate("/jobs");
  };

  /* No "Add to Calendar" (owner, twice — here and on the offer card): "once
     they accept a job it will be on their calendar in the app". Handing the
     helpr an .ics to download and import is asking the user to do the app's
     job, on a job the app already knows the date of.

     Rendered through the shared JobStepCard shell like every live step — this
     section used to hand-draw the identical container, which is how its row
     would have stayed stacked while the others went to one row (owner,
     2026-09-14, VN-21). */
  const posterFirst = posterFirstName(app.posterName) || null;
  const messagePoster = () => navigate(job.customer_id ? `/messages?jobId=${app.job_id}&userId=${job.customer_id}` : "/messages");
  return (
    <JobStepCard
      side="helper"
      step="confirmed"
      /* ONE box: the step rail AND the day-of confirmation that completes its
         "Confirmed" step. See HelperTrackerPanel — the confirmation used to be
         a second glass card BELOW the tracker with its own green primary, so
         the card offered two full-width green buttons at once and the wrong
         one ("On the way") was reachable first.

         It still leads the section, which is the ordering the owner set
         ("confirmation needs to go before job starts because that comes
         first") — the confirmation is now simply inside the tracker rather
         than stacked above or below it. Its button ("I'm still on", then the
         tracker's "I'm on my way") is the row's primary and portals into it. */
      header={<HelperTrackerPanel app={app} job={job} userId={userId} initialTracking={initialTracking} onCantMakeIt={() => setCancelOpen(true)} hideConfirmNotYetOpen />}
      /* NOTHING TO CONFIRM YET (owner, 2026-10-21, lead ruling the same day): before the day-before window
         the primary is what this stage needs, talking to the poster, never a greyed "Confirm you'll be at
         the job". The confirm claims this slot the moment the window opens (JobConfirmation). */
      primary={<JobStepPrimaryButton icon={MessageSquare} label={posterFirst ? wordInLang("jw.messageName", `Message ${posterFirst}`, { name: posterFirst }) : wordInLang("jw.messagePoster", "Message the person who posted it")} onClick={messagePoster} />}
      primaryChipKey="message"
      notice={
        <>
          {/* Every clock in one place, one format, soonest first (owner,
              2026-10-07, Q1399): "until the job starts" and, while the
              day-before window has not opened, "until confirmation opens".
              Guard: src/test/offerCountdownRows.test.tsx. */}
          <CountdownRows
            variant="box"
            clocks={[
              { id: "start", at: jobStartTarget(job.date_needed, job.start_time), text: "until the job starts", expiredText: "Job time has arrived" },
              ...(confirmOpens ? [confirmOpens.clock] : []),
            ]}
            note={confirmOpens?.note}
          />
          {/* The pets, and everything the owner already wrote down about them.
              Self-hides when the job has none, so no category gate is needed here.
              See JobPetCareSheet — before it, a sitter arrived knowing the address
              and the time and nothing about the animal. */}
          <JobPetCareSheet jobId={app.job_id} />
        </>
      }
      /* THE PEERS, BESIDE THE PRIMARY ON ONE ROW (owner, 2026-08-30:
         "directions messages and can't make it all need to be buttons in a row
         side by side"; owner, 2026-09-14, VN-21: every button on one row, the
         primary leading). The shell lays them out and drops them to icon-only
         when four buttons do not fit with labels.

         "Cancel job" is the exit, not a link: it opens the same
          reliability-ladder confirm the underlined link used to. Labelled
          "Cancel job" (owner, 2026-09-14, VN-18: the back-out shown after the
          Helpr confirms and before On the way says "Cancel job") — the same
          words ActiveJobSection's chip and dialog use for that window, so the
          accepted and in-progress cards cannot name one exit two ways. `danger` is
          the tone every sanctioned-exit control in these rows already wears
          (Withdraw, Cancel, Dispute) and it is the only alarm colour on this
          card — the tracker's yellow means "current step" and lives in the
          panel above, so the two never collide. The full sentence survives in
          the accessible name.

          DirectionsButton self-hides on a job with no address; the shell
          counts what actually rendered. */
      actions={[
        canAsk && !askedOfMe && (
          <JobActionChip
            key="reschedule"
            icon={CalendarClock}
            label={askedByMe ? "Ask for a different date or time" : "Ask for a new date or time"}
            tone="neutral"
            onClick={() => setAskOpen(true)}
          />
        ),
        canSayLate && (
          <JobActionChip key="late" icon={Clock} label="Running late" tone="neutral" onClick={() => setLateOpen(true)} />
        ),
        <DirectionsButton key="directions" location={job.location} />,
        <JobActionChip
          key="message"
          icon={MessageSquare}
          label={wordInLang("jw.message", "Message")}
          ariaLabel={wordInLang("jw.messageAria", "Message the person who posted this job")}
          tone="message"
          onClick={messagePoster}
        />,
        ...(startPassed
          ? []
          : [
              <JobActionChip
                key="cancel"
                icon={CalendarX2}
                label="Cancel job"
                ariaLabel="Cancel this job? See what happens if you cancel now"
                tone="danger"
                onClick={() => setCancelOpen(true)}
              />,
            ]),
      ]}
      dialogs={
      <>
      {canAsk && (
        <ScheduleChangeAskDialog
          open={askOpen}
          onOpenChange={setAskOpen}
          jobId={job.id}
          jobTitle={job.title}
          userId={userId}
          dateNeeded={job.date_needed}
          startTime={job.start_time ?? null}
        />
      )}
      {canSayLate && job.customer_id && (
        <RunningLateSheet
          open={lateOpen}
          onOpenChange={setLateOpen}
          jobId={job.id}
          posterId={job.customer_id}
          posterName={app.posterName ?? ""}
          userId={userId}
          onNeedNewTime={canAsk && !askedOfMe ? () => setAskOpen(true) : undefined}
        />
      )}
      <BrandConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel this job?"
        description={`"${job.title}" reopens for other Helprs right away, and the person who posted it is told now — while there's still time to rebook.`}
        callout={{
          icon: CalendarX2,
          // The shared statement, not a hand-typed one. This callout was the
          // last ladder description in the app still writing its own, and it
          // had drifted: it threatened "a fourth is permanent" when
          // helper_cancel_booking → apply_job_denial_consequence's fourth rung
          // is `pending_ban_review` — a reversible 7-day restriction an admin
          // then decides on (20260829030000: p_permanent_requires_review =>
          // true turns the 'permanent' effect into 'review'). Threatening an
          // automatic permanent ban on the SANCTIONED exit is what pushes a
          // helper to ghost instead, which is the behaviour this exit exists to
          // replace.
          text: helperCancelCallout(job.date_needed, job.start_time, Date.now(), priorStrikes),
        }}
        primaryLabel={cancelling ? "Cancelling…" : "Cancel job"}
        primaryTone="sienna"
        primaryDisabled={cancelling}
        onPrimary={() => void handleCancelBooking()}
        // Area 04 #30 (11-18): "Cancel" beside "Cancel job" read as two ways to cancel; the dismiss keeps the job.
        secondaryLabel="Keep job"
      />
      </>
      }
    />
  );
}
