import { ReasonRow } from "@/components/ui/ReasonRow";
import { confirmConsequential } from "@/lib/toastPolicy";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { storageExtFor } from "@/lib/storageExt";
import { useState, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { wordInLang } from "@/lib/i18n/inLang";
import type { AppliedActivity } from "@/hooks/useActivityData";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { APPLICATION_ATTACHMENT_TYPES, isAllowedUploadType, unsupportedUploadCopy } from "@/lib/uploadTypes";
import { hapticError, hapticLight, hapticSuccess } from "@/lib/haptics";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHero,
  SheetPrimaryAction,
  SheetSecondaryAction,
} from "@/components/ui/sheet";
import { Briefcase } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { EmptyStateIllustration } from "@/components/empty-state/EmptyStateIllustration";
import { type Application, type AppliedApp, type Job } from "../../components/job-card/activityConstants";
import { AppliedJobCard } from "./AppliedJobCard";
import { EmptyJobsWaysOut } from "./EmptyJobsWaysOut";
import { ActivityBucketGroups, workingGroupWords } from "@/components/job-card/ActivityBucketGroups";
import { PagedActivityList } from "@/components/job-card/PagedActivityList";
import { appliedActivityBucket, workingCardCanHide } from "@/components/job-card/activityFilters";
import { useAccountHiddenCards } from "@/pages/posts/hiddenCardsSync";
import { AllCardsHidden, HideableCard, HideCardsBar, HideCardsLinks } from "@/pages/posts/HiddenCards";
import type { TrackingData } from "@/components/JobTracking";
import { logWithdrawReason, type WithdrawReason } from "@/lib/applicationWithdrawAnalytics";
import { scanMessage, type DetectedViolation } from "@/lib/messageScanner";
import { ViolationDialog } from "@/components/richMessageInput/ViolationDialog";
import "@/lib/i18n/enJobWorking";

export interface AppliedJobsTabProps {
  apps: AppliedApp[];
  /** Application id from the ?highlight= deep-link. The matching card
   *  scrolls into view and shows a brief pulse ring on mount. Consumed
   *  once — the parent strips the param from the URL after mount. */
  highlightAppId?: string | null;
  expandedJobIds: Set<string>;
  toggleExpandedJobId: (id: string) => void;
  helperReviewedJobIds: Set<string>;
  /** Batched per-job tracking rows, pre-fetched by useActivityData and
      threaded down to <JobTracking> so each active card doesn't re-fetch
      on mount (N+1 across confirmed/in-progress cards). */
  latestTracking: Record<string, TrackingData | null>;
  userId: string;
  onHelperResponse: (app: Application, accept: boolean) => void;
  respondingHelperAppId: string | null;
  onComplete: (jobId: string) => void;
  completingJobId: string | null;
  onResolveRevision: (jobId: string) => void;
  onHelperReview: (jobId: string, posterId: string, posterName: string) => void;
  /** Open the dispute dialog for this job — helper-initiated dispute (issue #113). */
  onDispute: (job: Job) => void;
  /** Open the read-only timeline + follow-up evidence uploader for a
   *  job that's already in dispute. */
  onViewDispute: (job: Job) => void;
  onRefresh: () => void;
  /** Jobs > Working, "All" filter (owner, 2026-10-19): group by bucket under
   *  headers instead of a flat list. */
  groupByStatus?: boolean;
}

