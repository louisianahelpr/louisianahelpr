/**
 * JOB-045 (audit 12-03): a typed crew size of 1, 50 or -3 posted and was charged per share. A crew is 2 to 10 Helprs,
 * each paid at least $10 (owner Q18 A). Layers: the field (GroupJobCard: digits only, clamp on blur), the Review check
 * (useJobSubmit.handleReview -> crewSizeProblem), the insert payload (buildJobInsertPayload -> clampCrewSize), and the
 * database (jobs_helpers_needed_range, jobs_crew_share_floor; real Postgres: src/test/pglite/crewSizeAndShareFloor.pglite.mjs).
 *
 * @mutate src/lib/groupJobs.ts |   return Math.min(CREW_MAX_HELPRS, Math.max(CREW_MIN_HELPRS, n)); |   return n;
 * @mutate src/lib/groupJobs.ts |   if (Number.isFinite(budget) && budget > 0 && budget < CREW_MIN_SHARE_DOLLARS * n) { |   if (false) {
 * @mutate src/pages/post-job/jobSubmitHelpers.ts | isGroupJob ? clampCrewSize(helpersNeeded) : 1, | isGroupJob ? parseInt(helpersNeeded) \|\| 2 : 1,
 * @mutate src/pages/post-job/useJobSubmit.ts |       if (crewIssue) { toast.error(crewIssue); scrollToField("helpers-needed"); return; } |
 * @mutate supabase/migrations/20261215232357_crew_size_and_per_helpr_floor.sql |              OR budget >= 10 * helpers_needed); |              OR budget >= 0);
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { clampCrewSize, crewSizeProblem } from "@/lib/groupJobs";

const root = resolve(__dirname, "../..");
const code = (p: string) => blankComments(readFileSync(resolve(root, p), "utf8"));

describe("a crew is 2 to 10 Helprs, each paid at least $10 (JOB-045)", () => {
  it("the typed value is clamped, never sent as typed", () => {
    expect(clampCrewSize("1")).toBe(2);
    expect(clampCrewSize("50")).toBe(10);
    expect(clampCrewSize("-3")).toBe(3);
    expect(clampCrewSize("")).toBe(2);
    expect(clampCrewSize("4")).toBe(4);
  });
  it("Review refuses a size out of range or a share under $10", () => {
    expect(crewSizeProblem("1", 100)).toMatch(/2 to 10 Helprs/);
    expect(crewSizeProblem("50", 1000)).toMatch(/2 to 10 Helprs/);
    expect(crewSizeProblem("-3", 100)).toMatch(/2 to 10 Helprs/);
    expect(crewSizeProblem("5", 10)).toMatch(/at least \$50/);
    expect(crewSizeProblem("2", 20)).toBeNull();
    expect(crewSizeProblem("10", 100)).toBeNull();
  });
  it("the field, Review and the payload use them", () => {
    const card = code("src/components/postjob/GroupJobCard.tsx");
    expect(card).toMatch(/onBlur=\{\(\) => setHelpersNeeded\(String\(clampCrewSize\(helpersNeeded\)\)\)\}/);
    expect(card).toContain('id="helpers-needed"');
    expect(code("src/pages/post-job/useJobSubmit.ts")).toMatch(/crewSizeProblem\(helpersNeeded, parseFloat\(budget\)\)[\s\S]{0,120}scrollToField\("helpers-needed"\); return;/);
    expect(code("src/pages/post-job/jobSubmitHelpers.ts")).toMatch(/helpers_needed: GROUP_JOBS_ENABLED && isGroupJob \? clampCrewSize\(helpersNeeded\) : 1/);
  });
  it("the database holds the same two rules", () => {
    const sql = blankSqlComments(readFileSync(resolve(root, "supabase/migrations/20261215232357_crew_size_and_per_helpr_floor.sql"), "utf8"));
    const range = [...sql.matchAll(/ADD CONSTRAINT jobs_helpers_needed_range\s+CHECK \(helpers_needed IS NULL OR \(helpers_needed BETWEEN 1 AND 10\s+AND \(is_group_job IS NOT TRUE OR helpers_needed >= 2\)\)\)/g)];
    const floor = [...sql.matchAll(/ADD CONSTRAINT jobs_crew_share_floor\s+CHECK \(is_group_job IS NOT TRUE OR budget IS NULL OR helpers_needed IS NULL\s+OR budget >= 10 \* helpers_needed\)/g)];
    expect(range.length).toBe(2);
    expect(floor.length).toBe(2);
  });
});
