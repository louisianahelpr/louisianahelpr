import { useEffect, useState } from "react";
import { doneFloorStart } from "@/lib/doneFloor";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { rpcErrorCode, rpcErrorMessage } from "@/lib/lifecycleErrors";
import { supabase } from "@/integrations/supabase/client";
import { JobActionChip } from "@/components/job-card/JobActionRow";
import { MessageSquare, CalendarX2, AlertTriangle } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import { toast } from "sonner";
import { hapticError, hapticLight } from "@/lib/haptics";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { MarkFixDoneConfirm } from "@/components/jobs/MarkFixDoneConfirm";
import { Textarea } from "@/components/ui/textarea";
import { RELIABILITY_LADDER_SENTENCE } from "@/lib/reliabilityLadder";
import { hasRequiredProof } from "@/lib/photoProofPolicy";
import { report } from "@/lib/errorLogger";
import type { TrackingData } from "@/components/JobTracking";
import { helperProgress } from "./steps/helperProgress";
import { HelperTrackerPanel } from "./HelperTrackerPanel";
import { SosShareButton, SosShareSheet, sosOffered } from "@/components/SosShareButton";
import { deriveHelperStep, type HelperStepProps } from "./steps/stepContract";
import { EnRouteStep } from "./steps/EnRouteStep";
import { OnSiteStep } from "./steps/OnSiteStep";
import { WorkingStep } from "./steps/WorkingStep";
import { SubmittedStep } from "./steps/SubmittedStep";
import { RevisionStep } from "./steps/RevisionStep";
import type { AppliedApp, Job } from "../../../components/job-card/activityConstants";
import { beforePhotoIsThePrimary } from "@/components/job-card/primaryPhotoAsk";
import { useContinueDay } from "@/hooks/useContinueDays";
import { continueDayOwesAfterPhoto } from "@/lib/continueDayCardWords";

/** The floor a job has to sit above before its payout can be requested. Same
 *  30 minutes JobTracking's Done gate and completeJob's re-check enforce. */
const MIN_WORK_MS = 30 * 60 * 1000;

interface ActiveJobSectionProps {
  app: AppliedApp;
  job: Job & { revision_note?: string | null };
  status: string;
  userId: string;
  initialTracking?: TrackingData | null;
  completingJobId: string | null;
  onComplete: (jobId: string) => void;
  onResolveRevision: (jobId: string) => void;
  /** Opens the existing helper-side DisputeDialog (ActivityDialogs' `disputeJob`
   *  state). Optional so a caller that has no dispute wiring simply gets no
   *  Report a Problem link rather than a dead control. */
  onOpenDispute?: () => void;
  navigate: (to: string) => void;
}

/**
 * The helper's live job card — CONTAINER ONLY.
 *
 * Owner, 2026-09-11: "there should not be so many different variations, each
 * step should be its own component." This file used to be 640 lines in which
 * every state was a conditional against every other, which is how the card
 * ended up with six layouts: three different action-row widths, an ask from the
 * wrong step rendering beside a payout request, and an escape that was a chip
 * in some states and an underlined link in others.
 *
 * What lives here now is only what OUTLIVES a step — the abort dialog and its
 * RPC, the payout-unlock timer, the poster's instant-release flag, and the
 * derivation of which step we are on. The shared controls (tracker, Message,
 * the Cancel job chip, the Report a Problem chip) are built ONCE here and handed down, so a
 * step cannot restyle them. Everything visible is a step component rendering
 * through the shared {@link JobStepCard} shell.
 */
