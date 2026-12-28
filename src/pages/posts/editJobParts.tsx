import { useEffect, useState, type ReactNode } from "react";
import { resolveParishByZip } from "@/lib/parishLookup";
import { wordInLang } from "@/lib/i18n/inLang";
import { formatJobDateYear, weekdayList } from "@/lib/dateUtils";
import { recurringVisitDates } from "@/lib/recurringSchedule";
import { parseLocationIntoFields } from "../post-job/postJobFormHelpers";

// Section heading — a Bodoni-italic chapter label with a trailing hairline
// rule, mirroring the Post-a-Task SectionCard header but light enough for a
// dialog.
export function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className="font-display font-bold whitespace-nowrap text-ds-15"
        style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.012em" }}
      >
        {children}
      </span>
      <span className="flex-1 h-px" style={{ background: "hsl(var(--olivewood) / 0.14)" }} />
    </div>
  );
}

/** JOB-069: the confirm's one line, how many people applied and that they hear about it. JPO-18: a new day, time or place
 *  is always told; `smallFix` (wording only) goes out at most once an hour (jobs_open_edit_tells_applicants). */
export function applicantsToldLine(n: number, smallFix = false): string {
  if (smallFix) {
    return n === 1
      ? wordInLang("ej.toldSmallOne", "1 person applied. We tell them about small fixes at most once an hour.")
      : wordInLang("ej.toldSmallMany", `${n} people applied. We tell them about small fixes at most once an hour.`, { n });
  }
  return n === 1
    ? wordInLang("ej.toldOne", "1 person applied. We'll tell them what changed.")
    : wordInLang("ej.toldMany", `${n} people applied. We'll tell them what changed.`, { n });
}

/** JPO-10: the schedule a repeating job was posted with. */
export interface SeriesShape { recurrence_days?: number[] | null; recurrence_weeks?: number | null; parent_job_id?: string | null }
const isSeries = (job: SeriesShape) => !job.parent_job_id && !!job.recurrence_days?.length && !!job.recurrence_weeks;

/**
 * JPO-10: a repeating job's first visit is always one of its repeat days. A Mon and Thu job moved to a Tuesday kept its
 * later dates counted from that Tuesday, one visit more than the poster agreed to pay for. Any other day picked here
 * becomes the next repeat day; the database refuses one too (jobs_series_keeps_its_visits, 20261228100813).
 */
export function firstVisitDay(picked: string, job: SeriesShape): string {
  return isSeries(job) ? recurringVisitDates(picked, job.recurrence_days ?? [], 1)[0] ?? picked : picked;
}

/** Under the date of a repeating job: which days it repeats on, how many visits, and the last one. Nothing otherwise. */
export function SeriesDatesLine({ job, firstVisit }: { job: SeriesShape; firstVisit: string }) {
  if (!isSeries(job)) return null;
  const dates = recurringVisitDates(firstVisit, job.recurrence_days ?? [], job.recurrence_weeks ?? 0);
  if (dates.length === 0) return null;
  const days = weekdayList(job.recurrence_days ?? []);
  const last = formatJobDateYear(dates[dates.length - 1]);
  return (
    <p className="text-ds-12 text-muted-foreground" data-testid="edit-series-dates">
      {wordInLang("ej.seriesDates", `Repeats on ${days}: ${dates.length} visits, the last on ${last}. Another day moves to the next repeat day.`, { days, n: dates.length, last })}
    </p>
  );
}

/** The address as Post a job's four fields hold it. */
export interface AddressFields { streetAddress: string; city: string; addrState: string; zipCode: string }
export const addressFieldsOf = (location: string | null | undefined): AddressFields =>
  ({ city: "", addrState: "LA", zipCode: "", ...parseLocationIntoFields(location) });

/** JOB-050's lookup for a changed ZIP: the five digits when Louisiana doesn't have them, else null. */
export function useZipNotFound(changed: boolean, zipCode: string): string | null {
  const [zipNotFound, setZipNotFound] = useState<string | null>(null);
  const zipDigits = zipCode.replace(/\D/g, "");
  useEffect(() => {
    if (!changed || zipDigits.length !== 5) { setZipNotFound(null); return; }
    let live = true;
    void resolveParishByZip(zipDigits).then((r) => { if (live) setZipNotFound(r.status === "unknown-zip" ? r.zip : null); });
    return () => { live = false; };
  }, [changed, zipDigits]);
  return zipNotFound;
}
