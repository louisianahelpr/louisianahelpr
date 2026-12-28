import { useEffect, useState } from "react";
import { wordInLang } from "@/lib/i18n/inLang";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarX2, CheckCircle2, MapPin, MessageSquare, Truck } from "lucide-react";
import { toast } from "sonner";
import { confirmConsequential } from "@/lib/toastPolicy";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { report } from "@/lib/errorLogger";
import { hapticError, hapticLight, hapticSuccess } from "@/lib/haptics";
import { isNativePlatform } from "@/lib/nativeInit";
import { hasJobStarted } from "@/lib/dateUtils";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { arrivalVerdictMessage } from "@/lib/arrivalGate";
import { hasRequiredProof } from "@/lib/photoProofPolicy";
import { RELIABILITY_LADDER_SENTENCE } from "@/lib/reliabilityLadder";
import { usePermissionRationale } from "@/hooks/usePermissionRationale";
import { useCrewSlot } from "@/hooks/useCrewSlot";
import { useCrewPartApprovesAlone } from "@/hooks/useCrewPartApprovesAlone";
import {
  CrewActionError,
  confirmCrewSpot,
  crewApprovedAloneBy,
  crewBackoutClosesAt,
  crewBackoutNote,
  crewMemberMarkArrival,
  crewMemberMarkDone,
  crewMemberOnTheWay,
  crewMemberStep,
  crewMinutesUntilDone,
  crewOnTheWayLockNote,
  showCrewReport,
  withCrewSlotStamps,
  type CrewMemberStep,
} from "@/lib/crewLifecycle";
import { JobStepCard } from "@/components/job-card/JobStepCard";
import { IdentityPromptCard } from "@/components/identity/IdentityPromptCard";
import { needsIdentityCheck, useMyIdentityProfile } from "@/lib/identityCheck";
import { JobActionChip, JobStepPrimaryButton } from "@/components/job-card/JobActionRow";
import { JobStepRowSlot } from "@/components/job-card/jobStepRow";
import { JobCountdown } from "@/components/job-card/JobCountdown";
import { CountdownRows, jobStartTarget } from "@/components/job-card/CountdownRows";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { CrewRoster } from "./CrewRoster";
import { crewLeaveDescription } from "./crewLeaveCopy";
import { CREW_ACCEPT_COPY } from "./crewAcceptCopy";
import { AwardGateDialog } from "@/components/AwardGateDialog";
import { reasonFromMissing, type AcceptMissing } from "@/lib/awardGate";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { helperShareCount } from "@/lib/helperEarnings";
import { DirectionsButton } from "./DirectionsButton";
import { HelperPhotoAsk } from "./steps/HelperPhotoAsk";
import { JobStatusStrip } from "@/components/job-card/JobStatusStrip";
import { takeCrewFaceRequest } from "@/pages/jobs/jobPage/crewMemberFace";
import { helperStatusLine, withDisputeSettling } from "@/components/job-card/jobStatusLine";
import type { AppliedApp, Job } from "../../../components/job-card/activityConstants";
import { doneFloorNote } from "@/lib/doneFloor";
import { SosShareButton, SosShareSheet, sosOfferedForSlot } from "@/components/SosShareButton";

/**
 * The collapsed card's one status line for a crew member (Q1382): the shared
 * helperStatusLine, read off the job AS THIS MEMBER LIVES IT (their own roster
 * stamps in place of the job's, which belong to nobody on a crew). Without it
 * the strip kept saying "Confirm you'll be there" after the member confirmed.
 * Shares CrewMemberSection's query key, so it costs no extra request.
 */
export function CrewStatusStrip({
  app,
  job,
  userId,
  unsettledDisputeJobIds,
}: {
  app: AppliedApp;
  job: Job;
  userId: string;
  unsettledDisputeJobIds: Parameters<typeof withDisputeSettling>[1];
}) {
  const slot = useCrewSlot(app.job_id, userId, true);
  return (
    <JobStatusStrip
      line={helperStatusLine({ ...app, job: withDisputeSettling(withCrewSlotStamps(job, slot.data), unsettledDisputeJobIds) })}
    />
  );
}

