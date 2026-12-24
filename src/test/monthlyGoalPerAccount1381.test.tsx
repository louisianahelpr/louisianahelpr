// @mutate src/components/profile/MonthlyGoalCard.tsx | safeStorage.removeItem(LEGACY_GOAL_KEY); |
// FTU-1381: the monthly goal is saved per account, not per device. On the merged jobs train the card takes the member's
// id as a prop and keeps JOB-353's key (helpr_earnings_goal_<id>); this lane's checks read it through the card.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(), hapticSuccess: vi.fn() }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { MonthlyGoalCard } from "@/components/profile/MonthlyGoalCard";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("FTU-1381: monthly goal per account", () => {
  it("a second account on the same device does not see the first one's goal", () => {
    window.localStorage.setItem("helpr_earnings_goal_acct-a", "500");
    render(<MonthlyGoalCard completedJobs={[]} thisMonthDollars={10} userId="acct-b" />);
    expect(document.body.textContent).not.toMatch(/\$500/);
    cleanup();
    render(<MonthlyGoalCard completedJobs={[]} thisMonthDollars={10} userId="acct-a" />);
    expect(screen.getByText(/of \$500 goal/)).toBeTruthy();
  });

  it("an old shared goal is adopted once by the first account, then gone for others", () => {
    window.localStorage.setItem("helpr:earnings_goal", "300");
    render(<MonthlyGoalCard completedJobs={[]} thisMonthDollars={10} userId="acct-a" />);
    expect(screen.getByText(/of \$300 goal/)).toBeTruthy();
    expect(window.localStorage.getItem("helpr:earnings_goal")).toBeNull();
    cleanup();
    render(<MonthlyGoalCard completedJobs={[]} thisMonthDollars={10} userId="acct-b" />);
    expect(document.body.textContent).not.toMatch(/\$300/);
  });
});
