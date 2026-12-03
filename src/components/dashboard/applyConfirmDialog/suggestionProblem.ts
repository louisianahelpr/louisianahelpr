import type { EnrichedJob } from "@/components/dashboard/types";

/** Today in the platform zone, as YYYY-MM-DD (the server's own day rule). */
export function platformToday(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Now in the platform zone, as HH:MM (24-hour). */
export function platformNowHHMM(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "America/Chicago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}

/** Hiring at a suggested time refuses one less than 2 hours away (suggestion_too_soon, 20261023134752). */
export const SUGGESTION_LEAD_MINUTES = 120;

export type SuggestionProblem = "same_as_job" | "too_soon";

/**
 * JOB-144 / JOB-135 (12-03): why the server would refuse (or later strand) this suggested time, or null when it is
 * fine. "same_as_job" is apply_to_job_with_time's suggestion_same_as_job (the job's own day, and the job's own start
 * or no time). "too_soon" is a start under 2 hours away in America/Chicago, which accept_application_at_suggested_time
 * refuses at hire (suggestion_too_soon), so the application could never be accepted.
 */
export function suggestionProblem(
  job: Pick<EnrichedJob, "date_needed" | "start_time">,
  value: { date: string; time: string | null } | null,
  now: Date = new Date(),
): SuggestionProblem | null {
  if (!value || !value.date) return null;
  const jobTime = job.start_time ? job.start_time.slice(0, 5) : null;
  const time = value.time ? value.time.slice(0, 5) : null;
  if (value.date === job.date_needed && (time ?? jobTime) === jobTime) return "same_as_job";
  const today = platformToday(now);
  if (value.date < today) return "too_soon";
  if (value.date === today) {
    const start = time ?? jobTime ?? "23:59";
    const later = new Date(now.getTime() + SUGGESTION_LEAD_MINUTES * 60 * 1000);
    if (platformToday(later) !== today || platformNowHHMM(later) > start) return "too_soon";
  }
  return null;
}

/** The earliest start a suggestion for `date` may have (the time input's min): now + 2 hours today, none otherwise. */
export function suggestionMinTime(date: string | null | undefined, now: Date = new Date()): string | null {
  if (!date || date !== platformToday(now)) return null;
  const later = new Date(now.getTime() + SUGGESTION_LEAD_MINUTES * 60 * 1000);
  return platformToday(later) === date ? platformNowHHMM(later) : "23:59";
}
