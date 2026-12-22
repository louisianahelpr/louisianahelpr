import { CalendarClock, Rocket, Pencil, Undo2, Users, XCircle } from "lucide-react";
import { useWithdrawOffer } from "@/pages/jobs/jobPage/useWithdrawOffer";
import { JobStepPrimaryButton } from "@/components/job-card/JobActionRow";
import { JobStepCard } from "@/components/job-card/JobStepCard";
import { JobActionChip, JOB_ACTION_CHIP_CLASS, jobActionChipStyle } from "../../../../components/job-card/JobActionRow";
import { ShareJobButton } from "@/components/jobs/ShareJobButton";
import DeadlineCountdown from "@/components/job-card/DeadlineCountdown";
import { posterDeadline } from "@/components/job-card/jobStatusLine";
import type { PosterStepCtx } from "./posterStepContract";
import { boostPurchasePausedHere } from "@/lib/storePurchasePause";
import { hasJobStarted } from "@/lib/dateUtils";
import { cardLocale, inLang } from "@/components/job-card/cardLineLang";
import { wordInLang } from "@/lib/i18n/inLang";
import { pickNewDateLine } from "@/lib/pickNewDate";
import { boostIsDue } from "@/lib/boostOffer";
import { useBoostLabel } from "@/hooks/useBoostQuote";

/**
 * POSTER STEP 1 — open, nobody hired yet.
 *
 * No ask and no primary: applicants are the primary, and they are rendered
 * above this by PostedJobApplicants. What this step owns is the four levers —
 * Cancel, Share, Boost, Edit.
 *
 * CANCEL LEADS, IT NO LONGER TRAILS (owner, 2026-09-19). The original order
 * was Share · Boost · Edit · Cancel, and its reasoning is worth keeping rather
 * than deleting: "least destructive first, Cancel last so the one irreversible
 * action is furthest from the thumb". The owner reversed it — the rule across
 * the app is now that the most-primary control takes the RIGHT-most slot and a
 * destructive one never does, which is what every other row on these cards
 * already does (InProgressStep: "danger left, Message middle, Approve right").
 * This row has no green primary of its own, so what the reversal costs is only
 * Cancel's position: it moves to the far left, where every other danger
 * control on a step card sits, and the remaining three keep their order.
 *
 * The boost banner is a NOTICE (it states a fact and offers nothing), which is
 * why it is no longer a `mb-2` div hand-spaced above the row.
 */
/**
 * FTU-0254 (audit 12-03): the face says "Review 2 applicants" (pending only), so the open card's primary says the same.
 * With nobody waiting it shows the full count, "Applicants (0)" when nobody applied, so the poster knows before tapping.
 */
export function applicantsPrimaryLabel(a: { count: number; pending?: number }): string {
  const n = a.pending ?? 0;
  if (n > 0) return `Review ${n} applicant${n === 1 ? "" : "s"}`;
  return `Applicants (${a.count})`;
}

