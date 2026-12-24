/**
 * JOB-275: the poster's on-the-way title leads with the job, as the arrival title does.
 * JOB-293: a poster with Instant Release on is told it is approved for them within 30 minutes, not "approve by".
 * Reads the EFFECTIVE definition. Behaviour (real Postgres): src/test/pglite/onTheWayTitleInstantReleaseNotice.pglite.mjs
 * (8 PASS; 3 FAIL with NEW_MIGRATION=skip).
 * @mutate supabase/migrations/20261217110650_job14_notice_words_say_the_next_step.sql | v_title := COALESCE(v_title \|\| ': ', '') \|\| v_helper_name \|\| ' is on the way'; | v_title := v_helper_name \|\| ' is on the way';
 */
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const b = (blankSqlComments(effectiveDefs("supabase/migrations").get("notify_poster_on_status_change")?.stmt ?? "")).replace(/\s+/g, " ");

describe("notify_poster_on_status_change", () => {
  it("JOB-275: the on-the-way title carries the job prefix", () => {
    const start = b.indexOf("IF NEW.helper_on_the_way_at IS DISTINCT FROM OLD.helper_on_the_way_at");
    const end = b.indexOf("ELSIF NEW.helper_arrived_at IS DISTINCT FROM", start);
    const branch = b.slice(start, end);
    expect(branch).toContain("v_title := COALESCE(v_title || ': ', '') || v_helper_name || ' is on the way';");
    expect(branch).not.toMatch(/v_title := v_helper_name \|\| ' is on the way';/);
  });
  it("JOB-293: Instant Release gets its own marked-done line, under the instant set's conditions", () => {
    expect(b).toContain("pr.auto_release_on_complete");
    expect(b).toContain("rr.status = 'coming_back' OR rr.closed_reason = 'coming_back'");
    expect(b).toContain("Instant Release approves it for you within 30 minutes. Something wrong? Open the job now and tap Something''s not right.");
  });
});
