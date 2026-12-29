import { useRef, useState } from "react";
import { useNavigateIfRouted } from "@/hooks/useNavigateIfRouted";
import type { TipDialogState, TipTarget } from "./ActivityDialogs";
import { useStripeConnectCheck } from "@/hooks/useStripeConnectCheck";
import type { AcceptMissing, AwardBlockReason } from "@/lib/awardGate";
import type {
  Job,
  Application,
  EnrichedApplication,
  CompletionPromptTarget,
} from "@/components/job-card/activityConstants";
import type { UseActivityActionsArgs } from "./activityActions/types";
import { useOptimisticJobCache } from "./activityActions/useOptimisticJobCache";
import { useApplicantsState } from "./activityActions/useApplicantsState";
import { createOfferHandlers } from "./activityActions/useOfferHandlers";
import { useResumeOfferAfterId } from "./activityActions/useResumeOfferAfterId";
import { createLifecycleHandlers } from "./activityActions/useLifecycleHandlers";
import { useCardExpansion } from "./useCardExpansion";
import type { PaymentHeldSide, PaymentHeldWho } from "./PaymentHeldDialog";
import { useHiredPayoutPrompt } from "@/components/payouts/useHiredPayoutPrompt";

export type { UseActivityActionsArgs } from "./activityActions/types";

/**
 * useActivityActions — data-loading + all action handlers for the Activity
 * page (accept / decline / complete / no-show / start / arrival / etc.),
 * plus the dialog and per-action UI state those handlers own.
 *
 * Handlers call `setStatusFilter` to jump the filter after a state
 * transition, and `refresh` (from useActivityData) to reconcile the cache.
 *
 * The implementation is split across `./activityActions/*` for readability;
 * this file keeps the public return shape byte-identical and owns the dialog
 * state that the sub-modules operate on.
 */
