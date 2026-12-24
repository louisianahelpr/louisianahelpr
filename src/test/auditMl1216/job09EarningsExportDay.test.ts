// @mutate supabase/migrations/20261217110710_earnings_export_louisiana_day.sql | (j.updated_at AT TIME ZONE 'America/Chicago')::date) AS date_completed | j.updated_at::date) AS date_completed
/** JOB-356: the earnings export dates a job by its Louisiana day, not UTC, so Dec 31 evenings stay in their tax year. */
import { describe, it, expect } from "vitest";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

const def = effectiveDefs("supabase/migrations").get("get_helper_earnings_export");
const body = blankSqlComments(def?.stmt ?? "");

describe("JOB-356: earnings export completion day", () => {
  it("is the 20261217110710 definition", () => expect(def?.file).toMatch(/^20261217110710_/));
  it("every completion timestamp becomes a date in America/Chicago, none in UTC", () => {
    expect(body).not.toMatch(/\b[jg]\.\w+_at::date/);
    for (const col of ["j.poster_completed_at", "j.helper_completed_at", "j.updated_at", "g.poster_confirmed_completion_at", "g.helper_completed_at"]) {
      expect(body).toContain(`(${col} AT TIME ZONE 'America/Chicago')::date`);
    }
  });
});
