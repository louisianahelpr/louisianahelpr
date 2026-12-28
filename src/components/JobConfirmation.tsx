import { useEffect, useState } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { offerIdentityCheckAfterConfirm } from "@/lib/identityCheck";
import { NudgeConfirmLink } from "@/components/job-card/NudgeConfirmLink";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogCallout,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
} from "@/components/ui/dialog";
import { CheckCircle2, CalendarClock } from "lucide-react";
import { confirmDeadlineMs, confirmOpensMs, confirmReposts, helprConfirmClosed, jobDayStart, jobStartTimeLabel, posterConfirmClosesMs, type ConfirmHire } from "@/lib/jobDate";
import { confirmByWhen, confirmDeadlineSentence, confirmScheduledFor, confirmUrgencyText, helprWaitingLead } from "./jobConfirmationWords";
import { slotLabel } from "@/components/tracker/jobProgressState";
import { JOB_TIMEZONE } from "../../supabase/functions/_shared/cancellationFee";
import { toast } from "sonner";
import { hapticError, hapticSuccess } from "@/lib/haptics";
import { report } from "@/lib/errorLogger";
import { rpcErrorCode } from "@/lib/lifecycleErrors";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import { recordConfirmInActivityCache } from "@/lib/confirmActivityCache";
import { JobStepRowSlot } from "@/components/job-card/jobStepRow";
import { confirmOpensWords } from "@/components/job-card/confirmationOpensClock";
// The row's own done-state surface, so the poster's "already confirmed" box
// matches the Tipped / Reviewed boxes rather than inventing a fourth grey.
import { JobStepPrimaryButton } from "@/components/job-card/JobActionRow";
import { helperDayOfConfirmation } from "@/components/job-card/helperDayOfConfirmation";
import { takeFaceAction } from "@/components/job-card/faceActionRequest";
import { posterConfirmWarning } from "./posterConfirmWarning";

/** The Helpr's day-before step, on its button (owner, 2026-10-08). */
const helperConfirmLabel = () => wordInLang("jw.cf.helprBtn", "Confirm you'll be at the job");
/** The poster's day-before confirm, in full: the button shows "Confirm" (owner 11-01, pairLabel.ts buttonLabel). */
const posterConfirmLabel = () => wordInLang("jw.cf.posterBtn", "Confirm it's still on");
export { helperDayOfConfirmation };

