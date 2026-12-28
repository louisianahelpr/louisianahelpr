// Time budget for one backfill-job-geocode run. Pure (no Deno/esm imports) so
// vitest can import it: src/test/geocodeCronFitsItsTimeout.test.ts.
//
// THE BUG (ops ledger 13662001, measured 2026-10-02): pg_net gives this cron
// 90,000ms (migration 20260830102806). error_logs row at 00:30:00Z: "Timeout
// of 90000 ms reached ... HTTP Request/Response time: 89960 ms"; the 04:17Z
// run took 88,731ms, against 291-568ms per run on 10-01. The reseed left 118
// open jobs without coords, so every run had a full 30-job batch, and
// 30 x (1,100ms fair-use sleep + an unbounded Nominatim lookup) has no ceiling.
//
// THE FIX: each lookup is abandoned after NOMINATIM_ATTEMPT_MS, and no new
// lookup starts after RUN_BUDGET_MS; the rest wait for the next run.

/** One Nominatim lookup may take this long before it is abandoned. */
export const NOMINATIM_ATTEMPT_MS = 8000;
/** Fair-use spacing between lookups (Nominatim: max 1 req/sec). */
export const NOMINATIM_DELAY_MS = 1100;
/** No new lookup starts once this much of the run has elapsed. */
export const RUN_BUDGET_MS = 60_000;
/** Allowance for the jobs read, one coord write and the response. */
const RUN_OVERHEAD_MS = 10_000;

/** Worst-case run length: the last lookup starts just inside the budget. */
export const worstCaseRunMs = () => RUN_BUDGET_MS + NOMINATIM_ATTEMPT_MS + RUN_OVERHEAD_MS;

/** A job posted this recently is looked up on every run; an older one, already tried many times, once every 4 hours
 *  unless it is due soon. */
const NEW_JOB_MS = 24 * 3_600_000;
/** The run at :16 of every fourth hour (UTC) also takes the older ones; the cron runs at :16 and :46. */
const isFullRun = (now: number) => new Date(now).getUTCHours() % 4 === 0 && new Date(now).getUTCMinutes() < 20;

type WaitingJob = { created_at: string; date_needed?: string | null; start_time?: string | null };

/** Louisiana's clock as "2026-12-28 14:05:00", the form a job's own date and time have, so the two compare as text. */
const centralClock = (at: number) => new Date(at).toLocaleString("sv-SE", { timeZone: "America/Chicago" });

/** Starts within 24 hours, or started in the last 24: its Helpr's arrival check needs the place now, whatever its age. */
function isDueSoon(j: WaitingJob, now: number): boolean {
  if (!j.date_needed) return false;
  // No time given means some time that day.
  return `${j.date_needed} ${j.start_time ?? "00:00:00"}` <= centralClock(now + NEW_JOB_MS)
    && `${j.date_needed} ${j.start_time ?? "23:59:59"}` >= centralClock(now - NEW_JOB_MS);
}

/**
 * Which of the waiting jobs this run looks up (BDQ-10): the ones due soon, then newest first. A new job is on the map
 * within 30 minutes, and an address that can never be found is not asked for 48 times a day.
 */
export function jobsForThisRun<T extends WaitingJob>(jobs: T[], now: number): T[] {
  const full = isFullRun(now);
  const due = new Set(jobs.filter((j) => isDueSoon(j, now)));
  return jobs
    .filter((j) => full || due.has(j) || now - Date.parse(j.created_at) < NEW_JOB_MS)
    .sort((a, b) => Number(due.has(b)) - Number(due.has(a)) || Date.parse(b.created_at) - Date.parse(a.created_at));
}

/** Whether another lookup (plus its fair-use sleep) may start at `now`. */
export function mayStartLookup(startedAt: number, now: number): boolean {
  return now - startedAt < RUN_BUDGET_MS;
}
