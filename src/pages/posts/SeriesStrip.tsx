import { useQuery } from "@tanstack/react-query";
import { wordInLang } from "@/lib/i18n/inLang";
import { RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { WEEKDAY_LABELS, recurringVisitDates } from "@/lib/recurringSchedule";
import { formatJobDate } from "@/lib/dateUtils";
import { todayYmd } from "@/lib/jobDate";
import { EndSeriesControl } from "@/components/series/EndSeriesControl";

/**
 * SeriesStrip — the recurring series, made visible (owner, 2026-08-24: the
 * engine was fully wired but the poster couldn't SEE the series anywhere —
 * "next visit funds Thursday · 3 of 18 created" existed only in the cron's
 * head). Renders on the poster's PARENT card only; children and one-off jobs
 * render nothing.
 *
 * Three facts, one line each:
 *   - the shape:   Mon, Wed, Fri × 6 weeks (18 visits)
 *   - progress:    3 of 18 visits created
 *   - what's next: the next date MONEY MOVES, or the honest paused state when
 *                  no Helpr is committed.
 *
 * "next funds <date>" printed the VISIT date, which is not when the card is
 * charged. `charge-recurring-visits` funds every visit inside a
 * FUND_LEAD_DAYS = 3 horizon (index.ts:97, :251), so a Wednesday visit is
 * charged the preceding Sunday. The strip was naming a date three days after
 * the money actually left the poster's account — on the one line of this card
 * that is about money. The lead is mirrored in FUND_LEAD_DAYS below.
 */
/**
 * How many days BEFORE a visit its escrow is charged.
 *
 * Mirrors `FUND_LEAD_DAYS` in `supabase/functions/charge-recurring-visits/
 * index.ts:97` — the cron takes `horizon = today + FUND_LEAD_DAYS` and funds
 * every unfunded visit on or before it. Keep the two in step: this constant is
 * what turns a visit date into the date the poster's card is actually charged.
 */
const FUND_LEAD_DAYS = 3;

/** `ymd` shifted by `days`, in the same UTC calendar the cron uses. */
function shiftYmd(ymd: string, days: number): string {
  // Noon UTC for the same reason `recurringSchedule.parseYmd` uses it: a
  // date-only string parsed at midnight and shifted lands a day early.
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "4 visits" before any visit is done, then "2 of 4 done" (lead decision 2026-10-29, A2-C42). */
export function seriesProgress(done: number, total: number): string {
  return done > 0 ? `${Math.min(done, total)} of ${total} done` : `${total} visit${total === 1 ? "" : "s"}`;
}

export function SeriesStrip({
  jobId,
  recurrenceDays,
  recurrenceWeeks,
  dateNeeded,
  seriesHelperCommitted,
  seriesEndedOn = null,
  canEnd = false,
  jobTitle = null,
  userId = null,
  paidByHand = false,
}: {
  jobId: string;
  recurrenceDays: number[] | null | undefined;
  recurrenceWeeks: number | null | undefined;
  dateNeeded: string | null;
  seriesHelperCommitted: boolean;
  /** jobs.series_ended_on: the last date an ended series runs; null = running. */
  seriesEndedOn?: string | null;
  /** Show "End series" (a running series the viewer is a party to). */
  canEnd?: boolean;
  jobTitle?: string | null;
  userId?: string | null;
  /** JOB-506: each visit is $300 or more, so it is parked for the poster to tap Pay, never charged on its own. */
  paidByHand?: boolean;
}) {
  const isSeries = !!recurrenceDays && recurrenceDays.length > 0 && !!recurrenceWeeks;

  const { data: createdCount } = useQuery({
    queryKey: ["series-children", jobId],
    enabled: isSeries,
    staleTime: 60_000,
    queryFn: async () => {
      // A HEAD count: unwrap() checks the error and carries the HTTP status (no
      // body, so no code either); the count is read off the result (Q1182).
      const result = await supabase
        .from("jobs")
        .select("id", { count: "exact", head: true })
        .eq("parent_job_id", jobId);
      unwrap(result);
      return result.count ?? 0;
    },
  });

  // Visits DONE (lead decision 2026-10-29, A2-C42): completed visit rows (the parent is the first visit), never
  // rows created; "1/4 visits" before any visit read as one already done.
  const { data: doneCount } = useQuery({
    queryKey: ["series-done", jobId],
    enabled: isSeries,
    staleTime: 60_000,
    queryFn: async () => {
      const result = await supabase
        .from("jobs")
        .select("id", { count: "exact", head: true })
        .or(`id.eq.${jobId},parent_job_id.eq.${jobId}`)
        .eq("status", "completed");
      unwrap(result);
      return result.count ?? 0;
    },
  });

  if (!isSeries || !dateNeeded) return null;

  const allDates = recurringVisitDates(dateNeeded, recurrenceDays!, recurrenceWeeks!);
  // +1: the parent row IS the first visit; children are the rest.
  const createdVisits = (createdCount ?? 0) + 1;
  // An ENDED series gets no new visit at all (the cron skips it and the DB
  // refuses the insert), so its total is the visits that exist — not the
  // schedule's dates through series_ended_on, which would count a gap the
  // cron failed to fund earlier as a visit still to come.
  const total = seriesEndedOn ? createdVisits : allDates.length;
  // Today in America/Chicago. The cron runs at 06:06 UTC (00:06 CST / 01:06
  // CDT), so the run for date D happens early on Chicago day D: a charge dated
  // today has run, one dated tomorrow has not. The UTC date runs ahead of that
  // from 18:00 CST / 19:00 CDT to midnight and would skip tomorrow's charge.
  const today = todayYmd();
  const upcoming = allDates.slice(1).filter((d) => d >= today);
  const next = upcoming.length > 0 ? upcoming[0] : null;
  // The next visit whose charge has NOT already been attempted. Everything
  // inside the horizon was funded on an earlier run, so its money has already
  // moved and naming its date would point the poster at the past.
  const nextFundDate = upcoming
    .map((visit) => shiftYmd(visit, -FUND_LEAD_DAYS))
    .find((fundsOn) => fundsOn > today) ?? null;
  const dayList = recurrenceDays!.map((d) => WEEKDAY_LABELS[d]).join(", ");

  // Two short lines, no truncate (JOB-522 / FTU-0397). The first cut was a three-line box (owner, 2026-08-24: "kind
  // of busy, make less hectic"), then ONE truncated line; at 375 that cut off the charge date, the one money fact on
  // the card, and "next funds" read as back-office words. Line 1 is the shape and progress; line 2 is what comes
  // next, in the card's own word "charge", with End series right-aligned on it. The cancel-scope warning stays in
  // the Cancel dialog, the only moment it matters.
  const nextLine = seriesEndedOn
    ? wordInLang("jw.seriesEnded", "Ended. No new visits")
    : next
    ? seriesHelperCommitted
      ? nextFundDate
        ? paidByHand
          ? wordInLang("jw.seriesNeedsOkLine", `Next visit needs your OK ${formatJobDate(nextFundDate)}`, { date: formatJobDate(nextFundDate) })
          : wordInLang("jw.seriesNextChargeFor", `Next charge ${formatJobDate(nextFundDate)} (for the ${formatJobDate(shiftYmd(nextFundDate, FUND_LEAD_DAYS))} visit)`,
              { date: formatJobDate(nextFundDate), visit: formatJobDate(shiftYmd(nextFundDate, FUND_LEAD_DAYS)) })
        : // Every remaining visit is already inside the funding window, so there is no future charge to name. Fall
          // back to the fact that IS still ahead of the poster: the visit itself.
          wordInLang("jw.seriesNextVisit", `Next visit ${formatJobDate(next)}`, { date: formatJobDate(next) })
      : wordInLang("jw.seriesPaused", "Paused until a Helpr is hired")
    : wordInLang("jw.seriesNoMoreVisits", "No more visits");
  return (
    <div
      className="mx-4 mb-2 px-3 py-1.5 rounded-ds-md"
      style={{
        background: "hsl(var(--bark) / 0.06)",
        border: "0.5px solid hsl(var(--bark) / 0.18)",
      }}
      data-series-strip
    >
      <p className="flex items-start gap-1.5 text-ds-11 min-w-0" style={{ color: "hsl(var(--bark))" }}>
        <RefreshCw className="w-3 h-3 shrink-0 mt-0.5" aria-hidden />
        <span className="font-semibold min-w-0 break-words">
          {dayList} · {recurrenceWeeks} week{recurrenceWeeks === 1 ? "" : "s"} · {seriesProgress(doneCount ?? 0, total)}
        </span>
      </p>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-ds-11 min-w-0 pl-[18px]" style={{ color: "hsl(var(--bark))" }}>
        <span className="min-w-0 break-words" data-series-next>{nextLine}</span>
        {canEnd && !seriesEndedOn && next && (
          <span className="ml-auto shrink-0">
            <EndSeriesControl jobId={jobId} jobTitle={jobTitle} userId={userId} />
          </span>
        )}
      </p>
    </div>
  );
}
