// FTU-1381: the monthly goal is saved per account, not per device.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const auth = { user: { id: "acct-a" } as { id: string } | null };
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: auth.user, isReady: true }) }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(), hapticSuccess: vi.fn() }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { MonthlyGoalCard, goalKey, readGoal } from "@/components/profile/MonthlyGoalCard";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("FTU-1381: monthly goal per account", () => {
  it("a second account on the same device does not see the first one's goal", () => {
    window.localStorage.setItem(goalKey("acct-a"), "500");
    auth.user = { id: "acct-b" };
    render(<MonthlyGoalCard completedJobs={[]} thisMonthDollars={10} />);
    expect(document.body.textContent).not.toMatch(/\$500/);
    cleanup();
    auth.user = { id: "acct-a" };
    render(<MonthlyGoalCard completedJobs={[]} thisMonthDollars={10} />);
    expect(screen.getByText(/of \$500 goal/)).toBeTruthy();
  });

  it("an old shared goal is adopted once by the first account, then gone for others", () => {
    window.localStorage.setItem("helpr:earnings_goal", "300");
    expect(readGoal("acct-a")).toBe(300);
    expect(window.localStorage.getItem("helpr:earnings_goal")).toBeNull();
    expect(readGoal("acct-b")).toBeNull();
    expect(readGoal("acct-a")).toBe(300);
  });
});
