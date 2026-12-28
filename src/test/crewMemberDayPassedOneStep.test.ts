/**
 * Walk 3 (12-01): A CREW MEMBER'S WORKING CARD AND JOB PAGE NAMED TWO DIFFERENT STEPS AFTER THE DAY PASSED.
 *
 * A confirmed crew member who never set out, on a job whose day had passed: the Working card said "Day passed —
 * finish and mark it done" (helperOverdue read the empty stamps as "a crew's job row carries none"), while the job
 * page said "Next: tap I'm on my way when you leave" over a tracker that read "Offered" (it read the job row, which
 * has no stamps on a crew). Now the card reads the member's own stamps as theirs (withCrewSlotStamps marks them), the
 * page's tracker reads the same stamped job, and past the day the page's line is the card's sentence.
 *
 * @mutate src/components/job-card/jobStatusLine.ts |   if (job.is_group_job && (job as { crew_member_stamps?: boolean }).crew_member_stamps === true) return "overdue_not_started"; |
 * @mutate src/lib/crewLifecycle.ts |     crew_member_stamps: true, |
 * @mutate src/components/tracker/crewMemberLine.ts |   if (dayPassed && (step === "set_out" \|\| step === "arrive")) return null; |
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | <JobTracker job={!isPoster && onCrew ? withCrewSlotStamps(dayJob, crewSlot.data) : isPoster ? withCrewProgress(dayJob, posterFlows.crewRoster) : dayJob} side= | <JobTracker job={dayJob} side=
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | crewMemberLine(crewSlot.data, job.status, posterFirst, jobIsOverdue(job)) : null)} /> | crewMemberLine(crewSlot.data, job.status, posterFirst) : null)} />
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { helperStatusLine } from "@/components/job-card/jobStatusLine";
import { jobProgress } from "@/components/tracker/jobProgressState";
import { jobNextStep } from "@/components/tracker/jobNextStep";
import { crewMemberLine } from "@/components/tracker/crewMemberLine";
import { withCrewSlotStamps, crewMemberStep, type CrewSlot } from "@/lib/crewLifecycle";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";

// Sun 2037-10-25; the job was Thu 2037-10-22 9:00 AM, so its day has passed.
const NOW = new Date("2037-10-25T15:00:00Z");
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
afterAll(() => { vi.useRealTimers(); });

const slot = (over: Partial<CrewSlot> = {}): CrewSlot => ({
  id: "s", job_id: "j", helper_id: "me", status: "accepted", helper_confirmed_at: "2037-10-20T12:00:00Z", helper_on_the_way_at: null,
  helper_arrived_at: null, helper_arrival_verified_at: null, poster_confirmed_arrival_at: null, poster_confirmed_working_at: null,
  helper_completed_at: null, proof_before_urls: null, proof_after_urls: null, ...over,
}) as CrewSlot;
const crewJob = (status: string) => ({ id: "j", status, customer_id: "p", date_needed: "2037-10-22", start_time: "09:00:00", payment_status: "escrow", is_group_job: true, helper_id: null }) as unknown as Job;
const app = (job: Job): AppliedApp => ({ id: "a", job_id: "j", helper_id: "me", status: "accepted", closed_reason: null, job }) as unknown as AppliedApp;
/** What the member's job page prints: crewMemberLine when it speaks, else the tracker's own step. */
function pageSays(status: string, s: CrewSlot) {
  const mine = withCrewSlotStamps(crewJob(status), s);
  const progress = jobProgress(mine as never, { viewer: "helpr", otherFirst: "Dana", crewMember: { confirmed: true }, tracking: null } as never);
  const step = crewMemberLine(s, status, "Dana", true) ?? jobNextStep(progress, { side: "helpr", otherFirst: "Dana", crew: true } as never);
  return { word: progress.word, text: step?.text };
}

describe("a crew member past the day: one step on the card and the page", () => {
  for (const status of ["in_progress", "accepted"]) {
    it(`never set out (${status}): the card names I'm on my way, the member's own step`, () => {
      const s = slot();
      expect(crewMemberStep(s, status)).toBe("set_out");
      const line = helperStatusLine(app(withCrewSlotStamps(crewJob(status), s)));
      expect(line.id).toBe("overdue_not_started");
      expect(line.detail).toBe("Day passed — tap I'm on my way");
      const page = pageSays(status, s);
      expect(page.text).toBe(line.detail);
      expect(page.word).not.toBe("Offered");
    });
  }

  it("on the way: the card and the page both name I've arrived", () => {
    const s = slot({ helper_on_the_way_at: "2037-10-22T13:30:00Z" });
    const line = helperStatusLine(app(withCrewSlotStamps(crewJob("in_progress"), s)));
    expect(line.detail).toBe("Past the start time — tap I've arrived");
    expect(pageSays("in_progress", s).text).toBe(line.detail);
  });

  it("the floor: before the day passes the page keeps the member's own next step", () => {
    expect(crewMemberLine(slot(), "accepted", "Dana")?.text).toBe("Tap I'm on my way when you leave");
    expect(crewMemberLine(slot(), "accepted", "Dana", false)?.text).toBe("Tap I'm on my way when you leave");
    // Waiting on the poster stays the member's line even past the day.
    expect(crewMemberLine(slot({ helper_on_the_way_at: "t", helper_arrived_at: "t" }), "in_progress", "Dana", true)?.text).toBe("Waiting on Dana to confirm you arrived");
  });

  it("a caller with only the job row (no member stamps) keeps the crew's job-level line", () => {
    expect(helperStatusLine(app(crewJob("in_progress"))).id).toBe("overdue_unfinished");
  });

  it("the job page's tracker reads the member's stamped job and tells the line the day passed", () => {
    const src = blankComments(readFileSync(resolve(process.cwd(), "src/pages/jobs/jobPage/JobPage.tsx"), "utf8"));
    expect(src).toContain("<JobTracker job={!isPoster && onCrew ? withCrewSlotStamps(dayJob, crewSlot.data) : isPoster ? withCrewProgress(dayJob, posterFlows.crewRoster) : dayJob} side=");
    expect(src).toContain("crewMemberLine(crewSlot.data, job.status, posterFirst, jobIsOverdue(job))");
  });
});
