// @mutate supabase/migrations/20261228054724_earnings_export_by_pay_day.sql |       COALESCE(pt.paid_on, (COALESCE(j.payout_scheduled_at, j.poster_completed_at, | COALESCE((j.poster_completed_at AT TIME ZONE 'America/Chicago')::date, (COALESCE(j.payout_scheduled_at, j.poster_completed_at,
// @mutate supabase/migrations/20261228054724_earnings_export_by_pay_day.sql |       SELECT\n      j.id,\n      pt.paid_on, |       SELECT\n      j.id,\n      j.updated_at::date,
/**
 * JOB-356: the earnings export dates a job by its Louisiana day, not UTC, so Dec 31 evenings stay in their tax year.
 * MOQ-09 (audit 12-27): and by the day its pay was SENT, as every other line of the same file is, not the day it was
 * approved: a job approved Dec 30 is paid in January. Behaviour: src/test/pglite/moneyDeep1227.pglite.mjs.
 */
import { describe, it, expect } from "vitest";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";

const def = effectiveDefs("supabase/migrations").get("get_helper_earnings_export");
const body = blankSqlComments(def?.stmt ?? "").replace(/\s+/g, " ");

describe("JOB-356 / MOQ-09: the earnings export's day", () => {
  it("is the 20261228054724 definition", () => expect(def?.file).toMatch(/^20261228054724_/));
  it("every timestamp becomes a date in America/Chicago, none in UTC", () => {
    expect(body).not.toMatch(/\b[jgp]\.\w+_at::date/);
  });
  it("both halves are dated by the day the pay was sent", () => {
    const [single, crew] = body.split(" UNION ALL ");
    expect(body.match(/\(COALESCE\(p\.paid_at, p\.created_at\) AT TIME ZONE 'America\/Chicago'\)::date AS paid_on/g)?.length).toBe(2);
    // Approval is only the fallback, for a released job from before the payout ledger.
    expect(single).toContain("COALESCE(pt.paid_on, (COALESCE(j.payout_scheduled_at, j.poster_completed_at, j.helper_completed_at, j.updated_at) AT TIME ZONE 'America/Chicago')::date) AS date_completed");
    expect(crew).toContain("SELECT j.id, pt.paid_on, j.title");
  });
  it("the file calls it the date paid, in both languages", () => {
    expect(enMoneyPages["mny.x.csvDate"]).toBe("Date paid");
    expect(esMoneyPages["mny.x.csvDate"]).toBe("Fecha de pago");
  });
});
