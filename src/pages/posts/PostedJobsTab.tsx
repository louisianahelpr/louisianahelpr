import { useCallback, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { EyeOff, SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { type Job, type EnrichedApplication } from "../../components/job-card/activityConstants";
import { PostedJobCard } from "./PostedJobCard";
import { ActivityBucketGroups, postedGroupWords } from "@/components/job-card/ActivityBucketGroups";
import { PagedActivityList } from "@/components/job-card/PagedActivityList";
import { postedActivityBucket } from "@/components/job-card/activityFilters";
import { useBulkDismiss } from "@/pages/posts/useBulkDismiss";
import { BulkDismissBar } from "@/pages/posts/BulkDismissBar";
import type { TrackingData } from "@/components/JobTracking";
import type { GroupHelperLite } from "@/hooks/useActivityData";
import { BulkDismissibleWrapper } from "./postedJobs/BulkDismissibleWrapper";
import { useApplicantSignals } from "./postedJobs/useApplicantSignals";
import { useJobAnalytics } from "./postedJobs/useJobAnalytics";
import { ApplicantsPanel } from "./postedJobs/ApplicantsPanel";
import { RecurringVisitPayments } from "./postedJobs/RecurringVisitPayments";
import { useLanguage } from "@/lib/i18n/language";
import { toast } from "sonner";
import { useApplicantsPanelInUrl } from "@/components/job-card/useManageDeepLink";
import "@/lib/i18n/enJobPoster";

export interface PostedJobsTabProps {
  jobs: Job[];
  /**
   * Job id a `?job=` deep link resolved to, or null. Mirrors
   * AppliedJobsTab's `highlightAppId` — the poster side had no equivalent, so
   * the notification that says "your job X" landed on an unmarked list.
   */
  highlightJobId?: string | null;
  applicantCounts: Record<string, number>;
  /** Applications still AWAITING a decision, per job id. Forwarded to the card
   *  for its collapsed status strip — see PostedJobCardProps. */
  pendingApplicantCounts?: Record<string, number>;
  /** Per job: what happened to closed applications (closedApplicantsSummary). */
  closedApplicantSummaries?: Record<string, string>;
  expandedJobIds: Set<string>;
  toggleExpandedJobId: (id: string) => void;
  helperNames: Record<string, string>;
  /** Helper avatar URLs for the expanded card's Helpr tile (VN-22). */
  helperAvatars?: Record<string, string | null>;
  completedJobMeta: Record<string, { tipped: boolean; reviewed: boolean; crewToReview?: Array<{ id: string; name: string }> }>;
  /** Batched per-card tracking + group-helper data, pre-fetched by
      useActivityData. Hoisted here so each <JobTracking>/<GroupJobHelpers>
      doesn't re-fetch on mount (N+1 across active cards). */
  latestTracking: Record<string, TrackingData | null>;
  groupHelpersByJob: Record<string, GroupHelperLite[]>;
  userId: string;
  onBoost: (jobId: string) => void;
  onEdit: (job: Job) => void;
  onCancel: (job: Job) => void;
  onComplete: (jobId: string) => void;
  completingJobId: string | null;
  onNoShow: (jobId: string) => void;
  onTip: (jobId: string, helperName: string, helperId?: string) => void;
  onReview: (job: Job) => void;
  onDispute: (job: Job) => void;
  onReport: (job: Job) => void;
  /** Open the read-only timeline + follow-up evidence uploader for a
   *  job that's already in dispute. */
  onViewDispute: (job: Job) => void;
  onConfirmArrival: (jobId: string) => void;
  confirmingArrivalJobId: string | null;
  onConfirmWorking: (jobId: string) => void;
  confirmingWorkingJobId: string | null;
  onLoadApplications: (job: Job) => void;
  selectedJob: Job | null;
  setSelectedJob: (job: Job | null) => void;
  applications: EnrichedApplication[];
  /** True while the full-screen applicants fetch is in-flight. */
  applicationsLoading?: boolean;
  /** True when the full-screen applicants fetch failed. */
  applicationsError?: boolean;
  onAcceptApplication: (app: EnrichedApplication) => void;
  onDeclineApplication: (app: EnrichedApplication, note: string, jobTitle: string) => Promise<boolean | void> | boolean | void;
  onLoadInlineApplicants: (jobId: string) => void;
  inlineApplicants: Record<string, EnrichedApplication[]>;
  loadingApplicants: Record<string, boolean>;
  applicantErrors: Record<string, boolean>;
  /** Refetch the feed after an inline card mutation (e.g. dispute action). */
  onActionComplete: () => void;
  /** Jobs > Posted, "All" filter (owner, 2026-10-19): group by whose move it
   *  is (Needs you / Upcoming / ...) under headers instead of a flat list. */
  groupByStatus?: boolean;
}

/* The one-time "Tap a card to open it. Press and hold the location to get
   directions." strip is gone (board 14, 2026-10-20): the card face is a link to
   the job page now and carries no location chip, so the tip described a
   gesture that no longer exists, and it stacked with the "Get notified?"
   prompt (spec §3: one prompt at a time). */

/** JOB-201: only a settled cancelled post can be long-pressed away; never a dispute or anything in Needs you. */
function postedJobDismissible(job: Job, pendingApplicantCount: number): boolean {
  return job.status === "cancelled" && postedActivityBucket(job, pendingApplicantCount) !== "needs_you";
}

/**
 * The end of the Posted list: a spacer that lets a short list sit at the top of
 * the panel. It used to carry "That's everything under this view. You also have
 * 14 in Needs You, 2 in Waiting, 1 in Scheduled, 22 in Done and 136 in
 * Cancelled" and a "Show Cancelled" button (Cowork design audit 2026-10-20,
 * J6): every one of those counts is already a status box at the top of the
 * screen and the Done / Cancelled rows right above it, it named "Upcoming"
 * "Scheduled", and it called the current filter "this view". Guard:
 * src/test/postedListNoDuplicateTail.test.tsx.
 */
function ListTail() {
  return <div aria-hidden className="mt-auto" />;
}

export const PostedJobsTab = ({
  jobs, highlightJobId, applicantCounts, pendingApplicantCounts, closedApplicantSummaries, expandedJobIds, toggleExpandedJobId,
  helperNames, helperAvatars, completedJobMeta,
  latestTracking, groupHelpersByJob, userId,
  onBoost, onEdit, onCancel, onComplete, completingJobId,
  onNoShow, onTip, onReview, onDispute, onReport, onViewDispute, onConfirmArrival, confirmingArrivalJobId, onConfirmWorking, confirmingWorkingJobId,
  onLoadApplications, selectedJob, setSelectedJob, applications,
  applicationsLoading = false, applicationsError = false,
  onAcceptApplication, onDeclineApplication, onLoadInlineApplicants,
  inlineApplicants, loadingApplicants, applicantErrors,
  onActionComplete, groupByStatus = false,
}: PostedJobsTabProps) => {
  // Area 03 H3: the group headings in the viewer's language (esJobPoster.ts).
  const { t } = useLanguage();

  // Bulk-dismiss for cancelled posts — long-press a Cancelled card to
  // enter selection mode, then bulk-hide them from view. The hide is
  // local (localStorage, shared with the header count) so the audit
  // record on the server stays intact.
  const bulkDismiss = useBulkDismiss("posted");


  // Trust-graph applicant signals (neighbor counts, completed counts,
  // repeat-hire %, on-time %, distances) batch-fetched for the selected
  // job's applicants — fed to the comparison panel's scoring.
  const {
    neighborCountMap,
    completedCountsMap,
    repeatHireMap,
    onTimeMap,
    distanceBandMap,
    signalsPending,
  } = useApplicantSignals(applications, selectedJob);
  // FTU-1710: Back from a profile reopens the panel. FTU-0237: Back closes it; its back arrow takes the same step.
  const closeApplicants = useApplicantsPanelInUrl(selectedJob?.id ?? null, setSelectedJob);
  const panelSetSelectedJob = useCallback((job: Job | null) => (job ? setSelectedJob(job) : closeApplicants()), [setSelectedJob, closeApplicants]);

  // Per-job analytics (view counts + conversion + bid range) for the
  // PostedJobCard mini-panel.
  // viewCounts is no longer read: the card stopped rendering reach, and the
  // Applicants panel takes the richer jobAnalyticsMap entry instead.
  const { jobAnalyticsMap } = useJobAnalytics(jobs, applicantCounts);

  // Filter the incoming jobs through the dismissed set so a previously
  // hidden cancelled job stays hidden across re-renders. Only a settled
  // cancelled job can be dismissed; anything else in the dismissed set is a
  // stale entry and is rendered normally.
  // JOB-201 (12-03): a DISPUTED job is a live money case (Needs you), and a
  // cancelled one with a back-out notice still waits on the poster. Neither
  // can be hidden: the status box and the nav badge kept counting a card
  // that was gone, with no way to bring it back.
  const canDismiss = (j: Job) => postedJobDismissible(j, pendingApplicantCounts?.[j.id] ?? 0);
  // JOB-218: how many of these posts are hidden right now (the "Show {n} hidden" way back).
  const hiddenCount = jobs.filter((j) => bulkDismiss.dismissed.has(j.id) && canDismiss(j)).length;
  const visibleJobs = useMemo(
    () => jobs.filter((j) => !postedJobDismissible(j, pendingApplicantCounts?.[j.id] ?? 0) || !bulkDismiss.dismissed.has(j.id)),
    [jobs, bulkDismiss.dismissed, pendingApplicantCounts],
  );

  // One source of truth for the per-row render so both the flat
  // list view and the grouped Sectioned view paint identical
  // cards. Cancelled cards get a long-press / checkbox wrapper that
  // drives the bulk-dismiss flow.
  const renderJobCard = (job: Job) => {
    const card = (
      <PostedJobCard
        job={job}
        highlight={!!highlightJobId && highlightJobId === job.id}
        applicantCounts={applicantCounts}
        pendingApplicantCounts={pendingApplicantCounts}
        closedApplicantSummaries={closedApplicantSummaries}
        expandedJobIds={expandedJobIds}
        toggleExpandedJobId={toggleExpandedJobId}
        helperNames={helperNames}
        helperAvatars={helperAvatars}
        completedJobMeta={completedJobMeta}
        // `latestTracking[job.id]` may legitimately be `null` ("we
        // looked, no row exists") — the card forwards that down so
        // <JobTracking> skips its own initial fetch. If the key is
        // absent (e.g. a not-yet-active job), the card passes
        // `undefined` and JobTracking falls back to its own query.
        initialTracking={latestTracking[job.id]}
        initialGroupHelpers={groupHelpersByJob[job.id]}
        userId={userId}
        onBoost={onBoost}
        onEdit={onEdit}
        onCancel={onCancel}
        onComplete={onComplete}
        completingJobId={completingJobId}
        onNoShow={onNoShow}
        onTip={onTip}
        onReview={onReview}
        onDispute={onDispute}
        onReport={onReport}
        onViewDispute={onViewDispute}
        onConfirmArrival={onConfirmArrival}
        confirmingArrivalJobId={confirmingArrivalJobId}
        onConfirmWorking={onConfirmWorking}
        confirmingWorkingJobId={confirmingWorkingJobId}
        onLoadApplications={onLoadApplications}
        onLoadInlineApplicants={onLoadInlineApplicants}
        inlineApplicants={inlineApplicants}
        loadingApplicants={loadingApplicants}
        applicantErrors={applicantErrors}
        onActionComplete={onActionComplete}
      />
    );
    if (!canDismiss(job)) return card;
    return (
      <BulkDismissibleWrapper
        selectionMode={bulkDismiss.selectionMode}
        selected={bulkDismiss.selected.has(job.id)}
        onLongPress={() => bulkDismiss.enterSelectionMode(job.id)}
        onTapInSelection={() => bulkDismiss.toggleSelected(job.id)}
      >
        {card}
      </BulkDismissibleWrapper>
    );
  };

  // FTU-0263/FTU-0412: no empty branch here. JobListPage draws ActivityEmptyState whenever the filtered list is
  // empty, so a "jobs.length === 0" card in this tab could never show (and its words promised matching).

  // The page header (PostsHeader) owns the only search + status
  // filter — both modes render the already-filtered list. "All" groups by
  // whose move it is under headers; a specific status renders a flat list. The applicants full-screen modal renders below
  // as a sibling so it surfaces in either mode.
  const listView = groupByStatus ? (
    <ActivityBucketGroups
      items={visibleJobs}
      getKey={(job) => job.id}
      bucketOf={(job) => postedActivityBucket(job, pendingApplicantCounts?.[job.id] ?? 0)}
      renderItem={renderJobCard}
      labels={postedGroupWords(t)}
      revealKey={highlightJobId ?? null}
    />
  ) : visibleJobs.length === 0 && hiddenCount > 0 ? (
    // JOB-218 (audit 12-03): every card here is one the poster hid; say so, with the way back.
    <EmptyState
      variant="inline"
      icon={EyeOff}
      title={t("jp.bulkAllHidden")}
      body={null}
      action={
        <Button type="button" variant="outline" size="sm" data-bulk-show-hidden="" onClick={bulkDismiss.undismissAll}>
          {t("jp.bulkShowHidden", { n: hiddenCount })}
        </Button>
      }
    />
  ) : visibleJobs.length === 0 ? (
    <EmptyState
      variant="inline"
      icon={SearchX}
      title="No matches in this view"
      body="Nothing here. Tap another status above."
    />
  ) : (
    // Flat (single-status) list rendered in normal document flow — the
    // same layout primitive the grouped Sectioned view uses (space-y-3 +
    // ds-activity-grid, single column on phone / two columns on wide
    // browser desktop). It intentionally is NOT window-virtualized: the
    // Activity panel scrolls inside its own container (PullToRefreshWrapper),
    // not the window, so a window virtualizer both mismatched the scroll
    // source and forced an explicit absolute list height that re-measured
    // from a fixed estimate on every remount — which is what made switching
    // "All" ↔ a single status visibly jump. Normal flow keeps the two views
    // structurally identical, so toggling between them stays stable.
    <>
      <PagedActivityList items={visibleJobs} getKey={(job) => job.id} renderItem={renderJobCard} revealKey={highlightJobId ?? null} />
      {/* The "That's everything here." trailing line (which used to fill the
          blank space a 1-2 card bucket leaves in the fixed-height AppShell
          panel) was removed (owner, 2026-08-30). */}
    </>
  );

  return (
    /* `flex-1`, NOT `min-h-full`, is what lets ListTail's `mt-auto` reach the
       bottom of the panel.

       `min-h-full` was measured and does not work here: a percentage min-height
       only resolves against a parent with a DEFINITE height, and this subtree's
       parent chain (AppShell panel → scroll container → Activity's wrapper) is
       a stack of `flex-1`/`min-h-full` boxes whose computed `height` is `auto`,
       so the percentage collapsed and this div sat at its content height —
       330px inside a 672px parent, leaving the tail stranded halfway up the
       panel with the void still under it.

       As a FLEX ITEM of Activity's `flex flex-col` wrapper, `flex-1` needs no
       percentage to resolve: it absorbs the parent's free space directly. No
       `min-h-0` beside it, deliberately — a flex item's default `min-height:
       auto` is what stops a LONG list being compressed to fit the panel instead
       of scrolling past it.

       `gap-section` (Q191, the shared --section-gap: 12px phone, 16px sm+;
       was `gap-4`) replaces the `space-y-4` this container used to carry, and that
       swap is load-bearing, not cosmetic: Tailwind compiles `space-y-4` to
       `.space-y-4 > :not([hidden]) ~ :not([hidden]) { margin-top: 1rem }`, whose
       specificity BEATS the `.mt-auto` utility — so with `space-y-4` on the
       parent, ListTail's `mt-auto` was silently overwritten by a 1rem margin
       and the tail stopped 245px short of the bottom (measured). A flex `gap`
       produces the identical rhythm without touching margins. */
    <div className="flex flex-col gap-section flex-1">
      {/* Q210(b): $300+ recurring visits the payer must confirm on-session. */}
      {/* "Post a job" is the Jobs & Posts top bar's "+" (owner, 2026-10-19); no second pill here. */}
      <RecurringVisitPayments userId={userId} />
      {/* FTU-0247: a visible way in, not only a long-press (a mouse can't long-press). It shows in the grouped All
          view too, where the Cancelled group sits, whenever there's a post that can be hidden (JOB-201 rule). */}
      {!bulkDismiss.selectionMode && visibleJobs.some(canDismiss) && (
        <Button type="button" variant="link" size="sm" data-bulk-hide-start="" onClick={() => bulkDismiss.enterSelectionMode()} className="self-end px-1 -my-2 text-ds-11 font-semibold text-muted-foreground">
          {t("jp.bulkSelect")}
        </Button>
      )}
      {!bulkDismiss.selectionMode && hiddenCount > 0 && visibleJobs.length > 0 && (
        <Button type="button" variant="link" size="sm" data-bulk-show-hidden="" onClick={bulkDismiss.undismissAll} className="self-end px-1 -my-2 text-ds-11 font-semibold text-muted-foreground">
          {t("jp.bulkShowHidden", { n: hiddenCount })}
        </Button>
      )}
      {listView}

      {/* Fills the panel's leftover height on a short list. */}
      <ListTail />

      {/* Sticky bottom bulk-dismiss bar — surfaces only in selection
          mode. Long-pressing a Cancelled card enters this mode. */}
      {bulkDismiss.selectionMode && (
        <BulkDismissBar
          selectedCount={bulkDismiss.stats.selectedCount}
          onDismiss={() => {
            // FTU-0247: say what happened and let it be taken back.
            const ids = [...bulkDismiss.selected];
            bulkDismiss.dismissSelected();
            toast(t("jp.bulkHidden"), { action: { label: t("jp.bulkUndo"), onClick: () => bulkDismiss.undismissIds(ids) } });
          }}
          onCancel={bulkDismiss.exitSelectionMode}
        />
      )}

      {/* Applicants full-screen comparison view */}
      {selectedJob && (
        <ApplicantsPanel
          selectedJob={selectedJob}
          setSelectedJob={panelSetSelectedJob}
          applications={applications}
          // The skeleton stays up until the RANKING inputs are here too —
          // see `signalsPending` in useApplicantSignals for the swap it stops.
          applicationsLoading={applicationsLoading || (applications.length > 0 && signalsPending)}
          applicationsError={applicationsError}
          onLoadApplications={onLoadApplications}
          onAcceptApplication={onAcceptApplication}
          onDeclineApplication={onDeclineApplication}
          neighborCountMap={neighborCountMap}
          completedCountsMap={completedCountsMap}
          repeatHireMap={repeatHireMap}
          onTimeMap={onTimeMap}
          distanceBandMap={distanceBandMap}
          jobAnalytics={jobAnalyticsMap[selectedJob.id]}
          // The two levers the "nobody has applied yet" empty state offers.
          // Same handlers the card behind the overlay uses, so the dialogs
          // they open are the same ones — no second implementation.
          onBoost={onBoost}
          onEdit={onEdit}
        />
      )}
    </div>
  );
};
