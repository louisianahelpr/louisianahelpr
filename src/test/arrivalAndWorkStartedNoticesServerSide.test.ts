/**
 * JOB-276 (Jobs deep audit 12-03): "Arrival confirmed" and "<Name> started work" were sent by the browser after its own
 * write; a closed app between the two lost them. Both now come from database triggers in the step's own transaction.
 * Behaviour (real Postgres): src/test/pglite/arrivalAndWorkStartedNotices.pglite.mjs (NEW_MIGRATION=skip FAILs).
 *
 * @mutate supabase/migrations/20261221203130_arrival_and_work_started_notices_from_the_database.sql | v_job.status IS DISTINCT FROM 'in_progress' | false
 * @mutate src/components/statusUpdate.ts |     hapticSuccess();\n    // SAY SOMETHING. |     await notifyJobParty({ user_id: "x", job_id: jobId, template: "work_started" });\n    // SAY SOMETHING.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { NOTIFICATION_TEMPLATES } from "../../supabase/functions/_shared/notification-templates";

const ROOT = resolve(__dirname, "../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const defs = effectiveDefs("supabase/migrations");
const flat = (name: string) => (defs.get(name)?.stmt ?? "").replace(/''/g, "'").replace(/\s+/g, " ");

describe("JOB-276: the arrival and work-started notices are the database's", () => {
  it("the client no longer sends either", () => {
    for (const p of ["src/lib/posterArrival.ts", "src/components/statusUpdate.ts"]) {
      expect(code(p), p).not.toMatch(/notifyJobParty|create-notification/);
    }
  });

  it("the database's words are the templates' words", () => {
    const facts = (trackingStatus: string) => ({
      job: { id: "j1", title: "Rake the yard", status: "in_progress", poster_confirmed_arrival_at: "2026-12-01T12:00:00Z" },
      senderFirstName: "Sam", trackingStatus, now: new Date(),
    }) as unknown as Parameters<(typeof NOTIFICATION_TEMPLATES)["work_started"]["build"]>[0];
    const parts = (m: string) => m.replace(/^Sam/, "").split('"Rake the yard"').map((s) => s.trim());
    const arrival = flat("notify_helper_arrival_confirmed"), started = flat("notify_poster_work_started");
    for (const st of ["arrived", "working"]) {
      const [before, after] = parts(NOTIFICATION_TEMPLATES.arrival_confirmed.build(facts(st))!.message);
      expect(arrival).toContain(before);
      expect(arrival).toContain(after.replace(/^\. /, ""));
    }
    const [before, after] = parts(NOTIFICATION_TEMPLATES.work_started.build(facts("working"))!.message);
    expect(started).toContain(before);
    expect(started).toContain(after);
  });

  it("the poster's or Helpr's email still goes: both titles are on the emailed list", () => {
    const t = flat("jobs_notice_email_type");
    expect(t).toContain("p_type = 'success' AND p_title = 'Arrival confirmed' THEN 'work_status'");
    expect(t).toContain("p_type = 'info' AND p_title LIKE '% started work' THEN 'work_status'");
  });
});
