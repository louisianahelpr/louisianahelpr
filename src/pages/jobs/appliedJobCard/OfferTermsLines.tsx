/**
 * What an offer is and what saying yes commits the Helpr to (fix queue 12-03 Q3-22), split out of OfferedActions so
 * that file does not grow.
 *
 * FTU-0328: the card's first line says it is an offer and who sent it ("Dana offered you this job").
 * FTU-0332: a series says its price is per visit and that accepting books every visit, with the split terms.
 * FTU-0320: above Decline | Accept, one muted paragraph says when they are booked, what comes next, the day-before
 *   confirm and the 24-hour strike rule (the same rule helper_cancel_booking files: is_late_cancellation).
 */
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobsHelpr";
import "@/lib/i18n/enCardLines";
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import { jobDayLabel } from "@/lib/jobDateWindow";
import { useOfferDay, useOfferDayClash } from "@/lib/offerDay";
import { recurringVisitDates } from "@/lib/recurringSchedule";
import { SeriesTermsLine } from "@/components/series/SeriesTermsLine";
import type { Job } from "@/components/job-card/activityConstants";

type OfferJob = Pick<Job, "id" | "date_needed" | "start_time" | "recurrence_days" | "recurrence_weeks"> & {
  date_window_end?: string | null;
  series_split_ok?: boolean | null;
};

/** How many visits a Repeats job books (the rule seriesSummary counts with); 0 for a one-time job. */
function visitCount(job: OfferJob): number {
  const days = job.recurrence_days ?? [];
  if (!job.date_needed || days.length === 0) return 0;
  return recurringVisitDates(job.date_needed, days, job.recurrence_weeks ?? 0).length;
}

/** "09:00:00" -> "9:00 AM" (local: Declutter's pickupTimesText stays off the /jobs first screen, bootReach). */
function clock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m || 0).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

function whenLabel(job: OfferJob, booked: string | null): string {
  if (!job.date_needed) return "";
  // Review F1: accepting an "any day this week" offer books one day, so the note names that day, not the week.
  const day = jobDayLabel(booked ? { date_needed: booked } : job);
  return job.start_time ? `${day}, ${clock(job.start_time)}` : day;
}

/** FTU-0328 + FTU-0332: the offer's headline, then (series only) the per-visit price and terms. */
export function OfferHeadline({ job, posterFirst, direct, seriesLine, payoutLabel }: {
  job: OfferJob;
  posterFirst: string | null;
  direct: boolean;
  seriesLine: string | null;
  payoutLabel?: string;
}) {
  const headline = !posterFirst
    ? t("jh.offer.generic")
    : direct
      ? t("jh.offer.directNamed", { name: posterFirst })
      : t("cl.hn.offer", { name: posterFirst });
  return (
    <>
      <p data-offer-headline="" className="font-sans font-semibold text-ds-14" style={{ color: "hsl(var(--ink-deep))" }}>{headline}</p>
      {seriesLine && (
        <div className="space-y-1">
          <p data-offer-series="" className="font-sans font-semibold text-ds-13" style={{ color: "hsl(var(--ink-deep))" }}>
            {payoutLabel ? `${seriesLine} · ${t("jh.offer.perVisit", { amount: payoutLabel })}` : seriesLine}
          </p>
          <p data-offer-series-books="" className="font-sans text-ds-13 text-muted-foreground">{t("jh.offer.booksEvery")}</p>
          <SeriesTermsLine jobId={job.id} known={job.series_split_ok} />
        </div>
      )}
    </>
  );
}

/** FTU-0320: what accepting commits the Helpr to, said before the tap. */
export function OfferCommitNote({ job }: { job: OfferJob }) {
  // JOBS-01: the ID check is named only while it is switched on (PaymentHeldDialog, AwardGateDialog read the same).
  const idCheckOn = useIdentityCheckOnStore();
  const when = whenLabel(job, useOfferDay(job));
  const visits = visitCount(job);
  const clash = useOfferDayClash(job);
  const booked = visits > 1
    ? t("jh.offer.ifAcceptSeries", { n: String(visits), when })
    : when ? t("jh.offer.ifAccept", { when }) : "";
  return (
    <>
      {clash && (
        <p data-offer-clash="" className="font-sans text-ds-13 font-semibold leading-snug" style={{ color: "hsl(var(--burnt-sienna))" }}>
          {t("jh.offer.clash", { when })}
        </p>
      )}
      <p data-offer-commit="" className="font-sans text-ds-13 leading-snug text-muted-foreground">
        {[booked, t(idCheckOn ? "jh.offer.next" : "jh.offer.nextNoId"), t("jh.offer.rules")].filter(Boolean).join(" ")}
      </p>
    </>
  );
}
