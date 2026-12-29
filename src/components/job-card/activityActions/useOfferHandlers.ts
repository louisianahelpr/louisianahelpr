import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { withCardHoldCapture } from "@/lib/cardHoldCapture";
import { isUnder18Refusal, UNDER_18_APPLY_COPY } from "@/lib/ageGate";
import { notifyJobParty } from "@/lib/notifications";
import { report } from "@/lib/errorLogger";
import { toast } from "sonner";
import { hapticMedium, hapticSuccess, hapticError } from "@/lib/haptics";
import { track, AhaEvent } from "@/lib/analytics";
import { ppoTrackingProps } from "@/lib/ppoAttribution";
import { fireSuccessMoment, SUCCESS_MOMENT_LIFETIME_MS } from "@/lib/successMoment";
import type { useStripeConnectCheck } from "@/hooks/useStripeConnectCheck";
import { awardBlockFromError, isUnfundedAwardRefusal, posterAwardBlockMessage, reasonFromMissing, UNFUNDED_AWARD_COPY, type AcceptMissing, type AwardBlockReason } from "@/lib/awardGate";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { wordInLang } from "@/lib/i18n/inLang";
import { rereadOfferDay, shownOfferDay } from "@/lib/offerDay";
import { offerResponseDeadline, } from "@/lib/offerDeadline";
import { postedActivityBucket } from "@/components/job-card/activityFilters";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { User as SupaUser } from "@supabase/supabase-js";
import type {
  Job,
  Application,
  EnrichedApplication,
} from "@/components/job-card/activityConstants";
import type { OptimisticJobCache } from "./types";
import type { PaymentHeldSide, PaymentHeldWho } from "../PaymentHeldDialog";
import { isPosterIdRefusal, openPosterIdCheckFor, posterIdAtOfferCopy } from "@/lib/posterIdAtOffer";

/**
 * Dependencies for the offer/acceptance-phase handlers, extracted verbatim
 * from useActivityActions. All state setters, cache helpers and gate checks
 * used by the accept/decline flow are passed in so the handlers behave
 * identically to their in-hook originals.
 */
export interface OfferHandlersDeps extends OptimisticJobCache {
  user: SupaUser | null;
  refresh: () => void | Promise<unknown>;
  setStatusFilter: (filter: string) => void;
  /**
   * The acceptance gate: payout-ready, from one live Stripe read. Identity
   * verification stopped being part of it on 2026-10-01 (migration
   * 20261001222911); see src/lib/awardGate.ts.
   */
  checkHelperAwardEligibility: ReturnType<typeof useStripeConnectCheck>["checkHelperAwardEligibility"];
  selectedJob: Job | null;
  setSelectedJob: (job: Job | null) => void;
  /** The offered job's applicants as the poster's list holds them. */
  applications?: readonly EnrichedApplication[];
  setApplications: React.Dispatch<React.SetStateAction<EnrichedApplication[]>>;
  setInlineApplicants: React.Dispatch<React.SetStateAction<Record<string, EnrichedApplication[]>>>;
  deadlineDialogApp: EnrichedApplication | null;
  setDeadlineDialogApp: (app: EnrichedApplication | null) => void;
  setPendingAcceptApp: (app: Application | null) => void;
  setAwardBlockReason: (reason: AwardBlockReason | null) => void;
  /** Q1180: the steps a pending accept waits on (accept_job_offer said pending_setup). */
  setAcceptPendingMissing: (missing: AcceptMissing[] | null) => void;
  /** Q997: the "payment is held" pop-up, after an offer is sent or an accept completes. */
  setPaymentHeldSide: (side: PaymentHeldSide | null) => void;
  /** Board 78: the offered Helpr's name and the job's date, for the poster's what-next sheet. */
  setPaymentHeldWho: (who: PaymentHeldWho | null) => void;
  setRespondingHelperAppId: Dispatch<SetStateAction<string | null>>;
  /**
   * Synchronous in-flight guard for handleHelperResponse (accept/decline an
   * offer). Lives in the calling hook because this factory is re-created every
   * render; `respondingHelperAppId` is state, so two taps in one frame both
   * read null.
   */
  respondingInFlight: MutableRefObject<Set<string>>;
  /**
   * Owner 2026-10-25 (switch payout_after_hire): opens "You're hired. Set up
   * payouts to get paid." after a completed accept and answers true, in place
   * of the payment-held notice; false when it does not apply.
   */
  promptPayoutAfterHire?: (userId: string) => Promise<boolean>;
}

