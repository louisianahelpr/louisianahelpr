/**
 * Walk 3 (12-01), jobs-helpr #4. A job continuing on a SET new day whose time has passed, with no check-in yet on that
 * day: the collapsed Working card said "Running late? Tap Start working." with a Start working button, while the open
 * card's tracker and the job page offered "I'm on my way". The row shape below is the one measured on the walked job
 * (day-1 stamps all set on the jobs row, the tracking row back at job_confirmed, read-only query 12-01).
 *
 * The card's line, its face button and its bar now read the job through cardOnContinueDay, the job page's own rule.
 *
 * @mutate src/pages/jobs/appliedJobCard/cardOnContinueDay.ts |   const job = jobOnContinueDay(app.job, row, tracking.status ?? null); |   const job = jobOnContinueDay(app.job, row);
 * @mutate src/pages/jobs/appliedJobCard/cardOnContinueDay.ts |   return { ...app, job: underway ? job : { ...job, poster_confirmed_working_at: null } }; |   return { ...app, job };
 * @mutate src/pages/jobs/AppliedJobCard.tsx |   const cardLine = helperCardLine(lineApp, lineJob, unsettledDisputeJobIds, initialTracking); |   const cardLine = helperCardLine(app, job, unsettledDisputeJobIds, initialTracking);
 * @mutate src/pages/jobs/AppliedJobCard.tsx | helperFaceNextStep(lineJob, initialTracking, cardLine.id) : null, | helperFaceNextStep(job, initialTracking, cardLine.id) : null,
 * @mutate src/pages/jobs/AppliedJobCard.tsx | jobProgress(lineJob, { viewer: "helpr" | jobProgress(job, { viewer: "helpr"
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { helperCardLine } from "@/pages/jobs/appliedJobCard/HelperCollapsedStrip";
import { helperFaceNextStep } from "@/pages/jobs/appliedJobCard/helperFaceAction";
import { cardOnContinueDay } from "@/pages/jobs/appliedJobCard/cardOnContinueDay";
import { jobOnContinueDay, type ContinueDay } from "@/lib/continueDayWords";
import { jobProgress, type ProgressJob } from "@/components/tracker/jobProgressState";
import type { TrackingData } from "@/components/JobTracking";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import { blankComments } from "@/test/helpers/blankNonCode";

const NOW = new Date("2037-11-12T18:00:00Z"); // the day after the new day
const D1 = "2037-11-09T21:00:00Z";
const ME = "me";
const day = { id: "d", job_id: "j", status: "set", new_date: "2037-11-11", new_start_time: "09:00:00" } as unknown as ContinueDay;
const row = {
  id: "j", title: "Lay garden pavers", status: "in_progress", payment_status: "escrow", helper_id: ME, customer_id: "p",
  date_needed: "2037-11-09", start_time: "15:00:00", require_photo_proof: false,
  helper_confirmed_at: D1, poster_confirmed_at: D1, helper_dayof_confirmed_at: D1, helper_on_the_way_at: D1, helper_arrived_at: D1,
  helper_arrival_verified_at: D1, poster_confirmed_arrival_at: D1, poster_confirmed_working_at: D1, helper_completed_at: null,
};
const tr = (status: string): TrackingData => ({ id: "t", status, latitude: null, longitude: null, eta_minutes: null, updated_at: D1 }) as unknown as TrackingData;
// What the Working list hands the card: the job dated by the new day, day 1's stamps still on it (useActivityData).
const listed = (): AppliedApp => ({ id: "a", job_id: "j", helper_id: ME, status: "accepted", job: jobOnContinueDay(row, day) as unknown as Job }) as unknown as AppliedApp;

function card(app: AppliedApp, tracking: TrackingData | null | undefined) {
  const job = app.job as Job;
  const line = helperCardLine(app, job, new Set(), tracking);
  const step = helperFaceNextStep(job, tracking, line.id);
  const bar = jobProgress(job as unknown as ProgressJob, { viewer: "helpr", otherFirst: "Pat", now: NOW });
  return { line: line.detail, button: step?.label ?? null, stage: bar.stage };
}

describe("a continue-day card names one step", () => {
  beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
  afterAll(() => { vi.useRealTimers(); });

  // The new day, 1 PM: past its 9 AM start, nobody checked in.
  const ON_THE_DAY = new Date("2037-11-11T19:00:00Z");
  const onTheDay = (fn: () => void) => { vi.setSystemTime(ON_THE_DAY); try { fn(); } finally { vi.setSystemTime(NOW); } };

  it("reproduces the finding on the list's own job: Start working over day 1's stamps", () => onTheDay(() => {
    const old = card(listed(), tr("job_confirmed"));
    expect(old.line).toBe("Tap Start working when you begin");
    expect(old.button).toBe("Start working");
  }));

  it("no check-in yet on the new day: the line and the button both say I'm on my way", () => onTheDay(() => {
    const now = card(cardOnContinueDay(listed(), day, tr("job_confirmed")), tr("job_confirmed"));
    expect(now.button).toBe("I'm on my way");
    expect(now.line).toMatch(/I'm on my way/);
    expect(now.line).not.toMatch(/Start working/);
  }));

  // JWO-16 (jobs audit 12-27): the day after, setting out told the poster "heading back" days late. Line and button agree.
  // @mutate src/components/job-card/jobStatusLine.ts |       if (finish) return finish === "after_photo" ? "overdue_after_photo" : "overdue_unfinished"; |
  it("once the new day has gone by, the line and the button both ask for the finish", () => {
    const gone = card(cardOnContinueDay(listed(), day, tr("job_confirmed")), tr("job_confirmed"));
    expect(gone.button).toBe("Mark it done");
    expect(gone.line).toBe("Day passed — finish and mark it done");
    const owes = { ...listed(), job: jobOnContinueDay({ ...row, require_photo_proof: true }, { ...day, new_after_photo_at: null } as ContinueDay, "job_confirmed") as unknown as Job } as AppliedApp;
    expect(card(owes, tr("job_confirmed"))).toMatchObject({ button: "Take the after photo", line: "Day passed — take the after photo" });
  });

  it("follows the new day's own check-ins", () => {
    onTheDay(() => expect(card(cardOnContinueDay(listed(), day, tr("on_the_way")), tr("on_the_way")).button).toBe("I've arrived"));
    const working = card(cardOnContinueDay(listed(), day, tr("working")), tr("working"));
    expect(working.button).toBe("Mark it done");
  });

  it("leaves the card alone without a set day or without the tracking row", () => {
    const app = listed();
    expect(cardOnContinueDay(app, null, tr("job_confirmed"))).toBe(app);
    expect(cardOnContinueDay(app, { ...day, status: "proposed" } as ContinueDay, tr("job_confirmed"))).toBe(app);
    expect(cardOnContinueDay(app, day, undefined)).toBe(app);
    expect(cardOnContinueDay(app, day, null)).toBe(app);
  });

  it("the Working card reads its line, button and bar from that one job", () => {
    const src = blankComments(readFileSync(resolve(process.cwd(), "src/pages/jobs/AppliedJobCard.tsx"), "utf8"));
    expect(src).toContain("cardOnContinueDay(app, continueDay, initialTracking)");
    expect(src).toContain("helperCardLine(lineApp, lineJob, unsettledDisputeJobIds, initialTracking)");
    expect(src).toContain("helperFaceNextStep(lineJob, initialTracking, cardLine.id)");
    expect(src).toContain('jobProgress(lineJob, { viewer: "helpr"');
    expect(src).toContain("app={lineApp} job={lineJob}");
  });
});
