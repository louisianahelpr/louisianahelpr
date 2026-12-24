// @mutate supabase/migrations/20261217110700_admin_review_removal_is_soft.sql | UPDATE public.reviews SET status = 'removed' WHERE id = _review_id; | DELETE FROM public.reviews WHERE id = _review_id;
/** JOB-373: admin Remove Review hides the row (status 'removed') instead of deleting it, and tells the reviewer. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

const def = effectiveDefs("supabase/migrations").get("admin_delete_review");
const body = blankSqlComments(def?.stmt ?? "");

describe("JOB-373: review removal is soft", () => {
  it("the newest admin_delete_review updates status, never deletes", () => {
    expect(def?.file).toMatch(/^20261217110700_/);
    expect(body).toContain("UPDATE public.reviews SET status = 'removed' WHERE id = _review_id;");
    expect(body).not.toMatch(/DELETE FROM public\.reviews/);
  });
  it("tells a real reviewer once, and keeps the admin-only and reason checks", () => {
    expect(body).toMatch(/NOT public\.is_test_subject\(_reviewer_id\)[\s\S]*'Your review was removed'/);
    expect(body).toContain("IF NOT public.has_role(_uid, 'admin') THEN");
    expect(body).toContain("RAISE EXCEPTION 'reason required';");
  });
  it("the admin dialog no longer says the review is deleted for good", () => {
    const ui = readFileSync("src/components/admin/AdminReports.tsx", "utf8");
    expect(ui).not.toContain("This permanently deletes the review.");
    expect(ui).toContain("This hides the review from everyone.");
  });
});

import { noticeInSpanish } from "@/lib/i18n/noticeEs";
describe("JOB-373: the removal notice reads in Spanish", () => {
  it("title and message", () => {
    expect(noticeInSpanish("Your review was removed")).toBe("Se quitó su reseña");
    expect(noticeInSpanish('We removed your review of Ana P. for "Mow the lawn". It broke our review rules, so it no longer shows to anyone.'))
      .toBe('Quitamos su reseña de Ana P. por "Mow the lawn". No cumplía nuestras reglas de reseñas, así que ya no la ve nadie.');
  });
});
