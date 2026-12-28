/**
 * Q366 (owner, 2026-09-24): two safety gaps between poster and Helpr.
 *
 * 1. SOS was the poster's alone: the Helpr on site, who is the one in a
 *    stranger's home, had no share-my-location control. Both cards now read the
 *    same sosOffered(job), and the Helpr's on-site, working and revision steps
 *    put the chip first.
 * 2. A poster could not report or block an applicant from the applicant list.
 *    Each row now has Report (reported_type 'application') and Block. The DB
 *    CHECK admits 'application', auto_escalate_reports counts it against the
 *    applicant, and the admin queue resolves it to the applicant's name and job
 *    instead of treating the application id as a person.
 */
// @mutate src/components/SosShareButton.tsx | return (!!job.helper_on_the_way_at \|\| !!job.helper_arrived_at) && !job.helper_completed_at && !job.poster_completed_at; | return (!!job.helper_on_the_way_at \|\| !!job.helper_arrived_at);
// @mutate src/pages/jobs/appliedJobCard/ActiveJobSection.tsx | sosChip: sosOffered(job) ? <SosShareButton key="sos" onOpen={() => setSosOpen(true)} /> : null, | sosChip: null,
// @mutate src/pages/jobs/appliedJobCard/steps/OnSiteStep.tsx | actions={[reportChip, sosChip, | actions={[reportChip,
// @mutate src/pages/jobs/appliedJobCard/steps/WorkingStep.tsx | actions={[reportChip, sosChip, | actions={[reportChip,
// @mutate src/pages/jobs/appliedJobCard/steps/RevisionStep.tsx | actions={[reportChip, sosChip, | actions={[reportChip,
// @mutate src/pages/posts/postedJobCard/steps/InProgressStep.tsx | const showSos = job.is_group_job ? sosOfferedForCrew(ctx.crewRoster, job) : sosOffered(job); | const showSos = job.is_group_job ? sosOfferedForCrew(ctx.crewRoster, job) : !!job.helper_arrived_at;
// @mutate src/components/reportDialog/reportReasons.ts | type ReportedType = "job" \| "message" \| "user" \| "review" \| "application" \| "declutter_item" \| "declutter_wanted" \| "declutter_question" \| "declutter_answer" \| "declutter_review" \| "declutter_talk_message" \| "shop" \| "shop_item" \| "shop_talk_message" \| "shop_custom_request" \| "home_listing" \| "home_talk_message" \| "shop_review"; | type ReportedType = "job" \| "message" \| "user" \| "review" \| "declutter_item" \| "declutter_wanted" \| "declutter_question" \| "declutter_answer" \| "declutter_review" \| "declutter_talk_message" \| "shop" \| "shop_item" \| "shop_talk_message" \| "shop_custom_request" \| "home_listing" \| "home_talk_message" \| "shop_review";
// @mutate src/pages/posts/postedJobs/ApplicantsPanel.tsx | reportedType="application" | reportedType="user"
// @mutate src/pages/posts/postedJobs/ApplicantsPanel.tsx | blockedUserId={blockApp.helper_id} | blockedUserId={blockApp.id}
// @mutate src/pages/posts/postedJobs/ApplicantsPanel.tsx | onBlock={() => setBlockApp(app)} | onBlock={() => {}}
// @mutate supabase/migrations/20260924182505_report_against_application.sql | 'review'::text, 'application'::text])); | 'review'::text]));
// @mutate supabase/migrations/20260924182505_report_against_application.sql | SELECT a.helper_id INTO v_subject FROM public.applications a WHERE a.id = NEW.reported_id; | v_subject := NEW.reported_id;
// @mutate src/components/admin/adminReports/fetchReports.ts | r.reported_type === "application" ? appHelper.get(r.reported_id) ?? null | r.reported_type === "application" ? r.reported_id
// @mutate src/components/admin/adminReports/fetchReports.ts | const isUserSubject = (r: Report) => r.reported_type !== DECLUTTER_TALK_REPORT && r.reported_type !== "job" && r.reported_type !== "application" && r.reported_type !== LISTING_REPORT && r.reported_type !== WANTED_REPORT && !isQuestionReport(r.reported_type) && !isShopReport(r.reported_type) && r.reported_type !== HOME_LISTING_REPORT && r.reported_type !== HOME_TALK_MESSAGE_REPORT && !isJobWordsReport(r.reported_type); | const isUserSubject = (r: Report) => r.reported_type !== "job" && r.reported_type !== LISTING_REPORT && r.reported_type !== WANTED_REPORT;
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("Q366: SOS for the Helpr on site", () => {
  it("sosOffered is on-site only and ends when either side completes", async () => {
    const { sosOffered } = await import("@/components/SosShareButton");
    expect(sosOffered({ helper_arrived_at: null })).toBe(false);
    expect(sosOffered({ helper_arrived_at: "t" })).toBe(true);
    expect(sosOffered({ helper_arrived_at: "t", helper_completed_at: "t" })).toBe(false);
    expect(sosOffered({ helper_arrived_at: "t", poster_completed_at: "t" })).toBe(false);
  });

  it("both cards read the same gate", () => {
    // JOB-257: a crew job reads its roster (sosOfferedForCrew); every other job keeps the shared rule.
    expect(read("src/pages/posts/postedJobCard/steps/InProgressStep.tsx")).toContain("const showSos = job.is_group_job ? sosOfferedForCrew(ctx.crewRoster, job) : sosOffered(job);");
    expect(read("src/pages/jobs/appliedJobCard/ActiveJobSection.tsx"))
      .toContain('sosChip: sosOffered(job) ? <SosShareButton key="sos" onOpen={() => setSosOpen(true)} /> : null,');
  });

  const HELPER_ON_SITE_STEPS = ["OnSiteStep", "WorkingStep", "RevisionStep"];
  it("covers every Helpr step that is on site", () => {
    expect(HELPER_ON_SITE_STEPS.length).toBeGreaterThan(2);
  });

  it.each(HELPER_ON_SITE_STEPS)("the Helpr's %s puts SOS right after Report a Problem (owner 2026-09-19: Report stays leftmost)", (step) => {
    expect(read(`src/pages/jobs/appliedJobCard/steps/${step}.tsx`)).toContain("actions={[reportChip, sosChip,");
  });
});

