import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { storageExtFor } from "@/lib/storageExt";
import { useState, useCallback, useEffect, useRef } from "react";
import type { ApplicationSent } from "@/components/dashboard/ApplicationSentDialog";
import { useMutation, useQueryClient, type Query } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import type { User as SupaUser } from "@supabase/supabase-js";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { readJobsAheadOfDb } from "@/lib/jobColumns";
import { errorToast } from "@/lib/toast";
import { queryKeys } from "@/lib/queryKeys";
import { recordJobActionForPermissionPrompt } from "@/hooks/useNotificationPermissionPrompt";
import { assertWritable } from "@/hooks/useImpersonation";
import { track, AhaEvent } from "@/lib/analytics";
import { hapticMedium, hapticSuccess, hapticError } from "@/lib/haptics";
import { requireOnline } from "@/lib/requireOnline";
import { checkApplicationRate, recordApplicationAttempt } from "@/lib/applyRateLimit";
// The refusal→copy map moved to its own module on 2026-09-07: the
// daily-application-limit entry can no longer be an exact string (the cap is
// an admin setting now and the trigger interpolates it), and a lookup with a
// prefix rule in it needs a unit test. See applyErrorCopy.ts.
import { resolveApplyErrorCopy, isAlreadyAppliedRefusal } from "./applyErrorCopy";
import type { EnrichedJob } from "@/components/dashboard/types";
import type { ApplyVars, ApplySnapshot, DashboardContextSlice } from "./dashboardTypes";
import type { ApplyTimeSuggestion } from "@/components/dashboard/applyConfirmDialog/ApplyTimeQuestion";
import { userFacingError } from "@/lib/userFacingError";
import { safeStorage } from "@/lib/safeStorage";
import { pitchDraftKey } from "@/components/dashboard/applyConfirmDialog/applyConfirmDialogHelpers";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { isNetworkFailure } from "@/lib/networkFailure";
import { APPLICATION_ATTACHMENT_TYPES, isAllowedUploadType, unsupportedUploadCopy } from "@/lib/uploadTypes";


type UseApplyFlowArgs = {
  user: SupaUser | null;
  allJobs: EnrichedJob[];
};

const APPLY_PENDING_TOAST_ID = "apply-pending";

