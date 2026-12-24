// @mutate src/components/dashboard/JobCard.tsx | { precise: false }, |
/** JOB-022: the feed card asks useDrivingTime for the heuristic only, so 25 cards never load MapKit or route. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("JobCard's drive time (JOB-022)", () => {
  it("passes precise: false; the job detail keeps the real route", () => {
    const card = readFileSync(resolve(__dirname, "../components/dashboard/JobCard.tsx"), "utf8");
    expect(card).toMatch(/useDrivingTime\([\s\S]*?\{ precise: false \},?\s*\)/);
    const detail = readFileSync(resolve(__dirname, "../components/dashboard/jobDetailDialog/useJobDetailData.ts"), "utf8");
    expect(detail).not.toMatch(/precise: false/);
  });
});
