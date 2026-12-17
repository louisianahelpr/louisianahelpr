import { resolveParishByZip } from "@/lib/parishLookup";
import { getParishCentroid } from "@/lib/parishCentroids";
import type { GeoSource } from "@/hooks/useUserLocation";

/**
 * The position we can derive WITHOUT the device — geodata first, signup ZIP
 * second, parish last.
 *
 * The ordering is the whole point and is not interchangeable:
 *
 *  1. `profiles.latitude/longitude` is a real fix this account granted at some
 *     point and `persistUserLocation` wrote down. It is geodata, so it ranks
 *     above anything derived and is NOT flagged approximate.
 *  2. `zip_code` → parish → centroid. The ZIP is collected at signup, so this
 *     is the branch that rescues the majority of accounts. It goes through
 *     `resolveParishByZip` rather than a local table because that RPC is the
 *     single source of truth for the ZIP→parish map.
 *  3. `profiles.parish` directly, for an account holding a parish but no ZIP.
 *
 * `parish = null` is never the answer on its own — that was the defect. A null
 * parish falls through to "nothing could be derived", which the caller reports
 * honestly rather than pretending a radius filter ran.
 *
 * Deliberately writes NOTHING back. `persistUserLocation`'s header is explicit
 * that a centroid must never land in `profiles.latitude/longitude`: those
 * columns mean "a device told us this", and poisoning them with a parish-scale
 * point would make every future distance read silently wrong.
 */
export async function deriveFallbackLocation(
  profile: {
    latitude?: number | string | null;
    longitude?: number | string | null;
    zip_code?: string | null;
    parish?: string | null;
  } | null,
): Promise<{ lat: number; lng: number; source: GeoSource; approximate: boolean } | null> {
  if (!profile) return null;

  // 1. Real geodata already on file. `numeric` columns arrive as STRINGS
  //    through PostgREST, so coerce — a typeof-number check silently skips
  //    this branch for every real row.
  //
  //    A STORED COORDINATE IS NEVER SECOND-GUESSED BY ITS GEOGRAPHY. fecdbf6e7
  //    added an `isWithinServiceArea` test here, after an account's row
  //    (37.4728 / -122.2444, Menlo Park CA, beside a Louisiana ZIP) looked like
  //    an IP guess. Whether that one row was right is not this function's
  //    question (on 2026-10-28 the owner said Menlo Park is not their address,
  //    and that row's coordinates were cleared by hand). The gate's effect was
  //    to replace ANY out-of-state position with a parish centroid from the
  //    ZIP: a member who really is in California was told they were a few
  //    miles from a New Iberia job, and that invented origin fed radius
  //    search, applicant proximity and get_neighbor_hire_count. Out-of-state
  //    is not evidence of a bad fix: people travel, relocate, and own
  //    Louisiana property from elsewhere. A wrong stored coordinate is fixed
  //    in the data, not guessed around here. The only test left is "is it a
  //    number".
  const lat = profile.latitude == null ? NaN : Number(profile.latitude);
  const lng = profile.longitude == null ? NaN : Number(profile.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng, source: "profile", approximate: false };
  }

  // 2. The signup ZIP.
  if (profile.zip_code) {
    const resolved = await resolveParishByZip(profile.zip_code);
    if (resolved.status === "resolved") {
      const c = getParishCentroid(resolved.parish);
      if (c) return { lat: c.lat, lng: c.lng, source: "zip", approximate: true };
    }
  }

  // 3. A parish we hold some other way.
  const c = getParishCentroid(profile.parish);
  if (c) return { lat: c.lat, lng: c.lng, source: "parish", approximate: true };

  return null;
}

/** The profile fields a derivation read, as one comparable string (null: no profile). */
export const fallbackKey = (p: Parameters<typeof deriveFallbackLocation>[0]) =>
  p ? JSON.stringify([p.latitude ?? null, p.longitude ?? null, p.zip_code ?? null, p.parish ?? null]) : null;