export function OpenStep({ job, onBoost, onEdit, onCancel, crewBooked, applicantsPrimary: applicants, helperNames, onActionComplete }: PosterStepCtx) {
  // JOB-188 (audit 12-03): a pending direct offer can be taken back from the card too, as on the job page.
  const offeredFirst = ((job.offered_to_helper_id && helperNames?.[job.offered_to_helper_id]) || "").trim().split(/\s+/)[0] || null;
  const withdrawOffer = useWithdrawOffer(job, offeredFirst, onActionComplete);
  const boostLabel = useBoostLabel();
  // JOBS-5: past the start nobody can be hired (job_starts_too_soon), which is where a no-show report leaves a job, and
  // auto-expire-jobs cancels it when the listing runs out. The two real moves are a new date (Edit) or cancelling. A
  // booked crew cannot be edited (Q707) and a series parent's date is not one visit's, so they keep the normal row.
  const startPassed = !crewBooked && !job.recurrence_days?.length && hasJobStarted(job.date_needed, job.start_time);
  const applicantsPrimary = startPassed ? null : applicants;
  // JOB-417: after a no-show the poster has 24 hours to pick a new date; the card says until when.
  const newDateLine = startPassed ? pickNewDateLine(job as { no_show_reported_at?: string | null; parent_job_id?: string | null }) : null;
  const boostExp = job.boost_expires_at ? new Date(job.boost_expires_at) : null;
  const isBoosted = !!boostExp && boostExp > new Date();
  // A pending direct offer runs on a clock; the collapsed line shows it, so
  // the expanded step does too (owner, 2026-10-01: every tracker deadline).
  const offerClock = job.direct_offer_status === "pending" ? posterDeadline("offer_out", job) : null;
  // FTU-0251 / JOB-150 (12-03): the town and the crew fields travel with the share, so its text names the town and
  // one Helpr's take-home (jobShareContent), never "Louisiana" and the poster's budget.
  const shareJob = {
    id: job.id, title: job.title, budget: job.budget, helper_fee_flat_cents: job.helper_fee_flat_cents,
    helper_fee_percent: job.helper_fee_percent, category: job.category, location: job.location,
    is_group_job: job.is_group_job, helpers_needed: job.helpers_needed, urgent_fee: job.urgent_fee,
  };

  return (
    <JobStepCard
      side="poster"
      step="open"
      primary={
        applicantsPrimary ? (
          <JobStepPrimaryButton
            icon={Users}
            label={applicantsPrimaryLabel(applicantsPrimary)}
            onClick={() => applicantsPrimary.onOpen()}
          />
        ) : startPassed ? (
          <JobStepPrimaryButton icon={CalendarClock} label={wordInLang("jw.pickNewDate", "Pick a new date")} onClick={() => onEdit(job)} />
        ) : undefined
      }
      notice={
        offerClock || startPassed || (isBoosted && boostExp) ? (
          <>
          {startPassed && (
            <p className="font-sans leading-snug text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
              {newDateLine
                ? `${wordInLang("jw.startPassedShort", "The start time has passed, so nobody can be hired for it.")} ${newDateLine}`
                : wordInLang("jw.startPassedOpen", "The start time has passed, so nobody can be hired for it. Pick a new date to keep the job and hire someone, or cancel it: the cancel screen shows what comes back to you.")}
            </p>
          )}
          {offerClock && (
            <DeadlineCountdown
              inline
              deadline={offerClock.at}
              expiredText={offerClock.expiredText}
              consequenceText={offerClock.consequenceText}
            />
          )}
          {isBoosted && boostExp && (
          <div
            className="rounded-ds-md px-3 py-2 flex items-center gap-2"
            style={{
              background: "hsl(var(--gold-warm) / 0.10)",
              border: "0.5px solid hsl(var(--gold-warm) / 0.32)",
            }}
          >
            <Rocket className="w-3.5 h-3.5 shrink-0" style={{ color: "hsl(var(--gold-warm))" }} />
            <p className="font-sans leading-snug text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
              <span className="font-sans font-bold" style={{ color: "hsl(var(--ink-deep))" }}>
                {inLang("cl.boost.until", `Boosted until ${boostExp.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" })}.`, { when: boostExp.toLocaleString(cardLocale(), { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }) })}
              </span>{" "}
              {inLang("cl.boost.again", "Re-boost available after expiry.")}
            </p>
          </div>
          )}
          </>
        ) : null
      }
      dialogs={withdrawOffer.dialog}
      actions={[
        withdrawOffer.action && (
          <JobActionChip key="withdraw" icon={Undo2} label="Withdraw offer" tone="danger" disabled={withdrawOffer.action.disabled} onClick={withdrawOffer.action.go} />
        ),
        <JobActionChip key="cancel" icon={XCircle} label="Cancel" ariaLabel="Cancel job" tone="danger" onClick={() => onCancel(job)} />,
        ...(startPassed ? [] : [<ShareJobButton
          key="share"
          job={shareJob}
          layout="stack"
          className={JOB_ACTION_CHIP_CLASS}
          style={jobActionChipStyle("share")}
        />]),
        // Roadmap F5: no boost purchase inside the iPhone app (web only).
        // FTU-1713: offered after 12 hours with nobody applied, never on a job that just went up.
        ...(boostPurchasePausedHere() || startPassed || !(isBoosted || boostIsDue(job, applicants?.count ?? 0))
          ? []
          : [<JobActionChip
            key="boost"
            icon={Rocket}
            label={isBoosted ? "Boosted" : boostLabel}
            tone="boost"
            disabled={isBoosted}
            onClick={() => onBoost(job.id)}
          />]),
        // Q707 (owner, 2026-10-05): a crew stays open while it fills, but once a
        // member is hired its date and details change only through a request
        // the crew accepts (Q1254), and the server refuses a direct edit.
        ...(crewBooked || startPassed
          ? []
          : [<JobActionChip key="edit" icon={Pencil} label="Edit" ariaLabel="Edit job" tone="edit" onClick={() => onEdit(job)} />]),
      ]}
    />
  );
}
