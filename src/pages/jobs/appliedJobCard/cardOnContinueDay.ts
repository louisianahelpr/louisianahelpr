import { jobOnContinueDay, type ContinueDay } from "@/lib/continueDayWords";
import type { AppliedApp } from "@/components/job-card/activityConstants";
import type { TrackingData } from "@/components/JobTracking";

/**
 * Walk 3 (12-01), jobs-helpr #4: on a SET continue day whose time had passed, the collapsed Working card said
 * "Running late? Tap Start working." over a Start working button, while the open card's main button (the tracker)
 * and the job page offered "I'm on my way". The jobs row keeps day 1's On the way / Arrived stamps for good, and the
 * card's line and face button read them; the tracker and the job page read the new day's check-ins off the tracking
 * row (jobOnContinueDay, Q2789). This hands the card's line, button and bar that same job, so all three name one step.
 *
 * Only when the card holds the tracking row: without it the new day's check-ins are unknown, and the card stays as it was.
 */
export function cardOnContinueDay(app: AppliedApp, row: ContinueDay | null | undefined, tracking: TrackingData | null | undefined): AppliedApp {
  if (!app.job || !row || !tracking) return app;
  const job = jobOnContinueDay(app.job, row, tracking.status ?? null);
  if (job === app.job) return app;
  // Day 1's "working" confirmation is a day-1 check-in too: until the new day's own Start working, the line is
  // "Day passed — tap I'm on my way", the button's own step, never "finish and mark it done".
  const underway = tracking.status === "working" || tracking.status === "done";
  return { ...app, job: underway ? job : { ...job, poster_confirmed_working_at: null } };
}
