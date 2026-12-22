/**
 * A Helpr reported as a no-show is shown as a no-show (app audit 2026-10-28, A3 / closed_reason 'no_show').
 *
 * THE DEFECT. 20261029154727 (A2-B14) made report_helper_no_show close the struck Helpr's accepted
 * application as 'rejected' with closed_reason NULL, and a reasonless rejection reads "Declined" on the
 * poster's applicant list (posterApplicantBadge) and "You weren't picked" on the Helpr's card
 * (deriveHelperWait). Nobody declined anyone.
 *
 * THE FIX (20261029180706). The same UPDATE now sets closed_reason 'no_show'; the newest
 * applications_closed_reason_check admits it (applicantBadgeCoversClosedReasons keeps the badge map exact
 * both ways). The poster's badge says "No-show"; the Helpr's closed card and job page say "The poster
 * reported you didn't show up for this job" (the collapsed card's one-line status: "Reported as a no-show",
 * since the whole sentence needs 246px of a 194px line at 320), and the job page links the no-show rule (FTU-0956: /rules#no-show,
 * the "No-show: final warning, then admin review" row of CommunitySection's "What you owe each other").
 *
 * PGlite proof (old body RED, new migration 3x GREEN): src/test/pglite/noShowClosesTheApplication.pglite.mjs
 *
 * @mutate supabase/migrations/20261217120010_ftu0545_no_show_warning_says_what_it_means.sql |      SET status = 'rejected',\n         closed_reason = 'no_show'\n |      SET status = 'rejected',\n         closed_reason = NULL\n
 * @mutate src/pages/posts/postedJobs/applicantBadge.ts |   no_show: "No-show", |   no_show: "Declined",
 * @mutate src/components/job-card/jobStatusLine.ts |   if (app.status === "rejected" && app.closed_reason === "no_show") return "reported_no_show"; |
 * @mutate src/pages/jobs/appliedJobCard/appliedJobCardHelpers.ts |   if (app.closed_reason === "no_show") return "This job was reported as a no-show"; |
 * @mutate src/pages/jobs/jobPage/viewerState.ts |     if (app.closed_reason === "no_show") return { action: { kind: "none" }, status: w("jw.page.st.noShow", "This job was reported as a no-show") }; |
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {myApplication.data?.closed_reason === "no_show" && <Link to={`/rules#${NO_SHOW_ROW_ANCHOR}`} | {false && <Link to={`/rules#${NO_SHOW_ROW_ANCHOR}`}
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { posterApplicantBadge } from "@/pages/posts/postedJobs/applicantBadge";
import { closedCardLabel } from "@/pages/jobs/appliedJobCard/appliedJobCardHelpers";
import { jobPageViewerState } from "@/pages/jobs/jobPage/viewerState";
import { deriveHelperWait, HELPER_WAIT } from "@/components/job-card/jobStatusLine";
import { HELPER_STEP } from "@/components/tracker/jobStepFromWait";

const ROOT = resolve(__dirname, "../..");
const MIG = join(ROOT, "supabase", "migrations");
const SAID = "This job was reported as a no-show";

describe("a no-show report closes the reported Helpr's application as a no-show", () => {
  const defs = effectiveDefs(MIG);
  const fn = defs.get("report_helper_no_show");

  it("the newest report_helper_no_show closes exactly that Helpr's accepted application with closed_reason 'no_show'", () => {
    expect(defs.size).toBeGreaterThan(100);
    // 20261102100421 (Q2588) restates it with a no-start-time job's no-show gate at its day's end only.
    // 20261108202000 (Jobs audit 11-08 #7/#12) restates it again with the Helpr's notice and the series release.
    // 20261111202421 (F284) restates it with only GUARD 2 changed (a timed job opens 30 minutes after its start);
    // 20261111213317 adds only the no-show marker stamp (F272 review note 1).
    // 20261206163413 (JOB-254) changes only GUARD 0 (an established arrival, not the bare claim).
    expect(fn?.file).toBe("20261217120010_ftu0545_no_show_warning_says_what_it_means.sql");
    const body = blankSqlComments(fn!.stmt).replace(/\s+/g, " ");
    expect(body).toMatch(/UPDATE public\.applications SET status = 'rejected', closed_reason = 'no_show' WHERE job_id = p_job_id AND helper_id = v_helper_id AND status = 'accepted';/);
    // One close, not two: the reason rides on A2-B14's own UPDATE.
    expect(body.match(/UPDATE public\.applications/g)?.length).toBe(1);
  });

  it("the poster's badge says No-show; the Helpr's card, closed card and job page say what happened", () => {
    expect(posterApplicantBadge({ status: "rejected", closed_reason: "no_show" })).toEqual({ label: "No-show", kind: "closed" });
    expect(closedCardLabel({ status: "rejected", closed_reason: "no_show" })).toBe(SAID);
    const app = { status: "rejected", closed_reason: "no_show", job: { id: "j1", status: "open", helper_id: null } } as never;
    expect(deriveHelperWait(app)).toBe("reported_no_show");
    // The collapsed card's one line holds the short form (collapsedStatusSentence: 194px at 320), never "You weren't picked".
    expect(HELPER_WAIT.reported_no_show.detail).toBe("Reported as a no-show");
    // A plain entry (not the per-job function form), labelled as a problem.
    const step = HELPER_STEP.reported_no_show;
    expect(typeof step).toBe("object");
    expect(typeof step === "function" ? null : step.label).toBe("No-show");
    const v = jobPageViewerState({
      isPoster: false,
      userId: "h1",
      job: { status: "open", helper_id: null, helper_confirmed_at: null } as never,
      myApplication: { status: "rejected", closed_reason: "no_show" },
      posterFirst: "Ana",
    } as never);
    expect(v.status).toBe(SAID);
  });

  it("the job page links the no-show rule, and that anchor exists (FTU-0956)", () => {
    expect(blankComments(readFileSync(join(ROOT, "src/pages/jobs/jobPage/JobPage.tsx"), "utf8")))
      .toMatch(/\{myApplication\.data\?\.closed_reason === "no_show" && <Link to=\{`\/rules#\$\{NO_SHOW_ROW_ANCHOR\}`\}/);
    expect(readFileSync(join(ROOT, "src/pages/info/legal/CommunitySection.tsx"), "utf8")).toContain("anchorId={NO_SHOW_ROW_ANCHOR}");
  });
});
