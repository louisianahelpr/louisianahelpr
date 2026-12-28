/**
 * "955 Lee Dr, Apt 12, Baton Rouge, LA 70808" -> "955 Lee Dr, Baton Rouge, LA 70808": what a map is asked. The unit only
 * makes the lookup miss, and an outside service has no need of it. Pure: the app (src/lib/geocode.ts) and
 * backfill-job-geocode both use it.
 */
/** What a unit is called; then its number or letter: "12", "4B", "B", "B-2", "C3". A longer word is a name, not a unit. */
const KIND = "(?:apt|apto|apartment|unit|ste|suite|rm|room|bldg|building|lot|trlr|trailer|space|spc)\\.?";
const MARK = "(?:\\d+(?:-?[a-z0-9]{1,3})?|[a-z](?:-?\\d+)?)";
/** "Fl 2" and "2nd floor". "FL 33101" is Florida, so a floor has at most two digits. */
const FLOOR = "(?:(?:fl|floor)\\.?\\s*\\d{1,2}|\\d+(?:st|nd|rd|th)\\s+(?:fl|floor))";
const UNIT = `(?:${KIND}(?:\\s+#?\\s*|\\s*#\\s*|(?=\\d))${MARK}|#\\s*${MARK}|${FLOOR})(?![a-z0-9])`;

export function addressWithoutUnit(address: string): string {
  return address
    .split(",")
    // Review N10: typed with no commas too ("955 Lee Dr Apt 12 Baton Rouge LA"), wherever it stands after the first word.
    // Written first ("Trailer 5, 12 Main St", "Apt 4 12 Main St"): off too, when nothing but the street's number follows it.
    .map((p) => p.trim().replace(new RegExp(`^(?:${UNIT}\\s*)+(?=$|\\d)`, "i"), ""))
    .map((p, i) => p.replace(new RegExp(i === 0 ? `\\s+${UNIT}` : `(?:^|\\s+)${UNIT}`, "gi"), "").trim())
    .filter(Boolean)
    .join(", ");
}
