/**
 * JOB-206 (audit 12-03): a new date or time asked of me is Needs you on both lists, on the badge and on Home's To-do,
 * all from the one read of job_schedule_change_requests (my_badge_reads' schedule_asks / fetchScheduleChangesAskedOf).
 *
 * @mutate src/components/job-card/activityFilters.ts | if (scheduleAskedOfMe(j)) return "needs_you"; | 
 * @mutate src/components/job-card/activityFilters.ts | if (scheduleAskedOfMe(app.job)) return "needs_you"; | 
 * @mutate src/pages/home/homeDashboard/needsYouTodos.ts | asks.has(j.id) ? | false ? 
 */
import { describe, it, expect } from "vitest";
import { deriveNeedsYouTodos } from "@/pages/home/homeDashboard/needsYouTodos";
import { postedActivityBucket, appliedActivityBucket } from "@/components/job-card/activityFilters";
import { badgeSectionKey } from "@/lib/badgeReads";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";

const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const job = (id: string, over: Record<string, unknown> = {}) =>
  ({
    id, title: "Mow the back yard", customer_id: "poster-1", status: "accepted", helper_id: "helper-1",
    helper_confirmed_at: ago(20), date_needed: jobLocalDateISO(6), payment_status: "escrow_held", budget: 80, category: "yard_work",
    location: "Lafayette, LA", created_at: ago(90), ...over,
  }) as unknown as Job;
const app = (j: Job) => ({ id: `app-${j.id}`, job_id: j.id, helper_id: "helper-1", status: "accepted", created_at: ago(80), job: j }) as unknown as AppliedApp;
const derive = (posted: Job[], applied: AppliedApp[], scheduleAsks?: string[]) =>
  deriveNeedsYouTodos({ postedJobs: posted, pendingApplicantCounts: {}, appliedApps: applied, shopOrders: [], backout: new Map(), scheduleAsks });

describe("JOB-206: a new time asked of me is my move", () => {
  const p = job("p1");
  const a = job("a1");

  it("both lists file it under Needs you; without a request the booking stays Scheduled", () => {
    const asked = { schedule_change_asked_of_me: true };
    expect(postedActivityBucket(p)).toBe("scheduled");
    expect(postedActivityBucket(job("p1", asked))).toBe("needs_you");
    expect(appliedActivityBucket(app(a))).toBe("scheduled");
    expect(appliedActivityBucket(app(job("a1", asked)))).toBe("needs_you");
    expect(postedActivityBucket(job("p1", { ...asked, status: "cancelled" }))).toBe("cancelled");
  });

  it("the to-do list the badge counts holds the same jobs, each saying what to do", () => {
    expect(derive([p], [app(a)])).toEqual([]);
    const rows = derive([p], [app(a)], ["p1", "a1"]);
    expect(rows.map((r) => r.title)).toEqual(["Answer the new time", "Answer the new time"]);
    expect(rows.map((r) => r.to).sort()).toEqual(expect.arrayContaining([expect.stringContaining("a1"), expect.stringContaining("p1")]));
  });

  it("the badge read seeds the key the lists read", () => {
    expect(badgeSectionKey("schedule_asks", "u1")).toEqual(["activity", "scheduleAsks", "u1"]);
  });
});
