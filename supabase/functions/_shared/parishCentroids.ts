// Approximate centroids for Louisiana's 64 parishes, from Wikipedia parish
// pages, rounded to 4 decimals (~10m precision).
//
// Shared by the app (src/lib/parishCentroids.ts re-exports it, and
// deriveFallbackLocation places a member with only a ZIP at their parish's
// centroid) and the welcome-emails edge function (FTU-0120: a member with no
// saved position gets jobs and items ranked from their sign-up ZIP's parish).
// A centroid is an approximation: never write it onto profiles.
//
// Zero imports on purpose, so both Deno and vitest can load it.

export const PARISH_CENTROIDS: Record<string, { lat: number; lng: number }> = {
  "Orleans": { lat: 29.9511, lng: -90.0715 },
  "Jefferson": { lat: 29.9494, lng: -90.1486 },
  "St. Tammany": { lat: 30.4218, lng: -89.9986 },
  "East Baton Rouge": { lat: 30.4583, lng: -91.1403 },
  "Lafayette": { lat: 30.2241, lng: -92.0198 },
  "Caddo": { lat: 32.5776, lng: -93.8773 },
  "Calcasieu": { lat: 30.2266, lng: -93.2174 },
  "Ouachita": { lat: 32.4807, lng: -92.1193 },
  "Rapides": { lat: 31.2911, lng: -92.4451 },
  "Bossier": { lat: 32.5232, lng: -93.6629 },
  "Tangipahoa": { lat: 30.6260, lng: -90.4290 },
  "St. Bernard": { lat: 29.7574, lng: -89.7892 },
  "Plaquemines": { lat: 29.4716, lng: -89.6553 },
  "Livingston": { lat: 30.4441, lng: -90.7301 },
  "Ascension": { lat: 30.2046, lng: -90.9046 },
  "Iberia": { lat: 30.0085, lng: -91.8276 },
  "Lafourche": { lat: 29.4513, lng: -90.3085 },
  "Terrebonne": { lat: 29.5833, lng: -90.7050 },
  "St. Charles": { lat: 29.9358, lng: -90.3661 },
  "Vermilion": { lat: 29.8732, lng: -92.2987 },
  "St. Landry": { lat: 30.6905, lng: -92.0123 },
  "Acadia": { lat: 30.2775, lng: -92.4111 },
  "Natchitoches": { lat: 31.7232, lng: -93.0860 },
  "Webster": { lat: 32.7184, lng: -93.3360 },
  "Beauregard": { lat: 30.6477, lng: -93.3500 },
  "Allen": { lat: 30.6486, lng: -92.8294 },
  "St. Mary": { lat: 29.6377, lng: -91.4490 },
  "Pointe Coupee": { lat: 30.7088, lng: -91.5969 },
  "St. Martin": { lat: 30.1271, lng: -91.6021 },
  "St. James": { lat: 30.0289, lng: -90.7929 },
  "St. John the Baptist": { lat: 30.1247, lng: -90.4892 },
  "Washington": { lat: 30.8478, lng: -90.0411 },
  "Avoyelles": { lat: 31.0658, lng: -92.0061 },
  "Evangeline": { lat: 30.7349, lng: -92.4142 },
  "Vernon": { lat: 31.1080, lng: -93.1834 },
  "Sabine": { lat: 31.5650, lng: -93.5520 },
  "DeSoto": { lat: 32.0596, lng: -93.7397 },
  "Bienville": { lat: 32.3504, lng: -92.9899 },
  "Jackson": { lat: 32.2989, lng: -92.5595 },
  "Lincoln": { lat: 32.6053, lng: -92.6629 },
  "Union": { lat: 32.8323, lng: -92.3713 },
  "Morehouse": { lat: 32.8156, lng: -91.7929 },
  "West Carroll": { lat: 32.7951, lng: -91.4489 },
  "East Carroll": { lat: 32.7333, lng: -91.2358 },
  "Madison": { lat: 32.3633, lng: -91.2275 },
  "Tensas": { lat: 32.0036, lng: -91.3433 },
  "Concordia": { lat: 31.4424, lng: -91.6379 },
  "Catahoula": { lat: 31.6628, lng: -91.8551 },
  "LaSalle": { lat: 31.6747, lng: -92.1597 },
  "Grant": { lat: 31.5949, lng: -92.5638 },
  "Winn": { lat: 31.9460, lng: -92.6402 },
  "Caldwell": { lat: 32.0921, lng: -92.1225 },
  "Franklin": { lat: 32.1304, lng: -91.6749 },
  "Richland": { lat: 32.4131, lng: -91.7654 },
  "West Baton Rouge": { lat: 30.4661, lng: -91.3145 },
  "Iberville": { lat: 30.3164, lng: -91.3469 },
  "West Feliciana": { lat: 30.8772, lng: -91.4044 },
  "East Feliciana": { lat: 30.8442, lng: -91.0429 },
  "St. Helena": { lat: 30.8175, lng: -90.7068 },
  "Assumption": { lat: 29.9101, lng: -91.0628 },
  "Cameron": { lat: 29.8324, lng: -93.1700 },
  "Jefferson Davis": { lat: 30.2649, lng: -92.8127 },
  "Red River": { lat: 32.0950, lng: -93.3360 },
  "Claiborne": { lat: 32.8221, lng: -92.9963 },
};

/**
 * Look up a parish centroid. Handles trailing " Parish" suffix and
 * case differences. Returns null when the parish isn't in our table.
 */
export function getParishCentroid(parishName: string | null | undefined): { lat: number; lng: number } | null {
  if (!parishName) return null;
  const normalized = parishName.replace(/\s+Parish\s*$/i, "").trim();
  return PARISH_CENTROIDS[normalized] || null;
}
