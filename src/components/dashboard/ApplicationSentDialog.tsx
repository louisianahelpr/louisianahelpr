import { WhatNextSheet } from "@/components/whatNext/WhatNextSheet";
import { jobDayLabel } from "@/lib/jobDateWindow";
import { seriesSummary } from "@/lib/format";
import type { EnrichedJob } from "@/components/dashboard/types";
import { ShowMeForThis } from "@/components/dashboard/ShowMeForThis";
import { JobPriceTakeHome } from "@/components/dashboard/helprTakeHome";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL, STANDARD_PAYOUT_PHRASE } from "../../../supabase/functions/_shared/escrowTiming";
import { getLang } from "@/lib/i18n/language";
import { wordInLang as w } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobsHelpr";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { payoutAccountReady } from "@/lib/payoutAccountReady";
import { usePayoutSetupBlock } from "@/hooks/usePayoutSetupPaused";

/** What the pop-up reports: the job, and whether the server held the note back. The
 *  poster's name and the job's date are optional: each step leaves out what it lacks. */
export type ApplicationSent = {
  jobId: string;
  title: string | null;
  noteWithheld: boolean;
  posterName?: string | null;
  dateNeeded?: string | null;
  /** Q2408: the last day of an "Any time this week" window (null = one day). */
  dateWindowEnd?: string | null;
  /** The job applied to, for its posted price and the take-home (board 77). */
  job?: EnrichedJob | null;
};

const first = (n: string | null | undefined) => n?.trim().split(/\s+/)[0] || null;

/** "Do the job, Fri, Oct 31"; for a Repeats job every visit applied for (A2-C41):
 *  "Do the job: Weekly · 4 visits until Nov 21, starting Fri, Oct 31". */
function doLabel(sent: ApplicationSent | null): string {
  const series = sent?.job ? seriesSummary(sent.job) : null;
  const date = sent?.dateNeeded ? jobDayLabel({ date_needed: sent.dateNeeded, date_window_end: sent.dateWindowEnd }) : null;
  // FTU-0376: in the reader's language.
  if (series) return date ? w("jh.sent.doSeriesFrom", `Do the job: ${series}, starting ${date}`, { series, date }) : w("jh.sent.doSeries", `Do the job: ${series}`, { series });
  return date ? w("jh.sent.doJobOn", `Do the job, ${date}`, { date }) : w("jh.sent.doJob", "Do the job");
}

/** "3 days after the job is approved", in the reader's language (the apply sheet's own words, jh.ap.paidWhen). */
function payoutWhen(): string {
  return getLang() === "es" ? `${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} días después de que se apruebe el trabajo` : STANDARD_PAYOUT_PHRASE;
}

/**
 * AFTER AN APPLY, A POP-UP, NOT A TOAST (owner, 2026-10-08, Q1550), now the shared
 * "What next" sheet (board 77): it went, who decides, and what follows if picked.
 * Money (rust), labelled as a pair (#62, audit 2026-10-21): "Job price $120 · You take
 * home $103", the take-home from useHelprTakeHome — the job page's own computation, so
 * this sheet, the quick view and the job page say one number. It used to print "posted at
 * $120" in the lead and "$103 comes to you" three steps down, from a different path.
 * Without the job, or with no price, both are left out.
 */
export function ApplicationSentDialog({
  sent,
  onClose,
  onView,
  onSeeApplications,
}: {
  sent: ApplicationSent | null;
  onClose: () => void;
  /** JOB-168: left out on the job page itself, where "See the job" would only take the Helpr away from it. */
  onView?: (jobId: string) => void;
  /** Kept for callers; the take-home now reads the viewer's tier itself (useHelprTakeHome). */
  platformFee?: number;
  /** FTU-1748: opened over the job page itself, where "See the job" only reopened the page behind the sheet. There the
   *  second button is "See my applications" and runs this. */
  onSeeApplications?: () => void;
}) {
  const job = sent?.job && Number(sent.job.budget) > 0 ? sent.job : null;
  const name = first(sent?.posterName);
  const who = name ?? w("jh.sent.whoFallback", "The person who posted this job");
  const paidWhen = payoutWhen();
  // FTU-1744 (audit 12-16): the steps after "picks you" (accept, confirm, and the first time, payout setup) came as a
  // surprise. A member with no payout account yet is told the one-time setup, in the hired sheet's words.
  const { profile } = useCurrentUser();
  // While payout setup is paused for everyone (switch payout_setup off), no line promises a setup step. An applicant is
  // never hired yet, so only the "paused" answer drops it ("needs_hire" is exactly the future this line describes).
  const setupBlock = usePayoutSetupBlock();
  const setupLine = setupBlock !== "paused" && profile && !payoutAccountReady(profile) ? ` ${w("jh.sent.setupLine", "The first time, you add your bank with Stripe (a few details about you, a few minutes, once).")}` : "";
  return (
    <WhatNextSheet
      open={!!sent}
      onClose={onClose}
      title={w("jh.sent.title", "Application sent")}
      lead={sent?.title ? <>{w("jh.sent.leadTitled", `${who} can now see your application for`, { who })} <strong>{sent.title}</strong>.</> : <>{w("jh.sent.lead", `${who} can now see your application.`, { who })}</>}
      steps={[
        { key: "applied", label: w("jh.sent.applied", "You applied"), detail: w("jh.sent.today", "Today"), state: "done" },
        { key: "pick", label: w("jh.sent.picks", `${who} picks a Helpr`, { who }), detail: w("jh.sent.letYouKnow", "We'll let you know if you're picked"), state: "now" },
        { key: "picked", label: name ? w("jh.sent.ifNamePicks", `If ${name} picks you`, { name }) : w("jh.sent.ifPicked", "If you're picked"), detail: `${w("jh.sent.pickedDetail", "Accept the offer in Jobs > Working, then confirm the day before. You can message them, and you get the street address once you accept.")}${setupLine}`, state: "later" },
        {
          key: "do",
          label: doLabel(sent),
          // F293: the apply sheet's timing ("3 days after the job is approved"), never a vaguer third wording.
          detail: job ? <JobPriceTakeHome job={job} after={getLang() === "es" ? `, se paga ${paidWhen}` : `, paid ${paidWhen}`} fallback={w("jh.sent.thenPaid", `Then you're paid ${paidWhen}`, { when: paidWhen })} /> : w("jh.sent.thenPaid", `Then you're paid ${paidWhen}`, { when: paidWhen }),
          state: "later",
        },
      ]}
      primary={{ label: w("jh.sent.gotIt", "Got it"), acknowledge: true }}
      // FTU-0379: onView opens the application in Working (/jobs?job=<id>), so the label says Working, not "the job".
      // FTU-1748: on the job page the page passes onSeeApplications (the Applied chip) instead.
      secondary={onSeeApplications
        ? { label: w("jh.sent.seeApps", "See my applications"), onClick: () => { onSeeApplications(); onClose(); } }
        : onView ? { label: w("jh.sent.seeWorking", "See it in Working"), onClick: () => { if (sent) onView(sent.jobId); onClose(); } } : undefined}
    >
      {sent?.noteWithheld ? (
        <p className="mt-3 rounded-xl border border-border bg-muted/40 p-3 text-ds-13 text-foreground">
          {w("jh.sent.noteWithheld", "Your note wasn't included: it looked like contact or payment details, which can't be shared before a job is confirmed. They see your application without it.")}
        </p>
      ) : null}
      {sent && <ShowMeForThis key={sent.jobId} category={sent.job?.category} />}
    </WhatNextSheet>
  );
}
