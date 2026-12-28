// Board 6 (Explore · Jobs · Browse): the "Farther away" divider.
// (The hero card's picture band went with the quiet rows, owner 12-21: src/test/quietJobRows1221.test.tsx.) (Its category-group chip row was removed by the owner
// 2026-10-21: categories live only in the filter sheet; src/test/browseCategoryGroups.test.tsx.)
// @mutate src/pages/home/fartherAwaySplit.ts | if (trip && !tripWithin(trip, NEARBY_MILES)) far.push({ job, trip }); | if (trip && !tripWithin(trip, NEARBY_MILES * 100)) far.push({ job, trip });
// Quiet near you (owner 2026-10-21):
// @mutate src/pages/home/fartherAwaySplit.ts |   if (near.length < QUIET_NEAR_MIN) { |   if (near.length < 0) {
// @mutate src/pages/home/fartherAwaySplit.ts | .sort((a, b) => a.trip.miles - b.trip.miles); | ;
// @mutate src/components/dashboard/BrowseTasksFeed.tsx |                 splitFarther={filters.sortBy === "smart" && filters.nearbyMiles === null} |                 splitFarther={filters.sortBy === "smart"}
// @mutate src/components/dashboard/MainFeedSection.tsx | {quietLine()} | {null}
import { describe, expect, it } from "vitest";
import { NEARBY_MILES, QUIET_MAX_MILES, QUIET_NEAR_MIN, quietLine, splitFartherAway } from "@/pages/home/fartherAwaySplit";
import { PARISH_CENTROIDS } from "@/lib/parishCentroids";
import { haversineMiles, tripMiles } from "@/lib/geo";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

// The viewer stands on Lafayette parish's centroid.
const LAF = { lat: 30.2241, lng: -92.0198 };
// Each job stands on its parish's middle, as its own published point (a job with no point is jobDistanceOneRule1227's).
const job = (id: string, parish: string | null) => ({ id, parish, location: null, latitude: parish ? PARISH_CENTROIDS[parish].lat : null, longitude: parish ? PARISH_CENTROIDS[parish].lng : null });

describe("board 6: Farther away divider", () => {
  it("puts jobs beyond 25 mi after a divider whose range comes from the real distances", () => {
    const jobs = [job("far1", "Caddo"), job("near1", "Lafayette"), job("near2", "Lafayette"), job("unknown", null)];
    const s = splitFartherAway(jobs, LAF.lat, LAF.lng);
    expect(s.ordered.map((j) => j.id)).toEqual(["near1", "near2", "unknown", "far1"]);
    expect(s.fartherFrom).toBe(3);
    // Caddo is ~180 mi from Lafayette: over 100, so the label names no made-up top end.
    expect(s.label).toBe(`Farther away · over ${NEARBY_MILES} mi`);
  });

  it("names the top of the range when it is close ('Farther away · 25–N mi')", () => {
    const s = splitFartherAway([job("a", "Lafayette"), job("b", "East Baton Rouge")], LAF.lat, LAF.lng);
    expect(s.label).toMatch(/^Farther away · 25–\d+ mi$/);
    expect(s.ordered.map((j) => j.id)).toEqual(["a", "b"]);
  });

  it("never loses or invents a job, and draws no divider without a location or a near/far mix", () => {
    const jobs = [job("x", "Caddo"), job("y", "Lafayette")];
    expect(splitFartherAway(jobs, null, null)).toEqual({ ordered: jobs, fartherFrom: null, label: null, quietFrom: null });
    expect(splitFartherAway([job("x", "Caddo")], LAF.lat, LAF.lng).fartherFrom).toBeNull();
    const many = Array.from({ length: 30 }, (_, i) => job(`j${i}`, i % 2 ? "Caddo" : "Lafayette"));
    const out = splitFartherAway(many, LAF.lat, LAF.lng).ordered.map((j) => j.id).sort();
    expect(out).toEqual(many.map((j) => j.id).sort());
    expect(out.length).toBeGreaterThan(20);
  });
});

describe("quiet near you: farther jobs up to 50 mi, nearest first (owner 2026-10-21)", () => {
  // Parishes by their real centroid distance from the viewer (Lafayette's centroid), measured, not assumed.
  const milesTo = (p: string) => tripMiles(haversineMiles(LAF.lat, LAF.lng, PARISH_CENTROIDS[p].lat, PARISH_CENTROIDS[p].lng))!;
  const parishes = Object.keys(PARISH_CENTROIDS);
  const band = parishes.filter((p) => milesTo(p) > NEARBY_MILES && milesTo(p) <= QUIET_MAX_MILES).sort((a, b) => milesTo(a) - milesTo(b));
  const beyond = parishes.filter((p) => milesTo(p) > QUIET_MAX_MILES + 10);
  const near = (n: number) => Array.from({ length: n }, (_, i) => job(`near${i}`, "Lafayette"));

  it("has real parishes in the 25-50 mi band to test with", () => {
    expect(band.length).toBeGreaterThan(2);
    expect(beyond.length).toBeGreaterThan(2);
  });

  it("fewer than 5 near: the 25-50 mi jobs come right after them, nearest first; beyond 50 keeps the divider", () => {
    const farthest = band[band.length - 1], closest = band[0];
    const jobs = [job("far-beyond", beyond[0]), job("b-far", farthest), ...near(QUIET_NEAR_MIN - 1), job("b-close", closest)];
    const s = splitFartherAway(jobs, LAF.lat, LAF.lng);
    expect(s.quietFrom).toBe(QUIET_NEAR_MIN - 1);
    expect(s.ordered.slice(s.quietFrom!).map((j) => j.id)).toEqual(["b-close", "b-far", "far-beyond"]);
    expect(s.fartherFrom).toBe(s.quietFrom! + 2);
    expect(s.label).toMatch(/^Farther away · (50–\d+|over 50) mi$/);
    // Nothing hidden, nothing invented.
    expect(s.ordered.map((j) => j.id).sort()).toEqual(jobs.map((j) => j.id).sort());
    expect(quietLine()).toBe("Showing jobs farther out while it's quiet near you");
  });

  it("5 or more near: no quiet band (the plain divider as before)", () => {
    const s = splitFartherAway([...near(QUIET_NEAR_MIN), job("b", band[0])], LAF.lat, LAF.lng);
    expect(s.quietFrom).toBeNull();
    expect(s.fartherFrom).toBe(QUIET_NEAR_MIN);
  });

  it("a distance filter the member set is never widened: the feed only splits with no radius and the default order", () => {
    const feed = blankComments(readFileSync(resolve(__dirname, "../components/dashboard/BrowseTasksFeed.tsx"), "utf8"));
    expect(feed).toMatch(/splitFarther=\{filters\.sortBy === "smart" && filters\.nearbyMiles === null\}/);
    const section = blankComments(readFileSync(resolve(__dirname, "../components/dashboard/MainFeedSection.tsx"), "utf8"));
    expect(section).toMatch(/\{quietLine\(\)\}/);
    // JFI-05: nothing is printed over a row; the row gives its own town and miles.
    expect(section).not.toMatch(/AwayLabel|mi away/);
  });
});
