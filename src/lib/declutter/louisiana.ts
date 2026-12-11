/**
 * FTUD-12 / FTUD-4: is a place in Louisiana? The app's copy of public.declutter_in_louisiana
 * (20261211233944_declutter_louisiana_checks_us_ship_only.sql), which the server runs when a pickup place is saved, when a
 * listing goes up and when a drop-off is stored. Here it only lets the address box say so before Save; the server decides.
 *
 * Not in Louisiana when the address ends in a ZIP that is not a Louisiana ZIP (70000-71499, the Shops rule), ends in
 * another state's two letters, or the point is outside Louisiana drawn a few miles wide of the border (a Louisiana seller
 * by the river or the Sabine is never told no; the ZIP and state words catch the rest). No point and no words: unknown,
 * so yes. src/test/declutterLouisianaChecks.test.ts keeps LA_OUTLINE equal to the migration's.
 */

/** Louisiana, a few miles wide of the border, as [lng, lat]. */
export const LA_OUTLINE: ReadonlyArray<readonly [number, number]> = [
  [-94.15, 33.10], [-91.05, 33.10], [-90.83, 32.35], [-90.98, 32.00], [-91.30, 31.56], [-91.55, 31.08],
  [-89.65, 31.08], [-89.45, 30.18], [-88.75, 30.05], [-88.75, 28.80], [-93.90, 29.40], [-93.90, 29.68],
  [-93.80, 30.05], [-93.80, 30.50], [-93.64, 31.00], [-93.88, 31.50], [-94.12, 32.00],
];

const OTHER_STATES = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS", "KY", "ME", "MD", "MA", "MI",
  "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT",
  "VT", "VA", "WA", "WV", "WI", "WY",
]);
const ZIP_AT_END = /([0-9]{5})(?:-[0-9]{4})?\s*(?:,\s*(?:usa|us|united states))?\s*$/i;
const STATE_AT_END = /,\s*([a-z]{2})\.?(?:\s+[0-9]{5}(?:-[0-9]{4})?)?\s*(?:,\s*(?:usa|us|united states))?\s*$/i;

/** The address's own words say another state: a non-Louisiana ZIP or another state's letters at the end. */
export function addressSaysOutsideLouisiana(address: string | null | undefined): boolean {
  if (!address) return false;
  const zip = ZIP_AT_END.exec(address)?.[1];
  if (zip && !/^(70[013-8]|71[0-4])/.test(zip)) return true;
  const st = STATE_AT_END.exec(address)?.[1]?.toUpperCase();
  return !!st && OTHER_STATES.has(st);
}

/** Inside the outline (ray casting, the same loop as the SQL). */
export function pointInLouisiana(lat: number, lng: number): boolean {
  let inside = false;
  for (let i = 0, j = LA_OUTLINE.length - 1; i < LA_OUTLINE.length; j = i++) {
    const [xi, yi] = LA_OUTLINE[i];
    const [xj, yj] = LA_OUTLINE[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** public.declutter_in_louisiana, in the app. */
export function inLouisiana(lat: number | null | undefined, lng: number | null | undefined, address?: string | null): boolean {
  if (addressSaysOutsideLouisiana(address)) return false;
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return true;
  return pointInLouisiana(lat, lng);
}
