/**
 * THE POSTED CARD'S OWN FLOWS, MOUNTED ON THE JOB PAGE (owner 2026-10-31, LEAD-JOBPAGE-LAYOUT, money half).
 *
 * "Approve and release", the cancel, the edit and "More options" (report a no-show, the dispute, a fix asked for,
 * tip and review) used to send the poster to /posts and ask the Posted card to act. They now run HERE, through the
 * very same code the Posted list runs; nothing here writes money itself:
 *  - the handlers are createLifecycleHandlers (the release is its completeJob: create-payment `release`, with its
 *    same-frame double-tap ref; the cancel is its tryCancelJob: the on-the-way check, then CancellationDialog);
 *  - every dialog is ActivityDialogs (CancellationDialog with the fee quote and refund, the completion prompts,
 *    no-show, dispute, review, tip, edit), the Posted list's own mount;
 *  - the approve sheet and "More options" are the card's PostedJobActions itself (CompletionChoiceSheet, every
 *    step's own gate), drawn in a panel on this page;
 *  - the row is the Posted list's own read of this one job (the same columns, series state and offeree, the same detail read for the
 *    Helpr's name, the tip and review badges and a crew's roster), so the cancel quote sees onboarding_fee_amount
 *    and the poster's fee.
 *
 * Guard: src/pages/jobs/jobPage/posterPageFlows.test.tsx.
 */
import { boostIsDue } from "@/lib/boostOffer";
import { Suspense, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigateIfRouted } from "@/hooks/useNavigateIfRouted";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { JOB_READABLE_COLUMNS, readJobsAheadOfDb, readableJobRows } from "@/lib/jobColumns";
import { fetchPostedActivityDetail, postedDetailInputs, type PostedActivityDetail } from "@/hooks/useActivityData";
import { fetchJobSeriesState } from "@/lib/jobSeriesState";
import { fetchJobOfferTargets } from "@/lib/jobOfferTargets";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import type { Job, CompletionPromptTarget } from "@/components/job-card/activityConstants";
import { createLifecycleHandlers } from "@/components/job-card/activityActions/useLifecycleHandlers";
import { useOptimisticJobCache } from "@/components/job-card/activityActions/useOptimisticJobCache";
import { ActivityDialogs, type TipDialogState, type TipTarget } from "@/components/job-card/ActivityDialogs";
import { PostedJobActions } from "@/pages/posts/postedJobCard/PostedJobActions";
import { crewNobodyLeft } from "@/lib/crewLifecycle";
import { hasJobStarted } from "@/lib/dateUtils";
import { hiringClosed } from "@/lib/offerDeadline";
import { boostPurchasePausedHere } from "@/lib/storePurchasePause";
import type { GroupJobHelpers } from "@/components/GroupJobHelpers";
import { JobStepMenuContext } from "@/components/job-card/jobStepMenu";
import { RefundsSwitchProvider } from "@/components/refund/RefundsSwitch";

