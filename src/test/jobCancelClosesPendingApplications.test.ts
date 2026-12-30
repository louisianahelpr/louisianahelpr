// @mutate supabase/migrations/20260923205811_close_pending_applications_on_job_cancel.sql | WHEN (NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM NEW.status) | WHEN (NEW.status = 'completed' AND OLD.status IS DISTINCT FROM NEW.status)
// @mutate supabase/migrations/20261230003153_applicants_told_when_a_job_closes_without_a_hire.sql | SET status = 'rejected',\n           closed_reason = 'job_cancelled'\n     WHERE job_id = NEW.id | SET status = 'rejected'\n     WHERE job_id = NEW.id
// notify_on_application was redefined by 20260924023843 and again by 20260924220318;
// the guard reads the NEWEST, so its mutation must break the newest (pointing it at
// 20260923205811 left the guard green: it SURVIVED, 2026-09-25). Re-point this line
// whenever a later migration redefines notify_on_application.
// @mutate supabase/migrations/20261228061342_new_applicant_notice_reads_the_whole_window.sql |     IF NEW.closed_reason = 'job_cancelled' THEN\n      v_message | IF false THEN\n      v_message
// @mutate src/components/job-card/jobStatusLine.ts | if (app.status === "rejected" && app.closed_reason !== "job_cancelled") return "not_selected"; | if (app.status === "rejected") return "not_selected";
// @mutate src/pages/jobs/appliedJobCard/appliedJobCardHelpers.ts | if (app.closed_reason === "job_cancelled") return | if (app.closed_reason === "never") return
// @mutate src/pages/posts/postedJobs/applicantBadge.ts |   job_cancelled: null, |   job_cancelled: "Declined",
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { deriveHelperWait } from "@/components/job-card/jobStatusLine";
import type { AppliedApp } from "@/components/job-card/activityConstants";
import { posterApplicantBadge } from "@/pages/posts/postedJobs/applicantBadge";
import { readdirSync } from "./helpers/trackedFiles";

/**
 * Q274: cancelling a job must close its PENDING applications, and must not
 * tell anyone they were turned down.
 *
 * Measured on prod 2026-09-23: create-payment cancel_escrow cancelled a job
 * and its applicant's row stayed 'pending' (20 such rows on cancelled jobs).
 * poster_cancel_job and every other path into 'cancelled' had the same gap.
 * The rule now lives on `jobs` (one AFTER UPDATE trigger, whatever path
 * cancels), closes with the only closing enum value ('rejected') plus
 * closed_reason='job_cancelled', and every reader of 'rejected' that would say
 * "not selected" / "Declined" checks that marker first.
 *
 * Behaviour (red on the old state, green 3x) is proven in
 * src/test/pglite/closeApplicationsOnJobCancel.pglite.mjs. This pins the
 * wiring against the NEWEST definition of each object, any dollar-quote tag,
 * comments blanked.
 */

const ROOT = resolve(__dirname, "..", "..");
const MIG = join(ROOT, "supabase", "migrations");
const files = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort();
const sqlOf = (f: string) => blankSqlComments(readFileSync(join(MIG, f), "utf8"));

function newestFunction(name: string): { file: string; body: string } | null {
  let found: { file: string; body: string } | null = null;
  const head = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  for (const file of files) {
    const sql = sqlOf(file);
    for (const m of sql.matchAll(head)) {
      const rest = sql.slice(m.index!);
      const tag = rest.match(/AS\s+(\$[A-Za-z_]*\$)/);
      if (!tag) continue;
      const open = rest.indexOf(tag[1], tag.index!) + tag[1].length;
      found = { file, body: rest.slice(open, rest.indexOf(tag[1], open)) };
    }
  }
  return found;
}

/** The newest CREATE TRIGGER statement of this name, or null if a later DROP removed it. */
function newestTrigger(name: string): string | null {
  let stmt: string | null = null;
  for (const file of files) {
    const sql = sqlOf(file);
    const re = new RegExp(`(DROP\\s+TRIGGER\\s+IF\\s+EXISTS\\s+${name}\\b[^;]*;)|(CREATE\\s+TRIGGER\\s+${name}\\b[^;]*;)`, "gi");
    for (const m of sql.matchAll(re)) stmt = m[2] ?? null;
  }
  return stmt;
}

