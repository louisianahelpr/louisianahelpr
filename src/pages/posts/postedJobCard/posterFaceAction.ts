import { useMemo, useRef, useState } from "react";
import type { PosterWait } from "@/components/job-card/jobStatusLine";
import type { MineFaceAction } from "@/components/job-card/MineJobFace";
import type { Job } from "../../../components/job-card/activityConstants";
import { requestFaceAction } from "@/components/job-card/faceActionRequest";
import { useHelprTakesTips } from "@/hooks/useHelprTakesTips";
import { useRefundsOn } from "@/components/refund/RefundsSwitch";
import { useRefundWaiting } from "@/components/refund/useRefundWaiting";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";
import { NOT_RIGHT_LABEL } from "@/lib/releaseCopy";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";
import { shareNative } from "@/lib/nativeShare";
import { hasJobStarted } from "@/lib/dateUtils";
import { deviceOpensShareSheet, jobShareContent } from "@/lib/jobShareContent";

/**
 * The ONE button on the poster's Posted card face (board 14; lead 2026-10-20:
 * "the card's REAL next step whenever there is one ... Manage job only as the
 * fallback when the next step is just waiting").
 *
 * It reads the same `PosterWait` the status line under the title prints, so
 * the button can never disagree with the sentence above it. Each real step
 * runs the SAME handler the expanded card's step row runs:
 *   applicants        -> the applicants panel (onLoadApplications)
 *   confirm_arrival   -> onConfirmArrival (the ladder's rung, already gated by derivePosterWait)
 *   approve           -> opens the card and its completion sheet (the sheet is the confirmation; never a one-tap release)
 *   done_*_open       -> onReview / onTip (a crew's per-member tips live in the card)
 *   stalled           -> Message <Helpr> (there is no poster "done" path)
 *   cancelled         -> Post again (/post-job?rebook=)
 *   no_applicants     -> Share job (F265), with More options as the small link beside it
 * Everything else opens the card's own controls in place.
 */
export interface PosterFaceHandlers {
  pendingApplicants: number;
  helperName: string;
  confirmingArrival: boolean;
  completing: boolean;
  openApplicants: () => void;
  confirmArrival: () => void;
  approve: () => void;
  /** "Something's not right" (A3-8): the approve sheet, opened at the fix form. */
  notRight?: () => void;
  /** JOB-287: a refund request waits for the Helpr's answer, so the release would be refused: Message leads instead. */
  refundWaiting?: boolean;
  review: () => void;
  tip: () => void;
  /** F29: false when the Helpr's payout setup is not finished (useHelprTakesTips); the face then offers no tip. */
  tipsReady?: boolean | null;
  postAgain: () => void;
  message: () => void;
  manage: () => void;
  /** Opens the card and asks its JobConfirmation for the day-before confirm (faceActionRequest). */
  confirm: () => void;
  /** The card's own No-Show dialog (ActivityDialogs). */
  noShow: () => void;
  /** The card's own Cancel job dialog. */
  cancel: () => void;
  /** The dispute's timeline and evidence (the card's View dispute). */
  viewDispute: () => void;
  /** F265: share the open job's link (jobShareContent through shareNative). Absent: no share on the face. */
  share?: () => void;
  /** "Share job" where a share sheet opens, "Share my job" where the device only copies (deviceOpensShareSheet). */
  shareLabel?: string;
  /** FTU-0382: an open job whose start has passed (a no-show repost keeps the old date): Browse lists it to nobody. */
  startPassed?: boolean;
  /** The card's own Edit job (the date is there). Absent: no Pick a new date on the face. */
  edit?: () => void;
}

/**
 * JA-35 (Jobs audit 11-01): the control that opens the card's own controls is named as the job page names the same
 * thing, "More options". The page dropped "Manage job" on the owner's word (10-31: "never a generic Manage job"), and
 * the card still said it, so card and page disagreed. Guard: src/test/posterCardNamesLikeThePage.test.ts.
 */
const POSTER_CONTROLS_LABEL = "More options";

/** "Hallie H." -> "Hallie": a button label names the person, short. */
const first = (name: string) => name.trim().split(/\s+/)[0] || name;

