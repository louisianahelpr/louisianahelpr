/**
 * Home History's dates, years and places (moved out of HomeHistory.tsx, 2026-12-16, size ratchet): the day the work
 * was done in the platform's zone, the year groups, and FTU-0644's which-jobs-are-a-home's-record rules.
 */
import type { ReadableJobRow } from "@/lib/jobColumns";

type Job = ReadableJobRow;
type DatedJob = Pick<Job, "created_at"> & { poster_completed_at?: string | null; helper_completed_at?: string | null };

/**
 * This page bills itself as "your home's permanent service history — who came
 * out, what it cost, and when". Two things follow from that sentence and
 * neither used to hold:
 *
 *  1. "WHEN" is the day the work was DONE, not the day the job was posted.
 *     Every date and every year heading was read off `created_at`, so a job
 *     posted in December and finished in January filed under the wrong year
 *     and showed the wrong date on a record a homeowner may hand to a buyer,
 *     an insurer or an appraiser.
 *  2. The date must be the PLATFORM's day. `formatTimestamp` (lib/format.ts)
 *     formats in the reader's own zone; `src/lib/workRecordDocument.ts` was
 *     fixed for exactly this today, because a job stamped
 *     `2026-08-01T00:00:00Z` printed as July everywhere in the United States.
 *     Grouping had the same bug one level up — `new Date(...).getFullYear()`
 *     is the DEVICE's year, so a job completed at 8pm Central on Dec 31 filed
 *     under the following year.
 */
const PLATFORM_TIME_ZONE = "America/Chicago";

/** The day the work actually happened, best-available. */
export function serviceDate(job: Pick<Job, "created_at"> & { poster_completed_at?: string | null; helper_completed_at?: string | null }): string {
  return job.poster_completed_at ?? job.helper_completed_at ?? job.created_at;
}

/* `formatDate` lived here as its own copy of the same
   `toLocaleDateString(..., { timeZone: PLATFORM_TIME_ZONE })` the exported
   record now needs. It moved to `homeHistoryDocument.formatRecordDate` so the
   card and the PDF built FROM that card cannot print two different days for
   one job. */

/** The calendar year of an instant, in the platform's zone. */
function platformYear(dateStr: string): number {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return NaN;
  return Number(d.toLocaleDateString("en-CA", { timeZone: PLATFORM_TIME_ZONE }).slice(0, 4));
}

/**
 * FTU-0644: work that is not about a home (a dog walk, an errand, a delivery) is not part of a home's service record.
 * It stays one tap away ("Show all finished jobs"), never deleted.
 */
export const NON_HOME_CATEGORIES: ReadonlySet<string> = new Set(["errands", "delivery", "pet_care", "events", "declutter_help", "auto_repair"]);

/**
 * The place a record is filed under: the same words the card, the filter and the PDF print. PRO-05 (audit 12-27): the
 * street address, so the record says WHICH house, and two homes in one parish are two places. The ZIP is left off, so
 * one house saved with and without it is one place. The parish only when no street address was saved.
 */
export function recordPlace(job: Pick<Job, "parish" | "location">): string | null {
  const address = (job.location ?? "").replace(/,?\s*(USA|United States)\s*$/i, "").replace(/[\s,]+\d{5}(-\d{4})?\s*$/, "").replace(/\s+/g, " ").trim();
  if (/\d/.test(address)) return address;
  return job.parish ?? (address || null);
}

/** "4412 Highland Rd" and "4412 highland rd." are the same house. */
export function samePlaceKey(place: string): string {
  return place.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** One entry per house, in the order they appear and as first written. */
export function distinctPlaces(jobs: readonly Pick<Job, "parish" | "location">[]): string[] {
  const byKey = new Map<string, string>();
  for (const job of jobs) {
    const place = recordPlace(job);
    if (place && !byKey.has(samePlaceKey(place))) byKey.set(samePlaceKey(place), place);
  }
  return [...byKey.values()];
}

export function groupByYear<T extends DatedJob>(jobs: T[]): { year: number; jobs: T[] }[] {
  const map = new Map<number, T[]>();
  // Order by the same instant the headings and labels use, so the list can't
  // read out of sequence against its own dates (the query still sorts by
  // created_at, which is a different ordering once completion dates differ).
  const ordered = [...jobs].sort(
    (a, b) => new Date(serviceDate(b)).getTime() - new Date(serviceDate(a)).getTime(),
  );
  for (const job of ordered) {
    const year = platformYear(serviceDate(job));
    if (!map.has(year)) map.set(year, []);
    map.get(year)!.push(job);
  }
  return Array.from(map.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, jobs]) => ({ year, jobs }));
}
