import { afterEach, describe, it, expect, vi } from "vitest";
import { jobFitsHours } from "@/lib/jobFitsHours";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

/**
 * JOB-251: "Match my availability" hides a job only when every day it can be done is marked off.
 * JFI-17: the weekly hours and the days off are one rule now (jobFitsHours); with no hours saved, only days off count.
 * @mutate src/lib/jobDateWindow.ts | today: string = todayYmd() | today: string = new Date().toISOString().slice(0, 10)
 * @mutate src/lib/jobFitsHours.ts | if (!job.date_needed) return true; | if (!job.date_needed) return false;
 */
type Day = Parameters<typeof jobFitsHours>[0];
const everyDayOff = (job: Day, daysOff: string[]) => !jobFitsHours(job, [], daysOff);
describe("a job with a date window and the member's days off", () => {
  afterEach(() => vi.useRealTimers());
  const days = { date_needed: "2036-12-30", date_window_end: "2037-01-01" };
  it("still shows when one day of the window is free", () => {
    expect(everyDayOff(days, ["2036-12-30", "2037-01-01"])).toBe(false);
  });
  it("is hidden when every day is marked off, across the new year", () => {
    expect(everyDayOff(days, ["2036-12-30", "2036-12-31", "2037-01-01"])).toBe(true);
  });
  it("judges a one-day job by its day, and never hides one without a date", () => {
    expect(everyDayOff({ date_needed: "2036-12-30", date_window_end: null }, ["2036-12-30"])).toBe(true);
    expect(everyDayOff({ date_needed: "2036-12-30", date_window_end: null }, ["2036-12-31"])).toBe(false);
    expect(everyDayOff({ date_needed: null, date_window_end: null }, ["2036-12-30"])).toBe(false);
    expect(everyDayOff(days, [])).toBe(false);
  });
  it("counts only the days that are left once the window has begun", () => {
    const begun = { date_needed: jobLocalDateISO(-1), date_window_end: jobLocalDateISO(1) };
    expect(everyDayOff(begun, [jobLocalDateISO(0), jobLocalDateISO(1)])).toBe(true);
    expect(everyDayOff(begun, [jobLocalDateISO(-1), jobLocalDateISO(1)])).toBe(false);
  });
  it("uses Louisiana's day in the evening, when it is already tomorrow in UTC", () => {
    vi.useFakeTimers({ now: new Date("2036-12-31T01:30:00Z") }); // 7:30 PM on Dec 30 in Louisiana
    expect(everyDayOff(days, ["2036-12-31", "2037-01-01"])).toBe(false);
    expect(everyDayOff(days, ["2036-12-30", "2036-12-31", "2037-01-01"])).toBe(true);
  });
});
