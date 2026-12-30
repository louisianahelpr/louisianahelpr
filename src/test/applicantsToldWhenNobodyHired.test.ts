/**
 * GRO-02 b (owner 2026-12-29, for future jobs only): when a job closes with nobody hired, each person whose application
 * was still open gets one kind bell notice and push. Never a text, never an email. Behaviour, with every person who must
 * hear nothing: src/test/pglite/applicantsToldWhenNobodyHired.pglite.mjs (3x; red without the migration and per plant).
 *
 * @mutate supabase/migrations/20261230003153_applicants_told_when_a_job_closes_without_a_hire.sql |       FROM unnest(v_closed) AS a(helper_id) |       FROM (SELECT x.helper_id FROM public.applications x WHERE x.job_id = NEW.id) AS a(helper_id)
 * @mutate supabase/migrations/20261230003153_applicants_told_when_a_job_closes_without_a_hire.sql |   IF v_closed IS NULL OR COALESCE(NEW.is_seed, false) |   IF v_closed IS NULL
 * @mutate supabase/migrations/20261230003153_applicants_told_when_a_job_closes_without_a_hire.sql | p_title = 'This job closed' THEN NULL | p_title = 'This job closed' THEN 'job_update'
 * @mutate src/components/notificationPanel/notificationDestination.ts |  && new URLSearchParams(query).get("tab") !== "browse") { | ) {
 * @mutate supabase/functions/_shared/noticeEs.ts | No fue por usted, y gracias por ofrecer su ayuda. | No fue por ti, y gracias por ofrecer su ayuda.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { notificationDestination } from "@/components/notificationPanel/notificationDestination";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const defs = effectiveDefs(join(process.cwd(), "supabase", "migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");

describe("a job that closed with nobody hired tells the people who applied", () => {
  const close = body("close_pending_applications_on_job_cancel");

  it("reads real definitions (floor)", () => {
    expect(defs.size).toBeGreaterThan(500);
    expect(close.length).toBeGreaterThan(800);
  });

  it("only the applications this close moved, only on a real job with nobody hired, once per person", () => {
    expect(close).toContain("AND status = 'pending' RETURNING helper_id");
    expect(close).toContain("FROM unnest(v_closed) AS a(helper_id)");
    expect(close).toContain("IF v_closed IS NULL OR COALESCE(NEW.is_seed, false)");
    expect(close).toContain("IF public.is_test_subject(NEW.customer_id)");
    expect(close).toContain("AND NOT public.is_test_subject(a.helper_id)");
    expect(close).toContain("n.user_id = a.helper_id AND n.job_id = NEW.id AND n.title = 'This job closed'");
  });

  it("never a text and never an email: bell and push only, under Changes to my jobs", () => {
    const sms = body("sms_kind_for");
    const none = sms.indexOf("WHEN p_type = 'job_updates' AND p_title = 'This job closed' THEN NULL");
    expect(none).toBeGreaterThan(-1);
    expect(none).toBeLessThan(sms.indexOf("AND p_job_id IS NOT NULL THEN 'job_update'"));
    expect(body("jobs_notice_email_type")).not.toContain("This job closed");
    expect(close).toContain("'job_updates', '/jobs?tab=browse', NEW.id");
  });

  it("the trigger is the only writer", () => {
    expect(blankComments(readFileSync("supabase/functions/auto-expire-jobs/index.ts", "utf8"))).not.toContain("This job closed");
  });

  it("says it in Spanish, and opens the open jobs", () => {
    expect(noticeInSpanish("This job closed")).toBe("Este trabajo se cerró");
    expect(noticeInSpanish('"Rake leaves" closed without anyone being hired. It wasn\'t about you, and thank you for offering to help. Tap to see open jobs.'))
      .toBe('"Rake leaves" se cerró sin que contrataran a nadie. No fue por usted, y gracias por ofrecer su ayuda. Toque para ver trabajos abiertos.');
    expect(notificationDestination({ link: "/jobs?tab=browse", job_id: "6f1d1c1e-0000-4000-8000-000000000001" })).toBe("/jobs?tab=browse");
  });
});
