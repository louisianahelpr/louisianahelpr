/**
 * Jobs deep audit (12-03), lane job-04 (12-16): small fixes on the apply and job-sheet surfaces.
 *
 * JOB-164: the Date tile says "Add to calendar", and a job with a start time exports a timed event at that start.
 * JOB-165: the Browse sheet's Report offers "Also block <name>", like the job page's.
 * JOB-166: the withdraw sheet's reason is optional and says the poster is told and that applying again works.
 * JOB-167: the job page's Apply is "Apply now", the Browse sheet's words.
 * JOB-168: the "Application sent" pop-up on the job page has no "See the job" (it took the Helpr off the job).
 *
 * @mutate src/components/dashboard/ApplicationSentDialog.tsx | : onView ? { label: w("jh.sent.seeWorking", "See it in Working") | : true ? { label: w("jh.sent.seeWorking", "See it in Working")
 * @mutate src/lib/calendarLink.ts |   const dateStartIso = timed ? toUtcStamp(startIso) : startIso | const dateStartIso = false ? toUtcStamp(startIso) : startIso
 * @mutate src/lib/i18n/enJobWorking.ts |   "jw.page.apply": "Apply now", |   "jw.page.apply": "Apply",
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { ApplicationSentDialog } from "@/components/dashboard/ApplicationSentDialog";
import { calendarEventUrl } from "@/lib/calendarLink";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null, loading: false }) }));
// Train merge (FTU-1744): Application sent reads the payout-setup switch (React Query) for its one-time setup line.
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => "paused", usePayoutSetupPaused: () => true }));

const SRC = (p: string) => readFileSync(resolve(__dirname, "..", "..", p), "utf8");

describe("JOB-168: no 'See the job' on the job page's pop-up", () => {
  const sent = { jobId: "j1", title: "Fence repair", noteWithheld: false, posterName: "Travis Boudreaux" };
  it("without onView the pop-up offers only Got it", () => {
    render(<ApplicationSentDialog sent={sent} onClose={() => {}} />);
    expect(screen.queryByRole("button", { name: "See the job" })).toBeNull();
    expect(screen.getByRole("button", { name: "Got it" })).toBeTruthy();
  });
  it("Browse still has it (FTU-0379: it opens Working, so it says so)", () => {
    render(<ApplicationSentDialog sent={sent} onClose={() => {}} onView={() => {}} />);
    expect(screen.getByRole("button", { name: "See it in Working" })).toBeTruthy();
  });
  it("the job page's sheet does not pass onView", () => {
    const src = SRC("src/pages/jobs/jobPage/PageApplySheet.tsx");
    // FTU-1748: it passes onSeeApplications (an arrow function), so the tag is read up to its own "/>".
    expect(src).toMatch(/<ApplicationSentDialog [\s\S]*?\/>/);
    expect(src.match(/<ApplicationSentDialog [\s\S]*?\/>/)![0]).not.toMatch(/onView=/);
  });
});

describe("JOB-164: the calendar link", () => {
  it("a timed event carries the exact start, not an all-day date", () => {
    const url = calendarEventUrl("Mow", "2037-10-31T14:00:00.000Z", "2037-10-31T15:00:00.000Z", "", "", true);
    expect(url).toContain("dates=20371031T140000Z/20371031T150000Z");
  });
  it("an untimed job stays all-day", () => {
    const url = calendarEventUrl("Mow", "2037-10-31T05:00:00.000Z", "2037-11-01T05:00:00.000Z", "", "");
    expect(url).toContain("dates=20371031/20371101");
  });
  it("the Date tile says Add to calendar, in both languages", () => {
    expect(enJobWorking["jw.addToCalendar"]).toBe("Add to calendar");
    expect(esJobWorking["jw.addToCalendar"]).toBe("Agregar al calendario");
    const src = SRC("src/components/dashboard/jobDetailDialog/JobStatTiles.tsx");
    expect(src).toMatch(/sub: \[calendarUrl \? wordInLang\("jw\.addToCalendar", "Add to calendar"\) : null\]/);
    expect(src).toMatch(/jobStartDateTime\(job\.date_needed, job\.start_time\)/);
  });
});

describe("JOB-167: one name for Apply", () => {
  it("the job page's bar says what the Browse sheet says", async () => {
    const { enJobsHelpr } = await import("@/lib/i18n/enJobsHelpr");
    const { esJobsHelpr } = await import("@/lib/i18n/esJobsHelpr");
    expect(enJobWorking["jw.page.apply"]).toBe(enJobsHelpr["jh.s.applyNow"]);
    expect(esJobWorking["jw.page.apply"]).toBe(esJobsHelpr["jh.s.applyNow"]);
  });
});

describe("JOB-166: the withdraw sheet", () => {
  const src = SRC("src/pages/jobs/AppliedJobsTab.tsx");
  it("the reason is optional", () => {
    expect(src).not.toContain("Pick a reason to continue.");
    expect(src).toContain("Choose a reason (optional)");
    expect(src).toMatch(/if \(withdrawReason\) logWithdrawReason\(/);
  });
  it("says the poster is told and that applying again works", () => {
    expect(src).toContain("The person who posted it gets a notice that you withdrew. You can apply again while the job is open.");
  });
});

describe("JOB-165: Browse's Report offers Also block", () => {
  it("passes alsoBlock and mounts the Block sheet", () => {
    const src = SRC("src/pages/home/DashboardDialogs.tsx");
    expect(src).toMatch(/reportedType="job"[\s\S]{0,120}alsoBlock=\{reportedPosterId && reportedPosterId !== user\?\.id \?/);
    expect(src).toMatch(/<BlockUserDialog open onClose=\{\(\) => setBlockTarget\(null\)\} blockedUserId=\{blockTarget\.id\}/);
  });
});

describe("JOB-163: the dead apply attachment path and INSERT policy are gone", () => {
  it("useApplyFlow uploads and patches nothing", () => {
    const src = SRC("src/pages/home/useApplyFlow.ts");
    expect(src).not.toMatch(/applyFiles|application-attachments|attachment_urls|UPLOAD_FAILED/);
  });
  it("a migration drops the INSERT policy no grant backs", () => {
    const sql = SRC("supabase/migrations/20261217110140_job163_drop_dead_applications_insert_policy.sql");
    expect(sql).toMatch(/DROP POLICY IF EXISTS "Helpers can create applications" ON public\.applications;/);
  });
});

describe("JOB-173: a lapsed offer ends within minutes, not at the next hourly run", () => {
  const sql = SRC("supabase/migrations/20261217110320_job173_offer_expiry_every_5_min.sql");
  it("a SQL cron runs both offer sweeps at most 6 minutes apart, never on :00", () => {
    const m = /cron\.schedule\('job-offer-expiry', '([0-9,]+) \* \* \* \*'/.exec(sql);
    expect(m, "job-offer-expiry is scheduled").toBeTruthy();
    const mins = m![1].split(",").map(Number);
    expect(mins).not.toContain(0);
    const gaps = mins.map((v, i) => ((mins[(i + 1) % mins.length] - v + 60) % 60) || 60);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(6);
    expect(sql).toContain("cron_record_work('job-offer-expiry', to_jsonb(public.sweep_job_offer_expiry()))");
    expect(sql).toMatch(/'hire_offers', public\.expire_unanswered_offers\(\)/);
    expect(sql).toMatch(/'direct_offers', public\.expire_pending_direct_offers\(\)/);
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.sweep_job_offer_expiry() FROM PUBLIC, anon, authenticated;");
  });
});

describe("JOB-183: admin ID review names members, not Helprs", () => {
  const src = SRC("src/components/admin/AdminIDVReview.tsx");
  it("subtitle, empty state and approve toast say members", () => {
    expect(src).not.toMatch(/"Helprs (Stripe billed|land here)/);
    expect(src).not.toContain("Approved ${ok} Helpr");
    // JOB-584 (job-13 lane, same train) then said "people" (posters need ID to send an offer too).
    expect(src).toContain("People Stripe charged for an ID check and couldn't verify.");
    expect(src).toContain("People land here only when Stripe charged them for an ID check and could not verify it.");
    expect(src).toContain("Approved ${ok} ${ok === 1 ? \"person\" : \"people\"}.");
  });
});
