// @mutate supabase/functions/backfill-job-geocode/index.ts | geocodeAddress(addressWithoutUnit(job.location)) | geocodeAddress(job.location)
// @mutate src/lib/geocode.ts |   const cleaned = addressWithoutUnit(address); |   const cleaned = address.trim();
/** Review N6: an outside map is asked for the building. The apartment is never sent, from the app or from the server. */
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { addressWithoutUnit } from "../../../supabase/functions/_shared/addressWithoutUnit";
import { geocodeAddress } from "@/lib/geocode";
import { blankComments } from "@/test/helpers/blankNonCode";

afterEach(() => vi.unstubAllGlobals());

const CASES = [
  ["955 Lee Dr, Apt 12, Baton Rouge, LA 70808", "955 Lee Dr, Baton Rouge, LA 70808"],
  ["955 Lee Dr, Rm 3, Baton Rouge", "955 Lee Dr, Baton Rouge"],
  ["955 Lee Dr, Fl 2, Baton Rouge, LA", "955 Lee Dr, Baton Rouge, LA"],
  ["955 Lee Dr, # 4B, Baton Rouge, LA", "955 Lee Dr, Baton Rouge, LA"],
  ["955 Lee Dr, 2nd floor, Baton Rouge, LA", "955 Lee Dr, Baton Rouge, LA"],
  ["955 Lee Dr Apt 12, Baton Rouge, LA", "955 Lee Dr, Baton Rouge, LA"],
  ["955 Lee Dr #12, Baton Rouge, LA", "955 Lee Dr, Baton Rouge, LA"],
  // Review N10: no commas.
  ["955 Lee Dr Apt 12 Baton Rouge LA", "955 Lee Dr Baton Rouge LA"],
  ["955 Lee Dr Apt. 12B Baton Rouge LA 70808", "955 Lee Dr Baton Rouge LA 70808"],
  ["955 Lee Dr #12 Baton Rouge LA", "955 Lee Dr Baton Rouge LA"],
  ["955 Lee Dr Unit B Baton Rouge LA", "955 Lee Dr Baton Rouge LA"],
  ["955 Lee Dr Bldg C Apt 4 Baton Rouge LA", "955 Lee Dr Baton Rouge LA"],
  ["955 Lee Dr 2nd floor Baton Rouge LA", "955 Lee Dr Baton Rouge LA"],
  ["955 Lee Dr, Bldg 3 Apt 12, Baton Rouge, LA", "955 Lee Dr, Baton Rouge, LA"],
  // The unit first.
  ["Trailer 5, 12 Main St, Lafayette, LA 70501", "12 Main St, Lafayette, LA 70501"],
  ["Apt 4 12 Main St, Lafayette, LA", "12 Main St, Lafayette, LA"],
  ["Bldg 3 Apt 12, 955 Lee Dr, Baton Rouge, LA", "955 Lee Dr, Baton Rouge, LA"],
  ["#5, 12 Main St, Lafayette, LA", "12 Main St, Lafayette, LA"],
  ["Trailer 5", ""],
  // Not units.
  ["Lot 7 Rd, Lafayette, LA", "Lot 7 Rd, Lafayette, LA"],
  ["12 Unit Dr, Lafayette, LA 70501", "12 Unit Dr, Lafayette, LA 70501"],
  ["100 Main St Lafayette LA 70501", "100 Main St Lafayette LA 70501"],
  ["1 Ocean Dr, Miami, FL 33101", "1 Ocean Dr, Miami, FL 33101"],
  ["12 Main St, St. Martinville, LA 70582", "12 Main St, St. Martinville, LA 70582"],
  ["100 Unity St, Lafayette, LA 70501", "100 Unity St, Lafayette, LA 70501"],
  ["8 Floral Ave, Florien, LA 71429", "8 Floral Ave, Florien, LA 71429"],
  ["Hwy 90, Lottie, LA 70756", "Hwy 90, Lottie, LA 70756"],
];
it("the list is whole", () => expect(CASES.length).toBeGreaterThan(10));
it.each(CASES)("%s", (typed, asked) => {
  expect(addressWithoutUnit(typed)).toBe(asked);
});

it("the app's lookup and the server's both leave it out", async () => {
  const asked: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string) => { asked.push(new URL(u).searchParams.get("q") ?? ""); return { ok: true, json: async () => [] }; }));
  await geocodeAddress("955 Lee Dr, Apt 12, Baton Rouge, LA 70808");
  expect(asked.length).toBeGreaterThan(0);
  expect(asked).toEqual(["955 Lee Dr, Baton Rouge, LA 70808"]);
  expect(blankComments(readFileSync("supabase/functions/backfill-job-geocode/index.ts", "utf8"))).toContain("geocodeAddress(addressWithoutUnit(job.location))");
});