/**
 * A CREW MEMBER'S LIVE CARD (Q1382).
 *
 * A crew has no lead (Q407): this member's confirm, on-the-way, arrival and
 * Done are stamped on THEIR roster row by the crew RPCs (src/lib/crewLifecycle.ts),
 * so the single-Helpr sections (OfferedActions / ConfirmedSection /
 * ActiveJobSection), which read and write the job's own scalar stamps, can
 * never move a crew job: accept_job_offer refuses `group_job_not_supported`,
 * and the job's stamps belong to nobody. This section replaces them for a
 * crew member while the job is live, on the same JobStepCard shell, one
 * primary at a time, in the same words as the single-Helpr flow where the
 * step is the same.
 *
 * The step is read off the member's own row (`crewMemberStep`), never off the
 * job: the job's status is a crew-wide aggregate.
 */
export function CrewMemberSection({
  app,
  job,
  userId,
  isExpanded,
  navigate,
  onOpenDispute,
}: {
  app: AppliedApp;
  job: Job;
  userId: string;
  isExpanded: boolean;
  navigate: (to: string) => void;
  /** FTU-0512: the same dispute dialog the single-Helpr card's "Report a problem" opens (AppliedJobCard onDispute). */
  onOpenDispute?: () => void;
}) {
  const queryClient = useQueryClient();
  const approvesAlone = useCrewPartApprovesAlone(job.created_at);
  const { request: requestPermission } = usePermissionRationale();
  // FTU-0743 (audit 12-03): Stripe Identity before heading out, said on the crew card ahead of time, as on a single job.
  const me = useMyIdentityProfile();
  const [busy, setBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  // JOB-257: the SOS sheet is owned here, not by the chip: the chip lives in the row's More panel, which unmounts.
  const [sosOpen, setSosOpen] = useState(false);
  // A Confirm recorded while payouts are not set up (pending_setup): the pop-up
  // takes them to Stripe, and the Confirm completes by itself after.
  const [setupMissing, setSetupMissing] = useState<AcceptMissing[] | null>(null);
  // Re-render every 30 s so the 30-minute floor's "Available in N min" counts
  // down and the Done button unlocks without a refresh.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const slotQuery = useCrewSlot(app.job_id, userId, true);

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });

  /** One fix for set-out and arrival. Null on any failure: both RPCs record
   *  the step without coordinates, and the arrival verdict says so. */
  const readFix = async (): Promise<{ lat: number; lng: number } | null> => {
    if (!isNativePlatform && !navigator.geolocation) return null;
    let fix: { lat: number; lng: number } | null = null;
    await requestPermission("location", async () => {
      if (isNativePlatform) {
        try {
          const { Geolocation } = await import("@capacitor/geolocation");
          const pos = await Geolocation.getCurrentPosition({ timeout: 15000, maximumAge: 30000 });
          fix = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        } catch {
          // Silent on purpose: denied or no fix. Both RPCs record the step
          // without coordinates, and the arrival verdict tells the member so.
        }
        return;
      }
      await new Promise<void>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            fix = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            resolve();
          },
          () => resolve(),
          { timeout: 15000, maximumAge: 30000 },
        );
      });
    });
    return fix;
  };

  // JOB-507 (audit 12-03): toast.success is silenced app-wide (applyToastPolicy), so the arrival verdict (the only
  // place a "turn Location on" note can show) and the Done result ("Waiting on 2 more") never appeared. Those two
  // go through confirmConsequential; the accept and on-the-way results stay quiet, since the card itself changes.
  const run = async (source: string, fallback: string, action: () => Promise<string | null>, shows = false) => {
    if (busy) return;
    setBusy(true);
    try {
      const message = await action();
      hapticSuccess();
      if (message) {
        if (shows) confirmConsequential(message);
        else toast.success(message);
      }
      await refresh();
    } catch (err) {
      hapticError();
      // A mapped refusal is the rule working: shown, not reported.
      const copy = err instanceof CrewActionError ? err.copy : null;
      if (!copy) {
        report(err instanceof CrewActionError ? err.original ?? err : err, {
          tags: { source: `CrewMemberSection.${source}` },
        });
      }
      toast.error(copy ?? fallback);
      void refresh();
    } finally {
      setBusy(false);
    }
  };

  const onConfirm = () =>
    run("confirm", CREW_ACCEPT_COPY.failed, async () => {
      const r = await confirmCrewSpot(app.job_id);
      if ("pendingMissing" in r) {
        setSetupMissing(r.pendingMissing);
        return null;
      }
      return CREW_ACCEPT_COPY.accepted;
    });
  const onSetOut = () =>
    run("onTheWay", "We couldn’t mark you on the way. Try again.", async () => {
      await crewMemberOnTheWay(app.job_id, await readFix());
      return "You're on your way.";
    });
  const onArrive = () =>
    run("arrival", "We couldn’t check you in. Try again.", async () => {
      const verdict = await crewMemberMarkArrival(app.job_id, await readFix());
      return arrivalVerdictMessage(verdict);
    }, true);
  const onDone = () =>
    run("markDone", "We couldn’t mark your part done. Try again.", async () => {
      const res = await crewMemberMarkDone(app.job_id);
      if (res.jobComplete) return "Your part is done, and so is the whole crew's.";
      return res.crewRemaining && res.crewRemaining > 0
        ? `Your part is done. Waiting on ${res.crewRemaining} more crew member${res.crewRemaining === 1 ? "" : "s"}.`
        : "Your part is done.";
    }, true);

  // helper_cancel_booking has a crew branch: it takes only this member off and
  // reopens the spot; a strike only for a member who had confirmed (Q706).
  const onCancel = async () => {
    if (busy) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("helper_cancel_booking", { p_job_id: app.job_id });
    setBusy(false);
    if (error) {
      hapticError();
      const copy = rpcErrorMessage("helper_cancel_booking", error);
      if (!copy) report(error, { tags: { source: "CrewMemberSection.cancel" } });
      toast.error(copy ?? "Couldn’t take you off this job. Try again.");
      return;
    }
    setCancelOpen(false);
    const action = (data as { action?: string } | null)?.action;
    if (action === "pending_ban_review" || action === "permanent_ban") {
      window.location.assign("/account-banned");
      return;
    }
    hapticError(); // leaving a crew is not a success moment
    toast.warning(
      action === "temp_ban"
        ? "You’re off this crew. Third strike: your account is suspended for 7 days."
        : action === "warning"
          ? "You’re off this crew. Final warning: one more strike is a 7-day suspension."
          : action && action !== "none"
            ? "You’re off this crew. This counts as a reliability strike."
            : "You’re off this crew.",
    );
    await refresh();
    navigate("/jobs");
  };

  const slot = slotQuery.data;
  // A3-33 (audit 11-01): the job page's button for this member's step ("I'm on my way", "I've arrived", "Mark my part
  // done", crewMemberFace) opens this card with a one-shot request; it runs here, behind the same gates as the button.
  useEffect(() => {
    if (!isExpanded || busy) return;
    const taken = takeCrewFaceRequest(app.job_id, slot, job);
    if (taken === "crew_confirm") void onConfirm();
    else if (taken === "crew_on_the_way") void onSetOut();
    else if (taken === "crew_arrived") void onArrive();
    else if (taken === "crew_done") void onDone();
    // The handlers are rebuilt each draw; the request is one-shot, so the slot and the expand are what matter.
  }, [isExpanded, slot, job.status, app.job_id]);
  if (slotQuery.isError) {
    return isExpanded ? (
      <div className="px-4 py-3 border-t border-border/30">
        <p className="text-ds-13 text-muted-foreground text-center">
          We couldn't load your spot on this crew. Refresh the page.
        </p>
        <ReportErrorScreen source="CrewMemberSection.slot" title="We couldn't load your spot on this crew." />
      </div>
    ) : null;
  }
  if (!slotQuery.isSuccess) return null;
  if (!slot) {
    return isExpanded ? (
      <div className="px-4 py-3 border-t border-border/30">
        <p className="text-ds-13 text-muted-foreground text-center">You're no longer on this job's crew.</p>
      </div>
    ) : null;
  }

  const step: CrewMemberStep = crewMemberStep(slot, job.status);
  // Confirming is a decision with a deadline, like an offer: it stays on the
  // collapsed card (OfferedActions does the same). Everything else is behind
  // the expand, as on every Jobs card.
  if (!isExpanded && step !== "confirm") return null;
  // JWO-23: while a report is open (DisputedSection has the rest of the card) only someone still at work has a step here.
  const held = job.status === "disputed";
  if (held && (step === "done" || step === "confirm")) return null;

  const startPassed = hasJobStarted(job.date_needed, job.start_time);
  const proofOk = hasRequiredProof(
    job as { require_photo_proof?: boolean | null },
    slot.proof_before_urls,
    slot.proof_after_urls,
  );
  const minutesLeft = crewMinutesUntilDone(slot);
  // The canonical group gate (helperShareCount), floored at 2: a crew is never one.
  const crewSize = Math.max(2, helperShareCount(job));

  // The same window helper_cancel_booking's crew branch admits: THIS member has not set out
  // (JOB-498, 20261206175918: judged on their own slot, so a crewmate's "I'm on my way", which moves the job to
  // in_progress, no longer locks them in).
  // JOB-505 (owner 2026-12-22): a member who took their spot can leave until 2 hours before the start; a spot not
  // answered yet can be turned down until the start.
  const confirmedMember = step === "waiting_for_crew" || step === "set_out";
  const backoutClosesAt = crewBackoutClosesAt(job);
  const canCancel =
    (confirmedMember ? !backoutClosesAt || Date.now() < backoutClosesAt.getTime() : !startPassed) &&
    (job.status === "open" || job.status === "accepted" || job.status === "in_progress") &&
    (step === "confirm" || step === "waiting_for_crew" || step === "set_out");
  // JOB-498: "I'm on my way" is greyed until 2 hours before the start (the server refuses earlier), with when it
  // turns on, as on a single job.
  const onTheWayLock = step === "set_out" ? crewOnTheWayLockNote(job) : null;

  // Said until the start: when the way out closes, then that it has.
  const leaveNote = confirmedMember && !startPassed ? crewBackoutNote(job) : null;

  const messageChip = (
    <JobActionChip
      key="message"
      icon={MessageSquare}
      label={wordInLang("jw.message", "Message")}
      ariaLabel={wordInLang("jw.messageAria", "Message the person who posted this job")}
      tone="message"
      onClick={() => navigate(job.customer_id ? `/messages?jobId=${app.job_id}&userId=${job.customer_id}` : "/messages")}
    />
  );
  const cancelChip = canCancel ? (
    <JobActionChip
      key="cancel"
      icon={CalendarX2}
      label={step === "confirm" ? "Can't make it" : wordInLang("jw.crewLeave", "Leave crew")}
      ariaLabel="Leave this crew? See what happens if you leave now"
      tone="danger"
      onClick={() => setCancelOpen(true)}
    />
  ) : null;

  const primary =
    step === "confirm" ? (
      <JobStepPrimaryButton icon={CheckCircle2} label={busy ? "Saving…" : CREW_ACCEPT_COPY.button} onClick={onConfirm} disabled={busy} />
    ) : step === "set_out" ? (
      <JobStepPrimaryButton icon={Truck} label={busy ? "Saving…" : "I'm on my way"} onClick={onSetOut} disabled={busy || !!onTheWayLock} />
    ) : step === "arrive" ? (
      <JobStepPrimaryButton icon={MapPin} label={busy ? "Saving…" : "I've arrived"} onClick={onArrive} disabled={busy} />
    ) : step === "finish" && proofOk ? (
      <JobStepPrimaryButton
        icon={CheckCircle2}
        label={busy ? "Saving…" : "Mark my part done"}
        onClick={onDone}
        disabled={busy || minutesLeft > 0}
      />
    ) : step === "done" ? (
      <JobStepPrimaryButton icon={CheckCircle2} label="Part done" onClick={() => {}} disabled tone="done" />
    ) : null;

  const approvedAloneBy = approvesAlone ? crewApprovedAloneBy(slot, job) : null;
  const STATUS: Record<CrewMemberStep, string> = {
    confirm: CREW_ACCEPT_COPY.hint,
    waiting_for_crew: CREW_ACCEPT_COPY.onCrewWaiting,
    set_out: CREW_ACCEPT_COPY.onCrewSetOut,
    arrive: "You're on your way. Tap I've arrived when you get there.",
    awaiting_poster:
      `You're checked in. The person who posted this job now taps "Confirm they've arrived" for you, then you can finish your part.`,
    finish: proofOk
      ? "You're working. Mark your part done when you finish."
      : "You're working. Add before and after photos of your part, then mark it done.",
    done: job.helper_completed_at
      ? "Every part is done. The person who posted this job approves it next."
      // A3-33 (audit 11-01): each member is confirmed and paid on their own (JOBS-3), not when the whole crew finishes.
      : slot.poster_confirmed_completion_at
        ? "Your work is confirmed. Your pay goes out on its own."
        : approvedAloneBy
          // JOB-508: an early finisher never waits on the rest of the crew, or on a tap that doesn't come.
          ? wordInLang("jw.crewDoneBy", `Your part is done. The person who posted this job confirms your work next. If they don't by ${approvedAloneBy}, it's approved on its own.`, { when: approvedAloneBy })
          : wordInLang("jw.crewDoneWait", "Your part is done. The person who posted this job confirms your work next."),
  };

  // Chip order as the single-Helpr rows (OnSiteStep, RevisionStep): Report a problem first ("all the way on the left"),
  // then SOS, and the photo capture chip LAST, beside the primary (owner, 2026-09-19; jobStepRowChipPins).
  const actions = [
    // FTU-0512 (audit 12-03): the single-Helpr card's Report a problem (ActiveJobSection showReport), in More, from
    // this member's "I'm on my way" until their work is confirmed. Never on a job already disputed or done.
    showCrewReport(step, slot, job) && onOpenDispute ? (
      <JobActionChip
        key="report"
        icon={AlertTriangle}
        label={wordInLang("jw.crewReport", "Report a problem")}
        ariaLabel={wordInLang("jw.crewReportAria", "Report a problem. Open a dispute about this job")}
        tone="danger"
        onClick={() => {
          hapticLight();
          onOpenDispute();
        }}
      />
    ) : null,
    // JOB-257: the same SOS as a single job's card, in More, read off this member's own row (the job's stamps
    // belong to nobody on a crew): on the way or on site, until their part or the job is done.
    sosOfferedForSlot(slot, job) ? <SosShareButton key="sos" onOpen={() => setSosOpen(true)} /> : null,
    step !== "finish" && step !== "done" && step !== "awaiting_poster" ? (
      <DirectionsButton key="directions" location={job.location} />
    ) : null,
    messageChip,
    cancelChip,
    step === "awaiting_poster" || step === "finish" ? (
      <HelperPhotoAsk key="photo" jobId={app.job_id} job={job} step={step === "finish" ? "working" : "on_site"} />
    ) : null,
  ];

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <JobStepCard
        side="helper"
        step={`crew_${step}`}
        header={
          <div className="space-y-1">
            <h3
              className="font-display font-bold leading-tight text-headline-card"
              style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
            >
              Your part of a crew of {crewSize}
            </h3>
            <p className="text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.85)" }} data-crew-step={step}>
              {STATUS[step]}
            </p>
            {held && (
              <p className="text-ds-13 text-muted-foreground" data-crew-held="">
                {wordInLang("jw.crewHeldFinish", "A problem was reported on this job, and our team is deciding. You can still finish your part. Pay is on hold until then.")}
              </p>
            )}
            {step !== "confirm" && userId && <CrewRoster jobId={app.job_id} userId={userId} />}
          </div>
        }
        notice={
          step === "set_out" || step === "waiting_for_crew" || step === "confirm" ? (
            <>
              {(step === "set_out" || step === "waiting_for_crew") && needsIdentityCheck(me) ? (
                <IdentityPromptCard compact reason="start" idvStatus={me?.idv_status} />
              ) : null}
              {step === "confirm" && slot.response_deadline ? (
                // JOB-504 (audit 12-03): the spot's own answer-by, the same two-clock panel a single offer shows. Before
                // this the card said only "Job starts in", and expire_unanswered_offers closed the spot with no warning.
                <CountdownRows
                  variant="box"
                  clocks={[
                    { id: "answer", at: slot.response_deadline, text: wordInLang("jw.crewSpotLeft", "left to accept"), expiredText: wordInLang("jw.crewSpotExpired", "Spot expired") },
                    { id: "start", at: jobStartTarget(job.date_needed, job.start_time), text: wordInLang("jw.crewSpotStart", "until the job starts"), expiredText: wordInLang("jw.crewSpotStarted", "The job has started") },
                  ]}
                  note={wordInLang("jw.crewSpotNote", "If you don't accept in time, your spot goes to someone else. No strike.")}
                />
              ) : (
                <JobCountdown dateNeeded={job.date_needed} startTime={job.start_time} label="Job starts in" />
              )}
              {onTheWayLock && (
                <JobStepRowSlot slot="note">
                  <p className="font-sans text-center text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-crew-on-the-way-lock="">
                    {onTheWayLock}
                  </p>
                </JobStepRowSlot>
              )}
              {leaveNote && (
                <JobStepRowSlot slot="note">
                  <p className="font-sans text-center text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-crew-leave-note="">
                    {leaveNote}
                  </p>
                </JobStepRowSlot>
              )}
            </>
          ) : step === "awaiting_poster" || (step === "finish" && !proofOk) ? (
            // FTU-0537: the owed photo is the row's primary ("Take before photo" / "Take after photo"), not a chip in More.
            <HelperPhotoAsk jobId={app.job_id} job={job} step={step === "finish" ? "working" : "on_site"} mode="primary" />
          ) : step === "finish" && proofOk && minutesLeft > 0 ? (
            <JobStepRowSlot slot="note">
              <p className="font-sans text-center text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                {doneFloorNote(minutesLeft, true)}
              </p>
            </JobStepRowSlot>
          ) : null
        }
        primary={primary}
        soloChipKey="message"
        actions={actions}
        dialogs={
          <>
          <SosShareSheet jobId={app.job_id} open={sosOpen} onOpenChange={setSosOpen} />
          <AwardGateDialog
            open={setupMissing !== null}
            onOpenChange={(o) => {
              if (!o) setSetupMissing(null);
            }}
            reason={reasonFromMissing(setupMissing ?? []) ?? "helper_payout_setup_incomplete"}
            pendingMissing={setupMissing}
          />
          <BrandConfirmDialog
            open={cancelOpen}
            onOpenChange={setCancelOpen}
            title={step === "confirm" ? "Turn down this spot?" : "Leave this crew?"}
            description={crewLeaveDescription(job, step === "confirm")}
            callout={
              step === "confirm"
                ? undefined
                : {
                    icon: CalendarX2,
                    text: `${CREW_ACCEPT_COPY.lateLeaveStrike} — ${RELIABILITY_LADDER_SENTENCE}.`,
                  }
            }
            primaryLabel={busy ? "Leaving…" : step === "confirm" ? "Turn down" : "Leave crew"}
            primaryTone="sienna"
            primaryDisabled={busy}
            onPrimary={() => void onCancel()}
            secondaryLabel={step === "confirm" ? "Cancel" : wordInLang("jw.crewStay", "Stay on crew")}
          />
          </>
        }
      />
    </div>
  );
}
