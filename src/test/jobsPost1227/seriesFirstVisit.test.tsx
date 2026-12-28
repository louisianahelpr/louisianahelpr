// @mutate src/pages/posts/editJobParts.tsx |   return isSeries(job) ? recurringVisitDates(picked, job.recurrence_days ?? [], 1)[0] ?? picked : picked; |   return picked;
// @mutate src/lib/dateUtils.ts |   if (year === new Date().getFullYear()) return formatJobDate(dateStr); |   if (year) return formatJobDate(dateStr);
/**
 * JPO-10: in Edit job a repeating job's first visit lands on one of its repeat days, and the sheet says how many visits
 * and when the last one is. JPO-13: a date in another year names its year. The database half:
 * src/test/pglite/seriesKeepsVisitsAndPets.pglite.mjs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SeriesDatesLine, firstVisitDay } from "@/pages/posts/editJobParts";
import { formatJobDateYear, weekdayList } from "@/lib/dateUtils";
import { recurringVisitDates } from "@/lib/recurringSchedule";

const MON_THU = { recurrence_days: [1, 4], recurrence_weeks: 2, parent_job_id: null };

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-28T18:00:00Z")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("JPO-10: the first visit is one of the repeat days", () => {
  it("a Tuesday becomes the Thursday after it, and the visits stay 4", () => {
    const first = firstVisitDay("2027-01-05", MON_THU);
    expect(first).toBe("2027-01-07");
    const visits = recurringVisitDates(first, MON_THU.recurrence_days, 2);
    // What the charge job bills: the first visit, and every date after it.
    expect(1 + visits.filter((d) => d > first).length).toBe(4);
    // The old way: the Tuesday itself plus the 4 dates after it.
    expect(1 + recurringVisitDates("2027-01-05", MON_THU.recurrence_days, 2).filter((d) => d > "2027-01-05").length).toBe(5);
  });

  it("a repeat day stays, and a one-time job or one visit of a series keeps any day", () => {
    expect(firstVisitDay("2027-01-04", MON_THU)).toBe("2027-01-04");
    expect(firstVisitDay("2027-01-05", { recurrence_days: null, recurrence_weeks: null })).toBe("2027-01-05");
    expect(firstVisitDay("2027-01-05", { ...MON_THU, parent_job_id: "p" })).toBe("2027-01-05");
  });

  it("the sheet says the days, the count and the last visit", () => {
    render(<SeriesDatesLine job={MON_THU} firstVisit="2027-01-07" />);
    expect(screen.getByTestId("edit-series-dates").textContent)
      .toBe("Repeats on Mon, Thu: 4 visits, the last on Mon, Jan 18, 2027. Another day moves to the next repeat day.");
  });
});

describe("JPO-13: a date in another year names its year", () => {
  it("this year has none, next year does", () => {
    expect(formatJobDateYear("2026-12-30")).toBe("Wed, Dec 30");
    expect(formatJobDateYear("2027-12-27")).toBe("Mon, Dec 27, 2027");
    expect(weekdayList([1, 3, 6])).toBe("Mon, Wed, Sat");
  });
});
