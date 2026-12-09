/**
 * A Helpr who cancelled is told so (Jobs audit 10-30, JOBS-21).
 *
 * helper_cancel_booking closed the application 'rejected' with closed_reason NULL, which reads "Not selected this
 * time" / "You weren't picked" to the Helpr and "Declined" to the poster. Nobody declined anyone.
 * PGlite proof (old body RED, new migration 3x GREEN): src/test/pglite/helperCancelSaysWhy.pglite.mjs
 *
 * @mutate supabase/migrations/20261206175918_crew_gps_arrival_notices_and_on_the_way_window.sql |          closed_reason = 'helper_cancelled'\n |          closed_reason = NULL\n
 * @mutate src/pages/posts/postedJobs/applicantBadge.ts |   helper_cancelled: "Cancelled", |   helper_cancelled: "Declined",
 * @mutate src/components/job-card/jobStatusLine.ts |   if (app.status === "rejected" && app.closed_reason === "helper_cancelled") return "helper_cancelled"; |
 * @mutate src/pages/jobs/jobPage/viewerState.ts |     if (app.status === "rejected" && app.closed_reason === "helper_cancelled") return { action: { kind: "none" }, status: helprCancelledStatus(app.updated_at, o.job) }; |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs, migrationFiles } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { helperStatusLine } from "@/components/job-card/jobStatusLine";
import { posterApplicantBadge } from "@/pages/posts/postedJobs/applicantBadge";
import { jobPageViewerState } from "@/pages/jobs/jobPage/viewerState";
import { closedCardLabel } from "@/pages/jobs/appliedJobCard/appliedJobCardHelpers";

describe("the Helpr's own cancel", () => {
  const closed = { status: "rejected", closed_reason: "helper_cancelled" };
  it("the Helpr's card, closed card and job page say they cancelled", () => {
    const line = helperStatusLine({ id: "a", job: { id: "j", status: "open", helper_id: null }, helper_id: "me", ...closed } as never, false);
    expect(line.id).toBe("helper_cancelled");
    expect(line.detail).toBe("You cancelled this job");
    expect(closedCardLabel(closed)).toBe("You cancelled this job");
    const page = jobPageViewerState({ isPoster: false, onCrew: false, userId: "me", posterFirst: "Rhonda", job: { status: "open", helper_id: null }, myApplication: closed } as never);
    expect(page.status).toBe("You cancelled this job");
  });
  it("the poster's list says Cancelled, not Declined", () => {
    expect(posterApplicantBadge(closed)).toEqual({ label: "Cancelled", kind: "closed" });
  });
  it("a passed-over applicant keeps Not selected", () => {
    const page = jobPageViewerState({ isPoster: false, onCrew: false, userId: "me", posterFirst: "Rhonda", job: { status: "open", helper_id: null }, myApplication: { status: "rejected", closed_reason: null } } as never);
    expect(page.status).toBe("Not picked this time");
  });
  it("the newest constraint admits the reason", () => {
    // Read the NEWEST migration that adds the constraint, and the file holding the definition the database runs
    // (Q1-29's 20261206175918 restates helper_cancel_booking), never a pinned older copy.
    const dir = resolve(__dirname, "../..", "supabase/migrations");
    const withCheck = migrationFiles(dir).filter((f) =>
      /ADD CONSTRAINT applications_closed_reason_check/.test(blankSqlComments(readFileSync(resolve(dir, f), "utf8"))),
    );
    expect(withCheck.length).toBeGreaterThan(0);
    const check = blankSqlComments(readFileSync(resolve(dir, withCheck[withCheck.length - 1]), "utf8"));
    expect(check).toMatch(/ADD CONSTRAINT applications_closed_reason_check[^;]*'helper_cancelled'/);
    const def = effectiveDefs(dir).get("helper_cancel_booking");
    expect(def, "helper_cancel_booking has a definition").toBeTruthy();
    expect(readFileSync(resolve(dir, def!.file), "utf8")).toContain("REVOKE ALL ON FUNCTION public.helper_cancel_booking(uuid) FROM PUBLIC, anon;");
  });
  it("the newest helper_cancel_booking still closes the Helpr's application with the reason", () => {
    // Read the definition the database runs (later migrations restate it, e.g. Q1-29's crew leave window).
    const def = effectiveDefs(resolve(__dirname, "../..", "supabase/migrations")).get("helper_cancel_booking");
    expect(def, "helper_cancel_booking has a definition").toBeTruthy();
    expect(blankSqlComments(def!.stmt)).toMatch(/SET status = 'rejected',\s*closed_reason = 'helper_cancelled'\s*WHERE job_id = v_job\.id AND helper_id = auth\.uid\(\) AND status = 'accepted';/);
  });
});
