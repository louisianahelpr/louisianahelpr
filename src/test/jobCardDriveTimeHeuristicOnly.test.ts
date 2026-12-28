// @mutate src/components/dashboard/JobCard.tsx | import { isCommutableDistance } from "@/lib/geo"; | import { isCommutableDistance } from "@/lib/geo"; import { useDrivingTime } from "@/hooks/useDrivingTime";
/**
 * JOB-022: 25 feed cards never load MapKit or ask for a route each. JFI-20 (12-27) went further: the card shows no drive
 * time at all (its guess disagreed with the sheet's real route); the job detail keeps the real one.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("JobCard's drive time (JOB-022, JFI-20)", () => {
  it("the card asks for none; the job detail keeps the real route", () => {
    const card = readFileSync(resolve(__dirname, "../components/dashboard/JobCard.tsx"), "utf8");
    expect(card).toContain("jobTrip(");
    expect(card).not.toContain("useDrivingTime");
    const detail = readFileSync(resolve(__dirname, "../components/dashboard/jobDetailDialog/useJobDetailData.ts"), "utf8");
    expect(detail).toContain("useDrivingTime(");
    expect(detail).not.toMatch(/precise: false/);
  });
});
