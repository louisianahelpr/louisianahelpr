import { lazy, Suspense, useContext, useState } from "react";
import { JobStepMenuContext } from "@/components/job-card/jobStepMenu";
import { CheckCircle2, XCircle, AlertTriangle, MessageCircle, MessageSquare, Image, HelpCircle } from "lucide-react";
import { JobStepCard } from "@/components/job-card/JobStepCard";
import { JobActionChip, JobStepPrimaryButton } from "../../../../components/job-card/JobActionRow";
import { SosShareButton, SosShareSheet, sosOffered, sosOfferedForCrew } from "@/components/SosShareButton";
import { PhotoProofDialog } from "@/components/PhotoProof";
import { Dialog, DialogContent, DialogFooter, DialogHero, DialogPrimaryAction, DialogSecondaryAction } from "@/components/ui/dialog";
import DeadlineCountdown from "@/components/job-card/DeadlineCountdown";
import { CompletionChoiceSheet } from "@/pages/posts/CompletionChoiceSheet";
import { RELEASE_ACTION } from "@/lib/releaseCopy";
import { shouldShowDisputeLink } from "@/components/jobs/DisputeLink";
import { noShowReportOpen } from "@/lib/noShowOpens";
import { arrivalEstablished } from "@/lib/arrivalGate";
import { APPROVAL_WINDOW_HOURS, hoursToMs } from "../../../../../supabase/functions/_shared/escrowTiming";
import {
  STALLED_APPROVE_DETAIL_TITLE,
  STALLED_APPROVE_DISABLED_DETAIL,
  STALLED_APPROVE_DISABLED_REASON,
} from "../../../../../supabase/functions/_shared/stalledCompletion";
import { PosterConfirmationPrimary } from "./PosterConfirmationPrimary";
import { isSellForMeJob } from "@/lib/declutter/sellForMe";
import { posterStalledNotice, recentArrivalNearMiss, type PosterStepCtx } from "./posterStepContract";
import { workIsBackWithHelper } from "@/components/job-card/activityFilters";
import { FORMER_MEMBER_LABEL } from "@/lib/deletedPerson";
import { wordInLang } from "@/lib/i18n/inLang";
import { canAskForRefund } from "@/lib/refundRequests";
import { useRefundsOn } from "@/components/refund/RefundsSwitch";
import { RefundAskChip } from "@/components/refund/RefundAskChip";
import { useRefundWaiting } from "@/components/refund/useRefundWaiting";
import { AUTO_APPROVE_LABEL } from "@/lib/autoApproveLabel";

// Only a Sell it for me job draws it, and it brings Declutter's selling code (SPQ-03).
const SellForMeListingsWaiting = lazy(() => import("@/components/declutter/SellForMeListingsWaiting").then((m) => ({ default: m.SellForMeListingsWaiting })));
const RefundRequestDialog = lazy(() => import("@/components/refund/RefundRequestDialog").then((m) => ({ default: m.RefundRequestDialog })));

/**
 * POSTER STEP 3 — the job is underway (or in a revision).
 *
 * The poster's counterpart to the helper's OnSite / Working / Submitted steps,
 * and the state where the slots earn their keep:
 *
 *   ask      — nothing here any more. The Helpr's proof photos used to fill it
 *              as a two-column panel ABOVE the row; owner item 10 (2026-09-19)
 *              made "before & after pictures" a BUTTON on the same row as the
 *              other action buttons, so the gallery is now the `Photos` chip
 *              and its dialog. It still appears at the moment the poster is
 *              asked to release money against it, and is still read-only.
 *   primary  — the ONE vouch this step wants: Confirm they've arrived, then
 *              Confirm they're working. They are mutually exclusive by their
 *              own gates, so the card never draws two. It leads the card's
 *              ONE action row (owner, 2026-09-14, VN-21).
 *   actions  — SOS · No-Show · Dispute · Message · Approve, beside it on that
 *              row. Order globally: danger left, Message middle, Approve
 *              right — the escalation and the release of money never land next
 *              to each other under a thumb.
 *   footnote — why Review and Tip are not here yet.
 */
