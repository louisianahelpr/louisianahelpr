import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { functionErrorMessage, unwrap } from "@/lib/supabaseResult";
import { unwrapMutation, mutationErrorMessage } from "@/lib/mutationResult";
import { formatName } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Flag, CheckCircle2, Briefcase, Ghost, Users } from "lucide-react";
import { logAdminAction } from "@/lib/adminAudit";
import { toast } from "sonner";
import { confirmConsequential } from "@/lib/toastPolicy"; // toast.success shows nothing in this app
import { warnIfGiftNotReturned } from "./giftRestoreWarning";
import type { Job } from "./adminJobs/types";
import { useApplicantCounts } from "./adminJobs/useApplicantCounts";
import { detectFlags, fetchOpenContinueDates, isStaleOnly, isGhostJob, isActivePaidJob, FLAG_LIVE_STATUSES, withHeldJobCancelled, withStuckHelprPaid } from "./adminJobs/adminJobsHelpers";
import { useResolvedFlags } from "./adminJobs/useResolvedFlags";
import { AdminViewShell, AdminCard, AdminFilterStrip } from "./AdminViewShell";
import { JobListItem } from "./adminJobs/JobListItem";
import { JobDetailDialog } from "./adminJobs/JobDetailDialog";
import { RemoveJobDialog } from "./adminJobs/RemoveJobDialog";
import { RefundJobDialog } from "./adminJobs/RefundJobDialog";
import { useRefundQuote } from "./adminJobs/useRefundQuote";
import { usd } from "./adminJobs/refundPlan";
import { toastHelprFaultOutcome } from "./helprFault/helprFault";
import { useHelprFaultForm } from "./helprFault/useHelprFaultForm";
import { StatusOverrideDialog } from "./adminJobs/StatusOverrideDialog";
import { adminCancelJob, adminCanReopenJob } from "./adminJobs/adminCancelJob";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";
import { activityLinkFor, notifyJobParty } from "./adminJobs/notifyJobParty";
import { EmptyState } from "@/components/ui/EmptyState";
import { AdminLoadFailed } from "./AdminLoadFailed";
import { AdminJobsSearch } from "./adminJobs/AdminJobsSearch";
import { useAdminJobDeepLink } from "./adminJobs/useAdminJobDeepLink";
import { requireBiometric } from "@/lib/biometricGate";
import { report } from "@/lib/errorLogger";
import { JOB_READABLE_COLUMNS, readJobsAheadOfDb, readableJobRows } from "@/lib/jobColumns";
import { ADMIN_DELETED_ACCOUNT_LABEL } from "@/lib/deletedPerson";
import { userFacingError } from "@/lib/userFacingError";
import { lifecycleErrorMessage } from "@/lib/lifecycleErrors";
import { jobStatusLabel } from "@/lib/statusLabels";


/** JOB-571: the newest real jobs, read server-side (test jobs never leave the database), at most this many. */
const ADMIN_JOBS_LIMIT = 500;