export interface PosterPageFlows {
  /** The Posted list's row for this job is read: the flows below can run. */
  ready: boolean;
  completing: boolean;
  approve: () => void;
  /** Owner 11-10: the poster marks the job done and releases the money with no done from the Helpr (past its day). */
  finish: () => void;
  /** Area 03 H1 (design audit 11-18): the card's own Report no-show (NoShowDialog via ActivityDialogs), on the page. */
  noShow: () => void;
  /** "Something's not right" (A3-8): the approve sheet, opened at the fix form. */
  notRight: () => void;
  cancel: () => void;
  edit: () => void;
  /** JOB-209: the card's Boost (ActivityDialogs' JobBoostDialog, the same boostJobId), on the page. */
  boost: () => void;
  /** JOB-209: OpenStep's Boost rule: an open job, not boosted now, its start not passed, purchases not paused here, up for 12 hours (FTU-1713). */
  canBoost: boolean;
  /** How many card actions the page offers beside Message (jobStepMenu.tsx): 0, 1 (drawn in `setSecondHost`), or a list. */
  moreCount: number;
  /** How many primaries the card holds (Review, Tip): the first leads the row when the page has no step. */
  leadCount: number;
  /** Q2592: the card's one action is SOS, so the row puts it inside More options (never beside Message). */
  loneSos: boolean;
  /** The page's lead slot, where the card's first primary is drawn. */
  setLeadHost: (el: HTMLElement | null) => void;
  /** V-139: the row says whether the card's lead stands alone (no button beside it). */
  setLeadAlone: (alone: boolean) => void;
  /** Above the row: where the card's `ask` is drawn (a crew's per-member Tip rows; why a Tip can't be sent yet). */
  setAskHost: (el: HTMLElement | null) => void;
  /** The page's second-button slot, where a lone card action is drawn. */
  setSecondHost: (el: HTMLElement | null) => void;
  /** The open options sheet's list, where two or more card actions are drawn (null while it is closed). */
  setListHost: (el: HTMLElement | null) => void;
  /** JOBS-3: an under-way crew whose every member was reported a no-show (crewNobodyLeft, read from the loaded detail). */
  crewNobodyLeft: boolean;
  /** A crew job's roster as the Posted list read it (undefined until read, or not a crew): the page draws it (JA-32,
   *  JOBS-3: per-member arrival, Confirm work and "Didn't show"), never inside the card's hidden controls. */
  crewRoster?: React.ComponentProps<typeof GroupJobHelpers>["initialHelpers"];
  /** The roster members' names (the Posted list's helperNames), for the crew's next-step line (A3-32). */
  crewNames?: Record<string, string>;
  /** The card's own controls: always mounted and never shown (its actions reach the page through jobStepMenu.tsx), so
   *  Approve opens its sheet and each action keeps its own confirm step. */
  panel: React.ReactNode;
  dialogs: React.ReactNode;
}

/** The Posted list's own read (useActivityData: named columns, the newer ones through readJobsAheadOfDb). */
async function fetchPosterRow(jobId: string, userId: string): Promise<{ job: Job; detail: PostedActivityDetail } | null> {
  const res = await readJobsAheadOfDb(`${JOB_READABLE_COLUMNS}, materials_note, onboarding_fee_amount, poster_marked_done_at, date_window_end`, (columns) =>
    supabase.from("jobs").select(columns).eq("id", jobId).eq("customer_id", userId).limit(1));
  const row = readableJobRows<Job>(unwrap(res))[0];
  if (!row) return null;
  // As the Posted list builds its row: the series state (its own read) and the poster's offeree (get_job_offer_targets).
  const [seriesState, offerTargets] = await Promise.all([
    fetchJobSeriesState(!row.parent_job_id && (row.recurrence_days?.length ?? 0) > 0 ? [row.id] : []),
    fetchJobOfferTargets([row.id], { throwOnNetwork: true }),
  ]);
  const job: Job = {
    ...row,
    series_ended_on: null,
    series_split_ok: false,
    ...seriesState.get(row.id),
    offered_to_helper_id: offerTargets.get(row.id) ?? null,
  };
  return { job, detail: await fetchPostedActivityDetail(userId, postedDetailInputs([job])) };
}

