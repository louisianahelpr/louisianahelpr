// @mutate src/components/job-card/jobStatusLine.ts | const tipOpen = !completion.tipped && !completion.tipsBlocked; | const tipOpen = !completion.tipped;
/** JOB-398: the Done line never sits on a tip that can't reach the Helpr, and reads without an em dash. */
import { describe, it, expect } from "vitest";
import { derivePosterWait, posterStatusLine } from "@/components/job-card/jobStatusLine";
import type { Job } from "@/components/job-card/activityConstants";

const job = {
  id: "job-1", title: "Wash the car", status: "completed", payment_status: "released", customer_id: "p", helper_id: "h",
  is_group_job: false, poster_completed_at: new Date().toISOString(),
} as unknown as Job;

describe("JOB-398: done line and tips", () => {
  it("reviewed, untipped, Helpr can't take tips: done, not 'add a tip'", () => {
    expect(derivePosterWait(job, 0, new Date(), { tipped: false, reviewed: true })).toBe("done_tip_open");
    expect(derivePosterWait(job, 0, new Date(), { tipped: false, reviewed: true, tipsBlocked: true })).toBe("done_paid");
  });
  it("review open, Helpr can't take tips: the line names only the review", () => {
    const line = posterStatusLine(job, 0, new Date(), { tipped: false, reviewed: false, tipsBlocked: true });
    expect(line.id).toBe("done_review_open");
    expect(line.detail).toBe("Review still open");
    expect(line.detail).not.toMatch(/—|tip/i);
  });
});
