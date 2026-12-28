/**
 * A finished job an admin refunds in full stays 'completed' with its payment 'refunded' (2026-12-27), so a sum of money
 * over completed jobs alone counts money that went back. The server's two sums of our fees over jobs must leave it out.
 *
 * @mutate supabase/migrations/20261228052849_refunded_jobs_bring_in_no_fee.sql |        WHERE j.status = 'completed' AND j.payment_status IS DISTINCT FROM 'refunded' AND j.updated_at |        WHERE j.status = 'completed' AND j.updated_at
 * @mutate supabase/migrations/20261228052849_refunded_jobs_bring_in_no_fee.sql | WHEN j.status = 'completed' AND j.payment_status IS DISTINCT FROM 'refunded' AND | WHEN j.status = 'completed' AND
 * @mutate src/components/admin/adminAnalytics/adminAnalyticsHelpers.ts | if (j.status === "completed" && j.payment_status !== "refunded") { | if (j.status === "completed") {
 * @mutate src/lib/posterJobCost.ts | if (job.payment_status === "refunded" \|\| | if (
 * @mutate src/pages/profile/workRecord/fetchWorkRecord.ts | earnedDollarsWithLedger(completedJobs.filter(isEarnedJob), | earnedDollarsWithLedger(completedJobs,
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { newestFunction } from "./helpers/parityReaders";
import { blankComments } from "./helpers/blankNonCode";
import { posterKeptPaidDollars } from "@/lib/posterJobCost";

/** Each statement-level piece of a function that adds up jobs' fees over completed jobs. */
const feeSums = (name: string) =>
  newestFunction(name).body.split(/\n\s*\n|\),\n/).flatMap((part) =>
    [...part.matchAll(/sum\((?:(?!\bsum\()[\s\S])*?platform_fee_amount[\s\S]*?status = 'completed'[^\n]*|SUM\(CASE WHEN j\.status = 'completed'[^\n]*platform_fee_amount[^\n]*/gi)].map((m) => m[0]));

describe("a refunded job brings in no money", () => {
  it.each(["owner_daily_summary_stats", "get_parish_activity"])("%s leaves it out of its fee sum", (name) => {
    const sums = feeSums(name);
    expect(sums.length).toBeGreaterThan(0);
    for (const s of sums) expect(s).toContain("payment_status IS DISTINCT FROM 'refunded'");
  });

  it("the admin's revenue by category leaves it out", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../components/admin/adminAnalytics/adminAnalyticsHelpers.ts"), "utf8"));
    expect(src).toMatch(/if \(j\.status === "completed" && j\.payment_status !== "refunded"\) \{\s*categoryRevenueMap/);
  });

  it.each([
    ["src/pages/profile/workRecord/fetchWorkRecord.ts", "earnedDollarsWithLedger(completedJobs.filter(isEarnedJob),"],
    ["src/pages/profile/wrapped/fetchWrappedStats.ts", "earnedDollarsWithLedger(completed.filter(isEarnedJob),"],
    ["src/components/analytics/EarningsFeePanel.tsx", 'finished.filter((j) => isEarnedJob({ status: "completed", payment_status: j.payment_status }))'],
    ["src/components/profile/schedule/ScheduleCard.tsx", '!isPosted && completedAndRefunded(job) ? "0"'],
    ["src/pages/jobs/AppliedJobCard.tsx", '|| completedAndRefunded(job) ? { moneyVoid: wordInLang("jw.notPaid", "Not paid") }'],
  ])("%s never shows it as the Helpr's pay", (file, rule) => {
    expect(blankComments(readFileSync(resolve(__dirname, "../..", file), "utf8"))).toContain(rule);
  });

  it("a poster's records show it as not paid for", () => {
    expect(posterKeptPaidDollars({ budget: 50, payment_status: "refunded" })).toBe(0);
    expect(posterKeptPaidDollars({ budget: 50, payment_status: "released" })).toBe(50);
  });
});