export function usePosterPageFlows({ jobId, enabled, trackingStatus, onChanged }: {
  jobId: string;
  /** The poster only. */
  enabled: boolean;
  trackingStatus: string | null;
  /** Re-read the page after a write. */
  onChanged: () => void;
}): PosterPageFlows {
  const { user } = useCurrentUser();
  const navigate = useNavigateIfRouted();
  const userId = user?.id ?? "";
  const q = useQuery({
    queryKey: ["job-page", "poster-flows", jobId, userId],
    queryFn: () => fetchPosterRow(jobId, userId),
    enabled: enabled && !!userId,
  });
  const job = q.data?.job ?? null;
  const detail = q.data?.detail;
  const helperNames = detail?.helperNames ?? {};
  const completedJobMeta = detail?.completedJobMeta ?? {};
  const refresh = async () => { onChanged(); await q.refetch(); };

  const { optimisticallyPatchJob, rollbackActivity } = useOptimisticJobCache(user);
  const [completingJobId, setCompletingJobId] = useState<string | null>(null);
  const [reportingNoShow, setReportingNoShow] = useState(false);
  const [noShowJobId, setNoShowJobId] = useState<string | null>(null);
  const [cancelDialogJob, setCancelDialogJob] = useState<Job | null>(null);
  const [completionPromptJob, setCompletionPromptJob] = useState<CompletionPromptTarget | null>(null);
  const [reviewJob, setReviewJob] = useState<Job | null>(null);
  const [reviewTarget, setReviewTarget] = useState<{ id: string; name: string } | null>(null);
  const [confirmingArrivalJobId, setConfirmingArrivalJobId] = useState<string | null>(null);
  const [confirmingWorkingJobId, setConfirmingWorkingJobId] = useState<string | null>(null);
  const [editJob, setEditJob] = useState<Job | null>(null);
  const [boostJobId, setBoostJobId] = useState<string | null>(null);
  const [disputeJob, setDisputeJob] = useState<Job | null>(null);
  const [viewDisputeJob, setViewDisputeJob] = useState<Job | null>(null);
  const [tipTarget, setTipTarget] = useState<TipTarget | null>(null);
  const tip: TipDialogState = {
    target: tipTarget,
    open: (id, helperName, helperId) => setTipTarget({ jobId: id, helperName, helperId }),
    close: () => setTipTarget(null),
  };
  const completeInFlight = useRef(new Set<string>());
  // Bumped by "Approve and release": the card's PostedJobActions opens its CompletionChoiceSheet (the confirm).
  const [completionRequest, setCompletionRequest] = useState(0);
  const [revisionRequest, setRevisionRequest] = useState(0);
  // One tap to the options (owner 2026-11-01): the card's actions are drawn by the page, not in a panel under it.
  const [moreCount, setMoreCount] = useState(0);
  const [secondHost, setSecondHost] = useState<HTMLElement | null>(null);
  const [listHost, setListHost] = useState<HTMLElement | null>(null);
  const [leadCount, setLeadCount] = useState(0);
  const [loneSos, setLoneSos] = useState(false);
  const [leadHost, setLeadHost] = useState<HTMLElement | null>(null);
  const [askHost, setAskHost] = useState<HTMLElement | null>(null);
  // V-139: the page's row says when the card's lead stands alone (JobPageActionRow), so it wears its full words.
  const [leadAlone, setLeadAlone] = useState(false);
  const menu = useMemo(() => ({ secondHost, listHost, leadHost, askHost, leadAlone, setCount: setMoreCount, setLeadCount, setLoneSos }), [secondHost, listHost, leadHost, askHost, leadAlone]);

  const handlers = createLifecycleHandlers({
    navigate,
    user,
    postedJobs: job ? [job] : [],
    appliedApps: [],
    refresh,
    // The Posted list's filter jump after a completion; the page has no filter.
    setStatusFilter: () => {},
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

  if (!enabled || !job) {
    return { ready: false, completing: false, approve: () => {}, finish: () => {}, noShow: () => {}, notRight: () => {}, cancel: () => {}, edit: () => {}, boost: () => {}, canBoost: false, moreCount: 0, leadCount: 0, loneSos: false, setLeadHost: () => {}, setLeadAlone: () => {}, setAskHost: () => {}, setSecondHost: () => {}, setListHost: () => {}, crewNobodyLeft: false, panel: null, dialogs: null };
  }

  // Its own Suspense: the card's steps lazy-load dialogs (the refund ask), and a suspend with no boundary of its own
  // would swap the whole job page for its loading fallback (the Posted list has one around its tab).
  // JOB-475: the card's steps (InProgressStep's "Ask for a refund") read the refunds switch from this provider.
  const panel = (
    <Suspense fallback={null}>
    <RefundsSwitchProvider>
    <JobStepMenuContext.Provider value={menu}>
    <div data-poster-more="" hidden>
      {/* JOBS-3 / JA-32: a crew's roster (per-member arrival, Confirm work, "Didn't show") is on the page itself
          (JobPage's "Your crew" card, from crewRoster below), never inside these hidden controls. */}
      <PostedJobActions
        job={job}
        userId={userId}
        helperNames={helperNames}
        completedJobMeta={completedJobMeta}
        onBoost={setBoostJobId}
        onEdit={setEditJob}
        crewRoster={detail?.groupHelpersByJob?.[job.id]}
        onCancel={(j) => void handlers.tryCancelJob(j)}
        onComplete={(id) => void handlers.completeJob(id)}
        completingJobId={completingJobId}
        onNoShow={setNoShowJobId}
        onTip={tip.open}
        onReview={handlers.openReviewForPosted}
        onDispute={setDisputeJob}
        onReport={() => {}}
        onViewDispute={setViewDisputeJob}
        onConfirmArrival={(id) => void handlers.confirmArrival(id)}
        confirmingArrivalJobId={confirmingArrivalJobId}
        onConfirmWorking={(id) => void handlers.confirmWorking(id)}
        confirmingWorkingJobId={confirmingWorkingJobId}
        helperWorking={trackingStatus === "working" || trackingStatus === "done"}
        onActionComplete={() => void refresh()}
        completionRequest={completionRequest}
        revisionRequest={revisionRequest}
      />
    </div>
    </JobStepMenuContext.Provider>
    </RefundsSwitchProvider>
    </Suspense>
  );

  const dialogs = (
    <Suspense fallback={null}>
    <ActivityDialogs
      user={{ id: userId }}
      editJob={editJob}
      setEditJob={setEditJob}
      boostJobId={boostJobId}
      setBoostJobId={setBoostJobId}
      tip={tip}
      noShowJobId={noShowJobId}
      setNoShowJobId={setNoShowJobId}
      noShowJob={job}
      onNoShow={(id) => void handlers.handleNoShow(id)}
      reportingNoShow={reportingNoShow}
      cancelDialogJob={cancelDialogJob}
      setCancelDialogJob={setCancelDialogJob}
      completionPromptJob={completionPromptJob}
      setCompletionPromptJob={setCompletionPromptJob}
      deadlineDialogApp={null}
      setDeadlineDialogApp={() => {}}
      onDeadlineConfirm={() => {}}
      disputeJob={disputeJob}
      setDisputeJob={setDisputeJob}
      viewDisputeJob={viewDisputeJob}
      setViewDisputeJob={setViewDisputeJob}
      reviewJob={reviewJob}
      reviewTarget={reviewTarget}
      setReviewJob={setReviewJob}
      setReviewTarget={setReviewTarget}
      helperReviewJob={null}
      setHelperReviewJob={() => {}}
      groupHelpersByJob={detail?.groupHelpersByJob}
      helperNames={helperNames}
      onRefresh={() => void refresh()}
    />
    </Suspense>
  );

  return {
    ready: true,
    completing: completingJobId === job.id,
    approve: () => setCompletionRequest((n) => n + 1),
    // The same release as Approve (createLifecycleHandlers' completeJob), with the server's poster-finish rule.
    finish: () => void handlers.completeJob(job.id, { posterFinishes: true }),
    noShow: () => setNoShowJobId(job.id),
    notRight: () => setRevisionRequest((n) => n + 1),
    cancel: () => void handlers.tryCancelJob(job),
    edit: () => setEditJob(job),
    boost: () => setBoostJobId(job.id),
    canBoost: job.status === "open" && !(job.boost_expires_at && new Date(job.boost_expires_at) > new Date())
      && !(!job.recurrence_days?.length && hiringClosed(job)) && !boostPurchasePausedHere() && boostIsDue(job, 0),
    moreCount,
    leadCount,
    loneSos,
    setLeadHost,
    setLeadAlone,
    setAskHost,
    setSecondHost,
    setListHost,
    // The detail read is done (q.data), so a crew with no roster entry has nobody left on it.
    crewNobodyLeft: !!detail && job.is_group_job === true && crewNobodyLeft(job.status, detail.groupHelpersByJob?.[job.id] ?? [], true, hasJobStarted(job.date_needed, job.start_time)),
    crewRoster: job.is_group_job && detail ? detail.groupHelpersByJob?.[job.id] ?? [] : undefined,
    crewNames: job.is_group_job ? helperNames : undefined,
    panel,
    dialogs,
  };
}
