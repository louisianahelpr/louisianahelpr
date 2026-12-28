/**
 * JFI-05, 13, 20, 21 (Jobs find audit 12-27): one job read "~26 mi away" in its heading, "14 min · ~7.8 mi" on its row
 * and "17 min drive · ~8 mi" on its sheet; "Within 5 mi" listed a job the map left out; a boosted job sat last. Every
 * surface reads src/lib/jobDistance.ts now.
 *
 * @mutate src/pages/home/fartherAwaySplit.ts |     const trip = jobTrip(job, from); |     const trip = jobTrip({ ...job, latitude: null, longitude: null }, from);
 * @mutate src/pages/home/fartherAwaySplit.ts |   const boosted = jobs.filter((j) => j.isBoosted); |   const boosted: J[] = [];
 * @mutate src/lib/jobDistance.ts |   return trip.miles <= (trip.approximate ? miles + AREA_SLACK_MI : miles); |   return trip.miles <= miles;
 * @mutate src/lib/jobDistance.ts |   if (trip.approximate && trip.miles < AREA_NUMBER_FROM_MI) { |   if (false) {
 * @mutate src/components/browseMap/mapFilter.ts | job.area_only ? { ...job, latitude: null, longitude: null } : job | job
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readdirSync } from "./helpers/trackedFiles";

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/i18n/saveLanguage", () => ({ saveLanguage: vi.fn(async () => {}) }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn() }));

import JobCard from "@/components/dashboard/JobCard";
import type { EnrichedJob } from "@/components/dashboard/types";
import type { MapJob } from "@/components/browseMap/config";
import { buildMapJobFilter, type MapJobFilterInput } from "@/components/browseMap/mapFilter";
import { driveLabel, jobTrip, jobWithinRadius, tripLabel } from "@/lib/jobDistance";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { splitFartherAway } from "@/pages/home/fartherAwaySplit";
import { viewerPoint } from "@/pages/home/viewerPoint";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const LAFAYETTE = { lat: 30.2241, lng: -92.0198 };
const job = (id: string, over: Record<string, unknown> = {}) => ({
  id, title: id, description: "", category: "other", budget: 100, location: "Lafayette, LA", parish: "Lafayette", latitude: 30.22, longitude: -92.03,
  date_needed: jobLocalDateISO(4), start_time: null, created_at: "2026-01-01T12:00:00Z", customer_id: "p", status: "open", is_urgent: false, isBoosted: false, ...over,
}) as unknown as EnrichedJob;
// The published point of a Breaux Bridge job is 8 miles off; the middle of its parish is 26.
const BREAUX = job("breaux", { location: "Breaux Bridge, LA", parish: "St. Martin", latitude: 30.27, longitude: -91.9 });
const NOLA = job("nola", { location: "New Orleans, LA", parish: "Orleans", latitude: 29.95, longitude: -90.07 });
const DOGS = job("dogs", { location: "Opelousas, LA", parish: "St. Landry", latitude: null, longitude: null });

const rowText = (j: EnrichedJob) => {
  render(<JobCard job={j} effectiveFee={10} onApply={vi.fn()} onReport={vi.fn()} onSelect={vi.fn()} userLat={LAFAYETTE.lat} userLng={LAFAYETTE.lng} />);
  return document.querySelector("[data-job-row-meta]")!.textContent!;
};

beforeEach(() => __resetLangForTests());
afterEach(() => { cleanup(); __resetLangForTests(); });

describe("one job, one distance", () => {
  it("a job 8 miles away is near, on its row and in the groups, whatever its parish's middle is", () => {
    const s = splitFartherAway([NOLA, BREAUX], LAFAYETTE.lat, LAFAYETTE.lng);
    expect(s.ordered.map((j) => j.id)).toEqual(["breaux", "nola"]);
    expect([s.fartherFrom, s.quietFrom]).toEqual([1, null]);
    // And one measured 52 miles away is farther, though its parish alone could not say so.
    const br = job("br", { location: "Baton Rouge, LA", parish: "East Baton Rouge", latitude: 30.45, longitude: -91.19 });
    expect(splitFartherAway([br, BREAUX], LAFAYETTE.lat, LAFAYETTE.lng).fartherFrom).toBe(1);
    expect(rowText(BREAUX)).toContain("~7.8 mi");
    expect(tripLabel(BREAUX, jobTrip(BREAUX, LAFAYETTE))?.text).toBe("~7.8 mi");
  });

  it("the row shows miles and no bare minutes, which read as how long the job takes", () => {
    expect(rowText(BREAUX)).not.toMatch(/\d+ min|\dh \d/);
    expect(screen.getByLabelText("Approximately 7.8 mi away")).toBeTruthy();
    expect(driveLabel(17)).toBe("17 min drive");
    expect(driveLabel(121)).toBe("2h 1m drive");
    expect(driveLabel(null)).toBeNull();
  });

  it("a job with no map point says its parish, not a number that can be 37 miles off", () => {
    expect(rowText(DOGS)).toContain("Somewhere in St. Landry Parish");
    expect(document.body.textContent).not.toMatch(/~\d+ mi/);
    // Far enough that the error does not matter: a number again.
    const caddo = job("far", { location: "Shreveport, LA", parish: "Caddo", latitude: null, longitude: null });
    expect(tripLabel(caddo, jobTrip(caddo, LAFAYETTE))?.text).toMatch(/^~\d{3} mi$/);
    const nowhere = job("x", { parish: null, location: null, latitude: null, longitude: null });
    expect(jobTrip(nowhere, LAFAYETTE)).toBeNull();
  });

  it("\"Within 5 mi\" keeps that job on the list and on the map alike, and drops a measured one", () => {
    const filter: MapJobFilterInput = {
      selectedCategory: null, searchQuery: "", minBudget: "", maxBudget: "", urgentOnly: false, boostedOnly: false, expiresWithin: "",
      whenRange: null, matchAvailability: false, nearbyMiles: 5, userLoc: LAFAYETTE, earlyAccessDelayMs: 0,
    };
    const onMap = buildMapJobFilter(filter);
    // The map pins it at its ZIP's middle, a point of its own that the list never sees.
    const pin = { ...DOGS, latitude: 30.6, longitude: -92.05, area_only: true } as unknown as MapJob;
    for (const [list, map, want] of [[DOGS, pin, true], [BREAUX, BREAUX, false], [job("near"), job("near"), true]] as const) {
      expect(jobWithinRadius(list, LAFAYETTE, 5)).toBe(want);
      expect(onMap(map as unknown as MapJob)).toBe(want);
    }
  });

  it("a live boost is first however far, and still says how far", () => {
    const boosted = { ...NOLA, isBoosted: true } as EnrichedJob;
    const near = Array.from({ length: 6 }, (_, i) => job(`n${i}`));
    const s = splitFartherAway([...near, boosted, BREAUX], LAFAYETTE.lat, LAFAYETTE.lng);
    expect(s.ordered[0].id).toBe("nola");
    expect(s.ordered).toHaveLength(8);
    expect(s.fartherFrom).toBeNull();
    const row = rowText(boosted);
    expect(row).toContain("Boosted");
    expect(row).toContain("~118 mi");
  });

  it("the list and the sheet measure from the same place", () => {
    expect(viewerPoint({ status: "ready", lat: 1, lng: 2 }, { lat: 3, lng: 4 })).toEqual({ lat: 1, lng: 2 });
    expect(viewerPoint({ status: "idle" }, { lat: 3, lng: 4 })).toEqual({ lat: 3, lng: 4 });
    expect(viewerPoint(undefined, null)).toBeNull();
    for (const f of ["src/components/dashboard/BrowseTasksFeed.tsx", "src/pages/home/DashboardDialogs.tsx"]) expect(readFileSync(f, "utf8")).toContain("viewerPoint(");
  });

  it("nothing else in the app measures a job from a parish's middle", () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) { if (e !== "test") walk(p); } else if (/\.tsx?$/.test(e) && !/\.test\./.test(e)) files.push(p); } };
    walk("src");
    expect(files.length).toBeGreaterThan(300);
    const users = files.filter((f) => /import .*jobAreaPoint/.test(readFileSync(f, "utf8")));
    expect(users).toEqual(["src/lib/jobDistance.ts"]);
  });

  it("reads in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(rowText(DOGS)).toContain("En algún lugar de la parroquia de St. Landry");
    expect(driveLabel(17)).toBe("17 min en auto");
    const s = splitFartherAway([...Array.from({ length: 6 }, (_, i) => job(`n${i}`)), NOLA], LAFAYETTE.lat, LAFAYETTE.lng);
    expect(s.label).toBe("Más lejos · más de 25 mi");
  });
});
