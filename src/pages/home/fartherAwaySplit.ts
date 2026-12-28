// Board 6 (spec §10 "Few nearby jobs"): after the nearby list, a divider "Farther away · 25-N mi" and then the farther
// jobs, never mixed in.
//
// A pure ORDERING of the list the feed already decided to show: every job comes back exactly once. Distance is the one
// shared rule (src/lib/jobDistance.ts), the same number the row prints (JFI-05: this used to measure to the middle of
// the parish while the row measured to the job). A job whose distance cannot be measured, or that may be near, stays
// with the nearby list rather than being pushed under a "farther" label it may not deserve.
//
// A LIVE BOOST STAYS ON TOP, however far (JFI-13; owner 2026-08-29: Boosted is the one true pin to the top). It is paid
// for, its row says Boosted and how far, and this split used to drop it to the end of the list.
//
// QUIET NEAR YOU (owner 2026-10-21, additive, under "Any" distance only; the caller passes `splitFarther` only with no
// distance filter and the default order, so a radius the member set is never widened): when fewer than QUIET_NEAR_MIN
// jobs are within NEARBY_MILES, the jobs 25-50 mi out come right after the nearby ones, NEAREST FIRST, under
// quietLine(). Each row already gives its town and miles, so nothing is printed over it. Jobs beyond 50 mi keep the
// "Farther away" divider after them.
import { jobTrip, tripWithin, type JobTrip } from "@/lib/jobDistance";
import { wordInLang } from "@/lib/i18n/inLang";

/** The board's nearby radius (and the filter sheet's default distance, spec §3). */
export const NEARBY_MILES = 25;
/** Fewer nearby jobs than this is "quiet near you". */
export const QUIET_NEAR_MIN = 5;
/** How far out the quiet band reaches. */
export const QUIET_MAX_MILES = 50;
export const quietLine = () => wordInLang("jh.far.quiet", "Showing jobs farther out while it's quiet near you");

type SplittableJob = Parameters<typeof jobTrip>[0] & { id: string; isBoosted?: boolean | null };

export interface FartherAwaySplit<J> {
  /** The list in its new order: boosted, nearby (and unmeasured), then farther. */
  ordered: J[];
  /** Index in `ordered` of the first farther job, or null when there is no divider. */
  fartherFrom: number | null;
  /** The divider's words, from the real distances ("Farther away · 25-60 mi"). */
  label: string | null;
  /** Index in `ordered` of the first quiet-band job (quietLine() goes above it), or null. */
  quietFrom: number | null;
}

function dividerLabel(from: number, maxFar: number): string {
  const to = Math.ceil(maxFar);
  return to <= 100
    ? wordInLang("jh.far.range", `Farther away · ${from}–${to} mi`, { from, to })
    : wordInLang("jh.far.over", `Farther away · over ${from} mi`, { from });
}

export function splitFartherAway<J extends SplittableJob>(
  jobs: readonly J[],
  userLat: number | null,
  userLng: number | null,
): FartherAwaySplit<J> {
  const from = userLat != null && userLng != null ? { lat: userLat, lng: userLng } : null;
  const boosted = jobs.filter((j) => j.isBoosted);
  const near: J[] = [];
  const far: { job: J; trip: JobTrip }[] = [];
  for (const job of jobs) {
    if (job.isBoosted) continue;
    const trip = jobTrip(job, from);
    if (trip && !tripWithin(trip, NEARBY_MILES)) far.push({ job, trip });
    else near.push(job);
  }
  const top = [...boosted, ...near];
  const farthest = (list: typeof far) => list.reduce((m, f) => Math.max(m, f.trip.miles), 0);

  // Quiet near you: the 25-50 mi band, nearest first.
  if (near.length < QUIET_NEAR_MIN) {
    const band = far.filter((f) => tripWithin(f.trip, QUIET_MAX_MILES)).sort((a, b) => a.trip.miles - b.trip.miles);
    if (band.length > 0) {
      const beyond = far.filter((f) => !tripWithin(f.trip, QUIET_MAX_MILES));
      return {
        ordered: [...top, ...band.map((f) => f.job), ...beyond.map((f) => f.job)],
        fartherFrom: beyond.length > 0 ? top.length + band.length : null,
        label: beyond.length > 0 ? dividerLabel(QUIET_MAX_MILES, farthest(beyond)) : null,
        quietFrom: top.length,
      };
    }
  }

  // No divider when nothing is above it (it would head the whole list) or nothing is far: the list is then one band and
  // reads as it always did.
  if (far.length === 0 || top.length === 0) return { ordered: [...top, ...far.map((f) => f.job)], fartherFrom: null, label: null, quietFrom: null };
  return {
    ordered: [...top, ...far.map((f) => f.job)],
    fartherFrom: top.length,
    label: dividerLabel(NEARBY_MILES, farthest(far)),
    quietFrom: null,
  };
}
