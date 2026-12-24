/**
 * FTU-0374: "Not interested" swipes are stored per account, so one account's dismissals never hide jobs from another
 * account on the same phone.
 *
 * @mutate src/lib/dismissedJobsStorage.ts |   return `${LEGACY_DISMISSED_JOBS_KEY}_${userId}`; |   return LEGACY_DISMISSED_JOBS_KEY;
 */
import { beforeEach, describe, expect, it } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { dismissedJobsKey, readDismissedJobIds, writeDismissedJobIds } from "@/lib/dismissedJobsStorage";
import { useDismissJob, useHideReportedJob } from "@/pages/home/useDismissJob";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

describe("FTU-0374: dismissed jobs belong to one account", () => {
  beforeEach(() => localStorage.clear());

  it("account A's dismissals are not account B's", () => {
    writeDismissedJobIds("user-a", ["j1", "j2"]);
    expect(readDismissedJobIds("user-a")).toEqual(["j1", "j2"]);
    expect(readDismissedJobIds("user-b")).toEqual([]);
    expect(readDismissedJobIds(null)).toEqual([]);
  });

  it("the old device-wide list is never read and is removed on the first write", () => {
    localStorage.setItem("helpr_dismissed_jobs", JSON.stringify(["old"]));
    expect(readDismissedJobIds("user-a")).toEqual([]);
    writeDismissedJobIds("user-a", ["j1"]);
    expect(localStorage.getItem("helpr_dismissed_jobs")).toBeNull();
  });

  it("a swipe writes to the signed-in account's key", () => {
    let state = new Set<string>();
    const set = (u: Set<string> | ((p: Set<string>) => Set<string>)) => { state = typeof u === "function" ? u(state) : u; };
    const { result } = renderHook(() => useDismissJob(set, "user-a"));
    act(() => result.current("j9"));
    expect(state.has("j9")).toBe(true);
    expect(JSON.parse(localStorage.getItem(dismissedJobsKey("user-a")) ?? "[]")).toEqual(["j9"]);
    expect(readDismissedJobIds("user-b")).toEqual([]);
  });

  it("FTU-0373: a reported job is hidden for this account only", () => {
    let state = new Set<string>();
    const set = (u: Set<string> | ((p: Set<string>) => Set<string>)) => { state = typeof u === "function" ? u(state) : u; };
    const { result } = renderHook(() => useHideReportedJob(set, "user-a"));
    act(() => result.current("j7"));
    expect(state.has("j7")).toBe(true);
    expect(readDismissedJobIds("user-a")).toEqual(["j7"]);
    expect(readDismissedJobIds("user-b")).toEqual([]);
  });

  it("no reader or writer uses the shared key directly any more", () => {
    for (const f of [
      "src/pages/home/useDismissJob.ts",
      "src/pages/home/useDashboardSideQueries.ts",
      "src/pages/home/homeDashboard/sectionNearCounts.ts",
      "src/components/completionPrompts/moreJobsExclusions.ts",
    ]) {
      const src = blankComments(readFileSync(join(process.cwd(), f), "utf8"));
      expect(src.length, f).toBeGreaterThan(1000);
      expect(src, f).not.toContain('"helpr_dismissed_jobs"');
    }
  });
});