export function posterFaceAction(
  wait: PosterWait,
  job: Pick<Job, "is_group_job"> & { helper_id?: string | null },
  h: PosterFaceHandlers,
): MineFaceAction {
  switch (wait) {
    case "applicants":
      return {
        label: `Review ${h.pendingApplicants} applicant${h.pendingApplicants === 1 ? "" : "s"}`,
        onClick: h.openApplicants,
        tone: "primary",
      };
    case "confirm_arrival":
      return {
        label: h.confirmingArrival ? "Confirming…" : "Confirm they've arrived",
        onClick: h.confirmArrival,
        tone: "primary",
        disabled: h.confirmingArrival,
      };
    // JOB-292: "Lexi sent the fix, check it" asks for the same decision as the first approval, so the button is
    // Approve and release (it fell to the default Message button before).
    case "revision_fixed":
    case "approve":
      // JOB-287 (audit 12-03): create-payment refuses a release while a refund request waits, as the job page knows.
      if (h.refundWaiting) {
        const name = first(h.helperName);
        return {
          label: name ? t("jp.messageName", { name }) : t("jp.messageHelpr"),
          onClick: h.message,
          tone: "secondary",
          note: name
            ? wordInLang("jw.refundWaitingOn", `Waiting on ${name}'s answer to your refund request`, { name })
            : wordInLang("jw.refundWaiting", "Waiting on your Helpr's answer to your refund request"),
        };
      }
      return {
        // JOB-301: the release takes a few seconds (Stripe read + notices); say so instead of a dead grey button.
        label: h.completing ? "Releasing…" : "Approve and release",
        onClick: h.approve,
        tone: "primary",
        disabled: h.completing,
        // A3-8 (audit 11-01): the complaint is visible under Approve, never only inside its sheet.
        ...(h.notRight ? { under: { label: NOT_RIGHT_LABEL, onClick: h.notRight } } : {}),
      };
    case "done_review_open":
    case "done_both_open":
      return { label: "Leave a review", onClick: h.review, tone: "secondary" }; // outline (polish audit 11-27 #111)
    case "done_tip_open":
    case "done_tip_open_review_closed":
      // A crew is tipped member by member, in the card.
      // JOB-391: a Helpr who deleted their account (helper_id NULL) cannot be tipped.
      return job.is_group_job || h.tipsReady === false || job.helper_id === null
        ? { label: POSTER_CONTROLS_LABEL, onClick: h.manage, tone: "secondary" }
        : { label: `Tip ${first(h.helperName)}`, onClick: h.tip, tone: "secondary" }; // outline, as Leave a review (audit 11-30 Low #70)
    case "stalled":
      // No poster "it's done" path exists: a stalled job is released or refunded
      // only by a person (STALLED_APPROVE_DISABLED_REASON). Talking to them is.
      // Secondary (lead 2026-10-20): filled olive is kept for money and real next steps.
      return { label: t("jp.messageName", { name: first(h.helperName) }), onClick: h.message, tone: "secondary" };
    case "cancelled":
      return { label: t("jp.postAgain"), onClick: h.postAgain, tone: "secondary" };
    case "no_applicants":
      // FTU-0382: its date has passed, so no Helpr can see it and a shared link leads nowhere: pick a new date first.
      if (h.startPassed && h.edit) return { label: t("jp.pickNewDate"), onClick: h.edit, tone: "primary", also: { label: POSTER_CONTROLS_LABEL, onClick: h.manage }, note: t("jp.pickNewDateNote") };
      // F265 (audit 11-10): an open job nobody has applied to. The help is getting it seen, so the button shares it;
      // the card's controls stay the small "More options" link beside it (the waiting-card shape, critique item 13).
      return h.share
        // V-127 (fix queue 12-03 Q3-30): the grey line under it says what to do with the link.
        ? { label: h.shareLabel ?? "Share job", onClick: h.share, tone: "secondary", also: { label: POSTER_CONTROLS_LABEL, onClick: h.manage }, note: t("jp.shareMyJobNote") }
        : { label: POSTER_CONTROLS_LABEL, onClick: h.manage, tone: "secondary" };
    /* THE BUTTON DOES WHAT THE LINE ASKS (owner, 2026-10-23, card critique items 1, 2, 15). The day-before
       confirm is owed: the confirm itself, through the card's own dialog. Past the day: the line's own action
       (No-Show? / cancel?), secondary because it is not the job's next step. A dispute: open it. */
    case "confirm_still_on":
      // Owner 11-01: the button reads "Confirm" (MineJobFace, buttonLabel); these full words are its name.
      return { label: "Confirm it's still on", onClick: h.confirm, tone: "primary" };
    case "overdue_no_show":
    case "started_no_checkin":
      // started_no_checkin: the start passed with no check-in (A2-B12), the same choice, on the face, not under More.
      // V-129 (fix queue 12-03 Q3-30): the grey line under it says what reporting does (NoShowDialog's own outcome).
      return { label: t("jp.reportNoShow"), onClick: h.noShow, tone: "secondary", note: t("jp.noShowNote") };
    case "overdue_unhired":
    case "overdue_unconfirmed":
    case "overdue_not_started":
    case "overdue_not_arrived":
      return { label: "Cancel job", onClick: h.cancel, tone: "secondary" };
    case "dispute":
    case "dispute_escalated":
      return { label: "Open the dispute", onClick: h.viewDispute, tone: "secondary" };
    default:
      // WAITING ON THE HELPR (owner, 2026-10-23, card critique item 13; board 14): the one button talks to them,
      // and "More options" (the card's controls, JA-35) is a small text link beside it. No Helpr yet, or a crew: More options.
      return job.helper_id && !job.is_group_job
        ? { label: t("jp.messageName", { name: first(h.helperName) }), onClick: h.message, tone: "secondary", also: { label: POSTER_CONTROLS_LABEL, onClick: h.manage } }
        : { label: POSTER_CONTROLS_LABEL, onClick: h.manage, tone: "secondary" };
  }
}

