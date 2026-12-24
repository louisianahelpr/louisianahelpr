/**
 * JOB-041: up to ~16 s of bones with no words on a slow connection. After 5 s still loading, a visible status line
 * says the connection looks slow; before that, nothing.
 * @mutate src/pages/home/DashboardLoadingBody.tsx | setTimeout(() => setSlow(true), SLOW_LOAD_MS) | setTimeout(() => setSlow(true), 0)
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { SlowLoadLine, SLOW_LOAD_MS } from "@/pages/home/DashboardLoadingBody";

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the slow-load line (JOB-041)", () => {
  it("shows only after 5 s still loading", () => {
    vi.useFakeTimers();
    render(<SlowLoadLine />);
    expect(screen.queryByText(/Your connection looks slow/)).toBeNull();
    act(() => { vi.advanceTimersByTime(SLOW_LOAD_MS - 1); });
    expect(screen.queryByText(/Your connection looks slow/)).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByText("Still loading jobs. Your connection looks slow.").getAttribute("role")).toBe("status");
  });
});
