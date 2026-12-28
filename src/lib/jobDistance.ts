/**
 * How far a job is, ONE rule for every place that says or uses it: the Browse row, the "farther away" groups, the
 * distance filter, the job sheet and the map (JFI-05, 20, 21). Before, each measured its own way, so one job read
 * "~26 mi away" in its heading, "~7.8 mi" on its row and "~8 mi" on its sheet.
 *
 *  - Miles are a straight line from the viewer to the job's own published point (rounded to ~0.7 mi, never the address).
 *  - A job with no point is placed at the middle of its parish, which can be AREA_SLACK_MI off. It is never dropped from
 *    a distance it might be within, and no made-up number is shown for it: it says which parish it is in, until it is so
 *    far that the error no longer matters.
 *  - Drive minutes are shown only on the job sheet, from a real route, always with the word "drive".
 * Guard: src/test/jobDistanceOneRule1227.test.tsx.
 */
import { haversineMiles, tripMiles } from "@/lib/geo";
import { wordInLang } from "@/lib/i18n/inLang";
import { jobAreaPoint } from "@/lib/jobAreaPoint";
import { parishFromLocation } from "@/lib/parishCentroids";

export type Point = { lat: number; lng: number };
type PlacedJob = Parameters<typeof jobAreaPoint>[0];

/**
 * Extra miles a job placed only by its parish may be from there. 40: Cameron's centre in parishCentroids.ts (-93.17) is
 * about 37 miles from the parish's west end at the Sabine River (~-93.84), the widest spread found.
 */
const AREA_SLACK_MI = 40;
/** From here on, a parish-middle distance is close enough to say as a number. */
const AREA_NUMBER_FROM_MI = AREA_SLACK_MI * 2;

export interface JobTrip {
  miles: number;
  /** Measured to the middle of the parish, not to the job. */
  approximate: boolean;
  point: Point;
}

/** The job's distance from `from`, or null when either place is unknown. */
export function jobTrip(job: PlacedJob, from: Point | null | undefined): JobTrip | null {
  if (!from) return null;
  const at = jobAreaPoint(job);
  if (!at) return null;
  const miles = tripMiles(haversineMiles(from.lat, from.lng, at.lat, at.lng));
  return miles == null ? null : { miles, approximate: at.approximate, point: { lat: at.lat, lng: at.lng } };
}

/** Whether the job is, or may be, within `miles`. */
export function tripWithin(trip: JobTrip, miles: number): boolean {
  return trip.miles <= (trip.approximate ? miles + AREA_SLACK_MI : miles);
}

/**
 * The distance filter, for the list and the map. A job nothing can place is kept when its town is the viewer's own town
 * (or the viewer has none saved): hiding a real job is worse than one extra row.
 */
export function jobWithinRadius(job: PlacedJob, from: Point, miles: number, viewerTown?: string | null): boolean {
  const trip = jobTrip(job, from);
  if (trip) return tripWithin(trip, miles);
  const mine = viewerTown?.trim().toLowerCase();
  if (!mine) return true;
  const theirs = (job.location ?? "").toLowerCase().trim();
  return theirs.length > 0 && (theirs.includes(mine) || mine.includes(theirs));
}

/** "~7.8 mi", "~32 mi", "<1 mi". */
function milesLabel(miles: number): string {
  if (miles < 1) return "<1 mi";
  return miles < 10 ? `~${miles.toFixed(1)} mi` : `~${Math.round(miles)} mi`;
}

/** The words for a trip: miles, or the parish when only that is known. `spoken` drops the "~" screen readers trip on. */
export function tripLabel(job: PlacedJob, trip: JobTrip | null): { text: string; spoken: string } | null {
  if (!trip) return null;
  if (trip.approximate && trip.miles < AREA_NUMBER_FROM_MI) {
    const parish = (job.parish || parishFromLocation(job.location))?.replace(/\s+Parish\s*$/i, "").trim();
    const text = parish
      ? wordInLang("jh.dist.parish", `Somewhere in ${parish} Parish`, { parish })
      : wordInLang("jh.dist.unknown", "Exact spot not known");
    return { text, spoken: text };
  }
  const text = milesLabel(trip.miles);
  const plain = text.replace(/^~/, "");
  return {
    text,
    spoken: trip.miles < 1
      ? wordInLang("jh.dist.spokenNear", "Approximately less than 1 mi away")
      : wordInLang("jh.dist.spoken", `Approximately ${plain} away`, { miles: plain }),
  };
}

/** "17 min drive", "1h 5m drive". Null when there is no estimate. */
export function driveLabel(minutes: number | null): string | null {
  if (minutes == null) return null;
  if (minutes < 60) return wordInLang("jh.dist.drive", `${minutes} min drive`, { time: `${minutes} min` });
  const time = `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return wordInLang("jh.dist.drive", `${time} drive`, { time });
}
