/**
 * Fix queue 12-03, packet Q4-38 (Jobs: job page and applying). One test per finding, named by its id.
 * SQL behaviour is proven in PGlite: src/test/pglite/job137EditTellsEveryTerm.pglite.mjs (JOB-137) and
 * src/test/pglite/job154JobTextMasked.pglite.mjs (JOB-154); here the newest definitions are pinned.
 *
 * @mutate src/pages/posts/postedJobs/DeclineApplicantSheet.tsx |     if (found.length > 0) { |     if (false) {
 * @mutate src/pages/jobs/jobPage/viewerState.ts |     if (app.status === "rejected") return { action: { kind: "none" }, status: closedCardLabel(app) }; |     if (app.status === "rejected") return { action: { kind: "none" }, status: "Not picked this time" };
 * @mutate src/lib/takesApplications.ts |   if (job.status === "open") return true; |   if (job.status === "open") return job.status === "open";\n  return false;
 * @mutate src/pages/posts/postedJobs/applicantsPanel/ApplicantNote.tsx |   const long = message.length > APPLICANT_NOTE_CLAMP_AT; |   const long = false;
 * @mutate src/pages/posts/postedJobs/applicantsPanel/ApplicantsStates.tsx | detail="Date, time, category or details" | detail="Budget, date, category or detail"
 * @mutate supabase/migrations/20261208035802_open_job_edit_tells_applicants_every_term.sql |     OR NEW.estimated_hours IS DISTINCT FROM OLD.estimated_hours\n |
 * @mutate supabase/migrations/20261208035957_job_text_masked_for_everyone_but_the_poster.sql |     CASE WHEN customer_id = auth.uid() THEN description ELSE public.mask_guest_contact(description) END AS description, |     CASE WHEN CURRENT_USER = 'anon'::name THEN public.mask_guest_contact(description) ELSE description END AS description,
 * @mutate supabase/migrations/20261216234044_open_jobs_browse_hides_blocked.sql |     CASE WHEN customer_id = auth.uid() THEN description ELSE public.mask_guest_contact(description) END AS description, |     CASE WHEN CURRENT_USER = 'anon'::name THEN public.mask_guest_contact(description) ELSE description END AS description,
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { join } from "node:path";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { DeclineApplicantSheet } from "@/pages/posts/postedJobs/DeclineApplicantSheet";
import { ApplicantNote } from "@/pages/posts/postedJobs/applicantsPanel/ApplicantNote";
import { jobPageViewerState } from "@/pages/jobs/jobPage/viewerState";
import { takesApplications } from "@/lib/takesApplications";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import type { EnrichedApplication } from "@/components/job-card/activityConstants";

vi.mock("@/lib/haptics", () => ({ hapticLight: () => {}, hapticError: () => {} }));

const ROOT = process.cwd();
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const MIG = join(ROOT, "supabase", "migrations");

const target = { id: "app1", helper_id: "h1", profiles: { full_name: "Yusef Bell" } } as unknown as EnrichedApplication;
function sheet(over: Partial<Parameters<typeof DeclineApplicantSheet>[0]> = {}) {
  const props = {
    declineTarget: target, declineNote: "", setDeclineNote: () => {}, declineReason: null, setDeclineReason: () => {},
    declineSending: false, onClose: () => {}, onConfirm: vi.fn(), ...over,
  };
  render(<DeclineApplicantSheet {...props} />);
  return props;
}

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("Q4-38: decline sheet", () => {
  it("JOB-140 FTU-0250: the sheet says the Helpr gets a notice with the reason and note as written, and that it is final", () => {
    sheet();
    expect(screen.getByText("Yusef gets a notice that you passed. The reason and note below are sent as written. You can't undo a decline.")).toBeTruthy();
    expect(screen.getByText("Note to Yusef (optional)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Decline Yusef" })).toBeTruthy();
    expect(screen.queryByText("Confirm decline")).toBeNull();
    expect(screen.queryByText("Add a note (optional)")).toBeNull();
  });

  it("FTU-0246: the decline sheet reads Spanish under Español", async () => {
    setLang("es");
    await ensureLangLoaded();
    sheet();
    expect(screen.getByText("¿Rechazar a Yusef B.?")).toBeTruthy();
    expect(screen.getByText("Nota para Yusef (opcional)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rechazar a Yusef" })).toBeTruthy();
    expect(screen.getByText("El trabajo está en pausa")).toBeTruthy();
    expect(screen.queryByText("Job is on hold")).toBeNull();
  });

  it("JOB-133: a note with a phone number is stopped before it goes, with the part that stopped it, and nothing is sent", () => {
    const p = sheet({ declineNote: "call me 337-555-1234 if it frees up", declineReason: "Job is on hold" });
    fireEvent.click(screen.getByRole("button", { name: "Decline Yusef" }));
    expect(p.onConfirm).not.toHaveBeenCalled();
    expect(screen.getByText(/^Your decline wasn't sent\. Here/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit note" })).toBeTruthy();
    expect(screen.getByText("“337-555-1234”")).toBeTruthy();
  });

  it("JOB-133: a clean note goes straight through", () => {
    const p = sheet({ declineNote: "Thanks for applying" });
    fireEvent.click(screen.getByRole("button", { name: "Decline Yusef" }));
    expect(p.onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("Q4-38: applicants list", () => {
  it("JOB-151: a long applicant note has Read more / Show less; a short one does not", () => {
    const long = "I have a question about the gate. ".repeat(6);
    render(<ApplicantNote message={long} clampClass="line-clamp-2" className="text-ds-13" />);
    const p = screen.getByText(long.trim(), { exact: false });
    expect(p.className).toContain("line-clamp-2");
    fireEvent.click(screen.getByRole("button", { name: "Read more" }));
    expect(p.className).not.toContain("line-clamp-2");
    expect(screen.getByRole("button", { name: "Show less" })).toBeTruthy();
    cleanup();
    render(<ApplicantNote message="Can do Saturday." clampClass="line-clamp-2" className="text-ds-13" />);
    expect(screen.queryByRole("button", { name: "Read more" })).toBeNull();
  });

  it("JOB-151: the phone card and the desktop table both use it", () => {
    expect(blankComments(src("src/pages/posts/postedJobs/ApplicantsPanel.tsx"))).toMatch(/<ApplicantNote message=\{app\.message \?\? ""\} quoted clampClass="line-clamp-2"/);
    expect(blankComments(src("src/pages/posts/postedJobs/applicantsPanel/ApplicantsDesktopTable.tsx"))).toMatch(/<ApplicantNote message=\{app\.message\} clampClass="line-clamp-3"/);
  });

  it("FTU-0239: the card no longer prints the scoring signals a second time", () => {
    const panel = blankComments(src("src/pages/posts/postedJobs/ApplicantsPanel.tsx"));
    expect(panel).toContain("<ApplicantTrustLine");
    expect(panel).toContain("<ApplicantNeighborHires");
    expect(panel).not.toMatch(/\bvisibleSignals\b|\bsignals\b|renderTrustSignal/);
  });

  it("JOB-152: the empty state never offers a budget change the Edit dialog locks, nor blames the price", () => {
    const states = blankComments(src("src/pages/posts/postedJobs/applicantsPanel/ApplicantsStates.tsx"));
    expect(states).toContain('detail="Date, time, category or details"');
    expect(states).toContain("When a post gets opened and skipped, it usually needs more detail so Helprs can tell what the work is.");
    expect(states).not.toMatch(/Budget, date|price the work|it is usually the \$\{budget\}/);
    expect(states).toContain('getCity(selectedJob.location ?? "") || "you"');
  });
});

describe("Q4-38: the job page", () => {
  const view = (closed_reason: string) =>
    jobPageViewerState({ isPoster: false, userId: "me", job: { status: "open", helper_id: null }, myApplication: { status: "rejected", closed_reason }, posterFirst: "Lexi" }).status;

  it("JOB-148: an offer that ran out or a booking not confirmed is never 'Not picked this time'", () => {
    expect(view("offer_expired")).toBe("Offer expired");
    expect(view("not_confirmed")).toBe("Reposted: you didn't confirm");
    expect(jobPageViewerState({ isPoster: false, userId: "me", job: { status: "open", helper_id: null }, myApplication: { status: "rejected", closed_reason: null }, posterFirst: "Lexi" }).status).toBe("Not picked this time");
  });

  it("JOB-134: a crew job underway with a free spot takes applications on the job page and in Quick Apply", () => {
    expect(takesApplications({ status: "open" })).toBe(true);
    expect(takesApplications({ status: "accepted", is_group_job: true, crew_spots_open: 2 })).toBe(true);
    expect(takesApplications({ status: "accepted", is_group_job: true, crew_spots_open: 0 })).toBe(false);
    expect(takesApplications({ status: "accepted", is_group_job: false, crew_spots_open: 2 })).toBe(false);
    expect(takesApplications({ status: "completed", is_group_job: true, crew_spots_open: 1 })).toBe(false);
    const hook = blankComments(src("src/pages/jobs/jobPage/useJobPage.ts"));
    expect(hook).toMatch(/const BASE_COLUMNS =\s*"[^"]*\bcrew_spots_open\b[^"]*"/);
    const page = blankComments(src("src/pages/jobs/jobPage/JobPage.tsx"));
    expect(page).toContain("const canApply = !isPoster && !party && takesApplications(job);");
    const qa = blankComments(src("src/pages/home/QuickApplyHandler.tsx"));
    expect(qa).toMatch(/const SHEET_COLUMNS =\s*"[^"]*\bcrew_spots_open\b[^"]*"/);
    expect(qa).not.toMatch(/status !== "open"/);
    expect((qa.match(/takesApplications\(/g) ?? []).length).toBe(2);
  });
});

describe("Q4-38: the database", () => {
  const defs = effectiveDefs(MIG);

  it("JOB-137: an edit to hours, materials, photo proof, crew size, the window or any term tells the applicants", () => {
    const d = defs.get("jobs_open_edit_tells_applicants");
    expect(d?.file).toBe("20261208035802_open_job_edit_tells_applicants_every_term.sql");
    const body = blankSqlComments(d!.stmt).replace(/\s+/g, " ");
    for (const col of ["date_window_end", "is_flexible_schedule", "estimated_hours", "materials_note", "special_requirements",
      "require_photo_proof", "helpers_needed", "requires_w9", "credential_tier", "photos", "scope_video_url"]) {
      expect(body, col).toContain(`NEW.${col} IS DISTINCT FROM OLD.${col}`);
    }
  });

  it("JOB-154: a street typed into a job's text is masked for every member but the poster", () => {
    let viewSql = "";
    for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql")).sort()) {
      const sql = blankSqlComments(readFileSync(join(MIG, f), "utf8"));
      const at = sql.lastIndexOf("CREATE OR REPLACE VIEW public.open_jobs_browse");
      if (at >= 0) viewSql = sql.slice(at, sql.indexOf(" FROM jobs", at));
    }
    for (const col of ["title", "description", "special_requirements", "materials_note"]) {
      expect(viewSql, col).toContain(`CASE WHEN customer_id = auth.uid() THEN ${col} ELSE public.mask_guest_contact(${col}) END AS ${col}`);
    }
    const ranked = blankSqlComments(defs.get("get_ranked_open_jobs")!.stmt);
    for (const col of ["title", "description", "special_requirements"]) expect(ranked).toContain(`public.mask_guest_contact(${col}) AS ${col}`);
    const map = blankSqlComments(defs.get("get_open_jobs_for_map")!.stmt);
    expect(map).toContain("public.mask_guest_contact(j.title) AS title");
    expect(map).toContain("public.mask_guest_contact(j.description) AS description");
    const apps = blankSqlComments(defs.get("get_jobs_for_my_applications")!.stmt);
    expect(apps).toMatch(/CASE WHEN e\.ok OR j\.customer_id = v_uid THEN '\{\}'::jsonb\s+ELSE jsonb_build_object\(\s+'title', public\.mask_guest_contact\(j\.title\),\s+'description', public\.mask_guest_contact\(j\.description\)/);
  });

  it("JOB-154: the post and edit description fields say to leave the street address out", () => {
    const hint = 'wordInLang("jp.streetHint", "Leave your street address out. Helprs get it after they accept.")';
    expect(blankComments(src("src/components/postjob/detailsSection/DescriptionField.tsx"))).toContain(hint);
    expect(blankComments(src("src/pages/posts/EditJobDialog.tsx"))).toContain(hint);
  });
});
