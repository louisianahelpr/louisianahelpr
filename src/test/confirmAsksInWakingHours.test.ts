/**
 * JOB-623: the "Confirm you'll be there" asks keep to 7 AM to 9 PM Central. They went every 3 hours around the clock,
 * so a Helpr booked for 9 AM was woken at midnight and 3 AM. The behaviour (same number of asks, the last one inside
 * the hour before the repost) is proven in pglite/confirmAsksInWakingHours.pglite.mjs and, at the exact edges on both
 * clock changes, pglite/sweepCentralStartClock.pglite.mjs; this pins the newest definitions to it.
 *
 * @mutate supabase/migrations/20261228121440_deadlines_wait_after_an_outage.sql | AND public.confirm_ask_is_due( | AND true OR (
 * @mutate supabase/migrations/20261222070104_confirm_asks_in_waking_hours.sql |   IF v_clock < time '07:00' OR v_clock >= time '21:00' THEN |   IF v_clock < time '00:00' THEN
 */
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const defs = effectiveDefs(join(resolve(__dirname, "..", ".."), "supabase", "migrations"));
const body = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "").replace(/\s+/g, " ");

describe("JOB-623: confirm asks go out in waking hours", () => {
  it("the sweep asks confirm_ask_is_due when to send, not the bare clock", () => {
    const sweep = body("sweep_confirm_reminders_and_repost");
    expect(sweep).toContain("AND public.confirm_ask_is_due(");
    expect(sweep).not.toMatch(/interval '3 hours'/);
  });

  it("nothing is due from 9 PM to 7 AM Central, and the final ask goes in the hour before the repost", () => {
    const due = body("confirm_ask_is_due");
    expect(due).toContain("IF v_clock < time '07:00' OR v_clock >= time '21:00' THEN RETURN false;");
    expect(due).toContain("v_final_opens timestamptz := p_due - interval '1 hour';");
    expect(due).toContain("AT TIME ZONE 'America/Chicago'");
  });
});
