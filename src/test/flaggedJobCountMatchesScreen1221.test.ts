/**
 * JOB-582: the Jobs number in the admin rail is counted by admin_flagged_job_count, and the Flagged tab by detectFlags.
 * One rule in two languages, so this holds the parts that can drift: the words, the budget cap, the live statuses.
 *
 * @mutate src/components/admin/adminJobs/adminJobsHelpers.ts | "off platform", |
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { describe, it, expect } from "vitest";
import { FLAG_LIVE_STATUSES } from "@/components/admin/adminJobs/adminJobsHelpers";
import { MAX_JOB_BUDGET_DOLLARS } from "../../supabase/functions/_shared/jobBudgetLimits";

const DIR = "supabase/migrations/";
const newest = readdirSync(DIR).sort().map((f) => DIR + f)
  .filter((f) => /FUNCTION public\.admin_flagged_job_count/.test(readFileSync(f, "utf8"))).slice(-1)[0]!;
const sql = readFileSync(newest, "utf8");
const helpers = readFileSync("src/components/admin/adminJobs/adminJobsHelpers.ts", "utf8");

describe("the flagged count on the server matches the Flagged tab", () => {
  it("looks for the same payment words", () => {
    const list = helpers.match(/const spamWords = \[([^\]]+)\]/)![1];
    const words = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(words.length).toBeGreaterThan(10);
    expect(sql.match(/f\.words ~ '(cashapp[^']+)'/)![1].split("|").sort()).toEqual([...words].sort());
  });
  it("uses the same budget cap and the same live statuses", () => {
    expect(sql).toContain(`f.budget > ${MAX_JOB_BUDGET_DOLLARS}`);
    const statuses = [...sql.match(/j\.status::text IN \(([^)]+)\)/)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(statuses.sort()).toEqual([...FLAG_LIVE_STATUSES].sort());
  });
});
