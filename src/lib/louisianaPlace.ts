/**
 * One lookup for "a Louisiana ZIP code or town" (DBR-03, DBR-04, DBR-11, audit 12-27). Before, a town was found only when
 * a listing named it (Baton Rouge, Houma and Broussard answered "Couldn't find that place"), and it was measured from the
 * middle of the listings, so every New Iberia item read "About 1 mi" while the ZIP 70560 said 9.
 *
 *  - a town: its own middle (src/lib/louisianaTowns.ts, loaded on the first use);
 *  - a ZIP: the town's middle when the town has only that ZIP, so "Kaplan" and 70548 say the same miles; else the ZIP's
 *    own middle (public.louisiana_zip_parishes, readable by anyone).
 * Miles from either are approximate. Guard: src/test/louisianaPlace1227.test.ts.
 */
import { supabase } from "@/integrations/supabase/client";
import { loadModule, untilReload } from "@/lib/loadModule";

export interface LouisianaPlace {
  lat: number;
  lng: number;
  /** What the person sees after "Miles from": the ZIP they typed, or the town's name. */
  name: string;
}

/** The lookup itself failed (network), so the place may be fine: say "try again", never "couldn't find it". */
export class PlaceLookupFailedError extends Error {
  constructor(what: string) {
    super(`Place lookup failed for ${what}`);
    this.name = "PlaceLookupFailedError";
  }
}

/** One spelling: no accents, no punctuation, "Saint" and "St." alike, and no "LA" on the end. */
function townKey(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    .replace(/ (la|louisiana)$/, "").replace(/^saint /, "st ").replace(/^ft /, "fort ").replace(/^mt /, "mount ");
}

/** Names people use that the list spells another way. */
const ALSO: Readonly<Record<string, string>> = {
  nola: "new orleans", "la place": "laplace", "de ridder": "deridder", "de quincy": "dequincy", bossier: "bossier city",
  // The town of that name is by Shreveport; its label says so, since New Orleans has a Lakeview neighborhood too.
  lakeview: "lakeview shreveport",
};

interface Towns { byName: Map<string, LouisianaPlace>; byZip: Map<string, LouisianaPlace> }

function readTowns(rows: string): Towns {
  const byName = new Map<string, LouisianaPlace>();
  const byZip = new Map<string, LouisianaPlace>();
  for (const row of rows.split(";")) {
    const [name, lat, lng, zip] = row.split("|");
    const at = { lat: Number(lat), lng: Number(lng) };
    byName.set(townKey(name), { ...at, name });
    if (zip) byZip.set(zip, { ...at, name: zip });
  }
  return { byName, byZip };
}

let towns: Promise<Towns> | null = null;
function loadTowns(): Promise<Towns> {
  towns ??= loadModule(() => import("@/lib/louisianaTowns"))
    .then((m) => (m ? readTowns(m.LOUISIANA_TOWNS) : untilReload()))
    .catch((err: unknown) => {
      towns = null; // the next try asks again
      throw err;
    });
  return towns;
}

/** The town a whole search names ("baton rouge", "Baton Rouge, LA"), or null: "rouge lipstick" is never a place. */
export async function findTown(text: string): Promise<LouisianaPlace | null> {
  const key = townKey(text);
  if (key.length < 3 || /^\d+$/.test(key)) return null;
  const { byName } = await loadTowns();
  return byName.get(key) ?? byName.get(ALSO[key] ?? "") ?? null;
}

async function findZip(zip: string): Promise<LouisianaPlace | null> {
  const known = (await loadTowns()).byZip.get(zip);
  if (known) return known;
  const { data, error } = await supabase.from("louisiana_zip_parishes").select("latitude, longitude").eq("zip_code", zip).maybeSingle();
  if (error) throw new PlaceLookupFailedError(zip);
  if (!data || data.latitude === null || data.longitude === null) return null;
  return { lat: Number(data.latitude), lng: Number(data.longitude), name: zip };
}

/** A 5-digit ZIP, on its own or at the end of what was typed ("Lafayette, LA 70501"); null when there is none. */
export function zipIn(text: string): string | null {
  return /(?:^|[\s,])(\d{5})(?:-\d{4})?$/.exec(text.trim())?.[1] ?? null;
}

/** The place typed, or null when Louisiana has none by that name. Throws PlaceLookupFailedError when it could not look. */
export async function findPlace(text: string): Promise<LouisianaPlace | null> {
  const zip = zipIn(text);
  try {
    return await (zip ? findZip(zip) : findTown(text));
  } catch (err) {
    if (err instanceof PlaceLookupFailedError) throw err;
    console.warn("[place] lookup failed", err);
    throw new PlaceLookupFailedError(text);
  }
}
