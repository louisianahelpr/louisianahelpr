/*
 * GUARD: backfill-job-geocode finishes inside the time pg_net gives it.
 *
 * THE BUG (ops ledger 13662001, measured 2026-10-02): error_logs at 00:30:00Z
 * "Timeout of 90000 ms reached ... 89960 ms"; the 04:17Z run took 88,731ms.
 * The run did up to 30 serial Nominatim lookups with no per-lookup timeout
 * and no run budget, 1,100ms apart (see supabase/functions/backfill-job-geocode/budget.ts).
 *
 * The timeout is read from the migration that last scheduled the cron, so
 * lowering it there turns this red too.
 *
 * @mutate supabase/functions/backfill-job-geocode/index.ts | signal: AbortSignal.timeout(NOMINATIM_ATTEMPT_MS), | cache: "no-store",
 * @mutate supabase/functions/backfill-job-geocode/index.ts | if (!mayStartLookup(startedAt, Date.now())) break; | if (false) break;
 * @mutate supabase/functions/backfill-job-geocode/budget.ts | export const RUN_BUDGET_MS = 60_000; | export const RUN_BUDGET_MS = 80_000;
 * @mutate supabase/functions/backfill-job-geocode/budget.ts |   return now - startedAt < RUN_BUDGET_MS; |   return true;
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { httpCronJobs } from "@/test/helpers/cronHttpJobs";
import { blankComments } from "@/test/helpers/blankNonCode";
import {
  jobsForThisRun,
  mayStartLookup,
  NOMINATIM_ATTEMPT_MS,
  RUN_BUDGET_MS,
  worstCaseRunMs,
} from "../../supabase/functions/backfill-job-geocode/budget";
import { readdirSync } from "./helpers/trackedFiles";

const ROOT = join(__dirname, "..", "..");
const FN_DIR = join(ROOT, "supabase", "functions", "backfill-job-geocode");

function pgNetTimeoutMs(): number {
  const dir = join(ROOT, "supabase", "migrations");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((file) => ({ file, sql: readFileSync(join(dir, file), "utf8") }));
  const jobs = [...httpCronJobs(files).values()].filter((c) => c.args.includes("functions/v1/backfill-job-geocode"));
  // Inventory floor: exactly one live HTTP cron calls this function.
  expect(jobs.length).toBe(1);
  const ms = /timeout_milliseconds\s*:=\s*(\d+)/.exec(jobs[0].args)?.[1];
  expect(ms, `no timeout_milliseconds in ${jobs[0].file}`).toBeDefined();
  return Number(ms);
}

/**
 * BDQ-10: 117 test jobs with made-up addresses took every turn (prod, 2026-12-28), so a real job would have waited about
 * a day to reach the map.
 *
 * @mutate supabase/functions/backfill-job-geocode/index.ts |       .eq("is_seed", false)\n |
 * @mutate supabase/functions/backfill-job-geocode/budget.ts |     .filter((j) => full \|\| due.has(j) \|\| now - Date.parse(j.created_at) < NEW_JOB_MS)\n |
 * @mutate supabase/functions/backfill-job-geocode/budget.ts | full \|\| due.has(j) \|\| now | full \|\| now
 * @mutate supabase/functions/backfill-job-geocode/budget.ts | Number(due.has(b)) - Number(due.has(a)) \|\| | 
 * @mutate supabase/functions/backfill-job-geocode/index.ts | created_at, date_needed, start_time") | created_at")
 * @mutate supabase/functions/backfill-job-geocode/budget.ts | Date.parse(b.created_at) - Date.parse(a.created_at) | Date.parse(a.created_at) - Date.parse(b.created_at)
 */
describe("a new real job is looked up first", () => {
  const at = (iso: string) => Date.parse(iso);
  const job = (id: string, created_at: string) => ({ id, created_at });
  const jobs = [job("old", "2026-12-01T00:00:00Z"), job("new", "2026-12-28T11:50:00Z"), job("today", "2026-12-28T02:00:00Z")];

  it("newest first, and an old one only on the 4-hourly run", () => {
    expect(jobsForThisRun(jobs, at("2026-12-28T12:46:00Z")).map((j) => j.id)).toEqual(["new", "today"]);
    expect(jobsForThisRun(jobs, at("2026-12-28T13:16:00Z")).map((j) => j.id)).toEqual(["new", "today"]);
    expect(jobsForThisRun(jobs, at("2026-12-28T12:16:00Z")).map((j) => j.id)).toEqual(["new", "today", "old"]);
  });

  it("a job posted long ago that is due within 24 hours is looked up on every run, before the others", () => {
    const due = (id: string, date_needed: string | null, start_time: string | null) => ({ ...job(id, "2026-12-01T00:00:00Z"), date_needed, start_time });
    const waiting = [
      job("new", "2026-12-28T11:50:00Z"),
      due("in-23h", "2026-12-29", "05:46:00"), due("in-25h", "2026-12-29", "07:46:00"), due("tomorrow-no-time", "2026-12-29", null),
      due("began-this-morning", "2026-12-28", "06:00:00"), due("last-week", "2026-12-21", "09:00:00"), due("no-date", null, null),
    ];
    // 12:46 UTC is 6:46 AM in Louisiana.
    expect(jobsForThisRun(waiting, at("2026-12-28T12:46:00Z")).map((j) => j.id)).toEqual(["in-23h", "tomorrow-no-time", "began-this-morning", "new"]);
  });

  it("test jobs are never in the queue, and the read is newest first", () => {
    const src = blankComments(readFileSync(join(FN_DIR, "index.ts"), "utf8"));
    const read = src.slice(src.indexOf('.from("jobs")'), src.indexOf(".limit(CANDIDATE_POOL_SIZE)"));
    expect(read).toContain("date_needed, start_time");
    expect(read).toContain('.eq("is_seed", false)');
    expect(read).toContain('.order("created_at", { ascending: false })');
  });
});

describe("backfill-job-geocode fits pg_net's timeout", () => {
  const src = blankComments(readFileSync(join(FN_DIR, "index.ts"), "utf8"));

  it("the worst-case run ends before pg_net gives up", () => {
    const timeout = pgNetTimeoutMs();
    expect(timeout).toBeGreaterThan(0);
    expect(worstCaseRunMs()).toBeLessThan(timeout);
  });

  it("every Nominatim lookup carries the per-lookup timeout", () => {
    const fetches = [...src.matchAll(/\bfetch\(/g)].length;
    expect(fetches).toBeGreaterThan(0);
    expect([...src.matchAll(/signal:\s*AbortSignal\.timeout\(NOMINATIM_ATTEMPT_MS\)/g)].length).toBe(fetches);
    expect(NOMINATIM_ATTEMPT_MS).toBeGreaterThan(0);
  });

  it("the batch loop stops at the run budget", () => {
    expect(src).toMatch(/for \(let i = 0; i < batch\.length; i\+\+\) \{\s*if \(!mayStartLookup\(startedAt, Date\.now\(\)\)\) break;/);
    expect(src).toMatch(/const startedAt = Date\.now\(\);\s*try \{/);
    expect(mayStartLookup(0, RUN_BUDGET_MS - 1)).toBe(true);
    expect(mayStartLookup(0, RUN_BUDGET_MS)).toBe(false);
  });
});
