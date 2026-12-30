/**
 * GUARD (JOB-549; owner 2026-12-03, decision #116): "New job posted" outside a member's own parish rings their phone at
 * most twice a Louisiana day; the bell row, the email, a job in their parish and a saved-search alert are untouched.
 * The behaviour is proven by src/test/pglite/newJobPushesTwoADay.pglite.mjs (8 checks red without the migration, 7
 * planted faults each red). This holds what CI can read without a database: the rule's text, that the two writers still
 * use the title and links it reads, that nobody outside the server may call it, and that Settings says it.
 *
 * @mutate supabase/migrations/20261230001213_new_job_pushes_two_a_day_outside_parish.sql |   RETURN v_far_today >= 2; |   RETURN v_far_today >= 20;
 * @mutate supabase/migrations/20261230001213_new_job_pushes_two_a_day_outside_parish.sql |   IF (public.new_job_notice_parish(p_link) = v_mine) IS TRUE THEN |   IF false THEN
 * @mutate supabase/migrations/20261230001213_new_job_pushes_two_a_day_outside_parish.sql |   IF public.new_job_push_past_day_cap(NEW.id, NEW.user_id, NEW.type, NEW.title, NEW.link) THEN |   IF false THEN
 */
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { rows } from "@/components/notificationPreferences/constants";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";

const DIR = resolve(__dirname, "../../supabase/migrations");
const file = readdirSync(DIR).filter((f) => f.endsWith("_new_job_pushes_two_a_day_outside_parish.sql"));
const sql = blankSqlComments(readFileSync(resolve(DIR, file[0]), "utf8"));
const defs = effectiveDefs(DIR);
const body = (name: string): string => {
  const d = defs.get(name);
  expect(d, name).toBeTruthy();
  return blankSqlComments(d!.stmt);
};

describe("new-job pushes outside the member's parish stop after 2 a day (JOB-549)", () => {
  it("the rule: 2 a Louisiana day, this notice only, never their own parish", () => {
    expect(file).toHaveLength(1);
    expect(sql).toMatch(/RETURN v_far_today >= 2;/);
    expect(sql).toMatch(/IF \(public\.new_job_notice_parish\(p_link\) = v_mine\) IS TRUE THEN\s+RETURN false;/);
    expect(sql).toMatch(/date_trunc\('day', now\(\) AT TIME ZONE 'America\/Chicago'\)/);
    expect(sql).toMatch(/p_title IS DISTINCT FROM 'New job posted'/);
  });

  it("the push trigger is edited in place, and refuses to deploy half", () => {
    // What the migrations leave in the database: the cap returns before the push is sent, once.
    const fan = body("fan_out_push_on_notification");
    expect(fan.match(/IF public\.new_job_push_past_day_cap\(NEW\.id, NEW\.user_id, NEW\.type, NEW\.title, NEW\.link\) THEN\s+RETURN NEW;/g)).toHaveLength(1);
    expect(fan.indexOf("new_job_push_past_day_cap")).toBeLessThan(fan.indexOf("net.http_post"));
    expect(fan).toContain("notice_must_reach(NEW.type, NEW.title)");
    expect(sql).toMatch(/RAISE EXCEPTION 'new-job push cap/);
  });

  it("both writers still use the title and the links the rule reads", () => {
    const job = body("deliver_parish_match_alert");
    expect(job).toMatch(/v_title TEXT := 'New job posted'/i);
    expect(job).toContain("'/home?job=' || v_job.id::text");
    const quote = body("deliver_quote_request_alert");
    expect(quote).toMatch(/v_title text := 'New job posted'/i);
    expect(quote).toContain("'/quotes/send/' || v_req.id::text");
    expect(body("deliver_saved_search_alert")).not.toContain("'New job posted'");
  });

  it("only the server may call it", () => {
    expect(sql.match(/REVOKE ALL ON FUNCTION [^;]+ FROM PUBLIC, anon, authenticated;/g)).toHaveLength(2);
  });

  it("Settings says so, in both languages", () => {
    expect(rows.find((r) => r.key === "job_matches")?.description).toBe(enNotifPrefs["np.d.job_matches"]);
    expect(enNotifPrefs["np.d.job_matches"]).toContain("Jobs outside your parish ring your phone at most twice a day.");
    expect(esNotifPrefs["np.d.job_matches"]).toContain("dos veces al día como máximo");
  });
});
