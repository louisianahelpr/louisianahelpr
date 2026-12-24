/**
 * JOB-033: JobCard took isSaved and onToggleSave and ignored both, and its comment promised a double-tap-to-save that
 * no handler implements (saving lives in the job sheet). The props are gone and the comment says what is true.
 *
 * @mutate src/components/dashboard/jobCardProps.ts | export interface JobCardProps { | export interface JobCardProps { isSaved?: boolean;
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const src = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("JobCard has no dead save props (JOB-033)", () => {
  it("neither declares nor receives isSaved / onToggleSave", () => {
    for (const f of ["src/components/dashboard/jobCardProps.ts", "src/components/dashboard/JobCard.tsx", "src/components/dashboard/SwipeableJobCard.tsx"]) {
      expect(src(f)).not.toMatch(/\bisSaved\b|\bonToggleSave\b/);
    }
  });
  it("does not promise a double-tap save", () => {
    expect(src("src/components/dashboard/JobCard.tsx")).not.toMatch(/double-tap/i);
  });
});
