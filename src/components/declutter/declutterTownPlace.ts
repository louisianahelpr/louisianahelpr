/**
 * FTUD-31 (Declutter first-time-user audit, 12-11): every card says "New Iberia", but searching "New Iberia",
 * "Lafayette" or "Baton Rouge" found nothing, because search reads the title, description and category only (the
 * one rule shared with the saved-search alerts in SQL, searchMatch.ts). A town is a place, not words in a listing:
 * when the search names a town that items are listed in, Browse offers "Show items near New Iberia", the same button a
 * typed ZIP gets (FTU-0717), measuring the miles from that town, nearest first.
 * FTUD-32: the same lookup backs the "ZIP or town" box above the grid and in Filters > Distance.
 *
 * The town's spot is the middle of its listings' own spots (area_lat / area_lng, already rounded to about 1 km), so it
 * needs no map lookup and never names a place Declutter has nothing in.
 * Guard: src/test/declutterTownSearch.test.tsx.
 */
import type { TypedZipPlace } from "./declutterZipOrigin";

function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

interface Placed {
  area_label?: string | null;
  area_lat?: number | null;
  area_lng?: number | null;
}

/**
 * The town a search names, from the listings' own town names ("Mid-City, Baton Rouge" has the towns "Mid-City" and
 * "Baton Rouge"), or null. The whole search must be the town ("baton rouge", "Baton Rouge, LA", "lafayette la"), so a
 * search for "rouge lipstick" is never read as a place.
 */
export function townForSearch(query: string, items: readonly Placed[]): TypedZipPlace | null {
  const q = fold(query).replace(/ (la|louisiana)$/, "");
  if (q.length < 3 || /^\d+$/.test(q)) return null;
  let label: string | null = null;
  let lat = 0;
  let lng = 0;
  let n = 0;
  for (const it of items) {
    if (!it.area_label || typeof it.area_lat !== "number" || typeof it.area_lng !== "number") continue;
    const part = it.area_label.split(",").map((p) => p.trim()).find((p) => fold(p) === q);
    if (!part) continue;
    label ??= part;
    lat += it.area_lat;
    lng += it.area_lng;
    n += 1;
  }
  return label && n > 0 ? { lat: lat / n, lng: lng / n, zip: label } : null;
}
