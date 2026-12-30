/**
 * THE POSTER'S ACTIONS, ON THE JOB PAGE (owner 2026-10-31, LEAD-JOBPAGE-LAYOUT): the step needed now is the big
 * button, and what the Manage job card offered (message, change the date or time, cancel) sits under it as
 * secondary buttons. "Confirm it's still on" opens its confirm sheet HERE (JobConfirmation's own dialog, write and
 * gates), and a poster with no step due gets the next useful thing ("Message Yusef", "Post this job again"),
 * never a generic "Manage job".
 *
 * The money and card steps run HERE too (owner 2026-10-31, the money half): "Approve and release", "Cancel job",
 * "Edit job" and "More options" call usePosterPageFlows, which mounts the Posted card's OWN handlers, dialogs and
 * step controls on this page (createLifecycleHandlers, ActivityDialogs, PostedJobActions). No new money code: the
 * release is still create-payment's, the cancel still the CancellationDialog's fee quote and refund.
 *
 * Guard: src/pages/jobs/jobPage/JobPage.test.tsx ("the poster acts on the job page").
 */
import { useBoostLabel } from "@/hooks/useBoostQuote";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { JobPageActionRow, type RowAction } from "./JobPageActionRow";
import { JobConfirmation } from "@/components/JobConfirmation";
import { ChangeJobSheet } from "@/components/schedule/ChangeJobSheet";
import { scheduleChangeAllowed, type SeriesCardJob } from "@/components/series/scheduleChangeAllowed";
import { fetchSellerCard } from "@/lib/declutter/api";
import { useJobRescheduled } from "@/hooks/useJobRescheduled";
import { t, t as tr } from "@/lib/i18n/language";
import "@/lib/i18n/enJobs";
import { useAgeGate } from "@/hooks/useAgeGate";
import "@/lib/i18n/enJobPoster";
import { jobIsUnfundedDraft } from "@/components/job-card/activityFilters";
import { useWithdrawOffer } from "./useWithdrawOffer";
import { useThreadClosed } from "./useThreadClosed";
import type { JobPageRow } from "./useJobPage";
import type { PosterPageFlows } from "./usePosterPageFlows";
import { hiringClosed } from "@/lib/offerDeadline";

/** `plain`: the step leads but is drawn outlined, never olive (audit 11-21, G15: "Report no-show" is a negative action). */
export type PagePrimary = { label: string; go: () => void; disabled?: boolean; plain?: boolean };

/** The statuses a poster may still cancel from (the card's own check refuses one the Helpr already set off on). */
const CANCELLABLE = new Set(["open", "accepted"]);
/** A hired Helpr to talk to: booked, under way, being fixed, or done. */
export const HAS_HELPR: ReadonlySet<string> = new Set(["accepted", "in_progress", "revision_requested", "completed", "disputed"]);
/** Statuses whose card carries steps this page does not draw yet (no-show, dispute, revision, tip and review). */
const MORE_ON_CARD = new Set(["in_progress", "revision_requested", "completed", "disputed"]);

