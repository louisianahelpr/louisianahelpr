/**
 * Owner, 2026-10-08 (Q1575): "if someone declines an offer or cancels instead
 * of accept confirmation the other person needs to be very aware so they don't
 * show up or expect someone and they had no idea".
 *
 * The class: an open back-out notice puts its job in Needs You on BOTH tabs,
 * whatever else is true of it, and the banner names who and what.
 *
 * @mutate src/components/job-card/activityFilters.ts |   if ((j as { backout_notice?: unknown }).backout_notice) return "needs_you"; |
 * @mutate src/components/job-card/activityFilters.ts |   if ((app.job as { backout_notice?: unknown } \| null)?.backout_notice) return "needs_you"; |
 * @mutate src/lib/backoutNotices.ts | (jobStatus !== "completed" && jobStatus !== "cancelled") | true
 * @mutate supabase/migrations/20261221203010_backout_notices_visits_and_crews.sql | VALUES (OLD.id, v_member, v_actor_name, 'poster_cancelled'); | VALUES (OLD.id, v_member, v_actor_name);
 * @mutate src/lib/backoutBannerText.ts | jw.bo.visitPosterCancelled" | jw.bo.posterCancelled"
 *
 * And a closed job shows no "it's open again" banner (owner-reported
 * 2026-10-19; the server rule is backout_notice_applies, 20261019020032).
 */
import { describe, expect, it } from "vitest";
import { appliedActivityBucket, postedActivityBucket } from "@/components/job-card/activityFilters";
import { backoutNoticeApplies } from "@/lib/backoutNotices";
import { backoutBannerText } from "@/lib/backoutBannerText";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import type { AppliedApp } from "@/components/job-card/activityConstants";

const notice = (backout_kind: string, actor_name: string | null = "Lexi") => ({ id: "n", job_id: "j", backout_kind, actor_name });

describe("a back-out keeps the card in Needs You until Got it", () => {
  it("poster: a reopened job with no applicants would be Waiting; with the notice it is Needs You", () => {
    const job = { id: "j", status: "open", date_needed: "2099-01-01", expires_at: "2099-01-01T00:00:00Z" };
    expect(postedActivityBucket(job, 0)).toBe("waiting");
    expect(postedActivityBucket({ ...job, backout_notice: notice("helper_cancelled") } as never, 0)).toBe("needs_you");
  });
  it("Helpr: a cancelled job would be Cancelled; with the notice it is Needs You", () => {
    const app = (extra: object) => ({ id: "a", job_id: "j", helper_id: "h", status: "rejected", job: { id: "j", status: "cancelled", ...extra } }) as unknown as AppliedApp;
    expect(appliedActivityBucket(app({}))).toBe("cancelled");
    expect(appliedActivityBucket(app({ backout_notice: notice("poster_cancelled", "Sam") }))).toBe("needs_you");
  });
  it("JOB-419: a series visit and a crew spot do the same, and a visit's words are about that visit", () => {
    const base = { id: "j", date_needed: "2099-01-01", expires_at: "2099-01-01T00:00:00Z" };
    const visit = { ...base, status: "open", parent_job_id: "p", backout_notice: notice("helper_cancelled") };
    expect(postedActivityBucket(visit as never, 0)).toBe("needs_you");
    const app = (job: object) => ({ id: "a", job_id: "j", helper_id: "h", status: "rejected", job }) as unknown as AppliedApp;
    expect(appliedActivityBucket(app({ ...base, status: "cancelled", parent_job_id: "p", backout_notice: notice("poster_cancelled") }))).toBe("needs_you");
    expect(appliedActivityBucket(app({ ...base, status: "cancelled", is_group_job: true, backout_notice: notice("poster_cancelled") }))).toBe("needs_you");
    expect(backoutBannerText(notice("poster_cancelled", "Sam") as never, true)).toBe("Sam cancelled this visit. Don't go that day.");
    expect(backoutBannerText(notice("helper_cancelled") as never, true)).toBe("Lexi cancelled this visit and won't be coming. Offer the date to someone new.");
    // A crew is one job: the ordinary words.
    expect(backoutBannerText(notice("poster_cancelled", "Sam") as never)).toBe("Sam cancelled this job. Don't go.");
  });
  it("the database files them for a visit and for each crew member who accepted", () => {
    const sql = effectiveDefs("supabase/migrations").get("record_backout_notice")?.stmt ?? "";
    expect(sql).not.toMatch(/OLD\.parent_job_id IS NOT NULL THEN\s+RETURN NULL/);
    expect(sql).toMatch(/OLD\.is_group_job IS TRUE THEN[\s\S]+FROM public\.group_job_helpers g[\s\S]+helper_confirmed_at IS NOT NULL[\s\S]+INSERT INTO public\.backout_notices[\s\S]+\(OLD\.id, v_member, v_actor_name, 'poster_cancelled'\)/);
  });
  it("the banner names who and what", () => {
    expect(backoutBannerText(notice("helper_cancelled") as never)).toBe("Lexi cancelled and won't be coming. Your job is open to everyone again. Pick someone new from your applicants.");
    expect(backoutBannerText(notice("poster_cancelled", "Sam") as never)).toBe("Sam cancelled this job. Don't go.");
    expect(backoutBannerText(notice("offer_declined") as never)).toMatch(/^Lexi declined your offer/);
    expect(backoutBannerText(notice("offer_expired", null) as never)).toMatch(/expired without an answer/);
  });
  it("a notice that said 'open to everyone again' does not apply once the job is completed or cancelled", () => {
    for (const kind of ["offer_declined", "offer_expired", "helper_cancelled", "helper_unconfirmed"] as const) {
      expect(backoutNoticeApplies(kind, "open")).toBe(true);
      expect(backoutNoticeApplies(kind, "accepted")).toBe(true);
      expect(backoutNoticeApplies(kind, "cancelled")).toBe(false);
      expect(backoutNoticeApplies(kind, "completed")).toBe(false);
    }
    // The cancel itself still tells the Helpr "Don't go." until Got it.
    expect(backoutNoticeApplies("poster_cancelled", "cancelled")).toBe(true);
  });
});
