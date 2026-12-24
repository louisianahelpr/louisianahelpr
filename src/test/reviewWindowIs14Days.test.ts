/**
 * JOB-372 (audit 12-21): a job review can be left for 14 days after the job is finished, and a first review stays
 * hidden for the same 14 days. With a longer window a person could read the review about them and then write a "blind"
 * one. The number lives in SQL (the reviews INSERT policy, can_review_job) and in three app mirrors: all say 14.
 *
 * @mutate src/lib/reviewWindow.ts | REVIEW_WINDOW_DAYS = 14; | REVIEW_WINDOW_DAYS = 30;
 * @mutate src/components/messages/threadAgeOut.ts | REVIEW_WINDOW_DAYS = 14; | REVIEW_WINDOW_DAYS = 30;
 * @mutate supabase/migrations/20261222070103_review_window_14_days.sql | j.updated_at) > now() - interval '14 days'\n  )\n); | j.updated_at) > now() - interval '30 days'\n  )\n);
 * @mutate supabase/migrations/20261222070103_review_window_14_days.sql | j.updated_at) > now() - interval '14 days'\n      AND NOT EXISTS | j.updated_at) > now() - interval '30 days'\n      AND NOT EXISTS
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readdirSync } from "./helpers/trackedFiles";
import { blankSqlComments } from "./helpers/blankNonCode";
import { REVIEW_WINDOW_DAYS } from "@/lib/reviewWindow";
import * as age from "@/components/messages/threadAgeOut";

const ROOT = join(__dirname, "..", "..");
const MIGRATIONS = join(ROOT, "supabase", "migrations");

/** The days in the newest statement that starts with `head`, up to `end`. */
function newestDays(head: RegExp, end: string): string[] {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort().reverse();
  expect(files.length).toBeGreaterThan(2000);
  for (const f of files) {
    const sql = blankSqlComments(readFileSync(join(MIGRATIONS, f), "utf8"));
    const at = sql.search(head);
    if (at < 0) continue;
    const from = sql.indexOf("interval", at);
    return [...sql.slice(at, sql.indexOf(end, from)).matchAll(/interval '(\d+) days'/g)].map((m) => m[1]);
  }
  throw new Error(`nothing in the migrations matches ${head}`);
}

describe("job reviews close 14 days after the job, the same 14 the first one is hidden for", () => {
  it("the app mirrors", () => {
    expect(REVIEW_WINDOW_DAYS).toBe(14);
    expect(age.REVIEW_WINDOW_DAYS).toBe(REVIEW_WINDOW_DAYS);
    expect(age.REVIEW_BLIND_HOLD_DAYS).toBe(REVIEW_WINDOW_DAYS);
    expect(readFileSync(join(ROOT, "supabase/functions/_shared/reviewNagCopy.ts"), "utf8")).toContain("REVIEW_WINDOW_DAYS = 14;");
  });

  it("the INSERT policy and can_review_job", () => {
    expect(newestDays(/CREATE POLICY "Users can create reviews for eligible jobs"/, ";")).toEqual(["14"]);
    expect(newestDays(/CREATE OR REPLACE FUNCTION public\.can_review_job\(/, ";")).toEqual(["14"]);
  });
});
