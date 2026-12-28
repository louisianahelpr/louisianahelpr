/**
 * A2-C25 (app audit 2026-10-28): the AI job builder's day ("saturday",
 * "tomorrow"...) as the post-job form's date, a Louisiana calendar day
 * ("YYYY-MM-DD", src/lib/jobDate.ts). A weekday is its next date, today
 * included when today is that weekday (the form's own past-time check
 * still says if the hour has gone).
 */
import { MAX_RECURRENCE_WEEKS } from "@/lib/recurringSchedule";

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export function aiDayToDate(day: string | undefined, todayYmd: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayYmd);
  if (!day || !m) return null;
  const today = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const ahead = day === "today" ? 0 : day === "tomorrow" ? 1 : WEEKDAYS.includes(day) ? (WEEKDAYS.indexOf(day) - today.getUTCDay() + 7) % 7 : -1;
  if (ahead < 0) return null;
  return new Date(today.getTime() + ahead * 86_400_000).toISOString().slice(0, 10);
}

/**
 * JPO-26: the weekly schedule the poster described, checked: weekdays 0-6, 1-52 weeks (null = the form's own 4), and the
 * first of those days when they named no single day. Null for a one-time job, or an answer from before Repeats was read.
 */
export function aiRepeat(
  job: { repeats?: boolean; repeat_days?: unknown; repeat_weeks?: unknown; preferred_day?: string },
  todayYmd: string,
): { days: number[]; weeks: number | null; firstDay: string | null } | null {
  if (job.repeats !== true) return null;
  const raw = Array.isArray(job.repeat_days) ? job.repeat_days : [];
  const start = aiDayToDate(job.preferred_day, todayYmd);
  // "Every week, starting tomorrow" names no weekday: the first visit's own.
  const days = raw.length > 0 ? [0, 1, 2, 3, 4, 5, 6].filter((d) => raw.includes(d)) : start ? [new Date(`${start}T12:00:00Z`).getUTCDay()] : [];
  const w = job.repeat_weeks;
  const weeks = typeof w === "number" && Number.isInteger(w) && w >= 1 && w <= MAX_RECURRENCE_WEEKS ? w : null;
  const firsts = days.map((d) => aiDayToDate(WEEKDAYS[d], todayYmd)).filter((d): d is string => d !== null).sort();
  return { days, weeks, firstDay: start ? null : firsts[0] ?? null };
}

/** The builder's start time, only as the form stores it ("HH:MM", 24 h). */
export function aiStartTime(t: string | undefined): string | null {
  return t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : null;
}
