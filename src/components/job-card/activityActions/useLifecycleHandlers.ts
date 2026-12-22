import { supabase } from "@/integrations/supabase/client";
import { confirmConsequential } from "@/lib/toastPolicy";
import { lifecycleErrorMessage, rpcErrorMessage } from "@/lib/lifecycleErrors";
import { MissingRowCountError, WriteRejectedError, unwrapMutation } from "@/lib/mutationResult";
import { confirmPosterArrival } from "@/lib/posterArrival";
import { report } from "@/lib/errorLogger";
import { functionInvokeError } from "@/lib/supabaseResult";
import { userFacingError } from "@/lib/userFacingError";
import { arrivalEstablished, arrivalGateMessage } from "@/lib/arrivalGate";
import { toast } from "sonner";
import { formatName } from "@/lib/utils";
import { hapticLight, hapticMedium, hapticSuccess, hapticError } from "@/lib/haptics";
import { safeStorage } from "@/lib/safeStorage";
import { fireSuccessMoment } from "@/lib/successMoment";
import { trackJobCompleted } from "@/lib/jobCompletedEvent";
import { hasRequiredProof, requiredProof } from "@/lib/photoProofPolicy";
import { crewNobodyLeft } from "@/lib/crewNobodyLeft";
import { posterFirstName } from "@/lib/deletedPerson";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";
import { announceTransition } from "@/components/whatNext/HelperDoneWhatNext";
import { hasJobStarted } from "@/lib/dateUtils";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { User as SupaUser } from "@supabase/supabase-js";
import type { Job, AppliedApp } from "@/components/job-card/activityConstants";
import type { OptimisticJobCache } from "./types";
import { AUTO_APPROVE_LABEL } from "@/lib/autoApproveLabel";
import type { CompletionPromptTarget } from "@/components/job-card/activityConstants";

/**
 * JOBS-5: a no-show is reported after the start, and a hire is refused within 15 minutes of the start
 * (job_starts_too_soon), so "your job is open again, pick another applicant" could not happen on that date,
 * and auto-expire-jobs cancels the listing once it expires.
 */
const NO_SHOW_NEXT = "To hire someone else, pick a new date on the job right away. Otherwise it's cancelled and you get a full refund.";

/**
 * JOB-428 (audit 12-03): the rungs report_helper_no_show can return. The poster's toast is the same for every rung
 * (a second report's 7-day restriction is another member's account standing, told only to the Helpr); an action
 * outside this list is reported, so a rename in SQL is still seen.
 */
const NO_SHOW_RUNGS = ["warning", "final_warning", "pending_ban_review", "permanent_ban"];

/**
 * Dependencies for the in-progress → completion → review lifecycle handlers,
 * extracted verbatim from useActivityActions. Cache helpers, per-action state
 * setters and the parent data (postedJobs/appliedApps/helperNames/…) are
 * passed in so every handler behaves identically to its in-hook original.
 */
export interface LifecycleHandlersDeps extends OptimisticJobCache {
  user: SupaUser | null;
  postedJobs: Job[];
  appliedApps: AppliedApp[];
  refresh: () => void | Promise<unknown>;
  setStatusFilter: (filter: string) => void;
  helperNames: Record<string, string>;
  completedJobMeta: Record<string, { tipped: boolean; reviewed: boolean; crewToReview?: Array<{ id: string; name: string }> }>;
  setCompletingJobId: Dispatch<SetStateAction<string | null>>;
  setReportingNoShow: (v: boolean) => void;
  setNoShowJobId: (id: string | null) => void;
  setCancelDialogJob: (job: Job | null) => void;
  setCompletionPromptJob: (v: CompletionPromptTarget | null) => void;
  setReviewTarget: (v: { id: string; name: string } | null) => void;
  setReviewJob: (job: Job | null) => void;
  setConfirmingArrivalJobId: (id: string | null) => void;
  setConfirmingWorkingJobId: (id: string | null) => void;
  /**
   * Synchronous in-flight guard for completeJob (release payment). Lives in
   * the calling hook because this factory is re-created every render;
   * `completingJobId` is state, so two taps in one frame both read null.
   */
  completeInFlight: MutableRefObject<Set<string>>;
  /** JOB-232: an in-app route change (react-router). Absent: a plain page load (tests, a caller outside a router). */
  /** In-app navigation (react-router). Without it, a pushState + popstate the router hears. */
  navigate?: (to: string) => void;
}

