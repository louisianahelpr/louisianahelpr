/**
 * JOB-042: hidden ("Not interested") jobs could not be found again once the Undo toast went. Filters › Show only
 * now shows "Hidden jobs (N)" with "Show them again", which clears this account's hidden list (FTU-0374: the list is
 * stored per account, dismissedJobsStorage.ts).
 *
 * @mutate src/pages/home/useDismissJob.ts | writeDismissedJobIds(userId, []); |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, act } from "@testing-library/react";
import { buildJobFilterSections } from "@/components/dashboard/filterSheet/jobFilterSections";
import { useShowHiddenJobs } from "@/pages/home/useDismissJob";
import { safeStorage } from "@/lib/safeStorage";
import { dismissedJobsKey, readDismissedJobIds } from "@/lib/dismissedJobsStorage";

vi.mock("@/lib/haptics", () => ({ hapticLight: () => {} }));
afterEach(cleanup);

const noop = () => {};
const base = {
  selectedCategory: null, setSelectedCategory: noop, boostedOnly: false, setBoostedOnly: noop, urgentOnly: false, setUrgentOnly: noop,
  sortBy: "smart", setSortBy: noop,
} as unknown as Parameters<typeof buildJobFilterSections>[0];

const showOnly = (extra: Record<string, unknown>) => {
  const s = buildJobFilterSections({ ...base, ...extra } as Parameters<typeof buildJobFilterSections>[0]).find((x) => x.key === "show-only")!;
  return render(<>{s.content}</>);
};

describe("hidden jobs can come back (JOB-042)", () => {
  it("shows the count and a way back only when jobs are hidden", () => {
    const onShowHidden = vi.fn();
    showOnly({ hiddenCount: 3, onShowHidden });
    expect(screen.getByText("Hidden jobs (3)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show them again" }));
    expect(onShowHidden).toHaveBeenCalledTimes(1);
    cleanup();
    showOnly({ hiddenCount: 0, onShowHidden });
    expect(screen.queryByText(/Hidden jobs/)).toBeNull();
  });

  it("Show them again clears this account's hidden list, and only this account's", () => {
    safeStorage.setItem(dismissedJobsKey("u1"), JSON.stringify(["a", "b"]));
    safeStorage.setItem(dismissedJobsKey("u2"), JSON.stringify(["c"]));
    safeStorage.setItem("helpr_dismissed_jobs", JSON.stringify(["old"]));
    const set = vi.fn();
    const { result } = renderHook(() => useShowHiddenJobs(set, "u1"));
    act(() => result.current());
    expect(readDismissedJobIds("u1")).toEqual([]);
    expect(readDismissedJobIds("u2")).toEqual(["c"]);
    expect(safeStorage.getItem("helpr_dismissed_jobs")).toBeNull();
    expect(set).toHaveBeenCalledWith(new Set());
  });
});
