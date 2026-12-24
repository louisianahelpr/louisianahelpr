// @mutate src/lib/groupJobs.ts | are ON for everyone | are WITHDRAWN for everyone
// JOB-528 (audit 1216): src/lib/groupJobs.ts opened with "Group jobs are WITHDRAWN", "(d) REVIEWS → NOT FIXED" and
// "nothing calls them yet" while GROUP_JOBS_ENABLED = true. The header states the current picture now.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GROUP_JOBS_ENABLED } from "@/lib/groupJobs";

const src = readFileSync(resolve(__dirname, "../lib/groupJobs.ts"), "utf8");

describe("groupJobs.ts header matches the flag (JOB-528)", () => {
  it("says crews are on, never withdrawn / not fixed / uncalled, while the flag is on", () => {
    expect(GROUP_JOBS_ENABLED).toBe(true);
    expect(src).toMatch(/ON for everyone/);
    expect(src).not.toMatch(/are WITHDRAWN|NOT FIXED|nothing calls them yet/);
  });
  it("its guard links point at files that exist", () => {
    const links = [...src.matchAll(/src\/test\/[\w/.]+\.test\.ts/g)];
    expect(links.length).toBeGreaterThan(2);
    for (const m of links) {
      expect(() => readFileSync(resolve(__dirname, "../..", m[0]))).not.toThrow();
    }
  });
});
