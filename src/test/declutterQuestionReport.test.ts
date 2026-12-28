/**
 * B48 (owner decision 10-31, App Store 1.2): Declutter listing questions and answers can be reported, never by the
 * person who wrote them, and an admin takes either down. Reads the EFFECTIVE definitions; behaviour on a real database
 * is src/test/pglite/declutterQuestionReport.pglite.mjs (3x; NEW_MIGRATION=skip 23 RED; 4 plants red: removed
 * question reportable, the asker reports their own question, the seller reports their own answer, test askers not
 * flagged).
 *
 * @mutate supabase/migrations/20261106191100_homes_talk_report_and_export.sql | 'declutter_question'::text, 'declutter_answer'::text, 'declutter_review'::text, | 'declutter_question'::text, 'declutter_review'::text,
 * @mutate supabase/migrations/20261221210830_sho334_sho336_sho454_hide_counts_request_report.sql | it.seller_id)) THEN\n      RAISE EXCEPTION 'report_own_content' USING ERRCODE = '42501'; | it.seller_id)) THEN\n      NULL;
 * @mutate supabase/migrations/20261211004101_q4_78_reports_resolve_together.sql |   IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN\n    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';\n  END IF;\n  IF p_part IS NULL | IF false THEN\n    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';\n  END IF;\n  IF p_part IS NULL
 * @mutate supabase/migrations/20261101021934_declutter_question_report.sql | REVOKE ALL ON FUNCTION public.declutter_admin_reported_questions(uuid[]) FROM PUBLIC, anon; | REVOKE ALL ON FUNCTION public.declutter_admin_reported_questions(uuid[]) FROM PUBLIC;
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const MIG = resolve(__dirname, "../../supabase/migrations");
const DEFS = effectiveDefs(MIG);
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const files = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort();
const sqlOf = (f: string) => blankSqlComments(readFileSync(join(MIG, f), "utf8")).replace(/\s+/g, " ");
// The newest migration that sets the report types decides them.
const typeFile = [...files].reverse().find((f) => sqlOf(f).includes("ADD CONSTRAINT reports_reported_type_check")) ?? "";
const types = sqlOf(typeFile);

describe("Declutter questions and answers can be reported (B48)", () => {
  it("reads the newest definitions (floor)", () => {
    expect(files.length).toBeGreaterThan(1000);
    // A3-75 (20261102040000) restated both with the declutter_review type and branch; the question rules are unchanged.
    // Shops H2 (20261105182210) restated both again with the shop types and branch; the question rules are unchanged.
    // Q1947 (20261105225245) restated both once more with shop_talk_message, and the Homes report (20261106165850)
    // with home_listing, and Homes messages (20261106191100) with home_talk_message; the question rules are unchanged.
    // Q1948 L46 (20261112094500) restated the type CHECK with shop_review, and SHO-336 (20261221210830) with shop_custom_request, and MNO-16 (20261228102835) with declutter_talk_message; the question rules are unchanged.
    expect(typeFile).toBe("20261228102835_declutter_chats_report_and_block.sql");
    // Q2390 p37 (20261103222939) restated the trigger function verbatim with its not-found as PT404 only; Shops H2
    // (20261105182210) restated it again with the shop branch added.
    // Q1948 L46 (20261112094500) restated it with the shop_review branch, and SHO-336 (20261221210830) with shop_custom_request.
    expect(DEFS.get("report_message_party_and_copy")?.file ?? "").toContain("20261221210830_sho334_sho336_sho454_hide_counts_request_report.sql");
    expect(flat("report_message_party_and_copy").length).toBeGreaterThan(1500);
  });

  it("both report types are allowed", () => {
    expect(types).toMatch(/'declutter_question'::text, 'declutter_answer'::text[,\]]/);
  });

  it("the copy trigger: only what the reporter could be shown, an answer needs one, never your own words", () => {
    const f = flat("report_message_party_and_copy");
    expect(f).toContain("IF NEW.reported_type IN ('declutter_question', 'declutter_answer') THEN");
    expect(f).toContain("q.removed_at IS NOT NULL");
    expect(f).toContain("IF NEW.reported_type = 'declutter_answer' AND q.answer IS NULL THEN RAISE EXCEPTION 'report_target_not_found'");
    expect(f).toContain("(NEW.reported_type = 'declutter_question' AND NEW.reporter_id IS NOT DISTINCT FROM q.asker_id) OR (NEW.reported_type = 'declutter_answer' AND NEW.reporter_id IS NOT DISTINCT FROM it.seller_id)) THEN RAISE EXCEPTION 'report_own_content'");
    // The branches before it are kept: Wanted and message reports still copy their words.
    expect(f).toContain("IF NEW.reported_type = 'declutter_wanted' THEN");
    expect(f).toContain("NEW.reporter_id IS DISTINCT FROM m.receiver_id");
  });

  it("the take-down and the queue's read are admin-only, never PUBLIC or anon", () => {
    for (const fn of ["declutter_admin_remove_question", "declutter_admin_reported_questions"]) {
      expect(flat(fn), fn).toMatch(/has_role\(.*'admin'::public\.app_role\) THEN RAISE EXCEPTION 'not_admin'/);
    }
    const mig = sqlOf("20261101021934_declutter_question_report.sql");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.declutter_admin_remove_question(uuid, text, text, uuid) FROM PUBLIC, anon;");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.declutter_admin_reported_questions(uuid[]) FROM PUBLIC, anon;");
    expect(flat("declutter_admin_reported_questions")).toContain("p.is_seed IS TRUE");
  });
});