describe("Q366: report or block an applicant", () => {
  it("ReportDialog knows the application subject", () => {
    // The reason tables moved out of ReportDialog.tsx (Q806).
    const src = read("src/components/reportDialog/reportReasons.ts");
    expect(src).toContain('export type ReportedType = "job" | "message" | "user" | "review" | "application" | "declutter_item" | "declutter_wanted" | "declutter_question" | "declutter_answer" | "declutter_review" | "declutter_talk_message" | "shop" | "shop_item" | "shop_talk_message" | "shop_custom_request" | "home_listing" | "home_talk_message" | "shop_review";');
    expect(src).toContain(`application: "What's wrong with this application?"`);
  });

  it("each applicant row reports the application and blocks the applicant", () => {
    const src = read("src/pages/posts/postedJobs/ApplicantsPanel.tsx");
    // Jobs audit 11-21 (G10): Report and Block are rows of the applicant's "..." menu (ApplicantMoreMenu), on every row.
    expect(src).toContain("onReport={() => setReportApp(app)} onBlock={() => setBlockApp(app)}");
    const menu = read("src/pages/posts/postedJobs/applicantsPanel/ApplicantMoreMenu.tsx");
    expect(menu).toContain("onClick={() => { hapticLight(); onReport(); }}");
    expect(menu).toContain("onClick={() => { hapticLight(); onBlock(); }}");
    expect(src).toContain('reportedType="application"');
    expect(src).toContain("reportedId={reportApp.id}");
    expect(src).toContain("blockedUserId={blockApp.helper_id}");
  });

  it("the DB admits it and escalation counts it against the applicant", () => {
    const sql = read("supabase/migrations/20260924182505_report_against_application.sql");
    expect(sql).toContain("'review'::text, 'application'::text]));");
    expect(sql).toContain("SELECT a.helper_id INTO v_subject FROM public.applications a WHERE a.id = NEW.reported_id;");
    expect(sql).toMatch(/r\.reported_type = 'application'\s+AND r\.reported_id IN \(SELECT a\.id FROM public\.applications a WHERE a\.helper_id = v_subject\)/);
  });

  it("the admin queue resolves an application to its applicant, not to a person with the application's id", () => {
    // The queue read is fetchReports.ts (moved out of AdminReports.tsx, Q806); the buttons stay in the view.
    const src = read("src/components/admin/adminReports/fetchReports.ts") + read("src/components/admin/AdminReports.tsx");
    expect(src).toContain('const isUserSubject = (r: Report) => r.reported_type !== DECLUTTER_TALK_REPORT && r.reported_type !== "job" && r.reported_type !== "application" && r.reported_type !== LISTING_REPORT && r.reported_type !== WANTED_REPORT && !isQuestionReport(r.reported_type) && !isShopReport(r.reported_type) && r.reported_type !== HOME_LISTING_REPORT && r.reported_type !== HOME_TALK_MESSAGE_REPORT && !isJobWordsReport(r.reported_type);');
    expect(src).toContain('r.reported_type === "application" ? appHelper.get(r.reported_id) ?? null');
    expect(src).toContain("navigate(memberProfilePath(report.subject_user_id ?? report.reported_id))");
    expect(src).toContain("user_id: report.subject_user_id ?? report.reported_id");
  });
});