export function ActiveJobSection({
  app,
  job,
  status,
  userId,
  initialTracking,
  completingJobId,
  onComplete,
  onResolveRevision,
  onOpenDispute,
  navigate,
}: ActiveJobSectionProps) {
  const [resolving, setResolving] = useState(false);
  /** Reported up by HelperRevisionCard from the `job_revisions` row it reads.
   *  "Mark fixed" may not exist before it is true — owner, 2026-09-11. */
  const [revisionAccepted, setRevisionAccepted] = useState(false);

  // ── THE 30-MINUTE WINDOW HAS TO ELAPSE ON SCREEN ──
  //
  // "Available in 25 min" was computed from Date.now() at render time on a
  // component with no timer of any kind, so a helper who opened /jobs at
  // minute 5 watched a frozen number on a disabled button until they navigated
  // away and came back. The unlock moment is a fixed point in time, so compute
  // it once and re-render on it — and only while the gate is actually closed.
  const payoutUnlocksAt = (() => {
    // The floor measures from the Helpr's own arrival (doneFloorStart, the
    // server's LEAST): neither a ghosting poster nor a late "Confirm they're
    // working" can hold or restart the clock (audit 2026-10-28 F12).
    const workingStart = doneFloorStart(job.poster_confirmed_working_at, job.helper_arrived_at);
    return workingStart ? new Date(workingStart).getTime() + MIN_WORK_MS : null;
  })();
  const [now, setNow] = useState(() => Date.now());
  const payoutGateClosed =
    !job.helper_completed_at &&
    !!job.helper_arrived_at &&
    payoutUnlocksAt != null &&
    now < payoutUnlocksAt;
  useEffect(() => {
    if (!payoutGateClosed || payoutUnlocksAt == null) return;
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    // AUD31-78: also wake AT the unlock, or "Available in 1 min" outlives the button turning on by up to a minute.
    const atUnlock = setTimeout(() => setNow(Date.now()), Math.max(0, payoutUnlocksAt - Date.now()) + 50);
    return () => { clearInterval(interval); clearTimeout(atUnlock); };
  }, [payoutGateClosed, payoutUnlocksAt]);

  // ── The sanctioned exit, and the point at which it stops being offered ──
  //
  // Owner, 2026-08-30: "can't finish should not be an option." Taken literally
  // that strands the state machine, so the exit is not deleted, it is BOUNDED.
  // Owner, 2026-09-14 (VN-18) narrowed the bound and renamed it "Cancel job":
  //
  //   accepted / confirmed (before "I'm on my way") → Cancel job is offered
  //   on the way / arrived / working / after        → no back-out at all
  //
  // `deriveCurrentStatusIdx` is the same derivation the step rail is drawn
  // from, so the chip and the rail can never disagree about where the job is.
  // It is also what picks the step component below — one derivation, not two.
  // helperProgress (steps/helperProgress.ts) is the same derivation the
  // collapsed line reads, so the card's two halves name one step.
  const { workUnderway, hasArrived, onTheWay, hasConfirmed } = helperProgress(job, initialTracking?.status);
  // Owner 11-08: on a SET continue day the done asks for an after photo from that day first (the server marks one without it).
  // Read only when it can change the answer: a job under way with its photos already on file.
  const owesNewDayAfter = continueDayOwesAfterPhoto(
    useContinueDay(job.id, job.status === "in_progress" && hasRequiredProof(job, job.proof_before_urls, job.proof_after_urls)),
    job.require_photo_proof,
  );

  // Server owns every part of this decision (helper_abort_job, migration
  // 20260825190000): which settlement path the job takes, and what the strike
  // costs. The client only states it truthfully before the tap.
  const queryClient = useQueryClient();
  const [abortOpen, setAbortOpen] = useState(false);
  // The SOS sheet lives HERE, not in its chip: the chip sits inside the row's
  // `More` panel, which unmounts when it closes (see SosShareButton).
  const [sosOpen, setSosOpen] = useState(false);
  const [abortReason, setAbortReason] = useState("");
  // The 5-character floor the Cancel job button waits on (the client's own); the hint under the box names it (#117).
  const abortReasonShort = abortReason.trim().length < 5;
  const [aborting, setAborting] = useState(false);
  const [aborted, setAborted] = useState<"reopened" | "disputed" | null>(null);

  // Same predicate the RPC uses to pick its branch, so the money sentence in
  // the dialog is the one that will actually happen. If these ever drift the
  // SERVER wins — this is copy, not control flow.
  const abortWorkStarted =
    !!job.helper_arrived_at ||
    !!job.helper_completed_at ||
    (job.proof_before_urls?.length ?? 0) > 0 ||
    (job.proof_after_urls?.length ?? 0) > 0;

  const handleAbort = async () => {
    if (aborting) return; // double-fire guard: the dialog stays open on tap
    setAborting(true);
    const { data, error } = await supabase.rpc("helper_abort_job", {
      p_job_id: app.job_id,
      p_reason: abortReason.trim(),
    });
    setAborting(false);
    if (error) {
      hapticError();
      report(error, { tags: { source: "ActiveJobSection.helperAbortJob" } });
      const fallback = "We couldn’t send that. Check your connection and try again.";
      const code = await rpcErrorCode("helper_abort_job", error); // waits for the words, so `copy` below has them
      const copy = rpcErrorMessage("helper_abort_job", error) ?? fallback;
      if (code === "job_already_completed" || code === "job_not_found" || code === "not_authorized") {
        // The job moved on under this card (marked complete a moment ago,
        // removed, or no longer this person's). Retrying can only fail again,
        // so close the dialog and re-read the job instead of offering one.
        setAbortOpen(false);
        toast.error(copy);
        void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
        return;
      }
      if (code === "dispute_needs_description") {
        toast.error(copy);
        return; // dialog stays open with the reason, so it can be expanded
      }
      toast.error(copy, { action: { label: "Retry", onClick: () => void handleAbort() } });
      return; // dialog stays open, reason preserved, primary re-enabled
    }
    hapticError(); // a strike is never a success moment
    const result = data as { action?: string; outcome?: string } | null;
    if (result?.action === "pending_ban_review" || result?.action === "permanent_ban") {
      // Fourth strike — as of 20260829010000 a REVERSIBLE 7-day restriction
      // pending admin review, not an automatic permanent ban. Mirror the
      // decline / cancel-booking paths: hard-load so the restricted session is
      // torn down rather than left live behind the list.
      window.location.assign("/account-banned");
      return;
    }
    const outcome = result?.outcome === "disputed" ? "disputed" : "reopened";
    setAborted(outcome);
    setAbortOpen(false);
    toast.warning(
      result?.action === "temp_ban"
        ? "We told the person who posted this job. Third strike: your account is suspended for 7 days."
        : result?.action === "warning"
          ? "We told the person who posted this job. Final warning. One more strike is a 7-day suspension."
          : outcome === "disputed"
            ? "We told the person who posted this job. Our team will review what you’re owed."
            : "We told the person who posted this job, and they’ll get every cent back if they don’t hire someone else. This counts as a reliability strike.",
    );
  };

  // Does THIS poster release instantly? Read once the banner could show;
  // false on any error — the 24h countdown is the safe default, instant is
  // only ever a nicer message.
  const { data: posterInstantRelease = false } = useQuery({
    queryKey: ["poster-instant-release", job.customer_id],
    enabled: !!job.helper_completed_at && !job.poster_completed_at && !!job.customer_id,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("auto_release_on_complete")
        .eq("user_id", job.customer_id as string)
        .maybeSingle();
      // False stays the safe default (the 24h countdown renders), but the
      // failure must be observable — dropping it made a broken read look
      // exactly like "this poster doesn't auto-release".
      if (error) report(error, { severity: "warning", tags: { source: "ActiveJobSection.posterInstantRelease" } });
      return !!data?.auto_release_on_complete;
    },
  });

  // JOBS-24: the card's button opens the confirm; this runs from its yes.
  const [fixAsk, setFixAsk] = useState(false);
  const sendFixDone = async () => {
    setResolving(true);
    try {
      await onResolveRevision(app.job_id);
    } finally {
      setResolving(false);
    }
  };

  // ── The controls every step shares, built exactly once ──
  const showExit = !aborted && hasConfirmed && !onTheWay;
  // Report a Problem: from On the way onward — exactly where Cancel job is gone
  // — so removing that control never removes the PATH. Never on a job already
  // in dispute (no double-file) and never once the job is done (owner,
  // 2026-09-14, VN-28: no report once done).
  // JOB-463: an OPEN dispute hides it, not disputed_at (a withdraw keeps that
  // stamp, and the withdraw dialog promises "You can file again").
  const showReport =
    !aborted &&
    onTheWay &&
    !!onOpenDispute &&
    !job.has_active_dispute &&
    job.status !== "disputed" &&
    job.status !== "completed" &&
    !job.poster_completed_at;

  const shared: HelperStepProps = {
    app,
    job,
    userId,
    initialTracking,
    // The SAME merged panel the scheduled card uses, so the tracker is one box
    // on both cards rather than two different ones.
    tracker: <HelperTrackerPanel app={app} job={job} userId={userId} initialTracking={initialTracking} />,
    messageChip: (
      <JobActionChip
        key="message"
        icon={MessageSquare}
        label={wordInLang("jw.message", "Message")}
        ariaLabel={wordInLang("jw.messageAria", "Message the person who posted this job")}
        tone="message"
        onClick={() => navigate(job.customer_id ? `/messages?jobId=${app.job_id}&userId=${job.customer_id}` : "/messages")}
      />
    ),
    exitChip: showExit ? (
      <JobActionChip
        key="exit"
        icon={CalendarX2}
        label={wordInLang("jw.cancelJob", "Cancel job")}
        ariaLabel={wordInLang("jw.cancelJobAria", "Cancel this job? See what happens if you cancel now")}
        tone="danger"
        onClick={() => setAbortOpen(true)}
      />
    ) : null,
    // ── REPORT A PROBLEM, BESIDE MESSAGE ──
    // Owner, 2026-09-11: "report a problem add it only where necessary." It
    // appears at exactly the complement of the Cancel job chip — removing a
    // CONTROL must not remove the PATH. Owner, 2026-09-14 (VN-19) reversed the
    // earlier "quiet link below the row" ruling: it is a danger-tone chip IN
    // the action row, beside Message. Same destination (the dispute dialog).
    reportChip: showReport ? (
      <JobActionChip
        key="report"
        icon={AlertTriangle}
        label="Report a problem"
        ariaLabel="Report a problem — open a dispute about this job"
        tone="danger"
        onClick={() => {
          hapticLight();
          onOpenDispute?.();
        }}
      />
    ) : null,
    sosChip: sosOffered(job) ? <SosShareButton key="sos" onOpen={() => setSosOpen(true)} /> : null,
    abortedNotice: aborted ? (
      <p className="font-sans text-center text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {aborted === "disputed"
          ? "You’ve cancelled this job and told the person who posted this job. Our team is reviewing what you’re owed — the payment is held safely until then."
          : "You’ve cancelled this job and told the person who posted this job. The job is open to other Helprs again."}
      </p>
    ) : null,
  };

  const payout = {
    // ONE shared proof rule (photoProofPolicy) — the same predicate
    // JobTracking's Done step and completeJob's re-check enforce.
    hasPhotos:
      !job.helper_completed_at &&
      !!job.helper_arrived_at &&
      hasRequiredProof(job, job.proof_before_urls, job.proof_after_urls) &&
      !owesNewDayAfter,
    busy: completingJobId === app.job_id,
    // `now`, not `Date.now()` — the state the minute timer drives, which is
    // what makes the button re-enable itself while the helper is looking at it.
    tooEarly: payoutUnlocksAt != null && now < payoutUnlocksAt,
    minutesLeft: payoutUnlocksAt != null ? Math.ceil((payoutUnlocksAt - now) / 60000) : 0,
    onComplete: () => onComplete(app.job_id),
  };

  const step = deriveHelperStep({
    status,
    helperCompletedAt: job.helper_completed_at,
    // An owed before photo keeps the open card on the on-site step (its primary is that photo), as the card's line
    // and the bar say (jobStatusLine arrivedWait): nobody starts or finishes without it. trackerKeepsThePhotos.
    workUnderway: workUnderway && !beforePhotoIsThePrimary(job),
    hasArrived,
  });

  const body = (() => {
    switch (step) {
      case "revision":
        return (
          <RevisionStep
            {...shared}
            revisionAccepted={revisionAccepted}
            onRevisionAcceptedChange={setRevisionAccepted}
            resolving={resolving}
            onMarkFixed={() => setFixAsk(true)}
          />
        );
      case "submitted":
        return <SubmittedStep {...shared} posterInstantRelease={posterInstantRelease} />;
      case "working":
        return <WorkingStep {...shared} payout={payout} />;
      case "on_site":
        return <OnSiteStep {...shared} payout={payout} />;
      default:
        return <EnRouteStep {...shared} />;
    }
  })();

  return (
    <>
      {body}
      <SosShareSheet jobId={job.id} open={sosOpen} onOpenChange={setSosOpen} />
      <MarkFixDoneConfirm open={fixAsk} onOpenChange={setFixAsk} posterFirst={app.posterName?.trim().split(/\s+/)[0] || null} busy={resolving} onConfirm={() => void sendFixDone()} />
      <BrandConfirmDialog
        open={abortOpen}
        onOpenChange={(next) => { if (!aborting) setAbortOpen(next); }}
        title="Cancel this job?"
        // FTU-0532: the old callout said telling us "costs exactly the same as going quiet", which read as no reason
        // to cancel here. Same shape as the pre-start dialog now: a description, the strike callout, a reason box.
        description={wordInLang("jw.cx.midJobDescription", `We tell the person who posted "${job.title}" right away.`, { title: job.title })}
        callout={{
          icon: CalendarX2,
          text: wordInLang(
            "jw.cx.midJobCallout",
            `Cancelling now counts as a reliability strike: ${RELIABILITY_LADDER_SENTENCE}. Please cancel here instead of not showing up. The person who posted it hears right away and can find someone else.`,
            { ladder: wordInLang("jw.cx.reliabilityLadder", RELIABILITY_LADDER_SENTENCE) },
          ),
        }}
        primaryLabel={aborting ? "Sending…" : "Cancel job"}
        primaryTone="sienna"
        primaryHaptic="warning"
        primaryDisabled={aborting || abortReasonShort}
        onPrimary={(e) => { e.preventDefault(); void handleAbort(); }}
        // Area 04 #30 (11-18): "Cancel" beside "Cancel job" read as two ways to cancel; the dismiss keeps the job.
        secondaryLabel="Keep job"
      >
        <div className="space-y-2.5">
          {/* The money outcome, stated plainly, before the tap. */}
          <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood))" }}>
            {abortWorkStarted
              ? "You’ve already started, so we won’t decide who’s owed what on our own. Their payment is held safely and our team reviews it — you may still be paid for the part you did."
              // JOB-408 (owner Q6 A): this exit shows only once the job is under way, past its start, so nobody new can be
              // hired in time; helper_abort_job stamps the no-show marker and the poster gets every cent back.
              : "You never started, so the person who posted it gets every cent back, fees included, if they don't hire someone else."}
          </p>
          <label htmlFor={`abort-reason-${app.job_id}`} className="block text-ds-11 font-medium text-foreground">
            What happened? The person who posted this job sees this.
          </label>
          <Textarea
            id={`abort-reason-${app.job_id}`}
            value={abortReason}
            onChange={(e) => setAbortReason(e.target.value)}
            maxLength={1000}
            rows={3}
            disabled={aborting}
            placeholder="My van broke down and I can’t get back out there today."
            aria-describedby={abortReasonShort ? `abort-reason-hint-${app.job_id}` : undefined}
          />
          {/* Jobs polish #117 (12-02): "Cancel job" stayed grey until 5 characters with nothing saying why, so it
              looked broken. The hint shows while the button is off for that reason and goes once it turns on.
              Guard: src/test/helprCancelReasonHint.test.tsx. */}
          {abortReasonShort && (
            <p id={`abort-reason-hint-${app.job_id}`} data-abort-reason-hint="" className="font-sans text-ds-11 text-muted-foreground">
              {wordInLang("jw.cancelReasonHint", "Write a short reason to cancel.")}
            </p>
          )}
        </div>
      </BrandConfirmDialog>
    </>
  );
}
