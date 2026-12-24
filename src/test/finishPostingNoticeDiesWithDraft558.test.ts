/**
 * JOB-558 (audit 1216): an unread "Finish posting your job" nudge outlived its purged draft as an untappable row that
 * still said "Open it...". notifications_unlink_deleted_jobs now deletes it with its job; a backfill clears the ones
 * already stranded. Behaviour: src/test/pglite/finishPostingNoticeDiesWithDraft.pglite.mjs (RED without the migration).
 * @mutate supabase/migrations/20261217110720_finish_posting_notice_dies_with_its_draft.sql | AND n.read IS NOT TRUE |
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

describe("JOB-558: the checkout nudge goes with its deleted job", () => {
  it("the live trigger function deletes the unread nudge before nulling links", () => {
    const d = effectiveDefs("supabase/migrations").get("notifications_unlink_deleted_jobs")!;
    expect(d.file).toBe("20261217110720_finish_posting_notice_dies_with_its_draft.sql");
    const body = blankSqlComments(d.stmt).replace(/\s+/g, " ");
    const del = body.indexOf("DELETE FROM public.notifications n USING gone_jobs g WHERE n.title = 'Finish posting your job' AND n.read IS NOT TRUE");
    expect(del).toBeGreaterThan(-1);
    expect(body.indexOf("UPDATE public.notifications n SET link = NULL")).toBeGreaterThan(del);
  });

  it("the title is the nudge's own, and the backfill only takes unread stranded ones", () => {
    expect(readFileSync("supabase/functions/_shared/checkoutNudge.ts", "utf8")).toContain('export const CHECKOUT_NUDGE_TITLE = "Finish posting your job";');
    const sql = blankSqlComments(readFileSync("supabase/migrations/20261217110720_finish_posting_notice_dies_with_its_draft.sql", "utf8")).replace(/\s+/g, " ");
    expect(sql).toContain("DELETE FROM public.notifications WHERE title = 'Finish posting your job' AND read IS NOT TRUE AND link IS NULL AND job_id IS NULL;");
  });
});