export const AppliedJobsTab = ({
  apps, highlightAppId, expandedJobIds, toggleExpandedJobId,
  helperReviewedJobIds, latestTracking, userId, onHelperResponse,
  respondingHelperAppId,
  onComplete, completingJobId,
  onResolveRevision, onHelperReview, onDispute, onViewDispute, onRefresh,
  groupByStatus = false,
}: AppliedJobsTabProps) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [disputeResponse, setDisputeResponse] = useState("");
  const [respondingJobId, setRespondingJobId] = useState<string | null>(null);
  const [submittingResponse, setSubmittingResponse] = useState(false);
  const [withdrawingAppId, setWithdrawingAppId] = useState<string | null>(null);
  // Slide-up confirmation sheet for Withdraw — friction where it matters.
  const [withdrawTarget, setWithdrawTarget] = useState<{ appId: string; jobTitle: string; jobId?: string | null; posterFirst?: string | null } | null>(null);
  // Coded reason for the withdraw — fed into analytics so product can
  // see when "schedule_conflict" spikes (calendar UX gap), or when
  // "another_job" trends up (a healthy signal of helpers succeeding
  // on other posts). JOB-138 (audit 12-03): OPTIONAL, like the decline sheet's; null each time the sheet opens.
  // The "Other" free-text box went with it: its words were kept only in this tab's sessionStorage and reached
  // nobody, so asking for them (3+ characters, enforced) was a control that accomplished nothing.
  const [withdrawReason, setWithdrawReason] = useState<WithdrawReason | null>(null);
  // JOB-136: the same contact/payment check the apply sheet runs, before an edited note is saved.
  const [noteViolations, setNoteViolations] = useState<DetectedViolation[] | null>(null);
  const [uploadingAttachment, setUploadingAttachment] = useState<string | null>(null);
  const [editingMessageAppId, setEditingMessageAppId] = useState<string | null>(null);
  const [editMessageText, setEditMessageText] = useState("");
  const [savingMessage, setSavingMessage] = useState(false);
  // The bid-price editor lived here — a helper could revise their proposed
  // price while the poster hadn't yet viewed or countered it. It went with the
  // accept_bids mode (PRICING_MODE_REMOVED in BudgetSection); nothing proposes
  // a price any more, so there is nothing to edit. The server-side
  // enforce_bid_price_lock trigger it doubled up on is now unreachable too.
  const handleSaveMessage = useCallback(async (appId: string) => {
    // JOB-136 (audit 12-03): the server withholds a note with contact or payment details (message NULL,
    // flagged_hidden true) and the card then read "No message yet". Same scanner and dialog as ApplyBody first.
    const violations = editMessageText.trim() ? scanMessage(editMessageText) : [];
    if (violations.length > 0) {
      hapticError();
      setNoteViolations(violations);
      return;
    }
    setSavingMessage(true);
    // `.select("id")` for the same reason as the attachment writes below: a
    // bare `.update().eq(...)` resolves `{data: null, error: null}` whether it
    // changed one row or NONE, so once the application leaves `status =
    // 'pending'` (the RLS UPDATE predicate) this reported "Message updated"
    // over a write that never landed.
    const { data: saved, error } = await supabase
      .from("applications")
      .update({ message: editMessageText.trim() || null })
      .eq("id", appId)
      .select("id, flagged_hidden");
    setSavingMessage(false);
    if (error || !saved || saved.length === 0) {
      hapticError();
      // Editor stays OPEN with the typed text intact — closing here (as this
      // used to) discarded the note the toast is asking the helper to retry.
      toast.error("Couldn’t save your note. Try again.");
      return;
    }
    // JOB-136: the server's own scan withheld it anyway. Say so and keep the editor open with the words.
    if ((saved[0] as { flagged_hidden?: boolean | null }).flagged_hidden) {
      hapticError();
      toast.error(wordInLang("jw.noteWithheld", "Your note wasn’t included: it looked like contact or payment details."));
      onRefresh();
      return;
    }
    hapticSuccess();
    onRefresh();
    setEditingMessageAppId(null);
  }, [editMessageText, onRefresh]);

  const confirmWithdraw = useCallback(async () => {
    if (!withdrawTarget) return;
    // JOB-138 / JOB-166: the reason is optional, like the decline sheet's, and there is no 'Other' text to require.
    const { appId, jobId } = withdrawTarget;
    setWithdrawingAppId(appId);
    // Signal the destructive intent with an error haptic at the moment
    // of confirmed withdrawal — matches the task spec and gives tactile
    // confirmation that the irreversible action is being taken.
    hapticError();
    // `.select("id")` for the same reason as the updates above: a DELETE that
    // matches zero rows is `{data: null, error: null}` — indistinguishable from
    // one that removed the application. RLS only permits deleting your own
    // PENDING application, so a helper whose application was accepted while
    // this sheet was open would have been told "Withdrawn from …" over a row
    // that is still there, and the card would reappear on the next refresh.
    const { data: removed, error } = await supabase
      .from("applications")
      .delete()
      .eq("id", appId)
      .eq("helper_id", userId)
      .select("id");
    setWithdrawingAppId(null);
    if (error || !removed || removed.length === 0) {
      // Leave the sheet open with the chosen reason and typed detail intact.
      // The cleanup below used to run unconditionally, so a failed withdraw
      // closed the sheet AND discarded everything the helper had entered —
      // "give it another try?" meant starting over.
      toast.error("Couldn’t withdraw that one. Try again.");
      return;
    }
    // Best-effort log — fire-and-forget, never blocks the toast. Only when a reason was picked (JOB-138, JOB-166).
    if (withdrawReason) logWithdrawReason(appId, { reason: withdrawReason }, jobId);
    // JOB-227 / JOB-138: say it worked. The card leaves the list now (not when the refetch lands), with a success haptic
    // and a toast naming the job.
    queryClient.setQueryData<AppliedActivity>(queryKeys.activity.applied(userId), (prev) =>
      prev ? { ...prev, appliedApps: prev.appliedApps.filter((a) => a.id !== appId) } : prev,
    );
    // JFI-16: the job is back on Browse now, not up to two minutes later.
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.context(userId), refetchType: "all" });
    hapticSuccess();
    const title = withdrawTarget.jobTitle;
    if (title) confirmConsequential(wordInLang("jw.withdrawnFrom", `Withdrawn from ${title}.`, { title }));
    else confirmConsequential(wordInLang("jw.withdrawn", "Application withdrawn"));
    onRefresh();
    setWithdrawTarget(null);
    setWithdrawReason(null);
  }, [withdrawTarget, userId, withdrawReason, onRefresh, queryClient]);

  const handleAddAttachment = useCallback(async (appId: string, jobId: string, currentUrls: string[], file: File) => {
    if (!isAllowedUploadType(file, APPLICATION_ATTACHMENT_TYPES)) { toast.error(unsupportedUploadCopy(file, "a photo (JPG, PNG, WebP, HEIC) or a PDF")); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error("That file’s too large. Keep it under 5 MB."); return; }
    setUploadingAttachment(appId);
    // Extension from the file's MIME type, never its name
    // (docs/OPEN.md LIVE DEFECT #5). This site accepts images or a PDF
    // (APPLICATION_ATTACHMENT_TYPES); "jpg" covers the image case.
    const ext = storageExtFor(file, "jpg");
    const path = `${userId}/${jobId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const { error: uploadErr } = await supabase.storage.from("application-attachments").upload(path, file, { cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL });
    if (uploadErr) { hapticError(); toast.error("Couldn’t upload that file. Try again."); setUploadingAttachment(null); return; }
    const newUrls = [...currentUrls, path];
    // `.select()` for the same reason it is on every other write in this file:
    // a bare `.update().eq(...)` resolves `{data: null, error: null}` whether
    // it changed one row or none, so an RLS-filtered write looks like success.
    const { data: saved, error } = await supabase
      .from("applications")
      .update({ attachment_urls: newUrls })
      .eq("id", appId)
      .select("id");
    setUploadingAttachment(null);
    if (error || !saved || saved.length === 0) {
      hapticError();
      toast.error("Couldn’t save that attachment. Try again.");
      return;
    }
    // Re-read. Without this the write landed but the card kept rendering the
    // `attachment_urls` it was given on mount — so an application that now had
    // a file still read "No attachments yet" until something else happened to
    // refetch. That is the reported "I added attachment but it still said no
    // attachment".
    onRefresh();
  }, [userId, onRefresh]);

  const handleRemoveAttachment = useCallback(async (appId: string, currentUrls: string[], urlToRemove: string) => {
    const newUrls = currentUrls.filter(u => u !== urlToRemove);
    const { data: saved, error } = await supabase
      .from("applications")
      .update({ attachment_urls: newUrls })
      .eq("id", appId)
      .select("id");
    if (error || !saved || saved.length === 0) {
      hapticError();
      toast.error("Couldn’t remove that. Try again.");
      return;
    }
    // Undo, because removing was a single tap on the highest-chroma element in
    // the row with no confirm — next to a WITHDRAW that demands a whole sheet
    // and a coded reason. The file itself is never deleted from storage (only
    // its path leaves `attachment_urls`), so restoring is putting the array
    // back, and the toast is a better fit than a confirm dialog for something
    // this cheap to reverse.
    toast.success("Attachment removed", {
      action: {
        label: "Undo",
        onClick: () => {
          void (async () => {
            const { data: restored, error: undoErr } = await supabase
              .from("applications")
              .update({ attachment_urls: currentUrls })
              .eq("id", appId)
              .select("id");
            if (undoErr || !restored || restored.length === 0) {
              hapticError();
              toast.error("Couldn’t put that back. Re-attach it instead.");
              return;
            }
            onRefresh();
          })();
        },
      },
    });
    // Same as the add path — the list has to be re-read or the removed file
    // stays on screen.
    onRefresh();
  }, [onRefresh]);

  // One source of truth for the per-row render so both the flat
  // list view and the grouped Sectioned view paint identical
  // cards.
  // JOB-211: finished, cancelled and not-picked jobs can be hidden here too, like Posted. Hidden by job, not application.
  const hidden = useAccountHiddenCards("applied", userId);
  const visibleApps = apps.filter((a) => !hidden.dismissed.has(a.job_id) || !workingCardCanHide(a));
  const hiddenCount = apps.length - visibleApps.length;

  const renderAppliedCard = (app: AppliedApp) => {
    const card = drawAppliedCard(app);
    return workingCardCanHide(app) ? <HideableCard hidden={hidden} jobId={app.job_id}>{card}</HideableCard> : card;
  };
  const drawAppliedCard = (app: AppliedApp) => (
    <AppliedJobCard
      app={app}
      highlight={!!highlightAppId && highlightAppId === app.id}
      expandedJobIds={expandedJobIds}
      toggleExpandedJobId={toggleExpandedJobId}
      helperReviewedJobIds={helperReviewedJobIds}
      // `latestTracking[app.job_id]` may legitimately be `null`
      // ("we looked, no row exists") — the card forwards that into
      // <JobTracking> so it skips its own initial fetch. If the
      // job_id key is absent (not pre-fetched), JobTracking falls
      // back to its own query.
      initialTracking={latestTracking[app.job_id]}
      userId={userId}
      onHelperResponse={onHelperResponse}
      respondingHelperAppId={respondingHelperAppId}
      onComplete={onComplete}
      completingJobId={completingJobId}
      onResolveRevision={onResolveRevision}
      onHelperReview={onHelperReview}
      onDispute={onDispute}
      onViewDispute={onViewDispute}
      onRefresh={onRefresh}
      disputeResponse={disputeResponse}
      setDisputeResponse={setDisputeResponse}
      respondingJobId={respondingJobId}
      setRespondingJobId={setRespondingJobId}
      submittingResponse={submittingResponse}
      setSubmittingResponse={setSubmittingResponse}
      withdrawingAppId={withdrawingAppId}
      setWithdrawTarget={setWithdrawTarget}
      uploadingAttachment={uploadingAttachment}
      editingMessageAppId={editingMessageAppId}
      setEditingMessageAppId={setEditingMessageAppId}
      editMessageText={editMessageText}
      setEditMessageText={setEditMessageText}
      savingMessage={savingMessage}
      handleSaveMessage={handleSaveMessage}
      handleAddAttachment={handleAddAttachment}
      handleRemoveAttachment={handleRemoveAttachment}
    />
  );

  if (apps.length === 0) {
    return (
      <div
        className="flex items-stretch h-full"
        style={{
          // Pull the empty-state card past the scroll container's bottom
          // safe-area padding so it bleeds all the way to the panel's
          // bottom edge — like the home page does.
          marginBottom: "calc(-1 * (var(--safe-area-bottom, 0px) + var(--bottom-nav-h, 96px)))",
        }}
      >
        <EmptyState
          icon={Briefcase}
          illustration={<EmptyStateIllustration variant="jobs" />}
          title="Nothing in this view yet"
          body="Jobs show up as soon as neighbors post them."
          action={
            <>
              <Button onClick={() => navigate("/jobs")} className="btn-press">
                <Briefcase className="w-4 h-4 mr-1.5" /> Browse jobs
              </Button>
              <p
                className="font-sans text-ds-13 mt-2"
                style={{ color: "hsl(var(--olivewood) / 0.8)" }}
              >
                Browse open jobs near you and apply — they&apos;ll collect here as you go.
              </p>
              {/* UX-4 (owner 2026-10-29): your Book me link and job alerts, beside Browse. */}
              <EmptyJobsWaysOut userId={userId} onNavigate={navigate} />
            </>
          }
        />
      </div>
    );
  }

  // The page header (JobsHeader) owns the only search + status
  // filter — both modes render the already-filtered list. "All" groups by
  // bucket under headers; a specific status renders a flat list.
  const listView = visibleApps.length === 0 && hiddenCount > 0 ? (
    <AllCardsHidden hidden={hidden} hiddenCount={hiddenCount} />
  ) : groupByStatus ? (
    <ActivityBucketGroups
      items={visibleApps}
      getKey={(app) => app.id}
      bucketOf={appliedActivityBucket}
      renderItem={renderAppliedCard}
      labels={workingGroupWords()}
      revealKey={highlightAppId ?? null}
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
      <PagedActivityList items={visibleApps} getKey={(app) => app.id} renderItem={renderAppliedCard} revealKey={highlightAppId ?? null} />
      {/* The "That's everything here." trailing line (mirrored from
          PostedJobsTab) was removed (owner, 2026-08-30). */}
    </>
  );

  return (
    <>
      <div className="flex flex-col gap-section">
        <HideCardsLinks hidden={hidden} canHideAny={visibleApps.some(workingCardCanHide)} hiddenCount={hiddenCount} anyVisible={visibleApps.length > 0} />
        {listView}
      </div>
      <HideCardsBar hidden={hidden} />
      <ViolationDialog violations={noteViolations} where="application" onOpenChange={(o) => { if (!o) setNoteViolations(null); }} />

      {/* Withdraw confirmation — slide-up sheet with dimmed backdrop.
          Asks for a reason BEFORE confirming so the helper has to think
          about why for a beat (gentle friction) and so product gets a
          coded reason mix for the funnel without a custom event. */}
      <Sheet
        open={!!withdrawTarget}
        onOpenChange={(open) => {
          if (!open) {
            setWithdrawTarget(null);
            setWithdrawReason(null);
          }
        }}
      >
        {/* `max-w-md mx-auto` like MuteSheet — without it this sheet spans the
            full desktop width, so the four reason chips render ~700px wide
            with a 13px label floating in the middle and the confirm button
            becomes a 1400px band. Every other titled sheet in the app shares
            this same `rounded-2xl`, centered-modal treatment now
            (`side="bottom"` stopped being a floor-anchored sheet — see
            sheet.tsx's `sheetVariants`), so there's no bespoke drag handle to
            keep in sync with here: drag-to-dismiss was removed app-wide, not
            just from this one sheet. */}
        {/* Only the STRUCTURAL part of the override survives — the max height
            and inner scroll, for a sheet whose reason list plus textarea can
            outgrow a short phone. The cosmetic half (`px-5 pt-6`, a
            safe-area bottom inset written differently in each of the six
            bottom sheets, and a `border-t-0` for a top border a centred modal
            no longer has) is gone: SheetContent's shared `p-4 sm:p-5` is the
            same padding ramp DialogContent uses. */}
        <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto">
          <SheetHero title="Withdraw application?" />
          {/* JOB-138 / JOB-166 (audit 12-03): what withdrawing does, before the tap (notify_poster_on_application_withdrawn
              tells the poster; deleting the row lets you apply again while the job is open). */}
          <p className="font-sans text-ds-13 leading-relaxed mt-1" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-withdraw-what="">
            {/* FTU-0335: by first name when the card knows it. */}
            {withdrawTarget?.posterFirst
              ? wordInLang("jw.withdrawWhatNamed", `${withdrawTarget.posterFirst} gets a notice that you withdrew. You can apply again while the job is open.`, { name: withdrawTarget.posterFirst })
              : wordInLang("jw.withdrawWhat", "The person who posted it gets a notice that you withdrew. You can apply again while the job is open.")}
          </p>

          <fieldset className="mt-5 space-y-1.5" disabled={!!withdrawingAppId}>
            {/* Quiet olivewood serif prompt, exactly like
                DeclineApplicantSheet's "Choose a reason (optional)". It used
                to be a burnt-sienna uppercase line, which read as a SECOND
                eyebrow above the body — the stack the "one main title"
                decision removed everywhere else — and its wording ("Why are
                you withdrawing?") made "withdraw" the third repetition in one
                sheet, after the title and the confirm button. */}
            <legend
              className="font-sans block mb-2 text-ds-12"
              style={{ color: "hsl(var(--olivewood) / 0.8)" }}
            >
              {wordInLang("jw.withdrawReasonOptional", "Choose a reason (optional)")}
            </legend>
            {/* ONE COLUMN OF FULL-WIDTH ROWS, not a 2-column chip grid.
                Same reasoning the report dialog's picker was rebuilt on: a
                grid of variable-length prose labels cannot be tidy —
                "No longer interested" wraps to two lines while "Other" is one
                word, so the four tiles carried visibly different heights and
                the last one orphaned across the bottom of the grid. Rows give
                every label the same left edge, room to wrap without disturbing
                a neighbour, and no orphan at any count.

                The SELECTED row is `btn-grad-primary` — the glossy primary
                surface. It was a flat 10%-bark tint, i.e. a flat selected
                control, against the standing "primary and selected controls
                are glossy, never flat" rule. */}
            <div className="space-y-1.5">
              {([
                { value: "another_job", label: "Got another job" },
                { value: "schedule_conflict", label: "Schedule conflict" },
                { value: "no_longer_interested", label: "No longer interested" },
                { value: "other", label: "Other" },
              ] as Array<{ value: WithdrawReason; label: string }>).map(({ value, label }) => {
                const active = withdrawReason === value;
                return (
                  <ReasonRow
                    key={value}
                    pressed={active}
                    label={label}
                    onClick={() => {
                      hapticLight();
                      setWithdrawReason(active ? null : value);
                    }}
                  />
                );
              })}
            </div>
          </fieldset>

          {/* Byte-for-byte the action row DeclineApplicantSheet uses — the
              other destructive bottom sheet in the app: escape hatch LEFT as
              an outline button, confirm RIGHT as the filled olivewood button,
              both `flex-1 rounded-ds-md`. This sheet had drifted to the mirror
              image (destructive on the left, a flex-[2] primary "Keep
              application" on the right), so the two confirm sheets taught
              opposite muscle memory. History of the earlier swap:
              Withdraw was a full-width solid red
              `lg` bar with elevation and "Keep application" was a flat grey
              ghost caption, so the eye landed on the irreversible action and
              the escape hatch read as fine print. Side by side, safe action
              filled and leading — the same pair DeclineApplicantSheet uses.
              Withdraw stays enabled and validates on press, which keeps the
              "Other" detail toast in confirmWithdraw reachable. The reason
              itself is optional (JOB-166). */}
          {/* THE SHARED POPUP FOOTER. This was a hand-rolled
              `flex gap-2` row of two `flex-1` buttons — a third footer
              arrangement, alongside the stacked one every dialog uses and the
              right-aligned one they use from `sm` up. `SheetFooter` is the
              same component `DialogFooter` is, so the
              buttons now stack full-width with the primary on top on a phone
              and sit right-aligned inline on a wide screen, exactly like every
              other popup.

              The confirm was also a hand-written `hsl(var(--olivewood))` fill:
              a FOURTH primary colour in the app, after the glossy bark, the
              destructive red and the burnt sienna. Withdrawing an application
              is reversible — the helper can apply again — so it takes the
              ordinary glossy primary, not a destructive treatment. */}
          <SheetFooter className="mt-5">
            <SheetSecondaryAction
              disabled={!!withdrawingAppId}
              onClick={() => {
                setWithdrawTarget(null);
                setWithdrawReason(null);
              }}
            >
              Cancel
            </SheetSecondaryAction>
            <SheetPrimaryAction
              disabled={!!withdrawingAppId}
              aria-busy={!!withdrawingAppId}
              onClick={confirmWithdraw}
            >
              {withdrawingAppId ? "Withdrawing…" : "Confirm withdrawal"}
            </SheetPrimaryAction>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
};