export function JobConfirmation({
  jobId,
  isOwner,
  isHelper,
  posterConfirmedAt,
  helperConfirmedAt,
  helperDayofConfirmedAt = null,
  dateNeeded,
  startTime = null,
  hire = null,
  jobStatus,
  helperOnTheWayAt,
  helperArrivedAt = null,
  onConfirm,
  onCantMakeIt,
  variant = "card",
  embedded = false,
  hideNotYetOpen = false,
  otherFirstName = null,
  rescheduled = false,
  jobTitle = null,
  openNow = false,
  reposts = true,
}: {
  jobId: string;
  isOwner: boolean;
  isHelper: boolean;
  posterConfirmedAt: string | null;
  helperConfirmedAt: string | null;
  /** The helper's DAY-BEFORE stamp (migration 20260824213000). Distinct from
   *  `helper_confirmed_at`, which is written at accept time — possibly days
   *  early — and therefore can't answer "are you still on?". */
  helperDayofConfirmedAt?: string | null;
  dateNeeded: string;
  /** The job's start time, for the day-before window (helperDayOfConfirmation). */
  startTime?: string | null;
  /** FTU-1728: the job itself; a late hire's confirm deadline is an hour after it, or later (confirmDeadlineMs). */
  hire?: ConfirmHire | null;
  jobStatus?: string;
  helperOnTheWayAt?: string | null;
  /** The Helpr's "I've arrived" stamp (hands the poster's row to the arrival confirm). */
  helperArrivedAt?: string | null;
  onConfirm?: () => void;
  /**
   * Opens the caller's existing cancel/decline flow (CancellationDialog for
   * posters, the helper_cancel_booking confirm for Helprs) — this component
   * has no backend logic of its own for backing out. Omitted where the
   * caller has no such flow to hand back to (e.g. ActiveJobSection, where
   * the job is already day-of and past the point of backing out).
   */
  onCantMakeIt?: () => void;
  /**
   * `"card"` (default) is the standalone glass card with its own heading,
   * date line and the two You/Other status chips — unchanged, and still what
   * the poster's card renders.
   *
   * `"inline"` is for a caller that has MERGED this step into its own tracker
   * panel (the helper's My Jobs card). Owner, 2026-08-30: "bottom box needs to
   * be merged in the live tracker" and "remove you posted confirmed etc." — so
   * inline drops the chrome, the heading, the "Tap to let the other party know
   * it's a go" line, the repeated date and BOTH status chips, and renders only
   * the control. The tracker rail it now sits inside already says which step
   * the job is on; the chips restated that in a second vocabulary, which is the
   * duplication the merge exists to remove.
   */
  variant?: "card" | "inline";
  /** Card variant without its own `rounded-2xl liquid-glass p-3` chrome, for a
   *  caller that already sits inside a card (the poster's PostedJobCard, inside
   *  JobCardShell). The heading, date and chips stay; only the box goes.
   *  `src/test/noNestedTrackerCard.test.ts` enforces it at every call site. */
  embedded?: boolean;
  /** The card draws the "Confirmation opens in" clock itself, as a row of its
   *  CountdownRows beside "until the job starts" (owner, 2026-10-07, Q1399:
   *  every clock on the card in one place, one format, soonest first). See
   *  confirmationOpensClock in
   *  src/components/job-card/confirmationOpensClock.ts. */
  hideNotYetOpen?: boolean;
  /** The other side's first name, for the poster's status line ("Yusef confirms the day before"). */
  otherFirstName?: string | null;
  /** The date or time was moved by an accepted change (useJobRescheduled, owner 2026-10-21): both sides
   *  confirm the NEW slot, and the words say so ("Confirm the new time, Thu 9:00 AM"). */
  rescheduled?: boolean;
  /** The job's name, shown first in the confirm sheet so the member knows WHICH job they confirm (owner 2026-10-31, LEAD-CONFIRM-WORDS / LEAD-JOBPAGE-LAYOUT). */
  jobTitle?: string | null;
  /** Open the confirm sheet as soon as it can (the job page's "Confirm it's still on", LEAD-JOBPAGE-LAYOUT): the
   *  caller remounts it per tap. Same owed-and-open rule as the card's face request. */
  openNow?: boolean;
  /** JOB-633: false for a series visit or a crew job (repostsOnMissedConfirm): the sweep never reposts those. */
  reposts?: boolean;
}) {
  useLanguage(); // JOB-252: re-drawn in the reader's language
  const theirName = otherFirstName || wordInLang("jw.sc.yourHelprLow", "your Helpr");
  const theirNameCap = otherFirstName || wordInLang("jw.sc.yourHelprCap", "Your Helpr");
  const confirmWord = wordInLang("jw.cf.confirm", "Confirm");
  const [confirming, setConfirming] = useState(false);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [localConfirmedAt, setLocalConfirmedAt] = useState<string | null>(null);
  // A minute tick, so the "opens in" clock below actually counts (else it sits on a stale number).
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);
  void tick;
  // The collapsed card's face asked for this confirm (faceActionRequest, owner 2026-10-23): open the SAME dialog
  // this card's own button opens, only while the confirm is open and still owed by this viewer.
  useEffect(() => {
    const owed = !(isOwner ? posterConfirmedAt : helperDayofConfirmedAt) && Date.now() >= confirmOpensMs(dateNeeded);
    if (owed && (openNow || takeFaceAction(jobId, "confirm"))) setShowConfirmDialog(true);
  }, [jobId, isOwner, posterConfirmedAt, helperDayofConfirmedAt, dateNeeded, openNow]);

  const jobDate = jobDayStart(dateNeeded);
  const now = new Date();
  const hoursUntilJob = (jobDate.getTime() - now.getTime()) / (1000 * 60 * 60);
  // ONE window, ONE deadline (Q1647, _shared/confirmDeadline.ts): on at midnight the day before, owed until T-2h.
  const opensMs = confirmOpensMs(dateNeeded);
  const confirmOpen = now.getTime() >= opensMs;
  const deadlineMs = confirmDeadlineMs(dateNeeded, startTime, hire);

  /* THE HELPER'S card hides once they are on the way or beyond: they have
     answered "still on?" with their feet, and the tracker below takes over.
     Unchanged.

     THE POSTER'S DOES NOT ANY MORE (owner, 2026-09-19: "on poster i see no
     button to ... confirmed offered"). Their confirmation is a separate stamp
     (`poster_confirmed_at`) that the Helpr setting off does not answer — so
     this line deleted the poster's ONLY confirm-offer control, and its
     "You: Confirmed / Pending" read-back with it, the instant the Helpr tapped
     "I'm on my way", whether or not the poster had ever confirmed. A poster who
     had not confirmed lost the box before they could; one who had lost any
     trace that they did.

     The 24h window below is UNCHANGED and deliberately so: widening when a
     poster may confirm is a policy call, not a rendering fix. */
  if (helperOnTheWayAt && !isOwner) return null;
  // Poster's row, from On My Way: PosterConfirmationPrimary's arrival box is the one primary (owner, 2026-10-08).
  if (variant === "inline" && isOwner && (helperOnTheWayAt || helperArrivedAt)) return null;

  const isLiveJob = jobStatus === "accepted" || jobStatus === "in_progress";
  /* THE WINDOW CLOSES WHEN THE JOB DAY DOES — for the helper.
     `hoursUntilJob` is measured from MIDNIGHT of the job date, so the old -12
     floor closed this card at NOON on the day of the job. For an evening
     booking that is hours before the helper sets off, and it left a hole in the
     gate the tracker now depends on: HelperTrackerPanel holds "I'm on my way"
     until the day-of confirmation lands, and it can only do that while there is
     a control here to land it with. Past -12 the card vanished, the gate had to
     stand down rather than dead-end the helper, and an unconfirmed helper on an
     8 PM job could set off at 1 PM exactly as before.
     -24 is "any time on the job day", which is the window this card always
     described in words.
     THE POSTER'S runs to the job's START (owner, 2026-10-08, Q1566: "there is
     no place for me to confirm the job is still on"): the old -12 closed it at
     NOON on the job day, so a same-day 2 PM job had no "I'm still on" after
     12:00. No start time: the end of the job day. */
  const posterWindowEnd = posterConfirmClosesMs(dateNeeded, startTime);
  const showConfirmation =
    isLiveJob && confirmOpen && (isOwner ? now.getTime() < posterWindowEnd : !helprConfirmClosed(dateNeeded, now.getTime()));

  /* NOT-YET-OPEN IS A STATE, NOT AN ABSENCE.
     This component used to `return null` for every accepted job more than 24
     hours out — while JobTracking, right above it, printed "Confirm the job
     below to unlock the next step". So a helpr who accepted a job three weeks
     ahead was told to do something with nothing underneath to do it with, and
     no way to find out when there would be (owner: "they need ... a way to
     cofnrim 24 hours that they will be there ... actually look at what youre
     doing and make sure its good work bc its not rn", and "they need a
     coundown for the time to confirm they will be at the job").

     Same card, same two status chips, no button — plus the clock the helpr was
     missing. The window opens at midnight the day before (confirmOpensMs); a
     malformed date_needed (never on prod: NOT NULL DATE) renders nothing. */
  if (Number.isNaN(opensMs)) return null;
  if (isLiveJob && !confirmOpen) {
    /* The Helpr's primary BEFORE the window opens is this step, greyed (owner,
       2026-10-08: "they must confirm 24 hours before they can mark on their
       way, so that button should be confirm you will be at the job, not on my
       way"). */
    const opensAtForNote = new Date(opensMs);
    /* THE POSTER'S CARD NEVER SHOWS A DISABLED FUTURE STEP (owner, 2026-10-21: "the primary button must be
       the action that stage actually needs"). Before the window it says when it opens; the step's own
       primary ("Message Yusef") takes the slot. */
    // JOB-615: a caller that hides the before-window note hides it for the poster too; the card's own clock row
    // already says when confirming opens, so this line was the 3rd or 4th copy of the rule.
    if (hideNotYetOpen) return null;
    if (variant === "inline" && isOwner) {
      return (
        <JobStepRowSlot slot="note">
          <p className="font-sans text-ds-10" data-poster-confirm-wait-note="" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {/* JOB-249: confirmOpensWords names the date too when it is more than 6 days away. */}
            {wordInLang("jw.cf.bothBefore", `You and ${theirName} confirm the day before.`, { name: theirName })} {confirmOpensWords(opensAtForNote.getTime())}
          </p>
        </JobStepRowSlot>
      );
    }
    /* THE HELPR'S CARD NEVER SHOWS A GREYED CONFIRM EITHER (lead ruling 2026-10-21): the step's own primary
       ("Message Lexi") holds the slot; the tracker line says the moment it opens ("Confirm the day before.
       Opens Wed 12:00 AM") and the card's clock counts down to it, so nothing is added here. (The return is above.) */
    // The shared helper, not midnight minus 24h: that is 23:00 or 01:00 on the two DST days. F270 (owner 11-11):
    // the day and time in words ("Confirm opens Thu at 12:00 AM."), never a running "1d 10h" clock.
    const opensWords = confirmOpensWords(opensMs, now);
    // The window AND the deadline, quoted together: a confirm is owed until 2 hours
    // before the start, then the job is reposted (owner, 2026-10-08). confirmDeadlineSentence reads confirmDeadlineMs.
    /* A STRIP, not a card: the date is already on the card twice; what was
       missing is one clock and one sentence. */
    return (
      <>
        <div
          className="flex items-start gap-2 p-2 rounded-ds-sm border"
          style={{
            background: "hsl(var(--amber-tint) / 0.05)",
            borderColor: "hsl(var(--amber-tint) / 0.20)",
            color: "hsl(var(--muted-foreground))",
          }}
        >
          <CalendarClock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
          <div className="min-w-0">
            <p className="text-ds-11 font-semibold" data-confirm-opens-words="">
              {opensWords}
            </p>
            <p className="text-ds-10 mt-0.5">
              {wordInLang("jw.cf.weAsk", "The day before, we ask you both to confirm you're still on.")}
            </p>
            {!isOwner && (
              <p className="text-ds-10 mt-0.5 font-semibold tabular-nums" data-confirm-by-line="">
                {/* JOB-616: no start time means due the night before, never "2 hours before it starts". */}
                {confirmDeadlineSentence(dateNeeded, startTime, undefined, hire, reposts)}
              </p>
            )}
          </div>
        </div>
      </>

    );
  }

  if (!showConfirmation) return null;

  const handleConfirm = async () => {
    setConfirming(true);
    // The helper's day-before tap writes its OWN stamp. `helper_confirmed_at` was set the moment they accepted (maybe
    // days ago), so re-writing it here made this card a no-op for helpers and the "we ask you both" copy a
    // poster-only promise — the 2026-08-24 lifecycle review's first finding.
    const field = isOwner ? "poster_confirmed_at" : "helper_dayof_confirmed_at";
    // JOB-238: the stamp is written by confirm_job_still_on, never by a client UPDATE. The server checks the caller
    // is this job's poster or booked Helpr, the job is booked and the window is open, and stamps its own clock: a
    // direct PATCH let a Helpr stamp it days early (or with any time) and silence every reminder and the repost.
    // The RPC raises when nothing was written (job_not_live, not_your_job, confirm_not_open, ...), so the old
    // zero-row case (a job cancelled out from under the card) arrives here as an error, not as a quiet success.
    let confirmFailed = false;
    let confirmedAt = new Date().toISOString();
    try {
      const { data, error } = await supabase.rpc("confirm_job_still_on", { p_job_id: jobId });
      if (error) throw error;
      if (typeof data === "string" && data) confirmedAt = data;
    } catch (err) {
      const code = await rpcErrorCode("confirm_job_still_on", err);
      // Expected answers, not faults: none goes to Sentry. confirm_not_open is a phone clock running ahead of the
      // server's (the card opened a little early); not_signed_in is a lapsed session.
      const jobGone = code === "job_not_live" || code === "not_your_job" || code === "job_not_found" || code === "confirm_closed";
      const notOpen = code === "confirm_not_open";
      const signedOut = code === "not_signed_in";
      if (!jobGone && !notOpen && !signedOut) {
        report(err, { tags: { source: "JobConfirmation.handleConfirm" }, context: { jobId, field } });
      }
      confirmFailed = true;
      hapticError();
      toast.error(
        jobGone
          ? wordInLang("jw.confirmGone", "Couldn’t save that. This job may have been cancelled. Refresh the page.")
          : notOpen
            ? wordInLang("jw.confirmNotOpen", "You can confirm starting at midnight the day before.")
            : signedOut
              ? wordInLang("jw.confirmSignedOut", "You’re signed out. Sign in and try again.")
              : wordInLang("jw.confirmTryAgain", "Couldn’t confirm. Try again."),
      );
    }
    if (!confirmFailed) {
      hapticSuccess();
      setLocalConfirmedAt(confirmedAt);
      // Home's Next up, the nav badge and Jobs > Posted/Working drop the step at once (LEAD-NEEDSYOU-MISSING).
      recordConfirmInActivityCache(jobId, field, confirmedAt);
      onConfirm?.();
      if (!isOwner) void offerIdentityCheckAfterConfirm(); // confirm, THEN Stripe Identity, then On the way
      // The other side's "confirmed" notice is sent by confirm_job_still_on itself, in the same transaction as the
      // stamp (JOB-238 review): no second request here that a closed app or a dropped connection could lose.
    }
    setConfirming(false);
    setShowConfirmDialog(false);
  };

  // Only the Helpr's own tap counts (Q1570). One shared rule (see helperDayOfConfirmation above), so this card and
  // the tracker panel that gates "I'm on my way" on it cannot disagree.
  const helperDayOf = helperDayOfConfirmation({ helperConfirmedAt, helperDayofConfirmedAt, dateNeeded, startTime });
  const myConfirmed = localConfirmedAt || (isOwner ? posterConfirmedAt : helperDayOf);

  const urgencyText = confirmUrgencyText(hoursUntilJob);
  const scheduledFor = confirmScheduledFor(jobDate, jobStartTimeLabel(startTime));

  /* The confirm popup, hoisted out of the card's return so BOTH variants
     render the identical flow — the "Scheduled for" date, the no-show warning,
     and the hand-off to the caller's real cancel path. The inline variant drops
     the card's chrome, never its consequences. */
  const confirmDialog = (
    <Dialog open={showConfirmDialog} onOpenChange={setShowConfirmDialog}>
      <DialogContent>
        {/* Plain words by role, no "commit" (owner 2026-10-31, LEAD-CONFIRM-WORDS). */}
        <DialogHero title={isOwner ? wordInLang("jw.cf.titlePoster", "Confirm the job is still on") : wordInLang("jw.cf.titleHelpr", "Confirm you'll be there")} />
        <div className="space-y-3">
          {jobTitle?.trim() && (
            <p data-confirm-job-title="" className="text-ds-16 font-semibold text-foreground [overflow-wrap:anywhere]">{jobTitle.trim()}</p>
          )}
          <div
            className="rounded-ds-md p-3"
            style={{
              background: "hsl(var(--ivory-sand) / 0.4)",
              border: "0.5px solid hsl(var(--olivewood) / 0.10)",
            }}
          >
            <p className="text-ds-11 font-sans font-semibold uppercase tracking-[0.06em] text-muted-foreground mb-0.5">
              {wordInLang("jw.cf.scheduled", "Scheduled for")}
            </p>
            <p
              className="font-display font-bold leading-tight text-ds-16"
              style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.012em" }}
            >
              {/* F11 (audit 2026-10-28): the start time with the date, both on Louisiana time. */}
              {scheduledFor}
            </p>
          </div>
          {/* The SHARED consequence box. This was a hand-built copy of it —
              same 8% sienna fill, same sienna hairline, same AlertTriangle —
              one border width and one radius token off from the one
              BrandConfirmDialog renders behind every confirm in the app.
              The words name each side's real consequence (LEAD-CONFIRM-WORDS, owner 10-31): a poster
              who cancels within 24 hours of the start, once the Helpr confirmed, pays 25% of the price
              (50% inside 2 hours) and the sweep sends it to the Helpr (computeCancellationFee,
              void-cancelled-payments); before the Helpr confirms there is no fee. A Helpr keeps the
              no-show line. */}
          <DialogCallout>
            {posterConfirmWarning(isOwner, helperConfirmedAt, otherFirstName)}
          </DialogCallout>
        </div>
        <DialogFooter>
          {/* "Not now", not "Cancel" (F11): it sat beside the job-cancel link below, two cancels
              that do very different things. */}
          <DialogSecondaryAction onClick={() => setShowConfirmDialog(false)}>{wordInLang("jw.cf.notNow", "Not now")}</DialogSecondaryAction>
          <DialogPrimaryAction
            onClick={handleConfirm}
            disabled={confirming}
          >
            {confirming ? wordInLang("jw.cf.confirming", "Confirming…") : isOwner ? wordInLang("jw.cf.yesPoster", "Yes, it's still on") : wordInLang("jw.cf.yesHelpr", "Yes, I'll be there")}
          </DialogPrimaryAction>
        </DialogFooter>
        {/* Distinct from Cancel: Cancel just dismisses this popup, nothing
            changes. This hands off to the caller's real cancel/decline flow
            — a reliability strike for a Helpr backing out, a reopened job
            for a poster — so it can't read as a second, lighter Cancel. */}
        {onCantMakeIt && (
          <InlineTextButton
            onClick={() => { setShowConfirmDialog(false); onCantMakeIt(); }}
            className="w-full text-center text-ds-11 font-sans underline underline-offset-2 text-muted-foreground hover:text-foreground transition-colors"
          >
            {wordInLang("jw.cf.cancelJob", "Cancel job")}
          </InlineTextButton>
        )}
      </DialogContent>
    </Dialog>
  );

  /* THE DEADLINE, ONCE THE WINDOW IS OPEN. Same source as the sweeps
     (`confirmDeadlineMs`), so the card cannot imply a window longer than the
     one `sweep_confirm_reminders_and_repost` and `auto-expire-jobs` enforce. Helper-only: the poster's confirmation
     gates nothing and nothing expires on it. Rendered above the control in
     BOTH variants — the helper's tracker uses `inline`, which is only the
     button, so a deadline shown solely on the card variant would never reach
     the person it applies to. */
  // THE REPOST AT T-2h (owner, 2026-10-08; sweep_confirm_reminders_and_repost): the day-before confirm is owed until
  // 2 hours before the start, and the line says that moment (`deadlineMs` above). No start time: the job day's
  // midnight, minus 2 h.
  // JWO-13: on an "any time that day" job's own day the sweep reposts nobody (its start, midnight, has gone).
  const beingReposted = reposts && confirmReposts(deadlineMs, dateNeeded, startTime)
    && (!!startTime || !dateNeeded || now.getTime() < jobDayStart(dateNeeded).getTime());
  const deadlineNotice = !isOwner && isHelper && !myConfirmed && (
    <p
      className="text-ds-10 font-sans font-semibold tabular-nums mb-1.5"
      style={{ color: "hsl(var(--ink-deep))" }}
    >
      {/* JOB-245: minutes under an hour ("6m left"), never a rounded-up "1h left". */}
      {deadlineMs > now.getTime()
        ? confirmDeadlineSentence(dateNeeded, startTime, now.getTime(), hire, reposts)
        : beingReposted
          ? wordInLang("jw.cf.pastRepost", "You didn't confirm in time, so this job is being reposted to other Helprs.")
          // JOB-236 (owner Q1 A): a Helpr hired inside the last 2.5 hours is never reposted.
          : wordInLang("jw.cf.pastDue", "Tap Confirm so the person who posted it knows you're coming.")}
    </p>
  );

  /** The one control, shared by both variants so they can't drift.
   *
   *  text-ds-14, not the old text-ds-12: this is a row PRIMARY (it portals
   *  into the step row's primary slot on the inline variant) and every other
   *  primary in the activity cards is 14px — the chips are the 11px tier and
   *  nothing else is in between (owner, 2026-09-19: "the buttons word size and
   *  font need to be consistent"). `h-auto min-h-[44px]` replaces the flat
   *  `h-11` for the same reason JobStepPrimaryButton names it: inside the row
   *  the CSS releases the height so a two-line label fits, so a control that
   *  declares 44px and renders 61px is a size class the cascade defeated —
   *  the buttonGeometry a11y gate reads `h-auto` as "released on purpose".
   *  The 44px tap-target floor is unchanged. */
  // MOVED BY AN ACCEPTED CHANGE (owner, 2026-10-21): both sides confirm the NEW slot, and every line names it.
  const newSlot = rescheduled ? slotLabel(dateNeeded, startTime) : "";
  const confirmCtaClass = "w-full h-auto min-h-[44px] text-ds-14";
  const confirmCta = (isOwner || isHelper) && (
    !myConfirmed ? (
      <Button
        variant="primary"
        size="sm"
        onClick={() => setShowConfirmDialog(true)}
        aria-label={newSlot ? undefined : posterConfirmLabel()}
        className={confirmCtaClass}
      >
        <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
        {/* Owner 11-01: every confirm reads just "Confirm"; the full words are its name. */}
        {confirmWord}
      </Button>
    ) : null
    /* Poster confirmed: no greyed "Confirm they've arrived" here either (owner, 2026-10-21); the
       note under it says what happens next. */
  );
  // NUDGE (answer 1): while the other side still owes its confirm.
  const otherUnconfirmed = isOwner ? !helperDayOf : isHelper ? !posterConfirmedAt : false;
  const waitingWords = newSlot
    ? wordInLang("jw.cf.waitNew", `Waiting for ${theirName} to confirm ${newSlot}`, { name: theirName, slot: newSlot })
    : wordInLang("jw.cf.waitBy", `Waiting on ${theirName} to confirm by ${confirmByWhen(deadlineMs)}`, { name: theirName, when: confirmByWhen(deadlineMs) });
  const rescheduleNote = newSlot && !myConfirmed && (isOwner || isHelper) ? (
    <p className="font-sans text-ds-10 font-semibold" data-new-time-confirm-note="" style={{ color: "hsl(var(--ink-deep))" }}>
      {isOwner ? wordInLang("jw.cf.newPoster", `Confirm the new time, ${newSlot}`, { slot: newSlot }) : wordInLang("jw.cf.newHelpr", `Confirm you'll be there ${newSlot}`, { slot: newSlot })}
    </p>
  ) : null;
  const nudgeLine = showConfirmation && otherUnconfirmed && jobStatus === "accepted" ? (
    // The poster's one status line carries the Nudge (owner, 2026-10-21): "Waiting on Yusef to confirm, by Sat 7 AM · Nudge".
    <NudgeConfirmLink jobId={jobId} otherLabel={otherFirstName || (isOwner ? wordInLang("jw.sc.yourHelprCap", "Your Helpr") : wordInLang("jw.cf.posterCap", "The person who posted it"))} lead={isOwner && myConfirmed ? waitingWords : isHelper && myConfirmed ? helprWaitingLead(otherFirstName) : undefined} />
  ) : null;
  // The poster has answered: say what happens next, never a greyed future button (owner, 2026-10-21).
  // While the Helpr still owes theirs, the Nudge line above IS the status line ("Waiting on Yusef … · Nudge").
  const posterNextNote = isOwner && myConfirmed && !nudgeLine ? (
    <p className="font-sans text-center text-ds-10" data-poster-next-step-note="" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
      {helperDayOf ? wordInLang("jw.cf.both", `You're both confirmed. ${theirNameCap} taps On my way when they leave.`, { name: theirNameCap }) : `${waitingWords}.`}
    </p>
  ) : null;

  /* MERGED INTO THE TRACKER — no box, no heading, no date, no chips.
     Everything this variant drops is said by the step rail directly above it:
     "Confirmed" is the step, its colour is whether it's done, and this button
     is how it gets done. */
  if (variant === "inline") {
    /* Inside a job step card the control is that card's primary and renders in
       its ONE action row, the deadline on the line above it (owner,
       2026-09-14, VN-21). Outside one, both slots render in place. */
    /* THE ROW'S OWN CONTROL, not this file's panel CTA (owner, 2026-09-19,
       second report: "the buttons need to have the same size font and
       everything they shouldnt have all different stuff").

       This used to portal `confirmCta` — `confirmCtaClass`, an inline 14px
       button — straight into a row of stacked 11px chips, so "I'm still on"
       was a different object from the Message and Directions beside it. It is
       the easiest drift in the app to miss, because nothing under
       src/components/job-card draws it. It goes through
       `JobStepPrimaryButton` now, exactly like every other primary in that
       slot; the `done` tone carries the owner's other rule (the box stays,
       disabled, once it has been tapped) without a greyed-out green.

       The PANEL variant below still uses `confirmCta` — it is not in a row,
       and holding a standalone card CTA to the row's 11px would be the same
       mistake in the other direction. */
    const rowCta = (isOwner || isHelper) && (
      !myConfirmed ? (
        <JobStepPrimaryButton
          icon={CheckCircle2}
          label={newSlot ? confirmWord : isHelper ? helperConfirmLabel() : posterConfirmLabel()}
          onClick={() => setShowConfirmDialog(true)}
        />
      ) : null
      /* Poster confirmed: NO greyed "Confirm they've arrived" (owner, 2026-10-21, supersedes the
         2026-10-08 greyed next step). The step's own primary ("Message Yusef") takes the slot and
         the note says what happens next. The arrival box appears from On the way. */
    );
    return (
      <>
        <JobStepRowSlot slot="note">{rescheduleNote}{deadlineNotice}{posterNextNote}{nudgeLine}</JobStepRowSlot>
        <JobStepRowSlot slot="primary">{rowCta}</JobStepRowSlot>
        {confirmDialog}
      </>
    );
  }

  return (
    <>
      <div
        className={embedded ? "space-y-1.5" : "rounded-2xl liquid-glass p-3 space-y-1.5"}
        style={
          embedded
            ? undefined
            : {
                background:
                  "radial-gradient(80% 100% at 50% 0%, hsl(var(--burnt-sienna) / 0.08) 0%, transparent 60%)",
              }
        }
      >
        <div>
          <h3
            className="font-display font-bold leading-tight text-ds-14"
            style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
          >
            {wordInLang("jw.cf.stillOn", "Still on for this one?")}
          </h3>
        </div>
        <p
          className="font-sans leading-snug text-ds-12"
          style={{ color: "hsl(var(--olivewood) / 0.85)" }}
        >
          {wordInLang("jw.cf.letKnow", "Tap to let the other person know it's a go.")}
        </p>
        <p
          className="font-sans text-ds-11"
          style={{ color: "hsl(var(--olivewood) / 0.8)" }}
        >
          {jobDate.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { timeZone: JOB_TIMEZONE, weekday: "long", month: "short", day: "numeric" })}
          {hoursUntilJob > 0 && ` · ${wordInLang("jw.cf.away", `${urgencyText} away`, { when: urgencyText })}`}
        </p>

        {/* No You/Helpr Confirmed chips or receipt (owner, 2026-10-08). */}
        {rescheduleNote}
        {deadlineNotice}
        {confirmCta}
        {posterNextNote}
        {nudgeLine}
      </div>

      {confirmDialog}
    </>
  );
}
