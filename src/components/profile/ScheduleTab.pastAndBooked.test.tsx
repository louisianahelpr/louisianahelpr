// @mutate src/components/profile/ScheduleTab.tsx | const upcomingAll = upcomingSource.filter((j) => j.date_needed >= today && j.status !== "completed") | const upcomingAll = upcomingSource.filter((j) => j.date_needed >= today)
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import type { ReadableJobRow } from "@/lib/jobColumns";
import { todayLocalISO } from "@/lib/dateUtils";

/**
 * Audit ml lane ftu-06 (2026-12-16): FTU-0652 (finished jobs stay on past days and never in
 * Upcoming; an accepted day reads "Booked", not "job in progress"; past 10 a
 * "See all in Jobs" link) and FTU-0653 (phone day cells meet the 44px tap floor).
 */
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null }) }));

const { ScheduleTab } = await import("./ScheduleTab");
const { SCHEDULE_POSTED_STATUSES, SCHEDULE_ASSIGNED_STATUSES } = await import("@/hooks/useProfileTabData");

function isoInDays(n: number): string {
  const [y, m, d] = todayLocalISO().split("-").map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function job(over: Partial<ReadableJobRow>): ReadableJobRow {
  return {
    id: "job-1", title: "Mow the front lawn", status: "open", category: "lawn_care", budget: 80,
    location: "123 Main St, Baton Rouge, LA 70801", date_needed: isoInDays(3), start_time: "14:00", ...over,
  } as unknown as ReadableJobRow;
}

function renderTab(postedJobs: ReadableJobRow[], assignedJobs: ReadableJobRow[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ScheduleTab postedJobs={postedJobs} assignedJobs={assignedJobs} loading={false} userId="" onBack={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("FTU-0652/0653: Schedule", () => {
  it("reads finished jobs too", () => {
    expect(SCHEDULE_POSTED_STATUSES).toContain("completed");
    expect(SCHEDULE_ASSIGNED_STATUSES).toContain("completed");
  });

  it("a finished job is not in Upcoming, even dated today", () => {
    renderTab([], [job({ id: "done", title: "Clean gutters", status: "completed", date_needed: todayLocalISO() })]);
    expect(within(screen.getByTestId("schedule-list")).getByText("Calendar's clear.")).toBeInTheDocument();
  });

  it("an accepted day reads Booked, an in-progress day reads in progress", () => {
    renderTab([], [job({ id: "a", status: "accepted", date_needed: isoInDays(0) })]);
    const cal = screen.getByTestId("schedule-calendar");
    expect(within(cal).getByTitle("Booked: you have a job this day")).toBeInTheDocument();
    expect(within(cal).queryByTitle("Blocked: job in progress")).toBeNull();
  });

  it("past 10 upcoming jobs, a See all link (FTU-1397 words)", () => {
    const many = Array.from({ length: 11 }, (_, i) => job({ id: `j${i}`, title: `Job ${i}`, date_needed: isoInDays(1 + i) }));
    renderTab(many);
    expect(screen.getByTestId("schedule-see-all")).toHaveTextContent("See all");
  });

  it("no link at 10 or fewer", () => {
    renderTab([job({})]);
    expect(screen.queryByTestId("schedule-see-all")).toBeNull();
  });

  it("phone day cells are 44px tall", () => {
    renderTab([]);
    const cal = screen.getByTestId("schedule-calendar");
    const dayOne = within(cal).getAllByRole("button").find((b) => b.textContent?.trim() === "1")!;
    expect(dayOne.className).toMatch(/(^|\s)h-11(\s|$)/);
    expect(dayOne.className).not.toMatch(/(^|\s)h-8(\s|$)/);
  });
});
