/**
 * JOB-229 (Jobs deep audit 12-03): "Confirm they're working" wrote the stamp, then the browser sent the Helpr's
 * notice; a closed tab between the two lost it. The notice now comes from a jobs trigger in the same transaction.
 * Behaviour (real Postgres): src/test/pglite/workConfirmedNoticeServerSide.pglite.mjs (4 PASS; NEW_MIGRATION=skip FAILs).
 *
 * @mutate src/components/job-card/activityActions/useLifecycleHandlers.ts |       hapticSuccess();\n      toast("Work confirmed."); |       await notifyJobParty({ user_id: "x", job_id: jobId, template: "work_confirmed" });\n      hapticSuccess();\n      toast("Work confirmed.");
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");

describe("JOB-229: the Work confirmed notice is the database's", () => {
  it("the client no longer sends it", () => {
    const code = blankComments(readFileSync(resolve(ROOT, "src/components/job-card/activityActions/useLifecycleHandlers.ts"), "utf8"));
    expect(code).not.toMatch(/template: "work_confirmed"/);
  });

  it("a jobs trigger on the stamp writes it", () => {
    const sql = blankSqlComments(readFileSync(resolve(ROOT, "supabase/migrations/20261217110130_work_confirmed_notice_from_the_database.sql"), "utf8"));
    expect(sql).toMatch(/AFTER UPDATE OF poster_confirmed_working_at ON public\.jobs/);
    expect(sql).toMatch(/INSERT INTO public\.notifications/);
    expect(sql).toMatch(/SECURITY DEFINER/);
  });
});