const src = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));

describe("Q274: a cancelled job closes its pending applications, truthfully", () => {
  it("reads a real migration history (floor)", () => {
    expect(files.length).toBeGreaterThan(500);
  });

  it("jobs carries an AFTER UPDATE trigger that fires on the move INTO cancelled", () => {
    const t = newestTrigger("trg_close_pending_applications_on_job_cancel");
    expect(t, "the trigger is created and not dropped by a later migration").not.toBeNull();
    expect(t!).toMatch(/AFTER\s+UPDATE\s+OF\s+status\s+ON\s+public\.jobs/i);
    expect(t!).toMatch(/WHEN\s*\(\s*NEW\.status\s*=\s*'cancelled'\s+AND\s+OLD\.status\s+IS\s+DISTINCT\s+FROM\s+NEW\.status\s*\)/i);
    expect(t!).toMatch(/EXECUTE\s+FUNCTION\s+public\.close_pending_applications_on_job_cancel\(\)/i);
  });

  it("the trigger function closes PENDING rows only, with the job_cancelled marker", () => {
    const f = newestFunction("close_pending_applications_on_job_cancel");
    expect(f).not.toBeNull();
    const b = f!.body.replace(/\s+/g, " ");
    expect(b).toMatch(/UPDATE public\.applications SET status = 'rejected', closed_reason = 'job_cancelled' WHERE job_id = NEW\.id AND status = 'pending'/);
  });

  it("the newest notify_on_application says the job was cancelled, never 'not selected', for that close", () => {
    const f = newestFunction("notify_on_application");
    expect(f).not.toBeNull();
    const b = f!.body;
    // The message branch itself: since 20261021072502 an earlier early-return line also names
    // job_cancelled (unhired applicants are not told), and matching that one left this check green
    // with the message branch removed (its mutation line survived; found 2026-10-21).
    const marker = b.search(/IF NEW\.closed_reason = 'job_cancelled' THEN/);
    // The decline branch after it: "Not picked this time" since 20261030220537 rewrote "was not selected" in place,
    // restated as text in 20261102043115.
    const notSelected = b.indexOf("They went with someone else");
    expect(marker, `${f!.file}: no job_cancelled branch`).toBeGreaterThan(-1);
    expect(notSelected).toBeGreaterThan(marker);
    expect(b.slice(marker, notSelected)).toMatch(/was cancelled, so your application is closed/);
  });

  it("My Jobs' status line lets the job speak for a job-cancel close, and still says 'not picked' for a real decline", () => {
    const base = { id: "a", job_id: "j", helper_id: "h", job: { status: "cancelled" } } as unknown as AppliedApp;
    expect(deriveHelperWait({ ...base, status: "rejected", closed_reason: "job_cancelled" } as AppliedApp)).toBe("cancelled");
    expect(deriveHelperWait({ ...base, status: "rejected", closed_reason: null, job: { status: "open" } } as unknown as AppliedApp)).toBe("not_selected");
  });

  it("the applied card and the poster's Applicants panel read the marker before saying Not selected / Declined", () => {
    expect(src("src/pages/jobs/AppliedJobCard.tsx")).toMatch(/\{closedCardLabel\(app\)\}/);
    const card = src("src/pages/jobs/appliedJobCard/appliedJobCardHelpers.ts");
    expect(card).toMatch(/if \(app\.closed_reason === "job_cancelled"\) return "This job is no longer available"/);
    // Q1259: the panel's badge comes from posterApplicantBadge, one entry per closed_reason.
    const panel = src("src/pages/posts/postedJobs/ApplicantsPanel.tsx");
    expect(panel).toMatch(/<ApplicantStatusBadge app=\{app\} \/>/);
    expect(posterApplicantBadge({ status: "rejected", closed_reason: "job_cancelled" })).toBeNull();
    expect(posterApplicantBadge({ status: "rejected", closed_reason: null })?.label).toBe("Declined");
  });
});