export function useApplyFlow({ user, allJobs }: UseApplyFlowArgs) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [confirmApplyJobId, setConfirmApplyJobId] = useState<string | null>(null);
  const [applyMessage, setApplyMessage] = useState("");
  const [applyLoading, setApplyLoading] = useState(false);
  const [applyFiles, setApplyFiles] = useState<File[]>([]);
  // "Does <day> at <time> work for you?" (owner 2026-10-23): null = yes.
  const [applyTimeSuggestion, setApplyTimeSuggestion] = useState<ApplyTimeSuggestion | null>(null);
  /** The "Application Sent" pop-up (Q1550); null when closed. */
  const [applicationSent, setApplicationSent] = useState<ApplicationSent | null>(null);
  // Synchronous in-flight guard for handleApplyConfirm (see there).
  const applyInFlight = useRef(false);
  // Q269. Jobs whose last apply failed on the WIRE (isNetworkFailure: a
  // dropped connection or timeout, never a server refusal or a 500), mapped to
  // the epoch ms at which the FIRST such attempt started. A lost response lands
  // here: the RPC may have run and committed while the answer never arrived.
  // The retry of such an attempt is refused "Already applied to this job", but
  // apply_to_job counts rows of ANY status, so that refusal alone does not
  // prove THIS attempt landed — an old rejected application says the same.
  // The retry therefore reads the row back (confirmThisAttemptLanded) and only
  // a PENDING row created at/after the first attempt started counts as ours.
  // Refs, not state: read inside mutationFn and must survive re-renders.
  const outcomeUnknownJobIds = useRef(new Map<string, number>());
  const attemptStartedAt = useRef(new Map<string, number>());
  // A deep-linked apply (?quickApply=<id>) can target a job that isn't in the
  // dashboard feed — filtered out, in another area, or the feed simply hasn't
  // loaded it. The confirm dialog needs the job object (title, budget,
  // pricing_mode, is_urgent, date_needed, category) to render its
  // earnings breakdown and tips, so when the id is absent from `allJobs` we
  // fetch the single row (RLS still applies) and use it as the fallback source.
  const [fetchedJob, setFetchedJob] = useState<EnrichedJob | null>(null);
  const feedJob = allJobs.find((j) => j.id === confirmApplyJobId) || null;
  const confirmApplyJob =
    feedJob || (fetchedJob?.id === confirmApplyJobId ? fetchedJob : null);

  useEffect(() => {
    // No pending confirm, or the feed already has the job → nothing to fetch.
    if (!confirmApplyJobId || feedJob) return;
    // Already fetched this exact id → don't refetch on every render.
    if (fetchedJob?.id === confirmApplyJobId) return;
    let cancelled = false;
    (async () => {
      // NAMED COLUMNS, NOT `*`. This read is the reason the "Applicants can
      // view their pending applied jobs" policy existed, and under it `*`
      // handed a helper who had merely tapped Apply the job's full street
      // address and exact lat/lng — proven against prod rows. That policy is
      // dropped by `20260831232513_address_only_when_offered`, so this read
      // now returns nothing until the poster actually chooses this helper.
      // The list is exactly what the confirm dialog renders (see the comment
      // above); the apply mutation itself only needs the id, so the
      // best-effort miss below is unchanged in behaviour.
      // `instant_book` is deliberately absent: the column was dropped by
      // 20260904034410 (dead-feature cut) and naming it here 400'd the whole
      // select ("column jobs.instant_book does not exist"), silently losing
      // title/budget/earnings-breakdown for any deep-linked (?quickApply=)
      // job not already in the loaded feed.
      // Q2408: date_window_end so a window job's confirm and "Application sent" pop-up say the window, read through
      // readJobsAheadOfDb so a database without the column (db-deploy behind prod-deploy) still answers.
      const { data, error } = await readJobsAheadOfDb(
        "id, title, budget, category, date_needed, date_window_end, pricing_mode, is_urgent, customer_id, status",
        (columns) => supabase.from("jobs").select(columns).eq("id", confirmApplyJobId).maybeSingle<Record<string, unknown>>(),
      );
      // Best-effort: a miss/RLS-denial just leaves confirmApplyJob null and the
      // dialog falls back to its generic copy — the apply mutation itself only
      // needs the jobId, so a failed fetch never blocks applying.
      if (!cancelled && !error && data) setFetchedJob(data as unknown as EnrichedJob);
    })();
    return () => { cancelled = true; };
  }, [confirmApplyJobId, feedJob, fetchedJob]);

  /* Returns TRUE only when the request was accepted and a confirm id was set.
     The job-detail sheet uses that answer to decide whether to swap itself to
     the apply step: every `return` below is a refusal (offline, impersonating,
     signed out, your own post) that leaves confirmApplyJobId null, and
     swapping on a refusal would show an apply form for no job. */
  const handleApplyRequest = useCallback(async (jobId: string) => {
    if (!requireOnline()) return false;
    // Read-only impersonation: when an admin is viewing the app as another
    // user (?impersonate=<id>), block writes so the admin can't accidentally
    // apply on the user's behalf. See useImpersonation.
    if (!assertWritable()) return false;
    hapticMedium(); // confirm tap on Apply
    if (!user) { navigate("/login"); return false; }
    const job = allJobs.find((j) => j.id === jobId);
    if (job && job.customer_id === user.id) { toast.error("You can't apply to your own post."); return false; }

    // Applying to a job never prompts identity verification — that gate belongs
    // to posting a job and to a helper's first accepted job, not to browsing +
    // applying. Go straight to the apply confirmation.
    setConfirmApplyJobId(jobId);
    return true;
  }, [user, allJobs, navigate]);

  // Optimistic Apply. The moment a helper hits "Apply now" we:
  //   1) close the dialog,
  //   2) optimistically add this job's id to `dashboardContext.appliedJobIds`
  //      so the feed filter (`!appliedJobIds.has(j.id)`) removes the row
  //      across every loaded page of the infinite query — the card vanishes
  //      in the same frame as the tap (no spinner, no Stripe-style wait).
  // The file-upload + insert run in the background; on error we restore
  // the snapshots so the job re-appears and the user can retry.
  const applyMutation = useMutation<void, Error & { code?: string }, ApplyVars, ApplySnapshot>({
    mutationFn: async ({ jobId, helperId, message, files, suggestion }) => {
      attemptStartedAt.current.set(jobId, Date.now());
      // Q269: is a refusal the echo of our own earlier, lost attempt? Only if
      // the earlier outcome was unknown AND the row now on the server is a
      // PENDING one created at/after that attempt began. Returns the row id
      // (so attachments patch THAT row), or null: show the real refusal.
      const confirmThisAttemptLanded = async (refusal: unknown): Promise<string | null> => {
        const firstStart = outcomeUnknownJobIds.current.get(jobId);
        if (firstStart === undefined || !isAlreadyAppliedRefusal(refusal)) return null;
        const { data: row, error: readErr } = await supabase.from("applications")
          .select("id, status, created_at")
          .eq("job_id", jobId)
          .eq("helper_id", helperId)
          .maybeSingle();
        // A failed read proves nothing either way: surface it (a network read
        // failure keeps the outcome unknown and offers Retry again).
        if (readErr) throw readErr as Error & { code?: string };
        if (!row || row.status !== "pending") return null;
        // created_at is the SERVER clock, firstStart the device's. A device
        // clock running ahead makes a genuine recovery look too old and fails
        // SAFE (the refusal is shown, the pre-Q269 behaviour); the slack
        // absorbs ordinary skew without reaching back to a days-old row.
        const CLOCK_SLACK_MS = 30_000;
        if (Date.parse(row.created_at) < firstStart - CLOCK_SLACK_MS) return null;
        return row.id;
      };
      // Server-side rate limit check BEFORE any
      // attachment uploads — don't waste storage bandwidth on a blocked
      // attempt. The windows are no longer 10/min, 50/hr, 200/day: every rung
      // is an admin setting on `platform_settings` and every one defaults to
      // unlimited (owner decision 2026-09-07), so this returns allowed unless
      // an operator has deliberately configured a cap. The helper falls back to "allowed" if the RPC isn't
      // deployed yet (PGRST202), so this doesn't break apply on prod
      // between merge and the manual supabase db push.
      const gate = await checkApplicationRate({ applicantId: helperId });
      if (gate.allowed === false) {
        throw Object.assign(new Error(gate.message), { code: "RATE_LIMITED" });
      }
      // Upload attachments first (store storage paths; resolve signed URLs at view time).
      const attachmentUrls: string[] = [];
      for (const file of files) {
        if (!isAllowedUploadType(file, APPLICATION_ATTACHMENT_TYPES)) {
          throw Object.assign(new Error(unsupportedUploadCopy(file, "a photo (JPG, PNG, WebP, HEIC) or a PDF")), { code: "UPLOAD_FAILED" });
        }
        // Extension from the file's MIME type, never its name
        // (docs/OPEN.md LIVE DEFECT #5). This site accepts images or a PDF
        // (APPLICATION_ATTACHMENT_TYPES); "jpg" covers the image case.
        const ext = storageExtFor(file, "jpg");
        const path = `${helperId}/${jobId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from("application-attachments")
          .upload(path, file, { cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL });
        if (uploadErr) {
          // Re-throw with a friendly file-specific message so onError can toast it.
          throw Object.assign(new Error(`Failed to upload ${file.name}`), { code: "UPLOAD_FAILED" });
        }
        attachmentUrls.push(path);
      }
      // apply_to_job is the ONLY way an application is written (Q1009). There
      // is no direct-INSERT fallback: a signed-in client holds no INSERT on
      // applications (20261004 revoke), and the RPC carries the rate ladder,
      // its advisory lock and the funding gate that a raw INSERT skipped. A
      // PGRST202 (the RPC missing) is an error like any other.
      // `p_proposed_price` is deliberately NOT passed. Bidding was removed
      // (PRICING_MODE_REMOVED in BudgetSection); the RPC no longer declares
      // the parameter at all, so there is nothing to omit.
      //
      // nullable-arg: `apply_to_job(p_message text)` (current definition,
      // migration 20260907230038) has NO default and inserts it straight into
      // `applications.message`, which is nullable — an application with no
      // note is the ordinary case, and NULL is how it is written. A generated
      // `Args` type renders every parameter non-null (`p_message: string`), so
      // it cannot express that; only this ONE argument is widened, and the RPC
      // name, the other argument and the `string` return stay checked.
      // A suggested day/time (owner 2026-10-23) goes through apply_to_job_with_time,
      // which runs this same apply and stores the suggestion in one
      // transaction (20261023134752); without one, the 2-argument call as before.
      // nullable-arg: p_suggested_time is NULL for a day-only suggestion (the job's
      // own start time on that day), which the generated Args type cannot express.
      const { data: rpcData, error: rpcError } = suggestion
        ? await supabase.rpc("apply_to_job_with_time", {
            p_job_id: jobId,
            p_message: (message.trim() || null) as string,
            p_suggested_date: suggestion.date,
            p_suggested_time: suggestion.time as string,
          })
        : await supabase.rpc("apply_to_job", {
            p_job_id: jobId,
            p_message: (message.trim() || null) as string,
          });
      void rpcData; // UUID returned but not currently used.
      // The RPC does not take attachments; they are patched onto the row below.
      // The row to patch. Null means "the row this call just created", found by
      // (job_id, helper_id) — UNIQUE, so there is exactly one.
      let recoveredId: string | null = null;
      if (rpcError) {
        // Rate limit errors from apply_to_job come back as PostgrestError with
        // .message = "rate_limit_minute" / "rate_limit_hour" / "rate_limit_day".
        // Convert them to a RATE_LIMITED throw so onError can toast the right copy.
        const rateLimited =
          (suggestion ? rpcErrorMessage("apply_to_job_with_time", rpcError) : null) ?? rpcErrorMessage("apply_to_job", rpcError);
        if (rateLimited) {
          throw Object.assign(new Error(rateLimited), { code: "RATE_LIMITED" });
        }
        // Q269: the retry of an apply that already landed. The first
        // attempt's response was lost, so this refusal is the proof that it
        // WORKED; fall through to success rather than telling the helper they
        // were refused, straight after telling them it had failed.
        recoveredId = await confirmThisAttemptLanded(rpcError);
        if (!recoveredId) {
          // Real error (duplicate, job closed, price-required, etc.) — surface it.
          throw rpcError as Error & { code?: string };
        }
      }
      // Patch attachment_urls onto the new row if needed (RPC doesn't handle attachments).
      if (attachmentUrls.length > 0) {
        // Both the error AND the row count matter here, and neither was
        // being read. `.update().eq(...)` with no `.select()` resolves
        // `{data: null, error: null}` whether it matched one row or none, so
        // an RLS-blocked or mis-targeted patch was indistinguishable from
        // success — the helper's application landed with their files
        // silently dropped and the success toast fired anyway.
        //
        // This does NOT throw: the application itself already landed via the
        // RPC, and throwing here would roll the UI back to "apply failed"
        // over a row that exists. Warn instead, so the helper knows to
        // re-attach from Activity rather than assuming the files went.
        const patchQuery = supabase.from("applications")
          .update({ attachment_urls: attachmentUrls });
        const { data: patched, error: attachErr } = await (recoveredId
          ? patchQuery.eq("id", recoveredId).eq("helper_id", helperId)
          : patchQuery.eq("job_id", jobId).eq("helper_id", helperId)
        ).select("id");
        if (attachErr || !patched || patched.length === 0) {
          toast.warning("Your application was sent, but the attachments didn't save — add them from Activity.");
        }
      }
      // Insert succeeded — bump the rate-limit counter. Best-effort: a
      // failed record call shouldn't surface to the user since the apply
      // already landed. PGRST202 is silently no-op'd inside the helper.
      void recordApplicationAttempt({ applicantId: helperId });
    },
    onMutate: async ({ jobId, helperId }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.dashboard.context(helperId) });
      const previousContext = queryClient.getQueryData(queryKeys.dashboard.context(helperId));
      // Optimistically widen appliedJobIds so the feed filter drops this
      // job from every loaded page of the infinite query immediately.
      queryClient.setQueryData<DashboardContextSlice>(queryKeys.dashboard.context(helperId), (prev) => {
        if (!prev) return prev;
        const nextApplied = new Set<string>(prev.appliedJobIds ?? []);
        nextApplied.add(jobId);
        return { ...prev, appliedJobIds: nextApplied };
      });
      return { previousContext, userId: helperId };
    },
    onError: (err, vars, context) => {
      hapticError();
      // Roll the appliedJobIds set back so the card re-appears in the feed.
      if (context) {
        queryClient.setQueryData(queryKeys.dashboard.context(context.userId), context.previousContext);
      }
      const code = (err as { code?: string } | null)?.code;
      if (code === "23505") {
        toast.error("You've already applied.");
      } else if (code === "UPLOAD_FAILED") {
        // Upload errors are usually a flaky-network attachment — Retry is
        // genuinely useful here. The mutation already rolled back the
        // appliedJobIds set, so the apply is in a clean state to re-run.
        errorToast(userFacingError(err, "Couldn't upload your attachment."), {
          onRetry: () => applyMutation.mutate(vars),
        });
      } else if (code === "RATE_LIMITED") {
        // Use the warm, window-specific message from applyRateLimit.
        // No retry — by definition the user has to wait the window out.
        toast.error(userFacingError(err, "Couldn't send your application — try again?"));
      } else if (resolveApplyErrorCopy((err as { message?: string } | null)?.message, (err as { details?: string } | null)?.details)) {
        // The apply_to_job RPC RAISEs a specific human reason (empty bid price,
        // already applied, own job, job closed, not found). Surface THAT reason
        // instead of burying it under the generic "something went wrong" toast —
        // these are actionable states the helper can fix, not transient blips,
        // so no Retry button (re-running the same invalid submit just re-fails).
        // FTU-1658: `details` carries applications_paused's end date.
        toast.error(resolveApplyErrorCopy((err as { message?: string }).message, (err as { details?: string }).details)!);
      } else {
        // Only a failure on the WIRE may have landed (a lost response looks
        // exactly like this); a 500 or any other server answer did not.
        // Remember when the FIRST such attempt started, so the retry can tell
        // its own row from an older one.
        if (isNetworkFailure(err) && !outcomeUnknownJobIds.current.has(vars.jobId)) {
          outcomeUnknownJobIds.current.set(vars.jobId, attemptStartedAt.current.get(vars.jobId) ?? Date.now());
        }
        // A failure on the wire says so (slow-network 41599676917: Apply pressed offline
        // only ever said "Couldn't send", never that the connection was the reason).
        errorToast("Couldn't send your application through", {
          description: isNetworkFailure(err) ? "Check your connection, then tap retry." : "Tap retry to try again.",
          onRetry: () => applyMutation.mutate(vars),
        });
      }
    },
    onSuccess: async (_data, vars) => {
      outcomeUnknownJobIds.current.delete(vars.jobId);
      // JOB-144 (12-03): the note's draft goes only once the apply has landed; a refusal leaves it for the reopen.
      const draftKey = pitchDraftKey(vars.helperId, vars.jobId);
      if (draftKey) safeStorage.removeItem(draftKey);
      // The apply LANDED, so this id is now a server fact, not a guess: write
      // it into the context set the list, the header count and the map all
      // read (viewerFeedExclusions.ts). Without this the only copy was the
      // optimistic one, and anything that replaced the context before the
      // onSettled re-read landed (a rollback-shaped restore, a refetch that
      // raced the commit, a reload restoring an older persisted snapshot)
      // put the job back on two surfaces while the third had already dropped
      // it — owner, 2026-10-05: "1 job" + a map pin over "Nothing today".
      queryClient.setQueryData<DashboardContextSlice>(queryKeys.dashboard.context(vars.helperId), (prev) => {
        if (!prev || prev.appliedJobIds?.has(vars.jobId)) return prev;
        return { ...prev, appliedJobIds: new Set<string>([...(prev.appliedJobIds ?? []), vars.jobId]) };
      });
      hapticSuccess();
      // First job action recorded — gates the deferred notification
      // permission prompt (`useNotificationPermissionPrompt`). The
      // helper is idempotent, so this is safe even on the 100th apply.
      recordJobActionForPermissionPrompt({ context: "applied" }); // owner 11-20: "Want a ping when you're hired?"
      // Funnel: track first application separately for activation analysis.
      track(AhaEvent.JobApplied, { job_id: vars.jobId });
      // Confirm to the helper FIRST — the insert has landed, so the success
      // toast is owed regardless of whatever analytics/reconciliation runs
      // afterward. Previously this fired AFTER an unguarded `await` on the
      // first-application count query below; any throw there (a transient
      // network blip, an RLS hiccup) silently skipped the toast entirely, so
      // the helper saw the card vanish from Browse with no confirmation and
      // no obvious way to find the application again. Toast up front =
      // confirmation can never be swallowed by a later best-effort call.
      // `?job=` — not a bare "/jobs". My Jobs opens on the "Needs you"
      // bucket, and neither of these two lands there: a booking the helper has
      // already confirmed is `scheduled`, and an application awaiting the
      // poster's decision is `waiting`. Tapping View went to an empty list
      // both times. Activity resolves `?job=` to whichever bucket the job is
      // in right now (see the deep-link effect in components/job-card/JobListPage.tsx), so the
      // card is on screen and pulsing whatever state it is in.
      // THE SERVER CAN STILL WITHHOLD THE NOTE, and the sender has to be told.
      // The contact filter runs server-side on insert; when it fires it sets
      // `flagged_hidden` and the poster never sees the note. The helper got
      // "Application sent!" and waited for a reply to a sentence nobody read.
      // ApplyBody now runs the same scanner BEFORE sending, which catches the
      // ordinary case — but the client scanner is a MIRROR of the server rules,
      // not the same code, so it can be behind. This reads the outcome back and
      // says so when the two disagree.
      //
      // Best-effort by design: the application has already landed. A failed or
      // RLS-blocked readback must not turn a successful apply into an error, so
      // it falls through to the ordinary confirmation.
      let noteWithheld = false;
      if (vars.message?.trim()) {
        try {
          const { data: row, error: flagErr } = await supabase
            .from("applications")
            .select("flagged_hidden")
            .eq("job_id", vars.jobId)
            .eq("helper_id", vars.helperId)
            .maybeSingle();
          if (!flagErr && row?.flagged_hidden) noteWithheld = true;
        } catch {
          // Swallowed on purpose — see above. The apply succeeded; this only
          // decides which of two success messages to show.
        }
      }

      // A POP-UP, NOT A TOAST (owner, 2026-10-08, Q1550). Its View goes to
      // `/jobs?job=` for the reason above.
      const sentJob = allJobs.find((j) => j.id === vars.jobId) ?? (confirmApplyJob?.id === vars.jobId ? confirmApplyJob : null);
      setApplicationSent({
        jobId: vars.jobId,
        title: sentJob?.title ?? confirmApplyJob?.title ?? null,
        noteWithheld,
        posterName: sentJob?.posterName ?? null,
        dateNeeded: sentJob?.date_needed ?? null,
        dateWindowEnd: sentJob?.date_window_end ?? null,
        job: sentJob,
      });
      // First-application funnel event — strictly best-effort analytics, so
      // it must never break (or block) the apply flow. Isolated in its own
      // try/catch and we explicitly inspect the Supabase `error` instead of
      // dropping it (project rule: never `const { count } = await supabase…`
      // and silently swallow a failure).
      try {
        const { count, error: countError } = await supabase
          .from("applications")
          .select("id", { count: "exact", head: true })
          .eq("helper_id", vars.helperId);
        if (!countError && (count ?? 0) <= 1) {
          track(AhaEvent.FirstJobApplication, { job_id: vars.jobId });
        }
      } catch {
        // Analytics-only — a failed count must not affect the user-visible
        // apply outcome (toast already shown, onSettled still reconciles).
      }
    },
    onSettled: async (_data, _err, vars) => {
      // Reconcile against the server now that the optimistic state has
      // either been confirmed or rolled back. Predicate match catches
      // ["dashboardJobs", userId], ["applications", ...], ["jobs", jobId],
      // etc. without needing every caller to know the exact shape.
      await queryClient.invalidateQueries({
        predicate: (q: Query) => {
          const k = q.queryKey?.[0];
          return k === "dashboardJobs"
            || k === "dashboardContext"
            || k === "applications"
            || k === "jobs"
            || k === "activity";
        },
      });
      void vars;
    },
  });

  /* `explicitJobId` — for the SINGLE-STEP job sheet (owner, 2026-09-09).
     With the apply form living on the detail sheet itself there is no
     Continue tap to set `confirmApplyJobId` first, so the submit handler
     passes the job it is rendering for. React state set in the same tick as
     the submit would not be readable here, which is why this is a parameter
     and not a `setConfirmApplyJobId` immediately before the call. The
     standalone QuickApply sheet still omits it and reads the state. */
  const handleApplyConfirm = useCallback((explicitJobId?: string) => {
    const jobId = explicitJobId ?? confirmApplyJobId;
    // `applyLoading` is state, so two clicks dispatched in one frame both read
    // `false` (no re-render between them) and both fired apply_to_job —
    // measured on prod 2026-09-12. The ref flips synchronously.
    if (!user || !jobId || applyLoading || applyInFlight.current) return;
    const files = applyFiles;
    const message = applyMessage;
    // Only an answer given on THIS job's sheet (ApplyTimeQuestion keys it by job).
    const suggestion = applyTimeSuggestion?.jobId === jobId ? { date: applyTimeSuggestion.date, time: applyTimeSuggestion.time } : null;
    // Close the dialog + reset its state synchronously so the next paint
    // already has the optimistic feed. The mutation continues in the
    // background; React Query's onError rolls things back on failure.
    setConfirmApplyJobId(null);
    setApplyMessage("");
    setApplyFiles([]);
    setApplyTimeSuggestion(null);
    // setApplyLoading flips off on settled (handled below) — we still
    // set it true here so a fast double-tap can't enqueue twice.
    setApplyLoading(true);
    applyInFlight.current = true;
    // The dialog is gone this frame and the outcome toast waits on two round
    // trips (rate check, apply_to_job): 1.07s of blank screen on 3G in live
    // slow-network run 35936336468 (Q324). Say it is sending until it settles.
    toast.loading("Sending your application…", { id: APPLY_PENDING_TOAST_ID });
    applyMutation.mutate(
      { jobId, helperId: user.id, message, files, suggestion },
      { onSettled: () => { applyInFlight.current = false; setApplyLoading(false); toast.dismiss(APPLY_PENDING_TOAST_ID); } },
    );
  }, [user, confirmApplyJobId, confirmApplyJob, applyLoading, applyFiles, applyMessage, applyTimeSuggestion, applyMutation]);

  return {
    applicationSent,
    closeApplicationSent: () => setApplicationSent(null),
    viewApplication: (jobId: string) => navigate(`/jobs?job=${jobId}`),
    confirmApplyJobId,
    setConfirmApplyJobId,
    confirmApplyJob,
    applyMessage,
    setApplyMessage,
    applyLoading,
    applyFiles,
    setApplyFiles,
    applyTimeSuggestion,
    setApplyTimeSuggestion,
    handleApplyRequest,
    handleApplyConfirm,
  };
}