export function InProgressStep(ctx: PosterStepCtx) {
  // The proof gallery is a dialog off the row now (owner item 10), so the step
  // owns its open state. It is the only state this step has: everything that
  // must outlive a re-render is still the container's (PosterStepCtx).
  const [photosOpen, setPhotosOpen] = useState(false);
  // Owned here, not by the chip: the chip lives inside the row's `More`
  // panel, which unmounts when it closes (see SosShareButton).
  const [sosOpen, setSosOpen] = useState(false);
  /* ── OWNER ITEM 7, SECOND PASS (2026-09-19): "trim to one sentence. rest
   *    behind the tap." ──────────────────────────────────────────────────────
   *
   * THE DESIGN PROBLEM: the control this notice explains is DISABLED, so it
   * cannot be the thing that receives the tap — and making a disabled primary
   * tappable is the anti-pattern this card already rejected twice (OpenStep's
   * greyed Boost chip that "invited a tap and an explanation", PayoutPrimary's
   * disabled twin carrying an instruction).
   *
   * THE HOUSE ANSWER, and it was decided on THIS step nine hours earlier: owner
   * item 10 moved the proof gallery off a panel above the row and onto the row
   * as a `Photos` chip that opens a dialog. Same shape here — a quiet chip
   * beside the disabled box, opening a dialog from the shell's `dialogs` slot
   * (portalled, zero layout cost). It reuses `JobActionChip` + `DialogHero`,
   * adds no new control type, and keeps the VN-21 one-row contract: the row's
   * ONE primary is still the disabled stalled box.
   *
   * WHY NOT AN INLINE EXPANDER (the `ApplyEarningsBreakdown` "see the math"
   * pattern, which is the other house disclosure): its trigger is a button, and
   * the only place to put it is the row's `note` host — which sits ABOVE
   * `[data-job-step-row]`. A button there is a card control outside the single
   * action row, which is exactly what `jobStepOneRow.test.tsx` fails on.
   */
  const [whyOpen, setWhyOpen] = useState(false);
  const onJobPage = useContext(JobStepMenuContext) !== null;
  // Board 141 (Q2272): "Ask for a refund", behind the refund_requests switch.
  const [refundOpen, setRefundOpen] = useState(false);
  const refundsOn = useRefundsOn();
  const {
    job,
    userId,
    helperNames,
    completingJobId,
    confirmingArrivalJobId,
    confirmingWorkingJobId,
    instantReleaseOn,
    navigate,
    onComplete,
    onNoShow,
    onDispute,
    onConfirmArrival,
    onConfirmWorking,
    onActionComplete,
    completionSheetOpen,
    setCompletionSheetOpen,
    completionStartMode = "choice",
    openRevisionSheet,
  } = ctx;

  // VN-33(b): also when the Helpr was refused as a little too far from a map
  // pin that may be wrong (within a mile, last 12h) — the poster at the real
  // door is the one who can say they're there. Same 12h window as the trigger.
  // The predicate itself lives beside the confirmation ladder that shares it.
  const recentNearMiss = recentArrivalNearMiss(job);
  // THE TWO VOUCHES ARE A LADDER NOW, not two independent `show*` flags — see
  // `posterConfirmationRung`. Two things were wrong with the flags:
  //
  //   1. each one disappeared the instant it was taken, so a poster who had
  //      already confirmed saw an empty primary slot and reported that the
  //      buttons did not exist (owner, 2026-09-19);
  //   2. BOTH tested `job.status === "in_progress"` LITERALLY, while
  //      `derivePosterStep` routes `revision_requested` to this same step — so
  //      a job in revision silently lost both confirmations. The ladder reads
  //      the DERIVED step, which is why this file no longer mentions the raw
  //      status here (owner item 6b).
  //
  // `showNoShow` below still reads `job.status` on purpose: it is a different
  // control with a different rule, and nobody asked for it to change.

  // Owner's rule: No-Show is tied to the CLOCK, not to whether the helper
  // accepted — hidden until the scheduled start time has come and gone.
  // VN-33(b): a Helpr whose location was recorded near the job in the last
  // 12h may be standing at the real door of a wrong pin — the server refuses a
  // no-show then (helper_near_miss_pending), so don't offer it.
  const showNoShow =
    !job.is_group_job && // report_helper_no_show refuses a crew: no one helper_id (JOBS-4).
    job.status === "in_progress" &&
    !job.poster_completed_at &&
    // JOB-254 (audit 12-03): an ESTABLISHED arrival (verified by location, or the poster's own Confirm), never the
    // Helpr's bare I've arrived claim, which mark_helper_arrival records from any distance. report_helper_no_show
    // GUARD 0 reads the same rule (20261206163413); a claim near the pin is still covered by recentNearMiss.
    !arrivalEstablished(job) &&
    !recentNearMiss &&
    // FTU-0402: the same clock the status line, NoShowDialog and report_helper_no_show use (start + 30 min),
    // so the chip never opens a dialog whose Confirm is still greyed.
    noShowReportOpen(job.date_needed, job.start_time);
  // SOS: the shared both-sides rule (on site, until the job is done). JOB-257: a crew job's own stamps belong to
  // nobody, so its SOS follows the roster: any member on the way or on site and not done.
  const showSos = job.is_group_job ? sosOfferedForCrew(ctx.crewRoster, job) : sosOffered(job);
  const showApprove = !!job.helper_completed_at;
  // JOB-287 (audit 12-03): while a refund request waits for the Helpr's answer, create-payment refuses the release
  // (trg_refuse_payout_pending_while_refund_requested), so Approve is drawn disabled with the reason, as the job page
  // takes it off its row (posterPageActions refundOpen). The same cached read as RefundAskChip and the panel.
  const refundWaiting = useRefundWaiting(job.id, refundsOn && showApprove && !job.poster_completed_at && !job.is_group_job);
  // The chip and the box it explains share ONE predicate (`posterStalledNotice`
  // reads the rung itself), so the card can never offer an explanation of a
  // notice that is not on screen — or hide the explanation of one that is.
  const stalled = posterStalledNotice(job);
  // Dispute only where the shared predicate already allows it (an open revision
  // on the customer side) — no new dispute surface.
  const showDispute = shouldShowDisputeLink(job, "customer");
  const hasProof = (job.proof_before_urls?.length ?? 0) > 0 || (job.proof_after_urls?.length ?? 0) > 0;

  const helperFirst = ((job.helper_id && helperNames?.[job.helper_id]) || "").trim().split(/\s+/)[0] || null;
  const refundWaitReason = helperFirst
    ? wordInLang("jw.refundWaitingOn", `Waiting on ${helperFirst}'s answer to your refund request`, { name: helperFirst })
    : wordInLang("jw.refundWaiting", "Waiting on your Helpr's answer to your refund request");
  // A crew job has no one `helper_id` (null): its words name the crew, never "your Helpr" or the deleted-account
  // label (audit 2026-10-28 A2-B7 / A2-C35). Guard: src/test/crewCopyNamesTheCrew.test.tsx.
  const crew = !!job.is_group_job;
  const crewReportable = crew && job.status === "in_progress" && !showApprove && !job.poster_completed_at
    && (ctx.crewRoster ?? []).some((m) => !!m.helper_arrived_at || !!m.helper_completed_at);
  const messageHelpr = () => navigate(job.helper_id ? `/messages?jobId=${job.id}&userId=${job.helper_id}` : "/messages");
  // Offered only where the server would take it (a one-time, single-Helpr
  // job under way, money held); the chip itself stands down while a request
  // already waits, whose state shows below the row (RefundRequestPanel).
  const showRefund = refundsOn && canAskForRefund(job, userId, null);

  const awaitingApproval =
    !!job.helper_completed_at && !job.poster_completed_at && !job.revision_requested_at;

  return (
    <JobStepCard
      side="poster"
      step="in_progress"
      /* APPROVE IS THE ROW'S PRIMARY once the Helpr marks it done (owner,
         2026-10-08: "approve should be a primary button to the right of more";
         contract step 10). Disabled "Approved" once released. F33: "Approve and release", the
         sheet's own words (src/lib/releaseCopy.ts); never "Pay", the poster already paid. */
      primary={
        showApprove ? (
          <JobStepPrimaryButton
            icon={CheckCircle2}
            label={job.poster_completed_at ? "Approved" : completingJobId === job.id ? "Releasing…" : RELEASE_ACTION /* JOB-301 */}
            ariaLabel={
              job.poster_completed_at
                ? "Approved — you already released payment for this job"
                : refundWaiting
                  ? refundWaitReason
                  : `${RELEASE_ACTION}: accept the work and release the money to ${crew ? "your crew" : "your Helpr"}`
            }
            tone={job.poster_completed_at ? "done" : "primary"}
            disabled={completingJobId === job.id || !!job.poster_completed_at || refundWaiting}
            onClick={() => {
              if (!job.poster_completed_at) setCompletionSheetOpen(true);
            }}
          />
        ) : (
          /* Nothing to confirm or approve yet (owner, 2026-10-21): talking to the Helpr. A confirmation box or
             the stalled box claims the slot over this the moment it applies; No-Show stays a chip in More. */
          <JobStepPrimaryButton icon={MessageSquare} label={helperFirst ? `Message ${helperFirst}` : crew ? "Message your crew" : "Message your Helpr"} onClick={messageHelpr} />
        )
      }
      primaryChipKey={showApprove ? undefined : "message"}
      notice={
        <>
          {/* ONE ROW, PRIMARY IN THE DARK GREEN (owner, 2026-09-14, VN-21:
              "confirm they're working, no show, message etc — all of these
              buttons need to be on 1 line not multiple"; ruled: the primary is
              the dark green button, the others beside it). This box claims the
              row's primary slot from here — it renders in `notice` only
              because its REASON line has to reach the row's note host, and
              only a child of the shell can portal into it.

              NOTE the arrival tap DOES gate the helper again: since VN-33
              (owner, 2026-09-14) the Helpr cannot start working or mark the job
              complete until the server has verified their location AND this is
              tapped. The working confirmation still gates nothing. */}
          <PosterConfirmationPrimary
            job={job}
            step="in_progress"
            helperWorking={ctx.helperWorking}
            helperFirstName={helperFirst}
            confirmingArrivalJobId={confirmingArrivalJobId}
            confirmingWorkingJobId={confirmingWorkingJobId}
            onConfirmArrival={onConfirmArrival}
            onConfirmWorking={onConfirmWorking}
          />
          {/* FTUD-106: a Sell it for me job points at its listings before Approve and release. */}
          {isSellForMeJob(job.category) && <Suspense fallback={null}><SellForMeListingsWaiting job={job} /></Suspense>}
          {/* The "Is the Helpr working?" prompt was REMOVED here (owner,
              2026-09-11: "not needed. these are also on the tracker"). It
              labelled the "Confirm they're working" button that sits directly
              under it, so it asked the question the button already answers,
              while the tracker beside it already shows which step is current. */}
          {/* The deadline reads the shared constant (24h). Past it Helpr support
              steps in; nothing releases on a timer (owner 2026-10-23). */}
          {refundWaiting && (
            <p className="text-ds-12 text-muted-foreground" data-approve-refund-wait="">{refundWaitReason}</p>
          )}
          {awaitingApproval && instantReleaseOn && (
            <div
              className="flex items-center gap-2 text-ds-11 px-2.5 py-1.5 rounded-ds-sm"
              style={{ background: "hsl(var(--bark) / 0.08)", color: "hsl(var(--bark))" }}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="font-medium">
                {`"${AUTO_APPROVE_LABEL}" is on, so the work is approved for you within minutes.`} If something's wrong, tap Something's not right now.
              </span>
            </div>
          )}
          {awaitingApproval && !instantReleaseOn && job.helper_completed_at && (
            <DeadlineCountdown
              deadline={new Date(new Date(job.helper_completed_at).getTime() + hoursToMs(APPROVAL_WINDOW_HOURS)).toISOString()}
              expiredText="You can still approve. Helpr support will check in, and your payment stays held."
              // One line (owner). The Approve sheet itself walks through
              // release vs revision, so the banner only owes the deadline and
              // its consequence.
              // JOB-300: one wording for the clock, and it says the money stays held.
              consequenceText="left to check the work. Your money stays held until you approve."
              inline
              variant="warning"
            />
          )}
        </>
      }
      actions={[
        showSos ? <SosShareButton key="sos" onOpen={() => setSosOpen(true)} /> : null,
        showNoShow ? (
          <JobActionChip
            key="noshow"
            icon={XCircle}
            // F272 (audit 11-10): sentence case, as every other control.
            label="No-show"
            ariaLabel="No-show — report that the Helpr never turned up"
            tone="danger"
            onClick={() => onNoShow(job.id)}
          />
        ) : null,
        showDispute ? (
          <JobActionChip
            key="dispute"
            icon={AlertTriangle}
            label="Dispute"
            ariaLabel="Dispute — something wrong? open a dispute about this job"
            tone="danger"
            onClick={() => onDispute(job)}
          />
        ) : null,
        /* FTU-0401: the closed card shows "Something's not right" under Approve; once opened the card stops drawing
           that line, so the fix form stays one tap away here (More). */
        /* JOBS-08: not on the job page, whose own menu lists it already (JobPage "not-right"): it was there twice. */
        showApprove && !job.poster_completed_at && openRevisionSheet && !onJobPage ? (
          <JobActionChip
            key="notright"
            icon={AlertTriangle}
            label={wordInLang("jp.notRight", "Something's not right")}
            ariaLabel={crew
              ? wordInLang("jp.notRightAriaCrew", "Something's not right: ask your crew to fix it before you approve")
              : wordInLang("jp.notRightAriaHelpr", "Something's not right: ask your Helpr to fix it before you approve")}
            tone="neutral"
            onClick={openRevisionSheet}
          />
        ) : null,
        /* JWO-23: a crew under way, before the last member finishes: the same report, about the whole job. One member's
           finished part has its own under their row (CrewProblem). */
        crewReportable ? (
          <JobActionChip
            key="crew-problem"
            icon={AlertTriangle}
            label={wordInLang("jw.crewProblem", "Something's not right")}
            ariaLabel={wordInLang("jw.crewProblemMenuAria", "Something's not right: report a problem with your crew's work")}
            tone="neutral"
            onClick={() => onDispute(job)}
          />
        ) : null,
        showRefund ? <RefundAskChip key="refund" jobId={job.id} onOpen={() => setRefundOpen(true)} /> : null,
        /* THE PROOF PHOTOS, as a button on the row (owner item 10,
           2026-09-19: "before & after pictures" belongs with the other action
           buttons). Same gate the panel above the row had — the Helpr has
           marked the job done AND there is something to look at — so this
           changes WHERE the proof is, never WHEN it is offered. A chip with an
           empty gallery behind it would be a dead-end tap. */
        showApprove && hasProof ? (
          <JobActionChip
            key="photos"
            icon={Image}
            label="Photos"
            ariaLabel={`Photos — ${crew ? "your crew" : "your Helpr"}'s before and after proof photos; check these before you approve`}
            tone="neutral"
            onClick={() => setPhotosOpen(true)}
          />
        ) : null,
        /* THE REST OF THE STALLED NOTICE, behind one tap (owner item 7, second
           pass). `neutral` is the row's SUPPORTING tone — this neither decides
           anything nor destroys anything, and it must not compete with the
           No-Show chip beside it, which is the poster's real move here. */
        stalled ? (
          <JobActionChip
            key="why"
            icon={HelpCircle}
            // Audit 11-21 (L28): "Why?" alone did not say what it opens.
            label="What happens next?"
            ariaLabel="What happens next? While this job waits, and what your payment is doing"
            tone="neutral"
            onClick={() => setWhyOpen(true)}
          />
        ) : null,
        <JobActionChip
          key="message"
          icon={MessageCircle}
          label="Message"
          ariaLabel="Message Helpr"
          tone="message"
          // Straight into the thread with THIS helpr on THIS job.
          onClick={messageHelpr}
        />,
      ]}
      /* No footnote: nothing sits below the row (owner, 2026-10-08). "Approve &
         Pay" says the release; Review and Tip appear on the Done card. */
      dialogs={
        <>
          <SosShareSheet jobId={job.id} open={sosOpen} onOpenChange={setSosOpen} />
          {refundsOn && refundOpen && (
            <Suspense fallback={null}>
              <RefundRequestDialog
                open={refundOpen}
                onOpenChange={setRefundOpen}
                job={job}
                helperName={job.helper_id ? helperNames[job.helper_id] || "your Helpr" : FORMER_MEMBER_LABEL}
                userId={userId}
              />
            </Suspense>
          )}
          {/* Rendered last and occupying no layout (JobStepCard `dialogs`), so
              the gallery costs the row nothing. */}
          <PhotoProofDialog
            open={photosOpen}
            onOpenChange={setPhotosOpen}
            beforeUrls={job.proof_before_urls || []}
            afterUrls={job.proof_after_urls || []}
          />
          {/* The stalled notice's detail. It REPEATS the visible sentence at
              the top rather than only showing the remainder: someone who taps
              "Why?" has usually stopped reading the line above it, and the two
              halves are one explanation. Both strings come from the sweep's own
              module, so the card and the cron can never tell different stories.
              There is nothing for the poster to DO here, so the footer holds a
              dismiss and nothing else — the shared shape's "dismiss only" case,
              not an exemption from it. Leaving the X as the sole exit would
              have made this the one popup in the app without a 44px way out,
              which is the same inconsistency the owner reported in item 9. */}
          <Dialog open={whyOpen} onOpenChange={setWhyOpen}>
            <DialogContent>
              <DialogHero title={STALLED_APPROVE_DETAIL_TITLE} />
              <div className="space-y-2">
                <p className="font-sans text-ds-13 leading-relaxed" style={{ color: "hsl(var(--ink-deep))" }}>
                  {STALLED_APPROVE_DISABLED_REASON}
                </p>
                <p className="font-sans text-ds-13 leading-relaxed" style={{ color: "hsl(var(--olivewood))" }}>
                  {STALLED_APPROVE_DISABLED_DETAIL}
                </p>
              </div>
              <DialogFooter>
                <DialogSecondaryAction onClick={() => setWhyOpen(false)}>Close</DialogSecondaryAction>
                {/* FTU-0387: the detail names Mark done and release, which lives on the job page; this is the way there. */}
                <DialogPrimaryAction data-stalled-open-job="" onClick={() => { setWhyOpen(false); navigate(`/jobs/${job.id}`); }}>Open the job</DialogPrimaryAction>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          {showApprove ? (
          <CompletionChoiceSheet
            open={completionSheetOpen}
            jobId={job.id}
            jobTitle={job.title}
            helperId={job.helper_id}
            helperName={crew ? "Your crew" : job.helper_id ? helperNames[job.helper_id] || "Helpr" : FORMER_MEMBER_LABEL /* Q369: helper deleted their account */}
            userId={userId}
            proofBeforeUrls={job.proof_before_urls || []}
            proofAfterUrls={job.proof_after_urls || []}
            jobPrice={!job.is_group_job && !(job.urgent_fee && job.urgent_fee > 0) ? job.budget : null}
            groupJob={!!job.is_group_job}
            onClose={() => setCompletionSheetOpen(false)}
            onConfirm={() => onComplete(job.id)}
            onRevisionSubmitted={onActionComplete}
            startMode={completionStartMode}
            onReportProblem={() => onDispute(job)}
            fixOwed={workIsBackWithHelper(job)}
            busy={completingJobId === job.id}
          />
          ) : null}
        </>
      }
    />
  );
}