export function useActivityActions({
  user,
  postedJobs,
  appliedApps,
  refresh,
  setStatusFilter,
  helperNames = {},
  completedJobMeta = {},
}: UseActivityActionsArgs) {
  const { checkHelperAwardEligibility } = useStripeConnectCheck();

  // UI state
  // Was `useState<string | null>` — a single expanded id structurally can't
  // represent more than one open card at a time, so opening card B always
  // closed card A even though nothing asked for that (owner, 2026-08-31:
  // "should be able to click globally on post and job and have more than
  // one open at once. it should only close if i click it back to close it
  // not if i click another one"). Every card's expand state is independent.
  // Owner, 2026-09-14 (VN-29): a completed post with a tip or review still
  // outstanding opens expanded and collapses once both land — see
  // useCardExpansion for the rules.
  const { expandedJobIds, toggleExpandedJobId } = useCardExpansion(postedJobs, completedJobMeta);
  const navigate = useNavigateIfRouted();
  const [completingJobId, setCompletingJobId] = useState<string | null>(null);
  const [reportingNoShow, setReportingNoShow] = useState(false);

  // Applicant loading + enrichment state (dialog list + inline per-job map).
  const {
    selectedJob, setSelectedJob,
    applications, setApplications,
    applicationsLoading,
    applicationsError,
    inlineApplicants, setInlineApplicants,
    loadingApplicants,
    applicantErrors,
    loadApplications,
    loadInlineApplicants,
  } = useApplicantsState(user);

  // Dialog state
  const [editJob, setEditJob] = useState<Job | null>(null);
  const [boostJobId, setBoostJobId] = useState<string | null>(null);
  // The Tip dialog: which job, and who is tipped. On a crew (Q709(c)) the
  // member's id too, since the server needs to be told who.
  const [tipTarget, setTipTarget] = useState<TipTarget | null>(null);
  const tip: TipDialogState = {
    target: tipTarget,
    open: (jobId, helperName, helperId) => setTipTarget({ jobId, helperName, helperId }),
    close: () => setTipTarget(null),
  };
  const [noShowJobId, setNoShowJobId] = useState<string | null>(null);
  const [cancelDialogJob, setCancelDialogJob] = useState<Job | null>(null);
  const [deadlineDialogApp, setDeadlineDialogApp] = useState<EnrichedApplication | null>(null);
  const [completionPromptJob, setCompletionPromptJob] = useState<CompletionPromptTarget | null>(null);
  const [disputeJob, setDisputeJob] = useState<Job | null>(null);
  // Read-only timeline + follow-up evidence for an already-disputed
  // job. Separate from disputeJob so the file-a-new-dispute and
  // view-the-existing-one dialogs don't collide on the same state.
  const [viewDisputeJob, setViewDisputeJob] = useState<Job | null>(null);
  const [reviewJob, setReviewJob] = useState<Job | null>(null);
  const [reviewTarget, setReviewTarget] = useState<{ id: string; name: string } | null>(null);
  const [helperReviewJob, setHelperReviewJob] = useState<{ jobId: string; posterId: string; posterName: string } | null>(null);

  // Why this helper cannot be awarded the job they just tried to take, or null.
  // Replaces the old idvDialogOpen/idvStatus/idvFailureReason trio: those
  // described a Stripe Identity session nobody reviewed, and the dialog they
  // drove asserted a check that never happened. See src/lib/awardGate.ts.
  const [awardBlockReason, setAwardBlockReason] = useState<AwardBlockReason | null>(null);
  const [pendingAcceptApp, setPendingAcceptApp] = useState<Application | null>(null);
  // Q1180: the steps an accept is waiting on (accept_job_offer said pending_setup), or null.
  const [acceptPendingMissing, setAcceptPendingMissing] = useState<AcceptMissing[] | null>(null);
  // In-flight guards for offer response and poster confirm actions.
  const [respondingHelperAppId, setRespondingHelperAppId] = useState<string | null>(null);
  const [confirmingArrivalJobId, setConfirmingArrivalJobId] = useState<string | null>(null);
  const [confirmingWorkingJobId, setConfirmingWorkingJobId] = useState<string | null>(null);
  // Synchronous twins of the state flags above for the two money handlers:
  // state doesn't update between two taps in the same frame, a ref does.
  // They live here because create*Handlers are re-created every render.
  // Keyed by application/job id: a tap on a second card while the first is in
  // flight must go through; only a repeat on the SAME card is dropped.
  const respondingInFlight = useRef(new Set<string>());
  const completeInFlight = useRef(new Set<string>());

  // Q997: the "payment is held" pop-up after an offer is sent or an accept completes.
  const [paymentHeldSide, setPaymentHeldSide] = useState<PaymentHeldSide | null>(null);
  // Board 78: who was offered the job and when, for the poster's what-next sheet.
  const [paymentHeldWho, setPaymentHeldWho] = useState<PaymentHeldWho | null>(null);
  // Owner 2026-10-25 (payout_after_hire): "You're hired. Add your bank to get paid." after an accept.
  const hiredPayout = useHiredPayoutPrompt();

  // Optimistic cache helpers shared by every money-path handler.
  const { optimisticallyPatchJob, rollbackActivity } = useOptimisticJobCache(user);

  // --- Action handlers ---

  const {
    acceptApplication,
    declineApplication,
    confirmAcceptWithDeadline,
    handleHelperResponse,
  } = createOfferHandlers({
    user,
    refresh,
    setStatusFilter,
    checkHelperAwardEligibility,
    optimisticallyPatchJob,
    rollbackActivity,
    selectedJob,
    setSelectedJob,
    applications,
    setApplications,
    setInlineApplicants,
    deadlineDialogApp,
    setDeadlineDialogApp,
    setPendingAcceptApp,
    setAcceptPendingMissing,
    setAwardBlockReason,
    setPaymentHeldSide,
    setPaymentHeldWho,
    setRespondingHelperAppId,
    respondingInFlight,
    promptPayoutAfterHire: hiredPayout.offer,
  });

  // FTU-1701: a Hire refused for the poster's ID reopens for the same applicant once the poster is verified.
  useResumeOfferAfterId({ postedJobs, selectedJob, applications, applicationsLoading, loadApplications, openHire: setDeadlineDialogApp });

  const {
    tryCancelJob,
    completeJob,
    resolveRevision,
    confirmArrival,
    confirmWorking,
    handleNoShow,
    openReviewForPosted,
  } = createLifecycleHandlers({
    navigate,
    user,
    postedJobs,
    appliedApps,
    refresh,
    setStatusFilter,
    helperNames,
    completedJobMeta,
    optimisticallyPatchJob,
    rollbackActivity,
    setCompletingJobId,
    setReportingNoShow,
    setNoShowJobId,
    setCancelDialogJob,
    setCompletionPromptJob,
    setReviewTarget,
    setReviewJob,
    setConfirmingArrivalJobId,
    setConfirmingWorkingJobId,
    completeInFlight,
  });

  return {
    // UI state
    expandedJobIds, toggleExpandedJobId,
    completingJobId,
    reportingNoShow,
    // Dialog state
    selectedJob, setSelectedJob,
    applications,
    applicationsLoading,
    applicationsError,
    inlineApplicants,
    loadingApplicants,
    applicantErrors,
    editJob, setEditJob,
    boostJobId, setBoostJobId,
    tip,
    noShowJobId, setNoShowJobId,
    cancelDialogJob, setCancelDialogJob,
    deadlineDialogApp, setDeadlineDialogApp,
    completionPromptJob, setCompletionPromptJob,
    disputeJob, setDisputeJob,
    viewDisputeJob, setViewDisputeJob,
    reviewJob, setReviewJob,
    reviewTarget, setReviewTarget,
    helperReviewJob, setHelperReviewJob,
    awardBlockReason, setAwardBlockReason,
    pendingAcceptApp, setPendingAcceptApp,
    acceptPendingMissing, setAcceptPendingMissing,
    // The award/accept pop-up closes as one: its reason, its app, the missing steps.
    closeAwardGate: () => { setAwardBlockReason(null); setPendingAcceptApp(null); setAcceptPendingMissing(null); },
    paymentHeldSide, setPaymentHeldSide,
    hiredPayout,
    // Board 60: a Helpr's accept names only the job; the poster's name and date come from the Working list.
    paymentHeldWho: paymentHeldWho?.jobId
      ? (() => { const a = appliedApps.find((x) => x.job_id === paymentHeldWho.jobId); return { ...paymentHeldWho, name: a?.posterName ?? null, dateNeeded: a?.job?.date_needed ?? null, startTime: a?.job?.start_time ?? null }; })()
      : paymentHeldWho,
    respondingHelperAppId,
    confirmingArrivalJobId,
    confirmingWorkingJobId,
    // Handlers
    loadApplications,
    loadInlineApplicants,
    acceptApplication,
    declineApplication,
    confirmAcceptWithDeadline,
    handleHelperResponse,
    tryCancelJob,
    completeJob,
    resolveRevision,
    confirmArrival,
    confirmWorking,
    handleNoShow,
    openReviewForPosted,
  };
}
