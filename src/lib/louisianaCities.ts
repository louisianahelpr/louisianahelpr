// Canonical Louisiana municipality names for the City typeahead on the
// Post-a-task form (and reusable anywhere a clean city string matters —
// browse filters, signup location, parish analytics).
//
// Why a static list: Helpr operates only in Louisiana, so the city
// universe is small and finite. A bundled list (≈5KB) gives instant,
// offline, zero-cost autocomplete and — critically — guarantees a
// consistent canonical spelling for the one address part shown
// publicly on every job card. No Google/Mapbox Places API needed.
//
// The list is a curated set covering essentially all of Louisiana's
// population. The City field stays a free-text combobox, so any tiny
// unincorporated community not listed here can still be typed.
//
// Parish is intentionally NOT stored here — it drives Louisiana sales
// tax and is resolved authoritatively from ZIP via the
// get_parish_for_zip RPC (see src/lib/parishLookup.ts). Keeping parish
// out of this hand-maintained list avoids a tax-accuracy liability.

export const LOUISIANA_CITIES: string[] = [
  "Abbeville",
  "Abita Springs",
  "Addis",
  "Albany",
  "Alexandria",
  "Amite City",
  "Arabi",
  "Baker",
  "Ball",
  "Bastrop",
  "Baton Rouge",
  "Bayou Cane",
  "Belle Chasse",
  "Bernice",
  "Berwick",
  "Blanchard",
  "Bogalusa",
  "Bossier City",
  "Boutte",
  "Breaux Bridge",
  "Bridge City",
  "Broussard",
  "Brusly",
  "Bunkie",
  "Carencro",
  "Central",
  "Chalmette",
  "Church Point",
  "Clinton",
  "Columbia",
  "Coushatta",
  "Covington",
  "Crowley",
  "Cut Off",
  "Denham Springs",
  "DeQuincy",
  "DeRidder",
  "Destrehan",
  "Donaldsonville",
  "Erath",
  "Estelle",
  "Eunice",
  "Farmerville",
  "Ferriday",
  "Franklin",
  "Franklinton",
  "Galliano",
  "Geismar",
  "Golden Meadow",
  "Gonzales",
  "Gramercy",
  "Gray",
  "Greenwell Springs",
  "Gretna",
  "Hammond",
  "Harahan",
  "Harvey",
  "Haughton",
  "Houma",
  "Independence",
  "Iowa",
  "Jackson",
  "Jeanerette",
  "Jefferson",
  "Jena",
  "Jennings",
  "Jonesboro",
  "Kaplan",
  "Kenner",
  "Kentwood",
  "Kinder",
  "Lacombe",
  "Lafayette",
  "Lake Charles",
  "Laplace",
  "Larose",
  "Lockport",
  "Luling",
  "Mandeville",
  "Mansfield",
  "Many",
  "Marksville",
  "Marrero",
  "Mathews",
  "Meraux",
  "Metairie",
  "Minden",
  "Monroe",
  "Morgan City",
  "Napoleonville",
  "Natchitoches",
  "New Iberia",
  "New Orleans",
  "New Roads",
  "Norco",
  "Oakdale",
  "Oberlin",
  "Opelousas",
  "Patterson",
  "Pearl River",
  "Pineville",
  "Plaquemine",
  "Ponchatoula",
  "Port Allen",
  "Port Sulphur",
  "Prairieville",
  "Raceland",
  "Rayne",
  "Rayville",
  "Reserve",
  "Ruston",
  "Scott",
  "Shreveport",
  "Slidell",
  "Sorrento",
  "Springhill",
  "St. Francisville",
  "St. Gabriel",
  "St. Martinville",
  "St. Rose",
  "Sulphur",
  "Tallulah",
  "Terrytown",
  "Thibodaux",
  "Vidalia",
  "Ville Platte",
  "Vinton",
  "Violet",
  "Vivian",
  "Walker",
  "Welsh",
  "West Monroe",
  "Westlake",
  "Westwego",
  "Winnfield",
  "Winnsboro",
  "Youngsville",
  "Zachary",
];

/** The longest names first, so "New Iberia" wins over a shorter name inside it. */
const BY_LENGTH = [...LOUISIANA_CITIES].sort((a, b) => b.length - a.length);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * JOB-092: the Louisiana town a job's own words place it in ("...this Saturday morning in Broussard"), or null.
 * Only "in / at / near / around <Town>" with the town capitalised as a name, so an everyday word that is also a town
 * ("many", "independence") never reads as a place.
 */
export function townNamedIn(text: string | null | undefined): string | null {
  if (!text) return null;
  for (const town of BY_LENGTH) {
    if (new RegExp(`\\b(?:in|at|near|around)\\s+${escapeRe(town)}\\b`).test(text)) return town;
  }
  return null;
}

/** Same town, ignoring case and spacing. */
export function sameTown(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
}