export function createOfferHandlers(deps: OfferHandlersDeps) {
  const {
    user,
    refresh,
    setStatusFilter,
    checkHelperAwardEligibility,
    optimisticallyPatchJob,
    rollbackActivity,
    selectedJob,
    setSelectedJob,
    applications = [],
    setApplications,
    setInlineApplicants,
    deadlineDialogApp,
    setDeadlineDialogApp,
    setPendingAcceptApp,
    setAwardBlockReason,
    setAcceptPendingMissing,
    setPaymentHeldSide,
    setPaymentHeldWho,
    setRespondingHelperAppId,
    respondingInFlight,
  } = deps;

  const acceptApplication = async (app: EnrichedApplication) => {
    hapticMedium();
    setDeadlineDialogApp(app);
  };

  /**
   * Poster declines a pending applicant. Marks the application as "rejected"
   * and, when `note` is provided, sends an in-app notification to the helper
   * so they know why.
   */
  const declineApplication = async (
    app: EnrichedApplication,
    note: string,
    // Unused since Q223: the server reads the job title itself.
    _jobTitle: string,
  ) => {
    hapticMedium();
    // `.eq("status", "pending")` makes the decline conditional. Without it, a
    // poster with the applicant list open in two tabs could accept in one and
    // decline in the other, leaving the job `accepted` with helper_id set while
    // that same application read `rejected` — two views of one deal disagreeing.
    // JOB-132 (audit 12-03): a null error is not a write. `.select("id")` reads back the rows that changed; zero
    // rows means "already hired or withdrawn elsewhere", said so and re-read, never toasted as a decline.
    // The reason rides ALONG WITH the status flip, not in a second
    // notification afterwards. notify_on_application() reads
    // NEW.decline_reason in the same statement and folds it into the ONE
    // notification it writes — this used to be a separate createNotification
    // call, which is why declining produced two notifications, one of them
    // with `link: null` (nothing to tap).
    const declineNote = note.trim();
    const declineUpdate = async (withReason: boolean) =>
      supabase
        .from("applications")
        .update(
          (withReason && declineNote
            ? { status: "rejected", decline_reason: declineNote }
            : { status: "rejected" }) as never,
        )
        .eq("id", app.id)
        .eq("status", "pending")
        .select("id");

    let { data: changed, error } = await declineUpdate(true);
    // applications.decline_reason ships in migration 20260831203052. Between
    // merge and `supabase db push` the column isn't there yet, so retry
    // without it and keep the legacy client-side notification for that window
    // only — otherwise the poster's reason would silently vanish.
    let columnMissing = false;
    if (
      error &&
      (String(error.code) === "PGRST204" ||
        String(error.code) === "42703" ||
        /decline_reason/i.test(String(error.message ?? "")))
    ) {
      columnMissing = true;
      ({ data: changed, error } = await declineUpdate(false));
    }
    if (error) {
      hapticError();
      toast.error("Couldn’t decline that applicant. Try again.");
      return false;
    }
    if (!changed || changed.length === 0) {
      hapticError();
      toast("This applicant was already hired or withdrew.");
      await refresh();
      return false;
    }
    hapticSuccess();
    toast("Applicant declined");
    // Optimistically update the in-memory applications list so the card
    // flips to "Declined" without waiting on a full refresh.
    setApplications((prev) =>
      prev.map((a) => (a.id === app.id ? { ...a, status: "rejected" as const } : a)),
    );
    setInlineApplicants((prev) => {
      const updated: typeof prev = {};
      for (const [jobId, apps] of Object.entries(prev)) {
        updated[jobId] = apps.map((a) =>
          a.id === app.id ? { ...a, status: "rejected" as const } : a,
        );
      }
      return updated;
    });
    // Deploy-lag fallback ONLY. On a database that already has
    // decline_reason, notify_on_application() has just written the single
    // notification (with the reason and a working link) and this is skipped —
    // sending here too is exactly the duplicate this change removes.
    if (columnMissing && declineNote) {
      // Server-built copy (Q223): it reads the stored decline_reason and the
      // poster's first name itself.
      await notifyJobParty({ user_id: app.helper_id, job_id: app.job_id, template: "application_declined" });
    }
    return true;
  };

  /**
   * Confirms the offer from ResponseDeadlineDialog. Every failure path THROWS
   * an Error carrying the human-readable reason (after rolling back the
   * optimistic patch) — the dialog catches it and renders the message inline,
   * keeping itself open with Send re-enabled. It used to only fire a toast,
   * which is transient and sat BEHIND the open dialog, so a server award-gate
   * refusal looked like the button doing nothing (a poster tapped Send four
   * times against jobs_award_gate with zero visible response).
   */
  const confirmAcceptWithDeadline = async (deadlineHours: number, initialMessage?: string, day?: string) => {
    if (!deadlineDialogApp || !selectedJob || !user) {
      // This used to `return` silently — the dialog stayed open and Send just
      // did nothing. Report the impossible state and tell the user something.
      report(new Error("confirmAcceptWithDeadline called without app/job/user"), {
        tags: { source: "useOfferHandlers.confirmAcceptWithDeadline" },
        context: {
          hasApp: !!deadlineDialogApp,
          hasJob: !!selectedJob,
          hasUser: !!user,
        },
      });
      throw new Error("Couldn't prepare this offer — please close and try again.");
    }
    // The answer-by time the SERVER will write (accept_application,
    // 20261005184940): never past the job's start. Computed here only so the
    // optimistic card shows the same instant the refetch will; the RPC clamps
    // whatever this sends. NEVER refused here: this device's clock can be
    // ahead of the server's, so "too soon" is the server's call alone
    // (job_starts_too_soon, worded by RPC_ERROR_COPY).
    // JPO-09: `day` is the one the poster picked on an "any day this week" job.
    const planned = offerResponseDeadline(deadlineHours, day ? { ...selectedJob, date_needed: day } : selectedJob);
    const deadline = (planned.ok ? planned.deadline : new Date(Date.now() + deadlineHours * 3_600_000)).toISOString();
    // Optimistic: move the posted job into the "Awaiting Response" bucket
    // (status accepted, no helper_confirmed_at) right away so the card jumps
    // instead of waiting on the RPC + refetch. Rolled back on any error path.
    // A group job stays 'open' while it is only partially staffed — only the
    // accept that fills the last slot closes it — so don't optimistically show
    // it as accepted. The refetch below settles the real roster state.
    const isGroupJobOptimistic = !!(selectedJob as { is_group_job?: boolean }).is_group_job;
    const snapshot = optimisticallyPatchJob(selectedJob.id, {
      ...(isGroupJobOptimistic ? {} : { status: "accepted" as const }),
      helper_id: deadlineDialogApp.helper_id,
      response_deadline: deadline,
    });
    // Group jobs take a different RPC. accept_application requires the job to
    // be 'open' and immediately flips it to 'accepted', so on a job needing N
    // helpers only the FIRST accept could ever succeed and the roster was never
    // populated. accept_group_application (migration 20260804122000) instead
    // counts the roster inside the job's row lock, inserts the slot, and holds
    // the job 'open' until the final slot is filled.
    const isGroupJob = !!(selectedJob as { is_group_job?: boolean }).is_group_job;
    // An applicant who suggested another day/time (owner 2026-10-23): hiring them
    // agrees to it. The dialog said so before Send; this RPC moves the job to that
    // day/time and hires in one transaction (20261023134752). The plain accept is
    // refused for them (suggested_time_not_agreed), so this is the only way.
    const agreesToSuggestion = !isGroupJob && !!deadlineDialogApp.suggested_date;
    const { data: hired, error } = isGroupJob
      ? await supabase.rpc("accept_group_application", {
          p_application_id: deadlineDialogApp.id,
          p_deadline: deadline,
          p_offer_message: initialMessage ?? undefined,
        })
      : agreesToSuggestion
      ? await supabase.rpc("accept_application_at_suggested_time", {
          p_application_id: deadlineDialogApp.id,
          p_deadline: deadline,
          p_offer_message: initialMessage ?? undefined,
        })
      // The first day is the plain hire, so it works on a database that does not have the day hire yet.
      : day && day !== selectedJob.date_needed
      ? await supabase.rpc("accept_application_on_day", {
          p_application_id: deadlineDialogApp.id,
          p_day: day,
          p_deadline: deadline,
          p_offer_message: initialMessage ?? undefined,
        })
      : await supabase.rpc("accept_application", {
          p_application_id: deadlineDialogApp.id,
          p_deadline: deadline,
          p_offer_message: initialMessage ?? undefined,
        });

    if (error) {
      // No direct-UPDATE fallback, on purpose. There used to be one for a
      // not-yet-deployed RPC (PGRST202) that wrote jobs.status='accepted' and
      // jobs.helper_id straight from the client: a hire with none of the RPC's
      // checks (an application exists, nobody is blocked, the row lock). The
      // hire RPCs are the only way to hire (trg_hire_columns_rpc_only,
      // 20260924042503, Q346), so the database refuses that write anyway.
      rollbackActivity(snapshot);
      hapticError();
      // The POSTER's own ID, asked when they send the offer (owner 2026-11-20, 20261120205350): open the one ID sheet.
      if (isPosterIdRefusal(error)) {
        void openPosterIdCheckFor(error);
        throw new Error(posterIdAtOfferCopy());
      }
      // A payout-gate refusal of THIS applicant. A single job's Hire is only
      // an offer and is never refused for the Helpr's Stripe state: the gate
      // (payout setup and Stripe ID) is at the Helpr's accept (20261003193541,
      // owner 2026-10-02/03). A
      // crew hire is an offer too since 20261007011530 (the member's Confirm
      // waits on payout setup). The poster can do nothing about
      // someone else's Stripe account, so name the situation plainly rather
      // than offering them a fix that isn't theirs to make.
      const blocked = awardBlockFromError(error);
      if (blocked) {
        throw new Error(
          posterAwardBlockMessage(
            blocked,
            deadlineDialogApp.profiles?.full_name ?? undefined,
          ),
        );
      }
      throw new Error(
        (isGroupJob
          ? rpcErrorMessage("accept_group_application", error)
          : agreesToSuggestion
          ? rpcErrorMessage("accept_application_at_suggested_time", error)
          : day && day !== selectedJob.date_needed
          ? rpcErrorMessage("accept_application_on_day", error)
          : rpcErrorMessage("accept_application", error)) ??
          // Q1586(c): the database refused this Helpr (trg_*_refuse_under_18);
          // the poster is never told why (no age), and retrying cannot help.
          (/helper_unavailable/.test(String((error as { message?: unknown }).message ?? ""))
            ? "This Helpr can't take this job. Pick someone else."
            : null) ??
          // Raised by a TRIGGER, so no RPC's copy table can hold it (20261023134752): the plain hire of an
          // applicant who suggested another day/time (an older screen that could not show it).
          (/suggested_time_not_agreed/.test(String((error as { message?: unknown }).message ?? ""))
            ? "This applicant suggested a different day or time. Refresh, then hire them to agree to it."
            : null) ??
          // Also a TRIGGER's (enforce_test_account_off_real_jobs, 20261102071213, Q1755): the App Review
          // account may apply to a real job but is never hired, offered or put on a crew. Plain words, no reason.
          (/test_account_real_job/.test(String((error as { message?: unknown }).message ?? ""))
            ? "This applicant can't be hired. Pick someone else."
            : null) ??
          "Couldn’t send the offer. Try again.",
      );
    }
    // `?job=`, not `?filter=offered`: `offered` is a legacy filter key with no
    // chip in the five-bucket strip, so the helper landed on a filtered list
    // with nothing selected — 33 such rows in prod. The applications row was
    // just set to `accepted` above, so `?job=` resolves against it and Activity
    // both selects the live bucket ("Needs you", since the offer is being held
    // for them) and pulses the card.
    // JOB-171: the Helpr's "New job offer" is written by the database in the offer's own transaction
    // (trg_notify_helper_on_job_offer / _crew_offer), so nothing here can leave an offer nobody was told about.
    // Success moment — the poster just hired an applicant. hapticSuccess is
    // a result haptic (fires even under Reduce Motion); the overlay itself
    // self-respects reduced motion (static check, no draw-in).
    hapticSuccess();
    // JOB-510: a hire is an offer until the Helpr accepts (crew or solo), so the moment says so.
    fireSuccessMoment({ label: "Offer sent" });
    // First-hire aha (Q222): the poster's jobs that now have a Helpr picked.
    // <= 1 covers the job this offer just assigned (same shape as the
    // FirstJobAccepted count below). Analytics must never break the flow.
    void (async () => {
      try {
        const { count, error: hiredErr } = await supabase
          .from("jobs")
          .select("id", { count: "exact", head: true })
          .eq("customer_id", user.id)
          .not("helper_id", "is", null);
        if (!hiredErr && (count ?? 0) <= 1) track(AhaEvent.FirstHelperHired, { job_id: selectedJob.id });
      } catch { /* analytics must never break the flow */ }
    })();
    setDeadlineDialogApp(null);
    setSelectedJob(null);
    setApplications([]);
    setInlineApplicants(prev => { const copy = { ...prev }; delete copy[selectedJob.id]; return copy; });
    // W-CREWNEXT: accept_group_application answers with the roster (slots_filled, slots_total, roster_complete).
    const roster = isGroupJob && Array.isArray(hired) ? hired[0] as unknown as { slots_filled?: number; slots_total?: number } | undefined : undefined;
    const total = roster?.slots_total ?? (selectedJob.is_group_job ? Number(selectedJob.helpers_needed ?? 2) : 1);
    const crew = isGroupJob ? { filled: roster?.slots_filled ?? 1, total } : null;
    // Q997 (owner, 2026-10-07): the poster is told the payment is held.
    // Opened once the "Applicant hired" moment has faded, so it never lands
    // under it (measured 2026-10-07: the check overlay covered the sentence).
    setPaymentHeldWho({ name: deadlineDialogApp.profiles?.full_name ?? null, dateNeeded: day ?? selectedJob.date_needed ?? null, startTime: selectedJob.start_time ?? null, cardHeld: selectedJob.payment_status === "held", crew });
    window.setTimeout(() => setPaymentHeldSide("poster"), SUCCESS_MOMENT_LIFETIME_MS + 250);
    await refresh();
    // The poster's OWN view after hiring. Same defect as the links above:
    // "offered" is a legacy key with no chip, so this left the strip with
    // nothing selected on the one screen the poster was just sent to. Ask the
    // single source of truth for the bucket the job is actually in now
    // (accepted + unconfirmed → "Waiting", or "Needs you" if its day has
    // already passed) instead of naming one.
    if (crew && crew.filled < crew.total) {
      // A crew with a spot open is still listed, so it sits with the applicants left to pick from, not under Waiting.
      const left = applications.filter((a) => a.status === "pending" && a.id !== deadlineDialogApp.id).length;
      setStatusFilter(postedActivityBucket({ ...selectedJob, status: "open" }, left));
      return;
    }
    setStatusFilter(
      postedActivityBucket({
        status: "accepted",
        helper_id: deadlineDialogApp.helper_id,
        helper_confirmed_at: null,
        date_needed: day ?? selectedJob.date_needed,
      }),
    );
  };

  /**
   * A direct offer has no `applications` row — the poster stamps the offer on
   * the JOB and useActivityData fabricates a card row with `id =
   * "direct-<jobId>"`. Every application-keyed RPC below would receive that
   * string where a uuid is expected and fail with 22P02, so this path is
   * routed to the job-keyed `respond_to_direct_offer` RPC instead.
   */
  const isSyntheticDirectOffer = (app: Application) => app.id.startsWith("direct-");

  /**
   * The Working card's own read of the job says its card is only HELD (Q2399): the accept is the hire,
   * so capture_hold goes first instead of an accept the database is certain to refuse
   * (payment_not_captured, a 403 in every held accept: audit 2026-10-28 F6). A stale read costs one
   * extra request, never a charge (withCardHoldCapture).
   */
  const heldCard = (app: Application) => (app as Application & { job?: { payment_status?: string | null } | null }).job?.payment_status === "held";

  const respondToDirectOffer = async (app: Application, accept: boolean) => {
    // Q1185 (owner, 2026-10-03: "Same as a regular offer"): the server decides
    // the accept, as accept_job_offer does. Ready, it completes now and the
    // poster is told; otherwise it is remembered and the thank-you dialog
    // lists only what is missing. The live Stripe read first writes Stripe's
    // current verdict onto the profile; its own verdict no longer stops the tap.
    if (accept) await checkHelperAwardEligibility();

    // Shipped by migration 20260820000000; the accept since 20261003214350.
    // Q2399: accepting a direct offer on a held card is the hire: the card is charged first.
    // Review N2: an "any day this week" offer says which day a yes books. That day goes with the yes, and the server
    // refuses a different one before anything is charged.
    const shownDay = accept ? shownOfferDay((app as Application & { job?: Job | null }).job) : null;
    const answerOffer = () => supabase.rpc("respond_to_direct_offer", { p_job_id: app.job_id, p_accept: accept });
    const { data, error, holdMessage } = await withCardHoldCapture<{ data?: unknown; error: unknown }>(app.job_id, async () => {
      if (!shownDay) return answerOffer();
      const onDay = await supabase.rpc("accept_direct_offer_on_day", { p_job_id: app.job_id, p_day: shownDay });
      // Merge landed, migration not yet: the plain yes, as before.
      return onDay.error && isMissingRpcNamed(onDay.error, "accept_direct_offer_on_day") ? answerOffer() : onDay;
    }, { knownHeld: accept && heldCard(app), offerDay: shownDay });

    if (error) {
      hapticError();
      if (holdMessage) {
        toast.error(holdMessage);
        await refresh();
        return;
      }
      if (isMissingRpcNamed(error, "respond_to_direct_offer")) {
        // Merge landed, migration hasn't deployed yet (db-deploy.yml runs on
        // the merge commit). Say so instead of blaming the user's tap.
        toast.error("Offer responses are updating right now. Try again in a minute.");
        return;
      }
      // The RPC's guards, in the helper's language. Each one means the offer
      // moved out from under this card, so re-read rather than leave the same
      // two buttons sitting there to fail again.
      if (/offer_day_changed/.test(String((error as { message?: unknown }).message ?? ""))) {
        toast.error(wordInLang("jh.offer.dayChanged", "The day changed, please look again."));
        await rereadOfferDay(app.job_id);
        await refresh();
        return;
      }
      const guard = shownDay ? rpcErrorMessage("accept_direct_offer_on_day", error) : rpcErrorMessage("respond_to_direct_offer", error);
      if (guard) {
        toast.error(guard);
        await refresh();
        return;
      }
      const blocked = awardBlockFromError(error);
      if (blocked) {
        setPendingAcceptApp(app);
        setAwardBlockReason(blocked);
        return;
      }
      if (isUnfundedAwardRefusal(error)) {
        toast.error(UNFUNDED_AWARD_COPY);
        await refresh();
        return;
      }
      // Q1586(c): a saved birthday under 18 (the applications trigger).
      if (isUnder18Refusal(error)) {
        toast.error(UNDER_18_APPLY_COPY);
        return;
      }
      report(error, { tags: { source: "useOfferHandlers.respondToDirectOffer" } });
      toast.error("Couldn’t record your response. Try again.");
      return;
    }

    const answer = (data ?? {}) as { action?: string; missing?: AcceptMissing[] };
    if (accept && answer.action === "pending_setup") {
      const missing = answer.missing ?? [];
      hapticSuccess();
      setPendingAcceptApp(app);
      setAcceptPendingMissing(missing);
      setAwardBlockReason(reasonFromMissing(missing) ?? "helper_payout_setup_incomplete");
      await refresh();
      return;
    }
    hapticSuccess();
    if (accept) {
      fireSuccessMoment({ label: "Job accepted" });
      // Q997: the Helpr is told the payment is held (a direct offer, accepted),
      // unless the payout-setup prompt opens instead (its words say it).
      if (!(user && (await deps.promptPayoutAfterHire?.(user.id)))) {
        setPaymentHeldWho({ name: null, dateNeeded: null, jobId: app.job_id });
        window.setTimeout(() => setPaymentHeldSide("helpr"), SUCCESS_MOMENT_LIFETIME_MS + 250);
      } else {
        // FTU-0323: the "You're hired" steps open once the payout pop-up closes (ActivityOfferDialogs); this job's.
        setPaymentHeldWho({ name: null, dateNeeded: null, jobId: app.job_id });
      }
      await refresh();
      // FTU-0318: the Active chip, never the hidden legacy "accepted" filter (All lit, other cards gone).
      setStatusFilter("active");
    } else {
      // JOB-189 (audit 12-03): the decline is confirmed in words, as the application-offer decline is.
      toast("Offer declined. No strike.");
      await refresh();
    }
  };

  // Everything an accepted offer does on the Helpr's side once the accept is
  // COMPLETE: the payment-held notice, the funnel events, and the
  // move to the Accepted bucket. Runs on accept_job_offer's 'accepted' answer
  // (Q1180).
  const afterAccepted = async (app: Application) => {
    if (!user) return;
  // Q997 (owner, 2026-10-07): the Helpr is told the payment is held. (Q1680,
  // owner 2026-10-21: our W-9 form is removed, so nothing else opens here.)
  // Owner 2026-10-25: the payout-setup prompt opens instead when it applies.
  if (!(await deps.promptPayoutAfterHire?.(user.id))) {
    setPaymentHeldWho({ name: null, dateNeeded: null, jobId: app.job_id });
    setPaymentHeldSide("helpr");
  } else {
    // FTU-0323: the "You're hired" steps open once the payout pop-up closes (ActivityOfferDialogs); this job's.
    setPaymentHeldWho({ name: null, dateNeeded: null, jobId: app.job_id });
  }

  hapticSuccess();
  // Funnel: helper accepted an offer — closes the "applied → hired" gap
  // in the helper funnel that previously had zero instrumentation.
  const ppoProps = ppoTrackingProps();
  track(AhaEvent.JobAccepted, { job_id: app.job_id, ...ppoProps });
  // First-acceptance aha — count prior confirmed acceptances by this
  // helper (helper_confirmed_at != null). ≤ 1 covers the row we just
  // wrote since the count read may race the just-written update.
  try {
    const { count } = await supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("helper_id", user.id)
      .not("helper_confirmed_at", "is", null);
    if ((count ?? 0) <= 1) {
      track(AhaEvent.FirstJobAccepted, { job_id: app.job_id, ...ppoProps });
    }
  } catch { /* analytics must never break the flow */ }
  await refresh();
  // FTU-0318: the Active chip, never the hidden legacy "accepted" filter.
  setStatusFilter("active");
  };

  const handleHelperResponse = async (app: Application, accept: boolean) => {
    // Same-frame double tap: both calls share one render's closure, so only
    // the ref sees the first. Cleared in `finally` below.
    if (!user || respondingInFlight.current.has(app.id)) return;
    respondingInFlight.current.add(app.id);
    setRespondingHelperAppId(app.id);
    try {
    if (isSyntheticDirectOffer(app)) {
      await respondToDirectOffer(app, accept);
      return;
    }
    if (accept) {
      // Q1180 (owner, 2026-10-02/03): the server decides, in one call.
      // accept_job_offer completes the accept now when payout setup and Stripe
      // ID are both done (and tells the poster), or records it as pending and
      // answers with what is missing: the thank-you dialog lists only that,
      // and the accept completes by itself when Stripe reports both done. The
      // live Stripe read first writes Stripe's current verdict onto the profile
      // (useStripeConnectCheck), so a Helpr who just finished setup is judged
      // on it; its own verdict no longer stops the tap.
      await checkHelperAwardEligibility();
      // Q2399: the accept on a held card is the hire: the card is charged first.
      const { data: acceptData, error: acceptError, holdMessage } = await withCardHoldCapture(app.job_id, () => supabase.rpc("accept_job_offer", { p_job_id: app.job_id }), { knownHeld: heldCard(app) });
      if (!acceptError) {
        const result = (acceptData ?? {}) as { state?: string; missing?: AcceptMissing[] };
        if (result.state === "pending_setup") {
          const missing = result.missing ?? [];
          hapticSuccess();
          setPendingAcceptApp(app);
          setAcceptPendingMissing(missing);
          setAwardBlockReason(reasonFromMissing(missing) ?? "helper_payout_setup_incomplete");
          await refresh();
          return;
        }
        await afterAccepted(app);
        return;
      }
      // Every refusal is accept_job_offer's own. There is no fallback any
      // more (Q1187): the pre-RPC path PATCHed helper_confirmed_at itself,
      // which confirmed the job with no "accepted your offer" notice and left
      // the other applications pending, and the database refuses that write
      // since 20261004001807 (jobs_award_gate: accept_required).
      hapticError();
      if (holdMessage) {
        toast.error(holdMessage);
        await refresh();
        return;
      }
      const blocked = awardBlockFromError(acceptError);
      if (blocked) {
        setPendingAcceptApp(app);
        setAwardBlockReason(blocked);
        return;
      }
      if (isUnfundedAwardRefusal(acceptError)) {
        toast.error(UNFUNDED_AWARD_COPY);
        await refresh();
        return;
      }
      const guard = rpcErrorMessage("accept_job_offer", acceptError);
      if (guard) {
        toast.error(guard);
        await refresh();
        return;
      }
      // Q1214 (3): the hourly offer sweep locks job then profile; when this
      // accept is the deadlock VICTIM (40P01) nothing was written, and a retry
      // succeeds. Said so, and logged under its own tag so the rate is visible.
      if (String((acceptError as { code?: string }).code ?? "") === "40P01") {
        report(acceptError, { severity: "warning", tags: { source: "useOfferHandlers.acceptJobOffer", deadlock_victim: "true" } });
        toast.error("This job was being updated at the same moment. Nothing changed: tap Accept again.");
        return;
      }
      report(acceptError, { tags: { source: "useOfferHandlers.acceptJobOffer" } });
      toast.error("Couldn’t accept the job. Try again.");
    } else {
      // Decline — atomic via the decline_job_offer RPC: app rejection, job
      // reopen and the poster's notice run in one transaction. It files no
      // strike (owner, 2026-10-05, Q1281; 20261012184444), so it answers
      // action "none"; the ladder branches below stay for any older server
      // body still answering a rung during a deploy window. If the RPC isn't deployed yet the decline fails CLOSED
      // (see below) — there is deliberately no client-side re-implementation
      // of the consequence ladder.
      let actionTaken: string;

      const { data: rpcData, error: rpcError } = await supabase.rpc("decline_job_offer", {
        p_application_id: app.id,
      });

      if (rpcError) {
        // Q2190: only a PGRST202 for decline_job_offer itself is the deploy window. A message match
        // ("could not find the function ... schema cache") also matched a changed signature.
        const rpcMissing = isMissingRpcNamed(rpcError, "decline_job_offer");
        if (!rpcMissing) {
          hapticError();
          const guard = rpcErrorMessage("decline_job_offer", rpcError);
          if (guard) {
            // offer_not_active: the RPC's guard is `jobs.helper_id = auth.uid()`. This card is
            // shown whenever the APPLICATION says accepted, which is a
            // different fact — the two can disagree (a reopened job, a poster
            // who reassigned, a partially-staffed group roster), and when they
            // do the helper taps a button the server was always going to
            // refuse. The old copy just said "no longer active" and left the
            // card sitting there with the same two dead buttons.
            //
            // Refresh so the card re-renders from the truth instead of
            // repeating the failure.
            toast.error(guard);
            await refresh();
            return;
          }
          // Not a guard and not the deploy window (a changed signature, a missing inner
          // function): a defect, so it is reported, as the old message match reported it.
          report(rpcError, { tags: { source: "useOfferHandlers.declineFailed" } });
          toast.error("Couldn’t record your response. Try again.");
          return;
        }
        // RPC missing (the merge → db-deploy window). The old fallback
        // re-implemented the RETIRED 5-strike ladder client-side (warning at
        // the 3rd, permanent at the 5th, no temp ban at all), so a helper who
        // declined during a deploy window was graded against rules the
        // backend no longer has. The consequence ladder is moderation logic —
        // it runs in one place, in the RPC's transaction, or not at all.
        // Fail closed like the group-accept fallback: record nothing locally
        // and ask for a retry once the migration lands.
        report(rpcError, { tags: { source: "useOfferHandlers.declineRpcMissing" } });
        hapticError();
        toast.error("Couldn’t record this right now. Try again shortly.");
        return;
      } else {
        // RPC returns a Json blob (type is `Json` per generated types), so
        // narrow it to the record shape we know it emits before reading.
        const rpcResult = (rpcData ?? {}) as { action?: string };
        actionTaken = rpcResult.action ?? "none";
      }

      // Consequence surfacing — the RPC's action, said in the ladder's real
      // terms. The RPC already inserts the helper's in-app notification for a
      // warning, so no client createNotification here (it used to double up —
      // two notifications for one strike, quoting the retired 5-strike math).
      if (actionTaken === "warning") {
        // Action "warning" is the SECOND strike: the final warning.
        toast.warning("This is your final warning. One more strike suspends your account for 7 days.");
      } else if (actionTaken === "temp_ban") {
        hapticError();
        // Third strike: 7-day suspension. The toast states it, but the banned
        // screen is the real surface — same hard document load as the
        // permanent path below, so no suspended session stays live in memory
        // (/account-banned reads ban_status/auto_suspended_until and renders
        // the temporary variant with the return date).
        toast.warning("Third strike. Your account is suspended for 7 days.");
        window.location.assign("/account-banned");
      } else if (actionTaken === "pending_ban_review" || actionTaken === "permanent_ban") {
        hapticError();
        // Fourth strike. As of 20260829010000 this comes back as
        // `pending_ban_review` — a REVERSIBLE 7-day restriction while an admin
        // decides, matching the message and cancellation ladders. The retired
        // "permanent_ban" string is still handled because there is a window
        // between this code shipping and the migration landing on prod.
        //
        // Same reasoning as CancellationDialog either way: this is not a toast.
        // Send them to the banned screen, which reads ban_status off the
        // profile and states the rule, the reason and the support path — and
        // does not auto-dismiss.
        //
        // window.location, not useNavigate: createOfferHandlers is a plain
        // factory function, not a React hook, so hooks cannot be called here.
        // A full document load is also the RIGHT behaviour for a ban — it tears
        // down all cached authed state rather than leaving a banned session
        // live in memory behind the screen.
        window.location.assign("/account-banned");
      }
      if (actionTaken === "none") {
        hapticMedium();
        toast("Offer declined");
      }
      // No client admin fan-out (Q308): create-notification refuses a
      // non-admin sending to an admin, so the old per-admin loop here never
      // delivered. Declining files no strike (Q1281), so there is no rung
      // for an admin to act on here.
      refresh();
    }
    } finally {
      respondingInFlight.current.delete(app.id);
      setRespondingHelperAppId((cur) => (cur === app.id ? null : cur));
    }
  };

  return {
    acceptApplication,
    declineApplication,
    confirmAcceptWithDeadline,
    handleHelperResponse,
  };
}
