import type { ReactNode } from "react";
import { Calendar, Clock, MapPin } from "lucide-react";
import { JobCategoryTab } from "@/components/job/JobCategoryTab";
import { categoryLabels } from "@/components/job-card/activityConstants";
import { wordInLang } from "@/lib/i18n/inLang";
import { formatCategory } from "@/lib/format";
import { shortTime } from "@/components/job/JobMetaLine";
import { jobStartTimeLabel } from "@/lib/jobDate";
import { jobDayLabelShort } from "@/lib/jobDateWindow";

/**
 * THE CARD FACE'S ONE DETAILS ROW (audit 11-30 High #5; owner 11-27 rule: "category · location · day · time", ALL ON ONE
 * LINE). The Posted and Applied cards' collapsed face and the chat's pinned job card printed only "Fri, Nov 27 · 10:00 AM":
 * no place, no category, no icons. This is the Browse row's look (JobCard): the category word in its tile's tint, a pin
 * before the place, a calendar before the day ("Fri 11/27", at every width) and a clock before the
 * time ("10 AM"). A space text node sits between the parts so a screen reader and the face link's name read them apart
 * (WCAG 2.5.3). It never wraps: the category gives first, then the place (each truncates, floored at ~4 letters).
 * Guard: src/test/jobMetaOneLine1127.test.tsx.
 */
export function JobFaceMeta({ category, place, day, time, className = "" }: {
  category?: string | null;
  place?: string | null;
  /** The short day ("Fri 11/27") at every width (11-27 #3 / audit 11-30 #14: one date format). */
  day?: string | null;
  time?: string | null;
  className?: string;
}) {
  const ICON = "h-3 w-3 shrink-0";
  const CHUNK = "inline-flex shrink-0 items-center gap-1 whitespace-nowrap";
  if (!category && !place && !day && !time) return null;
  return (
    <span data-job-face-meta="" className={`job-meta-row flex flex-nowrap items-center gap-x-2.5 overflow-hidden ${className}`}>
      {/* V-123 (visual audit 12-03): the category was shrink-0 beside a shrink-0 day and time, so on a 375 card with a
          long category the row overflowed and its overflow-hidden clipped the time ("11 AN" for 11 AM). The category
          now gives too (its label truncates, floored at about four letters), so the day and time always fit whole.
          It gives FIRST (shrink-[100]): the town is what a first-timer needs, so "Baton Rouge" stays whole and the
          category ("Furniture assem…") takes the cut until it reaches its floor; only then does the town give. */}
      {category && <JobCategoryTab category={category} icon={false} tinted className="shrink-[100] min-w-[2.75rem]" />}
      {place && " "}
      {place && (
        <span data-meta-place="" className="inline-flex min-w-[3.25rem] items-center gap-1 overflow-hidden">
          <MapPin className={ICON} aria-hidden />
          <span className="truncate" title={place}>{place}</span>
        </span>
      )}
      {day && " "}
      {day && <span data-meta-day="" className={CHUNK}><Calendar className={ICON} aria-hidden />{day}</span>}
      {time && " "}
      {time && <span data-meta-time="" className={CHUNK}><Clock className={ICON} aria-hidden />{time}</span>}
    </span>
  );
}

/**
 * A mine card's face row for one job: the node and the words it shows, in order (the face link's accessible name must
 * hold every word it shows, WCAG 2.5.3 / Q1816). `place` is the town, never a street (a list shows no address).
 */
export function jobFaceRow(job: Parameters<typeof jobFaceMetaParts>[0] & { category?: string | null; status?: string | null }, place: string | null): { meta: ReactNode; words: string } {
  // Audit 11-30 Low #69: a finished job's status line already says when it finished ("Finished Sat, Nov 28 ..."); the
  // scheduled day beside it said the date twice, and the two could disagree. Done, the row is category and town.
  const done = job.status === "completed";
  const parts = jobFaceMetaParts(job);
  const day = done ? null : parts.day;
  const time = done ? null : parts.time;
  const category = job.category || null;
  const catWord = category ? wordInLang(`jc.${category}`, categoryLabels[category] || formatCategory(category)) : null;
  return {
    meta: <JobFaceMeta category={category} place={place} day={day} time={time} />,
    words: [catWord, place, day, time].filter(Boolean).join(", "),
  };
}

/** A job's face-row parts: its short day, and its clock time ("10 AM"), else "Flexible" when the poster ticked it. */
export function jobFaceMetaParts(job: {
  date_needed?: string | null;
  date_window_end?: string | null;
  start_time?: string | null;
  is_flexible_schedule?: boolean | null;
}): { day: string | null; time: string | null } {
  const days = { date_needed: job.date_needed ?? null, date_window_end: job.date_window_end ?? null };
  return {
    day: job.date_needed ? jobDayLabelShort(days) : null,
    // The clock alone when there is one (a set hour plus the Flexible tick read "1 PM · Flexible" and broke the line).
    time: shortTime(jobStartTimeLabel(job.start_time ?? null, null) ?? jobStartTimeLabel(null, job.is_flexible_schedule ?? null)),
  };
}
