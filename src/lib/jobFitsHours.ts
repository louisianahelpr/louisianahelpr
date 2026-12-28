import { jobDaysLeft } from "@/lib/jobDateWindow";

export interface HoursSlot {
  day_of_week: number;
  is_available: boolean;
  start_time: string | null;
  end_time: string | null;
}

/**
 * "During my hours" for the Browse list and the map (JFI-17). A job fits when ANY day it can still be done is one the
 * Helpr did not mark off (JOB-251) and falls in their weekly hours: "any day this week" fits someone free only on
 * Wednesday. Days are Louisiana calendar days (date_needed's own), so the weekday never shifts with the phone's zone.
 * With no weekly hours saved, only the days marked off count.
 * Guard: src/test/jobFitsHours1227.test.ts.
 */
export function jobFitsHours(
  job: { date_needed?: string | null; date_window_end?: string | null; start_time?: string | null },
  hours: readonly HoursSlot[],
  daysOff: readonly string[],
): boolean {
  // Nothing to compare: a job with no day set is never hidden for it.
  if (!job.date_needed) return true;
  const start = job.start_time && job.start_time !== "flexible" ? job.start_time.slice(0, 5) : null;
  return jobDaysLeft(job).some((day) => {
    if (daysOff.includes(day)) return false;
    if (hours.length === 0) return true;
    const slot = hours.find((h) => h.day_of_week === new Date(`${day}T12:00:00Z`).getUTCDay());
    if (!slot?.is_available) return false;
    if (!start || !slot.start_time || !slot.end_time) return true;
    return start >= slot.start_time.slice(0, 5) && start <= slot.end_time.slice(0, 5);
  });
}