/** The Posted card's wiring of the face button to its real handlers (PostedJobCard). */
export function usePosterFaceAction(a: {
  job: Job;
  wait: PosterWait;
  isExpanded: boolean;
  helperName: string;
  pendingApplicants: number;
  confirmingArrival: boolean;
  completing: boolean;
  toggle: (id: string) => void;
  navigate: (to: string) => void;
  onLoadApplications: (job: Job) => void;
  onConfirmArrival: (jobId: string) => void;
  onReview: (job: Job) => void;
  onTip: (jobId: string, helperName: string) => void;
  onNoShow: (jobId: string) => void;
  onCancel: (job: Job) => void;
  onViewDispute: (job: Job) => void;
  /** FTU-0382: the card's Edit job, for "Pick a new date". */
  onEdit?: (job: Job) => void;
}): { faceAction: MineFaceAction; completionRequest: number; revisionRequest: number; openMore: { n: number; take: () => boolean } } {
  const { job, toggle } = a;
  const tipsReady = useHelprTakesTips(job.helper_id, (a.wait === "done_tip_open" || a.wait === "done_tip_open_review_closed") && !job.is_group_job);
  // Bumped by "Approve and release": PostedJobActions opens its completion sheet.
  const [completionRequest, setCompletionRequest] = useState(0);
  // Bumped by "Something's not right": the same sheet, at the fix form.
  const [revisionRequest, setRevisionRequest] = useState(0);
  // FTU-1709: bumped by "More options": the card opens and its own More sheet (Edit, Copy link, Boost, Cancel) opens with it.
  const [moreRequest, setMoreRequest] = useState(0);
  const [opensSheet] = useState(deviceOpensShareSheet);
  const refundsOn = useRefundsOn();
  const refundWaiting = useRefundWaiting(job.id, refundsOn && a.wait === "approve" && !job.is_group_job);
  const faceAction = posterFaceAction(a.wait, job, {
    pendingApplicants: a.pendingApplicants,
    helperName: a.helperName,
    confirmingArrival: a.confirmingArrival,
    completing: a.completing,
    openApplicants: () => a.onLoadApplications(job),
    confirmArrival: () => a.onConfirmArrival(job.id),
    approve: () => {
      if (!a.isExpanded) toggle(job.id);
      setCompletionRequest((n) => n + 1);
    },
    notRight: () => {
      if (!a.isExpanded) toggle(job.id);
      setRevisionRequest((n) => n + 1);
    },
    refundWaiting,
    review: () => a.onReview(job),
    tip: () => a.onTip(job.id, a.helperName),
    tipsReady,
    postAgain: () => a.navigate(`/post-job?rebook=${job.id}`),
    message: () => a.navigate(job.helper_id ? `/messages?jobId=${job.id}&userId=${job.helper_id}` : "/messages"),
    manage: () => {
      if (!a.isExpanded) toggle(job.id);
      setMoreRequest((n) => n + 1);
    },
    confirm: () => {
      requestFaceAction(job.id, "confirm");
      if (!a.isExpanded) toggle(job.id);
    },
    noShow: () => a.onNoShow(job.id),
    cancel: () => a.onCancel(job),
    viewDispute: () => a.onViewDispute(job),
    // shareNative confirms a copy itself (the bare toast the toast policy leaves alive) and reports a failure.
    share: () => void shareNative(jobShareContent(job)),
    // Audit 12-1 #10: the Posted card's share words read the member's language.
    // V-127: "Share my job" where the device only copies too ("Copy job link" said nothing of why); the note says what to do with it.
    shareLabel: opensSheet ? t("jp.shareJob") : t("jp.shareMyJob"),
    startPassed: a.job.status === "open" && hasJobStarted(a.job.date_needed, a.job.start_time ?? null),
    edit: a.onEdit ? () => a.onEdit?.(job) : undefined,
  });
  // FTU-1709: the card hands this down (OpenMoreSheetContext); its More sheet takes each ask once when it draws.
  const moreTaken = useRef(0);
  const openMore = useMemo(() => ({
    n: moreRequest,
    take: () => {
      if (moreRequest <= moreTaken.current) return false;
      moreTaken.current = moreRequest;
      return true;
    },
  }), [moreRequest]);
  return { faceAction, completionRequest, revisionRequest, openMore };
}
