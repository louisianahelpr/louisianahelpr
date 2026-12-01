import type { AppliedApp } from "@/components/job-card/activityConstants";
import { appliedActivityBucket } from "@/components/job-card/activityFilters";

/**
 * Audit 12-1 #8: You > Your activity > Jobs "Working" said "None yet" while Money said "In progress right now · 13
 * jobs". It counted only the Scheduled bucket, so every hired job already under way (filed under Needs you or Waiting)
 * was left out. Booked work is every job this member is HIRED on that is not over: scheduled, under way, or waiting
 * on the poster's approval. An application or offer still open is not booked; a cancelled or finished job is not live.
 * Its own module, imported by the You page only: Home's boot chunk does not carry it.
 */
export function bookedWorkCount(apps: readonly AppliedApp[]): number {
  return apps.filter((a) => {
    if (!a.job || a.status !== "accepted") return false;
    // The poster backed out (Q1575): Needs you until the Helpr taps Got it, but no longer booked work.
    if ((a.job as { backout_notice?: unknown }).backout_notice) return false;
    const bucket = appliedActivityBucket(a);
    return bucket === "scheduled" || bucket === "needs_you" || bucket === "waiting";
  }).length;
}
