/**
 * Audit 2026-12-01 Medium #75: the Helpr's Wrapped showed "180 neighbors helped" next to "1 person worked with". The 180 is
 * stats.jobsCompleted, a count of JOBS (all 180 were for one poster), so the tile and the share line now say jobs.
 * The people count stays on its own tile ("people worked with", from distinct customer ids).
 *
 * @mutate src/pages/profile/HelprWrapped.tsx |         label: jobsDone === 1 ? wordInLang("jt.wrapped.jobDone", "job done") : wordInLang("jt.wrapped.jobsDone", "jobs done"), |         label: jobsDone === 1 ? "neighbor helped" : "neighbors helped",
 * @mutate src/pages/profile/HelprWrapped.tsx |     if (helped > 0) parts.push(helped === 1 ? wordInLang("jt.wrapped.finishedOne", "finished 1 job") : wordInLang("jt.wrapped.finishedMany", `finished ${helped} jobs`, { n: helped })); |     if (helped > 0) parts.push(`helped ${helped} neighbor${helped !== 1 ? "s" : ""}`);
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const src = blankComments(readFileSync(resolve(__dirname, "..", "pages/profile/HelprWrapped.tsx"), "utf8"));

describe("audit 12-1 #75: Wrapped counts jobs as jobs", () => {
  it("the jobsCompleted tile is labelled as jobs, not neighbors", () => {
    const tile = /value: String\(jobsDone\),\s*label: ([^\n]+)/.exec(src)?.[1] ?? "";
    expect(tile).not.toBe("");
    expect(tile).toContain('"jobs done"');
    expect(tile).not.toMatch(/neighbor/);
  });

  it("the share line does not turn a job count into a neighbor count", () => {
    const line = /if \(helped > 0\) parts\.push\(([^\n]+)\);/.exec(src)?.[1] ?? "";
    expect(line).not.toBe("");
    expect(line).not.toMatch(/neighbor/);
    expect(line).toMatch(/job/);
  });

  it("the people count keeps its own tile", () => {
    expect(src).toMatch(/stats\.uniquePeople === 1 \? wordInLang\("[^"]+", "person worked with"\) : wordInLang\("[^"]+", "people worked with"\)/);
  });
});
