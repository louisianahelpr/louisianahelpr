/**
 * DBR-03, DBR-11 (audit 12-27): "Couldn't find that place" for Baton Rouge, Houma and Broussard, and every New Iberia item
 * "About 1 mi" from New Iberia. One lookup knows every Louisiana town and ZIP, with no listing there.
 *
 * @mutate src/lib/louisianaPlace.ts |   const known = (await loadTowns()).byZip.get(zip); |   const known = null as LouisianaPlace \| null;
 * @mutate src/lib/louisianaPlace.ts |     .replace(/ (la\|louisiana)$/, "") |     .replace(/ (zz)$/, "")
 * @mutate src/lib/louisianaPlace.ts |   if (error) throw new PlaceLookupFailedError(zip); |   if (error) return null;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
const row = { data: null as { latitude: number; longitude: number } | null, error: null as { message: string } | null };
const asked: string[] = [];
vi.mock("@/integrations/supabase/client", () => {
  const q = { select: () => q, eq: (_c: string, v: string) => { asked.push(v); return q; }, maybeSingle: async () => row };
  return { supabase: { from: () => q } };
});
import { findPlace, findTown, PlaceLookupFailedError, zipIn } from "@/lib/louisianaPlace";
import { LOUISIANA_TOWNS } from "@/lib/louisianaTowns";
import { LOUISIANA_CITIES } from "@/lib/louisianaCities";
import { milesBetween } from "@/lib/declutter/distance";

beforeEach(() => { row.data = null; row.error = null; asked.length = 0; });

describe("one place lookup for every Louisiana town and ZIP", () => {
  it("the list is whole: every town Post a job offers, each inside Louisiana", async () => {
    const rows = LOUISIANA_TOWNS.split(";");
    expect(rows.length).toBeGreaterThan(590);
    for (const r of rows) {
      const [name, lat, lng] = r.split("|");
      expect(Number(lat) > 28.9 && Number(lat) < 33.1 && Number(lng) > -94.1 && Number(lng) < -88.8, name).toBe(true);
    }
    for (const c of LOUISIANA_CITIES) expect(await findTown(c), c).not.toBeNull();
  });
  it("finds towns however they are typed, and never a word that is not one", async () => {
    for (const [typed, name] of [["baton rouge", "Baton Rouge"], ["Houma, LA", "Houma"], ["Broussard Louisiana", "Broussard"], ["Saint Martinville", "St. Martinville"], ["NOLA", "New Orleans"], ["De Ridder", "DeRidder"], ["de quincy", "DeQuincy"], ["Bossier", "Bossier City"], ["Lakeview", "Lakeview (Shreveport)"]]) expect((await findPlace(typed))?.name).toBe(name);
    for (const typed of ["rouge lipstick", "ro", "Houston", "123"]) expect(await findPlace(typed)).toBeNull();
  });
  it("a town measures from itself, not from its listings", async () => {
    const town = (await findTown("New Iberia"))!;
    expect(Math.round(milesBetween(town, { lat: 30.0, lng: -91.97 }))).toBe(9);
  });
  it("a one-ZIP town and its ZIP are the same spot, with no read", async () => {
    const [zip, town] = [(await findPlace("70548"))!, (await findPlace("Kaplan"))!];
    expect([zip.lat, zip.lng, zip.name]).toEqual([town.lat, town.lng, "70548"]);
    expect(asked).toEqual([]);
  });
  it("another ZIP is read once; none is null; a failed read is not 'no such place'", async () => {
    row.data = { latitude: 29.94, longitude: -91.86 };
    expect(await findPlace("New Iberia, LA 70560")).toEqual({ lat: 29.94, lng: -91.86, name: "70560" });
    row.data = null;
    expect(await findPlace("99999")).toBeNull();
    row.error = { message: "offline" };
    await expect(findPlace("70560")).rejects.toBeInstanceOf(PlaceLookupFailedError);
    expect(zipIn("chair 1234")).toBeNull();
  });
});
