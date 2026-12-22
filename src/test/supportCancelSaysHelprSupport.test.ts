/**
 * A SUPPORT CANCEL SAYS "HELPR SUPPORT CANCELLED THIS JOB", NOT A STAFF FIRST NAME (walk 3, 2026-12-01).
 *
 * The bug, measured on prod 2026-12-01 (read-only): the Helpr's backout notice for job b12077d2 is
 * poster_cancelled with actor_name 'Seed', and that job's cancelled_by is neither its poster nor its Helpr, so
 * the Helpr's card read "Seed cancelled this job. Don't go." as if a staff member had posted the job.
 *
 * The fix (20261202015407): in record_backout_notice's cancel branch, when cancelled_by is set and is not the
 * poster (the branch already excludes the Helpr), the stored actor_name is the fixed words 'Helpr support'. The
 * app's banner and backout_notice_text() both print actor_name, so both read "Helpr support cancelled ...".
 * PGlite proof (applied 3x; old body RED, 10 checks): src/test/pglite/supportCancelSaysHelprSupport.pglite.mjs.
 *
 * The body is read as the migrations leave it (effectiveDefs: the newest CREATE, any dollar-quote tag).
 *
 * @mutate supabase/migrations/20261221203010_backout_notices_visits_and_crews.sql |     v_support := NEW.cancelled_by IS NOT NULL AND NEW.cancelled_by IS DISTINCT FROM OLD.customer_id;\n |
 * @mutate supabase/migrations/20261221203010_backout_notices_visits_and_crews.sql |     v_actor_name := 'Helpr support';\n  ELSE |     v_actor_name := NULL;\n  ELSE
 * @mutate supabase/migrations/20261221203010_backout_notices_visits_and_crews.sql |   IF v_support THEN\n    v_actor_name |   IF NOT v_support THEN\n    v_actor_name
 * @mutate src/lib/backoutBannerText.ts | "{name} cancelled this job. Don't go.", "The person | "The person who posted it cancelled this job. Don't go.", "The person
 */
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { backoutBannerText } from "@/lib/backoutBannerText";

const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
const whole = blankSqlComments(defs.get("record_backout_notice")?.stmt ?? "").replace(/\s+/g, " ");
// The one-Helpr path; the crew-cancel block above it (JOB-419) is checked on its own below.
const sql = whole.slice(whole.indexOf("IF OLD.helper_id IS NOT NULL AND NEW.helper_id IS NULL"));

describe("a support cancel names Helpr support, never a staff member (walk 3)", () => {
  it("the inventory is real: the trigger function is defined and the parser found its body", () => {
    expect(defs.size).toBeGreaterThan(100);
    expect(sql).toContain("INSERT INTO public.backout_notices");
    expect(sql).toContain("v_kind := 'poster_cancelled';");
  });

  it("the cancel branch marks a cancel by someone other than the poster as support", () => {
    const branch = sql.slice(sql.indexOf("v_kind := 'poster_cancelled';"), sql.indexOf("IF v_recipient IS NULL"));
    expect(branch).toMatch(
      /v_support := NEW\.cancelled_by IS NOT NULL AND NEW\.cancelled_by IS DISTINCT FROM OLD\.customer_id;/,
    );
    // The branch itself already excludes the Helpr's own cancel.
    expect(sql).toMatch(/NEW\.cancelled_by IS DISTINCT FROM OLD\.helper_id AND OLD\.helper_confirmed_at IS NOT NULL THEN v_recipient := OLD\.helper_id;/);
  });

  it("a support cancel stores the fixed words before the notice row and the email, and reads no profile name", () => {
    const m = sql.match(/IF v_support THEN (.*?) ELSE (.*?) END IF;/);
    expect(m, "the IF around the name lookup").not.toBeNull();
    expect(m![1].trim()).toBe("v_actor_name := 'Helpr support';");
    expect(m![2]).toContain("FROM public.profiles p WHERE p.user_id = v_actor");
    expect(sql.indexOf("IF v_support THEN")).toBeLessThan(sql.indexOf("INSERT INTO public.backout_notices"));
    expect(sql.indexOf("IF v_support THEN")).toBeLessThan(sql.indexOf("send_backout_email"));
    expect(whole).toMatch(/v_support boolean := false;/);
  });

  it("a support cancel of a crew names Helpr support to every member too (JOB-419)", () => {
    expect(whole).toMatch(/IF NEW\.cancelled_by IS NOT NULL AND NEW\.cancelled_by IS DISTINCT FROM OLD\.customer_id THEN v_actor_name := 'Helpr support'; ELSE/);
  });

  it("the Helpr's card prints the stored words", () => {
    expect(backoutBannerText({ backout_kind: "poster_cancelled", actor_name: "Helpr support" })).toBe(
      "Helpr support cancelled this job. Don't go.",
    );
    expect(backoutBannerText({ backout_kind: "poster_cancelled", actor_name: null })).toBe(
      "The person who posted it cancelled this job. Don't go.",
    );
  });
});
