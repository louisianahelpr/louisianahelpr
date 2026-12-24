/**
 * JOB-246 (Jobs deep audit 12-03): the 30-minute "Starting soon" told the poster "Your helpr" (lower case), told a Helpr
 * who already tapped On my way to head out, and reminded a Helpr who never confirmed (helper_mark_on_the_way refuses
 * them). Behaviour (real Postgres): src/test/pglite/startReminderSkipsLeftHelpr.pglite.mjs (3 PASS; skip FAILs 3).
 *
 * @mutate supabase/migrations/20261217110220_start_reminder_names_the_helpr_and_skips_left.sql | IF NOT rec.helper_left THEN | IF TRUE THEN
 */
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const def = () => blankSqlComments(effectiveDefs(resolve(__dirname, "../../supabase/migrations")).get("sweep_job_start_reminders")!.stmt);

describe("JOB-246: Starting soon", () => {
  it("the newest body names the Helpr, skips one who left, and needs a confirmed Helpr", () => {
    const b = def();
    expect(b).toContain("Your Helpr should be on the way.");
    expect(b).not.toContain("Your helpr");
    expect(b).toMatch(/IF NOT rec\.helper_left THEN/);
    expect(b).toMatch(/AND j\.helper_confirmed_at IS NOT NULL/);
  });
});
