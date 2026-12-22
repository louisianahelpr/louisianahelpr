/**
 * Fix queue 1203, packet Q1-01: the admin side of a job's money (JOB-562, and the Manual Override half of JOB-563).
 *
 * JOB-562: Admin > Jobs > Remove Job and Manual Override > Cancel wrote jobs.status = 'cancelled' from the browser on
 * any job: an escrow job was then priced as the POSTER's late cancel (25-50% to the Helpr), a payout_pending one was
 * never paid or refunded, a released one was relabelled. Both now go through admin_cancel_job (SQL behaviour:
 * src/test/pglite/adminCancelJobSettlesNoFee.pglite.mjs, GREEN 3x, RED with NEW_MIGRATION=skip and on 6 mutants), and
 * the screen offers neither on a job whose money is paid or about to be.
 * JOB-563 (override half): Manual Override's "Mark complete" left the money in escrow with the Helpr told "Job
 * completed!", and Re-open was pre-picked for a cancelled job.
 *
 * JOB-562 review 2 (12-06): the Remove dialog promised "everything they paid" back (the sweep keeps the service fee, card
 * fee and any setup fee), the override still said refunds are never automatic (an em dash, and false), crew members got
 * no cancel notice (app.sanctioned_cancel silenced notify_on_job_update), a disputed job could be cancelled past the
 * dispute decision, and Re-open left the admin_removed waiver behind. SQL behaviour of 20261206143054:
 * src/test/pglite/adminCancelTellsTheCrew.pglite.mjs (GREEN 3x, RED with NEW_MIGRATION=skip and on 6 mutants).
 *
 * Red before (origin/train/ftux-1203 283f98a9ae, measured by running this file against that tree): every test below
 * failed (no adminCancelJob module, Remove Job on a payout_pending job, Mark complete offered and Re-open pre-picked).
 *
 * @mutate src/components/admin/AdminJobs.tsx |       await adminCancelJob({ jobId: detailJob.id, expectedStatus: detailJob.status, reason: deleteReason.trim(), removal: true }); |       await supabase.from("jobs").update({ status: "cancelled" }).eq("id", detailJob.id).select("id");
 * @mutate src/components/admin/adminJobs/JobDetailDialog.tsx |                 {!viewerIsParty && adminCanCancelJob(detailJob) && ( |                 {!viewerIsParty && (
 * @mutate src/components/admin/adminJobs/StatusOverrideDialog.tsx |                 .filter((opt) => opt.id !== "cancelled" \|\| (detailJob ? adminCanCancelJob(detailJob) : false)) |                 .filter(() => true)
 * @mutate src/components/admin/adminJobs/adminCancelJob.ts |   admin_is_party: "jp.adminCancelParty", |   admin_is_party: "jp.adminCancelFailed",
 * @mutate supabase/migrations/20261217110000_admin_cancel_one_notice_resolves_reports.sql |     RAISE EXCEPTION 'admin_is_party' USING | RAISE NOTICE 'admin_is_party' USING
 * @mutate src/components/admin/adminJobs/adminCancelJob.ts |   job.status !== "completed" && job.status !== "cancelled" && job.status !== "disputed" && job.payment_status !== "payout_pending" && job.payment_status !== "released"; |   job.status !== "cancelled";
 * @mutate src/components/admin/adminJobs/adminCancelJob.ts | job.status !== "cancelled" && job.status !== "disputed" && | job.status !== "cancelled" &&
 * @mutate src/components/admin/adminJobs/adminCancelJob.ts |   decide_in_disputes: "jp.adminCancelDispute", |   decide_in_disputes: "jp.adminCancelFailed",
 * @mutate src/components/admin/AdminJobs.tsx |       const parties = [detailJob.customer_id, cancelling ? null : detailJob.helper_id] |       const parties = [detailJob.customer_id, detailJob.helper_id]
 * @mutate src/components/admin/adminJobs/StatusOverrideDialog.tsx | {t("jp.adminOverrideRefundNote")} | Refunds aren't issued automatically
 * @mutate supabase/migrations/20261217110000_admin_cancel_one_notice_resolves_reports.sql |     RAISE EXCEPTION 'decide_in_disputes' USING | RAISE NOTICE 'decide_in_disputes' USING
 * @mutate src/components/admin/adminJobs/StatusOverrideDialog.tsx |                 .filter((opt) => opt.id !== "open" \|\| (detailJob ? adminCanReopenJob(detailJob) : false)) |                 .filter(() => true)
 * @mutate src/components/admin/adminJobs/adminCancelJob.ts |   return !(pay === "escrow" && (!!job.helper_id \|\| job.is_group_job === true)); |   return true;
 * @mutate src/components/admin/adminJobs/adminCancelJob.ts |   if (REOPEN_BLOCKED_PAYMENT.has(pay)) return false; |   if (pay === "released") return false;
 * @mutate src/components/admin/AdminJobs.tsx |     if (overrideStatus === "open" && !adminCanReopenJob(detailJob)) { |     if (false) {
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import type { Job } from "@/components/admin/adminJobs/types";
import { readdirSync } from "../helpers/trackedFiles";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

const rpcCalls: Array<[string, unknown]> = [];
let rpcError: { message: string } | null = null;
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (fn: string, args: unknown) => { rpcCalls.push([fn, args]); return { data: null, error: rpcError }; },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    auth: { getUser: async () => ({ data: { user: { id: "admin-1" } } }) },
    functions: { invoke: async () => ({ data: null, error: null }) },
  },
}));
vi.mock("@/components/admin/useViewerIsJobParty", () => ({ useViewerIsJobParty: () => false }));
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => null, fetchJobAccessNote: async () => null }));

import { adminCancelJob, adminCanCancelJob, adminCanReopenJob } from "@/components/admin/adminJobs/adminCancelJob";
import { JobDetailDialog } from "@/components/admin/adminJobs/JobDetailDialog";
import { RemoveJobDialog } from "@/components/admin/adminJobs/RemoveJobDialog";
import { StatusOverrideDialog } from "@/components/admin/adminJobs/StatusOverrideDialog";

const job = (over: Partial<Job> = {}) =>
  ({
    id: "job-1", title: "Mow the yard", description: "d", category: "yard_work", status: "accepted",
    payment_status: "escrow", budget: 40, location: "Baton Rouge", date_needed: "2032-12-20",
    helper_id: "h-1", customer_id: "p-1", created_at: "2026-11-01T00:00:00Z", ...over,
  }) as unknown as Job;
const detailProps = (detailJob: Job) => ({
  detailJob, deleteOpen: false, jobFlags: new Map(), resolvedFlags: new Set<string>(), posterName: "P", helperName: "H",
  onClose: vi.fn(), onReopenFlag: vi.fn(), onMarkFlagResolved: vi.fn(), onOpenDelete: vi.fn(), onOpenOverride: vi.fn(), onOpenRefund: vi.fn(),
});
const overrideProps = (detailJob: Job, overrideStatus: "open" | "cancelled" | null = null) => ({
  open: true, detailJob, overrideStatus, overrideReason: "Poster asked us to", overriding: false,
  onOpenChange: vi.fn(), onStatusChange: vi.fn(), onReasonChange: vi.fn(), onCancel: vi.fn(), onConfirm: vi.fn(),
});
const SETTLED: Array<[string, Partial<Job>]> = [
  ["payout_pending", { status: "completed", payment_status: "payout_pending" } as Partial<Job>],
  ["released", { status: "completed", payment_status: "released" } as Partial<Job>],
  ["completed with escrow", { status: "completed", payment_status: "escrow" } as Partial<Job>],
];

beforeEach(() => { rpcCalls.length = 0; rpcError = null; });

describe("Q1-01: Remove Job and Override > Cancel settle the money", () => {
  it("JOB-562: both buttons go through admin_cancel_job, never a raw status write", async () => {
    await adminCancelJob({ jobId: "job-1", expectedStatus: "accepted", reason: "Spam", removal: true });
    expect(rpcCalls).toEqual([["admin_cancel_job", { p_job_id: "job-1", p_expected_status: "accepted", p_reason: "Spam", p_removal: true }]]);
    const src = blankComments(readFileSync("src/components/admin/AdminJobs.tsx", "utf8"));
    const del = src.slice(src.indexOf("const handleDelete"), src.indexOf("const handleRefund"));
    const ovr = src.slice(src.indexOf("const handleStatusOverride"), src.indexOf("// Owner 2026-10-27"));
    expect(del.length).toBeGreaterThan(500);
    expect(ovr.length).toBeGreaterThan(500);
    expect(del).toContain("await adminCancelJob({ jobId: detailJob.id, expectedStatus: detailJob.status, reason: deleteReason.trim(), removal: true });");
    expect(del, "Remove Job still writes the job row itself").not.toMatch(/\.from\("jobs"\)/);
    expect(ovr).toContain("if (cancelling) await adminCancelJob({ jobId: detailJob.id, expectedStatus: previousStatus, reason: overrideReason.trim(), removal: false });");
    expect(ovr).toContain("if (!cancelling) unwrapMutation(");
  });

  it("JOB-562: a refusal is said in plain words (Refund Poster for settled money) and nothing goes on", async () => {
    rpcError = { message: "use_refund_poster" };
    await expect(adminCancelJob({ jobId: "job-1", expectedStatus: "completed", reason: "x", removal: false }))
      .rejects.toThrow("This job's money has been paid or is about to be, so it can't be cancelled here. Use Refund Poster.");
    rpcError = { message: "job_changed" };
    await expect(adminCancelJob({ jobId: "job-1", expectedStatus: "accepted", reason: "x", removal: true })).rejects.toThrow(/Someone changed this job/);
    // JOB-562 review: an admin who is on the job is refused by the server, and told so plainly.
    rpcError = { message: "admin_is_party" };
    await expect(adminCancelJob({ jobId: "job-1", expectedStatus: "accepted", reason: "x", removal: true }))
      .rejects.toThrow("You're part of this job, so another admin has to cancel it. Nothing was changed.");
    rpcError = { message: "boom" };
    await expect(adminCancelJob({ jobId: "job-1", expectedStatus: "accepted", reason: "x", removal: true })).rejects.toThrow("Couldn't cancel that job. Try again.");
  });

  it("JOB-562: no Remove Job on a job whose money is paid or about to be; the screen says to use Refund Poster", () => {
    for (const [what, over] of SETTLED) {
      const { unmount } = render(<JobDetailDialog {...detailProps(job(over))} />);
      expect(screen.queryByRole("button", { name: /Remove Job/ }), what).toBeNull();
      expect(screen.getByTestId("admin-job-no-cancel").textContent).toContain("Use Refund Poster.");
      unmount();
    }
    render(<JobDetailDialog {...detailProps(job())} />);
    expect(screen.getByRole("button", { name: /Remove Job/ })).toBeTruthy();
    expect(screen.queryByTestId("admin-job-no-cancel")).toBeNull();
  });

  it("JOB-562: Manual Override offers no Cancel on a settled job, and does on an escrow one", () => {
    for (const [what, over] of SETTLED) {
      const { unmount } = render(<StatusOverrideDialog {...overrideProps(job(over))} />);
      expect(screen.queryByRole("button", { name: "Cancel", pressed: false }), what).toBeNull();
      unmount();
    }
    render(<StatusOverrideDialog {...overrideProps(job())} />);
    expect(screen.getByRole("button", { name: "Cancel", pressed: false })).toBeTruthy();
    expect(adminCanCancelJob({ status: "accepted", payment_status: "escrow" })).toBe(true);
  });

  it("JOB-562: Remove job says what happens to the money", () => {
    const props = { open: true, deleteReason: "", deleting: false, onOpenChange: vi.fn(), onReasonChange: vi.fn(), onCancel: vi.fn(), onConfirm: vi.fn() };
    const { unmount } = render(<RemoveJobDialog {...props} detailJob={job()} />);
    // JOB-562 review 2: true words. The admin_removed waiver zeroes the cancellation fee only; the sweep keeps the service
    // fee, card fee and any setup fee (void-cancelled-payments, noFeeRecorded), so "everything they paid" was false.
    expect(screen.getByText("The poster is refunded within the hour, with no cancellation fee. The service fee, card fee and any setup fee aren't refunded.")).toBeTruthy();
    expect(screen.queryByText(/everything they paid/)).toBeNull();
    unmount();
    render(<RemoveJobDialog {...props} detailJob={job({ payment_status: "held", status: "open", helper_id: null } as Partial<Job>)} />);
    expect(screen.getByText("The hold on the poster's card is let go. They aren't charged.")).toBeTruthy();
  });

  it("JOB-562: the newest admin_cancel_job refuses settled money and writes the no-fee waiver the sweep reads", () => {
    // The newest migration that defines it, found by content (never pinned by name).
    const file = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort().reverse()
      .find((f) => /CREATE OR REPLACE FUNCTION public\.admin_cancel_job\(/.test(blankSqlComments(readFileSync(`supabase/migrations/${f}`, "utf8"))));
    expect(file).toBeTruthy();
    const sql = blankSqlComments(readFileSync(`supabase/migrations/${file}`, "utf8"));
    const fn = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.admin_cancel_job("));
    expect(fn.length).toBeGreaterThan(800);
    expect(fn).toContain("IF NOT public.has_role(v_uid, 'admin') THEN");
    expect(fn).toMatch(/v_job\.status = 'completed' OR COALESCE\(v_job\.payment_status, ''\) IN \('payout_pending', 'released'\)[\s\S]*RAISE EXCEPTION 'use_refund_poster'/);
    expect(fn).toContain("IF v_job.status IS DISTINCT FROM p_expected_status THEN");
    // JOB-562 review: a party admin (poster, hired Helpr, crew) is refused before the status checks.
    expect(fn).toMatch(/IF v_uid = v_job\.customer_id OR v_uid = v_job\.helper_id[\s\S]*?group_job_helpers[\s\S]*?RAISE EXCEPTION 'admin_is_party'/);
    expect(fn.indexOf("'admin_is_party'")).toBeLessThan(fn.indexOf("'use_refund_poster'"));
    expect(fn).toMatch(/INSERT INTO public\.job_cancel_id_waivers \(job_id, reason\)\s+VALUES \(p_job_id, 'admin_removed'\)/);
    // The sweep settles a single job's fee at $0 from that table, whatever the reason.
    const sweep = blankComments(readFileSync("supabase/functions/void-cancelled-payments/index.ts", "utf8"));
    expect(sweep).toMatch(/\.from\("job_cancel_id_waivers"\)\s*\.select\("job_id"\)/);
    expect(sweep).toContain("const noFeeRecorded = idWaivedJobs.has(job.id);");
  });
});

describe("Q1-01: Manual Override", () => {
  it("JOB-563: no Mark complete (it never paid the Helpr), and nothing is pre-picked: the button waits for a choice", () => {
    render(<StatusOverrideDialog {...overrideProps(job({ status: "cancelled", payment_status: "refunded" } as Partial<Job>))} />);
    expect(screen.queryByRole("button", { name: /Mark complete/ })).toBeNull();
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
    const set = screen.getByRole("button", { name: "Pick a status first." }) as HTMLButtonElement;
    expect(set.disabled).toBe(true);
    // JOB-562 review: plain next steps, never a note about a button that is gone.
    expect(screen.getByText("There's no Complete here because it never paid the Helpr. If the Helpr marked the job done, approve it in the approval queue.")).toBeTruthy();
    expect(screen.queryByText(/Mark complete/)).toBeNull();
    const src = blankComments(readFileSync("src/components/admin/AdminJobs.tsx", "utf8"));
    expect(src).toContain('useState<"open" | "cancelled" | null>(null)');
    expect(src).not.toMatch(/setOverrideStatus\([^)]*"completed"/);
  });
});

describe("Q1-01: JOB-562 review 2", () => {
  it("JOB-562: the override says Cancel refunds within the hour and not to also use Refund Poster (the old em-dash line is gone)", () => {
    render(<StatusOverrideDialog {...overrideProps(job())} />);
    expect(screen.getByText("Cancel refunds a paid poster within the hour, with no cancellation fee. Don't also use Refund Poster.")).toBeTruthy();
    expect(screen.queryByText(/aren't issued automatically/)).toBeNull();
    const src = blankComments(readFileSync("src/components/admin/adminJobs/StatusOverrideDialog.tsx", "utf8"));
    expect(src).not.toContain("Refunds aren't issued automatically \u2014");
    expect(src).toContain('{t("jp.adminOverrideRefundNote")}');
  });

  it("JOB-562: a disputed job offers no Remove or Cancel and says to decide it in Disputes; the server refusal reads the same", async () => {
    const disputed = job({ status: "disputed", payment_status: "escrow" } as Partial<Job>);
    expect(adminCanCancelJob(disputed)).toBe(false);
    const { unmount } = render(<JobDetailDialog {...detailProps(disputed)} />);
    expect(screen.queryByRole("button", { name: /Remove Job/ })).toBeNull();
    // JOB-581: the line says why it is decided there, beside an Open Disputes button.
    expect(screen.getByTestId("admin-job-no-cancel").textContent).toBe("This job is in a dispute. Decide it in Disputes so both people are told the split.");
    expect(screen.getByRole("button", { name: /Open Disputes/ })).toBeTruthy();
    unmount();
    render(<StatusOverrideDialog {...overrideProps(disputed)} />);
    expect(screen.queryByRole("button", { name: "Cancel", pressed: false })).toBeNull();
    rpcError = { message: "decide_in_disputes" };
    await expect(adminCancelJob({ jobId: "job-1", expectedStatus: "disputed", reason: "x", removal: true }))
      .rejects.toThrow("This job is in a dispute. Decide it in Disputes.");
  });

  it("JOB-562: the Helpr and crew are told by the trigger, so the admin screen tells only the poster on a cancel", () => {
    const src = blankComments(readFileSync("src/components/admin/AdminJobs.tsx", "utf8"));
    const del = src.slice(src.indexOf("const handleDelete"), src.indexOf("const handleRefund"));
    const ovr = src.slice(src.indexOf("const handleStatusOverride"), src.indexOf("// Owner 2026-10-27"));
    expect(del.length).toBeGreaterThan(500);
    expect(del).toContain("user_id: detailJob.customer_id,");
    expect(del, "Remove still sends its own Helpr notice (a single Helpr is told twice)").not.toContain("user_id: detailJob.helper_id");
    expect(ovr).toContain("const parties = [detailJob.customer_id, cancelling ? null : detailJob.helper_id]");
  });

  it("JOB-562: the newest admin_cancel_job leaves the cancel notice on, refuses a dispute first, and Re-open drops the waiver", () => {
    const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort().reverse();
    const newest = (re: RegExp) => files.find((f) => re.test(blankSqlComments(readFileSync(`supabase/migrations/${f}`, "utf8"))));
    const file = newest(/CREATE OR REPLACE FUNCTION public\.admin_cancel_job\(/);
    expect(file).toBeTruthy();
    const sql = blankSqlComments(readFileSync(`supabase/migrations/${file}`, "utf8"));
    const fn = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.admin_cancel_job("), sql.indexOf("$fn$;", sql.indexOf("CREATE OR REPLACE FUNCTION public.admin_cancel_job(")));
    expect(fn.length).toBeGreaterThan(800);
    // JOB-573: app.sanctioned_cancel is turned on ONLY for a single hired Helpr (record_backout_notice tells them), never
    // for a crew, whose only notice is notify_on_job_update's (pglite: adminCancelOneNoticeResolvesReports.pglite.mjs).
    expect(fn).toMatch(/v_quiet_helpr := v_job\.helper_id IS NOT NULL\s+AND v_job\.status IN \('accepted', 'in_progress'\)\s+AND v_job\.is_group_job IS NOT TRUE\s+AND v_job\.parent_job_id IS NULL;/);
    expect(fn.match(/set_config\('app\.sanctioned_cancel', 'on', true\)/g) ?? [], "the flag is set in one place only").toHaveLength(1);
    expect(fn).toMatch(/IF v_quiet_helpr THEN\s+PERFORM set_config\('app\.sanctioned_cancel', 'on', true\);/);
    expect(fn).toMatch(/IF v_job\.status = 'disputed' THEN\s+RAISE EXCEPTION 'decide_in_disputes'/);
    expect(fn.indexOf("'decide_in_disputes'")).toBeLessThan(fn.indexOf("'use_refund_poster'"));
    // The trigger that tells the crew still skips only a sanctioned cancel and words an admin's as "by our team."
    const notifyFile = newest(/CREATE OR REPLACE FUNCTION public\.notify_on_job_update\(/);
    const notify = blankSqlComments(readFileSync(`supabase/migrations/${notifyFile}`, "utf8"));
    expect(notify).toContain("' by our team.'");
    expect(notify).toMatch(/FROM public\.group_job_helpers g\s+WHERE g\.job_id = OLD\.id/);
    // Re-open (cancelled -> open) deletes the admin_removed waiver, and only that reason.
    const reopenFile = newest(/CREATE TRIGGER trg_jobs_reopen_drops_admin_waiver/);
    expect(reopenFile).toBeTruthy();
    const reopen = blankSqlComments(readFileSync(`supabase/migrations/${reopenFile}`, "utf8"));
    expect(reopen).toMatch(/DELETE FROM public\.job_cancel_id_waivers w\s+WHERE w\.job_id = NEW\.id\s+AND w\.reason = 'admin_removed'/);
    expect(reopen).toMatch(/WHEN \(OLD\.status::text = 'cancelled' AND NEW\.status::text = 'open'\)/);
  });
});

describe("Q1-01: JOB-563 review, Re-open only when the money can follow", () => {
  const REOPEN_BLOCKED: Array<[string, Partial<Job>]> = [
    ["cancelled and refunded", { status: "cancelled", payment_status: "refunded" }],
    ["cancelled and voided", { status: "cancelled", payment_status: "cancelled" }],
    ["cancelled, void in flight", { status: "cancelled", payment_status: "cancelling" }],
    ["chargeback", { status: "cancelled", payment_status: "chargeback" }],
    ["in progress with the Helpr's money held", { status: "in_progress", payment_status: "escrow" }],
    ["accepted crew job with money held", { status: "accepted", payment_status: "escrow", helper_id: null, is_group_job: true }],
    ["payout pending", { status: "in_progress", payment_status: "payout_pending" }],
  ] as Array<[string, Partial<Job>]>;

  it("JOB-563 review: a refunded cancelled job (and every other money state Re-open can't undo) offers no Re-open", () => {
    for (const [what, over] of REOPEN_BLOCKED) {
      expect(adminCanReopenJob(job(over) as unknown as Parameters<typeof adminCanReopenJob>[0]), what).toBe(false);
      const { unmount } = render(<StatusOverrideDialog {...overrideProps(job(over))} />);
      expect(screen.queryByRole("button", { name: "Re-open" }), what).toBeNull();
      expect(screen.getByTestId("admin-override-no-reopen").textContent, what).toBe(
        "There’s no Re-open here because this job’s money was refunded or paid out, or is held for its Helpr. The person who posted it can post it again as a new job.",
      );
      unmount();
    }
    expect(REOPEN_BLOCKED.length).toBeGreaterThan(5);
  });

  it("JOB-563 review: a cancelled job that was never charged can still be re-opened", () => {
    const unpaid = job({ status: "cancelled", payment_status: "unpaid", helper_id: null } as Partial<Job>);
    expect(adminCanReopenJob(unpaid as unknown as Parameters<typeof adminCanReopenJob>[0])).toBe(true);
    render(<StatusOverrideDialog {...overrideProps(unpaid)} />);
    expect(screen.getByRole("button", { name: "Re-open" })).toBeTruthy();
    expect(screen.queryByTestId("admin-override-no-reopen")).toBeNull();
  });

  it("JOB-563 review: the override handler refuses the same Re-open before any write", () => {
    const src = blankComments(readFileSync("src/components/admin/AdminJobs.tsx", "utf8"));
    const handler = src.slice(src.indexOf("const handleStatusOverride = async () => {"));
    const guard = handler.indexOf('if (overrideStatus === "open" && !adminCanReopenJob(detailJob)) {');
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(handler.indexOf("setOverriding(true);"));
    expect(guard).toBeLessThan(handler.indexOf('.from("jobs")'));
  });
});
