/**
 * JOB-034: the daily job-match roundup email said "near you" and "yesterday" for a count that is neither (the alerts
 * go statewide; the count is everything since the last email). The newest send_job_match_roundups says
 * "N more new jobs were posted since our last email." and links to Browse.
 *
 * @mutate supabase/migrations/20261217110230_job_match_roundup_says_since_last_email.sql | ' more new jobs were posted since our last email.' | ' more new jobs near you were posted yesterday.'
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const DIR = resolve(__dirname, "../../supabase/migrations");
const newestBody = (fn: string) => {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
  const f = files.filter((x) => readFileSync(resolve(DIR, x), "utf8").includes(`FUNCTION public.${fn}(`)).pop()!;
  const sql = readFileSync(resolve(DIR, f), "utf8");
  const st = sql.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
  return sql.slice(st, sql.indexOf("$fn$;", st));
};

describe("the job-match roundup email (JOB-034)", () => {
  it("never says near you or yesterday", () => {
    const b = newestBody("send_job_match_roundups");
    expect(b).not.toMatch(/near you|yesterday/);
    expect(b).toContain("' more new jobs were posted since our last email.'");
    expect(b).toContain("'1 more new job was posted since our last email.'");
    expect(b).toContain("'link', '/jobs?tab=browse'");
    expect(b).toContain("'roundup', true");
  });
});