/**
 * FTU-0403 (audit 12-03): once the Helpr is on the way, the poster can't cancel, and the toast used to stop there.
 * It now names who is coming and says what to do instead (Message, or Helpr support for the payment).
 */
export function cancelBlockedMessage(first: string | null, trackingStatus: string, crew = false): string {
  const who = crew ? "Your crew" : first || "Your Helpr";
  const them = crew ? "your crew" : first || "them";
  const where = trackingStatus === "on_the_way" ? "already on the way" : "already there";
  return `${who} is ${where}, so this job can't be cancelled here. Message ${them}, or tell Helpr support and we'll sort out the payment.`;
}

export function createLifecycleHandlers(deps: LifecycleHandlersDeps) {
  const {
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
  } = deps;

  const tryCancelJob = async (job: Job) => {
    // A crew (JOBS-3): only members still on the roster count. A member reported a no-show after tapping
    // "on my way" left a tracking row behind, and must not block the poster's cancel once nobody is left
    // (crewNobodyLeft). Read fails closed like the tracking read below.
    let crewOnRoster: string[] | null = null;
    if (job.is_group_job) {
      const { data: roster, error: rosterErr } = await supabase.from("group_job_helpers").select("helper_id").eq("job_id", job.id);
      if (rosterErr) {
        report(rosterErr, { tags: { area: "activity", op: "tryCancelJob.rosterRead" }, context: { jobId: job.id } });
        hapticError();
        toast.error("We couldn't check this job's status. Please try again in a moment.", { duration: 5000 });
        return;
      }
      crewOnRoster = (roster ?? []).map((r) => r.helper_id).filter((id): id is string => !!id);
      if (crewOnRoster.length === 0) {
        // Nobody is left (every member was a no-show): the dialog says all of the money comes back
        // (CancellationDialog nobodyLeft), from THIS server read, never a roster map that may not have loaded.
        setCancelDialogJob({ ...job, crewNobodyLeft: crewNobodyLeft(job.status, [], true, hasJobStarted(job.date_needed, job.start_time)) } as Job);
        return;
      }
    }
    let trackingQuery = supabase.from("job_tracking").select("status").eq("job_id", job.id);
    if (crewOnRoster) trackingQuery = trackingQuery.in("helper_id", crewOnRoster);
    const { data: tracking, error: trackingErr } = await trackingQuery.order("created_at", { ascending: false }).limit(1);
    // Fail CLOSED: if we can't read the tracking status we cannot prove the
    // Helpr isn't already en route/working, so block the cancel rather than
    // silently letting a false-negative through (the guard is the only thing
    // stopping a poster cancelling a job the Helpr has already started).
    if (trackingErr) {
      report(trackingErr, { tags: { area: "activity", op: "tryCancelJob.trackingRead" }, context: { jobId: job.id } });
      hapticError();
      toast.error("We couldn't check this job's status. Please try again in a moment.", { duration: 5000 });
      return;
    }
    const trackingStatus = tracking?.[0]?.status;
    if (trackingStatus && ["on_the_way", "arrived", "working", "done"].includes(trackingStatus)) {
      hapticError();
      const first = (!job.is_group_job && job.helper_id ? (helperNames[job.helper_id] ?? "") : "").trim().split(/\s+/)[0] || null;
      toast.error(cancelBlockedMessage(first, trackingStatus, !!job.is_group_job), { duration: 8000 });
      return;
    }
    setCancelDialogJob(job);
  };

  // JOB-317: the offer belongs to the poster's approval that completes the job (bothDone). It sat in the !bothDone
  // branch, which a poster's normal approval never reaches. In-app navigation, never a full reload.
  const goTo = (to: string) => {
    if (deps.navigate) {
      deps.navigate(to);
      return;
    }
    // The router listens for popstate and re-reads the URL, so this moves in the app with no full reload.
    window.history.pushState(null, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  };
  const offerInstantRelease = async (jobId: string) => {
    // One-time Instant Release offer (owner, 2026-08-24): the toggle
    // lives on the Auto-Tip page where nobody stumbles onto it — the
    // moment adoption actually happens is right after a poster's second
    // smooth approval. Offered once, tracked locally; every guard fails
    // toward silence (a missed offer costs nothing, a nagging one does).
    try {
      const OFFER_KEY = "helpr_instant_release_offered";
      if (user?.id && !safeStorage.getItem(OFFER_KEY)) {
        const [{ count }, { data: prof }] = await Promise.all([
          supabase.from("jobs").select("id", { count: "exact", head: true })
            .eq("customer_id", user.id).eq("status", "completed"),
          supabase.from("profiles").select("auto_release_on_complete")
            .eq("user_id", user.id).maybeSingle(),
        ]);
        if ((count ?? 0) >= 2 && !prof?.auto_release_on_complete) {
          safeStorage.setItem(OFFER_KEY, new Date().toISOString());
          toast("Enjoying smooth jobs?", {
            description:
              // V-333: the switch's own name (was "Instant Release").
              `Turn on "${AUTO_APPROVE_LABEL}" to approve automatically when your Helpr marks done with photo proof. They're paid 3 days later.`,
            duration: 10_000,
            action: { label: "Turn it on", onClick: () => goTo("/profile?tab=auto_tip") },
          });
        }
      }
    } catch (err) {
      // Non-fatal — the perk offer is a nice-to-have.
      report(err, { severity: "warning", tags: { area: "activity", op: "completeJob.perkOffer" }, context: { jobId } });
    }
  };

  /**
   * `posterFinishes` (owner 11-10, "Mow and Weed Eat"): the poster marks the job done and releases the money with no
   * done from the Helpr, past the job's day (create-payment checks poster_finish_job_refusal). Same release, same
   * completion moment and prompts; a refusal shows the server's own words.
   */
  const completeJob = async (jobId: string, opts?: { posterFinishes?: boolean }) => {
    // Same-frame double tap: both calls share one render's closure, so only
    // the ref sees the first. Cleared in `finally` below.
    if (completeInFlight.current.has(jobId)) return;
    completeInFlight.current.add(jobId);
    setCompletingJobId(jobId);
    const isHelper = appliedApps.some(a => a.job_id === jobId && a.helper_id === user?.id);
    try {
      if (isHelper) {
        const job = appliedApps.find(a => a.job_id === jobId)?.job;
        if (job) {
          // ARRIVAL, not a second proximity check.
          //
          // This used to re-run a live 500ft GPS check at wrap-up time, with a
          // fallback that read `job_checkins` — a table nothing in the app has
          // ever written (0 rows in prod). So the fallback could never fire,
          // and a helper who had walked back to their van, or was inside a
          // metal building, was hard-blocked from the write that gets them
          // paid — and pointed at a "Check In with Photo" control that does
          // not exist anywhere in the codebase.
          //
          // Stepping away at the END of a job is normal and is not evidence of
          // fraud. What matters is that they WERE there, which the arrival
          // ladder records at the moment it was true: server-verified GPS AND
          // the poster's "Confirm they've arrived" — both, since VN-33 (owner,
          // 2026-09-14; see arrivalGate.ts). The same rule is enforced by
          // enforce_helper_completion_gates and create-payment's release, so
          // this is the message, not the gate.
          const { data: arrivalRow, error: arrivalErr } = await supabase
            .from("jobs")
            .select("helper_arrived_at, helper_arrival_verified_at, poster_confirmed_arrival_at, helper_arrival_near_miss_at")
            .eq("id", jobId)
            .single();
          // Fails CLOSED (read error → can't prove arrival → block), but never
          // silently: surface it so a transient failure that's wrongly
          // blocking a legit completion is traceable.
          if (arrivalErr) {
            report(arrivalErr, { tags: { area: "activity", op: "completeJob.arrivalRead" }, context: { jobId } });
          }
          if (!arrivalEstablished(arrivalRow)) {
            hapticError();
            toast.error(arrivalGateMessage(arrivalRow), { duration: 8000 });
            return;
          }

          // ONE shared proof rule (photoProofPolicy): before & after photos
          // on every job — the same predicate the payout CTA and the
          // tracker's Done step enforce. This re-check used to require only
          // after-photos on $50+ jobs, a third variant of the rule that let
          // a completion slip through a gate the buttons claimed to hold.
          {
            const { data: jobData, error: proofErr } = await supabase
              .from("jobs")
              .select("proof_before_urls, proof_after_urls")
              .eq("id", jobId)
              .single();
            // Fails CLOSED (read error → treated as missing proof → block the
            // completion), but report it so the failure isn't invisible.
            if (proofErr) {
              report(proofErr, { tags: { area: "activity", op: "completeJob.proofRead" }, context: { jobId } });
            }
            if (!hasRequiredProof(job, jobData?.proof_before_urls, jobData?.proof_after_urls)) {
              hapticError();
              toast.error(requiredProof(job).reason, { duration: 6000 });
              return;
            }
          }
        }
      }
      const { data, error } = await supabase.functions.invoke("create-payment", {
        body: opts?.posterFinishes ? { action: "release", jobId, posterFinishes: true } : { action: "release", jobId },
      });
      if (error) throw await functionInvokeError(error);
      if (data?.error) throw new Error(data.error);
      // Idempotent replay guard: a duplicate release (double tap, retry after
      // a lost response, a second device) answers with `alreadyReleased` or
      // `alreadyConfirmed` — see the `alreadyDone` early-return in
      // supabase/functions/create-payment/index.ts's release action, whose
      // response also sets `bothDone: true` when `alreadyReleased` so old
      // clients (checking bothDone alone) still see success. Checking those
      // fields FIRST, before the bothDone branch, stops this call from
      // replaying the confetti / success-moment / tip prompt for a
      // completion that already fired them on the ORIGINAL call.
      if (data?.alreadyReleased || data?.alreadyConfirmed) {
        await refresh();
        return;
      }
      if (data?.bothDone) {
        // Analytics (Q222): this release completed the job. Once per job.
        trackJobCompleted(jobId, data, "activity", user?.id);
        hapticSuccess();
        // Premium checkmark beat on every completion (self-respects reduced
        // motion). The brand confetti below is the *extra* novelty for the
        // first 3 completions only — the two layers don't conflict (centered
        // check vs. raining particles), so this isn't a double-fire.
        fireSuccessMoment({ label: "Job completed" });
        // Brand-tinted confetti for the first 3 completed jobs — fades to
        // silent after to avoid noise on regulars.
        const { maybeCelebrate } = await import("@/lib/celebrate");
        void maybeCelebrate("first_complete", { particleCount: 120 });
        await refresh();
        setStatusFilter("completed");

        // The review prompt opens right after the tap that finished the job,
        // for BOTH sides (UX-7, owner-approved 2026-10-29: "Review prompts
        // right after I got it / Mark done"). The poster's "I got it" opens
        // review → tip → share; the Helpr's "Mark done" that completes the
        // job (the poster had already confirmed) opens review → share, with
        // no tip step (the Helpr does not tip the poster). A poster who
        // already tipped still gets the review; CompletionPrompts skips the
        // tip step for them. The reviews INSERT policy only accepts a review
        // once the job is completed and released, which is exactly bothDone.
        if (isHelper) {
          const app = appliedApps.find((a) => a.job_id === jobId && a.helper_id === user?.id);
          const doneJob = app?.job;
          if (doneJob?.customer_id) {
            hapticLight();
            setCompletionPromptJob({
              job: doneJob,
              revieweeId: doneJob.customer_id,
              // FTU-0425: "" = unknown; the prompt says "them", never "the".
              revieweeName: app?.posterName || "",
              isHelper: true,
            });
          }
        } else {
          const postedJob = postedJobs.find((j) => j.id === jobId);
          if (postedJob?.helper_id) {
            // FTU-0425: "" = unknown; the prompt says "your Helpr", never "your".
            const helperName = helperNames[postedJob.helper_id] || "";
            hapticLight();
            setCompletionPromptJob({
              job: postedJob,
              revieweeId: postedJob.helper_id,
              revieweeName: helperName,
              tipped: completedJobMeta[jobId]?.tipped === true,
              isHelper: false,
            });
          }
          await offerInstantRelease(jobId);
        }

        // Home-autopilot reminder write removed 2026-09-04 — cut, not
        // fixed. `home_maintenance_reminders` had exactly one writer (this
        // block) and zero readers anywhere in src/ or supabase/functions/:
        // nothing was ever going to notify a poster their re-booking
        // window had arrived. The table is dropped (migration
        // 20260904034410). If a real re-booking-reminder feature gets
        // built later, it needs a reader (a sweep + notification) written
        // alongside the write, not a write that has been accumulating
        // silent rows on its own since before this comment.
      } else {
        hapticMedium();
        await refresh();
        // JOB-297 (audit 12-03): the Helpr's own Mark it done says what happens next (board 81's sheet when its host is
        // mounted, else a toast). The poster-only Instant Release offer runs on the poster's bothDone path (JOB-317).
        if (isHelper) {
          const posterFirst = posterFirstName(appliedApps.find((a) => a.job_id === jobId && a.helper_id === user?.id)?.posterName);
          announceTransition(
            "done",
            posterFirst
              ? wordInLang("jw.markedDoneWaitOn", `Marked done. Waiting on ${posterFirst} to approve.`, { name: posterFirst })
              : wordInLang("jw.markedDoneWait", "Marked done. Waiting on the person who posted it to approve."),
            { jobId, at: new Date().toISOString(), posterFirst: posterFirst || null },
          );
          return;
        }
      }
    } catch (err) {
      report(err, { tags: { area: "activity", op: "completeJob" }, context: { jobId } });
      hapticError();
      // JOB-287 (audit 12-03): create-payment's own refusal (a refund request waiting, an account review, a dispute,
      // money not held) is the sentence on every path; only a database or network internal falls back.
      toast.error(
        userFacingError(
          err,
          opts?.posterFinishes || isHelper
            ? wordInLang("jw.markDoneFailed", "We couldn't mark this job done just now. Please try again.")
            : wordInLang("jw.releaseFailed", "We couldn't release the payment just now. Nothing was moved. Please try again."),
        ),
        { duration: 8000 },
      );
    } finally {
      completeInFlight.current.delete(jobId);
      setCompletingJobId((cur) => (cur === jobId ? null : cur));
    }
  };

  const resolveRevision = async (jobId: string) => {
    try {
      const { data, error } = await supabase.functions.invoke("create-payment", { body: { action: "resolve_revision", jobId } });
      if (error) throw await functionInvokeError(error);
      if (data?.error) throw new Error(data.error);
      hapticSuccess();
      toast("Revision marked as fixed");
      refresh();
    } catch (err) { report(err, { tags: { area: "activity", op: "resolveRevision" }, context: { jobId } }); hapticError(); toast.error("We couldn't resolve that revision — please try again."); }
  };


  const confirmArrival = async (jobId: string) => {
    setConfirmingArrivalJobId(jobId);
    try {
      // Optimistic: mark arrival confirmed on the card right away.
      const arrivedAt = new Date().toISOString();
      const snapshot = optimisticallyPatchJob(jobId, { poster_confirmed_arrival_at: arrivedAt });
      try {
        // The one confirm-arrival write and the Helpr's notice (src/lib/posterArrival.ts), shared with the job page.
        await confirmPosterArrival({ id: jobId, helper_id: postedJobs.find((j) => j.id === jobId)?.helper_id }, arrivedAt);
      } catch (err) {
        // unwrapMutation already reported its own rejections; report the rest.
        if (!(err instanceof WriteRejectedError || err instanceof MissingRowCountError)) report(err, { tags: { area: "activity", op: "confirmArrival" }, context: { jobId } });
        rollbackActivity(snapshot);
        hapticError();
        toast.error(lifecycleErrorMessage(err) ?? "We couldn't confirm arrival just now — please try again.");
        return;
      }
      hapticSuccess();
      toast("Arrival confirmed.");
      refresh();
    } finally {
      setConfirmingArrivalJobId(null);
    }
  };

  const confirmWorking = async (jobId: string) => {
    setConfirmingWorkingJobId(jobId);
    try {
      // Optimistic: mark "helpr working" confirmed on the card right away.
      const workingAt = new Date().toISOString();
      const snapshot = optimisticallyPatchJob(jobId, { poster_confirmed_working_at: workingAt });
      try {
        unwrapMutation(
          await supabase.from("jobs").update({ poster_confirmed_working_at: workingAt }).eq("id", jobId).select("id"),
          {
            action: "confirm the Helpr is working",
            rejectedMessage: "We couldn't confirm that — this job may have already been cancelled. Refresh the page.",
            context: { jobId },
          },
        );
      } catch (err) {
        // unwrapMutation already reported its own rejections; report the rest.
        if (!(err instanceof WriteRejectedError || err instanceof MissingRowCountError)) report(err, { tags: { area: "activity", op: "confirmWorking" }, context: { jobId } });
        rollbackActivity(snapshot);
        hapticError();
        toast.error(lifecycleErrorMessage(err) ?? "We couldn't confirm that just now — please try again.");
        return;
      }
      // JOB-229: the Helpr's "Work confirmed" notice comes from the database with the stamp
      // (trg_jobs_notify_work_confirmed, 20261217110130), so a closed tab can no longer lose it.
      hapticSuccess();
      toast("Work confirmed.");
      refresh();
    } finally {
      setConfirmingWorkingJobId(null);
    }
  };

  const handleNoShow = async (jobId: string) => {
    if (!user) return;
    setReportingNoShow(true);
    try {
      // THE SERVER NAMES THE HELPR, NOT THIS LIST (audit 2026-10-29 A2-B13). Confirm No-Show from the job page's
      // Manage job (/jobs?highlight=<id>&manage=1&tab=posted) failed with "We couldn't find the Helpr on this job":
      // the job was not in `postedJobs`, and a local lookup refused before the RPC ran. The RPC reads the job under
      // its own row lock, refuses a job with no Helpr (no_helper_assigned, worded by rpcErrorMessage) and returns
      // the struck Helpr's id, which is the one the notice below goes to. Guard: src/test/noShowFromJobPage.test.tsx.
      // Atomic via the report_helper_no_show RPC (migration 20260518140000,
      // latest 20260831183302): it locks the job row FOR UPDATE, re-checks the
      // caller is the poster, records the violation, runs the shared
      // consequence ladder, and reopens the job in ONE transaction — so the
      // consequence can never be left half-applied. There is
      // deliberately no client-side multi-step fallback: a browser cannot roll
      // back writes already committed, so the only correct path is the
      // server-side transaction. On ANY RPC error we fail closed (no partial
      // side effects) rather than re-implementing the escalation client-side.
      const { data: rpcData, error: rpcError } = await supabase.rpc("report_helper_no_show", {
        p_job_id: jobId,
      });
      if (rpcError) {
        report(rpcError, { tags: { area: "activity", op: "handleNoShow.rpc" }, context: { jobId } });
        hapticError();
        // The RPC's preconditions (funded job, start time passed, one report
        // per job) are things the poster can act on, so say which one stopped
        // them. "Please try again" was actively wrong advice for a guard that
        // will keep refusing until the start time passes.
        toast.error(
          rpcErrorMessage("report_helper_no_show", rpcError) ?? "Couldn't report the no-show — please try again.",
        );
        return;
      }
      // RPC returns a Json blob (typed as `Json` in the generated types);
      // narrow to the shape the RPC emits before reading fields.
      const { action: actionTaken = "warning" } = (rpcData ?? {}) as { action?: string };

      // Which rung did the RPC reach? Migration 20260831183302 moved the top rung: a second no-show (from a DIFFERENT
      // poster) is a reversible 7-day restriction plus admin review. "permanent_ban" stays in NO_SHOW_RUNGS for the
      // deploy-lag window when an old RPC can still return it. None of them is told to this poster (JOB-428).
      if (!NO_SHOW_RUNGS.includes(actionTaken)) {
        report(new Error(`report_helper_no_show returned an unknown action: ${actionTaken}`), { severity: "warning", tags: { area: "activity", op: "handleNoShow.action" }, context: { jobId } });
      }
      // Jobs audit 11-08 #7: report_helper_no_show (20261108202000) tells the Helpr itself, in the same transaction;
      // this client sends nothing (a closed tab used to mean no notice).
      // No client admin fan-out (Q308): create-notification refuses a
      // non-admin sending to an admin, so the old per-admin loop here never
      // delivered. report_helper_no_show pages the ban review itself.
      // Success feedback, in the same shape confirmArrival/confirmWorking use: the report landed and the Helpr is off
      // the job (the RPC reopens it).
      // JOB-428 (audit 12-03): one line for every rung. The rung (a warning, or on a second report from a DIFFERENT
      // poster a 7-day restriction pending review) is the Helpr's own account standing: the RPC tells them, never
      // this poster.
      hapticSuccess();
      const struckId = (rpcData as { helper_id?: string } | null)?.helper_id ?? postedJobs.find((j) => j.id === jobId)?.helper_id ?? null;
      const struckFirst = ((struckId && helperNames[struckId]) || "").trim().split(/\s+/)[0];
      confirmConsequential(
        `${struckFirst
          ? wordInLang("jw.noShowReportedName", `No-show reported. ${struckFirst} is off your job.`, { name: struckFirst })
          : wordInLang("jw.noShowReported", "No-show reported. Your Helpr is off your job.")} ${wordInLang("jw.noShowNext", NO_SHOW_NEXT)}`,
      );
      refresh();
    } catch (err) { report(err, { tags: { area: "activity", op: "reportNoShow" } }); hapticError(); toast.error("We couldn't report the no-show just now — please try again."); }
    finally { setReportingNoShow(false); setNoShowJobId(null); }
  };

  const openReviewForPosted = async (job: Job) => {
    // A crew has no lead (Q407): one review per member. The next member the
    // poster has not reviewed yet, in hire order; the chip stays until none
    // is left (useActivityData `crewToReview`).
    if (job.is_group_job) {
      const next = completedJobMeta[job.id]?.crewToReview?.[0];
      if (!next) return;
      setReviewTarget({ id: next.id, name: next.name });
      setReviewJob(job);
      return;
    }
    if (!job.helper_id) return;
    // The helper's NAME comes from `helperNames`, which useActivityData
    // already loaded through the safe-profiles RPC for every assigned helper
    // on this tab. This used to call fetchProfile(job.helper_id) — a direct
    // `profiles` read — and RLS returns ZERO rows for another user's profile
    // (reproduced live 2026-09-07 as the poster: `profiles?user_id=eq.<helper>`
    // → `[]`), so every poster's review opened as "Rate Helpr." while the Tip
    // dialog beside it said "Send a tip to Hallie H." The fallback stays for a
    // helper the map genuinely does not know.
    const name = helperNames[job.helper_id] || formatName(null, "Helpr");
    setReviewTarget({ id: job.helper_id, name });
    setReviewJob(job);
  };

  return {
    tryCancelJob,
    completeJob,
    resolveRevision,
    confirmArrival,
    confirmWorking,
    handleNoShow,
    openReviewForPosted,
  };
}
