/**
 * JOB-353: the monthly goal sat in raw localStorage under one global key: lost when iOS WebKit evicts localStorage,
 * and shared by every account on the device. It now lives in safeStorage under the member's own key, and the old
 * global value is adopted once (then removed) so it never shows on a second account.
 *
 * @mutate src/components/profile/MonthlyGoalCard.tsx | (userId ? `helpr_earnings_goal_${userId}` : LEGACY_GOAL_KEY) | LEGACY_GOAL_KEY
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const store = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/safeStorage", () => ({
  safeStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  },
}));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticLight: vi.fn() }));

import { MonthlyGoalCard } from "@/components/profile/MonthlyGoalCard";

describe("JOB-353: the monthly goal is the member's own, in durable storage", () => {
  beforeEach(() => { cleanup(); store.clear(); localStorage.clear(); });

  it("an old device-wide goal moves to the first member, and a second account does not see it", () => {
    store.set("helpr:earnings_goal", "500");
    render(<MonthlyGoalCard completedJobs={[]} thisMonthDollars={100} userId="a" />);
    expect(document.body.textContent).toMatch(/\$500/);
    expect(store.get("helpr_earnings_goal_a")).toBe("500");
    expect(store.has("helpr:earnings_goal")).toBe(false);
    cleanup();
    render(<MonthlyGoalCard completedJobs={[]} thisMonthDollars={100} userId="b" />);
    expect(document.body.textContent).not.toMatch(/\$500/);
  });

  it("saving writes the member's own key, not raw localStorage", () => {
    render(<MonthlyGoalCard completedJobs={[]} thisMonthDollars={0} userId="a" />);
    const setBtn = screen.getAllByRole("button")[0];
    fireEvent.click(setBtn);
    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "250" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const save = screen.queryAllByRole("button").find((b) => /save|check/i.test(b.getAttribute("aria-label") ?? b.textContent ?? ""));
    if (store.get("helpr_earnings_goal_a") !== "250" && save) fireEvent.click(save);
    expect(store.get("helpr_earnings_goal_a")).toBe("250");
    expect(localStorage.getItem("helpr:earnings_goal")).toBeNull();
  });
});
