/**
 * JOB-043: the landing's live jobs named "East Baton Rouge Parish" while Browse names the same job "Baton Rouge".
 * The town leads; the parish only when there is no town. The landing read selects `location` for it.
 * @mutate src/components/landing/LiveJobsSection.tsx | return getCity(j.location ?? "") \|\| (j.parish | return (j.parish
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { liveJobPlace } from "@/components/landing/LiveJobsSection";

describe("landing live jobs name the town (JOB-043)", () => {
  it("town first, parish as the fallback", () => {
    expect(liveJobPlace({ location: "Baton Rouge, LA", parish: "East Baton Rouge" })).toBe("Baton Rouge");
    expect(liveJobPlace({ location: null, parish: "East Baton Rouge" })).toBe("East Baton Rouge Parish");
    expect(liveJobPlace({ location: "", parish: null })).toBeNull();
  });
  it("the landing read asks for location", () => {
    const src = readFileSync(resolve(__dirname, "../components/landing/LiveJobsSection.tsx"), "utf8");
    expect(src).toMatch(/LIVE_JOBS_SELECT =\s*"[^"]*\blocation\b/);
  });
});
