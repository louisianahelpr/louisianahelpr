import { lazy, Suspense, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { formatName } from "@/lib/utils";
import { CheckCircle2, MessageCircle, UserMinus, XCircle } from "lucide-react";
import { toast } from "sonner";
import { report } from "@/lib/errorLogger";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { FORMER_MEMBER_LABEL } from "@/lib/deletedPerson";
import { useQueryClient } from "@tanstack/react-query";
import { MapPin } from "lucide-react";
import { queryKeys } from "@/lib/queryKeys";
import { hapticError, hapticSuccess } from "@/lib/haptics";
import { JobActionChip } from "@/components/job-card/JobActionRow";
import { CrewRowButton } from "@/components/job-card/CrewRowButton";
import { CrewActionError, crewApprovedAloneBy, crewConfirmByNote, crewRosterPill, crewNobodyLeft, posterApproveMember, posterConfirmMemberArrival, posterRemoveCrewMember, posterReportMemberNoShow } from "@/lib/crewLifecycle";
import { payoutDayLabel, STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../supabase/functions/_shared/escrowTiming";
import { Button } from "@/components/ui/button";
import { hasJobStarted } from "@/lib/dateUtils";
import { noShowReportOpen } from "@/lib/noShowOpens";
import { confirmConsequential } from "@/lib/toastPolicy";
import type { GroupHelper } from "./groupHelper";
import UserAvatar from "@/components/UserAvatar";
import { Link, useInRouterContext } from "react-router-dom";
import { memberProfilePath } from "@/lib/profileLink/memberProfilePath";
import { CrewHowItWorks } from "@/components/job-card/CrewHowItWorks";
import { crewNoShowShareBack, crewShareBack } from "@/lib/crewMoneyCopy";
import { wordInLang } from "@/lib/i18n/inLang";
import { ArriveConfirm } from "@/pages/posts/postedJobCard/ArriveConfirm";
import { useCrewClosedSpots } from "@/pages/posts/postedJobCard/useCrewClosedSpots";

const CrewRemoveDialog = lazy(() => import("@/components/CrewRemoveDialog").then((m) => ({ default: m.CrewRemoveDialog })));

/** Label for a roster slot whose helper has deleted their account.
 *
 * NOT "Helpr". `helper_id` went nullable in 20260902014651: account deletion
 * severs the identity but KEEPS the row, because the roster is the poster's
 * record of who worked a completed job. So a null here is a real, permanent
 * state, not a failed lookup — and the previous `|| "Helpr"` fallback rendered
 * it identically to a member whose profile read merely errored, which is the
 * one thing the poster must not confuse it with: one of those people can still
 * be messaged and paid, and the other cannot. */

export function GroupJobHelpers({
  jobId,
  helpersNeeded,
  isOwner,
  jobStatus,
  initialHelpers,
  dateNeeded,
  startTime,
  onCancelJob,
  onMessage,
}: {
  jobId: string;
  helpersNeeded: number;
  isOwner: boolean;
  /**
   * `jobs.status`. Removal is only offered while the crew is still being
   * assembled ('open'), which is the same window the DELETE policy allows —
   * see the note on `canRemove` below. Omitting it hides removal entirely
   * rather than rendering a control that will be refused.
   */
  jobStatus?: string | null;
  /**
   * Optional pre-fetched group-helper rows for this job. When provided
   * (including an empty array), the per-card initial 2-query waterfall
   * (group_job_helpers + profiles) is skipped — the parent has already
   * batched-fetched group helpers across every active group-job card on
   * the page. `undefined` (the default) falls back to the legacy
   * per-mount fetch for callers outside the Activity surface.
   */
  initialHelpers?: GroupHelper[];
  /** `jobs.date_needed` / `jobs.start_time`: "Didn't show" is offered only once the start has passed (JOBS-3). */
  dateNeeded?: string | null;
  startTime?: string | null;
  /** The card's own Cancel (tryCancelJob -> CancellationDialog -> poster_cancel_job), offered when every
   *  member was reported a no-show and nobody is left (crewNobodyLeft, JOBS-3). */
  onCancelJob?: () => void;
  /** The job page's roster (JA-32): a Message button per hired member. Omitted (the Posted card) = none. */
  onMessage?: (helperId: string) => void;
}) {
  // Seed from the parent-batched rows when present so we don't fire two
  // queries per group-job card on every Activity render.
  const [helpers, setHelpers] = useState<GroupHelper[]>(initialHelpers ?? []);
  // The roster is known once the parent supplied it or our own read came back (crewNobodyLeft).
  const [rosterKnown, setRosterKnown] = useState(initialHelpers !== undefined);
  const [removingIds, setRemovingIds] = useState<Set<string>>(new Set());
  const [pendingRemoval, setPendingRemoval] = useState<GroupHelper | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [pendingNoShow, setPendingNoShow] = useState<GroupHelper | null>(null);
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [pendingApproval, setPendingApproval] = useState<GroupHelper | null>(null);
  // FTU-0386 (fix queue 12-03 Q4-49): the crew row asks "Did {first} arrive?" first, the same ArriveConfirm as the
  // job page and the Posted card; only "Yes, they're here" confirms.
  const [pendingArrival, setPendingArrival] = useState<GroupHelper | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  // JOB-513: the member's photo links to their profile wherever a router is mounted (every app screen is; a bare
  // render of this roster outside one keeps the photo without the link, as SosShareButton does).
  const inRouter = useInRouterContext();

  useEffect(() => {
    // Only fall back to a per-card fetch when the parent did NOT supply
    // pre-fetched data. Activity surfaces always supply it (even as an
    // empty array meaning "no rows yet"), so the initial round-trip is
    // eliminated.
    if (initialHelpers === undefined) loadHelpers();
    // `initialHelpers` is read once on mount to decide whether to skip
    // the fallback fetch. Live updates flow through the sync-effect
    // below, not here.
  }, [jobId]);

  // Keep local helpers in sync when the parent re-supplies a fresh
  // batch — e.g. after the activity cache invalidates and refetches.
  useEffect(() => {
    if (initialHelpers !== undefined) {
      setHelpers(initialHelpers);
      setRosterKnown(true);
    }
  }, [initialHelpers]);

  const loadHelpers = async () => {
    const { data, error } = await supabase
      .from("group_job_helpers")
      .select("*")
      .eq("job_id", jobId);
    if (error) {
      console.error("[GroupJobHelpers] failed to load group helpers:", error);
      report(error, { severity: "warning", tags: { source: "GroupJobHelpers.load" } });
      toast.error("Couldn’t load group Helprs.");
      return;
    }
    const rows = (data ?? []) as unknown as GroupHelper[];
    if (rows.length > 0) {
      // Drop the departed members before building the `.in()` list — a null in
      // a PostgREST `in.(...)` list is not "match nothing", it is a malformed
      // filter, and there is no profile to find for them anyway.
      const helperIds = rows.map((h) => h.helper_id).filter((id): id is string => !!id);
      // get_safe_profiles, not `profiles`: the poster cannot read another
      // account's profiles row (RLS), so that select came back EMPTY with no
      // error and every member read "Helpr" — measured 2026-10-05 on prod as
      // poster-e2e: profiles 200 [], get_safe_profiles both names (Q1382).
      // With a per-member "Confirm they've arrived", the poster must tell them apart.
      const { data: profiles, error: profilesError } = helperIds.length
        ? await supabase.rpc("get_safe_profiles", { user_ids: helperIds })
        : { data: [], error: null };
      if (profilesError) {
        console.error("[GroupJobHelpers] failed to load helper profiles:", profilesError);
        report(profilesError, { severity: "warning", tags: { source: "GroupJobHelpers.profiles" } });
      }
      const nameMap = new Map(profiles?.map((p) => [p.user_id, formatName(p.full_name, "Helpr")]) || []);
      // JOB-513: the photo too, so the poster can tell who is at the door.
      const avatarMap = new Map(profiles?.map((p) => [p.user_id, p.avatar_url ?? null]) || []);
      setHelpers(
        rows.map((h) => ({
          ...h,
          helperAvatarUrl: h.helper_id ? avatarMap.get(h.helper_id) ?? null : null,
          helperName: h.helper_id
            ? nameMap.get(h.helper_id) || "Helpr"
            : FORMER_MEMBER_LABEL,
        }))
      );
    } else {
      setHelpers([]);
    }
    setRosterKnown(true);
  };

  /**
   * Removal is only possible while the crew is still being assembled.
   *
   * rpc_poster_remove_crew_member (20261206175919, JOB-495; it replaced the
   * DELETE policy from 20260901030422) requires `jobs.status = 'open'`,
   * which is exactly the window `accept_group_application` holds the job in
   * until the final slot fills. After that the job is a live commitment with
   * escrow behind it and a Helpr who has arranged their day around it —
   * dropping them is a cancellation that owes them notice and a fee
   * settlement, not a row delete. Rendering the control past that point would
   * be a button the server refuses on every tap, which is what this component
   * shipped with: there was no DELETE policy at all, so every removal matched
   * zero rows, forever.
   */
  const canRemove = isOwner && jobStatus === "open";
  // Jobs audit 11-21 (L26): the job page's roster (it passes onMessage) wears the page's button look, icon beside the
  // words; the Posted card's roster keeps its grid chips. Guard: src/test/crewRosterButtonsRow1121.test.tsx.
  const CrewChip = onMessage ? CrewRowButton : JobActionChip;

  /**
   * THE POSTER'S PER-MEMBER "Confirm they've arrived" (Q1382). A crew has no lead
   * (Q407): each member's arrival is confirmed on their own roster row by
   * rpc_poster_confirm_member_arrival, and that confirmation is the gate the
   * server enforces before that member can mark their part done
   * (enforce_group_member_completion_gates). Offered only for a member who has
   * checked in and is not confirmed yet, on a job in a state the RPC admits.
   */
  const arrivalConfirmable = (h: GroupHelper) =>
    isOwner &&
    !!h.helper_id &&
    !!h.helper_arrived_at &&
    !h.poster_confirmed_arrival_at &&
    // JOB-494: GPS verified it (the 10-08 rule), so the poster owes no tap and the member can already finish.
    !h.helper_arrival_verified_at &&
    (jobStatus === "accepted" || jobStatus === "in_progress" || jobStatus === "revision_requested");

  const confirmArrival = async (h: GroupHelper) => {
    if (!h.helper_id || confirmingId) return;
    setConfirmingId(h.id);
    try {
      const stamp = await posterConfirmMemberArrival(jobId, h.helper_id);
      setHelpers((prev) => prev.map((x) => (x.id === h.id ? { ...x, poster_confirmed_arrival_at: stamp } : x)));
      hapticSuccess();
      toast.success(`${h.helperName || "Your Helpr"} is confirmed on site.`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    } catch (err) {
      hapticError();
      const copy = err instanceof CrewActionError ? err.copy : null;
      if (!copy) {
        report(err instanceof CrewActionError ? err.original ?? err : err, {
          tags: { source: "GroupJobHelpers.confirmArrival" },
        });
      }
      toast.error(copy ?? "Couldn’t confirm that arrival. Try again.");
      if (initialHelpers === undefined) void loadHelpers();
      else void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    } finally {
      setConfirmingId(null);
    }
  };

  /**
   * THE POSTER'S PER-MEMBER "Didn't show" (JOBS-3, owner 2026-10-31: "a no-show
   * member gets nothing + a strike; others are never held up"). The rules are
   * rpc_poster_report_member_no_show's (20261101031804): after the start, on a
   * member who confirmed their spot and has not checked in, been confirmed on
   * site or finished. The server closes the spot, records the strike once,
   * tells them, and completes the crew if everyone else is already done; their
   * share comes back to the poster with the unfilled spots at payout.
   */
  /**
   * JOBS-3 "Confirm work" (owner 2026-10-31: crew members are paid individually once the poster confirms they
   * worked). rpc_poster_approve_member's rules (20261101044659): the poster, a crew under way, a member who marked
   * their part done and was not confirmed yet. `poster_confirmed_completion_at === undefined` (a caller that did not
   * select it) offers nothing: the row cannot say whether it was already confirmed.
   */
  const workConfirmable = (h: GroupHelper) =>
    isOwner &&
    !!h.helper_id &&
    h.status === "accepted" &&
    !!h.helper_completed_at &&
    h.poster_confirmed_completion_at === null &&
    (jobStatus === "in_progress" || jobStatus === "revision_requested");

  /** JOB-508: when an early finisher's part is approved without the poster. The last one to finish has no such time. */
  const confirmByNote = (h: GroupHelper): string | null => {
    if (!workConfirmable(h)) return null;
    const crew = helpers.filter((x) => x.helper_id);
    const lastDone = crew.every((x) => x.helper_completed_at)
      ? crew.map((x) => x.helper_completed_at as string).sort((a, b) => Date.parse(a) - Date.parse(b)).pop() ?? null
      : null;
    const when = crewApprovedAloneBy(
      { helper_completed_at: h.helper_completed_at ?? null, poster_confirmed_completion_at: h.poster_confirmed_completion_at },
      { status: jobStatus, helper_completed_at: lastDone },
    );
    return when ? crewConfirmByNote(when) : null;
  };

  const approveWork = async (h: GroupHelper) => {
    if (!h.helper_id || approvingId) return;
    setApprovingId(h.id);
    try {
      const { approvedAt, payoutDueAt } = await posterApproveMember(jobId, h.helper_id);
      setHelpers((prev) => prev.map((x) => (x.id === h.id ? { ...x, poster_confirmed_completion_at: approvedAt } : x)));
      hapticSuccess();
      // A money step: the poster is told the member's pay day (a plain toast.success renders nothing under toastPolicy).
      confirmConsequential(`${h.helperName || "Your Helpr"}'s work is confirmed. They're paid on ${payoutDayLabel(payoutDueAt) ?? "their pay day"}.`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    } catch (err) {
      hapticError();
      const copy = err instanceof CrewActionError ? err.copy : null;
      if (!copy) {
        report(err instanceof CrewActionError ? err.original ?? err : err, {
          tags: { source: "GroupJobHelpers.approveWork" },
        });
      }
      toast.error(copy ?? "Couldn’t confirm that Helpr’s work. Try again.");
      if (initialHelpers === undefined) void loadHelpers();
      else void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    } finally {
      setApprovingId(null);
    }
  };

  const noShowReportable = (h: GroupHelper) =>
    isOwner &&
    !!h.helper_id &&
    h.status === "accepted" &&
    !!h.helper_confirmed_at &&
    !h.helper_arrived_at &&
    !h.poster_confirmed_arrival_at &&
    !h.helper_completed_at &&
    (jobStatus === "accepted" || jobStatus === "in_progress" || jobStatus === "revision_requested") &&
    // F284 (owner 11-11): 30 minutes after a timed start, as rpc_poster_report_member_no_show (20261111214523).
    noShowReportOpen(dateNeeded, startTime);

  const reportNoShow = async (h: GroupHelper) => {
    if (!h.helper_id || reportingId) return;
    setReportingId(h.id);
    try {
      const { jobComplete } = await posterReportMemberNoShow(jobId, h.helper_id);
      const nobodyLeft = !helpers.some((x) => x.id !== h.id && x.helper_id != null);
      setHelpers((prev) => prev.filter((x) => x.id !== h.id));
      hapticSuccess();
      // Consequential (toastPolicy rule 1 and 2): a strike for the member and money back to the poster, and nothing on
      // screen says either, so it must show (a plain toast.success is a no-op under applyToastPolicy).
      confirmConsequential(
        jobComplete
          ? `${h.helperName || "That Helpr"} is reported. The rest of your crew is done, so you can approve the job.`
          : nobodyLeft
          ? `${h.helperName || "That Helpr"} is reported. Nobody is left on your crew, so you can cancel and get all your money back.`
          : `${h.helperName || "That Helpr"} is reported. ${crewNoShowShareBack()}`,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    } catch (err) {
      hapticError();
      const copy = err instanceof CrewActionError ? err.copy : null;
      if (!copy) {
        report(err instanceof CrewActionError ? err.original ?? err : err, {
          tags: { source: "GroupJobHelpers.reportNoShow" },
        });
      }
      toast.error(copy ?? "Couldn’t report that no-show. Try again.");
      if (initialHelpers === undefined) void loadHelpers();
      else void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    } finally {
      setReportingId(null);
    }
  };

  const removeHelper = async (id: string, feeCents: number | null) => {
    if (removingIds.has(id)) return;
    const removed = helpers.find((h) => h.id === id);
    setRemovingIds((prev) => new Set(prev).add(id));
    // Optimistically drop the helper so the UI updates on tap.
    setHelpers((prev) => prev.filter((h) => h.id !== id));

    // JOB-495 (audit 12-03): ONE server call takes them off AND tells them. This used to be a client DELETE plus a
    // notifications insert from the poster's browser, and that insert is refused for every poster (notifications
    // INSERT is admin-only), so the member was dropped in silence while the dialog promised they would be told.
    // rpc_poster_remove_crew_member (20261206175919) writes the notice in the same transaction, and the old DELETE
    // policy is gone. The wrapper throws unless the body names the slot it removed (a null error is not a write).
    let failure: unknown = null;
    try {
      await posterRemoveCrewMember(jobId, id, feeCents);
    } catch (err) {
      failure = err;
    }

    setRemovingIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });

    if (failure) {
      hapticError();
      // A mapped refusal is the rule working (shown, not reported); anything else is a fault.
      const copy = failure instanceof CrewActionError ? failure.copy : null;
      if (!copy) {
        report(failure instanceof CrewActionError ? failure.original ?? failure : failure, {
          tags: { source: "GroupJobHelpers.remove" },
        });
      }
      toast.error(copy ?? "Couldn’t remove Helpr. Try again.");
      // Revert: re-add the removed helper, or reload if we lost the snapshot.
      if (removed) {
        setHelpers((prev) => (prev.some((h) => h.id === id) ? prev : [...prev, removed]));
      } else {
        loadHelpers();
      }
      return;
    }
    if (feeCents) {
      const amount = (feeCents / 100).toFixed(2);
      confirmConsequential(wordInLang("jw.crewRemovedPaid", `They're off the crew. $${amount} of their share is theirs for their time.`, { amount }));
    }
    void queryClient.invalidateQueries({ queryKey: ["crew-closed-spots", jobId] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
  };

  // `status === "accepted"` is the roster's DEFAULT, so every row counts unless
  // something has explicitly moved it. `helpersNeeded` is poster-supplied and
  // has been null/0 on legacy rows: guard the divisor or the progress bar's
  // width becomes `Infinity%`/`NaN%` and the caption reads "-1 more Helprs".
  const slotTotal = Math.max(1, Math.floor(helpersNeeded) || 1);
  const filledSlots = helpers.filter((h) => h.status === "accepted").length;
  // A spot closed close to the start (JOB-503, or a block) can't be filled again, so it isn't an open spot.
  const closedSpots = useCrewClosedSpots(
    { id: jobId, is_group_job: true, status: jobStatus, helpers_needed: slotTotal },
    isOwner && rosterKnown ? helpers : undefined,
  ) ?? 0;
  const remaining = Math.max(0, slotTotal - filledSlots - closedSpots);
  const everySpotClosed = isOwner && jobStatus === "open" && rosterKnown && helpers.length === 0 && closedSpots >= slotTotal;
  // JOB-510: a hire is an offer until the member taps Accept my spot (helper_confirmed_at), so the header counts accepts.
  const acceptedSlots = helpers.filter((h) => h.status === "accepted" && !!h.helper_confirmed_at).length;
  const offersOut = filledSlots - acceptedSlots;
  const started = hasJobStarted(dateNeeded, startTime, new Date());
  const nobodyLeft = isOwner && !!onCancelJob && crewNobodyLeft(jobStatus, helpers, rosterKnown, started);

  return (
    /* FLAT, like the poster tracker (6e3d2f7d1) and HelperTrackerPanel
       (owner-approved 2026-09-14). The only caller renders this inside
       PostedJobCard's JobCardShell, which is already the glass card; the
       `rounded-2xl liquid-glass p-card` wrapper drew a bordered box inside it.
       Guard: src/test/noNestedTrackerCard.test.ts (cross-file job-card walk). */
    <div className="space-y-3">
      {/* Board 119: "Your crew · 2 of 3 hired", then one row per member and per open spot. No crew lead:
          a crew has none (Q407). Montserrat: a section label, not a moment. */}
      <h3 className="text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {wordInLang("jw.crewHeader", `Your crew · ${acceptedSlots} of ${slotTotal} accepted`, { accepted: acceptedSlots, total: slotTotal })}
        {offersOut > 0 && ` · ${offersOut === 1 ? wordInLang("jw.crewOfferOut", "1 offer out") : wordInLang("jw.crewOffersOut", `${offersOut} offers out`, { n: offersOut })}`}
      </h3>
      {helpers.length > 0 && (
        <div className="space-y-2">
          {helpers.map((h) => (
            <div key={h.id} data-crew-member="" className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-b-0">
              <div className="flex items-center gap-3">
                {/* JOB-513: the member's photo (the shared avatar, the initial as its fallback), tappable to their profile. */}
                {h.helper_id && inRouter ? (
                  <Link to={memberProfilePath(h.helper_id)} aria-label={`${h.helperName || "Helpr"}'s profile`} className="shrink-0 rounded-full" onClick={(e) => e.stopPropagation()}>
                    <UserAvatar userId={h.helper_id} src={h.helperAvatarUrl ?? null} name={h.helperName} pixelSize={40} alt="" className="w-10 h-10" fallbackClassName="text-ds-13" />
                  </Link>
                ) : (
                  <UserAvatar userId={h.helper_id} src={h.helperAvatarUrl ?? null} name={h.helperName} pixelSize={40} alt="" className="shrink-0 w-10 h-10" fallbackClassName="text-ds-13" />
                )}
                <span className="text-ds-15 font-semibold text-foreground">{h.helperName}</span>
                <span className={`text-ds-11 px-1.5 py-0.5 rounded-full ${
                  h.status === "accepted" ? "bg-primary/10 text-primary" : "bg-secondary text-secondary-foreground"
                }`}>
                  {crewRosterPill(h)}
                </span>
              </div>
              {/* A3-34 (audit 11-01): one action group on every row: Message (outline) first, the step (green) last.
                  Area 03 L12 (design audit 11-18): the group is its own full-width row under the name with the buttons
                  SIDE BY SIDE in equal halves; right-aligned, each chip wrapped onto its own line at 390 (Message over
                  Didn't show, a column of narrow pills hugging the right edge). Guard: src/test/area03JobsPosterPass2.test.tsx. */}
              <div className="flex w-full min-w-0 basis-full items-center gap-2 [&>[data-job-action-chip]]:min-w-0 [&>[data-job-action-chip]]:flex-1" data-crew-actions="">
                {onMessage && h.helper_id && h.status === "accepted" && (
                  <CrewChip
                    icon={MessageCircle}
                    label="Message"
                    ariaLabel={`Message ${h.helperName || "this Helpr"}`}
                    tone="message"
                    onClick={() => { if (h.helper_id) onMessage(h.helper_id); }}
                  />
                )}
                {noShowReportable(h) && (
                  <CrewChip
                    icon={XCircle}
                    label={reportingId === h.id ? "Reporting…" : "No-show"}
                    ariaLabel={`Report that ${h.helperName || "this Helpr"} was a no-show`}
                    // Walk 3 12-1 (JP3-8): on the job page it is the quiet outline (an exit, not the next step);
                    // filled, it was the loudest button on the crew page. The Posted card's chip keeps its tint.
                    tone={onMessage ? "quietDanger" : "danger"}
                    disabled={reportingId !== null}
                    onClick={() => setPendingNoShow(h)}
                  />
                )}
                {arrivalConfirmable(h) && (
                  <CrewChip
                    icon={MapPin}
                    label={confirmingId === h.id ? "Confirming…" : "Confirm they've arrived"}
                    ariaLabel={`Confirm ${h.helperName || "this Helpr"} arrived`}
                    tone="primary"
                    disabled={confirmingId !== null}
                    onClick={() => setPendingArrival(h)}
                  />
                )}
                {workConfirmable(h) && (
                  <CrewChip
                    icon={CheckCircle2}
                    label={approvingId === h.id ? "Confirming…" : "Confirm work"}
                    ariaLabel={`Confirm ${h.helperName || "this Helpr"}'s work`}
                    tone="primary"
                    disabled={approvingId !== null}
                    onClick={() => setPendingApproval(h)}
                  />
                )}
                {canRemove && (
                  // JOB-531 (audit 1216): a bare 16px XCircle (the same icon as the no-show chip) read as "dismiss this
                  // card". It is a labelled chip like the other actions now. Confirm first: this drops a Helpr who
                  // has already accepted.
                  <CrewChip
                    icon={UserMinus}
                    label="Remove"
                    ariaLabel={`Remove ${h.helperName || "this Helpr"} from this crew`}
                    tone={onMessage ? "quietDanger" : "danger"}
                    disabled={removingIds.has(h.id)}
                    onClick={() => setPendingRemoval(h)}
                  />
                )}
              </div>
              {confirmByNote(h) && (
                <p className="basis-full text-ds-13 text-muted-foreground" data-crew-confirm-by="">{confirmByNote(h)}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* JOB-534 (audit 1216): one row per unfilled seat put a wall of identical "Open spot" rows (about 560px for a
          crew of 10) over the Applicants button. One row now: up to 4 overlapping dashed circles and the count. */}
      {remaining > 0 && (
        <div data-open-spots="" className="flex min-h-14 items-center gap-3 py-1">
          <span aria-hidden className="flex shrink-0 -space-x-4">
            {Array.from({ length: Math.min(remaining, 4) }, (_, i) => (
              <span key={i} className="h-10 w-10 rounded-full border-2 border-dashed border-border bg-card" />
            ))}
          </span>
          <span className="text-ds-15 font-semibold text-muted-foreground">
            {remaining === 1 ? wordInLang("jw.crewOpenSpot", "1 open spot") : wordInLang("jw.crewOpenSpots", `${remaining} open spots`, { n: remaining })}
          </span>
        </div>
      )}
      {/* How a crew works, from the real rules: ONE Approve & Pay pays every member on the roster their frozen share
          (process-scheduled-payouts pays each group_job_helpers row its share_cents; no per-member confirm is read,
          lead trace 2026-10-29, audit A2-B10; the old line said "Each Helpr is paid on their own when you confirm"),
          and a dropped spot can be refilled from the applicants (the sentence below says how). */}
      <CrewHowItWorks payoutDays={STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} />
      {/* Not beside the nobody-left Cancel: with no one on the crew the whole budget comes back on the cancel. */}
      {remaining > 0 && !nobodyLeft && (
        <p className="text-ds-11 text-muted-foreground text-center">
          {/* Q1378 (owner 2026-10-05): a booked crew a member left carries on.
              The server keeps it booked, lets the poster refill the spot from
              their applicants before the start, and refunds the empty spot's
              share when the job pays out. */}
          {jobStatus === "accepted" && !started
            ? `${remaining} spot${remaining > 1 ? "s" : ""} open. The rest of your crew is still on. Hire from your applicants before the start. ${crewShareBack()}`
            : jobStatus === "accepted" || jobStatus === "in_progress" || jobStatus === "revision_requested"
              ? `${remaining} spot${remaining > 1 ? "s" : ""} open. ${crewShareBack()}`
              : `${remaining} more Helpr${remaining > 1 ? "s" : ""} needed`}
        </p>
      )}

      {nobodyLeft && (
        <div data-crew-nobody-left="" className="space-y-2">
          <p className="text-ds-13 text-muted-foreground">
            Nobody from your crew came. Cancel the job and you get all your money back.
          </p>
          <Button variant="outline" size="lg" className="w-full rounded-full text-ds-15 text-destructive-ink" onClick={onCancelJob}>
            Cancel and get a refund
          </Button>
        </div>
      )}

      {everySpotClosed && (
        <div data-crew-every-spot-closed="" className="space-y-2">
          <p className="text-ds-13 text-muted-foreground">
            {wordInLang("jw.crewAllClosed", "Every spot is closed, so nobody can take this job now. Cancel it to get the rest of your money back.")}
          </p>
          {onCancelJob && (
            <Button variant="outline" size="lg" className="w-full rounded-full text-ds-15 text-destructive-ink" onClick={onCancelJob}>
              {wordInLang("jw.crewAllClosedCancel", "Cancel this job")}
            </Button>
          )}
        </div>
      )}

      {pendingRemoval && (
        <Suspense fallback={null}>
          <CrewRemoveDialog
            jobId={jobId}
            slotId={pendingRemoval.id}
            name={pendingRemoval.helperName}
            accepted={!!pendingRemoval.helper_confirmed_at}
            onClose={() => setPendingRemoval(null)}
            onConfirm={(feeCents) => {
              const target = pendingRemoval;
              setPendingRemoval(null);
              void removeHelper(target.id, feeCents);
            }}
          />
        </Suspense>
      )}

      <BrandConfirmDialog
        open={pendingApproval !== null}
        onOpenChange={(next) => { if (!next) setPendingApproval(null); }}
        title="Confirm their work?"
        description={
          <>
            {pendingApproval?.helperName || "This Helpr"} marked their part done. Confirm only if it is: they&apos;re paid
            their share on their own {STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days from now, and it can&apos;t be taken back.
          </>
        }
        primaryLabel="Confirm work"
        onPrimary={() => {
          const target = pendingApproval;
          setPendingApproval(null);
          if (target) void approveWork(target);
        }}
        secondaryLabel="Cancel"
      />

      <ArriveConfirm
        open={pendingArrival !== null}
        first={pendingArrival?.helperName?.trim().split(/\s+/)[0] ?? ""}
        onClose={() => setPendingArrival(null)}
        onPrimary={() => {
          const target = pendingArrival;
          setPendingArrival(null);
          if (target) void confirmArrival(target);
        }}
      />

      <BrandConfirmDialog
        open={pendingNoShow !== null}
        onOpenChange={(next) => { if (!next) setPendingNoShow(null); }}
        title="Report a no-show?"
        description={
          <>
            {pendingNoShow?.helperName || "This Helpr"} will be taken off the crew, won't be paid, and gets a
            no-show on their record. {crewNoShowShareBack()} The rest of your crew is paid as usual.
          </>
        }
        primaryLabel="Report no-show"
        primaryTone="sienna"
        primaryHaptic="warning"
        onPrimary={() => {
          const target = pendingNoShow;
          setPendingNoShow(null);
          if (target) void reportNoShow(target);
        }}
        secondaryLabel="Cancel"
      />
    </div>
  );
}
