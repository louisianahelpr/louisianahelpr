/**
 * JOB-247 (Jobs deep audit 12-03): nudge_confirm sent "Please confirm" before the confirm window opened.
 * Behaviour (real Postgres): src/test/pglite/nudgeWaitsForConfirmWindow.pglite.mjs (2 PASS; skip FAILs W1).
 *
 * @mutate src/components/job-card/NudgeConfirmLink.tsx |   not_open: () => wordInLang("jw.nudge.not_open", "You can nudge once confirming opens"), |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const ROOT = resolve(__dirname, "../..");

describe("JOB-247: no nudge before the confirm window", () => {
  it("the newest nudge_confirm returns not_open before midnight Central the day before", () => {
    const b = blankSqlComments(effectiveDefs(resolve(ROOT, "supabase/migrations")).get("nudge_confirm")!.stmt);
    expect(b).toMatch(/now\(\) < \(\(v_job\.date_needed - 1\)::timestamp AT TIME ZONE 'America\/Chicago'\) THEN\s+RETURN 'not_open';/);
  });

  it("the link says it in words", () => {
    expect(readFileSync(resolve(ROOT, "src/components/job-card/NudgeConfirmLink.tsx"), "utf8")).toContain('not_open: () => wordInLang("jw.nudge.not_open", "You can nudge once confirming opens")');
  });
});