export function usePosterPageActions({
  job,
  userId,
  enabled,
  posterWait,
  open,
  pending,
  total = 0,
  onChanged,
  flows,
  refundOpen = false,
}: {
  job: JobPageRow | null | undefined;
  userId: string;
  /** False for anyone but the poster: no read, no buttons. */
  enabled: boolean;
  /** posterStatusLine(job).id: what the poster is waiting on ("confirm_still_on", "approve", ...). */
  posterWait: string | null;
  open: boolean;
  pending: number;
  /** FTU-1713: every application ever, answered ones too: Boost is offered only while it is 0. */
  total?: number;
  /** Re-read the page after a write here (the confirm). */
  onChanged: () => void;
  /** The Posted card's own flows, mounted on this page (usePosterPageFlows). */
  flows: PosterPageFlows;
  /** Q2694: a refund request on this job still waits for the Helpr's answer (its panel's line is the next step). */
  refundOpen?: boolean;
}): {
  /** The step due now, or Message when none is (the page's lead without an override). */
  primary: PagePrimary | null;
  /** The one row of buttons; `override` is the page's own step (Confirm they've arrived), null for none. */
  row: (override?: PagePrimary | null, moreExtras?: RowAction[], opts?: { noCardSteps?: boolean; menuHost?: HTMLElement | null }) => React.ReactNode;
  /** The hidden card (its flows and dialogs). */
  panel: React.ReactNode;
  dialogs: React.ReactNode;
  edit: () => void;
  /**
   * A3-8 (audit 11-01): at the approve step, "Something's not right" as a visible text button under the pair (the
   * pair stays Message | Approve, owner 12:49 PM); it opens the approve sheet at the fix form. Null at other steps.
   */
  notRight: (() => void) | null;
} {
  const navigate = useNavigate();
  const helperId = enabled ? job?.helper_id ?? null : null;
  // "Yusef" from the Helpr's card, the read PostedBy already shares (seller-card key).
  const helperCard = useQuery({ queryKey: ["declutter", "seller-card", helperId], queryFn: () => fetchSellerCard(helperId!), enabled: !!helperId });
  const helperFull = (helperCard.data?.name ?? "").trim();
  const helperFirst = helperFull.split(/\s+/)[0] || null;
  const rescheduled = useJobRescheduled(job?.id ?? "", enabled && job?.status === "accepted");
  // Each tap remounts the confirm, so "Not now" then a second tap opens it again.
  const [confirmAsk, setConfirmAsk] = useState(0);
  const [changeOpen, setChangeOpen] = useState(false);
  // Q1586(c): "Post this job again" opens /post-job, so under 18 it explains instead (as Posted's own Repost).
  const { gate: ageGate } = useAgeGate();
  // Q2604 (JA-49): an offer out can be taken back without cancelling the job (useWithdrawOffer).
  const withdrawOffer = useWithdrawOffer(enabled ? job : null, helperFirst, onChanged);
  const boostLabel = useBoostLabel();
  const threadClosed = useThreadClosed(enabled ? job : null); // JWO-18
  if (!enabled || !job) return { primary: null, row: () => null, panel: null, dialogs: null, edit: () => {}, notRight: null };

  const id = encodeURIComponent(job.id);
  const status = job.status ?? "";
  const message = job.helper_id && HAS_HELPR.has(status)
    ? { label: threadClosed ? tr("jp.seeChat") : helperFirst ? tr("jp.messageName", { name: helperFirst }) : tr("jp.messageHelpr"), go: () => job.helper_id ? navigate(`/messages?jobId=${id}&userId=${job.helper_id}`) : undefined }
    : null;
  // JA-6 (Jobs audit 11-01): not once the Helpr set off or arrived (the same rule as Cancel below).
  const canChange = !!job.date_needed && !job.helper_on_the_way_at && !job.helper_arrived_at
    && scheduleChangeAllowed(job as unknown as SeriesCardJob, userId, "poster");
  // Not once the Helpr set off or arrived: the card's cancel refuses it then (tryCancelJob's tracking check).
  // A never-paid draft is on no Posted list (JOBS-9), so a trip to its card would land on nothing: no Edit or Cancel.
  const draft = jobIsUnfundedDraft(job);
  // JOBS-3: an under-way crew whose every member was reported a no-show is cancelled for a full refund
  // (poster_cancel_job prices no share for an empty roster), so it gets Cancel too.
  const canCancel = !draft && ((CANCELLABLE.has(status) && !job.helper_on_the_way_at && !job.helper_arrived_at) || flows.crewNobodyLeft);
  // JWO-15: Cancel vanished without a word once the Helpr set off. The menu keeps an entry that runs the card's own cancel
  // check, which says why it can't be cancelled here and who to tell (cancelBlockedMessage). No rule or money changes.
  const canCallOff = !draft && !canCancel && !job.is_group_job && !!job.helper_on_the_way_at && !job.helper_arrived_at
    && !job.helper_completed_at && !job.has_active_dispute && (status === "accepted" || status === "in_progress");
  // The card's other steps (report a no-show, the dispute, a fix asked for, tip and review): "More options" opens it.
  const cardStepsAll = MORE_ON_CARD.has(status) || (posterWait?.startsWith("overdue_") ?? false);
  // An open job's details (a crew's change only through a request once a member is hired: the card's own rule).
  // JA-48 / JA-49: not while an offer or a booking is out to a Helpr (they are answering the job as it stands).
  const canEdit = !draft && status === "open" && !job.is_group_job && job.direct_offer_status !== "pending";
  // JOB-209: the Posted card's Boost (OpenStep) on the page too (flows.canBoost reads the card's own row).
  const canBoost = !draft && status === "open" && flows.canBoost && total === 0 && pending === 0;
  const startPassed = status === "open" && hiringClosed(job);
  // FTU-0382: Pick a new date IS Edit job, so the row does not list Edit job a second time.
  // JOBS-12 / JOBS-13: with applicants back on the list too: none of them can be hired until the date moves. Not on an
  // "any day this week" job with days left (an applicant can still offer one of them).
  const pickDateLeads = open && startPassed && canEdit;

  // Q2594 (Jobs audit 1102b row 8): while a dispute is open the money stays held and Louisiana Helpr decides, so the
  // poster's lead is never Approve (its sheet does not know about the case); Message leads and "See the case" sits
  // under the tracker. has_active_dispute covers an open case on a job whose row is still in progress.
  // Q2694 (lead 11-02): the same while a refund request waits for the Helpr's answer: the panel's "Waiting on Eli"
  // is the one next line, so Approve is not offered beside it (withdraw the request first).
  const disputeOpen = status === "disputed" || !!job.has_active_dispute || refundOpen;
  // JOB-292: "Lexi sent the fix, check it" is the same decision as the first approval.
  const approveWait = posterWait === "approve" || posterWait === "revision_fixed";
  const primaryOrMessage: PagePrimary | null =
    posterWait === "confirm_still_on"
      ? { label: tr("jp.confirmStillOn"), go: () => setConfirmAsk((n) => n + 1) }
      : approveWait && !disputeOpen
      // The card's own CompletionChoiceSheet (the confirm), then create-payment's release (usePosterPageFlows).
      ? { label: tr("jp.approveRelease"), go: flows.approve, disabled: !flows.ready || flows.completing }
      // FTU-0382: an open job whose start has passed (a no-show repost keeps the old date) is listed to nobody; the
      // poster's next step is a new date (Edit job), not waiting for applicants or sharing.
      : pickDateLeads
      ? { label: tr("jp.pickNewDate"), go: flows.edit, disabled: !flows.ready }
      : open && pending > 0
      // Review opens the applicants themselves (useReviewApplicantsDeepLink), not just the card. Area 03 H2 (design audit
      // 11-18): "See applicants (N)", the page's sticky lead to the list.
      ? { label: tr("jp.seeApplicants", { n: pending }), go: () => navigate(`/posts?highlight=${id}&applicants=1`) }
      : message
      ? message
      : status === "cancelled"
      ? { label: tr("jp.postThisAgain"), go: ageGate("post", () => navigate(`/post-job?rebook=${id}`)) }
      : null;

  // ONE ROW (owner 2026-11-01, JobPageActionRow.tsx): the step due now leads on the right; with none, Message leads on
  // the left. Every other action is the one button beside it, or "More options" opening them all in one tap.
  const pageExtras = (): RowAction[] => [
    pickDateLeads && pending > 0 && { key: "applicants", label: tr("jp.seeApplicants", { n: pending }), go: () => navigate(`/posts?highlight=${id}&applicants=1`) },
    canEdit && !pickDateLeads && { key: "edit", label: t("jobPage.editJob"), go: flows.edit, disabled: !flows.ready },
    canBoost && { key: "boost", label: boostLabel, go: flows.boost, disabled: !flows.ready },
    canChange && { key: "change", label: tr("jp.changeDate"), go: () => setChangeOpen(true) },
    withdrawOffer.action,
    canCancel && { key: "cancel", label: t("jobPage.cancelJob"), go: flows.cancel, disabled: !flows.ready, danger: true,
      // JOBS-10: on a booked crew it was the bar's only button, big and red. With a Helpr booked, Cancel is in the "..." menu.
      inMenu: !!job.is_group_job && status === "accepted" },
    canCallOff && { key: "call-off", label: tr("jp.callOff"), go: flows.cancel, disabled: !flows.ready, inMenu: true },
  ].filter(Boolean) as RowAction[];
  const row = (override: PagePrimary | null | undefined, moreExtras: RowAction[] = [], opts: { noCardSteps?: boolean; menuHost?: HTMLElement | null } = {}) => {
    // A continue day still ahead (Auditor 11, 11-01): nobody is at the job, so the card's on-site actions (SOS) are
    // not on the row; they return on the day. Approve and "Something's not right" come once the Helpr marks it done.
    const cardSteps = cardStepsAll && !opts.noCardSteps;
    const cardCount = cardSteps ? flows.moreCount : 0;
    const step = override !== undefined ? override : primaryOrMessage === message ? null : primaryOrMessage;
    const msg: RowAction | null = message ? { key: "message", label: message.label, go: message.go, inMenu: threadClosed } : null;
    // No step of the page's own, and the card has one (Review, Tip on a finished job): the card's leads.
    // Q2694: never while a refund request waits (the card's primary there is its own Approve): Message leads.
    // Nor while a case is open (Q2593): the card's primary there is its Approve, and the case decides that.
    const cardLead = !step && cardSteps && flows.leadCount > 0 && !disputeOpen;
    const lead: RowAction | null = step ? { key: "step", label: step.label, go: step.go, disabled: step.disabled } : cardLead ? null : msg;
    const extras = [...(lead === msg ? [] : msg ? [msg] : []), ...pageExtras(), ...moreExtras];
    return (
      <>
      {/* The card's own words above its buttons (a crew's Tip rows; why a Tip can't be sent yet). */}
      {cardSteps && <div ref={flows.setAskHost} data-card-ask="" className="empty:hidden" />}
      <JobPageActionRow tag="poster" lead={lead} leadIsStep={!!step} plainLead={!!step?.plain} extras={extras} cardCount={cardCount} cardInMenu={cardSteps && flows.loneSos}
        cardLead={cardLead} setCardLeadHost={flows.setLeadHost} setCardSecondHost={flows.setSecondHost} setCardListHost={flows.setListHost}
        setCardLeadAlone={flows.setLeadAlone} menuHost={opts.menuHost} />
      </>
    );
  };
  // The card's own step controls, mounted (hidden) whenever the row is read, so "Approve and release" opens the
  // card's CompletionChoiceSheet and each card action keeps its own confirm step.
  const panel = cardStepsAll || approveWait ? flows.panel : null;

  const dialogs = (
    <>
      {confirmAsk > 0 && job.date_needed && (
        // The card variant's own sheet; its card face stays hidden (the page's tracker says the step).
        <div hidden data-poster-confirm-host="">
          <JobConfirmation
            key={confirmAsk}
            openNow
            jobTitle={job.title}
            jobId={job.id}
            isOwner
            isHelper={false}
            posterConfirmedAt={job.poster_confirmed_at ?? null}
            helperConfirmedAt={job.helper_confirmed_at ?? null}
            helperDayofConfirmedAt={job.helper_dayof_confirmed_at ?? null}
            dateNeeded={job.date_needed}
            startTime={job.start_time}
            hire={job}
            jobStatus={status}
            helperOnTheWayAt={job.helper_on_the_way_at ?? null}
            helperArrivedAt={job.helper_arrived_at ?? null}
            otherFirstName={helperFirst}
            rescheduled={rescheduled}
            onConfirm={onChanged}
            onCantMakeIt={flows.cancel}
          />
        </div>
      )}
      {canChange && job.date_needed && (
        <ChangeJobSheet
          open={changeOpen}
          onOpenChange={setChangeOpen}
          jobId={job.id}
          jobTitle={job.title}
          helperName={helperFull || null}
          userId={userId}
          dateNeeded={job.date_needed}
          startTime={job.start_time ?? null}
          onCancelJob={flows.cancel}
        />
      )}
      {withdrawOffer.dialog}
      {flows.dialogs}
    </>
  );
  // Q2694 (lead 11-02): one path at a time: not while a refund request waits; back once it is withdrawn or answered.
  // While a case is open (Q2593) the complaint is already made: "See the case" is offered instead.
  const notRight = approveWait && flows.ready && !disputeOpen ? flows.notRight : null;
  return { primary: primaryOrMessage, row, panel, dialogs, edit: flows.edit, notRight };
}
