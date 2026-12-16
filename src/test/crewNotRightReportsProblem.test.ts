/**
 * JOB-496 (audit 12-03, owner Q7 answer A): a crew poster can never reach a revision_requested state no member is
 * told about. A crew has no jobs.helper_id, so the fix form told nobody and no member could mark the fix done.
 *
 * Layers: the card routes a crew's "Something's not right" to the problem report (PostedJobActions, both openers);
 * the sheet never shows the fix form on a crew (CompletionChoiceSheet); create-payment's request_revision refuses a
 * crew; the newest trigger refuses a crew job entering revision_requested from any writer.
 * Behaviour (real Postgres): src/test/pglite/crewNeverRevisionRequested.pglite.mjs (old state moves, new refuses).
 *
 * @mutate src/pages/posts/postedJobCard/PostedJobActions.tsx |       if (job.is_group_job) { onDisputeRef.current(job); return; } |
 * @mutate src/pages/posts/postedJobCard/PostedJobActions.tsx |       if (job.is_group_job) { onDispute(job); return; } // JOB-496 |       // JOB-496
 * @mutate src/pages/posts/CompletionChoiceSheet.tsx |     if (open) setMode(groupJob ? "choice" : startMode); |     if (open) setMode(startMode);
 * @mutate src/pages/posts/CompletionChoiceSheet.tsx |                   if (groupJob) { |                   if (false) {
 * @mutate supabase/functions/create-payment/index.ts |       if (job.is_group_job) throw new PublicError("On a crew job, use Report a problem. | if (false) throw new PublicError("On a crew job, use Report a problem.
 * @mutate supabase/migrations/20261215232119_crew_jobs_never_revision_requested.sql |      AND COALESCE(NEW.is_group_job, false) |      AND false
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const root = resolve(__dirname, "../..");
const code = (p: string) => blankComments(readFileSync(resolve(root, p), "utf8"));

describe("a crew's 'Something's not right' reaches every member (JOB-496)", () => {
  it("both card openers send a crew to the problem report, never the fix form", () => {
    const src = code("src/pages/posts/postedJobCard/PostedJobActions.tsx");
    const openers = [...src.matchAll(/setCompletionStartMode\("revision"\)/g)];
    expect(openers.length).toBeGreaterThan(1);
    expect(src).toMatch(/if \(job\.is_group_job\) \{ onDisputeRef\.current\(job\); return; \}\s*setCompletionStartMode\("revision"\)/);
    expect(src).toMatch(/if \(job\.is_group_job\) \{ onDispute\(job\); return; \}\s*setCompletionStartMode\("revision"\)/);
  });

  it("the sheet never opens or shows the fix form on a crew", () => {
    const src = code("src/pages/posts/CompletionChoiceSheet.tsx");
    expect(src).toContain('setMode(groupJob ? "choice" : startMode)');
    expect(src).toMatch(/if \(groupJob\) \{\s*onClose\(\);\s*onReportProblem\?\.\(\);\s*return;\s*\}\s*setMode\("revision"\)/);
    expect(code("src/pages/posts/postedJobCard/steps/InProgressStep.tsx")).toContain("onReportProblem={() => onDispute(job)}");
  });

  it("create-payment's request_revision refuses a crew", () => {
    const src = code("supabase/functions/create-payment/index.ts");
    const at = src.indexOf('action === "request_revision"');
    expect(at).toBeGreaterThan(0);
    const branch = src.slice(at, src.indexOf(".update(", at));
    expect(branch).toMatch(/if \(job\.is_group_job\) throw new PublicError/);
  });

  it("the newest trigger refuses a crew job entering revision_requested", () => {
    const dir = resolve(root, "supabase/migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const defs = files.filter((f) => /FUNCTION public\.jobs_crew_never_revision_requested\(/.test(readFileSync(resolve(dir, f), "utf8")));
    expect(defs.length).toBeGreaterThan(0);
    const sql = blankSqlComments(readFileSync(resolve(dir, defs[defs.length - 1]), "utf8"));
    expect(sql).toMatch(/NEW\.status::text = 'revision_requested'\s+AND COALESCE\(NEW\.is_group_job, false\)/);
    expect(sql).toMatch(/CREATE TRIGGER trg_jobs_crew_never_revision_requested\s+BEFORE UPDATE OF status ON public\.jobs/);
  });
});