const AdminJobs = () => {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  // JOB-570: a failed read is "unknown", never the "No active jobs" all-clear.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // JOB-567: find a job by its title (the queue has no other way in from a report).
  const [search, setSearch] = useState("");
  const [detailJob, setDetailJob] = useState<Job | null>(null);
  const [posterName, setPosterName] = useState("");
  const [helperName, setHelperName] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundReason, setRefundReason] = useState("");
  const [refundAmount, setRefundAmount] = useState("");
  // The refund dialog asks the ledger the same question create-payment's
  // escrowAlreadyMovedTheOtherWay asks: is there a pending or paid payout
  // row? payment_status alone is wrong both ways (a released job whose only
  // transfer failed can still be fully refunded; a payout_pending job with a
  // transfer in flight cannot). undefined while loading or on error: the
  // dialog then falls back to payment_status.
  const refundJobId = refundOpen ? detailJob?.id : undefined;
  const [payoutMoved, setPayoutMoved] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    setPayoutMoved(undefined);
    if (!refundJobId) return;
    let live = true;
    void (async () => {
      try {
        const rows = unwrap(
          await supabase.from("payout_transfers").select("id")
            .eq("job_id", refundJobId).in("status", ["pending", "paid"]).limit(1),
        );
        if (live) setPayoutMoved((rows ?? []).length > 0);
      } catch (err) {
        report(err, { severity: "warning", tags: { source: "AdminJobs.payoutMoved" }, context: { jobId: refundJobId } });
      }
    })();
    return () => { live = false; };
  }, [refundJobId]);
  const refundQuote = useRefundQuote(refundJobId);
  const [refunding, setRefunding] = useState(false);
  // Q2082 (b): "Helpr at fault" in the refund dialog (always a full refund).
  const faultForm = useHelprFaultForm(refundJobId, detailJob?.helper_id, refundOpen, helperName);
  // Manual status override — admins can re-open, mark complete, or
  // cancel a job out of band. Tracked separately from the regular
  // remove flow so the audit row captures the new target status.
  const [overrideOpen, setOverrideOpen] = useState(false);
  // JOB-563: no preselected status (Re-open was picked for a cancelled job, Mark complete for the rest).
  const [overrideStatus, setOverrideStatus] = useState<"open" | "cancelled" | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [overriding, setOverriding] = useState(false);
  const [filter, setFilter] = useState<"all" | "flagged" | "resolved" | "ghost" | "active">("active");
  const [jobFlags, setJobFlags] = useState<Map<string, string[]>>(new Map());
  const [continueDates, setContinueDates] = useState<Map<string, string>>(new Map()); // owner report 11-03
  const { resolvedFlags, markFlagResolved, reopenFlag } = useResolvedFlags();

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setLoadFailed(false);
      // Q1461: + materials_note for the job dialog (Q2408: + date_window_end, its window), through readJobsAheadOfDb
      // (a database behind this build answers 42703; it asks again without).
      const [{ data, error }, nextDates] = await Promise.all([readJobsAheadOfDb(`${JOB_READABLE_COLUMNS}, materials_note, date_window_end`, (columns) => supabase
        .from("jobs")
        // Named columns: `*` includes offered_to_helper_id, which is not
        // selectable (20260915045110) and 42501s the whole read.
        .select(columns)
        // JOB-571: test jobs are filtered here, not on the phone (prod 12-03: 857 of 909 rows were seed), and the
        // read is capped below PostgREST's 1000-row limit so the newest real jobs are never the ones cut.
        .eq("is_seed", false)
        .order("created_at", { ascending: false })
        .limit(ADMIN_JOBS_LIMIT)), fetchOpenContinueDates()]);
      setContinueDates(nextDates);
      if (error) {
        report(error, { tags: { source: "AdminJobs.load" } });
        setLoadFailed(true);
      } else if (data) {
        // Cast, not `.overrideTypes()`: see the note in src/lib/jobColumns.ts.
        const rows = readableJobRows<Job>(data);
        setJobs(rows);
        const flagMap = new Map<string, string[]>();
        for (const job of rows) {
          const existingFlags = job.flag_reasons || [];
          const detected = detectFlags(job, nextDates.get(job.id));
          const allFlags = [...new Set([...existingFlags, ...detected])];
          if (allFlags.length > 0) flagMap.set(job.id, allFlags);
        }
        setJobFlags(flagMap);
      }
      setLoading(false);
    };
    load();
  }, [reloadKey]);

  const openJob = async (job: Job) => {
    setDetailJob(job);
    setPosterName("");
    setHelperName("");
    // `customer_id` is nullable since 20260901033011: deleting an account
    // ANONYMISES the job rather than removing it, so the job stands as a
    // financial record with no owner. Null is not an id — it must never reach
    // `map.get`, and an admin should read the truth, not a friendly fallback.
    const posterId = job.customer_id;
    const ids = [posterId, job.helper_id].filter((id): id is string => !!id);
    if (posterId === null) setPosterName(ADMIN_DELETED_ACCOUNT_LABEL);
    if (ids.length > 0) {
      const { data, error } = await supabase.from("profiles").select("user_id, full_name").in("user_id", ids);
      if (error) {
        console.error("[AdminJobs] openJob profiles:", error);
      } else if (data) {
        const map = new Map(data.map((p) => [p.user_id, formatName(p.full_name)]));
        if (posterId) setPosterName(map.get(posterId) || "Unknown");
        if (job.helper_id) setHelperName(map.get(job.helper_id) || "Unknown");
      }
    }
  };

  useAdminJobDeepLink(jobs, !loading && !loadFailed, openJob);

  const handleDelete = async () => {
    if (!detailJob || !deleteReason.trim()) return;
    setDeleting(true);

    try {
      // JOB-562: through admin_cancel_job, never a raw status write. It refuses a job whose money is paid or about to
      // be (Refund Poster moves that), and records the removal as the admin's, so the poster is refunded in full with
      // no late-cancel fee. A refusal or a moved job throws before anyone is notified.
      await adminCancelJob({ jobId: detailJob.id, expectedStatus: detailJob.status, reason: deleteReason.trim(), removal: true });

      // The status trigger logs a bare job_status_override when the status
      // actually changes; this row carries WHAT the admin did and WHY (Q76).
      await logAdminAction("remove_job", "job", detailJob.id, {
        from_status: detailJob.status,
        reason: deleteReason.trim(),
        customer_id: detailJob.customer_id,
        helper_id: detailJob.helper_id,
      });

      // Notify the job poster — on THEIR surface (My Posts), on the job.
      // Guarded on a non-null `customer_id`: since 20260901033011 an account
      // deletion anonymises the job instead of removing it, so a job can
      // outlive its poster. There is nobody to tell, and a notification row
      // written against a null user_id has no recipient at all (same reasoning
      // as AdminReports' `reporter_exists` gate).
      if (detailJob.customer_id) {
        await notifyJobParty(
          {
            user_id: detailJob.customer_id,
            title: "Helpr support removed your job",
            message: `Your job "${detailJob.title}" was removed. Reason: ${deleteReason}`,
            type: "warning",
            link: activityLinkFor("poster", detailJob.id),
            job_id: detailJob.id,
          },
          "the poster",
          { jobId: detailJob.id, adminAction: "remove_job" },
        );
      }

      // JOB-562 review 2 / JOB-573: no Helpr notice from here. A hired single Helpr is told once by record_backout_notice
      // ('Helpr support' banner + email; admin_cancel_job silences notify_on_job_update for exactly that case), and a
      // crew member by notify_on_job_update. Member-facing admin notices say "Helpr support" (Walk 3, 2026-12-01).

      // Update local state
      setJobs((prev) => prev.map((j) => j.id === detailJob.id ? { ...j, status: "cancelled", cancellation_reason: `[Admin removed] ${deleteReason}` } : j));
      setDeleteOpen(false);
      setDeleteReason("");
      setDetailJob(null);
    } catch (err: unknown) {
      toast.error(mutationErrorMessage(err, userFacingError(err, "Couldn’t remove that job. Try again.")));
    } finally {
      setDeleting(false);
    }
  };

  const handleRefund = async (request: Record<string, unknown> | null, cents: number | null) => {
    if (!detailJob) return;
    // A Helpr-at-fault refund is always everything back: no amount is sent with it.
    const fault = request ? null : faultForm.body();
    if (!request && faultForm.on && !fault) {
      toast.error("Helpr at fault needs the Helpr and a note.");
      return;
    }
    // ADM-01: only what the window worked out from a clear amount is ever sent (refundPlan.ts).
    if (!fault && !request) return;
    const isPartial = !fault && request?.everything !== true;

    // Face ID / Touch ID gate: an admin refund moves real money back out of Stripe
    // and closes the job. No undo. Runs after the amount validation so a rejected
    // form never raises an OS prompt. No-op on web. On device it prompts whenever
    // the device can authenticate its owner at all — falling back to the passcode
    // when biometry is unavailable or locked out (see requireBiometric).
    const ok = await requireBiometric("Confirm this refund");
    if (!ok) return;

    setRefunding(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-payment", {
        body: {
          action: "admin_refund_general",
          jobId: detailJob.id,
          reason: refundReason.trim() || undefined,
          ...(fault ? {} : request),
          ...(fault ? { helprFault: fault } : {}),
        },
      });
      // A non-2xx leaves `error` a FunctionsHttpError whose .message is
      // "Edge Function returned a non-2xx status code"; the function's own
      // sentence (a 409 guard, a 429) is in the body. See functionErrorMessage.
      if (error) throw new Error(await functionErrorMessage(error, "Couldn't issue that refund — try again"));
      if ((data as { error?: string })?.error) throw new Error((data as { error?: string }).error);
      warnIfGiftNotReturned(data);
      if (fault) toastHelprFaultOutcome(data);
      else confirmConsequential(cents ? `Refunded ${usd(cents)} to the poster.` : "The job is closed.");
      if (!isPartial) {
        // A full refund closes the job: cancelled, or still completed when the
        // work was done (the server says which). A partial leaves it as it is.
        const status = (data as { jobStatus?: Job["status"] } | null)?.jobStatus ?? (detailJob.status === "completed" ? "completed" : "cancelled");
        setJobs((prev) => prev.map((j) => j.id === detailJob.id
          ? { ...j, status, payment_status: "refunded" as Job["payment_status"] }
          : j));
      }
      setRefundOpen(false);
      setRefundReason("");
      setRefundAmount("");
      faultForm.reset();
      setDetailJob(null);
    } catch (err) {
      const msg = userFacingError(err, "Couldn’t issue that refund. Try again.");
      report(err, { tags: { source: "money.adminRefund", action: "admin_refund_general", screen: "/admin" }, context: { jobId: detailJob.id, partial: isPartial, helprFault: !!fault } });
      toast.error(msg);
      // The money may have moved before the answer was lost: show what Stripe says now, before another press.
      refundQuote.reload();
    } finally {
      setRefunding(false);
    }
  };

  const handleStatusOverride = async () => {
    if (!detailJob || !overrideReason.trim() || !overrideStatus) return;
    // JOB-563 review: the same rule the dialog offers Re-open by (refunded, settled or Helpr-held money can't re-open).
    if (overrideStatus === "open" && !adminCanReopenJob(detailJob)) {
      toast.error(t("jp.adminOverrideNoReopen"));
      return;
    }
    setOverriding(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const previousStatus = detailJob.status;
      const updates: TablesUpdate<"jobs"> = { status: overrideStatus };
      // Re-opening clears cancellation columns so the job is genuinely
      // re-bookable. (JOB-563: there is no Mark complete; it never paid the Helpr.)
      if (overrideStatus === "open") {
        updates.cancellation_reason = null;
        updates.cancelled_at = null;
        updates.cancelled_by = null;
      } else if (overrideStatus === "cancelled") {
        updates.cancellation_reason = `[Admin override] ${overrideReason.trim()}`;
        updates.cancelled_at = new Date().toISOString();
        updates.cancelled_by = user?.id || null;
      }
      // JOB-562: a cancel goes through admin_cancel_job (refuses settled money, refunds the poster with no fee), with
      // the same compare-and-set on the status the admin was looking at.
      const cancelling = overrideStatus === "cancelled";
      if (cancelling) await adminCancelJob({ jobId: detailJob.id, expectedStatus: previousStatus, reason: overrideReason.trim(), removal: false });

      // .select("id"): an override that matches zero rows returns
      // error === null, and both parties were then told the status changed —
      // with a deep link to a job still sitting in its old state. Same guard
      // the removal path above already carries.
      // The status predicate below (Q760) makes the override a compare-and-set
      // on the status the admin was looking at. Without it an override
      // decided on a stale view (the job was accepted, completed or disputed
      // after the list loaded) silently overwrote the newer state. Zero rows
      // means someone changed the job first: unwrapMutation throws, the admin
      // is told to reload, and nobody is notified. Covered by
      // scripts/check-race-class.mjs (src/test/raceClassGuard.test.ts).
      if (!cancelling) unwrapMutation(
        await supabase
          .from("jobs")
          .update(updates)
          .eq("id", detailJob.id)
          .eq("status", previousStatus)
          .select("id"),
        {
          action: "override this job's status",
          rejectedMessage:
            "Someone changed this job while you were looking, so its status wasn't overridden. Reload the list to see where it is now.",
          context: { jobId: detailJob.id, fromStatus: previousStatus, toStatus: overrideStatus },
        },
      );

      await logAdminAction("manual_status_override", "job", detailJob.id, {
        from_status: previousStatus,
        to_status: overrideStatus,
        reason: overrideReason.trim(),
      });

      // Notify both parties so they aren't surprised by the change. Each one
      // gets their OWN surface — the poster's My Posts, the helpr's My Jobs —
      // with the job on it, so the link resolves to whichever bucket the job
      // is in by the time it's read.
      // Type predicate rather than `as string[]`: an anonymised job (null
      // customer_id, 20260901033011) simply has one fewer party to notify.
      // JOB-562 review 2: on a Cancel the Helpr and every crew member are told by notify_on_job_update ("cancelled by
      // our team."), so only the poster is told from here.
      const parties = [detailJob.customer_id, cancelling ? null : detailJob.helper_id]
        .filter((id): id is string => !!id);
      for (const uid of parties) {
        const isPoster = uid === detailJob.customer_id;
        await notifyJobParty(
          {
            user_id: uid,
            title: "Helpr support updated your job",
            message: `Helpr support marked "${detailJob.title}" as ${jobStatusLabel(overrideStatus).toLowerCase()}. Reason: ${overrideReason.trim()}`,
            type: "info",
            link: activityLinkFor(isPoster ? "poster" : "helper", detailJob.id),
            job_id: detailJob.id,
          },
          isPoster ? "the poster" : "the helpr",
          { jobId: detailJob.id, adminAction: "manual_status_override", toStatus: overrideStatus },
        );
      }

      setJobs((prev) => prev.map((j) => j.id === detailJob.id ? { ...j, ...updates } as Job : j));
      setOverrideOpen(false);
      setOverrideReason("");
      setOverrideStatus(null);
      setDetailJob(null);
    } catch (err) {
      // mutationErrorMessage, not err.message: a WriteRejectedError's `message`
      // is the engineering explanation ("affected 0 rows, expected 1"), and
      // `instanceof Error` is true of it — so the raw read showed that string
      // to an admin. This picks the userMessage when there is one.
      // accept_required (Q1180): an offer the Helpr has not accepted cannot be pushed forward, even by an admin.
      toast.error(lifecycleErrorMessage(err) ?? mutationErrorMessage(err, userFacingError(err, "Couldn’t override status. Try again.")));
    } finally {
      setOverriding(false);
    }
  };

  // Owner 2026-10-27: admin never shows a test (is_seed) job, not even in a tab of its own. JOB-571: the read
  // already leaves them out; this stays for a row patched in locally.
  const realJobs = jobs.filter((j) => j.is_seed !== true);
  const realIds = new Set(realJobs.map((j) => j.id));
  // NOID-24 (M5): a flag is work only while the job can still go wrong. A finished or cancelled job's flags ("date
  // passed" above all) were noise in the Flagged count; they stay readable under All.
  const flagLive = new Set(realJobs.filter((j) => FLAG_LIVE_STATUSES.has(j.status)).map((j) => j.id));
  const flaggedIds = [...jobFlags.keys()].filter((id) => flagLive.has(id) && !resolvedFlags.has(id));
  const flaggedCount = flaggedIds.length;
  const resolvedCount = [...jobFlags.keys()].filter((id) => realIds.has(id) && resolvedFlags.has(id)).length;
  // Ghosts: open to helpers, no money behind them. Computed from the job row
  // rather than read out of `jobFlags` so the tab still lists them after an
  // admin has resolved the flag — resolving a ghost means "I have looked at
  // it", not "the job is funded now", and the class has to stay countable
  // until the row actually leaves the open/unfunded state.
  const ghostJobs = realJobs.filter(isGhostJob);
  const activeJobs = realJobs.filter(isActivePaidJob);
  const applicantCounts = useApplicantCounts(activeJobs.map((j) => j.id));
  const baseJobs =
    filter === "flagged"
      ? realJobs.filter((j) => flagLive.has(j.id) && jobFlags.has(j.id) && !resolvedFlags.has(j.id))
      : filter === "resolved"
      ? realJobs.filter((j) => jobFlags.has(j.id) && resolvedFlags.has(j.id))
      : filter === "ghost"
      ? ghostJobs
      : filter === "active"
      ? activeJobs
      : realJobs;
  // Staleness-only rows sink to the bottom. A passed date is the commonest flag
  // by far and the least actionable one — leaving it interleaved by created_at
  // buried the cards with real moderation flags among twenty that just needed a
  // calendar. Stable within each group: the original created_at order survives.
  const needle = search.trim().toLowerCase();
  const searchedJobs = needle ? baseJobs.filter((j) => (j.title ?? "").toLowerCase().includes(needle) || j.id === needle) : baseJobs;
  const filteredJobs = [...searchedJobs].sort((a, b) => {
    const aStale = isStaleOnly(jobFlags.get(a.id)) ? 1 : 0;
    const bStale = isStaleOnly(jobFlags.get(b.id)) ? 1 : 0;
    return aStale - bStale;
  });
  const staleOnlyCount = filteredJobs.filter((j) => isStaleOnly(jobFlags.get(j.id))).length;

  const FILTERS: { id: typeof filter; label: string; count: number; icon: typeof Flag }[] = [
    { id: "active", label: "Active", count: activeJobs.length, icon: Users },
    { id: "flagged", label: "Flagged", count: flaggedCount, icon: Flag },
    { id: "resolved", label: "Resolved", count: resolvedCount, icon: CheckCircle2 },
    // "all" was already a valid filter value with no control to reach it, so
    // the full job list was unreachable from this screen.
    // Its own tab because it is its own CLASS of problem: every other filter
    // here sorts jobs by what a person did, this one by what our checkout
    // failed to do. Buried among moderation flags it reads as one more banner.
    { id: "ghost", label: "Ghosts", count: ghostJobs.length, icon: Ghost },
    { id: "all", label: "All", count: realJobs.length, icon: Briefcase },
  ];

  if (loading) return <p className="text-muted-foreground">Loading jobs…</p>;
  if (loadFailed) return <AdminLoadFailed what="jobs" onRetry={() => setReloadKey((k) => k + 1)} />;

  return (
    <AdminViewShell>
      {/* Design audit area 10 #3: the job preview is listed under System > Stage previews. */}
      <AdminFilterStrip label="Job filter">
        {FILTERS.map((f) => (
          <Button
            key={f.id}
            variant={filter === f.id ? "default" : "outline"}
            size="sm"
            onClick={() => setFilter(f.id)}
            aria-pressed={filter === f.id}
            className="gap-1.5 shrink-0"
          >
            <f.icon className="w-3.5 h-3.5" />
            {f.label} ({f.count})
          </Button>
        ))}
      </AdminFilterStrip>
      <AdminJobsSearch search={search} onSearch={setSearch} capped={jobs.length >= ADMIN_JOBS_LIMIT} limit={ADMIN_JOBS_LIMIT} />

      {/* surface="none": every JobListItem below is its own bordered
          `bg-card`, so the default card drew white bordered cards inside a
          white bordered card (measured 5 nested pairs at 375 and 1440).
          Owner, 2026-09-11: keep the groups, drop the outer card. The inline
          EmptyState stays painted — with no outer card it IS the card. */}
      <AdminCard
        surface="none"
        title={filter === "active" ? "Active jobs" : filter === "flagged" ? "Flagged jobs" : filter === "resolved" ? "Resolved flags" : filter === "ghost" ? "Ghost jobs: open with no escrow" : "All jobs"}
        subtitle={
          filteredJobs.length === 0
            ? undefined
            : `${filteredJobs.length} ${filteredJobs.length === 1 ? "job" : "jobs"}${
                staleOnlyCount > 0 ? ` · ${staleOnlyCount} stale-dated, sorted last` : ""
              }`
        }
        contentClassName="space-y-3"
      >
        {filteredJobs.map((job) => (
          <JobListItem
            key={job.id}
            job={job}
            flags={jobFlags.get(job.id)}
            isResolved={resolvedFlags.has(job.id)} continueDate={continueDates.get(job.id)}
            onOpen={openJob}
            applicantCount={filter === "active" ? applicantCounts?.get(job.id) : undefined}
          />
        ))}
        {filteredJobs.length === 0 && (
          <EmptyState
            variant="inline"
            icon={Briefcase}
            title={
              ({ active: "No active jobs", test: "No test jobs", flagged: "No flagged jobs", ghost: "No ghost jobs" } as Record<string, string>)[filter] ?? "No jobs found"
            }
            body={
              filter === "active"
                ? "No paid or card-on-hold job is open or in progress right now. Unpaid, finished and cancelled jobs are under All."
                : filter === "flagged"
                ? "Nothing has tripped a moderation flag."
                : filter === "ghost"
                  // A meaningful zero, not a shrug: this tab being empty is the
                  // healthy state and says something worth knowing — every job
                  // helpers can currently apply to has money behind it.
                  ? "Every open job has escrow behind it. Nothing is live that couldn't be paid out."
                  : "Nothing matches the current filter."
            }
          />
        )}
      </AdminCard>

      {/* Job Detail Dialog */}
      <JobDetailDialog
        detailJob={detailJob} continueDate={detailJob ? continueDates.get(detailJob.id) : undefined}
        deleteOpen={deleteOpen}
        jobFlags={jobFlags}
        resolvedFlags={resolvedFlags}
        posterName={posterName}
        helperName={helperName}
        onClose={() => setDetailJob(null)}
        onReopenFlag={reopenFlag}
        onMarkFlagResolved={markFlagResolved}
        onOpenDelete={() => setDeleteOpen(true)}
        onOpenOverride={() => {
          // JOB-563: nothing picked; the admin chooses (a pre-picked Re-open made an unfunded open job of a refunded one).
          setOverrideStatus(null);
          setOverrideOpen(true);
        }}
        onOpenRefund={() => setRefundOpen(true)}
        onHeldJobCancelled={(id) => { setJobs((prev) => withHeldJobCancelled(prev, id)); setDetailJob(null); }}
        onStuckHelprPaid={(id) => { setJobs((prev) => withStuckHelprPaid(prev, id)); setDetailJob(null); }}
      />

      {/* Delete confirmation dialog */}
      <RemoveJobDialog
        open={deleteOpen}
        detailJob={detailJob}
        deleteReason={deleteReason}
        deleting={deleting}
        onOpenChange={(o) => { if (!o) { setDeleteOpen(false); setDeleteReason(""); } }}
        onReasonChange={setDeleteReason}
        onCancel={() => { setDeleteOpen(false); setDeleteReason(""); }}
        onConfirm={handleDelete}
      />

      {/* Refund confirmation dialog */}
      <RefundJobDialog
        open={refundOpen}
        detailJob={detailJob}
        refundReason={refundReason}
        refundAmount={refundAmount}
        refunding={refunding}
        payoutMoved={payoutMoved}
        refundQuote={refundQuote}
        onOpenChange={(o) => { if (!o) { setRefundOpen(false); setRefundReason(""); setRefundAmount(""); faultForm.reset(); } }}
        onReasonChange={setRefundReason}
        onAmountChange={setRefundAmount}
        onCancel={() => { setRefundOpen(false); setRefundReason(""); setRefundAmount(""); faultForm.reset(); }}
        onConfirm={handleRefund}
        helprFault={faultForm.dialog}
      />

      {/* Manual status override — re-open / mark complete / cancel. Refund
          stays in its own dialog (above) because the Stripe call has its
          own error surface and partial-refund affordance. */}
      <StatusOverrideDialog
        open={overrideOpen}
        detailJob={detailJob}
        overrideStatus={overrideStatus}
        overrideReason={overrideReason}
        overriding={overriding}
        onOpenChange={(o) => { if (!o) { setOverrideOpen(false); setOverrideReason(""); } }}
        onStatusChange={setOverrideStatus}
        onReasonChange={setOverrideReason}
        onCancel={() => { setOverrideOpen(false); setOverrideReason(""); }}
        onConfirm={handleStatusOverride}
      />
    </AdminViewShell>
  );
};

export default AdminJobs;
