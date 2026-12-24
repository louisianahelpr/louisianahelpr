/**
 * JOB-592: stalled-completion-reminder ran once a day, so the "+2h past the scheduled end" reminder could arrive ~26h
 * late. It now runs hourly through the Louisiana day (never at night), like expiring-jobs-push.
 * @mutate supabase/migrations/20261217110730_stalled_reminder_hourly_daytime.sql | ('stalled-completion-reminder', '46 13-23,0-2 * * *') | ('stalled-completion-reminder', '46 13 * * *')
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const DIR = "supabase/migrations";
const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
const lastSchedule = (() => {
  let s: string | undefined;
  for (const f of files) {
    const sql = readFileSync(`${DIR}/${f}`, "utf8");
    for (const m of sql.matchAll(/\('stalled-completion-reminder',\s*'([^']+)'\)/g)) s = m[1];
  }
  return s;
})();

describe("JOB-592: stalled reminders run hourly in daytime", () => {
  it("the newest schedule is hourly, 13-23 and 0-2 UTC (7:46am-8:46pm CST)", () => {
    expect(files.length).toBeGreaterThan(2443);
    expect(lastSchedule).toBe("46 13-23,0-2 * * *");
  });
  it("the function header no longer says a daily run is deliberate", () => {
    const src = readFileSync("supabase/functions/stalled-completion-reminder/index.ts", "utf8");
    expect(src).not.toMatch(/A daily run is deliberate/);
    expect(src).toMatch(/hourly through the Louisiana day/);
  });
});
