/**
 * JOB-484: auto-resolve-disputes runs hourly, so stuck settlements reach an admin within about an hour (its own
 * STUCK_SPLIT_MINUTES) and the 72-hour clock escalates on time. The newest schedule for the job wins.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const DIR = resolve(__dirname, "../../supabase/migrations");

describe("JOB-484 auto-resolve-disputes cadence", () => {
  it("the newest migration that schedules it runs it every hour", () => {
    let newest: { file: string; schedule: string } | null = null;
    for (const f of readdirSync(DIR).filter((x) => x.endsWith(".sql")).sort()) {
      const sql = readFileSync(resolve(DIR, f), "utf8");
      if (!sql.includes("auto-resolve-disputes")) continue;
      const m =
        sql.match(/\('auto-resolve-disputes',\s*'([^']+)'\)/) ??
        (sql.includes("jobname = 'auto-resolve-disputes'") ? sql.match(/cron\.alter_job\(job_id := v_jobid, schedule := '([^']+)'\)/) : null);
      if (m) newest = { file: f, schedule: m[1] };
    }
    expect(newest?.schedule, newest?.file).toBe("53 * * * *");
    const src = readFileSync(resolve(__dirname, "../../supabase/functions/auto-resolve-disputes/index.ts"), "utf8");
    expect(src).toContain("const REMINDER_WINDOW_HOURS = 24;");
  });
});
