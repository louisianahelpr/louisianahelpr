/**
 * Owner 2026-12-30 (question 32, audit MNO-09): the "someone backed out, tap Got it" reminder is quiet from 9 PM to 8 AM in
 * Louisiana unless the job starts before 9 AM, and goes on after 8 AM. Before, it repeated every 2 hours all night.
 *
 * The behaviour is proven by src/test/pglite/backoutReminderQuietAtNight.pglite.mjs (the old definition: 18 FAIL; 7 plants
 * each red). This pins the newest definition to it, and that the FIRST notice is never held for the morning.
 *
 * @mutate supabase/migrations/20261230155754_backout_reminder_quiet_at_night.sql |        AND (NOT v_night OR |        AND (true OR
 * @mutate supabase/migrations/20261230155754_backout_reminder_quiet_at_night.sql | OR v_local::time < '08:00'::time; | OR v_local::time < '05:00'::time;
 * @mutate supabase/migrations/20261230155754_backout_reminder_quiet_at_night.sql | (j.start_time IS NOT NULL AND j.date_needed + j.start_time < v_early_until) | (j.date_needed + COALESCE(j.start_time, '00:00'::time) < v_early_until)
 */
import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const defs = effectiveDefs(join(process.cwd(), "supabase", "migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");

describe("the back-out reminder is quiet at night", () => {
  const sweep = body("sweep_backout_notice_reminders");

  it("night is 9 PM to 8 AM on the Louisiana clock", () => {
    expect(defs.size).toBeGreaterThan(100);
    expect(sweep).toContain("v_local timestamp := now() AT TIME ZONE 'America/Chicago';");
    expect(sweep).toContain("v_night boolean := v_local::time >= '21:00'::time OR v_local::time < '08:00'::time;");
    expect(sweep).toContain("v_early_until timestamp := (v_local + interval '3 hours')::date + '09:00'::time;");
  });

  it("only a job with a start time before 9 AM is told at night", () => {
    expect(sweep).toContain("AND (NOT v_night OR (j.start_time IS NOT NULL AND j.date_needed + j.start_time < v_early_until))");
  });

  it("the first notice of a back-out still goes at once, day or night", () => {
    const first = body("record_backout_notice");
    expect(first).toContain("INSERT INTO public.backout_notices");
    expect(first).not.toMatch(/v_night|'21:00'/);
  });
});
