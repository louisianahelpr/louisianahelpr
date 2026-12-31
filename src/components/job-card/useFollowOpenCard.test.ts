import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { followedBucket, useFollowOpenCard } from "./useFollowOpenCard";
import { appliedActivityBucket, postedActivityBucket } from "./activityFilters";
import { todayYmd } from "@/lib/jobDate";
import type { AppliedApp, Job } from "./activityConstants";

// @mutate src/components/job-card/useFollowOpenCard.ts |     if (was === filter && is && is !== filter) return is; |     if (was === filter && is && is !== filter) return null;
// e2e-journeys 41728838626 (11-03): the Helpr's revision job opened under Waiting from a deep link, the list then
// refreshed it into Needs you, and the open card vanished because the Waiting filter stayed selected.
const JOB = "job-1";
const app = (job: Record<string, unknown>) =>
  ({ id: "app-1", job_id: JOB, status: "accepted", job: { id: JOB, payment_status: "held", ...job } }) as unknown as AppliedApp;
const submitted = app({ status: "in_progress", helper_completed_at: "2026-11-03T22:00:00Z", poster_completed_at: null });
const revision = app({ status: "revision_requested", helper_completed_at: null, revision_requested_at: "2026-08-02T00:00:00Z" });

describe("an open card follows its job into its new bucket", () => {
  it("fixtures sit in the buckets the journey saw", () => {
    expect(appliedActivityBucket(submitted)).toBe("waiting");
    expect(appliedActivityBucket(revision)).toBe("needs_you");
  });

  it("switches the selected bucket when the open card's job moves out of it", () => {
    const setStatusFilter = vi.fn();
    // F107: Working's chips — the submitted job is Active (hired, waiting on the poster), then Needs you.
    const base = { tab: "applied" as const, postedJobs: [], expandedJobIds: new Set([JOB]), statusFilter: "active", setStatusFilter };
    const { rerender } = renderHook((p: { apps: AppliedApp[] }) => useFollowOpenCard({ ...base, appliedApps: p.apps }), {
      initialProps: { apps: [submitted] },
    });
    expect(setStatusFilter).not.toHaveBeenCalled();
    rerender({ apps: [revision] });
    expect(setStatusFilter).toHaveBeenCalledWith("needs_you");
  });

  it("leaves the filter alone for a shut card, on All, or for a card that was not showing", () => {
    const was = new Map([[JOB, "waiting"]]);
    const now = new Map([[JOB, "needs_you"]]);
    expect(followedBucket(was, new Set(), now, "waiting")).toBeNull();
    expect(followedBucket(was, new Set([JOB]), now, "all")).toBeNull();
    expect(followedBucket(was, new Set([JOB]), now, "done")).toBeNull();
    expect(followedBucket(was, new Set([JOB]), new Map(), "waiting")).toBeNull();
    expect(followedBucket(was, new Set([JOB]), now, "waiting")).toBe("needs_you");
  });

  // e2e-journeys 52564987270 (12-29): after a no-show report the link back to the job resolved on the list the device
  // still held, and the reopened job's card was gone once the fresh list landed. Nobody had opened the card.
  // @mutate src/components/job-card/useFollowOpenCard.ts | const linked = linkedJobId && | const linked = null && linkedJobId &&
  describe("the card a link opened, never expanded", () => {
    const row = (over: Record<string, unknown>) =>
      ({ id: JOB, payment_status: "escrow", date_needed: todayYmd(), start_time: null, ...over }) as unknown as Job;
    const onTheWay = row({ status: "in_progress", helper_id: "h1", helper_on_the_way_at: new Date().toISOString() });
    const reopened = row({ status: "open", helper_id: null });
    const follow = (linkedId: string | null) => {
      const setStatusFilter = vi.fn();
      const hook = renderHook(
        (p: { jobs: Job[]; filter: string }) =>
          useFollowOpenCard({ tab: "posted", postedJobs: p.jobs, appliedApps: [], expandedJobIds: new Set(), linkedId, statusFilter: p.filter, setStatusFilter }),
        { initialProps: { jobs: [onTheWay], filter: "waiting" } },
      );
      return { ...hook, setStatusFilter };
    };

    it("the two reads of the job sit in different buckets", () => {
      expect(postedActivityBucket(onTheWay as never)).toBe("waiting");
      expect(postedActivityBucket(reopened as never)).toBe("needs_you");
    });

    it("follows the linked job when the fresh list moves it, once", () => {
      const { rerender, setStatusFilter } = follow(JOB);
      rerender({ jobs: [reopened], filter: "waiting" });
      expect(setStatusFilter).toHaveBeenCalledExactlyOnceWith("needs_you");
      rerender({ jobs: [reopened], filter: "needs_you" });
      rerender({ jobs: [onTheWay], filter: "needs_you" });
      expect(setStatusFilter).toHaveBeenCalledTimes(1);
    });

    it("leaves the filter alone with no link, or once the member picked another box", () => {
      const none = follow(null);
      none.rerender({ jobs: [reopened], filter: "waiting" });
      expect(none.setStatusFilter).not.toHaveBeenCalled();
      const picked = follow(JOB);
      picked.rerender({ jobs: [onTheWay], filter: "done" });
      picked.rerender({ jobs: [reopened], filter: "done" });
      expect(picked.setStatusFilter).not.toHaveBeenCalled();
    });

    it("on Working a link names the application", () => {
      const setStatusFilter = vi.fn();
      const base = { tab: "applied" as const, postedJobs: [], expandedJobIds: new Set<string>(), linkedId: "app-1", statusFilter: "active", setStatusFilter };
      const { rerender } = renderHook((p: { apps: AppliedApp[] }) => useFollowOpenCard({ ...base, appliedApps: p.apps }), { initialProps: { apps: [submitted] } });
      rerender({ apps: [revision] });
      expect(setStatusFilter).toHaveBeenCalledWith("needs_you");
    });
  });

  it("the Jobs list page uses it", () => {
    const page = readFileSync(join(__dirname, "JobListPage.tsx"), "utf8");
    expect(page).toMatch(/useFollowOpenCard\(\{[^}]*expandedJobIds: actions\.expandedJobIds[^}]*statusFilter, setStatusFilter \}\)/);
    expect(page).toMatch(/useFollowOpenCard\(\{[^}]*linkedId: highlightJobId \?\? highlightAppId/);
  });
});
